# ScrapeSellers.js

Automated Cardmarket deal finder. Reads a list of Pokemon cards from a Google Sheet, visits each card's page on Cardmarket, identifies sellers with underpriced offers, then walks each seller's full inventory to find deals on cards you care about.

## How it works

1. **Load card list** from Google Sheet (`List` tab). Each row has a card URL (col Q), ReverseHolo setting (col F), and a 30-day average price.
2. **For each card URL**, open the Cardmarket card detail page and apply filters:
   - Language: English
   - Min. Condition: Near Mint
   - ReverseHolo: `Yes` or left unset (`Any`), as specified in col F
3. **Read the 30-day average price** and the seller table from the page.
4. **Filter sellers**:
   - Exclude sellers from the United Kingdom and Switzerland (import tax).
   - A seller qualifies if their price triggers any deal tier (see below). Max 10 qualified sellers per card.
5. **For each qualified seller**, navigate to their Singles page, apply the same filters, and paginate through all their listed cards.
6. **Match seller cards** against the Google Sheet by card name (e.g. `Bulbasaur  (MEW 001)`) or Edition + PokemonID (e.g. `MEW 001`).
7. **Evaluate deals** by comparing the seller's price to the 30-day average from the sheet:
   - **Deal 1** — `price / avg < 50%`
   - **Deal 2** — `avg - price > 7 EUR`
   - **Deal 3** — `price / avg < 30%`
   A card can trigger multiple deal tiers.
8. **Write results to Google Sheets in real-time**:
   - **Sheet1**: one row per matched card with seller, price, ratio, and a YES/NO column for each deal tier.
   - **Sheet2**: one row per seller with deal counts and EUR sums (prices, averages, delta) broken down by deal tier.
9. **Early stopping**: if 20 consecutive cards from a seller have no match or no deal, move on to the next seller.

## Configuration

### cards.json

```json
{
  "maxSellers": 5,
  "noDealLimit": 20,
  "headless": false,
  "scrapeSellersStart": {
    "editionCode": "MEW",
    "pokemonID": "001"
  }
}
```

| Field | Description | Default |
|---|---|---|
| `maxSellers` | Max qualified sellers to process per card | 10 |
| `noDealLimit` | Stop checking a seller after this many consecutive non-deal cards | 20 |
| `headless` | Run browser without a visible window | false |
| `scrapeSellersStart.editionCode` | Edition code to start from (e.g. `MEW`) | _(process all)_ |
| `scrapeSellersStart.pokemonID` | Pokemon ID to start from (e.g. `001`) | _(process all)_ |

The `scrapeSellersStart` block lets you resume a run from a specific card instead of re-processing the entire sheet.

### .env

```
APIFYUSERNAME=auto
APIFYPASSWORD=apify_proxy_...
```

When both are set, the scraper routes traffic through Apify's residential proxy with sticky sessions. When absent, it connects directly.

### Google Sheets

- **Input**: `1Hlpj3w0ZfmkSrjoHgntWEHvry8-oYjVS9z7YNsRKGdg`, tab `List`
- **Output**: `1BZUHnrAv5g3Ucoaj79sI69XAS_VCdX2u3n3e2giCUQI`, tabs `Sheet1` (per-card) and `Sheet2` (per-seller)

Authentication uses the service account key file `poke-491015-130855de8aa7.json`.

## Anti-detection and proxy

- **Stealth**: `puppeteer-extra-plugin-stealth` is loaded globally. `--enable-automation` is suppressed.
- **Fingerprint coherence**: each browser session picks a random EU country (UK/CH excluded) and builds a matching profile — OS, user agent, `navigator.platform`, screen resolution, timezone, locale, and `Accept-Language` header all align.
- **Sticky sessions**: proxy username is `groups-RESIDENTIAL,session-cm_<ts>_<rand>,country-<CC>` so all requests in a session exit from the same IP.
- **Browser rotation**: after 1-5 cards (random), the browser closes and relaunches with a new country, session, and fingerprint. On launch failures, it toggles between system Chrome and bundled Chromium.
- **Human-like behavior**: random delays (2-5s) between actions, mouse movements and scrolls after page loads, and a longer break (10-30s) every 15-25 cards.
- **Cloudflare handling**: detects challenge pages and waits up to 3 retries with increasing back-off.

## Output

### Sheet1 columns

| Column | Description |
|---|---|
| Timestamp | When the row was written |
| Search Card | The card from the sheet that led to this seller |
| Expansion | Edition code (e.g. MEW) |
| PokemonID | Card number (e.g. 001) |
| Card URL | Cardmarket URL of the search card |
| ReverseHolo | Filter applied (Yes / Any) |
| 30-Day Avg (Sheet) | Average price from the input sheet |
| Seller | Seller username |
| Seller Country | Seller's country |
| Seller Profile | Profile URL |
| Seller Card Name | Name of the matched card from the seller's inventory |
| Seller Card URL | URL of the matched card |
| Seller Card Price | Seller's listed price |
| Card 30-Day Avg (Page) | 30-day average from the sheet |
| Ratio | `seller price / avg` as a percentage |
| Deal1 (<50%) | YES/NO |
| Deal2 (>7EUR) | YES/NO |
| Deal3 (<30%) | YES/NO |

### Sheet2 columns

| Column | Description |
|---|---|
| Timestamp | When the row was written |
| Seller | Seller username |
| Country | Seller's country |
| Seller Profile | Profile URL |
| Deal Count | Total deals (any tier) |
| Sum Deal Prices (EUR) | Total of seller prices for all deals |
| Sum 30-Day Averages (EUR) | Total of averages for all deals |
| Delta (EUR) | Savings (avg sum - price sum) |
| Deal1 Count / Sum Prices / Sum Avgs / Delta | Same breakdown for Deal 1 only |
| Deal2 Count / Sum Prices / Sum Avgs / Delta | Same breakdown for Deal 2 only |
| Deal3 Count / Sum Prices / Sum Avgs / Delta | Same breakdown for Deal 3 only |

## Running

```bash
npm install
node ScrapeSellers.js
```

Dependencies: `puppeteer-extra`, `puppeteer-extra-plugin-stealth`, `googleapis`, `dotenv`.
