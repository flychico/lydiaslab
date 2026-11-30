#!/usr/bin/env node
/**
 * NBA upset test, private (Lynold, 2026-11-30: "start looking at games where the money line is great than -230 and
 * look for a potential upset"; chose "Track privately"). Not on the site, not a Leo Pick, no post.
 *
 * Rule, fixed before the first bet (DEC-20261130-08): in a game whose favorite is priced -230 or heavier at Leo's
 * read of record, back the underdog when Leo gives it 30% or more. 1 unit at the underdog's moneyline from that same
 * read. Graded from data/nba/results-ledger.csv (the read of record, set before tip, and the final). The 35%+ and
 * 40%+ groups are reported inside it.
 *
 * Bar to go public, set before the test: after 50 bets, positive units AND Leo's win rate above the market's no-vig
 * chance on the same bets. Backtest that suggested it (walk-forward, Nov 30): 2025-26 188 bets +3.9u, 2026-27 to
 * Nov 17 24 bets -8.0u, live Oct 31 to Nov 29 25 bets +6.4u; every underdog in those games -12%.
 *
 *   node scripts/build-nba-upset-test.js
 *
 * Writes data/nba/upset-test/record.json and bets.csv. Runs in nba-grade.yml; never fails the caller. The line is
 * only measured here, never a model input.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const FROM = "2026-11-30", FAV_MAX = -230, LEO_MIN = 0.30;
const OUT = path.join(ROOT, "data/nba/upset-test");
const imp = a => a < 0 ? -a / (-a + 100) : 100 / (a + 100);
const pay = a => a < 0 ? 100 / -a : a / 100;

function readCsv(f) {
  const L = fs.readFileSync(f, "utf8").trim().split(/\r?\n/), H = L[0].split(",");
  return L.slice(1).map(l => { const c = l.split(","), o = {}; H.forEach((h, i) => o[h] = c[i]); return o; });
}

function bets() {
  const rows = readCsv(path.join(ROOT, "data/nba/results-ledger.csv"));
  const out = [], seen = new Set();
  for (const r of rows) {
    if (seen.has(r.game_id) || !r.winner || r.home_ml === "" || r.away_ml === "" || r.leo_p_home === "") continue;
    seen.add(r.game_id);
    const hm = +r.home_ml, am = +r.away_ml, ph = +r.leo_p_home;
    if (![hm, am, ph].every(Number.isFinite)) continue;
    const homeFav = hm < am, fav = homeFav ? hm : am, dogPrice = homeFav ? am : hm;
    if (fav > FAV_MAX) continue;
    const dog = homeFav ? r.away : r.home, leo = homeFav ? 1 - ph : ph;
    if (leo < LEO_MIN) continue;
    const nv = imp(dogPrice) / (imp(dogPrice) + imp(fav)), won = r.winner === dog;
    out.push({ date: r.date, game_id: r.game_id, matchup: `${r.away} @ ${r.home}`, dog, fav: homeFav ? r.home : r.away,
      fav_price: fav, dog_price: dogPrice, leo: +leo.toFixed(4), market_no_vig: +nv.toFixed(4), result: won ? "W" : "L",
      units: +(won ? pay(dogPrice) : -1).toFixed(3), counted: r.date >= FROM });
  }
  return out;
}

function summary(list) {
  const n = list.length, w = list.filter(b => b.result === "W").length;
  const u = list.reduce((s, b) => s + b.units, 0), mk = list.reduce((s, b) => s + b.market_no_vig, 0);
  return { bets: n, won: w, lost: n - w, units: +u.toFixed(2), roi: n ? +(u / n).toFixed(4) : null,
    win_rate: n ? +(w / n).toFixed(4) : null, market_said: n ? +(mk / n).toFixed(4) : null };
}

function main() {
  const all = bets(), live = all.filter(b => b.counted), before = all.filter(b => !b.counted);
  const doc = {
    rule: `Underdog when the favorite is ${FAV_MAX} or heavier and Leo gives the underdog ${LEO_MIN * 100}%+; 1u at the underdog's price at Leo's read of record`,
    from: FROM, bar: "After 50 bets: positive units and win rate above the market's no-vig chance",
    updated: new Date().toISOString(),
    record: { all: summary(live), leo35: summary(live.filter(b => b.leo >= 0.35)), leo40: summary(live.filter(b => b.leo >= 0.40)) },
    before_test: { note: "Oct 31 to Nov 29, seen before the rule was set; reference only", all: summary(before) },
    bets: live,
  };
  fs.mkdirSync(OUT, { recursive: true });
  const f = path.join(OUT, "record.json"), s = JSON.stringify(doc, null, 1) + "\n";
  const old = fs.existsSync(f) ? fs.readFileSync(f, "utf8").replace(/"updated": "[^"]*",?/, "") : "";
  if (old !== s.replace(/"updated": "[^"]*",?/, "")) fs.writeFileSync(f, s);
  const H = ["date", "game_id", "matchup", "dog", "fav", "fav_price", "dog_price", "leo", "market_no_vig", "result", "units"];
  fs.writeFileSync(path.join(OUT, "bets.csv"), [H.join(","), ...live.map(b => H.map(k => b[k]).join(","))].join("\n") + "\n");
  const a = doc.record.all;
  console.log(`nba upset test: ${a.bets} bets since ${FROM}, ${a.won}-${a.lost}, ${a.units >= 0 ? "+" : ""}${a.units}u (before the test: ${doc.before_test.all.bets} bets, ${doc.before_test.all.units}u)`);
}
try { main(); } catch (e) { console.error("nba upset test: " + e.message); }
