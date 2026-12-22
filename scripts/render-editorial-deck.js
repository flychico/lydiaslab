#!/usr/bin/env node
/**
 * First Light Editorial Carousel & Article Generator (Lynold, 2026-12-21).
 *
 * Builds both:
 *   1. Five print-quality 4:5 portrait PNGs (1080x1350 @ 2x) for X / Substack / LinkedIn
 *      under img/decks/<slug>/slide-1.png .. slide-5.png
 *   2. A matching First Light SEO article at articles/<slug>/index.html with all 5
 *      visual slides, full written breakdown, and links to Leo's live tools.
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

const SLIDE_CSS = `
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden;background:#FAF7F2;color:#1A2535;font-family:Georgia,"Times New Roman",serif;-webkit-font-smoothing:antialiased}
.page{width:1080px;height:1350px;padding:64px 72px 54px;display:flex;flex-direction:column;background:#FAF7F2;position:relative}
.top-rule{border-top:2px solid #1A2535;margin-bottom:26px}
.run-head{display:flex;justify-content:space-between;align-items:center;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:15px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#6E6659;margin-bottom:26px}
.sec-h{font-size:44px;font-weight:400;line-height:1.15;margin:0 0 18px;letter-spacing:-.01em}
.sec-h .num{color:#9B2C2C;font-style:italic;margin-right:10px}
.sub-it{font-size:25px;font-style:italic;color:#4E473D;margin:0 0 26px}
.hero-title{text-align:center;font-size:74px;font-weight:400;line-height:1.06;margin:12px 0 18px;letter-spacing:-.015em}
.hero-title em{color:#9B2C2C;font-style:italic}
.hero-sub{text-align:center;font-size:24px;font-style:italic;color:#4E473D;margin:0 0 28px}
.hr{border:0;border-top:1.5px solid #CFC6B7;margin:22px 0}
.hr-dark{border:0;border-top:2px solid #1A2535;margin:22px 0}
.dropcap-p{font-size:23px;line-height:1.55;margin:0 0 18px;color:#262C36}
.dropcap{float:left;font-size:84px;line-height:.82;padding:6px 14px 0 0;font-weight:700;color:#1A2535}
.two-col{display:grid;grid-template-columns:1fr 1fr;gap:0;margin:14px 0}
.col-l{padding-right:34px;border-right:1.5px solid #CFC6B7}
.col-r{padding-left:34px}
.col-h{font-size:29px;font-weight:400;margin:0 0 12px;letter-spacing:.01em}
.col-h .num{color:#9B2C2C;font-style:italic;margin-right:6px}
.body-p{font-size:22px;line-height:1.52;margin:0 0 14px;color:#2B313B}
.kicker{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:14px;font-weight:800;letter-spacing:.15em;text-transform:uppercase;color:#9B2C2C;margin:0 0 10px}
.kicker.gold{color:#8E6B1E}
.comp-tbl{width:100%;border-collapse:collapse;margin:12px 0 6px}
.comp-tbl th{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:13px;font-weight:800;letter-spacing:.13em;text-transform:uppercase;color:#6E6659;padding:10px 4px;border-top:2px solid #1A2535;border-bottom:1.5px solid #CFC6B7;text-align:left}
.comp-tbl th.r,.comp-tbl td.r{text-align:right}
.comp-tbl td{padding:11px 4px;font-size:21px;border-bottom:1px solid #DFD7C8;font-variant-numeric:tabular-nums}
.comp-tbl tr.bad td{color:#9B2C2C;font-style:italic}
.comp-tbl tr.good td{color:#1F5B39;font-weight:700}
.big-pair{display:flex;justify-content:space-between;align-items:baseline;padding:12px 0;border-bottom:1px solid #DFD7C8}
.big-pair span{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:14px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#6E6659}
.big-pair b{font-size:40px;font-weight:400;font-variant-numeric:tabular-nums}
.big-pair.bad b{color:#9B2C2C;font-style:italic}
.big-pair.good b{color:#1F5B39}
.cap-it{text-align:center;font-size:19px;font-style:italic;color:#5A5348;margin:12px 0 0}
.callout-center{text-align:center;font-size:31px;font-weight:700;font-style:italic;line-height:1.3;margin:20px 0 10px;color:#1A2535}
.callout-sub{text-align:center;font-size:21px;line-height:1.45;color:#4E473D;margin:0 auto;max-width:780px}
.rule-box{margin-top:auto;padding-top:18px;border-top:2px solid #1A2535;border-bottom:2px solid #1A2535;padding-bottom:18px;text-align:center}
.rule-box .rlab{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:13px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:#9B2C2C;margin-bottom:8px}
.rule-box .rtxt{font-size:26px;font-weight:700;font-style:italic;line-height:1.32;color:#1A2535}
.foot{margin-top:18px;display:flex;flex-direction:column;gap:8px}
.foot-note{text-align:center;font-size:15px;font-style:italic;color:#6E6659}
.foot-brand{display:flex;justify-content:flex-end;align-items:center;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:14px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#6E6659}
.chart-wrap{margin:12px 0 6px}
.bar-row{display:grid;grid-template-columns:230px 1fr;gap:16px;align-items:center;margin-bottom:16px}
.bar-lab{text-align:right}
.bar-lab b{display:block;font-size:22px;font-weight:700;color:#1A2535}
.bar-lab small{display:block;font-size:15px;font-style:italic;color:#6E6659}
.bar-area{position:relative;height:44px;display:flex;align-items:center}
.bar-zero{position:absolute;top:-10px;bottom:-10px;width:2px;background:#1A2535;z-index:2}
.bar-rect{position:absolute;height:36px;display:flex;align-items:center}
.bar-rect.pos{background:#1A2535}
.bar-rect.pos.gold{background:#C9A84C}
.bar-rect.pos.green{background:#1F5B39}
.bar-rect.pos.outline{background:#FAF7F2;border:2px solid #1A2535}
.bar-rect.neg{background:repeating-linear-gradient(-45deg,#FAF7F2,#FAF7F2 6px,#D9A6A6 6px,#D9A6A6 9px);border:2px solid #9B2C2C}
.bar-val{position:absolute;font-size:22px;font-style:italic;font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums}
.bar-val.pos{color:#1A2535}
.bar-val.neg{color:#9B2C2C}
.huge-num{font-size:88px;font-weight:400;line-height:1;color:#9B2C2C;margin:0 0 14px;font-variant-numeric:tabular-nums}
.huge-num.green{color:#1F5B39}
.step-grid{display:grid;grid-template-columns:1fr 1fr;gap:28px 44px;margin:18px 0}
.step-item h3{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:17px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;margin:0 0 8px;color:#1A2535}
.step-item h3 .sn{font-family:Georgia,serif;font-size:24px;font-style:italic;color:#9B2C2C;margin-right:8px}
.step-item p{font-size:20px;line-height:1.48;margin:0;color:#2B313B}
.end-lockup{text-align:center;margin-top:22px}
.end-lockup .b1{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:17px;font-weight:800;letter-spacing:.22em;text-transform:uppercase;color:#1A2535}
.end-lockup .b2{font-size:18px;color:#5A5348;margin-top:4px}
`;

function slideShell(inner, { num, total, runningTitle, footnote }) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><style>${SLIDE_CSS}</style></head><body>
<div class="page">
  ${num === 1 ? '<div class="top-rule"></div>' : `<div class="run-head"><span>${esc(runningTitle)}</span><span>LEO BY ND HORIZON</span></div>`}
  ${inner}
  <div class="foot">
    ${footnote ? `<div class="foot-note">${esc(footnote)}</div>` : ""}
    <div class="foot-brand">LEO BY ND HORIZON &nbsp;|&nbsp; ndhorizon.com &nbsp;|&nbsp; ${num} / ${total}</div>
  </div>
</div>
</body></html>`;
}

function renderDivergingBars(rows, { minVal, maxVal }) {
  const padMin = minVal * 1.32;
  const padMax = maxVal * 1.32;
  const span = padMax - padMin;
  const zeroPct = ((0 - padMin) / span) * 100;
  return `<div class="chart-wrap">${rows.map(r => {
    const isPos = r.val >= 0;
    const wPct = Math.max(1.5, (Math.abs(r.val) / span) * 100);
    const leftPct = isPos ? zeroPct : (zeroPct - wPct);
    const labelStyle = isPos
      ? `left:${(leftPct + wPct + 1.8).toFixed(1)}%`
      : `right:${(100 - leftPct + 1.8).toFixed(1)}%;text-align:right`;
    return `<div class="bar-row">
      <div class="bar-lab"><b>${esc(r.label)}</b><small>${esc(r.sub)}</small></div>
      <div class="bar-area">
        <div class="bar-zero" style="left:${zeroPct.toFixed(1)}%"></div>
        <div class="bar-rect ${isPos ? ("pos " + (r.cls || "")) : "neg"}" style="left:${leftPct.toFixed(1)}%;width:${wPct.toFixed(1)}%"></div>
        <span class="bar-val ${isPos ? "pos" : "neg"}" style="${labelStyle}">${esc(r.valTxt)}</span>
      </div>
    </div>`;
  }).join("")}</div>`;
}

function buildDeckSlides() {
  // Real verified live data from data/nba/prop-picks/record.json (Dec 16 - Dec 21, 2026, n = 209 graded leans)
  const running = "WHY 55.5% ON NBA PLAYER PROPS STILL LOSES";
  const slides = [];

  // Slide 1: Cover
  slides.push(slideShell(`
    <h1 class="hero-title">Why 55.5% on<br>NBA Player Props<br><em>Still Loses</em></h1>
    <p class="hero-sub">What 209 live graded Leo leans reveal about prop juice and market selection.</p>
    <hr class="hr-dark">
    <p class="dropcap-p"><span class="dropcap">M</span>ost sports bettors assume that hitting 55% of their picks guarantees a profit. On standard -110 game spreads, it does. On NBA player props, it often does not.</p>
    <p class="body-p" style="margin-bottom:20px">Two forces quietly decide whether a prop strategy wins or bleeds:</p>
    <div class="two-col">
      <div class="col-l">
        <h2 class="col-h"><span class="num">01</span> The Prop Juice Tax</h2>
        <p class="body-p">Leo's first 209 graded NBA leans hit <strong>116-93 (55.5%)</strong>. At -110 odds, that record pays <strong>+12.45 units</strong>.</p>
        <p class="body-p">At the real average prop price (-131), the exact same 116-93 record finished <strong>-5.35 units</strong>.</p>
        <div class="kicker" style="text-align:center;margin-top:14px">SAME 116-93 RECORD</div>
        <div class="big-pair good"><span>AT -110 ODDS</span><b>+12.45u</b></div>
        <div class="big-pair bad"><span>AT REAL PROP ODDS</span><b>-5.35u</b></div>
        <p class="cap-it">Same picks. 17.80 units lost to juice.</p>
      </div>
      <div class="col-r">
        <h2 class="col-h"><span class="num">02</span> Market Selection</h2>
        <p class="body-p">Not all player prop lanes behave the same. Inside those exact 209 leans, three core lanes crushed the juice barrier.</p>
        <p class="body-p">Five other lanes dragged the entire board underwater.</p>
        <div class="kicker" style="text-align:center;margin-top:14px">LIVE LEO SPLIT (209 LEANS)</div>
        <div class="big-pair good"><span>BEST LEANS (3 LANES)</span><b>+18.58u</b></div>
        <div class="big-pair bad"><span>OTHER 5 LANES</span><b>-23.93u</b></div>
        <p class="cap-it">Same model. Different markets.</p>
      </div>
    </div>
    <hr class="hr-dark">
    <p class="callout-center">Winning more than half your player props is not enough.</p>
    <p class="callout-sub">This guide breaks down the real math behind Leo's first 209 graded NBA player prop leans, how juice erases a 55.5% hit rate, and which lanes actually clear the bar.</p>
  `, { num: 1, total: 5, runningTitle: running, footnote: "Real live-graded Leo NBA player prop leans, Dec 16 to Dec 21, 2026 (n = 209, 1u flat at posted odds)." }));

  // Slide 2: The Price Tax
  slides.push(slideShell(`
    <h2 class="sec-h"><span class="num">01</span> The Prop Juice Tax</h2>
    <div class="two-col" style="margin-bottom:10px">
      <div class="col-l">
        <p class="body-p">Game spreads sit near -110 (52.4% break-even). Player prop markets routinely price the sharp side between -125 and -155.</p>
        <p class="body-p">Across Leo's 209 graded NBA leans, the average posted price was <strong>-131</strong>, which demands a <strong>56.7%</strong> win rate just to break even.</p>
        <p class="body-p">Leo hit 55.5% and still lost 5.35 units.</p>
      </div>
      <div class="col-r">
        <div class="kicker">BREAK-EVEN WIN RATE BY PRICE</div>
        <table class="comp-tbl">
          <thead><tr><th>American Odds</th><th class="r">Break-Even</th></tr></thead>
          <tbody>
            <tr><td>-110 (spread standard)</td><td class="r">52.38%</td></tr>
            <tr><td>-120</td><td class="r">54.55%</td></tr>
            <tr><td>-131 (Leo 209-lean avg)</td><td class="r"><strong>56.71%</strong></td></tr>
            <tr class="bad"><td>-145</td><td class="r">59.18%</td></tr>
            <tr class="bad"><td>-160</td><td class="r">61.54%</td></tr>
          </tbody>
        </table>
      </div>
    </div>
    <hr class="hr">
    <div class="kicker">LEO'S ACTUAL 116-93 RECORD (55.5%) PRICED FOUR WAYS ($100 FLAT)</div>
    <p class="body-p" style="margin-bottom:18px">Holding the exact same 116 wins and 93 losses fixed, here is how profit swings purely from the price paid:</p>
    ${renderDivergingBars([
      { label: "-110", sub: "52.38% break-even", val: 1245, valTxt: "+$1,245", cls: "" },
      { label: "-120", sub: "54.55% break-even", val: 367, valTxt: "+$367", cls: "outline" },
      { label: "-131 (Actual)", sub: "56.71% break-even", val: -535, valTxt: "-$535" },
      { label: "-145", sub: "59.18% break-even", val: -1300, valTxt: "-$1,300" }
    ], { minVal: -1600, maxVal: 1700 })}
    <hr class="hr">
    <div class="two-col" style="margin:6px 0">
      <div class="col-l"><p class="body-p" style="margin:0">At -110, 116-93 is a <strong>+$1,245</strong> run. At -131 average prop juice, that exact same record becomes <strong>-$535</strong>.</p></div>
      <div class="col-r"><p class="body-p" style="margin:0;font-style:italic">The predictions did not break.<br><strong style="color:#9B2C2C;font-style:normal">The price bar was higher.</strong></p></div>
    </div>
    <div class="rule-box">
      <div class="rlab">RULE</div>
      <div class="rtxt">On player props, 55% is not a winning hit rate unless you beat the juice.</div>
    </div>
  `, { num: 2, total: 5, runningTitle: running, footnote: "Source: data/nba/prop-picks/record.json (Dec 16 to Dec 21, 2026). Illustrative $100 flat stake per lean." }));

  // Slide 3: Real Market Split (Best Leans vs The Drag)
  slides.push(slideShell(`
    <h2 class="sec-h"><span class="num">02</span> Where the Edge Actually Lives</h2>
    <p class="sub-it">Inside Leo's 209 graded NBA leans, three lanes cleared 70% while five others lagged.</p>
    ${renderDivergingBars([
      { label: "Rebounds Unders", sub: "29-14 (67.4%)", val: 6.61, valTxt: "+6.61u", cls: "green" },
      { label: "PRA Overs", sub: "15-6 (71.4%)", val: 6.46, valTxt: "+6.46u", cls: "green" },
      { label: "Assists Unders", sub: "14-4 (77.8%)", val: 5.51, valTxt: "+5.51u", cls: "green" },
      { label: "Points Unders", sub: "8-5 (61.5%)", val: 1.69, valTxt: "+1.69u", cls: "outline" },
      { label: "Rebounds Overs", sub: "10-9 (52.6%)", val: -1.66, valTxt: "-1.66u" },
      { label: "Assists Overs", sub: "17-17 (50.0%)", val: -5.16, valTxt: "-5.16u" },
      { label: "PRA Unders", sub: "6-12 (33.3%)", val: -7.02, valTxt: "-7.02u" },
      { label: "Points Overs", sub: "17-26 (39.5%)", val: -11.78, valTxt: "-11.78u" }
    ], { minVal: -14, maxVal: 10 })}
    <hr class="hr">
    <div class="two-col" style="margin:4px 0">
      <div class="col-l"><p class="body-p" style="margin:0">Notice <strong>Assists Overs (17-17)</strong>: a dead-even 50.0% record still lost <strong>-5.16 units</strong> purely from prop juice.</p></div>
      <div class="col-r"><p class="body-p" style="margin:0">Meanwhile <strong>Best Leans</strong> (REB Unders, AST Unders, PRA Overs) went <strong>58-24 (70.7%, +18.58u)</strong>.</p></div>
    </div>
    <div class="rule-box">
      <div class="rlab">RULE</div>
      <div class="rtxt">Grade every market and side separately. Blending strong lanes with weak ones hides the signal.</div>
    </div>
  `, { num: 3, total: 5, runningTitle: running, footnote: "All 209 graded NBA player leans from Dec 16 to Dec 21, 2026. Graded 1u flat at locked pre-tip odds." }));

  // Slide 4: Why Minutes & Timing Decide Props
  slides.push(slideShell(`
    <h2 class="sec-h"><span class="num">03</span> How Small Leaks Compound</h2>
    <div class="two-col" style="margin-bottom:14px">
      <div class="col-l">
        <p class="body-p">Across 209 leans, paying -131 instead of -110 cost <strong>17.80 units</strong>. Playing low-minute bench roles and unconfirmed morning lines adds a second invisible tax.</p>
      </div>
      <div class="col-r">
        <p class="body-p">That is why Leo tracks every lean publicly in two buckets: the full slate and the focused Best Leans lanes.</p>
      </div>
    </div>
    <div class="kicker">LIVE GRADED COMPARISON (DEC 16 TO DEC 21, 2026)</div>
    <table class="comp-tbl" style="margin-bottom:20px">
      <thead><tr><th>Bucket</th><th class="r">Record</th><th class="r">Win %</th><th class="r">Units (1u flat)</th></tr></thead>
      <tbody>
        <tr class="good"><td>Leo Best Leans (REB U / AST U / PRA O)</td><td class="r">58-24</td><td class="r">70.7%</td><td class="r">+18.58u</td></tr>
        <tr><td>All 209 NBA Leans (Full Board)</td><td class="r">116-93</td><td class="r">55.5%</td><td class="r">-5.35u</td></tr>
        <tr class="bad"><td>Non-Focus Lanes (Other 5)</td><td class="r">58-69</td><td class="r">45.7%</td><td class="r">-23.93u</td></tr>
      </tbody>
    </table>
    <div class="two-col" style="align-items:center;margin-top:16px">
      <div class="col-l">
        <div class="kicker">THE GAP INSIDE ONE MODEL</div>
        <div class="huge-num green">+18.58u</div>
        <p class="body-p" style="margin:0">Real profit on Leo's 3 Best Lean lanes across 82 graded plays (70.7% win rate), overcoming -130+ prop juice by more than 14 percentage points.</p>
      </div>
      <div class="col-r">
        <div class="kicker">THE JUICE TAX ON 209 PLAYS</div>
        <div class="huge-num">17.80u</div>
        <p class="body-p" style="margin:0">The exact difference between grading Leo's 116-93 record at -110 (+12.45u) versus real posted prop odds (-5.35u).</p>
      </div>
    </div>
    <div class="rule-box">
      <div class="rlab">RULE</div>
      <div class="rtxt">In high-juice prop markets, selectivity beats volume every single night.</div>
    </div>
  `, { num: 4, total: 5, runningTitle: running, footnote: "Real graded ledger: ndhorizon.com/nba/leans/ (every win and miss published in full)." }));

  // Slide 5: 6 Rules to Stop Paying the Prop Tax
  slides.push(slideShell(`
    <h2 class="sec-h"><span class="num">04</span> How Leo Filters Player Props</h2>
    <p class="body-p" style="margin-bottom:22px">You cannot control shooting variance on any single night. You can control which roles, prices, and injury windows you accept.</p>
    <div class="step-grid">
      <div class="step-item">
        <h3><span class="sn">01</span> Cap the Price</h3>
        <p>Leo skips leans priced worse than -165. Above -165 you need 62.3%+ just to break even before any variance.</p>
      </div>
      <div class="step-item">
        <h3><span class="sn">02</span> Require 20+ Projected Minutes</h3>
        <p>Bench players in 12 to 18 minute roles can disappear in one foul-trouble quarter. Leo enforces a 20+ minute floor.</p>
      </div>
      <div class="step-item">
        <h3><span class="sn">03</span> Wait for the 5 PM Injury Report</h3>
        <p>Morning lines move fast when stars sit. Leo re-reads evening games after the 5:00 PM ET report before locking.</p>
      </div>
      <div class="step-item">
        <h3><span class="sn">04</span> Block Overs on Listed Players</h3>
        <p>Even if a player is later cleared, Leo never takes an Over on anyone who appeared on that day's injury report.</p>
      </div>
      <div class="step-item">
        <h3><span class="sn">05</span> Prioritize High-Hit Lanes</h3>
        <p>Rebounds unders, assists unders, and PRA overs sit at the top of every game card because they clear the juice bar.</p>
      </div>
      <div class="step-item">
        <h3><span class="sn">06</span> Grade Every Call in Public</h3>
        <p>Wins, misses, prices, and timestamps stay on the ledger. Tracking only win rate hides the true cost of juice.</p>
      </div>
    </div>
    <hr class="hr-dark">
    <div class="kicker" style="text-align:center">THE SHORT VERSION</div>
    <p class="callout-sub" style="margin-bottom:14px">Hitting 55% on player props is not enough if you pay -135 every night.<br>Respect the price tax, stick to high-conviction lanes, and wait for final injury news.</p>
    <hr class="hr">
    <p class="callout-center" style="margin:10px 0 6px">Finding an edge is one challenge.<br><span style="color:#9B2C2C">Beating the juice is another.</span></p>
    <div class="end-lockup">
      <div class="b1">LEO BY NEW DAWN HORIZON</div>
      <div class="b2">Live NBA Leans &amp; Free EV Calculator &middot; ndhorizon.com/nba/leans/</div>
    </div>
  `, { num: 5, total: 5, runningTitle: running, footnote: "Analysis and education only, not betting advice. Full transparent log at ndhorizon.com/nba/leans/." }));

  return slides;
}

function renderArticleHtml(slug, slideCount) {
  const url = `/articles/${slug}/`;
  const title = "Why 55.5% on NBA Player Props Still Loses: The Prop Juice Tax | Leo by ND Horizon";
  const desc = "What 209 live graded Leo NBA player prop leans reveal about prop juice (-131 avg vs -110), why 116-93 lost 5.35 units, and how Best Leans went 58-24 (+18.58u).";
  const imgs = Array.from({ length: slideCount }, (_, i) => `/img/decks/${slug}/slide-${i + 1}.png`);
  const ld = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: "Why 55.5% on NBA Player Props Still Loses: The Prop Juice Tax",
    description: desc,
    url: ORIGIN + url,
    image: ORIGIN + imgs[0],
    datePublished: "2026-12-21",
    dateModified: "2026-12-21",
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
.art-shell{max-width:860px;margin:0 auto;padding:24px 16px 56px}
.art-kicker{font-size:.76rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#8E6B1E;margin:0 0 8px}
.art-h1{font-family:Georgia,serif;font-size:clamp(1.85rem,4vw,2.65rem);line-height:1.12;margin:0 0 12px;color:#1A2535}
.art-dek{font-size:1.05rem;line-height:1.55;color:var(--text-dim);margin:0 0 18px}
.art-meta{font-size:.82rem;color:var(--text-dim);padding-bottom:16px;border-bottom:1px solid var(--border);margin-bottom:22px}
.deck-grid{display:grid;gap:22px;margin:20px 0 28px}
.deck-card{background:#FAF7F2;border:1px solid var(--border);border-radius:16px;overflow:hidden;box-shadow:0 8px 24px rgba(26,37,53,.09)}
.deck-card img{display:block;width:100%;height:auto}
.deck-cap{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;background:#fff;border-top:1px solid var(--border);font-size:.8rem;color:var(--text-dim)}
.deck-cap a{font-weight:800;color:#1A2535;text-decoration:none}
.art-cta{background:#1A2535;color:#F5F0E8;border-radius:16px;padding:20px;border-top:4px solid #C9A84C;margin:24px 0}
.art-cta h2{margin:0 0 8px;color:#F5F0E8;font-size:1.2rem}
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
  <p class="art-kicker"><a href="/articles/" style="color:inherit;text-decoration:none">Leo Research</a> &middot; Visual Guide &middot; 209 Graded NBA Leans</p>
  <h1 class="art-h1">Why 55.5% on NBA Player Props Still Loses</h1>
  <p class="art-dek">Across Leo&rsquo;s first 209 live-graded NBA player prop leans (Dec 16 to Dec 21, 2026), the board went <strong>116-93 (55.5%)</strong> yet finished <strong>-5.35 units</strong>. Here is the exact math behind the prop juice tax and why Leo&rsquo;s three Best Lean lanes went <strong>58-24 (70.7%, +18.58u)</strong> inside the same model.</p>
  <p class="art-meta">By Leo Research Desk, New Dawn Horizon &middot; Published December 21, 2026 &middot; Source: <a href="/nba/leans/">Live NBA Lean Tracker</a></p>

  <section class="deck-grid" aria-label="5-part visual guide">
    ${imgs.map((src, i) => `<figure class="deck-card" style="margin:0">
      <img src="${esc(src)}" alt="Slide ${i + 1} of 5: Why 55.5% on NBA Player Props Still Loses" width="1080" height="1350" loading="${i === 0 ? "eager" : "lazy"}">
      <figcaption class="deck-cap"><span>Slide ${i + 1} of ${imgs.length}</span><a href="${esc(src)}" download="leo-nba-prop-juice-slide-${i + 1}.png">Download PNG &darr;</a></figcaption>
    </figure>`).join("\n")}
  </section>

  <section class="art-cta">
    <h2>Run the numbers on tonight&rsquo;s NBA props</h2>
    <p>Every Leo lean is tracked publicly with locked pre-tip lines, posted prices, and next-morning grades. Test any prop price against Leo&rsquo;s projection or inspect tonight&rsquo;s Best Leans.</p>
    <div class="art-links">
      <a href="/nba/leans/">NBA Lean Tracker &rarr;</a>
      <a href="/nba/tools/player-props/" class="sec">NBA Player Props Workbench</a>
      <a href="/tools/ev-calculator/" class="sec">Free EV &amp; Break-Even Calculator</a>
      <a href="/nba/predictions/" class="sec">NBA Matchup Analyzer</a>
    </div>
  </section>

  ${SIGNUP.box("night")}
  <p class="data-note" style="margin-top:18px">Analysis and education only, not betting advice. All records reflect Leo&rsquo;s live pre-tip frozen ledger at 1 unit flat. 21+. If gambling stops being fun, call 1-800-MY-RESET.</p>
</main>
${staticFooter()}
<script src="/js/app.js"></script>
<script>renderNav("/articles/"); renderFooter();</script>
</body>
</html>
`;
}

function main() {
  const slug = "why-55-percent-on-nba-player-props-still-loses";
  const imgDir = path.join(ROOT, "img", "decks", slug);
  const artDir = path.join(ROOT, "articles", slug);
  fs.mkdirSync(imgDir, { recursive: true });
  fs.mkdirSync(artDir, { recursive: true });

  const slides = buildDeckSlides();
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
  fs.writeFileSync(artPath, renderArticleHtml(slug, slides.length));
  console.log(`wrote ${path.relative(ROOT, artPath)}`);
}

main();
