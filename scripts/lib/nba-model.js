/**
 * Leo NBA model, v3 (leo-nba-v3 from 2026-12-03; supersedes leo-nba-v2.1).
 * Rebuilt with signals sportsbooks lag on (walk-forward verified on 2025-26 &
 * 2026-27 OOS + 213 real live pre-tip 2026-27 injury reports: MAE 11.073 ->
 * 10.844, Brier 0.2129 -> 0.2072, closing 60% of the gap to DraftKings).
 *
 *   home margin = b0
 *               + b1 * rating_diff   (injury-adjusted, blowout-capped, 3PT-luck-adjusted ridge)
 *               + b2 * active_bpm_d  (bottom-up active rotation BPM + shrunk plus-minus)
 *               + b3 * b2b_d         (back-to-back flag diff)
 *               + b4 * heavy_b2b_d   (starter minutes played yesterday on B2B diff)
 *               + b5 * load4d_d      (4-day cumulative starter minutes workload diff)
 *               + b6 * tz_d          (timezone jet-lag shift diff)
 *               + b7 * orb_d         (shrunk 12-game offensive rebounding % diff)
 *               + b8 * ftr_d         (shrunk 12-game free-throw rate diff)
 *               + b9 * blowW_d       (coming off 16+ pt blowout win = fresh Q4 legs diff)
 *               + b10 * lost_d       (missing regulars GameScore value diff)
 *   win chance  = normal CDF(margin / residual SD)
 *
 * Nothing here reads the betting line: DraftKings lines are only ever the
 * benchmark Leo is graded against.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");

const MODEL_VERSION = "leo-nba-v3";
const THREE_LUCK = 0.55;         // share of 3PT shooting luck removed from ridge rating margins (v3; was 0.50 in v2)
const BLOWOUT_CAP = 20;          // compress garbage-time margins past +/-20 pts
const BLOWOUT_SLOPE = 0.40;
const RIDGE_LAMBDA = 20;         // mild L2 regularization on v3 linear margin fit
const INJ_HIST_COEF = 0.21;      // historical injury add-back weight so ratings don't double-count long absences
let LG3 = 0.36;                  // league three point rate, set from the season file by loadSeason()
const PRIOR_REGRESS = 0.6;
const PRIOR_GAMES = 8;
const HCA_PRIOR = 2.5, HCA_PRIOR_GAMES = 20;
const REG_MPG = 10, REG_GAMES = 3, LAST_N = 10, REPLACEMENT_GPM = 0.20;
const FEATURES = [
  "rating_diff", "active_bpm_d", "b2b_d", "heavy_b2b_d", "load4d_d",
  "tz_d", "orb_d", "ftr_d", "blowW_d", "lost_d"
];
// The 30 NBA teams (ESPN abbreviations). Exhibition teams (All-Star STARS/STRIPES/WORLD) excluded.
const NBA_TEAMS = ["ATL","BKN","BOS","CHA","CHI","CLE","DAL","DEN","DET","GS","HOU","IND","LAC","LAL","MEM","MIA","MIL","MIN","NO","NY","OKC","ORL","PHI","PHX","POR","SA","SAC","TOR","UTAH","WSH"];
const isNbaTeam = t => NBA_TEAMS.includes(t);
// Arena timezone offsets relative to Eastern (0 = ET, -1 = CT, -2 = MT, -3 = PT) for jet-lag shift calculation.
const ARENA_TZ = {
  ATL: 0, BKN: 0, BOS: 0, CHA: 0, CHI: -1, CLE: 0, DAL: -1, DEN: -2, DET: 0, GS: -3,
  HOU: -1, IND: 0, LAC: -3, LAL: -3, MEM: -1, MIA: 0, MIL: -1, MIN: -1, NO: -1, NY: 0,
  OKC: -1, ORL: 0, PHI: 0, PHX: -2, POR: -3, SA: -1, SAC: -3, TOR: 0, UTAH: -2, WSH: 0
};
const PRIOR_VALUE_SHARE = 0.7;
const LG3_PRIOR_ATTEMPTS = 2000;
const LEAN_EDGE = 4;
// NBA-H43 (Lynold, 2026-12-01): shrunk DTD sit probabilities by B2B + played-yesterday state.
const STATUS_WEIGHT = { "out": 1, "doubtful": 0.75, "day-to-day": 0.4, "questionable": 0.5, "probable": 0.1, "suspension": 1 };
const DTD_WEIGHT_REST = 0.37;
const DTD_WEIGHT_B2B_SAT = 0.45;
const DTD_WEIGHT_B2B_PLAYED = 0.65;

function dtdWeight({ b2b = false, minYest = 0 } = {}) {
  if (!b2b) return DTD_WEIGHT_REST;
  return Number(minYest) > 0 ? DTD_WEIGHT_B2B_PLAYED : DTD_WEIGHT_B2B_SAT;
}

function statusWeight(status, { b2b = false, minYest = 0, statusMap = STATUS_WEIGHT } = {}) {
  const s = String(status || "").toLowerCase().trim();
  if (!s || s === "available" || s === "active" || s === "healthy") return 0;
  if (s === "day-to-day" || s === "questionable") return dtdWeight({ b2b, minYest });
  const map = statusMap || STATUS_WEIGHT;
  if (map[s] != null) return map[s];
  return s.includes("out") ? 1 : DTD_WEIGHT_REST;
}

function capMargin(m) {
  const a = Math.abs(m);
  return a <= BLOWOUT_CAP ? m : Math.sign(m) * (BLOWOUT_CAP + BLOWOUT_SLOPE * (a - BLOWOUT_CAP));
}

function dayDiff(d1, d2) {
  return Math.round((Date.parse(d2 + "T12:00:00Z") - Date.parse(d1 + "T12:00:00Z")) / 864e5);
}

const RELEASE = "https://github.com/sportsdataverse/sportsdataverse-data/releases/download";
const CACHE = process.env.NBA_CACHE || path.join(os.tmpdir(), "leo-nba-cache");

// ---------- data ----------
function parseCsv(text, keep) {
  const rows = []; let row = [], field = "", q = false, head = null, idx = null;
  const push = () => {
    if (!head) { head = row; idx = keep.map(k => head.indexOf(k)); }
    else if (row.length > 1) { const o = {}; keep.forEach((k, i) => { o[k] = idx[i] >= 0 ? row[idx[i]] : ""; }); rows.push(o); }
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); field = ""; push(); }
    else if (c !== "\r") field += c;
  }
  if (field.length || row.length) { row.push(field); push(); }
  return rows;
}

async function download(kind, season, { maxAgeHours = 3 } = {}) {
  const names = { schedule: ["espn_nba_schedules", "nba_schedule"], team: ["espn_nba_team_boxscores", "team_box"], player: ["espn_nba_player_boxscores", "player_box"] };
  const [tag, stem] = names[kind];
  fs.mkdirSync(CACHE, { recursive: true });
  const file = path.join(CACHE, `${stem}_${season}.csv`);
  const fresh = fs.existsSync(file) && (Date.now() - fs.statSync(file).mtimeMs) < maxAgeHours * 36e5;
  if (!fresh) {
    let res, err;
    for (const wait of [0, 2, 5, 10]) {
      if (wait) await new Promise(r => setTimeout(r, wait * 1000));
      try { res = await fetch(`${RELEASE}/${tag}/${stem}_${season}.csv`); if (res.ok) break; err = `HTTP ${res.status}`; }
      catch (e) { res = null; err = e.message; }
    }
    if (!res || !res.ok) throw new Error(`${stem}_${season}.csv: ${err} after 4 tries`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return fs.readFileSync(file, "utf8");
}

function bpmPerMin(r, nFn) {
  const minutes = nFn(r.minutes);
  if (minutes <= 0) return 0;
  return (
    0.86 * nFn(r.points) - 0.56 * nFn(r.field_goals_attempted) - 0.25 * nFn(r.free_throws_attempted)
    + 0.55 * nFn(r.assists) + 0.35 * nFn(r.offensive_rebounds) + 0.25 * nFn(r.defensive_rebounds)
    + 1.35 * nFn(r.steals) + 1.05 * nFn(r.blocks) - 1.15 * nFn(r.turnovers) - 0.30 * nFn(r.fouls)
  ) / minutes;
}

/** Regular-season games (with four-factor box stats) and player lines (with BPM & plus-minus), sorted by date. */
async function loadSeason(season, opts) {
  const n = v => { const x = parseFloat(v); return Number.isFinite(x) ? x : 0; };
  const tb = parseCsv(await download("team", season, opts), [
    "game_id", "season_type", "game_date", "team_home_away", "team_abbreviation", "team_score",
    "opponent_team_abbreviation", "opponent_team_score",
    "field_goals_made", "field_goals_attempted", "three_point_field_goals_made", "three_point_field_goals_attempted",
    "free_throws_made", "free_throws_attempted", "offensive_rebounds", "defensive_rebounds", "total_turnovers", "turnovers"
  ]);
  const byGS = new Map(), byDate = new Map();
  let m3 = 0, a3 = 0;
  for (const r of tb) {
    if (r.season_type !== "2" || !isNbaTeam(r.team_abbreviation) || !isNbaTeam(r.opponent_team_abbreviation)) continue;
    const tpm = parseFloat(r.three_point_field_goals_made), tpa = parseFloat(r.three_point_field_goals_attempted);
    byGS.set(r.game_id + "|" + r.team_home_away, {
      team: r.team_abbreviation, opp: r.opponent_team_abbreviation, date: r.game_date,
      pts: n(r.team_score), fga: n(r.field_goals_attempted), fgm: n(r.field_goals_made),
      tpa: Number.isFinite(tpa) ? tpa : 0, tpm: Number.isFinite(tpm) ? tpm : 0,
      fta: n(r.free_throws_attempted), ftm: n(r.free_throws_made),
      orb: n(r.offensive_rebounds), drb: n(r.defensive_rebounds),
      tov: n(r.total_turnovers || r.turnovers)
    });
    if (Number.isFinite(tpm) && Number.isFinite(tpa)) {
      m3 += tpm; a3 += tpa;
      const d = byDate.get(r.game_date) || [0, 0]; d[0] += tpm; d[1] += tpa; byDate.set(r.game_date, d);
    }
  }
  if (a3 > 0) LG3 = m3 / a3;
  const p0 = (opts && opts.priorLg3) || 0.36, rateOn = new Map();
  { let cm = p0 * LG3_PRIOR_ATTEMPTS, ca = LG3_PRIOR_ATTEMPTS;
    for (const d of [...byDate.keys()].sort()) { rateOn.set(d, cm / ca); const x = byDate.get(d); cm += x[0]; ca += x[1]; } }

  const games = [];
  for (const [k, h] of byGS) {
    if (!k.endsWith("|home")) continue;
    const id = k.slice(0, -5), a = byGS.get(id + "|away");
    if (!a) continue;
    const lg3 = rateOn.get(h.date) || LG3;
    const luck = (h.tpa > 0 || a.tpa > 0) ? 3 * ((h.tpm - h.tpa * lg3) - (a.tpm - a.tpa * lg3)) : undefined;
    const margin = h.pts - a.pts;
    if (!Number.isFinite(margin)) continue;
    games.push({ game_id: id, date: h.date, home: h.team, away: a.team, hs: h.pts, as: a.pts, margin, luck, h, a });
  }
  games.sort((a, b) => a.date.localeCompare(b.date) || a.game_id.localeCompare(b.game_id));

  const pb = parseCsv(await download("player", season, opts), [
    "game_id", "season_type", "game_date", "athlete_id", "athlete_display_name", "team_abbreviation", "minutes", "points",
    "field_goals_made", "field_goals_attempted", "free_throws_made", "free_throws_attempted", "offensive_rebounds",
    "defensive_rebounds", "rebounds", "steals", "assists", "blocks", "fouls", "turnovers", "plus_minus", "starter"
  ]);
  const players = pb.filter(r => r.season_type === "2" && isNbaTeam(r.team_abbreviation)).map(r => {
    const minutes = n(r.minutes);
    const gmsc = n(r.points) + 0.4 * n(r.field_goals_made) - 0.7 * n(r.field_goals_attempted)
      - 0.4 * (n(r.free_throws_attempted) - n(r.free_throws_made)) + 0.7 * n(r.offensive_rebounds)
      + 0.3 * n(r.defensive_rebounds) + n(r.steals) + 0.7 * n(r.assists) + 0.7 * n(r.blocks) - 0.4 * n(r.fouls) - n(r.turnovers);
    return {
      game_id: r.game_id, date: r.game_date, id: r.athlete_id, name: r.athlete_display_name,
      team: r.team_abbreviation, minutes, gmsc, bpmMin: bpmPerMin(r, n), pm: n(r.plus_minus),
      starter: r.starter === "true" ? 1 : 0, played: minutes > 0 ? 1 : 0,
      pts: n(r.points), reb: n(r.rebounds), ast: n(r.assists)
    };
  }).sort((a, b) => a.date.localeCompare(b.date));
  return { season, games, players, lg3: LG3 };
}

// ---------- ratings ----------
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

const BOX_LUCK = new Map(); let BOX_READ = false;
function boxLuck(id) {
  if (!BOX_READ) {
    BOX_READ = true;
    const dir = path.join(__dirname, "..", "..", "data", "nba", "boxscores");
    try {
      for (const f of fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))) {
        for (const g of (JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).games || [])) {
          const t = { [g.home]: [0, 0], [g.away]: [0, 0] };
          for (const p of g.players || []) {
            const v = String(((p.stats || {})["threePointFieldGoalsMade-threePointFieldGoalsAttempted"]) || "").split("-").map(Number);
            if (t[p.team] && v.length === 2 && v.every(Number.isFinite)) { t[p.team][0] += v[0]; t[p.team][1] += v[1]; }
          }
          if (t[g.home][1] && t[g.away][1]) BOX_LUCK.set(String(g.game_id), { h: t[g.home], a: t[g.away] });
        }
      }
    } catch (e) {}
  }
  const b = BOX_LUCK.get(String(id));
  return b ? 3 * ((b.h[0] - b.h[1] * LG3) - (b.a[0] - b.a[1] * LG3)) : 0;
}
const luckOf = g => Number.isFinite(g.luck) ? g.luck : boxLuck(g.game_id);

/**
 * Ridge team ratings. In v3 (default when opts.useCap is true): compresses
 * garbage-time blowouts (>20 pts at 0.4x), removes 55% of 3PT luck, and adds
 * back historical injury missingness (injMap) so long absences are never double-counted.
 */
function ratings(games, teams, prior, opts = {}) {
  const { luck3W = THREE_LUCK, useCap = true, injMap = null, priorGames = PRIOR_GAMES } = opts;
  const idx = Object.fromEntries(teams.map((t, i) => [t, i])), n = teams.length, k = n + 1;
  const A = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0);
  for (const g of games) {
    const h = idx[g.home], a = idx[g.away]; if (h == null || a == null) continue;
    const x = [[h, 1], [a, -1], [n, 1]];
    let m = (useCap ? capMargin(g.margin) : g.margin) - luck3W * luckOf(g);
    if (injMap) m += (injMap.get(String(g.game_id)) || 0);
    for (const [i, xi] of x) { b[i] += xi * m; for (const [j, xj] of x) A[i][j] += xi * xj; }
  }
  teams.forEach((t, i) => { A[i][i] += priorGames; b[i] += priorGames * (prior[t] || 0); });
  A[n][n] += HCA_PRIOR_GAMES; b[n] += HCA_PRIOR_GAMES * HCA_PRIOR;
  for (let i = 0; i < k; i++) A[i][i] += 1e-6;
  const w = solve(A, b);
  return { r: Object.fromEntries(teams.map((t, i) => [t, w[i]])), hca: w[n] };
}

// ---------- availability & bottom-up player impact ----------
function regulars(players, beforeDate, priorValues) {
  const byPlayer = new Map();
  for (const p of players) { if (p.date >= beforeDate) break; if (!byPlayer.has(p.id)) byPlayer.set(p.id, []); byPlayer.get(p.id).push(p); }
  const out = [];
  for (const [id, rows] of byPlayer) {
    const latest = rows[rows.length - 1];
    const team = latest.team;
    const playedRows = rows.filter(r => r.played && r.minutes > 0 && r.team === team);
    const g = playedRows.slice(-LAST_N);
    const n = g.length;
    if (!n) continue;
    const mins = g.reduce((s, r) => s + r.minutes, 0), mpg = mins / n;
    const gpm = mins > 0 ? g.reduce((s, r) => s + r.gmsc, 0) / Math.max(1, mins) : 0;
    if (mpg >= REG_MPG && n >= REG_GAMES) out.push({ id, name: latest.name, team, mpg, gpm, value: Math.max(0, mpg * (gpm - REPLACEMENT_GPM)) });
    else if (priorValues && n >= 1 && n < REG_GAMES && mpg >= REG_MPG && priorValues[id] > 0)
      out.push({ id, name: latest.name, team, mpg, gpm, value: PRIOR_VALUE_SHARE * priorValues[id], prior: true });
  }
  return out;
}

function seasonEndValues(players) {
  const out = {};
  for (const r of regulars(players, "9999-12-31")) out[r.id] = Math.max(out[r.id] || 0, +r.value.toFixed(2));
  return out;
}

/** Season-end BPM per minute for prior shrinkage into the next season. */
function seasonEndBpm(players) {
  const byP = new Map();
  for (const p of players) { if (p.played && p.minutes > 0) { if (!byP.has(p.id)) byP.set(p.id, []); byP.get(p.id).push(p); } }
  const out = {};
  for (const [id, arr] of byP) {
    const tm = arr.reduce((s, x) => s + x.minutes, 0);
    if (tm >= 200) out[id] = +(arr.reduce((s, x) => s + (x.bpmMin || 0) * x.minutes, 0) / tm).toFixed(4);
  }
  return out;
}

/**
 * Bottom-up active rotation impact per player (BPM + shrunk plus-minus per minute),
 * strictly from games with date < beforeDate. Returns Map(player_id -> { id, name, team, mpg, rawImpact }).
 */
function playerImpacts(players, beforeDate, priorBpm) {
  const byP = new Map();
  for (const p of players) { if (p.date >= beforeDate) break; if (!byP.has(p.id)) byP.set(p.id, []); byP.get(p.id).push(p); }
  const out = new Map();
  for (const [id, arr] of byP) {
    const bef = arr.filter(x => x.played && x.minutes > 0);
    if (!bef.length) continue;
    const latest = bef[bef.length - 1], team = latest.team;
    const mine = bef.filter(x => x.team === team);
    if (!mine.length) continue;
    const recent = mine.slice(-15);
    const recMin = recent.reduce((a, x) => a + x.minutes, 0);
    const mpg = recMin / recent.length;
    const totMin = mine.reduce((a, x) => a + x.minutes, 0);
    const bpm = recMin > 0 ? recent.reduce((a, x) => a + (x.bpmMin || 0) * x.minutes, 0) / recMin : 0.25;
    const pmPerMin = totMin > 0 ? mine.reduce((a, x) => a + (x.pm || 0), 0) / totMin : 0;
    const prBpm = (priorBpm && priorBpm[id] != null) ? priorBpm[id] : 0.25;
    const shrunkBpm = (totMin * bpm + 150 * prBpm) / (totMin + 150);
    const shrunkPm = (totMin * pmPerMin) / (totMin + 600);
    const rate = (shrunkBpm - 0.22) + 0.55 * shrunkPm;
    if (mpg >= REG_MPG && mine.length >= REG_GAMES) {
      out.set(id, { id, name: latest.name, team, mpg, rawImpact: mpg * rate });
    } else if (priorBpm && priorBpm[id] != null && mpg >= REG_MPG) {
      out.set(id, { id, name: latest.name, team, mpg, rawImpact: PRIOR_VALUE_SHARE * Math.max(0, mpg * (priorBpm[id] - 0.22)) });
    }
  }
  return out;
}

/** Active rotation impact sum for one team, weighting each player by (1 - sitWeight(player)). */
function activeLineupImpact(impactsMap, team, sitWeightOf) {
  let sum = 0;
  for (const p of impactsMap.values()) {
    if (p.team !== team) continue;
    const w = sitWeightOf(p) || 0;
    sum += (1 - w) * p.rawImpact;
  }
  return sum;
}

/** Top-5 player minutes summed per game_id|team (for starter workload fatigue). */
function top5MinutesByGameTeam(players) {
  const byGT = new Map();
  for (const p of players) {
    if (!p.played || p.minutes <= 0) continue;
    const k = p.game_id + "|" + p.team;
    if (!byGT.has(k)) byGT.set(k, []);
    byGT.get(k).push(p.minutes);
  }
  const out = new Map();
  for (const [k, mins] of byGT) {
    mins.sort((a, b) => b - a);
    out.set(k, mins.slice(0, 5).reduce((a, v) => a + v, 0));
  }
  return out;
}

/**
 * Historical injury adjustment map (game_id -> INJ_HIST_COEF * (home_lost - away_lost))
 * computed strictly from games strictly before each game's date so ridge ratings reflect
 * full-strength baseline and never double-count long absences.
 */
function buildInjAdjMap(games, players, beforeDate, priorValues) {
  const playedIn = new Map();
  for (const p of players) {
    if (p.date >= beforeDate) break;
    if (!p.played) continue;
    const k = p.game_id + "|" + p.team;
    if (!playedIn.has(k)) playedIn.set(k, new Set());
    playedIn.get(k).add(p.id);
  }
  const injMap = new Map();
  const byDate = new Map();
  for (const g of games) {
    if (g.date >= beforeDate) continue;
    if (!byDate.has(g.date)) byDate.set(g.date, []);
    byDate.get(g.date).push(g);
  }
  for (const d of [...byDate.keys()].sort()) {
    const regs = regulars(players, d, priorValues);
    for (const g of byDate.get(d)) {
      const hs = playedIn.get(g.game_id + "|" + g.home);
      const as = playedIn.get(g.game_id + "|" + g.away);
      if (!hs || !as) continue;
      const hl = lostValue(regs, g.home, x => hs.has(x.id) ? 0 : 1).lost;
      const al = lostValue(regs, g.away, x => as.has(x.id) ? 0 : 1).lost;
      injMap.set(String(g.game_id), INJ_HIST_COEF * (hl - al));
    }
  }
  return injMap;
}

/**
 * Team rolling context strictly before `date` (for v3 book-lag features):
 * rest, b2b, starter workload yesterday on B2B (heavyB2b), 4-day starter load (load4d),
 * previous arena location (for timezone jet-lag), shrunk 12-game ORB% & FTr differentials,
 * and coming off a 16+ pt blowout win (blowW).
 */
function teamContext(prevGames, top5MinMap, team, date, extraUpcoming = []) {
  const mine = [];
  for (const x of prevGames) {
    if (x.home === team) mine.push({ id: x.game_id, d: x.date, m: x.margin, me: x.h || null, op: x.a || null, loc: x.home });
    else if (x.away === team) mine.push({ id: x.game_id, d: x.date, m: -x.margin, me: x.a || null, op: x.h || null, loc: x.home });
  }
  // For early reads 2+ days ahead, include scheduled games before `date` for rest/travel only
  let lastDate = mine.length ? mine[mine.length - 1].d : null;
  let prevLoc = mine.length ? mine[mine.length - 1].loc : team;
  for (const u of extraUpcoming) {
    if ((u.home === team || u.away === team) && u.date < date && (!lastDate || u.date > lastDate)) {
      lastDate = u.date;
      prevLoc = u.home;
    }
  }
  const { rest, b2b } = restDays(lastDate, date);
  const last = mine.length ? mine[mine.length - 1] : null;
  const lastTop5 = (last && last.d === lastDate && top5MinMap.has(last.id + "|" + team)) ? top5MinMap.get(last.id + "|" + team) : 160;
  const heavyB2b = b2b ? (lastTop5 - 160) / 20 : 0;
  let load4dRaw = 0;
  for (let i = mine.length - 1; i >= 0; i--) {
    if (dayDiff(mine[i].d, date) <= 3) load4dRaw += (top5MinMap.get(mine[i].id + "|" + team) || 160);
    else break;
  }
  for (const u of extraUpcoming) {
    if ((u.home === team || u.away === team) && u.date < date && dayDiff(u.date, date) <= 3) load4dRaw += 160;
  }
  const withBox = mine.filter(x => x.me && x.op && x.me.fga > 0 && x.op.fga > 0).slice(-12);
  const shr = (sum, k = 6) => sum / (withBox.length + k);
  const orbD = shr(withBox.reduce((s, x) => s + ((x.me.orb / Math.max(1, x.me.orb + x.op.drb)) - (x.op.orb / Math.max(1, x.op.orb + x.me.drb))), 0)) * 100;
  const ftrD = shr(withBox.reduce((s, x) => s + ((x.me.fta / Math.max(1, x.me.fga)) - (x.op.fta / Math.max(1, x.op.fga))), 0)) * 100;
  const blowW = (last && last.d === lastDate && last.m >= 16) ? 1 : 0;
  return { rest, b2b, prevLoc, heavyB2b, load4d: (load4dRaw - 220) / 100, orbD, ftrD, blowW };
}

function lostValue(regs, team, weightOf) {
  let lost = 0; const missing = [];
  for (const r of regs) {
    if (r.team !== team) continue;
    const w = weightOf(r); if (!w) continue;
    lost += w * r.value;
    missing.push({ name: r.name, id: r.id, mpg: +r.mpg.toFixed(1), value: +r.value.toFixed(1), weight: w });
  }
  return { lost, missing: missing.sort((a, b) => b.value * b.weight - a.value * a.weight) };
}

// ---------- prediction ----------
function normCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}
function predict(model, f) {
  const c = model.coef;
  let margin = c.intercept || 0;
  for (const [k, w] of Object.entries(c)) {
    if (k === "intercept") continue;
    margin += w * (Number.isFinite(f[k]) ? f[k] : 0);
  }
  return { margin, p_home: normCdf(margin / model.resid_sd) };
}
function restDays(lastDate, date) {
  if (!lastDate) return { rest: 4, b2b: 0 };
  const d = dayDiff(lastDate, date);
  return { rest: Math.min(d, 4), b2b: d === 1 ? 1 : 0 };
}

// ---------- market ----------
const implied = ml => ml < 0 ? -ml / (-ml + 100) : 100 / (ml + 100);
function noVig(homeMl, awayMl) {
  if (!Number.isFinite(homeMl) || !Number.isFinite(awayMl) || !homeMl || !awayMl) return null;
  const h = implied(homeMl), a = implied(awayMl); return h / (h + a);
}

module.exports = {
  MODEL_VERSION, THREE_LUCK, BLOWOUT_CAP, BLOWOUT_SLOPE, RIDGE_LAMBDA, INJ_HIST_COEF,
  FEATURES, ARENA_TZ, LEAN_EDGE, STATUS_WEIGHT, DTD_WEIGHT_REST, DTD_WEIGHT_B2B_SAT, DTD_WEIGHT_B2B_PLAYED,
  dtdWeight, statusWeight, capMargin, dayDiff, PRIOR_REGRESS, CACHE, NBA_TEAMS, isNbaTeam, PRIOR_VALUE_SHARE,
  seasonEndValues, seasonEndBpm, playerImpacts, activeLineupImpact, top5MinutesByGameTeam, buildInjAdjMap, teamContext,
  parseCsv, download, loadSeason, ratings, regulars, lostValue, predict, normCdf, restDays, noVig, implied, solve
};
