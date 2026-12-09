/**
 * More on every NFL game page (Lynold, 2026-11-24: "make the analysis page
 * better, make it content rich"): head to head, rest and schedule, and a
 * short FAQ with FAQPage markup. The team stat comparison was already on the
 * page. Display only: nothing here feeds Leo's numbers.
 *
 * Source: data/nfl/games-lite.json (scripts/build-nfl-games-lite.js, from
 * nflverse games.csv): every game since 2016 with scores and days of rest.
 */
const fs = require("fs");
const path = require("path");
const TEAMS = require("./nfl-teams");
const FILE = path.join(__dirname, "..", "..", "data", "nfl", "games-lite.json");
const GAMES = (() => { try { return JSON.parse(fs.readFileSync(FILE, "utf8")).games; } catch (e) { return []; } })();
const REFS_FILE = path.join(__dirname, "..", "..", "data", "nfl", "referees.json");
const REFS_DOC = (() => { try { return JSON.parse(fs.readFileSync(REFS_FILE, "utf8")); } catch (e) { return null; } })();
function resolveRef(m) {
  const r = m && m.referee;
  const gRef = REFS_DOC && REFS_DOC.games && m && m.game_id && REFS_DOC.games[m.game_id];
  if (gRef && gRef.referee) {
    return {
      ...(r || {}),
      name: gRef.referee,
      source: gRef.source || (r && r.source) || "nflverse",
      location: gRef.location || (r && r.location) || "Home",
      lean: gRef.lean || (r && r.lean) || "neutral",
      since_2023: gRef.since_2023 || (r && r.since_2023),
      rolling_4y: gRef.rolling_4y || (r && r.rolling_4y)
    };
  }
  return r || null;
}

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Moved franchises keep one code across seasons.
const CODE = { OAK: "LV", SD: "LAC", STL: "LA" };
const fr = t => CODE[t] || t;
const nick = t => TEAMS.nick(fr(t));
const short = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const longD = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const final = g => g.as != null && g.hs != null;
const TYPE = { WC: "Wild Card", DIV: "Divisional round", CON: "Conference title game", SB: "Super Bowl" };
// Home-stated spread: positive = home favoured by that much.
const fav = (m, s) => s == null || s === "" || !Number.isFinite(+s) ? null : Math.abs(+s) < 0.5 ? "Pick'em" : `${TEAMS.nick(+s > 0 ? m.home : m.away)} by ${Math.abs(+s)}`;
const favMk = (m, s) => s == null || s === "" || !Number.isFinite(+s) ? null : +s === 0 ? "Pick'em" : `${TEAMS.nick(+s > 0 ? m.home : m.away)} -${Math.abs(+s)}`;

function meetings(m) {
  const pair = g => (fr(g.home) === m.home && fr(g.away) === m.away) || (fr(g.home) === m.away && fr(g.away) === m.home);
  return GAMES.filter(g => pair(g) && final(g) && g.date < m.date).sort((a, b) => b.date.localeCompare(a.date));
}

function teamGames(t) { return GAMES.filter(g => fr(g.home) === t || fr(g.away) === t).sort((a, b) => a.date.localeCompare(b.date)); }

function restOf(m, side) {
  const t = m[side], season = +String(m.date).slice(0, 4) - (+String(m.date).slice(5, 7) <= 2 ? 1 : 0);
  const me = GAMES.find(g => g.id === m.game_id);
  const list = teamGames(t).filter(g => g.season === season);
  const prev = list.filter(g => g.date < m.date).pop() || null, next = list.find(g => g.date > m.date) || null;
  const rest = me ? (side === "home" ? me.hr : me.ar) : (prev ? Math.round((Date.parse(m.date) - Date.parse(prev.date)) / 864e5) : null);
  return { prev, next, rest };
}

function meetRow(g, m) {
  const tie = g.as === g.hs, aw = g.as > g.hs;
  const winCode = tie ? null : fr(aw ? g.away : g.home);
  const loseCode = tie ? null : fr(aw ? g.home : g.away);
  const W = winCode ? nick(winCode) : `${nick(g.away)} / ${nick(g.home)}`;
  const Lz = loseCode ? nick(loseCode) : "";
  const hi = Math.max(g.as, g.hs), lo = Math.min(g.as, g.hs);
  const tot = g.as + g.hs, margin = hi - lo;
  const tag = g.type !== "REG" ? ` <span class="h2h-tag">${esc(TYPE[g.type] || "Playoffs")}</span>` : "";
  const otTag = g.ot ? ' <span class="h2h-tag">OT</span>' : "";
  const loc = tie ? "Tie" : (aw ? `Road win at ${esc(nick(g.home))}` : `Home win`);
  return `<tr>
    <td class="h2h-dt">${esc(short(g.date))}</td>
    <td class="h2h-res">${winCode ? `<img src="/img/nfl/${encodeURIComponent(winCode)}.png" alt="" width="20" height="20" loading="lazy">` : ""}<b>${esc(W)}</b>${tie ? " tied" : ` def. ${esc(Lz)}`}${tag}${otTag}</td>
    <td class="h2h-sc"><span class="h2h-score-pill">${hi}-${lo}</span></td>
    <td class="h2h-loc hide-sm">${loc}</td>
    <td class="h2h-num hide-sm">${margin === 0 ? "0" : `+${margin}`}</td>
    <td class="h2h-num">${tot}</td>
  </tr>`;
}

function record(list, m) {
  const w = t => list.filter(g => g.as !== g.hs && fr(g.as > g.hs ? g.away : g.home) === t).length;
  return { a: w(m.away), h: w(m.home), t: list.filter(g => g.as === g.hs).length };
}

function h2hRest(m) {
  const list = meetings(m), R = record(list, m), A = TEAMS.nick(m.away), H = TEAMS.nick(m.home);
  const lead = R.a === R.h ? `Series tied ${R.a}-${R.h}` : `${R.a > R.h ? A : H} lead ${Math.max(R.a, R.h)}-${Math.min(R.a, R.h)}`;
  const last5 = list.slice(0, 5);
  const totalGames = Math.max(1, R.a + R.h + R.t);
  const aPct = Math.round((R.a / totalGames) * 100);
  const hPct = Math.max(0, 100 - aPct);

  // Series analytics across recent meetings
  let avgTot = null, avgMargin = null, roadWins = 0, homeWins = 0, streakTxt = "Split recent series";
  if (last5.length) {
    avgTot = Math.round((last5.reduce((s, g) => s + g.as + g.hs, 0) / last5.length) * 10) / 10;
    avgMargin = Math.round((last5.reduce((s, g) => s + Math.abs(g.hs - g.as), 0) / last5.length) * 10) / 10;
    for (const g of last5) {
      if (g.as > g.hs) roadWins++;
      else if (g.hs > g.as) homeWins++;
    }
    const wCode = g => g.as === g.hs ? null : fr(g.as > g.hs ? g.away : g.home);
    const firstW = wCode(last5[0]);
    let st = 0;
    while (firstW && st < last5.length && wCode(last5[st]) === firstW) st++;
    if (st >= 2) streakTxt = `${nick(firstW)} won last ${st}`;
    else if (roadWins === last5.length && last5.length >= 3) streakTxt = `Road team ${roadWins}-0 in last ${last5.length}`;
    else if (homeWins === last5.length && last5.length >= 3) streakTxt = `Home team ${homeWins}-0 in last ${last5.length}`;
    else streakTxt = `Home ${homeWins}-${roadWins} in last ${last5.length}`;
  }

  const lastG = last5[0] || null;
  const lastSummary = lastG ? (() => {
    const tie = lastG.as === lastG.hs, aw = lastG.as > lastG.hs;
    const wn = tie ? "Tie" : nick(aw ? lastG.away : lastG.home);
    return `${wn} ${Math.max(lastG.as, lastG.hs)}-${Math.min(lastG.as, lastG.hs)} (${short(lastG.date)})`;
  })() : "No meetings since 2016";

  // Analytical H2H takeaway sentence
  const h2hNotes = [];
  if (list.length) {
    if (roadWins >= last5.length - 1 && last5.length >= 3 && roadWins > homeWins) {
      h2hNotes.push(`Road teams have owned this matchup lately (${roadWins}-${homeWins} across the last ${last5.length} meetings).`);
    } else if (homeWins >= last5.length - 1 && last5.length >= 3 && homeWins > roadWins) {
      h2hNotes.push(`Home-field advantage has held up in this series (${homeWins}-${roadWins} across the last ${last5.length} meetings).`);
    }
    if (avgTot != null) {
      const mktTot = m.total_line != null && m.total_line !== "" ? Number(m.total_line) : null;
      const leoTot = m.leo && m.leo.game && m.leo.game.proj_total != null ? Number(m.leo.game.proj_total) : null;
      const cmp = mktTot != null
        ? (avgTot > mktTot + 2 ? `above this game's ${mktTot} market total` : avgTot < mktTot - 2 ? `below this game's ${mktTot} market total` : `right in line with this game's ${mktTot} market total`)
        : "";
      h2hNotes.push(`The last ${last5.length} meetings averaged ${avgTot} combined points${cmp ? `, ${cmp}` : ""}${leoTot != null ? ` (Leo projects ${leoTot})` : ""}, with an average margin of ${avgMargin} points.`);
    }
    if (m.div_game === "True" || m.div_game === "1" || m.div_game === true) {
      h2hNotes.push("As division rivals meeting twice a year, familiarity tends to tighten margins.");
    }
  }

  const ra = restOf(m, "away"), rh = restOf(m, "home");
  const restEdgeTxt = (ra.rest != null && rh.rest != null)
    ? (ra.rest === rh.rest ? `Even rest (${ra.rest} days each)` : `${ra.rest > rh.rest ? A : H} rest edge (+${Math.abs(ra.rest - rh.rest)} days)`)
    : "";

  const side = (sd, X) => {
    const t = m[sd];
    if (!X.prev) return `<p class="mut">First game of the season.</p>`;
    const p = X.prev, home = fr(p.home) === t, us = home ? p.hs : p.as, them = home ? p.as : p.hs, opp = nick(home ? p.away : p.home);
    const res = final(p) ? `, ${us > them ? "won" : us < them ? "lost" : "tied"} ${Math.max(us, them)}-${Math.min(us, them)}` : "";
    const r = X.rest, tag = r == null ? "" : r >= 13 ? " Coming off the bye." : r <= 5 ? " Short week." : r >= 9 ? " Extra rest." : "";
    const nx = X.next ? `Next: ${fr(X.next.home) === t ? "vs" : "at"} ${esc(nick(fr(X.next.home) === t ? X.next.away : X.next.home))}, ${esc(short(X.next.date))}.` : "";
    return `<p><b>${r == null ? "" : `${r} days since last game.`}</b>${esc(tag)}</p><p class="mut">Last: ${home ? "vs" : "at"} ${esc(opp)}, Week ${p.week}${esc(res)}. ${nx}</p>`;
  };
  return `
  <section class="h2h-card" id="h2h" aria-label="${esc(A)} vs ${esc(H)} head to head">
    <div class="h2h-banner">
      <div class="h2h-eye">Head-to-Head Series History &middot; Since 2016 (Playoffs Included)</div>
      <div class="h2h-score-row">
        <div class="h2h-tm"><img src="/img/nfl/${encodeURIComponent(m.away)}.png" alt="" width="44" height="44" loading="lazy"><span><b>${esc(A)}</b><small>Away</small></span></div>
        <div class="h2h-tally">${list.length ? `<strong>${R.a} &ndash; ${R.h}</strong><span>${esc(lead)}${R.t ? ` (${R.t} tie)` : ""} &middot; ${list.length} ${list.length === 1 ? "meeting" : "meetings"}</span>` : `<strong>0 &ndash; 0</strong><span>First meeting since 2016</span>`}</div>
        <div class="h2h-tm right"><span><b>${esc(H)}</b><small>Home</small></span><img src="/img/nfl/${encodeURIComponent(m.home)}.png" alt="" width="44" height="44" loading="lazy"></div>
      </div>
      ${list.length ? `<div class="h2h-bar" aria-hidden="true"><i class="a" style="width:${aPct}%"></i><i class="h" style="width:${hPct}%"></i></div>` : ""}
    </div>
    <div class="h2h-body">
      ${list.length ? `<div class="h2h-kpis">
        <div class="h2h-kpi"><span>Last Meeting</span><b>${esc(lastSummary)}</b></div>
        <div class="h2h-kpi"><span>Avg Combined Score</span><b>${avgTot != null ? `${avgTot} PPG` : "&mdash;"}</b></div>
        <div class="h2h-kpi"><span>Series Trend</span><b>${esc(streakTxt)}</b></div>
      </div>` : ""}
      ${h2hNotes.length ? `<p class="h2h-take"><b>What the series shows:</b> ${esc(h2hNotes.join(" "))}</p>` : ""}
      ${last5.length ? `<div class="h2h-tw"><table class="h2h-tbl">
        <thead><tr><th>Date</th><th>Result</th><th>Score</th><th class="hide-sm">Site</th><th class="h2h-num hide-sm">Margin</th><th class="h2h-num">Total</th></tr></thead>
        <tbody>${last5.map(g => meetRow(g, m)).join("")}</tbody>
      </table></div>` : `<p class="mut" style="margin:8px 0 0">These teams have not met since 2016.</p>`}
      <div class="h2h-rest-wrap" id="rest">
        <div class="h2h-rest-hdr"><b>Rest &amp; Schedule Context</b>${restEdgeTxt ? `<span class="h2h-rest-pill">${esc(restEdgeTxt)}</span>` : ""}</div>
        <div class="grid2"><div class="restbox"><div class="rest-tm"><img src="/img/nfl/${encodeURIComponent(m.away)}.png" alt="" width="22" height="22" loading="lazy"><b>${esc(TEAMS.full(m.away))}</b></div>${side("away", ra)}</div><div class="restbox"><div class="rest-tm"><img src="/img/nfl/${encodeURIComponent(m.home)}.png" alt="" width="22" height="22" loading="lazy"><b>${esc(TEAMS.full(m.home))}</b></div>${side("home", rh)}</div></div>
      </div>
    </div>
  </section>
  <style>
  .h2h-card{background:var(--bg-card);border:1px solid var(--border);border-radius:18px;overflow:hidden;box-shadow:0 8px 24px rgba(26,37,53,.10);margin:26px 0 10px}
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
  .h2h-tag{display:inline-block;font-size:.62rem;font-weight:800;text-transform:uppercase;letter-spacing:.05em;padding:1px 6px;border-radius:999px;background:#FBF5E4;color:#8A6816;border:1px solid #E7D8AC}
  .h2h-rest-wrap{margin-top:16px;padding-top:14px;border-top:1px solid var(--border)}
  .h2h-rest-hdr{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;font-size:.9rem}
  .h2h-rest-pill{font-size:.7rem;font-weight:800;padding:3px 10px;border-radius:999px;background:var(--bg-elev);border:1px solid var(--border);color:var(--accent2)}
  .restbox{background:var(--bg-elev);border:1px solid var(--border);border-radius:12px;padding:11px 13px}
  .rest-tm{display:flex;align-items:center;gap:7px;margin-bottom:4px}
  .rest-tm img{width:22px;height:22px;object-fit:contain}
  .restbox p{margin:4px 0 0;font-size:.86rem;line-height:1.45}
  @media(max-width:620px){.h2h-score-row{grid-template-columns:1fr;gap:8px;text-align:center}.h2h-tm,.h2h-tm.right{justify-content:center;text-align:center}.h2h-kpis{grid-template-columns:1fr}.h2h-tbl .hide-sm{display:none}}
  </style>`;
}

const kick = m => {
  const [h, mi] = String(m.kickoff || "").split(":").map(Number);
  if (!Number.isFinite(h)) return "";
  return `${((h + 11) % 12) + 1}:${String(mi || 0).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"} ET`;
};

/** [{ q, a }] in plain text, from the page's own numbers. */
function faqItems(m, topScorers) {
  const A = TEAMS.nick(m.away), H = TEAMS.nick(m.home), g = m.leo && m.leo.game, F = m.final_report, out = [];
  if (F && F.away_score != null) {
    const hw = F.home_score > F.away_score, tie = F.home_score === F.away_score;
    out.push({ q: `Who won ${A} vs ${H}?`, a: tie ? `Tied ${F.away_score}-${F.home_score}.` : `${hw ? H : A} won ${Math.max(F.home_score, F.away_score)}-${Math.min(F.home_score, F.away_score)}${g && g.pick && g.prob != null ? ` (pregame Leo: ${TEAMS.nick(g.pick)} ${Math.round(g.prob * 100)}%)` : ""}.` });
  } else if (g && g.pick && g.prob != null) {
    const p = Math.round(g.prob * 100);
    const rawS = g.proj_spread != null && g.proj_spread !== "" && Number.isFinite(+g.proj_spread) ? +g.proj_spread : null;
    const absS = rawS != null ? Math.abs(rawS) : null;
    const marginTeam = absS != null && absS >= 0.5 ? (rawS > 0 ? m.home : m.away) : null;
    const marginClause = marginTeam === g.pick
      ? ` by ${absS.toFixed(1)}`
      : marginTeam
        ? ` (spread model: ${TEAMS.nick(marginTeam)} by ${absS.toFixed(1)})`
        : absS != null
          ? ` (spread model: even)`
          : "";
    out.push({ q: `Who is favored in ${A} vs ${H}?`, a: `Leo gives the ${TEAMS.nick(g.pick)} a ${p}% win chance${marginClause}.` });
  }
  const mk = favMk(m, m.spread_line), lm = g ? fav(m, g.proj_spread) : null;
  if (mk || lm) out.push({ q: `What is the ${A} vs ${H} spread?`, a: `${mk ? `Market: ${mk}.` : "No market line posted."}${lm ? ` Leo projection: ${lm}.` : ""}` });
  const tl = m.total_line !== "" && m.total_line != null ? m.total_line : null;
  if (tl != null || (g && g.proj_total != null)) out.push({ q: `What is the ${A} vs ${H} over/under?`, a: `${tl != null ? `Market total: ${tl}.` : ""}${g && g.proj_total != null ? ` Leo projection: ${g.proj_total}.` : ""}`.trim() });
  if (m.away_qb_name || m.home_qb_name) out.push({ q: `Who are the starting QBs for ${A} vs ${H}?`, a: `${A}: ${m.away_qb_name || "TBD"}. ${H}: ${m.home_qb_name || "TBD"}.` });
  const I = m.injuries;
  if (I) {
    const outs = s => s.final ? s.listed.filter(x => x.status === "Out").map(x => `${x.player} (${x.pos})`) : [];
    const ao = outs(I.away), ho = outs(I.home);
    if (I.away.final || I.home.final) out.push({ q: `Who is out for ${A} vs ${H}?`, a: `${A}: ${ao.length ? ao.join(", ") : "none"}. ${H}: ${ho.length ? ho.join(", ") : "none"}.` });
  }
  const ts = typeof topScorers === "function" ? topScorers(m) : [];
  if (ts.length) out.push({ q: `Top anytime TD scorers in ${A} vs ${H}?`, a: `${ts.map(x => `${x.player} (${TEAMS.nick(x.team)}, ${Math.round(x.prob * 100)}%)`).join(" and ")}.` });
  const list = meetings(m);
  if (list.length) {
    const R = record(list, m), last = list[0], lw = last.as === last.hs ? null : nick(last.as > last.hs ? last.away : last.home);
    out.push({ q: `What is the ${A} vs ${H} series record?`, a: `Since 2016: ${A} ${R.a}, ${H} ${R.h}${R.t ? `, ${R.t} tied` : ""}. Last: ${short(last.date)}, ${lw ? `${lw} ${Math.max(last.as, last.hs)}-${Math.min(last.as, last.hs)}` : `tie ${last.as}-${last.hs}`}.` });
  }
  const _ref = resolveRef(m);
  if (_ref && _ref.name) {
    const r = _ref, s = r.since_2023;
    const rec = s && s.n ? ` Since 2023 (${s.n} true-home games), home teams are ${s.home_ats} ATS (${(s.home_ats_pct * 100).toFixed(1)}%) and ${s.home_ml} ML (${(s.home_ml_pct * 100).toFixed(1)}%) under ${r.name}.` : "";
    out.push({ q: `Who is the referee for ${A} vs ${H}?`, a: `${r.name} is the head referee for ${A} at ${H}.${rec}` });
  }
  out.push({ q: `When is ${A} vs ${H}?`, a: `${longD(m.date)}${kick(m) ? `, ${kick(m)}` : ""}${m.stadium ? ` at ${m.stadium}` : ""} (Week ${m.week}).` });
  return out;
}


/*
  Competitor review (Lynold, 2026-11-25): one shareable "stat to know" line and
  a kickoff weather box for outdoor games, as Covers runs. Display only.
*/
function statToKnow(m) {
  const A = TEAMS.nick(m.away), H = TEAMS.nick(m.home);
  const list = meetings(m);
  // 1. A run in the series: the same winner in the last 3+ meetings.
  if (list.length >= 3) {
    const w = g => g.as === g.hs ? null : fr(g.as > g.hs ? g.away : g.home);
    const first = w(list[0]); let k = 0;
    while (first && k < list.length && w(list[k]) === first) k++;
    if (k >= 3) return `The ${TEAMS.nick(first)} have won the last ${k} meetings with the ${TEAMS.nick(first === m.home ? m.away : m.home)}${k === list.length ? `, every game since 2016` : ""}.`;
  }
  // 2. Rest: one side off the bye or on a short week and the other not.
  const ra = restOf(m, "away").rest, rh = restOf(m, "home").rest;
  if (ra != null && rh != null) {
    if (ra >= 13 && rh < 13) return `The ${A} come off their bye; the ${H} played ${rh} days ago.`;
    if (rh >= 13 && ra < 13) return `The ${H} come off their bye; the ${A} played ${ra} days ago.`;
    if (ra <= 5 && rh >= 7) return `The ${A} are on a short week: ${ra} days since their last game, against ${rh} for the ${H}.`;
    if (rh <= 5 && ra >= 7) return `The ${H} are on a short week: ${rh} days since their last game, against ${ra} for the ${A}.`;
  }
  // 3. The biggest gap in Leo's team ratings, if it is a real one.
  const R = m.ratings && m.ratings.this_season;
  if (R && R.away && R.home) {
    const parts = [["qb_rating", "quarterback play"], ["off_rating", "offense"], ["def_rating", "defense"]]
      .map(([k, label]) => ({ label, a: R.away[k], h: R.home[k] })).filter(x => x.a != null && x.h != null)
      .sort((x, y) => Math.abs(y.a - y.h) - Math.abs(x.a - x.h));
    const b = parts[0];
    if (b && Math.abs(b.a - b.h) >= 8) {
      const hi = b.a > b.h ? A : H, lo = b.a > b.h ? H : A;
      return `Leo rates the ${hi} ${b.label} ${Math.round(Math.max(b.a, b.h))} out of 100, the ${lo} ${Math.round(Math.min(b.a, b.h))}.`;
    }
  }
  return "";
}

// Open air stadiums only; a dome or a roof that may close gets no forecast.
const OPEN_AIR = {
  "Acrisure Stadium": [40.4468, -80.0158], "Bank of America Stadium": [35.2258, -80.8528], "Empower Field at Mile High": [39.7439, -105.0201],
  "Estadio Banorte": [19.3029, -99.1505], "EverBank Stadium": [30.3239, -81.6373], "GEHA Field at Arrowhead Stadium": [39.0489, -94.4839],
  "Gillette Stadium": [42.0909, -71.2643], "Hard Rock Stadium": [25.958, -80.2389], "Highmark Stadium": [42.7738, -78.787],
  "Huntington Bank Field": [41.5061, -81.6995], "Lambeau Field": [44.5013, -88.0622], "Levi's Stadium": [37.403, -121.9698],
  "Lincoln Financial Field": [39.9008, -75.1675], "Lumen Field": [47.5952, -122.3316], "M&T Bank Stadium": [39.278, -76.6227],
  "MetLife Stadium": [40.8135, -74.0745], "Nissan Stadium": [36.1665, -86.7713], "Northwest Stadium": [38.9078, -76.8645],
  "Paycor Stadium": [39.0955, -84.516], "Raymond James Stadium": [27.9759, -82.5033], "Soldier Field": [41.8623, -87.6167],
  "Tottenham Hotspur Stadium": [51.6043, -0.0664], "Wembley Stadium": [51.556, -0.2796]
};
const WCODE = c => c == null ? "" : c === 0 ? "Clear" : c <= 3 ? "Partly cloudy" : c <= 48 ? "Fog" : c <= 57 ? "Drizzle" : c <= 67 ? "Rain" : c <= 77 ? "Snow" : c <= 82 ? "Showers" : c <= 86 ? "Snow showers" : "Thunderstorms";

/** Forecast at kickoff from Open-Meteo (free, no key), for open air games up to 10 days out. Never throws. */
async function kickoffWeather(m) {
  try {
    const at = OPEN_AIR[m.stadium];
    if (!at || String(m.roof || "").toLowerCase() !== "outdoors" || m.final_report) return null;
    const [h] = String(m.kickoff || "").split(":").map(Number);
    if (!Number.isFinite(h)) return null;
    const days = (Date.parse(m.date + "T12:00:00Z") - Date.now()) / 864e5;
    if (days < -1 || days > 10) return null;
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${at[0]}&longitude=${at[1]}&hourly=temperature_2m,precipitation_probability,wind_speed_10m,weather_code&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=America%2FNew_York&start_date=${m.date}&end_date=${m.date}`;
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(u, { signal: ctl.signal }).finally(() => clearTimeout(t));
    if (!r.ok) return null;
    const j = await r.json(), H = j.hourly || {};
    const i = (H.time || []).findIndex(x => Number(String(x).slice(11, 13)) === h);
    if (i < 0) return null;
    return { temp: Math.round(H.temperature_2m[i]), wind: Math.round(H.wind_speed_10m[i]), rain: H.precipitation_probability ? H.precipitation_probability[i] : null,
      sky: WCODE(H.weather_code && H.weather_code[i]), at: new Date().toISOString() };
  } catch (e) { return null; }
}

function weatherHtml(m) {
  const w = m.weather; if (!w) return "";
  const A = TEAMS.nick(m.away), H = TEAMS.nick(m.home);
  const note = w.wind >= 15 ? " Wind of 15 mph or more tends to cut into passing and kicking." : w.temp <= 32 ? " Freezing at kickoff." : "";
  return `
  <h2 class="sec" id="weather">${esc(A)} vs ${esc(H)} weather</h2>
  <p class="sub">Forecast for kickoff at ${esc(m.stadium)}, open air. Source: Open-Meteo, ${esc(new Date(w.at).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))} ET. Leo's number does not use the weather.</p>
  <div class="mkt" style="margin:8px 0 0"><div class="box"><span class="lbl">Temperature</span><span class="val">${w.temp}&deg;F</span></div>
  <div class="box"><span class="lbl">Wind</span><span class="val">${w.wind} mph</span></div>
  ${w.rain != null ? `<div class="box"><span class="lbl">Chance of rain</span><span class="val">${w.rain}%</span></div>` : ""}
  ${w.sky ? `<div class="box"><span class="lbl">Sky</span><span class="val" style="font-size:1rem">${esc(w.sky)}</span></div>` : ""}</div>
  ${note ? `<p class="sub" style="margin-top:8px">${esc(note.trim())}</p>` : ""}`;
}

function refereeHtml(m) {
  const r = resolveRef(m); if (!r || !r.name) return "";
  const A = TEAMS.nick(m.away), H = TEAMS.nick(m.home);
  const s = r.since_2023 || r.rolling_4y;
  const roll = r.rolling_4y || s;
  const u = v => (v > 0 ? "+" : "") + Number(v || 0).toFixed(2) + "u";
  const pct = v => (Number(v || 0) * 100).toFixed(1) + "%";
  const srcLabel = r.source === "footballzebras" ? "Football Zebras" : r.source === "espn" ? "ESPN" : "nflverse";
  const leanTxt = r.lean === "home" ? `Ref favors Home team (${H})` : r.lean === "away" ? `Ref favors Away team (${A})` : "Neutral";
  const leanStyle = r.lean === "home"
    ? "background:rgba(21,128,61,.12);color:#15803d;border:1px solid rgba(21,128,61,.28)"
    : r.lean === "away"
      ? "background:rgba(180,83,9,.12);color:#b45309;border:1px solid rgba(180,83,9,.28)"
      : "background:rgba(100,116,139,.1);color:var(--text-dim);border:1px solid var(--border)";
  const g = m.leo && m.leo.game;
  let impactNote = "Used in Leo's bet filter (not a model input): Leo blocks moneyline & spread calls when the assigned ref favors the opposing team, and lowers the moneyline bar from 60% to 56% when the ref favors Leo's side (4-season rolling true-home ATS, min 20 games).";
  if (g && g.pick && r.lean !== "neutral") {
    const align = (r.lean === "home") === (g.pick === m.home) ? "tailwind" : "headwind";
    const favSide = r.lean === "home" ? `Ref favors Home team (${H})` : `Ref favors Away team (${A})`;
    const pickNick = TEAMS.nick(g.pick);
    impactNote = align === "tailwind"
      ? `${favSide}: ${r.name}'s 4-season rolling true-home ATS (${roll.home_ats}, ${pct(roll.home_ats_pct)}) aligns with Leo's ${pickNick} side.`
      : `${favSide}: ${r.name}'s 4-season rolling true-home ATS (${roll.home_ats}, ${pct(roll.home_ats_pct)}) opposes Leo's ${pickNick} side, so Leo blocks calls into an opposing ref split.`;
  }
  const refSlug = String(r.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `
  <h2 class="sec" id="referee">${esc(A)} vs ${esc(H)} head referee</h2>
  <p class="sub">Assigned official: <a href="/nfl/referees/${esc(refSlug)}/" style="color:var(--accent2);font-weight:800;text-decoration:underline">${esc(r.name)}</a> <span style="display:inline-block;margin-left:6px;padding:2px 8px;border-radius:999px;font-size:.76rem;font-weight:700;${leanStyle}">${esc(leanTxt)}</span> &middot; Source: ${esc(srcLabel)}${r.location === "Neutral" ? " &middot; Neutral site (filter neutral)" : ""} &middot; <a href="/nfl/referees/" style="color:var(--accent2)">All NFL referees</a>.</p>
  ${s && s.n ? `<div class="mkt" style="margin:8px 0 0">
    <div class="box"><span class="lbl">Home ATS (since 2023)</span><span class="val" style="font-size:1.08rem">${esc(s.home_ats)}</span><span class="mut" style="display:block;font-size:.75rem;margin-top:2px">${pct(s.home_ats_pct)} &middot; ${u(s.home_ats_units)}</span></div>
    <div class="box"><span class="lbl">Home ML (since 2023)</span><span class="val" style="font-size:1.08rem">${esc(s.home_ml)}</span><span class="mut" style="display:block;font-size:.75rem;margin-top:2px">${pct(s.home_ml_pct)} &middot; ${u(s.home_ml_units)}</span></div>
    <div class="box"><span class="lbl">Over / Under (since 2023)</span><span class="val" style="font-size:1.08rem">${esc(s.over_under)}</span><span class="mut" style="display:block;font-size:.75rem;margin-top:2px">${pct(s.over_pct)} over &middot; ${s.n} games</span></div>
    <div class="box"><span class="lbl">4-yr filter (true home)</span><span class="val" style="font-size:1.08rem">${roll ? esc(roll.home_ats) : "&mdash;"}</span><span class="mut" style="display:block;font-size:.75rem;margin-top:2px">${roll ? `${pct(roll.home_ats_pct)} &middot; ${roll.n} games` : ""}</span></div>
  </div>` : ""}
  <p class="sub" style="margin-top:8px">${esc(impactNote)}</p>`;
}

/** Points scored and allowed per game this season before the date, from games-lite (the analysis panel, 2026-11-25). */
function scoring(team, date) {
  const season = +String(date).slice(0, 4) - (+String(date).slice(5, 7) <= 2 ? 1 : 0);
  const gs = GAMES.filter(g => g.season === season && g.type === "REG" && final(g) && g.date < date && (fr(g.home) === team || fr(g.away) === team));
  if (!gs.length) return null;
  const fs = [], as = [];
  for (const g of gs) { const home = fr(g.home) === team; fs.push(home ? g.hs : g.as); as.push(home ? g.as : g.hs); }
  const mean = arr => arr.reduce((s, x) => s + x, 0) / arr.length;
  const sd = (arr, m) => arr.length >= 3 ? Math.round(Math.sqrt(arr.reduce((s, x) => s + (x - m) ** 2, 0) / (arr.length - 1)) * 10) / 10 : null;
  const pf = mean(fs), pa = mean(as);
  return {
    games: gs.length,
    pf: Math.round(pf * 10) / 10,
    pa: Math.round(pa * 10) / 10,
    pf_sd: sd(fs, pf),
    pa_sd: sd(as, pa)
  };
}

module.exports = { scoring, h2hRest, faqItems, meetings, restOf, statToKnow, kickoffWeather, weatherHtml, refereeHtml, OPEN_AIR };
