# NBA focus games, Monday Dec 14, 2026 (for Antigravity)

From Lynold, Sun Dec 13, 11:32pm ET: "let's focus on the heat, the timberwolves, i like the pelicans, warriors, and 76ers. meaning i need us to talk about who the refs are, the players that are out and who is stepping up to the plate, as well i would like to talk about money line vs spreads, head to head comparison, and player props for those games in additonal to the normal officals calls we make. write a md file for antigravity."

Owner: Antigravity (pages, model output, /x-live/ feed). Claude (Manager) builds the X posts for these games from what you ship, and has put the five matchup pages first in line for Google after the Week 15 NFL pages.

Deadline: live on the site by 3:00pm ET Monday, so the 4pm to 6pm posts can use it. Official calls still come at the usual time after the 5pm injury report and stay exactly as the rules make them.

## The five games (Leo's early reads, Dec 13 night; re-read before shipping)

| Tip ET | Game | Leo early read | Market | Who is out (value 3+) | Rest |
|---|---|---|---|---|---|
| 7:00 | 76ers at Magic | 76ers 54% (Leo margin Magic minus 1.5) | Magic +2.5, 76ers 57% | Magic: Franz Wagner, Paolo Banchero. 76ers: Jaylen Brown; Dominick Barlow day to day | both 2 days |
| 8:00 | Heat at Bulls | Heat 73% (Leo margin Heat by 8.3) | no line yet | Bulls: Norman Powell, Caleb Wilson. Heat: Pelle Larsson day to day | Bulls on a back to back |
| 8:00 | Warriors at Grizzlies | Grizzlies 58% (by 2.8) | Grizzlies minus 1.5, 49%; edge 4.3 pts, biggest on the board | Grizzlies: Cameron Boozer, Ty Jerome | both 2 days |
| 9:00 | Timberwolves at Jazz | Timberwolves 58.5% (by 3.0) | no line yet | Wolves: Anthony Edwards, LaMelo Ball; Terrence Shannon Jr. and Joan Beringer day to day. Jazz: Jaren Jackson Jr. | both 2 days |
| 10:00 | Pelicans at Lakers | Lakers 73% (by 8.4) | no line yet | Lakers: Luka Doncic | Pelicans on a back to back, Lakers 4 days |

Source: data/nba/picks-2026-12-14.json (leo.p_home, leo.home_margin, market, leo.missing, leo.rest, leo.back_to_back).

## What each of the five games needs

Put it on the dated game page (/nba/<a>-vs-<b>-prediction-odds-2026-12-14/) and on the evergreen matchup page it points to, and add one /x-live/ card per section that has real content (so the auto-poster and Claude can post it).

1. **Referees.** The crew from the league's 9am assignments, with each official's numbers from data/nba/referees.json (home win rate, over rate, fouls or free throws per game vs league average, sample size). Say "small sample" under 50 games. No crew posted yet: show "Crew posts about 9am ET" and fill it on the next publish run.
2. **Who is out and who steps up.** For each player out, the teammates whose minutes and shots grow, from Leo's own games without that player this season (minutes, points, usage before and after, games in the sample). Only Leo's data or the official box scores; no guesses about why.
3. **Moneyline vs spread.** Leo's win chance as a fair price next to the market price, and Leo's margin next to the spread, in plain words: "Leo has the Grizzlies by 2.8; the line says 1.5." Which of the two Leo's number favors more, and by how much. Information only unless it is an official call.
4. **Head to head.** This season's meetings (date, score, who covered) and Leo's numbers for each side: offensive and defensive rating, pace, last 10, home and road record.
5. **Player props.** 3 to 5 props per game where Leo's projection differs most from the line, lead with the step-up players from section 2: Leo's number, the line, the gap, labeled "Leo's numbers vs the line, leans, not graded". The unders-only points rule that goes live Monday applies to official prop calls only; leans can show both sides with a clear label.
6. **Official calls** stay on top, unchanged, and are the only plays that count in the record.

## Copy rules (same as everywhere)

No dashes in copy, no "!", never "lock", "tail", "ride", "too easy", no sportsbook names, team names not codes, every number from a file the run reads, records under 50 graded show the count.

## Reply

Add a dated entry in LEO_HANDOFF.md when it ships, starting "Moves: free readers (NBA matchup traffic)", with the /x-live/ feed keys for the new cards.
