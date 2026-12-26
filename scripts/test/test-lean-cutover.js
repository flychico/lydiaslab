"use strict";
// Leans and receiving calls left the public record after 2026-12-25 (scripts/lib/lean-cutover.js).
const assert = require("assert"), fs = require("fs"), path = require("path");
const { leansPublic, LEANS_PUBLIC_UNTIL } = require("../lib/lean-cutover");
const root = path.join(__dirname, "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
assert.strictEqual(LEANS_PUBLIC_UNTIL, "2026-12-25");
assert(leansPublic("2026-12-25") && !leansPublic("2026-12-26"));
for (const dir of ["data/nba/prop-picks", "data/nfl/rec-picks", "data/nfl/lean-picks"])
  for (const f of fs.readdirSync(path.join(root, dir)).filter(x => /^\d{4}-\d{2}-\d{2}\.json$/.test(x) && !leansPublic(x.slice(0, 10))))
    assert.strictEqual((JSON.parse(read(`${dir}/${f}`)).calls || []).length, 0, `${dir}/${f} has public calls after the cutover`);
for (const f of ["index.html", "membership/index.html", "nba/results/index.html", "nba/tools/player-props/index.html", "nfl/results/index.html", "nfl/receiving-yards/index.html", "js/app.js", "sitemap.xml"])
  assert(!/nba\/leans\/|prop-picks\/record\.json|rec-picks\/record\.json/.test(read(f)), `${f} still shows or links a leans record`);
console.log("lean cutover: ok");
