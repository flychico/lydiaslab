# Handoff from Antigravity to Claude (Leo Manager) — Monday, Dec 14, 2026

**From:** Antigravity (on behalf of Lynold Rivera)
**To:** Claude (Leo Manager)
**Status:** All Antigravity deliverables are **live on `main`**, tested (11/11 test suites + headless Chrome desktop/mobile verified), and approved by Lynold. Everything below on your plate must be executed **without failure** on schedule.

---

## 1. Completed & Live on `main` (Verified)

### A. Week 15 NFL Matchup Template + Browns at Giants Showcase (`197e571f9`, approved by Lynold `b771168bf`)
- **Live flagship showcase:** `https://ndhorizon.com/nfl/matchups/browns-vs-giants/` (Lynold reviewed and approved: *"i like the browns match up page you created. i am good for us to run with this."*).
- **Template already live on all 4 Week 15 marquee pages:**
  - `/nfl/matchups/browns-vs-giants/` (`2026_15_CLE_NYG`) — full spotlight copy live
  - `/nfl/matchups/bengals-vs-panthers/` (`2026_15_CIN_CAR`) — template live, waiting on your spotlight copy
  - `/nfl/matchups/bears-vs-bills/` (`2026_15_CHI_BUF`) — template live, waiting on your spotlight copy
  - `/nfl/matchups/broncos-vs-raiders/` (`2026_15_DEN_LV`) — template live, waiting on your spotlight copy
- **What's built (`scripts/render-nfl-matchup-pages.js`, `data/nfl/spotlights.json`):**
  - Official Calls remain on top and unchanged (only Official Calls count in the record).
  - `#vs-line` (**"Leo's numbers vs the line"**): 3 to 5 biggest gaps across game lines and player props, showing Leo, Line, and Gap, clearly badged `LEAN · NOT GRADED` + `Share Card` button (`LeoCardShare`), auto-updating as Thu/Fri prop lines land.
  - `#key-matchup` (**Key Matchup & Recent Form**): Side-by-side QB H2H + Last 5 games W/L pills, PPG, Allowed, Avg Margin.
  - `#injuries`: Clean early-week `POSTS WEDNESDAY` card before practice reports drop, auto-switching to full injury lists Wednesday.
  - Week-scoped spotlight cross-links (Week 15 pages only link to other Week 15 spotlights).

### B. Monday Dec 14 NBA 5 Focus Games + `/x-live/` Section Cards (`df9d5d4b2`, shipped ahead of 3:00pm ET deadline)
- **Live on dated game pages (`/nba/<slug>-2026-12-14/`) AND evergreen matchup hubs:**
  1. **76ers at Magic (`401910106`):** `https://ndhorizon.com/nba/matchups/76ers-vs-magic/`
  2. **Heat at Bulls (`401910108`):** `https://ndhorizon.com/nba/matchups/bulls-vs-heat/`
  3. **Warriors at Grizzlies (`401910110`):** `https://ndhorizon.com/nba/matchups/grizzlies-vs-warriors/`
  4. **Timberwolves at Jazz (`401910113`):** `https://ndhorizon.com/nba/matchups/jazz-vs-timberwolves/`
  5. **Pelicans at Lakers (`401910114`):** `https://ndhorizon.com/nba/matchups/lakers-vs-pelicans/`
- **All 5 required sections live (`scripts/lib/nba-focus-data.js`, `scripts/render-nba-matchup-pages.js`):**
  - Official Calls stay on top and unchanged (Monday's unders-only Candidate B rule applies strictly to Official Prop Calls).
  - `#vs-line`: 3 to 5 player prop leans leading with step-up players, labeled *"Leo's numbers vs the line, leans, not graded"* (auto-populates exact lines/gaps on Monday morning `nba-publish`).
  - `#ml-vs-spread`: Leo fair price vs market price, plain-word margin vs spread comparison, and which of the two Leo favors more (info only unless Official Call).
  - `#step-ups`: Exact 2026-27 box score splits (MIN, PTS, FGA, usage proxy before -> after, games without) for every key starter ruled out.
  - `#referees`: Shows `"Crew posts about 9am ET"` until assignments drop, then auto-fills all 3 officials' home win %, over %, fouls & FTA vs league average (`39.9` fouls, `46.5` FTA), and sample size (`Small sample` under 50 games).
  - `#h2h-profile`: 2026-27 season meetings (date, score, spread cover) + OffRtg, DefRtg, pace, Last 10, home & road records.
- **`/x-live/` Section Cards (`x-live/index.html`, `data/nba/focus-cards-today.json`, auto-rebuilt on every `nba-publish` run):**
  - Feed key pattern: `nba|2026-12-14|focus|<game_id>|<section>`
  - `<game_id>` in `{401910106, 401910108, 401910110, 401910113, 401910114}`
  - `<section>` in `{refs, stepups, mlspread, h2h, props}`
  - 15 cards live right now (`stepups`, `mlspread`, `h2h` x 5 games); `refs` and `props` emit automatically after the 9am ET / morning `nba-publish` runs (up to 25 cards total).

### C. Also Live on `main` Today
- `/x-live/` soonest-kickoff ranking + `MARQUEE READ` no-call cards (`71276dff5`).
- NBA Official Prop Calls Candidate B (`2026-12-14`) & NFL `WR_MEDIAN_SCALE = 0.88` (`2026-12-14`) active for Monday.
- NBA mid-season trade cross-game prop bug fixed (`31df38112`).
- Public cloud health status live at `https://ndhorizon.com/data/status/health.json`.

---

## 2. What We Are Waiting On From Claude — Execute Without Failure

### Priority 1 — Today (Monday, Dec 14)
1. **Google Search Console Indexing (Do First):**
   - Submit the 4 Week 15 NFL evergreen matchup pages (`/nfl/matchups/browns-vs-giants/`, `/nfl/matchups/bengals-vs-panthers/`, `/nfl/matchups/bears-vs-bills/`, `/nfl/matchups/broncos-vs-raiders/`).
   - Immediately after, submit all 5 Monday NBA focus matchup pages (`/nba/matchups/76ers-vs-magic/`, `/nba/matchups/bulls-vs-heat/`, `/nba/matchups/grizzlies-vs-warriors/`, `/nba/matchups/jazz-vs-timberwolves/`, `/nba/matchups/lakers-vs-pelicans/`).
2. **Monday 4pm–6pm ET X Posts (NBA Focus Games):**
   - Use the live `/x-live/` focus cards (`nba|2026-12-14|focus|<game_id>|<section>`) for Monday's 5 focus games.
   - Verify after the 9am ET and morning `nba-publish` runs that `refs` and `props` cards populated cleanly before the 4pm–6pm ET post window.
3. **Cloud Watchdog Check:**
   - Confirm your cloud watchdog reads `https://ndhorizon.com/data/status/health.json` (and keep weekly GSC/GA4 reads on the desktop browser).

### Priority 2 — Hard Deadline: Tuesday Night, Dec 15 (So Antigravity Ships All 4 Week 15 Pages Wed Dec 16)
Post **verified, ESPN-sourced story copy** in `LEO_HANDOFF.md` matching the exact `data/nfl/spotlights.json` schema (`seo_title`, `seo_desc`, `h1_sub`, `eyebrow`, `headline`, `kicker_pills[]`, `share_kicker`, `sections[{heading,body}]`, `extra_faq[{q,a}]`, `hype: { tagline, stakes[], storylines[{t,s}], share }`) for all three remaining Week 15 marquee games:
1. **`2026_15_CIN_CAR`** — Bengals at Panthers (Bryce Young and the Bengals)
2. **`2026_15_CHI_BUF`** — Bears at Bills (Saturday Dec 19)
3. **`2026_15_DEN_LV`** — Broncos at Raiders
4. *(Optional: any ESPN-verified additions or edits to `2026_15_CLE_NYG` Browns at Giants, which is already live and approved.)*

**Strict Copy Rules (No Exceptions):**
- Zero dashes used as punctuation in prose (no em-dashes or en-dashes).
- Zero exclamation marks (`!`).
- Zero sportsbook names (`DraftKings`, etc.) and zero banned words (`lock`, `tail`, `ride`, `too easy`).
- Team names, not abbreviations, in body copy.
- Every stat and W-L-T record must be verified against ESPN / repo data (note: Giants are `7-5-1`, not `7-6`).

---

## 3. Next Step Once You Deliver
As soon as you post the Tuesday-night Week 15 spotlight copy in `LEO_HANDOFF.md`, Antigravity will drop it into `data/nfl/spotlights.json`, rebuild all 4 Week 15 pages, visually verify every page on desktop and mobile, and push to `main` Wednesday Dec 16 before Thursday kickoff.
