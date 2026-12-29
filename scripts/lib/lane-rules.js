"use strict";
/**
 * Where each Lab lane's 200-result count starts (Lynold, 2026-12-28: "Restart the count").
 *
 * A lane's proof count covers only results made under its current model and call rules. Earlier results stay on file and
 * on the board as "before that", but never count toward the bar.
 *
 * WHEN YOU CHANGE A LANE'S MODEL OR RULES: update `since` (first game day under the change), `model` and `what` here.
 * Two safety nets if that is forgotten:
 *   - dated rule constants (LEAN_*_FROM, SPREAD_*_FROM and so on) restart the count by themselves on their date;
 *   - a model version that does not match `model` holds the lane back from "Ready for Lynold's yes" (heldReason).
 */
const fs = require("fs");
const path = require("path");
const NBA_PROPS = { since: "2026-12-26", model: "leo-nbaprop-v4.2", what: "new projection model" };
const NFL_PROPS = "leo-nflprop-v4.1";

const LANE_RULES = {
  ...Object.fromEntries(["pts", "reb", "ast", "pra"].flatMap(m => ["over", "under"].map(s => [`nba-${m}-${s}`, NBA_PROPS]))),
  "nba-nightly-leans": { since: "2026-12-28", model: "leo-nbaprop-v4.2", what: "new picking rules" },
  "nfl-receiving-leans": { since: "2026-12-27", model: NFL_PROPS, what: "first day of the test" },
  "nfl-moneyline": { since: "2026-12-20", model: null, what: "referee rule removed" },
  "nfl-spread": { since: "2026-12-26", model: "leo-nflmargin-v2.1", what: "new rule for taking calls down" },
  "nfl-wr-over": { since: "2026-12-14", model: NFL_PROPS, what: "receiving yards adjustment" },
  "nfl-wr-under": { since: "2026-12-14", model: NFL_PROPS, what: "receiving yards adjustment" },
  "nfl-rb-over": { since: "2026-12-08", model: NFL_PROPS, what: "new projection model" },
  "nfl-rb-under": { since: "2026-12-08", model: NFL_PROPS, what: "new projection model" },
  "nfl-qb-over": { since: "2026-12-08", model: NFL_PROPS, what: "new projection model" },
  "nfl-qb-under": { since: "2026-12-08", model: NFL_PROPS, what: "new projection model" }
};

const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const nextDay = d => new Date(Date.parse(d + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);
const todayET = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
/** Dates of every `const <name matching re> = "YYYY-MM-DD"` in a script. */
function datesIn(file, re) {
  const src = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  return [...src.matchAll(/^\s*const (\w+) = (?:process\.env\.\w+ \|\| )?"(\d{4}-\d{2}-\d{2})"/gm)].filter(m => re.test(m[1])).map(m => m[2]);
}
/** Rule dates written in the code that decides this lane's calls. */
function codeDates(id) {
  if (id === "nba-nightly-leans") return datesIn("build-nba-prop-picks.js", /^LEAN_\w*FROM$/);
  if (id === "nfl-receiving-leans" || id.startsWith("nfl-wr-")) {
    const wr = [require("./nfl-props-model").WR_MEDIAN_SCALE_FROM];
    return id.startsWith("nfl-wr-") ? wr : wr.concat(datesIn("lib/nfl-rec-calls.js", /_FROM$/));
  }
  if (id === "nfl-moneyline" || id === "nfl-spread") {
    const R = require("./nfl-calls").RULES;
    const ref = [R.REF_RULE_FROM, R.REF_RULE_UNTIL && nextDay(R.REF_RULE_UNTIL)];
    return [R.FROM, ...ref, ...(id === "nfl-spread" ? Object.keys(R).filter(k => /^SPREAD_\w*FROM$/.test(k)).map(k => R[k]) : [])];
  }
  return [];
}
/** First day that counts toward the lane's 200, or null for a lane with no rule on file. Future dates wait their turn. */
function laneSince(id, asOf = todayET()) {
  const r = LANE_RULES[id];
  if (!r) return null;
  return [r.since, ...codeDates(id).filter(d => isDate(d) && d <= asOf)].sort().pop();
}
function laneWhat(id, asOf) {
  const r = LANE_RULES[id];
  return !r ? null : laneSince(id, asOf) === r.since ? r.what : "rule change";
}
function runningModel(id) {
  if (id.startsWith("nba-")) return require("./nba-props-model").P.MODEL_VERSION;
  if (id === "nfl-spread") return require("./nfl-margin-v2").MODEL_VERSION;
  return id === "nfl-moneyline" ? null : require("./nfl-props-model").MODEL_VERSION;
}
/** Why a lane may not be offered for approval yet: its model changed and the start date here was not updated. */
function heldReason(id, running = LANE_RULES[id] ? runningModel(id) : null) {
  const r = LANE_RULES[id];
  if (!r || !r.model || running === r.model) return null;
  return `Model is now ${running}. Set the new start date in scripts/lib/lane-rules.js`;
}
module.exports = { LANE_RULES, laneSince, laneWhat, heldReason, runningModel, codeDates };
