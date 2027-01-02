"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const M = require("../lib/nba-member-email");

// 1. Wave bucketing in Eastern Time
assert.strictEqual(M.waveOfTip("2027-01-01T22:00:00Z"), "early", "5:00 PM ET should be early wave");
assert.strictEqual(M.waveOfTip("2027-01-02T00:30:00Z"), "main", "7:30 PM ET should be main wave");
assert.strictEqual(M.waveOfTip("2027-01-02T01:00:00Z"), "main", "8:00 PM ET should be main wave");
assert.strictEqual(M.waveOfTip("2027-01-02T02:30:00Z"), "late", "9:30 PM ET should be late wave");

// 2. Finalization window (inside 105m before tip, never after tip)
const tip5pm = Date.parse("2027-01-01T22:00:00Z");
assert.strictEqual(M.isFinalizedTip("2027-01-01T22:00:00Z", tip5pm - 180 * 60e3), false, "3h out is NOT finalized");
assert.strictEqual(M.isFinalizedTip("2027-01-01T22:00:00Z", tip5pm - 90 * 60e3), true, "90m out IS finalized");
assert.strictEqual(M.isFinalizedTip("2027-01-01T22:00:00Z", tip5pm + 5 * 60e3), false, "after tip is NOT finalized");

// 3. Real Jan 1 split-slate verification (5:00 PM, 7:30 PM, 8:00 PM, 9:30 PM ET)
const doc = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "data", "nba", "picks-2027-01-01.json"), "utf8"));
// Force games to pre-game state for deterministic test replay
const replayDoc = { ...doc, games: (doc.games || []).map(g => ({ ...g, state: "pre" })) };

// At 3:40 PM ET (80m before 5:00 PM tip): Early wave is due, Main & Late waves are NOT included
const t340pm = Date.parse("2027-01-01T20:40:00Z");
const p1 = M.planMemberWaves(replayDoc, { wavesSent: [], nowMs: t340pm });
assert.strictEqual(p1.dueWave, "early", "early wave should be due at 3:40 PM ET");
assert.strictEqual(p1.isFirstWave, true);
assert(p1.totalCalls > 0, "early wave should have finalized calls");

const earlyBrief = M.brief(replayDoc, { wave: "early", onlyFinal: true, nowMs: t340pm });
assert(!/preliminary/i.test(earlyBrief.html + earlyBrief.text), "Member Brief must NEVER contain Preliminary tag");
assert(/settle 90 minutes before tip/i.test(earlyBrief.html), "Early wave should note later games settle 90m before tip");

// At 6:15 PM ET (after early sent, 75m before 7:30 PM main wave): Main wave is due as compact lateWaveBrief
const t615pm = Date.parse("2027-01-01T23:15:00Z");
const p2 = M.planMemberWaves(replayDoc, { wavesSent: ["early"], nowMs: t615pm });
assert.strictEqual(p2.dueWave, "main", "main wave should be due at 6:15 PM ET");
assert.strictEqual(p2.isFirstWave, false);

const mainWave = M.lateWaveBrief(replayDoc, { wave: "main", nowMs: t615pm });
assert(!/preliminary/i.test(mainWave.html + mainWave.text), "Late-wave card must NEVER contain Preliminary tag");
assert(!/Yesterday/i.test(mainWave.html), "Late-wave card should drop yesterday recap for 15-second scan");
assert(Buffer.byteLength(mainWave.html) < 25000, "Late-wave card HTML should stay compact (<25 KB)");

// Dedup: once early+main+late are all sent, nothing else is due
const pDone = M.planMemberWaves(replayDoc, { wavesSent: ["early", "main", "late"], nowMs: Date.parse("2027-01-02T01:00:00Z") });
assert.strictEqual(pDone.dueWave, null, "no wave should be due after all waves sent");

console.log("nba wave emails: ok (bucketing, final-only filter, zero Preliminary, late-wave card, dedup verified)");
