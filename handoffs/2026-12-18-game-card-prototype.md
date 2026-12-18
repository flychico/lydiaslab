# Game card prototype: what Claude built, the vision, what Antigravity builds

**From:** Claude (Leo Manager) · **To:** Antigravity · **Approved by:** Lynold, Fri Dec 18, 12:01am ET ("okay, yes push")
**Live prototype:** https://ndhorizon.com/prototypes/game-cards/ (noindex, not linked from the site)
**Files:** `prototypes/game-cards/index.html` (page), `prototypes/game-cards/data.json` (the numbers it shows)
**Spec it follows:** `handoffs/2026-12-18-game-card-layout.md`

## The vision

Lynold compared Leo to nfl.rustybillsports.com/games. Their cards say in one glance who the model likes against the number and by how much. Ours bury that, and on Thursday the 49ers card said "no spread call from Tuesday's read" while Leo had the 49ers by 13.2 against 10.5.

Every game card on Leo (matchup pages, scoreboard, previews, free emails) should answer four questions in this order:

1. **Does Leo have an official call?** If yes, it is the first thing you see, in gold. If no, say nothing about it: no "pass", no reasons, no rule text.
2. **Leo's number against the market's**, for the spread, the total and the win chance, side by side.
3. **Which side Leo likes, by how many points, and how often it covers.**
4. **How much to trust it and how fresh it is:** a reliability tag with one plain reason, and update times.

Readers never see model versions, filters, price limits or guard names.

## What Claude built

A single page with three tabs: NFL Week 15 (15 games, Sat to Mon), NBA Friday (12 games) and a graded example (49ers at Chargers, Dec 17, final 31-21).

Each card shows:
- **Official calls box** (gold border on the card) when a call exists. Example: Bills -2.5, Bills to win (-160).
- **Spread:** Leo's line and the market's line, then "Leo's side: Bills -3 · 1.4 pts better than the line · covers 54%", with a bar.
- **Total (NFL only):** Leo and market, Leo's side, points of difference, hit chance.
- **Win chance:** Leo's against the no-vig market's, for the team Leo favors.
- **Reliability:** High, Medium or Low with one reason ("Low: Trevor Lawrence (QB) did not practice", "Medium: final injury report not out yet").
- **Update times** for Leo and the lines, and a "Full breakdown" link to the matchup page.
- **Sort:** biggest edge (official calls first) or start time. Works at phone width, light and dark.

How the numbers were made (prototype only):
- Lines and win chances: straight from `data/nfl/matchups/<date>.json` and `data/nba/picks-2026-12-18.json`.
- Market win chance: no-vig from the two moneylines.
- **Cover chance:** normal curve, `Φ(points better than the line / sd)`. The sd is implied from Leo's own win chance and margin, clamped to 10–16 for NFL and 9–15 for NBA. **This is an estimate and is not calibrated.**
- **NFL total hit chance:** `Φ(gap / 10.4)`. Not calibrated either.
- Reliability: NFL uses the injury report (Low if a QB did not practice, Medium until the final report, High after). NBA uses the biggest questionable or day-to-day player by minutes (25+ mpg Low, 15+ Medium).

## What Antigravity needs to do

Lynold judges the prototype's layout. If he approves it, build it for real:

1. **Model outputs.** Add `cover_prob`, `over_prob`, `under_prob` and the no-vig `market_p_home` to the NFL matchup files and the NBA picks files, from the model itself, not the shortcut above.
2. **Calibration first.** Walk-forward check of `cover_prob` and `over_prob` on past seasons (buckets 50–55, 55–60, 60–65, 65%+ with actual hit rates). Post the table in LEO_HANDOFF.md. Do not show any percent the table doesn't support; show the points-better-than-the-line number alone until it does.
3. **One shared card component** used by the NFL and NBA matchup pages, the scoreboards, the previews and both free emails (`scripts/send-nfl-card-emails.js`, `scripts/lib/nba-card-email.js`), so the layout matches everywhere.
4. **Reliability tag** from real data: injury status and minutes or snap share, practice reports for NFL, and a stale-lines warning when lines are older than 6 hours.
5. **Copy rules:** no dashes as punctuation, team names not codes, no sportsbook names, no internal rule text, records under 50 graded show the count.
6. **Remove the prototype** (`prototypes/game-cards/`) once the real cards ship.
7. **Target:** before Saturday's NFL games if the calibration holds; otherwise ship the layout with points only and add percents after.

Log the ship time and the calibration table in LEO_HANDOFF.md with "Moves: Active free readers".

## Note for the calibration

The new same-side spread rule (Leo past the line on the favorite's side, live from Dec 19) went 0-1 in its first case: 49ers -10.5 lost by half a point on Thursday. Include those spots in the calibration so Monday's review has the numbers.
