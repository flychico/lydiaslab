#!/usr/bin/env node
/*
 * Leo Trends, NFL data builder (Lynold, 2026-12-14: "build out the foundation for us to build and start building").
 *
 * Reads nflverse games.csv (1999 to now: scores, closing spread, moneylines, total, rest, roof,
 * surface, weather, referee, coaches, starting QBs) and writes one compact file the trends
 * explorer runs on in the browser:
 *
 *   data/trends/nfl-games.json   two rows per game, one from each team's side, stored by column
 *   data/trends/nfl-library.json pre-built trends (searched over the last 10 seasons) and which
 *                                upcoming games match them
 *
 * Lines here are only used to grade what happened in the past. They are never a Leo model
 * input, and nothing in this file changes a Leo call. Trends are past results, not predictions.
 *
 * Usage: node scripts/build-trends-nfl.js [--csv=path/to/games.csv]
 */
"use strict";
const fs = require("fs");
const path = require("path");
const https = require("https");

const ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(ROOT, "data/trends");
const FEED = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv";
const FIRST_SEASON = 2000;

// Old codes folded into today's franchise so "Raiders" covers Oakland and Las Vegas.
const FRANCHISE = { OAK: "LV", SD: "LAC", STL: "LA" };
const ROOF = { outdoors: 0, dome: 1, closed: 2, open: 3 };
const TURF = (s) => (s === "grass" || s === "grass ") ? 0 : (s ? 1 : null);

function fetchText(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return resolve(fetchText(res.headers.location));
      if (res.statusCode !== 200) return reject(new Error("HTTP " + res.statusCode + " for " + url));
      let b = ""; res.setEncoding("utf8"); res.on("data", (c) => (b += c)); res.on("end", () => resolve(b));
    }).on("error", reject);
  });
}

function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift();
  return rows.filter((r) => r.length > 3).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const num = (v) => (v === "" || v == null || v === "NA" ? null : Number(v));

function primetime(g) {
  const t = String(g.gametime || "");
  const hh = +t.split(":")[0];
  return (g.weekday === "Monday" || g.weekday === "Thursday" || (hh >= 19)) ? 1 : 0;
}

async function main() {
  const arg = process.argv.find((a) => a.startsWith("--csv="));
  const text = arg ? fs.readFileSync(arg.slice(6), "utf8") : await fetchText(FEED);
  const games = parseCsv(text)
    .filter((g) => +g.season >= FIRST_SEASON)
    .sort((a, b) => (a.gameday + a.gametime).localeCompare(b.gameday + b.gametime));

  const dict = { ref: [], qb: [], coach: [] };
  const idx = (k, v) => { if (!v) return null; let i = dict[k].indexOf(v); if (i < 0) { dict[k].push(v); i = dict[k].length - 1; } return i; };

  // Running state per franchise and season, so every row knows what came before it.
  const state = {};
  const st = (team, season) => {
    const k = team + season;
    if (!state[k]) state[k] = { w: 0, l: 0, t: 0, aw: 0, al: 0, ap: 0, ov: 0, un: 0, last: null, streak: 0, atsStreak: 0, games: 0 };
    return state[k];
  };

  const C = {
    gid: [], s: [], w: [], post: [], d: [], wd: [], pt: [], tm: [], op: [], ha: [], pf: [], pa: [],
    sl: [], ml: [], tl: [], rst: [], ors: [], dv: [], rf: [], tf: [], tp: [], wn: [], ref: [], qb: [], co: [],
    pW: [], pA: [], pM: [], pH: [], pO: [], stk: [], astk: [], wp: [], ap: [], gp: [], oW: [], oA: [], owp: [], ofav: []
  };
  const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const upcoming = [];

  for (const g of games) {
    const season = +g.season;
    const home = FRANCHISE[g.home_team] || g.home_team;
    const away = FRANCHISE[g.away_team] || g.away_team;
    const hs = num(g.home_score), as = num(g.away_score);
    const spreadHome = num(g.spread_line); // nflverse: positive = home favored by that many
    const final = hs != null && as != null;
    const neutral = g.location === "Neutral";
    const sides = [
      { tm: home, op: away, ha: neutral ? 2 : 1, pf: hs, pa: as, sl: spreadHome == null ? null : -spreadHome, ml: num(g.home_moneyline), rst: num(g.home_rest), ors: num(g.away_rest), qb: g.home_qb_name, co: g.home_coach },
      { tm: away, op: home, ha: neutral ? 2 : 0, pf: as, pa: hs, sl: spreadHome == null ? null : spreadHome, ml: num(g.away_moneyline), rst: num(g.away_rest), ors: num(g.home_rest), qb: g.away_qb_name, co: g.away_coach }
    ];
    const before = sides.map((x) => {
      const S = st(x.tm, season);
      return {
        pW: S.last ? S.last.res : null, pA: S.last ? S.last.ats : null, pM: S.last ? S.last.margin : null, pH: S.last ? S.last.home : null, pO: S.last ? S.last.ou : null,
        stk: S.streak, astk: S.atsStreak, gp: S.games,
        wp: S.games ? Math.round(100 * (S.w + S.t / 2) / S.games) : null,
        ap: (S.aw + S.al) ? Math.round(100 * S.aw / (S.aw + S.al)) : null
      };
    });

    if (!final) {
      if (spreadHome != null && season === +games[games.length - 1].season) {
        upcoming.push({ gid: g.game_id, week: +g.week, date: g.gameday, time: g.gametime, home, away, spread_home: -spreadHome, total: num(g.total_line), home_ml: num(g.home_moneyline), away_ml: num(g.away_moneyline), div: +g.div_game || 0, home_rest: num(g.home_rest), away_rest: num(g.away_rest) });
      }
      // Upcoming rows still go in the file (with no score) so the explorer can show today's matches.
    }

    sides.forEach((x, i) => {
      const b = before[i], o = before[1 - i];
      C.gid.push(g.game_id); C.s.push(season); C.w.push(+g.week); C.post.push(g.game_type === "REG" ? 0 : 1);
      C.d.push(+g.gameday.replace(/-/g, "")); C.wd.push(WD.indexOf(g.weekday)); C.pt.push(primetime(g));
      C.tm.push(x.tm); C.op.push(x.op); C.ha.push(x.ha); C.pf.push(x.pf); C.pa.push(x.pa);
      C.sl.push(x.sl); C.ml.push(x.ml); C.tl.push(num(g.total_line)); C.rst.push(x.rst); C.ors.push(x.ors);
      C.dv.push(+g.div_game || 0); C.rf.push(ROOF[g.roof] != null ? ROOF[g.roof] : null); C.tf.push(TURF(g.surface));
      C.tp.push(num(g.temp)); C.wn.push(num(g.wind)); C.ref.push(idx("ref", g.referee)); C.qb.push(idx("qb", x.qb)); C.co.push(idx("coach", x.co));
      C.pW.push(b.pW); C.pA.push(b.pA); C.pM.push(b.pM); C.pH.push(b.pH); C.pO.push(b.pO); C.stk.push(b.stk); C.astk.push(b.astk);
      C.wp.push(b.wp); C.ap.push(b.ap); C.gp.push(b.gp); C.oW.push(o.pW); C.oA.push(o.pA); C.owp.push(o.wp);
      C.ofav.push(null);
    });

    if (final) {
      sides.forEach((x) => {
        const S = st(x.tm, season);
        const m = x.pf - x.pa;
        const res = m > 0 ? 1 : m < 0 ? 0 : 0.5;
        const atsM = x.sl == null ? null : m + x.sl;
        const ats = atsM == null ? null : atsM > 0 ? 1 : atsM < 0 ? 0 : 0.5;
        const tl = num(g.total_line);
        const ou = tl == null ? null : (hs + as > tl ? 1 : hs + as < tl ? 0 : 0.5);
        S.games++; if (res === 1) S.w++; else if (res === 0) S.l++; else S.t++;
        if (ats === 1) S.aw++; else if (ats === 0) S.al++; else if (ats === 0.5) S.ap++;
        S.streak = res === 1 ? (S.streak > 0 ? S.streak + 1 : 1) : res === 0 ? (S.streak < 0 ? S.streak - 1 : -1) : 0;
        S.atsStreak = ats === 1 ? (S.atsStreak > 0 ? S.atsStreak + 1 : 1) : ats === 0 ? (S.atsStreak < 0 ? S.atsStreak - 1 : -1) : S.atsStreak;
        S.last = { res, ats, margin: m, home: x.ha === 1 ? 1 : 0, ou };
      });
    }
  }
  delete C.ofav;

  const n = C.s.length;
  const out = {
    source: "nflverse games.csv (github.com/nflverse/nfldata), closing lines as published there",
    updated_at: new Date().toISOString(),
    first_season: FIRST_SEASON,
    last_season: +games[games.length - 1].season,
    rows: n,
    note: "Two rows per game, one from each team's side. sl is that team's spread (negative = favored). Upcoming games have null pf/pa.",
    dict,
    cols: C
  };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, "nfl-games.json"), JSON.stringify(out));

  // ---------- Pre-built trend library ----------
  const lastSeason = out.last_season;
  const from = lastSeason - 9;
  const rowsIdx = [];
  for (let i = 0; i < n; i++) if (C.s[i] >= from && C.pf[i] != null && C.sl[i] != null && C.post[i] === 0) rowsIdx.push(i);

  const venue = [["home", (i) => C.ha[i] === 1], ["road", (i) => C.ha[i] === 0]];
  const role = [["favorites", (i) => C.sl[i] < 0], ["underdogs", (i) => C.sl[i] > 0], ["small favorites (1 to 3)", (i) => C.sl[i] <= -1 && C.sl[i] >= -3], ["big favorites (7 or more)", (i) => C.sl[i] <= -7], ["small underdogs (1 to 3)", (i) => C.sl[i] >= 1 && C.sl[i] <= 3], ["big underdogs (7 or more)", (i) => C.sl[i] >= 7]];
  const situ = [
    ["", () => true],
    ["after a loss", (i) => C.pW[i] === 0], ["after a win", (i) => C.pW[i] === 1],
    ["after a loss by 14 or more", (i) => C.pM[i] != null && C.pM[i] <= -14], ["after a win by 14 or more", (i) => C.pM[i] != null && C.pM[i] >= 14],
    ["after failing to cover", (i) => C.pA[i] === 0], ["after covering", (i) => C.pA[i] === 1],
    ["off a bye", (i) => C.rst[i] != null && C.rst[i] >= 13], ["on short rest", (i) => C.rst[i] != null && C.rst[i] <= 5],
    ["in division games", (i) => C.dv[i] === 1], ["outside the division", (i) => C.dv[i] === 0],
    ["in prime time", (i) => C.pt[i] === 1], ["on a 3 game losing streak or worse", (i) => C.stk[i] <= -3],
    ["with more rest than the opponent", (i) => C.rst[i] != null && C.ors[i] != null && C.rst[i] > C.ors[i]],
    ["in December or January", (i) => (C.d[i] % 10000) >= 1201 || (C.d[i] % 10000) < 200]
  ];
  const wilson = (w, nn) => { if (!nn) return 0; const z = 1.96, p = w / nn; return (p + z * z / (2 * nn) - z * Math.sqrt(p * (1 - p) / nn + z * z / (4 * nn * nn))) / (1 + z * z / nn); };
  const lib = [];
  for (const [vn, vf] of venue) for (const [rn, rf] of role) for (const [sn, sf] of situ) {
    let w = 0, l = 0, p = 0, ow = 0, ol = 0, ml = 0, mlN = 0;
    const seasons = {};
    for (const i of rowsIdx) {
      if (!vf(i) || !rf(i) || !sf(i)) continue;
      const atsM = C.pf[i] - C.pa[i] + C.sl[i];
      if (atsM > 0) w++; else if (atsM < 0) l++; else p++;
      const s = C.s[i]; seasons[s] = seasons[s] || [0, 0]; if (atsM > 0) seasons[s][0]++; else if (atsM < 0) seasons[s][1]++;
    }
    const nn = w + l;
    if (nn < 60) continue;
    const pct = w / nn;
    const units = w * (100 / 110) - l;
    const posSeasons = Object.values(seasons).filter((x) => x[0] > x[1]).length;
    lib.push({
      id: [vn, rn, sn].join("|"),
      title: (vn === "home" ? "Home " : "Road ") + rn + (sn ? " " + sn : ""),
      market: "spread", w, l, p, pct: Math.round(1000 * pct) / 10, units: Math.round(units * 10) / 10,
      roi: Math.round(1000 * units / (nn + p)) / 10, seasons_up: posSeasons, seasons: Object.keys(seasons).length,
      low: Math.round(1000 * wilson(w, nn)) / 10,
      q: { venue: vn, role: rn, situation: sn }
    });
  }
  // Both directions are interesting: a side that keeps failing is a trend for the other side.
  lib.sort((a, b) => Math.abs(b.pct - 50) * Math.sqrt(b.w + b.l) - Math.abs(a.pct - 50) * Math.sqrt(a.w + a.l));
  const top = lib.slice(0, 40);

  // Which upcoming games fit each top trend.
  const upRows = [];
  for (let i = 0; i < n; i++) if (C.pf[i] == null && C.sl[i] != null && C.s[i] === lastSeason) upRows.push(i);
  const findFns = (q) => [venue.find((v) => v[0] === q.venue)[1], role.find((r) => r[0] === q.role)[1], situ.find((s) => s[0] === q.situation)[1]];
  for (const t of top) {
    const [a, b, c] = findFns(t.q);
    t.upcoming = upRows.filter((i) => a(i) && b(i) && c(i)).map((i) => ({ gid: C.gid[i], team: C.tm[i], opp: C.op[i], spread: C.sl[i], date: String(C.d[i]) }));
  }
  fs.writeFileSync(path.join(OUT_DIR, "nfl-library.json"), JSON.stringify({
    updated_at: out.updated_at, window: from + " to " + lastSeason + " regular seasons", min_games: 60,
    note: "Searched over " + lib.length + " combinations; with that many tries some records this far from 50% happen by luck. Past results, not predictions.",
    searched: lib.length, trends: top, upcoming_games: upcoming
  }, null, 0));
  console.log("nfl-games.json rows", n, "seasons", FIRST_SEASON, "to", lastSeason, "| library", top.length, "of", lib.length, "| upcoming", upcoming.length);
}

main().catch((e) => { console.error(e); process.exit(1); });
