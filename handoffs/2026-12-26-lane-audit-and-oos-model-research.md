# Leo Betting Lanes Audit & Out-of-Sample Model Research (`2026-12-26`)

**Author:** Antigravity  
**Scope:** Research only — **zero** live models, rules, pages, or graded records modified.  
**Proof Bar (`LEO_FOUNDATION.md`, adopted `2026-12-25`):** `200+` graded results in private tracking, positive units (`> 0u`), and the line moving toward Leo more often than against it by start.  
**Rerunnable Scripts:**
- `node scripts/research/audit-all-lanes.js` (`--json` for machine-readable output)
- `node scripts/research/test-oos-candidates.js` (`--json` for machine-readable output)

---

## Executive Summary

1. **No Leo lane currently passes the `200`-bet proof bar.** Every single NBA prop lane in private tracking (`2026-12-01` to `2026-12-25`, `n=1,316`) is negative in units (`-121.32u` combined) and moved **against** Leo from open to close more often than toward Leo (`55%–73%` against on 7 of 8 lanes).
2. **Why NBA props are losing:** It is **not** a filter problem — it is a **two-part accuracy + vig problem**:
   - **Minutes & lineup news:** Losing bets have a **`35.0%`** rate of `>= 6`-minute misses (`5.01` min avg error) vs **`20.6%`** on wins (`3.84` min avg error). Bench players carry a **`+1.5` to `+1.8` min** positive bias, and blowouts (`>= 15` pt margin) carry a **`+2.6` min** positive bias.
   - **Adverse selection on large gaps:** As Leo's gap from the market grows from `<10%` → `10–18%` → `18–28%`, win rate drops monotonically (`51.6%` → `48.5%` → `45.6%`), `6+` min miss rate jumps from **`19.4%` → `34.0%` → `37.1%`**, and Leo's MAE disadvantage vs DraftKings balloons from `+0.073` to `+0.597`. **Big gaps mean Leo is missing lineup/minutes news, not finding free money.**
   - **Price / vig drag:** On `REB UNDER`, Leo actually hit **`55.6%`** (`55-44`), matching its exact break-even rate (`55.6%` at `-125` avg price) and still finished `-0.90u`.
3. **Only 2 of 13 zero-odds model candidates improved accuracy out-of-sample** on top of Claude's held `leo-nbaprop-v4.1` (minutes):
   - **Rank #1 — `C1` Confirmed Starting Lineups (~30m pre-tip):** Cuts 2026-27 OOS MIN MAE by **`-0.195` min**, PTS MAE by **`-0.033 ± 0.022`** (`z = -3.0`), PRA MAE by **`-0.056 ± 0.035`** (`z = -3.1`), and shrinks Leo's Dec 1–25 PTS/PRA gap to DraftKings by **22%–29%**.
   - **Rank #2 — `C12` Faster Minutes Recency (`MIN_HALF_LIFE: 6 → 3.5`, `MIN_PRIOR_GAMES: 4 → 2`):** Cuts 2026-27 OOS MIN MAE by **`-0.068` min** (`-0.074` on 2025-26 dev) and pairs cleanly with `C1` (`MIN MAE 4.254 → 4.051`, Dec live betting `-73.27u → -53.79u`).
   - **Honest bottom line ("No profitable NBA prop edge found yet"):** Even stacking `v4.1 + C1 + C12`, Leo's PTS (`5.205` vs DK `5.087`) and PRA (`6.477` vs DK `6.348`) still trail DraftKings, and simulated Dec 1–25 betting remains negative (`51.49% ± 2.99%`, `-53.79u ± 59.43u`). Keep all 8 NBA prop lanes in the **private Lab** until accuracy actually beats market MAE.
4. **Hard Stops Recommended:** **STOP** betting **NFL QB Passing Yards** (`66.03` MAE vs Market `56.51`, `QB Under 38.8%, -34.76u`, negative CLV both sides), **NBA Spread** (`47.5%`, `-35.18u`, `44.7%` on `2+` pt gaps), and **NBA PTS Over / PRA Over** until confirmed lineups + rate calibration close the `+0.16–0.21` MAE gap to DraftKings.

---

## Step 1: Honest Audit & Verdict for Every Leo Betting Lane

*Notes on math:*
- **Avg Price & Break-Even (BE%):** Exact flat-1u break-even rate `BE = 1 / (1 + meanWinProfit)`, with equivalent American odds shown.
- **95% MOE:** Normal 95% margin of error (`±1.96 * SE`) for both win% and units.
- **CLV:** `% moved toward Leo` vs `% moved against Leo` from earliest/locked capture to latest pre-tip/pre-kickoff snapshot.

### 1A. NBA Player Props — Private Shadow Lab (`2026-12-01` to `2026-12-25`, `n = 1,316`)

| Lane | n (W-L) | Win% ± 95% MOE | Avg Price (BE%) | Units ± 95% MOE | ROI% | CLV (Open→Close) | Verdict |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **NBA REB Under** | `99` (`55-44`) | `55.6% ± 9.8%` | `-125` (`55.6%`) | `-0.90 ± 17.44` | `-0.9%` | `41.4%` toward / `46.5%` against | **Keep testing** *(closest to market; beats DK MAE `1.978` vs `1.984`; vig-bound)* |
| **NBA REB Over** | `73` (`39-34`) | `53.4% ± 11.4%` | `-122` (`54.9%`) | `-2.19 ± 15.35` | `-3.0%` | `15.1%` toward / `72.6%` against | **Improve** *(strong adverse CLV; keep in Lab only)* |
| **NBA AST Over** | `57` (`30-27`) | `52.6% ± 13.0%` | `-123` (`55.2%`) | `-2.85 ± 13.53` | `-5.0%` | `43.9%` toward / `49.1%` against | **Improve** *(matches DK MAE `1.582`, but `-123` vig + public `21-28, -12.96u`)* |
| **NBA PRA Under** | `205` (`106-99`) | `51.7% ± 6.8%` | `-117` (`53.8%`) | `-8.51 ± 26.07` | `-4.2%` | `37.1%` toward / `55.6%` against | **Improve** *(trails DK MAE by `+0.206`; needs confirmed lineups)* |
| **NBA AST Under** | `53` (`24-29`) | `45.3% ± 13.4%` | `-126` (`55.8%`) | `-9.63 ± 13.00` | `-18.2%` | `22.6%` toward / `69.8%` against | **Improve** *(public Dec 16–25 was `14-10`, `58.3%` CLV toward, but `-146` vig killed profit)* |
| **NBA PTS Under** | `168` (`83-85`) | `49.4% ± 7.6%` | `-116` (`53.7%`) | `-13.30 ± 23.76` | `-7.9%` | `25.0%` toward / `66.7%` against | **Improve** *(trails DK PTS MAE by `+0.163`; heavy adverse CLV)* |
| **NBA PRA Over** | `245` (`114-131`) | `46.5% ± 6.3%` | `-116` (`53.7%`) | `-32.71 ± 28.58` | `-13.4%` | `28.2%` toward / `56.3%` against | **Stop (for now)** *(statistically below BE; `+3.03` Over bias; Lab-only)* |
| **NBA PTS Over** | `416` (`196-220`) | `47.1% ± 4.8%` | `-115` (`53.5%`) | `-51.23 ± 37.23` | `-12.3%` | `37.3%` toward / `49.8%` against | **Stop (for now)** *(largest bleeder, `-2.7σ` below BE; Lab-only)* |

*Reference — Public NBA Leans (`data/nba/prop-picks/`, Dec 16–25, locked→close CLV):*
- `REB Under`: `49` (`33-16`), `67.3% ± 13.1%` vs `58.5%` BE (`-141`), `+7.52u ± 11.20u`, CLV **`63.3%` toward / `22.4%` against**.
- `PRA Over`: `24` (`17-7`), `70.8% ± 18.2%` vs `54.4%` BE (`-119`), `+7.17u ± 8.18u`, CLV `41.7%` toward / `25.0%` against.
- `PTS Under`: `14` (`9-5`), `64.3% ± 25.1%` vs `54.2%` BE (`-119`), `+2.49u ± 6.69u`, CLV `35.7%` toward / `21.4%` against.
- `AST Under`: `24` (`14-10`), `58.3% ± 19.7%` vs `59.3%` BE (`-146`), `-0.49u ± 8.13u`, CLV **`58.3%` toward / `12.5%` against**.
- `REB Over`: `29` (`16-13`), `55.2% ± 18.1%` vs `56.5%` BE (`-130`), `-0.70u ± 9.49u`, CLV `37.9%` toward / `34.5%` against.
- `PRA Under`: `26` (`10-16`), `38.5% ± 18.7%` vs `54.1%` BE (`-118`), `-7.66u ± 9.10u`, CLV `53.8%` toward / `30.8%` against.
- `AST Over`: `49` (`21-28`), `42.9% ± 13.9%` vs `56.9%` BE (`-132`), `-12.96u ± 11.82u`, CLV `36.7%` toward / `38.8%` against.
- `PTS Over`: `67` (`29-38`), `43.3% ± 11.9%` vs `53.8%` BE (`-116`), `-13.18u ± 14.88u`, CLV `44.8%` toward / `40.3%` against.

*(Why do Shadow open→close CLV numbers look much worse than Public locked→close CLV? Because Shadow evaluates Leo's projection against the **closing** line: whenever a line moves away from Leo on news Leo didn't ingest, that move simultaneously creates a Shadow "pick" and registers as adverse open→close CLV. Both metrics confirm the exact same root cause: Leo is reacting too slowly to lineup/injury information.)*

### 1B. NBA & NFL Game Markets + NFL Receiving & Passing Yards

| Lane | Window / Dataset | n (W-L-P) | Win% ± 95% MOE | Avg Price (BE%) | Units ± 95% MOE | ROI% | CLV (Toward / Against) | MAE (Leo vs Mkt) | Verdict |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **NBA Moneyline** | Official `Leo Pick` (Nov 2+) | `45` (`24-21`) | `53.3% ± 14.6%` | `-168` (`62.7%`) | `-8.18 ± 10.22` | `-18.2%` | `22.2%` / `44.4%` (`45/45`) | Brier `0.2200` vs `0.2129` | **Improve** *(negative CLV & Brier lag)* |
| **NBA Spread** | All lined games | `375` (`178-197`) | `47.5% ± 5.0%` | `-110` (`52.4%`) | `-35.18 ± 36.23` | `-9.4%` | `19.5%` / `17.6%` (`375/375`) | `11.161` vs `10.910` | **Stop** *(info-only; `44.7%` on `2+` pt gaps)* |
| **NFL Moneyline** | Official (Nov 2+) / All CLV | `18` (`11-7`) / `57` (`39-18-1`) | `61.1% ± 22.5%` / `68.4% ± 12.1%` | `-147` (`59.5%`) / `-210` (`67.8%`) | `+0.53 ± 7.44` / `-0.22 ± 10.51` | `+2.9%` / `-0.4%` | **`46.7%` / `20.0%`** (`15/18`) / **`47.4%` / `31.6%`** (`57/57`) | `9.610` vs `9.156` | **Keep testing** *(strongest positive CLV in repo; needs volume)* |
| **NFL Spread** | Official (Nov 2+) / All CLV | `29` (`16-13`) / `105` (`49-56-4`) | `55.2% ± 18.1%` / `46.7% ± 9.5%` | `-110` (`52.4%`) | `+1.56 ± 10.20` / `-11.41 ± 19.23` | `+5.4%` / `-10.9%` | `18.5%` / `18.5%` (`27/29`) / `11.4%` / `10.5%` (`105/105`) | `9.610` vs `9.156` | **Improve** *(flat CLV; `+0.45` MAE lag)* |
| **NFL WR Rec Yds** | Official WR1/WR2 (Dec 6+) | `27` (`15-12`) | `55.6% ± 18.7%` | `-112` (`52.8%`) | `+1.32 ± 9.74` | `+4.9%` | `25.9%` / `29.6%` (`27/27`) | `27.87` vs `25.82` *(all WR)* | **Keep testing** *(20+ yd gaps `88-60, 59.5%, +18.64u`)* |
| **NFL WR Rec Yds (All)** | `clv-log.csv` Over / Under | `569` O (`293-276`) / `266` U (`141-125`) | `51.5% ± 4.1%` / `53.0% ± 6.0%` | `-112` (`52.8%`) / `-111` (`52.7%`) | `-14.11` / `+1.07` | `-2.5%` / `+0.4%` | O `24.1%`/`18.1%` · U `21.4%`/`24.1%` | `27.60` vs `25.81` (`n=965`) | **Keep testing / Improve** *(only prop lane with positive large-gap lift)* |
| **NFL QB Pass Yds** | `clv-log.csv` Over / Under | `105` O (`54-51`) / `129` U (`50-79`) | `51.4% ± 9.6%` / **`38.8% ± 8.4%`** | `-111` (`52.7%`) / `-113` (`53.0%`) | `-2.64` / **`-34.76`** | `-2.5%` / **`-27.0%`** | O `21.0%`/`27.6%` · U `24.8%`/`31.8%` | **`66.03` vs `56.51`** | **Stop** *(9.5 yds worse than market; negative CLV both sides)* |

### 1C. Closing-Line Coverage Gaps & Exact Proposal to Save Them

| Market | Current Closing-Line Gap | Exact Proposal to Fix (Zero Model Impact) |
| :--- | :--- | :--- |
| **NBA Props** (`prop-lines/*.csv`, `prop-picks/*.json`, `prop-shadow/report.json`) | Median last capture is **`30.4` min** before tip; p90 is **`76.9` min**; **`30.4%`** of Dec games (`48/158`) have **no capture within 60 min of tip**. `prop-picks/*.json` and `prop-shadow/report.json` do not save `close_line`, `close_price`, or `clv_pts` directly. | Add a lightweight **10-min-pre-tip closing-line capture** (or run `capture-nba-prop-lines.js` at `:20` and `:50` during `6pm–10:30pm ET`) and stamp `close_line`, `close_price`, `close_captured_at`, and `clv_pts` onto every `prop-picks/*.json` call and `prop-shadow/report.json` row during `grade-nba-props.js`. |
| **NBA Game ML** (`results-ledger.csv`) | `pick_close_price` is `45/45` for official `Leo Pick` games, but **missing (`0/332`) for all non-pick games**, preventing full-slate ML CLV evaluation in the Lab. | Write `close_home_ml` and `close_away_ml` alongside `close_home_spread` in `scripts/grade-nba-results.js` from the latest pre-tip snapshot in `data/nba/picks-<date>.json` / ESPN summary. |
| **NFL Game & Props** (`clv-log.csv`, `rec-picks/*.json`, `results-review.json`) | **`25.0%`** of `clv-log.csv` rows (`27.1%` of props, `560/2,069`) have `first_at` and `close_at` **`< 5` minutes apart** (single capture → artificial `clv = 0`). `3/18` official ML and `2/29` official Spread calls since Nov 2 had no `clv-log.csv` match. `rec-picks/*.json` stores no `close_line`/`close_price`. | Ensure `update-nfl-props-odds.js` captures once on **Friday/Saturday morning** (open) and again **15 min before each kickoff wave** (12:45pm, 3:50pm, 8:00pm ET), and persist `close_line`/`close_price`/`clv_pts` directly into `rec-picks/<date>.json` and `lean-picks/<date>.json` at grading time. |

---

## Step 2: Miss Decomposition & Gap-Bucket Adverse Selection

### 2A. NBA Props Error Decomposition (`n = 1,571–1,815`, Dec 1–25)

| Stat | n | Leo MAE | DK MAE | Gap | Min MAE | Variance Share: Min vs Rate | Bench Min Bias (`pMin - aMin`) | Blowout (`>=15`) Min Bias | Close (`<15`) Min Bias |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **PTS** | `1,815` | `5.239` | `5.076` | `+0.163` | `4.10` | `17.7%` min / `82.3%` rate | **`+1.75` min** | **`+2.64` min** | `-0.56` min |
| **REB** | `1,757` | `1.978` | `1.984` | `-0.006` | `4.08` | `14.8%` min / `85.2%` rate | **`+1.54` min** | **`+2.60` min** | `-0.65` min |
| **AST** | `1,571` | `1.582` | `1.582` | `-0.001` | `4.04` | `9.9%` min / `90.1%` rate | **`+1.46` min** | **`+2.52` min** | `-0.73` min |
| **PRA** | `1,616` | `6.537` | `6.332` | `+0.206` | `4.05` | `29.0%` min / `71.0%` rate | **`+1.60` min** | **`+2.59` min** | `-0.69` min |

- **Wins vs Losses (`n = 1,316` qualified bets):** Losses had a **`35.0%`** rate of `>= 6`-minute misses (`mean |min err| = 5.01` min) vs **`20.6%`** on wins (`3.84` min). Per-minute shooting/assist variance is mostly irreducible noise (`71%–90%`), whereas **minutes & role surprises are the primary predictable failure mode**.

### 2B. Gap-Bucket Adverse Selection Check (Do Leo's Biggest Gaps Do Worse?)

- **NBA Props (Dec 1–25, `n = 1,316`):** **YES — textbook adverse selection.**
  - Small (`<10%` gap, `n=248`): `51.6% ± 6.2%` win (`-3.6%` ROI), `minMAE = 3.72` (`19.4%` `6+` min miss), `Leo - DK MAE = +0.073`.
  - Medium (`10–18%` gap, `n=557`): `48.5% ± 4.2%` win (`-10.5%` ROI), `minMAE = 4.25` (`25.0%` `6+` min miss), `Leo - DK MAE = +0.383`.
  - Large (`18–28%` gap, `n=309`): **`45.6% ± 5.6%` win (`-16.1%` ROI)**, `minMAE = 4.74` (`34.0%` `6+` min miss), `Leo - DK MAE = +0.597`.
  - Extreme (`28%+` gap, `n=202`): `53.5% ± 6.9%` win (`-2.1%` ROI, small noisy rebound), **worst `minMAE = 5.35` (`37.1%` `6+` min miss)**, `Leo - DK MAE = +0.577`.
- **NBA Spread (`n = 375`):** **YES.** `0–2` pts: `49.3%` (`n=225`); `2–4` pts: `45.0%` (`n=120`); `4+` pts: **`43.3%`** (`n=30`).
- **NFL QB Passing Yards (`n = 234`):** **YES.** `0–20` yds: `46.0%` (`n=74`); `20–35` yds: `45.7%` (`n=94`); `35+` yds: **`40.9%`** (`n=66`, `-15.08u`).
- **NFL WR Receiving Yards (`n = 835`):** **NO (positive monotonic lift!).** `0–10` yds: `49.2%` (`-28.54u`, `n=415`); `10–20` yds: `52.2%` (`-3.14u`, `n=272`); `20+` yds: **`59.5% ± 7.9%` (`+18.64u`, `n=148`)**.

---

## Step 3 & Step 4: Walk-Forward Out-of-Sample Model Tests (All 13 Candidates Reported)

**Strict Protocol (`scripts/research/test-oos-candidates.js`):**
- **Tuning/Dev split:** `2025-26` full season (`n = 14,849` player-games, prior = `2024-25`).
- **Strict Unseen OOS Split 1:** `2026-27` season to date (`n = 4,715` player-games, prior = `2025-26`), frozen parameters.
- **Strict Unseen OOS Split 2:** `2026-12-01` to `2026-12-25` live DraftKings lines using **real per-game pre-tip `injury-snapshots/*.jsonl`** (zero boxscore peeking).
- **Baseline:** Claude's held **`leo-nbaprop-v4.1`** minutes baseline (`teammate return pull-down + 15% first-game-back cut after 3+ missed + role-aware minutes redistribution`), so we build on top of it and never duplicate it.
- **Zero sportsbook lines** used as model inputs anywhere.

### Complete Results Table (Every Idea Tried, Including Failures)

| Candidate (on top of `v4.1`) | 2025-26 DEV (`n=14,849`) ΔMIN / ΔPTS / ΔPRA | 2026-27 OOS (`n=4,715`) ΔMIN / ΔPTS (±95% CI) / ΔPRA (±95% CI) | Dec 1–25 Live DK MAE (PTS / PRA vs DK `5.087 / 6.348`) | Dec Live Sim Bets (n, Win% ± MOE, Units ± MOE) | Verdict |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `v4.0_live_baseline` | `4.445` / `5.145` / `6.487` | `4.236` / `5.132` / `6.377` | `5.229` / `6.509` | `1,281` · `51.4%±2.7%` · `-68.4±64.8u` | Reference |
| `v4.1_claude_minutes_base` | `4.461` / `5.148` / `6.497` | `4.254` / `5.127` / `6.374` | `5.238` / `6.536` | `1,284` · `51.2%±2.7%` · `-73.3±64.8u` | Baseline |
| **`C1_confirmed_lineups`** *(starter/bench split + flip shock)* | **`-0.214` / `-0.057` / `-0.109`** | **`-0.195` / `-0.033±0.022` / `-0.056±0.035`** | **`5.205` / `6.481`** | `1,084` · `50.5%±3.0%` · `-75.0±59.7u` | **PASS (Rank #1)** |
| **`C12_fast_min_hl4`** *(`MIN_HALF_LIFE=3.5, PRIOR=2`)* | **`-0.074` / `-0.014` / `-0.033`** | **`-0.068` / `-0.002±0.009` / `-0.011±0.015`** | `5.226` / `6.514` | `1,185` · `51.1%±2.9%` · `-69.2±62.4u` | **PASS (Rank #2)** |
| **`C14` Stack (`C1 + C12`)** | **`-0.220` / `-0.056` / `-0.111`** | **`-0.203` / `-0.027±0.024` / `-0.049±0.039`** | **`5.205` / `6.477`** | `1,076` · `51.5%±3.0%` · **`-53.8±59.4u`** | **PASS (Best Stack)** |
| `C2_team_240_norm_pretip` *(240-min norm, strict pre-tip)* | `+0.192` / `+0.029` / `+0.096` | `+0.193` / `-0.014±0.024` / `+0.023±0.038` | `5.208` / `6.503` | `1,555` · `52.6%±2.5%` · `-43.7±71.5u` | **FAIL** *(see leakage note below)* |
| `C3_pace_shrunk_opp` *(pace × shrunk opp)* | `0.000` / `+0.001` / `+0.002` | `0.000` / `+0.001±0.005` / `+0.001±0.007` | `5.239` / `6.537` | `1,294` · `50.9%±2.7%` · `-81.3±65.1u` | **FAIL (noise)** |
| `C13_clean_pace_x_def100` *(pace × per-100 def)* | `0.000` / `+0.004` / `+0.007` | `0.000` / `+0.003±0.006` / `+0.003±0.009` | `5.240` / `6.539` | `1,309` · `51.3%±2.7%` · `-71.1±65.5u` | **FAIL (worse)** |
| `C4_rate_shrinkage` *(HL 35–45, prior 220–300)* | `0.000` / `+0.027` / `+0.032` | `0.000` / `+0.023±0.013` / `+0.032±0.015` | `5.257` / `6.553` | `1,342` · `51.9%±2.7%` · `-59.5±66.3u` | **FAIL (over-shrunk)** |
| `C5a_disable_role_usage` *(turn off AST/REB boost)* | `0.000` / `0.000` / `+0.011` | `0.000` / `0.000±0.000` / `+0.026±0.010` | `5.238` / `6.579` | `1,330` · `50.3%±2.7%` · `-94.3±66.2u` | **FAIL** *(proves AST/REB boost helps!)* |
| `C5b_usage_return_cut` *(cut rate on star return)* | `0.000` / `0.000` / `+0.003` | `0.000` / `0.000±0.000` / `+0.002±0.003` | `5.238` / `6.539` | `1,296` · `51.0%±2.7%` · `-77.5±65.2u` | **FAIL (noise)** |
| `C6_blowout_curve` *(earlier cut at `\|margin\|>=6`)* | `+0.008` / `+0.010` / `+0.020` | `+0.045` / `+0.009±0.008` / `+0.022±0.012` | `5.242` / `6.546` | `1,340` · `52.1%±2.7%` · `-54.1±66.2u` | **FAIL (over-trims)** |
| `C7_rest_home_all` *(home/B2B/3-in-4 all stats)* | `+0.003` / `+0.002` / `+0.009` | `+0.004` / `-0.001±0.003` / `+0.007±0.006` | `5.236` / `6.540` | `1,301` · `51.9%±2.7%` · `-56.4±65.3u` | **FAIL (worse)** |
| `C8_skew_quantile` *(additive median shift)* | `0.000` / `-0.002` / `-0.010` | `0.000` / `0.000±0.007` / `-0.010±0.012` | `5.240` / `6.535` | `1,255` · `51.2%±2.8%` · `-71.8±64.1u` | **FAIL (hurts AST `+0.009`)** |
| `C9_min_half_life_10` *(slower min HL=10)* | `+0.114` / `+0.022` / `+0.047` | `+0.087` / `+0.009±0.006` / `+0.021±0.010` | `5.254` / `6.566` | `1,404` · `51.6%±2.6%` · `-65.0±67.9u` | **FAIL (too slow)** |
| `C10_opp_shrunk_by_stat` *(stat-specific opp exp)* | `0.000` / `+0.005` / `+0.005` | `0.000` / `+0.002±0.006` / `0.000±0.007` | `5.237` / `6.532` | `1,298` · `51.0%±2.7%` · `-77.5±65.2u` | **FAIL (noise)** |
| `C11_bench_min_trim` *(`-1.0` min on bench)* | `+0.049` / `+0.010` / `+0.025` | `+0.031` / `-0.006±0.006` / `-0.004±0.010` | `5.238` / `6.550` | `1,275` · `50.8%±2.7%` · `-81.4±64.7u` | **FAIL (hurts MIN)** |
| `N1_nfl_qb_bias_cal` *(time-split `2026-11-09`, `n=171` OOS)* | dev bias `-5.78` yds (`n=190`) | OOS QB MAE `65.14 → 64.73` (still `+7.22` behind Mkt `57.51`) | — | — | **FAIL (no edge found)** |

> **Important methodological note on `C2` (240-min normalization):** An initial prototype of `C2` summed minutes over `played` (post-game boxscore players) and appeared to cut MIN MAE by `-0.212` and turn Dec live betting positive (`+8.37u`). We caught the leakage immediately: once restricted strictly to the **pre-tip expected active roster** (last 4 team games minus pre-tip OUT/Doubtful), `C2` degraded MIN MAE by **`+0.193` min**. Naive 240-min normalization fails without knowing the exact active 8–10 man rotation before tip.

---

## Ranked Candidates for Monday Review (Up to 3 — Nothing Live Without Lynold's Yes)

1. **Rank #1 — Confirmed Starting Lineups (`C1`, NBA Props, builds on Claude's `v4.1`):**
   - **What:** Ingest confirmed starting lineups ~30 minutes before tip (NBA.com / ESPN `starter` flag), track separate rolling starter vs bench minutes per player (`LINEUP_ROLE_K = 3`), and apply a promotion/demotion shock (`±3.5` min scaled by `starter - recentStartRate` when `|flip| >= 0.35`).
   - **OOS Proof (`2026-27`, `n = 4,715`):** MIN MAE `4.254 → 4.059` (`-0.195`), PTS `5.127 → 5.093` (`-0.033 ± 0.022`, `z = -3.0`), PRA `6.374 → 6.318` (`-0.056 ± 0.035`, `z = -3.1`). Cuts Dec live PTS/PRA gap to DraftKings by 22%–29%.
   - **Implementation note:** Requires a 30-min pre-tip lineup refresh step (directly matches `LEO_FOUNDATION.md` item A5).

2. **Rank #2 — Faster Minutes Recency (`C12`, NBA Props, stacks cleanly with `v4.1 + C1`):**
   - **What:** Reduce `MIN_HALF_LIFE` from `6` → `3.5` games and `MIN_PRIOR_GAMES` from `4` → `2` games in `scripts/lib/nba-props-model.js` so coaching rotation shifts and young-player minute ramps register 40% faster.
   - **OOS Proof (`2026-27`, `n = 4,715`):** Standalone MIN MAE `-0.068` (`2025-26` dev `-0.074`, PTS `-0.014 ± 0.006`, PRA `-0.033 ± 0.010`). Stacked with `C1` (`C14`): best overall MIN MAE (`4.051`, `-0.203` vs `v4.1`), best Dec live PRA MAE (`6.477`), and improves Dec live betting by `+19.48u` (`-73.27u → -53.79u`, still negative).

3. **Rank #3 — No 3rd Model Change Passed OOS ("No Edge Found" on Remaining Ideas — Prioritize Pre-Tip Closing-Line Capture Infrastructure Instead):**
   - Every other zero-odds tweak tested across NBA props (`C2`–`C11`, `C13`) and NFL QB passing yards (`N1`) failed to improve unseen OOS MAE or close the gap to market lines.
   - **Honest recommendation for Monday:** Ship Claude's `v4.1` + `C1` (Confirmed Lineups) + `C12` (Fast Minutes HL) into the **private Lab** ONLY, add the **10-min pre-tip closing-line capture** (Section 1C) so every lane has real CLV toward the `200`-bet proof bar, **STOP** NFL QB Passing Yards and NBA Spread as betting lanes, and **do not sell any NBA prop lane** until it beats DraftKings MAE and clears `200` graded results with positive units and positive CLV.
