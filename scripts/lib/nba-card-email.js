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
const pct = p => p == null ? "&mdash;" : Math.round(p * 100) + "%";
const sgn = v => v == null ? "&mdash;" : v === 0 ? "PK" : (v > 0 ? "+" : "") + v;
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
    ${tbl(`<tr>${box("Leo spread", LS == null ? "&mdash;" : esc(NW.favLine(g, LS)), "Leo projected margin", true)}${box("The Line", mk.home_spread == null ? "&mdash;" : esc(NW.favLine(g, mk.home_spread)), mk.p_home != null ? `market ${esc(g.home)} ${pct(mk.p_home)}` : "&nbsp;")}${box(PKS.callBox(g).upset ? "Upset Options" : "Call", esc(PKS.callBox(g).value), esc(PKS.callBox(g).sub))}</tr>`)}
    ${PT ? `<div style="font-family:${SANS};font-size:14px;line-height:1.5;color:${T.text};${PT.ok ? `background:${T.leanBg};font-weight:700;` : PT.upset ? `background:#FBF5E4;border:1px solid #C9A84C;font-weight:600;` : `color:${T.dim};`}border-radius:10px;padding:${PT.ok || PT.upset ? "9px 12px" : "0"};margin-top:12px">${esc(PT.line)}</div>` : ""}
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
const MEMBER_LINE = "Members get the reasoning behind every call and every miss explained the next morning.";
const MEMBER_CTA = "Start a 7 day free trial (then $10 a week)";
function memberTodayLine(games, picks, memberMeta = {}) {
  const gCount = games.length;
  const pCount = picks.length;
  const propCount = memberMeta.propCount || 0;
  const refCount = memberMeta.refCount || 0;
  const totalCalls = pCount + propCount;
  const callBits = [
    pCount ? `${pCount} moneyline pick${pCount === 1 ? "" : "s"}` : "",
    propCount ? `${propCount} official player prop call${propCount === 1 ? "" : "s"}` : ""
  ].filter(Boolean).join(" and ");
  const refPart = refCount ? ` and ${refCount} referee crew splits` : "";
  return `Members also get the full breakdown behind every call, active injury weights${refPart} on ${gCount === 1 ? "the game" : `all ${gCount} games`}, plus tomorrow morning's miss review.`;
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
  const propCount = meta.propCount || 0;
  const subject = picks.length
    ? `Leo NBA card, ${nice}: ${games.length} game${games.length === 1 ? "" : "s"}, ${picks.length} pick${picks.length === 1 ? "" : "s"} (${pickList.join(", ")})${propCount ? ` + ${propCount} prop calls` : ""}`
    : propCount
      ? `Leo NBA card, ${nice}: ${games.length} game${games.length === 1 ? "" : "s"} (${propCount} lean${propCount === 1 ? "" : "s"})`
      : `Leo NBA card, ${nice}: ${games.length} game${games.length === 1 ? "" : "s"}, full slate read`;
  const WATCH = memberLine ? watchNote(games) : "";
  // Every official call in one gold block at the top (Lynold, 2026-12-17: the email is "to provide the reader with
  // some betting insight based on what leo projects"; official calls must not blend into the background).
  const MKT = { pts: "points", reb: "rebounds", ast: "assists", pra: "points, rebounds and assists", "3pm": "threes" };
  const am = v => v == null ? "" : (v > 0 ? "+" : "") + v;
  const propCalls = (() => { try { return JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "..", "data/nba/prop-picks", `${date}.json`), "utf8")).calls || []; } catch (e) { return []; } })()
    .filter(c => !c.result || c.result === "pending");
  // Free email shows game picks + up to 2 featured prop leans (Lynold, 2026-12-23);
  // paid members get the full Best Leans Priority Card, Max Playable Price, and full game-by-game reasoning.
  const featuredFreeProps = propCalls
    .slice()
    .sort((a, b) => Number(b.lean_score || Math.abs(b.gap || 0)) - Number(a.lean_score || Math.abs(a.gap || 0)))
    .slice(0, 2);
  const hiddenPropCount = Math.max(0, propCalls.length - featuredFreeProps.length);
  const callLine = (who, bet, leo) => `<tr><td style="padding:10px 14px;border-top:1px solid #E6D9B4">
      <div style="font-family:${SANS};font-size:16px;font-weight:800;color:${T.text}">${who}</div>
      <div style="font-family:${SANS};font-size:15px;color:${T.text};margin-top:2px">${bet}</div>
      <div style="font-family:${SANS};font-size:14px;font-weight:800;color:${T.good};margin-top:2px">${leo}</div></td></tr>`;
  const gameOfProp = c => games.find(g => String(g.id || g.game_id) === String(c.game_id)) || games.find(g => [g.home, g.away].includes(c.team));
  const officialRows = [
    ...picks.map(g => callLine(`${esc(PKS.pickText(g).badge.replace(/^Pick /, ""))} <span style="font-weight:600;color:${T.dim}">to win</span>`,
      `${esc(g.away_name || g.away)} at ${esc(g.home_name || g.home)} &middot; ${esc(tip(g.tip_utc))}`,
      `Leo gives them ${Math.round(g.leo.pick ? g.leo.pick.p * 100 : Math.max(g.leo.p_home, g.leo.p_away) * 100)}% to win`)),
    ...featuredFreeProps.sort((a, b) => String(a.tip_utc).localeCompare(String(b.tip_utc))).map(c => { const g = gameOfProp(c);
      return callLine(`${esc(c.player)} <span style="font-weight:600;color:${T.dim}">(${esc(GC.nbaNick(c.team))}${g ? ` &middot; ${esc(GC.nbaNick(g.away, g.away_name))} at ${esc(GC.nbaNick(g.home, g.home_name))}` : ""})</span>`,
        `${c.side === "under" ? "Under" : "Over"} ${esc(c.line)} ${esc(MKT[c.market] || c.market)} at ${esc(am(c.price))}`,
        `Leo projects ${esc(c.proj)}`); })
  ];
  const freeUpsellRow = hiddenPropCount > 0
    ? `<tr><td style="padding:10px 14px;border-top:1px solid #E6D9B4;background:#FAF4E1;font-family:${SANS};font-size:13px;line-height:1.5;color:${T.text}"><b>+${hiddenPropCount} more leans on tonight&rsquo;s slate.</b> Paid members get the full Best Leans Priority Card, Max Playable Price ceilings, and full game-by-game reasoning in the Member Brief &amp; Member Hub. <a href="${SITE}/membership/#join" style="color:${T.navy};font-weight:800;text-decoration:none">Start 7-day free trial &rarr;</a></td></tr>`
    : "";
  const officialPanel = officialRows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;background:#FBF3DC;border:2px solid ${T.gold};border-radius:14px"><tr><td style="padding:14px 14px 4px;font-family:${SANS};font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#7A5D14">&#9733; Tonight&rsquo;s featured picks &amp; leans (${officialRows.length})</td></tr>${officialRows.join("")}${freeUpsellRow}<tr><td style="padding:6px 14px 12px;font-family:${SANS};font-size:12px;color:${T.dim}">Locked before tip at the price shown and graded in public the next morning, wins and losses. <a href="${SITE}/nba/tools/player-props/" style="color:${T.navy};font-weight:700;text-decoration:none">See full public board &rarr;</a></td></tr></table>`
    : "";
  const tilesArr = [
    { label: "Games", value: games.length, sub: first ? `first tip ${esc(tip(first))}` : esc(nice.split(",")[0]) },
    propCount && !picks.length
      ? { label: "Official prop calls", value: propCount, sub: "points, rebounds, assists" }
      : { label: "Leo Picks", value: picks.length, sub: "moneyline, graded" }
  ];
  if (picks.length || (record && record.n && +record.units >= 0)) {
    tilesArr.push({
      label: "Leo ML Picks so far",
      value: record && record.n ? `${record.won}-${record.lost}` : "0-0",
      sub: record && record.n ? `${record.units > 0 ? "+" : ""}${(+record.units).toFixed(2)} units (${record.n < 50 ? `${record.n} of 50 graded` : `${record.n} graded`})` : "first picks graded tomorrow"
    });
  } else if (meta.refCount) {
    tilesArr.push({ label: "Referee crews", value: meta.refCount, sub: "ATS and O/U splits in brief" });
  }
  const samplePanel = (memberLine && meta.sample)
    ? E.panel("Inside tonight&rsquo;s Member Brief (1 unlocked game)",
        meta.sample.html +
        `<div style="margin-top:12px;padding-top:10px;border-top:1px solid ${T.border};font-family:${SANS};font-size:13px;line-height:1.5;color:${T.text}">${esc(memberTodayLine(games, picks, meta))}<br>` +
        `<a href="${SITE}/membership/#join" style="display:inline-block;margin-top:8px;background:${T.navy};color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:10px 16px;border-radius:10px">${MEMBER_CTA} &rarr;</a></div>`)
    : "";
  const renderedCards = GC.sortCards(games.map(g => {
    const gProps = propCalls
      .filter(c => String(c.game_id) === String(g.game_id) || [g.home, g.away].includes(c.team))
      .map(c => `${c.player} ${c.side === "under" ? "Under" : "Over"} ${c.line} ${MKT[c.market] || c.market} (${am(c.price)})`);
    return GC.fromNbaGame({ ...g, url: g.url || URLS.gamePath({ ...g, date: g.date || date }) }, doc, { extraCalls: gProps });
  }), "edge").map(c => GC.renderEmailCard(c, { site: SITE })).join("");
  const yest = E.yesterdayBanner("nba", date);
  const body = [
    E.header("NBA"),
    E.hero({
      eyebrow: `Leo NBA &middot; ${esc(nice)}`,
      title: `Tonight&rsquo;s card: ${games.length} game${games.length === 1 ? "" : "s"}`,
      subtitle: "Leo&rsquo;s win chance and spread for every game, with the market line beside it. Every call is frozen before tip and graded in public the next morning.",
      chips: ["&#127936; Full slate", "&#129657; Injury report built in", "&#128274; Frozen before tip"]
    }),
    yest.html,
    E.tiles(tilesArr),
    officialPanel,
    samplePanel,
    (WATCH ? E.panel("One to watch", `<div style="font-family:${SANS};font-size:15px;line-height:1.5;color:${T.text}">${esc(WATCH.replace(/^Watch: /, ""))}</div>`) : ""),
    renderedCards,
    // Free list only (HO-0061 item 3): one line pointing to the member emails.
    memberLine ? tbl(`<tr><td style="padding:14px 16px;font-family:${SANS};font-size:15px;line-height:1.55;color:${T.text}">${winLine ? `<b>${winLine}</b><br>` : ""}${esc(memberTodayLine(games, picks, meta))}<br><a href="${SITE}/membership/#join" style="color:${T.navy};font-weight:800;text-decoration:none">${MEMBER_CTA} &rarr;</a> &nbsp;&middot;&nbsp; <a href="${SITE}/membership/#samples" style="color:${T.dim};font-weight:700;text-decoration:underline">Read a real Member Brief sample</a></td></tr>`, `background:${T.heroBg};border:1px solid ${T.border};border-radius:16px;margin:0 0 16px`) : "",
    E.footer({
      links: [[`${SITE}/nba/scoreboard/`, "Live scores and every card"], [`${SITE}/nba/results/`, "Leo&rsquo;s graded record"]],
      note: "Every number is frozen before tip and graded on the site, wins and losses alike."
    })
  ].join("\n");
  const preheader = picks.length
    ? `Leo Picks: ${pickList.join(", ")}.${propCount ? ` Plus ${propCount} leans tonight.` : ""}`
    : propCount
      ? `${propCount} player leans tonight, each with Leo's projection.`
      : "Leo's win chance and spread on every game tonight, plus 1 unlocked Member Brief breakdown.";
  const html = E.shell({ title: subject, preheader, body });
  const text = [`Leo NBA card, ${nice}`, "",
    picks.length
      ? `Leo Picks (moneyline): ${pickList.join(", ")}. Graded at this price.`
      : `No moneyline Leo Picks tonight.${propCount ? ` Plus ${propCount} leans, each with Leo's projection, on the site.` : ""}`,
    ...(memberLine && meta.sample ? ["", "INSIDE TONIGHT'S MEMBER BRIEF (1 UNLOCKED GAME)", meta.sample.text] : []),
    ...(WATCH ? ["", WATCH] : []),
    "",
    ...games.map(g => { const L = g.leo;
      return `${tip(g.tip_utc)}  ${g.away} at ${g.home}  ${[PKS.pickText(g) && PKS.pickText(g).ok ? PKS.pickText(g).badge.toUpperCase() : "", L.lean ? `LEAN ${L.lean.team} ${sgn(L.lean.line)}` : ""].filter(Boolean).join("  ") || "No call"}\n  Leo win chance: ${g.away} ${Math.round(L.p_away * 100)}%, ${g.home} ${Math.round(L.p_home * 100)}%\n  ${pageUrl(g, date)}\n`; }),
    ...(memberLine ? ["", ...(winLine ? [winLine] : []), memberTodayLine(games, picks, meta), `${MEMBER_CTA}: ${SITE}/membership/#join`, `Read a real Member Brief sample: ${SITE}/membership/#samples`] : []),
    "", `Every card: ${SITE}/nba/scoreboard/`, `Full graded record: ${SITE}/nba/results/`, "Leo Picks are a public test, not bets. Analysis only, not betting advice. 21+. 1-800-MY-RESET.",
    ...((process.env.EMAIL_POSTAL_ADDRESS || "").trim() ? [(process.env.EMAIL_POSTAL_ADDRESS || "").trim()] : []), 'Reply "unsubscribe" to stop these.'].join("\n").replace(/&mdash;/g, "-").replace(/&rsquo;/g, "'");
  return { subject, html, text, leans: leanList };
}

module.exports = { build, MEMBER_LINE, COLOR };
