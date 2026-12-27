"use strict";
/*
 * Rules behind /nfl/trends/ and /nba/trends/ (Lynold, 2026-12-27: one shared layout, games first, team records and Leo on
 * every game). Pure functions, no files read. Lines here are for display and grading only. Nothing here feeds a Leo call.
 */
const AGREE_FROM = 1;        // Leo has to be this many points from the line to lean either way
const AGREE_TARGET = 200;    // graded games before the agree test means anything (the Lab uses the same bar)
const SPOT_MIN = 5;          // games a team needs in tonight's spot before that record is shown
const RETIRE_AFTER = 15;     // graded games since found before a losing trend retires (same as NBA)
const VOID_AFTER_H = 72;
const WIN = 100 / 110;

const NFL_ROLE = {
  "favorites": { role: "fav" }, "underdogs": { role: "dog" },
  "small favorites (1 to 3)": { role: "fav", smin: "-3", smax: "-1" }, "big favorites (7 or more)": { role: "fav", smax: "-7" },
  "small underdogs (1 to 3)": { role: "dog", smin: "1", smax: "3" }, "big underdogs (7 or more)": { role: "dog", smin: "7" }
};
const NFL_SITU = {
  "": {}, "after a loss": { prev: "l" }, "after a win": { prev: "w" }, "after a loss by 14 or more": { prevmax: "-14" }, "after a win by 14 or more": { prevmin: "14" },
  "after failing to cover": { prevats: "n" }, "after covering": { prevats: "c" }, "off a bye": { rest: "bye" }, "on short rest": { rest: "short" },
  "in division games": { div: "y" }, "outside the division": { div: "n" }, "in prime time": { prime: "y" }, "on a 3 game losing streak or worse": { lstk: "3" },
  "with more rest than the opponent": { rest: "more" }
};

/** Does row i of nfl-games.json fit library trend q at this spread? Same rules as scripts/build-trends-nfl.js. */
function nflFits(C, i, q, sl) {
  if (C.post[i] || sl == null) return false;
  if (C.ha[i] !== (q.venue === "home" ? 1 : 0)) return false;
  const role = {
    "favorites": sl < 0, "underdogs": sl > 0, "small favorites (1 to 3)": sl <= -1 && sl >= -3, "big favorites (7 or more)": sl <= -7,
    "small underdogs (1 to 3)": sl >= 1 && sl <= 3, "big underdogs (7 or more)": sl >= 7
  }[q.role];
  if (!role) return false;
  const m = C.pM[i], r = C.rst[i], o = C.ors[i], md = C.d[i] % 10000;
  return !!{
    "": true, "after a loss": C.pW[i] === 0, "after a win": C.pW[i] === 1,
    "after a loss by 14 or more": m != null && m <= -14, "after a win by 14 or more": m != null && m >= 14,
    "after failing to cover": C.pA[i] === 0, "after covering": C.pA[i] === 1,
    "off a bye": r != null && r >= 13, "on short rest": r != null && r <= 5,
    "in division games": C.dv[i] === 1, "outside the division": C.dv[i] === 0, "in prime time": C.pt[i] === 1,
    "on a 3 game losing streak or worse": C.stk[i] <= -3,
    "with more rest than the opponent": r != null && o != null && r > o,
    "in December or January": md >= 1201 || md < 200
  }[q.situation];
}
/** Builder link for an NFL library trend, or null when the builder has no matching filter. */
function nflHash(q, from) {
  if (!NFL_ROLE[q.role] || !NFL_SITU[q.situation]) return null;
  return "#" + new URLSearchParams({ m: "ats", from: String(from), type: "reg", venue: q.venue, ...NFL_ROLE[q.role], ...NFL_SITU[q.situation] });
}
/** One row of a games file as its own set of columns, with this card's line in place of the stored one. */
function rowAt(C, i, sl) {
  const o = {};
  for (const k of Object.keys(C)) o[k] = [C[k][i]];
  o.sl = [sl];
  return o;
}

const fmt1 = (x) => String(Math.round(Math.abs(x) * 10) / 10);
const leoText = (m, home, away) => (m == null ? "Not in yet" : Math.round(m * 10) === 0 ? "Even" : `${m > 0 ? home : away} by ${fmt1(m)}`);
const lineText = (s, home, away) => (s == null ? "Not posted yet" : s === 0 ? "Even" : `${s < 0 ? home : away} -${Math.abs(s)}`);

/**
 * The card's status. trends: strongest first, each with toHome (the side it points to). line: home spread (negative means the
 * home team is favored). leo: Leo's home margin. home/away: nicknames.
 */
function statusOf({ trends, line, leo, home, away, playoff }) {
  const gap = line == null || leo == null ? null : Math.round((leo + line) * 100) / 100; // toward the home team when positive
  const out = (key, text, side) => ({ key, text, side: side || null, gap: gap == null ? null : Math.abs(gap) });
  if (playoff) return out("none", "Playoff game, no trend");
  if (line == null) return out("noline", "Line not posted yet");
  if (!trends.length) return out("none", "No trend fits this game");
  if (trends.some((t) => t.toHome) && trends.some((t) => !t.toHome)) return out("split", "Trends split");
  const toHome = trends[0].toHome, side = toHome ? "home" : "away", team = toHome ? home : away;
  if (gap == null) return out("noleo", `Trend leans ${team}, Leo's number is not in yet`, side);
  if (Math.abs(gap) < AGREE_FROM) return out("close", `Trend leans ${team}, Leo is close to the line`, side);
  if ((gap > 0) === toHome) return out("agree", `Leo and the trend both lean ${team}`, side);
  return out("apart", `Trend leans ${team}, Leo leans ${toHome ? away : home}`, side);
}

const recText = (r) => `${r.w}-${r.l}${r.p ? "-" + r.p : ""}`;
/** A team's finished regular season games against the spread this season, before beforeInt (YYYYMMDD). spot: {ha, role}. */
function teamRecord(C, team, season, beforeInt, spot) {
  const r = { w: 0, l: 0, p: 0 };
  for (let i = 0; i < C.s.length; i++) {
    if (C.tm[i] !== team || C.s[i] !== season || C.pf[i] == null || C.sl[i] == null || C.d[i] >= beforeInt || (C.post && C.post[i])) continue;
    if (spot && C.ha[i] !== spot.ha) continue;
    if (spot && spot.role && Math.sign(C.sl[i]) !== spot.role) continue;
    const m = C.pf[i] - C.pa[i] + C.sl[i];
    if (m > 0) r.w++; else if (m < 0) r.l++; else r.p++;
  }
  return r;
}
/** Season record plus tonight's spot. sl: this team's spread, or null before a line is posted. */
function teamLines(C, team, season, beforeInt, ha, sl) {
  const out = [{ rec: recText(teamRecord(C, team, season, beforeInt)), label: "this season" }];
  if (ha === 2) return out;
  const role = sl ? Math.sign(sl) : 0;
  const spot = teamRecord(C, team, season, beforeInt, { ha, role });
  if (spot.w + spot.l + spot.p >= SPOT_MIN) {
    const where = ha === 1 ? "home" : "road";
    out.push({ rec: recText(spot), label: role ? `as a ${where} ${role < 0 ? "favorite" : "underdog"}` : ha === 1 ? "at home" : "on the road" });
  }
  return out;
}

/** "2026-12-27" and "13:00" in New York as an ISO time. */
function etIso(date, time) {
  if (!/^\d{1,2}:\d{2}$/.test(String(time || ""))) return null;
  for (const off of ["-05:00", "-04:00"]) {
    const d = new Date(`${date}T${String(time).padStart(5, "0")}:00${off}`);
    const hm = d.toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" });
    if (hm === String(time).padStart(5, "0")) return d.toISOString();
  }
  return null;
}
const etDate = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const dayAdd = (ymd, n) => new Date(Date.parse(ymd + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const intDate = (d) => { const s = String(d); return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`; };

/** Games of the week to show. Moves on at 6am ET on the Tuesday after a week's last game; null when nothing is near. */
function nflWeek(rows, now) {
  const by = new Map();
  for (const r of rows) { const k = r.s * 100 + r.w; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  for (const k of [...by.keys()].sort((a, b) => a - b)) {
    const list = by.get(k), days = list.map((r) => intDate(r.d)).sort();
    let t = dayAdd(days[days.length - 1], 1);
    while (new Date(t + "T12:00:00Z").getUTCDay() !== 2) t = dayAdd(t, 1);
    if (now >= Date.parse(etIso(t, "06:00"))) continue;
    return Date.parse(days[0]) - now > 14 * 864e5 ? null : { week: k % 100, games: list };
  }
  return null;
}

/** One unit at -110 on the side, from the score and that side's spread. */
function gradeSide(forPts, against, spread) {
  const m = forPts - against + spread;
  return m > 0 ? { result: "W", units: WIN } : m < 0 ? { result: "L", units: -1 } : { result: "P", units: 0 };
}

/** One entry per game. Two jobs pushing together can leave a game twice; keep the graded one, then the saved one, then the newest. */
function oneEach(entries) {
  const rank = { graded: 3, void: 2, saved: 1, open: 0 }, by = new Map();
  for (const e of entries || []) {
    const o = by.get(e.gid);
    if (!o || rank[e.state] > rank[o.state] || (e.state === o.state && String(e.saved_at) > String(o.saved_at))) by.set(e.gid, e);
  }
  return [...by.values()];
}
/**
 * Bring the agree test up to date. games: cards on the page. scores: gid to {hs, as, date} for finished games.
 * An entry follows its card until the start, then never changes. Nothing is added after the start.
 */
function updateAgree(doc, games, scores, now) {
  const entries = oneEach(doc.entries).map((e) => ({ ...e }));
  const byGid = new Map(entries.map((e) => [e.gid, e]));
  const drop = new Set();
  for (const e of entries) if (e.state === "open" && now >= Date.parse(e.start)) e.state = "saved";
  for (const g of games) {
    if (!g.start) continue;
    const e = byGid.get(g.gid), started = now >= Date.parse(g.start) || g.final;
    if (e && e.state === "saved" && !started && Date.parse(g.start) - Date.parse(e.start) > 12 * 36e5) { e.state = "void"; e.result = "V"; e.units = 0; continue; }
    if (started || (e && e.state !== "open")) continue;
    if (g.status.key !== "agree") { if (e) drop.add(e.gid); continue; }
    const home = g.status.side === "home";
    const next = {
      gid: g.gid, date: g.date, start: g.start, away: g.away, home: g.home, side: g.status.side, team: home ? g.home : g.away,
      spread: home ? g.line : -g.line, leo_home_margin: g.leo, trend_id: g.trends[0].id, trend_title: g.trends[0].title, state: "open"
    };
    if (next.spread === 0) next.spread = 0; // no negative zero in the file
    if (e) {
      if (Object.keys(next).some((k) => next[k] !== e[k])) Object.assign(e, next, { saved_at: new Date(now).toISOString() });
    } else entries.push({ ...next, saved_at: new Date(now).toISOString() });
  }
  for (const e of entries) {
    const s = scores.get(e.gid), sameDay = s && s.date === e.date;
    if (e.state !== "saved" && !(e.state === "void" && sameDay)) continue;   // a score that came in late still counts
    if (s && !sameDay) Object.assign(e, { state: "void", result: "V", units: 0 });   // played on another day
    else if (s) {
      const home = e.side === "home", g = gradeSide(home ? s.hs : s.as, home ? s.as : s.hs, e.spread);
      Object.assign(e, { state: "graded", result: g.result, units: Math.round(g.units * 100) / 100, score: `${s.as}-${s.hs}` });
    } else if (now - Date.parse(e.start) > VOID_AFTER_H * 36e5) Object.assign(e, { state: "void", result: "V", units: 0 });
  }
  return { ...doc, entries: entries.filter((e) => !drop.has(e.gid)).sort((a, b) => a.start.localeCompare(b.start) || a.gid.localeCompare(b.gid)) };
}
function agreeRecord(entries) {
  const r = { w: 0, l: 0, p: 0, graded: 0, units: 0 };
  let u = 0;
  for (const e of entries) {
    if (e.state !== "graded") continue;
    r.graded++; if (e.result === "W") { r.w++; u += WIN; } else if (e.result === "L") { r.l++; u -= 1; } else r.p++;
  }
  r.units = Math.round(u * 100) / 100;
  return r;
}

/** Add newly found NFL trends to the registry. A trend under 50% is kept as a trend for the other side. */
function updateNflRegistry(reg, lib, today, lastFinal) {
  const out = { ...reg };
  for (const t of lib.trends) {
    if (out[t.id]) continue;
    const flip = t.pct < 50;
    out[t.id] = {
      found_date: today, after: lastFinal, flip,   // after: last finished game day when found, so no game counts both before and since
      q: t.q,
      title: flip ? "Teams facing " + t.title.charAt(0).toLowerCase() + t.title.slice(1) : t.title,
      found_on: flip ? { w: t.l, l: t.w, p: t.p } : { w: t.w, l: t.l, p: t.p }
    };
  }
  return out;
}
/** Every finished regular season game that fit this registry trend, played after the games that got it found. */
function nflSince(C, r, meta) {
  const rows = [];
  for (let i = 0; i < C.s.length; i++) {
    if (C.d[i] <= r.after || C.pf[i] == null || !nflFits(C, i, r.q, C.sl[i])) continue;
    const us = r.flip ? -1 : 1, g = gradeSide(us * C.pf[i], us * C.pa[i], us * C.sl[i]);
    rows.push({ i, ...g, team: r.flip ? C.op[i] : C.tm[i], spread: us * C.sl[i], ...meta });
  }
  return rows;
}
function tally(rows) {
  const r = { w: 0, l: 0, p: 0, units: 0 };
  let u = 0;
  for (const x of rows) { if (x.result === "W") r.w++; else if (x.result === "L") r.l++; else r.p++; u += x.units; }
  r.units = Math.round(u * 100) / 100;
  return r;
}

module.exports = {
  AGREE_FROM, AGREE_TARGET, SPOT_MIN, RETIRE_AFTER, nflFits, nflHash, rowAt, leoText, lineText, statusOf, recText, teamRecord, teamLines,
  etIso, etDate, dayAdd, intDate, nflWeek, gradeSide, oneEach, updateAgree, agreeRecord, updateNflRegistry, nflSince, tally
};
