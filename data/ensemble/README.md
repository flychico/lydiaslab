# MLB secondary models and ensemble (from 2027)

Built 2026-11-28. Nothing here is written while `data/mlb-offseason.json` exists or for any season before 2027.

| File | Written by | What it holds |
|---|---|---|
| `mlb-seed-<season>.json` | `scripts/build-mlb-ensemble-seed.js` | Last season: end Elo by team id, team runs and wOBA-style rate, league environment, every pitcher's season line |
| `mlb-<season>-reads.json` | `scripts/lib/mlb-ensemble-live.js` (inside `generate-member-lab.js`) | Per game, the last pre-game read captured before scheduled first pitch. Never replaced after first pitch |
| `mlb-<season>-elo.json` | `scripts/grade-mlb-ensemble.js` | Team Elo after every final, and which games were applied |
| `mlb-<season>-graded.json` | `scripts/grade-mlb-ensemble.js` | Per game grades for Leo (single), Elo model, Efficiency model and the ensemble, plus the summary and the "early read, N of 50" label |

Fields saved with each pre-game read (`row.ensemble_read` in the member brief, and each entry in `mlb-<season>-reads.json`):
`version, captured_utc, start_utc, home_team, away_team, home_team_id, away_team_id, home_sp_id, away_sp_id, single_home_prob, single_home_margin, elo_home_prob, elo_home_margin, elo_home_rating, elo_away_rating, sp_runs9_home, sp_runs9_away, eff_home_prob, eff_home_margin, eff_proj_home_runs, eff_proj_away_runs, ens_home_prob, ens_home_margin, ens_models_used, ens_pick_team, ens_pick_prob, ens_label`.

Official card moneyline entries gain `ensemble: { prob, pick_team, models_used, label }` (prob is for the team Leo picked).

The walk-forward backtest is `data/backtests/mlb-ensemble-2021-2025.json` (`scripts/backtest-mlb-ensemble.js`).
