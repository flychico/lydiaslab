# Leo Trends: foundation

Lynold, 2026-12-14: "there is this website called trendscenter which does a really good job at identifying trends / past performances on sports like ours and lets its user back test different trends and help them make educated bets. i would love to replicate. build out the foundation for us to build and start building."

This file is the plan both Claude (Manager) and Antigravity follow for Leo Trends. Read it before touching anything under `data/trends/`, `js/trends.js`, `css/trends.css` or `*/trends/`.

## What we are building

A free trends and backtest tool, the way TrendsCenter does it, built on Leo's own open data and Leo's brand:

1. **Build a trend:** pick a market (spread, moneyline, over, under), stack conditions, see the record, win rate, units, ROI, last 10, streak, every season and every game.
2. **Today's matches:** every trend shows which upcoming games fit it.
3. **Trend library:** pre-built trends with the biggest records, refreshed every day.
4. **Share:** every trend is a link (filters live in the URL), with a share to X button.
5. **Later:** saved trends and email alerts for free readers, Leo layer (how Leo's own calls did in that spot), NBA, player prop trends, and one static page per strong trend for search.

What makes ours different from TrendsCenter: it is free, it shows every game behind a record, it is honest about luck and sample size, and it sits next to Leo's model calls that are graded in public. Trends are the hook; the free card is the ask.

## Rules (both of us)

- **Past results, not predictions.** Every result shows that line. Leo never uses trends in its calls, and trends never feed a model. Model and call rules stay in Antigravity's lane and change only on Mondays with Lynold's yes.
- **Show the sample.** Under 50 decided games gets the small sample warning. The library prints how many combinations were searched and why some records far from 50% are luck.
- **Units:** spread and totals at -110 (win +0.909, loss -1, push 0). Moneyline at the closing moneyline. Lines are nflverse closing lines.
- **Copy rules apply:** no dashes as punctuation, no "!", no sportsbook names, never "lock", "tail", "ride", "too easy", team names not codes.
- **Sign-up first:** every trends page carries the free card sign-up in the first two phone screens, plus the site-wide bar.

## The two pages are one layout (Lynold, Dec 27). Owner: Claude

- `/nfl/trends/` and `/nba/trends/` are both written by `scripts/build-trends-hub.js`. Never edit their HTML by hand. Rules are in `scripts/lib/trend-hub.js`, filters and the graded list in `js/trends-hub.js`, styles in `css/trends-hub.css`. `scripts/test/test-trends-hub.js` fails if the two pages drift apart.
- Order: games, free card sign-up, build your own, records since found, the agree test, daily trend call, questions. Every game card shows the line, Leo's number, one status and each team's record against the spread.
- Similar trends on the same side count once. An NFL trend under 50% is shown for the other side. Team records are background and never set the status.
- Files: `<sport>-hub.json` (games, trends, graded list), `nfl-registry.json` (when each NFL trend was found; tracking starts Dec 27, no back filling), `<sport>-agree.json` ("Leo and the trend agree", from zero on Dec 27, Leo at least 1 point from the line, saved before the start, 200 graded before it means anything). The agree test never goes in posts, emails, feeds, official records or the Lab without Lynold's yes.
- Never delete the registry or agree files: they cannot be rebuilt.

## Phase 1 (live Dec 14): NFL explorer. Owner: Claude

- `scripts/build-trends-nfl.js` reads nflverse `games.csv` (2000 to now) and writes:
  - `data/trends/nfl-games.json`: two rows per game, one from each team's side, stored by column (about 1.9 MB, 300 KB gzipped). Columns: `gid s w post d wd pt tm op ha pf pa sl ml tl rst ors dv rf tf tp wn ref qb co pW pA pM pH pO stk astk wp ap gp oW oA owp`. `sl` is that team's spread (negative = favored). `p*` fields are the team's state before the game (last result, last ATS, last margin, last venue, last total, streaks, win % and ATS % so far). Upcoming games have null `pf`/`pa`. `ref`, `qb`, `co` index into `dict`.
  - `data/trends/nfl-library.json`: the 40 strongest spread trends of the last 10 regular seasons (venue x role x situation, at least 60 games), each with upcoming games that fit.
- `.github/workflows/trends-refresh.yml` rebuilds both at 2:17am and 11:47am ET.
- `/nfl/trends/` page: `js/trends.js` (filter engine runs in the browser), `css/trends.css`. 35 conditions: seasons, season type, team, opponent, home/road/neutral, favorite/underdog, spread, total and moneyline ranges, last game result, ATS, venue, margin and total, win and losing streaks, win % before the game, opponent's last game, bye, short week, rest edge, division, prime time, day, week, roof, surface, temperature, wind.
- Added to the NFL menu, sitemap and llms.txt. GA4 events: `trend_market`, `trend_share`, `trend_library_open`.

**Move to Phase 2 when** the page is indexed and `/nfl/trends/` has 50+ sessions in a week, or Lynold says go.

## Phase 2: reach and capture. Owner: Claude for pages and data, Antigravity for the funnel

- One static page per library trend (`/nfl/trends/<slug>/`), prerendered with the record, season chart, games and upcoming fits, plus FAQ schema. These are the search pages ("nfl home underdogs after a loss ats").
- "Trends for this game" block on every NFL matchup page: the 3 strongest library trends that fit the game, linking to the explorer. (Antigravity places it in the matchup template; Claude supplies a `data/trends/nfl-game-trends.json` keyed by game id.)
- Saved trends and alerts for free readers: "Email me when a game fits this trend". Needs a `trend` list in the sign-up worker (Claude) and a weekly alert email (Claude).
- X: one trend post a day from the library on NFL days (storyline poster picks it up from `nfl-library.json`).

## Phase 3: Leo layer and NBA

- Leo layer: for 2026 on, add Leo's frozen call per game (side, win chance, official or not) to the rows so a trend can show "Leo's calls in this spot". Data only, from published files. Antigravity owns which fields are official.
- NBA: `scripts/build-trends-nba.js` from `data/nba/lines-2026.jsonl`, `lines-2027.jsonl`, results and back to back flags; `/nba/trends/`. Needs older NBA lines for depth (find a free source first).
- Player prop trends (touchdowns, receiving yards) from Leo's graded prop logs.
- Referee trends merge: the referee pages become trend presets.

## Who does what

| Piece | Owner |
|---|---|
| Trends data builders, workflows, explorer page, static trend pages, alerts, X trend posts | Claude (Manager) |
| Matchup page block placement, sign-up funnel on trends pages, member upsell, model fields for the Leo layer | Antigravity |
| Approving new phases, anything that costs money | Lynold |
