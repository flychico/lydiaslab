#!/usr/bin/env node
/**
 * Enters Leo's NFL numbers in the SportsPredict NFL Weekly Challenge (Brier scored, free).
 * Lynold, growth runner chat, 2026-12-16: "let's work on 30 and 28".
 *
 *   node scripts/sportspredict-submit.js            sends (needs SPORTSPREDICT_API_KEY)
 *   node scripts/sportspredict-submit.js --dry      reads and prints, sends nothing
 *
 * Reads only data/predictions/nfl.csv, so nothing goes out that is not already public.
 * Answers only the questions Leo has a number for:
 *   "Will <team> win the game?"                 Leo's win chance
 *   "Will <team> score at least <n>.5 points?"  from Leo's margin and total (see teamPointsChance)
 * Every other question (turnovers, punts, player yards) is left unanswered.
 * A forecast can be updated until kickoff; the last one before kickoff is the one scored.
 * API: https://sportspredict.com/probability/api
 */
"use strict";
const fs = require("fs");
const path = require("path");
const API = process.env.SPORTSPREDICT_BASE_URL || "https://api.sportspredict.com/api/v1";
const KEY = process.env.SPORTSPREDICT_API_KEY || "";
const EVENT = /NFL Weekly Challenge/i;
// Typical miss on one team's points: 378 team scores, weeks 2 to 14 of 2026 (data/kaggle/leo-nfl-2026-27.csv).
const TEAM_POINTS_SD = 9.5;

function parseCsv(text) {
  const [head, ...rows] = text.trim().split(/\r?\n/).map(l => l.split(","));
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
// Normal distribution function (Abramowitz and Stegun 26.2.17, error under 1e-7).
function cdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}
const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
const filled = v => v !== "" && v != null && Number.isFinite(+v);
const toInt = p => Math.min(99, Math.max(1, Math.round(p * 100)));

function teamPointsChance(g, side, line) {
  if (!filled(g.leo_margin_home) || !filled(g.leo_total)) return null;
  const m = +g.leo_margin_home, t = +g.leo_total;
  return 1 - cdf((line - (side === "home" ? (t + m) / 2 : (t - m) / 2)) / TEAM_POINTS_SD);
}
// Probability (1 to 99) for one question, or null when Leo has no number for it.
function answer(question, g) {
  const q = String(question || "").trim();
  const sideOf = name => norm(name) === norm(g.home_team) ? "home" : norm(name) === norm(g.away_team) ? "away" : null;
  let m = q.match(/^Will (?:the )?(.+?) win the game\?$/i);
  if (m) {
    const s = sideOf(m[1]);
    const p = s && g[`leo_win_prob_${s}`];
    return s && filled(p) ? toInt(+p) : null;
  }
  m = q.match(/^Will (?:the )?(.+?) score at least (\d+\.5) points\?$/i);
  if (m) {
    const s = sideOf(m[1]);
    const p = s ? teamPointsChance(g, s, +m[2]) : null;
    return p == null ? null : toInt(p);
  }
  return null;
}
// The Leo game for a SportsPredict match: both team names and a start within 3 hours.
function findGame(match, games) {
  const name = norm(match.name), start = Date.parse(match.closing_time || match.opening_time);
  const hits = games.filter(g => name.includes(norm(g.home_team)) && name.includes(norm(g.away_team)) &&
    Math.abs(Date.parse(g.start_utc) - start) <= 3 * 3600e3);
  return hits.length === 1 ? hits[0] : null;
}
async function call(method, url, body) {
  for (let i = 0; ; i++) {
    const r = await fetch(API + url, { method, signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined });
    if (r.status === 429 && i < 3) { await new Promise(s => setTimeout(s, 20000 * (i + 1))); continue; }
    const text = await r.text();
    if (!r.ok) throw new Error(`${method} ${url.split("?")[0]} answered ${r.status}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }
}
async function main() {
  const dry = process.argv.includes("--dry");
  if (!KEY) { console.log("SportsPredict: no SPORTSPREDICT_API_KEY, nothing sent."); return; }
  const now = Date.now();
  const games = parseCsv(fs.readFileSync(path.join(__dirname, "..", "data/predictions/nfl.csv"), "utf8"))
    .filter(g => g.status === "open" && Date.parse(g.start_utc) > now);
  if (!games.length) { console.log("SportsPredict: no open NFL games in the file."); return; }

  const event = (await call("GET", "/events?limit=100")).find(e => EVENT.test(e.title));
  if (!event) throw new Error("the NFL Weekly Challenge is not in the event list");
  const lobby = (await call("GET", `/lobbies?event_id=${event.id}`))[0];
  if (!lobby) throw new Error("no lobby for the NFL Weekly Challenge");
  if (!lobby.joined) throw new Error("this account has not joined the challenge; open it once while signed in");
  const mine = new Map((await call("GET", `/predictions?lobby_id=${lobby.id}`)).map(p => [p.market_id, p]));

  const fresh = [], changed = [];
  let same = 0, skipped = 0;
  for (const match of await call("GET", `/matches?event_id=${event.id}&lobby_id=${lobby.id}`)) {
    const g = findGame(match, games);
    if (!g) continue;
    for (const k of await call("GET", `/markets?lobby_id=${lobby.id}&match_id=${match.id}`)) {
      if (k.status !== "open") continue;
      const probability = answer(k.question, g);
      if (probability == null) { skipped++; continue; }
      const old = mine.get(k.id);
      if (!old) fresh.push({ market_id: k.id, lobby_id: lobby.id, probability });
      else if (old.probability !== probability) changed.push({ id: old.id, probability });
      else same++;
      if (dry) console.log(`${probability}%  ${k.question}`);
    }
  }
  console.log(`SportsPredict: ${fresh.length} new, ${changed.length} changed, ${same} unchanged, ${skipped} questions Leo has no number for.`);
  if (dry) return;
  let failed = 0;
  for (let i = 0; i < fresh.length; i += 50) {
    const r = await call("POST", "/predictions/batch", { predictions: fresh.slice(i, i + 50) });
    for (const x of r.results.filter(x => !x.success)) { failed++; console.log(`  refused: ${x.error}`); }
  }
  for (const c of changed) {
    try { await call("PATCH", `/predictions/${c.id}`, { probability: c.probability }); }
    catch (e) { failed++; console.log(`  ${e.message}`); }
  }
  if (failed) throw new Error(`${failed} forecasts were refused`);
}
module.exports = { answer, findGame, teamPointsChance, parseCsv };
if (require.main === module) main().catch(e => { console.error(`SportsPredict: ${e.message}`); process.exit(1); });
