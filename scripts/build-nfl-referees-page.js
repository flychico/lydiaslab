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

  const rows = Object.entries(refMap).map(([name, d]) => {
    const s = d.since_2023 || {};
    return {
      name,
      n: s.n || 0,
      lean: s.lean === "home" ? "home_ats" : s.lean === "away" ? "road_ats" : (s.lean || "neutral"),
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
        return `<a class="asgn-card" href="${esc(href)}">
          <div class="ac-top"><span>${esc(day)}</span>${r ? leanBadge(r.lean) : ""}</div>
          <div class="ac-match">
            <img src="/img/nfl/${encodeURIComponent(g.away)}.png" alt="" width="22" height="22" loading="lazy">
            <span>${esc(TEAMS.nick(g.away))} @ ${esc(TEAMS.nick(g.home))}</span>
            <img src="/img/nfl/${encodeURIComponent(g.home)}.png" alt="" width="22" height="22" loading="lazy">
          </div>
          <div class="ac-ref"><b>${esc(g.referee)}</b></div>
          <div class="ac-stats">${r
            ? `Home ATS <b>${esc(r.homeAts)}</b> (${pct1(r.homeAtsPct)}) &middot; Home ML <b>${esc(r.homeMl)}</b> (${pct1(r.homeMlPct)}) &middot; O/U ${esc(r.ou)}`
            : "Crew history pending"}</div>
          ${align !== "neutral" ? `<div class="ac-sig ${align}">Leo spread gate: <b>${align === "tailwind" ? "Tailwind" : "Headwind"}</b></div>` : ""}
        </a>`;
      }).join("")}</div>`
    : `<div class="card small dim">Week ${week || ""} referee assignments appear here as soon as the NFL posts official crews (typically Wednesday/Thursday).</div>`;

  const tableRows = rows.map(r => {
    const atsCls = r.homeAtsPct >= 0.56 ? "pos" : r.homeAtsPct <= 0.44 ? "neg" : "";
    const ouCls = r.overPct >= 0.56 ? "pos" : r.overPct <= 0.44 ? "neg" : "";
    const assigned = assignedGames.find(g => g.referee === r.name);
    const wkCell = assigned ? `<a href="${esc(pairHref(assigned.away, assigned.home))}">${esc(TEAMS.nick(assigned.away))} @ ${esc(TEAMS.nick(assigned.home))}</a>` : '<span class="dim">—</span>';
    return `<tr data-lean="${esc(r.lean)}" data-assigned="${assigned ? "1" : "0"}" data-search="${esc(r.name.toLowerCase())}" data-name="${esc(r.name)}" data-n="${r.n}" data-atspct="${(r.homeAtsPct ?? 0).toFixed(4)}" data-atsu="${(r.homeAtsU ?? 0).toFixed(2)}" data-mlpct="${(r.homeMlPct ?? 0).toFixed(4)}" data-overpct="${(r.overPct ?? 0).toFixed(4)}">
      <td><b>${esc(r.name)}</b></td>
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
    <article class="spot-card navy">
      <span class="spot-k">Most Road-Friendly ATS</span>
      <div class="spot-v">${mostRoad ? esc(mostRoad.name) : "—"}</div>
      <div class="spot-s">${mostRoad ? `Home ATS <b>${esc(mostRoad.homeAts)}</b> (${pct1(mostRoad.homeAtsPct)}) in ${mostRoad.n} games &middot; Home ML ${esc(mostRoad.homeMl)}` : ""}</div>
    </article>
    <article class="spot-card">
      <span class="spot-k">Most Home-Friendly ATS</span>
      <div class="spot-v">${mostHome ? esc(mostHome.name) : "—"}</div>
      <div class="spot-s">${mostHome ? `Home ATS <b>${esc(mostHome.homeAts)}</b> (${pct1(mostHome.homeAtsPct)}) in ${mostHome.n} games &middot; ${uFmt(mostHome.homeAtsU)}` : ""}</div>
    </article>
    <article class="spot-card">
      <span class="spot-k">Highest Over % Crew</span>
      <div class="spot-v">${mostOver ? esc(mostOver.name) : "—"}</div>
      <div class="spot-s">${mostOver ? `Over/Under <b>${esc(mostOver.ou)}</b> (${pct1(mostOver.overPct)} Overs) across ${mostOver.n} games` : ""}</div>
    </article>
    <article class="spot-card">
      <span class="spot-k">Active Crews Tracked</span>
      <div class="spot-v">${rows.length} Referees</div>
      <div class="spot-s">${assignedGames.length} Week ${week || ""} assignments loaded &middot; Updated ${esc(String(doc.updated_at || "").slice(0, 10))}</div>
    </article>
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

  <!--leo-guide-cta--><section aria-label="Free Morning Edge Email" style="background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:16px;padding:20px 22px;margin:26px 0 18px;box-shadow:0 8px 24px rgba(42,38,32,.1)"><div style="font-size:.68rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#E4C878;margin-bottom:4px">Free Daily Delivery &middot; 10 AM ET</div><h2 style="font-family:'EB Garamond',Georgia,serif;font-size:1.5rem;font-weight:600;color:#fff;margin:0 0 6px;line-height:1.15">Get Leo&rsquo;s Weekly NFL Card &amp; Referee Alerts Free</h2><p style="font-size:.86rem;color:rgba(245,240,232,.82);margin:0 0 12px;line-height:1.5">Official moneyline, spread, Anytime TD, and WR Receiving Yards calls delivered before kickoff &mdash; with referee headwinds already filtered out.</p><form class="lydia-signup-form" data-list="free-preview" data-thanks="You&rsquo;re on the list. The next Morning Edge card goes straight to your inbox." style="display:flex;gap:8px;flex-wrap:wrap"><input type="hidden" name="bot-field"><input type="email" name="email" required placeholder="you@example.com" aria-label="Email address" style="flex:1 1 200px;min-width:0;border:0;border-radius:9px;padding:10px 13px;background:#fff;color:#2A2620"><button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:10px 16px;font-weight:900;cursor:pointer">Send Free Card</button></form><p style="font-size:.76rem;color:rgba(245,240,232,.7);margin:10px 0 0">More NFL edges: <a href="/nfl/week/" style="color:#E4C878;font-weight:700">Week ${week || ""} Card</a> &middot; <a href="/nfl/teams/" style="color:#E4C878;font-weight:700">Team Edge Explorer</a> &middot; <a href="/nfl/anytime-touchdowns/" style="color:#E4C878;font-weight:700">Anytime TDs</a> &middot; <a href="/nfl/receiving-yards/" style="color:#E4C878;font-weight:700">WR Receiving Yards</a></p></section><!--/leo-guide-cta-->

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
  console.log(`NFL Referees hub written: ${rows.length} refs, ${assignedGames.length} Week ${week || ""} assignments`);
}

if (require.main === module) build();
module.exports = { build };
