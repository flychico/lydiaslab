/**
 * Short links for X posts (Lynold, 2026-11-18: "I really hate how the links
 * looks", about ndhorizon.com/nba/results/?u..., then chose "Short link per post").
 *
 *   short(sport, date, postId, dest) -> "https://ndhorizon.com/x/nba-1117-day"
 *
 * Writes x/<slug>/index.html: a page that forwards at once to dest with the X
 * campaign tag (utm_source=x, utm_medium=social, utm_campaign=<sport>-<post id>,
 * HO-0093), so js/app.js still records which post brought a sign-up. noindex,
 * canonical to dest, so the forwarding pages never enter the sitemap or Google.
 * The slug fits the ~28 characters X shows before it cuts a link with "…".
 * Shared (Manager's file); the NBA and NFL post builders call it.
 */
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..", "..");
const SITE = "https://ndhorizon.com";

const code = id => id === "picks" || id === "day" ? id : String(id).replace(/^wave-/, "w");
const slugFor = (sport, date, id) => `${sport}-${date.slice(5, 7)}${date.slice(8, 10)}-${code(id)}`;
const esc = s => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

// Lynold, Nov 20: "you make me tweet links that dont fucking work ... why not just have all picks of the
// day be the same link ?" (ndhorizon.com/x/leo-1120-parlay was a 404: a forwarding page that a run never
// saved). From DEC-20261120-06 every post links a real page that always exists; no forwarding pages.
//   picks, nuke, reads, upset   -> /nba/previews/ or /nfl/previews/ (today's picks)
//   results (waves, day, rday)  -> /nba/results/ or /nfl/results/
//   Leo Parlay                  -> /parlay/
//   spotlights and stat lines   -> that game's page (dest), which the same run has already written
const STABLE = {
  picks: s => `${SITE}/${s}/previews/`, nuke: s => `${SITE}/${s}/previews/`, reads: s => `${SITE}/${s}/previews/`, upset: s => `${SITE}/${s}/previews/`,
};
function stable(sport, id, dest) {
  if (sport === "leo") return `${SITE}/parlay/`;
  if (STABLE[id]) return STABLE[id](sport);
  if (id === "day" || id === "rday" || /^wave-/.test(id)) return `${SITE}/${sport}/results/`;
  const d = /^\//.test(String(dest || "")) ? SITE + dest : String(dest || "");   // game pages can come as /nba/... paths
  return /^https:\/\/ndhorizon\.com\//.test(d) && !/\/x\//.test(d) ? d.replace(/\?.*$/, "") : `${SITE}/${sport}/previews/`;
}
const DATED = new Set(["nba/previews/", "nfl/previews/", "nba/results/", "nfl/results/", "parlay/", "nba/tools/player-props/",
  "nfl/receiving-yards/", "nfl/week/"].map(p => `${SITE}/${p}`));
function short(sport, date, id, dest) {
  const u = stable(sport, id, dest);
  // /nba/previews/ carries a new share card every night (nba-night-<date>.png), but X keeps the card it first saw for
  // an address for days, so the bare link showed an old card. The date in the link makes X read tonight's card; the
  // page is the same (Lynold, Nov 29: "Why", on the touchdown post's plain card).
  // Same for /nfl/previews/ from Nov 30 (Lynold, "Why" on the QB matchups post's plain card): its card is drawn daily
  // by scripts/render-nfl-share.js.
  // From Nov 30 11pm every page whose card changes day to day gets the date (Lynold: "I never want to see this same
  // error again"): results, the parlay and the player props pages now have their own cards (render-share-cards.js).
  const params = [];
  if (DATED.has(u) && /^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) params.push(`d=${date.slice(5).replace("-", "")}`);
  const srcTag = `x-${String(sport || "leo").toLowerCase()}-${String(code(id) || "post").toLowerCase()}`.replace(/[^a-z0-9_-]/g, "").slice(0, 24);
  if (srcTag) params.push(`src=${srcTag}`);
  return params.length ? `${u}?${params.join("&")}` : u;
}
function shortOld(sport, date, id, dest) {
  const slug = slugFor(sport, date, id);
  const target = `${dest}${dest.includes("?") ? "&" : "?"}utm_source=x&utm_medium=social&utm_campaign=${sport}-${id}`;
  const dir = path.join(ROOT, "x", slug);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="robots" content="noindex,follow">
<link rel="canonical" href="${esc(dest)}">
<meta http-equiv="refresh" content="0; url=${esc(target)}">
<title>Leo</title>
<script>location.replace(${JSON.stringify(target)});</script>
</head><body><p><a href="${esc(target)}">Open the page on ndhorizon.com</a></p></body></html>
`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, "index.html");
    if (!fs.existsSync(f) || fs.readFileSync(f, "utf8") !== html) fs.writeFileSync(f, html);
  } catch (e) { return target; }   // cannot write the page: fall back to the tagged link
  return `${SITE}/x/${slug}`;
}

module.exports = { short, slugFor };
