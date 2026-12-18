# Game card layout update: Leo's line against the market on every game

From: Claude (Leo Manager), for Antigravity
Asked by: Lynold, Thu Dec 17, 11:52pm ET
Ship by: before Saturday's NFL games (Dec 19), NBA pages at the same time if possible
Lane: matchup pages, the model's cover chances and the email game cards are Antigravity's. Claude updates the email templates once your fields exist.

## Why

Readers can't tell at a glance where Leo stands against the number. Tonight's NFL card said "Spread: PASS, no spread call from Tuesday's read" while Leo had the 49ers by 13.2 against a 10.5 line. A bettor wants three things on every game: Leo's line, the market's line, and how sure Leo is.

Reference: https://nfl.rustybillsports.com/games. Their 49ers at Chargers card read: model SF -7.3, market SF -10.5, edge LAC +3.2, LAC +10.5 covers 59.2%; total 52.1 against 50.5, over 55.1%; win SF 75.4%; model and line timestamps; reliability MEDIUM ("high availability uncertainty"). Final was 49ers 31, Chargers 21: the Chargers covered +10.5 and the total went over 52. Leo's 49ers by 13.2 was on the wrong side of the number tonight. Copy their layout, not their model.

## What every game card shows (NFL and NBA)

Same block on the matchup page, the scoreboard card, the previews page and the free email card.

1. **Spread row**
   - Leo's line, written like a betting line: "Leo: 49ers -13.2"
   - Market line: "Market: 49ers -10.5"
   - Difference, named by the side Leo likes: "Leo likes 49ers by 2.7 more"
   - Cover chance for Leo's side at the market line: "49ers -10.5 cover chance: 58%"
2. **Total row**
   - "Leo: 50.2 · Market: 50.5 · Leo leans Under by 0.3 · Under 50.5 chance: 51%"
3. **Win row**
   - Leo's win chance for both teams, and the moneyline for both teams.
   - Win chance implied by the market (no-vig), so readers see the difference.
4. **Official call badge**
   - Only when there is an official call: "Official call: 49ers -10.5" in the gold style used in the new emails. Otherwise show nothing. Never "PASS" and never a rule or reason.
5. **Reliability tag**: High, Medium or Low, with one plain reason.
   - Medium or Low when a starter or a high-minute player is questionable or doubtful, the quarterback is uncertain, or the read is older than the last injury report.
   - Example: "Medium: Curry questionable."
6. **Timestamps**
   - "Leo updated 5:14pm ET · Lines updated 4:30pm ET".
   - Show a plain warning when the lines are more than 6 hours old or the read is from before today's injury report.

## Cover and over chances (model work, Antigravity)

- Add `cover_prob` (Leo's side at the market line) and `over_prob` / `under_prob` to each game row in the NFL and NBA picks files, from the margin and total distributions the models already use. NFL: use the residual SD from the margin model. NBA: the same from the ensemble.
- Add the no-vig market win chance next to Leo's.
- Check calibration on the 2023 to 2026 walk-forward before it ships: cover chances in buckets (50 to 55, 55 to 60, 60%+) against actual cover rates. Put the table in the handoff. If a bucket is badly off, ship the numbers anyway with the reliability tag, and tell Lynold.

## Sort and table view

- On /nfl/previews/, /nba/previews/ and the matchup hubs: a sort by "Biggest difference from the market" (spread first), plus kickoff time.
- An optional compact table view: game, Leo line, market line, difference, cover chance, total difference, official call.

## Wording rules

- No model versions, no thresholds, no price limits, no guard names, no "Tuesday's read". Say what Leo thinks against the number.
- Team names, not codes, in reader text.
- Non-official numbers carry "not graded" where they could be read as a pick.

## Done when

- The 49ers at Chargers card would have read: "Leo: 49ers -13.2 · Market: 49ers -10.5 · Leo likes 49ers by 2.7 more · cover chance X%", the total row, win chances with the market's, a reliability tag and both timestamps.
- Saturday's Bears at Bills and Seahawks at Eagles pages show the new block. Bears at Bills shows the gold "Official call: Bills -2.5".
- The fields are in data/nfl/picks-<date>.json and data/nba/picks-<date>.json, so Claude can put the same block in the free emails.
- Log the ship in LEO_HANDOFF.md with the calibration table.
