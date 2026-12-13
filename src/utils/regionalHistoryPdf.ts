import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { drawPdfHeader, getLogoBase64 } from './pdfUtils';
import { formatUSD, type FuelType } from '../lib/regionalData';
import { fuels } from '../lib/regionalEntry';
import { rankPublicationRows, type Publication } from '../lib/regionalPublication';

const safe=(value:unknown)=>String(value??'').replace(/[\u2013\u2014]/g,'-').replace(/[^\x20-\x7e\xa0-\xff\n]/g,'');
const local=(v:number)=>Number.isFinite(v)&&v>0?v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:3}):'N/A';
const date=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)?new Date(v+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}):'N/A';
const stamp=(v?:{seconds:number})=>v&&Number.isFinite(v.seconds)?new Date(v.seconds*1000).toISOString().slice(0,16).replace('T',' ')+' UTC':'N/A';
const quality=(v:string)=>v==='recorded'?'Recorded':v==='reference'?'Reference only':'Unavailable';

/** Shared, branded landscape report for one archived publication (never live prices). */
export function buildRegionalHistoryPdf(p:Publication,logo:string|null,fuel:FuelType='petrol') {
  const doc=new jsPDF({orientation:'landscape',unit:'mm',format:'a4'});
  const width=doc.internal.pageSize.getWidth(),height=doc.internal.pageSize.getHeight(),margin=14,body=width-2*margin;
  const header=()=>drawPdfHeader(doc,'Regional Price History',logo);
  let y=header();
  const section=(title:string)=>{doc.setFont('helvetica','bold');doc.setFontSize(11);doc.setTextColor(0,114,198);doc.text(title,margin,y);y+=4;};
  doc.setTextColor(15,23,42);doc.setFont('helvetica','bold');doc.setFontSize(17);
  const title=doc.splitTextToSize(safe(p.title)||'Regional Fuel Prices',body);
  doc.text(title,margin,y);y+=title.length*7+1;
  doc.setFont('helvetica','normal');doc.setFontSize(9);doc.setTextColor(71,85,105);
  doc.text('Publication date: '+date(p.date)+'   |   '+(p.kind==='baseline'?'Initial baseline':'Published snapshot')+'   |   Revision '+p.version,margin,y);y+=5;
  doc.text('Published: '+stamp(p.publishedAt)+'   |   Last corrected: '+stamp(p.correctedAt),margin,y);y+=7;
  const counts=[['Countries',p.rows.length],['Recorded',p.rows.filter(r=>r.quality==='recorded').length],['Reference only',p.rows.filter(r=>r.quality==='reference').length],['Unavailable',p.rows.filter(r=>r.quality==='missing').length]] as const;
  const cardW=(body-9)/4;
  counts.forEach(([label,n],i)=>{const x=margin+i*(cardW+3);doc.setFillColor(241,245,249);doc.roundedRect(x,y,cardW,15,2,2,'F');doc.setFontSize(8);doc.setTextColor(71,85,105);doc.text(label,x+3,y+5);doc.setFont('helvetica','bold');doc.setFontSize(15);doc.setTextColor(0,114,198);doc.text(String(n),x+3,y+12);doc.setFont('helvetica','normal');});y+=22;
  const ranked=rankPublicationRows(p.rows,fuel);
  const ranks = Object.fromEntries(fuels.map(f=>[f,new Map(rankPublicationRows(p.rows,f).map(({row,rank})=>[row.id,rank]))])) as Record<FuelType,Map<string,number|null>>;
  const selectedGroup = fuels.indexOf(fuel);
  const selectedStart = 2+selectedGroup*3;
  const selectedEnd = selectedStart+2;
  section('Archived fuel prices per litre | Rank: '+fuel[0].toUpperCase()+fuel.slice(1)+' (USD/L, cheapest first)');
  doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(71,85,105);
  doc.text('Sorted by '+fuel[0].toUpperCase()+fuel.slice(1)+' USD/L. Each fuel has its own rank; lowest available price = 1.',margin,y);y+=4;
  doc.text('N/A = unavailable / unranked. Reference only = legacy estimate. Archived prices, not live prices.',margin,y);y+=5;
  autoTable(doc,{startY:y,margin:{top:42,left:margin,right:margin,bottom:19},theme:'grid',
    head:[[{content:'Country',rowSpan:2},{content:'Currency',rowSpan:2},...fuels.map(f=>({content:f[0].toUpperCase()+f.slice(1)+(f===fuel?' (sorted)':''),colSpan:3,styles:{fillColor:f===fuel?[0,94,155] as [number,number,number]:[0,114,198] as [number,number,number]}})),{content:'Effective date',rowSpan:2},{content:'Data status',rowSpan:2}],['Rank','Local','USD','Rank','Local','USD','Rank','Local','USD']],
    body:ranked.map(({row:r})=>[safe(r.name),safe(r.currency),...fuels.flatMap(f=>[String(ranks[f].get(r.id)??'N/A'),r.quality==='missing'?'N/A':local(r.local[f]),r.quality==='missing'?'N/A':formatUSD(r.usd[f])]),date(r.effectiveDate),quality(r.quality)]),
    styles:{font:'helvetica',fontSize:7.7,cellPadding:1.4,overflow:'linebreak',textColor:[30,41,59],lineColor:[226,232,240],lineWidth:0.15},
    headStyles:{fillColor:[0,114,198],textColor:255,halign:'center',fontStyle:'bold'},
    alternateRowStyles:{fillColor:[248,250,252]},columnStyles:{0:{cellWidth:31},1:{cellWidth:15},2:{cellWidth:12,halign:'center'},3:{cellWidth:24,halign:'right'},4:{cellWidth:18,halign:'right'},5:{cellWidth:12,halign:'center'},6:{cellWidth:24,halign:'right'},7:{cellWidth:18,halign:'right'},8:{cellWidth:12,halign:'center'},9:{cellWidth:24,halign:'right'},10:{cellWidth:18,halign:'right'},11:{cellWidth:22},12:{cellWidth:18}},rowPageBreak:'avoid',
    didParseCell(data){
      const col=data.column.index;
      if(data.section==='head'&&data.row.index===1&&col>=selectedStart&&col<=selectedEnd) data.cell.styles.fillColor=[0,94,155];
      if(data.section==='body'){
        if(ranked[data.row.index]?.row.id==='SL'){data.cell.styles.fillColor=[236,253,245];data.cell.styles.fontStyle='bold';}
        if(col>=selectedStart&&col<=selectedEnd){data.cell.styles.fontStyle='bold';data.cell.styles.textColor=[0,94,155];}
      }
    },
    willDrawPage(){if(doc.getNumberOfPages()>1)header();}
  });
  const pages=doc.getNumberOfPages();
  for(let i=1;i<=pages;i++){doc.setPage(i);doc.setDrawColor(226,232,240);doc.setLineWidth(.3);doc.line(margin,height-14,width-margin,height-14);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(100,116,139);doc.text('Salone Fuel Monitor | salonefuelmonitor.com',margin,height-9);doc.text('Page '+i+' of '+pages,width-margin,height-9,{align:'right'});}
  doc.setProperties({title:safe(p.title),subject:'Regional Fuel Price History',author:'Salone Fuel Monitor'});
  return doc;
}
export async function exportRegionalHistoryPdf(p:Publication,fuel:FuelType='petrol') {
  const logo=await getLogoBase64();
  const doc=buildRegionalHistoryPdf(p,logo,fuel);
  doc.save('regional-price-history-'+p.date+'-r'+p.version+'-'+fuel+'.pdf');
}
