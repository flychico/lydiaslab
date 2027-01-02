---
name: leo-email-ops
description: Workflow for designing, rendering, copy-checking, and testing Leo Sports emails (welcome, free card, winning recap, member briefs, and conversion sequences) without sending live mail.
---
# Leo Email Operations

Use this procedure whenever modifying Leo Sports emails in `flychico/lydiaslab`:

1. **Pull latest & inspect data:** Run `git pull --rebase origin main` and verify real numbers from `data/` (never invent stats or hardcode stale dates).
2. **Apply First Light + Finimize craft structure:**
   - Open-canvas editorial header (short eyebrow that fits 1 line at 390px, 3-6 word serif headline, single-line subhead).
   - Yesterday/Last-Slate recap card with non-redundant headline record + 1 honest W and 1 honest L highlight.
   - High-contrast dark-navy (`#1A2535`) action card with right-aligned `white-space:nowrap` pills, hairline dividers (`rgba(255,255,255,.12)`), and one `#C9A84C` pill CTA + quiet 1-line qualifier.
   - Keep HTML well under Gmail's 102 KB clip limit (target <55 KB).
3. **Humanize & run copyCheck:** Remove AI contrasts, filler, dashes, `!`, banned words, and sportsbook names.
4. **Dry-run render & visual check:** Export HTML via `--html=...`, render `390px` phone and `640px` desktop PNGs with Playwright, and verify zero wrapping pills, zero single-word orphans, and zero nested box-in-box clutter.
5. **Run all email tests & checks:**
   - `node --input-type=module --check < cloudflare-worker/signup-worker.js`
   - `node scripts/test/test-signup-worker.js`
   - `node scripts/test/test-conversion-sequence.js`
   - `node scripts/test/test-nba-wave-emails.js`
   - `bash scripts/check-conflict-markers.sh`
6. **Handoff & push:** Prepend a concise entry (`Moves: Paying Leo Members`) to `LEO_HANDOFF.md`, commit, `git pull --rebase origin main`, and push directly to `main`.
