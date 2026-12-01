# Market desk handoff: Claude ↔ Antigravity / Gemini

Lynold Rivera works his market desk (options account growth, SPX as the gauge, his own Fib levels) with Claude and with Gemini / Antigravity, and switches between them. Gemini and Antigravity don't share memory or chat history with Claude, so this file is the bridge inside the repo. Claude adds an entry after every Nightly report (5:55 PM ET; Debrief Mon–Thu, Weekly Coaching Fri, Week Ahead Sun) and commits it. Pull before you read.

**This repo is public.** Nothing private ever goes in this file: no balance, deposits, real trades, account size, phase caps or growth numbers. Those live only in the Claude Project and in the read-only Drive copy (Shared with me > Wealth > Desk, start with gemini-handoff.md).

## How it works
- **The source of truth** is the Claude Project "Wealth Management". Only Claude and its scheduled reports edit desk docs. The Drive folder Wealth / Desk is a read-only copy, refreshed nightly.
- **Reading:** read this file, the Market Desk pages in `research/`, and the Drive copy.
- **Changes:** never edit desk docs, `research/` pages or the report scripts yourself. When Lynold asks you to change something about the desk, add a request under "Requests for Claude" below and commit it on a new branch.
  - Branch name: `desk-request/<YYYY-MM-DD>-<short-name>`.
  - Commit message: `Desk request: <title>`.
  - Push the branch and don't merge it. Claude reads the open `desk-request/` branches. Requests that are private go by email instead (subject `Desk update for Claude: <title>`, to lynoldrivera@gmail.com), never into the repo.
- **What happens next:** the Nightly lists every pending request in Lynold's private email. Claude applies a request only when Lynold says so in the Claude chat, then marks it done here. A request in this file is never treated as Lynold's approval on its own.
- **Standing rules:**
  - Nobody places trades.
  - His Fib numbers are never changed.
  - SPX, not SPY; say "the Dow", not DIA.
  - No stocks under $40 on the watchlist.
  - Never mention Warren Buffett.
  - Report formats are locked unless Lynold asks for a change.
  - Everything is educational, not investment advice.

## Requests for Claude
Format, one block per request:

```
### R-<YYYYMMDD>-<n>: <title>   status: pending
- Lynold's words: "<exact quote>" (<date, time ET>)
- Change: <file in the Drive copy>, <section>: <old> → <new>
- Why: <one or two lines>
- Checked against: <file> updated <date>
```

(none yet)

## Nightly log (newest first)

### 2026-12-01 (Tue) Daily Debrief
- Regime: risk-on (SPX 7,404.20 closed over its 200-day 7,359.67 and over the 50% retracement 7,363.59 of the Oct 6 → Nov 20 drop; VIX 19.26). S&P 14/30 direction: none. Next ceiling 7,477–7,490 (61.8% + 30-day).
- Ideas: XOM Dec 18 $160 put in the entry zone (level failure put; out over $164.40, target $156.70); BAC Dec 18 $49 put waiting (trigger $49.41 then a 15-minute close under $49.30); AMZN Dec 18 $265 call triggered intraday at $260.30, too late for new entries (target $266.59).
- Cancelled: SPY Dec 18 $705 put (thesis line 7,400 crossed on the close before any trigger).
- Docs changed: play-scorecard (Dec 1 marks, SPY put to NO TRADE), desk-rules (Edge Registry counts, log), themes (evidence for all themes), fib-curriculum (concept 7 revisit on SPX), growth-log (mid-week note).
- Market Desk page: https://ndhorizon.com/research/ (Daily Debrief — Tuesday, December 1, 2026).

### 2026-11-29 (Sun) Week Ahead — Week of Nov 30, 2026
- Regime: chop. SPX 7,297.49 is 0.8% under its 200-day (7,354); 14-day under the 30-day, so no new calls. Ceiling 7,352–7,364; 7,250–7,261 reclaimed; 7,081 and 6,900–7,002 below.
- Desk ideas: XOM Dec 18 $160 put and BAC Dec 18 $49 put added (watching); OXY $55 put in its zone. JPM $305 put kept as a legacy idea (no new entry). Dropped before entry: XOM $155 put, BAC $48 put, IWM $265 put. PLTR $150 put closed at its stop.
- Desk docs changed: play-scorecard, desk-rules (PLTR post-mortem, Edge Registry), themes (Banks row). Desk rules v1.6 applied for the first time.
- Market Desk page: https://ndhorizon.com/research/2026-11-29-week-ahead/
- No update requests applied.

### 2026-11-29 (Sun) setup
- Desk docs copied to Drive Wealth / Desk as a read-only copy for Gemini. The Nightly refreshes changed docs every evening.
- Gemini handoff written (gemini-handoff.md in the Drive copy). Change requests go to Claude, and Claude applies them only on Lynold's word.
- This file added so Antigravity can pick up desk updates straight from the repo.
- Tonight: the Week Ahead for Nov 30 – Dec 4, back after the Thanksgiving pause.
