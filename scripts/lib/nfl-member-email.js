/**
 * Leo NFL member emails (HO-0060, launch plan day 5, DEC-20261113-50).
 *
 *   brief(games, opts)   the member brief before a slate: Leo's three calls
 *                        for every game, the reasoning in plain words, and
 *                        the inputs Leo read (quarterbacks, who is out, the
 *                        ratings, Leo's number beside the line and the gap).
 *                        No prop reads and no touchdown chances (Lynold,
 *                        2026-11-13: "Drop them"); those stay on the free site.
 *   review(rv, date)     the morning after review of one graded game day:
 *                        the calls with units, every miss with its reason and
 *                        one sentence of evidence, the upsets, what Leo got
 *                        right. From data/nfl/results-review.json, so the
 *                        labels match /nfl/results/.
 *   upsell()             the one line the free card carries about members.
 *
 * Numbers come only from the files: data/nfl/matchups/<date>.json (the same
 * read the card and the game pages show), data/nfl/picks-<date>.json (the
 * quarterback source), data/nfl/ml-inputs-history.csv through
 * nfl-page-copy.js drivers(), and data/nfl/results-review.json.
 * Copy rules: no dashes, no exclamation marks, never a promise of a winning
 * record, never a wager. The footer (email-theme.js) carries 21+ and the
 * problem gambling line.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const E = require("./email-cards");
const TEAMS = require("./nfl-teams");
const CALLS = require("./nfl-calls");
const COPY = require("./nfl-page-copy");
const VIEW = require("./nfl-results-view");

const ROOT = path.join(__dirname, "..", "..");
const { T, SANS, esc } = E;
const F = `font-family:${SANS}`;
const MEMBERSHIP = `${E.SITE}/membership/`;
const r1 = x => Math.round(x * 10) / 10;
const pct = p => `${Math.round(p * 100)}%`;
const nick = a => TEAMS.nick(a);
const am = v => v == null || v === "" ? "" : (+v > 0 ? "+" : "") + v;
const u = v => (v > 0 ? "+" : v < 0 ? "-" : "") + Math.abs(v).toFixed(2) + "u";
const rec = (w, l, p) => `${w}-${l}${p ? `-${p}` : ""}`;
const longDate = d => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const shortDate = d => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
function clock(hhmm) {
  const [h, m] = String(hhmm || "").split(":").map(Number);
  return Number.isFinite(h) ? `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, "0")}${h < 12 ? "am" : "pm"} ET` : "";
}
const strip = s => String(s).replace(/<[^>]+>/g, "").replace(/&rsquo;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&middot;/g, "·").replace(/&rarr;/g, "->").replace(/&nbsp;/g, " ");
const by = (m, x) => x == null ? "n/a" : x === 0 ? "an even game" : `${nick(x > 0 ? m.home : m.away)} by ${r1(Math.abs(x))}`;
// Team codes in the call labels and pass reasons ("NYG -1.5", "NYG 51%")
// read as nicknames in sentences.
const nickify = (m, t) => String(t == null ? "" : t).replace(new RegExp(`\\b(${m.away}|${m.home})\\b`, "g"), a => nick(a));
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
const lineTxt = (m, l) => l == null ? "n/a" : +l === 0 ? "even" : `${nick(+l > 0 ? m.home : m.away)} -${Math.abs(+l)}`;

// Small building blocks in the email look.
const h4 = t => `<div style="${F};font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:${T.text};margin:0 0 6px">${t}</div>`;
function grid(rows, head) {
  const cell = (c, i, hd) => `<td${i ? ' align="right"' : ""} style="${F};font-size:${hd ? 10 : 13}px;${hd ? `font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:${T.dim};padding:0 4px 5px` : `color:${T.text};padding:6px 4px;border-top:1px solid ${E.X.line}`};vertical-align:top">${c}</td>`;
  return E.tbl((head ? `<tr>${head.map((c, i) => cell(c, i, true)).join("")}</tr>` : "") + rows.map(r => `<tr>${r.map((c, i) => cell(c, i, false)).join("")}</tr>`).join(""));
}
const result = r => r === "W" ? E.pill("Won", "good") : r === "L" ? E.pill("Lost", "live") : E.pill("Push", "muted");

/* ------------------------------------------------------------ record */

function readJsonSafe(rel) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8")); } catch (e) { return null; }
}

function recordTiles(rv) {
  const T3 = rv && rv.three;
  if (!T3) return { html: "", text: "" };
  const one = (label, t) => {
    const n = t.w + t.l + (t.p || 0);
    return { label, value: rec(t.w, t.l, t.p), sub: `${u(t.units)} &middot; ${n < 50 ? `${n} of 50 graded` : `${n} graded`}` };
  };
  const NAME = { ml: "Moneyline", spread: "Spread", total: "Total" };
  const items = CALLS.MARKETS.filter(k => T3[k]).map(k => one(NAME[k], T3[k]));   // totals are information only (DEC-20261119-01)
  const recRec = null; // receiving calls left the public record on 2026-12-26
  if (recRec && recRec.graded > 0) {
    items.push({ label: "WR Rec Yards", value: rec(recRec.won, recRec.lost, recRec.push), sub: `${u(recRec.units)} &middot; ${recRec.graded < 50 ? `${recRec.graded} of 50 graded` : `${recRec.graded} graded`}` });
  }
  const all = CALLS.MARKETS.filter(k => T3[k]).reduce((a, k) => a + T3[k].units, 0);
  return {
    html: E.panel(`Leo&rsquo;s official records through ${esc(shortDate(rv.through))}`, E.tiles(items) +
      `<div style="${F};font-size:12px;color:${T.dim};margin-top:2px">Game calls together since ${esc(shortDate(T3.from))}: <b style="color:${T.text}">${u(all)}</b>. Under 50 graded calls a record says little either way.</div>`),
    text: `Leo's official records through ${shortDate(rv.through)}: ` + items.map(i => `${i.label} ${i.value}, ${strip(i.sub)}`).join("; ") + "."
  };
}

/* ------------------------------------------------------------ brief */

function callsOf(m) {
  const g = m.leo && m.leo.game;
  if (!g) return null;
  return CALLS.current(g.calls || CALLS.calls({ ...g, away: m.away, home: m.home, model_prob: g.prob }), g);
}

function propsForDate(date) {
  const tdDoc = date < "2026-12-20" ? readJsonSafe(`data/nfl/td-picks/${date}.json`) : null;
  const recDoc = readJsonSafe(`data/nfl/rec-picks/${date}.json`);
  return {
    tdOfficial: date < "2026-12-20" ? ((tdDoc && tdDoc.picks && tdDoc.picks.official) || []) : [],
    tdTop3: (tdDoc && tdDoc.picks && tdDoc.picks.top3_day) || [],
    recCalls: (recDoc && recDoc.calls) || [],
    fadeCalls: []
  };
}

function refOneLine(m) {
  const ref = m.referee;
  if (!ref || !ref.name) return null;
  const r4 = ref.rolling_4y || ref.since_2023 || {};
  const lean = ref.lean || r4.lean || "neutral";
  const leanText = lean === "home"
    ? `Ref favors Home team (${nick(m.home)})`
    : lean === "away"
      ? `Ref favors Away team (${nick(m.away)})`
      : "Neutral crew";
  const ats = r4.home_ats ? `${pct(r4.home_ats_pct || 0)} Home ATS (${r4.home_ats}, ${r4.n || 0}g)` : "";
  const ou = r4.over_under ? `${pct(r4.over_pct || 0)} Over` : "";
  const stats = [ats, ou].filter(Boolean).join(", ");
  return {
    name: ref.name,
    lean,
    leanText,
    short: `${ref.name} · ${leanText}${stats ? ` (${stats})` : ""}`
  };
}

function topDriversLine(m, P) {
  const D = COPY.drivers(m) || (P && P.ml_inputs ? COPY.drivers(m, { ...P.ml_inputs, home_qb_name: P.home_qb, away_qb_name: P.away_qb }) : null);
  if (!D || !D.pts) return "";
  const hq = D.row.home_qb_name || m.home_qb_name, aq = D.row.away_qb_name || m.away_qb_name;
  const labels = {
    qb_diff: p => `${p > 0 ? (hq || nick(m.home) + " QB") : (aq || nick(m.away) + " QB")} (+${Math.round(Math.abs(p))}%)`,
    off_diff: p => `${nick(p > 0 ? m.home : m.away)} Off (+${Math.round(Math.abs(p))}%)`,
    def_diff: p => `${nick(p > 0 ? m.home : m.away)} Def (+${Math.round(Math.abs(p))}%)`,
    home: p => `${nick(m.home)} home (+${Math.round(Math.abs(p))}%)`
  };
  const top = Object.entries(D.pts)
    .filter(([k, v]) => labels[k] && Math.abs(v) >= 2)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 3)
    .map(([k, v]) => labels[k](v));
  return top.join(", ");
}

function keyOutsLine(m) {
  const SKILL = /^(QB|RB|WR|TE)$/;
  const outs = side => ((m.injuries && m.injuries[side] && m.injuries[side].listed) || [])
    .filter(p => SKILL.test(p.pos) && /^(Out|Doubtful)$/i.test(p.status))
    .slice(0, 3)
    .map(p => `${p.pos} ${p.player}${/doubtful/i.test(p.status) ? " (D)" : ""}`);
  const parts = ["away", "home"].map(s => { const o = outs(s); return o.length ? `${nick(m[s])}: ${o.join(", ")}` : ""; }).filter(Boolean);
  return parts.join("; ");
}

function fmtRecCall(c) {
  const side = String(c.side || "").toLowerCase() === "under" ? "Under" : "Over";
  const gapStr = c.gap != null ? `${c.gap > 0 ? "+" : ""}${r1(c.gap)} yd gap` : "";
  return `${c.player} (${nick(c.team)}, ${c.depth || "WR"}): ${side} ${c.line} Rec Yds (${am(c.price)}), Leo ${r1(c.projection)} yds${gapStr ? ` (${gapStr})` : ""}`;
}

function fmtTdCall(c) {
  const edgePts = c.edge != null ? `, +${Math.round(c.edge * 100)} pts vs market` : "";
  return `${c.player} (${nick(c.team)}, ${c.position || "SKILL"}): Anytime TD (${am(c.price)}), Leo ${pct(c.chance || c.prob || 0)}${edgePts}`;
}

function fmtFadeCall(c) {
  const side = String(c.side || "").toLowerCase() === "under" ? "Under" : "Over";
  const mkt = String(c.market || "").replace(/_/g, " ").toLowerCase();
  return `${c.player} (${nick(c.team)}): ${side} ${c.line} ${mkt} (${am(c.price)}), Leo ${r1(c.projection)}`;
}

function nflCallRowHtml({ badge, badgeTone = "good", title, sub, rightTop, rightSub }) {
  const styles = {
    navy: { bg: "#1A2535", col: "#E4C878" },
    good: { bg: "#E3F2E8", col: "#1E5634" },
    gold: { bg: "#FBF2D6", col: "#7A5D14" }
  };
  const st = styles[badgeTone] || styles.good;
  return `<tr>
    <td style="padding:9px 0;border-top:1px solid ${E.X.line};vertical-align:middle">
      <span style="display:inline-block;${F};font-size:10px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;padding:2px 6px;border-radius:4px;background:${st.bg};color:${st.col};vertical-align:middle;margin-right:6px">${esc(badge)}</span>
      <span style="${F};font-size:14px;font-weight:800;color:${T.navy}">${esc(title)}</span>
      ${sub ? `<div style="${F};font-size:12px;color:${T.text};margin-top:2px">${sub}</div>` : ""}
    </td>
    <td align="right" style="padding:9px 0 9px 10px;border-top:1px solid ${E.X.line};vertical-align:middle;white-space:nowrap">
      ${rightTop ? `<div style="${F};font-size:13px;font-weight:800;color:${T.navy}">${esc(rightTop)}</div>` : ""}
      ${rightSub ? `<div style="${F};font-size:11px;font-weight:700;color:${T.good}">${esc(rightSub)}</div>` : ""}
    </td>
  </tr>`;
}

function compactGame(m, P, slateProps) {
  const g = m.leo && m.leo.game;
  const C = callsOf(m);
  const matchGame = x => (m.game_id && x.game_id === m.game_id) || x.matchup === m.matchup;
  const gTd = (slateProps.tdOfficial || []).filter(matchGame);
  const gRec = (slateProps.recCalls || []).filter(matchGame);
  const gFade = (slateProps.fadeCalls || []).filter(matchGame);
  const totalCalls = (C ? C.count : 0) + gTd.length + gRec.length;
  const RF = refOneLine(m);
  const drivers = g ? topDriversLine(m, P) : "";
  const outs = keyOutsLine(m);
  const callBits = [];
  const callRows = [];
  if (C && C.ml.call) {
    callBits.push(`ML ${nickify(m, C.ml.label)}`);
    callRows.push(nflCallRowHtml({ badge: "ML PICK", badgeTone: "navy", title: nickify(m, C.ml.label), rightTop: `Leo ${pct(g.prob)}`, rightSub: "win chance" }));
  }
  if (C && C.spread.call) {
    callBits.push(`Spread ${nickify(m, C.spread.label)}`);
    callRows.push(nflCallRowHtml({ badge: "SPREAD", badgeTone: "navy", title: nickify(m, C.spread.label), rightTop: by(m, g.proj_spread), rightSub: "Leo margin" }));
  }
  for (const c of gRec) {
    callBits.push(fmtRecCall(c));
    const side = String(c.side || "").toLowerCase() === "under" ? "Under" : "Over";
    const gapStr = c.gap != null ? `${c.gap > 0 ? "+" : ""}${r1(c.gap)} yd gap` : "";
    callRows.push(nflCallRowHtml({ badge: c.depth || "WR", badgeTone: "good", title: c.player, sub: `<b>${side} ${esc(c.line)} Rec Yds</b> <span style="color:${T.dim}">(${esc(am(c.price))})</span>`, rightTop: `Leo ${r1(c.projection)} yds`, rightSub: gapStr }));
  }
  for (const c of gTd) {
    callBits.push(fmtTdCall(c));
    const edgeStr = c.edge != null ? `+${Math.round(c.edge * 100)} pts edge` : "";
    callRows.push(nflCallRowHtml({ badge: "TD", badgeTone: "good", title: c.player, sub: `<b>Anytime TD</b> <span style="color:${T.dim}">(${esc(am(c.price))})</span>`, rightTop: `Leo ${pct(c.chance || c.prob || 0)}`, rightSub: edgeStr }));
  }
  for (const c of gFade) {
    callBits.push(`Fade: ${fmtFadeCall(c)}`);
    const side = String(c.side || "").toLowerCase() === "under" ? "Under" : "Over";
    const mkt = String(c.market || "").replace(/_/g, " ").toLowerCase();
    callRows.push(nflCallRowHtml({ badge: "FADE", badgeTone: "gold", title: c.player, sub: `<b>${side} ${esc(c.line)} ${esc(mkt)}</b> <span style="color:${T.dim}">(${esc(am(c.price))})</span>`, rightTop: `Leo ${r1(c.projection)}`, rightSub: "separate" }));
  }

  const leoLine = g
    ? `Leo: ${nick(g.pick)} ${pct(g.prob)} (${by(m, g.proj_spread)}), Line: ${lineTxt(m, g.spread_line)}, O/U ${g.total_line ?? "n/a"} (Leo ${g.proj_total ?? "n/a"})`
    : "Read pending.";
  const href = `${E.SITE}${m.url}`;
  const metaRow = (k, v) => v ? `<tr><td style="${F};font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:${T.dim};padding:4px 8px 4px 0;vertical-align:top;white-space:nowrap;width:64px">${k}</td><td style="${F};font-size:12px;line-height:1.45;color:${T.text};padding:4px 0;vertical-align:top">${esc(v)}</td></tr>` : "";
  const html = `<div style="border:1px solid ${E.X.line};border-radius:16px;overflow:hidden;margin:0 0 14px;background:${T.card}">
    <div style="background:#1A2535;border-top:3px solid #C9A84C;padding:10px 16px">
      ${E.tbl(`<tr>
        <td style="${F};font-size:15px;font-weight:800;color:#FFFFFF"><a href="${href}" style="color:#FFFFFF;text-decoration:none">${esc(nick(m.away))} at ${esc(nick(m.home))}</a></td>
        <td align="right" style="${F};font-size:11px;font-weight:700;color:#E4C878;white-space:nowrap">${esc(clock(m.kickoff))}</td>
      </tr>`)}
    </div>
    <div style="padding:12px 16px 14px">
      ${g ? `<div style="padding:0 0 10px;border-bottom:1px solid #EAE2D3">
        ${E.tbl(`<tr>
          <td width="50%" align="center" style="padding:0 6px;border-right:1px solid #EAE2D3">
            <div style="${F};font-size:10px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:${T.dim}">Leo Read</div>
            <div style="${F};font-size:14px;font-weight:800;color:${T.navy};margin-top:2px">${esc(nick(g.pick))} ${pct(g.prob)}</div>
            <div style="${F};font-size:11px;color:${T.dim}">${esc(by(m, g.proj_spread))} &middot; Tot ${g.proj_total ?? "n/a"}</div>
          </td>
          <td width="50%" align="center" style="padding:0 6px">
            <div style="${F};font-size:10px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:${T.dim}">Market Line</div>
            <div style="${F};font-size:14px;font-weight:800;color:${T.text};margin-top:2px">${esc(lineTxt(m, g.spread_line))}</div>
            <div style="${F};font-size:11px;color:${T.dim}">O/U ${g.total_line ?? "n/a"}</div>
          </td>
        </tr>`)}
      </div>` : ""}
      ${callRows.length ? E.tbl(callRows.map((row, idx) => idx === 0 ? row.replace(/border-top:1px solid [^;]+;/g, "border-top:0;") : row).join("")) : ""}
      ${(drivers || outs || RF) ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid #EAE2D3">${E.tbl(metaRow("Why", drivers) + metaRow("Key out", outs) + metaRow("Head ref", RF ? RF.short : ""))}</div>` : ""}
      <div style="margin-top:10px;text-align:right"><a href="${href}" style="display:inline-block;${F};font-size:12px;font-weight:800;color:#1A2535;background:#F3EBDD;border:1px solid #DFD3BC;padding:6px 12px;border-radius:8px;text-decoration:none">Full matchup breakdown &rarr;</a></div>
    </div>
  </div>`;
  const text = [
    `${nick(m.away)} at ${nick(m.home)} (${clock(m.kickoff)}) [${totalCalls ? `${totalCalls} call${totalCalls === 1 ? "" : "s"}` : "Pass"}]`,
    ...(callBits.length ? callBits.map(b => `  CALL: ${b}`) : []),
    `  ${leoLine}`,
    ...(drivers || outs ? [`  ${drivers ? `Why: ${drivers}.` : ""}${outs ? ` Out: ${outs}.` : ""}`.trim()] : []),
    ...(RF ? [`  Ref: ${RF.short}`] : []),
    `  ${href}`
  ].join("\n");
  return { html, text, totalCalls, m, g, C, RF };
}

function restTable(items) {
  if (!items.length) return { html: "", text: [] };
  const th = t => `<td style="${F};font-size:10px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:${T.dim};padding:4px 4px 6px">${t}</td>`;
  const rows = items.map(({ m, g, RF }) => {
    const href = `${E.SITE}${m.url}`;
    const leo = g ? `${nick(g.pick)} ${pct(g.prob)}` : "pending";
    const ln = g ? lineTxt(m, g.spread_line) : "n/a";
    const rf = RF ? (RF.lean === "neutral" ? `${RF.name} (Neutral)` : `${RF.name} (${RF.lean === "home" ? `Favors ${nick(m.home)}` : `Favors ${nick(m.away)}`})`) : "n/a";
    return `<tr><td style="${F};font-size:12px;padding:6px 4px;border-top:1px solid ${E.X.line}"><a href="${href}" style="color:${T.navy};font-weight:700;text-decoration:none">${esc(m.away)} @ ${esc(m.home)}</a><br><span style="color:${T.dim};font-size:11px">${esc(clock(m.kickoff))}</span></td>` +
      `<td style="${F};font-size:12px;padding:6px 4px;border-top:1px solid ${E.X.line};color:${T.text}">${esc(leo)}</td>` +
      `<td style="${F};font-size:12px;padding:6px 4px;border-top:1px solid ${E.X.line};color:${T.dim}">${esc(ln)}</td>` +
      `<td style="${F};font-size:11px;padding:6px 4px;border-top:1px solid ${E.X.line};color:${T.dim}">${esc(rf)}</td></tr>`;
  }).join("");
  return {
    html: E.panel("Other games on the slate (no official calls)", E.tbl(`<tr>${th("Game")}${th("Leo")}${th("Line")}${th("Head Ref")}</tr>${rows}`)),
    text: ["OTHER GAMES (NO OFFICIAL CALLS)", ...items.map(({ m, g, RF }) =>
      `- ${m.away} @ ${m.home} (${clock(m.kickoff)}): Leo ${g ? `${nick(g.pick)} ${pct(g.prob)}` : "pending"}, line ${g ? lineTxt(m, g.spread_line) : "n/a"}${RF ? `, Ref ${RF.name} (${RF.leanText})` : ""}`
    )]
  };
}

function picksFor(date) {
  try { return Object.fromEntries(JSON.parse(fs.readFileSync(path.join(ROOT, "data/nfl", `picks-${date}.json`), "utf8")).map(p => [p.matchup, p])); }
  catch (e) { return {}; }
}
function readReview() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, "data/nfl/results-review.json"), "utf8")); } catch (e) { return null; }
}

/**
 * The member brief for one slate: crisp, 30-second executive brief.
 * Official calls at the top, tight First Light cards for active games,
 * 1-line table for remaining no-call games, deep dives linked to the site.
 */
function brief(games, opts = {}) {
  const date = games[0].date, week = games[0].week, nice = longDate(date);
  const P = picksFor(date), rv = readReview(), R = recordTiles(rv);
  const slateProps = propsForDate(date);
  const allItems = games.map(m => compactGame(m, P[m.matchup] || {}, slateProps));
  const nGameCalls = allItems.reduce((a, x) => a + (x.C ? x.C.count : 0), 0);
  const nRec = slateProps.recCalls.length;
  const totalCalls = nGameCalls + nRec;
  const callBreakdown = nRec ? `${nGameCalls} game, ${nRec} WR calls` : `${nGameCalls} game ${nGameCalls === 1 ? "call" : "calls"}`;

  const execNflRow = ({ tag, title, sub, pill, isFade = false }) => `<tr><td style="padding:11px 16px;border-top:1px solid rgba(255,255,255,.12)">${E.tbl(`<tr>
    <td style="vertical-align:top;padding-right:8px;${F}">
      <div style="font-size:14px;font-weight:700;color:#FFFFFF">${esc(title)} <span style="font-size:12px;font-weight:500;color:#9EAAB8">${esc(tag)}</span></div>
      <div style="font-size:12px;color:#C8D1DC;margin-top:2px">${sub}</div>
    </td>
    <td align="right" valign="top" style="white-space:nowrap">
      <span style="display:inline-block;padding:4px 9px;border-radius:999px;background:${isFade ? "rgba(255,255,255,.10)" : "rgba(201,168,76,.18)"};border:1px solid ${isFade ? "rgba(255,255,255,.22)" : "rgba(201,168,76,.45)"};${F};font-size:11px;font-weight:700;color:${isFade ? "#E8EEF4" : T.gold};white-space:nowrap">${esc(pill)}</span>
    </td>
  </tr>`)}</td></tr>`;

  const topCallRows = [];
  const topCallText = [];
  const notes = [];
  for (const x of allItems) {
    if (x.C && x.C.ml.call) {
      const s = `ML: ${nickify(x.m, x.C.ml.label)} (${nick(x.m.away)} at ${nick(x.m.home)}, Leo ${pct(x.g.prob)})`;
      topCallRows.push(execNflRow({ tag: "ML Pick", title: nickify(x.m, x.C.ml.label), sub: `${esc(nick(x.m.away))} at ${esc(nick(x.m.home))}`, pill: `Leo ${pct(x.g.prob)}` }));
      topCallText.push(`- ${s}`);
    }
    if (x.C && x.C.spread.call) {
      const s = `Spread: ${nickify(x.m, x.C.spread.label)} (${nick(x.m.away)} at ${nick(x.m.home)})`;
      topCallRows.push(execNflRow({ tag: "Spread", title: nickify(x.m, x.C.spread.label), sub: `${esc(nick(x.m.away))} at ${esc(nick(x.m.home))}`, pill: by(x.m, x.g.proj_spread) }));
      topCallText.push(`- ${s}`);
    }
  }
  for (const c of slateProps.recCalls) {
    const s = `WR Yards: ${fmtRecCall(c)}`;
    const side = String(c.side || "").toLowerCase() === "under" ? "Under" : "Over";
    const gapStr = c.gap != null ? `${c.gap > 0 ? "+" : ""}${r1(c.gap)} yds` : `Leo ${r1(c.projection)}`;
    topCallRows.push(execNflRow({ tag: nick(c.team), title: c.player, sub: `${esc(side)} ${esc(c.line)} Rec Yds (${esc(am(c.price))}) &middot; Leo ${r1(c.projection)}`, pill: gapStr }));
    topCallText.push(`- ${s}`);
  }
  for (const c of slateProps.fadeCalls) {
    const s = `Heavy-Juice Fade (separate): ${fmtFadeCall(c)}`;
    const side = String(c.side || "").toLowerCase() === "under" ? "Under" : "Over";
    const mkt = String(c.market || "").replace(/_/g, " ").toLowerCase();
    topCallRows.push(execNflRow({ tag: nick(c.team), title: c.player, sub: `${esc(side)} ${esc(c.line)} ${esc(mkt)} (${esc(am(c.price))}) &middot; Leo ${r1(c.projection)}`, pill: "Fade", isFade: true }));
    topCallText.push(`- ${s}`);
  }
  if (!nGameCalls) {
    notes.push("No ML or spread calls on this slate.");
    topCallText.push("- No ML or spread calls on this slate.");
  }
  if (slateProps.tdTop3 && slateProps.tdTop3.length) {
    const topStr = slateProps.tdTop3.slice(0, 2).map(x => `${x.player} ${pct(x.chance || 0)}`).join(", ");
    const msg = `Top Anytime TD projections (info only, not an official call): ${topStr}.`;
    notes.push(msg);
    topCallText.push(`- ${msg}`);
  }

  const featured = games.length <= 3 ? allItems : allItems.filter(x => x.totalCalls > 0);
  const rest = games.length <= 3 ? [] : allItems.filter(x => x.totalCalls === 0);
  const RT = restTable(rest);

  const sample = opts.sample ? "This is a sample of the brief Leo members receive before every slate." : "";
  const callTag = totalCalls ? ` (${totalCalls} official call${totalCalls === 1 ? "" : "s"})` : "";
  const subject = `${opts.sample ? "Sample member brief" : "Members"}: Leo NFL Week ${week}, ${nice}${callTag}`;

  const notesHtml = notes.length
    ? `<tr><td style="padding:10px 16px;border-top:1px solid rgba(255,255,255,.12);${F};font-size:12px;color:#B8C4D2;line-height:1.45">${notes.map(esc).join("<br>")}</td></tr>`
    : "";
  const trendBlock = require("./trend-call-email").loadTrendCallBlock("nfl");
  const execCard = E.tbl(`
    <tr>
      <td style="padding:14px 16px 12px;${F}">
        ${E.tbl(`<tr>
          <td style="vertical-align:middle">
            <div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${T.gold}">Week ${esc(week)} official calls</div>
            <div style="font-size:12px;color:#C8D1DC;margin-top:2px">${esc(callBreakdown)} &middot; First kickoff ${esc(clock(games[0].kickoff))}</div>
          </td>
          <td align="right" valign="middle" style="white-space:nowrap">
            <span style="display:inline-block;padding:3px 9px;border-radius:999px;background:rgba(255,255,255,.09);${F};font-size:11px;font-weight:600;color:#E8EEF4;white-space:nowrap">${totalCalls} ${totalCalls === 1 ? "call" : "calls"}</span>
          </td>
        </tr>`)}
      </td>
    </tr>
    ${topCallRows.length ? topCallRows.join("") : `<tr><td style="padding:12px 16px;border-top:1px solid rgba(255,255,255,.12);${F};font-size:13px;color:#C8D1DC">No official calls on this slate.</td></tr>`}
    ${notesHtml}
    <tr>
      <td align="center" style="padding:14px 16px 16px;border-top:1px solid rgba(255,255,255,.12);${F};text-align:center">
        <a href="${opts.sample ? MEMBERSHIP : `${E.SITE}/member-hub/`}" style="display:inline-block;background:${T.gold};color:${T.navy};text-decoration:none;${F};font-size:14px;font-weight:800;padding:11px 24px;border-radius:999px">${opts.sample ? "Start 7-day free trial" : "Open Member Hub"}</a>
        <div style="font-size:12px;color:#B8C4D2;margin-top:9px">
          <a href="${E.SITE}/nfl/week/" style="color:#E8EEF4;text-decoration:none;font-weight:600">Week Card</a> &middot;
          <a href="${E.SITE}/nfl/receiving-yards/" style="color:#E8EEF4;text-decoration:none;font-weight:600">WR Yards</a> &middot;
          <a href="${E.SITE}/nfl/anytime-touchdowns/" style="color:#E8EEF4;text-decoration:none;font-weight:600">Anytime TDs</a> &middot;
          <a href="${E.SITE}/nfl/referees/" style="color:#E8EEF4;text-decoration:none;font-weight:600">Referees</a>
        </div>
      </td>
    </tr>
  `, `background:${T.navy};border:1px solid ${T.navy};border-radius:18px;margin:0 0 18px`);

  const yest = E.yesterdayBanner("nfl", date);
  const shortNice = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const openHero = E.tbl(`<tr><td align="center" style="padding:4px 12px 16px;${F};text-align:center">
    <div style="font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${T.goldDeep}">NFL Member Brief &middot; Week ${esc(week)} &middot; ${esc(shortNice)}</div>
    <div style="font-family:${E.SERIF};font-size:32px;line-height:1.12;font-weight:600;color:${T.text};margin:8px 0 8px">Week ${esc(week)} member brief</div>
    <div style="font-size:13px;line-height:1.5;color:${T.dim}">${games.length} game${games.length === 1 ? "" : "s"} &middot; ${esc(callBreakdown)} &middot; <span style="white-space:nowrap">Kickoff ${esc(clock(games[0].kickoff))}</span></div>
  </td></tr>`, "margin:0 0 2px");
  const body = [
    E.header("NFL members"),
    sample ? E.panel("A sample for you", `<div style="${F};font-size:14px;color:${T.text};line-height:1.5">${esc(sample)} <a href="${MEMBERSHIP}" style="color:${T.navy};font-weight:800">See membership &rarr;</a></div>`) : "",
    openHero,
    yest.html,
    execCard,
    trendBlock.html,
    featured.length ? `<div style="${F};font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${T.dim};text-align:center;padding:12px 0 10px;border-top:1px solid ${T.border};margin-top:2px">${games.length <= 3 ? "Game brief &amp; head referee" : "Games with official calls"}</div>` + featured.map(x => x.html).join("") : "",
    RT.html,
    R.text ? `<div style="${F};font-size:12px;color:${T.dim};padding:4px 4px 12px;line-height:1.5;text-align:center">${esc(R.text)} <a href="${E.SITE}/nfl/results/" style="color:${T.navy};font-weight:700;text-decoration:none">Full record &rarr;</a></div>` : "",
    E.footer({ links: [[`${E.SITE}/member-hub/`, "Member Hub"], [`${E.SITE}/nfl/results/`, "Graded record"], [`${E.SITE}/nfl/scoreboard/`, "Live scores"], [`${E.SITE}/nfl/referees/`, "NFL referees"]],
      note: "Every call freezes before kickoff and stays on the public record." })
  ].filter(Boolean).join("\n");

  const html = E.shell({ title: subject, preheader: `${totalCalls} official call${totalCalls === 1 ? "" : "s"} (${callBreakdown}) plus head referee splits.`, body });
  const text = [
    sample,
    `Leo NFL Member Brief, Week ${week}, ${nice}`,
    `Official calls: ${totalCalls} (${callBreakdown}) · First kickoff ${clock(games[0].kickoff)}`,
    "",
    "OFFICIAL CALLS",
    ...topCallText,
    "",
    ...(!opts.sample ? [`Member Hub (full card, Lab board, NBA breakdowns & archive): ${E.SITE}/member-hub/`, ""] : []),
    ...trendBlock.text,
    ...(featured.length ? ["GAME BRIEF & HEAD REFEREE", ...featured.map(x => x.text), ""] : []),
    ...RT.text,
    ...(R.text ? ["", R.text] : []),
    `Full card & record: ${E.SITE}/nfl/week/ · ${E.SITE}/nfl/results/`,
    "Analysis only, not betting advice. 21+. 1-800-MY-RESET.",
    'Reply "unsubscribe" to stop these.'
  ].filter(x => x !== "").join("\n");
  return { subject, html, text };
}

/* ------------------------------------------------------------ review */

const REASON = Object.fromEntries(Object.entries(VIEW.REASON).map(([k, v]) => [k, strip(v)]));
const HELP = Object.fromEntries(Object.entries(VIEW.REASON_HELP).map(([k, v]) => [k, strip(v)]));
const MARKET = { ml: "Moneyline", spread: "Spread", total: "Total" };

/**
 * The morning after review of one graded game day. rv: results-review.json.
 * Returns null when the date has no graded games.
 */
function review(rv, date) {
  const gs = rv.games.filter(g => g.date === date);
  if (!gs.length) return null;
  const week = gs[0].week, nice = longDate(date);
  const score = g => g.score.away === g.score.home ? `${g.away_name} ${g.score.away}, ${g.home_name} ${g.score.home}`
    : `${g.winner === g.home ? g.home_name : g.away_name} ${Math.max(g.score.away, g.score.home)}, ${g.winner === g.home ? g.away_name : g.home_name} ${Math.min(g.score.away, g.score.home)}${g.overtime ? " in overtime" : ""}`;
  const three = gs.filter(g => g.three);
  const dayCalls = three.flatMap(g => g.calls.map(c => ({ ...c, g })));
  const sum = cs => ({ w: cs.filter(c => c.result === "W").length, l: cs.filter(c => c.result === "L").length, p: cs.filter(c => c.result === "P").length, units: cs.reduce((a, c) => a + (c.units || 0), 0) });
  const D = sum(dayCalls);
  const run = sum(rv.games.filter(g => g.three && g.date <= date).flatMap(g => g.calls));
  const misses = gs.filter(g => g.miss), ups = gs.filter(g => g.upset);
  const right = gs.filter(g => g.calls.some(c => c.result === "W") || g.leo_right_winner);
  const slug = VIEW.weekSlug(date.slice(0, 4), week);
  const subject = `Members: Leo NFL review, ${nice}: ${D.w + D.l + D.p ? `calls ${rec(D.w, D.l, D.p)}, ${u(D.units)}` : `${gs.length} game${gs.length === 1 ? "" : "s"}`}`;

  const callRows = dayCalls.map(c => [`<b>${esc(c.g.away_name)} at ${esc(c.g.home_name)}</b><br><span style="color:${T.dim};font-size:12px">${MARKET[c.market]}: ${esc(c.text)}</span>`, result(c.result), c.units != null ? `<b>${u(c.units)}</b>` : ""]);
  const missBlock = g => {
    const M = g.miss;
    return `<div style="border-top:1px solid ${E.X.line};padding:10px 0 8px">
      <div style="${F};font-size:15px;font-weight:800;color:${T.text}">${esc(g.away_name)} at ${esc(g.home_name)} <span style="font-weight:600;color:${T.dim};font-size:13px">&middot; ${esc(score(g))}</span></div>
      <div style="${F};font-size:13px;color:${T.dim};margin:4px 0">${E.pill(esc(REASON[M.reason] || M.reason), M.reason === "model_error" ? "live" : M.reason === "variance" ? "muted" : "gold")} &nbsp;${esc(M.why.join(", "))}</div>
      <div style="${F};font-size:14px;color:${T.text};line-height:1.5">${esc(M.evidence)}</div>
      ${HELP[M.reason] ? `<div style="${F};font-size:12px;color:${T.dim};margin-top:2px">${esc(REASON[M.reason])} means ${esc(HELP[M.reason])}.</div>` : ""}</div>`;
  };
  const upRow = g => [`<b>${esc(TEAMS.nick(g.winner))}</b> beat the ${esc(TEAMS.nick(g.upset.fav))}<br><span style="color:${T.dim};font-size:12px">${esc(score(g))}</span>`,
    `${g.upset.fav_prob_market != null ? `market had the ${esc(TEAMS.nick(g.upset.fav))} ${Math.round(g.upset.fav_prob_market)}%` : ""}${g.upset.leo_prob_winner != null ? `<br>Leo gave the ${esc(TEAMS.nick(g.winner))} ${Math.round(g.upset.leo_prob_winner)}%` : ""}`,
    g.upset.leo_saw_it ? E.pill("Leo saw it", "good") : E.pill("Leo missed it", "muted")];
  const rightRow = g => {
    const won = g.calls.filter(c => c.result === "W");
    return [`<b>${esc(g.away_name)} at ${esc(g.home_name)}</b><br><span style="color:${T.dim};font-size:12px">${esc(score(g))}</span>`,
      esc([...(g.leo_right_winner ? [`had the ${TEAMS.nick(g.winner)} as the likelier winner (${Math.round(g.leo.prob)}%)`] : []), ...won.map(c => `${MARKET[c.market].toLowerCase()} ${c.text.split(",")[0]} won`)].join("; "))];
  };

  const body = [
    E.header("NFL"),
    E.hero({ eyebrow: `Leo NFL members &middot; Week ${esc(week)} &middot; morning review`,
      title: `${esc(nice)}, graded`,
      subtitle: "Every call graded, every miss with its reason and the evidence for it, and the upsets. The same reasons as Leo&rsquo;s public record, written for members first." }),
    E.tiles([
      { label: "Calls", value: D.w + D.l + D.p ? rec(D.w, D.l, D.p) : "none", sub: D.w + D.l + D.p ? u(D.units) : "no calls this day" },
      { label: `Since ${esc(shortDate(rv.three ? rv.three.from : CALLS.RULES.FROM))}`, value: rec(run.w, run.l, run.p), sub: `${u(run.units)} &middot; ${run.w + run.l + run.p < 50 ? `${run.w + run.l + run.p} of 50 graded` : "moneyline &amp; spread calls"}` },
      { label: "Misses", value: misses.length, sub: `of ${gs.length} game${gs.length === 1 ? "" : "s"}` },
      { label: "Upsets", value: ups.length, sub: ups.length ? `Leo saw ${ups.filter(g => g.upset.leo_saw_it).length}` : "favorites held" }
    ]),
    dayCalls.length ? E.panel("The calls", grid(callRows, ["Call", "Result", "Units"])) : "",
    E.panel("What Leo missed and why", misses.length ? misses.map(missBlock).join("") : `<div style="${F};font-size:14px;color:${T.dim}">No misses on this day.</div>`),
    ups.length ? E.panel("Upsets", grid(ups.map(upRow))) : "",
    right.length ? E.panel("What Leo got right", grid(right.map(rightRow))) : "",
    E.footer({ links: [[`${E.SITE}/nfl/results/${slug}/`, `Week ${esc(week)} results`], [`${E.SITE}/nfl/results/`, "Leo&rsquo;s record"]],
      note: "Variance means the closing line missed by about as much as Leo, or more. Leo&rsquo;s error means the closing line was closer than Leo by more than 3 points." })
  ].filter(Boolean).join("\n");
  const html = E.shell({ title: subject, preheader: `${misses.length} miss${misses.length === 1 ? "" : "es"} explained, ${ups.length} upset${ups.length === 1 ? "" : "s"}`, body });
  const text = [`Leo NFL morning review, ${nice} (Week ${week})`,
    `Calls: ${D.w + D.l + D.p ? `${rec(D.w, D.l, D.p)}, ${u(D.units)}` : "none"}. Since ${shortDate(rv.three ? rv.three.from : CALLS.RULES.FROM)}: ${rec(run.w, run.l, run.p)}, ${u(run.units)}.`, "",
    ...(dayCalls.length ? ["THE CALLS", ...dayCalls.map(c => `  ${c.g.away_name} at ${c.g.home_name}, ${MARKET[c.market]}: ${c.text}: ${c.result === "W" ? "won" : c.result === "L" ? "lost" : "push"}${c.units != null ? ` (${u(c.units)})` : ""}`), ""] : []),
    "WHAT LEO MISSED AND WHY", ...(misses.length ? misses.map(g => `  ${g.away_name} at ${g.home_name} (${score(g)}): ${REASON[g.miss.reason] || g.miss.reason}. ${g.miss.evidence}`) : ["  No misses."]), "",
    ...(ups.length ? ["UPSETS", ...ups.map(g => `  ${TEAMS.nick(g.winner)} beat the ${TEAMS.nick(g.upset.fav)} (${score(g)}); Leo ${g.upset.leo_saw_it ? "saw it" : "missed it"}`), ""] : []),
    ...(right.length ? ["WHAT LEO GOT RIGHT", ...right.map(g => `  ${g.away_name} at ${g.home_name}: ${strip(rightRow(g)[1])}`), ""] : []),
    `Week ${week} results: ${E.SITE}/nfl/results/${slug}/`, "Analysis only, not betting advice. 21+. 1-800-MY-RESET.", 'Reply "unsubscribe" to stop these.'].join("\n");
  return { subject, html, text, games: gs.length, misses: misses.length };
}

/* ------------------------------------------------------------ free card line */

// Free card call to action (Lynold, 2026-11-22, from the outside review): one clear ask, the $10 week, and after a
// winning day one line on it.
function upsell(winLine = "", memberToday = "") {
  const line = memberToday || "Members get the live Lab board (every NFL and NBA lane tracked to 200 graded results, units, and line movement; MLB returns Opening Day 2027), nightly ranked projection sheets, full pre-slate briefs and morning reviews, and proven calls the day a lane passes.";
  const cta = "Start a 7 day free trial (then $10 a week)";
  return {
    html: E.panel("Inside Leo Membership &middot; The Lab", `<div style="${F};font-size:14px;color:${T.text};line-height:1.5">${winLine ? `<b>${esc(winLine)}</b><br>` : ""}${esc(line)}<br><a href="${MEMBERSHIP}#join" style="color:${T.navy};font-weight:800;text-decoration:none">${cta} &rarr;</a> &nbsp;&middot;&nbsp; <a href="${MEMBERSHIP}#samples" style="color:${T.dim};font-weight:700;text-decoration:underline">Read a sample Member Brief</a></div>`),
    text: `${winLine ? winLine + "\n" : ""}${line}\n${cta}: ${MEMBERSHIP}#join\nRead a sample Member Brief: ${MEMBERSHIP}#samples`
  };
}

module.exports = { brief, review, upsell, recordTiles };
