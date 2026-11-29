# Quantitative Model Audit — `flychico/lydiaslab`

> [!IMPORTANT]
> **Audit Scope & Method:** Read-only forensic audit of all predictive models, data ingestion scripts, feature engineering pipelines, backtests, live grading ledgers, and GitHub Actions workflows in [`flychico/lydiaslab`](.) as of **2026-11-28**. No repository files were edited. Every metric below is verified directly against committed backtest JSONs and live graded CSV/JSON ledgers.

---

## Executive Summary & Repository Inventory

`flychico/lydiaslab` runs **16 distinct predictive models** across three sports (plus one non-predictive cross-sport parlay aggregator, [build-leo-parlay.js](scripts/build-leo-parlay.js)). The architecture upholds a strong core principle — sportsbook lines are never fed as model inputs — yet the audit uncovered **severe silent feature bugs, post-start data leakage, live-vs-backtest parity breaks, and miscalibrated tails** that materially depress out-of-sample accuracy across every sport.

```mermaid
flowchart LR
    subgraph NFL["NFL (7 Models)"]
        N1["1. v1 Ratings & Components"]
        N2["2. Moneyline v2.1 (LogReg)"]
        N3["3. Margin / Spread v2.1 (Ridge)"]
        N4["4. Totals v2 (Team-Pts Ridge)"]
        N5["5. NFL Ensemble (Single + Elo + Eff)"]
        N6["6. Yardage Props v2 (QB/RB/WR)"]
        N7["7. Anytime TD v2 (LogReg)"]
    end
    subgraph NBA["NBA (5 Models)"]
        B1["8. Win Prob & Margin v2 (Ridge+OLS)"]
        B2["9. Totals / Points v1 (Pace×Eff Ridge)"]
        B3["10. NBA Ensemble (Single + Elo + Eff)"]
        B4["11. Player Props (EWMA Min×Rate)"]
        B5["12. Swing / Injury Gate"]
    end
    subgraph MLB["MLB (4 Models + Parlay)"]
        M1["13. Moneyline leo + Lab Rating v3.4 + Shadow v3.2"]
        M2["14. Totals v4 (Additive Median+wOBA)"]
        M3["15. Pitcher Strikeout Props (K-Props)"]
        M4["16. MLB Ensemble 2027 (Elo + Poisson + leo)"]
    end
```

### Master Model Scorecard (Live vs. Out-of-Sample Backtest)

| # | Sport | Model | Live Status | Key OOS Metric | Key Live Metric (vs. Market) | Headline Audit Finding |
|---:|---|---|---|---|---|---|
| 1 | NFL | v1 Power & Component Ratings | Context / fallback | Brier `0.2196` raw (2025) | ML `0.2927` (n=14); Spread MAE `10.10` vs `9.46` | Same-day lookahead in `played()`/`wk`; `forced fumbles` used as takeaways (`+0.42/g` bias) |
| 2 | NFL | Moneyline `v2.1` | **Active (public)** | Brier `0.2223` (2023–25) | Brier `0.2196` vs Mkt `0.2124` (n=136); `-230` cap OOS `-5.47%` ROI | Backup QBs skew z-scores; `70%+` overconfident (`-4.4` to `-6.9 pp`); `injr_all_d` ready to promote |
| 3 | NFL | Margin / Spread `v2.1` | **Active (Tuesday lock)** | MAE `10.12` vs Line `9.75` | ATS `47-55-4` (`46.1%`, `-12.3u`); v2 `4-4` | **Critical:** `CALLS.calls()` runs before `spread-lock.apply()`, blanking all locked spreads; Ridge collinearity (`home=0.002`) |
| 4 | NFL | Totals `v2` | Info only (calls OFF) | MAE `10.30` vs Line `10.12` | MAE `11.41` vs Line `10.58`; **91.3% Over** (`+2.47` pts) post-v2.1 | Live `g.wind=""` -> `0 mph` (`+1.5` to `+2.3` pt Over bias); stale Oct-17 weights on Nov-27 `v2.1` `qb_z` |
| 5 | NFL | Ensemble `v1` (Single+Elo+Eff) | Shadow (`n=0` live) | Brier **`0.2200`**, MAE `10.05` (2021–25) | `0` graded | **Critical:** `["REG","POST"]` drops 100% of playoffs; Elo double-counts `delta` (`K=40`) & reverts inactive QBs up to `1500` |
| 6 | NFL | Yardage Props `v2` (QB/RB/WR) | Info / private leans | Uncalibrated, no lines | Beat-Line: QB `38.3%`, RB `45.8%`, WR `44.8%`; QB `-20.5%` ROI | Unfiltered `wk26` intra-week leakage; `88` dup graded rows; name-keyed dual-team trades (Cousins/Brissett); `opp_adj` & `CALIBRATION` hurt live MAE |
| 7 | NFL | Anytime TD `v2` | **Going public Dec 3** | Brier `0.1508`, ECE `0.0163` | Brier `0.1524` vs **Book `0.1496`** (n=1,431) | **Critical:** Training drops 0-touch players before `depth_n`; when Model > Book +5%, predicts `27.9%` vs **`19.0%` actual**; `top3_day` has no +EV filter |
| 8 | NBA | Win Prob & Margin `v2` | **Active (public)** | Brier `0.2001` vs Mkt `0.1948` | Picks `20-14` (`58.8%`, **`-3.21u`, `-9.44%` ROI**); ATS `44.6%` | **Critical:** Scheduled crons freeze `public-reads` 6–19h before 5pm injury report; `regulars()` includes DNPs; `lost_d` trained on exact post-tip absences |
| 9 | NBA | Totals / Points `v1` | Info only | MAE `15.28` vs DK `14.70` | MAE `14.91` vs DK `14.11`; **`+2.01` pt bias** (`+6.85` late Nov) | Zero injury/B2B/recency/OT normalization; no ESPN boxscore top-up; missing `isNbaTeam()` filter |
| 10 | NBA | Ensemble `v1` (Single+Elo+Eff) | Shadow (`n=0` live) | Brier `0.2128` (`prev`, compromised) | `0` graded | **Critical:** `Object.assign(r, eff.st[id])` **overwrites `rest_d` & `b2b_d` to `0`** on every training/test row (`ensemble-model.json:64-65`)! |
| 11 | NBA | Player Props (`pts/reb/ast/pra`) | Private (`n=1` live night) | Overfit on 2025–27 | Live `pts` MAE `5.76` vs `5.76` (n=53) | **Critical:** Reads frozen `g.leo.missing` (8 OUT players still projected Nov 28); DTD players **self-boost** their own minutes |
| 12 | NBA | Swing / Injury Gate | **Active (holds)** | — | `40.7%` DTD sit rate; real 0/1 status **worsens** MAE (`12.30 -> 12.55`) | Sticky holds triggered on midnight/morning crons forfeit winning picks (`CLE@NY`); no cross-team combinations |
| 13 | MLB | Moneyline `leo` + Lab v3.4 + Shadow v3.2 | Offseason (2026 live) | **Brier `0.2634`, LL `0.7237`** (worse than coin flip, n=12,148) | All `785`: Brier `0.2418` vs Mkt `0.2403`; `70-75%` hits `62.6%` (`-9.9 pp`) | **Critical:** `pBase = blendH` ignores away team & HFA; `ERA_K=0.15` applied to 20–92 score gap (96.7% pure pitcher-score picks); live in-game odds leakage |
| 14 | MLB | Totals `v4` | Info only (calls OFF) | — | MAE `3.628` vs Line `3.013`; Leans `285-285` (`-2.5%` ROI) | **Park factors never applied to `runs`** (missing `"Athletics"`); median runs creates `-0.44` bias; live in-game lines overwrite pregame lines |
| 15 | MLB | Pitcher Strikeout Props (`k-props`) | Offseason (2026 live) | — | Official `290-240` (`+0.92%`), **pre-start only `103-110` (`48.4%`)** | **Critical:** Post-start stat leakage inflates official win rate by **`+10.6 pp`** (`59.0%` post-start vs `48.4%` pre-start); `>=7K` over-projects by `-1.45 K` |
| 16 | MLB | Ensemble `2027` (`Elo + Poisson + leo`) | Dormant until 2027 | `avg2` Brier **`0.2416`**, 3-way `0.2439` (n=12,148) | Dormant | Including broken `leo` at 1/3 weight degrades `Elo+Eff` in 4 of 5 seasons (`-0.0023` Brier, `-1.56 pp` acc); skips postseason grading |

---

## Cross-Sport Top 5 Highest-Leverage Fixes (Ranked by Expected OOS Impact)

> [!CAUTION]
> These five fixes address the highest-impact out-of-sample accuracy losses and data-leakage distortions across the entire repository. Individual model-specific top-5 lists follow inside each model section.

| Rank | Cross-Sport Fix | Expected Out-of-Sample Impact | Exact Files & Lines |
|---:|---|---|---|
| **1** | **Repair MLB `leo` Moneyline (`log5Home` + pitcher scale) & drop broken `leo` from equal-weight 2027 Ensemble** | **Massive (`-0.0218` Brier, `-0.0476` Log Loss, `+3.05 pp` win rate** over 12,148 walk-forward MLB games). Restores opponent strength + HFA (`pBase = blendH` drops `blendA`) and fixes `ERA_K = 0.15` applied to a 20–92 `scoreGap`. | [generate-member-lab.js](scripts/generate-member-lab.js#L1107-L1141), [pitcher-boost-constants.js](scripts/lib/pitcher-boost-constants.js#L46-L47), [mlb-ensemble-core.js](scripts/lib/mlb-ensemble-core.js#L250-L259), [pitcher-matchup-core.js](js/pitcher-matchup-core.js#L214) |
| **2** | **Eliminate Post-Start Leakage & Premature Cron Freezes Across MLB, NBA, and NFL** | Stops **`+10.6 pp`** fake K-prop inflation (`48.4%` pre-start vs `59.0%` post-start), live in-game odds contamination (`-800`/`+425`), premature NBA morning freezes (6–19h before 5pm injury reports), missing Sunday 11:45am ET NFL publish wave, and intra-week `wk26` leakage. | [update-k-props.js](scripts/update-k-props.js#L544-L548), [update-k-props.js](scripts/update-k-props.js#L812-L822), [update-moneyline-odds.js](scripts/update-moneyline-odds.js#L126-L144), [update-totals.js](scripts/update-totals.js#L364-L394), [generate-member-lab.js](scripts/generate-member-lab.js#L1905-L1950), [nba-publish.yml](.github/workflows/nba-publish.yml#L20-L24), [nba-publish.yml](.github/workflows/nba-publish.yml#L80-L95), [nfl-publish-picks.yml](.github/workflows/nfl-publish-picks.yml#L19-L28), [generate-nfl-props.js](scripts/generate-nfl-props.js#L159-L225) |
| **3** | **Fix Silent Feature Destruction in NBA Ensemble (`rest_d`/`b2b_d = 0`), NBA `regulars()` DNP Dilution + Over-Penalized `lost_d`, & NBA Props Self-Boost** | Restores the `-2.0 pt` B2B signal across all NBA ensemble folds; fixes live NBA injury over-penalization (`+2.58` to `+3.82 pts` & `real 0/1` worsening MAE `12.30 -> 12.55`); stops projecting 8 ruled-OUT NBA players and inflating DTD players' own minutes. | [train-nba-ensemble.js](scripts/train-nba-ensemble.js#L105), [train-nba-ensemble.js](scripts/train-nba-ensemble.js#L148), [nba-model.js](scripts/lib/nba-model.js#L201-L217), [train-nba.js](scripts/train-nba.js#L294-L296), [generate-nba-slate.js](scripts/generate-nba-slate.js#L146-L160), [project-nba-props.js](scripts/project-nba-props.js#L77-L92) |
| **4** | **Fix NFL Totals Live Wind & Stale `v2.1` Retrain, NFL Playoff `game_type` Bug, Elo Double-Counting (`K=40`), & Spread-Lock Execution Order** | Eliminates **`+1.5` to `+2.5 pt`** live NFL Over bias (`91.3%` Over on Nov 29–Dec 6); prevents total Elo/SOS freeze in NFL playoffs; fixes Elo double-update & inactive-QB upward drift; restores broken Tuesday locked spread calls (`p.spread_side = null`). | [nfl-totals-model.js](scripts/lib/nfl-totals-model.js#L29-L59), [generate-nfl-model.js](scripts/generate-nfl-model.js#L372-L375), [generate-nfl-model.js](scripts/generate-nfl-model.js#L470-L477), [generate-nfl-model.js](scripts/generate-nfl-model.js#L576-L579), [nfl-ensemble.js](scripts/lib/nfl-ensemble.js#L54-L88), [nfl-margin-v2.js](scripts/lib/nfl-margin-v2.js#L57) |
| **5** | **Halt / Re-Gate Unprofitable Public Launch Rules (Dec 3 NFL TD `top3_day` & Dec 3 NFL `<1.0` Spread Agreement) + Fix TD Participation Lookahead** | Prevents shipping two public pick products on **2026-12-03** that lose against closing markets: TD model trails de-vigged book (`0.1524` vs `0.1496` Brier) and hits `19.0%` vs `27.9%` predicted when >5% above market; `<1.0` spread agreement hits `49.6%` (`-17.76u`) over 5 OOS seasons (`2021–2025`). | [build-nfl-td-picks.js](scripts/build-nfl-td-picks.js#L38), [build-nfl-td-picks.js](scripts/build-nfl-td-picks.js#L132-L144), [backtest-nfl-td.js](scripts/backtest-nfl-td.js#L72-L84), [nfl-calls.js](scripts/lib/nfl-calls.js#L48-L52), [nfl-healthcheck.js](scripts/nfl-healthcheck.js#L239-L247) |

---

# PART I — NFL MODELS

---

## Model 1: NFL v1 Point-Margin & Component Power Ratings

### 1. Architecture & Data Flow
- **Files:** [nfl-ratings.js](scripts/lib/nfl-ratings.js), [generate-nfl-model.js](scripts/generate-nfl-model.js#L93-L215), [backtest-nfl.js](scripts/backtest-nfl.js), [backtest-nfl-ratings.js](scripts/backtest-nfl-ratings.js).
- **Inputs:** nflverse `games.csv` (`home_score`, `away_score`, `season`) for v1 point-margin; `stats_player_week_{2026,2025}.csv` (passing/rushing EPA, CPOE, first downs, explosives, sacks, turnovers, defensive stats) for component ratings.
- **Training / Formulas:** Zero fitted weights (all hardcoded hand weights):
  - **v1 Point-Margin** ([generate-nfl-model.js](scripts/generate-nfl-model.js#L97-L117), [L289-L291](scripts/generate-nfl-model.js#L289-L291)): HFA-adjusted margins (`±2.0`), prior shrunk to `0` (`k=6`), current shrunk to prior (`K_PSEUDO=4`), `v1Margin = rating[H] - rating[A] + (NEUTRAL ? 0 : 2.0)`, `v1Home = normCdf(v1Margin / 13.2)`.
  - **Component Ratings** ([nfl-ratings.js](scripts/lib/nfl-ratings.js#L166-L183)): Team rates shrunk to prior (`K=4`), z-scored (`50 + 15*z`): `qb` (`0.45*epa_db + 0.20*cpoe + 0.15*td - 0.12*int - 0.08*sack`), `off` (`0.40*epa_db + 0.18*rush_epa + 0.16*fd + 0.14*expl - 0.12*to`), `def` (`-0.42*d_epa - 0.16*d_ypp + 0.18*d_sack + 0.14*d_int + 0.06*d_pd + 0.04*d_ff`). `headToHead` ([L221-L236](scripts/lib/nfl-ratings.js#L221-L236)) combines `0.62*(homeAtt - awayAtt) + 0.24*qbEdge + 0.14*toEdge`.
- **Outputs:** Display/context (`teamStats`, `away_ratings`, `home_ratings`, `h2h`) and fallback if `margin-v2-model.json` fails to load.

### 2. Data Leakage Check
- **Vegas Closing-Line Leakage in Backtests:** [backtest-nfl.js](scripts/backtest-nfl.js#L109-L117) and [backtest-nfl-ratings.js](scripts/backtest-nfl-ratings.js#L87-L89) blend raw predictions with closing lines (`w = seen / (seen + 8)`), leaving 33% closing-line weight even in Week 17, whereas live [generate-nfl-model.js](scripts/generate-nfl-model.js#L323) sets `w = 1`.
- **In-Sample Hyperparameter Sweeps:** [backtest-nfl.js](scripts/backtest-nfl.js#L223-L244) (`backtest-sweep-2025.json`) sweeps 360 combinations directly on 2025 (every winner pegs `K_MARKET = 24`, max closing-line weight). [backtest-nfl-ratings.js](scripts/backtest-nfl-ratings.js#L116-L127) chooses `scale = 5` directly on 2025 and skips all 16 Week 1 games ([L68](scripts/backtest-nfl-ratings.js#L68)).
- **Same-Day / Future Lookahead in Live Generator:** `played(SEASON)` ([generate-nfl-model.js](scripts/generate-nfl-model.js#L94)) lacks `g.gameday < target` and `g.result !== ""`, and `buildRatings(wk, wkPrior)` ([L155](scripts/generate-nfl-model.js#L155)) lacks `r.week < slateWk`. Afternoon/retroactive runs contaminate `teamStats`, `v1_exp_margin`, and `RATINGS` with same-day/future finals.

### 3. Calibration & Evaluation
- **`data/nfl/backtest-2025.json` (`n=285`, market-blended `K_MARKET=8`):** ML Brier `0.2131` blended vs **`0.2196` raw** vs `0.2109` market; Spread MAE `9.89` vs `9.67`; Totals MAE `10.54` blended / `10.74` raw vs `10.42`. Severe tail overconfidence: blended ML ROI drops from `+5.8%` at 4% edge to **`-9.8%` at 6%** and **`-26.1%` at 10%+** (unblended 2023–25 returns `-38.7%` at 20% edge per [generate-nfl-model.js](scripts/generate-nfl-model.js#L318-L320)).
- **`data/nfl/backtest-ratings-2025.json` (`n=269`):** Ratings Brier `0.2182` loses to margin `0.2146` and market `0.2123`; 3%-edge ROI **`-8.8%`** (`-13.36u`).
- **Live 2026 (`nfl-results-log.csv`):** v1 ML (`2026-09-20`, `n=14`): `7-7` (`-4.29u`, `-30.7%` ROI), Brier `0.2927`. v1 Spreads (`n=133` pre-Nov 22): `43-51-4` (`45.7%`, `-11.91u`), MAE `10.095` vs market `9.455`, home bias `+2.52` vs market `+1.77`.

### 4. Code & Pipeline Bugs
- **Neutral-Site HFA Corruption:** [generate-nfl-model.js](scripts/generate-nfl-model.js#L102-L103), [backtest-nfl.js](scripts/backtest-nfl.js#L65-L107), and [backtest-nfl-ratings.js](scripts/backtest-nfl-ratings.js#L49-L78) strip/add `HFA=2.0` on neutral-site games.
- **Forced Fumbles Counted as Takeaways:** [nfl-ratings.js](scripts/lib/nfl-ratings.js#L184-L199) sets `takeaways = ints_caught_pg + fum_forced_pg` (only ~50% of forced fumbles are recovered). Verified in `team-stats-today.json`: 32-team mean `takeaways_pg = 1.593` vs `giveaways_pg = 1.178` -> **`+0.416/game` league-wide bias** in `turnover_diff_pg`.
- **Unshrunk Raw Turnovers Mixed With Z-Scores:** [nfl-ratings.js](scripts/lib/nfl-ratings.js#L147-L156), [L226](scripts/lib/nfl-ratings.js#L226) leaves per-game turnovers unshrunk and weights raw `toEdge` (`0.14`) alongside z-scored `off`/`def`/`qb`.
- **Playoff Contamination in `priorRows`:** [nfl-ratings.js](scripts/lib/nfl-ratings.js#L47-L84) does not filter `season_type === "REG"`.

### 5. Ranked Improvements (Model 1)
1. Add `g.gameday < target && String(g.result ?? "").trim() !== ""` to `played()` ([generate-nfl-model.js](scripts/generate-nfl-model.js#L94)) and filter `wk` to `week < slateWk` ([L155](scripts/generate-nfl-model.js#L155)).
2. Guard `g.location === "Neutral"` before applying `±HFA` ([generate-nfl-model.js](scripts/generate-nfl-model.js#L102-L103), [backtest-nfl.js](scripts/backtest-nfl.js#L65-L107)).
3. Replace `def_fumbles_forced` with opponent fumble recoveries in `takeaways`, shrink turnover rates to prior, and z-score `toEdge` ([nfl-ratings.js](scripts/lib/nfl-ratings.js#L83-L234)).
4. Remove closing-line blending (`K_MARKET`) from [backtest-nfl.js](scripts/backtest-nfl.js#L109-L117) and [backtest-nfl-ratings.js](scripts/backtest-nfl-ratings.js#L87-L89) so backtests match live `w = 1`.
5. Filter `priorRows` by `REG` only in [nfl-ratings.js](scripts/lib/nfl-ratings.js#L47-L84).

---

## Model 2: NFL Moneyline `v2.1` (`leo-nflml-v2.1`)

### 1. Architecture & Data Flow
- **Files:** [nfl-moneyline.js](scripts/lib/nfl-moneyline.js), [nfl-starters.js](scripts/lib/nfl-starters.js), [train-nfl-moneyline.js](scripts/train-nfl-moneyline.js), [backtest-nfl-moneyline.js](scripts/backtest-nfl-moneyline.js), [generate-nfl-model.js](scripts/generate-nfl-model.js#L230-L310).
- **Inputs & Features:** Prior-week `stats_player_week_{s, s-1}.csv` + live depth-chart QBs ([nfl-starters.js](scripts/lib/nfl-starters.js#L35-L51)). Three standardized differential features: `qb_diff` (two-stage dropback shrinkage `QB_PRIOR_DB=160`, `QB_CURRENT_DB=100` toward 25th-pct replacement baseline since Nov 27 `v2.1`), `off_diff` (non-QB offense shrunk `K=4`), and `def_diff` (defense shrunk `K=4`).
- **Training & Weights ([moneyline-v2-model.json](data/nfl/moneyline-v2-model.json)):** L2 batch-GD logistic regression (3,000 iters, `lambda=10`, trained `2026-11-28` on 2021–2025 REG, `n=1,355`): `intercept = 0.1864`, `beta = [qb_diff: 0.4190, off_diff: 0.3411, def_diff: 0.2120]`.
- **Call Rule ([nfl-calls.js](scripts/lib/nfl-calls.js#L35-L81)):** `model_prob > 0.60` AND `price > -230`.

### 2. Data Leakage Check
- **Oracle Starter QB Hindsight in Training/Backtest:** [backtest-nfl-moneyline.js](scripts/backtest-nfl-moneyline.js#L146) and [train-nfl-moneyline.js](scripts/train-nfl-moneyline.js#L35) use retrospectively corrected `games.csv` `home_qb_name`/`away_qb_name` vs. live `depth_charts` (97.2% accurate).
- **Temporal Splits Clean:** Standardizer fits strictly inside `fitLogistic(train)` ([nfl-moneyline.js](scripts/lib/nfl-moneyline.js#L408)), `chooseLambda` validates on the last training season, and `r.week < week` is enforced.
- **Stale Evidence File:** [backtest-moneyline-v2.json](data/nfl/backtest-moneyline-v2.json) is still from `2026-09-21` (`v2.0`, `qb_diff=0.3348`), whereas live [moneyline-v2-model.json](data/nfl/moneyline-v2-model.json) was retrained `2026-11-28` as `v2.1` (`qb_diff=0.4190`, +25%).

### 3. Calibration & Evaluation
- **2023–2025 OOS (`v2.0`, `n=815`):** Pooled Brier **`0.2241`** vs market **`0.2103`** (`+0.0138` worse); Acc `65.0%`. `>60%` calls (uncapped): `321-134` (`70.5%`), `-5.19u` (`-1.14%` ROI). With the live `-230` cap (`backtest-ensemble.json` 2021–2025 `single`, `n=1,359`): `184-135` (`57.7%`), **`-17.46u` (`-5.47%` ROI)**.
  - **OOS Calibration Buckets (`v2.0`):** `50–55%`: `52.4%` vs `58.6%` (`+6.2 pp` underconfident); `60–65%`: `62.5%` vs `71.5%` (`+9.0 pp`); **`70–75%`: `72.3%` vs `65.4%` (`-6.9 pp` overconfident)**; **`75–100%`: `80.5%` vs `76.1%` (`-4.4 pp` overconfident)**.
- **2023–2025 OOS `v2.1` ([margin-v2-model.json](data/nfl/margin-v2-model.json#L43-L71), `n=815`):** Brier **`0.2223`**; shadow model adding `injr_all_d` improves **all 3 seasons** to **`0.2212`** (`0.2315 / 0.2057 / 0.2265`).
- **Live 2026 (`nfl-results-log.csv`, `v2`, `n=136`):** Brier **`0.2196`** vs market **`0.2124`** (`beat_market = 42.0%`); `60–65%` hits `56.5%` vs `62.8%` (`-6.3 pp` overconfident) and `70–75%` hits `63.2%` vs `71.5%` (`-8.3 pp`). Live `v2` calls: `31-11-1` (`+2.54u`, `+5.9%` ROI); all-time CLV ([clv.json](data/nfl/clv.json#L118-L128)): `37-18-1` (`-1.86u`, `-3.32%`), `clv_avg = +0.08 pp` (Nov 1+ test: `15-7`, `-0.06u`, `clv_avg = +0.36 pp`, `n=22`).

### 4. Code & Pipeline Bugs
- **Backup QBs Contaminate Z-Score Population ([nfl-moneyline.js](scripts/lib/nfl-moneyline.js#L154-L196)):** `pops` z-scores over *every* QB in `cur ∪ pri` (~70–90 QBs). Under `v2.1`, ~40 low-dropback backups shrink to 25th-pct `repl`, pulling `mean(pops)` down and inflating every starter's rating (`Joe Burrow 87.7`, `Trevor Lawrence 75.8`).
- **Exact String QB Lookup ([nfl-moneyline.js](scripts/lib/nfl-moneyline.js#L58), [L369-L370](scripts/lib/nfl-moneyline.js#L369-L370)):** Zero name normalization (unlike `nfl-ensemble.js:47` `qbKey`); any suffix/punctuation mismatch silently falls back to `__replacement__`.
- **Neutral-Site Parity & Non-Zero `scaler.mean` ([backtest-nfl-moneyline.js](scripts/backtest-nfl-moneyline.js#L230-L246), [generate-nfl-model.js](scripts/generate-nfl-model.js#L298)):** Backtest never zeros `intercept` on neutral sites; live does, yet non-zero `scaler.mean` (`off_diff: +0.0109`) breaks neutral-site symmetry.
- **Playoffs Silently Dropped ([nfl-moneyline.js](scripts/lib/nfl-moneyline.js#L351), [backtest-nfl-moneyline.js](scripts/backtest-nfl-moneyline.js#L123-L124)):** `['REG', 'POST']` never matches nflverse playoff codes `'WC'`, `'DIV'`, `'CON'`, `'SB'`.
- **Unstable Single-Season `chooseLambda` & `cpoe` Denominator ([backtest-nfl-moneyline.js](scripts/backtest-nfl-moneyline.js#L221-L235), [nfl-moneyline.js](scripts/lib/nfl-moneyline.js#L165-L176)):** Single-season CV jumps `0.1 <-> 10` (`lambda/N` is near-zero); `cpoe` shrinks with `attempts` instead of non-null `cpoe_n`.

### 5. Ranked Improvements (Model 2)
1. **Promote `shadow_win_chance` (`injr_all_d`)** into production ([train-nfl-moneyline.js](scripts/train-nfl-moneyline.js#L35-L37), [generate-nfl-model.js](scripts/generate-nfl-model.js#L298)) — already beats `v2.1` OOS Brier in all 3 seasons (`0.2223 -> 0.2212`).
2. **Compute `pops` mean/SD strictly on qualified QBs (`db >= 100`) and normalize QB lookup keys** ([nfl-moneyline.js](scripts/lib/nfl-moneyline.js#L58), [L183-L196](scripts/lib/nfl-moneyline.js#L183-L196), [L369-L370](scripts/lib/nfl-moneyline.js#L369-L370)).
3. **Add explicit `home` indicator + multi-season CV for `lambda` + post-fit temperature/Platt calibration** ([nfl-moneyline.js](scripts/lib/nfl-moneyline.js#L403-L437), [train-nfl-moneyline.js](scripts/train-nfl-moneyline.js)) to fix `70%+` overconfidence (`-4.4` to `-6.9 pp`) and neutral-site asymmetry.
4. **Fix `game_type` filter to `['REG', 'WC', 'DIV', 'CON', 'SB']`** and regenerate [backtest-moneyline-v2.json](data/nfl/backtest-moneyline-v2.json) on `v2.1` ([backtest-nfl-moneyline.js](scripts/backtest-nfl-moneyline.js#L123-L124)).
5. **Fix `cpoe` shrinkage denominator (`cpoe_n`)** and add prior-to-league regression for Week 1 team rates ([nfl-moneyline.js](scripts/lib/nfl-moneyline.js#L165-L176), [L281-L306](scripts/lib/nfl-moneyline.js#L281-L306)).

---

## Model 3: NFL Margin / Spread `v2.1` (`leo-nflmargin-v2.1`)

### 1. Architecture & Data Flow
- **Files:** [nfl-margin-v2.js](scripts/lib/nfl-margin-v2.js), [train-nfl-margin.js](scripts/train-nfl-margin.js), [nfl-spread-lock.js](scripts/lib/nfl-spread-lock.js), [nfl-calls.js](scripts/lib/nfl-calls.js), [generate-nfl-model.js](scripts/generate-nfl-model.js#L277-L308). *(Note: [backtest-nfl-margin.js](scripts/backtest-nfl-margin.js) evaluates the rejected `SEO-15` probit-margin proposal, not `nfl-margin-v2`.)*
- **Features & Saved Weights ([margin-v2-model.json](data/nfl/margin-v2-model.json), trained `2026-11-28` on 2021–2025, `n=1,355`, `lambda=1`):**
  - `intercept = 2.0007`, `sos_d = 0.2009` (ridge SOS chained from 2018), `home = 0.00196`, `qb_diff = 1.8808`, `off_diff = 2.1535`, `def_diff = 1.2156`, `injr_all_d = -0.7007` (home minus away summed snap share of Out/Doubtful non-QB regulars), `resid_sd = 12.928`.
- **Call Rule Transitions ([nfl-calls.js](scripts/lib/nfl-calls.js#L35-L56)):** `|gap| >= 1.5` (Nov 22) -> Tuesday lock (Nov 25) -> **`<1.0` "agreement" rule starting `2026-12-03`**.

### 2. Data Leakage Check
- **In-Sample Policy Selection on `<1.0` Agreement Rule ([nfl-calls.js](scripts/lib/nfl-calls.js#L48-L52)):** Adopted from a 37-game live 2026 bucket (`22-14`, `61.1%`) despite 5-year OOS walk-forward ([backtest-ensemble.json](data/nfl/backtest-ensemble.json)) showing **`197-200-16` (`49.6%`, `-17.76u`, `-4.30%` ROI)**.
- **Injury-Report Timing Parity Break ([train-nfl-margin.js](scripts/train-nfl-margin.js#L49) vs. [nfl-spread-lock.js](scripts/lib/nfl-spread-lock.js#L60)):** Training uses final Friday/game-day `injuries_{s}.csv`. Live Tuesday locks (`spread-locks/2026-week-12.json`) run before Wednesday–Friday injury reports, locking **16 of 16 games** with `injr_all_d = 0`!
- **SOS Cutoff Mismatch:** Training uses `+g.week < wk` ([train-nfl-margin.js](scripts/train-nfl-margin.js#L43)); live uses `g.gameday < target` ([generate-nfl-model.js](scripts/generate-nfl-model.js#L281)), including Thursday/Friday games of the same week.

### 3. Calibration & Evaluation
- **2023–2025 OOS `v2.1` ([margin-v2-model.json](data/nfl/margin-v2-model.json#L43-L71), `n=815`):** MAE **`10.120`** vs closing line **`9.748`** (`+0.372` pts worse); ATS (`>=1.5` + ML match): `128-128` (`50.0%`, `-11.63u`, `-4.54%` ROI).
- **2021–2025 OOS (`backtest-ensemble.json` `single`, `n=1,359`):** MAE `10.119`; `>=1.5` off-line: `213-238-7` (`47.2%`, **`-40.78u`, `-8.90%` ROI**); `<1.0` agreement: `197-200-16` (`49.6%`, **`-17.76u`, `-4.30%` ROI**).
- **Live 2026 (`nfl-results-log.csv`, `n=150`):** Overall `47-55-4` (`46.1%`, `-12.27u`), MAE `9.905` vs market `9.320` (`beat_market = 44.0%`); `v2` (Nov 22+, `n=17`): `4-4` (`-0.36u`), MAE `8.424` vs `8.265`. CLV ([clv.json](data/nfl/clv.json#L129-L139)): `clv_avg = +0.01 pts`, with `84/105` (`80.0%`) at `0.0`.

### 4. Code & Pipeline Bugs
- **CRITICAL — `CALLS.calls(p)` Runs Before `nfl-spread-lock.apply()` ([generate-nfl-model.js](scripts/generate-nfl-model.js#L470-L477) vs. [L576-L579](scripts/generate-nfl-model.js#L576-L579)):** Verified across `picks-2026-11-25.json` through `picks-2026-11-29.json`: every game writes `p.spread_side: null` and `p.calls.spread.short: "call comes Tuesday"`, even when `spread_lock_status === "locked"` (`GB @ LA`, `CHI @ DET`, `NYG @ IND`).
- **CRITICAL — Intercept / `home` Ridge Collinearity ([nfl-totals-model.js](scripts/lib/nfl-totals-model.js#L46), [train-nfl-margin.js](scripts/train-nfl-margin.js#L58-L77)):** Unpenalized `intercept` absorbs all HFA (`2.0007`) while penalized `home` collapses to `0.00196`. Live patches neutral sites via `- (NEUTRAL ? MARGIN.intercept : 0)` ([generate-nfl-model.js](scripts/generate-nfl-model.js#L305)), which training walk-forward evaluation omits! Unstandardized `fitRidge` also penalizes `sos_d` ~50× less than z-scored features.
- **Locked Spread Can Contradict ML Winner ([nfl-spread-lock.js](scripts/lib/nfl-spread-lock.js#L83)):** On `2026_12_NYG_IND`, Tuesday locked `IND +6.5`, Sunday injuries flipped Leo to `NYG` (`exp_margin = -1.1`), yet `-1.1 > -6.5` kept the lock alive.
- **IR/PUP Stars Counted as 100% Healthy ([nfl-margin-v2.js](scripts/lib/nfl-margin-v2.js#L99-L107)):** Players on IR/PUP disappear from `injuries_{season}.csv`, so regulars injured mid-season receive `0` injury impact.
- **Playoff Games Dropped ([nfl-margin-v2.js](scripts/lib/nfl-margin-v2.js#L57)) & Unclamped Blowouts ([L50](scripts/lib/nfl-margin-v2.js#L50)):** `["REG", "POST"]` drops `WC/DIV/CON/SB`; raw `hs - as` lets 40-point blowouts distort `sosRatings`.

### 5. Ranked Improvements (Model 3)
1. **Move `nfl-spread-lock.apply()` before `CALLS.calls(p)`** ([generate-nfl-model.js](scripts/generate-nfl-model.js#L470-L477), [L576-L579](scripts/generate-nfl-model.js#L576-L579)) and invalidate locks when Leo's favored ML side flips ([nfl-spread-lock.js](scripts/lib/nfl-spread-lock.js#L83)).
2. **Switch `margin-v2` to zero-intercept standardized ridge** (`home` as sole HFA parameter) in [train-nfl-margin.js](scripts/train-nfl-margin.js#L58-L77) and [nfl-margin-v2.js](scripts/lib/nfl-margin-v2.js#L110-L112).
3. **Include IR/PUP players in `injuryTotal`** via roster/recent-absence cross-check ([nfl-margin-v2.js](scripts/lib/nfl-margin-v2.js#L99-L107)) and clamp `hs - as` in `sosRatings` ([L50](scripts/lib/nfl-margin-v2.js#L50)).
4. **Fix `MV.finished` playoff filter** to `["REG", "WC", "DIV", "CON", "SB"]` ([nfl-margin-v2.js](scripts/lib/nfl-margin-v2.js#L57)) and align `SOS` cutoff between training and live.
5. **Pause the `2026-12-03` `<1.0` agreement spread rule** ([nfl-calls.js](scripts/lib/nfl-calls.js#L48-L52)) — OOS `-17.76u` (`49.6%`) across 5 seasons — and revisit Tuesday lock timing given zero injury information on Tuesdays.

---

## Model 4: NFL Totals (`leo-nfltot-v2`)

### 1. Architecture & Data Flow
- **Files:** [nfl-totals-model.js](scripts/lib/nfl-totals-model.js), [backtest-nfl-totals.js](scripts/backtest-nfl-totals.js), [generate-nfl-model.js](scripts/generate-nfl-model.js#L364-L394).
- **Inputs & Saved Weights ([totals-model.json](data/nfl/totals-model.json), trained `2026-10-17` on 2022–2025, `n=2,174` team-games, `lambda=50`):** Predicts each team's points via unstandardized ridge on `['off_ppg', 'opp_allowed', 'qb_z', 'off_z', 'opp_def_z', 'home', 'indoor', 'wind']`, then sums `awayPts + homePts`. Fitted `beta = [0.1397, 0.4195, 1.6976, 1.3647, -0.0819, 2.0109, 0.8154, -0.0951]`, `intercept = 8.4214`. Calls currently OFF (`TOTAL_CALLS = false`).

### 2. Data Leakage Check
- **Hindsight Weather & Starter Leakage:** Training uses actual post-game `g.wind` from `games.csv` ([backtest-nfl-totals.js](scripts/backtest-nfl-totals.js#L36-L41)), whereas live upcoming games have blank `g.wind = ""` -> `0 mph`!
- **In-Sample `LAMBDA` Selection:** `LAMBDA = 50` ([backtest-nfl-totals.js](scripts/backtest-nfl-totals.js#L21)) was selected directly on 2023–2025 OOS test folds.

### 3. Calibration & Evaluation
- **2023–2025 OOS ([backtest-totals.json](data/nfl/backtest-totals.json), `n=816`):** MAE **`10.30`** vs closing line **`10.12`**; 2024 bias `-1.85`, 2025 bias `-1.17` (under-projected in backtest!). Sides `>= 1.5`: `236-233-2` (`50.3%`, `-3.9%` ROI).
- **Live 2026 (`nfl-results-log.csv`, `n=150`):** All `23-36` (`39.0%`, `-15.09u`, `40 Overs / 19 Unders`), MAE `11.447` vs market `10.480` (`beat_market = 36.7%`). Under `v2` (`n=88`): MAE **`11.409`** vs `10.580`, `avg(proj - line) = +1.21 pts` (`63.6%` Over).
- **Post-`v2.1` Blowup (`picks-2026-11-29..12-06.json`, `n=23`):** **`avg(proj - line) = +2.47 pts`**, with **21 of 23 games (`91.3%`) projected OVER** (e.g., `NE @ LAC +7.7`, `WAS @ ARI +6.1`, `KC @ LA +5.2`).

### 4. Code & Pipeline Bugs
- **CRITICAL — Blank Live `g.wind` Causes `+1.5` to `+2.3` Pt Live Over Bias ([nfl-totals-model.js](scripts/lib/nfl-totals-model.js#L34), [generate-nfl-model.js](scripts/generate-nfl-model.js#L372)):** Training outdoor wind averages 8–12 mph (`-0.190 pts/mph` per game), while live `num("") = 0` prices every outdoor game as calm indoor wind.
- **CRITICAL — Stale `totals-model.json` on `v2.1` `qb_z` + Missing `__replacement__` Fallback ([totals-model.json](data/nfl/totals-model.json#L3), [nfl-totals-model.js](scripts/lib/nfl-totals-model.js#L29-L33)):** Nov 27 `v2.1` shifted starter `qb_z` upward (which **doubles** in `awayPts + homePts` with `beta = 1.698`), and unseen backups (e.g., `DJ Uiagalelei`) silently receive `qb_z = 0` instead of `__replacement__`.
- **Unstandardized Ridge (`lambda = 50`) Collapses `opp_def_z` to `-0.0819` ([nfl-totals-model.js](scripts/lib/nfl-totals-model.js#L39-L46)):** `off_ppg`/`opp_allowed` receive `0.005%` penalty vs `3–8%` on z-scored features.
- **Neutral-Site `+2.01` Pt Home Bonus Bug ([generate-nfl-model.js](scripts/generate-nfl-model.js#L374), [backtest-nfl-totals.js](scripts/backtest-nfl-totals.js#L40)):** Always sets `home = true` on neutral fields.
- **Missing Pace & Non-QB Injury Inputs:** Omits offensive pace (`plays/game`), `injr_all_d`, and temperature.

### 5. Ranked Improvements (Model 4)
1. **Fix live `wind` parity** — ingest stadium wind forecast or impute venue-month mean wind (or drop `wind` from training) ([nfl-totals-model.js](scripts/lib/nfl-totals-model.js#L34), [generate-nfl-model.js](scripts/generate-nfl-model.js#L372)).
2. **Standardize `fitRidge`, add `__replacement__` fallback, and retrain [totals-model.json](data/nfl/totals-model.json) on `v2.1` `qb_z`** ([nfl-totals-model.js](scripts/lib/nfl-totals-model.js#L29-L59)).
3. **Fix neutral-site `home = !NEUTRAL`** in [generate-nfl-model.js](scripts/generate-nfl-model.js#L374) and [backtest-nfl-totals.js](scripts/backtest-nfl-totals.js#L40).
4. **Add pace (`plays/game`), `injr_all_d`, and opponent-adjusted EPA/play** from `efficiency-games.csv`.
5. **Hoist `TOT.teamScoring()` outside `slate.map()`** ([generate-nfl-model.js](scripts/generate-nfl-model.js#L371)) and align `REG` filter across backtest and live.

---

## Model 5: NFL Ensemble (`leo-nfl-ens-v1` — Single + Elo + Efficiency)

### 1. Architecture & Data Flow
- **Files:** [nfl-ensemble.js](scripts/lib/nfl-ensemble.js), [nfl-pbp-efficiency.js](scripts/lib/nfl-pbp-efficiency.js), [backtest-nfl-ensemble.js](scripts/backtest-nfl-ensemble.js), [nfl-ensemble-grade.js](scripts/lib/nfl-ensemble-grade.js), [generate-nfl-model.js](scripts/generate-nfl-model.js#L485-L516).
- **Components:** Equal 1/3 arithmetic average of `home_prob` and `margin` across: (A) Leo Single (`v2.1`), (B) Team+QB Elo (`FROM=2005`, fitted `a=0.71, scale=32.306`), and (C) Efficiency (`DECAY=0.85` PBP EPA/success/pace + `qb_diff` + `home` + `rest_d`, no-intercept ridge `LAMBDA=1`, `resid_sd=13.134`).

### 2. Data Leakage Check
- **Temporally Clean Walk-Forward:** Elo logs `D` before updating ([nfl-ensemble.js](scripts/lib/nfl-ensemble.js#L79-L87)); Efficiency filters `game_date < cutoff` ([L119](scripts/lib/nfl-ensemble.js#L119)).
- **Subtle Leaks / Mismatches:** (a) Oracle `games.csv` starter QBs in backtest; (b) in-sample `resid_sd` (`13.134`) for Efficiency probabilities ([nfl-ensemble.js](scripts/lib/nfl-ensemble.js#L180-L185)); (c) backtest trains `single` from `2018` while production trains from `2021`; (d) `efficiency-games.csv` includes `222` `POST` rows while Elo drops all playoffs.

### 3. Calibration & Evaluation
- **2021–2025 Pooled OOS ([backtest-ensemble.json](data/nfl/backtest-ensemble.json#L547-L652), `n=1,359` REG games):**
  | Model | Win % | Margin MAE | Brier | Log Loss | ML Calls (`-230` cap) | Spread `<1.0` | Spread `>=1.5` |
  |---|---:|---:|---:|---:|---|---|---|
  | Single (`v2.1`) | 64.28% | 10.119 | 0.2222 | 0.6350 | `184-135` (`-5.47%`) | `197-200-16` (`-4.30%`) | `213-238-7` (`-8.90%`) |
  | Elo (`elo-v1`) | 64.35% | 10.238 | 0.2244 | 0.6394 | — | — | — |
  | Efficiency (`eff-v1`) | **65.46%** | 10.087 | 0.2214 | 0.6330 | — | — | — |
  | **Ensemble (`ens-v1`)** | 64.35% | **10.048** | **0.2200** | **0.6300** | `149-106` (`-5.92%`) | `198-207-11` (`-5.73%`) | `171-190-6` (`-8.64%`) |
- **Live 2026 ([ensemble-record.json](data/nfl/ensemble-record.json)):** `0` graded games so far (deployed Nov 28–29).

### 4. Code & Pipeline Bugs
- **CRITICAL — Elo Double-Updates `delta` (`effective K = 40`) & Uses Unscaled `E` ([nfl-ensemble.js](scripts/lib/nfl-ensemble.js#L77-L87)):** Both `team` and `qb` shift by full `K=20 * MOV * (res - E)` while `D` sums both, inflating `D` ~1.35× and causing overconfident updates inside `eloRun`.
- **CRITICAL — Inactive/Backup QBs Revert UPWARD to `1500` ([nfl-ensemble.js](scripts/lib/nfl-ensemble.js#L71)):** New QBs start at `1450`, but offseason reversion pulls toward `1500`, making a benchwarmer from 2018 drift up to `~1491` (+1.3 pts over a fresh replacement QB).
- **CRITICAL — Elo Drops 100% of Playoff Games (`["REG", "POST"]`, [nfl-ensemble.js](scripts/lib/nfl-ensemble.js#L54)) & Resets Relocated Franchises (`STL/SD/OAK`):** Elo freezes completely during NFL playoffs.
- **Efficiency Collinearity, Near-Zero Regularization (`LAMBDA=1` on `n=2,119`), & Silent Stale-Season Fallback ([nfl-ensemble.js](scripts/lib/nfl-ensemble.js#L43-L177), [generate-nfl-model.js](scripts/generate-nfl-model.js#L490-L493)):** Imports `qb_diff` directly from `nfl-moneyline.js`; if `play_by_play_2026.csv.gz` download fails, silently predicts Week 13 using **2025-only** PBP rows.
- **Grading Asymmetry ([nfl-ensemble-grade.js](scripts/lib/nfl-ensemble-grade.js#L51-L107)):** Ignores `CALLS.held()` and Tuesday locks, creating an apples-to-oranges live comparison vs. Single.

### 5. Ranked Improvements (Model 5)
1. **Fix Elo math** ([nfl-ensemble.js](scripts/lib/nfl-ensemble.js#L54-L88)): include `WC/DIV/CON/SB`, split `delta` (`K_team ≈ 14`, `K_qb ≈ 8`), revert QBs toward `1450`, and map `STL->LA`, `SD->LAC`, `OAK->LV`.
2. **Tune Efficiency `LAMBDA` via walk-forward CV** (likely `50–300`), prune noisy `rest_d`/`pace_d`, and use OOS RMSE instead of in-sample `resid_sd` ([nfl-ensemble.js](scripts/lib/nfl-ensemble.js#L43-L185)).
3. **Fail closed on live PBP download error** instead of silently falling back to 2025 PBP ([generate-nfl-model.js](scripts/generate-nfl-model.js#L490-L493)).
4. **Fit constrained OOS stacking / log-odds weights** instead of hardcoded 1/3 equal weights ([nfl-ensemble.js](scripts/lib/nfl-ensemble.js#L189-L193)).
5. **Align live grading rules** (`CALLS.held()`, Tuesday locks) in [nfl-ensemble-grade.js](scripts/lib/nfl-ensemble-grade.js#L51-L107) and separate training script from backtest ([backtest-nfl-ensemble.js](scripts/backtest-nfl-ensemble.js#L203-L214)).

---

## Model 6: NFL Yardage Props (`QB_PASS_YARDS`, `RB_RUSH_YARDS`, `WR_REC_YARDS`, `leo-nflprop-v2`)

### 1. Architecture & Data Flow
- **Files:** [nfl-props-model.js](scripts/lib/nfl-props-model.js), [generate-nfl-props.js](scripts/generate-nfl-props.js), [update-nfl-props-odds.js](scripts/update-nfl-props-odds.js), [merge-nfl-prop-lines.js](scripts/merge-nfl-prop-lines.js), [grade-nfl-props.js](scripts/grade-nfl-props.js), [backtest-nfl-props.js](scripts/backtest-nfl-props.js).
- **Formula:** `max(0, round(rate * volume * opp_adj + CALIBRATION[market]))` where `opp_adj = clamp(shrink(0.6*last3 + 0.4*season, 4) / lg, 0.85, 1.15)` and `CALIBRATION = { QB: -7.2, RB: +1.4, WR: +3.6 }`. QB blends prior starts (`att >= 15`, `k=2`); RB transfers 50% of newly Out backfield-mate carry share and shrinks YPC with `80` prior carries; WR blends per-game YPT (`last3/season/prior`) and shrinks target share (`k=3`).

### 2. Data Leakage Check
- **Unfiltered `wk26` Intra-Week & Post-Kickoff Leakage ([generate-nfl-props.js](scripts/generate-nfl-props.js#L159-L225)):** `wk26` is never filtered to `n(r.week) < slateWeek`. Thursday's completed games contaminate Sunday/Monday `leaguePass`/`leagueRush`, and Sunday afternoon waves write **3,988 post-kickoff rows** (`48.9%` of `prop-prediction-history.csv`) and **11,919 post-kickoff odds rows** (`43.4%` of `odds-history-props.csv`).
- **In-Sample Live Peeking on `CALIBRATION.WR_REC_YARDS` ([nfl-props-model.js](scripts/lib/nfl-props-model.js#L38-L42)):** Changed `-1.2 -> +3.6` on `2026-10-03` from the first 78 live WR rows; OOS after Oct 3 (`n=647`), WR bias overshot to **`+2.44 yds`** and MAE worsened (`26.90` vs `26.39` raw).
- **Left-Tail Truncation in Backtest ([backtest-nfl-props.js](scripts/backtest-nfl-props.js#L149)):** `if (m.vol(g) <= 0) continue;` drops every active starter who recorded 0 attempts/carries/targets (`1/14/16` live occurrences), biasing backtest MAE low and `CALIBRATION` high. Also `backtest-props-2025.json` is stale (pre-RB-v2) and never applies `CALIBRATION` ([L171](scripts/backtest-nfl-props.js#L171)).

### 3. Calibration & Evaluation (Live 2026 Deduplicated `nfl-props-graded.csv`, Weeks 2–12)

| Market (`v2`) | Dedup `n` | Model MAE | Bias | With-Line `n` | Model MAE | **Line MAE** | **Beat Line %** | Leans W-L | Best-Price ROI |
|---|---:|---:|---:|---:|---:|---:|---:|---|---:|
| `QB_PASS_YARDS` | 253 | 61.39 | `-5.36` (`-10.5` on `att>=15`) | 248 | 60.05 | **54.64** | **38.3%** | `64-88` (`42.1%`) | **`-20.51%`** |
| `RB_RUSH_YARDS` | 419 | 25.06 | `+1.22` (`RB1 +4.44`) | 391 | 25.41 | **22.19** | **45.8%** | `167-167` (`50.0%`) | **`-5.10%`** |
| `WR_REC_YARDS` | 744 | 26.73 | `+1.02` (`WR3 +2.52`) | 677 | 27.78 | **25.90** | **44.8%** | `309-273` (`53.1%`) | **`+0.55%`** |

- **Ablation Proof on Live 2026:** Both `opp_adjustment` and `CALIBRATION` **worsen** live QB MAE (`61.53` shipped vs `60.40` raw `rate*vol`) and WR MAE (`26.77` shipped vs `26.39` raw). For RB, the largest edge bucket (`35%+` off line) is the **worst** (`52-66`, `44.1%`). WR's `53.1%` win rate despite losing Line MAE by `1.88 yds` is a mean-vs-median right-skew effect (`+0.55%` ROI, noise within `±4.1%` SE).

### 4. Code & Pipeline Bugs
- **88 Duplicate Graded Rows ([merge-nfl-prop-lines.js](scripts/merge-nfl-prop-lines.js#L49), [L231](scripts/merge-nfl-prop-lines.js#L231), [grade-nfl-props.js](scripts/grade-nfl-props.js#L156)):** Reads `props-today.json` without verifying date match, cloning games into 4 phantom off-days (`2026_02_NYG_LA` graded 3×); `alreadyGraded` keys on `date` instead of `game_id`.
- **Name-Keyed Collisions & Dual-Team Trade Bugs ([generate-nfl-props.js](scripts/generate-nfl-props.js#L138-L151)):** Keys `logs` by `player_display_name` (not `gsis_id`) and reads `e.team` from last game log instead of `roster_2026.csv`. Confirmed live Week 10: **Kirk Cousins** projected as MIN QB (`QB_PASS_YARDS`) AND LV QB1 (`ANYTIME_TD`); **Jacoby Brissett** projected for both ARI and BAL.
- **Unsorted `.slice(-3)` ([generate-nfl-props.js](scripts/generate-nfl-props.js#L90-L321)), Unweighted WR YPT & Zero Rookie Shrinkage ([nfl-props-model.js](scripts/lib/nfl-props-model.js#L102-L148)), Cameo QB Games in `cur` ([L65-L74](scripts/lib/nfl-props-model.js#L65-L74)), IR Pollution in `rbRoom` ([generate-nfl-props.js](scripts/generate-nfl-props.js#L295-L309)), & 116 Ghost Frozen Projections ([grade-nfl-props.js](scripts/grade-nfl-props.js#L114-L134)).**
- **Broken Attribution Math ([grade-nfl-props.js](scripts/grade-nfl-props.js#L250-L262)) & Diluted `OPP-ADJ` Healthcheck ([nfl-healthcheck.js](scripts/nfl-healthcheck.js#L124-L140)):** Attribution omits `opp_adjustment` + `CALIBRATION` (mean residual `16.74 yds` on QB); `OPP-ADJ` mixes in `ANYTIME_TD` (`opp_adj = 1`, 62.5% of rows), hiding 28.2% RB rail-pegging.

### 5. Ranked Improvements (Model 6)
1. **Filter `wk26` to `week < slateWeek`, key by `gsis_id`, source `team` from `roster_2026.csv`, filter `rbRoom` by `active`, and sort by `week` before `.slice(-3)`** ([generate-nfl-props.js](scripts/generate-nfl-props.js#L138-L321)).
2. **Add game-script context (spread / projected team total from `generate-nfl-model.js`)** and **remove/shrink harmful `opp_adjustment` & overfit `CALIBRATION`** ([nfl-props-model.js](scripts/lib/nfl-props-model.js#L26-L44), [generate-nfl-props.js](scripts/generate-nfl-props.js#L100-L107)).
3. **Fix WR rate to volume-weighted shrunk `sum(recy)/sum(tgt)`, add rookie share shrinkage, and filter QB `cur` for cameo/injury exits** ([nfl-props-model.js](scripts/lib/nfl-props-model.js#L65-L148), [generate-nfl-props.js](scripts/generate-nfl-props.js#L321)).
4. **Add Sunday `45 16 * * 0` (11:45am EST) publish cron & skip started games in prop odds/generation** ([nfl-publish-picks.yml](.github/workflows/nfl-publish-picks.yml#L19-L28), [update-nfl-props-odds.js](scripts/update-nfl-props-odds.js#L89-L96)).
5. **Fix `merge-nfl-prop-lines.js:49` date check, deduplicate 88 phantom rows, key `alreadyGraded` by `game_id|market|player`, and fix error attribution & `OPP-ADJ` healthcheck** ([merge-nfl-prop-lines.js](scripts/merge-nfl-prop-lines.js#L49), [grade-nfl-props.js](scripts/grade-nfl-props.js#L156-L262), [nfl-healthcheck.js](scripts/nfl-healthcheck.js#L124-L140)).

---

## Model 7: NFL Anytime TD Scorer (`ANYTIME_TD`, `leo-nfltd-v2`)

### 1. Architecture & Data Flow
- **Files:** [nfl-td-model.js](scripts/lib/nfl-td-model.js), [backtest-nfl-td.js](scripts/backtest-nfl-td.js), [build-nfl-td-picks.js](scripts/build-nfl-td-picks.js), [generate-nfl-props.js](scripts/generate-nfl-props.js#L333-L345).
- **Model ([td-model.json](data/nfl/td-model.json), trained `2026-10-17`, 2022–2025 Wks 2+, `n=18,333`):** L2 logistic regression (`lambda=1`, ceiling `0.72`) on 12 features: position dummies (`is_wr`, `is_te`, `is_qb`), shrunk position-interacted usage (`use_rb/wr/te/qb`), shrunk `td_rate`, `team_ppg`, `opp_allowed`, `home`, and `depth_n` (`-0.3545`, 2nd largest weight).
- **Public Launch:** [build-nfl-td-picks.js](scripts/build-nfl-td-picks.js#L38) sets `PUBLIC_FROM = "2026-12-03"` for `top3_day` (top 3 probabilities of the day, **no +EV/price filter**).

### 2. Data Leakage Check
- **CRITICAL — Post-Game Participation & Depth-Rank Lookahead in Training/Backtest ([backtest-nfl-td.js](scripts/backtest-nfl-td.js#L72-L84)):** Filters `if (!before.length || !now || now.team !== team) continue;` **before** running `TD.candidates(players)`. Because `now` only exists for players with a post-game box-score row, late scratches and 0-touch active players are removed before computing `depth_n` (promoting RB2->RB1 using future info!) and excluded from training labels (inflating low-usage base rates).

### 3. Calibration & Evaluation
- **2023–2025 OOS ([backtest-td.json](data/nfl/backtest-td.json), `n=13,770`):** Brier `0.1508`, ECE `0.0163`; top tail `[0.5–1.0]` (`n=422`) is **+3.6 pp overconfident** (`57.6%` predicted vs `54.0%` actual).
- **Live 2026 `v2` (`nfl-props-graded.csv`, deduplicated `n=1,463`, `1,431` matched to `odds-history-props.csv`):**
  - Overall: Brier **`0.1524`** vs **BookRaw `0.1498`** vs **Proportional-Devig Book `0.1496`**; LogLoss **`0.4755`** vs **Book `0.4656`**.
  - **Decisive Market-Disagreement Test:** When **Model > BookRaw + 5%** (`n=163`), Leo predicts **`27.9%`**, Book implies `20.2%` (`~18.9%` de-vigged), and **ACTUAL = `19.0%`** (**+8.9 pp overconfident — anti-edge!**). When BookRaw > Model + 5% (`n=338`), Model predicts `24.6%`, Book `34.4%` (`~32.1%` de-vigged), Actual `29.6%`.
  - **Why `top3_day` Looks Good on Paper (`+18.23u` simulated across 20 dates):** `63.3%` hit rate vs `52.8%` expected is small-sample variance (`z ≈ +1.62`), 6 single-game underdogs (`+170` to `+425`) supply `+15.25u`, prices use line-shopped `bestYes`, and `top3_day` actively bets negative-EV favorites (`41.9%` vs `-130`, `53.0%` vs `-140`).

### 4. Code & Pipeline Bugs
- **100% Dead De-Vig Path & Dropped `yes_price` ([update-nfl-props-odds.js](scripts/update-nfl-props-odds.js#L153-L214), [merge-nfl-prop-lines.js](scripts/merge-nfl-prop-lines.js#L164-L175)):** `0 / 15,089` `ANYTIME_TD` rows have a `No` side (`vig_removed = false`), so `0 / 2,076` graded rows have `line`, `beat_line`, or `lean`. `yes_price` is omitted from `HIST_COLS`, so `closingLines()` drops it and `build-nfl-td-picks.js:64` inverts a 4-decimal probability (emitting `-100` instead of `+100` at `p = 0.50`) while falsely documenting `bestYes` as book average.
- **QB1 Selected by Rushing Carries Instead of Depth Chart ([generate-nfl-props.js](scripts/generate-nfl-props.js#L333-L336), [nfl-td-model.js](scripts/lib/nfl-td-model.js#L46-L133)):** Backup rushing QBs displace named starters; pocket QBs with `0` carries are excluded.
- **Ghost Injury Picks, Unscoped Join, & Catch-Up Gap ([build-nfl-td-picks.js](scripts/build-nfl-td-picks.js#L77-L143), [nfl-grade-results.yml](.github/workflows/nfl-grade-results.yml#L115)):** `priceAt()` joins on `date+player` without `game`; reads `prop-prediction-history.csv` without excluding players later ruled Out; only grades yesterday/today (misses `nfl-catchup.js` dates); invisible to `PROP-GATE` in [nfl-healthcheck.js](scripts/nfl-healthcheck.js#L240-L247).
- **Missing Red-Zone / Goal-Line & Game-Script Features ([nfl-td-model.js](scripts/lib/nfl-td-model.js#L37-L38)):** No inside-10 / red-zone carries or targets, no opponent positional TDs allowed, no spread/implied team total.

### 5. Ranked Improvements (Model 7)
1. **Delay `PUBLIC_FROM = "2026-12-03"` & add a positive-EV gate** (verified against market-disagreement calibration) in [build-nfl-td-picks.js](scripts/build-nfl-td-picks.js#L38) and [nfl-healthcheck.js](scripts/nfl-healthcheck.js#L239-L247).
2. **Eliminate post-game `now` lookahead in [backtest-nfl-td.js](scripts/backtest-nfl-td.js#L72-L84)** (build `TD.candidates()` from pre-game roster + injury report) and retrain [td-model.json](data/nfl/td-model.json).
3. **Add red-zone / inside-10 usage, opponent positional TDs allowed, and game-script features** to [nfl-td-model.js](scripts/lib/nfl-td-model.js#L37-L122), and select `QB1` via `namedQb` ([generate-nfl-props.js](scripts/generate-nfl-props.js#L333-L336)).
4. **Persist `yes_price` & median book price in `odds-history-props.csv`** ([update-nfl-props-odds.js](scripts/update-nfl-props-odds.js#L153-L214), [odds-history.js](scripts/lib/odds-history.js#L154-L169)) and add proportional-vig benchmarking to `grade-nfl-props.js`.
5. **Scope `priceAt()` to `game`, filter ruled-Out players from `top3_day`/`leo50`, and run catch-up grading** ([build-nfl-td-picks.js](scripts/build-nfl-td-picks.js#L77-L143), [nfl-grade-results.yml](.github/workflows/nfl-grade-results.yml#L115)).

---

# PART II — NBA MODELS

---

## Model 8: NBA Win Probability & Margin Model (`leo-nba-v2`)

### 1. Architecture & Data Flow
- **Files:** [nba-model.js](scripts/lib/nba-model.js), [train-nba.js](scripts/train-nba.js), [generate-nba-slate.js](scripts/generate-nba-slate.js), [nba-picks.js](scripts/lib/nba-picks.js), [nba-pick-lock.js](scripts/lib/nba-pick-lock.js), [nba-pick-gate.js](scripts/lib/nba-pick-gate.js), [nba-public-read.js](scripts/lib/nba-public-read.js), [grade-nba-results.js](scripts/grade-nba-results.js).
- **Inputs:** sportsdataverse `team_box`/`player_box` CSVs + ESPN scoreboard (odds & 1–4d finals) + ESPN `/injuries`.
- **Features & Fit ([model.json](data/nba/model.json), trained on 2024–2026):**
  - 3-point luck-adjusted margin (`THREE_LUCK=0.5`) -> Ridge team ratings (`PRIOR_REGRESS=0.6`, `PRIOR_GAMES=8`, `HCA_PRIOR=2.5`).
  - `b2b_d`, `rest_d` (`cap=4`), and `lost_d` (sum of missing regulars' `max(0, mpg*(gmsc/min - 0.20)) * STATUS_WEIGHT`).
  - OLS: `margin = 1.7407 + 1.0679*rating_diff - 1.9952*b2b_d + 0.1341*rest_d - 0.2254*lost_d`; `p_home = normCdf(margin / 13.874)` (walk-forward `oosSd`).
- **Picks:** Favored side `p >= 0.60`, DraftKings ML `> -230`, non-Monday, gated by `nba-pick-gate.js` + `nba-swing.js` holds, frozen in `public-reads/<date>.json`.

### 2. Data Leakage Check
- **Training-Input Post-Game Lookahead on `lost_d` ([train-nba.js](scripts/train-nba.js#L71-L72), [L294-L296](scripts/train-nba.js#L294-L296)):** Production `coef.lost_d = -0.2254` is trained on **exact post-tip box-score absences**, whereas pre-game proxy `lost_prev_d` gives `-0.1650` (~27% errors-in-variables attenuation), causing live over-penalization (`+2.58` to `+3.82` pts on `|lost_d| < 15`).
- **Hyperparameter / Pick-Rule Selection on Test Window ([nba-model.js](scripts/lib/nba-model.js#L13-L18), [train-nba.js](scripts/train-nba.js#L211-L288)):** `THREE_LUCK`, `PRIOR_REGRESS`, `PRIOR_GAMES`, and pick-rule grids were tuned directly on the same 1,055-game 2025–27 test window (`backtest.json`).
- **Global `LG3` Fallback Leakage ([nba-model.js](scripts/lib/nba-model.js#L110-L114), [L172](scripts/lib/nba-model.js#L172)):** `LG3` mutates to full-season 3P%, leaking into `boxLuck()` and missing-3P fallbacks. (Sportsbook lines never enter training/inference — clean.)

### 3. Calibration & Evaluation
- **Walk-Forward Backtest ([backtest.json](data/nba/backtest.json), `n=1,055`):** `live_oos` MAE `11.29` / Brier `0.2001` vs Market MAE `11.04` / Brier `0.1948`. Spread `normCdf(|gap|/sd)` is severely overconfident (`4+` gap stated `66.4%` vs actual `55.5%`). Pick rule (`60%+, >-230`): `128-81`, `+6.38u ± 12.9` (`+3.1%` ROI; 2025–26 `+11.56u`, 2026–27 `-5.19u`).
- **Live Ledger (`data/nba/results-ledger.csv`, `2026-10-31` to `2026-11-28`, `n=205`, `204` with market):**
  - **Overall:** Winner `67.80%` vs Mkt `70.10%`; Brier **`0.2117`** vs Mkt **`0.2010`**; LogLoss `0.6123` vs `0.5867`; MAE `11.041` vs `10.618`. (`v2` subset `n=76`: Brier `0.2245` vs Mkt `0.2256`, MAE `9.443` vs `9.539`.)
  - **Live Favored-Side Calibration (`n=205`):** Pick zone **`60–65%`** (`n=24`) hits **`54.2%` vs `62.2%` stated (`-8.1 pp` overconfident)**; `70–80%` (`n=56`) hits **`69.6%` vs `74.7%` (`-5.1 pp`)**.
  - **Live Leo Picks (`>= 2026-11-02`, `n=34`):** `20-14` (`58.8%` vs `66.6%` stated, **`+7.8 pp` overconfident**), **`-3.21u` (`-9.44%` ROI)**, CLV `+0.01%`. Under `v2`: `5-6` (`-3.56u`). On `edge >= 6%`: `8-8` (`-3.11u`). On prices `> -150`: **`1-4` (`20.0%`, `-3.09u`)**.
  - **Live Spreads (`n=204`):** All `91-113` (`44.6%`, `-14.8%` ROI); `4+` edge `7-13` (`35.0%`, `-33.2%` ROI); early-read CLV (`n=24`) **`-0.50 pts`**, covers `9-15` (`37.5%`).

### 4. Code & Pipeline Bugs
- **CRITICAL — Scheduled Crons Freeze `public-reads` Before 5pm ET Injury Report ([nba-publish.yml](.github/workflows/nba-publish.yml#L20-L24), [L80-L95](.github/workflows/nba-publish.yml#L80-L95)):** `PREVIEW_BEFORE` only populates on `workflow_dispatch`, so 9am/1pm EST crons run with `early=false` and permanently lock stale cards (`2026-11-24` at `05:25Z`, `2026-11-25` at `05:00Z`, `2026-11-28` at `17:48Z`, missing 4.6 pts of injury news on `OKC@MIL`).
- **CRITICAL — DNP Dilution & Traded-Player Double-Counting in `regulars()` ([nba-model.js](scripts/lib/nba-model.js#L201-L217)):** Slices `rows.slice(-10)` *including* DNP rows (`1,149` DNP rows in `player-log.json`) and divides `mpg = mins / g.length`, halving then zeroing injured regulars' value! Traded players qualify on both teams.
- **CRITICAL — Unsorted ESPN Finals Corrupt `lastDate`/`b2b_d` ([generate-nba-slate.js](scripts/generate-nba-slate.js#L146-L156), [L312](scripts/generate-nba-slate.js#L312)):** Loops `k = 1..4` (pushing `DATE-1` before `DATE-2`) without re-sorting; on 2+ day CSV lag, `DATE-2` overwrites `DATE-1` in `lastDate`, silently dropping `-2.0 pt` B2B flags.
- **Dead Prior-Season Value Fallback & Lagging Live `players` ([generate-nba-slate.js](scripts/generate-nba-slate.js#L143), [L160](scripts/generate-nba-slate.js#L160)):** `model.json` omits `prior_player_values` and live `players` is never topped up with `boxscores/` -> Paolo Banchero (`gp=2`) and Kevin Porter Jr. (`gp=0`) counted as `0.0` missing value on `2026-11-28`.
- **Gate Bypass on Locked Picks ([nba-pick-lock.js](scripts/lib/nba-pick-lock.js#L42-L44)), Missing `"suspension"` in Gate ([nba-pick-gate.js](scripts/lib/nba-pick-gate.js#L17-L26)), & Unadjusted `team-stats.json` ([build-nba-team-stats.js](scripts/build-nba-team-stats.js#L31-L35)):** When a locked pick drifts past `-230`, `pk.ok` is `false` so line 42 skips `GATE`, then line 44 restores `ok: true`; `team-stats.json` skips `M.loadSeason()` luck adjustment (11/20 teams disagree with the card on Nov 29).

### 5. Ranked Improvements (Model 8)
1. **Enforce `preview_unless_tip_before` on scheduled crons** in [nba-publish.yml](.github/workflows/nba-publish.yml#L20-L24), [L80-L95](.github/workflows/nba-publish.yml#L80-L95) so cards never freeze before the 5pm ET injury report.
2. **Fix `regulars()`** ([nba-model.js](scripts/lib/nba-model.js#L201-L217)): filter `p.played === 1` before slicing `LAST_N`, assign each player only to his latest team, top up live `players` with `boxscores/`, and re-enable `prior_player_values` fallback ([generate-nba-slate.js](scripts/generate-nba-slate.js#L143-L160)).
3. **Train `coef.lost_d` on realistic pre-game inputs (`lost_prev_d` / snapshots) + concave injury cap** ([train-nba.js](scripts/train-nba.js#L294-L296)) to fix live injury over-penalization.
4. **Sort `games` chronologically after ESPN final top-up** ([generate-nba-slate.js](scripts/generate-nba-slate.js#L146-L156)).
5. **Fix `LOCK.apply()` gate ordering, `"suspension"` check, and `build-nba-team-stats.js` luck ratings** ([nba-pick-lock.js](scripts/lib/nba-pick-lock.js#L41-L44), [nba-pick-gate.js](scripts/lib/nba-pick-gate.js#L17-L26), [build-nba-team-stats.js](scripts/build-nba-team-stats.js#L31-L35)).

---

## Model 9: NBA Totals / Points Model (`leo-nba-points-v1`)

### 1. Architecture & Data Flow
- **Files:** [nba-points.js](scripts/lib/nba-points.js), [train-nba-points.js](scripts/train-nba-points.js), [generate-nba-slate.js](scripts/generate-nba-slate.js#L161-L169), [L257](scripts/generate-nba-slate.js#L257).
- **Formula:** Two ridge fits (`PRIOR_GAMES=8`, `REGRESS=0.6`, anchors `LG_EFF=112`, `LG_PACE=99`) for team `off`/`def` per 100 possessions and `pace` (`poss = FGA - OREB + TOV + 0.44*FTA`). `total = (lg_pace + pace_h + pace_a) * (effH + effA) / 100`. Display-only (no O/U picks).

### 2. Data Leakage Check
- **Walk-Forward Clean:** [train-nba-points.js](scripts/train-nba-points.js#L36-L49) strictly fits on `g.date < d`; DraftKings totals never enter features. (Minor: unused `resid_sd: 19.2` in [points-model.json](data/nba/points-model.json#L7) includes early 2026–27.)

### 3. Calibration & Evaluation
- **Backtest ([backtest-points.json](data/nba/backtest-points.json), `n=1,060`):** MAE `15.28` vs DK `14.70` (`+0.58` worse); **systematic `+1.39` pt upward bias**; `3+` O/U `50.5%`, `6+` `52.4%`, `10+` `47.5%`.
- **Live (`2026-10-31` to `2026-11-28`, `n=204`):** MAE **`14.91`** vs DK **`14.11`** (`+0.80` worse); **bias `+2.01` pts**, escalating to **`+6.85` pts** in Nov 20–28 (`n=60`, Leo `226.83` vs Actual `219.98`, DK `224.38`)! O/U vs DK: `>= 3` pts `39-51` (`43.3%`, `-17.3%` ROI); `>= 6` pts `7-13` (`35.0%`).

### 4. Code & Pipeline Bugs
- **Zero Injury, B2B, Recency-Decay, or OT-Normalization Features ([nba-points.js](scripts/lib/nba-points.js#L46-L68)):** Equal-weighted season averages stay pinned at early-season scoring rates while injuries/fatigue drop scoring and OT games inflate raw team possessions/points.
- **No ESPN Boxscore Top-Up ([generate-nba-slate.js](scripts/generate-nba-slate.js#L166-L167)):** Totals lag 1–2 days behind `games`.
- **Missing `M.isNbaTeam()` Filter ([nba-points.js](scripts/lib/nba-points.js#L27)) & Hardcoded `LG_PACE=99` Opening-Night Anchor ([L19](scripts/lib/nba-points.js#L19), [L59](scripts/lib/nba-points.js#L59)):** 2026–27 actual pace is `101.76`, causing ~12 pt Opening Night under-projections.

### 5. Ranked Improvements (Model 9)
1. **Add second-stage adjustment for total missing value (`home_lost + away_lost`), B2B fatigue (`home_b2b + away_b2b`), and exponential recency weighting** ([nba-points.js](scripts/lib/nba-points.js#L46-L68)).
2. **Normalize OT games to 48 minutes** so OT possessions/points don't inflate pace/efficiency ([nba-points.js](scripts/lib/nba-points.js#L29-L33)).
3. **Seed `LG_PACE`/`LG_EFF` dynamically from prior season** instead of hardcoded `99`/`112` ([nba-points.js](scripts/lib/nba-points.js#L19)).
4. **Top up live `tg` from `data/nba/boxscores/`** ([generate-nba-slate.js](scripts/generate-nba-slate.js#L166-L167)).
5. **Add `M.isNbaTeam()` filter** ([nba-points.js](scripts/lib/nba-points.js#L27)).

---

## Model 10: NBA Ensemble (`leo-nba-ens-v1` — Single + Elo + Efficiency)

### 1. Architecture & Data Flow
- **Files:** [nba-ensemble.js](scripts/lib/nba-ensemble.js), [train-nba-ensemble.js](scripts/train-nba-ensemble.js), [generate-nba-slate.js](scripts/generate-nba-slate.js#L172-L236), [grade-nba-results.js](scripts/grade-nba-results.js#L85-L126).
- **Components:** Equal 1/3 average of: (A) `leo-nba-v2`, (B) MOV Elo (`K=20, H=35, carry=0.5`, OLS on `margin - c*lost_d`, `resid_sd=13.742`), and (C) Dual-speed EWMA Efficiency (`HL=5/20`, `carry=0.6`, standardized ridge `lambda=100` on `off/def_fast/slow_d, pace_d, rest_d, b2b_d`, `resid_sd=13.721`).

### 2. Data Leakage Check
- **In-Sample MLE `resid_sd` Leakage ([train-nba-ensemble.js](scripts/train-nba-ensemble.js#L165-L181), [L216-L229](scripts/train-nba-ensemble.js#L216-L229)):** Uses in-sample residual SD (dividing by `N`, not walk-forward `oosSd`), making `elo` (`13.742`), `eff` (`13.721`), and `leo` (`13.726`) probabilities slightly overconfident.
- **Window/Injury Mismatch:** Subtracts `c = -0.2254` (fitted on 3 seasons of exact post-tip absences in `model.json`) across 6 seasons (`2020–2026`). (Elo grid and ridge `lambda` CV are temporally causal.)

### 3. Calibration & Evaluation
- **Walk-Forward Backtest ([backtest-ensemble.json](data/nba/backtest-ensemble.json), `n=6,423`, `2021–2027` — COMPROMISED by `rest_d=0, b2b_d=0` bug!):**
  - `prev` injury input: `Single` Brier `0.2131` / MAE `10.880`; `Elo` `0.2137` / `10.894`; `Eff` `0.2140` / `10.908`; `Ensemble` `0.2128` / `10.852`.
  - `2026–27` subset (`n=270`, `prev`): `Single` beats Ensemble (`0.2065` vs `0.2101` Brier; `11.203` vs `11.343` MAE).
  - Leo Picks (`2025–27`, `prev`): `Single` `+10.07u` (`+5.0%`), `Elo` `-1.99u` (`-1.1%`), `Eff` `+4.84u` (`+2.6%`), `Ensemble` `+9.84u` (`+5.4%`, but `-5.90u` in 2026–27). Under `exact`, Ensemble drops to `+0.80u` vs Single `+9.33u`.
- **Live Evaluation:** `0` graded games so far.

### 4. Code & Pipeline Bugs
- **CATASTROPHIC — Silent Destruction of `rest_d` and `b2b_d` ([train-nba-ensemble.js](scripts/train-nba-ensemble.js#L105), [L148](scripts/train-nba-ensemble.js#L148)):** `E.effFeatures(H, A, 0, 0)` injects `{ rest_d: 0, b2b_d: 0 }`, and `Object.assign(r, eff.st[r.game_id])` overwrites `r.rest_d` and `r.b2b_d` to `0` on **every single row**! Proven in [ensemble-model.json](data/nba/ensemble-model.json#L64-L65) (`"rest_d": 0, "b2b_d": 0`) — also crippled the `Single` baseline inside `backtest-ensemble.json`!
- **No Rest/B2B in Elo ([nba-ensemble.js](scripts/lib/nba-ensemble.js#L58-L69), [L137-L140](scripts/lib/nba-ensemble.js#L137-L140))** & **No Live Boxscore Possessions Top-Up ([generate-nba-slate.js](scripts/generate-nba-slate.js#L176))**.
- **Collapsed `fast` EWMA Features (`off_fast_d: -0.0033`, `def_fast_d: +0.0002`, [ensemble-model.json](data/nba/ensemble-model.json#L59-L60))** & **No Opponent-Adjustment in Efficiency**.
- **Ensemble Picks Bypass Lock, Swing Holds, & Safety Gate ([generate-nba-slate.js](scripts/generate-nba-slate.js#L234-L235), [grade-nba-results.js](scripts/grade-nba-results.js#L105-L108)).**

### 5. Ranked Improvements (Model 10)
1. **Remove `rest_d: 0, b2b_d: 0` overwrite in [train-nba-ensemble.js](scripts/train-nba-ensemble.js#L105), [L148](scripts/train-nba-ensemble.js#L148)** and retrain [ensemble-model.json](data/nba/ensemble-model.json) + [backtest-ensemble.json](data/nba/backtest-ensemble.json) immediately.
2. **Use walk-forward `oosSd` instead of in-sample SD** for Elo and Efficiency ([train-nba-ensemble.js](scripts/train-nba-ensemble.js#L165-L229)).
3. **Add `b2b_d` / `rest_d` to Elo margin OLS** ([nba-ensemble.js](scripts/lib/nba-ensemble.js#L137-L140)).
4. **Top up `loadPossessions` from `data/nba/boxscores/`** ([generate-nba-slate.js](scripts/generate-nba-slate.js#L176)) and drop redundant `off_fast_d`/`def_fast_d` (or opponent-adjust EWMA residuals).
5. **Fit walk-forward ensemble weights** rather than 1/3 equal weights across non-SOS models and align lock/hold/gate parity in grading.

---

## Model 11: NBA Player Props (`pts`, `reb`, `ast`, `pra`)

### 1. Architecture & Data Flow
- **Files:** [nba-props-model.js](scripts/lib/nba-props-model.js), [project-nba-props.js](scripts/project-nba-props.js), [capture-nba-prop-lines.js](scripts/capture-nba-prop-lines.js), [backtest-nba-props.js](scripts/backtest-nba-props.js), [grade-nba-props.js](scripts/grade-nba-props.js).
- **Formula ([nba-props-model.js](scripts/lib/nba-props-model.js#L111-L146)):** `min` = EWMA (`HL=6`) shrunk to prior MPG (`k=4`), `-4%` on B2B, `+0.30 * absentMinutes * (min / teamMinutesPresent)`, cap `44`. `rate` = EWMA (`HL=20`) shrunk to prior per-minute rate (`120 min`), scaled by `(opp_allowed / lg) ^ 0.5`. Private test only.

### 2. Data Leakage Check
- **Hyperparameter Overfitting ([backtest-nba-props.js](scripts/backtest-nba-props.js#L66-L84)):** All 17 hyperparameter variants tuned directly on both `2025–26` and `2026–27` with no held-out season.
- **Post-Game Rotation Lookahead in Backtest ([backtest-nba-props.js](scripts/backtest-nba-props.js#L34-L40)):** Uses exact post-game DNPs for `absent` and sums `teamMinutesPresent` over *only the players who actually played*, whereas live sums 12–15 recent players.

### 3. Calibration & Evaluation
- **Combined `summary.json` (`n=828`: 600 backfill Nov 27 + 228 live Nov 28):** `pts` MAE `4.71` vs Line `4.64` (bias `+0.42`); `reb` `2.03` vs `2.08`; `ast` `1.60` vs `1.57`; `pra` `5.98` vs `5.82` (bias `+0.48`).
- **Strictly Live (`2026-11-28` only):** `pts` (`n=53`) `5.76` vs `5.76` (bias `-0.87`); `reb` (`n=51`) `1.82` vs `1.85`; `ast` (`n=41`) `1.45` vs `1.38`; `pra` (`n=46`) `7.07` vs `7.11`. Over/Under leans ungraded because `price_1`/`price_2` sides aren't labeled.

### 4. Code & Pipeline Bugs
- **CRITICAL — Stale Frozen `g.leo.missing` ([project-nba-props.js](scripts/project-nba-props.js#L77-L86)):** Reads frozen `g.leo.missing` instead of `g.latest.missing` / `injuries-today.json`. Verified live `2026-11-28`: **8 players ruled OUT before tip** (Anthony Davis, Anthony Black, Josh Giddey, Quenton Jackson, Kyle Kuzma, Jaime Jaquez Jr., Tyler Herro, Dean Wade) were still projected and teammates got `0` absence boost!
- **CRITICAL — Day-to-Day Self-Boosting Bug ([project-nba-props.js](scripts/project-nba-props.js#L85-L92)):** DTD players (`weight=0.4`) add `0.4 * mpg` to `absent`, stay in `playing`, and **receive a share of their own absent minutes** (verified on Anthony Black, Jalen Smith, Dean Wade on `2026-11-28`).
- **Missing Season Filter on `boxscores/` ([nba-props-model.js](scripts/lib/nba-props-model.js#L167-L179))**, **Mixed `live` + `backfill` Aggregates ([grade-nba-props.js](scripts/grade-nba-props.js#L104-L110))**, **Dropped `<3` GP Returning Stars ([capture-nba-prop-lines.js](scripts/capture-nba-prop-lines.js#L56-L58))**, & **Hardcoded `/home/claude/mgr/...` Backtest Output ([backtest-nba-props.js](scripts/backtest-nba-props.js#L85))**.

### 5. Ranked Improvements (Model 11)
1. **Read fresh `injuries-today.json` / `g.latest.missing` and fix DTD self-boosting (`absent - selfAbsent`)** ([project-nba-props.js](scripts/project-nba-props.js#L77-L92)).
2. **Add pace, blowout/spread minutes risk, home/away split, and teammate usage bump** to [nba-props-model.js](scripts/lib/nba-props-model.js#L111-L146).
3. **Align live `teamMinutesPresent` rotation size with backtest** and include `gp=0` prior players with saved lines ([project-nba-props.js](scripts/project-nba-props.js#L84-L90)).
4. **Filter `boxscores/` by season date range** ([nba-props-model.js](scripts/lib/nba-props-model.js#L167-L179), [build-nba-player-log.js](scripts/build-nba-player-log.js#L38-L50)).
5. **Label Over/Under sides in [capture-nba-prop-lines.js](scripts/capture-nba-prop-lines.js#L96-L97) and separate `live` vs `backfill` in [grade-nba-props.js](scripts/grade-nba-props.js#L104-L110).**

---

## Model 12: NBA Swing / Injury Impact Gate (`nba-swing.js`)

### 1. Architecture & Data Flow
- **Files:** [nba-swing.js](scripts/lib/nba-swing.js), [backtest-nba-swing.js](scripts/backtest-nba-swing.js), [generate-nba-slate.js](scripts/generate-nba-slate.js#L271-L281).
- **Mechanism:** Perturbs open injury listings (`0 < weight < 1`) to `0` and `1` individually and per-team via `coef.lost_d * (to - weight) * value`; if an unlocked Leo Pick drops below `60%` or flips, records a **permanent sticky hold** (`LOCK.hold`).

### 2. Data Leakage Check
- **Minor In-Sample Diagnostic:** [backtest-nba-swing.js](scripts/backtest-nba-swing.js#L34-L37) evaluates observed sit-rate (`44/108 = 40.7%`) on the same 65 games used to estimate it. No market leakage into model.

### 3. Calibration & Evaluation (Verified via `node scripts/backtest-nba-swing.js`)
- **Observed DTD Sit Rate:** `44/108` (`40.7%`, matching `0.40` weight).
- **Critical Diagnostic (`n=65` affected games):** `weight=0.3` gives MAE **`12.271`** / Brier **`0.2279`** (best); `0.4` gives `12.302 / 0.2283`; **exact `0/1` real status WORSENS error to MAE `12.551` / Brier `0.2340`** — independent proof that `coef.lost_d = -0.2254` over-amplifies injury swings!
- **Flagged Picks:** 3 Leo Picks flagged (`2-1`, `+0.20u`); premature midnight sticky hold on `2026-11-25 CLE@NY` forfeited a winning `-180` Knicks pick after KAT played.

### 4. Code & Pipeline Bugs
- **No Cross-Team Worst-Case Combinations ([nba-swing.js](scripts/lib/nba-swing.js#L64-L69)):** Never checks Home DTD sits + Away DTD plays simultaneously.
- **Rounded Margin Discrepancy ([nba-swing.js](scripts/lib/nba-swing.js#L59-L60)):** Computes `basePick` from 1-decimal rounded `L.home_margin` instead of unrounded `margin`.
- **Sticky Holds Never Clear Before 5pm ET Publication ([generate-nba-slate.js](scripts/generate-nba-slate.js#L274-L281)):** Combined with morning crons, forfeits picks on early DTD tags that clear hours before tip.
- **Missing `date: G.d` in Backtest ([backtest-nba-swing.js](scripts/backtest-nba-swing.js#L44)):** Misclassifies banned Monday game `2026-11-23 PHX@NOP` as an unflagged flip.

### 5. Ranked Improvements (Model 12)
1. **Allow pre-5pm holds to clear when ESPN removes a player from the injury report** (only lock sticky holds at the actual graded post-5pm read) ([generate-nba-slate.js](scripts/generate-nba-slate.js#L274-L281)).
2. **Use the attenuated/regularized `lost_d` coefficient from Model 8** so swing perturbations reflect true marginal point impact rather than over-shooting.
3. **Add cross-team worst-case scenarios** (Home open sit + Away open play, and vice versa) ([nba-swing.js](scripts/lib/nba-swing.js#L64-L69)).
4. **Pass unrounded `margin` to `SW.check()`** ([nba-swing.js](scripts/lib/nba-swing.js#L59)).
5. **Pass `date: G.d` in [backtest-nba-swing.js](scripts/backtest-nba-swing.js#L44)** and fix CSV quote parsing ([L6](scripts/backtest-nba-swing.js#L6)).

---

# PART III — MLB MODELS & SHARED PIPELINES

---

## Model 13: MLB Moneyline (`leo`), Lab Rating `v3.4`, & Shadow Model `v3.2-woba`

### 1. Architecture & Data Flow
- **Files:** [generate-member-lab.js](scripts/generate-member-lab.js), [lab-rating-core.js](scripts/lib/lab-rating-core.js), [pitcher-boost-constants.js](scripts/lib/pitcher-boost-constants.js), [bullpen-fatigue-core.js](scripts/lib/bullpen-fatigue-core.js), [pitcher-matchup-core.js](js/pitcher-matchup-core.js).
- **Live Moneyline Formula ([generate-member-lab.js](scripts/generate-member-lab.js#L1089-L1180)):**
  - Computes `blendH` and `blendA` (`0.75*pyth + 0.25*l10 + venueAdj`), then sets **`const pBase = blendH;`** ([L1107](scripts/generate-member-lab.js#L1107)) — discarding `blendA` and HFA!
  - Multiplies odds by `Math.exp(0.15 * clamp(scoreH - scoreA, -20, 20))` ([L1130-L1140](scripts/generate-member-lab.js#L1130-L1140), up to `20.09×` odds!) and `Math.exp(bullpenAdj)` (max `±0.15`), then compresses via `0.5 + 0.50 * (pHome - 0.5)` (`[0.25, 0.75]`).
  - **Shadow `v3.2-woba`** ([L1007-L1048](scripts/generate-member-lab.js#L1007-L1048), [L1448-L1454](scripts/generate-member-lab.js#L1448-L1454)) inherits broken `pBase = blendH`, adds FIP-lite + 15d wOBA + bullpen, uncalibrated.
  - **Lab Rating `v3.4`** ([lab-rating-core.js](scripts/lib/lab-rating-core.js#L269-L576)): Offense `50` pts + Pitching Plan `40` pts + Conviction `10` pts (Bullpen/Agreement/Completeness = `0` pts). Official gate: `modelProb >= 0.61`, `lab >= 72`, `price > -185`, `!pitcherConflict`, `!bullpenGame`.

### 2. Data Leakage Check
- **Live In-Game Odds Contamination ([update-moneyline-odds.js](scripts/update-moneyline-odds.js#L126-L144)):** No `commence_time > now` filter -> live in-game prices (`-800`, `-680`, `-556`, `+425`, `+350`, `+337`) overwrite pregame odds and inflate `pass` ROI (`+14.62%`).
- **Pre-Aug-25 Unfrozen `member-brief` Overwrites & Same-Day `endDate = DATE` ([generate-member-lab.js](scripts/generate-member-lab.js#L305-L328), [L916-L924](scripts/generate-member-lab.js#L916-L924), [L1905-L1950](scripts/generate-member-lab.js#L1905-L1950)):** Across all `785` graded rows, `brief.generated_at < first pitch` (`n=175`) won **`54.3%`** vs `generated_at >= first pitch` (`n=609`) **`62.2%`**! Deleted `isPregame()` guard in `writeOrReusePublishedPicks()` allowed 7 official ML picks to lock after first pitch. `prepare-slate.yml:113` also writes `member-brief` *before* `update-totals` and `update-moneyline-odds`.

### 3. Calibration & Evaluation
- **Clean 5-Year Walk-Forward ([mlb-ensemble-2021-2025.json](data/backtests/mlb-ensemble-2021-2025.json), `n=12,148`):** `leo` (single) scores **`54.46%` acc, Brier `0.2634` (worse than coin flip `0.2500`), Log Loss `0.7237` (worse than `0.6931`)**, worse than coin flip in all 5 seasons!
- **Live 2026 (`calibration_model_log.csv`, `n=785`, `640` in `learning-summary.json`):**
  - Head-to-head vs Market (`n=774`): **Leo Brier `0.2418` vs Market `0.2403`**; LogLoss `0.6778` vs `0.6743`. Strictly pre-game Aug 25–Oct 28 (`n=74`): **Brier `0.2495` vs Market `0.2392`** (`+0.0103` worse).
  - **Extreme Ceiling Overconfidence:** **`262 / 640` (`40.9%`)** pile into `70–75%`, predicting **`72.5%`** while winning **`62.6%` (`-9.9 pp`)**; `65–70%` (`n=108`) predicts `67.9%` vs `61.1%` (`-6.8 pp`). Official ML record (`n=84`): `50-34` (`59.5%`, `+3.44u`, `+4.10%` ROI).
- **Lab Rating Accountability ([confidence_report.json](data/calibration/confidence_report.json), `n=639`):** Overall `corr(lab, win) = +0.0428`. Pitching Plan (`40` pts) is the **only** predictive component (`corr = +0.0949`, `+6.4%` lift); Offense (`50` pts — half the score!) has **`corr = +0.0002`**; Conviction `corr = -0.0092`; Bullpen `corr = -0.0647`.
- **Shadow `v3.2-woba` (`n=710`):** `54.9%`, Brier `0.2475`, LL `0.6889` (won only `40.6%` of 187 disagreements with `leo`).

### 4. Code & Pipeline Bugs
- **CRITICAL — `pBase = blendH` Drops Away Team & HFA ([generate-member-lab.js](scripts/generate-member-lab.js#L1107)) + Unit Mismatch `ERA_K = 0.15` on 20–92 `scoreGap` ([pitcher-boost-constants.js](scripts/lib/pitcher-boost-constants.js#L46), [generate-member-lab.js](scripts/generate-member-lab.js#L1130-L1140)):** `96.7%` (`465/481`) of picks simply follow higher `pitcher_score`.
- **Falsy-Zero `0.00` ERA Bug ([pitcher-matchup-core.js](js/pitcher-matchup-core.js#L214)):** `stat.era || LEAGUE_ERA` replaces `0.00` ERA with `4.20`.
- **Stale Pitcher Read in Lab Rating ([generate-member-lab.js](scripts/generate-member-lab.js#L1186-L1191))** & **17-Day `b2b` Bug ([bullpen-fatigue-core.js](scripts/lib/bullpen-fatigue-core.js#L183-L263)):** `pitchingPlan` read without `pitcherScoreFor()` staleness guard; `weightedBackToBackArms` counts back-to-backs from 15 days ago.
- **100% Double-Flip Bug on Away Picks ([grade-confidence.js](scripts/grade-confidence.js#L252-L255), [export-lab-rating-inputs.js](scripts/export-lab-rating-inputs.js#L136)):** Flips `1 - prob` on already pick-relative fields (`307/307` away rows inverted). Also orphaned outdated duplicate [js/grade-confidence.js](js/grade-confidence.js).

### 5. Ranked Improvements (Model 13)
1. **Restore `log5Home(blendH, blendA)` and replace the `ERA_K=0.15 * scoreGap` heuristic** with walk-forward-fitted FIP/ERA pitcher ratings (or replace `leo` outright with the 2027 `Elo + Efficiency` model) ([generate-member-lab.js](scripts/generate-member-lab.js#L1107-L1141), [pitcher-boost-constants.js](scripts/lib/pitcher-boost-constants.js#L46)).
2. **Filter `commence_time > now` in [update-moneyline-odds.js](scripts/update-moneyline-odds.js#L126-L144), restore `isPregame()` in [generate-member-lab.js](scripts/generate-member-lab.js#L1905-L1950), change `endDate` to `DATE - 1` ([L916-L924](scripts/generate-member-lab.js#L916-L924)), and reorder [prepare-slate.yml](.github/workflows/prepare-slate.yml#L113-L135).**
3. **Fix `0.00` ERA falsy bug** (`Number.isFinite(stat.era)`) in [pitcher-matchup-core.js](js/pitcher-matchup-core.js#L214) and use `pitcherScoreFor()` at [generate-member-lab.js](scripts/generate-member-lab.js#L1186-L1191).
4. **Re-weight or retire Lab Rating `v3.4`** (`50%` zero-signal offense weight, [lab-rating-core.js](scripts/lib/lab-rating-core.js#L289-L315)) and fix 5-day `b2b` window in [bullpen-fatigue-core.js](scripts/lib/bullpen-fatigue-core.js#L183-L263).
5. **Remove away-pick double-flip in [grade-confidence.js](scripts/grade-confidence.js#L252-L255) & [export-lab-rating-inputs.js](scripts/export-lab-rating-inputs.js#L136)** and delete orphaned [js/grade-confidence.js](js/grade-confidence.js).

---

## Model 14: MLB Totals (`totals-runs-v4-additive-median-woba`) & Totals Setup `v2`

### 1. Architecture & Data Flow
- **Files:** [update-totals.js](scripts/update-totals.js), [totals-setup-core.js](scripts/lib/totals-setup-core.js).
- **Formula ([update-totals.js](scripts/update-totals.js#L506-L701)):** Per batting side, `runs = medianRpg30 + offenseAdj + starterAdj + bullpenAdj`; `proj = round(A.runs + H.runs, 1) + learnedBias`. Official totals calls OFF (`official_totals_enabled: false`).

### 2. Data Leakage Check
- **Live In-Game Total Lines Overwrite Pregame Lines ([update-totals.js](scripts/update-totals.js#L364-L394), [L502](scripts/update-totals.js#L502), [L782](scripts/update-totals.js#L782)):** No `commence_time > now` filter and line 502 processes `"Live"` games -> `totals_model_log.csv` `LineMAE` drops from **`3.305` pre-game** (`n=316`) to **`2.769` post-start** (`n=563`).
- **Same-Day `endDate = DATE` Leakage ([update-totals.js](scripts/update-totals.js#L251-L333)):** Includes today's completed games on afternoon reruns.

### 3. Calibration & Evaluation (`data/calibration/totals_model_log.csv`)
- **Current `v4` (`n=879`, `864` with line):** **`ProjMAE = 3.628` vs `LineMAE = 3.013`** (`+0.615` runs worse than market); **`ProjBias = +0.443 runs`** (systematic under-projection from right-skewed median runs). Leans (`>=0.7` & setup `>=70`): **`285-285` (`50.0%`, `-14.36u`, `-2.5%` ROI)**; strictly pre-game (`n=316`): `94-96` (`49.5%`, `-3.83%` ROI). `research_lean` MAE (`3.852`) is dramatically worse than `no_lean` (`3.009`).

### 4. Code & Pipeline Bugs
- **CRITICAL — Park Factor Is Dead Code ([update-totals.js](scripts/update-totals.js#L105), [L504](scripts/update-totals.js#L504), [L643](scripts/update-totals.js#L643)):** Looked up and awarded 7.5 setup points, **never multiplied into `runs`**; `PARKS` omits `"Athletics"` (only 29 teams).
- **Mean/Median Skew + Offense Double-Counting ([update-totals.js](scripts/update-totals.js#L517-L643)):** Adds lineup `offenseAdj` on top of team's own `medianRpg30`.
- **Self-Calibration Oscillation ([update-totals.js](scripts/update-totals.js#L488-L494), [grade-calibration.js](scripts/grade-calibration.js#L646-L680)):** Computes `actual - projection` (post-correction!) instead of `actual - projection_raw`, causing `learnedBias` to oscillate and collapse to `0` (`0.56 -> 0.23 -> 0`), and omits `learnedBias` from `proj_away`/`proj_home`.
- **30% of Setup Rating Grades Dead Feature ([totals-setup-core.js](scripts/lib/totals-setup-core.js#L85-L92)):** `formReliability` grades display-only `side.rpg` which no longer feeds the model.

### 5. Ranked Improvements (Model 14)
1. **Apply `park` to projected runs and add `"Athletics"` to `PARKS`** (or migrate to Poisson ridge `runPregame` + park + bullpen + lineup) ([update-totals.js](scripts/update-totals.js#L105), [L504](scripts/update-totals.js#L504), [L643](scripts/update-totals.js#L643)).
2. **Replace `medianRpg30` with shrunk mean RPG and remove offense double-counting** ([update-totals.js](scripts/update-totals.js#L517-L643)).
3. **Filter `commence_time > now`, skip `"Live"` games, and use `endDate = DATE - 1`** ([update-totals.js](scripts/update-totals.js#L251-L394), [L502](scripts/update-totals.js#L502)).
4. **Log `projection_raw` in `totals_model_log.csv`**, fit `learnedBias` on raw residuals, and split `learnedBias / 2` into team totals ([update-totals.js](scripts/update-totals.js#L488-L760), [grade-calibration.js](scripts/grade-calibration.js#L646-L680)).
5. **Replace dead `side.rpg` check in `formReliability`** ([totals-setup-core.js](scripts/lib/totals-setup-core.js#L85-L92)).

---

## Model 15: MLB Pitcher Strikeout Props (`leo-kprop`)

### 1. Architecture & Data Flow
- **Files:** [update-k-props.js](scripts/update-k-props.js), [arsenal-leverage.js](scripts/lib/arsenal-leverage.js), [pitching-plan-core.js](scripts/lib/pitching-plan-core.js), [generate-member-lab.js](scripts/generate-member-lab.js#L1739-L1779).
- **Formula ([update-k-props.js](scripts/update-k-props.js#L659-L726)):** `projRaw = expIP * bfPerIp * kRate * adj * whiffFactor`, plus banded self-calibration (`<6`, `6-7`, `>=7`, rolling 150 starts, `n/(n+25)` shrink, cap `±1.5 K`). Official gate: `|edge| >= 0.7`, `!bullpen_game`, `expIP >= 4`, `opp_lineup_source === "posted"`, `books >= 2`, `line <= 5.5`, `price > -185`.

### 2. Data Leakage Check
- **CRITICAL — Severe Post-Start Stat Contamination Confirmed Across Both Ledgers ([update-k-props.js](scripts/update-k-props.js#L544), [L610](scripts/update-k-props.js#L610), [L812-L822](scripts/update-k-props.js#L812-L822), [generate-member-lab.js](scripts/generate-member-lab.js#L1905-L1950)):**
  - `loadRecentForm()` and `PitcherCore.fetchPitchers()` pull live season/gameLog stats with **no `s.date < DATE` filter**. Afternoon/evening runs recompute `projection` for already-started/final games while retaining the morning pregame betting line, and `writeOrReusePublishedPicks()` appends newly crossing picks after first pitch!
  - **Proof in `data/calibration/kprops_log.csv`:**
    - **Pre-game (`gen < start`, `n=336`):** `ProjMAE 1.870` vs Line `1.744`, leans **`79–69` (`53.4%`), `-3.53u` (`-2.39%` ROI)**.
    - **Post-start (`gen >= start`, `n=669`):** `ProjMAE 1.773` vs Line `1.754`, leans **`183–112` (`62.0%`), `+41.95u` (`+14.22%` ROI)**.
  - **Proof in Official Published K-Props (`data/results_log.csv`, headline `290–240`, `54.7%`, `+4.86u`):**
    - **Locked before first pitch:** **`103–110` (`48.4%`)**.
    - **Appended after first pitch:** **`187–130` (`59.0%`)** — **`+10.6 pp` fake leakage inflation!**

### 3. Calibration & Evaluation (`data/calibration/kprops_log.csv`, `n=1,258`)
- **Overall:** Corrected `MAE = 1.799` (bias `-0.127`) vs **Market Line `MAE = 1.741`** (pre-game trails by `+0.126 K`).
- **By Band:** `<6` (`n=987`): raw bias `+0.13`, corrected `+0.03`, MAE `1.68`; `6–7` (`n=143`): raw `-0.34`, corrected `-0.27`, MAE `2.02`; **`>=7` (`n=128`): raw bias `-1.45 K`, corrected `-1.19 K`, MAE `2.44`** (massive high-end over-projection).

### 4. Code & Pipeline Bugs
- **Accented Pitcher Names Falsely VOIDED ([grade-results.js](scripts/grade-results.js#L111), [grade-calibration.js](scripts/grade-calibration.js#L560)):** Exact `===` match against boxscore `fullName` fails when Odds API wrote unaccented names (`Jose Urquidy`, `Walbert Urena`, `Carlos Rodon` = 3 of 4 official K-prop VOIDs).
- **Unclamped Unweighted Lineup K% ([update-k-props.js](scripts/update-k-props.js#L501-L509), [L593-L597](scripts/update-k-props.js#L593-L597), [L687](scripts/update-k-props.js#L687)):** A single 5-PA callup at 60% K% shifts `adj` by ~+20% unclamped, driving the `-1.45 K` blowup in `>=7 K`.
- **Mismatched Lineup Thresholds ([update-k-props.js](scripts/update-k-props.js#L627) vs. [L700](scripts/update-k-props.js#L700)):** `adj` requires `>= 9` posted batters, while `whiffFactor` accepts `>= 5` and flips `opp_lineup_source = "posted"` (passing the official pick gate on a 5-man lineup!).
- **Misleading `learned_bias` Summary ([update-k-props.js](scripts/update-k-props.js#L832), [generate-learning-summary.js](scripts/generate-learning-summary.js#L969-L972)):** Exports only `<6` band (`0`), hiding active `-0.38` (`6-7`) and `-0.76` (`>=7`) corrections.

### 5. Ranked Improvements (Model 15)
1. **Filter all `gameLog`/season pitcher stats to `s.date < DATE`, freeze the entire pitcher record once `Date.now() >= firstPitch`, and restore `isPregame()` in `writeOrReusePublishedPicks()`** ([update-k-props.js](scripts/update-k-props.js#L544-L548), [L812-L822](scripts/update-k-props.js#L812-L822), [pitching-plan-core.js](scripts/lib/pitching-plan-core.js#L110-L122), [generate-member-lab.js](scripts/generate-member-lab.js#L1905-L1950)).
2. **Switch `adj` to PA-weighted / empirical-Bayes regressed batter K% (`60–100` PA prior), clamp `adj` to `[0.80, 1.25]`, and regress extreme `expIP` toward league mean** ([update-k-props.js](scripts/update-k-props.js#L593-L688)) to fix the `-1.45 K` high-band blowup.
3. **Normalize diacritics (`normalizeName()` / `pitcher_id`) in K-prop graders** ([grade-results.js](scripts/grade-results.js#L111), [grade-calibration.js](scripts/grade-calibration.js#L560)).
4. **Unify posted-lineup threshold (`>= 9`) between `adj` and `whiffFactor`** ([update-k-props.js](scripts/update-k-props.js#L627), [L700](scripts/update-k-props.js#L700)).
5. **Report all bands (`learned_by_band`) in `learning-summary.json`** and replace naive `.split(",")` CSV parsing ([update-k-props.js](scripts/update-k-props.js#L414), [L832](scripts/update-k-props.js#L832)).

---

## Model 16: MLB Ensemble `2027` (`mlb-ens-1` — Elo + Efficiency/Poisson + Leo Single)

### 1. Architecture & Data Flow
- **Files:** [mlb-ensemble-core.js](scripts/lib/mlb-ensemble-core.js), [mlb-ensemble-live.js](scripts/lib/mlb-ensemble-live.js), [build-mlb-ensemble-seed.js](scripts/build-mlb-ensemble-seed.js), [backtest-mlb-ensemble.js](scripts/backtest-mlb-ensemble.js), [grade-mlb-ensemble.js](scripts/grade-mlb-ensemble.js).
- **Components ([mlb-ensemble-params.json](data/mlb-ensemble-params.json), dormant until 2027):** (A) Team Elo + starter `0.5*FIP + 0.5*ERA` (`k=4, hfa=20, c_sp=30`); (B) 7-feature Poisson Ridge run model (`lambda=2`) + Negative Binomial (`nb_r=3.8032`) win prob; (C) Live `leo` single. Averaged 1/3 each.

### 2. Data Leakage Check
- **Walk-Forward Backtest & Live Freeze Are CLEAN:** [backtest-mlb-ensemble.js](scripts/backtest-mlb-ensemble.js#L181-L248) is strictly expanding-window and updates state only after each day's predictions; [mlb-ensemble-live.js](scripts/lib/mlb-ensemble-live.js#L170-L172) enforces `now.getTime() < start`.
- **Minor Seed Shortcut ([build-mlb-ensemble-seed.js](scripts/build-mlb-ensemble-seed.js#L75-L83)):** Replays 2026 using end-of-season 2026 pitcher/league stats (~5–10 Elo pt Opening Day distortion).

### 3. Calibration & Evaluation (2021–2025 Walk-Forward, [mlb-ensemble-2021-2025.json](data/backtests/mlb-ensemble-2021-2025.json), `n=12,148`)

| Model | Pooled Win % | Pooled Brier | Pooled Log Loss | Margin MAE | Apr–May Brier | Jul+ Brier |
|---|---:|---:|---:|---:|---:|---:|
| Leo (single) | 54.46% | **0.2634** | **0.7237** | 3.464 | 0.2718 | 0.2586 |
| Elo (A) | 57.31% | 0.2418 | 0.6765 | 3.412 | **0.2424** | 0.2415 |
| Efficiency (B) | 57.04% | 0.2425 | 0.6780 | 3.415 | 0.2437 | 0.2421 |
| **Elo + Efficiency (`avg2`)** | **57.51%** | **0.2416** | **0.6762** | **3.411** | 0.2426 | **0.2412** |
| 3-Model Ensemble (`ens`) | 55.95% | 0.2439 | 0.6807 | 3.418 | 0.2464 | 0.2426 |

### 4. Code & Pipeline Bugs
- **Broken `leo` Included at 1/3 Weight ([mlb-ensemble-core.js](scripts/lib/mlb-ensemble-core.js#L250-L259)):** Degrades `avg2` in **4 of 5 seasons** (`+0.0023` worse Brier, `+0.0045` worse Log Loss, `-1.56 pp` accuracy).
- **Postseason Grading Gap ([grade-mlb-ensemble.js](scripts/grade-mlb-ensemble.js#L93)):** Fetches `gameType=R` only while live runs postseason too -> postseason 2027 reads will never be graded.
- **Traded-Pitcher Split Overwrite ([build-mlb-ensemble-seed.js](scripts/build-mlb-ensemble-seed.js#L72), [pitcher-matchup-core.js](js/pitcher-matchup-core.js#L133))** & **Missing Park Factors in Efficiency ([mlb-ensemble-core.js](scripts/lib/mlb-ensemble-core.js#L132-L142))**.

### 5. Ranked Improvements (Model 16)
1. **Use `Elo + Efficiency` (`avg2`) or walk-forward-fitted stacking weights** instead of 1/3 equal weight with broken `leo` ([mlb-ensemble-core.js](scripts/lib/mlb-ensemble-core.js#L250-L259)).
2. **Add park factors to Efficiency `runFeatures`** ([mlb-ensemble-core.js](scripts/lib/mlb-ensemble-core.js#L132-L142)).
3. **Support postseason `gameType`s in [grade-mlb-ensemble.js](scripts/grade-mlb-ensemble.js#L93)** matching `mlb-game-types.js`.
4. **Handle multi-team/combined splits for traded pitchers** in [build-mlb-ensemble-seed.js](scripts/build-mlb-ensemble-seed.js#L72) and [pitcher-matchup-core.js](js/pitcher-matchup-core.js#L133).
5. **Replay 2026 seed causally** (or note Opening Day Elo approximation) in [build-mlb-ensemble-seed.js](scripts/build-mlb-ensemble-seed.js#L75-L83).

---

## Cross-Cutting Grading, CLV & Shared Infrastructure Bugs

*(Also noting non-predictive [build-leo-parlay.js](scripts/build-leo-parlay.js): currently NFL/NBA only, `1–3`, `-1.88u` since `2026-11-20`; discards all legs if the day's first run occurs after the earliest leg starts at [L103](scripts/build-leo-parlay.js#L103).)*

| Pipeline / File | Exact Lines | Confirmed Bug & Measured Impact |
|---|---|---|
| **MLB Learning Summary** ([generate-learning-summary.js](scripts/generate-learning-summary.js)) | [L808](scripts/generate-learning-summary.js#L808), [L841-L842](scripts/generate-learning-summary.js#L841-L842) | `cols.length < 12` silently drops **145 of 785 `leo` rows (`18.5%`)**; unpriced rows score `0u` on wins and `-1u` on losses. |
| **MLB CLV Pipeline** ([grade-results.js](scripts/grade-results.js), [publish-picks.yml](.github/workflows/publish-picks.yml)) | [L136-L142](scripts/grade-results.js#L136-L142), [L60-L63](.github/workflows/publish-picks.yml#L60-L63) | **0% operational:** `clv_log.csv` has a truncated 6-col header (`0/767` closing prices), `publish-picks.yml` never runs `--snapshot closing`, and `learning_clv_counts.csv` is empty. Also leaves **225 permanent orphan `NG` rows** (`26.7%` of `results_log.csv`, [L76-L81](scripts/grade-results.js#L76-L81)). |
| **MLB Calibration Grader** ([grade-calibration.js](scripts/grade-calibration.js)) | [L110](scripts/grade-calibration.js#L110), [L182](scripts/grade-calibration.js#L182), [L357](scripts/grade-calibration.js#L357) | Fails to skip `NOT_PLAYED_STATES` and `awayScore === homeScore` ties — grades 0–0 postponed games as away wins. |
| **NFL Game Grader** ([grade-nfl-results.js](scripts/grade-nfl-results.js)) | [L206](scripts/grade-nfl-results.js#L206), [L213](scripts/grade-nfl-results.js#L213), [L232-L241](scripts/grade-nfl-results.js#L232-L241), [L273-L307](scripts/grade-nfl-results.js#L273-L307) | Codes ties as `homeOutcome = 0` (`0.377` Brier penalty on `2026_05_NYG_WAS`); mixes held pick with later read's `model_prob`/`status`; logs blank `edge` on all frozen spread/total rows; writes ML `model_version` onto spread/total rows; logs game-day `proj_spread` next to Tuesday lock line. |
| **NFL CLV** ([generate-nfl-clv.js](scripts/generate-nfl-clv.js)) | [L148](scripts/generate-nfl-clv.js#L148) | Compares unrounded closing `noVig` against 3-decimal rounded `market_prob`, producing spurious non-zero CLV when `first_price === close_price`. |
| **MLB Missing Append-Only Freeze** ([prediction-history.js](scripts/lib/prediction-history.js), [odds-history.js](scripts/lib/odds-history.js)) | Full modules | Both pre-game append-only freeze libraries were built for NFL after the Sep 20 leak, but never ported to MLB (`leo`, `totals`, `k-props`). |
