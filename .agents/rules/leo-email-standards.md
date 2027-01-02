---
description: Hard guardrails for Leo Sports emails (no preliminary bets, zero-PII dedup, copy/RG compliance, 3-sport parity)
---
# Leo Sports Email Guardrails

Apply these rules whenever editing or creating any email template, sender script, or email workflow in `flychico/lydiaslab`:

1. **Never email preliminary bets:** Only include calls that have settled inside their final pre-tip/pre-kickoff window. Never label an emailed recommendation "Preliminary". Use wave-based member sends on split-tip slates and skip empty waves.
2. **Never send live emails or deploy the worker:** Always dry-run (`--dry` or `--html=...`) during development. Never run live sends without explicit user approval in the same turn, and never deploy `cloudflare-worker/signup-worker.js`.
3. **Zero PII in the public repo:** Never write reader emails, names, or subscription IDs into `flychico/lydiaslab`. Use opaque SHA-256 hashes (e.g. `sha256("leo-seq-v1:" + normEmail).slice(0, 16)`) for dedup logs in `data/email-log/`.
4. **Copy, brand, and compliance invariants:**
   - First Light palette (`#1A2535` night navy, `#C9A84C` dawn gold, `#F5F0E8` cream, `#FDFBF7` card) + serif display (`EB Garamond`) + sans body (`Onest`), open-canvas header (no stacked box-on-box clutter), single dominant CTA + 1-line price qualifier (`$0 for 7 days, then $10/week or $50/month. Cancel anytime.`).
   - Zero em-dashes or en-dashes as punctuation, zero `!`, zero banned words (`lock`, `tail`, `ride`, `too easy`), zero sportsbook names, full team names in prose, zero invented profit claims.
   - Include `21+`, `1-800-MY-RESET (1-800-697-3738)`, unsubscribe link/headers, and 3-sport parity (NFL, NBA, MLB with Opening Day 2027 guard).
   - Keep `sendFreeWelcome` subject starting with `Welcome to Leo` (verified by `scripts/test/test-signup-worker.js`).
