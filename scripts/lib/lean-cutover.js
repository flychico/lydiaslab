/**
 * Leans left the public ledger on 2026-12-26 (business model approved by Lynold, 2026-12-25; build item A1).
 * From that date no NBA lean, NFL lean or NFL receiving yards call is made, graded in public, posted or emailed.
 * Pages show Leo's projection beside the line, with no units, no record and no "Best Lean" label.
 * Graded history through LEANS_PUBLIC_UNTIL stays in the data files untouched. The private lanes keep running.
 */
"use strict";
const LEANS_PUBLIC_UNTIL = "2026-12-25";
/** True when leans were public calls on this slate date. No date counts as after the cutover. */
const leansPublic = date => !!date && String(date) <= LEANS_PUBLIC_UNTIL;
module.exports = { LEANS_PUBLIC_UNTIL, leansPublic };
