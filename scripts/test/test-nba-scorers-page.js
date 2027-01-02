#!/usr/bin/env node
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const SC = require("../build-nba-scorers-page");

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

console.log("Running NBA 20+ point scorers page tests...");

test("probAtLeast and fairOdds produce calibrated probabilities and fair American odds", () => {
  const pHigh = SC.probAtLeast(30, 5.5, 20);
  const pMid = SC.probAtLeast(19.5, 5.5, 20);
  const pLow = SC.probAtLeast(10, 4.5, 20);
  assert.ok(pHigh > 0.90, `expected >0.90 for 30 proj, got ${pHigh}`);
  assert.ok(Math.abs(pMid - 0.5) < 0.01, `expected ~0.50 for 19.5 proj, got ${pMid}`);
  assert.ok(pLow < 0.03, `expected <0.03 for 10 proj, got ${pLow}`);
  assert.strictEqual(SC.fairOdds(0.5), "-100");
  assert.strictEqual(SC.fairOdds(0.6), "-150");
  assert.strictEqual(SC.fairOdds(0.25), "+300");
});

test("scorePlayer computes 20+/25+/30+ probabilities, log hit counts, health guard, and step-up flag", () => {
  const sample = {
    id: "101",
    player: "Test Scorer",
    team: "OKC",
    opp: "DEN",
    home: true,
    game_id: "g1",
    status: "",
    minutes: 35,
    team_absent_min: 48,
    out_scorer: true,
    log: [
      ["2026-12-26", "DAL", 36, 33, 5, 6], // 30+, 25+, 20+
      ["2026-12-28", "PHX", 34, 24, 4, 5], // 20+
      ["2026-12-30", "LAL", 31, 17, 6, 4]  // under 20
    ],
    markets: {
      pts: { proj: 26.5, sd: 6.2 },
      reb: { proj: 5.0, sd: 2.1 },
      ast: { proj: 5.5, sd: 2.2 }
    }
  };
  const scored = SC.scorePlayer(sample, new Map());
  assert.ok(scored.p20 > 0.80 && scored.p20 <= 0.98, `p20 out of range: ${scored.p20}`);
  assert.ok(scored.p25 > 0.55 && scored.p25 < scored.p20, `p25 out of range: ${scored.p25}`);
  assert.ok(scored.p30 > 0.25 && scored.p30 < scored.p25, `p30 out of range: ${scored.p30}`);
  assert.strictEqual(scored.games_logged, 3);
  assert.strictEqual(scored.hit20, 2);
  assert.strictEqual(scored.hit30, 1);
  assert.strictEqual(scored.is_healthy, true);
  assert.strictEqual(scored.step_up, true);

  const outPlayer = SC.scorePlayer({ ...sample, status: "Out" }, new Map());
  assert.strictEqual(outPlayer.is_healthy, false);
});

const html = fs.readFileSync(path.join(ROOT, "nba/20-point-scorers/index.html"), "utf8");

test("Generated /nba/20-point-scorers/ has above-the-fold direct answer, spotlight, 30+ watch, and sleepers", () => {
  assert.ok(html.includes('rel="canonical" href="https://ndhorizon.com/nba/20-point-scorers/"'), "missing self canonical");
  assert.ok(html.includes('id="direct-answer"'), "missing #direct-answer");
  assert.ok(html.includes("<h2>NBA 20+ Point Scorer Leaders ("), "missing 20+ Point Scorer Leaders H2");
  assert.ok(html.includes('id="leaders"'), "missing #leaders");
  assert.ok(html.includes('id="thirty-plus"'), "missing #thirty-plus");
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
  assert.strictEqual(faq.mainEntity[0].name, "Who is most likely to score 20+ points in the NBA tonight?");
});

test("Inline free-card CTA sits inside #top25 after row 5 with data-no-sort, data-slot, and trial link", () => {
  const top25 = html.match(/<section id="top25">([\s\S]*?)<\/section>/);
  assert.ok(top25, "missing #top25");
  const sec = top25[1];
  assert.ok(sec.includes('class="dd-inline-cta-row" data-no-sort="1"'), "missing pinned inline CTA row");
  assert.ok(sec.includes('data-slot="scorers-inline"'), "missing data-slot=scorers-inline");
  assert.ok(sec.includes('data-leo-trial-cta="nba_scorers_inline"'), "missing trial CTA hook");
  const tbody = sec.match(/<tbody>([\s\S]*?)<\/tbody>/);
  const trs = tbody[1].match(/<tr\b[^>]*>/g) || [];
  assert.ok(trs.length >= 7, "expected >=7 rows in #top25 tbody");
  assert.ok(trs[5].includes("dd-inline-cta-row"), "inline CTA row must be at index 5");
});

test("Generated page obeys public copy rules, has no NaN, and is listed in sitemap.xml", () => {
  const body = (html.match(/<main>([\s\S]*?)<\/main>/) || ["", ""])[1].replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ");
  assert.ok(!/[—–]/.test(body), "found em/en dash in visible text");
  assert.ok(!/!/.test(body), "found exclamation mark in visible text");
  assert.ok(!/\bNaN\b/.test(body), "found NaN in visible text");
  assert.ok(!/\b(DraftKings|FanDuel|BetMGM|Caesars|lock|locked|tail|ride|too easy)\b/i.test(body), "found banned word or sportsbook name");
  const sm = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
  assert.ok(sm.includes("https://ndhorizon.com/nba/20-point-scorers/"), "/nba/20-point-scorers/ missing from sitemap.xml");
});

console.log(`\ntest-nba-scorers-page: ${passed} tests passed.`);
