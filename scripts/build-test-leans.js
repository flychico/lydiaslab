#!/usr/bin/env node
/**
 * Test leans: nightly NBA and NFL leans, saved before each game and graded after it, NOT official calls
 * (Lynold, 2026-12-26: "i still need us to be tracking them and posting them on the scoreboard and leans tonight page").
 *
 *   node scripts/build-test-leans.js nba|nfl [YYYY-MM-DD ...] [--grade-only]   (default: yesterday and today, Eastern)
 *
 * Writes only data/<sport>/test-leans/<date>.json. Official call files, records, posts and emails never read it
 * (scripts/test/test-test-leans.js enforces that). The running record lives in the members' Lab (build-member-lab.js).
 * Same picking rules as the official leans had: NBA final 90 minutes before tip, NFL receiving yards final at first kickoff.
 * MLB joins when its season starts.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const FROM = { nba: "2026-12-26", nfl: "2026-12-27" };
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return null; } };
const etDate = ms => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const fileFor = (sport, date) => path.join(ROOT, "data", sport, "test-leans", `${date}.json`);
const r1 = x => Math.round(x * 10) / 10;

/** Points the line moved toward the lean by the start (negative: away). Null when no closing line was seen. */
function clvOf(c, close) {
  if (close == null || c.line == null) return null;
  return r1(c.side === "over" ? close - c.line : c.line - close);
}

function buildNba(date, old, gradeOnly) {
  const PICKS = require("./build-nba-prop-picks");
  const doc = PICKS.build(date, { test: { date, calls: old.calls || [] }, gradeOnly: gradeOnly || !!old.frozen_list });
  if (!doc) return old.calls ? old.calls : null;
  const now = Number(process.env.NBA_PROP_NOW_MS) || Date.now();
  const byId = new Map(PICKS.loadCandidates(date).map(p => [String(p.id), p]));
  const slate = readJson(path.join(ROOT, `data/nba/picks-${date}.json`)) || {};
  const names = {};
  for (const g of slate.games || []) { names[g.home] = g.home_name; names[g.away] = g.away_name; }
  return doc.calls.map(c => {
    const p = byId.get(String(c.player_id)), mk = p && p.markets[c.market];
    const started = now >= Date.parse(c.tip_utc);
    const close = started ? (mk && mk.line != null ? mk.line : null) : (c.close_line ?? null);
    return { ...c, rule: "nba-nightly", close_line: close, clv: started ? clvOf(c, close) : null,
      team_name: names[c.team] || c.team_name || c.team, opp_name: names[c.opp] || c.opp_name || c.opp };
  });
}

async function buildNfl(date, old) {
  const REC = require("./build-nfl-rec-picks"), LEAN = require("./build-nfl-lean-picks"), TEAMS = require("./lib/nfl-teams");
  const prev = rule => ({ date, calls: (old.calls || []).filter(c => c.rule === rule) });
  const rec = await REC.build(date, { test: prev("nfl-rec") });
  const focus = await LEAN.build(date, { test: prev("nfl-focus") });
  const out = [], seen = new Set();
  const add = (rule, calls) => { for (const c of calls || []) {
    const market = c.market || "WR_REC_YARDS", key = `${c.game_id}|${market}|${c.player}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const kick = Date.parse(c.kickoff_utc), started = Date.now() >= kick;
    const close = started && market === "WR_REC_YARDS" ? REC.closeLine(date, c.player, kick) : null;
    const [away, home] = String(c.matchup || "").split(/\s*@\s*/);
    out.push({ ...c, date, rule, market, home: c.team === home, proj: c.projection, tip_utc: c.kickoff_utc,
      close_line: close, clv: clvOf(c, close), team_name: TEAMS.full(c.team), opp_name: TEAMS.full(c.team === home ? away : home) });
  } };
  add("nfl-rec", rec && rec.calls);
  add("nfl-focus", focus && focus.calls);
  return rec || focus ? out : null;
}

async function run(sport, date, gradeOnly) {
  if (date < FROM[sport]) return null;   // no back filling
  const file = fileFor(sport, date);
  const old = readJson(file) || { date };
  const calls = sport === "nba" ? buildNba(date, old, gradeOnly) : await buildNfl(date, old);
  if (!calls) return null;
  const doc = { date, sport, kind: "test", label: "Test leans, not official calls", ...(old.frozen_list ? { frozen_list: old.frozen_list, saved_at: old.saved_at } : {}),
    updated_at: new Date().toISOString(), calls };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc, null, 1) + "\n");
  console.log(`${sport} test leans ${date}: ${calls.length} saved, ${calls.filter(c => c.result).length} graded`);
  return doc;
}

async function main() {
  const args = process.argv.slice(2), sport = args[0];
  if (!FROM[sport]) throw new Error("usage: build-test-leans.js nba|nfl [dates] [--grade-only]");
  let dates = args.filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a));
  if (!dates.length) dates = [etDate(Date.now() - 864e5), etDate(Date.now())];
  for (const d of [...new Set(dates)]) await run(sport, d, args.includes("--grade-only"));
}
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { run, clvOf, FROM };
