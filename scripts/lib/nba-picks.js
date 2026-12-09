/**
 * Leo NBA picks and units (DEC-20261102-30). One rule book for the slate,
 * the grader, the pages and the email, in Node and the browser.
 *
 * Leo Pick: the team Leo gives 60% or more to win, when the DraftKings
 * moneyline on that team is better than -230 (Lynold's limit, same as NFL;
 * -230 or dearer is a PASS). Graded on the moneyline at the DraftKings price
 * stored at Leo's read of record (the last capture before tip): 1 unit, a win
 * pays 100/|price| for a favourite or price/100 for an underdog, a loss -1.
 *
 * Leans (Leo 4+ points off the spread) ENDED after the 2026-11-10 games
 * (LEANS_UNTIL; Lynold, 2026-11-11: 5-7 and -2.44 units, and past seasons
 * show a gap from the spread covers about 51 to 52%). Leans already on the
 * record stay there as history. They were graded in units too, at the
 * DraftKings spread price on Leo's side at the read of record; -110 is
 * assumed (price_source "assumed") where no spread price was stored.
 *
 * Backtest when the rule was set (scripts/train-nba.js walk-forward, 1,055
 * games 2025-26 + 2026-27, injury input = regulars who sat the previous
 * game): 60%+ priced better than -230 went 118-76 (60.8%), +3.4 units; all
 * 60%+ with no limit 531-172 (75.5%), -3.5 units. An early read: no edge yet.
 *
 * The line is never an input to Leo's numbers; the price only decides
 * whether a 60% call is tracked and how it is paid.
 */
(function () {
'use strict';

const PICK_P = 0.65, LEGACY_PICK_P = 0.60, RULE_V2_FROM = "2026-12-01", RULE_V3_FROM = "2026-12-03", RULE_LOTTO_FROM = "2026-12-04", RULE_LOTTO_UNTIL = "2026-12-08", RULE_V4_FROM = "2026-12-08";
const V3_MIN_EDGE = 0.03, V3_MIN_PRICE = -180, V3_MAX_PRICE = 180;
const V4_MIN_P = 0.65, V4_MIN_PRICE = -230, V4_MAX_PRICE = -115, V4_MIN_EDGE = -0.05, V4_MAX_EDGE = 0.07;
const STEAM_SPREAD_MAX = 1.5, STEAM_ML_MAX = 0.03, DTD_STAR_VAL = 6.0;
const PRICE_LIMIT = -230, LEGACY_PRICE_LIMIT = -230, NOV30_PRICE_LIMIT = -165, PRICE_LIMIT_FROM = "2026-11-30", TRACK_FROM = "2026-11-02", LEANS_UNTIL = "2026-11-10";
const isV4Rule = date => !date || String(date).slice(0, 10) >= RULE_V4_FROM;
const isV3Rule = date => {
  const d = date ? String(date).slice(0, 10) : "";
  return !d || (d >= RULE_V3_FROM && d < RULE_V4_FROM);
};
// Value Dog / Lotto retired after 2026-12-08 (Lynold Option A: 4-13, -7.10u live; contradicts Leo favorite)
const isLottoRule = date => {
  const d = date ? String(date).slice(0, 10) : "";
  return !!d && d >= RULE_LOTTO_FROM && d <= RULE_LOTTO_UNTIL;
};
const pickProbFor = date => {
  const d = date ? String(date).slice(0, 10) : "";
  if (d && d < RULE_V2_FROM) return LEGACY_PICK_P;
  return PICK_P;
};
const priceLimitFor = date => {
  const d = date ? String(date).slice(0, 10) : "";
  if (isV4Rule(d)) return V4_MIN_PRICE;
  if (isV3Rule(d)) return V3_MIN_PRICE;
  if (d >= PRICE_LIMIT_FROM && d < RULE_V2_FROM) return NOV30_PRICE_LIMIT;
  return PRICE_LIMIT;
};
const ruleSummaryFor = date => {
  const d = date ? String(date).slice(0, 10) : "";
  if (isV4Rule(d)) return `Leo ${Math.round(V4_MIN_P * 100)}%+ fav, ${V4_MIN_PRICE} to ${V4_MAX_PRICE}, edge cap +${Math.round(V4_MAX_EDGE * 100)}% + steam/DTD/ensemble guards (upsets show Spread + ML options)`;
  if (isLottoRule(d)) return `Leo >50% & +${Math.round(V3_MIN_EDGE * 100)}% edge vs market, ${V3_MIN_PRICE} to +${V3_MAX_PRICE} (≤50% dogs -> Lotto)`;
  if (isV3Rule(d)) return `+${Math.round(V3_MIN_EDGE * 100)}% edge vs market, ${V3_MIN_PRICE} to +${V3_MAX_PRICE} (favs & dogs)`;
  return `${Math.round(pickProbFor(d) * 100)}%+, better than ${priceLimitFor(d)}`;
};
/** Monday pause ran 2026-11-17 through 2026-11-30; lifted effective 2026-12-01 alongside the 65%+ bar. */
const NO_MONDAY_FROM = "2026-11-17", NO_MONDAY_UNTIL = "2026-11-30";
const noPickDay = date => {
  const d = date ? String(date).slice(0, 10) : "";
  return !!d && d >= NO_MONDAY_FROM && d <= NO_MONDAY_UNTIL && new Date(d + "T12:00:00Z").getUTCDay() === 1;
};
/** Leans were recorded for games through LEANS_UNTIL and not after. */
const leansOn = date => !!date && String(date).slice(0, 10) <= LEANS_UNTIL;
const num = v => v === "" || v == null || !Number.isFinite(+v) || +v === 0 ? null : +v;
const numZero = v => v === "" || v == null || !Number.isFinite(+v) ? null : +v;
const imp = p => p < 0 ? -p / (-p + 100) : 100 / (p + 100);
const fmtPrice = p => p == null ? "" : (p > 0 ? "+" : "") + p;
const fmtSpread = s => s == null ? "" : (s > 0 ? "+" : "") + s;

/** Units for one 1-unit bet: result "win" | "loss" | "push", American price. */
function payout(price) { return price < 0 ? 100 / -price : price / 100; }
function units(result, price) {
  if (price == null) return null;
  return result === "win" ? payout(price) : result === "loss" ? -1 : result === "push" ? 0 : null;
}

function v3Sides(x) {
  const ph = num(x && x.p_home), hml = num(x && x.home_ml), aml = num(x && x.away_ml);
  if (ph == null || hml == null || aml == null) return null;
  return [
    { side: "home", team: x.home, p: ph, price: hml, edge: ph - imp(hml) },
    { side: "away", team: x.away, p: 1 - ph, price: aml, edge: (1 - ph) - imp(aml) }
  ];
}

/**
 * Check adverse pre-tip line movement (Anti-Trap Steam Guard, RULE_V4_FROM):
 * returns { blocked, why, spreadMove, mlMove } when the market moved sharply
 * against Leo's side since open (>= 1.5 pts spread or >= 3.0% implied ML).
 */
function checkSteamAgainst(x, side) {
  if (!x || !side) return null;
  const openSp = numZero(x.open_home_spread), nowSp = numZero(x.home_spread);
  // Positive move = moved toward Leo's side; negative = moved against Leo's side
  const spMove = (openSp != null && nowSp != null) ? (side === "home" ? openSp - nowSp : nowSp - openSp) : null;
  const openMl = num(side === "home" ? x.open_home_ml : x.open_away_ml);
  const nowMl = num(side === "home" ? x.home_ml : x.away_ml);
  const mlMove = (openMl != null && nowMl != null) ? (imp(nowMl) - imp(openMl)) : null;
  if (spMove != null && spMove <= -STEAM_SPREAD_MAX) {
    const oSide = side === "home" ? openSp : -openSp, nSide = side === "home" ? nowSp : -nowSp;
    return { blocked: true, spreadMove: +spMove.toFixed(1), mlMove: mlMove != null ? +mlMove.toFixed(4) : null,
      why: `line steamed against Leo (${fmtSpread(oSide)} to ${fmtSpread(nSide)})` };
  }
  if (mlMove != null && mlMove <= -STEAM_ML_MAX) {
    return { blocked: true, spreadMove: spMove != null ? +spMove.toFixed(1) : null, mlMove: +mlMove.toFixed(4),
      why: `price steamed against Leo (${fmtPrice(openMl)} to ${fmtPrice(nowMl)})` };
  }
  return null;
}

/** Find key starters (value >= DTD_STAR_VAL) listed day-to-day / questionable / doubtful on a side. */
function findDtdStars(missingList) {
  if (!Array.isArray(missingList)) return [];
  return missingList
    .filter(p => p && p.weight > 0 && p.weight < 1 && Number(p.value) >= DTD_STAR_VAL)
    .map(p => ({ name: p.name, value: +Number(p.value).toFixed(1), status: p.status || "day-to-day" }));
}

/**
 * Separate Value Dog / Lotto tracker (effective 2026-12-04, Lynold):
 * Underdogs Leo rates <= 50% (including 50/50 toss-ups) that still beat
 * market vigged implied probability by >= +3.0% at +100 to +180. Tracked
 * separately like parlays and NEVER counted against Official Leo Picks.
 */
function lottoPick(x) {
  if (!isLottoRule(x && x.date) || noPickDay(x && x.date)) return null;
  const sides = v3Sides(x);
  if (!sides) return null;
  const dogs = sides
    .filter(s => s.p <= 0.5 && s.edge >= V3_MIN_EDGE && s.price >= 100 && s.price <= V3_MAX_PRICE)
    .sort((a, b) => b.edge - a.edge);
  if (!dogs.length) return null;
  return { ...dogs[0], ok: true, lotto: true, v3: true };
}

/**
 * Upset Play Options (Lynold, 2026-12-07):
 * Whenever Leo projects a market underdog to win outright (Leo p > 50% while
 * the market gives that team +points / +ML), show BOTH ways to play it:
 * taking the spread cushion (+pts) OR the outright upset ML (+price), or
 * splitting both. Never forces a naked ML-only Official Pick on an upset.
 */
function upsetPlay(g) {
  const L = (g && g.leo) || {}, mk = (g && g.market) || {};
  const ph = num(L.p_home);
  if (ph == null || ph === 0.5) return null;
  const side = ph > 0.5 ? "home" : "away";
  const team = g[side];
  const p = side === "home" ? ph : 1 - ph;
  const hSp = numZero(mk.home_spread);
  const spread = hSp != null ? (side === "home" ? hSp : -hSp) : null;
  const ml = num(side === "home" ? mk.home_ml : mk.away_ml);
  const spreadOdds = num(side === "home" ? mk.home_spread_odds : mk.away_spread_odds) ?? -110;
  const isMarketDog = (spread != null && spread >= 1.5) || (ml != null && ml >= 100);
  if (!isMarketDog) return null;
  const edge = ml != null ? +(p - imp(ml)).toFixed(4) : null;
  const spTxt = spread != null && spread > 0 ? `${team} +${spread} (${fmtPrice(spreadOdds)})` : "";
  const mlTxt = ml != null ? `${team} ML ${fmtPrice(ml)}` : "";
  const badge = `Upset Options: ${team}${spread != null && spread > 0 ? " +" + spread : ""}${ml != null ? " / ML " + fmtPrice(ml) : ""}`;
  const short = [spTxt, mlTxt].filter(Boolean).join(" or ");
  const pctTxt = Math.round(p * 100) + "%";
  const line = spTxt && mlTxt
    ? `Upset Play Options: Leo projects ${team} to win outright (${pctTxt}). Take the points ${spTxt} for the cushion, ${mlTxt} for the outright upset, or split both.`
    : spTxt
      ? `Upset Play Options: Leo projects ${team} to win outright (${pctTxt}). Take the points ${spTxt} for the spread cushion.`
      : `Upset Play Options: Leo projects ${team} to win outright (${pctTxt}) as a market underdog at ${mlTxt}.`;
  return {
    side, team, p: +p.toFixed(4), ml, spread, spread_odds: spreadOdds, edge,
    early: !!(L.pick && L.pick.early),
    badge, short, line
  };
}

/**
 * pick({ p_home, home_ml, away_ml, home, away, date, home_spread, open_home_spread,
 *        open_home_ml, open_away_ml, dtd_star, ens_p_home })
 *   - From 2026-12-08 (v4 Guardrailed High-Conviction Fav ML):
 *     Official Leo Pick requires a favorite Leo gives >= 65% to win, priced -230 to -115,
 *     with edge inside -5%..+7% (Max Disagreement Cap blocks > +7% traps), passing
 *     Anti-Trap Steam Guard, DTD Star Guard (value >= 6.0), and Ensemble Agreement Gate.
 *     Walk-forward 2025-26 live-like: 47-16 (74.6%, +8.09u, +12.8% ROI); 2026-27 live:
 *     14-7 (66.7%, +0.08u) vs -13.24u under the Dec 3-7 rule.
 *     Market underdogs Leo favors outright route to Upset Play Options (Spread + ML).
 *     <= 50% underdogs with +3% edge (+100..+180) still route to Value Dog / Lotto.
 *   - 2026-12-04..07 (v3 + Lotto split): historical graded picks untouched.
 *   - 2026-12-03 (v3 initial): historical graded picks untouched.
 *   - 2026-12-01..02 (v2): 65%+ win chance, price better than -230.
 *   - Prior to 2026-12-01 (v1): 60%+ win chance, price better than -230 (-165 on Nov 30).
 */
function pick(x) {
  const ph = num(x.p_home);
  if (ph == null) return null;
  if (isV4Rule(x.date)) {
    const sides = v3Sides(x);
    if (!sides) return null;
    const fav = sides.find(s => s.p > 0.5) || null;
    if (fav) {
      // Market underdog that Leo favors outright -> Upset Play Options (never naked ML-only Official Pick)
      if (fav.price >= 100) {
        return { ...fav, ok: false, upset: true, v4: true, why: "upset lean (see Spread + ML options)" };
      }
      if (fav.p < V4_MIN_P) {
        const lp = lottoPick(x);
        if (lp) return { ...lp, ok: false, lotto: true, why: "Value Dog / Lotto (Leo ≤50%, tracked separately)", v3: true };
        return Math.round(fav.p * 100) >= Math.round(V4_MIN_P * 100)
          ? { ...fav, ok: false, under: true, v4: true, why: `just under ${Math.round(V4_MIN_P * 100)}%` }
          : null;
      }
      if (fav.price < V4_MIN_PRICE) return { ...fav, ok: false, v4: true, why: `priced ${fmtPrice(fav.price)}, steeper than ${V4_MIN_PRICE}` };
      if (fav.price > V4_MAX_PRICE) return { ...fav, ok: false, v4: true, why: `priced ${fmtPrice(fav.price)}, outside ${V4_MIN_PRICE} to ${V4_MAX_PRICE}` };
      if (fav.edge > V4_MAX_EDGE) return { ...fav, ok: false, trap_edge: true, v4: true, why: `edge +${(fav.edge * 100).toFixed(1)}% exceeds +${Math.round(V4_MAX_EDGE * 100)}% trap cap` };
      if (fav.edge < V4_MIN_EDGE) return { ...fav, ok: false, v4: true, why: `price steeper than Leo (${(fav.edge * 100).toFixed(1)}% edge)` };
      const stm = checkSteamAgainst(x, fav.side);
      if (stm && stm.blocked) return { ...fav, ok: false, steam_guard: true, v4: true, why: stm.why };
      const dtd = Array.isArray(x.dtd_star) ? x.dtd_star : (x.dtd_star ? [x.dtd_star] : []);
      if (dtd.length) {
        const names = dtd.map(d => typeof d === "string" ? d : d.name).filter(Boolean).join(" and ");
        return { ...fav, ok: false, dtd_star: true, v4: true, why: `key starter day to day (${names || "injury report"})` };
      }
      const ensP = num(x.ens_p_home);
      if (ensP != null && (ensP > 0.5) !== (fav.side === "home")) {
        return { ...fav, ok: false, ens_disagree: true, v4: true, why: "ensemble disagrees on winner" };
      }
      if (noPickDay(x.date)) return { ...fav, ok: false, why: "no Leo Picks on Mondays", monday: true, v4: true };
      return { ...fav, ok: true, why: "", v4: true };
    }
    const lp = lottoPick(x);
    if (lp) return { ...lp, ok: false, lotto: true, why: "Value Dog / Lotto (Leo ≤50%, tracked separately)", v3: true };
    return null;
  }
  if (isV3Rule(x.date)) {
    const sides = v3Sides(x);
    if (!sides) return null;
    if (isLottoRule(x.date)) {
      const fav = sides.find(s => s.p > 0.5) || null;
      if (fav && fav.edge >= V3_MIN_EDGE && fav.price >= V3_MIN_PRICE && fav.price <= V3_MAX_PRICE) {
        if (noPickDay(x.date)) return { ...fav, ok: false, why: "no Leo Picks on Mondays", monday: true, v3: true };
        return { ...fav, ok: true, why: "", v3: true };
      }
      const lp = lottoPick(x);
      if (lp) return { ...lp, ok: false, lotto: true, why: "Value Dog / Lotto (Leo ≤50%, tracked separately)", v3: true };
      const best = fav || sides.slice().sort((a, b) => b.edge - a.edge)[0];
      if (best.edge < V3_MIN_EDGE) {
        return best.edge >= V3_MIN_EDGE - 0.01
          ? { ...best, ok: false, why: `edge +${(best.edge * 100).toFixed(1)}%, under +${Math.round(V3_MIN_EDGE * 100)}%`, under: true, v3: true }
          : null;
      }
      if (best.price < V3_MIN_PRICE) return { ...best, ok: false, why: `priced ${fmtPrice(best.price)}, steeper than ${V3_MIN_PRICE}`, v3: true };
      if (best.price > V3_MAX_PRICE) return { ...best, ok: false, why: `priced ${fmtPrice(best.price)}, longer than +${V3_MAX_PRICE}`, v3: true };
      return null;
    }
    const cands = sides.slice().sort((a, b) => b.edge - a.edge);
    const best = cands[0];
    if (best.edge < V3_MIN_EDGE) {
      return best.edge >= V3_MIN_EDGE - 0.01
        ? { ...best, ok: false, why: `edge +${(best.edge * 100).toFixed(1)}%, under +${Math.round(V3_MIN_EDGE * 100)}%`, under: true, v3: true }
        : null;
    }
    if (best.price < V3_MIN_PRICE) return { ...best, ok: false, why: `priced ${fmtPrice(best.price)}, steeper than ${V3_MIN_PRICE}`, v3: true };
    if (best.price > V3_MAX_PRICE) return { ...best, ok: false, why: `priced ${fmtPrice(best.price)}, longer than +${V3_MAX_PRICE}`, v3: true };
    if (noPickDay(x.date)) return { ...best, ok: false, why: "no Leo Picks on Mondays", monday: true, v3: true };
    return { ...best, ok: true, why: "", v3: true };
  }
  const minP = pickProbFor(x.date), barPct = Math.round(minP * 100);
  const side = ph >= 0.5 ? "home" : "away", p = side === "home" ? ph : 1 - ph;
  // Just under the bar (rounds to barPct% on the card): say so, with the exact chance (DEC-20261102-31).
  if (p < minP) return Math.round(p * 100) >= barPct
    ? { side, team: x[side], p, price: num(side === "home" ? x.home_ml : x.away_ml), ok: false, why: `just under ${barPct}%`, under: true } : null;
  const price = num(side === "home" ? x.home_ml : x.away_ml), team = x[side];
  const limit = priceLimitFor(x.date);
  if (price == null) return { side, team, p, price: null, ok: false, why: "no moneyline yet" };
  if (price <= limit) return { side, team, p, price, ok: false, why: `priced ${price}, ${limit} or dearer` };
  if (noPickDay(x.date)) return { side, team, p, price, ok: false, why: "no Leo Picks on Mondays", monday: true };
  return { side, team, p, price, ok: true, why: "" };
}

/** From a card game (g.leo, g.market). Wires open_market, DTD star list, and ensemble automatically. */
function pickForGame(g) {
  const L = g.leo || {}, mk = g.market || {}, om = mk.open_market || g.open_market || {};
  const ph = num(L.p_home);
  const side = ph != null ? (ph > 0.5 ? "home" : "away") : null;
  const dtdStar = side && L.missing ? findDtdStars(L.missing[side]) : [];
  const ensP = L.models && L.models.ensemble ? L.models.ensemble.p_home : null;
  return pick({
    p_home: L.p_home, home_ml: mk.home_ml, away_ml: mk.away_ml, home: g.home, away: g.away, date: g.date,
    home_spread: mk.home_spread,
    open_home_spread: om.home_spread, open_home_ml: om.home_ml, open_away_ml: om.away_ml,
    dtd_star: dtdStar, ens_p_home: ensP
  });
}

/** Value Dog / Lotto play from a card game, or null. */
function lottoForGame(g) {
  const L = g.leo || {}, mk = g.market || {};
  if (L.pick && L.pick.early) return null;
  if (L.pick && L.pick.lotto) return { ...L.pick, ok: true, lotto: true };
  return lottoPick({ p_home: L.p_home, home_ml: mk.home_ml, away_ml: mk.away_ml, home: g.home, away: g.away, date: g.date });
}

/** True when a game tips before 6:00 PM ET (afternoon/matinee slate, e.g. 1:00pm, 3:30pm, 5:00pm ET). */
function isEarlyTip(g) {
  const t = g && g.tip_utc ? Date.parse(g.tip_utc) : NaN;
  if (!Number.isFinite(t)) return false;
  try {
    const h = Number(new Date(t).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", hour12: false }));
    return Number.isFinite(h) && h < 18;
  } catch (e) { return false; }
}

/** Card words: { badge, line } or null. Uses the pick frozen on the card, else works it out. */
function pickText(g) {
  const pk = (g.leo && g.leo.pick !== undefined) ? g.leo.pick : pickForGame(g);
  const up = upsetPlay(g);
  if (!pk) {
    if (up && !up.early) return { ok: false, upset: true, badge: up.badge, line: up.line };
    return null;
  }
  if (pk.early) {
    const earlyTip = isEarlyTip(g);
    return {
      ok: false,
      badge: "",
      line: earlyTip
        ? "Early read: Leo's numbers can still move with the injury report. For afternoon tips, Leo Picks lock on the midday graded card before tipoff."
        : "Early read: Leo's numbers can still move with the injury report. Leo Picks come with the graded card, after the 5pm ET injury report on game day."
    };
  }
  const pct = Math.round(pk.p * 100) + "%";
  const v4 = pk.v4 || isV4Rule(g && g.date);
  const v3 = pk.v3 || isV3Rule(g && g.date);
  const edgeTxt = pk.edge != null ? `, ${pk.edge >= 0 ? "+" : ""}${(pk.edge * 100).toFixed(1)}% vs market` : "";
  const minP = pickProbFor(g && g.date), barPct = Math.round(minP * 100);
  const limit = priceLimitFor(g && g.date);
  if (pk.lotto) {
    const pTxt = (pk.p * 100).toFixed(1) + "%";
    const mkTxt = pk.price != null ? ` vs market ${(imp(pk.price) * 100).toFixed(1)}% implied` : "";
    const eTxt = pk.edge != null ? ` (+${(pk.edge * 100).toFixed(1)}% edge)` : "";
    return { ok: false, lotto: true, badge: `Lotto ${pk.team} ${fmtPrice(pk.price)}`,
      line: `Value Dog / Lotto (not a Leo Pick): ${pk.team} ${fmtPrice(pk.price)} (Leo ${pTxt}${mkTxt}${eTxt}). Tracked separately like parlays.` };
  }
  if (pk.upset && up) return { ok: false, upset: true, badge: up.badge, line: up.line };
  if (pk.monday) return { ok: false, badge: "", line: `No pick: Leo has ${pk.team} ${pct}, but Leo makes no picks on Mondays.` };
  if (pk.steam_guard) return { ok: false, badge: "", line: `Skipped by Steam Guard: Leo has ${pk.team} ${pct}, but ${pk.why}.` };
  if (pk.dtd_star) return { ok: false, badge: "", line: `Skipped by DTD Star Guard: Leo has ${pk.team} ${pct}, but ${pk.why}.` };
  if (pk.ens_disagree) return { ok: false, badge: "", line: `Skipped by Ensemble Gate: Leo has ${pk.team} ${pct}, but the ensemble disagrees on the winner.` };
  if (pk.trap_edge) return { ok: false, badge: "", line: `Skipped by Trap Cap: Leo has ${pk.team} ${pct} at ${fmtPrice(pk.price)}, but ${pk.why}.` };
  if (pk.gate) return { ok: false, badge: "", line: `No pick: Leo has ${pk.team} ${pct}, but ${String(pk.why || "").replace(/^pick safety gate: /, "")}, which Leo's number may not count. Leo skips it.` };
  if (pk.held) return { ok: false, badge: "", line: `No pick: Leo has ${pk.team} ${pct}, but it depends on ${pk.why.replace(/^(waiting on|too close to call: rested on) /, "")}. Too close to call, so Leo skips it.` };
  if (pk.ok) return { ok: true, badge: `Pick ${pk.team} ${fmtPrice(pk.price)}`,
    line: `Leo Pick: ${pk.team} to win at ${fmtPrice(pk.price)} (Leo ${pct}${edgeTxt}). Tracked in units, not a bet.` };
  if (v4) return { ok: false, badge: "", line: `No pick: ${pk.team} ${fmtPrice(pk.price)} (Leo ${pct}): ${pk.why || "outside the 65%+ favorite window"}.` };
  if (v3) return { ok: false, badge: "", line: `No pick: ${pk.team} ${fmtPrice(pk.price)} (Leo ${pct}): ${pk.why || "no +3% value edge"}.` };
  if (pk.under || pk.p < minP) return { ok: false, badge: "", line: `No pick: Leo has ${pk.team} ${(pk.p * 100).toFixed(1)}%, just under the ${barPct}% bar.` };
  return { ok: false, badge: "", line: `No pick: Leo has ${pk.team} ${pct}, but ${pk.price == null ? "there is no moneyline yet" : `the price is ${fmtPrice(pk.price)}, ${limit} or dearer`}.` };
}

/**
 * The Call box on cards and pages (replaces the Gap box, DEC-20261102-31):
 * { value, sub, on, lotto?, upset? } - what Leo is tracking on this game, or why nothing.
 */
function callBox(g) {
  const L = g.leo || {}, pk = (L.pick !== undefined) ? L.pick : pickForGame(g);
  const up = upsetPlay(g);
  const v4 = (pk && pk.v4) || isV4Rule(g && g.date);
  const v3 = (pk && pk.v3) || isV3Rule(g && g.date);
  const lottoRule = isLottoRule(g && g.date);
  const minP = pickProbFor(g && g.date), barPct = Math.round(minP * 100);
  const limit = priceLimitFor(g && g.date);
  if (pk && pk.ok) {
    const eSub = pk.edge != null ? `Leo ${Math.round(pk.p * 100)}% · ${pk.edge >= 0 ? "+" : ""}${(pk.edge * 100).toFixed(1)}% vs market` : "Leo Pick, to win";
    return { on: true, value: `${pk.team} ${fmtPrice(pk.price)}`, sub: eSub };
  }
  if (pk && pk.early) return { on: false, value: "Early read", sub: isEarlyTip(g) ? "Picks before afternoon tip" : "Picks after the 5pm ET report" };
  if (up && (!pk || pk.upset || !pk.lotto)) {
    const val = up.spread != null && up.spread > 0 ? `${up.team} +${up.spread} / ML ${fmtPrice(up.ml)}` : `${up.team} ML ${fmtPrice(up.ml)}`;
    return { on: false, upset: true, value: val, sub: `Upset options · Leo ${Math.round(up.p * 100)}%` };
  }
  if (pk && pk.lotto) {
    const eSub = pk.edge != null ? `+${(pk.edge * 100).toFixed(1)}% edge · tracked separately` : "Value Dog · tracked separately";
    return { on: false, lotto: true, value: `Lotto ${pk.team} ${fmtPrice(pk.price)}`, sub: eSub };
  }
  let why = v4 ? `Needs ${Math.round(V4_MIN_P * 100)}%+ fav (${V4_MIN_PRICE} to ${V4_MAX_PRICE})`
    : lottoRule ? "No +3% edge on Leo's winner (-180..+180)"
    : v3 ? "No +3% edge in -180..+180"
    : `Under ${barPct}%, close to the line`;
  if (pk && pk.steam_guard) why = "Skipped: Steam Guard";
  else if (pk && pk.dtd_star) why = "Skipped: DTD Star Guard";
  else if (pk && pk.ens_disagree) why = "Skipped: Ensemble split";
  else if (pk && pk.trap_edge) why = "Skipped: +7% Trap Cap";
  else if (pk && pk.gate) why = "Skipped: key player out";
  else if (pk && pk.held) why = "Skipped: too close to call";
  else if (pk && pk.monday) why = "No Leo Picks on Mondays";
  else if ((v4 || v3) && pk && pk.why) why = pk.why;
  else if (pk && (pk.under || pk.p < minP)) why = `${pk.team} ${(pk.p * 100).toFixed(1)}%, under ${barPct}%`;
  else if (pk && pk.price == null) why = "No moneyline yet";
  else if (pk) why = `${fmtPrice(pk.price)} is past ${limit}`;
  return { on: false, value: "No call", sub: why };
}

/**
 * Result of the Leo Pick for one game (DEC-20261102-33).
 *  res  = the graded row from results.json (pick_result, pick_units), or null
 *  live = { state, hs, as } from ESPN's scoreboard, or null
 * -> null (no pick), or { team, price, result: "win"|"loss"|null, units, graded }
 * A final that is not graded yet is worked out from the score and the price
 * frozen on the card (graded: false); the morning grade is the record.
 */
function settle(g, res, live) {
  const pk = (g.leo && g.leo.pick !== undefined) ? g.leo.pick : pickForGame(g);
  if (res && res.pick_result) return { team: res.pick_team, price: res.pick_price, result: res.pick_result, units: res.pick_units, graded: true };
  if (!pk || !pk.ok) return null;
  const fin = live && live.state === "post" && live.hs != null && live.as != null ? live
    : (g.completed && g.hs != null && g.as != null ? { hs: g.hs, as: g.as } : null);
  if (!fin) return { team: pk.team, price: pk.price, result: null, units: null, graded: false };
  const won = pk.side === "home" ? fin.hs > fin.as : fin.as > fin.hs;
  return { team: pk.team, price: pk.price, result: won ? "win" : "loss", units: +units(won ? "win" : "loss", pk.price).toFixed(2), graded: false };
}

/** DraftKings moneylines from one ESPN scoreboard competition (browser live fetch). */
function espnMoneyline(c) {
  const o = ((c && c.odds) || []).find(x => /draftkings/i.test((x.provider && x.provider.name) || "")) || ((c && c.odds) || [])[0];
  if (!o) return null;
  const ml = o.moneyline || {}, n = v => { const x = parseFloat(String(v == null ? "" : v).replace(/^\+/, "")); return Number.isFinite(x) ? x : null; };
  const pickOdds = s => s ? (n(s.current && s.current.odds) ?? n(s.close && s.close.odds)) : null;
  const home = pickOdds(ml.home) ?? n(o.homeTeamOdds && o.homeTeamOdds.moneyLine), away = pickOdds(ml.away) ?? n(o.awayTeamOdds && o.awayTeamOdds.moneyLine);
  return home == null && away == null ? null : { home_ml: home, away_ml: away };
}

/**
 * How the price on Leo's pick moved since Leo's read: { from, to, toward, text } or null.
 * toward = the market moved to Leo's side (the pick got more expensive). A benchmark, never an input.
 */
function priceMove(g, nowMl) {
  const pk = (g.leo && g.leo.pick !== undefined) ? g.leo.pick : pickForGame(g);
  if (!pk || !pk.ok || !nowMl) return null;
  const to = pk.side === "home" ? nowMl.home_ml : nowMl.away_ml;
  if (to == null || pk.price == null) return null;
  const d = imp(to) - imp(pk.price);
  const toward = d > 0.004 ? true : d < -0.004 ? false : null;
  return { from: pk.price, to, toward,
    text: `Price: ${fmtPrice(pk.price)} at Leo's read, ${fmtPrice(to)} now${toward === true ? " (moved toward Leo)" : toward === false ? " (moved against Leo)" : " (no real move)"}` };
}

const api = {
  PICK_P, LEGACY_PICK_P, RULE_V2_FROM, RULE_V3_FROM, RULE_LOTTO_FROM, RULE_LOTTO_UNTIL, RULE_V4_FROM,
  V3_MIN_EDGE, V3_MIN_PRICE, V3_MAX_PRICE,
  V4_MIN_P, V4_MIN_PRICE, V4_MAX_PRICE, V4_MIN_EDGE, V4_MAX_EDGE,
  STEAM_SPREAD_MAX, STEAM_ML_MAX, DTD_STAR_VAL,
  isV4Rule, isV3Rule, isLottoRule, pickProbFor, PRICE_LIMIT, LEGACY_PRICE_LIMIT, NOV30_PRICE_LIMIT, PRICE_LIMIT_FROM,
  priceLimitFor, ruleSummaryFor, TRACK_FROM, LEANS_UNTIL, NO_MONDAY_FROM, NO_MONDAY_UNTIL,
  noPickDay, leansOn, payout, units, pick, pickForGame, lottoPick, lottoForGame, upsetPlay,
  checkSteamAgainst, findDtdStars, fmtPrice, fmtSpread, isEarlyTip, pickText, callBox, settle, espnMoneyline, priceMove, imp
};
if (typeof module !== "undefined" && module.exports) module.exports = api;
else if (typeof window !== "undefined") window.NBA_PICKS = api;
})();
