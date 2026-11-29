#!/usr/bin/env node
/*
  Walk-forward backtest: Leo (single) reproduction, Elo model, Run model and
  their simple-average ensemble, MLB regular seasons 2021-2025.

  Usage:
    node scripts/backtest-mlb-ensemble.js <retrosheet_dir>

  <retrosheet_dir> must hold, for 2019-2025 (2019-2020 are warm-up only):
    glYYYY.txt   Retrosheet game logs (chadwickbureau/retrosheet on GitHub,
                 seasons/YYYY/GLYYYY.TXT)
    pitYYYY.csv  per-pitcher per-game lines made from the same mirror's event
                 files with Chadwick's cwdaily:
                   cwdaily -y YYYY -f 0,1,2,4,5,8,36,37,44,45,47,48,49,53,55,56,57,59 YYYY*.EV?
                 (only rows with P_G = 1 are used)
  Retrosheet is free; nothing here touches a paid source, and no market line
  is read anywhere.

  Walk-forward rules:
    - Every fitted number used for season S (Elo K / home edge / pitcher
      weight, the run model's coefficients and dispersion, the margin lines)
      is fitted on seasons before S only.
    - Inside a season every read uses only games from earlier dates: the whole
      day is read first, then that day's results update the state. That is the
      same order as the live pre-game read.

  Writes:
    data/backtests/mlb-ensemble-2021-2025.json   per season + pooled table
    data/mlb-ensemble-params.json                parameters fitted on
                                                 2019-2025, for the 2027 live read
*/
const fs = require("fs");
const path = require("path");
const PitcherCore = require("../js/pitcher-matchup-core.js");
const { ERA_K, PITCHER_SCORE_GAP_CLAMP } = require("./lib/pitcher-boost-constants");
const C = require("./lib/mlb-ensemble-core");

const ROOT = path.resolve(__dirname, "..");
const DIR = process.argv[2];
if (!DIR) { console.error("usage: backtest-mlb-ensemble.js <retrosheet_dir>"); process.exit(1); }

const SEASONS = [2019, 2020, 2021, 2022, 2023, 2024, 2025];
const EVAL = [2021, 2022, 2023, 2024, 2025];

// Live constants copied from generate-member-lab.js (2026 build). Not imported
// because that file runs its pipeline on require.
const PYTH_EXP = 1.83, FORM_WEIGHT = 0.25;
const VENUE_WEIGHT = 0.5, VENUE_SHRINK = 40, VENUE_CAP = 0.06;
const MONEYLINE_CALIBRATION_K = 0.50;

// Franchise code changes across seasons (carry ratings and priors).
const FRANCHISE = { ATH: "OAK" };
const fr = t => FRANCHISE[t] || t;

function parseCsvLine(line) {
  const out = []; let cur = ""; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}
const num = v => (v === "" || v == null ? 0 : Number(v));

function loadGames(year) {
  const lines = fs.readFileSync(path.join(DIR, `gl${year}.txt`), "utf8").split(/\r?\n/).filter(Boolean);
  return lines.map(l => {
    const f = parseCsvLine(l);
    const bat = o => ({ ab: num(f[o]), h: num(f[o + 1]), d: num(f[o + 2]), t: num(f[o + 3]), hr: num(f[o + 4]),
      sf: num(f[o + 7]), hbp: num(f[o + 8]), bb: num(f[o + 9]), ibb: num(f[o + 10]), so: num(f[o + 11]) });
    const date = f[0], gnum = f[1], away = fr(f[3]), home = fr(f[6]);
    return {
      season: year, date, gnum, away, home,
      id: `${f[6]}${date}${gnum}`,
      awayRuns: num(f[9]), homeRuns: num(f[10]),
      awayBat: bat(21), homeBat: bat(49),
      awaySp: f[101], homeSp: f[103]
    };
  }).filter(g => g.homeRuns !== g.awayRuns)
    .sort((a, b) => (a.date + a.gnum).localeCompare(b.date + b.gnum));
}

function loadPitching(year) {
  // GAME_ID,GAME_DT,GAME_CT,TEAM_ID,PLAYER_ID,HOME_FL,P_G,P_GS,P_OUT,P_TBF,P_R,P_ER,P_H,P_HR,P_BB,P_IBB,P_SO,P_HP
  const byGame = new Map();
  for (const l of fs.readFileSync(path.join(DIR, `pit${year}.csv`), "utf8").split(/\r?\n/)) {
    if (!l) continue;
    const f = parseCsvLine(l);
    if (f[6] !== "1") continue;
    const row = { pid: f[4], gs: f[7] === "1", outs: num(f[8]), er: num(f[11]), h: num(f[12]), hr: num(f[13]),
      bb: num(f[14]), so: num(f[16]), hbp: num(f[17]) };
    if (!byGame.has(f[0])) byGame.set(f[0], []);
    byGame.get(f[0]).push(row);
  }
  return byGame;
}

// ---------- season state ----------

function emptyTeam() {
  return { g: 0, w: 0, rs: 0, ra: 0, hw: 0, hl: 0, aw: 0, al: 0, last: [],
    bat: { ab: 0, h: 0, d: 0, t: 0, hr: 0, sf: 0, hbp: 0, bb: 0, ibb: 0, so: 0 } };
}
const addLine = (a, b) => { for (const k of Object.keys(a)) a[k] += b[k] || 0; };
function emptyPit() { return { outs: 0, er: 0, so: 0, bb: 0, hbp: 0, hr: 0, h: 0 }; }

function leagueOf(teams, pitchers, fallback) {
  let g = 0, rs = 0; const bat = emptyTeam().bat;
  for (const t of Object.values(teams)) { g += t.g; rs += t.rs; addLine(bat, t.bat); }
  const p = emptyPit();
  for (const x of Object.values(pitchers)) addLine(p, x);
  const ip = p.outs / 3;
  if (g < 60 || ip < 500) return fallback;
  const era = 9 * p.er / ip;
  const fipRaw = (13 * p.hr + 3 * (p.bb + p.hbp) - 2 * p.so) / ip;
  return { rpg: rs / g, woba: C.wobaFromLine(bat), era, fipConst: era - fipRaw };
}

function blendLeague(cur, prior, n) {
  // League to date, pulled toward last season early on (300 team-games).
  if (!prior) return cur;
  if (!cur) return prior;
  const w = n / (n + 300);
  const out = {};
  for (const k of Object.keys(prior)) out[k] = w * cur[k] + (1 - w) * prior[k];
  return out;
}

// Leo (single) reproduction from season-to-date standings and starter lines.
function singleCore(teams, home, away, spH, spA) {
  const strength = {};
  const homeD = [], awayD = [];
  for (const [id, t] of Object.entries(teams)) {
    const overall = t.g ? t.w / t.g : null;
    const hn = t.hw + t.hl, an = t.aw + t.al;
    const hs = hn ? { pct: t.hw / hn, n: hn } : null;
    const as = an ? { pct: t.aw / an, n: an } : null;
    if (overall !== null && hs) homeD.push(hs.pct - overall);
    if (overall !== null && as) awayD.push(as.pct - overall);
    const pyth = t.g ? Math.pow(t.rs, PYTH_EXP) / (Math.pow(t.rs, PYTH_EXP) + Math.pow(t.ra, PYTH_EXP)) : 0.5;
    const form = t.last.length ? t.last.reduce((s, x) => s + x, 0) / t.last.length : null;
    strength[id] = { overall, home: hs, away: as, pyth: Number.isFinite(pyth) ? pyth : 0.5, form };
  }
  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const lh = mean(homeD);
  const sH = strength[home] || { pyth: 0.5, form: null, home: null, overall: null };
  let edge = 0;
  if (sH.home && sH.overall !== null) {
    const raw = (sH.home.pct - sH.overall) - lh;
    edge = Math.max(-VENUE_CAP, Math.min(VENUE_CAP, raw * (sH.home.n / (sH.home.n + VENUE_SHRINK))));
  }
  const formH = sH.form === null ? sH.pyth : (1 - FORM_WEIGHT) * sH.pyth + FORM_WEIGHT * sH.form;
  const pBase = Math.max(0.05, Math.min(0.95, formH + VENUE_WEIGHT * edge));
  const score = st => {
    const ip = st ? st.outs / 3 : 0;
    if (!ip) return PitcherCore.scorePitcher({ name: "x", missing: true }).score;
    return PitcherCore.scorePitcher({ name: "x", era: 9 * st.er / ip, whip: (st.h + st.bb) / ip, ip, so: st.so, bb: st.bb, gs: 1, gp: 1 }).score;
  };
  const gap = C.clamp(score(spH) - score(spA), -PITCHER_SCORE_GAP_CLAMP, PITCHER_SCORE_GAP_CLAMP);
  const odds = (pBase / (1 - pBase)) * Math.exp(ERA_K * gap);
  const p = odds / (1 + odds);
  return 0.5 + MONEYLINE_CALIBRATION_K * (p - 0.5);
}

// ---------- pass 1: build every game's model-independent inputs ----------

function buildRows() {
  const rows = [];
  let prevTeams = null, prevPitchers = null, prevLeague = null;
  for (const year of SEASONS) {
    const games = loadGames(year);
    const pit = loadPitching(year);
    const teams = {}, pitchers = {};
    const defaultLeague = prevLeague || { rpg: 4.5, woba: 0.315, era: 4.3, fipConst: 3.1 };
    const byDate = new Map();
    for (const g of games) { if (!byDate.has(g.date)) byDate.set(g.date, []); byDate.get(g.date).push(g); }
    for (const [, day] of byDate) {
      const nTeamGames = Object.values(teams).reduce((s, t) => s + t.g, 0);
      const lgCur = leagueOf(teams, pitchers, null);
      const lg = blendLeague(lgCur, prevLeague, nTeamGames) || defaultLeague;
      for (const g of day) {
        for (const t of [g.home, g.away]) if (!teams[t]) teams[t] = emptyTeam();
        const side = (team, opp, spId) => {
          const t = teams[team], pt = prevTeams && prevTeams[team];
          const prevRpg = pt && pt.g ? pt.rs / pt.g : null;
          const prevRapg = pt && pt.g ? pt.ra / pt.g : null;
          const prevWoba = pt ? C.wobaFromLine(pt.bat) : null;
          const sp = C.starterRating(pitchers[spId] || emptyPit(), prevPitchers && prevPitchers[spId], lg);
          return {
            off: { rpg: C.shrinkRate(t.g ? t.rs / t.g : null, t.g, prevRpg, lg.rpg),
                   woba: C.shrinkRate(C.wobaFromLine(t.bat), t.g, prevWoba, lg.woba) },
            def: { rapg: C.shrinkRate(t.g ? t.ra / t.g : null, t.g, prevRapg, lg.rpg) },
            sp
          };
        };
        const H = side(g.home, g.away, g.homeSp);
        const A = side(g.away, g.home, g.awaySp);
        rows.push({
          season: year, date: g.date, id: g.id, home: g.home, away: g.away,
          homeRuns: g.homeRuns, awayRuns: g.awayRuns,
          homeWon: g.homeRuns > g.awayRuns ? 1 : 0, margin: g.homeRuns - g.awayRuns,
          lg, H, A,
          single_p: singleCore(teams, g.home, g.away, pitchers[g.homeSp], pitchers[g.awaySp])
        });
      }
      // apply the day's results
      for (const g of day) {
        const h = teams[g.home], a = teams[g.away];
        const hw = g.homeRuns > g.awayRuns;
        h.g++; a.g++; h.rs += g.homeRuns; h.ra += g.awayRuns; a.rs += g.awayRuns; a.ra += g.homeRuns;
        if (hw) { h.w++; h.hw++; a.al++; } else { a.w++; a.aw++; h.hl++; }
        h.last.push(hw ? 1 : 0); a.last.push(hw ? 0 : 1);
        if (h.last.length > 10) h.last.shift();
        if (a.last.length > 10) a.last.shift();
        addLine(h.bat, g.homeBat); addLine(a.bat, g.awayBat);
        for (const p of pit.get(g.id) || []) {
          if (!pitchers[p.pid]) pitchers[p.pid] = emptyPit();
          addLine(pitchers[p.pid], p);
        }
      }
    }
    prevTeams = teams; prevPitchers = pitchers;
    prevLeague = leagueOf(teams, pitchers, defaultLeague);
    console.error(`${year}: ${games.length} games, league ${JSON.stringify(Object.fromEntries(Object.entries(prevLeague).map(([k, v]) => [k, +v.toFixed(3)])))}`);
  }
  return rows;
}

// ---------- Elo replay ----------

function eloReplay(rows, params, upToSeason) {
  let ratings = {};
  let season = null;
  const out = new Map();
  let i = 0;
  while (i < rows.length && rows[i].season <= upToSeason) {
    const date = rows[i].date;
    if (rows[i].season !== season) { if (season !== null) ratings = C.eloNewSeason(ratings); season = rows[i].season; }
    const day = [];
    while (i < rows.length && rows[i].date === date) day.push(rows[i++]);
    const reads = day.map(r => C.eloPregame(params, ratings[r.home] ?? C.ELO_MEAN, ratings[r.away] ?? C.ELO_MEAN, r.H.sp, r.A.sp, r.lg));
    day.forEach((r, j) => out.set(r.id + r.date, reads[j]));
    day.forEach((r, j) => C.eloUpdate(params, ratings, r.home, r.away, reads[j].p, r.homeRuns, r.awayRuns));
  }
  return { reads: out, ratings };
}

const isTrain = (r, S) => r.season < S && !(r.season === 2019 && r.date < "20190501");

function ols1(xs, ys) {
  const n = xs.length; const mx = xs.reduce((a, b) => a + b, 0) / n; const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  const b = sxy / sxx; return [my - b * mx, b];
}

function fitElo(rows, S) {
  const train = rows.filter(r => isTrain(r, S));
  let best = null;
  for (const k of [2, 3, 4, 5, 6, 8]) for (const hfa of [0, 10, 20, 30]) for (const c_sp of [0, 10, 20, 30, 40, 55]) {
    const params = { k, hfa, c_sp, m0: 0, m1: 0 };
    const { reads } = eloReplay(rows, params, S - 1);
    let ll = 0;
    for (const r of train) { const p = C.clamp(reads.get(r.id + r.date).p, 1e-6, 1 - 1e-6); ll -= r.homeWon ? Math.log(p) : Math.log(1 - p); }
    ll /= train.length;
    if (!best || ll < best.ll) best = { ll, params };
  }
  const { reads } = eloReplay(rows, best.params, S - 1);
  const [m0, m1] = ols1(train.map(r => reads.get(r.id + r.date).diff / 100), train.map(r => r.margin));
  return { ...best.params, m0, m1, train_log_loss: best.ll };
}

function runRowsFor(r) {
  return [
    { x: C.runFeatures(r.H.off, r.A.def, r.A.sp, true, r.lg), y: r.homeRuns, offset: Math.log(r.lg.rpg) },
    { x: C.runFeatures(r.A.off, r.H.def, r.H.sp, false, r.lg), y: r.awayRuns, offset: Math.log(r.lg.rpg) }
  ];
}

function fitRun(rows, S) {
  const train = rows.filter(r => isTrain(r, S)).flatMap(runRowsFor);
  const beta = C.fitPoissonRidge(train, 2);
  const nb_r = C.fitNbDispersion(train.map(t => ({ y: t.y, mu: Math.exp(t.offset + t.x.reduce((s, v, i) => s + v * beta[i], 0)) })));
  return { beta, nb_r };
}

function fitSingle(rows, S) {
  const train = rows.filter(r => isTrain(r, S));
  const [s0, s1] = ols1(train.map(r => C.logit(C.clamp(r.single_p, 0.02, 0.98))), train.map(r => r.margin));
  return { s0, s1 };
}

// ---------- main ----------

function main() {
  const rows = buildRows();
  const results = [];
  const fitted = {};
  for (const S of EVAL) {
    const elo = fitElo(rows, S);
    const run = fitRun(rows, S);
    const single = fitSingle(rows, S);
    fitted[S] = { elo, run: { beta: run.beta.map(b => +b.toFixed(4)), nb_r: +run.nb_r.toFixed(3) }, single };
    const { reads } = eloReplay(rows, elo, S);
    for (const r of rows.filter(x => x.season === S)) {
      const s = { p: r.single_p, margin: C.singleMargin(single, r.single_p) };
      const a = reads.get(r.id + r.date);
      const b = C.runPregame(run, r.H, r.A, r.lg);
      const e = C.ensemble([s, a, b]);
      results.push({ season: S, date: r.date, homeWon: r.homeWon, margin: r.margin, single: s, elo: a, run: b, ens: e,
        avg2: C.ensemble([a, b]) });
    }
    console.error(`fitted for ${S}: elo k=${elo.k} hfa=${elo.hfa} c_sp=${elo.c_sp} m1=${elo.m1.toFixed(3)}; run r=${run.nb_r.toFixed(2)} beta=${run.beta.map(b => b.toFixed(3)).join(",")}`);
  }

  const table = {};
  const keys = { single: "Leo (single, core reproduction)", elo: "Elo model", run: "Efficiency model", ens: "Ensemble (average of the three)", avg2: "Elo + Efficiency only (diagnostic)" };
  const slices = [...EVAL, "pooled", "pooled_jul_on", "pooled_apr_may"];
  for (const S of slices) {
    const rs = S === "pooled" ? results
      : S === "pooled_jul_on" ? results.filter(r => r.date.slice(4) >= "0701")
      : S === "pooled_apr_may" ? results.filter(r => r.date.slice(4) < "0601")
      : results.filter(r => r.season === S);
    table[S] = {};
    for (const k of Object.keys(keys)) table[S][k] = C.scoreRows(rs, k);
  }
  // Coin-flip baselines for scale.
  const pooledHome = results.reduce((s, r) => s + r.homeWon, 0) / results.length;

  // Final parameters for the 2027 live read: fitted on every season 2019-2025.
  const eloFinal = fitElo(rows, 2026);
  const runFinal = fitRun(rows, 2026);
  const singleFinal = fitSingle(rows, 2026);
  const { ratings } = eloReplay(rows, eloFinal, 2025);
  const params = {
    built: new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }),
    fitted_on: "MLB regular seasons 2019-2025 (Retrosheet game logs and event files)",
    note: "Used by scripts/lib/mlb-ensemble-live.js for the 2027 pre-game read. Elo ratings are end of 2025; the 2026 season must be replayed into them before Opening Day 2027 (scripts/build-mlb-ensemble-seed.js).",
    elo: { k: eloFinal.k, hfa: eloFinal.hfa, c_sp: eloFinal.c_sp, m0: +eloFinal.m0.toFixed(4), m1: +eloFinal.m1.toFixed(4) },
    run: { beta: runFinal.beta.map(b => +b.toFixed(5)), features: C.RUN_FEATURE_NAMES, nb_r: +runFinal.nb_r.toFixed(4) },
    single_margin: { s0: +singleFinal.s0.toFixed(4), s1: +singleFinal.s1.toFixed(4) },
    constants: { preseason_regress: C.PRESEASON_REGRESS, sp_prior_weight: C.SP_PRIOR_WEIGHT, sp_regress_ip: C.SP_REGRESS_IP,
      team_shrink_games: C.TEAM_SHRINK_GAMES, prior_to_league: C.PRIOR_TO_LEAGUE },
    elo_end_2025_retrosheet_codes: Object.fromEntries(Object.entries(ratings).sort().map(([t, r]) => [t, +r.toFixed(1)]))
  };

  const out = {
    built: params.built,
    seasons: EVAL,
    games: results.length,
    pooled_home_win_rate: +pooledHome.toFixed(4),
    method: {
      walk_forward: "Every fitted number for season S is fitted on seasons before S (2019 from May 1 onward, 2020, and every evaluated season before S). Within a season each day is read before any of that day's results update the state.",
      market_inputs: "none",
      single: "Core reproduction of the live 2026 moneyline model: team strength blend (Pythagorean 1.83 on season-to-date runs, 25% last-10 form, half the shrunk and capped home venue edge), times exp(0.15 x clamped pitcher_score gap) using scorePitcher() on the starter's season-to-date ERA, WHIP, K and BB, then calibration toward 0.5 at K = 0.50. Not reproduced: the bullpen fatigue/efficiency adjustment (no free pitch-level bullpen history), the probable-pitcher feed (actual starters are used), bullpen-game exclusion, and statsapi's own same-day stat timing. Margin for the single is its win chance mapped to runs by a line fitted on earlier seasons.",
      elo: "Team Elo (K, home edge and starter weight picked by log loss on earlier seasons; margin-scaled updates; one third preseason regression) plus a starter rating: regressed runs per 9 from FIP and ERA, this season plus half of last season, 60 league-average innings pulled in.",
      efficiency_model: "Poisson ridge regression for each side's runs on shrunk runs per game, shrunk wOBA-style rate, opponent runs allowed per game, opposing starter regressed FIP and ERA, and home field, with league scoring as offset. Win chance from negative binomial runs (dispersion fitted on earlier seasons).",
      ensemble: "Simple average of the three win chances and of the three run margins."
    },
    labels: keys,
    table,
    fitted_by_season: fitted
  };
  const btDir = path.join(ROOT, "data", "backtests");
  fs.mkdirSync(btDir, { recursive: true });
  fs.writeFileSync(path.join(btDir, "mlb-ensemble-2021-2025.json"), JSON.stringify(out, null, 2) + "\n");
  fs.writeFileSync(path.join(ROOT, "data", "mlb-ensemble-params.json"), JSON.stringify(params, null, 2) + "\n");

  const pct = v => (v * 100).toFixed(1) + "%";
  console.log("season  model                              n     winner  margin_miss  brier   log_loss");
  for (const S of slices) for (const k of Object.keys(keys)) {
    const t = table[S][k];
    console.log(`${String(S).padEnd(7)} ${keys[k].padEnd(34)} ${String(t.n).padEnd(5)} ${pct(t.winner_pct).padEnd(7)} ${t.margin_miss.toFixed(3).padEnd(12)} ${t.brier.toFixed(4)}  ${t.log_loss.toFixed(4)}`);
  }
}

main();
