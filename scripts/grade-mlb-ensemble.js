#!/usr/bin/env node
/*
  Grade the MLB secondary models and the ensemble (2027 onward), and keep the
  Elo state current. Built 2026-11-28 with scripts/lib/mlb-ensemble-live.js.

    node scripts/grade-mlb-ensemble.js [--season 2027] [--today YYYY-MM-DD]

  OFF-SEASON GUARD: exits without writing while data/mlb-offseason.json exists
  or for any season before 2027. 2026 records are never read for writing.

  Reads:   data/ensemble/mlb-<season>-reads.json   frozen pre-game reads
  Writes:  data/ensemble/mlb-<season>-elo.json     Elo ratings after every final
           data/ensemble/mlb-<season>-graded.json  per-game grades + summary

  Grading is separate from Leo's official record: nothing here touches
  data/results_log.csv, data/results.json or any published pick. The ensemble
  is labelled "early read, N of 50" until it has 50 graded calls. A "call" is
  one game's winner side; every frozen read is graded (no threshold), the
  same way for all four rows so they compare like for like.
*/
"use strict";
const fs = require("fs");
const path = require("path");
const C = require("./lib/mlb-ensemble-core");
const Live = require("./lib/mlb-ensemble-live");

const ROOT = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const arg = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const etToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const TODAY = arg("--today", etToday());
const SEASON = Number(arg("--season", TODAY.slice(0, 4)));

const readJsonSafe = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (_) { return null; } };
const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2) + "\n", "utf8"); };

async function fetchJson(url) {
  const r = await fetch(url, { headers: { "user-agent": "Leo ensemble grader" } });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.json();
}

function earlyLabel(n) {
  return n < Live.EARLY_READ_N ? `early read, ${n} of ${Live.EARLY_READ_N}` : `${n} graded`;
}

function gradeOne(read, homeRuns, awayRuns) {
  const homeWon = homeRuns > awayRuns ? 1 : 0;
  const margin = homeRuns - awayRuns;
  const one = (p, m) => {
    if (!Number.isFinite(p)) return null;
    const q = C.clamp(p, 1e-6, 1 - 1e-6);
    return { right: (q >= 0.5 ? 1 : 0) === homeWon, brier: (q - homeWon) ** 2, log_loss: -(homeWon ? Math.log(q) : Math.log(1 - q)), margin_miss: Number.isFinite(m) ? Math.abs(m - margin) : null };
  };
  return {
    home_runs: homeRuns, away_runs: awayRuns,
    single: one(read.single_home_prob, read.single_home_margin),
    elo: one(read.elo_home_prob, read.elo_home_margin),
    eff: one(read.eff_home_prob, read.eff_home_margin),
    ens: one(read.ens_home_prob, read.ens_home_margin)
  };
}

function summarize(graded) {
  const out = {};
  for (const k of ["single", "elo", "eff", "ens"]) {
    const xs = graded.map(g => g[k]).filter(Boolean);
    const n = xs.length;
    const mm = xs.filter(x => x.margin_miss !== null);
    out[k] = n ? {
      n, right: xs.filter(x => x.right).length,
      winner_pct: +(xs.filter(x => x.right).length / n).toFixed(4),
      margin_miss: mm.length ? +(mm.reduce((s, x) => s + x.margin_miss, 0) / mm.length).toFixed(3) : null,
      brier: +(xs.reduce((s, x) => s + x.brier, 0) / n).toFixed(4),
      log_loss: +(xs.reduce((s, x) => s + x.log_loss, 0) / n).toFixed(4)
    } : { n: 0 };
  }
  return out;
}

async function main() {
  const why = Live.guard(ROOT, `${SEASON}-06-01`);
  if (why) { console.log(`MLB ensemble grading skipped: ${why}.`); return; }
  const dir = path.join(ROOT, "data", "ensemble");
  const params = readJsonSafe(path.join(ROOT, "data", "mlb-ensemble-params.json"));
  const seed = readJsonSafe(path.join(dir, `mlb-seed-${SEASON - 1}.json`));
  if (!params || !seed) { console.log("MLB ensemble grading skipped: params or seed missing (run scripts/build-mlb-ensemble-seed.js)."); return; }
  const reads = (readJsonSafe(path.join(dir, `mlb-${SEASON}-reads.json`)) || { games: {} }).games;
  const statePath = path.join(dir, `mlb-${SEASON}-elo.json`);
  const state = readJsonSafe(statePath) || { season: SEASON, ratings: C.eloNewSeason(seed.elo_end || {}), applied: [] };
  const applied = new Set(state.applied.map(String));

  const sched = await fetchJson(`https://statsapi.mlb.com/api/v1/schedule?sportId=1&gameType=R,F,D,L,W&season=${SEASON}&startDate=${SEASON}-03-01&endDate=${TODAY}`);
  const finals = [];
  for (const d of sched.dates || []) for (const g of d.games || []) {
    const st = g.status || {};
    if (st.abstractGameState !== "Final" || /Postponed|Cancelled|Suspended/i.test(st.detailedState || "")) continue;
    const h = g.teams.home, a = g.teams.away;
    if (!Number.isFinite(h.score) || !Number.isFinite(a.score) || h.score === a.score) continue;
    finals.push({ pk: String(g.gamePk), date: d.date, homeId: h.team.id, awayId: a.team.id, homeRuns: h.score, awayRuns: a.score });
  }
  finals.sort((x, y) => x.date.localeCompare(y.date) || x.pk.localeCompare(y.pk));

  // Elo: every final updates once, in date order, with the frozen pre-game
  // Elo chance when there is one. A game with no frozen read (a missed
  // capture) updates on team ratings and home edge only.
  let updates = 0;
  for (const f of finals) {
    if (applied.has(f.pk)) continue;
    const r = reads[f.pk];
    const p = r && Number.isFinite(r.elo_home_prob) ? r.elo_home_prob
      : 1 / (1 + Math.pow(10, -(((state.ratings[f.homeId] ?? C.ELO_MEAN) - (state.ratings[f.awayId] ?? C.ELO_MEAN) + params.elo.hfa) / 400)));
    C.eloUpdate(params.elo, state.ratings, f.homeId, f.awayId, p, f.homeRuns, f.awayRuns);
    applied.add(f.pk); updates++;
  }
  state.applied = [...applied];
  state.updated_through = TODAY;
  writeJson(statePath, state);

  const finalByPk = new Map(finals.map(f => [f.pk, f]));
  const graded = [];
  for (const [pk, r] of Object.entries(reads)) {
    const f = finalByPk.get(pk);
    if (!f) continue;
    graded.push({ game_pk: Number(pk), date: r.date, game: `${r.away_team} @ ${r.home_team}`, ens_pick_team: r.ens_pick_team, ens_pick_prob: r.ens_pick_prob, ...gradeOne(r, f.homeRuns, f.awayRuns) });
  }
  graded.sort((a, b) => a.date.localeCompare(b.date) || a.game_pk - b.game_pk);
  const summary = summarize(graded);
  const n = summary.ens.n || 0;
  writeJson(path.join(dir, `mlb-${SEASON}-graded.json`), {
    season: SEASON,
    version: Live.ENSEMBLE_VERSION,
    graded_through: TODAY,
    labels: { single: "Leo (single)", elo: "Elo model", eff: "Efficiency model", ens: "Ensemble (average of the three)" },
    ensemble_status: n < Live.EARLY_READ_N ? "early_read" : "graded",
    ensemble_label: earlyLabel(n),
    note: "Graded separately from Leo's official record. Every frozen pre-game read counts, winner side only, no threshold.",
    summary,
    games: graded
  });
  console.log(`MLB ensemble: ${updates} Elo update(s), ${graded.length} graded read(s); ensemble ${earlyLabel(n)}.`);
}

main().catch(e => { console.error(e); process.exit(1); });
