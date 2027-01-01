/**
 * Free card sign-up box near the top of the NBA pages X posts link to
 * (SEO-24, HO-0093 part A): /nba/results/ and /nba/predictions/<date>/.
 * Copy from business/launch/2026-11-16-x-landing-signups.md section 2A.
 * Also near the top of /nba/previews/, /nfl/previews/ and /parlay/, the pages the picks posts link
 * (OD-08, Lynold 2026-11-24): kind "night", or "thanksgiving" on /nfl/previews/ until the first
 * Thanksgiving kickoff (TG_UNTIL; same copy as the Week 12 NFL pages, OD-06).
 * Uses the site's form markup (form.lydia-signup-form data-list="free-preview");
 * js/app.js wires it and adds the 21 or over terms line. Works in Node and the browser.
 */
(function () {
const COPY = {
  results: ["Get Tonight&rsquo;s Free Card Before Tip or Kickoff",
    "Pre-game win chances, player projections beside the line, injury updates, and referee splits across NFL and NBA (MLB returns Opening Day 2027). Free forever."],
  night: ["Get Leo&rsquo;s Free Pre-Game Card by Email",
    "Pre-game win probabilities, player projections beside the line, injury status, and referee crew splits in one free email before kickoff or tip across NFL and NBA (MLB returns Opening Day 2027)."],
  td: ["Get Game-Day NFL Projections Free Before Kickoff",
    "Sunday morning Anytime TD probabilities, WR receiving yard projections, and updated injury adjustments in one free email before kickoff."],
  thanksgiving: ["Free on Thanksgiving: the full member brief",
    "Join the free list and on Thursday you get the brief Leo members receive: every matchup read on the Thanksgiving games, the reasoning and the inputs behind it. After that, the free card before every slate.",
    "You are on the list. Thursday&rsquo;s brief arrives before the first kickoff."]
};
const TG_UNTIL = Date.parse("2026-11-26T18:00:00Z");   // Bears at Lions, 1:00pm ET (render-nfl-matchup-pages.js)
/** "thanksgiving" before the first Thanksgiving kickoff, else "night". */
const nflKind = (now) => ((now == null ? Date.now() : now) < TG_UNTIL ? "thanksgiving" : "night");
function box(kind, extraStyle) {
  const c = COPY[kind] || COPY.night;
  return '<section id="signup" class="nba-signup leo-conv" aria-label="Free card by email" style="' + (extraStyle || "") + 'background:#1A2535;color:#F5F0E8;border-radius:14px;padding:18px 20px;margin:16px 0">' +
    '<div style="font-size:.67rem;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:#E4C878;margin-bottom:4px">Free Pre-Game Card &middot; Zero Spam &middot; 1-Click Unsubscribe</div>' +
    '<h2 style="font-family:\'EB Garamond\',Georgia,serif;font-size:1.45rem;font-weight:600;color:#fff;margin:0 0 6px;line-height:1.15">' + c[0] + '</h2>' +
    '<p style="margin:6px 0 12px;color:rgba(245,240,232,.86);font-size:.88rem;line-height:1.48">' + c[1] + '</p>' +
    '<form class="lydia-signup-form" data-list="free-preview" data-thanks="' + (c[2] || "You are on the list. The next free card arrives before the next slate.") + '" style="display:flex;gap:8px;flex-wrap:wrap">' +
    '<input type="email" name="email" required placeholder="Enter your email" aria-label="Email address" style="flex:1 1 200px;min-width:0;min-height:44px;border:0;border-radius:10px;padding:11px 14px;background:#fff;color:#1A2535;font-size:.94rem;box-sizing:border-box">' +
    '<input type="hidden" name="bot-field">' +
    '<button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:10px;padding:11px 18px;min-height:44px;font-weight:900;font-size:.9rem;cursor:pointer;white-space:nowrap">Send Free Card &rarr;</button></form>' +
    '<div style="margin-top:8px;font-size:.76rem;color:rgba(245,240,232,.86)">Want the live Lab board, nightly ranked projection sheets &amp; full member briefs? <a href="/membership/#samples" style="color:#F5F0E8;font-weight:700;text-decoration:underline">Read a sample brief</a> &middot; <a href="/membership/#join" style="color:#E4C878;font-weight:800;text-decoration:none">Start 7-day free trial ($10/week or $50/month after) &rarr;</a></div>' +
    '<div style="margin-top:5px;font-size:.71rem;color:rgba(245,240,232,.68)">21+. Informational analysis only, not betting advice. If gambling stops being fun, call 1-800-MY-RESET (1-800-697-3738).</div></section>';
}
const api = { box, COPY, TG_UNTIL, nflKind };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else if (typeof window !== "undefined") window.NBA_SIGNUP = api;
})();
