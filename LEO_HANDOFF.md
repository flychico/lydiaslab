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

## Current Live Rules Snapshot (as of 2026-11-29)

| System | Active Rule / Version | Effective Date | Single Source of Truth | Public Ledger / Output |
| :--- | :--- | :---: | :--- | :--- |
| **NBA Moneyline Picks** | `60%+` Leo win chance, priced better than **`-165`** (tightened from `-230`), no Mondays (`NO_MONDAY_FROM = 2026-11-17`), locked on first qualifying read | `2026-11-30` | `scripts/lib/nba-picks.js` (`PRICE_LIMIT = -165`, `priceLimitFor`) | `data/nba/results-ledger.csv`, `/nba/results/` |
| **NBA Player Props Model** | `leo-nbaprop-v1.1` with `MEDIAN_SCALE: 0.97` median calibration + prior-season fallback | `2026-11-29` | `scripts/lib/nba-props-model.js`, `scripts/project-nba-props.js` | `data/nba/props-today.json`, `/nba/tools/player-props/` |
| **NBA Player Prop Official Calls** | **Rebounds (`REB`) only** to start · gap `≥ 0.8` · model edge `≥ +5.0` pts · priced **`-135` to `+250`** · `5+ GP`, `20+` proj min · not `Out`/`DTD` · **anti-trap steam guard** (`≥ 1.5` move against Leo OR `≥ 2.0` cross-market PTS/PRA spike) · max **3/night** (1 per player), frozen pre-tip, flat `1u` at DK side odds. `PTS`/`PRA`/`AST` remain research-only until live MAE confirms parity. | `2026-11-30` | `scripts/lib/nba-prop-calls.js`, `scripts/build-nba-prop-picks.js` | `data/nba/prop-picks/record.json`, `/nba/tools/player-props/` |
| **NFL Anytime TD Model** | `leo-nfltd-v3` (recency EWMA usage + PBP `i10_pg` inside-10 + `game_script` + `lambda=10`, OOS Brier `0.15041`) | `2026-11-29` | `scripts/lib/nfl-td-model.js`, `scripts/generate-nfl-props.js` | `data/nfl/props-<date>.json`, `/nfl/anytime-touchdowns/` |
| **NFL Anytime TD Official Calls** | **`official` rule** replaces raw `top3_day` publicly (`top3_day` & `leo50` kept as private benchmarks): Leo chance `≥ 35%` · positive edge `≥ +3.0` pts · priced **`-150` to `+350`** (blocks heavy chalk & demoted-backup traps) · `3+ GP`, active · red-zone confirmed (`≥ 1.0` RZ/g or `≥ 0.5` i10/g) · max **3/day** ranked by `edge × chance`, frozen pre-kickoff, flat `1u`. | `2026-11-30` | `scripts/lib/nfl-td-calls.js`, `scripts/build-nfl-td-picks.js` | `data/nfl/td-picks/record.json` (`public`), `/nfl/anytime-touchdowns/`, `/nfl/results/` |
| **Automated Prop & TD X Posts** | Pre-game & morning-after recap tweets + `render-post-card.js` PNG cards + email via `send-x-posts.js`: NFL `td` / `tdres` (hero `TD Calls`, works on 1+ call MNF/TNF slates) & NBA `props` / `propres` (hero `Prop Calls`). | `2026-11-30` | `scripts/build-nfl-social.js`, `scripts/build-nba-social.js`, `scripts/send-x-posts.js` | `data/nfl/social/`, `data/nba/social/`, CI publish & grade workflows |
| **Leo Parlay Page** | Fixed to use proper `<nav id="nav">`, `<footer id="footer">`, `/css/scoreboard.css`, and First Light navy/gold latest parlay card | `2026-11-29` | `scripts/build-leo-parlay.js` | `/parlay/` |

---

## Handoff Log (newest first)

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
