#!/usr/bin/env node
/*
  Put the MLB ensemble tile on /results/ (2027 onward; built 2026-11-28).
  OFF-SEASON GUARD: exits without touching results/index.html while
  data/mlb-offseason.json exists or for any season before 2027, so the 2026
  season review page is never changed by this script.
  Reads data/ensemble/mlb-<season>-graded.json (scripts/grade-mlb-ensemble.js).
  Display only: changes no number, pick or grade.
*/
"use strict";
const fs = require("fs");
const path = require("path");
const Live = require("./lib/mlb-ensemble-live");
const { renderEnsembleTile } = require("./lib/mlb-ensemble-render");

const ROOT = path.resolve(__dirname, "..");
const argv = process.argv.slice(2);
const today = argv.includes("--today") ? argv[argv.indexOf("--today") + 1] : new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const why = Live.guard(ROOT, today);
if (why) { console.log(`MLB ensemble tile skipped: ${why}.`); process.exit(0); }

const file = path.join(ROOT, "results", "index.html");
if (!fs.existsSync(file)) { console.log("MLB ensemble tile skipped: results/index.html missing."); process.exit(0); }
let graded = null;
try { graded = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "ensemble", `mlb-${today.slice(0, 4)}-graded.json`), "utf8")); } catch (_) {}
const tile = renderEnsembleTile(graded);
if (!tile) { console.log("MLB ensemble tile skipped: no graded ensemble reads yet."); process.exit(0); }

let html = fs.readFileSync(file, "utf8");
const existing = /<section id="mlb-ensemble-tile"[\s\S]*?<\/section>/;
if (existing.test(html)) html = html.replace(existing, tile);
else if (html.includes('<section id="live-pick-results"')) html = html.replace(/(<section id="live-pick-results"[\s\S]*?<\/section>)/, `$1\n${tile}`);
else html = html.replace(/(<p class="subtitle">[\s\S]*?<\/p>)/, `$1\n${tile}`);
fs.writeFileSync(file, html, "utf8");
console.log("results/index.html MLB ensemble tile updated");
