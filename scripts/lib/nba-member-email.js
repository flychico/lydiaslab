/**
 * Leo NBA member emails (HO-0061, launch plan day 6). Members only.
 *
 *   brief(card, { record })        -> { subject, html, text, picks }
 *     Before the slate. Per game: Leo's call (Leo Pick or no call, with the
 *     reason), Leo's spread beside DraftKings and the gap, the reasoning in
 *     plain words, and the inputs as Leo read them (team ratings, home court,
 *     rest and back to backs, players counted out or day to day, the line and
 *     price at read time). card = data/nba/picks-<date>.json.
 *
 *   review(day, { season })         -> { subject, html, text, misses }
 *     The morning after. Every miss with its reason label and one sentence of
 *     evidence, the upsets, and what Leo got right. day = one entry of
 *     data/nba/results-days.json (the same labels as /nba/results/, built by
 *     scripts/lib/nba-misses.js).
 *
 * Leo Picks are the only call; leans ended (HO-0056) and never appear here.
 * Nicknames in all visible text. No dashes, no exclamation marks, never a
 * promise of a winning record, never an instruction to bet. Footer is the
 * shared email-theme footer, unchanged, so personalize() can swap in the
 * reader's unsubscribe link.
 */
const fs = require("fs");
const path = require("path");
const E = require("./email-theme");
const { T, SANS, SITE, esc, tbl } = E;
const URLS = require("./nba-urls");
const NW = require("./nba-why");
const PK = require("./nba-picks");
const SW = require("./nba-swing");   // "Depends on <player>" line (HO-0097)
const ROOT = path.join(__dirname, "..", "..");

function readJsonSafe(rel) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8")); } catch (e) { return null; }
}

const N = c => URLS.nick(c);
const the = c => "the " + N(c);
const pct = p => p == null ? "-" : Math.round(p * 100) + "%";
const pct1 = p => Math.round(p * 100) === 50 ? (p * 100).toFixed(1) + "%" : pct(p);
const f1 = v => (Math.round(Math.abs(v) * 10) / 10).toFixed(1);
const sgn1 = v => (v > 0 ? "+" : v < 0 ? "-" : "") + f1(v);
const money = v => v == null ? "no price" : PK.fmtPrice(+v);
const units = u => (u > 0 ? "+" : u < 0 ? "-" : "") + Math.abs(u).toFixed(2) + " units";
const tip = iso => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
const niceDate = d => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const pageUrl = g => SITE + (g.url || URLS.gamePath(g));
const fav = (g, homeSpread) => NW.favLine(g, homeSpread, N);
const P = (s, style = "") => `<p style="margin:0 0 8px;font-family:${SANS};font-size:15px;line-height:1.55;color:${T.text};${style}">${s}</p>`;
const label = s => `<div style="font-family:${SANS};font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:${T.dim};margin:14px 0 6px">${s}</div>`;
const ul = items => `<ul style="margin:0 0 4px;padding-left:18px">${items.map(i => `<li style="font-family:${SANS};font-size:14px;line-height:1.55;color:${T.text};margin:0 0 5px">${i}</li>`).join("")}</ul>`;
const plain = s => String(s).replace(/<[^>]+>/g, "").replace(/&rsquo;/g, "'").replace(/&middot;/g, "·").replace(/&amp;/g, "&").replace(/&mdash;/g, "-");

const MKT_LABEL = { pts: "PTS", reb: "REB", ast: "AST", pra: "PRA" };
function fmtNbaProp(c) {
  const side = String(c.side || "").toLowerCase() === "under" ? "Under" : "Over";
  const mkt = MKT_LABEL[String(c.market || "").toLowerCase()] || String(c.market || "").toUpperCase();
  const gapStr = c.gap != null ? `${c.gap > 0 ? "+" : ""}${Number(c.gap).toFixed(1)} gap` : "";
  return `${c.player} (${N(c.team)}): ${side} ${c.line} ${mkt} (${money(c.price)}), Leo ${Number(c.proj).toFixed(1)}${gapStr ? ` (${gapStr})` : ""}`;
}

function nbaSlateExtras(date) {
  const propDoc = readJsonSafe(`data/nba/prop-picks/${date}.json`);
  const fadeDoc = readJsonSafe(`data/nba/juice-fade/${date}.json`);
  const refDoc = readJsonSafe("data/nba/referees.json");
  const refByGame = new Map();
  if (refDoc && refDoc.today && refDoc.today.date === date && Array.isArray(refDoc.today.games)) {
    for (const rg of refDoc.today.games) refByGame.set(String(rg.game_id), rg);
  }
  return {
    propCalls: (propDoc && propDoc.calls) || [],
    fadeCalls: (fadeDoc && fadeDoc.calls) || [],
    refByGame
  };
}

function nbaRefLine(rg, g) {
  if (!rg || !rg.crew_chief) return "";
  const st = rg.chief_stats || {};
  const crewTxt = Array.isArray(rg.crew) && rg.crew.length ? rg.crew.join(", ") : rg.crew_chief;
  const atsLean = st.lean === "home" ? `Ref favors Home team (${N(g.home)})`
    : st.lean === "away" ? `Ref favors Away team (${N(g.away)})` : "Neutral ATS";
  const ouLean = st.ou_lean === "over" ? "Over lean" : st.ou_lean === "under" ? "Under lean" : "Neutral O/U";
  const stats = [
    st.home_ats ? `Home ATS ${st.home_ats}` : "",
    st.over_under ? `O/U ${st.over_under}` : "",
    st.avg_fouls != null ? `${Number(st.avg_fouls).toFixed(1)} fouls/g` : ""
  ].filter(Boolean).join(", ");
  return `Crew chief ${rg.crew_chief} (${crewTxt}): ${atsLean}, ${ouLean}${stats ? ` (${stats})` : ""}.`;
}

/** "15 of 50 graded" while under 50 graded. */
function recordLine(r) {
  if (!r || !r.n) return "No Leo Picks graded yet.";
  const won = r.won ?? r.w, lost = r.lost ?? r.l, push = r.push ?? r.p ?? 0;
  return `${won}-${lost}${push ? "-" + push : ""}, ${units(+r.units)} this season` + (r.n < 50 ? ` (${r.n} of 50 graded)` : ` (${r.n} graded)`);
}

/* ---------------- member brief ---------------- */

/** Plain words for each part of Leo's margin, biggest first, nicknames. */
function reasons(g) {
  const L = g.leo, parts = L.parts || {}, H = g.home, A = g.away;
  const side = v => v > 0 ? H : A, out = [];
  const add = (v, text) => { if (Math.abs(v) >= 0.05) out.push({ v: Math.abs(v), text }); };
  if (parts.ratings != null) add(parts.ratings, `Team strength: worth ${f1(parts.ratings)} points to the ${N(side(parts.ratings))}, from injury- and luck-adjusted results.`);
  if (parts.active_lineup) add(parts.active_lineup, `Active lineup BPM: worth ${f1(parts.active_lineup)} points to the ${N(side(parts.active_lineup))}.`);
  if (parts.home_court != null) add(parts.home_court, g.neutral ? "Neutral court." : `Home court: worth ${f1(parts.home_court)} points to the ${N(H)}.`);
  if (parts.back_to_back) add(parts.back_to_back, `Back to back: the ${N(side(-parts.back_to_back))} played last night, ${f1(parts.back_to_back)} points toward the ${N(side(parts.back_to_back))}.`);
  if (parts.workload) add(parts.workload, `4-day workload: ${f1(parts.workload)} points toward the ${N(side(parts.workload))}.`);
  if (parts.jet_lag) add(parts.jet_lag, `Timezone travel: ${f1(parts.jet_lag)} points toward the ${N(side(parts.jet_lag))}.`);
  if (parts.rest) add(parts.rest, `Rest: ${f1(parts.rest)} points toward the ${N(side(parts.rest))} for the extra days off.`);
  if (parts.rebounding) add(parts.rebounding, `Offensive glass: ${f1(parts.rebounding)} points toward the ${N(side(parts.rebounding))}.`);
  if (parts.free_throws) add(parts.free_throws, `Free-throw rate: ${f1(parts.free_throws)} points toward the ${N(side(parts.free_throws))}.`);
  if (parts.missing_players) add(parts.missing_players, `Injuries: the ${N(side(-parts.missing_players))} are missing more, ${f1(parts.missing_players)} points toward the ${N(side(parts.missing_players))}.`);
  return out.sort((a, b) => b.v - a.v).map(x => x.text);
}

function playersLine(g, s) {
  const list = ((g.leo.missing || {})[s]) || [];
  if (!list.length) return `${N(g[s])}: nobody Leo counts is out.`;
  return `${N(g[s])}: ` + list.map(p => `${p.name} (${p.weight >= 1 ? "out" : "day to day, 40% counted"}, ${p.mpg} min a game, worth ${p.value * p.weight < 0.05 ? "under 0.1" : f1(p.value * p.weight)})`).join("; ") + ".";
}

function inputs(g, readAt, refLine) {
  const L = g.leo, mk = g.market || {}, H = g.home, A = g.away, r = L.rating || {}, rest = L.rest || {}, b2b = L.back_to_back || {};
  const restTxt = s => b2b[s] ? "on a back to back" : rest[s] != null ? `${rest[s]} day${rest[s] === 1 ? "" : "s"} since the last game` : "rest not known";
  return [
    `Team ratings (points better or worse than an average team): ${N(A)} ${sgn1(r.away || 0)}, ${N(H)} ${sgn1(r.home || 0)}.`,
    `Rest & travel: ${N(A)} ${restTxt("away")}; ${N(H)} ${restTxt("home")}.`,
    `Players counted: ${playersLine(g, "away")} ${playersLine(g, "home")}`,
    ...(refLine ? [refLine] : []),
    mk.home_spread == null ? "Market line: none posted at Leo's read."
      : `Market at Leo's read (${readAt}): ${fav(g, mk.home_spread)}, moneyline ${N(A)} ${money(mk.away_ml)} and ${N(H)} ${money(mk.home_ml)}.`
  ];
}

function callText(g) {
  const pt = PK.pickText(g), cb = PK.callBox(g), pk = g.leo.pick;
  const minP = PK.pickProbFor ? PK.pickProbFor(g.date) : PK.PICK_P;
  const barPct = Math.round(minP * 100);
  const lim = PK.priceLimitFor ? PK.priceLimitFor(g.date) : PK.PRICE_LIMIT;
  if (pt && pt.ok) return { on: true, head: `Leo Pick: ${N(pk.team)} ${money(pk.price)}`, why: `Leo gives the ${N(pk.team)} ${pct(pk.p)} to win, and the price is better than ${lim}.` };
  const t = pk ? N(pk.team) : null;
  let why = `Neither team reaches ${barPct}% with Leo.`;
  if (pk && pk.held) why = `Leo has the ${t} at ${pct(pk.p)}, but it rests on ${pk.why.replace(/^(waiting on|too close to call: rested on) /, "")}. Too close to call, so no Leo Pick on this game.`;
  else if (pk && pk.monday) why = `Leo has the ${t} at ${pct(pk.p)}. Leo makes no picks on Mondays.`;
  else if (pk && (pk.under || pk.p < minP)) why = `Leo has the ${t} at ${(pk.p * 100).toFixed(1)}%, under the ${barPct}% bar.`;
  else if (cb && cb.value === "Early read") why = "Early read: moneyline Leo Picks are set after the 5pm ET injury report.";
  else if (pk && pk.price == null) why = "There is no moneyline yet.";
  else if (pk) why = `Leo has the ${t} at ${pct(pk.p)}, but the price is ${money(pk.price)}, past ${lim}.`;
  return { on: false, head: "No ML call", why, sub: cb.sub };
}

function shortDrivers(g) {
  const parts = (g.leo && g.leo.parts) || {}, H = g.home, A = g.away;
  const side = v => N(v > 0 ? H : A);
  const map = [
    ["ratings", v => `${side(v)} strength (+${f1(v)})`],
    ["active_lineup", v => `${side(v)} lineup (+${f1(v)})`],
    ["missing_players", v => `injuries (+${f1(v)} ${side(v)})`],
    ["home_court", v => `${N(H)} home (+${f1(v)})`],
    ["back_to_back", v => `B2B (+${f1(v)} ${side(v)})`],
    ["jet_lag", v => `travel (+${f1(v)} ${side(v)})`]
  ];
  return map
    .filter(([k]) => Math.abs(parts[k] || 0) >= 0.6)
    .sort((a, b) => Math.abs(parts[b[0]]) - Math.abs(parts[a[0]]))
    .slice(0, 3)
    .map(([k, fn]) => fn(parts[k]))
    .join(", ");
}

function shortOuts(g) {
  const pick = s => (((g.leo && g.leo.missing) || {})[s] || [])
    .filter(p => p.weight >= 1 && p.value >= 1.5)
    .slice(0, 2)
    .map(p => p.name);
  const a = pick("away"), h = pick("home");
  return [a.length ? `${N(g.away)}: ${a.join(", ")}` : "", h.length ? `${N(g.home)}: ${h.join(", ")}` : ""].filter(Boolean).join("; ");
}

function compactGameBlock(g, extras) {
  const L = g.leo, mk = g.market || {}, C = callText(g);
  const gProps = (extras.propCalls || []).filter(c => String(c.game_id) === String(g.game_id));
  const gFades = (extras.fadeCalls || []).filter(c => String(c.game_id) === String(g.game_id));
  const rg = extras.refByGame && extras.refByGame.get(String(g.game_id));
  const refLine = nbaRefLine(rg, g);
  const totalGameCalls = (C.on ? 1 : 0) + gProps.length;
  const LS = NW.leoLine(g);
  const spreadTxt = `Leo: ${N(L.p_home >= 0.5 ? g.home : g.away)} ${pct1(Math.max(L.p_home, L.p_away))} (${LS == null ? "n/a" : fav(g, LS)}), Line: ${mk.home_spread == null ? "none" : fav(g, mk.home_spread)}`;
  const drivers = shortDrivers(g);
  const outs = shortOuts(g);
  const href = pageUrl(g);
  const callBits = [
    ...(C.on ? [C.head] : []),
    ...gProps.map(c => `Prop: ${fmtNbaProp(c)}`),
    ...gFades.map(c => `Fade: ${fmtNbaProp(c)}`)
  ];
  const html = `<div style="border-top:1px solid ${T.border};padding:10px 0">` +
    `<div style="font-family:${SANS};font-size:14px;font-weight:800;color:${T.text}"><a href="${href}" style="color:${T.navy};text-decoration:none">${esc(N(g.away))} at ${esc(N(g.home))}</a> <span style="font-weight:600;color:${T.dim};font-size:12px">&middot; ${esc(tip(g.tip_utc))}</span></div>` +
    (callBits.length ? `<div style="font-family:${SANS};font-size:13px;font-weight:800;color:${T.good};margin-top:4px">${callBits.map(esc).join("<br>")}</div>` : "") +
    `<div style="font-family:${SANS};font-size:13px;color:${T.text};margin-top:4px">${esc(spreadTxt)}</div>` +
    (drivers || outs ? `<div style="font-family:${SANS};font-size:12px;color:${T.dim};margin-top:3px">${drivers ? `<b>Why:</b> ${esc(drivers)}.` : ""}${outs ? ` <b>Key out:</b> ${esc(outs)}.` : ""}</div>` : "") +
    (refLine ? `<div style="font-family:${SANS};font-size:12px;color:${T.dim};margin-top:3px"><b>Ref:</b> ${esc(refLine)} <a href="${href}" style="color:${T.navy};font-weight:700;text-decoration:none">Full breakdown &rarr;</a></div>` : `<div style="font-family:${SANS};font-size:12px;margin-top:3px"><a href="${href}" style="color:${T.navy};font-weight:700;text-decoration:none">Full breakdown &rarr;</a></div>`) +
    `</div>`;
  const text = [
    `${N(g.away)} at ${N(g.home)} (${tip(g.tip_utc)})`,
    ...callBits.map(b => `  CALL: ${b}`),
    `  ${spreadTxt}`,
    ...(drivers || outs ? [`  ${drivers ? `Why: ${drivers}.` : ""}${outs ? ` Key out: ${outs}.` : ""}`.trim()] : []),
    ...(refLine ? [`  Ref: ${refLine}`] : []),
    `  ${href}`
  ].join("\n");
  return { html, text, totalGameCalls, g, rg, LS };
}

function nbaRestTable(items) {
  if (!items.length) return { html: "", text: [] };
  const th = t => `<td style="font-family:${SANS};font-size:10px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:${T.dim};padding:4px 4px 6px">${t}</td>`;
  const rows = items.map(({ g, rg, LS }) => {
    const L = g.leo, mk = g.market || {}, href = pageUrl(g);
    const leoTxt = `${N(L.p_home >= 0.5 ? g.home : g.away)} ${pct(Math.max(L.p_home, L.p_away))} (${LS == null ? "n/a" : fav(g, LS)})`;
    const lnTxt = mk.home_spread == null ? "none" : fav(g, mk.home_spread);
    const st = (rg && rg.chief_stats) || {};
    const rfTxt = rg && rg.crew_chief
      ? `${rg.crew_chief}${st.ou_lean === "over" ? " (Over)" : st.ou_lean === "under" ? " (Under)" : st.lean === "home" ? ` (${N(g.home)})` : st.lean === "away" ? ` (${N(g.away)})` : ""}`
      : "TBD";
    return `<tr><td style="font-family:${SANS};font-size:12px;padding:6px 4px;border-top:1px solid ${T.border}"><a href="${href}" style="color:${T.navy};font-weight:700;text-decoration:none">${esc(N(g.away))} @ ${esc(N(g.home))}</a><br><span style="color:${T.dim};font-size:11px">${esc(tip(g.tip_utc))}</span></td>` +
      `<td style="font-family:${SANS};font-size:12px;padding:6px 4px;border-top:1px solid ${T.border};color:${T.text}">${esc(leoTxt)}</td>` +
      `<td style="font-family:${SANS};font-size:12px;padding:6px 4px;border-top:1px solid ${T.border};color:${T.dim}">${esc(lnTxt)}</td>` +
      `<td style="font-family:${SANS};font-size:11px;padding:6px 4px;border-top:1px solid ${T.border};color:${T.dim}">${esc(rfTxt)}</td></tr>`;
  }).join("");
  return {
    html: E.panel("Other games tonight (no official calls)", tbl(`<tr>${th("Game")}${th("Leo")}${th("Line")}${th("Crew Chief")}</tr>${rows}`)),
    text: ["OTHER GAMES TONIGHT (NO OFFICIAL CALLS)", ...items.map(({ g, rg, LS }) => {
      const L = g.leo, mk = g.market || {};
      return `- ${N(g.away)} @ ${N(g.home)} (${tip(g.tip_utc)}): Leo ${N(L.p_home >= 0.5 ? g.home : g.away)} ${pct(Math.max(L.p_home, L.p_away))} (${LS == null ? "n/a" : fav(g, LS)}), Line ${mk.home_spread == null ? "none" : fav(g, mk.home_spread)}${rg && rg.crew_chief ? `, Ref ${rg.crew_chief}` : ""}`;
    })]
  };
}

function brief(doc, { record } = {}) {
  const date = doc.date, nice = niceDate(date);
  const readAt = doc.generated_at ? new Date(doc.generated_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : "the last read";
  const games = (doc.games || []).filter(g => g.leo && g.state !== "post");
  const extras = nbaSlateExtras(date);
  const isPick = g => { const t = PK.pickText(g); return !!(t && t.ok); };
  const hasProp = g => extras.propCalls.some(c => String(c.game_id) === String(g.game_id));
  games.sort((a, b) => (isPick(b) - isPick(a)) || (hasProp(b) - hasProp(a)) || a.tip_utc.localeCompare(b.tip_utc));
  const picks = games.filter(isPick), pickList = picks.map(g => `${N(g.leo.pick.team)} ${money(g.leo.pick.price)}`);
  const nProps = extras.propCalls.length;
  const totalCalls = picks.length + nProps;
  const allBlocks = games.map(g => compactGameBlock(g, extras));
  const featured = games.length <= 3 ? allBlocks : allBlocks.filter(b => b.totalGameCalls > 0);
  const rest = games.length <= 3 ? [] : allBlocks.filter(b => b.totalGameCalls === 0);
  const RT = nbaRestTable(rest);

  const callSummary = totalCalls ? `${totalCalls} official call${totalCalls === 1 ? "" : "s"} (${picks.length} ML, ${nProps} prop${nProps === 1 ? "" : "s"})` : "no official calls";
  const subject = `Leo NBA Member Brief, ${nice}: ${callSummary}`;
  const rec = recordLine(record);

  const callListHtml = [
    ...picks.map(g => `<b style="color:${T.good}">ML Pick: ${esc(N(g.leo.pick.team))} ${esc(money(g.leo.pick.price))}</b> (${esc(N(g.away))} at ${esc(N(g.home))}, Leo ${pct(g.leo.pick.p)})`),
    ...extras.propCalls.map(c => `<b style="color:${T.good}">Prop: ${esc(fmtNbaProp(c))}</b>`),
    ...(!picks.length ? [`<span style="color:${T.dim}">No moneyline Leo Picks (65%+ win chance, -230 to -115, +7% edge cap + guardrails).</span>`] : []),
    ...extras.fadeCalls.map(c => `<b>Heavy-Juice Fade (separate):</b> ${esc(fmtNbaProp(c))}`)
  ];

  const body = [
    E.header("NBA members"),
    E.hero({ eyebrow: `Leo NBA Member Brief &middot; ${esc(nice)}`,
      title: `${totalCalls} official call${totalCalls === 1 ? "" : "s"} across ${games.length} game${games.length === 1 ? "" : "s"}`,
      subtitle: `${esc(callSummary)} &middot; Read at ${esc(readAt)}` }),
    E.panel("Tonight&rsquo;s official calls",
      ul(callListHtml) +
      P(`Boards: <a href="${SITE}/nba/scoreboard/" style="color:${T.navy};font-weight:700;text-decoration:none">Scoreboard</a> &middot; <a href="${SITE}/nba/tools/player-props/" style="color:${T.navy};font-weight:700;text-decoration:none">Player Props</a> &middot; <a href="${SITE}/nba/referees/" style="color:${T.navy};font-weight:700;text-decoration:none">NBA Referees</a>`, `color:${T.dim};font-size:12px;margin:6px 0 0`)),
    featured.length ? E.panel(games.length <= 3 ? "Game brief &amp; referee crews" : "Games with official calls",
      featured.map(b => b.html).join("").replace(/^<div style="border-top:[^"]*"/, '<div style="padding:2px 0 8px"')) : "",
    RT.html,
    `<div style="font-family:${SANS};font-size:12px;color:${T.dim};padding:4px 4px 12px">Leo ML Picks so far: ${esc(rec)} &middot; <a href="${SITE}/nba/results/" style="color:${T.navy};font-weight:700;text-decoration:none">Full record &rarr;</a></div>`,
    E.footer({ links: [[`${SITE}/nba/scoreboard/`, "Live scores"], [`${SITE}/nba/results/`, "Leo&rsquo;s record"], [`${SITE}/nba/referees/`, "NBA referees"]],
      note: "Numbers are frozen at tip and graded on the site, wins and losses alike." })
  ].filter(Boolean).join("\n");

  const html = E.shell({ title: subject, preheader: `${callSummary} across ${games.length} games, plus referee crews.`, body });
  const text = [
    `Leo NBA Member Brief, ${nice}`,
    `Official calls: ${callSummary} · Read at ${readAt}`,
    "",
    "TONIGHT'S OFFICIAL CALLS",
    ...(picks.length ? picks.map(g => `- ML Pick: ${N(g.leo.pick.team)} ${money(g.leo.pick.price)} (${N(g.away)} at ${N(g.home)}, Leo ${pct(g.leo.pick.p)})`) : ["- No moneyline Leo Picks tonight."]),
    ...extras.propCalls.map(c => `- Prop: ${fmtNbaProp(c)}`),
    ...extras.fadeCalls.map(c => `- Heavy-Juice Fade (separate): ${fmtNbaProp(c)}`),
    "",
    ...(featured.length ? ["GAMES WITH OFFICIAL CALLS", ...featured.map(b => b.text), ""] : []),
    ...RT.text,
    "",
    `Leo ML Picks so far: ${rec}. Full record: ${SITE}/nba/results/`,
    "Analysis only, not betting advice. 21+. 1-800-MY-RESET.",
    ...((process.env.EMAIL_POSTAL_ADDRESS || "").trim() ? [(process.env.EMAIL_POSTAL_ADDRESS || "").trim()] : []),
    'Reply "unsubscribe" to stop these.'
  ].join("\n");
  return { subject, html, text, picks: pickList };
}

/* ---------------- morning-after review ---------------- */

const KIND = { pick_lost: "Leo Pick lost", wrong_winner: "wrong winner", margin: "margin off by 10 or more" };
function finalWords(g) {
  const hw = g.hs > g.as, w = hw ? g.home : g.away, l = hw ? g.away : g.home;
  return `The ${N(w)} beat ${the(l)} ${Math.max(g.hs, g.as)} to ${Math.min(g.hs, g.as)}${g.ot ? " in overtime" : ""}`;
}
function leoRead(g) {
  const f = g.p_home >= .5 ? g.home : g.away, p = Math.max(g.p_home, 1 - g.p_home), by = Math.abs(g.leo_spread);
  return `Leo had ${the(f)} (${pct1(p)})${by ? `, by ${by}` : ", close to even"}`;
}
const dkRead = g => g.mkt_spread == null ? "No DraftKings line was saved" : g.mkt_spread === 0 ? "DraftKings had a pick'em" : `DraftKings had ${the(g.mkt_spread < 0 ? g.home : g.away)} by ${Math.abs(g.mkt_spread)}`;
// emailed: { team code: price in that night's card email } from data/email-log/nba-card-<date>.json (null when unknown).
const pickWords = (p, emailed) => {
  const e = emailed ? emailed[p.team] : undefined;
  const price = emailed == null || e === p.price ? money(p.price)
    : e == null ? `${money(p.price)} (became a Leo Pick after the card email)`
    : `${money(p.price)} (the card email showed ${money(e)})`;
  return `Leo Pick ${N(p.team)} ${price}: ${p.result === "win" ? "won" : p.result === "loss" ? "lost" : "push"}, ${units(p.units)}`;
};
/** Prices in the card email, from its log's picks ("Grizzlies -125" or "MEM -125"). */
function emailedPrices(log, games) {
  if (!log || !Array.isArray(log.picks)) return null;
  const out = {};
  for (const s of log.picks) {
    const m = String(s).match(/^(.*\S)\s+([+-]\d+)$/); if (!m) continue;
    const g = games.find(x => [x.home, x.away].some(c => c === m[1] || N(c) === m[1]));
    if (g) out[[g.home, g.away].find(c => c === m[1] || N(c) === m[1])] = +m[2];
  }
  return out;
}

function review(day, { season, emailLog } = {}) {
  const date = day.date, nice = niceDate(date), games = day.games || [], emailed = emailedPrices(emailLog, games);
  const misses = games.filter(g => g.miss), ups = games.filter(g => g.upset), wins = games.filter(g => g.pick && g.pick.result === "win");
  const right = games.filter(g => g.leo_right).length, c = day.calls || { n: 0 };
  const night = c.n ? `${c.w}-${c.l}${c.p ? "-" + c.p : ""}, ${units(c.units)}` : "no Leo Picks";
  const subject = `Leo NBA review, ${nice}: picks ${night}, ${misses.length} miss${misses.length === 1 ? "" : "es"} explained`;
  const missItems = misses.map(g => ({
    head: `${N(g.away)} at ${N(g.home)}: ${g.miss.label}`,
    body: `${finalWords(g)}. ${leoRead(g)}. ${dkRead(g)}. Counted as a miss for: ${g.miss.kinds.map(k => KIND[k] || k).join(", ")}.${g.pick ? " " + pickWords(g.pick, emailed) + "." : ""}`,
    why: g.miss.evidence, url: SITE + g.url
  }));
  const upItems = ups.map(g => `${finalWords(g)}. DraftKings gave ${the(g.upset.fav)} ${pct(g.upset.fav_prob_market)}. Leo gave ${the(g.upset.winner)} ${pct(g.upset.leo_prob_winner)}, so Leo ${g.upset.leo_saw_it ? "saw it" : "missed it"}.`);
  const winItems = wins.map(g => `${pickWords(g.pick, emailed)}. ${finalWords(g)}.`);
  const S = season || {};
  const body = [
    E.header("NBA members"),
    E.hero({ eyebrow: `Morning review &middot; ${esc(nice)}`, title: `${games.length} game${games.length === 1 ? "" : "s"} graded`,
      subtitle: `Every miss from last night with the reason the data gives, the upsets, and what Leo got right. The same labels as the results page.` }),
    E.tiles([
      { label: "Leo Picks last night", value: c.n ? `${c.w}-${c.l}${c.p ? "-" + c.p : ""}` : "None", sub: c.n ? esc(units(c.units)) : "no team qualified" },
      { label: "Winners right", value: `${right} of ${games.length}`, sub: "the team Leo favored won" },
      { label: "Misses", value: misses.length, sub: "each with one reason" },
      { label: "Leo Picks so far", value: S.picks && S.picks.n ? `${S.picks.w}-${S.picks.l}` : "0-0", sub: S.picks && S.picks.n ? esc(units(S.picks.units) + (S.picks.n < 50 ? `, ${S.picks.n} of 50 graded` : "")) : "&nbsp;" }
    ]),
    E.panel("What Leo missed and why", misses.length ? missItems.map(m =>
      `<div style="border-top:1px solid ${T.border};padding-top:10px;margin-top:10px">${P(`<b><a href="${m.url}" style="color:${T.navy};text-decoration:none">${esc(m.head)}</a></b>`, "margin-bottom:4px")}${P(esc(m.body))}${P(esc(m.why), `color:${T.dim};font-size:14px`)}</div>`).join("").replace(/^<div style="border-top:[^"]*"/, '<div style="padding-top:2px"')
      : P("No misses. Every winner right, no Leo Pick lost, and no margin off by 10 or more.", `color:${T.dim};margin:0`)),
    E.panel("Upsets", upItems.length ? ul(upItems.map(esc)) : P("No upsets. Every DraftKings favorite won.", `color:${T.dim};margin:0`)),
    E.panel("What Leo got right", (winItems.length ? ul(winItems.map(esc)) : P(c.n ? "No Leo Pick won." : "No Leo Picks last night.", `color:${T.dim};margin:0 0 6px`))
      + P(`Leo had the winner in ${right} of ${games.length} games.`, `color:${T.dim};margin:0`)),
    E.footer({ links: [[`${SITE}/nba/results/`, "The full results page"], [`${SITE}/nba/scoreboard/`, "Tonight&rsquo;s games"]],
      note: "You get this as a Leo member. Leo Picks are graded at the price locked when Leo first made the pick, the same price the card email showed. Miss reasons come from the box score, the injury report Leo read and how the DraftKings line moved." })
  ].join("\n");
  const html = E.shell({ title: subject, preheader: `Leo Picks ${night}. ${misses.length} misses, ${ups.length} upsets.`, body });
  const text = [`Leo NBA review, ${nice}`, `Leo Picks last night: ${night}. Winners right: ${right} of ${games.length}. Leo Picks so far: ${recordLine(S.picks && { ...S.picks })}.`, "",
    "WHAT LEO MISSED AND WHY", ...(misses.length ? missItems.flatMap(m => [m.head, "  " + m.body, "  " + m.why, "  " + m.url, ""]) : ["No misses.", ""]),
    "UPSETS", ...(upItems.length ? upItems.map(u => "- " + u) : ["No upsets."]), "",
    "WHAT LEO GOT RIGHT", ...(winItems.length ? winItems.map(w => "- " + w) : ["No winning Leo Pick."]), `Leo had the winner in ${right} of ${games.length} games.`, "",
    `Full results: ${SITE}/nba/results/`, "Analysis only, not betting advice. 21+. 1-800-MY-RESET.",
    ...((process.env.EMAIL_POSTAL_ADDRESS || "").trim() ? [(process.env.EMAIL_POSTAL_ADDRESS || "").trim()] : []), 'Reply "unsubscribe" to stop these.'].join("\n");
  return { subject, html, text: plain(text), misses: misses.length };
}

/**
 * Summary for the free NBA card: exact member prop/ref counts plus 1 unlocked
 * Member Brief game breakdown (Why, Key out, Ref crew — without leaking paid prop picks).
 */
function freePreviewSample(doc) {
  const date = doc && doc.date;
  const games = ((doc && doc.games) || []).filter(g => g.leo && g.state !== "post");
  if (!date || !games.length) return { propCount: 0, refCount: 0, sample: null };
  const extras = nbaSlateExtras(date);
  const propCount = extras.propCalls.length;
  const refCount = extras.refByGame.size;
  const pickGame = games.find(g => extras.propCalls.some(c => String(c.game_id) === String(g.game_id)))
    || games.find(g => extras.refByGame.has(String(g.game_id)))
    || games[0];
  const L = pickGame.leo, mk = pickGame.market || {}, LS = NW.leoLine(pickGame);
  const rg = extras.refByGame.get(String(pickGame.game_id));
  const refLine = nbaRefLine(rg, pickGame);
  const drivers = shortDrivers(pickGame);
  const outs = shortOuts(pickGame);
  const href = pageUrl(pickGame);
  const spreadTxt = `Leo: ${N(L.p_home >= 0.5 ? pickGame.home : pickGame.away)} ${pct1(Math.max(L.p_home, L.p_away))} (${LS == null ? "n/a" : fav(pickGame, LS)}), Line: ${mk.home_spread == null ? "none" : fav(pickGame, mk.home_spread)}`;
  const gProps = extras.propCalls.filter(c => String(c.game_id) === String(pickGame.game_id));
  const lockedNote = gProps.length
    ? `${gProps.length} official player prop call${gProps.length === 1 ? "" : "s"} in this game (members only)`
    : "";
  const html = `<div style="padding:2px 0">` +
    `<div style="font-family:${SANS};font-size:15px;font-weight:800;color:${T.text}"><a href="${href}" style="color:${T.navy};text-decoration:none">${esc(N(pickGame.away))} at ${esc(N(pickGame.home))}</a> <span style="font-weight:600;color:${T.dim};font-size:12px">&middot; ${esc(tip(pickGame.tip_utc))}</span></div>` +
    `<div style="font-family:${SANS};font-size:13px;color:${T.text};margin-top:5px">${esc(spreadTxt)}</div>` +
    (drivers || outs ? `<div style="font-family:${SANS};font-size:13px;color:${T.dim};margin-top:4px;line-height:1.5">${drivers ? `<b>Why:</b> ${esc(drivers)}.` : ""}${outs ? ` <b>Key out:</b> ${esc(outs)}.` : ""}</div>` : "") +
    (refLine ? `<div style="font-family:${SANS};font-size:13px;color:${T.dim};margin-top:4px;line-height:1.5"><b>Ref:</b> ${esc(refLine)}</div>` : "") +
    (lockedNote ? `<div style="font-family:${SANS};font-size:12px;font-weight:700;color:${T.goldDeep};margin-top:6px">&#128274; ${esc(lockedNote)}</div>` : "") +
    `</div>`;
  const text = [
    `${N(pickGame.away)} at ${N(pickGame.home)} (${tip(pickGame.tip_utc)})`,
    `  ${spreadTxt}`,
    ...(drivers || outs ? [`  ${drivers ? `Why: ${drivers}.` : ""}${outs ? ` Key out: ${outs}.` : ""}`.trim()] : []),
    ...(refLine ? [`  Ref: ${refLine}`] : []),
    ...(lockedNote ? [`  ${lockedNote}`] : [])
  ].join("\n");
  return { propCount, refCount, sample: { html, text } };
}

module.exports = { brief, review, recordLine, freePreviewSample };
