/**
 * Leo NFL Anytime Touchdown Official Call rules.
 * Single source of truth shared by scripts/build-nfl-td-picks.js,
 * scripts/build-nfl-td-page.js, and the browser.
 *
 * Official TD Call criteria (effective OFFICIAL_FROM = "2026-11-30"):
 *   - Leo Anytime TD chance >= 35% (0.35)
 *   - Positive market edge >= +3.0 pts (Leo % - Market Implied % >= 0.03)
 *   - Price window: -150 to +350 (avoids heavy-chalk wipeouts and demoted-backup illusions)
 *   - Active player (not sidelined), >= 3 games played (when stats available)
 *   - Red-zone confirmation: >= 1.0 RZ touches/g OR >= 0.5 inside-10 touches/g (when stats available)
 *   - Capped at Top 3 Official Calls per game day, ranked by (edge * chance)
 *
 * From TOP3_FROM = "2026-12-03" (Week 13) the Official TD Calls are Leo's 3 likeliest scorers of the game day, at
 * any price, frozen at the day's first kickoff (the top3_day rule). Lynold, 2026-12-01, after Nov 30 went 1-1 while
 * Leo's top 3 scored all three: chose "Leo's top 3". Evidence shown: top 3 9-3 +8.53u since Nov 26 and +23.9u on 90
 * in Weeks 2 to 12; the price-gap rule 4-1 +5.37u since Nov 29, and backing Leo 10+ points over the books lost 41.7u
 * on 79 in Weeks 2 to 12. Nov 30 to Dec 2 keep the price-gap rule above; their grades never change.
 *
 * Sportsbook prices are strictly for edge filtering and unit grading — never a model input.
 */
(function () {
  "use strict";

  const OFFICIAL_FROM = "2026-11-30";
  const MIN_CHANCE = 0.35;
  const MIN_EDGE = 0.03;
  const MIN_PRICE = -150;
  const MAX_PRICE = 350;
  const MIN_GAMES = 3;
  const MIN_RZ_PG = 1.0;
  const MIN_I10_PG = 0.5;
  const MAX_PER_DAY = 3;

  const TOP3_FROM = "2026-12-03";
  const TOP3_CAP_FROM = "2026-12-06";
  const EDGE_GATE_FROM = "2026-12-08";
  const TOP3_MIN_PRICE = -180;
  const TOP3_MAX_PRICE = 350;
  const EDGE_GATE_MIN_CHANCE = 0.35;
  const EDGE_GATE_MIN_EDGE = 0.03;
  const EDGE_GATE_MAX_EDGE = 0.12;
  const RULE_SUMMARY_GAP = "35%+ chance, +3 pts edge, priced -150 to +350, red-zone confirmed, up to 3/day";
  const RULE_SUMMARY_TOP3_ANY = "Leo's 3 likeliest scorers of the game day, at any price, frozen at the first kickoff";
  const RULE_SUMMARY_TOP3_CAP = "Leo's 3 likeliest scorers of the game day priced -180 or better (to +350), frozen at the first kickoff";
  const RULE_SUMMARY = "Up to 3 likeliest scorers of the game day (35%+ chance, +3 to +12 pts edge, priced -180 to +350), frozen at the first kickoff";
  const summaryFor = date => {
    if (date && date < TOP3_FROM) return RULE_SUMMARY_GAP;
    if (date && date < TOP3_CAP_FROM) return RULE_SUMMARY_TOP3_ANY;
    if (date && date < EDGE_GATE_FROM) return RULE_SUMMARY_TOP3_CAP;
    return RULE_SUMMARY;
  };

  function impliedProb(am) {
    if (am == null || !Number.isFinite(+am) || +am === 0) return null;
    const v = +am;
    return v < 0 ? (-v) / (-v + 100) : 100 / (v + 100);
  }

  function payout(price) {
    if (price == null || !Number.isFinite(+price) || +price === 0) return null;
    const v = +price;
    return v > 0 ? v / 100 : 100 / (-v);
  }

  function fmtPrice(v) {
    if (v == null || !Number.isFinite(+v)) return "";
    return +v > 0 ? "+" + Math.round(+v) : String(Math.round(+v));
  }

  /**
   * Evaluate one NFL Anytime TD candidate.
   * Accepts: { chance, price, book_chance, sidelined, td_stats }
   * Returns: { ok, edge, score, why }
   */
  function evaluate(c) {
    if (!c) return { ok: false, edge: null, score: 0, why: "missing candidate" };
    if (c.sidelined) return { ok: false, edge: null, score: 0, why: "sidelined" };
    const chance = Number(c.chance);
    if (!Number.isFinite(chance) || chance < MIN_CHANCE) {
      return { ok: false, edge: null, score: 0, why: `chance under ${Math.round(MIN_CHANCE * 100)}%` };
    }
    const price = c.price == null ? null : Number(c.price);
    if (price == null || !Number.isFinite(price)) {
      return { ok: false, edge: null, score: 0, why: "no market price yet" };
    }
    const bookP = (c.book_chance != null && Number.isFinite(Number(c.book_chance)))
      ? Number(c.book_chance)
      : impliedProb(price);
    if (bookP == null) return { ok: false, edge: null, score: 0, why: "no market implied chance" };
    const edge = Math.round((chance - bookP) * 10000) / 10000;
    if (price < MIN_PRICE) {
      return { ok: false, edge, score: 0, why: `priced ${fmtPrice(price)}, past ${MIN_PRICE} cap` };
    }
    if (price > MAX_PRICE) {
      return { ok: false, edge, score: 0, why: `priced ${fmtPrice(price)}, past +${MAX_PRICE} longshot guard` };
    }
    if (edge < MIN_EDGE) {
      return { ok: false, edge, score: 0, why: `edge ${(edge * 100).toFixed(1)} pts, under +${Math.round(MIN_EDGE * 100)} pts` };
    }
    const st = c.td_stats || null;
    if (st) {
      if (st.games != null && Number(st.games) > 0 && Number(st.games) < MIN_GAMES) {
        return { ok: false, edge, score: 0, why: `only ${st.games} GP (need ${MIN_GAMES}+)` };
      }
      if (st.rz_pg != null || st.i10_pg != null) {
        const rz = Number(st.rz_pg || 0);
        const i10 = Number(st.i10_pg || 0);
        if (rz < MIN_RZ_PG && i10 < MIN_I10_PG) {
          return { ok: false, edge, score: 0, why: `low red-zone volume (${rz.toFixed(1)} RZ/g)` };
        }
      }
    }
    const score = Math.round(edge * chance * 100000) / 100000;
    return { ok: true, edge, score, why: "" };
  }

  /**
   * Select up to MAX_PER_DAY Official Calls from a list of candidates for one game day.
   */
  function selectDay(candidates, maxCount, date) {
    if (date && date >= "2026-12-20") return []; // Retired from public Official Calls effective 2026-12-20 (Lynold)
    const cap = maxCount == null ? MAX_PER_DAY : maxCount;
    if (date && date < TOP3_FROM) return selectGap(candidates, cap);
    const applyCap = !date || date >= TOP3_CAP_FROM;
    const applyEdgeGate = !date || date >= EDGE_GATE_FROM;
    return selectTop3(candidates, cap, { applyCap, applyEdgeGate });
  }
  /**
   * From TOP3_FROM (2026-12-03): Leo's 3 highest chances of the day, one per player, sidelined players out.
   * From TOP3_CAP_FROM (2026-12-06, Lynold): priced -180 or better (to +350) so -425/-230 heavy chalk
   * is never sent as an official bet.
   * From EDGE_GATE_FROM (2026-12-08, walk-forward verified +35.5% ROI across 2026 priced TDs):
   * requires 35%+ Leo chance and +3% to +12% edge over market implied so 1-game primetime slates never
   * force negative-edge bets (e.g. -18.3% edge) or >+12% stale-role/backup traps.
   */
  function selectTop3(candidates, cap, opts) {
    const applyCap = !!(opts && opts.applyCap);
    const applyEdgeGate = !!(opts && opts.applyEdgeGate);
    const seen = new Set(), out = [];
    const active = (candidates || []).filter(c => c && !c.sidelined && Number.isFinite(Number(c.chance)));
    const hasAnyPrice = active.some(c => c.price != null && Number.isFinite(Number(c.price)));
    if (!hasAnyPrice && (applyCap || applyEdgeGate)) return [];
    const eligible = active.filter(c => {
      const chance = Number(c.chance);
      if (applyEdgeGate && chance < EDGE_GATE_MIN_CHANCE) return false;
      if (!hasAnyPrice) return true;
      const p = c.price == null ? null : Number(c.price);
      if (applyCap && (p == null || !Number.isFinite(p) || p < TOP3_MIN_PRICE || p > TOP3_MAX_PRICE)) return false;
      if (applyEdgeGate) {
        const bookP = c.book_chance != null && Number.isFinite(Number(c.book_chance)) ? Number(c.book_chance) : impliedProb(p);
        if (bookP == null) return false;
        const edge = Math.round((chance - bookP) * 10000) / 10000;
        if (edge < EDGE_GATE_MIN_EDGE || edge > EDGE_GATE_MAX_EDGE) return false;
      }
      return true;
    });
    const list = eligible.sort((a, b) => Number(b.chance) - Number(a.chance) || String(a.player || "").localeCompare(String(b.player || "")));
    for (const c of list) {
      const key = String(c.player || "").toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const bookP = c.book_chance != null && Number.isFinite(Number(c.book_chance)) ? Number(c.book_chance) : impliedProb(c.price);
      out.push({ ...c, edge: bookP == null ? null : Math.round((Number(c.chance) - bookP) * 10000) / 10000, score: Number(c.chance) });
      if (out.length >= cap) break;
    }
    return out;
  }
  function selectGap(candidates, cap) {
    const ranked = [];
    for (const c of candidates || []) {
      const ev = evaluate(c);
      if (ev.ok) ranked.push({ ...c, edge: ev.edge, score: ev.score });
    }
    ranked.sort((a, b) =>
      (b.score - a.score) ||
      (b.edge - a.edge) ||
      (b.chance - a.chance) ||
      String(a.player || "").localeCompare(String(b.player || ""))
    );
    const seen = new Set();
    const out = [];
    for (const r of ranked) {
      const key = String(r.player || "").toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(r);
      if (out.length >= cap) break;
    }
    return out;
  }

  const api = {
    OFFICIAL_FROM, MIN_CHANCE, MIN_EDGE, MIN_PRICE, MAX_PRICE,
    MIN_GAMES, MIN_RZ_PG, MIN_I10_PG, MAX_PER_DAY,
    RULE_SUMMARY, RULE_SUMMARY_GAP, RULE_SUMMARY_TOP3_ANY, RULE_SUMMARY_TOP3_CAP,
    TOP3_FROM, TOP3_CAP_FROM, EDGE_GATE_FROM, TOP3_MIN_PRICE, TOP3_MAX_PRICE,
    EDGE_GATE_MIN_CHANCE, EDGE_GATE_MIN_EDGE, EDGE_GATE_MAX_EDGE, summaryFor,
    impliedProb, payout, fmtPrice, evaluate, selectDay, selectTop3, selectGap
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else if (typeof window !== "undefined") window.NFL_TD_CALLS = api;
})();
