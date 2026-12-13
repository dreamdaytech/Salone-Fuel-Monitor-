import React,{useState,useMemo} from 'react';
import { Table2, LayoutGrid, BarChart3 } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { REGIONAL_COUNTRIES, formatLocal, formatUSD, type FuelType } from '../lib/regionalData';
import { fuels } from '../lib/regionalEntry';
import { publicationChartData, rankPublicationRows, type Publication, type PublicationRow } from '../lib/regionalPublication';

type ViewMode='table'|'cards'|'bar';
const modes=[{id:'table',label:'Table',Icon:Table2},{id:'cards',label:'Cards',Icon:LayoutGrid},{id:'bar',label:'Bar Chart',Icon:BarChart3}] as const;
const colors={petrol:'#10B981',diesel:'#3B82F6',kerosene:'#F59E0B'};
const fuelName=(f:FuelType)=>f[0].toUpperCase()+f.slice(1);
const qualityLabel=(q:PublicationRow['quality'])=>q==='recorded'?'Recorded':q==='reference'?'Reference only':'Unavailable';
const flag=(id:string)=>REGIONAL_COUNTRIES.find(c=>c.id===id)?.flag;
const local=(r:PublicationRow,f:FuelType)=>r.quality==='missing'?'N/A':formatLocal(r.local[f],r.currency);
const usd=(r:PublicationRow,f:FuelType)=>r.quality==='missing'?'N/A':formatUSD(r.usd[f]);
const rankText=(rank:number|null)=>rank===null?'—':'#'+rank;

function Status({quality}:{quality:PublicationRow['quality']}) {
  return <span className={`inline-block rounded-full px-2 py-1 text-[10px] font-semibold ${quality==='recorded'?'bg-gray-100 text-gray-600':quality==='reference'?'bg-amber-50 text-amber-800':'bg-gray-100 text-gray-500'}`}>{qualityLabel(quality)}</span>;
}

export default function RegionalHistoryViews({publication,fuel,onFuelChange}:{publication:Publication;fuel:FuelType;onFuelChange:(fuel:FuelType)=>void}) {
  const [mode,setMode]=useState<ViewMode>('table');
  const ranked=useMemo(()=>rankPublicationRows(publication.rows,fuel),[publication.rows,fuel]);
  const chart=useMemo(()=>publicationChartData(publication.rows,fuel),[publication.rows,fuel]);
  const available=ranked.filter(x=>x.rank!==null).length;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div role="group" aria-label="History display" className="flex flex-wrap gap-1 rounded-xl bg-gray-100 p-1">{modes.map(({id,label,Icon})=><button key={id} type="button" aria-pressed={mode===id} onClick={()=>setMode(id)} className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold ${mode===id?'bg-white text-primary shadow-sm':'text-gray-500 hover:text-gray-700'}`}><Icon className="w-4 h-4"/>{label}</button>)}</div>
      <div role="group" aria-label="Rank by fuel" className="flex flex-wrap gap-1 rounded-xl bg-gray-100 p-1">{fuels.map(f=><button key={f} type="button" aria-pressed={fuel===f} onClick={()=>onFuelChange(f)} className={`rounded-lg px-3 py-2 text-xs font-semibold ${fuel===f?'bg-white text-primary shadow-sm':'text-gray-500 hover:text-gray-700'}`}>{fuelName(f)}</button>)}</div>
    </div>
    <p className="text-xs text-gray-500">Ranked by {fuelName(fuel)} (USD/L), cheapest first · {available} of {ranked.length} countries ranked. Reference estimates are labelled.</p>
    {mode==='table'&&<div className="overflow-x-auto rounded-xl border border-gray-200" role="region" aria-label="Archived fuel price table" tabIndex={0}>
      <table className="w-full min-w-[720px] text-xs text-left">
        <caption className="sr-only">Archived prices for {publication.date}, sorted by {fuelName(fuel)} USD price per litre</caption>
        <thead className="bg-gray-50 text-gray-600"><tr><th scope="col" className="p-3">Rank</th><th scope="col" className="p-3">Country</th>{fuels.map(f=><th scope="col" key={f} aria-sort={fuel===f?'ascending':undefined} className={`p-3 text-right ${fuel===f?'bg-emerald-50 text-primary':''}`}><button type="button" className="font-bold" onClick={()=>onFuelChange(f)}>{fuelName(f)} {fuel===f?'↑':''}</button><span className="block font-normal text-[10px]">USD / local</span></th>)}<th scope="col" className="p-3">Effective date</th><th scope="col" className="p-3">Status</th></tr></thead>
        <tbody>{ranked.map(({row:r,rank})=><tr key={r.id} className={`border-t border-gray-100 ${r.id==='SL'?'bg-emerald-50/60':'bg-white'}`}><td className="p-3 font-bold tabular-nums">{rankText(rank)}</td><th scope="row" className="p-3 font-semibold whitespace-nowrap">{flag(r.id)} {r.name}</th>{fuels.map(f=><td key={f} className={`p-3 text-right tabular-nums ${fuel===f?'font-bold text-primary':''}`}>{usd(r,f)}<span className="block font-normal text-[10px] text-gray-500">{local(r,f)}</span></td>)}<td className="p-3 whitespace-nowrap text-gray-500">{r.effectiveDate||'N/A'}</td><td className="p-3"><Status quality={r.quality}/></td></tr>)}</tbody>
      </table>
    </div>}
    {mode==='cards'&&<div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">{ranked.map(({row:r,rank})=><article key={r.id} className={`rounded-xl border p-4 space-y-3 ${r.id==='SL'?'border-emerald-200 bg-emerald-50/40':'border-gray-200 bg-white'}`}><div className="flex justify-between items-start gap-2"><div><p className="font-bold text-sm">{flag(r.id)} {r.name}</p><p className="text-xs text-gray-500">{r.currency} · {r.effectiveDate||'Date unavailable'}</p></div><span className="rounded-lg bg-gray-100 px-2 py-1 text-xs font-bold">{rank===null?'Unranked':'#'+rank}</span></div><div className="grid grid-cols-3 gap-1.5">{fuels.map(f=><div key={f} className={`min-w-0 rounded-lg p-2 ${fuel===f?'bg-emerald-100/70':'bg-gray-50'}`}><p className="text-[10px] font-semibold capitalize">{f}</p><p className="text-sm font-bold tabular-nums">{usd(r,f)}</p><p className="text-[10px] text-gray-500 break-words">{local(r,f)}</p></div>)}</div><Status quality={r.quality}/>{r.source&&<p className="text-[10px] break-all text-gray-500">{r.source}</p>}</article>)}</div>}
    {mode==='bar'&&<div className="rounded-xl border border-gray-200 p-3 sm:p-5">
      <h4 className="text-sm font-bold text-surface-900">Archived fuel price comparison</h4><p className="text-xs text-gray-500 mt-1">USD per litre · All fuel types, ordered by {fuelName(fuel)} rank. Missing values have no bar.</p>
      {!chart.some(c=>fuels.some(f=>c[f]!==null))?<p className="py-10 text-center text-sm text-gray-500">No available prices in this publication.</p>:<div className="w-full mt-4" style={{height:Math.max(320,chart.length*64+70)}}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart layout="vertical" data={chart} margin={{top:5,right:16,bottom:8,left:0}} barGap={2}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0"/>
            <XAxis type="number" domain={[0,'auto']} tickFormatter={v=>'$'+v} tick={{fontSize:11}}/>
            <YAxis type="category" dataKey="name" width={118} interval={0} tick={{fontSize:10}} tickFormatter={(_,i)=>{const c=chart[i];return c?rankText(c.rank)+' '+c.name+(c.quality==='reference'?' *':''):'';}}/>
            <Tooltip content={({active,payload})=>{const c=payload?.[0]?.payload as (typeof chart)[number]|undefined;return active&&c?<div className="rounded-xl border bg-white p-3 text-xs shadow-lg"><p className="font-bold mb-1">{rankText(c.rank)} {c.name}</p><p className="text-gray-500 mb-2">{qualityLabel(c.quality)}</p>{fuels.map(f=><p key={f} className="flex justify-between gap-3"><span>{fuelName(f)}</span><strong>{c[f]===null?'N/A':formatUSD(c[f]!)}</strong></p>)}</div>:null;}}/>
            <Legend wrapperStyle={{fontSize:11}}/>
            {fuels.map(f=><Bar key={f} dataKey={f} name={fuelName(f)} fill={colors[f]} opacity={fuel===f?1:0.45} radius={[0,4,4,0]} maxBarSize={14} isAnimationActive={false}/>)}
          </BarChart>
        </ResponsiveContainer>
      </div>}
      {chart.some(c=>c.quality==='reference')&&<p className="text-[11px] text-amber-800 mt-2">* Reference-only legacy estimates.</p>}
      {chart.filter(c=>c.rank===null).length>0&&<p className="text-xs text-gray-500 mt-2">Unranked for {fuelName(fuel)}: {chart.filter(c=>c.rank===null).map(c=>c.name).join(', ')}.</p>}
      <p className="text-xs text-gray-500 mt-2">Use Table view for exact local currency and USD values.</p>
    </div>}
  </div>;
}
