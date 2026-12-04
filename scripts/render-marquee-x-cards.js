#!/usr/bin/env node
/**
 * Render high-impact 1200x675 (16:9) First Light Twitter/X graphics for Week 13 marquee NFL games.
 * All numbers come strictly from Leo's frozen Week 13 matchup & games-lite files.
 *
 *   node scripts/render-marquee-x-cards.js
 *
 * Writes:
 *   img/share/x-week13-bengals-browns.png
 *   img/share/x-week13-jaguars-bears.png
 *   img/share/x-week13-panthers-vikings.png
 */
"use strict";
const fs = require("fs");
const path = require("path");
const http = require("http");

const ROOT = path.join(__dirname, "..");
const WOLF = (() => {
  try { return fs.readFileSync(path.join(ROOT, "brand/logos/ndh-icon-gold.svg"), "utf8").replace(/<\?xml[^>]*>/, ""); }
  catch (e) { return ""; }
})();
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const CSS = `*{box-sizing:border-box;margin:0;padding:0}
body{width:1200px;height:675px;overflow:hidden;font-family:Onest,Arial,sans-serif;color:#F5F0E8;
  background:radial-gradient(880px 520px at 1050px 660px,rgba(232,190,96,.32),rgba(201,168,76,.08) 45%,rgba(26,37,53,0) 70%),
  radial-gradient(640px 420px at 120px 110px,rgba(201,168,76,.14),rgba(26,37,53,0) 65%),
  linear-gradient(180deg,#121B29 0%,#1A2535 55%,#1F2C40 100%)}
.wrap{position:absolute;inset:0;padding:36px 52px 32px;display:flex;flex-direction:column}
.top{display:flex;align-items:center;justify-content:space-between}
.brand-wrap{display:flex;align-items:center;gap:12px}
.brand-wrap svg{width:40px;height:40px}
.brand{font-family:"EB Garamond",Georgia,serif;font-size:32px;font-weight:600;letter-spacing:.01em}
.brand small{font-family:Onest,Arial;font-size:13px;color:rgba(245,240,232,.62);letter-spacing:.14em;text-transform:uppercase;margin-left:10px;font-weight:800}
.pill-top{padding:7px 16px;border-radius:999px;font-size:14px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;background:rgba(201,168,76,.16);color:#E8CF86;border:1.5px solid rgba(201,168,76,.6)}
.pill-top.call{background:#C9A84C;color:#141D2B;border-color:#E8CF86}
.eye{margin-top:20px;color:#C9A84C;font-weight:800;font-size:16px;letter-spacing:.16em;text-transform:uppercase}
h1{font-family:"EB Garamond",Georgia,serif;font-weight:600;font-size:48px;line-height:1.05;margin-top:5px;color:#F5F0E8}
.match-row{display:grid;grid-template-columns:1fr 180px 1fr;align-items:center;gap:18px;margin-top:22px}
.team-box{background:rgba(245,240,232,.05);border:1px solid rgba(245,240,232,.14);border-radius:18px;padding:18px 20px;display:flex;align-items:center;gap:16px}
.team-box.fav{border-color:rgba(201,168,76,.75);background:rgba(201,168,76,.10)}
.team-box.right{flex-direction:row-reverse;text-align:right}
.logo{width:76px;height:76px;border-radius:50%;background:#F5F0E8;padding:8px;border:3px solid rgba(245,240,232,.85);flex:none;display:flex;align-items:center;justify-content:center}
.logo img{width:100%;height:100%;object-fit:contain}
.t-meta{flex:1;min-width:0}
.t-name{font-size:26px;font-weight:900;line-height:1.05}
.t-rec{font-size:15px;font-weight:700;color:#C9A84C;margin-top:3px}
.t-qb{font-size:15px;font-weight:700;color:#F5F0E8;margin-top:6px}
.t-stat{font-size:13px;color:rgba(245,240,232,.72);margin-top:2px;line-height:1.3}
.t-prob{font-size:40px;font-weight:900;line-height:1;letter-spacing:-.02em;white-space:nowrap}
.t-prob.lo{color:rgba(245,240,232,.52)}
.center-vs{text-align:center;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px}
.vs-tag{font-size:13px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:rgba(245,240,232,.55)}
.line-pill{width:100%;padding:9px 10px;border-radius:12px;background:rgba(245,240,232,.07);border:1px solid rgba(245,240,232,.16)}
.line-pill.gold{background:rgba(201,168,76,.18);border-color:#C9A84C}
.line-pill small{display:block;font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:rgba(245,240,232,.68)}
.line-pill.gold small{color:#E8CF86}
.line-pill b{display:block;font-size:21px;font-weight:900;margin-top:2px}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:20px}
.tile{background:rgba(245,240,232,.05);border:1px solid rgba(245,240,232,.14);border-radius:14px;padding:14px 16px}
.tile.accent{border-color:rgba(201,168,76,.65);background:rgba(201,168,76,.09)}
.tile .k{font-size:12px;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:#C9A84C}
.tile .v{font-size:23px;font-weight:900;margin-top:4px;line-height:1.15;color:#F5F0E8}
.tile .s{font-size:14px;color:rgba(245,240,232,.74);margin-top:4px;line-height:1.3}
.foot{margin-top:auto;padding-top:14px;border-top:1px solid rgba(245,240,232,.12);display:flex;justify-content:space-between;align-items:center;font-size:15px;color:rgba(245,240,232,.7)}
.foot b{color:#E8CF86;font-weight:800}
.bar{position:absolute;left:0;right:0;bottom:0;height:6px;background:linear-gradient(90deg,#9C7F33,#C9A84C,#E8CF86)}`;

function buildCard(cfg) {
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Onest:wght@500;700;800;900&family=EB+Garamond:wght@600&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body><div class="wrap">
  <div class="top">
    <div class="brand-wrap">${WOLF}<div class="brand">Leo<small>by New Dawn Horizon</small></div></div>
    <div class="pill-top${cfg.callPill ? " call" : ""}">${esc(cfg.badge)}</div>
  </div>
  <div class="eye">${esc(cfg.eyebrow)}</div>
  <h1>${esc(cfg.title)}</h1>
  <div class="match-row">
    <div class="team-box${cfg.favSide === "away" ? " fav" : ""}">
      <div class="logo"><img src="/img/nfl/${esc(cfg.away.code)}.png" alt=""></div>
      <div class="t-meta">
        <div class="t-name">${esc(cfg.away.name)}</div>
        <div class="t-rec">${esc(cfg.away.rec)}</div>
        <div class="t-qb">${esc(cfg.away.qb)}</div>
        <div class="t-stat">${esc(cfg.away.stat)}</div>
      </div>
      <div class="t-prob${cfg.favSide === "away" ? "" : " lo"}">${esc(cfg.away.prob)}</div>
    </div>
    <div class="center-vs">
      <div class="line-pill"><small>The Line</small><b>${esc(cfg.vegas)}</b></div>
      <div class="line-pill gold"><small>Leo Model</small><b>${esc(cfg.leo)}</b></div>
    </div>
    <div class="team-box right${cfg.favSide === "home" ? " fav" : ""}">
      <div class="logo"><img src="/img/nfl/${esc(cfg.home.code)}.png" alt=""></div>
      <div class="t-meta">
        <div class="t-name">${esc(cfg.home.name)}</div>
        <div class="t-rec">${esc(cfg.home.rec)}</div>
        <div class="t-qb">${esc(cfg.home.qb)}</div>
        <div class="t-stat">${esc(cfg.home.stat)}</div>
      </div>
      <div class="t-prob${cfg.favSide === "home" ? "" : " lo"}">${esc(cfg.home.prob)}</div>
    </div>
  </div>
  <div class="tiles">
    ${cfg.tiles.map(t => `<div class="tile${t.accent ? " accent" : ""}"><div class="k">${esc(t.k)}</div><div class="v">${esc(t.v)}</div><div class="s">${esc(t.s)}</div></div>`).join("")}
  </div>
  <div class="foot">
    <span>Full props, TD probabilities &amp; live grading: <b>${esc(cfg.url)}</b></span>
    <span>Set before kickoff · Graded in public</span>
  </div>
</div><div class="bar"></div></body></html>`;
}

const CARDS = [
  {
    file: "x-week13-bengals-browns.png",
    badge: "Official Leo Call · Bengals -7",
    callPill: true,
    eyebrow: "NFL Week 13 · Sun Dec 6 · 1:00 PM ET · Battle of Ohio",
    title: "Shedeur Sanders Starts vs. Joe Burrow",
    favSide: "away",
    vegas: "Bengals -7",
    leo: "Bengals by 7.4",
    away: { code: "CIN", name: "Bengals", rec: "8-3 · 28.8 PPG", qb: "Joe Burrow · QB 87", stat: "3,236 yds · 30 TD · 6 INT", prob: "74%" },
    home: { code: "CLE", name: "Browns", rec: "6-5 · allows 21.5 a game", qb: "Shedeur Sanders", stat: "299 yds · 2 TD · 0 INT (4 GP)", prob: "26%" },
    tiles: [
      { k: "Official Spread Call", v: "Bengals -7", s: "Leo has the Bengals 74.2% to win, by 7.4. Set Tuesday, graded Sunday.", accent: true },
      { k: "Top Anytime TDs", v: "Ja'Marr Chase 45%", s: "Chase Brown 41% · Quinshon Judkins 39% · Tee Higgins 32%" },
      { k: "Key Prop Projections", v: "Burrow 266 · Chase 77", s: "Higgins 67 rec yds · Judkins 59 rush yds · Leo total 44.6" }
    ],
    url: "ndhorizon.com/nfl/matchups/bengals-vs-browns/"
  },
  {
    file: "x-week13-jaguars-bears.png",
    badge: "Leo Flips the Favorite",
    callPill: false,
    eyebrow: "NFL Week 13 · Sun Dec 6 · 1:00 PM ET · Soldier Field",
    title: "Trevor Lawrence (8-3) at Caleb Williams (9-2)",
    favSide: "away",
    vegas: "Bears -3",
    leo: "Jaguars by 2.4",
    away: { code: "JAX", name: "Jaguars", rec: "8-3 · +0.82 TO/g", qb: "Trevor Lawrence", stat: "QB 77 · 2,843 yds · 22 TD · 7 INT", prob: "59.5%" },
    home: { code: "CHI", name: "Bears", rec: "9-2 · 3-Game Streak", qb: "Caleb Williams · QB 69", stat: "2,072 yds · 68.3% · 12 TD", prob: "40.5%" },
    tiles: [
      { k: "Leo vs. the Line", v: "Leo Has the Jaguars", s: "Line: Bears by 3. Jacksonville rates better on offense (67 to 55) and defense (63 to 52). Under 60%, no official call.", accent: true },
      { k: "Weather", v: "95% Rain at Soldier Field", s: "48°F, 13 mph wind. Leo's total 48.8, the line 44.5 (information only)." },
      { k: "Top Anytime TDs", v: "D'Andre Swift 57%", s: "6th best on Sunday · Bhayshul Tuten 47% · Parker Washington 42%" }
    ],
    url: "ndhorizon.com/nfl/matchups/bears-vs-jaguars/"
  },
  {
    file: "x-week13-panthers-vikings.png",
    badge: "Leo vs. the Line: 2.9 to 7",
    callPill: false,
    eyebrow: "NFL Week 13 · Sun Dec 6 · 4:25 PM ET · U.S. Bank Stadium",
    title: "Bryce Young's 3-Game Streak at Minnesota",
    favSide: "home",
    vegas: "Vikings -7",
    leo: "Vikings by 2.9",
    away: { code: "CAR", name: "Panthers", rec: "6-5 · 3-Game Streak", qb: "Bryce Young · QB 63", stat: "2,955 yds · 20 TD · 7 INT", prob: "45%" },
    home: { code: "MIN", name: "Vikings", rec: "8-3 · allows 15.9 a game", qb: "Kirk Cousins · 3 GP", stat: "628 yds · 3 TD · 3 INT", prob: "55%" },
    tiles: [
      { k: "Three Straight Wins", v: "Panthers on a Roll", s: "Beat the Buccaneers 38-20, Ravens 35-33, Saints 20-17. No official spread call: Leo is too far from the line.", accent: true },
      { k: "Top Anytime TD (#4 Sun)", v: "Chuba Hubbard 62%", s: "84 proj rush yds · Justin Jefferson 40% (64 rec) · McMillan 33% (63 rec)" },
      { k: "Referee (Since 2023)", v: "Ron Torbert", s: "Home teams 24-30 against the spread in his 54 games." }
    ],
    url: "ndhorizon.com/nfl/matchups/panthers-vs-vikings/"
  }
];

async function main() {
  const { chromium } = require("playwright");
  const pages = new Map(CARDS.map((c, i) => [`/x-${i}.html`, buildCard(c)]));
  const srv = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split("?")[0]);
    if (pages.has(p)) { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(pages.get(p)); }
    const file = path.join(ROOT, path.normalize(p).replace(/^(\.\.[\/\\])+/, ""));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": /\.svg$/.test(file) ? "image/svg+xml" : "image/png" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const b = await chromium.launch();
  try {
    const pg = await b.newPage({ viewport: { width: 1200, height: 675 }, deviceScaleFactor: 2 });
    const outDir = path.join(ROOT, "img/share");
    fs.mkdirSync(outDir, { recursive: true });
    for (let i = 0; i < CARDS.length; i++) {
      await pg.goto(`http://127.0.0.1:${srv.address().port}/x-${i}.html`, { waitUntil: "networkidle", timeout: 30000 }).catch(() => {});
      await pg.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
      const out = path.join(outDir, CARDS[i].file);
      await pg.screenshot({ path: out, type: "png" });
      console.log(`wrote ${out}`);
    }
  } finally {
    await b.close();
    srv.close();
  }
}

main().catch(e => { console.error(e); process.exit(1); });
