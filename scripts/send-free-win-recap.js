#!/usr/bin/env node
/**
 * Morning-After Winning-Day Free Recap (centered First Light theme).
 *
 * Strictly gated to positive-unit days only: shows yesterday's verified graded
 * record + units, highlights up to 3 winning calls from inside the Member Brief,
 * and links free readers to the 7-day free trial (/membership/#join).
 *
 *   node scripts/send-free-win-recap.js --date=2026-12-28 --dry
 *   node scripts/send-free-win-recap.js --date=2026-12-28 --html=/tmp/recap.html
 *   node scripts/send-free-win-recap.js --date=2026-12-28 --test
 *   node scripts/send-free-win-recap.js --date=2026-12-28 --send --approved-by="Lynold, 2027-01-01"
 */
"use strict";
const fs = require("fs");
const path = require("path");
const E = require("./lib/email-theme");

const ROOT = path.join(__dirname, "..");
const args = process.argv.slice(2);
const flag = f => args.includes(f);
const opt = k => (args.find(a => a.startsWith(`--${k}=`)) || "").slice(k.length + 3);
const DRY = flag("--dry"), TEST = flag("--test"), SEND = flag("--send"), FORCE = flag("--force");
const HTML = opt("html");
const APPROVED_BY = (opt("approved-by") || process.env.APPROVED_BY || "").trim();
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const EMAIL_FROM = process.env.EMAIL_FROM || "";
const EMAIL_REPLY_TO = process.env.EMAIL_REPLY_TO || "";
const LOGDIR = path.join(ROOT, "data/email-log");
const esc = E.esc;

function yesterdayEt() {
  const now = new Date();
  const etToday = now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const d = new Date(`${etToday}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

const DATE = opt("date") || yesterdayEt();
const readJ = rel => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8")); } catch (_) { return null; } };
const fmtU = v => `${v >= 0 ? "+" : ""}${Number(v).toFixed(2)} units`;
const fmtDate = d => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const shortDate = d => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function copyCheck(strings) {
  const bad = [];
  const BOOKS = /\b(draftkings|fanduel|betmgm|caesars|bet365|pointsbet|espn bet|fanatics sportsbook|vegas|sportsbooks?|the books)\b/i;
  for (const s of strings) {
    if (!s) continue;
    if (/[—–]/.test(s) || /\s-\s/.test(s)) bad.push(`dash: "${s.slice(0, 60)}"`);
    if (s.includes("!")) bad.push(`exclamation mark: "${s.slice(0, 60)}"`);
    if (/\block(s|ed)?\b/i.test(s)) bad.push(`"lock": "${s.slice(0, 60)}"`);
    if (/\btail(ing)?\b/i.test(s)) bad.push(`"tail": "${s.slice(0, 60)}"`);
    if (/\b(ride|riding|rode|too easy)\b/i.test(s)) bad.push(`hype word: "${s.slice(0, 60)}"`);
    if (BOOKS.test(s)) bad.push(`sportsbook name: "${s.slice(0, 60)}"`);
  }
  return bad;
}

function gatherDay(date) {
  let w = 0, l = 0, p = 0, u = 0;
  const wins = [];
  const sports = new Set();

  // NFL game calls
  const rv = readJ("data/nfl/results-review.json");
  for (const g of ((rv && rv.games) || []).filter(x => x.date === date)) {
    for (const c of (g.calls || [])) {
      if (!c.result) continue;
      sports.add("NFL");
      if (c.result === "W") {
        w++;
        wins.push({
          sport: "NFL",
          label: `${g.away_name} at ${g.home_name}`,
          detail: `${c.text} (+${Number(c.units || 0).toFixed(2)}u)`,
          units: Number(c.units || 0)
        });
      } else if (c.result === "L") l++;
      else if (c.result === "P") p++;
      u += Number(c.units || 0);
    }
  }

  // NFL WR receiving yards
  const recDoc = readJ("data/nfl/rec-picks/record.json");
  const recDay = ((recDoc && recDoc.days) || []).find(d => d.date === date && d.graded);
  if (recDay && ((recDay.won || 0) + (recDay.lost || 0)) > 0) {
    sports.add("NFL");
    w += recDay.won || 0; l += recDay.lost || 0; p += recDay.push || 0; u += Number(recDay.units || 0);
    for (const c of (recDay.calls || []).filter(x => x.result === "W")) {
      wins.push({
        sport: "NFL WR Yards",
        label: `${c.player} (${c.side === "under" ? "Under" : "Over"} ${c.line} Rec Yds)`,
        detail: `Leo projected ${c.projection} yds, finished with ${c.actual} yds (+${Number(c.units || 0).toFixed(2)}u)`,
        units: Number(c.units || 0)
      });
    }
  }

  // NBA props (post-cutover reads NBA Leo Leans; pre-cutover reads prop-picks)
  const leansLive = require("./lib/lean-cutover").leansPublic(date);
  const MKT = { pts: "PTS", reb: "REB", ast: "AST", pra: "PRA" };
  if (leansLive) {
    const nbaProp = readJ("data/nba/prop-picks/record.json");
    const nbaPropDay = ((nbaProp && nbaProp.days) || []).find(d => d.date === date && d.graded);
    if (nbaPropDay && ((nbaPropDay.won || 0) + (nbaPropDay.lost || 0)) > 0) {
      sports.add("NBA");
      w += nbaPropDay.won || 0; l += nbaPropDay.lost || 0; p += nbaPropDay.push || 0; u += Number(nbaPropDay.units || 0);
      const dayFile = readJ(`data/nba/prop-picks/${date}.json`);
      for (const c of ((dayFile && dayFile.calls) || []).filter(x => x.result === "W")) {
        const mkt = MKT[String(c.market || "").toLowerCase()] || String(c.market || "").toUpperCase();
        wins.push({
          sport: "NBA Prop",
          label: `${c.player} ${c.side === "under" ? "Under" : "Over"} ${c.line} ${mkt}`,
          detail: `Leo ${Number(c.proj).toFixed(1)} · Finished ${c.actual}`,
          units: Number(c.units || 0)
        });
      }
    }
  } else {
    const dayFile = readJ(`data/nba/test-leans/${date}.json`);
    const graded = ((dayFile && dayFile.calls) || []).filter(c => c.result === "W" || c.result === "L" || c.result === "P");
    if (graded.length) {
      sports.add("NBA");
      for (const c of graded) {
        if (c.result === "W") {
          w++;
          const mkt = MKT[String(c.market || "").toLowerCase()] || String(c.market || "").toUpperCase();
          wins.push({
            sport: "NBA Leo Lean",
            label: `${c.player} ${c.side === "under" ? "Under" : "Over"} ${c.line} ${mkt}`,
            detail: `Leo ${Number(c.proj).toFixed(1)} · Finished ${c.actual}`,
            units: Number(c.units || 0)
          });
        } else if (c.result === "L") l++;
        else if (c.result === "P") p++;
        u += Number(c.units || 0);
      }
    }
  }

  // NBA ML
  const nbaDays = readJ("data/nba/results-days.json");
  const nbaMlDay = ((nbaDays && nbaDays.days) || []).find(d => d.date === date && d.calls && ((d.calls.w || 0) + (d.calls.l || 0)) > 0);
  if (nbaMlDay && !require("./lib/nba-picks").isMlPaused(date)) {
    sports.add("NBA");
    w += nbaMlDay.calls.w || 0; l += nbaMlDay.calls.l || 0; p += nbaMlDay.calls.p || 0; u += Number(nbaMlDay.calls.units || 0);
  }

  u = Math.round(u * 100) / 100;
  wins.sort((a, b) => b.units - a.units);
  return { date, w, l, p, u, wins: wins.slice(0, 3), sports: [...sports] };
}

function build(day) {
  const { T, SANS, SERIF, SITE, tbl } = E;
  const recStr = `${day.w}-${day.l}${day.p ? `-${day.p}` : ""}`;
  const uShort = `${day.u >= 0 ? "+" : ""}${Number(day.u).toFixed(2)}u`;
  const uStr = fmtU(day.u);
  const nice = fmtDate(day.date);
  const sportLabel = day.sports.length ? day.sports.join(" & ") : "Leo";
  const subject = `Graded recap (${shortDate(day.date)}): ${recStr} (${uShort}) inside the Member Brief`;
  const preheader = `Every call frozen before start and graded in public. See what members received on ${shortDate(day.date)}.`;

  const openHero = tbl(`<tr><td align="center" style="padding:4px 12px 16px;font-family:${SANS};text-align:center">
    <div style="font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${T.goldDeep}">Morning recap &middot; ${esc(shortDate(day.date))}</div>
    <div style="font-family:${SERIF};font-size:32px;line-height:1.12;font-weight:600;color:${T.text};margin:8px 0 8px">${esc(recStr)} (${esc(uShort)}) graded in public</div>
    <div style="font-size:13px;line-height:1.5;color:${T.dim}">Frozen before tip or kickoff. Wins and losses kept on the public ledger.</div>
  </td></tr>`, "margin:0 0 2px");

  const winRowsHtml = day.wins.map(x => `
    <tr><td style="padding:11px 16px;border-top:1px solid rgba(255,255,255,.12)">${tbl(`<tr>
      <td style="vertical-align:top;padding-right:8px;font-family:${SANS}">
        <div style="font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${T.gold}">${esc(x.sport)}</div>
        <div style="font-size:14px;font-weight:700;color:#FFFFFF;margin-top:2px">${esc(x.label)}</div>
        <div style="font-size:12px;color:#C8D1DC;margin-top:2px">${esc(x.detail)}</div>
      </td>
      <td align="right" valign="top" style="white-space:nowrap">
        <span style="display:inline-block;padding:4px 9px;border-radius:999px;background:rgba(201,168,76,.18);border:1px solid rgba(201,168,76,.45);font-family:${SANS};font-size:11px;font-weight:700;color:${T.gold};white-space:nowrap">+${Number(x.units || 0).toFixed(2)}u</span>
      </td>
    </tr>`)}</td></tr>`).join("");

  const proofCard = tbl(`
    <tr>
      <td style="padding:14px 16px 12px;font-family:${SANS}">
        ${tbl(`<tr>
          <td style="vertical-align:middle">
            <div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${T.gold}">Inside yesterday&rsquo;s Member Brief</div>
            <div style="font-size:12px;color:#C8D1DC;margin-top:2px">${esc(sportLabel)} &middot; Final-only wave alerts 90m before tip</div>
          </td>
          <td align="right" valign="middle" style="white-space:nowrap">
            <span style="display:inline-block;padding:3px 9px;border-radius:999px;background:rgba(255,255,255,.09);font-family:${SANS};font-size:11px;font-weight:700;color:#E8EEF4;white-space:nowrap">${esc(recStr)}</span>
          </td>
        </tr>`)}
      </td>
    </tr>
    ${winRowsHtml}
    <tr>
      <td align="center" style="padding:14px 16px 16px;border-top:1px solid rgba(255,255,255,.12);font-family:${SANS};text-align:center">
        <a href="${SITE}/membership/#join" style="display:inline-block;background:${T.gold};color:${T.navy};text-decoration:none;font-family:${SANS};font-size:14px;font-weight:800;padding:12px 24px;border-radius:999px">Start 7-day free trial</a>
        <div style="font-size:12px;color:#B8C4D2;margin-top:8px">$0 for 7 days, then $10/week or $50/month. Cancel anytime.</div>
      </td>
    </tr>
  `, `background:${T.navy};border:1px solid ${T.navy};border-radius:18px;margin:0 0 16px`);

  const noteCard = tbl(`<tr><td align="center" style="padding:14px 16px;font-family:${SANS};font-size:13px;line-height:1.55;color:${T.dim};text-align:center">
    Members get NBA final-only wave briefs nightly, NFL weekly briefs with referee splits, and the live Lab board (with MLB joining on Opening Day 2027).
  </td></tr>`, `background:${T.card};border:1px solid ${T.border};border-radius:14px;margin:0 0 16px`);

  const body = [
    E.header("Morning recap"),
    openHero,
    proofCard,
    noteCard,
    E.footer({
      links: [[`${SITE}/nba/results/`, "NBA record"], [`${SITE}/nfl/results/`, "NFL record"], [`${SITE}/mlb/results/`, "MLB 2026 record"], [`${SITE}/membership/#samples`, "Sample brief"]],
      note: "You get this because you signed up for Leo's free card. Every number freezes before start and stays on the public record."
    })
  ].filter(Boolean).join("\n");

  const text = [
    `Leo Morning Recap, ${nice}`,
    `Graded record: ${recStr} (${uStr})`,
    "",
    "INSIDE YESTERDAY'S MEMBER BRIEF",
    ...day.wins.map(x => `* ${x.sport} WON: ${x.label} (${x.detail}, +${Number(x.units || 0).toFixed(2)}u)`),
    "",
    "Members get NBA final-only wave briefs nightly, NFL weekly briefs with referee splits, and the live Lab board (with MLB joining on Opening Day 2027).",
    `Start 7-day free trial ($0 for 7 days, then $10/week or $50/month. Cancel anytime.): ${SITE}/membership/#join`,
    "",
    `NBA record: ${SITE}/nba/results/`,
    `NFL record: ${SITE}/nfl/results/`,
    `MLB 2026 record: ${SITE}/mlb/results/`,
    "Analysis and education only, not betting advice. 21+. 1-800-MY-RESET (1-800-697-3738).",
    ...((process.env.EMAIL_POSTAL_ADDRESS || "").trim() ? [(process.env.EMAIL_POSTAL_ADDRESS || "").trim()] : []),
    'Reply "unsubscribe" to stop these.'
  ].join("\n");

  const strings = [subject, preheader, ...day.wins.flatMap(x => [x.sport, x.label, x.detail])];
  return {
    subject,
    text,
    html: E.shell({ title: subject, preheader, body, campaign: `free_win_recap_${day.date}` }),
    problems: copyCheck(strings)
  };
}

async function sendResend(to, email) {
  const { personalize } = require("./lib/subscribers");
  const body = { from: EMAIL_FROM, to: [to], reply_to: EMAIL_REPLY_TO || undefined, subject: (TEST ? "TEST: " : "") + email.subject, html: email.html, text: email.text };
  return fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(TEST ? body : personalize(body))
  });
}

async function main() {
  const day = gatherDay(DATE);
  if (day.w + day.l === 0 || day.u <= 0) {
    console.log(`Free win recap (${DATE}): skipped (record ${day.w}-${day.l}, ${day.u}u; positive-unit days only).`);
    return;
  }
  const email = build(day);
  if (email.problems.length) console.log(`Copy check: ${email.problems.length} problem(s)\n  ${email.problems.join("\n  ")}`);
  if (HTML) { fs.writeFileSync(HTML, email.html); console.log(`Preview written to ${HTML}. Subject: ${email.subject}`); return; }
  if (DRY || (!TEST && !SEND)) { console.log(`SUBJECT: ${email.subject}\n\n${email.text}`); return; }
  if (email.problems.length) { console.log("Not sent: fix copy problems first."); process.exitCode = 1; return; }
  if (!RESEND_API_KEY || !EMAIL_FROM) { console.log("Not sent: RESEND_API_KEY or EMAIL_FROM not set."); process.exitCode = 1; return; }
  if (TEST) {
    const to = (process.env.AUDIT_EMAIL || "").trim();
    if (!to) { console.log("Test: AUDIT_EMAIL not set."); process.exitCode = 1; return; }
    const res = await sendResend(to, email);
    console.log(`Test: ${res.ok ? "sent" : "failed HTTP " + res.status}.`);
    return;
  }
  const LOG = path.join(LOGDIR, `free-win-recap-${DATE}.json`);
  if (fs.existsSync(LOG)) { console.log(`Free win recap for ${DATE} already sent.`); return; }
  if (!APPROVED_BY) { console.log('Not sent: --approved-by="Lynold, YYYY-MM-DD" is required.'); process.exitCode = 1; return; }
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
  if (!FORCE && (now.getHours() < 7 || now.getHours() >= 21)) { console.log("Not sent: free recaps go out 7am to 9pm ET only."); return; }
  const { getList } = require("./lib/subscribers");
  const members = new Set(await getList("member-email"));
  const free = [...new Set(await getList("free-preview"))].filter(a => !members.has(a));
  let sent = 0, failed = 0;
  for (const a of free) {
    const res = await sendResend(a, email);
    res.ok ? sent++ : (failed++, console.warn(`  send failed: HTTP ${res.status}`));
    await new Promise(r => setTimeout(r, 600));
  }
  fs.mkdirSync(LOGDIR, { recursive: true });
  fs.writeFileSync(LOG, JSON.stringify({ sent_at: new Date().toISOString(), date: DATE, record: `${day.w}-${day.l}`, units: day.u, approved_by: APPROVED_BY, list: free.length, sent, failed }, null, 2) + "\n");
  console.log(`Free win recap ${DATE}: sent ${sent} of ${free.length}, failed ${failed}.`);
}

main().catch(e => { console.error("Free win recap error:", e.message); process.exitCode = 1; });
