// Fetches today's mandi prices from data.gov.in (Agmarknet) and writes
// per-state / per-district / all-India medians for Kisan Setu's crops.
// Output:
//   data/index.json            small: states + districts list, state and India rates
//   data/states/<slug>.json    one state: its districts, each with rates and market lists
// No dependencies. Needs Node 20+ and env DATA_GOV_IN_API_KEY.

import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const RESOURCE = '9ef84268-d588-465a-a308-a864a43d0070';
const API = `https://api.data.gov.in/resource/${RESOURCE}`;
const PAGE = 5000;
const OUT = new URL('../data/', import.meta.url);

// Kisan Setu crop id -> test on the Agmarknet commodity name.
// Sugarcane is not traded in mandis and is set by hand in the app.
export const CROPS = {
  wheat: (c) => /^wheat\b/i.test(c),
  paddy: (c) => /^paddy\b/i.test(c),
  mustard: (c) => /^mustard\b/i.test(c) && !/oil/i.test(c),
  potato: (c) => /^potato\b/i.test(c),
  maize: (c) => /^maize\b/i.test(c),
  chana: (c) => /bengal gram|^gram\b/i.test(c) && !/dal|split/i.test(c),
  bajra: (c) => /^bajra\b/i.test(c),
  onion: (c) => /^onion\b/i.test(c) && !/green|seed/i.test(c),
  soybean: (c) => /^soya?\s?bean\b/i.test(c),
};

export function cropOf(commodity) {
  for (const [id, test] of Object.entries(CROPS)) if (test(commodity)) return id;
  return null;
}

const num = (v) => {
  const n = Number(String(v ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
};

// "14/12/2026" -> "2026-12-14"
const isoDate = (d) => {
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(String(d ?? '').trim());
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
};

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const h = s.length >> 1;
  return Math.round(s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2);
};

export const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Normalise one API record (field names have varied in case over time).
export function normalise(raw) {
  const r = {};
  for (const [k, v] of Object.entries(raw)) r[k.toLowerCase().replace(/[^a-z]/g, '_')] = v;
  const crop = cropOf(String(r.commodity ?? ''));
  const date = isoDate(r.arrival_date);
  const modal = num(r.modal_price);
  if (!crop || !date || !modal || !r.state || !r.district) return null;
  return {
    crop,
    date,
    state: String(r.state).trim(),
    district: String(r.district).trim(),
    market: String(r.market ?? '').trim(),
    variety: String(r.variety ?? '').trim(),
    min: num(r.min_price) ?? modal,
    max: num(r.max_price) ?? modal,
    modal,
  };
}

// One rate from the records of one area and crop: latest date only.
function rateOf(recs, withMarkets) {
  const asOf = recs.reduce((m, r) => (r.date > m ? r.date : m), '');
  const day = recs.filter((r) => r.date === asOf);
  const rate = {
    asOf,
    pricePerQuintal: median(day.map((r) => r.modal)),
    minPrice: Math.min(...day.map((r) => r.min)),
    maxPrice: Math.max(...day.map((r) => r.max)),
    marketCount: new Set(day.map((r) => r.market)).size,
  };
  if (withMarkets) {
    rate.markets = day
      .map((r) => ({ market: r.market, variety: r.variety, minPrice: r.min, maxPrice: r.max, modalPrice: r.modal }))
      .sort((a, b) => a.market.localeCompare(b.market));
  }
  return rate;
}

function ratesByCrop(recs, withMarkets) {
  const by = {};
  for (const r of recs) (by[r.crop] ??= []).push(r);
  const out = {};
  for (const [crop, list] of Object.entries(by)) out[crop] = rateOf(list, withMarkets);
  return out;
}

// change = price minus the previous run's price, recomputed only when the date moves on.
function withChange(rates, prev) {
  for (const [crop, rate] of Object.entries(rates)) {
    const p = prev?.[crop];
    if (!p) rate.change = 0;
    else if (rate.asOf > p.asOf) rate.change = rate.pricePerQuintal - p.pricePerQuintal;
    else rate.change = rate.asOf === p.asOf ? (p.change ?? 0) : 0;
  }
  return rates;
}

export function build(records, prevIndex = null, prevStates = {}) {
  const recs = records.map(normalise).filter(Boolean);
  const byState = {};
  for (const r of recs) (byState[r.state] ??= []).push(r);

  const index = {
    source: 'Agmarknet via data.gov.in (Current Daily Price of Various Commodities from Various Markets)',
    unit: 'INR per quintal; pricePerQuintal is the median modal price across markets on asOf',
    generatedAt: new Date().toISOString(),
    india: withChange(ratesByCrop(recs, false), prevIndex?.india),
    states: {},
  };
  const stateFiles = {};

  for (const state of Object.keys(byState).sort()) {
    const srecs = byState[state];
    const s = slug(state);
    const byDistrict = {};
    for (const r of srecs) (byDistrict[r.district] ??= []).push(r);
    const prevState = prevStates[s];
    const districts = {};
    for (const d of Object.keys(byDistrict).sort()) {
      districts[d] = withChange(ratesByCrop(byDistrict[d], true), prevState?.districts?.[d]);
    }
    index.states[state] = {
      file: `states/${s}.json`,
      districts: Object.keys(districts),
      rates: withChange(ratesByCrop(srecs, false), prevIndex?.states?.[state]?.rates),
    };
    stateFiles[s] = { state, generatedAt: index.generatedAt, districts };
  }
  return { index, stateFiles, recordCount: recs.length };
}

// Agmarknet commodity names to ask for. The API's commodity filter is loose (it can
// return related commodities too); normalise() decides the crop from each record.
const COMMODITY_QUERIES = [
  'Wheat', 'Paddy(Dhan)(Common)', 'Mustard', 'Potato', 'Maize',
  'Bengal Gram(Gram)(Whole)', 'Bajra(Pearl Millet/Cumbu)', 'Onion', 'Soyabean',
];

async function getJson(url, key, label) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120_000), headers: { 'User-Agent': 'kisan-setu-mandi-data' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return await res.json();
    } catch (e) {
      const cause = e?.cause ? ` (${e.cause.code ?? ''} ${e.cause.message ?? ''})` : '';
      const msg = (String(e?.message ?? e) + cause).replaceAll(key, '***');
      if (attempt >= 4) throw new Error(`${label}: ${msg}`);
      console.warn(`${label} attempt ${attempt} failed: ${msg}; retrying`);
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

// One small request per crop. Fetching the whole dataset in one response gets cut off,
// and offset paging over the whole dataset returns overlapping pages.
async function fetchAll(key) {
  const all = [];
  for (const commodity of COMMODITY_QUERIES) {
    for (let offset = 0, total = Infinity; offset < total; offset += PAGE) {
      const url = `${API}?api-key=${encodeURIComponent(key)}&format=json&limit=${PAGE}&offset=${offset}` +
        `&filters[commodity]=${encodeURIComponent(commodity)}`;
      const body = await getJson(url, key, `${commodity} offset ${offset}`);
      total = Number(body.total ?? 0);
      const recs = body.records ?? [];
      all.push(...recs);
      console.log(`${commodity}: ${recs.length} (total ${total})`);
      if (recs.length === 0) break;
    }
  }
  const seen = new Set();
  const unique = all.filter((r) => {
    const k = JSON.stringify(Object.entries(r).sort());
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  console.log(`unique records: ${unique.length} of ${all.length}`);
  return unique;
}

async function readJson(u) {
  try { return JSON.parse(await readFile(u, 'utf8')); } catch { return null; }
}

async function main() {
  const key = process.env.DATA_GOV_IN_API_KEY?.trim();
  if (!key) throw new Error('DATA_GOV_IN_API_KEY is not set');

  const records = await fetchAll(key);
  const prevIndex = await readJson(new URL('index.json', OUT));
  const prevStates = {};
  for (const st of Object.values(prevIndex?.states ?? {})) {
    prevStates[st.file.replace(/^states\/|\.json$/g, '')] = await readJson(new URL(st.file, OUT));
  }

  const { index, stateFiles, recordCount } = build(records, prevIndex, prevStates);
  // Never replace good data with an empty day (API outage, bad key, holiday).
  if (recordCount < 50) {
    throw new Error(`only ${recordCount} usable records out of ${records.length}; keeping previous data`);
  }

  if (existsSync(new URL('states/', OUT))) await rm(new URL('states/', OUT), { recursive: true });
  await mkdir(new URL('states/', OUT), { recursive: true });
  for (const [s, data] of Object.entries(stateFiles)) {
    await writeFile(new URL(`states/${s}.json`, OUT), JSON.stringify(data));
  }
  await writeFile(new URL('index.json', OUT), JSON.stringify(index, null, 1));
  console.log(`wrote ${Object.keys(stateFiles).length} states from ${recordCount} records`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(String(e?.message ?? e)); process.exit(1); });
}
