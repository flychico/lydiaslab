"use strict";
/**
 * Shared First Light email block for Official Trend Calls (separate public ledger).
 * Used by both scripts/lib/nba-member-email.js and scripts/lib/nfl-member-email.js.
 */
const fs = require("fs");
const path = require("path");
const E = require("./email-theme");

const ROOT = path.join(__dirname, "..", "..");
const REC_FILE = path.join(ROOT, "data/trends/calls/record.json");
const esc = E.esc;
const T = E.T || { navy: "#1A2535", gold: "#C9A84C" };
const SANS = (E.X && E.X.sans) || T.sans || "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function loadTrendCallBlock(sport) {
  let doc = null;
  try { doc = JSON.parse(fs.readFileSync(REC_FILE, "utf8")); } catch { return { html: "", text: [] }; }
  const sp = String(sport || "").toLowerCase();
  const pending = (doc.pending || []).filter(c => c.sport === sp);
  const rec = (doc.record && doc.record[sp]) || (doc.record && doc.record.overall) || { won: 0, lost: 0, pushed: 0, units: 0, bets: 0 };
  if (!pending.length) return { html: "", text: [] };

  const call = pending[0];
  const recStr = rec.bets
    ? `${rec.won}-${rec.lost}${rec.pushed ? "-" + rec.pushed : ""} (${rec.units >= 0 ? "+" : ""}${rec.units}u)`
    : "0-0 (new ledger, live Dec 15)";
  const hubUrl = `${E.SITE}/${sp}/trends/`;
  const mktBadge = String(call.market || "ats").toUpperCase();

  const cleanSummary = call.ref_conflict && call.ref_conflict.summary
    ? String(call.ref_conflict.summary).replace(/\s*[—–]\s*/g, ", ")
    : "";
  const conflictHtml = cleanSummary
    ? `<div style="margin-top:9px;padding:8px 10px;border-radius:6px;background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.45);font-size:12px;color:#FDE68A;line-height:1.4"><b>&#9888; Ref Crew Conflict:</b> ${esc(cleanSummary)}. Conflicting signals, consider passing or sizing down.</div>`
    : "";

  const inner = `
    <div style="background:${T.navy};color:#F5F0E8;border-radius:10px;border-top:3px solid ${T.gold};padding:14px 16px;font-family:${SANS}">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse">
        <tr>
          <td style="vertical-align:top">
            <span style="display:inline-block;background:${T.gold};color:#141D2A;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;padding:2px 7px;border-radius:4px">OFFICIAL TREND CALL &middot; ${esc(mktBadge)}</span>
            <div style="font-size:16px;font-weight:800;color:#F5F0E8;margin-top:7px;line-height:1.25">${esc(call.label)}</div>
            <div style="font-size:12px;color:#CBD5E1;margin-top:4px;line-height:1.4">Trend: <b style="color:#E4C878">${esc(call.trend_title)}</b> &middot; ${esc(call.trend_record)} (${esc(call.trend_pct)}%, ${call.trend_units >= 0 ? "+" : ""}${esc(call.trend_units)}u, ROI ${call.trend_roi >= 0 ? "+" : ""}${esc(call.trend_roi)}%)</div>
            ${conflictHtml}
          </td>
        </tr>
      </table>
      <div style="margin-top:10px;padding-top:9px;border-top:1px solid rgba(201,168,76,.26);font-size:12px;color:#CBD5E1">
        Separate Trend Calls ledger: <b style="color:#F5F0E8">${esc(recStr)}</b> &middot; <a href="${hubUrl}" style="color:#E4C878;font-weight:700;text-decoration:none">Open ${sp.toUpperCase()} Trends &rarr;</a>
      </div>
    </div>`;

  const html = E.panel("Official Trend Call (separate ledger)", inner);
  const text = [
    "OFFICIAL TREND CALL (SEPARATE LEDGER)",
    `- ${call.label}`,
    `  Trend: ${call.trend_title} (${call.trend_record}, ${call.trend_pct}%, ${call.trend_units >= 0 ? "+" : ""}${call.trend_units}u, ROI ${call.trend_roi >= 0 ? "+" : ""}${call.trend_roi}%)`,
    ...(cleanSummary ? [`  WARNING (Ref Conflict): ${cleanSummary}. Consider passing or sizing down.`] : []),
    `  Trend Calls record: ${recStr} · ${hubUrl}`,
    ""
  ];
  return { html, text };
}

module.exports = { loadTrendCallBlock };
