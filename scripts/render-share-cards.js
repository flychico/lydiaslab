#!/usr/bin/env node
/**
 * One share card (og:image) for every page a Leo post links, so X never shows the plain Leo card again.
 * Lynold, 2026-11-30 11pm: "I'm fucking tired of this preview" / "I never want to see this same error again".
 * The picks pages (render-nba-share.js, render-nfl-share.js) and the touchdown pages (render-td-share.js) already had
 * cards; this adds the rest:
 *   /nba/tools/player-props/   tonight's Official Prop Calls, then Leo's top points projections
 *   /nba/results/, /nfl/results/   the public record (graded records as they stand, units included)
 *   /parlay/                   the newest Leo Parlay and its record
 *   NBA game pages             today and tomorrow: both teams' win chances, the pick or Leo's margin, the final once in
 *   NFL game pages             yesterday to 8 days out: both teams' win chances and Leo's margin
 *   /nfl/week/, /nfl/tools/player-props/   reuse the NFL picks card and the touchdown card
 * X keeps the card it first saw for an address, so scripts/lib/x-links.js adds ?d=MMDD to the daily pages' links.
 *
 *   node scripts/render-share-cards.js
 *
 * Writes img/share/*.jpg (a card is redrawn only when what it shows changes: data/share-cards.json keeps a hash) and
 * patches each page's og:image and twitter:image. Runs in prerender-hubs.yml after the prerender. Display only; never
 * fails the caller.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const SC = require("./lib/share-card");
const NU = require("./lib/nba-urls");
const NFU = require("./lib/nfl-urls");
const T = require("./lib/nfl-teams");

const ROOT = SC.ROOT, esc = SC.esc;
let COLOR = {}; try { COLOR = require("./lib/nba-card-email").COLOR || {}; } catch (e) { /* plain */ }
const readJson = f => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf8")); } catch (e) { return null; } };
const iso = k => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + k * 864e5));
const TODAY = iso(0);
const dayLabel = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const timeET = t => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
const pct = p => `${Math.round(p * 100)}%`;
const units = u => `${u >= 0 ? "+" : ""}${(+u).toFixed(2)}u`;
const am = p => p == null || p === "" ? "" : (+p > 0 ? `+${+p}` : `${+p}`);
const nbaBadge = c => ({ text: c, color: COLOR[c] });
const nflBadge = c => fs.existsSync(path.join(ROOT, "img/nfl", `${c}.png`)) ? { img: `/img/nfl/${c}.png` } : { text: c };

function etToUtc(date, hhmm) {
  const guess = new Date(`${date}T${hhmm || "13:00"}:00Z`);
  const shown = new Date(guess.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const asUtc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(guess.getTime() + (asUtc - shown));
}

const cards = [];   // { key, out (img path), url (page image url), html, pages: [page index.html files] }
function add(key, file, html, pages) { cards.push({ key, out: path.join(ROOT, "img/share", file), url: `/img/share/${file}`, html, pages }); }

/* ---------- NBA player props ---------- */
function nbaProps() {
  const d = readJson("data/nba/props-today.json");
  if (!d || !Array.isArray(d.players) || !d.players.length) return;
  const stat = { pts: "PTS", reb: "REB", ast: "AST", pra: "PRA" }, word = { pts: "points", reb: "rebounds", ast: "assists", pra: "pts+reb+ast" };
  const vs = p => `${NU.nick(p.team)} ${p.home ? "vs" : "at"} ${NU.nick(p.opp)}`;
  const rows = [];
  for (const c of (d.official_calls || []).filter(c => c.result !== "void")) {
    rows.push({ badge: nbaBadge(c.team), name: c.player, meta: `Official call: ${c.side} ${c.line} ${word[c.market] || c.market} · ${vs(c)}`, bar: null, value: c.proj, unit: stat[c.market] || "" });
  }
  const seen = new Set(rows.map(r => r.name));
  const top = d.players.filter(p => p.markets && p.markets.pts && p.markets.pts.proj != null && !/out/i.test(p.status || "") && !seen.has(p.player))
    .sort((a, b) => b.markets.pts.proj - a.markets.pts.proj);
  for (const p of top) {
    if (rows.length >= 5) break;
    const m = p.markets.pts;
    rows.push({ badge: nbaBadge(p.team), name: p.player, meta: `${vs(p)}${m.line != null ? ` · line ${m.line}` : ""}`, bar: null, value: m.proj, unit: "PTS" });
  }
  if (!rows.length) return;
  const date = d.date || TODAY;
  const inner = `<div class="eye">NBA · ${esc(dayLabel(date))} · player props</div><h1>Leo's player projections tonight</h1>${SC.rowsHtml(rows)}`;
  add(`nba-props|${JSON.stringify(rows)}`, `nba-props-${date}.jpg`, SC.shell(inner, ["every player's projection beside the line", "Leo's projection"]), ["nba/tools/player-props/index.html"]);
}

function nflReceiving() {
  const dir = path.join(ROOT, "data/nfl/rec-picks");
  const rec = readJson("data/nfl/rec-picks/record.json");
  let date = TODAY, calls = [];
  if (fs.existsSync(dir)) {
    const files = fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    for (let i = files.length - 1; i >= 0; i--) {
      const d = readJson(`data/nfl/rec-picks/${files[i]}`);
      if (d && Array.isArray(d.calls) && d.calls.length) { date = d.date || files[i].slice(0, 10); calls = d.calls; break; }
    }
  }
  const rows = [];
  for (const c of calls.slice(0, 5)) {
    const sideStr = c.side === "under" ? "Under" : "Over";
    const meta = [T.nick(c.team), c.opponent ? `vs ${T.nick(c.opponent)}` : "", `${sideStr} ${c.line} yds${c.price != null ? ` (${am(c.price)})` : ""}`].filter(Boolean).join(" · ");
    rows.push({ badge: nflBadge(c.team), name: c.player, meta, bar: null, value: Math.round(Number(c.projection || 0)), unit: "YDS" });
  }
  if (!rows.length) {
    // Fallback to upcoming NFL WR projections so the card never falls back to the TD card
    for (let k = 0; k <= 6 && !rows.length; k++) {
      const dt = iso(k), props = readJson(`data/nfl/props-${dt}.json`);
      const wrs = (Array.isArray(props) ? props : []).filter(p => p.market === "WR_REC_YARDS" && !p.sidelined && p.projection != null).sort((a, b) => Number(b.projection) - Number(a.projection));
      if (wrs.length) {
        date = dt;
        for (const p of wrs.slice(0, 5)) {
          rows.push({ badge: nflBadge(p.team), name: p.player, meta: `${T.nick(p.team)} vs ${T.nick(p.opponent)}${p.line != null ? ` · line ${p.line}` : ""}`, bar: null, value: Math.round(Number(p.projection)), unit: "YDS" });
        }
      }
    }
  }
  if (!rows.length) return;
  const recStr = rec && rec.graded ? `Official WR calls: ${rec.won}-${rec.lost}, ${units(rec.units)}` : "WR1 and WR2 receiving yards";
  const inner = `<div class="eye">NFL · ${esc(dayLabel(date))} · receiving yards</div><h1>Leo's WR receiving yards projections</h1>${SC.rowsHtml(rows)}`;
  add(`nfl-receiving|${JSON.stringify([rows, recStr])}`, `nfl-receiving-${date}.jpg`, SC.shell(inner, [recStr, "Leo's projection"]), ["nfl/receiving-yards/index.html"]);
}

/* ---------- results ---------- */
function tiles(list) { return `<div class="tiles" style="grid-template-columns:repeat(${list.length},1fr)">${list.map(t => `<div class="tile"><div class="k">${esc(t.k)}</div><div class="v">${esc(t.v)}</div><div class="s">${esc(t.s)}</div></div>`).join("")}</div>`; }
function nbaResults() {
  const d = readJson("data/nba/results-days.json");
  if (!d || !d.season) return;
  const P = d.season.picks || {}, last = (d.days || [])[0];
  const list = [{ k: `Leo Picks since ${dayLabel(P.from || "2026-11-02").replace(/^\w+, /, "")}`, v: `${P.w || 0}-${P.l || 0}`, s: units(P.units || 0) }];
  if (last && last.games) {
    const g = last.games.filter(x => x.leo_right != null), r = g.filter(x => x.leo_right).length;
    list.push({ k: dayLabel(last.date), v: `${r} of ${g.length}`, s: "winners called right" });
  }
  if (d.season.games) list.push({ k: "This season", v: pct(d.season.right / d.season.games), s: `${d.season.right} of ${d.season.games} winners` });
  const inner = `<div class="eye">NBA · results through ${esc(dayLabel(d.through || (last && last.date) || TODAY))}</div><h1>Every call, graded in public</h1>${tiles(list)}`;
  add(`nba-results|${JSON.stringify(list)}`, `nba-results-${d.through || TODAY}.jpg`, SC.shell(inner, ["misses kept on the record", "1 unit a pick at the locked price"]), ["nba/results/index.html"]);
}
function nflResults() {
  const r = readJson("data/nfl/results-review.json");
  if (!r || !r.three) return;
  const t = r.three, list = [];
  if (t.ml) list.push({ k: "Moneyline calls", v: `${t.ml.w}-${t.ml.l}${t.ml.p ? `-${t.ml.p}` : ""}`, s: units(t.ml.units) });
  if (t.spread) list.push({ k: "Spread calls", v: `${t.spread.w}-${t.spread.l}${t.spread.p ? `-${t.spread.p}` : ""}`, s: units(t.spread.units) });
  const g = (r.games || []).filter(x => x.leo_right_winner != null);
  if (g.length) { const n = g.filter(x => x.leo_right_winner).length; list.push({ k: "Winners", v: pct(n / g.length), s: `${n} of ${g.length} games` }); }
  if (!list.length) return;
  const inner = `<div class="eye">NFL · results through ${esc(dayLabel(r.through || TODAY))}</div><h1>Every call, graded in public</h1>${tiles(list)}`;
  add(`nfl-results|${JSON.stringify(list)}`, `nfl-results-${r.through || TODAY}.jpg`, SC.shell(inner, ["calls since Nov 2, misses kept on the record", "1 unit a call"]), ["nfl/results/index.html"]);
}

/* ---------- parlay ---------- */
function parlay() {
  const dir = path.join(ROOT, "data/parlay");
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) && f.slice(0, 10) <= iso(1)).sort();
  if (!files.length) return;
  const p = readJson(`data/parlay/${files[files.length - 1]}`), rec = readJson("data/parlay/record.json");
  if (!p || !Array.isArray(p.legs) || !p.legs.length) return;
  const res = x => x === "W" ? "Won" : x === "L" ? "Lost" : x === "P" ? "Push" : "";
  const rows = p.legs.slice(0, 5).map(l => ({
    badge: l.sport === "nfl" ? nflBadge(l.code) : nbaBadge(l.code), name: `${l.team} to win`,
    meta: [l.sport.toUpperCase(), l.start_utc ? `${dayLabel(p.date)} ${timeET(l.start_utc)}` : "", res(l.result)].filter(Boolean).join(" · "), bar: null, value: am(l.price), unit: "" }));
  const head = p.status === "graded" ? `${res(p.result)}, ${units(p.units)}` : `${p.legs.length} legs, ${p.price}`;
  const recLine = rec ? `Parlay record ${rec.w}-${rec.l}${rec.p ? `-${rec.p}` : ""}, ${units(rec.units)}` : "";
  const inner = `<div class="eye">${esc(dayLabel(p.date))} · Leo Parlay · ${esc(head)}</div><h1>Leo's picks, one ticket</h1>${SC.rowsHtml(rows)}`;
  add(`parlay|${JSON.stringify([rows, head, recLine])}`, `parlay-${p.date}.jpg`, SC.shell(inner, ["only Leo's own moneyline picks", recLine]), ["parlay/index.html"]);
}

/* ---------- game pages ---------- */
function vsCard({ eye, title, away, home, pa, ph, note, foot }) {
  const side = (t, p, r) => `<div class="side${r ? " r" : ""}">${SC.badge(t.badge)}<div><div class="tn">${esc(t.name)}</div><div class="tp${p < 0.5 ? " lo" : ""}">${pct(p)}</div></div></div>`;
  const inner = `<div class="eye">${esc(eye)}</div><h1>${esc(title)}</h1>
<div class="vs">${side(away, pa, false)}${side(home, ph, true)}</div>
<div class="split"><span style="width:${Math.round(pa * 100)}%"></span></div>
<div class="note">${note}</div>`;
  return SC.shell(inner, foot || ["win chance set before the game, graded after", "Leo win chance"]);
}
function nbaGames() {
  for (const date of [TODAY, iso(1)]) {
    const card = readJson(`data/nba/picks-${date}.json`);
    for (const g of (card && card.games) || []) {
      if (!g.leo || g.leo.p_home == null || !g.url) continue;
      const page = path.join(g.url.replace(/^\//, ""), "index.html");
      if (!fs.existsSync(path.join(ROOT, page))) continue;
      const an = NU.nick(g.away, g.away_name), hn = NU.nick(g.home, g.home_name);
      const fav = g.leo.p_home >= 0.5 ? hn : an, by = Math.abs(g.leo.home_margin || 0);
      let note;
      if (g.completed) note = g.hs > g.as ? `Final: <em>${esc(hn)} ${g.hs}</em>, ${esc(an)} ${g.as}` : `Final: <em>${esc(an)} ${g.as}</em>, ${esc(hn)} ${g.hs}`;
      else if (g.leo.pick && g.leo.pick.ok) note = `Leo Pick: <em>${esc(g.leo.pick.side === "home" ? hn : an)} to win</em>${g.leo.pick.price != null ? `, ${esc(am(g.leo.pick.price))}` : ""}`;
      else note = by >= 0.5 ? `Leo has the <em>${esc(fav)}</em> by ${Math.round(by)}` : "Leo has it as a coin flip";
      const data = { eye: `NBA · ${dayLabel(date)} · ${g.tip_utc ? timeET(g.tip_utc) : ""}`, title: `${an} at ${hn}`,
        away: { name: an, badge: nbaBadge(g.away) }, home: { name: hn, badge: nbaBadge(g.home) }, pa: +(g.leo.p_away != null ? g.leo.p_away : 1 - g.leo.p_home).toFixed(2), ph: +(+g.leo.p_home).toFixed(2), note };
      const targets = [page];
      const ev = path.join(NU.matchupUrl(g.away, g.home, g.away_name, g.home_name).replace(/^\//, ""), "index.html");
      if (fs.existsSync(path.join(ROOT, ev))) targets.push(ev);
      add(`nba-game|${JSON.stringify(data)}`, `game-nba-${g.game_id}.jpg`, vsCard(data), targets);
    }
  }
}
function nflGames() {
  const now = Date.now();
  const spotlights = readJson("data/nfl/spotlights.json") || {};
  for (let k = -1; k <= 8; k++) {
    const date = iso(k), games = readJson(`data/nfl/picks-${date}.json`);
    for (const g of Array.isArray(games) ? games : []) {
      if (!g || !g.pick || g.model_prob == null) continue;
      const page = path.join(NFU.gameUrl(g.away, g.home, g.date || date).replace(/^\//, ""), "index.html");
      if (!fs.existsSync(path.join(ROOT, page))) continue;
      const ph = g.pick === g.home ? +g.model_prob : 1 - g.model_prob, t = etToUtc(g.date || date, g.kickoff);
      const an = T.nick(g.away), hn = T.nick(g.home), by = Math.abs(g.exp_margin || 0);
      if (t.getTime() < now - 864e5 * 2) continue;
      const sp = spotlights[g.game_id] || null;
      const qbLine = g.away_qb && g.home_qb ? `${g.away_qb} vs ${g.home_qb}` : "";
      const note = sp && sp.share_kicker
        ? `<em>${esc(sp.share_kicker)}</em>`
        : by >= 0.5
          ? `Leo has the <em>${esc(T.nick(g.pick))}</em> by ${by.toFixed(1).replace(/\.0$/, "")}${qbLine ? ` · ${esc(qbLine)}` : ""}`
          : `Leo has it as a coin flip${qbLine ? ` · ${esc(qbLine)}` : ""}`;
      const phRound = Math.round(ph * 100), paRound = 100 - phRound;
      const data = { eye: `NFL${g.week ? ` · Week ${g.week}` : ""} · ${dayLabel(g.date || date)} · ${timeET(t)}`, title: `${an} at ${hn}`,
        away: { name: an, badge: nflBadge(g.away) }, home: { name: hn, badge: nflBadge(g.home) }, pa: paRound / 100, ph: phRound / 100, note };
      const targets = [page];
      const ev = path.join(NFU.matchupUrl(g.away, g.home).replace(/^\//, ""), "index.html");
      if (fs.existsSync(path.join(ROOT, ev))) targets.push(ev);
      add(`nfl-game|${JSON.stringify(data)}`, `game-nfl-${g.game_id}.jpg`, vsCard(data), targets);
    }
  }
}

/* ---------- pages that reuse a card ---------- */
function reuse() {
  const ogOf = f => { try { const m = fs.readFileSync(path.join(ROOT, f), "utf8").match(/<meta property="og:image" content="([^"]*)"/); return m && !/leo-card|og-card/.test(m[1]) ? m[1] : null; } catch (e) { return null; } };
  const picks = ogOf("nfl/previews/index.html"), td = ogOf("nfl/anytime-touchdowns/index.html");
  const out = [];
  if (picks) {
    out.push(["nfl/week/index.html", picks]);
    const wks = fs.readdirSync(path.join(ROOT, "nfl/week")).filter(x => /^\d{4}-week-\d+$/.test(x)).sort((a, b) => +a.split("-")[2] - +b.split("-")[2]);
    // The newest week (early reads) and the week being played (its permalink canonicalizes to /nfl/week/)
    // both share today's picks card; finished weeks keep theirs. (Manager, 2026-12-20: Week 15 had the plain card.)
    const isCurrent = wk => { try { return /<link rel="canonical" href="https:\/\/ndhorizon\.com\/nfl\/week\/">/.test(fs.readFileSync(path.join(ROOT, "nfl/week", wk, "index.html"), "utf8")); } catch (e) { return false; } };
    for (const wk of new Set([wks[wks.length - 1], ...wks.filter(isCurrent)].filter(Boolean))) out.push([`nfl/week/${wk}/index.html`, picks]);
  }
  if (picks) out.push(["nfl/matchups/index.html", picks]);
  const nbaRes = ogOf("nba/results/index.html");
  if (nbaRes) out.push(["nba/leans/index.html", nbaRes]);
  // The X feed's board and trend replies link the matchup hubs; they must never carry the plain card
  // (Manager, 2026-12-21: every board and trend post that day was skipped for the plain card).
  const nbaPropsCard = ogOf("nba/tools/player-props/index.html");
  if (nbaPropsCard) out.push(["nba/matchups/index.html", nbaPropsCard]);
  for (const [f, img] of out) if (SC.patchHead(path.join(ROOT, f), img)) console.log(`share cards: /${path.dirname(f)}/ shares ${img.replace(SC.ORIGIN, "")}`);
}

async function main() {
  for (const f of [nbaProps, nflReceiving, nbaResults, nflResults, parlay, nbaGames, nflGames]) { try { f(); } catch (e) { console.error(`share cards ${f.name}: ${e.message}`); } }
  const manFile = path.join(ROOT, "data/share-cards.json");
  let man = {}; try { man = JSON.parse(fs.readFileSync(manFile, "utf8")); } catch (e) { /* first run */ }
  const hash = s => crypto.createHash("sha1").update(s).digest("hex").slice(0, 12);
  const todo = cards.filter(c => man[c.url] !== hash(c.key) || !fs.existsSync(c.out));
  const drawn = await SC.render(todo);
  const next = {};
  for (const c of cards) {
    if (!fs.existsSync(c.out)) continue;
    next[c.url] = todo.includes(c) ? hash(c.key) : man[c.url];
    for (const p of c.pages) SC.patchHead(path.join(ROOT, p), c.url);
  }
  // Old cards stay: older pages keep pointing at them, and removing a file would not shrink the repo's history.
  for (const [u, h] of Object.entries(man)) if (!(u in next) && fs.existsSync(path.join(ROOT, u.replace(/^\//, "")))) next[u] = h;
  fs.writeFileSync(manFile, JSON.stringify(next, null, 1) + "\n");
  reuse();
  console.log(`share cards: ${cards.length} pages, ${drawn} drawn, ${cards.length - todo.length} unchanged`);
}
main().catch(e => console.error("share cards: " + e.message));
