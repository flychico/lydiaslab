#!/usr/bin/env node
/**
 * Dry-run & preview CLI for Leo's Free-to-Trial and Trial-to-Paid email sequences.
 *
 * Strictly DRAFT-ONLY by default. Refuses to send unless explicitly passed
 * --send --approved-by="Lynold, YYYY-MM-DD" --to=<address> --step=<id>.
 *
 * Usage:
 *   node scripts/send-conversion-sequence.js --dry
 *   node scripts/send-conversion-sequence.js --step=free-day-2 --dry
 *   node scripts/send-conversion-sequence.js --html=/tmp/leo-seq
 */
"use strict";
const fs = require("fs");
const path = require("path");
const SEQ = require("./lib/conversion-sequence-email");

const args = process.argv.slice(2);
const flag = f => args.includes(f);
const opt = k => (args.find(a => a.startsWith(`--${k}=`)) || "").slice(k.length + 3);

const STEP = opt("step");
const DATE = opt("date") || "";
const NAME = opt("name") || "Reader";
const HTML_DIR = opt("html");
const SEND = flag("--send");
const TO = opt("to").trim();
const APPROVED_BY = (opt("approved-by") || "").trim();

(async () => {
  const items = STEP ? [SEQ.buildStep(STEP, { firstName: NAME, date: DATE })] : SEQ.buildAll({ firstName: NAME, date: DATE });

  for (const item of items) {
    const bad = SEQ.copyCheck([item.subject, item.preheader, item.text]);
    if (bad.length) {
      console.error(`Copy check failed for ${item.id}:\n  - ${bad.join("\n  - ")}`);
      process.exit(1);
    }
  }

  if (HTML_DIR) {
    fs.mkdirSync(HTML_DIR, { recursive: true });
    for (const item of items) {
      const fp = path.join(HTML_DIR, `${item.id}.html`);
      fs.writeFileSync(fp, item.html);
      console.log(`Wrote ${fp} (${Buffer.byteLength(item.html)} bytes) | Subject: ${item.subject}`);
    }
    return;
  }

  if (!SEND) {
    for (const item of items) {
      console.log(`\n=== [${item.id}] (${item.sequence}, Day ${item.day}) ===`);
      console.log(`Subject:   ${item.subject}`);
      console.log(`Preheader: ${item.preheader}`);
      console.log(`HTML size: ${Buffer.byteLength(item.html)} bytes`);
      console.log("---");
      console.log(item.text);
    }
    console.log(`\nDry run complete (${items.length} step${items.length === 1 ? "" : "s"}). Nothing sent.`);
    return;
  }

  if (!APPROVED_BY || !TO || !STEP) {
    console.error('Refusing to send: --send requires --step=<id>, --to=<email>, and --approved-by="Lynold, YYYY-MM-DD".');
    process.exit(1);
  }
  const key = process.env.RESEND_API_KEY || "";
  const from = process.env.EMAIL_FROM || "";
  if (!key || !from) {
    console.error("Missing RESEND_API_KEY or EMAIL_FROM.");
    process.exit(1);
  }
  const item = items[0];
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [TO],
      reply_to: process.env.EMAIL_REPLY_TO || "support@ndhorizon.com",
      subject: item.subject,
      html: item.html,
      text: item.text
    })
  });
  if (!res.ok) {
    console.error(`Resend failed: HTTP ${res.status} ${await res.text()}`);
    process.exit(1);
  }
  console.log(`Sent [${item.id}] to 1 recipient (approved by ${APPROVED_BY}).`);
})().catch(err => {
  console.error(err);
  process.exit(1);
});
