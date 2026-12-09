/**
 * More on every NBA game page (Lynold, 2026-11-24: "make the analysis page
 * better, make it content rich"): a team stat comparison, head to head and
 * rest, and a short FAQ with FAQPage markup. Display only: nothing here feeds
 * Leo's numbers, and the sportsbook line is shown as the market, never an input.
 *
 * Sources, all already in the repo:
 *   data/nba/team-stats.json          record, home and road, last 10, pace, ratings
 *   scripts/lib/nba-team-analysis.js  shooting from the saved ESPN box scores
 *   data/nba/schedule.json            this season's finals and the schedule (rest)
 *   data/nba/last-season-games.json   last season's finals (scripts/build-nba-last-season.js)
 */
const fs = require("fs");
const path = require("path");
const URLS = require("./nba-urls");
const WHY = require("./nba-why");
const PKS = require("./nba-picks");
const DIR = path.join(__dirname, "..", "..", "data", "nba");

const load = f => { try { return JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")); } catch (e) { return null; } };
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const STATS = load("team-stats.json");
const SCHED = load("schedule.json");
const LAST = load("last-season-games.json");
let ANALYSIS;
const analysis = () => {
  if (ANALYSIS === undefined) { try { ANALYSIS = require("./nba-team-analysis").build(); } catch (e) { ANALYSIS = null; } }
  return ANALYSIS;
};

const day = d => Date.parse(d + "T12:00:00Z") / 864e5;
const short = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const longD = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const f1 = x => x == null || !Number.isFinite(+x) ? "&mdash;" : (+x).toFixed(1);
const pc = x => x == null || !Number.isFinite(+x) ? "&mdash;" : (x * 100).toFixed(1) + "%";
const rec = r => r ? `${r.w}-${r.l}` : "&mdash;";
const sg = x => x == null ? "&mdash;" : (x > 0 ? "+" : "") + (+x).toFixed(1);
const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");

/** League rank of a team on one number, 1 = best. */
function rank(team, key, higherBetter = true) {
  const rows = ((STATS && STATS.teams) || []).filter(t => t[key] != null);
  const me = rows.find(t => t.team === team); if (!me) return null;
  return 1 + rows.filter(t => higherBetter ? t[key] > me[key] : t[key] < me[key]).length;
}
const teamRow = ab => ((STATS && STATS.teams) || []).find(t => t.team === ab) || null;

/* ---------- Team stat comparison ---------- */

function statTable(g) {
  const A = teamRow(g.away), H = teamRow(g.home);
  if (!A || !H) return "";
  const an = analysis(), As = an && an.teams[g.away] && an.teams[g.away].shooting, Hs = an && an.teams[g.home] && an.teams[g.home].shooting;
  const NAraw = URLS.nick(g.away, g.away_name), NHraw = URLS.nick(g.home, g.home_name);
  const NA = esc(NAraw), NH = esc(NHraw);
  const favHome = g.leo && g.leo.p_home != null ? g.leo.p_home >= 0.5 : ((H.leo_rating || 0) >= (A.leo_rating || 0));
  const favNick = favHome ? NHraw : NAraw;

  const row = (label, a, h, fmt, higherBetter = true, note = "") => {
    const ok = a != null && h != null && a !== h, aw = ok && (higherBetter ? a > h : a < h);
    return `<tr><td class="${ok && aw ? "lead" : ""}">${fmt(a)}</td><th>${label}${note ? `<span>${note}</span>` : ""}</th><td class="${ok && !aw ? "lead" : ""}">${fmt(h)}</td></tr>`;
  };
  const txt = (a, h, label, note = "") => `<tr><td>${a}</td><th>${label}${note ? `<span>${note}</span>` : ""}</th><td>${h}</td></tr>`;
  const rk = (ab, key, hb) => { const r = rank(ab, key, hb); return r ? ord(r) : "&mdash;"; };
  const through = STATS.data_through ? short(STATS.data_through) : "";

  const rDiff = (H.leo_rating != null && A.leo_rating != null) ? (H.leo_rating - A.leo_rating) : ((H.margin || 0) - (A.margin || 0));
  const rLead = Math.abs(rDiff) < 1.2 ? null : (rDiff > 0 ? NHraw : NAraw);
  const verdict = rLead ? `Edge: ${rLead} (+${Math.abs(rDiff).toFixed(1)} net)` : "Even Team Profile";
  const pillCls = rLead ? (rLead === favNick ? "fav" : "dog") : "even";

  const lenses = [];
  // 1. Offense vs Defense clash
  if (A.off_rtg != null && H.def_rtg != null && H.off_rtg != null && A.def_rtg != null) {
    const aNet = A.off_rtg - A.def_rtg, hNet = H.off_rtg - H.def_rtg;
    const netLead = Math.abs(hNet - aNet) < 1.5 ? null : (hNet > aNet ? NHraw : NAraw);
    const aOffR = rk(g.away, "off_rtg", true), hDefR = rk(g.home, "def_rtg", false);
    const hOffR = rk(g.home, "off_rtg", true), aDefR = rk(g.away, "def_rtg", false);
    lenses.push({
      title: "Offense vs Defense Efficiency",
      badge: netLead ? `${netLead} +${Math.abs(hNet - aNet).toFixed(1)} NetRtg` : "Even efficiency",
      cls: netLead ? (netLead === favNick ? "fav" : "dog") : "even",
      text: `${NAraw} offense (${f1(A.off_rtg)}, ${aOffR}) faces ${NHraw} defense (${f1(H.def_rtg)}, ${hDefR}). ${NHraw} offense (${f1(H.off_rtg)}, ${hOffR}) faces ${NAraw} defense (${f1(A.def_rtg)}, ${aDefR}).`
    });
  }
  // 2. Pace & Total Lens
  if (A.pace != null && H.pace != null) {
    const avgPace = ((A.pace + H.pace) / 2).toFixed(1);
    const fast = Math.abs(A.pace - H.pace) >= 2.0 ? (A.pace > H.pace ? NAraw : NHraw) : null;
    const combPpg = (A.ppg != null && H.ppg != null) ? (A.ppg + H.ppg).toFixed(1) : null;
    const mktTot = g.market && g.market.total != null ? Number(g.market.total) : null;
    const paceLabel = Number(avgPace) >= 101 ? "Fast tempo (Over-friendly)" : Number(avgPace) <= 97.5 ? "Grind pace (Under-friendly)" : "Mid-tempo game";
    lenses.push({
      title: "Pace & Scoring Tempo (Total)",
      badge: `Avg ${avgPace} poss/g`,
      cls: Number(avgPace) >= 101 || Number(avgPace) <= 97.5 ? "fav" : "even",
      text: `${paceLabel}: ${NAraw} play at ${f1(A.pace)} vs ${NHraw} at ${f1(H.pace)}${fast ? ` (${fast} push faster by ${Math.abs(A.pace - H.pace).toFixed(1)})` : ""}.${combPpg ? ` Combined scoring pace: ${combPpg} PPG${mktTot ? ` vs ${mktTot} market total` : ""}.` : ""}`
    });
  }
  // 3. Shooting, Glass & Turnovers (Four Factors & Props)
  if (As && Hs) {
    const toDiff = (As.tov != null && Hs.tov != null) ? (As.tov - Hs.tov) : 0; // positive = home cleaner
    const rebDiff = (As.reb != null && Hs.reb != null) ? (Hs.reb - As.reb) : 0;
    const rebLead = Math.abs(rebDiff) >= 1.5 ? (rebDiff > 0 ? NHraw : NAraw) : null;
    const toLead = Math.abs(toDiff) >= 1.0 ? (toDiff > 0 ? NHraw : NAraw) : null;
    const bits = [];
    if (As.three != null && Hs.three != null) bits.push(`3PT%: ${NAraw} ${pc(As.three)} vs ${NHraw} ${pc(Hs.three)}.`);
    if (As.reb != null && Hs.reb != null) bits.push(`Rebounds: ${NAraw} ${f1(As.reb)} vs ${NHraw} ${f1(Hs.reb)}/g${rebLead ? ` (${rebLead} glass edge)` : ""}.`);
    if (As.tov != null && Hs.tov != null) bits.push(`Turnovers: ${NAraw} ${f1(As.tov)} vs ${NHraw} ${f1(Hs.tov)}/g${toLead ? ` (${toLead} cleaner)` : ""}.`);
    lenses.push({
      title: "Shooting, Glass & Turnovers (Props)",
      badge: rebLead ? `${rebLead} +${Math.abs(rebDiff).toFixed(1)} REB` : (toLead ? `${toLead} ball security` : "Even four factors"),
      cls: (rebLead || toLead) ? ((rebLead || toLead) === favNick ? "fav" : "dog") : "even",
      text: bits.join(" ")
    });
  }

  const verdictTxt = (() => {
    const bits = [];
    if (rLead && rLead === favNick) bits.push(`Season efficiency backs the ${favNick} (+${Math.abs(rDiff).toFixed(1)} Leo net edge), supporting their win chance on both ends of the floor.`);
    else if (rLead) bits.push(`Full-season ratings lean ${rLead} (+${Math.abs(rDiff).toFixed(1)}), which signals caution before laying a heavy price on ${favNick} without checking tonight's injury report.`);
    else bits.push(`Both teams grade closely on season efficiency, putting extra weight on injuries, rest, and shooting variance.`);
    const sl = statLine(g, A, H);
    if (sl) bits.push(sl);
    return bits.join(" ");
  })();

  return `
  <section class="an-card" id="stats" aria-label="${NA} vs ${NH} team stats analysis">
    <div class="an-hdr">
      <div>
        <div class="an-eye">Decision Guide &middot; Efficiency, Pace, Shooting &amp; Turnovers</div>
        <h2 class="an-h" style="border:0;padding:0;margin:4px 0 0">${NA} vs ${NH} team stats</h2>
      </div>
      <span class="an-pill ${pillCls}">${esc(verdict)}</span>
    </div>
    <div class="an-body">
      <p class="an-purpose"><b>Why this section matters:</b> Offensive and Defensive Ratings drive side and spread value, Pace shapes the Over/Under, and 3PT shooting, rebounding, and turnovers expose upset risk and player prop lanes (PTS, REB, AST).</p>
      ${lenses.length ? `<div class="an-lenses">${lenses.map(it => `<div class="an-lens"><div class="an-lt"><b>${esc(it.title)}</b><span class="case-pill ${it.cls}">${esc(it.badge)}</span></div><p>${esc(it.text)}</p></div>`).join("")}</div>` : ""}
      <div class="card tbl" style="box-shadow:none"><table class="cmp">
        <thead><tr><th>${NA}</th><th>${through ? `Through ${esc(through)}` : "Metric"}</th><th>${NH}</th></tr></thead><tbody>
        ${txt(`<b>${rec(A)}</b>`, `<b>${rec(H)}</b>`, "Record")}
        ${txt(rec(A.away), rec(H.home), `Road / home`)}
        ${txt(rec(A.last10), rec(H.last10), "Last 10")}
        ${txt(esc(A.streak || ""), esc(H.streak || ""), "Streak")}
        ${row("Points scored", A.ppg, H.ppg, f1, true, "scoring pace")}
        ${row("Points allowed", A.opp_ppg, H.opp_ppg, f1, false, "lower = tougher defense")}
        ${row("Average margin", A.margin, H.margin, sg, true, "point differential / g")}
        ${row("Offensive rating", A.off_rtg, H.off_rtg, f1, true, `pts / 100 poss · ${rk(g.away, "off_rtg", true)} / ${rk(g.home, "off_rtg", true)}`)}
        ${row("Defensive rating", A.def_rtg, H.def_rtg, f1, false, `lower = better · ${rk(g.away, "def_rtg", false)} / ${rk(g.home, "def_rtg", false)}`)}
        ${txt(f1(A.pace), f1(H.pace), `Pace`, `possessions per 48 min`)}
        ${As && Hs ? `
        ${row("Field goal %", As.fg, Hs.fg, pc, true, "overall shot efficiency")}
        ${row("Three point %", As.three, Hs.three, pc, true, "perimeter variance")}
        ${row("Threes made / g", As.threes, Hs.threes, f1, true, "3PT volume")}
        ${row("Free throw %", As.ft, Hs.ft, pc, true, "late-game closing")}
        ${row("Rebounds / g", As.reb, Hs.reb, f1, true, "second-chance & REB props")}
        ${row("Assists / g", As.ast, Hs.ast, f1, true, "ball movement & AST props")}
        ${row("Turnovers / g", As.tov, Hs.tov, f1, false, "lower = fewer free possessions")}` : ""}
        ${txt(sg(A.leo_rating) + (A.leo_rank ? ` <span class="dim">(${ord(A.leo_rank)})</span>` : ""), sg(H.leo_rating) + (H.leo_rank ? ` <span class="dim">(${ord(H.leo_rank)})</span>` : ""), `Leo rating`, `overall net strength`)}
      </tbody></table></div>
      <div class="an-verdict"><b>Decision Takeaway:</b> ${esc(verdictTxt)} <a href="/nba/tools/player-props/" style="color:#E8CF86;font-weight:800;margin-left:6px">NBA Player Props &rarr;</a> &middot; <a href="/nba/stats/" style="color:#E8CF86;font-weight:800">All Team Stats &rarr;</a></div>
    </div>
  </section>`;
}

/** One plain sentence on where the matchup tilts, from the table. */
function statLine(g, A, H) {
  const NA = URLS.nick(g.away, g.away_name), NH = URLS.nick(g.home, g.home_name);
  const bits = [];
  if (A.off_rtg != null && H.def_rtg != null) {
    const ro = rank(g.away, "off_rtg", true), rd = rank(g.home, "def_rtg", false);
    if (ro && rd) bits.push(`The ${NA} offense (${ord(ro)}) faces the ${NH} defense (${ord(rd)}).`);
  }
  if (A.pace != null && H.pace != null && Math.abs(A.pace - H.pace) >= 2)
    bits.push(`${A.pace > H.pace ? NA : NH} play faster by ${Math.abs(A.pace - H.pace).toFixed(1)} possessions.`);
  return bits.join(" ");
}

/* ---------- Head to head and rest ---------- */

function seasonFinals() {
  const out = [];
  for (const d of (SCHED && SCHED.days) || []) for (const x of d.games) if (x.final && x.hs != null) out.push({ date: d.date, home: x.home, away: x.away, hs: x.hs, as: x.as });
  return out;
}
let FINALS;
const finals = () => FINALS || (FINALS = seasonFinals());

function meetings(g) {
  const pair = x => (x.home === g.home && x.away === g.away) || (x.home === g.away && x.away === g.home);
  return {
    now: finals().filter(x => pair(x) && x.date < g.date),
    last: ((LAST && LAST.games) || []).filter(pair),
    lastSeason: LAST && LAST.season,
  };
}

function restOf(team, date) {
  const all = [];
  for (const d of (SCHED && SCHED.days) || []) for (const x of d.games) if (x.home === team || x.away === team) all.push({ date: d.date, ...x });
  const before = all.filter(x => x.date < date), after = all.filter(x => x.date > date);
  const prev = before[before.length - 1] || null, next = after[0] || null;
  const week = before.filter(x => day(date) - day(x.date) <= 7).length;
  return { prev, next, rest: prev ? day(date) - day(prev.date) - 1 : null, week, b2bNext: next ? day(next.date) - day(date) === 1 : false };
}

function meetRow(x) {
  const aw = x.as > x.hs;
  const winCode = aw ? x.away : x.home;
  const W = URLS.nick(winCode), Lz = URLS.nick(aw ? x.home : x.away);
  const yr = new Date(x.date + "T12:00:00Z").getUTCFullYear();
  const hi = Math.max(x.hs, x.as), lo = Math.min(x.hs, x.as);
  const tot = x.hs + x.as, margin = hi - lo;
  return `<tr>
    <td class="h2h-dt">${esc(short(x.date))}, ${yr}</td>
    <td class="h2h-res"><img src="https://a.espncdn.com/i/teamlogos/nba/500/${encodeURIComponent(String(winCode).toLowerCase())}.png" alt="" width="20" height="20" loading="lazy" onerror="this.style.display='none'"><b>${esc(W)}</b> def. ${esc(Lz)}</td>
    <td><span class="h2h-score-pill">${hi}-${lo}</span></td>
    <td class="h2h-loc hide-sm">${aw ? `Road win at ${esc(URLS.nick(x.home))}` : "Home win"}</td>
    <td class="h2h-num hide-sm">+${margin}</td>
    <td class="h2h-num">${tot}</td>
  </tr>`;
}

function h2hRest(g) {
  const M = meetings(g), NA = URLS.nick(g.away, g.away_name), NH = URLS.nick(g.home, g.home_name);
  const all = [...M.now, ...M.last].sort((a, b) => b.date.localeCompare(a.date));
  const wins = (list, ab) => list.filter(x => (x.home === ab ? x.hs > x.as : x.as > x.hs)).length;
  const aW = wins(all, g.away), hW = all.length - aW;
  const aPct = all.length ? Math.round((aW / all.length) * 100) : 50;
  const hPct = 100 - aPct;
  const lead = aW === hW ? `Series tied ${aW}-${hW}` : `${aW > hW ? NA : NH} lead ${Math.max(aW, hW)}-${Math.min(aW, hW)}`;
  const last6 = all.slice(0, 6);

  let avgTot = null, avgMargin = null, homeWins = 0, roadWins = 0, trendTxt = "Split recent series";
  if (last6.length) {
    avgTot = Math.round((last6.reduce((s, x) => s + x.hs + x.as, 0) / last6.length) * 10) / 10;
    avgMargin = Math.round((last6.reduce((s, x) => s + Math.abs(x.hs - x.as), 0) / last6.length) * 10) / 10;
    for (const x of last6) { if (x.hs > x.as) homeWins++; else roadWins++; }
    const wCode = x => x.hs > x.as ? x.home : x.away;
    const firstW = wCode(last6[0]); let st = 0;
    while (st < last6.length && wCode(last6[st]) === firstW) st++;
    if (st >= 2) trendTxt = `${URLS.nick(firstW)} won last ${st}`;
    else trendTxt = `Home ${homeWins}-${roadWins} in last ${last6.length}`;
  }
  const lastG = last6[0] || null;
  const lastSummary = lastG ? (() => {
    const aw = lastG.as > lastG.hs;
    return `${URLS.nick(aw ? lastG.away : lastG.home)} ${Math.max(lastG.hs, lastG.as)}-${Math.min(lastG.hs, lastG.as)} (${short(lastG.date)})`;
  })() : "No recent meetings";

  const notes = [];
  if (last6.length) {
    const mktTot = g.market && g.market.total != null ? Number(g.market.total) : null;
    const cmp = mktTot != null ? (avgTot > mktTot + 4 ? `above tonight's ${mktTot} total` : avgTot < mktTot - 4 ? `below tonight's ${mktTot} total` : `in line with tonight's ${mktTot} total`) : "";
    notes.push(`Across the last ${last6.length} meetings, ${NA} and ${NH} averaged ${avgTot} combined points${cmp ? ` (${cmp})` : ""} with an average margin of ${avgMargin} points.`);
    if (homeWins >= last6.length - 1 && last6.length >= 3 && homeWins > roadWins) notes.push(`The home team has won ${homeWins} of the last ${last6.length} matchups.`);
    else if (roadWins >= last6.length - 1 && last6.length >= 3 && roadWins > homeWins) notes.push(`Road teams have taken ${roadWins} of the last ${last6.length} matchups.`);
  }

  const ra = restOf(g.away, g.date), rh = restOf(g.home, g.date);
  const restPill = (ra.rest != null && rh.rest != null)
    ? (ra.rest === rh.rest ? `Even rest (${ra.rest}d each)` : `${ra.rest > rh.rest ? NA : NH} rest edge (${ra.rest}d vs ${rh.rest}d)`)
    : "";

  const side = (ab, R) => {
    if (!R.prev) return `<p class="dim">Season opener.</p>`;
    const p = R.prev, home = p.home === ab, opp = URLS.nick(home ? p.away : p.home);
    const res = p.final && p.hs != null ? (() => { const us = home ? p.hs : p.as, them = home ? p.as : p.hs; return `, ${us > them ? "W" : "L"} ${Math.max(us, them)}-${Math.min(us, them)}`; })() : "";
    const restTxt = R.rest === 0 ? "<b>Back-to-back (2nd night).</b>" : `<b>${R.rest} ${R.rest === 1 ? "day" : "days"} rest.</b>`;
    const nx = R.next ? `Next: ${R.next.home === ab ? "vs" : "at"} ${esc(URLS.nick(R.next.home === ab ? R.next.away : R.next.home))} (${esc(short(R.next.date))}${R.b2bNext ? ", B2B" : ""}).` : "";
    return `<p style="margin:4px 0 0;font-size:.86rem">${restTxt}</p><p class="dim" style="margin:3px 0 0;font-size:.82rem">Prev: ${home ? "vs" : "at"} ${esc(opp)} ${esc(short(p.date))}${esc(res)} &middot; ${R.week} in 7d. ${nx}</p>`;
  };
  const logoUrl = ab => `https://a.espncdn.com/i/teamlogos/nba/500/${encodeURIComponent(String(ab).toLowerCase())}.png`;
  return `
  <section class="h2h-card" id="h2h" aria-label="${esc(NA)} vs ${esc(NH)} head to head">
    <div class="h2h-banner">
      <div class="h2h-eye">Head-to-Head Series History &middot; This Season &amp; Last Season</div>
      <div class="h2h-score-row">
        <div class="h2h-tm"><img src="${logoUrl(g.away)}" alt="" width="44" height="44" loading="lazy" onerror="this.style.visibility='hidden'"><span><b>${esc(NA)}</b><small>Away</small></span></div>
        <div class="h2h-tally">${all.length ? `<strong>${aW} &ndash; ${hW}</strong><span>${esc(lead)} &middot; ${all.length} ${all.length === 1 ? "game" : "games"}</span>` : `<strong>0 &ndash; 0</strong><span>No recent meetings</span>`}</div>
        <div class="h2h-tm right"><span><b>${esc(NH)}</b><small>Home</small></span><img src="${logoUrl(g.home)}" alt="" width="44" height="44" loading="lazy" onerror="this.style.visibility='hidden'"></div>
      </div>
      ${all.length ? `<div class="h2h-bar" aria-hidden="true"><i class="a" style="width:${aPct}%"></i><i class="h" style="width:${hPct}%"></i></div>` : ""}
    </div>
    <div class="h2h-body">
      ${all.length ? `<div class="h2h-kpis">
        <div class="h2h-kpi"><span>Last Meeting</span><b>${esc(lastSummary)}</b></div>
        <div class="h2h-kpi"><span>Avg Combined Score</span><b>${avgTot != null ? `${avgTot} PPG` : "&mdash;"}</b></div>
        <div class="h2h-kpi"><span>Series Trend</span><b>${esc(trendTxt)}</b></div>
      </div>` : ""}
      ${notes.length ? `<p class="h2h-take"><b>What the series shows:</b> ${esc(notes.join(" "))}</p>` : ""}
      ${last6.length ? `<div class="h2h-tw"><table class="h2h-tbl">
        <thead><tr><th>Date</th><th>Result</th><th>Score</th><th class="hide-sm">Site</th><th class="h2h-num hide-sm">Margin</th><th class="h2h-num">Total</th></tr></thead>
        <tbody>${last6.map(x => meetRow(x)).join("")}</tbody>
      </table></div>` : `<p class="dim" style="margin:6px 0 0">No head-to-head finals recorded in this window.</p>`}
      <div class="h2h-rest-wrap" id="rest">
        <div class="h2h-rest-hdr"><b>Rest &amp; Schedule Context</b>${restPill ? `<span class="h2h-rest-pill">${esc(restPill)}</span>` : ""}</div>
        <div class="two"><div class="restbox"><b>${esc(g.away_name)}</b>${side(g.away, ra)}</div><div class="restbox"><b>${esc(g.home_name)}</b>${side(g.home, rh)}</div></div>
      </div>
    </div>
  </section>
  <style>
  .h2h-card{background:var(--bg-card);border:1px solid var(--border);border-radius:18px;overflow:hidden;box-shadow:0 8px 24px rgba(26,37,53,.10);margin:24px 0 12px}
  .h2h-banner{background:#1A2535;color:#F5F0E8;padding:16px 20px 14px;border-top:4px solid #C9A84C}
  .h2h-eye{font-size:.68rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#E4C878;text-align:center;margin-bottom:10px}
  .h2h-score-row{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px}
  .h2h-tm{display:flex;align-items:center;gap:10px}
  .h2h-tm.right{justify-content:flex-end;text-align:right}
  .h2h-tm img{width:44px;height:44px;object-fit:contain;background:#F5F0E8;border-radius:50%;padding:5px;flex:none}
  .h2h-tm b{display:block;font-size:1.05rem;color:#fff;line-height:1.15}
  .h2h-tm small{display:block;font-size:.7rem;text-transform:uppercase;letter-spacing:.08em;color:rgba(245,240,232,.66)}
  .h2h-tally{text-align:center}
  .h2h-tally strong{display:block;font-family:"EB Garamond",Georgia,serif;font-size:2.05rem;line-height:1;color:#E8CF86;font-weight:700}
  .h2h-tally span{display:block;font-size:.76rem;color:rgba(245,240,232,.82);margin-top:4px;font-weight:600}
  .h2h-bar{display:flex;height:7px;border-radius:999px;overflow:hidden;background:rgba(245,240,232,.14);margin-top:12px}
  .h2h-bar .a{background:#C9A84C;display:block;height:100%}.h2h-bar .h{background:#6C8EAD;display:block;height:100%}
  .h2h-body{padding:16px 18px 18px}
  .h2h-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:12px}
  .h2h-kpi{background:var(--bg-elev);border:1px solid var(--border);border-radius:12px;padding:9px 12px;text-align:center}
  .h2h-kpi span{display:block;font-size:.63rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--text-dim)}
  .h2h-kpi b{display:block;font-size:.9rem;color:var(--text);margin-top:3px;line-height:1.25}
  .h2h-take{margin:0 0 12px;padding:10px 13px;background:#FBF5E4;border:1px solid #E7D8AC;border-left:4px solid #C9A84C;border-radius:10px;font-size:.9rem;line-height:1.5;color:#1A2535}
  .h2h-tw{overflow-x:auto;-webkit-overflow-scrolling:touch}
  .h2h-tbl{width:100%;border-collapse:collapse;font-size:.86rem}
  .h2h-tbl th{font-size:.64rem;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:var(--text-dim);text-align:left;padding:7px 8px;border-bottom:1.5px solid var(--border);white-space:nowrap}
  .h2h-tbl td{padding:9px 8px;border-bottom:1px solid var(--border);vertical-align:middle}
  .h2h-tbl tbody tr:last-child td{border-bottom:0}
  .h2h-dt{color:var(--text-dim);white-space:nowrap;font-size:.82rem}
  .h2h-res{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
  .h2h-res img{width:20px;height:20px;object-fit:contain;flex:none}
  .h2h-score-pill{display:inline-block;background:#1A2535;color:#F5F0E8;font-weight:800;font-size:.8rem;padding:2px 9px;border-radius:999px;font-variant-numeric:tabular-nums;white-space:nowrap}
  .h2h-loc{color:var(--text-dim);font-size:.82rem;white-space:nowrap}
  .h2h-num{text-align:right!important;font-variant-numeric:tabular-nums;font-weight:700;white-space:nowrap}
  .h2h-rest-wrap{margin-top:16px;padding-top:14px;border-top:1px solid var(--border)}
  .h2h-rest-hdr{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;font-size:.9rem}
  .h2h-rest-pill{font-size:.7rem;font-weight:800;padding:3px 10px;border-radius:999px;background:var(--bg-elev);border:1px solid var(--border);color:var(--text)}
  .restbox{background:var(--bg-elev);border:1px solid var(--border);border-radius:12px;padding:11px 13px}
  @media(max-width:620px){.h2h-score-row{grid-template-columns:1fr;gap:8px;text-align:center}.h2h-tm,.h2h-tm.right{justify-content:center;text-align:center}.h2h-kpis{grid-template-columns:1fr}.h2h-tbl .hide-sm{display:none}}
  </style>`;
}

/* ---------- FAQ ---------- */

const tipTxt = iso => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";

/** [{ q, a }] in plain text. Answers come from the page's own numbers. */
function faqItems(g, res) {
  const L = g.leo || {}, mk = g.market || {}, NA = URLS.nick(g.away, g.away_name), NH = URLS.nick(g.home, g.home_name);
  const lbl = c => URLS.nick(c, c === g.home ? g.home_name : g.away_name);
  const fav = L.p_home >= 0.5 ? NH : NA, fp = Math.round(Math.max(L.p_home, 1 - L.p_home) * 100);
  const P = WHY.projScore(g), LS = WHY.leoLine(g);
  const out = [];
  if (res) {
    const hw = res.home_score > res.away_score;
    out.push({ q: `Who won ${NA} vs ${NH}?`, a: `${hw ? NH : NA} won ${Math.max(res.home_score, res.away_score)}-${Math.min(res.home_score, res.away_score)} on ${longD(g.date)} (pregame Leo: ${fav} ${fp}%).` });
  } else if (L.p_home != null) {
    out.push({ q: `Who is favored in ${NA} vs ${NH}?`, a: `Leo gives the ${fav} a ${fp}% win chance${P ? `, projecting ${NA} ${P.away}, ${NH} ${P.home}` : ""}.` });
  }
  if (mk.home_spread != null || LS != null) {
    const m = mk.home_spread != null ? WHY.favLine(g, mk.home_spread, lbl) : null, l = LS != null ? WHY.favLine(g, LS, lbl) : null;
    out.push({ q: `What is the ${NA} vs ${NH} spread?`, a: `${m ? `Market line: ${m}.` : "No market line posted."} ${l ? `Leo fair line: ${l}.` : ""}`.trim() });
  }
  if (mk.total != null || (P && P.total)) out.push({ q: `What is the ${NA} vs ${NH} over/under?`, a: `${mk.total != null ? `Market total: ${mk.total}.` : ""} ${P && P.total ? `Leo projects ${P.total} (${NA} ${P.away}, ${NH} ${P.home}).` : ""}`.trim() });
  const outList = side => ((g.context && g.context[side] && g.context[side].injuries) || []).filter(p => p.status === "out").map(p => p.name);
  const ao = outList("away"), ho = outList("home");
  out.push({ q: `Who is out for ${NA} vs ${NH}?`, a: `${NA}: ${ao.length ? ao.join(", ") : "none ruled out"}. ${NH}: ${ho.length ? ho.join(", ") : "none ruled out"}.` });
  const M = meetings(g), w = (list, ab) => list.filter(x => (x.home === ab ? x.hs > x.as : x.as > x.hs)).length;
  if (M.now.length || M.last.length) {
    const parts = [];
    if (M.now.length) parts.push(`This season: ${NA} ${w(M.now, g.away)}, ${NH} ${w(M.now, g.home)}.`);
    if (M.last.length) parts.push(`Last season: ${NA} ${w(M.last, g.away)}, ${NH} ${w(M.last, g.home)}.`);
    out.push({ q: `How have ${NA} and ${NH} matched up?`, a: parts.join(" ") });
  }
  if (g.tip_utc) out.push({ q: `When is ${NA} vs ${NH}?`, a: `${longD(g.date)}, ${tipTxt(g.tip_utc)}${g.venue ? ` at ${g.venue}` : ""}.` });
  const PT = PKS.pickText(g);
  if (PT) out.push({ q: `Does Leo have a pick on ${NA} vs ${NH}?`, a: require("./nba-game-copy").names(g)(PT.line) });
  return out;
}


/* One shareable line (competitor review, Lynold 2026-11-25): a back to back,
   a run of wins or losses, or a one-sided series. Display only. */
function statToKnow(g) {
  const nm = ab => URLS.nick(ab, ab === g.home ? g.home_name : g.away_name);
  const ra = restOf(g.away, g.date), rh = restOf(g.home, g.date);
  if (ra.rest === 0 && rh.rest > 0) return `The ${nm(g.away)} play the second night of a back to back; the ${nm(g.home)} had ${rh.rest} ${rh.rest === 1 ? "day" : "days"} off.`;
  if (rh.rest === 0 && ra.rest > 0) return `The ${nm(g.home)} play the second night of a back to back; the ${nm(g.away)} had ${ra.rest} ${ra.rest === 1 ? "day" : "days"} off.`;
  for (const side of ["away", "home"]) {
    const f = g.context && g.context[side] && g.context[side].form, l5 = f && f.last5 || [];
    if (l5.length === 5 && l5.every(x => x.won)) return `The ${nm(g[side])} have won their last 5 games.`;
    if (l5.length === 5 && l5.every(x => !x.won)) return `The ${nm(g[side])} have lost their last 5 games.`;
  }
  const M = meetings(g), all = [...M.now].sort((a, b) => b.date.localeCompare(a.date)).concat([...M.last].sort((a, b) => b.date.localeCompare(a.date)));
  const w = x => x.hs > x.as ? x.home : x.away;
  if (all.length >= 3) { const f = w(all[0]); let k = 0; while (k < all.length && w(all[k]) === f) k++;
    if (k >= 3) return `The ${nm(f)} have won the last ${k} meetings with the ${nm(f === g.home ? g.away : g.home)}.`; }
  return "";
}

module.exports = { statTable, h2hRest, faqItems, restOf, meetings, statToKnow };
