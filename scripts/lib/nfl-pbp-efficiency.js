/**
 * Leo NFL play by play efficiency, per team per game, from nflverse
 * play_by_play_{season}.csv.gz. Feeds the efficiency model (Secondary Model B,
 * scripts/lib/nfl-ensemble.js).
 *
 * One row per team per game: offensive plays (pass and run plays with an EPA
 * value, regular season and playoffs), their summed EPA and how many were a
 * success (nflverse `success`, EPA above 0), and the same for the plays the
 * team's defense faced.
 *
 * No sportsbook number is read. Only game_id, teams, week, play type, EPA and
 * success are kept from the 372 columns.
 */
"use strict";
const fs = require("fs");
const zlib = require("zlib");
const { execFileSync } = require("child_process");

const REL = "https://github.com/nflverse/nflverse-data/releases/download";
const KEEP = ["game_id", "season_type", "week", "posteam", "defteam", "play_type", "epa", "success", "game_date"];
const COLS = ["season", "week", "game_id", "game_date", "season_type", "team", "opp",
  "plays", "epa", "succ", "d_plays", "d_epa", "d_succ"];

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

/** text: the whole uncompressed CSV. Returns team game rows (COLS). */
function aggregate(text, season) {
  const lines = text.split("\n");
  const head = splitLine(lines[0]);
  const ix = Object.fromEntries(KEEP.map(k => [k, head.indexOf(k)]));
  const by = new Map();
  const slot = (gid, team, opp, wk, date, st) => {
    const k = gid + "|" + team;
    if (!by.has(k)) by.set(k, { season, week: wk, game_id: gid, game_date: date, season_type: st, team, opp,
      plays: 0, epa: 0, succ: 0, d_plays: 0, d_epa: 0, d_succ: 0 });
    return by.get(k);
  };
  for (let i = 1; i < lines.length; i++) {
    let line = lines[i];
    if (!line) continue;
    while (quotesOpen(line) && i + 1 < lines.length) line += "\n" + lines[++i];
    const c = splitLine(line);
    const pt = c[ix.play_type];
    if (pt !== "pass" && pt !== "run") continue;
    const st = c[ix.season_type];
    if (st !== "REG" && st !== "POST") continue;
    const epa = parseFloat(c[ix.epa]);
    if (!Number.isFinite(epa)) continue;
    const pos = c[ix.posteam], def = c[ix.defteam];
    if (!pos || !def) continue;
    const s = parseFloat(c[ix.success]) > 0 ? 1 : 0;
    const gid = c[ix.game_id], wk = +c[ix.week], date = c[ix.game_date];
    const o = slot(gid, pos, def, wk, date, st); o.plays++; o.epa += epa; o.succ += s;
    const d = slot(gid, def, pos, wk, date, st); d.d_plays++; d.d_epa += epa; d.d_succ += s;
  }
  return [...by.values()].sort((a, b) => a.game_date.localeCompare(b.game_date) || a.game_id.localeCompare(b.game_id) || a.team.localeCompare(b.team));
}

/** Download and aggregate one season (about 12 to 20 MB compressed). */
function fetchSeason(season) {
  const buf = execFileSync("curl", ["-sSL", "--fail", "--max-time", "300", `${REL}/pbp/play_by_play_${season}.csv.gz`],
    { maxBuffer: 1024 * 1024 * 256 });
  return aggregate(zlib.gunzipSync(buf).toString("utf8"), season);
}
function fromFile(file, season) {
  const buf = fs.readFileSync(file);
  return aggregate((file.endsWith(".gz") ? zlib.gunzipSync(buf) : buf).toString("utf8"), season);
}

const r4 = x => Math.round(x * 1e4) / 1e4;
function toCsv(rows) {
  return COLS.join(",") + "\n" + rows.map(r => COLS.map(k => typeof r[k] === "number" && !Number.isInteger(r[k]) ? r4(r[k]) : r[k]).join(",")).join("\n") + "\n";
}
function readCsv(file) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  const head = lines.shift().split(",");
  return lines.map(l => { const c = l.split(","); const r = {};
    head.forEach((h, i) => { r[h] = ["game_id", "game_date", "season_type", "team", "opp"].includes(h) ? c[i] : +c[i]; }); return r; });
}

module.exports = { COLS, aggregate, fetchSeason, fromFile, toCsv, readCsv };
