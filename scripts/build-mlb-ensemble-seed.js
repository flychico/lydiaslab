#!/usr/bin/env node
/*
  Build last season's seed for the MLB secondary models (run once before
  Opening Day 2027; built 2026-11-28).

    node scripts/build-mlb-ensemble-seed.js --season 2026

  Writes data/ensemble/mlb-seed-<season>.json only. Reads MLB statsapi (free)
  and data/mlb-ensemble-params.json. Changes no page, record or results file.

  Contents:
    elo_end     team Elo at the end of <season>, by statsapi team id: the
                end-of-2025 ratings from the Retrosheet backtest, regressed one
                third, then every <season> regular-season final replayed in
                date order. Starter adjustment in the replay uses each
                starter's full-season <season> line (the only free per-game
                record from statsapi short of 2,400 box score calls); this only
                shapes the seed ratings, never a graded read.
    teams       <season> games, runs scored, runs allowed, wOBA-style rate
    league      <season> runs per game, wOBA-style rate, ERA, FIP constant
    pitchers    every pitcher's <season> line (outs, ER, SO, BB, HBP, HR),
                used as the half-weighted prior season in the starter rating
*/
"use strict";
const fs = require("fs");
const path = require("path");
const C = require("./lib/mlb-ensemble-core");
const Live = require("./lib/mlb-ensemble-live");

const ROOT = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const SEASON = Number(args.includes("--season") ? args[args.indexOf("--season") + 1] : "2026");

// Retrosheet franchise code -> statsapi team id.
const RETRO_TO_ID = {
  ANA: 108, ARI: 109, BAL: 110, BOS: 111, CHN: 112, CIN: 113, CLE: 114, COL: 115, DET: 116, HOU: 117,
  KCA: 118, LAN: 119, WAS: 120, NYN: 121, OAK: 133, PIT: 134, SDN: 135, SEA: 136, SFN: 137, SLN: 138,
  TBA: 139, TEX: 140, TOR: 141, MIN: 142, PHI: 143, ATL: 144, CHA: 145, MIA: 146, NYA: 147, MIL: 158
};

async function fetchJson(url) {
  const r = await fetch(url, { headers: { "user-agent": "Leo ensemble seed" } });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.json();
}
const splitsOf = d => (((d || {}).stats || [])[0] || {}).splits || [];

async function main() {
  const params = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "mlb-ensemble-params.json"), "utf8"));
  if (SEASON !== 2026) console.warn(`Note: Elo carry-in is from end of 2025; seeding ${SEASON} assumes the ${SEASON - 1} seed chain was replayed first.`);
  const start = {};
  for (const [code, r] of Object.entries(params.elo_end_2025_retrosheet_codes)) if (RETRO_TO_ID[code]) start[RETRO_TO_ID[code]] = r;

  const base = `https://statsapi.mlb.com/api/v1/teams/stats?sportId=1&stats=season&season=${SEASON}`;
  const [sched, hitData, pitData, standings, people] = await Promise.all([
    fetchJson(`https://statsapi.mlb.com/api/v1/schedule?sportId=1&gameType=R&season=${SEASON}&startDate=${SEASON}-03-01&endDate=${SEASON}-10-15&hydrate=probablePitcher`),
    fetchJson(base + "&group=hitting"),
    fetchJson(base + "&group=pitching"),
    fetchJson(`https://statsapi.mlb.com/api/v1/standings?leagueId=103,104&season=${SEASON}&standingsTypes=regularSeason`),
    fetchJson(`https://statsapi.mlb.com/api/v1/stats?stats=season&group=pitching&season=${SEASON}&sportId=1&playerPool=ALL&limit=3000`)
  ]);

  const hitting = {}, teamPitching = {}, teams = {}, stand = {};
  for (const s of splitsOf(hitData)) hitting[s.team.id] = Live.hittingLine(s.stat || {});
  for (const s of splitsOf(pitData)) teamPitching[s.team.id] = Live.pitchingLine(s.stat || {});
  for (const rec of standings.records || []) for (const t of rec.teamRecords || []) {
    stand[t.team.id] = { g: (t.wins || 0) + (t.losses || 0), rs: t.runsScored || 0, ra: t.runsAllowed || 0 };
    teams[t.team.id] = { name: t.team.name, ...stand[t.team.id], woba: hitting[t.team.id] ? +C.wobaFromLine(hitting[t.team.id]).toFixed(4) : null };
  }
  const league = Live.leagueToDate(hitting, teamPitching, stand, { rpg: 4.45, woba: 0.317, era: 4.16, fipConst: 3.14 });
  const pitchers = {};
  for (const s of splitsOf(people)) if (s.player && s.player.id) pitchers[s.player.id] = Live.pitchingLine(s.stat || {});

  const ratings = C.eloNewSeason(start);
  const days = (sched.dates || []).map(d => ({ date: d.date, games: (d.games || []).filter(g => (g.status || {}).abstractGameState === "Final" && Number.isFinite(g.teams.home.score) && g.teams.home.score !== g.teams.away.score) }));
  let n = 0;
  for (const day of days) {
    const reads = day.games.map(g => {
      const sp = side => C.starterRating(pitchers[(g.teams[side].probablePitcher || {}).id] || {}, null, league);
      return C.eloPregame(params.elo, ratings[g.teams.home.team.id] ?? C.ELO_MEAN, ratings[g.teams.away.team.id] ?? C.ELO_MEAN, sp("home"), sp("away"), league);
    });
    day.games.forEach((g, i) => { C.eloUpdate(params.elo, ratings, g.teams.home.team.id, g.teams.away.team.id, reads[i].p, g.teams.home.score, g.teams.away.score); n++; });
  }

  const out = {
    season: SEASON, built: new Date().toISOString().slice(0, 10), games_replayed: n,
    elo_end: Object.fromEntries(Object.entries(ratings).map(([k, v]) => [k, +v.toFixed(1)])),
    teams, league: Object.fromEntries(Object.entries(league).map(([k, v]) => [k, +v.toFixed(4)])), pitchers
  };
  const file = path.join(ROOT, "data", "ensemble", `mlb-seed-${SEASON}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out) + "\n", "utf8");
  console.log(`Seed written: ${path.relative(ROOT, file)} (${n} finals replayed, ${Object.keys(pitchers).length} pitchers).`);
}

main().catch(e => { console.error(e); process.exit(1); });
