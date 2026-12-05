#!/usr/bin/env node
/**
 * Build the NFL Referee Crew ATS & Home ML Trends Hub:
 *   /nfl/referees/index.html
 *
 * Reads data/nfl/referees.json (2023-2026 regular-season crew history) and
 * active week assignments from data/nfl/picks-<date>.json. Pure display script.
 *
 * Usage: node scripts/build-nfl-referees-page.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { GA_HEAD } = require("./lib/ga");
const TEAMS = require("./lib/nfl-teams");
const URLS = require("./lib/nfl-urls");

const ROOT = path.resolve(__dirname, "..");
const ORIGIN = "https://ndhorizon.com";
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct1 = v => v == null ? "—" : (v * 100).toFixed(1) + "%";
const uFmt = v => v == null ? "—" : (v > 0 ? "+" : "") + Number(v).toFixed(2) + "u";
const slugify = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const pairHref = (a, h) => `/nfl/matchups/${[slugify(TEAMS.nick(a)), slugify(TEAMS.nick(h))].sort().join("-vs-")}/`;

function loadActiveWeekGames() {
  const dir = path.join(ROOT, "data/nfl");
  const now = Date.now();
  const all = [];
  for (const f of fs.readdirSync(dir)) {
    const m = f.match(/^picks-(\d{4}-\d{2}-\d{2})\.json$/);
    if (!m) continue;
    const d = Date.parse(m[1] + "T12:00:00Z");
    if (!(d > now - 5 * 864e5 && d < now + 9 * 864e5)) continue;
    try {
      const arr = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
      if (Array.isArray(arr)) for (const g of arr) if (g && g.away && g.home) all.push(g);
    } catch (e) {}
  }
  const weeks = [...new Set(all.map(g => Number(g.week)).filter(Number.isFinite))].sort((a, b) => a - b);
  const activeWeek = weeks.find(w => all.some(g => Number(g.week) === w && Date.parse(`${g.date}T23:59:00Z`) >= now - 864e5)) || weeks[weeks.length - 1] || null;
  const games = activeWeek ? all.filter(g => Number(g.week) === activeWeek).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.kickoff || "").localeCompare(String(b.kickoff || ""))) : [];
  return { week: activeWeek, games };
}

function build() {
  const refPath = path.join(ROOT, "data/nfl/referees.json");
  if (!fs.existsSync(refPath)) {
    console.log("No data/nfl/referees.json found.");
    return;
  }
  const doc = JSON.parse(fs.readFileSync(refPath, "utf8"));
  const refMap = doc.referees || {};
  const { week, games } = loadActiveWeekGames();

  const refHref = name => `/nfl/referees/${slugify(name)}/`;
  const gamesByRef = {};
  for (const [gid, gd] of Object.entries(doc.games || {})) {
    if (!gd || !gd.referee) continue;
    (gamesByRef[gd.referee] = gamesByRef[gd.referee] || []).push({ game_id: gid, ...gd });
  }
  for (const list of Object.values(gamesByRef)) {
    list.sort((a, b) => Number(b.week || 0) - Number(a.week || 0) || String(b.date || "").localeCompare(String(a.date || "")));
  }

  const rows = Object.entries(refMap).map(([name, d]) => {
    const s = d.since_2023 || {};
    const r4 = d.rolling_4y || s;
    const rawLean = (r4 && r4.lean) || s.lean || "neutral";
    return {
      name,
      slug: slugify(name),
      href: refHref(name),
      n: s.n || 0,
      lean: rawLean === "home" ? "home_ats" : rawLean === "away" ? "road_ats" : rawLean,
      homeAts: s.home_ats || "—",
      homeAtsPct: s.home_ats_pct != null ? Number(s.home_ats_pct) : null,
      homeAtsU: s.home_ats_units != null ? Number(s.home_ats_units) : null,
      homeMl: s.home_ml || "—",
      homeMlPct: s.home_ml_pct != null ? Number(s.home_ml_pct) : null,
      homeMlU: s.home_ml_units != null ? Number(s.home_ml_units) : null,
      favAts: s.home_fav_ats || "—",
      dogAts: s.home_dog_ats || "—",
      ou: s.over_under || "—",
      overPct: s.over_pct != null ? Number(s.over_pct) : null,
      rolling4y: r4,
      bySeason: d.by_season || {},
      games2026: gamesByRef[name] || [],
    };
  }).filter(r => r.n >= 10).sort((a, b) => (b.homeAtsPct ?? 0) - (a.homeAtsPct ?? 0));

  const qual = rows.filter(r => r.n >= 30);
  const mostHome = qual[0] || rows[0];
  const mostRoad = qual[qual.length - 1] || rows[rows.length - 1];
  const mostOver = qual.slice().sort((a, b) => (b.overPct ?? 0) - (a.overPct ?? 0))[0];
  const assignedGames = games.filter(g => g.referee);

  const leanBadge = l => {
    if (l === "home_ats") return '<span class="rb home">Home ATS Lean</span>';
    if (l === "road_ats") return '<span class="rb road">Road ATS Lean</span>';
    return '<span class="rb neut">Neutral</span>';
  };

  const assignCards = assignedGames.length
    ? `<div class="asgn-grid">${assignedGames.map(g => {
        const r = rows.find(x => x.name === g.referee) || null;
        const align = g.calls && g.calls.spread && g.calls.spread.ref_alignment ? g.calls.spread.ref_alignment : (g.calls && g.calls.ml && g.calls.ml.ref_alignment) || "neutral";
        const day = new Date(g.date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
        const href = pairHref(g.away, g.home);
        return `<div class="asgn-card">
          <div class="ac-top"><span>${esc(day)}</span>${r ? leanBadge(r.lean) : ""}</div>
          <a class="ac-match" href="${esc(href)}" style="text-decoration:none;color:var(--accent2)">
            <img src="/img/nfl/${encodeURIComponent(g.away)}.png" alt="" width="22" height="22" loading="lazy">
            <span>${esc(TEAMS.nick(g.away))} @ ${esc(TEAMS.nick(g.home))}</span>
            <img src="/img/nfl/${encodeURIComponent(g.home)}.png" alt="" width="22" height="22" loading="lazy">
          </a>
          <div class="ac-ref">${r ? `<a href="${esc(r.href)}" style="color:var(--accent2);font-weight:800">${esc(g.referee)}</a>` : `<b>${esc(g.referee)}</b>`}</div>
          <div class="ac-stats">${r
            ? `Home ATS <b>${esc(r.homeAts)}</b> (${pct1(r.homeAtsPct)}) &middot; Home ML <b>${esc(r.homeMl)}</b> (${pct1(r.homeMlPct)}) &middot; O/U ${esc(r.ou)}`
            : "Crew history pending"}</div>
          ${align !== "neutral" ? `<div class="ac-sig ${align}">Leo spread gate: <b>${align === "tailwind" ? "Tailwind" : "Headwind"}</b></div>` : ""}
        </div>`;
      }).join("")}</div>`
    : `<div class="card small dim">Week ${week || ""} referee assignments appear here as soon as the NFL posts official crews (typically Wednesday/Thursday).</div>`;

  const tableRows = rows.map(r => {
    const atsCls = r.homeAtsPct >= 0.56 ? "pos" : r.homeAtsPct <= 0.44 ? "neg" : "";
    const ouCls = r.overPct >= 0.56 ? "pos" : r.overPct <= 0.44 ? "neg" : "";
    const assigned = assignedGames.find(g => g.referee === r.name);
    const wkCell = assigned ? `<a href="${esc(pairHref(assigned.away, assigned.home))}">${esc(TEAMS.nick(assigned.away))} @ ${esc(TEAMS.nick(assigned.home))}</a>` : '<span class="dim">—</span>';
    return `<tr data-lean="${esc(r.lean)}" data-assigned="${assigned ? "1" : "0"}" data-search="${esc(r.name.toLowerCase())}" data-name="${esc(r.name)}" data-n="${r.n}" data-atspct="${(r.homeAtsPct ?? 0).toFixed(4)}" data-atsu="${(r.homeAtsU ?? 0).toFixed(2)}" data-mlpct="${(r.homeMlPct ?? 0).toFixed(4)}" data-overpct="${(r.overPct ?? 0).toFixed(4)}">
      <td><a href="${esc(r.href)}" style="color:var(--accent2);font-weight:800">${esc(r.name)}</a></td>
      <td class="num">${r.n}</td>
      <td class="num"><span class="${atsCls}"><b>${esc(r.homeAts)}</b> (${pct1(r.homeAtsPct)})</span></td>
      <td class="num ${r.homeAtsU > 0 ? "pos" : r.homeAtsU < 0 ? "neg" : ""}">${uFmt(r.homeAtsU)}</td>
      <td class="num">${esc(r.homeMl)} (${pct1(r.homeMlPct)})</td>
      <td class="num hide-md">${esc(r.favAts)} / ${esc(r.dogAts)}</td>
      <td class="num ${ouCls}">${esc(r.ou)} (${pct1(r.overPct)})</td>
      <td>${leanBadge(r.lean)}</td>
      <td class="hide-sm">${wkCell}</td>
    </tr>`;
  }).join("");

  const title = `NFL Referee ATS Trends & Home ML Records (2023–2026)${week ? ` · Week ${week} Crews` : ""} | Leo`;
  const desc = `Every active NFL head referee's Home ATS, Home Moneyline, and Over/Under record since 2023 (${rows.length} crews), plus Week ${week || ""} crew assignments and Leo spread tailwind/headwind signals.`;
  const url = "/nfl/referees/";

  const faqLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${ORIGIN}${url}#page`,
        name: title.replace(/ \| Leo$/, ""),
        description: desc,
        url: ORIGIN + url,
        publisher: { "@type": "Organization", "@id": `${ORIGIN}/#organization`, name: "New Dawn Horizon", url: `${ORIGIN}/` }
      },
      {
        "@type": "FAQPage",
        mainEntity: [
          { "@type": "Question", name: "Which NFL referees are best for road teams ATS since 2023?", acceptedAnswer: { "@type": "Answer", text: mostRoad ? `${mostRoad.name} has the most road-friendly ATS profile among active high-sample crews since 2023: home teams are ${mostRoad.homeAts} (${pct1(mostRoad.homeAtsPct)}) ATS in his ${mostRoad.n} games.` : "See the sortable leaderboard above." } },
          { "@type": "Question", name: "Which NFL referees favor home teams ATS since 2023?", acceptedAnswer: { "@type": "Answer", text: mostHome ? `${mostHome.name} leads active crews for home team ATS rate since 2023 at ${mostHome.homeAts} (${pct1(mostHome.homeAtsPct)}) across ${mostHome.n} games.` : "See the sortable leaderboard above." } },
          { "@type": "Question", name: "How does Leo use NFL referee trends?", acceptedAnswer: { "@type": "Answer", text: "Leo treats strong multi-season referee Home/Road ATS skews (35+ games) as a spread filter: blocking official spread calls that run directly into a proven crew headwind, while preserving every matchup's pure model projection." } }
        ]
      }
    ]
  };

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
${GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${ORIGIN}${url}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Leo">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${ORIGIN}${url}"><meta property="og:image" content="${ORIGIN}/img/leo-card.png">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${ORIGIN}/img/leo-card.png">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<script type="application/ld+json">${JSON.stringify(faqLd).replace(/</g, "\\u003c")}</script>
<style>
.ref-shell{max-width:1120px;margin:0 auto;}
.ref-hero{margin:4px 0 18px;}
.ref-hero .eyebrow{color:var(--gold-deep);font-size:.74rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;margin:0 0 6px;}
.ref-hero h1{font-family:"EB Garamond",Georgia,serif;font-size:clamp(2rem,3.6vw,2.75rem);font-weight:600;color:var(--accent2);margin:0 0 8px;line-height:1.08;}
.ref-hero .subtitle{color:var(--text-dim);font-size:.96rem;max-width:780px;margin:0;line-height:1.55;}
.spot-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:16px 0 22px;}
@media(max-width:900px){.spot-grid{grid-template-columns:repeat(2,minmax(0,1fr));}}
@media(max-width:500px){.spot-grid{grid-template-columns:1fr;}}
.spot-card{background:var(--bg-card);border:1px solid var(--border);border-top:3px solid var(--accent);border-radius:14px;padding:14px 16px;box-shadow:var(--shadow-sm);}
.spot-card.navy{background:var(--accent2);border-color:var(--accent2);border-top-color:var(--accent);color:#F5F0E8;}
.spot-k{font-size:.64rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--gold-deep);}
.spot-card.navy .spot-k{color:#E4C878;}
.spot-v{font-size:1.3rem;font-weight:900;color:var(--accent2);margin:4px 0 2px;}
.spot-card.navy .spot-v{color:#fff;}
.spot-s{font-size:.78rem;color:var(--text-dim);line-height:1.4;}
.spot-card.navy .spot-s{color:rgba(245,240,232,.8);}

.sec-h{font-family:"EB Garamond",Georgia,serif;font-size:1.55rem;font-weight:600;color:var(--accent2);margin:26px 0 10px;padding-bottom:6px;border-bottom:1.5px solid var(--border);}
.asgn-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(275px,1fr));gap:12px;margin:0 0 20px;}
.asgn-card{display:flex;flex-direction:column;gap:6px;background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:14px 15px;text-decoration:none;color:inherit;box-shadow:var(--shadow-sm);transition:border-color .12s,transform .12s;}
.asgn-card:hover{border-color:var(--accent2);transform:translateY(-1px);text-decoration:none;}
.ac-top{display:flex;justify-content:space-between;align-items:center;font-size:.72rem;font-weight:800;color:var(--text-dim);text-transform:uppercase;}
.ac-match{display:flex;align-items:center;gap:7px;font-weight:800;color:var(--accent2);font-size:.96rem;}
.ac-match img{width:22px;height:22px;object-fit:contain;}
.ac-ref{font-size:.9rem;color:var(--text);}
.ac-stats{font-size:.78rem;color:var(--text-dim);line-height:1.4;}
.ac-stats b{color:var(--text);}
.ac-sig{font-size:.74rem;padding:4px 8px;border-radius:8px;background:var(--bg-elev);color:var(--text);}
.ac-sig.tailwind{background:rgba(47,110,74,.12);color:var(--good);}
.ac-sig.headwind{background:rgba(166,58,46,.1);color:var(--danger);}

.rb{display:inline-block;padding:2px 8px;border-radius:999px;font-size:.66rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;white-space:nowrap;}
.rb.home{background:rgba(47,110,74,.13);color:var(--good);}
.rb.road{background:rgba(166,58,46,.12);color:var(--danger);}
.rb.neut{background:var(--bg-elev);color:var(--text-dim);}

.ref-bar{display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:10px 14px;margin:0 0 12px;}
.ref-pills{display:flex;flex-wrap:wrap;gap:6px;}
.ref-pill{border:1px solid var(--border);background:var(--bg);color:var(--text-dim);border-radius:999px;padding:6px 12px;font-size:.8rem;font-weight:800;cursor:pointer;font-family:inherit;}
.ref-pill.active{background:var(--accent2);color:#FDFBF7;border-color:var(--accent2);}
.ref-search{border:1px solid var(--border);background:var(--bg);color:var(--text);border-radius:999px;padding:6px 13px;font-size:.84rem;width:200px;}

.tbl-shell{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;overflow:hidden;box-shadow:var(--shadow-sm);}
.tbl-scroll{overflow-x:auto;}
table.ref-tbl{width:100%;border-collapse:collapse;font-size:.86rem;}
table.ref-tbl th,table.ref-tbl td{padding:10px;border-bottom:1px solid var(--border);text-align:left;vertical-align:middle;}
table.ref-tbl th{background:var(--bg-elev);font-size:.66rem;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:var(--text-dim);white-space:nowrap;user-select:none;}
table.ref-tbl th.sortable{cursor:pointer;}
table.ref-tbl th.sortable:hover{color:var(--accent2);}
table.ref-tbl th.num,table.ref-tbl td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;}
table.ref-tbl tbody tr:hover{background:#F8F4EC;}
table.ref-tbl tbody tr:last-child td{border-bottom:0;}
.pos{color:var(--good);font-weight:700;}
.neg{color:var(--danger);font-weight:700;}
.hidden{display:none !important;}
@media(max-width:760px){.hide-md{display:none;}}
@media(max-width:520px){.hide-sm{display:none;}}
</style>
</head>
<body>
<nav id="nav"></nav>
<main class="ref-shell">
  <header class="ref-hero">
    <p class="eyebrow">NFL Officiating Intelligence &middot; 2023&ndash;2026 Regular Season</p>
    <h1>NFL Referee ATS Trends &amp; Home ML Records</h1>
    <p class="subtitle">Track every active NFL head referee&rsquo;s against-the-spread (ATS), moneyline, and Over/Under tendencies since 2023 &mdash; plus ${week ? `Week ${week}` : "this week&rsquo;s"} crew assignments and Leo&rsquo;s spread tailwind/headwind gate.</p>
  </header>

  <section class="spot-grid" aria-label="Referee highlights">
    <a class="spot-card navy" href="${mostRoad ? esc(mostRoad.href) : "/nfl/referees/"}" style="text-decoration:none;display:block">
      <span class="spot-k">Most Road-Friendly ATS</span>
      <div class="spot-v">${mostRoad ? esc(mostRoad.name) : "—"}</div>
      <div class="spot-s">${mostRoad ? `Home ATS <b>${esc(mostRoad.homeAts)}</b> (${pct1(mostRoad.homeAtsPct)}) in ${mostRoad.n} games &middot; Home ML ${esc(mostRoad.homeMl)}` : ""}</div>
    </a>
    <a class="spot-card" href="${mostHome ? esc(mostHome.href) : "/nfl/referees/"}" style="text-decoration:none;display:block">
      <span class="spot-k">Most Home-Friendly ATS</span>
      <div class="spot-v">${mostHome ? esc(mostHome.name) : "—"}</div>
      <div class="spot-s">${mostHome ? `Home ATS <b>${esc(mostHome.homeAts)}</b> (${pct1(mostHome.homeAtsPct)}) in ${mostHome.n} games &middot; ${uFmt(mostHome.homeAtsU)}` : ""}</div>
    </a>
    <a class="spot-card" href="${mostOver ? esc(mostOver.href) : "/nfl/referees/"}" style="text-decoration:none;display:block">
      <span class="spot-k">Highest Over % Crew</span>
      <div class="spot-v">${mostOver ? esc(mostOver.name) : "—"}</div>
      <div class="spot-s">${mostOver ? `Over/Under <b>${esc(mostOver.ou)}</b> (${pct1(mostOver.overPct)} Overs) across ${mostOver.n} games` : ""}</div>
    </a>
    <a class="spot-card" href="/articles/nfl-referee-ats-trends-2023-2026-study/" style="text-decoration:none;display:block">
      <span class="spot-k">4-Season Walk-Forward Study</span>
      <div class="spot-v">${rows.length} Referees</div>
      <div class="spot-s">${assignedGames.length} Week ${week || ""} assignments loaded &middot; Read the 2023&ndash;2026 Referee ATS Study &rarr;</div>
    </a>
  </section>

  <h2 class="sec-h">${week ? `Week ${week}` : "This Week&rsquo;s"} Referee Crew Assignments</h2>
  ${assignCards}

  <h2 class="sec-h">Full 2023&ndash;2026 NFL Referee Leaderboard</h2>
  <div class="ref-bar">
    <div class="ref-pills">
      <button type="button" class="ref-pill active" data-rf="all">All Crews (${rows.length})</button>
      <button type="button" class="ref-pill" data-rf="assigned">Working Wk ${week || ""}</button>
      <button type="button" class="ref-pill" data-rf="home_ats">Home ATS Lean</button>
      <button type="button" class="ref-pill" data-rf="road_ats">Road ATS Lean</button>
    </div>
    <input id="ref-q" class="ref-search" type="search" placeholder="Search referee name…" aria-label="Search NFL referee">
  </div>
  <div class="tbl-shell"><div class="tbl-scroll">
    <table class="ref-tbl" id="ref-tbl">
      <thead><tr>
        <th class="sortable" data-k="name" data-dir="asc">Head Official</th>
        <th class="num sortable" data-k="n" data-dir="desc">Games</th>
        <th class="num sortable" data-k="atspct" data-dir="desc">Home ATS (2023+)</th>
        <th class="num sortable" data-k="atsu" data-dir="desc">Home ATS Units</th>
        <th class="num sortable" data-k="mlpct" data-dir="desc">Home ML</th>
        <th class="num hide-md">Home Fav / Dog ATS</th>
        <th class="num sortable" data-k="overpct" data-dir="desc">Over / Under</th>
        <th>Signal</th>
        <th class="hide-sm">Wk ${week || ""} Game</th>
      </tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
  </div></div>

  <!--leo-guide-cta--><section aria-label="Free Morning Edge Email" style="background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:16px;padding:20px 22px;margin:26px 0 18px;box-shadow:0 8px 24px rgba(42,38,32,.1)"><div style="font-size:.68rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#E4C878;margin-bottom:4px">Free Daily Delivery &middot; 10 AM ET</div><h2 style="font-family:'EB Garamond',Georgia,serif;font-size:1.5rem;font-weight:600;color:#fff;margin:0 0 6px;line-height:1.15">Get Leo&rsquo;s Weekly NFL Card &amp; Referee Alerts Free</h2><p style="font-size:.86rem;color:rgba(245,240,232,.82);margin:0 0 12px;line-height:1.5">Official moneyline, spread, Anytime TD, and WR Receiving Yards calls delivered before kickoff &mdash; with referee headwinds already filtered out.</p><form class="lydia-signup-form" data-list="free-preview" data-thanks="You&rsquo;re on the list. The next Morning Edge card goes straight to your inbox." style="display:flex;gap:8px;flex-wrap:wrap"><input type="hidden" name="bot-field"><input type="email" name="email" required placeholder="you@example.com" aria-label="Email address" style="flex:1 1 200px;min-width:0;border:0;border-radius:9px;padding:10px 13px;background:#fff;color:#2A2620"><button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:10px 16px;font-weight:900;cursor:pointer">Send Free Card</button></form><p style="font-size:.76rem;color:rgba(245,240,232,.7);margin:10px 0 0">More NFL edges: <a href="/articles/nfl-referee-ats-trends-2023-2026-study/" style="color:#E4C878;font-weight:700">4-Season Referee Study</a> &middot; <a href="/nfl/week/" style="color:#E4C878;font-weight:700">Week ${week || ""} Card</a> &middot; <a href="/nfl/teams/" style="color:#E4C878;font-weight:700">Team Edge Explorer</a> &middot; <a href="/nfl/anytime-touchdowns/" style="color:#E4C878;font-weight:700">Anytime TDs</a> &middot; <a href="/nfl/receiving-yards/" style="color:#E4C878;font-weight:700">WR Receiving Yards</a></p></section><!--/leo-guide-cta-->

  <div class="notice warn" style="margin-top:20px">For entertainment and informational purposes. Referee trends are historical sample data, not guarantees. 21+. If gambling stops being fun, call 1-800-MY-RESET.</div>
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>
renderNav("/nfl/referees/"); renderFooter();
(function(){
  const tbl = document.getElementById("ref-tbl"), tbody = tbl && tbl.querySelector("tbody");
  const qEl = document.getElementById("ref-q");
  if (!tbody) return;
  let flt = "all", sk = "atspct", asc = false;
  function apply() {
    const q = (qEl ? qEl.value : "").trim().toLowerCase();
    for (const r of tbody.querySelectorAll("tr")) {
      let ok = true;
      if (flt === "assigned") ok = r.dataset.assigned === "1";
      else if (flt !== "all") ok = r.dataset.lean === flt;
      if (ok && q && !r.dataset.search.includes(q)) ok = false;
      r.classList.toggle("hidden", !ok);
    }
  }
  document.querySelectorAll(".ref-pill[data-rf]").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll(".ref-pill[data-rf]").forEach(x => x.classList.remove("active"));
    b.classList.add("active"); flt = b.dataset.rf; apply();
  }));
  if (qEl) qEl.addEventListener("input", apply);
  tbl.querySelectorAll("th.sortable").forEach(th => th.addEventListener("click", () => {
    const k = th.dataset.k;
    if (sk === k) asc = !asc; else { sk = k; asc = th.dataset.dir === "asc"; }
    const trs = [...tbody.querySelectorAll("tr")];
    trs.sort((a, b) => {
      const av = a.dataset[k], bv = b.dataset[k], an = Number(av), bn = Number(bv);
      if (Number.isFinite(an) && Number.isFinite(bn)) return asc ? an - bn : bn - an;
      return asc ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
    });
    trs.forEach(tr => tbody.appendChild(tr));
  }));
})();
</script>
</body>
</html>
`;
  const outDir = path.join(ROOT, "nfl/referees");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "index.html"), html);

  // Build dedicated SEO profile page for each active NFL Head Referee (/nfl/referees/<slug>/)
  let profileCount = 0;
  for (const r of rows) {
    const assigned = assignedGames.find(g => g.referee === r.name) || null;
    const r4 = r.rolling4y || {};
    const roadAtsPct = r.homeAtsPct != null ? 1 - r.homeAtsPct : null;
    const pTitle = `${r.name} NFL Referee ATS Record, Home ML & O/U Trends (2023–2026) | Leo`;
    const pDesc = `${r.name} NFL head referee betting trends since 2023: Home ATS ${r.homeAts} (${pct1(r.homeAtsPct)}), Home ML ${r.homeMl} (${pct1(r.homeMlPct)}), Over/Under ${r.ou} (${pct1(r.overPct)} Overs) across ${r.n} games.${assigned ? ` Assigned to Week ${week} ${TEAMS.nick(assigned.away)} at ${TEAMS.nick(assigned.home)}.` : ""}`;
    const pUrl = r.href;
    const leanText = r.lean === "home_ats"
      ? `${r.name} qualifies as a Home ATS Lean crew under Leo's rolling 4-season true-home ATS filter (${r4.home_ats || r.homeAts}, ${pct1(r4.home_ats_pct ?? r.homeAtsPct)} across ${r4.n || r.n} games).`
      : r.lean === "road_ats"
        ? `${r.name} qualifies as a Road ATS Lean crew under Leo's rolling 4-season true-home ATS filter (${r4.home_ats || r.homeAts} home ATS, ${pct1(roadAtsPct)} road cover rate across ${r4.n || r.n} games).`
        : `${r.name} currently grades as Neutral under Leo's rolling 4-season true-home ATS filter (${r4.home_ats || r.homeAts}, ${pct1(r4.home_ats_pct ?? r.homeAtsPct)} across ${r4.n || r.n} games), meaning Leo applies no referee tailwind or headwind adjustment.`;

    const seasonRows = Object.entries(r.bySeason)
      .sort((a, b) => Number(b[0]) - Number(a[0]))
      .map(([yr, sv]) => `<tr>
        <td><b>${esc(yr)}</b></td>
        <td class="num">${sv.n ?? "—"}</td>
        <td class="num">${esc(sv.home_ats || "—")} (${pct1(sv.home_ats_pct)})</td>
        <td class="num ${sv.home_ats_units > 0 ? "pos" : sv.home_ats_units < 0 ? "neg" : ""}">${uFmt(sv.home_ats_units)}</td>
        <td class="num">${esc(sv.home_ml || "—")}</td>
        <td class="num ${sv.home_ml_units > 0 ? "pos" : sv.home_ml_units < 0 ? "neg" : ""}">${uFmt(sv.home_ml_units)}</td>
      </tr>`).join("");

    const gameLogRows = r.games2026.map(g => {
      const mHref = pairHref(g.away, g.home);
      const isNeu = g.location === "Neutral";
      return `<tr>
        <td class="num">Wk ${esc(g.week)}</td>
        <td>${esc(g.date || "")}</td>
        <td><a href="${esc(mHref)}" style="display:inline-flex;align-items:center;gap:6px;color:var(--accent2);font-weight:700"><img src="/img/nfl/${encodeURIComponent(g.away)}.png" alt="" width="18" height="18" loading="lazy">${esc(TEAMS.nick(g.away))} @ <img src="/img/nfl/${encodeURIComponent(g.home)}.png" alt="" width="18" height="18" loading="lazy">${esc(TEAMS.nick(g.home))}</a></td>
        <td>${isNeu ? '<span class="rb neut">Neutral</span>' : '<span class="dim">True Home</span>'}</td>
      </tr>`;
    }).join("");

    const otherLinks = rows.filter(x => x.slug !== r.slug).map(x =>
      `<a class="other-ref" href="${esc(x.href)}"><span>${esc(x.name)}</span><span class="dim">${esc(x.homeAts)}</span></a>`
    ).join("");

    const assignBanner = assigned
      ? `<div class="asgn-banner">
          <div>
            <div class="spot-k" style="color:#E4C878">Active Week ${week} Assignment</div>
            <div style="font-family:'EB Garamond',Georgia,serif;font-size:1.55rem;font-weight:600;color:#fff;margin:2px 0 4px">${esc(TEAMS.full(assigned.away))} at ${esc(TEAMS.full(assigned.home))}</div>
            <div style="font-size:.84rem;color:rgba(245,240,232,.82)">${esc(assigned.date)} &middot; ${r.lean === "home_ats" ? `Home lean (${TEAMS.nick(assigned.home)})` : r.lean === "road_ats" ? `Road lean (${TEAMS.nick(assigned.away)})` : "Neutral referee profile"}</div>
          </div>
          <a href="${esc(pairHref(assigned.away, assigned.home))}" style="background:#C9A84C;color:#141D29;padding:10px 16px;border-radius:10px;font-weight:900;font-size:.86rem;text-decoration:none;white-space:nowrap">View Matchup &amp; Odds &rarr;</a>
        </div>`
      : "";

    const pLd = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: `${ORIGIN}/` },
            { "@type": "ListItem", position: 2, name: "NFL Referees", item: `${ORIGIN}/nfl/referees/` },
            { "@type": "ListItem", position: 3, name: r.name, item: `${ORIGIN}${pUrl}` }
          ]
        },
        {
          "@type": "FAQPage",
          mainEntity: [
            { "@type": "Question", name: `What is ${r.name}'s NFL Home ATS record since 2023?`, acceptedAnswer: { "@type": "Answer", text: `In ${r.n} NFL games officiated by ${r.name} since 2023, home teams are ${r.homeAts} (${pct1(r.homeAtsPct)}) against the spread (${uFmt(r.homeAtsU)}) and ${r.homeMl} (${pct1(r.homeMlPct)}) straight up on the moneyline.` } },
            { "@type": "Question", name: `What is ${r.name}'s Over/Under record since 2023?`, acceptedAnswer: { "@type": "Answer", text: `Games officiated by ${r.name} since 2023 have gone ${r.ou} to the Over/Under (${pct1(r.overPct)} Overs across ${r.n} games).` } },
            { "@type": "Question", name: `Does ${r.name} favor home or road teams ATS?`, acceptedAnswer: { "@type": "Answer", text: leanText } }
          ]
        }
      ]
    };

    const pHtml = `<!DOCTYPE html>
<html lang="en">
<head>
${GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(pTitle)}</title>
<meta name="description" content="${esc(pDesc)}">
<link rel="canonical" href="${ORIGIN}${pUrl}">
<meta property="og:type" content="article"><meta property="og:site_name" content="Leo">
<meta property="og:title" content="${esc(pTitle)}"><meta property="og:description" content="${esc(pDesc)}">
<meta property="og:url" content="${ORIGIN}${pUrl}"><meta property="og:image" content="${ORIGIN}/img/leo-card.png">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(pTitle)}"><meta name="twitter:description" content="${esc(pDesc)}"><meta name="twitter:image" content="${ORIGIN}/img/leo-card.png">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<script type="application/ld+json">${JSON.stringify(pLd).replace(/</g, "\\u003c")}</script>
<style>
.ref-shell{max-width:1040px;margin:0 auto;}
.bc{font-size:.8rem;color:var(--text-dim);margin:2px 0 10px;}
.bc a{color:var(--accent2);font-weight:700;text-decoration:none;}
.ref-hero{margin:0 0 16px;}
.ref-hero .eyebrow{color:var(--gold-deep);font-size:.74rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;margin:0 0 6px;}
.ref-hero h1{font-family:"EB Garamond",Georgia,serif;font-size:clamp(2rem,3.6vw,2.7rem);font-weight:600;color:var(--accent2);margin:0 0 8px;line-height:1.08;display:flex;flex-wrap:wrap;align-items:center;gap:10px;}
.ref-hero .subtitle{color:var(--text-dim);font-size:.96rem;max-width:780px;margin:0;line-height:1.55;}
.asgn-banner{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;background:var(--accent2);color:#F5F0E8;border-top:3px solid var(--accent);border-radius:14px;padding:16px 20px;margin:0 0 18px;box-shadow:var(--shadow-sm);}
.spot-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:14px 0 22px;}
@media(max-width:900px){.spot-grid{grid-template-columns:repeat(2,minmax(0,1fr));}}
@media(max-width:500px){.spot-grid{grid-template-columns:1fr;}}
.spot-card{background:var(--bg-card);border:1px solid var(--border);border-top:3px solid var(--accent);border-radius:14px;padding:14px 16px;box-shadow:var(--shadow-sm);}
.spot-card.navy{background:var(--accent2);border-color:var(--accent2);border-top-color:var(--accent);color:#F5F0E8;}
.spot-k{font-size:.64rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--gold-deep);}
.spot-card.navy .spot-k{color:#E4C878;}
.spot-v{font-size:1.35rem;font-weight:900;color:var(--accent2);margin:4px 0 2px;font-variant-numeric:tabular-nums;}
.spot-card.navy .spot-v{color:#fff;}
.spot-s{font-size:.78rem;color:var(--text-dim);line-height:1.4;}
.spot-card.navy .spot-s{color:rgba(245,240,232,.8);}
.sec-h{font-family:"EB Garamond",Georgia,serif;font-size:1.5rem;font-weight:600;color:var(--accent2);margin:26px 0 10px;padding-bottom:6px;border-bottom:1.5px solid var(--border);}
.rb{display:inline-block;padding:3px 10px;border-radius:999px;font-size:.7rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;vertical-align:middle;}
.rb.home{background:rgba(47,110,74,.14);color:var(--good);}
.rb.road{background:rgba(166,58,46,.12);color:var(--danger);}
.rb.neut{background:var(--bg-elev);color:var(--text-dim);}
.tbl-shell{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;overflow:hidden;box-shadow:var(--shadow-sm);margin-bottom:16px;}
.tbl-scroll{overflow-x:auto;}
table.ref-tbl{width:100%;border-collapse:collapse;font-size:.86rem;}
table.ref-tbl th,table.ref-tbl td{padding:10px 12px;border-bottom:1px solid var(--border);text-align:left;vertical-align:middle;}
table.ref-tbl th{background:var(--bg-elev);font-size:.66rem;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:var(--text-dim);white-space:nowrap;}
table.ref-tbl th.num,table.ref-tbl td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;}
table.ref-tbl tbody tr:last-child td{border-bottom:0;}
.pos{color:var(--good);font-weight:700;}
.neg{color:var(--danger);font-weight:700;}
.info-card{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:16px 18px;font-size:.9rem;line-height:1.6;color:var(--text);}
.other-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px;margin:10px 0 22px;}
.other-ref{display:flex;justify-content:space-between;align-items:center;padding:8px 12px;background:var(--bg-card);border:1px solid var(--border);border-radius:10px;text-decoration:none;color:var(--accent2);font-size:.82rem;font-weight:700;}
.other-ref:hover{border-color:var(--accent2);text-decoration:none;}
</style>
</head>
<body>
<nav id="nav"></nav>
<main class="ref-shell">
  <div class="bc"><a href="/">Home</a> &rsaquo; <a href="/nfl/referees/">NFL Referees</a> &rsaquo; ${esc(r.name)}</div>
  <header class="ref-hero">
    <p class="eyebrow">NFL Head Official Profile &middot; 2023&ndash;2026 Regular Season</p>
    <h1>${esc(r.name)} ${leanBadge(r.lean)}</h1>
    <p class="subtitle">Historical against-the-spread (ATS), moneyline, and Over/Under betting profile for NFL referee ${esc(r.name)} across ${r.n} regular-season games since 2023 (4-season rolling true-home filter: ${esc(r4.home_ats || r.homeAts)}, ${r4.n || r.n} games).</p>
  </header>

  ${assignBanner}

  <section class="spot-grid" aria-label="${esc(r.name)} summary metrics">
    <article class="spot-card navy">
      <span class="spot-k">Home ATS (Since 2023)</span>
      <div class="spot-v">${esc(r.homeAts)}</div>
      <div class="spot-s">${pct1(r.homeAtsPct)} Home &middot; ${pct1(roadAtsPct)} Road &middot; ${uFmt(r.homeAtsU)}</div>
    </article>
    <article class="spot-card">
      <span class="spot-k">Home Moneyline (2023+)</span>
      <div class="spot-v">${esc(r.homeMl)}</div>
      <div class="spot-s">${pct1(r.homeMlPct)} win rate &middot; ${uFmt(r.homeMlU)}</div>
    </article>
    <article class="spot-card">
      <span class="spot-k">Over / Under (2023+)</span>
      <div class="spot-v">${esc(r.ou)}</div>
      <div class="spot-s">${pct1(r.overPct)} Overs across ${r.n} games</div>
    </article>
    <article class="spot-card">
      <span class="spot-k">Home Fav / Home Dog ATS</span>
      <div class="spot-v">${esc(r.favAts)} / ${esc(r.dogAts)}</div>
      <div class="spot-s">4-yr filter: ${esc(r4.home_ats || r.homeAts)} (${pct1(r4.home_ats_pct ?? r.homeAtsPct)})</div>
    </article>
  </section>

  <h2 class="sec-h">How Leo&rsquo;s Model Uses ${esc(r.name)}&rsquo;s Profile</h2>
  <div class="info-card">
    <p style="margin:0 0 10px">${esc(leanText)}</p>
    <p style="margin:0">Sportsbook lines and referee identities are never model inputs inside Leo. Instead, Leo uses each official&rsquo;s strictly prior 4-season rolling true-home ATS rate (minimum 20 games; neutral on international/neutral sites) as a pre-kickoff call filter: blocking official moneyline and spread calls running into a proven crew headwind, and lowering the moneyline threshold from 60% to 56% on a crew tailwind. <a href="/articles/nfl-referee-ats-trends-2023-2026-study/" style="color:var(--accent2);font-weight:800">Read our full 4-season walk-forward referee study &rarr;</a></p>
  </div>

  ${seasonRows ? `<h2 class="sec-h">Season-by-Season Record (${esc(r.name)})</h2>
  <div class="tbl-shell"><div class="tbl-scroll">
    <table class="ref-tbl">
      <thead><tr>
        <th>Season</th><th class="num">Games</th><th class="num">Home ATS</th><th class="num">Home ATS Units</th><th class="num">Home ML</th><th class="num">Home ML Units</th>
      </tr></thead>
      <tbody>${seasonRows}</tbody>
    </table>
  </div></div>` : ""}

  ${gameLogRows ? `<h2 class="sec-h">2026 NFL Games Officiated by ${esc(r.name)} (${r.games2026.length})</h2>
  <div class="tbl-shell"><div class="tbl-scroll">
    <table class="ref-tbl">
      <thead><tr><th class="num">Week</th><th>Date</th><th>Matchup</th><th>Site</th></tr></thead>
      <tbody>${gameLogRows}</tbody>
    </table>
  </div></div>` : ""}

  <!--leo-guide-cta--><section aria-label="Free Morning Edge Email" style="background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:16px;padding:20px 22px;margin:24px 0 18px;box-shadow:0 8px 24px rgba(42,38,32,.1)"><div style="font-size:.68rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#E4C878;margin-bottom:4px">Free Weekly Delivery &middot; Before Kickoff</div><h2 style="font-family:'EB Garamond',Georgia,serif;font-size:1.5rem;font-weight:600;color:#fff;margin:0 0 6px;line-height:1.15">Get Leo&rsquo;s NFL Card &amp; Referee Filter Alerts Free</h2><p style="font-size:.86rem;color:rgba(245,240,232,.82);margin:0 0 12px;line-height:1.5">Official moneyline, spread, Anytime TD, and WR Receiving Yards calls with referee headwinds already filtered out.</p><form class="lydia-signup-form" data-list="free-preview" data-thanks="You&rsquo;re on the list. The next Morning Edge card goes straight to your inbox." style="display:flex;gap:8px;flex-wrap:wrap"><input type="hidden" name="bot-field"><input type="email" name="email" required placeholder="you@example.com" aria-label="Email address" style="flex:1 1 200px;min-width:0;border:0;border-radius:9px;padding:10px 13px;background:#fff;color:#2A2620"><button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:10px 16px;font-weight:900;cursor:pointer">Send Free Card</button></form></section><!--/leo-guide-cta-->

  <h2 class="sec-h">Other Active NFL Referees (2023&ndash;2026)</h2>
  <div class="other-grid">${otherLinks}</div>
  <p style="font-size:.85rem"><a href="/nfl/referees/" style="color:var(--accent2);font-weight:800">&larr; Back to full NFL Referee ATS Leaderboard</a></p>
  <div class="notice warn" style="margin-top:18px">For entertainment and informational purposes. Historical officiating trends are sample statistics, not guarantees. 21+. If gambling stops being fun, call 1-800-MY-RESET.</div>
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>renderNav("/nfl/referees/"); renderFooter();</script>
</body>
</html>
`;
    const pDir = path.join(outDir, r.slug);
    fs.mkdirSync(pDir, { recursive: true });
    fs.writeFileSync(path.join(pDir, "index.html"), pHtml);
    profileCount++;
  }
  console.log(`NFL Referees hub + ${profileCount} individual crew pages written (${assignedGames.length} Week ${week || ""} assignments)`);
}

if (require.main === module) build();
module.exports = { build };
