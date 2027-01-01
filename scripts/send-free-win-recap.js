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

  // NBA props
  const nbaProp = readJ("data/nba/prop-picks/record.json");
  const nbaPropDay = ((nbaProp && nbaProp.days) || []).find(d => d.date === date && d.graded);
  if (nbaPropDay && ((nbaPropDay.won || 0) + (nbaPropDay.lost || 0)) > 0) {
    sports.add("NBA");
    w += nbaPropDay.won || 0; l += nbaPropDay.lost || 0; p += nbaPropDay.push || 0; u += Number(nbaPropDay.units || 0);
    const dayFile = readJ(`data/nba/prop-picks/${date}.json`);
    const MKT = { pts: "PTS", reb: "REB", ast: "AST", pra: "PRA" };
    for (const c of ((dayFile && dayFile.calls) || []).filter(x => x.result === "W")) {
      const mkt = MKT[String(c.market || "").toLowerCase()] || String(c.market || "").toUpperCase();
      wins.push({
        sport: "NBA Prop",
        label: `${c.player} (${c.side === "under" ? "Under" : "Over"} ${c.line} ${mkt})`,
        detail: `Leo projected ${Number(c.proj).toFixed(1)}, finished with ${c.actual} (+${Number(c.units || 0).toFixed(2)}u)`,
        units: Number(c.units || 0)
      });
    }
  }

  // NBA ML
  const nbaDays = readJ("data/nba/results-days.json");
  const nbaMlDay = ((nbaDays && nbaDays.days) || []).find(d => d.date === date && d.calls && ((d.calls.w || 0) + (d.calls.l || 0)) > 0);
  if (nbaMlDay) {
    sports.add("NBA");
    w += nbaMlDay.calls.w || 0; l += nbaMlDay.calls.l || 0; p += nbaMlDay.calls.p || 0; u += Number(nbaMlDay.calls.units || 0);
  }

  u = Math.round(u * 100) / 100;
  wins.sort((a, b) => b.units - a.units);
  return { date, w, l, p, u, wins: wins.slice(0, 3), sports: [...sports] };
}

function build(day) {
  const recStr = `${day.w}-${day.l}${day.p ? `-${day.p}` : ""}`;
  const uStr = fmtU(day.u);
  const nice = fmtDate(day.date);
  const sportLabel = day.sports.length ? day.sports.join(" & ") : "Leo";
  const subject = `Graded recap (${shortDate(day.date)}): ${recStr} (${uStr}) inside the Member Brief`;
  const preheader = `Every call frozen before start and graded in public. See what members received on ${shortDate(day.date)}.`;
  const winRowsHtml = day.wins.map((x, i) => `
    <tr><td align="center" style="padding:10px 4px;${i ? `border-top:1px solid ${E.T.border};` : ""}text-align:center;font-family:${E.SANS}">
      <div style="font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:${E.T.good}">${esc(x.sport)} &middot; WON</div>
      <div style="font-size:15px;font-weight:800;color:${E.T.navy};margin-top:3px">${esc(x.label)}</div>
      <div style="font-size:13px;color:${E.T.dim};margin-top:2px">${esc(x.detail)}</div>
    </td></tr>`).join("");

  const body = [
    E.header("Morning recap"),
    E.hero({
      eyebrow: `Leo ${esc(sportLabel)} &middot; ${esc(nice)}`,
      title: `${esc(recStr)} (${esc(uStr)}) graded in public`,
      subtitle: "Every call below was frozen before kickoff or tip and graded after the final whistle, wins and losses alike."
    }),
    day.wins.length ? E.panel("Inside the Member Brief", E.tbl(winRowsHtml)) : "",
    E.panel("Get the next Member Brief free for 7 days",
      `<p style="margin:0 0 12px;font-family:${E.SANS};font-size:14px;line-height:1.55;color:${E.T.text};text-align:center">Leo Members receive every official call, injury and referee inputs, the morning after review, and the Tuesday weekly note before games start.</p>` +
      `<p style="margin:0 0 14px;font-family:${E.SANS};font-size:14px;line-height:1.55;color:${E.T.dim};text-align:center">Try it free for 7 days, then $10 a week. Cancel anytime before day 7 and pay nothing.</p>` +
      `<p style="margin:0;text-align:center"><a href="${E.SITE}/membership/#join" style="display:inline-block;background:${E.T.navy};color:#ffffff;text-decoration:none;font-family:${E.SANS};font-weight:700;font-size:15px;padding:12px 22px;border-radius:10px">Start your 7 day free trial &rarr;</a></p>`),
    E.footer({
      links: [[`${E.SITE}/nfl/results/`, "NFL graded record"], [`${E.SITE}/nba/results/`, "NBA graded record"]],
      note: "You get this because you signed up for Leo's free card. Every number is frozen before the game and graded after it, wins and losses alike."
    })
  ].filter(Boolean).join("\n");

  const text = [
    `Leo Morning Recap, ${nice}`,
    `Graded record: ${recStr} (${uStr})`,
    "",
    "INSIDE THE MEMBER BRIEF",
    ...day.wins.map(x => `- ${x.sport} WON: ${x.label} (${x.detail})`),
    "",
    "Leo Members receive every official call, injury and referee inputs, the morning after review, and the Tuesday weekly note before games start.",
    `Start your 7 day free trial (then $10 a week, cancel anytime before day 7): ${E.SITE}/membership/#join`,
    "",
    `NFL record: ${E.SITE}/nfl/results/`,
    `NBA record: ${E.SITE}/nba/results/`,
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
