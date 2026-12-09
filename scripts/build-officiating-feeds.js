#!/usr/bin/env node
/**
 * Build lightweight public summary CSV & JSON feeds for 3-sport officiating trends:
 *   data/officiating/nfl-referees.csv  & .json
 *   data/officiating/nba-referees.csv  & .json
 *   data/officiating/mlb-umpires.csv   & .json
 *
 * Pure summary display outputs (no model code or internal weights).
 * Auto-called whenever officiating hubs rebuild, or run directly:
 *   node scripts/build-officiating-feeds.js
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "data/officiating");

const csvCell = v => {
  if (v == null) return "";
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const writeFeed = (base, meta, cols, rows) => {
  fs.mkdirSync(OUT, { recursive: true });
  const csv = [cols.join(","), ...rows.map(r => cols.map(c => csvCell(r[c])).join(","))].join("\n") + "\n";
  fs.writeFileSync(path.join(OUT, `${base}.csv`), csv);
  fs.writeFileSync(path.join(OUT, `${base}.json`), JSON.stringify({ ...meta, columns: cols, officials: rows }, null, 2) + "\n");
};

function buildNfl() {
  const p = path.join(ROOT, "data/nfl/referees.json");
  if (!fs.existsSync(p)) return 0;
  const doc = JSON.parse(fs.readFileSync(p, "utf8"));
  const cols = ["referee", "games", "home_ats", "home_ats_pct", "home_ats_units", "home_ml", "home_ml_pct", "over_under", "over_pct", "lean"];
  const rows = Object.entries(doc.referees || {})
    .map(([name, d]) => {
      const s = d.since_2023 || {};
      const r4 = d.rolling_4y || s;
      return {
        referee: name,
        games: s.n || 0,
        home_ats: s.home_ats || "",
        home_ats_pct: s.home_ats_pct != null ? Number(s.home_ats_pct).toFixed(3) : "",
        home_ats_units: s.home_ats_units != null ? Number(s.home_ats_units).toFixed(2) : "",
        home_ml: s.home_ml || "",
        home_ml_pct: s.home_ml_pct != null ? Number(s.home_ml_pct).toFixed(3) : "",
        over_under: s.over_under || "",
        over_pct: s.over_pct != null ? Number(s.over_pct).toFixed(3) : "",
        lean: (r4 && r4.lean) || s.lean || "neutral"
      };
    })
    .filter(r => r.games >= 10)
    .sort((a, b) => Number(b.home_ats_pct || 0) - Number(a.home_ats_pct || 0));
  writeFeed("nfl-referees", { sport: "nfl", seasons: "2023 to 2026", updated_utc: doc.updated_at || new Date().toISOString() }, cols, rows);
  return rows.length;
}

function buildNba() {
  const p = path.join(ROOT, "data/nba/referees.json");
  if (!fs.existsSync(p)) return 0;
  const doc = JSON.parse(fs.readFileSync(p, "utf8"));
  const cols = ["official", "games", "home_ats", "home_ats_pct", "home_ats_units", "over_under", "over_pct", "avg_ou_diff", "avg_fouls", "avg_fta", "avg_home_fta_diff", "lean", "ou_lean"];
  const rows = Object.entries(doc.referees || {})
    .map(([name, d]) => {
      const o = d.overall || {};
      return {
        official: name,
        games: o.n || 0,
        home_ats: o.home_ats || "",
        home_ats_pct: o.home_ats_pct != null ? Number(o.home_ats_pct).toFixed(3) : "",
        home_ats_units: o.home_ats_units != null ? Number(o.home_ats_units).toFixed(2) : "",
        over_under: o.over_under || "",
        over_pct: o.over_pct != null ? Number(o.over_pct).toFixed(3) : "",
        avg_ou_diff: o.avg_ou_diff != null ? Number(o.avg_ou_diff).toFixed(1) : "",
        avg_fouls: o.avg_fouls != null ? Number(o.avg_fouls).toFixed(1) : "",
        avg_fta: o.avg_fta != null ? Number(o.avg_fta).toFixed(1) : "",
        avg_home_fta_diff: o.avg_home_fta_diff != null ? Number(o.avg_home_fta_diff).toFixed(1) : "",
        lean: o.lean || "neutral",
        ou_lean: o.ou_lean || "neutral"
      };
    })
    .filter(r => r.games >= 5)
    .sort((a, b) => (b.games >= 15 ? 1 : 0) - (a.games >= 15 ? 1 : 0) || Number(b.home_ats_pct || 0) - Number(a.home_ats_pct || 0));
  writeFeed("nba-referees", { sport: "nba", seasons: doc.seasons || "2025-26 to 2026-27", updated_utc: doc.updated_at || new Date().toISOString() }, cols, rows);
  return rows.length;
}

function buildMlb() {
  const p = path.join(ROOT, "data/mlb/umpires.json");
  if (!fs.existsSync(p)) return 0;
  const doc = JSON.parse(fs.readFileSync(p, "utf8"));
  const cols = ["umpire", "games", "avg_runs", "runs_vs_lg", "home_ml", "home_win_pct", "over_under", "over_pct", "zone_lean", "side_lean"];
  const rows = Object.entries(doc.umpires || {})
    .map(([name, d]) => {
      const o = d.overall || {};
      return {
        umpire: name,
        games: o.n || 0,
        avg_runs: o.avg_runs != null ? Number(o.avg_runs).toFixed(2) : "",
        runs_vs_lg: o.runs_vs_lg != null ? Number(o.runs_vs_lg).toFixed(2) : "",
        home_ml: o.home_ml || "",
        home_win_pct: o.home_win_pct != null ? Number(o.home_win_pct).toFixed(3) : "",
        over_under: o.over_under || "",
        over_pct: o.over_pct != null ? Number(o.over_pct).toFixed(3) : "",
        zone_lean: o.zone_lean || "neutral",
        side_lean: o.lean || "neutral"
      };
    })
    .filter(r => r.games >= 20)
    .sort((a, b) => Number(b.runs_vs_lg || 0) - Number(a.runs_vs_lg || 0));
  writeFeed("mlb-umpires", { sport: "mlb", seasons: doc.seasons || "2024 to 2026", updated_utc: doc.updated_at || new Date().toISOString() }, cols, rows);
  return rows.length;
}

function build() {
  const nfl = buildNfl();
  const nba = buildNba();
  const mlb = buildMlb();
  console.log(`Officiating feeds written: NFL=${nfl}, NBA=${nba}, MLB=${mlb}`);
  return { nfl, nba, mlb };
}

if (require.main === module) build();
module.exports = { build };
