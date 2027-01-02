#!/usr/bin/env node
/**
 * Leo: email the NBA card for a slate date to the free list and to members.
 *
 *   node scripts/send-nba-card-emails.js YYYY-MM-DD          send (needs RESEND_API_KEY, EMAIL_FROM)
 *   node scripts/send-nba-card-emails.js YYYY-MM-DD --dry    print the email, send nothing
 *   node scripts/send-nba-card-emails.js YYYY-MM-DD --html=<file>   write the HTML preview, send nothing
 *   node scripts/send-nba-card-emails.js YYYY-MM-DD --html=<file> --member   the member brief preview
 *   node scripts/send-nba-card-emails.js YYYY-MM-DD --test   one copy of each email (member brief and
 *        free card) to the owner (AUDIT_EMAIL secret) through Resend, subjects
 *        marked TEST. No timing gates, no subscribers, no email log.
 *        Workflow: "NBA card email (test send)".
 *
 * Content is data/nba/picks-<date>.json. Members get the member brief
 * (scripts/lib/nba-member-email.js: every call with the reasoning and the
 * inputs as Leo read them; HO-0061). The free list gets the short card
 * (scripts/lib/nba-card-email.js) with one line pointing to membership.
 * A member is never also sent the free card.
 *
 * When it sends: the first publish run that is within 3 hours of the slate's
 * first tip, so the injury report is as late as possible (a 7pm slate goes
 * at the 6:40pm run; a 3:30pm slate at the 12:40pm run).
 * Safety (same as the NFL card):
 *   - Once per slate date. data/email-log/nba-card-<date>.json records it.
 *   - Never after the first tip. A late run stays quiet.
 *   - Missing secrets, no games or no recipients: logs and exits 0, so the
 *     publish never fails because of email.
 */
const fs = require("fs");
const path = require("path");
const E = require("./lib/nba-card-email");
const WHY = require("./lib/nba-why");
const M = require("./lib/nba-member-email");

const ROOT = path.join(__dirname, "..");
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const EMAIL_FROM = process.env.EMAIL_FROM || "";
const EMAIL_REPLY_TO = process.env.EMAIL_REPLY_TO || "";
const DRY = process.argv.includes("--dry");
const HTML = (process.argv.find(a => a.startsWith("--html=")) || "").slice(7);
const DATE = (process.argv.find(a => /^\d{4}-\d{2}-\d{2}$/.test(a)))
  || new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const LOG = path.join(ROOT, "data/email-log", `nba-card-${DATE}.json`);
const WINDOW_H = 3;

async function main() {
  const src = path.join(ROOT, "data/nba", `picks-${DATE}.json`);
  if (!fs.existsSync(src)) { console.log(`NBA card email: no card for ${DATE}, nothing to send.`); return; }
  const doc = JSON.parse(fs.readFileSync(src, "utf8"));
  const games = (doc.games || []).filter(g => g.leo);
  if (!games.length) { console.log(`NBA card email: no games on ${DATE}.`); return; }
  const record = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, "data/nba/results.json"), "utf8")).season.picks || null; } catch (e) { return null; } })();
  const mlPaused = require("./lib/nba-picks").isMlPaused(DATE);
  // After a winning night, one line on it above the membership ask (Lynold, Nov 22, from the outside review).
  const winLine = mlPaused ? "" : (() => { try {
    const days = JSON.parse(fs.readFileSync(path.join(ROOT, "data/nba/results-days.json"), "utf8")).days || [];
    const last = days.find(d => d.date < DATE);
    const c = last && last.calls;
    if (!c || c.w <= c.l) return "";
    const yestIso = new Date(new Date(`${DATE}T12:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10);
    const when = last.date === yestIso
      ? "Last night"
      : `On ${new Date(`${last.date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })}`;
    return `${when} Leo went ${c.w}-${c.l} on its picks, every one graded in public at ndhorizon.com/nba/results/.`;
  } catch (e) { return ""; } })();
  const WAVE_ARG = (process.argv.find(a => a.startsWith("--wave=")) || "").slice(7);
  const memberMeta = M.freePreviewSample(doc);
  const email = E.build(doc, { why: WHY, record, memberLine: true, winLine, memberMeta });
  const brief = WAVE_ARG && WAVE_ARG !== "early"
    ? M.lateWaveBrief(doc, { wave: WAVE_ARG })
    : M.brief(doc, { record, wave: WAVE_ARG || null, onlyFinal: Boolean(WAVE_ARG) });
  const MEMBER = process.argv.includes("--member");
  if (HTML) { const e = MEMBER ? brief : email; fs.writeFileSync(HTML, e.html); console.log(`NBA ${MEMBER ? "member brief" : "card email"} preview written to ${HTML}. ${e.subject}`); return; }
  if (DRY) { const e = MEMBER ? brief : email; console.log(`SUBJECT: ${e.subject}\n\n${e.text}`); return; }
  if (process.argv.includes("--test")) {
    const to = (process.env.AUDIT_EMAIL || "").trim();
    if (!RESEND_API_KEY || !EMAIL_FROM || !to) { console.log("NBA card test: RESEND_API_KEY, EMAIL_FROM or AUDIT_EMAIL not set."); process.exitCode = 1; return; }
    for (const [name, e] of [["member brief", brief], ["free card", email]]) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST", headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: EMAIL_FROM, to: [to], reply_to: EMAIL_REPLY_TO || undefined, subject: "TEST: " + e.subject, html: e.html, text: e.text })
      });
      console.log(res.ok ? `NBA ${name} test for ${DATE} sent to the owner address.` : `NBA ${name} test failed: HTTP ${res.status} ${await res.text()}`);
      if (!res.ok) process.exitCode = 1;
      await new Promise(r => setTimeout(r, 600));
    }
    return;
  }

  const prevLog = fs.existsSync(LOG) ? (() => { try { return JSON.parse(fs.readFileSync(LOG, "utf8")); } catch (_) { return null; } })() : null;
  const wavesSent = Array.isArray(prevLog && prevLog.waves_sent) ? [...prevLog.waves_sent] : (prevLog && prevLog.sent_at ? ["legacy"] : []);
  const freeAlreadySent = Boolean(prevLog && (prevLog.free_sent_at || prevLog.sent_at));
  const now = Date.now();
  const first = new Date(games.map(g => g.tip_utc).sort()[0]);
  const FREE_WINDOW_MIN = 105; // ~90m before first tip + 15m cron buffer
  const sendFreeNow = !freeAlreadySent && now < first.getTime() && (first.getTime() - now) <= FREE_WINDOW_MIN * 60 * 1000;
  const wavePlan = wavesSent.includes("legacy")
    ? { dueWave: null, totalCalls: 0, isFirstWave: false, fallbackNoCall: false }
    : M.planMemberWaves(doc, { wavesSent, nowMs: now });
  const sendMemberWaveNow = Boolean(wavePlan.dueWave);

  if (!sendFreeNow && !sendMemberWaveNow) {
    console.log(`NBA card email (${DATE}): nothing due right now (free_sent=${freeAlreadySent}, waves_sent=${JSON.stringify(wavesSent)}).`);
    return;
  }
  if (!RESEND_API_KEY || !EMAIL_FROM) { console.log("NBA card email: RESEND_API_KEY or EMAIL_FROM not set, skipped."); return; }

  const memberEmail = sendMemberWaveNow
    ? (wavePlan.isFirstWave
        ? M.brief(doc, { record, wave: wavePlan.dueWave, onlyFinal: !wavePlan.fallbackNoCall, nowMs: now })
        : M.lateWaveBrief(doc, { wave: wavePlan.dueWave, nowMs: now }))
    : null;

  const { getList, personalize } = require("./lib/subscribers");
  const members = [...new Set(await getList("member-email"))];
  const free = [...new Set(await getList("free-preview"))].filter(e => !members.includes(e));
  const to = [
    ...(sendMemberWaveNow ? members.map(a => [a, memberEmail, "member-email"]) : []),
    ...(sendFreeNow ? free.map(a => [a, email, "free-preview"]) : [])
  ];
  if (!to.length) { console.log("NBA card email: no recipients yet."); return; }

  const { sendOne } = require("./lib/nba-send");
  let sent = 0, failed = 0; const errors = [];
  for (let i = 0; i < to.length; i++) {
    const [addr, e, list] = to[i];
    const r = await sendOne(personalize({ from: EMAIL_FROM, to: [addr], reply_to: EMAIL_REPLY_TO || undefined, subject: e.subject, html: e.html, text: e.text }), { key: RESEND_API_KEY });
    if (r.ok) sent++;
    else {
      failed++; errors.push({ list, n: i + 1, status: r.status, name: r.name, message: r.message });
      console.warn(`  send failed: ${list} #${i + 1}, HTTP ${r.status} ${r.name}: ${r.message}`);
    }
    await new Promise(r => setTimeout(r, 600));   // Resend rate limit
  }

  const nowIso = new Date().toISOString();
  if (sendMemberWaveNow && !wavesSent.includes(wavePlan.dueWave)) wavesSent.push(wavePlan.dueWave);
  const nextLog = {
    ...(prevLog || {}),
    date: DATE,
    sent_at: (prevLog && prevLog.sent_at) || nowIso,
    last_wave_at: nowIso,
    free_sent_at: (prevLog && prevLog.free_sent_at) || (sendFreeNow ? nowIso : null),
    waves_sent: wavesSent,
    games: games.length,
    picks: (memberEmail && memberEmail.picks) || (prevLog && prevLog.picks) || [],
    members: sendMemberWaveNow ? members.length : ((prevLog && prevLog.members) || 0),
    free: sendFreeNow ? free.length : ((prevLog && prevLog.free) || 0),
    sent: ((prevLog && prevLog.sent) || 0) + sent,
    failed: ((prevLog && prevLog.failed) || 0) + failed,
    ...(errors.length ? { errors } : {}),
    reads: (prevLog && prevLog.reads) || require("./lib/nba-read-change").snapshot(games)
  };
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.writeFileSync(LOG, JSON.stringify(nextLog, null, 2) + "\n");
  console.log(`NBA card ${DATE}: sent ${sent} (member_wave=${wavePlan.dueWave || "none"}, free=${sendFreeNow ? free.length : 0}), failed ${failed}.`);
}
main().catch(e => { console.error("NBA card email error:", e.message); process.exit(0); });
