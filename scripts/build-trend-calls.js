#!/usr/bin/env node
/**
 * Leo Official Trend Calls — Separate Public Ledger (Lynold, 2026-12-15, Option 2).
 *
 * Tracks the Nightly Trend Hunter's #1 active spotlight trend per sport (NFL & NBA;
 * MLB offseason-guarded until Opening Day 2027) as a SEPARATE public "Official Trend Calls"
 * ledger — NEVER blended into Leo's statistical model ML/Spread/Prop record.
 *
 * Rules (locked effective 2026-12-15):
 *   - Locks at most 1 Official Trend Call per sport per game-date from daily-spotlight-{nba,nfl}.json.
 *   - Freezes the market, side, team/game, and posted line pre-game in data/trends/calls/locks.json
 *     (never rewrites a locked line once saved).
 *   - Grades flat 1u at -110 (+0.909u W / -1.000u L / 0u P) for ATS/Over/Under (closing ML for ML)
 *     against final scores in data/trends/{nba,nfl}-games.json and data/nba/results-ledger.csv.
 *
 * Writes:
 *   data/trends/calls/locks.json
 *   data/trends/calls/record.json
 *   data/trends/calls/bets.csv
 *
 * Runs automatically in trends-refresh.yml, nba-grade.yml, and nfl-grade-results.yml.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const TRENDS_DIR = path.join(ROOT, "data/trends");
const OUT_DIR = path.join(TRENDS_DIR, "calls");
const FROM = "2026-12-15";
const WIN_PAYOUT = 100 / 110;

function readJson(p, fb = null) {
  try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fb; }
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
function intToIso(d) {
  const s = String(d || "");
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : s;
}

/**
 * Look up exact line & score for (gid, team) from data/trends/<sport>-games.json.
 */
function buildGameIndex(sport) {
  const D = readJson(path.join(TRENDS_DIR, `${sport}-games.json`));
  const byGidTeam = new Map();
  if (D && D.cols) {
    const C = D.cols;
    for (let i = 0; i < C.s.length; i++) {
      byGidTeam.set(`${C.gid[i]}|${C.tm[i]}`, {
        gid: String(C.gid[i]),
        date: intToIso(C.d[i]),
        team: C.tm[i],
        opp: C.op[i],
        ha: C.ha[i],
        pf: C.pf[i],
        pa: C.pa[i],
        sl: C.sl[i],
        ml: C.ml[i],
        tl: C.tl[i]
      });
    }
  }
  // Enrich NBA finals from results-ledger.csv if trends file hasn't refreshed yet
  if (sport === "nba") {
    for (const r of readCsv(path.join(ROOT, "data/nba/results-ledger.csv"))) {
      if (!r.game_id || r.home_score === "" || r.away_score === "") continue;
      const hs = Number(r.home_score), as = Number(r.away_score);
      if (!Number.isFinite(hs) || !Number.isFinite(as)) continue;
      const kh = `${r.game_id}|${r.home}`, ka = `${r.game_id}|${r.away}`;
      const eh = byGidTeam.get(kh);
      if (eh && eh.pf == null) { eh.pf = hs; eh.pa = as; }
      const ea = byGidTeam.get(ka);
      if (ea && ea.pf == null) { ea.pf = as; ea.pa = hs; }
    }
  }
  // Enrich NFL finals from nfl-results-log.csv so Trend Calls grade immediately after NFL finals
  if (sport === "nfl") {
    for (const r of readCsv(path.join(ROOT, "data/nfl/nfl-results-log.csv"))) {
      if (!r.game_id || r.home_score === "" || r.away_score === "") continue;
      const hs = Number(r.home_score), as = Number(r.away_score);
      if (!Number.isFinite(hs) || !Number.isFinite(as)) continue;
      const kh = `${r.game_id}|${r.home}`, ka = `${r.game_id}|${r.away}`;
      const eh = byGidTeam.get(kh);
      if (eh && eh.pf == null) { eh.pf = hs; eh.pa = as; }
      const ea = byGidTeam.get(ka);
      if (ea && ea.pf == null) { ea.pf = as; ea.pa = hs; }
    }
  }
  return byGidTeam;
}

/**
 * Pull the LIVE sportsbook line at lock time so we never freeze a stale overnight
 * number from data/trends/<sport>-games.json when picks-<date>.json has already moved.
 */
function liveMarketLine(sport, gameDate, gid, team, ha, market) {
  const gIdStr = String(gid);
  if (sport === "nba") {
    const candidates = [
      path.join(ROOT, `data/nba/picks-${gameDate}.json`),
      path.join(ROOT, "data/nba/picks-today.json")
    ];
    for (const f of candidates) {
      const d = readJson(f);
      if (!d || !Array.isArray(d.games)) continue;
      if (d.date && d.date !== gameDate) continue;
      const g = d.games.find(x => String(x.game_id) === gIdStr);
      if (!g || !g.market) continue;
      const m = g.market;
      const isHome = ha === "H" || ha === 1 || ha === "1" || g.home === team || g.home_abbr === team;
      const ml = isHome ? m.home_ml : m.away_ml;
      const tipUtc = g.tip_utc || null;
      if ((market === "over" || market === "under") && Number.isFinite(Number(m.total))) {
        return { line: Number(m.total), ml: Number.isFinite(Number(ml)) ? Number(ml) : null, startUtc: tipUtc, source: path.basename(f) };
      }
      if (market === "ats" && Number.isFinite(Number(m.home_spread))) {
        const sp = isHome ? Number(m.home_spread) : -Number(m.home_spread);
        return { line: sp, ml: Number.isFinite(Number(ml)) ? Number(ml) : null, startUtc: tipUtc, source: path.basename(f) };
      }
      if (market === "ml" && Number.isFinite(Number(ml))) {
        return { line: Number(ml), ml: Number(ml), startUtc: tipUtc, source: path.basename(f) };
      }
    }
  }
  if (sport === "nfl") {
    const candidates = [
      path.join(ROOT, `data/nfl/picks-${gameDate}.json`),
      path.join(ROOT, "data/nfl/picks-today.json")
    ];
    for (const f of candidates) {
      const d = readJson(f);
      const arr = Array.isArray(d) ? d : (d && Array.isArray(d.games) ? d.games : []);
      const g = arr.find(x => String(x.game_id) === gIdStr || (x.date === gameDate && (x.home === team || x.away === team)));
      if (!g) continue;
      const isHome = ha === "H" || ha === 1 || ha === "1" || g.home === team;
      const ml = isHome ? (g.home_moneyline ?? g.home_ml) : (g.away_moneyline ?? g.away_ml);
      const kickUtc = g.kickoff_utc || g.kickoff || null;
      if ((market === "over" || market === "under") && Number.isFinite(Number(g.total_line))) {
        return { line: Number(g.total_line), ml: Number.isFinite(Number(ml)) ? Number(ml) : null, startUtc: kickUtc, source: path.basename(f) };
      }
      if (market === "ats" && Number.isFinite(Number(g.spread_line))) {
        // NFL picks spread_line is positive when home is favored -> home line is -spread_line, away line is +spread_line
        const sp = isHome ? -Number(g.spread_line) : Number(g.spread_line);
        return { line: sp, ml: Number.isFinite(Number(ml)) ? Number(ml) : null, startUtc: kickUtc, source: path.basename(f) };
      }
      if (market === "ml" && Number.isFinite(Number(ml))) {
        return { line: Number(ml), ml: Number(ml), startUtc: kickUtc, source: path.basename(f) };
      }
    }
  }
  return null;
}

function formatLiveLabel(baseLabel, market, line) {
  const s = String(baseLabel || "");
  if (!Number.isFinite(Number(line))) return s;
  const n = Number(line);
  if (market === "over") return s.replace(/^Over\s+[-\d.]+/i, `Over ${n}`);
  if (market === "under") return s.replace(/^Under\s+[-\d.]+/i, `Under ${n}`);
  if (market === "ats") {
    const fmt = n > 0 ? `+${n}` : `${n}`;
    return s.replace(/\s[+-]?\d+(?:\.\d+)?(?=\s+vs|\s+at|\s+\()/, ` ${fmt}`);
  }
  return s;
}

/**
 * Evaluate today's assigned NBA referee crews for Option A conflict warnings.
 * Never vetoes or alters Trend Call locking — purely flags opposing ref crews.
 */
function buildNbaRefConflictMap() {
  const refDoc = readJson(path.join(ROOT, "data/nba/referees.json"));
  const out = new Map();
  const games = (refDoc && refDoc.today && Array.isArray(refDoc.today.games)) ? refDoc.today.games : [];
  for (const g of games) {
    const cs = g.crew_stats || {};
    const ch = g.chief_stats || {};
    let ouSide = null, ouWhy = [];
    if (cs.whistle_tier === "hot") { ouSide = "over"; ouWhy.push(`Hot Whistle (${cs.avg_fouls} fls/g, ${cs.avg_fta} FTA/g)`); }
    else if (cs.whistle_tier === "cold") { ouSide = "under"; ouWhy.push(`Let 'Em Play (${cs.avg_fouls} fls/g, ${cs.avg_fta} FTA/g)`); }
    if (g.ou_lean === "over" || (cs.avg_over_pct != null && cs.avg_over_pct >= 0.54)) {
      if (!ouSide) ouSide = "over";
      if (ouSide === "over") ouWhy.push(`Crew Over ${(cs.avg_over_pct * 100).toFixed(1)}%`);
    } else if (g.ou_lean === "under" || (cs.avg_over_pct != null && cs.avg_over_pct <= 0.46)) {
      if (!ouSide) ouSide = "under";
      if (ouSide === "under") ouWhy.push(`Crew Under ${((1 - cs.avg_over_pct) * 100).toFixed(1)}%`);
    }
    let atsSide = null, atsWhy = [];
    if (g.lean === "home" || (cs.avg_home_ats_pct != null && cs.avg_home_ats_pct >= 0.54)) {
      atsSide = "home";
      atsWhy.push(`Home ATS ${(cs.avg_home_ats_pct * 100).toFixed(1)}%`);
    } else if (g.lean === "away" || (cs.avg_home_ats_pct != null && cs.avg_home_ats_pct <= 0.46)) {
      atsSide = "away";
      atsWhy.push(`Road ATS ${((1 - cs.avg_home_ats_pct) * 100).toFixed(1)}%`);
    } else if (ch.lean === "home" || ch.lean === "away") {
      atsSide = ch.lean;
      atsWhy.push(`Crew Chief ${g.crew_chief} leans ${ch.lean}`);
    }
    out.set(String(g.game_id), {
      date: g.date,
      away: g.away,
      home: g.home,
      crew_chief: g.crew_chief || "",
      ouSide,
      ouWhy: ouWhy.join(" · "),
      atsSide,
      atsWhy: atsWhy.join(" · ")
    });
  }
  return out;
}

function detectRefConflict(call, refMap) {
  if (!call || call.sport !== "nba" || call.status !== "pending") return null;
  const r = refMap.get(String(call.gid));
  if (!r) return null;
  if (call.market === "under" && r.ouSide === "over") {
    return {
      side: "over",
      crew_chief: r.crew_chief,
      summary: `Ref crew (${r.crew_chief}) leans OVER — ${r.ouWhy}`
    };
  }
  if (call.market === "over" && r.ouSide === "under") {
    return {
      side: "under",
      crew_chief: r.crew_chief,
      summary: `Ref crew (${r.crew_chief}) leans UNDER — ${r.ouWhy}`
    };
  }
  if (call.market === "ats" && r.atsSide) {
    const teamIsHome = call.team === r.home;
    const teamIsAway = call.team === r.away;
    if ((teamIsHome && r.atsSide === "away") || (teamIsAway && r.atsSide === "home")) {
      const oppLabel = r.atsSide === "home" ? `${r.home} (Home)` : `${r.away} (Away)`;
      return {
        side: r.atsSide,
        crew_chief: r.crew_chief,
        summary: `Ref crew (${r.crew_chief}) favors ${oppLabel} — ${r.atsWhy}`
      };
    }
  }
  return null;
}

function gradeCall(lock, row) {
  if (!row || row.pf == null || row.pa == null) {
    return { ...lock, status: "pending", team_score: null, opp_score: null, result: "", units: null };
  }
  const pf = Number(row.pf), pa = Number(row.pa);
  if (!Number.isFinite(pf) || !Number.isFinite(pa)) {
    return { ...lock, status: "pending", team_score: null, opp_score: null, result: "", units: null };
  }
  let res = "P";
  const m = lock.market;
  if (m === "ats") {
    const d = (pf - pa) + Number(lock.line);
    res = d > 0 ? "W" : d < 0 ? "L" : "P";
  } else if (m === "over") {
    const d = (pf + pa) - Number(lock.line);
    res = d > 0 ? "W" : d < 0 ? "L" : "P";
  } else if (m === "under") {
    const d = Number(lock.line) - (pf + pa);
    res = d > 0 ? "W" : d < 0 ? "L" : "P";
  } else if (m === "ml") {
    res = pf > pa ? "W" : pf < pa ? "L" : "P";
  }
  let units = 0;
  if (res === "L") units = -1;
  else if (res === "W") {
    if (m === "ml" && Number.isFinite(Number(lock.ml))) {
      const ml = Number(lock.ml);
      units = ml > 0 ? ml / 100 : 100 / -ml;
    } else {
      units = WIN_PAYOUT;
    }
  }
  return {
    ...lock,
    status: "graded",
    team_score: pf,
    opp_score: pa,
    result: res,
    units: +units.toFixed(3)
  };
}

function summarize(list) {
  const graded = list.filter(c => c.status === "graded");
  const pending = list.filter(c => c.status === "pending").length;
  const w = graded.filter(c => c.result === "W").length;
  const l = graded.filter(c => c.result === "L").length;
  const p = graded.filter(c => c.result === "P").length;
  const dec = w + l;
  const u = graded.reduce((s, c) => s + (c.units || 0), 0);
  return {
    bets: graded.length,
    pending,
    won: w,
    lost: l,
    pushed: p,
    units: +u.toFixed(2),
    roi: dec ? +(100 * u / dec).toFixed(1) : null,
    win_rate: dec ? +(100 * w / dec).toFixed(1) : null
  };
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const locksFile = path.join(OUT_DIR, "locks.json");
  const locks = readJson(locksFile, {});
  const idx = { nba: buildGameIndex("nba"), nfl: buildGameIndex("nfl") };

  // 1) Lock today's #1 spotlight Official Trend Call per sport (if not already locked for that sport + game_date)
  // Audit fix (2026-12-25): only lock games playing TODAY (ET) and strictly BEFORE tip/kickoff so NFL Trend Calls
  // never lock 4-12 days ahead on stale lines or post-tip.
  const todayEt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const nowMs = Date.now();
  for (const sport of ["nba", "nfl"]) {
    const spotDoc = readJson(path.join(TRENDS_DIR, `daily-spotlight-${sport}.json`));
    const sp = spotDoc && spotDoc.spotlight;
    if (!sp || !Array.isArray(sp.upcoming) || !sp.upcoming.length) continue;

    // Pick today's soonest upcoming game for this spotlight
    const todayUpcoming = sp.upcoming
      .filter(g => intToIso(g.date) === todayEt)
      .sort((a, b) => Number(a.date) - Number(b.date));
    const first = todayUpcoming[0];
    if (!first) continue;
    const gameDate = intToIso(first.date);
    if (!gameDate || gameDate < FROM) continue;

    // Cap: 1 Official Trend Call per sport per game_date (never overwrite existing lock for that date)
    const dateKey = `${sport}|${gameDate}`;
    const alreadyLockedForDate = Object.values(locks).some(x => x.sport === sport && x.game_date === gameDate);
    if (alreadyLockedForDate) continue;

    const row = idx[sport].get(`${first.gid}|${first.team}`);
    if (row && row.pf != null && row.pa != null) continue; // game already finished
    const m = sp.market || "ats";
    const live = liveMarketLine(sport, gameDate, first.gid, first.team, row ? row.ha : null, m);
    if (live && live.startUtc) {
      const startMs = Date.parse(live.startUtc);
      if (Number.isFinite(startMs) && nowMs >= startMs) continue; // never lock after start
    }
    const fallbackLine = m === "ats" ? (row ? row.sl : null) : (m === "over" || m === "under") ? (row ? row.tl : null) : (row ? row.ml : null);
    const line = live ? live.line : fallbackLine;
    const ml = live && live.ml != null ? live.ml : (row && row.ml != null ? Number(row.ml) : null);
    if (line == null || !Number.isFinite(Number(line))) continue;

    const lockId = `${dateKey}|${first.gid}`;
    locks[lockId] = {
      id: lockId,
      sport,
      locked_date: spotDoc.date || FROM,
      game_date: gameDate,
      gid: String(first.gid),
      team: first.team,
      opp: first.opp,
      market: m,
      line: Number(line),
      ml,
      label: formatLiveLabel(first.label, m, line),
      line_source: live ? live.source : `${sport}-games.json`,
      trend_id: sp.id,
      trend_title: sp.title,
      trend_record: `${sp.w}-${sp.l}${sp.p ? "-" + sp.p : ""}`,
      trend_pct: sp.pct,
      trend_units: sp.units,
      trend_roi: sp.roi,
      conditions: sp.conditions || [],
      locked_at: new Date().toISOString()
    };
  }

  fs.writeFileSync(locksFile, JSON.stringify(locks, null, 2) + "\n");

  // 2) Grade all locked calls (referee ATS/O-U conflict signal removed 2026-12-20 per Lynold, Item 8)
  const all = Object.values(locks)
    .filter(x => x.game_date >= FROM)
    .map(lock => gradeCall(lock, idx[lock.sport] ? idx[lock.sport].get(`${lock.gid}|${lock.team}`) : null))
    .sort((a, b) => a.game_date.localeCompare(b.game_date) || a.sport.localeCompare(b.sport));

  const doc = {
    rule: "Official Trend Calls (separate public ledger from Leo model calls; Lynold, 2026-12-15 Option 2). Top 1 active Nightly Trend Hunter spotlight per sport per game-date, locked pre-game, graded flat 1u at -110 (closing ML for moneyline).",
    separate_ledger: true,
    from: FROM,
    updated: new Date().toISOString(),
    record: {
      overall: summarize(all),
      nba: summarize(all.filter(c => c.sport === "nba")),
      nfl: summarize(all.filter(c => c.sport === "nfl")),
      mlb: { status: "offseason_until_2027_03_25", bets: 0, pending: 0, won: 0, lost: 0, pushed: 0, units: 0, roi: null, win_rate: null }
    },
    pending: all.filter(c => c.status === "pending"),
    calls: all
  };

  const recFile = path.join(OUT_DIR, "record.json");
  const nextStr = JSON.stringify(doc, null, 2) + "\n";
  const oldStr = fs.existsSync(recFile) ? fs.readFileSync(recFile, "utf8").replace(/"updated": "[^"]*",?/, "") : "";
  if (oldStr !== nextStr.replace(/"updated": "[^"]*",?/, "")) {
    fs.writeFileSync(recFile, nextStr);
  }

  const H = ["game_date", "sport", "gid", "label", "market", "line", "trend_title", "trend_record", "trend_pct", "status", "team_score", "opp_score", "result", "units"];
  const csv = [
    H.join(","),
    ...all.map(c => H.map(k => {
      const v = c[k];
      if (v === null || v === undefined) return "";
      const s = String(v);
      return s.includes(",") ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(","))
  ].join("\n") + "\n";
  fs.writeFileSync(path.join(OUT_DIR, "bets.csv"), csv);

  const o = doc.record.overall;
  console.log(`Official Trend Calls: ${o.won}-${o.lost}${o.pushed ? "-" + o.pushed : ""} (${o.units >= 0 ? "+" : ""}${o.units}u), ${o.pending} pending since ${FROM}`);
}

try { main(); } catch (e) { console.error("trend calls: " + e.message); }
