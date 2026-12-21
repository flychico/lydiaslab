#!/usr/bin/env node
/**
 * X auto-post queue (Leo Manager, 2026-12-05). Lynold, Dec 5: "build a scheduled task / agent that
 * posts Leo's upgraded picks, props, TD, WR rec yards, heavy-juice fades, upset watch, and results
 * tweets to X automatically ... link in the first reply (never the main post), attaching the card
 * PNG, never double-posting, and never posting pregame picks after kickoff/tip ... browser task on
 * my computer". Spec: LEO_HANDOFF.md, Antigravity's 11:45am Dec 5 entry.
 *
 *   node scripts/build-x-queue.js <nba|nfl> <date> [<date> ...] [--no-img]
 *
 * Writes data/x-queue/<sport>-<date>.json and one card per post at
 * data/x-queue/img/<sport>-<date>-<id>-<hash>.jpg. The browser task "Leo X auto-poster"
 * (Lynold's computer) reads the queue from ndhorizon.com, posts what is due and logs what it posted
 * in the Project doc business/X_POST_LOG.md. This script never posts anything.
 *
 * Sources (words are the sport chats'; nothing here rewrites a post):
 *   data/<sport>/social/<date>.json   picks, props (NBA), td (NFL), upset, and the results posts
 *   data/nfl/rec-picks/<date>.json    NFL WR1/WR2 receiving yards calls (board built here)
 *   data/<sport>/juice-fade/<date>.json  heavy juice fades (board built here)
 *
 * Each item: key (sport|date|id, the once-only key), kind pregame|results, priority, ready_at,
 * not_after (pregame: first tip or kickoff of the slate, minus 10 minutes), text (main post, no
 * link), reply (first reply, the link), image (site path), hash, copy_ok and copy_problems.
 * A post that fails the copy check is kept with copy_ok false: the task skips it and says so.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const cp = require("child_process");
const EX = require("./lib/extra-posts");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "data/x-queue");
const IMG = path.join(OUT, "img");
const PW_DIR = "/tmp/leo-pw";
const args = process.argv.slice(2);
const NO_IMG = args.includes("--no-img");
const [sportArg, ...rest] = args.filter(a => !a.startsWith("--"));
const sport = String(sportArg || "").toLowerCase();
const dates = rest.join(" ").split(/[\s,]+/).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d));
if (!["nba", "nfl"].includes(sport) || !dates.length) { console.log("usage: build-x-queue.js <nba|nfl> <date> [...]"); process.exit(0); }

// Which posts go out automatically, and in what order inside each group (Lynold's list, Dec 5).
const PREGAME = { nba: ["props", "picks", "upset"], nfl: ["picks", "td", "recyds", "upset"] }; // "fade" removed (Lynold, 2026-12-21)
const RESULTS = { nba: ["propres", "day"], nfl: ["tdres", "day", "rday"] };
const MAX_PER_DAY = { pregame: 4, results: 2 };
const LEAD_MS = 4 * 3600e3;       // a pregame post is due from 4 hours before the first start
const CUTOFF_MS = 10 * 60e3;      // and never later than 10 minutes before it
const STALE_MS = 36 * 3600e3;     // a results post older than this is not worth posting

const readJson = p => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { return null; } };
const hashOf = s => crypto.createHash("sha1").update(String(s)).digest("hex").slice(0, 10);
const iso = t => (Number.isFinite(t) ? new Date(t).toISOString() : null);
const mmdd = d => d.slice(5, 7) + d.slice(8, 10);

/** "HH:MM" New York time on date -> epoch ms. */
function etToUtc(date, hhmm) {
  const [h, m] = String(hhmm || "").split(":").map(Number);
  if (!Number.isFinite(h)) return NaN;
  const guess = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), h, m || 0);
  const off = (t) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(t).map(x => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
  };
  return guess - off(guess);
}

/** First start of the slate: the earliest game time we can find for that date. */
function firstStart(date, posts) {
  const times = [];
  if (sport === "nfl") {
    const m = readJson(path.join(ROOT, `data/nfl/matchups/${date}.json`)) || [];
    for (const g of (Array.isArray(m) ? m : m.games || [])) times.push(etToUtc(date, g.kickoff));
  }
  for (const p of posts) if (p.tip_utc) times.push(Date.parse(p.tip_utc));
  const jf = null /* Heavy-Juice Fades removed (Lynold, 2026-12-21) */;
  for (const c of (jf && jf.calls) || []) times.push(Date.parse(c.tip_utc || c.kickoff_utc));
  const ok = times.filter(Number.isFinite);
  return ok.length ? Math.min(...ok) : NaN;
}

/** Copy rules (business/ADMIN_RULES.md); same list as scripts/send-free-list-note.js, plus "21+" (not on X). */
function copyCheck(s) {
  const bad = [];
  const BOOKS = /\b(draftkings|fanduel|betmgm|caesars|bet365|pointsbet|espn ?bet|fanatics|vegas|sportsbooks?|the books)\b/i;
  if (/[—–]/.test(s) || /\s-\s/.test(s)) bad.push("dash");
  if (s.includes("!")) bad.push("exclamation mark");
  if (/\block(s|ed)?\b/i.test(s)) bad.push("lock");
  if (/\btail(ing)?\b/i.test(s)) bad.push("tail");
  if (BOOKS.test(s)) bad.push("sportsbook name");
  if (/\b21\+/.test(s)) bad.push("21+ line");
  if (/(https?:\/\/|\b[a-z0-9-]+\.(com|org|net|io)\b)/i.test(s)) bad.push("link in the main post");
  if (EX.xlen(s) > 280) bad.push(`over 280 (${EX.xlen(s)})`);
  return bad;
}

const MKT = { pts: "PTS", reb: "REB", ast: "AST", WR_REC_YARDS: "REC YDS", rec_yds: "REC YDS" };
const price = p => (p == null || p === "" ? "" : (+p > 0 ? `+${+p}` : `${+p}`));
const side = s => (/^o/i.test(s) ? "Over" : /^u/i.test(s) ? "Under" : String(s || ""));
const dayName = date => new Date(date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
const slashDate = d => { const [y, m, day] = String(d || "").split("-").map(Number); return y && m && day ? `${m}/${day}/${y}` : String(d || ""); };
const dayWithDate = date => `${dayName(date)} ${slashDate(date)}`;

/** A board post (receiving yards calls or heavy juice fades) in the same shape as the social posts. */
function boardPost(id, date, calls, opts) {
  const emoji = sport === "nba" ? "🏀" : "🏈";
  const rows = calls.map(c => {
    const proj = c.projection ?? c.proj;
    const mk = MKT[c.market] || String(c.market || "").toUpperCase();
    return { line: `${c.player} ${side(c.side)[0]} ${c.line} ${mk} ${price(c.price)}`.trim(),
      text: `${emoji} ${c.player} ${side(c.side)} ${c.line} ${mk} ${price(c.price)}${proj != null ? `, Leo ${proj}` : ""}` };
  });
  const header = `${sport.toUpperCase()} ${opts.title} for ${dayWithDate(date)} ${emoji}`;
  const text = [header, "", opts.intro, "", ...rows.map(r => r.text)].join("\n");
  return { id, kind: "picks", hero: opts.hero, note: opts.note, header, lines: rows.map(r => r.line), record: "",
    facts: [], hashtags: [], pages: [], text, link: opts.link, reply_lead: opts.reply_lead,
    tip_utc: iso(Math.min(...calls.map(c => Date.parse(c.tip_utc || c.kickoff_utc)).filter(Number.isFinite))) || null };
}

function boards(date) {
  const out = [];
  const jf = null /* Heavy-Juice Fades removed (Lynold, 2026-12-21) */;
  const fades = ((jf && jf.calls) || []).filter(c => c.player && c.side && c.line != null && c.price != null);
  if (fades.length) out.push(boardPost("fade", date, fades, {
    title: "HEAVY JUICE FADES", hero: "Heavy Juice Fades", note: "The plus money side of heavily priced props",
    intro: "The other side of props priced -135 or shorter, where Leo likes the plus money side:",
    link: sport === "nba" ? `https://ndhorizon.com/nba/tools/player-props/?d=${mmdd(date)}` : `https://ndhorizon.com/nfl/previews/?d=${mmdd(date)}`,
    reply_lead: "Every Leo prop projection, graded in public:" }));
  if (sport === "nfl") {
    const rp = readJson(path.join(ROOT, `data/nfl/rec-picks/${date}.json`));
    const calls = ((rp && rp.calls) || []).filter(c => c.player && c.side && c.line != null);
    if (calls.length) out.push(boardPost("recyds", date, calls.map(c => ({ ...c, market: "WR_REC_YARDS", kickoff_utc: c.kickoff_utc || rp.first_kickoff_utc })), {
      title: "RECEIVING YARDS CALLS", hero: "Receiving Yards Calls", note: "Official WR1 and WR2 receiving yards calls",
      intro: "Leo's official WR1 and WR2 receiving yards calls:",
      link: `https://ndhorizon.com/nfl/receiving-yards/?d=${mmdd(date)}`,
      reply_lead: "Every receiving yards projection and the graded record:" }));
  }
  return out;
}

let pwEnv = null;
function renderEnv() {
  if (pwEnv) return pwEnv;
  let local = false;
  try { require.resolve("playwright"); local = true; } catch (e) { /* not installed here */ }
  if (!local && !fs.existsSync(path.join(PW_DIR, "node_modules", "playwright"))) {
    cp.execSync(`npm i --silent --no-audit --no-fund --prefix ${PW_DIR} playwright@1.63.0`, { stdio: "inherit" });
    cp.execSync(`npx --prefix ${PW_DIR} playwright install --with-deps chromium`, { stdio: "inherit", cwd: PW_DIR });
  }
  pwEnv = { ...process.env, NODE_PATH: [path.join(PW_DIR, "node_modules"), process.env.NODE_PATH || ""].filter(Boolean).join(":") };
  return pwEnv;
}

// The card is drawn as PNG by render-post-card.js, then saved as JPEG (about a fifth of the size) for the repo.
const TO_JPEG = `const { chromium } = require("playwright"); const fs = require("fs");
(async () => { const [src, dst] = process.argv.slice(1); const b = await chromium.launch();
  const pg = await b.newPage({ viewport: { width: 1080, height: 1350 } });
  await pg.setContent('<body style="margin:0"><img id="i" src="data:image/png;base64,' + fs.readFileSync(src).toString("base64") + '" style="width:1080px;height:1350px;display:block"></body>');
  await pg.waitForFunction(() => document.getElementById("i").complete);
  await pg.screenshot({ path: dst, type: "jpeg", quality: 88 }); await b.close(); })().catch(e => { console.error(e.message); process.exit(1); });`;

function render(doc, post, file) {
  if (NO_IMG || fs.existsSync(file)) return fs.existsSync(file);
  const os = require("os");
  const tmp = path.join(os.tmpdir(), `xq-${sport}-${doc.date}-${post.id}.json`);
  const png = path.join(os.tmpdir(), `xq-${sport}-${doc.date}-${post.id}.png`);
  fs.writeFileSync(tmp, JSON.stringify({ ...doc, posts: [post] }));
  try {
    cp.execFileSync("node", [path.join(__dirname, "render-post-card.js"), tmp, post.id, png], { env: renderEnv(), encoding: "utf8", timeout: 120000 });
    cp.execFileSync("node", ["-e", TO_JPEG, png, file], { env: renderEnv(), encoding: "utf8", timeout: 120000 });
    return fs.existsSync(file);
  } catch (e) { console.log(`::warning::card for ${sport} ${doc.date} ${post.id} failed: ${String(e.message).slice(0, 200)}`); return false; }
}

fs.mkdirSync(IMG, { recursive: true });
for (const date of dates) {
  const doc = readJson(path.join(ROOT, `data/${sport}/social/${date}.json`)) || { sport, date, posts: [] };
  doc.date = date; doc.sport = sport;
  const posts = [...(doc.posts || []), ...boards(date)];
  const start = firstStart(date, posts);
  const items = [];
  for (const p of posts) {
    const group = PREGAME[sport].includes(p.id) ? "pregame" : RESULTS[sport].includes(p.id) ? "results" : null;
    if (!group || !p.text) continue;
    if ((p.lines || []).some(l => /^No (Leo )?picks? /i.test(l)) || p.nopick) continue;   // nothing to post
    // NBA leans X post: only queue once evening games are locked (Lynold, 2026-12-20).
    let propsNotAfter = null;
    if (sport === "nba" && p.id === "props") {
      const fivePm = etToUtc(date, "17:00");
      const pk = readJson(path.join(ROOT, `data/nba/picks-${date}.json`));
      const evGames = ((pk && pk.games) || []).filter(g => Date.parse(g.tip_utc) >= fivePm);
      const evIds = evGames.map(g => String(g.game_id));
      const pp = readJson(path.join(ROOT, `data/nba/prop-picks/${date}.json`));
      const calls = (pp && pp.calls) || [];
      const evCalls = evIds.length ? calls.filter(c => evIds.includes(String(c.game_id))) : calls;
      const lockedOk = evCalls.length > 0 && evCalls.every(c => !!c.locked_at) && (evIds.length === 0 || Date.now() >= fivePm);
      if (!lockedOk) continue;
      const evTips = evGames.map(g => Date.parse(g.tip_utc)).filter(Number.isFinite);
      if (evTips.length) propsNotAfter = Math.max(...evTips) - CUTOFF_MS;
    }
    const text = String(p.text).trim();
    const reply = EX.replyText(p);
    const hash = hashOf(text);
    const created = Date.parse(p.created_at || doc.built_at || "") || Date.now();
    const notAfter = propsNotAfter != null ? propsNotAfter : (group === "pregame" && Number.isFinite(start) ? start - CUTOFF_MS : null);
    const readyAt = group === "pregame" ? Math.max(created, Number.isFinite(start) ? start - LEAD_MS : created) : created;
    const staleAt = group === "results" ? created + STALE_MS : null;
    const file = path.join(IMG, `${sport}-${date}-${p.id}-${hash}.jpg`);
    const hasImg = render(doc, p, file);
    const problems = copyCheck(text);
    if (!reply) problems.push("no reply link");
    else problems.push(...copyCheck(reply.replace(/\S*ndhorizon\.com\S*/g, "")).filter(x => x !== "link in the main post").map(x => `reply: ${x}`));
    if (group === "pregame" && !Number.isFinite(start)) problems.push("no start time found");
    items.push({ key: `${sport}|${date}|${p.id}`, id: p.id, group, priority: (group === "pregame" ? PREGAME : RESULTS)[sport].indexOf(p.id) + 1,
      ready_at: iso(readyAt), not_after: iso(notAfter), stale_at: iso(staleAt),
      text, reply, image: hasImg ? `/data/x-queue/img/${path.basename(file)}` : null, hash,
      copy_ok: problems.length === 0, copy_problems: problems });
  }
  items.sort((a, b) => (a.group === b.group ? a.priority - b.priority : a.group === "pregame" ? -1 : 1));
  const q = { sport, date, built_at: new Date().toISOString(), first_start_utc: iso(start), max_per_day: MAX_PER_DAY, items };
  const outFile = path.join(OUT, `${sport}-${date}.json`);
  fs.writeFileSync(outFile, JSON.stringify(q, null, 1) + "\n");
  // Old cards of this date whose post changed: keep only the newest per id.
  for (const f of fs.readdirSync(IMG).filter(f => f.startsWith(`${sport}-${date}-`))) {
    if (!items.some(i => i.image && i.image.endsWith("/" + f))) fs.unlinkSync(path.join(IMG, f));
  }
  console.log(`x queue ${sport} ${date}: ${items.length} item(s): ${items.map(i => `${i.id}${i.copy_ok ? "" : " (copy: " + i.copy_problems.join(", ") + ")"}`).join(", ") || "none"}`);
}
