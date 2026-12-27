#!/usr/bin/env node
/**
 * Leo Parlay (Lynold, Manager chat, Nov 19): one parlay a day from Leo's own
 * moneyline picks across sports, posted on any day with 2 or more legs, graded
 * publicly with its own record (never mixed into the moneyline and spread record).
 * He chose "Moneyline picks only", "Any day with 2+ legs", "Public, its own record",
 * "Leo Parlay". DEC-20261119-10.
 *
 *   node scripts/build-leo-parlay.js [date ...]     default: today and yesterday (ET)
 *
 * Legs: NBA Leo Picks on that date's card (leo.pick.ok, at the locked price,
 * data/nba/pick-locks) and NFL moneyline calls on that date (scripts/lib/nfl-calls.js).
 * The parlay follows the picks until the first leg starts; from then on its legs
 * are frozen (a pick made later is not added). A leg whose pick is gone at
 * grading (no graded pick, or a push) drops out and the price is worked out
 * again from the rest. 1 unit at the combined price: a hit wins (decimal - 1)
 * units, a miss loses 1.
 *
 * Writes data/parlay/<date>.json, data/parlay/record.json, the X posts in
 * data/parlay/social/<date>.json (sent by scripts/send-x-posts.js parlay) and
 * the public page /parlay/ (record and every parlay). Never fails a run.
 */
"use strict";
const EX = require("./lib/extra-posts");   // tail(): link last, fits 280
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const NOW = process.env.PARLAY_NOW ? Date.parse(process.env.PARLAY_NOW) : Date.now();   // env only for replay tests
const FROM = process.env.PARLAY_FROM || "2026-11-20";   // first Leo Parlay (env only for replay tests)
const etDate = ms => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const read = f => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf8")); } catch (e) { return null; } };
const write = (f, o) => { fs.mkdirSync(path.dirname(path.join(ROOT, f)), { recursive: true }); fs.writeFileSync(path.join(ROOT, f), JSON.stringify(o, null, 1) + "\n"); };
const dec = am => (am > 0 ? 1 + am / 100 : 1 + 100 / -am);
const amer = d => (d >= 2 ? "+" + Math.round((d - 1) * 100) : String(Math.round(-100 / (d - 1))));
const fmtPrice = p => (p > 0 ? "+" + p : String(p));
const lastWord = n => /Trail Blazers$/.test(n || "") ? "Trail Blazers" : String(n || "").split(" ").pop();

function etToUtc(date, hhmm) {
  if (!date || !/^\d{1,2}:\d{2}$/.test(String(hhmm || ""))) return "";
  const [h, m] = hhmm.split(":").map(Number);
  const guess = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), h, m);
  const et = new Date(guess).toLocaleString("en-US", { timeZone: "America/New_York", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const [md, t] = et.split(", "); const [mo, d, y] = md.split("/").map(Number); const [hh, mm] = t.split(":").map(Number);
  return new Date(guess - (Date.UTC(y, mo - 1, d, hh % 24, mm) - guess)).toISOString();
}

// Today's candidate legs, from the picks as they stand now.
function candidateLegs(date) {
  const legs = [];
  const card = read(`data/nba/picks-${date}.json`), locks = read(`data/nba/pick-locks/${date}.json`) || {};
  for (const g of (card && card.games) || []) {
    const pk = g.leo && g.leo.pick;
    if (!pk || !pk.ok) continue;
    const lock = (locks.games || {})[String(g.game_id)];
    const side = (lock && lock.side) || pk.side || (pk.team === g.home ? "home" : "away");
    const price = lock ? lock.price : pk.price;
    if (price == null) continue;
    legs.push({ sport: "nba", game_id: String(g.game_id), team: lastWord(g[side + "_name"]), code: g[side], price: +price, start_utc: g.tip_utc });
  }
  const nfl = read(`data/nfl/picks-${date}.json`);
  if (Array.isArray(nfl)) {
    const C = require("./lib/nfl-calls"), T = require("./lib/nfl-teams");
    for (const g of nfl) {
      const c = C.current(g.calls || C.calls(g), g);
      if (!c || !c.ml || !c.ml.call || c.ml.price == null) continue;
      legs.push({ sport: "nfl", game_id: String(g.game_id), team: T.nick(c.ml.call), code: c.ml.call, away: g.away, home: g.home, price: +c.ml.price, start_utc: etToUtc(g.date, g.kickoff) });
    }
  }
  return legs.sort((a, b) => String(a.start_utc).localeCompare(String(b.start_utc)));
}

// W, L, P or "" (not graded yet) for one leg.
function legResult(date, leg) {
  if (leg.sport === "nba") {
    const csv = (() => { try { return fs.readFileSync(path.join(ROOT, "data/nba/results-ledger.csv"), "utf8"); } catch (e) { return ""; } })();
    const lines = csv.split("\n"); const head = (lines[0] || "").split(",");
    const iD = head.indexOf("date"), iG = head.indexOf("game_id"), iR = head.indexOf("pick_result"), iT = head.indexOf("pick_team");
    for (const l of lines.slice(1)) {
      const c = l.split(",");
      if (c[iD] === date && c[iG] === leg.game_id) {
        if (c[iR]) return c[iT] && c[iT] !== leg.code ? "VOID" : ({ win: "W", loss: "L", push: "P" }[c[iR].toLowerCase()] || c[iR].toUpperCase().slice(0, 1));
        // graded game with no pick at the read of record: the leg is void
        return c[head.indexOf("winner")] || c[head.indexOf("home_score")] ? "VOID" : "";
      }
    }
    return "";
  }
  const rv = read("data/nfl/results-review.json");
  const g = rv && (rv.games || []).find(x => x.date === date && x.away === leg.away && x.home === leg.home);
  if (!g) return "";
  const c = (g.calls || []).find(x => x.market === "ml");
  return c ? c.result : g.score ? "VOID" : "";
}

function build(date) {
  if (date < FROM) return null;
  const file = `data/parlay/${date}.json`;
  const saved = read(file);
  const started = saved && saved.legs && saved.legs.some(l => l.start_utc && Date.parse(l.start_utc) <= NOW);
  let legs = started ? saved.legs : candidateLegs(date);
  // once any leg has started the legs never change
  if (!started && legs.some(l => l.start_utc && Date.parse(l.start_utc) <= NOW)) legs = saved ? saved.legs : [];
  if (!legs || legs.length < 2) { if (saved) write(file, { ...saved, status: saved.status === "graded" ? "graded" : "none" }); return null; }
  const priceD = legs.reduce((a, l) => a * dec(l.price), 1);
  const out = { date, legs: legs.map(l => ({ ...l })), price: amer(priceD), decimal: +priceD.toFixed(4), status: "open" };
  if (started || legs.some(l => l.start_utc && Date.parse(l.start_utc) <= NOW)) out.status = "frozen";
  // grading
  const res = out.legs.map(l => (l.result = legResult(date, l)));
  if (out.status === "frozen" && res.every(r => r)) {
    const live = out.legs.filter(l => l.result === "W" || l.result === "L");
    if (live.some(l => l.result === "L")) { out.result = "L"; out.units = -1; }
    else if (live.length >= 1) { const d = live.reduce((a, l) => a * dec(l.price), 1); out.result = "W"; out.units = +(d - 1).toFixed(2); out.graded_price = amer(d); }
    else { out.result = "P"; out.units = 0; }
    out.status = "graded";
  }
  write(file, out);
  return out;
}

function record() {
  const dir = path.join(ROOT, "data/parlay");
  const days = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
    .map(f => read(`data/parlay/${f}`)).filter(p => p && p.legs && p.legs.length >= 2 && p.status !== "none");
  const g = days.filter(p => p.status === "graded");
  const rec = { from: FROM, w: g.filter(p => p.result === "W").length, l: g.filter(p => p.result === "L").length, p: g.filter(p => p.result === "P").length,
    units: +g.reduce((a, p) => a + (p.units || 0), 0).toFixed(2), n: g.length, parlays: days.map(p => ({ date: p.date, price: p.price, status: p.status, result: p.result || "", units: p.units ?? null, legs: p.legs.map(l => ({ sport: l.sport, team: l.team, price: l.price, result: l.result || "" })) })) };
  write("data/parlay/record.json", rec);
  return rec;
}

const EMO = { nba: "🏀", nfl: "🏈", mlb: "⚾" };
// Full team name for the post text (Nov 26); nickname if the code is unknown.
let NBA_NAMES = null;
function fullName(l) {
  if (l.sport === "nfl") { try { return require("./lib/nfl-teams").full(l.code) || l.team; } catch (e) { return l.team; } }
  if (l.sport === "nba") {
    if (!NBA_NAMES) { NBA_NAMES = {};
      try { const d = path.join(ROOT, "data/nba"); for (const f of fs.readdirSync(d).filter(x => /^picks-\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort().slice(-5)) {
        const c = JSON.parse(fs.readFileSync(path.join(d, f), "utf8")); for (const g of c.games || []) { if (g.home_name) NBA_NAMES[g.home] = g.home_name; if (g.away_name) NBA_NAMES[g.away] = g.away_name; } } } catch (e) {} }
    return NBA_NAMES[l.code] || l.team;
  }
  return l.team;
}
const weekday = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
const recLine = r => `Leo Parlays ${r.w}-${r.l}${r.p ? "-" + r.p : ""}, ${r.units >= 0 ? "+" : ""}${r.units.toFixed(2)}u since Nov 20`;

function posts(date, p, rec) {
  const f = `data/parlay/social/${date}.json`;
  const doc = read(f) || { sport: "parlay", date, posts: [] };
  let link = "https://ndhorizon.com/parlay/";
  try { link = require("./lib/x-links").short("leo", date, "parlay", "https://ndhorizon.com/parlay/"); } catch (e) {}
  const bare = link.replace(/^https?:\/\//, "");
  const sports = [...new Set(p.legs.map(l => l.sport))];
  const tags = sports.map(s => s === "nba" ? "#NBAPicks" : s === "nfl" ? "#NFLPicks" : "").filter(Boolean);
  const header = `${weekday(date).toUpperCase()} LEO PARLAY 🎰 What would Leo do?`;
  const pickLines = p.legs.map(l => `${EMO[l.sport]} ${l.team} ML ${fmtPrice(l.price)}`);
  const pick = { id: "picks", kind: "picks", parlay: true, note: (p.legs.length === 2 ? `${p.price} if both hit` : `${p.price} if all ${p.legs.length} hit`), created_at: new Date(NOW).toISOString(), header, lines: pickLines, record: p.price, facts: [], hashtags: tags,
    text: EX.tail([`${weekday(date).toUpperCase()} LEO PARLAY 🎰`, "", (p.legs.length === 2 ? `${p.price} if both hit.` : `${p.price} if all ${p.legs.length} hit.`), "", ...p.legs.map(l => `${EMO[l.sport]} ${fullName(l)} ML ${fmtPrice(l.price)}`), "", EX.WITH_LEO], link, tags), link };   // Nov 26: hook line, full names, no hashtags or link   // hype voice, link last, fits 280 (Nov 21)
  const i = doc.posts.findIndex(x => x.id === "picks");
  if (p.status === "open") { if (i >= 0) doc.posts[i] = pick; else doc.posts.unshift(pick); }
  else if (i < 0) doc.posts.unshift(pick);
  if (p.status === "graded" && !doc.posts.some(x => x.id === "day")) {
    const mark = r => (r === "W" ? " ✅" : r === "L" ? " ❌" : " ➖");
    const ord = r => (r === "W" ? 0 : r === "L" ? 2 : 1);   // winners on top, losers at the bottom
    const lines = p.legs.slice().sort((a, b) => ord(a.result) - ord(b.result)).map(l => `${EMO[l.sport]} ${l.team} ML ${fmtPrice(l.price)}${mark(l.result)}`);
    const head = p.result === "W" ? `THE LEO PARLAY HIT ${p.graded_price || p.price} 🎰` : p.result === "L" ? `NOT TONIGHT. 🎰` : `LEO PARLAY 🎰`;   // hype voice (Nov 21)
    const recTxt = recLine(rec);
    doc.posts.push({ id: "day", kind: "results", parlay: true, created_at: new Date(NOW).toISOString(), header: head, lines, record: recTxt, facts: [], hashtags: tags,
      text: EX.tail([head, "", ...lines, "", recTxt], link, tags), link });
  }
  write(f, doc);
}

function page(rec) {
  const { GA_HEAD } = require("./lib/ga");
  const SU = require("./lib/nba-signup-box");
  const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const day = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const decOf = p => { const a = parseFloat(String(p || "").replace("+", "")); return Number.isFinite(a) ? (a > 0 ? 1 + a / 100 : 1 + 100 / Math.abs(a)) : null; };
  const legBadge = r => r === "W" ? '<span class="pl-badge w">Won</span>' : r === "L" ? '<span class="pl-badge l">Lost</span>' : (r === "P" || r === "VOID") ? '<span class="pl-badge p">Void</span>' : '<span class="pl-badge open">Live</span>';
  const parlayStatus = p => {
    if (p.status === "graded") {
      if (p.result === "W") return `<span class="pl-badge w">Hit · +${p.units.toFixed(2)}u</span>`;
      if (p.result === "L") return `<span class="pl-badge l">Missed · -1.00u</span>`;
      return `<span class="pl-badge p">Void</span>`;
    }
    return p.status === "open" ? `<span class="pl-badge open">Open until first start</span>` : `<span class="pl-badge open">In progress</span>`;
  };
  const renderCard = (p, featured) => {
    const d = decOf(p.price);
    const pay50 = d ? `\$50 pays \$${(50 * d).toFixed(2)} (+\$${(50 * (d - 1)).toFixed(2)} profit)` : "";
    const legsHtml = p.legs.map(l => `<li class="pl-leg"><span class="pl-sport">${esc(l.sport.toUpperCase())}</span><span class="pl-team"><strong>${esc(l.team)}</strong> <span class="pl-ml">ML ${esc(fmtPrice(l.price))}</span></span>${legBadge(l.result)}</li>`).join("");
    return `<article class="${featured ? "pl-hero-card" : "pl-card"}">
      <div class="pl-card-top">
        <div>
          <div class="pl-date">${esc(day(p.date))}</div>
          <div class="pl-price-row"><span class="pl-odds">${esc(p.price)}</span><span class="pl-legs-n">${p.legs.length}-leg parlay${pay50 ? " · " + esc(pay50) : ""}</span></div>
        </div>
        <div>${parlayStatus(p)}</div>
      </div>
      <ul class="pl-legs">${legsHtml}</ul>
    </article>`;
  };
  const ordered = rec.parlays.slice().reverse();
  const latest = ordered[0] ? renderCard(ordered[0], true) : '<div class="pl-card"><p class="dim" style="margin:0">The first Leo Parlay goes up on the first day with two or more Leo moneyline picks.</p></div>';
  const older = ordered.slice(1).map(p => renderCard(p, false)).join("\n");
  const uStr = `${rec.units >= 0 ? "+" : ""}${rec.units.toFixed(2)}u`;
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
${GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Leo Parlay: Every Daily Parlay Graded | Leo</title>
<meta name="description" content="Leo's daily parlay, built only from Leo's own NFL and NBA moneyline picks, with every result graded and the running record since November 20, 2026.">
<link rel="canonical" href="https://ndhorizon.com/parlay/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Leo">
<meta property="og:title" content="Leo Parlay: Every Daily Parlay Graded | Leo">
<meta property="og:description" content="Leo's daily parlay built from Leo's own NFL and NBA moneyline picks, graded transparently since November 20, 2026.">
<meta property="og:url" content="https://ndhorizon.com/parlay/">
<meta property="og:image" content="https://ndhorizon.com/img/leo-card.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="Leo Parlay: Every Daily Parlay Graded | Leo">
<meta name="twitter:image" content="https://ndhorizon.com/img/leo-card.png">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/scoreboard.css">
<style>
.pl-shell{max-width:960px;margin:0 auto;padding:0 16px 48px}
.pl-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:0 0 18px}
@media (max-width:560px){.pl-kpis{grid-template-columns:1fr}}
.pl-kpi{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:14px 16px;box-shadow:var(--shadow-sm)}
.pl-kpi .lbl{font-size:.7rem;text-transform:uppercase;letter-spacing:.08em;color:var(--text-dim);font-weight:800}
.pl-kpi .val{font-size:1.55rem;font-weight:800;margin-top:3px;font-variant-numeric:tabular-nums}
.pl-kpi .sub{font-size:.78rem;color:var(--text-dim);margin-top:2px}
.pl-hero-card{background:#1A2535;color:#F5F0E8;border-radius:18px;padding:20px 20px 16px;margin:0 0 18px;border-top:4px solid #C9A84C;box-shadow:var(--shadow-sm)}
.pl-hero-card .pl-date{font-size:.76rem;text-transform:uppercase;letter-spacing:.1em;color:#C9A84C;font-weight:800}
.pl-hero-card .pl-odds{font-family:Georgia,serif;font-size:1.85rem;font-weight:700;color:#F5F0E8}
.pl-hero-card .pl-legs-n{font-size:.84rem;color:rgba(245,240,232,.75)}
.pl-hero-card .pl-leg{border-bottom:1px solid rgba(245,240,232,.11)}
.pl-hero-card .pl-sport{background:rgba(201,168,76,.18);color:#E8CF86}
.pl-hero-card .pl-ml{color:rgba(245,240,232,.75)}
.pl-card{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;padding:16px 18px 12px;margin:0 0 14px;box-shadow:var(--shadow-sm)}
.pl-card-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:10px}
.pl-date{font-size:.76rem;text-transform:uppercase;letter-spacing:.08em;color:var(--text-dim);font-weight:800}
.pl-price-row{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-top:2px}
.pl-odds{font-family:Georgia,serif;font-size:1.35rem;font-weight:700}
.pl-legs-n{font-size:.82rem;color:var(--text-dim)}
.pl-legs{list-style:none;margin:0;padding:0}
.pl-leg{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--border);font-size:.92rem}
.pl-leg:last-child{border-bottom:0}
.pl-sport{font-size:.66rem;font-weight:800;letter-spacing:.07em;padding:3px 7px;border-radius:6px;background:rgba(26,37,53,.08);color:#1A2535;flex:none}
.pl-team{flex:1;min-width:0}
.pl-ml{color:var(--text-dim);font-variant-numeric:tabular-nums;margin-left:4px}
.pl-badge{font-size:.72rem;font-weight:800;padding:3px 9px;border-radius:999px;white-space:nowrap}
.pl-badge.w{background:#2F6E4A;color:#fff}
.pl-badge.l{background:#991b1b;color:#fff}
.pl-badge.p{background:#e9e4da;color:#5b5446}
.pl-badge.open{background:rgba(201,168,76,.22);color:#9c7f33}
.pl-hero-card .pl-badge.open{color:#E8CF86}
.pl-h2{margin:24px 0 12px;font-size:1.15rem}
.dim{color:var(--text-dim)}
</style>
</head>
<body>
<nav id="nav"></nav>
<main class="pl-shell">
  <section class="score-hero">
    <p class="eyebrow">Leo &middot; NFL and NBA</p>
    <h1>Leo Parlay</h1>
    <p class="subtitle">On any day with two or more Leo moneyline picks across the NFL and NBA, Leo combines them into one parlay, locked at first start and graded transparently at 1 unit.</p>
    <div class="score-hero-chips">
      <span class="hero-chip">&#127919; ${rec.w}-${rec.l}${rec.p ? "-" + rec.p : ""} record</span>
      <span class="hero-chip">&#128200; ${uStr} since Nov 20</span>
      <span class="hero-chip">&#128203; ${rec.parlays.length} parlays tracked</span>
    </div>
  </section>

  <section class="pl-kpis">
    <div class="pl-kpi"><div class="lbl">Record since Nov 20</div><div class="val">${rec.w}-${rec.l}${rec.p ? "-" + rec.p : ""}</div><div class="sub">${rec.n} graded${rec.n < 50 ? " (of 50 early sample)" : ""}</div></div>
    <div class="pl-kpi"><div class="lbl">Units (1u flat)</div><div class="val" style="color:${rec.units >= 0 ? "#2F6E4A" : "#991b1b"}">${uStr}</div><div class="sub">Kept apart from straight picks</div></div>
    <div class="pl-kpi"><div class="lbl">Straight Records</div><div class="val" style="font-size:1rem;margin-top:8px"><a href="/nfl/results/">NFL &rarr;</a> &nbsp;&middot;&nbsp; <a href="/nba/results/">NBA &rarr;</a></div><div class="sub">Single-game graded ledgers</div></div>
  </section>

  <h2 class="pl-h2">Latest Leo Parlay</h2>
  ${latest}
  ${SU.box("night")}
  ${older ? `<h2 class="pl-h2">Previous Parlays</h2>\n${older}` : ""}

  <section class="pl-card" id="faq" style="margin-top:20px" aria-label="Parlay FAQ">
    <h2 class="pl-h2" style="margin-top:0">Parlay Questions Answered</h2>
    <p style="margin:0 0 12px;font-size:.92rem;line-height:1.55"><strong>Are prop parlays worth it?</strong><br>
    Usually not at recreational prices. Every leg you add multiplies sportsbook hold (vig), so even picking winners above 52% on individual props can lose money once combined into a 4- to 6-leg ticket. That is why Leo keeps parlays strictly separate from straight calls: Leo Parlay is <strong>${rec.w}-${rec.l}${rec.p ? "-" + rec.p : ""} (${uStr} across ${rec.n} graded parlays)</strong> since Nov 20, and every loss stays on the board. Use our <a href="/tools/parlay-calculator/">free Parlay Calculator</a> to check the true implied odds before combining legs.</p>
    <p style="margin:0;font-size:.92rem;line-height:1.55"><strong>What parlays are most likely to hit?</strong><br>
    Shorter 2-leg parlays built from high-probability moneyline favorites hit far more often than long-shot same-game or 5+ leg player prop parlays, because each extra leg compounds variance exponentially. Leo Parlay only combines pre-game Leo moneyline picks on days with 2 or more qualifying legs, locked at first start and graded publicly.</p>
  </section>
  <script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      { "@type": "Question", name: "Are prop parlays worth it?", acceptedAnswer: { "@type": "Answer", text: `Usually not at typical sportsbook hold, because every extra leg multiplies the house edge and variance. Leo tracks parlays separately from straight picks (${rec.w}-${rec.l}, ${uStr} across ${rec.n} graded parlays since Nov 20) and recommends checking true implied probability with a parlay calculator before combining legs.` } },
      { "@type": "Question", name: "What parlays are most likely to hit?", acceptedAnswer: { "@type": "Answer", text: "Short 2-leg parlays built from high-probability moneyline favorites hit far more frequently than 4+ leg player prop parlays, because each added leg compounds both vig and outcome variance." } }
    ]
  })}</script>

  <div class="notice warn" style="margin-top:24px">A leg whose pick is dropped before start or pushes is voided and the parlay reprices from the remaining legs. Parlays multiply sportsbook margin and carry higher variance than single plays. Informational use only, not betting advice. 21+. If gambling stops being fun, call 1-800-MY-RESET.</div>
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>renderNav("/parlay/"); renderFooter();</script>
</body>
</html>
`;
  fs.mkdirSync(path.join(ROOT, "parlay"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "parlay", "index.html"), html);
}

// One card on each results page, kept apart from the main moneyline and spread record.
function resultsLines(rec) {
  const n = rec.w + rec.l + (rec.p || 0);
  const uCls = rec.units > 0.004 ? "pos" : rec.units < -0.004 ? "neg" : "flat";
  const uStr = `${rec.units >= 0 ? "+" : ""}${rec.units.toFixed(2)}u`;
  const recStr = `${rec.w}-${rec.l}${rec.p ? "-" + rec.p : ""}`;
  const sampleTxt = n < 50 ? `${n} of 50 graded` : `${n} graded`;
  const line = `<!--leo-parlay--><article class="sep-card" id="leo-parlay-line" aria-label="Leo Parlay"><div class="sep-head"><span class="sep-lab">Leo Parlay &middot; since Nov 20</span><a class="sep-link" href="/parlay/">Every Parlay &rarr;</a></div><div class="sep-stat"><span class="sep-rec">${recStr}</span><span class="kpi-unit ${uCls}">${uStr}</span><span class="sep-sample">${sampleTxt}</span></div><p class="sep-desc">Daily cross-sport parlay of Leo&rsquo;s moneyline picks, tracked separately from straight calls.</p></article><!--/leo-parlay-->`;
  for (const [f, anchor] of [["nfl/results/index.html", '<section id="body"'], ["nba/results/index.html", '<div id="app"']]) {
    const p = path.join(ROOT, f);
    if (!fs.existsSync(p)) continue;
    let html = fs.readFileSync(p, "utf8");
    if (/<!--leo-parlay-->[\s\S]*?<!--\/leo-parlay-->/.test(html)) html = html.replace(/<!--leo-parlay-->[\s\S]*?<!--\/leo-parlay-->/, line);
    else if (html.includes(anchor)) html = html.replace(anchor, line + "\n  " + anchor);
    else continue;
    fs.writeFileSync(p, html);
  }
}

try {
  const args = process.argv.slice(2).filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a));
  const dates = args.length ? args : [etDate(NOW - 864e5), etDate(NOW)];
  const built = dates.map(d => [d, build(d)]);
  const rec = record();
  for (const [d, p] of built) if (p) posts(d, p, rec);
  page(rec);
  if (rec.parlays.length) resultsLines(rec);   // shown once the first Leo Parlay exists
  for (const [d, p] of built) console.log(`leo parlay ${d}: ${p ? `${p.legs.length} legs, ${p.price}, ${p.status}${p.result ? " " + p.result : ""}` : "none"}`);
  console.log(`leo parlay record: ${rec.w}-${rec.l}${rec.p ? "-" + rec.p : ""}, ${rec.units}u`);
} catch (e) { console.log("::warning::leo parlay: " + e.message); }
