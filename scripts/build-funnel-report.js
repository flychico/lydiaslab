#!/usr/bin/env node
"use strict";

/*
 * Zero-PII funnel report builder.
 *
 * Reads anonymous event or aggregate counter JSON files (never flychico/leo-signups
 * or subscriber CSVs), validates zero-PII compliance, and outputs a 5-stage funnel
 * report broken down by source:
 *   visit -> free_signup -> trial_click -> trial_start -> paid
 *
 * Usage:
 *   node scripts/build-funnel-report.js --schema
 *   node scripts/build-funnel-report.js --input counters.json [--format json|md] [--out report.json]
 */

const fs = require("fs");
const path = require("path");
const {
  FUNNEL_SCHEMA,
  WORKER_WEBHOOK_CONTRACT,
  assertZeroPii,
  aggregateEvents,
  formatMarkdownReport
} = require("./lib/funnel-metrics");

const FORBIDDEN_PATH_RE = /(leo-signups|signups[/\\](free|member|members|unsubscribed)\.csv|\.csv$)/i;

function assertSafeInputPath(filePath) {
  const resolved = path.resolve(String(filePath || ""));
  if (FORBIDDEN_PATH_RE.test(resolved)) {
    throw new Error(`Refusing to read private or CSV path: ${filePath}. Funnel reports only accept anonymous JSON counters.`);
  }
  return resolved;
}

function loadSafeJsonRecords(filePath) {
  const resolved = assertSafeInputPath(filePath);
  const raw = fs.readFileSync(resolved, "utf8");
  const parsed = JSON.parse(raw);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.events)) return parsed.events;
  if (parsed && Array.isArray(parsed.rows)) return parsed.rows;
  if (parsed && Array.isArray(parsed.by_source)) return parsed.by_source;
  throw new Error(`Unsupported JSON shape in ${filePath}: expected an array or an object with events/rows/by_source.`);
}

function parseArgs(argv) {
  const args = { inputs: [], format: "md", out: "", schema: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--schema") args.schema = true;
    else if (a === "--help" || a === "-h") args.help = true;
    else if (a === "--input" && argv[i + 1]) args.inputs.push(argv[++i]);
    else if (a === "--format" && argv[i + 1]) args.format = String(argv[++i]).toLowerCase();
    else if (a === "--out" && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

function runCli(argv) {
  const args = parseArgs(argv || process.argv.slice(2));
  if (args.help) {
    return [
      "Usage:",
      "  node scripts/build-funnel-report.js --schema",
      "  node scripts/build-funnel-report.js --input counters.json [--format json|md] [--out report.json]",
      ""
    ].join("\n");
  }
  if (args.schema) {
    return JSON.stringify({
      schema: FUNNEL_SCHEMA,
      worker_webhook_contract: WORKER_WEBHOOK_CONTRACT
    }, null, 2) + "\n";
  }

  const allRecords = [];
  for (const inp of args.inputs) {
    allRecords.push(...loadSafeJsonRecords(inp));
  }

  const report = aggregateEvents(allRecords, { strict: true });
  assertZeroPii(report, "CLI funnel report");

  if (args.out) {
    const outPath = path.resolve(args.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  }

  if (args.format === "json") {
    return JSON.stringify(report, null, 2) + "\n";
  }
  return formatMarkdownReport(report);
}

if (require.main === module) {
  try {
    process.stdout.write(runCli(process.argv.slice(2)));
  } catch (err) {
    process.stderr.write(`build-funnel-report error: ${err.message}\n`);
    process.exit(1);
  }
}

module.exports = {
  assertSafeInputPath,
  loadSafeJsonRecords,
  parseArgs,
  runCli
};
