#!/usr/bin/env node
/**
 * NFL player-props projections.
 *
 * Ports the K-props methodology (see claude/K_PROPS_MODEL_ANALYSIS.md):
 *
 *   PROJECTION = (rate_used * expected_volume * opp_adjustment) + calibration_bias
 *
 * Every input is real. Sources (all open nflverse data, no auth):
 *   schedule/odds  games.csv
 *   weekly stats   stats_player_week_{2026,2025}.csv
 *   rosters        roster_2026.csv
 *
 * EARLY-SEASON SHRINKAGE
 * K-props blends recent form with season average. In Week 1-3 an NFL player has
 * 1-2 games, so a 60/40 recent/season blend is fitting pure noise. We therefore
 * shrink toward the prior season and relax that prior as real games accumulate.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const REL = "https://github.com/nflverse/nflverse-data/releases/download";
const FEED = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv";

const SEASON = 2026, PRIOR = 2025;
const CLAMP_LO = 0.85, CLAMP_HI = 1.15;   // opponent multiplier bounds (K-props spec)
// Calibration and the QB method live in ONE shared file, also loaded by the
// backtest and the public Model Tuner. Change them there, nowhere else.
const PROPS = require("./lib/nfl-props-model");
// Anytime TD (leo-nfltd-v3): shared feature builder + PBP red-zone usage + trained model.
const TDM = require("./lib/nfl-td-model");
const RZ = require("./lib/nfl-pbp-rz");
const TD_MODEL = JSON.parse(fs.readFileSync(path.join(ROOT, "data/nfl/td-model.json"), "utf8"));
const CALIBRATION = PROPS.CALIBRATION;
const CALIBRATION_BIAS = 0.0;  // retained so existing references still resolve

// --- blend weights by games played (shrinkage toward prior season) -----------
function weights(n) {
  if (n >= 6) return { recent: 0.60, season: 0.40, prior: 0.00 };
  if (n >= 3) return { recent: 0.45, season: 0.30, prior: 0.25 };
  return { recent: 0.30, season: 0.20, prior: 0.50 };
}

// --- tiny CSV parser (quoted fields, embedded commas) -----------------------
function parseCSV(text) {
  const rows = []; let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const head = rows.shift().map(h => h.trim());
  return rows.filter(r => r.length > 1)
             .map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}

// Node's global fetch ignores HTTP(S)_PROXY env vars, which breaks behind a
// corporate/sandbox proxy. curl honours them and exists both locally and in CI.
const { execFileSync } = require("child_process");
async function get(url) {
  const body = execFileSync("curl", ["-sSL", "--fail", "--max-time", "120", url],
                            { maxBuffer: 1024 * 1024 * 512, encoding: "utf8" });
  return parseCSV(body);
}

const n = v => { const x = parseFloat(v); return Number.isFinite(x) ? x : 0; };
const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
const r1 = x => Math.round(x * 10) / 10;

/**
 * Empirical-Bayes shrinkage toward a prior.
 * With K pseudo-observations, a 1-game sample stays ~K/(1+K) prior-weighted.
 * Without this, a 1-2 game NFL sample pins every derived rate to an extreme.
 */
const K_PSEUDO = 4;
function shrink(observed, nObs, prior, k = K_PSEUDO) {
  if (!nObs) return prior;
  return ((nObs * observed) + (k * prior)) / (nObs + k);
}

/** Blend recent / season-to-date / prior-season per-game rates. */
function blend(recentArr, seasonArr, priorArr) {
  const w = weights(seasonArr.length);
  const recent = mean(recentArr.slice(-3));         // last 3 games
  const season = mean(seasonArr);
  const prior  = mean(priorArr);
  const wp = priorArr.length ? w.prior : 0;
  const denom = w.recent + w.season + wp;
  if (denom === 0) return 0;
  return ((recent * w.recent) + (season * w.season) + (prior * wp)) / denom;
}

/** Opponent multiplier: yards allowed vs league average, blended + clamped. */
function oppAdjustment(defRecent, defSeason, leagueAvg, nGames) {
  if (!leagueAvg) return 1.0;
  const blended = (0.6 * (defRecent || defSeason)) + (0.4 * defSeason);
  // Regress toward the league mean before forming the ratio. A 1-2 game
  // defensive sample is otherwise extreme enough to peg the clamp every time.
  const regressed = shrink(blended, nGames, leagueAvg);
  return Math.max(CLAMP_LO, Math.min(CLAMP_HI, regressed / leagueAvg));
}

// Anytime TD moved to scripts/lib/nfl-td-model.js (leo-nfltd-v2). The v1
// per-player Poisson rate here priced only RB rushing and WR receiving TDs.

(async function main() {
  const targetDate = process.argv[2] && /^\d{4}-\d{2}-\d{2}$/.test(process.argv[2]) ? process.argv[2] : new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  // --early (Lynold, 2026-11-27: the anytime touchdown page goes up "a week / a few days in advance so google has
  // enough time to index it"): touchdown chances only, to data/nfl/td-early/<date>.json. Never written to the prop
  // history, props-<date>.json or props-today.json: an early read is never graded.
  const EARLY = process.argv.includes("--early");
  console.log(`NFL props for ${targetDate}`);

  const [games, wk26, wk25, roster] = await Promise.all([
    get(FEED),
    get(`${REL}/stats_player/stats_player_week_${SEASON}.csv`),
    get(`${REL}/stats_player/stats_player_week_${PRIOR}.csv`),
    get(`${REL}/rosters/roster_${SEASON}.csv`)
  ]);
  // Injury report: a player listed Out or Doubtful for this week is never
  // projected and never counted as a starter -- the next man up is. Before
  // 2026-09-21 Nico Collins (Out, Week 2) was projected for 79 yds and his
  // replacement got nothing. Optional: a failed fetch projects as before.
  let injuries = [];
  try { injuries = await get(`${REL}/injuries/injuries_${SEASON}.csv`); }
  catch (e) { console.log(`  injuries unavailable (${e.message}); no one skipped`); }

  const slate = games.filter(g => g.gameday === targetDate);
  if (!slate.length) { console.log("No games on that date. Nothing written."); return; }
  console.log(`  slate: ${slate.length} games`);

  const activeIds = new Set(roster.filter(r => r.status === "ACT" && r.gsis_id).map(r => r.gsis_id));
  const activeNames = new Set(roster.filter(r => r.status === "ACT").map(r => r.full_name));
  const rosterTeamById = new Map(roster.filter(r => r.status === "ACT" && r.gsis_id && r.team).map(r => [r.gsis_id, r.team]));
  const isActive = (name, e) => (e.id && activeIds.has(e.id)) || activeNames.has(name);
  const slateWeek = Math.max(...slate.map(g => n(g.week)));
  const wk26Pre = wk26.filter(r => n(r.week) < slateWeek && (!r.season_type || r.season_type === "REG"));
  const sidelinedIds = new Set(injuries
    .filter(r => n(r.week) === slateWeek && (!r.game_type || r.game_type === "REG") && PROPS.SIDELINED.test(r.report_status || ""))
    .map(r => r.gsis_id).filter(Boolean));
  try {
    const ovPath = path.join(ROOT, "data/nfl/injury-overrides.json");
    if (fs.existsSync(ovPath)) {
      const ovDoc = JSON.parse(fs.readFileSync(ovPath, "utf8"));
      const normP = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      for (const ov of (ovDoc.overrides || [])) {
        if (!ov || !ov.team || !ov.player) continue;
        if (ov.until && targetDate > ov.until) continue;
        if (ov.week && Number(ov.week) !== slateWeek) continue;
        const rosHit = roster.find(r => r.team === ov.team && normP(r.full_name) === normP(ov.player));
        const gid = ov.gsis_id || (rosHit && rosHit.gsis_id) || "";
        if (PROPS.SIDELINED.test(ov.status || "")) {
          if (gid) sidelinedIds.add(gid);
        } else if (/active|healthy|available|cleared/i.test(ov.status || "")) {
          if (gid) sidelinedIds.delete(gid);
        }
      }
    }
  } catch (e) { console.log(`  props injury overrides skipped (${e.message})`); }
  console.log(`  injury report week ${slateWeek}: ${sidelinedIds.size} players Out or Doubtful`);

  // ---- red-zone & inside-10 usage from nflverse play-by-play (leo-nfltd-v3) -
  // Prior season (2025) comes from cached data/nfl/rz-player-weeks.csv; current
  // season (2026) is fetched live from play_by_play_2026.csv.gz (strictly
  // filtered to week < slateWeek via wk26Pre). Graceful fallback if unavailable.
  const rzRows = RZ.readCsv(path.join(ROOT, "data/nfl/rz-player-weeks.csv"));
  try {
    const liveRz = RZ.fetchSeason(SEASON);
    rzRows.push(...liveRz);
    console.log(`  red-zone PBP ${SEASON}: ${liveRz.length} player-week rows`);
  } catch (e) {
    console.log(`  red-zone PBP ${SEASON} unavailable (${e.message}); falling back to cached CSV`);
  }
  const rzIdx = RZ.indexByKey(rzRows);

  // ---- per-player game logs -------------------------------------------------
  const logs = new Map();  // player_id (or display name fallback) -> {id, name, pos, team, cur:[], prior:[]}
  const add = (bucket, seasonYear, r) => {
    const k = r.player_id || r.player_display_name;
    if (!logs.has(k)) logs.set(k, { id: r.player_id, name: r.player_display_name, pos: r.position, team: r.team, cur: [], prior: [] });
    const e = logs.get(k);
    if (r.player_display_name) e.name = r.player_display_name;
    if (bucket === "cur") { e.team = r.team; if (r.position) e.pos = r.position; }
    const wk = n(r.week);
    const rz = r.player_id ? rzIdx.get(`${seasonYear}|${wk}|${r.player_id}`) : null;
    e[bucket].push({
      id: r.player_id, player: r.player_display_name,
      att: n(r.attempts), pyds: n(r.passing_yards), ptd: n(r.passing_tds),
      car: n(r.carries), ryds: n(r.rushing_yards), rtd: n(r.rushing_tds),
      tgt: n(r.targets), recy: n(r.receiving_yards), rectd: n(r.receiving_tds),
      rair: n(r.receiving_air_yards),
      rz: rz ? rz.rz_car + rz.rz_tgt : 0,
      i10: rz ? rz.i10_car + rz.i10_tgt : 0,
      i5: rz ? rz.i5_touch : 0,
      wk, tm: r.team, opp: r.opponent_team || ""
    });
  };
  wk26Pre.forEach(r => add("cur", SEASON, r));
  // Regular season only: a playoff game is not part of "last season".
  wk25.filter(r => !r.season_type || r.season_type === "REG").forEach(r => add("prior", PRIOR, r));
  for (const e of logs.values()) {
    e.cur.sort((a, b) => a.wk - b.wk);
    e.prior.sort((a, b) => a.wk - b.wk);
    if (e.id && rosterTeamById.has(e.id)) e.team = rosterTeamById.get(e.id);
  }
  // Touchdown page stats (Lynold, 2026-11-27, a sportsbook stats page as the model): this season's touchdowns,
  // games with one, the last five games, usage, red-zone/inside-10 touches, and what the opponent allows. Display only.
  const POSG = p => p === "FB" ? "RB" : p;
  const allowed = new Map();   // "<opp team>|<pos>" -> {tds, games:Set}
  for (const r of wk26Pre) {
    const k = `${r.opponent_team}|${POSG(r.position)}`;
    const a = allowed.get(k) || allowed.set(k, { tds: 0, games: new Set() }).get(k);
    a.tds += n(r.rushing_tds) + n(r.receiving_tds); a.games.add(n(r.week));
  }
  const oppGames = new Map();
  for (const r of wk26Pre) (oppGames.get(r.opponent_team) || oppGames.set(r.opponent_team, new Set()).get(r.opponent_team)).add(n(r.week));
  function tdStats(c, opp) {
    const g = [...c.cur].sort((a, b) => b.wk - a.wk), tds = x => (x.rtd || 0) + (x.rectd || 0);
    const pr = c.prior || [], a = allowed.get(`${opp}|${POSG(c.pos)}`), og = (oppGames.get(opp) || new Set()).size;
    return {
      games: g.length, tds: g.reduce((s, x) => s + tds(x), 0), td_games: g.filter(x => tds(x) > 0).length,
      last5: g.slice(0, 5).map(x => ({ wk: x.wk, opp: x.opp || "", td: tds(x) })),
      car_pg: g.length ? r1(g.reduce((s, x) => s + (x.car || 0), 0) / g.length) : 0,
      tgt_pg: g.length ? r1(g.reduce((s, x) => s + (x.tgt || 0), 0) / g.length) : 0,
      rz_pg: g.length ? r1(g.reduce((s, x) => s + (x.rz || 0), 0) / g.length) : 0,
      i10_pg: g.length ? r1(g.reduce((s, x) => s + (x.i10 || 0), 0) / g.length) : 0,
      i5_pg: g.length ? r1(g.reduce((s, x) => s + (x.i5 || 0), 0) / g.length) : 0,
      prior_games: pr.length, prior_tds: pr.reduce((s, x) => s + tds(x), 0),
      opp_allowed_pg: a && og ? Math.round(a.tds / og * 100) / 100 : null
    };
  }
  // Team targets per game, both seasons, attached to every player-game so a
  // receiver's share is his targets over his team's targets in his games.
  const teamTgt = rows => { const m = new Map(); rows.forEach(r => { const k = `${r.team}|${n(r.week)}`; m.set(k, (m.get(k) || 0) + n(r.targets)); }); return m; };
  const TC = teamTgt(wk26Pre), TP = teamTgt(wk25.filter(r => !r.season_type || r.season_type === "REG"));
  // Same for carries: a back's share of the backfield is the stable number,
  // not his raw carry count (DEC-20261003-01).
  const teamCar = rows => { const m = new Map(); rows.forEach(r => { const k = `${r.team}|${n(r.week)}`; m.set(k, (m.get(k) || 0) + n(r.carries)); }); return m; };
  const CC = teamCar(wk26Pre), CP = teamCar(wk25.filter(r => !r.season_type || r.season_type === "REG"));
  for (const e of logs.values()) {
    e.cur.forEach(x => { x.team_tgt = TC.get(`${x.tm}|${x.wk}`) || 0; x.team_car = CC.get(`${x.tm}|${x.wk}`) || 0; });
    e.prior.forEach(x => { x.team_tgt = TP.get(`${x.tm}|${x.wk}`) || 0; x.team_car = CP.get(`${x.tm}|${x.wk}`) || 0; });
  }
  const teamCarGames = new Map(), priorTeamCar = new Map();
  CC.forEach((v, k) => { const t = k.split("|")[0]; (teamCarGames.get(t) || teamCarGames.set(t, []).get(t)).push(v); });
  CP.forEach((v, k) => { const t = k.split("|")[0]; (priorTeamCar.get(t) || priorTeamCar.set(t, []).get(t)).push(v); });
  const lgTeamCar = mean([...CP.values()]);
  const rbPriorLogs = [...logs.values()].filter(e => e.pos === "RB").flatMap(e => e.prior);
  const rbLeagueRate = PROPS.rbLeagueRate(rbPriorLogs);
  const rbRookieShare = PROPS.rbRookieShare(rbPriorLogs);
  const wrLeague = PROPS.wrLeagueBaseline([...logs.values()].filter(e => e.pos === "WR").flatMap(e => e.prior));
  const teamGames = new Map(), priorTeam = new Map();
  TC.forEach((v, k) => { const t = k.split("|")[0]; (teamGames.get(t) || teamGames.set(t, []).get(t)).push(v); });
  TP.forEach((v, k) => { const t = k.split("|")[0]; (priorTeam.get(t) || priorTeam.set(t, []).get(t)).push(v); });
  const lgTeamTgt = mean([...TP.values()]);
  // Team passing yards per game (for v4 WR backup-QB downside guard).
  const teamPass = rows => { const m = new Map(); rows.forEach(r => { const k = `${r.team}|${n(r.week)}`; m.set(k, (m.get(k) || 0) + n(r.passing_yards)); }); return m; };
  const PC = teamPass(wk26Pre), PP = teamPass(wk25.filter(r => !r.season_type || r.season_type === "REG"));
  const teamPassGames = new Map(), priorTeamPass = new Map();
  PC.forEach((v, k) => { const t = k.split("|")[0]; (teamPassGames.get(t) || teamPassGames.set(t, []).get(t)).push(v); });
  PP.forEach((v, k) => { const t = k.split("|")[0]; (priorTeamPass.get(t) || priorTeamPass.set(t, []).get(t)).push(v); });
  const lgTeamPass = mean([...PP.values()]);
  const qbLeague = PROPS.qbLeagueBaseline(
    [...logs.values()].filter(e => e.pos === "QB").flatMap(e => e.prior));

  // ---- team defense: pass yards/g & rush YPC allowed (v3) ------------------
  const def = new Map(); // team -> {pass:[], rush:[], totRush, totCar}
  const byOppWeek = new Map();
  wk26Pre.forEach(r => {
    const k = `${r.opponent_team}|${n(r.week)}`;
    if (!byOppWeek.has(k)) byOppWeek.set(k, { team: r.opponent_team, wk: n(r.week), pass: 0, rush: 0, car: 0 });
    const d = byOppWeek.get(k);
    d.pass += n(r.passing_yards); d.rush += n(r.rushing_yards); d.car += n(r.carries);
  });
  [...byOppWeek.values()].sort((a, b) => a.wk - b.wk).forEach(v => {
    const team = v.team;
    if (!def.has(team)) def.set(team, { pass: [], rush: [], totRush: 0, totCar: 0 });
    const dt = def.get(team);
    dt.pass.push(v.pass); dt.rush.push(v.rush);
    dt.totRush += v.rush; dt.totCar += v.car;
  });
  const leaguePass = mean([...def.values()].map(d => mean(d.pass)));
  const leagueRush = mean([...def.values()].map(d => mean(d.rush)));
  const totDefRush = [...def.values()].reduce((s, d) => s + d.totRush, 0);
  const totDefCar = [...def.values()].reduce((s, d) => s + d.totCar, 0);
  const leagueYpc = totDefCar > 0 ? totDefRush / totDefCar : 4.3;
  console.log(`  league baseline: ${r1(leaguePass)} pass yds/g, ${r1(leagueRush)} rush yds/g (${r1(leagueYpc)} YPC) allowed`);

  // ---- named starting QB (DEC-20261031-08) --------------------------------
  // The latest depth chart before kickoff names the QB; usage alone projected
  // the backup whenever a starter came back (Huntley for Jackson, Kaliakmanis
  // for Daniels, 2026-11-01). Falls back to usage when the chart has no row
  // or the named QB has no game log to project from.
  const STARTERS = require("./lib/nfl-starters");
  const { kickoffUtc } = require("./lib/prediction-history");
  let depthQb = [];
  try { depthQb = STARTERS.qbRowsOnly(await get(`${REL}/depth_charts/depth_charts_${SEASON}.csv`)); }
  catch (e) { console.log(`  depth chart unavailable (${e.message}); QB by usage`); }
  const logById = new Map([...logs.values()].filter(e => e.id).map(e => [e.id, [e.name, e]]));
  const qbSourceLog = [];
  function namedQb(team, g) {
    if (!depthQb.length) return null;
    const cutoff = Math.min(Date.now(), Date.parse(kickoffUtc(g.gameday, g.gametime)) || Date.now());
    const dc = STARTERS.depthChartQb(depthQb, team, cutoff, sidelinedIds);
    if (!dc) return null;
    const hit = logById.get(dc.gsis_id);
    if (!hit || !(hit[1].cur.length || hit[1].prior.length)) { qbSourceLog.push(`${team} ${dc.name} (no game log, usage used)`); return null; }
    return { name: hit[0], e: hit[1] };
  }

  // ---- pick real starters by actual usage ----------------------------------
  const ewMean = (arr, decay) => {
    if (!arr.length) return 0;
    let s = 0, ws = 0;
    for (let i = 0; i < arr.length; i++) {
      const w = Math.pow(decay, arr.length - 1 - i);
      s += w * arr[i]; ws += w;
    }
    return ws ? s / ws : 0;
  };
  function starters(team, g) {
    const onTeam = [...logs.values()]
      .filter(e => e.team === team && e.cur.length && isActive(e.name, e) && !sidelinedIds.has(e.id));
    const top = (pos, field, count, decay = 1.0) => onTeam
      .filter(e => e.pos === pos)
      .map(e => {
        const vals = e.cur.filter(x => x.tm === team).map(x => x[field]);
        const arr = vals.length ? vals : e.cur.map(x => x[field]);
        return { name: e.name, e, use: decay < 1 ? ewMean(arr, decay) : mean(arr) };
      })
      .filter(x => x.use > 0)
      .sort((a, b) => b.use - a.use)
      .slice(0, count);
    const named = g ? namedQb(team, g) : null;
    return { qb: named ? [named] : top("QB", "att", 1), qb_source: named ? "depth_chart" : "usage",
             rb: top("RB", "car", 2, PROPS.RB_SHARE_DECAY), wr: top("WR", "tgt", 3) };
  }

  // Team points scored / allowed before this week, shrunk toward last season.
  const tdScoring = TDM.teamScoring(games, SEASON, slateWeek);

  const props = [];
  const push = (g, p, market, projection, extra = {}) => props.push({
    date: targetDate, game_id: g.game_id,
    matchup: `${g.away_team} @ ${g.home_team}`,
    team: p.team, opponent: p.opp, player: p.name, position: p.pos,
    market, projection, model_version: "leo-nflprop-v1",
    depth: p.depth || null,
    games_played: p.gp, opp_adjustment: r1(p.adj * 100) / 100, ...extra
  });

  for (const g of slate) {
    for (const [team, opp] of [[g.away_team, g.home_team], [g.home_team, g.away_team]]) {
      const s = starters(team, g);
      const d = def.get(opp) || { pass: [], rush: [], totRush: 0, totCar: 0 };
      const adjPass = PROPS.oppPassAdj(mean(d.pass), leaguePass, d.pass.length);
      const adjRush = PROPS.oppRushAdj(d.totRush, d.totCar, leagueYpc);
      // Zero-odds pre-game scoring environment (v4)
      const env = PROPS.gameEnv(tdScoring(team), tdScoring(opp), team === g.home_team);
      const qbScript = PROPS.qbScriptAdj(env.margin, env.ptsDiff);
      const rbScript = PROPS.rbScriptAdj(env.margin);

      let starterQbProj = null;
      for (const [i, { name, e }] of s.qb.entries()) {
        // v4 (2026-12-07): filter cur real starts (att >= 15) + zero-odds qbScriptAdj + cal -3.0.
        const q = PROPS.qbProjection(e.cur, e.prior, qbLeague);
        const ypa = q.rate, att = q.att * qbScript;
        const proj = Math.max(0, (ypa * att * adjPass) + CALIBRATION.QB_PASS_YARDS);
        if (i === 0) starterQbProj = proj;
        push(g, { name, pos: "QB", depth: `QB${i + 1}`, team, opp, gp: e.cur.length, adj: adjPass },
             "QB_PASS_YARDS", Math.round(proj), { rate_used: r1(ypa), expected_volume: r1(att), model_version: PROPS.MODEL_VERSION });
      }
      // Backfield shares: who is out, and who is left to absorb the carries.
      const rbRoom = [...logs.values()].filter(x => x.team === team && x.pos === "RB" && x.cur.length && isActive(x.name, x));
      const teamLastWk = Math.max(0, ...rbRoom.flatMap(x => x.cur.filter(g => g.tm === team).map(g => g.wk)));
      const rbPriorAvg = priorTeamCar.has(team) ? mean(priorTeamCar.get(team)) : lgTeamCar;
      const shareOf = x => PROPS.rbCarries(x.cur.filter(g => g.tm === team), x.prior,
                                           teamCarGames.get(team) || [], rbPriorAvg, rbLeagueRate,
                                           0, 0, rbRookieShare).share;
      let shareOut = 0, shareAvailable = 0;
      for (const x of rbRoom) {
        const sidelined = sidelinedIds.has(x.id);
        // "Newly out" only: a back who was already out last week has had his
        // carries absorbed in the numbers above, and counting him again
        // double-counts the transfer.
        const playedLast = x.cur.some(g => g.tm === team && g.wk === teamLastWk);
        if (sidelined && playedLast) shareOut += shareOf(x);
        else if (!sidelined) shareAvailable += shareOf(x);
      }

      for (const [i, { name, e }] of s.rb.entries()) {
        // v4 (2026-12-07): recency-decayed carry share (0.82) + zero-odds rbScriptAdj + right-skew median scale (0.96).
        const q = PROPS.rbCarries(e.cur.filter(x => x.tm === team), e.prior,
                                  teamCarGames.get(team) || [], rbPriorAvg, rbLeagueRate,
                                  shareOut, shareAvailable, rbRookieShare);
        const ypc = q.rate, car = q.carries * rbScript * PROPS.RB_MEDIAN_SCALE;
        const proj = Math.max(0, (ypc * car * adjRush) + CALIBRATION.RB_RUSH_YARDS);
        push(g, { name, pos: "RB", depth: `RB${i + 1}`, team, opp, gp: e.cur.length, adj: adjRush },
             "RB_RUSH_YARDS", Math.round(proj), { rate_used: r1(ypc), expected_volume: r1(car), model_version: PROPS.MODEL_VERSION });
      }
      // Team shrunk passing yards average for v4 WR backup-QB downside guard + v4.1 big-fav trim & availability/range.
      const tpg = teamPassGames.get(team) || [];
      const priorPassAvg = priorTeamPass.has(team) ? mean(priorTeamPass.get(team)) : lgTeamPass;
      const teamPassAvg = (tpg.reduce((a, b) => a + b, 0) + PROPS.TEAM_PASS_PRIOR_GAMES * priorPassAvg) / (tpg.length + PROPS.TEAM_PASS_PRIOR_GAMES);
      const wrQbMult = PROPS.wrQbAdj(starterQbProj, teamPassAvg);
      const wrScript = PROPS.wrScriptAdj(env.margin);
      const wrMedianScale = PROPS.wrMedianScaleFor ? PROPS.wrMedianScaleFor(targetDate) : 1.0;
      const normNm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      let localInj = [];
      try { localInj = JSON.parse(fs.readFileSync(path.join(ROOT, `data/nfl/injuries-${targetDate}.json`), "utf8")); } catch (e) {}
      const localInjByKey = new Map((Array.isArray(localInj) ? localInj : []).map(r => [`${r.team}|${normNm(r.player)}`, r]));
      const wkInjById = new Map(injuries.filter(r => n(r.week) === slateWeek && (!r.game_type || r.game_type === "REG") && r.gsis_id).map(r => [r.gsis_id, r]));
      for (const [i, { name, e }] of s.wr.entries()) {
        // v4.1 (2026-12-08): v4 WR model + zero-odds big-favorite blowout trim (m>=+7 -> 0.92) + availability flag + P10-P90 range.
        // Effective Mon 2026-12-14: WR_MEDIAN_SCALE=0.88 right-skew mean->median alignment (zero sportsbook inputs).
        const ypt = PROPS.wrRate(e.cur, e.prior, wrLeague) * wrQbMult;
        const tgt = PROPS.wrTargets(e.cur.filter(x => x.tm === team), e.prior, teamGames.get(team) || [],
                                    priorTeam.has(team) ? mean(priorTeam.get(team)) : lgTeamTgt,
                                    wrLeague.rookieShare).targets * wrScript;
        const proj = Math.max(0, (ypt * tgt * adjPass * wrMedianScale) + CALIBRATION.WR_REC_YARDS);
        const injRec = localInjByKey.get(`${team}|${normNm(name)}`) || (e.id ? wkInjById.get(e.id) : null) || null;
        const avail = PROPS.classifyAvailability(injRec);
        const rng = PROPS.wrRange(tgt, proj);
        push(g, { name, pos: "WR", depth: `WR${i + 1}`, team, opp, gp: e.cur.length, adj: adjPass },
             "WR_REC_YARDS", Math.round(proj), {
               rate_used: r1(ypt), expected_volume: r1(tgt), model_version: PROPS.MODEL_VERSION,
               target_range: rng.targets, yards_range: rng.yards,
               availability_flag: avail.flag, availability_label: avail.label,
               injury_status: avail.status, practice_status: avail.practice, injury_note: avail.injury,
               blocks_wr_over: avail.blocks_wr_over
             });
      }

      // ---- anytime TD: RB1-3, WR1-4, TE1-2, QB1 (leo-nfltd-v2) -------------
      // Same candidate rule and features as the backtest (lib/nfl-td-model.js):
      // usage, TD rate, team points scored, opponent points allowed, home, rank.
      const starterQbId = s.qb_source === "depth_chart" && s.qb[0] ? s.qb[0].e.id : null;
      const tdPool = [...logs.values()]
        .filter(x => x.team === team && x.cur.length && isActive(x.name, x) && !sidelinedIds.has(x.id)
          && (x.pos !== "QB" || !starterQbId || x.id === starterQbId))
        .map(x => ({ name: x.name, pos: x.pos, cur: x.cur, prior: x.prior }));
      for (const c of TDM.candidates(tdPool)) {
        const row = TDM.featureRow({ pos: c.pos, cur: c.cur, prior: c.prior, team, opp,
                                     home: team === g.home_team, scoring: tdScoring, depth: c.depth });
        push(g, { name: c.name, pos: c.pos, depth: c.depth, team, opp, gp: c.cur.length, adj: 1 },
             "ANYTIME_TD", Math.round(TDM.probability(TD_MODEL, row) * 1000) / 1000,
             { model_version: TD_MODEL.model_version, expected_volume: r1(row._use),
               rate_used: Math.round(row.td_rate * 1000) / 1000,
               team_ppg: r1(row.team_ppg), opp_allowed: r1(row.opp_allowed),
               td_stats: tdStats(c, opp) });
      }
    }
  }

  // Rolling weekly workbench feed: combines game-day frozen props (preferred) and
  // early-read props across the active NFL window (today - 1 day through today + 8 days)
  // so /nfl/tools/player-props/ always shows the full upcoming week's slate (Tue-Mon).
  function writeWorkbenchFeed() {
    try {
      const etNow = new Date(Date.now() - 5 * 3600e3);
      const dates = [];
      for (let off = -1; off <= 8; off++) {
        const d = new Date(etNow.getTime() + off * 864e5).toISOString().slice(0, 10);
        dates.push(d);
      }
      const rows = [];
      const seen = new Set();
      for (const d of dates) {
        const gameDayFile = path.join(ROOT, `data/nfl/props-${d}.json`);
        const earlyFile = path.join(ROOT, `data/nfl/props-early/${d}.json`);
        const tdEarlyFile = path.join(ROOT, `data/nfl/td-early/${d}.json`);
        let list = null, isEarly = false;
        if (fs.existsSync(gameDayFile)) {
          try { const j = JSON.parse(fs.readFileSync(gameDayFile, "utf8")); if (Array.isArray(j) && j.length) list = j; } catch (e) {}
        }
        if (!list && fs.existsSync(earlyFile)) {
          try { const j = JSON.parse(fs.readFileSync(earlyFile, "utf8")); if (j && Array.isArray(j.props) && j.props.length) { list = j.props; isEarly = true; } } catch (e) {}
        }
        if (!list && fs.existsSync(tdEarlyFile)) {
          try { const j = JSON.parse(fs.readFileSync(tdEarlyFile, "utf8")); if (j && Array.isArray(j.props) && j.props.length) { list = j.props; isEarly = true; } } catch (e) {}
        }
        if (!list) continue;
        for (const p of list) {
          const k = `${p.date}|${p.matchup}|${p.market}|${p.player}`;
          if (seen.has(k)) continue;
          seen.add(k);
          rows.push(isEarly ? { ...p, early: true } : p);
        }
      }
      if (rows.length) {
        fs.writeFileSync(path.join(ROOT, "data/nfl/props-workbench.json"), JSON.stringify({
          built_at: new Date().toISOString(),
          dates: [...new Set(rows.map(r => r.date))].sort(),
          count: rows.length,
          props: rows
        }));
      }
    } catch (e) {
      console.warn(`  props-workbench.json NOT written: ${e.message}`);
    }
  }

  if (EARLY) {
    const td = props.filter(p => p.market === "ANYTIME_TD");
    const tdDir = path.join(ROOT, "data/nfl/td-early");
    fs.mkdirSync(tdDir, { recursive: true });
    fs.writeFileSync(path.join(tdDir, `${targetDate}.json`), JSON.stringify({ date: targetDate, built_at: new Date().toISOString(), early: true, props: td }, null, 1) + "\n");
    const allDir = path.join(ROOT, "data/nfl/props-early");
    fs.mkdirSync(allDir, { recursive: true });
    fs.writeFileSync(path.join(allDir, `${targetDate}.json`), JSON.stringify({ date: targetDate, built_at: new Date().toISOString(), early: true, props }, null, 1) + "\n");
    writeWorkbenchFeed();
    console.log(`  early: ${props.length} projections (${td.length} TD) -> data/nfl/props-early/${targetDate}.json & td-early/${targetDate}.json (no history, not graded)`);
    return;
  }

  fs.mkdirSync(path.join(ROOT, "data/nfl"), { recursive: true });
  const out = path.join(ROOT, `data/nfl/props-${targetDate}.json`);
  fs.writeFileSync(out, JSON.stringify(props, null, 2));
  // Never let an empty slate blank the published props (see generate-nfl-model.js).
  if (props.length) {
    fs.writeFileSync(path.join(ROOT, "data/nfl/props-today.json"), JSON.stringify(props, null, 2));
  } else {
    console.log("  props: empty for this date, leaving props-today.json untouched");
  }
  writeWorkbenchFeed();

  /*
    FREEZE THE PROJECTION AND ITS FACTORS before anything can revise them.
    A prepare-slate rerun after kickoff has that week's player stats in hand
    and rebuilds every projection from them -- 198 of 290 were rewritten this
    way on 2026-09-20. The factors move with the projection, which matters
    more: they are what the learning system attributes error to.
  */
  try {
    const { recordProps, kickoffUtc } = require("./lib/prediction-history");
    const kickoffs = {};
    for (const g of slate) {
      kickoffs[`${g.away_team} @ ${g.home_team}`] = kickoffUtc(g.gameday, g.gametime);
    }
    const h = recordProps(path.join(ROOT, "data/nfl"), props, kickoffs);
    console.log(`  prop history: +${h.appended} new/changed, ${h.unchanged} unchanged` +
                (h.created ? " (created prop-prediction-history.csv)" : ""));
  } catch (e) {
    console.warn(`  prop history NOT written: ${e.message}`);
  }

  // unified log schema (claude/MODEL_IMPROVEMENT_FRAMEWORK.md)
  const logPath = path.join(ROOT, "data/nfl/nfl-props-log.csv");
  const header = "date,game_id,matchup,market,model_version,status,player,position,model_value,opp_adjustment,games_played,result,actual_value\n";
  const lines = props.map(p => [p.date, p.game_id, `"${p.matchup}"`, p.market, p.model_version,
    "projection", `"${p.player}"`, p.position, p.projection, p.opp_adjustment, p.games_played, "", ""].join(","));
  fs.writeFileSync(logPath, header + lines.join("\n") + "\n");

  const byMarket = {};
  props.forEach(p => byMarket[p.market] = (byMarket[p.market] || 0) + 1);
  console.log(`  wrote ${props.length} props ->`, Object.entries(byMarket).map(([k, v]) => `${k}:${v}`).join("  "));
  console.log(`  ${path.relative(ROOT, out)}`);
})().catch(e => { console.error("FAILED:", e.message); process.exit(1); });
