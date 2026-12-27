#!/usr/bin/env node
/**
 * Leo NFL Official Leans (Lynold, Sat 2026-12-19 9:40pm: "do what we have been doing with the nba leans").
 * Rule from business/gameplans/2026-12-20.md (HO-0176), built by the Manager chat:
 *   - Focus games only (data/nfl/lean-focus.json, by date), up to 5 leans per game
 *   - WR1 / WR2 receiving yards: gap 10 to 30 yards vs the posted line, either side
 *   - QB1 passing yards: OVERS only, gap 10 to 30 yards
 *   - No rushing leans, no passing unders
 *   - Price -135 to +150, no Overs on Questionable / Rest players, no Overs in 15+ mph wind
 *     (same guards as the official receiving calls, scripts/lib/nfl-rec-calls.js)
 *   - Each game's leans freeze 60 minutes before its kickoff and are graded at that line and price
 *   - 1 unit each; a player who does not play is void
 *
 *   node scripts/build-nfl-lean-picks.js [YYYY-MM-DD ...]   (default: yesterday and today, Eastern)
 *
 * Writes data/nfl/lean-picks/<date>.json and data/nfl/lean-picks/record.json
 */
"use strict";
const fs = require("fs");
const path = require("path");
const REC = require("./lib/nfl-rec-calls");
const EX = require("./lib/nfl-page-extras");

const ROOT = path.join(__dirname, "..");
const DIR = path.join(ROOT, "data/nfl");
const OUT = path.join(DIR, "lean-picks");
const { leansPublic } = require("./lib/lean-cutover");
const LEAN_FROM = process.env.LEAN_FROM || "2026-12-20";
const LOCK_BEFORE_MS = 60 * 60 * 1000;
const ALLOW_MS = 15 * 60 * 1000;
const PER_GAME = 5;
const MARKETS = ["WR_REC_YARDS", "QB_PASS_YARDS"];
const NOW = process.env.LEAN_NOW ? Date.parse(process.env.LEAN_NOW) : Date.now();
const RULE = "Focus games: WR1/WR2 receiving yards either side (10 to 30 yards off the line) and QB1 passing yards overs (20 to 30 yards off the line), priced -135 to +150, no Overs on questionable players or in 15+ mph wind, up to 5 per game, frozen 60 minutes before kickoff";

function parseCsv(text) {
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  const head = rows.shift() || [];
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
const readCsv = f => fs.existsSync(f) ? parseCsv(fs.readFileSync(f, "utf8")) : [];
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return null; } };
const norm = s => String(s || "").toLowerCase().replace(/[^a-z]/g, "").replace(/(jr|sr|ii|iii|iv|v)$/, "");
const etDate = ms => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const num = v => { const x = parseFloat(v); return Number.isFinite(x) ? x : null; };
const gameKey = matchup => String(matchup || "").replace(/\s+/g, "").toUpperCase(); // "BAL @ PIT" -> "BAL@PIT"

let PROPS = null, ODDS = null, GRADED = null;
function load() {
  if (PROPS) return;
  PROPS = readCsv(path.join(DIR, "prop-prediction-history.csv")).filter(r => MARKETS.includes(r.market));
  ODDS = readCsv(path.join(DIR, "odds-history-props.csv")).filter(r => MARKETS.includes(r.market));
  GRADED = readCsv(path.join(DIR, "nfl-props-graded.csv")).filter(r => MARKETS.includes(r.market));
}

// Newest Leo read per player and market captured before the cutoff.
function reads(date, cutoff) {
  const best = new Map();
  for (const r of PROPS) {
    if (r.date !== date) continue;
    const cap = Date.parse(r.captured_at), kick = Date.parse(r.kickoff_utc);
    if (!Number.isFinite(cap) || !Number.isFinite(kick) || !(cap < cutoff(kick))) continue;
    const proj = num(r.projection); if (proj == null) continue;
    const k = `${r.game_id}|${r.market}|${norm(r.player)}`;
    const prev = best.get(k);
    if (!prev || cap > prev._cap) best.set(k, { ...r, _cap: cap, _kick: kick, projection: proj });
  }
  return [...best.values()];
}

function oddsAt(date, market, player, readCap, kick) {
  const pKey = norm(player);
  let best = null;
  for (const o of ODDS) {
    if (o.date !== date || o.market !== market || norm(o.player) !== pKey) continue;
    const t = Date.parse(o.captured_at);
    if (!(t <= readCap + ALLOW_MS) || !(t <= kick)) continue;
    const line = num(o.line);
    if (line == null) continue;
    if (!best || t > best.t) best = { t, line, over_price: num(o.over_price), under_price: num(o.under_price), books: num(o.books) };
  }
  return best ? { ...best, price_at: new Date(best.t).toISOString() } : null;
}

function evaluate(c) {
  if (c.market === "QB_PASS_YARDS") {
    if (String(c.date || "") >= "2026-12-26") return { ok: false, why: "QB passing yards stopped (2026-12-26 audit: 66.0 vs 56.5 mkt MAE)" };
    if (String(c.depth || "").toUpperCase() !== "QB1") return { ok: false, why: "QB1 only" };
    // Same gap, price, wind and availability guards as the receiving calls; overs only, 20-30 yd gap (Lynold 2026-12-20, Item 12: 10-20 yd lost 15-17, -3.78u; 20-30 yd went 13-9, +2.45u).
    const ev = REC.evaluate({ ...c, depth: "WR1" });
    if (ev.ok && ev.side !== "over") return { ok: false, why: "no passing unders" };
    if (ev.ok && ev.absGap < 20) return { ok: false, why: "QB1 over needs 20-30 yd gap" };
    return ev;
  }
  return REC.evaluate(c);
}

function gradeLean(p, date) {
  const g = GRADED.find(x => x.date === date && x.market === p.market && x.game_id === p.game_id && norm(x.player) === norm(p.player) && !(x.excluded && x.excluded !== "0" && x.excluded !== "false"));
  if (!g || g.actual === "") {
    const gameGraded = GRADED.some(x => x.date === date && x.game_id === p.game_id);
    return gameGraded ? { ...p, actual: null, result: "void", units: 0 } : { ...p, actual: null, result: null, units: null };
  }
  const actual = num(g.actual);
  if (actual == null) return { ...p, actual: null, result: null, units: null };
  if (actual === p.line) return { ...p, actual, result: "P", units: 0 };
  const won = p.side === "over" ? actual > p.line : actual < p.line;
  const units = p.price == null ? null : Math.round((won ? REC.payout(p.price) : -1) * 100) / 100;
  return { ...p, actual, result: won ? "W" : "L", units };
}

async function gameWindMph(date, pickGame, matchupGame, lp) {
  const lpWind = num(lp && lp.wind_mph);
  if (lpWind != null) return lpWind;
  if (matchupGame && matchupGame.weather && num(matchupGame.weather.wind) != null) return num(matchupGame.weather.wind);
  const stadium = (matchupGame && matchupGame.stadium) || (pickGame && pickGame.stadium) || "";
  const roof = String((matchupGame && matchupGame.roof) || (pickGame && pickGame.roof) || "").toLowerCase();
  const kickoff = (matchupGame && matchupGame.kickoff) || (pickGame && pickGame.kickoff) || "";
  if (!stadium || !EX.OPEN_AIR[stadium]) return null;
  if (roof && roof !== "outdoors") return null;
  const w = await EX.kickoffWeather({ date, kickoff, stadium, roof: "outdoors" });
  return w && num(w.wind) != null ? num(w.wind) : null;
}

// opts.test = { calls } returns the list for the test ledger (scripts/build-test-leans.js) and writes nothing.
async function build(date, opts = {}) {
  if (date < LEAN_FROM) return null;
  load();
  const focusDoc = readJson(path.join(DIR, "lean-focus.json")) || {};
  const focus = new Set((focusDoc[date] || []).map(gameKey));
  if (!focus.size) { console.log(`nfl leans ${date}: no focus games listed`); return null; }

  const file = path.join(OUT, `${date}.json`);
  const old = opts.test || readJson(file) || { calls: [] };
  const liveProps = readJson(path.join(DIR, `props-${date}.json`));
  const liveByKey = new Map();
  if (Array.isArray(liveProps)) for (const x of liveProps) if (MARKETS.includes(x.market)) liveByKey.set(`${x.game_id}|${x.market}|${norm(x.player)}`, x);
  const picksList = readJson(path.join(DIR, `picks-${date}.json`));
  const pickByGame = new Map();
  if (Array.isArray(picksList)) for (const g of picksList) if (g && g.game_id) pickByGame.set(g.game_id, g);
  const matchupsRaw = readJson(path.join(DIR, "matchups", `${date}.json`));
  const matchupByGame = new Map();
  const matchupsArr = Array.isArray(matchupsRaw) ? matchupsRaw : ((matchupsRaw && matchupsRaw.games) || []);
  for (const g of matchupsArr) if (g && g.game_id) matchupByGame.set(g.game_id, g);
  const PROPS_MODEL = require("./lib/nfl-props-model");
  const injList = readJson(path.join(DIR, `injuries-${date}.json`));
  const injBy = new Map();
  if (Array.isArray(injList)) for (const r of injList) if (r && r.player) injBy.set(`${r.team}|${norm(r.player)}`, r);
  const isOut = (team, player) => {
    const r = injBy.get(`${team}|${norm(player)}`);
    return !!r && /^(out|doubtful|ir|injured reserve|inactive|suspended|pup)/i.test(String(r.status || r.game_status || ""));
  };

  // Group the day's reads by game.
  const all = reads(date, kick => kick - LOCK_BEFORE_MS);
  const games = new Map();
  for (const r of all) {
    if (!focus.has(gameKey(r.matchup))) continue;
    if (!games.has(r.game_id)) games.set(r.game_id, { kick: r._kick, matchup: r.matchup, rows: [] });
    games.get(r.game_id).rows.push(r);
  }
  // Also keep games that already have leans but no fresh reads.
  for (const c of old.calls || []) if (!games.has(c.game_id)) games.set(c.game_id, { kick: Date.parse(c.kickoff_utc), matchup: c.matchup, rows: [] });

  const calls = [];
  const summary = [];
  for (const [gid, g] of games) {
    const kicked = Number.isFinite(g.kick) && NOW >= g.kick;
    const locked = Number.isFinite(g.kick) && NOW >= g.kick - LOCK_BEFORE_MS;
    const prev = (old.calls || []).filter(c => c.game_id === gid);
    if (locked && prev.length) {
      // Before kickoff, drop any locked lean whose player was just ruled Out/Doubtful/Inactive (T-90m inactives).
      const safePrev = kicked ? prev : prev.filter(c => {
        const lp = liveByKey.get(`${c.game_id}|${c.market}|${norm(c.player)}`) || {};
        return !lp.sidelined && !isOut(c.team, c.player);
      });
      calls.push(...safePrev.map(c => c.locked_at ? c : { ...c, locked_at: new Date(g.kick - LOCK_BEFORE_MS).toISOString() }));
      summary.push(`${g.matchup} ${safePrev.length} [locked]`);
      continue;
    }
    if (locked && !prev.length && NOW >= g.kick) { summary.push(`${g.matchup} 0 [kicked off, none built]`); continue; }
    const windMph = await gameWindMph(date, pickByGame.get(gid), matchupByGame.get(gid), null);
    const cands = [];
    for (const r of g.rows) {
      const lp = liveByKey.get(`${r.game_id}|${r.market}|${norm(r.player)}`) || {};
      if (lp.sidelined || isOut(r.team, r.player)) continue;
      const od = oddsAt(date, r.market, r.player, r._cap, r._kick);
      const avail = lp.availability_flag !== undefined
        ? { flag: lp.availability_flag, status: lp.injury_status || "", injury: lp.injury_note || "", blocks: !!lp.blocks_wr_over }
        : (() => { const a = PROPS_MODEL.classifyAvailability(injBy.get(`${r.team}|${norm(r.player)}`)); return { flag: a.flag, status: a.status, injury: a.injury, blocks: !!a.blocks_wr_over }; })();
      const c = {
        date, market: r.market, game_id: r.game_id, matchup: r.matchup, kickoff_utc: r.kickoff_utc,
        player: r.player, team: r.team, opponent: r.opponent, position: r.position, depth: (r.depth || lp.depth || "").toUpperCase(),
        projection: Math.round(r.projection * 10) / 10, games_played: num(r.games_played),
        line: od ? od.line : num(lp.line), over_price: od ? od.over_price : num(lp.over_price), under_price: od ? od.under_price : num(lp.under_price),
        books: od ? od.books : num(lp.books), price_at: od ? od.price_at : (lp.line_captured_at || null), read_at: r.captured_at,
        wind_mph: num(lp.wind_mph) != null ? num(lp.wind_mph) : windMph, availability_flag: avail.flag, injury_status: avail.status, injury_note: avail.injury, blocks_wr_over: avail.blocks
      };
      const ev = evaluate(c);
      if (!ev.ok) continue;
      cands.push({ ...c, side: ev.side, gap: ev.gap, absGap: ev.absGap, price: ev.price });
    }
    cands.sort((a, b) => b.absGap - a.absGap || String(a.player).localeCompare(String(b.player)));
    const seen = new Set(), picks = [];
    for (const c of cands) {
      const k = `${c.market}|${norm(c.player)}`;
      if (seen.has(k)) continue;
      seen.add(k); picks.push(c);
      if (picks.length >= PER_GAME) break;
    }
    picks.forEach((c, i) => calls.push({
      date, market: c.market, game_id: c.game_id, matchup: c.matchup, kickoff_utc: c.kickoff_utc,
      player: c.player, team: c.team, opponent: c.opponent, depth: c.depth, side: c.side,
      line: c.line, price: c.price, projection: c.projection, gap: c.gap, rank: i + 1,
      wind_mph: c.wind_mph, books: c.books, read_at: c.read_at, price_at: c.price_at, source: "lean",
      locked_at: locked ? new Date(g.kick - LOCK_BEFORE_MS).toISOString() : null
    }));
    summary.push(`${g.matchup} ${picks.length}${windMph != null ? ` (${Math.round(windMph)}mph)` : ""}${locked ? " [locked]" : ""}`);
  }

  const graded = (leansPublic(date) || opts.test ? calls : []).map(c => gradeLean(c, date)); // no public NFL leans from 2026-12-26
  const doc = { date, updated_at: new Date().toISOString(), rule: RULE, focus: [...focus], calls: graded };
  if (opts.test) return doc;
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc, null, 2) + "\n");
  console.log(`nfl leans ${date}: ${graded.length} lean(s): ${summary.join(", ") || "no focus games with reads yet"}`);
  return doc;
}

function rebuildRecord() {
  fs.mkdirSync(OUT, { recursive: true });
  const files = fs.readdirSync(OUT).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  let picks = 0, graded = 0, won = 0, lost = 0, push = 0, voidN = 0, units = 0;
  const byMarket = {}, days = [];
  for (const f of files) {
    const doc = readJson(path.join(OUT, f));
    if (!doc || doc.date < LEAN_FROM || !Array.isArray(doc.calls) || !doc.calls.length) continue;
    let dw = 0, dl = 0, du = 0;
    for (const c of doc.calls) {
      picks++;
      const m = byMarket[`${c.market}|${c.side}`] = byMarket[`${c.market}|${c.side}`] || { won: 0, lost: 0, units: 0 };
      if (c.result === "W" || c.result === "L") {
        graded++; if (c.result === "W") { won++; dw++; m.won++; } else { lost++; dl++; m.lost++; }
        if (c.units != null) { units += c.units; du += c.units; m.units = Math.round((m.units + c.units) * 100) / 100; }
      } else if (c.result === "P") { push++; graded++; }
      else if (c.result === "void") voidN++;
    }
    days.push({ date: doc.date, won: dw, lost: dl, units: Math.round(du * 100) / 100 });
  }
  const rec = {
    updated_at: new Date().toISOString(), since: LEAN_FROM, rule: RULE,
    label: "Leo's official NFL leans, 1 unit each at the posted price",
    picks, graded, won, lost, push, void: voidN, units: Math.round(units * 100) / 100, by_market: byMarket, days
  };
  fs.writeFileSync(path.join(OUT, "record.json"), JSON.stringify(rec, null, 2) + "\n");
  return rec;
}

async function main() {
  const args = process.argv.slice(2).filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a));
  const dates = args.length ? args : [etDate(NOW - 864e5), etDate(NOW)];
  for (const d of dates) await build(d);
  const rec = rebuildRecord();
  console.log(`nfl lean record: ${rec.won}-${rec.lost}${rec.push ? "-" + rec.push : ""} (${rec.units >= 0 ? "+" : ""}${rec.units}u) across ${rec.picks} leans`);
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { build, rebuildRecord, evaluate, gameWindMph, LEAN_FROM, RULE };
