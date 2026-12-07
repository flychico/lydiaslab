#!/usr/bin/env node
/**
 * Share card (og:image, 1200x630) for the NFL picks page (/nfl/previews/): the five highest Leo win chances among
 * the NFL games still to play in the next 8 days, in the First Light look. The NFL side of scripts/render-nba-share.js.
 * Lynold, 2026-11-30, "Why" on the QB matchups post: its /nfl/previews/ link showed the site's plain default card,
 * because the NFL picks page never got the share card the NBA picks page got on Nov 28.
 *
 *   node scripts/render-nfl-share.js
 *
 * Reads data/nfl/picks-<date>.json for today and the next 8 days (ET), writes img/share/nfl-picks-<today>.png (a new
 * name each day so X fetches it fresh; x-links.js adds ?d=MMDD to /nfl/previews/ links for the same reason) and points
 * the og:image and twitter:image of /nfl/previews/ at it. Runs in prerender-hubs.yml after the prerender, which has
 * Chromium. Display only; never fails the caller.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const http = require("http");

const ROOT = path.join(__dirname, "..");
const ORIGIN = "https://ndhorizon.com";
const T = require("./lib/nfl-teams");
const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const WOLF = (() => { try { return fs.readFileSync(path.join(ROOT, "brand/logos/ndh-icon-gold.svg"), "utf8").replace(/<\?xml[^>]*>/, ""); } catch (e) { return ""; } })();
const iso = k => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + k * 864e5));
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return null; } };

/** UTC time of an ET wall clock date and "HH:MM" (handles EST and EDT). */
function etToUtc(date, hhmm) {
  const guess = new Date(`${date}T${hhmm || "13:00"}:00Z`);
  const shown = new Date(guess.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const asUtc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(guess.getTime() + (asUtc - shown));
}
const when = t => t.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).replace(",", "") + " ET";

function cardData() {
  const now = Date.now(), rows = [];
  for (let k = 0; k <= 8; k++) {
    const date = iso(k), games = readJson(path.join(ROOT, "data/nfl", `picks-${date}.json`));
    for (const g of Array.isArray(games) ? games : []) {
      if (!g || !g.pick || g.model_prob == null) continue;
      const t = etToUtc(g.date || date, g.kickoff);
      if (t.getTime() <= now) continue;
      const home = g.pick === g.home, opp = home ? g.away : g.home;
      rows.push({ t: g.pick, team: T.nick(g.pick), opp: T.nick(opp), at: home ? "vs" : "at", p: +g.model_prob, kick: when(t), week: String(g.week || "") });
    }
  }
  if (!rows.length) return null;
  const top = rows.sort((a, b) => b.p - a.p).slice(0, 5);
  const weeks = [...new Set(rows.map(r => r.week).filter(Boolean))].sort((a, b) => a - b);
  const today = iso(0);
  return { top, games: rows.length, weeks, image: `/img/share/nfl-picks-${today}.png` };
}

function html(d) {
  const rows = d.top.map((p, i) => `
  <div class="row">
    <div class="rank">${i + 1}</div>
    <img class="logo" src="/img/nfl/${encodeURIComponent(p.t)}.png" alt="">
    <div class="who"><div class="name">${esc(p.team)}</div><div class="meta">${esc(p.at)} ${esc(p.opp)} · ${esc(p.kick)}</div></div>
    <div class="bar"><span style="width:${Math.round(p.p * 100)}%"></span></div>
    <div class="pct">${Math.round(p.p * 100)}%</div>
  </div>`).join("");
  const wk = d.weeks.length > 1 ? `Weeks ${d.weeks.join(" and ")}` : d.weeks.length ? `Week ${d.weeks[0]}` : "This week";
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Onest:wght@500;700;800;900&family=EB+Garamond:wght@500;600&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{width:1200px;height:630px;overflow:hidden;font-family:Onest,Arial,sans-serif;color:#F5F0E8;
 background:radial-gradient(900px 520px at 1030px 640px,rgba(232,190,96,.38),rgba(201,168,76,.10) 45%,rgba(26,37,53,0) 70%),linear-gradient(180deg,#141d2b 0%,#1A2535 60%,#212d40 100%)}
.wrap{position:absolute;inset:0;padding:46px 60px}
.top{display:flex;align-items:center;gap:14px}
.top svg{width:46px;height:46px}
.brand{font-family:"EB Garamond",Georgia,serif;font-size:34px;font-weight:600;letter-spacing:.01em}
.brand small{font-family:Onest,Arial;font-size:15px;color:rgba(245,240,232,.6);letter-spacing:.14em;text-transform:uppercase;margin-left:10px;font-weight:700}
.eye{margin-top:26px;color:#C9A84C;font-weight:800;font-size:19px;letter-spacing:.16em;text-transform:uppercase}
h1{font-family:"EB Garamond",Georgia,serif;font-weight:600;font-size:54px;line-height:1.02;margin-top:6px}
.list{position:absolute;left:60px;right:60px;top:236px}
.row{display:grid;grid-template-columns:34px 52px 400px 1fr 96px;align-items:center;column-gap:16px;height:56px;border-bottom:1px solid rgba(245,240,232,.10)}
.row:last-child{border-bottom:0}
.rank{font-family:"EB Garamond",Georgia,serif;color:#C9A84C;font-size:32px;font-weight:600;text-align:center}
.logo{width:44px;height:44px;background:#F5F0E8;border-radius:50%;padding:5px}
.name{font-weight:800;font-size:25px;line-height:1.1}
.meta{font-size:15px;color:rgba(245,240,232,.62);margin-top:2px}
.bar{height:10px;border-radius:5px;background:rgba(245,240,232,.12);overflow:hidden}
.bar span{display:block;height:100%;border-radius:5px;background:linear-gradient(90deg,#9c7f33,#C9A84C,#E8CF86)}
.pct{font-size:36px;font-weight:900;text-align:right}
.foot{position:absolute;left:60px;right:60px;bottom:30px;display:flex;justify-content:space-between;align-items:center;font-size:17px;color:rgba(245,240,232,.7)}
.foot b{color:#F5F0E8;font-weight:800}
.line{position:absolute;left:0;right:0;bottom:0;height:6px;background:linear-gradient(90deg,#9c7f33,#C9A84C,#E8CF86)}
</style></head><body><div class="wrap">
<div class="top">${WOLF}<div class="brand">Leo<small>by New Dawn Horizon</small></div></div>
<div class="eye">NFL · ${esc(wk)} · ${d.games} game${d.games === 1 ? "" : "s"} to play</div>
<h1>Who Leo likes ${d.games === 1 ? "next" : "this week"}</h1>
<div class="list">${rows}</div>
<div class="foot"><span><b>ndhorizon.com</b> · every game's win chance, set before kickoff and graded after</span><span>Leo win chance</span></div>
</div><div class="line"></div></body></html>`;
}

/** Point a page's og:image and twitter:image at the card (adds twitter:image when missing). */
function patchHead(file, image) {
  if (!fs.existsSync(file)) return false;
  const url = ORIGIN + image;
  let s = fs.readFileSync(file, "utf8"); const before = s;
  s = s.replace(/(<meta property="og:image" content=")[^"]*(")/, `$1${url}$2`);
  if (/<meta name="twitter:image" content="/.test(s)) s = s.replace(/(<meta name="twitter:image" content=")[^"]*(")/, `$1${url}$2`);
  else s = s.replace(/(<meta name="twitter:card" content="summary_large_image">)/, `$1<meta name="twitter:image" content="${url}">`);
  if (s !== before) fs.writeFileSync(file, s);
  return s !== before;
}

async function main() {
  const d = cardData();
  if (!d) { console.log("nfl share: no NFL game left to play in the next 8 days"); return; }
  const out = path.join(ROOT, d.image.slice(1));
  const { chromium } = require("playwright");
  const page = html(d);
  const srv = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split("?")[0]);
    if (p === "/card.html") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(page); }
    const file = path.join(ROOT, path.normalize(p).replace(/^(\.\.[\/\\])+/, ""));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": "image/png" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const b = await chromium.launch();
  try {
    const pg = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    await pg.goto(`http://127.0.0.1:${srv.address().port}/card.html`, { waitUntil: "networkidle", timeout: 30000 }).catch(() => {});
    await pg.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await pg.screenshot({ path: out, type: "png" });
    console.log(`nfl share: wrote ${d.image}`);
  } finally { await b.close(); srv.close(); }
  if (patchHead(path.join(ROOT, "nfl/previews/index.html"), d.image)) console.log(`nfl share: /nfl/previews/ now shares ${d.image}`);
  // X first replies link /nfl/scoreboard/?d=MMDD#signup, so the scoreboard shares the same dated card (Lynold, 2026-12-07).
  if (patchHead(path.join(ROOT, "nfl/scoreboard/index.html"), d.image)) console.log(`nfl share: /nfl/scoreboard/ now shares ${d.image}`);
}
main().catch(e => { console.error("nfl share: " + e.message); });
