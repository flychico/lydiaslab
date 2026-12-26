#!/usr/bin/env node
/**
 * Permanent matchup pages (Lynold, 2026-11-25, from the VegasInsider review):
 * one address per pair of teams that never changes, so it can build search
 * authority every season, the way /nfl/matchups/bears-vs-lions/ does there.
 *
 *   /nfl/matchups/<team>-vs-<team>/   nicknames in alphabetical order
 *   /nba/matchups/<team>-vs-<team>/
 *
 *   node scripts/build-matchup-pages.js [nfl|nba]   (default both)
 *
 * Each page: the next meeting with Leo's read and a link to its game page,
 * every Leo read on the pair with how it went, and the series (NFL since 2016,
 * NBA this season and last). Built only for pairs that have a Leo game page
 * this season. Indexed only while a next meeting is on Leo's schedule
 * (noindex, follow otherwise), so Google spends its visits on games people
 * search now (DEC-20261122-05). Display only: nothing here feeds Leo's numbers.
 * Shared file, owned by the Leo Manager chat.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const SEO = require("./lib/game-page-seo");

const { staticNav, staticFooter } = require("./lib/static-chrome");
const ROOT = path.join(__dirname, "..");
const ORIGIN = "https://ndhorizon.com";
const SEASON_FROM = { nfl: "2026-08-01", nba: "2026-10-01" };
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return null; } };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const longDate = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortDate = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const slugify = s => String(s).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const pct = p => Math.round(p * 100) + "%";

/** Alphabetical pair slug, the same whichever team is at home. */
const pairSlug = (a, b) => [slugify(a), slugify(b)].sort().join("-vs-");
const matchupUrl = (sport, nickA, nickB) => `/${sport}/matchups/${pairSlug(nickA, nickB)}/`;

function shell({ sport, url, title, desc, h1, body, crumbs, index }) {
  const ld = { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": ORIGIN + url + "#page", url: ORIGIN + url, name: title.replace(/\s*\|.*$/, ""), description: desc,
      publisher: { "@type": "Organization", "@id": `${ORIGIN}/#organization`, name: "New Dawn Horizon", alternateName: "ND Horizon", url: `${ORIGIN}/` }, dateModified: new Date().toISOString() },
    { "@type": "BreadcrumbList", itemListElement: crumbs.map(([name, href], i) => ({ "@type": "ListItem", position: i + 1, name, item: ORIGIN + href })) }] };
  return `<!DOCTYPE html>
<html lang="en">
<head>
${require("./lib/ga").GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${ORIGIN}${url}">${index ? "" : `\n<meta name="robots" content="noindex, follow">`}
<meta property="og:type" content="website"><meta property="og:site_name" content="New Dawn Horizon">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${ORIGIN}${url}"><meta property="og:image" content="${ORIGIN}/img/leo-card.png">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/matchup-upgrade.css?v=20261222">
<style>
.mx{max-width:900px;margin:0 auto;padding:26px 16px 40px}
.mx h1{font-size:clamp(1.5rem,4vw,2.1rem);margin:6px 0 6px}
.mx h2{font-size:1.15rem;margin:28px 0 8px;padding-bottom:6px;border-bottom:1.5px solid var(--border)}
.eyebrow{font-size:.7rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--gold-deep)}
.dim{color:var(--text-dim);font-size:.88rem}
.next{display:block;background:var(--bg-card);border:1px solid var(--accent,#C9A84C);border-radius:16px;padding:16px 18px;margin:12px 0;text-decoration:none;color:inherit;box-shadow:var(--shadow-sm)}
.next span{display:block}
.next .when{font-size:.74rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--text-dim)}
.next .big{font-size:1.25rem;font-weight:800;margin:6px 0 4px}
.next .go{font-weight:700;margin-top:8px;display:block}
.reads{list-style:none;margin:0;padding:0}
.reads li{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:11px 14px;margin:0 0 8px;font-size:.92rem;line-height:1.5}
.ok{color:var(--good);font-weight:800}.no{color:var(--danger);font-weight:800}
.series{margin:6px 0 0;padding-left:18px;line-height:1.75;font-size:.92rem}
.tag{display:inline-block;padding:0 6px;border-radius:999px;font-size:.66rem;font-weight:800;background:var(--bg-elev);border:1px solid var(--border)}
.links a{margin-right:12px;font-weight:600}
</style>
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>
</head>
<body>
${staticNav(sport)}
<main class="mx">
  <p class="eyebrow"><a href="/${sport}/scoreboard/">${sport.toUpperCase()}</a> &middot; Matchup</p>
  <h1>${esc(h1)}</h1>
${body}
</main>
${staticFooter()}<script src="/js/app.js"></script><script>renderNav("/${sport}/scoreboard/"); renderFooter();</script>
<script src="/js/matchup-upgrade.js?v=20261222" defer></script>
</body>
</html>
`;
}

function write(sport, url, html) {
  const dir = path.join(ROOT, url.replace(/^\//, ""));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), html);
}

/* ---------------- NFL (Option A: Full Evergreen Canonical Matchup Pages) ---------------- */
function nfl() {
  const TEAMS = require("./lib/nfl-teams");
  const CALLS = require("./lib/nfl-calls");
  const { page: renderGamePage, applyManual } = require("./render-nfl-matchup-pages");
  const dir = path.join(ROOT, "data/nfl/matchups");
  const review = readJson(path.join(ROOT, "data/nfl/results-review.json")) || {};
  const graded = {};
  for (const g of review.games || []) graded[`${g.date}|${g.away}|${g.home}`] = g;
  const games = [];
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort() : []) {
    if (f.slice(0, 10) < SEASON_FROM.nfl) continue;
    for (const m of readJson(path.join(dir, f)) || []) {
      if (!m.url || !m.sides) continue;
      games.push(m);
    }
  }
  const pairs = {};
  for (const m of games) {
    const key = [m.away, m.home].sort().join("|");
    (pairs[key] = pairs[key] || []).push(m);
  }
  const now = today(); let n = 0;
  const hubItems = [];
  for (const list of Object.values(pairs)) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const [t1, t2] = [list[0].away, list[0].home].sort((a, b) => TEAMS.nick(a).localeCompare(TEAMS.nick(b)));
    const N1 = TEAMS.nick(t1), N2 = TEAMS.nick(t2);
    const url = matchupUrl("nfl", N1, N2);
    // Focus game: next upcoming unplayed game, otherwise the most recent completed game so the
    // evergreen URL always carries full matchup analysis + graded results and compounds SEO authority.
    const next = list.find(m => m.date >= now && !(m.final_report && m.final_report.away_score != null));
    const focus = next || list[list.length - 1];
    // Clone so rule normalization / manual calls never mutate shared state.
    const m = JSON.parse(JSON.stringify(focus));
    if (m.leo && m.leo.game && m.leo.game.calls) m.leo.game.calls = CALLS.current(m.leo.game.calls, m.leo.game);
    applyManual(m);

    const gFocus = focus.leo && focus.leo.game;
    const fRep = focus.final_report;
    const scoreTxt = fRep && fRep.away_score != null ? `${TEAMS.nick(focus.away)} ${fRep.away_score}, ${TEAMS.nick(focus.home)} ${fRep.home_score}` : "";
    hubItems.push({
      label: `${N1} vs ${N2}`,
      url,
      t1, t2, N1, N2,
      upcoming: !!next,
      date: focus.date,
      week: focus.week || null,
      pick: gFocus && gFocus.pick ? `${TEAMS.nick(gFocus.pick)} ${pct(gFocus.prob)}` : "",
      scoreTxt,
      meetings: list.length
    });

    const reads = list.slice().reverse().map(x => {
      const g = x.leo && x.leo.game, F = x.final_report, R = graded[`${x.date}|${x.away}|${x.home}`];
      const score = F && F.away_score != null ? `${TEAMS.nick(x.away)} ${F.away_score}, ${TEAMS.nick(x.home)} ${F.home_score}` : "";
      const right = F && F.away_score != null && g && g.pick ? ((F.home_score > F.away_score ? x.home : x.away) === g.pick) : null;
      const calls = R && R.calls && R.calls.length ? " " + R.calls.map(c => `${esc(String(c.text).split(",")[0])} <span class="${c.result === "W" ? "ok" : c.result === "L" ? "no" : ""}">${c.result === "W" ? "won" : c.result === "L" ? "lost" : "push"}</span>`).join(", ") + "." : "";
      const isCurrent = x.date === m.date && x.game_id === m.game_id;
      return `<li><a href="${esc(x.url)}"><b>${esc(shortDate(x.date))}: ${esc(TEAMS.nick(x.away))} at ${esc(TEAMS.nick(x.home))}</b></a>${isCurrent ? ` <span class="rl">Shown above</span>` : ""}<br>
        ${g && g.pick ? `Leo had the ${esc(TEAMS.nick(g.pick))} at ${pct(g.prob)}.` : ""} ${score ? `Final: ${esc(score)}${right == null ? "" : right ? ` <span class="td-hit">right winner</span>` : ` <span class="td-miss">wrong winner</span>`}.` : `<span class="mut">Upcoming read.</span>`}${calls}</li>`;
    }).join("");

    const historyHtml = `
  <h2 class="sec" id="archive">${esc(N1)} vs ${esc(N2)} matchup archive</h2>
  <ul class="mx-reads">${reads}</ul>
  <style>.mx-reads{list-style:none;margin:0;padding:0}.mx-reads li{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:11px 14px;margin:0 0 8px;font-size:.9rem;line-height:1.5}</style>`;

    const html = SEO.withReadTime(renderGamePage(m, {
      evergreen: true,
      canonicalPath: url,
      noindex: false,
      historyHtml
    }));
    write("nfl", url, html);
    n++;
  }

  // Plain /nfl/matchups/ hub (OD-13): links every evergreen /nfl/matchups/<pair>/ page so none sit orphaned in the sitemap.
  const upcoming = hubItems.filter(x => x.upcoming).sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
  const alpha = hubItems.slice().sort((a, b) => a.label.localeCompare(b.label));
  const upHtml = upcoming.length
    ? `<h2>Upcoming NFL matchups (${upcoming.length})</h2>
  <ul class="hub-grid" id="mx-up">${upcoming.map(x => `<li data-q="${esc((x.label + " " + x.t1 + " " + x.t2).toLowerCase())}"><a href="${esc(x.url)}"><b>${esc(x.label)}</b><span>${x.week ? `Week ${x.week} &middot; ` : ""}${esc(shortDate(x.date))}${x.pick ? ` &middot; Leo ${esc(x.pick)}` : ""}</span></a></li>`).join("")}</ul>`
    : "";
  const allHtml = `<h2>All 2026 NFL matchups (${alpha.length})</h2>
  <ul class="hub-grid" id="mx-all">${alpha.map(x => `<li data-q="${esc((x.label + " " + x.t1 + " " + x.t2).toLowerCase())}"><a href="${esc(x.url)}"><b>${esc(x.label)}</b><span>${x.upcoming ? (x.week ? `Week ${x.week} &middot; ` : "") + esc(shortDate(x.date)) : x.scoreTxt ? esc(x.scoreTxt) : esc(shortDate(x.date))}${x.meetings > 1 ? ` &middot; ${x.meetings} games` : ""}</span></a></li>`).join("")}</ul>`;
  const hubBody = `
  <p class="dim">Permanent matchup pages for all ${alpha.length} NFL pairings Leo has covered in 2026. Each page keeps the next meeting up top and the full graded archive underneath.</p>
  <p class="links"><a href="/nfl/week/">This week&rsquo;s card</a> <a href="/nfl/games/">Every NFL game</a> <a href="/nfl/teams/">NFL teams</a> <a href="/nfl/anytime-touchdowns/">Anytime touchdowns</a> <a href="/nfl/results/">Leo&rsquo;s NFL record</a></p>
  <div class="hub-search"><input type="search" id="mx-q" placeholder="Filter by team (e.g. Bills, 49ers, KC)..." aria-label="Filter NFL matchups by team"><span class="dim" id="mx-cnt"></span></div>
  ${upHtml}
  ${allHtml}
  <style>
  .hub-search{display:flex;align-items:center;gap:12px;margin:16px 0 8px;flex-wrap:wrap}
  .hub-search input{flex:1;min-width:220px;max-width:380px;padding:9px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-card);color:var(--text);font-size:.92rem}
  .hub-grid{list-style:none;margin:10px 0 24px;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}
  .hub-grid li a{display:block;background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:10px 12px;text-decoration:none;color:inherit;transition:border-color .15s}
  .hub-grid li a:hover{border-color:#C9A84C}
  .hub-grid li b{display:block;font-size:.94rem;line-height:1.25}
  .hub-grid li span{display:block;font-size:.78rem;color:var(--text-dim);margin-top:3px}
  </style>
  <script>(function(){var q=document.getElementById("mx-q"),cnt=document.getElementById("mx-cnt");if(!q)return;q.addEventListener("input",function(){var s=q.value.trim().toLowerCase(),shown=0;document.querySelectorAll("#mx-all li").forEach(function(li){var ok=!s||li.getAttribute("data-q").indexOf(s)>=0;li.style.display=ok?"":"none";if(ok)shown++;});document.querySelectorAll("#mx-up li").forEach(function(li){li.style.display=(!s||li.getAttribute("data-q").indexOf(s)>=0)?"":"none";});cnt.textContent=s?(shown+" matching matchups"):"";});})();</script>`;
  const hubHtml = shell({
    sport: "nfl",
    url: "/nfl/matchups/",
    title: "NFL Matchups 2026: Every Head-to-Head Prediction & Archive | Leo by ND Horizon",
    desc: `All ${alpha.length} evergreen NFL matchup pages from Leo in 2026: win chances, spreads, totals, injuries and graded history for every pairing.`,
    h1: "NFL Matchups: Every 2026 Pairing",
    body: hubBody,
    index: true,
    crumbs: [["Leo", "/"], ["NFL", "/nfl/scoreboard/"], ["Matchups", "/nfl/matchups/"]]
  }).replace('renderNav("/nfl/scoreboard/")', 'renderNav("/nfl/matchups/")');
  write("nfl", "/nfl/matchups/", hubHtml);
  return n;
}

/* ---------------- NBA (Option A: Full Evergreen Canonical Matchup Pages) ---------------- */
function nba() {
  const URLS = require("./lib/nba-urls");
  const EX = require("./lib/nba-page-extras");
  const { page: renderNbaPage } = require("./render-nba-matchup-pages");
  const dir = path.join(ROOT, "data/nba");
  const results = {};
  for (const g of (readJson(path.join(dir, "results.json")) || {}).games || []) results[g.game_id] = g;
  const games = [];
  for (const f of fs.readdirSync(dir).filter(n => /^picks-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort()) {
    const date = f.slice(6, 16); if (date < SEASON_FROM.nba) continue;
    const card = readJson(path.join(dir, f)) || {};
    for (const g of card.games || []) {
      if (!g.leo || !g.away || !g.home || /^tbd$/i.test(g.away) || /^tbd$/i.test(g.home) || /^tbd$/i.test(g.away_name || "") || /^tbd$/i.test(g.home_name || "")) continue;
      const url = `/nba/${URLS.gameSlug(g)}/`;
      games.push({ ...g, date, url, _generated_at: card.generated_at || null });
    }
  }
  const pairs = {};
  for (const g of games) { const key = [g.away, g.home].sort().join("|"); (pairs[key] = pairs[key] || []).push(g); }
  const now = today(); let n = 0;
  const hubItems = [];
  for (const list of Object.values(pairs)) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const nm = (ab, full) => URLS.nick(ab, full);
    const sides = [[list[0].away, list[0].away_name], [list[0].home, list[0].home_name]].sort((a, b) => nm(...a).localeCompare(nm(...b)));
    const [[t1, F1], [t2, F2]] = sides, N1 = nm(t1, F1), N2 = nm(t2, F2);
    const url = matchupUrl("nba", N1, N2);
    // Focus game: next upcoming unplayed game, otherwise the most recent completed game so the
    // evergreen URL always carries full matchup analysis + graded archive and compounds SEO authority.
    const next = list.find(g => g.date >= now && !g.completed && !results[g.game_id]);
    const focus = next || list[list.length - 1];
    const rFocus = results[focus.game_id];
    const favFocus = focus.leo.p_home >= 0.5 ? nm(focus.home, focus.home_name) : nm(focus.away, focus.away_name);
    const pFocus = Math.max(focus.leo.p_home, 1 - focus.leo.p_home);
    const scoreTxt = rFocus && rFocus.home_score != null ? `${nm(focus.away, focus.away_name)} ${rFocus.away_score}, ${nm(focus.home, focus.home_name)} ${rFocus.home_score}` : "";
    hubItems.push({
      label: `${N1} vs ${N2}`,
      url,
      t1, t2, N1, N2,
      upcoming: !!next,
      date: focus.date,
      pick: `${favFocus} ${pct(pFocus)}`,
      scoreTxt,
      meetings: list.length
    });

    const reads = list.slice().reverse().map(g => {
      const r = results[g.game_id], L = g.leo, fav = L.p_home >= 0.5 ? g.home : g.away;
      const favN = nm(fav, fav === g.home ? g.home_name : g.away_name), p = Math.max(L.p_home, 1 - L.p_home);
      const fin = r && r.home_score != null ? `Final: ${nm(g.away, g.away_name)} ${r.away_score}, ${nm(g.home, g.home_name)} ${r.home_score}` : "";
      const right = fin ? ((r.home_score > r.away_score ? g.home : g.away) === fav) : null;
      const pick = r && r.pick_result && !r.pick_replay ? ` Leo Pick ${esc(URLS.nick(r.pick_team))} <span class="${r.pick_result === "win" ? "ok" : "no"}">${r.pick_result === "win" ? "won" : "lost"}</span>.` : "";
      const isCurrent = g.date === focus.date && g.game_id === focus.game_id;
      return `<li><a href="${esc(g.url)}"><b>${esc(shortDate(g.date))}: ${esc(nm(g.away, g.away_name))} at ${esc(nm(g.home, g.home_name))}</b></a>${isCurrent ? ` <span class="tag">Shown above</span>` : ""}<br>
        Leo had the ${esc(favN)} at ${pct(p)}. ${fin ? `${esc(fin)}${right ? ` <span class="ok">right winner</span>` : ` <span class="no">wrong winner</span>`}.` : `<span class="dim">Upcoming read.</span>`}${pick}</li>`;
    }).join("");

    const M = EX.meetings({ away: t1, home: t2, date: "9999-12-31" });
    const tally = arr => { const a = arr.filter(x => (x.hs > x.as ? x.home : x.away) === t1).length; return [a, arr.length - a]; };
    const seriesLine = x => { const aw = x.as > x.hs, W = aw ? x.away : x.home, Lz = aw ? x.home : x.away;
      return `<li><span class="dim">${esc(shortDate(x.date))}</span> ${esc(URLS.nick(W))} beat the ${esc(URLS.nick(Lz))} ${Math.max(x.hs, x.as)}-${Math.min(x.hs, x.as)}</li>`; };
    const seriesBlock = (arr, label) => { if (!arr.length) return ""; const [a, b] = tally(arr);
      return `<p style="margin:8px 0 4px"><b>${a === b ? `Split ${a}-${b}` : `${esc(a > b ? N1 : N2)} ${Math.max(a, b)}-${Math.min(a, b)}`}</b> ${label}</p><ul class="mx-series">${arr.slice().sort((x, y) => y.date.localeCompare(x.date)).map(seriesLine).join("")}</ul>`; };

    const historyHtml = `
  <h2 id="archive">${esc(N1)} vs ${esc(N2)} matchup archive</h2>
  <ul class="mx-reads">${reads}</ul>
  ${seriesBlock(M.now, "this season")}
  ${M.lastSeason ? seriesBlock(M.last, "last season") : ""}
  <style>.mx-reads{list-style:none;margin:0;padding:0}.mx-reads li{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:11px 14px;margin:0 0 8px;font-size:.9rem;line-height:1.5}.mx-series{margin:4px 0 10px;padding-left:18px;font-size:.88rem;line-height:1.7}</style>`;

    const html = SEO.withReadTime(renderNbaPage(focus, rFocus, {
      evergreen: true,
      canonicalPath: url,
      noindex: false,
      historyHtml,
      generatedAt: focus._generated_at
    }));
    write("nba", url, html);
    n++;
  }

  // Plain /nba/matchups/ hub (mirrors /nfl/matchups/): links every evergreen /nba/matchups/<pair>/ page so none sit orphaned.
  const upcoming = hubItems.filter(x => x.upcoming).sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
  const alpha = hubItems.slice().sort((a, b) => a.label.localeCompare(b.label));
  const upHtml = upcoming.length
    ? `<h2>Upcoming NBA matchups (${upcoming.length})</h2>
  <ul class="hub-grid" id="mx-up">${upcoming.map(x => `<li data-q="${esc((x.label + " " + x.t1 + " " + x.t2).toLowerCase())}"><a href="${esc(x.url)}"><b>${esc(x.label)}</b><span>${esc(shortDate(x.date))}${x.pick ? ` &middot; Leo ${esc(x.pick)}` : ""}</span></a></li>`).join("")}</ul>`
    : "";
  const allHtml = `<h2>All 2026&ndash;27 NBA matchups (${alpha.length})</h2>
  <ul class="hub-grid" id="mx-all">${alpha.map(x => `<li data-q="${esc((x.label + " " + x.t1 + " " + x.t2).toLowerCase())}"><a href="${esc(x.url)}"><b>${esc(x.label)}</b><span>${x.upcoming ? esc(shortDate(x.date)) : x.scoreTxt ? esc(x.scoreTxt) : esc(shortDate(x.date))}${x.meetings > 1 ? ` &middot; ${x.meetings} games` : ""}</span></a></li>`).join("")}</ul>`;
  // Item 15: Leo's Best Leans Tonight block on /nba/matchups/ hub (focus types: REB under, AST under, PRA over)
  const bestLeansHtml = (() => {
    const isBest = c => (c.market === "reb" && c.side === "under") || (c.market === "ast" && c.side === "under") || (c.market === "pra" && c.side === "over");
    const slugP = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const mkLbl = m => ({ pts: "PTS", reb: "REB", ast: "AST", pra: "PRA" }[m] || String(m || "").toUpperCase());
    const fmtO = o => o == null ? "" : (Number(o) > 0 ? `+${o}` : `${o}`);
    const rec = readJson(path.join(ROOT, "data/nba/prop-picks/record.json"));
    const todayIso = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const dayDoc = readJson(path.join(ROOT, `data/nba/prop-picks/${todayIso}.json`));
    const best = ((dayDoc && dayDoc.calls) || []).filter(c => c.source === "lean" && isBest(c)).sort((a, b) => (b.lean_score || 0) - (a.lean_score || 0)).slice(0, 10);
    if (!best.length || !require("./lib/lean-cutover").leansPublic(todayIso)) return "";
    const allB = ((rec && rec.days) || []).flatMap(d => d.calls || []).filter(c => isBest(c) && (c.result === "W" || c.result === "L"));
    const bw = allB.filter(c => c.result === "W").length, bl = allB.filter(c => c.result === "L").length;
    const bu = allB.reduce((s, c) => s + (Number(c.units) || 0), 0);
    const recBit = (bw + bl) ? ` &middot; Best Leans ${bw}-${bl} (${bu >= 0 ? "+" : ""}${bu.toFixed(2)}u since Dec 16)` : "";
    const cards = best.map((c, i) => `<a href="/nba/players/${esc(slugP(c.player))}/" style="display:block;background:#fff;border:1px solid #DFD4BC;border-top:2px solid #C9A84C;border-radius:10px;padding:9px 11px;text-decoration:none;color:#1A2535">
      <div style="font-size:.7rem;font-weight:800;color:#8A6816;text-transform:uppercase;letter-spacing:.05em">#${i + 1} Best Lean &middot; ${esc(c.team)}</div>
      <div style="font-weight:800;font-size:.92rem;margin-top:2px">${esc(c.player)}</div>
      <div style="font-size:.82rem;font-weight:700;color:#1A2535;margin-top:2px">${c.side === "under" ? "Under" : "Over"} ${esc(c.line)} ${esc(mkLbl(c.market))} ${esc(fmtO(c.price))}</div>
      <div style="font-size:.74rem;color:#5A6475;margin-top:2px">Leo projects ${esc(c.proj)}</div>
    </a>`).join("");
    return `<section id="best-leans" aria-label="Leo's Best Leans Tonight" style="background:#FAF7F0;border:1px solid #DFD4BC;border-top:3px solid #C9A84C;border-radius:14px;padding:14px 16px;margin:14px 0 18px">
      <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:6px;margin-bottom:10px">
        <div><div style="font-size:.7rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#8A6816">Leo&rsquo;s Best Leans Tonight (${best.length})${recBit}</div><h2 style="margin:2px 0 0;font-size:1.15rem">Top Graded Player Leans</h2></div>
        <a href="/nba/tools/player-props/" style="font-size:.82rem;font-weight:700;color:#8A6816;text-decoration:none">Full props board &rarr;</a>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px">${cards}</div>
    </section>`;
  })();
  const hubBody = `
  <p class="dim">Permanent matchup pages for all ${alpha.length} NBA pairings Leo has covered this season. Each page keeps the next meeting up top and the full graded archive underneath.</p>
  <p class="links"><a href="/nba/scoreboard/">Tonight&rsquo;s NBA card</a> <a href="/nba/predictions/">NBA predictions by night</a> <a href="/nba/tools/player-props/">NBA player props</a> <a href="/nba/teams/">NBA teams</a> <a href="/nba/results/">Leo&rsquo;s NBA record</a></p>
  ${bestLeansHtml}
  <div class="hub-search"><input type="search" id="mx-q" placeholder="Filter by team (e.g. Lakers, Celtics, OKC)..." aria-label="Filter NBA matchups by team"><span class="dim" id="mx-cnt"></span></div>
  ${upHtml}
  ${allHtml}
  <style>
  .hub-search{display:flex;align-items:center;gap:12px;margin:16px 0 8px;flex-wrap:wrap}
  .hub-search input{flex:1;min-width:220px;max-width:380px;padding:9px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-card);color:var(--text);font-size:.92rem}
  .hub-grid{list-style:none;margin:10px 0 24px;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}
  .hub-grid li a{display:block;background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:10px 12px;text-decoration:none;color:inherit;transition:border-color .15s}
  .hub-grid li a:hover{border-color:#C9A84C}
  .hub-grid li b{display:block;font-size:.94rem;line-height:1.25}
  .hub-grid li span{display:block;font-size:.78rem;color:var(--text-dim);margin-top:3px}
  </style>
  <script>(function(){var q=document.getElementById("mx-q"),cnt=document.getElementById("mx-cnt");if(!q)return;q.addEventListener("input",function(){var s=q.value.trim().toLowerCase(),shown=0;document.querySelectorAll("#mx-all li").forEach(function(li){var ok=!s||li.getAttribute("data-q").indexOf(s)>=0;li.style.display=ok?"":"none";if(ok)shown++;});document.querySelectorAll("#mx-up li").forEach(function(li){li.style.display=(!s||li.getAttribute("data-q").indexOf(s)>=0)?"":"none";});cnt.textContent=s?(shown+" matching matchups"):"";});})();</script>`;
  const hubHtml = shell({
    sport: "nba",
    url: "/nba/matchups/",
    title: "NBA Matchups 2026-27: Every Head-to-Head Prediction & Archive | Leo by ND Horizon",
    desc: `All ${alpha.length} evergreen NBA matchup pages from Leo: win chances, spreads, injuries and graded history for every pairing.`,
    h1: "NBA Matchups: Every 2026-27 Pairing",
    body: hubBody,
    index: true,
    crumbs: [["Leo", "/"], ["NBA", "/nba/scoreboard/"], ["Matchups", "/nba/matchups/"]]
  }).replace('renderNav("/nba/scoreboard/")', 'renderNav("/nba/matchups/")');
  write("nba", "/nba/matchups/", hubHtml);
  return n;
}
let _pks; const PKS = () => _pks || (_pks = require("./lib/nba-picks"));

module.exports = { matchupUrl, pairSlug, nfl, nba };

if (require.main === module) {
  const which = process.argv[2];
  if (!which || which === "nfl") console.log(`NFL matchup pages: ${nfl()}`);
  if (!which || which === "nba") console.log(`NBA matchup pages: ${nba()}`);
  console.log(`sitemap.xml: ${require("./lib/sitemap").writeSitemap(ROOT)} pages`);
}
