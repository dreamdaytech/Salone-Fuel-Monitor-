import type { RegionalCountry, RegionalFuelPrices, FuelType } from './regionalData';

export const fuels: FuelType[] = ['petrol', 'diesel', 'kerosene'];
type Inputs = Record<FuelType, string>;
export type PriceDraft = {
  local: Inputs;
  usd: Inputs;
  mode: 'usd' | 'rate';
  rate: string;
  locked: boolean;
  source: string;
  date: string;
  revision: string;
  review?: boolean;
  stageRevision?: string;
};

export function revision(saved: any) {
  return saved ? JSON.stringify(saved.updatedAt ?? 'legacy') : 'missing';
}

export function activeUSD(saved: any, prices: RegionalFuelPrices) {
  if (saved?.pricingMode !== 'usd') return undefined;
  const values: Partial<RegionalFuelPrices> = {};
  for (const fuel of fuels) {
    const quote = saved.manualUSD?.[fuel];
    if (Number.isFinite(quote) && quote > 0 && saved.quotedLocal?.[fuel] === prices[fuel]) {
      values[fuel] = quote;
    }
  }
  return values;
}

export function makeDraft(country: RegionalCountry, saved: any, live?: Record<string, number>): PriceDraft {
  // Never copy the display-only example prices into an editable record.
  const prices = {} as RegionalFuelPrices;
  for (const fuel of fuels) {
    prices[fuel] = (country.isSierraLeone ? live?.[fuel] : saved?.[fuel]) ?? 0;
  }
  const manual = activeUSD(saved, prices);
  const local = {} as Inputs, usd = {} as Inputs;
  for (const fuel of fuels) {
    local[fuel] = String((country.isSierraLeone ? live?.[fuel] : saved?.[fuel]) ?? '');
    usd[fuel] = String(manual?.[fuel] ?? '');
  }
  return {
    local, usd, mode: manual || !saved ? 'usd' : 'rate',
    rate: String(saved?.exchangeRateToUSD ?? ''),
    locked: saved?.manualLocked ?? !!manual, source: saved?.priceSourceUrl ?? '',
    date: saved?.priceEffectiveDate ?? '', revision: revision(saved)
  };
}

export function impliedRate(draft: PriceDraft) {
  const rates = fuels.map(f => Number(draft.local[f]) / Number(draft.usd[f]))
    .filter(n => Number.isFinite(n) && n > 0).sort((a,b) => a-b);
  const middle = Math.floor(rates.length / 2);
  return rates.length ? (rates[middle] + rates[rates.length - 1 - middle]) / 2 : 0;
}

export function priceRecord(country: RegionalCountry, draft: PriceDraft) {
  const local = {} as RegionalFuelPrices;
  const usd = {} as Partial<RegionalFuelPrices>;
  const manual = draft.mode === 'usd';
  const rate = manual ? impliedRate(draft) : Number(draft.rate);
  for (const f of fuels) {
    local[f] = Number(draft.local[f]);
    if (!Number.isFinite(local[f]) || local[f] < 0 || !draft.local[f].trim())
      throw Error('Enter a valid local price for ' + f);
    if (manual && draft.usd[f].trim()) {
      const value = Number(draft.usd[f]);
      if (!Number.isFinite(value) || value <= 0 || !local[f]) throw Error('Check the price pair for ' + f);
      usd[f] = value;
    }
  }
  if (!Number.isFinite(rate) || rate <= 0 || !fuels.some(f => local[f] > 0))
    throw Error(manual ? 'Enter at least one positive local and USD pair' : 'Check local prices and exchange rate');
  const source = draft.source.trim();
  if (source && !/^https?:\/\//i.test(source)) throw Error('Use an http or https source URL');
  if (source) {
    const url = new URL(source);
    if (url.username || url.password) throw Error('Remove credentials from the URL');
  }
  if (draft.date && (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) ||
      draft.date > new Date().toISOString().slice(0,10))) throw Error('Check the effective date');
  return {
    countryId: country.id, countryName: country.name, currencyCode: country.currencyCode,
    currencySymbol: country.currencySymbol, ...(!country.isSierraLeone ? local : {}),
    pricingMode: draft.mode, exchangeRateToUSD: rate,
    manualUSD: manual ? usd : null, quotedLocal: manual ? local : null,
    manualLocked: draft.locked, priceSourceUrl: source, priceEffectiveDate: draft.date
  };
}
