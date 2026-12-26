#!/usr/bin/env node
/**
 * Build Leo's written NFL game reads as their own pages under /articles/<slug>/
 * and list them in data/nfl/reads.json so the matchup page can link to them.
 *
 *   node scripts/build-game-reads.js [YYYY-MM-DD]
 *
 * Which games get a read, and the angle of each, is the READS list below.
 * Every number is read from that day's files in data/nfl/. A read states the
 * projection beside the market and the players' statuses. It makes no call,
 * and carries no units and no record. Sportsbook lines are shown for
 * comparison only and are never model inputs.
 *
 * Run it before kickoff. It refuses to rewrite a read once the game's date
 * has passed, so the pregame numbers stay as they were written.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const TEAMS = require("./lib/nfl-teams");
const NFU = require("./lib/nfl-urls");
const { GA_HEAD } = require("./lib/ga");

const ROOT = path.join(__dirname, "..");
const SITE = "https://ndhorizon.com";
const readJson = (p, fb = null) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8")); } catch (e) { return fb; } };
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slugify = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const pct = p => `${Math.round(p * 100)}%`;
const f1 = v => (Math.round(v * 10) / 10).toFixed(1);
const num = v => String(+f1(v));
const andList = a => (a.length <= 1 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const longDate = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const kickEt = k => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(k || "")); if (!m) return ""; const h = +m[1]; return `${h % 12 || 12}:${m[2]} ${h >= 12 ? "PM" : "AM"} ET`; };
const nowEt = () => new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
const todayEt = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const need = (ok, msg) => { if (!ok) throw new Error(`read not written: ${msg}`); };

const STAT = { QB_PASS_YARDS: "Passing yards", RB_RUSH_YARDS: "Rushing yards", WR_REC_YARDS: "Receiving yards", TE_REC_YARDS: "Receiving yards" };

/* One entry per read. `why` gets the facts object and returns the paragraphs
   that are specific to the game; it must check any direction it states. */
const READS = [
  {
    game_id: "2026_16_CIN_IND",
    slug: "bengals-at-colts-leo-against-the-market-2026-12-26",
    title: F => `${F.A} at ${F.H}: Leo Has ${F.favCity} Closer Than the Market Does`,
    dek: F => `Leo and the market pick the same winner in ${F.A} at ${F.H}. Leo gives the ${F.fav} a ${pct(F.leoP)} win chance and a ${num(F.leoM)} point win. The market has them near ${pct(F.mktP)} and favored by ${num(F.mktM)}.`,
    why: F => {
      const b = F.away, c = F.home;
      need(F.fav === F.A && F.mktFav === F.A, "Leo and the market no longer both favor the road team");
      need(F.leoP < F.mktP && F.leoM < F.mktM && F.leoT < F.mktT, "Leo is no longer under the market on win chance, margin and total");
      need(b.r.qb > c.r.qb && b.r.off > c.r.off && c.r.def > b.r.def, "unit ratings changed direction");
      need(Math.abs(F.awayPts - F.homePts) <= 8, "projected score is no longer within one score");
      const pass = F.prop(F.awayQb, "QB_PASS_YARDS"), rush = F.topGapAbove(c.code);
      const out = [];
      out.push(["Why Leo has the " + F.A,
        `The gap starts at quarterback. ${F.awayQb} leads a ${F.A} passing game that Leo grades at ${f1(b.r.qb)} on its 0 to 100 scale. The ${F.H} passing game with ${F.homeQb} grades at ${f1(c.r.qb)}. The offenses as a whole sit at ${f1(b.r.off)} for the ${F.A} and ${f1(c.r.off)} for the ${F.H}. That is why Leo has the ${F.A} winning on the road.`]);
      out.push(["Why Leo has it closer than the market",
        `Three numbers sit behind Leo's smaller margin. The ${F.H} defense grades ahead of the ${F.A} defense, ${f1(c.r.def)} to ${f1(b.r.def)}, and it is the one unit where the ${F.H} lead.` +
        (rush ? ` Leo projects ${rush.player} for ${rush.projection} ${STAT[rush.market].toLowerCase()} beside a line of ${rush.line}, the largest gap above a line on either team.` : "") +
        (pass && pass.line != null && pass.projection < pass.line ? ` And Leo is lower than the market on the ${F.A} passing game: ${pass.projection} yards for ${F.awayQb} beside a line of ${pass.line}.` : "") +
        ` Put together, Leo's projected score is ${F.A} ${num(F.awayPts)}, ${F.H} ${num(F.homePts)}. That is a one score game and a total of ${num(F.leoT)}, ${num(F.mktT - F.leoT)} below the market's ${num(F.mktT)}.`]);
      return out;
    }
  },
  {
    game_id: "2026_16_WAS_MIN",
    slug: "vikings-clinch-read-commanders-at-vikings-2026-12-26",
    title: F => `${F.H} Can Clinch a Playoff Spot Tonight: Leo's Read on ${F.A} at ${F.H}`,
    dek: F => `A win puts Minnesota in the playoffs. Leo gives the ${F.fav} a ${pct(F.leoP)} win chance and a ${num(F.leoM)} point win over the ${F.A}. The market has them near ${pct(F.mktP)} and favored by ${num(F.mktM)}.`,
    stake: F => `The ${F.H} can clinch a playoff berth by beating the ${F.A} tonight, according to <a href="https://www.cbssports.com/nfl/news/nfl-christmas-picks-playoff-clinching-scenarios-week-16-picks/" rel="noopener">the Week 16 clinching scenarios at CBS Sports</a>. Leo's model does not know what a game means in the standings. It reads the two teams as they have played, so this is a read on the matchup and not on the moment.`,
    why: F => {
      const w = F.away, m = F.home;
      need(F.fav === F.H && F.mktFav === F.H, "Leo and the market no longer both favor the home team");
      need(F.leoP < F.mktP && F.leoM < F.mktM && F.leoT > F.mktT, "Leo's side of the market changed");
      need(m.r.def > w.r.def && w.r.off > m.r.off && w.r.qb > m.r.qb, "unit ratings changed direction");
      const hq = F.prop(F.homeQb, "QB_PASS_YARDS"), aq = F.prop(F.awayQb, "QB_PASS_YARDS");
      const out = [];
      out.push(["Why Leo has the " + F.H,
        `Defense. The ${F.H} defense grades at ${f1(m.r.def)} on Leo's 0 to 100 scale, against ${f1(w.r.def)} for the ${F.A}. That is the widest unit gap in the game and it is why Leo has the ${F.H} winning at home.` +
        (aq && aq.line != null && aq.projection < aq.line ? ` It shows in the player numbers too: Leo projects ${F.awayQb} for ${aq.projection} passing yards beside a line of ${aq.line}.` : "")]);
      out.push(["Why Leo is less sure than the market",
        `The other side of the ball. Leo grades the ${F.A} offense at ${f1(w.r.off)} and the ${F.H} offense at ${f1(m.r.off)}, and the ${F.A} passing game at ${f1(w.r.qb)} against ${f1(m.r.qb)} for the ${F.H} with ${F.homeQb}. A team that leans this hard on its defense leaves room for a close game, and Leo's projected score is ${F.H} ${num(F.homePts)}, ${F.A} ${num(F.awayPts)}.` +
        ` That adds up to a total of ${num(F.leoT)}, which is ${num(F.leoT - F.mktT)} above the market's ${num(F.mktT)}.` +
        (hq && hq.line != null && hq.projection > hq.line ? ` Part of that is ${F.homeQb}: Leo projects him for ${hq.projection} passing yards beside a line of ${hq.line}.` : "")]);
      return out;
    }
  }
];

function facts(g, props, inj) {
  const A = TEAMS.nick(g.away), H = TEAMS.nick(g.home);
  const homeFav = g.exp_margin >= 0;
  const fav = homeFav ? H : A;
  need(TEAMS.nick(g.pick) === fav, "pick and margin disagree");
  const mktHomeFav = g.spread_line >= 0;
  const F = {
    g, A, H, fav, favCity: TEAMS.full(homeFav ? g.home : g.away).replace(new RegExp(`\\s+${fav}$`), ""),
    mktFav: mktHomeFav ? H : A,
    leoP: g.model_prob, mktP: g.market_prob, leoM: Math.abs(g.exp_margin), mktM: Math.abs(g.spread_line),
    leoT: g.proj_total, mktT: g.total_line, awayPts: g.away_exp_points, homePts: g.home_exp_points,
    awayQb: g.away_qb, homeQb: g.home_qb,
    away: { code: g.away, r: g.away_ratings }, home: { code: g.home, r: g.home_ratings }
  };
  for (const k of ["leoP", "mktP", "leoM", "mktM", "leoT", "mktT", "awayPts", "homePts"]) need(Number.isFinite(F[k]), `${k} missing`);
  const rows = props.filter(p => p.game_id === g.game_id && STAT[p.market] && Number.isFinite(p.projection));
  F.rows = rows;
  F.prop = (player, market) => rows.find(p => p.player === player && p.market === market);
  F.topGapAbove = team => rows.filter(p => p.team === team && p.line != null && p.projection > p.line).sort((x, y) => (y.projection - y.line) - (x.projection - x.line))[0] || null;
  const st = team => {
    const list = inj.filter(r => r.team === team && r.status);
    const by = s => list.filter(r => r.status.toLowerCase() === s).map(r => `${r.player} (${r.position})`);
    return { out: by("out"), doubtful: by("doubtful"), questionable: by("questionable") };
  };
  F.inj = { away: st(g.away), home: st(g.home) };
  return F;
}

function playerLink(name) {
  const s = slugify(name);
  return fs.existsSync(path.join(ROOT, "nfl", "players", s, "index.html")) ? `<a href="/nfl/players/${s}/">${esc(name)}</a>` : esc(name);
}

function closerLines(F) {
  // Whole number results on each side of the midpoint between Leo and the market.
  const mid = (F.leoM + F.mktM) / 2, hi = Math.floor(mid) + 1;
  const big = F.leoM > F.mktM ? "Leo" : "the market", small = F.leoM > F.mktM ? "the market" : "Leo";
  const tmid = (F.leoT + F.mktT) / 2, thi = Math.floor(tmid) + 1;
  const tBig = F.leoT > F.mktT ? "Leo" : "the market", tSmall = F.leoT > F.mktT ? "the market" : "Leo";
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  return [
    `A ${F.fav} win by ${hi} or more lands closer to ${big === "Leo" ? "Leo's number" : "the market's number"}. A ${F.fav} win by ${hi - 1} or fewer, or a loss, lands closer to ${small === "Leo" ? "Leo's" : "the market's"}.`,
    `On the total, ${thi} combined points or more is closer to ${tBig === "Leo" ? "Leo" : "the market"}, and ${thi - 1} or fewer is closer to ${tSmall === "Leo" ? "Leo" : "the market"}.`,
    `${cap(big === "Leo" ? "the market" : "Leo")} and ${big === "Leo" ? "Leo" : "the market"} agree on the winner, so the final margin is what separates them.`
  ];
}

function page(R, F, date, asOf) {
  const g = F.g, url = `${SITE}/articles/${R.slug}/`, title = R.title(F), dek = R.dek(F);
  const matchupUrl = NFU.matchupUrl(g.away, g.home);
  const why = R.why(F);
  const injLine = (name, s) => {
    const parts = [];
    if (s.out.length) parts.push(`out: ${s.out.join(", ")}`);
    if (s.doubtful.length) parts.push(`doubtful: ${s.doubtful.join(", ")}`);
    if (s.questionable.length) parts.push(`questionable: ${s.questionable.join(", ")}`);
    return `<li><b>${esc(name)}</b> ${parts.length ? esc(parts.join("; ")) : "no player carries a game status"}</li>`;
  };
  const order = { QB_PASS_YARDS: 0, RB_RUSH_YARDS: 1, WR_REC_YARDS: 2, TE_REC_YARDS: 2 };
  const rows = F.rows.filter(p => p.line != null).sort((x, y) => (x.team === g.away ? 0 : 1) - (y.team === g.away ? 0 : 1) || order[x.market] - order[y.market] || y.projection - x.projection)
    .map(p => { const gap = p.projection - p.line; return `<tr><td>${playerLink(p.player)}</td><td>${esc(TEAMS.nick(p.team))}</td><td>${esc(STAT[p.market])}</td><td>${p.projection}</td><td>${p.line}</td><td>${gap > 0 ? "+" : ""}${num(gap)}</td></tr>`; }).join("\n        ");
  const closer = closerLines(F);
  const ld = {
    "@context": "https://schema.org", "@graph": [
      { "@type": "Article", "@id": `${url}#article`, headline: title, description: dek, datePublished: date, dateModified: date, inLanguage: "en-US", url, image: `${SITE}/img/leo-card.png`,
        author: { "@type": "Person", "@id": `${SITE}/writers/lynold/#person`, name: "Lynold Rivera", url: `${SITE}/writers/lynold/` },
        publisher: { "@type": "Organization", "@id": `${SITE}/#organization`, name: "New Dawn Horizon", url: `${SITE}/` }, mainEntityOfPage: url },
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "New Dawn Horizon", item: `${SITE}/` },
        { "@type": "ListItem", position: 2, name: `${F.A} vs ${F.H}`, item: `${SITE}${matchupUrl}` },
        { "@type": "ListItem", position: 3, name: title, item: url }] }
    ]
  };
  return `<!DOCTYPE html>
<html lang="en">
<head>
${GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)} | Leo</title>
<meta name="description" content="${esc(dek)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="New Dawn Horizon">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(dek)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/img/leo-card.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(dek)}">
<meta name="twitter:image" content="${SITE}/img/leo-card.png">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<script type="application/ld+json">${JSON.stringify(ld)}</script>
<style>
.study{max-width:820px;margin:0 auto;padding:24px 16px 52px;line-height:1.7}
.study .bc{font-size:.82rem;color:var(--text-dim);margin:0 0 10px}
.study .bc a{color:var(--accent2);font-weight:700;text-decoration:none}
.study h1{font-family:"EB Garamond",Georgia,serif;font-size:clamp(1.8rem,4.2vw,2.5rem);line-height:1.12;margin:6px 0 12px;color:var(--accent2)}
.study h2{font-family:"EB Garamond",Georgia,serif;font-size:1.42rem;margin:30px 0 8px;padding-bottom:6px;border-bottom:1.5px solid var(--border);color:var(--accent2)}
.study .meta{font-size:.86rem;color:var(--text-dim);margin:0 0 16px}
.study .dek{font-size:1.06rem;margin:0 0 14px}
.kpi-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:16px 0 22px}
.kpi{background:var(--bg-card);border:1px solid var(--border);border-top:3px solid var(--accent);border-radius:14px;padding:13px 15px}
.kpi.navy{background:var(--accent2);border-color:var(--accent2);border-top-color:var(--accent);color:#F5F0E8}
.kpi small{display:block;font-size:.66rem;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:var(--gold-deep)}
.kpi.navy small{color:#E4C878}
.kpi b{display:block;font-size:1.3rem;margin:4px 0 2px;color:var(--accent2)}
.kpi.navy b{color:#fff}
.kpi span{font-size:.78rem;color:var(--text-dim)}
.kpi.navy span{color:rgba(245,240,232,.82)}
.tbl-wrap{overflow-x:auto;background:var(--bg-card);border:1px solid var(--border);border-radius:14px;margin:12px 0 18px}
.tbl-wrap table{width:100%;border-collapse:collapse;font-size:.88rem}
.tbl-wrap th,.tbl-wrap td{padding:9px 12px;border-bottom:1px solid var(--border);text-align:right;white-space:nowrap}
.tbl-wrap th:first-child,.tbl-wrap td:first-child,.tbl-wrap th:nth-child(2),.tbl-wrap td:nth-child(2),.tbl-wrap th:nth-child(3),.tbl-wrap td:nth-child(3){text-align:left}
.tbl-wrap thead th{font-size:.68rem;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim)}
.tbl-wrap tr:last-child td{border-bottom:0}
.tbl-wrap a{color:var(--accent2);font-weight:700}
.callout{background:var(--bg-card);border:1px solid var(--border);border-left:4px solid var(--accent);border-radius:12px;padding:14px 17px;margin:16px 0;font-size:.94rem}
.study ul{padding-left:20px}
</style>
</head>
<body>
<nav id="nav"></nav>
<main class="study">
  <div class="bc"><a href="/">Home</a> &rsaquo; <a href="/nfl/scoreboard/">NFL</a> &rsaquo; <a href="${matchupUrl}">${esc(F.A)} vs ${esc(F.H)}</a> &rsaquo; Leo&rsquo;s read</div>
  <h1>${esc(title)}</h1>
  <p class="meta">By <a href="/writers/lynold/" style="color:var(--accent2);font-weight:700">Lynold Rivera</a> &middot; ${esc(longDate(date))} &middot; Kickoff ${esc(kickEt(g.kickoff))}${g.stadium ? `, ${esc(g.stadium)}` : ""} &middot; Numbers as of ${esc(asOf)}</p>
  <p class="dek">${esc(dek)}</p>

  <div class="kpi-row">
    <div class="kpi navy"><small>Leo win chance</small><b>${esc(F.fav)} ${pct(F.leoP)}</b><span>Market: about ${pct(F.mktP)}</span></div>
    <div class="kpi"><small>Leo margin</small><b>${esc(F.fav)} by ${num(F.leoM)}</b><span>Market line: ${esc(F.mktFav)} by ${num(F.mktM)}</span></div>
    <div class="kpi"><small>Leo total</small><b>${num(F.leoT)}</b><span>Market total: ${num(F.mktT)}</span></div>
    <div class="kpi"><small>Leo projected score</small><b>${esc(F.A)} ${num(F.awayPts)}, ${esc(F.H)} ${num(F.homePts)}</b><span>Before kickoff</span></div>
  </div>

  ${R.stake ? `<h2>What is at stake</h2>\n  <p>${R.stake(F)}</p>\n` : ""}
  <h2>The short version</h2>
  <p>Leo and the market agree on who wins. They disagree on how comfortable it is. Leo gives the ${esc(F.fav)} a ${pct(F.leoP)} win chance and projects them to win by ${num(F.leoM)}. The market prices the ${esc(F.mktFav)} near ${pct(F.mktP)} and has them favored by ${num(F.mktM)}. Leo&rsquo;s total is ${num(F.leoT)} beside a market total of ${num(F.mktT)}.</p>
  <p>Leo makes no call on this game. This page lays the two views side by side so you can check them against the final score.</p>

${why.map(([h, p]) => `  <h2>${esc(h)}</h2>\n  <p>${esc(p)}</p>`).join("\n")}

  <h2>Player projections beside the lines</h2>
  <p>Leo&rsquo;s yardage projection for each player with a posted line. The gap is Leo&rsquo;s number minus the line.</p>
  <div class="tbl-wrap"><table>
      <thead><tr><th>Player</th><th>Team</th><th>Stat</th><th>Leo</th><th>Line</th><th>Gap</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
  </table></div>

  <h2>Who is out or uncertain</h2>
  <ul>
    ${injLine(F.A, F.inj.away)}
    ${injLine(F.H, F.inj.home)}
  </ul>
  <p>Statuses are from the Week ${esc(g.week)} injury report. The <a href="${matchupUrl}">${esc(F.A)} vs ${esc(F.H)} matchup page</a> updates if they change.</p>

  <h2>How to check this after the game</h2>
  <div class="callout">
    <p style="margin:0 0 6px">${esc(closer[0])}</p>
    <p style="margin:0">${esc(closer[1])}</p>
  </div>
  <p>Sportsbook lines are never inputs to Leo&rsquo;s model. They are shown here only for comparison. See <a href="/what-a-win-probability-means/">what a win chance means</a> and the <a href="/methodology/">methodology</a>.</p>

  <p><a href="${matchupUrl}" style="font-weight:700;color:var(--accent2)">Full ${esc(F.A)} vs ${esc(F.H)} matchup page &rarr;</a> &middot; <a href="/nfl/players/" style="font-weight:700;color:var(--accent2)">NFL player pages &rarr;</a></p>

  <div class="notice warn" style="margin-top:20px">For entertainment and informational purposes. A projection is not a guarantee. 21+. If gambling stops being fun, call 1-800-MY-RESET.</div>
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>renderNav("/nfl/scoreboard/"); renderFooter();</script>
</body>
</html>
`;
}

function main() {
  const date = process.argv[2] || todayEt();
  if (date < todayEt()) { console.log(`game reads ${date}: date has passed, pregame reads are left as written`); return; }
  const picks = readJson(`data/nfl/picks-${date}.json`, []);
  const props = readJson(`data/nfl/props-${date}.json`, []);
  const inj = readJson(`data/nfl/injuries-${date}.json`, []);
  const index = readJson("data/nfl/reads.json", {}) || {};
  const asOf = nowEt();
  let n = 0;
  for (const R of READS) {
    const g = picks.find(x => x.game_id === R.game_id);
    if (!g) continue;
    const F = facts(g, props, inj);
    const html = page(R, F, date, asOf);
    const dir = path.join(ROOT, "articles", R.slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), html, "utf8");
    index[R.game_id] = { date, url: `/articles/${R.slug}/`, title: R.title(F) };
    n++;
  }
  fs.writeFileSync(path.join(ROOT, "data/nfl/reads.json"), JSON.stringify(index, null, 1) + "\n", "utf8");
  console.log(`game reads ${date}: wrote ${n} article page(s)`);
}

main();
