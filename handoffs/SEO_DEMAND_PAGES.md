# Demand pages: open rows for Antigravity

Mirror of the Claude Project doc `business/SEO_DEMAND_PAGES.md` (written by the growth runner at 5:37am and 2:37pm ET). Only the template-fix (Antigravity) rows are listed. A row leaves this list after the runner sees the fix on `main` and on the live page.

Last checked: Mon Dec 21, 6:10am ET, `main` at bc7cc2b5. 8 open rows, most urgent first.

| Added | Search | Page | Perf (GSC / Sign-ups) | What a searcher sees | Source |
|---|---|---|---|---|---|
| 2026-12-21 | patriots vs chiefs prediction (tonight 8:15pm) | /nfl/matchups/chiefs-vs-patriots/, also /nfl/players/rashee-rice/ | 0 clicks, 7 impr, pos 9.3 / 0 | Leads with Rashee Rice Over 34.5 though the lean rule bars Overs in 15+ mph wind and Leo's own forecast is 21 mph (shown on the dated page only; this page has no weather box). | scripts/build-nfl-lean-picks.js line 175 reads `wind_mph`, which no NFL script writes |
| 2026-12-21 | is aaron gordon playing tonight (tonight 10:30pm) | /nba/players/aaron-gordon/ | not in GSC / 0 | "Status tonight: OUT (Traded to the Clippers)"; he is expected to debut tonight | scripts/build-nba-player-pages.js `loadInjuriesAndMoves()` line 192: the `traded: true` row overwrites the real LAC row |
| 2026-12-21 | "<team> vs <team> prediction" (NFL) | /nfl/matchups/<pair>/ (group; seen on colts-vs-titans, lions-vs-vikings, chiefs-vs-patriots and 5 more) | 5 clicks, 175 impr across 18 pages / 2 sign-ups | "sits outside Leo's official spread-call band, so Leo passes" | scripts/render-nfl-matchup-pages.js line 1865 |
| 2026-12-21 | nfl receiving yards props | /nfl/receiving-yards/ | not in GSC top pages / 0 | "Rule Gate 10 to 30 yds, -135 to +150, no Q/Rest or 15+ mph wind Overs"; "Official Call" tag beside Rice; card line 34.5, table line 35.5 | scripts/build-nfl-rec-page.js lines 219, 248, 353, 430; the link text "Receiving Yards Props & Official Calls" in scripts/build-nfl-td-page.js line 982 |
| 2026-12-21 | "<player> props tonight" | /nba/players/<slug>/ (seen on dejounte-murray, mikal-bridges) | not in GSC / 0 | Murray: "rebounds line 3.5 (Leo 4.0, Over lean)" beside "Leo's Lean: UNDER 4.5 REB". Use the lean's own line for its market. | scripts/build-nba-player-pages.js line 415 |
| 2026-12-21 | nfl predictions / nfl picks | /nfl/results/, /nfl/scoreboard/, /nfl/previews/ | results: 0 clicks, 2 impr, pos 9.0; the others not in GSC top pages / 0 | "KC -610, past -230", "too far from the line", "PASS"; results also prints "Pass: spread (Ref favors Home)" | scripts/lib/nfl-calls.js lines 116, 151 (`short` text); nfl/previews/index.html |
| 2026-12-21 | nba picks / nba player props | /nba/previews/, /nba/results/, /nba/tools/player-props/ | not in GSC top pages / 0 | A sportsbook is named ("DK Line" and the full name) | nba/previews/index.html lines 20 to 28, 143 to 151, 294; nba/tools/player-props/index.html lines 367, 3541, 4290 |
| 2026-12-21 | leo membership | /membership/ | not in GSC top pages / 1 sign-up (Nov 30) | "NBA Official Prop Calls 22-21 (-2.10u)" in the saved page; the leans record since Dec 16 is 106-79 | membership/index.html lines 130 to 132, 276 |
