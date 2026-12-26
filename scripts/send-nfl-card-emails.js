#!/usr/bin/env node
/**
 * Leo: email the NFL card for a slate date to the free list and the member
 * brief to members (HO-0060, DEC-20261113-50).
 *
 *   node scripts/send-nfl-card-emails.js YYYY-MM-DD                send (needs RESEND_API_KEY, EMAIL_FROM)
 *   node scripts/send-nfl-card-emails.js YYYY-MM-DD --dry          print the free card, send nothing
 *   node scripts/send-nfl-card-emails.js YYYY-MM-DD --dry --member print the member brief
 *   node scripts/send-nfl-card-emails.js YYYY-MM-DD --html=f.html [--member]  write the html
 *   node scripts/send-nfl-card-emails.js YYYY-MM-DD --test         send both, subject marked TEST,
 *                                                                  to the AUDIT_EMAIL secret only,
 *                                                                  any time, no log
 *
 * Content comes only from data/nfl/matchups/<date>.json, the same frozen
 * pre-kickoff reads the matchup pages and the weekly card show: each team's
 * win chance, its projected total and the two most likely TD scorers per game.
 *
 * Safety:
 *   - Once per slate date. data/email-log/nfl-card-<date>.json records the
 *     send; a rerun of the publish workflow does not email anyone twice.
 *   - Never after the slate's first kickoff. A late scheduled run stays quiet.
 *   - Missing secrets, no games or no recipients: logs and exits 0, so the
 *     publish never fails because of email.
 * Recipients (scripts/lib/subscribers.js):
 *   members (getList("member-email"), active PayPal members)  the member
 *       brief from scripts/lib/nfl-member-email.js: the three calls, the
 *       reasoning and the inputs for every game; no prop reads and no
 *       touchdown chances (Lynold, 2026-11-13)
 *   free list (getList("free-preview"), minus members)  the short card, with
 *       one line about what members get. On Thanksgiving 2026-11-26 only, the
 *       free list gets the member brief as a marked sample (HO-0060 item 4).
 */
const fs = require("fs");
const path = require("path");
const TEAMS = require("./lib/nfl-teams");
const E = require("./lib/email-cards");   // the website's look (DEC-20261101-04)

const ROOT = path.join(__dirname, "..");
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const EMAIL_FROM = process.env.EMAIL_FROM || "";
const EMAIL_REPLY_TO = process.env.EMAIL_REPLY_TO || "";
const SITE = "https://ndhorizon.com";
const SIGNUPS = "https://raw.githubusercontent.com/flychico/lydiaslab/signups/data/signups";
const DRY = process.argv.includes("--dry");
const TEST = process.argv.includes("--test");
const SAMPLE_DATES = new Set(["2026-11-26"]);   // Thanksgiving sample, approved by Lynold 2026-11-13
const M = require("./lib/nfl-member-email");
const DATE = (process.argv.find(a => /^\d{4}-\d{2}-\d{2}$/.test(a)))
  || new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const LOG = path.join(ROOT, "data/email-log", `nfl-card-${DATE}.json`);

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = p => `${Math.round(p * 100)}%`;
const isEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || "").trim());
function clock(hhmm) {
  const [h, m] = String(hhmm || "").split(":").map(Number);
  return Number.isFinite(h) ? `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, "0")}${h < 12 ? "am" : "pm"} ET` : "";
}
// Kickoff (ET wall clock) to a Date. EDT until Nov 1 2026, EST after.
function kickoffDate(date, hhmm) {
  const offset = date < "2026-11-01" || date >= "2027-03-14" ? "-04:00" : "-05:00";
  return new Date(`${date}T${hhmm || "13:00"}:00${offset}`);
}

async function list(name) {
  try {
    const res = await fetch(`${SIGNUPS}/${name}.csv?_=${Date.now()}`);
    if (!res.ok) { console.log(`  ${name}: none (HTTP ${res.status})`); return []; }
    return (await res.text()).split(/\r?\n/).slice(1).map(l => (l.split(",")[0] || "").trim().toLowerCase()).filter(isEmail);
  } catch (e) { console.log(`  ${name}: unreadable (${e.message})`); return []; }
}

// QBs as Leo used them (depth chart, DEC-20261031-08); the schedule feed's
// names can be stale. picks-<date>.json carries them.
const PICKS = (() => { try { return Object.fromEntries(JSON.parse(fs.readFileSync(path.join(ROOT, "data/nfl", `picks-${DATE}.json`), "utf8")).map(p => [p.matchup, p])); } catch (e) { return {}; } })();
const fav = (m, x) => x == null ? "n/a" : x > 0 ? `${m.home} by ${Math.round(x * 10) / 10}` : x < 0 ? `${m.away} by ${Math.round(-x * 10) / 10}` : "level";
const spreadTxt = (m, l) => l == null ? "n/a" : l > 0 ? `${m.home} -${l}` : l < 0 ? `${m.away} -${-l}` : "Even";
const am = v => v == null || v === "" ? "" : (+v > 0 ? "+" : "") + v;

// DEC-20261102-01: from the Nov 5 slate every game carries three calls
// (moneyline, spread, total), each a call or PASS, from scripts/lib/nfl-calls.js.
const CALLS = require("./lib/nfl-calls");
const callsOf = (m, g) => g && m.date >= CALLS.RULES.FROM ? CALLS.current(g.calls || CALLS.calls({ ...g, away: m.away, home: m.home, model_prob: g.prob }), g) : null;

// The whole slate at a glance: one row per game, one column per market.
function callsTable(list) {
  const th = t => `<td style="font-family:${E.SANS};font-size:10px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:${E.T.dim};padding:4px 4px 6px">${t}</td>`;
  const td = (c, first) => `<td style="font-family:${E.SANS};font-size:${first ? 13 : 14}px;padding:7px 4px;border-top:1px solid ${E.X.line};${c && c.call ? `font-weight:800;color:${E.T.good}` : `color:${E.T.dim}`}">${c === true ? "" : c && c.call ? esc(TEAMS.nick(c.call) ? c.label.replace(c.call, TEAMS.nick(c.call)) : c.label) : ""}</td>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${th("Game")}${th("Moneyline")}${th("Spread")}</tr>` +
    list.filter(r => r.C && (r.C.ml.call || r.C.spread.call)).map(({ m, C }) => `<tr><td style="font-family:${E.SANS};font-size:13px;padding:7px 4px;border-top:1px solid ${E.X.line};color:${E.T.text}"><b>${esc(TEAMS.nick(m.away))} at ${esc(TEAMS.nick(m.home))}</b><br><span style="color:${E.T.dim};font-size:11px">${esc(clock(m.kickoff))}</span></td>${td(C.ml)}${td(C.spread)}</tr>`).join("") +
    `</table>`;
}

function cardHtml(games, rows, props, nice, week, subject) {
  const withCalls = rows.map(r => ({ ...r, C: callsOf(r.m, r.g) }));
  const newRules = withCalls.some(r => r.C);
  const picks = newRules ? withCalls.filter(r => r.C && r.C.ml.call) : rows.filter(r => r.g && r.g.call === "leo_pick");
  const nGameCalls = withCalls.reduce((a, r) => a + (r.C ? r.C.count : 0), 0);
  const recCalls = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, "data/nfl/rec-picks", `${DATE}.json`), "utf8")).calls || []; } catch (e) { return []; } })();
  // Official TD calls retired 2026-12-20 (Lynold); keep historical slates intact only.
  const tdCalls = DATE < "2026-12-20" ? (() => { try { const d = JSON.parse(fs.readFileSync(path.join(ROOT, "data/nfl/td-picks", `${DATE}.json`), "utf8")); return (d && d.picks && d.picks.official) || []; } catch (e) { return []; } })() : [];
  const nCalls = nGameCalls + recCalls.length + tdCalls.length;
  const firstKick = games[0] ? clock(games[0].kickoff) : "";
  const allTd = rows.flatMap(r => r.top).sort((a, b) => b.prob - a.prob);
  // Official calls stand out (Lynold, 2026-12-17: "blends in with the background and its easy to over look").
  const callBlock = (who, bet, leo) => `<tr><td style="padding:12px 14px;border-top:1px solid #E6D9B4">
      <div style="font-family:${E.SANS};font-size:17px;font-weight:800;color:${E.T.text}">${who}</div>
      <div style="font-family:${E.SANS};font-size:15px;color:${E.T.text};margin-top:3px">${bet}</div>
      <div style="font-family:${E.SANS};font-size:15px;font-weight:800;color:${E.T.good};margin-top:3px">${leo}</div></td></tr>`;
  const propSummaryRows = [
    ...recCalls.map(c => callBlock(`${esc(c.player)} <span style="font-weight:600;color:${E.T.dim}">(${esc(TEAMS.nick(c.team))})</span>`,
      `${c.side === "under" ? "Under" : "Over"} ${esc(c.line)} receiving yards at ${esc(am(c.price))}`,
      `Leo projects ${Math.round(c.projection)} yards`)),
    ...tdCalls.map(c => callBlock(`${esc(c.player)} <span style="font-weight:600;color:${E.T.dim}">(${esc(TEAMS.nick(c.team))})</span>`,
      `Anytime touchdown at ${esc(am(c.price))}`,
      `Leo gives him a ${pct(c.chance || c.prob || 0)} chance to score`))
  ];
  const officialPanel = propSummaryRows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;background:#FBF3DC;border:2px solid ${E.T.gold};border-radius:14px"><tr><td style="padding:14px 14px 4px;font-family:${E.SANS};font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${E.T.goldDeep}">&#9733; Leo&rsquo;s official calls today</td></tr>${propSummaryRows.join("")}<tr><td style="padding:4px 14px 12px;font-family:${E.SANS};font-size:12px;color:${E.T.dim}">Locked before kickoff and graded in public.</td></tr></table>` : "";
  // Anytime touchdowns: Leo's top chances in every game, projection-only (not graded as official calls).
  // Anytime TD prices from the day's odds file (Lynold, 2026-12-17: "how come we do not have the odds").
  const tdPrice = (() => { try { const j = JSON.parse(fs.readFileSync(path.join(ROOT, "data/nfl", `prop-odds-${DATE}.json`), "utf8"));
    return new Map((j.entries || []).filter(e => e.market === "ANYTIME_TD" && e.yes_price != null).map(e => [String(e.name).toLowerCase(), e.yes_price])); } catch (e) { return new Map(); } })();
  const tdRows = rows.map(r => {
    const T = r.m.td_props || {};
    const list = [...(T[r.m.away] || []), ...(T[r.m.home] || [])].filter(x => x.prob != null).sort((a, b) => b.prob - a.prob).slice(0, 4);
    return list.length ? [`<b>${esc(TEAMS.nick(r.m.away))} at ${esc(TEAMS.nick(r.m.home))}</b>`, list.map(x => { const pr = tdPrice.get(String(x.player).toLowerCase()); return `${esc(x.player)} <b>${Math.round(x.prob * 100)}%</b>${pr != null ? ` <span style="color:${E.T.dim}">(${esc(am(pr))})</span>` : ""}`; }).join("<br>")] : null;
  }).filter(Boolean);
  const tdPanel = tdRows.length ? E.panel("Anytime touchdown projections", E.rows(tdRows, "") + `<div style="font-family:${E.SANS};font-size:12px;color:${E.T.dim};margin-top:8px">Leo&rsquo;s chance each player scores, with the anytime touchdown price in brackets. Projections only (not official calls).</div>`) : "";

  const yest = E.yesterdayBanner("nfl", DATE);
  const body = [
    E.header("NFL"),
    E.hero({ eyebrow: `Leo NFL &middot; Week ${esc(week)} &middot; ${esc(nice)}`,
      title: `Week ${esc(week)} card: ${games.length} game${games.length === 1 ? "" : "s"}, ${nCalls} official call${nCalls === 1 ? "" : "s"}`,
      subtitle: newRules ? "Moneyline, spread, and WR receiving yards calls plus head referee splits and anytime TD projections. Every official call is frozen before kickoff and graded in public." : "Leo&rsquo;s pick where he gives a team more than a 60% chance, his spread and total beside the market, and the players most likely to score. Every number is frozen before kickoff and graded on the site.",
      chips: ["&#127944; Full slate", "&#129657; Injury report built in", "&#128274; Frozen before kickoff", "&#128202; Graded every game"] }),
    yest.html,
    E.tiles([
      { label: "Games", value: games.length, sub: esc(nice.split(",")[0]) },
      { label: "First kickoff", value: esc(firstKick.replace(" ET", "")), sub: "Eastern time" },
      newRules ? { label: "Official calls", value: nCalls, sub: `${nGameCalls} game &middot; ${recCalls.length} WR` } : { label: "Leo picks", value: picks.length, sub: "more than 60%" },
      { label: "Top TD chance", value: allTd[0] ? `${Math.round(allTd[0].prob * 100)}%` : "n/a", sub: allTd[0] ? esc(allTd[0].player) : "" }
    ]),
    officialPanel,
    tdPanel,
    newRules ? (withCalls.some(r => r.C && (r.C.ml.call || r.C.spread.call)) ? E.panel("Game calls (Moneyline &amp; Spread)", callsTable(withCalls)) : "") : E.panel("Leo&rsquo;s picks", E.rows(picks.map(({ m, g }) => [
      `<b>${esc(TEAMS.full(g.pick))}</b> ${Math.round(g.prob * 100)}%${g.price != null && g.price !== "" ? ` <span style="color:${E.T.dim}">${esc(am(g.price))}</span>` : ""}`,
      `${esc(m.away)} at ${esc(m.home)} &middot; ${esc(clock(m.kickoff))}`]),
      "No team clears 60% on this slate, so Leo makes no pick. Every game below still has his read.")),
    (() => { const w = watchNote(rows); return w ? E.panel("One to watch", `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:${E.T.text}">${esc(w)}</div>`) : ""; })(),
    ...withCalls.map(({ m, g, top, C }) => {
      const GC = require("./lib/game-card");
      const gRecs = recCalls.filter(c => (m.game_id && c.game_id === m.game_id) || c.matchup === m.matchup)
        .map(c => `${c.player} ${c.side === "under" ? "Under" : "Over"} ${c.line} receiving yards (${am(c.price)})`);
      const gTds = tdCalls.filter(c => (m.game_id && c.game_id === m.game_id) || c.matchup === m.matchup)
        .map(c => `${c.player} anytime touchdown (${am(c.price)})`);
      const td = top.length ? `<b style="color:#1A2535">Most likely to score:</b> ${top.map(x => `${esc(x.player)} <span style="color:#1A2535">${Math.round(x.prob * 100)}%</span>`).join(", ")}` : "";
      const ref = m.referee;
      const refLine = ref && ref.name ? `<b style="color:#1A2535">Head referee:</b> ${esc(ref.name)} &middot; ${esc(ref.lean === "home" ? `Ref favors ${TEAMS.nick(m.home)}` : ref.lean === "away" ? `Ref favors ${TEAMS.nick(m.away)}` : "Neutral crew")}${ref.rolling_4y && ref.rolling_4y.home_ats ? ` (Home ATS ${esc(ref.rolling_4y.home_ats)})` : ""}` : "";
      const cardData = GC.fromNflMatchup(m, { calls: C, extraCalls: [...gRecs, ...gTds] });
      return GC.renderEmailCard(cardData, { site: E.SITE, notes: [refLine, td].filter(Boolean) });
    }),
    nflSamplePanel(games, withCalls, recCalls, tdCalls).html,
    M.upsell(lastWin(), nflMemberToday(games, nGameCalls, tdCalls.length, recCalls.length)).html,
    E.footer({
      links: [[`${E.SITE}/nfl/scoreboard/`, "Live scores"], [`${E.SITE}/nfl/results/`, "Leo&rsquo;s record"], [`${E.SITE}/nfl/referees/`, "NFL referees"]],
      note: "Leo&rsquo;s top touchdown pick in a game scored 47% of the time in 2023 to 2025. These are chances, not promises."
    })
  ].filter(Boolean).join("\n");
  return E.shell({ title: subject, preheader: nCalls ? `${nCalls} official call${nCalls === 1 ? "" : "s"} (${nGameCalls} game, ${recCalls.length} WR) across ${games.length} game${games.length === 1 ? "" : "s"}` : `${games.length} games, Leo's read on each`, body });
}

function nflGameCountWords(n) {
  return n === 1 ? "the game" : n === 2 ? "both games" : `all ${n} games`;
}

function nflSamplePanel(games, withCalls, recCalls, tdCalls) {
  if (!games || !games.length) return { html: "", text: [] };
  const byRec = m => recCalls.filter(c => c.game_id === m.game_id).length;
  const byTd = m => tdCalls.filter(c => c.game_id === m.game_id).length;
  const pickRow = withCalls.slice().sort((a, b) => (byRec(b.m) - byRec(a.m)) || ((b.C ? b.C.count : 0) - (a.C ? a.C.count : 0)))[0];
  if (!pickRow) return { html: "", text: [] };
  const m = pickRow.m, g = pickRow.g;
  const pInfo = PICKS[`${m.away} @ ${m.home}`] || {};
  const qbLine = (pInfo.away_qb || m.away_qb) && (pInfo.home_qb || m.home_qb)
    ? `${pInfo.away_qb || m.away_qb} (${TEAMS.nick(m.away)}) vs ${pInfo.home_qb || m.home_qb} (${TEAMS.nick(m.home)})`
    : "";
  const ref = m.referee;
  const refLine = ref && ref.name
    ? `${ref.name} · ${ref.lean === "home" ? `Ref favors Home (${TEAMS.nick(m.home)})` : ref.lean === "away" ? `Ref favors Away (${TEAMS.nick(m.away)})` : "Neutral crew"}${ref.rolling_4y && ref.rolling_4y.home_ats ? ` (Home ATS ${ref.rolling_4y.home_ats})` : ""}`
    : "";
  const recN = byRec(m), tdN = byTd(m);
  const lockedParts = [
    recN ? `${recN} official WR receiving yards call${recN === 1 ? "" : "s"}` : "",
    tdN ? `${tdN} official TD call${tdN === 1 ? "" : "s"}` : ""
  ].filter(Boolean).join(" and ");
  const leoTxt = g ? `${TEAMS.nick(g.pick)} ${pct(g.prob)} (Leo ${fav(m, g.exp_margin)})` : "Read pending";
  const mktTxt = spreadTxt(m, g ? g.spread_line : m.spread_line);
  const href = `${SITE}${m.url}`;
  const html = E.panel("Inside today&rsquo;s Member Brief (1 unlocked game)",
    `<div style="text-align:center">` +
    `<div style="font-family:${E.SANS};font-size:15px;font-weight:800;color:${E.T.text}"><a href="${href}" style="color:${E.T.navy};text-decoration:none">${esc(TEAMS.full(m.away))} at ${esc(TEAMS.full(m.home))}</a> <span style="font-weight:600;color:${E.T.dim};font-size:12px">&middot; ${esc(clock(m.kickoff))}</span></div>` +
    `<div style="font-family:${E.SANS};font-size:13px;color:${E.T.text};margin-top:5px"><b>Leo:</b> ${esc(leoTxt)} &middot; <b>Line:</b> ${esc(mktTxt)}</div>` +
    (qbLine ? `<div style="font-family:${E.SANS};font-size:13px;color:${E.T.dim};margin-top:4px"><b>QBs:</b> ${esc(qbLine)}</div>` : "") +
    (refLine ? `<div style="font-family:${E.SANS};font-size:13px;color:${E.T.dim};margin-top:4px"><b>Ref:</b> ${esc(refLine)}</div>` : "") +
    (lockedParts ? `<div style="font-family:${E.SANS};font-size:12px;font-weight:700;color:${E.T.goldDeep};margin-top:6px">&#128274; ${esc(lockedParts)} in this game (full reasoning &amp; inputs in Member Brief)</div>` : "") +
    `<div style="margin-top:12px;padding-top:10px;border-top:1px solid ${E.T.border};text-align:center"><a href="${SITE}/membership/#join" style="display:inline-block;background:${E.T.navy};color:#ffffff;text-decoration:none;font-family:${E.SANS};font-weight:700;font-size:14px;padding:10px 16px;border-radius:10px">Start a 7 day free trial (then $10 a week) &rarr;</a></div>` +
    `</div>`);
  const text = [
    "INSIDE TODAY'S MEMBER BRIEF (1 UNLOCKED GAME)",
    `${TEAMS.full(m.away)} at ${TEAMS.full(m.home)} (${clock(m.kickoff)})`,
    `  Leo: ${leoTxt}, Line: ${mktTxt}`,
    ...(qbLine ? [`  QBs: ${qbLine}`] : []),
    ...(refLine ? [`  Ref: ${refLine}`] : []),
    ...(lockedParts ? [`  Full reasoning & inputs in Member Brief: ${lockedParts} in this game`] : [])
  ];
  return { html, text };
}

function nflMemberToday(games, nGameCalls = 0, tdN = 0, recN = 0) {
  const total = nGameCalls + tdN + recN;
  const parts = [
    nGameCalls ? `${nGameCalls} game` : "",
    tdN ? `${tdN} TD` : "",
    recN ? `${recN} WR receiving yards` : ""
  ].filter(Boolean).join(", ");
  const recProof = (() => {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(ROOT, "data/nfl/rec-picks/record.json"), "utf8"));
      if (r && r.graded > 0 && +r.units > 0) {
        const cnt = r.graded < 50 ? `${r.graded} of 50 graded` : `${r.graded} graded`;
        return ` Official WR receiving yards calls are ${r.won}-${r.lost} (+${Number(r.units).toFixed(2)} units, ${cnt}).`;
      }
    } catch (e) {}
    return "";
  })();
  const callLead = total ? `${total} official call${total === 1 ? "" : "s"} (${parts}), plus ` : "";
  return `Members got this today: ${callLead}the full breakdown, quarterback and injury inputs, and referee splits on ${nflGameCountWords(games.length)}, plus tomorrow morning's miss review.${recProof}`;
}

// One watch note for the slate (Lynold, 2026-11-23, free card vs member split): the strongest game where Leo's
// winner is the moneyline underdog, else the closest game.
function watchNote(rows) {
  const xs = rows.filter(r => r.g && r.g.prob != null && r.g.pick).map(r => {
    const side = r.g.pick === r.m.home ? "home" : "away", ml = +r.m[side + "_moneyline"];
    return { r, side, p: r.g.prob, dog: Number.isFinite(ml) && ml > 0 };
  });
  const d = xs.filter(x => x.dog).sort((a, b) => b.p - a.p)[0];
  if (d) return `Leo has the ${TEAMS.nick(d.r.g.pick)} at ${Math.round(d.p * 100)}% against the ${TEAMS.nick(d.side === "home" ? d.r.m.away : d.r.m.home)}, and the moneyline has them as the underdog.`;
  const c = xs.sort((a, b) => a.p - b.p)[0];
  return c && xs.length > 1 && c.p < 0.6 ? `The closest game is the ${TEAMS.nick(c.r.m.away)} at the ${TEAMS.nick(c.r.m.home)}, with Leo at ${Math.round(c.p * 100)}% on the ${TEAMS.nick(c.r.g.pick)}.` : "";
}

function build(games) {
  const props = null;   // the free card only; members get the brief
  const nice = new Date(`${DATE}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const week = games[0].week;
  const rows = games.map(m => {
    const g = m.leo && m.leo.game;
    const T = m.td_props || {};
    const top = [...(T[m.away] || []), ...(T[m.home] || [])].filter(x => x.prob != null).sort((a, b) => b.prob - a.prob).slice(0, 2);
    // Leo pick above 60% (DEC-20261101-01, back from 2026-11-01); otherwise
    // too close to call with the win chance shown.
    const winner = !g ? "Leo: No read yet" : g.call === "leo_pick" ? `Leo pick: ${TEAMS.nick(g.pick)} ${pct(g.prob)}` : `Leo: Too close to call (${TEAMS.nick(g.pick)} ${pct(g.prob)})`;
    return { m, g, top, winner };
  });
  const withCalls = rows.map(r => ({ ...r, C: callsOf(r.m, r.g) }));
  const nGameCalls = withCalls.reduce((a, r) => a + (r.C ? r.C.count : 0), 0);
  const recCalls = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, "data/nfl/rec-picks", `${DATE}.json`), "utf8")).calls || []; } catch (e) { return []; } })();
  const tdCalls = DATE < "2026-12-20" ? (() => { try { const d = JSON.parse(fs.readFileSync(path.join(ROOT, "data/nfl/td-picks", `${DATE}.json`), "utf8")); return (d && d.picks && d.picks.official) || []; } catch (e) { return []; } })() : [];
  const hookParts = [
    nGameCalls ? `${nGameCalls} pick${nGameCalls === 1 ? "" : "s"}` : "",
    recCalls.length ? `${recCalls.length} member WR props` : ""
  ].filter(Boolean).join(", ");
  const subject = `${props ? "Members: " : ""}Leo NFL card, Week ${week}: ${games.length} game${games.length === 1 ? "" : "s"} ${games.length > 1 ? "on " : ""}${nice}${hookParts ? ` (${hookParts})` : ""}`;
  const html = cardHtml(games, rows, props, nice, week, subject);
  const sample = nflSamplePanel(games, withCalls, recCalls, tdCalls);
  const text = [`Leo's NFL card, Week ${week}, ${nice}`, "",
    ...rows.map(({ m, g, top, winner }) => `${TEAMS.full(m.away)} at ${TEAMS.full(m.home)} (${clock(m.kickoff)})\n  ${winner}\n  Leo total: ${g && g.proj_total != null ? g.proj_total : "n/a"}\n  Most likely TD: ${top.map(x => `${x.player} ${pct(x.prob)}`).join(", ") || "n/a"}\n  ${SITE}${m.url}`),
    ...(sample.text.length ? ["", ...sample.text] : []),
    ...(watchNote(rows) ? ["", "One to watch: " + watchNote(rows)] : []),
    "", M.upsell(lastWin(), nflMemberToday(games, nGameCalls, tdCalls.length, recCalls.length)).text, "", `Full card: ${SITE}/nfl/week/`, "Analysis only, not betting advice. 21+. 1-800-MY-RESET.", 'Reply "unsubscribe" to stop these.'].join("\n");
  return { subject, html, text };
}

// After a winning NFL day, one line on it above the membership ask (Lynold, Nov 22, from the outside review).
function lastWin() {
  try {
    const rv = JSON.parse(fs.readFileSync(path.join(ROOT, "data/nfl/results-review.json"), "utf8"));
    const dates = [...new Set(rv.games.filter(g => g.date < DATE && (g.calls || []).some(c => c.result)).map(g => g.date))].sort();
    const d = dates[dates.length - 1]; if (!d) return "";
    const cs = rv.games.filter(g => g.date === d).flatMap(g => (g.calls || []).filter(c => c.result));
    const w = cs.filter(c => c.result === "W").length, l = cs.filter(c => c.result === "L").length;
    const day = new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
    return w > l ? `${day} Leo went ${w}-${l} on its calls, every one graded in public at ndhorizon.com/nfl/results/.` : "";
  } catch (e) { return ""; }
}

async function main() {
  const src = path.join(ROOT, "data/nfl/matchups", `${DATE}.json`);
  if (!fs.existsSync(src)) { console.log(`NFL card: no matchup data for ${DATE}, nothing to send.`); return; }
  const games = JSON.parse(fs.readFileSync(src, "utf8"))
    .sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff)));
  if (!games.length) { console.log(`NFL card: no games on ${DATE}.`); return; }
  const memberEmail = M.brief(games);
  const freeEmail = SAMPLE_DATES.has(DATE) ? M.brief(games, { sample: true }) : build(games);
  const HTMLOUT = (process.argv.find(a => a.startsWith("--html=")) || "").slice(7);
  if (HTMLOUT) { fs.writeFileSync(HTMLOUT, (process.argv.includes("--member") ? memberEmail : freeEmail).html); console.log(`NFL card preview written to ${HTMLOUT}`); return; }
  if (DRY) {
    const which = process.argv.includes("--member") ? memberEmail : freeEmail;
    console.log(`SUBJECT: ${which.subject}\n\n${which.text}`); return;
  }
  if (TEST) {
    const to = (process.env.AUDIT_EMAIL || "").trim();
    if (!RESEND_API_KEY || !EMAIL_FROM || !to) { console.log("NFL card test: RESEND_API_KEY, EMAIL_FROM or AUDIT_EMAIL not set."); process.exitCode = 1; return; }
    for (const email of [memberEmail, freeEmail]) {
      const res = await fetch("https://api.resend.com/emails", { method: "POST",
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: EMAIL_FROM, to: [to], reply_to: EMAIL_REPLY_TO || undefined, subject: `TEST ${email.subject}`, html: email.html, text: email.text }) });
      console.log(`NFL card test "${email.subject}": HTTP ${res.status}`);
      if (!res.ok) process.exitCode = 1;
      await new Promise(r => setTimeout(r, 600));
    }
    return;
  }

  if (fs.existsSync(LOG)) { console.log(`NFL card for ${DATE} already sent (${path.relative(ROOT, LOG)}).`); return; }
  const first = kickoffDate(DATE, games[0].kickoff);
  if (Date.now() >= first.getTime()) { console.log(`NFL card: first kickoff (${games[0].kickoff} ET) has passed, not sending.`); return; }
  if (!RESEND_API_KEY || !EMAIL_FROM) { console.log("NFL card: RESEND_API_KEY or EMAIL_FROM not set, skipped."); return; }

  const { getList, personalize } = require("./lib/subscribers");
  const members = [...new Set(await getList("member-email"))];
  const free = [...new Set(await getList("free-preview"))].filter(e => !members.includes(e));
  if (!members.length && !free.length) { console.log("NFL card: no recipients yet."); return; }
  let sent = 0, failed = 0;
  for (const [addr, email] of [...members.map(a => [a, memberEmail]), ...free.map(a => [a, freeEmail])]) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(personalize({ from: EMAIL_FROM, to: [addr], reply_to: EMAIL_REPLY_TO || undefined,
                             subject: email.subject, html: email.html, text: email.text }))
    });
    res.ok ? sent++ : (failed++, console.warn(`  send failed: HTTP ${res.status}`));
    await new Promise(r => setTimeout(r, 600));   // Resend rate limit
  }
  // Owner copies (Lynold, 2026-12-08: "We will need to receive the preview that our members are getting"):
  // the member brief and the free card, exactly as sent, to the AUDIT_EMAIL secret. Not counted in the log.
// Owner copies stopped (Lynold, 2026-12-25): he is on the member and free lists and already gets both.
  const owner = process.env.OWNER_COPIES === "on" ? (process.env.AUDIT_EMAIL || "").trim() : "";
  if (owner) {
    for (const [label, email] of [["what members got", memberEmail], ["what the free list got", freeEmail]]) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: EMAIL_FROM, to: [owner], reply_to: EMAIL_REPLY_TO || undefined,
                               subject: `Owner copy, ${label}: ${email.subject}`, html: email.html, text: email.text })
      });
      console.log(`  owner copy (${label}): HTTP ${res.status}`);
      await new Promise(r => setTimeout(r, 600));
    }
  }
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.writeFileSync(LOG, JSON.stringify({ date: DATE, sent_at: new Date().toISOString(), games: games.length,
    members: members.length, free: free.length, sent, failed }, null, 2) + "\n");
  console.log(`NFL card ${DATE}: sent ${sent} (${members.length} members, ${free.length} free), failed ${failed}.`);
}

main().catch(e => { console.error("NFL card email error:", e.message); process.exit(0); });
