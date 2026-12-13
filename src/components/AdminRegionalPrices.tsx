import RegionalPriceHistory from './RegionalPriceHistory';
import { emptyWorking, today, type StagedPrice } from '../lib/regionalPublication';
import { watchWorking, saveStaged, discardStaged, publishRegional } from '../lib/regionalPublicationStore';
import { History, Send } from 'lucide-react';
import { fuels, impliedRate, makeDraft, priceRecord, revision, type PriceDraft } from '../lib/regionalEntry';
import React, { useState, useEffect } from 'react';
import { db, collection, doc, setDoc, onSnapshot, serverTimestamp, query, orderBy, limit } from '../firebase';
import {
  Globe, Save, RefreshCw, CheckCircle, AlertTriangle, ExternalLink,
  Edit2, X, Clock, Database, Zap, Info
} from 'lucide-react';
import { toast } from 'sonner';
import {
  REGIONAL_COUNTRIES, formatUSD, formatLocal
} from '../lib/regionalData';

// ─── CORS Proxy Chain ────────────────────────────────────────────────────────
// Proxies tried in order until one succeeds
const CORS_PROXIES = [
  (url: string) => `https://corsproxy.io/?${encodeURIComponent(url)}`,
  (url: string) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url: string) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`,
  (url: string) => `https://thingproxy.freeboard.io/fetch/${url}`,
  (url: string) => `https://corsproxy.org/?${encodeURIComponent(url)}`,
];

// ─── Multi-source config per country ─────────────────────────────────────────
interface ScrapeSource {
  label: string;
  url: string;
  /**
   * CSS selectors tried in order to find the price text in the fetched HTML.
   * The first element matching a parseable number wins.
   */
  priceSelectors: string[];
  /** Which fuel this source covers */
  fuelTypes: ('petrol' | 'diesel' | 'kerosene')[];
  /** Multiply the scraped value by this to get local currency price per litre */
  multiplier?: number;
}

interface CountryScrapeConfig {
  useXofTable?: boolean;
  id: string;
  name: string;
  flag: string;
  sources: ScrapeSource[];
  isSierraLeone?: boolean;
}

const COUNTRY_SCRAPE_CONFIGS: CountryScrapeConfig[] = [
  {
    id: 'SL',
    name: 'Sierra Leone',
    flag: '🇸🇱',
    isSierraLeone: true,
    sources: [
      {
        label: 'GlobalPetrolPrices.com (Main)',
        url: 'https://www.globalpetrolprices.com/Sierra-Leone/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', 'td.highlighted', '.price'],
        fuelTypes: ['petrol', 'diesel', 'kerosene'],
      },
      {
        label: 'GlobalPetrolPrices.com (Petrol)',
        url: 'https://www.globalpetrolprices.com/Sierra-Leone/gasoline_prices/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', 'td.highlighted', '.price'],
        fuelTypes: ['petrol'],
      },
      {
        label: 'GlobalPetrolPrices.com (Diesel)',
        url: 'https://www.globalpetrolprices.com/Sierra-Leone/diesel_prices/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', 'td.highlighted', '.price'],
        fuelTypes: ['diesel'],
      },
    ],
  },
  {
    id: 'LR',
    name: 'Liberia',
    flag: '🇱🇷',
    sources: [
      {
        label: 'GlobalPetrolPrices.com (Main)',
        url: 'https://www.globalpetrolprices.com/Liberia/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', 'td.highlighted', '.price'],
        fuelTypes: ['petrol', 'diesel', 'kerosene'],
      },
      {
        label: 'GlobalPetrolPrices.com (Petrol)',
        url: 'https://www.globalpetrolprices.com/Liberia/gasoline_prices/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', 'td.highlighted', '.price'],
        fuelTypes: ['petrol'],
      },
      {
        label: 'GlobalPetrolPrices.com (Diesel)',
        url: 'https://www.globalpetrolprices.com/Liberia/diesel_prices/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['diesel'],
      },
    ],
  },
  {
    id: 'GN',
    name: 'Guinea',
    flag: '🇬🇳',
    sources: [
      {
        label: 'GlobalPetrolPrices.com (Main)',
        url: 'https://www.globalpetrolprices.com/Guinea/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['petrol', 'diesel', 'kerosene'],
      },
      {
        label: 'GlobalPetrolPrices.com (Petrol)',
        url: 'https://www.globalpetrolprices.com/Guinea/gasoline_prices/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['petrol'],
      },
      {
        label: 'GlobalPetrolPrices.com (Diesel)',
        url: 'https://www.globalpetrolprices.com/Guinea/diesel_prices/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['diesel'],
      },
    ],
  },
  {
    id: 'GH',
    name: 'Ghana',
    flag: '🇬🇭',
    sources: [
      {
        label: 'GlobalPetrolPrices.com (Main)',
        url: 'https://www.globalpetrolprices.com/Ghana/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['petrol', 'diesel', 'kerosene'],
      },
      {
        label: 'GlobalPetrolPrices.com (Petrol)',
        url: 'https://www.globalpetrolprices.com/Ghana/gasoline_prices/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['petrol'],
      },
      {
        label: 'GlobalPetrolPrices.com (Diesel)',
        url: 'https://www.globalpetrolprices.com/Ghana/diesel_prices/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['diesel'],
      },
      {
        label: 'NPA Ghana',
        url: 'https://www.npa.gov.gh/fuel-prices/',
        priceSelectors: ['table td', '.price-table td', 'td', '.fuel-price', 'p'],
        fuelTypes: ['petrol', 'diesel'],
      },
    ],
  },
  {
    id: 'NG',
    name: 'Nigeria',
    flag: '🇳🇬',
    sources: [
      {
        label: 'GlobalPetrolPrices.com (Main)',
        url: 'https://www.globalpetrolprices.com/Nigeria/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['petrol', 'diesel', 'kerosene'],
      },
      {
        label: 'GlobalPetrolPrices.com (Petrol)',
        url: 'https://www.globalpetrolprices.com/Nigeria/gasoline_prices/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['petrol'],
      },
      {
        label: 'GlobalPetrolPrices.com (Diesel)',
        url: 'https://www.globalpetrolprices.com/Nigeria/diesel_prices/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['diesel'],
      },
      {
        label: 'PPPRA Nigeria',
        url: 'https://pppra.gov.ng/pump-price/',
        priceSelectors: ['.price', 'table td', 'strong', 'h3', 'p'],
        fuelTypes: ['petrol', 'diesel', 'kerosene'],
      },
    ],
  },
  {
    id: 'SN',
    name: 'Senegal',
    flag: '🇸🇳',
    sources: [
      {
        label: 'GlobalPetrolPrices.com (Main)',
        url: 'https://www.globalpetrolprices.com/Senegal/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['petrol', 'diesel', 'kerosene'],
      },
      {
        label: 'GlobalPetrolPrices.com (Petrol)',
        url: 'https://www.globalpetrolprices.com/Senegal/gasoline_prices/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['petrol'],
      },
      {
        label: 'GlobalPetrolPrices.com (Diesel)',
        url: 'https://www.globalpetrolprices.com/Senegal/diesel_prices/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['diesel'],
      },
    ],
  },
  {
    id: 'CI',
    name: "Côte d'Ivoire",
    flag: '🇨🇮',
    sources: [
      {
        label: 'GlobalPetrolPrices.com (Main)',
        url: 'https://www.globalpetrolprices.com/Ivory-Coast/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['petrol', 'diesel', 'kerosene'],
      },
      {
        label: 'GlobalPetrolPrices.com (Petrol)',
        url: 'https://www.globalpetrolprices.com/Ivory-Coast/gasoline_prices/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['petrol'],
      },
      {
        label: 'GlobalPetrolPrices.com (Diesel)',
        url: 'https://www.globalpetrolprices.com/Ivory-Coast/diesel_prices/',
        priceSelectors: ['.price_big', 'h2.price', '.hero-price', '.price'],
        fuelTypes: ['diesel'],
      },
    ],
  },
  {
    id: 'BJ', name: 'Benin', flag: '🇧🇯', useXofTable: true,
    sources: [{ label: 'GlobalPetrolPrices.com (Main)', url: 'https://www.globalpetrolprices.com/Benin/', priceSelectors: [], fuelTypes: ['petrol','diesel','kerosene'] }],
  },
  {
    id: 'TG', name: 'Togo', flag: '🇹🇬', useXofTable: true,
    sources: [{ label: 'GlobalPetrolPrices.com (Main)', url: 'https://www.globalpetrolprices.com/Togo/', priceSelectors: [], fuelTypes: ['petrol','diesel','kerosene'] }],
  },
  {
    id: 'ML', name: 'Mali', flag: '🇲🇱', useXofTable: true,
    sources: [{ label: 'GlobalPetrolPrices.com (Main)', url: 'https://www.globalpetrolprices.com/Mali/', priceSelectors: [], fuelTypes: ['petrol','diesel','kerosene'] }],
  },
];

// ─── Price scraper helpers ────────────────────────────────────────────────────

/**
 * Try each CORS proxy in turn. Returns the HTML text of the first success.
 */
async function fetchViaProxy(targetUrl: string): Promise<string | null> {
  for (const buildProxyUrl of CORS_PROXIES) {
    try {
      const res = await fetch(buildProxyUrl(targetUrl), {
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const text = await res.text();
        if (text.length > 500) return text; // ignore empty/error pages
      }
    } catch { /* try next */ }
  }
  return null;
}

/**
 * Parse a price number from raw HTML using a list of CSS selectors.
 * Returns the first valid positive number found, or null.
 */
function extractPrice(html: string, selectors: string[]): { price: number; rawText: string } | null {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  // 1. Try explicit CSS selectors
  for (const sel of selectors) {
    const elements = doc.querySelectorAll(sel);
    for (const el of elements) {
      const text = el.textContent?.trim() || '';
      const match = text.match(/([\d][\d\s,.]+)/);
      if (match) {
        const raw = match[1].replace(/[\s,]/g, '').replace(',', '.');
        const num = parseFloat(raw);
        if (num > 0 && num < 100_000_000) {
          return { price: num, rawText: text.slice(0, 60) };
        }
      }
    }
  }

  // 2. Try JSON-LD structured data
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  for (const script of scripts) {
    try {
      const data = JSON.parse(script.textContent || '');
      const price = data?.offers?.price ?? data?.price;
      if (price && !isNaN(parseFloat(price))) {
        const num = parseFloat(price);
        if (num > 0) return { price: num, rawText: String(price) };
      }
    } catch { /* skip */ }
  }

  // 3. Search full text for price-like patterns (e.g. "GHS 14.50" or "₦1,350")
  const fullText = doc.body?.textContent || '';
  const broadMatch = fullText.match(/(?:price|petrol|diesel|gasoline)[^\d]{0,30}([\d][\d,.]+)/i);
  if (broadMatch) {
    const num = parseFloat(broadMatch[1].replace(',', '.'));
    if (num > 0 && num < 100_000_000) {
      return { price: num, rawText: broadMatch[0].slice(0, 60) };
    }
  }

  return null;
}

// Accept only explicitly labelled XOF/USD per-litre rows; never guess a price.
function extractXofTable(html: string, countryName: string): ScrapeResult | null {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (!doc.querySelector('h1')?.textContent?.trim().toLowerCase().startsWith(countryName.toLowerCase() + ' ')) return null;
  const labels = { 'gasoline prices': 'petrol', 'diesel prices': 'diesel', 'kerosene prices': 'kerosene' } as const;
  const parse = (value: string) => {
    const s = value.trim().replace(/[\s,]/g, '');
    return /^\d+(?:\.\d+)?$/.test(s) ? Number(s) : NaN;
  };
  for (const table of Array.from(doc.querySelectorAll('table'))) {
    const rows = Array.from(table.rows).map(row => Array.from(row.cells).map(cell => cell.textContent?.trim() ?? ''));
    const header = rows.findIndex(row => row.length === 4 && /fuels, price per liter/i.test(row[0]) && row[1] === 'Date' && row[2] === 'XOF' && row[3] === 'USD');
    if (header < 0) continue;
    const result: ScrapeResult = { status: 'partial', usd: {} };
    for (const row of rows.slice(header + 1)) {
      const fuel = labels[row[0]?.toLowerCase() as keyof typeof labels];
      if (!fuel || row.length !== 4) continue;
      const parts = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(row[1]);
      const local = parse(row[2]), usd = parse(row[3]);
      if (!parts || !Number.isFinite(local) || !Number.isFinite(usd) || local <= 0 || usd <= 0) continue;
      const date = parts[3] + '-' + parts[2] + '-' + parts[1];
      if (date > new Date().toISOString().slice(0,10) || (result.date && result.date !== date)) return null;
      result.date = date;
      result[fuel] = local;
      result.usd![fuel] = usd;
    }
    if (fuels.some(f => result[f])) {
      result.status = fuels.every(f => result[f]) ? 'success' : 'partial';
      return result;
    }
  }
  return null;
}
type ScrapeResult = {
  usd?: Partial<Record<(typeof fuels)[number], number>>;
  date?: string;
  petrol?: number;
  diesel?: number;
  kerosene?: number;
  source?: string;
  status: 'success' | 'partial' | 'failed' | 'pending' | 'skipped';
};

export default function AdminRegionalPrices() {

  const [oldLeones, setOldLeones] = useState('');
  const [drafts, setDrafts] = useState<Record<string, PriceDraft>>({});
  const [loaded, setLoaded] = useState(false);
  const [working,setWorking] = useState(emptyWorking);
  const [workingLoaded,setWorkingLoaded] = useState(false);
  const [workingError,setWorkingError] = useState('');
  const [publishOpen,setPublishOpen] = useState(false);
  const [publishTitle,setPublishTitle] = useState('Regional Fuel Prices — '+today());
  const [publishDate,setPublishDate] = useState(today());
  const [publishNotes,setPublishNotes] = useState('');
  useEffect(()=>watchWorking(w=>{setWorking(w);setWorkingLoaded(true);setWorkingError('');},e=>{setWorkingError(e.message);setWorkingLoaded(false);}),[]);
  const [isSaving, setIsSaving] = useState(false);
  const [isScraping, setIsScraping] = useState(false);
  const [scrapeLog, setScrapeLog] = useState<string[]>([]);
  const [lastScrapeTime, setLastScrapeTime] = useState<Date | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<'manual' | 'scrape' | 'history'>('manual');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savedData, setSavedData] = useState<Record<string, any>>({});
  const [scrapeResults, setScrapeResults] = useState<Record<string, ScrapeResult>>({});
  const [slGovPrices, setSlGovPrices] = useState<Record<string, number> | null>(null);

  // World average prices state
  const [worldAvg, setWorldAvg] = useState({
    petrol:   '',
    diesel:   '',
    kerosene: '',
    asOfDate: new Date().toISOString().slice(0, 10),
  });
  const [isSavingWorldAvg, setIsSavingWorldAvg] = useState(false);
  const [worldAvgSaved, setWorldAvgSaved] = useState(false);

  // Load world average from Firestore
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'world_average_prices', 'current'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setWorldAvg({
            petrol:   String(d.petrol   ?? ''),
            diesel:   String(d.diesel   ?? ''),
            kerosene: String(d.kerosene ?? ''),
            asOfDate: d.asOfDate ?? new Date().toISOString().slice(0, 10),
          });
        }
      },
      (err) => console.warn('Could not load world avg prices:', err)
    );
    return () => unsub();
  }, []);

  const handleSaveWorldAvg = async () => {
    setIsSavingWorldAvg(true);
    try {
      await setDoc(doc(db, 'world_average_prices', 'current'), {
        petrol:   parseFloat(worldAvg.petrol)   || null,
        diesel:   parseFloat(worldAvg.diesel)   || null,
        kerosene: parseFloat(worldAvg.kerosene) || null,
        asOfDate: worldAvg.asOfDate,
        updatedAt: serverTimestamp(),
      });
      setWorldAvgSaved(true);
      setTimeout(() => setWorldAvgSaved(false), 3000);
      toast.success('World average prices saved');
    } catch (err) {
      toast.error('Failed to save world average prices');
      console.error(err);
    } finally {
      setIsSavingWorldAvg(false);
    }
  };

  // Sync SL official prices from price_trends (same source as rest of app)
  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'price_trends'), orderBy('effectiveDate', 'desc'), limit(1)),
      (snap) => {
        if (!snap.empty) {
          const data = snap.docs[0].data();
          const petrol   = Number(data.petrolPrice) || null;
          const diesel   = Number(data.dieselPrice) || null;
          const kerosene = Number(data.kerosenePrice) || null;
          if (petrol || diesel || kerosene) {
            setSlGovPrices({ petrol, diesel, kerosene });
          }
        }
      },
      (err) => console.warn('Could not load SL gov prices:', err)
    );
    return () => unsub();
  }, []);

  // Load saved regional prices from Firestore
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'regional_fuel_prices'),
      (snap) => {
        const data: Record<string, any> = {};
        snap.docs.forEach(d => {
          data[d.id] = d.data();
        });
        setSavedData(data);

        setLoaded(true);
      },
      (err) => console.warn('Could not load regional prices:', err)
    );
    return () => unsub();
  }, []);

  const entries = REGIONAL_COUNTRIES.map(c => {
    const stage = working.entries[c.id];
    const merged = stage ? {...savedData[c.id],...stage.record} : savedData[c.id];
    const base = makeDraft(c, merged, slGovPrices);
    base.revision = revision(savedData[c.id]);
    base.stageRevision = JSON.stringify(stage ?? null);
    return { ...c, base, draft: drafts[c.id] ?? base, isDirty: !!drafts[c.id], staged: !!stage };
  });
  type Entry = typeof entries[number];

  function update(entry: Entry, patch: Partial<PriceDraft>) {
    setDrafts(prev => ({ ...prev, [entry.id]: { ...(prev[entry.id] ?? entry.base), ...patch } }));
  }

  function discard(ids: string[]) {
    setDrafts(prev => {
      const next = { ...prev };
      ids.forEach(id => delete next[id]);
      return next;
    });
    setEditingId(id => id && ids.includes(id) ? null : id);
  }

  async function save(rows: Entry[]) {
    if (!loaded || !workingLoaded || !rows.length || isSaving) return;
    setIsSaving(true);
    try {
      const changes: Record<string,StagedPrice> = {};
      for (const row of rows) {
        if (row.draft.stageRevision !== row.base.stageRevision) throw Error(row.name+' draft changed in another session. Cancel and review the latest draft.');
        if (row.isSierraLeone && fuels.some(f=>!slGovPrices?.[f] || row.base.local[f]!==row.draft.local[f])) throw Error('Check Price Trends and reopen Sierra Leone before saving.');
        if (row.draft.review && row.base.locked) throw Error(row.name+' is locked against scraping.');
        changes[row.id] = {record:priceRecord(row,row.draft),baseRevision:row.draft.revision,official:row.isSierraLeone?{petrol:Number(row.draft.local.petrol),diesel:Number(row.draft.local.diesel),kerosene:Number(row.draft.local.kerosene)}:null};
      }
      setWorking(await saveStaged(working.version,changes));
      discard(rows.map(row=>row.id));
      toast.success('Drafts saved. Public prices are unchanged until Publish Prices.');
    } catch(e) { toast.error((e as Error).message); }
    finally { setIsSaving(false); }
  }

  async function publishAll() {
    if (isSaving||!workingLoaded||!loaded||Object.keys(drafts).length) return;
    setIsSaving(true);
    try {
      setWorking(await publishRegional(working.version,publishTitle,publishDate,publishNotes));
      setPublishOpen(false);setPublishNotes('');
      toast.success('Regional prices published — complete historical snapshot created.');
    } catch(e) {toast.error((e as Error).message);}
    finally{setIsSaving(false);}
  }

  async function removeStaged(id:string) {
    if(isSaving||!workingLoaded)return;
    setIsSaving(true);
    try{setWorking(await discardStaged(working.version,id));discard([id]);toast.success('Saved draft discarded.');}
    catch(e){toast.error((e as Error).message);}finally{setIsSaving(false);}
  }

  function review(entry: Entry, result: ScrapeResult) {
    if (entry.isDirty || entry.base.locked || entry.isSierraLeone) return;
    const local = { ...entry.base.local };
    const usd = { ...entry.base.usd };
    for (const fuel of fuels) {
      if (!result[fuel]) {
        if (result.usd && !local[fuel]) local[fuel] = '0';
        continue;
      }
      local[fuel] = String(result[fuel]);
      if (result.usd?.[fuel]) usd[fuel] = String(result.usd[fuel]);
      else if (local[fuel] !== entry.base.local[fuel]) usd[fuel] = '';
    }
    update(entry, { local, usd, ...(result.usd ? { mode: 'usd' as const, locked: true } : {}), source: result.source || '', date: result.date || '', review: true });
    setEditingId(entry.id);
    setActiveSubTab('manual');
    requestAnimationFrame(() => document.getElementById('price-' + entry.id)?.scrollIntoView({block:'center'}));
  }

  // ── Real Multi-Source Scrape Engine ─────────────────────────────────────
  const handleScrape = async () => {
    setIsScraping(true);
    setScrapeLog([]);
    setScrapeResults({});
    const log: string[] = [];
    const results: Record<string, ScrapeResult> = {};

    const addLog = (line: string) => {
      log.push(line);
      setScrapeLog([...log]);
    };

    addLog(`[${ new Date().toLocaleTimeString()}] === Salone Fuel Monitor — Regional Price Scraper ===`);
    addLog(`[${ new Date().toLocaleTimeString()}] Searching ${COUNTRY_SCRAPE_CONFIGS.length} countries across ${CORS_PROXIES.length} CORS proxies...`);
    addLog('');

    for (const country of COUNTRY_SCRAPE_CONFIGS) {
      // Sierra Leone: always from Firebase
      if (country.isSierraLeone) {
        addLog(`[${ new Date().toLocaleTimeString()}] ${country.flag} ${country.name}: Using live Firebase data — skipping web scrape.`);
        results[country.id] = { status: 'skipped' };
        setScrapeResults({ ...results });
        continue;
      }

      addLog(`[${ new Date().toLocaleTimeString()}] ${country.flag} ${country.name}: Starting scrape (${country.sources.length} sources)...`);
      results[country.id] = { status: 'pending' };
      setScrapeResults({ ...results });

      if (country.useXofTable) {
        const source = country.sources[0];
        const html = await fetchViaProxy(source.url);
        const found = html ? extractXofTable(html, country.name) : null;
        results[country.id] = found ? { ...found, source: source.url } : { status: 'failed' };
        setScrapeResults({ ...results });
        addLog(found ? '  -> Dated XOF/USD quotes ready for review. No prices saved.' : '  -> No verified table found. Use manual entry.');
        continue;
      }
      let petrolFound: number | undefined;
      let dieselFound: number | undefined;
      let bestSource = '';

      for (const source of country.sources) {
        // A single extracted number cannot identify multiple fuel types.
        if (source.fuelTypes.length !== 1) continue;
        addLog(`  -> Trying: ${source.label} (${source.url})`);

        const html = await fetchViaProxy(source.url);

        if (!html) {
          addLog(`  -> Proxy chain exhausted for ${source.label} — blocked or unreachable.`);
          continue;
        }

        const extracted = extractPrice(html, source.priceSelectors);

        if (extracted) {
          addLog(`  -> Found: "${extracted.rawText.trim()}" => ${extracted.price} (${source.label})`);
          if (source.fuelTypes.includes('petrol') && !petrolFound) {
            petrolFound = extracted.price;
            bestSource = source.url;
          }
          if (source.fuelTypes.includes('diesel') && !dieselFound) {
            dieselFound = extracted.price;
            bestSource ||= source.url;
          }
        } else {
          addLog(`  -> No parseable price found on ${source.label}.`);
        }
      }

      const hasAny = petrolFound !== undefined || dieselFound !== undefined;

      if (hasAny) {
        results[country.id] = {
          petrol: petrolFound,
          diesel: dieselFound,
          source: bestSource,
          status: (petrolFound && dieselFound) ? 'success' : 'partial',
        };
        setScrapeResults({ ...results });

        addLog('  -> Ready for manual review. No prices saved.');
      } else {
        results[country.id] = { status: 'failed' };
        setScrapeResults({ ...results });
        addLog(`  -> Could not retrieve prices for ${country.name}. Admin manual entry required.`);
      }

      addLog('');
    }

    const succeeded = Object.values(results).filter(r => r.status === 'success' || r.status === 'partial').length;
    const failed    = Object.values(results).filter(r => r.status === 'failed').length;

    addLog(`[${ new Date().toLocaleTimeString()}] === Scrape complete: ${succeeded} ready for review, ${failed} failed ===`);
    setLastScrapeTime(new Date());
    setIsScraping(false);
    if (succeeded > 0) toast.success(`${succeeded} countries ready for review`);
    if (failed > 0) toast.warning(`${failed} countries need manual entry`);
  };

  const dirtyCount = entries.filter(e => e.isDirty && !e.draft.review).length;
  const stagedCount = Object.keys(working.entries).length;

  return (
    <div className="max-w-6xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="bg-emerald-100 p-2 rounded-xl">
            <Globe className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-surface-900">Regional Fuel Prices</h2>
            <p className="text-sm text-gray-500">Manage fuel price data for West African comparison engine</p>
          </div>
        </div>
      </div>

      {/* Sub-tab switcher */}
      <div className="flex flex-wrap bg-gray-100 rounded-xl p-1 gap-1 w-fit mb-6">
        <button
          onClick={() => setActiveSubTab('manual')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
            activeSubTab === 'manual' ? 'bg-white shadow-sm text-primary' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          <Database className="w-4 h-4" /> Manual Entry
        </button>
        <button
          onClick={() => setActiveSubTab('scrape')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
            activeSubTab === 'scrape' ? 'bg-white shadow-sm text-primary' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          <Zap className="w-4 h-4" /> Auto Scrape
        </button>
        <button onClick={()=>setActiveSubTab('history')} className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${activeSubTab==='history'?'bg-white shadow-sm text-primary':'text-gray-500 hover:text-gray-700'}`}><History className="w-4 h-4"/> Price History</button>
      </div>

      {workingError&&<p className="rounded-xl bg-amber-50 p-3 mb-4 text-sm text-amber-800">Draft service unavailable: {workingError}. Public prices are unchanged.</p>}
      {activeSubTab==='history'&&<RegionalPriceHistory latestId={working.latestId}/>}
      {/* ── Option A: Manual Entry ── */}
      {activeSubTab === 'manual' && (
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-2 text-sm text-gray-500">
              {stagedCount>0&&<span className="text-xs text-emerald-700 font-semibold">{stagedCount} saved draft(s)</span>}
              {dirtyCount > 0 && (
                <span className="bg-amber-100 text-amber-700 px-2.5 py-1 rounded-full text-xs font-bold">
                  {dirtyCount} unsaved change{dirtyCount > 1 ? 's' : ''}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
            <button
              onClick={() => save(entries.filter(e => e.isDirty && !e.draft.review))}
              disabled={isSaving || !workingLoaded || dirtyCount === 0}
              className="flex items-center justify-center gap-2 px-4 py-2 bg-primary text-white text-sm font-bold rounded-xl hover:bg-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors w-full sm:w-auto"
            >
              {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Changes
            </button>
            <button disabled={isSaving||!workingLoaded||!loaded||!slGovPrices||Object.keys(drafts).length>0} onClick={()=>setPublishOpen(v=>!v)} className="flex items-center justify-center gap-2 px-4 py-2 bg-primary text-white text-sm font-bold rounded-xl disabled:opacity-50"><Send className="w-4 h-4"/> Publish Prices</button>
            </div>
          </div>
          <p className="mb-3 text-xs text-gray-500">Save changes or approve scraped prices as drafts, then publish all {REGIONAL_COUNTRIES.length} countries together. Save or cancel all open edits before publishing.</p>
          {publishOpen&&<fieldset disabled={isSaving} className="mb-4 bg-white border rounded-2xl p-4 space-y-3 text-sm">
            <h3 className="font-bold">Publish Regional Fuel Prices</h3>
            <p className="text-xs text-gray-500">{REGIONAL_COUNTRIES.length} countries · {stagedCount} changed · all countries included in history. Missing prices remain N/A; legacy reference data is labelled.</p>
            <div className="grid gap-2 sm:grid-cols-2"><label>Publication title<input className="block w-full rounded border p-2" maxLength={160} value={publishTitle} onChange={e=>setPublishTitle(e.target.value)}/></label><label>Publication date<input type="date" max={today()} className="block w-full rounded border p-2" value={publishDate} onChange={e=>setPublishDate(e.target.value)}/></label></div>
            <label className="block">Public publication notes (optional)<textarea maxLength={2000} className="block w-full rounded border p-2" value={publishNotes} onChange={e=>setPublishNotes(e.target.value)}/></label>
            <div className="flex gap-2"><button onClick={()=>setPublishOpen(false)} className="rounded-xl border px-3 py-2">Cancel</button><button disabled={isSaving||!workingLoaded||!loaded||!!Object.keys(drafts).length||!publishTitle.trim()||!publishDate} onClick={publishAll} className="rounded-xl bg-primary text-white px-4 py-2 font-bold disabled:opacity-50">Publish All Regional Prices</button></div>
          </fieldset>}

          {/* World Average Prices Card */}
          <div className="bg-white rounded-2xl border border-blue-200 shadow-sm overflow-hidden mb-4">
            <div className="flex items-center justify-between p-4 border-b border-blue-100 bg-blue-50">
              <div>
                <h3 className="font-bold text-blue-900 text-sm flex items-center gap-2">
                  <Globe className="w-4 h-4 text-blue-500" />
                  World Average Fuel Prices
                </h3>
                <p className="text-xs text-blue-600 mt-0.5">Reference benchmark shown on the public comparison page (USD per litre)</p>
              </div>
              <button
                onClick={handleSaveWorldAvg}
                disabled={isSavingWorldAvg}
                className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white text-xs font-bold rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {isSavingWorldAvg
                  ? <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  : worldAvgSaved
                  ? <CheckCircle className="w-3.5 h-3.5" />
                  : <Save className="w-3.5 h-3.5" />
                }
                {worldAvgSaved ? 'Saved!' : 'Save'}
              </button>
            </div>
            <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
              {/* Date */}
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">As Of Date</label>
                <input
                  type="date"
                  value={worldAvg.asOfDate}
                  onChange={e => setWorldAvg(prev => ({ ...prev, asOfDate: e.target.value }))}
                  className="w-full text-sm font-semibold bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300 focus:border-blue-400"
                />
              </div>
              {/* Petrol */}
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-emerald-600 mb-1.5">Petrol (USD/L)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400">$</span>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={worldAvg.petrol}
                    onChange={e => setWorldAvg(prev => ({ ...prev, petrol: e.target.value }))}
                    placeholder="1.330"
                    className="w-full pl-6 pr-3 py-2 text-sm font-bold bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-300 focus:border-emerald-400"
                  />
                </div>
              </div>
              {/* Diesel */}
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-blue-600 mb-1.5">Diesel (USD/L)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400">$</span>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={worldAvg.diesel}
                    onChange={e => setWorldAvg(prev => ({ ...prev, diesel: e.target.value }))}
                    placeholder="1.270"
                    className="w-full pl-6 pr-3 py-2 text-sm font-bold bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-300 focus:border-blue-400"
                  />
                </div>
              </div>
              {/* Kerosene */}
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-amber-600 mb-1.5">Kerosene (USD/L)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400">$</span>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={worldAvg.kerosene}
                    onChange={e => setWorldAvg(prev => ({ ...prev, kerosene: e.target.value }))}
                    placeholder="1.100"
                    className="w-full pl-6 pr-3 py-2 text-sm font-bold bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-300 focus:border-amber-400"
                  />
                </div>
              </div>
            </div>
            {worldAvg.petrol && worldAvg.diesel && (
              <div className="px-4 pb-4">
                <p className="text-xs text-gray-400">
                  World avg as of <strong>{new Date(worldAvg.asOfDate + 'T00:00:00').toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' })}</strong>:
                  &nbsp;Petrol <strong className="text-emerald-700">${worldAvg.petrol}/L</strong>
                  &nbsp;· Diesel <strong className="text-blue-700">${worldAvg.diesel}/L</strong>
                  {worldAvg.kerosene && <>&nbsp;· Kerosene <strong className="text-amber-700">${worldAvg.kerosene}/L</strong></>}
                </p>
              </div>
            )}
          </div>

          {/* SL note */}
          <div className="flex items-start gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 mb-4 text-xs text-emerald-700">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <p>
              <strong>Sierra Leone</strong> prices are managed via the <em>Price Trends Management</em> tab and read automatically from the live database.
              Enter regional USD quotes or an exchange rate here. Official local prices stay unchanged.
            </p>
          </div>

          <div className="space-y-3">
            {entries.map(entry => {
              const isEditing = editingId === entry.id;
              const saved = working.entries[entry.id]?.record ?? savedData[entry.id];
              const d = entry.draft;
              const manual = d.mode === 'usd' && (!!saved || entry.isDirty || isEditing);
              const rate = manual && (entry.isDirty || isEditing) ? impliedRate(d) : Number(d.rate);
              const hasRate = Number.isFinite(rate) && rate > 0;
              const mismatch = manual && hasRate && fuels.some(f => Number(d.usd[f]) > 0 &&
                Math.abs(Number(d.local[f]) / Number(d.usd[f]) / rate - 1) > 0.02);
              return (
                <div
                  key={entry.id} id={'price-' + entry.id}
                  className={`bg-white rounded-2xl border shadow-sm overflow-hidden transition-all ${
                    entry.isDirty ? 'border-amber-300' : 'border-gray-200'
                  } ${entry.isSierraLeone ? 'ring-2 ring-emerald-200' : ''}`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 gap-4">
                    <div className="flex items-start sm:items-center gap-3">
                      <span className="text-2xl mt-1 sm:mt-0">{entry.flag}</span>
                      <div>
                        <div className="flex items-center flex-wrap gap-2">
                          <p className="font-bold text-surface-900 text-sm">{entry.name}</p>
                          {entry.isSierraLeone && (
                            <span className="text-[10px] font-bold bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full whitespace-nowrap">{slGovPrices ? 'LIVE DATA' : 'WAITING FOR DATA'}</span>
                          )}
                          {entry.staged&&working.entries[entry.id].baseRevision!==revision(savedData[entry.id])&&<span className="text-xs text-amber-800">Public data changed — review draft</span>}
                          {entry.staged&&!entry.isDirty&&<span className="text-[10px] font-bold bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full">DRAFT SAVED</span>}
                          {entry.isDirty && (
                            <span className="text-[10px] font-bold bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full whitespace-nowrap">UNSAVED</span>
                          )}
                        </div>
                        <p className="text-xs text-gray-400">{entry.currencyCode} ({entry.currencySymbol})</p>
                        {['BJ','TG','ML'].includes(entry.id) && <a href={entry.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline">Price source</a>}
                      </div>
                    </div>
                    <div className="flex items-center self-end sm:self-auto gap-2">
                      {entry.staged&&!isEditing&&!entry.isDirty&&<button disabled={isSaving||!workingLoaded} onClick={()=>removeStaged(entry.id)} className="text-xs text-gray-500 underline">Discard draft</button>}
                      {saved && !entry.staged && !isEditing && !entry.isDirty && (
                        <span className="text-xs text-gray-400 flex items-center gap-1">
                          <CheckCircle className="w-3 h-3 text-emerald-500" />
                          Saved
                        </span>
                      )}
                      <button
                        disabled={isSaving || !loaded || !workingLoaded || (entry.isSierraLeone && !slGovPrices)}
                        onClick={() => isEditing ? discard([entry.id]) : setEditingId(entry.id)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-gray-600 hover:bg-gray-100 border border-gray-200 transition-colors"
                      >
                        {isEditing ? <X className="w-3.5 h-3.5" /> : <Edit2 className="w-3.5 h-3.5" />}
                        {isEditing ? 'Cancel' : 'Edit'}
                      </button>
                      {isEditing && (
                        <button
                          onClick={() => save([entry])}
                          disabled={isSaving || !entry.isDirty}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-primary text-white hover:bg-emerald-600 disabled:opacity-50 transition-colors"
                        >
                          <Save className="w-3.5 h-3.5" /> {d.review ? "Approve & save draft" : "Save Draft"}
                        </button>
                      )}
                    </div>
                  </div>

                  <fieldset disabled={isSaving} className="min-w-0 px-4 pb-4 text-xs">
                    {isEditing && (
                      <div className="mb-3 space-y-3">
                        {d.review && <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
                          Verify the source, units and date before approval. Previous prices in {entry.currencyCode}/L
                          {fuels.map(f => ' • ' + f + ' ' + entry.base.local[f])}. Bulk save excludes this review.
                        </p>}
                        <div className="flex flex-wrap items-center gap-3">
                          <select aria-label="Pricing mode" className="rounded-lg border p-2 font-semibold"
                            value={d.mode} onChange={e => update(entry, { mode: e.target.value as PriceDraft['mode'],
                              locked: e.target.value === 'usd' || d.locked })}>
                            <option value="usd">Manual USD prices</option>
                            <option value="rate">Manual exchange rate</option>
                          </select>
                          {!entry.isSierraLeone && <label className="flex items-center gap-2">
                            <input type="checkbox" checked={d.locked} onChange={e => update(entry, {locked:e.target.checked})}/>
                            Lock against Auto Scrape
                          </label>}
                        </div>
                        {!manual && <p>Type in a USD/L field to switch to manual USD prices. Grey amounts are calculated from the rate.</p>}
                        {manual && <p>Enter USD per litre. Blank USD fields use the median implied rate.
                          Changing the local price clears its paired USD quote.</p>}
                        {entry.isSierraLeone && <label className="block text-gray-600">
                          Convert old SLL per litre for comparison
                          <input type="number" min="0" step="any" placeholder="40000" className="mx-2 w-24 rounded border p-1"
                            value={oldLeones} onChange={e => setOldLeones(e.target.value)} />
                          <output>{Number(oldLeones) > 0 ? 'NLe ' + (Number(oldLeones) / 1000).toFixed(3) : ''}</output>
                        </label>}
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {fuels.map(f => {
                        const price = Number(d.local[f]);
                        const usd = manual && d.usd[f] ? Number(d.usd[f]) : price / rate;
                        return <div key={f} className="rounded-xl bg-gray-50 p-3">
                          <p className="mb-1 font-bold uppercase text-gray-500">{f}</p>
                          {isEditing && !entry.isSierraLeone ?
                            <label>{entry.currencyCode}/L
                              <input type="number" step="any" min="0" value={d.local[f]}
                                className="w-full rounded border p-1 text-sm"
                                onChange={e => update(entry, {local:{...d.local,[f]:e.target.value}, usd:{...d.usd,[f]:''}})} />
                            </label> : <p className="text-sm font-bold">{d.local[f] ? formatLocal(price,entry.currencySymbol) : "—"}</p>}
                          {isEditing ?
                            <label className="mt-2 block">USD/L
                              <input type="number" min="0" step="any" aria-label={f + ' USD per litre'}
                                value={manual ? d.usd[f] : ''}
                                placeholder={hasRate && price > 0 ? formatUSD(price/rate) : 'Enter USD'}
                                className="w-full rounded border p-1 text-sm"
                                onChange={e => update(entry,{mode:'usd',usd:{...d.usd,[f]:e.target.value},locked:true})}/>
                            </label> :
                            <p className="mt-1 text-gray-600">{Number.isFinite(usd) && usd > 0 ? formatUSD(usd) : '—'}
                              {manual && d.usd[f] && ' • Manual'}</p>}
                        </div>;
                      })}
                      <div className="rounded-xl bg-blue-50 p-3 text-blue-800">
                        <p className="mb-1 font-bold">{manual ? 'Implied rate' : 'Rate per $1'}</p>
                        {isEditing && !manual ?
                          <input aria-label="Rate per USD" className="w-full rounded border p-1" type="number" step="any"
                            min="0" value={d.rate} onChange={e => update(entry,{rate:e.target.value})}/> :
                          <strong>{hasRate ? rate.toLocaleString('en-US',{maximumFractionDigits:6}) : '—'}</strong>}
                        <p>{entry.currencyCode}/USD</p>
                      </div>
                    </div>
                    {entry.isSierraLeone && saved?.pricingMode === 'usd' && fuels.some(f => saved.manualUSD?.[f] && saved.quotedLocal?.[f] !== Number(entry.base.local[f])) &&
                      <p className="mt-2 text-amber-800">Official prices changed. Review the affected USD quotes. The saved rate applies until then.</p>}
                    {mismatch && <p role="alert" className="mt-2 text-amber-800">Implied rates differ by over 2% from the median. Check units and dates.</p>}
                    {isEditing && !entry.isSierraLeone && <p className="mt-2 text-gray-500">Use 0 for an unavailable local price. Verify that all prices are per litre.</p>}
                    {isEditing && <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <label>Source URL (public)<input type="url" className="block w-full rounded border p-2"
                        value={d.source} onChange={e => update(entry,{source:e.target.value})}/></label>
                      <label>Effective date<input type="date" className="block w-full rounded border p-2"
                        value={d.date} onChange={e => update(entry,{date:e.target.value})}/></label>
                    </div>}
                  </fieldset>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Option B: Auto Scrape ── */}
      {activeSubTab === 'scrape' && (
        <div>
          {/* Info banner */}
          <div className="flex items-start gap-3 bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 mb-6">
            <Info className="w-5 h-5 text-blue-500 shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-bold text-blue-800 mb-1">Multi-Source Web Scraper</p>
              <p className="text-blue-700">
                Searches <strong>GlobalPetrolPrices.com</strong> and government fuel authority pages
                for each country using a CORS proxy chain. Sierra Leone always reads from the live
                Firebase database. Review the results in Manual Entry and save drafts before the general publication. Missing prices stay unchanged.
              </p>
            </div>
          </div>

          {/* Reference List of Supported Targets */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 mb-6">
            <h3 className="font-bold text-surface-900 text-sm mb-3">Supported Scrape Targets</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
              
              {/* Main Links */}
              <div>
                <p className="font-semibold text-gray-700 mb-2">Countries on GlobalPetrolPrices.com</p>
                <ul className="space-y-1">
                  <li><a href="https://www.globalpetrolprices.com/Sierra-Leone/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">Sierra-Leone</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Nigeria/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">Nigeria</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Ghana/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">Ghana</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Senegal/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">Senegal</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Liberia/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">Liberia</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Guinea/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">Guinea</a></li>
                  {COUNTRY_SCRAPE_CONFIGS.filter(c => c.useXofTable).map(c => <li key={c.id}><a href={c.sources[0].url + ''} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">{c.name}</a></li>)}
                  <li><a href="https://www.globalpetrolprices.com/Ivory-Coast/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">Ivory-Coast</a></li>
                </ul>
              </div>

              {/* Gasoline Links */}
              <div>
                <p className="font-semibold text-gray-700 mb-2">Gasoline prices</p>
                <ol className="space-y-1 list-decimal list-inside text-gray-600">
                  <li><a href="https://www.globalpetrolprices.com/Sierra-Leone/gasoline_prices/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline inline">Sierra-Leone/gasoline_prices/</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Ghana/gasoline_prices/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline inline">Ghana/gasoline_prices/</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Ivory-Coast/gasoline_prices/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline inline">Ivory-Coast/gasoline_prices/</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Senegal/gasoline_prices/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline inline">Senegal/gasoline_prices/</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Liberia/gasoline_prices/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline inline">Liberia/gasoline_prices/</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Guinea/gasoline_prices/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline inline">Guinea/gasoline_prices/</a></li>
                  {COUNTRY_SCRAPE_CONFIGS.filter(c => c.useXofTable).map(c => <li key={c.id}><a href={c.sources[0].url + 'gasoline_prices/'} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">{c.name}/gasoline_prices/</a></li>)}
                  <li><a href="https://www.globalpetrolprices.com/Nigeria/gasoline_prices/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline inline">Nigeria/gasoline_prices/</a></li>
                </ol>
              </div>

              {/* Diesel Links */}
              <div>
                <p className="font-semibold text-gray-700 mb-2">Diesel prices</p>
                <ol className="space-y-1 list-decimal list-inside text-gray-600">
                  <li><a href="https://www.globalpetrolprices.com/Nigeria/diesel_prices/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline inline">Nigeria/diesel_prices/</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Ghana/diesel_prices/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline inline">Ghana/diesel_prices/</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Sierra-Leone/diesel_prices/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline inline">Sierra-Leone/diesel_prices/</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Ivory-Coast/diesel_prices/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline inline">Ivory-Coast/diesel_prices/</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Senegal/diesel_prices/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline inline">Senegal/diesel_prices/</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Liberia/diesel_prices/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline inline">Liberia/diesel_prices/</a></li>
                  <li><a href="https://www.globalpetrolprices.com/Guinea/diesel_prices/" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline inline">Guinea/diesel_prices/</a></li>
                  {COUNTRY_SCRAPE_CONFIGS.filter(c => c.useXofTable).map(c => <li key={c.id}><a href={c.sources[0].url + 'diesel_prices/'} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">{c.name}/diesel_prices/</a></li>)}
                </ol>
              </div>

            </div>
          </div>

          {/* Per-country results grid */}
          {Object.keys(scrapeResults).length > 0 && (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden mb-6">
              <div className="p-4 border-b border-gray-100 flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-surface-900 text-sm">Scrape Results</h3>
                  <p className="text-xs text-gray-400">Latest prices retrieved per country</p>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="flex items-center gap-1 text-emerald-700 font-bold">
                    <CheckCircle className="w-3.5 h-3.5" />
                    {Object.values(scrapeResults).filter(r => r.status === 'success').length} success
                  </span>
                  <span className="flex items-center gap-1 text-amber-600 font-bold">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {Object.values(scrapeResults).filter(r => r.status === 'partial').length} partial
                  </span>
                  <span className="flex items-center gap-1 text-red-500 font-bold">
                    <X className="w-3.5 h-3.5" />
                    {Object.values(scrapeResults).filter(r => r.status === 'failed').length} failed
                  </span>
                </div>
              </div>
              <div className="divide-y divide-gray-50">
                {COUNTRY_SCRAPE_CONFIGS.map(cfg => {
                  const result = scrapeResults[cfg.id];
                  const entry = entries.find(e => e.id === cfg.id);
                  if (!result) return null;

                  const statusStyle =
                    result.status === 'success' ? 'bg-emerald-100 text-emerald-700' :
                    result.status === 'partial'  ? 'bg-amber-100 text-amber-700' :
                    result.status === 'skipped'  ? 'bg-blue-100 text-blue-600' :
                    result.status === 'pending'  ? 'bg-gray-100 text-gray-500' :
                                                   'bg-red-100 text-red-600';
                  const statusLabel =
                    result.status === 'success' ? 'Found' :
                    result.status === 'partial'  ? '~ Partial' :
                    result.status === 'skipped'  ? '⬡ Live DB' :
                    result.status === 'pending'  ? '… Scanning' :
                                                   '✗ Failed';

                  return (
                    <div key={cfg.id} className="flex flex-wrap items-center justify-between px-4 py-3 gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-xl shrink-0">{cfg.flag}</span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-surface-900">{cfg.name}</p>
                          <div className="flex flex-col gap-0.5 mt-1">
                            {cfg.sources.map((s, idx) => (
                              <a
                                key={idx}
                                href={s.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[10px] text-blue-500 hover:underline flex items-center gap-1 truncate"
                              >
                                <span className="font-medium text-gray-500">[{s.label}]</span>
                                {s.url.replace('https://www.', '')}
                                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                              </a>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        {entry && (result.petrol || result.diesel || result.kerosene) && (
                          <button disabled={entry.isDirty || entry.base.locked || !loaded || !workingLoaded || isSaving}
                            onClick={() => review(entry,result)} className="rounded border p-2 text-xs disabled:opacity-50">
                            {entry.base.locked ? 'Locked' : entry.isDirty ? 'Draft open' : 'Review'}
                          </button>
                        )}
                        {/* Prices found */}
                        {(result.petrol || result.diesel || result.kerosene) && entry && (
                          <div className="flex gap-2 text-xs font-mono">
                            {result.petrol && (
                              <span className="bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded-lg font-bold">
                                P: {entry.currencyCode} {result.petrol.toLocaleString()}
                              </span>
                            )}
                            {result.diesel && (
                              <span className="bg-blue-50 text-blue-800 px-2 py-0.5 rounded-lg font-bold">
                                D: {entry.currencyCode} {result.diesel.toLocaleString()}
                              </span>
                            )}
                            {result.kerosene && (
                              <span className="bg-amber-50 text-amber-800 px-2 py-0.5 rounded-lg font-bold hidden sm:inline">
                                K: {entry.currencyCode} {result.kerosene.toLocaleString()}
                              </span>
                            )}
                          </div>
                        )}
                        <span className={`text-xs font-bold px-2.5 py-1 rounded-full whitespace-nowrap ${statusStyle}`}>
                          {statusLabel}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Trigger button */}
          <div className="flex items-center gap-4 mb-5">
            <button
              onClick={handleScrape}
              disabled={isScraping}
              className="flex items-center gap-2 px-6 py-3 bg-primary text-white font-bold rounded-xl hover:bg-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-lg shadow-emerald-500/20"
            >
              {isScraping
                ? <><RefreshCw className="w-4 h-4 animate-spin" /> Scanning the web...</>
                : <><Zap className="w-4 h-4" /> Fetch Latest Prices</>
              }
            </button>
            {lastScrapeTime && (
              <p className="text-xs text-gray-500 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                Last run: {lastScrapeTime.toLocaleString()}
              </p>
            )}
          </div>

          {/* Live terminal log */}
          {scrapeLog.length > 0 && (
            <div className="rounded-2xl overflow-hidden border border-gray-800 shadow-xl">
              {/* Terminal header bar */}
              <div className="bg-gray-900 px-4 py-2 flex items-center gap-2 border-b border-gray-800">
                <span className="w-3 h-3 rounded-full bg-red-500" />
                <span className="w-3 h-3 rounded-full bg-amber-400" />
                <span className="w-3 h-3 rounded-full bg-emerald-500" />
                <span className="ml-3 text-xs text-gray-400 font-mono">sfm-scraper — bash</span>
              </div>
              <div className="bg-surface-900 p-4 font-mono text-xs space-y-0.5 max-h-80 overflow-y-auto">
                {scrapeLog.map((line, i) => (
                  <div
                    key={i}
                    className={
                      line === '' ? 'h-2' :
                      line.includes('===') ? 'text-emerald-400 font-bold' :
                      line.includes('-> Found') ? 'text-emerald-300' :
                      line.includes('-> Saved') ? 'text-emerald-500' :
                      line.includes('exhausted') || line.includes('Failed') || line.includes('failed') ? 'text-red-400' :
                      line.includes('-> Trying') ? 'text-blue-300' :
                      line.includes('Searching') || line.includes('Starting') ? 'text-amber-300' :
                      line.includes('Firebase') || line.includes('skipping') ? 'text-blue-400' :
                      line.includes('No parseable') || line.includes('manual entry') ? 'text-gray-500' :
                      'text-gray-300'
                    }
                  >
                    {line || '\u00a0'}
                  </div>
                ))}
                {isScraping && (
                  <div className="text-emerald-400 animate-pulse">▌</div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
