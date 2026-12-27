#!/usr/bin/env node
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const TD = require("../build-nfl-td-page");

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

console.log("Running NFL anytime touchdowns page tests...");

test("dateRangeLabel formats single and multi-day ranges without dashes", () => {
  assert.strictEqual(TD.dateRangeLabel({ dates: new Set(["2026-12-31", "2027-01-02", "2027-01-03"]) }), "Dec 31 to Jan 3");
  assert.strictEqual(TD.dateRangeLabel({ dates: new Set(["2026-12-27"]) }), "Dec 27");
});

const hubHtml = fs.readFileSync(path.join(ROOT, "nfl/anytime-touchdowns/index.html"), "utf8");
const w17Html = fs.readFileSync(path.join(ROOT, "nfl/anytime-touchdowns/2026-week-17/index.html"), "utf8");

test("Week 17 page has above-the-fold direct-answer block for AI citations", () => {
  assert.ok(w17Html.includes('id="direct-answer"'), "missing #direct-answer on Week 17 page");
  assert.ok(w17Html.includes("<h2>Who are the best anytime touchdown scorers in NFL Week 17?</h2>"), "missing exact Week 17 question H2");
  assert.ok(w17Html.includes("Dec 31 to Jan 3"), "missing Week 17 date range");
  assert.ok(w17Html.includes("zero sportsbook odds as model inputs"), "missing honest zero-odds note");
  const ansIdx = w17Html.indexOf('id="direct-answer"');
  const ldrIdx = w17Html.indexOf('id="leaders"');
  assert.ok(ansIdx > 0 && ldrIdx > ansIdx, "#direct-answer should appear above #leaders");
});

test("Hub page has direct-answer block and links forward to Week 17 when Week 16 is current", () => {
  assert.ok(hubHtml.includes('id="direct-answer"'), "missing #direct-answer on hub");
  assert.ok(hubHtml.includes('id="free-card" data-leo-top-signup="1"'), "missing data-leo-top-signup on #free-card");
  if (hubHtml.includes("NFL Week 16")) {
    assert.ok(hubHtml.includes('href="/nfl/anytime-touchdowns/2026-week-17/"'), "hub should link directly to Week 17 board");
    assert.ok(hubHtml.includes("Preview Week 17 Anytime TD Board"), "hub should show Week 17 preview link");
  }
});

test("FAQPage JSON-LD matches the exact AI citation question on Week 17", () => {
  const m = w17Html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(m, "missing JSON-LD script");
  const ld = JSON.parse(m[1]);
  const faq = (ld["@graph"] || []).find(n => n["@type"] === "FAQPage");
  assert.ok(faq && Array.isArray(faq.mainEntity) && faq.mainEntity.length >= 4, "missing FAQPage graph node");
  assert.strictEqual(faq.mainEntity[0].name, "Who are the best anytime touchdown scorers in NFL Week 17?");
  assert.ok(faq.mainEntity[0].acceptedAnswer.text.includes("Dec 31 to Jan 3"), "FAQ answer should include date range");
});

test("Inline free-card CTA sits inside #top20 after row 5 with data-no-sort and trial link", () => {
  for (const [label, html] of [["hub", hubHtml], ["week17", w17Html]]) {
    const top20Match = html.match(/<section id="top20">([\s\S]*?)<\/section>/);
    assert.ok(top20Match, `${label}: missing #top20 section`);
    const sec = top20Match[1];
    assert.ok(sec.includes('class="td-inline-cta-row" data-no-sort="1"'), `${label}: missing pinned inline CTA row`);
    assert.ok(sec.includes('data-slot="td-inline"'), `${label}: missing data-slot="td-inline"`);
    assert.ok(sec.includes('data-leo-trial-cta="td_table_inline"'), `${label}: missing trial CTA tracking hook`);
    const tbodyMatch = sec.match(/<tbody>([\s\S]*?)<\/tbody>/);
    assert.ok(tbodyMatch, `${label}: missing tbody`);
    const trMatches = tbodyMatch[1].match(/<tr\b[^>]*>/g) || [];
    assert.ok(trMatches.length >= 7, `${label}: expected at least 7 rows in #top20 tbody`);
    assert.ok(trMatches[5].includes('td-inline-cta-row'), `${label}: inline CTA row must be at index 5 (immediately after rank 5)`);
  }
});

test("New direct-answer and inline CTA sections obey public copy rules", () => {
  for (const [label, html] of [["hub", hubHtml], ["week17", w17Html]]) {
    const ans = (html.match(/<section class="td-answer"[\s\S]*?<\/section>/) || [""])[0];
    const cta = (html.match(/<tr class="td-inline-cta-row"[\s\S]*?<\/tr>/) || [""])[0];
    const text = (ans + "\n" + cta).replace(/<[^>]+>/g, " ");
    assert.ok(!/[—–]/.test(text), `${label}: found em/en dash in new sections`);
    assert.ok(!/!/.test(text), `${label}: found exclamation mark in new sections`);
    assert.ok(!/\b(DraftKings|FanDuel|BetMGM|Caesars|lock|tail|ride|too easy)\b/i.test(text), `${label}: found banned word or sportsbook name`);
  }
});

console.log(`\ntest-nfl-td-page: ${passed} tests passed.`);
