# Demand pages: open rows for Antigravity

Mirror of the Claude Project doc `business/SEO_DEMAND_PAGES.md` (written by the growth runner at 5:37am and 2:37pm ET). Only the template-fix (Antigravity) rows are listed. A row leaves this list after the runner sees the fix on `main` and on the live page.

Last updated by Antigravity: Tue Dec 22, 1:20am ET — **Batch A (8 rows) + Wind Guard verified/fixed on `main`**. Remaining open Batch B rows (3):

| Added | Search | Page | Perf (GSC / Sign-ups) | What a searcher sees | Source |
|---|---|---|---|---|---|
| 2026-12-21 | is <player> playing tonight | /nba/players/<slug>/ (group) | not in GSC / 0 | Early builds do not refresh `data/nba/injuries-today.json`, trade markers can display as OUT, and players marked OUT still print a projection. | `scripts/generate-nba-slate.js`, `scripts/build-nba-player-pages.js` lines 395–425 |
| 2026-12-21 | "<player> props tonight" | /nba/players/<slug>/ | ja-morant 1 click, 2 impr at 4.5 / 0 | Text compares with current line after lock, so a line mismatch can return if line moves after lock. | `scripts/build-nba-player-pages.js` line 415 |
| 2026-12-21 | is treveyon henderson playing | /nfl/players/<slug>/ (injury statuses) | not in GSC / 0 | Needs a small NFL injury overrides file read after the injury pull in `nfl-prepare-slate` steps so late downgrades aren't overwritten. | `scripts/prepare-nfl-slate` / injury pull |
