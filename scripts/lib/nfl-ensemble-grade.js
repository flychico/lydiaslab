/**
 * Leo NFL ensemble grading (leo-nfl-ens-v1). Kept apart from the Leo (single)
 * ledger on purpose: nfl-game-ledger.csv and every record built from it are
 * unchanged; the ensemble gets its own append-only ledger and summary.
 *
 *   data/nfl/ensemble-ledger.csv   one row per final game, written once, never rewritten
 *   data/nfl/ensemble-record.json  the summary the pages read
 *
 * What is graded is the frozen read: the last prediction-history.csv row
 * before kickoff (the published read when the card went out first), the same
 * read Leo (single) is graded on.
 *
 * Calls use Leo's rule book (scripts/lib/nfl-calls.js, thresholds unchanged)
 * on the ensemble's numbers: moneyline above 60% and priced better than -230;
 * spread under the rule in force for that date, at the frozen read's line.
 * The Tuesday spread lock is Leo (single)'s and is not applied to the
 * ensemble. Lines and prices only decide and grade calls; they are never an
 * input to any number.
 *
 * "N of 50 graded" until the ensemble has 50 graded calls.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { splitCsv } = require("./odds-history");
const { frozenPredictions } = require("./prediction-history");
const CALLS = require("./nfl-calls");

const EARLY_UNTIL = 50;
const COLS = ["date", "graded_at", "game_id", "matchup", "away", "home", "week", "ens_model",
  "ens_pick", "ens_prob", "ens_home_prob", "ens_margin", "elo_home_prob", "elo_margin", "eff_home_prob", "eff_margin",
  "single_pick", "single_home_prob", "single_margin", "away_score", "home_score", "winner",
  "ens_winner_right", "single_winner_right", "ens_brier", "single_brier", "ens_margin_miss", "single_margin_miss",
  "ens_ml_call", "ens_ml_price", "ens_ml_result", "ens_spread_call", "ens_spread_line", "ens_spread_result"];
const r3 = x => x == null ? "" : Math.round(x * 1000) / 1000;
const q = v => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

function readLedger(file) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const head = splitCsv(lines[0]);
  return lines.slice(1).map(l => { const c = splitCsv(l); const r = {}; head.forEach((h, i) => r[h] = c[i] ?? ""); return r; });
}

/** One graded row from a frozen read and a final score. Pure. */
function gradeRow(p, hs, as, gradedAt) {
  const margin = hs - as, homeWin = margin > 0 ? 1 : margin < 0 ? 0 : null;
  const winner = margin > 0 ? p.home : margin < 0 ? p.away : "TIE";
  const singleHome = p.raw_model_prob != null ? p.raw_model_prob : (p.pick === p.home ? p.model_prob : 1 - p.model_prob);
  const c = CALLS.calls({ away: p.away, home: p.home, pick: p.ens_pick, model_prob: p.ens_prob, price: p.ens_price,
    exp_margin: p.ens_margin, spread_line: p.spread_line, date: p.date, _plain: true });
  const mlRes = !c.ml.call ? "" : winner === "TIE" ? "P" : c.ml.call === winner ? "W" : "L";
  let spRes = "";
  if (c.spread.call && p.spread_line != null) {
    const cover = c.spread.call === p.home ? margin - p.spread_line : p.spread_line - margin;
    spRes = cover === 0 ? "P" : cover > 0 ? "W" : "L";
  }
  return {
    date: p.date, graded_at: gradedAt, game_id: p.game_id, matchup: p.matchup, away: p.away, home: p.home, week: p.week,
    ens_model: p.ens_model, ens_pick: p.ens_pick, ens_prob: p.ens_prob, ens_home_prob: p.ens_home_prob, ens_margin: p.ens_margin,
    elo_home_prob: p.elo_home_prob, elo_margin: p.elo_margin, eff_home_prob: p.eff_home_prob, eff_margin: p.eff_margin,
    single_pick: p.pick, single_home_prob: r3(singleHome), single_margin: p.exp_margin,
    away_score: as, home_score: hs, winner,
    ens_winner_right: homeWin == null ? "" : ((p.ens_home_prob >= 0.5 ? 1 : 0) === homeWin ? 1 : 0),
    single_winner_right: homeWin == null ? "" : ((singleHome >= 0.5 ? 1 : 0) === homeWin ? 1 : 0),
    ens_brier: homeWin == null ? "" : r3((p.ens_home_prob - homeWin) ** 2),
    single_brier: homeWin == null ? "" : r3((singleHome - homeWin) ** 2),
    ens_margin_miss: r3(Math.abs(p.ens_margin - margin)),
    single_margin_miss: p.exp_margin == null ? "" : r3(Math.abs(p.exp_margin - margin)),
    ens_ml_call: c.ml.call || "", ens_ml_price: c.ml.call ? p.ens_price : "", ens_ml_result: mlRes,
    ens_spread_call: c.spread.call || "", ens_spread_line: c.spread.call ? p.spread_line : "", ens_spread_result: spRes
  };
}

/** Summary of a ledger (array of row objects, string or number values). Pure. */
function summarize(rows) {
  const num = v => { const x = parseFloat(v); return Number.isFinite(x) ? x : null; };
  const rec = key => { const o = { w: 0, l: 0, p: 0 }; for (const r of rows) { const v = r[key]; if (v === "W") o.w++; else if (v === "L") o.l++; else if (v === "P") o.p++; } return o; };
  const avg = key => { const v = rows.map(r => num(r[key])).filter(x => x != null); return v.length ? Math.round(1000 * v.reduce((s, x) => s + x, 0) / v.length) / 1000 : null; };
  const ml = rec("ens_ml_result"), spread = rec("ens_spread_result");
  const calls = ml.w + ml.l + ml.p + spread.w + spread.l + spread.p;
  const sideStats = (pCol, mCol) => {
    let w = 0, l = 0, bSum = 0, bN = 0, mSum = 0, mN = 0;
    for (const r of rows) {
      const hs = num(r.home_score), as = num(r.away_score), p = num(r[pCol]), m = num(r[mCol]);
      if (hs == null || as == null || hs === as) continue;
      const y = hs > as ? 1 : 0;
      if (p != null) {
        if ((p >= 0.5 ? 1 : 0) === y) w++; else l++;
        bSum += (p - y) ** 2; bN++;
      }
      if (m != null) { mSum += Math.abs(m - (hs - as)); mN++; }
    }
    const n = w + l;
    return { w, l, n, winner_right: n ? Math.round(1000 * w / n) / 1000 : null, brier: bN ? Math.round(1000 * bSum / bN) / 1000 : null, margin_miss: mN ? Math.round(1000 * mSum / mN) / 1000 : null };
  };
  return {
    model: "leo-nfl-ens-v1", games: rows.length, graded_calls: calls,
    early_read: calls < EARLY_UNTIL, label: calls < EARLY_UNTIL ? `${calls} of ${EARLY_UNTIL} graded` : `${calls} graded calls`,
    moneyline: ml, spread,
    ensemble: { winner_right: avg("ens_winner_right"), brier: avg("ens_brier"), margin_miss: avg("ens_margin_miss") },
    single_same_games: { winner_right: avg("single_winner_right"), brier: avg("single_brier"), margin_miss: avg("single_margin_miss") },
    elo: sideStats("elo_home_prob", "elo_margin"),
    eff: sideStats("eff_home_prob", "eff_margin")
  };
}

/**
 * Grade every frozen read that has ensemble numbers, a final score and no
 * ledger row yet. finals: Map game_id -> { hs, as } (final games only).
 */
function grade({ dir, finals }) {
  const hist = path.join(dir, "prediction-history.csv"), file = path.join(dir, "ensemble-ledger.csv");
  if (!fs.existsSync(hist)) return { appended: 0 };
  const have = new Set(readLedger(file).map(r => r.game_id));
  const dates = new Set();
  const lines = fs.readFileSync(hist, "utf8").split(/\r?\n/).filter(Boolean);
  const head = splitCsv(lines[0]), di = head.indexOf("date"), ei = head.indexOf("ens_home_prob");
  if (ei < 0) return { appended: 0 };
  for (let i = 1; i < lines.length; i++) { const c = splitCsv(lines[i]); if (c[ei]) dates.add(c[di]); }
  const at = new Date().toISOString(), out = [];
  for (const d of [...dates].sort()) {
    for (const p of frozenPredictions(hist, d)) {
      if (have.has(p.game_id) || p.ens_home_prob == null || p.ens_margin == null) continue;
      const f = finals.get(p.game_id); if (!f) continue;
      out.push(gradeRow(p, f.hs, f.as, at)); have.add(p.game_id);
    }
  }
  if (!fs.existsSync(file)) fs.writeFileSync(file, COLS.join(",") + "\n");
  if (out.length) fs.appendFileSync(file, out.map(r => COLS.map(c => q(r[c])).join(",")).join("\n") + "\n");
  const summary = { ...summarize(readLedger(file)), updated_at: at,
    rules: "Leo's call rules on the ensemble's numbers: moneyline above 60% and better than -230; spread under the rule in force for the date, at the frozen read's line (the Tuesday lock is not applied)." };
  fs.writeFileSync(path.join(dir, "ensemble-record.json"), JSON.stringify(summary, null, 2) + "\n");
  return { appended: out.length, summary };
}

module.exports = { EARLY_UNTIL, COLS, gradeRow, summarize, grade, readLedger };
