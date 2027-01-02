/**
 * Shared Pre-Tip Prop Line Guard (NBA & NFL)
 *
 * Pure helper for two operational protections (Lynold, 2027-01-01):
 *   1. playableTo(side, line, proj):
 *      Returns the farthest 0.5-increment line still strictly on Leo's side of
 *      Leo's projection (never chasing past Leo's number).
 *      - Over: highest X.5 < proj and >= line (e.g. line 8.5, proj 10.2 -> 9.5)
 *      - Under: lowest X.5 > proj and <= line (e.g. line 9.5, proj 7.8 -> 8.5)
 *   2. lineMoveStatus(call, liveLine):
 *      Evaluates pre-tip line movement between the posted/frozen line and the
 *      current live line:
 *      - "past_proj":     book moved past Leo's projection (e.g. 8.5 -> 11.5 vs proj 10.2) -> Pass
 *      - "reverse_steam": book moved >= 1.0 against Leo (35.7% historical zone) -> Caution
 *      - "steam_toward":  book moved toward Leo and stays inside playable range
 */
(function (root) {
  "use strict";

  function num(v) {
    var n = Number(v);
    return v == null || v === "" || !Number.isFinite(n) ? null : n;
  }

  function fmtLine(v) {
    if (v == null) return "";
    return Number.isInteger(v) ? String(v) : Number(v).toFixed(1).replace(/\.0$/, "");
  }

  /**
   * Compute max/min playable line in 0.5 steps that remains strictly inside Leo's projection.
   * Returns { line, exactOnly, text } or null when inputs are incomplete.
   */
  function playableTo(side, lineVal, projVal) {
    var line = num(lineVal), proj = num(projVal);
    if (line == null || proj == null) return null;
    var s = String(side || "").toLowerCase();
    var limit = line;
    if (s === "over") {
      // Highest .5 prop line strictly below proj (at least 0.5 edge), never below posted line
      var hi = Math.floor(proj - 0.5001) + 0.5;
      if (hi < line) hi = line;
      limit = +hi.toFixed(1);
      var exact = Math.abs(limit - line) < 0.01;
      return {
        line: limit,
        exactOnly: exact,
        text: exact ? ("At " + fmtLine(line) + " only") : ("Play up to " + fmtLine(limit))
      };
    }
    if (s === "under") {
      // Lowest .5 prop line strictly above proj (at least 0.5 edge), never above posted line
      var lo = Math.ceil(proj - 0.4999) + 0.5;
      if (lo > line) lo = line;
      limit = +lo.toFixed(1);
      var exactU = Math.abs(limit - line) < 0.01;
      return {
        line: limit,
        exactOnly: exactU,
        text: exactU ? ("At " + fmtLine(line) + " only") : ("Play down to " + fmtLine(limit))
      };
    }
    return null;
  }

  /**
   * Evaluate live pre-tip line movement for a lean.
   * Returns null when the game is already graded/live/started or when the line hasn't moved.
   */
  function lineMoveStatus(call, liveLineVal, opts) {
    if (!call) return null;
    var nowMs = (opts && opts.nowMs != null) ? opts.nowMs : Date.now();
    if (call.result) return null;
    var tipMs = call.tip_utc ? Date.parse(call.tip_utc) : NaN;
    if (Number.isFinite(tipMs) && nowMs >= tipMs) return null;

    var line = num(call.line);
    var proj = num(call.proj != null ? call.proj : call.projection);
    var live = num(liveLineVal != null ? liveLineVal : call.close_line);
    if (line == null || live == null) return null;

    var s = String(call.side || "").toLowerCase();
    var moveToward = s === "over" ? +(live - line).toFixed(2) : s === "under" ? +(line - live).toFixed(2) : 0;
    if (Math.abs(moveToward) < 0.01) return null;

    // 1. Moved past Leo's projection -> do not chase
    if (proj != null && ((s === "over" && live >= proj) || (s === "under" && live <= proj))) {
      return {
        code: "past_proj",
        tone: "warn",
        move: moveToward,
        liveLine: live,
        badge: "Line moved (" + fmtLine(live) + ") · Pass",
        note: "Book moved past Leo's " + fmtLine(proj) + " projection. Do not chase."
      };
    }

    // 2. Reverse steam >= 1.0 against Leo -> caution
    if (moveToward <= -1.0) {
      return {
        code: "reverse_steam",
        tone: "danger",
        move: moveToward,
        liveLine: live,
        badge: "Steam against (" + fmtLine(live) + ") · Caution",
        note: "Line moved against Leo before tip (35.7% historical zone)."
      };
    }

    // 3. Favorable steam still inside playable range
    if (moveToward >= 0.5) {
      return {
        code: "steam_toward",
        tone: "good",
        move: moveToward,
        liveLine: live,
        badge: "Steam toward (" + fmtLine(live) + ")",
        note: "Line moved toward Leo and stays inside playable range."
      };
    }

    return null;
  }

  var api = { playableTo: playableTo, lineMoveStatus: lineMoveStatus, fmtLine: fmtLine };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.LeoLineGuard = api;
})(typeof window !== "undefined" ? window : null);
