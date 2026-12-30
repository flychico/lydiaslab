#!/usr/bin/env node
/**
 * Leo NBA standings, ratings and team stats for /nba/stats/.
 *
 *   node scripts/build-nba-team-stats.js      writes data/nba/team-stats.json
 *
 * From this season's team box scores (ESPN via the sportsdataverse release):
 * record, home and away, last 10, streak, points for and against, pace
 * (possessions per game) and points per 100 possessions on offence and
 * defence. The Leo rating is the same ridge rating the nightly card uses
 * (scripts/lib/nba-model.js ratings(), pulled toward last season), so the
 * stats page and the card never disagree. Display only.
 */
const fs = require("fs");
const path = require("path");
const M = require("./lib/nba-model");
const P = require("./lib/nba-points");

const DIR = path.join(__dirname, "..", "data", "nba");
// Conferences and divisions, ESPN abbreviations (2026-27).
const DIVS = {
  "East: Atlantic": ["BOS", "BKN", "NY", "PHI", "TOR"], "East: Central": ["CHI", "CLE", "DET", "IND", "MIL"],
  "East: Southeast": ["ATL", "CHA", "MIA", "ORL", "WSH"], "West: Northwest": ["DEN", "MIN", "OKC", "POR", "UTAH"],
  "West: Pacific": ["GS", "LAC", "LAL", "PHX", "SAC"], "West: Southwest": ["DAL", "HOU", "MEM", "NO", "SA"]
};
const DIV_OF = Object.fromEntries(Object.entries(DIVS).flatMap(([d, ts]) => ts.map(t => [t, d])));

function loadAtsByTeam() {
  const file = path.join(DIR, "results-ledger.csv");
  const out = {};
  if (!fs.existsSync(file)) return out;
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return out;
  const h = lines[0].split(",");
  const idx = k => h.indexOf(k);
  const iDate = idx("date"), iAway = idx("away"), iHome = idx("home"), iMargin = idx("margin"), iSp = idx("mkt_home_spread");
  if (iAway < 0 || iHome < 0 || iMargin < 0 || iSp < 0) return out;
  for (let i = 1; i < lines.length; i++) {
    const c = lines[i].split(",");
    const away = c[iAway], home = c[iHome];
    const margin = Number(c[iMargin]), sp = c[iSp] === "" ? NaN : Number(c[iSp]);
    if (!away || !home || !Number.isFinite(margin) || !Number.isFinite(sp)) continue;
    // Home covers when margin + mkt_home_spread > 0 (e.g. home -5.5 needs margin > 5.5)
    const hCover = margin + sp;
    const hRes = Math.abs(hCover) < 1e-6 ? "P" : hCover > 0 ? "W" : "L";
    const aRes = hRes === "P" ? "P" : hRes === "W" ? "L" : "W";
    if (!out[home]) out[home] = [];
    if (!out[away]) out[away] = [];
    out[home].push({ date: c[iDate] || "", home: true, res: hRes, cover: hCover });
    out[away].push({ date: c[iDate] || "", home: false, res: aRes, cover: -hCover });
  }
  const tally = arr => ({
    w: arr.filter(x => x.res === "W").length,
    l: arr.filter(x => x.res === "L").length,
    p: arr.filter(x => x.res === "P").length
  });
  const res = {};
  for (const [t, arr] of Object.entries(out)) {
    arr.sort((a, b) => a.date.localeCompare(b.date));
    const n = arr.length;
    res[t] = {
      ats: tally(arr),
      ats_l10: tally(arr.slice(-10)),
      home_ats: tally(arr.filter(x => x.home)),
      away_ats: tally(arr.filter(x => !x.home)),
      avg_cover_margin: n ? Math.round((arr.reduce((s, x) => s + x.cover, 0) / n) * 10) / 10 : null
    };
  }
  return res;
}

function loadDefenseAllowed() {
  const bdir = path.join(DIR, "boxscores");
  const acc = {};
  if (!fs.existsSync(bdir)) return acc;
  const files = fs.readdirSync(bdir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  const seen = new Set();
  for (const f of files) {
    let doc = null;
    try { doc = JSON.parse(fs.readFileSync(path.join(bdir, f), "utf8")); } catch (_) { continue; }
    for (const g of Object.values((doc && doc.games) || {})) {
      if (!g || !g.game_id || seen.has(g.game_id) || !Array.isArray(g.players) || !g.players.length) continue;
      seen.add(g.game_id);
      const totals = {};
      for (const p of g.players) {
        if (!p || p.dnp || !p.stats || !p.team) continue;
        const tm = p.team;
        if (!totals[tm]) totals[tm] = { pts: 0, reb: 0, ast: 0 };
        totals[tm].pts += Number(p.stats.points || 0);
        totals[tm].reb += Number(p.stats.rebounds || 0);
        totals[tm].ast += Number(p.stats.assists || 0);
      }
      const teams = Object.keys(totals);
      if (teams.length !== 2) continue;
      for (const [defTm, offTm] of [[teams[0], teams[1]], [teams[1], teams[0]]]) {
        if (!acc[defTm]) acc[defTm] = { n: 0, pts: 0, reb: 0, ast: 0 };
        acc[defTm].n++;
        acc[defTm].pts += totals[offTm].pts;
        acc[defTm].reb += totals[offTm].reb;
        acc[defTm].ast += totals[offTm].ast;
      }
    }
  }
  const r1 = v => Math.round(v * 10) / 10;
  const out = {};
  for (const [t, a] of Object.entries(acc)) {
    if (!a.n) continue;
    out[t] = { opp_pts_box: r1(a.pts / a.n), opp_reb_pg: r1(a.reb / a.n), opp_ast_pg: r1(a.ast / a.n), box_gp: a.n };
  }
  return out;
}

(async () => {
  const model = JSON.parse(fs.readFileSync(path.join(DIR, "model.json"), "utf8"));
  const season = model.season;
  const [games, seasonData] = await Promise.all([P.loadTeamGames(season), M.loadSeason(season)]);
  const teams = Object.keys(DIV_OF).sort();
  if (!games.length) { console.log("NBA team stats: no games yet; nothing written."); return; }
  const ratedGames = seasonData.games && seasonData.games.length ? seasonData.games
    : games.map(g => ({ game_id: g.game_id, date: g.date, home: g.home.team, away: g.away.team, margin: g.home.pts - g.away.pts }));
  const { r, hca } = M.ratings(ratedGames, [...new Set([...teams, ...ratedGames.flatMap(g => [g.home, g.away])])].sort(), model.prior_ratings);
  const atsBy = loadAtsByTeam();
  const defBy = loadDefenseAllowed();
  const out = teams.map(t => {
    const mine = games.filter(g => g.home.team === t || g.away.team === t).map(g => {
      const home = g.home.team === t, me = home ? g.home : g.away, op = home ? g.away : g.home;
      return { date: g.date, home, opp: op.team, pf: me.pts, pa: op.pts, won: me.pts > op.pts, poss: (me.poss + op.poss) / 2, myPoss: me.poss, opPoss: op.poss };
    });
    const rec = a => ({ w: a.filter(x => x.won).length, l: a.filter(x => !x.won).length });
    const sum = (a, k) => a.reduce((s, x) => s + x[k], 0);
    const n = mine.length;
    let streak = "";
    if (n) { const last = mine[n - 1].won; let k = 0; for (let i = n - 1; i >= 0 && mine[i].won === last; i--) k++; streak = (last ? "W" : "L") + k; }
    const r1 = v => Math.round(v * 10) / 10;
    const atsInfo = atsBy[t] || { ats: { w: 0, l: 0, p: 0 }, ats_l10: { w: 0, l: 0, p: 0 }, home_ats: { w: 0, l: 0, p: 0 }, away_ats: { w: 0, l: 0, p: 0 }, avg_cover_margin: null };
    const defInfo = defBy[t] || {};
    return {
      team: t, div: DIV_OF[t], gp: n, ...rec(mine),
      home: rec(mine.filter(x => x.home)), away: rec(mine.filter(x => !x.home)), last10: rec(mine.slice(-10)), streak,
      ppg: n ? r1(sum(mine, "pf") / n) : null, opp_ppg: n ? r1(sum(mine, "pa") / n) : null, margin: n ? r1((sum(mine, "pf") - sum(mine, "pa")) / n) : null,
      pace: n ? r1(sum(mine, "poss") / n) : null,
      off_rtg: n ? r1(100 * sum(mine, "pf") / sum(mine, "myPoss")) : null, def_rtg: n ? r1(100 * sum(mine, "pa") / sum(mine, "opPoss")) : null,
      leo_rating: r[t] == null ? null : r1(r[t]),
      ats: atsInfo.ats, ats_l10: atsInfo.ats_l10, home_ats: atsInfo.home_ats, away_ats: atsInfo.away_ats, avg_cover_margin: atsInfo.avg_cover_margin,
      opp_reb_pg: defInfo.opp_reb_pg ?? null, opp_ast_pg: defInfo.opp_ast_pg ?? null
    };
  });
  const rankBy = (key, outKey, desc = true) => {
    out.slice().sort((a, b) => desc ? ((b[key] ?? -999) - (a[key] ?? -999)) : ((a[key] ?? 999) - (b[key] ?? 999)))
      .forEach((x, i) => { x[outKey] = i + 1; });
  };
  rankBy("leo_rating", "leo_rank", true);
  rankBy("off_rtg", "off_rk", true);
  rankBy("def_rtg", "def_rk", false);         // 1 = best defense (fewest pts/100)
  rankBy("pace", "pace_rk", true);            // 1 = fastest pace
  rankBy("opp_ppg", "opp_pts_rk", true);      // 1 = most pts allowed (softest for Overs)
  rankBy("opp_reb_pg", "opp_reb_rk", true);   // 1 = most reb allowed (softest for REB Overs)
  rankBy("opp_ast_pg", "opp_ast_rk", true);   // 1 = most ast allowed (softest for AST Overs)
  const ranked = out.slice().sort((a, b) => a.leo_rank - b.leo_rank);
  const through = games[games.length - 1].date;
  fs.writeFileSync(path.join(DIR, "team-stats.json"), JSON.stringify({
    season, data_through: through, updated_at: new Date().toISOString(), games: games.length,
    home_court: Math.round(hca * 10) / 10, divisions: Object.keys(DIVS), teams: out
  }, null, 1) + "\n");
  console.log(`NBA team stats ${season}: ${games.length} games through ${through}. Top Leo rating ${ranked[0].team} ${ranked[0].leo_rating}.`);
})().catch(e => { console.error(e); process.exit(1); });
