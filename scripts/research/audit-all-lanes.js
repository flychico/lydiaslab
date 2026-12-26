#!/usr/bin/env node
/**
 * Research Script 1: Comprehensive Lane Audit, CLV Coverage & Miss Decomposition
 * -----------------------------------------------------------------------------
 * Research only — reads saved data files, modifies ZERO live models, rules,
 * pages, or graded records.
 *
 * Usage: node scripts/research/audit-all-lanes.js [--json]
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "../..");
const NBA = path.join(ROOT, "data", "nba");
const NFL = path.join(ROOT, "data", "nfl");
const MARKETS = ["pts", "reb", "ast", "pra"];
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

function probToAmerican(p) {
  if (!(p > 0 && p < 1)) return null;
  return p >= 0.5 ? -Math.round((p / (1 - p)) * 100) : Math.round(((1 - p) / p) * 100);
}

function profitForWin(am) {
  const o = Number(am);
  if (!Number.isFinite(o) || o === 0) return 0.9091;
  return o > 0 ? o / 100 : 100 / Math.abs(o);
}

const r1 = n => Math.round(n * 10) / 10;
const r2 = n => Math.round(n * 100) / 100;
const r3 = n => Math.round(n * 1000) / 1000;

function summarizeBets(bets) {
  // bets: [{ won: bool, push?: bool, price: number, units?: number, clvDir?: -1|0|1|null, clvVal?: number|null }]
  let w = 0, l = 0, p = 0;
  let units = 0, flat110 = 0, zeroVig = 0;
  const unitArr = [];
  let winProfitSum = 0, priceN = 0;
  let clvN = 0, toward = 0, flat = 0, against = 0, clvSum = 0;
  for (const b of bets) {
    if (b.push) { p++; continue; }
    const wp = profitForWin(b.price);
    const u = b.units != null ? Number(b.units) : (b.won ? wp : -1);
    if (b.won) { w++; flat110 += 100 / 110; zeroVig += 1; }
    else { l++; flat110 -= 1; zeroVig -= 1; }
    units += u;
    unitArr.push(u);
    if (Number.isFinite(Number(b.price)) && Number(b.price) !== 0) {
      winProfitSum += wp;
      priceN++;
    }
    if (b.clvDir != null) {
      clvN++;
      if (b.clvDir > 0) toward++;
      else if (b.clvDir < 0) against++;
      else flat++;
      if (Number.isFinite(b.clvVal)) clvSum += b.clvVal;
    }
  }
  const n = w + l;
  const winPct = n ? (w / n) * 100 : null;
  const winMoe95 = n ? 1.96 * Math.sqrt((w / n) * (1 - w / n) / n) * 100 : null;
  const meanWp = priceN ? winProfitSum / priceN : 100 / 110;
  const bePct = (1 / (1 + meanWp)) * 100;
  const avgPrice = probToAmerican(1 / (1 + meanWp));
  let uMoe95 = null;
  if (n > 1) {
    const meanU = units / n;
    const varU = unitArr.reduce((s, x) => s + (x - meanU) ** 2, 0) / (n - 1);
    uMoe95 = 1.96 * Math.sqrt(varU * n);
  }
  return {
    n, w, l, p,
    win_pct: winPct != null ? r2(winPct) : null,
    win_moe95: winMoe95 != null ? r2(winMoe95) : null,
    be_pct: r2(bePct),
    avg_price: avgPrice,
    units: r2(units),
    units_moe95: uMoe95 != null ? r2(uMoe95) : null,
    roi_pct: n ? r2((units / n) * 100) : null,
    units_at_110: r2(flat110),
    units_zero_vig: r2(zeroVig),
    clv_n: clvN,
    clv_cov_pct: n ? r1((clvN / n) * 100) : 0,
    toward_pct: clvN ? r1((toward / clvN) * 100) : null,
    flat_pct: clvN ? r1((flat / clvN) * 100) : null,
    against_pct: clvN ? r1((against / clvN) * 100) : null,
    clv_toward_minus_against: clvN ? r1(((toward - against) / clvN) * 100) : null,
    clv_avg: clvN ? r3(clvSum / clvN) : null
  };
}

/* ---------------- 1. NBA PROPS (SHADOW + PUBLIC + CLV + MISS DECOMP) ---------------- */
function auditNbaProps() {
  const projDir = path.join(NBA, "prop-proj");
  const lineDir = path.join(NBA, "prop-lines");
  const boxDir = path.join(NBA, "boxscores");
  const injDir = path.join(NBA, "injury-snapshots");

  const dates = fs.readdirSync(boxDir)
    .filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .map(f => f.slice(0, 10))
    .filter(d => d >= "2026-12-01" && fs.existsSync(path.join(projDir, `${d}.csv`)) && fs.existsSync(path.join(lineDir, `${d}.csv`)))
    .sort();

  const shadowLaneBets = {};
  for (const m of MARKETS) for (const s of ["over", "under"]) shadowLaneBets[`${m}|${s}`] = [];

  const allObs = []; // every graded (player, market) obs for miss decomposition & gap buckets
  const closingLinesByDate = new Map(); // date -> Map(key -> { first, close, openLine })

  for (const d of dates) {
    const box = JSON.parse(fs.readFileSync(path.join(boxDir, `${d}.json`), "utf8"));
    const actualByKey = new Map();
    const gameMarginById = new Map();
    const gamePlayedByTeam = new Map(); // game_id|team -> Set(nameLower)
    for (const g of (box.games || [])) {
      const hs = Number(g.home_score ?? g.hs ?? 0), as = Number(g.away_score ?? g.as ?? 0);
      gameMarginById.set(String(g.game_id), Math.abs(hs - as));
      for (const pl of (g.players || [])) {
        const st = pl.stats || {};
        const min = Number(pl.minutes != null ? pl.minutes : (st.minutes || pl.min || 0));
        if (!(min > 0) || pl.dnp) continue;
        const pts = Number(st.points != null ? st.points : (pl.pts || 0));
        const reb = Number(st.rebounds != null ? st.rebounds : (pl.reb || 0));
        const ast = Number(st.assists != null ? st.assists : (pl.ast || 0));
        const fouls = Number(st.fouls ?? pl.fouls ?? 0);
        const rec = { min, pts, reb, ast, pra: pts + reb + ast, starter: !!pl.starter, fouls, team: pl.team, name: pl.name };
        if (pl.id) actualByKey.set(`${g.game_id}|${pl.id}`, rec);
        if (pl.name) actualByKey.set(`${g.game_id}|${String(pl.name).toLowerCase()}`, rec);
        const tk = `${g.game_id}|${pl.team}`;
        if (!gamePlayedByTeam.has(tk)) gamePlayedByTeam.set(tk, new Set());
        if (pl.name) gamePlayedByTeam.get(tk).add(String(pl.name).toLowerCase());
      }
    }

    // Load last pre-tip injury snapshot if present (to measure unlisted DNPs / surprise returns)
    const teamSurprise = new Map(); // team -> { unlistedOut: n, surprisePlay: n }
    const injFile = path.join(injDir, `${d}.jsonl`);
    if (fs.existsSync(injFile)) {
      const lines = fs.readFileSync(injFile, "utf8").trim().split("\n").filter(Boolean);
      if (lines.length) {
        try {
          const snap = JSON.parse(lines[lines.length - 1]);
          const outsByTeam = new Map();
          for (const row of (snap.players || snap.injuries || [])) {
            const st = String(row.status || "").toLowerCase();
            if (/out|doubtful/.test(st) && row.team && row.name) {
              if (!outsByTeam.has(row.team)) outsByTeam.set(row.team, new Set());
              outsByTeam.get(row.team).add(String(row.name).toLowerCase());
            }
          }
          for (const g of (box.games || [])) {
            for (const team of [g.home, g.away]) {
              const listedOut = outsByTeam.get(team) || new Set();
              const playedSet = gamePlayedByTeam.get(`${g.game_id}|${team}`) || new Set();
              let surprisePlay = 0;
              for (const nm of listedOut) if (playedSet.has(nm)) surprisePlay++;
              teamSurprise.set(`${g.game_id}|${team}`, { surprisePlay });
            }
          }
        } catch (_) {}
      }
    }

    const projRows = parseCsv(fs.readFileSync(path.join(projDir, `${d}.csv`), "utf8"));
    const latestProj = new Map();
    const earliestProj = new Map();
    for (const r of projRows) {
      if (!MARKETS.includes(r.market)) continue;
      const tip = Date.parse(r.tip_utc || "");
      const ts = Date.parse(r.projected_at || "");
      if (Number.isFinite(tip) && Number.isFinite(ts) && ts > tip) continue;
      const k = `${r.game_id}|${r.player_id}|${r.market}`;
      if (!earliestProj.has(k)) earliestProj.set(k, r);
      latestProj.set(k, r);
    }

    const lineRows = parseCsv(fs.readFileSync(path.join(lineDir, `${d}.csv`), "utf8"));
    const lineHist = new Map(); // k -> { first, close }
    for (const r of lineRows) {
      if (!MARKETS.includes(r.market)) continue;
      const tip = Date.parse(r.tip_utc || "");
      const ts = Date.parse(r.captured_at || "");
      if (Number.isFinite(tip) && Number.isFinite(ts) && ts > tip) continue;
      const k = `${r.game_id}|${r.athlete_id}|${r.market}`;
      const cur = lineHist.get(k);
      if (!cur) lineHist.set(k, { first: r, close: r, n: 1 });
      else { cur.close = r; cur.n++; }
    }
    closingLinesByDate.set(d, lineHist);

    for (const [k, pr] of latestProj) {
      const lh = lineHist.get(k);
      if (!lh) continue;
      const ln = lh.close;
      const openLn = lh.first;
      const act = actualByKey.get(`${pr.game_id}|${pr.player_id}`) || actualByKey.get(`${pr.game_id}|${String(pr.player || "").toLowerCase()}`);
      if (!act) continue;
      const proj = Number(pr.projection), line = Number(ln.line), pMin = Number(pr.minutes || 0);
      if (!Number.isFinite(proj) || !Number.isFinite(line) || pMin < 20) continue;
      const actual = act[pr.market];
      if (!Number.isFinite(actual)) continue;

      const gap = proj - line;
      const side = gap > 0 ? "over" : "under";
      const price = Number(side === "over" ? ln.price_1 : ln.price_2);

      // Compute CLV: did line (or price at same line) move from open/first capture toward Leo's side by close?
      const openLineNum = Number(ln.open_line || openLn.line);
      const openPriceNum = Number(side === "over" ? (ln.open_1 || openLn.price_1) : (ln.open_2 || openLn.price_2));
      let clvDir = null, clvVal = null;
      if (Number.isFinite(openLineNum) && Number.isFinite(line)) {
        const lineMoveToward = side === "over" ? (line - openLineNum) : (openLineNum - line);
        if (Math.abs(lineMoveToward) > 1e-6) {
          clvDir = lineMoveToward > 0 ? 1 : -1;
          clvVal = lineMoveToward;
        } else if (Number.isFinite(openPriceNum) && Number.isFinite(price)) {
          const pOpen = impliedProb(openPriceNum), pClose = impliedProb(price);
          if (pOpen != null && pClose != null) {
            const pMove = pClose - pOpen; // higher implied prob at close = market moved toward our side
            if (Math.abs(pMove) >= 0.005) clvDir = pMove > 0 ? 1 : -1;
            else clvDir = 0;
            clvVal = 0;
          }
        } else {
          clvDir = 0; clvVal = 0;
        }
      }

      // Error decomposition
      const projRate = proj / pMin;
      const actRate = actual / act.min;
      const minErr = act.min - pMin;
      const minComp = minErr * projRate;          // error caused by minutes miss
      const rateComp = act.min * (actRate - projRate); // error caused by rate miss
      const totalErr = actual - proj;

      const qualified = Math.abs(gap) >= (MIN_GAP[pr.market] || 0.8) &&
        Number.isFinite(price) && price >= -150 &&
        impliedProb(price) != null &&
        (normCdf(Math.abs(gap) / (DEF_SD[pr.market] || 4.0)) - impliedProb(price) >= 0.02);

      const push = actual === line;
      const won = !push && (side === "over" ? actual > line : actual < line);
      const betUnits = push ? 0 : (won ? profitForWin(price) : -1);

      const obs = {
        date: d, game_id: pr.game_id, player: pr.player, team: pr.team, market: pr.market,
        side, proj, line, actual, gap, absGap: Math.abs(gap), pctGap: line > 0 ? Math.abs(gap) / line : 0,
        price, pMin, aMin: act.min, minErr, minComp, rateComp, totalErr,
        starter: act.starter, fouls: act.fouls, gameMargin: gameMarginById.get(String(pr.game_id)) || 0,
        surprisePlay: (teamSurprise.get(`${pr.game_id}|${pr.team}`) || {}).surprisePlay || 0,
        qualified, push, won, units: betUnits, clvDir, clvVal
      };
      allObs.push(obs);
      if (qualified) shadowLaneBets[`${pr.market}|${side}`].push(obs);
    }
  }

  // Also audit PUBLIC leans (data/nba/prop-picks/2026-12-16..2026-12-25.json) with locked->close CLV
  const picksDir = path.join(NBA, "prop-picks");
  const pubFiles = fs.readdirSync(picksDir)
    .filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) && f.slice(0, 10) >= "2026-12-16")
    .sort();
  const publicLaneBets = {};
  for (const m of MARKETS) for (const s of ["over", "under"]) publicLaneBets[`${m}|${s}`] = [];
  for (const f of pubFiles) {
    const d = f.slice(0, 10);
    const doc = JSON.parse(fs.readFileSync(path.join(picksDir, f), "utf8"));
    const lhMap = closingLinesByDate.get(d) || new Map();
    for (const c of (doc.calls || [])) {
      if (c.result !== "W" && c.result !== "L" && c.result !== "P") continue;
      const m = String(c.market || "").toLowerCase();
      const s = String(c.side || "").toLowerCase();
      if (!publicLaneBets[`${m}|${s}`]) continue;
      // Find closing line in prop-lines
      let closeRow = null;
      const lh = lhMap.get(`${c.game_id}|${c.player_id}|${m}`);
      if (lh) closeRow = lh.close;
      let clvDir = null, clvVal = null;
      if (closeRow && Number.isFinite(Number(c.line)) && Number.isFinite(Number(closeRow.line))) {
        const cLine = Number(closeRow.line), lLine = Number(c.line);
        const lm = s === "over" ? (cLine - lLine) : (lLine - cLine);
        if (Math.abs(lm) > 1e-6) { clvDir = lm > 0 ? 1 : -1; clvVal = lm; }
        else {
          const lp = impliedProb(c.price), cp = impliedProb(s === "over" ? closeRow.price_1 : closeRow.price_2);
          if (lp != null && cp != null) {
            clvDir = Math.abs(cp - lp) >= 0.005 ? (cp > lp ? 1 : -1) : 0;
            clvVal = 0;
          }
        }
      }
      publicLaneBets[`${m}|${s}`].push({
        won: c.result === "W", push: c.result === "P",
        price: Number(c.price), units: Number(c.units),
        clvDir, clvVal
      });
    }
  }

  // Miss decomposition & Gap buckets
  const decompByStat = {};
  for (const m of MARKETS) {
    const rows = allObs.filter(o => o.market === m);
    const n = rows.length;
    const maeLeo = rows.reduce((s, o) => s + Math.abs(o.proj - o.actual), 0) / n;
    const maeMkt = rows.reduce((s, o) => s + Math.abs(o.line - o.actual), 0) / n;
    const maeMin = rows.reduce((s, o) => s + Math.abs(o.minErr), 0) / n;
    const varTot = rows.reduce((s, o) => s + o.totalErr ** 2, 0) / n;
    const varMin = rows.reduce((s, o) => s + o.minComp ** 2, 0) / n;
    const varRate = rows.reduce((s, o) => s + o.rateComp ** 2, 0) / n;
    const meanAbsMinComp = rows.reduce((s, o) => s + Math.abs(o.minComp), 0) / n;
    const meanAbsRateComp = rows.reduce((s, o) => s + Math.abs(o.rateComp), 0) / n;
    const benchRows = rows.filter(o => !o.starter);
    const startRows = rows.filter(o => o.starter);
    const blowRows = rows.filter(o => o.gameMargin >= 15);
    const closeRows = rows.filter(o => o.gameMargin < 15);
    decompByStat[m] = {
      n,
      leo_mae: r3(maeLeo), mkt_mae: r3(maeMkt), mae_diff: r3(maeLeo - maeMkt),
      min_mae: r2(maeMin),
      var_share_min_pct: r1((varMin / (varMin + varRate)) * 100),
      var_share_rate_pct: r1((varRate / (varMin + varRate)) * 100),
      abs_min_comp: r2(meanAbsMinComp), abs_rate_comp: r2(meanAbsRateComp),
      starter_n: startRows.length,
      starter_mae_diff: r3(startRows.reduce((s, o) => s + Math.abs(o.proj - o.actual) - Math.abs(o.line - o.actual), 0) / Math.max(1, startRows.length)),
      bench_n: benchRows.length,
      bench_mae_diff: r3(benchRows.reduce((s, o) => s + Math.abs(o.proj - o.actual) - Math.abs(o.line - o.actual), 0) / Math.max(1, benchRows.length)),
      bench_min_bias: r2(benchRows.reduce((s, o) => s + (o.pMin - o.aMin), 0) / Math.max(1, benchRows.length)),
      blowout_n: blowRows.length,
      blowout_min_bias: r2(blowRows.reduce((s, o) => s + (o.pMin - o.aMin), 0) / Math.max(1, blowRows.length)),
      close_min_bias: r2(closeRows.reduce((s, o) => s + (o.pMin - o.aMin), 0) / Math.max(1, closeRows.length))
    };
  }

  // Gap-bucket adverse selection on all qualified shadow bets (and all obs)
  const gapBuckets = [
    { label: "Small (<10% gap)", fn: o => o.pctGap < 0.10 },
    { label: "Medium (10-18% gap)", fn: o => o.pctGap >= 0.10 && o.pctGap < 0.18 },
    { label: "Large (18-28% gap)", fn: o => o.pctGap >= 0.18 && o.pctGap < 0.28 },
    { label: "Extreme (28%+ gap)", fn: o => o.pctGap >= 0.28 }
  ];
  const qualObs = allObs.filter(o => o.qualified);
  const gapAnalysis = gapBuckets.map(b => {
    const xs = qualObs.filter(b.fn);
    const sum = summarizeBets(xs);
    const minMae = xs.length ? r2(xs.reduce((s, o) => s + Math.abs(o.minErr), 0) / xs.length) : null;
    const bigMinMissPct = xs.length ? r1((xs.filter(o => Math.abs(o.minErr) >= 6).length / xs.length) * 100) : null;
    const leoVsMktMae = xs.length ? r3(xs.reduce((s, o) => s + (Math.abs(o.proj - o.actual) - Math.abs(o.line - o.actual)), 0) / xs.length) : null;
    return { bucket: b.label, ...sum, min_mae: minMae, big_min_miss_6p_pct: bigMinMissPct, leo_minus_mkt_mae: leoVsMktMae };
  });

  // Also check losses with big minutes misses vs normal minutes
  const qualLost = qualObs.filter(o => !o.push && !o.won);
  const qualWon = qualObs.filter(o => !o.push && o.won);
  const lossDrivers = {
    total_qualified: qualObs.length,
    total_losses: qualLost.length,
    loss_big_min_miss_6p_pct: r1((qualLost.filter(o => Math.abs(o.minErr) >= 6).length / Math.max(1, qualLost.length)) * 100),
    win_big_min_miss_6p_pct: r1((qualWon.filter(o => Math.abs(o.minErr) >= 6).length / Math.max(1, qualWon.length)) * 100),
    loss_mean_abs_min_err: r2(qualLost.reduce((s, o) => s + Math.abs(o.minErr), 0) / Math.max(1, qualLost.length)),
    win_mean_abs_min_err: r2(qualWon.reduce((s, o) => s + Math.abs(o.minErr), 0) / Math.max(1, qualWon.length)),
    loss_bench_pct: r1((qualLost.filter(o => !o.starter).length / Math.max(1, qualLost.length)) * 100),
    win_bench_pct: r1((qualWon.filter(o => !o.starter).length / Math.max(1, qualWon.length)) * 100),
    loss_blowout_pct: r1((qualLost.filter(o => o.gameMargin >= 15).length / Math.max(1, qualLost.length)) * 100),
    win_blowout_pct: r1((qualWon.filter(o => o.gameMargin >= 15).length / Math.max(1, qualWon.length)) * 100),
    loss_surprise_return_pct: r1((qualLost.filter(o => o.surprisePlay > 0).length / Math.max(1, qualLost.length)) * 100),
    win_surprise_return_pct: r1((qualWon.filter(o => o.surprisePlay > 0).length / Math.max(1, qualWon.length)) * 100)
  };

  return {
    window: { from: dates[0], to: dates[dates.length - 1], days: dates.length },
    shadow_lanes: Object.fromEntries(Object.entries(shadowLaneBets).map(([k, v]) => [k, summarizeBets(v)])),
    public_lanes: Object.fromEntries(Object.entries(publicLaneBets).map(([k, v]) => [k, summarizeBets(v)])),
    decomp_by_stat: decompByStat,
    gap_analysis: gapAnalysis,
    loss_drivers: lossDrivers
  };
}

/* ---------------- 2. NBA ML & SPREAD ---------------- */
function auditNbaGameMarkets() {
  const rows = parseCsv(fs.readFileSync(path.join(NBA, "results-ledger.csv"), "utf8"));
  const mlOfficial = [];
  const mlAllFavs = [];
  const spreadAll = [];
  const spread2Plus = [];
  const spreadByGap = { "0-2": [], "2-4": [], "4+": [] };

  let leoMissSum = 0, mktMissSum = 0, spN = 0;
  let leoBrier = 0, mktBrier = 0, brN = 0;

  for (const r of rows) {
    const leoM = Number(r.leo_home_margin), mktS = r.mkt_home_spread !== "" ? Number(r.mkt_home_spread) : null;
    const actM = Number(r.margin);
    if (Number.isFinite(Number(r.leo_miss)) && Number.isFinite(Number(r.line_miss)) && r.line_miss !== "") {
      leoMissSum += Number(r.leo_miss);
      mktMissSum += Number(r.line_miss);
      spN++;
    }
    if (r.brier_leo !== "" && r.brier_mkt !== "") {
      leoBrier += Number(r.brier_leo);
      mktBrier += Number(r.brier_mkt);
      brN++;
    }

    // Official NBA ML Leo Picks
    if (r.pick_result && r.date >= "2026-11-02") {
      const price = Number(r.pick_price);
      const closePrice = r.pick_close_price !== "" ? Number(r.pick_close_price) : null;
      let clvDir = null, clvVal = null;
      if (closePrice != null && Number.isFinite(price)) {
        const pO = impliedProb(price), pC = impliedProb(closePrice);
        if (pO != null && pC != null) {
          const diff = (pC - pO) * 100;
          clvDir = Math.abs(diff) >= 0.3 ? (diff > 0 ? 1 : -1) : 0;
          clvVal = diff;
        }
      }
      mlOfficial.push({
        won: r.pick_result === "win",
        push: r.pick_result === "push",
        price,
        units: Number(r.pick_units),
        clvDir, clvVal
      });
    }

    // NBA Spread (Leo side vs mkt_home_spread at -110)
    if (mktS != null && Number.isFinite(leoM) && Number.isFinite(actM)) {
      const mktHomeMargin = -mktS;
      const diff = leoM - mktHomeMargin;
      if (Math.abs(diff) > 1e-6) {
        const sideHome = diff > 0;
        const coverMargin = sideHome ? (actM + mktS) : -(actM + mktS);
        const push = coverMargin === 0;
        const won = !push && coverMargin > 0;
        let clvDir = null, clvVal = null;
        const closeS = r.close_home_spread !== "" ? Number(r.close_home_spread) : null;
        if (closeS != null) {
          // If sideHome, home became MORE favored (closeS < mktS) => moved toward Leo
          const move = sideHome ? (mktS - closeS) : (closeS - mktS);
          clvDir = Math.abs(move) >= 0.25 ? (move > 0 ? 1 : -1) : 0;
          clvVal = move;
        }
        const b = { won, push, price: -110, clvDir, clvVal, absDiff: Math.abs(diff) };
        spreadAll.push(b);
        if (Math.abs(diff) >= 2.0) spread2Plus.push(b);
        if (Math.abs(diff) < 2) spreadByGap["0-2"].push(b);
        else if (Math.abs(diff) < 4) spreadByGap["2-4"].push(b);
        else spreadByGap["4+"].push(b);
      }
    }
  }

  return {
    total_games: rows.length,
    mae_leo: spN ? r3(leoMissSum / spN) : null,
    mae_mkt: spN ? r3(mktMissSum / spN) : null,
    brier_leo: brN ? r4(leoBrier / brN) : null,
    brier_mkt: brN ? r4(mktBrier / brN) : null,
    ml_official: summarizeBets(mlOfficial),
    spread_all: summarizeBets(spreadAll),
    spread_gap_2plus: summarizeBets(spread2Plus),
    spread_by_gap: Object.fromEntries(Object.entries(spreadByGap).map(([k, v]) => [k, summarizeBets(v)]))
  };
}
const r4 = n => Math.round(n * 10000) / 10000;

/* ---------------- 3. NFL ML, SPREAD, REC YARDS, PASS YARDS ---------------- */
function auditNflMarkets() {
  const rv = JSON.parse(fs.readFileSync(path.join(NFL, "results-review.json"), "utf8"));
  const clvRows = parseCsv(fs.readFileSync(path.join(NFL, "clv-log.csv"), "utf8"));

  // Map clv-log by kind|date|matchup for game lookup
  const clvGameMap = new Map();
  for (const r of clvRows) {
    if (r.kind === "moneyline" || r.kind === "spread") {
      clvGameMap.set(`${r.kind === "moneyline" ? "ml" : "spread"}|${r.date}|${r.matchup}`, r);
    }
  }

  const mlOfficial = [], spreadOfficial = [];
  let leoMae = 0, mktMae = 0, gN = 0;
  for (const g of (rv.games || [])) {
    if (g.leo_miss != null && g.line_miss != null) {
      leoMae += Number(g.leo_miss);
      mktMae += Number(g.line_miss);
      gN++;
    }
    if (g.date < "2026-11-02") continue;
    for (const c of (g.calls || [])) {
      if (!c.result) continue;
      const clv = clvGameMap.get(`${c.market}|${g.date}|${g.matchup}`);
      let clvDir = null, clvVal = null;
      if (clv && clv.clv_pts !== "") {
        clvVal = Number(clv.clv_pts);
        clvDir = clvVal > 0.001 ? 1 : clvVal < -0.001 ? -1 : 0;
      }
      // Recover price from clv row or from winning units if ML
      let price = clv && clv.first_price !== "" ? Number(clv.first_price) : (c.market === "spread" ? -110 : null);
      if (price == null && c.result === "W" && Number(c.units) > 0) {
        const u = Number(c.units);
        price = u >= 1 ? Math.round(u * 100) : -Math.round(100 / u);
      }
      const b = { won: c.result === "W", push: c.result === "P", price: price ?? -110, units: Number(c.units), clvDir, clvVal };
      if (c.market === "ml") mlOfficial.push(b);
      else if (c.market === "spread") spreadOfficial.push(b);
    }
  }

  // All-time NFL CLV segments from clv-log.csv (gives exact prices + CLV + MAE on QB Pass Yds, WR Rec Yds, ML, Spread)
  const segs = { ml_all: [], spread_all: [], wr_over: [], wr_under: [], qb_over: [], qb_under: [] };
  const wrByGap = { "0-10": [], "10-20": [], "20+": [] };
  const qbByGap = { "0-20": [], "20-35": [], "35+": [] };
  const propMae = { WR: { n: 0, leo: 0, mkt: 0 }, QB: { n: 0, leo: 0, mkt: 0 } };
  for (const r of clvRows) {
    if (r.result !== "W" && r.result !== "L" && r.result !== "P") continue;
    const price = r.first_price !== "" ? Number(r.first_price) : -110;
    const clvVal = r.clv_pts !== "" ? Number(r.clv_pts) : null;
    const clvDir = clvVal != null ? (clvVal > 0.001 ? 1 : clvVal < -0.001 ? -1 : 0) : null;
    const b = { won: r.result === "W", push: r.result === "P", price, units: Number(r.units), clvDir, clvVal };
    if (r.kind === "moneyline") segs.ml_all.push(b);
    else if (r.kind === "spread") segs.spread_all.push(b);
    else if (r.kind === "prop") {
      const grp = String(r.group || "");
      const side = String(r.side || "").toLowerCase();
      const proj = Number(r.projection), ln = Number(r.first_line), act = Number(r.actual);
      const gap = (Number.isFinite(proj) && Number.isFinite(ln)) ? Math.abs(proj - ln) : 0;
      if ((grp === "WR" || grp === "QB") && Number.isFinite(proj) && Number.isFinite(ln) && Number.isFinite(act)) {
        propMae[grp].n++;
        propMae[grp].leo += Math.abs(proj - act);
        propMae[grp].mkt += Math.abs(ln - act);
      }
      if (grp === "WR" && side === "over") { segs.wr_over.push(b); wrByGap[gap < 10 ? "0-10" : gap < 20 ? "10-20" : "20+"].push(b); }
      else if (grp === "WR" && side === "under") { segs.wr_under.push(b); wrByGap[gap < 10 ? "0-10" : gap < 20 ? "10-20" : "20+"].push(b); }
      else if (grp === "QB" && side === "over") { segs.qb_over.push(b); qbByGap[gap < 20 ? "0-20" : gap < 35 ? "20-35" : "35+"].push(b); }
      else if (grp === "QB" && side === "under") { segs.qb_under.push(b); qbByGap[gap < 20 ? "0-20" : gap < 35 ? "20-35" : "35+"].push(b); }
    }
  }

  // Official WR1/WR2 Receiving Yards Calls (data/nfl/rec-picks/*.json)
  const recDir = path.join(NFL, "rec-picks");
  const recOfficial = [];
  const clvPropMap = new Map();
  for (const r of clvRows) {
    if (r.kind === "prop") clvPropMap.set(`${r.date}|${String(r.player || "").toLowerCase()}`, r);
  }
  for (const f of fs.readdirSync(recDir).filter(x => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort()) {
    const doc = JSON.parse(fs.readFileSync(path.join(recDir, f), "utf8"));
    for (const c of (doc.calls || [])) {
      if (c.result !== "W" && c.result !== "L" && c.result !== "P") continue;
      const clv = clvPropMap.get(`${doc.date || f.slice(0, 10)}|${String(c.player || "").toLowerCase()}`);
      const clvVal = clv && clv.clv_pts !== "" ? Number(clv.clv_pts) : null;
      const clvDir = clvVal != null ? (clvVal > 0.001 ? 1 : clvVal < -0.001 ? -1 : 0) : null;
      recOfficial.push({
        won: c.result === "W", push: c.result === "P",
        price: Number(c.price), units: Number(c.units), clvDir, clvVal
      });
    }
  }

  return {
    total_games: (rv.games || []).length,
    mae_leo: gN ? r3(leoMae / gN) : null,
    mae_mkt: gN ? r3(mktMae / gN) : null,
    wr_mae_leo: propMae.WR.n ? r2(propMae.WR.leo / propMae.WR.n) : null,
    wr_mae_mkt: propMae.WR.n ? r2(propMae.WR.mkt / propMae.WR.n) : null,
    qb_mae_leo: propMae.QB.n ? r2(propMae.QB.leo / propMae.QB.n) : null,
    qb_mae_mkt: propMae.QB.n ? r2(propMae.QB.mkt / propMae.QB.n) : null,
    ml_official_nov2: summarizeBets(mlOfficial),
    spread_official_nov2: summarizeBets(spreadOfficial),
    ml_all_clv: summarizeBets(segs.ml_all),
    spread_all_clv: summarizeBets(segs.spread_all),
    wr_rec_official_dec6: summarizeBets(recOfficial),
    wr_over_all: summarizeBets(segs.wr_over),
    wr_under_all: summarizeBets(segs.wr_under),
    qb_over_all: summarizeBets(segs.qb_over),
    qb_under_all: summarizeBets(segs.qb_under),
    wr_by_gap: Object.fromEntries(Object.entries(wrByGap).map(([k, v]) => [k, summarizeBets(v)])),
    qb_by_gap: Object.fromEntries(Object.entries(qbByGap).map(([k, v]) => [k, summarizeBets(v)]))
  };
}

const out = {
  generated_at: new Date().toISOString(),
  nba_props: auditNbaProps(),
  nba_games: auditNbaGameMarkets(),
  nfl: auditNflMarkets()
};

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(out, null, 2));
} else {
  const fmt = (name, s) =>
    `${name.padEnd(26)} n=${String(s.n).padStart(4)} (${s.w}-${s.l}${s.p ? "-" + s.p : ""}) ` +
    `win=${s.win_pct != null ? s.win_pct.toFixed(1) + "%±" + s.win_moe95.toFixed(1) : "n/a"} ` +
    `BE=${s.be_pct.toFixed(1)}% (avg ${s.avg_price > 0 ? "+" : ""}${s.avg_price}) ` +
    `u=${s.units >= 0 ? "+" : ""}${s.units.toFixed(2)} (±${s.units_moe95 ?? "?"}) ` +
    `CLV[n=${s.clv_n}/${s.n}]: ${s.toward_pct ?? "-"}% toward / ${s.against_pct ?? "-"}% against`;

  console.log("=== 1A. NBA PROPS — SHADOW LAB (Dec 1-25) ===");
  for (const [k, v] of Object.entries(out.nba_props.shadow_lanes)) console.log(fmt(k.toUpperCase(), v));
  console.log("\n=== 1B. NBA PROPS — PUBLIC LEANS (Dec 16-25) ===");
  for (const [k, v] of Object.entries(out.nba_props.public_lanes)) console.log(fmt(k.toUpperCase(), v));
  console.log("\n=== 1C. NBA GAME MARKETS ===");
  console.log(`MAE: Leo ${out.nba_games.mae_leo} vs Market ${out.nba_games.mae_mkt} | Brier: Leo ${out.nba_games.brier_leo} vs Market ${out.nba_games.brier_mkt}`);
  console.log(fmt("NBA ML (Official)", out.nba_games.ml_official));
  console.log(fmt("NBA Spread (All)", out.nba_games.spread_all));
  console.log(fmt("NBA Spread (Gap >=2)", out.nba_games.spread_gap_2plus));
  for (const [k, v] of Object.entries(out.nba_games.spread_by_gap)) console.log(fmt("  NBA Spread " + k, v));
  console.log("\n=== 1D. NFL MARKETS ===");
  console.log(`MAE: Leo ${out.nfl.mae_leo} vs Market ${out.nfl.mae_mkt}`);
  console.log(fmt("NFL ML (Off Nov2+)", out.nfl.ml_official_nov2));
  console.log(fmt("NFL ML (All CLV)", out.nfl.ml_all_clv));
  console.log(fmt("NFL Spread (Off Nov2+)", out.nfl.spread_official_nov2));
  console.log(fmt("NFL Spread (All CLV)", out.nfl.spread_all_clv));
  console.log(fmt("NFL WR Rec (Off Dec6+)", out.nfl.wr_rec_official_dec6));
  console.log(fmt("NFL WR Rec Over (All)", out.nfl.wr_over_all));
  console.log(fmt("NFL WR Rec Under (All)", out.nfl.wr_under_all));
  console.log(fmt("NFL QB Pass Over (All)", out.nfl.qb_over_all));
  console.log(fmt("NFL QB Pass Under (All)", out.nfl.qb_under_all));
  console.log("\n=== 2A. NBA PROPS MISS DECOMPOSITION ===");
  console.table(out.nba_props.decomp_by_stat);
  console.log("\n=== 2B. NBA PROPS LOSS DRIVERS ===");
  console.log(out.nba_props.loss_drivers);
  console.log("\n=== 2C. NBA PROPS GAP BUCKETS (ADVERSE SELECTION CHECK) ===");
  for (const g of out.nba_props.gap_analysis) {
    console.log(`${g.bucket.padEnd(22)} n=${String(g.n).padStart(4)} win=${g.win_pct}%±${g.win_moe95}% BE=${g.be_pct}% u=${g.units >= 0 ? "+" : ""}${g.units}u ROI=${g.roi_pct}% | minMAE=${g.min_mae} (6+min miss: ${g.big_min_miss_6p_pct}%) | Leo-Mkt MAE=${g.leo_minus_mkt_mae >= 0 ? "+" : ""}${g.leo_minus_mkt_mae}`);
  }
  console.log("\n=== 2D. NFL PROPS GAP BUCKETS ===");
  for (const [k, v] of Object.entries(out.nfl.wr_by_gap)) console.log(fmt("WR Rec gap " + k, v));
  for (const [k, v] of Object.entries(out.nfl.qb_by_gap)) console.log(fmt("QB Pass gap " + k, v));
}
