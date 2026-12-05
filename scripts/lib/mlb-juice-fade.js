/**
 * Leo MLB Heavy-Juice Fade Separate Tracker rules (SINGLE SOURCE OF TRUTH).
 * Offseason-ready for Opening Day 2027 (JUICE_FADE_FROM = "2027-03-25").
 *
 * Rules (identical across NFL, NBA, and MLB for cross-sport brand consistency):
 *   - Eligible markets: two-sided MLB pitcher strikeout & player props (default: PITCHER_STRIKEOUTS)
 *   - Active confirmed starter/player (!sidelined, >= 3 starts/games when available)
 *   - Heavy-juice trigger: one side priced <= -135 AND opposite side priced +100 to +250
 *   - Model agreement: Leo favors our plus-money fade side (model_p >= 50%) with >= +3% edge
 *     vs sportsbook implied probability
 *   - Excludes any (player, market) already locked as an Official Call
 *   - Capped at Top 3 plays per day, max 1 per player, ranked by model edge
 *   - Frozen before scheduled first pitch; flat 1u at locked market odds; starter scratch = void
 *   - Strictly SEPARATE from Official MLB Picks (50-graded-call bar before considering promotion).
 *
 * Sportsbook lines/prices are strictly for edge filtering and unit grading — never model inputs.
 */
(function () {
  "use strict";

  const JUICE_FADE_FROM = "2027-03-25";
  const ELIGIBLE_MARKETS = ["PITCHER_STRIKEOUTS"];
  const SD_BY_MARKET = {
    PITCHER_STRIKEOUTS: 1.9,
    BATTER_HITS: 0.9,
    BATTER_TOTAL_BASES: 1.5
  };

  const JUICE_HEAVY = -135;
  const JUICE_OPP_MIN = 100;
  const JUICE_OPP_MAX = 250;
  const JUICE_MIN_PROB = 0.50;
  const JUICE_MIN_EDGE = 0.03;
  const MIN_STARTS = 3;
  const MAX_PER_DAY = 3;

  const RULE_SUMMARY =
    "Opposite plus-money side (+100 to +250) when the other side is heavily juiced (-135+) and Leo favors our side (50%+ & +3% edge, up to 3/day, frozen before first pitch)";

  function normName(s) {
    return String(s || "").toLowerCase().replace(/[^a-z]/g, "").replace(/(jr|sr|ii|iii|iv|v)$/, "");
  }

  function impliedProb(am) {
    const v = Number(am);
    if (!Number.isFinite(v) || v === 0) return null;
    return v < 0 ? (-v) / (-v + 100) : 100 / (v + 100);
  }

  function payout(am) {
    const v = Number(am);
    if (!Number.isFinite(v) || v === 0) return null;
    return v > 0 ? v / 100 : 100 / (-v);
  }

  function probToAm(p) {
    const x = Math.max(0.01, Math.min(0.99, Number(p)));
    return x >= 0.5 ? Math.round(-100 * x / (1 - x)) : Math.round(100 * (1 - x) / x);
  }

  function fmtPrice(v) {
    if (v == null || !Number.isFinite(+v)) return "";
    return +v > 0 ? "+" + Math.round(+v) : String(Math.round(+v));
  }

  function erf(x) {
    const s = x < 0 ? -1 : 1;
    const a = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * a);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
    return s * y;
  }

  function normCdf(z) {
    return 0.5 * (1 + erf(z / Math.SQRT2));
  }

  /**
   * Evaluate one MLB two-sided prop candidate for Heavy-Juice Fade.
   * Accepts: { market, projection, line, over_price, under_price, sidelined, starts, games_played, sd }
   */
  function evaluateJuiceFade(c, opt) {
    const allowed = (opt && opt.eligibleMarkets) || ELIGIBLE_MARKETS;
    if (!c) return { ok: false, why: "missing candidate" };
    if (c.sidelined) return { ok: false, why: "scratched / sidelined" };
    const mk = String(c.market || "PITCHER_STRIKEOUTS");
    if (!allowed.includes(mk)) return { ok: false, why: `${mk} not eligible` };

    const gpRaw = c.starts != null ? c.starts : c.games_played;
    const gp = gpRaw == null || gpRaw === "" ? null : Number(gpRaw);
    if (gp != null && Number.isFinite(gp) && gp > 0 && gp < MIN_STARTS) {
      return { ok: false, why: `only ${gp} starts (need ${MIN_STARTS}+)` };
    }

    const proj = Number(c.projection);
    const line = c.line == null || c.line === "" ? null : Number(c.line);
    if (!Number.isFinite(proj) || line == null || !Number.isFinite(line)) {
      return { ok: false, why: "no market line yet" };
    }

    const overP = c.over_price == null || c.over_price === "" ? null : Number(c.over_price);
    const underP = c.under_price == null || c.under_price === "" ? null : Number(c.under_price);
    if (overP == null || underP == null || !Number.isFinite(overP) || !Number.isFinite(underP)) {
      return { ok: false, why: "need two-sided odds" };
    }

    let juicedSide, juicedPrice, side, price;
    if (overP <= JUICE_HEAVY && underP >= JUICE_OPP_MIN) {
      juicedSide = "over"; juicedPrice = Math.round(overP); side = "under"; price = Math.round(underP);
    } else if (underP <= JUICE_HEAVY && overP >= JUICE_OPP_MIN) {
      juicedSide = "under"; juicedPrice = Math.round(underP); side = "over"; price = Math.round(overP);
    } else {
      return { ok: false, why: `no ${JUICE_HEAVY} heavy juice vs +${JUICE_OPP_MIN} opposite` };
    }

    if (price > JUICE_OPP_MAX) {
      return { ok: false, side, price, juicedSide, juicedPrice, why: `priced ${fmtPrice(price)}, past +${JUICE_OPP_MAX} cap` };
    }

    const gap = Math.round((proj - line) * 100) / 100;
    const sd = Number(c.sd) > 0 ? Number(c.sd) : (SD_BY_MARKET[mk] || 1.9);
    const pOver = Math.max(0.02, Math.min(0.98, 1 - normCdf((line - proj) / sd)));
    const modelP = side === "over" ? pOver : (1 - pOver);

    if (modelP < JUICE_MIN_PROB) {
      return { ok: false, side, gap, price, juicedSide, juicedPrice, modelP, why: `Leo favors juiced side (${(modelP * 100).toFixed(1)}% < 50%)` };
    }

    const bookP = impliedProb(price);
    const edge = Math.round((modelP - bookP) * 10000) / 10000;
    if (edge < JUICE_MIN_EDGE) {
      return { ok: false, side, gap, price, juicedSide, juicedPrice, modelP, bookP, edge, why: `edge ${(edge * 100).toFixed(1)} pts under +${Math.round(JUICE_MIN_EDGE * 100)} pts` };
    }

    return {
      ok: true,
      side,
      juicedSide,
      juicedPrice,
      gap,
      proj: Math.round(proj * 100) / 100,
      line,
      price,
      modelP: Math.round(modelP * 1000) / 1000,
      bookP: Math.round(bookP * 1000) / 1000,
      fairAm: probToAm(modelP),
      edge,
      why: ""
    };
  }

  /**
   * Select up to MAX_PER_DAY MLB Heavy-Juice Fade plays (max 1 per player).
   */
  function selectJuiceFadeSlate(candidates, opt) {
    const cap = (opt && opt.maxCount != null) ? opt.maxCount : MAX_PER_DAY;
    const allowed = (opt && opt.eligibleMarkets) || ELIGIBLE_MARKETS;
    const excludeKeys = (opt && opt.excludeKeys) || new Set();
    const passed = [];

    for (const c of candidates || []) {
      const pKey = normName(c.player || c.pitcher);
      const mk = String(c.market || "PITCHER_STRIKEOUTS");
      if (excludeKeys.has(`${pKey}|${mk}`) || (c.game_pk && excludeKeys.has(`${c.game_pk}|${pKey}|${mk}`))) {
        continue;
      }
      const ev = evaluateJuiceFade(c, { eligibleMarkets: allowed });
      if (!ev.ok) continue;
      passed.push({
        date: c.date || "",
        game_pk: c.game_pk || "",
        matchup: c.matchup || "",
        first_pitch_utc: c.first_pitch_utc || "",
        player: c.player || c.pitcher || "",
        team: c.team || "",
        opponent: c.opponent || "",
        market: mk,
        side: ev.side,
        juiced_side: ev.juicedSide,
        juiced_price: ev.juicedPrice,
        line: ev.line,
        projection: ev.proj,
        gap: ev.gap,
        price: ev.price,
        model_p: ev.modelP,
        book_p: ev.bookP,
        fair_am: ev.fairAm,
        edge: ev.edge
      });
    }

    passed.sort((a, b) =>
      (b.edge - a.edge) ||
      (a.juiced_price - b.juiced_price) ||
      String(a.player).localeCompare(String(b.player))
    );

    const seen = new Set();
    const out = [];
    for (const c of passed) {
      const pk = normName(c.player);
      if (seen.has(pk)) continue;
      seen.add(pk);
      out.push(c);
      if (out.length >= cap) break;
    }
    return out;
  }

  const api = {
    JUICE_FADE_FROM,
    ELIGIBLE_MARKETS,
    SD_BY_MARKET,
    JUICE_HEAVY,
    JUICE_OPP_MIN,
    JUICE_OPP_MAX,
    JUICE_MIN_PROB,
    JUICE_MIN_EDGE,
    MIN_STARTS,
    MAX_PER_DAY,
    RULE_SUMMARY,
    normName,
    impliedProb,
    payout,
    probToAm,
    fmtPrice,
    normCdf,
    evaluateJuiceFade,
    selectJuiceFadeSlate
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else if (typeof window !== "undefined") window.MLB_JUICE_FADE = api;
})();
