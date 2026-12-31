"use strict";
const assert = require("assert");
const { earlyReads } = require("../lib/nfl-early-read.js");
const picks = [{ game_id: "A", pick: "CIN", model_prob: 0.691 }], games = [{ game_id: "A", gametime: "20:15" }], target = "2026-12-31";
const prev = [{ game_id: "A", leo: { early: true, captured_at: "2026-12-30T19:56:59.278Z" } }];
const run = (now, o = {}) => earlyReads({ picks, games, prev, target, early: false, now: new Date(now), ...o });
// overnight grading on game day keeps the read, marked early, with its own time
let r = run("2026-12-31T10:53:00Z"); assert.equal(r.length, 1); assert.equal(r[0].early, true); assert.equal(r[0].model_prob, 0.691);
assert.equal(r[0].captured_at, "2026-12-30T19:56:59.278Z");
assert.equal(run("2026-12-31T10:53:00Z", { prev: [] })[0].captured_at, null);            // never an invented time
assert.equal(run("2027-01-01T01:14:00Z").length, 1);                                      // 8:14pm ET
assert.equal(run("2027-01-01T01:15:00Z").length, 0);                                      // kickoff
assert.equal(run("2027-01-01T10:00:00Z").length, 0);                                      // next morning
assert.equal(run("2026-12-31T10:53:00Z", { games: [{ game_id: "A", gametime: "" }] }).length, 0);  // no kickoff time, no guess
assert.equal(run("2026-12-29T18:00:00Z", { early: true })[0].captured_at, "2026-12-29T18:00:00.000Z");
assert.equal(run("2026-12-31T10:53:00Z", { picks: null }).length, 0);
console.log("test-nfl-early-read: ok");
