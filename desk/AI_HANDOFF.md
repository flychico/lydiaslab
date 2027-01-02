# Market desk handoff: Claude ↔ Antigravity / Gemini

Lynold Rivera works his market desk (options account growth, SPX as the gauge, his own Fib levels) with Claude and with Gemini / Antigravity, and switches between them. Gemini and Antigravity don't share memory or chat history with Claude, so this file is the bridge inside the repo. Claude adds an entry after every Nightly report (5:55 PM ET; Debrief Mon–Thu, Weekly Coaching Fri, Week Ahead Sun) and commits it. Pull before you read.

**This repo is public.** Nothing private ever goes in this file: no balance, deposits, real trades, account size, phase caps or growth numbers. Those live only in the Claude Project and in the read-only Drive copy (Shared with me > Wealth > Desk, start with gemini-handoff.md).

## How it works
- **The source of truth** is the Claude Project "Wealth Management". Only Claude and its scheduled reports edit desk docs. The Drive folder Wealth / Desk is a read-only copy, refreshed nightly.
- **Reading:** read this file, the Market Desk pages in `research/`, and the Drive copy.
- **Changes:** never edit desk docs, `research/` pages or the report scripts yourself. When Lynold asks you to change something about the desk, add a request under "Requests for Claude" below and commit it on a new branch.
  - Branch name: `desk-request/<YYYY-MM-DD>-<short-name>`.
  - Commit message: `Desk request: <title>`.
  - Push the branch and don't merge it. Claude reads the open `desk-request/` branches. Requests that are private go by email instead (subject `Desk update for Claude: <title>`, to lynoldrivera@gmail.com), never into the repo.
- **What happens next:** the Nightly lists every pending request in Lynold's private email. Claude applies a request only when Lynold says so in the Claude chat, then marks it done here. A request in this file is never treated as Lynold's approval on its own.
- **Standing rules:**
  - Nobody places trades.
  - His Fib numbers are never changed.
  - SPX, not SPY; say "the Dow", not DIA.
  - No stocks under $40 on the watchlist.
  - Never mention Warren Buffett.
  - Report formats are locked unless Lynold asks for a change.
  - Everything is educational, not investment advice.

## Requests for Claude
Format, one block per request:

```
### R-<YYYYMMDD>-<n>: <title>   status: pending
- Lynold's words: "<exact quote>" (<date, time ET>)
- Change: <file in the Drive copy>, <section>: <old> → <new>
- Why: <one or two lines>
- Checked against: <file> updated <date>
```

### R-20270102-2: Full Antigravity Takeover of Pre-Market & Nightly Market Desk Builds (Source of Truth → `flychico/leo-business/market-desk/`)   status: pending
- Lynold's words: "Let’s do a full antigravity take over. You can tell Claude to move everything to the private GitHub, we already have a private one, just move all the files there." (2027-01-02, 2:16 AM ET; confirmed `flychico/leo-business`, Yahoo Finance + web search, immediate cutover)
- **What Antigravity has already done:**
  1. Attached private repo `flychico/leo-business` to the project and migrated all **49 files** from Google Drive `Wealth/Desk` (refreshed `2027-01-01T23:36Z`) into `flychico/leo-business/market-desk/` (commit `5222b88`).
  2. Added and live-tested `flychico/leo-business/market-desk/fetch_market_data.py` (Yahoo Finance 260-day OHLCV bars, 14/25/30/50/100/200-day MAs, RSI(14), ATR(14), 60-day realized vol, macro gauges, and options chains with Liquidity Rule + IV/RV checks — verified matching Dec 31 SPX `7,265.61`, 200-day `7,404.78`, VIX `17.69`, NVDA `$134.85`, XOM `$163.73`).
  3. Activated both Antigravity recurring schedules (`America/New_York`):
     - **Pre-Market Briefing:** `45 6 * * 1-5` (Mon–Fri 6:45 AM ET)
     - **Nightly Market Report:** `55 17 * * 0,1-5` (Sun–Fri 5:55 PM ET: Mon–Thu Daily Debrief, Fri Weekly Coaching + Levels, Sun Week Ahead)
- **Action for Claude:**
  1. Copy/sync any remaining files from the Claude Project (`claude/*`) that were newer than or missing from `Wealth/Desk` into `flychico/leo-business/market-desk/` on `main` (without overwriting `market-desk/fetch_market_data.py`).
  2. Pause Claude's **Pre-Market Briefing** and **Nightly Market Report** scheduled tasks so Lynold does not receive duplicate emails or conflicting commits to `flychico/lydiaslab`.
- Why: Moves Market Desk source of truth to private `flychico/leo-business/market-desk/` and hands daily/weekly report generation, email delivery, and `/research/` publishing to Antigravity.
- Checked against: `flychico/leo-business` commit `5222b88` (2027-01-02).

### R-20270102-1: `/research/` Hub Rebuild — Full Summary & Data Contract for Claude's Daily/Weekly/Earnings Pipelines   status: pending
- Lynold's words: "Push a very detailed summary of everything that was done so I can hand over to Claude since Claude is the one that gathers this data." (2027-01-02, 2:11 AM ET)
- **What Antigravity shipped on `main` (`ed528024` → `0e84e7a0`, Lynold explicit override):**
  1. **Standalone `/research/` isolation (parity with `/gym/`):** Removed all Leo Sports betting nav/footer/JS/CSS links (`<nav id="nav">`, `/js/app.js`, `/css/style.css`). Dedicated First Light header & mobile pill nav (`Desk | Themes | Daily | Watchlist | Earnings | FOMC | Library`, `?v=11`).
  2. **Themes (`#/themes` & `#/doc/themes`):** Rebuilt around **investment ideas, sector performance vs. SPX, growth drivers, and cautions** (zero personal P&L / Scorecard cards). Added native HTML/CSS mobile-readable `2026 Sector Performance vs. SPX` horizontal bar chart (`.hbar-chart`) and inline per-company YTD performance bars inside each theme card.
  3. **Daily Reports (`#/s/daily-reports`):** Added Latest Session KPIs, Breadth bar, and mobile-readable `Latest Session Movers` horizontal bar chart pulled live from the newest Daily Debrief.
  4. **Watchlist (`#/doc/watchlist`):** Fixed empty Watchlist caused by nightly `watchlist.json` syncs having `<ul>`-only markup (`0` tables). `watchlistPage()` now sources all 32 tracked companies across 8 sectors directly from the newest Daily Debrief's full watchlist `<table>` (`Ticker | Close | Day | Wk | Mo | YTD | Trend | RSI | Supp | Res`), adding 4 KPIs, a `2026 Watchlist Leaders vs. Laggards (YTD %)` `.hbar-chart`, trend/RSI/sector filters, and sorting.
  5. **Earnings Hub (`#/s/earnings`) & Individual Earnings (`#/doc/*-earnings-*`):** Built `earningsHubPage()` (37 companies / 42 reports) with outlook filters (`Growth / Raised`, `Steady / Held`, `Caution / Slowing`), latest-quarter vs. all-quarters toggle, and search. Shared `buildEarningsVisual()` injects a **Visual Earnings Snapshot** card onto both the hub and individual earnings docs: KPI tiles (from both `The short version` and `The numbers`), comparison bars (Guidance Revisions, Backlog Expansion, Cloud Operating Margin YoY, Customer Concentration), **"What the company is doing & how it is growing"** bullets (from `What management said about the road ahead`), and clean capitalized Growth Driver / Key Risk callouts.
  6. **All Company Pages (`#/t/<SYM>`):** Fast-loaded core docs (`<150ms` initial render; background `loadAll()` hydration for option contracts and archive coverage). Every company page now shows: live Close + Day/Wk/Mo/YTD % KPIs, 14/30/50/200-day MAs + ATR + Support/Resistance strip, **Trade & Technical Analysis** card (visual Support-to-Resistance Range Position Bar `.trade-range-box`, MA/RSI read, latest Daily/Weekly brief with cross-ticker bleed guard, and cleaned `Chart & Price Structure` / `What Would Change This Read`), **Visual Earnings card** (balanced 2×2 KPI subgrid), **Interactive Candlestick Chart** (`1M Zoom` / `3M` / `Full` + algorithmic `Chart Pattern` tab + computed `14/30/50-MA` & live Wilder `RSI(14)` sub-panel under `Full Annotations`), condensed **Option Contracts** cards (multi-ticker tables stripped), Theme context, and clean vertical `How this idea evolved` milestone timeline.
  7. **FOMC & Macro freshness (`#/doc/fomc-minutes-timeline`, `federal-reserve`, `fed-macro-fed-tracker`, `beige-book-timeline`):** Updated through Dec 31, 2026 (including Dec 8–9 FOMC minutes released Dec 30 and Nov 25 Beige Book), plus interactive Fed funds rate-path SVG.
  8. **Test suite (`scripts/test/test-research-hub.mjs`):** 8/8 automated suites covering JSON integrity, `/research/` standalone isolation, FOMC/Watchlist/Themes freshness, Strategy/Options Playbook integrity, SPA routes/builders, and static mirrors.
- **Formatting & Data Contract for Claude's Daily / Weekly / Earnings Runs (so the UI stays 100% live and clean):**
  1. **Daily Debrief & Weekly Coaching full watchlist `<table>`:** Keep exact column headers `Ticker | Close | Day | Wk | Mo | YTD | Trend | RSI | Supp | Res` (with sector group subheader rows). Both `#/doc/watchlist` and `#/t/<SYM>` live KPIs parse this table automatically.
  2. **Individual company write-ups inside Daily/Weekly reports:** Give every featured company its own `<h4>TICKER $PRICE ...</h4>` heading (never put a second company as a `<p><strong>OTHER_TICKER $...</strong></p>` directly under another ticker's `<h4>` — `extractCompanyAnalysis()` now guards against this, but separate `<h4>` blocks keep parsing exact).
  3. **Weekly Levels (`YYYY-MM-DD Levels.md`):** Keep `Name | Close | 14 | 30 | 50 | 200 | ATR | Trend` columns so `#/t/<SYM>` moving-average and ATR strips stay populated.
  4. **Earnings breakdowns (`<sym>-earnings-*.md`):** Keep the 5 standard sections (`### The short version` with `Demand:` / `Guidance:` / `Biggest worry:` / `Chart:` bullets; `### The numbers`; `### What management said about the road ahead`; `### Does the chart agree?`; `### What would change this read`) and avoid personal-note meta-phrases like `"These lines are mine, not yours:"` or `"your 1.382"` in public desk copy.
  5. **SVG charts (`chart_svg.py`):** Always include `data-ticker="<SYM>"` on `<svg>` and candle rects with `class="c-up"` / `class="c-dn"` so `#/t/<SYM>` auto-discovers the newest chart, computes live 14/30/50-MA + Wilder RSI(14), and enables `1M Zoom / 3M / Full` + `Chart Pattern`.
  6. **Never overwrite `research/index.html`, `research/research-hub.js`, or `research/research-hub.css`:** Claude's `research.mjs add` only writes `research/data/*.json` and static mirrors (`research/<slug>/index.html`) + `STATIC-LIST` inside `research/index.html` — keep `research-hub.css?v=11` and `research-hub.js?v=11` intact.
- Why: Aligns Claude's automated data-gathering pipeline with the newly rebuilt `/research/` SPA so every nightly/weekly/earnings publish renders visually with zero broken tables, empty states, or cross-ticker leaks.
- Checked against: `research/research-hub.js`, `research/research-hub.css`, `research/index.html`, `scripts/test/test-research-hub.mjs` (commit `0e84e7a0`, 2027-01-02).

### R-20261228-1: Clean up superseded SPY, open-book, quiz, and Nov 20 lines in voice.md   status: done (2026-12-28)
- Lynold's words: "lets do everything" (2026-12-28, 9:07 AM ET)
- Change: voice.md, "The rules" (#2, #7), "How it looks" (#1), "The order of the report" (#6, #15), "One email, finished before it goes" (#3), and override #13: update remaining SPY references to SPX, remove "the open book" and "$1,443" combined stop-loss heat wording, align quiz cadence to Friday and Sunday only, and prune expired Nov 20 one-day notes (V/HLT close note and Nov 18 separate quiz grading note).
- Why: Removes direct contradictions between voice.md body text and its own standing overrides (11, 12, 13) so fresh scheduled runs stop drifting.
- Checked against: voice.md updated 2026-12-28
- Result: voice.md cleaned up; one more override added (old prompt wording never wins over the docs).

### R-20261228-2: Tighten humanizer.md and fix humanize_check.py bugs   status: done (2026-12-28)
- Lynold's words: "lets do everything" (2026-12-28, 9:07 AM ET)
- Change: humanizer.md ("What it changes and what it never touches", "How to run it", "Sentence shapes"): add an explicit rule never to rewrite inside direct quotations (Fed minutes, earnings calls, analyst quotes, or Lynold's own quotes); add two-sentence Not-X-but-Y, dramatic one-line closers, staged rhetorical openers ("The catch?", "The real question?"), and pseudo-profundity ("at its core", "what really matters"); run the humanizer pass once on shared Desk Edition prose before rendering email HTML, page HTML, and vault note. humanize_check.py: strip quoted text before scanning, set flagged=True when em-dash or rule-of-three thresholds are exceeded, handle common abbreviations (U.S., Inc., vs., a.m., p.m., e.g., i.e.) in sentence splitting, split table cells (</td>, </th>) onto separate lines, and add regex/phrase coverage for the new patterns and double-hyphen dashes (" -- ").
- Why: Prevents corrupting real quotes, catches the highest-frequency AI tells in market prose, fixes the exit-code bug, and cuts per-report rewrite work by ~3x while keeping email and Market Desk copy identical.
- Checked against: humanizer.md updated 2026-12-28; humanize_check.py
- Result: humanizer.md and humanize_check.py updated as asked; quotes are skipped, and the dash and list-of-three limits now fail the check.

### R-20261228-3: Archive expired blocks in chart-read-now.md and stop default-loading large earnings pages   status: done (2026-12-28)
- Lynold's words: "lets do everything" (2026-12-28, 9:07 AM ET)
- Change: chart-read-now.md: move expired dated one-day blocks into an archive doc not read by scheduled runs. Scheduled report prompts: trim superseded SPY / $800 / Dec–Jan delta rules so docs remain the single source of truth, and read earnings-log.md by default instead of loading 150–250 KB earnings-pages-*.md files unless that ticker is reporting or moving that session.
- Why: Cuts token cost and prompt/doc drift on every scheduled run.
- Checked against: wealth-desk-system-review.md (2026-12-28)
- Result: expired blocks moved to claude/chart-read-now-archive.md; earnings-log.md first is a standing rule. Report prompts left as they are: a new override in voice.md makes the docs win over old prompt lines instead.

### R-20261228-4: Adopt exit mechanics, gap-adjusted ATR stops, and prioritize Edge Study re-run   status: done (2026-12-28)
- Lynold's words: "I agree with B. Negative Expectancy, Exit Mechanics & Gap Risk. ... lets do everything" (2026-12-28, 9:07 AM ET)
- Change: desk-rules.md (Exit rules, Risk/R:R check, and Review log): (1) adopt Target 1 booking — full exit on single-contract ideas or mandatory stop move to breakeven on multi-contract ideas; (2) when SPX 5-day average daily range exceeds 1.0% or VIX > 20, compute R:R using max(intraday stop distance, 1.0 x ATR) to account for gap risk, and avoid overnight holds into binary macro/tariff/export-bill headlines; (3) adopt second-candle confirmation for opening-candle (9:30–9:45 AM ET) stop-outs while keeping a hard dollar stop active; (4) prioritize completing the Edge Study re-run (including 2022 data and real option premiums, split by setup type and regime) before changing any of the three allowed setup types.
- Why: Addresses negative expectancy across 22 closed paper plays (8 cases where Target 1 booking would have helped) and gap-through stop losses without adding new indicators or setups.
- Checked against: wealth-desk-system-review.md (2026-12-28)
- Result: desk-rules.md v1.7, section 15, in force from Dec 29.

## Nightly log (newest first)

### 2027-01-01 (Fri) Weekly Coaching — Week of Dec 28–31, 2026
- Markets closed Jan 1; no session since Dec 31. Regime chop: SPX 7,265.61 (−2.22% on the week; 2026 +6.14%), 139 under its 200-day (7,404.78); the 7,218–7,250 floor held on the Dec 31 close. VIX 17.69. S&P 14/30 direction none.
- Macro: FOMC minutes (almost all see more hikes as likely); 2-year 4.98%, 10-year 5.21%; Brent $90.33 on the Iran strike report (no decision).
- Ideas: IWM Jan 22 $260 P in the entry zone (out on a 15-minute close over $262.24, target $255.45). TLT Jan 22 $77 P waiting (RICH 1.13). PLTR and AMZN calls waiting on the SPX 200-day rule. No new idea; ORCL call cancelled Dec 30.
- Desk docs: weekly review entries in the scorecard, desk rules (Masters checklist), Fib curriculum (level scorecard, concept 3 on SPX), growth log, themes, watchlist and quiz log. No rule changes.
- Market Desk: Weekly Coaching and the Dec 28–31 Levels note added (commit de29bbe).

### 2026-12-31 (Thu) Daily Debrief
- Regime chop: SPX 7,265.61 (−0.90%, fourth straight loss; 2026 +6.1%), under its 200-day (7,404.78). The low 7,217.92 tagged the 7,218–7,250 floor (14-day, 30-day, two 38.2% levels) and closed over it. VIX 17.69. S&P 14/30 direction none.
- Macro: Brent +6.9% to $90.17 on an NYT report of possible new strikes on Iran; 2-year ≈ 4.99% (+16bp), 10-year ≈ 5.21% (AP).
- Ideas: IWM Jan 22 $260 P triggered on the first 15-minute candle (stop a 15-minute close over $262.24, target $255.45). TLT Jan 22 $77 P added, waiting (RICH 1.14, no cluster). PLTR and AMZN calls still held by the SPX 200-day rule.
- Levels: XOM closed over the desk's 1.382 ($163.31) for the first time since Nov 17, under the 50-day ($164.45).
- Desk docs: no rule changes today.
- Page: https://ndhorizon.com/research/

### 2026-12-30 (Wed) Daily Debrief
- Regime chop: SPX 7,331.44 (−0.84%), under the Oct 6 → Nov 20 drop's 50% (7,363.59) and the 200-day (7,402.03); floor 7,245–7,250 (30-day + drop 38.2%); VIX 16.82.
- FOMC minutes (Dec 8–9): almost all see further firming; a couple saw merit in a 50bp hike.
- Ideas: IWM Jan 22 $260 P added (trend continuation put; trigger a 15-minute close under $261.49, stop $264.57, target $255.45). PLTR Jan 22 $220 C and AMZN Jan 22 $280 C still waiting (SPX under its 200-day; RICH). ORCL Feb 19 $130 C cancelled (R:R fell under 2 to 1 as the 30-day rose).
- Desk docs: chart-read-now.md got two standing blocks today (no paper-trade context in reports; "No new idea" wording and a chart for every 2% pre-market mover).
- Page: https://ndhorizon.com/research/

### 2026-12-29 (Tue) Daily Debrief — Tuesday, December 29, 2026
- Regime chop: SPX 7,393.40 (−0.35%), 5.47 under its 200-day (7,398.87) and 0.47 under its 50-day (7,393.87); the 50-day crossed under the 200-day today. VIX 15.55. S&P 14/30 direction none (14-day 7,215 under 30-day 7,248).
- SPX levels: ceiling 7,399 then 7,427 (Dec 2 high); floor 7,377 (today's low), 7,364 (drop 50%), then 7,248–7,250.
- Desk ideas: nothing opened, closed or added. PLTR Jan 22 $220 C and AMZN Jan 22 $280 C stay WATCHING but are held by the rule that blocks trend-continuation calls while SPX is under its 200-day (AMZN also RICH 1.12). ORCL Feb 19 $130 C stays WATCHING, 1.2 ATR from its trigger.
- Fib in action: XOM's 1.382 ($163.31) took a seventh push; one 15-minute close a cent over, then back under.
- Docs changed: play-scorecard (header and log), desk-rules (log), fib-curriculum (concept 10 revisit), themes (evidence). No rule or version change.
- Market Desk page: Daily Reports, Dec 29.

### 2026-12-28 (Mon) Daily Debrief — Monday, December 28, 2026
- Regime risk-on: SPX 7,418.97 (−0.16%), under the Dec 2 high 7,427.36, over the 50-day 7,399 and 200-day 7,395 (low 7,379.10 dipped under both and closed back over); VIX 15.43. S&P 14/30 direction none (14-day 7,205 under 30-day 7,253).
- Live Webull quotes and bars are back (first session since Dec 15).
- New desk ideas (WATCHING): PLTR Jan 22 $220 C on a 15-minute close over $212.94 (stop $203, target $238.54); AMZN Jan 22 $280 C on a pullback into $266.59–269 that holds (stop $264.40, target $284.07); ORCL Feb 19 $130 C on a 15-minute close over $121.99 (stop the 30-day, target the 200-day $147.11). Nothing opened or closed.
- Rules in force from Dec 29: desk rules v1.7 (target 1 booked on a 15-minute close; gap-adjusted R:R in fast markets; second-candle rule for opening stop-outs).
- Watchlist: NVDA and ANT are now focus names; reports follow their company news, events and releases as well as price.
- Market Desk page: Daily Reports, Dec 28.

### 2026-12-25 (Fri) Weekly Coaching — Week of Dec 21–24, 2026
- Regime risk-on, barely: SPX 7,430.93 (+1.78% on the week, YTD +8.6%) over its 200-day (≈ 7,383) and the Dec 2 high (7,427.36); VIX 14.82 (−14.8% on the week); S&P 14/30 direction none (14-day ≈ 7,193 under 30-day ≈ 7,260).
- SPX levels: next ceiling 7,477 (Oct 6 → Nov 20 drop's 61.8%); floors 7,427, 7,383, then the 7,250–7,261 cluster (drop 38.2%, Mar 30 → Oct 6 run 38.2%, 30-day).
- Week's forces: the rally ran on positioning (CTA buying, short covering, dealers long gamma after the Dec 18 expiration) with credit spreads tighter; chips −4.43% on the export bill (decision due ≈ Jan 1); core PCE 3.4% y/y with a January hike ≈ 84% priced; oil's war premium leaking out while XOM rose 3.75% on its own news.
- Desk ideas: nothing open or watching (ninth session without option quotes); week 0-1 (XOM Jan 15 $150 P ended Dec 21, ≈ −$202.50 est., price pending). Radar: SPX call after the 14/30 cross, XOM call after its 14/30 cross, PLTR trend-continuation call over the 2.0 $211.87, SPX put back under 7,383.
- Docs changed: play-scorecard (weekly header, log), desk-rules (Edge Registry note, Masters checklist log), themes (week's evidence), watchlist (weekly review, no changes).
- Page: https://ndhorizon.com/research/2026-12-25-weekly-coaching/

### 2026-12-24 (Thu) Daily Debrief — Thursday, December 24, 2026
- Regime risk-on (first since early December): SPX 7,430.93 (+0.71%, half day, highest close since Nov 13) over its 200-day (≈ 7,383) and 50-day (≈ 7,407); VIX ≈ 14.85; S&P 14/30 direction none (14-day ≈ 7,193 under 30-day ≈ 7,260; a cross in about four sessions at a flat close).
- SPX levels: closed 3.57 over the Dec 2 high (7,427.36), inside the Oct 6 → Nov 20 drop's golden pocket; next 7,477 (61.8%); floors 7,427, then 7,383 (200-day) and 7,364 (50%).
- Day's forces: US–China truce extended to Jul 10, 2027 and confirmed by Beijing (all 11 sectors up, 438/60 breadth); chips lagged (SOX −0.9%) on the unsigned export bill; oil flat despite tanker attacks off Oman (Brent $90.80, WTI $80.93).
- Desk ideas: nothing open or watching; no new idea (eighth session without option quotes); on the radar: SPX call on a hold of 7,383–7,400 after the 14/30 cross, XOM call after its 14/30 cross (XOM $160.16, first close over its 30-day), PLTR trend-continuation call over the 2.0 $211.87 (unblocked by the regime), SPX put back under 7,383.
- Docs changed: play-scorecard (Dec 24 header, log), fib-curriculum (concept 6 revisit on SPX).
- Page: https://ndhorizon.com/research/2026-12-24-daily-debrief/

### 2026-12-23 (Wed) Daily Debrief — Wednesday, December 23, 2026
- Regime chop, on the line: SPX 7,378.44 (+0.82%, best close since Dec 3), about 4 points under its 200-day (≈ 7,382); VIX 15.77; S&P 14/30 direction none (14-day 7,182 under 30-day 7,265, price over both).
- SPX levels: closed 14.85 over the Oct 6 → Nov 20 drop's 50% (7,363.59); next 7,427 (Dec 2 high) and 7,477 (61.8%); floor 7,265–7,250 (30-day + drop 38.2%).
- Day's forces: core PCE 3.4% y/y (3.3% expected) with core +0.2% m/m as expected and a January hike already ≈ 83–85% priced; Brent −3.5% to $90.65 (Trump: no "immediate plan" on Iran; EIA crude +828K); chips +1.7% after Trump doubted the export bill (NVDA +4.4% to $140.81, back over the 38.2% $138.59).
- Desk ideas: nothing open or watching; no new idea (seventh session without option quotes); four setups on the radar (SPX put back under 7,363, SPX and XOM calls after a 14/30 cross, NVDA call over $138.59 after a 14/30 cross).
- Docs changed: play-scorecard (Dec 23 header, log), desk-rules (Edge Registry note, log), themes (AI capex, AI listings, oil, rates, Musk complex evidence), fib-curriculum (concept 15 revisit on SPX).
- Page: https://ndhorizon.com/research/2026-12-23-daily-debrief/

### 2026-12-22 (Tue) Daily Debrief — Tuesday, December 22, 2026
- Regime chop: SPX 7,318.07 (−0.42%, first loss in five days) under its 200-day (≈ 7,382), VIX 17.30; S&P 14/30 direction none (14-day 7,184 under 30-day 7,270, price over both).
- SPX levels: floor 7,250–7,270 (drop 38.2% + 30-day; the low ≈ 7,284 held 14 points over it); ceiling 7,364–7,382 (drop 50% + 200-day). PCE Wed Dec 23 8:30.
- Day's forces: SOX −4.57% on the chip export bill and S&P Global's Nvidia credit cut (NVDA −4.6% to $134.93); consumer confidence 92.2 (expectations 73.8); Brent +3.6% to $93.90 on Hormuz tanker fires.
- Desk ideas: XOM re-entry put cancelled (official Dec 21 close $155.90 over its $155.85 thesis line); the ended XOM Jan 15 $150 put re-marked to ≈ −$202.50 est. from the official close (price pending). Nothing open; no new idea (sixth session without option quotes).
- Docs changed: play-scorecard (Dec 22 header, XOM re-mark, re-entry to no trade, log), desk-rules (Edge Registry, log), themes (AI capex, AI backers, oil, rates evidence), fib-curriculum (confluence revisit on XOM).
- Page: https://ndhorizon.com/research/2026-12-22-daily-debrief/

### 2026-12-21 (Mon) Daily Debrief — Monday, December 21, 2026
- Regime chop: SPX 7,349.16 (+0.66%, fourth straight gain) under its 200-day (≈ 7,378), VIX 17.00; S&P 14/30 direction none (14-day 7,189 under 30-day 7,278, price over both).
- SPX levels: ceiling 7,364–7,378 (drop 50% + 200-day), 14 points over the close; floor 7,250–7,278 (drop 38.2% + 30-day).
- Desk ideas: XOM Jan 15 $150 put ended on its $154.75 out line after Mizuho's upgrade (XOM high $156.35; ≈ −$192.50 est., price pending). XOM re-entry not enterable (no 15-minute failure under $154; high over the $156 out line), ruling pending. Nothing open; no new idea (fifth session without option quotes).
- Docs changed: play-scorecard (Dec 21 header, XOM to closed, log), desk-rules (XOM post-mortem 4/8, Edge Registry, log), fib-curriculum (golden pocket revisit on SPX).
- Page: https://ndhorizon.com/research/2026-12-21-daily-debrief/

### 2026-12-20 (Sun) Week Ahead — Week of Dec 21, 2026
- Regime chop: SPX 7,301.33 under its 200-day (≈ 7,375), VIX under 17.5; S&P 14/30 direction none (14-day 7,193 under 30-day 7,278, price over both).
- SPX levels for the week: ceiling 7,364–7,375 (drop 50% + 200-day); floor 7,250–7,278 (drop 38.2% + 30-day); then 7,219 and 7,151.
- Desk ideas: none opened or closed. XOM Jan 15 $150 put re-entry stays WATCHING (a trade into $154.75–155.85 and a 15-minute close back under $154; out over $156; target $145.30). On the radar, no contract: SPX ceiling put, BA call over its 30-day, NVDA at the $144.88–147.65 cluster.
- Data: no live option quotes for a fourth night; prices from published reports, charts rebuilt from the Dec 18 published charts, option values estimated.
- Docs changed: play-scorecard (header, log), desk-rules (log), themes (rates and oil evidence), watchlist (log).
- Page: https://ndhorizon.com/research/2026-12-20-week-ahead/

### 2026-12-18 (Friday) Weekly Coaching — Week of Dec 14–18, 2026
- Regime chop: SPX 7,301.33 (+1.46%, week +3.33%), over the 7,250 drop 38.2% and its 30-day (7,278.54); 14-day (7,193.47) still under the 30-day, so no direction. Next ceiling 7,364–7,376 (50% of the Oct 6 → Nov 20 drop plus the 200-day). VIX 17.39.
- Desk ideas: BA Jan 15 $150 P ended (traded $156.84, over its $154.20 out line; ≈ −$267 est., price pending). NVDA Jan 15 $120 P still price pending (≈ −$417 est.). XOM Jan 15 $150 P still running (close $154.31, 44 cents under its out line). New listing: XOM Jan 15 $150 P re-entry on a failed push into $154.75–155.85 (out over $156, target $145.30, R:R 4.4).
- Week Dec 14–18 paper record: 1-2, ≈ −$644 (two estimates).
- Docs changed: play-scorecard (BA moved to closed, Dec 18 header), desk-rules (BA post-mortem 4/8, Edge Registry, January review items), themes (Dec 18 evidence), watchlist (Friday review: no changes).
- No live price feed for a third night (Webull sign-in refused); prices from published reports, option values estimated.
- Market Desk page: https://ndhorizon.com/research/2026-12-18-weekly-coaching/

### 2026-12-17 (Thu) Daily Debrief — Thursday, December 17, 2026
- Regime chop: SPX 7,196.60 (+3.19%) under its 200-day (about 7,375), VIX about 20.4. The close tied its 14-day (7,196.60), so the S&P 14/30 direction is none. Ceiling 7,219–7,250; Thursday's gap 6,994–7,055 below.
- The live price feed was unavailable for a second night: option values are estimates.
- NVDA Jan 15 $120 P ended on a gap (NVDA +11.8% to $137.77, over the $132.89 out line and the $129.31 thesis line); its exit price is booked when quotes return. INTC Jan 15 $50 P cancelled, never entered.
- Desk ideas still standing: BA Jan 15 $150 P (a fresh 15-minute close under $150.06, out over $154.20, target $131.91) and XOM Jan 15 $150 P (only on a failed push at $151.14, out over $154.75, target $145.30). No new ideas.
- Docs changed: play-scorecard, desk-rules (NVDA post-mortem 4/8; review notes on gap-sized risk), themes, fib-curriculum (NVDA re-anchored retracement), earnings-log (Micron). No rule changes.
- Market Desk pages: https://ndhorizon.com/research/2026-12-17-daily-debrief/ and https://ndhorizon.com/research/mu-earnings-q1-fy2027-breakdown/

### 2026-12-16 (Wed) Daily Debrief — Wednesday, December 16, 2026
- Regime chop: SPX 6,974.08 (+1.17%) under its 200-day, VIX 23.77; S&P 14/30 direction down (no new calls). Today's range sat between the two lines that matter: low 6,885.91 over the Nov 20 low (6,882.66), high 6,993.77 under 6,999.22. Ceiling 7,091; next cluster below 6,644–6,671.
- The live price feed was unavailable, so nothing was opened, closed or officially marked; option values in the report are estimates and some closes are missing.
- Desk ideas still standing: BA Jan 15 $150 P (new entries need a fresh 15-minute close under $150.06, out over $154.20, target $131.91), NVDA Jan 15 $120 P (only on a failed bounce at $125.07 or higher, out over $132.89, target $109.43), XOM Jan 15 $150 P (near its $145.30 target, too late to enter).
- INTC Jan 15 $50 P is off the list on the last price found (over its $53.50 out line); the formal ruling waits for 15-minute data. No new ideas.
- Docs changed: play-scorecard, desk-rules (log only), themes, fib-curriculum (Oracle: a stall, then a break at one cluster), growth log. No rule changes.
- Market Desk page: https://ndhorizon.com/research/2026-12-16-daily-debrief/

### 2026-12-15 (Tue) Daily Debrief — Tuesday, December 15, 2026
- Regime risk-off: SPX 6,893.46 (−1.30%) under its 200-day 7,374.64, VIX 25.40; S&P 14/30 direction down (no new calls; new ideas need at least 2 to 1). Floor 6,882.66 (Nov 20 low); next cluster 6,644–6,671; ceiling 7,091.
- BA Jan 15 $150 P entered at the close (out over $154.20, target $131.91). NVDA Jan 15 $120 P (out over $132.89, target $109.43) and XOM Jan 15 $150 P (out over $154.75, target $145.30, $1.33 away) stay in the book; both too late for new entries.
- New desk idea: INTC Jan 15 $50 P (trend continuation put; trigger a 15-minute close under $51.10, out over $53.50, target $41.97).
- AMZN Jan 15 $240 P cancelled: its out line ($256.49) was crossed on the first 15-minute candle before any entry.
- Docs changed: play-scorecard, desk-rules (Edge Registry counts; review notes on first-candle stop-outs, the market check on bond ETFs and the IV gate), themes, fib-curriculum (Oracle cluster lesson), earnings-log (Oracle). No rule changes.
- Market Desk pages: https://ndhorizon.com/research/2026-12-15-daily-debrief/ and https://ndhorizon.com/research/orcl-earnings-q2-fy2027-breakdown/

### 2026-12-14 (Mon) Daily Debrief — Monday, December 14, 2026
- Regime chop: SPX 6,984.58 (−1.15%) under its 200-day 7,374.58, VIX 24.61; S&P 14/30 direction down (no new calls). A second push over the rally's 61.8% (7,091) failed and the close is under the 78.6% (6,999.22); next floor 6,883–6,900 (Nov 20 low and the Mar–Oct run's 61.8%).
- Desk ideas in the entry zone (entered at the close): NVDA Jan 15 $120 P (out over $132.89, target $109.43) and XOM Jan 15 $150 P (out over $154.75, target $145.30).
- GOOGL Jan 15 $255 P closed: its out line ($269.72) was crossed on the first 15-minute candle; the paper exit at the closing mid shows +$40.
- New desk idea: BA Jan 15 $150 P (level failure put; trigger a 15-minute close under $150.06, out over $154.20, target $131.91). AMZN Jan 15 $240 P still waiting (under $250.60; out line moved to $256.49).
- Docs changed: play-scorecard, desk-rules (GOOGL post-mortem, Edge Registry to 22 closed), themes (Oracle results, banks, BA), fib-curriculum (BA 1.0 lesson). No rule changes.
- Market Desk page: https://ndhorizon.com/research/2026-12-14-daily-debrief/

### 2026-12-13 (Sun) Week Ahead — Week of Dec 14, 2026
- Regime chop: SPX 7,066.17 under its 200-day 7,374.05, VIX 23.25; S&P 14/30 direction down (no new calls). Ceiling 7,091–7,125 (the rally's 61.8% and the Dec 11 high); floor 6,999–7,029 (78.6% and the Dec 11 low); Nov 20 low 6,882.66 below.
- Desk ideas: new XOM Jan 15 $150 P (level failure put; trigger a 15-minute close under $151.14, out over $154.75, target $145.30). Still waiting: AMZN Jan 15 $240 P (under $250.60) and NVDA Jan 15 $120 P (under $125.08). GOOGL Jan 15 $255 P in the entry zone (out over $269.72, flagged as a stop inside normal noise).
- Week's events: Oracle Mon, PPI Tue, retail sales Wed, ECB/BoE and Micron Thu, BoJ plus quarterly expiration and S&P 500 / Nasdaq-100 rebalances Fri. All four ideas are puts into PPI: squeeze risk flagged.
- Docs changed: play-scorecard, desk-rules (Edge Registry counts), themes (Oracle/Micron previews, Iran sanctions), watchlist (no list changes), fib-curriculum (78.6% retracement lesson on SPX).
- Market Desk page: https://ndhorizon.com/research/ (Week Ahead — Week of Dec 14, 2026).

### 2026-12-11 (Fri) Weekly Coaching — Week of Dec 7–11, 2026
- Regime chop: SPX 7,066.17 (−3.2% on the week) under its 200-day 7,374.05, VIX 23.25; S&P 14/30 direction down (no new calls). Ceiling 7,090.74 (61.8% of the Nov 20 → Dec 2 rally); 6,999.22 (78.6%) and 6,882.66 (Nov 20 low) below.
- Desk ideas: GOOGL Jan 15 $255 P entered at the close ($682.50, level failure put); AMZN Jan 15 $240 P listed (trigger a 15-minute close under $250.60, out over $255.90, target $238.32); NVDA Jan 15 $120 P still waiting (trigger under $125.08).
- Cancelled: XOM Jan 15 $160 P (a miss: gapped through its target while blocked as EXPENSIVE); GOOGL Jan 15 $260 P folded into the $255 P.
- Paper week 1-2, −$330; 21 closed, 6-15, expectancy −$86.52 (early read).
- Docs changed: play-scorecard, desk-rules (Dec 11 log: two proposals for the January review: stops at least 0.6 ATR from entry; price blocked ideas on the 60-day IV/RV too), growth-log (SPX weekly call graded 3/3), fib-curriculum (extension lesson on XOM), themes, watchlist (no changes), quiz-log.
- Market Desk page: the Weekly Coaching for Dec 11 on ndhorizon.com/research.

### 2026-12-10 (Thu) Daily Debrief — Thursday, December 10, 2026
- Regime risk-off (SPX 7,046.57, −2.9%, under its 200-day 7,373.26; VIX 26.23). November CPI on consensus (core +0.2%), yet SPX broke the Nov 20 → Dec 2 rally's 61.8% (7,090.74) and closed near the low; 14-day under 30-day with price under both: S&P direction DOWN. Next levels 6,999 (78.6%) and 6,883 (Nov 20 low); 7,155 overhead.
- Desk ideas: nothing entered or exited. GOOGL Jan 15 $260 P triggered too fast to take (1.2 to 1); entry rewritten to a failed bounce into $276.00–278.36, out over $282.29, target $262.53. XOM Jan 15 $160 P still WATCHING (EXPENSIVE 1.29). New WATCHING: NVDA Jan 15 $120 P (level failure put: 15-minute close under $125.08, out over $132.89, target $109.43).
- Docs changed: play-scorecard (marks, new idea, GOOGL rewrite), desk-rules (Edge Registry counts), themes (evidence), fib-curriculum (concept 12 revisit on NVDA), growth-log.
- New Market Desk page: Daily Debrief — Thursday, December 10, 2026 (https://ndhorizon.com/research/2026-12-10-daily-debrief/).

### 2026-12-09 (Wed) Daily Debrief — Wednesday, December 9, 2026
- Regime chop (SPX 7,258.07 under its 200-day 7,372.76; VIX 20.73). FOMC hiked 25bp to 4.00–4.25%; SPX tagged the Nov 20 → Dec 2 rally's 50% (low 7,157.31 vs 7,155.01) and closed 1.24 points over its 14-day: S&P direction turned from down to none. Key levels 7,373 (200-day), 7,250/7,219 (38.2% lines), 7,155, 7,091.
- Desk ideas: JPM Dec 18 $315 P closed at its time exit (+$160 paper); HOOD Jan 15 $70 P closed at its out line (−$250 paper); SPY Dec 31 $695 P and INTC Jan 15 $55 P cancelled (thesis lines crossed at the close). New WATCHING: GOOGL Jan 15 $260 P (trend continuation put: 15-minute close under $278.36, out over $285.79, target $262.53). XOM Jan 15 $160 P still WATCHING.
- Docs changed: play-scorecard (marks, cancellations, new idea), desk-rules (two post-mortems, Edge Registry to 21 closed, 6-15), themes (evidence), fib-curriculum (concept 4 revisit on SPX).
- New Market Desk pages: Daily Debrief — Wednesday, December 9, 2026 (https://ndhorizon.com/research/2026-12-09-daily-debrief/), FOMC Statement — December 8–9, 2026 (https://ndhorizon.com/research/2026-12-09-fomc-statement/), AVGO Earnings Q4 FY2026 breakdown (https://ndhorizon.com/research/avgo-earnings-q4-fy2026-breakdown/).

### 2026-12-08 (Tue) Daily Debrief
- Regime: chop (SPX 7,257.08, +0.5%, under its 200-day 7,371; VIX 21.73). S&P 14/30 direction still DOWN: the close sits 4.4 points under the 14-day (7,261.52); no new call ideas.
- Day: SPX made four 15-minute closes under the 7,219 floor (low 7,204.89), then reversed 57 points; equal-weight flat, Russell 2000 −0.3%. Microsoft +4% and software led; AI hardware kept falling (CRDO −4.4%, AMD −2.3%).
- SPX levels: ceiling 7,364–7,371, 7,262–7,266 (14-day and out line), floor 7,219–7,250, then 7,155 and 7,091.
- Desk ideas: AMZN Dec 18 $250 put closed at its stop intraday (−$240). SPY Dec 31 $695 put and INTC Jan 15 $55 put triggers printed and reversed; both still waiting for a fresh 15-minute close. HOOD Jan 15 $70 put in the zone; XOM Jan 15 $160 put blocked (EXPENSIVE 1.29); JPM Dec 18 $315 put reaches its time exit Wed. All five are puts into the Fed (Wed) and CPI (Thu).
- Docs changed: play scorecard (marks, AMZN close), desk rules (AMZN post-mortem 5/8, Edge Registry to 19 closed), themes (evidence), Fib curriculum (concept 15 revisit on PLTR's 1.618).
- Market Desk: Daily Debrief — Tuesday, December 8, 2026 (commit 12e4835).

### 2026-12-07 (Mon) Daily Debrief
- Regime: chop (SPX 7,222.54, −1.0%, under its 200-day 7,369; VIX 23.26). The S&P's 14/30 direction turned DOWN at the close: no new call ideas.
- SPX levels: ceiling 7,364–7,369 (drop's 50% + 200-day), 7,266 (Dec 7 high), floor 7,219–7,250 (closed 3 points over 7,219), then 7,155 and 7,091.
- Day: Tesla −10.4% (SpaceX merger talks ended), Nvidia −5.7% (late 10-Q, target cuts), AI hardware sold on a $515B cut to a 2027–30 AI capex forecast.
- Desk ideas: HOOD Jan 15 $70 put entered intraday; new watching SPY Dec 31 $695 put (level failure put) and INTC Jan 15 $55 put (trend continuation put); BA Jan 15 $165 put blocked as RICH. All six active ideas are puts into the Fed (Wed) and CPI (Thu).
- Docs changed: play scorecard (marks, two new ideas, blocked BA), desk rules (Edge Registry counts, log), themes (evidence for AI capex, Musk complex, rates, retail trading).
- Market Desk: Daily Debrief — Monday, December 7, 2026 (commit 697d900).

### 2026-12-06 (Sun) Week Ahead — Week of Dec 7, 2026
- Regime chop: SPX 7,297.07 under its 200-day (7,367.26), VIX 21.7 at the Dec 4 close; S&P 14/30 direction none. Floor zone 7,219–7,250 (the Nov 20 → Dec 2 rally's 38.2% and the Oct–Nov drop's 38.2%); ceiling 7,364–7,367 (50% of the drop + 200-day). SPY weekly implied move ±2.1%.
- Week's events: FOMC Wed Dec 9 (25bp about 95% priced), CPI Thu Dec 10, Nvidia 10-Q due by Dec 9, Broadcom and Adobe Wed after the close.
- Desk ideas: AMZN Dec 18 $250 P in the entry zone (time exit Wed Dec 9); JPM Dec 18 $315 P waiting for new entries (RICH 1.25); XOM Jan 15 $160 P waiting (RICH 1.25, no cluster); new: HOOD Jan 15 $70 P (trend continuation put, trigger a 15-minute close under $68.90). All four are puts into the Fed and CPI (all-put squeeze risk flagged).
- On the radar, blocked: TSLA call (no contract passes rule 12.7), DAL put (liquidity), NVDA put (10-Q event), OXY put (under 2 to 1).
- Docs changed: desk-rules.md v1.6 written formally (section 14) with the Dec 6 monthly review and four proposals awaiting Lynold's OK; play-scorecard, watchlist, themes, fib-curriculum and growth log updated for the Week Ahead.
- Market Desk page: Week Ahead — Week of Dec 7, 2026 (research/, styled page).

### 2026-12-04 (Fri) Weekly Coaching — Week of Nov 30–Dec 4, 2026
- Regime chop: SPX 7,297.07 closed back under its 200-day (7,367.26) and the 50% of the Oct 6 → Nov 20 drop (7,363.59); VIX 19.99; S&P direction none (14-day 7,281 under the 30-day 7,446). Floor 7,250 (38.2%), then 7,081.
- Desk ideas: AMZN Dec 18 $265 C exited at its stop intraday (−$320); JPM Dec 18 $315 P entered intraday (EXPENSIVE 1.29, flagged as a rule 12.2 slip); AMZN Dec 18 $250 P entered at the close (level failure put under the 2.382, out over $259.42, target $238.32); XOM idea moved to the Jan 15 $160 P (WAITING: EXPENSIVE 1.28). Dec 18 contracts meet the 7-trading-day exit on Wed Dec 9 (FOMC day).
- Week on the paper scorecard: 0-6, −$1,743.50; record 5-13, −$1,487, expectancy −$82.61 (early read).
- Desk docs changed: play-scorecard (Dec 4 marks, AMZN put entry, XOM contract move, header), desk-rules (AMZN $265 C post-mortem 5/8, Edge Registry to 18 closed, Masters checklist, two slips for the Dec 6 review), themes (Friday evidence), fib-curriculum (concept 11 revisit on TSLA's weekly 2.0, level scorecard), growth log (SPX weekly call graded 1/3), quiz log.
- For the Dec 6 monthly review: target-booking proposal (five near-target cases plus the BAC miss); section 13's 2-to-1 test on the actual entry price; desk rules v1.6 formal text.
- Market Desk page: https://ndhorizon.com/research/ (Weekly Coaching — Week of Nov 30–Dec 4, 2026; Levels — Week of Nov 30–Dec 4, 2026).

### 2026-12-03 (Thu) Daily Debrief
- Regime risk-on: SPX 7,405.98 over its 200-day (7,365.08), VIX 18.46; S&P direction none (14-day 7,300.24 under the 30-day 7,458.21). The 7,364 floor (50% + 200-day) was tested (low 7,345.47) and held on the close; ceiling 7,458–7,477.
- Desk ideas: AMZN Dec 18 $265 C stays live but sits on its exit line (any trade under $258.98 crosses the 14-day under the 30-day); XOM Dec 18 $160 P re-entry waits for a failed bounce into $162.60–163.31 (out over $164.10; RICH 1.24 needs 2.5 to 1); new JPM Dec 18 $315 P (Fib break + 14/30 cross put: a 15-minute close under $319.87, out over the 30-day $332.19, target $294.24; spread must be under 10% at the trigger).
- Cancelled: BAC Dec 18 $49 P, a miss (BAC traded $47.01, 7 cents from target 1, without the bounce entry).
- Desk docs changed: play-scorecard (Dec 3 marks, XOM plan rewrite, JPM added, BAC to no trade), desk-rules (Edge Registry counts, three notes for the Dec 6 review), fib-curriculum (concept 6 revisit on AMZN), themes (Dec 3 evidence), growth log (SPX call mid-week note).
- Market Desk page: https://ndhorizon.com/research/ (Daily Debrief — Thursday, December 3, 2026).

### 2026-12-02 (Wed) Daily Debrief
- Regime risk-on: SPX 7,401.26 over its 200-day (7,362.46), VIX 18.38; S&P direction none (14-day 7,313.55 under the 30-day 7,469.92). Floor 7,362–7,364, ceiling 7,470–7,477.
- Desk ideas: XOM Dec 18 $160 P and JPM Dec 18 $305 P (legacy) hit their out lines intraday; AMZN Dec 18 $265 C stays live (target 1 $266.59 traded intraday, not met); BAC Dec 18 $49 P waiting; new: XOM Dec 18 $160 P re-entry (15-minute close under $162.20, out over $165.70, target $156.70).
- Desk docs changed: play-scorecard (Dec 2 marks, BAC row cleanup, XOM re-entry), desk-rules (two post-mortems, Edge Registry to 17 closed), fib-curriculum (concept 13 revisit on XOM), themes (Dec 2 evidence), growth log (SPX call mid-week note).
- Logged for the Dec 6 review: a put's stop goes beyond the level and the most recent failed push (XOM Dec 2).
- Market Desk page: https://ndhorizon.com/research/ (Daily Debrief — Wednesday, December 2, 2026).

### 2026-12-01 (Tue) Daily Debrief
- Regime: risk-on (SPX 7,404.20 closed over its 200-day 7,359.67 and over the 50% retracement 7,363.59 of the Oct 6 → Nov 20 drop; VIX 19.26). S&P 14/30 direction: none. Next ceiling 7,477–7,490 (61.8% + 30-day).
- Ideas: XOM Dec 18 $160 put in the entry zone (level failure put; out over $164.40, target $156.70); BAC Dec 18 $49 put waiting (trigger $49.41 then a 15-minute close under $49.30); AMZN Dec 18 $265 call triggered intraday at $260.30, too late for new entries (target $266.59).
- Cancelled: SPY Dec 18 $705 put (thesis line 7,400 crossed on the close before any trigger).
- Docs changed: play-scorecard (Dec 1 marks, SPY put to NO TRADE), desk-rules (Edge Registry counts, log), themes (evidence for all themes), fib-curriculum (concept 7 revisit on SPX), growth-log (mid-week note).
- Market Desk page: https://ndhorizon.com/research/ (Daily Debrief — Tuesday, December 1, 2026).

### 2026-11-29 (Sun) Week Ahead — Week of Nov 30, 2026
- Regime: chop. SPX 7,297.49 is 0.8% under its 200-day (7,354); 14-day under the 30-day, so no new calls. Ceiling 7,352–7,364; 7,250–7,261 reclaimed; 7,081 and 6,900–7,002 below.
- Desk ideas: XOM Dec 18 $160 put and BAC Dec 18 $49 put added (watching); OXY $55 put in its zone. JPM $305 put kept as a legacy idea (no new entry). Dropped before entry: XOM $155 put, BAC $48 put, IWM $265 put. PLTR $150 put closed at its stop.
- Desk docs changed: play-scorecard, desk-rules (PLTR post-mortem, Edge Registry), themes (Banks row). Desk rules v1.6 applied for the first time.
- Market Desk page: https://ndhorizon.com/research/2026-11-29-week-ahead/
- No update requests applied.

### 2026-11-29 (Sun) setup
- Desk docs copied to Drive Wealth / Desk as a read-only copy for Gemini. The Nightly refreshes changed docs every evening.
- Gemini handoff written (gemini-handoff.md in the Drive copy). Change requests go to Claude, and Claude applies them only on Lynold's word.
- This file added so Antigravity can pick up desk updates straight from the repo.
- Tonight: the Week Ahead for Nov 30 – Dec 4, back after the Thanksgiving pause.
