#!/usr/bin/env node
/**
 * Build Leo NBA Trends dataset & library (Lynold, 2026-12-14).
 * Reads open NBA scores (data/nba/referees.json espn_cache + data/nba/results-ledger.csv),
 * closing lines (data/nba/lines-2026.jsonl, lines-2027.jsonl), and upcoming games
 * (data/nba/picks-YYYY-MM-DD.json for today through +2 days).
 *
 * Writes:
 *   data/trends/nba-games.json   (columnar, 2 rows per game, matching nfl-games.json schema)
 *   data/trends/nba-library.json (top NBA spread, moneyline, and total trends with upcoming fits)
 *
 * Past results, not predictions. Never feeds any Leo model or official call.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const NBA_DIR = path.join(ROOT, "data/nba");
const OUT_DIR = path.join(ROOT, "data/trends");

const TEAM_NAMES = {
  ATL: "Atlanta Hawks", BOS: "Boston Celtics", BKN: "Brooklyn Nets", CHA: "Charlotte Hornets",
  CHI: "Chicago Bulls", CLE: "Cleveland Cavaliers", DAL: "Dallas Mavericks", DEN: "Denver Nuggets",
  DET: "Detroit Pistons", GS: "Golden State Warriors", HOU: "Houston Rockets", IND: "Indiana Pacers",
  LAC: "LA Clippers", LAL: "Los Angeles Lakers", MEM: "Memphis Grizzlies", MIA: "Miami Heat",
  MIL: "Milwaukee Bucks", MIN: "Minnesota Timberwolves", NO: "New Orleans Pelicans", NY: "New York Knicks",
  OKC: "Oklahoma City Thunder", ORL: "Orlando Magic", PHI: "Philadelphia 76ers", PHX: "Phoenix Suns",
  POR: "Portland Trail Blazers", SAC: "Sacramento Kings", SA: "San Antonio Spurs", TOR: "Toronto Raptors",
  UTAH: "Utah Jazz", WSH: "Washington Wizards"
};
const ABBR_FIX = { GSW: "GS", NOP: "NO", NYK: "NY", SAS: "SA", UTA: "UTAH", WAS: "WSH" };
const normTeam = (t) => ABBR_FIX[t] || t;
const nick = (t) => (t === "POR" ? "Trail Blazers" : (TEAM_NAMES[t] ? TEAM_NAMES[t].split(" ").pop() : t));

function readJson(p, fb = null) {
  try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fb; }
}
function readJsonl(p) {
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, "utf8").trim().split(/\r?\n/).filter(Boolean).map(l => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean);
}
function readCsv(p) {
  if (!fs.existsSync(p)) return [];
  const L = fs.readFileSync(p, "utf8").trim().split(/\r?\n/);
  if (L.length < 2) return [];
  const H = L[0].split(",");
  return L.slice(1).map(l => {
    const c = l.split(",");
    const o = {};
    H.forEach((h, i) => { o[h] = c[i]; });
    return o;
  });
}

function daysBetween(d1, d2) {
  const a = Date.parse(d1 + "T12:00:00Z"), b = Date.parse(d2 + "T12:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.round((b - a) / 86400000) - 1); // 0 = back-to-back, 1 = 1 day off, etc.
}

function seasonOf(dateStr) {
  const y = Number(dateStr.slice(0, 4)), m = Number(dateStr.slice(5, 7));
  return m >= 9 ? y + 1 : y; // Oct-Dec 2025 -> 2026 season; Oct-Dec 2026 -> 2027 season
}

function etDate(shiftDays = 0) {
  const d = new Date(Date.now() + shiftDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
}

function loadAllGames() {
  // 1) Closing lines map by game_id
  const lines = new Map();
  for (const fn of ["lines-2026.jsonl", "lines-2027.jsonl"]) {
    for (const row of readJsonl(path.join(NBA_DIR, fn))) {
      const id = String(row.game_id || "");
      const L = row.lines && row.lines[0];
      if (!id || !L) continue;
      lines.set(id, {
        home_spread: Number.isFinite(+L.spread) ? +L.spread : null,
        total: Number.isFinite(+L.ou) ? +L.ou : null,
        home_ml: Number.isFinite(+L.home_ml) ? +L.home_ml : null,
        away_ml: Number.isFinite(+L.away_ml) ? +L.away_ml : null,
      });
    }
  }

  // 2) Completed games from referees.json espn_cache + results-ledger.csv
  const byId = new Map();
  const refs = readJson(path.join(NBA_DIR, "referees.json"), {});
  for (const [gid, g] of Object.entries(refs.espn_cache || {})) {
    if (!g || !g.completed || !g.date || g.hs == null || g.as == null) continue;
    const home = normTeam(g.home), away = normTeam(g.away);
    if (!TEAM_NAMES[home] || !TEAM_NAMES[away]) continue;
    const ln = lines.get(String(gid)) || {};
    byId.set(String(gid), {
      gid: String(gid),
      date: g.date,
      season: g.season || seasonOf(g.date),
      away, home,
      as: Number(g.as), hs: Number(g.hs),
      home_spread: ln.home_spread ?? null,
      total: ln.total ?? null,
      home_ml: ln.home_ml ?? null,
      away_ml: ln.away_ml ?? null,
    });
  }

  // Merge/enrich from results-ledger.csv (has live 2026-27 games & lines)
  for (const r of readCsv(path.join(NBA_DIR, "results-ledger.csv"))) {
    const gid = String(r.game_id || "");
    if (!gid || !r.date || r.home_score === "" || r.away_score === "") continue;
    const home = normTeam(r.home), away = normTeam(r.away);
    if (!TEAM_NAMES[home] || !TEAM_NAMES[away]) continue;
    const prev = byId.get(gid) || {};
    const ln = lines.get(gid) || {};
    const hs = r.close_home_spread !== "" && Number.isFinite(+r.close_home_spread) ? +r.close_home_spread
      : (r.mkt_home_spread !== "" && Number.isFinite(+r.mkt_home_spread) ? +r.mkt_home_spread : (ln.home_spread ?? prev.home_spread ?? null));
    const hml = r.home_ml !== "" && Number.isFinite(+r.home_ml) ? +r.home_ml : (ln.home_ml ?? prev.home_ml ?? null);
    const aml = r.away_ml !== "" && Number.isFinite(+r.away_ml) ? +r.away_ml : (ln.away_ml ?? prev.away_ml ?? null);
    byId.set(gid, {
      gid,
      date: r.date,
      season: seasonOf(r.date),
      away, home,
      as: Number(r.away_score),
      hs: Number(r.home_score),
      home_spread: hs,
      total: ln.total ?? prev.total ?? null,
      home_ml: hml,
      away_ml: aml,
    });
  }

  // 3) Upcoming / ungraded games from picks-YYYY-MM-DD.json (today through +2 days)
  for (let shift = 0; shift <= 2; shift++) {
    const d = etDate(shift);
    const pk = readJson(path.join(NBA_DIR, `picks-${d}.json`));
    if (!pk || !Array.isArray(pk.games)) continue;
    for (const g of pk.games) {
      const gid = String(g.game_id || "");
      if (!gid || byId.has(gid) || g.completed) continue;
      const home = normTeam(g.home), away = normTeam(g.away);
      if (!TEAM_NAMES[home] || !TEAM_NAMES[away]) continue;
      const mk = g.market || {};
      byId.set(gid, {
        gid,
        date: g.date || d,
        season: seasonOf(g.date || d),
        away, home,
        as: null, hs: null,
        home_spread: Number.isFinite(+mk.home_spread) ? +mk.home_spread : null,
        total: Number.isFinite(+mk.total) ? +mk.total : null,
        home_ml: Number.isFinite(+mk.home_ml) ? +mk.home_ml : null,
        away_ml: Number.isFinite(+mk.away_ml) ? +mk.away_ml : null,
      });
    }
  }

  return Array.from(byId.values()).sort((a, b) => a.date.localeCompare(b.date) || a.gid.localeCompare(b.gid));
}

function buildColumns(games) {
  const cols = {
    gid: [], s: [], d: [], wd: [], tm: [], op: [], ha: [],
    pf: [], pa: [], sl: [], ml: [], tl: [], rst: [], ors: [],
    pW: [], pA: [], pM: [], pH: [], pO: [], stk: [], astk: [], wp: [], gp: [],
    oW: [], oA: [], owp: []
  };

  // Track rolling per-team state within each season
  const state = {}; // `${season}|${team}`
  const getSt = (s, t) => {
    const k = `${s}|${t}`;
    if (!state[k]) state[k] = { lastDate: null, w: 0, l: 0, stk: 0, astk: 0, pW: null, pA: null, pM: null, pH: null, pO: null };
    return state[k];
  };

  for (const g of games) {
    const dInt = Number(g.date.replace(/-/g, ""));
    const wd = new Date(g.date + "T12:00:00Z").getUTCDay();
    const hSt = getSt(g.season, g.home);
    const aSt = getSt(g.season, g.away);
    const hRst = hSt.lastDate ? Math.min(7, daysBetween(hSt.lastDate, g.date)) : null;
    const aRst = aSt.lastDate ? Math.min(7, daysBetween(aSt.lastDate, g.date)) : null;

    const sides = [
      { tm: g.home, op: g.away, ha: 1, pf: g.hs, pa: g.as, sl: g.home_spread, ml: g.home_ml, tl: g.total, rst: hRst, ors: aRst, st: hSt, ost: aSt },
      { tm: g.away, op: g.home, ha: 0, pf: g.as, pa: g.hs, sl: g.home_spread != null ? -g.home_spread : null, ml: g.away_ml, tl: g.total, rst: aRst, ors: hRst, st: aSt, ost: hSt },
    ];

    for (const r of sides) {
      const gp = r.st.w + r.st.l;
      const ogp = r.ost.w + r.ost.l;
      cols.gid.push(g.gid);
      cols.s.push(g.season);
      cols.d.push(dInt);
      cols.wd.push(wd);
      cols.tm.push(r.tm);
      cols.op.push(r.op);
      cols.ha.push(r.ha);
      cols.pf.push(r.pf);
      cols.pa.push(r.pa);
      cols.sl.push(r.sl);
      cols.ml.push(r.ml);
      cols.tl.push(r.tl);
      cols.rst.push(r.rst);
      cols.ors.push(r.ors);
      cols.pW.push(r.st.pW);
      cols.pA.push(r.st.pA);
      cols.pM.push(r.st.pM);
      cols.pH.push(r.st.pH);
      cols.pO.push(r.st.pO);
      cols.stk.push(r.st.stk);
      cols.astk.push(r.st.astk);
      cols.wp.push(gp ? Math.round((1000 * r.st.w) / gp) : null);
      cols.gp.push(gp);
      cols.oW.push(r.ost.pW);
      cols.oA.push(r.ost.pA);
      cols.owp.push(ogp ? Math.round((1000 * r.ost.w) / ogp) : null);
    }

    // Update rolling state ONLY for completed games
    if (g.hs != null && g.as != null) {
      const tot = g.hs + g.as;
      const ou = g.total != null ? (tot > g.total ? 1 : tot < g.total ? 0 : null) : null;
      for (const r of sides) {
        const won = r.pf > r.pa ? 1 : 0;
        const margin = r.pf - r.pa;
        const ats = r.sl != null ? ((margin + r.sl) > 0 ? 1 : (margin + r.sl) < 0 ? 0 : null) : null;
        r.st.lastDate = g.date;
        if (won) { r.st.w++; r.st.stk = r.st.stk > 0 ? r.st.stk + 1 : 1; }
        else { r.st.l++; r.st.stk = r.st.stk < 0 ? r.st.stk - 1 : -1; }
        if (ats === 1) r.st.astk = r.st.astk > 0 ? r.st.astk + 1 : 1;
        else if (ats === 0) r.st.astk = r.st.astk < 0 ? r.st.astk - 1 : -1;
        r.st.pW = won;
        r.st.pA = ats;
        r.st.pM = margin;
        r.st.pH = r.ha;
        r.st.pO = ou;
      }
    }
  }
  return cols;
}

function gradeRow(C, i, m) {
  if (C.pf[i] == null || C.pa[i] == null) return null;
  if (m === "ml") { if (C.ml[i] == null) return null; return C.pf[i] > C.pa[i] ? 1 : 0; }
  if (m === "ats") { if (C.sl[i] == null) return null; const d = (C.pf[i] - C.pa[i]) + C.sl[i]; return d > 0 ? 1 : d < 0 ? 0 : 0.5; }
  if (C.tl[i] == null) return null;
  const t = (C.pf[i] + C.pa[i]) - C.tl[i];
  return m === "over" ? (t > 0 ? 1 : t < 0 ? 0 : 0.5) : (t < 0 ? 1 : t > 0 ? 0 : 0.5);
}

function unitsRow(C, i, m, g) {
  if (g === 0.5) return 0;
  if (g === 0) return -1;
  if (m === "ml") { const ml = C.ml[i]; return ml > 0 ? ml / 100 : 100 / -ml; }
  return 100 / 110;
}

function buildLibrary(C) {
  const presets = [
    { id: "nba-dog-blowout-20", title: "Underdogs bounce back after a 20+ point loss", market: "ats", f: { role: "dog", prevmax: "-20" }, conds: ["The team is the underdog.", "The team's previous game margin <= -20."] },
    { id: "nba-road-dog-after-loss", title: "Road underdogs after a loss", market: "ats", f: { venue: "road", role: "dog", prev: "l" }, conds: ["The team is on the road.", "The team is the underdog.", "The team lost its previous game."] },
    { id: "nba-home-fav-b2b", title: "Home favorites playing on a back to back", market: "ats", f: { venue: "home", role: "fav", rest: "b2b" }, conds: ["The team is at home.", "The team is favored to win.", "The team is on 0 days rest (back to back)."] },
    { id: "nba-road-fav-rest-edge", title: "Road favorites with a rest edge", market: "ats", f: { venue: "road", role: "fav", rest: "more" }, conds: ["The team is on the road.", "The team is favored to win.", "The team has more rest than the opponent."] },
    { id: "nba-home-dog-rest-edge", title: "Home underdogs with a rest edge", market: "ats", f: { venue: "home", role: "dog", rest: "more" }, conds: ["The team is at home.", "The team is the underdog.", "The team has more rest than the opponent."] },
    { id: "nba-home-dog-after-miss", title: "Home underdogs after failing to cover", market: "ats", f: { venue: "home", role: "dog", prevats: "n" }, conds: ["The team is at home.", "The team is the underdog.", "The team failed to cover its previous game."] },
    { id: "nba-road-b2b-under", title: "Games with a road team on a back to back (Under)", market: "under", f: { venue: "road", rest: "b2b" }, conds: ["The road team is on 0 days rest (back to back)."] },
    { id: "nba-high-total-under", title: "High totals (238+) going Under", market: "under", f: { tmin: "238" }, conds: ["The closing total is >= 238."] },
    { id: "nba-low-total-over", title: "Low totals (215 or less) going Over", market: "over", f: { tmax: "215" }, conds: ["The closing total is <= 215."] },
    { id: "nba-fav-opp-b2b-ml", title: "Favorites against an opponent on a back to back", market: "ml", f: { role: "fav", rest: "oppb2b" }, conds: ["The team is favored to win.", "The opponent is on 0 days rest (back to back)."] },
    { id: "nba-dog-3-loss-streak", title: "Underdogs on a 3+ game losing streak", market: "ats", f: { role: "dog", lstk: "3" }, conds: ["The team is the underdog.", "The team is on a 3+ game losing streak."] },
    { id: "nba-big-fav-home", title: "Home big favorites (8 or more)", market: "ats", f: { venue: "home", role: "fav", smax: "-8" }, conds: ["The team is at home.", "The team is favored by 8 or more."] },
    { id: "nba-big-dog-road", title: "Road big underdogs (8 or more)", market: "ats", f: { venue: "road", role: "dog", smin: "8" }, conds: ["The team is on the road.", "The team is an underdog of 8 or more."] },
    { id: "nba-after-over-under", title: "Teams coming off an Over game (Under)", market: "under", f: { prevou: "o" }, conds: ["The team's previous game went over the total."] },
    { id: "nba-fav-1d-rest-after-over", title: "Favorites on 1 day rest after an Over", market: "ats", f: { role: "fav", rest: "1d", prevou: "o" }, conds: ["The team is favored to win.", "The team is on 1 day rest.", "The previous game went over the total."] },
    { id: "nba-dog-after-win-15", title: "Underdogs after a 15+ point win", market: "ats", f: { role: "dog", prevmin: "15" }, conds: ["The team is the underdog.", "The team's previous game margin >= +15."] },
  ];

  function matches(i, f) {
    return matchesRow(C, i, f);
  }

  const out = [];
  for (const p of presets) {
    const totals = p.market === "over" || p.market === "under";
    const seen = new Set();
    let w = 0, l = 0, push = 0, u = 0;
    const byS = {}, curve = [0], upcoming = [], resList = [];
    for (let i = 0; i < C.s.length; i++) {
      if (!matches(i, p.f)) continue;
      if (C.pf[i] == null) {
        if (!(totals && seen.has(C.gid[i]))) {
          const line = p.market === "over" ? `Over ${C.tl[i]}` : p.market === "under" ? `Under ${C.tl[i]}` : p.market === "ml" ? `${nick(C.tm[i])} ML` : `${nick(C.tm[i])} ${C.sl[i] > 0 ? "+" : ""}${C.sl[i]}`;
          const where = C.ha[i] === 1 ? "vs" : "at";
          upcoming.push(`${line} ${where} ${nick(C.op[i])}`);
        }
        seen.add(C.gid[i]);
        continue;
      }
      if (totals) { if (seen.has(C.gid[i])) continue; seen.add(C.gid[i]); }
      const g = gradeRow(C, i, p.market);
      if (g == null) continue;
      if (g === 1) w++; else if (g === 0) l++; else push++;
      u += unitsRow(C, i, p.market, g);
      curve.push(+u.toFixed(2));
      resList.push(g);
      const s = C.s[i];
      byS[s] = byS[s] || { w: 0, l: 0, u: 0 };
      if (g === 1) byS[s].w++; else if (g === 0) byS[s].l++;
      byS[s].u += unitsRow(C, i, p.market, g);
    }
    const n = w + l + push;
    if (w + l < 20) continue;
    const last10 = resList.slice(-10);
    const l10w = last10.filter(x => x === 1).length, l10l = last10.filter(x => x === 0).length, l10p = last10.filter(x => x === 0.5).length;
    let stk = 0, sv = null;
    for (let k = resList.length - 1; k >= 0; k--) {
      if (resList[k] === 0.5) continue;
      if (sv == null) sv = resList[k];
      if (resList[k] !== sv) break;
      stk++;
    }
    const seasons = Object.keys(byS).length;
    const seasonsUp = Object.values(byS).filter(x => x.u > 0).length;
    out.push({
      id: p.id,
      title: p.title,
      sport: "NBA",
      market: p.market,
      f: p.f,
      conditions: p.conds,
      w, l, p: push, n,
      pct: +((100 * w) / (w + l)).toFixed(1),
      units: +u.toFixed(1),
      roi: +((100 * u) / n).toFixed(1),
      seasons,
      seasons_up: seasonsUp,
      last10: `${l10w}-${l10l}-${l10p}`,
      streak: stk ? `${sv === 1 ? "W" : "L"}${stk}` : "None",
      curve: curve.length > 80 ? curve.filter((_, idx) => idx === 0 || idx === curve.length - 1 || idx % Math.ceil(curve.length / 80) === 0) : curve,
      upcoming,
    });
  }
  out.sort((a, b) => Math.abs(b.roi) - Math.abs(a.roi));
  return out;
}

function matchesRow(C, i, f) {
  if (f.team && C.tm[i] !== f.team) return false;
  if (f.venue === "home" && C.ha[i] !== 1) return false;
  if (f.venue === "road" && C.ha[i] !== 0) return false;
  if (f.role === "fav" && !(C.sl[i] != null && C.sl[i] < 0)) return false;
  if (f.role === "dog" && !(C.sl[i] != null && C.sl[i] > 0)) return false;
  if (f.smin != null && !(C.sl[i] != null && C.sl[i] >= +f.smin)) return false;
  if (f.smax != null && !(C.sl[i] != null && C.sl[i] <= +f.smax)) return false;
  if (f.tmin != null && !(C.tl[i] != null && C.tl[i] >= +f.tmin)) return false;
  if (f.tmax != null && !(C.tl[i] != null && C.tl[i] <= +f.tmax)) return false;
  if (f.prev === "l" && C.pW[i] !== 0) return false;
  if (f.prev === "w" && C.pW[i] !== 1) return false;
  if (f.prevats === "n" && C.pA[i] !== 0) return false;
  if (f.prevats === "c" && C.pA[i] !== 1) return false;
  if (f.prevmin != null && !(C.pM[i] != null && C.pM[i] >= +f.prevmin)) return false;
  if (f.prevmax != null && !(C.pM[i] != null && C.pM[i] <= +f.prevmax)) return false;
  if (f.prevou === "o" && C.pO[i] !== 1) return false;
  if (f.prevou === "u" && C.pO[i] !== 0) return false;
  if (f.lstk != null && !(C.stk[i] <= -(+f.lstk))) return false;
  if (f.rest === "b2b" && C.rst[i] !== 0) return false;
  if (f.rest === "1d" && C.rst[i] !== 1) return false;
  if (f.rest === "oppb2b" && C.ors[i] !== 0) return false;
  if (f.rest === "more" && !(C.rst[i] != null && C.ors[i] != null && C.rst[i] > C.ors[i])) return false;
  return true;
}

function evalHistorical(C, f, market) {
  const totals = market === "over" || market === "under";
  const seen = new Set();
  let w = 0, l = 0, push = 0, u = 0;
  for (let i = 0; i < C.s.length; i++) {
    if (C.pf[i] == null || !matchesRow(C, i, f)) continue;
    if (totals) { if (seen.has(C.gid[i])) continue; seen.add(C.gid[i]); }
    const g = gradeRow(C, i, market);
    if (g == null) continue;
    if (g === 1) w++; else if (g === 0) l++; else push++;
    u += unitsRow(C, i, market, g);
  }
  const decided = w + l;
  const n = decided + push;
  if (!decided) return null;
  return {
    w, l, p: push, n, decided,
    pct: +((100 * w) / decided).toFixed(1),
    units: +u.toFixed(1),
    roi: +((100 * u) / n).toFixed(1),
  };
}

function trendHashUrl(market, f) {
  return "/nba/trends/#" + new URLSearchParams({ m: market, ...f }).toString();
}

function buildGameTrends(C, library) {
  const byGame = {};
  const statCache = new Map();
  const evalCached = (f, market) => {
    const key = market + "|" + JSON.stringify(f);
    if (statCache.has(key)) return statCache.get(key);
    const r = evalHistorical(C, f, market);
    statCache.set(key, r);
    return r;
  };

  const spotTag = (C, i, market) => {
    const tm = nick(C.tm[i]);
    if (market === "over") return C.tl[i] != null ? `Over ${C.tl[i]}` : `${tm} Overs`;
    if (market === "under") return C.tl[i] != null ? `Under ${C.tl[i]}` : `${tm} Unders`;
    if (market === "ml") return `${tm} ML`;
    if (C.sl[i] != null) return `${tm} ${C.sl[i] > 0 ? "+" : ""}${C.sl[i]}`;
    return C.ha[i] === 1 ? `${tm} at home` : `${tm} on the road`;
  };

  for (let i = 0; i < C.s.length; i++) {
    if (C.pf[i] != null) continue; // upcoming only
    const gid = C.gid[i];
    if (!byGame[gid]) byGame[gid] = [];
    const tm = C.tm[i];
    const tmNick = nick(tm);
    const venue = C.ha[i] === 1 ? "home" : "road";
    const venueTxt = venue === "home" ? "at home" : "on the road";

    // 1) League-wide library presets fitting this game
    for (const p of library) {
      if (!matchesRow(C, i, p.f)) continue;
      if (p.w + p.l < 20 || p.pct < 51.5) continue;
      byGame[gid].push({
        team: tm,
        market: p.market,
        spread: C.sl[i],
        total: C.tl[i],
        badge: spotTag(C, i, p.market),
        title: p.title,
        w: p.w,
        l: p.l,
        p: p.p || 0,
        pct: p.pct,
        roi: p.roi,
        scope: "league",
        url: trendHashUrl(p.market, p.f),
      });
    }

    // 2) Clean per-team venue & recent situational trends (strictly historical 2025-26 to 2026-27)
    const teamSpecs = [
      { f: { team: tm, venue }, label: `${tmNick} ${venueTxt}`, markets: ["ats", "over", "under"] },
      ...(C.pW[i] === 0 ? [{ f: { team: tm, prev: "l" }, label: `${tmNick} after a loss`, markets: ["ats", "over", "under"] }] : []),
      ...(C.pW[i] === 1 ? [{ f: { team: tm, prev: "w" }, label: `${tmNick} after a win`, markets: ["ats", "over", "under"] }] : []),
      ...(C.pO[i] === 1 ? [{ f: { team: tm, prevou: "o" }, label: `${tmNick} after an Over`, markets: ["over", "under"] }] : []),
      ...(C.pO[i] === 0 ? [{ f: { team: tm, prevou: "u" }, label: `${tmNick} after an Under`, markets: ["over", "under"] }] : []),
      ...(C.rst[i] === 0 ? [{ f: { team: tm, rest: "b2b" }, label: `${tmNick} on a back to back`, markets: ["ats", "over", "under"] }] : []),
    ];

    for (const sp of teamSpecs) {
      for (const m of sp.markets) {
        const r = evalCached(sp.f, m);
        if (!r || r.decided < 15) continue;
        if (r.pct < 56.0 || (r.decided < 20 && r.pct < 58.0)) continue;
        const mSuffix = m === "ats" ? "ATS" : m === "over" ? "(Overs)" : "(Unders)";
        byGame[gid].push({
          team: tm,
          market: m,
          spread: C.sl[i],
          total: C.tl[i],
          badge: spotTag(C, i, m),
          title: `${sp.label} ${mSuffix}`,
          w: r.w,
          l: r.l,
          p: r.p,
          pct: r.pct,
          roi: r.roi,
          scope: "team",
          url: trendHashUrl(m, sp.f),
        });
      }
    }
  }

  const out = {};
  for (const [gid, raw] of Object.entries(byGame)) {
    const seen = new Set();
    const dedup = [];
    for (const item of raw) {
      const k = (item.scope === "league" && (item.market === "over" || item.market === "under"))
        ? `${item.market}|${item.title}`
        : `${item.team}|${item.market}|${item.title}`;
      if (seen.has(k)) continue;
      seen.add(k);
      dedup.push(item);
    }
    const score = (x) => {
      const dec = x.w + x.l;
      const edge = Math.max(0, x.pct - 50) + (x.scope === "league" ? Math.abs(x.pct - 50) * 0.6 : 0);
      return edge * Math.min(1.25, Math.sqrt(dec / 35));
    };
    dedup.sort((a, b) => score(b) - score(a));
    // Balance teams so one side doesn't crowd out the other when both have real trends
    const picked = [];
    const teamCounts = {};
    for (const x of dedup) {
      if (picked.length >= 6) break;
      const tc = teamCounts[x.team] || 0;
      if (tc >= 2 && dedup.some(y => !picked.includes(y) && (teamCounts[y.team] || 0) < 2)) continue;
      picked.push(x);
      teamCounts[x.team] = tc + 1;
    }
    if (picked.length) out[gid] = picked;
  }
  return out;
}

function main() {
  const games = loadAllGames();
  const cols = buildColumns(games);
  const seasons = [...new Set(games.map(g => g.season))].sort((a, b) => a - b);
  const library = buildLibrary(cols);
  const gameTrends = buildGameTrends(cols, library);

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const nowIso = new Date().toISOString();
  const gamesDoc = {
    sport: "NBA",
    updated_at: nowIso,
    first_season: seasons[0] || 2026,
    last_season: seasons[seasons.length - 1] || 2027,
    games_count: games.length,
    cols,
  };
  fs.writeFileSync(path.join(OUT_DIR, "nba-games.json"), JSON.stringify(gamesDoc) + "\n");

  const libDoc = {
    sport: "NBA",
    updated_at: nowIso,
    window: `${seasons[0] || 2026} to ${seasons[seasons.length - 1] || 2027}`,
    min_games: 20,
    note: "Past results, not predictions. Sorted by largest ROI across 2025-26 and 2026-27 NBA games.",
    trends: library,
  };
  fs.writeFileSync(path.join(OUT_DIR, "nba-library.json"), JSON.stringify(libDoc, null, 2) + "\n");

  const gameTrendsDoc = {
    sport: "NBA",
    updated_at: nowIso,
    note: "Historical NBA library and team situational trends (2025-26 to 2026-27) that fit each upcoming game, by ESPN game id. Past results, not predictions.",
    games: gameTrends,
  };
  fs.writeFileSync(path.join(OUT_DIR, "nba-game-trends.json"), JSON.stringify(gameTrendsDoc, null, 2) + "\n");

  console.log(`NBA Trends built: ${games.length} games (${cols.s.length} team rows), ${library.length} library trends, ${Object.keys(gameTrends).length} upcoming games with trends.`);
}

main();
