import { buildRegionalHistoryPdf } from '../src/utils/regionalHistoryPdf';
import test from 'node:test';
import assert from 'node:assert/strict';
import { REGIONAL_COUNTRIES } from '../src/lib/regionalData';
import { makeSnapshot, assertFresh, historySeries, validateCorrection, validDate, publicationCsv, type Publication } from '../src/lib/regionalPublication';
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

test('branded historical PDF contains archived prices, sources and paginated notes',()=>{
  const rows=makeSnapshot({SL:{exchangeRateToUSD:20},BJ:{petrol:750,diesel:765,kerosene:0,exchangeRateToUSD:600,priceSourceUrl:'https://www.globalpetrolprices.com/Benin/'}},live,'2026-12-07');
  const pub:Publication={id:'test',title:'Regional Prices - Test',date:'2026-12-07',notes:'Historical report notes. '.repeat(75),rows,version:2,kind:'publication'};
  const pdf=buildRegionalHistoryPdf(pub,null);
  const output=pdf.output();
  assert.ok(pdf.getNumberOfPages()>=2);
  assert.ok(output.includes('REGIONAL PRICE HISTORY'));
  assert.ok(output.includes('https://www.globalpetrolprices.com/Benin/'));
  assert.ok(output.includes('Page 1 of '));
  assert.ok(output.includes('N/A'));
});
