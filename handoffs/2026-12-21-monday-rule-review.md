# Monday Rule Review (2026-12-21) — Antigravity Prep (Items 8–12)

Prepared Sun Dec 20, 2026, 1:10am ET per `handoffs/2026-12-20-claude-to-antigravity.md` Part 4, items 8–12. **Nothing live was changed.** All recommendations below await Lynold's explicit yes on Monday Dec 21.

---

## Item 8: Referee Trends & Official Trend Calls (Improve or Remove)

### 8a. NBA Referee ATS & O/U Signals — **Recommend: REMOVE as a signal everywhere**
- Evidence (1,391 NBA games): split-half repeatability is `r = 0.05` (home ATS), `-0.04` (ATS margin), `0.13` (fouls), `0.05` (FTA). Walk-forward crew ATS went `218-218`; crew O/U went `263-246 (-6.91u)`.
- **Decision (Antigravity agrees with Claude):** Remove ref ATS and O/U records as a betting/conflict signal on NBA matchup pages, focus cards, `scripts/build-trend-calls.js` ref conflict flag, and feeds. Keep `/nba/referees/` and the 73 ref profiles as clean search reference pages (already honestly rebuilt).

### 8b. NFL Referees & MLB Umpires — **Recommend: Apply the same strict bar (`60+ games & |z| >= 2.0`) and demote to reference-only**
- **NFL Referees (`data/nfl/referees.json`, 224 games, 17 refs with 10+ games):**
  - Split-half repeatability: **ATS `r = -0.026`** (pure noise), **O/U `r = +0.093`** (noise).
  - Under the old `20g / 55%` rule, 8 refs get an ATS lean. Under the strict `60g / 2 SE` bar, only **1** ref clears ATS and **0** clear O/U.
  - **Monday ask for Lynold:** Remove the NFL referee ATS bet filter (`REF_RULE_FROM` in `scripts/lib/nfl-calls.js`) and rebuild `/nfl/referees/` with the same honest standard as NBA.
- **MLB Umpires (`data/mlb/umpires.json`, strictly OOS 2024–2026 expanding window, `n >= 25` prior):**
  - Hitters-zone Over: **`119-133-8` (`47.2%`, `-24.82u`)**.
  - Pitchers-zone Under: **`94-107-6` (`46.8%`, `-21.55u`)**.
  - Home-leaning umps `54.1%` vs road-leaning `53.0%` (+1.1% spread, noise).
  - **Monday ask for Lynold:** Apply the same honest rebuild to `/umpires/` before Opening Day 2027; never use umpire O/U or home lean as a bet filter.

### 8c. NBA Crew Expected Whistle (`expected_fta`) vs FT-Heavy Players' Points Props — **Insufficient signal; keep reference-only**
- Joined all **1,773** graded NBA points props (`data/nba/prop-proj/graded.csv`, Nov 28–Dec 19) to `data/nba/referees.json` crew stats.
- For high-usage scorers (`line >= 20.5 pts`):
  - Hot whistle crews (`shrunk fta_delta >= +1.0`): Over `2-4` (`n = 6`, mean `actual - line = -1.67` pts).
  - Cold whistle crews (`shrunk fta_delta <= -1.0`): Over `8-16` (`n = 24`, mean `actual - line = -1.21` pts).
  - Neutral whistle crews: Over `118-138` (`46.1%`).
- Because shrunk crew FTA deltas rarely clear `±1.0` FTA, the sample is tiny (`n = 30`) and hot-whistle crews did not lift star points overs. Do not add as a model input yet.

### 8d. Official Trend Calls & Trend Library — **Monitor / Hold**
- Live Official Trend Calls (`data/trends/calls/record.json`): **`1-3, -2.09u`** (tiny sample, 4 calls since Dec 15).
- Recommend keeping it strictly separated from Leo's model ledger (never blended) and requiring a walk-forward split-half check on the underlying trend library before expanding; if still negative at 25 calls, pause it.

---

## Item 9: NBA Lean Patterns (Live Dec 16–19 + Full 22-Day Graded Dataset Nov 28–Dec 19)

### Live Official Leans (Dec 16–19, `n = 155` graded: **92-63, 59.4%, +6.55u**)

| Slice | Record | Win % | Units | N |
|---|---|---:|---:|---:|
| **Rebounds UNDER (Best Lean)** | 25-10 | 71.4% | +7.88u | 35 |
| **PRA OVER (Best Lean)** | 13-4 | 76.5% | +6.69u | 17 |
| **Assists UNDER (Best Lean)** | 11-3 | 78.6% | +4.49u | 14 |
| **Points UNDER** | 7-3 | 70.0% | +2.81u | 10 |
| **Assists OVER** | 13-11 | 54.2% | -2.04u | 24 |
| **Rebounds OVER** | 6-8 | 42.9% | -3.63u | 14 |
| **PRA UNDER** | 5-8 | 38.5% | -3.84u | 13 |
| **Points OVER** | 12-16 | 42.9% | -5.81u | 28 |
| **Minutes < 20** | 0-3 | 0.0% | -3.00u | 3 |
| **Minutes 20+** | 92-60 | 60.5% | +9.55u | 152 |
| **Rank 1–2 in game** | 41-23 | 64.1% | +7.83u | 64 |
| **Rank 3 in game** | 20-12 | 62.5% | +3.51u | 32 |
| **Rank 4–5 in game** | 31-28 | 52.5% | -4.79u | 59 |
| **Home OVER** | 25-15 | 62.5% | +4.28u | 40 |
| **Home UNDER** | 24-17 | 58.5% | +0.30u | 41 |
| **Road OVER** | 19-24 | 44.2% | -9.07u | 43 |
| **Road UNDER** | 24-7 | 77.4% | +11.04u | 31 |
| **Price <= -135** | 42-22 | 65.6% | +5.55u | 64 |
| **Price -134 to -115** | 37-28 | 56.9% | +1.96u | 65 |
| **Price -114 to +100** | 11-12 | 47.8% | -2.02u | 23 |
| **Price > +100** | 2-1 | 66.7% | +1.06u | 3 |
| **Step-up player** | 36-24 | 60.0% | +3.81u | 60 |
| **Non-step-up** | 56-39 | 58.9% | +2.74u | 95 |

### Full 22-Day Graded Projection Dataset (`data/nba/prop-proj/graded.csv`, Nov 28–Dec 19, `n = 6,497`)

| Market | N | Leo MAE | Line MAE | Base Over% | All Over | All Under | Big-Gap Over | Big-Gap Under | Road Over vs Under |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **PTS** | 1,773 | 5.10 | **4.97** | 49.0% | 530-530 (50.0%) | 341-317 (51.8%) | 49-62 (44.1%) | 33-39 (45.8%) | 50.0% vs 53.1% |
| **REB** | 1,699 | **1.98** | 1.99 | 47.0% | 377-358 (51.3%) | **474-349 (57.6%)** | 38-26 (59.4%) | 40-37 (51.9%) | 49.5% vs **57.8%** |
| **AST** | 1,478 | **1.58** | 1.59 | 51.4% | **428-320 (57.2%)** | **347-272 (56.1%)** | 28-23 (54.9%) | 31-24 (56.4%) | **59.0%** vs **60.1%** |
| **PRA** | 1,547 | 6.31 | **6.13** | 47.9% | 381-425 (47.3%) | 366-339 (51.9%) | 32-34 (48.5%) | 45-42 (51.7%) | 47.6% vs 53.1% |

### Monday Recommendations (Item 9)
1. **Enforce `minutes >= 20` on official leans:** `<20 min` is `0-3 (-3.00u)` live and `22-34 (39.3%)` on rebounds in full graded data.
2. **Cap official leans at Top 3 per game (down from 5):** Ranks 1–3 are **`61-35 (63.5%, +11.34u)`** live; Ranks 4–5 are **`31-28 (52.5%, -4.79u)`**.
3. **Keep Rebounds Under (`57.6%`, n=823) and Assists Under/Over (`56–57%`, n=1,367) as the core markets.** Watch Road Overs closely — Road Unders beat Road Overs in all 4 markets across 6,497 rows.

---

## Item 10: Points Leans & Why PRA Overs Won While PRA Projections Lose to the Line

1. **Recommendation on Points leans: DROP Points Overs (or drop all Points leans) on Monday.**
   - Leo's points projection loses to the line (`5.10` vs `4.97` MAE across 1,773 players).
   - Points Overs are `50.0%` overall, **`44.1%` (`49-62`)** when Leo is `2.5+` pts above the line (classic adverse selection where the book knows a role/matchup/injury change), and **`12-16 (-5.81u)`** live.
   - Points Unders (`51.8%` overall, `45.8%` at `2.5+` gap) do not clear `-110` breakeven long-term either.
2. **Why PRA Overs went `13-4 (+6.69u)` live while Leo's PRA projection loses to the line (`6.31` vs `6.13` MAE):**
   - Across the full 22-day dataset (`n = 1,547`), **PRA Overs are `381-425 (47.3%)`** and big-gap (`>= 3.5`) PRA Overs are **`32-34 (48.5%)`**.
   - The `13-4` 4-night streak is a combination of **(a) step-up selection** (`4-0` on step-up teammates of OUT stars, where `leo-nbaprop-v3.1` role redistribution genuinely catches upside) and **(b) small-sample variance** (`9-4` on 13 non-step-up bets).
   - **Action:** Do NOT treat PRA Overs as a proven structural edge yet. Keep tracking them, or restrict PRA Overs to `step_up === true` players only on Monday.

---

## Item 11: Confirming the Over Side (`price_1` vs `price_2`)

- Tested across **all 23 `data/nba/prop-lines/*.csv` files (`6,453` line moves)**:
  - Line moves **UP** -> `price_1` implied probability **drops 2,956 times** vs rises 219 times.
  - Line moves **DOWN** -> `price_1` implied probability **rises 3,127 times** vs drops 151 times.
  - **`6,083 / 6,453 = 94.3%` consistent with `price_1 = OVER` and `price_2 = UNDER`** (the 5.7% are simultaneous steam moves where the line moves 0.5 and over money keeps pushing the juice).
- **Verdict:** `price_1 = OVER` is confirmed empirically with 94.3% directional agreement across 6,453 moves. Lean unit grading is sound. (For belt-and-suspenders, we can also log `a.type.name` / `a.outcome` on Monday if ESPN adds explicit side labels.)

---

## Item 12: NFL Lean Rule Walk-Forward Backtest (2026 Season, `data/nfl/nfl-props-graded.csv` + `odds-history-props.csv`)

Evaluated all 2026 graded NFL props with `games_played >= 3`, price `-135` to `+150`, capped at 5 per game:

| Slice | Record | Win % | Units | N |
|---|---|---:|---:|---:|
| **WR1/WR2 10–30 yd ALL** | **120-92** | **56.6%** | **+15.88u** | 212 |
| WR1/WR2 10–30 yd OVER | 91-76 | 54.5% | +6.53u | 167 |
| WR1/WR2 10–30 yd UNDER | **29-16** | **64.4%** | **+9.35u** | 45 |
| WR1 only (10–30 yd) | **72-52** | **58.1%** | **+12.18u** | 124 |
| WR2 only (10–30 yd) | 48-40 | 54.5% | +3.69u | 88 |
| WR1/WR2 10–15 yd | 52-44 | 54.2% | +2.08u | 96 |
| WR1/WR2 15–20 yd | 34-26 | 56.7% | +4.12u | 60 |
| WR1/WR2 20–30 yd | **34-22** | **60.7%** | **+9.67u** | 56 |
| **QB1 10–30 yd OVER** | 28-26 | 51.9% | **-1.33u** | 54 |
| QB1 10–20 yd OVER | 15-17 | 46.9% | -3.78u | 32 |
| QB1 20–30 yd OVER | 13-9 | 59.1% | +2.45u | 22 |
| QB1 10–30 yd UNDER *(excluded)* | 25-40 | 38.5% | -18.10u | 65 |
| **Combined Current Rule (max 5/game)** | **148-118** | **55.6%** | **+14.54u** | 266 |

### Monday Recommendations (Item 12)
1. **WR1/WR2 receiving yards (10–30 yd, either side) is genuinely strong (`120-92, 56.6%, +15.88u`)** — keep it as the backbone of NFL Official Leans!
2. **Tighten or drop QB1 passing yards overs:** `10–20 yd` QB1 overs lose money (`15-17, 46.9%, -3.78u`). Recommend raising the QB1 over floor to **20–30 yd** (`13-9, 59.1%, +2.45u`), or dropping QB1 leans entirely, after reviewing Sunday Dec 20's live results.
3. **Keep QB1 unders excluded** (`25-40, 38.5%, -18.10u` confirms Claude's exclusion).
