#!/usr/bin/env node
/**
 * NFL WR1 / WR2 Receiving Yards Official Calls — frozen at first kickoff, graded next morning.
 * Effective OFFICIAL_FROM = "2026-12-06" (Week 13 Sunday; Lynold 2026-12-03).
 *
 *   node scripts/build-nfl-rec-picks.js [YYYY-MM-DD ...]   (default: yesterday and today, Eastern)
 *
 * Sources:
 *   - Leo projections: data/nfl/prop-prediction-history.csv (WR_REC_YARDS, strictly pre-kickoff)
 *   - Book lines/prices: data/nfl/odds-history-props.csv (WR_REC_YARDS, captured <= read + 15m, <= kickoff)
 *   - Sidelined check: data/nfl/props-<date>.json (pre-kickoff availability)
 *   - Graded results: data/nfl/nfl-props-graded.csv (WR_REC_YARDS actuals after morning grade)
 *
 * Writes:
 *   - data/nfl/rec-picks/<date>.json
 *   - data/nfl/rec-picks/record.json
 *   - Updates <!--leo-rec-->...<!--/leo-rec--> on nfl/results/index.html
 */
"use strict";
const fs = require("fs");
const path = require("path");
const REC_CALLS = require("./lib/nfl-rec-calls");
const EX = require("./lib/nfl-page-extras");

const ROOT = path.join(__dirname, "..");
const DIR = path.join(ROOT, "data/nfl");
const OUT = path.join(DIR, "rec-picks");
const PUBLIC_FROM = REC_CALLS.OFFICIAL_FROM; // "2026-12-06"
const RESULTS_PAGE = path.join(ROOT, "nfl/results/index.html");
const ALLOW_MS = 15 * 60 * 1000;
const NOW = Date.now();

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

let PROPS = null, ODDS = null, GRADED = null;
function load() {
  if (PROPS) return;
  PROPS = readCsv(path.join(DIR, "prop-prediction-history.csv")).filter(r => r.market === "WR_REC_YARDS");
  ODDS = readCsv(path.join(DIR, "odds-history-props.csv")).filter(r => r.market === "WR_REC_YARDS");
  GRADED = readCsv(path.join(DIR, "nfl-props-graded.csv")).filter(r => r.market === "WR_REC_YARDS");
}

function reads(date, cutoffFor) {
  const best = new Map();
  for (const r of PROPS) {
    if (r.date !== date) continue;
    const cap = Date.parse(r.captured_at), kick = Date.parse(r.kickoff_utc);
    if (!Number.isFinite(cap) || !Number.isFinite(kick) || !(cap < cutoffFor(kick))) continue;
    const proj = num(r.projection); if (proj == null) continue;
    const k = `${r.game_id}|${norm(r.player)}`;
    const prev = best.get(k);
    if (!prev || cap > prev._cap) best.set(k, { ...r, _cap: cap, _kick: kick, projection: proj });
  }
  return [...best.values()];
}

function oddsAt(date, player, readCap, kick) {
  const pKey = norm(player);
  let best = null;
  for (const o of ODDS) {
    if (o.date !== date || norm(o.player) !== pKey) continue;
    const t = Date.parse(o.captured_at);
    if (!(t <= readCap + ALLOW_MS) || !(t <= kick)) continue;
    const line = num(o.line);
    if (line == null) continue;
    const cand = {
      t,
      line,
      over_price: num(o.over_price),
      under_price: num(o.under_price),
      books: num(o.books)
    };
    if (!best || t > best.t) best = cand;
  }
  return best
    ? { line: best.line, over_price: best.over_price, under_price: best.under_price, books: best.books, price_at: new Date(best.t).toISOString() }
    : { line: null, over_price: null, under_price: null, books: null, price_at: null };
}

function gradePick(p, date) {
  const g = GRADED.find(x => x.date === date && norm(x.player) === norm(p.player) && x.game_id === p.game_id && !x.excluded);
  if (!g || g.actual === "") {
    const dayGraded = GRADED.some(x => x.date === date && x.game_id === p.game_id);
    return dayGraded ? { ...p, actual: null, result: "void", units: 0 } : { ...p, actual: null, result: null, units: null };
  }
  const actual = num(g.actual);
  if (actual == null) return { ...p, actual: null, result: null, units: null };
  if (actual === p.line) return { ...p, actual, result: "P", units: 0 };
  const won = p.side === "over" ? actual > p.line : actual < p.line;
  const units = p.price == null ? null : Math.round((won ? REC_CALLS.payout(p.price) : -1) * 100) / 100;
  return { ...p, actual, result: won ? "W" : "L", units };
}

async function gameWindMph(date, pickGame, matchupGame) {
  if (matchupGame && matchupGame.weather && num(matchupGame.weather.wind) != null) return num(matchupGame.weather.wind);
  const stadium = (matchupGame && matchupGame.stadium) || (pickGame && pickGame.stadium) || "";
  const roof = String((matchupGame && matchupGame.roof) || (pickGame && pickGame.roof) || "").toLowerCase();
  const kickoff = (matchupGame && matchupGame.kickoff) || (pickGame && pickGame.kickoff) || "";
  if (!stadium || !EX.OPEN_AIR[stadium]) return null;
  if (roof && roof !== "outdoors") return null;
  const w = await EX.kickoffWeather({ date, kickoff, stadium, roof: "outdoors" });
  return w && num(w.wind) != null ? num(w.wind) : null;
}

async function build(date) {
  if (date < PUBLIC_FROM) return null;
  load();
  const file = path.join(OUT, `${date}.json`);
  const old = readJson(file) || { date, rule: REC_CALLS.RULE_SUMMARY, calls: [] };
  const liveProps = readJson(path.join(DIR, `props-${date}.json`));
  const activeKeys = Array.isArray(liveProps) && liveProps.length
    ? new Set(liveProps.filter(x => x.market === "WR_REC_YARDS" && !x.sidelined).map(x => `${x.game_id}|${norm(x.player)}`))
    : null;
  const PROPS_MODEL = require("./lib/nfl-props-model");
  const injList = readJson(path.join(DIR, `injuries-${date}.json`));
  const injByTeamPlayer = new Map();
  if (Array.isArray(injList)) {
    for (const r of injList) {
      if (r && r.player) injByTeamPlayer.set(`${r.team}|${norm(r.player)}`, r);
    }
  }
  const liveByKey = new Map();
  if (Array.isArray(liveProps)) {
    for (const x of liveProps) {
      if (x.market === "WR_REC_YARDS") liveByKey.set(`${x.game_id}|${norm(x.player)}`, x);
    }
  }
  const picksList = readJson(path.join(DIR, `picks-${date}.json`));
  const pickByGame = new Map();
  if (Array.isArray(picksList)) for (const g of picksList) if (g && g.game_id) pickByGame.set(g.game_id, g);
  const matchupsRaw = readJson(path.join(DIR, "matchups", `${date}.json`));
  const matchupByGame = new Map();
  const matchupsArr = Array.isArray(matchupsRaw) ? matchupsRaw : ((matchupsRaw && matchupsRaw.games) || []);
  for (const g of matchupsArr) if (g && g.game_id) matchupByGame.set(g.game_id, g);

  const isAvailable = r => !activeKeys || NOW >= r._kick || activeKeys.has(`${r.game_id}|${norm(r.player)}`);
  const firstKick = Math.min(...PROPS.filter(r => r.date === date).map(r => Date.parse(r.kickoff_utc)).filter(Number.isFinite));

  let calls = Array.isArray(old.calls) ? old.calls : [];
  const frozen = Number.isFinite(firstKick) && NOW >= firstKick;

  if (!calls.length || !frozen) {
    const pool = reads(date, () => Number.isFinite(firstKick) ? firstKick : Infinity).filter(isAvailable);
    const windByGame = new Map();
    const gids = [...new Set(pool.map(r => r.game_id).filter(Boolean))];
    await Promise.all(gids.map(async gid => {
      windByGame.set(gid, await gameWindMph(date, pickByGame.get(gid), matchupByGame.get(gid)));
    }));
    const candidates = pool.map(r => {
      const key = `${r.game_id}|${norm(r.player)}`;
      const lp = liveByKey.get(key) || {};
      const od = oddsAt(date, r.player, r._cap, r._kick);
      const line = od.line != null ? od.line : num(lp.line);
      const over_price = od.over_price != null ? od.over_price : num(lp.over_price);
      const under_price = od.under_price != null ? od.under_price : num(lp.under_price);
      const avail = lp.availability_flag !== undefined
        ? { flag: lp.availability_flag, label: lp.availability_label || "", blocks_wr_over: !!lp.blocks_wr_over, status: lp.injury_status || "", injury: lp.injury_note || "" }
        : PROPS_MODEL.classifyAvailability(injByTeamPlayer.get(`${r.team}|${norm(r.player)}`));
      return {
        date,
        game_id: r.game_id,
        matchup: r.matchup,
        kickoff_utc: r.kickoff_utc,
        player: r.player,
        team: r.team,
        opponent: r.opponent,
        position: r.position || "WR",
        depth: r.depth || lp.depth || "",
        model_version: r.model_version || lp.model_version || PROPS_MODEL.MODEL_VERSION,
        projection: Math.round(r.projection * 10) / 10,
        rate_used: num(r.rate_used),
        expected_volume: num(r.expected_volume),
        opp_adjustment: num(r.opp_adjustment),
        games_played: num(r.games_played),
        line,
        over_price,
        under_price,
        books: od.books || num(lp.books),
        read_at: r.captured_at,
        price_at: od.price_at || lp.line_captured_at || null,
        sidelined: !!lp.sidelined,
        wind_mph: num(lp.wind_mph) != null ? num(lp.wind_mph) : (windByGame.get(r.game_id) ?? null),
        availability_flag: avail.flag,
        availability_label: avail.label,
        injury_status: avail.status,
        injury_note: avail.injury,
        blocks_wr_over: !!avail.blocks_wr_over
      };
    });
    const selected = REC_CALLS.selectDay(candidates);
    calls = selected.map(s => ({
      date,
      game_id: s.game_id,
      matchup: s.matchup,
      kickoff_utc: s.kickoff_utc,
      player: s.player,
      team: s.team,
      opponent: s.opponent,
      depth: s.depth,
      side: s.side,
      line: s.line,
      projection: s.projection,
      gap: s.gap,
      wind_mph: s.wind_mph,
      price: s.price,
      books: s.books,
      model_version: s.model_version,
      read_at: s.read_at,
      price_at: s.price_at
    }));
  }

  calls = calls.map(c => gradePick(c, date));
  const doc = {
    date,
    updated_at: new Date().toISOString(),
    frozen,
    first_kickoff_utc: Number.isFinite(firstKick) ? new Date(firstKick).toISOString() : null,
    rule: REC_CALLS.RULE_SUMMARY,
    calls
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc, null, 2) + "\n");
  console.log(`rec picks ${date}: ${calls.length} official call(s)${frozen ? " [frozen]" : " [pre-kickoff]"}`);
  return doc;
}

function rebuildRecord() {
  fs.mkdirSync(OUT, { recursive: true });
  const files = fs.readdirSync(OUT).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  let picks = 0, graded = 0, won = 0, lost = 0, push = 0, voidN = 0, units = 0;
  const days = [];
  for (const f of files) {
    const doc = readJson(path.join(OUT, f));
    if (!doc || doc.date < PUBLIC_FROM || !Array.isArray(doc.calls) || !doc.calls.length) continue;
    let dw = 0, dl = 0, dp = 0, dv = 0, du = 0, dGraded = 0;
    for (const c of doc.calls) {
      picks++;
      if (c.result === "W") { won++; dw++; graded++; dGraded++; if (c.units != null) { units += c.units; du += c.units; } }
      else if (c.result === "L") { lost++; dl++; graded++; dGraded++; if (c.units != null) { units += c.units; du += c.units; } }
      else if (c.result === "P") { push++; dp++; graded++; dGraded++; }
      else if (c.result === "void") { voidN++; dv++; }
    }
    days.push({
      date: doc.date,
      won: dw, lost: dl, push: dp, void: dv,
      units: Math.round(du * 100) / 100,
      graded: dGraded > 0,
      calls: doc.calls
    });
  }
  const rec = {
    updated_at: new Date().toISOString(),
    since: PUBLIC_FROM,
    rule: "official",
    label: `Leo's Official WR1/WR2 Receiving Yards Calls, 1 unit each at the posted price`,
    picks, graded, won, lost, push, void: voidN,
    units: Math.round(units * 100) / 100,
    days
  };
  fs.writeFileSync(path.join(OUT, "record.json"), JSON.stringify(rec, null, 2) + "\n");
  patchResultsPage(rec);
  return rec;
}

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function patchResultsPage(rec) {
  if (!fs.existsSync(RESULTS_PAGE)) return;
  let html = fs.readFileSync(RESULTS_PAGE, "utf8");
  const start = "<!--leo-rec-->", end = "<!--/leo-rec-->";
  if (!html.includes(start) || !html.includes(end)) return;
  const u = (rec.units > 0 ? "+" : "") + rec.units.toFixed(2) + "u";
  const uCls = rec.units > 0.004 ? "pos" : rec.units < -0.004 ? "neg" : "flat";
  const recStr = rec.graded ? `${rec.won}-${rec.lost}${rec.push ? "-" + rec.push : ""}` : "0-0";
  const countTxt = rec.graded < 50 ? `${rec.graded} of 50 graded` : `${rec.graded} graded`;
  const allRows = rec.days.slice().reverse().flatMap(d => d.calls.map(c => ({ ...c, date: d.date })));
  const rowsHtml = allRows.map(c => {
    const resTxt = c.result === "W" ? '<span class="ok">Won</span>' : c.result === "L" ? '<span class="no">Lost</span>' : c.result === "P" ? "Push" : c.result === "void" ? "Void" : "Pend.";
    const uTxt = c.units == null ? "—" : `${c.units > 0 ? "+" : ""}${c.units.toFixed(2)}u`;
    return `<tr><td>${esc(c.date.slice(5))}</td><td><b>${esc(c.player)}</b> <span class="dim">${esc(c.team)}</span></td><td>${c.side === "over" ? "O" : "U"} ${esc(c.line)}</td><td class="n">${esc(REC_CALLS.fmtPrice(c.price))}</td><td class="n">${esc(c.projection)}</td><td class="n">${c.actual != null ? esc(c.actual) : "—"}</td><td class="n">${resTxt}</td><td class="n">${uTxt}</td></tr>`;
  }).join("");
  const logHtml = allRows.length
    ? `<details class="sep-log"><summary>WR Receiving Yards log (${allRows.length})</summary><div class="sep-tbl-wrap"><table class="mini-tbl"><thead><tr><th>Date</th><th>Player</th><th>Call</th><th class="n">Odds</th><th class="n">Leo</th><th class="n">Act</th><th class="n">Res</th><th class="n">Units</th></tr></thead><tbody>${rowsHtml}</tbody></table></div></details>`
    : "";
  const block = `${start}<article class="sep-card" id="rec-picks" aria-label="Official WR Receiving Yards Calls"><div class="sep-head"><span class="sep-lab">Official WR Rec Yards &middot; since Dec 6</span><a class="sep-link" href="/nfl/receiving-yards/">Projections &rarr;</a></div><div class="sep-stat"><span class="sep-rec">${recStr}</span><span class="kpi-unit ${uCls}">${esc(u)}</span><span class="sep-sample">${countTxt}</span></div><p class="sep-desc">Leo's receiving yards calls for WR1s and WR2s, locked before kickoff. ${rec.picks ? "" : "First official slate: Week 13 Sunday (Dec 6)."}</p>${logHtml}</article>${end}`;
  const re = new RegExp(`${start}[\\s\\S]*?${end}`);
  html = html.replace(re, block);
  fs.writeFileSync(RESULTS_PAGE, html);
}

async function main() {
  const args = process.argv.slice(2).filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a));
  const dates = args.length ? args : [etDate(NOW - 864e5), etDate(NOW)];
  for (const d of dates) await build(d);
  const rec = rebuildRecord();
  console.log(`rec record: ${rec.won}-${rec.lost}${rec.push ? "-" + rec.push : ""} (${rec.units >= 0 ? "+" : ""}${rec.units}u) across ${rec.picks} calls`);
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { build, rebuildRecord, gameWindMph };
