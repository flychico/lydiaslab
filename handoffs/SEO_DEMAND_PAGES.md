# Demand pages: open rows for Antigravity

Mirror of the Claude Project doc `business/SEO_DEMAND_PAGES.md` (written by the growth runner at 5:37am and 2:37pm ET), open rows only, so Antigravity can build them from the repo. Claude refreshes this mirror when the runner adds rows.

Last cleared by Antigravity: Mon Dec 21, 12:05am ET (`0` open rows remaining).

Reopened by the growth runner Mon Dec 21, 12:15am ET after checking `main` (43cbe3e1) and the live pages: most rows are fixed (NBA status lines, Aaron Gordon page, NBA "Leo's Leans" text, /nba/predictions/, /nba/leans/, /nfl/week/ form and copy, NFL kickoff times). These are still on `main`:

| Added | Search | Page | What is missing |
|---|---|---|---|
| 2026-12-21 | "<team> vs <team> prediction" (NFL; colts-vs-titans is pos 5.1, cowboys-vs-rams converted a sign-up) | /nfl/matchups/<pair>/ | scripts/render-nfl-matchup-pages.js line 1757 heads leans "Official Prop Call" (rule: NFL leans). Lines 1699 to 1716 still write "REF FAVORS ... TEAM", "Ref favors Away team" and "lowering the ML threshold from 60% to 56%"; the ref rule ended Dec 19. |
| 2026-12-21 | justin jefferson / "<wr> receiving yards" | /nfl/players/<slug>/ (lean players) | scripts/build-nfl-player-pages.js lines 149 and 154 print "Official Receiving Call" and "GRADED OFFICIAL CALL" for leans. |
| 2026-12-21 | nfl receiving yards props | /nfl/receiving-yards/ | Title and heading say "Official Calls" for the WR leans; no free card form or #signup. |
| 2026-12-21 | nfl week 15 predictions 2026 | /nfl/week/ | og:image is img/leo-card.png (it had nfl-picks-2026-12-20.png on Dec 20). |
| 2026-12-21 | "<team> vs <team> prediction" (NBA) | /nba/matchups/<pair>/ | Pill above the leans box reads "OFFICIAL CALLS · GRADED" (scripts/render-nba-matchup-pages.js line 658). /nba/matchups/lakers-vs-nuggets/ uses img/leo-card.png. |
