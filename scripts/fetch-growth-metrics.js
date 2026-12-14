#!/usr/bin/env node
"use strict";

/**
 * Weekly Search Console + GA4 growth metrics puller (GitHub Actions / cloud).
 *
 * Writes aggregate, zero-PII growth snapshots into data/growth/:
 *   - data/growth/latest.json
 *   - data/growth/YYYY-MM-DD.json
 *   - data/growth/history.json
 *
 * Required secrets (GitHub Actions):
 *   - GCP_SERVICE_ACCOUNT_JSON : Google Cloud service account JSON key
 *   - GA4_PROPERTY_ID          : Numeric GA4 property ID (for G-XVWTMDNBJK)
 * Optional env:
 *   - GSC_SITE_URL             : Exact GSC property (auto-discovered if omitted)
 *   - MAX_INSPECT_URLS         : Cap for URL Inspection API (default 1500; free quota 2000/day)
 *
 * Usage:
 *   node scripts/fetch-growth-metrics.js
 *   node scripts/fetch-growth-metrics.js --skip-inspect
 *   node scripts/fetch-growth-metrics.js --allow-missing-creds
 */

const fs = require("fs");
const path = require("path");
const { parseServiceAccount, getAccessToken } = require("./lib/google-auth");
const { recordJob, rebuildHealth, todayET } = require("./lib/health-status");

const ROOT = path.resolve(__dirname, "..");

const SCOPES = [
  "https://www.googleapis.com/auth/webmasters.readonly",
  "https://www.googleapis.com/auth/analytics.readonly",
];

// Explicit AI referral matching table (case-insensitive substring match on sessionSource)
const AI_REFERRAL_PATTERNS = [
  { key: "chatgpt", label: "ChatGPT", patterns: ["chatgpt.com", "chat.openai.com", "openai.com"] },
  { key: "perplexity", label: "Perplexity", patterns: ["perplexity.ai"] },
  { key: "claude", label: "Claude", patterns: ["claude.ai", "anthropic.com"] },
  { key: "gemini", label: "Gemini", patterns: ["gemini.google.com", "bard.google.com"] },
  { key: "copilot", label: "Copilot", patterns: ["copilot.microsoft.com", "edgeservices.bing.com"] },
  { key: "grok", label: "Grok", patterns: ["grok.com", "x.ai"] },
  { key: "meta_ai", label: "Meta AI", patterns: ["meta.ai"] },
  { key: "you", label: "You.com", patterns: ["you.com"] },
  { key: "phind", label: "Phind", patterns: ["phind.com"] },
  { key: "poe", label: "Poe", patterns: ["poe.com"] },
];

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith("--")) continue;
    const eq = tok.indexOf("=");
    if (eq !== -1) {
      out[tok.slice(2, eq)] = tok.slice(eq + 1);
    } else {
      const k = tok.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        out[k] = next;
        i++;
      } else {
        out[k] = true;
      }
    }
  }
  return out;
}

function shiftDate(ymd, deltaDays) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function round(num, digits = 2) {
  if (!Number.isFinite(num)) return 0;
  const p = 10 ** digits;
  return Math.round(num * p) / p;
}

function stripQueryParams(urlOrPath) {
  const s = String(urlOrPath || "").trim();
  const q = s.indexOf("?");
  const h = s.indexOf("#");
  let cut = s.length;
  if (q !== -1 && q < cut) cut = q;
  if (h !== -1 && h < cut) cut = h;
  return s.slice(0, cut) || "/";
}

function normalizePropertyId(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  return s.replace(/^properties\//i, "").trim();
}

function classifyAiSource(sessionSource) {
  const src = String(sessionSource || "").trim().toLowerCase();
  if (!src) return null;
  for (const engine of AI_REFERRAL_PATTERNS) {
    if (engine.patterns.some((p) => src === p || src.includes(p))) {
      return engine;
    }
  }
  return null;
}

function parseSitemapUrls(xmlText) {
  const urls = [];
  const re = /<loc>\s*([^<]+?)\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(xmlText)) !== null) {
    const u = m[1].trim();
    if (u && /^https?:\/\//i.test(u)) urls.push(u);
  }
  return Array.from(new Set(urls));
}

async function apiJson(url, token, options = {}, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(url, {
    method: options.method || "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch (_) {}
  if (!res.ok) {
    const msg = (data && data.error && data.error.message) || text.slice(0, 300);
    const err = new Error(`HTTP ${res.status} ${url}: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return data || {};
}

/**
 * Pick the best matching Search Console siteUrl for ndhorizon.com from sites.list.
 */
function pickGscSiteUrl(siteEntries, preferred = "") {
  const entries = Array.isArray(siteEntries) ? siteEntries : [];
  const pref = String(preferred || "").trim();
  if (pref) {
    const exact = entries.find((e) => e.siteUrl === pref);
    if (exact) return exact.siteUrl;
  }
  const priority = [
    "sc-domain:ndhorizon.com",
    "https://ndhorizon.com/",
    "https://www.ndhorizon.com/",
  ];
  for (const cand of priority) {
    const hit = entries.find((e) => e.siteUrl === cand);
    if (hit) return hit.siteUrl;
  }
  const fallback = entries.find((e) => /ndhorizon\.com/i.test(e.siteUrl || ""));
  return (fallback && fallback.siteUrl) || pref || null;
}

function summarizeSearchAnalyticsRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  let clicks = 0;
  let impressions = 0;
  let weightedPos = 0;
  for (const r of list) {
    const c = Number(r.clicks || 0);
    const imp = Number(r.impressions || 0);
    const pos = Number(r.position || 0);
    clicks += c;
    impressions += imp;
    weightedPos += pos * imp;
  }
  return {
    clicks,
    impressions,
    ctr: impressions > 0 ? round(clicks / impressions, 4) : 0,
    position: impressions > 0 ? round(weightedPos / impressions, 2) : 0,
  };
}

async function fetchSearchConsole(token, opts = {}) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const today = opts.today || todayET();
  // GSC finalizes search analytics ~2-3 days behind; use 3-day lag for stable 7d/28d windows
  const endDate = shiftDate(today, -3);
  const startDate7d = shiftDate(endDate, -6);
  const startDate28d = shiftDate(endDate, -27);

  const sitesRes = await apiJson("https://www.googleapis.com/webmasters/v3/sites", token, {}, fetchImpl);
  const siteUrl = pickGscSiteUrl(sitesRes.siteEntry, opts.siteUrl || process.env.GSC_SITE_URL || "");
  if (!siteUrl) {
    throw new Error(
      "Service account has no access to any ndhorizon.com Search Console property. Add it under Search Console -> Settings -> Users and permissions."
    );
  }

  const encodedSite = encodeURIComponent(siteUrl);
  const saUrl = `https://www.googleapis.com/webmasters/v3/sites/${encodedSite}/searchAnalytics/query`;

  const [daily7Res, daily28Res, queries7Res, pages7Res, sitemapsRes] = await Promise.all([
    apiJson(
      saUrl,
      token,
      { method: "POST", body: { startDate: startDate7d, endDate, dimensions: ["date"], rowLimit: 31 } },
      fetchImpl
    ),
    apiJson(
      saUrl,
      token,
      { method: "POST", body: { startDate: startDate28d, endDate, dimensions: ["date"], rowLimit: 60 } },
      fetchImpl
    ),
    apiJson(
      saUrl,
      token,
      { method: "POST", body: { startDate: startDate7d, endDate, dimensions: ["query"], rowLimit: 25 } },
      fetchImpl
    ),
    apiJson(
      saUrl,
      token,
      { method: "POST", body: { startDate: startDate7d, endDate, dimensions: ["page"], rowLimit: 25 } },
      fetchImpl
    ),
    apiJson(`https://www.googleapis.com/webmasters/v3/sites/${encodedSite}/sitemaps`, token, {}, fetchImpl).catch(
      (err) => ({ _error: err.message, sitemap: [] })
    ),
  ]);

  const daily7 = (daily7Res.rows || []).map((r) => ({
    date: r.keys[0],
    clicks: Number(r.clicks || 0),
    impressions: Number(r.impressions || 0),
    ctr: round(Number(r.ctr || 0), 4),
    position: round(Number(r.position || 0), 2),
  }));

  const topQueries = (queries7Res.rows || []).map((r) => ({
    query: r.keys[0],
    clicks: Number(r.clicks || 0),
    impressions: Number(r.impressions || 0),
    ctr: round(Number(r.ctr || 0), 4),
    position: round(Number(r.position || 0), 2),
  }));

  const topPages = (pages7Res.rows || []).map((r) => ({
    page: stripQueryParams(r.keys[0]),
    clicks: Number(r.clicks || 0),
    impressions: Number(r.impressions || 0),
    ctr: round(Number(r.ctr || 0), 4),
    position: round(Number(r.position || 0), 2),
  }));

  const sitemaps = (sitemapsRes.sitemap || []).map((s) => ({
    path: s.path,
    last_submitted: s.lastSubmitted || null,
    last_downloaded: s.lastDownloaded || null,
    is_pending: Boolean(s.isPending),
    warnings: Number(s.warnings || 0),
    errors: Number(s.errors || 0),
    submitted: Array.isArray(s.contents)
      ? s.contents.reduce((acc, c) => acc + Number(c.submitted || 0), 0)
      : 0,
  }));

  let indexing = { skipped: true };
  if (!opts.skipInspect) {
    indexing = await inspectSitemapUrls(token, siteUrl, {
      rootDir: opts.rootDir || ROOT,
      maxUrls: opts.maxInspectUrls || Number(process.env.MAX_INSPECT_URLS || 1500),
      concurrency: opts.inspectConcurrency || 5,
      fetchImpl,
    });
  }

  return {
    site_url: siteUrl,
    window_7d: { start_date: startDate7d, end_date: endDate, ...summarizeSearchAnalyticsRows(daily7Res.rows) },
    window_28d: { start_date: startDate28d, end_date: endDate, ...summarizeSearchAnalyticsRows(daily28Res.rows) },
    daily_7d: daily7,
    top_queries_7d: topQueries,
    top_pages_7d: topPages,
    sitemaps,
    indexing,
  };
}

/**
 * Inspect sitemap.xml URLs via the free GSC URL Inspection API (2,000/day quota).
 * Returns exact indexed count, coverage-state counts, and up to 25 unindexed priority URLs.
 */
async function inspectSitemapUrls(token, siteUrl, opts = {}) {
  const rootDir = opts.rootDir || ROOT;
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const sitemapPath = path.join(rootDir, "sitemap.xml");
  if (!fs.existsSync(sitemapPath)) {
    return { error: "sitemap.xml not found", sitemap_urls: 0, inspected_urls: 0 };
  }

  const allUrls = parseSitemapUrls(fs.readFileSync(sitemapPath, "utf8"));
  const maxUrls = Math.max(0, Math.min(allUrls.length, opts.maxUrls || 1500));
  const queue = allUrls.slice(0, maxUrls);
  const concurrency = Math.max(1, Math.min(10, opts.concurrency || 5));

  let indexedPages = 0;
  let notIndexedPages = 0;
  let errorCount = 0;
  let permissionBlocked = false;
  const coverageStates = {};
  const unindexedSample = [];

  let cursor = 0;
  async function worker() {
    while (cursor < queue.length && !permissionBlocked) {
      const idx = cursor++;
      const inspectionUrl = queue[idx];
      try {
        const res = await apiJson(
          "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect",
          token,
          { method: "POST", body: { inspectionUrl, siteUrl } },
          fetchImpl
        );
        const st = res.inspectionResult && res.inspectionResult.indexStatusResult;
        const verdict = (st && st.verdict) || "UNKNOWN";
        const coverage = (st && st.coverageState) || "Unknown";
        coverageStates[coverage] = (coverageStates[coverage] || 0) + 1;
        if (verdict === "PASS") {
          indexedPages++;
        } else {
          notIndexedPages++;
          if (unindexedSample.length < 25) {
            unindexedSample.push({ url: inspectionUrl, coverage_state: coverage });
          }
        }
      } catch (err) {
        if (err.status === 403) {
          permissionBlocked = true;
          errorCount++;
          return;
        }
        errorCount++;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  if (permissionBlocked) {
    return {
      sitemap_urls: allUrls.length,
      inspected_urls: indexedPages + notIndexedPages,
      indexed_pages: null,
      error:
        "URL Inspection API returned 403. Grant the service account 'Full' permission in Search Console -> Settings -> Users and permissions.",
    };
  }

  return {
    sitemap_urls: allUrls.length,
    inspected_urls: indexedPages + notIndexedPages,
    indexed_pages: indexedPages,
    not_indexed_pages: notIndexedPages,
    inspect_errors: errorCount,
    indexed_pct: allUrls.length > 0 ? round((indexedPages / allUrls.length) * 100, 1) : 0,
    coverage_states: coverageStates,
    unindexed_sample: unindexedSample,
  };
}

function summarizeGa4Totals(report) {
  const row = (report && Array.isArray(report.rows) && report.rows[0]) || null;
  const vals = (row && row.metricValues) || [];
  return {
    active_users: Number((vals[0] && vals[0].value) || 0),
    total_users: Number((vals[1] && vals[1].value) || 0),
    sessions: Number((vals[2] && vals[2].value) || 0),
    engaged_sessions: Number((vals[3] && vals[3].value) || 0),
    screen_page_views: Number((vals[4] && vals[4].value) || 0),
  };
}

function summarizeAiReferrals(sourceRows) {
  const byEngine = {};
  let aiSessions = 0;
  let aiUsers = 0;
  const rawSources = [];

  for (const r of sourceRows) {
    const engine = classifyAiSource(r.source);
    if (!engine) continue;
    aiSessions += r.sessions;
    aiUsers += r.active_users;
    if (!byEngine[engine.key]) {
      byEngine[engine.key] = { key: engine.key, label: engine.label, sessions: 0, active_users: 0 };
    }
    byEngine[engine.key].sessions += r.sessions;
    byEngine[engine.key].active_users += r.active_users;
    rawSources.push(r);
  }

  return {
    sessions: aiSessions,
    active_users: aiUsers,
    by_engine: Object.values(byEngine).sort((a, b) => b.sessions - a.sessions),
    raw_sources: rawSources.sort((a, b) => b.sessions - a.sessions),
  };
}

async function fetchGa4(token, propertyIdRaw, opts = {}) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const propertyId = normalizePropertyId(propertyIdRaw);
  if (!propertyId || !/^\d+$/.test(propertyId)) {
    throw new Error(
      `Invalid GA4_PROPERTY_ID "${propertyIdRaw || ""}". Use the numeric GA4 Property ID (Admin -> Property details), not G-XVWTMDNBJK.`
    );
  }

  const runUrl = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`;
  const runReport = (body) => apiJson(runUrl, token, { method: "POST", body }, fetchImpl);

  const [totals7d, totals28d, channels7d, sources7d, landing7d, signups7d] = await Promise.all([
    runReport({
      dateRanges: [{ startDate: "7daysAgo", endDate: "yesterday" }],
      metrics: [
        { name: "activeUsers" },
        { name: "totalUsers" },
        { name: "sessions" },
        { name: "engagedSessions" },
        { name: "screenPageViews" },
      ],
    }),
    runReport({
      dateRanges: [{ startDate: "28daysAgo", endDate: "yesterday" }],
      metrics: [
        { name: "activeUsers" },
        { name: "totalUsers" },
        { name: "sessions" },
        { name: "engagedSessions" },
        { name: "screenPageViews" },
      ],
    }),
    runReport({
      dateRanges: [{ startDate: "7daysAgo", endDate: "yesterday" }],
      dimensions: [{ name: "sessionDefaultChannelGroup" }],
      metrics: [{ name: "sessions" }, { name: "activeUsers" }],
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 20,
    }),
    runReport({
      dateRanges: [{ startDate: "7daysAgo", endDate: "yesterday" }],
      dimensions: [{ name: "sessionSource" }, { name: "sessionMedium" }],
      metrics: [{ name: "sessions" }, { name: "activeUsers" }],
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 100,
    }),
    runReport({
      dateRanges: [{ startDate: "7daysAgo", endDate: "yesterday" }],
      dimensions: [{ name: "landingPagePlusQueryString" }],
      metrics: [{ name: "sessions" }, { name: "activeUsers" }],
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 50,
    }),
    runReport({
      dateRanges: [{ startDate: "7daysAgo", endDate: "yesterday" }],
      dimensions: [{ name: "sessionSource" }, { name: "sessionDefaultChannelGroup" }],
      metrics: [{ name: "eventCount" }],
      dimensionFilter: {
        filter: { fieldName: "eventName", stringFilter: { value: "sign_up" } },
      },
      orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
      limit: 50,
    }).catch(() => ({ rows: [] })),
  ]);

  const channels = (channels7d.rows || []).map((r) => ({
    channel: r.dimensionValues[0].value,
    sessions: Number(r.metricValues[0].value || 0),
    active_users: Number(r.metricValues[1].value || 0),
  }));

  const sources = (sources7d.rows || []).map((r) => ({
    source: r.dimensionValues[0].value,
    medium: r.dimensionValues[1].value,
    sessions: Number(r.metricValues[0].value || 0),
    active_users: Number(r.metricValues[1].value || 0),
  }));

  // Collapse query strings out of landing pages so zero tokens/params ever enter the public repo
  const landingAgg = new Map();
  for (const r of landing7d.rows || []) {
    const cleanPath = stripQueryParams(r.dimensionValues[0].value);
    const cur = landingAgg.get(cleanPath) || { path: cleanPath, sessions: 0, active_users: 0 };
    cur.sessions += Number(r.metricValues[0].value || 0);
    cur.active_users += Number(r.metricValues[1].value || 0);
    landingAgg.set(cleanPath, cur);
  }
  const topLandingPages = Array.from(landingAgg.values())
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 25);

  const signupBySource = (signups7d.rows || []).map((r) => ({
    source: r.dimensionValues[0].value,
    channel: r.dimensionValues[1].value,
    sign_ups: Number(r.metricValues[0].value || 0),
  }));
  const totalSignups7d = signupBySource.reduce((acc, r) => acc + r.sign_ups, 0);

  return {
    property_id: propertyId,
    window_7d: { range: "7daysAgo..yesterday", ...summarizeGa4Totals(totals7d) },
    window_28d: { range: "28daysAgo..yesterday", ...summarizeGa4Totals(totals28d) },
    channels_7d: channels,
    top_sources_7d: sources.slice(0, 40),
    ai_referrals_7d: summarizeAiReferrals(sources),
    top_landing_pages_7d: topLandingPages,
    sign_ups_7d: { total: totalSignups7d, by_source: signupBySource },
  };
}

function updateHistoryFile(historyPath, snapshot) {
  let history = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(historyPath, "utf8"));
    if (Array.isArray(parsed)) history = parsed;
  } catch (_) {}

  const row = {
    date: snapshot.date_et,
    generated_utc: snapshot.generated_utc,
    ga4_active_users_7d: snapshot.ga4 ? snapshot.ga4.window_7d.active_users : null,
    ga4_sessions_7d: snapshot.ga4 ? snapshot.ga4.window_7d.sessions : null,
    ai_referral_sessions_7d: snapshot.ga4 ? snapshot.ga4.ai_referrals_7d.sessions : null,
    ga4_sign_ups_7d: snapshot.ga4 ? snapshot.ga4.sign_ups_7d.total : null,
    gsc_clicks_7d: snapshot.gsc ? snapshot.gsc.window_7d.clicks : null,
    gsc_impressions_7d: snapshot.gsc ? snapshot.gsc.window_7d.impressions : null,
    gsc_position_7d: snapshot.gsc ? snapshot.gsc.window_7d.position : null,
    gsc_indexed_pages:
      snapshot.gsc && snapshot.gsc.indexing && typeof snapshot.gsc.indexing.indexed_pages === "number"
        ? snapshot.gsc.indexing.indexed_pages
        : null,
    gsc_sitemap_urls:
      snapshot.gsc && snapshot.gsc.indexing && typeof snapshot.gsc.indexing.sitemap_urls === "number"
        ? snapshot.gsc.indexing.sitemap_urls
        : null,
  };

  const idx = history.findIndex((h) => h.date === row.date);
  if (idx >= 0) history[idx] = row;
  else history.push(row);
  history.sort((a, b) => String(a.date).localeCompare(String(b.date)));

  fs.mkdirSync(path.dirname(historyPath), { recursive: true });
  fs.writeFileSync(historyPath, JSON.stringify(history, null, 2) + "\n", "utf8");
  return history;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const now = new Date();
  const dateEt = typeof args.date === "string" && args.date ? args.date : todayET(now);

  const rawKey = process.env.GCP_SERVICE_ACCOUNT_JSON || "";
  const ga4PropertyId = normalizePropertyId(process.env.GA4_PROPERTY_ID || "");

  if (!rawKey.trim()) {
    const msg =
      "GCP_SERVICE_ACCOUNT_JSON secret is not configured yet. Add GCP_SERVICE_ACCOUNT_JSON and GA4_PROPERTY_ID in GitHub repo secrets and grant the service account access in Search Console (Full) + GA4 (Viewer).";
    if (args["allow-missing-creds"]) {
      console.log(`::warning::${msg}`);
      return;
    }
    console.error(`ERROR: ${msg}`);
    process.exit(1);
  }

  const creds = parseServiceAccount(rawKey);
  const token = await getAccessToken(creds, SCOPES);

  const errors = [];
  let gsc = null;
  let ga4 = null;

  try {
    gsc = await fetchSearchConsole(token, {
      today: dateEt,
      skipInspect: Boolean(args["skip-inspect"]),
      rootDir: ROOT,
    });
  } catch (err) {
    errors.push(`gsc: ${err.message}`);
    console.error(`::warning::GSC pull failed: ${err.message}`);
  }

  if (ga4PropertyId) {
    try {
      ga4 = await fetchGa4(token, ga4PropertyId);
    } catch (err) {
      errors.push(`ga4: ${err.message}`);
      console.error(`::warning::GA4 pull failed: ${err.message}`);
    }
  } else {
    errors.push("ga4: GA4_PROPERTY_ID secret is not set.");
    console.error("::warning::GA4_PROPERTY_ID secret is not set; skipping GA4 pull.");
  }

  if (!gsc && !ga4) {
    throw new Error(`Both GSC and GA4 pulls failed: ${errors.join(" | ")}`);
  }

  const snapshot = {
    schema_version: 1,
    date_et: dateEt,
    generated_utc: now.toISOString(),
    gsc,
    ga4,
    errors: errors.length ? errors : undefined,
  };

  const outDir = path.join(ROOT, "data", "growth");
  fs.mkdirSync(outDir, { recursive: true });
  const datedPath = path.join(outDir, `${dateEt}.json`);
  const latestPath = path.join(outDir, "latest.json");
  const historyPath = path.join(outDir, "history.json");

  fs.writeFileSync(datedPath, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
  fs.writeFileSync(latestPath, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
  updateHistoryFile(historyPath, snapshot);

  recordJob(
    "growth_metrics",
    {
      status: errors.length ? "partial" : "ok",
      slate_date: dateEt,
      workflow: "growth-metrics.yml",
      run_id: process.env.GITHUB_RUN_ID || undefined,
      note: errors.length ? errors.join("; ") : undefined,
    },
    ROOT,
    now
  );
  rebuildHealth(ROOT, now);

  console.log(
    `Growth snapshot saved -> data/growth/${dateEt}.json & latest.json` +
      (ga4 ? ` | GA4 7d users=${ga4.window_7d.active_users}, sessions=${ga4.window_7d.sessions}, ai=${ga4.ai_referrals_7d.sessions}` : "") +
      (gsc ? ` | GSC 7d clicks=${gsc.window_7d.clicks}, impr=${gsc.window_7d.impressions}, indexed=${gsc.indexing.indexed_pages ?? "n/a"}/${gsc.indexing.sitemap_urls ?? "n/a"}` : "")
  );
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err && err.stack ? err.stack : String(err));
    process.exit(1);
  });
}

module.exports = {
  AI_REFERRAL_PATTERNS,
  classifyAiSource,
  normalizePropertyId,
  parseSitemapUrls,
  pickGscSiteUrl,
  stripQueryParams,
  summarizeSearchAnalyticsRows,
  summarizeAiReferrals,
  fetchSearchConsole,
  fetchGa4,
  inspectSitemapUrls,
  updateHistoryFile,
};
