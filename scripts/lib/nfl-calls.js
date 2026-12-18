/**
 * Leo NFL calls: one rule book for every page, email and the grader
 * (DEC-20261102-01). Each game gets exactly three verdicts, each a call or
 * PASS, and only calls are graded:
 *
 *   Moneyline  a team Leo gives MORE than 60%, priced better than -230.
 *              -230 or more expensive is a PASS (Lynold: too much at stake).
 *   Spread     From the Nov 22 slate (DEC-20261120-02): Leo's margin
 *              (leo-nflmargin-v2) 1.5+ points off the line, and only on the
 *              team Leo's win chance favours; otherwise PASS. Before Nov 22:
 *              1.0+ point off the line on the side the v1 margin favours,
 *              PASS when the margin and the win chance picked different winners.
 *   Total      INFORMATION ONLY from 2026-11-19 (DEC-20261119-01, Lynold):
 *              no backtest edge (sides about 50% at every gap), so Leo's
 *              projected total is shown but never called or graded, and the
 *              total record left the site (discontinued calls leave with their
 *              record). Before: 1.5 to 7 points off the line, Over or Under.
 *              Set TOTAL_CALLS true again only after a new totals model
 *              passes a walk-forward backtest and Lynold says yes.
 *
 * Inputs are the frozen pre-kickoff read (prediction-history.csv or a
 * picks-<date>.json row): away, home, pick, model_prob, price, exp_margin
 * (or proj_spread), spread_line (home side, positive = home favoured),
 * proj_total, total_line. Nothing here reads the line into a projection;
 * the line only decides whether Leo's own number is far enough from it.
 *
 * In force from the 2026-11-02 slate (Monday night; first set for Nov 5). Earlier slates keep the rules they
 * were graded under.
 *
 * Pure. Works in Node and the browser (window.NFL_CALLS).
 */
(function () {
'use strict';

const RULES = {
  FROM: "2026-11-02",      // moved up from Nov 5 so Monday night uses the calls (Lynold, Nov 2)
  ML_MIN_PROB: 0.60,       // strictly above
  ML_PRICE_LIMIT: -230,    // -230 and more expensive: PASS
  SPREAD_FLOOR: 1.0,
  // From the Nov 22 slate (DEC-20261120-02, leo-nflmargin-v2): 1.5+ points off the line,
  // and the call must be on the team Leo's win chance favours (the backtested rule).
  SPREAD_V2_FROM: "2026-11-22",
  SPREAD_V2_FLOOR: 1.5,
  // From the 2026-11-25 games (Week 12; DEC-20261120-09, live on Lynold's "Go live this Tuesday", Nov 22):
  // the spread call is made once, from the first read on or after the week's Tuesday, and graded at that
  // read's line. Rows carry it as spread_lock_* fields (scripts/lib/nfl-spread-lock.js).
  SPREAD_LOCK_FROM: "2026-11-25",
  // From Week 13 (games from 2026-12-03; Lynold, 2026-11-26, DEC-20261126-11: "Switch to agreement now"):
  // a spread call when Leo's margin is within 1 point of the line, on Leo's side of it (exactly on the line:
  // the team his win chance favours). 1 point or more off the line is no call. Still made from Tuesday's read.
  SPREAD_AGREE_FROM: "2026-12-03",
  SPREAD_AGREE_MAX: 1.0,
  // From the 2026-12-19 games (Lynold, 2026-12-17 10:54pm, "change it now", live without a backtest): Leo past the
  // line on the market favorite's side is a spread call too (49ers by 13.2 against 10.5 = 49ers to cover).
  SPREAD_PAST_FROM: "2026-12-19",
  // From Week 13 Sunday (2026-12-06; Lynold 2026-12-03): head referee tendency (rolling 4-season true-home ATS,
  // n >= 20, >=55% home lean / <=45% away lean, neutral on neutral sites; zero lines inside the model).
  // Walk-forward 2023-2026: vetoing headwinds + lowering ML bar to >56% on tailwinds lifted ML +5.08u -> +13.30u
  // (61.9% -> 64.5%) and Agree Spread +6.00u -> +13.09u. Prior dates untouched.
  REF_RULE_FROM: "2026-12-06",
  REF_ML_TAILWIND_PROB: 0.56,
  TOTAL_FLOOR: 1.5,
  TOTAL_CAP: 7.0,
  TOTAL_CALLS: false       // DEC-20261119-01: totals are information only
};
// The graded public markets. Every page, email, post and record loops over this.
const MARKETS = RULES.TOTAL_CALLS ? ["ml", "spread", "total"] : ["ml", "spread"];

const num = v => { const x = typeof v === "number" ? v : parseFloat(v); return Number.isFinite(x) ? x : null; };
const r1 = x => Math.round(x * 10) / 10;
const am = v => v == null ? "" : (v > 0 ? "+" : "") + v;
const teamLine = (team, home, homeLine) => {
  // homeLine: home favoured by homeLine. The home team's number is -homeLine.
  const v = team === home ? -homeLine : homeLine;
  return v === 0 ? "PK" : (v > 0 ? "+" : "") + r1(v);
};

function refAlignment(g, sideTeam) {
  if (!g || !sideTeam || String(g.date || "") < RULES.REF_RULE_FROM) return "neutral";
  const lean = String(g.ref_lean || "").toLowerCase();
  if (lean !== "home" && lean !== "away") return "neutral";
  return (lean === "home") === (sideTeam === g.home) ? "tailwind" : "headwind";
}

function refTag(g) {
  const name = g.referee || "assigned ref";
  const pct = num(g.ref_home_ats_pct);
  const rec = g.ref_home_ats ? `${g.ref_home_ats}` : "";
  if (rec && pct != null) return `${name}, ${rec} (${r1(pct * 100)}% home ATS)`;
  if (pct != null) return `${name}, ${r1(pct * 100)}% home ATS`;
  return name;
}

function refFavorSide(g) {
  const lean = String((g && g.ref_lean) || "").toLowerCase();
  if (lean === "home") return { full: "Ref favors Home team", short: "Ref favors Home" };
  if (lean === "away") return { full: "Ref favors Away team", short: "Ref favors Away" };
  return { full: "Ref neutral", short: "ref neutral" };
}

function calls(g) {
  const away = g.away, home = g.home;
  const prob = num(g.model_prob), price = num(g.price);
  const margin = num(g.exp_margin != null && g.exp_margin !== "" ? g.exp_margin : g.proj_spread);
  const sLine = num(g.spread_line), proj = num(g.proj_total), tLine = num(g.total_line);
  const out = {};
  const rf = refFavorSide(g);

  // ---- moneyline ----------------------------------------------------------
  const mlRef = refAlignment(g, g.pick);
  const mlMin = mlRef === "tailwind" ? RULES.REF_ML_TAILWIND_PROB : RULES.ML_MIN_PROB;
  if (prob == null || !g.pick) out.ml = { call: null, pass: "No read yet" };
  else if (mlRef === "headwind") out.ml = { call: null, team: g.pick, prob, price, ref_alignment: "headwind", pass: `${g.pick} ${Math.round(prob * 100)}%, blocked: ${rf.full} (${refTag(g)})`, short: rf.short };
  else if (!(prob > mlMin)) out.ml = { call: null, team: g.pick, prob, price, ref_alignment: mlRef, pass: `${g.pick} ${Math.round(prob * 100) >= Math.round(mlMin * 100) ? (prob * 100).toFixed(1) : Math.round(prob * 100)}%, under ${Math.round(mlMin * 100)}%`, short: `under ${Math.round(mlMin * 100)}%` };
  else if (price == null) out.ml = { call: null, team: g.pick, prob, price, ref_alignment: mlRef, pass: `${g.pick} ${Math.round(prob * 100)}%, no price yet`, short: "no price yet" };
  else if (price <= RULES.ML_PRICE_LIMIT) out.ml = { call: null, team: g.pick, prob, price, ref_alignment: mlRef, pass: `${g.pick} ${am(price)}, too expensive (limit -230)`, short: `${g.pick} ${am(price)}, past -230` };
  else out.ml = { call: g.pick, team: g.pick, prob, price, ref_alignment: mlRef, ref_boosted: mlRef === "tailwind" && !(prob > RULES.ML_MIN_PROB), label: `${g.pick} ${am(price)}` };

  // ---- spread ---------------------------------------------------------------
  const lockOn = !g._plain && String(g.date || "") >= RULES.SPREAD_LOCK_FROM;   // _plain: the rule itself, for the Tuesday lock
  const lst = g.spread_lock_status || (g.spread_lock && g.spread_lock.status) || "";
  if (lockOn) {
    const lLine = num(g.spread_lock_line), lSide = g.spread_lock_side || null;
    const gapNow = margin != null && lLine != null ? r1(margin - lLine) : null;
    if (lst === "locked" && lSide && lLine != null) {
      const spRef = refAlignment(g, lSide);
      if (spRef === "headwind")
        out.spread = { call: null, gap: gapNow, ref_alignment: "headwind", pass: `Tuesday's spread call blocked: ${rf.full} (${refTag(g)})`, short: rf.short };
      else
        out.spread = { call: lSide, gap: gapNow, line: teamLine(lSide, home, lLine), lineValue: lLine, locked: true, lockedAt: g.spread_lock_at || null, ref_alignment: spRef,
          label: `${lSide} ${teamLine(lSide, home, lLine)}` };
    }
    else if (lst === "removed") out.spread = { call: null, gap: gapNow, pass: `Tuesday's spread call removed before kickoff: ${g.spread_lock_reason || "injury change"}`, short: /referee|ref favors/i.test(g.spread_lock_reason || "") ? rf.short : "removed before kickoff" };
    else if (lst === "none") out.spread = { call: null, gap: gapNow, pass: `No spread call from Tuesday's read: ${g.spread_lock_reason || "no edge"}`, short: g.spread_lock_reason || "no Tuesday call" };
    else out.spread = { call: null, gap: margin != null && sLine != null ? r1(margin - sLine) : null, pass: "The spread call is made from Tuesday's read", short: "call comes Tuesday" };
  }
  else if (margin == null || sLine == null) out.spread = { call: null, pass: "No line yet" };
  else {
    const gap = margin - sLine;
    const side = gap > 0 ? home : away;
    const marginWinner = margin > 0 ? home : margin < 0 ? away : null;
    const v2 = String(g.date || "") >= RULES.SPREAD_V2_FROM;
    const agree = String(g.date || "") >= RULES.SPREAD_AGREE_FROM;
    if (agree) {
      const aside = gap > 0 ? home : gap < 0 ? away : (g.pick || (margin >= 0 ? home : away));
      const spRef = refAlignment(g, aside);
      const favSide = sLine > 0 ? home : sLine < 0 ? away : null;
      const pastSameSide = String(g.date || "") >= RULES.SPREAD_PAST_FROM && favSide && aside === favSide && marginWinner === favSide;
      if (Math.abs(gap) >= RULES.SPREAD_AGREE_MAX && pastSameSide && spRef !== "headwind")
        out.spread = { call: aside, gap: r1(gap), line: teamLine(aside, home, sLine), ref_alignment: spRef, past_line: true, label: `${aside} ${teamLine(aside, home, sLine)}` };
      else if (Math.abs(gap) >= RULES.SPREAD_AGREE_MAX) out.spread = { call: null, gap: r1(gap), pass: `Leo ${r1(Math.abs(gap))} points off the line; spread calls need Leo within ${RULES.SPREAD_AGREE_MAX} point of it`, short: "too far from the line" };
      else if (spRef === "headwind") out.spread = { call: null, gap: r1(gap), ref_alignment: "headwind", pass: `${aside} blocked: ${rf.full} (${refTag(g)})`, short: rf.short };
      else out.spread = { call: aside, gap: r1(gap), line: teamLine(aside, home, sLine), ref_alignment: spRef, label: `${aside} ${teamLine(aside, home, sLine)}` };
    }
    else if (v2) {
      if (Math.abs(gap) < RULES.SPREAD_V2_FLOOR) out.spread = { call: null, gap: r1(gap), pass: `Leo within ${RULES.SPREAD_V2_FLOOR} points of the line`, short: "too close to the line" };
      else if (g.pick && side !== g.pick) out.spread = { call: null, gap: r1(gap), pass: `Leo's margin points to ${side}, his win chance to ${g.pick}`, short: "models disagree" };
      else out.spread = { call: side, gap: r1(gap), line: teamLine(side, home, sLine), label: `${side} ${teamLine(side, home, sLine)}` };
    }
    else if (Math.abs(gap) < RULES.SPREAD_FLOOR) out.spread = { call: null, gap: r1(gap), pass: `Leo within ${RULES.SPREAD_FLOOR} point of the line`, short: "too close to the line" };
    else if (g.pick && marginWinner && marginWinner !== g.pick) out.spread = { call: null, gap: r1(gap), pass: `Leo's models disagree on the winner`, short: "models disagree" };
    else out.spread = { call: side, gap: r1(gap), line: teamLine(side, home, sLine), label: `${side} ${teamLine(side, home, sLine)}` };
  }

  // ---- total ----------------------------------------------------------------
  if (!RULES.TOTAL_CALLS) out.total = { call: null, info: true, proj, line: tLine, gap: proj != null && tLine != null ? r1(proj - tLine) : null,
    pass: "Leo's total is shown for information, not called", short: "information only" };
  else if (proj == null || tLine == null) out.total = { call: null, pass: "No line yet" };
  else {
    const gap = proj - tLine;
    if (Math.abs(gap) < RULES.TOTAL_FLOOR) out.total = { call: null, gap: r1(gap), pass: `Leo within ${RULES.TOTAL_FLOOR} points of the line`, short: "too close to the line" };
    else if (Math.abs(gap) > RULES.TOTAL_CAP) out.total = { call: null, gap: r1(gap), pass: `Leo ${r1(Math.abs(gap))} off the line, too far to trust`, short: "too far off to trust" };
    else { const side = gap > 0 ? "Over" : "Under"; out.total = { call: side, gap: r1(gap), line: tLine, label: `${side} ${tLine}` }; }
  }
  // A call Lynold added by hand before kickoff (data/nfl/manual-calls.json, DEC-20261126-10), attached to the
  // row as manual_spread by attachManual(). Only where the rule made no spread call; graded at its own line.
  const ms = g.manual_spread;
  if (ms && ms.side && !(out.spread && out.spread.call)) {
    const own = num(ms.line), homeLine = ms.side === home ? -own : own;
    out.spread = { call: ms.side, manual: true, gap: out.spread && out.spread.gap, lineValue: homeLine, line: teamLine(ms.side, home, homeLine),
      label: `${ms.side} ${teamLine(ms.side, home, homeLine)}`, rule_pass: out.spread ? (out.spread.short || out.spread.pass || "") : "" };
  }
  out.count = [out.ml, out.spread, out.total].filter(c => c.call).length;
  return out;
}

/** Grade one call against the final. Returns "W", "L", "P" or "". */
function grade(c, g, final) {
  const hs = num(final.home_score), as = num(final.away_score);
  if (hs == null || as == null) return "";
  if (c === "ml") { const x = calls(g).ml; if (!x.call) return ""; return hs === as ? "P" : ((hs > as ? g.home : g.away) === x.call ? "W" : "L"); }
  if (c === "spread") { const x = calls(g).spread; if (!x.call) return ""; const m = hs - as, l = x.lineValue != null ? x.lineValue : num(g.spread_line); return m === l ? "P" : ((x.call === g.home) === (m > l) ? "W" : "L"); }
  if (c === "total") { const x = calls(g).total; if (!x.call) return ""; const t = hs + as, l = num(g.total_line); return t === l ? "P" : ((t > l) === (x.call === "Over") ? "W" : "L"); }
  return "";
}

/**
 * Calls stay once made (Lynold, 2026-11-15, DEC-20261115-53): a reader who saw
 * "Over 40.5" before kickoff could act on it, so a later read where the line
 * moved never removes the call. reads = every capture saved before kickoff for
 * one game, any order. For each market: the call of the last read when it has
 * one (graded at that read, as before); otherwise the call of the latest
 * earlier read that had one, graded at that read's line and price. A side
 * change between two calls still follows the last read. Returns
 * { ml, spread, total }, each { call, label, row } where row is the read whose
 * numbers the call is graded on (null when no read ever made a call).
 */
function held(reads) {
  const rows = (reads || []).slice().sort((a, b) => String(a.captured_at).localeCompare(String(b.captured_at)));
  const out = {};
  for (const mk of ["ml", "spread", "total"]) {
    let hit = null;
    const last = rows[rows.length - 1];
    if (mk === "spread" && last && String(last.date || "") >= RULES.SPREAD_LOCK_FROM) {
      // Tuesday rule: the last read before kickoff carries the lock (or its removal); no earlier read is held.
      const c = calls(last).spread;
      out[mk] = c.call ? { call: c.call, label: c.label, row: last, held: false, lineValue: c.lineValue } : { call: null, row: null };
      continue;
    }
    for (let i = rows.length - 1; i >= 0; i--) { const c = calls(rows[i])[mk]; if (c.call) { hit = { call: c.call, label: c.label, row: rows[i], held: i !== rows.length - 1 }; break; } }
    out[mk] = hit || { call: null, row: null };
  }
  return out;
}

/**
 * Calls saved before a rule change (data/nfl/matchups, picks files) are brought
 * up to today's rules before they are shown: with totals information only, a
 * saved total call becomes information. g is the game row for the numbers.
 */
function current(c, g) {
  if (!c || RULES.TOTAL_CALLS) return c;
  const t = c.total || {};
  const proj = t.proj != null ? t.proj : g ? num(g.proj_total) : null, line = t.line != null && !isNaN(+t.line) ? +t.line : g ? num(g.total_line) : null;
  return { ...c, total: { call: null, info: true, proj, line, gap: proj != null && line != null ? r1(proj - line) : null,
    pass: "Leo's total is shown for information, not called", short: "information only" },
    count: [c.ml, c.spread].filter(x => x && x.call).length };
}

/**
 * Upset Play Options (3-sport parity, Lynold 2026-12-07):
 * Whenever Leo projects a market underdog to win outright (model_prob > 50%
 * while the market gives that team +1.5 or more points or +ML), surface BOTH
 * play options: taking the points (+spread) for the cushion OR the outright ML.
 */
function upsetPlay(g) {
  if (!g) return null;
  const team = g.pick, home = g.home, away = g.away;
  const prob = num(g.model_prob != null ? g.model_prob : g.prob);
  if (!team || prob == null || !(prob > 0.5)) return null;
  const side = team === home ? "home" : team === away ? "away" : null;
  if (!side) return null;
  const hLine = num(g.spread_line); // positive = home favored
  const teamSp = hLine != null ? r1(side === "home" ? -hLine : hLine) : null;
  const ml = num(g.price);
  const isMarketDog = (teamSp != null && teamSp >= 1.5) || (ml != null && ml >= 100);
  if (!isMarketDog) return null;
  const spTxt = teamSp != null && teamSp > 0 ? `${team} +${teamSp} (-110)` : "";
  const mlTxt = ml != null ? `${team} ML ${am(ml)}` : "";
  const pctTxt = Math.round(prob * 100) + "%";
  const badge = `Upset Options: ${team}${teamSp != null && teamSp > 0 ? " +" + teamSp : ""}${ml != null ? " / ML " + am(ml) : ""}`;
  const short = [spTxt, mlTxt].filter(Boolean).join(" or ");
  const line = spTxt && mlTxt
    ? `Upset Play Options: Leo projects ${team} to win outright (${pctTxt}). Take the points ${spTxt} for the cushion, ${mlTxt} for the outright upset, or split both.`
    : spTxt
      ? `Upset Play Options: Leo projects ${team} to win outright (${pctTxt}). Take the points ${spTxt} for the spread cushion.`
      : `Upset Play Options: Leo projects ${team} to win outright (${pctTxt}) as a market underdog at ${mlTxt}.`;
  return { side, team, prob: +prob.toFixed(4), ml, spread: teamSp, spread_odds: -110, badge, short, line };
}

/** Attach hand-added calls (the parsed data/nfl/manual-calls.json) to Leo's rows: valid only if saved before kickoff. */
function attachManual(rows, doc) {
  const list = (doc && doc.calls) || [];
  for (const r of rows || []) for (const c of list) {
    if (c.game_id !== r.game_id || c.market !== "spread" || !(Date.parse(c.added_at) < Date.parse(c.kickoff_utc))) continue;
    r.manual_spread = { side: c.side, line: c.line, added_by: c.added_by || "" };
  }
  return rows;
}
const api = { RULES, MARKETS, calls, current, grade, held, attachManual, refAlignment, upsetPlay };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else if (typeof window !== "undefined") window.NFL_CALLS = api;
})();
