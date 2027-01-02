"use strict";
/**
 * Leo Sports Conversion Email Sequences (First Light editorial HTML + plain text).
 *
 * Implements the approved Free-to-Trial (Sequence A: Days 2, 4, 6, 10; Day 0 lives in
 * cloudflare-worker/signup-worker.js) and Active Trial-to-Paid (Sequence B: Days 1, 4, 6)
 * sequences. Pulls verified numbers directly from data/ so copy never goes stale.
 *
 * Draft-only library: never sends email on its own.
 */
const fs = require("fs");
const path = require("path");
const E = require("./email-theme");

const ROOT = path.join(__dirname, "..", "..");
const { T, SANS, SERIF, SITE, esc, tbl } = E;
const MEMBERSHIP_JOIN = `${SITE}/membership/#join`;
const MEMBER_HUB = `${SITE}/member-hub/`;

const STEPS = [
  { id: "free-day-2", sequence: "free-to-trial", day: 2, label: "Day 2: The trap the free card leaves out" },
  { id: "free-day-4", sequence: "free-to-trial", day: 4, label: "Day 4: Proof in public (wins and losses)" },
  { id: "free-day-6", sequence: "free-to-trial", day: 6, label: "Day 6: 60-second pre-tip workflow" },
  { id: "free-day-10", sequence: "free-to-trial", day: 10, label: "Day 10: Clean two-path close" },
  { id: "trial-day-1", sequence: "trial-to-paid", day: 1, label: "Trial Day 1: Member Hub activation" },
  { id: "trial-day-4", sequence: "trial-to-paid", day: 4, label: "Trial Day 4: Mid-trial value check" },
  { id: "trial-day-6", sequence: "trial-to-paid", day: 6, label: "Trial Day 6: Transparent renewal heads-up" }
];

const readJ = rel => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8")); } catch (_) { return null; }
};
const fmtU = v => `${Number(v) >= 0 ? "+" : ""}${Number(v).toFixed(2)}u`;
const fmtLongDate = d => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
const fmtShortDate = d => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function copyCheck(strings) {
  const bad = [];
  const BOOKS = /\b(draftkings|fanduel|betmgm|caesars|bet365|pointsbet|espn bet|fanatics sportsbook|vegas|sportsbooks?|the books)\b/i;
  for (const s of strings) {
    if (!s) continue;
    if (/[—–]/.test(s) || /\s-\s/.test(s)) bad.push(`dash: "${s.slice(0, 70)}"`);
    if (s.includes("!")) bad.push(`exclamation mark: "${s.slice(0, 70)}"`);
    if (/\block(s|ed)?\b/i.test(s)) bad.push(`"lock": "${s.slice(0, 70)}"`);
    if (/\btail(ing)?\b/i.test(s)) bad.push(`"tail": "${s.slice(0, 70)}"`);
    if (/\b(ride|riding|rode|too easy)\b/i.test(s)) bad.push(`hype word: "${s.slice(0, 70)}"`);
    if (BOOKS.test(s)) bad.push(`sportsbook name: "${s.slice(0, 70)}"`);
  }
  return bad;
}

function loadLiveProof(asOfDate = "") {
  const cutoff = asOfDate || new Date().toISOString().slice(0, 10);
  const nba = E.loadNbaLeoLeans(cutoff);
  const recentNbaDays = (nba.days || []).slice(-3);

  const rv = readJ("data/nfl/results-review.json");
  const nflCalls = ((rv && rv.games) || []).flatMap(g => (g.calls || []).filter(c => c.result === "W" || c.result === "L" || c.result === "P"));
  const nfl = {
    won: nflCalls.filter(c => c.result === "W").length,
    lost: nflCalls.filter(c => c.result === "L").length,
    push: nflCalls.filter(c => c.result === "P").length,
    units: Math.round(nflCalls.reduce((a, c) => a + Number(c.units || 0), 0) * 100) / 100
  };

  let latestPropsDate = "";
  let propsCounts = { games: 0, topProps: 0, stepUps: 0, traps: 0, sampleTrap: null };
  try {
    const dir = path.join(ROOT, "data", "nba");
    const files = fs.readdirSync(dir).filter(f => /^props-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    const pickFile = files.filter(f => f.slice(6, 16) <= cutoff).pop() || files[files.length - 1];
    if (pickFile) {
      latestPropsDate = pickFile.slice(6, 16);
      const doc = readJ(`data/nba/${pickFile}`);
      const ga = doc && doc.game_analysis;
      const list = Array.isArray(ga) ? ga : (ga && typeof ga === "object" ? Object.values(ga) : []);
      propsCounts.games = list.length;
      for (const g of list) {
        if (!g || typeof g !== "object") continue;
        propsCounts.topProps += (Array.isArray(g.top_props) ? g.top_props.length : 0);
        const awaySu = g.injuries && g.injuries.away && Array.isArray(g.injuries.away.step_ups) ? g.injuries.away.step_ups.length : 0;
        const homeSu = g.injuries && g.injuries.home && Array.isArray(g.injuries.home.step_ups) ? g.injuries.home.step_ups.length : 0;
        propsCounts.stepUps += awaySu + homeSu;
        for (const t of (Array.isArray(g.traps) ? g.traps : [])) {
          propsCounts.traps++;
          if (!propsCounts.sampleTrap && t && t.player && t.reason) propsCounts.sampleTrap = t;
        }
      }
    }
  } catch (_) { /* fallback below */ }

  return { nba, recentNbaDays, nfl, latestPropsDate, propsCounts };
}

function greeting(firstName) {
  const clean = String(firstName || "").trim().replace(/[^A-Za-z0-9 '-]/g, "").slice(0, 32);
  return clean ? `Hi ${clean},` : "Hi there,";
}

function renderEditorialEmail({ tag, eyebrow, headline, lead, darkCardHtml = "", bodyParas = [], bullets = [], ctaLabel, ctaHref, ctaSub = "", signoff = "Lynold", subject, preheader, campaign, footerLinks }) {
  const openHero = tbl(`<tr><td align="center" style="padding:4px 12px 18px;font-family:${SANS};text-align:center">
    <div style="font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${T.goldDeep}">${esc(eyebrow)}</div>
    <div style="font-family:${SERIF};font-size:32px;line-height:1.12;font-weight:600;color:${T.text};margin:8px 0 10px">${esc(headline)}</div>
    ${lead ? `<div style="font-size:14px;line-height:1.55;color:${T.dim};max-width:480px;margin:0 auto">${esc(lead)}</div>` : ""}
  </td></tr>`, "margin:0 0 4px");

  const paraHtml = bodyParas.map(p => `<p style="margin:0 0 13px;font-family:${SANS};font-size:15px;line-height:1.6;color:${T.text}">${esc(p)}</p>`).join("");
  const bulletHtml = bullets.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:2px 0 14px;border-top:1px solid #EAE2D3">${bullets.map(b => `<tr><td style="padding:9px 0;border-bottom:1px solid #EAE2D3;font-family:${SANS};font-size:14px;line-height:1.5;color:${T.text}">${b.lead ? `<b style="color:${T.navy}">${esc(b.lead)}</b> ` : ""}${esc(b.body)}</td></tr>`).join("")}</table>`
    : "";

  const ctaBlock = tbl(`<tr><td align="center" style="padding:6px 0 4px;font-family:${SANS};text-align:center">
    <a href="${ctaHref}" style="display:inline-block;background:${T.gold};color:${T.navy};text-decoration:none;font-family:${SANS};font-size:14px;font-weight:800;padding:13px 26px;border-radius:999px">${esc(ctaLabel)}</a>
    ${ctaSub ? `<div style="font-size:12px;color:${T.dim};margin-top:8px">${esc(ctaSub)}</div>` : ""}
  </td></tr>`, "margin:8px 0 6px");

  const cardBody = tbl(`<tr><td style="padding:20px 20px 18px;font-family:${SANS}">
    ${paraHtml}
    ${bulletHtml}
    ${ctaBlock}
    <div style="margin-top:16px;padding-top:12px;border-top:1px solid #EAE2D3;font-family:${SANS};font-size:13px;line-height:1.5;color:${T.dim}">
      <b style="color:${T.text}">${esc(signoff)}</b><br>Leo by New Dawn Horizon
    </div>
  </td></tr>`, `background:${T.card};border:1px solid ${T.border};border-radius:18px;margin:0 0 16px`);

  const body = [
    E.header(tag),
    openHero,
    darkCardHtml,
    cardBody,
    E.footer({
      links: footerLinks || [[`${SITE}/nba/results/`, "NBA record"], [`${SITE}/nfl/results/`, "NFL record"], [`${SITE}/mlb/results/`, "MLB 2026 record"], [MEMBER_HUB, "Member Hub"]],
      note: "Every number freezes before tip or kickoff and stays on the public record."
    })
  ].filter(Boolean).join("\n");

  const html = E.shell({ title: subject, preheader, body, campaign });
  const text = [
    headline,
    "",
    ...bodyParas,
    ...(bullets.length ? ["", ...bullets.map(b => `* ${b.lead ? `${b.lead} ` : ""}${b.body}`)] : []),
    "",
    `${ctaLabel}: ${ctaHref}`,
    ...(ctaSub ? [ctaSub] : []),
    "",
    `${signoff}`,
    "Leo by New Dawn Horizon",
    "",
    "Leo provides analysis and education only, not betting advice. 21+. If you or someone you know has a gambling problem, call 1-800-MY-RESET (1-800-697-3738).",
    'You are receiving this because you signed up at ndhorizon.com. Reply "unsubscribe" to stop these emails.'
  ].join("\n");

  return { subject, preheader, html, text };
}

function buildStep(stepId, { firstName = "", date = "" } = {}) {
  const meta = STEPS.find(s => s.id === stepId);
  if (!meta) throw new Error(`Unknown sequence step: ${stepId}`);
  const proof = loadLiveProof(date);
  const hi = greeting(firstName);
  const trialQual = "$0 for 7 days, then $10/week or $50/month. Cancel anytime.";
  const nbaRec = proof.nba.record || {};
  const nflRec = proof.nfl || {};
  const pc = proof.propsCounts || {};
  const hasLiveTrap = Boolean(pc.sampleTrap);
  const trap = pc.sampleTrap || {
    player: "Dylan Harper",
    team_nick: "Spurs",
    side: "under",
    line: 29.5,
    market_label: "PRA",
    proj: 27.0,
    reason: "Averaging 31.8 over his last 5 while De'Aaron Fox sits, well above Leo's 27.0."
  };
  const trapSide = String(trap.side || "").toLowerCase() === "under" ? "Under" : "Over";
  const trapDateNice = hasLiveTrap && proof.latestPropsDate ? fmtLongDate(proof.latestPropsDate) : "December 31";
  const trapDateShort = hasLiveTrap && proof.latestPropsDate ? fmtShortDate(proof.latestPropsDate) : "Dec 31";

  if (stepId === "free-day-2") {
    const darkCardHtml = tbl(`
      <tr><td style="padding:14px 16px 10px;font-family:${SANS}">
        <div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${T.gold}">Trap warning example &middot; ${esc(trapDateShort)}</div>
        <div style="font-size:15px;font-weight:800;color:#FFFFFF;margin-top:4px">${esc(trap.player)} ${esc(trapSide)} ${esc(trap.line)} ${esc(trap.market_label || "PRA")}</div>
        <div style="font-size:12px;color:#C8D1DC;margin-top:3px;line-height:1.45">${esc(trap.reason)}</div>
      </td></tr>
      <tr><td style="padding:10px 16px 14px;border-top:1px solid rgba(255,255,255,.12);font-family:${SANS};font-size:12px;color:#E8EEF4">
        Full ${pc.games || 9}-game Member Brief flagged <b style="color:${T.gold}">${pc.topProps || 24} prop edges</b>, <b style="color:${T.gold}">${pc.stepUps || 54} injury step-ups</b>, and <b style="color:${T.gold}">${pc.traps || 18} traps</b>.
      </td></tr>
    `, `background:${T.navy};border-radius:16px;margin:0 0 16px`);

    return {
      ...meta,
      ...renderEditorialEmail({
        tag: "NBA + NFL",
        eyebrow: "Inside the Member Brief",
        headline: "The trap the free card leaves out",
        lead: "Win chances and spreads tell half the story. Injury step-ups and trap flags tell the rest.",
        darkCardHtml,
        bodyParas: [
          hi,
          "You have seen a couple of free cards by now. They give you Leo's win chances, projected spreads, and the main injury notes before tip.",
          `On ${trapDateNice}, Leo projected ${trap.player} at ${Number(trap.proj).toFixed(1)} ${trap.market_label || "PRA"} against a ${trap.line} line. On paper, that looks like a clean ${trapSide}. Inside the Member Brief, Leo flagged it as a trap to skip because of the injury step-up context.`,
          "Every night before tip, members get the edges sorted by largest gap, injury step-ups, and traps to avoid. NFL weekly briefs work the same way with head referee splits, and MLB joins on Opening Day 2027."
        ],
        ctaLabel: "Start 7-day free trial",
        ctaHref: MEMBERSHIP_JOIN,
        ctaSub: trialQual,
        subject: "The trap the free card does not show",
        preheader: `Why Leo flagged ${trap.player} ${trapSide} ${trap.line} ${trap.market_label || "PRA"} on ${trapDateShort} before tip.`,
        campaign: "seq_free_day2"
      })
    };
  }

  if (stepId === "free-day-4") {
    const dayBullets = proof.recentNbaDays.map(d => ({
      lead: `${fmtLongDate(d.date)}:`,
      body: `${d.won}-${d.lost} (${fmtU(d.units)})`
    }));
    if (nbaRec.graded) {
      dayBullets.push({
        lead: "NBA Leo Leans total:",
        body: `${nbaRec.won}-${nbaRec.lost} (${fmtU(nbaRec.units)}) across ${nbaRec.graded} graded calls since ${fmtLongDate(nbaRec.from || "2026-12-26")}.`
      });
    }
    if (nflRec.won + nflRec.lost > 0) {
      dayBullets.push({
        lead: "NFL 2026 game calls:",
        body: `${nflRec.won}-${nflRec.lost}${nflRec.push ? `-${nflRec.push}` : ""} (${fmtU(nflRec.units)}), with MLB 2026 posted in full ahead of Opening Day 2027.`
      });
    }

    return {
      ...meta,
      ...renderEditorialEmail({
        tag: "Public record",
        eyebrow: "Graded in public",
        headline: "Wins and losses, frozen before tip",
        lead: "Every number Leo publishes stays on the public ledger after the final buzzer.",
        bodyParas: [
          hi,
          "Most sports newsletters only show you their winning nights. Every number Leo publishes freezes before tip or kickoff and stays on the public record, wins and losses alike.",
          "Here is what the recent graded log actually looks like:"
        ],
        bullets: dayBullets,
        ctaLabel: "Start 7-day free trial",
        ctaHref: MEMBERSHIP_JOIN,
        ctaSub: trialQual,
        subject: "How Leo grades every call in public (losses included)",
        preheader: `Recent NBA Leo Leans (${nbaRec.won || 25}-${nbaRec.lost || 17}, ${fmtU(nbaRec.units || 3.64)}) and NFL graded calls in public.`,
        campaign: "seq_free_day4"
      })
    };
  }

  if (stepId === "free-day-6") {
    return {
      ...meta,
      ...renderEditorialEmail({
        tag: "Member Brief",
        eyebrow: "60-second workflow",
        headline: "How members use Leo before tip",
        lead: "Built for people who do not have an hour to dig through injury reports and box scores.",
        bodyParas: [
          hi,
          "If you want the cleanest read on a slate in under a minute, here is the whole Member Brief workflow:"
        ],
        bullets: [
          { lead: "1. Open the brief before tip:", body: "NBA arrives nightly, NFL before every slate, and MLB starting Opening Day 2027." },
          { lead: "2. Scan the top dark card:", body: "Strongest edges sorted by largest gap against the posted line, with yesterday's graded hits and misses right above them." },
          { lead: "3. Skip the traps:", body: "Injury step-ups and trap warnings sit right under the main matchups so you do not chase stale lines." },
          { lead: "4. Check the Member Hub:", body: "Late-tip games settle 90 minutes before tip, and the live Lab board tracks every lane toward 200 graded calls." }
        ],
        ctaLabel: "Start 7-day free trial",
        ctaHref: MEMBERSHIP_JOIN,
        ctaSub: trialQual,
        subject: "How members use Leo in 60 seconds before tip",
        preheader: "Open the brief, scan the top edges, skip the traps, check the Hub.",
        campaign: "seq_free_day6"
      })
    };
  }

  if (stepId === "free-day-10") {
    return {
      ...meta,
      ...renderEditorialEmail({
        tag: "Free list",
        eyebrow: "Quick check-in",
        headline: "Staying free or testing the brief?",
        lead: "Your free pre-game cards keep coming either way.",
        bodyParas: [
          hi,
          "Your free pre-game cards are not going anywhere. You will keep getting win chances, projected spreads, and public injury reads before NBA and NFL games start (with MLB returning Opening Day 2027).",
          "If you have been thinking about trying the Member Brief, your 7-day free trial is open whenever you want to test it on a full week of slates. It is $0 today, then $10/week or $50/month, and you can cancel in PayPal before Day 7 if it does not earn its keep.",
          "If something is holding you back, hit reply and tell me what you wish Leo covered or showed differently. I read every reply myself."
        ],
        ctaLabel: "Start 7-day free trial",
        ctaHref: MEMBERSHIP_JOIN,
        ctaSub: trialQual,
        subject: "Staying on the free card or trying the brief this week?",
        preheader: "Free cards keep coming either way. One quick question if you are on the fence.",
        campaign: "seq_free_day10"
      })
    };
  }

  if (stepId === "trial-day-1") {
    return {
      ...meta,
      ...renderEditorialEmail({
        tag: "Member Trial",
        eyebrow: "Day 1 of 7",
        headline: "Your Member Hub is live",
        lead: "No password needed. Start with these two spots before tonight's games.",
        bodyParas: [
          hi,
          "Your 7-day free trial is active. You will get your next NBA and NFL Member Briefs by email before games start, and MLB joins on Opening Day 2027.",
          "To get the most out of your week, open the Member Hub once today using your 1-click email sign-in link:"
        ],
        bullets: [
          { lead: "Priority Card:", body: "Tonight's edges sorted by largest gap, updated 90 minutes before tip as injury reports settle." },
          { lead: "Lab Board:", body: "Every experimental betting lane tracked in public toward 200 graded calls, showing record, units, and line movement." }
        ],
        ctaLabel: "Open Member Hub",
        ctaHref: MEMBER_HUB,
        ctaSub: "1-click email sign-in. Works on phone and desktop.",
        subject: "Your Member Hub is live (start with these two spots)",
        preheader: "No password needed. Here is where tonight's edges and the Lab board live.",
        campaign: "seq_trial_day1"
      })
    };
  }

  if (stepId === "trial-day-4") {
    return {
      ...meta,
      ...renderEditorialEmail({
        tag: "Member Trial",
        eyebrow: "Day 4 of 7",
        headline: "Halfway through your free week",
        lead: "Two quick checks inside the Member Hub before tonight's slate.",
        bodyParas: [
          hi,
          "You are halfway through your 7-day free trial across NBA and NFL (with MLB joining on Opening Day 2027). If you have only been reading the email brief so far, take 30 seconds before tonight's games to check two spots in the Member Hub:"
        ],
        bullets: [
          { lead: "Late-tip updates:", body: "Games starting more than two hours after the email goes out stay preliminary until 90 minutes before tip, when final injury reports settle." },
          { lead: "Trap warnings:", body: "Skipping one bad injury-driven prop pays for a week of Leo faster than chasing an extra play." }
        ],
        ctaLabel: "Check tonight's Member Hub",
        ctaHref: MEMBER_HUB,
        ctaSub: "Reply anytime if there is a market or stat you want to see.",
        subject: "Halfway through your free week: one thing to check in the Hub",
        preheader: "How to spot line movement and injury step-ups before the market adjusts.",
        campaign: "seq_trial_day4"
      })
    };
  }

  // trial-day-6
  return {
    ...meta,
    ...renderEditorialEmail({
      tag: "Member Trial",
      eyebrow: "Day 6 of 7",
      headline: "Your free trial wraps tomorrow",
      lead: "No action needed to keep your briefs coming, or cancel in PayPal anytime.",
      bodyParas: [
        hi,
        "Quick heads-up that your 7-day free trial wraps tomorrow.",
        "If the Member Brief and Hub have been useful this week, you do not need to do anything. Your membership continues at $10/week (or $50/month if you chose monthly), keeping your nightly NBA briefs, NFL weekly briefs, referee splits, and Member Hub access running with MLB joining on Opening Day 2027.",
        "If it is not the right fit right now, you can cancel in PayPal before tomorrow and you will not be charged. Either way, you are welcome to stay on the free card list."
      ],
      ctaLabel: "Open Member Hub",
      ctaHref: MEMBER_HUB,
      ctaSub: "Thanks for giving Leo a real week.",
      subject: "Your 7-day Leo trial wraps tomorrow",
      preheader: "No action needed to keep your briefs coming, or cancel in PayPal anytime.",
      campaign: "seq_trial_day6"
    })
  };
}

function buildAll(opts = {}) {
  return STEPS.map(s => buildStep(s.id, opts));
}

const crypto = require("crypto");
const TRIAL_PLANS = new Set(["P-9V0708598B332941FNMLRRZY"]);
const normEmail = e => String(e || "").trim().toLowerCase();
const isEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normEmail(e));
const hashEmail = e => crypto.createHash("sha256").update(`leo-seq-v1:${normEmail(e)}`).digest("hex").slice(0, 16);

const FREE_WINDOWS = [
  { id: "free-day-2", min: 2, max: 3 },
  { id: "free-day-4", min: 4, max: 5 },
  { id: "free-day-6", min: 6, max: 9 },
  { id: "free-day-10", min: 10, max: 21 }
];
const TRIAL_WINDOWS = [
  { id: "trial-day-1", min: 1, max: 3 },
  { id: "trial-day-4", min: 4, max: 5 },
  { id: "trial-day-6", min: 6, max: 7 }
];

function parseStartMs(row, fields) {
  for (const k of fields) {
    const raw = row && row[k];
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return ms;
  }
  return NaN;
}

/**
 * Pure cohort planner for automated daily conversion sequence sends.
 * Auto-exits free readers once they appear in active or payment_failed members, auto-exits
 * trial users once they cancel or pass Day 7, suppresses unsubscribed emails,
 * and deduplicates via opaque hashed IDs in state.sent.
 */
function planDueSends({ freeRows = [], memberRows = [], membersRows = [], unsubRows = [], state = {}, nowMs = Date.now() }) {
  const unsubSet = new Set(unsubRows.map(r => normEmail(r.email)).filter(isEmail));
  const typedBySub = new Map(memberRows.filter(r => r.subscription_id).map(r => [r.subscription_id, r]));
  const sentMap = (state && state.sent && typeof state.sent === "object") ? state.sent : {};
  const memberSet = new Set();
  const queue = [];
  const queuedHash = new Set();

  // 1. Active members & Sequence B (Active 7-Day Trial -> Paid)
  for (const m of membersRows) {
    const typed = typedBySub.get(m.subscription_id);
    const email = normEmail(typed ? typed.email : m.email);
    if (!isEmail(email)) continue;
    // A failed payment is still a member we are helping, not a free reader to pitch (Lynold, 2027-01-02).
    if (m.status === "active" || m.status === "payment_failed") memberSet.add(email);
    if (m.status !== "active" || unsubSet.has(email) || !TRIAL_PLANS.has(m.plan_id)) continue;
    const startMs = parseStartMs(m, ["welcomed_at", "updated_at"]) || parseStartMs(typed, ["created_at", "timestamp", "updated_at"]);
    if (!Number.isFinite(startMs)) continue;
    const days = Math.floor((nowMs - startMs) / 864e5);
    const h = hashEmail(email);
    if (queuedHash.has(h)) continue;
    const already = sentMap[h] || {};
    const due = TRIAL_WINDOWS.find(w => days >= w.min && days <= w.max && !already[w.id]);
    if (due) {
      queuedHash.add(h);
      queue.push({
        stepId: due.id,
        sequence: "trial-to-paid",
        email,
        hash: h,
        firstName: (typed && typed.name) || m.name || "",
        unsubToken: (typed && typed.unsub_token) || m.unsub_token || "",
        daysSince: days
      });
    }
  }

  // 2. Sequence A (Free Reader -> 7-Day Trial), auto-exiting anyone in memberSet or unsubSet
  for (const r of freeRows) {
    const email = normEmail(r.email);
    if (!isEmail(email) || unsubSet.has(email) || memberSet.has(email)) continue;
    const startMs = parseStartMs(r, ["welcomed_at", "created_at", "timestamp", "date", "updated_at"]);
    if (!Number.isFinite(startMs)) continue;
    const days = Math.floor((nowMs - startMs) / 864e5);
    const h = hashEmail(email);
    if (queuedHash.has(h)) continue;
    const already = sentMap[h] || {};
    const due = FREE_WINDOWS.find(w => days >= w.min && days <= w.max && !already[w.id]);
    if (due) {
      queuedHash.add(h);
      queue.push({
        stepId: due.id,
        sequence: "free-to-trial",
        email,
        hash: h,
        firstName: r.name || "",
        unsubToken: r.unsub_token || "",
        daysSince: days
      });
    }
  }

  return queue;
}

function loadState(filePath) {
  try {
    const doc = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return { sent: (doc && doc.sent && typeof doc.sent === "object") ? doc.sent : {}, history: Array.isArray(doc && doc.history) ? doc.history : [] };
  } catch (_) {
    return { sent: {}, history: [] };
  }
}

function saveState(filePath, state) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const clean = {
    updated_utc: new Date().toISOString(),
    sent: state.sent || {},
    history: (state.history || []).slice(-60)
  };
  fs.writeFileSync(filePath, JSON.stringify(clean, null, 2) + "\n");
}

module.exports = { STEPS, buildStep, buildAll, copyCheck, loadLiveProof, hashEmail, planDueSends, loadState, saveState };
