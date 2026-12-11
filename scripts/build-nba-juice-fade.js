#!/usr/bin/env node
/**
 * NBA Heavy-Juice Fade Prop Tracker (SEPARATE from Official Prop Calls).
 * Effective JUICE_FADE_FROM = "2026-12-05" (Lynold, 2026-12-04).
 *
 *   node scripts/build-nba-juice-fade.js [YYYY-MM-DD ...]   (default: yesterday & today, Eastern)
 *
 * Rules live in scripts/lib/nba-prop-calls.js (single source of truth):
 * - Triggers when one side of a PTS/REB/AST prop is heavily juiced (-135 or heavier),
 *   the opposite side is plus-money (+100 to +250), AND Leo favors the opposite side
 *   (model_p >= 50%) with >= +3% edge vs book implied odds (same health/sample/steam guards).
 * - Excludes any (player_id, market) already locked in tonight's Official Prop Calls.
 * - Caps at Top 3/night (max 1 per player), locks pre-tip on morning odds, grades flat 1u
 *   from data/nba/boxscores/<date>.json (DNP = void, exact line = push).
 * - Writes data/nba/juice-fade/<date>.json and data/nba/juice-fade/record.json.
 *   Never counted in Official Prop Calls or Official ML Picks.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const CALLS = require("./lib/nba-prop-calls");

const ROOT = path.join(__dirname, "..");
const NBA = path.join(ROOT, "data/nba");
const PROJ_DIR = path.join(NBA, "prop-proj");
const LINE_DIR = path.join(NBA, "prop-lines");
const BOX_DIR = path.join(NBA, "boxscores");
const OFF_DIR = path.join(NBA, "prop-picks");
const OUT = path.join(NBA, "juice-fade");
const NOW = Number(process.env.NBA_PROP_NOW_MS) || Date.now();

const readJson = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return null; } };
const num = v => { if (v === "" || v == null) return null; const x = Number(v); return Number.isFinite(x) ? x : null; };
const r1 = x => (x == null || !Number.isFinite(x)) ? null : Math.round(x * 10) / 10;
const r2 = x => (x == null || !Number.isFinite(x)) ? null : Math.round(x * 100) / 100;
const etDate = ms => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  if (!lines.length) return [];
  const head = lines.shift().split(",");
  return lines.map(l => {
    const c = []; let cur = "", q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === ",") { c.push(cur); cur = ""; }
      else cur += ch;
    }
    c.push(cur);
    return Object.fromEntries(head.map((h, i) => [h, c[i] ?? ""]));
  });
}

function statOf(row, mk) {
  if (mk === "pts") return row[3];
  if (mk === "reb") return row[4];
  if (mk === "ast") return row[5];
  return row[3] + row[4] + row[5];
}

let LOG_CACHE = null;
function loadLogMap(date) {
  if (!LOG_CACHE) LOG_CACHE = readJson(path.join(NBA, "player-log.json")) || { players: [] };
  const map = new Map();
  for (const p of LOG_CACHE.players || []) {
    map.set(String(p.id), (p.log || []).filter(g => g[0] < date).slice(-20));
  }
  return map;
}

function loadCandidates(date) {
  const projFile = path.join(PROJ_DIR, `${date}.csv`);
  if (!fs.existsSync(projFile)) return [];
  const latestProj = new Map();
  for (const r of parseCsv(fs.readFileSync(projFile, "utf8"))) {
    if (r.tip_utc && r.projected_at && r.projected_at >= new Date(r.tip_utc).toISOString()) continue;
    const k = `${r.player_id}|${r.market}`;
    const prev = latestProj.get(k);
    if (!prev || r.projected_at >= prev.projected_at) latestProj.set(k, r);
  }
  const latestLine = new Map();
  const lineFile = path.join(LINE_DIR, `${date}.csv`);
  if (fs.existsSync(lineFile)) {
    for (const r of parseCsv(fs.readFileSync(lineFile, "utf8"))) {
      if (r.tip_utc && r.captured_at && r.captured_at >= new Date(r.tip_utc).toISOString()) continue;
      const k = `${r.athlete_id}|${r.market}`;
      const prev = latestLine.get(k);
      if (!prev || r.captured_at >= prev.captured_at) latestLine.set(k, r);
    }
  }
  const picksDoc = readJson(path.join(NBA, `picks-${date}.json`)) || { games: [] };
  const gameById = new Map((picksDoc.games || []).map(g => [String(g.game_id), g]));
  const logMap = loadLogMap(date);

  const players = new Map();
  for (const r of latestProj.values()) {
    const pid = String(r.player_id);
    if (!players.has(pid)) {
      const g = gameById.get(String(r.game_id));
      const log = logMap.get(pid) || [];
      players.set(pid, {
        id: pid,
        player: r.player || "",
        team: r.team,
        opp: r.opp,
        home: g ? g.home === r.team : false,
        game_id: String(r.game_id),
        tip_utc: r.tip_utc || (g && g.tip_utc) || "",
        status: r.status || "",
        minutes: num(r.minutes),
        games: num(r.games) || log.length,
        log,
        markets: {}
      });
    }
    const entry = players.get(pid);
    const mk = r.market;
    const L = latestLine.get(`${pid}|${mk}`);
    const proj = num(r.projection);
    const line = num(L ? L.line : r.line);
    const openLine = num(L && L.open_line);
    const vals = entry.log.map(row => statOf(row, mk));
    let sd = null;
    if (vals.length >= 4) {
      const mean = vals.reduce((s, x) => s + x, 0) / vals.length;
      sd = r2(Math.sqrt(vals.reduce((s, x) => s + (x - mean) ** 2, 0) / (vals.length - 1)));
    }
    entry.markets[mk] = {
      proj,
      line,
      open_line: openLine,
      line_move: (line != null && openLine != null) ? r1(line - openLine) : null,
      over_odds: num(L && L.price_1),
      under_odds: num(L && L.price_2),
      price_at: L ? L.captured_at : "",
      projected_at: r.projected_at || "",
      sd
    };
  }
  return [...players.values()];
}

function gradeCall(call, box) {
  if (!box || !box.games) return { ...call, actual: call.actual ?? null, actual_minutes: call.actual_minutes ?? null, result: call.result ?? null, units: call.units ?? null };
  const g = box.games.find(x => String(x.game_id) === String(call.game_id));
  if (!g || g.home_score == null || g.away_score == null) {
    return { ...call, actual: call.actual ?? null, actual_minutes: call.actual_minutes ?? null, result: call.result ?? null, units: call.units ?? null };
  }
  const p = (g.players || []).find(x => String(x.id) === String(call.player_id));
  if (!p || p.dnp || !(+p.minutes > 0)) {
    return { ...call, actual: null, actual_minutes: 0, result: "void", units: 0 };
  }
  const s = p.stats || {};
  const pts = +s.points || 0, reb = +s.rebounds || 0, ast = +s.assists || 0;
  const actual = call.market === "pts" ? pts : call.market === "reb" ? reb : call.market === "ast" ? ast : (pts + reb + ast);
  let result, units;
  if (actual === call.line) {
    result = "P"; units = 0;
  } else {
    const won = call.side === "over" ? actual > call.line : actual < call.line;
    result = won ? "W" : "L";
    const pay = CALLS.payout(call.price);
    units = pay == null ? null : r2(won ? pay : -1);
  }
  return { ...call, actual, actual_minutes: +p.minutes, result, units };
}

function build(date) {
  if (date < CALLS.JUICE_FADE_FROM) return null;
  const file = path.join(OUT, `${date}.json`);
  if (CALLS.JUICE_FADE_UNTIL && date > CALLS.JUICE_FADE_UNTIL) {
    const doc = {
      date,
      built_at: new Date(NOW).toISOString(),
      paused: true,
      paused_after: CALLS.JUICE_FADE_UNTIL,
      rule: CALLS.JUICE_RULE_SUMMARY,
      eligible_markets: CALLS.ELIGIBLE_MARKETS,
      calls: []
    };
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(doc, null, 1) + "\n");
    return doc;
  }
  const old = readJson(file) || { date, calls: [] };
  const box = readJson(path.join(BOX_DIR, `${date}.json`));
  const players = loadCandidates(date);
  if (!players.length && !(old.calls && old.calls.length)) return null;

  // Exclude any (player_id, market) already locked as an Official Prop Call
  const offDoc = readJson(path.join(OFF_DIR, `${date}.json`));
  const officialKeys = new Set(((offDoc && offDoc.calls) || []).map(c => `${c.player_id}|${c.market}`));

  const playerById = new Map(players.map(p => [String(p.id), p]));
  const locked = [];
  for (const c of (old.calls || [])) {
    const t = Date.parse(c.tip_utc);
    const tipped = Number.isFinite(t) && NOW >= t;
    if (tipped) { locked.push(c); continue; }
    const cur = playerById.get(String(c.player_id));
    if (cur && CALLS.isInjuredStatus(cur.status)) continue;
    if (officialKeys.has(`${c.player_id}|${c.market}`)) continue;
    const curMk = cur && cur.markets && cur.markets[c.market];
    const closeLine = (curMk && curMk.line != null) ? curMk.line : (c.close_line ?? c.line);
    const clv = (closeLine != null && c.line != null)
      ? r1(c.side === "over" ? (closeLine - c.line) : (c.line - closeLine))
      : (c.clv ?? null);
    locked.push({ ...c, close_line: closeLine, clv });
  }
  const lockedPlayers = new Set(locked.map(c => String(c.player_id)));
  const remainingSlots = Math.max(0, CALLS.JUICE_MAX_PER_DAY - locked.length);

  let fresh = [];
  if (remainingSlots > 0 && players.length) {
    const preTipPlayers = players.filter(p => {
      if (lockedPlayers.has(String(p.id))) return false;
      const t = Date.parse(p.tip_utc);
      return !Number.isFinite(t) || NOW < t;
    });
    fresh = CALLS.selectJuiceFadeSlate(preTipPlayers, {
      maxCount: remainingSlots,
      eligibleMarkets: CALLS.ELIGIBLE_MARKETS,
      excludeKeys: officialKeys
    }).map(c => ({
      ...c,
      close_line: c.line,
      clv: 0,
      locked_at: new Date(NOW).toISOString()
    }));
  }

  const calls = [...locked, ...fresh]
    .sort((a, b) => (b.edge - a.edge) || (a.juiced_price - b.juiced_price) || String(a.player).localeCompare(String(b.player)))
    .map(c => gradeCall(c, box));

  const doc = {
    date,
    built_at: new Date(NOW).toISOString(),
    rule: CALLS.JUICE_RULE_SUMMARY,
    eligible_markets: CALLS.ELIGIBLE_MARKETS,
    calls
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc, null, 1) + "\n");
  console.log(`nba juice fade ${date}: ${calls.length ? calls.map(c => `${c.player} fade ${c.juiced_side.toUpperCase()} (${CALLS.fmtPrice(c.juiced_price)}) -> ${c.side.toUpperCase()} ${c.line} ${c.market.toUpperCase()} (${CALLS.fmtPrice(c.price)})${c.result ? " " + c.result : ""}`).join(", ") : "none"}`);
  return doc;
}

function record() {
  fs.mkdirSync(OUT, { recursive: true });
  const R = {
    since: CALLS.JUICE_FADE_FROM,
    built_at: new Date(NOW).toISOString(),
    rule: CALLS.JUICE_RULE_SUMMARY,
    bar: "50 graded calls with positive units and win rate above market no-vig before considering promotion",
    eligible_markets: CALLS.ELIGIBLE_MARKETS,
    picks: 0,
    graded: 0,
    won: 0,
    lost: 0,
    push: 0,
    void: 0,
    units: 0,
    roi: null,
    by_market: {},
    before_test: {
      note: "Nov 27 to Dec 4 walk-forward check before rule went live (reference only, never added to live totals)",
      graded: 21, won: 11, lost: 10, units: 3.19, roi: 15.2
    },
    days: []
  };
  const files = fs.existsSync(OUT)
    ? fs.readdirSync(OUT).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
    : [];
  for (const f of files) {
    const date = f.slice(0, 10);
    if (date < CALLS.JUICE_FADE_FROM) continue;
    const d = readJson(path.join(OUT, f));
    const cs = (d && d.calls) || [];
    if (!cs.length) continue;
    const day = { date, won: 0, lost: 0, push: 0, void: 0, units: 0, graded: cs.every(c => c.result), calls: cs };
    for (const c of cs) {
      R.picks++;
      const mk = c.market || "other";
      const M = R.by_market[mk] || (R.by_market[mk] = { picks: 0, graded: 0, won: 0, lost: 0, push: 0, void: 0, units: 0 });
      M.picks++;
      if (c.result === "void") { R.void++; M.void++; day.void++; continue; }
      if (c.result === "P") { R.push++; M.push++; day.push++; continue; }
      if (!c.result) continue;
      R.graded++; M.graded++;
      if (c.result === "W") { R.won++; M.won++; day.won++; }
      else { R.lost++; M.lost++; day.lost++; }
      if (c.units != null) {
        R.units = r2(R.units + c.units);
        M.units = r2(M.units + c.units);
        day.units = r2(day.units + c.units);
      }
    }
    R.days.push(day);
  }
  R.roi = R.graded ? r1((R.units / R.graded) * 100) : null;
  fs.writeFileSync(path.join(OUT, "record.json"), JSON.stringify(R, null, 1) + "\n");
  console.log(`nba juice fade record: ${R.won}-${R.lost}${R.push ? `-${R.push}` : ""}, ${R.units >= 0 ? "+" : ""}${R.units.toFixed(2)}u (${R.graded} of 50 graded)`);
  return R;
}

if (require.main === module) {
  let dates = process.argv.slice(2).filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a));
  if (!dates.length) dates = [etDate(NOW - 864e5), etDate(NOW)];
  for (const d of [...new Set(dates)]) build(d);
  record();
}

module.exports = { build, record };
