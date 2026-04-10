# ScrapeSellers.js — Standard Operating Procedure

## Overview

ScrapeSellers.js is a Cardmarket Pokemon card deal finder. It reads a list of cards from a Google Sheet, visits each card's detail page on Cardmarket, identifies sellers offering deals (significantly below 30-day average price), then crawls each qualifying seller's full portfolio to find additional deals across all cards in the input sheet.

---

## Prerequisites

### Dependencies

```bash
npm install
```

Required packages (defined in `package.json`):
- `puppeteer` — browser automation
- `puppeteer-extra` + `puppeteer-extra-plugin-stealth` — anti-detection
- `googleapis` — Google Sheets API
- `dotenv` — environment variable loading

### Environment Variables

Create a `.env` file in the project root:

```
APIFYUSERNAME=auto
APIFYPASSWORD=<your_apify_proxy_password>
```

These credentials enable the Apify residential proxy. Without them, the scraper runs without a proxy (not recommended — will be blocked quickly).

### Google Sheets Service Account

A service account key file is required at:
```
poke-491015-130855de8aa7.json
```

This key must have read access to the input sheet and write access to the output sheet.

### System Chrome (optional)

For the "system Chrome" browser mode, Google Chrome must be installed at:
```
/Applications/Google Chrome.app/Contents/MacOS/Google Chrome
```

If unavailable, the scraper falls back to bundled Puppeteer Chromium.

---

## Configuration

### cards.json

The scraper reads configuration from `cards.json` in the project root:

```json
{
  "headless": false,
  "maxSellers": 5,
  "noDealLimit": 20,
  "scrapeSellersStart": {
    "editionCode": "MEW",
    "pokemonID": "001"
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `headless` | boolean | `false` | Run browser in headless mode |
| `maxSellers` | number | `10` | Max qualified sellers to investigate per card |
| `noDealLimit` | number | `20` | Stop scanning a seller's portfolio after this many consecutive non-matching/no-deal cards |
| `scrapeSellersStart.editionCode` | string | `null` | Edition code to resume from (e.g., `"MEW"`) |
| `scrapeSellersStart.pokemonID` | string | `null` | Pokemon ID to resume from (e.g., `"001"`) |

### Input Google Sheet

- **Spreadsheet ID:** `1Hlpj3w0ZfmkSrjoHgntWEHvry8-oYjVS9z7YNsRKGdg`
- **Tab:** `List`

#### Required Columns

| Column | Index | Header Pattern | Purpose |
|---|---|---|---|
| Card Name | Auto-detected | Contains "card" + "name" or "name" | Card name for matching |
| Edition Code | Auto-detected | Contains "edition" or "set" | Edition code (used for start filter) |
| Pokemon ID | Auto-detected | Contains "pokemonid" | Pokemon ID (used for start filter) |
| 30-Day Avg | Auto-detected | Contains "30" | 30-day average price from sheet |
| ReverseHolo Filter | F (index 5) | — | "Yes"/"Y" to filter reverse holo, otherwise "Any" |
| Card URL | Q (index 16) | — | Full Cardmarket URL for the card |

---

## Output

### Output Google Sheet

- **Spreadsheet ID:** `1BZUHnrAv5g3Ucoaj79sI69XAS_VCdX2u3n3e2giCUQI`

#### Sheet1 — Per-Card Detail Rows

Each row represents a single card found in a seller's portfolio that matched the input sheet.

| Column | Description |
|---|---|
| Timestamp | ISO timestamp of when the row was recorded |
| Search Card | The card from the input sheet that triggered the seller investigation |
| Expansion | Edition code of the matched card |
| PokemonID | Pokemon ID of the matched card |
| Card URL | URL of the search card |
| ReverseHolo | Reverse holo filter applied ("Yes" or "Any") |
| 30-Day Avg (Sheet) | 30-day average from the input sheet |
| Seller | Seller username |
| Seller Country | Seller's country |
| Seller Profile | URL to seller's profile |
| Seller Card Name | Name of the card as listed by the seller |
| Seller Card URL | URL to the specific card listing |
| Seller Card Price | Price the seller is asking |
| Card 30-Day Avg (Page) | 30-day average from the card detail page |
| Ratio | Seller price / 30-day average as percentage |
| Deal1 (<50%) | YES/NO — ratio below 50% |
| Deal2 (>7EUR) | YES/NO — savings exceed 7 EUR |
| Deal3 (<30%) | YES/NO — ratio below 30% |
| Deal4 (<70%) | YES/NO — ratio below 70% |

#### Sheet2 — Seller Summary Rows

Aggregated deal statistics per seller.

| Column | Description |
|---|---|
| Timestamp | ISO timestamp |
| Seller | Seller username |
| Country | Seller's country |
| Seller Profile | URL to seller's profile |
| Deal Count | Total deals found |
| Sum Deal Prices (EUR) | Sum of all deal card prices |
| Sum 30-Day Averages (EUR) | Sum of all deal card averages |
| Delta (EUR) | Total savings (averages - prices) |
| Deal1-4 Count/Prices/Avgs/Delta | Same breakdown per deal tier |

---

## Deal Tiers

| Tier | Condition | Description |
|---|---|---|
| **Deal1** | ratio < 50% | Card price is less than half the 30-day average |
| **Deal2** | savings > 7 EUR | Absolute discount exceeds 7 EUR |
| **Deal3** | ratio < 30% | Card price is less than 30% of the 30-day average |
| **Deal4** | ratio < 70% | Card price is less than 70% of the 30-day average |

### Seller Investigation Gate

Only sellers meeting **Deal1** or **Deal2** on the triggering card qualify for full portfolio investigation. Deal3 and Deal4 are recorded when found but do not alone trigger a seller investigation.

---

## Execution Flow

### Step-by-Step Process

1. **Load configuration** from `cards.json`
2. **Read input sheet** — fetch all rows from the `List` tab
3. **Build card index** — index cards by name and URL path for fast matching
4. **Launch browser** with proxy and anti-detection profile
5. **For each card URL** in the input sheet:
   a. Navigate to the card detail page on Cardmarket
   b. Apply filters: English language, Near Mint condition, Reverse Holo (if specified)
   c. Extract 30-day average price and seller listings
   d. Filter sellers: exclude restricted countries, check Deal1/Deal2 qualification
   e. **Record the triggering card** to Sheet1 for each qualifying seller
   f. **For each qualifying seller** (up to `maxSellers`):
      - Navigate to seller's Singles page
      - Apply filters: English, Near Mint (no RH filter on seller pages)
      - Paginate through seller's inventory (up to 50 pages)
      - Match each seller card against the input sheet index
      - Compute deal tiers and record matches to Sheet1
      - Write seller summary to Sheet2
6. **Print final summary** of all sellers and deal counts

### Card Matching Logic

Seller cards are matched against the input sheet using (in priority order):

1. **URL path match** (most reliable) — the card's href path is compared against sheet card URLs
2. **Exact name match** — full card name comparison
3. **Partial name match** — base Pokemon name (without edition suffix) comparison

### Start Position

If `scrapeSellersStart` is set in `cards.json`, the scraper skips all cards before the specified edition + Pokemon ID combination.

---

## Proxy Setup

### Provider

Apify residential proxy at `proxy.apify.com:8000`

### Proxy Pool

26 EU countries: DE, FR, NL, BE, AT, IT, ES, PT, PL, CZ, SE, DK, FI, NO, IE, HU, RO, BG, HR, SK, SI, LT, LV, EE, GR, LU

**Excluded from proxy pool:** UK, Switzerland

### Session Format

```
groups-RESIDENTIAL,session-cm_<timestamp>_<random>,country-<CC>
```

Each session ID provides a sticky IP (same IP for the session lifetime).

### Proxy Rotation

- Rotates every **5-15 navigations** (randomized)
- On rotation: close browser entirely, wait 5-10s, launch new browser with new proxy country + session ID
- On Cloudflare block: immediate rotation with browser type switch

---

## Browser Profiles

### Two Browser Types

| Type | Engine | OS Constraint | When Used |
|---|---|---|---|
| System Chrome | `/Applications/Google Chrome.app` with persistent profile | macOS only (UA always mac) | Default first choice |
| Puppeteer Chromium | Bundled Chromium, no persistent profile | Any OS (Win/Mac/Linux UA) | After block rotation |

On Cloudflare block, the scraper alternates between these two types.

### Session Profile

Every browser launch builds a fully consistent profile where all signals match the proxy country:

| Signal | Source |
|---|---|
| User Agent | Chrome v130-133; ~40% chance of Edge UA on Windows |
| navigator.platform | Matches OS (MacIntel / Win32 / Linux x86_64) |
| Timezone | Matches proxy country (e.g., DE = Europe/Berlin) |
| Accept-Language | Country locale with quality values |
| navigator.languages | Array matching locale (e.g., ["de-DE", "de", "en-US", "en"]) |
| navigator.language | Primary language (e.g., de-DE) |
| Screen resolution | OS-appropriate set (mac: Retina @2x, Windows/Linux: @1x) |
| hardwareConcurrency | Random from [4, 6, 8, 10, 12, 16] — fixed per session |
| deviceMemory | Random from [4, 8, 16] GB — fixed per session |
| navigator.webdriver | Always false |

### Anti-Detection Stack

1. `puppeteer-extra-plugin-stealth` (core fingerprint leak prevention)
2. `--disable-blink-features=AutomationControlled`
3. `ignoreDefaultArgs: ["--enable-automation"]`
4. Navigator overrides: webdriver, plugins, mimeTypes, platform, languages, hardwareConcurrency, deviceMemory
5. Realistic `navigator.plugins` (5 PDF viewer plugin entries mimicking real Chrome)
6. Permissions API patch
7. Screen dimensions matching viewport
8. WebGL renderer override (Intel GPU string)
9. `navigator.connection.rtt` override (50-150ms realistic value)
10. Human simulation: random mouse moves, scrolling, randomized delays between actions

---

## Human Simulation Timing

| Action | Delay |
|---|---|
| Base human delay (default) | 3-7s |
| After page navigation | 3-6s |
| Studying a new card page | 4-7s |
| Opening filter sidebar | 1.5-2.5s |
| After filter submit | 3-5s |
| Between seller pagination pages | 3-5s |
| Before seller page visit | 5-10s |
| Browser rotation gap | 5-10s |
| Human break duration | 30-75s |
| Human break frequency | Every 10-20 cards |

---

## Error Handling

### Error Detection — 3 Types

#### 1. Hard Cloudflare Block

- **Detection:** Page title/body contains "just a moment", "cloudflare", "verify you are human", etc.
- **Response:** Throw `CloudflareBlockError` immediately (no retry on same session)
- **Recovery:** Card retry loop rotates browser type + proxy + profile

#### 2. Soft Cloudflare Block

- **Detection A:** Card name extracted as a URL (`www.cardmarket.com`) instead of a card name
- **Detection B:** Seller page has no filter form and no content (article rows)
- **Detection C:** 3+ consecutive cards return no results
- **Response:** Throw `CloudflareBlockError`
- **Recovery:** Same as hard block

#### 3. Connection/Network Errors

- **Detection:** Error message matches: `net::ERR_*`, `ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`, `socket hang up`, `ERR_PROXY*`, `ERR_TUNNEL*`, `ERR_EMPTY_RESPONSE`, `ERR_FAILED`, `timeout`, `detached`, `closed`, `Target`, `Session`, `Protocol`
- **Response:** Retry navigation within `safeGoto` (up to 3 attempts with 5s x attempt backoff)
- **If persistent:** Escalate to card retry loop

### Retry Strategy

#### Per-Card Retry (up to 3 attempts)

```
For each card:
  For blockRetry = 0..2:
    Try: navigate -> filter -> extract -> process sellers
    Catch CloudflareBlockError OR connection error:
      -> Wait 10-30s (random)
      -> Switch browser type (System Chrome <-> Puppeteer)
      -> Rotate proxy (new country + session + matching profile)
      -> Launch fresh browser
      -> Retry SAME card
    Catch other error:
      -> Re-throw (crashes scraper with screenshot)
  After 3 failed attempts -> SKIP card, continue to next
```

#### Browser Launch Retry (up to 5 attempts)

```
rotateBrowser():
  For attempt = 1..5:
    Try: launch browser -> setup anti-detection -> navigate to Cardmarket
    Catch ANY error:
      -> Switch browser type
      -> New proxy country + session
      -> Wait 5-15s x attempt (increasing backoff)
      -> Retry launch
  After 5 failed launches -> throw (crashes scraper)
```

#### Seller Page Pagination

Cloudflare blocks or detached frame errors during seller card pagination are caught **gracefully** — pagination stops and the scraper processes whatever cards were already collected, rather than triggering a full browser rotation.

---

## Excluded Countries

Sellers from the following countries are **skipped** during qualification:

- United Kingdom
- Switzerland
- Japan
- Singapore
- Canada

---

## Running the Scraper

### Start

```bash
node ScrapeSellers.js
```

### Stop

```bash
# Find and kill the process
pkill -f ScrapeSellers.js
```

### Resume After Interruption

Edit `cards.json` to set the start position:

```json
{
  "scrapeSellersStart": {
    "editionCode": "MEW",
    "pokemonID": "042"
  }
}
```

The scraper will skip all cards before the specified edition + ID.

---

## File Structure

```
Pokemon5/
  ScrapeSellers.js              # Main scraper script
  cards.json                    # Configuration file
  .env                          # Apify proxy credentials
  poke-491015-130855de8aa7.json # Google Sheets service account key
  package.json                  # Node.js dependencies
  error_card_*.png              # Screenshots captured on errors
  error_seller_*.png            # Screenshots captured on seller errors
```

---

## Troubleshooting

### Scraper gets blocked immediately

- Check `.env` has valid Apify credentials
- Verify proxy is working: the log should show `Proxy: ENABLED (Apify residential)`
- If running headless, try `"headless": false` in `cards.json` to debug visually

### "No filter form found on page"

This indicates a soft Cloudflare block. The page loaded but content is missing. The scraper should detect this and rotate automatically. If it persists:
- Increase delays in the timing section
- Check if the Apify proxy subscription is active
- Try running at a different time of day

### Google Sheets API errors

- Verify the service account key file exists and is valid
- Check that the service account has Editor access to the output sheet
- Check that the service account has Viewer access to the input sheet

### Too many cards skipped

- If many cards are skipped after 3 retries, Cardmarket may be aggressively blocking
- Try increasing `navsBeforeRotation` range for more frequent proxy rotation
- Consider running in shorter sessions with breaks between runs

### Chrome profile disk usage

System Chrome profiles are created at `/tmp/cardmarket-chrome-profile-*` and cleaned up automatically on browser rotation and script exit. If the script crashes, stale profiles may remain — safe to delete manually:

```bash
rm -rf /tmp/cardmarket-chrome-profile-*
```
