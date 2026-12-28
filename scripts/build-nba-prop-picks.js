#!/usr/bin/env node
/**
 * NBA Player Prop Official Calls: selection, pre-tip freezing, boxscore grading,
 * and public unit ledger (effective OFFICIAL_FROM = "2026-11-30").
 *
 *   node scripts/build-nba-prop-picks.js [YYYY-MM-DD ...]   (default: yesterday & today, Eastern)
 *
 * Rules live in scripts/lib/nba-prop-calls.js (single source of truth).
 * - Selects up to 3 Official Calls per night (max 1 prop per player), strictly before tip.
 * - Freezes each call at its game's tip_utc so locked calls are never rewritten post-tip.
 * - Grades settled games from data/nba/boxscores/<date>.json: flat 1u at captured DraftKings
 *   side odds; DNP = void (0u), exact line = push (0u).
 * - Writes data/nba/prop-picks/<date>.json and data/nba/prop-picks/record.json.
 *
 * DraftKings lines and odds are strictly for edge filtering and grading — never model inputs.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const CALLS = require("./lib/nba-prop-calls");
let OFF_INJ = null;
try { OFF_INJ = require("./lib/nba-official-injuries"); } catch (e) {}
const normName = s => OFF_INJ && OFF_INJ.normName ? OFF_INJ.normName(s) : String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

const PUBLIC_RECORD_FROM = "2026-12-16";
const MODEL_CALLS_OFF_FROM = "2026-12-16";

const ROOT = path.join(__dirname, "..");
const NBA = path.join(ROOT, "data/nba");
const PROJ_DIR = path.join(NBA, "prop-proj");
const LINE_DIR = path.join(NBA, "prop-lines");
const BOX_DIR = path.join(NBA, "boxscores");
const OUT = path.join(NBA, "prop-picks");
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

/** Build pre-tip player candidate objects for `date` from prop-proj + prop-lines + player-log. */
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
      const k = `${r.game_id}|${r.athlete_id}|${r.market}`;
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
    const L = latestLine.get(`${r.game_id}|${pid}|${mk}`);
    const proj = num(r.projection);
    const line = num(L ? L.line : null);
    const openLine = num(L && L.open_line);
    const vals = entry.log.filter(row => Number(row[2]) > 0 && row[3] != null).map(row => statOf(row, mk)).filter(v => v != null && Number.isFinite(v));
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
  // Team absence context for the step-up Under guard (leo-nbaprop-v3.1) lives in the props feed, not the projection log.
  const feed = readJson(path.join(NBA, `props-${date}.json`)) || readJson(path.join(NBA, "props-today.json"));
  if (feed && feed.date === date && Array.isArray(feed.players)) {
    const fm = new Map(feed.players.map(p => [String(p.id), p]));
    for (const e of players.values()) {
      const f = fm.get(e.id); if (!f) continue;
      e.team_absent_min = f.team_absent_min; e.out_creator = f.out_creator; e.out_scorer = f.out_scorer; e.out_rebounder = f.out_rebounder;
    }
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


// Leans become Official Prop Calls from 2026-12-16 (Lynold, Wed 2026-12-16 1:54am ET: "i want to make these leans
// official props starting for 12/16/26 games"; he chose "Official from tonight" over a separate record or a test).
// Each game's top leans (the "Leo's numbers vs the line" section, scripts/lib/nba-focus-data.js getPropLeans) are
// added here as calls with source "lean", frozen the first time they are seen before tip with a line and a price,
// graded like every other call (flat 1u at the captured price) and counted in record.json.
const LEANS_OFFICIAL_FROM = "2026-12-16";
const { leansPublic } = require("./lib/lean-cutover");
const LEANS_PER_GAME = 5;
// Best 5, not first 5 (Lynold, 2026-12-16 9:14am: "I'm looking for the best 5 locks of each game"): until 90 minutes
// before tip every run takes the game's current top 5 by Leo's lean score (gap in standard deviations, plus the step up
// bonus, the same order as the matchup page), each at the current line and price, so the graded line is the line at the cutoff.
// From 90 minutes before tip the five are final, so board posts made about an hour before tip never change.
const LEAN_FINAL_MS = 90 * 60 * 1000;
const LEAN_RULES_FROM = "2026-12-17";
const LEAN_MAX_JUICE = -165;
// Item 9 (Lynold approval, 2026-12-20): enforce 20+ projected minutes and cap official leans at Top 3 per game.
// Prior Dec 16-19 graded calls stay untouched.
const LEAN_V2_FROM = "2026-12-20";
const LEAN_MIN_MINUTES = 20;
const LEANS_PER_GAME_V2 = 3;
// Lynold approval (2026-12-22): tighten NBA prop lean price cap from -165 to -150 (skip calls priced worse than -150, i.e. <= -151).
// Prior Dec 16-21 graded calls stay untouched.
const LEAN_JUICE_CAP_V2_FROM = "2026-12-22";
const LEAN_MAX_JUICE_V2 = -150;
// Lynold override (2026-12-22, Morez Johnson Jr. U6.5 REB with DAL missing 59.8 starter min):
// enforce Step-Up Under Guard on NBA prop leans from 2026-12-23 onward (prior Dec 16-22 graded calls untouched).
const LEAN_STEPUP_GUARD_FROM = "2026-12-23";
// Lynold override (2026-12-23, Isaac Okoro O1.5 AST +0.3 @ -144): enforce minimum gap floors and +2% EV over posted price.
const LEAN_QUALITY_V3_FROM = "2026-12-24";
const LEAN_MIN_GAP = { pts: 1.5, reb: 0.8, ast: 0.8, pra: 2.0 };
const LEAN_DEF_SD = { pts: 6.2, reb: 2.4, ast: 2.2, pra: 8.2 };
const LEAN_MIN_EV = 0.02;
// Audit fix (2026-12-25, Lynold): lean_score < 0.42 went 31-38 (44.9%, -14.87u) Dec 16-25.
// Require lean_score >= 0.45 from 2026-12-26 onward so weak filler calls never dilute the official record.
const LEAN_MIN_SCORE_FROM = "2026-12-26";
const LEAN_MIN_SCORE = 0.45;
// Monday rule change (Lynold, 2026-12-28): flip from score >= 0.45 (49.9%, -35.59u Dec 1-27; extreme-gap adverse selection)
// to score < 0.45 (51.8% with Anti-Steam Dec 1-27, 57-35 +14.96u Dec 25-27). Applies from 2026-12-28 onward; prior dates untouched.
const LEAN_MAX_SCORE_FROM = "2026-12-28";
const LEAN_MAX_SCORE = 0.45;
// Minutes check (Lynold, 2026-12-26 night, Cameron Boozer O3.5 AST: "that minutes should had voided that", then
// "just implement now", so live from the next day's games without the usual Monday wait): no lean, either side, on a
// player just back from 10+ days out while Leo projects 4+ minutes more than he has averaged since returning.
// His first game back has no minutes to compare, so it is skipped too.
const LEAN_MINUTES_CHECK_FROM = "2026-12-27";
const LEAN_RETURN_GAP_DAYS = 10;
const LEAN_RETURN_GAMES = 5;      // "just back" lasts his first five games
const LEAN_RETURN_MIN_JUMP = 4;
// V4 guards (Lynold approval, 2026-12-26 night, effective 2026-12-27 — prior graded history untouched):
// 1. Assist Overs require 26+ projected minutes and 12+ games (blocks bench/fringe-rotation blowups like KPJ 5m, Shead 17m).
// 2. PRA Unders get the Step-Up Under Guard when a scorer/creator or 24+ mpg teammate is out (blocks Gordon/Wagler traps).
// 3. Anti-Steam Guard skips leans where the line moved >= 1.0 against Leo since open.
const LEAN_V4_GUARDS_FROM = "2026-12-27";
const LEAN_AST_OVER_MIN_MINUTES = 26;
const LEAN_AST_OVER_MIN_GAMES = 12;
const LEAN_ANTI_STEAM_MOVE = 1.0;
/** Reason to skip a returning player, or null. log rows: [date, opp, minutes, ...]; projMin: Leo's projected minutes. */
function returnMinutesFlag(log, projMin, date) {
  const g = (log || []).filter(r => r[0] < date && Number(r[2]) > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (!g.length || projMin == null) return null;
  const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
  if (days(g[g.length - 1][0], date) >= LEAN_RETURN_GAP_DAYS) return "first game back";
  for (let i = g.length - 1; i > 0 && g.length - i <= LEAN_RETURN_GAMES; i--) {
    if (days(g[i - 1][0], g[i][0]) < LEAN_RETURN_GAP_DAYS) continue;
    const back = g.slice(i), avg = back.reduce((s, r) => s + Number(r[2]), 0) / back.length;
    return Number(projMin) - avg >= LEAN_RETURN_MIN_JUMP ? `projected ${Number(projMin)} minutes, averaging ${r1(avg)} since returning` : null;
  }
  return null;
}
function leanNormCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z >= 0 ? 1 - p : p;
}
function leanImplied(am) {
  const o = Number(am);
  if (!Number.isFinite(o) || o === 0) return null;
  return o < 0 ? (-o) / (-o + 100) : 100 / (o + 100);
}
// Calls Lynold pulled by hand before they went final ("date|player_id|market"). Never re-picked, never published.
const DROPPED_CALLS = new Set([
  "2026-12-16|4066354|ast", // Payton Pritchard under 5.5 ast, Wizards at Celtics (Lynold 5:23pm: "drop pritchard"; Derrick White out)
  "2026-12-16|3136195|ast", // Karl-Anthony Towns: voided (Lynold 9:36pm), side contradicted Leo at the cutoff line
  "2026-12-16|4397424|ast", // Neemias Queta: voided (Lynold 9:36pm), side contradicted Leo at the cutoff line
  "2026-12-16|5211175|reb" // Zaccharie Risacher: voided (Lynold 9:36pm), side contradicted Leo at the cutoff line
]);
// True once ms is at or after 5:00pm ET on `date` (official NBA injury report release).
function isAfter5pmEt(ms, date) {
  if (!Number.isFinite(ms)) return false;
  const d = etDate(ms);
  if (d > date) return true;
  if (d < date) return false;
  const hr = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hour12: false }).format(new Date(ms)));
  return Number.isFinite(hr) && hr >= 17;
}
// Every call key ("player|market|side|line") that has actually gone out to readers or X AFTER the 5pm ET report
// (overnight 12:35am/morning draft emails to Lynold in x-posts-nba-*.json must never lock leans early).
function publishedInfo(date) {
  const keys = new Set();
  let readerCardSentAt = null;
  const dir = path.join(ROOT, "data/email-log");
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => (f.includes(date) && f.startsWith("x-posts-nba")) || (f.includes(date) && f.startsWith("nba-"))); } catch (e) {}
  for (const f of files) {
    const j = readJson(path.join(dir, f)) || {};
    if (f.startsWith("nba-card-") && j.sent_at && Number(j.sent) > 0) {
      const t = Date.parse(j.sent_at);
      if (Number.isFinite(t) && (readerCardSentAt == null || t < readerCardSentAt)) readerCardSentAt = t;
    }
    for (const v of Object.values(j.sent || {})) {
      const h = v && typeof v.hash === "string" ? v.hash : "";
      const at = v && v.at ? Date.parse(v.at) : NaN;
      if (!isAfter5pmEt(at, date)) continue;
      if (h.startsWith("key:")) for (const k of h.slice(4).split("||")) if (k) keys.add(k.replace(/\|(\d+(?:\.\d+)?)$/, (m, n) => "|" + Number(n)));
    }
  }
  return { keys, readerCardSentAt };
}
const isDropped = (date, c) => DROPPED_CALLS.has(`${date}|${c.player_id}|${c.market}`);
function leanCalls(date, takenKeys) {
  if (date < LEANS_OFFICIAL_FROM) return [];
  let FOCUS;
  try { FOCUS = require("./lib/nba-focus-data"); } catch (e) { return []; }
  const slate = readJson(path.join(NBA, `picks-${date}.json`));
  const propDoc = readJson(path.join(NBA, `props-${date}.json`)) || readJson(path.join(NBA, "props-today.json"));
  if (!slate || !Array.isArray(slate.games) || !propDoc || propDoc.date !== date) return [];
  const pid = new Map((propDoc.players || []).map(p => [`${p.game_id}|${String(p.player).toLowerCase()}`, p]));
  const injuredToday = new Set();
  try {
    for (const line of fs.readFileSync(path.join(NBA, "injury-snapshots", `${date}.jsonl`), "utf8").split("\n")) {
      if (!line.trim()) continue;
      for (const x of (JSON.parse(line).injuries || [])) {
        if (x.id) injuredToday.add(String(x.id));
        injuredToday.add(`${normName(x.name)}|${x.team}`);
      }
    }
  } catch (e) {}
  const out = [];
  for (const g of slate.games) {
    const tip = Date.parse(g.tip_utc || g.start || "");
    let b;
    try { b = FOCUS.getPropLeans({ ...g, date }, FOCUS.getStepUps({ ...g, date }), 200); } catch (e) { continue; }
    if (!b || !b.hasLines) continue;
    for (const it of b.items || []) {
      if (it.line == null || !it.side || !it.market) continue;
      const p = pid.get(`${g.game_id}|${String(it.player).toLowerCase()}`);
      if (!p) continue;
      const t = Date.parse(p.tip_utc) || tip;
      if (Number.isFinite(t) && NOW >= t - LEAN_FINAL_MS) continue;
      if (CALLS.isInjuredStatus(p.status)) continue;
      const mk = (p.markets || {})[it.market] || {};
      const side = it.side.toLowerCase();
      const projVal = num(mk.proj), lineVal = num(mk.line);
      if (projVal == null || lineVal == null) continue;
      if (side === "over" ? !(projVal > lineVal) : !(projVal < lineVal)) continue;
      const price = num(side === "over" ? mk.over_odds : mk.under_odds);
      if (price == null) continue;
      // No heavy juice: Dec 17-21 skipped -165 or worse; from 2026-12-22 (Lynold approval) cap at -150 (skip -151 or worse).
      if (date >= LEAN_JUICE_CAP_V2_FROM) {
        if (price < LEAN_MAX_JUICE_V2) continue;
      } else if (date >= LEAN_RULES_FROM && price <= LEAN_MAX_JUICE) {
        continue;
      }
      // Item 9 (Lynold, 2026-12-20): enforce 20+ projected minutes on official leans.
      if (date >= LEAN_V2_FROM && p.minutes != null && Number(p.minutes) < LEAN_MIN_MINUTES) continue;
      if (date >= LEAN_MINUTES_CHECK_FROM && returnMinutesFlag(p.log, p.minutes, date)) continue;
      if (date >= LEAN_V4_GUARDS_FROM && it.market === "ast" && side === "over") {
        if (p.minutes != null && Number(p.minutes) < LEAN_AST_OVER_MIN_MINUTES) continue;
        if (p.games != null && Number(p.games) < LEAN_AST_OVER_MIN_GAMES) continue;
      }
      if (date >= LEAN_V4_GUARDS_FROM && mk.line_move != null) {
        const lm = Number(mk.line_move);
        if (side === "under" && lm >= LEAN_ANTI_STEAM_MOVE) continue;
        if (side === "over" && lm <= -LEAN_ANTI_STEAM_MOVE) continue;
      }
      // Quality V3 (Lynold, 2026-12-23): all 8 lanes stay open (no lane bans); enforce min gap floors + >= +2% EV.
      if (date >= LEAN_QUALITY_V3_FROM) {
        const minG = LEAN_MIN_GAP[it.market] || 0.8;
        if (Math.abs(r1(projVal - lineVal)) < minG) continue;
        const imp = leanImplied(price);
        if (imp != null) {
          const sd = (mk.sd && Number(mk.sd) > 0) ? Number(mk.sd) : (LEAN_DEF_SD[it.market] || 4.0);
          const z = (side === "over" ? (projVal - lineVal) : (lineVal - projVal)) / sd;
          if (leanNormCdf(z) - imp < LEAN_MIN_EV) continue;
        }
      }
      if (date >= LEAN_MAX_SCORE_FROM) {
        if (it.score != null && Number(it.score) >= LEAN_MAX_SCORE) continue;
      } else if (date >= LEAN_MIN_SCORE_FROM && it.score != null && Number(it.score) < LEAN_MIN_SCORE) {
        continue;
      }
      // Step-Up Under Guard: on 2026-12-23 used blanket team_absent_min >= 45; from 2026-12-24 onward
      // (Lynold, 2026-12-23) use role-matched guards only; from 2026-12-27 also cover PRA Unders.
      if (date >= LEAN_STEPUP_GUARD_FROM && side === "under") {
        const teamAbsMin = Number(p.team_absent_min || 0);
        if (date < LEAN_QUALITY_V3_FROM && teamAbsMin >= 45) continue;
        if (it.isStepUp) continue;
        if (it.market === "ast" && p.out_creator && Number(mk.season_avg || mk.l10_avg || mk.proj || 0) >= 2.5) continue;
        if (it.market === "pts" && p.out_scorer && Number(p.minutes || 0) >= 24) continue;
        if (it.market === "reb" && p.out_rebounder && Number(mk.season_avg || mk.l10_avg || mk.proj || 0) >= 4.0) continue;
        if (date >= LEAN_V4_GUARDS_FROM && it.market === "pra" && (p.out_scorer || p.out_creator || teamAbsMin >= 24) && Number(p.minutes || 0) >= 22) continue;
      }
      // No overs on a player listed injured today, even if later cleared (Lynold, 2026-12-16 11:18pm, Alex Sarr foot).
      if (date >= LEAN_RULES_FROM && side === "over" && (injuredToday.has(String(p.id)) || injuredToday.has(`${normName(p.player || p.name)}|${p.team}`))) continue;
      const key = `${p.id}|${it.market}`;
      if (takenKeys.has(key)) continue;
      if (DROPPED_CALLS.has(`${date}|${p.id}|${it.market}`)) continue;

      takenKeys.add(key);
      // Lock per-game inside each game's 90-minute pre-tip window (Lynold, 2026-12-23):
      // avoids freezing 10:30pm ET West Coast games at 5:21pm ET while late-slate stars are still DTD.
      const isFinalNow = Number.isFinite(t) ? (NOW >= t - LEAN_FINAL_MS) : isAfter5pmEt(NOW, date);
      out.push({
        source: "lean", game_id: String(g.game_id), tip_utc: p.tip_utc || g.tip_utc || "", player_id: String(p.id),
        player: p.player, team: p.team, opp: p.opp, home: !!p.home, market: it.market, side, line: num(mk.line),
        proj: num(mk.proj), gap: r1(num(mk.proj) - num(mk.line)), price, step_up: !!it.isStepUp, lean_score: it.score != null ? Math.round(it.score * 1000) / 1000 : null,
        edge: null, minutes: p.minutes, games: p.games, close_line: num(mk.line), clv: 0,
        locked_at: isFinalNow ? new Date(NOW).toISOString() : null, updated_at: new Date(NOW).toISOString(),
        actual: null, actual_minutes: null, result: null, units: null
      });
    }
  }
  return out;
}

// opts.test = { calls } runs the same lean rules for the separate test ledger (scripts/build-test-leans.js):
// the list is returned and nothing is written, so official files and records never change.
function build(date, opts = {}) {
  if (date < CALLS.OFFICIAL_FROM) return null;
  const file = path.join(OUT, `${date}.json`);
  const old = opts.test || readJson(file) || { date, calls: [] };
  const box = readJson(path.join(BOX_DIR, `${date}.json`));
  if (opts.gradeOnly) {
    if (!(old.calls && old.calls.length)) return null;
    const calls = old.calls.filter(c => !isDropped(date, c)).map(c => gradeCall(c, box));
    const doc = { ...old, date, graded_at: new Date(NOW).toISOString(), calls };
    if (opts.test) return doc;
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(doc, null, 1) + "\n");
    console.log(`nba prop calls ${date} (grade-only): ${calls.filter(c => c.result).length}/${calls.length} graded`);
    return doc;
  }
  const players = loadCandidates(date);
  if (!players.length && !(old.calls && old.calls.length)) {
    return null;
  }

  const allowedMarkets = CALLS.eligibleMarketsFor ? CALLS.eligibleMarketsFor(date) : CALLS.ELIGIBLE_MARKETS;
  const dailyCap = CALLS.maxPerDayFor ? CALLS.maxPerDayFor(date) : CALLS.MAX_PER_DAY;
  const earlyLock = date >= (CALLS.MULTI_MARKET_FROM || "2026-12-01");
  const playerById = new Map(players.map(p => [String(p.id), p]));

  // Keep locked calls:
  // - Post-tip calls are ALWAYS frozen forever (never rewrite after tip).
  // - From 2026-12-01 (early-line locking), pre-tip calls ALSO stay locked at their
  //   captured morning line/odds to preserve CLV, unless the player himself lands on
  //   the injury report before tip. On subsequent pre-tip runs we update close_line & clv.
  const locked = [];
  const latestInjured = new Set(), latestOut = new Set();
  try {
    const lines = fs.readFileSync(path.join(NBA, "injury-snapshots", `${date}.jsonl`), "utf8").split("\n").filter(l => l.trim());
    const last = lines.length ? JSON.parse(lines[lines.length - 1]) : null;
    for (const x of ((last && last.injuries) || [])) {
      const effSt = x.official_status || x.status || "";
      if (CALLS.isInjuredStatus(effSt)) latestInjured.add(`${normName(x.name)}|${x.team}`);
      if (String(effSt).toLowerCase() === "out") latestOut.add(`${normName(x.name)}|${x.team}`);
    }
  } catch (e) {}
  for (const c of (old.calls || [])) {
    const t = Date.parse(c.tip_utc);
    const tipped = Number.isFinite(t) && NOW >= t;
    if (tipped) {
      // Grade against boxscore BEFORE checking latestOut so an active player whose snapshot lagged is NEVER deleted,
      // and a player ruled Out who actually DNP'd drops cleanly instead of staying open.
      const gradedC = box ? gradeCall(c, box) : c;
      if (latestOut.has(`${normName(c.player)}|${c.team}`) && !(gradedC.actual_minutes > 0)) continue;
      locked.push(c);
      continue;
    }
    if (!earlyLock) continue;
    const cur = playerById.get(String(c.player_id));
    if (cur && CALLS.isInjuredStatus(cur.status)) continue; // release pre-tip if player becomes Out/DTD/Questionable
    // The injury snapshots carry no player id, and an Out player can drop out of the props feed entirely, so also
    // check the latest snapshot by normalized name and team (Lynold, 2026-12-18 7:28pm: Andrew Wiggins out, call still live).
    if (latestInjured.has(`${normName(c.player)}|${c.team}`)) continue;
    const curMk = cur && cur.markets && cur.markets[c.market];
    // Pre-tip safety re-validation (Lynold, 2026-12-23: Santos wrong-side flip, Kyshawn George late 54.1 absent-min spike):
    // Even if a call was previously locked, drop it before tip if Leo's newest projection flips to the opposite side
    // of the locked line OR if late teammate scratches trigger the role-matched Step-Up Under Guard.
    if (cur && curMk && curMk.proj != null && c.line != null) {
      const latestProj = num(curMk.proj);
      const lockedLine = num(c.line);
      if (latestProj != null && lockedLine != null) {
        if (c.side === "over" ? !(latestProj > lockedLine) : !(latestProj < lockedLine)) continue;
      }
    }
    if (cur && date >= LEAN_STEPUP_GUARD_FROM && c.side === "under") {
      const teamAbsMin = Number(cur.team_absent_min || 0);
      if (date < LEAN_QUALITY_V3_FROM && teamAbsMin >= 45) continue;
      if (c.market === "ast" && cur.out_creator && Number((curMk && (curMk.season_avg || curMk.l10_avg || curMk.proj)) || c.proj || 0) >= 2.5) continue;
      if (c.market === "pts" && cur.out_scorer && Number(cur.minutes || c.minutes || 0) >= 24) continue;
      if (c.market === "reb" && cur.out_rebounder && Number((curMk && (curMk.season_avg || curMk.l10_avg || curMk.proj)) || c.proj || 0) >= 4.0) continue;
      if (date >= LEAN_V4_GUARDS_FROM && c.market === "pra" && (cur.out_scorer || cur.out_creator || teamAbsMin >= 24) && Number(cur.minutes || c.minutes || 0) >= 22) continue;
    }
    const closeLine = (curMk && curMk.line != null) ? curMk.line : (c.close_line ?? c.line);
    const clv = (closeLine != null && c.line != null)
      ? r1(c.side === "over" ? (closeLine - c.line) : (c.line - closeLine))
      : (c.clv ?? null);
    locked.push({ ...c, close_line: closeLine, clv });
  }
  // Lean calls stay open until each game's 90-minute pre-tip lock window so West Coast games
  // refresh cleanly on late injury reports instead of freezing 5 hours early at 5:21pm ET.
  const tippedOrFinal = c => {
    const t = Date.parse(c.tip_utc);
    if (Number.isFinite(t)) return NOW >= t - LEAN_FINAL_MS;
    const lockMs = Date.parse(c.locked_at || "");
    return Number.isFinite(lockMs) && isAfter5pmEt(lockMs, date);
  };
  // Published is final for near-tip games (Lynold, 2026-12-23): only freeze via readerCardSentAt when the game
  // tips within 2 hours of the email send, so late 10:30pm ET West Coast games stay open until 90m before tip.
  const PUB_LOCK_WINDOW_MS = 2 * 60 * 60 * 1000;
  const pubInfo = opts.test ? { keys: new Set(), readerCardSentAt: null } : publishedInfo(date);
  const pubKey = c => `${c.player}|${c.market}|${c.side}|${c.line}`;
  const isPublishedLean = c => {
    if (pubInfo.keys.has(pubKey(c))) return true;
    if (pubInfo.readerCardSentAt != null) {
      const tipMs = Date.parse(c.tip_utc || "");
      const within2h = !Number.isFinite(tipMs) || (tipMs - pubInfo.readerCardSentAt) <= PUB_LOCK_WINDOW_MS;
      const stamp = Date.parse(c.locked_at || c.updated_at || "");
      if (within2h && Number.isFinite(stamp) && stamp <= pubInfo.readerCardSentAt) return true;
    }
    return false;
  };
  const openLeans = new Map();
  for (let i = locked.length - 1; i >= 0; i--) {
    const c = locked[i];
    if (c.source === "lean" && !tippedOrFinal(c) && !isPublishedLean(c)) {
      openLeans.set(`${c.player_id}|${c.market}`, c);
      locked.splice(i, 1);
    } else if (c.source === "lean" && !c.locked_at) {
      locked[i] = { ...c, locked_at: new Date(NOW).toISOString() };
    }
  }
  const lockedPlayers = new Set(locked.map(c => String(c.player_id)));
  const remainingSlots = Math.max(0, dailyCap - locked.filter(c => c.source !== "lean").length);

  let fresh = [];
  // The model's own prop calls are retired from Dec 16 on (Lynold, 2026-12-18 10:57pm: "let's drop those. remove those
  // calls from the grading. I only want us to be focusing on the leans."). Only the matchup-page lean calls are made.
  const MODEL_CALLS_OFF = date >= MODEL_CALLS_OFF_FROM;
  if (MODEL_CALLS_OFF) for (let i = locked.length - 1; i >= 0; i--) if (locked[i].source !== "lean") locked.splice(i, 1);
  if (!MODEL_CALLS_OFF && remainingSlots > 0 && players.length) {
    const preTipPlayers = players.filter(p => {
      if (lockedPlayers.has(String(p.id))) return false;
      const t = Date.parse(p.tip_utc);
      return !Number.isFinite(t) || NOW < t;
    });
    fresh = CALLS.selectSlate(preTipPlayers, { maxCount: remainingSlots, eligibleMarkets: allowedMarkets, date }).map(c => ({
      ...c,
      close_line: c.line,
      clv: 0,
      locked_at: new Date(NOW).toISOString()
    }));
  }

  const taken = new Set([...locked, ...fresh].map(c => `${c.player_id}|${c.market}`));
  const finalPerGame = new Map();
  const fixedPerGame = new Map(); // published but not yet final: they keep their place and fill part of the five
  for (const c of locked) if (c.source === "lean") {
    const m = tippedOrFinal(c) ? finalPerGame : fixedPerGame;
    m.set(String(c.game_id), (m.get(String(c.game_id)) || 0) + 1);
  }
  const byGame = new Map();
  for (const c of leanCalls(date, taken)) {
    // Line at the cutoff (Lynold, 2026-12-16 9:12pm: "we use the line at the cut off"): until a game's calls go final
    // every run takes the current line and price, so the graded line is the last one seen before the 90 minute cutoff.
    const pick = c;
    const k = String(c.game_id);
    if (!byGame.has(k)) byGame.set(k, []);
    byGame.get(k).push(pick);
  }
  const leans = [];
  for (const [k, arr] of byGame) {
    if (finalPerGame.get(k)) continue; // this game's five are already final
    const seenP = new Set(locked.filter(c => c.source === "lean" && String(c.game_id) === k).map(c => String(c.player_id)));
    const perGameCap = date >= LEAN_V2_FROM ? LEANS_PER_GAME_V2 : LEANS_PER_GAME;
    const room = perGameCap - (fixedPerGame.get(k) || 0);
    let added = 0;
    arr.sort((x, y) => (y.lean_score || 0) - (x.lean_score || 0));
    for (const c of arr) {
      if (added >= room) break;
      if (seenP.has(String(c.player_id))) continue;
      seenP.add(String(c.player_id));
      leans.push(c);
      added++;
    }
  }
  // Leans left the public ledger (scripts/lib/lean-cutover.js): from Dec 26 a day file holds no calls.
  let calls = (leansPublic(date) || opts.test ? [...locked, ...fresh, ...leans] : [])
    .sort((a, b) => ((a.source === "lean") - (b.source === "lean")) || ((b.edge || 0) - (a.edge || 0)) || String(a.player).localeCompare(String(b.player)))
    .map(c => gradeCall(c, box));

  calls = calls.filter(c => !isDropped(date, c));
  const doc = {
    date,
    built_at: new Date(NOW).toISOString(),
    rule: !leansPublic(date) ? "No public prop calls from 2026-12-26: leans are tested in private until a lane passes" : CALLS.RULE_SUMMARY + (date >= LEANS_OFFICIAL_FROM ? "; plus each game's top matchup page leans as official calls from 2026-12-16 (source lean)" : ""),
    eligible_markets: allowedMarkets,
    calls
  };
  if (opts.test) return doc;
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc, null, 1) + "\n");
  console.log(`nba prop calls ${date}: ${calls.length ? calls.map(c => `${c.player} ${c.side.toUpperCase()} ${c.line} ${c.market.toUpperCase()} (${CALLS.fmtPrice(c.price)})${c.result ? " " + c.result : ""}`).join(", ") : "none"}`);
  return doc;
}

// The public record is the matchup-page lean calls since Dec 16 only (Lynold, 2026-12-18 8:45pm:
// "i only want us to show the match up page leans since dec 16"). Every call stays in the daily files and in
// record-all.json for the team.
function record() {
  const all = recordFor(CALLS.OFFICIAL_FROM, () => true, "record-all.json");
  const pub = recordFor(PUBLIC_RECORD_FROM, c => c.source === "lean", "record.json");
  pub.scope = "Official prop calls from Leo's matchup pages, since Dec 16";
  fs.writeFileSync(path.join(OUT, "record.json"), JSON.stringify(pub, null, 1) + "\n");
  console.log(`(all calls since ${CALLS.OFFICIAL_FROM}: ${all.won}-${all.lost}, ${all.units}u)`);
  return pub;
}
function recordFor(FROM, keep, file) {
  fs.mkdirSync(OUT, { recursive: true });
  const R = {
    since: FROM,
    built_at: new Date(NOW).toISOString(),
    rule: CALLS.RULE_SUMMARY,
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
    days: []
  };
  const files = fs.existsSync(OUT)
    ? fs.readdirSync(OUT).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
    : [];
  for (const f of files) {
    const date = f.slice(0, 10);
    if (date < FROM) continue;
    const d = readJson(path.join(OUT, f));
    const cs = ((d && d.calls) || []).filter(keep);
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
  fs.writeFileSync(path.join(OUT, file), JSON.stringify(R, null, 1) + "\n");
  console.log(`nba prop calls ${file}: ${R.won}-${R.lost}${R.push ? `-${R.push}` : ""}${R.void ? `, ${R.void} void` : ""}, ${R.units >= 0 ? "+" : ""}${R.units.toFixed(2)}u (${R.graded} graded)`);
  return R;
}

if (require.main === module) {
  const gradeOnly = process.argv.includes("--grade-only");
  let dates = process.argv.slice(2).filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a));
  if (!dates.length) dates = [etDate(NOW - 864e5), etDate(NOW)];
  for (const d of [...new Set(dates)]) build(d, { gradeOnly });
  record();
}

module.exports = { build, record, loadCandidates, returnMinutesFlag };
