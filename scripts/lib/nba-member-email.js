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
const GA = require("./nba-game-analysis");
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

function nbaSlateExtras(date, doc) {
  const propDoc = readJsonSafe(`data/nba/prop-picks/${date}.json`);
  let propsFeed = readJsonSafe(`data/nba/props-${date}.json`);
  if (!propsFeed) {
    const todayFeed = readJsonSafe("data/nba/props-today.json");
    if (todayFeed && todayFeed.date === date) propsFeed = todayFeed;
  }
  const playersByGame = new Map();
  for (const pl of ((propsFeed && propsFeed.players) || [])) {
    const gid = String(pl.game_id);
    if (!playersByGame.has(gid)) playersByGame.set(gid, []);
    playersByGame.get(gid).push(pl);
  }
  const gameAnalysis = (propsFeed && propsFeed.game_analysis)
    || (doc && propsFeed ? GA.analyzeSlate(doc, propsFeed.players || []) : {});
  const fadeDoc = null; // Heavy-Juice Fades removed (Lynold, 2026-12-21)
  const refDoc = readJsonSafe("data/nba/referees.json");
  const refByGame = new Map();
  if (refDoc && refDoc.today && refDoc.today.date === date && Array.isArray(refDoc.today.games)) {
    for (const rg of refDoc.today.games) refByGame.set(String(rg.game_id), rg);
  }
  return {
    propCalls: (propDoc && propDoc.calls) || [],
    fadeCalls: (fadeDoc && fadeDoc.calls) || [],
    gameAnalysis,
    playersByGame,
    refByGame
  };
}

function nbaRefLine(rg, g) {
  if (!rg || !rg.crew_chief) return "";
  const st = rg.chief_stats || {};
  const others = Array.isArray(rg.crew) ? rg.crew.filter(n => n && n !== rg.crew_chief) : [];
  const chiefTxt = others.length ? `${rg.crew_chief} (with ${others.join(", ")})` : rg.crew_chief;
  const stats = [
    st.home_ats ? `Home ATS ${st.home_ats}` : "",
    st.over_under ? `O/U ${st.over_under}` : "",
    st.avg_fouls != null ? `${Number(st.avg_fouls).toFixed(1)} fouls/g` : ""
  ].filter(Boolean).join(" · ");
  return stats ? `${chiefTxt} · ${stats}` : chiefTxt;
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
  return `${N(g[s])}: ` + list.map(p => {
    const wt = Math.round((Number(p.weight) || 0) * 100);
    const stLbl = p.weight >= 1 ? "out" : `${String(p.official_status || p.status || "day to day").replace("day-to-day", "day to day")}, ${wt}% counted`;
    return `${p.name} (${stLbl}, ${p.mpg} min a game, worth ${p.value * p.weight < 0.05 ? "under 0.1" : f1(p.value * p.weight)})`;
  }).join("; ") + ".";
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
  else if (pk && pk.why && !/price|under|below/i.test(pk.why)) why = `Leo has the ${t} at ${pct(pk.p)} (${pk.why}). No Leo Pick on this game.`;
  else if (pk && (pk.under || pk.p < minP)) why = `Leo has the ${t} at ${(pk.p * 100).toFixed(1)}%, under the ${barPct}% bar.`;
  else if (cb && cb.value === "Early read") why = "Early read: moneyline Leo Picks are set after the 5pm ET injury report.";
  else if (pk && pk.price == null) why = "There is no moneyline yet.";
  else if (pk && pk.price <= lim) why = `Leo has the ${t} at ${pct(pk.p)}, but the price is ${money(pk.price)}, past ${lim}.`;
  else if (pk) why = `Leo has the ${t} at ${pct(pk.p)} (${pk.why || "did not clear pick filter"}).`;
  return { on: false, head: "No ML call", why, sub: cb ? cb.sub : "" };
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

function propRankScore(c) {
  if (c.edge != null && Number.isFinite(Number(c.edge))) return 1000 + Number(c.edge);
  if (c.lean_score != null && Number.isFinite(Number(c.lean_score))) return 100 + Number(c.lean_score) * 100;
  return Math.abs(Number(c.gap || 0));
}

function sortPropsByStrength(list) {
  return (list || []).slice().sort((a, b) => propRankScore(b) - propRankScore(a));
}

function correlationWarning(gProps) {
  const counts = new Map();
  for (const c of gProps) {
    const key = `${c.team}|${String(c.side || "").toLowerCase()}|${String(c.market || "").toLowerCase()}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const warns = [];
  for (const [k, n] of counts.entries()) {
    if (n >= 3) {
      const [team, side, mkt] = k.split("|");
      const sLabel = side === "under" ? "Under" : "Over";
      const mLabel = MKT_LABEL[mkt] || mkt.toUpperCase();
      warns.push(`${n} ${N(team)} players share ${sLabel} ${mLabel} in this game, so size them together rather than as independent plays.`);
    }
  }
  return warns.join(" ");
}

function propRowHtml(c, showTeam = true, badge = "PROP") {
  const side = String(c.side || "").toLowerCase() === "under" ? "Under" : "Over";
  const mkt = MKT_LABEL[String(c.market || "").toLowerCase()] || String(c.market || "").toUpperCase();
  const gapStr = c.gap != null ? `${c.gap > 0 ? "+" : ""}${Number(c.gap).toFixed(1)}` : "";
  const isFade = badge === "FADE";
  const isBest = badge === "BEST LEAN" || badge === "LEO LEAN";
  const isLean = badge === "LEAN";
  const bBg = isBest ? "#1A2535" : isFade ? "#FBF2D6" : isLean ? "#EDF2F7" : "#E3F2E8";
  const bCol = isBest ? "#E4C878" : isFade ? "#7A5D14" : isLean ? "#334155" : "#1E5634";
  return `<tr>
    <td align="center" style="padding:10px 4px;border-top:1px solid ${T.border};text-align:center">
      <div>
        <span style="display:inline-block;font-family:${SANS};font-size:10px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;padding:2px 6px;border-radius:4px;background:${bBg};color:${bCol};vertical-align:middle;margin-right:6px">${badge}</span>
        <span style="font-family:${SANS};font-size:14px;font-weight:800;color:${T.navy}">${esc(c.player)}</span>${showTeam ? ` <span style="font-family:${SANS};font-size:12px;color:${T.dim}">${esc(N(c.team))}</span>` : ""}
      </div>
      <div style="font-family:${SANS};font-size:13px;color:${T.text};margin-top:3px"><b>${side} ${esc(c.line)} ${esc(mkt)}</b> <span style="color:${T.dim}">(${esc(money(c.price))})</span> &middot; <b style="color:${T.navy}">Leo ${Number(c.proj).toFixed(1)}</b>${gapStr ? ` <span style="font-size:12px;font-weight:700;color:${T.good}">(${esc(gapStr)} gap)</span>` : ""}</div>
    </td>
  </tr>`;
}

function mlRowHtml(g, compact = false) {
  const pk = g.leo.pick;
  return `<tr>
    <td align="center" style="padding:10px 4px;border-top:1px solid ${T.border};text-align:center">
      <div>
        <span style="display:inline-block;font-family:${SANS};font-size:10px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;padding:2px 6px;border-radius:4px;background:#1A2535;color:#E4C878;vertical-align:middle;margin-right:6px">ML PICK</span>
        <span style="font-family:${SANS};font-size:14px;font-weight:800;color:${T.navy}">${esc(N(pk.team))} ${esc(money(pk.price))}</span>
      </div>
      <div style="font-family:${SANS};font-size:12px;color:${T.dim};margin-top:3px">${compact ? "" : `${esc(N(g.away))} at ${esc(N(g.home))} &middot; `}<b style="color:${T.good}">Leo ${pct(pk.p)}</b> win chance</div>
    </td>
  </tr>`;
}

function compactGameBlock(g, extras) {
  const L = g.leo, mk = g.market || {}, C = callText(g);
  const gProps = sortPropsByStrength((extras.propCalls || []).filter(c => String(c.game_id) === String(g.game_id)));
  const gFades = sortPropsByStrength((extras.fadeCalls || []).filter(c => String(c.game_id) === String(g.game_id)));
  const rg = extras.refByGame && extras.refByGame.get(String(g.game_id));
  const refLine = nbaRefLine(rg, g);
  const corrWarn = correlationWarning(gProps);
  const ga = (extras.gameAnalysis && extras.gameAnalysis[String(g.game_id)])
    || GA.analyzeGame(g, (extras.playersByGame && extras.playersByGame.get(String(g.game_id))) || []);
  const sc = (ga && ga.script) || {};
  const inj = (ga && ga.injuries) || {};
  const topProps = (ga && Array.isArray(ga.top_props)) ? ga.top_props : [];
  const traps = (ga && Array.isArray(ga.traps)) ? ga.traps : [];
  const totalGameCalls = (C.on ? 1 : 0) + gProps.length;
  const hasBreakdown = topProps.length > 0 || traps.length > 0;
  const LS = NW.leoLine(g);
  const leoFavTxt = `${N(L.p_home >= 0.5 ? g.home : g.away)} ${pct1(Math.max(L.p_home, L.p_away))}`;
  const leoSpTxt = LS == null ? "n/a" : fav(g, LS);
  const mktSpTxt = mk.home_spread == null ? "Pending" : fav(g, mk.home_spread);
  const mktMlTxt = mk.away_ml != null && mk.home_ml != null ? `${N(g.away)} ${money(mk.away_ml)} · ${N(g.home)} ${money(mk.home_ml)}` : "";
  const spreadTxt = `Leo: ${leoFavTxt} (${leoSpTxt}), Line: ${mktSpTxt}`;
  const drivers = shortDrivers(g);
  const href = pageUrl(g);
  const callBits = [
    ...(C.on ? [C.head] : []),
    ...gProps.map(c => `${c.source === "lean" ? "Lean" : "Prop"}: ${fmtNbaProp(c)}`),
    ...gFades.map(c => `Fade: ${fmtNbaProp(c)}`)
  ];
  const callRows = [
    ...(C.on ? [mlRowHtml(g, true)] : []),
    ...gProps.map(c => propRowHtml(c, false, c.source === "lean" ? "LEAN" : "PROP")),
    ...gFades.map(c => propRowHtml(c, false, "FADE"))
  ].join("");

  const injLines = [
    sc.blowout_note ? `<div style="font-family:${SANS};font-size:12px;font-weight:700;color:#8A5200;margin:0 0 5px">${esc(sc.blowout_note)}</div>` : "",
    inj.away && inj.away.summary ? `<div style="font-family:${SANS};font-size:12px;line-height:1.5;color:${T.text};margin:0 0 4px">${esc(inj.away.summary)}</div>` : "",
    inj.home && inj.home.summary ? `<div style="font-family:${SANS};font-size:12px;line-height:1.5;color:${T.text};margin:0">${esc(inj.home.summary)}</div>` : ""
  ].filter(Boolean).join("");

  const emailProps = topProps.slice(0, 2);
  const topPropsHtml = emailProps.length ? `<div style="margin-top:10px;padding-top:10px;border-top:1px solid #EAE2D3;text-align:left">
    <div style="font-family:${SANS};font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:${T.dim};margin:0 0 6px">Props to watch</div>
    ${emailProps.map((p, idx) => {
      const sideLbl = String(p.side || "").toLowerCase() === "under" ? "Under" : "Over";
      const statBits = [
        `Leo ${Number(p.proj).toFixed(1)}`,
        p.l5_avg != null ? `L5 ${Number(p.l5_avg).toFixed(1)}` : "",
        p.l10_hit_pct != null ? `${p.l10_hit_pct}% L10` : "",
        (p.open_line != null && p.line_move != null && p.line_move !== 0) ? `Open ${p.open_line} to ${p.line}` : ""
      ].filter(Boolean).join(" · ");
      return `<div style="border-left:3px solid #147A52;padding:2px 0 2px 10px;margin:${idx ? "8px" : "0"} 0 0">
        <div style="font-family:${SANS};font-size:13px;font-weight:800;color:${T.navy}">${esc(p.player)} <span style="font-weight:600;color:${T.dim};font-size:12px">(${esc(p.team_nick || N(p.team))})</span> &middot; ${esc(sideLbl)} ${esc(p.line)} ${esc(p.market_label)} <span style="color:${T.dim};font-weight:700">(${esc(money(p.price))})</span></div>
        <div style="font-family:${SANS};font-size:11px;font-weight:700;color:#14532D;margin-top:2px">${esc(statBits)}</div>
        <div style="font-family:${SANS};font-size:12px;line-height:1.45;color:${T.text};margin-top:2px">${esc(p.reason || "")}</div>
      </div>`;
    }).join("")}
  </div>` : "";

  const trapsHtml = traps.length ? `<div style="margin-top:10px;padding-top:10px;border-top:1px solid #EAE2D3;text-align:left">
    <div style="font-family:${SANS};font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#9B1C1C;margin:0 0 6px">Traps to skip</div>
    ${traps.map((t, idx) => {
      const sideLbl = String(t.side || "").toLowerCase() === "under" ? "Under" : "Over";
      return `<div style="border-left:3px solid #C0392B;padding:2px 0 2px 10px;margin:${idx ? "8px" : "0"} 0 0">
        <div style="font-family:${SANS};font-size:12px;font-weight:800;color:${T.navy}">${esc(t.player)} (${esc(t.team_nick || N(t.team))}): ${esc(sideLbl)} ${esc(t.line)} ${esc(t.market_label)} <span style="color:#9B1C1C;font-weight:700">&middot; ${esc(t.trap_type)}</span></div>
        <div style="font-family:${SANS};font-size:12px;line-height:1.44;color:${T.dim};margin-top:2px">${esc(t.reason || "")}</div>
      </div>`;
    }).join("")}
  </div>` : "";

  const metaBlock = (k, v) => v ? `<div style="font-family:${SANS};font-size:12px;line-height:1.45;color:${T.dim};margin:3px 0;text-align:left"><b style="color:${T.text}">${k}:</b> ${esc(v)}</div>` : "";
  const html = `<div style="border:1px solid ${T.border};border-radius:16px;overflow:hidden;margin:0 0 14px;background:${T.card}">
    <div style="background:#1A2535;border-top:3px solid #C9A84C;padding:10px 16px;text-align:left">
      <div style="font-family:${SANS};font-size:15px;font-weight:800;color:#FFFFFF"><a href="${href}" style="color:#FFFFFF;text-decoration:none">${esc(N(g.away))} at ${esc(N(g.home))}</a> <span style="font-size:11px;font-weight:700;color:#E4C878;white-space:nowrap">&middot; ${esc(tip(g.tip_utc))}</span></div>
      <div style="font-family:${SANS};font-size:11px;font-weight:600;color:#E2E8F0;margin-top:2px">Leo ${esc(leoFavTxt)} &middot; ${esc(sc.summary_line || spreadTxt)}</div>
    </div>
    <div style="padding:12px 16px 14px">
      ${injLines ? `<div style="padding:0 0 2px;text-align:left">${injLines}</div>` : ""}
      ${callRows ? `<div style="${injLines ? "margin-top:10px;padding-top:6px;border-top:1px solid #EAE2D3" : ""}">${tbl(callRows.replace(/border-top:1px solid [^;]+;/, "border-top:0;"))}</div>` : ""}
      ${topPropsHtml}
      ${trapsHtml}
      ${corrWarn ? `<div style="margin-top:10px;padding:6px 0 6px 10px;border-left:3px solid ${T.gold};font-family:${SANS};font-size:12px;color:#7A5D14;line-height:1.4;text-align:left"><b>Sizing note:</b> ${esc(corrWarn)}</div>` : ""}
      ${refLine ? `<div style="margin-top:10px;padding-top:8px;border-top:1px solid #EAE2D3">${metaBlock("Ref", refLine)}</div>` : ""}
      <div style="margin-top:10px;text-align:right"><a href="${href}" style="font-family:${SANS};font-size:12px;font-weight:700;color:#1A2535;text-decoration:none">Full matchup page &rarr;</a></div>
    </div>
  </div>`;

  const text = [
    `${N(g.away)} at ${N(g.home)} (${tip(g.tip_utc)})`,
    `  Leo ${leoFavTxt} · ${sc.summary_line || spreadTxt}`,
    ...(sc.blowout_note ? [`  ${sc.blowout_note}`] : []),
    ...(inj.away && inj.away.summary ? [`  ${inj.away.summary}`] : []),
    ...(inj.home && inj.home.summary ? [`  ${inj.home.summary}`] : []),
    ...callBits.map(b => `  ${b}`),
    ...(emailProps.length ? [
      "  Props to watch:",
      ...emailProps.map(p => {
        const sideLbl = String(p.side || "").toLowerCase() === "under" ? "Under" : "Over";
        return `    - ${p.player} (${p.team_nick || N(p.team)}): ${sideLbl} ${p.line} ${p.market_label} (${money(p.price)}) [Leo ${Number(p.proj).toFixed(1)}] | ${p.reason}`;
      })
    ] : []),
    ...(traps.length ? [
      "  Traps to skip:",
      ...traps.map(t => {
        const sideLbl = String(t.side || "").toLowerCase() === "under" ? "Under" : "Over";
        return `    - ${t.player} (${t.team_nick || N(t.team)}): ${sideLbl} ${t.line} ${t.market_label} (${t.trap_type}) | ${t.reason}`;
      })
    ] : []),
    ...(corrWarn ? [`  Sizing note: ${corrWarn}`] : []),
    ...(refLine ? [`  Ref: ${refLine}`] : []),
    `  ${href}`
  ].join("\n");
  return { html, text, totalGameCalls, hasBreakdown, g, rg, LS };
}

function nbaRestTable(items) {
  if (!items.length) return { html: "", text: [] };
  const th = t => `<td align="center" style="font-family:${SANS};font-size:10px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:${T.dim};padding:4px 4px 6px;text-align:center">${t}</td>`;
  const rows = items.map(({ g, rg, LS }) => {
    const L = g.leo, mk = g.market || {}, href = pageUrl(g);
    const leoTxt = `${N(L.p_home >= 0.5 ? g.home : g.away)} ${pct(Math.max(L.p_home, L.p_away))} (${LS == null ? "n/a" : fav(g, LS)})`;
    const lnTxt = mk.home_spread == null ? "none" : fav(g, mk.home_spread);
    const rfTxt = rg && rg.crew_chief ? rg.crew_chief : "TBD";
    return `<tr><td align="center" style="font-family:${SANS};font-size:12px;padding:6px 4px;border-top:1px solid ${T.border};text-align:center"><a href="${href}" style="color:${T.navy};font-weight:700;text-decoration:none">${esc(N(g.away))} @ ${esc(N(g.home))}</a><br><span style="color:${T.dim};font-size:11px">${esc(tip(g.tip_utc))}</span></td>` +
      `<td align="center" style="font-family:${SANS};font-size:12px;padding:6px 4px;border-top:1px solid ${T.border};color:${T.text};text-align:center">${esc(leoTxt)}</td>` +
      `<td align="center" style="font-family:${SANS};font-size:12px;padding:6px 4px;border-top:1px solid ${T.border};color:${T.dim};text-align:center">${esc(lnTxt)}</td>` +
      `<td align="center" style="font-family:${SANS};font-size:11px;padding:6px 4px;border-top:1px solid ${T.border};color:${T.dim};text-align:center">${esc(rfTxt)}</td></tr>`;
  }).join("");
  return {
    html: E.panel("Other games tonight (no official calls)", tbl(`<tr>${th("Game")}${th("Leo")}${th("Line")}${th("Crew Chief")}</tr>${rows}`)),
    text: ["OTHER GAMES TONIGHT (NO OFFICIAL CALLS)", ...items.map(({ g, rg, LS }) => {
      const L = g.leo, mk = g.market || {};
      return `- ${N(g.away)} @ ${N(g.home)} (${tip(g.tip_utc)}): Leo ${N(L.p_home >= 0.5 ? g.home : g.away)} ${pct(Math.max(L.p_home, L.p_away))} (${LS == null ? "n/a" : fav(g, LS)}), Line ${mk.home_spread == null ? "none" : fav(g, mk.home_spread)}${rg && rg.crew_chief ? `, Ref ${rg.crew_chief}` : ""}`;
    })]
  };
}

const WAVE_LABELS = { early: "Early wave", main: "Main wave", late: "Late wave" };
const FINAL_WINDOW_MIN = 105;   // 90m settlement window + 15m cron buffer

function etMinutesOfTip(tipUtc) {
  const d = new Date(tipUtc);
  if (!Number.isFinite(d.getTime())) return 19 * 60;
  const parts = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "numeric", hour12: false, timeZone: "America/New_York" }).formatToParts(d);
  const h = Number((parts.find(p => p.type === "hour") || {}).value || 19) % 24;
  const m = Number((parts.find(p => p.type === "minute") || {}).value || 0);
  return h * 60 + m;
}

function waveOfTip(tipUtc) {
  const mins = etMinutesOfTip(tipUtc);
  if (mins < 18 * 60 + 30) return "early";
  if (mins <= 20 * 60 + 45) return "main";
  return "late";
}

function isFinalizedTip(tipUtc, nowMs = Date.now(), lockedAt = "") {
  const t = Date.parse(tipUtc || "");
  if (!Number.isFinite(t)) return false;
  if (t <= nowMs) return false;
  if (lockedAt && Number.isFinite(Date.parse(lockedAt))) return true;
  return (t - nowMs) <= FINAL_WINDOW_MIN * 60 * 1000;
}

function buildPendingWaveNote(games, currentWave, nowMs) {
  const order = { early: 0, main: 1, late: 2 };
  const later = games
    .filter(g => {
      const t = Date.parse(g.tip_utc || "");
      if (!Number.isFinite(t) || t <= nowMs) return false;
      if (currentWave) return order[waveOfTip(g.tip_utc)] > order[currentWave];
      return !isFinalizedTip(g.tip_utc, nowMs);
    })
    .sort((a, b) => a.tip_utc.localeCompare(b.tip_utc));
  if (!later.length) return "";
  const firstT = tip(later[0].tip_utc);
  const lastT = tip(later[later.length - 1].tip_utc);
  const range = firstT === lastT ? firstT : `${firstT} to ${lastT}`;
  return `${later.length} later game${later.length === 1 ? "" : "s"} (${range}) settle 90 minutes before tip. Your next final wave email arrives before tip, or track live in the Member Hub.`;
}

function brief(doc, { record, wave = null, onlyFinal = false, nowMs = Date.now(), pendingWavesNote = "" } = {}) {
  const date = doc.date, nice = niceDate(date);
  const readAt = doc.generated_at ? new Date(doc.generated_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : "the last read";
  const games = (doc.games || []).filter(g => g.leo && g.state !== "post");
  const extras = nbaSlateExtras(date, doc);
  const isPick = g => { const t = PK.pickText(g); return !!(t && t.ok); };
  const hasProp = g => extras.propCalls.some(c => String(c.game_id) === String(g.game_id));
  games.sort((a, b) => (isPick(b) - isPick(a)) || (hasProp(b) - hasProp(a)) || a.tip_utc.localeCompare(b.tip_utc));
  const matchWaveAndFinal = (tipUtc, lockedAt) => {
    if (wave && waveOfTip(tipUtc) !== wave) return false;
    if (onlyFinal && !isFinalizedTip(tipUtc, nowMs, lockedAt)) return false;
    return true;
  };
  const allPicks = games.filter(isPick);
  const picks = (wave || onlyFinal) ? allPicks.filter(g => matchWaveAndFinal(g.tip_utc, "")) : allPicks;
  const pickList = picks.map(g => `${N(g.leo.pick.team)} ${money(g.leo.pick.price)}`);
  const leansLive = require("./lean-cutover").leansPublic(date);
  const leoLeansData = !leansLive ? E.loadNbaLeoLeans(date) : null;
  const rawEdgeProps = sortPropsByStrength(extras.propCalls.filter(c => c.source !== "lean"));
  const rawLeanProps = leansLive
    ? sortPropsByStrength(extras.propCalls.filter(c => c.source === "lean"))
    : sortPropsByStrength((leoLeansData && leoLeansData.calls) || []);
  const edgeProps = (wave || onlyFinal) ? rawEdgeProps.filter(c => matchWaveAndFinal(c.tip_utc, c.locked_at)) : rawEdgeProps;
  const leanProps = (wave || onlyFinal) ? rawLeanProps.filter(c => matchWaveAndFinal(c.tip_utc, c.locked_at)) : rawLeanProps;
  const fadeCalls = (wave || onlyFinal) ? extras.fadeCalls.filter(c => matchWaveAndFinal(c.tip_utc, c.locked_at)) : extras.fadeCalls;
  const DEF_SD = { pts: 6.2, reb: 2.4, ast: 2.2, pra: 8.2 };
  const leanScoreOf = c => {
    if (c.lean_score != null && Number.isFinite(Number(c.lean_score))) return Number(c.lean_score);
    const sd = DEF_SD[String(c.market || "").toLowerCase()] || 4.0;
    return Math.abs(Number(c.gap || 0)) / sd;
  };
  const laneBonus = c => {
    const m = String(c.market || "").toLowerCase(), s = String(c.side || "").toLowerCase();
    return ((m === "reb" && s === "under") || (m === "pra" && s === "over") || (m === "pts" && s === "under")) ? 0.03 : 0;
  };
  const rankedLeans = leanProps.slice().sort((a, b) => (leanScoreOf(b) + laneBonus(b)) - (leanScoreOf(a) + laneBonus(a)));
  const strongLeans = rankedLeans.filter(c => leanScoreOf(c) >= 0.45);
  const bestLeans = leansLive ? (strongLeans.length ? strongLeans : rankedLeans).slice(0, 5) : leanProps;
  const usingLeoLeans = !leansLive && leanProps.length > 0;
  const usingBest = leansLive && !edgeProps.length && bestLeans.length > 0;
  const topLeans = edgeProps.length ? [] : bestLeans;
  const headlineProps = edgeProps.length ? edgeProps : topLeans;
  const nEdge = edgeProps.length;
  const nLeans = leanProps.length;
  const totalOfficial = picks.length + nEdge;
  const blockGames = wave ? games.filter(g => waveOfTip(g.tip_utc) === wave) : games;
  const allBlocks = blockGames.map(g => compactGameBlock(g, extras));
  const featured = blockGames.length <= 3 ? allBlocks : allBlocks.filter(b => b.totalGameCalls > 0 || b.hasBreakdown);
  const rest = blockGames.length <= 3 ? [] : allBlocks.filter(b => b.totalGameCalls === 0 && !b.hasBreakdown);
  const RT = nbaRestTable(rest);
  const breakdownCount = allBlocks.filter(b => b.hasBreakdown).length;

  const autoPending = (wave || onlyFinal) ? buildPendingWaveNote(games, wave, nowMs) : "";
  const wavePendingTxt = pendingWavesNote || autoPending;
  const waveTag = wave ? ` (${WAVE_LABELS[wave] || wave})` : "";
  const summaryBits = [
    picks.length ? `${picks.length} ML` : "",
    nEdge ? `${nEdge} official prop${nEdge === 1 ? "" : "s"}` : "",
    usingLeoLeans ? `${nLeans} final Leo Lean${nLeans === 1 ? "" : "s"}` : "",
    breakdownCount ? `${breakdownCount} game breakdown${breakdownCount === 1 ? "" : "s"}` : "",
    usingBest ? `${bestLeans.length} Best Lean${bestLeans.length === 1 ? "" : "s"}` : "",
    leansLive && nLeans ? `${nLeans} total lean${nLeans === 1 ? "" : "s"}` : ""
  ].filter(Boolean);
  const callSummary = totalOfficial || usingLeoLeans
    ? [
        picks.length ? `${picks.length} ML` : "",
        nEdge ? `${nEdge} prop${nEdge === 1 ? "" : "s"}` : "",
        usingLeoLeans ? `${nLeans} final Leo Lean${nLeans === 1 ? "" : "s"}` : ""
      ].filter(Boolean).join(", ") + (breakdownCount ? ` + ${breakdownCount} game breakdowns` : "")
    : breakdownCount
      ? `${breakdownCount} game breakdowns, props to watch, and traps`
      : usingBest
        ? `${bestLeans.length} Best Lean${bestLeans.length === 1 ? "" : "s"} (${nLeans} total across ${blockGames.length} games)`
        : "full slate brief";
  const subject = `Leo NBA Member Brief${waveTag}, ${nice}: ${callSummary}`;
  const rec = recordLine(record);
  const propRecDoc = leansLive
    ? readJsonSafe("data/nba/prop-picks/record.json")
    : (leoLeansData && leoLeansData.record && leoLeansData.record.graded ? leoLeansData.record : null);
  const propRec = propRecDoc && propRecDoc.graded
    ? `${propRecDoc.won}-${propRecDoc.lost}, ${units(+propRecDoc.units)} (${propRecDoc.graded} graded)`
    : "";

  const sortedHeadlineProps = [...headlineProps].sort((a, b) => Math.abs(Number(b.gap || 0)) - Math.abs(Number(a.gap || 0)));
  const execMlRow = g => {
    const pk = g.leo.pick;
    return `<tr><td style="padding:11px 16px;border-top:1px solid rgba(255,255,255,.12)">${tbl(`<tr>
      <td style="vertical-align:top;padding-right:8px;font-family:${SANS}">
        <div style="font-size:14px;font-weight:700;color:#FFFFFF">${esc(N(pk.team))} ${esc(money(pk.price))} <span style="font-size:12px;font-weight:500;color:#9EAAB8">ML Pick</span></div>
        <div style="font-size:12px;color:#C8D1DC;margin-top:2px">${esc(N(g.away))} at ${esc(N(g.home))} &middot; <span style="white-space:nowrap">${esc(tip(g.tip_utc))}</span></div>
      </td>
      <td align="right" valign="top" style="white-space:nowrap">
        <span style="display:inline-block;padding:4px 9px;border-radius:999px;background:rgba(201,168,76,.18);border:1px solid rgba(201,168,76,.45);font-family:${SANS};font-size:11px;font-weight:700;color:${T.gold};white-space:nowrap">Leo ${esc(pct(pk.p))}</span>
      </td>
    </tr>`)}</td></tr>`;
  };
  const execPropRow = (c, isFade = false) => {
    const side = String(c.side || "").toLowerCase() === "under" ? "Under" : "Over";
    const mkt = MKT_LABEL[String(c.market || "").toLowerCase()] || String(c.market || "").toUpperCase();
    const gapVal = c.gap != null ? `${Number(c.gap) > 0 ? "+" : ""}${Number(c.gap).toFixed(1)} ${mkt}` : (isFade ? "Fade" : "Edge");
    return `<tr><td style="padding:11px 16px;border-top:1px solid rgba(255,255,255,.12)">${tbl(`<tr>
      <td style="vertical-align:top;padding-right:8px;font-family:${SANS}">
        <div style="font-size:14px;font-weight:700;color:#FFFFFF">${esc(c.player)} <span style="font-size:12px;font-weight:500;color:#9EAAB8">${esc(N(c.team))}</span></div>
        <div style="font-size:12px;color:#C8D1DC;margin-top:2px">${esc(side)} ${esc(c.line)} ${esc(mkt)} (${esc(money(c.price))}) &middot; Leo ${Number(c.proj).toFixed(1)}${c.tip_utc ? ` &middot; <span style="white-space:nowrap">${esc(tip(c.tip_utc))}</span>` : ""}</div>
      </td>
      <td align="right" valign="top" style="white-space:nowrap">
        <span style="display:inline-block;padding:4px 9px;border-radius:999px;background:${isFade ? "rgba(255,255,255,.10)" : "rgba(201,168,76,.18)"};border:1px solid ${isFade ? "rgba(255,255,255,.22)" : "rgba(201,168,76,.45)"};font-family:${SANS};font-size:11px;font-weight:700;color:${isFade ? "#E8EEF4" : T.gold};white-space:nowrap">${esc(gapVal)}</span>
      </td>
    </tr>`)}</td></tr>`;
  };
  const callRowsHtml = [
    ...picks.map(g => execMlRow(g)),
    ...sortedHeadlineProps.map(c => execPropRow(c, false)),
    ...fadeCalls.map(c => execPropRow(c, true))
  ].join("");
  const totalExecCount = picks.length + sortedHeadlineProps.length + fadeCalls.length;
  const execEyebrow = usingLeoLeans && picks.length
    ? "Tonight&rsquo;s final ML Picks &amp; Leo Leans"
    : usingLeoLeans
      ? (wave ? `Final ${WAVE_LABELS[wave] || wave} edges` : "Tonight&rsquo;s final edges")
      : totalOfficial
        ? "Tonight&rsquo;s official calls"
        : "Tonight&rsquo;s slate snapshot";
  const execSub = totalExecCount
    ? `Finalized for tip &middot; Sorted by largest gap`
    : "No call cleared the gates on this slate";
  const noteLines = [];
  if (!nEdge && nLeans > topLeans.length) noteLines.push(`Showing top ${topLeans.length} of ${nLeans} leans. Full list grouped by game below.`);
  if (wavePendingTxt) noteLines.push(wavePendingTxt);
  const moreLeansNote = noteLines.length
    ? `<div style="font-family:${SANS};font-size:12px;color:#B8C4D2;padding:10px 16px 0;text-align:center;line-height:1.45">${noteLines.map(esc).join("<br>")}</div>`
    : "";
  const trendBlock = require("./trend-call-email").loadTrendCallBlock("nba");
  const execCard = tbl(`
    <tr>
      <td style="padding:14px 16px 12px;font-family:${SANS}">
        ${tbl(`<tr>
          <td style="vertical-align:middle">
            <div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${T.gold}">${execEyebrow}</div>
            <div style="font-size:12px;color:#C8D1DC;margin-top:2px">${execSub}</div>
          </td>
          <td align="right" valign="middle" style="white-space:nowrap">
            <span style="display:inline-block;padding:3px 9px;border-radius:999px;background:rgba(255,255,255,.09);font-family:${SANS};font-size:11px;font-weight:600;color:#E8EEF4;white-space:nowrap">${totalExecCount} final ${totalExecCount === 1 ? "call" : "calls"}</span>
          </td>
        </tr>`)}
      </td>
    </tr>
    ${callRowsHtml || `<tr><td style="padding:12px 16px;border-top:1px solid rgba(255,255,255,.12);font-family:${SANS};font-size:13px;color:#C8D1DC;line-height:1.5">${mlPaused ? "No Leo Lean cleared the gates on this slate." : "No moneyline Leo Pick or Leo Lean cleared the gates on this slate."} Game-by-game injury step-ups, top props to watch, and trap warnings are below and live in your Member Hub.</td></tr>`}
    ${moreLeansNote ? `<tr><td>${moreLeansNote}</td></tr>` : ""}
    <tr>
      <td align="center" style="padding:14px 16px 16px;border-top:1px solid rgba(255,255,255,.12);font-family:${SANS};text-align:center">
        <a href="${SITE}/member-hub/" style="display:inline-block;background:${T.gold};color:${T.navy};text-decoration:none;font-family:${SANS};font-size:14px;font-weight:800;padding:11px 24px;border-radius:999px">Open Member Hub</a>
        <div style="font-size:12px;color:#B8C4D2;margin-top:9px">
          <a href="${SITE}/nba/scoreboard/" style="color:#E8EEF4;text-decoration:none;font-weight:600">Scoreboard</a> &middot;
          <a href="${SITE}/nba/tools/player-props/" style="color:#E8EEF4;text-decoration:none;font-weight:600">Player Props</a> &middot;
          <a href="${SITE}/nba/trends/" style="color:#E8EEF4;text-decoration:none;font-weight:600">Trends</a> &middot;
          <a href="${SITE}/nba/referees/" style="color:#E8EEF4;text-decoration:none;font-weight:600">Referees</a>
        </div>
      </td>
    </tr>
  `, `background:${T.navy};border:1px solid ${T.navy};border-radius:18px;margin:0 0 18px`);
  const mlPaused = PK.isMlPaused(date);
  const footerRecBits = [
    propRec ? `${leansLive ? "Props" : "Leo Leans"}: ${propRec}` : "",
    !mlPaused ? `ML Picks: ${rec}` : ""
  ].filter(Boolean).join(" · ");

  const yest = E.yesterdayBanner("nba", date);
  const shortNice = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  const openHero = tbl(`<tr><td align="center" style="padding:4px 12px 16px;font-family:${SANS};text-align:center">
    <div style="font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${T.goldDeep}">NBA Member Brief &middot; ${esc(shortNice)}</div>
    <div style="font-family:${E.SERIF};font-size:32px;line-height:1.12;font-weight:600;color:${T.text};margin:8px 0 8px">Tonight&rsquo;s member brief</div>
    <div style="font-size:13px;line-height:1.5;color:${T.dim}">${esc(summaryBits.join(" · ") || "Full slate breakdown")} &middot; <span style="white-space:nowrap">Read ${esc(readAt)}</span></div>
  </td></tr>`, "margin:0 0 2px");
  const body = [
    E.header("NBA members"),
    openHero,
    yest.html,
    execCard,
    trendBlock.html,
    featured.length ? `<div style="font-family:${SANS};font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${T.dim};text-align:center;padding:12px 0 10px;border-top:1px solid ${T.border};margin-top:2px">Game breakdowns, traps &amp; referees</div>` + featured.map(b => b.html).join("") : "",
    RT.html,
    footerRecBits ? `<div style="font-family:${SANS};font-size:12px;color:${T.dim};padding:4px 4px 12px;text-align:center">${esc(footerRecBits)} &middot; <a href="${SITE}/nba/results/" style="color:${T.navy};font-weight:700;text-decoration:none">Full record &rarr;</a></div>` : "",
    E.footer({ links: [[`${SITE}/nba/scoreboard/`, "Live scores"], [`${SITE}/nba/results/`, "Leo&rsquo;s record"], [`${SITE}/nba/trends/`, "NBA Trends"], [`${SITE}/nba/referees/`, "NBA referees"]],
      note: "Numbers are frozen at tip and graded on the site, wins and losses alike." })
  ].filter(Boolean).join("\n");

  const html = E.shell({ title: subject, preheader: `${yest.text ? yest.text + " · " : ""}${callSummary} across ${games.length} games, plus referee crews.`, body });
  const text = [
    `Leo NBA Member Brief, ${nice}`,
    `${callSummary} · Read at ${readAt}`,
    ...(yest.text ? [yest.text] : []),
    "",
    usingLeoLeans ? (picks.length ? "TONIGHT'S ML PICKS & LEO LEANS" : "TONIGHT'S LEO LEANS") : (totalOfficial ? "TONIGHT'S OFFICIAL CALLS" : "TONIGHT'S SLATE SNAPSHOT"),
    ...picks.map(g => `- ML Pick: ${N(g.leo.pick.team)} ${money(g.leo.pick.price)} (${N(g.away)} at ${N(g.home)}, Leo ${pct(g.leo.pick.p)})`),
    ...headlineProps.filter(c => c.source !== "lean").map(c => `- Prop: ${fmtNbaProp(c)}`),
    ...(headlineProps.some(c => c.source === "lean")
      ? [...(totalOfficial ? ["", `${usingLeoLeans ? "LEO LEANS TONIGHT" : `BEST PLAYER LEANS TONIGHT (TOP ${headlineProps.filter(c => c.source === "lean").length})`}`] : []),
         ...headlineProps.filter(c => c.source === "lean").map(c => `- ${usingLeoLeans ? "Leo Lean" : "Lean"}: ${fmtNbaProp(c)}`)]
      : []),
    ...(!totalOfficial && !headlineProps.length ? [`${mlPaused ? "No Leo Lean cleared the gates tonight." : "No moneyline Leo Pick or Leo Lean cleared the gates tonight."} Full game-by-game breakdowns and trap warnings below.`] : []),
    ...(!nEdge && nLeans > topLeans.length ? [`(Showing top ${topLeans.length} of ${nLeans} leans; full game-by-game list below.)`] : []),
    "",
    ...trendBlock.text,
    ...(featured.length ? ["GAME-BY-GAME PROP BREAKDOWNS, TRAPS & REFEREE CREWS", ...featured.map(b => b.text), ""] : []),
    ...RT.text,
    "",
    `${footerRecBits}. Full record: ${SITE}/nba/results/`,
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
const dkRead = g => g.mkt_spread == null ? "No market line was saved" : g.mkt_spread === 0 ? "The market had even" : `The market had ${the(g.mkt_spread < 0 ? g.home : g.away)} by ${Math.abs(g.mkt_spread)}`;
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
    ? `${gProps.length} player lean${gProps.length === 1 ? "" : "s"} in this game (full card in Member Brief & Hub)`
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

/**
 * Compact 15-second mobile card for Wave 2 / Wave 3 finalized calls.
 * Drops yesterday's recap and already-tipped early games; includes only the
 * newly finalized calls + trap warnings for games in this wave + Member Hub CTA.
 */
function lateWaveBrief(doc, { wave = "main", nowMs = Date.now(), pendingWavesNote = "" } = {}) {
  const date = doc.date, nice = niceDate(date);
  const shortNice = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  const games = (doc.games || []).filter(g => g.leo && g.state !== "post");
  const waveGames = games.filter(g => waveOfTip(g.tip_utc) === wave).sort((a, b) => a.tip_utc.localeCompare(b.tip_utc));
  const extras = nbaSlateExtras(date, doc);
  const isPick = g => { const t = PK.pickText(g); return !!(t && t.ok); };
  const leansLive = require("./lean-cutover").leansPublic(date);
  const leoLeansData = !leansLive ? E.loadNbaLeoLeans(date) : null;
  const picks = waveGames.filter(isPick).filter(g => isFinalizedTip(g.tip_utc, nowMs));
  const rawProps = leansLive
    ? extras.propCalls
    : [...extras.propCalls.filter(c => c.source !== "lean"), ...((leoLeansData && leoLeansData.calls) || [])];
  const waveProps = sortPropsByStrength(rawProps)
    .filter(c => waveOfTip(c.tip_utc) === wave && isFinalizedTip(c.tip_utc, nowMs, c.locked_at))
    .sort((a, b) => Math.abs(Number(b.gap || 0)) - Math.abs(Number(a.gap || 0)));
  const totalCalls = picks.length + waveProps.length;
  const firstTip = waveGames[0] ? tip(waveGames[0].tip_utc) : "";
  const waveLabel = WAVE_LABELS[wave] || "Late wave";
  const pendingTxt = pendingWavesNote || buildPendingWaveNote(games, wave, nowMs);

  const callRows = [
    ...picks.map(g => {
      const pk = g.leo.pick;
      return `<tr><td style="padding:11px 16px;border-top:1px solid rgba(255,255,255,.12)">${tbl(`<tr>
        <td style="vertical-align:top;padding-right:8px;font-family:${SANS}">
          <div style="font-size:14px;font-weight:700;color:#FFFFFF">${esc(N(pk.team))} ${esc(money(pk.price))} <span style="font-size:12px;font-weight:500;color:#9EAAB8">ML Pick</span></div>
          <div style="font-size:12px;color:#C8D1DC;margin-top:2px">${esc(N(g.away))} at ${esc(N(g.home))} &middot; <span style="white-space:nowrap">${esc(tip(g.tip_utc))}</span></div>
        </td>
        <td align="right" valign="top" style="white-space:nowrap">
          <span style="display:inline-block;padding:4px 9px;border-radius:999px;background:rgba(201,168,76,.18);border:1px solid rgba(201,168,76,.45);font-family:${SANS};font-size:11px;font-weight:700;color:${T.gold};white-space:nowrap">Leo ${esc(pct(pk.p))}</span>
        </td>
      </tr>`)}</td></tr>`;
    }),
    ...waveProps.map(c => {
      const side = String(c.side || "").toLowerCase() === "under" ? "Under" : "Over";
      const mkt = MKT_LABEL[String(c.market || "").toLowerCase()] || String(c.market || "").toUpperCase();
      const gapVal = c.gap != null ? `${Number(c.gap) > 0 ? "+" : ""}${Number(c.gap).toFixed(1)} ${mkt}` : "Edge";
      return `<tr><td style="padding:11px 16px;border-top:1px solid rgba(255,255,255,.12)">${tbl(`<tr>
        <td style="vertical-align:top;padding-right:8px;font-family:${SANS}">
          <div style="font-size:14px;font-weight:700;color:#FFFFFF">${esc(c.player)} <span style="font-size:12px;font-weight:500;color:#9EAAB8">${esc(N(c.team))}</span></div>
          <div style="font-size:12px;color:#C8D1DC;margin-top:2px">${esc(side)} ${esc(c.line)} ${esc(mkt)} (${esc(money(c.price))}) &middot; Leo ${Number(c.proj).toFixed(1)} &middot; <span style="white-space:nowrap">${esc(tip(c.tip_utc))}</span></div>
        </td>
        <td align="right" valign="top" style="white-space:nowrap">
          <span style="display:inline-block;padding:4px 9px;border-radius:999px;background:rgba(201,168,76,.18);border:1px solid rgba(201,168,76,.45);font-family:${SANS};font-size:11px;font-weight:700;color:${T.gold};white-space:nowrap">${esc(gapVal)}</span>
        </td>
      </tr>`)}</td></tr>`;
    })
  ].join("");

  const waveTraps = [];
  for (const g of waveGames) {
    const ga = extras.gameAnalysis && extras.gameAnalysis[String(g.game_id)];
    for (const t of ((ga && Array.isArray(ga.traps)) ? ga.traps : [])) waveTraps.push(t);
  }
  const trapsCard = waveTraps.length
    ? tbl(`<tr><td style="padding:14px 16px;font-family:${SANS}">
        <div style="font-size:10px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#9B1C1C;margin-bottom:8px">Traps to skip (${esc(waveLabel)})</div>
        ${waveTraps.slice(0, 4).map((t, idx) => {
          const sideLbl = String(t.side || "").toLowerCase() === "under" ? "Under" : "Over";
          return `<div style="border-left:3px solid #C0392B;padding:2px 0 2px 10px;margin:${idx ? "8px" : "0"} 0 0">
            <div style="font-size:13px;font-weight:800;color:${T.navy}">${esc(t.player)} (${esc(t.team_nick || N(t.team))}): ${esc(sideLbl)} ${esc(t.line)} ${esc(t.market_label)}</div>
            <div style="font-size:12px;line-height:1.45;color:${T.dim};margin-top:2px">${esc(t.reason || "")}</div>
          </div>`;
        }).join("")}
      </td></tr>`, `background:${T.card};border:1px solid ${T.border};border-radius:16px;margin:0 0 16px`)
    : "";

  const subject = `Final ${waveLabel} NBA card, ${nice}: ${totalCalls} finalized call${totalCalls === 1 ? "" : "s"}`;
  const openHero = tbl(`<tr><td align="center" style="padding:4px 12px 16px;font-family:${SANS};text-align:center">
    <div style="font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${T.goldDeep}">NBA Member Brief &middot; ${esc(shortNice)}</div>
    <div style="font-family:${E.SERIF};font-size:32px;line-height:1.12;font-weight:600;color:${T.text};margin:8px 0 8px">Final ${esc(waveLabel.toLowerCase())} card</div>
    <div style="font-size:13px;line-height:1.5;color:${T.dim}">${totalCalls} finalized call${totalCalls === 1 ? "" : "s"}${firstTip ? ` &middot; <span style="white-space:nowrap">First tip ${esc(firstTip)}</span>` : ""}</div>
  </td></tr>`, "margin:0 0 2px");

  const execCard = tbl(`
    <tr>
      <td style="padding:14px 16px 12px;font-family:${SANS}">
        ${tbl(`<tr>
          <td style="vertical-align:middle">
            <div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${T.gold}">Finalized ${esc(waveLabel)} edges</div>
            <div style="font-size:12px;color:#C8D1DC;margin-top:2px">Settled for tip &middot; Sorted by largest gap</div>
          </td>
          <td align="right" valign="middle" style="white-space:nowrap">
            <span style="display:inline-block;padding:3px 9px;border-radius:999px;background:rgba(255,255,255,.09);font-family:${SANS};font-size:11px;font-weight:600;color:#E8EEF4;white-space:nowrap">${totalCalls} final ${totalCalls === 1 ? "call" : "calls"}</span>
          </td>
        </tr>`)}
      </td>
    </tr>
    ${callRows}
    ${pendingTxt ? `<tr><td style="padding:10px 16px 0;font-family:${SANS};font-size:12px;color:#B8C4D2;text-align:center;line-height:1.45">${esc(pendingTxt)}</td></tr>` : ""}
    <tr>
      <td align="center" style="padding:14px 16px 16px;border-top:1px solid rgba(255,255,255,.12);font-family:${SANS};text-align:center">
        <a href="${SITE}/member-hub/" style="display:inline-block;background:${T.gold};color:${T.navy};text-decoration:none;font-family:${SANS};font-size:14px;font-weight:800;padding:11px 24px;border-radius:999px">Open Member Hub</a>
      </td>
    </tr>
  `, `background:${T.navy};border:1px solid ${T.navy};border-radius:18px;margin:0 0 16px`);

  const body = [
    E.header("NBA members"),
    openHero,
    execCard,
    trapsCard,
    E.footer({
      links: [[`${SITE}/member-hub/`, "Member Hub"], [`${SITE}/nba/scoreboard/`, "Live scores"], [`${SITE}/nba/results/`, "Graded record"]],
      note: "Finalized calls only. Every number freezes before tip and stays on the public record."
    })
  ].filter(Boolean).join("\n");

  const text = [
    `Final ${waveLabel} NBA Card, ${nice} (${totalCalls} finalized calls)`,
    "",
    ...picks.map(g => `* ML Pick: ${N(g.leo.pick.team)} ${money(g.leo.pick.price)} (${N(g.away)} at ${N(g.home)}, ${tip(g.tip_utc)}, Leo ${pct(g.leo.pick.p)})`),
    ...waveProps.map(c => `* ${c.player} (${N(c.team)}): ${String(c.side || "").toLowerCase() === "under" ? "Under" : "Over"} ${c.line} ${MKT_LABEL[String(c.market || "").toLowerCase()] || c.market} (${money(c.price)}), Leo ${Number(c.proj).toFixed(1)} (${tip(c.tip_utc)})`),
    ...(pendingTxt ? ["", pendingTxt] : []),
    "",
    `Open Member Hub: ${SITE}/member-hub/`,
    "Analysis only, not betting advice. 21+. 1-800-MY-RESET.",
    'Reply "unsubscribe" to stop these.'
  ].join("\n");

  return {
    subject,
    html: E.shell({ title: subject, preheader: `${totalCalls} finalized ${waveLabel.toLowerCase()} calls settled before tip.`, body, campaign: `nba_member_${wave}` }),
    text,
    totalCalls,
    wave
  };
}

/**
 * Determine which NBA member wave(s) are ready to send right now.
 * Skips empty waves; returns { dueWave, totalCalls, isFirstWave, fallbackNoCallWave }.
 */
function planMemberWaves(doc, { wavesSent = [], nowMs = Date.now() } = {}) {
  const sentSet = new Set(wavesSent || []);
  const games = (doc.games || []).filter(g => g.leo && g.state !== "post");
  const date = doc.date;
  const extras = nbaSlateExtras(date, doc);
  const leansLive = require("./lean-cutover").leansPublic(date);
  const leoLeansData = !leansLive ? E.loadNbaLeoLeans(date) : null;
  const isPick = g => { const t = PK.pickText(g); return !!(t && t.ok); };
  const rawProps = leansLive
    ? extras.propCalls
    : [...extras.propCalls.filter(c => c.source !== "lean"), ...((leoLeansData && leoLeansData.calls) || [])];

  const order = ["early", "main", "late"];
  for (const w of order) {
    if (sentSet.has(w)) continue;
    const wGames = games.filter(g => waveOfTip(g.tip_utc) === w);
    if (!wGames.length) continue;
    const finalPicks = wGames.filter(isPick).filter(g => isFinalizedTip(g.tip_utc, nowMs));
    const finalProps = rawProps.filter(c => waveOfTip(c.tip_utc) === w && isFinalizedTip(c.tip_utc, nowMs, c.locked_at));
    const count = finalPicks.length + finalProps.length;
    if (count > 0) {
      return { dueWave: w, totalCalls: count, isFirstWave: sentSet.size === 0, fallbackNoCall: false };
    }
  }

  // No-call slate fallback: if nothing has been sent yet and the main/earliest upcoming wave is inside the 105m window with 0 total calls on the whole slate
  if (sentSet.size === 0 && games.length > 0) {
    const anyCallsWholeSlate = games.some(isPick) || rawProps.length > 0;
    const upcoming = games.filter(g => Date.parse(g.tip_utc) > nowMs).sort((a, b) => a.tip_utc.localeCompare(b.tip_utc));
    if (!anyCallsWholeSlate && upcoming.length && isFinalizedTip(upcoming[0].tip_utc, nowMs)) {
      const w = waveOfTip(upcoming[0].tip_utc);
      return { dueWave: w, totalCalls: 0, isFirstWave: true, fallbackNoCall: true };
    }
  }
  return { dueWave: null, totalCalls: 0, isFirstWave: sentSet.size === 0, fallbackNoCall: false };
}

module.exports = { brief, lateWaveBrief, review, recordLine, freePreviewSample, waveOfTip, isFinalizedTip, planMemberWaves };
