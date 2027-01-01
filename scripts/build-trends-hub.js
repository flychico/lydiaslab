#!/usr/bin/env node
"use strict";
/*
 * /nfl/trends/ and /nba/trends/, one layout for both (Lynold, 2026-12-27: "the nfl and nba page look like two different site
 * when they should be synce to look and feel alike"). This is the only source of both pages: edit here, never the HTML.
 *
 * Reads files other jobs already refresh. Writes:
 *   data/trends/<sport>-hub.json     games on the page, trend records, graded list
 *   data/trends/<sport>-agree.json   the "Leo and the trend agree" test, from zero on 2026-12-27
 *   data/trends/nfl-registry.json    when each NFL trend was found and its record then
 *   <sport>/trends/index.html
 * Lines are for display and grading only. Nothing here feeds a Leo call, a post, an email, a feed or an official record.
 * Rules: scripts/lib/trend-hub.js. Test: scripts/test/test-trends-hub.js.
 *
 * Usage: node scripts/build-trends-hub.js [nfl] [nba]
 */
const fs = require("fs");
const path = require("path");
const H = require("./lib/trend-hub.js");
const NFL = require("./lib/nfl-teams.js");
const NBA = require("./build-trends-nba.js");
const ROOT = path.join(__dirname, "..");
const NOW = Date.now();
const file = (p) => path.join(ROOT, p);
const json = (p, d = null) => { try { return JSON.parse(fs.readFileSync(file(p), "utf8")); } catch { return d; } };
/** Records must never restart from zero because a file is damaged: missing is fine, unreadable stops the run. */
const kept = (p, d) => (fs.existsSync(file(p)) ? JSON.parse(fs.readFileSync(file(p), "utf8")) : d);
const save = (p, o) => fs.writeFileSync(file(p), typeof o === "string" ? o : JSON.stringify(o, null, 1) + "\n");
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const sgn = (x) => (x > 0 ? "+" : "") + x;
const V = "20261227b";

const SPORT = {
  nfl: {
    name: "NFL", nick: NFL.nick, url: require("./lib/nfl-urls.js").matchupUrl, h1: "NFL betting trends for this week&rsquo;s games", h1off: "NFL betting trends, tested on every game since 2000",
    title: "NFL Betting Trends Tool: ATS, Moneyline and Totals Since 2000 | Leo Trends",
    desc: "Free NFL betting trends explorer. Build any situation (home underdogs after a loss, teams off a bye, division games, cold weather) and see its record against the spread, straight up and on totals since 2000, with units, ROI and every game.",
    ogTitle: "Leo NFL Trends: test any betting trend since 2000", ogDesc: "Stack conditions and see the record, units and ROI against the spread, on the moneyline and on totals, plus which upcoming games fit.",
    twTitle: "Leo NFL Trends Explorer", twDesc: "Test any NFL betting trend since 2000: ATS, moneyline, over and under.",
    appDesc: "Free NFL betting trends tool: build any situation and see its record against the spread, straight up and on totals since 2000, with units, ROI and every game.",
    span: "every game since 2000", more: "More conditions: streaks, win %, opponent, prime time, week, weather, stadium",
    off: "There are no NFL games this week. Build a trend below on every game since 2000. Game cards return with the next season.",
    faq: [
      ["What is an NFL betting trend?", "A trend is how teams in one situation have done in the past, for example home underdogs after a loss against the spread. Leo Trends grades every NFL game since 2000 at its closing line so you can check a spot yourself."],
      ["Do trends predict what happens next?", "No. A trend is a record of the past. With enough filters some records land far from 50% by luck, so look at the sample size, how many seasons were winners, and whether there is a football reason behind it."],
      ["Where do the lines and results come from?", "Scores and closing spreads, moneylines and totals come from the open nflverse games file. Spread and total units use -110; moneyline units use the closing moneyline. The line on each game card is the one Leo's own number was compared with."],
      ["Does Leo use trends in its picks?", "No. Leo's calls come from its own model and are frozen before kickoff and graded in public. Trends are a separate research tool."]
    ],
    links: '<a href="/nfl/previews/">See Leo&rsquo;s official NFL calls this week &rarr;</a> &middot; <a href="/nfl/results/">Every Leo call, graded &rarr;</a>'
  },
  nba: {
    name: "NBA", nick: NBA.nick, url: require("./lib/nba-urls.js").matchupUrl, h1: "NBA betting trends for tonight&rsquo;s games", h1off: "NBA betting trends, tested on every game since 2025",
    title: "NBA Betting Trends Tool: ATS, Moneyline and Totals | Leo Trends",
    desc: "Free NBA betting trends explorer. Backtest any NBA situation (back to backs, rest edges, blowout bounce-backs, road underdogs, totals) with record, units, ROI, cumulative curve, and downloadable PNG share cards.",
    ogTitle: "Leo NBA Trends: backtest any NBA betting trend", ogDesc: "Stack conditions and see the record, units and ROI against the spread, on the moneyline and on totals, plus tonight's games that fit.",
    twTitle: "Leo NBA Trends Explorer", twDesc: "Test any NBA betting trend: ATS, moneyline, over and under, rest days, back to backs, and blowout bounce-backs.",
    appDesc: "Free NBA betting trends explorer: backtest spreads, moneylines, totals, rest days, back to backs, and blowout bounce-backs.",
    span: "every game since 2025", more: "More conditions: streaks, win %, opponent, totals, moneylines, day of week",
    off: "There are no NBA games in the next few days. Build a trend below on every game since 2025.",
    faq: [
      ["What is an NBA betting trend?", "A trend is how NBA teams in one situation have performed in the past, for example underdogs after a 15+ point win or teams on a back to back. Leo Trends grades every game in our 2025-26 and 2026-27 database at its closing line so you can verify a spot yourself."],
      ["Do trends predict what happens next?", "No. A trend is a record of the past. Always check the sample size, season split, and injury context."],
      ["Where do the lines and results come from?", "Leo saves the scores and closing lines for every NBA game. Spread and total units use -110; moneyline units use the closing moneyline. The line on each game card is the one Leo's own number was compared with."],
      ["Does Leo use trends in its NBA picks?", "No. Leo's official NBA calls come strictly from its statistical model and are frozen before tipoff and graded in public."]
    ],
    links: '<a href="/nba/previews/">See Leo&rsquo;s official NBA calls tonight &rarr;</a> &middot; <a href="/nba/results/">Every Leo NBA call, graded &rarr;</a>'
  }
};

const numOr = (v) => (v == null || v === "" || !Number.isFinite(+v) ? null : +v);
const day = (ymd, o = { weekday: "long", month: "long", day: "numeric" }) => new Date(ymd + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", ...o });
const clock = (iso) => new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) + " ET";

/** Day of the newest finished game, YYYYMMDD. */
const lastFinal = (C) => C.d.reduce((m, d, i) => (C.pf[i] != null && d > m ? d : m), 0);
/** NBA play-in and playoffs run from mid April; the regular season has ended by April 12. */
const nbaPlayoff = (d) => d % 10000 >= 413 && d % 10000 < 901;
/** Every game's two rows by id, and finished scores by id. */
function indexGames(C) {
  const rows = new Map(), scores = new Map();
  for (let i = 0; i < C.s.length; i++) {
    if (!rows.has(C.gid[i])) rows.set(C.gid[i], []);
    rows.get(C.gid[i]).push(i);
  }
  for (const [gid, [a]] of rows) if (C.pf[a] != null) scores.set(gid, C.ha[a] === 0 ? { hs: C.pa[a], as: C.pf[a], date: H.intDate(C.d[a]) } : { hs: C.pf[a], as: C.pa[a], date: H.intDate(C.d[a]) });
  return { rows, scores };
}

/** Raw games for the page: {gid, date, start, away, home, line, leo, hs, as, final, playoff}. */
function nflGames(C, idx) {
  // In nfl-games.json the first row of each pair is always the home side.
  const homeRows = [...idx.rows.values()].map(([i]) => ({ i, s: C.s[i], w: C.w[i], d: C.d[i] })).filter((r) => r.s === C.s[C.s.length - 1]);
  const wk = H.nflWeek(homeRows, NOW);
  if (!wk) return null;
  const files = {}, up = new Map((json("data/trends/nfl-library.json", {}).upcoming_games || []).map((u) => [u.gid, u]));
  const games = wk.games.map(({ i }) => {
    const gid = C.gid[i], date = H.intDate(C.d[i]);
    files[date] = files[date] || json(`data/nfl/matchups/${date}.json`, []);
    const m = files[date].find((x) => x.game_id === gid) || {}, u = up.get(gid) || {}, fr = m.final_report || {};
    const sc = idx.scores.get(gid) || (numOr(fr.home_score) != null ? { hs: +fr.home_score, as: +fr.away_score } : null);
    const sp = numOr(m.spread_line);
    return { gid, date, start: H.etIso(date, m.kickoff || u.time), away: C.op[i], home: C.tm[i], line: sp == null ? null : sp === 0 ? 0 : -sp, leo: numOr(m.leo && m.leo.game && m.leo.game.exp_margin), final: !!sc, ...(sc || {}), playoff: !!C.post[i] };
  });
  const first = games.map((g) => g.date).sort();
  return { games, eye: games.some((g) => g.playoff) ? "NFL playoffs" : "NFL · Week " + wk.week, title: `${day(first[0], { month: "short", day: "numeric" })} to ${day(first[first.length - 1], { month: "short", day: "numeric" })}` };
}
function nbaGames(C, idx) {
  const today = H.etDate(NOW), hour = +new Date(NOW).toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" });
  for (let n = hour < 4 ? -1 : 0; n <= 3; n++) {   // late tips finish after midnight
    const date = H.dayAdd(today, n), pk = json(`data/nba/picks-${date}.json`);
    const games = ((pk && pk.games) || []).map((g) => {
      const gid = String(g.game_id), sc = g.completed && numOr(g.hs) != null ? { hs: +g.hs, as: +g.as } : idx.scores.get(gid);
      return { gid, date, start: g.tip_utc || null, away: NBA.normTeam(g.away), home: NBA.normTeam(g.home), line: numOr(g.market && g.market.home_spread), leo: numOr(g.leo && g.leo.home_margin), final: !!sc, ...(sc || {}), playoff: nbaPlayoff(+date.replace(/-/g, "")) };
    });
    if (!games.length || games.every((g) => g.final || (n < 0 && NOW - Date.parse(g.start) > 5 * 36e5))) continue;
    return { games, eye: n > 0 ? "NBA · Next games" : "NBA · Tonight&rsquo;s games", title: day(date) };
  }
  return null;
}

/** The trends allowed to drive a card, strongest first: {id, title, found_date, found_on, since, hash, flip, fits(i, sl)}. */
function nflTrends(D) {
  const C = D.cols, lib = json("data/trends/nfl-library.json"), from = D.last_season - 9;
  const reg = H.updateNflRegistry(kept("data/trends/nfl-registry.json", {}), lib, H.etDate(NOW), lastFinal(C));
  const top = new Map(lib.trends.map((t, k) => [t.id, k])), all = [], ledger = [];
  for (const [id, r] of Object.entries(reg)) {
    const rows = H.nflSince(C, r, { trend_title: r.title }), since = H.tally(rows);
    if (!r.retired && since.w + since.l >= H.RETIRE_AFTER && since.units < 0) r.retired = H.etDate(NOW);
    for (const x of rows) {
      const home = C.ha[x.i] === 1, pts = home ? [C.pa[x.i], C.pf[x.i]] : [C.pf[x.i], C.pa[x.i]];
      ledger.push({ date: H.intDate(C.d[x.i]), matchup: home ? `${NFL.nick(C.op[x.i])} at ${NFL.nick(C.tm[x.i])}` : `${NFL.nick(C.tm[x.i])} at ${NFL.nick(C.op[x.i])}`, trend_title: r.title, play: `${NFL.nick(x.team)} ${sgn(x.spread)}`, score: pts.join("-"), result: x.result, units: +x.units.toFixed(2) });
    }
    all.push({ id, title: r.title, found_date: r.found_date, found_on: r.found_on, since, hash: H.nflHash(r.q, from), flip: r.flip, retired: r.retired ? `Losing since found, ${H.recText(since)}` : null, rank: top.has(id) ? top.get(id) : 999, fits: (i, sl) => H.nflFits(C, i, r.q, sl) });
  }
  save("data/trends/nfl-registry.json", reg);
  all.sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title));
  return { all, ledger, driving: all.filter((t) => !t.retired && t.rank < 999) };
}
function nbaTrends(D) {
  const C = D.cols, lib = json("data/trends/nba-library.json");
  const wrap = (t) => {
    const flip = t.market === "ats" && t.pct < 50 && !t.retire_reason;
    const turn = (r) => (flip ? { w: r.l, l: r.w, p: r.p } : { w: r.w, l: r.l, p: r.p });
    return { id: t.id, title: flip ? "Teams facing " + t.title.charAt(0).toLowerCase() + t.title.slice(1) : t.title, market: t.market, found_date: t.found_date, found_on: turn(t.found_on), since: { ...turn(t.since_found), units: flip ? H.tally([...Array(t.since_found.l).fill({ result: "W", units: 100 / 110 }), ...Array(t.since_found.w).fill({ result: "L", units: -1 })]).units : t.since_found.units }, hash: "#" + new URLSearchParams({ m: t.market, ...t.f }), flip, retired: t.retire_reason ? plain(t.retire_reason) : null, fits: (i, sl) => NBA.matchesRow(H.rowAt(C, i, sl), 0, t.f) };
  };
  const all = [...lib.trends, ...lib.retired].map(wrap);
  return { all, ledger: [...(lib.forward_ledger || []), ...(lib.retired_ledger || [])], driving: all.filter((t) => !t.retired && t.market === "ats") };
}
const plain = (s) => s.replace(/Did not hold positive in both seasons \((\d)\/(\d) seasons up\)/, "Won in $1 of $2 seasons").replace(/([-+]?[\d.]+)u\b/g, "$1 units").replace("forward games", "games since found");

function buildDoc(sp) {
  const S = SPORT[sp], D = json(`data/trends/${sp}-games.json`), C = D.cols, idx = indexGames(C);
  if (!C.post) C.post = C.d.map((d) => (nbaPlayoff(d) ? 1 : 0));
  const T = sp === "nfl" ? nflTrends(D) : nbaTrends(D);
  const set = sp === "nfl" ? nflGames(C, idx) : nbaGames(C, idx);
  const prev = new Map(((json(`data/trends/${sp}-hub.json`, {}) || {}).games || []).map((g) => [g.gid, g]));
  const games = (set ? set.games : []).map((g) => {
    const old = prev.get(g.gid), started = g.final || (g.start && NOW >= Date.parse(g.start));
    if (old && started) return { ...old, final: g.final, hs: g.hs, as: g.as };   // a started game keeps the card it had
    const rows = idx.rows.get(g.gid) || [], trends = [];
    if (!g.playoff && g.line != null) for (const t of T.driving) for (const i of rows) {
      const isHome = C.ha[i] !== 0, sl = isHome ? g.line : g.line === 0 ? 0 : -g.line;
      if (!t.fits(i, sl)) continue;
      trends.push({ id: t.id, title: t.title, toHome: t.flip ? !isHome : isHome, found_on: t.found_on, since: t.since, hash: t.hash });
    }
    const home = S.nick(g.home), away = S.nick(g.away), before = +g.date.replace(/-/g, "");
    const row = (tm) => rows.find((i) => C.tm[i] === tm), season = rows.length ? C.s[rows[0]] : D.last_season;
    const rec = (tm, isHome) => ({ team: S.nick(tm), lines: H.teamLines(C, tm, season, before, row(tm) == null ? (isHome ? 1 : 0) : C.ha[row(tm)], g.line == null ? null : isHome ? g.line : -g.line) });
    return { ...g, trends, status: H.statusOf({ trends, line: g.line, leo: g.leo, home, away, playoff: g.playoff }), teams: [rec(g.away, false), rec(g.home, true)] };
  });
  const agree = H.updateAgree(kept(`data/trends/${sp}-agree.json`, { started: "2026-12-27", rule: "One unit at -110 on the side Leo and the trend both lean to, saved before the start. Test only, not an official record.", entries: [] }), games, idx.scores, NOW);
  save(`data/trends/${sp}-agree.json`, agree);
  const strip = ({ fits, rank, ...t }) => t;
  const ledger = T.ledger.sort((a, b) => b.date.localeCompare(a.date) || a.trend_title.localeCompare(b.trend_title))
    .map((r) => ({ date: r.date, matchup: r.matchup, trend: r.trend_title, side: r.play, score: r.score, result: r.result, units: r.units }));
  const doc = { sport: sp, updated_at: new Date(NOW).toISOString(), through: H.intDate(lastFinal(C)), games_in_data: idx.rows.size, eye: set && set.eye, title: set && set.title, games, trends: T.all.map(strip), ledger };
  save(`data/trends/${sp}-hub.json`, doc);
  return doc;
}

/* ---------- the page ---------- */
const TAG = { agree: "ok", none: "quiet", noline: "quiet" };
const rec = (r) => H.recText(r);
const pct = (r) => (r.w + r.l ? Math.round((100 * r.w) / (r.w + r.l)) + "%" : "");
const units = (u) => `${sgn(+(+u).toFixed(2))} units`;
const since = (s) => (s.w + s.l + s.p ? `${rec(s)}, ${units(s.units)}` : "no games graded yet");

function trendBlock(sp, list, S, g) {
  const t = list[0], n = list.length - 1, team = S.nick(t.toHome ? g.home : g.away);
  return `<div class="th-row"><p class="th-k">Trend leaning ${esc(team)}</p><b>${esc(t.title)}</b>
<span>Since found: ${since(t.since)}</span><span>When found: ${rec(t.found_on)} (${pct(t.found_on)})</span>${n ? `
<span>${n} more trend${n > 1 ? "s say" : " says"} the same thing. ${n > 1 ? "They are versions" : "It is a version"} of this one, so they count once.</span>` : ""}${t.hash ? `
<a href="${esc(t.hash)}" data-th-build>Open this trend in the builder &rarr;</a>` : ""}</div>`;
}
function card(sp, g) {
  const S = SPORT[sp], home = S.nick(g.home), away = S.nick(g.away), url = S.url(g.away, g.home);
  const both = [g.trends.filter((t) => t.toHome), g.trends.filter((t) => !t.toHome)].filter((l) => l.length);
  if (both.length === 2 && !g.trends[0].toHome) both.reverse();
  const when = g.final ? "Final" : g.start ? clock(g.start) : "Time to come";
  const score = g.final ? `<p class="th-score">${esc(away)} ${g.as}, ${esc(home)} ${g.hs}</p>` : "";
  return `<details class="th-card" data-key="${g.status.key}" data-gap="${g.status.gap == null ? "" : g.status.gap}" data-gid="${esc(g.gid)}"${g.final ? ' data-final="1"' : ""}${g.start && !g.final ? ` data-start="${g.start}"` : ""}>
<summary><span class="th-top"><b>${esc(away)} at ${esc(home)}</b><i>${when}</i></span>${score}
<span class="th-nums"><span>Line <b>${esc(H.lineText(g.line, home, away))}</b></span><span>Leo <b>${esc(H.leoText(g.leo, home, away))}</b></span></span>
<span class="th-tag ${TAG[g.status.key] || ""}">${esc(g.status.text)}</span></summary>
<div class="th-body">${g.status.gap != null ? `<div class="th-row"><p class="th-k">Leo against the line</p><b>${g.status.gap === 0 ? "Leo matches the line" : `Leo is ${g.status.gap % 1 ? g.status.gap.toFixed(1) : g.status.gap} point${g.status.gap === 1 ? "" : "s"} from the line, toward ${esc(g.leo + g.line > 0 ? home : away)}`}</b></div>` : ""}
${both.map((l) => trendBlock(sp, l, S, g)).join("\n")}
<div class="th-row"><p class="th-k">Against the spread. Background, not a trend</p>${g.teams.map((t) => `<span class="th-team"><b>${esc(t.team)}</b> ${t.lines.map((x) => `${x.rec} ${x.label}`).join(", ")}</span>`).join("")}</div>
${fs.existsSync(file(url.slice(1) + "index.html")) ? `<a class="th-link" href="${url}">Full matchup page &rarr;</a>` : ""}</div></details>`;
}
function gamesHtml(sp, doc) {
  const rank = (g) => (g.final ? 2 : g.start && NOW >= Date.parse(g.start) ? 1 : 0);   // still to play, started, finished
  const order = doc.games.slice().sort((a, b) => rank(a) - rank(b) || a.date.localeCompare(b.date) || String(a.start || "z").localeCompare(String(b.start || "z")) || a.gid.localeCompare(b.gid));
  let last = "";
  const draw = (list) => list.map((g) => {
    const h = ["", "Started", "Finished"][rank(g)] || day(g.date), head = sp === "nfl" || rank(g) ? (h !== last ? `<h3 class="th-day">${h}</h3>` : "") : "";
    last = h; return head + card(sp, g);
  }).join("\n");
  return { top: draw(order.slice(0, 4)), rest: draw(order.slice(4)), count: order.length };
}

const sec = (id, title, note, body, extra = "") => `
    <details class="th-sec" id="${id}"${extra}><summary><h2>${title}</h2><span>${note}</span></summary>
      <div class="th-in">
${body}
      </div>
    </details>`;
const trendItem = (t) => `<li><b>${t.hash ? `<a href="${esc(t.hash)}" data-th-build>${esc(t.title)}</a>` : esc(t.title)}</b><span>Since found: ${since(t.since)}</span><span>When found: ${rec(t.found_on)}${t.found_on.w + t.found_on.l ? ` (${pct(t.found_on)})` : ""}, ${day(t.found_date, { month: "short", day: "numeric" })}</span>${t.retired ? `<span>Why it retired: ${esc(t.retired)}</span>` : ""}</li>`;

function recordsHtml(doc) {
  const active = doc.trends.filter((t) => !t.retired), retired = doc.trends.filter((t) => t.retired);
  const head = active.slice(0, 5), tail = active.slice(5);
  return { note: `${active.length} active, ${retired.length} retired`, html: `<p class="tr-warn">A trend is picked because it looked good in the past. What counts is how it does after that day.</p>
<ul class="th-trends">${head.map(trendItem).join("")}</ul>${tail.length ? `
<details class="th-sub"><summary>Show ${tail.length} more active trends</summary><ul class="th-trends">${tail.map(trendItem).join("")}</ul></details>` : ""}
<details class="th-sub" id="retired"><summary>Retired trends (${retired.length})</summary>${retired.length ? `<ul class="th-trends">${retired.map(trendItem).join("")}</ul>` : '<p class="tr-warn">None yet. A trend retires when it is losing after 15 graded games.</p>'}</details>
<details class="th-sub" id="graded"><summary>Every graded game since found (${doc.ledger.length})</summary>
<div class="th-filters"><select id="th-f-trend" aria-label="Filter by trend"><option value="">All trends</option></select><select id="th-f-res" aria-label="Filter by result"><option value="">All results</option><option value="W">Won</option><option value="L">Lost</option><option value="P">Push</option></select><button type="button" id="th-csv">Download CSV</button></div>
<div class="tr-tablewrap"><table class="tr-log"><thead><tr><th>Date</th><th>Game</th><th>Trend</th><th>Side</th><th>Score</th><th>Result</th><th>Units</th></tr></thead><tbody id="th-ledger"><tr><td colspan="7">Loading</td></tr></tbody></table></div></details>` };
}
function agreeHtml() {
  const docs = { nfl: json("data/trends/nfl-agree.json", { entries: [] }), nba: json("data/trends/nba-agree.json", { entries: [] }) };
  const r = { nfl: H.agreeRecord((docs.nfl.entries = H.oneEach(docs.nfl.entries))), nba: H.agreeRecord((docs.nba.entries = H.oneEach(docs.nba.entries))) }, all = H.agreeRecord([...docs.nfl.entries, ...docs.nba.entries]);
  const cell = (n, x) => `<li><b>${n}</b><span>${x.graded ? `${rec(x)}, ${units(x.units)}` : "0-0"}</span></li>`;
  const rows = ["nfl", "nba"].flatMap((s) => docs[s].entries.map((e) => ({ ...e, s }))).sort((a, b) => b.start.localeCompare(a.start)).slice(0, 60);
  const word = { W: "Won", L: "Lost", P: "Push", V: "Void" };
  return { note: `${all.graded} of ${H.AGREE_TARGET} graded`, html: `<p class="tr-warn">When Leo is at least 1 point from the line and the trend leans the same way, that game goes in this test before it starts. One unit each at -110, counted from Dec 27, 2026. This is a test, not an official record.</p>
<ul class="th-recs">${cell("NFL", r.nfl)}${cell("NBA", r.nba)}${cell("Both", all)}</ul>
<p class="th-bar">${all.graded} of ${H.AGREE_TARGET} graded${all.graded < 50 ? ", too few games to mean anything yet" : ""}</p>${rows.length ? `
<div class="tr-tablewrap"><table class="tr-log"><thead><tr><th>Date</th><th>Game</th><th>Side</th><th>Leo</th><th>Result</th></tr></thead><tbody>${rows.map((e) => { const S = SPORT[e.s], h = S.nick(e.home), a = S.nick(e.away); return `<tr><td>${e.date}</td><td>${esc(a)} at ${esc(h)}</td><td>${esc(S.nick(e.team))} ${e.spread === 0 ? "even" : sgn(e.spread)}</td><td>${esc(H.leoText(e.leo_home_margin, h, a))}</td><td>${word[e.result] || (e.state === "open" ? "Not started" : "Waiting on the score")}</td></tr>`; }).join("")}</tbody></table></div>` : ""}` };
}

const FORM = `<form class="lydia-signup-form" data-list="free-preview" data-thanks="You are on the list.">
        <input type="email" name="email" required placeholder="you@email.com" aria-label="Email">
        <input type="hidden" name="bot-field">
        <button type="submit">Get the free card</button>
      </form>`;
const BUILDER = (S) => `<div class="tr-markets" id="tr-markets" role="group" aria-label="Market"></div>
      <div class="tr-filters" id="tr-filters"></div>
      <details class="tr-more"><summary>${S.more}</summary>
        <div class="tr-filters" id="tr-filters-more" style="margin-top:10px"></div>
      </details>
      <div class="tr-actions">
        <button type="button" class="secondary" id="tr-reset">Clear conditions</button>
        <button type="button" class="secondary" id="tr-copy">Copy link</button>
        <button type="button" id="tr-x">Share on X</button>
      </div>
      <section class="tr-results" id="tr-results" aria-live="polite">
        <div id="tr-card-host"></div>
        <div class="tc-bar">
          <button type="button" class="tc-png" id="tr-card-png">Download PNG Card</button>
          <button type="button" class="tc-x" id="tr-card-x">Post on X</button>
          <button type="button" class="secondary" id="tr-card-copy">Copy link</button>
        </div>
        <p class="tr-desc" id="tr-desc">Loading&hellip;</p>
        <div class="tr-kpis" id="tr-kpis"></div>
        <p class="tr-warn" id="tr-warn"></p>
      </section>
      <div class="tr-grid2">
        <div><h3 class="tr-h">Season by season</h3><div class="tr-seasons" id="tr-seasons"></div><p class="tr-warn" id="tr-seasons-note"></p></div>
        <div><h3 class="tr-h">Upcoming games that fit</h3><ul class="tr-up" id="tr-up"></ul></div>
      </div>
      <h3 class="tr-h" style="margin-top:16px">Every game</h3>
      <div class="tr-tablewrap"><table class="tr-log"><thead><tr><th>Date</th><th>Game</th><th>Score</th><th>Line</th><th>Result</th></tr></thead><tbody id="tr-log"></tbody></table></div>
      <p class="tr-warn" id="tr-log-note"></p>`;

function page(sp, doc) {
  const S = SPORT[sp], old = fs.readFileSync(file(`${sp}/trends/index.html`), "utf8"), N = S.name;
  const grab = (re) => (old.match(re) || [""])[0];
  const img = (old.match(/<meta property="og:image" content="([^"]+)"/) || [0, "https://ndhorizon.com/img/leo-card.png"])[1];
  const G = gamesHtml(sp, doc), R = recordsHtml(doc), A = agreeHtml(), on = G.count > 0;
  const calls = ((json("data/trends/calls/record.json", {}) || {}).record || {})[sp];
  const pages = sp === "nfl" ? grab(/<!--trend-pages-->[\s\S]*?<!--\/trend-pages-->/) || "<!--trend-pages--><!--/trend-pages-->" : "";
  const ld = { "@context": "https://schema.org", "@graph": [
    { "@type": "WebApplication", name: `Leo ${N} Trends Explorer`, url: `https://ndhorizon.com/${sp}/trends/`, applicationCategory: "SportsApplication", operatingSystem: "Any", isAccessibleForFree: true, offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, description: S.appDesc, publisher: { "@id": "https://ndhorizon.com/#organization" } },
    { "@type": "FAQPage", mainEntity: S.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }] };
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<script async src="https://www.googletagmanager.com/gtag/js?id=G-XVWTMDNBJK"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-XVWTMDNBJK');
</script>
<!-- Written by scripts/build-trends-hub.js. Edit there. -->
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(S.title)}</title>
<meta name="description" content="${esc(S.desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="New Dawn Horizon">
<meta property="og:title" content="${esc(S.ogTitle)}">
<meta property="og:description" content="${esc(S.ogDesc)}">
<meta property="og:url" content="https://ndhorizon.com/${sp}/trends/">
<meta property="og:image" content="${img}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(S.twTitle)}">
<meta name="twitter:description" content="${esc(S.twDesc)}">
<meta name="twitter:image" content="${img}">
<link rel="canonical" href="https://ndhorizon.com/${sp}/trends/">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/trends.css?v=${V}">
<link rel="stylesheet" href="/css/trends-hub.css?v=${V}">
<link rel="stylesheet" href="/css/props-hub-upgrade.css?v=20270101">
<link rel="stylesheet" href="/css/desk-remake.css?v=20270101">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>
</head>
<body data-trend-sport="${sp}">
${grab(/<nav id="nav">[\s\S]*?<\/nav>/)}
<main class="tr-wrap th dk-shell">
  <div class="ph-proof-bar" role="region" aria-label="Verified model record across NFL, NBA, and MLB">
    <div class="php-links">
      <a href="/nfl/results/"><b>NFL</b> 222-146-2 <span class="php-pill">+21.1u</span></a>
      <a href="/nba/results/"><b>NBA</b> 16 of 50 graded <span class="php-pill">Public log</span></a>
      <a href="/mlb/results/"><b>MLB</b> Returns Opening Day 2027</a>
    </div>
    <div class="php-ctas">
      <a class="php-link" href="#signup">Free card</a>
      <a class="php-btn" href="/membership/#join">Start 7-day free trial</a>
    </div>
  </div>
  <header class="tr-hero dk-masthead" id="top">
    <div>
      <p class="eyebrow">${N} &middot; Trends Desk</p>
      <h1>${on ? S.h1 : S.h1off}</h1>
      <p class="tr-updated" id="tr-updated">Data through ${day(doc.through, { month: "short", day: "numeric", year: "numeric" })}, ${S.span}</p>
    </div>
    <div class="tr-sport-tabs" role="navigation" aria-label="Trends by sport">
      <a href="/nfl/trends/"${sp === "nfl" ? ' class="on" aria-current="page"' : ""}>NFL Trends</a>
      <a href="/nba/trends/"${sp === "nba" ? ' class="on" aria-current="page"' : ""}>NBA Trends</a>
      <a href="/mlb/trends/">MLB Trends</a>
    </div>
  </header>

  <div class="dk-grid">
  <div class="dk-main">
  <section class="th-games" id="games" aria-label="${N} games">
    ${on ? `<div class="th-band"><small>${doc.eye}</small><h2>${doc.title}</h2></div>
    <div class="th-chips" role="group" aria-label="Show games"><button type="button" class="on" aria-pressed="true" data-f="all">All games</button><button type="button" aria-pressed="false" data-f="agree">Leo and trend agree</button><button type="button" aria-pressed="false" data-f="gap">Biggest gap</button></div>
    <p class="th-none" id="th-none" role="status" hidden>No game has Leo and the trend leaning the same way right now.</p>
    <div class="th-list dk-trends-grid" id="th-list">
${G.top}
    </div>` : `<div class="th-band"><small>${N}</small><h2>No games on the schedule right now</h2></div><p class="th-off">${S.off}</p>`}
    <p class="th-small">Trends describe the past. Leo does not use them in its calls.</p>
  </section>

  <section class="tr-signup" id="signup" data-leo-top-signup aria-label="Free Leo card by email">
      <p><strong>Trends tell you what happened.</strong> Leo&rsquo;s free card tells you what its model thinks happens next, before every game across NFL and NBA (MLB returns Opening Day 2027), graded in public.</p>
      ${FORM}
      <p class="th-trial">Members get every Leo call and the live Lab board: 7 days free, then $10/week or $50/month. <a href="/membership/#join">Start 7-day free trial &rarr;</a></p>
      <p style="margin:6px 0 0;font-size:.73rem;color:rgba(245,240,232,.86)">21+. Analysis only, not betting advice. If gambling stops being fun, call 1-800-MY-RESET (1-800-697-3738).</p>
  </section>
${G.rest ? `
  <details class="th-more" id="more-games"><summary>More games on tonight&rsquo;s slate (Show all ${G.count} games)</summary>
    <div class="th-list dk-trends-grid" id="th-rest">
${G.rest}
    </div>
  </details>` : ""}
${sec("build", "Build your own trend", "Stack conditions, see the record", "      " + BUILDER(S), on ? "" : " open")}
${sec("records", "Trend records since found", R.note, R.html)}
${sec("agree", "Leo and trend agree: the running test", A.note, A.html)}
${sec("daily", "Daily trend call and its record", calls && calls.bets ? `${calls.won}-${calls.lost}${calls.pushed ? "-" + calls.pushed : ""}, ${units(calls.units)}` : "0-0", `<div id="tr-trend-calls" aria-label="Official ${N} trend calls"></div>`)}
${sp === "nfl" ? sec("pages", "Trend pages", "One page for each of the strongest trends", pages) : ""}
${sec("questions", "How Leo Trends works", "Questions and answers", `<div class="tr-faq">${S.faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}<p style="margin-top:12px">${S.links}</p></div>`)}
  </div>
  <aside class="dk-rail" aria-label="Leo Membership and Quick Tools">
    <section class="dk-rail-card dk-rail-cta" aria-label="Leo Membership trial">
      <p class="dk-rail-eye">Leo Member Brief</p>
      <h2 class="dk-rail-title">Pair trends with Leo&rsquo;s pre-game edge</h2>
      <ul class="dk-rail-list">
        <li>Nightly NBA &amp; NFL matchup breakdowns</li>
        <li>Trap lines to skip before tipoff or kickoff</li>
        <li>Live 21-lane Lab board across NFL, NBA &amp; MLB</li>
      </ul>
      <a class="dk-cta-btn" href="/membership/#join">Start 7-day free trial &rarr;</a>
      <span class="dk-cta-sub">$0 for 7 days &middot; $10/wk or $50/mo &middot; <a href="/membership/#samples">Sample brief</a></span>
    </section>
    <section class="dk-rail-card">
      <p class="dk-rail-eye">Quick Desks</p>
      <h2 class="dk-rail-title">Explore Today&rsquo;s Boards</h2>
      <div class="dk-mini-row"><div class="dk-mini-who"><b><a href="/nba/previews/" style="color:inherit;text-decoration:none">NBA Picks Desk &rarr;</a></b><span>Leo spread vs. market line</span></div></div>
      <div class="dk-mini-row"><div class="dk-mini-who"><b><a href="/nba/tools/player-props/" style="color:inherit;text-decoration:none">NBA Player Props &rarr;</a></b><span>PTS, REB, AST &amp; PRA workbench</span></div></div>
      <div class="dk-mini-row"><div class="dk-mini-who"><b><a href="/nfl/anytime-touchdowns/" style="color:inherit;text-decoration:none">NFL Anytime TDs &rarr;</a></b><span>Red-zone probabilities &amp; calc</span></div></div>
      <div class="dk-mini-row"><div class="dk-mini-who"><b><a href="/nfl/receiving-yards/" style="color:inherit;text-decoration:none">NFL WR Receiving Yards &rarr;</a></b><span>WR1 &amp; WR2 projections</span></div></div>
    </section>
  </aside>
  </div>
</main>
${grab(/<footer id="footer">[\s\S]*?<\/footer>/)}
<script src="/js/app.js"></script>
<script>renderNav("/${sp}/trends/"); renderFooter();</script>
<script src="/js/trend-card.js?v=20261215h"></script>
<script src="/js/trends.js?v=${V}"></script>
<script src="/js/trends-hub.js?v=${V}"></script>
</body>
</html>
`;
  save(`${sp}/trends/index.html`, html);
}

if (require.main === module) {
  const want = process.argv.slice(2).filter((s) => SPORT[s]);
  const list = want.length ? want : ["nfl", "nba"];
  const docs = list.map((s) => [s, buildDoc(s)]);
  for (const [s, d] of docs) {
    page(s, d);
    const k = {}; d.games.forEach((g) => (k[g.status.key] = (k[g.status.key] || 0) + 1));
    console.log(`${s} trends page: ${d.games.length} games`, JSON.stringify(k), `${d.trends.length} trends, ${d.ledger.length} graded`);
  }
}
