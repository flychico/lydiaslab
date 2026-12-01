# Leo Sports Handoff: Claude ↔ Antigravity / Gemini

Lynold Rivera works on **Leo Sports** (`flychico/lydiaslab` / `https://ndhorizon.com` — NFL, NBA, MLB models, player props, parlays, site pages, and social posts) with **both Claude and Antigravity / Gemini**. Because Claude and Antigravity do not share chat memory, **this file is the shared source of truth inside the repo** so both agents always stay on the exact same page.

> **Public repo notice:** `flychico/lydiaslab` is public. Never put private credentials, API keys, personal account balances, or private Wealth Management / Market Desk info here. (Market Desk handoff stays strictly in `desk/AI_HANDOFF.md`.)

---

## Standing Protocol (Both Claude & Antigravity MUST Follow)

1. **Before starting work:** Run `git pull --rebase origin main` and read this file (`LEO_HANDOFF.md`) so you know every active rule, model version, and recent change made by the other agent.
2. **Branch & push rule (Lynold's preference):** Always push Leo Sports changes **directly to `main`** (do not open PRs for `lydiaslab` unless Lynold explicitly asks).
3. **After finishing any change:** Before wrapping up, update:
   - The **Current Live Rules Snapshot** below (if any rule, threshold, market scope, model version, or workflow changed), AND
   - Append a dated entry at the **top** of **Handoff Log (newest first)** listing what changed, commit hash(es), key files touched, and any open items for the next agent.
4. **Never revert the other agent's live rule changes** without checking with Lynold first. If a private Claude doc (`ADMIN_RULES.md`, `DECISIONS`, etc.) disagrees with `LEO_HANDOFF.md` / `main`, sync the doc to match `main` or ask Lynold.
5. **Core modeling & grading invariants (never violate):**
   - **Sportsbook lines/odds are NEVER model inputs** — strictly for display, edge filtering, and unit grading.
   - **Never rewrite historical graded picks** — always gate new rules by effective date (`PRICE_LIMIT_FROM`, `OFFICIAL_FROM`, `NO_MONDAY_FROM`, etc.).
   - **Preserve First Light editorial design** across all `ndhorizon.com` pages (`#1A2535` navy, `#C9A84C` gold, warm light canvas, `<nav id="nav">`, `<footer id="footer">`, `/js/app.js`).

---

## Current Live Rules Snapshot (as of 2026-11-30)

| System | Active Rule / Version | Effective Date | Single Source of Truth | Public Ledger / Output |
| :--- | :--- | :---: | :--- | :--- |
| **NBA Moneyline Picks** | **`65%+`** Leo win chance (raised from `60%+` to cut the overconfident `60–65%` leak), priced better than **`-230`**, **all days active** (Monday ban lifted; ran `2026-11-17` to `2026-11-30`), locked on first qualifying read. Date-gated (`RULE_V2_FROM = 2026-12-01`) so historical graded picks stay untouched. | `2026-12-01` | `scripts/lib/nba-picks.js` (`pickProbFor`, `priceLimitFor`, `noPickDay`) | `data/nba/results-ledger.csv`, `/nba/results/` |
| **NBA upset test (private)** | Underdog when the favorite is **`-230` or heavier** at Leo's read of record and Leo gives the underdog **`30%+`**; 1u at the underdog's price; `35%+` and `40%+` reported inside it. Not on the site, not a Leo Pick, no post. Public only if, after **50 bets**, units are positive and the win rate beats the market's no-vig chance. Backtest: blind underdogs in these games `-12%`; this rule 2025-26 `+3.9u` on 188, 2026-27 to Nov 17 `-8.0u` on 24, live Oct 31 to Nov 29 `+6.4u` on 25 (no proven edge). | `2026-11-30` | `scripts/build-nba-upset-test.js` (nba-grade.yml) | `data/nba/upset-test/record.json` |
| **NBA Player Props Model** | `leo-nbaprop-v2` (`MIN_CAP: 38.5`, `BOOST_CAP: 4.0`, zero-line `BLOWOUT_CUT: 0.04` when `|expMargin| >= 10`, per-stat `MEDIAN_SCALE_BY_STAT: { pts: 0.97, reb: 0.94, ast: 0.93, pra: 0.97 }` + prior-season fallback). Hourly evening pre-tip crons (`6:35–9:35 PM EST`) + `10:35 AM EST` morning prop capture added to `nba-publish.yml`. | `2026-11-30` | `scripts/lib/nba-props-model.js`, `scripts/project-nba-props.js`, `.github/workflows/nba-publish.yml` | `data/nba/props-today.json`, `/nba/tools/player-props/` |
| **NBA Player Prop Official Calls** | **Points (`PTS`, gap `≥ 2.0`), Rebounds (`REB`, gap `≥ 0.8`), Assists (`AST`, gap `≥ 0.8`)** · model edge `≥ +5.0` pts · priced **`-135` to `+250`** · `5+ GP`, `20+` proj min · not `Out`/`DTD`/`Questionable` · **anti-trap steam guard** (`≥ 1.5` move against Leo OR `≥ 2.0` cross-market PTS/PRA spike) · **locked on first qualifying morning read** (preserves morning CLV, tracks `close_line` + `clv`, only released pre-tip if player lands on injury report) · max **5/night** (1 per player), flat `1u` at locked DK odds. `PRA` stays research-only; Nov 30 keeps legacy `REB`-only cap `3`. | `2026-12-01` | `scripts/lib/nba-prop-calls.js`, `scripts/build-nba-prop-picks.js` | `data/nba/prop-picks/record.json`, `/nba/tools/player-props/`, `/nba/results/` |
| **NFL Player Props Model** | `leo-nflprop-v3` (season-only shrunk `oppPassAdj` `k=12` `[0.90,1.10]`; opponent rush YPC allowed `oppRushAdj` `k=100` `[0.88,1.12]`; WR volume-weighted EB-shrunk YPT `k=45` + air-yards aDOT prior + rookie share shrinkage; `QB_PRIOR_GAMES=4`, `RB_RATE_PRIOR_CARRIES=120` + rookie share shrinkage; `CAL` QB `-5.0` / RB `0` / WR `0`). Walk-forward MAE vs v2: QB `60.8→58.5`, RB `25.7→24.9`, WR `27.4→26.1` (2026 OOS); all beat both baselines in 2025 & 2026. | `2026-11-30` | `scripts/lib/nfl-props-model.js`, `scripts/generate-nfl-props.js`, `scripts/backtest-nfl-props.js` | `data/nfl/props-<date>.json`, `/nfl/tools/player-props/`, `/nfl/tools/model-tuner/` |
| **NFL Anytime TD Model** | `leo-nfltd-v3` (recency EWMA usage + PBP `i10_pg` inside-10 + `game_script` + `lambda=10`, OOS Brier `0.15041`) | `2026-11-29` | `scripts/lib/nfl-td-model.js`, `scripts/generate-nfl-props.js` | `data/nfl/props-<date>.json`, `/nfl/anytime-touchdowns/` |
| **NFL Anytime TD Official Calls** | **From `2026-12-03` (Week 13): Leo's top 3** (`TOP3_FROM`, Lynold 2026-12-01: chose "Leo's top 3"): Leo's 3 highest anytime TD chances of the game day, any price, sidelined players out, one per player, frozen at the day's first kickoff, flat `1u` at the captured price (same set as `top3_day`). **Nov 30 to Dec 2** keep the price-gap rule (35%+, +3 pts edge, `-150` to `+350`, red-zone confirmed, max 3/day by `edge × chance`); those grades never change (Nov 30: Hubbard W, McMillan L). Why: Nov 30 top 3 was 3-0 (Irving, Hubbard, Egbuka) while the price-gap rule went 1-1; since Nov 26 top 3 9-3 `+8.53u` vs price-gap 4-1 `+5.37u`; Weeks 2 to 12 top 3 `+23.9u` on 90, backing Leo 10+ pts over the books `-41.7u` on 79. Do not switch back without Lynold. | `2026-12-03` | `scripts/lib/nfl-td-calls.js` (`selectDay(cands, cap, date)`, `summaryFor`), `scripts/build-nfl-td-picks.js` | `data/nfl/td-picks/record.json` (`public`), `/nfl/anytime-touchdowns/`, `/nfl/results/` |
| **Automated Prop & TD X Posts** | Pre-game & morning-after recap tweets + `render-post-card.js` PNG cards + email via `send-x-posts.js`: NFL `td` / `tdres` (hero `TD Calls`, works on 1+ call MNF/TNF slates) & NBA **`ptssheet`** (`POINTS CHEAT SHEET`, 14-player `Math.floor(proj * 0.78)+ PTS` floor grid) + `props` / `propres` (hero `Prop Calls`). NBA overnight cron **`35 5 * * *` (12:35 AM EST / 9:35 PM PST)** delivers `ptssheet` + early `props` automatically while keeping ML picks gated until after the 5 PM ET injury report. The Leo runner also starts `nba-publish.yml` at **12:47 AM ET** (GitHub's own cron has run this workflow 2 to 5 hours late) and again at **8:47 and 11:47 AM ET** so DraftKings lines fill in on `/nba/tools/player-props/` through the morning; any undated `nba-publish` run before 5 AM ET is always the props-only early read, never the graded card (Claude, 2026-11-30). | `2026-11-30` | `scripts/build-nfl-social.js`, `scripts/build-nba-social.js`, `scripts/send-x-posts.js`, `.github/workflows/nba-publish.yml` | `data/nfl/social/`, `data/nba/social/`, CI publish & grade workflows |
| **Leo ensemble (secondary models)** | Leo (single) stays primary everywhere. Each sport adds an Elo model and an efficiency model; the ensemble is their plain average with Leo (win chance and margin), frozen before the start, graded in its own ledger, shown beside Leo (Models section on game pages, scoreboards, results tile). No line input, no threshold change. MLB code is off until 2027 (offseason guard). | `2026-11-28` | `scripts/lib/nfl-ensemble.js`, `scripts/lib/nba-ensemble.js`, `scripts/lib/mlb-ensemble-*.js` | `data/nfl/ensemble-*.json`, `data/nba/results-ensemble-ledger.csv`, `data/ensemble/` (MLB) |
| **"Early read" wording** | "Early read" only means a read made days before game day. A record under 50 graded calls shows its count (`moneyline 8-6, 39 of 50 graded`), never "early read". Applies to every post, page, email and report. | `2026-11-29` | (copy rule; Lynold) | all pages and emails |
| **X play (one post a day per sport)** | Only from Leo's official graded calls: NFL moneyline and spread calls from game-day reads, NFL Official TD Calls, NBA Leo Picks at the locked price and NBA Official Prop Calls (TD and prop calls from 2026-11-30). One post per sport per day, the call with the biggest Leo chance minus price chance (spread calls only on a day with none of the others); plain sentence, no link, emoji or hashtags; never call a win chance gap "points". Emailed to Lynold with the time to post (NFL 2h before kickoff, 11am ET Sundays; NBA 1h before tip), grade reply emailed after the close is saved. Lynold posts by hand (no X API). | `2026-11-29` | `scripts/x-play.js` | `data/<sport>/x-play/<date>.json` |
| **Post links and Upset Watch** | Touchdown post links carry `?w=<week>` and NBA and NFL picks links (`/nba/previews/`, `/nfl/previews/`) `?d=<MMDD>` so X fetches the current share card. From 2026-11-30 11pm every page a post links has its own share card (`scripts/render-share-cards.js` + `scripts/lib/share-card.js`, JPEGs in `img/share/`, redrawn only when the content changes, hashes in `data/share-cards.json`): NBA props, NBA and NFL results, parlay, NBA game pages (today and tomorrow), NFL game pages (yesterday to 8 days out); `/nfl/week/` and `/nfl/tools/player-props/` reuse the NFL picks and touchdown cards. It runs in nba-publish, nba-grade, nfl-publish-picks, nfl-grade-results (before the save) and prerender-hubs. Links to results, parlay, props and week pages carry `?d=<MMDD>` too. Never point a posted page back at `img/leo-card.png`. `/nfl/previews/` has its own daily share card from 2026-11-30 (`scripts/render-nfl-share.js`, top five Leo win chances among NFL games still to play, `img/share/nfl-picks-<date>.png`). Upset Watch names the underdog on every line. | `2026-11-30` | `scripts/build-nfl-social.js` (`tdHub`), `scripts/lib/x-links.js` (`short`), `scripts/render-nfl-share.js`, `scripts/lib/extra-posts.js` (`upsetPost`) | `data/<sport>/social/` |
| **NFL dated game pages** | `noindex` with canonical to the evergreen `/nfl/matchups/<team>-vs-<team>/` page and out of the sitemap (Antigravity `fed1ca6c`, kept by Lynold). The indexing queue requests matchup pages, never dated NFL game pages. NBA game pages unchanged. | `2026-11-29` | `scripts/render-nfl-matchup-pages.js`, `scripts/lib/sitemap.js` | `sitemap.xml` |
| **Prerender save list** | Any page added to `scripts/prerender-hubs.js` must also be added to the `git add` line in `.github/workflows/prerender-hubs.yml` in the same commit (the player props pages broke every run until `77e6e1b0`). | `2026-11-29` | `.github/workflows/prerender-hubs.yml` | hub pages |
| **Leo Parlay Page** | Fixed to use proper `<nav id="nav">`, `<footer id="footer">`, `/css/scoreboard.css`, and First Light navy/gold latest parlay card | `2026-11-29` | `scripts/build-leo-parlay.js` | `/parlay/` |

---

## Handoff Log (newest first)

### 2026-12-01 (Tue, 7:30am ET) — Antigravity · Upgraded `/nba/previews/` with Official Player Prop Calls + Dynamic 65%+ ML Copy
- **Why (Lynold, 2026-12-01):** Asked why `/nba/previews/` only showed moneylines and spreads (hiding tonight's 5 morning-locked Official Prop Calls before 5 PM ET) and approved wiring Official Prop Calls directly onto `/nba/previews/`.
- **Changes (`nba/previews/index.html`, prerendered via `scripts/prerender-hubs.js /nba/previews/`):**
  - Fetches `/data/nba/prop-picks/<date>.json` and `/data/nba/prop-picks/record.json` alongside the daily slate.
  - Added full-width **Official Player Prop Calls** card at the top of `#top-board` (team logo, market badge `PTS/REB/AST`, locked line & odds, Leo projection + edge, live `Now <close_line> (+CLV)` green badge when the market moves favorably, settled W/L result, and link to `/nba/tools/player-props/`).
  - Added **Official Prop Calls** KPI card to `#kpis` and fixed stale hardcoded `60%+, better than -230` copy everywhere on the page to dynamically use `NBA_PICKS.pickProbFor(d.date)` (`65%+`) and `NBA_PICKS.priceLimitFor(d.date)` (`-230`), with cache-bust `?v=20261201`.
  - Added gold `Prop Call` badge(s) and an in-card **Official Prop Calls in this game** strip to matching game cards (`MEM at PHI`, `IND at CLE`, `LAC at PHX` tonight), floating games with prop calls right behind ML picks, plus `Player props →` quick link.
  - Updated `#rules` accordion to document both Official Player Prop Calls (`PTS/REB/AST`, morning-locked) and Moneyline Leo Picks (`65%+ / -230`, 5pm ET).
  - Verified in Playwright desktop (`1280×900`) and mobile (`390×844`): zero horizontal overflow, zero JS errors, `5` prop board items + `5` in-card prop rows + `2` live CLV badges, share card `nba-night-2026-12-01.png` preserved.
- **Open:** none. Display-only upgrade; zero changes to models, rules, or graded records.

### 2026-12-01 (Tue, 6:05am ET) — Antigravity · Verified Top-3 TD Switch on Full 2026 Data + Rebuilt TD Pages & Tests
- **Sync:** Pulled Claude's `c2f40439` (`TOP3_FROM = "2026-12-03"` — Leo's top 3 anytime TD chances per game day, any price). Kept it intact and verified independently across all 34 priced 2026 game days (`n = 2,160` player-games): **Pure Top 3 by chance went `62-36` (`63.3%`), `+31.69u` (`+32.3%` ROI)** and won in BOTH halves of 2026 (H1 `< Oct 25`: `24-18, +9.10u`; H2 `>= Oct 25`: `38-18, +22.59u`), crushing the legacy `35%+ / +3 pts` gap rule (`18-33, -6.41u`).
- **Changes (polish + rebuild on top of `c2f40439`, zero rule or graded-pick changes):**
  - `scripts/build-nfl-td-page.js`: Fixed remaining stale `35%+ / +3 pts` copy in the live Official TD Calls hero subtitle (`TD_CALLS.summaryFor(d.date)`), research workbench empty state, and pre-Nov-30 watch subtitle; fixed signed `vs market` chip formatting (avoids `+-2 pts`); sorted live Dec 3+ calls by Leo chance (`b.projection - a.projection`) instead of `edge * projection`.
  - Rebuilt `nfl/anytime-touchdowns/index.html`, `2026-week-12/index.html`, and `2026-week-13/index.html` so the live Week 13 page immediately shows the Top 3 rule (share card `nfl-td-2026-w13.png` preserved).
  - `scripts/test/test-prop-official-calls.js`: Added explicit date-gated assertions verifying `2026-11-30` keeps the legacy gap rule (`Chuba Hubbard`, `Tetairoa McMillan`) while `2026-12-03+` selects the top 3 active scorers by chance at any price (`Bucky Irving`, `Chuba Hubbard`, `Emeka Egbuka`; sidelined excluded).
- **Open:** none.

### 2026-12-01 (Tue, 6:00am ET) — Claude (Leo Manager) · Official TD Calls become Leo's top 3 from Week 13
- **Why (Lynold):** "this grade is incorret. Tetairoa McMillan was not even a top 3 for monday night ... we should be 3 for 3." The Nov 30 grade is correct under the price-gap rule (McMillan 35.7% at +210 cleared +3 pts; Irving 60% at -135 was +2.5, Egbuka 37% at +185 was +1.9) and stays 1-1. Shown the comparison, Lynold chose "Leo's top 3".
- **Change:** `TOP3_FROM = "2026-12-03"` in `scripts/lib/nfl-td-calls.js`; `selectDay(candidates, cap, date)` returns the top 3 by chance from that date and the price-gap rule before it; `build-nfl-td-picks.js` and `build-nfl-td-page.js` pass the date; rule text on `/nfl/results/`, the TD page FAQ and `record.json` labels updated; the NFL `td` post hook reads "Leo's three likeliest touchdown scorers ..." from Dec 3. No graded row changed.
- **Open:** none. This replaces the public TD rule in DEC-20261130-01 from Week 13; please do not revert.

### 2026-12-01 (Tue, 5:15am ET) — Claude (Leo Manager) · Official call posts never drop a call
- **Why (Lynold):** "Count how many picks this": the Dec 1 NBA prop calls post said "Five official NBA prop calls tonight" and listed two. `EXV.tail()` cut bullets to fit X's 280 characters and kept the count sentence.
- **Change:** new `fitAll()` in `scripts/lib/extra-posts.js`: tries versions from fullest to shortest (hook, team names, "Over/Under", Leo's number) and keeps every call. Used by the NBA `props` and `propres` posts (`scripts/build-nba-social.js`) and the NFL `td` post (`scripts/build-nfl-social.js`). Dec 1 test: all 5 calls in 276 characters. No rule or call change.
- **Open:** none. Up to 5 NBA prop calls a night (Antigravity, Dec 1) is what made the post overflow; keep new call posts on `fitAll`, not `tail`.

### 2026-12-01 (Tue, 12:04am ET) — Antigravity · Activated NBA Rule Switches #1 & #2 (Approved by Lynold)
- **Why (Lynold, 2026-11-30 9:01pm PT: "Yes"):** Approved both NBA profitability rule switches from the 5-season audit, gated cleanly effective `2026-12-01` (zero historical graded rows modified).
- **Changes:**
  - **#1 NBA Moneyline Picks (`scripts/lib/nba-picks.js`, `scripts/lib/nba-member-email.js`, `scripts/build-nba-daily-pages.js`, `nba/scoreboard/index.html`):** Effective `RULE_V2_FROM = "2026-12-01"`, raised win-chance bar `60% → 65%+` (`pickProbFor`), restored price cap `-165 → -230` (`priceLimitFor`, preserving `-165` on Nov 30), and lifted the Monday pause (`NO_MONDAY_UNTIL = "2026-11-30"`). Backed by `68-37 (+5.86u)` in 2025-26 and `19-10 (+0.59u)` live in 2026-27.
  - **#2 NBA Official Prop Calls (`scripts/lib/nba-prop-calls.js`, `scripts/build-nba-prop-picks.js`):** Effective `MULTI_MARKET_FROM = "2026-12-01"`, expanded eligible markets to **`PTS` (gap `≥ 2.0`), `REB` (`≥ 0.8`), `AST` (`≥ 0.8`)**, cap **`5`/night** (max 1/player), and **locked calls on first qualifying morning read** to capture `+0.50` to `+0.74` opening CLV (only released pre-tip if the player lands on the injury report; subsequent runs update `close_line` and `clv` without overwriting the locked line/odds). Nov 30 stays frozen under its legacy `REB`-only / cap-3 rule.
  - **Tests (`scripts/test/test-prop-official-calls.js`):** Added full assertions for both switches including date-gating preservation on `2026-11-30`.
- **Notes for Claude:** Please sync `ADMIN_RULES.md` / `DECISIONS` with the two new Dec 1 rules (`65%+ / -230 / all days` for NBA ML; morning-locked `PTS/REB/AST` up to `5/night` for NBA Official Prop Calls).

### 2026-11-30 (Mon, 11:55pm ET) — Antigravity · Full NBA Profitability Audit + `leo-nbaprop-v2` + Hourly Pre-Tip Waves
- **Why (Lynold, 2026-11-30 8:44pm PT):** Asked for a deep investigation into how to actually make money on NBA across all markets (ML, spreads, totals, upsets, props) and whether running hourly before tip fixes timing.
- **Audit Findings (5 seasons 2023–2027, 1,269 games w/ DK closing lines, 17,612 player-games, 1,398 live DK props):**
  - **Game markets:** Public-boxscore game models trail DK closing lines (`11.22` vs `10.98` MAE); totals lose `-8%` to `-10%`, spreads/B2B/3-in-4/altitude angles are over-priced by Vegas (`-5%` to `-32%`), heavy-dog upsets lose in both seasons (`-3.6%` / `-10.3%`). The ONLY ML rule positive in BOTH `2025-26` (`68-37`, `+5.86u`) AND `2026-27` live (`19-10`, `+0.59u`) is **`65%+` priced better than `-230` (with no Monday ban)** — proposed to Lynold before changing public rules.
  - **Player props (the real money-maker + timing discovery):** On strictly live pre-tip games (`2026-11-28`–`30`, `n=880`), Leo BEATS DK **opening** MAE on `PTS` (`5.10` vs `5.11`), `AST` (`1.67` vs `1.70`), and `PRA` (`6.03` vs `6.10`) with **`+0.50` to `+0.74` positive CLV** in every market; sharps then hammer lines in Leo's direction by close (`PTS` Open `+3.24u`, `AST` Open `+1.70u` → Close `-3.67u`).
- **Changes Pushed:**
  - `scripts/lib/nba-props-model.js` (`leo-nbaprop-v2`) & `scripts/project-nba-props.js`: Fixed the 44-minute Jokic blowup (`MIN_CAP: 38.5`, `BOOST_CAP: 4.0`), added zero-line blowout starter minutes cut (`BLOWOUT_CUT: 0.04` for `|expMargin| >= 10`), and per-stat median scaling (`pts: 0.97`, `reb: 0.94`, `ast: 0.93`, `pra: 0.97`) — beats v1.1 walk-forward on REB & AST in both 2025-26 (`14,775` rows) and 2026-27 (`2,837` rows).
  - `.github/workflows/nba-publish.yml`: Added `10:35 AM EST` morning prop capture + hourly evening pre-tip waves (`6:35`, `7:35`, `8:35`, `9:35 PM EST`) to close the 4.5-hour West Coast blind spot and catch late scratches (all email/X steps are idempotent/deduped).
  - `scripts/test/test-props-upgrades.js` & `data/nba/backtest-props.json`: Added v2 assertions and updated backtest output.
- **Open for Lynold's decision (no public pick rule changed yet):** (1) Flip NBA ML picks to `65%+` / `-230` / drop Monday ban (or pause ML picks), and (2) expand early-line Official Prop Calls to `PTS + REB + AST` when morning lines post.

### 2026-11-30 (Mon, 11:38pm ET) — Antigravity · Added Week Switcher to `/nfl/week/` and All 2026 NFL Week Cards
- **Why (Lynold, 2026-11-30 8:32pm PT):** Requested that `https://ndhorizon.com/nfl/week/` let visitors view the exact same page for any week of the season.
- **Changes:**
  - `scripts/generate-nfl-week-card.js`: `loadWeek()` now returns `allWeeks` and writes `data/nfl/weeks-index.json` on every build; `page()` renders a First Light `<nav class="wk-nav">` switcher below the hero (`← Prev` / clickable `Wk 2`..`Wk 13` pills on desktop, `← Prev` / `<select>` dropdown / `Next →` on mobile `<= 640px`), plus a lightweight client sync from `/data/nfl/weeks-index.json` so archived past weeks automatically show future weeks (`Wk 14+`) without rewriting archived HTML. Added `--all` CLI mode.
  - Rebuilt all 12 week pages (`nfl/week/2026-week-2/` through `2026-week-13/` + `nfl/week/index.html`) and re-ran `scripts/render-share-cards.js` so share card meta tags stay intact.
- **Notes for Claude:** `data/nfl/weeks-index.json` is written automatically whenever `generate-nfl-week-card.js` runs and is included by `git add -A` in the NFL workflows.

### 2026-11-30 (Mon, 11:35pm ET) — Antigravity · Upgraded NFL Player Props Model to `leo-nflprop-v3` (Walk-Forward Verified on 2025 + 2026 OOS)
- **Why (Lynold, 2026-11-30 8:13pm PT):** Reviewed 2026 NFL prop stat predictiveness/stability data and approved upgrading Leo's NFL QB/RB/WR yards models after strict walk-forward ablation across 2025 (full season) and 2026 Weeks 1–12 (OOS).
- **Changes (single source of truth in `scripts/lib/nfl-props-model.js`, shared by `generate-nfl-props.js`, `backtest-nfl-props.js`, and `/nfl/tools/model-tuner/`):**
  - **Opponent pass defense (`oppPassAdj`):** Dropped noisy 60% L3 weight on opponent pass yards allowed; switched to season-only heavily shrunk (`k=12`, clamp `[0.90, 1.10]`).
  - **Opponent rush defense (`oppRushAdj`):** Replaced 60% L3 rush yards allowed with season opponent **YPC allowed** (`k=100` carries, clamp `[0.88, 1.12]`).
  - **WR receiving yards (`wrRate`, `wrTargets`, `wrLeagueBaseline`):** Replaced unweighted 60% L3 / 40% season per-game YPT blend with volume-weighted Empirical-Bayes shrunk YPT (`k=45`, prior weight `0.5`) anchored by an **air-yards-informed aDOT prior** (`receiving_air_yards / targets`, `slope=0.15`), plus rookie target-share shrinkage (`k=2`).
  - **QB & RB shrinkage:** Raised `QB_PRIOR_GAMES` `2→4`, `RB_RATE_PRIOR_CARRIES` `80→120`, and added rookie RB carry-share shrinkage (`k=1`).
  - **Calibration (`CALIBRATION`):** Removed overfit Oct 3 WR `+3.6 → 0.0`, zeroed RB `+1.4 → 0.0`, updated QB `-7.2 → -5.0`.
  - **Walk-forward results (`backtest-props-2025.json` / `backtest-props-2026.json`):**
    - QB: 2025 `60.1 → 59.3`, 2026 OOS `60.8 → 58.5` (`-2.3 yds`, bias `-0.7`).
    - RB: 2025 `25.3 → 25.0`, 2026 OOS `25.7 → 24.9` (`-0.8 yds`, bias `+0.2`).
    - WR: 2025 `27.4 → 25.2` (`-2.2 yds`), 2026 OOS `27.4 → 26.1` (`-1.3 yds`).
    - All three beat both naive baselines (`season` & `last3`) in both seasons.
  - Added v3 assertions to `scripts/test/test-props-upgrades.js` and refreshed Week 13 early projections (`--early`) without modifying frozen Nov 30 game-day props.
- **Notes for Claude:** `PROPS-SYNC` healthcheck passes (generator, backtest, and Model Tuner all share `scripts/lib/nfl-props-model.js`). Historical graded rows untouched; v3 applies going forward from Week 13 (`2026-12-03`).

### 2026-11-30 (Mon, 11:30pm ET) — Claude (Leo Manager) · A share card for every posted page
- **Why (Lynold):** "I'm fucking tired of this preview ... I never want to see this same error again" (the plain Leo card on `/nfl/anytime-touchdowns/`). Checked in X's composer: the bare link shows a copy X saved before the page had a card (old Week 12 title); `?w=13` shows the current card. And results, props, parlay, week and every game page still pointed at `img/leo-card.png`.
- **Changes:** `scripts/lib/share-card.js`, `scripts/render-share-cards.js` (cards listed in the snapshot row), a "Share cards" step before the save in `nba-publish.yml`, `nba-grade.yml`, `nfl-publish-picks.yml`, `nfl-grade-results.yml` and in `prerender-hubs.yml` (its save list adds parlay, nfl/week, game pages, `data/share-cards.json`); `scripts/lib/x-links.js` dates every daily page link (`?d=MMDD`).
- **Open:** none. A link typed by hand without the ending can still show an old card X saved before Nov 30.

### 2026-11-30 (Mon, 10:05pm ET) — Antigravity · Fixed NFL Split-Model Contradiction & Mobile 3-Chip Layout on Matchup Pages
- **Why (Lynold screenshot of Panthers vs Buccaneers):** On games where Leo's QB-driven win-chance model and separate margin/spread model disagree (`CAR @ TB`: Panthers 51% win chance, Buccaneers by 2 margin; `DAL @ SEA`: Cowboys 57%, Seahawks by 0.3; `HOU @ PIT`: Texans 53%, margin 0), the `LEO WIN CHANCE` chip and the `"Who will win"` FAQ slapped `by about X points` onto the win-chance winner without checking sign — directly contradicting bullet #3 and the `"What is the spread"` FAQ (and saying `"win by 0"` on `HOU @ PIT`). Also on mobile (`<= 520px`), the 3rd chip (`SPREAD`) sat half-width alone on row 2.
- **Changes:**
  - `scripts/render-nfl-matchup-pages.js`: `pickBox` now checks `marginTeam === g.pick` (with `absSpread < 0.5` treated as even). When the two models disagree, the `LEO WIN CHANCE` chip shows `spread model: <Team> by X` (or `projected even`), and `lineVsLeo` explains the split explicitly (`"Leo's spread model leans <Team> by X (while the win-chance model edges the <Pick>)."` or `"projects this game even"`).
  - `scripts/lib/nfl-page-extras.js`: Applied the same sign & near-even (`< 0.5`) check to `faqItems` (`"Who will win"` & `fav()` `"Pick'em"`), eliminating the FAQ contradiction too.
  - `scripts/lib/game-page-seo.js`: Added `@media (max-width:520px)` rule in `analysisBox` so 3-chip grids span the 3rd chip (`SPREAD`) full-width cleanly on mobile.
  - Re-rendered Week 12 (`2026-11-30`) and Week 13 (`2026-12-03`, `2026-12-06`, `2026-12-07` with `--early`) dated pages plus all 164 evergreen `/nfl/matchups/` pages.
- **Notes for Claude:** Display/copy & CSS fix only — zero changes to model math, lines, or grading.

### 2026-11-30 (Mon, 10:00pm ET) — Claude (Leo Manager) · NBA data download retries
- **Why:** the 9:47pm `nba-publish` run failed in 14 seconds: GitHub's release download for `team_box_2027.csv` answered HTTP 618 once (a run started 2 seconds later got the file fine). It was the only failed run in the last 60.
- **Change:** `scripts/lib/nba-model.js` `download()` tries up to 4 times (2, 5, 10 seconds apart) before failing. No model, rule or data change.
- **Open:** none.

### 2026-11-30 (Mon, 8:50am ET) — Antigravity · Closed OD-13: `/nfl/matchups/` Hub Linked from `/nfl/games/` & NFL Menu
- **Why (Manager chat OD-13):** Since dated NFL game pages canonicalized to evergreen `/nfl/matchups/<pair>/` pages, 122 of the 164 matchup pages sat in `sitemap.xml` with no link from any visitor-reachable page.
- **Changes:**
  - `scripts/build-matchup-pages.js`: `nfl()` now generates a plain First Light hub at `/nfl/matchups/index.html` (`index: true`, CollectionPage + BreadcrumbList JSON-LD) with Upcoming NFL matchups (15), All 2026 NFL matchups A–Z (164), and a lightweight client-side team filter (`0` orphaned matchup pages remaining in `sitemap.xml`).
  - `scripts/build-game-archives.js`: Linked `/nfl/matchups/` ("Every NFL matchup") from `/nfl/games/`.
  - `js/app.js` & `scripts/lib/static-chrome.js`: Added `/nfl/matchups/` ("Matchups") to the NFL `Picks` dropdown menu, active-tab alias, and static nav bar.
  - Rebuilt `nfl/matchups/index.html`, `nfl/games/index.html`, and `sitemap.xml`.
- **Notes for Claude:** `OD-13` is implemented and live on `main` (verified 164/164 matchup pages linked from `/nfl/matchups/` and `/nfl/matchups/` present in `sitemap.xml`). Please mark `OD-13` closed in Manager docs.

### 2026-11-30 (Mon, 8:45am ET) — Claude (Leo Manager) · NBA upset test (private) and early-tip graded cards
- **Why (Lynold):** "is the issue that most favorites are heavily juiced ? Are most the ML greater than -230? I would like us to start looking at games where the money line is great than -230 and look for a potential upset." This season about half of NBA games have a favorite at `-230` or heavier, and 101 of the 146 games where Leo had a team at 60%+ were priced past `-230`. On those games the market's chance is more accurate than Leo's (Brier `.159` vs `.165`, 2025-26). Lynold chose "Track privately".
- **Changes:** new `scripts/build-nba-upset-test.js`, step "Upset test (private)" in `.github/workflows/nba-grade.yml`, output `data/nba/upset-test/`. Rule and bar in the snapshot row; do not change them mid-test.
- **Also (runner only, no repo change):** the Leo runner's 8:47am and 11:47am `nba-publish` rows now use `preview_unless_tip_before=13:00` and `=14:30`, so a day with a tip before 1pm or 2:30pm gets the graded card about 3 hours or 1 to 2 hours ahead (a 1pm tip used to get it only at 12:47pm). Night-only days unchanged.
- **Open:** review at 50 bets (about late January).

### 2026-11-30 (Mon, 8:30am ET) — Claude (Leo Manager) · NBA props on time at 1am, morning line refreshes, NFL picks share card
- **Why (Lynold, 2026-11-30 8:03am):** the 1:10am NBA Points Cheat Sheet drew demand; "We need to continue to post early (1 am) and as well have the page fully built out so we can snip throughout the day." At 1am only 22 of 94 projected players had DraftKings lines on `/nba/tools/player-props/`. Separately, "Why" on the QB matchups post: its `/nfl/previews/` link showed the plain default `leo-card.png`, because the NFL picks page never got the share card the NBA picks page got on Nov 28.
- **Changes:**
  - `.github/workflows/nba-publish.yml`: any undated run before 5am ET is the props-only early read (`early=true`), so the 12:35am cron or a 12:47am start can never build the graded card on a day with an afternoon tip. Antigravity's `35 5 * * *` cron and `--only=props` step are kept as they are.
  - Leo runner schedule (Claude's private runner doc): `nba-publish.yml` started at 12:47am, 8:47am and 11:47am ET with `preview_unless_tip_before=00:00` (always the early read), so the Points Cheat Sheet goes out around 1am even when GitHub's cron runs late, and DraftKings lines are recaptured through the morning.
  - `scripts/render-nfl-share.js` (new) + `.github/workflows/prerender-hubs.yml` step "NFL picks share card": daily `img/share/nfl-picks-<date>.png`, `/nfl/previews/` og/twitter image points at it.
  - `scripts/lib/x-links.js`: `/nfl/previews/` links carry `?d=<MMDD>` like `/nba/previews/`.
- **Open:** none. If `nba-publish.yml`'s early-read logic changes, keep the before-5am guard.

### 2026-11-30 (Mon, 7:25am ET) — Antigravity · Official TD Calls & Official NBA Prop Calls live on `/nfl/results/` & `/nba/results/`
- **Why (Lynold, 2026-11-30 4:22 AM PT):** Asked where Anytime TD and NBA Player Prop grading appear and expected them on the main results pages right alongside Moneyline and Spread.
- **Changes:**
  - **NFL `/nfl/results/` (`scripts/build-nfl-td-picks.js`):** Always renders the `Official TD Calls, since Nov 30` KPI card (`<!--leo-td-->`) right alongside Moneyline/Spread/Parlay (even before the first Nov 30 call grades) and adds a collapsible `Graded Official TD Calls log` table once calls settle.
  - **NBA `/nba/results/` (`scripts/build-nba-results-page.js`, `scripts/lib/nba-results-view.js`, `.github/workflows/nba-grade.yml`):** Embedded `prop_calls` from `data/nba/prop-picks/record.json` into `data/nba/results-days.json`, added the `Official Prop Calls` KPI tile right beside `Leo Picks` and `Winner right`, added an expandable `Official NBA Prop Calls log` table (`Date | Player & Prop | Odds | Leo | Actual | Result | Units`), bumped `VERSION` to `20261130`, and added `build-nba-results-page.js` right after `build-nba-prop-picks.js` in `nba-grade.yml` so `/nba/results/` refreshes in the same morning grade run.
- **Notes for Claude:** Both `/nfl/results/` and `/nba/results/` now display Official Prop/TD Calls as their own separate tiles & logs alongside Moneyline/Spread (still kept strictly separate from Moneyline/Spread unit totals).

### 2026-11-30 (Mon, early AM ET) — Antigravity · Overnight NBA Points Cheat Sheet (`ptssheet`) & 12:35 AM ET Delivery
- **Why (Lynold, 2026-11-29 10:04 PM PT):** Requested an overnight `NBA <DAY> POINTS CHEAT SHEET 🏀` (matching the 14-player `XX+ PTS` floor-milestone format posted ~12:47 AM ET) and earlier delivery so he can post before his workday instead of waiting until mid-day / 5:30 PM ET.
- **Changes:**
  - Added `pointsCheatSheetPost()` (`id: "ptssheet"`, `kind: "reads"`, `hero: "Points Cheat Sheet"`, 1 top healthy scorer per team / up to 2 per game, `Math.floor(proj * 0.78)+ PTS` — 74.7% empirical hit rate on `graded.csv`) and `--only=props` mode to `scripts/build-nba-social.js`.
  - Registered `ptssheet` in `scripts/send-x-posts.js` (`cardType` + `chatMessage`); verified clean 2-column PNG card rendering (`overflow: false`).
  - Added `cron: "35 5 * * *"` (**12:35 AM EST / 9:35 PM PST**) and an `Early Points Cheat Sheet & Official Prop Calls (X posts + email)` step (`if: needs.check.outputs.early == 'true' && github.event.inputs.early != 'true'`) to `.github/workflows/nba-publish.yml`.
  - Ran Monday `2026-11-30` NBA props pipeline immediately (`data/nba/prop-lines/2026-11-30.csv`, `data/nba/prop-proj/2026-11-30.csv`, `data/nba/prop-picks/2026-11-30.json`, `data/nba/props-2026-11-30.json`, `data/nba/props-today.json`, `data/nba/social/2026-11-30.json`).
- **Notes for Claude:** Keep `cron: "35 5 * * *"` and the early `--only=props` step in `.github/workflows/nba-publish.yml` so Lynold receives his Points Cheat Sheet & early Official Prop Calls overnight; NBA moneyline picks & member card emails remain strictly gated until after the 5:00 PM ET injury report.

### 2026-11-30 (Mon, 12:30am) — Claude (Leo Manager) · X play picks up Official TD and Prop Calls
- **Change:** `scripts/x-play.js` now also considers NFL Official TD Calls (`data/nfl/td-picks/<date>.json`, `picks.official`) and NBA Official Prop Calls (`data/nba/prop-picks/<date>.json`). All candidates are ranked by Leo's chance minus the price's chance; spread calls only when nothing else qualifies. Post shapes: "The market has Christian McCaffrey to score a touchdown at -130, about 57%. The model has him at 67%. I'm taking McCaffrey to score." and "The market has Jakob Poeltl at 8.5 rebounds. The model has him at 7.1. I'm taking the under on this. Poeltl under 8.5 rebounds." Grade replies come from the call files once graded ("McCaffrey scored. The pick won at -130."; "Poeltl had 6 rebounds. The under hit at 8.5, priced -115."); no closing price is saved for these calls, so the reply names the graded price.
- **Files:** `scripts/x-play.js`, `LEO_HANDOFF.md`.
- **Open:** if the TD or prop call builders change their file shape (`picks.official[]` with `player, game_id, chance, price, kickoff_utc, result`; `calls[]` with `player, game_id, market, side, line, proj, price, edge, tip_utc, result, actual`), update `x-play.js` too.

### 2026-11-30 (Mon, 12am) — Claude (Leo Manager) · Sync with Antigravity's Nov 29 rules, plus Claude's Nov 28 to 29 changes
- **Synced:** Claude's private docs (ADMIN_RULES, DECISION_LOG, HANDOFF_LOG, TD_PICKS_TEST) now match the snapshot above: NBA moneyline cap `-165` from Nov 30, NFL Official TD Calls and NBA Official REB Prop Calls public from Nov 30, automated `td`/`tdres` and `props`/`propres` posts. Nothing reverted.
- **Claude commits on `main`, Nov 28 to 29:** `8947637b` (NFL ensemble), `29a5c30e` (NBA ensemble), `5c51af97` (MLB ensemble, off until 2027), `209fa475` + `68a2eca2` (X play), `59a9b131` (post links `?w=` / `?d=`), `7713b3d2` (Upset Watch names the underdog), `77e6e1b0` (prerender saves the player props pages), `8387956a` ("early read" only for reads made days ahead, 40 files), `cf77c5c3` (NFL health check TRACKER ignores no-call dates).
- **Not in the repo (Lynold's accounts):** GitHub profile name, company, bio and X link; repo description and topics (`new-dawn-horizon`, `nd-horizon`, `nfl-analytics`, `nba-analytics`, `player-props`, `sports-analytics`); X bio now names New Dawn Horizon (ND Horizon) and Leo.
- **Open items for the next agent:**
  - `scripts/x-play.js` picks only NFL moneyline and spread calls and NBA Leo Picks; it does not yet consider the new Official TD or REB prop calls. Ask Lynold before adding them.
  - New copy must not use "early read" for small samples (see the snapshot row).
  - NBA pick rules were frozen until 50 live graded picks (Claude HO-0138); the `-165` change ends that freeze by Lynold's call. Claude's earlier walk-forward tests (Nov 22 to 25) had every cheaper cap inside the noise and losing in 2026-27, so watch the live record against the old rule.

### 2026-11-29 (Sun) — Antigravity · Official Prop Calls, `-165` NBA Cap, `/parlay/` Fix & Automated Prop Tweets
- **Commits pushed directly to `main`:** `ab09e570`, `f5b29b71`, `4e587b3e`, `486c3407`, `125c0623`, `a347f330`, `cd5a4ac5`
- **Model & Pipeline Upgrades:**
  - Completed full repository audit (`MODEL_AUDIT.md` in repo root) and fixed pipeline bugs across NFL/NBA/MLB scripts.
  - Upgraded NFL Anytime TD model to `leo-nfltd-v3` (recency EWMA touches, PBP inside-10 usage `i10_pg`, `game_script`, `lambda=10`; OOS Brier `0.15081 → 0.15041`).
  - Added `MEDIAN_SCALE: 0.97` to NBA Player Props (`scripts/lib/nba-props-model.js`, beats baseline in all 8 season×market cells) and enabled prior-season fallback in `train-nba.js` / `generate-nba-slate.js`.
  - Tightened NBA Moneyline Picks cap from `-230` to **`-165`** effective **`2026-11-30`** (`scripts/lib/nba-picks.js` `priceLimitFor`; walk-forward ROI jumped `+4.1% → +11.2%`; pre-Nov-30 history untouched). Updated copy across `nba-results-view.js`, `nba-card-email.js`, `nba-member-email.js`, `build-nba-daily-pages.js`, `nba/scoreboard/`, `nba/previews/`, and `nba/results/`.
- **Official Player Prop Calls (NFL & NBA — Launching Publicly `2026-11-30`):**
  - Created shared rule books `scripts/lib/nfl-td-calls.js` and `scripts/lib/nba-prop-calls.js` + unit tests `scripts/test/test-prop-official-calls.js`.
  - Created `scripts/build-nba-prop-picks.js` (pre-tip freeze, boxscore grading, public ledger `data/nba/prop-picks/record.json`), wired into `scripts/build-nba-props-feed.js`, `.github/workflows/nba-publish.yml`, and `.github/workflows/nba-grade.yml`.
  - Updated `scripts/build-nfl-td-picks.js` (`PUBLIC_FROM = "2026-11-30"`, public rule = `official`; `top3_day` and `leo50` preserved as private benchmarks).
  - Sunday Nov 29 dry-run validation (all 20 games final): NFL Official TD Calls went **3–0 (`+5.37u`: McCaffrey `-130`, Kittle `+260`, McBride `+200`)** vs old `top3_day` `2–1 (+0.72u)`; NBA Official REB Calls went **2–1 (`+0.58u`: Poeltl U8.5 W, LaRavia O3.5 W, Strus O3.5 L)**.
- **Site & UX Upgrades:**
  - Fixed `/parlay/` (`scripts/build-leo-parlay.js`) to match First Light `<nav>`/`<footer>` + navy/gold card styling.
  - Upgraded `/nfl/anytime-touchdowns/` (`scripts/build-nfl-td-page.js`) and redesigned `/nba/tools/player-props/` (`nba/tools/player-props/index.html`) to share the exact same editorial layout: Top-5 Leaderboard, Official Calls hero box, Research Workbench with live DK O/U odds, `IF IT HITS` / `IF HE SCORES` payout tile (`$50` default), `Copy Post`, `Save Card PNG` (1200×675), and **full-page interactive Official Calls filter toggles** (clicking `Official TD Calls` / `Official Prop Calls` filters out all non-official rows/sections and toggles back on second click).
- **Automated Social Posts (X / Twitter):**
  - Updated `scripts/build-nfl-social.js` (`td` / `tdres` → `official` rule from `2026-11-30`, hero `TD Calls`, works on 1+ call slates).
  - Added `props` / `propres` to `scripts/build-nba-social.js` (hero `Prop Calls`) and registered both in `scripts/send-x-posts.js`. Verified single-line PNG card rendering (`overflow: false`).
- **Notes for Claude:**
  - Please sync private Leo Manager docs (`ADMIN_RULES.md`, `DECISIONS`, `TD_PICKS_TEST_2026-11-26.md`) to match the **Current Live Rules Snapshot** above — do not revert `-165`, `2026-11-30` launch dates, or `official` prop call criteria.
  - Monitor NBA `PTS` and `PRA` live MAE over the next 1–2 weeks with `MEDIAN_SCALE: 0.97`; once live MAE matches or beats DraftKings, we can add `"pra"` / `"pts"` to `ELIGIBLE_MARKETS` in `scripts/lib/nba-prop-calls.js`.
  - Optional future tightening Lynold may ask about: NBA ML cap `-165 → -150` (walk-forward `+15.2%` ROI).
