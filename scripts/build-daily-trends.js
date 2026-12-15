#!/usr/bin/env node
/**
 * Nightly Automated Trend Hunter (Lynold, 2026-12-14).
 *
 * Runs every night right after grading (nba-grade.yml & trends-refresh.yml).
 * Scans the full historical NFL (data/trends/nfl-games.json) and NBA
 * (data/trends/nba-games.json) datasets across hundreds of clean, interpretable
 * situational + team + opponent + rest + prior-margin + O/U combinations to find
 * the strongest positive-edge trends that are ACTUALLY ACTIVE on the next day's /
 * upcoming slate.
 *
 * Rotates featured trend IDs via data/trends/featured-history.json so every night
 * surfaces fresh trends rather than repeating the same spot every day.
 *
 * Writes:
 *   data/trends/daily-spotlight-nba.json
 *   data/trends/daily-spotlight-nfl.json
 *   data/trends/featured-history.json
 *
 * Past results, not predictions. Never feeds any Leo model or official call.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const TRENDS_DIR = path.join(ROOT, "data/trends");
const HIST_FILE = path.join(TRENDS_DIR, "featured-history.json");

const NFL_NAMES = {
  ARI: "Arizona Cardinals", ATL: "Atlanta Falcons", BAL: "Baltimore Ravens", BUF: "Buffalo Bills",
  CAR: "Carolina Panthers", CHI: "Chicago Bears", CIN: "Cincinnati Bengals", CLE: "Cleveland Browns",
  DAL: "Dallas Cowboys", DEN: "Denver Broncos", DET: "Detroit Lions", GB: "Green Bay Packers",
  HOU: "Houston Texans", IND: "Indianapolis Colts", JAX: "Jacksonville Jaguars", KC: "Kansas City Chiefs",
  LA: "Los Angeles Rams", LAC: "Los Angeles Chargers", LV: "Las Vegas Raiders", MIA: "Miami Dolphins",
  MIN: "Minnesota Vikings", NE: "New England Patriots", NO: "New Orleans Saints", NYG: "New York Giants",
  NYJ: "New York Jets", PHI: "Philadelphia Eagles", PIT: "Pittsburgh Steelers", SEA: "Seattle Seahawks",
  SF: "San Francisco 49ers", TB: "Tampa Bay Buccaneers", TEN: "Tennessee Titans", WAS: "Washington Commanders"
};
const NBA_NAMES = {
  ATL: "Atlanta Hawks", BOS: "Boston Celtics", BKN: "Brooklyn Nets", CHA: "Charlotte Hornets",
  CHI: "Chicago Bulls", CLE: "Cleveland Cavaliers", DAL: "Dallas Mavericks", DEN: "Denver Nuggets",
  DET: "Detroit Pistons", GS: "Golden State Warriors", HOU: "Houston Rockets", IND: "Indiana Pacers",
  LAC: "LA Clippers", LAL: "Los Angeles Lakers", MEM: "Memphis Grizzlies", MIA: "Miami Heat",
  MIL: "Milwaukee Bucks", MIN: "Minnesota Timberwolves", NO: "New Orleans Pelicans", NY: "New York Knicks",
  OKC: "Oklahoma City Thunder", ORL: "Orlando Magic", PHI: "Philadelphia 76ers", PHX: "Phoenix Suns",
  POR: "Portland Trail Blazers", SAC: "Sacramento Kings", SA: "San Antonio Spurs", TOR: "Toronto Raptors",
  UTAH: "Utah Jazz", WSH: "Washington Wizards"
};

function readJson(p, fb = null) {
  try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fb; }
}
function etDate(shiftDays = 0) {
  const d = new Date(Date.now() + shiftDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
}
function nick(sport, abbr) {
  const map = sport === "nba" ? NBA_NAMES : NFL_NAMES;
  return map[abbr] ? map[abbr].split(" ").pop() : abbr;
}

function gradeRow(C, i, m) {
  if (C.pf[i] == null || C.pa[i] == null) return null;
  if (m === "ml") { if (C.ml[i] == null) return null; return C.pf[i] > C.pa[i] ? 1 : C.pf[i] < C.pa[i] ? 0 : 0.5; }
  if (m === "ats") { if (C.sl[i] == null) return null; const x = C.pf[i] - C.pa[i] + C.sl[i]; return x > 0 ? 1 : x < 0 ? 0 : 0.5; }
  if (C.tl[i] == null) return null;
  const t = C.pf[i] + C.pa[i] - C.tl[i];
  return m === "over" ? (t > 0 ? 1 : t < 0 ? 0 : 0.5) : (t < 0 ? 1 : t > 0 ? 0 : 0.5);
}

function unitsRow(C, i, m, g) {
  if (g === 0.5) return 0;
  if (g === 0) return -1;
  if (m === "ml") { const ml = C.ml[i]; return ml > 0 ? ml / 100 : 100 / -ml; }
  return 100 / 110;
}

function testFilter(C, i, f, isNba) {
  if (f.from != null && C.s[i] < +f.from) return false;
  if (!isNba && f.type === "reg" && C.post && C.post[i]) return false;
  if (f.team && C.tm[i] !== f.team) return false;
  if (f.opp && C.op[i] !== f.opp) return false;
  if (f.venue === "home" && C.ha[i] !== 1) return false;
  if (f.venue === "road" && C.ha[i] !== 0) return false;
  const sl = C.sl[i];
  if ((f.role || f.smin != null || f.smax != null) && sl == null) return false;
  if (f.role === "fav" && !(sl < 0)) return false;
  if (f.role === "dog" && !(sl > 0)) return false;
  if (f.smin != null && sl < +f.smin) return false;
  if (f.smax != null && sl > +f.smax) return false;
  const tl = C.tl[i];
  if ((f.tmin != null || f.tmax != null) && tl == null) return false;
  if (f.tmin != null && tl < +f.tmin) return false;
  if (f.tmax != null && tl > +f.tmax) return false;
  if (f.prev === "w" && C.pW[i] !== 1) return false;
  if (f.prev === "l" && C.pW[i] !== 0) return false;
  if (f.prevats === "c" && C.pA[i] !== 1) return false;
  if (f.prevats === "n" && C.pA[i] !== 0) return false;
  if (f.prevmin != null && !(C.pM[i] != null && C.pM[i] >= +f.prevmin)) return false;
  if (f.prevmax != null && !(C.pM[i] != null && C.pM[i] <= +f.prevmax)) return false;
  if (f.prevou === "o" && C.pO[i] !== 1) return false;
  if (f.prevou === "u" && C.pO[i] !== 0) return false;
  if (f.wstk != null && !(C.stk[i] >= +f.wstk)) return false;
  if (f.lstk != null && !(-C.stk[i] >= +f.lstk)) return false;
  const r = C.rst[i], o = C.ors[i];
  if (f.rest === "bye" && !(r >= 13)) return false;
  if (f.rest === "short" && !(r != null && r <= 5)) return false;
  if (f.rest === "b2b" && r !== 0) return false;
  if (f.rest === "1d" && r !== 1) return false;
  if (f.rest === "2d" && !(r != null && r >= 2)) return false;
  if (f.rest === "oppb2b" && o !== 0) return false;
  if (f.rest === "opp1d" && o !== 1) return false;
  if (f.rest === "more" && !(r != null && o != null && r > o)) return false;
  if (f.rest === "less" && !(r != null && o != null && r < o)) return false;
  if (!isNba) {
    if (f.div === "y" && !C.dv[i]) return false;
    if (f.div === "n" && C.dv[i]) return false;
    if (f.prime === "y" && !C.pt[i]) return false;
  }
  return true;
}

function evaluateCandidate(sport, D, cand, todayInt) {
  const C = D.cols;
  const isNba = sport === "nba";
  const m = cand.market;
  const totals = m === "over" || m === "under";
  const seen = new Set();
  let w = 0, l = 0, p = 0, u = 0;
  const byS = {}, curve = [0], upcoming = [], resList = [];

  for (let i = 0; i < C.s.length; i++) {
    if (!testFilter(C, i, cand.f, isNba)) continue;
    if (C.pf[i] == null) {
      if (todayInt && C.d[i] < todayInt) continue;
      if (!(totals && seen.has(C.gid[i]))) {
        const where = C.ha[i] === 1 ? "vs" : "at";
        const dStr = String(C.d[i] || "");
        const dateTag = dStr.length === 8 ? `${Number(dStr.slice(4, 6))}/${Number(dStr.slice(6))}` : "";
        const when = !isNba && C.w && C.w[i] ? `Wk ${C.w[i]}` : dateTag;
        const suf = when ? ` (${when})` : "";
        let label;
        if (m === "over") label = `Over ${C.tl[i]} ${nick(sport, C.tm[i])} ${where} ${nick(sport, C.op[i])}${suf}`;
        else if (m === "under") label = `Under ${C.tl[i]} ${nick(sport, C.tm[i])} ${where} ${nick(sport, C.op[i])}${suf}`;
        else if (m === "ml") label = `${nick(sport, C.tm[i])} ML ${where} ${nick(sport, C.op[i])}${suf}`;
        else {
          const sp = C.sl[i] != null ? (C.sl[i] > 0 ? "+" + C.sl[i] : String(C.sl[i])) : "";
          label = `${nick(sport, C.tm[i])} ${sp} ${where} ${nick(sport, C.op[i])}${suf}`.trim();
        }
        // Only count as active if the needed line exists (or ML/ATS without line is skipped when market requires it)
        const hasNeededLine = (m === "ats" && C.sl[i] != null) || (m === "ml" && C.ml[i] != null) || ((m === "over" || m === "under") && C.tl[i] != null) || (cand.allowPendingLine);
        if (hasNeededLine) upcoming.push({ gid: C.gid[i], date: C.d[i], team: C.tm[i], opp: C.op[i], label });
      }
      seen.add(C.gid[i]);
      continue;
    }
    if (totals) { if (seen.has(C.gid[i])) continue; seen.add(C.gid[i]); }
    const g = gradeRow(C, i, m);
    if (g == null) continue;
    if (g === 1) w++; else if (g === 0) l++; else p++;
    const du = unitsRow(C, i, m, g);
    u += du;
    curve.push(+u.toFixed(2));
    resList.push(g);
    const s = C.s[i];
    byS[s] = byS[s] || { w: 0, l: 0, u: 0 };
    if (g === 1) byS[s].w++; else if (g === 0) byS[s].l++;
    byS[s].u += du;
  }

  const decided = w + l;
  const n = decided + p;
  if (!upcoming.length) return null;
  if (decided < cand.minN) return null;
  if (u <= 0) return null;
  const roi = (100 * u) / n;
  const pct = (100 * w) / decided;
  if (m !== "ml" && pct < 55.0) return null;
  if (roi < 4.5) return null;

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
  const sampleW = Math.min(1, Math.sqrt(decided / 50));
  const rankScore = (roi * 0.55 + Math.max(0, pct - 52.4) * 1.1) * (0.45 + 0.55 * sampleW) + (seasons > 0 ? (seasonsUp / seasons) * 8 : 0);

  return {
    id: cand.id,
    title: cand.title,
    sport: sport.toUpperCase(),
    market: m,
    f: cand.f,
    conditions: cand.conditions,
    w, l, p, n,
    pct: +pct.toFixed(1),
    units: +u.toFixed(1),
    roi: +roi.toFixed(1),
    seasons,
    seasons_up: seasonsUp,
    last10: `${l10w}-${l10l}-${l10p}`,
    streak: stk ? `${sv === 1 ? "W" : "L"}${stk}` : "None",
    curve: curve.length > 80 ? curve.filter((_, idx) => idx === 0 || idx === curve.length - 1 || idx % Math.ceil(curve.length / 80) === 0) : curve,
    activeGames: upcoming.map(x => x.label),
    upcoming,
    rankScore: +rankScore.toFixed(2),
    small_sample: decided < 50
  };
}

function buildCandidatesForSport(sport, D) {
  const C = D.cols;
  const isNba = sport === "nba";
  const cands = [];
  const baseFrom = isNba ? null : String(D.last_season - 9);

  // Find teams playing on the upcoming slate so we can search team-specific & opponent-specific spots!
  const activeTeams = new Set();
  for (let i = 0; i < C.s.length; i++) {
    if (C.pf[i] == null) { activeTeams.add(C.tm[i]); activeTeams.add(C.op[i]); }
  }

  // 1) League-wide situational combinations (venue x role x situation x market)
  const venues = [["", "All"], ["home", "Home"], ["road", "Road"]];
  const roles = [["", "Teams"], ["fav", "Favorites"], ["dog", "Underdogs"]];
  const situs = isNba ? [
    { k: "prev_l", label: "after a loss", f: { prev: "l" }, c: "The team lost its previous game." },
    { k: "prev_w", label: "after a win", f: { prev: "w" }, c: "The team won its previous game." },
    { k: "prevats_n", label: "after failing to cover", f: { prevats: "n" }, c: "The team failed to cover its previous game." },
    { k: "prevats_c", label: "after covering", f: { prevats: "c" }, c: "The team covered its previous game." },
    { k: "blow_l15", label: "after losing by 15+", f: { prevmax: "-15" }, c: "The team's previous game margin <= -15." },
    { k: "blow_w15", label: "after winning by 15+", f: { prevmin: "15" }, c: "The team's previous game margin >= +15." },
    { k: "prev_o", label: "after an Over", f: { prevou: "o" }, c: "The previous game went over the point total." },
    { k: "prev_u", label: "after an Under", f: { prevou: "u" }, c: "The previous game went under the point total." },
    { k: "b2b", label: "on a back to back", f: { rest: "b2b" }, c: "The team is on 0 days rest (back to back)." },
    { k: "1d", label: "on 1 day rest", f: { rest: "1d" }, c: "The team is on = 1 day rest." },
    { k: "2d", label: "on 2+ days rest", f: { rest: "2d" }, c: "The team is on 2+ days rest." },
    { k: "more_rest", label: "with more rest than opponent", f: { rest: "more" }, c: "The team has more rest than the opponent." },
    { k: "less_rest", label: "with less rest than opponent", f: { rest: "less" }, c: "The team has less rest than the opponent." },
    { k: "oppb2b", label: "vs opponent on a back to back", f: { rest: "oppb2b" }, c: "The opponent is on 0 days rest (back to back)." },
    { k: "opp1d", label: "vs opponent on 1 day rest", f: { rest: "opp1d" }, c: "The opponent is on = 1 day rest." },
    { k: "lstk2", label: "on a 2+ game losing streak", f: { lstk: "2" }, c: "The team is on a 2+ game losing streak." },
    { k: "wstk2", label: "on a 2+ game win streak", f: { wstk: "2" }, c: "The team is on a 2+ game win streak." },
  ] : [
    { k: "prev_l", label: "after a loss", f: { prev: "l" }, c: "The team lost its previous game." },
    { k: "prev_w", label: "after a win", f: { prev: "w" }, c: "The team won its previous game." },
    { k: "prevats_n", label: "after failing to cover", f: { prevats: "n" }, c: "The team failed to cover its previous game." },
    { k: "prevats_c", label: "after covering", f: { prevats: "c" }, c: "The team covered its previous game." },
    { k: "blow_l14", label: "after losing by 14+", f: { prevmax: "-14" }, c: "The team's previous game margin <= -14." },
    { k: "blow_w14", label: "after winning by 14+", f: { prevmin: "14" }, c: "The team's previous game margin >= +14." },
    { k: "prev_o", label: "after an Over", f: { prevou: "o" }, c: "The previous game went over the point total." },
    { k: "prev_u", label: "after an Under", f: { prevou: "u" }, c: "The previous game went under the point total." },
    { k: "bye", label: "off a bye", f: { rest: "bye" }, c: "The team is coming off a bye (13+ days rest)." },
    { k: "short", label: "on a short week", f: { rest: "short" }, c: "The team is on a short week (5 days or less)." },
    { k: "more_rest", label: "with a rest edge", f: { rest: "more" }, c: "The team has more rest than the opponent." },
    { k: "div_y", label: "in division games", f: { div: "y" }, c: "The game is a division matchup." },
    { k: "div_n", label: "outside the division", f: { div: "n" }, c: "The game is outside the division." },
    { k: "prime", label: "in prime time", f: { prime: "y" }, c: "The game is in prime time." },
    { k: "lstk3", label: "on a 3+ game losing streak", f: { lstk: "3" }, c: "The team is on a 3+ game losing streak." },
  ];

  for (const [vk, vl] of venues) {
    for (const [rk, rl] of roles) {
      if (!vk && !rk) continue;
      for (const st of situs) {
        const baseF = { ...(baseFrom ? { from: baseFrom, type: "reg" } : {}), ...(vk ? { venue: vk } : {}), ...(rk ? { role: rk } : {}), ...st.f };
        const who = vk && rk ? `${vl} ${rl.toLowerCase()}` : (vk ? `${vl} teams` : rl);
        const conds = [
          ...(baseFrom ? [`The season is >= ${baseFrom}.`, "The game is in the regular season."] : [`The season is ${D.first_season} to ${D.last_season}.`]),
          ...(vk === "home" ? ["The team is at home."] : vk === "road" ? ["The team is on the road."] : []),
          ...(rk === "fav" ? ["The team is favored to win."] : rk === "dog" ? ["The team is the underdog."] : []),
          st.c
        ];
        for (const m of ["ats", "over", "under"]) {
          const mkTitle = m === "ats" ? "" : (m === "over" ? " (Over)" : " (Under)");
          cands.push({
            id: `${sport}-${vk || "any"}-${rk || "any"}-${st.k}-${m}`,
            title: `${who} ${st.label}${mkTitle}`,
            market: m,
            f: baseF,
            conditions: conds,
            minN: isNba ? 25 : 40
          });
        }
      }
    }
  }

  // 2) Active Team & Opponent specific spots (like "Jaguars at home as favorites" or "Fade Jazz on 1 day rest")
  const teamRoles = [
    { k: "home", label: "at home", f: { venue: "home" }, c: ["The team is at home."] },
    { k: "road", label: "on the road", f: { venue: "road" }, c: ["The team is on the road."] },
    { k: "fav", label: "as favorites", f: { role: "fav" }, c: ["The team is favored to win."] },
    { k: "dog", label: "as underdogs", f: { role: "dog" }, c: ["The team is the underdog."] },
    { k: "home_fav", label: "as home favorites", f: { venue: "home", role: "fav" }, c: ["The team is at home.", "The team is favored to win."] },
    { k: "road_dog", label: "as road underdogs", f: { venue: "road", role: "dog" }, c: ["The team is on the road.", "The team is the underdog."] },
    { k: "after_loss", label: "after a loss", f: { prev: "l" }, c: ["The team lost its previous game."] },
    ...(isNba ? [
      { k: "1d", label: "on 1 day rest", f: { rest: "1d" }, c: ["The team is on = 1 day rest."] },
      { k: "after_over", label: "after an Over", f: { prevou: "o" }, c: ["The previous game went over the point total."] }
    ] : [])
  ];
  for (const tm of activeTeams) {
    const nm = nick(sport, tm);
    const tmFrom = isNba ? null : String(D.last_season - 2); // last 3 NFL seasons for coach/QB relevance
    for (const tr of teamRoles) {
      const f = { ...(tmFrom ? { from: tmFrom, type: "reg" } : {}), team: tm, ...tr.f };
      const conds = [
        ...(tmFrom ? [`The season is >= ${tmFrom}.`, "The game is in the regular season."] : [`The season is ${D.first_season} to ${D.last_season}.`]),
        `The team is the ${nm}.`,
        ...tr.c
      ];
      for (const m of ["ats", "over", "under"]) {
        const mkTitle = m === "ats" ? "ATS" : (m === "over" ? "Overs" : "Unders");
        cands.push({
          id: `${sport}-tm-${tm}-${tr.k}-${m}`,
          title: `${nm} ${tr.label} (${mkTitle})`,
          market: m,
          f,
          conditions: conds,
          minN: isNba ? 14 : 12
        });
      }
      // Fade opponent spot (e.g. "Fade Jazz on 1 day rest")
      if (tr.k === "1d" || tr.k === "home" || tr.k === "road") {
        const oppF = { ...(tmFrom ? { from: tmFrom, type: "reg" } : {}), opp: tm, ...(tr.k === "1d" ? { rest: "opp1d" } : tr.k === "home" ? { venue: "road" } : { venue: "home" }) };
        const oppConds = [
          ...(tmFrom ? [`The season is >= ${tmFrom}.`, "The game is in the regular season."] : [`The season is ${D.first_season} to ${D.last_season}.`]),
          `The opponent is the ${nm}.`,
          ...(tr.k === "1d" ? ["The opponent is on = 1 day rest."] : tr.k === "home" ? ["The team is on the road."] : ["The team is at home."])
        ];
        cands.push({
          id: `${sport}-fade-${tm}-${tr.k}-ats`,
          title: `Fade the ${nm} ${tr.label}`,
          market: "ats",
          f: oppF,
          conditions: oppConds,
          minN: isNba ? 16 : 14
        });
      }
    }
  }
  return cands;
}

function runSport(sport, history) {
  const gamesFile = path.join(TRENDS_DIR, `${sport}-games.json`);
  const D = readJson(gamesFile);
  if (!D || !D.cols) { console.log(`${sport}: missing ${gamesFile}`); return; }

  const today = etDate(0);
  const todayInt = Number(today.replace(/-/g, ""));
  const recentIds = new Set(
    (history[sport] || [])
      .filter(h => h.date !== today) // allow re-running same day idempotently
      .slice(-7) // avoid repeating any trend featured in the last 7 days
      .map(h => h.id)
  );

  const cands = buildCandidatesForSport(sport, D);
  const hits = [];
  for (const c of cands) {
    const res = evaluateCandidate(sport, D, c, todayInt);
    if (res) hits.push(res);
  }

  // Sort: fresh (not in last 7 days) first, then highest rankScore
  hits.sort((a, b) => {
    const aFresh = recentIds.has(a.id) ? 0 : 1;
    const bFresh = recentIds.has(b.id) ? 0 : 1;
    if (aFresh !== bFresh) return bFresh - aFresh;
    return b.rankScore - a.rankScore;
  });

  // Pick top 6 diverse trends (avoid duplicating exact same team+market twice)
  const picked = [];
  const usedTeamMkt = new Set();
  for (const h of hits) {
    if (picked.length >= 6) break;
    const key = `${h.f.team || h.f.opp || "league"}|${h.market}|${h.activeGames[0]}`;
    if (usedTeamMkt.has(key)) continue;
    usedTeamMkt.add(key);
    picked.push(h);
  }

  // Record today's #1 spotlight in featured-history.json so tomorrow rotates to a different trend
  if (picked.length) {
    history[sport] = (history[sport] || []).filter(h => h.date !== today);
    history[sport].push({ date: today, id: picked[0].id, title: picked[0].title });
    history[sport] = history[sport].slice(-30);
  }

  const out = {
    sport: sport.toUpperCase(),
    date: today,
    updated_at: new Date().toISOString(),
    searched: cands.length,
    found: hits.length,
    note: "Auto-discovered after nightly grading. Rotates daily to highlight fresh active trends. Past results, not predictions.",
    spotlight: picked[0] || null,
    trends: picked
  };
  fs.writeFileSync(path.join(TRENDS_DIR, `daily-spotlight-${sport}.json`), JSON.stringify(out, null, 2) + "\n");
  console.log(`${sport.toUpperCase()} Daily Trend Hunter: searched ${cands.length}, found ${hits.length} active positive spots, picked ${picked.length}` + (picked[0] ? ` | #1: ${picked[0].title} (${picked[0].w}-${picked[0].l}, ${picked[0].pct}%, +${picked[0].units}u) -> Active: ${picked[0].activeGames[0]}` : ""));
}

function main() {
  fs.mkdirSync(TRENDS_DIR, { recursive: true });
  const history = readJson(HIST_FILE, { nfl: [], nba: [] });
  runSport("nba", history);
  runSport("nfl", history);
  fs.writeFileSync(HIST_FILE, JSON.stringify(history, null, 2) + "\n");
}

main();
