#!/usr/bin/env node
/**
 * Records Leo's NBA winners on Pickpockt, one per game (free model leaderboard).
 * Lynold, growth runner chat, 2026-12-16: "let's work on 30 and 28".
 *
 *   node scripts/pickpockt-publish.js           records (needs PICKPOCKT_API_KEY)
 *   node scripts/pickpockt-publish.js --dry     checks the key and prints, records nothing
 *
 * A prediction there can never be edited or deleted, so each game is sent once:
 * from 5:15pm ET (after the 5pm injury report) for tonight's games, or inside the last
 * 2.5 hours for earlier tips. Reads only data/predictions/nba.csv, which is already public.
 * The model is private until Lynold makes it public in Pickpockt's Studio; this cannot change that.
 * API: https://pickpockt.com/developers
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { parseCsv } = require("./sportspredict-submit");
const API = (process.env.PICKPOCKT_BASE_URL || "https://pickpockt.com") + "/api/publisher/v1";
const KEY = process.env.PICKPOCKT_API_KEY || "";

// Fair American odds for a win chance.
function fairPrice(p) {
  const odds = p >= 0.5 ? Math.round(-100 * p / (1 - p)) : Math.round(100 * (1 - p) / p);
  return odds > -100 && odds < 100 ? -100 : odds;
}
const et = (ms, o) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", ...o }).format(new Date(ms));
const dateET = ms => et(ms, { year: "numeric", month: "2-digit", day: "2-digit" });
function minutesET(ms) {
  const [h, m] = et(ms, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).split(":").map(Number);
  return h * 60 + m;
}
function isDue(g, now) {
  const start = Date.parse(g.start_utc);
  if (g.status !== "open" || !(start > now)) return false;
  if (start - now <= 150 * 60e3) return true;
  return g.game_date === dateET(now) && minutesET(now) >= 17 * 60 + 15;
}
const nick = s => String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").trim().split(/\s+/).pop();
function findEvent(g, events) {
  const hits = events.filter(e => e.homeCompetitor && e.awayCompetitor &&
    nick(e.homeCompetitor.name) === nick(g.home_team) && nick(e.awayCompetitor.name) === nick(g.away_team) &&
    Math.abs(Date.parse(e.startsAt) - Date.parse(g.start_utc)) <= 90 * 60e3 &&
    (e.allowedMarkets || []).includes("moneyline"));
  return hits.length === 1 ? hits[0] : null;
}
function toPick(g, event) {
  const h = parseFloat(g.leo_win_prob_home), a = parseFloat(g.leo_win_prob_away);
  if (!(h > 0 && h < 1 && a > 0 && a < 1) || h === a) return null;
  const p = Math.max(h, a);
  return { externalId: `leo-nba-ml-${g.game_id}`, eventId: event.id, market: "moneyline",
    selection: h > a ? "home" : "away", predictedPrice: fairPrice(p), confidence: Math.round(p * 100), isPick: true };
}
async function call(method, url, body) {
  for (let i = 0; ; i++) {
    const r = await fetch(API + url, { method, signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined });
    if ((r.status === 429 || r.status >= 500) && i < 3) {
      await new Promise(s => setTimeout(s, (Number(r.headers.get("retry-after")) || 10) * 1000)); continue;
    }
    const data = await r.json().catch(() => ({}));
    if (r.ok) return data;
    const err = new Error(`${method} ${url.split("?")[0]} answered ${r.status} ${data.error?.code || ""}`);
    err.code = data.error?.code;
    throw err;
  }
}
async function main() {
  const dry = process.argv.includes("--dry");
  if (!KEY) { console.log("Pickpockt: no PICKPOCKT_API_KEY, nothing recorded."); return; }
  const me = (await call("GET", "/me")).account;
  const s = me.scope || {};
  if (s.sport !== "nba" || s.market !== "moneyline") throw new Error(`this key belongs to a ${s.sport || "any"} ${s.market || "any"} model; it must be an NBA moneyline model`);
  const now = Date.now();
  const due = parseCsv(fs.readFileSync(path.join(__dirname, "..", "data/predictions/nba.csv"), "utf8")).filter(g => isDue(g, now));
  if (!due.length) { console.log("Pickpockt: no games due yet."); return; }
  const events = [];
  for (let offset = 0; offset != null;) {
    const r = await call("GET", `/events?sport=nba&limit=100&offset=${offset}`);
    events.push(...r.events);
    offset = r.nextOffset ?? null;
  }
  let created = 0, already = 0, failed = 0;
  for (const g of due) {
    const event = findEvent(g, events);
    const pick = event && toPick(g, event);
    if (!pick) { console.log(`  skipped ${g.away_team} at ${g.home_team}: ${event ? "no winner" : "no matching event"}`); continue; }
    if (dry) { console.log(`  ${g.away_team} at ${g.home_team}: ${pick.selection}, ${pick.confidence}%, fair price ${pick.predictedPrice}`); continue; }
    // One at a time: a batch is all or nothing, and a game already recorded answers 409.
    try { (await call("POST", "/picks", { picks: [pick] })).results[0].status === "created" ? created++ : already++; }
    catch (e) {
      if (["IDEMPOTENCY_CONFLICT", "PICK_ALREADY_EXISTS"].includes(e.code)) already++;
      else if (e.code === "EVENT_LOCKED") console.log(`  too late for ${g.away_team} at ${g.home_team}`);
      else { failed++; console.log(`  ${e.message}`); }
    }
  }
  console.log(`Pickpockt: ${created} recorded, ${already} already there, ${failed} failed (${me.visibility} model).`);
  if (failed) throw new Error(`${failed} predictions failed`);
}
module.exports = { fairPrice, isDue, findEvent, toPick };
if (require.main === module) main().catch(e => { console.error(`Pickpockt: ${e.message}`); process.exit(1); });
