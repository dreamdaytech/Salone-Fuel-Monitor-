import { REGIONAL_COUNTRIES, toUSD, type FuelType, type RegionalFuelPrices } from './regionalData';
import { activeUSD, fuels, revision } from './regionalEntry';

export type StagedPrice = { record: Record<string, any>; baseRevision: string; official: RegionalFuelPrices | null };
export type WorkingPrices = { version: number; entries: Record<string, StagedPrice>; latestId: string | null };
export const emptyWorking = (): WorkingPrices => ({ version: 0, entries: {}, latestId: null });
export type PublicationRow = {
  id: string; name: string; currency: string;
  local: RegionalFuelPrices; usd: RegionalFuelPrices; rate: number;
  source: string; effectiveDate: string; quality: 'recorded' | 'reference' | 'missing';
};
export type Publication = {
  id: string; title: string; date: string; notes: string;
  rows: PublicationRow[]; version: number; kind: 'publication' | 'baseline';
  publishedAt?: { seconds: number }; correctedAt?: { seconds: number };
};
const positive = (v: any) => Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0;
export const today = () => new Date().toISOString().slice(0,10);
export function validDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today()) return false;
  const d = new Date(date + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0,10) === date;
}
export function validateMeta(title: string, date: string, notes: string) {
  if (!title.trim() || title.trim().length > 160 || !validDate(date) || notes.length > 2000)
    throw Error('Enter a title (up to 160 characters), valid non-future date and notes up to 2000 characters.');
}
export function makeSnapshot(records: Record<string, any>, live: RegionalFuelPrices, officialDate: string): PublicationRow[] {
  return REGIONAL_COUNTRIES.map(c => {
    const r = records[c.id];
    const localFor = (f: FuelType) => positive(c.isSierraLeone ? live[f] : r?.[f] ?? c.prices[f]);
    const local: RegionalFuelPrices = {petrol:localFor('petrol'),diesel:localFor('diesel'),kerosene:localFor('kerosene')};
    const rate = positive(r?.exchangeRateToUSD ?? c.exchangeRateToUSD);
    const manual = activeUSD(r,local);
    const usdFor = (f: FuelType) => local[f] > 0 ? positive(manual?.[f] ?? toUSD(local[f],rate)) : 0;
    const usd: RegionalFuelPrices = {petrol:usdFor('petrol'),diesel:usdFor('diesel'),kerosene:usdFor('kerosene')};
    const quality: PublicationRow['quality'] = !fuels.some(f => local[f] > 0) ? 'missing' : positive(r?.exchangeRateToUSD) && (c.isSierraLeone || (r && fuels.every(f => r[f] !== undefined && r[f] !== null))) ? 'recorded' : 'reference';
    return { id:c.id, name:c.name, currency:c.currencyCode, local, usd, rate,
      source:r?.priceSourceUrl || c.sourceUrl || '', effectiveDate:c.isSierraLeone ? officialDate : r?.priceEffectiveDate || (r ? r.updatedAt?.toDate?.().toISOString().slice(0,10) || '' : c.lastUpdated.slice(0,10)), quality };
  });
}
export function assertFresh(staged: StagedPrice, current: any, live: RegionalFuelPrices) {
  if (staged.baseRevision !== revision(current)) throw Error('Published prices changed. Review and save a fresh draft.');
  if (staged.official && fuels.some(f => staged.official![f] !== live[f])) throw Error('Sierra Leone official prices changed. Review its USD draft before publishing.');
}
export function validateCorrection(rows: PublicationRow[]) {
  if (rows.length < 1 || new Set(rows.map(r=>r.id)).size !== rows.length) throw Error('Invalid country list');
  return rows.map(r => {
    if (!['recorded','reference','missing'].includes(r.quality)) throw Error(r.name + ': invalid data status');
    if (r.effectiveDate && !validDate(r.effectiveDate)) throw Error(r.name + ': invalid effective date');
    if (r.source) {
      const u = new URL(r.source);
      if (!['https:','http:'].includes(u.protocol) || u.username || u.password || r.source.length > 500) throw Error(r.name + ': invalid source URL');
    }
    for (const f of fuels) {
      if (!Number.isFinite(r.local[f]) || !Number.isFinite(r.usd[f]) || r.local[f] < 0 || r.usd[f] < 0 || (r.usd[f] > 0 && !r.local[f])) throw Error(r.name + ': invalid ' + f + ' price');
    }
    const rates = fuels.map(f=>r.local[f]/r.usd[f]).filter(n=>Number.isFinite(n)&&n>0).sort((a,b)=>a-b);
    const m = Math.floor(rates.length/2);
    return {...r, rate:rates.length ? (rates[m]+rates[rates.length-1-m])/2 : 0};
  });
}
export function historySeries(publications: Publication[], fuel: FuelType) {
  return [...publications].sort((a,b)=>a.date.localeCompare(b.date)||(a.publishedAt?.seconds??0)-(b.publishedAt?.seconds??0)||a.id.localeCompare(b.id)).map(p => {
    const point: Record<string, string | number | null> = { date:p.date, publication:p.title };
    for (const row of p.rows) point[row.id] = row.quality === 'recorded' && row.usd[fuel] > 0 ? row.usd[fuel] : null;
    return point;
  });
}
/** Rank the archived USD quotes, not current prices. Never mutate the stored country order. */
export function rankPublicationRows(rows: readonly PublicationRow[], fuel: FuelType = 'petrol') {
  const valid = (r: PublicationRow) => r.quality !== 'missing' && Number.isFinite(r.usd[fuel]) && r.usd[fuel] > 0;
  return [...rows].sort((a,b) => {
    if (valid(a) !== valid(b)) return valid(a) ? -1 : 1;
    if (!valid(a)) return 0;
    return a.usd[fuel] - b.usd[fuel];
  }).map((row,i) => ({row, rank: valid(row) ? i+1 : null}));
}

/** Chart values are the saved USD prices, not live conversion rates. */
export function publicationChartData(rows: readonly PublicationRow[], fuel: FuelType = 'petrol') {
  return rankPublicationRows(rows,fuel).map(({row,rank}) => ({
    id:row.id, name:row.name, rank, quality:row.quality,
    ...Object.fromEntries(fuels.map(f=>[f,row.quality!=='missing' && Number.isFinite(row.usd[f]) && row.usd[f]>0 ? row.usd[f] : null])) as Record<FuelType,number|null>
  }));
}

export function publicationCsv(p: Publication, fuel: FuelType = 'petrol') {
  const cell = (v: unknown) => '"' + String(v??'').replace(/^[\s]*[=+@-]/,x=>"'"+x).replace(/"/g,'""') + '"';
  return [['Rank ('+fuel+' USD)','Country','Currency','Petrol local','Petrol USD','Diesel local','Diesel USD','Kerosene local','Kerosene USD','Effective date','Source','Data status'],...rankPublicationRows(p.rows,fuel).map(({row:r,rank})=>[rank??'N/A',r.name,r.currency,...fuels.flatMap(f=>[r.local[f]||'N/A',r.usd[f]||'N/A']),r.effectiveDate,r.source,r.quality])].map(r=>r.map(cell).join(',')).join('\r\n');
}
