/**
 * Shared share-card (og:image, 1200x630) drawing in the First Light look, for scripts/render-share-cards.js.
 * Lynold, 2026-11-30: "I'm fucking tired of this preview ... I never want to see this same error again" (the plain
 * Leo card on X). Every page a Leo post links gets its own card; see render-share-cards.js for the list.
 *
 *   shell(innerHtml)            -> full HTML page for one card
 *   rowsHtml(rows)              -> ranked rows (rank, badge, name, meta, bar, big value), as on the touchdown card
 *   render(cards)               -> draws [{ out, html }] with one Chromium, JPEG (small files: the repo keeps them)
 *   patchHead(file, imageUrl)   -> points a page's og:image and twitter:image at the card
 */
"use strict";
const fs = require("fs");
const path = require("path");
const http = require("http");

const ROOT = path.join(__dirname, "..", "..");
const ORIGIN = "https://ndhorizon.com";
const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const WOLF = (() => { try { return fs.readFileSync(path.join(ROOT, "brand/logos/ndh-icon-gold.svg"), "utf8").replace(/<\?xml[^>]*>/, ""); } catch (e) { return ""; } })();

const CSS = `*{box-sizing:border-box;margin:0;padding:0}
body{width:1200px;height:630px;overflow:hidden;font-family:Onest,Arial,sans-serif;color:#F5F0E8;
 background:radial-gradient(900px 520px at 1030px 640px,rgba(232,190,96,.38),rgba(201,168,76,.10) 45%,rgba(26,37,53,0) 70%),linear-gradient(180deg,#141d2b 0%,#1A2535 60%,#212d40 100%)}
.wrap{position:absolute;inset:0;padding:46px 60px}
.top{display:flex;align-items:center;gap:14px}.top svg{width:46px;height:46px}
.brand{font-family:"EB Garamond",Georgia,serif;font-size:34px;font-weight:600}
.brand small{font-family:Onest,Arial;font-size:15px;color:rgba(245,240,232,.6);letter-spacing:.14em;text-transform:uppercase;margin-left:10px;font-weight:700}
.eye{margin-top:26px;color:#C9A84C;font-weight:800;font-size:19px;letter-spacing:.16em;text-transform:uppercase}
h1{font-family:"EB Garamond",Georgia,serif;font-weight:600;font-size:54px;line-height:1.02;margin-top:6px}
.list{position:absolute;left:60px;right:60px;top:236px}
.row{display:grid;grid-template-columns:34px 52px 470px 1fr 150px;align-items:center;column-gap:16px;height:56px;border-bottom:1px solid rgba(245,240,232,.10)}
.row:last-child{border-bottom:0}
.row.nobar{grid-template-columns:34px 52px 1fr 190px}
.rank{font-family:"EB Garamond",Georgia,serif;color:#C9A84C;font-size:32px;font-weight:600;text-align:center}
.badge{width:44px;height:44px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:13px;color:#fff;border:2px solid rgba(245,240,232,.85);overflow:hidden;background:#C9A84C}
.badge img{width:100%;height:100%;object-fit:contain;background:#F5F0E8;padding:5px}
.name{font-weight:800;font-size:25px;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.meta{font-size:15px;color:rgba(245,240,232,.62);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bar{height:10px;border-radius:5px;background:rgba(245,240,232,.12);overflow:hidden}
.bar span{display:block;height:100%;border-radius:5px;background:linear-gradient(90deg,#9c7f33,#C9A84C,#E8CF86)}
.val{font-size:34px;font-weight:900;text-align:right;white-space:nowrap}.val small{font-size:17px;font-weight:800;color:rgba(245,240,232,.7);margin-left:4px}
.foot{position:absolute;left:60px;right:60px;bottom:30px;display:flex;justify-content:space-between;align-items:center;font-size:17px;color:rgba(245,240,232,.7)}
.foot b{color:#F5F0E8;font-weight:800}
.line{position:absolute;left:0;right:0;bottom:0;height:6px;background:linear-gradient(90deg,#9c7f33,#C9A84C,#E8CF86)}
.tiles{position:absolute;left:60px;right:60px;top:250px;display:grid;gap:22px}
.tile{background:rgba(245,240,232,.06);border:1px solid rgba(201,168,76,.35);border-radius:18px;padding:22px 26px}
.tile .k{font-size:17px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#C9A84C}
.tile .v{font-size:58px;font-weight:900;margin-top:8px;line-height:1}.tile .s{font-size:18px;color:rgba(245,240,232,.7);margin-top:10px}
.vs{position:absolute;left:60px;right:60px;top:236px;display:grid;grid-template-columns:1fr 1fr;gap:28px}
.side{display:flex;align-items:center;gap:20px}.side.r{flex-direction:row-reverse;text-align:right}
.side .badge{width:96px;height:96px;font-size:24px;border-width:3px}
.side .tn{font-size:34px;font-weight:900;line-height:1.05}.side .tp{font-size:72px;font-weight:900;line-height:1;margin-top:6px}
.side .tp.lo{color:rgba(245,240,232,.55)}
.split{position:absolute;left:60px;right:60px;top:400px;height:16px;border-radius:8px;background:rgba(245,240,232,.14);overflow:hidden}
.split span{display:block;height:100%;background:linear-gradient(90deg,#9c7f33,#C9A84C,#E8CF86)}
.note{position:absolute;left:60px;right:60px;top:440px;font-size:26px;font-weight:700;color:#F5F0E8}.note em{font-style:normal;color:#C9A84C}`;

function shell(inner, foot) {
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Onest:wght@500;700;800;900&family=EB+Garamond:wght@500;600&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body><div class="wrap">
<div class="top">${WOLF}<div class="brand">Leo<small>by New Dawn Horizon</small></div></div>
${inner}
<div class="foot"><span><b>ndhorizon.com</b> · ${esc(foot && foot[0] || "set before the game, graded after")}</span><span>${esc(foot && foot[1] || "")}</span></div>
</div><div class="line"></div></body></html>`;
}

/** rows: [{ badge: {img?|text, color?}, name, meta, bar (0..1|null), value, unit }] */
function rowsHtml(rows) {
  return `<div class="list">${rows.map((r, i) => `<div class="row${r.bar == null ? " nobar" : ""}"><div class="rank">${i + 1}</div>${badge(r.badge)}
<div><div class="name">${esc(r.name)}</div><div class="meta">${esc(r.meta)}</div></div>
${r.bar == null ? "" : `<div class="bar"><span style="width:${Math.round(Math.max(0, Math.min(1, r.bar)) * 100)}%"></span></div>`}
<div class="val">${esc(r.value)}${r.unit ? `<small>${esc(r.unit)}</small>` : ""}</div></div>`).join("")}</div>`;
}
function badge(b) {
  if (!b) return `<div class="badge"></div>`;
  if (b.img) return `<div class="badge"><img src="${esc(b.img)}" alt=""></div>`;
  return `<div class="badge" style="background:#${esc(b.color || "C9A84C")}">${esc(b.text || "")}</div>`;
}

/** Draws every card with one Chromium, serving the repo for local images (team logos). */
async function render(cards) {
  if (!cards.length) return 0;
  const { chromium } = require("playwright");
  const pages = new Map(cards.map((c, i) => [`/card-${i}.html`, c.html]));
  const srv = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split("?")[0]);
    if (pages.has(p)) { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(pages.get(p)); }
    const file = path.join(ROOT, path.normalize(p).replace(/^(\.\.[\/\\])+/, ""));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": /\.svg$/.test(file) ? "image/svg+xml" : "image/png" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const b = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
  let n = 0;
  try {
    const pg = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    for (let i = 0; i < cards.length; i++) {
      try {
        await pg.goto(`http://127.0.0.1:${srv.address().port}/card-${i}.html`, { waitUntil: "networkidle", timeout: 30000 }).catch(() => {});
        await pg.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
        fs.mkdirSync(path.dirname(cards[i].out), { recursive: true });
        await pg.screenshot({ path: cards[i].out, type: "jpeg", quality: 84 });
        n++;
      } catch (e) { console.error(`share card ${cards[i].out}: ${e.message}`); }
    }
  } finally { await b.close(); srv.close(); }
  return n;
}

/** Point a page's og:image and twitter:image at the card (adds twitter:image when missing). */
function patchHead(file, image) {
  if (!fs.existsSync(file)) return false;
  const url = /^https?:/.test(image) ? image : ORIGIN + image;
  let s = fs.readFileSync(file, "utf8"); const before = s;
  if (/<meta property="og:image" content="/.test(s)) s = s.replace(/(<meta property="og:image" content=")[^"]*(")/, `$1${url}$2`);
  else s = s.replace(/<\/head>/, `<meta property="og:image" content="${url}">\n</head>`);
  if (/<meta name="twitter:image" content="/.test(s)) s = s.replace(/(<meta name="twitter:image" content=")[^"]*(")/, `$1${url}$2`);
  else s = s.replace(/<\/head>/, `<meta name="twitter:image" content="${url}">\n</head>`);
  if (!/<meta name="twitter:card"/.test(s)) s = s.replace(/<\/head>/, `<meta name="twitter:card" content="summary_large_image">\n</head>`);
  else s = s.replace(/(<meta name="twitter:card" content=")summary(")/, "$1summary_large_image$2");
  if (s !== before) fs.writeFileSync(file, s);
  return s !== before;
}

module.exports = { shell, rowsHtml, badge, render, patchHead, esc, ROOT, ORIGIN };
