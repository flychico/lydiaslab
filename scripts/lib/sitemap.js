// Single source for sitemap.xml: built from the pages that actually exist.
// 2026-09-21: four scripts each rebuilt sitemap.xml from their own manifests;
// it had drifted to 722 dead URLs out of 953 and was missing 47 live pages,
// including every NFL page. Now every writer calls writeSitemap(), which walks
// the site and lists each index.html that is indexable: not noindex, not a
// meta-refresh redirect stub.
const fs = require("fs");
const path = require("path");

const ORIGIN = "https://ndhorizon.com";
const SKIP = new Set([".git", ".github", "node_modules", "data", "scripts", "css", "js",
  "cloudflare-worker", "img", "images", "assets", "fonts",
  // Market Desk (/research/) stays out of the sitemap while nothing on the site links it, so Google
  // spends its visits on game pages (Lynold, Nov 19, DEC-20261119-12). Add it back when it is linked.
  "research",
  // MichelAngelo (/gym/) is New Dawn Horizon's workout app, not a sports page: kept on the site and linked from
  // the home page's "Other tools" strip, but out of the sports sitemap (Lynold, 2026-11-23).
  "gym"]);

// Pages that stay on the site but are left out of the sitemap, so Google
// spends its visits on pages people search for now. 2026-11-14 (Lynold, "Trim
// the sitemap"): Google had found 533 Leo pages and not visited them; 317 of
// the sitemap's URLs were MLB game pages from the finished 2026 season. MLB
// game pages are left out while the offseason flag exists (data/mlb-offseason.json,
// HO-0037) and, in season, when their game is from an earlier year. The pages
// themselves are unchanged and still linked from the MLB team pages.
const MLB_GAME = /^\/mlb\/[a-z0-9-]+-prediction-odds-(\d{4})-\d{2}-\d{2}(-game-\d)?\/$/;
// MLB team pages and individual umpire profiles stay out while the offseason flag exists (Lynold, 2026-11-25 & 2026-12-14);
// the /umpires/ hub itself stays in the sitemap, and all 93 umpire profiles automatically return for Opening Day 2027.
const MLB_TEAMS = /^\/mlb\/teams\/([a-z0-9-]+\/)?$/;
const MLB_UMPIRE_PROFILES = /^\/umpires\/[a-z0-9-]+\/$/;
// Thin JS-only shells, internal shadow views, and offseason MLB dead utility pages stay live for direct users
// but stay out of sitemap.xml so Google's site-quality score and crawl budget focus on high-value content.
const SITEMAP_EXCLUDE = new Set([
  "/lab-v3/", "/odds/", "/mlb/previews/", "/scoreboard/",
  "/member-brief/", "/mlb/member-brief/", "/nfl/member-brief/", "/nba/member-brief/",
  "/previews/archive.html",
  "/tools/bullpen-fatigue/", "/tools/pitcher-matchups/", "/tools/totals-projections/",
  "/nfl/tools/model-tuner/", "/nba/tools/model-tuner/",
]);
const EVERGREEN_MATCHUP = /^\/(nfl|nba)\/matchups\/[a-z0-9-]+-vs-[a-z0-9-]+\/$/;
const NBA_PLAYER_PROFILE = /^\/nba\/players\/([a-z0-9-]+)\/$/;
const NFL_PLAYER_PROFILE = /^\/nfl\/players\/([a-z0-9-]+)\/$/;
const NBA_REF_PROFILE = /^\/nba\/referees\/[a-z0-9-]+\/$/;
const NBA_STALE_DAYS = 3;

function slugifyPlayer(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const _pruneCache = new WeakMap();
const _pruneByRoot = new Map();
function getPruneSets(root) {
  if (_pruneByRoot.has(root)) return _pruneByRoot.get(root);
  const keepPaths = new Set();
  try {
    const d = JSON.parse(fs.readFileSync(path.join(root, "data/seo/sitemap-keep.json"), "utf8"));
    for (const u of (d.keep || [])) keepPaths.add(u);
  } catch (_) {}

  const nbaStars = new Set();
  let hasNbaIdx = false;
  try {
    const idx = JSON.parse(fs.readFileSync(path.join(root, "data/nba/player-pages-index.json"), "utf8"));
    const list = idx.players || [];
    if (list.length) {
      hasNbaIdx = true;
      for (const p of list) {
        if (Number(p.ppg || 0) >= 15 || Number(p.pra || 0) >= 25) {
          nbaStars.add(p.slug || slugifyPlayer(p.name));
        }
      }
    }
  } catch (_) {}

  const nflStarters = new Set();
  let hasNflWb = false;
  try {
    const wb = JSON.parse(fs.readFileSync(path.join(root, "data/nfl/props-workbench.json"), "utf8"));
    const list = wb.props || [];
    if (list.length) {
      hasNflWb = true;
      for (const p of list) {
        if (p.depth === "QB1" || p.depth === "WR1" || p.depth === "RB1" || (p.market === "ANYTIME_TD" && Number(p.projection || 0) >= 0.35)) {
          nflStarters.add(slugifyPlayer(p.player));
        }
      }
    }
  } catch (_) {}

  const sets = { keepPaths, nbaStars, hasNbaIdx, nflStarters, hasNflWb };
  _pruneByRoot.set(root, sets);
  return sets;
}

function evergreenIsStale(root, page, cutoff) {
  const f = path.join(root, page.slice(1), "index.html");
  if (!fs.existsSync(f)) return true;
  const head = fs.readFileSync(f, "utf8").slice(0, 40000);
  const startDates = [...head.matchAll(/"startDate"\s*:\s*"(\d{4}-\d{2}-\d{2})/g)].map(m => m[1]);
  if (startDates.length) {
    startDates.sort();
    return startDates[startDates.length - 1] < cutoff;
  }
  const top = head.slice(0, 6000);
  const metaDates = [...top.matchAll(/prediction-odds-(\d{4}-\d{2}-\d{2})/g)].map(m => m[1]);
  if (!metaDates.length) return false;
  metaDates.sort();
  return metaDates[metaDates.length - 1] < cutoff;
}

function leftOut(root, page) {
  if (SITEMAP_EXCLUDE.has(page)) return true;
  const sets = getPruneSets(root);
  if (sets.keepPaths.has(page)) return false;
  const isMlbOff = fs.existsSync(path.join(root, "data", "mlb-offseason.json"));
  if ((MLB_TEAMS.test(page) || MLB_UMPIRE_PROFILES.test(page)) && isMlbOff) return true;
  // Individual NBA referee profiles stay live on the site but out of sitemap.xml (hub /nba/referees/ stays in).
  if (NBA_REF_PROFILE.test(page)) return true;
  // Focus player sitemap slots on high-demand NBA stars (ppg >= 15 or pra >= 25) and NFL starters (QB1/WR1/RB1/35%+ TD).
  const nbaPm = NBA_PLAYER_PROFILE.exec(page);
  if (nbaPm && sets.hasNbaIdx && !sets.nbaStars.has(nbaPm[1])) return true;
  const nflPm = NFL_PLAYER_PROFILE.exec(page);
  if (nflPm && sets.hasNflWb && !sets.nflStarters.has(nflPm[1])) return true;
  if (EVERGREEN_MATCHUP.test(page)) {
    const staleDays = page.startsWith("/nba/") ? NBA_STALE_DAYS : STALE_DAYS;
    const cutoff = new Date(Date.parse(etToday() + "T00:00:00Z") - staleDays * 864e5).toISOString().slice(0, 10);
    if (evergreenIsStale(root, page, cutoff)) return true;
  }
  const m = MLB_GAME.exec(page);
  if (!m) return false;
  if (isMlbOff) return true;
  return Number(m[1]) < new Date().getUTCFullYear();
}

function isIndexable(file, pageUrl) {
  const head = fs.readFileSync(file, "utf8").slice(0, 6000);
  const low = head.toLowerCase();
  if (/<meta[^>]+name=["']robots["'][^>]*noindex/.test(low)) return false;
  if (/<meta[^>]+http-equiv=["']refresh["']/.test(low)) return false;
  // Never list a URL in sitemap.xml whose canonical points to a different URL
  // (e.g., current-week /nfl/week/2026-week-12/ or /nfl/anytime-touchdowns/2026-week-12/,
  // or dated NFL game archive pages canonicalized to evergreen /nfl/matchups/<pair>/).
  const cm = head.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
  if (cm && pageUrl && cm[1] !== ORIGIN + pageUrl) return false;
  return true;
}

function listPages(root) {
  const out = [];
  (function walk(dir, rel) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      if (!e.isFile() || !e.name.endsWith(".html") || e.name === "404.html") continue;
      const file = path.join(dir, e.name);
      const pageUrl = e.name === "index.html" ? (rel ? `/${rel}/` : "/") : `/${rel ? rel + "/" : ""}${e.name}`;
      if (!isIndexable(file, pageUrl)) continue;
      out.push(pageUrl);
    }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith(".") || (rel === "" && SKIP.has(e.name))) continue;
      walk(path.join(dir, e.name), rel ? `${rel}/${e.name}` : e.name);
    }
  })(root, "");
  return out.filter(p => !leftOut(root, p)).sort((a, b) => (a === "/" ? -1 : b === "/" ? 1 : a.localeCompare(b)));
}

function render(pages, mods = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`
    + pages.map(p => `  <url><loc>${ORIGIN}${p}</loc>${mods[p] ? `<lastmod>${mods[p]}</lastmod>` : ""}</url>`).join("\n") + `\n</urlset>\n`;
}

/*
  <lastmod> = the date the page last really changed (Lynold, 2026-11-25, from the SEO spec: "never a hardcoded
  build timestamp on unchanged pages"). No state file: a page this run changed or added (git status: modified or
  new, against the last commit) gets today; every other page keeps the date already in sitemap.xml. A page with no
  date yet gets the date of its last commit when git history has it, else today.
*/
const pageFile = p => p.endsWith("/") ? p.slice(1) + "index.html" : p.slice(1);
function changedFiles(root) {
  try {
    const out = require("child_process").execFileSync("git", ["status", "--porcelain", "--untracked-files=all", "--", "."], { cwd: root, maxBuffer: 64 << 20 }).toString();
    return new Set(out.split("\n").filter(Boolean).map(l => l.slice(3).replace(/^"|"$/g, "").split(" -> ").pop()));
  } catch (e) { return null; }
}
function lastCommitDates(root, files) {
  const out = {};
  if (!files.length) return out;
  try {
    const log = require("child_process").execFileSync("git", ["log", "--format=@%cI", "--name-only", "--", ...files], { cwd: root, maxBuffer: 256 << 20 }).toString();
    let d = null;
    for (const line of log.split("\n")) {
      if (line.startsWith("@")) d = new Date(Date.parse(line.slice(1)) - 5 * 3600e3).toISOString().slice(0, 10);   // New York date
      else if (line && d && !out[line]) out[line] = d;
    }
  } catch (e) {}
  return out;
}
function lastmods(root, pages) {
  const today = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);   // New York date (EST)
  const prev = {};
  const file = path.join(root, "sitemap.xml");
  if (fs.existsSync(file)) for (const m of fs.readFileSync(file, "utf8").matchAll(/<loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?/g))
    if (m[2]) prev[m[1].slice(ORIGIN.length)] = m[2];
  const changed = changedFiles(root);
  const need = pages.filter(p => !prev[p] && !(changed && changed.has(pageFile(p))));
  const hist = lastCommitDates(root, need.map(pageFile));
  const mods = {};
  for (const p of pages) {
    if (changed && changed.has(pageFile(p))) mods[p] = today;
    else mods[p] = prev[p] || hist[pageFile(p)] || today;
  }
  return mods;
}

// NFL and NBA game pages older than 7 days get <meta name="robots" content="noindex, follow"> and so leave the
// sitemap (Lynold, 2026-11-22, chose the outside review's advice: Google had 585 pages "Discovered, currently not
// indexed", most of them dated game pages nobody searches after the game). Upcoming and recent games stay indexable;
// old pages stay on the site and keep passing links. Runs before every sitemap write, so a page re-rendered later
// gets the tag back on the next run.
const STALE_DAYS = 7;
const GAME_DIR = /-prediction-odds-(\d{4}-\d{2}-\d{2})(-game-\d)?$/;
const ROBOTS_STALE = '<meta name="robots" content="noindex, follow">';
function etToday() { return new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10); }
function markStaleGames(root, today = etToday()) {
  const cutoff = new Date(Date.parse(today + "T00:00:00Z") - STALE_DAYS * 864e5).toISOString().slice(0, 10);
  let n = 0;
  for (const sport of ["nfl", "nba"]) {
    const dir = path.join(root, sport);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      const m = GAME_DIR.exec(name);
      if (!m || m[1] >= cutoff) continue;
      const f = path.join(dir, name, "index.html");
      if (!fs.existsSync(f)) continue;
      const html = fs.readFileSync(f, "utf8");
      const head = html.slice(0, 6000);
      if (/<meta[^>]+http-equiv=["']refresh["']/i.test(head) || /<meta[^>]+name=["']robots["'][^>]*noindex/i.test(head)) continue;
      let out;
      if (/<meta[^>]+name=["']robots["'][^>]*>/i.test(head)) out = html.replace(/<meta[^>]+name=["']robots["'][^>]*>/i, ROBOTS_STALE);
      else if (/<head[^>]*>/i.test(html)) out = html.replace(/<head[^>]*>/i, h => h + "\n" + ROBOTS_STALE);
      else continue;
      fs.writeFileSync(f, out, "utf8"); n++;
    }
  }
  return n;
}

/*
  Dated hub pages follow the same 7 day rule (Lynold, 2026-11-25, from the SEO spec): an NFL week page
  /nfl/week/<season>-week-N/ once its last game is more than 7 days ago (dates from data/nfl/games-lite.json),
  and an NBA night page /nba/predictions/<date>/ once its date is. The weekly results pages stay indexed.
*/
function addNoindex(f) {
  if (!fs.existsSync(f)) return false;
  const html = fs.readFileSync(f, "utf8"), head = html.slice(0, 6000);
  if (/<meta[^>]+http-equiv=["']refresh["']/i.test(head) || /<meta[^>]+name=["']robots["'][^>]*noindex/i.test(head)) return false;
  let out;
  if (/<meta[^>]+name=["']robots["'][^>]*>/i.test(head)) out = html.replace(/<meta[^>]+name=["']robots["'][^>]*>/i, ROBOTS_STALE);
  else if (/<head[^>]*>/i.test(html)) out = html.replace(/<head[^>]*>/i, h => h + "\n" + ROBOTS_STALE);
  else return false;
  fs.writeFileSync(f, out, "utf8");
  return true;
}
function markStaleHubs(root, today = etToday()) {
  const cutoff = new Date(Date.parse(today + "T00:00:00Z") - STALE_DAYS * 864e5).toISOString().slice(0, 10);
  let n = 0;
  let last = {};
  try {
    for (const g of JSON.parse(fs.readFileSync(path.join(root, "data", "nfl", "games-lite.json"), "utf8")).games)
      if (g.type === "REG") { const k = `${g.season}-week-${g.week}`; if (!last[k] || g.date > last[k]) last[k] = g.date; }
  } catch (e) { last = {}; }
  const wdir = path.join(root, "nfl", "week");
  if (fs.existsSync(wdir)) for (const name of fs.readdirSync(wdir)) {
    const m = /^(\d{4})-week-(\d+)$/.exec(name);
    if (!m || !last[name] || last[name] >= cutoff) continue;
    if (addNoindex(path.join(wdir, name, "index.html"))) n++;
  }
  const ndir = path.join(root, "nba", "predictions");
  if (fs.existsSync(ndir)) for (const name of fs.readdirSync(ndir)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(name) || name >= cutoff) continue;
    if (addNoindex(path.join(ndir, name, "index.html"))) n++;
  }
  return n;
}

function writeSitemap(root) {
  markStaleGames(root);
  markStaleHubs(root);
  const pages = listPages(root);
  fs.writeFileSync(path.join(root, "sitemap.xml"), render(pages, lastmods(root, pages)), "utf8");
  return pages.length;
}

// Returns problems: dead URLs in sitemap.xml and indexable pages missing from it.
function checkSitemap(root) {
  const want = new Set(listPages(root).map(p => ORIGIN + p));
  const file = path.join(root, "sitemap.xml");
  const have = new Set(fs.existsSync(file)
    ? [...fs.readFileSync(file, "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]) : []);
  return {
    dead: [...have].filter(u => !want.has(u)),
    missing: [...want].filter(u => !have.has(u)),
  };
}

module.exports = { markStaleGames, markStaleHubs, listPages, writeSitemap, checkSitemap, leftOut, ORIGIN };
