#!/usr/bin/env node
"use strict";

/**
 * CLI for updating pipeline health stamps and rebuilding data/status/health.json.
 *
 * Examples:
 *   node scripts/update-health-status.js --job nfl_publish --date 2026-12-13 --games 13 --workflow nfl-publish-picks.yml
 *   node scripts/update-health-status.js --job nba_publish --date 2026-12-14 --early true --workflow nba-publish.yml
 *   node scripts/update-health-status.js --rebuild
 */

const fs = require("fs");
const path = require("path");
const { recordJob, rebuildHealth, todayET } = require("./lib/health-status");

const ROOT = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith("--")) continue;
    const eq = tok.indexOf("=");
    if (eq !== -1) {
      out[tok.slice(2, eq)] = tok.slice(eq + 1);
    } else {
      const key = tok.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        out[key] = next;
        i++;
      } else {
        out[key] = true;
      }
    }
  }
  return out;
}

function toBool(v) {
  if (v === true || v === "true" || v === "1") return true;
  if (v === false || v === "false" || v === "0") return false;
  return undefined;
}

function toInt(v) {
  if (v === undefined || v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function readLatestDataTimestamp(relPaths) {
  let latestMs = 0;
  let latestDate = null;
  for (const rel of relPaths) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(full, "utf8"));
      const candidates = Array.isArray(raw) ? raw : [raw];
      for (const item of candidates) {
        if (!item || typeof item !== "object") continue;
        const ts = item.updated_at || item.generated_at || item.built_at || item.graded_at || item.as_of || item.published_at;
        if (ts && !Number.isNaN(Date.parse(ts))) {
          const ms = Date.parse(ts);
          if (ms > latestMs) {
            latestMs = ms;
            latestDate = item.date || item.slate_date || ts.slice(0, 10);
          }
        }
      }
    } catch (_) {}
  }
  if (!latestMs) {
    const { execFileSync } = require("child_process");
    for (const rel of relPaths) {
      if (!fs.existsSync(path.join(ROOT, rel))) continue;
      try {
        const ts = execFileSync("git", ["log", "-1", "--format=%cI", "--", rel], { cwd: ROOT, encoding: "utf8" }).trim();
        if (ts && !Number.isNaN(Date.parse(ts))) {
          const ms = Date.parse(ts);
          if (ms > latestMs) {
            latestMs = ms;
            latestDate = rel.match(/(\d{4}-\d{2}-\d{2})/)?.[1] || ts.slice(0, 10);
          }
        }
      } catch (_) {}
    }
  }
  if (!latestMs) return null;
  return { last_ok_utc: new Date(latestMs).toISOString(), slate_date: latestDate };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const now = new Date();

  if (args.job) {
    const info = {
      status: typeof args.status === "string" ? args.status : "ok",
      slate_date: typeof args.date === "string" && args.date ? args.date : todayET(now),
      workflow: typeof args.workflow === "string" ? args.workflow : process.env.GITHUB_WORKFLOW || undefined,
      run_id: typeof args.run_id === "string" ? args.run_id : process.env.GITHUB_RUN_ID || undefined,
      games: toInt(args.games),
      early: toBool(args.early),
      wave: toBool(args.wave),
      offseason: toBool(args.offseason),
      note: typeof args.note === "string" ? args.note : undefined,
      last_ok_utc: typeof args.timestamp === "string" ? args.timestamp : now.toISOString(),
    };
    const stamp = recordJob(String(args.job), info, ROOT, now);
    const health = rebuildHealth(ROOT, now);
    console.log(
      `Health stamped: ${stamp.job} (${stamp.status}) at ${stamp.last_ok_utc} -> data/status/health.json (${Object.keys(health.jobs).length} jobs)`
    );
    return;
  }

  if (args.bootstrap) {
    const today = todayET(now);
    const nflPickFiles = fs.existsSync(path.join(ROOT, "data", "nfl"))
      ? fs
          .readdirSync(path.join(ROOT, "data", "nfl"))
          .filter((f) => /^picks-\d{4}-\d{2}-\d{2}\.json$/.test(f))
          .sort()
          .slice(-3)
          .map((f) => `data/nfl/${f}`)
      : [];
    const nbaPickFiles = fs.existsSync(path.join(ROOT, "data", "nba"))
      ? fs
          .readdirSync(path.join(ROOT, "data", "nba"))
          .filter((f) => /^picks-\d{4}-\d{2}-\d{2}\.json$/.test(f))
          .sort()
          .slice(-3)
          .map((f) => `data/nba/${f}`)
      : [];

    const nflPub = readLatestDataTimestamp(nflPickFiles);
    if (nflPub) {
      recordJob("nfl_publish", { ...nflPub, workflow: "nfl-publish-picks.yml", note: "bootstrapped" }, ROOT, now);
    }
    const nbaPub = readLatestDataTimestamp(nbaPickFiles);
    if (nbaPub) {
      recordJob("nba_publish", { ...nbaPub, workflow: "nba-publish.yml", note: "bootstrapped" }, ROOT, now);
    }
    const nflGrade = readLatestDataTimestamp(["data/nfl/td-picks/record.json", "data/nfl/rec-picks/record.json"]);
    if (nflGrade) {
      recordJob("nfl_grade", { ...nflGrade, workflow: "nfl-grade-results.yml", note: "bootstrapped" }, ROOT, now);
    }
    const nbaGrade = readLatestDataTimestamp(["data/nba/prop-picks/record.json", "data/nba/results-days.json"]);
    if (nbaGrade) {
      recordJob("nba_grade", { ...nbaGrade, workflow: "nba-grade.yml", note: "bootstrapped" }, ROOT, now);
    }
    if (fs.existsSync(path.join(ROOT, "data", "mlb-offseason.json"))) {
      recordJob("mlb_publish", { status: "offseason", offseason: true, slate_date: today, workflow: "publish-picks.yml" }, ROOT, now);
      recordJob("mlb_grade", { status: "offseason", offseason: true, slate_date: today, workflow: "live-results-grading.yml" }, ROOT, now);
    }
  }

  const health = rebuildHealth(ROOT, now);
  console.log(`Health rebuilt: data/status/health.json (today_et=${health.today_et}, jobs=${Object.keys(health.jobs).length})`);
}

main();
