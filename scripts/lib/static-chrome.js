"use strict";
/**
 * Static fallback <nav> and <footer> HTML injected at build time so search
 * engines see complete internal navigation and New Dawn Horizon (ND Horizon)
 * brand links on the initial HTML pass before js/app.js runs.
 * js/app.js replaces innerHTML on load, so visitor UX is unchanged.
 */

const NAV_LINKS = {
  nfl: [
    ["/nfl/scoreboard/", "Scoreboard"],
    ["/nfl/previews/", "Picks"],
    ["/nfl/week/", "Week card"],
    ["/nfl/matchups/", "Matchups"],
    ["/nfl/anytime-touchdowns/", "Touchdowns"],
    ["/nfl/receiving-yards/", "Receiving Yards"],
    ["/nfl/teams/", "Teams"],
    ["/nfl/tools/", "Lab"],
    ["/nfl/stats/", "Stats"],
    ["/nfl/results/", "Results"],
    ["/about/", "About"],
    ["/membership/", "Join from $10"]
  ],
  nba: [
    ["/nba/scoreboard/", "Scoreboard"],
    ["/nba/previews/", "Picks"],
    ["/nba/matchups/", "Matchups"],
    ["/nba/tools/player-props/", "Props"],
    ["/nba/double-doubles/", "Double-Doubles"],
    ["/nba/teams/", "Teams"],
    ["/nba/tools/", "Lab"],
    ["/nba/stats/", "Stats"],
    ["/nba/results/", "Results"],
    ["/about/", "About"],
    ["/membership/", "Join from $10"]
  ],
  mlb: [
    ["/scoreboard/", "Scoreboard"],
    ["/previews/", "Picks"],
    ["/tools/strikeout-projections/", "Pitchers"],
    ["/mlb/teams/", "Teams"],
    ["/tools/", "Lab"],
    ["/stats/", "Stats"],
    ["/results/", "Results"],
    ["/about/", "About"],
    ["/membership/", "Join from $10"]
  ]
};

function staticNav(sport = "nfl") {
  const key = String(sport || "nfl").toLowerCase();
  const items = NAV_LINKS[key] || NAV_LINKS.nfl;
  const links = items.map(([href, label]) =>
    `<a class="navlink${href === "/membership/" ? " navlink-cta" : ""}" href="${href}">${label}</a>`
  ).join("");
  return `<nav id="nav"><div class="nav-inner"><a class="brand" href="/" aria-label="Leo by New Dawn Horizon (ND Horizon), home"><img class="brand-mark" src="/brand/logos/ndh-icon-gold.svg" alt="New Dawn Horizon" width="34" height="34"><span class="brand-words"><span class="brand-leo">Leo</span></span></a><div class="nav-links">${links}</div></div></nav>`;
}

function staticFooter() {
  return `<footer id="footer"><div><strong>New Dawn Horizon (ND Horizon)</strong> &middot; Leo Sports Predictions &amp; Analytics</div><div>Leo provides analysis and education only, not betting advice. Odds and stats can change quickly; always verify with your sportsbook. 21+. Please bet responsibly. If gambling stops being fun, call 1-800-MY-RESET (1-800-697-3738).</div><div style="margin-top:8px"><a href="/about/">About New Dawn Horizon</a> &middot; <a href="/writers/lynold/">Lynold Rivera</a> &middot; <a href="/nfl/how-leo-works/">How Leo Works</a> &middot; <a href="/privacy/">Privacy</a> &middot; <a href="/terms/">Terms</a> &middot; <a href="/refunds/">Refunds</a> &middot; <a href="mailto:support@ndhorizon.com">Contact</a></div></footer>`;
}

module.exports = { staticNav, staticFooter };
