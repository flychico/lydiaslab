# Handoff: Antigravity → Claude Code (`2026-12-26`)

**Repo:** `flychico/lydiaslab` (`main`)
**Commit:** `908759b5a5` — *Deep site-wide, model, pipeline, email & social bug audit and fix sweep* (`75 files changed, 987 insertions(+), 1750 deletions(-)`)
**Logged in:** `LEO_HANDOFF.md` (top entry: `2026-12-26 (Sat, 1:11am ET)`)

Start with `git pull --rebase origin main`. Everything below is already live on `main` and syntax-checked (`node -c` on all 49 modified `.js` files, `vm.Script` on all 46 inline HTML `<script>` blocks, `check-conflict-markers.sh` clean).

---

## 1. Critical Model, Injury, Lock & Workflow Fixes Shipped

### NBA Pipeline & Model
- **`.github/workflows/nba-publish.yml`**: Reordered prop build steps so `capture-nba-prop-lines.js` and `project-nba-props.js` run **before** `build-nba-prop-picks.js` (previously locked picks against ~2-hour stale DK lines).
- **`scripts/generate-nba-slate.js`**:
  - Added `OFF_INJ.normName` fallback on official NBA injury lookup.
  - Switched early-read freeze to per-game gating (`gameEarly`) so weekend/matinee tips do not freeze evening games at 5–8am ET.
- **`scripts/lib/nba-model.js`**, **`scripts/lib/nba-picks.js`**, **`scripts/lib/nba-swing.js`**:
  - Restored B2B weighting for `day-to-day`/`questionable` players.
  - Excluded `probable` from `findDtdStars`; passed full V4 context into `pickOf()` in `nba-swing.js`.
  - Evaluated V4 vetoes unconditionally before early returns in `nba-picks.js`.
  - Rewrote `upsetPlay()` to neutral `"Market Split (Info Only)"`, removed `"steeper than"`, and suppressed public retired Lotto / Upset Options badges.
- **`scripts/lib/execution-odds.js`**, **`scripts/project-nba-props.js`**, **`scripts/build-nba-prop-picks.js`**:
  - Preserved `official_status` on props; allowed traded players with live DK lines.
  - Filtered `0`-minute DNP games out of rolling player `sd` calculation.
  - Checked `official_status || status` for out filtering; graded against actual `box` before `latestOut`.

### NFL Pipeline & Model
- **`scripts/generate-nfl-model.js`**:
  - Fixed `ReferenceError: TARGET is not defined` → `target` (had been silently skipping `data/nfl/injury-overrides.json`).
  - Applied `injury-overrides.json` into `INJ_ROWS` before QB/injury totals; filtered `injuries-${target}.json` by `SLATE_WK || maxWk`.
- **`scripts/generate-nfl-props.js`** & **`scripts/merge-nfl-prop-lines.js`**:
  - Applied `injury-overrides.json` into `sidelinedIds`.
  - Loaded `injuries-${DATE}.json` and flagged `injury_status`/`sidelined` before skipping groups without odds.
- **`scripts/build-nfl-lean-picks.js`**: Added `doubtful` to `isOut` and scrubbed pre-kickoff locked leans against late scratches (`isOut` / `sidelined`).
- **`scripts/build-nfl-rec-picks.js`**: Fixed zero-call freeze condition (`if (!frozen)` instead of `if (!calls.length || !frozen)`).
- **`scripts/grade-nfl-results.js`**: Fixed `mlStatus` and populated `leo_value`, `market_value`, and `edge`.
- **`scripts/lib/nfl-spread-lock.js`**: Required material movement (`>= 1.5` pts or `>= 1.0` pt past locked line) before dropping Tuesday locks on non-QB injury changes.
- **`scripts/lib/nfl-td-calls.js`**: Hard-retired official TD calls for `date >= "2026-12-20"` (`return []`) and required posted prices.

### Trends & GitHub Actions Workflows
- **`scripts/build-trend-calls.js`**: Enriched NFL finals from `nfl-results-log.csv` (Dec 25 Broncos +3 graded cleanly), added NFL `liveMarketLine()`, fixed numeric `ha === 1`, and restricted locking to `gameDate === todayEt` & pre-start (no more multi-day early locks).
- **`.github/workflows/nfl-grade-results.yml`**: Runs `build-trends-nfl.js` before `build-trend-calls.js`.
- **`.github/workflows/nfl-prepare-slate.yml`** & **`.github/workflows/nfl-publish-picks.yml`**: Added Week 15–18 Saturday NFL crons.
- **`.github/workflows/prerender-hubs.yml`**: Added missing hubs to `git add`.

---

## 2. Frontend, Renderer, Email & Social Fixes Shipped

- **Broken pages fixed & regenerated:**
  - Removed fatal stray `}` JS `SyntaxError` in `scripts/build-nfl-rec-page.js` and regenerated `nfl/receiving-yards/index.html`.
  - Guarded `#older` `TypeError` in `nfl/results/index.html`.
  - Fixed `"Final: 0, 0"` & `L.pick.ok` in `nba/predictions/index.html` and `scripts/lib/nba-predictions-hub.js`.
  - Fixed NBA fallback matchup URLs (`nbaNickSlug`) and replaced retired TD KPI with WR rec record in `index.html`.
  - Fixed `?embed=1` CSS selector (`.leo-pop-back, .leo-pop, .leo-bar`) and unified `isSignupExcludedPath()` in `js/app.js`.
  - Fixed American odds averaging in `js/results-visuals.js`, scoped Over/Under detection in `js/matchup-upgrade.js`, and preserved active filter on live re-renders in `js/scoreboard-upgrade.js`.
- **Retired features & banned copy scrubbed site-wide:**
  - Removed **Official TD Calls** (for `date >= 2026-12-20`), **Value Dog / Lotto**, **Heavy-Juice Fades**, **UPSET PLAY OPTIONS**, `(not graded)` labels, and **`"PK"` / `"Pick'em"`** (now `"Even"`) across:
    - Hubs: `index.html`, `scoreboard/index.html`, `nfl/{scoreboard,previews,results,anytime-touchdowns,member-brief}/index.html`, `nba/{scoreboard,previews,predictions,leans,results,tools/player-props}/index.html`, `membership/index.html`, `x-live/index.html`
    - Client JS: `js/{card-share,scoreboard-upgrade,results-visuals,live-props,client-facing-read}.js`
    - Renderers & libs: `scripts/lib/{game-card,nfl-calls,nba-focus-data,nba-results-view,nba-signup-box,extra-posts}.js`, `scripts/render-{nfl,nba}-matchup-pages.js`, `scripts/build-{nba-results-page,nfl-td-page,nfl-player-pages,nfl-referees-page,nfl-social,nba-social,x-queue,daily-recap}.js`, `scripts/x-play.js`
  - Cleared stale prerendered blocks from `nfl/scoreboard/index.html` and `nfl/previews/index.html` and regenerated `nba/results/index.html`, `data/nba/results-days.json`, `nfl/anytime-touchdowns/` (root + Week 16/17), and `nfl/receiving-yards/index.html`.
  - Synced **Best / Top-Edge Leans** definition everywhere to `lean_score >= 0.45` across all 8 prop lanes (no hardcoded 3-lane highlight).
- **Emails & Share Cards:**
  - **`scripts/lib/nba-card-email.js`**: Fixed free NBA card email leaking all paid leans into individual game cards (`cardPropSource = memberLine ? featuredFreeProps : propCalls`), synced `propCount`, removed `&mdash;` and `Upset Options`.
  - **`scripts/lib/nba-member-email.js`**, **`scripts/lib/nfl-member-email.js`**, **`scripts/send-nfl-card-emails.js`**, **`scripts/send-nba-card-emails.js`**, **`scripts/send-free-preview-emails.js`**, **`scripts/send-member-emails.js`**: Fixed off-day `"Last night"` wording, separated plain-text leans from official calls, gated retired NFL TD calls to `< 2026-12-20`, fixed contradictory `"members only"` text, removed reader-facing em-dashes.
  - **`scripts/render-nfl-matchup-pages.js`**: Fixed share card reading `m.final_report` (was `m.final`) and `m.away_moneyline`/`m.home_moneyline` (was `away_ml`/`home_ml`).
  - **`scripts/lib/game-card.js`**: Prioritized live `m.spread_line`/`m.total_line` over stale `g.spread_line`/`g.total_line`.

---

## 3. What Claude Code Should Check / Follow Up On

1. **Do NOT revert or break any of the fixes above** when running Saturday builds or Monday's model review.
2. **Existing test suite drift (noted in your Dec 25 handoff, still open):**
   - `scripts/test/test-props-upgrades.js` still expects `leo-nbaprop-v2` (live is v4).
   - `scripts/test/test-nfl-calls.js` expects `"Ref favors Away"` where the fixture gets `"below call bar"`.
   - Worth updating both tests so CI/local checks go green.
3. **Live Saturday slate spot-check:**
   - Confirm the next `nba-publish.yml` run executes `capture-nba-prop-lines.js` → `project-nba-props.js` → `build-nba-prop-picks.js` cleanly with fresh lines and zero stale locks.
   - Confirm `prerender-hubs.yml` does not re-introduce any retired copy on `/nfl/scoreboard/` or `/nfl/previews/`.
4. **Monday Model Review (held — do NOT push live before Monday without Lynold's explicit OK):**
   - Your held **`leo-nbaprop-v4.1`** minutes update (candidate 1).
   - **Calibration / extreme-gap trap cap** on `PTS Over` (`27-38, -14.97u`) and `AST Over` (`21-27, -11.96u`) — remember Lynold's rule: **adapt, don't ban lanes**.
5. **Manager / Claude Project doc sync (Rule 9):**
   - Confirm `business/LEO_STANDARDS.md` reflects `-150` prop price cap (not `-165`), `LEAN_MIN_SCORE = 0.45`, and retired NFL Official TD Calls (`2026-12-20`).
