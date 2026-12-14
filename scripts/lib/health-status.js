#!/usr/bin/env node
"use strict";

/**
 * Pipeline health tracker for Leo Sports (flychico/lydiaslab / ndhorizon.com).
 *
 * Design:
 * - Each workflow writes its own atomic stamp file under data/status/jobs/<job>.json
 *   so concurrent NFL/NBA/MLB GitHub Actions pushes never clobber each other on rebase.
 * - rebuildHealth() merges every job stamp + latest data/email-log/*.json markers +
 *   today's ET game-day schedule into one public file: data/status/health.json.
 * - Zero external dependencies, zero PII (aggregate counts & timestamps only).
 */

const fs = require("fs");
const path = require("path");

const DEFAULT_ROOT = path.resolve(__dirname, "..", "..");
const ALERT_THRESHOLD_HOURS = 6;

const CANONICAL_JOBS = [
  "nfl_publish",
  "nba_publish",
  "mlb_publish",
  "nfl_email",
  "nba_email",
  "nfl_review_email",
  "nba_review_email",
  "mlb_email",
  "nfl_grade",
  "nba_grade",
  "mlb_grade",
  "growth_metrics",
];

function todayET(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (_) {
    return null;
  }
}

function writeJson(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 2) + "\n", "utf8");
}

function countGamesInSlate(slateObj) {
  if (!slateObj) return 0;
  if (Array.isArray(slateObj)) return slateObj.length;
  if (typeof slateObj !== "object") return 0;
  if (Array.isArray(slateObj.games)) return slateObj.games.length;
  if (Array.isArray(slateObj.matchups)) return slateObj.matchups.length;
  if (typeof slateObj.games === "number") return slateObj.games;
  return 0;
}

/**
 * Inspect today's ET schedule files in the repo so the watchdog knows whether
 * a sport actually has games today before alerting at > 6h late.
 */
function detectGameDay(rootDir = DEFAULT_ROOT, now = new Date()) {
  const dateStr = todayET(now);

  const nflSlate = readJsonSafe(path.join(rootDir, "data", "nfl", `picks-${dateStr}.json`));
  const nflGames = countGamesInSlate(nflSlate);

  const nbaSlate = readJsonSafe(path.join(rootDir, "data", "nba", `picks-${dateStr}.json`));
  const nbaGames = countGamesInSlate(nbaSlate);

  const mlbOffseasonPath = path.join(rootDir, "data", "mlb-offseason.json");
  const mlbOffseason = fs.existsSync(mlbOffseasonPath);
  const mlbSlate = mlbOffseason
    ? null
    : readJsonSafe(path.join(rootDir, "data", "published-picks", `${dateStr}.json`));
  const mlbGames = mlbOffseason ? 0 : countGamesInSlate(mlbSlate);

  return {
    today_et: dateStr,
    nfl: { has_games: nflGames > 0, games: nflGames, slate_date: dateStr },
    nba: { has_games: nbaGames > 0, games: nbaGames, slate_date: dateStr },
    mlb: {
      has_games: mlbGames > 0,
      games: mlbGames,
      offseason: mlbOffseason,
      slate_date: dateStr,
    },
  };
}

/**
 * Scan data/email-log/ for the newest delivery marker matching a filename regex.
 * Only reads aggregate fields (date, sent_at / sent_at_utc, games, sent, failed).
 */
function latestEmailLog(rootDir, regex) {
  const dir = path.join(rootDir, "data", "email-log");
  if (!fs.existsSync(dir)) return null;

  const files = fs
    .readdirSync(dir)
    .filter((f) => regex.test(f))
    .sort();
  if (!files.length) return null;

  for (let i = files.length - 1; i >= 0; i--) {
    const fname = files[i];
    const obj = readJsonSafe(path.join(dir, fname));
    if (!obj) continue;
    const ts = obj.sent_at || obj.sent_at_utc || obj.updated_at || null;
    if (!ts) continue;
    return {
      last_ok_utc: ts,
      slate_date: obj.date || fname.match(/(\d{4}-\d{2}-\d{2})/)?.[1] || null,
      games: typeof obj.games === "number" ? obj.games : undefined,
      sent: typeof obj.sent === "number" ? obj.sent : undefined,
      failed: typeof obj.failed === "number" ? obj.failed : undefined,
      source: `data/email-log/${fname}`,
    };
  }
  return null;
}

function newerTimestamp(a, b) {
  if (!a) return false;
  if (!b) return true;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta)) return false;
  if (Number.isNaN(tb)) return true;
  return ta > tb;
}

function cleanEntry(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/**
 * Write an individual job stamp file under data/status/jobs/<job>.json.
 * For nba_publish early runs (early=true), preserves last_full_ok_utc from prior stamp
 * while updating last_ok_utc and last_early_ok_utc.
 */
function recordJob(jobName, info = {}, rootDir = DEFAULT_ROOT, now = new Date()) {
  if (!jobName || !/^[a-z0-9_-]+$/i.test(jobName)) {
    throw new Error(`Invalid job name: ${jobName}`);
  }
  const jobFile = path.join(rootDir, "data", "status", "jobs", `${jobName}.json`);
  const prev = readJsonSafe(jobFile) || {};
  const ts = info.last_ok_utc || now.toISOString();

  const next = cleanEntry({
    ...prev,
    job: jobName,
    status: info.status || "ok",
    last_ok_utc: ts,
    slate_date: info.slate_date || prev.slate_date || todayET(now),
    workflow: info.workflow || prev.workflow,
    run_id: info.run_id || prev.run_id,
    games: typeof info.games === "number" ? info.games : prev.games,
    early: typeof info.early === "boolean" ? info.early : prev.early,
    wave: typeof info.wave === "boolean" ? info.wave : prev.wave,
    offseason: typeof info.offseason === "boolean" ? info.offseason : prev.offseason,
    note: info.note !== undefined ? info.note : prev.note,
  });

  if (jobName === "nba_publish") {
    if (info.early === true) {
      next.last_early_ok_utc = ts;
      if (prev.last_full_ok_utc) next.last_full_ok_utc = prev.last_full_ok_utc;
    } else {
      next.last_full_ok_utc = ts;
    }
  }

  writeJson(jobFile, next);
  return next;
}

/**
 * Merge all data/status/jobs/*.json stamps + email-log sync + today's game-day flags
 * into data/status/health.json.
 */
function rebuildHealth(rootDir = DEFAULT_ROOT, now = new Date()) {
  const jobsDir = path.join(rootDir, "data", "status", "jobs");
  const jobs = {};

  for (const name of CANONICAL_JOBS) {
    jobs[name] = { job: name, status: "unknown", last_ok_utc: null };
  }

  if (fs.existsSync(jobsDir)) {
    for (const fname of fs.readdirSync(jobsDir).sort()) {
      if (!fname.endsWith(".json")) continue;
      const stamp = readJsonSafe(path.join(jobsDir, fname));
      if (!stamp) continue;
      const name = stamp.job || fname.replace(/\.json$/, "");
      jobs[name] = cleanEntry({ job: name, ...stamp });
    }
  }

  // Auto-sync email delivery jobs from data/email-log/*.json whenever the log is newer
  const emailSources = [
    ["nfl_email", /^nfl-card-\d{4}-\d{2}-\d{2}\.json$/],
    ["nba_email", /^nba-card-\d{4}-\d{2}-\d{2}\.json$/],
    ["nfl_review_email", /^nfl-review-\d{4}-\d{2}-\d{2}\.json$/],
    ["nba_review_email", /^nba-review-\d{4}-\d{2}-\d{2}\.json$/],
    ["mlb_email", /^\d{4}-\d{2}-\d{2}\.json$/],
  ];

  for (const [jobName, regex] of emailSources) {
    const logInfo = latestEmailLog(rootDir, regex);
    if (!logInfo) continue;
    const cur = jobs[jobName] || { job: jobName };
    if (newerTimestamp(logInfo.last_ok_utc, cur.last_ok_utc)) {
      jobs[jobName] = cleanEntry({
        ...cur,
        job: jobName,
        status: logInfo.failed && logInfo.failed > 0 && !logInfo.sent ? "error" : "ok",
        ...logInfo,
      });
    }
  }

  const gameDay = detectGameDay(rootDir, now);
  if (gameDay.mlb.offseason) {
    for (const mlbJob of ["mlb_publish", "mlb_email", "mlb_grade"]) {
      if (jobs[mlbJob] && jobs[mlbJob].status === "unknown") {
        jobs[mlbJob].status = "offseason";
      }
      if (jobs[mlbJob]) {
        jobs[mlbJob].offseason = true;
      }
    }
  }

  const health = {
    schema_version: 1,
    updated_utc: now.toISOString(),
    alert_threshold_hours: ALERT_THRESHOLD_HOURS,
    today_et: gameDay.today_et,
    game_day: {
      nfl: gameDay.nfl,
      nba: gameDay.nba,
      mlb: gameDay.mlb,
    },
    jobs,
  };

  const outPath = path.join(rootDir, "data", "status", "health.json");
  writeJson(outPath, health);
  return health;
}

module.exports = {
  ALERT_THRESHOLD_HOURS,
  CANONICAL_JOBS,
  todayET,
  detectGameDay,
  latestEmailLog,
  recordJob,
  rebuildHealth,
};
