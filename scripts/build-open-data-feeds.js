#!/usr/bin/env node
/**
 * Build expanded CC BY 4.0 public open-data feeds under data/feed/ and
 * master catalog data/feed/catalog.json for /data-feed/, AI assistants,
 * prediction trackers, and researchers.
 *
 * Pure read-only transform of already-built public repo data files:
 *   - data/feed/nba-player-projections.{csv,json}  (pure Leo NBA projections, zero book lines)
 *   - data/feed/nba-leans.{csv,json}               (graded NBA Leo's Leans ledger since Dec 16)
 *   - data/feed/nfl-player-projections.{csv,json}  (pure Leo NFL projections, zero book lines)
 *   - data/feed/nfl-props-graded.{csv,json}        (graded NFL WR receiving + TD + lean ledger)
 *   - data/feed/nba-injuries.{csv,json}            (official NBA Injury Report PDF feed + trades)
 *   - data/feed/nfl-trends.{csv,json}              (10-season NFL situational trends library)
 *   - data/feed/nba-trends.{csv,json}              (2-season NBA situational trends library)
 *   - data/feed/catalog.json                       (master machine-readable catalog of all feeds)
 *
 * Zero sportsbook names, zero internal filter/threshold jargon, zero external fetches.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const FEED_DIR = path.join(ROOT, "data", "feed");
fs.mkdirSync(FEED_DIR, { recursive: true });

const NOW_ISO = new Date().toISOString().replace(/\.\d+Z$/, "Z");

function readJson(rel, fb = null) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8")); } catch { return fb; }
}
function csvCell(v) {
  const s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function writeFeed(baseName, cols, rows, meta) {
  const csv = [cols.join(","), ...rows.map(r => cols.map(c => csvCell(r[c])).join(","))].join("\n") + "\n";
  const jsonDoc = {
    ...meta,
    license: "CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)",
    attribution: "Leo by New Dawn Horizon (https://ndhorizon.com/data-feed/)",
    updated_utc: NOW_ISO,
    count: rows.length,
    columns: cols,
    rows,
  };
  fs.writeFileSync(path.join(FEED_DIR, baseName + ".csv"), csv);
  fs.writeFileSync(path.join(FEED_DIR, baseName + ".json"), JSON.stringify(jsonDoc, null, 2) + "\n");
  return rows.length;
}
function countCsvRows(rel) {
  const fp = path.join(ROOT, rel);
  if (!fs.existsSync(fp)) return 0;
  const lines = fs.readFileSync(fp, "utf8").trim().split(/\r?\n/);
  return Math.max(0, lines.length - 1);
}
const r1 = v => (v == null || !Number.isFinite(+v) ? "" : +(Math.round(+v * 10) / 10).toFixed(1));
const r2 = v => (v == null || !Number.isFinite(+v) ? "" : +(Math.round(+v * 100) / 100).toFixed(2));
const r3 = v => (v == null || !Number.isFinite(+v) ? "" : +(Math.round(+v * 1000) / 1000).toFixed(3));

// 1. NBA Player Projections (Today's Slate — pure Leo projections & boxscore baselines, zero book lines)
function buildNbaPlayerProjections() {
  const doc = readJson("data/nba/props-today.json", {});
  const players = Array.isArray(doc.players) ? doc.players : [];
  const cols = [
    "date", "game_id", "tip_utc", "player", "team", "opponent", "home",
    "status", "games_played", "b2b", "proj_minutes",
    "proj_pts", "proj_reb", "proj_ast", "proj_pra",
    "l5_pts", "season_pts", "l5_reb", "season_reb", "l5_ast", "season_ast"
  ];
  const rows = players
    .filter(p => p && p.player && p.markets)
    .map(p => {
      const m = p.markets || {};
      return {
        date: doc.date || "",
        game_id: p.game_id || "",
        tip_utc: p.tip_utc ? String(p.tip_utc).replace(/\.\d+Z$/, "Z") : "",
        player: p.player,
        team: p.team || "",
        opponent: p.opp || "",
        home: p.home ? 1 : 0,
        status: p.status || "active",
        games_played: p.games ?? "",
        b2b: p.b2b ? 1 : 0,
        proj_minutes: r1(p.minutes),
        proj_pts: r1(m.pts && m.pts.proj),
        proj_reb: r1(m.reb && m.reb.proj),
        proj_ast: r1(m.ast && m.ast.proj),
        proj_pra: r1(m.pra && m.pra.proj),
        l5_pts: r1(m.pts && m.pts.l5_avg),
        season_pts: r1(m.pts && m.pts.season_avg),
        l5_reb: r1(m.reb && m.reb.l5_avg),
        season_reb: r1(m.reb && m.reb.season_avg),
        l5_ast: r1(m.ast && m.ast.l5_avg),
        season_ast: r1(m.ast && m.ast.season_avg),
      };
    })
    .sort((a, b) => (Number(b.proj_pra) || 0) - (Number(a.proj_pra) || 0));
  const count = writeFeed("nba-player-projections", cols, rows, {
    id: "nba-player-projections",
    sport: "NBA",
    date: doc.date || "",
    description: "Leo independent pre-tip NBA player projections (points, rebounds, assists, PRA, projected minutes) and recent boxscore averages. No sportsbook lines included.",
  });
  return { count, date: doc.date || "" };
}

// 2. NBA Graded Player Leans Ledger (Leo's Leans since Dec 16)
function buildNbaLeans() {
  const doc = readJson("data/nba/prop-picks/record.json", {});
  const days = Array.isArray(doc.days) ? doc.days : [];
  const cols = [
    "date", "game_id", "player", "team", "opponent", "home", "market",
    "side", "leo_proj", "line", "price", "actual", "actual_minutes", "result", "units"
  ];
  const rows = [];
  for (const day of days) {
    const d = day.date || "";
    const list = Array.isArray(day.calls) ? day.calls : (Array.isArray(day.picks) ? day.picks : []);
    for (const c of list) {
      if (!c || !c.player) continue;
      rows.push({
        date: d,
        game_id: c.game_id || "",
        player: c.player,
        team: c.team || "",
        opponent: c.opp || "",
        home: c.home ? 1 : 0,
        market: String(c.market || "").toUpperCase(),
        side: c.side || "",
        leo_proj: r1(c.proj),
        line: c.line ?? "",
        price: c.price ?? "",
        actual: c.actual ?? "",
        actual_minutes: c.actual_minutes ?? "",
        result: c.result || "PENDING",
        units: c.units != null ? r2(c.units) : "",
      });
    }
  }
  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.player).localeCompare(String(b.player)));
  const count = writeFeed("nba-leans", cols, rows, {
    id: "nba-leans",
    sport: "NBA",
    since: doc.since || "2026-12-16",
    summary: {
      graded: doc.graded || 0,
      won: doc.won || 0,
      lost: doc.lost || 0,
      push: doc.push || 0,
      void: doc.void || 0,
      units: doc.units != null ? r2(doc.units) : 0,
    },
    description: "Publicly graded ledger of Leo's NBA Player Leans since December 16, 2026, including frozen pre-tip projection, posted line, actual boxscore result, and flat 1-unit outcome.",
  });
  return { count, won: doc.won || 0, lost: doc.lost || 0, units: doc.units || 0 };
}

// 3. NFL Weekly Player Yardage Projections (pure Leo projections, zero book lines)
function buildNflPlayerProjections() {
  const wb = readJson("data/nfl/props-workbench.json", {});
  const props = Array.isArray(wb.props) ? wb.props : [];
  const cols = [
    "date", "game_id", "matchup", "player", "team", "opponent",
    "position", "depth", "market", "leo_proj", "expected_volume", "rate_used", "games_played"
  ];
  const rows = props
    .filter(p => p && p.player && p.projection != null)
    .map(p => ({
      date: p.date || "",
      game_id: p.game_id || "",
      matchup: p.matchup || "",
      player: p.player,
      team: p.team || "",
      opponent: p.opponent || "",
      position: p.position || "",
      depth: p.depth || "",
      market: p.market || "",
      leo_proj: r1(p.projection),
      expected_volume: r1(p.expected_volume),
      rate_used: r2(p.rate_used),
      games_played: p.games_played ?? "",
    }))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.game_id).localeCompare(String(b.game_id)) || (Number(b.leo_proj) || 0) - (Number(a.leo_proj) || 0));
  const count = writeFeed("nfl-player-projections", cols, rows, {
    id: "nfl-player-projections",
    sport: "NFL",
    dates: wb.dates || [],
    description: "Leo independent pre-kickoff NFL player yardage projections (quarterback passing, running back rushing, wide receiver and tight end receiving yards). No sportsbook lines included.",
  });
  return { count, dates: wb.dates || [] };
}

// 4. NFL Graded Player Ledger (Receiving Yards Calls + Focus Leans; excludes retired Anytime TD calls)
function buildNflPropsGraded() {
  const rec = readJson("data/nfl/rec-picks/record.json", {});
  const leans = readJson("data/nfl/lean-picks/record.json", {});
  const cols = [
    "date", "game_id", "category", "player", "team", "opponent",
    "side", "leo_proj", "line", "price", "actual", "result", "units"
  ];
  const rows = [];

  for (const day of (rec.days || [])) {
    const list = Array.isArray(day.calls) ? day.calls : (Array.isArray(day.picks) ? day.picks : []);
    for (const c of list) {
      if (!c || !c.player) continue;
      rows.push({
        date: c.date || day.date || "",
        game_id: c.game_id || "",
        category: "WR Receiving Yards",
        player: c.player,
        team: c.team || "",
        opponent: c.opponent || "",
        side: c.side || "",
        leo_proj: r1(c.projection),
        line: c.line ?? "",
        price: c.price ?? "",
        actual: c.actual ?? "",
        result: c.result || "PENDING",
        units: c.units != null ? r2(c.units) : "",
      });
    }
  }

  for (const day of (leans.days || [])) {
    const list = Array.isArray(day.calls) ? day.calls : (Array.isArray(day.picks) ? day.picks : []);
    for (const c of list) {
      if (!c || !c.player) continue;
      rows.push({
        date: c.date || day.date || "",
        game_id: c.game_id || "",
        category: "Focus Game Lean",
        player: c.player,
        team: c.team || "",
        opponent: c.opponent || "",
        side: c.side || "",
        leo_proj: r1(c.projection),
        line: c.line ?? "",
        price: c.price ?? "",
        actual: c.actual ?? "",
        result: c.result || "PENDING",
        units: c.units != null ? r2(c.units) : "",
      });
    }
  }

  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.category).localeCompare(String(b.category)) || String(a.player).localeCompare(String(b.player)));
  const count = writeFeed("nfl-props-graded", cols, rows, {
    id: "nfl-props-graded",
    sport: "NFL",
    summary: {
      receiving_yards: { since: rec.since || "", graded: rec.graded || 0, won: rec.won || 0, lost: rec.lost || 0, units: rec.units != null ? r2(rec.units) : 0 },
    },
    description: "Publicly graded NFL player prop calls (wide receiver receiving yards and focus game leans) frozen before kickoff with actual outcomes and 1-unit grading.",
  });
  return { count };
}

// 5. Official NBA Injury Report & Roster Moves Feed
function buildNbaInjuries() {
  const inj = readJson("data/nba/injuries-today.json", {});
  const movesDoc = readJson("data/nba/roster-moves.json", {});
  const players = Array.isArray(inj.players) ? inj.players : [];
  const cols = ["date", "report_et", "as_of_utc", "player", "team", "official_status", "detail", "source"];
  const rows = players
    .filter(p => p && p.name)
    .map(p => ({
      date: inj.date || "",
      report_et: inj.official_report_et || "",
      as_of_utc: inj.as_of || "",
      player: p.name,
      team: p.team || "",
      official_status: p.official_status || p.status || "",
      detail: p.detail || "",
      source: p.source || "official_nba",
    }))
    .sort((a, b) => String(a.team).localeCompare(String(b.team)) || String(a.player).localeCompare(String(b.player)));
  const moves = Array.isArray(movesDoc.moves) ? movesDoc.moves : (Array.isArray(movesDoc) ? movesDoc : []);
  const count = writeFeed("nba-injuries", cols, rows, {
    id: "nba-injuries",
    sport: "NBA",
    date: inj.date || "",
    official_report_et: inj.official_report_et || "",
    as_of_utc: inj.as_of || "",
    roster_moves: moves,
    description: "Structured CSV and JSON feed parsed from official NBA Injury Report PDFs (strict Out, Questionable, Doubtful, Probable statuses) plus tracked recent roster trades.",
  });
  return { count, date: inj.date || "", report_et: inj.official_report_et || "" };
}

// 6. Historical Situational Trends Libraries (NFL 10-season & NBA 2-season)
function buildTrendsFeeds() {
  const cols = ["sport", "id", "title", "market", "wins", "losses", "pushes", "win_pct", "units", "roi_pct", "seasons", "seasons_profitable", "active_upcoming"];
  const buildOne = (sport, srcPath, outBase, windowTxt) => {
    const doc = readJson(srcPath, {});
    const list = Array.isArray(doc.trends) ? doc.trends : [];
    const rows = list.map(t => ({
      sport,
      id: t.id || "",
      title: t.title || "",
      market: t.market || "",
      wins: t.w ?? 0,
      losses: t.l ?? 0,
      pushes: t.p ?? 0,
      win_pct: r1(t.pct),
      units: r1(t.units),
      roi_pct: r1(t.roi),
      seasons: t.seasons ?? "",
      seasons_profitable: t.seasons_up ?? "",
      active_upcoming: Array.isArray(t.upcoming) ? t.upcoming.length : 0,
    }));
    const count = writeFeed(outBase, cols, rows, {
      id: outBase,
      sport,
      window: doc.window || windowTxt,
      disclaimer: "Past results, not predictions. Leo never uses situational trends inside its predictive models.",
      description: `Historical ${sport} situational trends library (${doc.window || windowTxt}) with record, win rate, flat-unit return, ROI, and active upcoming spots.`,
    });
    return { count, window: doc.window || windowTxt };
  };
  const nfl = buildOne("NFL", "data/trends/nfl-library.json", "nfl-trends", "2017 to 2026 regular seasons");
  const nba = buildOne("NBA", "data/trends/nba-library.json", "nba-trends", "2025-26 to 2026-27 seasons");
  return { nfl, nba };
}

// 7. Master Machine-Readable Catalog (data/feed/catalog.json)
function buildCatalog(stats) {
  const nflPred = readJson("data/predictions/nfl.json", {});
  const nbaPred = readJson("data/predictions/nba.json", {});
  const nflArch = readJson("data/predictions/nfl/index.json", {});
  const nbaArch = readJson("data/predictions/nba/index.json", {});
  const nflRat = readJson("data/ratings/nfl.json", {});
  const nbaRat = readJson("data/ratings/nba.json", {});
  const nflRef = readJson("data/officiating/nfl-referees.json", {});
  const nbaRef = readJson("data/officiating/nba-referees.json", {});
  const mlbUmp = readJson("data/officiating/mlb-umpires.json", {});

  const datasets = [
    { id: "nfl-predictions", category: "predictions", sport: "NFL", name: "NFL Weekly Predictions (Current)", csv: "/data/predictions/nfl.csv", json: "/data/predictions/nfl.json", archive_index: "/data/predictions/nfl/index.json", rows: (nflPred.games || []).length, archives: nflArch.count || 0 },
    { id: "nba-predictions", category: "predictions", sport: "NBA", name: "NBA Daily Predictions (Today)", csv: "/data/predictions/nba.csv", json: "/data/predictions/nba.json", archive_index: "/data/predictions/nba/index.json", rows: (nbaPred.games || []).length, archives: nbaArch.count || 0 },
    { id: "nba-player-projections", category: "players", sport: "NBA", name: "NBA Player Projections (Today)", csv: "/data/feed/nba-player-projections.csv", json: "/data/feed/nba-player-projections.json", rows: stats.nbaProj.count, date: stats.nbaProj.date },
    { id: "nba-leans", category: "graded", sport: "NBA", name: "NBA Leo's Leans Graded Ledger", csv: "/data/feed/nba-leans.csv", json: "/data/feed/nba-leans.json", rows: stats.nbaLeans.count },
    { id: "nfl-player-projections", category: "players", sport: "NFL", name: "NFL Weekly Player Yardage Projections", csv: "/data/feed/nfl-player-projections.csv", json: "/data/feed/nfl-player-projections.json", rows: stats.nflProj.count },
    { id: "nfl-props-graded", category: "graded", sport: "NFL", name: "NFL Graded Player Props & TD Calls", csv: "/data/feed/nfl-props-graded.csv", json: "/data/feed/nfl-props-graded.json", rows: stats.nflPropsGraded.count },
    { id: "nba-injuries", category: "injuries", sport: "NBA", name: "Official NBA Injury Report & Trades", csv: "/data/feed/nba-injuries.csv", json: "/data/feed/nba-injuries.json", rows: stats.nbaInj.count, date: stats.nbaInj.date, report_et: stats.nbaInj.report_et },
    { id: "nfl-ratings", category: "ratings", sport: "NFL", name: "NFL Team Power Ratings (32 Teams)", csv: "/data/ratings/nfl.csv", json: "/data/ratings/nfl.json", rows: (nflRat.teams || []).length },
    { id: "nba-ratings", category: "ratings", sport: "NBA", name: "NBA Team Power Ratings (30 Teams)", csv: "/data/ratings/nba.csv", json: "/data/ratings/nba.json", rows: (nbaRat.teams || []).length },
    { id: "nfl-trends", category: "trends", sport: "NFL", name: "NFL 10-Season Historical Trends Library", csv: "/data/feed/nfl-trends.csv", json: "/data/feed/nfl-trends.json", rows: stats.trends.nfl.count },
    { id: "nba-trends", category: "trends", sport: "NBA", name: "NBA Historical Trends Library", csv: "/data/feed/nba-trends.csv", json: "/data/feed/nba-trends.json", rows: stats.trends.nba.count },
    { id: "trend-calls-ledger", category: "graded", sport: "ALL", name: "Official Trend Calls Separate Ledger", csv: "/data/trends/calls/bets.csv", json: "/data/trends/calls/record.json", rows: countCsvRows("data/trends/calls/bets.csv") },
    { id: "nfl-referees", category: "officiating", sport: "NFL", name: "NFL Head Referees Reference Dataset (2023-2026)", csv: "/data/officiating/nfl-referees.csv", json: "/data/officiating/nfl-referees.json", rows: (nflRef.officials || []).length },
    { id: "nba-referees", category: "officiating", sport: "NBA", name: "NBA Referees Whistle & Reference Dataset (2025-2027)", csv: "/data/officiating/nba-referees.csv", json: "/data/officiating/nba-referees.json", rows: (nbaRef.officials || []).length },
    { id: "mlb-umpires", category: "officiating", sport: "MLB", name: "MLB Home Plate Umpires Reference Dataset (2024-2026)", csv: "/data/officiating/mlb-umpires.csv", json: "/data/officiating/mlb-umpires.json", rows: (mlbUmp.officials || []).length },
    { id: "full-archive-nfl", category: "archives", sport: "NFL", name: "Full 2026 NFL Season Graded Predictions", csv: "/data/kaggle/leo-nfl-2026-27.csv", rows: countCsvRows("data/kaggle/leo-nfl-2026-27.csv") },
    { id: "full-archive-nba", category: "archives", sport: "NBA", name: "Full 2026-27 NBA Season Graded Predictions", csv: "/data/kaggle/leo-nba-2026-27.csv", rows: countCsvRows("data/kaggle/leo-nba-2026-27.csv") },
    { id: "full-archive-mlb", category: "archives", sport: "MLB", name: "Full 2026 MLB Season Graded Predictions", csv: "/data/kaggle/leo-mlb-2026.csv", rows: countCsvRows("data/kaggle/leo-mlb-2026.csv") },
    { id: "full-archive-mlb-k", category: "archives", sport: "MLB", name: "Full 2026 MLB Pitcher Strikeout Graded Calls", csv: "/data/kaggle/leo-mlb-2026-strikeouts.csv", rows: countCsvRows("data/kaggle/leo-mlb-2026-strikeouts.csv") },
  ];

  const catalog = {
    publisher: "New Dawn Horizon (ND Horizon)",
    portal: "https://ndhorizon.com/data-feed/",
    license: "CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)",
    updated_utc: NOW_ISO,
    dataset_count: datasets.length,
    total_archive_rows: datasets.filter(d => d.category === "archives").reduce((s, d) => s + (d.rows || 0), 0),
    datasets,
  };
  fs.writeFileSync(path.join(FEED_DIR, "catalog.json"), JSON.stringify(catalog, null, 2) + "\n");
  return catalog;
}

function main() {
  const nbaProj = buildNbaPlayerProjections();
  const nbaLeans = buildNbaLeans();
  const nflProj = buildNflPlayerProjections();
  const nflPropsGraded = buildNflPropsGraded();
  const nbaInj = buildNbaInjuries();
  const trends = buildTrendsFeeds();
  const catalog = buildCatalog({ nbaProj, nbaLeans, nflProj, nflPropsGraded, nbaInj, trends });
  console.log(
    `Open data feeds built (${catalog.dataset_count} datasets in catalog.json): ` +
    `nba-proj=${nbaProj.count}, nba-leans=${nbaLeans.count}, nfl-proj=${nflProj.count}, ` +
    `nfl-props-graded=${nflPropsGraded.count}, nba-inj=${nbaInj.count}, ` +
    `nfl-trends=${trends.nfl.count}, nba-trends=${trends.nba.count}, full-archives=${catalog.total_archive_rows} rows`
  );
}

main();
