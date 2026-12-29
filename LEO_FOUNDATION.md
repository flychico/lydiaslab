# Leo foundation: what everyone works on, and when we move on

Status: current. Adopted 2026-12-09 by Lynold Rivera: "please build the foundation that both claude, claude duet, and antigravity will follow. tell them what they need to focus on and when to move on to the next phase." Kept by the Leo Manager chat (Claude).

Source of truth: this file, `LEO_FOUNDATION.md` at the root of flychico/lydiaslab. A copy sits in the Claude Project at business/LEO_FOUNDATION.md; the Manager updates both in the same change.

Who follows it: every Claude chat and scheduled task, Claude Duet, Antigravity, and Gemini and Grok when they work on Leo. Read "Current phase" at the start of every session.

## Current phase

- **Phase 1: First 25 readers, first paying member.** Started 2026-12-09.
- The two numbers that matter: active free card readers, and paying members.
- Move to Phase 2 when: 25 active free readers, 1 paying member, the foundation checklist below is done, and Lynold says yes.
- Scorecard date for this phase: Monday Dec 21.

## Business model: free tools, paid proven calls (adopted 2026-12-25; build list approved, cutover Saturday 2026-12-26)

Adopted by Lynold in the Manager chat on Dec 25, after the NBA leans went 40-52 (-19.08 units) over four game days and the private tracking of all 8 lean types since Dec 1 showed none in profit. His four calls:

1. **What a member pays for:** free tools, paid proven calls. Projections, player pages, matchup pages and trend tools stay free and bring search traffic. Members pay for a small set of calls from lanes that passed a test.
2. **The proof bar for a lane:** 200 graded results in private tracking, positive units, and the line moving Leo's way by tip more often than against it. A lane that is live and falls below the bar over its latest 200 goes back to private tracking.
3. **Until a lane passes:** trial and paying members get the Lab: every lane's private test shown live (record, units, line movement, progress to 200), the nightly ranked projection sheet, and the calls the day a lane passes.
4. **Where new free-traffic work goes first:** player status and player prop pages ("is he playing tonight", his line, Leo's projection and minutes), refreshed with each injury report. Other page types keep running as they are.

How bets get sharper under this model: every lane runs in private at full volume; one model change at a time, judged on results it was not tuned on; nothing is sold or carries units in public before it passes.

**Lynold approved the build list on Dec 25 and set the cutover to Saturday Dec 26** (his override of rule 4 for this change): from Saturday's games, leans are no longer graded public calls and are not posted. Rule 9 still holds: graded history through Dec 25 stays in the data files untouched; only what is shown and sold changes.

### Build list (approved 2026-12-25)

| # | Item | Owner |
|---|---|---|
| A1 | Leans leave the public ledger from the cutover date: free pages show Leo's projection beside the line, with no units, no record and no "Best Lean" label; the public leans record pages and tiles come down (Lynold's standing rule: a discontinued product's record leaves the site). NFL leans and receiving calls the same way. **Shipped 2026-12-26.** | Claude. **Done Sat Dec 26** (`scripts/lib/lean-cutover.js`; LEO_HANDOFF.md Dec 26 "A1 shipped"; graded history in `data/` unchanged). |
| A2 | The Lab board in the member hub: one row per lane (8 NBA, the NFL lanes; MLB behind its offseason guard) with record, units, share of calls the line moved toward and against, and progress to 200. Built on `data/nba/prop-shadow/report.json`, extended with line movement. | Antigravity |
| A3 | The proof bar in code: promote at 200 graded, units above 0, line moved toward Leo more often than against; send back when the latest 200 fall below. The count restarts when a lane's model or rules change (Lynold, Dec 28; start dates in `scripts/lib/lane-rules.js`). | Antigravity |
| A4 | Member brief, free card, welcome email, sign-up box and /membership/ copy move from "Leo's picks" to the Lab pitch; the leans record line comes out of every email. | Antigravity |
| A5 | Model work is shared (Lynold, Dec 25: "Claude will have an active role in adjusting the model as well"; replaces the Dec 8 rule that only Antigravity changes models). Either agent may build and test a model change. To keep two agents from changing the same model at once: one change per model at a time, claimed in a LEO_HANDOFF entry before work starts; tested on results it was not tuned on, with the test in the entry; live on Mondays with Lynold's yes (rule 4). First two candidates: the minutes change (`leo-nbaprop-v4.1`, built and tested by Claude on Dec 25, held) and confirmed starting lineups about 30 minutes before tip. | Claude and Antigravity |
| C1 | Player status and prop pages: refresh with each official injury report, lead with status, projected minutes and the last 10 games; these pages go first in the indexing queue on game days. | Claude |
| C2 | X and Google posts: projections and player status for tonight's games; no graded leans and no leans record. | Claude |
| C3 | Scheduled tasks (risk check, Google posts, nightly prep, audience brief) re-pointed to the new model once A1 ships. | Claude |
| C4 | Monday scorecard gains the Lab table: each lane's count, units and line movement. | Claude |
| L1 | Set the cutover date and approve this list. Done Dec 25: approved, cutover Saturday Dec 26. | Lynold |

## Why this exists

A review on Dec 9 found four problems. We were shipping far faster than we were growing. X posting kept stopping whenever Lynold's computer was off. Call rules changed faster than their records could be judged. Nobody could tell which channel a new reader came from. The foundation sets the order of work so effort lands on the numbers that matter.

## Rules for every phase

1. **Work the current phase.** Each of us has one job per phase (below). An idea outside it goes in "Later" at the bottom with one line, and nobody builds it yet. Bug fixes (Rule 7 in LEO_HANDOFF.md) and anything Lynold asks for by name are always allowed.
2. **Readers and paying members are worked at the same time** (Lynold, Dec 9). Claude brings people to the site. Antigravity turns them into readers and members.
3. **Say which number a change is for.** There is no weekly limit on shipping (Lynold, Dec 9). Every handoff entry for a shipped change starts with "Moves: <scorecard number>", and the Monday scorecard notes a week later whether it moved.
4. **Model and call rule changes go live on Mondays only** (Lynold, Dec 9), after a shadow test and Lynold's yes. This covers model versions and the rules, thresholds and markets of official calls. Records are reported per rule version. Allowed any day: bug fixes, and switching off a rule that is plainly broken. Page copy, layouts and X cards are not covered by this rule.
5. **Four weeks without lift means cut or rework.** This is the core principle, "We must grow, no matter what", applied to every channel and content type.
6. **Approvals once a day.** Everything waiting on Lynold sits in one place (business/growth/GROWTH_SPRINT.md "Ready for your OK" and business/OPEN_DECISIONS.md). Nothing waits more than 48 hours without being raised first thing in his morning brief.
7. **No new emails to Lynold.** Emails a task already sends go out even when his computer is off (business/ADMIN_RULES.md).
8. **Handoff entries:** the ask first, 10 lines at most. Entries older than 7 days move to LEO_HANDOFF_ARCHIVE.md.
9. **Unchanged:** the graded record never bends, the copy rules, the lanes in LEO_HANDOFF.md and business/ADMIN_RULES.md, and Lynold's OK before anything is sent, posted on a new platform, bought or signed.
10. **Only Lynold moves the phase.** The Manager brings the gate numbers with the Monday scorecard. When they are met and he says yes, the Manager updates "Current phase" here and logs it.

## The phases

| Phase | What it is about | Leave it when | Scorecard date |
|---|---|---|---|
| 1 | First 25 readers, first paying member | 25 active free readers, 1 paying member, foundation checklist done | Dec 21 |
| 2 | A channel that repeats | 60 readers, 5 paying members, and 8 or more new readers a week for two weeks in a row from channels other than Lynold's own invites | Jan 6 |
| 3 | Super Bowl push | 150 readers, 15 paying members | Feb 7 |
| 4 | Season turn | 300 readers, 30 paying members | Mar 7 |

- The reader and member numbers are the Growth Scorecard's own targets (LEO_HANDOFF.md, locked by Lynold on Dec 7). The scorecard stays the weekly measuring stick.
- A paying member is a subscription that has paid at least once. Trials are counted beside it.
- Both numbers must be met. When one is met and the other is not, effort shifts to the one behind.
- A phase that passes its scorecard date does not move on. The Manager brings Lynold a keep, change or cut review each Monday until the gate is met.

## Phase 1: who does what

**Lynold, about 20 minutes a day**
1. Clear the approval list in one sitting.
2. Send the founder notes to the free readers, each with a line asking them to forward it to one friend.
3. Invite people you know who follow the NFL or NBA, directly.
4. On game days, 10 minutes of replies under bigger accounts' game posts, using the reply angles in the Daily Brief.
5. Keep the always-on computer signed in (X, Google, Kaggle, Hugging Face).

**Claude (Manager chat and scheduled tasks): bring the right people to the site and keep the machine running.** Numbers: weekly visitors, Google clicks, live links, outreach sent.
1. Outreach: model trackers, leaderboards and data lists first (the one channel that has produced links and steady visits). 15 drafts a day, sent when Lynold OKs a batch.
2. Listings Lynold approved: finish each one as he signs in. Product Hunt launches Thursday Dec 10.
3. X auto-poster: running every hour it is scheduled, logging views in X_POST_LOG.md. Each Monday, rank post kinds by views and by sign-ups once source tags exist.
4. Indexing requests every day: matchup pages for upcoming games, the calculators, the referee hubs.
5. The Monday scorecard and the phase check.
6. Not now: new scheduled tasks, new emails to Lynold, platforms he has not approved.

**Antigravity: turn visitors into free readers and free readers into paying members.** Numbers: active free readers, paying members.
1. Source tags on sign-ups, so every new reader has a known source (foundation checklist item 3).
2. Sign-up rate on the pages people actually land on (home, anytime touchdowns, the scoreboards' sign-up box, matchup pages): sign-ups per 100 visitors for each, worst page first.
3. Free to paid: the weekly member brief sample, the trial, and what a reader sees between signing up and the trial ask.
4. Team page titles for "<team> prediction" searches (OD-21).
5. Models: shadow tests any time; changes go live on Mondays only (rule 4).
6. Other builds are fine when the handoff entry names the number they move (rule 3). Items 1 to 4 come first.

**Claude Duet: keep Lynold on the phase.**
1. Morning brief, one Leo block: the phase and its two numbers (with the change since yesterday when it can be read), approvals waiting with the oldest first and anything over 48 hours flagged, anything that stopped running (X posting off, a sign-in needed, a failed reader email), then at most two actions from Lynold's list above.
2. During the day: message Lynold about Leo only for a stopped task, a failed reader email or a deadline today. Hold everything else for the morning.
3. Never: suggest Leo work outside the current phase (send it to the Manager chat to park under "Later"), suggest posting or sending anything whose numbers were not re-read that day, or bring Lynold model questions (those go to Antigravity through LEO_HANDOFF.md).

**Gemini and Grok:** their roles in business/AI_OPERATING_SYSTEM.md, aimed at the two Phase 1 numbers.

## Foundation checklist (due Monday Dec 14)

| # | Item | Owner | Done |
|---|---|---|---|
| 1 | Always-on computer with the Claude desktop app open and signed in; X auto-poster switched back on | Lynold, then the Manager | 2026-12-14 |
| 2 | X auto-poster runs three days in a row without a "computer offline" stop | Claude | 2026-12-22 |
| 3 | Sign-up source tags live: X reply links and listing links carry a source, the sign-up record keeps it, nothing personal in the address | Antigravity | 2026-12-09 |
| 4 | Approval list cleared: nothing older than 48 hours | Lynold, the Manager | |
| 5 | LEO_HANDOFF.md trimmed: entries older than 7 days moved to LEO_HANDOFF_ARCHIVE.md | The Manager | 2026-12-28 |
| 6 | One owner per job: only the Search Console task requests indexing; the outreach log and indexing queue move to the repo so every run can save them | The Manager | |
| 7 | Model and call rule changes on the Monday cadence, first window Dec 14 | Antigravity | 2026-12-14 |
| 8 | First Monday scorecard filled, Dec 14 | Claude | 2026-12-14 |

**6 of 8 done (checked 2026-12-28).** Proof: 1, the desktop has run the X tasks since Dec 14; 2, all five X slots ran each day Dec 20 to 22, and every day since; 3, commit `1c78a8c4`; 5, entries dated Dec 20 and earlier are in the archive file; 7, first Monday window used Dec 14 (later changes made on other days were Lynold's calls); 8, the Dec 14 column in LEO_HANDOFF.md.

Still open:
- 4: the older rows from Dec 7 to 14 were closed Dec 28. The proof bar restart (A3) was answered Dec 28: yes. Still waiting on Lynold: the NBA minutes change (A5) and whether NFL spread calls move to the private Lab.
- 6: half done. Only the Search Console task requests indexing, but the outreach log and indexing queue are not in the repo.

## Phases 2 to 4: the focus

Details are set when each phase starts. The direction:

- **Phase 2, a channel that repeats.** Put most effort into the two channels that the source tags show bringing readers. Cut channels with no sign-ups in four weeks. Watch whether readers keep opening the card. Get the first members through their first renewals.
- **Phase 3, Super Bowl push.** Super Bowl pages and props content built three weeks ahead. A forward-to-a-friend line in every email. Data partnerships with bigger sites. New platforms, each with Lynold's OK.
- **Phase 4, season turn.** Keep NFL readers through the NBA season and into MLB (Opening Day, March 25). Retention and cancellations become the main numbers.

## Later (parked, not now)

One line each: the idea, who raised it, the date. The Manager reviews this list at every phase change.

- (none yet)

## Change log

- 2026-12-28: foundation checklist dated from the evidence: items 1, 2, 3, 5, 7 and 8 done; 4 and 6 open.
- 2026-12-26: A1 done (leans and receiving yards calls off the public record from Dec 26 games).
- 2026-12-25 (11:45pm): Lynold approved the build list and set the cutover to Saturday Dec 26.
- 2026-12-25 (later): Lynold: Claude takes an active role in adjusting the models alongside Antigravity (build item A5).
- 2026-12-25: business model adopted by Lynold: free tools, paid proven calls; proof bar of 200 graded results, positive units and beating the closing line; the Lab for members until a lane passes; player status and prop pages first for traffic. Build list proposed, nothing changed on the site yet.
- 2026-12-09: adopted. Lynold's calls that night: readers and paying members are worked at the same time; model and call rule changes go live on Mondays only; no weekly limit on shipping; Product Hunt launches Dec 10.
