#!/usr/bin/env node
/**
 * Build data/nfl/referees.json: NFL head referee assignments (pre-game & historical)
 * and true-home ATS / ML / O-U tendencies.
 *
 * Sources (100% free, zero auth):
 *   1. nflverse games.csv (2018-present): historical referees, scores, closing spreads,
 *      closing moneylines, totals, and ESPN event IDs.
 *   2. ESPN NFL summary API (gameInfo.officials): backfills completed 2026+ games where
 *      nflverse referee is blank (cached in data/nfl/referees.json so CI stays ~1s).
 *   3. Football Zebras WordPress JSON API (published every Tuesday ~1pm ET):
 *      pre-game upcoming week head referee assignments.
 *
 * Output: data/nfl/referees.json
 *   - referees[name]: { since_2023, rolling_4y } (True Home games, excl. neutral sites)
 *   - games[game_id]: { referee, source, location, lean, rolling_4y, since_2023 }
 *   - espn_cache[game_id]: referee name (for fast incremental runs)
 *
 * Usage:
 *   node scripts/build-nfl-referees.js
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "data", "nfl", "referees.json");
const FEED = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv";
const FZ_API = "https://www.footballzebras.com/wp-json/wp/v2/posts?search=referee+assignments&per_page=15";
const SEASON = 2026;
const ROLLING_SEASONS = 4; // prior 4 seasons + current season before game date
const MIN_GAMES = 20;
const HOME_LEAN_PCT = 0.55;
const AWAY_LEAN_PCT = 0.45;

const NICK_TO_ABBR = {
  cardinals: "ARI", falcons: "ATL", ravens: "BAL", bills: "BUF",
  panthers: "CAR", bears: "CHI", bengals: "CIN", browns: "CLE",
  cowboys: "DAL", broncos: "DEN", lions: "DET", packers: "GB",
  texans: "HOU", colts: "IND", jaguars: "JAX", chiefs: "KC",
  rams: "LA", chargers: "LAC", raiders: "LV", dolphins: "MIA",
  vikings: "MIN", patriots: "NE", saints: "NO", giants: "NYG",
  jets: "NYJ", eagles: "PHI", steelers: "PIT", seahawks: "SEA",
  "49ers": "SF", buccaneers: "TB", bucs: "TB", titans: "TEN",
  commanders: "WAS"
};

function parseCsv(text) {
  const rows = [];
  let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n") { row.push(f); rows.push(row); row = []; f = ""; }
    else if (c !== "\r") f += c;
  }
  if (f.length || row.length) { row.push(f); rows.push(row); }
  const h = rows.shift() || [];
  return rows.map(r => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""])));
}

const num = v => { const x = Number.parseFloat(v); return Number.isFinite(x) ? x : null; };
const r1 = x => Math.round(x * 10) / 10;
const r2 = x => Math.round(x * 100) / 100;
const r3 = x => Math.round(x * 1000) / 1000;
const payout = ml => ml == null ? 0 : (ml > 0 ? ml / 100 : 100 / Math.abs(ml));
const imp = ml => ml == null ? 0.5 : (ml < 0 ? Math.abs(ml) / (Math.abs(ml) + 100) : 100 / (ml + 100));

function stripTags(html) {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&#8217;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function teamCode(label) {
  const s = String(label || "").toLowerCase().trim();
  if (NICK_TO_ABBR[s]) return NICK_TO_ABBR[s];
  for (const [k, v] of Object.entries(NICK_TO_ABBR)) {
    if (s.includes(k)) return v;
  }
  return null;
}

const REF_ALIASES = {
  "ronald torbert": "Ron Torbert"
};

function normalizeRef(name) {
  const clean = String(name || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return REF_ALIASES[clean.toLowerCase()] || clean;
}

function summarize(list) {
  let atsW = 0, atsL = 0, atsP = 0, atsUnits = 0, atsDiff = 0;
  let mlW = 0, mlL = 0, mlT = 0, mlUnits = 0, mlExp = 0;
  let ovW = 0, ovL = 0, ovP = 0;
  let favW = 0, favL = 0, dogW = 0, dogL = 0;
  for (const g of list) {
    if (g.spread != null) {
      const d = g.result - g.spread;
      atsDiff += d;
      if (d > 0) { atsW++; atsUnits += 100 / 110; }
      else if (d < 0) { atsL++; atsUnits -= 1; }
      else atsP++;
      if (g.spread > 0) { if (d > 0) favW++; else if (d < 0) favL++; }
      else if (g.spread < 0) { if (d > 0) dogW++; else if (d < 0) dogL++; }
    }
    if (g.result > 0) { mlW++; mlUnits += payout(g.home_ml); }
    else if (g.result < 0) { mlL++; mlUnits -= 1; }
    else mlT++;
    if (g.home_ml != null && g.away_ml != null) {
      const ih = imp(g.home_ml), ia = imp(g.away_ml);
      mlExp += ih / (ih + ia);
    } else mlExp += 0.5;
    if (g.total_line != null) {
      const tot = g.home_score + g.away_score;
      if (tot > g.total_line) ovW++;
      else if (tot < g.total_line) ovL++;
      else ovP++;
    }
  }
  const n = list.length;
  const atsDec = atsW + atsL;
  const mlDec = mlW + mlL;
  const ovDec = ovW + ovL;
  const atsPct = atsDec ? atsW / atsDec : 0.5;
  const mlPct = mlDec ? mlW / mlDec : 0.5;
  const ovPct = ovDec ? ovW / ovDec : 0.5;
  // Strict bar matching NBA honest rebuild (Lynold, 2026-12-20, Item 8): 60+ decided games and >= 2 SE from 50%.
  const atsZ = atsDec ? (atsPct - 0.5) / Math.sqrt(0.25 / atsDec) : 0;
  const ouZ = ovDec ? (ovPct - 0.5) / Math.sqrt(0.25 / ovDec) : 0;
  const lean = (atsDec >= 60 && Math.abs(atsZ) >= 2.0) ? (atsZ > 0 ? "home" : "away") : "neutral";
  const ouLean = (ovDec >= 60 && Math.abs(ouZ) >= 2.0) ? (ouZ > 0 ? "over" : "under") : "neutral";
  return {
    n,
    lean,
    ou_lean: ouLean,
    ats_z: r2(atsZ),
    ou_z: r2(ouZ),
    home_ats: `${atsW}-${atsL}${atsP ? "-" + atsP : ""}`,
    home_ats_w: atsW, home_ats_l: atsL, home_ats_p: atsP,
    home_ats_pct: r3(atsPct),
    home_ats_units: r2(atsUnits),
    home_ats_avg_diff: n ? r2(atsDiff / n) : 0,
    home_ml: `${mlW}-${mlL}${mlT ? "-" + mlT : ""}`,
    home_ml_w: mlW, home_ml_l: mlL,
    home_ml_pct: r3(mlPct),
    home_ml_exp_pct: n ? r3(mlExp / n) : 0.5,
    home_ml_units: r2(mlUnits),
    home_fav_ats: `${favW}-${favL}`,
    home_dog_ats: `${dogW}-${dogL}`,
    over_under: `${ovW}-${ovL}${ovP ? "-" + ovP : ""}`,
    over_pct: ovDec ? r3(ovW / ovDec) : 0.5
  };
}

async function fetchJson(url, timeoutMs = 10000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; NDHorizonLeo/1.0)" }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally { clearTimeout(t); }
}

async function fetchFootballZebras(season) {
  const byWeek = new Map(); // week -> Map("AWAY@HOME" -> referee)
  try {
    const posts = await fetchJson(FZ_API, 12000);
    for (const p of posts || []) {
      const title = stripTags(p.title && p.title.rendered);
      const link = String(p.link || "");
      const dateStr = String(p.date || "");
      // Match current season regular-season or playoff assignment posts
      const yrOk = link.includes(`-${season}/`) || dateStr.startsWith(`${season}-`) || dateStr.startsWith(`${season + 1}-01`);
      if (!yrOk) continue;
      const wm = title.match(/Week\s+(\d+)\s+referee\s+assignments/i);
      if (!wm) continue;
      const wk = Number(wm[1]);
      if (byWeek.has(wk)) continue; // posts are newest-first
      const html = String((p.content && p.content.rendered) || "");
      const pairs = new Map();
      const re = /<div\s+class=['"]b_post-game['"][^>]*>([\s\S]*?)<\/div>\s*<div\s+class=['"]b_post-referee['"][^>]*>([\s\S]*?)<\/div>/gi;
      let m;
      while ((m = re.exec(html)) !== null) {
        const gameTxt = stripTags(m[1]);
        const refTxt = normalizeRef(stripTags(m[2]).replace(/\s*\([^)]*\)\s*/g, ""));
        if (!refTxt) continue;
        const gm = gameTxt.match(/^(.+?)\s+(?:at|vs\.?)\s+(.+)$/i);
        if (!gm) continue;
        const away = teamCode(gm[1]), home = teamCode(gm[2]);
        if (away && home) pairs.set(`${away}@${home}`, refTxt);
      }
      if (pairs.size) byWeek.set(wk, pairs);
    }
  } catch (e) {
    console.warn(`::warning::Football Zebras fetch failed: ${e.message}`);
  }
  return byWeek;
}

async function main() {
  let prev = { espn_cache: {}, games: {} };
  try { prev = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch (e) {}
  const espnCache = {};
  for (const [k, v] of Object.entries(prev.espn_cache || {})) {
    const norm = normalizeRef(v);
    if (norm) espnCache[k] = norm;
  }

  const res = await fetch(FEED);
  if (!res.ok) throw new Error(`nflverse games.csv HTTP ${res.status}`);
  const rawGames = parseCsv(await res.text());

  // 1. Backfill completed 2026+ games missing referee via ESPN summary API (incremental via espnCache)
  const needEspn = rawGames.filter(g =>
    Number(g.season) >= SEASON &&
    g.home_score !== "" &&
    !(g.referee || "").trim() &&
    !espnCache[g.game_id] &&
    g.espn
  );
  let espnAdded = 0;
  for (let i = 0; i < needEspn.length; i += 15) {
    const batch = needEspn.slice(i, i + 15);
    await Promise.all(batch.map(async g => {
      try {
        const d = await fetchJson(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${g.espn}`, 8000);
        const offs = (d.gameInfo && d.gameInfo.officials) || [];
        const ref = offs.find(o => o.position && (o.position.name === "Referee" || o.position.displayName === "Referee"))
          || offs.find(o => o.order === 1);
        const name = normalizeRef(ref && (ref.fullName || ref.displayName || ""));
        if (name) { espnCache[g.game_id] = name; espnAdded++; }
      } catch (e) { /* leave blank, retry next run */ }
    }));
  }

  // 2. Fetch pre-game weekly assignments from Football Zebras
  const fzByWeek = await fetchFootballZebras(SEASON);

  // 3. Build unified historical completed games (2018+)
  const completed = [];
  for (const g of rawGames) {
    const season = Number(g.season);
    if (season < 2018 || g.home_score === "" || g.away_score === "") continue;
    const fzWk = season === SEASON ? fzByWeek.get(Number(g.week)) : null;
    const fzRef = fzWk ? fzWk.get(`${g.away_team}@${g.home_team}`) : "";
    const ref = normalizeRef(g.referee) || espnCache[g.game_id] || normalizeRef(fzRef) || "";
    if (!ref) continue;
    completed.push({
      game_id: g.game_id,
      season,
      game_type: g.game_type,
      week: Number(g.week),
      gameday: g.gameday,
      away: g.away_team,
      home: g.home_team,
      away_score: Number(g.away_score),
      home_score: Number(g.home_score),
      result: Number(g.home_score) - Number(g.away_score),
      location: g.location || "Home",
      spread: num(g.spread_line),
      home_ml: num(g.home_moneyline),
      away_ml: num(g.away_moneyline),
      total_line: num(g.total_line),
      ref
    });
  }
  completed.sort((a, b) => a.gameday.localeCompare(b.gameday) || a.game_id.localeCompare(b.game_id));

  // Helper: strictly prior rolling 4-season True Home profile for ref before gameday
  const trueHomeByRef = new Map();
  for (const g of completed) {
    if (g.location !== "Home") continue;
    if (!trueHomeByRef.has(g.ref)) trueHomeByRef.set(g.ref, []);
    trueHomeByRef.get(g.ref).push(g);
  }
  function profileAsOf(ref, gameday, season) {
    const arr = trueHomeByRef.get(ref) || [];
    const roll = arr.filter(x => x.gameday < gameday && x.season >= season - ROLLING_SEASONS);
    const s23 = arr.filter(x => x.gameday < gameday && x.season >= 2023);
    return { rolling_4y: summarize(roll), since_2023: summarize(s23) };
  }

  // 4. Current referee leaderboard (all completed true-home games)
  const referees = {};
  for (const [ref, arr] of [...trueHomeByRef.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const s23 = arr.filter(x => x.season >= 2023);
    const roll = arr.filter(x => x.season >= SEASON - ROLLING_SEASONS);
    if (!s23.length && !roll.length) continue;
    const bySeason = {};
    for (const yr of [2023, 2024, 2025, 2026]) {
      const sub = arr.filter(x => x.season === yr);
      if (sub.length) {
        const s = summarize(sub);
        bySeason[yr] = {
          n: s.n,
          home_ats: s.home_ats, home_ats_pct: s.home_ats_pct, home_ats_units: s.home_ats_units,
          home_ml: s.home_ml, home_ml_pct: s.home_ml_pct, home_ml_units: s.home_ml_units,
          home_fav_ats: s.home_fav_ats, home_dog_ats: s.home_dog_ats,
          over_under: s.over_under, over_pct: s.over_pct
        };
      }
    }
    referees[ref] = {
      since_2023: summarize(s23),
      rolling_4y: summarize(roll),
      by_season: bySeason
    };
  }

  // 5. Map every 2026 game to its assigned head referee + pre-game profile
  const gamesOut = {};
  let pregameAssigned = 0;
  for (const g of rawGames) {
    if (Number(g.season) !== SEASON) continue;
    const wk = Number(g.week);
    const fzWk = fzByWeek.get(wk);
    const fzRef = fzWk ? fzWk.get(`${g.away_team}@${g.home_team}`) : "";
    const nflRef = normalizeRef(g.referee);
    const espnRef = espnCache[g.game_id] || "";
    const prevRef = normalizeRef(prev.games && prev.games[g.game_id] && prev.games[g.game_id].referee);
    let ref = "", source = "";
    if (nflRef) { ref = nflRef; source = "nflverse"; }
    else if (espnRef) { ref = espnRef; source = "espn"; }
    else if (fzRef) { ref = fzRef; source = "footballzebras"; }
    else if (prevRef) { ref = prevRef; source = (prev.games[g.game_id].source || "cached"); }
    if (!ref) continue;
    const hasScore = g.home_score !== "" && g.away_score !== "";
    if (!hasScore) pregameAssigned++;
    const neutral = g.location === "Neutral";
    const prof = profileAsOf(ref, g.gameday, SEASON);
    gamesOut[g.game_id] = {
      game_id: g.game_id,
      week: wk,
      date: g.gameday,
      away: g.away_team,
      home: g.home_team,
      away_score: hasScore ? Number(g.away_score) : null,
      home_score: hasScore ? Number(g.home_score) : null,
      spread_line: num(g.spread_line),
      total_line: num(g.total_line),
      location: g.location || "Home",
      referee: ref,
      source,
      lean: neutral ? "neutral" : prof.rolling_4y.lean,
      rolling_4y: prof.rolling_4y,
      since_2023: prof.since_2023
    };
  }

  const doc = {
    updated_at: new Date().toISOString(),
    season: SEASON,
    rolling_window_seasons: ROLLING_SEASONS,
    min_games: MIN_GAMES,
    thresholds: { home_lean_ats: HOME_LEAN_PCT, away_lean_ats: AWAY_LEAN_PCT },
    sources: ["nflverse games.csv", "ESPN gameInfo.officials", "Football Zebras weekly assignments"],
    referees,
    games: gamesOut,
    espn_cache: espnCache
  };

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(doc, null, 2) + "\n");
  console.log(`NFL referees updated: ${Object.keys(referees).length} refs, ${Object.keys(gamesOut).length} ${SEASON} games (${pregameAssigned} upcoming pre-game assigned, ${espnAdded} newly fetched from ESPN, ${fzByWeek.size} FZ weeks parsed)`);
}

if (require.main === module) {
  main().catch(e => { console.error(e); process.exit(1); });
}
module.exports = { summarize, teamCode };
