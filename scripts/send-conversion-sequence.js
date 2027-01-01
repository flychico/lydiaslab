#!/usr/bin/env node
/**
 * Runner & preview CLI for Leo's Free-to-Trial and Trial-to-Paid email sequences.
 *
 * Modes:
 *   node scripts/send-conversion-sequence.js --dry                    print all 7 steps, send nothing
 *   node scripts/send-conversion-sequence.js --html=/tmp/leo-seq      write HTML previews, send nothing
 *   node scripts/send-conversion-sequence.js --run --dry              evaluate live cohorts, send nothing
 *   node scripts/send-conversion-sequence.js --test                   send 1 test copy of each step to AUDIT_EMAIL
 *   node scripts/send-conversion-sequence.js --run --approved-by="..." send due steps to eligible readers & save zero-PII dedup state
 */
"use strict";
const fs = require("fs");
const path = require("path");
const SEQ = require("./lib/conversion-sequence-email");

const ROOT = path.join(__dirname, "..");
const STATE_FILE = path.join(ROOT, "data/email-log/conversion-sequence-state.json");
const OWNER = "flychico";
const SIGNUPS_REPO = "leo-signups";
const WORKER = "https://leo-signup.lynoldmercado.workers.dev";

const args = process.argv.slice(2);
const flag = f => args.includes(f);
const opt = k => (args.find(a => a.startsWith(`--${k}=`)) || "").slice(k.length + 3);

const STEP = opt("step");
const DATE = opt("date") || "";
const NAME = opt("name") || "Reader";
const HTML_DIR = opt("html");
const RUN = flag("--run");
const DRY = flag("--dry");
const TEST = flag("--test");
const SEND = flag("--send");
const TO = opt("to").trim();
const APPROVED_BY = (opt("approved-by") || process.env.APPROVED_BY || "").trim();

function parseCsvLine(line) {
  const out = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

async function readPrivateCsv(token, relPath) {
  const res = await fetch(`https://api.github.com/repos/${OWNER}/${SIGNUPS_REPO}/contents/${relPath}?ref=main`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github.raw+json",
      "User-Agent": "leo-conversion-sequence",
      "X-GitHub-Api-Version": "2022-11-28"
    }
  });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`leo-signups ${relPath}: HTTP ${res.status}`);
  const lines = (await res.text()).split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return [];
  const head = parseCsvLine(lines[0]);
  return lines.slice(1).map(l => {
    const f = parseCsvLine(l);
    const o = {};
    head.forEach((h, i) => { o[h] = (f[i] || "").trim(); });
    return o;
  });
}

function addUnsubscribe(body, email, token) {
  if (!token) return body;
  const url = `${WORKER}/unsubscribe?e=${encodeURIComponent(email)}&t=${token}`;
  return {
    ...body,
    html: body.html.replace(/To unsubscribe, reply with &ldquo;unsubscribe&rdquo;\./i, `<a href="${url}" style="color:#675D4F;text-decoration:underline">Unsubscribe</a>`),
    text: body.text.replace(/Reply "unsubscribe" to stop these emails\./i, `Unsubscribe: ${url}`),
    headers: { ...(body.headers || {}), "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
  };
}

async function sendResend(payload) {
  const key = (process.env.RESEND_API_KEY || "").trim();
  const from = (process.env.EMAIL_FROM || "").trim();
  if (!key || !from) throw new Error("Missing RESEND_API_KEY or EMAIL_FROM.");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      reply_to: (process.env.EMAIL_REPLY_TO || "support@ndhorizon.com").trim(),
      ...payload
    })
  });
  if (!res.ok) throw new Error(`Resend HTTP ${res.status}: ${await res.text()}`);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  // Mode 1: HTML preview export (no network, no sends)
  if (HTML_DIR) {
    const items = STEP ? [SEQ.buildStep(STEP, { firstName: NAME, date: DATE })] : SEQ.buildAll({ firstName: NAME, date: DATE });
    fs.mkdirSync(HTML_DIR, { recursive: true });
    for (const item of items) {
      const bad = SEQ.copyCheck([item.subject, item.preheader, item.text]);
      if (bad.length) throw new Error(`Copy check failed for ${item.id}: ${bad.join("; ")}`);
      const fp = path.join(HTML_DIR, `${item.id}.html`);
      fs.writeFileSync(fp, item.html);
      console.log(`Wrote ${fp} (${Buffer.byteLength(item.html)} bytes) | ${item.subject}`);
    }
    return;
  }

  // Mode 2: Test send to owner AUDIT_EMAIL only
  if (TEST) {
    const audit = (process.env.AUDIT_EMAIL || TO).trim();
    if (!audit) throw new Error("Missing AUDIT_EMAIL (or --to=...) for --test.");
    const items = STEP ? [SEQ.buildStep(STEP, { firstName: "Lynold", date: DATE })] : SEQ.buildAll({ firstName: "Lynold", date: DATE });
    for (const item of items) {
      const bad = SEQ.copyCheck([item.subject, item.preheader, item.text]);
      if (bad.length) throw new Error(`Copy check failed for ${item.id}: ${bad.join("; ")}`);
      await sendResend({ to: [audit], subject: `[TEST ${item.id}] ${item.subject}`, html: item.html, text: item.text });
      await sleep(650);
    }
    console.log(`Sent ${items.length} test email(s) to owner inbox.`);
    return;
  }

  // Mode 3: Automated daily cohort run (--run)
  if (RUN) {
    const token = (process.env.LEO_SIGNUPS_TOKEN || "").trim();
    if (!token) throw new Error("Missing LEO_SIGNUPS_TOKEN for --run.");
    const [freeRows, memberRows, membersRows, unsubRows] = await Promise.all([
      readPrivateCsv(token, "signups/free.csv"),
      readPrivateCsv(token, "signups/member.csv"),
      readPrivateCsv(token, "signups/members.csv"),
      readPrivateCsv(token, "signups/unsubscribed.csv")
    ]);
    const state = SEQ.loadState(STATE_FILE);
    const queue = SEQ.planDueSends({ freeRows, memberRows, membersRows, unsubRows, state });
    const byStep = {};
    for (const q of queue) byStep[q.stepId] = (byStep[q.stepId] || 0) + 1;
    console.log(`Conversion sequence cohort check: ${queue.length} due (${JSON.stringify(byStep)}).`);

    if (DRY) {
      console.log("Dry run (--dry): zero emails sent, state untouched.");
      return;
    }
    if (!APPROVED_BY) {
      console.error('Refusing to send: --run requires --approved-by="Lynold, YYYY-MM-DD" (or pass --dry).');
      process.exit(1);
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    let sentCount = 0;
    const sentByStep = {};
    for (const q of queue) {
      const firstName = String(q.firstName || "").trim().split(/\s+/)[0] || "";
      const item = SEQ.buildStep(q.stepId, { firstName, date: DATE || todayStr });
      const bad = SEQ.copyCheck([item.subject, item.preheader, item.text]);
      if (bad.length) throw new Error(`Copy check failed for ${item.id}: ${bad.join("; ")}`);
      const payload = addUnsubscribe({ to: [q.email], subject: item.subject, html: item.html, text: item.text }, q.email, q.unsubToken);
      await sendResend(payload);
      if (!state.sent[q.hash]) state.sent[q.hash] = {};
      state.sent[q.hash][q.stepId] = todayStr;
      sentCount++;
      sentByStep[q.stepId] = (sentByStep[q.stepId] || 0) + 1;
      await sleep(650);
    }
    if (sentCount > 0) {
      state.history.push({ date: todayStr, sent: sentCount, by_step: sentByStep, approved_by: APPROVED_BY });
      SEQ.saveState(STATE_FILE, state);
    }
    console.log(`Conversion sequence run complete: sent ${sentCount} email(s) (${JSON.stringify(sentByStep)}).`);
    return;
  }

  // Mode 4: Single explicit step send (--send)
  if (SEND) {
    if (!APPROVED_BY || !TO || !STEP) {
      console.error('Refusing to send: --send requires --step=<id>, --to=<email>, and --approved-by="Lynold, YYYY-MM-DD".');
      process.exit(1);
    }
    const item = SEQ.buildStep(STEP, { firstName: NAME, date: DATE });
    const bad = SEQ.copyCheck([item.subject, item.preheader, item.text]);
    if (bad.length) throw new Error(`Copy check failed for ${item.id}: ${bad.join("; ")}`);
    await sendResend({ to: [TO], subject: item.subject, html: item.html, text: item.text });
    console.log(`Sent [${item.id}] to 1 recipient (approved by ${APPROVED_BY}).`);
    return;
  }

  // Default: Dry-run text printout (zero sends)
  const items = STEP ? [SEQ.buildStep(STEP, { firstName: NAME, date: DATE })] : SEQ.buildAll({ firstName: NAME, date: DATE });
  for (const item of items) {
    const bad = SEQ.copyCheck([item.subject, item.preheader, item.text]);
    if (bad.length) throw new Error(`Copy check failed for ${item.id}: ${bad.join("; ")}`);
    console.log(`\n=== [${item.id}] (${item.sequence}, Day ${item.day}) ===`);
    console.log(`Subject:   ${item.subject}`);
    console.log(`Preheader: ${item.preheader}`);
    console.log(`HTML size: ${Buffer.byteLength(item.html)} bytes`);
    console.log("---");
    console.log(item.text);
  }
  console.log(`\nDry run complete (${items.length} step${items.length === 1 ? "" : "s"}). Nothing sent.`);
})().catch(err => {
  console.error(err);
  process.exit(1);
});
