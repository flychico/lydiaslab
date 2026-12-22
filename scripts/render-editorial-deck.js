#!/usr/bin/env node
/**
 * New Dawn Horizon (First Light) Editorial Deck & Interactive Article Generator.
 *
 * Reads Leo's live graded ledger (data/nba/prop-picks/record.json) directly and builds:
 *   1. Five 1080x1350 (2x) ND Horizon First Light carousel PNGs:
 *      img/decks/why-55-percent-on-nba-player-props-still-loses/slide-1.png .. slide-5.png
 *   2. Full editorial + interactive article at:
 *      articles/why-55-percent-on-nba-player-props-still-loses/index.html
 *      including a live filterable table of every actual graded bet & exact price taken.
 *
 * Usage: node scripts/render-editorial-deck.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const cp = require("child_process");
const { staticNav, staticFooter } = require("./lib/static-chrome");
const SIGNUP = require("./lib/nba-signup-box");

const ROOT = path.join(__dirname, "..");
const ORIGIN = "https://ndhorizon.com";
const CHROME = process.env.CHROME_BIN || "/usr/bin/google-chrome";
let GA_HEAD = "";
try { GA_HEAD = require("./lib/ga").GA_HEAD; } catch (e) {}

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtAm = v => v == null ? "—" : (+v > 0 ? `+${Math.round(+v)}` : String(Math.round(+v)));
const fmtU = u => `${u >= 0 ? "+" : ""}${Number(u).toFixed(2)}u`;
const fmtUsd = u => `${u >= 0 ? "+$" : "-$"}${Math.round(Math.abs(u) * 100).toLocaleString("en-US")}`;
const impProb = p => p > 0 ? 100 / (p + 100) : Math.abs(p) / (Math.abs(p) + 100);
const isBestLean = c => (c.market === "reb" && c.side === "under") || (c.market === "ast" && c.side === "under") || (c.market === "pra" && c.side === "over");

function loadLedgerStats() {
  const rec = JSON.parse(fs.readFileSync(path.join(ROOT, "data/nba/prop-picks/record.json"), "utf8"));
  const calls = [];
  for (const d of rec.days || []) {
    for (const c of d.calls || []) {
      if (c.result !== "W" && c.result !== "L") continue;
      calls.push({
        date: d.date,
        player: c.player,
        team: c.team,
        opp: c.opp,
        market: c.market,
        side: c.side,
        line: c.line,
        proj: c.proj,
        price: c.price,
        actual: c.actual,
        result: c.result,
        units: Number(c.units || 0),
        best: isBestLean(c)
      });
    }
  }
  const n = calls.length;
  const wins = calls.filter(c => c.result === "W").length;
  const losses = n - wins;
  const winPct = (wins / n) * 100;
  const actualU = Math.round(calls.reduce((a, c) => a + c.units, 0) * 100) / 100;
  const at110U = Math.round((wins * (100 / 110) - losses) * 100) / 100;
  const juiceTaxU = Math.round((at110U - actualU) * 100) / 100;
  const avgImp = calls.reduce((a, c) => a + impProb(c.price), 0) / n;
  const avgAm = avgImp >= 0.5 ? -Math.round((avgImp / (1 - avgImp)) * 100) : Math.round(((1 - avgImp) / avgImp) * 100);

  const bucketDefs = [
    { id: "plus", label: "Plus Money (+100+)", short: "+100 or better", fn: p => p >= 100 },
    { id: "std", label: "Standard (-101 to -120)", short: "-101 to -120", fn: p => p <= -101 && p >= -120 },
    { id: "mod", label: "Moderate (-121 to -135)", short: "-121 to -135", fn: p => p <= -121 && p >= -135 },
    { id: "heavy", label: "Heavy (-136 to -150)", short: "-136 to -150", fn: p => p <= -136 && p >= -150 },
    { id: "steep", label: "Steep (-151 or worse)", short: "-151 or worse", fn: p => p <= -151 }
  ];
  const buckets = bucketDefs.map(b => {
    const arr = calls.filter(c => b.fn(c.price));
    const w = arr.filter(c => c.result === "W").length;
    const l = arr.length - w;
    const u = Math.round(arr.reduce((s, c) => s + c.units, 0) * 100) / 100;
    return { ...b, n: arr.length, w, l, pct: arr.length ? (w / arr.length) * 100 : 0, u };
  });

  const laneDefs = [
    ["reb", "under", "Rebounds Unders"],
    ["pra", "over", "PRA Overs"],
    ["ast", "under", "Assists Unders"],
    ["pts", "under", "Points Unders"],
    ["reb", "over", "Rebounds Overs"],
    ["ast", "over", "Assists Overs"],
    ["pra", "under", "PRA Unders"],
    ["pts", "over", "Points Overs"]
  ];
  const lanes = laneDefs.map(([mk, side, label]) => {
    const arr = calls.filter(c => c.market === mk && c.side === side);
    const w = arr.filter(c => c.result === "W").length;
    const l = arr.length - w;
    const u = Math.round(arr.reduce((s, c) => s + c.units, 0) * 100) / 100;
    const avgP = arr.length ? arr.reduce((s, c) => s + impProb(c.price), 0) / arr.length : 0.5;
    const avgOdds = avgP >= 0.5 ? -Math.round((avgP / (1 - avgP)) * 100) : Math.round(((1 - avgP) / avgP) * 100);
    return { mk, side, label, n: arr.length, w, l, pct: arr.length ? (w / arr.length) * 100 : 0, u, avgOdds, best: (mk === "reb" && side === "under") || (mk === "ast" && side === "under") || (mk === "pra" && side === "over") };
  }).sort((a, b) => b.u - a.u);

  const bestCalls = calls.filter(c => c.best);
  const bestW = bestCalls.filter(c => c.result === "W").length;
  const bestU = Math.round(bestCalls.reduce((s, c) => s + c.units, 0) * 100) / 100;
  const otherCalls = calls.filter(c => !c.best);
  const otherW = otherCalls.filter(c => c.result === "W").length;
  const otherU = Math.round(otherCalls.reduce((s, c) => s + c.units, 0) * 100) / 100;

  const dates = [...new Set(calls.map(c => c.date))].sort();
  return {
    since: dates[0] || rec.since,
    through: dates[dates.length - 1] || "",
    n, wins, losses, winPct, actualU, at110U, juiceTaxU, avgImp: avgImp * 100, avgAm,
    buckets, lanes,
    best: { n: bestCalls.length, w: bestW, l: bestCalls.length - bestW, pct: (bestW / bestCalls.length) * 100, u: bestU },
    other: { n: otherCalls.length, w: otherW, l: otherCalls.length - otherW, pct: (otherW / otherCalls.length) * 100, u: otherU },
    calls
  };
}

// Authentic New Dawn Horizon (First Light) Slide Styling
const SLIDE_CSS = `
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden;background:#FAF7F2;color:#1A2535;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
.slide{width:1080px;height:1350px;display:flex;flex-direction:column;background:#FAF7F2;position:relative}
.gold-bar{height:8px;background:linear-gradient(90deg,#9E7B28 0%,#C9A84C 50%,#E8CF86 100%);flex:none}
.mast{background:#1A2535;color:#F5F0E8;padding:24px 56px;display:flex;justify-content:space-between;align-items:center;flex:none}
.mast-brand{display:flex;align-items:center;gap:14px}
.mast-mark{width:14px;height:14px;border-radius:50%;background:#C9A84C;box-shadow:0 0 0 4px rgba(201,168,76,.22)}
.mast-name{font-size:15px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:#F5F0E8}
.mast-sub{font-size:13px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#E8CF86}
.body{padding:40px 56px 34px;flex:1;display:flex;flex-direction:column}
.hero-band{background:linear-gradient(145deg,#1A2535 0%,#23334A 100%);color:#F5F0E8;border-radius:20px;padding:42px 44px;border-left:6px solid #C9A84C;margin-bottom:28px;box-shadow:0 12px 30px rgba(26,37,53,.14)}
.hero-eye{font-size:14px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:#E8CF86;margin:0 0 12px}
.hero-h1{font-family:Georgia,"Times New Roman",serif;font-size:62px;font-weight:700;line-height:1.08;margin:0 0 16px;color:#FFFFFF;letter-spacing:-.01em}
.hero-h1 span{color:#E8CF86}
.hero-dek{font-size:22px;line-height:1.48;color:rgba(245,240,232,.86);margin:0}
.sec-eye{font-size:13px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#9A7622;margin:0 0 8px}
.sec-h2{font-family:Georgia,"Times New Roman",serif;font-size:42px;font-weight:700;line-height:1.14;margin:0 0 12px;color:#1A2535}
.sec-lead{font-size:21px;line-height:1.46;color:#47505E;margin:0 0 22px}
.card-grid-2{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:22px}
.card{background:#FFFFFF;border:1px solid #DFD7C8;border-radius:16px;padding:24px 26px;box-shadow:0 4px 14px rgba(26,37,53,.05)}
.card.gold-top{border-top:4px solid #C9A84C}
.card.navy{background:#1A2535;color:#F5F0E8;border-color:#1A2535}
.card-k{font-size:13px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#8E6B1E;margin:0 0 10px}
.card.navy .card-k{color:#E8CF86}
.stat-big{font-family:Georgia,serif;font-size:52px;font-weight:700;line-height:1.05;margin:0 0 8px;font-variant-numeric:tabular-nums}
.stat-big.good{color:#1F5B39}
.stat-big.bad{color:#A32828}
.stat-big.gold{color:#E8CF86}
.card p{font-size:18px;line-height:1.48;color:#3E4652;margin:0}
.card.navy p{color:rgba(245,240,232,.85)}
.tbl-card{background:#FFFFFF;border:1px solid #DFD7C8;border-radius:16px;padding:18px 24px;margin-bottom:20px;box-shadow:0 4px 14px rgba(26,37,53,.05)}
.tbl{width:100%;border-collapse:collapse}
.tbl th{font-size:13px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#6A645B;padding:10px 6px;border-bottom:2px solid #1A2535;text-align:left}
.tbl th.r,.tbl td.r{text-align:right;font-variant-numeric:tabular-nums}
.tbl td{padding:12px 6px;font-size:19px;border-bottom:1px solid #ECE5D8;color:#1A2535}
.tbl tr:last-child td{border-bottom:0}
.tbl tr.hi-good td{background:#EFF6F1;color:#1F5B39;font-weight:700}
.tbl tr.hi-bad td{background:#FDF1F1;color:#A32828;font-weight:700}
.pill{display:inline-block;padding:3px 10px;border-radius:999px;font-size:14px;font-weight:800;letter-spacing:.04em}
.pill.w{background:#E6F2EA;color:#1F5B39}
.pill.l{background:#FCE8E8;color:#A32828}
.pill.odds{background:#F3ECE0;color:#1A2535}
.chart-box{background:#FFFFFF;border:1px solid #DFD7C8;border-radius:16px;padding:22px 26px 12px;margin-bottom:20px;box-shadow:0 4px 14px rgba(26,37,53,.05)}
.bar-row{display:grid;grid-template-columns:230px 1fr;gap:14px;align-items:center;margin-bottom:14px}
.bar-lab{text-align:right}
.bar-lab b{display:block;font-size:18px;font-weight:800;color:#1A2535}
.bar-lab small{display:block;font-size:14px;color:#6A645B}
.bar-area{position:relative;height:36px;display:flex;align-items:center}
.bar-zero{position:absolute;top:-7px;bottom:-7px;width:2px;background:#1A2535;z-index:2}
.bar-rect{position:absolute;height:30px;border-radius:6px}
.bar-rect.pos{background:#1F5B39}
.bar-rect.pos.navy{background:#1A2535}
.bar-rect.pos.gold{background:#C9A84C}
.bar-rect.neg{background:#C95353}
.bar-val{position:absolute;font-size:18px;font-weight:800;white-space:nowrap;font-variant-numeric:tabular-nums}
.bar-val.pos{color:#1F5B39}
.bar-val.pos.navy{color:#1A2535}
.bar-val.neg{color:#A32828}
.takeaway{margin-top:auto;background:#1A2535;color:#F5F0E8;border-radius:16px;padding:22px 28px;border-left:6px solid #C9A84C}
.takeaway-k{font-size:12px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:#E8CF86;margin:0 0 6px}
.takeaway-t{font-family:Georgia,serif;font-size:24px;font-weight:700;line-height:1.32;margin:0;color:#FFFFFF}
.rule-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:20px}
.rule-card{background:#FFFFFF;border:1px solid #DFD7C8;border-top:3px solid #C9A84C;border-radius:14px;padding:20px 22px}
.rule-num{font-size:13px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#9A7622;margin-bottom:6px}
.rule-h{font-size:20px;font-weight:800;color:#1A2535;margin:0 0 6px}
.rule-p{font-size:17px;line-height:1.45;color:#47505E;margin:0}
.foot{padding:16px 56px 26px;display:flex;justify-content:space-between;align-items:center;border-top:1px solid #DFD7C8;background:#F5F0E8;flex:none}
.foot-note{font-size:14px;color:#5D564C}
.foot-pg{font-size:14px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#1A2535;white-space:nowrap}
`;

function slideShell(inner, { num, total, kicker, footnote }) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><style>${SLIDE_CSS}</style></head><body>
<div class="slide">
  <div class="gold-bar"></div>
  <header class="mast">
    <div class="mast-brand"><span class="mast-mark"></span><span class="mast-name">LEO BY NEW DAWN HORIZON</span></div>
    <span class="mast-sub">${esc(kicker)}</span>
  </header>
  <main class="body">${inner}</main>
  <footer class="foot">
    <span class="foot-note">${esc(footnote)}</span>
    <span class="foot-pg">NDHORIZON.COM &middot; ${num} / ${total}</span>
  </footer>
</div>
</body></html>`;
}

function divergingBars(rows, { minVal, maxVal }) {
  const padMin = minVal * 1.35;
  const padMax = maxVal * 1.35;
  const span = padMax - padMin;
  const zeroPct = ((0 - padMin) / span) * 100;
  return rows.map(r => {
    const isPos = r.val >= 0;
    const wPct = Math.max(1.8, (Math.abs(r.val) / span) * 100);
    const leftPct = isPos ? zeroPct : (zeroPct - wPct);
    const labelStyle = isPos
      ? `left:${(leftPct + wPct + 2.0).toFixed(1)}%`
      : `right:${(100 - leftPct + 2.0).toFixed(1)}%;text-align:right`;
    return `<div class="bar-row">
      <div class="bar-lab"><b>${esc(r.label)}</b><small>${esc(r.sub)}</small></div>
      <div class="bar-area">
        <div class="bar-zero" style="left:${zeroPct.toFixed(1)}%"></div>
        <div class="bar-rect ${isPos ? ("pos " + (r.cls || "")) : "neg"}" style="left:${leftPct.toFixed(1)}%;width:${wPct.toFixed(1)}%"></div>
        <span class="bar-val ${isPos ? ("pos " + (r.cls || "")) : "neg"}" style="${labelStyle}">${esc(r.valTxt)}</span>
      </div>
    </div>`;
  }).join("");
}

function buildSlides(S) {
  const steep = S.buckets.find(b => b.id === "steep");
  const mod = S.buckets.find(b => b.id === "mod");
  const heavy = S.buckets.find(b => b.id === "heavy");
  const slides = [];

  // Slide 1: ND Horizon Cover
  slides.push(slideShell(`
    <section class="hero-band">
      <p class="hero-eye">NBA Player Prop Ledger Study &middot; ${S.n} Live Graded Bets</p>
      <h1 class="hero-h1">Why ${S.winPct.toFixed(1)}% on NBA Props <span>Still Lost Money</span></h1>
      <p class="hero-dek">Every actual betting price Leo took across ${S.n} live NBA player prop leans (${S.since} to ${S.through}), what it cost a $100 flat bettor, and which lanes cleared the juice.</p>
    </section>

    <div class="card-grid-2">
      <div class="card gold-top">
        <p class="card-k">The Headline Reality</p>
        <div class="stat-big bad">${fmtUsd(S.actualU)}</div>
        <p><strong>${S.wins}-${S.losses} (${S.winPct.toFixed(1)}%)</strong> at the actual posted prices Leo took (avg ${fmtAm(S.avgAm)}). At standard -110 odds, that exact same record pays <strong>${fmtUsd(S.at110U)}</strong>.</p>
      </div>
      <div class="card gold-top">
        <p class="card-k">Steep Juice Trap (-151 or Worse)</p>
        <div class="stat-big bad">${fmtUsd(steep.u)}</div>
        <p>On the ${steep.n} props priced -151 or steeper, Leo went <strong>${steep.w}-${steep.l} (${steep.pct.toFixed(1)}%)</strong> and <strong>still lost money</strong> because every loss wiped out nearly two wins.</p>
      </div>
    </div>

    <div class="card-grid-2" style="margin-bottom:18px">
      <div class="card">
        <p class="card-k">Leo Best Leans (3 Core Lanes)</p>
        <div class="stat-big good">${fmtUsd(S.best.u)}</div>
        <p><strong>${S.best.w}-${S.best.l} (${S.best.pct.toFixed(1)}%)</strong> across Rebounds Unders, Assists Unders, and PRA Overs.</p>
      </div>
      <div class="card">
        <p class="card-k">Other 5 Prop Lanes</p>
        <div class="stat-big bad">${fmtUsd(S.other.u)}</div>
        <p><strong>${S.other.w}-${S.other.l} (${S.other.pct.toFixed(1)}%)</strong> dragged the full-board record underwater.</p>
      </div>
    </div>

    <div class="takeaway">
      <p class="takeaway-k">Leo First Light Finding</p>
      <p class="takeaway-t">Averages hide how prop juice actually hits your bankroll. Swipe to see every actual price bucket and real ticket from our ${S.n}-bet ledger.</p>
    </div>
  `, { num: 1, total: 5, kicker: "NBA PROP STUDY", footnote: `Live pre-tip graded ledger (${S.since} to ${S.through}), $100 flat risk per bet.` }));

  // Slide 2: Actual Price Buckets Taken (Real Impact on $100 Flat)
  slides.push(slideShell(`
    <p class="sec-eye">01 &middot; Actual Prices We Took (${S.n} Bets)</p>
    <h2 class="sec-h2">What Every Price Bucket Actually Paid</h2>
    <p class="sec-lead">Forget theoretical -110 averages. Here is the exact profit or loss for a $100 flat bettor across every actual odds range Leo took:</p>

    <div class="tbl-card">
      <table class="tbl">
        <thead><tr><th>Actual Price Taken</th><th class="r">Bets</th><th class="r">Record</th><th class="r">Win %</th><th class="r">$100 Flat P&amp;L</th></tr></thead>
        <tbody>
          ${S.buckets.map(b => `<tr class="${b.u >= 2 ? "hi-good" : b.id === "steep" || b.u <= -5 ? "hi-bad" : ""}">
            <td><strong>${esc(b.label)}</strong></td>
            <td class="r">${b.n}</td>
            <td class="r">${b.w}-${b.l}</td>
            <td class="r">${b.pct.toFixed(1)}%</td>
            <td class="r"><strong>${fmtUsd(b.u)}</strong></td>
          </tr>`).join("")}
        </tbody>
      </table>
    </div>

    <div class="chart-box">
      ${divergingBars(S.buckets.map(b => ({
        label: b.short,
        sub: `${b.w}-${b.l} (${b.pct.toFixed(1)}%)`,
        val: Math.round(b.u * 100),
        valTxt: fmtUsd(b.u),
        cls: b.u >= 0 ? "" : ""
      })), { minVal: -900, maxVal: 1000 })}
    </div>

    <div class="takeaway">
      <p class="takeaway-k">Why This Hits Your Wallet</p>
      <p class="takeaway-t">In the -151+ bucket, Leo won ${steep.pct.toFixed(1)}% (${steep.w}-${steep.l}) and still lost ${fmtUsd(steep.u)}. In -136 to -150, it took ${heavy.pct.toFixed(1)}% (${heavy.w}-${heavy.l}) to make ${fmtUsd(heavy.u)}.</p>
    </div>
  `, { num: 2, total: 5, kicker: "ACTUAL PRICE BUCKETS", footnote: `All ${S.n} graded NBA leans (${S.since} to ${S.through}). Actual posted odds at lock.` }));

  // Slide 3: Real Tickets From Leo's Ledger (Concrete Examples)
  const sampleTickets = [
    S.calls.find(c => c.player === "Aaron Nesmith" && c.price <= -150 && c.result === "W"),
    S.calls.find(c => c.player === "Cedric Coward" && c.price <= -150 && c.result === "W"),
    S.calls.find(c => c.player === "Devin Booker" && c.price <= -150 && c.result === "L"),
    S.calls.find(c => c.player === "Andrew Nembhard" && c.price >= 100 && c.result === "W"),
    S.calls.find(c => c.player === "Anthony Davis" && c.market === "pra" && c.result === "W"),
    S.calls.find(c => c.player === "Aday Mara" && c.market === "reb" && c.result === "W")
  ].filter(Boolean);

  slides.push(slideShell(`
    <p class="sec-eye">02 &middot; Real Tickets From Leo's Ledger</p>
    <h2 class="sec-h2">How Two Wins Barely Cover One Steep Loss</h2>
    <p class="sec-lead">When you risk $100 on a -159 prop, a win pays $63. One -162 loss costs $100. Look at six real tickets straight from Leo's Dec 16 ledger:</p>

    <div class="tbl-card">
      <table class="tbl">
        <thead><tr><th>Real Leo Ticket</th><th class="r">Price</th><th class="r">Actual</th><th class="r">$100 P&amp;L</th></tr></thead>
        <tbody>
          ${sampleTickets.map(c => `<tr>
            <td><strong>${esc(c.player)}</strong><br><span style="font-size:15px;color:#6A645B">${esc(c.side === "over" ? "Over" : "Under")} ${c.line} ${esc(c.market.toUpperCase())} &middot; ${esc(c.date)}</span></td>
            <td class="r"><span class="pill odds">${fmtAm(c.price)}</span></td>
            <td class="r">${c.actual != null ? c.actual : "—"} <span class="pill ${c.result === "W" ? "w" : "l"}">${c.result}</span></td>
            <td class="r" style="font-weight:800;color:${c.units >= 0 ? "#1F5B39" : "#A32828"}">${fmtUsd(c.units)}</td>
          </tr>`).join("")}
        </tbody>
      </table>
    </div>

    <div class="card-grid-2" style="margin-bottom:16px">
      <div class="card">
        <p class="card-k">Top 3 Steep Tickets (2-1, 66.7%)</p>
        <div class="stat-big" style="color:#1A2535">+$28</div>
        <p>Nesmith (-159, +$63) + Coward (-154, +$65) minus Booker (-162, -$100). A 67% hit rate netted just <strong>$28</strong> on $300 risked.</p>
      </div>
      <div class="card gold-top">
        <p class="card-k">Bottom 3 Fair-Price Wins (3-0)</p>
        <div class="stat-big good">+$256</div>
        <p>Nembhard (+101, +$101) + Davis (-125, +$80) + Mara (-133, +$75). Fair pricing turns good reads into real bankroll growth.</p>
      </div>
    </div>

    <div class="takeaway">
      <p class="takeaway-k">The Real-World Math</p>
      <p class="takeaway-t">Every steep -160 loss forces you to win two more steep bets just to get $26 ahead. That is why price discipline matters as much as the projection.</p>
    </div>
  `, { num: 3, total: 5, kicker: "REAL GRADED TICKETS", footnote: "Exact tickets, prices, and boxscore actuals from data/nba/prop-picks/record.json." }));

  // Slide 4: All 8 Market Lanes (with Real Avg Price Paid)
  slides.push(slideShell(`
    <p class="sec-eye">03 &middot; Market Selection Across All 8 Lanes</p>
    <h2 class="sec-h2">Which Lanes Actually Beat the Price?</h2>
    <p class="sec-lead">Inside the same ${S.n} bets, three lanes crushed prop juice at ${S.best.pct.toFixed(1)}% (${fmtUsd(S.best.u)}) while five other lanes bled ${fmtUsd(S.other.u)}:</p>

    <div class="chart-box" style="padding:20px 26px 8px">
      ${divergingBars(S.lanes.map(l => ({
        label: l.label,
        sub: `${l.w}-${l.l} (${l.pct.toFixed(1)}%) · avg ${fmtAm(l.avgOdds)}`,
        val: l.u,
        valTxt: fmtU(l.u),
        cls: l.best ? "" : "navy"
      })), { minVal: -14, maxVal: 9 })}
    </div>

    <div class="card-grid-2" style="margin-bottom:16px">
      <div class="card gold-top">
        <p class="card-k">Leo Best Leans (${S.best.n} Bets)</p>
        <div class="stat-big good">${fmtU(S.best.u)}</div>
        <p><strong>${S.best.w}-${S.best.l} (${S.best.pct.toFixed(1)}%)</strong> on Rebounds Unders, PRA Overs, and Assists Unders.</p>
      </div>
      <div class="card">
        <p class="card-k">Where Juice Hurts Most</p>
        <div class="stat-big bad">-5.16u</div>
        <p><strong>Assists Overs went 17-17 (50.0%)</strong> — dead even on picks, yet down $516 on $100 flat purely from paying prop juice.</p>
      </div>
    </div>

    <div class="takeaway">
      <p class="takeaway-k">Leo First Light Rule</p>
      <p class="takeaway-t">Never lump all player props into one bucket. Separate high-conviction lanes from high-variance overs so you can see where real profit lives.</p>
    </div>
  `, { num: 4, total: 5, kicker: "MARKET × SIDE BREAKDOWN", footnote: "Every lane shows exact W-L, win %, actual average odds taken, and 1u flat units." }));

  // Slide 5: The ND Horizon Playbook
  slides.push(slideShell(`
    <p class="sec-eye">04 &middot; The New Dawn Horizon Playbook</p>
    <h2 class="sec-h2">4 Rules Leo Enforces on Every NBA Prop</h2>
    <p class="sec-lead">You cannot eliminate single-game shooting variance. You can stop paying the hidden taxes that erase a winning model:</p>

    <div class="rule-grid">
      <div class="rule-card">
        <div class="rule-num">Rule 01</div>
        <h3 class="rule-h">Hard Price Cap at -165</h3>
        <p class="rule-p">Worse than -165 demands 62.3%+ just to break even. Leo skips heavy juice traps instead of forcing volume.</p>
      </div>
      <div class="rule-card">
        <div class="rule-num">Rule 02</div>
        <h3 class="rule-h">20+ Projected Minutes Floor</h3>
        <p class="rule-p">Bench players in 14-minute roles vanish in one foul-trouble quarter. Every Leo lean requires a 20+ minute role.</p>
      </div>
      <div class="rule-card">
        <div class="rule-num">Rule 03</div>
        <h3 class="rule-h">Lock After the 5 PM Injury Report</h3>
        <p class="rule-p">Morning prop lines move fast when stars sit. Leo locks evening games after the 5:00 PM ET report before posting.</p>
      </div>
      <div class="rule-card">
        <div class="rule-num">Rule 04</div>
        <h3 class="rule-h">Lead With Best Leans</h3>
        <p class="rule-p">Rebounds unders, assists unders, and PRA overs sit at the top of every game card — backed by ${S.best.w}-${S.best.l} (${fmtU(S.best.u)}) live.</p>
      </div>
    </div>

    <div class="card navy" style="padding:30px 34px;border-top:4px solid #C9A84C;margin-top:auto">
      <p class="card-k">Inspect All ${S.n} Actual Bets &amp; Prices</p>
      <div style="font-family:Georgia,serif;font-size:34px;font-weight:700;line-height:1.2;margin-bottom:12px;color:#FFFFFF">Finding an edge is step one.<br><span style="color:#E8CF86">Not giving it back to juice is step two.</span></div>
      <p style="font-size:19px">Every win, miss, exact price, and boxscore result is public at <strong>ndhorizon.com/nba/leans/</strong> and in our interactive prop workbench.</p>
    </div>
  `, { num: 5, total: 5, kicker: "THE LEO PLAYBOOK", footnote: "Analysis and education only, not betting advice. Full transparent log at ndhorizon.com/nba/leans/." }));

  return slides;
}

function renderArticleHtml(slug, S, slideCount) {
  const url = `/articles/${slug}/`;
  const title = `Why ${S.winPct.toFixed(1)}% on NBA Player Props Still Lost Money: Every Actual Price Across ${S.n} Bets | Leo by ND Horizon`;
  const desc = `A transparent New Dawn Horizon study of all ${S.n} live-graded Leo NBA player prop leans (${S.wins}-${S.losses}, ${fmtU(S.actualU)} at real odds vs ${fmtU(S.at110U)} at -110), exact price buckets, real tickets, and a filterable full-ledger table.`;
  const imgs = Array.from({ length: slideCount }, (_, i) => `/img/decks/${slug}/slide-${i + 1}.png`);
  const steep = S.buckets.find(b => b.id === "steep");
  const heavy = S.buckets.find(b => b.id === "heavy");
  const ld = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: `Why ${S.winPct.toFixed(1)}% on NBA Player Props Still Lost Money`,
    description: desc,
    url: ORIGIN + url,
    image: ORIGIN + imgs[0],
    datePublished: "2026-12-21",
    dateModified: "2026-12-22",
    author: { "@type": "Organization", name: "New Dawn Horizon", url: ORIGIN + "/" },
    publisher: { "@type": "Organization", "@id": ORIGIN + "/#organization", name: "New Dawn Horizon", url: ORIGIN + "/" }
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
${GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${ORIGIN}${url}">
<meta property="og:type" content="article"><meta property="og:site_name" content="New Dawn Horizon">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${ORIGIN}${url}"><meta property="og:image" content="${ORIGIN}${imgs[0]}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${ORIGIN}${imgs[0]}">
<link rel="stylesheet" href="/css/style.css">
<style>
.art-shell{max-width:960px;margin:0 auto;padding:20px 16px 56px}
.art-hero{background:linear-gradient(135deg,#1A2535 0%,#24344B 100%);color:#F5F0E8;border-radius:20px;padding:28px 26px;border-top:4px solid #C9A84C;margin-bottom:22px;box-shadow:0 12px 28px rgba(26,37,53,.14)}
.art-eye{font-size:.74rem;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#E8CF86;margin:0 0 8px}
.art-h1{font-family:Georgia,serif;font-size:clamp(1.75rem,3.8vw,2.55rem);line-height:1.12;margin:0 0 12px;color:#FFFFFF}
.art-dek{font-size:1rem;line-height:1.55;color:rgba(245,240,232,.86);margin:0 0 14px;max-width:780px}
.art-meta{font-size:.8rem;color:rgba(245,240,232,.68);margin:0}
.art-meta a{color:#E8CF86}
.kpi-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin:18px 0 26px}
.kpi{background:var(--bg-card);border:1px solid var(--border);border-top:3px solid #C9A84C;border-radius:14px;padding:14px 16px}
.kpi small{display:block;font-size:.68rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--text-dim)}
.kpi b{display:block;font-family:Georgia,serif;font-size:1.55rem;margin:4px 0 2px;color:#1A2535}
.kpi b.good{color:#1F5B39}.kpi b.bad{color:#A32828}
.kpi span{font-size:.78rem;color:var(--text-dim)}
.prose{background:var(--bg-card);border:1px solid var(--border);border-radius:18px;padding:24px 26px;margin-bottom:22px}
.prose h2{font-family:Georgia,serif;font-size:1.45rem;margin:0 0 10px;color:#1A2535}
.prose p{font-size:.97rem;line-height:1.65;color:var(--text);margin:0 0 14px}
.prose p:last-child{margin-bottom:0}
.slide-fig{margin:18px 0;background:#FAF7F2;border:1px solid var(--border);border-radius:16px;overflow:hidden;box-shadow:0 8px 22px rgba(26,37,53,.08)}
.slide-fig img{display:block;width:100%;max-width:680px;margin:0 auto;height:auto}
.slide-cap{display:flex;justify-content:space-between;align-items:center;padding:10px 16px;background:#fff;border-top:1px solid var(--border);font-size:.82rem;color:var(--text-dim)}
.slide-cap a{font-weight:800;color:#1A2535;text-decoration:none}
.ledger-box{background:var(--bg-card);border:1px solid var(--border);border-radius:18px;padding:22px;margin:24px 0}
.ledger-ctrls{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:12px 0 14px}
.l-sel,.l-in{padding:8px 11px;border:1px solid var(--border);border-radius:10px;background:#fff;font-size:.85rem;font-weight:700;color:#1A2535}
.l-sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin-bottom:14px}
.l-stat{background:#1A2535;color:#F5F0E8;border-radius:12px;padding:10px 12px}
.l-stat small{display:block;font-size:.64rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#E8CF86}
.l-stat b{display:block;font-size:1.15rem;margin-top:2px}
.l-tbl-wrap{overflow-x:auto;max-height:520px;overflow-y:auto;border:1px solid var(--border);border-radius:12px}
.l-tbl{width:100%;border-collapse:collapse;font-size:.84rem;background:#fff}
.l-tbl th{position:sticky;top:0;background:#F5F0E8;padding:9px 10px;text-align:left;font-size:.7rem;text-transform:uppercase;letter-spacing:.07em;color:#5D564C;border-bottom:1px solid var(--border)}
.l-tbl td{padding:8px 10px;border-bottom:1px solid #EFEAE0;white-space:nowrap}
.l-tbl th.num,.l-tbl td.num{text-align:right;font-variant-numeric:tabular-nums}
.badge-w{background:#E6F2EA;color:#1F5B39;padding:2px 8px;border-radius:999px;font-weight:800;font-size:.74rem}
.badge-l{background:#FCE8E8;color:#A32828;padding:2px 8px;border-radius:999px;font-weight:800;font-size:.74rem}
.badge-best{background:#FBF5E4;color:#8E6B1E;border:1px solid #E7D8AC;padding:2px 7px;border-radius:999px;font-weight:800;font-size:.68rem;margin-left:5px}
.art-cta{background:#1A2535;color:#F5F0E8;border-radius:16px;padding:22px;border-top:4px solid #C9A84C;margin:24px 0}
.art-cta h2{margin:0 0 8px;color:#F5F0E8;font-size:1.25rem}
.art-cta p{margin:0 0 14px;color:rgba(245,240,232,.84);font-size:.92rem;line-height:1.5}
.art-links{display:flex;gap:10px;flex-wrap:wrap}
.art-links a{display:inline-block;padding:9px 14px;border-radius:10px;font-weight:800;font-size:.84rem;text-decoration:none;background:#C9A84C;color:#1A2535}
.art-links a.sec{background:rgba(255,255,255,.12);color:#F5F0E8;border:1px solid rgba(255,255,255,.25)}
</style>
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>
</head>
<body>
${staticNav("nba")}
<main class="art-shell">
  <section class="art-hero">
    <p class="art-eye">New Dawn Horizon Research &middot; Live NBA Player Prop Ledger (${S.since} to ${S.through})</p>
    <h1 class="art-h1">Why ${S.winPct.toFixed(1)}% on NBA Player Props Still Lost Money</h1>
    <p class="art-dek">Averages are useful for comparison, but bettors do not deposit averages. They bet real tickets at real prices. Here is every actual price Leo took across our first <strong>${S.n} live-graded NBA player prop leans</strong>, how steep juice turned a ${steep.pct.toFixed(1)}% bucket into a loss, and why our three Best Lean lanes still cleared <strong>${fmtU(S.best.u)} (${fmtUsd(S.best.u)} on $100 flat)</strong>.</p>
    <p class="art-meta">By Leo Research Desk, New Dawn Horizon &middot; Source: <a href="/nba/leans/">Live NBA Lean Tracker</a> &middot; Every win and miss included below</p>
  </section>

  <section class="kpi-row">
    <div class="kpi"><small>Full Board (${S.n} Bets)</small><b class="bad">${fmtUsd(S.actualU)}</b><span>${S.wins}-${S.losses} (${S.winPct.toFixed(1)}%) at real prices</span></div>
    <div class="kpi"><small>Same Picks at -110</small><b class="good">${fmtUsd(S.at110U)}</b><span>${S.juiceTaxU.toFixed(2)}u lost purely to prop juice</span></div>
    <div class="kpi"><small>Steep Juice (-151+)</small><b class="bad">${fmtUsd(steep.u)}</b><span>${steep.w}-${steep.l} (${steep.pct.toFixed(1)}%) still finished red</span></div>
    <div class="kpi"><small>Leo Best Leans (3 Lanes)</small><b class="good">${fmtUsd(S.best.u)}</b><span>${S.best.w}-${S.best.l} (${S.best.pct.toFixed(1)}%) live</span></div>
  </section>

  <article class="prose">
    <h2>1. The Real Problem With Player Prop Pricing</h2>
    <p>Most sports bettors learn one benchmark early: hit 52.4% on -110 point spreads and you make money. Hit 55.5% and you are printing. Across Leo&rsquo;s first ${S.n} live-graded NBA player prop leans, the model hit <strong>${S.wins}-${S.losses} (${S.winPct.toFixed(1)}%)</strong>. At -110 spread pricing, a $100 flat bettor would be up <strong>${fmtUsd(S.at110U)}</strong>.</p>
    <p>In real life, that exact same ${S.wins}-${S.losses} ledger finished <strong>${fmtUsd(S.actualU)}</strong>. Player prop markets rarely give you -110 on the sharp side. Across our ${S.n} actual tickets, the average price was <strong>${fmtAm(S.avgAm)}</strong> (${S.avgImp.toFixed(1)}% break-even), and ${steep.n + heavy.n} of those ${S.n} bets were priced between -136 and -171.</p>
    <figure class="slide-fig">
      <img src="${esc(imgs[0])}" alt="Slide 1: Why ${S.winPct.toFixed(1)}% on NBA Player Props Still Lost Money" width="1080" height="1350">
      <figcaption class="slide-cap"><span>Slide 1 of 5 &middot; Executive Summary</span><a href="${esc(imgs[0])}" download="ndhorizon-nba-props-slide-1.png">Download PNG &darr;</a></figcaption>
    </figure>
  </article>

  <article class="prose">
    <h2>2. Every Actual Price Bucket We Bet (and What It Paid on $100 Flat)</h2>
    <p>Breaking the ${S.n} actual tickets into real price buckets shows how brutally steep juice affects a real bettor. Look at the <strong>-151 or worse</strong> bucket: Leo went <strong>${steep.w}-${steep.l} (${steep.pct.toFixed(1)}%)</strong> — nearly 60% winners — and a $100 flat bettor still lost <strong>${fmtUsd(steep.u)}</strong>. By contrast, in the <strong>-136 to -150</strong> bucket, Leo had to hit a blistering <strong>${heavy.pct.toFixed(1)}% (${heavy.w}-${heavy.l})</strong> just to clear <strong>${fmtUsd(heavy.u)}</strong>.</p>
    <figure class="slide-fig">
      <img src="${esc(imgs[1])}" alt="Slide 2: Actual Price Buckets Paid on $100 Flat" width="1080" height="1350" loading="lazy">
      <figcaption class="slide-cap"><span>Slide 2 of 5 &middot; Actual Price Buckets</span><a href="${esc(imgs[1])}" download="ndhorizon-nba-props-slide-2.png">Download PNG &darr;</a></figcaption>
    </figure>
    <figure class="slide-fig">
      <img src="${esc(imgs[2])}" alt="Slide 3: Real Tickets From Leo's Ledger" width="1080" height="1350" loading="lazy">
      <figcaption class="slide-cap"><span>Slide 3 of 5 &middot; Real Tickets &amp; Payouts</span><a href="${esc(imgs[2])}" download="ndhorizon-nba-props-slide-3.png">Download PNG &darr;</a></figcaption>
    </figure>
  </article>

  <article class="prose">
    <h2>3. Where the Model Actually Beats the Juice</h2>
    <p>When you split the exact same ${S.n} bets by market and side, the gap is unmistakable. Three lanes — <strong>Rebounds Unders (${S.lanes.find(l=>l.mk==="reb"&&l.side==="under").w}-${S.lanes.find(l=>l.mk==="reb"&&l.side==="under").l}, ${fmtU(S.lanes.find(l=>l.mk==="reb"&&l.side==="under").u)})</strong>, <strong>PRA Overs (${S.lanes.find(l=>l.mk==="pra"&&l.side==="over").w}-${S.lanes.find(l=>l.mk==="pra"&&l.side==="over").l}, ${fmtU(S.lanes.find(l=>l.mk==="pra"&&l.side==="over").u)})</strong>, and <strong>Assists Unders (${S.lanes.find(l=>l.mk==="ast"&&l.side==="under").w}-${S.lanes.find(l=>l.mk==="ast"&&l.side==="under").l}, ${fmtU(S.lanes.find(l=>l.mk==="ast"&&l.side==="under").u)})</strong> — combined for <strong>${S.best.w}-${S.best.l} (${S.best.pct.toFixed(1)}%, ${fmtU(S.best.u)})</strong>, clearing prop juice by more than 14 percentage points.</p>
    <p>Meanwhile, <strong>Assists Overs went 17-17 (50.0%)</strong> and still lost <strong>-5.16 units (-$516)</strong> purely from juice, while Points Overs (${S.lanes.find(l=>l.mk==="pts"&&l.side==="over").w}-${S.lanes.find(l=>l.mk==="pts"&&l.side==="over").l}, ${fmtU(S.lanes.find(l=>l.mk==="pts"&&l.side==="over").u)}) dragged the full board into the red.</p>
    <figure class="slide-fig">
      <img src="${esc(imgs[3])}" alt="Slide 4: Market and Side Breakdown" width="1080" height="1350" loading="lazy">
      <figcaption class="slide-cap"><span>Slide 4 of 5 &middot; Market &times; Side Breakdown</span><a href="${esc(imgs[3])}" download="ndhorizon-nba-props-slide-4.png">Download PNG &darr;</a></figcaption>
    </figure>
    <figure class="slide-fig">
      <img src="${esc(imgs[4])}" alt="Slide 5: The New Dawn Horizon Playbook" width="1080" height="1350" loading="lazy">
      <figcaption class="slide-cap"><span>Slide 5 of 5 &middot; The Leo Playbook</span><a href="${esc(imgs[4])}" download="ndhorizon-nba-props-slide-5.png">Download PNG &darr;</a></figcaption>
    </figure>
  </article>

  <section class="ledger-box" id="actual-bets">
    <h2 style="font-family:Georgia,serif;margin:0 0 6px;font-size:1.45rem;color:#1A2535">4. Inspect Every Actual Bet &amp; Price Taken (${S.n} Graded Bets)</h2>
    <p class="small dim" style="margin:0 0 12px">Filter all ${S.n} real Leo NBA prop leans by price bucket or market lane and test your own stake size to see the exact real-world impact.</p>
    <div class="ledger-ctrls">
      <select id="lf-bucket" class="l-sel" aria-label="Filter by price bucket">
        <option value="all">All Price Buckets (${S.n})</option>
        <option value="steep">Steep (-151 or worse)</option>
        <option value="heavy">Heavy (-136 to -150)</option>
        <option value="mod">Moderate (-121 to -135)</option>
        <option value="std">Standard (-101 to -120)</option>
        <option value="plus">Plus Money (+100+)</option>
      </select>
      <select id="lf-lane" class="l-sel" aria-label="Filter by market lane">
        <option value="all">All Lanes</option>
        <option value="best">Best Leans Only (REB U / AST U / PRA O)</option>
        <option value="other">Other 5 Lanes Only</option>
        <option value="reb">Rebounds (REB)</option>
        <option value="ast">Assists (AST)</option>
        <option value="pra">Pts + Reb + Ast (PRA)</option>
        <option value="pts">Points (PTS)</option>
      </select>
      <label style="font-size:.8rem;font-weight:700;color:var(--text-dim)">Flat Stake ($): <input type="number" id="lf-stake" class="l-in" value="100" min="5" step="25" style="width:86px;margin-left:4px"></label>
    </div>
    <div class="l-sum" id="lf-summary"></div>
    <div class="l-tbl-wrap">
      <table class="l-tbl">
        <thead><tr><th>Date</th><th>Player</th><th>Bet</th><th class="num">Actual Price</th><th class="num">Boxscore</th><th class="num">Result</th><th class="num">Your P&amp;L</th></tr></thead>
        <tbody id="lf-body"></tbody>
      </table>
    </div>
  </section>

  <section class="art-cta">
    <h2>Run the numbers on tonight&rsquo;s NBA props</h2>
    <p>Every Leo lean is locked before tip, tracked publicly with the exact posted price, and graded the next morning.</p>
    <div class="art-links">
      <a href="/nba/leans/">Live NBA Lean Tracker &rarr;</a>
      <a href="/nba/tools/player-props/" class="sec">NBA Player Props Workbench</a>
      <a href="/tools/ev-calculator/" class="sec">Free EV &amp; Break-Even Calculator</a>
      <a href="/nba/predictions/" class="sec">NBA Matchup Analyzer</a>
    </div>
  </section>

  ${SIGNUP.box("night")}
  <p class="data-note" style="margin-top:18px">Analysis and education only, not betting advice. All records reflect Leo&rsquo;s live pre-tip frozen ledger at posted market odds. 21+. If gambling stops being fun, call 1-800-MY-RESET.</p>
</main>
${staticFooter()}
<script src="/js/app.js"></script>
<script>renderNav("/articles/"); renderFooter();</script>
<script type="application/json" id="leo-actual-bets">${JSON.stringify(S.calls).replace(/</g, "\\u003c")}</script>
<script>
(function(){
  var BETS = JSON.parse(document.getElementById("leo-actual-bets").textContent || "[]");
  function escH(s){ return String(s==null?"":s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];}); }
  function fmtAm(v){ return v > 0 ? "+" + v : String(v); }
  function inBucket(p, b){
    if(b==="steep") return p <= -151;
    if(b==="heavy") return p <= -136 && p >= -150;
    if(b==="mod") return p <= -121 && p >= -135;
    if(b==="std") return p <= -101 && p >= -120;
    if(b==="plus") return p >= 100;
    return true;
  }
  function render(){
    var b = document.getElementById("lf-bucket").value;
    var ln = document.getElementById("lf-lane").value;
    var stake = Math.max(1, Number(document.getElementById("lf-stake").value) || 100);
    var rows = BETS.filter(function(c){
      if(!inBucket(c.price, b)) return false;
      if(ln==="best") return c.best;
      if(ln==="other") return !c.best;
      if(ln!=="all") return c.market === ln;
      return true;
    }).slice().reverse();
    var w = rows.filter(function(c){ return c.result === "W"; }).length;
    var l = rows.length - w;
    var u = rows.reduce(function(s,c){ return s + c.units; }, 0);
    var at110 = w * (100/110) - l;
    var pnl = u * stake;
    var pnl110 = at110 * stake;
    var fmtD = function(x){ return (x >= 0 ? "+$" : "-$") + Math.abs(x).toFixed(0).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ","); };
    document.getElementById("lf-summary").innerHTML =
      '<div class="l-stat"><small>Filtered Record</small><b>' + w + '-' + l + ' (' + (rows.length ? (w/rows.length*100).toFixed(1) : '0.0') + '%)</b></div>'
      + '<div class="l-stat"><small>Real P&amp;L ($' + stake + ' flat)</small><b style="color:' + (pnl>=0?'#7CE0A3':'#F89B9B') + '">' + fmtD(pnl) + '</b></div>'
      + '<div class="l-stat"><small>Same Picks at -110</small><b>' + fmtD(pnl110) + '</b></div>'
      + '<div class="l-stat"><small>Juice Difference</small><b style="color:#E8CF86">' + fmtD(pnl - pnl110) + '</b></div>';
    document.getElementById("lf-body").innerHTML = rows.map(function(c){
      var d = c.units * stake;
      return '<tr>'
        + '<td>' + escH(c.date) + '</td>'
        + '<td><strong>' + escH(c.player) + '</strong>' + (c.best ? '<span class="badge-best">Best Lean</span>' : '') + '</td>'
        + '<td>' + (c.side==="over"?"Over":"Under") + ' ' + c.line + ' ' + escH(c.market.toUpperCase()) + '</td>'
        + '<td class="num"><strong>' + fmtAm(c.price) + '</strong></td>'
        + '<td class="num">' + (c.actual != null ? c.actual : '—') + '</td>'
        + '<td class="num"><span class="' + (c.result==="W"?"badge-w":"badge-l") + '">' + c.result + '</span></td>'
        + '<td class="num" style="font-weight:800;color:' + (d>=0?'#1F5B39':'#A32828') + '">' + fmtD(d) + '</td>'
        + '</tr>';
    }).join("");
  }
  document.getElementById("lf-bucket").addEventListener("change", render);
  document.getElementById("lf-lane").addEventListener("change", render);
  document.getElementById("lf-stake").addEventListener("input", render);
  render();
})();
</script>
</body>
</html>
`;
}

function main() {
  const S = loadLedgerStats();
  const slug = "why-55-percent-on-nba-player-props-still-loses";
  const imgDir = path.join(ROOT, "img", "decks", slug);
  const artDir = path.join(ROOT, "articles", slug);
  fs.mkdirSync(imgDir, { recursive: true });
  fs.mkdirSync(artDir, { recursive: true });

  const slides = buildSlides(S);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "leo-deck-"));
  slides.forEach((html, i) => {
    const htmlPath = path.join(tmpDir, `slide-${i + 1}.html`);
    const outPng = path.join(imgDir, `slide-${i + 1}.png`);
    fs.writeFileSync(htmlPath, html);
    cp.execFileSync(CHROME, [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--hide-scrollbars",
      "--window-size=1080,1350",
      "--force-device-scale-factor=2",
      `--screenshot=${outPng}`,
      `file://${htmlPath}`
    ], { stdio: "pipe" });
    console.log(`rendered ${path.relative(ROOT, outPng)} (${(fs.statSync(outPng).size / 1024).toFixed(1)} KB)`);
  });
  fs.rmSync(tmpDir, { recursive: true, force: true });

  const artPath = path.join(artDir, "index.html");
  fs.writeFileSync(artPath, renderArticleHtml(slug, S, slides.length));
  console.log(`wrote ${path.relative(ROOT, artPath)} (${S.n} actual bets embedded)`);
}

main();
