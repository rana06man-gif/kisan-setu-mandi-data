# Kisan Setu mandi rates

Daily mandi (market) prices for the Kisan Setu app, by state and district, taken from the Government of India's open data on Agmarknet (data.gov.in, dataset "Current Daily Price of Various Commodities from Various Markets (Mandi)").

api.data.gov.in refuses connections from outside India (GitHub Actions and AI Studio both get ECONNREFUSED), so the update runs on a Windows PC in India: the scheduled task "Kisan Setu mandi rates" runs `run-local.ps1` at 10:30 and 18:30 IST (and at the next start-up if the PC was off), downloads that day's prices and pushes:

- `data/index.json`: every state with its district list, plus state-level and all-India rates.
- `data/states/<state>.json`: one state, with each district's rates and the list of mandis behind them.

Each rate is the median modal price (â‚¹ per quintal) across the mandis that reported on `asOf`, with the lowest and highest prices of that day. `change` is the difference from the previous trading day's median.

Crops: 75 (grains, pulses, oilseeds, cotton, spices, vegetables, fruits); the full list is `CROPS` in `scripts/fetch-rates.mjs`. Sugarcane is not traded in mandis and is set by hand in the app.

A district keeps its last reported rate, with its true date, for 10 days. State and India rates are medians over the last 3 days.

If the source returns too few records (outage, holiday), the previous data is kept.

Setup: add a repository secret `DATA_GOV_IN_API_KEY` (from your data.gov.in account) under Settings â†’ Secrets and variables â†’ Actions, then run the workflow once from the Actions tab.

