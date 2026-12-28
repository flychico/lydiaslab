"use strict";
/**
 * Shared data engine for NBA matchup pages & /x-live/ focus-game section cards.
 * Computes strictly from Leo's own repo files (boxscores, referees, schedule,
 * picks, props, player-log). Zero invented stats, zero sportsbook names.
 */
const fs = require("fs");
const path = require("path");
const URLS = require("./nba-urls");

const ROOT = path.join(__dirname, "..", "..");
const DIR = path.join(ROOT, "data", "nba");

// Curated focus games per date that emit per-section /x-live/ cards.
const FOCUS_GAMES = {
  "2026-12-14": ["401910106", "401910108", "401910110", "401910113", "401910114"],
  "2026-12-16": ["401910120", "401910121", "401910123", "401910125", "401910128", "401910129"]
};

const normName = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "").replace(/[^a-z]/g, "");
const surnameOf = s => {
  const parts = String(s || "").trim().split(/\s+/).filter(Boolean);
  while (parts.length > 1 && /^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(parts[parts.length - 1])) parts.pop();
  return parts.length ? parts[parts.length - 1] : String(s || "").trim();
};
const r1 = x => x == null || !Number.isFinite(+x) ? null : Math.round(+x * 10) / 10;
const fairAm = p => {
  if (!(p > 0.01 && p < 0.99)) return null;
  const v = p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p;
  return Math.round(v);
};
const fmtAm = v => v == null || !Number.isFinite(+v) ? "N/A" : (+v > 0 ? `+${Math.round(+v)}` : `${Math.round(+v)}`);
const impliedFromAm = v => {
  if (v == null || !Number.isFinite(+v) || +v === 0) return null;
  const x = +v;
  return x < 0 ? (-x) / (-x + 100) : 100 / (x + 100);
};

// Cached loaders
let _refDoc;
function getRefDoc() {
  if (_refDoc !== undefined) return _refDoc;
  try { _refDoc = JSON.parse(fs.readFileSync(path.join(DIR, "referees.json"), "utf8")); }
  catch (e) { _refDoc = null; }
  return _refDoc;
}

let _schedGames;
function getSchedGames() {
  if (_schedGames !== undefined) return _schedGames;
  try {
    const d = JSON.parse(fs.readFileSync(path.join(DIR, "schedule.json"), "utf8"));
    _schedGames = Array.isArray(d.games) ? d.games : (Array.isArray(d) ? d : []);
  } catch (e) { _schedGames = []; }
  return _schedGames;
}

let _boxCache;
function getAllBoxscores() {
  if (_boxCache !== undefined) return _boxCache;
  _boxCache = [];
  const bsDir = path.join(DIR, "boxscores");
  if (!fs.existsSync(bsDir)) return _boxCache;
  const files = fs.readdirSync(bsDir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  for (const f of files) {
    try {
      const doc = JSON.parse(fs.readFileSync(path.join(bsDir, f), "utf8"));
      const date = doc.date || f.slice(0, 10);
      for (const gm of (doc.games || [])) {
        const byTeam = {};
        for (const p of (gm.players || [])) {
          if (!byTeam[p.team]) byTeam[p.team] = [];
          const fg = String(p.stats && p.stats["fieldGoalsMade-fieldGoalsAttempted"] || "0-0").split("-");
          const ft = String(p.stats && p.stats["freeThrowsMade-freeThrowsAttempted"] || "0-0").split("-");
          byTeam[p.team].push({
            id: String(p.id || ""),
            name: p.name,
            min: p.dnp ? 0 : (+p.minutes || 0),
            pts: +(p.stats && p.stats.points || 0),
            reb: +(p.stats && p.stats.rebounds || 0),
            ast: +(p.stats && p.stats.assists || 0),
            fga: +(fg[1] || 0),
            fta: +(ft[1] || 0)
          });
        }
        _boxCache.push({
          date,
          game_id: String(gm.game_id || ""),
          away: gm.away,
          home: gm.home,
          away_score: gm.away_score,
          home_score: gm.home_score,
          byTeam
        });
      }
    } catch (e) {}
  }
  return _boxCache;
}

const _picksSpreadCache = new Map();
function marketSpreadForGame(date, gameId) {
  if (!_picksSpreadCache.has(date)) {
    const mp = new Map();
    try {
      const f = path.join(DIR, `picks-${date}.json`);
      if (fs.existsSync(f)) {
        const doc = JSON.parse(fs.readFileSync(f, "utf8"));
        for (const g of (doc.games || [])) {
          if (g.market && g.market.home_spread != null) {
            mp.set(String(g.game_id), +g.market.home_spread);
          }
        }
      }
    } catch (e) {}
    _picksSpreadCache.set(date, mp);
  }
  return _picksSpreadCache.get(date).get(String(gameId)) ?? null;
}

const _propsDayCache = new Map();
function getPropsForDate(date) {
  if (_propsDayCache.has(date)) return _propsDayCache.get(date);
  let doc = null;
  for (const f of [path.join(DIR, `props-${date}.json`), path.join(DIR, "props-today.json")]) {
    try {
      if (!fs.existsSync(f)) continue;
      const d = JSON.parse(fs.readFileSync(f, "utf8"));
      if (d && d.date === date) { doc = d; break; }
    } catch (e) {}
  }
  _propsDayCache.set(date, doc);
  return doc;
}

let _plogCache;
function getPlayerLog() {
  if (_plogCache !== undefined) return _plogCache;
  try {
    const d = JSON.parse(fs.readFileSync(path.join(DIR, "player-log.json"), "utf8"));
    _plogCache = Array.isArray(d.players) ? d.players : [];
  } catch (e) { _plogCache = []; }
  return _plogCache;
}

// 1. Referees
function getRefereeCrew(g) {
  const doc = getRefDoc();
  const leagueAvg = (doc && doc.league_avg) || { avg_total_pts: 229, avg_fouls: 39.9, avg_fta: 46.5 };
  if (!doc) return { assigned: false, note: "Crew posts about 9am ET", leagueAvg, officials: [] };
  const rg = (doc.games && g.game_id && doc.games[String(g.game_id)])
    || (doc.today && Array.isArray(doc.today.games) && doc.today.games.find(x => x.date === g.date && x.away === g.away && x.home === g.home))
    || null;
  if (!rg || !Array.isArray(rg.crew) || !rg.crew.length) {
    return { assigned: false, note: "Crew posts about 9am ET", leagueAvg, officials: [] };
  }
  const officials = rg.crew.map(name => {
    const entry = doc.referees && doc.referees[name];
    const ov = entry && entry.overall ? entry.overall : null;
    const n = ov && ov.n != null ? ov.n : 0;
    return {
      name,
      isChief: name === rg.crew_chief,
      n,
      smallSample: n < 50,
      homeWinPct: ov && ov.home_ml_pct != null ? Math.round(ov.home_ml_pct * 1000) / 10 : null,
      homeMl: ov && ov.home_ml ? ov.home_ml : null,
      homeAtsPct: ov && ov.home_ats_pct != null ? Math.round(ov.home_ats_pct * 1000) / 10 : null,
      homeAts: ov && ov.home_ats ? ov.home_ats : null,
      overPct: ov && ov.over_pct != null ? Math.round(ov.over_pct * 1000) / 10 : null,
      overUnder: ov && ov.over_under ? ov.over_under : null,
      avgFouls: ov && ov.avg_fouls != null ? r1(ov.avg_fouls) : null,
      foulsDelta: ov && ov.fouls_delta != null ? r1(ov.fouls_delta) : null,
      avgFta: ov && ov.avg_fta != null ? r1(ov.avg_fta) : null,
      ftaDelta: ov && ov.fta_delta != null ? r1(ov.fta_delta) : null,
      avgTotalPts: ov && ov.avg_total_pts != null ? r1(ov.avg_total_pts) : null
    };
  });
  return {
    assigned: true,
    crewChief: rg.crew_chief || officials[0].name,
    source: rg.source || "official.nba.com",
    leagueAvg,
    officials
  };
}

// 2. Who is out and who steps up (strictly from 2026-27 box scores before g.date)
function getStepUps(g) {
  const boxes = getAllBoxscores().filter(b => b.date >= "2026-10-20" && b.date < g.date);
  const byTeamGames = {};
  for (const b of boxes) {
    for (const [tm, players] of Object.entries(b.byTeam)) {
      if (!byTeamGames[tm]) byTeamGames[tm] = [];
      byTeamGames[tm].push({ date: b.date, players });
    }
  }
  let todayInj = null;
  try { todayInj = JSON.parse(fs.readFileSync(path.join(DIR, "injuries-today.json"), "utf8")); } catch {}
  const todayInjDate = todayInj && todayInj.date ? String(todayInj.date) : (todayInj && todayInj.as_of ? String(todayInj.as_of).slice(0, 10) : "");
  const officialByTeam = new Map(); // team -> Map(normName -> row)
  if (todayInj && Array.isArray(todayInj.players) && (!todayInjDate || todayInjDate === g.date)) {
    for (const r of todayInj.players) {
      if (r.source !== "official_nba") continue;
      if (!officialByTeam.has(r.team)) officialByTeam.set(r.team, new Map());
      officialByTeam.get(r.team).set(normName(r.name), r);
    }
  }
  const effectiveStatus = (p, tm) => {
    const offTeam = officialByTeam.get(tm);
    if (offTeam) {
      const hit = offTeam.get(normName(p.name));
      if (!hit) return "available"; // Team submitted official NBA report and player is not injured / is available
      return String(hit.official_status || hit.status || "").toLowerCase();
    }
    return String(p.official_status || p.status || "").toLowerCase();
  };

  const result = { away: { team: g.away, nick: URLS.nick(g.away, g.away_name), outs: [], dtd: [] }, home: { team: g.home, nick: URLS.nick(g.home, g.home_name), outs: [], dtd: [] } };
  for (const side of ["away", "home"]) {
    const tm = g[side];
    const missList = ((g.latest && g.latest.missing) || (g.leo && g.leo.missing) || {})[side] || [];
    const annotated = missList.map(p => {
      const eff = effectiveStatus(p, tm);
      return { ...p, effective_status: eff };
    }).filter(p => p.effective_status && p.effective_status !== "available" && p.effective_status !== "probable");
    // Only official "out" marks a player OUT or enters Who Steps Up splits (Lynold, 2026-12-14)
    const outIds = new Set(annotated.filter(p => p.effective_status === "out").map(p => String(p.id)));
    const outNames = new Set(annotated.filter(p => p.effective_status === "out").map(p => normName(p.name)));
    const keyOuts = annotated.filter(p => p.effective_status === "out" && (+p.value || 0) >= 3);
    const keyDtd = annotated.filter(p => (p.effective_status === "questionable" || p.effective_status === "doubtful" || p.effective_status === "day-to-day") && (+p.value || 0) >= 3);
    result[side].dtd = keyDtd.map(p => ({ name: p.name, mpg: p.mpg, value: p.value, status: p.effective_status === "day-to-day" ? "questionable" : p.effective_status, detail: p.detail || "" }));
    const gms = byTeamGames[tm] || [];
    for (const mp of keyOuts) {
      const mpId = String(mp.id || "");
      const mpNorm = normName(mp.name);
      const playedIn = gm => gm.players.some(p => ((mpId && p.id === mpId) || normName(p.name) === mpNorm) && p.min > 0);
      const withG = gms.filter(playedIn);
      const withoutG = gms.filter(gm => !playedIn(gm));
      if (!withoutG.length) {
        result[side].outs.push({
          name: mp.name, mpg: mp.mpg, value: mp.value, detail: mp.detail || "",
          gamesWith: withG.length, gamesWithout: 0,
          stepUps: [],
          note: `First game missed this season (0 games without ${mp.name} in 2026-27 box scores).`
        });
        continue;
      }
      const stats = {};
      const acc = (list, k) => {
        for (const gm of list) {
          for (const p of gm.players) {
            if (p.min <= 0) continue;
            if ((p.id && outIds.has(p.id)) || outNames.has(normName(p.name))) continue;
            if ((mpId && p.id === mpId) || normName(p.name) === mpNorm) continue;
            if (!stats[p.name]) stats[p.name] = { w: { n: 0, m: 0, p: 0, f: 0, u: 0 }, wo: { n: 0, m: 0, p: 0, f: 0, u: 0 } };
            const s = stats[p.name][k];
            s.n++; s.m += p.min; s.p += p.pts; s.f += p.fga; s.u += (p.fga + 0.44 * p.fta);
          }
        }
      };
      acc(withG, "w");
      acc(withoutG, "wo");
      const needWith = withG.length >= 2;
      const cands = Object.entries(stats)
        .filter(([, s]) => s.wo.n >= Math.min(2, withoutG.length) && (!needWith || s.w.n >= 2))
        .map(([name, s]) => {
          const mW = s.w.n ? r1(s.w.m / s.w.n) : null;
          const mWo = r1(s.wo.m / s.wo.n);
          const pW = s.w.n ? r1(s.w.p / s.w.n) : null;
          const pWo = r1(s.wo.p / s.wo.n);
          const fW = s.w.n ? r1(s.w.f / s.w.n) : null;
          const fWo = r1(s.wo.f / s.wo.n);
          const uW = s.w.n ? r1(s.w.u / s.w.n) : null;
          const uWo = r1(s.wo.u / s.wo.n);
          const lift = mW != null ? (pWo - pW) + 0.5 * (mWo - mW) + 0.7 * (fWo - fW) : pWo;
          return {
            name,
            gamesWith: s.w.n,
            gamesWithout: s.wo.n,
            minWith: mW, minWithout: mWo,
            ptsWith: pW, ptsWithout: pWo,
            fgaWith: fW, fgaWithout: fWo,
            usgWith: uW, usgWithout: uWo,
            lift
          };
        })
        .filter(x => x.minWithout >= 14 && (x.minWith == null ? x.minWithout >= 20 : (x.ptsWithout > x.ptsWith + 0.5 || x.minWithout > x.minWith + 1.5 || x.fgaWithout > x.fgaWith + 0.6)))
        .sort((a, b) => b.lift - a.lift)
        .slice(0, 3);
      result[side].outs.push({
        name: mp.name, mpg: mp.mpg, value: mp.value, detail: mp.detail || "",
        gamesWith: withG.length, gamesWithout: withoutG.length,
        stepUps: cands,
        note: cands.length ? "" : `No active teammate logged a clear minutes or scoring increase across ${withoutG.length} games without ${mp.name}.`
      });
    }
    // When 2+ key starters are OUT together, compute ONE unified, deduplicated step-up table
    // so teammates never appear twice with conflicting minutes across separate single-player tables.
    if (keyOuts.length >= 2) {
      const outChecks = keyOuts.map(mp => {
        const id = String(mp.id || ""), nm = normName(mp.name);
        return gm => gm.players.some(p => ((id && p.id === id) || normName(p.name) === nm) && p.min > 0);
      });
      const withAll = gms.filter(gm => outChecks.every(fn => fn(gm)));
      const withoutAll = gms.filter(gm => outChecks.every(fn => !fn(gm)));
      const withoutAny = gms.filter(gm => outChecks.some(fn => !fn(gm)));
      const useAll = withoutAll.length >= 2;
      const woList = useAll ? withoutAll : withoutAny;
      if (woList.length) {
        const cStats = {};
        const accC = (list, k) => {
          for (const gm of list) {
            for (const p of gm.players) {
              if (p.min <= 0) continue;
              if ((p.id && outIds.has(p.id)) || outNames.has(normName(p.name))) continue;
              if (!cStats[p.name]) cStats[p.name] = { w: { n: 0, m: 0, p: 0, f: 0, u: 0 }, wo: { n: 0, m: 0, p: 0, f: 0, u: 0 } };
              const s = cStats[p.name][k];
              s.n++; s.m += p.min; s.p += p.pts; s.f += p.fga; s.u += (p.fga + 0.44 * p.fta);
            }
          }
        };
        accC(withAll, "w");
        accC(woList, "wo");
        const needW = withAll.length >= 2;
        const cRows = Object.entries(cStats)
          .filter(([, s]) => s.wo.n >= Math.min(2, woList.length) && (!needW || s.w.n >= 2))
          .map(([name, s]) => {
            const mW = s.w.n ? r1(s.w.m / s.w.n) : null;
            const mWo = r1(s.wo.m / s.wo.n);
            const pW = s.w.n ? r1(s.w.p / s.w.n) : null;
            const pWo = r1(s.wo.p / s.wo.n);
            const fW = s.w.n ? r1(s.w.f / s.w.n) : null;
            const fWo = r1(s.wo.f / s.wo.n);
            const uW = s.w.n ? r1(s.w.u / s.w.n) : null;
            const uWo = r1(s.wo.u / s.wo.n);
            const lift = mW != null ? (pWo - pW) + 0.5 * (mWo - mW) + 0.7 * (fWo - fW) : pWo;
            return { name, gamesWith: s.w.n, gamesWithout: s.wo.n, minWith: mW, minWithout: mWo, ptsWith: pW, ptsWithout: pWo, fgaWith: fW, fgaWithout: fWo, usgWith: uW, usgWithout: uWo, lift };
          })
          .filter(x => x.minWithout >= 14 && (x.minWith == null ? x.minWithout >= 20 : (x.ptsWithout > x.ptsWith + 0.5 || x.minWithout > x.minWith + 1.5 || x.fgaWithout > x.fgaWith + 0.6)))
          .sort((a, b) => b.lift - a.lift)
          .slice(0, 4);
        result[side].combinedStepUps = {
          basis: useAll ? `${woList.length}g without all ${keyOuts.length} · ${withAll.length}g with all` : `${woList.length}g without at least one · ${withAll.length}g with all`,
          rows: cRows
        };
      }
    }
  }
  return result;
}

// 3. Moneyline vs Spread
function getMlVsSpread(g) {
  const L = g.leo || {};
  const mk = g.market || null;
  const NA = URLS.nick(g.away, g.away_name);
  const NH = URLS.nick(g.home, g.home_name);
  const pHome = L.p_home != null ? +L.p_home : 0.5;
  const pAway = 1 - pHome;
  const favHome = pHome >= 0.5;
  const favNick = favHome ? NH : NA;
  const dogNick = favHome ? NA : NH;
  const favP = favHome ? pHome : pAway;
  const leoFairFav = fairAm(favP);
  const leoFairDog = fairAm(1 - favP);
  const leoMarginHome = L.home_margin != null ? +L.home_margin : 0; // positive = home favored
  const leoMarginFav = Math.abs(leoMarginHome);
  const leoSpreadNick = leoMarginHome >= 0 ? NH : NA;
  const hasMarket = !!(mk && (mk.home_spread != null || mk.home_ml != null));
  let mktFavMl = null, mktDogMl = null, mktFavP = null, mlEdgePts = null;
  let mktSpreadHome = null, spreadGapPts = null, spreadLeanSide = null, spreadLeanLine = null;
  let plainSpreadLine = `Leo has the ${leoSpreadNick} by ${leoMarginFav.toFixed(1)}. Market line not posted yet.`;
  let favorsWhich = "Pending market line";
  let favorsDetail = "Once opening moneylines and spreads post, Leo compares both side by side here.";

  if (hasMarket) {
    mktFavMl = favHome ? mk.home_ml : mk.away_ml;
    mktDogMl = favHome ? mk.away_ml : mk.home_ml;
    if (mk.p_home != null) {
      mktFavP = favHome ? +mk.p_home : (1 - +mk.p_home);
    } else if (mk.home_ml != null && mk.away_ml != null) {
      const ih = impliedFromAm(mk.home_ml), ia = impliedFromAm(mk.away_ml);
      if (ih && ia) mktFavP = favHome ? ih / (ih + ia) : ia / (ih + ia);
    }
    if (mktFavP != null) mlEdgePts = r1((favP - mktFavP) * 100);
    if (mk.home_spread != null) {
      mktSpreadHome = +mk.home_spread; // e.g. +1.5 means home is +1.5 dog; -2.5 means home is -2.5 fav
      const mktHomeMargin = -mktSpreadHome; // positive = home favored by market
      const diffHome = leoMarginHome - mktHomeMargin;
      spreadGapPts = r1(Math.abs(diffHome));
      const leanHome = diffHome >= 0;
      spreadLeanSide = leanHome ? NH : NA;
      const sideLine = leanHome ? mktSpreadHome : -mktSpreadHome;
      spreadLeanLine = sideLine === 0 ? `${spreadLeanSide} Even` : `${spreadLeanSide} ${sideLine > 0 ? "+" : ""}${sideLine}`;
      const mktFavNick = mktSpreadHome < 0 ? NH : mktSpreadHome > 0 ? NA : "Even";
      const mktAbs = Math.abs(mktSpreadHome);
      plainSpreadLine = mktSpreadHome === 0
        ? `Leo has the ${leoSpreadNick} by ${leoMarginFav.toFixed(1)}; the line is even.`
        : `Leo has the ${leoSpreadNick} by ${leoMarginFav.toFixed(1)}; the line says ${mktFavNick} by ${mktAbs}.`;
    }
    if (mlEdgePts != null && spreadGapPts != null) {
      const spEqPct = r1(spreadGapPts * 3.1);
      const absMl = Math.abs(mlEdgePts);
      const mlSideNick = mlEdgePts >= 0 ? favNick : dogNick;
      const mlSidePrice = mlEdgePts >= 0 ? mktFavMl : mktDogMl;
      if (spEqPct > absMl + 1.0) {
        favorsWhich = `Spread (${spreadLeanLine})`;
        favorsDetail = `Leo's margin differs from the spread by ${spreadGapPts.toFixed(1)} points (about ${spEqPct.toFixed(1)}% implied edge on ${spreadLeanLine}), larger than the ${absMl.toFixed(1)}% moneyline gap on ${mlSideNick} (${fmtAm(mlSidePrice)}).`;
      } else if (absMl > spEqPct + 1.0) {
        favorsWhich = `Moneyline (${mlSideNick} ${fmtAm(mlSidePrice)})`;
        favorsDetail = `Leo's win chance is ${absMl.toFixed(1)}% off the moneyline on ${mlSideNick} (${fmtAm(mlSidePrice)}), larger than the ${spreadGapPts.toFixed(1)} point spread gap (${spreadLeanLine}).`;
      } else {
        favorsWhich = "Both roughly equal";
        favorsDetail = `Moneyline gap (${absMl.toFixed(1)}% on ${mlSideNick}) and spread gap (${spreadGapPts.toFixed(1)} points on ${spreadLeanLine}) point in the same direction with similar size.`;
      }
    }
  }
  return {
    awayNick: NA, homeNick: NH, favNick, dogNick, favHome,
    favPct: Math.round(favP * 100),
    dogPct: 100 - Math.round(favP * 100),
    leoFairFav, leoFairDog,
    leoSpreadNick, leoMarginFav: r1(leoMarginFav),
    hasMarket, mktFavMl, mktDogMl,
    mktFavPct: mktFavP != null ? Math.round(mktFavP * 100) : null,
    mlEdgePts, mktSpreadHome, spreadGapPts, spreadLeanSide, spreadLeanLine,
    plainSpreadLine, favorsWhich, favorsDetail
  };
}

// 4. Head to Head (this season meetings + cover) & Team Profile (ORtg, DRtg, Pace, L10, Home/Road)
function getH2hProfile(g) {
  const NA = URLS.nick(g.away, g.away_name);
  const NH = URLS.nick(g.home, g.home_name);
  const seasonFinals = getAllBoxscores()
    .filter(x => x.date >= "2026-10-20" && x.date < g.date && x.home_score != null && x.away_score != null)
    .map(x => ({ date: x.date, game_id: x.game_id, away: x.away, home: x.home, as: +x.away_score, hs: +x.home_score }));

  // This season's meetings with ATS cover
  const meetings = seasonFinals
    .filter(x => (x.home === g.home && x.away === g.away) || (x.home === g.away && x.away === g.home))
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(x => {
      const homeWon = x.hs > x.as;
      const winNick = URLS.nick(homeWon ? x.home : x.away);
      const loseNick = URLS.nick(homeWon ? x.away : x.home);
      const sp = marketSpreadForGame(x.date, x.game_id);
      let coverTxt = "Line not archived";
      if (sp != null) {
        const homeAdj = (x.hs - x.as) + sp;
        if (homeAdj === 0) coverTxt = "Push";
        else {
          const covHome = homeAdj > 0;
          const covTeam = URLS.nick(covHome ? x.home : x.away);
          const covLine = covHome ? sp : -sp;
          coverTxt = `${covTeam} ${covLine > 0 ? "+" : ""}${covLine} covered`;
        }
      }
      return {
        date: x.date,
        away: x.away, home: x.home,
        awayNick: URLS.nick(x.away), homeNick: URLS.nick(x.home),
        as: x.as, hs: x.hs,
        score: `${URLS.nick(x.away)} ${x.as}, ${URLS.nick(x.home)} ${x.hs}`,
        winner: winNick, loser: loseNick,
        cover: coverTxt
      };
    });

  const teamRec = tm => {
    const gms = seasonFinals.filter(x => x.home === tm || x.away === tm).sort((a, b) => a.date.localeCompare(b.date));
    let w = 0, l = 0, hw = 0, hl = 0, rw = 0, rl = 0;
    for (const x of gms) {
      const isH = x.home === tm;
      const won = isH ? x.hs > x.as : x.as > x.hs;
      if (won) w++; else l++;
      if (isH) { if (won) hw++; else hl++; } else { if (won) rw++; else rl++; }
    }
    const l10 = gms.slice(-10);
    let l10w = 0, l10l = 0;
    for (const x of l10) {
      const won = x.home === tm ? x.hs > x.as : x.as > x.hs;
      if (won) l10w++; else l10l++;
    }
    return { record: `${w}-${l}`, last10: `${l10w}-${l10l}`, homeRec: `${hw}-${hl}`, roadRec: `${rw}-${rl}` };
  };

  const pr = g.leo && g.leo.projected;
  const ba = pr && pr.breakdown && pr.breakdown.away;
  const bh = pr && pr.breakdown && pr.breakdown.home;
  const awayRec = teamRec(g.away);
  const homeRec = teamRec(g.home);

  return {
    awayNick: NA, homeNick: NH,
    meetings,
    away: {
      team: g.away, nick: NA,
      ...awayRec,
      offRtg: ba && ba.off_rtg_raw != null ? r1(ba.off_rtg_raw) : null,
      defRtg: bh && bh.opp_def_raw != null ? r1(bh.opp_def_raw) : null,
      pace: pr && pr.pace != null ? r1(pr.pace) : null,
      leoRating: g.leo && g.leo.rating && g.leo.rating.away != null ? r1(g.leo.rating.away) : null
    },
    home: {
      team: g.home, nick: NH,
      ...homeRec,
      offRtg: bh && bh.off_rtg_raw != null ? r1(bh.off_rtg_raw) : null,
      defRtg: ba && ba.opp_def_raw != null ? r1(ba.opp_def_raw) : null,
      pace: pr && pr.pace != null ? r1(pr.pace) : null,
      leoRating: g.leo && g.leo.rating && g.leo.rating.home != null ? r1(g.leo.rating.home) : null
    }
  };
}

// 5. Player Props (3 to 5 leans, leading with step-up players, labeled "not graded")
function getPropLeans(g, stepUps, limit) {
  const stepUpSet = new Set();
  for (const side of ["away", "home"]) {
    for (const o of (stepUps[side] && stepUps[side].outs) || []) {
      for (const s of (o.stepUps || [])) stepUpSet.add(normName(s.name));
    }
  }
  const propDoc = getPropsForDate(g.date);
  const MK = {
    pts: { label: "PTS", sd: 6.2, minGap: 1.5 },
    reb: { label: "REB", sd: 2.4, minGap: 0.8 },
    ast: { label: "AST", sd: 2.2, minGap: 0.8 },
    pra: { label: "PRA", sd: 8.2, minGap: 2.0 }
  };
  const normCdf = z => {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989423 * Math.exp(-z * z / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return z >= 0 ? 1 - p : p;
  };
  const impliedProb = am => {
    const o = Number(am);
    if (!Number.isFinite(o) || o === 0) return null;
    return o < 0 ? (-o) / (-o + 100) : 100 / (o + 100);
  };
  if (propDoc && Array.isArray(propDoc.players)) {
    const isInjSt = s => /out|doubtful|questionable|day-to-day|dtd/i.test(String(s || ""));
    const gamePlayers = propDoc.players.filter(p => String(p.game_id) === String(g.game_id) && !isInjSt(p.official_status || p.status));
    const qualityV3 = !!(g.date && g.date >= "2026-12-24");
    const cands = [];
    const linedDisplay = [];
    const projOnlyDisplay = [];
    for (const p of gamePlayers) {
      const isStepUp = stepUpSet.has(normName(p.player));
      const mkts = p.markets || {};
      let best = null;
      let bestLined = null;
      let bestProjOnly = null;
      for (const [k, meta] of Object.entries(MK)) {
        const m = mkts[k];
        if (!m || m.proj == null) continue;
        const sd = m.sd && m.sd > 0 ? +m.sd : meta.sd;
        if (m.line == null) {
          if (k === "pts") {
            const sc = (+m.proj) + (isStepUp ? 12 : 0);
            if (!bestProjOnly || sc > bestProjOnly.score) {
              bestProjOnly = {
                player: p.player, team: p.team, teamNick: URLS.nick(p.team),
                market: k, marketLabel: meta.label, side: null,
                leo: r1(m.proj), line: null, gap: null, odds: null,
                isStepUp, score: sc,
                note: `Leo projects ${r1(m.proj)} ${meta.label} (${r1(p.minutes || 0)} min). Prop lines post on game day.`
              };
            }
          }
          continue;
        }
        const gap = r1(+m.proj - +m.line);
        const absGap = Math.abs(gap);
        const side = gap >= 0 ? "Over" : "Under";
        const odds = gap >= 0 ? m.over_odds : m.under_odds;
        const dispScore = (absGap / sd) + (isStepUp ? 0.10 : 0);
        if (!bestLined || dispScore > bestLined.score) {
          bestLined = {
            player: p.player, team: p.team, teamNick: URLS.nick(p.team),
            market: k, marketLabel: meta.label, side,
            leo: r1(m.proj), line: r1(m.line), gap,
            odds: odds != null ? fmtAm(odds) : null,
            isStepUp, score: dispScore,
            note: `Leo projects ${r1(m.proj)} ${meta.label} against a ${r1(m.line)} line (${m.l5_avg != null ? `last 5 avg ${r1(m.l5_avg)}` : `${p.games || 0} GP`}).`
          };
        }
        if (absGap < 0.1) continue;
        // Match official lean cap (Lynold, 2026-12-22): skip props priced worse than -150 from Dec 22 onward.
        if (g.date >= "2026-12-22" && odds != null && Number.isFinite(+odds) && +odds < -150) continue;
        // Step-Up Under Guard: on 2026-12-23 used blanket team_absent_min >= 45; from 2026-12-24 onward
        // (Lynold, 2026-12-23) use role-matched guards only (out_rebounder for REB, out_creator for AST,
        // out_scorer for PTS, plus player-specific isStepUp) so good REB Unders aren't wiped out when guards sit.
        if (g.date >= "2026-12-23" && side === "Under") {
          const teamAbsMin = Number(p.team_absent_min || 0);
          if (!qualityV3 && teamAbsMin >= 45) continue;
          if (isStepUp) continue;
          if (k === "ast" && p.out_creator && Number(m.season_avg || m.l10_avg || m.proj || 0) >= 2.5) continue;
          if (k === "pts" && p.out_scorer && Number(p.minutes || 0) >= 24) continue;
          if (k === "reb" && p.out_rebounder && Number(m.season_avg || m.l10_avg || m.proj || 0) >= 4.0) continue;
        }
        // Quality V3 (Lynold, 2026-12-23): all 8 lanes stay open (no lane bans); require real minimum gap floors
        // and >= +2% model probability edge over the posted price before recommending any lean.
        if (qualityV3) {
          if (absGap < meta.minGap) continue;
          const imp = impliedProb(odds);
          if (imp != null) {
            const z = (side === "Over" ? (+m.proj - +m.line) : (+m.line - +m.proj)) / sd;
            if (normCdf(z) - imp < 0.02) continue;
          }
        }
        const stepBonus = qualityV3 ? (isStepUp ? 0.15 : 0) : (isStepUp ? 0.55 : 0);
        const score = (absGap / sd) + stepBonus;
        // Monday rule change (Lynold, 2026-12-28): from 2026-12-28 keep moderate-gap leans (score < 0.45) and skip extreme-gap traps (score >= 0.45);
        // Dec 26-27 keep the prior score >= 0.45 rule so historical slates are untouched.
        if (g.date && g.date >= "2026-12-28") {
          if (score >= 0.45) continue;
        } else if (g.date && g.date >= "2026-12-26" && score < 0.45) {
          continue;
        }
        if (!best || score > best.score) {
          best = {
            player: p.player,
            team: p.team,
            teamNick: URLS.nick(p.team),
            market: k,
            marketLabel: meta.label,
            side,
            leo: r1(m.proj),
            line: r1(m.line),
            gap,
            odds: odds != null ? fmtAm(odds) : null,
            isStepUp,
            score,
            note: isStepUp && side === "Over"
              ? `A key teammate is out and Leo projects a bigger role: ${r1(m.proj)} against a ${r1(m.line)} line.`
              : isStepUp
              ? `A key teammate is out, but Leo still projects ${r1(m.proj)}, under the ${r1(m.line)} line.`
              : `Leo projects ${r1(m.proj)} ${meta.label} against a ${r1(m.line)} line (${m.l5_avg != null ? `last 5 avg ${r1(m.l5_avg)}` : `${p.games || 0} GP`}).`
          };
        }
      }
      if (best) cands.push(best);
      if (bestLined) linedDisplay.push(bestLined);
      if (bestProjOnly) projOnlyDisplay.push(bestProjOnly);
    }
    if (qualityV3) cands.sort((a, b) => (b.score - a.score) || (b.isStepUp - a.isStepUp));
    else cands.sort((a, b) => (b.isStepUp - a.isStepUp) || (b.score - a.score));
    const top = cands.slice(0, limit || 5); // limit: build-nba-prop-picks asks for every candidate to fill the best 5 official calls
    if (top.length) {
      return { hasLines: true, items: top };
    }
    // Never fall through to last-10 player-log averages ("Line not posted yet") when real lines or Leo projections exist.
    // Strict callers (build-nba-prop-picks passing limit) get empty items so no below-bar calls are created.
    if (linedDisplay.length) {
      if (limit) return { hasLines: true, items: [] };
      linedDisplay.sort((a, b) => (b.score - a.score) || (b.isStepUp - a.isStepUp));
      return { hasLines: true, items: linedDisplay.slice(0, 5) };
    }
    if (projOnlyDisplay.length) {
      if (limit) return { hasLines: false, items: [] };
      projOnlyDisplay.sort((a, b) => b.score - a.score);
      return { hasLines: false, items: projOnlyDisplay.slice(0, 5) };
    }
  }

  // Fallback before Monday morning prop lines post: show top step-up players & team scoring leaders from player-log
  const plog = getPlayerLog();
  const outSet = new Set();
  for (const side of ["away", "home"]) {
    for (const p of ((g.leo && g.leo.missing) || {})[side] || []) {
      if (p.status === "out") outSet.add(normName(p.name));
    }
  }
  const roster = plog.filter(p => (p.team === g.away || p.team === g.home) && !outSet.has(normName(p.name)));
  const early = [];
  for (const p of roster) {
    const recent = (p.log || []).filter(l => l[0] < g.date && l[2] > 0).slice(-10);
    if (recent.length < 3) continue;
    const avgPts = r1(recent.reduce((s, l) => s + (+l[3] || 0), 0) / recent.length);
    const avgMin = r1(recent.reduce((s, l) => s + (+l[2] || 0), 0) / recent.length);
    const isStepUp = stepUpSet.has(normName(p.name));
    early.push({
      player: p.name,
      team: p.team,
      teamNick: URLS.nick(p.team),
      market: "pts",
      marketLabel: "PTS",
      side: null,
      leo: avgPts,
      line: null,
      gap: null,
      odds: null,
      isStepUp,
      score: avgPts + (isStepUp ? 12 : 0),
      note: isStepUp
        ? `Step up candidate (${avgMin} min, ${avgPts} pts over last ${recent.length} games). Prop lines post on game day.`
        : `Recent ${recent.length} game pace: ${avgPts} pts in ${avgMin} min. Prop lines post on game day.`
    });
  }
  early.sort((a, b) => (b.isStepUp - a.isStepUp) || (b.score - a.score));
  return { hasLines: false, items: early.slice(0, 5) };
}

function getGameFocusBundle(g) {
  const refs = getRefereeCrew(g);
  const stepUps = getStepUps(g);
  const mlSpread = getMlVsSpread(g);
  const h2h = getH2hProfile(g);
  const props = getPropLeans(g, stepUps);
  return { refs, stepUps, mlSpread, h2h, props };
}

// Build per-section /x-live/ cards for focus games on a given date
function buildFocusFeedForDate(date, games) {
  const ids = FOCUS_GAMES[date];
  if (!ids || !ids.length) return null;
  const idSet = new Set(ids.map(String));
  const targetGames = (games || []).filter(g => idSet.has(String(g.game_id)));
  const cards = [];

  for (const g of targetGames) {
    const b = getGameFocusBundle(g);
    const NA = URLS.nick(g.away, g.away_name);
    const NH = URLS.nick(g.home, g.home_name);
    const matchupUrl = URLS.matchupUrl(g.away, g.home);
    const tipEt = g.tip_utc ? new Date(g.tip_utc).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : "";
    const tipMs = g.tip_utc ? Date.parse(g.tip_utc) : null;
    const footerRight = `Full breakdown: ndhorizon.com${matchupUrl}`;

    // Card 1: Referees (only when crew is assigned)
    if (b.refs.assigned && b.refs.officials.length) {
      const rows = b.refs.officials.map(o => ({
        tag: o.isChief ? "CHIEF" : "REF",
        title: `${o.name}${o.smallSample ? " (small sample)" : ""}`,
        metric: `${o.homeWinPct != null ? `Home win ${o.homeWinPct}%` : "Home win N/A"} · ${o.overPct != null ? `Over ${o.overPct}%` : "Over N/A"} (${o.n} games)`,
        sub: `${o.avgFouls != null ? `${o.avgFouls} fouls (${o.foulsDelta >= 0 ? "+" : ""}${o.foulsDelta} vs avg)` : ""} · ${o.avgFta != null ? `${o.avgFta} FTA (${o.ftaDelta >= 0 ? "+" : ""}${o.ftaDelta} vs avg)` : ""}`.replace(/^ · | · $/g, ""),
        badge: o.n < 50 ? "Small sample" : `${o.n} games`,
        tone: o.overPct != null && o.overPct >= 55 ? "good" : "navy",
        tweetLine: `${o.name}: Home win ${o.homeWinPct ?? "N/A"}%, Over ${o.overPct ?? "N/A"}%, ${o.avgFta ?? "N/A"} FTA (${o.n}g${o.smallSample ? ", small sample" : ""})`,
        shortTweetLine: `${o.name}: ${o.homeWinPct ?? "N/A"}% Home, ${o.overPct ?? "N/A"}% Over (${o.n}g)`
      }));
      cards.push({
        id: `nba-focus-${date}-${g.game_id}-refs`,
        dedupKey: `nba|${date}|focus|${g.game_id}|refs`,
        section: "refs",
        game_id: String(g.game_id),
        date,
        startMs: tipMs,
        matchup: `${NA} at ${NH}`,
        matchupUrl,
        badgeText: "NBA REFEREE CREW",
        title: `${NA} at ${NH}: Referee Crew`,
        meta: `${tipEt} · Crew chief ${b.refs.crewChief}`,
        filename: `leo-nba-focus-${g.game_id}-refs-${date}.png`,
        srcTag: `x-nba-frefs-${String(g.away).toLowerCase()}${String(g.home).toLowerCase()}`,
        payload: {
          eyebrow: `NBA FOCUS GAME · ${NA.toUpperCase()} AT ${NH.toUpperCase()} · ${tipEt.toUpperCase()}`,
          headline: `${NA} at ${NH}: Referee Crew Numbers`,
          subtitle: `League averages: ${b.refs.leagueAvg.avg_fouls} fouls and ${b.refs.leagueAvg.avg_fta} free throws per game.`,
          headerPill: "CREW REPORT",
          bulletEmoji: "\uD83C\uDFC0",
          tweetHook: `${NA} at ${NH} (${tipEt}) referee crew numbers from Leo's database:`,
          tweetDebate: `Do you check the whistle crew before playing ${NA} at ${NH}? Tonight's officials:`,
          tweetClean: `${NA} at ${NH} referee crew splits (league avg ${b.refs.leagueAvg.avg_fouls} fouls, ${b.refs.leagueAvg.avg_fta} FTA):`,
          tweetCta: `Full ${NA} vs ${NH} matchup breakdown in reply`,
          tweetDebateCta: `Checking the crew or passing? Full ${NA} vs ${NH} page in reply`,
          tweetCtaShort: `Full ${NA} vs ${NH} page in reply`,
          footerRight,
          rows
        }
      });
    }

    // Card 2: Who is out & who steps up (only when >= 1 out player has step-up data)
    const stepRows = [];
    for (const side of ["away", "home"]) {
      const sObj = b.stepUps[side];
      for (const o of sObj.outs) {
        if (!o.stepUps.length) continue;
        const top = o.stepUps[0];
        const minStr = top.minWith != null ? `${top.minWith} to ${top.minWithout} min` : `${top.minWithout} min`;
        const ptsStr = top.ptsWith != null ? `${top.ptsWith} to ${top.ptsWithout} pts` : `${top.ptsWithout} pts`;
        const fgaStr = top.fgaWith != null ? `${top.fgaWith} to ${top.fgaWithout} FGA` : `${top.fgaWithout} FGA`;
        stepRows.push({
          tag: sObj.nick.toUpperCase().slice(0, 7),
          title: `${o.name} out: ${top.name} steps up`,
          metric: `${ptsStr} · ${minStr} (${top.gamesWithout}g sample)`,
          sub: `Shots: ${fgaStr}${o.stepUps[1] ? ` · Also up: ${o.stepUps[1].name} (${o.stepUps[1].ptsWithout} pts)` : ""}`,
          badge: `${top.gamesWithout}g without`,
          tone: "good",
          tweetLine: `${sObj.nick} without ${o.name} (${top.gamesWithout}g): ${top.name} ${ptsStr}, ${minStr}, ${fgaStr}`,
          shortTweetLine: `No ${surnameOf(o.name)}: ${top.name} ${ptsStr} (${top.gamesWithout}g)`
        });
      }
    }
    if (stepRows.length) {
      cards.push({
        id: `nba-focus-${date}-${g.game_id}-stepups`,
        dedupKey: `nba|${date}|focus|${g.game_id}|stepups`,
        section: "stepups",
        game_id: String(g.game_id),
        date,
        startMs: tipMs,
        matchup: `${NA} at ${NH}`,
        matchupUrl,
        badgeText: "INJURIES & STEP UPS",
        title: `${NA} at ${NH}: Who Steps Up`,
        meta: `${tipEt} · Box score splits from this season`,
        filename: `leo-nba-focus-${g.game_id}-stepups-${date}.png`,
        srcTag: `x-nba-fstep-${String(g.away).toLowerCase()}${String(g.home).toLowerCase()}`,
        payload: {
          eyebrow: `WHO IS OUT & WHO STEPS UP · ${NA.toUpperCase()} AT ${NH.toUpperCase()}`,
          headline: `${NA} at ${NH}: Rotation Step Ups`,
          subtitle: "2026-27 box score splits in games without key injured starters.",
          headerPill: "BOX SCORE SPLITS",
          bulletEmoji: "\uD83D\uDCCA",
          tweetHook: `${NA} at ${NH} (${tipEt}) injuries: who steps up in Leo's 2026-27 box scores:`,
          tweetDebate: `With key starters out in ${NA} at ${NH}, which teammate gets the biggest boost? Season splits:`,
          tweetClean: `${NA} at ${NH} injury step up splits from 2026-27 box scores:`,
          tweetCta: `Full injury splits and prop leans in reply`,
          tweetDebateCta: `Who steps up tonight? Full ${NA} vs ${NH} breakdown in reply`,
          tweetCtaShort: `Full ${NA} vs ${NH} splits in reply`,
          footerRight,
          rows: stepRows.slice(0, 4)
        }
      });
    }

    // Card 3: Moneyline vs Spread
    const ms = b.mlSpread;
    const msRows = [
      {
        tag: "MONEYLINE",
        title: `Leo: ${ms.favNick} ${ms.favPct}% (fair ${fmtAm(ms.leoFairFav)})`,
        metric: ms.hasMarket && ms.mktFavMl != null ? `Market: ${ms.favNick} ${fmtAm(ms.mktFavMl)} (${ms.mktFavPct ?? "N/A"}% implied)` : "Market moneyline not posted yet",
        sub: ms.mlEdgePts != null ? `Leo is ${Math.abs(ms.mlEdgePts)}% ${ms.mlEdgePts >= 0 ? "higher" : "lower"} than market win chance` : "Updates automatically when lines post",
        badge: ms.mlEdgePts != null ? `${ms.mlEdgePts >= 0 ? "+" : ""}${ms.mlEdgePts}% gap` : "Early read",
        tone: ms.mlEdgePts != null && Math.abs(ms.mlEdgePts) >= 4 ? "good" : "navy",
        tweetLine: `Moneyline: Leo ${ms.favNick} ${ms.favPct}% (fair ${fmtAm(ms.leoFairFav)})${ms.mktFavMl != null ? ` vs market ${fmtAm(ms.mktFavMl)}` : ""}`,
        shortTweetLine: `ML: Leo ${ms.favNick} ${ms.favPct}% (${fmtAm(ms.leoFairFav)})`
      },
      {
        tag: "SPREAD",
        title: ms.plainSpreadLine,
        metric: ms.spreadLeanLine ? `Spread lean: ${ms.spreadLeanLine} (${ms.spreadGapPts} pt gap)` : "Market spread not posted yet",
        sub: "Spread lean for matchup context",
        badge: ms.spreadGapPts != null ? `${ms.spreadGapPts} pt gap` : "Early read",
        tone: ms.spreadGapPts != null && ms.spreadGapPts >= 2.5 ? "good" : "navy",
        tweetLine: `Spread: ${ms.plainSpreadLine}${ms.spreadLeanLine ? ` (${ms.spreadGapPts} pt gap on ${ms.spreadLeanLine})` : ""}`,
        shortTweetLine: ms.plainSpreadLine
      },
      {
        tag: "COMPARISON",
        title: `Leo favors: ${ms.favorsWhich}`,
        metric: ms.favorsDetail.slice(0, 92),
        sub: "Official Leo Picks lock after the 5pm ET injury report",
        badge: "Info only",
        tone: "navy",
        tweetLine: `Better number: ${ms.favorsWhich} (info only until 5pm ET card)`,
        shortTweetLine: `Favors: ${ms.favorsWhich}`
      }
    ];
    cards.push({
      id: `nba-focus-${date}-${g.game_id}-mlspread`,
      dedupKey: `nba|${date}|focus|${g.game_id}|mlspread`,
      section: "mlspread",
      game_id: String(g.game_id),
      date,
      startMs: tipMs,
      matchup: `${NA} at ${NH}`,
      matchupUrl,
      badgeText: "ML VS SPREAD",
      title: `${NA} at ${NH}: Moneyline vs Spread`,
      meta: `${tipEt} · ${ms.plainSpreadLine}`,
      filename: `leo-nba-focus-${g.game_id}-mlspread-${date}.png`,
      srcTag: `x-nba-fmls-${String(g.away).toLowerCase()}${String(g.home).toLowerCase()}`,
      payload: {
        eyebrow: `MONEYLINE VS SPREAD · ${NA.toUpperCase()} AT ${NH.toUpperCase()} · ${tipEt.toUpperCase()}`,
        headline: `${NA} at ${NH}: Moneyline vs Spread`,
        subtitle: "Leo's fair price and projected margin compared to the board (information only).",
        headerPill: "LINE CHECK",
        bulletEmoji: "\uD83D\uDCC8",
        tweetHook: `${NA} at ${NH} (${tipEt}) moneyline vs spread check from Leo:`,
        tweetDebate: `Moneyline or spread in ${NA} at ${NH}? Here is how Leo's numbers line up:`,
        tweetClean: `${NA} at ${NH} moneyline vs spread breakdown (info only):`,
        tweetCta: `Full ${NA} vs ${NH} numbers and official card timing in reply`,
        tweetDebateCta: `Moneyline or points here? Full ${NA} vs ${NH} page in reply`,
        tweetCtaShort: `Full ${NA} vs ${NH} page in reply`,
        footerRight,
        rows: msRows
      }
    });

    // Card 4: Head to Head & Team Profile
    const h2 = b.h2h;
    const h2Rows = [
      {
        tag: NA.toUpperCase().slice(0, 7),
        title: `${NA} (${h2.away.record}) · Last 10: ${h2.away.last10}`,
        metric: `Road ${h2.away.roadRec} · OffRtg ${h2.away.offRtg ?? "N/A"} · DefRtg ${h2.away.defRtg ?? "N/A"}`,
        sub: `Projected pace: ${h2.away.pace ?? "N/A"} possessions`,
        badge: `Road ${h2.away.roadRec}`,
        tone: "navy",
        tweetLine: `${NA} (${h2.away.record}, L10 ${h2.away.last10}, Road ${h2.away.roadRec}): OffRtg ${h2.away.offRtg ?? "N/A"}, DefRtg ${h2.away.defRtg ?? "N/A"}`,
        shortTweetLine: `${NA} ${h2.away.record} (Road ${h2.away.roadRec}, L10 ${h2.away.last10})`
      },
      {
        tag: NH.toUpperCase().slice(0, 7),
        title: `${NH} (${h2.home.record}) · Last 10: ${h2.home.last10}`,
        metric: `Home ${h2.home.homeRec} · OffRtg ${h2.home.offRtg ?? "N/A"} · DefRtg ${h2.home.defRtg ?? "N/A"}`,
        sub: `Projected pace: ${h2.home.pace ?? "N/A"} possessions`,
        badge: `Home ${h2.home.homeRec}`,
        tone: "navy",
        tweetLine: `${NH} (${h2.home.record}, L10 ${h2.home.last10}, Home ${h2.home.homeRec}): OffRtg ${h2.home.offRtg ?? "N/A"}, DefRtg ${h2.home.defRtg ?? "N/A"}`,
        shortTweetLine: `${NH} ${h2.home.record} (Home ${h2.home.homeRec}, L10 ${h2.home.last10})`
      }
    ];
    if (h2.meetings.length) {
      for (const m of h2.meetings.slice(0, 2)) {
        h2Rows.push({
          tag: m.date.slice(5),
          title: m.score,
          metric: m.cover,
          sub: `2026-27 season meeting`,
          badge: m.winner,
          tone: "good",
          tweetLine: `${m.date.slice(5)}: ${m.score} (${m.cover})`,
          shortTweetLine: `${m.date.slice(5)}: ${m.score}`
        });
      }
    } else {
      h2Rows.push({
        tag: "SERIES",
        title: "First meeting of the 2026-27 season",
        metric: `${NA} (${h2.away.record}) visits ${NH} (${h2.home.record})`,
        sub: `Projected pace ${h2.home.pace ?? "N/A"}`,
        badge: "1st meeting",
        tone: "navy",
        tweetLine: `First meeting of the 2026-27 season between ${NA} and ${NH}`,
        shortTweetLine: `First 2026-27 meeting`
      });
    }
    cards.push({
      id: `nba-focus-${date}-${g.game_id}-h2h`,
      dedupKey: `nba|${date}|focus|${g.game_id}|h2h`,
      section: "h2h",
      game_id: String(g.game_id),
      date,
      startMs: tipMs,
      matchup: `${NA} at ${NH}`,
      matchupUrl,
      badgeText: "HEAD TO HEAD",
      title: `${NA} at ${NH}: Head to Head & Profile`,
      meta: `${tipEt} · ${h2.meetings.length ? `${h2.meetings.length} prior meeting(s)` : "First meeting this season"}`,
      filename: `leo-nba-focus-${g.game_id}-h2h-${date}.png`,
      srcTag: `x-nba-fh2h-${String(g.away).toLowerCase()}${String(g.home).toLowerCase()}`,
      payload: {
        eyebrow: `HEAD TO HEAD & TEAM RATINGS · ${NA.toUpperCase()} AT ${NH.toUpperCase()}`,
        headline: `${NA} at ${NH}: Season Profile`,
        subtitle: "Offensive rating, defensive rating, pace, last 10, home/road splits, and season meetings.",
        headerPill: "MATCHUP PROFILE",
        bulletEmoji: "\uD83C\uDFC0",
        tweetHook: `${NA} at ${NH} (${tipEt}) head to head and team ratings breakdown:`,
        tweetDebate: `Who controls tempo in ${NA} at ${NH}? Team ratings, last 10, and home/road splits:`,
        tweetClean: `${NA} at ${NH} head to head and 2026-27 team profile:`,
        tweetCta: `Full ${NA} vs ${NH} matchup hub in reply`,
        tweetDebateCta: `Which side has the edge? Full ${NA} vs ${NH} page in reply`,
        tweetCtaShort: `Full ${NA} vs ${NH} hub in reply`,
        footerRight,
        rows: h2Rows
      }
    });

    // Card 5: Player Prop Leans (only when prop lines are posted)
    if (b.props.hasLines && b.props.items.length) {
      const pRows = b.props.items.slice(0, 5).map(p => ({
        tag: p.marketLabel,
        title: `${p.player} ${p.side} ${p.line} ${p.marketLabel}`,
        metric: `Leo ${p.leo} vs Line ${p.line} (${p.gap >= 0 ? "+" : ""}${p.gap} gap)`,
        sub: `${p.teamNick}${p.isStepUp ? " · Step up role" : ""} · Leo player lean`,
        badge: "Lean",
        tone: p.isStepUp ? "good" : "navy",
        tweetLine: `${p.player} ${p.side} ${p.line} ${p.marketLabel} (Leo ${p.leo}, gap ${p.gap >= 0 ? "+" : ""}${p.gap})`,
        shortTweetLine: `${p.player} ${p.side[0]}${p.line} ${p.marketLabel} (Leo ${p.leo})`
      }));
      cards.push({
        id: `nba-focus-${date}-${g.game_id}-props`,
        dedupKey: `nba|${date}|focus|${g.game_id}|props`,
        section: "props",
        game_id: String(g.game_id),
        date,
        startMs: tipMs,
        matchup: `${NA} at ${NH}`,
        matchupUrl,
        badgeText: "PLAYER PROP LEANS",
        title: `${NA} at ${NH}: Leo's Numbers vs the Line`,
        meta: `${tipEt} · ${pRows.length} player prop leans`,
        filename: `leo-nba-focus-${g.game_id}-props-${date}.png`,
        srcTag: `x-nba-fprp-${String(g.away).toLowerCase()}${String(g.home).toLowerCase()}`,
        payload: {
          eyebrow: `LEO'S NUMBERS VS THE LINE · ${NA.toUpperCase()} AT ${NH.toUpperCase()}`,
          headline: `${NA} at ${NH}: Top Prop Gaps`,
          subtitle: "Leo's player prop leans vs posted market lines.",
          headerPill: "LEO LEANS",
          bulletEmoji: "\uD83D\uDCCA",
          tweetHook: `${NA} at ${NH} (${tipEt}) player prop leans, leading with step up roles:`,
          tweetDebate: `Biggest Leo vs line prop gaps in ${NA} at ${NH}:`,
          tweetClean: `${NA} at ${NH} Leo's numbers vs the line:`,
          tweetCta: `Official calls and full ${NA} vs ${NH} prop board in reply`,
          tweetDebateCta: `Which prop stands out? Full ${NA} vs ${NH} page in reply`,
          tweetCtaShort: `Full ${NA} vs ${NH} props in reply`,
          footerRight,
          rows: pRows
        }
      });
    }
  }

  return {
    date,
    built_at: new Date().toISOString(),
    focus_game_ids: ids,
    count: cards.length,
    cards
  };
}

function writeFocusFeed(date, games) {
  const feed = buildFocusFeedForDate(date, games);
  if (!feed) return null;
  fs.writeFileSync(path.join(DIR, `focus-cards-${date}.json`), JSON.stringify(feed, null, 2));
  fs.writeFileSync(path.join(DIR, "focus-cards-today.json"), JSON.stringify(feed, null, 2));
  return feed;
}

module.exports = {
  FOCUS_GAMES,
  getRefereeCrew,
  getStepUps,
  getMlVsSpread,
  getH2hProfile,
  getPropLeans,
  getGameFocusBundle,
  buildFocusFeedForDate,
  writeFocusFeed
};
