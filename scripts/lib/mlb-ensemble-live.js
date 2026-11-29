/*
  Leo MLB secondary models, live pre-game read (2027 onward). Built
  2026-11-28 on Lynold's instruction to add secondary models and an ensemble
  average; see scripts/lib/mlb-ensemble-core.js for the math and
  data/backtests/mlb-ensemble-2021-2025.json for the walk-forward record.

  OFF-SEASON GUARD. Nothing here runs while data/mlb-offseason.json exists, or
  for any season before 2027. No 2026 page, record or results file is read
  for writing or changed by this module.

  What it does on a live slate:
    1. Reads Leo (single) from the row generate-member-lab.js just built
       (model_probability, unchanged; this module never alters it).
    2. Builds the Elo model and the Efficiency model read for the same game
       from: the Elo state (data/ensemble/mlb-<season>-elo.json, kept by
       scripts/grade-mlb-ensemble.js), last season's seed
       (data/ensemble/mlb-seed-<season-1>.json, from
       scripts/build-mlb-ensemble-seed.js), today's standings, team hitting
       and pitching season lines, and the two starters' season lines.
    3. Averages the three (win chance and run margin) and attaches the result
       to the row as row.ensemble_read.
    4. Freezes: data/ensemble/mlb-<season>-reads.json keeps, per game, the
       last read captured before the scheduled first pitch. A read captured
       at or after first pitch never overwrites it.

  The market line is never an input. Any failure here leaves the row exactly
  as Leo built it (no ensemble_read) and logs a warning; it never fails the
  slate.
*/
const fs = require("fs");
const path = require("path");
const C = require("./mlb-ensemble-core");

const FIRST_LIVE_SEASON = 2027;
const ENSEMBLE_VERSION = "mlb-ens-1";
const EARLY_READ_N = 50;

function readJsonSafe(file) { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (_) { return null; } }
function writeJson(file, obj) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(obj, null, 2) + "\n", "utf8"); }
const r4 = v => (Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : null);
const r2 = v => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
const ipToOuts = ip => { if (ip == null || ip === "-.--") return 0; const [w, f] = String(ip).split("."); return 3 * Number(w || 0) + Number(f || 0); };

function guard(root, date) {
  if (fs.existsSync(path.join(root, "data", "mlb-offseason.json"))) return "off-season file present";
  const season = Number(String(date).slice(0, 4));
  if (!(season >= FIRST_LIVE_SEASON)) return `season ${season} is before ${FIRST_LIVE_SEASON}`;
  return null;
}

const splitsOf = d => (((d || {}).stats || [])[0] || {}).splits || [];

// League environment to date from team pitching and hitting season lines,
// pulled toward last season early (same 300 team-game rule as the backtest).
function leagueToDate(hitting, pitching, standingsTeams, prior) {
  let g = 0, rs = 0;
  for (const t of Object.values(standingsTeams)) { g += t.g; rs += t.rs; }
  const bat = { ab: 0, h: 0, d: 0, t: 0, hr: 0, sf: 0, hbp: 0, bb: 0, ibb: 0 };
  for (const b of Object.values(hitting)) for (const k of Object.keys(bat)) bat[k] += b[k] || 0;
  const p = { outs: 0, er: 0, so: 0, bb: 0, hbp: 0, hr: 0 };
  for (const x of Object.values(pitching)) for (const k of Object.keys(p)) p[k] += x[k] || 0;
  const ip = p.outs / 3;
  let cur = null;
  if (g >= 60 && ip >= 500) {
    const era = 9 * p.er / ip;
    cur = { rpg: rs / g, woba: C.wobaFromLine(bat), era, fipConst: era - (13 * p.hr + 3 * (p.bb + p.hbp) - 2 * p.so) / ip };
  }
  if (!cur) return prior;
  const w = g / (g + 300);
  const out = {};
  for (const k of Object.keys(prior)) out[k] = w * cur[k] + (1 - w) * prior[k];
  return out;
}

function hittingLine(stat) {
  const n = k => Number(stat[k]) || 0;
  return { g: n("gamesPlayed"), ab: n("atBats"), h: n("hits"), d: n("doubles"), t: n("triples"), hr: n("homeRuns"),
    sf: n("sacFlies"), hbp: n("hitByPitch"), bb: n("baseOnBalls"), ibb: n("intentionalWalks") };
}
function pitchingLine(stat) {
  const n = k => Number(stat[k]) || 0;
  return { outs: ipToOuts(stat.inningsPitched), er: n("earnedRuns"), so: n("strikeOuts"), bb: n("baseOnBalls"), hbp: n("hitBatsmen"), hr: n("homeRuns") };
}
// The live pitcher object from PitcherCore.fetchPitchers carries era/ip, not
// earned runs; earned runs are recovered from them.
function starterLineFromLive(st) {
  if (!st || !(st.ip > 0)) return { outs: 0, er: 0, so: 0, bb: 0, hbp: 0, hr: 0 };
  return { outs: Math.round(st.ip * 3), er: Number.isFinite(st.era) ? Math.round(st.era * st.ip / 9) : 0,
    so: st.so || 0, bb: st.bb || 0, hbp: st.hbp || 0, hr: st.hr || 0 };
}

async function attach({ date, rows, games, standings, pitchers, fetchJson, root, now = new Date() }) {
  const why = guard(root, date);
  if (why) return { skipped: why };
  try {
    const season = Number(String(date).slice(0, 4));
    const params = readJsonSafe(path.join(root, "data", "mlb-ensemble-params.json"));
    const seed = readJsonSafe(path.join(root, "data", "ensemble", `mlb-seed-${season - 1}.json`));
    if (!params || !seed) { console.warn(`MLB ensemble: missing ${!params ? "params" : `seed for ${season - 1}`}; no ensemble read written.`); return { skipped: "missing params or seed" }; }
    const statePath = path.join(root, "data", "ensemble", `mlb-${season}-elo.json`);
    const state = readJsonSafe(statePath) || { season, ratings: C.eloNewSeason(seed.elo_end || {}), applied: [] };
    const ratings = state.ratings;
    const graded = readJsonSafe(path.join(root, "data", "ensemble", `mlb-${season}-graded.json`));
    const ensLabel = graded && graded.ensemble_label ? graded.ensemble_label : `early read, 0 of ${EARLY_READ_N}`;

    const base = "https://statsapi.mlb.com/api/v1/teams/stats?sportId=1&stats=season&season=" + season;
    const [hitData, pitData] = await Promise.all([fetchJson(base + "&group=hitting"), fetchJson(base + "&group=pitching")]);
    const hitting = {}, teamPitching = {};
    for (const s of splitsOf(hitData)) hitting[s.team.id] = hittingLine(s.stat || {});
    for (const s of splitsOf(pitData)) teamPitching[s.team.id] = pitchingLine(s.stat || {});
    const stand = {};
    for (const rec of standings.records || []) for (const t of rec.teamRecords || []) {
      stand[t.team.id] = { g: (t.wins || 0) + (t.losses || 0), rs: t.runsScored || 0, ra: t.runsAllowed || 0 };
    }
    const lg = leagueToDate(hitting, teamPitching, stand, seed.league);

    const gameByPk = new Map(games.map(g => [String(g.gamePk), g]));
    const side = (teamId, spId) => {
      const t = stand[teamId] || { g: 0, rs: 0, ra: 0 }, pt = (seed.teams || {})[teamId] || null;
      const prevRpg = pt && pt.g ? pt.rs / pt.g : null;
      const prevRapg = pt && pt.g ? pt.ra / pt.g : null;
      const sp = C.starterRating(starterLineFromLive(spId ? pitchers[spId] : null), spId ? (seed.pitchers || {})[spId] || null : null, lg);
      return {
        off: { rpg: C.shrinkRate(t.g ? t.rs / t.g : null, t.g, prevRpg, lg.rpg),
               woba: C.shrinkRate(hitting[teamId] ? C.wobaFromLine(hitting[teamId]) : null, t.g, pt ? pt.woba : null, lg.woba) },
        def: { rapg: C.shrinkRate(t.g ? t.ra / t.g : null, t.g, prevRapg, lg.rpg) },
        sp
      };
    };

    const ledgerPath = path.join(root, "data", "ensemble", `mlb-${season}-reads.json`);
    const ledger = readJsonSafe(ledgerPath) || { season, version: ENSEMBLE_VERSION, rule: "Last read captured before the scheduled first pitch. A later capture never replaces it.", games: {} };
    const capturedUtc = now.toISOString();
    let attached = 0, frozenWrites = 0;

    for (const row of rows) {
      const g = gameByPk.get(String(row.game_pk));
      if (!g || !Number.isFinite(row.model_probability)) continue;
      const homeId = g.teams.home.team.id, awayId = g.teams.away.team.id;
      const spH = g.teams.home.probablePitcher && g.teams.home.probablePitcher.id;
      const spA = g.teams.away.probablePitcher && g.teams.away.probablePitcher.id;
      const H = side(homeId, spH), A = side(awayId, spA);
      const singleHome = row.side === "home" ? row.model_probability : 1 - row.model_probability;
      const single = { p: singleHome, margin: C.singleMargin(params.single_margin, singleHome) };
      const elo = C.eloPregame(params.elo, ratings[homeId] ?? C.ELO_MEAN, ratings[awayId] ?? C.ELO_MEAN, H.sp, A.sp, lg);
      const eff = C.runPregame(params.run, H, A, lg);
      const ens = C.ensemble([single, elo, eff]);
      if (!ens) continue;
      const pickHome = ens.p >= 0.5;
      const read = {
        version: ENSEMBLE_VERSION,
        captured_utc: capturedUtc,
        start_utc: row.game_time_iso || g.gameDate || null,
        home_team: row.home_team, away_team: row.away_team,
        home_team_id: homeId, away_team_id: awayId,
        home_sp_id: spH || null, away_sp_id: spA || null,
        single_home_prob: r4(single.p), single_home_margin: r2(single.margin),
        elo_home_prob: r4(elo.p), elo_home_margin: r2(elo.margin),
        elo_home_rating: r2(ratings[homeId] ?? C.ELO_MEAN), elo_away_rating: r2(ratings[awayId] ?? C.ELO_MEAN),
        sp_runs9_home: r2(H.sp.runs9), sp_runs9_away: r2(A.sp.runs9),
        eff_home_prob: r4(eff.p), eff_home_margin: r2(eff.margin),
        eff_proj_home_runs: r2(eff.proj_home), eff_proj_away_runs: r2(eff.proj_away),
        ens_home_prob: r4(ens.p), ens_home_margin: r2(ens.margin), ens_models_used: ens.models_used,
        ens_pick_team: pickHome ? row.home_team : row.away_team,
        ens_pick_prob: r4(pickHome ? ens.p : 1 - ens.p),
        ens_label: ensLabel
      };
      row.ensemble_read = read;
      attached++;
      const start = read.start_utc ? Date.parse(read.start_utc) : NaN;
      if (Number.isFinite(start) && now.getTime() < start) { ledger.games[String(row.game_pk)] = { date, ...read }; frozenWrites++; }
    }
    if (frozenWrites) writeJson(ledgerPath, ledger);
    console.log(`MLB ensemble: ${attached} read(s) attached, ${frozenWrites} frozen-ledger write(s) before first pitch.`);
    return { attached, frozenWrites };
  } catch (e) {
    console.warn("MLB ensemble read unavailable:", e.message);
    return { skipped: e.message };
  }
}

module.exports = { attach, guard, ENSEMBLE_VERSION, EARLY_READ_N, FIRST_LIVE_SEASON, hittingLine, pitchingLine, starterLineFromLive, leagueToDate };
