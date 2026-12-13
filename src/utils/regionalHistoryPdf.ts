import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { drawPdfHeader, getLogoBase64 } from './pdfUtils';
import { formatUSD } from '../lib/regionalData';
import { fuels } from '../lib/regionalEntry';
import type { Publication } from '../lib/regionalPublication';

const safe=(value:unknown)=>String(value??'').replace(/[\u2013\u2014]/g,'-').replace(/[^\x20-\x7e\xa0-\xff\n]/g,'');
const local=(v:number)=>Number.isFinite(v)&&v>0?v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:3}):'N/A';
const date=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)?new Date(v+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}):'N/A';
const stamp=(v?:{seconds:number})=>v&&Number.isFinite(v.seconds)?new Date(v.seconds*1000).toISOString().slice(0,16).replace('T',' ')+' UTC':'N/A';
const quality=(v:string)=>v==='recorded'?'Recorded':v==='reference'?'Reference only':'Unavailable';

/** Shared, branded landscape report for one archived publication (never live prices). */
export function buildRegionalHistoryPdf(p:Publication,logo:string|null) {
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
  section('Archived fuel prices per litre');
  autoTable(doc,{startY:y,margin:{top:42,left:margin,right:margin,bottom:19},theme:'grid',
    head:[[{content:'Country',rowSpan:2},{content:'Currency',rowSpan:2},{content:'Petrol',colSpan:2},{content:'Diesel',colSpan:2},{content:'Kerosene',colSpan:2},{content:'Effective date',rowSpan:2},{content:'Data status',rowSpan:2}],['Local','USD','Local','USD','Local','USD']],
    body:p.rows.map(r=>[safe(r.name),safe(r.currency),...fuels.flatMap(f=>[local(r.local[f]),formatUSD(r.usd[f])]),date(r.effectiveDate),quality(r.quality)]),
    styles:{font:'helvetica',fontSize:8,cellPadding:2,overflow:'linebreak',textColor:[30,41,59],lineColor:[226,232,240],lineWidth:0.15},
    headStyles:{fillColor:[0,114,198],textColor:255,halign:'center',fontStyle:'bold'},
    alternateRowStyles:{fillColor:[248,250,252]},columnStyles:{0:{cellWidth:36},1:{cellWidth:19},2:{halign:'right'},3:{halign:'right'},4:{halign:'right'},5:{halign:'right'},6:{halign:'right'},7:{halign:'right'},8:{cellWidth:27},9:{cellWidth:26}},rowPageBreak:'avoid',
    didParseCell(data){if(data.section==='body'&&p.rows[data.row.index]?.id==='SL'){data.cell.styles.fillColor=[236,253,245];data.cell.styles.fontStyle='bold';}},
    willDrawPage(){if(doc.internal.getCurrentPageInfo().pageNumber>1)header();}
  });
  // Dedicated provenance page avoids crowding the price matrix. AutoTable handles long URLs and notes.
  doc.addPage();y=header();section('Sources and publication notes');
  autoTable(doc,{startY:y,margin:{top:42,left:margin,right:margin,bottom:19},theme:'grid',
    head:[['Country','Effective date','Local units per USD','Source URL / reference']],
    body:p.rows.map(r=>[safe(r.name),date(r.effectiveDate),Number.isFinite(r.rate)&&r.rate>0?r.rate.toLocaleString('en-US',{maximumFractionDigits:6}):'N/A',safe(r.source)||'Not supplied']),
    styles:{font:'helvetica',fontSize:8,cellPadding:2.2,overflow:'linebreak',textColor:[30,41,59],lineColor:[226,232,240],lineWidth:0.15},
    headStyles:{fillColor:[0,114,198],textColor:255},alternateRowStyles:{fillColor:[248,250,252]},columnStyles:{0:{cellWidth:38},1:{cellWidth:29},2:{cellWidth:35,halign:'right'}},rowPageBreak:'avoid',
    willDrawPage(){header();}
  });
  y=(doc as any).lastAutoTable.finalY+8;
  autoTable(doc,{startY:y>height-45?undefined:y,margin:{top:42,left:margin,right:margin,bottom:19},theme:'plain',
    head:[['Publication notes and interpretation']],
    body:[[safe(p.notes)||'No publication notes provided.'],['N/A means unavailable; it does not mean a zero-priced fuel. Recorded prices are captured from saved data. Reference-only prices may contain legacy estimates and should not be treated as verified historical observations.'],['This report represents the selected publication and revision, not current live fuel prices. Official Sierra Leone prices may have changed since publication.']],
    styles:{font:'helvetica',fontSize:9,cellPadding:2.5,overflow:'linebreak',textColor:[51,65,85]},
    headStyles:{fillColor:[232,245,255],textColor:[0,92,160],fontStyle:'bold'},
    willDrawPage(){if(doc.internal.getCurrentPageInfo().pageNumber>1)header();}
  });
  const pages=doc.getNumberOfPages();
  for(let i=1;i<=pages;i++){doc.setPage(i);doc.setDrawColor(226,232,240);doc.setLineWidth(.3);doc.line(margin,height-14,width-margin,height-14);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(100,116,139);doc.text('Salone Fuel Monitor | salonefuelmonitor.com',margin,height-9);doc.text('Page '+i+' of '+pages,width-margin,height-9,{align:'right'});}
  doc.setProperties({title:safe(p.title),subject:'Regional Fuel Price History',author:'Salone Fuel Monitor'});
  return doc;
}
export async function exportRegionalHistoryPdf(p:Publication) {
  const logo=await getLogoBase64();
  const doc=buildRegionalHistoryPdf(p,logo);
  doc.save('regional-price-history-'+p.date+'-r'+p.version+'.pdf');
}
