#!/usr/bin/env node
/**
 * Share cards (og:image, 1200x630) for the Leo Trends pages: the NFL and NBA trends hubs and every NFL trend page.
 * Lynold, 2026-12-15 7:47pm, on the X reply to /nfl/trends/home-big-underdogs-7-or-more-outside-the-division-ats/
 * showing the plain Leo card: "i never want to see this general preview ever again".
 *
 *   node scripts/render-trend-share.js
 *
 * Reads data/trends/nfl-library.json and nba-library.json. A card's file name carries what it shows (record and the
 * week's fitting games), so a changed record is a new file and X fetches it fresh; an existing file is not redrawn.
 * Then points each page's og:image and twitter:image at its card. The trend page builders write the plain card, so
 * this runs right after them in trends-refresh.yml, and again in prerender-hubs.yml. Never fails the caller.
 */
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const SC = require("./lib/share-card");
const T = require("./lib/nfl-teams");

const ROOT = SC.ROOT, esc = SC.esc;
const readJson = f => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf8")); } catch (e) { return null; } };
const slug = (s) => s.toLowerCase().replace(/\(([^)]*)\)/g, "$1").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const rec = t => `${t.w}-${t.l}${t.p ? `-${t.p}` : ""}`;
const nick = c => { try { return T.nick(c) || c; } catch (e) { return c; } };
const day = d => { const s = String(d); const iso = s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : s;
  return new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }); };
const tiles = list => `<div class="tiles" style="grid-template-columns:repeat(${list.length},1fr)">${list.map(t => `<div class="tile"><div class="k">${esc(t.k)}</div><div class="v" style="${t.small ? "font-size:40px" : ""}">${esc(t.v)}</div><div class="s">${esc(t.s)}</div></div>`).join("")}</div>`;

const cards = [];   // { out, url, html, pages }
function add(file, html, pages) { cards.push({ out: path.join(ROOT, "img/share", file), url: `/img/share/${file}`, html, pages }); }

function nfl() {
  const L = readJson("data/trends/nfl-library.json");
  if (!L || !L.trends) return;
  const win = L.window || "last 10 regular seasons";
  for (const t of L.trends) {
    const s = slug(t.title + " ats");
    const page = `nfl/trends/${s}/index.html`;
    if (!fs.existsSync(path.join(ROOT, page))) continue;
    const up = t.upcoming || [];
    let week;
    if (up.length === 1) { const u = up[0]; week = { k: "This week", v: nick(u.team), s: `${u.spread > 0 ? "+" : ""}${u.spread} vs ${nick(u.opp)} · ${day(u.date)}`, small: nick(u.team).length > 9 }; }
    else if (up.length > 1) week = { k: "This week", v: `${up.length} games`, s: up.slice(0, 3).map(u => nick(u.team)).join(", "), small: false };
    else week = { k: "This week", v: "None yet", s: "no game fits so far", small: true };
    const list = [
      { k: "Against the spread", v: rec(t), s: `${t.units >= 0 ? "+" : ""}${(+t.units).toFixed(1)} units at -110`, small: rec(t).length >= 9 },
      { k: "Cover rate", v: `${t.pct}%`, s: `winning record in ${t.seasons_up} of ${t.seasons} seasons` },
      week
    ];
    const title = t.title.length > 46 ? `<h1 style="font-size:44px">${esc(t.title)}</h1>` : `<h1>${esc(t.title)}</h1>`;
    const inner = `<div class="eye">NFL trend · ${esc(win)}</div>${title}${tiles(list)}`;
    const key = `${rec(t)}-${up.map(u => u.gid).join("_") || "none"}`;
    const raw = `trend-nfl-${s}-${slug(key)}.jpg`;
    const file = raw.length > 180
      ? `trend-nfl-${s}-${slug(rec(t))}-${crypto.createHash("sha1").update(key).digest("hex").slice(0, 8)}.jpg`
      : raw;
    add(file, SC.shell(inner, ["past results, not a prediction", "Leo Trends"]), [page]);
  }
  // Hub: the three strongest trends by cover rate with at least one game this week, else overall.
  const pool = L.trends.filter(t => fs.existsSync(path.join(ROOT, `nfl/trends/${slug(t.title + " ats")}/index.html`)));
  const withUp = pool.filter(t => (t.upcoming || []).length);
  const top = (withUp.length >= 3 ? withUp : pool).slice().sort((a, b) => b.pct - a.pct).slice(0, 3);
  if (top.length) {
    const rows = top.map(t => ({ badge: { text: "ATS" }, name: t.title, meta: `${rec(t)} ATS · ${t.seasons_up} of ${t.seasons} seasons up${(t.upcoming || []).length ? ` · ${(t.upcoming || []).map(u => nick(u.team)).join(", ")} this week` : ""}`, bar: t.pct / 100, value: `${t.pct}%` }));
    const inner = `<div class="eye">NFL trends · ${esc(win)}</div><h1>Every trend, every game, backtested</h1>${SC.rowsHtml(rows)}`;
    add(`trends-nfl-hub-${slug(top.map(t => rec(t) + (t.upcoming || []).length).join("-"))}.jpg`, SC.shell(inner, ["past results, not a prediction", "build your own trend free"]), ["nfl/trends/index.html"]);
  }
}

function nba() {
  const L = readJson("data/trends/nba-library.json");
  if (!L || !L.trends || !fs.existsSync(path.join(ROOT, "nba/trends/index.html"))) return;
  const top = L.trends.filter(t => (t.n || t.w + t.l) >= 20).slice().sort((a, b) => b.pct - a.pct).slice(0, 3);
  if (!top.length) return;
  const rows = top.map(t => ({ badge: { text: (t.market || "ATS").toUpperCase().slice(0, 3) }, name: t.title, meta: `${rec(t)} · ${t.seasons_up} of ${t.seasons} seasons up${t.last10 ? ` · last 10: ${t.last10}` : ""}`, bar: t.pct / 100, value: `${t.pct}%` }));
  const inner = `<div class="eye">NBA trends · ${esc(L.window || "recent seasons")}</div><h1>Every trend, every game, backtested</h1>${SC.rowsHtml(rows)}`;
  add(`trends-nba-hub-${slug(top.map(rec).join("-"))}.jpg`, SC.shell(inner, ["past results, not a prediction", "Leo Trends"]), ["nba/trends/index.html"]);
}

async function main() {
  for (const f of [nfl, nba]) { try { f(); } catch (e) { console.error(`trend cards ${f.name}: ${e.message}`); } }
  const todo = cards.filter(c => !fs.existsSync(c.out));
  const drawn = await SC.render(todo);
  let patched = 0;
  for (const c of cards) {
    if (!fs.existsSync(c.out)) continue;
    for (const p of c.pages) if (SC.patchHead(path.join(ROOT, p), c.url)) patched++;
  }
  console.log(`trend cards: ${cards.length} pages, ${drawn} drawn, ${patched} heads patched`);
}
main().catch(e => console.error("trend cards: " + e.message));
