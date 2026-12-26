#!/usr/bin/env node
/**
 * Emails Lynold each new X post as a graphic plus ready-to-paste text, from the
 * site itself (Leo Manager, 2026-11-18). Replaces the six Claude post tasks.
 *
 * Why: on Nov 18 the updated NBA picks post (3 picks) went out from Lynold's
 * own Gmail to himself and Gmail filed it under Sent only, so he never saw it.
 * He chose "Site sends them": the publish and grade runs that write the post
 * now draw it (scripts/render-post-card.js) and send it from
 * Leo <cards@ndhorizon.com> through Resend, like the card emails.
 *
 *   node scripts/send-x-posts.js <nba|nfl> <date> [<date> ...] [--dry]
 *
 * Reads data/<sport>/social/<date>.json (written by scripts/build-<sport>-social.js,
 * the sport chat's words; nothing here changes a word). For each post:
 *   - results posts (waves and the day post): sent once.
 *   - the picks post: sent once; sent again as "(updated)" when its pick lines
 *     change before the first start (the builders freeze it after that).
 * Log: data/email-log/x-posts-<sport>-<date>.json {sent: {id: {at, hash}}}.
 * Recipient: the AUDIT_EMAIL secret (Lynold). Never fails the run.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const cp = require("child_process");
const { sendOne } = require("./lib/nba-send");
const { players } = require("./lib/post-players");   // ChatGPT card brief (business/CHATGPT_VISUALS.md)

const ROOT = path.join(__dirname, "..");
const args = process.argv.slice(2);
const DRY = args.includes("--dry");
const [sportArg, ...rest] = args.filter(a => !a.startsWith("--"));
const sport = String(sportArg || "").toLowerCase();
const dates = rest.join(" ").split(/[\s,]+/).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d));
if (!["nba", "nfl", "parlay"].includes(sport) || !dates.length) { console.log("usage: send-x-posts.js <nba|nfl|parlay> <date> [...]"); process.exit(0); }

// Stopped (Lynold, 2026-12-25): "I do not use the graphics in the email, i use what the website produce."
// The site files above are still written; only the email is off. Set POST_EMAILS=on to bring it back.
const KEY = process.env.RESEND_API_KEY, TO = process.env.POST_EMAILS === "on" ? process.env.AUDIT_EMAIL : "";
const FROM = "Leo <cards@ndhorizon.com>";
const PW_DIR = "/tmp/leo-pw";

const hashOf = p => crypto.createHash("sha1").update(JSON.stringify(p.lines || p.text || "")).digest("hex").slice(0, 12);
// The picks themselves, without prices (Lynold, 2026-12-06: "it's the same fucking play?????" after a Cardinals
// +174 to +173 move sent an "updated" nuke email). American odds (+173, -117) are stripped; teams, sides and
// spread lines stay, so a new or dropped pick still sends and a price move never does.
const sigOf = p => crypto.createHash("sha1").update(JSON.stringify((p.lines || [p.text || ""]).map(l => String(l).replace(/\s?[+-]\d{3,}\b/g, "").replace(/\s+/g, " ").trim()))).digest("hex").slice(0, 12);
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Links shown as clean anchors so Gmail never rewrites the visible address (Lynold copies it into X).
// Bare ndhorizon.com links become real anchors too, so Gmail never stretches a link into the next line's hashtag (Nov 21).
const linkify = s => esc(s).replace(/(https:\/\/)?ndhorizon\.com\/[^\s<#]*/g, u => `<a href="${u.startsWith("http") ? u : "https://" + u}" style="color:#1A4E8A">${u}</a>`);

let pwReady = false;
function ensurePlaywright() {
  if (pwReady) return true;
  try {
    if (!fs.existsSync(path.join(PW_DIR, "node_modules", "playwright"))) {
      cp.execSync(`npm i --silent --no-audit --no-fund --prefix ${PW_DIR} playwright@1.63.0`, { stdio: "inherit" });
    }
    cp.execSync(`npx --prefix ${PW_DIR} playwright install --with-deps chromium`, { stdio: "inherit", cwd: PW_DIR });
    pwReady = true;
  } catch (e) { console.log("::warning::playwright install failed: " + e.message); }
  return pwReady;
}

// Leo's analysis panel from each called game's page, for picks posts (Lynold, 2026-11-26: "when it comes to the
// money line / spreads picks, i want us to use this section for our visuals"). Never blocks the email.
function panels(post, tag) {
  if (!(post.pages || []).length) return [];
  try {
    const env = { ...process.env, NODE_PATH: [path.join(PW_DIR, "node_modules"), process.env.NODE_PATH || ""].filter(Boolean).join(":") };
    const r = cp.execFileSync("node", [path.join(__dirname, "render-analysis-panel.js"), `/tmp/panels-${tag}`, ...post.pages], { env, encoding: "utf8", timeout: 120000 });
    return JSON.parse(r.trim().split("\n").pop() || "[]");
  } catch (e) { console.log(`::warning::analysis panel not rendered for ${tag}: ${e.message}`); return []; }
}

function render(file, id, out) {
  const env = { ...process.env, NODE_PATH: [path.join(PW_DIR, "node_modules"), process.env.NODE_PATH || ""].filter(Boolean).join(":") };
  const r = cp.execFileSync("node", [path.join(__dirname, "render-post-card.js"), file, id, out], { env, encoding: "utf8" });
  const j = JSON.parse(r.slice(r.indexOf("{")));
  return j;
}

const EXP = require("./lib/extra-posts");
function bodies(post, note, gpt, panels = 0) {
  // No ChatGPT block any more (Lynold, 2026-12-03: "i am no longer using chat gpt for visuals"); Leo's own
  // graphic and the analysis panels are the visuals. No link in the post (Nov 26): it goes in the first reply.
  const reply = EXP.replyText(post);
  const text = (note ? note + "\n\n" : "") + "POST TEXT FOR X:\n\n" + post.text + (reply ? "\n\nFIRST REPLY (post it as a reply to your post):\n\n" + reply : "") +
    (panels ? `\n\nLEO'S ANALYSIS PANEL: ${panels === 1 ? "the panel for this pick is attached" : `the ${panels} panels for these picks are attached`}. Post ${panels === 1 ? "it" : "them"} with the picks, next to Leo's graphic.` : "") +
    "\n\nLeo's graphic for the post is attached.";
  const box = "border:1px solid #D9CFBD;padding:14px;white-space:pre-wrap;font-family:Arial,sans-serif";
  const html = `<!doctype html><html><head><meta name="color-scheme" content="light only"></head>
<body style="margin:0;background:#FFFFFF" bgcolor="#FFFFFF"><table width="100%" cellpadding="0" cellspacing="0" bgcolor="#FFFFFF"><tr><td style="padding:16px">
<table cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1F2329">
${note ? `<tr><td style="padding:0 0 12px;font-weight:bold;color:#7A5E12">${esc(note)}</td></tr>` : ""}
<tr><td style="padding:0 0 6px;font-weight:bold;color:#1A2535">Post text for X</td></tr>
<tr><td style="${box}">${linkify(post.text)}</td></tr>
${reply ? `<tr><td style="padding:18px 0 6px;font-weight:bold;color:#1A2535">First reply (post it as a reply to your post)</td></tr>
<tr><td style="${box}">${linkify(reply)}</td></tr>` : ""}
${panels ? `<tr><td style="padding:18px 0 6px;font-weight:bold;color:#1A2535">Leo's analysis panel</td></tr>
<tr><td style="color:#3D3830">${panels === 1 ? "The panel for this pick is attached" : `The ${panels} panels for these picks are attached`} (the navy "Leo's analysis" box from the game page). Post ${panels === 1 ? "it" : "them"} with the picks, next to Leo's graphic.</td></tr>` : ""}
<tr><td style="padding:12px 0 0;color:#3D3830">Leo's graphic for the post is attached.</td></tr>
</table></td></tr></table></body></html>`;
  return { text, html };
}


// The ChatGPT scheduled task reads one fixed page per sport and draws the card
// in Lynold's ChatGPT (Pro covers it). Lynold, Nov 19: "why would i do something
// thats going to charge me per image when i have chatgpt pro?"; chose to test a
// ChatGPT scheduled task. ndhorizon.com/data/<sport>/social/latest.txt holds the
// newest post of the newest date, as the daily message of business/CHATGPT_VISUALS.md.
function cardType(post) {
  const noPick = post.kind === "picks" && (post.nopick || (post.lines || []).some(l => /^No (Leo )?picks? /i.test(l)));
  if (post.kind === "stat") return { noPick: false, type: "stat line" };
  if (post.id === "nuke" || post.hero === "Leo's nuke") return { noPick: false, type: "nuke" };
  if (post.id === "qbfacts") return { noPick: false, type: "QB matchup facts" };
  if (post.id === "td" && post.kind === "picks") return { noPick: false, type: "official touchdown calls" };
  if (post.id === "tdres") return { noPick: false, type: "official touchdown calls results" };
  if (post.id === "props" && post.kind === "picks") return { noPick: false, type: "leans" };
  if (post.id === "propres") return { noPick: false, type: "leans results" };
  if (post.id === "ptssheet") return { noPick: false, type: "points cheat sheet" };
  if (post.kind === "reads") return { noPick: false, type: post.id === "upset" ? "upset watch" : /^g\d$/.test(post.id) ? "game spotlight" : "Leo's reads" };
  if (post.id === "rday") return { noPick: false, type: "results (Leo's reads)" };
  return { noPick, type: post.parlay ? (post.kind === "picks" ? "Leo Parlay" : "Leo Parlay results") : post.kind !== "picks" ? "results" : noPick ? "no picks" : "picks" };
}
// The daily message of business/CHATGPT_VISUALS.md PART 2, ready to paste.
function chatMessage(sport, date, post) {
  const { noPick, type } = cardType(post);
  const who = Array.isArray(post.players) && post.players.length ? post.players.join(", ") : players(sport, date, post);
  return [
    "Make today's Leo card. Card type: " + type + ".",
    post.id === "qbfacts" ? 'Use the picks card look with the headline "QB MATCHUPS", each quarterback\'s record on its own bar, small photoreal headshots of the quarterbacks named. These are facts, not picks.' : null,
    post.id === "ptssheet" ? 'Use a clean 2-column dark navy and gold cheat sheet card with headline "POINTS CHEAT SHEET" and each player\'s XX+ PTS milestone on its own bar. No bet amounts or payouts.' : null,
    post.kind === "reads" && post.id !== "qbfacts" && post.id !== "ptssheet" ? `Use the picks card look with the headline "${String(post.hero || "Leo's reads").toUpperCase()}" and the line "${post.note || "Win chances, not picks"}". These are Leo's win chances, NOT picks: never write PICKS or LEO PICKS on it, show each line on its own bar with the percent in gold.` : null,
    post.kind === "stat" ? `Bleacher Report style highlight card: a photorealistic action shot of ${post.player || "the player"} (${post.team || ""}) in his current uniform, the headline "${post.header.replace(/\s*\S+$/u, "")}", each stat on its own line, and the result line. Not a pick.` : null,
    type === "nuke" ? 'Use the picks card look with the headline "NUKE" and a radioactive symbol, one big hero player for the team, the pick and price in gold. Do not show any bet amount or payout.' : null,
    post.id === "rday" ? 'Use the results card look with the headline "LEO\'S READS" and the line "' + post.record + ' winners"; these are win chances graded, not picks.' : null,
    post.id === "td" && post.kind === "picks" ? 'Use the picks card look with the headline "OFFICIAL TD CALLS", each player on his own bar with the price, small photoreal headshots of the players named in their current uniforms. Do not show any bet amount or payout.' : null,
    post.id === "tdres" ? 'Use the results card look with the headline "OFFICIAL TD CALLS" and the record line; each player on his own bar with a check or a cross.' : null,
    post.id === "props" && post.kind === "picks" ? 'Use the picks card look with the headline "LEO’S LEANS", each player on his own bar with the Over/Under line and odds in gold, small photoreal headshots of the players named in their current uniforms. Do not show any bet amount or payout.' : null,
    post.id === "propres" ? 'Use the results card look with the headline "LEO’S LEANS" and the record line; each player on his own bar with a check or a cross.' : null,
    who ? "Players to use: " + who : null,
    noPick && post.note ? "Reason line: " + post.note : null,
    "Post:",
    post.text,
  ].filter(x => x != null).join("\n");
}
function writeLatest(sport, date, doc) {
  const posts = (doc.posts || []).filter(p => p.text);
  if (!posts.length) return;
  const f = path.join(ROOT, "data", sport, "social", "latest.txt");
  try { const old = fs.readFileSync(f, "utf8"); const m = /^Date: (\d{4}-\d{2}-\d{2})/m.exec(old); if (m && m[1] > date) return; } catch (e) {}
  const post = posts[posts.length - 1];
  const out = [
    `Date: ${date}`,
    `Post: ${sport.toUpperCase()} ${post.id}`,
    `Updated: ${new Date().toISOString().replace(/\.\d+Z$/, "Z")}`,
    "",
    chatMessage(sport, date, post),
    "",
  ].join("\n");
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, out);
}


// When to post, in the subject line (Lynold, Nov 19: "tell me when to post them"; X posting stays manual).
// Picks posts: before the first game starts. Results posts: whenever he can.
function firstStart(sport, date) {
  const r = f => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf8")); } catch (e) { return null; } };
  const t = [];
  if (sport === "nba" || sport === "parlay") { const c = r(`data/nba/picks-${date}.json`); for (const g of (c && c.games) || []) if (g.tip_utc) t.push(Date.parse(g.tip_utc)); }
  if (sport === "nfl" || sport === "parlay") {
    const l = r(`data/nfl/picks-${date}.json`);
    for (const g of Array.isArray(l) ? l : []) if (g.date && /^\d{1,2}:\d{2}$/.test(g.kickoff || "")) {
      const [h, m] = g.kickoff.split(":").map(Number);
      const guess = Date.UTC(+g.date.slice(0, 4), +g.date.slice(5, 7) - 1, +g.date.slice(8, 10), h, m);
      const et = new Date(guess).toLocaleString("en-US", { timeZone: "America/New_York", hour12: false, hour: "2-digit" });
      t.push(guess + ((h - (+et % 24) + 24) % 24) * 36e5);
    }
  }
  if (sport === "parlay") { const p = r(`data/parlay/${date}.json`); if (p && p.legs) return Math.min(...p.legs.map(l => Date.parse(l.start_utc)).filter(Boolean)); }
  return t.length ? Math.min(...t) : null;
}
function postBy(sport, date, post) {
  if (post.kind === "reads" && post.tip_utc) {   // reads, upset watch, spotlights: before that game (or the first game) starts
    const t = Date.parse(post.tip_utc), when = new Date(t).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
    return t > Date.now() ? `post before ${when} ET` : "games already started";
  }
  if (post.kind !== "picks") return "post when you can";
  const t = firstStart(sport, date);
  if (!t || isNaN(t)) return "post before the first game";
  const when = new Date(t).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  return t > Date.now() ? `post before ${when} ET` : "games already started";
}

(async () => {
  for (const date of dates) {
    const file = path.join(ROOT, "data", sport, "social", `${date}.json`);
    if (!fs.existsSync(file)) { console.log(`${sport} ${date}: no social file`); continue; }
    const doc = JSON.parse(fs.readFileSync(file, "utf8"));
    try { writeLatest(sport, date, doc); } catch (e) { console.log("::warning::latest card page: " + e.message); }
    const logFile = path.join(ROOT, "data", "email-log", `x-posts-${sport}-${date}.json`);
    let log = { sport, date, sent: {} };
    try { log = JSON.parse(fs.readFileSync(logFile, "utf8")); log.sent = log.sent || {}; } catch (e) {}

    // Every post its own email again (Lynold, 2026-11-23: "All post emails back", after no posts reached him on
    // Nov 23; replaces the one email per slate and the posts-off switch of Nov 22). The Leo Daily Brief still has its menu.
    for (const post of doc.posts || []) {
      if (!post.text) continue;
      // A post may set update_key: the touchdown picks post is emailed again only when its three players change,
      // not when a price moves (coordinator, N6, 2026-11-27).
      const h = post.update_key ? `key:${post.update_key}` : hashOf(post), prev = log.sent[post.id];
      // NBA leans email: send once, ONLY after the evening games are locked (Lynold, 2026-12-20:
      // "the fix needs to be that we only send the email / tweet post once the evening games are locked").
      if (sport === "nba" && post.id === "props") {
        if (prev && prev.final) continue;
        const nowMs = Date.now();
        const etParts = ms => { const d = new Date(new Date(ms).toLocaleString("en-US", { timeZone: "America/New_York" })); return { d, day: d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0") }; };
        const todayEt = etParts(nowMs).day;
        if (date < todayEt) { if (prev) continue; }
        else if (date > todayEt) { continue; }
        else {
          const et = etParts(nowMs).d;
          const fivePm = nowMs + ((17 - et.getHours()) * 60 - et.getMinutes()) * 60000 - et.getSeconds() * 1000;
          let eveningIds = [];
          try {
            const pk = JSON.parse(fs.readFileSync(path.join(ROOT, `data/nba/picks-${date}.json`), "utf8"));
            eveningIds = (pk.games || []).filter(g => Date.parse(g.tip_utc) >= fivePm).map(g => String(g.game_id));
          } catch (e) {}
          let calls = [];
          try {
            const pp = JSON.parse(fs.readFileSync(path.join(ROOT, `data/nba/prop-picks/${date}.json`), "utf8"));
            calls = (pp && pp.calls) || [];
          } catch (e) {}
          const evCalls = eveningIds.length ? calls.filter(c => eveningIds.includes(String(c.game_id))) : calls;
          const allEveningLocked = evCalls.length > 0 && evCalls.every(c => !!c.locked_at) && (eveningIds.length === 0 || nowMs >= fivePm);
          if (allEveningLocked) {
            post._final = true;
          } else {
            console.log(`${sport} ${date} props: waiting until evening games are locked before sending email`);
            continue;
          }
        }
      }
      let note = "";
      if (prev && !post._final) {
        if (post.kind !== "picks" || prev.hash === h) { if (!post.update_key && !prev.sig) prev.sig = sigOf(post); continue; }
        // Same picks, only a price moved: not an update. Record the new text so later checks compare against it.
        if (!post.update_key && prev.sig && prev.sig === sigOf(post)) { prev.hash = h; continue; }
        // A no-pick night's post is never emailed again (Lynold, 2026-12-02: "Why am I getting emails of updated
        // picks and then the email is saying no picks? What exactly is the update here?"): its "Leo likes" list only
        // loses teams as their games start, so nothing about Leo's picks changed. A pick appearing later still sends.
        if (post.nopick) continue;
        // Logs written before a post had update_key hold a plain text hash; the same text is not an update.
        if (post.update_key && !/^key:/.test(prev.hash) && prev.hash === hashOf(post)) continue;
        note = prev.nopick ? "Leo now has a pick tonight. This replaces the earlier no-picks email."
          : "This replaces the earlier picks email: Leo's picks changed.";
      }
      if (post._final) note = "";   // the one email of the day, not an update
      const subject = `Leo ${sport.toUpperCase()} post ${date} ${post.id}${post._final ? " (final)" : note ? " (updated)" : ""} · ${postBy(sport, date, post)}`;
      if (DRY) { console.log(`[dry] would send: ${subject}`); continue; }
      if (!KEY || !TO) { console.log("Post emails are off (POST_EMAILS not on)."); return; }
      if (!ensurePlaywright()) return;
      const out = `/tmp/${sport}-${date}-${post.id}.jpg`;
      let card;
      try { card = render(file, post.id, out); } catch (e) { console.log(`::warning::render failed for ${subject}: ${e.message}`); continue; }
      if (card.overflow) console.log(`::warning::${subject}: graphic overflows, sent anyway`);
      const P = post.kind === "picks" ? panels(post, `${sport}-${date}-${post.id}`) : [];
      const { text, html } = bodies(post, note, chatMessage(sport, date, post), P.length);
      const res = await sendOne({
        from: FROM, to: [TO], subject, text, html,
        attachments: [
          ...P.map(x => ({ filename: path.basename(x.file), content: fs.readFileSync(x.file).toString("base64") })),
          { filename: `${sport}-${date}-${post.id}.jpg`, content: fs.readFileSync(out).toString("base64") }],
      }, { key: KEY });
      if (res.ok) {
        log.sent[post.id] = { at: new Date().toISOString(), hash: h, ...(post.update_key ? {} : { sig: sigOf(post) }), updated: !!note, ...(post._final ? { final: true } : {}), ...(post.nopick ? { nopick: true } : {}) };
        console.log(`sent: ${subject}`);
      } else {
        (log.errors = log.errors || []).push({ at: new Date().toISOString(), id: post.id, status: res.status, name: res.name, message: res.message });
        console.log(`::warning::not sent: ${subject}: ${res.status} ${res.name} ${res.message}`);
      }
    }
    if (!DRY) { fs.mkdirSync(path.dirname(logFile), { recursive: true }); fs.writeFileSync(logFile, JSON.stringify(log, null, 1) + "\n"); }
  }
})().catch(e => { console.log("::warning::send-x-posts: " + e.message); });
