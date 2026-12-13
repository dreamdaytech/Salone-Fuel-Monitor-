import { documentId, endAt, getDocsFromServer, orderBy, query, startAt, runTransaction, serverTimestamp, type Transaction } from 'firebase/firestore';
import { auth, db, doc, collection, onSnapshot, limit } from '../firebase';
import { REGIONAL_COUNTRIES, type RegionalFuelPrices } from './regionalData';
import { fuels, revision } from './regionalEntry';
import { assertFresh, emptyWorking, makeSnapshot, today, validateCorrection, validateMeta, type Publication, type StagedPrice, type WorkingPrices } from './regionalPublication';

// Existing rules: settings is admin-only; system is public-read/admin-write.
// Public snapshots contain no administrator IDs; audit copies are stored privately.
export const workingRef = doc(db,'settings','regional-price-working');
const historyPrefix = 'regional-publication-';
const historyRef = (id: string) => doc(db,'system',id);
const auditRef = (id: string, version: number) => doc(db,'settings','regional-revision-'+id+'-'+version);
const publicRefs = () => REGIONAL_COUNTRIES.map(c=>doc(db,'regional_fuel_prices',c.id));
const user = () => { const uid = auth.currentUser?.uid; if (!uid) throw Error('Sign in as administrator.'); return uid; };
const makeId = () => historyPrefix + Date.now() + '-' + doc(collection(db,'system')).id;
function readWorking(snap: any): WorkingPrices { return snap.exists() ? snap.data() as WorkingPrices : emptyWorking(); }
function checkVersion(current: WorkingPrices, expected: number) { if (current.version !== expected) throw Error('Another administrator changed the drafts. Refresh and review before retrying.'); }
export function watchWorking(callback: (data: WorkingPrices)=>void, error: (e:Error)=>void) {
  return onSnapshot(workingRef,{includeMetadataChanges:true},s=>{if(!s.metadata.fromCache) callback(readWorking(s));},error);
}
export function watchPublications(callback: (data:Publication[])=>void,error:(e:Error)=>void) {
  return onSnapshot(query(collection(db,'system'),orderBy(documentId()),startAt(historyPrefix),endAt(historyPrefix+'\uf8ff')),snap=>{
    callback(snap.docs.map(d=>({...d.data(),id:d.id} as Publication)).filter(p=>Array.isArray(p.rows)&&typeof p.date==='string'&&typeof p.version==='number').sort((a,b)=>(b.publishedAt?.seconds??0)-(a.publishedAt?.seconds??0)||b.id.localeCompare(a.id)));
  },error);
}
async function officialRef() {
  const snap = await getDocsFromServer(query(collection(db,'price_trends'),orderBy('effectiveDate','desc'),limit(1)));
  if (snap.empty) throw Error('Official Sierra Leone prices are unavailable.');
  return snap.docs[0].ref;
}
async function official(tx:Transaction,ref:Awaited<ReturnType<typeof officialRef>>) {
  const snap = await tx.get(ref);
  const d = snap.data();
  const prices = {petrol:Number(d?.petrolPrice),diesel:Number(d?.dieselPrice),kerosene:Number(d?.kerosenePrice)};
  if (fuels.some(f=>!Number.isFinite(prices[f])||prices[f]<=0)) throw Error('Check official Sierra Leone prices before publication.');
  return {prices,date:String(d?.effectiveDate??'').slice(0,10)};
}
export async function saveStaged(expected:number, changes:Record<string,StagedPrice>) {
  user();
  return runTransaction(db,async tx=>{
    const current=readWorking(await tx.get(workingRef)); checkVersion(current,expected);
    const ids=Object.keys(changes);
    const snaps=await Promise.all(ids.map(id=>tx.get(doc(db,'regional_fuel_prices',id))));
    ids.forEach((id,i)=>{if(changes[id].baseRevision!==revision(snaps[i].data())) throw Error(id+': published prices changed. Reload before saving.');});
    const next={...current,version:current.version+1,entries:{...current.entries,...changes}};
    tx.set(workingRef,next);
    return next;
  });
}
export async function discardStaged(expected:number,id:string) {
  user();
  return runTransaction(db,async tx=>{
    const current=readWorking(await tx.get(workingRef));checkVersion(current,expected);
    const entries={...current.entries};delete entries[id];
    const next={...current,version:current.version+1,entries};tx.set(workingRef,next);return next;
  });
}
export async function publishRegional(expected:number,title:string,date:string,notes:string) {
  validateMeta(title,date,notes);
  const actor=user(), id=makeId(), baselineId=makeId(), slRef=await officialRef();
  return runTransaction(db,async tx=>{
    const current=readWorking(await tx.get(workingRef));checkVersion(current,expected);
    const refs=publicRefs();
    const [snaps,live]=await Promise.all([Promise.all(refs.map(ref=>tx.get(ref))),official(tx,slRef)]);
    const before=Object.fromEntries(REGIONAL_COUNTRIES.map((c,i)=>[c.id,snaps[i].data()]));
    const after={...before};
    for (const [country,stage] of Object.entries(current.entries)) {
      if (!REGIONAL_COUNTRIES.some(c=>c.id===country)) throw Error('Draft contains a retired country. Discard it before publishing.');
      assertFresh(stage,before[country],live.prices);
      after[country]={...before[country],...stage.record,updatedAt:null};
    }
    const rows=makeSnapshot(after,live.prices,live.date);
    if (!current.latestId && Object.keys(current.entries).length) {
      const baseline={title:'Initial baseline — before first publication',date:today(),notes:'Captured from the existing platform before the first general publication; reference prices are labelled.',rows:makeSnapshot(before,live.prices,live.date),version:1,kind:'baseline',publishedAt:serverTimestamp()};
      tx.set(historyRef(baselineId),baseline);
      tx.set(auditRef(baselineId,1),{actor,action:'baseline',publicationId:baselineId,version:1,at:serverTimestamp()});
    }
    for (const [country,stage] of Object.entries(current.entries)) {
      const ref=doc(db,'regional_fuel_prices',country);
      tx.set(ref,{...stage.record,updatedAt:serverTimestamp()},{mergeFields:[...Object.keys(stage.record),'updatedAt']});
    }
    tx.set(historyRef(id),{title:title.trim(),date,notes,rows,version:1,kind:'publication',publishedAt:serverTimestamp()});
    tx.set(auditRef(id,1),{actor,action:'publish',publicationId:id,version:1,at:serverTimestamp()});
    const next:WorkingPrices={version:current.version+1,entries:{},latestId:id};
    tx.set(workingRef,next);
    return next;
  });
}
export async function correctPublication(original:Publication,edited:Publication,reason:string) {
  validateMeta(edited.title,edited.date,edited.notes);
  if (!reason.trim() || reason.length>1000) throw Error('A correction reason (up to 1000 characters) is required.');
  if (original.rows.map(r=>r.id).join(',')!==edited.rows.map(r=>r.id).join(',')) throw Error('Country membership cannot be changed.');
  const rows=validateCorrection(edited.rows),actor=user();
  await runTransaction(db,async tx=>{
    const ref=historyRef(original.id), snap=await tx.get(ref);
    if (!snap.exists() || snap.data().version!==original.version) throw Error('Publication changed; reopen it.');
    const prev=snap.data(), nextVersion=original.version+1;
    // Keep every previous public version and correction reason in private audit.
    tx.set(auditRef(original.id,nextVersion),{actor,action:'correction',publicationId:original.id,version:nextVersion,reason:reason.trim(),previous:prev,at:serverTimestamp()});
    tx.update(ref,{title:edited.title.trim(),date:edited.date,notes:edited.notes,rows,version:nextVersion,correctedAt:serverTimestamp()});
  });
}
export async function readRevisions(id:string) {
  const prefix='regional-revision-'+id+'-';
  const snap=await getDocsFromServer(query(collection(db,'settings'),orderBy(documentId()),startAt(prefix),endAt(prefix+'\uf8ff')));
  return snap.docs.map(d=>({id:d.id,...d.data()} as {id:string;action:string;reason?:string;previous?:Publication;at?:{seconds:number}})).sort((a,b)=>(b.at?.seconds??0)-(a.at?.seconds??0));
}
