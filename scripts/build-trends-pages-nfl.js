#!/usr/bin/env node
/*
 * Leo Trends Phase 2 (TRENDS_FOUNDATION.md): one static, indexable page per strong library trend,
 * plus data/trends/nfl-game-trends.json (library trends that fit each upcoming game, by game id)
 * for the "Trends for this game" block on matchup pages.
 *
 * Reads data/trends/nfl-games.json and nfl-library.json (scripts/build-trends-nfl.js runs first).
 * Writes nfl/trends/<slug>/index.html and refreshes the hub's "Trend pages" list.
 * Past results, not predictions; nothing here feeds a Leo call.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const { NAMES, nick } = require("./lib/nfl-teams.js");

const G = JSON.parse(fs.readFileSync(path.join(ROOT, "data/trends/nfl-games.json"), "utf8"));
const LIB = JSON.parse(fs.readFileSync(path.join(ROOT, "data/trends/nfl-library.json"), "utf8"));
const C = G.cols;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const slug = (s) => s.toLowerCase().replace(/\(([^)]*)\)/g, "$1").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Same mapping the explorer uses (js/trends.js), so "Open in the explorer" lands on the same record.
const ROLE = {
  "favorites": { role: "fav" }, "underdogs": { role: "dog" },
  "small favorites (1 to 3)": { role: "fav", smin: "-3", smax: "-1" }, "big favorites (7 or more)": { role: "fav", smax: "-7" },
  "small underdogs (1 to 3)": { role: "dog", smin: "1", smax: "3" }, "big underdogs (7 or more)": { role: "dog", smin: "7" }
};
const SITU = {
  "": {}, "after a loss": { prev: "l" }, "after a win": { prev: "w" }, "after a loss by 14 or more": { prevmax: "-14" }, "after a win by 14 or more": { prevmin: "14" },
  "after failing to cover": { prevats: "n" }, "after covering": { prevats: "c" }, "off a bye": { rest: "bye" }, "on short rest": { rest: "short" },
  "in division games": { div: "y" }, "outside the division": { div: "n" }, "in prime time": { prime: "y" }, "on a 3 game losing streak or worse": { lstk: "3" },
  "with more rest than the opponent": { rest: "more" }
};
const from = G.last_season - 9;
function fits(i, q) {
  if (C.post[i] || C.s[i] < from || C.sl[i] == null) return false;
  if (q.venue === "home" ? C.ha[i] !== 1 : C.ha[i] !== 0) return false;
  const sl = C.sl[i];
  const r = { "favorites": sl < 0, "underdogs": sl > 0, "small favorites (1 to 3)": sl <= -1 && sl >= -3, "big favorites (7 or more)": sl <= -7, "small underdogs (1 to 3)": sl >= 1 && sl <= 3, "big underdogs (7 or more)": sl >= 7 }[q.role];
  if (!r) return false;
  const rs = C.rst[i], o = C.ors[i];
  const s = {
    "": true, "after a loss": C.pW[i] === 0, "after a win": C.pW[i] === 1, "after a loss by 14 or more": C.pM[i] != null && C.pM[i] <= -14, "after a win by 14 or more": C.pM[i] != null && C.pM[i] >= 14,
    "after failing to cover": C.pA[i] === 0, "after covering": C.pA[i] === 1, "off a bye": rs != null && rs >= 13, "on short rest": rs != null && rs <= 5,
    "in division games": C.dv[i] === 1, "outside the division": C.dv[i] === 0, "in prime time": C.pt[i] === 1, "on a 3 game losing streak or worse": C.stk[i] <= -3,
    "with more rest than the opponent": rs != null && o != null && rs > o
  }[q.situation];
  return !!s;
}
const fmtDate = (d) => { const s = String(d); return s.slice(4, 6) + "/" + s.slice(6) + "/" + s.slice(0, 4); };
const sp = (x) => (x > 0 ? "+" : "") + x;

const nav = (fs.readFileSync(path.join(ROOT, "nfl/trends/index.html"), "utf8").match(/<nav id="nav">[\s\S]*?<\/nav>/) || [""])[0];
const foot = (fs.readFileSync(path.join(ROOT, "nfl/trends/index.html"), "utf8").match(/<footer id="footer">[\s\S]*?<\/footer>/) || [""])[0];

const made = [];
const gameTrends = {};
const keep = LIB.trends.filter((t) => SITU[t.q.situation] !== undefined).slice(0, 24);
for (const t of keep) {
  const rows = [];
  const seasons = {};
  for (let i = 0; i < C.s.length; i++) {
    if (!fits(i, t.q)) continue;
    if (C.pf[i] == null) continue;
    const m = C.pf[i] - C.pa[i] + C.sl[i];
    const g = m > 0 ? 1 : m < 0 ? 0 : 0.5;
    rows.push([i, g]);
    seasons[C.s[i]] = seasons[C.s[i]] || [0, 0, 0];
    seasons[C.s[i]][g === 1 ? 0 : g === 0 ? 1 : 2]++;
  }
  const s = slug(t.title + " ats");
  const dir = path.join(ROOT, "nfl/trends", s);
  const hash = new URLSearchParams(Object.assign({ m: "ats", from: String(from), type: "reg", venue: t.q.venue }, ROLE[t.q.role], SITU[t.q.situation])).toString();
  const up = (t.upcoming || []);
  for (const u of up) { (gameTrends[u.gid] = gameTrends[u.gid] || []).push({ team: u.team, spread: u.spread, title: t.title, w: t.w, l: t.l, p: t.p, pct: t.pct, url: "/nfl/trends/" + s + "/" }); }
  const head = t.title + " against the spread: " + t.w + "-" + t.l + (t.p ? "-" + t.p : "") + " since " + from;
  const desc = t.title + " went " + t.w + "-" + t.l + (t.p ? "-" + t.p : "") + " against the spread (" + t.pct + "%) in the " + LIB.window + ", " + sp(t.units) + " units at -110, winning record in " + t.seasons_up + " of " + t.seasons + " seasons. Every game, every season and this week's games that fit.";
  const last = rows.slice(-20).reverse();
  const seasonRows = Object.keys(seasons).sort().map((y) => { const [w, l, p] = seasons[y]; return "<tr><td>" + y + "</td><td>" + w + "-" + l + (p ? "-" + p : "") + '</td><td class="' + (w > l ? "up" : w < l ? "down" : "") + '">' + (w + l ? (100 * w / (w + l)).toFixed(1) : "0.0") + "%</td></tr>"; }).join("");
  const upHtml = up.length ? up.map((u) => "<li><strong>" + esc(nick(u.team)) + " " + sp(u.spread) + "</strong> " + (t.q.venue === "home" ? "vs " : "at ") + esc(nick(u.opp)) + ' <span class="dim">' + fmtDate(u.date) + "</span></li>").join("") : '<li class="dim">No game on this week&rsquo;s schedule fits right now. This page updates every day.</li>';
  const faq = [
    ["How have " + t.title.toLowerCase() + " done against the spread?", "In the " + LIB.window + " they went " + t.w + "-" + t.l + (t.p ? " with " + t.p + " pushes" : "") + ", " + t.pct + "% against the closing spread, " + sp(t.units) + " units at -110."],
    ["Is this trend likely to continue?", "Not necessarily. Leo searched " + LIB.searched + " combinations to find the strongest trends, and with that many tries some records this far from 50% happen by luck. It had a winning record in " + t.seasons_up + " of " + t.seasons + " seasons. Treat it as a question to look into, not a prediction."],
    ["Which games fit this week?", up.length ? up.map((u) => nick(u.team) + " " + sp(u.spread)).join(", ") + "." : "None right now. The page updates every day as lines post."]
  ];
  const ld = { "@context": "https://schema.org", "@graph": [
    { "@type": "Article", headline: head, description: desc, dateModified: G.updated_at, author: { "@type": "Organization", name: "Leo by New Dawn Horizon" }, publisher: { "@id": "https://ndhorizon.com/#organization" }, mainEntityOfPage: "https://ndhorizon.com/nfl/trends/" + s + "/" },
    { "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
    { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "NFL Trends", item: "https://ndhorizon.com/nfl/trends/" }, { "@type": "ListItem", position: 2, name: t.title, item: "https://ndhorizon.com/nfl/trends/" + s + "/" }] }
  ] };
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<script async src="https://www.googletagmanager.com/gtag/js?id=G-XVWTMDNBJK"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','G-XVWTMDNBJK');</script>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc("NFL " + t.title.charAt(0).toLowerCase() + t.title.slice(1) + " ATS: " + t.w + "-" + t.l + " since " + from + " | Leo Trends")}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="New Dawn Horizon">
<meta property="og:title" content="${esc(head)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="https://ndhorizon.com/nfl/trends/${s}/">
<meta property="og:image" content="https://ndhorizon.com/img/leo-card.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="https://ndhorizon.com/nfl/trends/${s}/">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/trends.css?v=20261215">
<script type="application/ld+json">${JSON.stringify(ld)}</script>
</head>
<body>
${nav}
<main class="tr-wrap">
  <header class="tr-hero">
    <p class="eyebrow"><a href="/nfl/trends/">NFL Trends</a> &middot; Spread &middot; ${esc(LIB.window)}</p>
    <h1>${esc(head)}</h1>
    <p class="subtitle">${esc(t.title)} ${t.pct >= 50 ? "have covered" : "have covered only"} ${t.pct}% of the time, ${sp(t.units)} units at -110, with a winning record in ${t.seasons_up} of ${t.seasons} seasons.</p>
    <p class="tr-updated">Updated ${G.updated_at.slice(0, 10)} &middot; closing lines from the open nflverse data &middot; past results, not predictions</p>
  </header>
  <div class="tr-top">
    <section class="tr-panel">
      <div id="tr-card-host"></div>
      <div class="tc-bar">
        <button type="button" class="tc-png" id="tr-card-png">Download PNG Card</button>
        <button type="button" class="tc-x" id="tr-card-x">Post on X</button>
        <a class="btn" style="padding:8px 14px;font-size:.85rem" href="/nfl/trends/#${hash}">Customize in Explorer &rarr;</a>
      </div>
      <p class="tr-warn">Leo searched ${LIB.searched} combinations to find the strongest trends; with that many tries some records this far from 50% happen by luck. Past results, not predictions. Leo does not use trends in its calls.</p>
    </section>
    <section class="tr-panel">
      <h2 class="tr-h">This week&rsquo;s games that fit</h2>
      <ul class="tr-up">${upHtml}</ul>
      <p class="tr-warn"><a href="/nfl/previews/">See Leo&rsquo;s own calls for these games &rarr;</a></p>
    </section>
    <section class="tr-signup" id="signup" data-leo-top-signup aria-label="Free Leo card by email">
      <p><strong>Trends tell you what happened.</strong> Leo&rsquo;s free card tells you what its model thinks happens next, before every game, graded in public.</p>
      <form class="lydia-signup-form" data-list="free-preview" data-thanks="You are on the list.">
        <input type="email" name="email" required placeholder="you@email.com" aria-label="Email">
        <input type="hidden" name="bot-field">
        <button type="submit">Get the free card</button>
      </form>
    </section>
    <section class="tr-panel">
      <div class="tr-grid2" style="margin-top:0">
        <div><h2 class="tr-h">Season by season</h2><div class="tr-tablewrap"><table class="tr-log"><thead><tr><th>Season</th><th>Record</th><th>Win rate</th></tr></thead><tbody>${seasonRows}</tbody></table></div></div>
        <div><h2 class="tr-h">Latest 20 games</h2><div class="tr-tablewrap"><table class="tr-log"><thead><tr><th>Date</th><th>Game</th><th>Score</th><th>Line</th><th></th></tr></thead><tbody>${last.map(([i, g]) => "<tr><td>" + fmtDate(C.d[i]) + "</td><td>" + esc(nick(C.tm[i]) + (C.ha[i] === 1 ? " vs " : " at ") + nick(C.op[i])) + "</td><td>" + C.pf[i] + "-" + C.pa[i] + "</td><td>" + sp(C.sl[i]) + '</td><td class="' + (g === 1 ? "up" : g === 0 ? "down" : "") + '">' + (g === 1 ? "W" : g === 0 ? "L" : "P") + "</td></tr>").join("")}</tbody></table></div></div>
      </div>
    </section>
    <section class="tr-panel tr-faq">
      <h2 class="tr-h">Questions</h2>
      ${faq.map(([q, a]) => "<h3>" + esc(q) + "</h3><p>" + esc(a) + "</p>").join("")}
      <p style="margin-top:12px"><a href="/nfl/trends/">Build your own NFL trend &rarr;</a></p>
    </section>
  </div>
</main>
${foot}
<script src="/js/app.js"></script>
<script>renderNav("/nfl/trends/"); renderFooter();</script>
<script src="/js/trend-card.js?v=20261215"></script>
<script>
(function(){
  if (!window.LeoTrendCard) return;
  const payload = ${JSON.stringify((() => {
    const curve = [0];
    let runU = 0;
    for (const [, g] of rows) {
      runU += g === 1 ? (100 / 110) : g === 0 ? -1 : 0;
      curve.push(+runU.toFixed(2));
    }
    const sampled = curve.length > 100 ? curve.filter((_, idx) => idx === 0 || idx === curve.length - 1 || idx % Math.ceil(curve.length / 100) === 0) : curve;
    const l10 = rows.slice(-10);
    const l10w = l10.filter(x => x[1] === 1).length, l10l = l10.filter(x => x[1] === 0).length, l10p = l10.filter(x => x[1] === 0.5).length;
    let stk = 0, sv = null;
    for (let k = rows.length - 1; k >= 0; k--) {
      if (rows[k][1] === 0.5) continue;
      if (sv == null) sv = rows[k][1];
      if (rows[k][1] !== sv) break;
      stk++;
    }
    const conds = [
      `The season is ${LIB.window}.`,
      "The game is in the regular season.",
      t.q.venue === "home" ? "The team is at home." : "The team is on the road.",
      `The team role is ${t.q.role}.`,
      ...(t.q.situation ? [`Situation: ${t.q.situation}.`] : [])
    ];
    const activeGames = up.map(u => `${nick(u.team)} ${sp(u.spread)} ${t.q.venue === "home" ? "vs" : "at"} ${nick(u.opp)}`);
    return {
      sport: "NFL", market: "ats", title: t.title,
      w: t.w, l: t.l, p: t.p || 0, n: t.w + t.l + (t.p || 0), u: t.units, roi: t.roi,
      seasons: t.seasons, seasonsUp: t.seasons_up,
      last10: `${l10w}-${l10l}-${l10p}`,
      streak: stk ? `${sv === 1 ? "W" : "L"}${stk}` : "None",
      curve: sampled, conditions: conds, activeGames
    };
  })()).replace(/</g, "\\u003c")};
  document.getElementById("tr-card-host").innerHTML = window.LeoTrendCard.renderHtml(payload);
  document.getElementById("tr-card-png").addEventListener("click", () => window.LeoTrendCard.downloadPng(payload));
  document.getElementById("tr-card-x").addEventListener("click", () => {
    window.open("https://x.com/intent/post?text=" + encodeURIComponent(window.LeoTrendCard.tweetText(payload)) + "&url=" + encodeURIComponent(location.href), "_blank", "noopener");
  });
})();
</script>
</body>
</html>
`;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), html);
  made.push({ slug: s, title: t.title, rec: t.w + "-" + t.l + (t.p ? "-" + t.p : ""), pct: t.pct, up: up.length });
}

// Pages for trends that fell out of the top list are removed, so nothing stale stays indexed.
const keepSlugs = new Set(made.map((m) => m.slug));
for (const d of fs.readdirSync(path.join(ROOT, "nfl/trends"), { withFileTypes: true })) {
  if (d.isDirectory() && !keepSlugs.has(d.name)) fs.rmSync(path.join(ROOT, "nfl/trends", d.name), { recursive: true, force: true });
}

// Hub: list of trend pages (between markers) so search engines and readers can reach them.
const hubPath = path.join(ROOT, "nfl/trends/index.html");
let hub = fs.readFileSync(hubPath, "utf8");
const list = '<!--trend-pages-->\n    <section class="tr-panel" aria-label="Trend pages"><h2 class="tr-h">Trend pages</h2><ul class="tr-up">'
  + made.map((m) => '<li><a href="/nfl/trends/' + m.slug + '/"><span class="tr-upg">' + esc(m.title) + '</span></a><span class="tr-ups">' + m.rec + " ATS, " + m.pct + "%</span>" + (m.up ? '<span class="dim">' + m.up + " this week</span>" : "") + "</li>").join("")
  + "</ul></section>\n    <!--/trend-pages-->";
if (hub.includes("<!--trend-pages-->")) hub = hub.replace(/<!--trend-pages-->[\s\S]*?<!--\/trend-pages-->/, list);
else hub = hub.replace('    <section class="tr-panel tr-faq"', list + '\n    <section class="tr-panel tr-faq"');
fs.writeFileSync(hubPath, hub);

fs.writeFileSync(path.join(ROOT, "data/trends/nfl-game-trends.json"), JSON.stringify({ updated_at: G.updated_at, note: "Library trends (last 10 regular seasons, spread) that fit each upcoming game, by nflverse game id. Past results, not predictions.", games: gameTrends }));
console.log("trend pages", made.length, "| games with trends", Object.keys(gameTrends).length);
