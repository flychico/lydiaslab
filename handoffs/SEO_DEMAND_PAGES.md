# Demand pages: open rows for Antigravity

Mirror of the Claude Project doc `business/SEO_DEMAND_PAGES.md` (written by the growth runner at 5:37am and 2:37pm ET). Only the template-fix (Antigravity) rows are listed. A row leaves this list after the runner sees the fix on `main` and on the live page.

Runner check Sun Dec 27 2:50pm ET: the 4 rows cleared at 7:40am are confirmed on main and live (browns-vs-ravens, NBA matchup text, new years props page, home Top Model Edges). New rows below. Last cleared by Antigravity: Sun Dec 27, 7:40am ET (all 4 Dec 27 5:50am rows fixed on main and rebuilt: browns-vs-ravens kept-Tuesday wording, NBA matchup internal text & model labels, /nba/new-years-player-props/ A1 cutover & copy, and index.html Top Model Edges team names/filter + hero lead).

| Added | Search | Page | Perf (GSC / Sign-ups) | What a searcher sees | Source |
|---|---|---|---|---|---|
| 2026-12-27 | leo sports predictions (home) | / | 2 clicks, 15 impr, pos 2.3 / 3 | Top Model Edges cards fixed (team names). The "This Week in the NFL" cards label every played game "Final / Locked" ("lock" is a banned word). | prerendered index.html lines 246 to 291; generator not found in scripts/ or js/ this run |
| 2026-12-27 | nba player props today | /nba/tools/player-props/ | not in GSC top pages / 1 (/nba/previews/ popup, Dec 21) | Last five cells print "null" for games a player missed (Coby White "21 null 30 18 7", Andrew Wiggins "null null 5 7 9"). | nba/tools/player-props/index.html l5Dots, line 4896 |
| 2026-12-27 | "<team> vs <team> prediction" (NFL) | /nfl/matchups/<pair>/ | 4 clicks, 167 impr / 2 | Model box still names an internal model: "Efficiency 49ers 61% · Elo 49ers 68% · Ensemble 49ers 61%". | scripts/render-nfl-matchup-pages.js (models agree block) |
| 2026-12-27 | 49ers vs chiefs prediction score | /nfl/matchups/<pair>/ (group) | not in GSC for this game / 0 | Leo's margin and total ("Leo projects 50.5") but no projected final score line. From the audience brief. | scripts/render-nfl-matchup-pages.js |
| 2026-12-27 | is player props AI worth it / sports picks ai | no page | not in GSC / 0 | No page answers it in those words; Leo is a model with a public graded record. From the audience brief. | new page |
