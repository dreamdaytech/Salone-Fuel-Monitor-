import React,{useEffect,useState} from 'react';
import { toast } from 'sonner';
import RegionalHistoryViews from './RegionalHistoryViews';
import { exportRegionalHistoryPdf } from '../utils/regionalHistoryPdf';
import { fuels } from '../lib/regionalEntry';
import { formatLocal, formatUSD, type FuelType } from '../lib/regionalData';
import { publicationCsv, rankPublicationRows, type Publication, type PublicationRow } from '../lib/regionalPublication';
import { correctPublication, readRevisions, watchPublications } from '../lib/regionalPublicationStore';

export default function RegionalPriceHistory({latestId=null,readOnly=false,initialFuel='petrol'}:{latestId?:string|null;readOnly?:boolean;initialFuel?:FuelType}) {
  const [records,setRecords]=useState<Publication[]>([]),[loaded,setLoaded]=useState(false),[error,setError]=useState('');
  const [rankFuel,setRankFuel]=useState<FuelType>(initialFuel);
  const [from,setFrom]=useState(''),[to,setTo]=useState(''),[exporting,setExporting]=useState<string|null>(null);
  const [search,setSearch]=useState(''),[page,setPage]=useState(0),[selected,setSelected]=useState<Publication|null>(null),[editing,setEditing]=useState<Publication|null>(null),[reason,setReason]=useState(''),[busy,setBusy]=useState(false);
  const [revisions,setRevisions]=useState<Awaited<ReturnType<typeof readRevisions>>|null>(null);
  useEffect(()=>watchPublications(p=>{setRecords(p);setLoaded(true);setError('');},e=>{setError(e.message);setLoaded(true);}),[]);
  const filtered=records.filter(p=>(!from||p.date>=from)&&(!to||p.date<=to)&&(p.title+' '+p.date+' '+p.rows.map(r=>r.name).join(' ')).toLowerCase().includes(search.toLowerCase())).sort((a,b)=>b.date.localeCompare(a.date)||(b.publishedAt?.seconds??0)-(a.publishedAt?.seconds??0)||b.id.localeCompare(a.id));
  const visiblePage=Math.min(page,Math.max(0,Math.ceil(filtered.length/10)-1));
  const shown=readOnly&&selected?records.find(p=>p.id===selected.id)??selected:selected;
  const open=(p:Publication)=>{setSelected(p);setEditing(null);setRevisions(null);if(readOnly)requestAnimationFrame(()=>document.getElementById('regional-history-publication')?.scrollIntoView({behavior:'smooth',block:'start'}));};
  const changeRow=(i:number,patch:Partial<PublicationRow>)=>setEditing(old=>old&&({...old,rows:old.rows.map((r,j)=>j===i?{...r,...patch}:r)}));
  async function save() {
    if(readOnly||!selected||!editing||busy)return;
    setBusy(true);
    try{await correctPublication(selected,editing,reason);setSelected(null);setEditing(null);toast.success('Historical correction saved; live prices unchanged');}
    catch(e){toast.error((e as Error).message);}finally{setBusy(false);}
  }
  function csv(p:Publication) {
    const url=URL.createObjectURL(new Blob(['\ufeff',publicationCsv(p,rankFuel)],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='regional-prices-'+p.date+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function pdf(p:Publication) {
    if(exporting)return;
    setExporting(p.id);
    try{await exportRegionalHistoryPdf(p,rankFuel);}catch(e){toast.error('Unable to export report: '+(e as Error).message);}finally{setExporting(null);}
  }
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-bold text-surface-900">Price History</h3><p className="text-xs text-gray-500">{readOnly?'Browse previously published prices for all monitored countries.':'One complete snapshot per general publication. Corrections never change live prices.'}</p></div><input className="rounded-xl border p-2 text-sm" placeholder="Search title, country or date" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/></div>
    <div className="flex flex-wrap items-end gap-3 text-xs"><label>Rank by<select className="block rounded border p-2" value={rankFuel} disabled={!!editing} onChange={e=>setRankFuel(e.target.value as FuelType)}>{fuels.map(f=><option key={f} value={f}>{f[0].toUpperCase()+f.slice(1)} (USD/L)</option>)}</select></label><label>From<input type="date" className="block rounded border p-2" value={from} onChange={e=>{setFrom(e.target.value);setPage(0);}}/></label><label>To<input type="date" className="block rounded border p-2" value={to} onChange={e=>{setTo(e.target.value);setPage(0);}}/></label><button className="rounded border px-3 py-2" onClick={()=>{setSearch('');setFrom('');setTo('');setPage(0);}}>Clear filters</button></div>
    {error&&<p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Unable to load history: {error}</p>}
    {!loaded&&<p className="text-sm text-gray-500">Loading publications…</p>}
    {loaded&&!error&&!filtered.length&&<p className="rounded-xl border p-4 text-sm text-gray-500">{readOnly?'No published price history matches these filters.':'No matching publications. Use Publish Prices in Manual Entry to create the first snapshot.'}</p>}
    {filtered.slice(visiblePage*10,visiblePage*10+10).map(p=><div key={p.id} className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-wrap justify-between items-center gap-3">
      <div><p className="font-bold text-sm">{p.title}</p><p className="text-xs text-gray-500">{p.date} · {p.rows.length} countries · Revision {p.version} · {p.kind==='baseline'?'Initial baseline':p.id===latestId?'Latest publication':'Published snapshot'}</p></div>
      <div className="flex flex-wrap gap-2 text-xs font-semibold"><button className="rounded-lg border px-3 py-2" onClick={()=>open(p)}>{readOnly?'View Prices':'View / Edit'}</button><button className="rounded-lg border px-3 py-2" onClick={()=>csv(p)}>CSV</button><button className="rounded-lg border px-3 py-2" disabled={!!exporting} onClick={()=>pdf(p)}>{exporting===p.id?'Exporting…':'PDF ('+rankFuel[0].toUpperCase()+rankFuel.slice(1)+')'}</button></div>
    </div>)}
    {filtered.length>10&&<div className="flex items-center gap-3 text-sm"><button disabled={!visiblePage} className="rounded border p-2 disabled:opacity-40" onClick={()=>setPage(visiblePage-1)}>Previous</button>Page {visiblePage+1} of {Math.ceil(filtered.length/10)}<button disabled={(visiblePage+1)*10>=filtered.length} className="rounded border p-2 disabled:opacity-40" onClick={()=>setPage(visiblePage+1)}>Next</button></div>}
    {shown&&<div id={readOnly?'regional-history-publication':undefined} className="bg-white rounded-2xl border p-4 space-y-4 scroll-mt-24">
      <div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold">{shown.title}</h3><div className="flex flex-wrap gap-2 text-xs">{!readOnly&&<><button disabled={busy} className="rounded border p-2" onClick={()=>{setEditing(structuredClone(shown));setReason('');setRevisions(null);}}>Edit history</button><button disabled={busy} className="rounded border p-2" onClick={async()=>{try{setRevisions(await readRevisions(shown.id));}catch(e){toast.error((e as Error).message);}}}>Revisions</button></>}<button disabled={!!exporting} className="rounded border p-2" onClick={()=>pdf(shown)}>{exporting===shown.id?'Exporting…':'Download PDF ('+rankFuel[0].toUpperCase()+rankFuel.slice(1)+')'}</button><button className="rounded border p-2" onClick={()=>csv(shown)}>CSV</button><button disabled={busy} className="rounded border p-2" onClick={()=>{setSelected(null);setEditing(null);}}>Close</button></div></div>
      <div className="text-xs text-gray-500 space-y-1"><p>{shown.date} · Revision {shown.version} · {shown.rows.length} countries</p>{shown.notes&&<p className="whitespace-pre-wrap break-words">{shown.notes}</p>}<p>Ranked by {rankFuel} USD/L, cheapest first. Missing prices are unranked; reference-only estimates are labelled. {editing?'Ranks reflect the saved publication until corrections are saved.':''}</p></div>
      {!readOnly&&revisions&&<div className="rounded-xl bg-gray-50 p-3 space-y-2 text-sm">{revisions.map(r=><details key={r.id}><summary>{r.action} · {r.at?new Date(r.at.seconds*1000).toLocaleString():''} {r.reason||''}</summary>{r.previous&&<div className="p-2"><p>{r.previous.title} — {r.previous.date}</p><button className="underline text-blue-600" onClick={()=>csv(r.previous!)}>Download previous version</button></div>}</details>)}</div>}
      {!readOnly&&editing&&<fieldset disabled={busy} className="grid gap-2 sm:grid-cols-2 text-xs"><label>Title<input maxLength={160} className="block w-full rounded border p-2" value={editing.title} onChange={e=>setEditing({...editing,title:e.target.value})}/></label><label>Publication date<input type="date" className="block w-full rounded border p-2" value={editing.date} onChange={e=>setEditing({...editing,date:e.target.value})}/></label><label className="sm:col-span-2">Notes<textarea maxLength={2000} className="block w-full rounded border p-2" value={editing.notes} onChange={e=>setEditing({...editing,notes:e.target.value})}/></label></fieldset>}
      {readOnly?<RegionalHistoryViews publication={shown} fuel={rankFuel} onFuelChange={setRankFuel}/>:rankPublicationRows(shown.rows,rankFuel).map(({row,rank})=>{
        const i=(editing||shown).rows.findIndex(r=>r.id===row.id);
        const r=(editing||shown).rows[i];
        return <fieldset key={r.id} disabled={busy} className="rounded-xl border p-3 text-xs space-y-2"><legend className="font-bold px-1">{rank===null?'Unranked':'#'+rank} · {r.name} · {r.currency} · {r.quality}</legend>
        <div className="grid grid-cols-3 gap-2">{fuels.map(f=><div key={f} className="bg-gray-50 p-2 rounded-lg"><p className="capitalize font-semibold">{f}</p>{editing?<><label>Local/L<input type="number" min="0" step="any" className="block w-full rounded border p-1" value={Number.isNaN(r.local[f])?'':r.local[f]} onChange={e=>changeRow(i,{local:{...r.local,[f]:e.target.value===''?NaN:Number(e.target.value)}})}/></label><label>USD/L<input type="number" min="0" step="any" className="block w-full rounded border p-1" value={Number.isNaN(r.usd[f])?'':r.usd[f]} onChange={e=>changeRow(i,{usd:{...r.usd,[f]:e.target.value===''?NaN:Number(e.target.value)}})}/></label></>:<><p>{formatLocal(r.local[f],r.currency)}</p><p>{formatUSD(r.usd[f])}</p></>}</div>)}</div>
        {editing?<div className="grid gap-2 sm:grid-cols-2"><label>Source URL<input className="block w-full rounded border p-2" value={r.source} onChange={e=>changeRow(i,{source:e.target.value})}/></label><label>Effective date<input type="date" className="block w-full rounded border p-2" value={r.effectiveDate} onChange={e=>changeRow(i,{effectiveDate:e.target.value})}/></label><label>Data status<select className="block w-full rounded border p-2" value={r.quality} onChange={e=>changeRow(i,{quality:e.target.value as PublicationRow['quality']})}><option value="recorded">Recorded</option><option value="reference">Reference only</option><option value="missing">Missing</option></select></label></div>:<p className="break-all text-gray-500">{r.effectiveDate||'Date unavailable'} · {r.source||'Source unavailable'}</p>}
      </fieldset>;})}
      {!readOnly&&editing&&<div className="space-y-2"><p className="text-xs text-gray-500">Use 0 for unavailable values. Historical corrections do not change official or current regional prices.</p><label className="text-sm">Correction reason (required)<textarea disabled={busy} maxLength={1000} className="block w-full rounded border p-2" value={reason} onChange={e=>setReason(e.target.value)}/></label><div className="flex gap-2"><button disabled={busy} className="border rounded-xl px-3 py-2 text-sm" onClick={()=>setEditing(null)}>Cancel</button><button disabled={busy||!reason.trim()} className="bg-primary text-white rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-50" onClick={save}>Save Correction</button></div></div>}
    </div>}
  </div>;
}
