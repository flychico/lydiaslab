# NBA trend library: bugs and a full facelift (for Antigravity)

From Lynold, Tue Dec 22, 11:02pm ET: "anti gravity needs to fix this. as well, I do not see how this page going to generate us money or have members use this to find an edge. it needs a complete face lift."
Page: /nba/trends/ (the "NBA trend library: top situational spots" block, Nightly Trend Hunter). Builder: scripts/build-trend-calls.js and the trend library build that writes data/trends/nba-library.json and nba-game-trends.json.

## 1. Bugs seen on Dec 22 (fix first)
1. **A trend fired on a team that did not fit it.** "Raptors as road underdogs (Unders)" was active for Raptors at Wizards, but at the close Toronto was the road favorite (Raptors -1.5, -121, DraftKings in data/nba/picks-2026-12-22.json). The under won (211 vs 221.5), but the spot should not have been active. Likely cause: the finder matched conditions on an early line and never rechecked. Rule: conditions that depend on the line (favorite, underdog, spread size, total size) are checked against the line used for the active play, at the same read.
2. **"Active: Under null at Grizzlies".** A trend with no total is shown and cannot be graded. Rule: no line, no active play; hide it.
3. **One game, two lines.** Mavericks at Warriors showed Mavericks -2.5 on one card and -3.5 on another. Every active play for a game must use the same line read, with its time.
4. **Opposite sides in one game.** For Mavericks at Warriors, three spots took Dallas against the spread (fade Warriors on 1 day rest, road favorites with a rest edge) and two took Golden State (home underdogs after a 15+ win, underdogs after a 15+ win). Showing both sides as "positive spots" makes the page useless for picking a side. Rule: per game and market, net the spots; if they disagree, show "trends split" and no play.

Dec 22 results so far (Claude, from the scoreboard): Pistons +1.5 at Thunder W (127-117), Under 221.5 Raptors at Wizards W (211), Under 218.5 Pistons at Thunder L (244); Mavericks at Warriors final Mavericks 128, Warriors 118 (total 246, from data/nba/results.json): Fade the Warriors on 1 day rest (Mavericks -2.5) W; Road favorites with a rest edge (Mavericks -3.5) W; Mavericks on the road Unders (Under 221.5) L; Home underdogs after winning by 15+ (Warriors +2.5) L; Underdogs after a 15+ point win (Warriors +3.5) L. Dec 22 total: 4-4 across 8 spots, with the Dallas and Golden State spots in one game splitting 2-2 by construction (bug 4).

## 2. Why the page does not make money today
- **It shows how a trend did in the games used to find it.** The finder scans 1,308 combinations and keeps the 24 best by ROI. With that many tries, some 60% to 85% records appear by chance. The "12-2, 85.7%" is the search result, not evidence.
- **The one forward test is losing.** Official Trend Calls (the top spot each night, locked pregame, graded at -110) are 4-6, -2.36 units on 10 graded since Dec 15 (NBA 4-4, -0.36u; NFL 0-2), from data/trends/calls/record.json.
- **No reason to come back or pay.** Nothing says what to do tonight, how a spot did after it was found, or why a member gets more than a visitor.
- **Red cards dominate.** Half the grid is losing trends (47%, 49.7%) with no explanation of why they are shown.

## 3. The facelift: what the page should be
Goal: one place a bettor checks before tonight's games to see which situations Leo has tracked honestly, and how they did AFTER Leo found them. That is the edge we can sell: no one else publishes the forward record.

**Top of page: "Tonight's trend spots" (one line per game).**
- Per game: the strongest spot for each market (side, total), the play with the line and its read time, and Leo's own number on the same market next to it ("Trend: Under 221.5 · Leo's total: 216.4"). When the trend and Leo agree, badge "Trend + Leo agree". When they disagree, say so.
- When spots in a game conflict: "Trends split: no play".
- Ranked by forward record (below), not by backtest ROI.

**The honest record (the trust block).**
- Two numbers per trend, always side by side: "Found on" record (the backtest) and **"Since found"** record (every game after the date the finder first listed it, graded at the actual line). The since-found record is the headline; the backtest is small grey text.
- A page-level ledger: every active play the page showed, graded, with a filter by trend, market and night (reuse the /nba/leans/ tracker pattern: sortable table, CSV).
- Official Trend Calls record at the top, with the count while under 50.

**Cut the noise.**
- Show a trend only if it has at least 30 games, holds in both seasons, and the since-found record is not losing after 15+ games. Retire trends that fall below that, with a "retired" list so nothing disappears quietly.
- Losing trends get their own small "Fade watch" section only if they have a real fade case; no red cards in the main grid.
- Plain-English condition lines ("Pistons on the road as underdogs, this season and last"), no internal filter text.

**Make it a reason to sign up or pay.**
- Free: tonight's top spot per game and the full honest record.
- Members: every spot per game with the reasoning, the agree/disagree with Leo badge, alerts in the member brief when a spot and a Leo lean line up, and the morning review of how each spot did.
- Sign-up box on the page: "Get tonight's trend spots and Leo's numbers by email" (free card).
- Each trend gets its own URL (/nba/trends/<slug>/) with its full game log, so "pistons road underdog ats" style searches land on a page (SEO).

**Share card.** A dated card per night (never the plain card), headline "Tonight's trend spots", so X posts can link it.

## 4. Done means
- Bugs 1 to 4 fixed and visible on the live page for the next slate.
- Each shown trend has a since-found record; the grid is ranked by it.
- Trend plays carry the line read time and Leo's number on the same market.
- The page has the free sign-up box and a members line.
- Claude grades the first week and reports since-found records to Lynold.
