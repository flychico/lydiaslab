#!/usr/bin/env node
/*
  Leo MLB team pages (2026-11-02, MLB admin chat; business/SEO_GROWTH_LOG.md
  SEO-07 for MLB). One page per team at /mlb/teams/<team>/ plus a hub at
  /mlb/teams/, built from data/review/mlb-<season>/game_review.csv: Leo's
  last read committed before each game started (scripts/build-mlb-season-review.js)
  and the result. Every game links to its matchup page when one exists
  (data/matchup-pages/<date>.json gives game_pk -> page).

  Display only: reads frozen reads, changes no number. No market numbers on
  these pages (DEC-20260926-01: public pages do not rank Leo against the book).

  Usage: node scripts/build-mlb-team-pages.js [--season 2026]
*/
"use strict";
const fs = require("fs");
const path = require("path");
const { GA_HEAD } = require("./lib/ga");

const ROOT = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const SEASON = args.includes("--season") ? args[args.indexOf("--season") + 1] : "2026";
const ORIGIN = "https://ndhorizon.com";
const NEXT_OPENING_DAY = { "2026": "March 25, 2027" }[SEASON] || "next spring";

// Divisions (stable since 2013). Team names as the MLB feed spells them.
const DIVISIONS = [
  ["AL East", ["Baltimore Orioles", "Boston Red Sox", "New York Yankees", "Tampa Bay Rays", "Toronto Blue Jays"]],
  ["AL Central", ["Chicago White Sox", "Cleveland Guardians", "Detroit Tigers", "Kansas City Royals", "Minnesota Twins"]],
  ["AL West", ["Athletics", "Houston Astros", "Los Angeles Angels", "Seattle Mariners", "Texas Rangers"]],
  ["NL East", ["Atlanta Braves", "Miami Marlins", "New York Mets", "Philadelphia Phillies", "Washington Nationals"]],
  ["NL Central", ["Chicago Cubs", "Cincinnati Reds", "Milwaukee Brewers", "Pittsburgh Pirates", "St. Louis Cardinals"]],
  ["NL West", ["Arizona Diamondbacks", "Colorado Rockies", "Los Angeles Dodgers", "San Diego Padres", "San Francisco Giants"]],
];
const TWO_WORD = ["Red Sox", "White Sox", "Blue Jays"];
const shortName = n => TWO_WORD.find(t => n.endsWith(t)) || n.split(" ").pop();
const slugify = s => String(s).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
const teamSlug = n => slugify(shortName(n));
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// One decimal near a coin flip, so "50%" never sits beside a team Leo favored (2026-11-02, Manager chat).
const pct = p => (Math.round(p * 100) === 50 && p !== 0.5) ? `${(p * 100).toFixed(1)}%` : `${Math.round(p * 100)}%`;
const starterName = n => (!n || /^tbd$/i.test(String(n).trim())) ? "Not announced" : n;
const niceDate = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const longDate = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

function parseCsv(text) {
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n") { row.push(f.replace(/\r$/, "")); rows.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f !== "" || row.length) { row.push(f); rows.push(row); }
  const head = rows.shift();
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

function loadPageIndex() {
  const dir = path.join(ROOT, "data", "matchup-pages");
  const map = new Map();
  if (!fs.existsSync(dir)) return map;
  for (const f of fs.readdirSync(dir).filter(f => f.startsWith(SEASON) && f.endsWith(".json"))) {
    let d; try { d = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (e) { continue; }
    for (const p of d.pages || []) {
      if (!p.slug || !p.game_pk) continue;
      if (fs.existsSync(path.join(ROOT, "mlb", p.slug, "index.html"))) map.set(`${p.date}|${p.game_pk}`, `/mlb/${p.slug}/`);
    }
  }
  return map;
}

function teamGames(rows, team, pages) {
  const out = [];
  for (const r of rows) {
    const [away, home] = String(r.matchup).split(" @ ");
    if (away !== team && home !== team) continue;
    const side = home === team ? "home" : "away";
    const leoOnTeam = r.leo_side === side;
    const p = Number(r.leo_prob);
    const won = r.winner_side === "home" || r.winner_side === "away" ? (r.winner_side === side) : null;
    out.push({
      date: r.date, phase: r.phase, opp: side === "home" ? away : home, at: side === "away",
      teamChance: Number.isFinite(p) ? (leoOnTeam ? p : 1 - p) : null,
      teamStarter: leoOnTeam ? r.leo_side_pitcher : r.opp_pitcher,
      oppStarter: leoOnTeam ? r.opp_pitcher : r.leo_side_pitcher,
      won, url: pages.get(`${r.date}|${r.game_pk}`) || null,
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

function summary(team, games) {
  const graded = games.filter(g => g.won !== null && g.teamChance !== null);
  const w = graded.filter(g => g.won).length, l = graded.length - w;
  const fav = graded.filter(g => g.teamChance > 0.5), dog = graded.filter(g => g.teamChance < 0.5);
  const favW = fav.filter(g => g.won).length, dogW = dog.filter(g => g.won).length;
  const avg = graded.length ? graded.reduce((s, g) => s + g.teamChance, 0) / graded.length : null;
  const judged = graded.filter(g => g.teamChance !== 0.5).length;
  const right = graded.filter(g => (g.teamChance > 0.5) === g.won && g.teamChance !== 0.5).length;
  const starters = {};
  for (const g of graded) {
    if (!g.teamStarter || /^tbd$/i.test(g.teamStarter)) continue;
    const s = starters[g.teamStarter] = starters[g.teamStarter] || { n: 0, w: 0, chance: 0 };
    s.n++; s.w += g.won ? 1 : 0; s.chance += g.teamChance;
  }
  const topStarters = Object.entries(starters).sort((a, b) => b[1].n - a[1].n).slice(0, 5);
  const post = graded.filter(g => g.phase === "postseason");
  return { graded, judged, w, l, fav, dog, favW, dogW, avg, right, topStarters, post,
    first: graded.length ? graded[graded.length - 1].date : null, last: graded.length ? graded[0].date : null };
}

function shell({ title, desc, url, jsonld, body, active }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
${GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${ORIGIN}${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Leo">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${ORIGIN}${url}">
<meta property="og:image" content="${ORIGIN}/img/leo-card.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="/css/style.css">
<style>
.team-table{width:100%;border-collapse:collapse;font-size:.9rem}
.team-table th,.team-table td{padding:7px 8px;border-bottom:1px solid var(--border);text-align:left;vertical-align:top}
.team-table th{font-size:.74rem;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim)}
.team-table .w{color:var(--good);font-weight:800}.team-table .l{color:var(--danger);font-weight:800}
.table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
.stat-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:16px 0}
.stat-row .card{padding:12px 14px}.stat-row .v{font-size:1.4rem;font-weight:800}.stat-row .k{font-size:.78rem;color:var(--text-dim)}
.div-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px}
.div-grid ul{margin:6px 0 0;padding-left:18px;line-height:1.8}
.key{margin:8px 0 12px;padding-left:18px;line-height:1.6}
@media (max-width:560px){.team-table .hide-sm{display:none}}
</style>
<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>
</head>
<body>
<nav id="nav"></nav>
<main>
${body}
<div class="notice warn" style="margin-top:28px">For entertainment and informational purposes. Leo&rsquo;s win chances are information, not picks, and no model can promise outcomes. 21+. If gambling stops being fun, call 1-800-MY-RESET.</div>
</main>
<footer id="footer"></footer><script src="/js/app.js"></script><script>renderNav("${active}"); renderFooter();</script>
</body>
</html>
`;
}

function teamPage(team, division, games) {
  const s = summary(team, games);
  const slug = teamSlug(team);
  const url = `/mlb/teams/${slug}/`;
  const nick = shortName(team);
  const title = `${team} Prediction & ${SEASON} Model Record (${s.w}-${s.l}) | Leo`;
  const desc = `${team} prediction and ${SEASON} MLB model log (${s.w}-${s.l}). Pre-first-pitch win chances, starting pitcher splits, and every graded game ahead of Opening Day ${Number(SEASON) + 1}.`;
  const rivals = DIVISIONS.find(d => d[0] === division)[1].filter(t => t !== team);

  const sentences = [];
  if (s.graded.length) {
    sentences.push(`Leo analyzed ${s.graded.length} ${team} games with a final result between ${longDate(s.first)} and ${longDate(s.last)}, ${SEASON}. The ${nick} went ${s.w}-${s.l} in them.`);
    if (s.fav.length) sentences.push(`Leo gave the ${nick} better than an even chance in ${s.fav.length} of those games, and they won ${s.favW}.`);
    if (s.dog.length) sentences.push(`When Leo had them below 50%, they won ${s.dogW} of ${s.dog.length}.`);
    sentences.push(`Leo's average win chance for the ${nick} was ${pct(s.avg)}. The side Leo favored won ${s.right} of the ${s.judged} games where Leo favored a side.`);
    if (s.post.length) sentences.push(`Of these, ${s.post.length} ${s.post.length === 1 ? "was a postseason game" : "were postseason games"} (${s.post.filter(g => g.won).length}-${s.post.filter(g => !g.won).length}).`);
  }
  const starterRows = s.topStarters.map(([name, v]) =>
    `<tr><td>${esc(name)}</td><td>${v.n}</td><td>${v.w}-${v.n - v.w}</td><td>${pct(v.chance / v.n)}</td></tr>`).join("");
  const gameRows = games.map(g => {
    // Team result and Leo's read are separate columns: Lynold could not tell whether W/L was the team's or Leo's.
    const res = g.won === null ? `<span class="dim">No result</span>` : (g.won ? `<span class="w">Won</span>` : `<span class="l">Lost</span>`);
    const fav = g.teamChance === null ? "" : g.teamChance > 0.5 ? esc(shortName(team)) : g.teamChance < 0.5 ? esc(shortName(g.opp)) : "Even";
    const read = (g.won === null || g.teamChance === null || g.teamChance === 0.5) ? "" : ((g.teamChance > 0.5) === g.won ? `<span class="w">Right</span>` : `<span class="l">Wrong</span>`);
    const opp = `${g.at ? "at" : "vs"} ${esc(shortName(g.opp))}`;
    const link = g.url ? `<a href="${g.url}">${opp}</a>` : opp;
    return `<tr><td>${esc(niceDate(g.date))}${g.phase === "postseason" ? " <span class=\"dim small\">post</span>" : ""}</td><td>${link}</td><td class="hide-sm">${esc(starterName(g.teamStarter))}</td><td class="hide-sm">${esc(starterName(g.oppStarter))}</td><td>${g.teamChance === null ? "" : pct(g.teamChance)}</td><td>${fav}</td><td>${res}</td><td>${read}</td></tr>`;
  }).join("");

  const teamSignup = `<section id="free-card" class="leo-conv" aria-label="Free ${esc(nick)} card by email" style="background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:16px;padding:18px 20px;margin:18px 0;box-shadow:0 10px 26px rgba(26,37,53,.14)"><div style="font-size:.67rem;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:#E4C878;margin-bottom:4px">Free Pre-Game Card &middot; Zero Spam &middot; 1-Click Unsubscribe</div><h2 style="font-family:'EB Garamond',Georgia,serif;font-size:1.42rem;font-weight:600;color:#fff;margin:0 0 6px;line-height:1.15">Get ${esc(nick)} ${Number(SEASON) + 1} Projections &amp; Leo&rsquo;s Free Card</h2><div class="leo-proof-strip" data-leo-proof-strip="mlb"></div><p style="margin:6px 0 12px;color:rgba(245,240,232,.84);font-size:.86rem;line-height:1.48">Get Leo&rsquo;s free NFL &amp; NBA cards now, plus ${esc(nick)} Opening Day ${Number(SEASON) + 1} projections and umpire trends the moment MLB starts.</p><form class="lydia-signup-form" data-list="free-preview" data-thanks="You&rsquo;re on the list. The next free card arrives before the next slate." style="display:flex;gap:8px;flex-wrap:wrap"><input type="email" name="email" required placeholder="Enter your email" aria-label="Email address" style="flex:1 1 200px;min-width:0;border:0;border-radius:10px;padding:11px 14px;background:#fff;color:#1A2535;font-size:.94rem"><input type="hidden" name="bot-field"><button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:10px;padding:11px 18px;font-weight:900;font-size:.9rem;cursor:pointer;white-space:nowrap">Send Free Card &rarr;</button></form><div style="margin-top:8px;font-size:.76rem;color:rgba(245,240,232,.78)">Want every call&rsquo;s reasoning &amp; morning miss reviews? <a href="/membership/#samples" style="color:#F5F0E8;font-weight:700;text-decoration:underline">Read a Member Brief sample</a> &middot; <a href="/membership/#join" style="color:#E4C878;font-weight:800;text-decoration:none">Start 7-day free trial ($0 for 7 days, then $10/wk) &rarr;</a></div></section>`;

  const body = `<article>
  <p class="eyebrow"><a href="/mlb/teams/">MLB teams</a> &middot; ${esc(division)} &middot; ${SEASON} season</p>
  <h1>${esc(team)} Prediction &amp; ${SEASON} Model Record</h1>
  <p class="subtitle">${esc(sentences.join(" "))}</p>
  <div class="stat-row">
    <div class="card"><div class="v">${s.w}-${s.l}</div><div class="k">${esc(nick)} record in games Leo analyzed</div></div>
    <div class="card"><div class="v">${s.right}-${s.judged - s.right}</div><div class="k">Leo&rsquo;s reads on ${esc(nick)} games (right&#8209;wrong)</div></div>
    <div class="card"><div class="v">${s.favW}-${s.fav.length - s.favW}</div><div class="k">${esc(nick)} record when Leo favored them</div></div>
    <div class="card"><div class="v">${s.avg === null ? "" : pct(s.avg)}</div><div class="k">Leo&rsquo;s average win chance for the ${esc(nick)}</div></div>
  </div>
  ${teamSignup}
  ${starterRows ? `<h2>Most used starters</h2>
  <p class="dim small">Starts Leo analyzed (postseason included), the ${esc(nick)} record in them, and Leo&rsquo;s average win chance for the ${esc(nick)} on those days.</p>
  <div class="table-wrap"><table class="team-table"><thead><tr><th>Starter</th><th>Starts</th><th>Team record</th><th>Leo&rsquo;s avg chance</th></tr></thead><tbody>${starterRows}</tbody></table></div>` : ""}
  <h2>Every game</h2>
  <ul class="key dim small">
    <li><b>Leo&rsquo;s chance</b> is Leo&rsquo;s win chance for the ${esc(nick)}, from its last read saved before first pitch.</li>
    <li><b>Leo favored</b> is the team Leo gave the better chance to win.</li>
    <li><b>${esc(nick)} result</b> is whether the ${esc(nick)} won or lost.</li>
    <li><b>Leo&rsquo;s read</b> is Right when the team Leo favored won, and Wrong when it lost.</li>
  </ul>
  <p class="dim small">Newest first. Opponents link to the full game analysis where one exists.</p>
  <div class="table-wrap"><table class="team-table"><thead><tr><th>Date</th><th>Opponent</th><th class="hide-sm">${esc(nick)} starter</th><th class="hide-sm">Opp. starter</th><th>Leo&rsquo;s chance (${esc(nick)})</th><th>Leo favored</th><th>${esc(nick)} result</th><th>Leo&rsquo;s read</th></tr></thead><tbody>${gameRows}</tbody></table></div>
  <h2>More from the ${esc(division)}</h2>
  <p>${rivals.map(t => `<a href="/mlb/teams/${teamSlug(t)}/">${esc(t)}</a>`).join(" &middot; ")}</p>
  <p class="dim small">The ${Number(SEASON) + 1} season starts ${NEXT_OPENING_DAY}. Until then, see <a href="/mlb/teams/">all 30 teams</a>, <a href="/mlb/matchups/">every MLB game page</a> and Leo&rsquo;s <a href="/nfl/week/">NFL</a> and <a href="/nba/scoreboard/">NBA</a> cards.</p>
</article>`;
  const jsonld = { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": `${ORIGIN}${url}#page`, name: title.replace(/ \| Leo$/, ""), description: desc, url: ORIGIN + url,
      about: { "@type": "SportsTeam", name: team, sport: "Baseball", memberOf: { "@type": "SportsOrganization", name: "Major League Baseball" } },
      publisher: { "@type": "Organization", "@id": `${ORIGIN}/#organization`, name: "New Dawn Horizon", alternateName: "ND Horizon", url: `${ORIGIN}/` } },
    { "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Leo", item: `${ORIGIN}/` },
      { "@type": "ListItem", position: 2, name: "MLB teams", item: `${ORIGIN}/mlb/teams/` },
      { "@type": "ListItem", position: 3, name: team, item: ORIGIN + url } ] } ] };
  return { slug, html: shell({ title, desc, url, jsonld, body, active: "/mlb/teams/" }), record: `${s.w}-${s.l}` };
}

const HUB_UI = require("./lib/teams-hub-ui");
const MLB_ABBR = {
  "Baltimore Orioles": "bal", "Boston Red Sox": "bos", "New York Yankees": "nyy", "Tampa Bay Rays": "tb", "Toronto Blue Jays": "tor",
  "Chicago White Sox": "chw", "Cleveland Guardians": "cle", "Detroit Tigers": "det", "Kansas City Royals": "kc", "Minnesota Twins": "min",
  "Athletics": "ath", "Houston Astros": "hou", "Los Angeles Angels": "laa", "Seattle Mariners": "sea", "Texas Rangers": "tex",
  "Atlanta Braves": "atl", "Miami Marlins": "mia", "New York Mets": "nym", "Philadelphia Phillies": "phi", "Washington Nationals": "wsh",
  "Chicago Cubs": "chc", "Cincinnati Reds": "cin", "Milwaukee Brewers": "mil", "Pittsburgh Pirates": "pit", "St. Louis Cardinals": "stl",
  "Arizona Diamondbacks": "ari", "Colorado Rockies": "col", "Los Angeles Dodgers": "lad", "San Diego Padres": "sd", "San Francisco Giants": "sf",
};
const mlbLogo = team => `https://a.espncdn.com/i/teamlogos/mlb/500/${MLB_ABBR[team] || "mlb"}.png`;

function hubPage(teamMeta) {
  const url = "/mlb/teams/";
  const title = `MLB Teams ${SEASON}: Leo Win Probabilities, Splits & Team Research | Leo`;
  const desc = `All 30 MLB teams in ${SEASON}: sortable Leo average win probability, favorite/underdog splits, Leo read accuracy, top starters, and links to every analyzed game.`;

  const rowsData = Object.values(teamMeta)
    .sort((a, b) => (b.avg || 0) - (a.avg || 0) || b.winPct - a.winPct)
    .map((x, idx) => ({ ...x, rank: idx + 1 }));

  const minAvg = Math.min(...rowsData.map(x => x.avg || 0.4));
  const maxAvg = Math.max(...rowsData.map(x => x.avg || 0.6));
  const barPct = v => Math.max(8, Math.min(100, Math.round(((v - minAvg) / Math.max(0.01, maxAvg - minAvg)) * 100)));

  const topRated = rowsData[0];
  const bestRec = rowsData.slice().sort((a, b) => b.winPct - a.winPct || b.w - a.w)[0];
  const bestDog = rowsData.filter(x => x.dogN >= 10).sort((a, b) => (b.dogW / b.dogN) - (a.dogW / a.dogN))[0];
  const bestRead = rowsData.filter(x => x.judged >= 20).sort((a, b) => (b.right / b.judged) - (a.right / a.judged))[0];

  const spotCard = (k, t, val, sub, dark) => t ? `<a class="edge-card${dark ? " navy" : ""}" href="/mlb/teams/${t.slug}/">
    <span class="ec-k">${esc(k)}</span>
    <div class="ec-row"><img src="${mlbLogo(t.team)}" alt="${esc(t.nick)}" width="32" height="32" loading="lazy"><span class="ec-name">${esc(t.nick)}</span><span class="ec-val">${esc(val)}</span></div>
    <span class="ec-sub">${sub}</span></a>` : "";

  const spotlights = `<section class="edge-strip" aria-label="MLB 2026 highlights">
    ${spotCard("Highest Avg Leo %", topRated, topRated ? pct(topRated.avg) : "—", topRated ? `<b>${topRated.w}-${topRated.l}</b> in Leo games · Fav ${topRated.favW}-${topRated.favN - topRated.favW}` : "", true)}
    ${spotCard("Best Record in Leo Games", bestRec, bestRec ? `${bestRec.w}-${bestRec.l}` : "—", bestRec ? `${Math.round(bestRec.winPct * 100)}% win rate · Avg Leo <b>${pct(bestRec.avg)}</b>` : "", false)}
    ${spotCard("Best Underdog Performer", bestDog, bestDog ? `${Math.round((bestDog.dogW / bestDog.dogN) * 100)}%` : "—", bestDog ? `<b>${bestDog.dogW}-${bestDog.dogN - bestDog.dogW}</b> when Leo gave them under 50%` : "", false)}
    ${spotCard("Best Leo Read Team", bestRead, bestRead ? `${Math.round((bestRead.right / bestRead.judged) * 100)}%` : "—", bestRead ? `Leo <b>${bestRead.right}-${bestRead.judged - bestRead.right}</b> picking winners in ${esc(bestRead.nick)} games` : "", false)}
  </section>`;

  const tableRows = rowsData.map(x => {
    const acc = x.judged ? x.right / x.judged : null;
    const accCls = acc == null ? "" : acc >= 0.62 ? " hi" : acc < 0.5 ? " lo" : "";
    const accTxt = x.judged ? `${x.right}-${x.judged - x.right} (${Math.round(acc * 100)}%)` : "—";
    const st = x.topStarter;
    const stHtml = st ? `<a class="next-link" href="/mlb/teams/${x.slug}/"><span class="next-top"><span>${esc(st.name)}</span><span>${st.w}-${st.n - st.w}</span></span><span class="next-bot"><span>${st.n} starts · Avg Leo ${pct(st.avg)}</span>${x.postN ? `<span class="edge-badge call">Postseason</span>` : ""}</span></a>`
      : `<span class="edge-badge bye">No starter data</span>`;
    return `<tr data-conf="${esc(x.league)}" data-next="0" data-edge="0" data-post="${x.postN > 0 ? "1" : "0"}" data-search="${esc(`${x.team} ${x.div} ${st ? st.name : ""}`)}" data-rank="${x.rank}" data-name="${esc(x.team)}" data-winpct="${x.winPct.toFixed(4)}" data-power="${(x.avg || 0).toFixed(4)}" data-dogpct="${x.dogN ? (x.dogW / x.dogN).toFixed(4) : 0}" data-acc="${acc != null ? acc.toFixed(4) : -1}">
      <td class="rk-cell">${x.rank}</td>
      <td><div class="tm-cell"><img class="tm-logo" src="${mlbLogo(x.team)}" alt="" width="28" height="28" loading="lazy"><div><a class="tm-name" href="/mlb/teams/${x.slug}/">${esc(x.team)}</a><span class="tm-div">${esc(x.div)}</span></div></div></td>
      <td class="num"><span class="rec-main">${x.w}-${x.l}</span><span class="rec-sub">${Math.round(x.winPct * 100)}% (${x.w + x.l}g)</span></td>
      <td class="num"><div class="pwr-box"><div class="pwr-bar"><div class="pwr-fill" style="width:${barPct(x.avg || 0.5)}%"></div></div><span class="pwr-num">${x.avg != null ? pct(x.avg) : "—"}</span></div></td>
      <td class="num hide-md"><div class="splits"><span class="sp-chip"><small>FAV</small>${x.favW}-${x.favN - x.favW}</span><span class="sp-chip"><small>DOG</small>${x.dogW}-${x.dogN - x.dogW}</span></div></td>
      <td class="num hide-sm"><span class="acc-pill${accCls}">${esc(accTxt)}</span></td>
      <td class="next-cell">${stHtml}</td>
    </tr>`;
  }).join("");

  const divCards = DIVISIONS.map(([div, teams]) => {
    const items = teams.map(t => rowsData.find(x => x.team === t)).filter(Boolean).sort((a, b) => a.rank - b.rank).map(x => `<li class="div-item" data-conf="${esc(x.league)}" data-next="0" data-edge="0" data-post="${x.postN > 0 ? "1" : "0"}" data-search="${esc(`${x.team} ${x.div}`)}">
      <img src="${mlbLogo(x.team)}" alt="" width="26" height="26" loading="lazy">
      <div class="di-mid">
        <div class="di-top"><a class="di-name" href="/mlb/teams/${x.slug}/">${esc(x.team)}</a><span class="di-rec">${x.w}-${x.l}</span></div>
        <div class="di-sub">Fav ${x.favW}-${x.favN - x.favW} · Dog ${x.dogW}-${x.dogN - x.dogW}${x.postN ? ` · <span class="edge-badge call">Postseason</span>` : ""}</div>
      </div>
      <div class="di-rk"><b>${x.avg != null ? pct(x.avg) : "—"}</b><small>#${x.rank}</small></div>
    </li>`).join("");
    return `<section class="div-card"><h2>${esc(div)}<span>Avg Leo %</span></h2><ul class="div-list">${items}</ul></section>`;
  }).join("");

  const body = `<style>${HUB_UI.HUB_CSS}</style>
<div class="hub-shell">
  ${HUB_UI.sportTabs("mlb")}
  <header class="hub-hero">
    <p class="eyebrow">MLB Team Research Hub &middot; ${SEASON} Season Archive</p>
    <h1>MLB Teams ${SEASON}: Model Ratings, Splits &amp; Starters</h1>
    <p class="subtitle">Full ${SEASON} season audit across every team Leo analyzed: average pre-game win probability, favorite vs. underdog records, Leo accuracy, and top starting pitchers. Next season starts ${NEXT_OPENING_DAY}.</p>
  </header>
  ${spotlights}
  <section class="hub-controls" aria-label="Filter and sort MLB teams">
    <div class="hub-pills">
      <button type="button" class="hub-pill active" data-filter="all">All 30</button>
      <button type="button" class="hub-pill" data-filter="AL">American League</button>
      <button type="button" class="hub-pill" data-filter="NL">National League</button>
      <button type="button" class="hub-pill" data-filter="post">Postseason Teams</button>
    </div>
    <div class="hub-right">
      <input id="hub-search" class="hub-search" type="search" placeholder="Search team or starter…" aria-label="Search MLB teams">
      <div class="view-seg" role="group" aria-label="Switch layout">
        <button type="button" class="active" data-view="table">Power Table</button>
        <button type="button" data-view="divisions">Divisions</button>
      </div>
    </div>
  </section>
  <div class="hub-count"><span id="hub-showing">Showing 30 of 30 teams</span><span>Click any column header to sort &middot; Click any team for starter logs &amp; game archive</span></div>
  <div id="view-table" class="power-wrap"><div class="power-scroll">
    <table class="power-tbl" id="power-table">
      <thead><tr>
        <th class="sortable sorted asc" data-sort="rank" data-dir="asc">Rk</th>
        <th class="sortable" data-sort="name" data-dir="asc">Team</th>
        <th class="num sortable" data-sort="winpct" data-dir="desc">Analyzed W-L</th>
        <th class="num sortable" data-sort="power" data-dir="desc">Avg Leo %</th>
        <th class="num sortable hide-md" data-sort="dogpct" data-dir="desc">Fav / Dog</th>
        <th class="num sortable hide-sm" data-sort="acc" data-dir="desc">Leo Read</th>
        <th>Most Used Starter</th>
      </tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
  </div></div>
  <div id="view-divisions" class="div-cards hidden">${divCards}</div>
  <details class="hub-guide">
    <summary>How to read the MLB team archive</summary>
    <ul>
      <li><b>Analyzed W-L:</b> Each team&rsquo;s win-loss record across the ${SEASON} games Leo analyzed before first pitch (not the full 162-game schedule).</li>
      <li><b>Avg Leo %:</b> Leo&rsquo;s average pre-game win probability for that team across the season &mdash; a clean proxy for full-season team strength.</li>
      <li><b>Fav / Dog splits:</b> Record when Leo favored the team (&gt;50%) vs. when Leo made them an underdog (&lt;50%).</li>
      <li><b>Leo Read:</b> How often Leo&rsquo;s pre-game favorite won in that team&rsquo;s games.</li>
    </ul>
  </details>
  <p class="dim small" style="margin-top:14px">The ${Number(SEASON) + 1} MLB season opens ${NEXT_OPENING_DAY}. Browse <a href="/results/">Leo&rsquo;s ${SEASON} MLB results</a> &middot; <a href="/mlb/matchups/">MLB game archive</a> &middot; <a href="/mlb-cy-young-2026/">2026 Cy Young by the numbers</a>.</p>
</div>
${HUB_UI.HUB_JS}`;

  const jsonld = { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": `${ORIGIN}${url}#page`, name: title.replace(/ \| Leo$/, ""), description: desc, url: ORIGIN + url },
    { "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Leo", item: `${ORIGIN}/` },
      { "@type": "ListItem", position: 2, name: "MLB teams", item: ORIGIN + url } ] } ] };
  return shell({ title, desc, url, jsonld, body, active: "/mlb/teams/" });
}

function main() {
  const file = path.join(ROOT, "data", "review", `mlb-${SEASON}`, "game_review.csv");
  if (!fs.existsSync(file)) { console.log(`No ${path.relative(ROOT, file)}; run scripts/build-mlb-season-review.js first.`); return; }
  const rows = parseCsv(fs.readFileSync(file, "utf8"));
  const pages = loadPageIndex();
  const teamMeta = {}; let n = 0;
  for (const [division, teams] of DIVISIONS) {
    const league = division.startsWith("AL") ? "AL" : "NL";
    for (const team of teams) {
      const games = teamGames(rows, team, pages);
      if (!games.length) { console.log(`No games for ${team}`); continue; }
      const s = summary(team, games);
      const { slug, html } = teamPage(team, division, games);
      const dir = path.join(ROOT, "mlb", "teams", slug);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "index.html"), html);
      const top = s.topStarters[0];
      teamMeta[team] = {
        team, nick: shortName(team), slug, div: division, league,
        w: s.w, l: s.l, winPct: (s.w + s.l) ? s.w / (s.w + s.l) : 0,
        avg: s.avg, favN: s.fav.length, favW: s.favW, dogN: s.dog.length, dogW: s.dogW,
        right: s.right, judged: s.judged, postN: s.post.length,
        topStarter: top ? { name: top[0], n: top[1].n, w: top[1].w, avg: top[1].chance / top[1].n } : null,
      };
      n++;
    }
  }
  fs.writeFileSync(path.join(ROOT, "mlb", "teams", "index.html"), hubPage(teamMeta));
  console.log(`MLB team pages: ${n} teams + hub written to mlb/teams/`);
  console.log(`sitemap.xml: ${require("./lib/sitemap").writeSitemap(ROOT)} pages`);
}
main();
