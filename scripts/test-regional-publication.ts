import { buildRegionalHistoryPdf } from '../src/utils/regionalHistoryPdf';
import test from 'node:test';
import assert from 'node:assert/strict';
import { REGIONAL_COUNTRIES } from '../src/lib/regionalData';
import { makeSnapshot, assertFresh, historySeries, validateCorrection, validDate, publicationCsv, rankPublicationRows, publicationChartData, type Publication } from '../src/lib/regionalPublication';
const live={petrol:40,diesel:45,kerosene:42};
test('snapshot preserves ten countries, official SL values, reference status and missing data',()=>{
  const rows=makeSnapshot({SL:{petrol:999,exchangeRateToUSD:20},GM:{petrol:99},BJ:{petrol:750,diesel:765,kerosene:0,exchangeRateToUSD:600}},live,'2026-12-07');
  assert.equal(rows.length,10);assert.equal(rows.some(r=>r.id==='GM'),false);
  assert.deepEqual(rows.find(r=>r.id==='SL')?.local,live);
  assert.equal(rows.find(r=>r.id==='BJ')?.usd.kerosene,0);
  assert.equal(rows.find(r=>r.id==='ML')?.quality,'missing');
  assert.equal(rows.find(r=>r.id==='LR')?.quality,'reference');
  assert.equal(makeSnapshot({},live,'2026-12-07')[0].quality,'reference');
});
test('stale changes rejected',()=>{
  assert.throws(()=>assertFresh({record:{},baseRevision:'missing',official:null},{updatedAt:'new'},live));
  assert.throws(()=>assertFresh({record:{},baseRevision:'missing',official:{...live,petrol:39}},undefined,live));
  assert.doesNotThrow(()=>assertFresh({record:{},baseRevision:'missing',official:live},undefined,live));
});
test('published trends exclude legacy reference and missing; revisions validate',()=>{
  const rows=makeSnapshot({SL:{exchangeRateToUSD:20}},live,'2026-12-07');
  const pub:Publication={id:'x',title:'Test',date:'2026-12-07',notes:'',rows,version:1,kind:'publication'};
  const [point]=historySeries([pub],'petrol');
  assert.equal(point.LR,null);assert.equal(point.ML,null);assert.ok(Number(point.SL)>0);
  assert.throws(()=>validateCorrection([{...rows[0],usd:{...rows[0].usd,petrol:-1}}]));
  assert.equal(validDate('2026-02-30'),false);
  assert.ok(publicationCsv(pub).includes('N/A'));
  assert.equal(REGIONAL_COUNTRIES.length,10);
});

test('branded historical PDF contains ranked archived prices without source or publication notes section',()=>{
  const rows=makeSnapshot({SL:{exchangeRateToUSD:20},BJ:{petrol:750,diesel:765,kerosene:0,exchangeRateToUSD:600,priceSourceUrl:'https://www.globalpetrolprices.com/Benin/'}},live,'2026-12-07');
  const pub:Publication={id:'test',title:'Regional Prices - Test',date:'2026-12-07',notes:'Historical report notes. '.repeat(75),rows,version:2,kind:'publication'};
  const pdf=buildRegionalHistoryPdf(pub,null);
  const output=pdf.output();
  assert.equal(pdf.getNumberOfPages(),1);
  assert.ok(output.includes('REGIONAL PRICE HISTORY'));
  assert.ok(!output.includes('https://www.globalpetrolprices.com/Benin/'));
  assert.ok(!output.includes('Sources and publication notes'));
  assert.ok(!output.includes('Historical report notes.'));
  assert.ok(output.includes('Rank: Petrol'));
  assert.ok(buildRegionalHistoryPdf(pub,null,'diesel').output().includes('Rank: Diesel'));
  assert.ok(output.includes('Page 1 of '));
  assert.ok(output.includes('N/A'));
});

test('history ranks by selected archived USD price without modifying canonical row order',()=>{
  const rows=makeSnapshot({SL:{exchangeRateToUSD:20},BJ:{petrol:750,diesel:1800,kerosene:0,exchangeRateToUSD:600},TG:{petrol:900,diesel:600,kerosene:0,exchangeRateToUSD:600}},live,'2026-12-07');
  const chosen=rows.filter(r=>['SL','BJ','TG','ML'].includes(r.id));
  const before=JSON.stringify(chosen);
  assert.deepEqual(rankPublicationRows(chosen,'petrol').map(x=>[x.row.id,x.rank]),[['BJ',1],['TG',2],['SL',3],['ML',null]]);
  assert.deepEqual(rankPublicationRows(chosen,'diesel').map(x=>x.row.id),['TG','SL','BJ','ML']);
  assert.deepEqual(rankPublicationRows(chosen,'kerosene').map(x=>x.rank),[1,null,null,null]);
  assert.equal(JSON.stringify(chosen),before);
  const pub:Publication={id:'test',title:'Ranked',date:'2026-12-07',notes:'',rows:chosen,version:1,kind:'publication'};
  const csv=publicationCsv(pub,'diesel').split('\r\n');
  assert.ok(csv[0].includes('Rank (diesel USD)'));
  assert.ok(csv[1].startsWith('"1","Togo"'));
});

test('historical chart keeps selected rank order and represents unavailable prices as null',()=>{
  const rows=makeSnapshot({SL:{exchangeRateToUSD:20},BJ:{petrol:750,diesel:1800,kerosene:0,exchangeRateToUSD:600},TG:{petrol:900,diesel:600,kerosene:0,exchangeRateToUSD:600}},live,'2026-12-07');
  const chosen=rows.filter(r=>['SL','BJ','TG','ML','LR'].includes(r.id));
  const original=JSON.stringify(chosen);
  for (const fuel of ['petrol','diesel','kerosene'] as const) {
    const chart=publicationChartData(chosen,fuel);
    assert.deepEqual(chart.map(c=>[c.id,c.rank]),rankPublicationRows(chosen,fuel).map(c=>[c.row.id,c.rank]));
    assert.equal(chart.find(c=>c.id==='ML')?.[fuel],null);
    assert.equal(chart.find(c=>c.id==='BJ')?.kerosene,null);
    assert.equal(chart.find(c=>c.id==='LR')?.quality,'reference');
  }
  assert.equal(JSON.stringify(chosen),original);
});

test('PDF sorts by the selected fuel and prints independent ranks for each fuel',()=>{
  const rows=makeSnapshot({SL:{exchangeRateToUSD:20},BJ:{petrol:750,diesel:1800,kerosene:0,exchangeRateToUSD:600},TG:{petrol:900,diesel:600,kerosene:0,exchangeRateToUSD:600}},live,'2026-12-07').filter(r=>['SL','BJ','TG','ML'].includes(r.id));
  const pub:Publication={id:'rank-test',title:'Rank test',date:'2026-12-07',notes:'',rows,version:1,kind:'publication'};
  for(const fuel of ['petrol','diesel','kerosene'] as const){
    const doc=buildRegionalHistoryPdf(pub,null,fuel);
    const table=(doc as any).lastAutoTable;
    const expected=rankPublicationRows(rows,fuel);
    assert.deepEqual(table.body.map((r:any)=>r.cells[0].text.join(' ')),expected.map(r=>r.row.name));
    for(let i=0;i<expected.length;i++){
      for(const [j,f] of (['petrol','diesel','kerosene'] as const).entries()){
        const rank=rankPublicationRows(rows,f).find(r=>r.row.id===expected[i].row.id)?.rank;
        assert.equal(table.body[i].cells[2+j*3].text.join(' '),String(rank??'N/A'));
      }
    }
    assert.ok(doc.output().includes('Sorted by '+fuel[0].toUpperCase()+fuel.slice(1)));
  }
});
