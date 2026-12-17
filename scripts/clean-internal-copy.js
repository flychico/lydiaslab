#!/usr/bin/env node
/**
 * Removes internal model wording from built pages (Lynold, 2026-12-17: "the reader does not need to know what model
 * version we are on nor the filters we are using"). Rewrites visible text and the page data that cards render from:
 * pick rule reasons, price limits, guard names, model version codes and the paused Heavy-Juice Fade chips.
 * Usage: node scripts/clean-internal-copy.js [files...]   (no args: every .html under the site, research/ excluded)
 */
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const NAMES = { nflml: "NFL win model", nflmargin: "NFL margin model", nfltd: "NFL touchdown model", nflprop: "NFL player props model",
  nbaprop: "NBA player props model", nba: "NBA model", nfl: "NFL model", nbaens: "NBA ensemble" };
const NOPICK = "No pick on this game";
const rules = [
  // pick lines
  [/No pick: Leo has ([^<",.]+?) (\d+(?:\.\d+)?%), but [^<"]*?\./g, (m, t, p) => `${NOPICK}. Leo has ${t} at ${p}.`],
  [/No pick: Leo has ([^<",.]+?) (\d+(?:\.\d+)?%), just under the \d+% bar\./g, (m, t, p) => `${NOPICK}. Leo has ${t} at ${p}.`],
  [/No pick: ([A-Z][^<"(]*?) [+-]\d+ \(Leo (\d+(?:\.\d+)?%)\): [^<"]*?\./g, (m, t, p) => `${NOPICK}. Leo has ${t} at ${p}.`],
  [/Skipped by [A-Za-z ]+?: Leo has ([^<",.]+?) (\d+(?:\.\d+)?%)[^<"]*?\./g, (m, t, p) => `${NOPICK}. Leo has ${t} at ${p}.`],
  [/Value Dog \/ Lotto \(not a Leo Pick\): ([^<"(]+?) \(Leo (\d+(?:\.\d+)?%)[^)]*\)\. Tracked separately like parlays\./g, (m, t, p) => `Upset watch: ${t} (Leo ${p}). Not a Leo Pick.`],
  [/ Tracked in units, not a bet\./g, ""],
  // call box subs
  [/priced [+-]?\d+, steeper than [+-]?\d+/g, NOPICK],
  [/price steeper than Leo \([^)]*\)/g, NOPICK],
  [/priced [+-]?\d+, [+-]?\d+ or dearer/g, NOPICK],
  [/Needs \d+%\+ fav \([+-]?\d+ to [+-]?\d+\)/g, NOPICK],
  [/Skipped: (Steam Guard|DTD Star Guard|Ensemble split|\+7% Trap Cap|key player out|too close to call)/g, NOPICK],
  [/No \+3% edge[^<"]*/g, NOPICK],
  [/[+-]\d+ is past [+-]?\d+/g, NOPICK],
  [/No Leo Picks on Mondays/g, NOPICK],
  // NFL moneyline sentences
  [/That is above 60% at a price better than -230, so the moneyline is a call\./g, "Leo calls the moneyline."],
  [/That is above 60%, but the price is past the -230 limit, so the moneyline is a PASS\./g, "Leo has no moneyline call on this game."],
  [/Neither team is above 60%, so the moneyline is a PASS\./g, "Leo has no moneyline call on this game."],
  [/ and -[\d]+ is well past the -230 limit, so the moneyline is a pass/g, ", so Leo has no moneyline call"],
  // rule strips and edge text
  [/\bHow Leo Picks work \(v\d\):/g, "How the record works:"],
  [/Leo \d+%\+ fav, -?\d+ to -?\d+, edge cap \+\d+% \+ steam\/DTD\/ensemble guards \(upsets show Spread \+ ML options\)/g, "Leo's moneyline picks"],
  [/No pick: Leo has (the [^<"]+? at \d+(?:\.\d+)?%)/g, (m, x) => `${NOPICK}. Leo has ${x}`],
  [/ because (?:its|the|the [A-Z][a-z]+) price is past Leo(?:'|&#39;)s -230 limit/g, ""],
  [/, and the price on the [A-Z][a-z]+ moneyline is past Leo(?:'|&#39;)s -230 limit, so there is no moneyline call/g, ", and there is no moneyline call"],
  [/ plus Heavy-Juice Fades sent free/g, " sent free"],
  [/Official Prop Calls, Heavy-Juice Fades, and referee/g, "Official Prop Calls and referee"],
  [/, with Official Calls and Heavy-Juice Fade tracking\./g, ", with Official Calls."],
  // version codes
  [/\bleo-([a-z]+)-v\d+(?:\.\d+)*\b/g, (m, k) => NAMES[k] || "Leo's model"],
  [/ \(v\d\)/g, ""]
];
const VERSION_RULES = 2; // the last two rules rename version codes; never inside page code
function cleanText(t, inScript) { const rs = inScript ? rules.slice(0, -VERSION_RULES) : rules; for (const [re, rep] of rs) t = t.replace(re, rep); return t; }
function cleanHtml(html) {
  // remove the paused Heavy-Juice Fade chips
  html = html.replace(/<div class="lx-chip fade">(?:(?!<div class="lx-chip)[\s\S])*?<div class="lx-live-slot"[^>]*><\/div><\/div>/g, "");
  // visible text and inline JSON both get the same rewrites; skip code inside <script> except JSON data blocks
  return html.replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)|([^<]+)/g, (m, o, body, c, text) => {
    if (o) return o + cleanText(body, true) + c;
    return cleanText(text, false);
  });
}
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "research" || e.name === "data") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith(".html")) out.push(p);
  }
  return out;
}
if (require.main === module) {
  const files = process.argv.length > 2 ? process.argv.slice(2) : walk(ROOT, []);
  let n = 0;
  for (const f of files) {
    const a = fs.readFileSync(f, "utf8"), b = cleanHtml(a);
    if (a !== b) { fs.writeFileSync(f, b); n++; }
  }
  console.log(`clean-internal-copy: ${n} of ${files.length} pages changed`);
}
module.exports = { cleanHtml, cleanText };
