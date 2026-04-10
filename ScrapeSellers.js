const puppeteer = require("puppeteer-extra");
const StealthPlugin = require("puppeteer-extra-plugin-stealth");
puppeteer.use(StealthPlugin());
const fs = require("fs");
const path = require("path");
const { google } = require("googleapis");
require("dotenv").config();

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const CARDS_FILE = "cards.json";
const SERVICE_ACCOUNT_KEY = path.join(__dirname, "poke-491015-130855de8aa7.json");

// Input Google Sheet (card list to match against)
const INPUT_SPREADSHEET_ID = "1Hlpj3w0ZfmkSrjoHgntWEHvry8-oYjVS9z7YNsRKGdg";
const INPUT_TAB = "List";

// Output Google Sheet
const OUTPUT_SPREADSHEET_ID = "1BZUHnrAv5g3Ucoaj79sI69XAS_VCdX2u3n3e2giCUQI";

const EXCLUDED_COUNTRIES = ["united kingdom", "switzerland", "japan", "singapore", "canada"];
const MAX_SELLERS = 10;

// ---------------------------------------------------------------------------
// Proxy — Apify residential proxy with sticky sessions
// ---------------------------------------------------------------------------
const useProxy = !!(process.env.APIFYUSERNAME && process.env.APIFYPASSWORD);

// EU country codes (UK/CH excluded — import-tax countries)
const EU_PROXY_COUNTRIES = [
  "DE", "FR", "NL", "BE", "AT", "IT", "ES", "PT", "PL",
  "CZ", "SE", "DK", "FI", "NO", "IE", "HU", "RO", "BG",
  "HR", "SK", "SI", "LT", "LV", "EE", "GR", "LU",
];

// ---------------------------------------------------------------------------
// Country profiles — timezone, locale, languages per EU country
// ---------------------------------------------------------------------------
const COUNTRY_PROFILES = {
  DE: { tz: "Europe/Berlin",    locale: "de-DE", langs: ["de-DE", "de", "en-US", "en"] },
  FR: { tz: "Europe/Paris",     locale: "fr-FR", langs: ["fr-FR", "fr", "en-US", "en"] },
  NL: { tz: "Europe/Amsterdam", locale: "nl-NL", langs: ["nl-NL", "nl", "en-US", "en"] },
  BE: { tz: "Europe/Brussels",  locale: "nl-BE", langs: ["nl-BE", "nl", "fr-BE", "fr", "en-US", "en"] },
  AT: { tz: "Europe/Vienna",    locale: "de-AT", langs: ["de-AT", "de", "en-US", "en"] },
  IT: { tz: "Europe/Rome",      locale: "it-IT", langs: ["it-IT", "it", "en-US", "en"] },
  ES: { tz: "Europe/Madrid",    locale: "es-ES", langs: ["es-ES", "es", "en-US", "en"] },
  PT: { tz: "Europe/Lisbon",    locale: "pt-PT", langs: ["pt-PT", "pt", "en-US", "en"] },
  IE: { tz: "Europe/Dublin",    locale: "en-IE", langs: ["en-IE", "en-GB", "en"] },
  PL: { tz: "Europe/Warsaw",    locale: "pl-PL", langs: ["pl-PL", "pl", "en-US", "en"] },
  CZ: { tz: "Europe/Prague",    locale: "cs-CZ", langs: ["cs-CZ", "cs", "en-US", "en"] },
  SE: { tz: "Europe/Stockholm", locale: "sv-SE", langs: ["sv-SE", "sv", "en-US", "en"] },
  DK: { tz: "Europe/Copenhagen",locale: "da-DK", langs: ["da-DK", "da", "en-US", "en"] },
  FI: { tz: "Europe/Helsinki",  locale: "fi-FI", langs: ["fi-FI", "fi", "en-US", "en"] },
  NO: { tz: "Europe/Oslo",      locale: "nb-NO", langs: ["nb-NO", "nb", "en-US", "en"] },
  HU: { tz: "Europe/Budapest",  locale: "hu-HU", langs: ["hu-HU", "hu", "en-US", "en"] },
  RO: { tz: "Europe/Bucharest", locale: "ro-RO", langs: ["ro-RO", "ro", "en-US", "en"] },
  BG: { tz: "Europe/Sofia",     locale: "bg-BG", langs: ["bg-BG", "bg", "en-US", "en"] },
  GR: { tz: "Europe/Athens",    locale: "el-GR", langs: ["el-GR", "el", "en-US", "en"] },
  SK: { tz: "Europe/Bratislava",locale: "sk-SK", langs: ["sk-SK", "sk", "en-US", "en"] },
  SI: { tz: "Europe/Ljubljana", locale: "sl-SI", langs: ["sl-SI", "sl", "en-US", "en"] },
  HR: { tz: "Europe/Zagreb",    locale: "hr-HR", langs: ["hr-HR", "hr", "en-US", "en"] },
  LT: { tz: "Europe/Vilnius",   locale: "lt-LT", langs: ["lt-LT", "lt", "en-US", "en"] },
  LV: { tz: "Europe/Riga",      locale: "lv-LV", langs: ["lv-LV", "lv", "en-US", "en"] },
  EE: { tz: "Europe/Tallinn",   locale: "et-EE", langs: ["et-EE", "et", "en-US", "en"] },
  LU: { tz: "Europe/Luxembourg",locale: "fr-LU", langs: ["fr-LU", "fr", "de-LU", "de", "en-US", "en"] },
};

// ---------------------------------------------------------------------------
// OS profiles — resolution, scale, platform, UA builder
// ---------------------------------------------------------------------------
const OS_PROFILES = {
  mac: {
    resolutions: [[1440, 900], [1680, 1050], [1920, 1080], [2560, 1440]],
    deviceScaleFactor: 2,
    platform: "MacIntel",
    buildUA: (chromeMajor) =>
      `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor}.0.0.0 Safari/537.36`,
  },
  windows: {
    resolutions: [[1920, 1080], [1366, 768], [1536, 864], [2560, 1440]],
    deviceScaleFactor: 1,
    platform: "Win32",
    buildUA: (chromeMajor) => {
      // ~40 % chance of Edge-style UA
      if (Math.random() < 0.4) {
        return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor}.0.0.0 Safari/537.36 Edg/${chromeMajor}.0.0.0`;
      }
      return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor}.0.0.0 Safari/537.36`;
    },
  },
  linux: {
    resolutions: [[1920, 1080], [1366, 768], [2560, 1440]],
    deviceScaleFactor: 1,
    platform: "Linux x86_64",
    buildUA: (chromeMajor) =>
      `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor}.0.0.0 Safari/537.36`,
  },
};

// ---------------------------------------------------------------------------
// Session profile builder
// ---------------------------------------------------------------------------
let currentSessionProfile = null;

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function buildSessionProfile(country, useSimpleBrowser) {
  // System Chrome → force mac; bundled Chromium → random OS
  const osKey = useSimpleBrowser ? pickRandom(["windows", "mac", "linux"]) : "mac";
  const os = OS_PROFILES[osKey];
  const chromeMajor = 130 + Math.floor(Math.random() * 4); // 130-133
  const [width, height] = pickRandom(os.resolutions);
  const cp = COUNTRY_PROFILES[country] || COUNTRY_PROFILES.DE;

  // Build Accept-Language with quality values
  const acceptLang = cp.langs.map((l, i) => i === 0 ? l : `${l};q=${(1 - i * 0.1).toFixed(1)}`).join(",");

  const sessionId = `cm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const hardwareConcurrency = [4, 6, 8, 10, 12, 16][Math.floor(Math.random() * 6)];
  const deviceMemory = [4, 8, 16][Math.floor(Math.random() * 3)];

  return {
    country,
    sessionId,
    osKey,
    chromeMajor,
    userAgent: os.buildUA(chromeMajor),
    platform: os.platform,
    width,
    height,
    deviceScaleFactor: os.deviceScaleFactor,
    timezone: cp.tz,
    locale: cp.locale,
    langs: cp.langs,
    acceptLang,
    hardwareConcurrency,
    deviceMemory,
  };
}

// ---------------------------------------------------------------------------
// Anti-detection: override navigator properties, screen, etc.
// ---------------------------------------------------------------------------
async function setupAntiDetection(page) {
  const p = currentSessionProfile;
  if (!p) return;

  await page.setUserAgent(p.userAgent);
  await page.setExtraHTTPHeaders({ "Accept-Language": p.acceptLang });
  await page.emulateTimezone(p.timezone);

  await page.evaluateOnNewDocument((prof) => {
    // Navigator overrides
    Object.defineProperty(navigator, "languages", { get: () => prof.langs });
    Object.defineProperty(navigator, "language", { get: () => prof.langs[0] });
    Object.defineProperty(navigator, "platform", { get: () => prof.platform });
    Object.defineProperty(navigator, "webdriver", { get: () => false });
    Object.defineProperty(navigator, "hardwareConcurrency", { get: () => prof.hardwareConcurrency });
    Object.defineProperty(navigator, "deviceMemory", { get: () => prof.deviceMemory });

    // Plugins — realistic PluginArray-like object
    const makePlugin = (name, desc, filename, mimes) => {
      const p = { name, description: desc, filename, length: mimes.length };
      mimes.forEach((m, i) => { p[i] = m; });
      return p;
    };
    const pdfMime = { type: "application/pdf", suffixes: "pdf", description: "Portable Document Format" };
    const fakePlugins = [
      makePlugin("PDF Viewer", "Portable Document Format", "internal-pdf-viewer", [pdfMime]),
      makePlugin("Chrome PDF Viewer", "Portable Document Format", "internal-pdf-viewer", [pdfMime]),
      makePlugin("Chromium PDF Viewer", "Portable Document Format", "internal-pdf-viewer", [pdfMime]),
      makePlugin("Microsoft Edge PDF Viewer", "Portable Document Format", "internal-pdf-viewer", [pdfMime]),
      makePlugin("WebKit built-in PDF", "Portable Document Format", "internal-pdf-viewer", [pdfMime]),
    ];
    fakePlugins.length = 5;
    Object.defineProperty(navigator, "plugins", {
      get: () => fakePlugins,
    });
    Object.defineProperty(navigator, "mimeTypes", {
      get: () => [pdfMime],
    });

    // Permissions hook
    const origQuery = window.navigator.permissions?.query;
    if (origQuery) {
      window.navigator.permissions.query = (params) =>
        params.name === "notifications"
          ? Promise.resolve({ state: Notification.permission })
          : origQuery(params);
    }

    // Screen dimensions matching viewport
    Object.defineProperty(screen, "width", { get: () => prof.width });
    Object.defineProperty(screen, "height", { get: () => prof.height });
    Object.defineProperty(screen, "availWidth", { get: () => prof.width });
    Object.defineProperty(screen, "availHeight", { get: () => prof.height - 40 });

    // WebGL renderer — prevent revealing headless/VM
    const getParameterProxy = new Proxy(WebGLRenderingContext.prototype.getParameter, {
      apply(target, thisArg, args) {
        if (args[0] === 37445) return "Google Inc. (Intel)";          // UNMASKED_VENDOR
        if (args[0] === 37446) return "ANGLE (Intel, Intel Iris OpenGL Engine, OpenGL 4.1)"; // UNMASKED_RENDERER
        return Reflect.apply(target, thisArg, args);
      },
    });
    WebGLRenderingContext.prototype.getParameter = getParameterProxy;
    if (typeof WebGL2RenderingContext !== "undefined") {
      WebGL2RenderingContext.prototype.getParameter = getParameterProxy;
    }

    // Connection rtt — Cloudflare checks this (0 = suspicious)
    if (navigator.connection) {
      Object.defineProperty(navigator.connection, "rtt", { get: () => 50 + Math.floor(Math.random() * 100) });
    }
  }, {
    langs: p.langs,
    platform: p.platform,
    width: p.width,
    height: p.height,
    hardwareConcurrency: p.hardwareConcurrency,
    deviceMemory: p.deviceMemory,
  });
}

// ---------------------------------------------------------------------------
// Clean up leftover system Chrome profile directories
// ---------------------------------------------------------------------------
function cleanupChromeProfiles() {
  try {
    const tmpDir = "/tmp";
    const entries = fs.readdirSync(tmpDir);
    for (const entry of entries) {
      if (entry.startsWith("cardmarket-chrome-profile-")) {
        fs.rmSync(path.join(tmpDir, entry), { recursive: true, force: true });
      }
    }
  } catch {}
}

// ---------------------------------------------------------------------------
// Browser launcher (system Chrome or bundled Chromium, with proxy)
// ---------------------------------------------------------------------------
async function launchBrowser(config, useSimpleBrowser) {
  const country = pickRandom(EU_PROXY_COUNTRIES);
  currentSessionProfile = buildSessionProfile(country, useSimpleBrowser);
  const p = currentSessionProfile;

  console.log(`   Session: ${p.sessionId} | Country: ${p.country} | OS: ${p.osKey} | Chrome ${p.chromeMajor} | ${p.width}x${p.height}`);
  console.log(`   Profile: TZ=${p.timezone} | Locale=${p.locale} | Lang=${p.langs[0]} | Platform=${p.platform} | Cores=${p.hardwareConcurrency} | RAM=${p.deviceMemory}GB`);

  const args = [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-blink-features=AutomationControlled",
    `--window-size=${p.width},${p.height}`,
  ];

  if (useProxy) {
    args.push("--proxy-server=http://proxy.apify.com:8000");
  }

  const launchOpts = {
    headless: config.headless,
    defaultViewport: { width: p.width, height: p.height, deviceScaleFactor: p.deviceScaleFactor },
    args,
    ignoreDefaultArgs: ["--enable-automation"],
  };

  if (!useSimpleBrowser) {
    launchOpts.executablePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    launchOpts.userDataDir = `/tmp/cardmarket-chrome-profile-${p.sessionId}`;
  }

  const browser = await puppeteer.launch(launchOpts);
  const page = await browser.newPage();

  // Proxy authentication — username is the constructed groups/session/country string
  if (useProxy) {
    const proxyUser = `groups-RESIDENTIAL,session-${p.sessionId},country-${p.country}`;
    await page.authenticate({
      username: proxyUser,
      password: process.env.APIFYPASSWORD,
    });
    console.log(`   Proxy: ${proxyUser}@proxy.apify.com:8000`);
  }

  await setupAntiDetection(page);
  console.log(`   UA: ${p.userAgent.slice(0, 80)}...`);

  return { browser, page };
}

// ---------------------------------------------------------------------------
// Human-like behavior helpers
// ---------------------------------------------------------------------------
async function simulateHumanActivity(page) {
  try {
    const vp = page.viewport();
    const x = Math.floor(Math.random() * (vp.width - 100)) + 50;
    const y = Math.floor(Math.random() * (vp.height - 100)) + 50;
    await page.mouse.move(x, y, { steps: 5 + Math.floor(Math.random() * 10) });
    await page.evaluate((scrollY) => window.scrollBy(0, scrollY), Math.floor(Math.random() * 300) - 100);
  } catch {}
}

// ---------------------------------------------------------------------------
// Google Sheets helpers
// ---------------------------------------------------------------------------
async function getSheetsClient() {
  const auth = new google.auth.GoogleAuth({
    keyFile: SERVICE_ACCOUNT_KEY,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  const client = await auth.getClient();
  return google.sheets({ version: "v4", auth: client });
}

// Read entire input tab
async function readInputSheet() {
  const sheets = await getSheetsClient();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: INPUT_SPREADSHEET_ID,
    range: `${INPUT_TAB}!A1:Z`,
  });
  return res.data.values || [];
}

// ---------------------------------------------------------------------------
// Output Sheet1 – per-card detail rows
// ---------------------------------------------------------------------------
let sheet1HeaderDone = false;
const SHEET1_HEADERS = [
  "Timestamp", "Search Card", "Expansion", "PokemonID",
  "Card URL", "ReverseHolo", "30-Day Avg (Sheet)",
  "Seller", "Seller Country", "Seller Profile",
  "Seller Card Name", "Seller Card URL", "Seller Card Price",
  "Card 30-Day Avg (Page)", "Ratio",
  "Deal1 (<50%)", "Deal2 (>7EUR)", "Deal3 (<30%)", "Deal4 (<70%)",
];

async function ensureSheet1Header() {
  if (sheet1HeaderDone) return;
  try {
    const sheets = await getSheetsClient();
    const existing = await sheets.spreadsheets.values.get({
      spreadsheetId: OUTPUT_SPREADSHEET_ID,
      range: "Sheet1!A1:A1",
    }).catch(() => null);
    if (!existing || !existing.data.values || existing.data.values.length === 0) {
      await sheets.spreadsheets.values.append({
        spreadsheetId: OUTPUT_SPREADSHEET_ID,
        range: "Sheet1!A1",
        valueInputOption: "RAW",
        requestBody: { values: [SHEET1_HEADERS] },
      });
    }
  } catch (err) {
    console.log(`   Warning: Sheet1 header: ${err.message}`);
  }
  sheet1HeaderDone = true;
}

async function appendSheet1Row(row) {
  try {
    await ensureSheet1Header();
    const sheets = await getSheetsClient();
    await sheets.spreadsheets.values.append({
      spreadsheetId: OUTPUT_SPREADSHEET_ID,
      range: "Sheet1!A1",
      valueInputOption: "RAW",
      requestBody: { values: [row] },
    });
  } catch (err) {
    console.log(`   Warning: Sheet1 append: ${err.message}`);
  }
}

// ---------------------------------------------------------------------------
// Output Sheet2 – seller summary rows
// ---------------------------------------------------------------------------
let sheet2HeaderDone = false;
const SHEET2_HEADERS = [
  "Timestamp", "Seller", "Country", "Seller Profile",
  "Deal Count", "Sum Deal Prices (EUR)", "Sum 30-Day Averages (EUR)", "Delta (EUR)",
  "Deal1 Count (<50%)", "Deal1 Sum Prices (EUR)", "Deal1 Sum Avgs (EUR)", "Deal1 Delta (EUR)",
  "Deal2 Count (>7EUR)", "Deal2 Sum Prices (EUR)", "Deal2 Sum Avgs (EUR)", "Deal2 Delta (EUR)",
  "Deal3 Count (<30%)", "Deal3 Sum Prices (EUR)", "Deal3 Sum Avgs (EUR)", "Deal3 Delta (EUR)",
  "Deal4 Count (<70%)", "Deal4 Sum Prices (EUR)", "Deal4 Sum Avgs (EUR)", "Deal4 Delta (EUR)",
];

async function ensureSheet2Header() {
  if (sheet2HeaderDone) return;
  try {
    const sheets = await getSheetsClient();
    const existing = await sheets.spreadsheets.values.get({
      spreadsheetId: OUTPUT_SPREADSHEET_ID,
      range: "Sheet2!A1:A1",
    }).catch(() => null);
    if (!existing || !existing.data.values || existing.data.values.length === 0) {
      await sheets.spreadsheets.values.append({
        spreadsheetId: OUTPUT_SPREADSHEET_ID,
        range: "Sheet2!A1",
        valueInputOption: "RAW",
        requestBody: { values: [SHEET2_HEADERS] },
      });
    }
  } catch (err) {
    console.log(`   Warning: Sheet2 header: ${err.message}`);
  }
  sheet2HeaderDone = true;
}

async function appendSheet2Row(row) {
  try {
    await ensureSheet2Header();
    const sheets = await getSheetsClient();
    await sheets.spreadsheets.values.append({
      spreadsheetId: OUTPUT_SPREADSHEET_ID,
      range: "Sheet2!A1",
      valueInputOption: "RAW",
      requestBody: { values: [row] },
    });
  } catch (err) {
    console.log(`   Warning: Sheet2 append: ${err.message}`);
  }
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
function loadConfig() {
  if (!fs.existsSync(CARDS_FILE)) {
    console.error(`Config file "${CARDS_FILE}" not found.`);
    process.exit(1);
  }
  const config = JSON.parse(fs.readFileSync(CARDS_FILE, "utf-8"));
  return {
    headless: config.headless !== undefined ? config.headless : false,
    maxSellers: config.maxSellers || MAX_SELLERS,
    noDealLimit: config.noDealLimit || 20,
    startEdition: config.scrapeSellersStart?.editionCode || null,
    startPokemonID: config.scrapeSellersStart?.pokemonID || null,
  };
}

// ---------------------------------------------------------------------------
// Utility helpers (same patterns as scraper.js)
// ---------------------------------------------------------------------------
async function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function humanDelay(minMs = 3000, maxMs = 7000) {
  const ms = Math.floor(Math.random() * (maxMs - minMs)) + minMs;
  return delay(ms);
}

// Longer break every N cards to look more human
let cardsSinceBreak = 0;
const BREAK_INTERVAL_MIN = 10;
const BREAK_INTERVAL_MAX = 20;
let nextBreakAt = BREAK_INTERVAL_MIN + Math.floor(Math.random() * (BREAK_INTERVAL_MAX - BREAK_INTERVAL_MIN));

async function maybeHumanBreak() {
  cardsSinceBreak++;
  if (cardsSinceBreak >= nextBreakAt) {
    const breakMs = 30000 + Math.floor(Math.random() * 45000); // 30-75s
    console.log(`   [Human break: ${(breakMs / 1000).toFixed(0)}s pause]`);
    await delay(breakMs);
    cardsSinceBreak = 0;
    nextBreakAt = BREAK_INTERVAL_MIN + Math.floor(Math.random() * (BREAK_INTERVAL_MAX - BREAK_INTERVAL_MIN));
  }
}

function parsePrice(priceStr) {
  if (!priceStr || priceStr === "N/A") return null;
  const cleaned = priceStr.replace("€", "").trim().replace(",", ".");
  const val = parseFloat(cleaned);
  return isNaN(val) ? null : val;
}

// ---------------------------------------------------------------------------
// CloudflareBlockError — thrown on hard/soft Cloudflare blocks
// ---------------------------------------------------------------------------
class CloudflareBlockError extends Error {
  constructor(message) {
    super(message);
    this.name = "CloudflareBlockError";
  }
}

// Connection / network error detection
const CONNECTION_ERROR_PATTERNS = [
  "net::ERR_", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT",
  "socket hang up", "ERR_PROXY", "ERR_TUNNEL", "ERR_EMPTY_RESPONSE",
  "ERR_FAILED", "timeout", "detached", "closed", "Target", "Session", "Protocol",
];

function isConnectionError(err) {
  const msg = err.message || "";
  return CONNECTION_ERROR_PATTERNS.some(p => msg.includes(p));
}

async function checkCloudflare(page) {
  return page.evaluate(() => {
    const title = document.title.toLowerCase();
    const body = document.body ? document.body.innerText.toLowerCase().slice(0, 2000) : "";
    return (
      title.includes("just a moment") ||
      title.includes("attention required") ||
      title.includes("cloudflare") ||
      body.includes("checking your browser") ||
      body.includes("verify you are human") ||
      body.includes("ray id")
    );
  });
}

async function safeGoto(page, url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await page.goto(url, { waitUntil: "networkidle2", timeout: 60000 });

      if (await checkCloudflare(page)) {
        // Cloudflare has flagged this session — don't retry with the same proxy/profile,
        // throw immediately so the caller can rotate browser + proxy + profile together
        console.log(`      Cloudflare block detected — throwing for rotation`);
        throw new CloudflareBlockError("Cloudflare challenge detected");
      }

      await humanDelay(3000, 6000);
      return;
    } catch (err) {
      if (err instanceof CloudflareBlockError) throw err;
      if (attempt < retries && isConnectionError(err)) {
        console.log(`      Navigation error (attempt ${attempt}/${retries}): ${err.message}`);
        await delay(5000 * attempt);
        continue;
      }
      throw err;
    }
  }
}


// ---------------------------------------------------------------------------
// Filter form (card detail & seller pages)
// ---------------------------------------------------------------------------
async function fillAndSubmitFilterForm(page, { language = true, minCondition = true, reverseHolo = false } = {}) {
  console.log("      Opening filter sidebar...");
  await page.evaluate(() => {
    const filterIcon = document.querySelector(".fonticon-filter");
    if (filterIcon) filterIcon.click();
  });
  await delay(1500 + Math.floor(Math.random() * 1000));

  const result = await page.evaluate(({ lang, cond, holo }) => {
    const applied = [];
    const cardForm = document.querySelector("#FilterForm");
    const sellerForm = Array.from(document.querySelectorAll("form")).find(
      f => f.action && f.action.includes("FilterUserInventory")
    );
    const form = cardForm || sellerForm;
    if (!form) return { success: false, reason: "No filter form found on page" };

    const isSellerPage = !cardForm && !!sellerForm;
    applied.push(`Page type: ${isSellerPage ? "seller" : "card detail"}`);

    if (lang) {
      if (isSellerPage) {
        const langSelect = form.querySelector('select[name="idLanguage"]');
        if (langSelect) { langSelect.value = "1"; applied.push("Language=English"); }
        else applied.push("Language select not found");
      } else {
        const langCheckbox = form.querySelector('input[name="language[1]"]');
        if (langCheckbox) { langCheckbox.checked = true; applied.push("Language=English"); }
        else applied.push("Language checkbox not found");
      }
    }

    if (cond) {
      if (isSellerPage) {
        const condSelect = form.querySelector('select[name="condition"]');
        if (condSelect) { condSelect.value = "2"; applied.push("Condition=NearMint"); }
        else applied.push("Condition select not found");
      } else {
        const condSelect = form.querySelector('select[name="minCondition"]');
        if (condSelect) { condSelect.value = "2"; applied.push("MinCondition=NearMint"); }
        else applied.push("MinCondition select not found");
      }
    }

    if (holo === "Y" || holo === true) {
      if (isSellerPage) {
        const holoSelect = form.querySelector('select[name="isReverseHolo"]');
        if (holoSelect) { holoSelect.value = "Y"; applied.push("ReverseHolo=Yes"); }
        else applied.push("ReverseHolo select not found");
      } else {
        const holoSelect = form.querySelector('select[name="extra[isReverseHolo]"]');
        if (holoSelect) { holoSelect.value = "Y"; applied.push("ReverseHolo=Yes"); }
        else applied.push("ReverseHolo select not found (may not exist for this card)");
      }
    }
    // "Any" means we leave the reverse holo filter at default (no filter)

    return { success: true, applied, isSellerPage };
  }, { lang: language, cond: minCondition, holo: reverseHolo });

  if (!result.success) {
    console.log(`      x ${result.reason}`);
    return false;
  }

  for (const msg of result.applied) console.log(`      > ${msg}`);

  console.log("      Submitting filters...");
  try {
    if (result.isSellerPage) {
      await Promise.all([
        page.waitForNavigation({ waitUntil: "networkidle2", timeout: 30000 }),
        page.evaluate(() => {
          const form = Array.from(document.querySelectorAll("form")).find(
            f => f.action && f.action.includes("FilterUserInventory")
          );
          if (form) form.requestSubmit();
        }),
      ]);
    } else {
      await Promise.all([
        page.waitForNavigation({ waitUntil: "networkidle2", timeout: 30000 }),
        page.click('#FilterForm input[type="submit"][name="apply"]'),
      ]);
    }
    await humanDelay(3000, 5000);
    console.log(`      > Filters applied. URL: ${page.url()}`);
    return true;
  } catch (err) {
    console.log(`      x Error submitting filters: ${err.message}`);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Extract 30-day avg + sellers from a card detail page (with country filter)
// ---------------------------------------------------------------------------
async function extractCardPageData(page, maxSellers) {
  const data = await page.evaluate((maxSellers) => {
    const result = { cardName: "", avgPrice30Days: "", cheapestSellers: [] };

    const nameEl = document.querySelector("h1");
    result.cardName = nameEl ? nameEl.textContent.trim() : "Unknown";

    // Soft block detection: card name is a URL
    if (/^(www\.|http)/.test(result.cardName)) {
      result.softBlock = true;
    }

    const dtElements = document.querySelectorAll("dt");
    for (const dt of dtElements) {
      const text = dt.textContent.trim().toLowerCase();
      if (text.includes("30-day") || text.includes("30 day")) {
        const dd = dt.nextElementSibling;
        if (dd) result.avgPrice30Days = dd.textContent.trim();
        break;
      }
    }

    const sellerRows = document.querySelectorAll(".table-body > .article-row");
    for (const row of sellerRows) {
      if (result.cheapestSellers.length >= maxSellers * 3) break; // collect extra, filter later

      let sellerName = "";
      let sellerProfileHref = "";
      let sellerCountry = "";

      const sellerLinks = row.querySelectorAll("a");
      for (const link of sellerLinks) {
        const href = link.getAttribute("href") || "";
        if (href.includes("/Users/") || href.includes("/user/")) {
          sellerName = link.textContent.trim();
          sellerProfileHref = href;

          // Country detection
          const sellerNameSpan = link.closest(".seller-name, .seller-info");
          if (sellerNameSpan) {
            const icons = sellerNameSpan.querySelectorAll("span.icon[aria-label], span.icon[data-bs-original-title]");
            for (const icon of icons) {
              const label = icon.getAttribute("aria-label") || icon.getAttribute("data-bs-original-title") || "";
              const match = label.match(/Item location:\s*(.+)/i);
              if (match) { sellerCountry = match[1].trim(); break; }
            }
          }
          break;
        }
      }

      if (!sellerName) {
        for (const link of sellerLinks) {
          const text = link.textContent.trim();
          if (text && !text.includes("€") && text.length > 1 && !["NM","EX","MT","GD","LP","PL","PO"].includes(text)) {
            sellerName = text;
            break;
          }
        }
      }

      let price = "";
      const allEls = row.querySelectorAll("*");
      for (const el of allEls) {
        if (el.children.length === 0) {
          const text = el.textContent.trim();
          if (text.match(/^\d+[,.]\d+\s*€$/) && text.includes(",")) {
            price = text;
            break;
          }
        }
      }

      let condition = "";
      const badges = row.querySelectorAll("span");
      for (const badge of badges) {
        const text = badge.textContent.trim();
        if (["MT", "NM", "EX", "GD", "LP", "PL", "PO"].includes(text)) {
          condition = text;
          break;
        }
      }

      if (sellerName || price) {
        result.cheapestSellers.push({
          seller: sellerName || "Unknown",
          sellerUrl: sellerProfileHref ? `https://www.cardmarket.com${sellerProfileHref}` : "",
          price: price || "N/A",
          condition: condition || "N/A",
          country: sellerCountry || "",
        });
      }
    }

    return result;
  }, maxSellers);

  return data;
}

// ---------------------------------------------------------------------------
// Seller singles page: get card links with pagination
// ---------------------------------------------------------------------------
const MAX_SELLER_PAGES = 50;

async function getSellerCardLinks(page) {
  const allCardLinks = [];
  const seen = new Set();
  let siteNum = 1;
  let hasMore = true;

  while (hasMore && siteNum <= MAX_SELLER_PAGES) {
    const pageCards = await page.evaluate(() => {
      const results = [];
      const rows = document.querySelectorAll(".table-body > .article-row");
      for (const row of rows) {
        let cardHref = null;
        let cardName = "";
        const links = row.querySelectorAll('a[href*="/Products/Singles/"]');
        for (const a of links) {
          const href = a.getAttribute("href");
          if (href) {
            const basePath = href.split("?")[0];
            const text = a.textContent.trim();
            if (text && text.length > 1) {
              cardHref = basePath;
              cardName = text;
              break;
            }
          }
        }
        if (!cardHref) continue;

        let sellerPrice = "";
        const allEls = row.querySelectorAll("*");
        for (const el of allEls) {
          if (el.children.length === 0) {
            const t = el.textContent.trim();
            if (t.match(/^\d+[,.]\d+\s*€$/) && t.includes(",")) {
              sellerPrice = t;
              break;
            }
          }
        }
        // Detect Reverse Holo icon in the row
        // Cardmarket uses: <span class="icon st_SpecialIcon mr-1"> inside div.product-attributes
        let isReverseHolo = false;
        if (row.querySelector('.product-attributes .st_SpecialIcon')) {
          isReverseHolo = true;
        }

        results.push({ href: cardHref, name: cardName, sellerPrice, isReverseHolo });
      }
      return results;
    });

    let newCount = 0;
    for (const card of pageCards) {
      if (!seen.has(card.href)) {
        seen.add(card.href);
        allCardLinks.push(card);
        newCount++;
      }
    }

    console.log(`      Page ${siteNum}: ${pageCards.length} cards (${newCount} new)`);

    if (pageCards.length === 0 || newCount === 0) {
      hasMore = false;
    } else if (siteNum >= MAX_SELLER_PAGES) {
      console.log(`      Reached max page limit (${MAX_SELLER_PAGES}), stopping pagination.`);
      hasMore = false;
    } else {
      siteNum++;
      const currentUrl = new URL(page.url());
      currentUrl.searchParams.set("site", String(siteNum));
      try {
        await safeGoto(page, currentUrl.toString());
        await humanDelay(3000, 5000);
      } catch (paginationErr) {
        // CF block or detached frame during pagination — stop gracefully, use what we have
        console.log(`      Pagination stopped (${paginationErr.message.slice(0, 80)}), using ${allCardLinks.length} cards collected so far.`);
        hasMore = false;
      }
    }
  }

  console.log(`      Total seller cards: ${allCardLinks.length}`);
  return allCardLinks;
}

// ---------------------------------------------------------------------------
// Build a lookup index from the input sheet rows for matching seller cards
// ---------------------------------------------------------------------------
function buildCardIndex(rows, headers) {
  // Find column indices by header name (case-insensitive partial match)
  function findCol(keywords) {
    for (let i = 0; i < headers.length; i++) {
      const h = (headers[i] || "").toLowerCase();
      if (keywords.every(k => h.includes(k))) return i;
    }
    return -1;
  }

  const colCardName = findCol(["card", "name"]) !== -1 ? findCol(["card", "name"]) : findCol(["name"]);
  const colEdition = findCol(["edition"]) !== -1 ? findCol(["edition"]) : findCol(["set"]);
  const colPokemonID = findCol(["pokemonid"]) !== -1 ? findCol(["pokemonid"]) : findCol(["pokemon", "id"]);
  const colAvg30 = findCol(["30"]);
  const colUrl = 16; // Q
  const colReverseHolo = 5; // F

  console.log(`   Column indices: CardName=${colCardName}, Edition=${colEdition}, PokemonID=${colPokemonID}, Avg30=${colAvg30}, URL(Q)=${colUrl}, RH(F)=${colReverseHolo}`);

  const index = new Map(); // key -> row data

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const cardName = colCardName >= 0 ? (row[colCardName] || "").trim() : "";
    const edition = colEdition >= 0 ? (row[colEdition] || "").trim() : "";
    const pokemonID = colPokemonID >= 0 ? (row[colPokemonID] || "").trim() : "";
    const avg30Str = colAvg30 >= 0 ? (row[colAvg30] || "").trim() : "";
    const url = (row[colUrl] || "").trim();
    const reverseHolo = (row[colReverseHolo] || "").trim();

    const entry = {
      rowIndex: i,
      cardName,
      edition,
      pokemonID,
      avg30: avg30Str,
      url,
      reverseHolo,
    };

    // Index by multiple keys for matching

    // Key 1: full card name as-is (e.g., "Bulbasaur  (MEW 001)")
    if (cardName) {
      index.set(cardName.toLowerCase(), entry);
    }

    // Key 2: card URL path for direct URL matching
    const urlPath = normalizeUrlPath(url);
    if (urlPath) {
      index.set(urlPath, entry);
    }
  }

  return { index, colCardName, colEdition, colPokemonID, colAvg30, colUrl, colReverseHolo };
}

// Normalize a URL or path to just the lowercase pathname without query/hash
function normalizeUrlPath(urlOrPath) {
  if (!urlOrPath) return "";
  try {
    // Handle full URLs
    if (urlOrPath.startsWith("http")) {
      return new URL(urlOrPath).pathname.split("?")[0].toLowerCase();
    }
  } catch {}
  // Already a path — strip query string
  return urlOrPath.split("?")[0].toLowerCase();
}

// Try to match a seller card against the input sheet index
function matchCard(sellerCardName, sellerCardHref, cardIndex) {
  const hrefKey = normalizeUrlPath(sellerCardHref);
  const nameKey = sellerCardName.toLowerCase().trim();

  // URL path match first (most reliable)
  if (hrefKey && cardIndex.has(hrefKey)) return cardIndex.get(hrefKey);

  // Direct name match
  if (cardIndex.has(nameKey)) return cardIndex.get(nameKey);

  // Partial name match: try matching by just the Pokemon name portion
  // e.g., seller shows "Bulbasaur" and sheet has "Bulbasaur  (MEW 001)"
  for (const [, entry] of cardIndex) {
    const entryBase = entry.cardName.replace(/\s*\(.*\)$/, "").trim().toLowerCase();
    if (entryBase === nameKey) return entry;
  }

  return null;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  console.log("=== ScrapeSellers: Cardmarket Deal Finder ===\n");

  const config = loadConfig();
  console.log(`Settings: maxSellers=${config.maxSellers}, noDealLimit=${config.noDealLimit}, headless=${config.headless}\n`);
  console.log(`Deal tiers: Deal1=ratio<50%, Deal2=savings>7EUR, Deal3=ratio<30%, Deal4=ratio<70%\n`);

  // Step 2: Load data from Google Sheet
  console.log("2. Loading card list from Google Sheet...");
  const sheetData = await readInputSheet();
  if (sheetData.length < 2) {
    console.error("   No data rows found in input sheet.");
    process.exit(1);
  }
  const headers = sheetData[0];
  const dataRows = sheetData.slice(1);
  console.log(`   Loaded ${dataRows.length} rows (headers: ${headers.join(", ")})\n`);

  // Build card index for matching
  const { index: cardIndex, colUrl, colReverseHolo, colAvg30, colEdition, colPokemonID } = buildCardIndex(dataRows, headers);

  // Collect card URLs from column Q
  const cardEntries = [];
  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    const url = (row[colUrl] || "").trim();
    if (!url) continue;
    const reverseHolo = (row[colReverseHolo] || "").trim().toLowerCase();
    const avg30 = colAvg30 >= 0 ? (row[colAvg30] || "").trim() : "";

    // Determine reverse holo filter value
    let rhFilter = false; // default: don't filter
    if (reverseHolo === "yes" || reverseHolo === "y") rhFilter = "Y";
    // "any" or empty => don't set RH filter (leave default)

    cardEntries.push({
      url,
      reverseHolo: rhFilter,
      reverseHoloRaw: (row[colReverseHolo] || "").trim(),
      avg30Sheet: avg30,
      rowData: row,
      rowIndex: i,
    });
  }

  // Apply start filter: skip rows until we reach the configured start card
  if (config.startEdition && config.startPokemonID) {
    const se = config.startEdition.toLowerCase();
    const sp = config.startPokemonID.toLowerCase();
    console.log(`   Start from: ${config.startEdition} ${config.startPokemonID}`);
    const startIdx = cardEntries.findIndex(e => {
      const rowEd = colEdition >= 0 ? (e.rowData[colEdition] || "").trim().toLowerCase() : "";
      const rowPid = colPokemonID >= 0 ? (e.rowData[colPokemonID] || "").trim().toLowerCase() : "";
      return rowEd === se && rowPid === sp;
    });
    if (startIdx > 0) {
      console.log(`   Skipping ${startIdx} card(s) before start point.`);
      cardEntries.splice(0, startIdx);
    } else if (startIdx < 0) {
      console.log(`   Warning: start card ${se} ${sp} not found in sheet — processing all.`);
    }
  }

  console.log(`   ${cardEntries.length} card URLs to process.\n`);
  console.log(`   Proxy: ${useProxy ? "ENABLED (Apify residential)" : "DISABLED (no .env credentials)"}\n`);

  // Browser rotation state — track navigations, not just cards
  let browser = null;
  let page = null;
  let useSimpleBrowser = false; // false = system Chrome, true = bundled Chromium
  let navsSinceRotation = 0;
  let navsBeforeRotation = 5 + Math.floor(Math.random() * 11); // 5-15 navigations

  async function rotateBrowser() {
    if (browser) {
      console.log("\n   [Rotating browser: closing old session]");
      await browser.close().catch(() => {});
      cleanupChromeProfiles();
      // Wait 5-10s between close and relaunch
      await delay(5000 + Math.floor(Math.random() * 5000));
    }

    const MAX_LAUNCH_RETRIES = 5;
    for (let attempt = 1; attempt <= MAX_LAUNCH_RETRIES; attempt++) {
      try {
        ({ browser, page } = await launchBrowser(config, useSimpleBrowser));
        // Verify browser works by navigating to Cardmarket
        await safeGoto(page, "https://www.cardmarket.com/en/Pokemon");
        navsSinceRotation = 0;
        navsBeforeRotation = 5 + Math.floor(Math.random() * 11);
        console.log(`   Next rotation after ${navsBeforeRotation} navigation(s)`);
        return;
      } catch (err) {
        console.log(`   Launch attempt ${attempt}/${MAX_LAUNCH_RETRIES} failed (${useSimpleBrowser ? "Chromium" : "system Chrome"}): ${err.message}`);
        if (browser) await browser.close().catch(() => {});
        useSimpleBrowser = !useSimpleBrowser;
        // New proxy country + session on retry (handled by launchBrowser)
        if (attempt < MAX_LAUNCH_RETRIES) {
          const backoffMs = (5000 + Math.floor(Math.random() * 10000)) * attempt; // 5-15s × attempt
          console.log(`   Waiting ${(backoffMs / 1000).toFixed(0)}s before retry (switching to ${useSimpleBrowser ? "Chromium" : "system Chrome"})...`);
          await delay(backoffMs);
        }
      }
    }
    throw new Error(`Failed to launch browser after ${MAX_LAUNCH_RETRIES} attempts`);
  }

  // Initial launch
  await rotateBrowser();

  try {
    const processedSellers = new Set();
    const sellerSummaries = new Map();

    // Step 3: Iterate through card URLs
    let consecutiveNoResults = 0; // Track consecutive cards with no results (soft block detection)

    for (let ci = 0; ci < cardEntries.length; ci++) {
      // Check if browser rotation is needed (based on navigation count)
      if (navsSinceRotation >= navsBeforeRotation) {
        await rotateBrowser();
      }

      // Occasional human break
      await maybeHumanBreak();

      const entry = cardEntries[ci];
      console.log(`\n${"=".repeat(60)}`);
      console.log(`CARD ${ci + 1}/${cardEntries.length}: ${entry.url}`);
      console.log(`ReverseHolo: ${entry.reverseHoloRaw || "Any"} | 30-Day Avg (Sheet): ${entry.avg30Sheet || "N/A"}`);
      console.log(`${"=".repeat(60)}`);

      const MAX_CARD_RETRIES = 3;
      let cardSuccess = false;

      for (let blockRetry = 0; blockRetry < MAX_CARD_RETRIES; blockRetry++) {
        try {
          // Step 4: Go to card detail page
          navsSinceRotation++;
          await safeGoto(page, entry.url);
          await simulateHumanActivity(page);
          await humanDelay(4000, 7000);

          // Apply filters
          console.log("   Applying filters (English, Near Mint, ReverseHolo)...");
          await fillAndSubmitFilterForm(page, {
            language: true,
            minCondition: true,
            reverseHolo: entry.reverseHolo,
          });

          // Step 5: Read 30-day average and sellers
          const data = await extractCardPageData(page, config.maxSellers * 3);

          // Soft block detection: card name is a URL
          if (data.softBlock) {
            throw new CloudflareBlockError(`Soft block detected: card name is a URL (${data.cardName})`);
          }

          console.log(`   Card: ${data.cardName}`);
          console.log(`   30-Day Avg (page): ${data.avgPrice30Days || "N/A"}`);
          console.log(`   Sellers found: ${data.cheapestSellers.length}`);

          // Soft block detection: 3+ consecutive cards with no results
          if (data.cheapestSellers.length === 0) {
            consecutiveNoResults++;
            if (consecutiveNoResults >= 3) {
              throw new CloudflareBlockError(`Soft block: ${consecutiveNoResults} consecutive cards returned no results`);
            }
          } else {
            consecutiveNoResults = 0;
          }

          const avg30Page = parsePrice(data.avgPrice30Days);

          // Filter sellers: exclude restricted countries
          const eligibleSellers = [];
          for (const seller of data.cheapestSellers) {
            if (eligibleSellers.length >= config.maxSellers) break;
            const country = seller.country.toLowerCase();
            if (EXCLUDED_COUNTRIES.some(c => country.includes(c))) {
              console.log(`   Skipping ${seller.seller} (${seller.country})`);
              continue;
            }

            // Check if seller qualifies for investigation: Deal1 (ratio<50%) or Deal2 (savings>7EUR)
            const sellerPrice = parsePrice(seller.price);
            if (avg30Page && sellerPrice && avg30Page > 0) {
              const ratio = sellerPrice / avg30Page;
              const savings = avg30Page - sellerPrice;
              if (ratio < 0.5 || savings > 7) {
                console.log(`   QUALIFIED: ${seller.seller} - ${seller.price} (${(ratio * 100).toFixed(1)}% of avg ${data.avgPrice30Days})${seller.country ? " [" + seller.country + "]" : ""}`);
                eligibleSellers.push(seller);
              } else {
                console.log(`   Not qualified: ${seller.seller} - ${seller.price} (${(ratio * 100).toFixed(1)}% of avg)`);
              }
            } else {
              console.log(`   Cannot evaluate: ${seller.seller} - ${seller.price} (avg: ${data.avgPrice30Days || "N/A"})`);
            }
          }

          console.log(`\n   ${eligibleSellers.length} qualified seller(s) for this card.\n`);

          // Step 6: For every qualified seller, go to their detail page
          for (const seller of eligibleSellers) {
            if (processedSellers.has(seller.seller)) {
              console.log(`   Skipping ${seller.seller} (already processed)`);
              continue;
            }
            processedSellers.add(seller.seller);

            console.log(`\n   --- Seller: ${seller.seller} ---`);

            if (!sellerSummaries.has(seller.seller)) {
              sellerSummaries.set(seller.seller, {
                country: seller.country,
                profileUrl: seller.sellerUrl,
                dealCount: 0, dealPriceSum: 0, dealAvgSum: 0,
                deal1Count: 0, deal1PriceSum: 0, deal1AvgSum: 0,
                deal2Count: 0, deal2PriceSum: 0, deal2AvgSum: 0,
                deal3Count: 0, deal3PriceSum: 0, deal3AvgSum: 0,
                deal4Count: 0, deal4PriceSum: 0, deal4AvgSum: 0,
              });
            }
            const sellerSummary = sellerSummaries.get(seller.seller);

            // Record the triggering card (the one from the card detail page that qualified this seller)
            {
              const triggerPrice = parsePrice(seller.price);
              const triggerAvg = avg30Page;
              let triggerRatio = null;
              let tDeal1 = false, tDeal2 = false, tDeal3 = false, tDeal4 = false;
              if (triggerAvg && triggerPrice && triggerAvg > 0) {
                triggerRatio = triggerPrice / triggerAvg;
                const triggerSavings = triggerAvg - triggerPrice;
                tDeal1 = triggerRatio < 0.5;
                tDeal2 = triggerSavings > 7;
                tDeal3 = triggerRatio < 0.3;
                tDeal4 = triggerRatio < 0.7;
              }
              const tAnyDeal = tDeal1 || tDeal2 || tDeal3 || tDeal4;
              const tRatioStr = triggerRatio !== null ? `${(triggerRatio * 100).toFixed(1)}%` : "N/A";
              if (tAnyDeal) {
                sellerSummary.dealCount++;
                if (triggerPrice !== null) sellerSummary.dealPriceSum += triggerPrice;
                if (triggerAvg !== null) sellerSummary.dealAvgSum += triggerAvg;
                if (tDeal1) { sellerSummary.deal1Count++; if (triggerPrice !== null) sellerSummary.deal1PriceSum += triggerPrice; if (triggerAvg !== null) sellerSummary.deal1AvgSum += triggerAvg; }
                if (tDeal2) { sellerSummary.deal2Count++; if (triggerPrice !== null) sellerSummary.deal2PriceSum += triggerPrice; if (triggerAvg !== null) sellerSummary.deal2AvgSum += triggerAvg; }
                if (tDeal3) { sellerSummary.deal3Count++; if (triggerPrice !== null) sellerSummary.deal3PriceSum += triggerPrice; if (triggerAvg !== null) sellerSummary.deal3AvgSum += triggerAvg; }
                if (tDeal4) { sellerSummary.deal4Count++; if (triggerPrice !== null) sellerSummary.deal4PriceSum += triggerPrice; if (triggerAvg !== null) sellerSummary.deal4AvgSum += triggerAvg; }
              }
              const triggerRow = [
                new Date().toISOString(),
                data.cardName,                            // Search Card
                entry.rowData[colEdition] || "",           // Expansion
                entry.rowData[colPokemonID] || "",         // PokemonID
                entry.url,                                // Card URL
                entry.reverseHoloRaw || "Any",            // ReverseHolo
                entry.avg30Sheet || "",                   // 30-Day Avg (Sheet)
                seller.seller,                            // Seller
                seller.country || "",                     // Seller Country
                seller.sellerUrl || "",                   // Seller Profile
                data.cardName,                            // Seller Card Name (same as search card)
                entry.url,                                // Seller Card URL (same as search URL)
                seller.price || "",                       // Seller Card Price
                data.avgPrice30Days || "",                // Card 30-Day Avg (Page)
                tRatioStr,                                // Ratio
                tDeal1 ? "YES" : "NO",
                tDeal2 ? "YES" : "NO",
                tDeal3 ? "YES" : "NO",
                tDeal4 ? "YES" : "NO",
              ];
              await appendSheet1Row(triggerRow);
              console.log(`   Recorded trigger card: ${data.cardName} @ ${seller.price} (${tRatioStr})`);
            }

            try {
              // Rotate if needed before seller page visit
              if (navsSinceRotation >= navsBeforeRotation) {
                await rotateBrowser();
              }

              // Longer delay before seller page to look more human
              await humanDelay(5000, 10000);

              // Go to seller's Singles page
              navsSinceRotation++;
              const sellerSinglesUrl = `https://www.cardmarket.com/en/Pokemon/Users/${seller.seller}/Offers/Singles`;
              await safeGoto(page, sellerSinglesUrl);
              console.log(`      Loaded seller page: ${page.url()}`);

              // Apply filters on seller page (no RH filter — seller inventory is mixed)
              const filterResult = await fillAndSubmitFilterForm(page, {
                language: true,
                minCondition: true,
                reverseHolo: false,
              });

              // Soft block detection: if filter form wasn't found, page is likely Cloudflare-blocked
              if (!filterResult) {
                const hasContent = await page.evaluate(() => {
                  return document.querySelectorAll(".table-body > .article-row").length > 0 ||
                    document.querySelector("#FilterForm") !== null ||
                    document.querySelectorAll("form").length > 2;
                });
                if (!hasContent) {
                  throw new CloudflareBlockError(`Soft block on seller page: no filter form and no content`);
                }
              }

              // Step 7: Walk their listed cards
              const sellerCards = await getSellerCardLinks(page);

              // Step 7-8: Match against Google Sheet cards
              let consecutiveNoDeals = 0;

              for (const sc of sellerCards) {
                console.log(`\n      Checking: ${sc.name} (${sc.sellerPrice || "N/A"})${sc.isReverseHolo ? " [RH]" : ""}`);

                const match = matchCard(sc.name, sc.href, cardIndex);
                if (!match) {
                  console.log(`        No match in sheet. Skipping.`);
                  consecutiveNoDeals++;
                  if (consecutiveNoDeals >= config.noDealLimit) {
                    console.log(`      Stopping: ${config.noDealLimit} consecutive non-matching/no-deal cards.`);
                    break;
                  }
                  continue;
                }

                console.log(`        MATCHED: ${match.cardName} (${match.edition} ${match.pokemonID}) | Sheet RH: ${match.reverseHolo || "Any"} | Listing RH: ${sc.isReverseHolo ? "Yes" : "No"}`);

                // Check Reverse Holo alignment with sought-after list
                const wantedRH = (match.reverseHolo || "").trim().toLowerCase();
                if (wantedRH === "yes" || wantedRH === "y") {
                  if (!sc.isReverseHolo) {
                    console.log(`        RH mismatch: sheet wants RH but listing is not RH. Skipping.`);
                    consecutiveNoDeals++;
                    if (consecutiveNoDeals >= config.noDealLimit) {
                      console.log(`      Stopping: ${config.noDealLimit} consecutive non-matching/no-deal cards.`);
                      break;
                    }
                    continue;
                  }
                } else if (wantedRH === "no" || wantedRH === "n") {
                  if (sc.isReverseHolo) {
                    console.log(`        RH mismatch: sheet wants non-RH but listing is RH. Skipping.`);
                    consecutiveNoDeals++;
                    if (consecutiveNoDeals >= config.noDealLimit) {
                      console.log(`      Stopping: ${config.noDealLimit} consecutive non-matching/no-deal cards.`);
                      break;
                    }
                    continue;
                  }
                }
                // "any" or empty => accept both RH and non-RH

                // Use 30-day average from the Google Sheet
                const avg30FromSheet = parsePrice(match.avg30);
                const sellerCardPrice = parsePrice(sc.sellerPrice);

                let ratio = null;
                let deal1 = false; // ratio < 50%
                let deal2 = false; // savings > 7 EUR
                let deal3 = false; // ratio < 30%
                let deal4 = false; // ratio < 70%

                if (avg30FromSheet && sellerCardPrice && avg30FromSheet > 0) {
                  ratio = sellerCardPrice / avg30FromSheet;
                  const savings = avg30FromSheet - sellerCardPrice;
                  deal1 = ratio < 0.5;
                  deal2 = savings > 7;
                  deal3 = ratio < 0.3;
                  deal4 = ratio < 0.7;
                }

                const anyDeal = deal1 || deal2 || deal3 || deal4;
                const ratioStr = ratio !== null ? `${(ratio * 100).toFixed(1)}%` : "N/A";
                const dealTags = [deal1 && "D1", deal2 && "D2", deal3 && "D3", deal4 && "D4"].filter(Boolean).join(",");
                console.log(`        Seller: ${sc.sellerPrice} | Sheet Avg: ${match.avg30} | Ratio: ${ratioStr}${anyDeal ? ` << DEAL [${dealTags}]` : ""}`);

                if (anyDeal) {
                  sellerSummary.dealCount++;
                  if (sellerCardPrice !== null) sellerSummary.dealPriceSum += sellerCardPrice;
                  if (avg30FromSheet !== null) sellerSummary.dealAvgSum += avg30FromSheet;
                  if (deal1) {
                    sellerSummary.deal1Count++;
                    if (sellerCardPrice !== null) sellerSummary.deal1PriceSum += sellerCardPrice;
                    if (avg30FromSheet !== null) sellerSummary.deal1AvgSum += avg30FromSheet;
                  }
                  if (deal2) {
                    sellerSummary.deal2Count++;
                    if (sellerCardPrice !== null) sellerSummary.deal2PriceSum += sellerCardPrice;
                    if (avg30FromSheet !== null) sellerSummary.deal2AvgSum += avg30FromSheet;
                  }
                  if (deal3) {
                    sellerSummary.deal3Count++;
                    if (sellerCardPrice !== null) sellerSummary.deal3PriceSum += sellerCardPrice;
                    if (avg30FromSheet !== null) sellerSummary.deal3AvgSum += avg30FromSheet;
                  }
                  if (deal4) {
                    sellerSummary.deal4Count++;
                    if (sellerCardPrice !== null) sellerSummary.deal4PriceSum += sellerCardPrice;
                    if (avg30FromSheet !== null) sellerSummary.deal4AvgSum += avg30FromSheet;
                  }
                  consecutiveNoDeals = 0;
                } else {
                  consecutiveNoDeals++;
                }

                // Write per-card row to Sheet1
                const sheet1Row = [
                  new Date().toISOString(),
                  data.cardName,                          // Search Card (the card that led us here)
                  match.edition,                          // Expansion
                  match.pokemonID,                        // PokemonID
                  entry.url,                              // Card URL (search)
                  entry.reverseHoloRaw || "Any",          // ReverseHolo
                  match.avg30 || "",                      // 30-Day Avg (Sheet)
                  seller.seller,                          // Seller
                  seller.country || "",                   // Seller Country
                  seller.sellerUrl || "",                 // Seller Profile
                  sc.name,                                // Seller Card Name
                  sc.href ? `https://www.cardmarket.com${sc.href}` : "", // Seller Card URL
                  sc.sellerPrice || "",                   // Seller Card Price
                  match.avg30 || "",                      // Card 30-Day Avg (from sheet)
                  ratioStr,                               // Ratio
                  deal1 ? "YES" : "NO",                   // Deal1 (<50%)
                  deal2 ? "YES" : "NO",                   // Deal2 (>7EUR)
                  deal3 ? "YES" : "NO",                   // Deal3 (<30%)
                  deal4 ? "YES" : "NO",                   // Deal4 (<70%)
                ];
                await appendSheet1Row(sheet1Row);

                if (consecutiveNoDeals >= config.noDealLimit) {
                  console.log(`      Stopping: ${config.noDealLimit} consecutive no-deal cards.`);
                  break;
                }
              }
            } catch (err) {
              console.log(`      Error processing seller ${seller.seller}: ${err.message}`);
              await page.screenshot({ path: `error_seller_${seller.seller}.png`, fullPage: false }).catch(() => {});
              // Re-throw Cloudflare/connection errors so the card retry loop handles them
              if (err instanceof CloudflareBlockError || isConnectionError(err)) throw err;
            }

            // Write seller summary to Sheet2 after processing
            const delta = sellerSummary.dealAvgSum - sellerSummary.dealPriceSum;
            const sheet2Row = [
              new Date().toISOString(),
              seller.seller,
              sellerSummary.country || "",
              sellerSummary.profileUrl || "",
              sellerSummary.dealCount,
              sellerSummary.dealPriceSum.toFixed(2),
              sellerSummary.dealAvgSum.toFixed(2),
              delta.toFixed(2),
              sellerSummary.deal1Count,
              sellerSummary.deal1PriceSum.toFixed(2),
              sellerSummary.deal1AvgSum.toFixed(2),
              (sellerSummary.deal1AvgSum - sellerSummary.deal1PriceSum).toFixed(2),
              sellerSummary.deal2Count,
              sellerSummary.deal2PriceSum.toFixed(2),
              sellerSummary.deal2AvgSum.toFixed(2),
              (sellerSummary.deal2AvgSum - sellerSummary.deal2PriceSum).toFixed(2),
              sellerSummary.deal3Count,
              sellerSummary.deal3PriceSum.toFixed(2),
              sellerSummary.deal3AvgSum.toFixed(2),
              (sellerSummary.deal3AvgSum - sellerSummary.deal3PriceSum).toFixed(2),
              sellerSummary.deal4Count,
              sellerSummary.deal4PriceSum.toFixed(2),
              sellerSummary.deal4AvgSum.toFixed(2),
              (sellerSummary.deal4AvgSum - sellerSummary.deal4PriceSum).toFixed(2),
            ];
            await appendSheet2Row(sheet2Row);
            console.log(`   Seller ${seller.seller}: ${sellerSummary.dealCount} deals (D1:${sellerSummary.deal1Count} D2:${sellerSummary.deal2Count} D3:${sellerSummary.deal3Count} D4:${sellerSummary.deal4Count}), delta: ${delta.toFixed(2)} EUR`);
          }

          cardSuccess = true;
          consecutiveNoResults = 0; // Reset soft block counter on success
          break; // Card processed successfully, exit retry loop

        } catch (cardErr) {
          const isBlock = cardErr instanceof CloudflareBlockError;
          const isConnErr = isConnectionError(cardErr);

          if (isBlock || isConnErr) {
            console.log(`\n!! ${isBlock ? "Cloudflare block" : "Connection error"} on card ${ci + 1} (attempt ${blockRetry + 1}/${MAX_CARD_RETRIES}): ${cardErr.message}`);
            await page.screenshot({ path: `error_card_${ci + 1}_attempt_${blockRetry + 1}.png`, fullPage: false }).catch(() => {});

            if (blockRetry < MAX_CARD_RETRIES - 1) {
              // Wait 10-30s, close browser, switch type, new proxy, relaunch
              const waitMs = 10000 + Math.floor(Math.random() * 20000);
              console.log(`   Waiting ${(waitMs / 1000).toFixed(0)}s before retry...`);
              await delay(waitMs);
              useSimpleBrowser = !useSimpleBrowser;
              console.log(`   Switching to ${useSimpleBrowser ? "bundled Chromium" : "system Chrome"}`);
              try {
                await rotateBrowser();
              } catch (relaunchErr) {
                console.log(`   Relaunch failed: ${relaunchErr.message}`);
                break; // Can't recover, skip this card
              }
              continue; // Retry same card
            }
          } else {
            // Non-recoverable error — re-throw to crash
            console.log(`\n!! Unexpected error on card ${ci + 1}: ${cardErr.message}`);
            await page.screenshot({ path: `error_card_${ci + 1}_fatal.png`, fullPage: false }).catch(() => {});
            throw cardErr;
          }
        }
      }

      if (!cardSuccess) {
        console.log(`   SKIPPED card ${ci + 1} after ${MAX_CARD_RETRIES} failed attempts.`);
      }
    }

    // Final summary
    console.log(`\n\n${"=".repeat(60)}`);
    console.log("FINAL SELLER SUMMARY");
    console.log(`${"=".repeat(60)}`);
    for (const [name, s] of sellerSummaries) {
      const delta = s.dealAvgSum - s.dealPriceSum;
      console.log(`  ${name} [${s.country || "?"}]: ${s.dealCount} deals (D1:${s.deal1Count} D2:${s.deal2Count} D3:${s.deal3Count} D4:${s.deal4Count}), prices ${s.dealPriceSum.toFixed(2)} EUR, avgs ${s.dealAvgSum.toFixed(2)} EUR, delta ${delta.toFixed(2)} EUR`);
    }
    console.log(`\nDone! Processed ${cardEntries.length} card(s), ${processedSellers.size} seller(s).`);

  } catch (error) {
    console.error(`\nFatal error: ${error.message}`);
    if (page) await page.screenshot({ path: "error_screenshot.png", fullPage: false }).catch(() => {});
  } finally {
    if (browser) await browser.close().catch(() => {});
    cleanupChromeProfiles();
  }
}

main();
