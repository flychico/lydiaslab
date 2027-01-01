#!/usr/bin/env node
/**
 * OD-34: does cutting a player's projected minutes in his first games back from an absence help?
 * Walk-forward on leo-nbaprop-v4.2 as it runs today (same Tracker, same absences treatment as backtest-nba-props.js).
 * Every projected stat is rate x minutes, so the rule is one factor on the finished projection.
 * Settings are chosen on 2025-26 ONLY, then checked once on 2026-27.
 *
 * PASS RULES, written before any result was seen (2027-01-01):
 *   1. 2026-27, affected players: average minutes miss falls, and the 95% bootstrap range of the change is below 0.
 *   2. 2026-27, affected players: average error (projected minus played) ends within 1.5 minutes of zero.
 *   3. 2026-27, affected players: PRA miss does not rise.
 *   4. Both seasons, all players: minutes miss and PRA miss do not rise.
 *
 * RESULT 1 (flat cut, 16% then 8%, missed 3+): FAILED rules 1, 2 and 4 on 2026-27. It over-cuts short absences.
 *
 * VERSION 2, the only second try, rules written before it was run: the cut depends on how many team games he missed
 * (3-5, 6-9, 10+), chosen on 2025-26 with both lineup states together. 2026-27 had been seen by then, so the exam is
 * 2024-25, which had not: rules 1 to 4 must all pass there, lineup known and unknown. On 2026-27 (small, already seen)
 * minutes miss and PRA miss must not rise, for affected players and for all players, in both lineup states.
 *
 * RESULT 2: FAILED. 2024-25 passed rules 1 to 4 before lineups are confirmed, and failed 1, 3 and 4 once lineups are known
 * (leo-nbaprop-v4.2's lineup signal already covers part of the error). Not shipped.
 * Never uses a sportsbook line.
 *
 *   node scripts/research/test-return-minutes.js
 */
"use strict";
const path = require("path"), PM = require("../lib/nba-props-model"), ROOT = path.join(__dirname, "../..");
const STATS = ["pts", "reb", "ast"], mean = a => a.reduce((s, x) => s + x, 0) / (a.length || 1);

function collect(test, priorRows) {
  const { prior, league } = PM.priorFrom(priorRows), T = new PM.Tracker(prior); T.setLeaguePrior(league);
  const by = new Map(); for (const r of test.rows) { const a = by.get(r.game_id) || []; a.push(r); by.set(r.game_id, a); }
  const out = [], back = new Map(); // id -> { missed, n }: the absence he returned from, games played since
  for (const d of [...new Set(test.games.map(g => g.date))].sort()) {
    const todays = test.games.filter(g => g.date === d), seen = [];
    for (const g of todays) for (const team of [g.home, g.away]) {
      const opp = team === g.home ? g.away : g.home, rows = by.get(g.game_id) || [], played = rows.filter(r => r.team === team && r.played && r.min > 0);
      const ids = new Set(played.map(r => r.id)), rot = T.rotation(team).filter(r => !ids.has(r.id)), absent = rot.reduce((s, r) => s + r.mpg, 0), b2b = T.isB2B(team, d);
      const ctx = { b2b, home: team === g.home }, base = played.map(r => ({ r, p: T.project(r.id, team, opp, d, { ...ctx, confirmedStarter: !!r.starter }) })).filter(x => x.p), present = base.reduce((s, x) => s + x.p.min, 0);
      for (const { r } of base) {
        const me = T.pl.get(r.id), gs = me ? me.games : [], lastD = gs.length ? gs[gs.length - 1].date : "";
        const missed = (T.teamDates.get(team) || []).filter(x => x > lastD).length, days = lastD ? (Date.parse(d) - Date.parse(lastD)) / 864e5 : null;
        let st = back.get(r.id);
        if (gs.length && missed >= 3) st = { missed, days, n: 0 };
        if (st) { st = { ...st, n: st.n + 1 }; back.set(r.id, st); }
        if (gs.length < 5) continue;
        for (const conf of [false, true]) {
          const c = { ...ctx, absentMinutes: absent, teamMinutesPresent: present, absentIds: rot.map(x => x.id) }; if (conf) c.confirmedStarter = !!r.starter;
          const p = T.project(r.id, team, opp, d, c), plain = T.project(r.id, team, opp, d, {});
          if (plain.min < 20) continue;
          seen.push({ d, id: r.id, conf, back: st && st.n <= 5 ? st : null, pm: p.min, am: r.min, pp: p.pra, ap: r.pts + r.reb + r.ast, s: STATS.map(k => [p[k], r[k]]) });
        }
      }
    }
    out.push(...seen);
    for (const g of todays) T.addGame(d, g.home, g.away, by.get(g.game_id) || []);
  }
  return out;
}
const hit = (x, c) => x.back && x.back.missed >= c.missed && x.back.n <= c.cuts.length;
const f = (x, c) => hit(x, c) ? 1 - c.cuts[x.back.n - 1] : 1;
function score(a, c) {
  const m = a.map(x => Math.abs(x.pm * f(x, c) - x.am)), p = a.map(x => Math.abs(x.pp * f(x, c) - x.ap));
  return { n: a.length, minMiss: mean(m), bias: mean(a.map(x => x.pm * f(x, c) - x.am)), praMiss: mean(p), st: STATS.map((_, i) => mean(a.map(x => Math.abs(x.s[i][0] * f(x, c) - x.s[i][1])))) };
}
function range(a, c) { // 95% bootstrap of the change in minutes miss, by player
  const g = new Map(); for (const x of a) { const k = g.get(x.id) || []; k.push(Math.abs(x.pm * f(x, c) - x.am) - Math.abs(x.pm - x.am)); g.set(x.id, k); }
  const v = [...g.values()], r = []; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2000; i++) { let s = 0, n = 0; for (let j = 0; j < v.length; j++) { const q = v[Math.floor(rnd() * v.length)]; for (const y of q) { s += y; n++; } } r.push(s / n); }
  r.sort((x, y) => x - y); return [r[50], r[1949]];
}
const BAND = m => m >= 10 ? 2 : m >= 6 ? 1 : 0;
const g2 = (x, c) => x.back && x.back.missed >= 3 ? 1 - (c[BAND(x.back.missed)][x.back.n - 1] || 0) : 1;
function version2(sets) {
  const A = sets["2025-26"], C = [0, .02, .04, .06, .08, .1, .12, .14, .16, .18, .2, .22, .24, .26, .28, .3], c = [[], [], []];
  for (const b of [0, 1, 2]) for (const n of [1, 2, 3]) { // each cell alone; a later game never gets a bigger cut
    const q = A.filter(x => x.back && BAND(x.back.missed) === b && x.back.n === n), top = n > 1 ? c[b][n - 2] : 1; let best = [0, Infinity];
    for (const k of C.filter(k => k <= top)) { const m = mean(q.map(x => Math.abs(x.pm * (1 - k) - x.am))); if (m < best[1] - 1e-9) best = [k, m]; } c[b].push(best[0]); }
  console.log("\nVERSION 2, cuts for games 1, 2, 3 back, by games missed 3-5 / 6-9 / 10+, chosen on 2025-26:", JSON.stringify(c));
  const res = [];
  for (const nm of ["2025-26", "2024-25", "2026-27"]) for (const conf of [false, true]) {
    const a = sets[nm].filter(x => x.conf === conf), h = a.filter(x => g2(x, c) < 1), tag = `${nm} ${conf ? "lineup known" : "lineup unknown"}`, sc = (q, on) => { const k = x => on ? g2(x, c) : 1; return { n: q.length, min: mean(q.map(x => Math.abs(x.pm * k(x) - x.am))), err: mean(q.map(x => x.pm * k(x) - x.am)), pra: mean(q.map(x => Math.abs(x.pp * k(x) - x.ap))), st: STATS.map((_, i) => mean(q.map(x => Math.abs(x.s[i][0] * k(x) - x.s[i][1])))) }; };
    const b0 = sc(h, 0), b1 = sc(h, 1), a0 = sc(a, 0), a1 = sc(a, 1), g = new Map(); for (const x of h) { const k = g.get(x.id) || []; k.push(Math.abs(x.pm * g2(x, c) - x.am) - Math.abs(x.pm - x.am)); g.set(x.id, k); }
    const v = [...g.values()], r = []; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 2000; i++) { let s = 0, n = 0; for (let j = 0; j < v.length; j++) for (const y of v[Math.floor(rnd() * v.length)]) { s += y; n++; } r.push(s / n); } r.sort((x, y) => x - y);
    const F = o => JSON.stringify(o, (k, q) => typeof q === "number" ? +q.toFixed(3) : q);
    console.log(`\n${tag}\n affected before ${F(b0)}\n affected after  ${F(b1)} range ${F([r[50], r[1949]])}\n all before ${F(a0)}\n all after  ${F(a1)}`);
    for (const b of [0, 1, 2]) { const q = h.filter(x => BAND(x.back.missed) === b && x.back.n === 1); if (q.length) console.log(`   first game back, missed ${["3-5", "6-9", "10+"][b]}: n ${q.length}, error ${sc(q, 0).err.toFixed(2)} to ${sc(q, 1).err.toFixed(2)}, miss ${sc(q, 0).min.toFixed(2)} to ${sc(q, 1).min.toFixed(2)}`); }
    if (nm === "2024-25") res.push([tag, "1 miss falls", b1.min < b0.min && r[1949] < 0], [tag, "2 error within 1.5", Math.abs(b1.err) <= 1.5], [tag, "3 PRA not worse", b1.pra <= b0.pra], [tag, "4 all players not worse", a1.min <= a0.min && a1.pra <= a0.pra]);
    if (nm === "2026-27") res.push([tag, "affected not worse", b1.min <= b0.min && b1.pra <= b0.pra], [tag, "all players not worse", a1.min <= a0.min && a1.pra <= a0.pra]);
  }
  console.log("\nPASS RULES, VERSION 2"); for (const x of res) console.log(x[2] ? "pass" : "FAIL", x[0], "|", x[1]);
}
(async () => {
  const s24 = await PM.seasonRows(2024, ROOT, { current: false }), s25 = await PM.seasonRows(2025, ROOT, { current: false }), s26 = await PM.seasonRows(2026, ROOT, { current: false }), s27 = await PM.seasonRows(2027, ROOT, { current: true });
  const A = collect(s26, s25.rows), B = collect(s27, s26.rows), none = { missed: 99, cuts: [0] }, fx = o => JSON.stringify(o, (k, v) => typeof v === "number" ? +v.toFixed(3) : v);
  console.log("games through", s27.games.map(g => g.date).sort().pop());
  const pre = a => a.filter(x => !x.conf);
  console.log("\nWhere the error is (no rule, lineup not yet known)");
  for (const [nm, a] of [["2025-26", pre(A)], ["2026-27", pre(B)]]) for (const [l, t] of [["never away", x => !x.back], ...[[3, 5], [6, 9], [10, 99]].flatMap(([lo, hi]) => [1, 2, 3, 4, 5].map(n => [`missed ${lo}-${hi}, game ${n}`, x => x.back && x.back.missed >= lo && x.back.missed <= hi && x.back.n === n]))]) { const q = a.filter(t); if (q.length) { const r = score(q, none); console.log(nm, l.padEnd(24), "n", String(r.n).padStart(5), "error", r.bias.toFixed(2).padStart(6), "miss", r.minMiss.toFixed(2)); } }
  // choose on 2025-26 only: lowest minutes miss over all players
  const grid = [], C = [0, .04, .08, .12, .16, .2, .24, .28]; for (const missed of [3, 5, 7, 10]) for (const a of C.slice(1)) for (const b of C) for (const c of C) if (b <= a && c <= b) grid.push({ missed, cuts: [a, b, c].filter(x => x > 0) });
  let best = null; for (const c of grid) { const r = score(pre(A), c).minMiss; if (!best || r < best.r - 1e-9) best = { c, r }; }
  const c = best.c; console.log("\nChosen on 2025-26:", fx(c));
  const ok = [];
  for (const [nm, a0] of [["2025-26", A], ["2026-27", B]]) for (const conf of [false, true]) { const a = a0.filter(x => x.conf === conf), h = a.filter(x => hit(x, c)), tag = `${nm} ${conf ? "lineup known" : "lineup unknown"}`;
    const b0 = score(h, none), b1 = score(h, c), a1 = score(a, none), a2 = score(a, c), rg = range(h, c);
    console.log(`\n${tag}\n affected before ${fx(b0)}\n affected after  ${fx(b1)}  change range ${fx(rg)}\n all before ${fx(a1)}\n all after  ${fx(a2)}`);
    if (nm === "2026-27") ok.push([tag, "1 miss falls", b1.minMiss < b0.minMiss && rg[1] < 0], [tag, "2 error within 1.5", Math.abs(b1.bias) <= 1.5], [tag, "3 PRA not worse", b1.praMiss <= b0.praMiss]);
    ok.push([tag, "4 all players not worse", a2.minMiss <= a1.minMiss && a2.praMiss <= a1.praMiss]); }
  console.log("\nPASS RULES"); for (const x of ok) console.log(x[2] ? "pass" : "FAIL", x[0], "|", x[1]);
  version2({ "2024-25": collect(s25, s24.rows), "2025-26": A, "2026-27": B });
})();
