#!/usr/bin/env node
/**
 * Train and walk-forward backtest Leo NBA's Points-First Four-Factors Scoring
 * Model (leo-nba-points-v2, scripts/lib/nba-points.js).
 *
 *   node scripts/train-nba-points.js            backtest only
 *   node scripts/train-nba-points.js --write    writes data/nba/points-model.json
 *                                               and data/nba/backtest-points.json
 *
 * Zero sportsbook inputs anywhere. Walk-forward: each test season uses weights
 * trained strictly on earlier seasons (2024..<test), and every game sees only
 * games with date < game.date. Market totals/spreads are strictly for grading.
 */
const fs = require("fs");
const path = require("path");
const P = require("./lib/nba-points");
const M = require("./lib/nba-model");

const SEASONS = [2023, 2024, 2025, 2026, 2027];
const TRAIN_FROM = 2024;
const OUT = path.join(__dirname, "..", "data", "nba");
const avg = a => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);

function marketLines(season) {
  const f = path.join(OUT, `lines-${season}.jsonl`), out = {};
  if (!fs.existsSync(f)) return out;
  for (const l of fs.readFileSync(f, "utf8").split("\n").filter(Boolean)) {
    const j = JSON.parse(l), L = (j.lines || []).find(x => x.provider === "DraftKings") || (j.lines || [])[0];
    if (L) out[String(j.game_id)] = { ou: L.ou != null ? +L.ou : null, spread: L.spread != null ? +L.spread : null };
  }
  return out;
}

const toSideRows = (rows) => {
  const out = [];
  for (const r of rows) {
    out.push({
      isHome: 1, ortg: r.h_ortg_act, off_rtg: r.h_off_rtg, def_rtg: r.a_def_rtg,
      efg_m: r.h_efg_m, tov_m: r.h_tov_m, orb_m: r.h_orb_m, ftr_m: r.h_ftr_m,
      lost_off: r.h_lost_off, opp_lost_def: r.a_lost_def, lost_v3: r.h_lost_v3, opp_lost_v3: r.a_lost_v3,
      act_off: r.h_act_off, opp_act_def: r.a_act_def, act_v3: r.h_act_v3, opp_act_v3: r.a_act_v3,
      b2b: r.h_b2b, hb2b: r.h_hb2b, load4d: r.h_load4d, tz: r.h_tz, blowW: r.h_blowW,
      opp_b2b: r.a_b2b_def, opp_tz: r.a_tz_def
    });
    out.push({
      isHome: 0, ortg: r.a_ortg_act, off_rtg: r.a_off_rtg, def_rtg: r.h_def_rtg,
      efg_m: r.a_efg_m, tov_m: r.a_tov_m, orb_m: r.a_orb_m, ftr_m: r.a_ftr_m,
      lost_off: r.a_lost_off, opp_lost_def: r.h_lost_def, lost_v3: r.a_lost_v3, opp_lost_v3: r.h_lost_v3,
      act_off: r.a_act_off, opp_act_def: r.h_act_def, act_v3: r.a_act_v3, opp_act_v3: r.h_act_v3,
      b2b: r.a_b2b, hb2b: r.a_hb2b, load4d: r.a_load4d, tz: r.a_tz, blowW: r.a_blowW,
      opp_b2b: r.h_b2b_def, opp_tz: r.h_tz_def
    });
  }
  return out;
};

(async () => {
  const LIVE = Math.max(...SEASONS);
  const rows = [];
  let lastODP = {}, livePriors = {}, lastLg3 = null, lastValues = null, lastBpm = null, lastProf = null, livePriorProf = {};

  for (const s of SEASONS) {
    const { games, players, lg3 } = await M.loadSeason(s, { maxAgeHours: 24 * 30, priorLg3: lastLg3 });
    const richPlayers = await P.loadRichPlayers(s, { maxAgeHours: 24 * 30 });
    const teams = [...new Set(games.flatMap(g => [g.home, g.away]))].sort();
    const priorODP = {
      off: Object.fromEntries(teams.map(t => [t, +(0.6 * ((lastODP.off || {})[t] || 0)).toFixed(3)])),
      def: Object.fromEntries(teams.map(t => [t, +(0.6 * ((lastODP.def || {})[t] || 0)).toFixed(3)])),
      pace: Object.fromEntries(teams.map(t => [t, +(0.6 * ((lastODP.pace || {})[t] || 0)).toFixed(3)]))
    };
    if (s === LIVE) {
      livePriors = priorODP;
      livePriorProf = {};
      if (lastProf) {
        for (const [id, pr] of Object.entries(lastProf)) {
          livePriorProf[id] = {
            offPm: +pr.offPm.toFixed(4), defPm: +pr.defPm.toFixed(4),
            offVal: +pr.offVal.toFixed(2), defVal: +pr.defVal.toFixed(2)
          };
        }
      }
    }
    const L = marketLines(s);
    const playedIn = new Map();
    for (const p of players) if (p.played) {
      const k = p.game_id + "|" + p.team;
      if (!playedIn.has(k)) playedIn.set(k, new Set());
      playedIn.get(k).add(p.id);
    }
    const top5Map = M.top5MinutesByGameTeam(players);
    const injOffMap = new Map(), injDefMap = new Map();

    for (const d of [...new Set(games.map(g => g.date))]) {
      const prev = games.filter(g => g.date < d);
      const odp = P.fitOffDefPace(prev, teams, priorODP, { luck3W: 0.55, capPts: 20, injOffMap, injDefMap });
      const regs = M.regulars(players, d, lastValues);
      const impacts = M.playerImpacts(players, d, lastBpm);
      const profByTeam = P.buildPlayerProfiles(richPlayers, d, lastProf);
      const ctxCache = {}, ffCache = {};
      const ctxOf = tm => ctxCache[tm] || (ctxCache[tm] = M.teamContext(prev, top5Map, tm, d));
      const ffOf = tm => ffCache[tm] || (ffCache[tm] = P.teamFourFactors(prev, tm, 15, 12));

      for (const g of games.filter(x => x.date === d)) {
        const ch = ctxOf(g.home), ca = ctxOf(g.away);
        const fh = ffOf(g.home), fa = ffOf(g.away);
        const satH = playedIn.get(g.game_id + "|" + g.home) || new Set();
        const satA = playedIn.get(g.game_id + "|" + g.away) || new Set();
        const mh = p => satH.has(p.id) ? 0 : 1, ma = p => satA.has(p.id) ? 0 : 1;
        const hLostV3 = M.lostValue(regs, g.home, mh).lost, aLostV3 = M.lostValue(regs, g.away, ma).lost;
        const hActV3 = M.activeLineupImpact(impacts, g.home, mh), aActV3 = M.activeLineupImpact(impacts, g.away, ma);
        const hSum = P.summarizeLineup(profByTeam[g.home], mh), aSum = P.summarizeLineup(profByTeam[g.away], ma);
        injOffMap.set(g.game_id + "|home", 0.20 * hSum.lostOff);
        injOffMap.set(g.game_id + "|away", 0.20 * aSum.lostOff);
        injDefMap.set(g.game_id + "|home", 0.25 * hSum.lostDef);
        injDefMap.set(g.game_id + "|away", 0.25 * aSum.lostDef);

        const tzH = Math.abs((M.ARENA_TZ[g.home] || 0) - (M.ARENA_TZ[ch.prevLoc] || 0));
        const tzA = Math.abs((M.ARENA_TZ[g.home] || 0) - (M.ARENA_TZ[ca.prevLoc] || 0));
        const phAct = P.gamePoss(g.h), paAct = P.gamePoss(g.a), paceAct = (phAct + paAct) / 2;
        const mk = L[String(g.game_id)] || {};
        rows.push({
          season: s, date: d, game_id: g.game_id, home: g.home, away: g.away,
          hs: g.hs, as: g.as, margin: g.margin, total: g.hs + g.as,
          pace_act: paceAct, h_ortg_act: 100 * g.hs / phAct, a_ortg_act: 100 * g.as / paAct,
          ou: mk.ou ?? null, mkt_margin: mk.spread != null ? -mk.spread : null,
          pace_base_c: (odp.lg_pace + (odp.pace[g.home] || 0) + (odp.pace[g.away] || 0)) - P.LG_PACE,
          pace_recent_c: ((fh.recentPace + fa.recentPace) / 2) - P.LG_PACE,
          pace_b2b: ch.b2b + ca.b2b, pace_load4d: ch.load4d + ca.load4d,
          pace_tov: ((fh.off.tov + fa.off.tov) / 2) - 13.2,
          pace_orb: ((fh.off.orb + fa.off.orb) / 2) - 24.5,
          h_off_rtg: odp.off[g.home] || 0, a_def_rtg: odp.def[g.away] || 0,
          h_efg_m: (fh.off.efg - 54.5) + (fa.def.efg - 54.5),
          h_tov_m: (fh.off.tov - 13.2) + (fa.def.tov - 13.2),
          h_orb_m: (fh.off.orb - 24.5) - (fa.def.drb - 75.5),
          h_ftr_m: (fh.off.ftr - 25.0) + (fa.def.ftr - 25.0),
          h_lost_off: hSum.lostOff, a_lost_def: aSum.lostDef, h_lost_v3: hLostV3, a_lost_v3: aLostV3,
          h_act_off: hSum.activeOffBpm, a_act_def: aSum.activeDefBpm, h_act_v3: hActV3, a_act_v3: aActV3,
          h_b2b: ch.b2b, h_hb2b: ch.heavyB2b, h_load4d: ch.load4d, h_tz: tzH, h_blowW: ch.blowW,
          a_b2b_def: ca.b2b, a_tz_def: tzA,
          a_off_rtg: odp.off[g.away] || 0, h_def_rtg: odp.def[g.home] || 0,
          a_efg_m: (fa.off.efg - 54.5) + (fh.def.efg - 54.5),
          a_tov_m: (fa.off.tov - 13.2) + (fh.def.tov - 13.2),
          a_orb_m: (fa.off.orb - 24.5) - (fh.def.drb - 75.5),
          a_ftr_m: (fa.off.ftr - 25.0) + (fh.def.ftr - 25.0),
          a_lost_off: aSum.lostOff, h_lost_def: hSum.lostDef,
          a_act_off: aSum.activeOffBpm, h_act_def: hSum.activeDefBpm,
          a_b2b: ca.b2b, a_hb2b: ca.heavyB2b, a_load4d: ca.load4d, a_tz: tzA, a_blowW: ca.blowW,
          h_b2b_def: ch.b2b, h_tz_def: tzH
        });
      }
    }
    lastODP = P.fitOffDefPace(games, teams, priorODP, { luck3W: 0.55, capPts: 20, injOffMap, injDefMap });
    lastLg3 = lg3; lastValues = M.seasonEndValues(players); lastBpm = M.seasonEndBpm(players);
    const endP = P.buildPlayerProfiles(richPlayers, "9999-12-31", lastProf);
    lastProf = {}; for (const list of Object.values(endP)) for (const p of list) lastProf[p.id] = p;
    console.log(`  ${s}: ${games.length} games`);
  }

  // Walk-forward OOS evaluation on 2026 & 2027
  const tested = [];
  let liveFitPace = null, liveFitOff = null, liveSdMargin = 13.8, liveSdTotal = 18.8;
  for (const testSeason of [2026, 2027]) {
    const train = rows.filter(r => r.season >= TRAIN_FROM && r.season < testSeason);
    const fitPace = P.ridgeStdFit(train, P.PACE_FEATURES, "pace_act", 50);
    const fitOff = P.ridgeStdFit(toSideRows(train), P.OFF_FEATURES, "ortg", 120);
    const evalGame = r => {
      const pace = Math.max(85, Math.min(115, fitPace.pred(r)));
      const [hs, as] = toSideRows([r]);
      const hPts = (pace / 100) * fitOff.pred(hs), aPts = (pace / 100) * fitOff.pred(as);
      return { pace, hPts, aPts, total: hPts + aPts, margin: hPts - aPts };
    };
    if (testSeason === LIVE) {
      liveFitPace = fitPace; liveFitOff = fitOff;
      const trPreds = train.map(r => ({ r, p: evalGame(r) }));
      const mRes = trPreds.map(x => x.r.margin - x.p.margin), mMu = avg(mRes);
      const tRes = trPreds.map(x => x.r.total - x.p.total), tMu = avg(tRes);
      liveSdMargin = Math.sqrt(avg(mRes.map(e => (e - mMu) ** 2)));
      liveSdTotal = Math.sqrt(avg(tRes.map(e => (e - tMu) ** 2)));
    }
    for (const r of rows.filter(x => x.season === testSeason)) {
      const pr = evalGame(r);
      tested.push({ season: r.season, date: r.date, game_id: r.game_id, proj: pr.total, act: r.total, ou: r.ou, hPts: pr.hPts, aPts: pr.aPts, hs: r.hs, as: r.as, margin: pr.margin, actMargin: r.margin, mktMargin: r.mkt_margin });
    }
  }

  const T = tested.filter(r => r.ou != null);
  const res = T.map(r => r.act - r.proj), sd = Math.sqrt(avg(res.map(e => e * e)));
  const bt = {
    model: P.MODEL_VERSION,
    games: T.length,
    miss_leo: +avg(T.map(r => Math.abs(r.proj - r.act))).toFixed(2),
    miss_line: +avg(T.map(r => Math.abs(r.ou - r.act))).toFixed(2),
    team_pts_mae: +avg(T.flatMap(r => [Math.abs(r.hPts - r.hs), Math.abs(r.aPts - r.as)])).toFixed(2),
    spread_mae_shadow: +avg(T.filter(r => r.mktMargin != null).map(r => Math.abs(r.margin - r.actMargin))).toFixed(3),
    bias_leo: +avg(T.map(r => r.proj - r.act)).toFixed(2),
    resid_sd: +sd.toFixed(1),
    over_under: []
  };
  for (const t of [3, 6, 10]) {
    let w = 0, l = 0, p = 0;
    for (const r of T) { const d = r.proj - r.ou; if (Math.abs(d) < t || !d) continue; const x = Math.sign(d) * (r.act - r.ou); x > 0 ? w++ : x < 0 ? l++ : p++; }
    bt.over_under.push({ gap_pts: t, won: w, lost: l, push: p, pct: +(w / Math.max(1, w + l)).toFixed(3) });
  }
  console.log(`Points-First v2 Totals vs Market (${bt.games} OOS games): avg miss Leo ${bt.miss_leo}, market ${bt.miss_line}, team pts MAE ${bt.team_pts_mae}, shadow spread MAE ${bt.spread_mae_shadow}, bias ${bt.bias_leo}`);
  for (const b of bt.over_under) console.log(`  ${b.gap_pts}+ pts off the total: ${b.won}-${b.lost}-${b.push} (${(b.pct * 100).toFixed(1)}%)`);
  if (!process.argv.includes("--write")) return;

  fs.writeFileSync(path.join(OUT, "points-model.json"), JSON.stringify({
    model: P.MODEL_VERSION,
    season: LIVE,
    trained_on: "2024-2026 regular seasons",
    trained_at: new Date().toISOString().slice(0, 10),
    display_only: true,
    note: "Points-First Four-Factors Scoring Model (scripts/lib/nba-points.js): Expected Pace x Pts/100 from 3PT-luck-adjusted Off/Def ratings, Four Factors matchups (eFG/TOV/ORB-vs-DRB/FTR), role-split scorer/defender injuries, active lineup BPM, and B2B/travel fatigue. Totals are information-only; scoring margin is tracked as a shadow beside leo-nba-v3.",
    resid_sd: +liveSdTotal.toFixed(2),
    resid_sd_margin: +liveSdMargin.toFixed(2),
    pace_coef: liveFitPace.coef,
    off_coef: liveFitOff.coef,
    priors: livePriors,
    prior_profiles: livePriorProf
  }, null, 1) + "\n");
  fs.writeFileSync(path.join(OUT, "backtest-points.json"), JSON.stringify({
    generated: new Date().toISOString().slice(0, 10),
    note: "Walk-forward Points-First v2 projected totals vs market totals, 2025-26 and 2026-27 to date. Zero sportsbook inputs.",
    ...bt
  }, null, 1) + "\n");
  console.log("Wrote data/nba/points-model.json and data/nba/backtest-points.json");
})().catch(e => { console.error(e); process.exit(1); });
