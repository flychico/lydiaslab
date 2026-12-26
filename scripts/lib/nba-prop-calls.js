/**
 * Leo NBA Player Prop Official Call rules.
 * Single source of truth shared by scripts/build-nba-prop-picks.js,
 * scripts/build-nba-props-feed.js, and /nba/tools/player-props/.
 *
 * Official NBA Prop Call criteria (effective OFFICIAL_FROM = "2026-11-30"):
 *   - Eligible markets: Rebounds ("reb") first — already beating DraftKings MAE
 *     (2.03 vs 2.08) and +34% ROI in walk-forward/live checks. PTS/PRA stay
 *     research-only until MEDIAN_SCALE 0.97 confirms live MAE parity; AST stays research-only.
 *   - Minimum projection gap: REB >= 0.8 (PTS >= 1.5, PRA >= 2.0 when enabled)
 *   - Minimum model probability edge: >= +5.0 pts over DraftKings side implied probability
 *   - Price window: -135 to +250 (prevents heavy-vig bleed)
 *   - Sample & role floor: >= 5 games played, >= 20 projected minutes, not Out/DTD/Questionable
 *   - Anti-trap steam guard: skip if DraftKings line moved >= 1.5 pts against Leo's side
 *     (or if the player's PTS/PRA line moved >= 2.0 pts against the same direction)
 *   - Daily cap: Top 3 Official Calls per night (max 1 prop per player), ranked by model edge
 *
 * Sportsbook lines/odds are strictly for edge filtering and unit grading — never a model input.
 */
(function () {
  "use strict";

  const OFFICIAL_FROM = "2026-11-30";
  const PUBLIC_UNTIL = "2026-12-25"; // same date as LEANS_PUBLIC_UNTIL in scripts/lib/lean-cutover.js
  const MULTI_MARKET_FROM = "2026-12-01";
  const CANDIDATE_B_FROM = "2026-12-14"; // Monday rule window (Lynold 2026-12-11): UNDERs only + max edge +20% trap cap
  const STEPUP_GUARD_FROM = "2026-12-17"; // Lynold 2026-12-16 override: block UNDERs into heavy step-up usage spikes (45+ absent min or OUT creator/scorer)
  const ELIGIBLE_MARKETS = ["pts", "reb", "ast"];
  const LEGACY_MARKETS = ["reb"];
  const MIN_GAP = { pts: 2.0, reb: 0.8, ast: 0.8, pra: 2.5 };
  const SD_FALLBACK = { pts: 6.2, reb: 2.8, ast: 2.3, pra: 8.5 };
  const MIN_EDGE = 0.05;
  const MAX_EDGE_V2 = 0.20;
  const MIN_PRICE = -135;
  const MAX_PRICE = 250;
  const MIN_GAMES = 5;
  const MIN_MINUTES = 20;
  const STEAM_LIMIT = 1.5;
  const CROSS_STEAM_LIMIT = 2.0;
  const MAX_PER_DAY = 5;
  const LEGACY_MAX_PER_DAY = 3;

  const eligibleMarketsFor = date => (date && String(date).slice(0, 10) < MULTI_MARKET_FROM) ? LEGACY_MARKETS : ELIGIBLE_MARKETS;
  const maxPerDayFor = date => (date && String(date).slice(0, 10) < MULTI_MARKET_FROM) ? LEGACY_MAX_PER_DAY : MAX_PER_DAY;
  const isCandidateB = date => !!(date && String(date).slice(0, 10) >= CANDIDATE_B_FROM);
  const isStepUpGuard = date => !!(date && String(date).slice(0, 10) >= STEPUP_GUARD_FROM);

  const RULE_SUMMARY = "Points, Rebounds & Assists (UNDERs only, +5% to +20% edge, step-up Under guard from 2026-12-17), up to 5/night";

  // Heavy-Juice Fade separate tracker (effective 2026-12-05, Lynold 2026-12-04):
  // Opposite plus-money side (+100..+250) when the other side is heavily juiced (-135 or heavier)
  // AND Leo favors our side (model_p >= 50%) with >= +3% edge. Tracked separately from Official Calls.
  const JUICE_FADE_FROM = "2026-12-05";
  const JUICE_FADE_UNTIL = "2026-12-10";   // Paused starting 2026-12-11 (Lynold 2026-12-10, 5-10 -4.09u live); prior Dec 5-10 archive untouched
  const JUICE_HEAVY = -135;
  const JUICE_OPP_MIN = 100;
  const JUICE_OPP_MAX = 250;
  const JUICE_MIN_PROB = 0.50;
  const JUICE_MIN_EDGE = 0.03;
  const JUICE_MAX_PER_DAY = 3;
  const JUICE_RULE_SUMMARY = "Opposite side of -135+ juiced PTS/REB/AST props where Leo favors our plus-money side (50%+ & +3% edge, up to 3/night)";

  function erf(x) {
    const s = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
    return s * y;
  }

  function normCdf(z) {
    return 0.5 * (1 + erf(z / Math.SQRT2));
  }

  function impliedProb(am) {
    if (am == null || !Number.isFinite(+am) || +am === 0) return null;
    const v = +am;
    return v < 0 ? (-v) / (-v + 100) : 100 / (v + 100);
  }

  function probToAm(p) {
    if (!(p > 0 && p < 1)) return null;
    return p >= 0.5 ? Math.round(-100 * p / (1 - p)) : Math.round(100 * (1 - p) / p);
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

  function isInjuredStatus(status) {
    return /out|day-to-day|dtd|questionable|doubtful/i.test(String(status || ""));
  }

  /**
   * Evaluate one (player, market) prop.
   * player: { id, player, team, opp, game_id, tip_utc, status, minutes, games, markets }
   * mk: "reb" | "pts" | "pra" | "ast"
   * opt: { eligibleMarkets?: string[] }
   */
  function evaluate(player, mk, opt) {
    const allowed = (opt && opt.eligibleMarkets) || ELIGIBLE_MARKETS;
    if (!player || !player.markets || !player.markets[mk]) {
      return { ok: false, why: "missing market" };
    }
    if (!allowed.includes(mk)) {
      return { ok: false, why: `${mk.toUpperCase()} is research-only` };
    }
    if (isInjuredStatus(player.status)) {
      return { ok: false, why: `injury status (${player.status})` };
    }
    const games = Number(player.games || 0);
    if (games < MIN_GAMES) {
      return { ok: false, why: `only ${games} GP (need ${MIN_GAMES}+)` };
    }
    const minutes = Number(player.minutes || 0);
    if (minutes < MIN_MINUTES) {
      return { ok: false, why: `only ${minutes.toFixed(1)} proj min (need ${MIN_MINUTES}+)` };
    }
    const m = player.markets[mk];
    if (m.proj == null || m.line == null) {
      return { ok: false, why: "no DraftKings line" };
    }
    const proj = Number(m.proj), line = Number(m.line);
    const gap = Math.round((proj - line) * 100) / 100;
    const minGap = MIN_GAP[mk] || 1.0;
    if (Math.abs(gap) < minGap) {
      return { ok: false, gap, why: `gap ${Math.abs(gap).toFixed(1)} under ${minGap}` };
    }
    const side = gap >= 0 ? "over" : "under";
    const evalDate = (opt && opt.date) || (player && player.date) || null;
    const candidateB = isCandidateB(evalDate);
    if (candidateB && side !== "under") {
      return { ok: false, side, gap, why: "OVER blocked (Candidate B: UNDERs only from 2026-12-14)" };
    }
    if (side === "under" && isStepUpGuard(evalDate)) {
      const teamAbsMin = Number(player.team_absent_min || 0);
      if (teamAbsMin >= 45) {
        return { ok: false, side, gap, why: `UNDER blocked: team missing ${teamAbsMin} starter min (step-up risk)` };
      }
      if (mk === "ast" && player.out_creator && Number(m.season_avg || m.l10_avg || proj || 0) >= 2.5) {
        return { ok: false, side, gap, why: "UNDER blocked: lead creator OUT (guard AST step-up risk)" };
      }
      if (mk === "pts" && player.out_scorer && minutes >= 24) {
        return { ok: false, side, gap, why: "UNDER blocked: key scorer OUT (PTS usage step-up risk)" };
      }
      if (evalDate && String(evalDate).slice(0, 10) >= "2026-12-23" && mk === "reb" && player.out_rebounder && Number(m.season_avg || m.l10_avg || proj || 0) >= 4.0) {
        return { ok: false, side, gap, why: "UNDER blocked: key frontcourt rebounder OUT (REB step-up risk)" };
      }
    }
    const odds = side === "over" ? (m.over_odds ?? m.price_1) : (m.under_odds ?? m.price_2);
    if (odds == null || !Number.isFinite(Number(odds))) {
      return { ok: false, side, gap, why: "no side odds" };
    }
    const price = Number(odds);
    if (price < MIN_PRICE) {
      return { ok: false, side, gap, price, why: `priced ${fmtPrice(price)}, past ${MIN_PRICE} cap` };
    }
    if (price > MAX_PRICE) {
      return { ok: false, side, gap, price, why: `priced ${fmtPrice(price)}, past +${MAX_PRICE} cap` };
    }
    // Anti-trap steam guard (same market AND cross-market role-spike guard)
    const lm = m.line_move == null ? 0 : Number(m.line_move);
    if ((side === "under" && lm >= STEAM_LIMIT) || (side === "over" && lm <= -STEAM_LIMIT)) {
      return { ok: false, side, gap, price, steam_blocked: true, why: `line moved ${lm > 0 ? "+" : ""}${lm} against Leo` };
    }
    for (const other of ["pts", "pra"]) {
      const om = player.markets[other];
      if (!om || om.line_move == null) continue;
      const olm = Number(om.line_move);
      if ((side === "under" && olm >= CROSS_STEAM_LIMIT) || (side === "over" && olm <= -CROSS_STEAM_LIMIT)) {
        return { ok: false, side, gap, price, steam_blocked: true, why: `${other.toUpperCase()} steamed ${olm > 0 ? "+" : ""}${olm} against Leo` };
      }
    }
    const sd = Math.max(Number(m.sd) || SD_FALLBACK[mk], SD_FALLBACK[mk] * 0.55);
    const pOver = Math.max(0.02, Math.min(0.98, 1 - normCdf((line - proj) / sd)));
    const modelP = side === "over" ? pOver : (1 - pOver);
    const bookP = impliedProb(price);
    const edge = Math.round((modelP - bookP) * 10000) / 10000;
    if (edge < MIN_EDGE) {
      return { ok: false, side, gap, price, modelP, bookP, edge, why: `edge ${(edge * 100).toFixed(1)} pts under +${Math.round(MIN_EDGE * 100)} pts` };
    }
    if (candidateB && edge > MAX_EDGE_V2) {
      return { ok: false, side, gap, price, modelP, bookP, edge, why: `edge ${(edge * 100).toFixed(1)} pts past +${Math.round(MAX_EDGE_V2 * 100)} pts trap cap` };
    }
    return {
      ok: true,
      side,
      gap,
      proj,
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
   * Select up to MAX_PER_DAY Official Calls for one NBA slate (max 1 prop per player).
   */
  function selectSlate(players, opt) {
    const cap = (opt && opt.maxCount != null) ? opt.maxCount : MAX_PER_DAY;
    const allowed = (opt && opt.eligibleMarkets) || ELIGIBLE_MARKETS;
    const date = (opt && opt.date) || null;
    if (date && date > PUBLIC_UNTIL) return []; // no public prop calls after the cutover (scripts/lib/lean-cutover.js)
    const cands = [];
    for (const p of players || []) {
      for (const mk of allowed) {
        const ev = evaluate(p, mk, { eligibleMarkets: allowed, date });
        if (ev.ok) {
          cands.push({
            game_id: String(p.game_id),
            tip_utc: p.tip_utc || "",
            player_id: String(p.id),
            player: p.player,
            team: p.team,
            opp: p.opp,
            home: !!p.home,
            market: mk,
            side: ev.side,
            line: ev.line,
            proj: ev.proj,
            gap: ev.gap,
            price: ev.price,
            model_p: ev.modelP,
            book_p: ev.bookP,
            fair_am: ev.fairAm,
            edge: ev.edge,
            minutes: p.minutes,
            games: p.games
          });
        }
      }
    }
    cands.sort((a, b) =>
      (b.edge - a.edge) ||
      (Math.abs(b.gap) - Math.abs(a.gap)) ||
      String(a.player).localeCompare(String(b.player))
    );
    const seen = new Set();
    const out = [];
    for (const c of cands) {
      if (seen.has(c.player_id)) continue;
      seen.add(c.player_id);
      out.push(c);
      if (out.length >= cap) break;
    }
    return out;
  }

  /**
   * Evaluate one (player, market) prop for the separate Heavy-Juice Fade tracker.
   * Triggers when one side is heavily juiced (<= -135), the opposite side is plus-money
   * (+100 to +250), and Leo favors the opposite side (model_p >= 50%, edge >= +3%),
   * passing the same health, sample, and anti-trap steam guards.
   */
  function evaluateJuiceFade(player, mk, opt) {
    const allowed = (opt && opt.eligibleMarkets) || ELIGIBLE_MARKETS;
    if (!player || !player.markets || !player.markets[mk]) return { ok: false, why: "missing market" };
    if (!allowed.includes(mk)) return { ok: false, why: `${mk.toUpperCase()} not eligible` };
    if (isInjuredStatus(player.status)) return { ok: false, why: `injury status (${player.status})` };
    const games = Number(player.games || 0);
    if (games < MIN_GAMES) return { ok: false, why: `only ${games} GP (need ${MIN_GAMES}+)` };
    const minutes = Number(player.minutes || 0);
    if (minutes < MIN_MINUTES) return { ok: false, why: `only ${minutes.toFixed(1)} proj min (need ${MIN_MINUTES}+)` };
    const m = player.markets[mk];
    if (m.proj == null || m.line == null) return { ok: false, why: "no DraftKings line" };
    const oOver = m.over_odds ?? m.price_1;
    const oUnder = m.under_odds ?? m.price_2;
    if (oOver == null || oUnder == null || !Number.isFinite(Number(oOver)) || !Number.isFinite(Number(oUnder))) {
      return { ok: false, why: "need two-sided odds" };
    }
    const overP = Number(oOver), underP = Number(oUnder);
    let juicedSide, juicedPrice, side, price;
    if (overP <= JUICE_HEAVY && underP >= JUICE_OPP_MIN) {
      juicedSide = "over"; juicedPrice = overP; side = "under"; price = underP;
    } else if (underP <= JUICE_HEAVY && overP >= JUICE_OPP_MIN) {
      juicedSide = "under"; juicedPrice = underP; side = "over"; price = overP;
    } else {
      return { ok: false, why: `no ${JUICE_HEAVY} heavy juice vs +${JUICE_OPP_MIN} opposite` };
    }
    if (price > JUICE_OPP_MAX) {
      return { ok: false, side, price, juicedSide, juicedPrice, why: `priced ${fmtPrice(price)}, past +${JUICE_OPP_MAX} cap` };
    }
    // Same anti-trap steam guard
    const lm = m.line_move == null ? 0 : Number(m.line_move);
    if ((side === "under" && lm >= STEAM_LIMIT) || (side === "over" && lm <= -STEAM_LIMIT)) {
      return { ok: false, side, price, steam_blocked: true, why: `line moved ${lm > 0 ? "+" : ""}${lm} against Leo` };
    }
    for (const other of ["pts", "pra"]) {
      const om = player.markets[other];
      if (!om || om.line_move == null) continue;
      const olm = Number(om.line_move);
      if ((side === "under" && olm >= CROSS_STEAM_LIMIT) || (side === "over" && olm <= -CROSS_STEAM_LIMIT)) {
        return { ok: false, side, price, steam_blocked: true, why: `${other.toUpperCase()} steamed ${olm > 0 ? "+" : ""}${olm} against Leo` };
      }
    }
    const proj = Number(m.proj), line = Number(m.line);
    const gap = Math.round((proj - line) * 100) / 100;
    const sd = Math.max(Number(m.sd) || SD_FALLBACK[mk], SD_FALLBACK[mk] * 0.55);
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
      proj,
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
   * Select up to JUICE_MAX_PER_DAY Heavy-Juice Fade plays (max 1 per player,
   * excluding any player|market already locked as an Official Prop Call).
   */
  function selectJuiceFadeSlate(players, opt) {
    const cap = (opt && opt.maxCount != null) ? opt.maxCount : JUICE_MAX_PER_DAY;
    const allowed = (opt && opt.eligibleMarkets) || ELIGIBLE_MARKETS;
    const excludeKeys = (opt && opt.excludeKeys) || new Set();
    const cands = [];
    for (const p of players || []) {
      for (const mk of allowed) {
        if (excludeKeys.has(`${p.id}|${mk}`)) continue;
        const ev = evaluateJuiceFade(p, mk, { eligibleMarkets: allowed });
        if (ev.ok) {
          cands.push({
            game_id: String(p.game_id),
            tip_utc: p.tip_utc || "",
            player_id: String(p.id),
            player: p.player,
            team: p.team,
            opp: p.opp,
            home: !!p.home,
            market: mk,
            side: ev.side,
            juiced_side: ev.juicedSide,
            juiced_price: ev.juicedPrice,
            line: ev.line,
            proj: ev.proj,
            gap: ev.gap,
            price: ev.price,
            model_p: ev.modelP,
            book_p: ev.bookP,
            fair_am: ev.fairAm,
            edge: ev.edge,
            minutes: p.minutes,
            games: p.games
          });
        }
      }
    }
    cands.sort((a, b) =>
      (b.edge - a.edge) ||
      (a.juiced_price - b.juiced_price) ||
      String(a.player).localeCompare(String(b.player))
    );
    const seen = new Set();
    const out = [];
    for (const c of cands) {
      if (seen.has(c.player_id)) continue;
      seen.add(c.player_id);
      out.push(c);
      if (out.length >= cap) break;
    }
    return out;
  }

  const api = {
    OFFICIAL_FROM, MULTI_MARKET_FROM, CANDIDATE_B_FROM, ELIGIBLE_MARKETS, LEGACY_MARKETS, MIN_GAP, SD_FALLBACK,
    MIN_EDGE, MAX_EDGE_V2, MIN_PRICE, MAX_PRICE, MIN_GAMES, MIN_MINUTES,
    STEAM_LIMIT, CROSS_STEAM_LIMIT, MAX_PER_DAY, LEGACY_MAX_PER_DAY, RULE_SUMMARY,
    JUICE_FADE_FROM, JUICE_FADE_UNTIL, JUICE_HEAVY, JUICE_OPP_MIN, JUICE_OPP_MAX,
    JUICE_MIN_PROB, JUICE_MIN_EDGE, JUICE_MAX_PER_DAY, JUICE_RULE_SUMMARY,
    eligibleMarketsFor, maxPerDayFor, isCandidateB,
    normCdf, impliedProb, probToAm, payout, fmtPrice, isInjuredStatus,
    evaluate, selectSlate, evaluateJuiceFade, selectJuiceFadeSlate
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else if (typeof window !== "undefined") window.NBA_PROP_CALLS = api;
})();
