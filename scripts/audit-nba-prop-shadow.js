#!/usr/bin/env node
/**
 * Leo NBA Props Shadow Lab & Bias Diagnostic Engine
 * -------------------------------------------------
 * Foundation for continuous model adaptability (Lynold, 2026-12-23):
 *   - Grades ALL 8 market x side lanes (PTS/REB/AST/PRA x Over/Under) every day
 *     from saved pre-tip projections (data/nba/prop-proj/*.csv), closing lines
 *     (data/nba/prop-lines/*.csv), and final box scores (data/nba/boxscores/*.json).
 *   - Measures per-stat Bias (mean(proj - actual)), Leo MAE vs Market MAE, and
 *     Quality-V3 Shadow Record (min gap + >=2% EV + price >= -150 + >=20 min).
 *   - Tracks promotion readiness using Leo's proof bar (200+ graded results,
 *     positive units, line moving Leo's way by tip more often than against it,
 *     plus Lynold's explicit yes) and latest-200 rolling demotion checks via
 *     scripts/lib/proof-bar.js.
 *   - Measures honest line movement from first pre-tip line with a projection
 *     to the closing pre-tip line (no fabricated numbers).
 *
 * Output: data/nba/prop-shadow/report.json (private diagnostic ledger; never alters official graded calls).
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { PROOF_BAR, classifyLineMove, evaluateLane } = require("./lib/proof-bar");

const ROOT = path.resolve(__dirname, "..");
const NBA = path.join(ROOT, "data", "nba");
const PROJ_DIR = path.join(NBA, "prop-proj");
const LINE_DIR = path.join(NBA, "prop-lines");
const BOX_DIR = path.join(NBA, "boxscores");
const OUT_DIR = path.join(NBA, "prop-shadow");

const MARKETS = ["pts", "reb", "ast", "pra"];
const MIN_GAP = { pts: 1.5, reb: 0.8, ast: 0.8, pra: 2.0 };
const DEF_SD = { pts: 6.2, reb: 2.4, ast: 2.2, pra: 8.2 };
// Cutover 2026-12-26: all 8 NBA prop lanes track privately until passing the proof bar + Lynold's yes.
const LIVE_LANES = new Set();
const RULE_VERSION = "nba-prop-shadow-v3";
const { laneSince } = require("./lib/lane-rules");   // the 200 count restarts when the model or rules change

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

function r2(n) { return Math.round(n * 100) / 100; }
function r3(n) { return Math.round(n * 1000) / 1000; }

function run() {
  if (!fs.existsSync(PROJ_DIR) || !fs.existsSync(LINE_DIR) || !fs.existsSync(BOX_DIR)) {
    console.log("prop-shadow: missing input directories");
    return;
  }
  const dates = fs.readdirSync(BOX_DIR)
    .filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .map(f => f.slice(0, 10))
    .filter(d => d >= "2026-12-01" && fs.existsSync(path.join(PROJ_DIR, `${d}.csv`)) && fs.existsSync(path.join(LINE_DIR, `${d}.csv`)))
    .sort();

  const statAgg = {};
  for (const m of MARKETS) statAgg[m] = { n: 0, biasSum: 0, leoAe: 0, mktAe: 0, projSum: 0, actSum: 0, minBiasSum: 0, minN: 0 };

  const laneAgg = {};
  for (const m of MARKETS) {
    for (const s of ["over", "under"]) {
      laneAgg[`${m}|${s}`] = {
        market: m,
        side: s,
        status: LIVE_LANES.has(`${m}|${s}`) ? "live" : "shadow_lab",
        biasSum: 0,
        n: 0,
        results: []
      };
    }
  }

  for (const d of dates) {
    const box = JSON.parse(fs.readFileSync(path.join(BOX_DIR, `${d}.json`), "utf8"));
    const actualByKey = new Map();
    for (const g of (box.games || [])) {
      for (const pl of (g.players || [])) {
        const st = pl.stats || {};
        const min = Number(pl.minutes != null ? pl.minutes : (st.minutes || pl.min || 0));
        if (!(min > 0) || pl.dnp) continue; // skip DNPs
        const pts = Number(st.points != null ? st.points : (pl.pts || 0));
        const reb = Number(st.rebounds != null ? st.rebounds : (pl.reb || 0));
        const ast = Number(st.assists != null ? st.assists : (pl.ast || 0));
        const rec = { min, pts, reb, ast, pra: pts + reb + ast };
        if (pl.id) actualByKey.set(`${g.game_id}|${pl.id}`, rec);
        if (pl.name) actualByKey.set(`${g.game_id}|${String(pl.name).toLowerCase()}`, rec);
      }
    }

    // Latest pre-tip projection + first pre-tip projection with a line per (game_id, player_id, market)
    const projRows = parseCsv(fs.readFileSync(path.join(PROJ_DIR, `${d}.csv`), "utf8"));
    const latestProj = new Map();
    const firstProjWithLine = new Map();
    for (const r of projRows) {
      if (!MARKETS.includes(r.market)) continue;
      const tip = Date.parse(r.tip_utc || "");
      const ts = Date.parse(r.projected_at || "");
      if (Number.isFinite(tip) && Number.isFinite(ts) && ts > tip) continue;
      const k = `${r.game_id}|${r.player_id}|${r.market}`;
      latestProj.set(k, r);
      if (!firstProjWithLine.has(k) && r.line !== "" && Number.isFinite(Number(r.line))) {
        firstProjWithLine.set(k, r);
      }
    }

    // First and latest pre-tip line per (game_id, athlete_id, market)
    const lineRows = parseCsv(fs.readFileSync(path.join(LINE_DIR, `${d}.csv`), "utf8"));
    const firstLine = new Map();
    const latestLine = new Map();
    for (const r of lineRows) {
      if (!MARKETS.includes(r.market)) continue;
      const tip = Date.parse(r.tip_utc || "");
      const ts = Date.parse(r.captured_at || "");
      if (Number.isFinite(tip) && Number.isFinite(ts) && ts > tip) continue;
      const k = `${r.game_id}|${r.athlete_id}|${r.market}`;
      if (!firstLine.has(k)) firstLine.set(k, r);
      latestLine.set(k, r);
    }

    for (const [k, pr] of latestProj) {
      const ln = latestLine.get(k);
      if (!ln) continue;
      const act = actualByKey.get(`${pr.game_id}|${pr.player_id}`) || actualByKey.get(`${pr.game_id}|${String(pr.player || "").toLowerCase()}`);
      if (!act) continue;
      const proj = Number(pr.projection), line = Number(ln.line), min = Number(pr.minutes || 0);
      if (!Number.isFinite(proj) || !Number.isFinite(line) || min < 20) continue;
      const actual = act[pr.market];
      if (!Number.isFinite(actual)) continue;

      const st = statAgg[pr.market];
      st.n++;
      st.biasSum += (proj - actual);
      st.leoAe += Math.abs(proj - actual);
      st.mktAe += Math.abs(line - actual);
      st.projSum += proj;
      st.actSum += actual;
      if (pr.market === "pts") { st.minBiasSum += (min - act.min); st.minN++; }

      // Quality-V3 shadow qualification (all 8 lanes)
      const gap = proj - line;
      if (Math.abs(gap) < (MIN_GAP[pr.market] || 0.8)) continue;
      const side = gap > 0 ? "over" : "under";
      const price = Number(side === "over" ? ln.price_1 : ln.price_2);
      if (!Number.isFinite(price) || price < -150) continue;
      const imp = impliedProb(price);
      if (imp == null) continue;
      const z = Math.abs(gap) / (DEF_SD[pr.market] || 4.0);
      if (normCdf(z) - imp < 0.02) continue;

      // Honest line movement: first pre-tip projection line (fallback: first pre-tip capture or open_line) vs closing pre-tip line
      const fp = firstProjWithLine.get(k);
      const fl = firstLine.get(k);
      const openLineRaw = fp && fp.line !== ""
        ? fp.line
        : (fl && fl.line !== "" ? fl.line : (ln.open_line !== "" ? ln.open_line : null));
      const moved = classifyLineMove({ side, openLine: openLineRaw, closeLine: line });

      const la = laneAgg[`${pr.market}|${side}`];
      la.n++;
      la.biasSum += (proj - actual);
      if (actual === line) {
        la.results.push({ date: d, result: "P", units: 0, moved, rule_version: RULE_VERSION });
      } else {
        const won = side === "over" ? actual > line : actual < line;
        if (won) {
          la.results.push({ date: d, result: "W", units: profitForWin(price), moved, rule_version: RULE_VERSION });
        } else {
          la.results.push({ date: d, result: "L", units: -1, moved, rule_version: RULE_VERSION });
        }
      }
    }
  }

  const calibration = {};
  const recommendations = [];
  for (const m of MARKETS) {
    const st = statAgg[m];
    const bias = st.n ? r3(st.biasSum / st.n) : 0;
    const leoMae = st.n ? r3(st.leoAe / st.n) : 0;
    const mktMae = st.n ? r3(st.mktAe / st.n) : 0;
    const impliedScale = st.projSum > 0 ? r3(st.actSum / st.projSum) : 1;
    calibration[m] = {
      n: st.n,
      mean_bias_proj_minus_actual: bias,
      leo_mae: leoMae,
      market_mae: mktMae,
      mae_diff_vs_market: r3(leoMae - mktMae),
      actual_to_proj_ratio: impliedScale,
      ...(m === "pts" && st.minN ? { mean_min_bias: r3(st.minBiasSum / st.minN) } : {})
    };
    if (st.n >= 100 && Math.abs(bias) >= 0.35) {
      recommendations.push(`${m.toUpperCase()} projects ${bias > 0 ? "+" : ""}${bias} vs actual (n=${st.n}, ratio ${impliedScale}); review MEDIAN_SCALE_BY_STAT.${m} on Monday.`);
    }
  }

  const lanes = Object.values(laneAgg).map(la => {
    const laneName = `${la.market.toUpperCase()} ${la.side.toUpperCase()}`;
    const since = laneSince(`nba-${la.market}-${la.side}`);
    const before = la.results.filter(r => r.date < since);
    const evalRes = evaluateLane({
      sinceDate: since,
      sport: "nba",
      lane: laneName,
      currentStatus: la.status,
      results: la.results,
      ruleVersion: RULE_VERSION
    });
    const m = evalRes.metrics;
    return {
      lane: laneName,
      market: la.market,
      side: la.side,
      status: la.status,
      proof_status: evalRes.proof_status,
      status_label: evalRes.formatted.status_label,
      rule_version: RULE_VERSION,
      since,
      before: {
        won: before.filter(r => r.result === "W").length,
        lost: before.filter(r => r.result === "L").length,
        pushed: before.filter(r => r.result === "P").length,
        units: r2(before.reduce((s, r) => s + r.units, 0))
      },
      decided: m.decided,
      won: m.won,
      lost: m.lost,
      pushed: m.pushed,
      win_pct: m.win_pct,
      units: m.units,
      roi_pct: m.roi_pct,
      mean_bias: la.n ? r3(la.biasSum / la.n) : 0,   // all graded results, before and since
      moved_toward: m.moved_toward,
      moved_against: m.moved_against,
      moved_flat: m.moved_flat,
      moved_unavailable: m.moved_unavailable,
      tracked_moves: m.tracked_moves,
      decided_moves: m.decided_moves,
      moved_toward_pct: m.moved_toward_pct,
      moved_against_pct: m.moved_against_pct,
      move_share: m.move_share,
      clv_rate: m.clv_rate,
      progress: evalRes.progress,
      latest_200: evalRes.latest_200,
      criteria: evalRes.criteria,
      proof_bar: PROOF_BAR.description,
      ready_for_lynold: evalRes.ready_for_lynold,
      needs_lynold_yes: evalRes.needs_lynold_yes,
      should_demote: evalRes.should_demote,
      ready_for_promotion: evalRes.ready_for_lynold
    };
  }).sort((a, b) => b.units - a.units);

  const report = {
    updated_at: new Date().toISOString(),
    window: { from: dates[0] || null, to: dates[dates.length - 1] || null, days: dates.length },
    rule_version: RULE_VERSION,
    proof_bar: {
      min_graded: PROOF_BAR.minGraded,
      rolling_window: PROOF_BAR.rollingWindow,
      min_units: PROOF_BAR.minUnits,
      require_positive_line_move: PROOF_BAR.requirePositiveLineMove,
      require_lynold_approval: PROOF_BAR.requireLynoldApproval,
      description: PROOF_BAR.description
    },
    line_move_method: "First pre-tip projection line (fallback: first pre-tip line capture or open_line) vs closing pre-tip line. Over: close > open is toward Leo; Under: close < open is toward Leo; equal is flat; missing is unavailable.",
    purpose: "Private Shadow Lab grading all 8 NBA prop lanes daily against Leo's proof bar (200+ graded, >0u, line moved toward Leo more than against, plus Lynold's yes).",
    calibration,
    lanes,
    recommendations
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(`NBA Prop Shadow Lab (${dates.length} days, ${dates[0]}..${dates[dates.length - 1]}):`);
  for (const [m, c] of Object.entries(calibration)) {
    console.log(`  CAL ${m.toUpperCase().padEnd(3)}: n=${c.n} bias=${c.mean_bias_proj_minus_actual > 0 ? "+" : ""}${c.mean_bias_proj_minus_actual} leoMAE=${c.leo_mae} mktMAE=${c.market_mae} ratio=${c.actual_to_proj_ratio}`);
  }
  for (const l of lanes) {
    console.log(`  ${l.lane.padEnd(10)} [${l.proof_status.padEnd(16)}] ${l.won}-${l.lost} (${l.win_pct ?? "-"}%, ${l.units >= 0 ? "+" : ""}${l.units}u, move ${l.moved_toward}t/${l.moved_against}a/${l.moved_flat}f, ${l.progress.current}/${l.progress.target})`);
  }
}

run();
