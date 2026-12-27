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
  jowar: (c) => /^jowar/i.test(c),
  ragi: (c) => /^ragi/i.test(c),
  barley: (c) => /^barley/i.test(c),
  rice: (c) => /^rice/i.test(c),
  arhar: (c) => /^(red gram|arhar(?! dal))/i.test(c),
  moong: (c) => /^green gram(?! dal)/i.test(c),
  urad: (c) => /^black gram(?! dal)/i.test(c),
  masoor: (c) => /^(lentil|masur(?! dal))/i.test(c),
  peas_dry: (c) => /^(peas\(dry\)|field pea)/i.test(c),
  groundnut: (c) => /^groundnut(?! pods)/i.test(c),
  sesame: (c) => /^sesamum/i.test(c),
  sunflower: (c) => /^sunflower/i.test(c),
  castor: (c) => /^castor/i.test(c),
  linseed: (c) => /^linseed/i.test(c),
  cotton: (c) => /^cotton(?!.*seed)/i.test(c),
  jute: (c) => /^jute(?!.*seed)/i.test(c),
  guar: (c) => /^guar(?!.*gum)/i.test(c),
  garlic: (c) => /^garlic/i.test(c),
  ginger: (c) => /^ginger\(green/i.test(c),
  turmeric: (c) => /^turmeric(?!.*raw)/i.test(c),
  chilli_dry: (c) => /^(dry chill|chili red)/i.test(c),
  coriander_seed: (c) => /^corr?iander seed/i.test(c),
  cumin: (c) => /^cum+in/i.test(c),
  fenugreek: (c) => /^methi ?seed/i.test(c),
  tomato: (c) => /^tomato/i.test(c),
  brinjal: (c) => /^brinjal/i.test(c),
  okra: (c) => /^(bhindi|ladies finger)/i.test(c),
  cabbage: (c) => /^cabbage/i.test(c),
  cauliflower: (c) => /^cauliflower/i.test(c),
  green_chilli: (c) => /^green chill/i.test(c),
  capsicum: (c) => /^(capsicum|chilly capsicum)/i.test(c),
  bottle_gourd: (c) => /^bottle gourd/i.test(c),
  bitter_gourd: (c) => /^bitter gourd/i.test(c),
  ridge_gourd: (c) => /^(ridgeguard|sponge gourd)/i.test(c),
  pointed_gourd: (c) => /^pointed gourd/i.test(c),
  pumpkin: (c) => /^(pumpkin|sweet pumpkin)/i.test(c),
  cucumber: (c) => /^cucum/i.test(c),
  carrot: (c) => /^carrot/i.test(c),
  radish: (c) => /^rad+ish/i.test(c),
  beetroot: (c) => /^beetroot/i.test(c),
  green_peas: (c) => /^(green peas|peas wet|pea pod)/i.test(c),
  beans: (c) => /^(beans|french beans)/i.test(c),
  spinach: (c) => /^spinach/i.test(c),
  coriander_leaves: (c) => /^coriander\(leaves/i.test(c),
  methi_leaves: (c) => /^methi\(leaves/i.test(c),
  sweet_potato: (c) => /^sweet potato/i.test(c),
  colacasia: (c) => /^colacasia/i.test(c),
  drumstick: (c) => /^drumstick/i.test(c),
  mushroom: (c) => /^mushroom/i.test(c),
  banana: (c) => /^banana$/i.test(c),
  mango: (c) => /^mango$/i.test(c),
  apple: (c) => /^apple/i.test(c),
  papaya: (c) => /^papaya$/i.test(c),
  guava: (c) => /^guava/i.test(c),
  orange: (c) => /^orange/i.test(c),
  kinnow: (c) => /^kinnow/i.test(c),
  mosambi: (c) => /^mousambi/i.test(c),
  lemon: (c) => /^(lemon|lime)$/i.test(c),
  pomegranate: (c) => /^pomegranate/i.test(c),
  grapes: (c) => /^grapes/i.test(c),
  watermelon: (c) => /^water melon/i.test(c),
  muskmelon: (c) => /^karbuja/i.test(c),
  pineapple: (c) => /^pineapple/i.test(c),
  litchi: (c) => /^lit?chi/i.test(c),
  sapota: (c) => /^chikoo/i.test(c),
  amla: (c) => /^amla/i.test(c),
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
  // Typing mistakes in the source (e.g. 0.01, or a price per kg) must not reach farmers.
  if (modal < 50) return null;
  const sane = (p) => (p && p >= modal / 5 && p <= modal * 5 ? p : modal);
  return {
    crop,
    date,
    state: String(r.state).trim(),
    district: String(r.district).trim(),
    market: String(r.market ?? '').trim(),
    variety: String(r.variety ?? '').trim(),
    min: sane(num(r.min_price)),
    max: sane(num(r.max_price)),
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

// State / India rate: median over every mandi's own latest day, if within WINDOW_DAYS of the newest.
// Using one day only would let two early mandis decide the rate of a whole state.
const WINDOW_DAYS = 3;
const KEEP_DAYS = 10;
const daysBetween = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000);

function areaRate(recs) {
  const asOf = recs.reduce((m, r) => (r.date > m ? r.date : m), '');
  const near = recs.filter((r) => daysBetween(asOf, r.date) < WINDOW_DAYS);
  return { ...rateOf(near.map((r) => ({ ...r, date: asOf })), false), asOf };
}

function areaRates(recs) {
  const by = {};
  for (const r of recs) (by[r.crop] ??= []).push(r);
  return Object.fromEntries(Object.entries(by).map(([crop, list]) => [crop, areaRate(list)]));
}

// The API only lists the current day, and few mandis report by morning. Turn the previous
// files back into records so a district keeps its last rate (with its true date) for KEEP_DAYS.
function previousRecords(prevStates, newest) {
  const out = [];
  for (const st of Object.values(prevStates ?? {})) {
    for (const [district, crops] of Object.entries(st?.districts ?? {})) {
      for (const [crop, rate] of Object.entries(crops)) {
        if (!CROPS[crop] || daysBetween(newest, rate.asOf) > KEEP_DAYS) continue;
        for (const m of rate.markets ?? []) {
          const sane = (p) => (p >= m.modalPrice / 5 && p <= m.modalPrice * 5 ? p : m.modalPrice);
          if (m.modalPrice < 50) continue;
          out.push({ crop, date: rate.asOf, state: st.state, district, market: m.market, variety: m.variety,
            min: sane(m.minPrice), max: sane(m.maxPrice), modal: m.modalPrice });
        }
      }
    }
  }
  return out;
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
  const fresh = records.map(normalise).filter(Boolean);
  const newest = fresh.reduce((m, r) => (r.date > m ? r.date : m), '');
  const placeOf = (r) => [r.state, r.district, r.crop].join('|');
  const rowOf = (r) => [placeOf(r), r.date, r.market, r.variety].join('|');
  const freshRows = new Set(fresh.map(rowOf));
  const merged = [...fresh, ...previousRecords(prevStates, newest).filter((r) => !freshRows.has(rowOf(r)))];
  // Keep only each district's latest day per crop.
  const latest = {};
  for (const r of merged) if (!(latest[placeOf(r)] >= r.date)) latest[placeOf(r)] = r.date;
  const recs = merged.filter((r) => r.date === latest[placeOf(r)]);
  const byState = {};
  for (const r of recs) (byState[r.state] ??= []).push(r);

  const index = {
    source: 'Agmarknet via data.gov.in (Current Daily Price of Various Commodities from Various Markets)',
    unit: 'INR per quintal; pricePerQuintal is the median modal price across markets on asOf',
    generatedAt: new Date().toISOString(),
    india: withChange(areaRates(recs), prevIndex?.india),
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
      rates: withChange(areaRates(srecs), prevIndex?.states?.[state]?.rates),
    };
    stateFiles[s] = { state, generatedAt: index.generatedAt, districts };
  }
  return { index, stateFiles, recordCount: fresh.length };
}

// Spelled as Agmarknet spells them; the .keyword filter is an exact match.
const STATE_QUERIES = [
  'Uttar Pradesh', 'Madhya Pradesh', 'Maharashtra', 'Gujarat', 'Rajasthan', 'Punjab', 'Haryana', 'Bihar',
  'West Bengal', 'Karnataka', 'Tamil Nadu', 'Andhra Pradesh', 'Telangana', 'Keralam', 'Kerala', 'Odisha', 'Assam',
  'Himachal Pradesh', 'Jammu and Kashmir', 'Chattisgarh', 'Chhattisgarh', 'Jharkhand', 'Uttarakhand', 'Tripura',
  'Goa', 'NCT of Delhi', 'Chandigarh', 'Manipur', 'Meghalaya', 'Nagaland', 'Mizoram', 'Sikkim', 'Arunachal Pradesh',
  'Puducherry', 'Pondicherry', 'Andaman and Nicobar', 'Ladakh',
];

async function getJson(url, key, label) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000), headers: { 'User-Agent': 'kisan-setu-mandi-data' } });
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

// One small request per state, four at a time. Fetching the whole dataset in one response
// gets cut off, and offset paging over the whole dataset returns overlapping pages.
async function fetchState(state, key) {
  const rows = [];
  for (let offset = 0, total = Infinity; offset < total; offset += PAGE) {
    const url = `${API}?api-key=${encodeURIComponent(key)}&format=json&limit=${PAGE}&offset=${offset}` +
      `&filters[state.keyword]=${encodeURIComponent(state)}`;
    const body = await getJson(url, key, `${state} offset ${offset}`);
    total = Number(body.total ?? 0);
    const recs = body.records ?? [];
    rows.push(...recs);
    if (recs.length === 0) break;
  }
  console.log(`${state}: ${rows.length}`);
  return rows;
}

async function fetchAll(key) {
  const all = [];
  let failed = 0;
  for (let i = 0; i < STATE_QUERIES.length; i += 4) {
    const batch = await Promise.allSettled(STATE_QUERIES.slice(i, i + 4).map((st) => fetchState(st, key)));
    for (const r of batch) {
      if (r.status === 'fulfilled') all.push(...r.value);
      else { failed++; console.warn(String(r.reason?.message ?? r.reason)); }
    }
  }
  // A few failed states keep their previous rates; many failures mean the API is down.
  if (failed > STATE_QUERIES.length / 3) throw new Error(`${failed} state requests failed; keeping previous data`);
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
