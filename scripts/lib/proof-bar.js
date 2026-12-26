"use strict";

/**
 * Leo Proof Bar — shared module for NFL, NBA, and MLB.
 * ----------------------------------------------------
 * Adopted by Lynold (2026-12-25):
 *   - Promote bar: 200 graded (decided) results (n >= 200), strictly positive
 *     units (units > 0), and the line moving Leo's way by tip/kickoff more
 *     often than against it (moved_toward > moved_against).
 *   - Demote / send-back rule: a live lane whose latest 200 graded results
 *     fall below the bar goes back to private tracking.
 *   - Approval gate: promotions STILL require Lynold's explicit yes (never
 *     auto-promote a private lane to live).
 *   - Rule-version reset hook (Rule 4): when a lane's model or gates change,
 *     filtering by rule_version / sinceDate restarts the 200-result count.
 *   - MLB offseason guard: MLB lanes stay in offseason status until Opening
 *     Day 2027 (2027-03-25) or while data/mlb-offseason.json is active.
 */

const fs = require("fs");
const path = require("path");

const MIN_GRADED_RESULTS = 200;
const ROLLING_WINDOW = 200;
const MLB_OFFSEASON_UNTIL = "2027-03-25";
const SPORTS = Object.freeze(["nba", "nfl", "mlb"]);

const STATUS = Object.freeze({
  PRIVATE_TEST: "private_test",
  READY_FOR_LYNOLD: "ready_for_lynold",
  LIVE: "live",
  SEND_BACK_TO_PRIVATE: "send_back_to_private",
  OFFSEASON: "offseason"
});

const STATUS_LABELS = Object.freeze({
  [STATUS.PRIVATE_TEST]: "Private test",
  [STATUS.READY_FOR_LYNOLD]: "Ready for Lynold's yes",
  [STATUS.LIVE]: "Live",
  [STATUS.SEND_BACK_TO_PRIVATE]: "Send back to private",
  [STATUS.OFFSEASON]: "Offseason"
});

const PROOF_BAR = Object.freeze({
  minGraded: MIN_GRADED_RESULTS,
  rollingWindow: ROLLING_WINDOW,
  minUnits: 0,
  requirePositiveLineMove: true,
  requireLynoldApproval: true,
  mlbOffseasonUntil: MLB_OFFSEASON_UNTIL,
  sports: SPORTS,
  description: "200+ graded, >0u, line moved toward Leo more than against (plus Lynold's yes)"
});

function r2(n) {
  return Math.round(n * 100) / 100;
}

function r4(n) {
  return Math.round(n * 10000) / 10000;
}

function normalizeDateStr(asOfDate) {
  if (asOfDate instanceof Date && Number.isFinite(asOfDate.getTime())) {
    return asOfDate.toISOString().slice(0, 10);
  }
  if (typeof asOfDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(asOfDate)) {
    return asOfDate.slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * MLB offseason guard: true before 2027-03-25, or (when checkFile is enabled)
 * while data/mlb-offseason.json exists.
 */
function isMlbOffseason(asOfDate, opts = {}) {
  const dateStr = normalizeDateStr(asOfDate);
  if (dateStr < MLB_OFFSEASON_UNTIL) return true;
  if (opts.checkFile) {
    const filePath = opts.offseasonFilePath || path.resolve(__dirname, "..", "..", "data", "mlb-offseason.json");
    if (fs.existsSync(filePath)) return true;
  }
  return false;
}

/**
 * Classify line movement for a single graded call.
 * Positive CLV (line moves up for an Over, down for an Under) = "toward".
 * Returns: "toward" | "against" | "flat" | "unavailable".
 */
function classifyLineMove({ side, openLine, closeLine, clvPts } = {}) {
  if (clvPts != null && clvPts !== "" && Number.isFinite(Number(clvPts))) {
    const v = Number(clvPts);
    if (v > 1e-9) return "toward";
    if (v < -1e-9) return "against";
    return "flat";
  }
  const o = openLine != null && openLine !== "" ? Number(openLine) : NaN;
  const c = closeLine != null && closeLine !== "" ? Number(closeLine) : NaN;
  const s = String(side || "").toLowerCase();
  if (!Number.isFinite(o) || !Number.isFinite(c) || (s !== "over" && s !== "under")) {
    return "unavailable";
  }
  const delta = s === "over" ? c - o : o - c;
  if (delta > 1e-9) return "toward";
  if (delta < -1e-9) return "against";
  return "flat";
}

/**
 * Rule-version reset hook (Rule 4: records per rule version).
 * Filters graded results to the active rule_version and/or sinceDate.
 */
function filterByRuleVersion(results, { ruleVersion = null, sinceDate = null } = {}) {
  if (!Array.isArray(results)) return [];
  const hasRule = typeof ruleVersion === "string" && ruleVersion.trim() !== "";
  const hasSince = typeof sinceDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(sinceDate);
  const since = hasSince ? sinceDate.slice(0, 10) : null;
  return results.filter(row => {
    if (!row || typeof row !== "object") return false;
    if (hasRule && row.rule_version !== ruleVersion) return false;
    if (since) {
      const d = typeof row.date === "string" ? row.date.slice(0, 10) : "";
      if (!d || d < since) return false;
    }
    return true;
  });
}

/**
 * Summarize line movement counts into honest shares/rates.
 * Never fabricates numbers when tracked or decided_moves is 0.
 */
function summarizeLineMovement({
  moved_toward = 0,
  moved_against = 0,
  moved_flat = 0,
  moved_unavailable = 0
} = {}) {
  const toward = Math.max(0, Math.trunc(Number(moved_toward) || 0));
  const against = Math.max(0, Math.trunc(Number(moved_against) || 0));
  const flat = Math.max(0, Math.trunc(Number(moved_flat) || 0));
  const unavailable = Math.max(0, Math.trunc(Number(moved_unavailable) || 0));
  const tracked = toward + against + flat;
  const decidedMoves = toward + against;
  const movedTowardPct = tracked > 0 ? r2((toward / tracked) * 100) : null;
  const movedAgainstPct = tracked > 0 ? r2((against / tracked) * 100) : null;
  const moveShare = decidedMoves > 0 ? r2((toward / decidedMoves) * 100) : null;
  const clvRate = decidedMoves > 0 ? r4(toward / decidedMoves) : null;
  return {
    moved_toward: toward,
    moved_against: against,
    moved_flat: flat,
    moved_unavailable: unavailable,
    tracked_moves: tracked,
    decided_moves: decidedMoves,
    moved_toward_pct: movedTowardPct,
    moved_against_pct: movedAgainstPct,
    move_share: moveShare,
    clv_rate: clvRate
  };
}

/**
 * Summarize an array of individual graded results.
 * Expected row shape: { result: "W"|"L"|"P", units: number, moved?: "toward"|"against"|"flat"|"unavailable" }.
 */
function summarizeResults(results) {
  const rows = Array.isArray(results) ? results : [];
  let won = 0, lost = 0, pushed = 0, units = 0;
  let movedToward = 0, movedAgainst = 0, movedFlat = 0, movedUnavailable = 0;

  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const res = String(r.result || "").toUpperCase();
    if (res === "W") {
      won++;
      units += Number(r.units) || 0;
    } else if (res === "L") {
      lost++;
      units += Number.isFinite(Number(r.units)) ? Number(r.units) : -1;
    } else if (res === "P") {
      pushed++;
      units += Number(r.units) || 0;
    } else {
      continue;
    }
    const mv = r.moved || classifyLineMove(r);
    if (mv === "toward") movedToward++;
    else if (mv === "against") movedAgainst++;
    else if (mv === "flat") movedFlat++;
    else movedUnavailable++;
  }

  const decided = won + lost;
  const winPct = decided > 0 ? r2((won / decided) * 100) : null;
  const roiPct = decided > 0 ? r2((units / decided) * 100) : null;
  const lineMove = summarizeLineMovement({
    moved_toward: movedToward,
    moved_against: movedAgainst,
    moved_flat: movedFlat,
    moved_unavailable: movedUnavailable
  });

  return {
    decided,
    won,
    lost,
    pushed,
    win_pct: winPct,
    units: r2(units),
    roi_pct: roiPct,
    ...lineMove
  };
}

/**
 * Pure check of the 3 proof-bar criteria:
 *   1. decided >= 200
 *   2. units > 0 (strictly positive)
 *   3. moved_toward > moved_against (strictly more toward than against; ties fail)
 */
function evaluateBarCriteria({ decided = 0, units = 0, moved_toward = 0, moved_against = 0 } = {}) {
  const n = Number(decided) || 0;
  const u = Number(units) || 0;
  const t = Number(moved_toward) || 0;
  const a = Number(moved_against) || 0;

  const hasSample = n >= MIN_GRADED_RESULTS;
  const hasPositiveUnits = u > 0;
  const hasPositiveLineMove = t > a;
  return {
    has_sample: hasSample,
    has_positive_units: hasPositiveUnits,
    has_positive_line_move: hasPositiveLineMove,
    meets_bar: hasSample && hasPositiveUnits && hasPositiveLineMove
  };
}

/**
 * Format a proof-bar evaluation into copy-rule-safe display strings
 * (no em-dashes, no en-dashes, no exclamation marks, no banned words).
 */
function formatProofBarStatus(evaluation) {
  if (!evaluation || typeof evaluation !== "object") {
    return {
      status_label: STATUS_LABELS[STATUS.PRIVATE_TEST],
      progress_text: `0 / ${MIN_GRADED_RESULTS}`,
      line_move_text: "Pending",
      summary_line: `Private test (0 / ${MIN_GRADED_RESULTS} graded)`
    };
  }
  const statusLabel = STATUS_LABELS[evaluation.proof_status] || STATUS_LABELS[STATUS.PRIVATE_TEST];
  if (evaluation.offseason) {
    return {
      status_label: statusLabel,
      progress_text: `Offseason until ${MLB_OFFSEASON_UNTIL}`,
      line_move_text: "Offseason",
      summary_line: `Offseason until ${MLB_OFFSEASON_UNTIL}`
    };
  }

  const m = evaluation.metrics || {};
  const decided = Number(m.decided) || 0;
  const progressText = `${decided} / ${MIN_GRADED_RESULTS}`;
  const tracked = Number(m.tracked_moves) || 0;
  let lineMoveText = "Pending";
  if (tracked > 0) {
    const t = Number(m.moved_toward) || 0;
    const a = Number(m.moved_against) || 0;
    const shareStr = m.move_share != null ? ` (${m.move_share}%)` : "";
    lineMoveText = `${t} toward / ${a} against${shareStr}`;
  }

  const u = Number(m.units) || 0;
  const uStr = `${u >= 0 ? "+" : ""}${r2(u)}u`;
  const summaryLine = `${statusLabel}: ${progressText} graded, ${uStr}, line move ${lineMoveText}`;
  return {
    status_label: statusLabel,
    progress_text: progressText,
    line_move_text: lineMoveText,
    summary_line: summaryLine
  };
}

/**
 * Evaluate a betting lane against Leo's proof bar.
 * Supports NFL, NBA, and MLB (with offseason guard).
 *
 * Accepts either:
 *   - `results`: chronological array of individual graded rows (enables
 *     exact latest-200 rolling demotion check and rule-version reset hook)
 *   - aggregate counts (`decided`, `won`, `lost`, `pushed`, `units`,
 *     `moved_toward`, `moved_against`, `moved_flat`, `moved_unavailable`)
 */
function evaluateLane(input = {}) {
  const sport = String(input.sport || "").toLowerCase();
  const lane = input.lane || "";
  const rawCurrent = String(input.currentStatus || "private").toLowerCase();
  const isLive = rawCurrent === "live" || rawCurrent === "public";
  const ruleVersion = input.ruleVersion || null;
  const sinceDate = input.sinceDate || null;

  if (sport === "mlb" && isMlbOffseason(input.asOfDate, {
    checkFile: Boolean(input.checkOffseasonFile),
    offseasonFilePath: input.offseasonFilePath
  })) {
    const emptyMetrics = summarizeResults([]);
    const evaluation = {
      sport: "mlb",
      lane,
      current_status: "offseason",
      proof_status: STATUS.OFFSEASON,
      offseason: true,
      offseason_until: MLB_OFFSEASON_UNTIL,
      rule_version: ruleVersion,
      since_date: sinceDate,
      meets_bar: false,
      ready_for_lynold: false,
      needs_lynold_yes: false,
      should_demote: false,
      criteria: evaluateBarCriteria(emptyMetrics),
      progress: { current: 0, target: MIN_GRADED_RESULTS, remaining: MIN_GRADED_RESULTS, pct: 0 },
      metrics: emptyMetrics,
      latest_200: null,
      proof_bar: PROOF_BAR.description
    };
    evaluation.formatted = formatProofBarStatus(evaluation);
    return evaluation;
  }

  let metrics;
  let latest200 = null;

  if (Array.isArray(input.results)) {
    const filtered = filterByRuleVersion(input.results, { ruleVersion, sinceDate });
    metrics = summarizeResults(filtered);
    const decidedRows = filtered.filter(r => {
      const res = String((r && r.result) || "").toUpperCase();
      return res === "W" || res === "L";
    });
    if (decidedRows.length > 0) {
      latest200 = summarizeResults(decidedRows.slice(-ROLLING_WINDOW));
    } else {
      latest200 = summarizeResults([]);
    }
  } else {
    const won = Math.max(0, Math.trunc(Number(input.won) || 0));
    const lost = Math.max(0, Math.trunc(Number(input.lost) || 0));
    const pushed = Math.max(0, Math.trunc(Number(input.pushed) || 0));
    const decided = input.decided != null ? Math.max(0, Math.trunc(Number(input.decided) || 0)) : (won + lost);
    const units = r2(Number(input.units) || 0);
    const winPct = decided > 0 ? r2((won / decided) * 100) : null;
    const roiPct = decided > 0 ? r2((units / decided) * 100) : null;
    const lm = summarizeLineMovement(input);
    metrics = { decided, won, lost, pushed, win_pct: winPct, units, roi_pct: roiPct, ...lm };
    if (input.latest200 && typeof input.latest200 === "object") {
      const l2 = input.latest200;
      const l2Won = Math.max(0, Math.trunc(Number(l2.won) || 0));
      const l2Lost = Math.max(0, Math.trunc(Number(l2.lost) || 0));
      const l2Pushed = Math.max(0, Math.trunc(Number(l2.pushed) || 0));
      const l2Dec = l2.decided != null ? Math.max(0, Math.trunc(Number(l2.decided) || 0)) : (l2Won + l2Lost);
      const l2Units = r2(Number(l2.units) || 0);
      latest200 = {
        decided: l2Dec,
        won: l2Won,
        lost: l2Lost,
        pushed: l2Pushed,
        win_pct: l2Dec > 0 ? r2((l2Won / l2Dec) * 100) : null,
        units: l2Units,
        roi_pct: l2Dec > 0 ? r2((l2Units / l2Dec) * 100) : null,
        ...summarizeLineMovement(l2)
      };
    }
  }

  const fullCriteria = evaluateBarCriteria(metrics);
  const rollingSource = latest200 || metrics;
  const rollingCriteria = evaluateBarCriteria(rollingSource);

  let proofStatus;
  let meetsBar;
  let readyForLynold = false;
  let needsLynoldYes = false;
  let shouldDemote = false;
  let activeCriteria;

  if (isLive) {
    activeCriteria = rollingCriteria;
    const rollingDecided = Number(rollingSource.decided) || 0;
    if (rollingDecided >= ROLLING_WINDOW && !rollingCriteria.meets_bar) {
      proofStatus = STATUS.SEND_BACK_TO_PRIVATE;
      meetsBar = false;
      shouldDemote = true;
    } else {
      proofStatus = STATUS.LIVE;
      meetsBar = rollingCriteria.meets_bar;
      shouldDemote = false;
    }
  } else {
    activeCriteria = fullCriteria;
    meetsBar = fullCriteria.meets_bar;
    if (fullCriteria.meets_bar) {
      // Never auto-promote: Lynold's explicit yes is always required.
      proofStatus = STATUS.READY_FOR_LYNOLD;
      readyForLynold = true;
      needsLynoldYes = true;
    } else {
      proofStatus = STATUS.PRIVATE_TEST;
    }
  }

  const progress = {
    current: metrics.decided,
    target: MIN_GRADED_RESULTS,
    remaining: Math.max(0, MIN_GRADED_RESULTS - metrics.decided),
    pct: Math.min(100, r2((metrics.decided / MIN_GRADED_RESULTS) * 100))
  };

  const evaluation = {
    sport: sport || null,
    lane,
    current_status: isLive ? "live" : "private",
    proof_status: proofStatus,
    offseason: false,
    rule_version: ruleVersion,
    since_date: sinceDate,
    meets_bar: meetsBar,
    ready_for_lynold: readyForLynold,
    needs_lynold_yes: needsLynoldYes,
    should_demote: shouldDemote,
    criteria: activeCriteria,
    progress,
    metrics,
    latest_200: latest200,
    proof_bar: PROOF_BAR.description
  };
  evaluation.formatted = formatProofBarStatus(evaluation);
  return evaluation;
}

module.exports = {
  PROOF_BAR,
  MIN_GRADED_RESULTS,
  ROLLING_WINDOW,
  MLB_OFFSEASON_UNTIL,
  SPORTS,
  STATUS,
  STATUS_LABELS,
  isMlbOffseason,
  classifyLineMove,
  filterByRuleVersion,
  summarizeLineMovement,
  summarizeResults,
  evaluateBarCriteria,
  evaluateLane,
  formatProofBarStatus
};
