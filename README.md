# Leo by New Dawn Horizon (ND Horizon)

**Independent NFL, NBA and MLB forecasting models, open graded prediction data, walk-forward research and free betting math calculators.**

[![Website](https://img.shields.io/badge/website-ndhorizon.com-1A2535)](https://ndhorizon.com)
[![Open data: CC BY 4.0](https://img.shields.io/badge/open%20data-CC%20BY%204.0-C9A84C)](https://creativecommons.org/licenses/by/4.0/)
[![Kaggle](https://img.shields.io/badge/Kaggle-dataset-20BEFF)](https://www.kaggle.com/datasets/lynoldrivera/leo-nfl-nba-and-mlb-predictions-graded-2026)
[![Hugging Face](https://img.shields.io/badge/Hugging%20Face-dataset-FFD21E)](https://huggingface.co/datasets/flychico/leo-graded-predictions-2026)

Leo is the sports forecasting model published by **New Dawn Horizon (ND Horizon)**, founded by Lynold Rivera. Every NFL and NBA game gets a win probability, projected margin and projected total before it starts. Every number is saved before kickoff or tip, every official call is graded in public afterwards, and every miss stays on the record.

- **No market inputs.** Sportsbook lines and odds are never model inputs. They are shown beside Leo's number and used only to filter and grade calls.
- **Frozen before the start.** Each read is committed to this repository with a timestamp before the game. The last read saved before the start is the one that is graded.
- **Graded in public.** Official calls are graded at 1 unit flat at the price captured before the game, misses kept, with a written reason for each one.
- **One change at a time.** Model changes ship only after a walk-forward backtest, and live results are tracked from the day a change goes live.

Methodology: [ndhorizon.com/methodology/](https://ndhorizon.com/methodology/) · Full reference for AI assistants: [ndhorizon.com/llms-full.txt](https://ndhorizon.com/llms-full.txt)

## Free betting math calculators

No sign-up, no ads, every formula shown on the page.

| Calculator | What it answers |
|---|---|
| [No-vig odds and expected value](https://ndhorizon.com/no-vig-odds-calculator-guide/) | Fair odds once the margin is removed, and the expected value of a price against your own probability |
| [Hedge bet](https://ndhorizon.com/tools/hedge-bet-calculator/) | The stake on the other side that secures an equal (or partial) profit on an open future, parlay or live bet |
| [Arbitrage](https://ndhorizon.com/tools/arbitrage-calculator/) | Whether two-way or three-way prices sum below 100% implied, and the stake split for an equal return |
| [Hold and vig](https://ndhorizon.com/tools/hold-calculator/) | The bookmaker hold (overround) in a market and its proportional fair odds |
| [Parlay odds and hidden hold](https://ndhorizon.com/tools/parlay-odds-calculator/) | Combined payout, true fair odds and how the margin compounds per leg |
| [Kelly criterion](https://ndhorizon.com/tools/kelly-criterion-calculator/) | Full, half and quarter Kelly stake from odds and win probability |
| [Implied probability converter](https://ndhorizon.com/tools/implied-probability-converter/) | American, decimal and fractional odds to implied probability and back |

All calculators: [ndhorizon.com/tools/](https://ndhorizon.com/tools/)

## Walk-forward research studies

Each study uses only data available before each game. Backtests are labeled as backtests; live calls are graded separately on the results pages.

| Study | Headline finding |
|---|---|
| [NBA back-to-back, workload and timezone jet lag](https://ndhorizon.com/articles/nba-back-to-back-travel-jet-lag-study/) | In Leo's ridge margin model (leo-nba-v3), a back-to-back costs about 1.97 points and each timezone crossed about 0.57; 1,268 game walk-forward backtest |
| [NFL referee ATS trends, 2023 to 2026](https://ndhorizon.com/articles/nfl-referee-ats-trends-2023-2026-study/) | Four seasons of true-home results for all 18 active head referees, used only as a filter on Leo's calls; about 60 games per crew, so a small sample, graded live from Week 13 of 2026 |
| [NFL player props walk-forward study](https://ndhorizon.com/articles/nfl-player-props-2026-walk-forward-study/) | Across 4,274 player games, a player's last three games was the worst baseline at every position; shrinkage toward season and league priors cut error |

## Open data (CC BY 4.0)

| Feed | URL |
|---|---|
| Feed hub and schema | https://ndhorizon.com/data-feed/ |
| NFL predictions (CSV) | https://ndhorizon.com/data/predictions/nfl.csv |
| NBA predictions (CSV) | https://ndhorizon.com/data/predictions/nba.csv |
| NFL team ratings (CSV) | https://ndhorizon.com/data/ratings/nfl.csv |
| NBA team ratings (CSV) | https://ndhorizon.com/data/ratings/nba.csv |
| Graded 2026 history, Kaggle | https://www.kaggle.com/datasets/lynoldrivera/leo-nfl-nba-and-mlb-predictions-graded-2026 |
| Graded 2026 history, Hugging Face (Parquet) | https://huggingface.co/datasets/flychico/leo-graded-predictions-2026 |

Quick start:

```python
import pandas as pd
nfl = pd.read_csv("https://ndhorizon.com/data/predictions/nfl.csv")
nba = pd.read_csv("https://ndhorizon.com/data/predictions/nba.csv")

# Graded history from Hugging Face (configs: nfl, nba, mlb, mlb_strikeouts)
from datasets import load_dataset
graded_nfl = load_dataset("flychico/leo-graded-predictions-2026", "nfl")
```

```sql
-- DuckDB, straight from the Hugging Face Parquet conversion
SELECT game_date, away_team, home_team, leo_win_prob_home, leo_right_winner
FROM 'hf://datasets/flychico/leo-graded-predictions-2026@~parquet/nba/train/*.parquet'
ORDER BY game_date DESC
LIMIT 10;
```

## Live research hubs

- [NFL referee leaderboard and 18 crew pages](https://ndhorizon.com/nfl/referees/)
- [NFL anytime touchdowns](https://ndhorizon.com/nfl/anytime-touchdowns/) and [NFL receiving yards](https://ndhorizon.com/nfl/receiving-yards/)
- [NBA player props workbench](https://ndhorizon.com/nba/tools/player-props/) and [NBA star player pages](https://ndhorizon.com/nba/players/)
- [NFL predictions this week](https://ndhorizon.com/nfl/week/), [NFL matchups](https://ndhorizon.com/nfl/matchups/), [NBA matchups](https://ndhorizon.com/nba/matchups/)
- Graded records: [NFL](https://ndhorizon.com/nfl/results/), [NBA](https://ndhorizon.com/nba/results/), [MLB 2026](https://ndhorizon.com/results/)
- [Research articles](https://ndhorizon.com/articles/) · [About New Dawn Horizon](https://ndhorizon.com/about/) · [Free card by email](https://ndhorizon.com/membership/#free)

## How to cite

Plain text:

> Rivera, L. (2026). Leo by New Dawn Horizon: graded NFL, NBA and MLB predictions. https://ndhorizon.com. Data licensed CC BY 4.0.

BibTeX:

```bibtex
@misc{leo_ndhorizon_2026,
  author       = {Rivera, Lynold},
  title        = {Leo by New Dawn Horizon: Graded NFL, NBA and MLB Predictions},
  year         = {2026},
  howpublished = {\url{https://ndhorizon.com}},
  note         = {Open data under CC BY 4.0. Mirrors: Kaggle lynoldrivera/leo-nfl-nba-and-mlb-predictions-graded-2026; Hugging Face flychico/leo-graded-predictions-2026}
}
```

## This repository

The code behind [ndhorizon.com](https://ndhorizon.com): the models in `scripts/lib/`, the page and email writers in `scripts/`, the saved reads and grades in `data/`, and the GitHub Actions in `.github/workflows/` that gather data, publish each card and grade the results. The handoff between the people and AI agents who work on it lives in `LEO_HANDOFF.md`.

For entertainment and information. Leo's numbers are not betting advice and no model can promise outcomes. 21+. If gambling stops being fun, call 1-800-MY-RESET.
