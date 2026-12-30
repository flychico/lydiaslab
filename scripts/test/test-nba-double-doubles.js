#!/usr/bin/env node
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const DD = require("../build-nba-double-doubles");

let passed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    throw err;
  }
}

console.log("Running NBA double-doubles page tests...");

test("probAtLeast10 and fairOdds produce calibrated probabilities and fair American odds", () => {
  const pHigh = DD.probAtLeast10(25, 6, () => 6);
  const pMid = DD.probAtLeast10(9.5, 3, () => 3);
  const pLow = DD.probAtLeast10(3, 2, () => 2);
  assert.ok(pHigh > 0.95, `expected >0.95 for 25 proj, got ${pHigh}`);
  assert.ok(Math.abs(pMid - 0.5) < 0.01, `expected ~0.50 for 9.5 proj, got ${pMid}`);
  assert.ok(pLow < 0.01, `expected <0.01 for 3 proj, got ${pLow}`);
  assert.strictEqual(DD.fairOdds(0.5), "-100");
  assert.strictEqual(DD.fairOdds(0.6), "-150");
  assert.strictEqual(DD.fairOdds(0.25), "+300");
});

test("scorePlayer computes DD/TD probabilities, log counts, health guard, and step-up flag", () => {
  const sample = {
    id: "1",
    player: "Test Center",
    team: "DEN",
    opp: "LAL",
    home: true,
    game_id: "g1",
    status: "",
    minutes: 34,
    team_absent_min: 50,
    out_rebounder: true,
    log: [
      ["2026-12-20", "PHX", 35, 22, 12, 10], // TD
      ["2026-12-22", "DAL", 33, 18, 11, 5],  // DD
      ["2026-12-24", "LAC", 30, 14, 8, 4]    // neither
    ],
    markets: {
      pts: { proj: 22, sd: 5 },
      reb: { proj: 11.5, sd: 3 },
      ast: { proj: 8.5, sd: 2.5 }
    }
  };
  const scored = DD.scorePlayer(sample, new Map());
  assert.ok(scored.dd_prob > 0.7 && scored.dd_prob <= 0.98);
  assert.ok(scored.td_prob > 0.2 && scored.td_prob <= scored.dd_prob);
  assert.strictEqual(scored.games_logged, 3);
  assert.strictEqual(scored.dd_count, 2);
  assert.strictEqual(scored.td_count, 1);
  assert.strictEqual(scored.is_healthy, true);
  assert.strictEqual(scored.step_up, true);

  const outPlayer = DD.scorePlayer({ ...sample, status: "Out" }, new Map());
  assert.strictEqual(outPlayer.is_healthy, false);
});

const html = fs.readFileSync(path.join(ROOT, "nba/double-doubles/index.html"), "utf8");

test("Generated /nba/double-doubles/ has above-the-fold direct answer, leaderboard, TD watch, and sleepers", () => {
  assert.ok(html.includes('rel="canonical" href="https://ndhorizon.com/nba/double-doubles/"'), "missing self canonical");
  assert.ok(html.includes('id="direct-answer"'), "missing #direct-answer");
  assert.ok(html.includes("<h2>NBA Double-Double Leaders ("), "missing Double-Double Leaders H2");
  assert.ok(!html.includes("These are projections, not graded calls."), "removed boilerplate should not appear");
  assert.ok(html.includes('id="leaders"'), "missing #leaders");
  assert.ok(html.includes('id="triple-doubles"'), "missing #triple-doubles");
  assert.ok(html.includes('id="sleepers"'), "missing #sleepers");
  assert.ok(html.includes('id="free-card" data-leo-top-signup="1"'), "missing top signup box");
  assert.ok(html.indexOf('id="direct-answer"') < html.indexOf('id="leaders"'), "#direct-answer must sit above #leaders");
});

test("FAQPage JSON-LD matches AI direct-answer questions", () => {
  const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(m, "missing JSON-LD");
  const ld = JSON.parse(m[1]);
  const faq = (ld["@graph"] || []).find(n => n["@type"] === "FAQPage");
  assert.ok(faq && faq.mainEntity.length >= 4, "missing FAQPage");
  assert.strictEqual(faq.mainEntity[0].name, "Who is most likely to get a double-double in the NBA tonight?");
});

test("Inline free-card CTA sits inside #top20 after row 5 with data-no-sort, data-slot, and trial link", () => {
  const top20 = html.match(/<section id="top20">([\s\S]*?)<\/section>/);
  assert.ok(top20, "missing #top20");
  const sec = top20[1];
  assert.ok(sec.includes('class="dd-inline-cta-row" data-no-sort="1"'), "missing pinned inline CTA row");
  assert.ok(sec.includes('data-slot="dd-inline"'), "missing data-slot=dd-inline");
  assert.ok(sec.includes('data-leo-trial-cta="nba_dd_inline"'), "missing trial CTA hook");
  const tbody = sec.match(/<tbody>([\s\S]*?)<\/tbody>/);
  const trs = tbody[1].match(/<tr\b[^>]*>/g) || [];
  assert.ok(trs.length >= 7, "expected >=7 rows in #top20 tbody");
  assert.ok(trs[5].includes("dd-inline-cta-row"), "inline CTA row must be at index 5");
});

test("Generated page obeys public copy rules and is listed in sitemap.xml", () => {
  const body = (html.match(/<main>([\s\S]*?)<\/main>/) || ["", ""])[1].replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ");
  assert.ok(!/[—–]/.test(body), "found em/en dash in visible text");
  assert.ok(!/!/.test(body), "found exclamation mark in visible text");
  assert.ok(!/\b(DraftKings|FanDuel|BetMGM|Caesars|lock|tail|ride|too easy)\b/i.test(body), "found banned word or sportsbook name");
  const sm = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
  assert.ok(sm.includes("https://ndhorizon.com/nba/double-doubles/"), "/nba/double-doubles/ missing from sitemap.xml");
});

console.log(`\ntest-nba-double-doubles: ${passed} tests passed.`);
