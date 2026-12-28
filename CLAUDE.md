# Leo by New Dawn Horizon (ndhorizon.com)

NFL, NBA and MLB prediction models, the static site that publishes them, and the emails and posts around them. The owner is Lynold Rivera. Explain things to Lynold in plain English.

**This repo is public, and so is this file.** Never commit credentials, private member or account details, or private business notes.

## Start of every session

1. `git pull --rebase origin main`. Scheduled jobs push to `main` many times a day.
2. Read "Current phase" and "Business model" in `LEO_FOUNDATION.md`. Work that phase; park other ideas under its "Later" list.
3. Read `LEO_HANDOFF.md` lines 1 to 78 (standing protocol and live rules), then the newest few entries under "Handoff Log". The file is long, so never read it whole. Entries dated 2026-12-20 and earlier are in `LEO_HANDOFF_ARCHIVE.md`; search it for older history.
4. If the live rules table and a newer log entry disagree, the newer entry is probably right. Check the code, then fix the table.

`LEO_HANDOFF.md` is shared with Antigravity (Gemini), which also works here. Do not undo its live changes without asking Lynold.

## Rules that never bend

- Sportsbook lines and odds are never model inputs. They are for display, filtering and grading only.
- Never rewrite graded history. New rules start from an effective date.
- Model and call rule changes go live on Mondays only, after a shadow test and Lynold's yes. Bug fixes can go any day.
- Never send an email, post, submit a form, buy or sign anything without Lynold's OK. Scripts named `send-*` send real email: do not run them to test.
- No Reddit until Lynold says otherwise.
- User-facing features ship for NFL, NBA and MLB together (MLB with an offseason guard).
- Site errors you spot: fix them, verify, and report what you did.

## Public copy

- No dashes as punctuation and no "!".
- Never "lock", "tail", "ride" or "too easy". No sportsbook names. Team names, not codes.
- Every number comes from today's files in `data/`, never from memory. Show losing records as they are.

## Where things are

| Path | What it holds |
|---|---|
| `scripts/` | Page builders, feeds, graders and email senders (plain Node 20) |
| `scripts/lib/` | Models and shared code |
| `data/` | Saved predictions, grades and job status (`data/status/health.json`) |
| `.github/workflows/` | The jobs that publish cards, grade results and rebuild pages |
| `js/`, `css/` | Shared site code and styles |
| `cloudflare-worker/` | Sign-up and member sign-in worker (deployed separately) |

Many HTML pages are generated. Before editing one, find the script that writes it and change that too, or the next run will overwrite your edit. A page added to `scripts/prerender-hubs.js` must also be added to the `git add` line in `.github/workflows/prerender-hubs.yml`.

Two private repos go with this one: `flychico/leo-business` (backup copies of rules, decisions, plans and logs; the live ones are in the Claude Project) and `flychico/leo-signups` (reader and member lists). Add them to the session when the work needs them, and never copy their contents here.

## Finishing a change

1. Run the tests that apply (`scripts/test/`; they can rewrite `data/nfl/ensemble-record.json`, so check `git status` and restore it) and `bash scripts/check-conflict-markers.sh`. Check the affected page.
2. Update the live rules table in `LEO_HANDOFF.md` if a rule, model version or workflow changed.
3. Add an entry at the top of its Handoff Log: 10 lines at most, starting with "Moves: <scorecard number>".
4. Push to `main` and do not open a pull request, unless Lynold or the session's own instructions name another branch. `main` is the live site.
