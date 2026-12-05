#!/usr/bin/env node
/*
  Leo MLB results page for a finished season (business/RESULTS_DESIGN.md,
  HO-0033; built in the Leo Manager chat on Lynold's instruction, 2026-11-09).

  Writes /results/index.html from the season review, day by day: the record,
  the upsets, what Leo got right, and what Leo missed and why.

  The record shown is the FROZEN record only (DEC-20261031-13): a pick counts
  only if it was first published before the scheduled first pitch. Picks added
  after the start are listed as a number, never counted.

  Inputs (read only):
    data/review/mlb-<season>/freeze_audit.csv   every official pick and when it was published
    data/review/mlb-<season>/game_review.csv    every game Leo analyzed, with Leo's last read before first pitch

  Miss reasons come straight from the season review's lesson tags:
    starter_changed   the starter Leo's read used did not start
    starter           Leo's side's starter gave up the game
    bullpen           Leo's side's bullpen gave up more earned runs
    variance          Leo and the market had the same side, and it lost
    model_error       Leo disagreed with the market, and lost

  Display only: changes no number, pick or grade.
  Usage: node scripts/build-mlb-results-page.js [--season 2026]
*/
"use strict";
const fs = require("fs");
const path = require("path");
const { GA_HEAD } = require("./lib/ga");

const ROOT = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const SEASON = args.includes("--season") ? args[args.indexOf("--season") + 1] : "2026";
const DIR = path.join(ROOT, "data", "review", `mlb-${SEASON}`);
const ORIGIN = "https://ndhorizon.com";
const NEXT_OPENING_DAY = "March 25, 2027";

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const TWO_WORD = ["Red Sox", "White Sox", "Blue Jays"];
const nick = n => TWO_WORD.find(t => String(n).endsWith(t)) || String(n).split(" ").pop();
// One decimal near a coin flip, so "50%" never sits beside a favorite.
const pct = p => (Math.round(p * 100) === 50 && p !== 0.5) ? `${(p * 100).toFixed(1)}%` : `${Math.round(p * 100)}%`;
const num = v => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const u = v => (v > 0 ? "+" : "") + v.toFixed(2);
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const longDate = d => { const x = new Date(d + "T12:00:00Z"); return `${DAYS[x.getUTCDay()]}, ${MONTHS[x.getUTCMonth()]} ${x.getUTCDate()}`; };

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
  const head = rows.shift() || [];
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
const pickUnits = p => { const price = num(p.price); if (p.result === "W") return price == null ? 0 : (price < 0 ? 100 / -price : price / 100); return p.result === "L" ? -1 : 0; };
const rec = (w, l) => `${w}-${l}`;
function tally(picks) {
  const w = picks.filter(p => p.result === "W").length, l = picks.filter(p => p.result === "L").length;
  return { w, l, units: picks.reduce((s, p) => s + pickUnits(p), 0) };
}

const REASON = { starter_changed: "Starter changed", starter: "Starter", bullpen: "Bullpen", variance: "Variance", model_error: "Leo’s error" };
const REASON_HELP = {
  starter_changed: "the starter Leo’s read used did not start",
  starter: "the starter on Leo’s side gave up the game",
  bullpen: "the bullpen on Leo’s side gave up more earned runs",
  variance: "Leo and the market had the same side, and it lost",
  model_error: "Leo disagreed with the market, and lost",
};
const reasonTag = r => `<span class="reason r-${r}">${REASON[r]}</span>`;

/* One reason per game Leo's side lost. */
function reasonFor(g) {
  const side = nick(g.leo_side_team);
  if (g.starter_changed === "1") return { reason: "starter_changed", evidence: `Leo’s read used ${g.leo_side_pitcher || "a starter"} for the ${side}, and the starter changed before first pitch.` };
  if (g.lesson_tag === "lost_starter_failed") return { reason: "starter", evidence: `${g.leo_side_pitcher || "The starter"} did not hold up for the ${side}${g.pitcher_gap ? `, though Leo rated the pitching matchup ${g.pitcher_gap} points in their favor` : ""}.` };
  if (g.lesson_tag === "lost_bullpen") return { reason: "bullpen", evidence: `The ${side} bullpen gave up ${g.leo_side_bullpen_er || "more"} earned runs${g.opp_bullpen_er !== "" ? ` to the other bullpen’s ${g.opp_bullpen_er}` : ""}.` };
  const mp = num(g.market_prob);
  if (g.lesson_tag === "lost_disagreed_with_market") return { reason: "model_error", evidence: `Leo gave the ${side} ${pct(num(g.leo_prob))}${mp != null ? ` and the market gave them ${pct(mp)}` : ""}. The market had the right side.` };
  return { reason: "variance", evidence: `Leo gave the ${side} ${pct(num(g.leo_prob))}${mp != null ? ` and the market gave them ${pct(mp)}` : ""}. The favorite lost.` };
}

function load() {
  const games = parseCsv(fs.readFileSync(path.join(DIR, "game_review.csv"), "utf8")).filter(g => g.leo_side_won !== "").map(g => {
    const [away, home] = g.matchup.split(" @ ");
    const leoTeam = g.leo_side_team, opp = leoTeam === home ? away : home;
    const won = g.leo_side_won === "1";
    const mp = num(g.market_prob);
    const fav = mp == null ? null : mp > 0.5 ? leoTeam : mp < 0.5 ? opp : null;
    const winner = won ? leoTeam : opp;
    return { ...g, away, home, leoTeam, opp, won, winner, loser: won ? opp : leoTeam, mp, fav,
      favProb: fav == null ? null : (fav === leoTeam ? mp : 1 - mp),
      upset: fav != null && fav !== winner,
      miss: won ? null : reasonFor(g) };
  });
  const picks = parseCsv(fs.readFileSync(path.join(DIR, "freeze_audit.csv"), "utf8"));
  return { games, picks };
}

function pickText(p, gameByPk) {
  const g = gameByPk.get(p.game_pk);
  const where = g ? ` (${nick(g.away)} at ${nick(g.home)})` : "";
  const price = num(p.price) == null ? "" : ` at ${num(p.price) > 0 ? "+" : ""}${num(p.price)}`;
  if (p.market === "moneyline") return `${nick(p.pick)} to win${price}${where}`;
  return `${p.pitcher} ${String(p.pick).toLowerCase()} ${p.line} strikeouts${price}${where}`;
}

const uStr = v => (v > 0 ? "+" : v < 0 ? "-" : "") + Math.abs(v).toFixed(2) + "u";
const uCls = v => v > 0.004 ? "pos" : v < -0.004 ? "neg" : "flat";

function pickCard(p, gameByPk) {
  const g = gameByPk.get(p.game_pk);
  const isMl = p.market === "moneyline";
  const price = num(p.price) == null ? "" : ` ${num(p.price) > 0 ? "+" : ""}${num(p.price)}`;
  const sideTxt = isMl ? `${nick(p.pick)} ML${price}` : `${p.pitcher} ${String(p.pick).toLowerCase()} ${p.line} K${price}`;
  const matchup = g ? `${nick(g.away)} at ${nick(g.home)}` : "";
  const won = p.result === "W";
  const pu = pickUnits(p);
  return `<article class="gm-card has-call ${won ? "call-win" : "call-loss"}" data-has-call="1">
    <div class="gm-top">
      <div class="gm-teams">
        <div class="gm-team w"><span>${esc(matchup || sideTxt)}</span></div>
        ${g ? `<div class="gm-team"><span class="small">Winner: <b>${esc(nick(g.winner))}</b> &middot; Leo ${pct(num(g.leo_prob))} ${esc(nick(g.leoTeam))}</span></div>` : ""}
      </div>
      <div class="gm-calls">
        <div class="call-pill ${won ? "ok" : "no"}">
          <span class="cp-left"><span class="cp-mk">${won ? "&#10004;" : "&#10008;"}</span><span class="cp-txt"><small>${isMl ? "Moneyline" : "Strikeouts"}</small><strong>${esc(sideTxt)}</strong></span></span>
          <span class="cp-u">${uStr(pu)}</span>
        </div>
      </div>
    </div>
    ${!won && g && g.miss ? `<div class="gm-notes"><p>${reasonTag(g.miss.reason)}${esc(g.miss.evidence)}</p></div>` : ""}
  </article>`;
}

function dayBlock(date, games, picks, gameByPk, running, open) {
  const t = tally(picks), sideW = games.filter(g => g.won).length, sideL = games.length - sideW;
  const upsets = games.filter(g => g.upset);
  const seen = upsets.filter(g => g.won).length;
  const picksHtml = picks.length
    ? picks.map(p => pickCard(p, gameByPk)).join("")
    : `<div class="call-pill none"><span>No official picks frozen before first pitch on this day</span></div>`;

  const gameRows = games.map(g => `<tr>
    <td><b>${esc(nick(g.away))}</b> @ <b>${esc(nick(g.home))}</b>${g.upset ? ` <span class="gr-tag upset">Upset${g.won ? " · Seen" : ""}</span>` : ""}</td>
    <td>${esc(nick(g.leoTeam))} (${pct(num(g.leo_prob))})</td>
    <td>${esc(nick(g.winner))}</td>
    <td class="n">${g.won ? '<span class="ok">Right</span>' : '<span class="no">Wrong</span>'}</td>
    <td>${g.miss ? `${reasonTag(g.miss.reason)}<span class="dim">${esc(g.miss.evidence)}</span>` : '<span class="dim">—</span>'}</td>
  </tr>`).join("");

  const headPicks = picks.length ? `Picks ${rec(t.w, t.l)} (${uStr(t.units)})` : "No official picks";
  return `<details class="day" data-has-picks="${picks.length ? "1" : "0"}" data-month="${esc(date.slice(0, 7))}"${open ? " open" : ""}>
    <summary><span class="day-date">${esc(longDate(date))}</span><span class="day-sum">${headPicks} &middot; Leo winners ${sideW}/${games.length}${upsets.length ? ` &middot; ${seen}/${upsets.length} upsets seen` : ""}</span></summary>
    <div class="day-body">
      ${picksHtml}
      <details class="gm-props"><summary>Full slate breakdown (${games.length} ${games.length === 1 ? "game" : "games"})</summary>
        <div class="sep-tbl-wrap"><table class="mini-tbl"><thead><tr><th>Matchup</th><th>Leo Favored</th><th>Winner</th><th class="n">Read</th><th>Miss Reason</th></tr></thead><tbody>${gameRows}</tbody></table></div>
      </details>
      <p class="day-line">Running frozen season picks after this day: <b>${rec(running.w, running.l)}, ${uStr(running.units)}</b></p>
    </div>
  </details>`;
}

function build() {
  const { games, picks } = load();
  const frozen = picks.filter(p => p.status === "frozen" && (p.result === "W" || p.result === "L"));
  const late = picks.filter(p => p.status === "added_after_start" && (p.result === "W" || p.result === "L"));
  const gameByPk = new Map(games.map(g => [g.game_pk, g]));
  const ML = tally(frozen.filter(p => p.market === "moneyline")), KS = tally(frozen.filter(p => p.market !== "moneyline"));
  const sideW = games.filter(g => g.won).length, sideL = games.length - sideW;
  const ups = games.filter(g => g.upset), seen = ups.filter(g => g.won).length;

  const keys = ["model_error", "variance", "starter", "bullpen", "starter_changed"];
  const months = [...new Set(games.map(g => g.date.slice(0, 7)))].sort();
  const count = (list, k) => list.filter(g => g.miss && g.miss.reason === k).length;
  const learnRows = keys.map(k => count(games, k) ? `<tr><td>${reasonTag(k)}<span class="small dim">${REASON_HELP[k]}</span></td>${months.map(m => `<td class="n">${count(games.filter(g => g.date.startsWith(m)), k)}</td>`).join("")}<td class="n">${count(games, k)}</td></tr>` : "").join("");
  const misses = games.filter(g => g.miss).length;
  const top = keys.map(k => [k, count(games, k)]).sort((a, b) => b[1] - a[1])[0];

  const dates = [...new Set([...games.map(g => g.date), ...frozen.map(p => p.date)])].sort();
  const run = { w: 0, l: 0, units: 0 }, after = {};
  for (const d of dates) { const t = tally(frozen.filter(p => p.date === d)); run.w += t.w; run.l += t.l; run.units += t.units; after[d] = { ...run }; }

  let body = "", curMonth = "";
  const latest = dates[dates.length - 1];
  for (const d of dates.slice().reverse()) {
    const m = d.slice(0, 7);
    if (m !== curMonth) {
      if (curMonth) body += `</div>`;
      curMonth = m;
      const mg = games.filter(g => g.date.startsWith(m)), mt = tally(frozen.filter(p => p.date.startsWith(m)));
      const mw = mg.filter(g => g.won).length;
      const mCls = (mt.w + mt.l) ? uCls(mt.units) : "";
      body += `<div class="wk-wrap" data-month="${esc(m)}" id="m-${esc(m)}"><div class="wk-head"><h2>${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}</h2><div class="wk-badges"><span class="wk-badge ${mCls}">Picks ${rec(mt.w, mt.l)} (${uStr(mt.units)})</span><span class="wk-badge">Winners ${mw}/${mg.length}</span></div></div>`;
    }
    body += dayBlock(d, games.filter(g => g.date === d), frozen.filter(p => p.date === d), gameByPk, after[d], d === latest);
  }
  if (curMonth) body += `</div>`;

  const kpi = (lab, big, badge, sub, tone) => `<article class="kpi-card${tone ? " " + tone : ""}"><span class="kpi-lab">${lab}</span><div class="kpi-top"><span class="kpi-big">${big}</span>${badge}</div><span class="kpi-sub">${sub}</span></article>`;
  const mlPct = (ML.w + ML.l) ? Math.round((ML.w / (ML.w + ML.l)) * 100) : 0;
  const ksPct = (KS.w + KS.l) ? Math.round((KS.w / (KS.w + KS.l)) * 100) : 0;
  const sidePct = games.length ? Math.round((sideW / games.length) * 100) : 0;

  const monthPills = months.slice().reverse().map(m => `<button type="button" class="res-pill" data-mlb-month="${esc(m)}">${MONTHS[Number(m.slice(5)) - 1].slice(0, 3)}</button>`).join("");

  const jfFile = path.join(ROOT, "data", "mlb", "juice-fade", "record.json");
  let jfRec = null;
  try { jfRec = JSON.parse(fs.readFileSync(jfFile, "utf8")); } catch (e) {}
  const jfGraded = jfRec ? Number(jfRec.graded || 0) : 0;
  const jfWon = jfRec ? Number(jfRec.won || 0) : 0;
  const jfLost = jfRec ? Number(jfRec.lost || 0) : 0;
  const jfPush = jfRec ? Number(jfRec.push || 0) : 0;
  const jfUnits = jfRec ? Number(jfRec.units || 0) : 0;
  const jfRecTxt = jfGraded ? `${jfWon}-${jfLost}${jfPush ? "-" + jfPush : ""}` : "0-0";
  const jfSampleTxt = jfGraded ? (jfGraded < 50 ? `${jfGraded} of 50 graded` : `${jfGraded} graded`) : `0 of 50 graded &middot; starts Opening Day ${Number(SEASON) + 1}`;
  const jfRows = (jfRec && Array.isArray(jfRec.days)) ? jfRec.days.slice().reverse().flatMap(d => (d.calls || []).map(c => ({ date: d.date, ...c }))) : [];
  const jfLogHtml = jfRows.length
    ? `<details class="sep-log"><summary>MLB Juice Fade log (${jfRows.length})</summary><div class="sep-tbl-wrap"><table class="mini-tbl"><thead><tr><th>Date</th><th>Player &amp; Fade</th><th class="n">Odds</th><th class="n">Leo</th><th class="n">Act</th><th class="n">Res</th><th class="n">Units</th></tr></thead><tbody>${jfRows.map(c => {
      const sd = c.side === "over" ? "O" : "U";
      const jSd = c.juiced_side === "over" ? "O" : "U";
      const res = c.result === "W" ? '<span class="ok">Won</span>' : c.result === "L" ? '<span class="no">Lost</span>' : c.result === "P" ? "Push" : c.result === "void" ? "Void" : "Pend.";
      const pFmt = v => v == null ? "&mdash;" : (Number(v) > 0 ? `+${Math.round(Number(v))}` : String(Math.round(Number(v))));
      return `<tr><td>${esc(c.date.slice(5))}</td><td><b>${esc(c.player)}</b> <span class="dim">${esc(c.team || "")}</span> &middot; ${sd} ${esc(c.line)} K <span class="dim">(fade ${jSd} ${pFmt(c.juiced_price)})</span></td><td class="n">${pFmt(c.price)}</td><td class="n">${esc(c.projection)}</td><td class="n">${c.actual != null ? esc(c.actual) : "&mdash;"}</td><td class="n">${res}</td><td class="n">${c.units != null ? uStr(Number(c.units)) : "&mdash;"}</td></tr>`;
    }).join("")}</tbody></table></div></details>`
    : "";
  const jfCardHtml = `<section class="sep-strip" aria-label="Separate tracked MLB markets">
    <article class="sep-card" id="juice-fade" aria-label="MLB Prop Juice Fades (Separate)">
      <div class="sep-head"><span class="sep-lab">Prop Juice Fades (Separate) &middot; ${Number(SEASON) + 1}</span><a class="sep-link" href="/tools/strikeout-projections/#juice-fade-box">Strikeout Board &rarr;</a></div>
      <div class="sep-stat"><span class="sep-rec">${jfRecTxt}</span><span class="kpi-unit ${uCls(jfUnits)}">${uStr(jfUnits)}</span><span class="sep-sample">${jfSampleTxt}</span></div>
      <p class="sep-desc">Same cross-sport rule as NFL &amp; NBA: opposite plus-money side (+100 to +250) when the other side is heavily juiced (-135+) and Leo favors our side (50%+ &amp; +3% edge, up to 3/day). Tracked separately from Official MLB Picks starting ${NEXT_OPENING_DAY}.</p>
      ${jfLogHtml}
    </article>
  </section>`;

  const title = `MLB Results ${SEASON}: Leo's Record, Day by Day | Leo`;
  const desc = `Leo's ${SEASON} MLB record, day by day: official picks frozen before first pitch, upsets spotted, and the data-backed reason behind every miss.`;
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
${GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${ORIGIN}/results/">
<meta property="og:type" content="website"><meta property="og:site_name" content="Leo"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${ORIGIN}/results/"><meta property="og:image" content="${ORIGIN}/img/leo-card.png"><meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/results.css?v=20261204">
</head>
<body>
<nav id="nav"></nav>
<main class="res-shell">
  <nav class="sport-tabs" aria-label="Switch sport">
    <a href="/nfl/results/">NFL Results</a>
    <a href="/nba/results/">NBA Results</a>
    <a href="/results/" class="active" aria-current="page">MLB Results</a>
  </nav>
  <header class="res-hero">
    <p class="eyebrow">Public Track Record &middot; ${SEASON} Season Archive</p>
    <h1>Leo&rsquo;s MLB Results, ${SEASON}</h1>
    <p class="subtitle">Every official pick frozen before scheduled first pitch, graded day by day against final outcomes. Losses and post-mortem miss tags stay on the record.</p>
    <div class="res-meta-row">
      <span class="res-updated">${Number(SEASON) + 1} season opens ${NEXT_OPENING_DAY}</span>
      <a class="res-cta-link" href="/mlb/teams/">Team Research Hub</a>
      <a class="res-cta-link" href="/mlb/matchups/">MLB Game Archive</a>
    </div>
  </header>

  <section class="kpi-grid" aria-label="MLB ${SEASON} final scorecard">
    ${kpi("Moneyline Picks (Frozen)", rec(ML.w, ML.l), `<span class="kpi-unit ${uCls(ML.units)}">${uStr(ML.units)}</span>`, `${mlPct}% hit rate &middot; 1 unit each`, "navy")}
    ${kpi("Strikeout Picks (Retired)", rec(KS.w, KS.l), `<span class="kpi-unit ${uCls(KS.units)}">${uStr(KS.units)}</span>`, `${ksPct}% hit rate &middot; retired for ${Number(SEASON) + 1}`, KS.units >= 0 ? "good" : "bad")}
    ${kpi("Straight-Up Winners", rec(sideW, sideL), `<span class="kpi-unit ${sidePct >= 55 ? "pos" : "flat"}">${sidePct}%</span>`, `Across <b>${games.length.toLocaleString("en-US")}</b> games analyzed`, "accent")}
    ${kpi("Upsets Spotted", `${seen} of ${ups.length}`, `<span class="kpi-unit flat">${ups.length ? Math.round((seen / ups.length) * 100) : 0}%</span>`, `Market favorite lost; Leo had the winner`, "")}
  </section>

  <div class="rule-strip"><b>Frozen-only audit rule:</b> Only picks published before scheduled first pitch count. ${late.length} late picks added after start (${rec(late.filter(p => p.result === "W").length, late.filter(p => p.result === "L").length)}) are excluded so this scorecard stays strictly pre-game.</div>

  ${jfCardHtml}

  <section class="res-bar" aria-label="Filter MLB results">
    <div class="res-pills">
      <button type="button" class="res-pill active" data-mlb-mode="picks">Official Pick Days</button>
      <button type="button" class="res-pill" data-mlb-mode="all">All Graded Days</button>
    </div>
    <div class="res-pills">
      <button type="button" class="res-pill active" data-mlb-month="all">All Months</button>
      ${monthPills}
    </div>
  </section>

  <section id="mlb-days">${body}</section>
  <div id="mlb-empty" class="score-empty hidden">No days match this filter.</div>

  <h2 class="drawers-head">Model Audit &amp; Season Lessons</h2>
  <details class="an-drawer">
    <summary>What Leo Learned in ${SEASON} (Miss Breakdown by Month)</summary>
    <div class="an-drawer-body">
      <p class="small dim" style="margin:0 0 8px">Every game Leo&rsquo;s side lost gets one reason from the season review. Across ${misses} losses the most common is <b>${REASON[top[0]]}</b> (${top[1]}). Only losses tagged Leo&rsquo;s error drive model changes.</p>
      <div class="tbl-wrap"><table><thead><tr><th>Why Leo&rsquo;s side lost</th>${months.map(m => `<th class="n">${MONTHS[Number(m.slice(5)) - 1].slice(0, 3)}</th>`).join("")}<th class="n">Season</th></tr></thead><tbody>${learnRows}</tbody></table></div>
    </div>
  </details>

  <div class="notice warn" style="margin-top:22px">For entertainment and informational purposes. Leo&rsquo;s picks are analysis, not betting advice, and no model can promise outcomes. 21+. If gambling stops being fun, call 1-800-MY-RESET.</div>
</main>
<footer id="footer"></footer><script src="/js/app.js"></script><script>
renderNav("/results/"); renderFooter();
(function(){
  const root = document.getElementById("mlb-days");
  const empty = document.getElementById("mlb-empty");
  if (!root) return;
  let mode = "picks", month = "all";
  function apply() {
    let vis = 0;
    root.querySelectorAll(".wk-wrap").forEach(mw => {
      const mOk = month === "all" || mw.dataset.month === month;
      let mVis = 0;
      mw.querySelectorAll("details.day").forEach(day => {
        const ok = mOk && (mode === "all" || day.dataset.hasPicks === "1");
        day.classList.toggle("hidden", !ok);
        if (ok) { mVis++; vis++; }
      });
      mw.classList.toggle("hidden", mVis === 0);
    });
    if (empty) empty.classList.toggle("hidden", vis > 0);
  }
  document.querySelectorAll("[data-mlb-mode]").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll("[data-mlb-mode]").forEach(x => x.classList.remove("active"));
    b.classList.add("active"); mode = b.dataset.mlbMode; apply();
  }));
  document.querySelectorAll("[data-mlb-month]").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll("[data-mlb-month]").forEach(x => x.classList.remove("active"));
    b.classList.add("active"); month = b.dataset.mlbMonth; apply();
  }));
  apply();
})();
</script>
</body>
</html>
`;
  fs.writeFileSync(path.join(ROOT, "results", "index.html"), html);
  console.log(`MLB results page: ${games.length} games, ${dates.length} days, moneyline ${rec(ML.w, ML.l)} ${u(ML.units)}u, strikeouts ${rec(KS.w, KS.l)} ${u(KS.units)}u, ${misses} losses, ${ups.length} upsets (${seen} seen), ${(html.length / 1024).toFixed(0)} KB`);
}
if (require.main === module) build();
module.exports = { build, reasonFor };
