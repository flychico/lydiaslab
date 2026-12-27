"use strict";
/* Shared trends pages (Lynold, 2026-12-27). Rules, both generated pages, and who may read the agree test. */
const assert = require("assert"), fs = require("fs"), path = require("path");
const H = require("../lib/trend-hub.js");
const ROOT = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8"), json = (p) => JSON.parse(read(p));
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok", name); };

t("NFL fits reproduce every library record", () => {
  const G = json("data/trends/nfl-games.json"), C = G.cols, L = json("data/trends/nfl-library.json");
  for (const tr of L.trends) {
    const r = { w: 0, l: 0, p: 0 };
    for (let i = 0; i < C.s.length; i++) {
      if (C.s[i] < G.last_season - 9 || C.pf[i] == null || !H.nflFits(C, i, tr.q, C.sl[i])) continue;
      const m = C.pf[i] - C.pa[i] + C.sl[i]; if (m > 0) r.w++; else if (m < 0) r.l++; else r.p++;
    }
    assert.deepStrictEqual(r, { w: tr.w, l: tr.l, p: tr.p }, tr.title);
  }
});
const st = (trends, line, leo, x) => H.statusOf({ trends, line, leo, home: "Hawks", away: "Hornets", ...x });
const T = (toHome) => ({ toHome });
t("status tags", () => {
  assert.strictEqual(st([], -3, 5).text, "No trend fits this game");
  assert.strictEqual(st([T(true)], null, 5).text, "Line not posted yet");
  assert.strictEqual(st([T(true), T(false)], -3, 5).text, "Trends split");
  assert.strictEqual(st([T(true)], -3, 5).text, "Leo and the trend both lean Hawks");
  assert.strictEqual(st([T(false)], -3, 5).text, "Trend leans Hornets, Leo leans Hawks");
  assert.strictEqual(st([T(true)], -3, 3.99).key, "close");
  assert.strictEqual(st([T(true)], -3, 4).key, "agree");
  assert.strictEqual(st([T(false)], -3, 2).key, "agree");
  assert.strictEqual(st([T(false)], 0, 0).text, "Trend leans Hornets, Leo is close to the line");
  assert.strictEqual(st([T(true)], -3, null).text, "Trend leans Hawks, Leo's number is not in yet");
  assert.strictEqual(st([], -3, 5, { playoff: true }).text, "Playoff game, no trend");
});
t("numbers read as team names", () => {
  assert.strictEqual(H.leoText(-0.9, "Raiders", "Titans"), "Titans by 0.9");
  assert.strictEqual(H.leoText(0.04, "Raiders", "Titans"), "Even");
  assert.strictEqual(H.lineText(3, "Raiders", "Titans"), "Titans -3");
  assert.strictEqual(H.lineText(0, "Raiders", "Titans"), "Even");
});
t("week moves on at 6am ET Tuesday", () => {
  const rows = [{ s: 2026, w: 16, d: 20261224 }, { s: 2026, w: 16, d: 20261228 }, { s: 2026, w: 17, d: 20261231 }, { s: 2026, w: 17, d: 20270104 }];
  assert.strictEqual(H.nflWeek(rows, Date.parse("2026-12-29T10:59:00Z")).week, 16);
  assert.strictEqual(H.nflWeek(rows, Date.parse("2026-12-29T11:00:00Z")).week, 17);
  assert.strictEqual(H.nflWeek(rows, Date.parse("2027-01-06T11:00:00Z")), null);
  assert.strictEqual(H.nflWeek([{ s: 2027, w: 1, d: 20270909 }], Date.parse("2027-06-01T00:00:00Z")), null);
});
t("New York times", () => {
  assert.strictEqual(H.etIso("2026-12-27", "13:00"), "2026-12-27T18:00:00.000Z");
  assert.strictEqual(H.etIso("2026-10-04", "9:30"), "2026-10-04T13:30:00.000Z");
  assert.strictEqual(H.etIso("2026-12-27", null), null);
});
t("a losing side is kept as the other side, and since found grades that side", () => {
  const q = { venue: "home", role: "favorites", situation: "" };
  const reg = H.updateNflRegistry({}, { trends: [{ id: "a", title: "Home favorites", q, w: 89, l: 127, p: 10, pct: 41.2 }] }, "2026-12-27", 20261226);
  assert.deepStrictEqual(reg.a.found_on, { w: 127, l: 89, p: 10 });
  assert.strictEqual(reg.a.title, "Teams facing home favorites");
  assert.strictEqual(H.updateNflRegistry(reg, { trends: [{ id: "a", title: "x", q, w: 1, l: 0, p: 0, pct: 100 }] }, "2027-01-01").a.found_date, "2026-12-27");
  const C = { post: [0, 0], ha: [1, 1], pW: [1, 1], pA: [1, 1], pM: [3, 3], rst: [7, 7], ors: [7, 7], dv: [0, 0], pt: [0, 0], stk: [1, 1], d: [20261226, 20261227], s: [2026, 2026], pf: [20, 20], pa: [18, 18], sl: [-3, -3], tm: ["X", "X"], op: ["Y", "Y"] };
  const rows = H.nflSince(C, reg.a);
  assert.strictEqual(rows.length, 1); assert.strictEqual(rows[0].result, "W"); assert.strictEqual(rows[0].team, "Y"); assert.strictEqual(rows[0].spread, 3);
});
t("team records", () => {
  const C = { tm: Array(7).fill("A"), s: Array(7).fill(2027), d: [1, 2, 3, 4, 5, 6, 9], pf: [10, 10, 10, 10, 10, 10, 10], pa: [9, 11, 10, 5, 5, 5, 5], sl: [-3, 3, 0, 3, 3, 3, 3], ha: [1, 0, 0, 0, 0, 0, 0] };
  assert.deepStrictEqual(H.teamLines(C, "A", 2027, 9, 0, 4), [{ rec: "4-1-1", label: "this season" }]);
  assert.deepStrictEqual(H.teamLines(C, "A", 2027, 9, 0, null)[1], { rec: "4-0-1", label: "on the road" });
  assert.deepStrictEqual(H.teamLines(C, "A", 2027, 10, 0, 4)[1], { rec: "5-0", label: "as a road underdog" });
});
t("agree test: add, follow, drop, stop at the start, grade, push, void", () => {
  const start = "2026-12-27T18:00:00.000Z", at = (h) => Date.parse(start) + h * 36e5, none = new Map();
  const g = (o) => ({ gid: "1", date: "2026-12-27", start, away: "TEN", home: "LV", line: -3, leo: -0.9, trends: [{ id: "x", title: "X" }], status: { key: "agree", side: "away" }, ...o });
  let d = H.updateAgree({ entries: [] }, [g()], none, at(-5));
  assert.strictEqual(d.entries[0].spread, 3); assert.strictEqual(d.entries[0].team, "TEN");
  d = H.updateAgree(d, [g({ line: -4 })], none, at(-2)); assert.strictEqual(d.entries[0].spread, 4);
  assert.strictEqual(H.updateAgree(d, [g({ status: { key: "close" } })], none, at(-1)).entries.length, 0);
  d = H.updateAgree(d, [g({ line: -9 })], none, at(0.1)); assert.strictEqual(d.entries[0].spread, 4); assert.strictEqual(d.entries[0].state, "saved");
  assert.strictEqual(H.updateAgree({ entries: [] }, [g()], none, at(0.1)).entries.length, 0);
  assert.strictEqual(H.updateAgree(d, [], new Map([["1", { hs: 20, as: 17, date: "2026-12-27" }]]), at(5)).entries[0].result, "W");
  assert.strictEqual(H.updateAgree(d, [], new Map([["1", { hs: 21, as: 17, date: "2026-12-27" }]]), at(5)).entries[0].result, "P");
  assert.strictEqual(H.updateAgree(d, [], none, at(71)).entries[0].state, "saved");
  assert.strictEqual(H.updateAgree(d, [], none, at(73)).entries[0].state, "void");
  const late = H.updateAgree(d, [], none, at(73)), sc = (date) => new Map([["1", { hs: 20, as: 17, date }]]);
  assert.strictEqual(H.updateAgree(late, [], sc("2026-12-27"), at(80)).entries[0].result, "W");
  assert.strictEqual(H.updateAgree(late, [], sc("2026-12-29"), at(80)).entries[0].state, "void");
  assert.strictEqual(H.updateAgree(d, [], sc("2026-12-29"), at(50)).entries[0].state, "void");
  const twice = { entries: [d.entries[0], { ...d.entries[0], state: "open", spread: 9 }] };
  assert.strictEqual(H.updateAgree(twice, [], none, at(5)).entries.length, 1);
  assert.strictEqual(H.updateAgree(twice, [], none, at(5)).entries[0].spread, 4);
  const done = H.updateAgree(d, [], new Map([["1", { hs: 30, as: 17, date: "2026-12-27" }]]), at(5));
  assert.deepStrictEqual(H.updateAgree(done, [g()], new Map([["1", { hs: 0, as: 17, date: "2026-12-27" }]]), at(9)).entries, done.entries);
  assert.deepStrictEqual(H.agreeRecord(done.entries), { w: 0, l: 1, p: 0, graded: 1, units: -1 });
});

const pages = { nfl: read("nfl/trends/index.html"), nba: read("nba/trends/index.html") };
const main = (h) => h.slice(h.indexOf("<main"), h.indexOf("</main>"));
t("both pages share one layout", () => {
  const ids = (h) => [...main(h).matchAll(/<(?:section|details|header)[^>]*\sid="([a-z-]+)"/g)].map((m) => m[1]).filter((x) => !["more-games", "pages"].includes(x));
  assert.deepStrictEqual(ids(pages.nfl), ids(pages.nba));
  assert.deepStrictEqual(ids(pages.nfl).filter((x) => !/^tr-/.test(x)), ["top", "games", "signup", "build", "records", "retired", "graded", "agree", "daily", "questions"]);
  const files = (h) => [...h.matchAll(/(?:src|href)="(\/(?:js|css)\/[^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(files(pages.nfl), files(pages.nba));
});
t("no more than four games come before the sign up", () => {
  for (const h of Object.values(pages)) assert.ok((main(h).split('id="signup"')[0].match(/class="th-card/g) || []).length <= 4);
});
t("copy rules", () => {
  for (const [s, h] of Object.entries(pages)) {
    const text = main(h).replace(/<script[\s\S]*?<\/script>/g, "").replace(/<!--trend-pages-->[\s\S]*?<!--\/trend-pages-->/, "").replace(/<[^>]+>/g, " ");
    for (const bad of [/\b(NaN|null|undefined)\b/, /\block(s|ed)?\b/i, /\btail/i, /\bride\b/i, /too easy/i, /!/, /[—–]/, /Draft ?Kings|FanDuel/i, /\bpicks?\b.*trend.*edge/i])
      assert.ok(!bad.test(text), `${s} says ${bad}: ${(text.match(new RegExp(".{30}" + bad.source + ".{20}", bad.flags)) || [""])[0]}`);
    assert.ok(text.includes("Trends describe the past. Leo does not use them in its calls."));
  }
});
t("only the trends page reads the agree test", () => {
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(d + "/" + e.name) : /\.js$/.test(e.name) ? [d + "/" + e.name] : []);
  const hits = [...walk("scripts"), ...walk("js")].filter((f) => /-agree\.json|-hub\.json/.test(read(f)) && /trends/.test(read(f)));
  assert.deepStrictEqual(hits.filter((f) => !["scripts/build-trends-hub.js", "scripts/test/test-trends-hub.js", "js/trends-hub.js"].includes(f)), []);
});
console.log(n + " checks passed");
