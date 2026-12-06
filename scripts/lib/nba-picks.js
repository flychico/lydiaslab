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

const PICK_P = 0.65, LEGACY_PICK_P = 0.60, RULE_V2_FROM = "2026-12-01", RULE_V3_FROM = "2026-12-03", RULE_LOTTO_FROM = "2026-12-04";
const V3_MIN_EDGE = 0.03, V3_MIN_PRICE = -180, V3_MAX_PRICE = 180;
const PRICE_LIMIT = -230, LEGACY_PRICE_LIMIT = -230, NOV30_PRICE_LIMIT = -165, PRICE_LIMIT_FROM = "2026-11-30", TRACK_FROM = "2026-11-02", LEANS_UNTIL = "2026-11-10";
const isV3Rule = date => !date || String(date).slice(0, 10) >= RULE_V3_FROM;
const isLottoRule = date => !date || String(date).slice(0, 10) >= RULE_LOTTO_FROM;
const pickProbFor = date => (date && String(date).slice(0, 10) < RULE_V2_FROM) ? LEGACY_PICK_P : PICK_P;
const priceLimitFor = date => {
  const d = date ? String(date).slice(0, 10) : "";
  if (isV3Rule(d)) return V3_MIN_PRICE;
  if (d >= PRICE_LIMIT_FROM && d < RULE_V2_FROM) return NOV30_PRICE_LIMIT;
  return PRICE_LIMIT;
};
const ruleSummaryFor = date => {
  const d = date ? String(date).slice(0, 10) : "";
  if (isLottoRule(d)) return `Leo >50% & +${Math.round(V3_MIN_EDGE * 100)}% edge vs DK, ${V3_MIN_PRICE} to +${V3_MAX_PRICE} (≤50% dogs → Lotto)`;
  if (isV3Rule(d)) return `+${Math.round(V3_MIN_EDGE * 100)}% edge vs DK, ${V3_MIN_PRICE} to +${V3_MAX_PRICE} (favs & dogs)`;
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
const imp = p => p < 0 ? -p / (-p + 100) : 100 / (p + 100);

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
 * Separate Value Dog / Lotto tracker (effective 2026-12-04, Lynold):
 * Underdogs Leo rates <= 50% (including 50/50 toss-ups) that still beat DraftKings
 * vigged implied probability by >= +3.0% at +100 to +180. Tracked separately like
 * parlays and NEVER counted against Official Leo Picks.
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
 * pick({ p_home, home_ml, away_ml, home, away, date })
 *   - From 2026-12-04 (v3 + Lotto split): Official Leo Pick requires Leo's actual
 *     projected winner (p > 0.50) with >= +3.0% edge over DK implied prob at -180..+180
 *     (favorites up to -180 or underdogs Leo favors outright). Underdogs where Leo has
 *     p <= 0.50 with >= +3.0% edge at +100..+180 return { ok: false, lotto: true } and
 *     are tracked separately as Value Dog / Lotto plays.
 *   - 2026-12-03 (v3 initial): checks both sides (>= +3.0% edge, -180..+180).
 *   - 2026-12-01..02 (v2): 65%+ win chance, price better than -230.
 *   - Prior to 2026-12-01 (v1): 60%+ win chance, price better than -230 (-165 on Nov 30).
 */
function pick(x) {
  const ph = num(x.p_home);
  if (ph == null) return null;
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

/** From a card game (g.leo, g.market). */
function pickForGame(g) {
  const L = g.leo || {}, mk = g.market || {};
  return pick({ p_home: L.p_home, home_ml: mk.home_ml, away_ml: mk.away_ml, home: g.home, away: g.away, date: g.date });
}

/** Value Dog / Lotto play from a card game, or null. */
function lottoForGame(g) {
  const L = g.leo || {}, mk = g.market || {};
  if (L.pick && L.pick.early) return null;
  if (L.pick && L.pick.lotto) return { ...L.pick, ok: true, lotto: true };
  return lottoPick({ p_home: L.p_home, home_ml: mk.home_ml, away_ml: mk.away_ml, home: g.home, away: g.away, date: g.date });
}

const fmtPrice = p => p == null ? "" : (p > 0 ? "+" : "") + p;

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
  if (!pk) return null;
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
  const v3 = pk.v3 || isV3Rule(g && g.date);
  const edgeTxt = pk.edge != null ? `, +${(pk.edge * 100).toFixed(1)}% edge vs market` : "";
  const minP = pickProbFor(g && g.date), barPct = Math.round(minP * 100);
  const limit = priceLimitFor(g && g.date);
  if (pk.lotto) {
    const pTxt = (pk.p * 100).toFixed(1) + "%";
    const dkTxt = pk.price != null ? ` vs market ${(imp(pk.price) * 100).toFixed(1)}% implied` : "";
    const eTxt = pk.edge != null ? ` (+${(pk.edge * 100).toFixed(1)}% edge)` : "";
    return { ok: false, lotto: true, badge: `Lotto ${pk.team} ${fmtPrice(pk.price)}`,
      line: `Value Dog / Lotto (not a Leo Pick): ${pk.team} ${fmtPrice(pk.price)} — Leo ${pTxt}${dkTxt}${eTxt}. Tracked separately like parlays.` };
  }
  if (pk.monday) return { ok: false, badge: "", line: `No pick: Leo has ${pk.team} ${pct}, but Leo makes no picks on Mondays.` };
  if (pk.gate) return { ok: false, badge: "", line: `No pick: Leo has ${pk.team} ${pct}, but ${String(pk.why || "").replace(/^pick safety gate: /, "")}, which Leo's number may not count. Leo skips it.` };
  if (pk.held) return { ok: false, badge: "", line: `No pick: Leo has ${pk.team} ${pct}, but it depends on ${pk.why.replace(/^(waiting on|too close to call: rested on) /, "")}. Too close to call, so Leo skips it.` };
  if (pk.ok) return { ok: true, badge: `Pick ${pk.team} ${fmtPrice(pk.price)}`,
    line: `Leo Pick: ${pk.team} to win at ${fmtPrice(pk.price)} (Leo ${pct}${edgeTxt}). Tracked in units, not a bet.` };
  if (v3) return { ok: false, badge: "", line: `No pick: ${pk.team} ${fmtPrice(pk.price)} (Leo ${pct}) — ${pk.why || "no +3% value edge"}.` };
  if (pk.under || pk.p < minP) return { ok: false, badge: "", line: `No pick: Leo has ${pk.team} ${(pk.p * 100).toFixed(1)}%, just under the ${barPct}% bar.` };
  return { ok: false, badge: "", line: `No pick: Leo has ${pk.team} ${pct}, but ${pk.price == null ? "there is no moneyline yet" : `the price is ${fmtPrice(pk.price)}, ${limit} or dearer`}.` };
}

/**
 * The Call box on cards and pages (replaces the Gap box, DEC-20261102-31):
 * { value, sub, on, lotto? } - what Leo is tracking on this game, or why nothing.
 */
function callBox(g) {
  const L = g.leo || {}, pk = (L.pick !== undefined) ? L.pick : pickForGame(g);
  const v3 = (pk && pk.v3) || isV3Rule(g && g.date);
  const lottoRule = isLottoRule(g && g.date);
  const minP = pickProbFor(g && g.date), barPct = Math.round(minP * 100);
  const limit = priceLimitFor(g && g.date);
  if (pk && pk.ok) {
    const eSub = pk.edge != null ? `+${(pk.edge * 100).toFixed(1)}% edge vs market` : "Leo Pick, to win";
    return { on: true, value: `${pk.team} ${fmtPrice(pk.price)}`, sub: eSub };
  }
  if (pk && pk.lotto) {
    const eSub = pk.edge != null ? `+${(pk.edge * 100).toFixed(1)}% edge · tracked separately` : "Value Dog · tracked separately";
    return { on: false, lotto: true, value: `Lotto ${pk.team} ${fmtPrice(pk.price)}`, sub: eSub };
  }
  let why = lottoRule ? "No +3% edge on Leo's winner (-180..+180)" : v3 ? "No +3% edge in -180..+180" : `Under ${barPct}%, close to the line`;
  if (pk && pk.early) return { on: false, value: "Early read", sub: isEarlyTip(g) ? "Picks before afternoon tip" : "Picks after the 5pm ET report" };
  if (pk && pk.gate) why = "Skipped: key player out";
  else if (pk && pk.held) why = "Skipped: too close to call";
  else if (pk && pk.monday) why = "No Leo Picks on Mondays";
  else if (v3 && pk && pk.why) why = pk.why;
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
  PICK_P, LEGACY_PICK_P, RULE_V2_FROM, RULE_V3_FROM, RULE_LOTTO_FROM, V3_MIN_EDGE, V3_MIN_PRICE, V3_MAX_PRICE,
  isV3Rule, isLottoRule, pickProbFor, PRICE_LIMIT, LEGACY_PRICE_LIMIT, NOV30_PRICE_LIMIT, PRICE_LIMIT_FROM,
  priceLimitFor, ruleSummaryFor, TRACK_FROM, LEANS_UNTIL, NO_MONDAY_FROM, NO_MONDAY_UNTIL,
  noPickDay, leansOn, payout, units, pick, pickForGame, lottoPick, lottoForGame, fmtPrice, pickText, callBox, settle, espnMoneyline, priceMove, imp
};
if (typeof module !== "undefined" && module.exports) module.exports = api;
else if (typeof window !== "undefined") window.NBA_PICKS = api;
})();
