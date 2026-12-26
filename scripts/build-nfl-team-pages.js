#!/usr/bin/env node
/*
  Leo NFL team pages (2026-11-02, Leo Manager chat on Lynold's instruction;
  business/SEO_GROWTH_LOG.md SEO-07). One page per team at /nfl/teams/<nick>/
  plus a hub at /nfl/teams/.

  What each game row shows, kept apart on purpose (Lynold found the MLB team
  page unclear about whose win or loss a column meant):
    - Leo's win chance FOR THIS TEAM, from the read of record: the last
      capture in data/nfl/prediction-history.csv before kickoff (freeze rule).
    - Leo favored: the team Leo gave more than 50%.
    - Final score, then "<Team> result" (the team's own win or loss).
    - Leo's read: Right when the side Leo favored won, Wrong when it lost.
  Games still to be played show the latest read, marked as not frozen yet.

  Display only: reads frozen reads and finals, changes no number.
  Usage: node scripts/build-nfl-team-pages.js [--season 2026]
*/
"use strict";
const fs = require("fs");
const path = require("path");
const { GA_HEAD } = require("./lib/ga");
const TEAMS = require("./lib/nfl-teams");
const CTA = require("../js/leo-cta.js");   // one conversion line on NFL pages (Lynold, 2026-11-27)

const ROOT = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const SEASON = args.includes("--season") ? args[args.indexOf("--season") + 1] : "2026";
const ORIGIN = "https://ndhorizon.com";

const DIVISIONS = [
  ["AFC East", ["BUF", "MIA", "NE", "NYJ"]], ["AFC North", ["BAL", "CIN", "CLE", "PIT"]],
  ["AFC South", ["HOU", "IND", "JAX", "TEN"]], ["AFC West", ["DEN", "KC", "LAC", "LV"]],
  ["NFC East", ["DAL", "NYG", "PHI", "WAS"]], ["NFC North", ["CHI", "DET", "GB", "MIN"]],
  ["NFC South", ["ATL", "CAR", "NO", "TB"]], ["NFC West", ["ARI", "LA", "SEA", "SF"]],
];
const teamSlug = abbr => TEAMS.nick(abbr).toLowerCase().replace(/[^a-z0-9]+/g, "-");
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// One decimal near a coin flip, so "50%" never sits beside a team Leo favored.
const pct = p => (Math.round(p * 100) === 50 && p !== 0.5) ? `${(p * 100).toFixed(1)}%` : `${Math.round(p * 100)}%`;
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

// Read of record per game: last capture before kickoff. Latest capture for
// games not yet kicked off (shown as not frozen).
function loadReads() {
  const file = path.join(ROOT, "data", "nfl", "prediction-history.csv");
  const frozen = new Map(), latest = new Map();
  if (!fs.existsSync(file)) return { frozen, latest };
  for (const r of parseCsv(fs.readFileSync(file, "utf8"))) {
    const prob = Number(r.model_prob);
    if (!r.game_id || !r.pick || !Number.isFinite(prob)) continue;
    const t = Date.parse(r.captured_at), k = Date.parse(r.kickoff_utc);
    const keep = (m) => { const o = m.get(r.game_id); if (!o || Date.parse(o.captured_at) <= t) m.set(r.game_id, r); };
    keep(latest);
    if (Number.isFinite(k) && t < k) keep(frozen);
  }
  return { frozen, latest };
}

function loadGames() {
  const dir = path.join(ROOT, "data", "nfl", "matchups");
  const out = new Map();
  for (const f of fs.readdirSync(dir).filter(f => f.startsWith(SEASON) && f.endsWith(".json")).sort()) {
    let d; try { d = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (e) { continue; }
    for (const g of Array.isArray(d) ? d : (d.games || [])) {
      if (!g.game_id) continue;
      const url = g.url && fs.existsSync(path.join(ROOT, g.url.replace(/^\/|\/$/g, ""), "index.html")) ? g.url : null;
      out.set(g.game_id, { ...g, pageUrl: url });   // a later file for the same game wins
    }
  }
  return [...out.values()];
}

function teamGames(all, abbr, reads, now) {
  const out = [];
  for (const g of all) {
    if (g.away !== abbr && g.home !== abbr) continue;
    const side = g.home === abbr ? "home" : "away";
    const opp = side === "home" ? g.away : g.home;
    const F = g.final_report && Number.isFinite(Number(g.final_report.home_score)) ? g.final_report : null;
    const kickoff = Date.parse(`${g.date}T${g.kickoff || "13:00"}:00-05:00`);
    const played = !!F;
    const r = reads.frozen.get(g.game_id) || (!played && kickoff > now ? reads.latest.get(g.game_id) : null);
    const chance = r ? (r.pick === abbr ? Number(r.model_prob) : 1 - Number(r.model_prob)) : null;
    const teamPts = F ? Number(side === "home" ? F.home_score : F.away_score) : null;
    const oppPts = F ? Number(side === "home" ? F.away_score : F.home_score) : null;
    const result = F ? (teamPts > oppPts ? "W" : teamPts < oppPts ? "L" : "T") : null;
    const favored = chance === null ? null : chance > 0.5 ? abbr : chance < 0.5 ? opp : null;
    let right = null;
    if (F && favored && result !== "T") right = (favored === abbr) === (result === "W");
    out.push({ game_id: g.game_id, date: g.date, week: g.week, opp, at: side === "away", chance, favored, frozen: !!reads.frozen.get(g.game_id),
      played, teamPts, oppPts, result, right, url: g.pageUrl });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

function shareImageFor(games) {
  const dir = path.join(ROOT, "img", "share");
  const upcoming = (games || []).filter(g => !g.played);
  const target = upcoming.length ? upcoming[upcoming.length - 1] : (games && games[0]);
  if (target && target.game_id && fs.existsSync(path.join(dir, `game-nfl-${target.game_id}.jpg`))) {
    return `/img/share/game-nfl-${target.game_id}.jpg`;
  }
  try {
    const picks = fs.readdirSync(dir).filter(f => /^nfl-picks-\d{4}-\d{2}-\d{2}\.(png|jpg)$/.test(f)).sort();
    if (picks.length) return `/img/share/${picks[picks.length - 1]}`;
  } catch (e) {}
  return "/img/leo-card.png";
}

function summary(games) {
  const done = games.filter(g => g.played);
  const w = done.filter(g => g.result === "W").length, l = done.filter(g => g.result === "L").length, t = done.filter(g => g.result === "T").length;
  const judged = done.filter(g => g.right !== null);
  const right = judged.filter(g => g.right).length;
  const fav = done.filter(g => g.chance !== null && g.chance > 0.5);
  const dog = done.filter(g => g.chance !== null && g.chance < 0.5);
  const withChance = done.filter(g => g.chance !== null);
  const avg = withChance.length ? withChance.reduce((s, g) => s + g.chance, 0) / withChance.length : null;
  return { done, w, l, t, judged, right, fav, favW: fav.filter(g => g.result === "W").length, dog, dogW: dog.filter(g => g.result === "W").length, avg,
    upcoming: games.filter(g => !g.played) };
}
const rec = (w, l, t) => `${w}-${l}${t ? `-${t}` : ""}`;

function shell({ title, desc, url, image, jsonld, body }) {
  const imgUrl = ORIGIN + (image || "/img/leo-card.png");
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
<meta property="og:image" content="${esc(imgUrl)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(imgUrl)}">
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
<div class="notice warn" style="margin-top:28px">For entertainment and informational purposes. Leo&rsquo;s win chances are information, not betting advice, and no model can promise outcomes. 21+. If gambling stops being fun, call 1-800-MY-RESET.</div>
</main>
<footer id="footer"></footer><script src="/js/app.js"></script><script>renderNav("/nfl/teams/"); renderFooter();</script>
</body>
</html>
`;
}

function teamPage(abbr, division, games) {
  const s = summary(games);
  const name = TEAMS.full(abbr), nick = TEAMS.nick(abbr);
  const url = `/nfl/teams/${teamSlug(abbr)}/`;
  const rivals = DIVISIONS.find(d => d[0] === division)[1].filter(t => t !== abbr);
  const next = s.upcoming.length ? s.upcoming[s.upcoming.length - 1] : null;
  const image = shareImageFor(games);
  const title = next
    ? `${name} ${next.at ? "at" : "vs"} ${TEAMS.nick(next.opp)} Prediction | ${SEASON} Odds & Model | Leo`
    : `${name} Prediction & ${SEASON} Odds | Leo`;
  const desc = `${name} prediction and ${SEASON} game-by-game model record (${rec(s.w, s.l, s.t)}).${next ? ` Next: ${next.at ? "at" : "vs"} ${TEAMS.nick(next.opp)} on ${longDate(next.date)}${next.chance !== null ? ` (Leo ${pct(next.chance)})` : ""}.` : ""} Pre-kickoff win chances, spreads, and graded reads.`;

  const say = [];
  if (s.done.length) {
    say.push(`The ${nick} went ${rec(s.w, s.l, s.t)} in the ${s.done.length} games Leo analyzed between ${longDate(s.done[s.done.length - 1].date)} and ${longDate(s.done[0].date)}.`);
    if (s.judged.length) say.push(`The side Leo favored won ${s.right} of ${s.judged.length} of those games.`);
    if (s.fav.length) say.push(`When Leo favored the ${nick}, they went ${rec(s.favW, s.fav.length - s.favW, 0)}.`);
    if (s.dog.length) say.push(`When Leo favored their opponent, the ${nick} went ${rec(s.dogW, s.dog.length - s.dogW, 0)}.`);
  }
  if (next) say.push(`Next: ${next.at ? "at" : "vs"} the ${TEAMS.nick(next.opp)} on ${longDate(next.date)}${next.chance !== null ? `, with Leo at ${pct(next.chance)} for the ${nick} so far` : ""}.`);

  const rows = games.map(g => {
    const opp = `${g.at ? "at" : "vs"} ${esc(TEAMS.nick(g.opp))}`;
    const oppCell = g.url ? `<a href="${g.url}">${opp}</a>` : opp;
    const chance = g.chance === null ? `<span class="dim">No read before kickoff</span>`
      : `${pct(g.chance)}${g.played || g.frozen ? "" : ` <span class="dim small">latest, freezes at kickoff</span>`}`;
    const favored = g.chance === null ? "" : g.favored ? esc(TEAMS.nick(g.favored)) : "Even";
    const score = g.played ? `${esc(TEAMS.nick(abbr))} ${g.teamPts}, ${esc(TEAMS.nick(g.opp))} ${g.oppPts}` : `<span class="dim">Not played yet</span>`;
    const result = !g.played ? "" : g.result === "W" ? `<span class="w">Won</span>` : g.result === "L" ? `<span class="l">Lost</span>` : "Tie";
    const right = g.right === null ? "" : g.right ? `<span class="w">Right</span>` : `<span class="l">Wrong</span>`;
    return `<tr><td>${esc(niceDate(g.date))}<span class="dim small"> Wk ${esc(g.week)}</span></td><td>${oppCell}</td><td>${chance}</td><td>${favored}</td><td class="hide-sm">${score}</td><td>${result}</td><td>${right}</td></tr>`;
  }).join("");

  const teamSignup = `<section id="free-card" class="leo-conv" aria-label="Free ${esc(nick)} card by email" style="background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:16px;padding:18px 20px;margin:18px 0;box-shadow:0 10px 26px rgba(26,37,53,.14)"><div style="font-size:.67rem;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:#E4C878;margin-bottom:4px">Free Pre-Game NFL Card &middot; Zero Spam &middot; 1-Click Unsubscribe</div><h2 style="font-family:'EB Garamond',Georgia,serif;font-size:1.42rem;font-weight:600;color:#fff;margin:0 0 6px;line-height:1.15">Get ${esc(nick)} Final Kickoff Reads &amp; Leo&rsquo;s Free NFL Card</h2><div class="leo-proof-strip" data-leo-proof-strip="nfl"></div><p style="margin:6px 0 12px;color:rgba(245,240,232,.84);font-size:.86rem;line-height:1.48">Pre-kickoff win chances, Official Calls, Anytime TDs, WR Yards, and referee splits before kickoff. Every result graded in public.</p><form class="lydia-signup-form" data-list="free-preview" data-thanks="You&rsquo;re on the list. The next free NFL &amp; NBA card arrives before kickoff or tip." style="display:flex;gap:8px;flex-wrap:wrap"><input type="email" name="email" required placeholder="Enter your email" aria-label="Email address" style="flex:1 1 200px;min-width:0;border:0;border-radius:10px;padding:11px 14px;background:#fff;color:#1A2535;font-size:.94rem"><input type="hidden" name="bot-field"><button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:10px;padding:11px 18px;font-weight:900;font-size:.9rem;cursor:pointer;white-space:nowrap">Send Free Card &rarr;</button></form><div style="margin-top:8px;font-size:.76rem;color:rgba(245,240,232,.78)">Want every call&rsquo;s reasoning &amp; morning miss reviews? <a href="/membership/#samples" style="color:#F5F0E8;font-weight:700;text-decoration:underline">Read a Member Brief sample</a> &middot; <a href="/membership/#join" style="color:#E4C878;font-weight:800;text-decoration:none">Start 7-day free trial ($0 for 7 days, then $10/wk) &rarr;</a></div></section>`;

  const body = `<article>
  <p class="eyebrow"><a href="/nfl/teams/">NFL teams</a> &middot; ${esc(division)} &middot; ${SEASON} season</p>
  <h1>${esc(name)} Prediction &amp; ${SEASON} Model Record</h1>
  <p class="subtitle">${esc(say.join(" "))}</p>
  <div class="stat-row">
    <div class="card"><div class="v">${rec(s.w, s.l, s.t)}</div><div class="k">${esc(nick)} record in games Leo analyzed</div></div>
    <div class="card"><div class="v">${s.right}-${s.judged.length - s.right}</div><div class="k">Leo&rsquo;s reads on ${esc(nick)} games (right&#8209;wrong)</div></div>
    <div class="card"><div class="v">${s.avg === null ? "" : pct(s.avg)}</div><div class="k">Leo&rsquo;s average win chance for the ${esc(nick)}</div></div>
  </div>
  ${teamSignup}
  <h2>Every ${esc(nick)} game</h2>
  <ul class="key dim small">
    <li><b>Leo&rsquo;s chance</b> is Leo&rsquo;s win chance for the ${esc(nick)}, from its last read saved before kickoff.</li>
    <li><b>Leo favored</b> is the team Leo gave the better chance to win.</li>
    <li><b>${esc(nick)} result</b> is whether the ${esc(nick)} won or lost.</li>
    <li><b>Leo&rsquo;s read</b> is Right when the team Leo favored won, and Wrong when it lost.</li>
  </ul>
  <div class="table-wrap"><table class="team-table"><thead><tr><th>Date</th><th>Opponent</th><th>Leo&rsquo;s chance (${esc(nick)})</th><th>Leo favored</th><th class="hide-sm">Final score</th><th>${esc(nick)} result</th><th>Leo&rsquo;s read</th></tr></thead><tbody>${rows}</tbody></table></div>
  <p class="dim small">Opponents link to Leo&rsquo;s full game analysis: spread, total, quarterbacks and touchdown scorer chances.</p>
  <h2>More from the ${esc(division)}</h2>
  <p>${rivals.map(t => `<a href="/nfl/teams/${teamSlug(t)}/">${esc(TEAMS.full(t))}</a>`).join(" &middot; ")}</p>
  <p class="dim small">See <a href="/nfl/teams/">all 32 teams</a>, <a href="/nfl/week/">this week&rsquo;s NFL predictions</a>, <a href="/nfl/games/">every NFL game page</a> and <a href="/nfl/results/">Leo&rsquo;s NFL record</a>.</p>
</article>`;
  const jsonld = { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": `${ORIGIN}${url}#page`, name: title.replace(/ \| Leo$/, ""), description: desc, url: ORIGIN + url,
      about: { "@type": "SportsTeam", name, sport: "American football", memberOf: { "@type": "SportsOrganization", name: "National Football League" } },
      publisher: { "@type": "Organization", "@id": `${ORIGIN}/#organization`, name: "New Dawn Horizon", alternateName: "ND Horizon", url: `${ORIGIN}/` } },
    { "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Leo", item: `${ORIGIN}/` },
      { "@type": "ListItem", position: 2, name: "NFL teams", item: `${ORIGIN}/nfl/teams/` },
      { "@type": "ListItem", position: 3, name, item: ORIGIN + url } ] } ] };
  return { html: shell({ title, desc, url, image, jsonld, body }), record: rec(s.w, s.l, s.t) };
}

// ---- Hub data & League Power + Edge Explorer (/nfl/teams/) ------------------
const HUB_UI = require("./lib/teams-hub-ui");

function loadRatings() {
  const f = path.join(ROOT, "data", "ratings", "nfl.csv");
  const out = {};
  if (!fs.existsSync(f)) return out;
  for (const r of parseCsv(fs.readFileSync(f, "utf8"))) {
    const v = Number(r.leo_overall);
    if (r.abbr && Number.isFinite(v)) {
      out[r.abbr] = {
        rank: Number(r.rank),
        overall: v,
        qb: Number(r.quarterback),
        off: Number(r.offense),
        def: Number(r.defense),
        games: Number(r.games) || 0,
        asOf: r.as_of,
      };
    }
  }
  return out;
}

function loadTeamStats() {
  const f = path.join(ROOT, "data", "nfl", "team-stats-today.json");
  const out = {};
  if (!fs.existsSync(f)) return out;
  try {
    const raw = JSON.parse(fs.readFileSync(f, "utf8"));
    const arr = Array.isArray(raw) ? raw : Object.values(raw.teams || raw);
    for (const r of arr) {
      if (r && r.team) out[r.team] = r;
    }
  } catch (e) {}
  return out;
}

function kickMs(x) {
  if (!x.date) return NaN;
  const m = +x.date.slice(5, 7), off = (m >= 11 || m <= 2) ? "-05:00" : "-04:00";
  return Date.parse(`${x.date}T${x.kickoff || "13:00"}:00${off}`);
}

function mlImplied(price) {
  const p = Number(price);
  if (!Number.isFinite(p) || p === 0) return null;
  return p < 0 ? (-p) / (-p + 100) : 100 / (p + 100);
}

function loadWeek(now, urlByGameId) {
  const dir = path.join(ROOT, "data", "nfl");
  const games = [];
  for (const f of fs.readdirSync(dir)) {
    const m = f.match(/^picks-(\d{4}-\d{2}-\d{2})\.json$/);
    if (!m) continue;
    const d = Date.parse(m[1] + "T12:00:00Z");
    if (!(d > now - 8 * 864e5 && d < now + 9 * 864e5)) continue;
    let arr; try { arr = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (e) { continue; }
    if (Array.isArray(arr)) for (const g of arr) if (g && g.away && g.home && Number.isFinite(Number(g.model_prob))) games.push(g);
  }
  const ahead = games.filter(g => kickMs(g) > now);
  if (!ahead.length) return { week: null, byTeam: {} };
  const week = Math.min(...ahead.map(g => Number(g.week)).filter(Number.isFinite));
  const byTeam = {};
  for (const g of games.filter(g => Number(g.week) === week)) {
    const p = Number(g.model_prob), homeP = g.pick === g.home ? p : 1 - p;
    const day = new Date(g.date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
    const played = kickMs(g) <= now;
    const hImp = mlImplied(g.home_ml), aImp = mlImplied(g.away_ml);
    let homeMkt = null, awayMkt = null;
    if (hImp != null && aImp != null) {
      homeMkt = hImp / (hImp + aImp);
      awayMkt = aImp / (hImp + aImp);
    } else if (Number.isFinite(Number(g.market_prob))) {
      homeMkt = g.pick === g.home ? Number(g.market_prob) : 1 - Number(g.market_prob);
      awayMkt = 1 - homeMkt;
    }
    const mlCall = g.calls && g.calls.ml && g.calls.ml.call ? g.calls.ml.call : null;
    const spCall = g.calls && g.calls.spread && g.calls.spread.call ? g.calls.spread.call : null;
    const spLabel = g.calls && g.calls.spread && g.calls.spread.label ? g.calls.spread.label : null;
    const url = urlByGameId.get(g.game_id) || null;
    const buildSide = (abbr, opp, at, chance, mktP, mlPrice) => {
      const edge = mktP != null ? (chance - mktP) : null;
      const validEdge = !played && chance >= 0.50 && edge != null && edge >= 0.02 && edge <= 0.10;
      let badge = null;
      if (mlCall === abbr) badge = { cls: "call", text: "ML Call" };
      else if (spCall === abbr) badge = { cls: "call", text: spLabel ? `Spread ${spLabel}` : "Spread Call" };
      else if (validEdge) badge = { cls: "val", text: `+${Math.round(edge * 100)}% vs mkt` };
      return { opp, at, chance, mktP, edge, validEdge, mlPrice, day, played, url, badge, hasCall: mlCall === abbr || spCall === abbr, callLabel: mlCall === abbr ? "ML Call" : (spCall === abbr ? (spLabel ? `Spread ${spLabel}` : "Spread Call") : null) };
    };
    byTeam[g.home] = buildSide(g.home, g.away, false, homeP, homeMkt, g.home_ml);
    byTeam[g.away] = buildSide(g.away, g.home, true, 1 - homeP, awayMkt, g.away_ml);
  }
  return { week, byTeam };
}

const ordinal = n => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

function parseWinPct(recStr) {
  const m = String(recStr || "").match(/^(\d+)-(\d+)(?:-(\d+))?$/);
  if (!m) return 0;
  const w = +m[1], l = +m[2], t = +(m[3] || 0), gp = w + l + t;
  return gp ? (w + 0.5 * t) / gp : 0;
}

function hubPage(teamMeta, urlByGameId) {
  const url = "/nfl/teams/";
  const title = `NFL Teams & Power Ratings ${SEASON}: Edges, Matchups & Team Research | Leo`;
  const desc = `All 32 NFL teams ranked by Leo Power Rating (QB, offense, defense) with real records, model-vs-market edges, Leo read accuracy, and links to every ${SEASON} game analysis.`;
  const R = loadRatings(), S = loadTeamStats(), W = loadWeek(Date.now(), urlByGameId);

  const divByTeam = {};
  for (const [div, teams] of DIVISIONS) for (const t of teams) divByTeam[t] = { div, conf: div.startsWith("AFC") ? "AFC" : "NFC" };

  const rowsData = Object.keys(divByTeam).map(abbr => {
    const r = R[abbr] || { rank: 32, overall: 50, qb: 50, off: 50, def: 50, asOf: "" };
    const st = S[abbr] || {};
    const m = teamMeta[abbr] || { w: 0, l: 0, t: 0, right: 0, judged: 0 };
    const nx = W.byTeam[abbr] || null;
    const realRec = st.record || rec(m.w, m.l, m.t);
    const ptDiff = Number.isFinite(Number(st.point_diff)) ? Number(st.point_diff) : null;
    const leoAcc = m.judged ? (m.right / m.judged) : null;
    const edgeVal = nx && !nx.played
      ? (nx.hasCall ? (10 + (nx.edge || 0)) : (nx.validEdge ? nx.edge : (nx.chance >= 0.50 ? (nx.chance - 1) : -99)))
      : -99;
    return {
      abbr,
      full: TEAMS.full(abbr),
      nick: TEAMS.nick(abbr),
      slug: teamSlug(abbr),
      div: divByTeam[abbr].div,
      conf: divByTeam[abbr].conf,
      rank: r.rank,
      overall: r.overall,
      qb: Number.isFinite(r.qb) ? r.qb : null,
      off: Number.isFinite(r.off) ? r.off : null,
      def: Number.isFinite(r.def) ? r.def : null,
      realRec,
      winPct: parseWinPct(realRec),
      ptDiff,
      ppg: Number.isFinite(Number(st.points_for)) ? Number(st.points_for) : null,
      papg: Number.isFinite(Number(st.points_against)) ? Number(st.points_against) : null,
      leoRight: m.right,
      leoJudged: m.judged,
      leoAcc,
      nx,
      edgeVal,
      hasEdge: !!(nx && !nx.played && (nx.hasCall || nx.validEdge)),
    };
  }).sort((a, b) => a.rank - b.rank || b.overall - a.overall);

  const minPwr = Math.min(...rowsData.map(x => x.overall));
  const maxPwr = Math.max(...rowsData.map(x => x.overall));
  const barPct = v => Math.max(8, Math.min(100, Math.round(((v - minPwr) / Math.max(1, maxPwr - minPwr)) * 100)));

  // Spotlight cards: #1 Power, Biggest Model Edge (Leo favorite >=50% within +2%..+10%, else Official Call / Strongest Read), Best Offense, Most Reliable Leo Read
  const top1 = rowsData[0];
  const bestEdge = rowsData.filter(x => x.nx && x.nx.validEdge)
    .sort((a, b) => b.nx.edge - a.nx.edge || b.nx.chance - a.nx.chance)[0]
    || rowsData.filter(x => x.nx && !x.nx.played && x.nx.hasCall)
      .sort((a, b) => b.nx.chance - a.nx.chance)[0]
    || rowsData.filter(x => x.nx && !x.nx.played && x.nx.chance >= 0.50)
      .sort((a, b) => b.nx.chance - a.nx.chance)[0];
  const edgeSpotLabel = bestEdge && bestEdge.nx.validEdge
    ? `Biggest Edge${W.week ? ` · Wk ${W.week}` : ""}`
    : (bestEdge && bestEdge.nx.hasCall ? `Official Call${W.week ? ` · Wk ${W.week}` : ""}` : `Strongest Read${W.week ? ` · Wk ${W.week}` : ""}`);
  const edgeSpotVal = bestEdge
    ? (bestEdge.nx.validEdge ? `+${Math.round(bestEdge.nx.edge * 100)}%` : (bestEdge.nx.callLabel || pct(bestEdge.nx.chance)))
    : "—";
  const edgeSpotSub = bestEdge
    ? `Leo <b>${pct(bestEdge.nx.chance)}</b>${bestEdge.nx.mktP != null ? ` vs mkt ${pct(bestEdge.nx.mktP)}` : ""} ${bestEdge.nx.at ? "at" : "vs"} <b>${esc(TEAMS.nick(bestEdge.nx.opp))}</b>`
    : "No upcoming edge posted";
  const topOff = rowsData.filter(x => x.off != null).sort((a, b) => b.off - a.off)[0];
  const topAcc = rowsData.filter(x => x.leoJudged >= 6).sort((a, b) => b.leoAcc - a.leoAcc || b.leoJudged - a.leoJudged)[0];

  const spotCard = (k, t, val, sub, href, dark) => t ? `<a class="edge-card${dark ? " navy" : ""}" href="${esc(href)}">
    <span class="ec-k">${esc(k)}</span>
    <div class="ec-row"><img src="/img/nfl/${encodeURIComponent(t.abbr)}.png" alt="${esc(t.nick)}" width="32" height="32" loading="lazy"><span class="ec-name">${esc(t.nick)}</span><span class="ec-val">${esc(val)}</span></div>
    <span class="ec-sub">${sub}</span></a>` : "";

  const spotlights = `<section class="edge-strip" aria-label="League edge highlights">
    ${spotCard("#1 Leo Power", top1, top1 ? top1.overall.toFixed(1) : "", top1 ? `<b>${esc(top1.realRec)}</b> · Off ${top1.off != null ? top1.off.toFixed(0) : "—"} · Def ${top1.def != null ? top1.def.toFixed(0) : "—"}${top1.nx ? ` · ${top1.nx.at ? "at" : "vs"} ${esc(TEAMS.nick(top1.nx.opp))}` : ""}` : "", top1 ? `/nfl/teams/${top1.slug}/` : "/nfl/teams/", true)}
    ${spotCard(edgeSpotLabel, bestEdge, edgeSpotVal, edgeSpotSub, bestEdge && bestEdge.nx.url ? bestEdge.nx.url : (bestEdge ? `/nfl/teams/${bestEdge.slug}/` : "/nfl/week/"), false)}
    ${spotCard("Top Rated Offense", topOff, topOff ? topOff.off.toFixed(1) : "—", topOff ? `QB <b>${topOff.qb != null ? topOff.qb.toFixed(1) : "—"}</b>${topOff.ppg != null ? ` · ${topOff.ppg.toFixed(1)} PPG` : ""} · ${esc(topOff.realRec)}` : "", topOff ? `/nfl/teams/${topOff.slug}/` : "/nfl/teams/", false)}
    ${spotCard("Best Leo Read Team", topAcc, topAcc ? `${Math.round(topAcc.leoAcc * 100)}%` : "—", topAcc ? `Leo <b>${topAcc.leoRight}-${topAcc.leoJudged - topAcc.leoRight}</b> picking winners in ${esc(topAcc.nick)} games` : "", topAcc ? `/nfl/teams/${topAcc.slug}/` : "/nfl/teams/", false)}
  </section>`;

  const tableRows = rowsData.map(x => {
    const nx = x.nx;
    const diffHtml = x.ptDiff != null ? `<span class="${x.ptDiff >= 0 ? "pos" : "neg"}">${x.ptDiff >= 0 ? "+" : ""}${x.ptDiff.toFixed(1)}/g</span>` : "";
    const chipCls = v => v == null ? "" : v >= 60 ? " hi" : v <= 42 ? " lo" : "";
    const accCls = x.leoAcc == null ? "" : x.leoAcc >= 0.7 ? " hi" : x.leoAcc < 0.5 ? " lo" : "";
    const accTxt = x.leoJudged ? `${x.leoRight}-${x.leoJudged - x.leoRight} (${Math.round(x.leoAcc * 100)}%)` : "—";
    let nextHtml;
    if (nx) {
      const inner = `<span class="next-top"><span>${esc(nx.day)} ${nx.at ? "@" : "vs"} ${esc(TEAMS.nick(nx.opp))}</span><span>Leo ${pct(nx.chance)}</span></span>` +
        `<span class="next-bot">${nx.played ? '<span class="edge-badge bye">Played</span>' : ""}${nx.badge ? `<span class="edge-badge ${nx.badge.cls}">${esc(nx.badge.text)}</span>` : (nx.mktP != null && !nx.played ? `<span>Mkt ${pct(nx.mktP)}</span>` : "")}</span>`;
      nextHtml = nx.url ? `<a class="next-link" href="${esc(nx.url)}">${inner}</a>` : `<div class="next-link">${inner}</div>`;
    } else {
      nextHtml = `<span class="edge-badge bye">${W.week ? `Week ${W.week} bye` : "Off week"}</span>`;
    }
    return `<tr data-conf="${esc(x.conf)}" data-next="${nx && !nx.played ? "1" : "0"}" data-edge="${x.hasEdge ? "1" : "0"}" data-search="${esc(`${x.full} ${x.abbr} ${x.div}`)}" data-rank="${x.rank}" data-name="${esc(x.full)}" data-winpct="${x.winPct.toFixed(4)}" data-power="${x.overall.toFixed(2)}" data-off="${x.off != null ? x.off.toFixed(2) : 0}" data-acc="${x.leoAcc != null ? x.leoAcc.toFixed(4) : -1}" data-edgeval="${x.edgeVal.toFixed(4)}">
      <td class="rk-cell">${x.rank}</td>
      <td><div class="tm-cell"><img class="tm-logo" src="/img/nfl/${encodeURIComponent(x.abbr)}.png" alt="" width="28" height="28" loading="lazy"><div><a class="tm-name" href="/nfl/teams/${x.slug}/">${esc(x.full)}</a><span class="tm-div">${esc(x.div)}</span></div></div></td>
      <td class="num"><span class="rec-main">${esc(x.realRec)}</span><span class="rec-sub">${diffHtml}</span></td>
      <td class="num"><div class="pwr-box"><div class="pwr-bar"><div class="pwr-fill" style="width:${barPct(x.overall)}%"></div></div><span class="pwr-num">${x.overall.toFixed(1)}</span></div></td>
      <td class="num hide-md"><div class="splits"><span class="sp-chip${chipCls(x.off)}"><small>OFF</small>${x.off != null ? x.off.toFixed(0) : "—"}</span><span class="sp-chip${chipCls(x.def)}"><small>DEF</small>${x.def != null ? x.def.toFixed(0) : "—"}</span><span class="sp-chip${chipCls(x.qb)}"><small>QB</small>${x.qb != null ? x.qb.toFixed(0) : "—"}</span></div></td>
      <td class="num hide-sm"><span class="acc-pill${accCls}">${esc(accTxt)}</span></td>
      <td class="next-cell">${nextHtml}</td>
    </tr>`;
  }).join("");

  const byAbbr = Object.fromEntries(rowsData.map(x => [x.abbr, x]));
  const divCards = DIVISIONS.map(([div, teams]) => {
    const items = teams.map(t => byAbbr[t]).filter(Boolean).sort((a, b) => a.rank - b.rank).map(x => {
      const nx = x.nx;
      const nxTxt = nx ? `${nx.day} ${nx.at ? "@" : "vs"} ${TEAMS.nick(nx.opp)} · Leo ${pct(nx.chance)}` : (W.week ? `Week ${W.week} bye` : "");
      return `<li class="div-item" data-conf="${esc(x.conf)}" data-next="${nx && !nx.played ? "1" : "0"}" data-edge="${x.hasEdge ? "1" : "0"}" data-search="${esc(`${x.full} ${x.abbr} ${x.div}`)}">
        <img src="/img/nfl/${encodeURIComponent(x.abbr)}.png" alt="" width="26" height="26" loading="lazy">
        <div class="di-mid">
          <div class="di-top"><a class="di-name" href="/nfl/teams/${x.slug}/">${esc(x.full)}</a><span class="di-rec">${esc(x.realRec)}</span></div>
          <div class="di-sub">${nx && nx.url ? `<a href="${esc(nx.url)}">${esc(nxTxt)}</a>` : esc(nxTxt)}${nx && nx.badge ? ` <span class="edge-badge ${nx.badge.cls}">${esc(nx.badge.text)}</span>` : ""}</div>
        </div>
        <div class="di-rk"><b>${x.overall.toFixed(1)}</b><small>#${x.rank}</small></div>
      </li>`;
    }).join("");
    return `<section class="div-card"><h2>${esc(div)}<span>Power</span></h2><ul class="div-list">${items}</ul></section>`;
  }).join("");

  const asOf = (Object.values(R)[0] || {}).asOf || "today";
  const body = `<style>${HUB_UI.HUB_CSS}${CTA.CSS}</style>
<div class="hub-shell">
  ${HUB_UI.sportTabs("nfl")}
  <header class="hub-hero">
    <p class="eyebrow">NFL Team Edge Explorer &middot; ${SEASON} Season</p>
    <h1>NFL Teams, Power Ratings &amp; Market Edges</h1>
    <p class="subtitle">Compare every team&rsquo;s real record against Leo&rsquo;s underlying QB, offense, and defense ratings. Sort the league to spot overrated favorites, undervalued dogs, and live model-vs-market gaps${W.week ? ` heading into Week ${W.week}` : ""}.</p>
  </header>
  ${spotlights}
  <section class="hub-controls" aria-label="Filter and sort NFL teams">
    <div class="hub-pills">
      <button type="button" class="hub-pill active" data-filter="all">All 32</button>
      <button type="button" class="hub-pill" data-filter="AFC">AFC</button>
      <button type="button" class="hub-pill" data-filter="NFC">NFC</button>
      <button type="button" class="hub-pill" data-filter="next">Playing${W.week ? ` Wk ${W.week}` : " Next"}</button>
      <button type="button" class="hub-pill" data-filter="edges">Model Edges</button>
    </div>
    <div class="hub-right">
      <input id="hub-search" class="hub-search" type="search" placeholder="Search team or division…" aria-label="Search NFL teams">
      <div class="view-seg" role="group" aria-label="Switch layout">
        <button type="button" class="active" data-view="table">Power Table</button>
        <button type="button" data-view="divisions">Divisions</button>
      </div>
    </div>
  </section>
  <div class="hub-count"><span id="hub-showing">Showing 32 of 32 teams</span><span>Click any column header to sort &middot; Click any team for full game log</span></div>
  <div id="view-table" class="power-wrap"><div class="power-scroll">
    <table class="power-tbl" id="power-table">
      <thead><tr>
        <th class="sortable sorted asc" data-sort="rank" data-dir="asc">Rk</th>
        <th class="sortable" data-sort="name" data-dir="asc">Team</th>
        <th class="num sortable" data-sort="winpct" data-dir="desc">Record</th>
        <th class="num sortable" data-sort="power" data-dir="desc">Leo Power</th>
        <th class="num sortable hide-md" data-sort="off" data-dir="desc">Off / Def / QB</th>
        <th class="num sortable hide-sm" data-sort="acc" data-dir="desc">Leo Read</th>
        <th class="sortable" data-sort="edgeval" data-dir="desc">Next Game &amp; Edge</th>
      </tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
  </div></div>
  <div id="view-divisions" class="div-cards hidden">${divCards}</div>
  <details class="hub-guide">
    <summary>How to use this page to find betting edges</summary>
    <ul>
      <li><b>Record vs. Leo Power:</b> When a team&rsquo;s Leo Power rank is much higher than its W-L record (or vice versa), books and casual bettors often lag the underlying QB/offense/defense efficiency.</li>
      <li><b>Off / Def / QB splits:</b> Scored 0&ndash;100 relative to the league. Green chips mark top-tier units (60+); red chips flag exploitable weaknesses (42 or below).</li>
      <li><b>Leo Read:</b> Shows how often Leo&rsquo;s pre-kickoff favorite won in that team&rsquo;s games (kept separate from the team&rsquo;s own W-L record).</li>
      <li><b>Next Game &amp; Edge:</b> Shows Leo&rsquo;s live win chance vs. no-vig market odds. Click any matchup pill to open the full game page, spread, referee crew trend, and player props.</li>
    </ul>
  </details>
  <p class="dim small" style="margin-top:14px">Leo ratings updated ${esc(asOf)}. Explore <a href="/nfl/week/">this week&rsquo;s full card</a> &middot; <a href="/nfl/anytime-touchdowns/">Anytime TDs</a> &middot; <a href="/nfl/receiving-yards/">WR Receiving Yards</a> &middot; <a href="/nfl/results/">Leo&rsquo;s graded NFL results</a>.</p>
  ${CTA.html()}
</div>
${HUB_UI.HUB_JS}`;

  const jsonld = { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": `${ORIGIN}${url}#page`, name: title.replace(/ \| Leo$/, ""), description: desc, url: ORIGIN + url },
    { "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Leo", item: `${ORIGIN}/` },
      { "@type": "ListItem", position: 2, name: "NFL teams", item: ORIGIN + url } ] } ] };
  return shell({ title, desc, url, jsonld, body });
}

function main() {
  const all = loadGames();
  const reads = loadReads();
  const now = Date.now();
  const urlByGameId = new Map();
  for (const g of all) if (g.game_id && g.pageUrl) urlByGameId.set(g.game_id, g.pageUrl);
  const teamMeta = {}; let n = 0;
  for (const [division, teams] of DIVISIONS) {
    for (const abbr of teams) {
      const games = teamGames(all, abbr, reads, now);
      if (!games.length) { console.log(`No games for ${abbr}`); continue; }
      const s = summary(games);
      const { html } = teamPage(abbr, division, games);
      const dir = path.join(ROOT, "nfl", "teams", teamSlug(abbr));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "index.html"), html);
      teamMeta[abbr] = { w: s.w, l: s.l, t: s.t, right: s.right, judged: s.judged.length }; n++;
    }
  }
  fs.writeFileSync(path.join(ROOT, "nfl", "teams", "index.html"), hubPage(teamMeta, urlByGameId));
  console.log(`NFL team pages: ${n} teams + hub written to nfl/teams/`);
}
if (require.main === module) main();
module.exports = { teamSlug };
