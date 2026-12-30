#!/usr/bin/env node
/**
 * Build SEO-indexed NFL Player Pages (/nfl/players/<slug>/index.html + /nfl/players/index.html)
 * for key skill players (QB, RB, WR, TE) and injured stars in each week's focus games.
 *
 * Directly answers search intent like "is <player> playing", "<player> injury status",
 * and "<player> receiving/passing/rushing yards projection".
 *
 *   node scripts/build-nfl-player-pages.js [YYYY-MM-DD]
 */
"use strict";
const fs = require("fs");
const path = require("path");
const TEAMS = require("./lib/nfl-teams");
const NFU = require("./lib/nfl-urls");

const ROOT = path.join(__dirname, "..");
const ORIGIN = "https://ndhorizon.com";
const OUT_DIR = path.join(ROOT, "nfl", "players");
const GA_HEAD = `<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-W76731E02H"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-W76731E02H');
</script>`;

const readJson = (p, fb = null) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { return fb; } };
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slugify = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const normName = s => String(s || "").toLowerCase().replace(/[^a-z]/g, "").replace(/(jr|sr|ii|iii|iv|v)$/, "");
const gameKey = s => String(s || "").replace(/\s+/g, "").toUpperCase();
const fmtAm = v => v == null || !Number.isFinite(+v) ? "" : (+v > 0 ? `+${Math.round(+v)}` : `${Math.round(+v)}`);
const niceDate = iso => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || "";
  return new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
};
const fmtKickoffET = k => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(k || "").trim());
  if (!m) return k || "";
  let h = +m[1];
  const min = m[2], ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${min} ${ap} ET`;
};

const MKT_LABEL = {
  QB_PASS_YARDS: "Passing Yards",
  RB_RUSH_YARDS: "Rushing Yards",
  WR_REC_YARDS: "Receiving Yards",
  TE_REC_YARDS: "Receiving Yards"
};

function shareImageFor(gameId) {
  const dir = path.join(ROOT, "img", "share");
  if (gameId && fs.existsSync(path.join(dir, `game-nfl-${gameId}.jpg`))) return `/img/share/game-nfl-${gameId}.jpg`;
  try {
    const picks = fs.readdirSync(dir).filter(f => /^nfl-picks-\d{4}-\d{2}-\d{2}\.(png|jpg)$/.test(f)).sort();
    if (picks.length) return `/img/share/${picks[picks.length - 1]}`;
  } catch (e) {}
  return "/img/share/nfl-picks-2026-12-20.png";
}

function statusMeta(injRow) {
  if (!injRow) {
    return {
      pill: "Active · Not on injury report",
      cls: "good",
      answer: "is not listed on this week's injury report and is expected to play.",
      detail: ""
    };
  }
  const raw = String(injRow.status || injRow.game_status || "").trim();
  const low = raw.toLowerCase();
  // On the week's practice report but no game status yet (early week). Say what the report says
  // instead of "not listed ... expected to play" (growth runner, 2026-12-30: Xavier Worthy did not
  // practice and read "expected to play").
  if (!raw && injRow.practice_only) {
    const pr = String(injRow.practice || "").trim();
    const prLow = pr.toLowerCase();
    const short = /did not/.test(prLow) ? "Did not practice" : /limited/.test(prLow) ? "Limited practice" : /full/.test(prLow) ? "Full practice" : "On practice report";
    const why = injRow.injury ? ` (${injRow.injury})` : "";
    return {
      pill: `${short}${why}`,
      cls: /full/.test(prLow) ? "good" : "warn",
      answer: `is on this week's practice report${why}: ${pr ? pr.replace(/ In Practice$| in Practice$/i, "") : "listed"} in the latest practice. There is no game status yet; the final injury report before the game sets it.`,
      detail: [injRow.injury || "", pr].filter(Boolean).join(" · ")
    };
  }
  const detail = [injRow.injury || injRow.body_part || "", injRow.practice || injRow.practice_status || ""].filter(Boolean).join(" · ");
  if (/^(out|ir|injured reserve|inactive|suspended|pup)/.test(low)) {
    return {
      pill: `Out${injRow.injury ? ` (${injRow.injury})` : ""}`,
      cls: "bad",
      answer: `is listed ${raw} for this game${detail ? ` (${detail})` : ""}.`,
      detail
    };
  }
  if (/doubtful/.test(low)) {
    return {
      pill: `Doubtful${injRow.injury ? ` (${injRow.injury})` : ""}`,
      cls: "bad",
      answer: `is listed Doubtful for this game${detail ? ` (${detail})` : ""}.`,
      detail
    };
  }
  if (/questionable/.test(low)) {
    return {
      pill: `Questionable${injRow.injury ? ` (${injRow.injury})` : ""}`,
      cls: "warn",
      answer: `is listed Questionable for this game${detail ? ` (${detail})` : ""}. Final status confirms on the inactive list 90 minutes before kickoff.`,
      detail
    };
  }
  return {
    pill: raw || "Active",
    cls: "good",
    answer: `is listed ${raw || "Active"}${detail ? ` (${detail})` : ""}.`,
    detail
  };
}

// This season's numbers from the matchup file (sides.<side>.this_season), so "<player> stats this
// season" and "passing yards per game" searches get an answer (audience brief, Dec 27).
function seasonLineFor(p, game) {
  const side = p.team === game.home ? "home" : p.team === game.away ? "away" : null;
  const ts = side && game.sides && game.sides[side] && game.sides[side].this_season;
  if (!ts) return null;
  const key = normName(p.name);
  const row = ["qb", "rb1", "rb2", "wr1", "wr2", "te"].map(k => ts[k]).find(r => r && normName(r.name) === key);
  if (!row || !row.games) return null;
  const pos = String(row.pos || "").toUpperCase();
  const g = row.games;
  if (pos === "QB") return `${row.pass_ypg} passing yards a game over ${g} games (${row.pass_yds} in all), ${row.pass_td} touchdown passes and ${row.ints} interceptions, ${row.comp_pct}% completions.`;
  if (pos === "RB") return `${row.rush_ypg} rushing yards a game over ${g} games (${row.rush_yds} in all, ${row.ypc} a carry), ${row.rush_td} rushing touchdowns, plus ${row.rec} catches for ${row.rec_yds} yards.`;
  return `${row.rec_ypg} receiving yards a game over ${g} games (${row.rec} catches for ${row.rec_yds} yards on ${row.tgt} targets), ${row.rec_td} receiving touchdowns.`;
}

// Recent games from Leo's graded props log (data/nfl/nfl-props-graded.csv), so "<qb> passing yards
// last 5 games" searches get an answer (audience brief, Dec 27). Only games Leo graded are listed, and
// each carries its week, so a skipped game shows as a gap instead of being hidden.
let GRADED_ROWS = null;
function gradedRows() {
  if (GRADED_ROWS) return GRADED_ROWS;
  GRADED_ROWS = [];
  let txt = "";
  try { txt = fs.readFileSync(path.join(ROOT, "data/nfl/nfl-props-graded.csv"), "utf8"); } catch (e) { return GRADED_ROWS; }
  const lines = txt.split(/\r?\n/).filter(Boolean);
  const head = (lines.shift() || "").split(",");
  const ix = k => head.indexOf(k);
  const I = { date: ix("date"), week: ix("week"), gid: ix("game_id"), mu: ix("matchup"), team: ix("team"), opp: ix("opponent"),
    player: ix("player"), market: ix("market"), actual: ix("actual"), excluded: ix("excluded") };
  if (Object.values(I).some(v => v < 0)) return GRADED_ROWS;
  for (const ln of lines) {
    const c = ln.split(",");
    if (c.length !== head.length) continue;
    const actual = c[I.actual];
    if (c[I.excluded] || actual === "" || !Number.isFinite(+actual)) continue;
    GRADED_ROWS.push({ date: c[I.date], week: c[I.week], gid: c[I.gid], away: (c[I.mu].split("@")[0] || "").trim(),
      team: c[I.team], opp: c[I.opp], key: normName(c[I.player]), market: c[I.market], actual: +actual });
  }
  return GRADED_ROWS;
}
const RECENT_MKT = { QB_PASS_YARDS: "passing yards", RB_RUSH_YARDS: "rushing yards", WR_REC_YARDS: "receiving yards" };
function recentLineFor(p) {
  const key = normName(p.name);
  const mine = gradedRows().filter(r => r.key === key && RECENT_MKT[r.market]);
  if (!mine.length) return null;
  const pos = String(p.pos || "").toUpperCase();
  const pref = pos.startsWith("QB") ? "QB_PASS_YARDS" : pos.startsWith("RB") ? "RB_RUSH_YARDS" : (pos.startsWith("WR") || pos.startsWith("TE")) ? "WR_REC_YARDS" : null;
  const counts = {};
  mine.forEach(r => { counts[r.market] = (counts[r.market] || 0) + 1; });
  const market = (pref && counts[pref]) ? pref : Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  const seen = new Set();
  const games = mine.filter(r => r.market === market).sort((a, b) => (a.date < b.date ? 1 : -1))
    .filter(r => (seen.has(r.gid) ? false : (seen.add(r.gid), true))).slice(0, 5);
  if (games.length < 3) return null;
  const avg = Math.round(games.reduce((s, r) => s + r.actual, 0) / games.length);
  const list = games.map(r => `${r.actual} ${r.team === r.away ? "at" : "vs"} the ${TEAMS.nick(r.opp)} (Week ${r.week})`).join(", ");
  return { label: RECENT_MKT[market], n: games.length, avg, list };
}

function renderPlayerPage({ p, game, leans, recs, tds, teammates }) {
  const seasonLine = seasonLineFor(p, game);
  const recent = recentLineFor(p);
  const recentP = recent
    ? `<p style="margin:${seasonLine ? "8px" : "0"} 0 0">Last ${recent.n} games Leo graded, ${esc(recent.label)}: ${esc(recent.list)}. That is ${recent.avg} a game.</p>`
    : "";
  const seasonHtml = (seasonLine || recentP)
    ? `<section class="panel" aria-label="This season"><h2 style="margin:0 0 8px;font-size:1.15rem">${esc(p.name)} this season</h2>${seasonLine ? `<p style="margin:0">${esc(p.name)}: ${esc(seasonLine)}</p>` : ""}${recentP}</section>`
    : "";
  const fullTeam = TEAMS.full(p.team);
  const nickTeam = TEAMS.nick(p.team);
  const oppCode = p.team === game.home ? game.away : game.home;
  const oppFull = TEAMS.full(oppCode);
  const oppNick = TEAMS.nick(oppCode);
  const isHome = p.team === game.home;
  const matchupTitle = `${TEAMS.nick(game.away)} at ${TEAMS.nick(game.home)}`;
  const matchupUrl = NFU.matchupUrl(game.away, game.home);
  const urlPath = `/nfl/players/${p.slug}/`;
  const fullUrl = ORIGIN + urlPath;
  const shareImg = shareImageFor(game.game_id);
  const st = statusMeta(p.injury);

  const title = `Is ${p.name} Playing? ${p.name} Injury Status & Week ${game.week || ""} Projections | Leo`;
  const desc = `${p.name} (${fullTeam}) injury status and Leo's Week ${game.week || ""} projections for ${matchupTitle} (${niceDate(game.date)}). ${p.name} ${st.answer}`;

  const projRows = (p.props || []).map(pr => {
    const mkt = MKT_LABEL[pr.market] || pr.market;
    const lineStr = pr.line != null ? `${pr.line} yds` : "Line pending";
    const gap = pr.line != null && pr.projection != null ? Math.round((pr.projection - pr.line) * 10) / 10 : null;
    const gapStr = gap != null ? `${gap > 0 ? "+" : ""}${gap} yds` : "Pending";
    return `<tr>
      <td><strong>${esc(mkt)}</strong></td>
      <td class="num"><strong>${esc(pr.projection)} yds</strong></td>
      <td class="num">${esc(lineStr)}</td>
      <td class="num">${esc(gapStr)}</td>
    </tr>`;
  }).join("");

  const tdRow = p.tdProb != null ? `<tr>
    <td><strong>Anytime Touchdown</strong></td>
    <td class="num"><strong>${Math.round(p.tdProb * 100)}%</strong></td>
    <td class="num">${p.tdPrice != null ? esc(fmtAm(p.tdPrice)) : "Market"}</td>
    <td class="num">Leo TD chance</td>
  </tr>` : "";

  const callsHtml = [...leans, ...recs, ...tds].map(c => {
    const label = c.kind === "td"
      ? `Leo's TD Projection: Anytime Touchdown${c.price != null ? ` (${fmtAm(c.price)})` : ""}`
      : `${c.kind === "rec" ? "Leo's WR Receiving Lean" : "Leo's NFL Lean"}: ${c.side === "under" ? "Under" : "Over"} ${c.line} ${MKT_LABEL[c.market] || "yards"}${c.price != null ? ` (${fmtAm(c.price)})` : ""}`;
    const sub = c.kind === "td"
      ? `Leo gives ${p.name} a ${Math.round((c.chance || 0) * 100)}% chance to score.`
      : `Leo projects ${c.projection} yards.`;
    return `<div class="call-banner">
      <span class="call-tag">LEO&rsquo;S NFL LEAN</span>
      <strong>${esc(label)}</strong>
      <div class="call-sub">${esc(sub)}</div>
    </div>`;
  }).join("");

  const projSummary = (p.props || []).length
    ? p.props.map(pr => `${pr.projection} ${(MKT_LABEL[pr.market] || "yards").toLowerCase()}`).join(", ")
    : `check again after final practice reports for updated Week ${game.week || ""} projections`;

  const faqItems = [
    {
      q: `Is ${p.name} playing in Week ${game.week || ""} against the ${oppNick}?`,
      a: `According to the latest Week ${game.week || ""} report for ${matchupTitle} (${niceDate(game.date)}), ${p.name} (${fullTeam}) ${st.answer}`
    },
    {
      q: `What are Leo's ${p.name} player prop projections for ${matchupTitle}?`,
      a: (p.props || []).length
        ? `For ${matchupTitle} (${niceDate(game.date)}), Leo projects ${p.name} for ${projSummary}${p.tdProb != null ? ` and a ${Math.round(p.tdProb * 100)}% chance to score an anytime touchdown` : ""}.`
        : `${p.name} does not currently have an active yardage projection posted for ${matchupTitle} (${st.pill}).`
    }
  ];

  const jsonldProfile = {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    "dateModified": new Date().toISOString(),
    "mainEntity": {
      "@type": "Person",
      "name": p.name,
      "memberOf": { "@type": "SportsTeam", "name": fullTeam, "sport": "American Football" },
      "description": desc
    }
  };
  const jsonldBreadcrumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Home", "item": `${ORIGIN}/` },
      { "@type": "ListItem", "position": 2, "name": "NFL", "item": `${ORIGIN}/nfl/scoreboard/` },
      { "@type": "ListItem", "position": 3, "name": "NFL Players", "item": `${ORIGIN}/nfl/players/` },
      { "@type": "ListItem", "position": 4, "name": p.name, "item": fullUrl }
    ]
  };
  const jsonldFaq = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": faqItems.map(f => ({
      "@type": "Question",
      "name": f.q,
      "acceptedAnswer": { "@type": "Answer", "text": f.a }
    }))
  };

  const peersHtml = teammates.slice(0, 8).map(t => `<a class="peer-chip" href="/nfl/players/${esc(t.slug)}/"><strong>${esc(t.name)}</strong><span>${esc(TEAMS.nick(t.team))}${t.pos ? ` &middot; ${esc(t.pos)}` : ""}</span></a>`).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
${GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(fullUrl)}">
<meta property="og:type" content="profile">
<meta property="og:site_name" content="Leo">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(fullUrl)}">
<meta property="og:image" content="${ORIGIN}${shareImg}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${ORIGIN}${shareImg}">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/scoreboard.css">
<script type="application/ld+json">${JSON.stringify(jsonldProfile)}</script>
<script type="application/ld+json">${JSON.stringify(jsonldBreadcrumbs)}</script>
<script type="application/ld+json">${JSON.stringify(jsonldFaq)}</script>
<style>
.pl-wrap{max-width:960px;margin:0 auto;padding:18px 16px 40px}
.crumbs{font-size:.78rem;color:var(--text-dim);margin:0 0 12px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.crumbs a{color:var(--accent2);text-decoration:none;font-weight:700}
.pl-hero{background:var(--bg-card);border:1px solid var(--border);border-top:3px solid #C9A84C;border-radius:16px;padding:20px 22px;margin-bottom:16px}
.pl-hero h1{margin:4px 0 6px;font-size:clamp(1.5rem,3.2vw,2.1rem);line-height:1.15}
.pill{display:inline-block;padding:4px 10px;border-radius:999px;font-size:.76rem;font-weight:800;letter-spacing:.03em}
.pill.good{background:#E6F4EC;color:#14532D;border:1px solid #B7DFC7}
.pill.warn{background:#FEF5E7;color:#9A6B00;border:1px solid #F3D59B}
.pill.bad{background:#FDECEC;color:#991B1B;border:1px solid #F5B8B8}
.qa-box{background:#FAF7F0;border:1px solid #DFD4BC;border-left:4px solid #C9A84C;border-radius:12px;padding:14px 16px;margin:0 0 16px}
.qa-k{font-size:.72rem;font-weight:800;text-transform:uppercase;letter-spacing:.07em;color:#8A6816;margin-bottom:4px}
.qa-p{margin:0;font-size:.96rem;line-height:1.5;color:#1A2535}
.call-banner{background:#1A2535;color:#F5F0E8;border-left:4px solid #C9A84C;border-radius:12px;padding:13px 16px;margin:0 0 14px}
.call-tag{display:inline-block;background:#C9A84C;color:#141D29;font-size:.68rem;font-weight:900;letter-spacing:.07em;padding:2px 8px;border-radius:999px;margin-right:8px}
.call-sub{font-size:.84rem;color:rgba(245,240,232,.84);margin-top:4px}
.panel{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:16px 18px;margin:0 0 16px}
.p-table{width:100%;border-collapse:collapse;font-size:.9rem}
.p-table th,.p-table td{padding:9px 10px;border-bottom:1px solid var(--border);text-align:left}
.p-table th{font-size:.74rem;text-transform:uppercase;letter-spacing:.05em;color:var(--text-dim)}
.p-table .num{text-align:right;font-variant-numeric:tabular-nums}
.btn-row{display:flex;flex-wrap:wrap;gap:10px;margin-top:12px}
.btn-link{display:inline-block;background:#1A2535;color:#F5F0E8;text-decoration:none;padding:9px 14px;border-radius:10px;font-weight:700;font-size:.86rem}
.btn-link.alt{background:#FAF7F0;color:#1A2535;border:1px solid #DFD4BC}
.peer-grid{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.peer-chip{display:inline-flex;flex-direction:column;background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:8px 11px;text-decoration:none;color:inherit;font-size:.84rem}
.peer-chip:hover{border-color:#C9A84C}
.peer-chip span{font-size:.74rem;color:var(--text-dim)}
.faq-item{border-top:1px solid var(--border);padding:10px 0}
.faq-item:first-child{border-top:0;padding-top:0}
.faq-item h3{margin:0 0 4px;font-size:.96rem}
.faq-item p{margin:0;font-size:.88rem;color:var(--text-dim);line-height:1.5}
</style>
</head>
<body>
<nav id="nav"></nav>
<main class="pl-wrap">
  <div class="crumbs"><a href="/">Home</a> &rsaquo; <a href="/nfl/scoreboard/">NFL</a> &rsaquo; <a href="/nfl/players/">NFL Players</a> &rsaquo; <span>${esc(p.name)}</span></div>

  <header class="pl-hero">
    <div style="font-size:.75rem;font-weight:800;text-transform:uppercase;letter-spacing:.07em;color:#8A6816">${esc(fullTeam)}${p.pos ? ` &middot; ${esc(p.pos)}` : ""} &middot; Week ${esc(game.week || "")} (${esc(niceDate(game.date))})</div>
    <h1>${esc(p.name)}: Injury Status &amp; Week ${esc(game.week || "")} Projections</h1>
    <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:8px;align-items:center">
      <span class="pill ${st.cls}">${esc(st.pill)}</span>
      <span style="font-size:.84rem;color:var(--text-dim)">${esc(nickTeam)} ${isHome ? "vs" : "at"} ${esc(oppNick)}${game.kickoff ? ` &middot; ${esc(fmtKickoffET(game.kickoff))}` : ""}</span>
    </div>
  </header>

  <section class="qa-box" aria-label="Playing status answer">
    <div class="qa-k">Is ${esc(p.name)} playing?</div>
    <p class="qa-p"><strong>${esc(p.name)}</strong> (${esc(fullTeam)}) ${esc(st.answer)} Matchup: <a href="${esc(matchupUrl)}" style="color:#8A6816;font-weight:700">${esc(matchupTitle)}</a> (${esc(niceDate(game.date))}).</p>
  </section>

  ${callsHtml}

  ${seasonHtml}

  <section class="panel" aria-label="Leo projections">
    <h2 style="margin:0 0 8px;font-size:1.15rem">Leo&rsquo;s Week ${esc(game.week || "")} Projections for ${esc(p.name)}</h2>
    ${(projRows || tdRow) ? `<div style="overflow-x:auto"><table class="p-table">
      <thead><tr><th>Market</th><th class="num">Leo Projects</th><th class="num">Line</th><th class="num">Gap</th></tr></thead>
      <tbody>${projRows}${tdRow}</tbody>
    </table></div>` : `<p style="margin:0;color:var(--text-dim)">No active yardage projection posted for ${esc(p.name)} in ${esc(matchupTitle)} (${esc(st.pill)}).</p>`}
    <div class="btn-row">
      <a class="btn-link" href="${esc(matchupUrl)}">Full ${esc(matchupTitle)} Preview &rarr;</a>
      <a class="btn-link alt" href="/nfl/receiving-yards/">NFL Receiving Yards</a>
      <a class="btn-link alt" href="/nfl/anytime-touchdowns/">Anytime Touchdowns</a>
    </div>
  </section>

  <section class="top-signup" id="signup" data-leo-top-signup aria-label="Get Leo's Free NFL Card" style="background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:14px;padding:16px 18px;margin:0 0 16px">
    <div style="font-size:.7rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#E4C878">Free NFL Card by Email</div>
    <h2 style="margin:4px 0 6px;font-size:1.25rem;color:#fff">Get Leo&rsquo;s NFL Projections Before Kickoff</h2>
    <p style="margin:0 0 10px;font-size:.86rem;color:rgba(245,240,232,.84)">Game reads, yardage projections and anytime touchdown probabilities delivered before kickoff, graded in public. Or <a href="/membership/#join" style="color:#E4C878;font-weight:700;text-decoration:underline">start a 7-day free trial</a> for the Member Lab.</p>
    <form class="lydia-signup-form" data-list="free-preview" style="display:flex;gap:8px;flex-wrap:wrap">
      <input type="email" name="email" required placeholder="Enter your email" aria-label="Email address" style="flex:1 1 200px;min-width:0;border:0;border-radius:8px;padding:10px 12px;background:#fff;color:#1A2535">
      <input type="hidden" name="bot-field">
      <button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:8px;padding:10px 16px;font-weight:900;cursor:pointer">Send Free Card &rarr;</button>
    </form>
  </section>

  ${peersHtml ? `<section class="panel" aria-label="More players in this game">
    <h2 style="margin:0 0 4px;font-size:1.05rem">More players in ${esc(matchupTitle)}</h2>
    <div class="peer-grid">${peersHtml}</div>
  </section>` : ""}

  <section class="panel" aria-label="FAQ">
    <h2 style="margin:0 0 10px;font-size:1.1rem">Frequently Asked Questions</h2>
    ${faqItems.map(f => `<div class="faq-item"><h3>${esc(f.q)}</h3><p>${esc(f.a)}</p></div>`).join("")}
  </section>
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>renderNav("/nfl/players/"); renderFooter();</script>
</body>
</html>`;
}

function renderHub(byGame, date) {
  const shareImg = shareImageFor(null);
  const sections = byGame.map(g => {
    const title = `${TEAMS.nick(g.game.away)} at ${TEAMS.nick(g.game.home)}`;
    const mUrl = NFU.matchupUrl(g.game.away, g.game.home);
    const items = g.players.map(p => {
      const st = statusMeta(p.injury);
      return `<a class="p-card" href="/nfl/players/${esc(p.slug)}/">
        <div class="p-top"><strong>${esc(p.name)}</strong><span class="pill ${st.cls}">${esc(st.pill.split(" ")[0])}</span></div>
        <div class="p-sub">${esc(TEAMS.nick(p.team))}${p.pos ? ` &middot; ${esc(p.pos)}` : ""}${p.props[0] ? ` &middot; Leo ${esc(p.props[0].projection)} yds` : ""}</div>
      </a>`;
    }).join("");
    return `<section class="g-sec">
      <div class="g-hdr"><h2>${esc(title)}</h2><a href="${esc(mUrl)}">Matchup preview &rarr;</a></div>
      <div class="p-grid">${items}</div>
    </section>`;
  }).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
${GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>NFL Player Injury Status &amp; Prop Projections | Leo by ND Horizon</title>
<meta name="description" content="Live NFL player injury status and Leo's Week projections for focus games: passing, rushing, receiving yards and anytime touchdowns.">
<link rel="canonical" href="${ORIGIN}/nfl/players/">
<meta property="og:type" content="website">
<meta property="og:title" content="NFL Player Injury Status &amp; Prop Projections | Leo">
<meta property="og:description" content="Is your player playing? Live NFL injury status and Leo's prop projections for focus games.">
<meta property="og:url" content="${ORIGIN}/nfl/players/">
<meta property="og:image" content="${ORIGIN}${shareImg}">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/scoreboard.css">
<style>
.hub-wrap{max-width:1020px;margin:0 auto;padding:20px 16px 40px}
.g-sec{margin:0 0 22px}
.g-hdr{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px}
.g-hdr h2{margin:0;font-size:1.18rem}
.g-hdr a{color:#8A6816;font-weight:700;text-decoration:none;font-size:.86rem}
.p-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}
.p-card{display:block;background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:11px 13px;text-decoration:none;color:inherit}
.p-card:hover{border-color:#C9A84C}
.p-top{display:flex;justify-content:space-between;align-items:center;gap:6px}
.p-sub{font-size:.78rem;color:var(--text-dim);margin-top:4px}
.pill{padding:2px 8px;border-radius:999px;font-size:.7rem;font-weight:800}
.pill.good{background:#E6F4EC;color:#14532D}
.pill.warn{background:#FEF5E7;color:#9A6B00}
.pill.bad{background:#FDECEC;color:#991B1B}
</style>
</head>
<body>
<nav id="nav"></nav>
<main class="hub-wrap">
  <p style="font-size:.74rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#8A6816;margin:0 0 4px">NFL Focus Games &middot; ${esc(niceDate(date))}</p>
  <h1 style="margin:0 0 8px">NFL Player Status &amp; Projections</h1>
  <p style="color:var(--text-dim);margin:0 0 20px">Playing status, injury reports, and Leo&rsquo;s yardage and touchdown projections for key players in this week&rsquo;s focus games.</p>
  ${sections}
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>renderNav("/nfl/players/"); renderFooter();</script>
</body>
</html>`;
}

function main() {
  const focusDoc = readJson(path.join(ROOT, "data/nfl/lean-focus.json"), {});
  const dates = Object.keys(focusDoc).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort();
  const argDate = process.argv.slice(2).find(a => /^\d{4}-\d{2}-\d{2}$/.test(a));
  const date = argDate || dates[dates.length - 1];
  if (!date) { console.log("nfl players: no focus date found"); return; }

  const focusSet = new Set((focusDoc[date] || []).map(gameKey));
  const matchups = readJson(path.join(ROOT, `data/nfl/matchups/${date}.json`), []);
  const allMatchups = Array.isArray(matchups) ? matchups : [];
  const focusGames = focusSet.size
    ? allMatchups.filter(m => focusSet.has(gameKey(`${m.away}@${m.home}`)))
    : (allMatchups.length > 0 && allMatchups.length <= 2 ? allMatchups : []);
  if (!focusGames.length) { console.log(`nfl players ${date}: no focus games in matchups JSON`); return; }

  const leanDoc = readJson(path.join(ROOT, `data/nfl/lean-picks/${date}.json`), { calls: [] });
  const recDoc = readJson(path.join(ROOT, `data/nfl/rec-picks/${date}.json`), { calls: [] });
  const tdDoc = date < "2026-12-20"
    ? readJson(path.join(ROOT, `data/nfl/td-picks/${date}.json`), { picks: { official: [] } })
    : { picks: { official: [] } };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const byGame = [];
  let built = 0;

  for (const game of focusGames) {
    const pMap = new Map();
    const upsert = (name, team, pos) => {
      const sl = slugify(name);
      if (!sl) return null;
      if (!pMap.has(sl)) pMap.set(sl, { name, slug: sl, team, pos: pos || "", props: [], injury: null, tdProb: null, tdPrice: null });
      const obj = pMap.get(sl);
      if (!obj.pos && pos) obj.pos = pos;
      return obj;
    };

    // 1. All projected skill players from m.leo.props
    for (const pr of (game.leo && game.leo.props) || []) {
      const obj = upsert(pr.player, pr.team, pr.depth || pr.position || "");
      if (obj) obj.props.push(pr);
    }
    // 1b. The listed starting QB for each side, even with no projection yet
    //     (a first career start, e.g. Will Howard Dec 27), so "is <QB> starting" has a page.
    for (const side of ["away", "home"]) {
      const qb = game[`${side}_qb_name`] || (game.listed_qb && game.listed_qb[side]);
      if (qb) upsert(qb, game[side], "QB1");
    }
    // 2. Anytime TD chances
    const rawTd = game.td_props || game.td_props_early || [];
    const tdList = Array.isArray(rawTd) ? rawTd : Object.values(rawTd || {}).flat();
    for (const td of tdList) {
      if (!td || typeof td !== "object") continue;
      const sl = slugify(td.player || td.name);
      // A player with a touchdown chance but no yardage projection (e.g. TE Isaiah Likely, Dec 28)
      // still gets a page, so "<player> props" searches never 404.
      if (sl && !pMap.has(sl) && (td.player || td.name)) upsert(td.player || td.name, td.team || "", td.depth || td.position || "");
      if (sl && pMap.has(sl)) {
        const obj = pMap.get(sl);
        if (td.prob != null || td.chance != null) obj.tdProb = td.prob ?? td.chance;
        if (td.price != null || td.odds != null) obj.tdPrice = td.price ?? td.odds;
      }
    }
    // 3. Injuries for QB/RB/WR/TE (catches injured stars like Trevor Lawrence!)
    for (const side of ["away", "home"]) {
      const team = game[side];
      const rawInj = game.injuries && game.injuries[side];
      const list = Array.isArray(rawInj) ? rawInj : ((rawInj && Array.isArray(rawInj.listed)) ? rawInj.listed : []);
      for (const r of list) {
        const nm = r.player || r.name;
        const pos = String(r.position || r.pos || "").toUpperCase();
        if (!nm) continue;
        const sl = slugify(nm);
        if (pMap.has(sl)) {
          pMap.get(sl).injury = r;
        } else if (/^(QB|RB|WR|TE)$/.test(pos)) {
          const obj = upsert(nm, team, pos);
          if (obj) obj.injury = r;
        }
      }
    }
    // 3b. Practice report rows (early in the week there is no game status yet). A listed row wins.
    for (const side of ["away", "home"]) {
      const rawInj = game.injuries && game.injuries[side];
      const prac = (rawInj && !Array.isArray(rawInj) && Array.isArray(rawInj.practice)) ? rawInj.practice : [];
      for (const r of prac) {
        const sl = slugify(r.player || r.name);
        if (sl && pMap.has(sl) && !pMap.get(sl).injury) pMap.get(sl).injury = { ...r, practice_only: true };
      }
    }

    const players = [...pMap.values()].sort((a, b) => (b.props.length - a.props.length) || a.name.localeCompare(b.name));
    byGame.push({ game, players });

    for (const p of players) {
      const nk = normName(p.name);
      const leans = (leanDoc.calls || []).filter(c => c.game_id === game.game_id && normName(c.player) === nk).map(c => ({ ...c, kind: "lean" }));
      const recs = (recDoc.calls || []).filter(c => c.game_id === game.game_id && normName(c.player) === nk).map(c => ({ ...c, kind: "rec" }));
      const tds = ((tdDoc.picks && tdDoc.picks.official) || []).filter(c => c.game_id === game.game_id && normName(c.player) === nk).map(c => ({ ...c, kind: "td" }));
      const teammates = players.filter(x => x.slug !== p.slug);
      const html = renderPlayerPage({ p, game, leans, recs, tds, teammates });
      const dir = path.join(OUT_DIR, p.slug);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "index.html"), html);
      built++;
    }
  }

  fs.writeFileSync(path.join(OUT_DIR, "index.html"), renderHub(byGame, date));
  console.log(`nfl players ${date}: built ${built} player pages across ${focusGames.length} focus games + /nfl/players/ hub`);
}

if (require.main === module) main();
module.exports = { main };
