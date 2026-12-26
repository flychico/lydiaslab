"use strict";

/*
 * Zero-PII 5-stage funnel measurement contract and aggregator.
 *
 * Tracks aggregate counts only across:
 *   1. visit        (GA4: funnel_visit)
 *   2. free_signup  (GA4: funnel_free_signup, alongside sign_up)
 *   3. trial_click  (GA4: funnel_trial_click)
 *   4. trial_start  (GA4: funnel_trial_start)
 *   5. paid         (GA4: funnel_paid)
 *
 * Broken down by sanitized source tag (?src=, ?utm_source=, ?ref=, referrer host).
 * Never stores, accepts, or reads personal details (emails, names, phones,
 * PayPal subscription IDs, payer IDs, IPs, or files from flychico/leo-signups).
 */

const FUNNEL_STAGES = Object.freeze([
  "visit",
  "free_signup",
  "trial_click",
  "trial_start",
  "paid"
]);

const GA4_EVENT_MAP = Object.freeze({
  visit: "funnel_visit",
  free_signup: "funnel_free_signup",
  trial_click: "funnel_trial_click",
  trial_start: "funnel_trial_start",
  paid: "funnel_paid"
});

const STAGE_BY_GA4_EVENT = Object.freeze({
  funnel_visit: "visit",
  visit: "visit",
  funnel_free_signup: "free_signup",
  free_signup: "free_signup",
  sign_up: "free_signup",
  funnel_trial_click: "trial_click",
  trial_click: "trial_click",
  funnel_trial_start: "trial_start",
  trial_start: "trial_start",
  funnel_paid: "paid",
  paid: "paid"
});

const SRC_ALIAS = Object.freeze({
  producthunt: "ph", "product-hunt": "ph", product_hunt: "ph", ph: "ph",
  twitter: "x", "x.com": "x", "t.co": "x", x: "x",
  huggingface: "hf", "hugging-face": "hf", hugging_face: "hf", hf: "hf",
  thepredictiontracker: "predtracker", predictiontracker: "predtracker", "prediction-tracker": "predtracker",
  masseyratings: "massey", "massey-ratings": "massey",
  leo_card: "email", "leo-card": "email", email: "email", newsletter: "email",
  openai: "chatgpt", chatgpt: "chatgpt", perplexity: "perplexity", claude: "claude",
  gemini: "gemini", grok: "grok", github: "github", kaggle: "kaggle",
  substack: "substack", alternativeto: "alternativeto", saashub: "saashub",
  gbp: "gbp", "google-business": "gbp", google_business: "gbp", "google-business-profile": "gbp",
  googlebusiness: "gbp", "google-post": "gbp",
  outreach: "outreach", invite: "invite", "direct-invite": "invite"
});

const PII_KEY_RE = /(email|mail|name|phone|tel|sub_?id|subscription_?id|subscriber_?id|payer|user_?id|client_?id|ip_?addr|^ip$|address|token|secret)/i;
const PII_VAL_RE = /(@|%40|mailto:|tel:|https?:\/\/|www\.|\b\d{1,3}(?:\.\d{1,3}){3}\b|\bi-[a-z0-9]{8,}\b)/i;
const PLAN_WEEKLY_ID = "p-9v0708598b332941fnmlrrzy";
const PLAN_MONTHLY_ID = "p-80k39906hm965882knma4owa";

const FUNNEL_SCHEMA = Object.freeze({
  schema_version: "1.0.0",
  zero_pii: true,
  stages: FUNNEL_STAGES,
  ga4_events: GA4_EVENT_MAP,
  allowed_dimensions: Object.freeze(["source", "date", "plan_type", "sport", "slot", "page_path"]),
  forbidden_fields: Object.freeze([
    "email", "name", "phone", "subscription_id", "subscriber_id",
    "payer_id", "ip", "user_id", "address", "token"
  ]),
  aggregate_row_shape: Object.freeze({
    source: "string (sanitized tag, max 24 chars, e.g. x, google, direct)",
    visit: "integer >= 0",
    free_signup: "integer >= 0",
    trial_click: "integer >= 0",
    trial_start: "integer >= 0",
    paid: "integer >= 0",
    rates: Object.freeze({
      visit_to_free_signup: "number | null",
      free_signup_to_trial_click: "number | null",
      trial_click_to_trial_start: "number | null",
      trial_start_to_paid: "number | null",
      visit_to_paid: "number | null"
    })
  })
});

// Server/worker-side aggregate event contract for cloudflare-worker/signup-worker.js (/paypal).
// Documented here so worker deploys remain explicit and under Lynold's control.
const WORKER_WEBHOOK_CONTRACT = Object.freeze({
  endpoint: "/paypal",
  requires_worker_deploy: true,
  zero_pii: true,
  plan_map: Object.freeze({
    "P-9V0708598B332941FNMLRRZY": "weekly_trial",
    "P-80K39906HM965882KNMA4OWA": "monthly"
  }),
  webhook_stage_mapping: Object.freeze([
    {
      paypal_event: "BILLING.SUBSCRIPTION.ACTIVATED",
      plan_type: "weekly_trial",
      funnel_stage: "trial_start",
      ga4_event: "funnel_trial_start",
      notes: "Increment anonymous daily counter by sanitized source tag (default direct). Do not send email, name, or subscription_id."
    },
    {
      paypal_event: "BILLING.SUBSCRIPTION.ACTIVATED",
      plan_type: "monthly",
      funnel_stage: "paid",
      ga4_event: "funnel_paid",
      notes: "Monthly plan charges immediately without a 7-day trial. Increment paid counter with plan_type=monthly."
    },
    {
      paypal_event: "PAYMENT.SALE.COMPLETED",
      plan_type: "weekly_trial | monthly",
      funnel_stage: "paid",
      ga4_event: "funnel_paid",
      notes: "Count only when amount.total > 0. Deduplicate retries via ephemeral webhook event_id without storing subscription_id or PII."
    }
  ]),
  counter_key_format: "YYYY-MM-DD|<stage>|<source>|<plan_type>",
  prohibited_in_counters: Object.freeze([
    "email", "name", "phone", "subscription_id", "payer_id", "ip_address"
  ])
});

function sanitizeSourceTag(raw, allowDot) {
  const s = String(raw == null ? "" : raw).trim();
  if (!s || /@|%40|mailto:|tel:|https?:|www\./i.test(s)) return "";
  if (/\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(s)) return "";
  if (/^i-[a-z0-9]{8,}$/i.test(s)) return "";
  if (s.replace(/\D/g, "").length >= 10) return "";
  const low = s.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(SRC_ALIAS, low)) return SRC_ALIAS[low];
  const clean = low
    .replace(/[\s/]+/g, "-")
    .replace(allowDot ? /[^a-z0-9:._-]/g : /[^a-z0-9:_-]/g, "")
    .replace(/^[-_.:]+|[-_.:]+$/g, "");
  if (!clean || /^i-[a-z0-9]{8,}$/i.test(clean)) return "";
  const mapped = Object.prototype.hasOwnProperty.call(SRC_ALIAS, clean) ? SRC_ALIAS[clean] : clean;
  return mapped.slice(0, 24);
}

function sanitizePath(raw) {
  const base = String(raw || "/").split(/[?#]/)[0].trim();
  if (!base || PII_VAL_RE.test(base) || base.replace(/\D/g, "").length >= 10) return "/";
  const clean = base.replace(/[^a-zA-Z0-9/._-]/g, "");
  if (!clean) return "/";
  return (clean.charAt(0) === "/" ? clean : "/" + clean).slice(0, 80);
}

function sanitizePlanType(raw) {
  const s = String(raw == null ? "" : raw).trim().toLowerCase();
  if (!s) return "unknown";
  if (s === "weekly_trial" || s === "trial" || s === "weekly" || s === PLAN_WEEKLY_ID || /week|trial/.test(s)) {
    return s === "weekly" ? "weekly" : "weekly_trial";
  }
  if (s === "monthly" || s === PLAN_MONTHLY_ID || /month/.test(s)) return "monthly";
  return "unknown";
}

function sanitizeDate(raw) {
  const s = String(raw == null ? "" : raw).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : "";
}

function containsPii(value, seen) {
  if (value == null) return false;
  if (typeof value === "string") {
    const s = value.trim();
    if (!s) return false;
    if (PII_VAL_RE.test(s)) return true;
    // Reject 10+ digit sequences (phone numbers, numeric IDs), excluding ISO timestamps.
    if (!/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)?$/.test(s) && s.replace(/\D/g, "").length >= 10) {
      return true;
    }
    return false;
  }
  if (typeof value !== "object") return false;
  const visited = seen || new Set();
  if (visited.has(value)) return false;
  visited.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (containsPii(value[i], visited)) return true;
    }
    return false;
  }
  for (const k of Object.keys(value)) {
    if (PII_KEY_RE.test(k)) return true;
    if (containsPii(value[k], visited)) return true;
  }
  return false;
}

function assertZeroPii(payload, label) {
  if (containsPii(payload)) {
    throw new Error(`Zero-PII violation detected${label ? " in " + label : ""}: personal details or forbidden identifier fields are not permitted.`);
  }
  return true;
}

function normalizeStage(raw) {
  const s = String(raw == null ? "" : raw).trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(STAGE_BY_GA4_EVENT, s) ? STAGE_BY_GA4_EVENT[s] : "";
}

function sanitizeEvent(rawEvent) {
  if (!rawEvent || typeof rawEvent !== "object") {
    throw new Error("Funnel event must be an object.");
  }
  const stage = normalizeStage(rawEvent.stage || rawEvent.funnel_stage || rawEvent.event);
  if (!stage) {
    throw new Error(`Unknown funnel stage: ${String(rawEvent.stage || rawEvent.event || "")}`);
  }
  const count = rawEvent.count == null ? 1 : Number(rawEvent.count);
  if (!Number.isFinite(count) || count < 0 || Math.floor(count) !== count) {
    throw new Error(`Invalid count for stage ${stage}: ${String(rawEvent.count)}`);
  }
  const source = sanitizeSourceTag(rawEvent.source || rawEvent.signup_source, true) || "direct";
  const date = sanitizeDate(rawEvent.date || rawEvent.day || "");
  const plan_type = rawEvent.plan_type ? sanitizePlanType(rawEvent.plan_type) : undefined;

  const clean = { stage, source, count };
  if (date) clean.date = date;
  if (plan_type) clean.plan_type = plan_type;
  assertZeroPii(clean, "sanitized event");
  return clean;
}

function emptyCounts() {
  return {
    visit: 0,
    free_signup: 0,
    trial_click: 0,
    trial_start: 0,
    paid: 0
  };
}

function safeRate(num, den) {
  if (!den || den <= 0) return null;
  return Math.round((num / den) * 10000) / 10000;
}

function computeRates(counts) {
  const c = counts || emptyCounts();
  return {
    visit_to_free_signup: safeRate(c.free_signup, c.visit),
    free_signup_to_trial_click: safeRate(c.trial_click, c.free_signup),
    trial_click_to_trial_start: safeRate(c.trial_start, c.trial_click),
    trial_start_to_paid: safeRate(c.paid, c.trial_start),
    visit_to_paid: safeRate(c.paid, c.visit)
  };
}

function aggregateEvents(records, opts) {
  const o = opts || {};
  const strict = o.strict !== false;
  const bySourceMap = new Map();
  const byDateMap = new Map();
  const totals = emptyCounts();
  let rejected = 0;

  const list = Array.isArray(records) ? records : [];
  for (let i = 0; i < list.length; i++) {
    const rec = list[i];
    if (!rec || typeof rec !== "object") {
      rejected++;
      continue;
    }
    if (strict && containsPii(rec)) {
      throw new Error(`Zero-PII violation in input record #${i}: refuse to aggregate records containing PII.`);
    }

    // Support either single-stage event rows ({ stage, source, count })
    // or pre-aggregated counter rows ({ source, visit, free_signup, trial_click, trial_start, paid }).
    const stage = normalizeStage(rec.stage || rec.funnel_stage || rec.event);
    const source = sanitizeSourceTag(rec.source || rec.signup_source, true) || "direct";
    const date = sanitizeDate(rec.date || rec.day || "");

    const applyCount = (st, n) => {
      if (!Number.isFinite(n) || n <= 0) return;
      const intN = Math.floor(n);
      if (!bySourceMap.has(source)) bySourceMap.set(source, emptyCounts());
      bySourceMap.get(source)[st] += intN;
      totals[st] += intN;
      if (date) {
        if (!byDateMap.has(date)) byDateMap.set(date, emptyCounts());
        byDateMap.get(date)[st] += intN;
      }
    };

    if (stage) {
      const n = rec.count == null ? 1 : Number(rec.count);
      if (!Number.isFinite(n) || n < 0) {
        rejected++;
        continue;
      }
      applyCount(stage, n);
    } else {
      let matchedAny = false;
      for (const st of FUNNEL_STAGES) {
        if (rec[st] != null) {
          const n = Number(rec[st]);
          if (Number.isFinite(n) && n >= 0) {
            applyCount(st, n);
            matchedAny = true;
          }
        }
      }
      if (!matchedAny) rejected++;
    }
  }

  const by_source = Array.from(bySourceMap.entries())
    .map(([source, counts]) => ({
      source,
      ...counts,
      rates: computeRates(counts)
    }))
    .sort((a, b) => (b.paid - a.paid) || (b.trial_start - a.trial_start) || (b.free_signup - a.free_signup) || (b.visit - a.visit) || a.source.localeCompare(b.source));

  const by_date = Array.from(byDateMap.entries())
    .map(([date, counts]) => ({
      date,
      ...counts,
      rates: computeRates(counts)
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const report = {
    schema_version: FUNNEL_SCHEMA.schema_version,
    zero_pii: true,
    generated_at: new Date().toISOString(),
    stages: FUNNEL_STAGES,
    totals: {
      ...totals,
      rates: computeRates(totals)
    },
    by_source,
    by_date,
    rejected_records: rejected
  };

  assertZeroPii(report, "aggregated funnel report");
  return report;
}

function fmtPct(rate) {
  return rate == null ? "-" : (rate * 100).toFixed(1) + "%";
}

function formatMarkdownReport(report) {
  const lines = [];
  lines.push("# Leo Funnel Report (Zero-PII)");
  lines.push("");
  lines.push(`Generated: ${report.generated_at}`);
  lines.push("");
  lines.push("## Totals");
  lines.push("");
  lines.push("| Visit | Free Sign-Up | Trial Click | Trial Start | Paid | Visit to Free | Trial Start to Paid | Visit to Paid |");
  lines.push("| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  const t = report.totals || emptyCounts();
  const r = t.rates || computeRates(t);
  lines.push(`| ${t.visit} | ${t.free_signup} | ${t.trial_click} | ${t.trial_start} | ${t.paid} | ${fmtPct(r.visit_to_free_signup)} | ${fmtPct(r.trial_start_to_paid)} | ${fmtPct(r.visit_to_paid)} |`);
  lines.push("");
  lines.push("## By Source");
  lines.push("");
  lines.push("| Source | Visit | Free Sign-Up | Trial Click | Trial Start | Paid | Visit to Free | Trial Start to Paid |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const row of (report.by_source || [])) {
    lines.push(`| ${row.source} | ${row.visit} | ${row.free_signup} | ${row.trial_click} | ${row.trial_start} | ${row.paid} | ${fmtPct(row.rates.visit_to_free_signup)} | ${fmtPct(row.rates.trial_start_to_paid)} |`);
  }
  if (!report.by_source || !report.by_source.length) {
    lines.push("| (no events yet) | 0 | 0 | 0 | 0 | 0 | - | - |");
  }
  return lines.join("\n") + "\n";
}

module.exports = {
  FUNNEL_STAGES,
  GA4_EVENT_MAP,
  STAGE_BY_GA4_EVENT,
  FUNNEL_SCHEMA,
  WORKER_WEBHOOK_CONTRACT,
  sanitizeSourceTag,
  sanitizePath,
  sanitizePlanType,
  sanitizeDate,
  containsPii,
  assertZeroPii,
  normalizeStage,
  sanitizeEvent,
  emptyCounts,
  computeRates,
  aggregateEvents,
  formatMarkdownReport
};
