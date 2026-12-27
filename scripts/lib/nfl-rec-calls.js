/**
 * Leo NFL WR1 / WR2 Receiving Yards Official Call rules.
 * Single source of truth shared by scripts/build-nfl-rec-picks.js,
 * scripts/build-nfl-rec-page.js, scripts/render-nfl-matchup-pages.js, and the browser.
 *
 * Official WR Receiving Yards Call criteria (effective OFFICIAL_FROM = "2026-12-06", Lynold 2026-12-03):
 *   - Eligible depth: WR1 or WR2 only (WR3 excluded: 47.1%, -20.7u live 2026)
 *   - Active player (not sidelined), >= 3 games played (when stats available)
 *   - Gap band: 10 to 30 yards off the posted market line (both Over and Under)
 *     * 35+ yd gaps went 8-9 (47.1%, -1.7u) — upper cap removes stale/injury/QB-swap traps
 *   - Price window: -135 to +150 at captured market odds
 *   - Outdoor wind guard: skips Over calls when kickoff wind >= 15 mph
 *   - Capped at Top 5 Official Calls per game day, ranked WR1 ahead of WR2, then by |gap|
 *   - Frozen at the day's first kickoff; flat 1u at locked market odds
 *
 * Live 2026 proof (Weeks 2-12, pre-kickoff frozen tracker):
 *   - Capped Top 5/day (WR1 first, 10-30 yd): 58-40 (59.2%, +12.7u, +13.0% ROI)
 *   - Uncapped (10-30 yd, all qualifying):   136-100 (57.6%, +23.6u, +10.0% ROI)
 *
 * Sportsbook lines/prices are strictly for edge filtering and unit grading — never model inputs.
 */
(function () {
  "use strict";

  const OFFICIAL_FROM = "2026-12-06";
  const PUBLIC_UNTIL = "2026-12-25"; // same date as LEANS_PUBLIC_UNTIL in scripts/lib/lean-cutover.js
  const AVAIL_GUARD_FROM = "2026-12-08"; // blocks Over calls on Questionable or Rest/NIR WRs (Option 1, Lynold 2026-12-07)
  const ELIGIBLE_DEPTHS = ["WR1", "WR2"];
  const MIN_GAP = 10;
  const MAX_GAP = 30;
  const MIN_PRICE = -135;
  const MAX_PRICE = 150;
  const MIN_GAMES = 3;
  const MAX_OVER_WIND_MPH = 15;
  const MAX_PER_DAY = 5;
  const REST_RE = /\b(rest|resting|not injury related|load management|personal)\b/i;

  const RULE_SUMMARY = "WR1/WR2 only, 10-30 yd gap vs book line, priced -135 to +150, no Q/Rest or 15+ mph wind Overs, WR1 priority, up to 5/day, frozen at first kickoff";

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
   * Evaluate one NFL WR Receiving Yards candidate.
   * Accepts: { date, depth, projection, line, over_price, under_price, price, sidelined,
   *            games_played, wind_mph, blocks_wr_over, availability_flag, injury_status, injury_note }
   * Returns: { ok, side, gap, absGap, price, why }
   */
  function evaluate(c) {
    if (!c) return { ok: false, side: null, gap: null, absGap: 0, price: null, why: "missing candidate" };
    if (c.sidelined) return { ok: false, side: null, gap: null, absGap: 0, price: null, why: "sidelined" };
    const depth = String(c.depth || "").toUpperCase();
    if (!ELIGIBLE_DEPTHS.includes(depth)) {
      return { ok: false, side: null, gap: null, absGap: 0, price: null, why: `depth ${depth || "unknown"} (WR1/WR2 only)` };
    }
    const gp = c.games_played == null || c.games_played === "" ? null : Number(c.games_played);
    if (gp != null && Number.isFinite(gp) && gp > 0 && gp < MIN_GAMES) {
      return { ok: false, side: null, gap: null, absGap: 0, price: null, why: `only ${gp} GP (need ${MIN_GAMES}+)` };
    }
    const proj = Number(c.projection);
    const line = c.line == null || c.line === "" ? null : Number(c.line);
    if (!Number.isFinite(proj) || line == null || !Number.isFinite(line)) {
      return { ok: false, side: null, gap: null, absGap: 0, price: null, why: "no market line yet" };
    }
    const gap = Math.round((proj - line) * 10) / 10;
    const absGap = Math.round(Math.abs(gap) * 10) / 10;
    const side = gap > 0 ? "over" : gap < 0 ? "under" : null;
    if (!side || absGap < MIN_GAP) {
      return { ok: false, side, gap, absGap, price: null, why: `gap ${absGap} yds, under ${MIN_GAP} yd floor` };
    }
    if (absGap > MAX_GAP) {
      return { ok: false, side, gap, absGap, price: null, why: `gap ${absGap} yds, past ${MAX_GAP} yd trap cap` };
    }
    const rawPrice = c.price != null && c.price !== "" ? Number(c.price)
      : (side === "over" ? (c.over_price != null && c.over_price !== "" ? Number(c.over_price) : null)
        : (c.under_price != null && c.under_price !== "" ? Number(c.under_price) : null));
    if (rawPrice == null || !Number.isFinite(rawPrice)) {
      return { ok: false, side, gap, absGap, price: null, why: "no side price yet" };
    }
    if (rawPrice < MIN_PRICE) {
      return { ok: false, side, gap, absGap, price: rawPrice, why: `priced ${fmtPrice(rawPrice)}, past ${MIN_PRICE} cap` };
    }
    if (rawPrice > MAX_PRICE) {
      return { ok: false, side, gap, absGap, price: rawPrice, why: `priced ${fmtPrice(rawPrice)}, past +${MAX_PRICE} cap` };
    }
    const wind = c.wind_mph == null || c.wind_mph === "" ? null : Number(c.wind_mph);
    if (side === "over" && wind != null && Number.isFinite(wind) && wind >= MAX_OVER_WIND_MPH) {
      return { ok: false, side, gap, absGap, price: rawPrice, why: `high wind (${Math.round(wind)} mph) blocks Over` };
    }
    const dateStr = c.date ? String(c.date) : "";
    if (side === "over" && (!dateStr || dateStr >= AVAIL_GUARD_FROM)) {
      const flag = String(c.availability_flag || "").toLowerCase();
      const isQ = flag === "questionable" || /questionable/i.test(String(c.injury_status || ""));
      const isRest = flag === "rest" || REST_RE.test(String(c.injury_note || ""));
      if (c.blocks_wr_over || isQ || isRest) {
        const tag = isQ ? "Questionable" : isRest ? "Rest/NIR" : "Availability flag";
        return { ok: false, side, gap, absGap, price: rawPrice, why: `${tag} blocks Over call` };
      }
    }
    return { ok: true, side, gap, absGap, price: Math.round(rawPrice), why: "" };
  }

  /**
   * Select up to MAX_PER_DAY Official Calls from a list of WR Receiving Yards candidates.
   * Ranked WR1 ahead of WR2, then largest |gap|, then player name. One call per player.
   */
  function selectDay(candidates, maxCount, opts) {
    const cap = maxCount == null ? MAX_PER_DAY : maxCount;
    const passed = [];
    for (const c of candidates || []) {
      if (!(opts && opts.test) && c && c.date && String(c.date) > PUBLIC_UNTIL) continue; // no public receiving calls after the cutover (test leans pass opts.test)
      const ev = evaluate(c);
      if (!ev.ok) continue;
      passed.push({
        ...c,
        depth: String(c.depth || "").toUpperCase(),
        side: ev.side,
        gap: ev.gap,
        absGap: ev.absGap,
        price: ev.price
      });
    }
    passed.sort((a, b) => {
      const da = a.depth === "WR1" ? 0 : 1;
      const db = b.depth === "WR1" ? 0 : 1;
      if (da !== db) return da - db;
      if (b.absGap !== a.absGap) return b.absGap - a.absGap;
      return String(a.player || "").localeCompare(String(b.player || ""));
    });
    const seen = new Set(), out = [];
    for (const c of passed) {
      const key = String(c.player || "").toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(c);
      if (out.length >= cap) break;
    }
    return out;
  }

  const api = {
    OFFICIAL_FROM,
    PUBLIC_UNTIL,
    AVAIL_GUARD_FROM,
    ELIGIBLE_DEPTHS,
    MIN_GAP,
    MAX_GAP,
    MIN_PRICE,
    MAX_PRICE,
    MIN_GAMES,
    MAX_OVER_WIND_MPH,
    MAX_PER_DAY,
    RULE_SUMMARY,
    payout,
    fmtPrice,
    evaluate,
    selectDay
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else if (typeof window !== "undefined") window.NFL_REC_CALLS = api;
})();
