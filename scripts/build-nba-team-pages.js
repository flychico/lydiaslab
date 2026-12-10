#!/usr/bin/env node
/*
  Leo NBA team pages (SEO-07, HO-0039 part A, DEC-20261110-31). One page per
  team at /nba/teams/<nickname>/ (celtics, trail-blazers, 76ers: the same slug
  as the game addresses, scripts/lib/nba-urls.js) plus a hub at /nba/teams/.
  Set up like the NFL team pages (scripts/build-nfl-team-pages.js).

  Each game row keeps the team and Leo apart:
    - Leo's win chance FOR THIS TEAM, from the read of record (the last
      capture before tip; graded games read it from results-ledger.csv).
    - Leo favored: the team Leo gave more than 50%.
    - Final score, then "<Team> result" (the team's own win or loss).
    - Leo's read: Right when the team Leo favored won, Wrong when it lost.
    - Leo's spread for this team beside the DraftKings spread, and the call
      on the game (Leo Pick or no call) with its result.
  Games not played yet come from the latest card, marked "latest, freezes at
  tip" until they tip.

  Display only: reads frozen reads, grades and the schedule; changes no number.
  Usage: node scripts/build-nba-team-pages.js
*/
"use strict";
const fs = require("fs");
const path = require("path");
const { GA_HEAD } = require("./lib/ga");
const URLS = require("./lib/nba-urls");
const PK = require("./lib/nba-picks");
const TA = require("./lib/nba-team-analysis");
const CTA = require("../js/leo-cta.js");   // one conversion line, as on the NFL pages (Lynold, 2026-11-28)   // shooting, with and without, duos (Lynold, 2026-11-17)

const ROOT = path.resolve(__dirname, ".."), DIR = path.join(ROOT, "data", "nba");
const ORIGIN = "https://ndhorizon.com";
// Conferences and divisions, ESPN abbreviations (as in build-nba-team-stats.js).
const DIVISIONS = [
  ["Eastern Conference: Atlantic", ["BOS", "BKN", "NY", "PHI", "TOR"]], ["Eastern Conference: Central", ["CHI", "CLE", "DET", "IND", "MIL"]],
  ["Eastern Conference: Southeast", ["ATL", "CHA", "MIA", "ORL", "WSH"]], ["Western Conference: Northwest", ["DEN", "MIN", "OKC", "POR", "UTAH"]],
  ["Western Conference: Pacific", ["GS", "LAC", "LAL", "PHX", "SAC"]], ["Western Conference: Southwest", ["DAL", "HOU", "MEM", "NO", "SA"]],
];
const nick = a => URLS.nick(a);
const teamSlug = abbr => URLS.slugify(URLS.nick(abbr));
const teamUrl = abbr => `/nba/teams/${teamSlug(abbr)}/`;
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// One decimal near a coin flip, so "50%" never sits beside a team Leo favored.
const pct = p => (Math.round(p * 100) === 50 && p !== 0.5) ? `${(p * 100).toFixed(1)}%` : `${Math.round(p * 100)}%`;
const sgn = v => v == null ? "" : v === 0 ? "PK" : (v > 0 ? "+" : "") + v;
const units = v => (v > 0 ? "+" : "") + (+v).toFixed(2) + "u";
const num = v => v === "" || v == null || !Number.isFinite(+v) ? null : +v;
const niceDate = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const longDate = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return d; } };
function readCsv(file) {
  if (!fs.existsSync(file)) return [];
  const [head, ...lines] = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  const h = head.split(",");
  return lines.map(l => { const c = l.split(","); return Object.fromEntries(h.map((k, i) => [k, c[i] ?? ""])); });
}
const pageUrl = g => { const u = g.url || URLS.gamePath(g); return fs.existsSync(path.join(ROOT, u.replace(/^\/|\/$/g, ""), "index.html")) ? u : null; };
/** Leo's home spread on the .5 grid, rounded toward DraftKings (DEC-20261102-03). */
function leoHomeSpread(margin, dk) { const s = -margin; const v = dk == null ? Math.round(s * 2) / 2 : s > dk ? Math.floor(s * 2) / 2 : Math.ceil(s * 2) / 2; return v === 0 ? 0 : v; }

/** Every game Leo has read: graded games from the ledger, then games on dated cards not graded yet. */
function loadGames(now) {
  const out = new Map();
  for (const r of readCsv(path.join(DIR, "results-ledger.csv"))) {
    const g = { id: r.game_id, date: r.date, away: r.away, home: r.home, played: true, frozen: true, hs: +r.home_score, as: +r.away_score,
      p_home: +r.leo_p_home, margin: +r.leo_home_margin, dk: num(r.mkt_home_spread), pick: null };
    if (r.pick_result && r.date >= PK.TRACK_FROM) g.pick = { team: r.pick_team, price: num(r.pick_price), result: r.pick_result, units: num(r.pick_units) };
    out.set(g.id, g);
  }
  const cards = fs.readdirSync(DIR).filter(f => /^picks-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().slice(-3);
  for (const f of cards) for (const c of (readJson(path.join(DIR, f), { games: [] }).games || [])) {
    const id = String(c.game_id), L = c.leo || {};
    if (out.has(id) || L.p_home == null) continue;
    const tipped = c.tip_utc && Date.parse(c.tip_utc) <= now, pk = L.pick && L.pick.ok ? L.pick : null;
    out.set(id, { id, date: c.date, away: c.away, home: c.home, played: false, frozen: !!tipped, url: c.url, hs: null, as: null,
      p_home: +L.p_home, margin: +L.home_margin, dk: num((c.market || {}).home_spread),
      pick: pk ? { team: pk.team, price: pk.price, result: "", units: null } : null });
  }
  return [...out.values()];
}

/** Full names and each team's next scheduled game, from data/nba/schedule.json. */
function loadSchedule(today) {
  const names = {}, next = {};
  for (const d of (readJson(path.join(DIR, "schedule.json"), { days: [] }).days || [])) for (const g of d.games) {
    names[g.home] = g.home_name; names[g.away] = g.away_name;
    if (d.date >= today && !g.final) for (const [t, o, at] of [[g.home, g.away, false], [g.away, g.home, true]]) if (!next[t]) next[t] = { date: d.date, opp: o, at };
  }
  return { names, next };
}

function teamGames(all, abbr) {
  return all.filter(g => g.away === abbr || g.home === abbr).map(g => {
    const home = g.home === abbr, opp = home ? g.away : g.home;
    const chance = home ? g.p_home : 1 - g.p_home;
    const teamPts = g.played ? (home ? g.hs : g.as) : null, oppPts = g.played ? (home ? g.as : g.hs) : null;
    const result = g.played ? (teamPts > oppPts ? "W" : "L") : null;
    const favored = chance > 0.5 ? abbr : chance < 0.5 ? opp : null;
    const hs = leoHomeSpread(g.margin, g.dk);
    return { ...g, opp, at: !home, chance, favored, teamPts, oppPts, result, right: g.played && favored ? (favored === abbr) === (result === "W") : null,
      leoSpread: home ? hs : (hs === 0 ? 0 : -hs), dkSpread: g.dk == null ? null : home ? g.dk : (g.dk === 0 ? 0 : -g.dk), url: pageUrl(g) };
  }).sort((a, b) => b.date.localeCompare(a.date));
}

function summary(games, abbr) {
  const done = games.filter(g => g.played);
  const w = done.filter(g => g.result === "W").length, l = done.length - w;
  const judged = done.filter(g => g.right !== null), right = judged.filter(g => g.right).length;
  const fav = done.filter(g => g.chance > 0.5), dog = done.filter(g => g.chance < 0.5);
  // Leo's official calls ON this team (a Leo Pick on them to win).
  const calls = done.flatMap(g => [g.pick].filter(c => c && c.team === abbr && c.result));
  const cw = calls.filter(c => c.result === "win").length, cl = calls.filter(c => c.result === "loss").length;
  return { done, w, l, judged, right, fav, favW: fav.filter(g => g.result === "W").length, dog, dogW: dog.filter(g => g.result === "W").length,
    calls, cw, cl, cu: calls.reduce((t, c) => t + (c.units || 0), 0), upcoming: games.filter(g => !g.played) };
}
const rec = (w, l) => `${w}-${l}`;

function shell({ title, desc, url, jsonld, body }) {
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
.team-table th{font-size:.72rem;text-transform:uppercase;letter-spacing:.05em;color:var(--text-dim)}
.team-table .w{color:var(--good);font-weight:800}.team-table .l{color:var(--danger);font-weight:800}
.team-table td.nw{white-space:nowrap}
.table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
.an-table{width:100%;border-collapse:collapse;font-size:.88rem;margin:8px 0 6px}
.an-table th,.an-table td{padding:7px 8px;border-bottom:1px solid var(--border);text-align:left;vertical-align:top}
.an-table th{font-size:.7rem;text-transform:uppercase;letter-spacing:.05em;color:var(--text-dim)}
.an-table .rk{font-size:.72rem;color:var(--text-dim);margin-left:4px}
.an-duos{padding-left:18px;line-height:1.6;font-size:.9rem}
.stat-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:16px 0}
.stat-row .card{padding:12px 14px}.stat-row .v{font-size:1.4rem;font-weight:800}.stat-row .k{font-size:.78rem;color:var(--text-dim)}
.div-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}
.div-grid ul{margin:6px 0 0;padding-left:18px;line-height:1.8}
.key{margin:8px 0 12px;padding-left:18px;line-height:1.6}
.team-table .only-sm{display:none}
/* Phones: each game is a card, one labelled line per column, so nothing sits off screen. */
@media (max-width:640px){
  .team-table thead{display:none}
  .team-table,.team-table tbody{display:block}
  .team-table tr{display:block;border:1px solid var(--border);border-radius:12px;padding:8px 12px;margin:0 0 10px;background:var(--bg-card)}
  .team-table td{display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-bottom:1px dashed var(--border);text-align:right}
  .team-table td:last-child{border-bottom:0}
  .team-table td::before{content:attr(data-l);flex:0 0 42%;text-align:left;font-size:.72rem;text-transform:uppercase;letter-spacing:.05em;color:var(--text-dim);padding-top:2px}
  .team-table td.head{display:block;text-align:left;font-weight:800;font-size:1rem;border-bottom:1px solid var(--border)}
  .team-table td.head::before{content:none}
  .team-table td.date{display:none}
  .team-table .only-sm{display:inline}
}
</style>
<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>
</head>
<body>
<nav id="nav"></nav>
<main>
${body}
<div class="notice warn" style="margin-top:28px">For entertainment and informational purposes. Leo&rsquo;s win chances and picks are a tracked public test, not betting advice, and no model can promise outcomes. 21+. If gambling stops being fun, call 1-800-MY-RESET.</div>
</main>
<footer id="footer"></footer><script src="/js/app.js"></script><script>renderNav("/nba/teams/"); renderFooter();</script>
</body>
</html>
`;
}

function callCell(g) {
  const res = c => c.result === "win" ? ` <span class="w">Won</span> ${units(c.units)}` : c.result === "loss" ? ` <span class="l">Lost</span> ${units(c.units)}` : c.result === "push" ? " Push" : "";
  const parts = [];
  if (g.pick) parts.push(`Pick ${esc(nick(g.pick.team))} ${sgn(g.pick.price)}${res(g.pick)}`);
  return parts.length ? parts.join("<br>") : `<span class="dim">No call</span>`;
}

/** Team analysis sections: how they shoot, with and without each regular, duos. */
function analysis(abbr, N, AN) {
  const T = AN && AN.teams[abbr];
  if (!T || !T.shooting) return "";
  const S = T.shooting, O = T.opp, R = T.ranks || {}, st = T.stats;
  const p1 = v => v == null ? "&ndash;" : (v * 100).toFixed(1) + "%";
  const d1 = v => v == null ? "&ndash;" : (+v).toFixed(1);
  const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th"));
  const rk = k => R[k] ? `<span class="rk">${ord(R[k])}</span>` : "";
  const row = (lab, a, ka, b, kb) => `<tr><td>${lab}</td><td><b>${a}</b> ${rk(ka)}</td><td>${b == null ? "" : `${b} ${rk(kb)}`}</td></tr>`;
  const shoot = `<div class="table-wrap"><table class="an-table"><thead><tr><th></th><th>${esc(N)}</th><th>Opponents vs ${esc(N)}</th></tr></thead><tbody>
    ${row("Field goal %", p1(S.fg), "shooting.fg", p1(O.fg), "opp.fg")}
    ${row("Three point %", p1(S.three), "shooting.three", p1(O.three), "opp.three")}
    ${row("Threes made a game", `${d1(S.threes)} <span class="dim small">of ${d1(S.threeAtt)}</span>`, "shooting.threes", `${d1(O.threes)} <span class="dim small">of ${d1(O.threeAtt)}</span>`, "opp.threes")}
    ${row("Effective FG %", p1(S.efg), "shooting.efg", p1(O.efg), "opp.efg")}
    ${row("Free throw %", p1(S.ft), "shooting.ft", null)}
    ${row("Free throws tried a game", d1(S.fta), null, d1(O.fta), null)}
    ${row("Rebounds a game", d1(S.reb), "shooting.reb", d1(O.reb), null)}
    ${row("Assists a game", d1(S.ast), "shooting.ast", null)}
    ${row("Turnovers a game", d1(S.tov), "shooting.tov", d1(O.tov), null)}
  </tbody></table></div>`;
  const tiles = st ? `<div class="stat-row an-tiles">
    <div class="card"><div class="v">${st.home ? `${st.home.w}-${st.home.l}` : "&ndash;"} / ${st.away ? `${st.away.w}-${st.away.l}` : "&ndash;"}</div><div class="k">Home / away record</div></div>
    <div class="card"><div class="v">${st.last10 ? `${st.last10.w}-${st.last10.l}` : "&ndash;"}</div><div class="k">Last 10 games${st.streak ? ` &middot; streak ${esc(st.streak)}` : ""}</div></div>
    <div class="card"><div class="v">${d1(st.off_rtg)} / ${d1(st.def_rtg)}</div><div class="k">Points scored / allowed per 100 possessions</div></div>
    <div class="card"><div class="v">${d1(st.pace)}</div><div class="k">Pace: possessions a game</div></div>
  </div>` : "";
  const recTxt = r => r ? `${r.w}-${r.l}, ${r.margin >= 0 ? "+" : ""}${r.margin.toFixed(1)}` : `<span class="dim">no games</span>`;
  const ww = T.withWithout.map(p => `<tr><td><b>${esc(p.name)}</b><br><span class="dim small">${p.gp} games, ${p.mpg.toFixed(0)} min</span></td><td>${recTxt(p.with)}</td><td>${p.without ? recTxt(p.without) : `<span class="dim">Played every game</span>`}</td></tr>`).join("");
  const missed = T.withWithout.filter(p => p.without);
  const lead = missed.length
    ? (() => { const m = missed.slice().sort((a, b) => (a.without.margin - a.with.margin) - (b.without.margin - b.with.margin))[0];
        const say = r => `${r.w}-${r.l} (${r.margin >= 0 ? "+" : ""}${r.margin.toFixed(1)} a game)`;
        return `Biggest swing so far: the ${esc(N)} are ${say(m.with)} with ${esc(m.name)} and ${say(m.without)} without him.`; })()
    : `Every regular has played every game in this stretch, so there is no without sample yet.`;
  const duoLine = d => {
    const parts = [`both played ${recTxt(d.both)}`];
    if (d.onlyA) parts.push(`${esc(d.a.split(" ").slice(-1)[0])} without ${esc(d.b.split(" ").slice(-1)[0])} ${recTxt(d.onlyA)}`);
    if (d.onlyB) parts.push(`${esc(d.b.split(" ").slice(-1)[0])} without ${esc(d.a.split(" ").slice(-1)[0])} ${recTxt(d.onlyB)}`);
    if (d.neither) parts.push(`neither ${recTxt(d.neither)}`);
    return `<li><b>${esc(d.a)} and ${esc(d.b)}</b>: ${parts.join("; ")}.</li>`;
  };
  const range = AN.from && AN.through ? `${longDate(AN.from)} to ${longDate(AN.through)}` : "this season";
  return `<h2>How the ${esc(N)} play</h2>
  <p class="dim small">From the box score of every ${esc(N)} game, ${esc(range)} (${T.gp} games). Rank is among the 30 teams; for opponents, 1st means the stingiest defense.</p>
  ${tiles}${shoot}
  <h2>With and without</h2>
  <p>${lead}</p>
  <p class="dim small">The ${esc(N)}&rsquo; record and average margin in games each regular played and in games he missed. Small samples: a few games are not proof.</p>
  <div class="table-wrap"><table class="an-table"><thead><tr><th>Player</th><th>With him</th><th>Without him</th></tr></thead><tbody>${ww}</tbody></table></div>
  <h3>Duos</h3>
  <ul class="an-duos">${T.duos.map(duoLine).join("")}</ul>`;
}

function teamPage(abbr, division, games, sched, AN) {
  const s = summary(games, abbr), name = sched.names[abbr] || nick(abbr), N = nick(abbr), url = teamUrl(abbr);
  const rivals = DIVISIONS.find(d => d[0] === division)[1].filter(t => t !== abbr);
  const nx = sched.next[abbr], nxRead = nx && s.upcoming.find(g => g.date === nx.date);
  const title = `${name} Prediction${nx ? ` ${nx.at ? "at" : "vs"} ${nick(nx.opp)}` : ""} | 2026-27 Spread & Model | Leo`;
  const desc = `${name} prediction, spread, and 2026-27 game log.${nx ? ` Next: ${nx.at ? "at" : "vs"} ${nick(nx.opp)} on ${longDate(nx.date)}${nxRead ? ` (Leo ${pct(nxRead.chance)})` : ""}.` : ""} Pre-tip win chances, with/without injury splits, and graded reads.`;

  const say = [];
  if (s.done.length) {
    say.push(`The ${N} went ${rec(s.w, s.l)} in the ${s.done.length} ${s.done.length === 1 ? "game" : "games"} Leo analyzed between ${longDate(s.done[s.done.length - 1].date)} and ${longDate(s.done[0].date)}.`);
    if (s.judged.length) say.push(`The team Leo favored won ${s.right} of ${s.judged.length}.`);
    if (s.fav.length) say.push(`When Leo favored the ${N}, they went ${rec(s.favW, s.fav.length - s.favW)}.`);
    if (s.dog.length) say.push(`When Leo favored their opponent, the ${N} went ${rec(s.dogW, s.dog.length - s.dogW)}.`);
  }
  if (nx) say.push(`Next: ${nx.at ? "at" : "vs"} the ${nick(nx.opp)} on ${longDate(nx.date)}${nxRead ? `, with Leo at ${pct(nxRead.chance)} for the ${N}${nxRead.frozen ? "" : " so far"}` : ""}.`);

  const rows = games.map(g => {
    const opp = `${g.at ? "at" : "vs"} ${esc(nick(g.opp))}`;
    const chance = `${pct(g.chance)}${g.played || g.frozen ? "" : ` <span class="dim small">latest, freezes at tip</span>`}`;
    const score = g.played ? `${esc(N)} ${g.teamPts}, ${esc(nick(g.opp))} ${g.oppPts}` : `<span class="dim">Not played yet</span>`;
    const result = !g.played ? "" : g.result === "W" ? `<span class="w">Won</span>` : `<span class="l">Lost</span>`;
    const right = g.right === null ? "" : g.right ? `<span class="w">Right</span>` : `<span class="l">Wrong</span>`;
    const L = t => ` data-l="${esc(t)}"`;
    return `<tr><td class="nw date">${esc(niceDate(g.date))}</td><td class="head"><span class="only-sm">${esc(niceDate(g.date))} &middot; </span>${g.url ? `<a href="${g.url}">${opp}</a>` : opp}</td><td${L(`Leo's chance (${N})`)}><span>${chance}</span></td><td${L("Leo favored")}>${g.favored ? esc(nick(g.favored)) : "Even"}</td>` +
      `<td${L("Final score")}>${score}</td><td${L(`${N} result`)}>${result || "&nbsp;"}</td><td${L("Leo's read")}>${right || "&nbsp;"}</td><td class="nw"${L("Leo's spread")}>${sgn(g.leoSpread)}</td><td class="nw"${L("Market")}>${g.dkSpread == null ? `<span class="dim">No line</span>` : sgn(g.dkSpread)}</td><td${L("Call")}><span>${callCell(g)}</span></td></tr>`;
  }).join("");

  const teamSignup = `<section id="free-card" class="leo-conv" aria-label="Free ${esc(N)} card by email" style="background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:16px;padding:18px 20px;margin:18px 0;box-shadow:0 10px 26px rgba(26,37,53,.14)"><div style="font-size:.67rem;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:#E4C878;margin-bottom:4px">Free Pre-Game NBA Card &middot; Zero Spam &middot; 1-Click Unsubscribe</div><h2 style="font-family:'EB Garamond',Georgia,serif;font-size:1.42rem;font-weight:600;color:#fff;margin:0 0 6px;line-height:1.15">Get ${esc(N)} Pre-Tip Projections &amp; Leo&rsquo;s Free NBA Card</h2><div class="leo-proof-strip" data-leo-proof-strip="nba"></div><p style="margin:6px 0 12px;color:rgba(245,240,232,.84);font-size:.86rem;line-height:1.48">Pre-tip win chances, Official Prop Calls, injury adjustments, and referee context before tipoff. Graded every morning, misses kept.</p><form class="lydia-signup-form" data-list="free-preview" data-thanks="You&rsquo;re on the list. Tonight&rsquo;s free NBA &amp; NFL card arrives before tip or kickoff." style="display:flex;gap:8px;flex-wrap:wrap"><input type="email" name="email" required placeholder="Enter your email" aria-label="Email address" style="flex:1 1 200px;min-width:0;border:0;border-radius:10px;padding:11px 14px;background:#fff;color:#1A2535;font-size:.94rem"><input type="hidden" name="bot-field"><button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:10px;padding:11px 18px;font-weight:900;font-size:.9rem;cursor:pointer;white-space:nowrap">Send Free Card &rarr;</button></form><div style="margin-top:8px;font-size:.76rem;color:rgba(245,240,232,.78)">Want every call&rsquo;s reasoning &amp; morning miss reviews? <a href="/membership/#samples" style="color:#F5F0E8;font-weight:700;text-decoration:underline">Read a Member Brief sample</a> &middot; <a href="/membership/#join" style="color:#E4C878;font-weight:800;text-decoration:none">Start 7-day free trial ($0 for 7 days, then $10/wk) &rarr;</a></div></section>`;

  const body = `<article>
  <p class="eyebrow"><a href="/nba/teams/">NBA teams</a> &middot; ${esc(division)} &middot; 2026&ndash;27 season</p>
  <h1>${esc(name)} Prediction &amp; 2026&ndash;27 Model Record</h1>
  <p class="subtitle">${esc(say.join(" "))}</p>
  <div class="stat-row">
    <div class="card"><div class="v">${rec(s.w, s.l)}</div><div class="k">${esc(N)} record in games Leo analyzed</div></div>
    <div class="card"><div class="v">${s.fav.length ? rec(s.favW, s.fav.length - s.favW) : "None yet"}</div><div class="k">${esc(N)} record when Leo favored them</div></div>
    <div class="card"><div class="v">${s.right}-${s.judged.length - s.right}</div><div class="k">Leo&rsquo;s reads on ${esc(N)} games (right&#8209;wrong)</div></div>
    <div class="card"><div class="v">${s.calls.length ? `${rec(s.cw, s.cl)}, ${units(s.cu)}` : "None yet"}</div><div class="k">Leo Picks on the ${esc(N)}, in units</div></div>
  </div>
  ${teamSignup}
  ${analysis(abbr, N, AN)}
  <h2>Every ${esc(N)} game</h2>
  <ul class="key dim small">
    <li><b>Leo&rsquo;s chance</b> is Leo&rsquo;s win chance for the ${esc(N)}, from its last read saved before tip.</li>
    <li><b>Leo favored</b> is the team Leo gave the better chance to win.</li>
    <li><b>${esc(N)} result</b> is whether the ${esc(N)} won or lost.</li>
    <li><b>Leo&rsquo;s read</b> is Right when the team Leo favored won, and Wrong when it lost.</li>
    <li><b>Leo&rsquo;s spread</b> and <b>Market</b> are the ${esc(N)}&rsquo; side of the spread: a minus number means favored by that many points.</li>
    <li><b>Call</b> is Leo&rsquo;s official call on the game. A Leo Pick is a team to win at the moneyline price shown. One unit each, a tracked test, not a bet.</li>
  </ul>
  <div class="table-wrap"><table class="team-table"><thead><tr><th>Date</th><th>Opponent</th><th>Leo&rsquo;s chance (${esc(N)})</th><th>Leo favored</th><th>Final score</th><th>${esc(N)} result</th><th>Leo&rsquo;s read</th><th>Leo&rsquo;s spread</th><th>Market</th><th>Call</th></tr></thead><tbody>${rows}</tbody></table></div>
  <p class="dim small">Opponents link to Leo&rsquo;s full game analysis: win chance, spread, injury report and box score.</p>
  <h2>More from the ${esc(division.replace(/^.*: /, ""))} Division</h2>
  <p>${rivals.map(t => `<a href="${teamUrl(t)}">${esc(sched.names[t] || nick(t))}</a>`).join(" &middot; ")}</p>
  <p class="dim small">See <a href="/nba/teams/">all 30 teams</a>, <a href="/nba/scoreboard/">tonight&rsquo;s NBA predictions</a>, <a href="/nba/games/">every NBA game page</a> and <a href="/nba/results/">Leo&rsquo;s NBA results</a>.</p>
</article>`;
  const jsonld = { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": `${ORIGIN}${url}#page`, name: title.replace(/ \| Leo$/, ""), description: desc, url: ORIGIN + url,
      about: { "@type": "SportsTeam", name, sport: "Basketball", memberOf: { "@type": "SportsOrganization", name: "National Basketball Association" } },
      publisher: { "@type": "Organization", "@id": `${ORIGIN}/#organization`, name: "New Dawn Horizon", alternateName: "ND Horizon", url: `${ORIGIN}/` } },
    { "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Leo", item: `${ORIGIN}/` },
      { "@type": "ListItem", position: 2, name: "NBA teams", item: `${ORIGIN}/nba/teams/` },
      { "@type": "ListItem", position: 3, name, item: ORIGIN + url } ] } ] };
  return { html: shell({ title, desc, url, jsonld, body }), record: s.judged.length ? rec(s.right, s.judged.length - s.right) : "" };   // Leo's reads right-wrong in this team's games (Lynold, 2026-11-16)
}

// ---- Hub data & League Power + Edge Explorer (/nba/teams/) ------------------
const HUB_UI = require("./lib/teams-hub-ui");

function loadRatings() {
  const out = {};
  for (const r of readCsv(path.join(ROOT, "data", "ratings", "nba.csv"))) {
    const v = Number(r.leo_rating);
    if (r.abbr && Number.isFinite(v)) out[r.abbr] = { rank: Number(r.rank), v, asOf: r.as_of };
  }
  return out;
}

function loadTeamStats() {
  const raw = readJson(path.join(DIR, "team-stats.json"), null);
  const out = {};
  if (!raw) return out;
  const list = Array.isArray(raw.teams) ? raw.teams : Array.isArray(raw) ? raw : Object.values(raw.teams || raw);
  for (const t of list) if (t && t.team) out[t.team] = t;
  return out;
}

function mlImplied(price) {
  const p = Number(price);
  if (!Number.isFinite(p) || p === 0) return null;
  return p < 0 ? (-p) / (-p + 100) : 100 / (p + 100);
}

function loadNext(today) {
  const by = {};
  const iso = k => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.parse(today + "T12:00:00Z") + k * 864e5));
  for (const k of [0, 1, 2, 3]) {
    const d = iso(k), c = readJson(path.join(DIR, `picks-${d}.json`), null);
    for (const g of (c && c.games) || []) {
      const L = g.leo || {}; if (L.p_home == null || g.completed) continue;
      const day = k === 0 ? "Tonight" : new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
      const M = g.market || {};
      const hImp = mlImplied(M.home_ml), aImp = mlImplied(M.away_ml);
      let homeMkt = null, awayMkt = null;
      if (hImp != null && aImp != null) { homeMkt = hImp / (hImp + aImp); awayMkt = aImp / (hImp + aImp); }
      const pk = L.pick && L.pick.ok ? L.pick : null;
      const url = pageUrl({ away: g.away, home: g.home, date: d, url: g.url });
      const mkSide = (abbr, opp, at, chance, mktP, dkSp) => {
        const edge = mktP != null ? (chance - mktP) : null;
        const validEdge = chance >= 0.50 && edge != null && edge >= 0.02 && edge <= 0.07;
        const hasCall = !!(pk && pk.team === abbr);
        let badge = null;
        if (hasCall) badge = { cls: "call", text: `Leo Pick ${sgn(pk.price)}` };
        else if (validEdge) badge = { cls: "val", text: `+${Math.round(edge * 100)}% vs mkt` };
        return { opp, at, chance, mktP, edge, validEdge, dkSp, day, tonight: k === 0, url, badge, hasCall, callLabel: hasCall ? `Leo Pick ${sgn(pk.price)}` : null, hasEdge: hasCall || validEdge };
      };
      const hSp = num(M.home_spread);
      if (!by[g.home]) by[g.home] = mkSide(g.home, g.away, false, L.p_home, homeMkt, hSp);
      if (!by[g.away]) by[g.away] = mkSide(g.away, g.home, true, 1 - L.p_home, awayMkt, hSp == null ? null : (hSp === 0 ? 0 : -hSp));
    }
  }
  return by;
}

const rpts = v => (v > 0 ? "+" : "") + v.toFixed(1);
const nbaLogo = t => `https://a.espncdn.com/i/teamlogos/nba/500/${t.toLowerCase()}.png`;

function hubPage(teamMeta, sched) {
  const url = "/nba/teams/";
  const title = "NBA Teams & Power Ratings: Edges, Form, Off/Def Splits & Matchups | Leo";
  const desc = "All 30 NBA teams ranked by Leo Power Rating with real W-L records, Last 10 form, Off/Def rating, pace, Leo read accuracy, and tonight's model-vs-market edges.";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const R = loadRatings(), S = loadTeamStats(), N = loadNext(today);

  const divByTeam = {};
  for (const [div, teams] of DIVISIONS) {
    const conf = div.startsWith("Eastern") ? "East" : "West";
    const shortDiv = div.replace(/^.*: /, "");
    for (const t of teams) divByTeam[t] = { div: `${conf} · ${shortDiv}`, fullDiv: div, conf };
  }

  const rowsData = Object.keys(divByTeam).map(abbr => {
    const r = R[abbr] || { rank: 30, v: 0, asOf: "" };
    const st = S[abbr] || {};
    const m = teamMeta[abbr] || { w: 0, l: 0, right: 0, judged: 0 };
    const nx = N[abbr] || null;
    const realW = st.w != null ? st.w : m.w;
    const realL = st.l != null ? st.l : m.l;
    const gp = realW + realL;
    const winPct = gp ? realW / gp : 0;
    const l10 = st.last10 ? `${st.last10.w}-${st.last10.l}` : "";
    const l10w = st.last10 ? st.last10.w : -1;
    const streak = st.streak || "";
    const leoAcc = m.judged ? (m.right / m.judged) : null;
    const edgeVal = nx
      ? (nx.hasCall ? (10 + (nx.edge || 0)) : (nx.validEdge ? nx.edge : (nx.chance >= 0.50 ? (nx.chance - 1) : -99)))
      : -99;
    return {
      abbr,
      full: sched.names[abbr] || nick(abbr),
      nick: nick(abbr),
      url: teamUrl(abbr),
      div: divByTeam[abbr].div,
      conf: divByTeam[abbr].conf,
      rank: r.rank,
      rating: r.v,
      realRec: `${realW}-${realL}`,
      winPct,
      margin: st.margin != null ? Number(st.margin) : null,
      l10,
      l10w,
      streak,
      off: st.off_rtg != null ? Number(st.off_rtg) : null,
      def: st.def_rtg != null ? Number(st.def_rtg) : null,
      pace: st.pace != null ? Number(st.pace) : null,
      leoRight: m.right,
      leoJudged: m.judged,
      leoAcc,
      nx,
      edgeVal,
      hasEdge: !!(nx && nx.hasEdge),
    };
  }).sort((a, b) => a.rank - b.rank || b.rating - a.rating);

  const minR = Math.min(...rowsData.map(x => x.rating));
  const maxR = Math.max(...rowsData.map(x => x.rating));
  const barPct = v => Math.max(8, Math.min(100, Math.round(((v - minR) / Math.max(1, maxR - minR)) * 100)));

  const top1 = rowsData[0];
  const bestEdge = rowsData.filter(x => x.nx && x.nx.validEdge)
    .sort((a, b) => b.nx.edge - a.nx.edge || b.nx.chance - a.nx.chance)[0]
    || rowsData.filter(x => x.nx && x.nx.hasCall)
      .sort((a, b) => b.nx.chance - a.nx.chance)[0]
    || rowsData.filter(x => x.nx && x.nx.chance >= 0.50)
      .sort((a, b) => b.nx.chance - a.nx.chance)[0];
  const edgeSpotLabel = bestEdge && bestEdge.nx.validEdge
    ? "Biggest Market Edge"
    : (bestEdge && bestEdge.nx.hasCall ? "Official Leo Pick" : "Strongest Read");
  const edgeSpotVal = bestEdge
    ? (bestEdge.nx.validEdge ? `+${Math.round(bestEdge.nx.edge * 100)}%` : (bestEdge.nx.callLabel || pct(bestEdge.nx.chance)))
    : "—";
  const edgeSpotSub = bestEdge
    ? `Leo <b>${pct(bestEdge.nx.chance)}</b>${bestEdge.nx.mktP != null ? ` vs mkt ${pct(bestEdge.nx.mktP)}` : ""} · ${esc(bestEdge.nx.day)} ${bestEdge.nx.at ? "@" : "vs"} <b>${esc(nick(bestEdge.nx.opp))}</b>`
    : "Check back once tonight's lines post";
  const hottest = rowsData.filter(x => x.l10w >= 0).sort((a, b) => b.l10w - a.l10w || (b.margin || 0) - (a.margin || 0))[0];
  const topAcc = rowsData.filter(x => x.leoJudged >= 8).sort((a, b) => b.leoAcc - a.leoAcc || b.leoJudged - a.leoJudged)[0];

  const spotCard = (k, t, val, sub, href, dark) => t ? `<a class="edge-card${dark ? " navy" : ""}" href="${esc(href)}">
    <span class="ec-k">${esc(k)}</span>
    <div class="ec-row"><img src="${nbaLogo(t.abbr)}" alt="${esc(t.nick)}" width="32" height="32" loading="lazy"><span class="ec-name">${esc(t.nick)}</span><span class="ec-val">${esc(val)}</span></div>
    <span class="ec-sub">${sub}</span></a>` : "";

  const spotlights = `<section class="edge-strip" aria-label="NBA edge highlights">
    ${spotCard("#1 Leo Power", top1, top1 ? rpts(top1.rating) : "—", top1 ? `<b>${esc(top1.realRec)}</b> · Off ${top1.off != null ? top1.off.toFixed(1) : "—"} · Def ${top1.def != null ? top1.def.toFixed(1) : "—"}${top1.nx ? ` · ${esc(top1.nx.day)} ${top1.nx.at ? "@" : "vs"} ${esc(nick(top1.nx.opp))}` : ""}` : "", top1 ? top1.url : "/nba/teams/", true)}
    ${spotCard(edgeSpotLabel, bestEdge, edgeSpotVal, edgeSpotSub, bestEdge && bestEdge.nx.url ? bestEdge.nx.url : (bestEdge ? bestEdge.url : "/nba/previews/"), false)}
    ${spotCard("Hottest Form (Last 10)", hottest, hottest ? esc(hottest.l10) : "—", hottest ? `<b>${esc(hottest.realRec)}</b> overall${hottest.streak ? ` · Streak <b>${esc(hottest.streak)}</b>` : ""}${hottest.margin != null ? ` · ${rpts(hottest.margin)} net` : ""}` : "", hottest ? hottest.url : "/nba/teams/", false)}
    ${spotCard("Best Leo Read Team", topAcc, topAcc ? `${Math.round(topAcc.leoAcc * 100)}%` : "—", topAcc ? `Leo <b>${topAcc.leoRight}-${topAcc.leoJudged - topAcc.leoRight}</b> picking winners in ${esc(topAcc.nick)} games` : "", topAcc ? topAcc.url : "/nba/teams/", false)}
  </section>`;

  const tableRows = rowsData.map(x => {
    const nx = x.nx;
    const streakCls = x.streak.startsWith("W") ? "pos" : x.streak.startsWith("L") ? "neg" : "";
    const subBits = [];
    if (x.l10) subBits.push(`L10 ${esc(x.l10)}`);
    if (x.streak) subBits.push(`<span class="${streakCls}">${esc(x.streak)}</span>`);
    const offCls = x.off == null ? "" : x.off >= 115 ? " hi" : x.off <= 108 ? " lo" : "";
    const defCls = x.def == null ? "" : x.def <= 109 ? " hi" : x.def >= 116 ? " lo" : "";
    const accCls = x.leoAcc == null ? "" : x.leoAcc >= 0.72 ? " hi" : x.leoAcc < 0.5 ? " lo" : "";
    const accTxt = x.leoJudged ? `${x.leoRight}-${x.leoJudged - x.leoRight} (${Math.round(x.leoAcc * 100)}%)` : "—";
    let nextHtml;
    if (nx) {
      const spTxt = nx.dkSp != null ? `Line ${sgn(nx.dkSp)}` : "";
      const inner = `<span class="next-top"><span>${esc(nx.day)} ${nx.at ? "@" : "vs"} ${esc(nick(nx.opp))}</span><span>Leo ${pct(nx.chance)}</span></span>` +
        `<span class="next-bot">${nx.badge ? `<span class="edge-badge ${nx.badge.cls}">${esc(nx.badge.text)}</span>` : (nx.mktP != null ? `<span>Mkt ${pct(nx.mktP)}</span>` : "")}${spTxt ? `<span>${esc(spTxt)}</span>` : ""}</span>`;
      nextHtml = nx.url ? `<a class="next-link" href="${esc(nx.url)}">${inner}</a>` : `<div class="next-link">${inner}</div>`;
    } else {
      nextHtml = `<span class="edge-badge bye">Off next 3 days</span>`;
    }
    return `<tr data-conf="${esc(x.conf)}" data-next="${nx && nx.tonight ? "1" : "0"}" data-edge="${x.hasEdge ? "1" : "0"}" data-search="${esc(`${x.full} ${x.abbr} ${x.div}`)}" data-rank="${x.rank}" data-name="${esc(x.full)}" data-winpct="${x.winPct.toFixed(4)}" data-power="${x.rating.toFixed(2)}" data-off="${x.off != null ? x.off.toFixed(2) : 0}" data-acc="${x.leoAcc != null ? x.leoAcc.toFixed(4) : -1}" data-edgeval="${x.edgeVal.toFixed(4)}">
      <td class="rk-cell">${x.rank}</td>
      <td><div class="tm-cell"><img class="tm-logo" src="${nbaLogo(x.abbr)}" alt="" width="28" height="28" loading="lazy"><div><a class="tm-name" href="${x.url}">${esc(x.full)}</a><span class="tm-div">${esc(x.div)}</span></div></div></td>
      <td class="num"><span class="rec-main">${esc(x.realRec)}</span><span class="rec-sub">${subBits.join(" &middot; ")}</span></td>
      <td class="num"><div class="pwr-box"><div class="pwr-bar"><div class="pwr-fill" style="width:${barPct(x.rating)}%"></div></div><span class="pwr-num">${rpts(x.rating)}</span></div></td>
      <td class="num hide-md"><div class="splits"><span class="sp-chip${offCls}"><small>OFF</small>${x.off != null ? x.off.toFixed(1) : "—"}</span><span class="sp-chip${defCls}"><small>DEF</small>${x.def != null ? x.def.toFixed(1) : "—"}</span><span class="sp-chip"><small>PACE</small>${x.pace != null ? x.pace.toFixed(0) : "—"}</span></div></td>
      <td class="num hide-sm"><span class="acc-pill${accCls}">${esc(accTxt)}</span></td>
      <td class="next-cell">${nextHtml}</td>
    </tr>`;
  }).join("");

  const byAbbr = Object.fromEntries(rowsData.map(x => [x.abbr, x]));
  const divCards = DIVISIONS.map(([div, teams]) => {
    const items = teams.map(t => byAbbr[t]).filter(Boolean).sort((a, b) => a.rank - b.rank).map(x => {
      const nx = x.nx;
      const nxTxt = nx ? `${nx.day} ${nx.at ? "@" : "vs"} ${nick(nx.opp)} · Leo ${pct(nx.chance)}` : "No game next 3 days";
      return `<li class="div-item" data-conf="${esc(x.conf)}" data-next="${nx && nx.tonight ? "1" : "0"}" data-edge="${x.hasEdge ? "1" : "0"}" data-search="${esc(`${x.full} ${x.abbr} ${x.div}`)}">
        <img src="${nbaLogo(x.abbr)}" alt="" width="26" height="26" loading="lazy">
        <div class="di-mid">
          <div class="di-top"><a class="di-name" href="${x.url}">${esc(x.full)}</a><span class="di-rec">${esc(x.realRec)}</span></div>
          <div class="di-sub">${nx && nx.url ? `<a href="${esc(nx.url)}">${esc(nxTxt)}</a>` : esc(nxTxt)}${nx && nx.badge ? ` <span class="edge-badge ${nx.badge.cls}">${esc(nx.badge.text)}</span>` : ""}</div>
        </div>
        <div class="di-rk"><b>${rpts(x.rating)}</b><small>#${x.rank}</small></div>
      </li>`;
    }).join("");
    return `<section class="div-card"><h2>${esc(div.replace("Eastern Conference: ", "East · ").replace("Western Conference: ", "West · "))}<span>Rating</span></h2><ul class="div-list">${items}</ul></section>`;
  }).join("");

  const asOf = (Object.values(R)[0] || {}).asOf || "today";
  const body = `<style>${HUB_UI.HUB_CSS}${CTA.CSS}</style>
<div class="hub-shell">
  ${HUB_UI.sportTabs("nba")}
  <header class="hub-hero">
    <p class="eyebrow">NBA Team Edge Explorer &middot; 2026&ndash;27 Season</p>
    <h1>NBA Teams, Power Ratings &amp; Tonight&rsquo;s Edges</h1>
    <p class="subtitle">Compare every team&rsquo;s real record, Last 10 form, offensive/defensive efficiency, and pace against Leo&rsquo;s power rating. Click any team for shooting profiles, with/without injury splits, and full game logs.</p>
  </header>
  ${spotlights}
  <section class="hub-controls" aria-label="Filter and sort NBA teams">
    <div class="hub-pills">
      <button type="button" class="hub-pill active" data-filter="all">All 30</button>
      <button type="button" class="hub-pill" data-filter="East">East</button>
      <button type="button" class="hub-pill" data-filter="West">West</button>
      <button type="button" class="hub-pill" data-filter="next">Playing Tonight</button>
      <button type="button" class="hub-pill" data-filter="edges">Model Edges</button>
    </div>
    <div class="hub-right">
      <input id="hub-search" class="hub-search" type="search" placeholder="Search team or division…" aria-label="Search NBA teams">
      <div class="view-seg" role="group" aria-label="Switch layout">
        <button type="button" class="active" data-view="table">Power Table</button>
        <button type="button" data-view="divisions">Divisions</button>
      </div>
    </div>
  </section>
  <div class="hub-count"><span id="hub-showing">Showing 30 of 30 teams</span><span>Click any column header to sort &middot; Click any team for with/without splits &amp; game log</span></div>
  <div id="view-table" class="power-wrap"><div class="power-scroll">
    <table class="power-tbl" id="power-table">
      <thead><tr>
        <th class="sortable sorted asc" data-sort="rank" data-dir="asc">Rk</th>
        <th class="sortable" data-sort="name" data-dir="asc">Team</th>
        <th class="num sortable" data-sort="winpct" data-dir="desc">Record &amp; Form</th>
        <th class="num sortable" data-sort="power" data-dir="desc">Leo Rating</th>
        <th class="num sortable hide-md" data-sort="off" data-dir="desc">Off / Def / Pace</th>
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
      <li><b>Leo Rating:</b> Points better or worse than an average NBA team on a neutral floor. Compare it against W-L record and Last 10 form to spot teams trending ahead of market perception.</li>
      <li><b>Off / Def / Pace:</b> Points scored and allowed per 100 possessions plus game pace. High-pace matchups drive player prop ceilings; low-def-rating teams signal elite stoppers.</li>
      <li><b>Leo Read:</b> How often Leo&rsquo;s pre-tip favorite won in that team&rsquo;s games (kept separate from the team&rsquo;s actual W-L standings).</li>
      <li><b>Deep Team Pages:</b> Click any team to inspect shooting efficiency ranks, star <b>With vs. Without</b> margin swings, and duo records.</li>
    </ul>
  </details>
  <p class="dim small" style="margin-top:14px">Leo ratings updated ${esc(asOf)}. Explore <a href="/nba/previews/">tonight&rsquo;s picks</a> &middot; <a href="/nba/tools/player-props/">Player Props Workbench</a> &middot; <a href="/nba/results/">Leo&rsquo;s graded NBA results</a>.</p>
  ${CTA.html()}
</div>
${HUB_UI.HUB_JS}`;

  const jsonld = { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": `${ORIGIN}${url}#page`, name: title.replace(/ \| Leo$/, ""), description: desc, url: ORIGIN + url },
    { "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Leo", item: `${ORIGIN}/` },
      { "@type": "ListItem", position: 2, name: "NBA teams", item: ORIGIN + url } ] } ] };
  return shell({ title, desc, url, jsonld, body });
}

function main() {
  const now = Date.now(), today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(now));
  const all = loadGames(now), sched = loadSchedule(today);
  const teamMeta = {}; let n = 0;
  const AN = TA.build();
  for (const [division, teams] of DIVISIONS) for (const abbr of teams) {
    const games = teamGames(all, abbr);
    const s = summary(games, abbr);
    const { html } = teamPage(abbr, division, games, sched, AN);
    const dir = path.join(ROOT, "nba", "teams", teamSlug(abbr));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), html);
    teamMeta[abbr] = { w: s.w, l: s.l, right: s.right, judged: s.judged.length }; n++;
  }
  fs.writeFileSync(path.join(ROOT, "nba", "teams", "index.html"), hubPage(teamMeta, sched));
  console.log(`NBA team pages: ${n} teams + hub written to nba/teams/ (${all.length} games read)`);
}
if (require.main === module) main();
module.exports = { teamSlug, teamUrl };
