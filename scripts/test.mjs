import assert from 'node:assert/strict';
import { build, cropOf, normalise } from './fetch-rates.mjs';

assert.equal(cropOf('Wheat'), 'wheat');
assert.equal(cropOf('Paddy(Dhan)(Common)'), 'paddy');
assert.equal(cropOf('Bengal Gram(Gram)(Whole)'), 'chana');
assert.equal(cropOf('Bengal Gram Dal (Chana Dal)'), null);
assert.equal(cropOf('Onion Green'), null);
assert.equal(cropOf('Mustard Oil'), null);
assert.equal(cropOf('Soyabean'), 'soybean');
assert.equal(cropOf('Bajra(Pearl Millet/Cumbu)'), 'bajra');
assert.equal(cropOf('Tomato'), 'tomato');
assert.equal(cropOf('Black Gram Dal(Urd Dal)'), null);
assert.equal(cropOf('Groundnut'), 'groundnut');

const rec = (state, district, market, commodity, date, min, max, modal) =>
  ({ state, district, market, commodity, variety: 'Other', arrival_date: date, min_price: String(min), max_price: String(max), modal_price: String(modal) });

// Capitalised field names must also work.
assert.equal(normalise({ State: 'Punjab', District: 'Ludhiana', Market: 'Khanna', Commodity: 'Wheat', Arrival_Date: '14/12/2026', Min_Price: '2400', Max_Price: '2500', Modal_Price: '2450' }).modal, 2450);
assert.equal(normalise(rec('UP', 'X', 'M', 'Wheat', '14/12/2026', 0, 0, 0)), null);

const day1 = [
  rec('Uttar Pradesh', 'Ghaziabad', 'Ghaziabad', 'Wheat', '13/12/2026', 2400, 2500, 2450),
  rec('Uttar Pradesh', 'Ghaziabad', 'Ghaziabad', 'Wheat', '14/12/2026', 2410, 2560, 2480),
  rec('Uttar Pradesh', 'Ghaziabad', 'Muradnagar', 'Wheat', '14/12/2026', 2390, 2520, 2460),
  rec('Uttar Pradesh', 'Meerut', 'Meerut', 'Wheat', '14/12/2026', 2300, 2600, 2500),
  rec('Uttar Pradesh', 'Meerut', 'Meerut', 'Potato', '14/12/2026', 800, 1100, 950),
  rec('Punjab', 'Ludhiana', 'Khanna', 'Wheat', '14/12/2026', 2425, 2450, 2440),
  rec('Punjab', 'Ludhiana', 'Khanna', 'Tomato', '14/12/2026', 1, 2, 2),
];
const a = build(day1);
const gzb = a.stateFiles['uttar-pradesh'].districts.Ghaziabad.wheat;
assert.equal(gzb.asOf, '2026-12-14');               // older day ignored
assert.equal(gzb.pricePerQuintal, 2470);            // median of 2480, 2460
assert.equal(gzb.minPrice, 2390);
assert.equal(gzb.maxPrice, 2560);
assert.equal(gzb.markets.length, 2);
assert.equal(gzb.change, 0);
assert.equal(a.index.states['Uttar Pradesh'].rates.wheat.pricePerQuintal, 2480); // 2460,2480,2500
assert.deepEqual(a.index.states['Uttar Pradesh'].districts, ['Ghaziabad', 'Meerut']);
assert.equal(a.index.states['Uttar Pradesh'].file, 'states/uttar-pradesh.json');
assert.equal(a.index.india.wheat.pricePerQuintal, 2470); // 2440,2460,2480,2500
assert.equal(a.index.states.Punjab.rates.tomato, undefined);
assert.equal(a.index.states['Uttar Pradesh'].rates.wheat.markets, undefined); // index stays small

// Next day: change computed from previous day; same day rerun keeps change.
const day2 = [rec('Uttar Pradesh', 'Ghaziabad', 'Ghaziabad', 'Wheat', '15/12/2026', 2500, 2550, 2520)];
const b = build(day2, a.index, a.stateFiles);
assert.equal(b.stateFiles['uttar-pradesh'].districts.Ghaziabad.wheat.change, 50);
assert.equal(b.index.states['Uttar Pradesh'].rates.wheat.change, 30); // Meerut's rate from the day before still counts
const c = build(day2, b.index, b.stateFiles);
assert.equal(c.stateFiles['uttar-pradesh'].districts.Ghaziabad.wheat.change, 50);

console.log('all tests passed');
