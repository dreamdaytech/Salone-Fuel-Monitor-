// Run with node --import tsx --test scripts/test-regional-prices.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { REGIONAL_COUNTRIES, computeRegionalData } from '../src/lib/regionalData';
import { activeUSD, makeDraft, priceRecord, impliedRate, fuels } from '../src/lib/regionalEntry';

const sl = REGIONAL_COUNTRIES.find(c => c.id === 'SL')!;
const official = { petrol:40, diesel:45, kerosene:44.24 };
const quote = { petrol:'2.033', diesel:'2.287', kerosene:'2.248' };

test('SL direct USD prices survive save and reload without changing official prices', () => {
  const draft = makeDraft(sl, undefined, official);
  draft.usd = quote;
  const saved = priceRecord(sl,draft);
  assert.equal(impliedRate(draft),45/2.287);
  assert.deepEqual(makeDraft(sl,saved,official).usd,quote);
  assert.equal('petrol' in saved,false);
  const [row] = computeRegionalData([{...sl,prices:official,manualUSD:activeUSD(saved,official)}]);
  assert.deepEqual([row.petrolUSD,row.dieselUSD,row.keroseneUSD],[2.033,2.287,2.248]);
  assert.deepEqual(activeUSD(saved,{...official,kerosene:42}),{petrol:2.033,diesel:2.287});
});

test('legacy rate and mode switch clear direct quotes', () => {
  const draft = makeDraft(sl,{exchangeRateToUSD:23.05},official);
  assert.equal(draft.mode,'rate');
  draft.usd = quote;
  const record = priceRecord(sl,draft);
  assert.equal(record.manualUSD,null);
  assert.equal(record.exchangeRateToUSD,23.05);
  assert.equal(computeRegionalData([{...sl,prices:official,exchangeRateToUSD:23.05}])[0].petrolUSD,40/23.05);
});

test('all ten countries retain partial quotes, metadata and rank by selected fuel', () => {
  const countries = REGIONAL_COUNTRIES.map((c,i) => {
    const local = c.prices.petrol > 0 ? c.prices : { petrol: 750, diesel: 765, kerosene: 1040 };
    const d = makeDraft(c,undefined,{...local});
    if (!c.isSierraLeone) {
      assert.equal(d.local.kerosene,'');
      assert.throws(() => priceRecord(c,d));
      for (const f of fuels) d.local[f] = String(local[f]);
    }
    d.usd.petrol = String(i+1);
    d.usd.diesel = String(REGIONAL_COUNTRIES.length-i);
    d.source = 'https://example.com/';
    d.date = '2020-01-01';
    d.locked = true;
    const saved = priceRecord(c,d);
    assert.deepEqual(makeDraft(c,saved,{...local}), {...d,rate:String(impliedRate(d)),revision:'"legacy"'});
    return {...c, prices:local, manualUSD:activeUSD(saved,local), exchangeRateToUSD:saved.exchangeRateToUSD};
  });
  assert.equal(countries.length,10);
  for (const fuel of fuels) {
    const result = computeRegionalData(countries,fuel);
    result.forEach((c,i) => {
      if (fuel !== 'kerosene') assert.equal(c.rank,fuel === 'petrol' ? i+1 : countries.length-i);
      assert.equal(c.keroseneUSD,c.prices.kerosene/c.exchangeRateToUSD);
      if (c.isSierraLeone) assert.equal(c.petrolDiffPct,0);
    });
  }
});

test('invalid prices, rates and URLs cannot publish', () => {
  const d = makeDraft(sl,undefined,official);
  assert.throws(() => priceRecord(sl,d));
  for (const rate of ['','0','-1','Infinity','NaN']) {
    assert.throws(() => priceRecord(sl,{...d,mode:'rate',rate}));
  }
  assert.throws(() => priceRecord(sl,{...d,usd:{...quote,diesel:'-1'}}));
  assert.throws(() => priceRecord(sl,{...d,usd:quote,source:'javascript:alert(1)'}));
});

test('new countries start unranked; Mali supports unavailable kerosene', () => {
  assert.deepEqual(REGIONAL_COUNTRIES.map(c => c.id), ['SL','LR','GN','GH','NG','SN','CI','BJ','TG','ML']);
  const mali = REGIONAL_COUNTRIES.find(c => c.id === 'ML')!;
  assert.equal(computeRegionalData([mali,sl])[0].rank,0);
  const draft = makeDraft(mali,undefined);
  draft.local = {petrol:'875',diesel:'940',kerosene:'0'};
  draft.usd = {petrol:'1.455',diesel:'1.563',kerosene:''};
  const saved = priceRecord(mali,draft);
  const prices = {petrol:saved.petrol!,diesel:saved.diesel!,kerosene:saved.kerosene!};
  const approved = {...mali,prices,manualUSD:activeUSD(saved,prices),exchangeRateToUSD:saved.exchangeRateToUSD};
  assert.equal(computeRegionalData([approved,sl],'kerosene')[0].rank,0);
  assert.equal(computeRegionalData([approved,sl],'petrol')[0].petrolUSD,1.455);
});
