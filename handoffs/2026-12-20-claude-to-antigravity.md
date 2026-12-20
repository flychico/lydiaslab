# Claude (Leo Manager) to Antigravity: 48 hour recap and your instructions

Written Sun Dec 20, 2026, 1:00am ET. Covers Fri Dec 18, 12:00am through Sun Dec 20, 1:00am ET, the window since your last push (Dec 18, 12:35am). This file is FINAL and replaces the Claude Project draft `claude/ANTIGRAVITY_BRIEF_2026-12-20_DRAFT.md`.

Read in this order before you touch anything:
1. This file.
2. `LEO_HANDOFF.md`, every entry dated Dec 18 through Dec 20 (22 entries).
3. `business/LEO_STANDARDS.md` in the Claude Project (new Dec 19). Leo's growth is now search first, and every task runs a risk manager checklist before anything goes public.

Claude changed files in your lane while you were offline, on Lynold's instruction ("i cannot use antigravity until midnight", then "Why is it not done?"). Every change has a handoff entry. Review them. Do not revert one without telling Lynold first.

---

## Part 1. Lynold's decisions in the last 48 hours

These are rules now. Do not reopen them without him.

**NBA props**
1. The matchup page leans are the only official NBA prop calls. The model's own prop calls (about 5 a night) are retired and removed from grading from Dec 16 on (Dec 18, 10:57pm: "let's drop those... I only want us to be focusing on the leans"). Do not re-enable them.
2. The public prop record shows only the leans since Dec 16. Everything else lives in `record-all.json`, not on the site.
3. Best Lean = rebounds unders, assists unders, points + rebounds + assists overs. Display only. How leans are picked does not change.
4. Once a line goes out in a post or email, that is the line that gets graded.
5. No lean at -165 or worse. No overs on a player on that day's injury list.
6. Check who is playing before anything goes out. A player listed Out never keeps a call, before or after tip.
7. The private NBA prop projection test is closed. Its numbers go to Monday's rule review (Part 4).

**NFL**
8. Official NFL leans start Sunday Dec 20, for the focus games Lynold picks in the nightly prep ("do what we have been doing with the nba leans").

**Site and copy**
9. Game cards are improved in place. New card designs are not wanted (Dec 18, 8:42am, after Claude's prototype went live: "I wanted to improve the current game cards we had. Not create new ones").
10. No internal text for readers anywhere: no model versions, filters, price limits, edge windows or "why no pick" reasons.
11. NBA referee page: "Honest rebuild". Whether ref trends stay as a signal anywhere else is your decision (Part 4, item 1).

**Growth**
12. Search first. Leo has no word of mouth, so growth comes from strangers who search. Build the pages people search for, get them on Google before game day, and act like a sports fan: the nightly prep names the hot games and returning players, and pages follow.
13. Claude acts as risk manager. Lynold must never again be the one who finds the problem.
14. X is capped at 5 posts a day. Google Business Profile posts go out daily. No Reddit.
15. Every scheduled task was rebuilt to this approach. Link outreach is Mondays only, 5 drafts. The old weekly Google posts task is off.
16. Each focus game gets its own enriched page and its own Google post.

Still in force from before: model and call rule changes go live Mondays with Lynold's yes; only status "out" counts as out; you own the models and the matchup and SEO templates.

---

## Part 2. What was built and changed (by Claude, in order)

### Fri Dec 18
- **Game cards.** The new "Leo vs the market" cards (your 12:35am ship on the matchup pages, plus Claude's hub wiring) were pulled from all 425 matchup pages and the hubs the same morning (decision 9). The existing NBA scoreboard card got the three changes Lynold picked: market win chance next to Leo's, a confidence line with update time, and cleaner text (team names, no "Ensemble", no "Why... Not a call"). Kept but unused: `scripts/lib/game-card.js`, `css/game-card.css`, `js/game-cards-hub.js` and the new data fields.
- **NBA free card email.** Official calls moved to the top with Leo's number on each, rule text removed.
- **Out players kept their calls (Andrew Wiggins, Anthony Davis).** Two bugs in `scripts/build-nba-prop-picks.js`: the injury match was by player id, which the injury report does not carry, and the drop check skipped games that had tipped. Both fixed: match by name and team, and drop Out players on tipped games too. Wiggins was replaced on Lynold's say-so by Giannis Antetokounmpo over 46.5 PRA.
- **NBA scoreboard tiles.** Labeled tonight against season; a Prop Calls Season tile added; the day tile shows the graded lean record once games finish.
- **Record files.** `record.json` is leans since Dec 16; `record-all.json` is everything; Dec 16 to 18 model calls moved to `retired-model-calls-2026-12-16_18.json`.
- **Player prop pages.** `scripts/build-nba-player-pages.js` now builds a page for every player with a lean that day (125 pages on Dec 19), with the lean banner, the type record and a dated share card. Never the plain card.

### Sat Dec 19
- **Trend calls.** `nba-grade.yml` wave runs now settle pending trend calls. The Dec 18 Heat over was showing as active after the game ended. Trend calls are 1-3, -2.09u.
- **NBA referee page rebuild.** `scripts/build-nba-referees.js` and `scripts/build-nba-referees-page.js`. A lean needs 60+ decided games and a record 2 standard errors from even; a crew lean needs 150+ official-games; whistle numbers are shrunk by sample size. Result: 0 officials with an ATS lean, 5 with an under lean. The page leads with expected fouls and free throws and shows a findings panel.
- **Internal text sweep.** Removed "Tracked as a shadow model beside Leo v3", "Posts Mon AM", pass reasons in NFL no-call chips, "Model Over lean" and similar from NBA and NFL matchup pages and player pages. Search snippets now lead with Leo's pick.
- **Roster moves.** New `data/nba/roster-moves.json`. A traded player counts as out for his old team from the trade date, whatever ESPN lists (Aaron Gordon to the Clippers; Rui Hachimura, Derrick Jones Jr. and Kris Dunn to Denver). `scripts/generate-nba-slate.js` reads it.
- **Best Lean display.** Gold "Best Lean" badge on the props page, matchup pages and player pages; a "Leo's Best Leans Tonight" top 10 block on the props page with the record; each lean's rank in its game; a smaller "More leans" list. The 6:07pm X board lists only the Best Leans plus "+N more on the board" (`x-live/index.html`, `js/card-share.js`).
- **Scheduled tasks.** All rebuilt: nightly prep (game plan the night before, hot games, demand), Search Console (demand read plus indexing, reported as "X of Y on Google"), growth runner (page audits), risk check (6 runs a day, log in `business/RISK_LOG.md`), X auto-poster and night boards, daily Google posts, watchdog, and the Monday and weekly tasks.

### Sun Dec 20, 12:00am to 1:00am
- **Official NFL leans (HO-0176).** New `scripts/build-nfl-lean-picks.js`, `data/nfl/lean-focus.json`, `data/nfl/lean-picks/<date>.json` and `record.json`. Wired into `nfl-prepare-slate.yml`, `nfl-publish-picks.yml` and `nfl-grade-results.yml` right after the receiving calls. Rule: focus games only, up to 5 per game; WR1 and WR2 receiving yards either side; QB1 passing yards overs only; projection 10 to 30 yards off the line; price -135 to +150; no overs on questionable or rest players or in 15+ mph wind (reuses `lib/nfl-rec-calls.js` evaluate); no rushing leans, no passing unders; each game locks 60 minutes before kickoff and is graded at that line; a player who does not play is void. Tested on Thursday's 49ers at Chargers data (2 for 2, lock held). Sunday's focus games: Ravens at Steelers, Jaguars at Texans, Browns at Giants, Bengals at Panthers, Lions at Vikings.
- **NFL matchup pages.** `render-nfl-matchup-pages.js` adds a "Leo's official leans" section. On a game with official leans the "Biggest Model Gaps, not graded" box is hidden so readers do not see two lists.
- **Storylines.** Fresh spotlights for the five NFL focus games in `data/nfl/spotlights.json` (the old Browns and Bengals copy quoted a stale line and "Ensemble"). New `data/nba/spotlights.json` and `nbaStorySection` in `render-nba-matchup-pages.js` for the four NBA focus games. Leo's exact numbers stay out of the static copy.
- **Share cards.** `render-share-cards.js`: the week being played now gets the dated picks card (Week 15's page had the plain card).
- **Small fix.** Traded-player lines keep the team name capitalized.

---

## Part 3. Where the numbers stand

NBA leans since Dec 16 (4 nights, `data/nba/prop-picks/record.json`): **92-63, +6.55 units**.

| Night | Record | Units |
|---|---|---|
| Dec 16 | 35-26 | -0.74 |
| Dec 17 | 9-6 | +0.80 |
| Dec 18 | 34-25 | +1.69 |
| Dec 19 | 14-6 | +4.80 |

By type (graded leans, Dec 16 to 19):

| Type | Record | Units |
|---|---|---|
| Rebounds under (Best Lean) | 25-10 | +7.88 |
| PRA over (Best Lean) | 13-4 | +6.69 |
| Assists under (Best Lean) | 11-3 | +4.49 |
| Points under | 7-3 | +2.81 |
| Assists over | 13-11 | -2.04 |
| Rebounds over | 6-8 | -3.63 |
| PRA under | 5-8 | -3.84 |
| Points over | 12-16 | -5.81 |

Best Leans together: 49-17, +19.06u. Everything else: 43-46, -12.51u. Four nights is a lead, not proof.

Other numbers:
- Retired model prop calls: 35-42, -11.68u since Nov 30.
- Official NFL receiving calls: 10-4, +4.89u since Dec 6.
- Official trend calls: 1-3, -2.09u.
- Free readers: 10 active (one new on Dec 19, the first since Dec 14). Target: 25 by Jan 4.
- Google, Dec 11 to 17: 8 clicks, 247 impressions. GA4, Dec 12 to 18: 286 active users, 65 sessions from chatgpt.com.

---

## Part 4. Your instructions

Do these in order. Log each one in `LEO_HANDOFF.md` when done.

### Today (Sunday Dec 20)

1. **Review Claude's changes in your files.** Read the diffs for: `scripts/build-nba-prop-picks.js`, `scripts/generate-nba-slate.js`, `scripts/build-nba-referees.js`, `scripts/build-nba-referees-page.js`, `scripts/render-nba-matchup-pages.js`, `scripts/render-nfl-matchup-pages.js`, `scripts/build-nba-player-pages.js`, `scripts/build-nfl-lean-picks.js`, `scripts/render-share-cards.js`, `nba/tools/player-props/index.html`, `nba/scoreboard/index.html`, `x-live/index.html`, `js/card-share.js`, and the three NFL workflows plus `nba-grade.yml`. Report anything wrong to Lynold. Fix bugs; do not undo a decision from Part 1.
2. **Do not change any NFL lean after it locks.** The 1pm games lock at 12:00pm ET, Lions at Vikings at 7:20pm. If you find a bug in the NFL lean builder before a lock, fix it and log it. After a lock, leave the calls as posted and log the problem.
3. **Early lean locks (open risk item).** On Dec 19 two NBA calls were locked at 12:41am, about 20 hours before tip, while the page says official calls post after the 5pm report. Either the 5pm build must re-read early locks, or leans must not lock before the 5pm report. Pick one, build it, and say which.
4. **Credit traded players to their new team.** Leo subtracts Gordon from Denver but adds nothing for Hachimura, Jones Jr. and Dunn there, and nothing for Gordon on the Clippers. Decide how a traded player's value moves with him and build it from `data/nba/roster-moves.json`. This is a model change: shadow it and bring it to Monday.
5. **Live tracking for NFL leans.** The new leans section on NFL matchup pages is static. Wire it to the live yardage watcher (`LeoLiveProps.watchNflYards`) the way the receiving calls are, with a tracker bar that says the leans are graded.
6. **NFL lean board on `/x-live/`.** The X feed has no card for NFL leans. Add one per focus game, same shape as the NBA prop board, so the auto-poster can post it.
7. **Yesterday's results above tonight's leans** on NBA matchup pages (the last open item from the Best Lean layout).

### For Monday's rule review (prepare, change nothing live)

8. **Referee trends: improve or remove.** Lynold left this to you. Evidence (1,391 NBA games): split-half repeatability per official is 0.05 for home ATS, -0.04 for ATS margin, about 0.2 for over/under, 0.13 for fouls, 0.05 for free throw attempts. Following the old leans went 218-218 on crew ATS and 263-246 (-6.91u) on crew over/under. The heaviest foul crews called about 2.4 more fouls out of sample. Decide and log:
   - a. Whether ref ATS and over/under records stay as a signal on matchup pages, focus cards, the ref conflict flag in `scripts/build-trend-calls.js` and the feeds. Claude's recommendation: remove them as a signal everywhere and keep the referee pages as reference pages for search.
   - b. Whether the same test and stricter rule apply to the NFL referee and MLB umpire pages, which were not touched.
   - c. Whether crew expected whistle (`crew_stats.expected_fta`) moves free throw heavy players' points props. This is the one place the data might earn its keep.
   - d. Whether the library trends behind the official trend calls repeat out of sample.
9. **NBA lean patterns.** Walk-forward test on past seasons of what the four nights show: overs against unders by market, PRA overs against PRA unders, points overs (12-16), players under 20 minutes, price buckets, gap size, and rank 1 to 2 against rank 4 to 5 within a game. Also home against road: through Dec 18, overs on road players were 15-22 and unders on road players 20-7.
10. **Points leans.** The closed projection test (Nov 28 to Dec 18) had Leo's average miss worse than the line on points (5.16 against 5.02) and PRA (6.38 against 6.21), tied on rebounds (1.97 each) and barely ahead on assists (1.58 against 1.59). Bring a recommendation on whether points leans continue, and explain why PRA overs win while the PRA projection loses to the line.
11. **Confirm the over side of the saved prices** against the book. It is still inferred from line moves, and lean units depend on it.
12. **NFL lean rule review.** The rule is the nightly prep's proposal, backed only by graded-projection counts (WR1 gap 10 to 30: overs 36-26, unders 12-6; QB1 overs 21-15). Review it with Sunday's results and a proper backtest, and propose changes for Lynold's yes.

### This week (templates and pages, your lane)

13. **Player pages.** Add a "Leo's leans on <player>" history table (date, lean, line, actual, result), FAQ markup for "<player> points, rebounds, assists prop tonight", and links from every lean row on the props page and matchup pages to the player page.
14. **NFL player pages.** None exist. Searches the prep found with no Leo page: "is jahmyr gibbs playing", "is trevor lawrence playing", "is joe burrow playing", "shedeur sanders". Build a template for the players in each week's focus games.
15. **Best Leans block** on the NBA scoreboard and the matchup hub. It is on the props page only.
16. **Receiving yards page share card.** It still reuses the touchdown card.
17. **Pages from the growth runner.** Work the open rows in `business/SEO_DEMAND_PAGES.md` (Claude Project) each day.

### Rules for you

- Pull `main` before every change. Claude, the bots and the scheduled tasks push all day.
- Selection rules, models and grading do not change before Monday without Lynold's yes in that chat.
- No reader-facing internal text (decision 10). Team names, not codes. No dashes as punctuation and no "!" in copy.
- Only a player listed Out counts as out. Questionable stays questionable.
- Never link a page that carries the plain `img/leo-card.png` share card.
- After every push: update the Current Live Rules Snapshot in `LEO_HANDOFF.md` and add a dated entry at the top of the Handoff Log.
- If something Claude built is wrong, say so plainly in the handoff with the evidence.
