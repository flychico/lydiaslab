---
license: cc-by-4.0
pretty_name: Leo Graded Sports Predictions 2026 (NFL, NBA, MLB)
language:
- en
tags:
- sports
- sports-analytics
- nfl
- nba
- mlb
- forecasting
- calibration
- tabular
- time-series
- probability
task_categories:
- tabular-classification
- tabular-regression
size_categories:
- 1K<n<10K
configs:
- config_name: nfl
  data_files: leo-nfl-2026-27.csv
- config_name: nba
  data_files: leo-nba-2026-27.csv
- config_name: mlb
  data_files: leo-mlb-2026.csv
- config_name: mlb_strikeouts
  data_files: leo-mlb-2026-strikeouts.csv
---

# Leo Graded Sports Predictions 2026 (NFL, NBA, MLB)

Every pre-game win chance Leo published in 2026, frozen before the start and graded after the final, misses kept.

Leo is a sports model by New Dawn Horizon ([ndhorizon.com](https://ndhorizon.com)). Every number in this dataset was saved before the game started and graded after it ended. Nothing was rewritten after the fact, and every miss stays in. No sportsbook number is an input to the model, and no sportsbook number appears in any column.

## What is in it

1,981 graded rows in four files:

| File | Rows | Window | One row per |
|---|---|---|---|
| `leo-nfl-2026-27.csv` | 205 | Sep 20 to Dec 20, 2026 | graded NFL game |
| `leo-nba-2026-27.csv` | 344 | Oct 31 to Dec 20, 2026 | graded NBA game |
| `leo-mlb-2026.csv` | 990 | Jul 10 to Oct 28, 2026 | graded MLB game |
| `leo-mlb-2026-strikeouts.csv` | 442 | Aug 1 to Oct 28, 2026 | MLB pitcher strikeout call |

Columns include Leo's win chance for each side, Leo's projected home margin and total, the final score, Leo's official calls with their result and units, whether Leo had the right winner, a miss reason for every wrong call, and the model version. The NFL file also carries Leo's Elo, efficiency and ensemble models where they exist.

**Frozen before the start:** every row has `read_saved_utc` (when the read was saved) and `start_utc` (kickoff, tip or first pitch). In all 1,981 rows the read was saved before the start: 0 late saves.

**MLB note:** final scores (`final_away`, `final_home`) are blank on 297 games from Jul 10 to Sep 22, most of them in July, and present on every game from Sep 23. Every row has the frozen pre-game win chances and the graded `leo_right_winner`.

## Quick start

```python
from datasets import load_dataset

nfl = load_dataset("flychico/leo-graded-predictions-2026", "nfl", split="train")
nba = load_dataset("flychico/leo-graded-predictions-2026", "nba", split="train")
print(nba.to_pandas().groupby("leo_right_winner").size())
```

```python
import pandas as pd
# Parquet conversion, one file per config
df = pd.read_parquet("hf://datasets/flychico/leo-graded-predictions-2026@~parquet/nfl/train/0000.parquet")
```

```sql
-- DuckDB
SELECT game_date, away_team, home_team, leo_win_prob_home, leo_right_winner
FROM 'hf://datasets/flychico/leo-graded-predictions-2026@~parquet/nba/train/*.parquet'
ORDER BY game_date DESC
LIMIT 10;
```

Today's live, not yet graded predictions are free as CSV with a JSON schema at https://ndhorizon.com/data-feed/ (`/data/predictions/nfl.csv`, `/data/predictions/nba.csv`, `/data/ratings/nfl.csv`, `/data/ratings/nba.csv`).

## The honest record

Leo has not beaten the betting market. In these files:

| Sport | Right winner | Brier score | Log loss |
|---|---|---|---|
| NFL 2026-27 | 129 of 202 (63.9%) | 0.2197 | 0.6279 |
| NBA 2026-27 | 226 of 344 (65.7%) | 0.2202 | 0.6301 |
| MLB 2026 | 577 of 990 (58.3%) | 0.2476 | 0.6907 |

MLB strikeout calls: 223-216-3, down 31.48 units. The NFL and MLB numbers come from the starter notebook on Kaggle (linked below) run against these exact files; the NBA line was recomputed the same way after the Dec 6 refresh.

## Things to try

- Calibration: does a 65% Leo favorite win about 65% of the time? Bin the favorite's win chance and compare.
- Brier score and log loss against your own model or a public rating system on the same games.
- The miss reasons: which kinds of games Leo gets wrong (injury inputs, blowouts, overtime, plain variance).
- NFL only: Leo against its Elo, efficiency and ensemble columns (few games so far; an early read).

## Research built on this data

- NBA back-to-back, workload and timezone jet lag study (1,268 game walk-forward): https://ndhorizon.com/articles/nba-back-to-back-travel-jet-lag-study/
- NFL referee ATS trends, 2023 to 2026 (backtest, about 60 games per crew): https://ndhorizon.com/articles/nfl-referee-ats-trends-2023-2026-study/ and the live leaderboard https://ndhorizon.com/nfl/referees/
- NFL player props walk-forward study (4,274 player games): https://ndhorizon.com/articles/nfl-player-props-2026-walk-forward-study/
- How Leo builds, freezes and grades every forecast: https://ndhorizon.com/methodology/
- Full plain-text reference for AI assistants: https://ndhorizon.com/llms-full.txt

## Links

- Live daily feed with a JSON schema: https://ndhorizon.com/data-feed/
- NFL graded record: https://ndhorizon.com/nfl/results/
- NBA graded record: https://ndhorizon.com/nba/results/
- Kaggle mirror with a starter calibration notebook: https://www.kaggle.com/datasets/lynoldrivera/leo-nfl-nba-and-mlb-predictions-graded-2026
- Notebook: https://www.kaggle.com/code/lynoldrivera/leo-2026-predictions-pre-game-calibration-audit
- Free betting math calculators (no-vig, hedge, arbitrage, hold, parlay, Kelly, odds converter): https://ndhorizon.com/tools/
- Source code and frozen daily reads: https://github.com/flychico/lydiaslab

## How to cite

```bibtex
@misc{leo_ndhorizon_2026,
  author       = {Rivera, Lynold},
  title        = {Leo by New Dawn Horizon: Graded NFL, NBA and MLB Predictions},
  year         = {2026},
  howpublished = {\url{https://huggingface.co/datasets/flychico/leo-graded-predictions-2026}},
  note         = {CC BY 4.0. Live feed: https://ndhorizon.com/data-feed/}
}
```

## License and credit

CC BY 4.0. Credit "Leo by New Dawn Horizon, ndhorizon.com".

Analysis and education only, not betting advice.
