/**
 * Extra X posts for NBA and NFL (Lynold, 2026-11-20: "how many nba games did we have
 * tonight ? how many tweets did you provide for me to tweet ? how is this helping us
 * grow faster?", then chose all four). DEC-20261120-04. Shared (Manager's file);
 * scripts/build-nba-social.js and scripts/build-nfl-social.js call it.
 *
 *   reads      every game: Leo's winner and chance ("Thunder over Pelicans (84%)")
 *   upset      Leo's winner is the market's underdog, or a coin flip (under 53%)
 *   g1..g3     spotlight: one game each, Leo's chance and the biggest reason, with that game page
 *   rday       after every game is graded: Leo's winner in every game, right or wrong
 *
 * These are READS, never picks: no price, no record beyond "Leo had X of Y winners",
 * and the graphic says "Leo's reads", never "picks". The Leo Pick and the NFL calls
 * stay the only graded calls. Numbers only from the files; no dashes, no exclamation
 * marks, no "bet", "lock" or sportsbook name. kind "reads" (sent once, see
 * scripts/send-x-posts.js); the results post is kind "results".
 *
 * game: {id, away, home (nicknames), awayCode, homeCode, tip (ISO), p_home,
 *        mlHome, mlAway (market moneylines, only to say "underdog"), url, why, strength}
 */
"use strict";
const pct = p => `${Math.round(p * 100)}%`;
const side = g => g.p_home >= 0.5 ? "home" : "away";
const fav = g => side(g) === "home" ? { team: g.home, opp: g.away, code: g.homeCode, p: g.p_home, at: "vs" } : { team: g.away, opp: g.home, code: g.awayCode, p: 1 - g.p_home, at: "at" };
const bare = u => String(u).replace(/^https?:\/\//, "");
function isDog(g) {
  const s = side(g), mine = s === "home" ? g.mlHome : g.mlAway, other = s === "home" ? g.mlAway : g.mlHome;
  return Number.isFinite(+mine) && Number.isFinite(+other) && mine !== "" && other !== "" && +mine > 0 && +other < 0;
}
const compose = (title, sub, lines, link, tags) => tail([title, sub, "", ...lines.map(l => `• ${l}`)], link, tags);

function readsPost({ sport, emoji, titleEmoji, dayTitle, games, link, tags, now }) {
  if (!games.length) return null;
  const rows = games.map(g => ({ g, f: fav(g) })).sort((a, b) => b.f.p - a.f.p);
  const lines = rows.map(({ f }) => `${f.team} over ${f.opp} (${pct(f.p)})`);
  const title = sport === "nfl" ? `${dayTitle ? dayTitle + ": " : ""}WHO LEO HAS ${titleEmoji || emoji}` : `WHO LEO HAS TONIGHT ${titleEmoji || emoji}`;   // the slate's name, not "this week" (Nov 26)
  const full = g => side(g) === "home" ? (g.homeFull || g.home) : (g.awayFull || g.away);
  const short = rows.map(({ g, f }) => `${emoji} ${full(g)} (${pct(f.p)})`);   // full names, emoji bullets (Nov 26)
  const dogs = rows.filter(({ g }) => isDog(g)).length, priced = rows.filter(({ g }) => g.mlHome !== "" && g.mlHome != null).length;
  const hook = rows.length === 1 ? "Model win chance (not an official pick):"
    : dogs ? `Model has ${dogs === 1 ? "an underdog" : word(dogs) + " underdogs"} pulling the upset:`
    : priced === rows.length ? `Model sides with ${rows.length === 2 ? "both" : "all " + word(rows.length)} favorites:`
    : "Model win chances before start (not official picks):";
  const cta = "Which team are you fading on this board? 👇";
  return { id: "reads", kind: "reads", hero: "Leo's reads", created_at: now, tip_utc: games.map(g => g.tip).sort()[0],
    header: title, lines, record: "", facts: [], hashtags: tags(rows.slice(0, 3).map(r => r.f.code)),
    text: fitAll([[title, "", hook, "", ...short, "", cta], [title, "", hook, "", ...short], tail([title, "", hook, "", ...short], link, [])]), link };
}

function upsetPost({ emoji, dayTitle, games, link, tags, now }) {
  const dogs = games.filter(isDog), flips = games.filter(g => !isDog(g) && fav(g).p < 0.53);
  if (!dogs.length && !flips.length) return null;
  // Every line names the underdog (Lynold, Nov 29: "This doesn't tell us who the under dog is bro").
  const mktDog = g => { const h = +g.mlHome, a = +g.mlAway; if (g.mlHome === "" || g.mlAway === "" || !Number.isFinite(h) || !Number.isFinite(a)) return null; return h > 0 && a < 0 ? g.home : a > 0 && h < 0 ? g.away : null; };
  const lineOf = (g, isDogGame) => {
    const f = fav(g), d = mktDog(g);
    if (isDogGame) return { short: `${f.team} (underdog) over the ${f.opp}, ${pct(f.p)}`, card: `${f.team} over ${f.opp} (${pct(f.p)}), underdog` };
    const game = `${g.away} at ${g.home}`;
    return { short: `${game}, coin flip: ${f.team} ${pct(f.p)}${d ? `, ${d} the underdog` : ""}`, card: `${game}: coin flip (${f.team} ${pct(f.p)})${d ? `, ${d} underdog` : ""}` };
  };
  const all = [...dogs.map(g => lineOf(g, true)), ...flips.map(g => lineOf(g, false))];
  const lines = all.map(x => x.card), short = all.map(x => x.short);
  const sub = dogs.length && flips.length ? "Leo sees live underdogs and coin flips on this board:"
    : dogs.length ? (dogs.length === 1 ? "The market has them as the underdog. Leo has them winning:" : "The market has them as underdogs. Leo has them winning:") : "Games too close to call:";
  const title = `UPSET WATCH 🚨`;
  const codes = [...dogs, ...flips].map(g => fav(g).code);
  const cta = dogs.length ? "Which underdog actually pulls it off? Drop yours below 👇" : "Who survives the coin flip? 👇";
  return { id: "upset", kind: "reads", hero: "Upset watch", note: sub, created_at: now, tip_utc: [...dogs, ...flips].map(g => g.tip).sort()[0],
    header: title, lines, record: "", facts: [], hashtags: tags(codes),
    text: fitAll([[title, sub, "", ...short.map(l => `• ${l}`), "", cta], [title, sub, "", ...short.map(l => `• ${l}`)]]), link };
}

/** Up to n spotlight posts: the strongest matchup, then the closest games, skipping upset-watch games. */
function spotlightPosts({ emoji, games, n = 3, tags, linkFor, now }) {
  if (games.length < 2) return [];
  const upset = new Set(games.filter(g => isDog(g) || fav(g).p < 0.53).map(g => g.id));
  const pool = games.filter(g => !upset.has(g.id) && g.why);
  const chosen = [];
  const best = pool.slice().sort((a, b) => (b.strength || 0) - (a.strength || 0))[0];
  if (best) chosen.push(best);
  const want = Math.min(n, games.length >= 7 ? 3 : games.length >= 4 ? 2 : 1);
  for (const g of pool.slice().sort((a, b) => fav(a).p - fav(b).p)) { if (chosen.length >= want) break; if (!chosen.includes(g)) chosen.push(g); }
  return chosen.map((g, i) => {
    const f = fav(g), id = `g${i + 1}`, link = linkFor(g, id);
    const title = `${g.away.toUpperCase()} AT ${g.home.toUpperCase()} 🍿`;
    const line = `${f.team} to win (${pct(f.p)})`;
    const ask = `Who do you have — ${g.away} or ${g.home}? Full breakdown in reply 👇`;
    return { id, kind: "reads", hero: "Leo's read", created_at: now, tip_utc: g.tip, game_id: g.id,
      header: title, lines: [line], record: "", facts: [g.why], hashtags: tags([g.awayCode, g.homeCode]),
      text: fitAll([[title, "", `Leo gives the ${f.team} ${pct(f.p)} to win.`, g.short || null, "", ask],
        [title, "", `Leo gives the ${f.team} ${pct(f.p)} to win.`, g.short || null]]), link };
  });
}

/** results: [{leo, opp, code, right, my, their, beatMarket}] in start order. Leo's team is written first with the
 * final score, so a miss reads plainly ("❌ Pistons 102, Raptors 105"), not as if Leo's team won (Lynold, Nov 21). */
function readsResultsPost({ emoji, dayTitle, results, link, tags, now }) {
  if (!results.length) return null;
  const right = results.filter(r => r.right).length;
  const sorted = [...results.filter(r => r.right), ...results.filter(r => !r.right)];
  const line = r => Number.isFinite(r.my) && Number.isFinite(r.their) ? `${r.right ? "✅" : "❌"} ${r.leo} ${r.my}-${r.their}` : `${r.right ? "✅" : "❌"} ${r.leo}`;
  const lines = sorted.map(line);
  const upsets = sorted.filter(r => r.right && r.beatMarket).map(r => r.leo);
  const title = right === results.length ? `LEO WENT ${right} FOR ${right}. CLEAN SWEEP. 🧹${emoji}` : `LEO WENT ${right} FOR ${results.length} ${emoji}`;   // hype voice (Nov 21)
  const rec = null;
  const call = upsets.length ? `Called the ${upsets.join(" and ")} as underdogs 🚨` : null;
  const tg = tags(upsets.length ? results.filter(r => upsets.includes(r.leo)).map(r => r.code) : []);
  return { id: "rday", kind: "results", created_at: now, header: title, lines, record: `${right} of ${results.length}`, facts: call ? [call] : [], hashtags: tg,
    text: tail([title, "", ...lines, "", rec, call], link, tg), link };
}
/**
 * The post body only. Lynold, 2026-11-26 (a Clarky's Sports Tips Thanksgiving post with 227 likes: title, one hook
 * line, three bullets, one ask, no hashtags, no link): posts carry no hashtags and no link. X shows posts with an
 * outside link to fewer people, so the link goes in the first reply (replyText below), which the post email gives
 * as its own box. head, link and tags are kept in the signature so every caller stays the same.
 * X free accounts allow 280 characters (emoji 2). Trim bullet lines from the end until it fits.
 */
const BULLET = /^(• |✅ |❌ |🏈 |🏀 |🎰 |⚾ |💰 )/u;
function tail(head, link, tags) {
  let h = head.filter(x => x != null);
  const build = () => h.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  while (xlen(build()) > 280) {
    const i = h.map((x, k) => [x, k]).filter(([x]) => BULLET.test(x)).pop();
    if (i && h.filter(x => BULLET.test(x)).length > 2) h.splice(i[1], 1); else break;
  }
  return build();
}
/** Official calls are never dropped to fit 280 characters (Lynold, Dec 1: the 5-call NBA prop post said "Five
 * official NBA prop calls" and listed two, because tail() cut bullets). Takes versions of the post from fullest to
 * shortest and returns the first that fits with every call in it; the last version is returned as is. */
function fitAll(versions) {
  const build = h => (typeof h === "string" ? h : h.filter(x => x != null).join("\n")).replace(/\n{3,}/g, "\n\n").trim();
  for (const v of versions) { const t = build(v); if (xlen(t) <= 280) return t; }
  return build(versions[versions.length - 1]);
}
/** The first reply under a post: one plain line and the link (Lynold chose "Yes, all of it", Nov 26). */
function replyText(post) {
  if (!post || !post.link) return "";
  const id = String(post.id || ""), k = post.kind;
  const lead = post.reply_lead || (post.parlay ? "The Leo Parlay and its record:"
    : k === "picks" ? "Leo's full read on every game:"
    : k === "results" ? "Every result and why Leo missed:"
    : k === "stat" || /^g\d$/.test(id) ? "Leo's full game page:"
    : "Leo's read on every game:");
  return `${lead}\n${bare(post.link)}`;
}
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const word = n => WORDS[n] || String(n);
const Word = n => { const w = word(n); return w.charAt(0).toUpperCase() + w.slice(1); };
/** X's count: links 23, emoji and other wide symbols 2, the rest 1. */
function xlen(t) {
  const s = String(t).replace(/(https?:\/\/)?[a-z0-9.-]+\.(com|org|net|io)(\/[^\s]*)?/gi, "x".repeat(23));
  let n = 0; for (const ch of s) { const c = ch.codePointAt(0); n += c > 0x2000 && !(c >= 0x2010 && c <= 0x201F) ? 2 : 1; }
  return n;
}

// ---------- hype voice (Lynold, Nov 20, DEC-20261120-05: "example of what i want our voice to sound like") ----------
// Results opener on picks: a perfect night "CLEAN SWEEP." (never "too easy": Lynold, 2026-12-06 "i never want to see us tweet \"too easy\""), more wins "WINNING NIGHT.", even "SPLIT.", more losses "NOT TONIGHT."
function opener(w, l, unit = "NIGHT") {
  if (w > 0 && l === 0) return "CLEAN SWEEP. 🧹";
  if (w > l) return `WINNING ${unit}. 🔥`;
  if (w === l) return "SPLIT. 📊";
  return "NOT TONIGHT. 📊";
}
const WITH_LEO = "With Leo or against? Drop a 🔥 if you're with Leo 👇";
/** The night's strongest pick as its own post. Label only: graded at 1 unit like every pick. */
function nukePost({ title, line, link, tags, now, tip, emoji = "", textLine, pages = [] }) {
  return { id: "nuke", pages, kind: "picks", hero: "Leo's nuke", created_at: now, tip_utc: tip || null, header: title, lines: [line], record: "", facts: [], hashtags: tags,
    text: tail([title, "", "🚨 Leo's #1 strongest call on the entire board:", "", `${emoji ? emoji + " " : ""}${textLine || line}`, "", WITH_LEO], link, tags), link };
}
/** Bleacher Report style stat line: headline, one stat per line, the result, the game page. */
function statPost({ headline, stats, result, link, tags, now, player, team }) {
  return { id: "stat", kind: "stat", hero: headline.replace(/\s*\S+$/u, ""), created_at: now, header: headline, lines: stats, record: "", facts: result ? [result] : [],
    hashtags: tags, player, team, text: tail([headline, "", ...stats, "", result || null], link, tags), link };
}

module.exports = { xlen, tail, fitAll, replyText, word, Word, BULLET, readsPost, upsetPost, spotlightPosts, readsResultsPost, isDog, fav, opener, nukePost, statPost, WITH_LEO };
