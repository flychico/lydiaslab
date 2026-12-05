#!/usr/bin/env node
/**
 * One-off note to the FREE list (members left out), from a note file Lynold
 * approved. Built for the weekly "Inside the Member Brief" free-to-paid draft
 * (Lynold, 2026-12-04; LEO_HANDOFF.md Dec 5 entries), reusable for any one-off.
 * Shared file, owned by the Leo Manager chat. Modeled on send-free-week-offer.js.
 *
 *   node scripts/send-free-list-note.js --file=data/free-notes/<id>.json --dry          print the email, send nothing
 *   node scripts/send-free-list-note.js --file=... --html=<out.html>                    write the HTML preview, send nothing
 *   node scripts/send-free-list-note.js --file=... --test                               one TEST copy to the AUDIT_EMAIL secret
 *   node scripts/send-free-list-note.js --file=... --send                               send to the free list, once per note id
 *
 * Note file (JSON, committed only after Lynold's OK; it is public, so it holds
 * nothing private): {
 *   "id": "2026-12-11-inside-member-brief",          once-only key, also the log name
 *   "approved_by": "Lynold, 2026-12-11",            required for --send
 *   "subject": "...", "preheader": "...",
 *   "eyebrow": "Leo · Inside the Member Brief", "title": "...", "intro": "...",
 *   "sections": [ { "heading": "...", "paragraphs": ["..."], "bullets": ["..."] } ],
 *   "cta": { "text": "Try a week for $10", "url": "https://ndhorizon.com/membership/", "note": "..." }
 * }
 *
 * Safety: --send needs approved_by and goes out 7am to 9pm ET only (--force
 * skips the hours, never the once-only log); free list minus active members;
 * each body through personalize() (unsubscribe link); the log
 * data/email-log/free-note-<id>.json stops a second send. Copy check before
 * any send: no dashes as punctuation, no exclamation marks, no "lock", no
 * "tail", no sportsbook names. Links get the email UTM tags through E.shell().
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
const FILE = opt("file");
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const EMAIL_FROM = process.env.EMAIL_FROM || "";
const EMAIL_REPLY_TO = process.env.EMAIL_REPLY_TO || "";
const LOGDIR = path.join(ROOT, "data/email-log");
const esc = E.esc;

/** Copy rules from business/ADMIN_RULES.md. Returns a list of problems. */
function copyCheck(strings) {
  const bad = [];
  const BOOKS = /\b(draftkings|fanduel|betmgm|caesars|bet365|pointsbet|espn bet|fanatics sportsbook|vegas|sportsbooks?|the books)\b/i;
  for (const s of strings) {
    if (!s) continue;
    if (/[—–]/.test(s) || /\s-\s/.test(s)) bad.push(`dash: "${s.slice(0, 60)}"`);
    if (s.includes("!")) bad.push(`exclamation mark: "${s.slice(0, 60)}"`);
    if (/\block(s|ed)?\b/i.test(s)) bad.push(`"lock": "${s.slice(0, 60)}"`);
    if (/\btail(ing)?\b/i.test(s)) bad.push(`"tail": "${s.slice(0, 60)}"`);
    if (BOOKS.test(s)) bad.push(`sportsbook name: "${s.slice(0, 60)}"`);
  }
  return bad;
}

function loadNote() {
  if (!FILE) throw new Error("--file=<note json> is required");
  const p = path.isAbsolute(FILE) ? FILE : path.join(ROOT, FILE);
  const n = JSON.parse(fs.readFileSync(p, "utf8"));
  for (const k of ["id", "subject", "title"]) if (!n[k]) throw new Error(`note is missing "${k}"`);
  if (!/^[a-z0-9-]+$/.test(n.id)) throw new Error("note id: lower case letters, digits and hyphens only");
  n.sections = n.sections || [];
  return n;
}

function build(n) {
  const html = [], text = [];
  html.push(E.header("Free card"));
  html.push(E.hero({ eyebrow: esc(n.eyebrow || "Leo"), title: esc(n.title), subtitle: esc(n.intro || "") }));
  text.push(n.title, "", ...(n.intro ? [n.intro, ""] : []));
  for (const s of n.sections) {
    const paras = (s.paragraphs || []).map(p => `<p style="margin:0 0 10px;font-size:14px;line-height:1.55">${esc(p)}</p>`).join("");
    const list = (s.bullets || []).length ? `<ul style="margin:0 0 10px;padding-left:18px;font-size:14px;line-height:1.55">${s.bullets.map(b => `<li style="margin:0 0 6px">${esc(b)}</li>`).join("")}</ul>` : "";
    html.push(E.panel(esc(s.heading || ""), paras + list));
    text.push(s.heading || "", ...(s.paragraphs || []), ...(s.bullets || []).map(b => `  ${b}`), "");
  }
  if (n.cta && n.cta.url) {
    const btn = `<p style="margin:0 0 10px"><a href="${esc(n.cta.url)}" style="display:inline-block;background:${E.T.navy};color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 20px;border-radius:10px">${esc(n.cta.text || "Join Leo")}</a></p>`;
    html.push(E.panel("Membership", (n.cta.note ? `<p style="margin:0 0 14px;font-size:14px;line-height:1.55">${esc(n.cta.note)}</p>` : "") + btn));
    text.push(...(n.cta.note ? [n.cta.note] : []), `${n.cta.text || "Join Leo"}: ${n.cta.url}`, "");
  }
  html.push(E.footer({ links: [[`${E.SITE}/nfl/results/`, "NFL record"], [`${E.SITE}/nba/results/`, "NBA record"]],
    note: "You get this because you signed up for Leo's free card. Every number is frozen before the game and graded after it, wins and losses alike." }));
  const addr = (process.env.EMAIL_POSTAL_ADDRESS || "").trim();
  text.push("Analysis and education only, not betting advice. 21+. 1-800-MY-RESET (1-800-697-3738).", ...(addr ? [addr] : []), 'Reply "unsubscribe" to stop these.');
  const strings = [n.subject, n.preheader, n.title, n.intro, n.cta && n.cta.text, n.cta && n.cta.note,
    ...n.sections.flatMap(s => [s.heading, ...(s.paragraphs || []), ...(s.bullets || [])])];
  return { subject: n.subject, text: text.join("\n"),
    html: E.shell({ title: n.subject, preheader: n.preheader || "", body: html.join("\n"), campaign: n.id }), problems: copyCheck(strings) };
}

async function send(to, e) {
  const { personalize } = require("./lib/subscribers");
  const body = { from: EMAIL_FROM, to: [to], reply_to: EMAIL_REPLY_TO || undefined, subject: (TEST ? "TEST: " : "") + e.subject, html: e.html, text: e.text };
  return fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(TEST ? body : personalize(body))
  });
}

async function main() {
  const note = loadNote();
  const email = build(note);
  if (email.problems.length) console.log(`Copy check: ${email.problems.length} problem(s)\n  ${email.problems.join("\n  ")}`);
  if (HTML) { fs.writeFileSync(HTML, email.html); console.log(`Preview written to ${HTML}. Subject: ${email.subject}`); return; }
  if (DRY || (!TEST && !SEND)) { console.log(`SUBJECT: ${email.subject}\n\n${email.text}`); if (!DRY) console.log("\n(No --test or --send given: nothing sent.)"); return; }
  if (email.problems.length) { console.log("Not sent: fix the copy problems above first."); process.exitCode = 1; return; }
  if (!RESEND_API_KEY || !EMAIL_FROM) { console.log("Not sent: RESEND_API_KEY or EMAIL_FROM not set."); process.exitCode = 1; return; }
  if (TEST) {
    const to = (process.env.AUDIT_EMAIL || "").trim();
    if (!to) { console.log("Test: AUDIT_EMAIL not set."); process.exitCode = 1; return; }
    const res = await send(to, email);
    console.log(`Test: ${res.ok ? "sent" : "failed HTTP " + res.status}.`); return;
  }
  const LOG = path.join(LOGDIR, `free-note-${note.id}.json`);
  if (fs.existsSync(LOG)) { console.log(`Note ${note.id} already sent (${path.relative(ROOT, LOG)}).`); return; }
  if (!note.approved_by) { console.log('Not sent: the note has no "approved_by" (Lynold\'s OK).'); process.exitCode = 1; return; }
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
  if (!FORCE && (now.getHours() < 7 || now.getHours() >= 21)) { console.log("Not sent: free list notes go out 7am to 9pm ET (or --force)."); return; }
  const { getList } = require("./lib/subscribers");
  const members = new Set(await getList("member-email"));
  const free = [...new Set(await getList("free-preview"))].filter(a => !members.has(a));
  let sent = 0, failed = 0;
  for (const a of free) {
    const res = await send(a, email);
    res.ok ? sent++ : (failed++, console.warn(`  send failed: HTTP ${res.status}`));
    await new Promise(r => setTimeout(r, 600));
  }
  fs.mkdirSync(LOGDIR, { recursive: true });
  fs.writeFileSync(LOG, JSON.stringify({ sent_at: new Date().toISOString(), id: note.id, subject: email.subject, approved_by: note.approved_by, list: free.length, sent, failed }, null, 2) + "\n");
  console.log(`Free list note ${note.id}: sent ${sent} of ${free.length}, failed ${failed}.`);
}

main().catch(e => { console.error("Free list note error:", e.message); process.exitCode = 1; });
