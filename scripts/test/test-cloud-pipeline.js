#!/usr/bin/env node
"use strict";

/**
 * Unit tests for cloud pipeline reliability deliverables:
 *   1. scripts/lib/health-status.js (data/status/health.json + per-job stamps)
 *   2. scripts/lib/google-auth.js (RS256 service account JWT signing & exchange)
 *   3. scripts/fetch-growth-metrics.js (GSC Search Analytics, URL Inspection, GA4 + AI referrals)
 */

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const health = require("../lib/health-status");
const gauth = require("../lib/google-auth");
const growth = require("../fetch-growth-metrics");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "leo-cloud-test-"));
}

async function run() {
  console.log("Running cloud pipeline unit tests...");

  await test("health-status writes atomic job stamps and merges email logs + game_day", () => {
    const tmp = makeTempDir();
    try {
      fs.mkdirSync(path.join(tmp, "data", "nfl"), { recursive: true });
      fs.mkdirSync(path.join(tmp, "data", "nba"), { recursive: true });
      fs.mkdirSync(path.join(tmp, "data", "email-log"), { recursive: true });

      fs.writeFileSync(
        path.join(tmp, "data", "nfl", "picks-2026-12-13.json"),
        JSON.stringify([{ game_id: "1" }, { game_id: "2" }])
      );
      fs.writeFileSync(
        path.join(tmp, "data", "nba", "picks-2026-12-13.json"),
        JSON.stringify({ games: [{ id: 10 }, { id: 11 }, { id: 12 }] })
      );
      fs.writeFileSync(path.join(tmp, "data", "mlb-offseason.json"), JSON.stringify({ offseason: true }));
      fs.writeFileSync(
        path.join(tmp, "data", "email-log", "nfl-card-2026-12-13.json"),
        JSON.stringify({ date: "2026-12-13", sent_at: "2026-12-13T14:00:00.000Z", games: 2, sent: 7, failed: 0 })
      );

      const now = new Date("2026-12-13T18:00:00.000Z"); // 1:00pm ET on Dec 13
      health.recordJob("nfl_publish", { slate_date: "2026-12-13", games: 2, workflow: "nfl-publish-picks.yml" }, tmp, now);
      health.recordJob(
        "nba_publish",
        { slate_date: "2026-12-13", games: 3, early: false, workflow: "nba-publish.yml" },
        tmp,
        new Date("2026-12-13T17:00:00.000Z")
      );
      // Subsequent early run must preserve last_full_ok_utc
      health.recordJob(
        "nba_publish",
        { slate_date: "2026-12-14", early: true, workflow: "nba-publish.yml" },
        tmp,
        new Date("2026-12-13T18:00:00.000Z")
      );

      const merged = health.rebuildHealth(tmp, now);
      assert.strictEqual(merged.today_et, "2026-12-13");
      assert.strictEqual(merged.alert_threshold_hours, 6);
      assert.strictEqual(merged.game_day.nfl.has_games, true);
      assert.strictEqual(merged.game_day.nfl.games, 2);
      assert.strictEqual(merged.game_day.nba.games, 3);
      assert.strictEqual(merged.game_day.mlb.offseason, true);
      assert.strictEqual(merged.game_day.mlb.has_games, false);
      assert.strictEqual(merged.jobs.nfl_publish.status, "ok");
      assert.strictEqual(merged.jobs.nfl_email.last_ok_utc, "2026-12-13T14:00:00.000Z");
      assert.strictEqual(merged.jobs.nfl_email.sent, 7);
      assert.strictEqual(merged.jobs.nba_publish.last_full_ok_utc, "2026-12-13T17:00:00.000Z");
      assert.strictEqual(merged.jobs.nba_publish.last_early_ok_utc, "2026-12-13T18:00:00.000Z");
      assert.strictEqual(merged.jobs.mlb_publish.status, "offseason");
      assert.ok(fs.existsSync(path.join(tmp, "data", "status", "health.json")));
      assert.ok(fs.existsSync(path.join(tmp, "data", "status", "jobs", "nfl_publish.json")));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await test("google-auth signs verifiable RS256 JWT and exchanges access token", async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });

    const rawJson = JSON.stringify({
      client_email: "leo-growth-reader@demo.iam.gserviceaccount.com",
      private_key: privateKey.replace(/\n/g, "\\n"),
    });
    const parsed = gauth.parseServiceAccount(Buffer.from(rawJson, "utf8").toString("base64"));
    assert.strictEqual(parsed.client_email, "leo-growth-reader@demo.iam.gserviceaccount.com");

    const jwt = gauth.createSignedJwt(parsed, ["https://www.googleapis.com/auth/webmasters.readonly"], 1700000000);
    const [h, p, sig] = jwt.split(".");
    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${h}.${p}`);
    verifier.end();
    const sigBuf = Buffer.from(sig.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    assert.strictEqual(verifier.verify(publicKey, sigBuf), true);

    const payload = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
    assert.strictEqual(payload.iss, "leo-growth-reader@demo.iam.gserviceaccount.com");
    assert.strictEqual(payload.exp, 1700003600);

    const token = await gauth.getAccessToken(
      parsed,
      ["https://www.googleapis.com/auth/analytics.readonly"],
      async (url, opts) => {
        assert.strictEqual(url, gauth.DEFAULT_TOKEN_URI);
        assert.ok(opts.body.includes("grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer"));
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ access_token: "ya29.mock-token" }),
        };
      }
    );
    assert.strictEqual(token, "ya29.mock-token");
  });

  await test("fetch-growth-metrics parses sitemap, classifies AI referrals, and strips query params", () => {
    assert.strictEqual(growth.normalizePropertyId("properties/123456789"), "123456789");
    assert.strictEqual(growth.stripQueryParams("/nfl/scoreboard/?src=x&email=bad"), "/nfl/scoreboard/");
    assert.strictEqual(
      growth.pickGscSiteUrl(
        [{ siteUrl: "https://ndhorizon.com/" }, { siteUrl: "sc-domain:ndhorizon.com" }],
        ""
      ),
      "sc-domain:ndhorizon.com"
    );

    const urls = growth.parseSitemapUrls(
      `<urlset><url><loc>https://ndhorizon.com/</loc></url><url><loc>https://ndhorizon.com/nba/</loc></url></urlset>`
    );
    assert.deepStrictEqual(urls, ["https://ndhorizon.com/", "https://ndhorizon.com/nba/"]);

    const ai = growth.summarizeAiReferrals([
      { source: "chatgpt.com", medium: "referral", sessions: 12, active_users: 9 },
      { source: "perplexity.ai", medium: "referral", sessions: 4, active_users: 3 },
      { source: "claude.ai", medium: "referral", sessions: 2, active_users: 2 },
      { source: "google", medium: "organic", sessions: 50, active_users: 40 },
    ]);
    assert.strictEqual(ai.sessions, 18);
    assert.strictEqual(ai.active_users, 14);
    assert.strictEqual(ai.by_engine.length, 3);
    assert.strictEqual(ai.by_engine[0].key, "chatgpt");
  });

  await test("fetch-growth-metrics end-to-end mocked GSC + GA4 + 403 URL Inspection fallback", async () => {
    const tmp = makeTempDir();
    try {
      fs.writeFileSync(
        path.join(tmp, "sitemap.xml"),
        `<urlset><url><loc>https://ndhorizon.com/</loc></url><url><loc>https://ndhorizon.com/nba/</loc></url></urlset>`
      );

      const mockFetch = async (url, opts) => {
        const body = opts && opts.body ? JSON.parse(opts.body) : {};
        if (url.endsWith("/webmasters/v3/sites")) {
          return { ok: true, status: 200, text: async () => JSON.stringify({ siteEntry: [{ siteUrl: "sc-domain:ndhorizon.com" }] }) };
        }
        if (url.includes("/searchAnalytics/query")) {
          if (body.dimensions[0] === "date") {
            return {
              ok: true,
              status: 200,
              text: async () => JSON.stringify({ rows: [{ keys: ["2026-12-10"], clicks: 8, impressions: 240, ctr: 0.0333, position: 14.2 }] }),
            };
          }
          if (body.dimensions[0] === "query") {
            return {
              ok: true,
              status: 200,
              text: async () => JSON.stringify({ rows: [{ keys: ["nfl model picks"], clicks: 4, impressions: 80, ctr: 0.05, position: 8.5 }] }),
            };
          }
          return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({ rows: [{ keys: ["https://ndhorizon.com/?src=test"], clicks: 5, impressions: 100, ctr: 0.05, position: 9.1 }] }),
          };
        }
        if (url.includes("/sitemaps")) {
          return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({ sitemap: [{ path: "https://ndhorizon.com/sitemap.xml", contents: [{ submitted: "522" }] }] }),
          };
        }
        if (url.includes("/urlInspection/index:inspect")) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                inspectionResult: {
                  indexStatusResult: {
                    verdict: body.inspectionUrl === "https://ndhorizon.com/" ? "PASS" : "NEUTRAL",
                    coverageState:
                      body.inspectionUrl === "https://ndhorizon.com/"
                        ? "Submitted and indexed"
                        : "Crawled - currently not indexed",
                  },
                },
              }),
          };
        }
        if (url.includes(":runReport")) {
          const dims = (body.dimensions || []).map((d) => d.name);
          if (!dims.length) {
            return {
              ok: true,
              status: 200,
              text: async () =>
                JSON.stringify({
                  rows: [{ metricValues: [{ value: "215" }, { value: "220" }, { value: "350" }, { value: "190" }, { value: "610" }] }],
                }),
            };
          }
          if (dims[0] === "sessionDefaultChannelGroup") {
            return {
              ok: true,
              status: 200,
              text: async () => JSON.stringify({ rows: [{ dimensionValues: [{ value: "Referral" }], metricValues: [{ value: "45" }, { value: "30" }] }] }),
            };
          }
          if (dims[0] === "sessionSource" && dims[1] === "sessionMedium") {
            return {
              ok: true,
              status: 200,
              text: async () =>
                JSON.stringify({
                  rows: [
                    { dimensionValues: [{ value: "chatgpt.com" }, { value: "referral" }], metricValues: [{ value: "15" }, { value: "11" }] },
                    { dimensionValues: [{ value: "t.co" }, { value: "referral" }], metricValues: [{ value: "22" }, { value: "18" }] },
                  ],
                }),
            };
          }
          if (dims[0] === "landingPagePlusQueryString") {
            return {
              ok: true,
              status: 200,
              text: async () =>
                JSON.stringify({
                  rows: [{ dimensionValues: [{ value: "/data-feed/?src=chatgpt" }], metricValues: [{ value: "14" }, { value: "10" }] }],
                }),
            };
          }
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                rows: [{ dimensionValues: [{ value: "chatgpt.com" }, { value: "Referral" }], metricValues: [{ value: "2" }] }],
              }),
          };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const gsc = await growth.fetchSearchConsole("mock-token", { today: "2026-12-14", rootDir: tmp, fetchImpl: mockFetch });
      assert.strictEqual(gsc.window_7d.clicks, 8);
      assert.strictEqual(gsc.top_pages_7d[0].page, "https://ndhorizon.com/");
      assert.strictEqual(gsc.indexing.indexed_pages, 1);
      assert.strictEqual(gsc.indexing.sitemap_urls, 2);
      assert.strictEqual(gsc.indexing.unindexed_sample.length, 1);

      const ga4 = await growth.fetchGa4("mock-token", "123456789", { fetchImpl: mockFetch });
      assert.strictEqual(ga4.window_7d.active_users, 215);
      assert.strictEqual(ga4.ai_referrals_7d.sessions, 15);
      assert.strictEqual(ga4.top_landing_pages_7d[0].path, "/data-feed/");
      assert.strictEqual(ga4.sign_ups_7d.total, 2);

      // Verify 403 URL Inspection graceful fallback
      const gsc403 = await growth.inspectSitemapUrls("mock-token", "sc-domain:ndhorizon.com", {
        rootDir: tmp,
        fetchImpl: async () => ({ ok: false, status: 403, text: async () => JSON.stringify({ error: { message: "Forbidden" } }) }),
      });
      assert.strictEqual(gsc403.indexed_pages, null);
      assert.ok(gsc403.error.includes("403"));

      // Verify history.json upsert
      const histPath = path.join(tmp, "data", "growth", "history.json");
      const hist = growth.updateHistoryFile(histPath, {
        date_et: "2026-12-14",
        generated_utc: "2026-12-14T09:05:00.000Z",
        gsc,
        ga4,
      });
      assert.strictEqual(hist.length, 1);
      assert.strictEqual(hist[0].ai_referral_sessions_7d, 15);
      assert.strictEqual(hist[0].gsc_indexed_pages, 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  console.log(`All ${passed} cloud pipeline tests passed.`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
