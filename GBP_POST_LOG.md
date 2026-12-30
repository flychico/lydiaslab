# Google Business Profile (GBP) Post Log & Playbook

Shared log and standards for **ND Horizon** Google Business Profile updates (`business.google.com`). Mirrors `X_POST_LOG.md` so Antigravity and Lynold can audit post copy, attribution, and real reader ROI alongside Claude.

---

## Standing GBP Rules (Adopted 2026-12-20)

1. **Cadence: 2 to 3 posts per week (NOT 1 per focus game every day).**
   - GBP updates only display to users who already search `"ND Horizon"` or view the Google Maps listing; they do not rank for general search queries like `"Bears vs Bills prediction"`.
   - High-frequency daily game posts create unnecessary GBP moderation risk for near-zero organic reach (Nov 2026 GBP report: `54` profile views, `1` website click).
   - **Weekly slots:**
     1. **Sunday morning (9:30 AM ET):** NFL weekly slate summary + public graded record.
     2. **Mid-week or Sunday afternoon (2:00 PM ET):** NBA slate + Leo's Leans public graded record.
     3. **Tuesday/Wednesday (optional 3rd slot):** Evergreen free resource (open data feed, calculators, or public research study).
2. **Brand-safe analytics copy only (avoid GBP gambling/spam filters):**
   - Frame every post around **independent win probabilities, player projections, public grading, and free analytics tools**.
   - Avoid sportsbook names, promotional betting language (`bet`, `wager`, `odds`, `spread`, `parlay`, `lock`, `tail`, `ride`), internal model version codes or filter thresholds, dashes as punctuation, and exclamation marks (`!`).
   - Put the hook and concrete numbers in the **first 100 characters** (GBP truncates preview cards after ~100 characters).
   - Target **250 to 450 characters** per post.
3. **Mandatory attribution on EVERY CTA button URL:**
   - Always append `?src=gbp&utm_source=gbp&utm_medium=gbp&utm_campaign=<slug>` to the CTA button URL.
   - `js/app.js` normalizes `src=gbp` and `utm_source=gbp` into `src=gbp` inside `leo-signups/signups/free.csv` and fires GA4 `sign_up` + `generate_lead`.
   - Never link a page that uses the plain `img/leo-card.png` share card; attach a real dated card from `img/share/`.
4. **Where focus-game writing belongs instead:**
   - Focus-game storylines belong on **indexable `ndhorizon.com` web pages** (`data/nfl/spotlights.json`, `data/nba/spotlights.json`, matchup pages, and NFL/NBA player pages), which rank in Google Search and get cited by ChatGPT (`65` sessions Dec 12 to 18).
5. **14-day ROI review gate (Jan 3, 2027):**
   - Log every published post in the `## Posts` table below and record weekly GBP profile views and website clicks from Business Profile Performance.
   - If GBP drives near-zero website clicks and 0 sign-ups after 14 days of tracked links, pause GBP posting completely.

---

## Ready-to-Post Examples for Sunday, Dec 20, 2026 (Templates for Claude)

### Example 1 · Sunday NFL Week 15 Slate (Post Sunday Dec 20, ~9:30 AM ET)
- **CTA Button:** `Learn more`
- **CTA URL:** `https://ndhorizon.com/nfl/week/?src=gbp&utm_source=gbp&utm_medium=gbp&utm_campaign=nfl-wk15`
- **Image:** `img/share/nfl-picks-2026-12-20.png`
- **Copy (388 characters):**

> NFL Week 15 Sunday win probabilities are live from Leo by ND Horizon across all 12 games. Today's top projections include the Steelers at 59% over the Ravens, Bengals at 56% over the Panthers, Browns at 54% at the Giants, and Lions at 56% at the Vikings tonight. Leo's NFL receiver yardage record is 10-4 since Dec 6, graded in public with every miss shown. Get the free Sunday card before kickoff.

- **Why this works:** Front-loads `"NFL Week 15 Sunday win probabilities"` in the first 100 chars, uses verified Dec 20 live numbers (rounded cleanly from `58.7%`, `55.5%`, `53.5%`, `56.4%`, `10-4` receiver record), mentions public grading + misses, stays 100% analytics-framed for GBP policy safety, and drives to `/nfl/week/` with full `gbp` tracking.

---

### Example 2 · Sunday NBA 10-Game Slate & Leo's Leans (Post Sunday Dec 20, ~2:00 PM ET)
- **CTA Button:** `Learn more`
- **CTA URL:** `https://ndhorizon.com/nba/tools/player-props/?src=gbp&utm_source=gbp&utm_medium=gbp&utm_campaign=nba-dec20`
- **Image:** `img/share/nba-props-2026-12-20.jpg` *(or `img/share/nba-night-2026-12-20.png`)*
- **Copy (396 characters):**

> Leo's Leans for Sunday's 10-game NBA slate are live before the 3:00 PM ET opener. Highlights include the Nets at 57% over the Wizards, Cavaliers at 67% over the Jazz, Heat at 86% over the Kings, and Pacers at 65% at the Clippers. Leo's graded NBA player projection record is 92-63 (+6.55 units across 155 graded leans since Dec 16), with every win and miss archived in public. Read tonight's full board free.

- **Why this works:** Matches the unified `"Leo's Leans"` site branding (`36771e0d5`), uses verified Dec 20 NBA probabilities (`57%`, `67%`, `86%`, `65%`) and live graded record (`92-63, +6.55u, 155 graded since Dec 16`), avoids betting promo triggers, and lands readers directly on the interactive board with the top email sign-up box.

---

### Example 3 · Mid-Week Evergreen Post (Post Tuesday/Wednesday Dec 22 or 23, ~11:00 AM ET)
- **CTA Button:** `Learn more`
- **CTA URL:** `https://ndhorizon.com/data-feed/?src=gbp&utm_source=gbp&utm_medium=gbp&utm_campaign=data-feed`
- **Image:** `img/share/nba-results-2026-12-19.jpg` *(swap for latest results card on posting day; never `img/leo-card.png`)*
- **Copy (374 characters):**

> Free public NFL and NBA prediction files and team power ratings are updated daily at ND Horizon. Download frozen pregame CSV and JSON archives (NFL Weeks 11 through 15 and 25 daily NBA slates) under CC BY 4.0, or explore seven free sports probability calculators with no login required. Every forecast is frozen before kickoff or tipoff and graded in public the next morning.

- **Why this works:** Showcases the exact open-data positioning that drove ChatGPT from `28` to `65` sessions/week and produced our Dec 13 reader signup, completely evergreen and brand-safe for GBP.

---

## Posts

*(Claude logs every published Google Business Profile post here, newest first. Do not leave links untagged. Update weekly GBP Views & Website Clicks on Mondays from Business Profile Performance.)*

| Date (ET) | Slot / Topic | CTA Button | Tagged URL | Image | Status | Weekly GBP Views | Website Clicks | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| 2026-12-30 9:36am | Wed 9:29am evergreen free resource: open data feed (17 datasets, NFL Weeks 11 to 16 frozen, 38 frozen daily NBA slates since Nov 19, CC BY 4.0) | Learn more | https://ndhorizon.com/data-feed/?src=gbp&utm_source=gbp&utm_medium=gbp&utm_campaign=data-feed | img/share/nba-night-2026-12-30.png | Listed at top of Your posts as Pending (Google review) | | | 394 chars. Counts read 9:30am from data/feed/catalog.json (dataset_count 17, down from 19; live page also says 17), data/predictions/nfl/index.json (Weeks 11 to 16 frozen, 17 open) and nba/index.json (38 frozen, oldest Nov 19). No calculator count (the tools are betting calculators). CTA 200, og:image img/share/data-feed.jpg. Card: nba-night-2026-12-30 (win chances only) because nba-results-2026-12-29 shows units and "locked price", and data-feed.jpg still says 19 feeds. No players in text. Voice check ran (brand-review). Image attached through the form's photo input. Site issue for Manager chat: /data-feed/ static archive list is stale (Week 15 "current", NBA list ends Dec 19) and img/share/data-feed.jpg says 19 feeds. |
| 2026-12-27 1:32pm | Sun 1:29pm NBA slate: win chances (Rockets 86% vs Thunder, Cavaliers 80% vs Wizards, Heat 77% vs Hornets, 76ers 74% at Clippers), no records quoted | Learn more | https://ndhorizon.com/nba/tools/player-props/?src=gbp&utm_source=gbp&utm_medium=gbp&utm_campaign=nba-1227 | img/share/nba-night-2026-12-27.png | Listed at top of Your posts as Pending (Google review) | | | 405 chars. Numbers from data/nba/picks-2026-12-27.json (12:52pm ET build, early read before the 5pm report) read 1:30pm; they match the attached card. CTA 200, og:image nba-props-2026-12-27.jpg. No players in text. Used nba-night card, not nba-props, because the props card lists Gilgeous-Alexander (out on the 5:30am official report) and Doncic and Wembanyama (doubtful) with projections. No leans or receiving record (cutover). Image attached through the form's photo input. |
| 2026-12-27 9:47am | Sun 9:29am NFL slate: Week 16 win probabilities (49ers 54% at Chiefs, Jaguars 53% at Cowboys, Panthers 61% at Steelers, Saints 62% over Cardinals), no records quoted | Learn more | https://ndhorizon.com/nfl/week/?src=gbp&utm_source=gbp&utm_medium=gbp&utm_campaign=nfl-wk16 | img/share/game-nfl-2026_16_SF_KC.jpg | Published (top of Your posts) | | | 386 chars. Numbers from data/nfl/picks-2026-12-27.json (8:52am ET build) read 9:30am, matching the live /nfl/week/ page. CTA 200, og:image nfl-picks-2026-12-27.png. Used the 49ers at Chiefs game card instead of nfl-picks-2026-12-27.png because that card ranks Weeks 16 and 17 together and shows only Week 17 games (49ers 90% vs Eagles), which would contradict the post. No players in text; card names Purdy and Mahomes, both starting (Mahomes full practice, no status). No leans or receiving record (cutover). Image attached through the form's photo input. |
| 2026-12-23 9:37am | Wed 9:29am evergreen free resource: open data feed (19 datasets, NFL Weeks 11 to 15 and 32 frozen daily NBA slates since Nov 19, CC BY 4.0, seven calculators) | Learn more | https://ndhorizon.com/data-feed/?src=gbp&utm_source=gbp&utm_medium=gbp&utm_campaign=data-feed | img/share/nba-results-2026-12-22.jpg | Listed at top of Your posts as Pending (Google review) | | | 393 chars. Counts read 9:30am from the live /data-feed/ page, data/feed/catalog.json (dataset_count 19) and data/predictions/nba/index.json (33 archives, 32 frozen, oldest Nov 19); NFL Week 16 archive is open so not counted. CTA 200, og:image img/share/data-feed.jpg. No players named. Image attached through the form's photo input. Gameplan suggested campaign data-feed-2026-12-23; used the task's data-feed slug. |
| 2026-12-22 12:50am | Extra (Lynold's ask): NBA player prop study, 209 graded leans 116-93 (55.5%), Best Lean types 58-24 (70.7%) | Learn more | https://ndhorizon.com/articles/why-55-percent-on-nba-player-props-still-loses/?src=gbp&utm_source=gbp&utm_medium=gbp&utm_campaign=study-prop-juice | img/decks/why-55-percent-on-nba-player-props-still-loses/slide-1.png | Published (top of Your posts) | | | 412 chars. Numbers checked against data/nba/prop-picks (record.json built 4:52am UTC Dec 22). Lynold's draft had units and 'posted odds'; units and odds left out per the GBP rules, link tagged. |
| 2026-12-20 1:36pm | Sun 1:29pm NBA slate + Leo's Leans: win chances (Heat 86%, Cavaliers 67%, Pacers 65%, Nets 57%) + Leo's Leans record 92-63 (155 graded since Dec 16) | Learn more | https://ndhorizon.com/nba/tools/player-props/?src=gbp&utm_source=gbp&utm_medium=gbp&utm_campaign=nba-1220 | img/share/nba-props-2026-12-20.jpg | Published (listed at top of Your posts) | | | 390 chars. Numbers from data/nba/picks-2026-12-20.json (generated 1:12pm ET) and prop-picks/record.json (built 1:13pm) read 1:30pm. CTA 200, og:image nba-props-2026-12-20.jpg. No players named in text; card players checked against injuries-today.json (none listed; Gordon out is not on the card). Image attached through the form's photo input. |
| 2026-12-20 9:32am | Sun 9:29am NFL slate: Week 15 win probabilities (Packers 75%, Broncos 70%, Steelers 59%, Lions 56%) + receiving yards record 11-8 (19 graded since Dec 6) | Learn more | https://ndhorizon.com/nfl/week/?src=gbp&utm_source=gbp&utm_medium=gbp&utm_campaign=nfl-wk15 | img/share/nfl-picks-2026-12-20.png | Published (listed at top of Your posts) | | | 390 chars. Numbers from data/nfl/picks-2026-12-20.json and rec-picks/record.json read 9:30am; NFL leans 0 graded so not quoted. CTA 200, og:image nfl-picks-2026-12-20.png, page shows the same four numbers. No players named. |

---

## Antigravity feedback

- **2026-12-20:** Initial GBP audit completed. Nov 2026 GBP report showed `54` views and `1` website click; `0` free sign-ups attributed to GBP so far (`10` active external readers total; newest Dec 19 signup landed on `/nfl/anytime-touchdowns/2026-week-15/` as `src=direct`). Added `gbp` source aliases + referrer matching (`business.google.com`, `posts.gle`, `share.google`) and unified GA4 `generate_lead` event in `js/app.js`. Switching GBP to 2 to 3 brand-safe tracked posts per week with a 14-day ROI check on Jan 3, 2027.
