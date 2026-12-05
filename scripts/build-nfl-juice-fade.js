#!/usr/bin/env node
/**
 * NFL Heavy-Juice Fade Separate Tracker — frozen at first kickoff, graded next morning.
 * Effective JUICE_FADE_FROM = "2026-12-06" (Week 13 Sunday; cross-sport parity with NBA).
 *
 *   node scripts/build-nfl-juice-fade.js [YYYY-MM-DD ...]   (default: yesterday and today, Eastern)
 *
 * Sources:
 *   - Leo projections: data/nfl/prop-prediction-history.csv (QB_PASS_YARDS, RB_RUSH_YARDS, WR_REC_YARDS)
 *   - Book lines/prices: data/nfl/odds-history-props.csv (captured <= read + 15m, <= kickoff)
 *   - Sidelined & depth check: data/nfl/props-<date>.json
 *   - Official WR Rec Yards exclusions: data/nfl/rec-picks/<date>.json
 *   - Graded results: data/nfl/nfl-props-graded.csv
 *
 * Writes:
 *   - data/nfl/juice-fade/<date>.json
 *   - data/nfl/juice-fade/record.json
 *   - Updates <!--leo-nfl-jf-->...<!--/leo-nfl-jf--> on nfl/results/index.html
 */
"use strict";
const fs = require("fs");
const path = require("path");
const JF = require("./lib/nfl-juice-fade");

const ROOT = path.join(__dirname, "..");
const DIR = path.join(ROOT, "data/nfl");
const REC_DIR = path.join(DIR, "rec-picks");
const OUT = path.join(DIR, "juice-fade");
const PUBLIC_FROM = JF.JUICE_FADE_FROM; // "2026-12-06"
const RESULTS_PAGE = path.join(ROOT, "nfl/results/index.html");
const ALLOW_MS = 15 * 60 * 1000;
const NOW = Number(process.env.NFL_JF_NOW_MS) || Date.now();

const MK_SHORT = {
  QB_PASS_YARDS: "Pass Yds",
  RB_RUSH_YARDS: "Rush Yds",
  WR_REC_YARDS: "Rec Yds"
};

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
const norm = JF.normName;
const etDate = ms => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const num = v => { const x = parseFloat(v); return Number.isFinite(x) ? x : null; };

const ELIGIBLE_SET = new Set(JF.ELIGIBLE_MARKETS);
let PROPS = null, ODDS = null, GRADED = null;
function load() {
  if (PROPS) return;
  PROPS = readCsv(path.join(DIR, "prop-prediction-history.csv")).filter(r => ELIGIBLE_SET.has(r.market));
  ODDS = readCsv(path.join(DIR, "odds-history-props.csv")).filter(r => ELIGIBLE_SET.has(r.market));
  GRADED = readCsv(path.join(DIR, "nfl-props-graded.csv")).filter(r => ELIGIBLE_SET.has(r.market));
}

function reads(date, cutoffFor) {
  const best = new Map();
  for (const r of PROPS) {
    if (r.date !== date) continue;
    const cap = Date.parse(r.captured_at), kick = Date.parse(r.kickoff_utc);
    if (!Number.isFinite(cap) || !Number.isFinite(kick) || !(cap < cutoffFor(kick))) continue;
    const proj = num(r.projection);
    if (proj == null) continue;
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
  const g = GRADED.find(x => x.date === date && x.market === p.market && norm(x.player) === norm(p.player) && x.game_id === p.game_id && !x.excluded);
  if (!g || g.actual === "") {
    const dayGraded = GRADED.some(x => x.date === date && x.game_id === p.game_id);
    return dayGraded ? { ...p, actual: null, result: "void", units: 0 } : { ...p, actual: null, result: null, units: null };
  }
  const actual = num(g.actual);
  if (actual == null) return { ...p, actual: null, result: null, units: null };
  if (actual === p.line) return { ...p, actual, result: "P", units: 0 };
  const won = p.side === "over" ? actual > p.line : actual < p.line;
  const units = p.price == null ? null : Math.round((won ? JF.payout(p.price) : -1) * 100) / 100;
  return { ...p, actual, result: won ? "W" : "L", units };
}

function build(date) {
  if (date < PUBLIC_FROM) return null;
  load();
  const file = path.join(OUT, `${date}.json`);
  const old = readJson(file) || { date, rule: JF.RULE_SUMMARY, calls: [] };
  const liveProps = readJson(path.join(DIR, `props-${date}.json`));
  const activeKeys = Array.isArray(liveProps) && liveProps.length
    ? new Set(liveProps.filter(x => ELIGIBLE_SET.has(x.market) && !x.sidelined).map(x => `${x.game_id}|${x.market}|${norm(x.player)}`))
    : null;
  const liveByKey = new Map();
  if (Array.isArray(liveProps)) {
    for (const x of liveProps) {
      if (ELIGIBLE_SET.has(x.market)) liveByKey.set(`${x.game_id}|${x.market}|${norm(x.player)}`, x);
    }
  }
  const isAvailable = r => !activeKeys || NOW >= r._kick || activeKeys.has(`${r.game_id}|${r.market}|${norm(r.player)}`);
  const firstKick = Math.min(...PROPS.filter(r => r.date === date).map(r => Date.parse(r.kickoff_utc)).filter(Number.isFinite));

  // Exclude any (player, WR_REC_YARDS) already locked as an Official WR Rec Yards call
  const recDoc = readJson(path.join(REC_DIR, `${date}.json`));
  const excludeKeys = new Set();
  for (const c of (recDoc && recDoc.calls) || []) {
    excludeKeys.add(`${norm(c.player)}|WR_REC_YARDS`);
    if (c.game_id) excludeKeys.add(`${c.game_id}|${norm(c.player)}|WR_REC_YARDS`);
  }

  let calls = Array.isArray(old.calls) ? old.calls : [];
  const frozen = Number.isFinite(firstKick) && NOW >= firstKick;

  if (!calls.length || !frozen) {
    const pool = reads(date, () => Number.isFinite(firstKick) ? firstKick : Infinity).filter(isAvailable);
    const candidates = pool.map(r => {
      const key = `${r.game_id}|${r.market}|${norm(r.player)}`;
      const lp = liveByKey.get(key) || {};
      const od = oddsAt(date, r.market, r.player, r._cap, r._kick);
      const line = od.line != null ? od.line : num(lp.line);
      const over_price = od.over_price != null ? od.over_price : num(lp.over_price);
      const under_price = od.under_price != null ? od.under_price : num(lp.under_price);
      return {
        date,
        game_id: r.game_id,
        matchup: r.matchup,
        kickoff_utc: r.kickoff_utc,
        player: r.player,
        team: r.team,
        opponent: r.opponent,
        position: r.position || lp.position || "",
        depth: r.depth || lp.depth || "",
        market: r.market,
        model_version: r.model_version || lp.model_version || "leo-nflprop-v3",
        projection: Math.round(r.projection * 10) / 10,
        games_played: num(r.games_played) ?? num(lp.games_played),
        line,
        over_price,
        under_price,
        books: od.books || num(lp.books),
        read_at: r.captured_at,
        price_at: od.price_at || lp.line_captured_at || null,
        sidelined: !!lp.sidelined
      };
    });
    calls = JF.selectJuiceFadeSlate(candidates, { excludeKeys });
  }

  calls = calls.map(c => gradePick(c, date));
  const doc = {
    date,
    updated_at: new Date().toISOString(),
    frozen,
    first_kickoff_utc: Number.isFinite(firstKick) ? new Date(firstKick).toISOString() : null,
    rule: JF.RULE_SUMMARY,
    eligible_markets: JF.ELIGIBLE_MARKETS,
    calls
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc, null, 2) + "\n");
  console.log(`nfl juice fade ${date}: ${calls.length} call(s)${frozen ? " [frozen]" : " [pre-kickoff]"}`);
  return doc;
}

function rebuildRecord() {
  fs.mkdirSync(OUT, { recursive: true });
  const files = fs.readdirSync(OUT).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  let picks = 0, graded = 0, won = 0, lost = 0, push = 0, voidN = 0, units = 0;
  const by_market = {};
  const days = [];
  for (const f of files) {
    const doc = readJson(path.join(OUT, f));
    if (!doc || doc.date < PUBLIC_FROM || !Array.isArray(doc.calls) || !doc.calls.length) continue;
    let dw = 0, dl = 0, dp = 0, dv = 0, du = 0, dGraded = 0;
    for (const c of doc.calls) {
      picks++;
      const mk = c.market || "UNKNOWN";
      if (!by_market[mk]) by_market[mk] = { won: 0, lost: 0, push: 0, units: 0 };
      if (c.result === "W") { won++; dw++; graded++; dGraded++; by_market[mk].won++; if (c.units != null) { units += c.units; du += c.units; by_market[mk].units += c.units; } }
      else if (c.result === "L") { lost++; dl++; graded++; dGraded++; by_market[mk].lost++; if (c.units != null) { units += c.units; du += c.units; by_market[mk].units += c.units; } }
      else if (c.result === "P") { push++; dp++; graded++; dGraded++; by_market[mk].push++; }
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
  for (const k of Object.keys(by_market)) by_market[k].units = Math.round(by_market[k].units * 100) / 100;
  const rec = {
    updated_at: new Date().toISOString(),
    since: PUBLIC_FROM,
    rule: JF.RULE_SUMMARY,
    bar: "50 graded calls with positive units and win rate above market no-vig before considering promotion",
    eligible_markets: JF.ELIGIBLE_MARKETS,
    picks, graded, won, lost, push, void: voidN,
    units: Math.round(units * 100) / 100,
    by_market,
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
  const start = "<!--leo-nfl-jf-->", end = "<!--/leo-nfl-jf-->";
  if (!html.includes(start) || !html.includes(end)) return;
  const u = (rec.units > 0 ? "+" : "") + rec.units.toFixed(2) + "u";
  const uCls = rec.units > 0.004 ? "pos" : rec.units < -0.004 ? "neg" : "flat";
  const recStr = rec.graded ? `${rec.won}-${rec.lost}${rec.push ? "-" + rec.push : ""}` : "0-0";
  const countTxt = rec.graded < 50 ? `${rec.graded} of 50 graded` : `${rec.graded} graded`;
  const allRows = rec.days.slice().reverse().flatMap(d => d.calls.map(c => ({ ...c, date: d.date })));
  const rowsHtml = allRows.map(c => {
    const resTxt = c.result === "W" ? '<span class="ok">Won</span>' : c.result === "L" ? '<span class="no">Lost</span>' : c.result === "P" ? "Push" : c.result === "void" ? "Void" : "Pend.";
    const uTxt = c.units == null ? "&mdash;" : `${c.units > 0 ? "+" : ""}${c.units.toFixed(2)}u`;
    const sd = c.side === "over" ? "O" : "U";
    const jSd = c.juiced_side === "over" ? "O" : "U";
    const mk = MK_SHORT[c.market] || c.market;
    return `<tr><td>${esc(c.date.slice(5))}</td><td><b>${esc(c.player)}</b> <span class="dim">${esc(c.team)}</span> &middot; ${sd} ${esc(c.line)} ${esc(mk)} <span class="dim">(fade ${jSd} ${esc(JF.fmtPrice(c.juiced_price))})</span></td><td class="n">${esc(JF.fmtPrice(c.price))}</td><td class="n">${esc(c.projection)}</td><td class="n">${c.actual != null ? esc(c.actual) : "&mdash;"}</td><td class="n">${resTxt}</td><td class="n">${uTxt}</td></tr>`;
  }).join("");
  const logHtml = allRows.length
    ? `<details class="sep-log"><summary>NFL Juice Fade log (${allRows.length})</summary><div class="sep-tbl-wrap"><table class="mini-tbl"><thead><tr><th>Date</th><th>Player &amp; Fade</th><th class="n">Odds</th><th class="n">Leo</th><th class="n">Act</th><th class="n">Res</th><th class="n">Units</th></tr></thead><tbody>${rowsHtml}</tbody></table></div></details>`
    : "";
  const block = `${start}<article class="sep-card" id="juice-fade" aria-label="NFL Prop Juice Fades (Separate)"><div class="sep-head"><span class="sep-lab">Prop Juice Fades (Separate) &middot; since Dec 6</span><a class="sep-link" href="/nfl/tools/player-props/#juice-fade-box">Live Board &rarr;</a></div><div class="sep-stat"><span class="sep-rec">${recStr}</span><span class="kpi-unit ${uCls}">${esc(u)}</span><span class="sep-sample">${countTxt}</span></div><p class="sep-desc">Opposite plus-money side (+100 to +250) when the other side is heavily juiced (-135+) and Leo favors our side (50%+ &amp; +3% edge, up to 3/day). Tracked separately from Official Calls.${rec.picks ? "" : " First slate: Week 13 Sunday (Dec 6)."}</p>${logHtml}</article>${end}`;
  const re = new RegExp(`${start}[\\s\\S]*?${end}`);
  html = html.replace(re, block);
  fs.writeFileSync(RESULTS_PAGE, html);
}

function main() {
  const args = process.argv.slice(2).filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a));
  const dates = args.length ? args : [etDate(NOW - 864e5), etDate(NOW)];
  for (const d of dates) build(d);
  const rec = rebuildRecord();
  console.log(`nfl juice fade record: ${rec.won}-${rec.lost}${rec.push ? "-" + rec.push : ""} (${rec.units >= 0 ? "+" : ""}${rec.units}u) across ${rec.picks} calls`);
}

if (require.main === module) main();
module.exports = { build, rebuildRecord, patchResultsPage };
