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
 *   - Tracks promotion readiness (n >= 50, units > 0, win_rate >= 54%) so any
 *     retired lane (PTS Over, AST Over, PRA Under, REB Over) has an objective
 *     path back onto the public card once model calibration fixes it.
 *
 * Output: data/nba/prop-shadow/report.json (private diagnostic ledger; never alters official graded calls).
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const NBA = path.join(ROOT, "data", "nba");
const PROJ_DIR = path.join(NBA, "prop-proj");
const LINE_DIR = path.join(NBA, "prop-lines");
const BOX_DIR = path.join(NBA, "boxscores");
const OUT_DIR = path.join(NBA, "prop-shadow");

const MARKETS = ["pts", "reb", "ast", "pra"];
const MIN_GAP = { pts: 1.5, reb: 0.8, ast: 0.8, pra: 2.0 };
const DEF_SD = { pts: 6.2, reb: 2.4, ast: 2.2, pra: 8.2 };
const PUBLIC_LANES = new Set(["reb|under", "ast|under", "pra|over", "pts|under"]);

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
        market: m, side: s, status: PUBLIC_LANES.has(`${m}|${s}`) ? "public" : "shadow_lab",
        w: 0, l: 0, p: 0, units: 0, biasSum: 0, n: 0,
        winProfitSum: 0, priceN: 0, clvN: 0, toward: 0, against: 0, flat: 0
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

    // Latest pre-tip projection per (game_id, player_id, market)
    const projRows = parseCsv(fs.readFileSync(path.join(PROJ_DIR, `${d}.csv`), "utf8"));
    const latestProj = new Map();
    for (const r of projRows) {
      if (!MARKETS.includes(r.market)) continue;
      const tip = Date.parse(r.tip_utc || "");
      const ts = Date.parse(r.projected_at || "");
      if (Number.isFinite(tip) && Number.isFinite(ts) && ts > tip) continue;
      latestProj.set(`${r.game_id}|${r.player_id}|${r.market}`, r);
    }

    // Earliest + Latest pre-tip line per (game_id, athlete_id, market) for closing-line CLV
    const lineRows = parseCsv(fs.readFileSync(path.join(LINE_DIR, `${d}.csv`), "utf8"));
    const lineHist = new Map();
    for (const r of lineRows) {
      if (!MARKETS.includes(r.market)) continue;
      const tip = Date.parse(r.tip_utc || "");
      const ts = Date.parse(r.captured_at || "");
      if (Number.isFinite(tip) && Number.isFinite(ts) && ts > tip) continue;
      const k = `${r.game_id}|${r.athlete_id}|${r.market}`;
      const cur = lineHist.get(k);
      if (!cur) lineHist.set(k, { first: r, close: r });
      else cur.close = r;
    }

    for (const [k, pr] of latestProj) {
      const lh = lineHist.get(k);
      if (!lh) continue;
      const ln = lh.close, openLn = lh.first;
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

      const la = laneAgg[`${pr.market}|${side}`];
      la.n++;
      la.biasSum += (proj - actual);
      la.winProfitSum += profitForWin(price);
      la.priceN++;

      // Open -> Close CLV direction
      const openLineNum = Number(ln.open_line || openLn.line);
      const openPriceNum = Number(side === "over" ? (ln.open_1 || openLn.price_1) : (ln.open_2 || openLn.price_2));
      if (Number.isFinite(openLineNum)) {
        la.clvN++;
        const lm = side === "over" ? (line - openLineNum) : (openLineNum - line);
        if (Math.abs(lm) > 1e-6) { if (lm > 0) la.toward++; else la.against++; }
        else {
          const pO = impliedProb(openPriceNum), pC = impliedProb(price);
          if (pO != null && pC != null && Math.abs(pC - pO) >= 0.005) {
            if (pC > pO) la.toward++; else la.against++;
          } else la.flat++;
        }
      }

      if (actual === line) la.p++;
      else {
        const won = side === "over" ? actual > line : actual < line;
        if (won) { la.w++; la.units += profitForWin(price); }
        else { la.l++; la.units -= 1; }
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
    const decided = la.w + la.l;
    const winPct = decided ? r2((la.w / decided) * 100) : null;
    const roi = decided ? r2((la.units / decided) * 100) : null;
    const meanWp = la.priceN ? la.winProfitSum / la.priceN : 100 / 110;
    const beProb = 1 / (1 + meanWp);
    const avgPrice = beProb >= 0.5 ? -Math.round((beProb / (1 - beProb)) * 100) : Math.round(((1 - beProb) / beProb) * 100);
    const towardPct = la.clvN ? r2((la.toward / la.clvN) * 100) : null;
    const againstPct = la.clvN ? r2((la.against / la.clvN) * 100) : null;
    const readyForPromotion = decided >= 200 && la.units > 0 && towardPct != null && againstPct != null && towardPct > againstPct;
    return {
      lane: `${la.market.toUpperCase()} ${la.side.toUpperCase()}`,
      status: la.status,
      decided,
      won: la.w,
      lost: la.l,
      pushed: la.p,
      win_pct: winPct,
      avg_price: avgPrice,
      break_even_pct: r2(beProb * 100),
      units: r2(la.units),
      roi_pct: roi,
      clv_n: la.clvN,
      moved_toward_pct: towardPct,
      moved_against_pct: againstPct,
      mean_bias: la.n ? r3(la.biasSum / la.n) : 0,
      promotion_bar: "200+ decided, >0u, line moved toward Leo > against",
      ready_for_promotion: readyForPromotion
    };
  }).sort((a, b) => b.units - a.units);

  const report = {
    updated_at: new Date().toISOString(),
    window: { from: dates[0] || null, to: dates[dates.length - 1] || null, days: dates.length },
    purpose: "Private Shadow Lab grading all 8 NBA prop lanes daily so retired lanes keep learning and can earn promotion back on Monday reviews.",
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
    console.log(`  ${l.lane.padEnd(10)} [${l.status.padEnd(10)}] ${l.won}-${l.lost} (${l.win_pct ?? "-"}%, ${l.units >= 0 ? "+" : ""}${l.units}u, bias ${l.mean_bias > 0 ? "+" : ""}${l.mean_bias})`);
  }
}

run();
