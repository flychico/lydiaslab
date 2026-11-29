/**
 * Leo NFL play-by-play red-zone & goal-line usage per player per week, from
 * nflverse play_by_play_{season}.csv.gz. Feeds the Anytime-TD model
 * (scripts/lib/nfl-td-model.js) and the public touchdown research page
 * (/nfl/anytime-touchdowns/).
 *
 * One row per (season, week, player_id):
 *   rz_car   rushing attempts inside the opponent 20 (yardline_100 <= 20)
 *   rz_tgt   pass targets inside the opponent 20 (yardline_100 <= 20)
 *   i10_car  rushing attempts inside the opponent 10 (yardline_100 <= 10)
 *   i10_tgt  pass targets inside the opponent 10 (yardline_100 <= 10)
 *   i5_touch carries + targets inside the opponent 5 (yardline_100 <= 5)
 *
 * Strictly regular season (season_type === "REG"), pre-game safe when filtered
 * by week < slateWeek. No sportsbook numbers are read.
 */
"use strict";
const fs = require("fs");
const zlib = require("zlib");
const { execFileSync } = require("child_process");

const REL = "https://github.com/nflverse/nflverse-data/releases/download";
const KEEP = ["season_type", "week", "posteam", "yardline_100", "play_type", "rusher_player_id", "receiver_player_id"];
const COLS = ["season", "week", "team", "player_id", "rz_car", "rz_tgt", "i10_car", "i10_tgt", "i5_touch"];

function splitLine(line) {
  const out = []; let f = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { out.push(f); f = ""; }
    else if (c !== "\r") f += c;
  }
  out.push(f);
  return out;
}
const quotesOpen = s => { let q = false; for (let i = 0; i < s.length; i++) if (s[i] === '"') q = !q; return q; };

/** Aggregate uncompressed PBP CSV into per-player-week red-zone rows. */
function aggregate(text, season) {
  const lines = text.split("\n");
  const head = splitLine(lines[0]);
  const ix = Object.fromEntries(KEEP.map(k => [k, head.indexOf(k)]));
  const by = new Map();
  const slot = (wk, team, pid) => {
    const k = `${wk}|${pid}`;
    if (!by.has(k)) by.set(k, { season, week: wk, team, player_id: pid, rz_car: 0, rz_tgt: 0, i10_car: 0, i10_tgt: 0, i5_touch: 0 });
    return by.get(k);
  };
  for (let i = 1; i < lines.length; i++) {
    let line = lines[i];
    if (!line) continue;
    while (quotesOpen(line) && i + 1 < lines.length) line += "\n" + lines[++i];
    const c = splitLine(line);
    if (c[ix.season_type] !== "REG") continue;
    const yl = parseFloat(c[ix.yardline_100]);
    if (!Number.isFinite(yl) || yl > 20 || yl <= 0) continue;
    const pt = c[ix.play_type];
    const wk = +c[ix.week];
    const team = c[ix.posteam] || "";
    if (!wk || !team) continue;
    if (pt === "run") {
      const pid = c[ix.rusher_player_id];
      if (!pid || pid === "NA") continue;
      const r = slot(wk, team, pid);
      r.rz_car++;
      if (yl <= 10) r.i10_car++;
      if (yl <= 5) r.i5_touch++;
    } else if (pt === "pass") {
      const pid = c[ix.receiver_player_id];
      if (!pid || pid === "NA") continue;
      const r = slot(wk, team, pid);
      r.rz_tgt++;
      if (yl <= 10) r.i10_tgt++;
      if (yl <= 5) r.i5_touch++;
    }
  }
  return [...by.values()].sort((a, b) => a.week - b.week || a.player_id.localeCompare(b.player_id));
}

/** Download and aggregate one season of nflverse play-by-play. */
function fetchSeason(season) {
  const buf = execFileSync("curl", ["-sSL", "--fail", "--max-time", "300", `${REL}/pbp/play_by_play_${season}.csv.gz`],
    { maxBuffer: 1024 * 1024 * 256 });
  return aggregate(zlib.gunzipSync(buf).toString("utf8"), season);
}

function toCsv(rows) {
  return COLS.join(",") + "\n" + rows.map(r => COLS.map(k => r[k]).join(",")).join("\n") + "\n";
}

function readCsv(file) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  const head = lines.shift().split(",");
  return lines.map(l => {
    const c = l.split(","), r = {};
    head.forEach((h, i) => { r[h] = (h === "team" || h === "player_id") ? c[i] : +c[i]; });
    return r;
  });
}

/** Index rows by "<season>|<week>|<player_id>" for O(1) lookup. */
function indexByKey(rows) {
  const m = new Map();
  for (const r of rows) m.set(`${r.season}|${r.week}|${r.player_id}`, r);
  return m;
}

module.exports = { COLS, aggregate, fetchSeason, toCsv, readCsv, indexByKey };
