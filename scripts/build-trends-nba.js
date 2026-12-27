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
  const upcomingMeta = new Map();
  for (let shift = 0; shift <= 2; shift++) {
    const d = etDate(shift);
    const pk = readJson(path.join(NBA_DIR, `picks-${d}.json`));
    if (!pk || !Array.isArray(pk.games)) continue;
    const readAt = pk.generated_at || pk.updated_at || new Date().toISOString();
    for (const g of pk.games) {
      const gid = String(g.game_id || "");
      if (!gid || byId.has(gid) || g.completed) continue;
      const home = normTeam(g.home), away = normTeam(g.away);
      if (!TEAM_NAMES[home] || !TEAM_NAMES[away]) continue;
      const mk = g.market || {};
      const leo = g.leo || {};
      const proj = leo.projected || {};
      const hs = mk.home_spread != null && Number.isFinite(+mk.home_spread) ? +mk.home_spread : null;
      const tot = mk.total != null && Number.isFinite(+mk.total) ? +mk.total : null;
      const hml = mk.home_ml != null && Number.isFinite(+mk.home_ml) ? +mk.home_ml : null;
      const aml = mk.away_ml != null && Number.isFinite(+mk.away_ml) ? +mk.away_ml : null;
      byId.set(gid, {
        gid,
        date: g.date || d,
        season: seasonOf(g.date || d),
        away, home,
        as: null, hs: null,
        home_spread: hs,
        total: tot,
        home_ml: hml,
        away_ml: aml,
      });
      upcomingMeta.set(gid, {
        gid,
        date: g.date || d,
        away, home,
        tip_utc: g.tip_utc || "",
        line_read_at: readAt,
        home_spread: hs,
        total: tot,
        home_ml: hml,
        away_ml: aml,
        leo_home_margin: leo.home_margin != null && Number.isFinite(+leo.home_margin) ? +leo.home_margin : null,
        leo_p_home: leo.p_home != null && Number.isFinite(+leo.p_home) ? +leo.p_home : null,
        leo_total: proj.total != null && Number.isFinite(+proj.total) ? +proj.total : null,
      });
    }
  }

  return {
    games: Array.from(byId.values()).sort((a, b) => a.date.localeCompare(b.date) || a.gid.localeCompare(b.gid)),
    upcomingMeta,
  };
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

function hasMarketLine(C, i, market) {
  if (market === "over" || market === "under") return C.tl[i] != null && Number.isFinite(C.tl[i]);
  if (market === "ats") return C.sl[i] != null && Number.isFinite(C.sl[i]);
  if (market === "ml") return C.ml[i] != null && Number.isFinite(C.ml[i]);
  return false;
}

function fmtDateInt(dInt) {
  const s = String(dInt || "");
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : s;
}

function loadRegistry(presets) {
  const regFile = path.join(OUT_DIR, "nba-registry.json");
  const reg = readJson(regFile, {});
  let dirty = false;
  const today = etDate(0);
  for (const p of presets) {
    if (!reg[p.id]) {
      // Original 16 presets launched 2026-12-14; any new preset gets today's date.
      reg[p.id] = { found_date: p.initial_found || today, title: p.title };
      dirty = true;
    }
  }
  if (dirty) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(regFile, JSON.stringify(reg, null, 2) + "\n");
  }
  return reg;
}

function calcSplit(arr) {
  let w = 0, l = 0, p = 0, u = 0;
  for (const x of arr) {
    if (x.g === 1) w++;
    else if (x.g === 0) l++;
    else p++;
    u += x.u;
  }
  const decided = w + l;
  const n = decided + p;
  return {
    w, l, p, n, decided,
    pct: decided ? +((100 * w) / decided).toFixed(1) : null,
    units: +u.toFixed(2),
    roi: n ? +((100 * u) / n).toFixed(1) : null,
  };
}

function buildLibrary(C, upcomingMeta) {
  const presets = [
    { id: "nba-dog-blowout-20", initial_found: "2026-12-14", title: "Underdogs bounce back after a 20+ point loss", market: "ats", f: { role: "dog", prevmax: "-20" }, conds: ["Underdogs coming off a loss by 20 or more points, this season and last."] },
    { id: "nba-road-dog-after-loss", initial_found: "2026-12-14", title: "Road underdogs after a loss", market: "ats", f: { venue: "road", role: "dog", prev: "l" }, conds: ["Road underdogs coming off a straight-up loss, this season and last."] },
    { id: "nba-home-fav-b2b", initial_found: "2026-12-14", title: "Home favorites playing on a back to back", market: "ats", f: { venue: "home", role: "fav", rest: "b2b" }, conds: ["Home favorites playing on zero days rest (back to back)."] },
    { id: "nba-road-fav-rest-edge", initial_found: "2026-12-14", title: "Road favorites with a rest edge", market: "ats", f: { venue: "road", role: "fav", rest: "more" }, conds: ["Road favorites with more rest days than the home team."] },
    { id: "nba-home-dog-rest-edge", initial_found: "2026-12-14", title: "Home underdogs with a rest edge", market: "ats", f: { venue: "home", role: "dog", rest: "more" }, conds: ["Home underdogs with more rest days than the visiting team."] },
    { id: "nba-home-dog-after-miss", initial_found: "2026-12-14", title: "Home underdogs after failing to cover", market: "ats", f: { venue: "home", role: "dog", prevats: "n" }, conds: ["Home underdogs coming off an ATS loss in their previous game."] },
    { id: "nba-road-b2b-under", initial_found: "2026-12-14", title: "Games with a road team on a back to back (Under)", market: "under", f: { venue: "road", rest: "b2b" }, conds: ["Games where the road team is playing on zero days rest (back to back)."] },
    { id: "nba-high-total-under", initial_found: "2026-12-14", title: "High totals (238+) going Under", market: "under", f: { tmin: "238" }, conds: ["Games with a posted total of 238 or higher."] },
    { id: "nba-low-total-over", initial_found: "2026-12-14", title: "Low totals (215 or less) going Over", market: "over", f: { tmax: "215" }, conds: ["Games with a posted total of 215 or lower."] },
    { id: "nba-fav-opp-b2b-ml", initial_found: "2026-12-14", title: "Favorites against an opponent on a back to back", market: "ml", f: { role: "fav", rest: "oppb2b" }, conds: ["Favorites facing an opponent on zero days rest (back to back)."] },
    { id: "nba-dog-3-loss-streak", initial_found: "2026-12-14", title: "Underdogs on a 3+ game losing streak", market: "ats", f: { role: "dog", lstk: "3" }, conds: ["Underdogs entering on a losing streak of 3 or more games."] },
    { id: "nba-big-fav-home", initial_found: "2026-12-14", title: "Home big favorites (8 or more)", market: "ats", f: { venue: "home", role: "fav", smax: "-8" }, conds: ["Home teams favored by 8 or more points."] },
    { id: "nba-big-dog-road", initial_found: "2026-12-14", title: "Road big underdogs (8 or more)", market: "ats", f: { venue: "road", role: "dog", smin: "8" }, conds: ["Road teams listed as underdogs of 8 or more points."] },
    { id: "nba-after-over-under", initial_found: "2026-12-14", title: "Teams coming off an Over game (Under)", market: "under", f: { prevou: "o" }, conds: ["Games featuring a team whose previous game went over the closing total."] },
    { id: "nba-fav-1d-rest-after-over", initial_found: "2026-12-14", title: "Favorites on 1 day rest after an Over", market: "ats", f: { role: "fav", rest: "1d", prevou: "o" }, conds: ["Favorites playing on 1 day of rest after their previous game went over."] },
    { id: "nba-dog-after-win-15", initial_found: "2026-12-14", title: "Underdogs after a 15+ point win", market: "ats", f: { role: "dog", prevmin: "15" }, conds: ["Underdogs coming off a straight-up win by 15 or more points."] },
    { id: "nba-dog-after-win-10", initial_found: "2026-12-23", title: "Underdogs after a 10+ point win", market: "ats", f: { role: "dog", prevmin: "10" }, conds: ["Underdogs coming off a straight-up win by 10 or more points, this season and last."] },
  ];

  const registry = loadRegistry(presets);
  const active = [];
  const retired = [];
  const forwardLedger = [];
  const retiredLedger = [];   // graded games of retired trends, so the public list hides no losses

  for (const p of presets) {
    const foundDate = (registry[p.id] && registry[p.id].found_date) || "2026-12-14";
    const foundInt = Number(foundDate.replace(/-/g, ""));
    const totals = p.market === "over" || p.market === "under";
    const seen = new Set();
    let w = 0, l = 0, push = 0, u = 0;
    const byS = {}, curve = [0], upcoming = [], upcomingDetail = [], resList = [];
    const backtestRows = [], forwardRows = [];

    for (let i = 0; i < C.s.length; i++) {
      if (!matchesRow(C, i, p.f)) continue;
      if (C.pf[i] == null) {
        // Bug 2 fix: no line, no active play; hide it.
        if (!hasMarketLine(C, i, p.market)) continue;
        if (!(totals && seen.has(C.gid[i]))) {
          const line = p.market === "over" ? `Over ${C.tl[i]}`
            : p.market === "under" ? `Under ${C.tl[i]}`
            : p.market === "ml" ? `${nick(C.tm[i])} ML (${C.ml[i] > 0 ? "+" : ""}${C.ml[i]})`
            : `${nick(C.tm[i])} ${C.sl[i] > 0 ? "+" : ""}${C.sl[i]}`;
          const where = C.ha[i] === 1 ? "vs" : "at";
          const meta = upcomingMeta.get(C.gid[i]) || {};
          upcoming.push(`${line} ${where} ${nick(C.op[i])}`);
          upcomingDetail.push({
            gid: C.gid[i],
            date: fmtDateInt(C.d[i]),
            team: C.tm[i],
            opp: C.op[i],
            is_home: C.ha[i] === 1,
            market: p.market,
            play: line,
            spread: C.sl[i],
            total: C.tl[i],
            ml: C.ml[i],
            line_read_at: meta.line_read_at || null,
          });
        }
        seen.add(C.gid[i]);
        continue;
      }
      if (totals) { if (seen.has(C.gid[i])) continue; seen.add(C.gid[i]); }
      const g = gradeRow(C, i, p.market);
      if (g == null) continue;
      const uVal = unitsRow(C, i, p.market, g);
      if (g === 1) w++; else if (g === 0) l++; else push++;
      u += uVal;
      curve.push(+u.toFixed(2));
      resList.push(g);
      const s = C.s[i];
      byS[s] = byS[s] || { w: 0, l: 0, u: 0 };
      if (g === 1) byS[s].w++; else if (g === 0) byS[s].l++;
      byS[s].u += uVal;

      const dStr = fmtDateInt(C.d[i]);
      const playTxt = p.market === "over" ? `Over ${C.tl[i]}`
        : p.market === "under" ? `Under ${C.tl[i]}`
        : p.market === "ml" ? `${nick(C.tm[i])} ML`
        : `${nick(C.tm[i])} ${C.sl[i] > 0 ? "+" : ""}${C.sl[i]}`;
      const rowRec = {
        date: dStr,
        gid: C.gid[i],
        trend_id: p.id,
        trend_title: p.title,
        market: p.market,
        matchup: C.ha[i] === 1 ? `${nick(C.op[i])} at ${nick(C.tm[i])}` : `${nick(C.tm[i])} at ${nick(C.op[i])}`,
        play: playTxt,
        score: C.ha[i] === 1 ? `${C.pa[i]}-${C.pf[i]}` : `${C.pf[i]}-${C.pa[i]}`,
        result: g === 1 ? "W" : g === 0 ? "L" : "P",
        units: +uVal.toFixed(2),
        g, u: uVal,
      };
      if (C.d[i] < foundInt) backtestRows.push(rowRec);
      else forwardRows.push(rowRec);
    }

    const decided = w + l;
    const n = decided + push;
    if (decided < 20) continue;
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
    const foundOn = calcSplit(backtestRows);
    const sinceFound = calcSplit(forwardRows);

    const item = {
      id: p.id,
      title: p.title,
      sport: "NBA",
      market: p.market,
      f: p.f,
      conditions: p.conds,
      found_date: foundDate,
      found_on: foundOn,
      since_found: {
        ...sinceFound,
        games: forwardRows.slice(-20).reverse().map(({ g, u: _u, ...rest }) => rest),
      },
      w, l, p: push, n,
      pct: +((100 * w) / decided).toFixed(1),
      units: +u.toFixed(1),
      roi: +((100 * u) / n).toFixed(1),
      seasons,
      seasons_up: seasonsUp,
      last10: `${l10w}-${l10l}-${l10p}`,
      streak: stk ? `${sv === 1 ? "W" : "L"}${stk}` : "None",
      curve: curve.length > 80 ? curve.filter((_, idx) => idx === 0 || idx === curve.length - 1 || idx % Math.ceil(curve.length / 80) === 0) : curve,
      upcoming,
      upcoming_detail: upcomingDetail,
    };

    // Noise cut & retirement rules (handoff Section 3):
    // Show in active grid only if >= 30 decided games, positive in both seasons, overall positive ROI,
    // and since-found record is not losing after 15+ forward games.
    let retireReason = "";
    if (decided < 30) retireReason = `Sample under 30 games (${decided} decided)`;
    else if (seasons < 2 || seasonsUp < 2) retireReason = `Did not hold positive in both seasons (${seasonsUp}/${seasons} seasons up)`;
    else if (item.roi <= 0) retireReason = `Overall record is negative (${item.units}u, ${item.roi}% ROI)`;
    else if (sinceFound.decided >= 15 && sinceFound.units < 0) retireReason = `Losing since found (${sinceFound.w}-${sinceFound.l}, ${sinceFound.units}u on ${sinceFound.decided} forward games)`;

    if (retireReason) {
      retired.push({ ...item, retire_reason: retireReason });
      for (const { g, u: _u, ...cleanRow } of forwardRows) retiredLedger.push(cleanRow);
    } else {
      active.push(item);
      for (const fr of forwardRows) {
        const { g, u: _u, ...cleanRow } = fr;
        forwardLedger.push(cleanRow);
      }
    }
  }

  // Rank active trends by forward (since_found) performance first, not backtest ROI.
  const rankScore = (x) => {
    const sf = x.since_found || {};
    const sfScore = (sf.decided > 0 ? sf.units * 3 + (sf.pct - 50) * 0.25 : 0);
    return sfScore + x.roi * 0.15;
  };
  active.sort((a, b) => rankScore(b) - rankScore(a));
  retired.sort((a, b) => (b.since_found.units || 0) - (a.since_found.units || 0));
  forwardLedger.sort((a, b) => b.date.localeCompare(a.date) || a.trend_title.localeCompare(b.trend_title));

  retiredLedger.sort((a, b) => b.date.localeCompare(a.date) || a.trend_title.localeCompare(b.trend_title));

  return { active, retired, forwardLedger, retiredLedger };
}

function buildTonightSpots(activeTrends, upcomingMeta) {
  // Collect all active trend fits per upcoming game from the SINGLE line read in upcomingMeta.
  const byGame = new Map();
  for (const tr of activeTrends) {
    for (const u of tr.upcoming_detail || []) {
      const meta = upcomingMeta.get(u.gid);
      if (!meta) continue;
      if (!byGame.has(u.gid)) byGame.set(u.gid, { meta, side: [], total: [] });
      const entry = byGame.get(u.gid);
      const mGroup = (u.market === "over" || u.market === "under") ? "total" : "side";
      entry[mGroup].push({
        trend_id: tr.id,
        trend_title: tr.title,
        market: u.market,
        team: u.team,
        opp: u.opp,
        is_home: u.is_home,
        play: u.play,
        spread: u.spread,
        total: u.total,
        ml: u.ml,
        since_found: { w: tr.since_found.w, l: tr.since_found.l, units: tr.since_found.units, pct: tr.since_found.pct },
        found_on: { w: tr.found_on.w, l: tr.found_on.l, units: tr.found_on.units, pct: tr.found_on.pct },
        url: trendHashUrl(tr.market, tr.f),
      });
    }
  }

  const fmtLeoSpread = (meta) => {
    if (meta.leo_home_margin == null) return null;
    const m = Math.round(meta.leo_home_margin * 2) / 2;
    if (m === 0) return "Even";
    return m > 0 ? `${nick(meta.home)} -${m}` : `${nick(meta.away)} -${Math.abs(m)}`;
  };

  const evalSpotGroup = (meta, spots, group) => {
    if (!spots.length) return null;
    // Bug 4 fix: net opposing sides per game & market
    if (group === "side") {
      const teams = [...new Set(spots.map(s => s.team))];
      if (teams.length > 1) {
        return {
          group: "side",
          split: true,
          play: "Trends split: no play",
          leo_number: fmtLeoSpread(meta),
          agree: "split",
          spots,
        };
      }
      const top = spots[0]; // already ordered by since_found rank
      let agree = "neutral";
      if (meta.leo_home_margin != null && top.market === "ats" && top.spread != null) {
        const teamMargin = top.is_home ? meta.leo_home_margin : -meta.leo_home_margin;
        const coverDiff = teamMargin + top.spread;
        agree = coverDiff > 0.25 ? "agree" : coverDiff < -0.25 ? "disagree" : "neutral";
      } else if (meta.leo_p_home != null && top.market === "ml") {
        const leoFavHome = meta.leo_p_home >= 0.5;
        agree = (leoFavHome === top.is_home) ? "agree" : "disagree";
      }
      return {
        group: "side",
        split: false,
        play: top.play,
        trend_id: top.trend_id,
        trend_title: top.trend_title,
        since_found: top.since_found,
        found_on: top.found_on,
        leo_number: fmtLeoSpread(meta),
        agree,
        spot_count: spots.length,
        spots,
      };
    } else {
      const sides = [...new Set(spots.map(s => s.market))];
      if (sides.length > 1) {
        return {
          group: "total",
          split: true,
          play: "Trends split: no play",
          leo_number: meta.leo_total != null ? `${meta.leo_total}` : null,
          agree: "split",
          spots,
        };
      }
      const top = spots[0];
      let agree = "neutral";
      if (meta.leo_total != null && top.total != null) {
        const diff = meta.leo_total - top.total;
        if (top.market === "over") agree = diff > 0.5 ? "agree" : diff < -0.5 ? "disagree" : "neutral";
        else agree = diff < -0.5 ? "agree" : diff > 0.5 ? "disagree" : "neutral";
      }
      return {
        group: "total",
        split: false,
        play: top.play,
        trend_id: top.trend_id,
        trend_title: top.trend_title,
        since_found: top.since_found,
        found_on: top.found_on,
        leo_number: meta.leo_total != null ? `${meta.leo_total}` : null,
        agree,
        spot_count: spots.length,
        spots,
      };
    }
  };

  const out = [];
  for (const { meta, side, total } of byGame.values()) {
    const sideRes = evalSpotGroup(meta, side, "side");
    const totalRes = evalSpotGroup(meta, total, "total");
    if (!sideRes && !totalRes) continue;
    out.push({
      gid: meta.gid,
      date: meta.date,
      tip_utc: meta.tip_utc,
      away: meta.away,
      home: meta.home,
      matchup: `${nick(meta.away)} at ${nick(meta.home)}`,
      line_read_at: meta.line_read_at,
      market_spread: meta.home_spread != null ? (meta.home_spread === 0 ? "Even" : meta.home_spread < 0 ? `${nick(meta.home)} ${meta.home_spread}` : `${nick(meta.away)} -${meta.home_spread}`) : null,
      market_total: meta.total,
      leo_spread: fmtLeoSpread(meta),
      leo_total: meta.leo_total,
      side: sideRes,
      total: totalRes,
    });
  }
  // Sort by date then tip_utc then agree_with_leo
  out.sort((a, b) => a.date.localeCompare(b.date) || String(a.tip_utc || "").localeCompare(String(b.tip_utc || "")));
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
    if (market === "over") return `Over ${C.tl[i]}`;
    if (market === "under") return `Under ${C.tl[i]}`;
    if (market === "ml") return `${tm} ML`;
    return `${tm} ${C.sl[i] > 0 ? "+" : ""}${C.sl[i]}`;
  };

  for (let i = 0; i < C.s.length; i++) {
    if (C.pf[i] != null) continue; // upcoming only
    const gid = C.gid[i];
    if (!byGame[gid]) byGame[gid] = [];
    const tm = C.tm[i];
    const tmNick = nick(tm);
    const venue = C.ha[i] === 1 ? "home" : "road";
    const venueTxt = venue === "home" ? "at home" : "on the road";

    // 1) Active library presets fitting this game (strictly requiring posted market line)
    for (const p of library) {
      if (!hasMarketLine(C, i, p.market)) continue;
      if (!matchesRow(C, i, p.f)) continue;
      if (p.w + p.l < 30 || p.pct < 51.5) continue;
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
        since_found: p.since_found ? { w: p.since_found.w, l: p.since_found.l, units: p.since_found.units } : null,
        scope: "league",
        url: trendHashUrl(p.market, p.f),
      });
    }

    // 2) Clean per-team venue & recent situational trends (strictly requiring posted market line)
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
        if (!hasMarketLine(C, i, m)) continue;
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
    // Bug 4 fix: drop conflicting opposing ATS sides or Over+Under on the same game
    const atsTeams = new Set(dedup.filter(x => x.market === "ats").map(x => x.team));
    const ouSides = new Set(dedup.filter(x => x.market === "over" || x.market === "under").map(x => x.market));
    const clean = dedup.filter(x => {
      if (x.market === "ats" && atsTeams.size > 1) return false;
      if ((x.market === "over" || x.market === "under") && ouSides.size > 1) return false;
      return true;
    });
    const picked = clean.slice(0, 6);
    if (picked.length) out[gid] = picked;
  }
  return out;
}

function main() {
  const { games, upcomingMeta } = loadAllGames();
  const cols = buildColumns(games);
  const seasons = [...new Set(games.map(g => g.season))].sort((a, b) => a - b);
  const { active, retired, forwardLedger, retiredLedger } = buildLibrary(cols, upcomingMeta);
  const tonightSpots = buildTonightSpots(active, upcomingMeta);
  const gameTrends = buildGameTrends(cols, active);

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
    min_games: 30,
    note: "Ranked by honest forward record since each trend was found. Only trends with 30+ games that held in both seasons stay active; misses and retired trends stay public.",
    tonight_spots: tonightSpots,
    trends: active,
    retired,
    forward_ledger: forwardLedger,
    retired_ledger: retiredLedger,
  };
  fs.writeFileSync(path.join(OUT_DIR, "nba-library.json"), JSON.stringify(libDoc, null, 2) + "\n");

  const gameTrendsDoc = {
    sport: "NBA",
    updated_at: nowIso,
    note: "Historical NBA library and team situational trends (2025-26 to 2026-27) that fit each upcoming game with a posted line, conflict-netted per game and market.",
    games: gameTrends,
  };
  fs.writeFileSync(path.join(OUT_DIR, "nba-game-trends.json"), JSON.stringify(gameTrendsDoc, null, 2) + "\n");

  console.log(`NBA Trends built: ${games.length} games, ${active.length} active trends (${retired.length} retired), ${tonightSpots.length} tonight game spots, ${forwardLedger.length} forward-graded rows.`);
}

if (require.main === module) main();
module.exports = { matchesRow, TEAM_NAMES, nick, normTeam };   // the shared trends page uses the same rules (Lynold, 2026-12-27)
