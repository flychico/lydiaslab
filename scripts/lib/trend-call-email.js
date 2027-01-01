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
    ? `<div style="margin-top:8px;padding:7px 10px;border-left:3px solid ${T.gold};background:#FBF7EE;font-size:12px;color:${T.text};line-height:1.4"><b>Ref crew conflict:</b> ${esc(cleanSummary)}. Conflicting signals, consider passing or sizing down.</div>`
    : "";

  const html = E.tbl(`<tr><td style="padding:14px 16px;font-family:${SANS}">
    ${E.tbl(`<tr>
      <td style="vertical-align:middle;font-family:${SANS}">
        <div style="font-size:10px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:${T.goldDeep}">Trend call &middot; ${esc(mktBadge)} &middot; Separate ledger</div>
        <div style="font-size:15px;font-weight:800;color:${T.navy};margin-top:4px;line-height:1.3">${esc(call.label)}</div>
      </td>
      <td align="right" valign="top" style="white-space:nowrap;padding-left:8px">
        <span style="display:inline-block;padding:3px 9px;border-radius:999px;background:#F3ECDE;border:1px solid ${T.border};font-family:${SANS};font-size:11px;font-weight:700;color:${T.navy};white-space:nowrap">${esc(call.trend_record)}</span>
      </td>
    </tr>`)}
    <div style="font-size:12px;color:${T.dim};margin-top:5px;line-height:1.45">${esc(call.trend_title)} &middot; <span style="white-space:nowrap">${esc(call.trend_pct)}% &middot; ${call.trend_units >= 0 ? "+" : ""}${esc(call.trend_units)}u &middot; ${call.trend_roi >= 0 ? "+" : ""}${esc(call.trend_roi)}% ROI</span></div>
    ${conflictHtml}
    <div style="margin-top:10px;padding-top:9px;border-top:1px solid #EAE2D3;font-size:12px;color:${T.dim}">
      Ledger: <b style="color:${T.text}">${esc(recStr)}</b> &middot; <a href="${hubUrl}" style="color:${T.navy};font-weight:700;text-decoration:none">Open ${sp.toUpperCase()} Trends &rarr;</a>
    </div>
  </td></tr>`, `background:${T.card};border:1px solid ${T.border};border-radius:16px;margin:0 0 16px`);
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
