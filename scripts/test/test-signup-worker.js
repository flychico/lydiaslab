#!/usr/bin/env node
"use strict";
// Runs the sign-up worker's PayPal webhook and free sign-up with every outside call faked. Sends nothing.
const assert = require("assert"), fs = require("fs"), path = require("path");
const SRC = fs.readFileSync(path.join(__dirname, "../../cloudflare-worker/signup-worker.js"), "utf8");
const OUT = process.argv[2];   // optional folder: save the two emails as HTML to look at

(async () => {
  const worker = (await import("data:text/javascript;base64," + Buffer.from(SRC).toString("base64"))).default;
  const HEAD = "subscription_id,status,email,name,plan_id,updated_at,last_event,unsub_token,welcomed_at";
  const env = { PAYPAL_CLIENT_ID: "x", PAYPAL_CLIENT_SECRET: "x", PAYPAL_WEBHOOK_ID: "x", RESEND_API_KEY: "x", EMAIL_FROM: "Leo <leo@example.com>",
    WELCOME_BCC: "owner@example.com", GITHUB_TOKEN: "x", GITHUB_REPO: "x/y", ALLOWED_ORIGIN: "https://ndhorizon.com" };
  const realError = console.error;
  let files, mails, errors;
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
  global.fetch = async (url, o = {}) => {
    url = String(url);
    if (url.includes("api.resend.com")) { mails.push(JSON.parse(o.body)); return json({ id: "1" }); }
    if (url.includes("oauth2/token")) return json({ access_token: "t" });
    if (url.includes("verify-webhook-signature")) return json({ verification_status: "SUCCESS" });
    if (url.includes("api.github.com")) {
      const f = decodeURIComponent(url.split("/contents/")[1].split("?")[0]);
      if (o.method === "PUT") { files[f] = Buffer.from(JSON.parse(o.body).content, "base64").toString(); return json({}); }
      return f in files ? json({ sha: "s", content: Buffer.from(files[f]).toString("base64") }) : json({}, 404);
    }
    throw new Error("unexpected call: " + url);
  };
  const memberFile = [...SRC.matchAll(/MEMBERS_PATH\s*=\s*"([^"]+)"/g)][0][1];
  const start = rows => { files = { [memberFile]: [HEAD, ...rows].join("\n") + "\n" }; mails = []; errors = []; console.error = (...a) => errors.push(a.join(" ")); };
  const failed = async id => {
    const r = await worker.fetch(new Request("https://signup.ndhorizon.com/paypal", { method: "POST",
      body: JSON.stringify({ event_type: "BILLING.SUBSCRIPTION.PAYMENT.FAILED", resource: { id, subscriber: {} } }) }), env, { waitUntil() {} });
    assert.strictEqual(r.status, 200, await r.text());
  };
  const row = (id, status, email) => `${id},${status},${email},Sam Reader,P-1,2026-12-22T00:00:00Z,X,tok1,2026-12-22T00:00:00Z`;

  start([row("I-A", "active", "sam@example.com")]);
  await failed("I-A");
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(mails.length, 1, "an active member whose payment fails gets one email");
  assert.deepStrictEqual([mails[0].to, mails[0].bcc], [["sam@example.com"], ["owner@example.com"]]);
  assert(/font-family:'Onest'/.test(mails[0].html) && !/undefined/.test(mails[0].html + mails[0].text));
  assert(/I-A,payment_failed,/.test(files[memberFile]));
  const failMail = mails[0];
  await failed("I-A");
  assert.strictEqual(mails.length, 1, "a second failure sends nothing");

  start([row("I-A", "cancelled", "sam@example.com")]);
  await failed("I-A");
  assert.strictEqual(mails.length, 0, "a cancelled member gets nothing");

  start([row("I-A", "active", "sam@example.com"), row("I-B", "active", "sam@example.com")]);
  await failed("I-A");
  assert.strictEqual(mails.length, 0, "a member with another active membership gets nothing");
  assert.deepStrictEqual(errors, []);

  // Free sign-up: the welcome builds, carries the owner copy, and keeps the unsubscribe link.
  start([]);
  const fd = new URLSearchParams({ list: "free", name: "Sam Reader", email: "sam@example.com" });
  const r = await worker.fetch(new Request("https://signup.ndhorizon.com/", { method: "POST", headers: { Origin: "https://ndhorizon.com", Accept: "application/json",
    "Content-Type": "application/x-www-form-urlencoded" }, body: fd }), env, { waitUntil() {} });
  const body = await r.text();
  const w = mails.find(m => /^Welcome to Leo/.test(m.subject));
  console.error = realError;
  assert(w, `no free welcome (HTTP ${r.status} ${body}; ${errors.join("; ")})`);
  assert.deepStrictEqual(w.bcc, ["owner@example.com"]);
  assert(/unsubscribe/i.test(w.html) && !/undefined/.test(w.html + w.text));
  for (const m of [w, failMail]) assert(!/[—–!]|\b(lock|tail|too easy)\b/i.test(m.subject + m.text), "copy rules");
  if (OUT) { fs.writeFileSync(path.join(OUT, "welcome.html"), w.html); fs.writeFileSync(path.join(OUT, "failed.html"), failMail.html); }
  console.log("signup worker: ok");
})().catch(e => { console.log(e); process.exit(1); });
