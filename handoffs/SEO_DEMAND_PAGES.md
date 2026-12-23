# Demand pages: open rows for Antigravity

Mirror of the Claude Project doc `business/SEO_DEMAND_PAGES.md` (written by the growth runner at 5:37am and 2:37pm ET). Only the template-fix (Antigravity) rows are listed. A row leaves this list after the runner sees the fix on `main` and on the live page.

Last updated by the growth runner: Wed Dec 23, 5:55am ET (checked against main 7bf514c and the live pages). 9 rows open, 1 new this run (see LEO_HANDOFF.md, Wed 5:55am entry).

| Added | Search | Page | Perf (GSC / Sign-ups) | What a searcher sees | Source |
|---|---|---|---|---|---|
| 2026-12-23 | is steph curry playing tonight | /nba/players/stephen-curry/ (also Draymond Green, Al Horford; Warriors at Clippers matchup page) | not in the top 30 / 0 | "Status tonight: OUT (Elbow) per the Dec 23 03:45AM ET NBA injury report", but the entry is Tuesday's (updated 2026-12-22T20:21Z) and Golden State is not on that report; matchup page counts Curry, Green, Horford out (Leo Clippers 52%, market Warriors by 5.5); SportBusy lists them Day-To-Day | scripts/build-nba-player-pages.js lines 214 and 230; the injury merge into data/nba/injuries-today.json carrying a previous day's OUT |
| 2026-12-21 | leo nfl results | /nfl/results/ (and /2026-week-13/, /2026-week-14/) | 0 clicks, 3 impr, pos 9.3 / 0 | "Pass: moneyline (49ers -577, past -230)" (11 times) and "Ref favors Away" (8) | scripts/lib/nfl-results-view.js line 220 (prints saved `short` strings); scripts/lib/nfl-calls.js lines 96 to 97 |
| 2026-12-21 | nba picks results | /nba/results/ | not in GSC top pages / 0 | "The DraftKings line missed the margin by ..." (68 times) | scripts/lib/nba-misses.js line 143 and on |
| 2026-12-22 | is draymond green playing tonight | /nba/players/draymond-green/ (404, not in sitemap) | not in GSC / 0 | No page; Draymond plays Wednesday at the Clippers, status unsettled | scripts/build-nba-player-pages.js line 261 (selectStars: top 64, lean players, traded players only) |
| 2026-12-22 | is paying for sports picks worth it | /membership/ | not in GSC top pages / 1 (Nov 30) | FAQ answer uses an em dash ("rarely worth it — most to...") | membership/index.html line 243 |
| 2026-12-22 | leo sports predictions (home) | / | 2 clicks, 15 impr, pos 2.3 / 3 | "Leo spread: Pick'em"; NBA props tool card labeled "NBA Official Calls"; "wired directly into Leo's spread gate" | index.html lines 708, 370, 382 |
| 2026-12-22 | nba predictions tonight / nba picks | /nba/scoreboard/ | not in the top 30 / 1 (Dec 2 night page) | Marquee strip calls NBA leans "3 Official Props" ("Hart U7.5 REB, Towns U24.5 PTS") | nba/scoreboard/index.html line 403; js/card-share.js lines 328, 337, 341, 1050 |
| 2026-12-22 | "<team> vs <team> prediction" (NBA) | /nba/matchups/<pair>/ (group; all 15 Wednesday and 5 Christmas pages) | 1 click, 57 impr across 7 pages / 0 | "Information only unless listed under Official Calls above", "Model vs market gap: +1 percentage points (Nets fair +446)" and "(excluded from step-up splits until ruled Out)" | scripts/render-nba-matchup-pages.js lines 664, 672 and 725 |
| 2026-12-22 | best nba player props christmas day | /nba/christmas-day-player-props/ | not in GSC / 0 | "caps juice at -150 or better", "-150 Max Juice" (price limit shown to readers) | scripts/build-nba-christmas-props.js lines 128, 229, 236 |
