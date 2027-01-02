/**
 * Leo NBA card email: the scoreboard, built for inboxes.
 *
 * Same content and look as /nba/scoreboard/ and /nba/previews/: the Leo
 * wordmark, the headline panel, summary tiles, then one card per game with
 * the two team-colour stripe, logos, Leo's win chance with the bar, the three
 * boxes (Leo spread, DraftKings, gap), the lean line and the why line. Uses
 * the shared theme (scripts/lib/email-theme.js). Leans ended after 2026-11-10
 * (nba-picks LEANS_UNTIL), so the card no longer lists them. Picks first; a lean line
 * says in plain words whether Leo and DraftKings have the same winner, by how
 * much each, and Leo's side of the spread (scripts/lib/nba-why.js compare(); was
 * "Leo has BOS by 3.5; DraftKings has
 * BOS by 7.5") so a win chance and a lean on the other team never read as a
 * contradiction. Leans are a tracked test, never bets.
 *
 *   build(card, { why, record, memberLine, winLine }) -> { subject, html, text, leans }
 * winLine: after a winning night, one line on it above the membership ask (Nov 22).
 * memberLine adds the line pointing free readers to membership (HO-0061).
 * card is data/nba/picks-<date>.json; why is scripts/lib/nba-why.js.
 */
const E = require("./email-theme");
const { T, SANS, SITE, esc, tbl } = E;

// ESPN team colours (team_color in the season's team box file).
const COLOR = { ATL: "c8102e", BOS: "008348", BKN: "000000", CHA: "008ca8", CHI: "ce1141", CLE: "860038", DAL: "0064b1", DEN: "0e2240",
  DET: "1d428a", GS: "fdb927", HOU: "ce0e2d", IND: "0c2340", LAC: "12173f", LAL: "552583", MEM: "5d76a9", MIA: "98002e", MIL: "00471b",
  MIN: "266092", NO: "0a2240", NY: "1d428a", OKC: "007ac1", ORL: "0150b5", PHI: "1d428a", PHX: "29127a", POR: "e03a3e", SAC: "5a2d81",
  SA: "000000", TOR: "d91244", UTAH: "4e008e", WSH: "e31837" };
const col = t => "#" + (COLOR[t] || "1A2535");
const pct = p => p == null ? "n/a" : Math.round(p * 100) + "%";
const sgn = v => v == null ? "n/a" : v === 0 ? "Even" : (v > 0 ? "+" : "") + v;
const tip = iso => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
const logo = t => `https://a.espncdn.com/i/teamlogos/nba/500/${String(t).toLowerCase()}.png`;
const URLS = require("./nba-urls");   // same address as the game page (SEO-09)
const pageUrl = (g, date) => SITE + (g.url || URLS.gamePath({ ...g, date: g.date || date }));
const NW = require("./nba-why");
const SW = require("./nba-swing");   // "Depends on <player>" line (HO-0097)
const PKS = require("./nba-picks");   // Leo Pick rule and words (DEC-20261102-30)   // leoLine / gapShown / compare: the same rounding and wording as the site
const byTxt = (m, home, away) => m == null ? null : Math.abs(m) < 0.25 ? "even" : `${m > 0 ? home : away} by ${Math.abs(Math.round(m * 2) / 2)}`;

function teamRow(g, side) {
  const p = side === "home" ? g.leo.p_home : g.leo.p_away, lean = g.leo.lean && g.leo.lean.side === side;
  return `<tr>
    <td width="44" style="padding:7px 0;vertical-align:middle"><img src="${logo(g[side])}" width="36" height="36" alt="${esc(g[side])}" style="display:block;border:0;width:36px;height:36px"></td>
    <td style="padding:7px 8px;vertical-align:middle;font-family:${SANS};font-size:16px;font-weight:${lean ? 800 : 600};color:${T.text}">${esc(g[side + "_name"] || g[side])}</td>
    <td align="right" style="padding:7px 0;vertical-align:middle;font-family:${SANS};white-space:nowrap"><div style="font-size:17px;font-weight:800;color:${T.text}">${pct(p)}</div><div style="font-size:12px;color:${T.dim}">Leo win chance</div></td>
  </tr>`;
}
function box(label, value, sub, gold) {
  return `<td width="33%" valign="top" style="padding:0 3px">${tbl(`<tr><td align="center" style="padding:10px 4px;font-family:${SANS}">
    <div style="font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:${T.dim}">${label}</div>
    <div style="font-size:16px;font-weight:800;color:${T.text};margin:4px 0 3px;white-space:nowrap">${value}</div>
    <div style="font-size:11px;color:${T.dim}">${sub}</div></td></tr>`, `background:${gold ? "#FBF5E4" : "#ffffff"};border:1px solid ${gold ? "#E7D8AC" : T.border};border-radius:12px`)}</td>`;
}
function card(g, date, why) {
  const L = g.leo, mk = g.market || {}, W = why ? why.why(g) : null;
  const LS = NW.leoLine(g), GS = NW.gapShown(g), CMP = NW.compare(g);
  const leoM = LS == null ? null : -LS, mkM = mk.home_spread == null ? null : -mk.home_spread;
  const PT = PKS.pickText(g);
  const badge = [PT && PT.ok ? esc(PT.badge) : "", L.lean ? `Lean ${esc(L.lean.team)} ${sgn(L.lean.line)}` : ""].filter(Boolean).join(" &middot; ") || "No call";
  const pa = Math.max(1, Math.min(99, Math.round((L.p_away || 0) * 100)));
  const leanLine = L.lean
    ? `<div style="font-family:${SANS};font-size:14px;line-height:1.5;color:${T.text};background:${T.leanBg};border-radius:10px;padding:9px 12px;margin-top:12px">${esc(CMP)}</div>`
    : CMP ? `<div style="font-family:${SANS};font-size:14px;line-height:1.5;color:${T.text};margin-top:12px">${esc(CMP)}</div>` : "";
  return tbl(`<tr><td style="padding:0;font-size:0;line-height:0">${tbl(`<tr><td width="50%" style="height:6px;line-height:6px;font-size:0;background:${col(g.away)};border-radius:20px 0 0 0">&nbsp;</td><td width="50%" style="height:6px;line-height:6px;font-size:0;background:${col(g.home)};border-radius:0 20px 0 0">&nbsp;</td></tr>`)}</td></tr>
  <tr><td style="padding:14px 16px 16px">
    ${tbl(`<tr>
      <td style="font-family:${SANS}"><div style="font-size:15px;font-weight:800;color:${T.text}">${esc(tip(g.tip_utc))}</div><div style="font-size:12px;color:${T.dim}">${esc(g.venue || `${g.away} at ${g.home}`)}</div></td>
      <td align="right" valign="top"><span style="display:inline-block;font-family:${SANS};font-size:11px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;padding:5px 10px;border-radius:999px;background:${L.lean || (PT && PT.ok) ? T.leanBg : T.noBg};color:${L.lean || (PT && PT.ok) ? T.good : T.dim}">${badge}</span></td>
    </tr>`)}
    ${tbl(`${teamRow(g, "away")}${teamRow(g, "home")}`, "margin-top:6px")}
    ${tbl(`<tr><td width="${pa}%" style="height:8px;line-height:8px;font-size:0;background:${T.gold};border-radius:999px 0 0 999px">&nbsp;</td><td width="${100 - pa}%" style="height:8px;line-height:8px;font-size:0;background:${T.navy};border-radius:0 999px 999px 0">&nbsp;</td></tr>`, "margin:10px 0 12px")}
    ${tbl(`<tr>${box("Leo spread", LS == null ? "n/a" : esc(NW.favLine(g, LS)), "Leo projected margin", true)}${box("The Line", mk.home_spread == null ? "n/a" : esc(NW.favLine(g, mk.home_spread)), mk.p_home != null ? `market ${esc(g.home)} ${pct(mk.p_home)}` : "&nbsp;")}${PKS.callBox(g) ? box("Call", esc(PKS.callBox(g).value), esc(PKS.callBox(g).sub)) : ""}</tr>`)}
    ${PT ? `<div style="font-family:${SANS};font-size:14px;line-height:1.5;color:${T.text};${PT.ok ? `background:${T.leanBg};font-weight:700;` : `color:${T.dim};`}border-radius:10px;padding:${PT.ok ? "9px 12px" : "0"};margin-top:12px">${esc(PT.line)}</div>` : ""}
    ${SW.line(g) ? `<div style="font-family:${SANS};font-size:14px;line-height:1.5;color:${T.text};border-left:3px solid ${T.gold};padding:2px 0 2px 10px;margin-top:10px">${esc(SW.line(g))}</div>` : ""}
    ${L.lean ? leanLine : ""}
    <div style="font-family:${SANS};font-size:14px;font-weight:800;margin-top:11px"><a href="${pageUrl(g, date)}" style="color:${T.navy};text-decoration:none">Full preview: why Leo has this number &rarr;</a></div>
  </td></tr>`, `background:${T.card};border:1px solid rgba(26,37,53,.16);border-radius:20px;margin:0 0 14px`);
}

// One watch note for the slate: the strongest game where Leo's winner is the DraftKings underdog, else the closest.
function watchNote(games) {
  const dog = games.map(g => {
    const L = g.leo, mk = g.market || {}, side = L.p_home >= 0.5 ? "home" : "away", p = side === "home" ? L.p_home : L.p_away;
    const ml = side === "home" ? mk.home_ml : mk.away_ml;
    return { g, side, p, dog: Number.isFinite(+ml) && +ml > 0 };
  });
  const N = (g, side) => require("./nba-urls").nick(g[side], g[side + "_name"]);
  const d = dog.filter(x => x.dog).sort((a, b) => b.p - a.p)[0];
  if (d) return `Watch: Leo has the ${N(d.g, d.side)} at ${Math.round(d.p * 100)}% against the ${N(d.g, d.side === "home" ? "away" : "home")}, and the market has them as the underdog.`;
  const c = dog.sort((a, b) => a.p - b.p)[0];
  return c && dog.length > 1 && c.p < 0.6 ? `Watch: the closest game is ${N(c.g, "away")} at ${N(c.g, "home")}, with Leo at ${Math.round(c.p * 100)}% on the ${N(c.g, c.side)}.` : "";
}

// Free card call to action (Lynold, 2026-11-22, from the outside review): one clear ask, the $10 week.
// Free card vs member split (Lynold, 2026-11-23): the free card is win chances, the calls, one watch note and this
// two-line ask; the reasoning per game and the next-morning miss reviews are for members.
const MEMBER_LINE = "Members get game-by-game prop edges, injury step-ups, trap warnings, and the live Lab board.";
const MEMBER_CTA = "Start 7-day free trial";
function loadSlateMemberCounts(date) {
  const empty = { games: 0, topProps: 0, stepUps: 0, traps: 0, topEdge: null, topTrap: null };
  try {
    const fs = require("fs");
    const path = require("path");
    const fp = path.join(__dirname, "..", "..", "data", "nba", `props-${date}.json`);
    if (!fs.existsSync(fp)) return empty;
    const d = JSON.parse(fs.readFileSync(fp, "utf8"));
    const ga = d && d.game_analysis;
    const list = Array.isArray(ga) ? ga : (ga && typeof ga === "object" ? Object.values(ga) : []);
    let topProps = 0, stepUps = 0, traps = 0, topEdge = null, topTrap = null;
    for (const g of list) {
      if (!g || typeof g !== "object") continue;
      for (const p of (Array.isArray(g.top_props) ? g.top_props : [])) {
        topProps++;
        if (!topEdge || Math.abs(Number(p.gap || 0)) > Math.abs(Number(topEdge.gap || 0))) topEdge = p;
      }
      const awaySu = g.injuries && g.injuries.away && Array.isArray(g.injuries.away.step_ups) ? g.injuries.away.step_ups.length : 0;
      const homeSu = g.injuries && g.injuries.home && Array.isArray(g.injuries.home.step_ups) ? g.injuries.home.step_ups.length : 0;
      const flatSu = Array.isArray(g.step_ups) ? g.step_ups.length : 0;
      stepUps += (awaySu + homeSu) || flatSu;
      for (const t of (Array.isArray(g.traps) ? g.traps : [])) {
        traps++;
        if (!topTrap) topTrap = t;
      }
    }
    return { games: list.length, topProps, stepUps, traps, topEdge, topTrap };
  } catch (e) {
    return empty;
  }
}
function memberTodayLine(games, picks, memberMeta = {}, date = "") {
  const gCount = games.length;
  const refCount = memberMeta.refCount || 0;
  const counts = date ? loadSlateMemberCounts(date) : { topProps: 0, stepUps: 0, traps: 0 };
  const slateLabel = gCount === 1 ? "tonight's game" : `all ${gCount} games`;
  const parts = [];
  if (counts.topProps > 0) parts.push(`${counts.topProps} prop edge${counts.topProps === 1 ? "" : "s"}`);
  if (counts.stepUps > 0) parts.push(`${counts.stepUps} injury step-up${counts.stepUps === 1 ? "" : "s"}`);
  if (counts.traps > 0) parts.push(`${counts.traps} trap warning${counts.traps === 1 ? "" : "s"}`);
  if (parts.length) {
    return `Tonight's Member Brief flags ${parts.join(", ")}${refCount ? `, and ${refCount} ref crew splits` : ""} across ${slateLabel}.`;
  }
  return `Members get game-by-game prop edges, injury step-ups, trap warnings${refCount ? `, and ${refCount} ref crew splits` : ""} across ${slateLabel}.`;
}

function build(doc, { why, record, memberLine = false, winLine = "", memberMeta = null } = {}) {
  const GC = require("./game-card");
  const date = doc.date;
  const nice = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const games = doc.games.filter(g => g.leo && g.state !== "post");
  const gap = g => { const v = NW.gapShown(g); return v == null ? -1 : v; };
  const isPick = g => { const t = PKS.pickText(g); return !!(t && t.ok); };
  games.sort((a, b) => ((isPick(b) || !!b.leo.lean) - (isPick(a) || !!a.leo.lean)) || a.tip_utc.localeCompare(b.tip_utc) || gap(b) - gap(a));
  const leans = games.filter(g => g.leo.lean);
  const leanList = leans.map(g => `${g.leo.lean.team} ${sgn(g.leo.lean.line)}`);
  const picks = games.filter(isPick), pickList = picks.map(g => PKS.pickText(g).badge.replace(/^Pick /, "") );
  const first = games.map(g => g.tip_utc).sort()[0];
  const meta = memberMeta || { propCount: 0, refCount: 0, sample: null };
  const leoLeansData = E.loadNbaLeoLeans(date);
  const leoLeans = leoLeansData.calls || [];
  const llRec = leoLeansData.record || {};
  const MKT_TXT = { pts: "points", reb: "rebounds", ast: "assists", pra: "pts + reb + ast" };
  const fmtMoney = p => p == null ? "" : (p > 0 ? "+" : "") + p;
  const subParts = [
    picks.length ? `${picks.length} moneyline call${picks.length === 1 ? "" : "s"} (${pickList.join(", ")})` : "",
    leoLeans.length ? `${leoLeans.length} Leo Lean${leoLeans.length === 1 ? "" : "s"}` : ""
  ].filter(Boolean);
  const subject = subParts.length
    ? `Leo NBA card, ${nice}: ${games.length} game${games.length === 1 ? "" : "s"}, ${subParts.join(" + ")}`
    : `Leo NBA card, ${nice}: ${games.length} game${games.length === 1 ? "" : "s"}, spreads & injuries`;
  const WATCH = memberLine ? watchNote(games) : "";
  const callLine = (who, bet, leo) => `<tr><td style="padding:10px 14px;border-top:1px solid #E6D9B4">
      <div style="font-family:${SANS};font-size:16px;font-weight:800;color:${T.text}">${who}</div>
      <div style="font-family:${SANS};font-size:15px;color:${T.text};margin-top:2px">${bet}</div>
      <div style="font-family:${SANS};font-size:14px;font-weight:800;color:${T.good};margin-top:2px">${leo}</div></td></tr>`;
  const officialRows = [
    ...picks.map(g => callLine(`${esc(PKS.pickText(g).badge.replace(/^Pick /, ""))} <span style="font-weight:600;color:${T.dim}">to win</span>`,
      `${esc(g.away_name || g.away)} at ${esc(g.home_name || g.home)} &middot; ${esc(tip(g.tip_utc))}`,
      `Leo gives them ${Math.round(g.leo.pick ? g.leo.pick.p * 100 : Math.max(g.leo.p_home, g.leo.p_away) * 100)}% to win`))
  ];
  const officialPanel = officialRows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;background:#FBF3DC;border:2px solid ${T.gold};border-radius:14px"><tr><td style="padding:14px 14px 4px;font-family:${SANS};font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#7A5D14">Tonight&rsquo;s moneyline calls (${officialRows.length})</td></tr>${officialRows.join("")}<tr><td style="padding:6px 14px 12px;font-family:${SANS};font-size:12px;color:${T.dim}">Frozen before tip and graded tomorrow morning. <a href="${SITE}/nba/tools/player-props/" style="color:${T.navy};font-weight:700;text-decoration:none">Free NBA player props &rarr;</a></td></tr></table>`
    : "";
  const leoLeanRows = leoLeans.map(c => {
    const side = String(c.side || "").toLowerCase() === "under" ? "Under" : "Over";
    const mkt = MKT_TXT[String(c.market || "").toLowerCase()] || String(c.market || "").toUpperCase();
    const matchTxt = c.team_name && c.opp_name ? `${c.team_name} ${c.home ? "vs" : "at"} ${c.opp_name}` : `${c.team || ""} ${c.home ? "vs" : "at"} ${c.opp || ""}`;
    return callLine(
      `${esc(c.player)} <span style="font-weight:600;color:${T.dim}">&middot; ${side} ${esc(c.line)} ${esc(mkt)} (${esc(fmtMoney(c.price))})</span>`,
      `${esc(matchTxt)} &middot; <span style="white-space:nowrap">${esc(tip(c.tip_utc))}</span>`,
      `Leo projects ${Number(c.proj).toFixed(1)}`
    );
  });
  const leoLeansPanel = leoLeanRows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;background:#FBF7EE;border:1px solid ${T.border};border-radius:14px"><tr><td style="padding:14px 14px 4px;font-family:${SANS};font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${T.navy}">Tonight&rsquo;s Leo Leans (${leoLeanRows.length})</td></tr>${leoLeanRows.join("")}<tr><td style="padding:6px 14px 12px;font-family:${SANS};font-size:12px;color:${T.dim}">Each game&rsquo;s leans settle 90 minutes before tip and grade tomorrow morning. <a href="${SITE}/nba/scoreboard/" style="color:${T.navy};font-weight:700;text-decoration:none">Track live on Scoreboard &rarr;</a></td></tr></table>`
    : "";
  const tilesArr = [
    { label: "Games", value: games.length, sub: first ? `first tip ${esc(tip(first))}` : esc(nice.split(",")[0]) },
    llRec.graded
      ? { label: "Leo Leans", value: `${llRec.won}-${llRec.lost}`, sub: `${llRec.units > 0 ? "+" : ""}${Number(llRec.units).toFixed(2)}u (${llRec.graded} graded)` }
      : { label: "Free tools", value: "Live", sub: "projections &amp; injuries" }
  ];
  const mlPaused = PKS.isMlPaused(date);
  if (!mlPaused && (picks.length || (record && record.n && +record.units >= 0))) {
    tilesArr.push({
      label: "Leo ML Picks",
      value: record && record.n ? `${record.won}-${record.lost}` : "0-0",
      sub: record && record.n ? `${record.units > 0 ? "+" : ""}${(+record.units).toFixed(2)}u (${record.n < 50 ? `${record.n} of 50` : `${record.n} graded`})` : "graded tomorrow"
    });
    tilesArr.push(meta.refCount
      ? { label: "Ref crews", value: meta.refCount, sub: "splits in Member Brief" }
      : { label: "Free tools", value: "Live", sub: "projections &amp; injuries" });
  }
  const counts = loadSlateMemberCounts(date);
  const slateGames = counts.games || games.length;
  const hasRichSlate = Boolean(memberLine && (counts.topEdge || counts.topProps || counts.traps || counts.stepUps));
  const hasSample = Boolean(memberLine && (hasRichSlate || meta.sample));
  const buildMemberFomoCard = () => {
    const e = counts.topEdge;
    const tr = counts.topTrap;
    const mktTxt = e ? (e.market_label || String(e.market || "").toUpperCase()) : "";
    const sideTxt = e ? (String(e.side || "").toLowerCase() === "under" ? "Under" : "Over") : "";
    const gapNum = e && e.gap != null ? `${Number(e.gap) >= 0 ? "+" : ""}${Number(e.gap).toFixed(1)} ${mktTxt}` : "Edge";
    const statParts = [];
    if (counts.topProps) statParts.push(`${counts.topProps} prop edges`);
    if (counts.stepUps) statParts.push(`${counts.stepUps} step-ups`);
    if (counts.traps) statParts.push(`${counts.traps} traps`);
    const countLine = statParts.length ? statParts.join(" &middot; ") : `${slateGames}-game Member Brief`;
    const lockedCount = Math.max(0, counts.topProps - (e ? 1 : 0));
    const lockedTitle = lockedCount && counts.traps
      ? `${lockedCount} more prop edges + ${counts.traps} trap flags`
      : lockedCount
        ? `${lockedCount} more prop edges + injury step-ups`
        : `Full prop edges, injury step-ups & trap flags`;
    const leansPrefix = leoLeans.length ? `${leoLeans.length} Leo Leans, ` : "";
    const lockedSub = tr && tr.player
      ? `Includes ${leansPrefix}${tr.player} (${tr.team_nick || tr.team || "NBA"}) trap warning &amp; injury step-ups.`
      : `Includes ${leansPrefix}full game breakdowns and the live Lab board.`;
    const unlockedRow = e ? `
      <tr>
        <td style="padding:12px 16px;border-top:1px solid rgba(255,255,255,.12)">
          ${tbl(`<tr>
            <td style="vertical-align:top;padding-right:8px;font-family:${SANS}">
              <div style="font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:${T.gold}">Unlocked tonight</div>
              <div style="font-size:14px;font-weight:700;color:#FFFFFF;margin-top:3px">${esc(e.player)} ${esc(sideTxt)} ${esc(e.line)} ${esc(mktTxt)}</div>
              <div style="font-size:12px;color:#C8D1DC;margin-top:2px">Leo ${Number(e.proj).toFixed(1)}${e.l5_avg != null ? ` &middot; L5 avg ${Number(e.l5_avg).toFixed(1)}` : ""}${e.team_nick ? ` &middot; ${esc(e.team_nick)}` : ""}</div>
            </td>
            <td align="right" valign="top" style="white-space:nowrap">
              <span style="display:inline-block;padding:4px 9px;border-radius:999px;background:rgba(201,168,76,.18);border:1px solid rgba(201,168,76,.45);font-family:${SANS};font-size:11px;font-weight:700;color:${T.gold};white-space:nowrap">${esc(gapNum)}</span>
            </td>
          </tr>`)}
        </td>
      </tr>` : "";
    const lockedRow = `
      <tr>
        <td style="padding:12px 16px;border-top:1px solid rgba(255,255,255,.12)">
          ${tbl(`<tr>
            <td style="vertical-align:top;padding-right:8px;font-family:${SANS}">
              <div style="font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#9EAAB8">Locked in Member Brief</div>
              <div style="font-size:14px;font-weight:700;color:#FFFFFF;margin-top:3px">${esc(lockedTitle)}</div>
              <div style="font-size:12px;color:#C8D1DC;margin-top:2px">${lockedSub}</div>
            </td>
            <td align="right" valign="top" style="white-space:nowrap">
              <span style="display:inline-block;padding:4px 9px;border-radius:999px;background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.22);font-family:${SANS};font-size:11px;font-weight:700;color:#E8EEF4;white-space:nowrap">Members</span>
            </td>
          </tr>`)}
        </td>
      </tr>`;
    return tbl(`
      <tr>
        <td style="padding:14px 16px 12px;font-family:${SANS}">
          ${tbl(`<tr>
            <td style="vertical-align:middle">
              <div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${T.gold}">Inside tonight&rsquo;s Member Brief</div>
              <div style="font-size:13px;font-weight:600;color:#E8EEF4;margin-top:3px">${countLine}</div>
            </td>
            <td align="right" valign="middle" style="white-space:nowrap">
              <span style="display:inline-block;padding:3px 9px;border-radius:999px;background:rgba(255,255,255,.09);font-family:${SANS};font-size:11px;font-weight:600;color:#C8D1DC;white-space:nowrap">${slateGames}-game slate</span>
            </td>
          </tr>`)}
        </td>
      </tr>
      ${unlockedRow}
      ${lockedRow}
      <tr>
        <td align="center" style="padding:14px 16px 16px;border-top:1px solid rgba(255,255,255,.12);font-family:${SANS};text-align:center">
          <a href="${SITE}/membership/#join" style="display:inline-block;background:${T.gold};color:${T.navy};text-decoration:none;font-family:${SANS};font-size:14px;font-weight:800;padding:12px 24px;border-radius:999px">${MEMBER_CTA}</a>
          <div style="font-size:12px;color:#B8C4D2;margin-top:8px">$0 for 7 days, then $10/wk. Final-only wave alerts 90m before each tip.</div>
        </td>
      </tr>
    `, `background:${T.navy};border:1px solid ${T.navy};border-radius:18px;margin:0 0 18px`);
  };
  const samplePanel = hasRichSlate
    ? buildMemberFomoCard()
    : (memberLine && meta.sample)
      ? E.panel("Inside tonight&rsquo;s Member Brief (1 unlocked game)",
          meta.sample.html +
          `<div style="margin-top:12px;padding-top:10px;border-top:1px solid ${T.border};font-family:${SANS};font-size:13px;line-height:1.5;color:${T.text}">${esc(memberTodayLine(games, picks, meta, date))}<br>` +
          `<a href="${SITE}/membership/#join" style="display:inline-block;margin-top:10px;background:${T.navy};color:#ffffff;text-decoration:none;font-weight:800;font-size:14px;padding:11px 22px;border-radius:999px">${MEMBER_CTA}</a>` +
          `<div style="font-size:12px;color:${T.dim};margin-top:6px">$0 for 7 days, then $10/wk. Cancel anytime.</div></div>`)
      : "";
  const renderedCards = GC.sortCards(games.map(g =>
    GC.fromNbaGame({ ...g, url: g.url || URLS.gamePath({ ...g, date: g.date || date }) }, doc)
  ), "edge").map(c => GC.renderEmailCard(c, { site: SITE })).join("");
  const yest = E.yesterdayBanner("nba", date);
  const subMetaParts = [
    `${games.length} upcoming game${games.length === 1 ? "" : "s"}`,
    first ? `First tip ${tip(first)}` : ""
  ].filter(Boolean);
  const openHero = tbl(`<tr><td align="center" style="padding:4px 12px 16px;font-family:${SANS};text-align:center">
    <div style="font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${T.goldDeep}">Leo NBA &middot; ${esc(nice)}</div>
    <div style="font-family:${E.SERIF};font-size:32px;line-height:1.12;font-weight:600;color:${T.text};margin:8px 0 8px">Tonight&rsquo;s free NBA card</div>
    <div style="font-size:13px;line-height:1.5;color:${T.dim}">${esc(subMetaParts.join(" · "))}</div>
  </td></tr>`, "margin:0 0 2px");
  const watchClean = WATCH ? (() => { const s = WATCH.replace(/^Watch:\s*/i, ""); return s ? s.charAt(0).toUpperCase() + s.slice(1) : ""; })() : "";
  const watchBlock = watchClean
    ? `<div style="font-family:${SANS};font-size:13px;line-height:1.55;color:${T.dim};text-align:center;padding:2px 12px 14px"><b style="color:${T.text}">One to watch:</b> ${esc(watchClean)}</div>`
    : "";
  const slateHeading = `<div style="font-family:${SANS};font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${T.dim};text-align:center;padding:12px 0 10px;border-top:1px solid ${T.border};margin-top:2px">Free slate projections (${games.length} game${games.length === 1 ? "" : "s"})</div>`;
  const bottomCta = memberLine
    ? tbl(`<tr><td align="center" style="padding:14px 16px;font-family:${SANS};font-size:13px;line-height:1.5;color:${T.dim};text-align:center">${winLine ? `<div style="font-weight:700;color:${T.text};margin-bottom:4px">${esc(winLine)}</div>` : ""}<a href="${SITE}/membership/#join" style="color:${T.navy};font-weight:800;text-decoration:none">${MEMBER_CTA} &rarr;</a> &nbsp;&middot;&nbsp; <a href="${SITE}/membership/#samples" style="color:${T.dim};font-weight:600;text-decoration:underline">Sample brief</a><div style="font-size:12px;color:${T.dim};margin-top:4px">$0 for 7 days, then $10/wk. Cancel anytime.</div></td></tr>`, `background:${T.card};border:1px solid ${T.border};border-radius:14px;margin:0 0 16px`)
    : "";
  const body = [
    E.header("NBA"),
    openHero,
    yest.html,
    samplePanel,
    officialPanel,
    watchBlock,
    slateHeading,
    renderedCards,
    bottomCta,
    E.footer({
      links: [[`${SITE}/nba/scoreboard/`, "Live scores"], [`${SITE}/nba/double-doubles/`, "Double-Doubles"], [`${SITE}/nba/tools/player-props/`, "Free player props"], [`${SITE}/nba/results/`, "Graded record"]],
      note: "Projections stay free. Every number freezes before tip and stays on the public record."
    })
  ].join("\n");
  const preheader = subParts.length
    ? `Leo NBA card: ${subParts.join(" + ")} plus full slate projections.`
    : `Free NBA win chances, spreads, and injury reads for all ${games.length} games tonight.`;
  const html = E.shell({ title: subject, preheader, body });
  const text = [`Leo NBA free card, ${nice}`, "",
    ...(yest.text ? [yest.text, ""] : []),
    picks.length
      ? `Leo Picks (moneyline): ${pickList.join(", ")}. Graded at this price.`
      : `Pre-tip projections and injury reads for all ${games.length} games tonight. Free player props: ${SITE}/nba/tools/player-props/`,
    ...(hasRichSlate ? [
      "",
      `INSIDE TONIGHT'S MEMBER BRIEF (${counts.topProps} prop edges, ${counts.stepUps} step-ups, ${counts.traps} traps${leoLeans.length ? `, ${leoLeans.length} Leo Leans` : ""})`,
      ...(counts.topEdge ? [`Unlocked tonight: ${counts.topEdge.player} ${String(counts.topEdge.side || "").toLowerCase() === "under" ? "Under" : "Over"} ${counts.topEdge.line} ${counts.topEdge.market_label || String(counts.topEdge.market || "").toUpperCase()} (Leo ${Number(counts.topEdge.proj).toFixed(1)})`] : []),
      `${MEMBER_CTA} ($0 for 7 days, then $10/wk): ${SITE}/membership/#join`
    ] : (hasSample && meta.sample ? ["", "INSIDE TONIGHT'S MEMBER BRIEF (1 UNLOCKED GAME)", meta.sample.text] : [])),
    ...(WATCH ? ["", WATCH] : []),
    "",
    ...games.map(g => { const L = g.leo;
      return `${tip(g.tip_utc)}  ${g.away} at ${g.home}  ${PKS.pickText(g) && PKS.pickText(g).ok ? PKS.pickText(g).badge.toUpperCase() : "Projection"}\n  Leo win chance: ${g.away} ${Math.round(L.p_away * 100)}%, ${g.home} ${Math.round(L.p_home * 100)}%\n  ${pageUrl(g, date)}\n`; }),
    ...(memberLine ? ["", ...(winLine ? [winLine] : []), memberTodayLine(games, picks, meta, date), `${MEMBER_CTA}: ${SITE}/membership/#join`, `Sample brief: ${SITE}/membership/#samples`] : []),
    "", `Live scores: ${SITE}/nba/scoreboard/`, `Double-Doubles: ${SITE}/nba/double-doubles/`, `Free player props: ${SITE}/nba/tools/player-props/`, `Graded record: ${SITE}/nba/results/`, "Analysis only, not betting advice. 21+. 1-800-MY-RESET.",
    ...((process.env.EMAIL_POSTAL_ADDRESS || "").trim() ? [(process.env.EMAIL_POSTAL_ADDRESS || "").trim()] : []), 'Reply "unsubscribe" to stop these.'].join("\n").replace(/&mdash;/g, "-").replace(/&rsquo;/g, "'");
  return { subject, html, text, leans: leanList };
}

module.exports = { build, MEMBER_LINE, COLOR };
