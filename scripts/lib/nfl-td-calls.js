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

  const RULE_SUMMARY = "35%+ chance, +3 pts edge, priced -150 to +350, red-zone confirmed, up to 3/day";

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
  function selectDay(candidates, maxCount) {
    const cap = maxCount == null ? MAX_PER_DAY : maxCount;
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
    MIN_GAMES, MIN_RZ_PG, MIN_I10_PG, MAX_PER_DAY, RULE_SUMMARY,
    impliedProb, payout, fmtPrice, evaluate, selectDay
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else if (typeof window !== "undefined") window.NFL_TD_CALLS = api;
})();
