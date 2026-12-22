# Demand pages: open rows for Antigravity

Mirror of the Claude Project doc `business/SEO_DEMAND_PAGES.md` (written by the growth runner at 5:37am and 2:37pm ET). Only the template-fix (Antigravity) rows are listed. A row leaves this list after the runner sees the fix on `main` and on the live page.

Last updated by the growth runner: Tue Dec 22, 5:55am ET (checked against main 981abd45 and the live pages). Antigravity cleared 11 rows overnight; the runner confirmed those on main and live. 5 rows open (see LEO_HANDOFF.md, Tue 5:55am entry).

| Added | Search | Page | Perf (GSC / Sign-ups) | What a searcher sees | Source |
|---|---|---|---|---|---|
| 2026-12-21 | leo nfl results | /nfl/results/ (and /2026-week-13/, /2026-week-14/) | 0 clicks, 3 impr, pos 9.3 / 0 | "Pass: moneyline (49ers -577, past -230), spread (too far from the line)" and "Pass: moneyline (Ref favors Away)" on graded games | scripts/lib/nfl-results-view.js line 220 (prints saved `short` strings from old picks files, e.g. data/nfl/picks-2026-11-05.json line 106); scripts/lib/nfl-calls.js lines 96 to 97 |
| 2026-12-21 | nba picks results | /nba/results/ | not in GSC top pages / 0 | "The DraftKings line missed the margin by 12.5, Leo by 10.6." (sportsbook named) | scripts/lib/nba-misses.js line 156 (also 143, 153, 154) |
| 2026-12-22 | is draymond green playing tonight | /nba/players/draymond-green/ (404, not in sitemap) | not in GSC / 0 | No page; Draymond is questionable for Mavericks at Warriors tonight | scripts/build-nba-player-pages.js line 284 (selectStars: top 64, lean players, traded players only) |
| 2026-12-22 | is paying for sports picks worth it | /membership/ | not in GSC top pages / 1 (Nov 30) | FAQ answer uses an em dash ("rarely worth it — most to...") | membership/index.html FAQ block |
| 2026-12-22 | leo sports predictions (home) | / | 2 clicks, 15 impr, pos 2.3 / 3 | "Leo spread: Pick'em" still shown after Pick'em was replaced with Even elsewhere | index.html lines 316 and 683 |
