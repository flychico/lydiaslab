#!/usr/bin/env node
/**
 * Build the public NBA Player Props Research feed (data/nba/props-today.json and
 * data/nba/props-<date>.json) from Leo's player projections, captured DraftKings
 * lines, game context, team stats, player game logs, and graded accuracy summary.
 *
 *   node scripts/build-nba-props-feed.js [YYYY-MM-DD]
 *
 * Display/research feed only: sportsbook lines are shown side-by-side with Leo's
 * projection for research and never fed back into any model.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const NBA = path.join(ROOT, "data/nba");
const PROJ_DIR = path.join(NBA, "prop-proj");
const LINE_DIR = path.join(NBA, "prop-lines");
const MARKETS = ["pts", "reb", "ast", "pra"];
const r1 = x => (x == null || !Number.isFinite(x)) ? null : Math.round(x * 10) / 10;
const r2 = x => (x == null || !Number.isFinite(x)) ? null : Math.round(x * 100) / 100;
const num = v => { if (v === "" || v == null) return null; const x = Number(v); return Number.isFinite(x) ? x : null; };
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return null; } };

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

function resolveDate() {
  const arg = process.argv.slice(2).find(a => /^\d{4}-\d{2}-\d{2}$/.test(a));
  if (arg) return arg;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  if (fs.existsSync(path.join(PROJ_DIR, `${today}.csv`))) return today;
  if (!fs.existsSync(PROJ_DIR)) return today;
  const dates = fs.readdirSync(PROJ_DIR)
    .filter(f => /^\d{4}-\d{2}-\d{2}\.csv$/.test(f))
    .map(f => f.slice(0, 10))
    .sort();
  return dates[dates.length - 1] || today;
}

function statOf(row, market) {
  // row = [date, opp, min, pts, reb, ast]
  if (market === "pts") return row[3];
  if (market === "reb") return row[4];
  if (market === "ast") return row[5];
  return row[3] + row[4] + row[5];
}

function main() {
  const date = resolveDate();
  const projFile = path.join(PROJ_DIR, `${date}.csv`);
  if (!fs.existsSync(projFile)) {
    console.log(`build-nba-props-feed: no prop projections for ${date}`);
    return;
  }

  // Latest projection per (player_id, market)
  const latestProj = new Map();
  for (const r of parseCsv(fs.readFileSync(projFile, "utf8"))) {
    const k = `${r.player_id}|${r.market}`;
    const prev = latestProj.get(k);
    if (!prev || r.projected_at >= prev.projected_at) latestProj.set(k, r);
  }

  // Latest captured market line per (game_id, athlete_id, market)
  const latestLine = new Map();
  const lineFile = path.join(LINE_DIR, `${date}.csv`);
  if (fs.existsSync(lineFile)) {
    for (const r of parseCsv(fs.readFileSync(lineFile, "utf8"))) {
      const k = `${r.game_id}|${r.athlete_id}|${r.market}`;
      const prev = latestLine.get(k);
      if (!prev || r.captured_at >= prev.captured_at) latestLine.set(k, r);
    }
  }

  // Game context from picks-<date>.json
  const picks = readJson(path.join(NBA, `picks-${date}.json`)) || { games: [] };
  const gameById = new Map();
  const gamesOut = [];
  for (const g of picks.games || []) {
    const missing = (g.latest && g.latest.missing) || (g.leo && g.leo.missing) || {};
    const b2b = (g.leo && g.leo.back_to_back) || {};
    const info = {
      game_id: String(g.game_id),
      tip_utc: g.tip_utc,
      state: g.state || "pre",
      status: g.status || "",
      home: g.home,
      away: g.away,
      home_name: g.home_name || g.home,
      away_name: g.away_name || g.away,
      url: g.url || "",
      leo_home_margin: g.leo ? g.leo.home_margin : null,
      leo_total: g.leo && g.leo.projected ? g.leo.projected.total : null,
      mkt_home_spread: g.market ? g.market.home_spread : null,
      mkt_total: g.market ? g.market.total : null,
      b2b_home: !!b2b.home,
      b2b_away: !!b2b.away,
      missing_home: (missing.home || []).map(x => ({ name: x.name, status: x.status, mpg: x.mpg })),
      missing_away: (missing.away || []).map(x => ({ name: x.name, status: x.status, mpg: x.mpg }))
    };
    gameById.set(info.game_id, info);
    gamesOut.push(info);
  }

  // Team stats with pace & defensive rating ranks (1 = fastest pace / stingiest defense)
  const tsRaw = readJson(path.join(NBA, "team-stats.json"));
  const teamsArr = (tsRaw && tsRaw.teams) || [];
  const byPace = [...teamsArr].sort((a, b) => (b.pace || 0) - (a.pace || 0));
  const byDef = [...teamsArr].sort((a, b) => (a.def_rtg || 999) - (b.def_rtg || 999));
  const paceRank = new Map(byPace.map((t, i) => [t.team, i + 1]));
  const defRank = new Map(byDef.map((t, i) => [t.team, i + 1]));
  const teamsOut = {};
  for (const t of teamsArr) {
    teamsOut[t.team] = {
      w: t.w, l: t.l, ppg: t.ppg, opp_ppg: t.opp_ppg,
      pace: t.pace, pace_rank: paceRank.get(t.team) || null,
      off_rtg: t.off_rtg, def_rtg: t.def_rtg, def_rank: defRank.get(t.team) || null,
      leo_rating: t.leo_rating
    };
  }

  // Player game logs (strictly before `date`)
  const logRaw = readJson(path.join(NBA, "player-log.json"));
  const logById = new Map();
  for (const p of (logRaw && logRaw.players) || []) {
    const pre = (p.log || []).filter(g => g[0] < date);
    logById.set(String(p.id), { ...p, pre });
  }

  // Team absence context per (game_id, team) for Step-Up Under Guard (from official OUT players in picks-<date>.json)
  const teamAbsence = new Map();
  for (const g of (picks && picks.games) || []) {
    const gid = String(g.game_id);
    const missing = (g.latest && g.latest.missing) || (g.leo && g.leo.missing) || {};
    for (const side of ["home", "away"]) {
      const tm = g[side];
      const list = Array.isArray(missing[side]) ? missing[side] : [];
      let absMin = 0, outCreator = false, outScorer = false, outRebounder = false;
      for (const m of list) {
        const isOut = String(m.status || "").toLowerCase() === "out" || Number(m.weight || 0) >= 1;
        if (!isOut) continue;
        const mpg = Number(m.mpg || 0);
        if (mpg >= 18) absMin += mpg;
        const pl = logById.get(String(m.id));
        const played = pl ? pl.pre.filter(row => Number(row[2]) > 0 && row[3] != null) : [];
        const n = played.length;
        const ppg = n >= 3 ? played.reduce((s, r) => s + Number(r[3] || 0), 0) / n : 0;
        const rpg = n >= 3 ? played.reduce((s, r) => s + Number(r[4] || 0), 0) / n : 0;
        const apg = n >= 3 ? played.reduce((s, r) => s + Number(r[5] || 0), 0) / n : 0;
        if (apg >= 3.5 || (mpg > 0 && apg / mpg >= 0.14)) outCreator = true;
        if (ppg >= 14.0 || Number(m.value || 0) >= 5.0) outScorer = true;
        if (rpg >= 6.0 || (mpg > 0 && rpg / mpg >= 0.22)) outRebounder = true;
      }
      teamAbsence.set(`${gid}|${tm}`, { team_absent_min: r1(absMin), out_creator: outCreator, out_scorer: outScorer, out_rebounder: outRebounder });
    }
  }

  // Group projections by player_id
  const playersMap = new Map();
  for (const r of latestProj.values()) {
    const pid = String(r.player_id);
    if (!playersMap.has(pid)) {
      const g = gameById.get(String(r.game_id));
      const home = g ? g.home === r.team : false;
      const pl = logById.get(pid);
      const log = pl ? pl.pre.slice(-20) : [];
      const b2b = g ? (home ? g.b2b_home : g.b2b_away) : false;
      const ta = teamAbsence.get(`${r.game_id}|${r.team}`) || { team_absent_min: 0, out_creator: false, out_scorer: false, out_rebounder: false };
      playersMap.set(pid, {
        id: pid,
        player: r.player || (pl && pl.name) || "",
        team: r.team,
        opp: r.opp,
        home,
        game_id: String(r.game_id),
        tip_utc: r.tip_utc || (g && g.tip_utc) || "",
        status: r.status || "",
        minutes: num(r.minutes),
        games: num(r.games) || log.length,
        b2b,
        team_absent_min: ta.team_absent_min,
        out_creator: ta.out_creator,
        out_scorer: ta.out_scorer,
        out_rebounder: ta.out_rebounder,
        log,
        markets: {}
      });
    }
    const entry = playersMap.get(pid);
    const mk = r.market;
    if (!MARKETS.includes(mk)) continue;
    const proj = num(r.projection);
    const L = latestLine.get(`${r.game_id}|${pid}|${mk}`);
    const line = num(L ? L.line : null);
    const openLine = num(L && L.open_line);
    const edge = (proj != null && line != null) ? r1(proj - line) : null;
    const playedLog = entry.log.filter(row => Number(row[2]) > 0 && row[3] != null);
    const vals = playedLog.map(row => statOf(row, mk));
    const l5 = vals.slice(-5);
    const l10 = vals.slice(-10);
    const avg = a => a.length ? r1(a.reduce((s, x) => s + x, 0) / a.length) : null;
    const hitRate = (a, ln) => (a.length && ln != null) ? r2(a.filter(x => x > ln).length / a.length) : null;
    // Empirical standard deviation across played games only (never counting DNP 0s)
    let sd = null;
    if (vals.length >= 4) {
      const m = vals.reduce((s, x) => s + x, 0) / vals.length;
      sd = r2(Math.sqrt(vals.reduce((s, x) => s + (x - m) ** 2, 0) / (vals.length - 1)));
    }
    const overOdds = num(L && L.price_1);
    const underOdds = num(L && L.price_2);
    entry.markets[mk] = {
      proj,
      line,
      open_line: openLine,
      line_move: (line != null && openLine != null) ? r1(line - openLine) : null,
      edge,
      over_odds: overOdds,
      under_odds: underOdds,
      open_over: num(L && L.open_1),
      open_under: num(L && L.open_2),
      price_1: overOdds,
      price_2: underOdds,
      book_updated: L ? L.book_updated : "",
      l5_avg: avg(l5),
      l10_avg: avg(l10),
      season_avg: avg(vals),
      l5_hit: hitRate(l5, line),
      l10_hit: hitRate(l10, line),
      season_hit: hitRate(vals, line),
      sd
    };
  }

  // A player ruled out gets no new projection row (project-nba-props.js skips him), so his
  // last row keeps an older status ("doubtful", or blank). Take "out" from the newest
  // injury list for this date so the feed never shows an out player as playing.
  const inj = readJson(path.join(NBA, "injuries-today.json"));
  if (inj && inj.date === date) {
    const list = inj.players || inj.injuries || [];
    const outIds = new Set(list
      .filter(x => /^out$/i.test(String(x.official_status || x.status || "")))
      .map(x => String(x.id)).filter(Boolean));
    for (const p of playersMap.values()) if (outIds.has(String(p.id))) p.status = "out";
  }

  // A player traded away (data/nba/roster-moves.json) whose new team is not in his saved game is not
  // in this game at all; an older row can still place him on his old team (2027-01-01: Anthony Davis,
  // traded to the Warriors, still showed for the Wizards vs the Spurs). Drop him from the feed.
  const movesDoc = readJson(path.join(NBA, "roster-moves.json"));
  const normMv = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
  const movesByName = new Map(((movesDoc && movesDoc.moves) || [])
    .filter(mv => mv && mv.name && mv.from && mv.to && !(mv.effective && mv.effective > date))
    .map(mv => [normMv(mv.name), mv]));
  for (const [k, p] of [...playersMap.entries()]) {
    const mv = movesByName.get(normMv(p.player));
    if (!mv || mv.from !== p.team) continue;
    const g = gameById.get(String(p.game_id));
    if (!g || (g.home !== mv.to && g.away !== mv.to)) playersMap.delete(k);
  }

  const CALLS = require("./lib/nba-prop-calls");
  const { leansPublic } = require("./lib/lean-cutover");
  const playersOut = [...playersMap.values()]
    .filter(p => p.player && Object.keys(p.markets).length)
    .sort((a, b) => (b.minutes || 0) - (a.minutes || 0) || a.player.localeCompare(b.player));

  // Official NBA Prop Calls: prefer frozen day file from data/nba/prop-picks/<date>.json, else live evaluator
  const savedPicks = readJson(path.join(NBA, "prop-picks", `${date}.json`));
  const officialCalls = (savedPicks && Array.isArray(savedPicks.calls) && savedPicks.calls.length)
    ? savedPicks.calls
    : CALLS.selectSlate(playersOut, { date });
  const offKeySet = new Set(officialCalls.map(c => `${c.player_id}|${c.market}`));
  for (const p of playersOut) {
    for (const mk of Object.keys(p.markets)) {
      p.markets[mk].official_call = offKeySet.has(`${p.id}|${mk}`);
    }
  }
  // The public leans record came down at the cutover, so the feed no longer carries it.
  const officialRecord = !leansPublic(date) ? null : readJson(path.join(NBA, "prop-picks", "record.json")) || {
    since: CALLS.OFFICIAL_FROM,
    rule: CALLS.RULE_SUMMARY,
    eligible_markets: CALLS.ELIGIBLE_MARKETS,
    picks: 0, graded: 0, won: 0, lost: 0, push: 0, void: 0, units: 0, roi: null, by_market: {}, days: []
  };

  // Heavy-Juice Fades removed from the site (Lynold, 2026-12-21); no longer in the public feed.

  const PM = require("./lib/nba-props-model");
  const GA = require("./lib/nba-game-analysis");
  const gameAnalysis = GA.analyzeSlate(picks, playersOut);
  const summary = readJson(path.join(PROJ_DIR, "summary.json"));
  const feed = {
    date,
    built_at: new Date().toISOString(),
    model_version: (PM && PM.P && PM.P.MODEL_VERSION) || "leo-nbaprop-v3.1",
    official_rule: leansPublic(date) ? CALLS.RULE_SUMMARY : null,
    official_from: leansPublic(date) ? CALLS.OFFICIAL_FROM : null,
    official_calls: officialCalls,
    official_record: officialRecord,
    games: gamesOut,
    game_analysis: gameAnalysis,
    teams: teamsOut,
    players: playersOut,
    summary: summary ? { dates: summary.dates, markets: summary.markets } : null
  };

  fs.mkdirSync(NBA, { recursive: true });
  const datedFile = path.join(NBA, `props-${date}.json`);
  const todayFile = path.join(NBA, "props-today.json");
  fs.writeFileSync(datedFile, JSON.stringify(feed) + "\n");
  fs.writeFileSync(todayFile, JSON.stringify(feed) + "\n");
  const lined = playersOut.filter(p => MARKETS.some(m => p.markets[m] && p.markets[m].line != null)).length;
  console.log(`NBA props feed ${date}: ${gamesOut.length} games, ${playersOut.length} players (${lined} with DraftKings lines, ${officialCalls.length} Official Calls) -> data/nba/props-today.json`);
}

if (require.main === module) main();
module.exports = { parseCsv, statOf };
