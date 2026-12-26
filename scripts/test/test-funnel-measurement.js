#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const M = require("../lib/funnel-metrics");
const CLI = require("../build-funnel-report");

const APP_JS_PATH = path.join(__dirname, "..", "..", "js", "app.js");
const APP_JS_SRC = fs.readFileSync(APP_JS_PATH, "utf8");

function makeStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); }
  };
}

function loadAppInSandbox(opts) {
  const o = opts || {};
  const gtagCalls = [];
  const docListeners = {};
  const winListeners = {};
  const observers = [];
  const elementsById = o.elementsById || {};

  const sessionStorage = o.sessionStorage || makeStorage();
  const localStorage = o.localStorage || makeStorage();

  const document = {
    referrer: o.referrer || "",
    activeElement: o.activeElement || null,
    documentElement: { classList: { add() {} }, scrollHeight: 1000 },
    head: { insertAdjacentHTML() {}, appendChild() {} },
    body: { insertAdjacentHTML() {}, classList: { add() {}, remove() {} } },
    getElementById(id) { return elementsById[id] || null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement() { return { style: {}, querySelector() { return { value: "", addEventListener() {}, select() {} }; } }; },
    addEventListener(type, fn) {
      if (!docListeners[type]) docListeners[type] = [];
      docListeners[type].push(fn);
    },
    removeEventListener() {}
  };

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.disconnected = false;
      observers.push(this);
    }
    observe(target) { this.target = target; }
    disconnect() { this.disconnected = true; }
    trigger() { if (!this.disconnected) this.cb(); }
  }

  const location = {
    origin: "https://ndhorizon.com",
    pathname: o.pathname || "/nfl/previews/",
    search: o.search || "",
    hash: o.hash || "",
    href: "https://ndhorizon.com" + (o.pathname || "/nfl/previews/") + (o.search || "") + (o.hash || "")
  };

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    URL,
    URLSearchParams,
    Set,
    Map,
    Promise,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    requestAnimationFrame: () => 0,
    navigator: { webdriver: !!o.webdriver },
    location,
    document,
    sessionStorage,
    localStorage,
    MutationObserver: MockMutationObserver,
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init && init.detail; },
    gtag: function (cmd, eventName, params) {
      gtagCalls.push({ cmd, eventName, params });
    },
    fetch: () => Promise.resolve({ ok: false, json: () => Promise.resolve(null) })
  };

  sandbox.window = sandbox;
  sandbox.window.addEventListener = function (type, fn) {
    if (!winListeners[type]) winListeners[type] = [];
    winListeners[type].push(fn);
  };
  sandbox.window.removeEventListener = function () {};
  sandbox.window.dispatchEvent = function () {};
  sandbox.window.matchMedia = () => ({ matches: false });

  vm.createContext(sandbox);
  vm.runInContext(APP_JS_SRC, sandbox, { filename: "js/app.js" });

  return {
    window: sandbox,
    gtagCalls,
    docListeners,
    winListeners,
    observers,
    sessionStorage,
    localStorage
  };
}

// 1. Source sanitization & PII rejection (library + browser)
{
  assert.strictEqual(M.sanitizeSourceTag("ProductHunt"), "ph");
  assert.strictEqual(M.sanitizeSourceTag("twitter"), "x");
  assert.strictEqual(M.sanitizeSourceTag("chatgpt"), "chatgpt");
  assert.strictEqual(M.sanitizeSourceTag("google-business"), "gbp");
  assert.strictEqual(M.sanitizeSourceTag("espn.com", true), "espn.com");

  // Reject PII: emails, encoded emails, mailto, tel, phones, URLs, IPv4, PayPal sub IDs
  const piiInputs = [
    "alice@example.com",
    "alice%40example.com",
    "mailto:alice@example.com",
    "tel:+15551234567",
    "555-123-4567",
    "+1 (555) 867-5309",
    "https://example.com/profile?u=1",
    "www.example.com",
    "192.168.1.42",
    "I-BW452GLLEP1G"
  ];
  for (const bad of piiInputs) {
    assert.strictEqual(M.sanitizeSourceTag(bad, true), "", `library should reject PII source: ${bad}`);
  }
}

// 2. Browser LeoFunnel: Stage 1 (visit), Stage 2 (free_signup), Stage 3 (trial_click), Stage 4 (trial_start), Stage 5 (paid)
{
  const env = loadAppInSandbox({
    pathname: "/nfl/previews/",
    search: "?src=twitter&email=secret@example.com&subscription_id=I-BW452GLLEP1G"
  });
  const LF = env.window.LeoFunnel;
  assert.ok(LF, "window.LeoFunnel must be exposed");
  assert.deepStrictEqual(Array.from(LF.STAGES), ["visit", "free_signup", "trial_click", "trial_start", "paid"]);

  // Stage 1: funnel_visit fired automatically once on load with sanitized source "x"
  const visits = env.gtagCalls.filter(c => c.eventName === "funnel_visit");
  assert.strictEqual(visits.length, 1, "funnel_visit should fire once on load");
  assert.strictEqual(visits[0].params.source, "x");
  assert.strictEqual(visits[0].params.landing_path, "/nfl/previews/");
  assert.strictEqual(visits[0].params.sport, "NFL");
  assert.strictEqual(M.containsPii(visits[0].params), false);

  // Repeat call in same session should be deduped
  assert.strictEqual(LF.trackVisit(), null, "duplicate visit in same session should be ignored");

  // Stage 2: funnel_free_signup
  const freeEv = LF.trackFreeSignup("top", "free-preview");
  assert.ok(freeEv);
  assert.strictEqual(freeEv.event, "funnel_free_signup");
  assert.strictEqual(freeEv.params.source, "x");
  assert.strictEqual(freeEv.params.slot, "top");
  assert.strictEqual(freeEv.params.list, "free-preview");
  assert.strictEqual(LF.trackFreeSignup("member", "member-email"), null, "member-email must not count as free_signup");

  // Stage 3: delegated clicks on /membership/, [data-leo-trial-cta], and ignoring /membership/samples/
  const clickHandlers = env.docListeners.click || [];
  assert.ok(clickHandlers.length > 0, "delegated click listener must be registered");

  const makeEl = (attrs, matchesMap) => ({
    id: attrs.id || "",
    getAttribute(k) { return attrs[k] || null; },
    closest(sel) {
      for (const [k, v] of Object.entries(matchesMap || {})) {
        if (sel.includes(k)) return v;
      }
      return null;
    }
  });

  // Click on a link to /membership/ -> should fire funnel_trial_click
  const memLink = makeEl({ href: "/membership/?src=post-signup#join" });
  const targetMem = makeEl({}, { "a[href]": memLink });
  clickHandlers.forEach(fn => fn({ target: targetMem }));

  // Click on /membership/samples/ -> must NOT fire funnel_trial_click
  const sampleLink = makeEl({ href: "/membership/#samples" });
  const targetSample = makeEl({}, { "a[href]": sampleLink });
  clickHandlers.forEach(fn => fn({ target: targetSample }));

  // Click on [data-leo-trial-cta] with monthly plan -> should fire funnel_trial_click
  const monthlyCta = makeEl({ "data-leo-trial-cta": "monthly", "data-leo-slot": "hero" });
  const targetMonthly = makeEl({}, { "[data-leo-trial-cta]": monthlyCta });
  clickHandlers.forEach(fn => fn({ target: targetMonthly }));

  const trialClicks = env.gtagCalls.filter(c => c.eventName === "funnel_trial_click");
  assert.strictEqual(trialClicks.length, 2, "expected 2 trial clicks (membership CTA + monthly CTA, ignoring #samples)");
  assert.strictEqual(trialClicks[0].params.source, "x");
  assert.strictEqual(trialClicks[0].params.plan_type, "weekly_trial");
  assert.strictEqual(trialClicks[1].params.plan_type, "monthly");
  assert.strictEqual(trialClicks[1].params.slot, "hero");

  // Stage 4: trackTrialStart + dedupe
  const ts1 = LF.trackTrialStart("P-9V0708598B332941FNMLRRZY");
  assert.ok(ts1);
  assert.strictEqual(ts1.params.plan_type, "weekly_trial");
  assert.strictEqual(ts1.params.source, "x");
  assert.strictEqual(LF.trackTrialStart("weekly_trial"), null, "trial_start must dedupe within session");

  // Stage 5: trackPaid + dedupe
  const paid1 = LF.trackPaid("P-80K39906HM965882KNMA4OWA");
  assert.ok(paid1);
  assert.strictEqual(paid1.params.plan_type, "monthly");
  assert.strictEqual(paid1.params.source, "x");
  assert.strictEqual(LF.trackPaid("monthly"), null, "paid must dedupe within session");

  // Defense-in-depth PII stripping in browser
  const stripped = LF.stripPiiParams({
    funnel_stage: "trial_start",
    source: "x",
    email: "user@example.com",
    name: "Jane Doe",
    subscription_id: "I-BW452GLLEP1G",
    payer_id: "PAYER123",
    ip: "10.0.0.1",
    sneaky_field: "contact jane@example.com",
    sneaky_sub: "I-99887766AABB",
    sneaky_phone: "555-867-5309",
    plan_type: "weekly_trial"
  });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(stripped)), {
    funnel_stage: "trial_start",
    source: "x",
    plan_type: "weekly_trial"
  });
}

// 3. Browser PayPal approval observer + iframe blur detection on /membership/
{
  const subSuccess = { hidden: true };
  const paypalWeeklyWrap = { id: "paypal-weekly" };
  const iframeEl = {
    tagName: "IFRAME",
    closest(sel) { return sel.includes("#paypal-weekly") ? paypalWeeklyWrap : null; }
  };

  const env = loadAppInSandbox({
    pathname: "/membership/",
    referrer: "https://www.google.com/search?q=leo+sports",
    elementsById: { "sub-success": subSuccess },
    activeElement: iframeEl
  });

  // Simulate PayPal iframe click (window blur while iframe is activeElement)
  (env.winListeners.blur || []).forEach(fn => fn());
  const clicks = env.gtagCalls.filter(c => c.eventName === "funnel_trial_click");
  assert.strictEqual(clicks.length, 1);
  assert.strictEqual(clicks[0].params.source, "google");
  assert.strictEqual(clicks[0].params.plan_type, "weekly_trial");
  assert.strictEqual(clicks[0].params.slot, "paypal-weekly");

  // Simulate PayPal onApprove -> leoDone() revealing #sub-success
  subSuccess.hidden = false;
  env.observers.forEach(obs => obs.trigger());
  const starts = env.gtagCalls.filter(c => c.eventName === "funnel_trial_start");
  assert.strictEqual(starts.length, 1, "MutationObserver should auto-track funnel_trial_start on weekly approval");
  assert.strictEqual(starts[0].params.source, "google");
  assert.strictEqual(starts[0].params.plan_type, "weekly_trial");
}

// 4. Browser PayPal monthly approval -> auto-tracks funnel_paid
{
  const subSuccess = { hidden: true };
  const paypalMonthlyWrap = { id: "paypal-monthly" };
  const iframeEl = {
    tagName: "IFRAME",
    closest(sel) { return sel.includes("#paypal-monthly") ? paypalMonthlyWrap : null; }
  };

  const env = loadAppInSandbox({
    pathname: "/membership/",
    search: "?utm_source=substack",
    elementsById: { "sub-success": subSuccess },
    activeElement: iframeEl
  });

  (env.winListeners.blur || []).forEach(fn => fn());
  subSuccess.hidden = false;
  env.observers.forEach(obs => obs.trigger());
  const paidCalls = env.gtagCalls.filter(c => c.eventName === "funnel_paid");
  assert.strictEqual(paidCalls.length, 1, "MutationObserver should auto-track funnel_paid on monthly approval");
  assert.strictEqual(paidCalls[0].params.source, "substack");
  assert.strictEqual(paidCalls[0].params.plan_type, "monthly");
}

// 5. Webdriver (prerenderer) must NOT auto-fire funnel_visit
{
  const env = loadAppInSandbox({ pathname: "/", webdriver: true });
  const visits = env.gtagCalls.filter(c => c.eventName === "funnel_visit");
  assert.strictEqual(visits.length, 0, "webdriver sessions must not inflate funnel_visit");
}

// 6. Funnel metrics aggregation, zero-PII enforcement, and CLI guardrails
{
  const events = [
    { stage: "visit", source: "twitter", date: "2026-12-25", count: 100 },
    { stage: "funnel_free_signup", source: "x", date: "2026-12-25", count: 20 },
    { stage: "trial_click", source: "x", date: "2026-12-25", count: 8 },
    { stage: "trial_start", source: "x", date: "2026-12-25", count: 4 },
    { stage: "paid", source: "x", date: "2026-12-25", count: 2 },
    { source: "google", date: "2026-12-25", visit: 50, free_signup: 5, trial_click: 2, trial_start: 1, paid: 1 }
  ];

  const report = M.aggregateEvents(events);
  assert.strictEqual(report.zero_pii, true);
  assert.strictEqual(report.totals.visit, 150);
  assert.strictEqual(report.totals.free_signup, 25);
  assert.strictEqual(report.totals.trial_click, 10);
  assert.strictEqual(report.totals.trial_start, 5);
  assert.strictEqual(report.totals.paid, 3);
  assert.strictEqual(report.totals.rates.trial_start_to_paid, 0.6);
  assert.strictEqual(report.totals.rates.visit_to_paid, 0.02);
  assert.strictEqual(report.by_source.length, 2);
  assert.strictEqual(report.by_source[0].source, "x");
  assert.strictEqual(report.by_source[1].source, "google");
  assert.strictEqual(M.assertZeroPii(report), true);

  const md = M.formatMarkdownReport(report);
  assert.ok(md.includes("| x | 100 | 20 | 8 | 4 | 2 |"));
  assert.ok(md.includes("| google | 50 | 5 | 2 | 1 | 1 |"));

  // Strict zero-PII enforcement must throw on any PII in input records
  assert.throws(() => M.aggregateEvents([{ stage: "free_signup", source: "x", email: "a@b.com" }]), /Zero-PII/);
  assert.throws(() => M.aggregateEvents([{ stage: "trial_start", source: "x", subscription_id: "I-BW452GLLEP1G" }]), /Zero-PII/);
  assert.throws(() => M.aggregateEvents([{ stage: "visit", source: "user@domain.com" }]), /Zero-PII/);
  assert.throws(() => M.aggregateEvents([{ stage: "visit", source: "x", note: "192.168.0.1" }]), /Zero-PII/);

  // CLI guardrails must refuse private repo or CSV paths
  assert.throws(() => CLI.assertSafeInputPath("/home/antigravity/flychico/leo-signups/signups/free.csv"), /Refusing/);
  assert.throws(() => CLI.assertSafeInputPath("members.csv"), /Refusing/);

  // CLI --schema outputs valid schema + worker contract
  const schemaJson = JSON.parse(CLI.runCli(["--schema"]));
  assert.strictEqual(schemaJson.schema.zero_pii, true);
  assert.deepStrictEqual(schemaJson.schema.stages, M.FUNNEL_STAGES);
  assert.strictEqual(schemaJson.worker_webhook_contract.requires_worker_deploy, true);
}

console.log("test-funnel-measurement: all passed");
