Proxy Setup                                           
                                                                                 
  - Provider: Apify residential proxy (proxy.apify.com:8000)                     
  - Credentials: From .env (APIFYUSERNAME, APIFYPASSWORD)                        
  - Pool: EU countries only, 26 countries (DE, FR, NL, BE, AT, IT, ES, PT, PL,   
  CZ, SE, DK, FI, NO, IE, HU, RO, BG, HR, SK, SI, LT, LV, EE, GR, LU)            
  - Excluded: UK, Switzerland (also excluded from seller filter along with Japan,
   Singapore, Canada)                                                            
  - Session format:                                         
  groups-RESIDENTIAL,session-cm_<timestamp>_<random>,country-<CC>                
  - Sticky IP: Each session ID keeps the same IP until rotated
                                                                                 
  Proxy Rotation                                            
                                                                                 
  - Normal rotation: Every 1-5 cards (randomized per cycle via proxyRotateAfter) 
  - On rotation: Close browser entirely → wait 2-5s → launch new browser with new
   proxy country + session ID                                                    
  - On Cloudflare block/error: Immediate rotation + browser type switch (see
  Error Handling)                                                                
                                                            
  Session Profile (UA + Fingerprint)                                             
                                                            
  Every browser launch builds a fully consistent profile where all signals match:
                                                            
  Signal: OS                                                                     
  Source: System Chrome → always mac; Puppeteer → random windows/mac/linux    
  Example (proxy=DE, System Chrome): mac                                         
  Example (proxy=FR, Puppeteer Chromium): windows                             
  ────────────────────────────────────────                                    
  Signal: User Agent                                                          
  Source: Chrome v130-133, Edge on Windows 40% chance                            
  Example (proxy=DE, System Chrome): Mozilla/5.0 (Macintosh; Intel Mac OS X   
    10_15_7) ...Chrome/132.0.0.0...                                              
  Example (proxy=FR, Puppeteer Chromium): Mozilla/5.0 (Windows NT 10.0; Win64; 
    x64) ...Chrome/131.0.0.0...Edg/131.0.0.0
  ────────────────────────────────────────                                       
  Signal: navigator.platform                                                     
  Source: Matches OS                                                             
  Example (proxy=DE, System Chrome): MacIntel                                    
  Example (proxy=FR, Puppeteer Chromium): Win32             
  ────────────────────────────────────────
  Signal: Resolution                                                             
  Source: OS-appropriate set
  Example (proxy=DE, System Chrome): 1440x900 @2x (Retina)                       
  Example (proxy=FR, Puppeteer Chromium): 1920x1080 @1x     
  ────────────────────────────────────────
  Signal: Timezone                                                               
  Source: Matches proxy country
  Example (proxy=DE, System Chrome): Europe/Berlin                               
  Example (proxy=FR, Puppeteer Chromium): Europe/Paris      
  ────────────────────────────────────────
  Signal: Accept-Language                                                        
  Source: Country locale with quality values
  Example (proxy=DE, System Chrome): de-DE,de;q=0.9,en;q=0.8                     
  Example (proxy=FR, Puppeteer Chromium): fr-FR,fr;q=0.9,en;q=0.8
  ────────────────────────────────────────
  Signal: navigator.languages                                                    
  Source: Same as Accept-Language
  Example (proxy=DE, System Chrome): ["de-DE", "de", "en"]                       
  Example (proxy=FR, Puppeteer Chromium): ["fr-FR", "fr", "en"]
  ────────────────────────────────────────
  Signal: navigator.language                                                     
  Source: Primary language
  Example (proxy=DE, System Chrome): de-DE                                       
  Example (proxy=FR, Puppeteer Chromium): fr-FR             
  ────────────────────────────────────────
  Signal: hardwareConcurrency                                                    
  Source: Random realistic
  Example (proxy=DE, System Chrome): 8                                           
  Example (proxy=FR, Puppeteer Chromium): 12                
  ────────────────────────────────────────
  Signal: deviceMemory
  Source: Random realistic
  Example (proxy=DE, System Chrome): 16
  Example (proxy=FR, Puppeteer Chromium): 8
  ────────────────────────────────────────
  Signal: screen.width/height                                                    
  Source: Matches viewport
  Example (proxy=DE, System Chrome): 1440x900                                    
  Example (proxy=FR, Puppeteer Chromium): 1920x1080         
  ────────────────────────────────────────
  Signal: navigator.webdriver                                                    
  Source: Always false
  Example (proxy=DE, System Chrome): false                                       
  Example (proxy=FR, Puppeteer Chromium): false             

  Browser Types

  Two types, alternated on block:                                                
   
  Type: System Chrome                                                            
  Engine: /Applications/Google Chrome.app with persistent profile at          
    /tmp/cardmarket-chrome-profile                                               
  OS constraint: macOS only                                                   
  When used: Default (if simpleBrowser: false in cards.json)                  
  ────────────────────────────────────────                                       
  Type: Puppeteer Chromium                                                    
  Engine: Bundled Chromium, no persistent profile                                
  OS constraint: Any OS (Win/Mac/Linux UA)                                    
  When used: Default if simpleBrowser: true, or after block rotation
                                                                                 
  Anti-Detection Stack
                                                                                 
  1. puppeteer-extra-plugin-stealth (handles core Chromium fingerprint leaks)    
  2. --disable-blink-features=AutomationControlled
  3. ignoreDefaultArgs: ["--enable-automation"]                                  
  4. Navigator overrides: webdriver, plugins, mimeTypes, platform, languages,    
  hardwareConcurrency, deviceMemory                                              
  5. Screen property overrides matching viewport                                 
  6. Permissions API patch                                                       
  7. Human simulation: random mouse moves, scrolling, 2-5s delays between
  actions, 15-45s breaks every 15-25 cards                                       
                                                            
  Error Detection — 3 Types                                                      
                                                            
  1. Hard Cloudflare Block                                                       
                                                            
  - Detection: safeGoto checks page title/body for "just a moment", "cloudflare",
   "verify you are human", etc.
  - First response: Wait 15s, re-check. If still blocked, wait 30s×attempt, retry
   navigation (up to 3 attempts within safeGoto)                                 
  - If all safeGoto retries fail: Throws CloudflareBlockError → caught by card
  loop                                                                           
                                                            
  2. Soft Cloudflare Block (page loads but content missing)                      
                                                            
  - Detection A: searchForCard finds neither expansion dropdown nor name input → 
  throws CloudflareBlockError immediately                   
  - Detection B: Card detail extraction returns a URL as card name               
  (/^(www\.|http)/) → throws CloudflareBlockError                                
  - Detection C: 3+ consecutive cards return no results → throws
  CloudflareBlockError                                                           
                                                            
  3. Connection/Network Errors                                                   
                                                            
  - Detection: Error message matches any of: net::ERR_*, ECONNREFUSED,           
  ECONNRESET, ETIMEDOUT, socket hang up, ERR_PROXY*, ERR_TUNNEL*,
  ERR_EMPTY_RESPONSE, ERR_FAILED, timeout, detached, closed, Target, Session,    
  Protocol                                                  

  Error Handling — When to Retry vs Skip                                         
   
  Per-card retry loop (up to 3 attempts):                                        
                                                            
  For each card:                                                                 
    For blockRetry = 0..2:                                  
      Try: search → navigate → filter → extract                                  
      Catch CloudflareBlockError OR connection error:
        → Log error type + message                                               
        → Wait 10-30s (random)                              
        → Close browser                                                          
        → Rotate to OTHER browser type (System Chrome ↔ Puppeteer)
        → New proxy country + session                                            
        → Launch fresh browser → navigate to Cardmarket     
        → Retry SAME card                                                        
      Catch other error:                                    
        → Re-throw (crashes scraper)                                             
    After 3 failed attempts → SKIP card, continue to next                        
                                                                                 
  Browser launch retry (up to 5 attempts):                                       
                                                                                 
  launchBrowser():                                          
    For attempt = 1..5:                                                          
      Try: launch browser → setupAntiDetection → safeGoto(Cardmarket)
      Catch ANY error (e.g. ERR_TUNNEL_CONNECTION_FAILED):                       
        → Log failure                                                            
        → Switch browser type                                                    
        → New proxy country + session                                            
        → Wait 5-15s × attempt (increasing backoff)         
        → Retry launch                                                           
    After 5 failed launches → throw (crashes scraper)
                                                                                 
  Summary table:                                            
                                                                                 
  ┌─────────────────────────────────┬──────────────────────┬────────────────┐    
  │            Scenario             │        Action        │  Max retries   │ 
  ├─────────────────────────────────┼──────────────────────┼────────────────┤    
  │ Cloudflare hard block in        │ Wait + retry within  │ 3 (safeGoto) + │ 
  │ safeGoto                        │ safeGoto, then throw │  3 (card loop) │ 
  ├─────────────────────────────────┼──────────────────────┼────────────────┤    
  │ Soft block (missing elements)   │ Throw immediately →  │ 3 (card loop)  │ 
  │                                 │ restart browser      │                │    
  ├─────────────────────────────────┼──────────────────────┼────────────────┤ 
  │ 3+ consecutive no-results       │ Treat as soft block  │ 3 (card loop)  │    
  │                                 │ → restart browser    │                │    
  ├─────────────────────────────────┼──────────────────────┼────────────────┤ 
  │ ERR_TUNNEL_CONNECTION_FAILED    │ Rotate proxy +       │ 5 (launch      │    
  │ during launch                   │ browser, retry       │ loop)          │    
  │                                 │ launch               │                │ 
  ├─────────────────────────────────┼──────────────────────┼────────────────┤    
  │ Connection error during card    │ Restart browser,     │ 3 (card loop)  │ 
  │ scraping                        │ retry card           │                │ 
  ├─────────────────────────────────┼──────────────────────┼────────────────┤    
  │ Card genuinely not found (1-2   │ Skip card, increment │ N/A            │ 
  │ skips)                          │  consecutive counter │                │    
  ├─────────────────────────────────┼──────────────────────┼────────────────┤    
  │ Non-recoverable error           │ Crash with           │ 0              │ 
  │ (unexpected)                    │ screenshot           │                │    
  ├─────────────────────────────────┼──────────────────────┼────────────────┤ 
  │                                 │ Reset consecutive    │                │    
  │ Successful card extraction      │ skip counter, save   │ N/A            │ 
  │                                 │ to sheet             │                │    
  └─────────────────────────