#!/usr/bin/env node
/**
 * One X play a day per sport, and its grade (Grok handoff X_BETTING_HANDOFF.md, Nov 29, 2026).
 *
 * Lynold's choices (Manager chat, 2026-11-29): the play comes only from Leo's official,
 * graded calls ("Leo's official calls only"), so the X record is the site's record;
 * it is emailed to him and he posts it himself ("Email it, I post"; no X API); the
 * other post emails keep coming as before ("Keep them alongside").
 *
 *   node scripts/x-play.js <nfl|nba> <date> [<date> ...] [--dry] [--now=<iso>]
 *
 * Row file: data/<sport>/x-play/<date>.json, one row (the shape in the handoff):
 *   { game_id, market, market_side_name, market_line, model_line, gap_points, play,
 *     play_name, why, bet, send_at, start_utc, post_text, emailed_at, posted_id,
 *     close_line, result, result_text, grade_text, grade_emailed_at }
 *   market: "moneyline" or "spread". For a moneyline call market_line is the price,
 *   model_line Leo's win chance (0 to 1) and gap_points the points of win chance
 *   above the price's chance (vig included). For a spread call market_line is the
 *   called team's line that the call is graded at, model_line Leo's margin for that
 *   team when the call was made.
 *   bet is always false here: nothing in this script decides a wager. Lynold posting
 *   it is his decision. posted_id stays null (he posts by hand).
 *
 * From 2026-11-30 the play can also be an NFL Official TD Call (data/nfl/td-picks/<date>.json, picks.official)
 * or an NBA Official Prop Call (data/nba/prop-picks/<date>.json) (Lynold, 2026-11-30: "i want it to pick up the
 * new td and prop calls"). Every candidate is ranked by the same measure, Leo's chance minus the price's chance.
 *
 * Which call: of the day's official calls on games not yet started (NFL: moneyline
 * and spread calls held from game-day reads, the same calls the picks post and the
 * grader use; NBA: Leo Picks on the card), the largest gap, as the handoff says:
 * moneyline calls by Leo's win chance minus the price's chance; spread calls only on a
 * day with no moneyline call. None: no row, no email.
 * When: NFL two hours before kickoff, and 11am ET on a Sunday for 1pm and later
 * games; NBA one hour before tip. The email goes out from the first run that has the
 * play and says when to post. Before send_at a better call can replace it, emailed
 * as "(updated)"; after send_at the row never changes.
 * Grade: once the call is graded and the closing number is saved, the reply text is
 * written and emailed once. With no close saved yet it waits for a later run and
 * never guesses.
 *
 * Words (the handoff, locked): plain speech, the team named, no capper slang, no
 * emoji, no link, no hashtags, no question. The why sentence only when Leo's files
 * hold the reason. Every number comes from Leo's files. Never fails the run.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const args = process.argv.slice(2);
const DRY = args.includes("--dry");
const arg = k => (args.find(a => a.startsWith(`--${k}=`)) || "").split("=").slice(1).join("=");
const NOW = arg("now") ? Date.parse(arg("now")) : Date.now();
const [sportArg, ...rest] = args.filter(a => !a.startsWith("--"));
const SPORT = String(sportArg || "").toLowerCase();
const DATES = rest.join(" ").split(/[\s,]+/).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d));
if (!["nfl", "nba"].includes(SPORT) || !DATES.length) { console.log("usage: x-play.js <nfl|nba> <date> [...]"); process.exit(0); }

const readJson = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return d; } };
function readCsv(file) {
  if (!fs.existsSync(file)) return [];
  const [head, ...lines] = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  const h = head.split(",");
  return lines.map(l => { const c = l.split(","); return Object.fromEntries(h.map((k, i) => [k, c[i] ?? ""])); });
}
const num = v => { const x = typeof v === "number" ? v : parseFloat(v); return Number.isFinite(x) ? x : null; };
const r1 = x => Math.round(x * 10) / 10;
const am = v => (v > 0 ? "+" : "") + Math.round(v);
const ln = v => v === 0 ? "even" : (v > 0 ? "+" : "") + r1(v);            // a team's spread number
const implied = p => p < 0 ? -p / (-p + 100) : 100 / (p + 100);          // price to chance, vig included
const pct = p => `${Math.round(p * 100)}%`;
const pts = x => { const v = r1(Math.abs(x)); return `${v} point${v === 1 ? "" : "s"}`; };
const etTime = ms => new Date(ms).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
const etParts = ms => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", hour12: false })
  .formatToParts(new Date(ms)).map(p => [p.type, p.value]));
function etAt(date, hh, mm) {   // HH:MM Eastern on date -> ms
  const guess = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), hh, mm);
  const et = +new Date(guess).toLocaleString("en-US", { timeZone: "America/New_York", hour12: false, hour: "2-digit" }) % 24;
  return guess + ((hh - et + 24) % 24) * 36e5;
}
const lastName = n => { const w = String(n || "").trim().split(/\s+/); const sfx = /^(jr\.?|sr\.?|ii|iii|iv|v)$/i; return (w.length > 1 && sfx.test(w[w.length - 1]) ? w[w.length - 2] : w[w.length - 1]) || n; };
const STAT = { reb: "rebounds", pts: "points", ast: "assists", pra: "points, rebounds and assists" };
const modelVoice = s => String(s || "").replace(/^Leo's /, "The model's ").replace(/^Leo /, "The model ")
  .replace(/\bLeo's\b/g, "the model's").replace(/\bLeo\b/g, "the model");
const clean = s => String(s || "").replace(/\s*[–—]\s*/g, ", ").replace(/!/g, ".").trim();

/* ---------------- candidates: the day's official calls ---------------- */

function nflCandidates(date) {
  const DIR = path.join(ROOT, "data", "nfl");
  const CALLS = require("./lib/nfl-calls");
  const { preKickoffReads } = require("./lib/prediction-history");
  const TEAMS = require("./lib/nfl-teams");
  const PC = (() => { try { return require("./lib/nfl-page-copy"); } catch (e) { return null; } })();
  const picks = readJson(path.join(DIR, `picks-${date}.json`), []);
  if (!Array.isArray(picks) || !picks.length) return [];
  const mj = readJson(path.join(DIR, "matchups", `${date}.json`));
  const mlist = Array.isArray(mj) ? mj : (mj && mj.games) || [];
  const READS = preKickoffReads(path.join(DIR, "prediction-history.csv"), date);   // game-day reads only (OD-11)
  const out = [];
  for (const g of picks) {
    const reads = READS.get(g.game_id);
    if (!reads || !reads.length) continue;
    const last = reads[reads.length - 1];
    const start = Date.parse(last.kickoff_utc);
    const H = CALLS.held(reads);
    const m = mlist.find(x => x.game_id === g.game_id);
    let why = null;
    if (PC && m) { try { const s = PC.biggestDriver(m); if (s && !/keeps it closer/.test(s)) why = clean(modelVoice(s)); } catch (e) { why = null; } }
    if (H.ml && H.ml.call) {
      const row = H.ml.row, team = H.ml.call;
      const price = num(row.price);
      const p = team === row.pick ? num(row.model_prob) : 1 - num(row.model_prob);
      if (price != null && p != null) out.push({ game_id: g.game_id, market: "moneyline", team, name: TEAMS.nick(team),
        opp: TEAMS.nick(team === g.home ? g.away : g.home), home: g.home, away: g.away, price, p, start, why: team === (m && m.leo && m.leo.game && m.leo.game.pick) ? why : null });
    }
    if (H.spread && H.spread.call) {
      const team = H.spread.call;
      const locked = reads.find(r => r.spread_lock_status === "locked");            // Tuesday's read that made the call
      const callRow = locked || H.spread.row;
      const homeLine = num(H.spread.lineValue != null ? H.spread.lineValue : (callRow.spread_lock_line != null ? callRow.spread_lock_line : callRow.spread_line));
      const homeMargin = num(callRow.exp_margin);
      const pk = num(last.model_prob), p = team === last.pick ? pk : (pk != null ? 1 - pk : null);
      if (homeLine != null && homeMargin != null) out.push({ game_id: g.game_id, market: "spread", team, name: TEAMS.nick(team),
        opp: TEAMS.nick(team === g.home ? g.away : g.home), home: g.home, away: g.away,
        line: team === g.home ? -homeLine : homeLine, margin: team === g.home ? homeMargin : -homeMargin, tuesday: !!locked,
        p, start, why: team === (m && m.leo && m.leo.game && m.leo.game.pick) ? why : null });
    }
  }
  // Official TD Calls (scripts/lib/nfl-td-calls.js), frozen before kickoff, graded at the price at Leo's read.
  const td = readJson(path.join(DIR, "td-picks", `${date}.json`));
  for (const t of ((td && td.picks && td.picks.official) || [])) {
    const price = num(t.price), p = num(t.chance), start = Date.parse(t.kickoff_utc);
    if (price == null || p == null || !Number.isFinite(start)) continue;
    const [away, home] = String(t.matchup || "").split(" @ ");
    const rz = num(t.rz_pg);
    out.push({ game_id: t.game_id, market: "td", player: t.player, last: lastName(t.player), team: t.team, home, away, price, p, start,
      why: rz != null && rz >= 1 ? `${lastName(t.player)} averages ${r1(rz)} red zone touches a game.` : null });
  }
  return out;
}

function nbaCandidates(date) {
  const DIR = path.join(ROOT, "data", "nba");
  const URLS = require("./lib/nba-urls");
  const W = (() => { try { return require("./lib/nba-why"); } catch (e) { return null; } })();
  const card = readJson(path.join(DIR, `picks-${date}.json`));
  const locks = readJson(path.join(DIR, "pick-locks", `${date}.json`), { games: {} });
  if (!card || !Array.isArray(card.games)) return [];
  const out = [];
  for (const g of card.games) {
    const pk = g.leo && g.leo.pick;
    if (!pk || !pk.ok) continue;                                    // Leo Picks only (60%+, better than -230)
    const lock = (locks.games || {})[String(g.game_id)];
    const price = num(lock ? lock.price : pk.price), p = num(lock ? lock.p : pk.p);
    if (price == null || p == null) continue;
    const side = pk.side, opp = side === "home" ? "away" : "home";
    const name = URLS.nick(g[side], g[side + "_name"]), oname = URLS.nick(g[opp], g[opp + "_name"]);
    let why = null;
    if (W) {
      try {
        const d = (W.why(g).drivers || [])[0];
        if (d && d.team === g[side]) {
          const v = pts(d.pts);
          why = d.key === "ratings" ? `The ${name} rate ${v} better than the ${oname} on results so far.`
            : d.key === "home_court" ? `Home court is worth ${v} to the ${name}.`
            : d.key === "rest" ? `The ${name} are the more rested team, worth ${v}.`
            : d.key === "back_to_back" ? `The ${oname} are on the second night of a back to back, worth ${v} to the ${name}.`
            : d.key === "missing_players" ? `Injuries on the ${oname} side are worth ${v} to the ${name}.` : null;
        }
      } catch (e) { why = null; }
    }
    out.push({ game_id: String(g.game_id), market: "moneyline", team: g[side], name, opp: oname, home: g.home, away: g.away,
      price, p, start: Date.parse(g.tip_utc), why });
  }
  // Official Prop Calls (scripts/lib/nba-prop-calls.js), frozen at tip, graded at the side's price.
  const pp = readJson(path.join(DIR, "prop-picks", `${date}.json`));
  for (const c of ((pp && pp.calls) || [])) {
    const price = num(c.price), line = num(c.line), proj = num(c.proj), start = Date.parse(c.tip_utc);
    if (price == null || line == null || proj == null || !Number.isFinite(start) || !["over", "under"].includes(c.side)) continue;
    const edge = num(c.edge), p = edge != null ? implied(price) + edge : null;
    out.push({ game_id: String(c.game_id || ""), market: "prop", stat: c.market, player: c.player, last: lastName(c.player), team: c.team,
      side: c.side, line, proj, price, p, start, why: null });
  }
  return out;
}

/* ---------------- the post ---------------- */

function sendAt(c, date) {
  if (SPORT === "nba") return c.start - 60 * 60e3;
  const e = etParts(c.start);
  if (e.weekday === "Sun" && +e.hour >= 13) return etAt(date, 11, 0);
  return c.start - 120 * 60e3;
}

function postText(c) {
  const L = [];
  if (c.market === "td") {
    L.push(`The market has ${c.player} to score a touchdown at ${am(c.price)}, about ${pct(implied(c.price))}. The model has him at ${pct(c.p)}.`);
    L.push(`I'm taking ${c.last} to score.`);
  } else if (c.market === "prop") {
    const st = STAT[c.stat] || c.stat;
    L.push(`The market has ${c.player} at ${c.line} ${st}. The model has him at ${r1(c.proj)}.`);
    L.push(`I'm taking the ${c.side} on this. ${c.last} ${c.side} ${c.line} ${st}.`);
  } else if (c.market === "moneyline") {
    const mk = implied(c.price);
    // Both chances as they are, no "That is N points" (Lynold, 2026-11-29: "never say this. saying points in
    // sports is misleading"; a gap in win chance read as points scored).
    L.push(`The market has the ${c.name} at ${am(c.price)}, about ${pct(mk)}. The model has the ${c.name} at ${pct(c.p)}.`);
    L.push(`I'm taking the ${c.name} to win.`);
  } else {
    const fav = c.line < 0 || (c.line === 0 && c.margin > 0);
    const when = c.tuesday ? " on Tuesday" : "";
    const leo = c.margin >= 0 ? `the ${c.name} winning by ${r1(c.margin)}` : `the ${c.name} losing by ${r1(-c.margin)}`;
    L.push(`The market had the ${c.name} at ${ln(c.line)}${when}. The model had ${leo}.`);
    L.push(`I'm taking the ${fav ? "favorite" : "underdog"} on this. The ${c.name}.`);
  }
  if (c.why) L.push(c.why);
  return L.join("\n");
}

function rowFor(c, date) {
  if (c.market === "td" || c.market === "prop") {
    const st = c.market === "prop" ? (STAT[c.stat] || c.stat) : null;
    return {
      game_id: c.game_id, market: c.market, stat: c.stat || null, market_side_name: c.player,
      market_line: c.market === "prop" ? c.line : c.price, market_price: c.price, model_line: c.market === "prop" ? r1(c.proj) : r1(c.p * 1000) / 1000,
      gap_points: c.p != null ? Math.round(c.p * 100) - Math.round(implied(c.price) * 100) : null,
      play: c.market === "prop" ? c.side : "td", play_name: c.player, last_name: c.last, stat_word: st, team: c.team, home: c.home || null, away: c.away || null,
      why: c.why || null, bet: false, send_at: new Date(sendAt(c, date)).toISOString(), start_utc: new Date(c.start).toISOString(),
      post_text: postText(c), emailed_at: null, posted_id: null, close_line: null, result: null, result_text: null, grade_text: null, grade_emailed_at: null
    };
  }
  const mk = c.market === "moneyline";
  return {
    game_id: c.game_id, market: c.market, market_side_name: c.name,
    market_line: mk ? c.price : c.line, model_line: mk ? r1(c.p * 1000) / 1000 : r1(c.margin),
    gap_points: mk ? Math.round(c.p * 100) - Math.round(implied(c.price) * 100) : r1(Math.abs(c.margin + c.line)),
    play: mk ? "moneyline" : (c.line < 0 || (c.line === 0 && c.margin > 0) ? "favorite" : "underdog"),
    play_name: c.name, team: c.team, opponent: c.opp, home: c.home, away: c.away, tuesday_line: !!c.tuesday,
    why: c.why || null, bet: false, send_at: new Date(sendAt(c, date)).toISOString(), start_utc: new Date(c.start).toISOString(),
    post_text: postText(c), emailed_at: null, posted_id: null, close_line: null, result: null, result_text: null, grade_text: null, grade_emailed_at: null
  };
}

/* ---------------- the grade ---------------- */

function nflGrade(row, date) {
  const DIR = path.join(ROOT, "data", "nfl");
  const mk = row.market === "moneyline" ? "moneyline" : "spread";
  const led = readCsv(path.join(DIR, "nfl-results-log.csv")).filter(r => r.date === date && r.game_id === row.game_id && r.market === mk && r.result);
  const g = led[led.length - 1];
  if (!g) return null;
  const rev = ((readJson(path.join(DIR, "results-review.json"), {}) || {}).games || []).find(x => x.date === date && x.away === row.away && x.home === row.home);
  if (!rev || !rev.score) return null;
  const mine = row.team === row.home ? rev.score.home : rev.score.away, theirs = row.team === row.home ? rev.score.away : rev.score.home;
  const clv = readCsv(path.join(DIR, "clv-log.csv")).filter(r => r.date === date && r.kind === mk && r.team === row.team && r.matchup === `${row.away} @ ${row.home}`);
  const cl = clv[clv.length - 1];
  let close = null;
  if (cl) {
    if (mk === "moneyline") close = num(cl.close_price);
    else { const h = num(cl.close_line); if (h != null) close = row.team === row.home ? -h : h; }   // home favoured by h: the home team's number is -h
  }
  return { result: g.result, mine, theirs, close };
}

function nbaGrade(row, date) {
  const L = readCsv(path.join(ROOT, "data", "nba", "results-ledger.csv")).filter(r => r.date === date && String(r.game_id) === String(row.game_id));
  const g = L[L.length - 1];
  if (!g || !g.pick_result) return null;
  const home = row.team === g.home;
  const mine = num(home ? g.home_score : g.away_score), theirs = num(home ? g.away_score : g.home_score);
  const res = { win: "W", loss: "L", push: "P" }[g.pick_result] || null;
  return res ? { result: res, mine, theirs, close: num(g.pick_close_price) } : null;
}

// TD and prop calls: the grade comes from the call files once graded. No closing price is saved for them, so the
// reply names the price the call is graded at, never a guessed close.
function propGrade(row, date) {
  if (row.market === "td") {
    const td = readJson(path.join(ROOT, "data", "nfl", "td-picks", `${date}.json`));
    const t = ((td && td.picks && td.picks.official) || []).find(x => x.player === row.play_name && x.game_id === row.game_id);
    if (!t || !t.result) return null;
    const L = row.last_name || lastName(row.play_name);
    const text = t.result === "W" ? `${L} scored. The pick won at ${am(row.market_price)}.`
      : t.result === "L" ? `${L} did not score. The pick lost at ${am(row.market_price)}.`
      : `${L} did not play. The pick is void.`;
    return { result: t.result, text };
  }
  const pp = readJson(path.join(ROOT, "data", "nba", "prop-picks", `${date}.json`));
  const c = ((pp && pp.calls) || []).find(x => x.player === row.play_name && String(x.game_id || "") === String(row.game_id || "") && x.market === row.stat);
  if (!c || !c.result) return null;
  const L = row.last_name || lastName(row.play_name), st = row.stat_word || STAT[row.stat] || row.stat;
  const text = c.result === "void" ? `${L} did not play. The pick is void.`
    : c.result === "P" ? `${L} had ${c.actual} ${st}, right on ${row.market_line}. A push.`
    : `${L} had ${c.actual} ${st}. The ${row.play} ${c.result === "W" ? "hit" : "missed"} at ${row.market_line}, priced ${am(row.market_price)}.`;
  return { result: c.result, text };
}

function gradeText(row, gr) {
  const won = gr.mine > gr.theirs, by = Math.abs(gr.mine - gr.theirs);
  const score = `${Math.max(gr.mine, gr.theirs)} to ${Math.min(gr.mine, gr.theirs)}`;
  if (row.market === "moneyline") {
    const what = won ? `The ${row.play_name} beat the ${row.opponent}, ${score}.` : `The ${row.play_name} lost to the ${row.opponent}, ${score}.`;
    return `${what} The pick ${gr.result === "W" ? "won" : gr.result === "P" ? "was a push" : "lost"}. The market closed at ${am(gr.close)}.`;
  }
  const what = by === 0 ? `The ${row.play_name} tied the ${row.opponent}.` : won ? `The ${row.play_name} won by ${by}.` : `The ${row.play_name} lost by ${by}.`;
  const side = row.play === "favorite" ? "favorite" : "underdog";
  const cover = gr.result === "W" ? `The ${side} covered.` : gr.result === "P" ? "It landed on the number, a push." : `The ${side} did not cover.`;
  return `${what} ${cover} The market closed at ${ln(gr.close)}.`;
}

/* ---------------- email ---------------- */

// Stopped (Lynold, 2026-12-25): "I do not use the graphics in the email, i use what the website produce."
// The play file is still saved for the site. Set POST_EMAILS=on to bring it back.
const KEY = process.env.RESEND_API_KEY, TO = process.env.POST_EMAILS === "on" ? process.env.AUDIT_EMAIL : "";
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
async function email(subject, intro, text, note) {
  const html = `<div style="font-family:Georgia,serif;max-width:560px;color:#1A2535">
<p style="font-size:14px;color:#555">${esc(intro)}</p>
<div style="border:1px solid #C9A84C;border-radius:8px;padding:14px 16px;font-size:17px;line-height:1.5;white-space:pre-wrap;background:#FBF8F1">${esc(text)}</div>
<p style="font-size:12px;color:#777;margin-top:14px">${esc(note)}</p></div>`;
  const body = { from: "Leo <cards@ndhorizon.com>", to: [TO], subject, html, text: `${intro}\n\n${text}\n\n${note}` };
  if (DRY || !KEY || !TO) { console.log(`[dry] ${subject}\n${text}\n`); return true; }
  try { const { sendOne } = require("./lib/nba-send"); const r = await sendOne(body, { key: KEY }); if (!r.ok) console.log(`::warning::x-play email failed: ${r.status} ${r.name || ""} ${r.message || ""}`); return r.ok; }
  catch (e) { console.log(`::warning::x-play email failed: ${e.message}`); return false; }
}
const RULE_NOTE = "One post, no link, no emoji, no hashtags. When the game ends this email's follow up is the reply to put under it. The loss stays up.";

/* ---------------- main ---------------- */

(async () => {
  for (const date of DATES) {
    try {
      const dir = path.join(ROOT, "data", SPORT, "x-play"), file = path.join(dir, `${date}.json`);
      let row = readJson(file);
      // 1. Pick or refresh the play (only before send_at and before the start).
      if (!row || (NOW < Date.parse(row.send_at) && NOW < Date.parse(row.start_utc))) {
        const cands = (SPORT === "nfl" ? nflCandidates(date) : nbaCandidates(date)).filter(c => Number.isFinite(c.start) && NOW < c.start);
        // The handoff: "If several rows qualify, post the largest gap." Moneyline calls by the points of win chance
        // above the price's chance; spread calls (Leo within a point of the line by rule) only on a day with no
        // moneyline call, by points off the line.
        // Moneyline, TD and prop calls share one measure (Leo's chance minus the price's chance); spread calls,
        // which carry no chance of their own, only on a day with none of the others.
        const chanceGap = c => c.p != null ? c.p - implied(c.price) : -Infinity;
        const spread = c => c.market === "spread";
        cands.sort((a, b) => spread(a) !== spread(b) ? (spread(a) ? 1 : -1)
          : spread(a) ? Math.abs(b.margin + b.line) - Math.abs(a.margin + a.line) : chanceGap(b) - chanceGap(a));
        const best = cands[0];
        if (best) {
          const next = rowFor(best, date);
          if (!row) row = next;
          else if (row.post_text !== next.post_text) row = row.emailed_at ? { ...next, replaced: (row.replaced || 0) + 1, previous_text: row.post_text } : next;
        }
      }
      if (!row) { console.log(`x-play ${SPORT} ${date}: no official call, no post`); continue; }
      // 2. Email the play once (again as "(updated)" when a better call replaced it before send_at).
      if (!row.emailed_at && NOW < Date.parse(row.start_utc)) {
        const at = Date.parse(row.send_at), late = NOW >= at;
        const subj = `${row.replaced ? "(updated) " : ""}X play ${SPORT.toUpperCase()}: ${late ? "post now" : `post at ${etTime(at)} ET`}, ${row.play_name}`;
        const intro = row.replaced ? `This replaces the earlier play (${String(row.previous_text || "").split("\n")[0]}). Post this one instead.` : `Leo's play for ${date}. Post it as written${late ? " now" : ` at ${etTime(at)} ET`}, before the ${etTime(Date.parse(row.start_utc))} ET start.`;
        if (await email(subj, intro, row.post_text, RULE_NOTE)) row.emailed_at = new Date(NOW).toISOString();
      }
      // 3. The grade, once graded and the close is saved.
      if (row.emailed_at && !row.grade_emailed_at && NOW > Date.parse(row.start_utc)) {
        if (row.market === "td" || row.market === "prop") {
          const pg = propGrade(row, date);
          if (pg) {
            row.result = pg.result; row.result_text = pg.text; row.grade_text = pg.text;
            const subj = `X play ${SPORT.toUpperCase()} result: reply under your ${row.play_name} post`;
            if (await email(subj, `Reply to your ${row.play_name} post with this, today, win or lose. Do not quote it.`, pg.text, "The post and this reply stay up.")) row.grade_emailed_at = new Date(NOW).toISOString();
          }
        }
        const gr = (row.market === "td" || row.market === "prop") ? null : SPORT === "nfl" ? nflGrade(row, date) : nbaGrade(row, date);
        if (gr && gr.close != null && gr.mine != null && gr.theirs != null) {
          row.result = gr.result; row.close_line = gr.close; row.result_text = gradeText(row, gr); row.grade_text = row.result_text;
          const subj = `X play ${SPORT.toUpperCase()} result: reply under your ${row.play_name} post`;
          if (await email(subj, `Reply to your ${row.play_name} post with this, today, win or lose. Do not quote it.`, row.result_text, "The post and this reply stay up.")) row.grade_emailed_at = new Date(NOW).toISOString();
        } else if (gr) console.log(`x-play ${SPORT} ${date}: graded, waiting for the closing number`);
      }
      if (DRY) { console.log(`[dry] not saved: ${file}`); continue; }
      fs.mkdirSync(dir, { recursive: true });
      const out = JSON.stringify(row, null, 2) + "\n";
      if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== out) fs.writeFileSync(file, out);
      console.log(`x-play ${SPORT} ${date}: ${row.play_name} (${row.market}), send_at ${row.send_at}, emailed ${!!row.emailed_at}, graded ${!!row.grade_emailed_at}`);
    } catch (e) { console.log(`::warning::x-play ${SPORT} ${date}: ${e.message}`); }
  }
})();
