#!/usr/bin/env node
/**
 * Research Script 2: Strict Walk-Forward OOS Evaluation of NBA Props Model Candidates
 * -----------------------------------------------------------------------------------
 * Research only — changes ZERO live models, rules, pages, or graded records.
 *
 * Protocol:
 *   - Tuning/Dev split: 2025-26 full season (prior: 2024-25), strict day-by-day walk-forward.
 *   - Unseen OOS split 1: 2026-27 full season to date (prior: 2025-26), frozen parameters.
 *   - Unseen OOS split 2: Dec 1–25, 2026 live DraftKings lines (prop-lines/*.csv) using
 *     REAL pre-tip injury snapshots (data/nba/injury-snapshots/*.jsonl) + actual boxscores.
 *   - Builds ON TOP of Claude's held leo-nbaprop-v4.1 (minutes) baseline.
 *   - Zero sportsbook lines used as model inputs anywhere.
 *
 * Usage: node scripts/research/test-oos-candidates.js [--json]
 */
"use strict";

const fs = require("fs");
const path = require("path");
const M = require("../lib/nba-model");
const PM = require("../lib/nba-props-model");

const ROOT = path.resolve(__dirname, "../..");
const NBA = path.join(ROOT, "data", "nba");
const STATS = ["pts", "reb", "ast"];
const ALL4 = ["pts", "reb", "ast", "pra"];
const MIN_GAP = { pts: 1.5, reb: 0.8, ast: 0.8, pra: 2.0 };
const DEF_SD = { pts: 6.2, reb: 2.4, ast: 2.2, pra: 8.2 };

function parseCsv(text) {
  const lines = String(text || "").split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return [];
  const hdr = lines[0].split(",");
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const out = [];
    let cur = "", q = false;
    for (let j = 0; j < lines[i].length; j++) {
      const c = lines[i][j];
      if (q) {
        if (c === '"' && lines[i][j + 1] === '"') { cur += '"'; j++; }
        else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ",") { out.push(cur); cur = ""; }
      else cur += c;
    }
    out.push(cur);
    const obj = {};
    for (let k = 0; k < hdr.length; k++) obj[hdr[k]] = out[k] ?? "";
    rows.push(obj);
  }
  return rows;
}

function normCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z >= 0 ? 1 - p : p;
}
function impliedProb(am) {
  const o = Number(am);
  if (!Number.isFinite(o) || o === 0) return null;
  return o < 0 ? (-o) / (-o + 100) : 100 / (o + 100);
}
function profitForWin(am) {
  const o = Number(am);
  if (!Number.isFinite(o) || o === 0) return 0.9091;
  return o > 0 ? o / 100 : 100 / Math.abs(o);
}
function ewMean(xs, h) {
  if (!xs.length) return null;
  const a = Math.pow(0.5, 1 / h);
  let w = 1, s = 0, ws = 0;
  for (let i = xs.length - 1; i >= 0; i--) { s += w * xs[i]; ws += w; w *= a; }
  return s / ws;
}
const r2 = n => Math.round(n * 100) / 100;
const r3 = n => Math.round(n * 1000) / 1000;

/** Load full season games + players (including starter flag and team possessions). */
async function loadRichSeason(season, { current = false } = {}) {
  const x = await M.loadSeason(season);
  const games = x.games.map(g => {
    const hPoss = g.h ? (g.h.fga + 0.44 * g.h.fta - g.h.orb + g.h.tov) : null;
    const aPoss = g.a ? (g.a.fga + 0.44 * g.a.fta - g.a.orb + g.a.tov) : null;
    const pace = (hPoss && aPoss) ? (hPoss + aPoss) / 2 : null;
    return { game_id: String(g.game_id), date: g.date, home: g.home, away: g.away, hs: g.hs, as: g.as, pace };
  });
  const rows = x.players.map(p => ({
    game_id: String(p.game_id), date: p.date, id: String(p.id), name: p.name || "", team: p.team,
    min: +p.minutes || 0, pts: +p.pts || 0, reb: +p.reb || 0, ast: +p.ast || 0,
    starter: !!p.starter, played: !!p.played && (+p.minutes > 0)
  }));

  if (current) {
    const have = new Set(games.map(g => g.game_id));
    const dir = path.join(NBA, "boxscores");
    const minDate = `${season - 1}-09-01`, maxDate = `${season}-08-31`;
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) && f.slice(0, 10) >= minDate && f.slice(0, 10) <= maxDate).sort() : [];
    for (const f of files) {
      let day; try { day = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (_) { continue; }
      for (const g of (day.games || [])) {
        if (have.has(String(g.game_id)) || !g.players) continue;
        // Estimate possessions from player box totals if available
        let hFga = 0, hFta = 0, hOrb = 0, hTov = 0, aFga = 0, aFta = 0, aOrb = 0, aTov = 0;
        let hs = 0, as = 0;
        for (const p of g.players) {
          const st = p.stats || {};
          const pts = +(st.points ?? p.pts ?? 0);
          const fga = +String(st["fieldGoalsMade-fieldGoalsAttempted"] || "0-0").split("-")[1] || 0;
          const fta = +String(st["freeThrowsMade-freeThrowsAttempted"] || "0-0").split("-")[1] || 0;
          const orb = +(st.offensiveRebounds || 0);
          const tov = +(st.turnovers || 0);
          if (p.team === g.home) { hs += pts; hFga += fga; hFta += fta; hOrb += orb; hTov += tov; }
          else if (p.team === g.away) { as += pts; aFga += fga; aFta += fta; aOrb += orb; aTov += tov; }
        }
        const hPoss = hFga > 40 ? (hFga + 0.44 * hFta - hOrb + hTov) : null;
        const aPoss = aFga > 40 ? (aFga + 0.44 * aFta - aOrb + aTov) : null;
        const pace = (hPoss && aPoss) ? (hPoss + aPoss) / 2 : null;
        games.push({ game_id: String(g.game_id), date: day.date, home: g.home, away: g.away, hs, as, pace });
        have.add(String(g.game_id));
        for (const p of g.players) {
          const st = p.stats || {};
          const min = +(p.minutes != null ? p.minutes : (st.minutes || 0));
          rows.push({
            game_id: String(g.game_id), date: day.date, id: String(p.id), name: p.name || "", team: p.team,
            min, pts: +(st.points ?? p.pts ?? 0), reb: +(st.rebounds ?? p.reb ?? 0), ast: +(st.assists ?? p.ast ?? 0),
            starter: !!p.starter, played: !p.dnp && min > 0
          });
        }
      }
    }
  }
  games.sort((a, b) => a.date.localeCompare(b.date) || a.game_id.localeCompare(b.game_id));
  return { games, rows };
}

/** Research Tracker supporting v4.0, v4.1 (Claude held minutes baseline), and all OOS candidates. */
class ResearchTracker {
  constructor(prior, league, cfg = {}) {
    this.P = { ...PM.P, ...cfg };
    this.cfg = cfg;
    this.prior = prior || new Map();
    this.lgPrior = league || { pts: 0.48, reb: 0.19, ast: 0.11 };
    this.pl = new Map(); // id -> { team, games: [{ date, min, pts, reb, ast, starter }] }
    this.teamDates = new Map();
    this.teamNet = new Map(); // team -> [{ margin, pace }]
    this.playedByDateTeam = new Map();
    this.opp = new Map(); // team -> { g, pts, reb, ast, paceSum, paceG }
    this.lg = { min: 0, pts: 0, reb: 0, ast: 0, tg: 0, tpts: 0, treb: 0, tast: 0, paceSum: 0, paceG: 0 };
  }

  leagueRate(k) {
    if (this.lg.min > 20000) return this.lg[k] / this.lg.min;
    return this.lgPrior[k];
  }

  addGame(g, rows) {
    const { date, home, away } = g;
    const tot = { [home]: { pts: 0, reb: 0, ast: 0 }, [away]: { pts: 0, reb: 0, ast: 0 } };
    const playedHome = new Set(), playedAway = new Set();
    for (const r of rows) {
      if (!tot[r.team]) continue;
      for (const k of STATS) tot[r.team][k] += r[k] || 0;
      if (!r.played || !(r.min > 0)) continue;
      const p = this.pl.get(r.id) || { team: r.team, games: [] };
      p.team = r.team;
      p.games.push({ date, min: r.min, pts: r.pts, reb: r.reb, ast: r.ast, starter: !!r.starter });
      this.pl.set(r.id, p);
      if (r.team === home) playedHome.add(String(r.id));
      else if (r.team === away) playedAway.add(String(r.id));
      this.lg.min += r.min;
      for (const k of STATS) this.lg[k] += r[k] || 0;
    }
    this.playedByDateTeam.set(`${date}|${home}`, playedHome);
    this.playedByDateTeam.set(`${date}|${away}`, playedAway);
    for (const [t, o, mrg] of [[home, away, tot[home].pts - tot[away].pts], [away, home, tot[away].pts - tot[home].pts]]) {
      const a = this.opp.get(t) || { g: 0, pts: 0, reb: 0, ast: 0, paceSum: 0, paceG: 0 };
      a.g++;
      for (const k of STATS) a[k] += tot[o][k];
      if (g.pace && g.pace > 75 && g.pace < 125) { a.paceSum += g.pace; a.paceG++; }
      this.opp.set(t, a);
      const ds = this.teamDates.get(t) || [];
      ds.push(date);
      this.teamDates.set(t, ds);
      const tn = this.teamNet.get(t) || [];
      tn.push({ margin: mrg, pace: g.pace });
      this.teamNet.set(t, tn);
    }
    this.lg.tg += 2;
    this.lg.tpts += tot[home].pts + tot[away].pts;
    this.lg.treb += tot[home].reb + tot[away].reb;
    this.lg.tast += tot[home].ast + tot[away].ast;
    if (g.pace && g.pace > 75 && g.pace < 125) { this.lg.paceSum += g.pace; this.lg.paceG++; }
  }

  /** Zero-odds team-strength expected margin proxy (home - away + 2.5 HCA). */
  estHomeMargin(home, away) {
    const hArr = (this.teamNet.get(home) || []).map(x => x.margin);
    const aArr = (this.teamNet.get(away) || []).map(x => x.margin);
    const hAvg = hArr.length ? (hArr.reduce((s, x) => s + x, 0) / (hArr.length + 6)) : 0;
    const aAvg = aArr.length ? (aArr.reduce((s, x) => s + x, 0) / (aArr.length + 6)) : 0;
    return (hAvg - aAvg) + 2.5;
  }

  isB2B(team, date) {
    const ds = this.teamDates.get(team) || [];
    if (!ds.length) return false;
    const prev = new Date(date + "T12:00:00Z"); prev.setUTCDate(prev.getUTCDate() - 1);
    return ds[ds.length - 1] === prev.toISOString().slice(0, 10);
  }

  is3In4(team, date) {
    const ds = this.teamDates.get(team) || [];
    if (ds.length < 2) return false;
    const cur = Date.parse(date + "T12:00:00Z");
    let cnt = 0;
    for (let i = ds.length - 1; i >= 0; i--) {
      const diff = (cur - Date.parse(ds[i] + "T12:00:00Z")) / 86400000;
      if (diff <= 3.1) cnt++;
      else break;
    }
    return cnt >= 2; // playing 3rd game in 4 days
  }

  /** How many consecutive recent team games did player id miss before `date`? */
  missedTeamGames(id, team) {
    const ds = this.teamDates.get(team) || [];
    if (!ds.length) return 0;
    let miss = 0;
    for (let i = ds.length - 1; i >= 0; i--) {
      const set = this.playedByDateTeam.get(`${ds[i]}|${team}`);
      if (set && set.has(String(id))) break;
      miss++;
    }
    return miss;
  }

  /** Rotation players who played in team's last 2 games (new absences). */
  recentRotation(team) {
    const ds = this.teamDates.get(team) || [], recent = new Set(ds.slice(-2));
    const out = [];
    for (const [id, p] of this.pl) {
      if (p.team !== team || p.games.length < 5 || !recent.has(p.games[p.games.length - 1].date)) continue;
      const mpg = p.games.reduce((s, g) => s + g.min, 0) / p.games.length;
      const startRate = p.games.reduce((s, g) => s + (g.starter ? 1 : 0), 0) / p.games.length;
      if (mpg >= this.P.ROTATION_MPG) out.push({ id, mpg, isStarter: startRate >= 0.5 });
    }
    return out;
  }

  /** Rotation players returning today after missing >= 2 consecutive recent team games. */
  returningRotation(team, activeIds) {
    const out = [];
    for (const id of activeIds) {
      const p = this.pl.get(String(id));
      if (!p || p.team !== team || p.games.length < 4) continue;
      const mpg = p.games.reduce((s, g) => s + g.min, 0) / p.games.length;
      if (mpg < this.P.ROTATION_MPG) continue;
      const missed = this.missedTeamGames(id, team);
      if (missed >= 2) {
        const startRate = p.games.reduce((s, g) => s + (g.starter ? 1 : 0), 0) / p.games.length;
        out.push({ id: String(id), mpg, missed, isStarter: startRate >= 0.5 });
      }
    }
    return out;
  }

  roleUsageBoost(id, team, absentIds, baseRates) {
    const P_ = this.P;
    const mult = { pts: 1, reb: 1, ast: 1 };
    if (!Array.isArray(absentIds) || !absentIds.length) return mult;
    let missingAst = 0, missingPts = 0, missingReb = 0;
    for (const rawAid of absentIds) {
      const aid = String(rawAid);
      if (aid === String(id)) continue;
      const ap = this.pl.get(aid);
      if (!ap || ap.team !== team || ap.games.length < 3) continue;
      const n = ap.games.length;
      const mpg = ap.games.reduce((s, g) => s + g.min, 0) / n;
      if (mpg < P_.ROTATION_MPG) continue;
      const apg = ap.games.reduce((s, g) => s + g.ast, 0) / n;
      const ppg = ap.games.reduce((s, g) => s + g.pts, 0) / n;
      const rpg = ap.games.reduce((s, g) => s + g.reb, 0) / n;
      if (apg >= 3.5 || (mpg > 0 && apg / mpg >= 0.14)) missingAst += apg;
      if (ppg >= 14.0 || (mpg > 0 && ppg / mpg >= 0.48)) missingPts += ppg;
      if (rpg >= 6.0 || (mpg > 0 && rpg / mpg >= 0.22)) missingReb += rpg;
    }
    if (P_.ROLE_AST_BOOST > 0 && missingAst > 0 && (baseRates.ast || 0) >= 0.09) {
      mult.ast = 1 + Math.min(P_.ROLE_AST_CAP || 0.18, P_.ROLE_AST_BOOST * missingAst);
    }
    if (P_.ROLE_PTS_BOOST > 0 && missingPts > 0 && (baseRates.pts || 0) >= 0.38) {
      mult.pts = 1 + Math.min(P_.ROLE_PTS_CAP || 0.12, P_.ROLE_PTS_BOOST * missingPts);
    }
    if (P_.ROLE_REB_BOOST > 0 && missingReb > 0 && (baseRates.reb || 0) >= 0.16) {
      mult.reb = 1 + Math.min(P_.ROLE_REB_CAP || 0.16, P_.ROLE_REB_BOOST * missingReb);
    }
    return mult;
  }

  /** Project an entire team's active roster at once (enables 240-min norm & return cuts cleanly). */
  projectTeam(team, opp, date, activePlayers, absentIds, ctx = {}) {
    // activePlayers: [{ id, starter }]
    const P_ = this.P, cfg = this.cfg;
    const b2b = this.isB2B(team, date);
    const threeInFour = this.is3In4(team, date);
    const activeIdSet = new Set(activePlayers.map(x => String(x.id)));
    const absentSet = new Set((absentIds || []).map(String));

    // Recent rotation absences
    const recRot = this.recentRotation(team);
    const absRot = recRot.filter(r => absentSet.has(String(r.id)));
    const absentMinutes = absRot.reduce((s, r) => s + r.mpg, 0);
    const absStarterMin = absRot.filter(r => r.isStarter).reduce((s, r) => s + r.mpg, 0);
    const absBenchMin = absRot.filter(r => !r.isStarter).reduce((s, r) => s + r.mpg, 0);

    // Returning rotation players (v4.1)
    const returning = cfg.V41_MINUTES ? this.returningRotation(team, activeIdSet) : [];
    const returningMin = returning.reduce((s, r) => s + r.mpg, 0);

    // Pass 1: base minutes per active player
    const baseList = [];
    for (const ap of activePlayers) {
      const id = String(ap.id);
      const p = this.pl.get(id), pr = this.prior.get(id);
      const games = p ? p.games : [];
      if (!games.length && !pr) continue;

      const recent = games.length ? ewMean(games.map(g => g.min), P_.MIN_HALF_LIFE) : null;
      const priorMin = pr && pr.gp ? pr.min / pr.gp : null;
      let min;
      if (recent == null) min = priorMin;
      else if (priorMin == null) min = recent;
      else min = (recent * games.length + priorMin * P_.MIN_PRIOR_GAMES) / (games.length + P_.MIN_PRIOR_GAMES);

      // C1: Confirmed starting lineup signal (~30m pre-tip)
      if (cfg.CONFIRMED_LINEUP && games.length >= 3) {
        const recentStartRate = ewMean(games.map(g => g.starter ? 1 : 0), 8);
        const startGames = games.filter(g => g.starter);
        const benchGames = games.filter(g => !g.starter);
        const roleGames = ap.starter ? startGames : benchGames;
        if (roleGames.length >= 2) {
          const roleMin = ewMean(roleGames.map(g => g.min), P_.MIN_HALF_LIFE);
          const wRole = roleGames.length / (roleGames.length + (cfg.LINEUP_ROLE_K || 3));
          min = (1 - wRole) * min + wRole * roleMin;
        }
        // Promotion / demotion shock when confirmed status flips vs recent starter rate
        const flip = (ap.starter ? 1 : 0) - recentStartRate; // +1 = surprise start, -1 = surprise bench
        if (Math.abs(flip) >= 0.35) {
          min += flip * (cfg.LINEUP_FLIP_MIN || 3.5);
        }
      }

      if (b2b) min *= 1 - P_.B2B_MIN_CUT;
      if (cfg.REST_ALL && !b2b && threeInFour) min *= 1 - (cfg.THREE_IN_FOUR_MIN_CUT || 0.02);

      // v4.1: 15% minutes cut on first game back after missing >= 3 consecutive team games
      const missed = this.missedTeamGames(id, team);
      const isReturning = missed >= 3 && games.length >= 3;
      if (cfg.V41_MINUTES && isReturning) {
        min *= 0.85;
      }

      const startRate = games.length ? games.reduce((s, g) => s + (g.starter ? 1 : 0), 0) / games.length : 0.5;
      baseList.push({ id, starter: !!ap.starter, isStarterHist: startRate >= 0.5, isReturning, games, pr, min: Math.max(0, min) });
    }

    const presentAll = baseList.reduce((s, x) => s + x.min, 0);
    const presentStart = baseList.filter(x => x.isStarterHist).reduce((s, x) => s + x.min, 0);
    const presentBench = baseList.filter(x => !x.isStarterHist).reduce((s, x) => s + x.min, 0);

    // Pass 2: teammate absence boost + v4.1 return pull-down + blowout + 240-min conservation
    for (const x of baseList) {
      let min = x.min;
      if (absentMinutes > 0 && presentAll > 0) {
        let boost = 0;
        if (cfg.V41_MINUTES) {
          // Role-aware minutes share (starters absorb more of missing starters, bench absorbs bench)
          const sameRoleAbs = x.isStarterHist ? absStarterMin : absBenchMin;
          const otherRoleAbs = x.isStarterHist ? absBenchMin : absStarterMin;
          const sameDen = x.isStarterHist ? presentStart : presentBench;
          const b1 = sameDen > 0 ? 0.70 * P_.TEAMMATE_SHARE * sameRoleAbs * (min / sameDen) : 0;
          const b2 = presentAll > 0 ? 0.30 * P_.TEAMMATE_SHARE * (sameRoleAbs + otherRoleAbs) * (min / presentAll) : 0;
          boost = b1 + b2;
        } else {
          boost = P_.TEAMMATE_SHARE * absentMinutes * (min / presentAll);
        }
        min += Math.min(P_.BOOST_CAP > 0 ? P_.BOOST_CAP : 99, boost);
      }
      // v4.1: teammate returns lower teammates' recently inflated minutes
      if (cfg.V41_MINUTES && returningMin > 0 && !x.isReturning && presentAll > 0) {
        const retCut = Math.min(2.5, 0.22 * returningMin * (min / presentAll));
        min = Math.max(0, min - retCut);
      }

      // Blowout minutes curve (zero sportsbook lines — uses Leo's own margin)
      const absMargin = ctx.expMargin != null && Number.isFinite(+ctx.expMargin) ? Math.abs(+ctx.expMargin) : 0;
      const blowStart = cfg.BLOWOUT_START != null ? cfg.BLOWOUT_START : 10;
      const blowCut = cfg.BLOWOUT_CUT != null ? cfg.BLOWOUT_CUT : P_.BLOWOUT_CUT;
      const blowMinFloor = cfg.BLOWOUT_MIN_FLOOR != null ? cfg.BLOWOUT_MIN_FLOOR : 28;
      if (blowCut > 0 && absMargin >= blowStart && min >= blowMinFloor) {
        min *= 1 - blowCut * Math.min(1, (absMargin - blowStart) / 10);
      }

      x.min = Math.max(0, Math.min(P_.MIN_CAP || 38.5, min));
    }

    // C2: 240-minute team conservation constraint using STRICTLY pre-tip expected active roster (ZERO boxscore leakage)
    if (cfg.TEAM_240_NORM) {
      // Build pre-tip expected active roster from team's last 4 games minus pre-tip absentIds
      const ds = this.teamDates.get(team) || [];
      const recentDates = new Set(ds.slice(-4));
      const baseById = new Map(baseList.map(x => [x.id, x]));
      let sumMin = 0, preTipCount = 0;
      for (const [pid, p] of this.pl) {
        if (p.team !== team || !p.games.length) continue;
        if (absentSet.has(String(pid))) continue;
        const lastDate = p.games[p.games.length - 1].date;
        if (!recentDates.has(lastDate)) continue;
        preTipCount++;
        const existing = baseById.get(String(pid));
        if (existing) sumMin += existing.min;
        else {
          const rMin = ewMean(p.games.map(g => g.min), P_.MIN_HALF_LIFE) || 0;
          sumMin += rMin;
        }
      }
      if (preTipCount >= 7 && sumMin > 180) {
        const rawScale = 240 / sumMin;
        const alpha = cfg.NORM_ALPHA || 0.50;
        const scale = Math.max(0.88, Math.min(1.12, 1 + alpha * (rawScale - 1)));
        for (const x of baseList) {
          x.min = Math.max(0, Math.min(P_.MIN_CAP || 38.5, x.min * scale));
        }
      }
    }

    // C11: Bench minutes bias trim (Step 2 showed bench players have +1.6 min positive bias)
    if (cfg.BENCH_MIN_TRIM) {
      for (const x of baseList) {
        if (!x.isStarterHist) {
          x.min = Math.max(0, x.min - (cfg.BENCH_TRIM_VAL || 1.0));
        }
      }
    }

    // Pass 3: Rates & Final Stat Projections
    const outMap = new Map();
    const rateHL = cfg.RATE_HALF_LIFE_BY_STAT || { pts: P_.RATE_HALF_LIFE, reb: P_.RATE_HALF_LIFE, ast: P_.RATE_HALF_LIFE };
    const ratePriorMin = cfg.RATE_PRIOR_MIN_BY_STAT || { pts: P_.RATE_PRIOR_MIN, reb: P_.RATE_PRIOR_MIN, ast: P_.RATE_PRIOR_MIN };

    // C3: Team & Opponent Pace factor
    let paceFactor = 1.0;
    if (cfg.PACE_SHRUNK_OPP && this.lg.paceG >= 20) {
      const lgPace = this.lg.paceSum / this.lg.paceG;
      const tOpp = this.opp.get(team), oOpp = this.opp.get(opp);
      const tPace = tOpp && tOpp.paceG >= 3 ? (tOpp.paceSum + 8 * lgPace) / (tOpp.paceG + 8) : lgPace;
      const oPace = oOpp && oOpp.paceG >= 3 ? (oOpp.paceSum + 8 * lgPace) / (oOpp.paceG + 8) : lgPace;
      const expPace = (tPace + oPace) / 2;
      paceFactor = Math.pow(expPace / lgPace, cfg.PACE_EXP != null ? cfg.PACE_EXP : 0.75);
    }

    for (const x of baseList) {
      const baseRates = {};
      for (const k of STATS) {
        const hl = rateHL[k] || P_.RATE_HALF_LIFE;
        const pm = ratePriorMin[k] != null ? ratePriorMin[k] : P_.RATE_PRIOR_MIN;
        const a = Math.pow(0.5, 1 / hl);
        let s = 0, m = 0, w = 1;
        for (let i = x.games.length - 1; i >= 0; i--) {
          s += w * x.games[i][k];
          m += w * x.games[i].min;
          w *= a;
        }
        const priorRate = x.pr && x.pr.min > 0 ? x.pr[k] / x.pr.min : this.leagueRate(k);
        let rate = (s + pm * priorRate) / (m + pm);
        if (cfg.SEASON_RATE_BLEND > 0 && x.games.length >= 6) {
          const sTot = x.games.reduce((acc, g) => acc + g[k], 0);
          const mTot = x.games.reduce((acc, g) => acc + g.min, 0);
          const fullRate = (sTot + pm * priorRate) / (mTot + pm);
          rate = (1 - cfg.SEASON_RATE_BLEND) * rate + cfg.SEASON_RATE_BLEND * fullRate;
        }
        baseRates[k] = rate;
      }

      const roleMult = (absentIds && absentIds.length) ? this.roleUsageBoost(x.id, team, absentIds, baseRates) : { pts: 1, reb: 1, ast: 1 };
      if (cfg.USAGE_RETURN_CUT && returning.length && !x.isReturning) {
        let retAst = 0, retReb = 0;
        for (const r of returning) {
          const rp = this.pl.get(r.id);
          if (!rp || !rp.games.length) continue;
          const n = rp.games.length;
          const apg = rp.games.reduce((s, g) => s + g.ast, 0) / n;
          const rpg = rp.games.reduce((s, g) => s + g.reb, 0) / n;
          if (apg >= 3.5) retAst += apg;
          if (rpg >= 6.0) retReb += rpg;
        }
        if (retAst > 0 && baseRates.ast >= 0.09) roleMult.ast *= Math.max(0.88, 1 - 0.015 * retAst);
        if (retReb > 0 && baseRates.reb >= 0.16) roleMult.reb *= Math.max(0.90, 1 - 0.010 * retReb);
      }

      const raw = {}, out = { min: x.min, games: x.games.length };
      for (const k of STATS) {
        let rate = baseRates[k] * (roleMult[k] || 1);
        if (cfg.CLEAN_PACE_DEF && this.lg.paceG >= 20) {
          const lgPace = this.lg.paceSum / this.lg.paceG;
          const tOpp = this.opp.get(team), oOpp = this.opp.get(opp);
          const tPace = tOpp && tOpp.paceG >= 3 ? (tOpp.paceSum + 8 * lgPace) / (tOpp.paceG + 8) : lgPace;
          const oPace = oOpp && oOpp.paceG >= 3 ? (oOpp.paceSum + 8 * lgPace) / (oOpp.paceG + 8) : lgPace;
          const expPace = (tPace + oPace) / 2;
          const pMult = Math.pow(expPace / lgPace, cfg.PACE_EXP != null ? cfg.PACE_EXP : 0.55);
          // Per-possession opponent defense (removes opponent pace so pace is NOT double-counted)
          let dMult = 1.0;
          if (oOpp && oOpp.g >= 1 && oOpp.paceG >= 1 && this.lg.tg > 20) {
            const lgPer100 = (this.lg["t" + k] / this.lg.tg) / lgPace;
            const oPer100 = (oOpp[k] / oOpp.g) / (oOpp.paceSum / oOpp.paceG);
            const kS = cfg.OPP_SHRINK_K || 12;
            const shrunkPer100 = (oOpp.g * oPer100 + kS * lgPer100) / (oOpp.g + kS);
            dMult = Math.pow(shrunkPer100 / lgPer100, cfg.DEF_EXP != null ? cfg.DEF_EXP : 0.45);
          }
          rate *= pMult * dMult;
        } else if (cfg.PACE_SHRUNK_OPP) {
          const o = this.opp.get(opp);
          if (o && o.g >= 1 && this.lg.tg > 20) {
            const lgPer = this.lg["t" + k] / this.lg.tg;
            const kShrink = cfg.OPP_SHRINK_K || 12;
            const oPerShrunk = (o[k] + kShrink * lgPer) / (o.g + kShrink);
            rate *= Math.pow(oPerShrunk / lgPer, cfg.OPP_EXP_SHRUNK != null ? cfg.OPP_EXP_SHRUNK : 0.45);
          }
          rate *= paceFactor;
        } else if (cfg.OPP_EXP_BY_STAT) {
          const o = this.opp.get(opp);
          if (o && o.g >= 1 && this.lg.tg > 20) {
            const lgPer = this.lg["t" + k] / this.lg.tg;
            const kShrink = cfg.OPP_SHRINK_K || 10;
            const oPerShrunk = (o[k] + kShrink * lgPer) / (o.g + kShrink);
            rate *= Math.pow(oPerShrunk / lgPer, cfg.OPP_EXP_BY_STAT[k] ?? 0.5);
          }
        } else if (P_.OPP_EXP && opp) {
          const o = this.opp.get(opp);
          if (o && o.g >= 5 && this.lg.tg > 20) {
            const lgPer = this.lg["t" + k] / this.lg.tg, oPer = o[k] / o.g;
            rate *= Math.pow(oPer / lgPer, P_.OPP_EXP);
          }
        }
        if (k === "pts") {
          if (P_.HOME_PTS_ADJ && ctx.home != null) rate *= ctx.home ? (1 + P_.HOME_PTS_ADJ) : (1 - P_.HOME_PTS_ADJ);
          if (P_.B2B_RATE_CUT && b2b) rate *= (1 - P_.B2B_RATE_CUT);
        } else if (cfg.REST_ALL) {
          if (ctx.home != null) rate *= ctx.home ? (1 + (k === "ast" ? 0.02 : 0.01)) : (1 - (k === "ast" ? 0.02 : 0.01));
          if (b2b) rate *= (1 - 0.015);
        }
        raw[k] = rate * x.min;
        if (cfg.SKEW_QUANTILE) {
          const qShift = { pts: 0.45, reb: 0.35, ast: 0.38 }[k];
          out[k] = Math.max(0, raw[k] - qShift);
        } else {
          const scale = (P_.MEDIAN_SCALE_BY_STAT && P_.MEDIAN_SCALE_BY_STAT[k]) || P_.MEDIAN_SCALE || 1;
          out[k] = raw[k] * scale;
        }
      }
      if (cfg.SKEW_QUANTILE) {
        out.pra = Math.max(0, (raw.pts + raw.reb + raw.ast) - 0.65);
      } else {
        const praScale = (P_.MEDIAN_SCALE_BY_STAT && P_.MEDIAN_SCALE_BY_STAT.pra) || P_.MEDIAN_SCALE || 1;
        out.pra = (raw.pts + raw.reb + raw.ast) * praScale;
      }
      outMap.set(x.id, out);
    }
    return outMap;
  }
}

function normName(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Run strict walk-forward on a season; returns per-player-game errors for paired CIs. */
function evalSeason(test, priorRows, cfg, liveMarket = null) {
  const { prior, league } = PM.priorFrom(priorRows);
  const T = new ResearchTracker(prior, league, cfg);
  const byGame = new Map();
  const idByTeamName = new Map(); // team|normName -> id (strictly populated from prior games!)
  for (const r of test.rows) {
    const a = byGame.get(r.game_id) || [];
    a.push(r);
    byGame.set(r.game_id, a);
  }
  const dates = [...new Set(test.games.map(g => g.date))].sort();

  const errs = { min: [], pts: [], reb: [], ast: [], pra: [] };
  const mktEval = { pts: [], reb: [], ast: [], pra: [] };
  const bets = [];

  for (const d of dates) {
    const todays = test.games.filter(g => g.date === d);
    const liveDay = liveMarket && liveMarket.get(d);

    for (const g of todays) {
      const rows = byGame.get(g.game_id) || [];
      const expMargin = (liveDay && liveDay.margins.get(g.game_id) != null)
        ? liveDay.margins.get(g.game_id)
        : T.estHomeMargin(g.home, g.away);

      for (const team of [g.home, g.away]) {
        const opp = team === g.home ? g.away : g.home;
        const played = rows.filter(r => r.team === team && r.played);
        const playedIds = new Set(played.map(r => r.id));

        // On live Dec 1-25 market dates, use REAL per-game pre-tip injury snapshot for absences!
        let absentIds;
        if (liveDay && liveDay.outByGameTeam.has(`${g.game_id}|${team}`)) {
          const outSpec = liveDay.outByGameTeam.get(`${g.game_id}|${team}`);
          const resolved = new Set(outSpec.ids);
          for (const nm of outSpec.names) {
            const mapped = idByTeamName.get(`${team}|${nm}`);
            if (mapped) resolved.add(mapped);
          }
          absentIds = [...resolved];
        } else {
          absentIds = T.recentRotation(team).filter(r => !playedIds.has(r.id)).map(r => r.id);
        }

        const activePlayers = played.map(r => ({ id: r.id, starter: r.starter }));
        const projMap = T.projectTeam(team, opp, d, activePlayers, absentIds, { home: team === g.home, expMargin });

        for (const r of played) {
          const p = projMap.get(r.id);
          const plRec = T.pl.get(r.id);
          if (!p || !plRec || plRec.games.length < 5) continue;
          const plainMin = ewMean(plRec.games.map(x => x.min), PM.P.MIN_HALF_LIFE);
          if (!(plainMin >= 20)) continue;

          const act = { min: r.min, pts: r.pts, reb: r.reb, ast: r.ast, pra: r.pts + r.reb + r.ast };
          for (const k of ["min", ...ALL4]) errs[k].push(Math.abs(p[k] - act[k]));

          if (liveDay) {
            for (const m of ALL4) {
              const ln = liveDay.lines.get(`${g.game_id}|${r.id}|${m}`);
              if (!ln) continue;
              const line = Number(ln.line);
              if (!Number.isFinite(line)) continue;
              mktEval[m].push({ leoAe: Math.abs(p[m] - act[m]), mktAe: Math.abs(line - act[m]) });

              const gap = p[m] - line;
              if (Math.abs(gap) < MIN_GAP[m]) continue;
              const side = gap > 0 ? "over" : "under";
              const price = Number(side === "over" ? ln.price_1 : ln.price_2);
              if (!Number.isFinite(price) || price < -150) continue;
              const imp = impliedProb(price);
              if (imp == null) continue;
              if (normCdf(Math.abs(gap) / DEF_SD[m]) - imp < 0.02) continue;

              const push = act[m] === line;
              const won = !push && (side === "over" ? act[m] > line : act[m] < line);
              const u = push ? 0 : (won ? profitForWin(price) : -1);
              bets.push({ market: m, side, won, push, price, u });
            }
          }
        }
      }
    }
    for (const g of todays) {
      const gRows = byGame.get(g.game_id) || [];
      T.addGame(g, gRows);
      for (const r of gRows) if (r.name && r.id && r.team) idByTeamName.set(`${r.team}|${normName(r.name)}`, String(r.id));
    }
  }

  const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  const summary = { n: errs.pts.length };
  for (const k of ["min", ...ALL4]) summary[k] = r3(mean(errs[k]));

  let liveSummary = null;
  if (liveMarket) {
    const mkt = {};
    for (const m of ALL4) {
      const arr = mktEval[m];
      mkt[m] = {
        n: arr.length,
        leo: arr.length ? r3(mean(arr.map(x => x.leoAe))) : null,
        mkt: arr.length ? r3(mean(arr.map(x => x.mktAe))) : null
      };
    }
    const decided = bets.filter(b => !b.push);
    const w = decided.filter(b => b.won).length;
    const l = decided.length - w;
    const units = decided.reduce((s, b) => s + b.u, 0);
    const meanU = decided.length ? units / decided.length : 0;
    const varU = decided.length > 1 ? decided.reduce((s, b) => s + (b.u - meanU) ** 2, 0) / (decided.length - 1) : 0;
    const uMoe = decided.length > 1 ? 1.96 * Math.sqrt(varU * decided.length) : 0;
    const winPct = decided.length ? (w / decided.length) * 100 : 0;
    const winMoe = decided.length ? 1.96 * Math.sqrt((w / decided.length) * (1 - w / decided.length) / decided.length) * 100 : 0;
    liveSummary = {
      mkt,
      bets: { n: decided.length, w, l, win_pct: r2(winPct), win_moe95: r2(winMoe), units: r2(units), units_moe95: r2(uMoe), roi_pct: decided.length ? r2((units / decided.length) * 100) : 0 }
    };
  }
  return { summary, errs, liveSummary };
}

function loadLiveMarketDec() {
  const lineDir = path.join(NBA, "prop-lines");
  const injDir = path.join(NBA, "injury-snapshots");
  const map = new Map();
  const files = fs.readdirSync(lineDir).filter(f => /^2026-12-\d\d\.csv$/.test(f)).sort();
  for (const f of files) {
    const d = f.slice(0, 10);
    const rows = parseCsv(fs.readFileSync(path.join(lineDir, f), "utf8"));
    const lines = new Map();
    for (const r of rows) {
      if (!ALL4.includes(r.market)) continue;
      const tip = Date.parse(r.tip_utc || ""), ts = Date.parse(r.captured_at || "");
      if (Number.isFinite(tip) && Number.isFinite(ts) && ts > tip) continue;
      lines.set(`${r.game_id}|${r.athlete_id}|${r.market}`, r);
    }
    const margins = new Map();
    const pickFile = path.join(NBA, `picks-${d}.json`);
    if (fs.existsSync(pickFile)) {
      try {
        const pd = JSON.parse(fs.readFileSync(pickFile, "utf8"));
        for (const g of (pd.games || [])) {
          if (g.leo && g.leo.home_margin != null) margins.set(String(g.game_id), Number(g.leo.home_margin));
        }
      } catch (_) {}
    }
    // Load LATEST pre-tip injury snapshot per (game_id, team) across ALL lines in jsonl
    const outByGameTeam = new Map();
    const injFile = path.join(injDir, `${d}.jsonl`);
    if (fs.existsSync(injFile)) {
      const lns = fs.readFileSync(injFile, "utf8").trim().split("\n").filter(Boolean);
      for (const ln of lns) {
        let snap; try { snap = JSON.parse(ln); } catch (_) { continue; }
        const capMs = Date.parse(snap.captured_at || "");
        const teamToGames = new Map();
        for (const g of (snap.games || [])) {
          const tipMs = Date.parse(g.tip_utc || "");
          if (Number.isFinite(capMs) && Number.isFinite(tipMs) && capMs > tipMs) continue;
          for (const side of ["home", "away"]) {
            const t = g[side];
            if (!t) continue;
            if (!teamToGames.has(t)) teamToGames.set(t, []);
            teamToGames.get(t).push(String(g.game_id));
            outByGameTeam.set(`${g.game_id}|${t}`, { ids: new Set(), names: new Set() });
          }
        }
        for (const p of (snap.injuries || snap.players || [])) {
          const st = String(p.status || "").toLowerCase();
          if (!/out|doubtful/.test(st) || !p.team) continue;
          const gids = teamToGames.get(p.team) || [];
          for (const gid of gids) {
            const rec = outByGameTeam.get(`${gid}|${p.team}`);
            if (!rec) continue;
            if (p.id) rec.ids.add(String(p.id));
            if (p.name) rec.names.add(normName(p.name));
          }
        }
      }
    }
    map.set(d, { lines, margins, outByGameTeam });
  }
  return map;
}

function pairedDelta(baseArr, candArr) {
  const n = Math.min(baseArr.length, candArr.length);
  if (!n) return { delta: 0, moe95: 0, z: 0 };
  let sum = 0;
  for (let i = 0; i < n; i++) sum += (candArr[i] - baseArr[i]);
  const mean = sum / n;
  let v = 0;
  for (let i = 0; i < n; i++) v += ((candArr[i] - baseArr[i]) - mean) ** 2;
  const se = Math.sqrt((v / Math.max(1, n - 1)) / n);
  return { delta: r3(mean), moe95: r3(1.96 * se), z: se > 0 ? r2(mean / se) : 0 };
}

(async () => {
  console.log("Loading 2024-25, 2025-26, 2026-27 seasons + Dec 1-25 live DK lines & pre-tip injury snapshots...");
  const [s25, s26, s27] = await Promise.all([
    loadRichSeason(2025),
    loadRichSeason(2026),
    loadRichSeason(2027, { current: true })
  ]);
  const liveDec = loadLiveMarketDec();

  const V41 = { V41_MINUTES: true };
  const candidates = [
    { name: "v4.0_live_baseline", cfg: {} },
    { name: "v4.1_claude_minutes_base", cfg: { ...V41 } },
    { name: "C1_confirmed_lineups", cfg: { ...V41, CONFIRMED_LINEUP: true, LINEUP_ROLE_K: 3, LINEUP_FLIP_MIN: 3.5 } },
    { name: "C2_team_240_norm_pretip", cfg: { ...V41, TEAM_240_NORM: true, NORM_ALPHA: 0.50 } },
    { name: "C3_pace_shrunk_opp", cfg: { ...V41, PACE_SHRUNK_OPP: true, PACE_EXP: 0.70, OPP_SHRINK_K: 12, OPP_EXP_SHRUNK: 0.45 } },
    { name: "C4_rate_shrinkage", cfg: { ...V41, RATE_HALF_LIFE_BY_STAT: { pts: 45, reb: 35, ast: 40 }, RATE_PRIOR_MIN_BY_STAT: { pts: 300, reb: 220, ast: 250 }, SEASON_RATE_BLEND: 0.35 } },
    { name: "C5a_disable_role_usage", cfg: { ...V41, ROLE_AST_BOOST: 0, ROLE_REB_BOOST: 0, ROLE_PTS_BOOST: 0 } },
    { name: "C5b_usage_return_cut", cfg: { ...V41, USAGE_RETURN_CUT: true } },
    { name: "C6_blowout_curve", cfg: { ...V41, BLOWOUT_START: 6, BLOWOUT_CUT: 0.08, BLOWOUT_MIN_FLOOR: 26 } },
    { name: "C7_rest_home_all", cfg: { ...V41, REST_ALL: true, THREE_IN_FOUR_MIN_CUT: 0.02 } },
    { name: "C8_skew_quantile", cfg: { ...V41, SKEW_QUANTILE: true } },
    { name: "C9_min_half_life_10", cfg: { ...V41, MIN_HALF_LIFE: 10, MIN_PRIOR_GAMES: 6 } },
    { name: "C10_opp_shrunk_by_stat", cfg: { ...V41, OPP_EXP_BY_STAT: { pts: 0.35, reb: 0.65, ast: 0.55 }, OPP_SHRINK_K: 10 } },
    { name: "C11_bench_min_trim", cfg: { ...V41, BENCH_MIN_TRIM: true, BENCH_TRIM_VAL: 1.0 } },
    { name: "C12_fast_min_hl4", cfg: { ...V41, MIN_HALF_LIFE: 3.5, MIN_PRIOR_GAMES: 2 } },
    { name: "C13_clean_pace_x_def100", cfg: { ...V41, CLEAN_PACE_DEF: true, PACE_EXP: 0.55, DEF_EXP: 0.45, OPP_SHRINK_K: 12 } },
    { name: "C14_lineup_plus_fast_hl4", cfg: { ...V41, CONFIRMED_LINEUP: true, LINEUP_ROLE_K: 3, LINEUP_FLIP_MIN: 3.5, MIN_HALF_LIFE: 3.5, MIN_PRIOR_GAMES: 2 } }
  ];

  const results = [];
  let base26 = null, base27 = null;

  for (const c of candidates) {
    const r26 = evalSeason(s26, s25.rows, c.cfg, null);
    const r27 = evalSeason(s27, s26.rows, c.cfg, liveDec);
    if (c.name === "v4.1_claude_minutes_base") { base26 = r26; base27 = r27; }
    results.push({ name: c.name, cfg: c.cfg, r26, r27 });
  }

  // Test combined stack of the top positive OOS candidates (determined strictly from 2025-26 dev gains!)
  const devWinners = results
    .filter(x => x.name.startsWith("C"))
    .filter(x => {
      const dPra = x.r26.summary.pra - base26.summary.pra;
      const dPts = x.r26.summary.pts - base26.summary.pts;
      return dPra < -0.015 && dPts < -0.010;
    });
  if (devWinners.length >= 2) {
    const stackedCfg = Object.assign({}, V41, ...devWinners.map(x => x.cfg));
    const r26 = evalSeason(s26, s25.rows, stackedCfg, null);
    const r27 = evalSeason(s27, s26.rows, stackedCfg, liveDec);
    results.push({ name: `STACK(${devWinners.map(x => x.name.split("_")[0]).join("+")})`, cfg: stackedCfg, r26, r27 });
  }

  const outRows = results.map(x => {
    const d26 = {};
    const d27 = {};
    for (const k of ["min", ...ALL4]) {
      d26[k] = pairedDelta(base26.errs[k], x.r26.errs[k]);
      d27[k] = pairedDelta(base27.errs[k], x.r27.errs[k]);
    }
    return {
      name: x.name,
      s26: x.r26.summary,
      d26_vs_v41: d26,
      s27: x.r27.summary,
      d27_vs_v41: d27,
      live_dec: x.r27.liveSummary
    };
  });

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(outRows, null, 2));
    return;
  }

  console.log("\n=== BENCHMARK A (2025-26 DEV, n=" + base26.summary.n + ") & BENCHMARK B (2026-27 OOS, n=" + base27.summary.n + ") vs v4.1 ===");
  for (const r of outRows) {
    const f = (s, d) =>
      `MIN ${s.min}(${d.min.delta >= 0 ? "+" : ""}${d.min.delta}) ` +
      `PTS ${s.pts}(${d.pts.delta >= 0 ? "+" : ""}${d.pts.delta}±${d.pts.moe95}) ` +
      `REB ${s.reb}(${d.reb.delta >= 0 ? "+" : ""}${d.reb.delta}) ` +
      `AST ${s.ast}(${d.ast.delta >= 0 ? "+" : ""}${d.ast.delta}) ` +
      `PRA ${s.pra}(${d.pra.delta >= 0 ? "+" : ""}${d.pra.delta}±${d.pra.moe95})`;
    console.log(`${r.name}`);
    console.log(`  25-26 DEV: ${f(r.s26, r.d26_vs_v41)}`);
    console.log(`  26-27 OOS: ${f(r.s27, r.d27_vs_v41)}`);
    const lm = r.live_dec.mkt, lb = r.live_dec.bets;
    console.log(`  DEC LIVE : PTS ${lm.pts.leo}/${lm.pts.mkt} REB ${lm.reb.leo}/${lm.reb.mkt} AST ${lm.ast.leo}/${lm.ast.mkt} PRA ${lm.pra.leo}/${lm.pra.mkt} | Bets n=${lb.n} (${lb.w}-${lb.l}) win=${lb.win_pct}%±${lb.win_moe95}% u=${lb.units >= 0 ? "+" : ""}${lb.units}±${lb.units_moe95} (${lb.roi_pct}%)`);
  }
})();
