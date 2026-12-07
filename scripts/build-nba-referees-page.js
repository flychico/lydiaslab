#!/usr/bin/env node
/**
 * Build the NBA Referee ATS, Home ML, Over/Under & Whistle Trends Hub
 * and individual SEO profile pages:
 *   /nba/referees/index.html
 *   /nba/referees/<slug>/index.html
 *
 * Reads data/nba/referees.json (built by scripts/build-nba-referees.js).
 * Pure display script.
 *
 * Usage: node scripts/build-nba-referees-page.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { GA_HEAD } = require("./lib/ga");
const NBA_URLS = require("./lib/nba-urls");

const ROOT = path.resolve(__dirname, "..");
const ORIGIN = "https://ndhorizon.com";
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct1 = v => v == null ? "—" : (v * 100).toFixed(1) + "%";
const uFmt = v => v == null ? "—" : (v > 0 ? "+" : "") + Number(v).toFixed(2) + "u";
const slugify = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const logo = t => `https://a.espncdn.com/i/teamlogos/nba/500/${String(t || "").toLowerCase()}.png`;

const NBA_NICKS = {
  ATL: "Hawks", BOS: "Celtics", BKN: "Nets", CHA: "Hornets", CHI: "Bulls", CLE: "Cavaliers",
  DAL: "Mavericks", DEN: "Nuggets", DET: "Pistons", GS: "Warriors", HOU: "Rockets", IND: "Pacers",
  LAC: "Clippers", LAL: "Lakers", MEM: "Grizzlies", MIA: "Heat", MIL: "Bucks", MIN: "Timberwolves",
  NO: "Pelicans", NY: "Knicks", OKC: "Thunder", ORL: "Magic", PHI: "76ers", PHX: "Suns",
  POR: "Trail Blazers", SAC: "Kings", SA: "Spurs", TOR: "Raptors", UTAH: "Jazz", WSH: "Wizards"
};
const nick = a => NBA_NICKS[a] || a;
const gameHref = (a, h, date) => NBA_URLS && NBA_URLS.gamePath ? NBA_URLS.gamePath({ away: a, home: h, date }) : `/nba/${slugify(nick(a))}-vs-${slugify(nick(h))}-prediction-odds-${date}/`;

const SHARED_CSS = `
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
.asgn-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(285px,1fr));gap:12px;margin:0 0 20px;}
.asgn-card{display:flex;flex-direction:column;gap:6px;background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:14px 15px;text-decoration:none;color:inherit;box-shadow:var(--shadow-sm);transition:border-color .12s,transform .12s;}
.asgn-card:hover{border-color:var(--accent2);transform:translateY(-1px);}
.ac-top{display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;font-size:.72rem;font-weight:800;color:var(--text-dim);text-transform:uppercase;}
.ac-match{display:flex;align-items:center;gap:7px;font-weight:800;color:var(--accent2);font-size:.96rem;text-decoration:none;}
.ac-match img{width:22px;height:22px;object-fit:contain;}
.ac-ref{font-size:.86rem;color:var(--text);line-height:1.4;}
.ac-stats{font-size:.78rem;color:var(--text-dim);line-height:1.4;}
.ac-stats b{color:var(--text);}
.rb{display:inline-block;padding:2px 8px;border-radius:999px;font-size:.65rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;white-space:nowrap;}
.rb.home{background:rgba(47,110,74,.13);color:var(--good);}
.rb.road{background:rgba(166,58,46,.12);color:var(--danger);}
.rb.over{background:#FBF5E4;border:1px solid #E7D8AC;color:#8A6816;}
.rb.under{background:rgba(26,37,53,.10);color:var(--accent2);}
.rb.neut{background:var(--bg-elev);color:var(--text-dim);}
.bt-box{background:linear-gradient(180deg,#FDFBF5 0%,var(--bg-card) 60px);border:1px solid #E7D8AC;border-radius:14px;padding:14px 16px;margin:0 0 18px;}
.bt-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin-top:10px;}
.bt-item{background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:10px 12px;}
.bt-item .bk{font-size:.64rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--text-dim);}
.bt-item .bv{font-size:1.15rem;font-weight:900;color:var(--accent2);margin-top:2px;}
.bt-item .bs{font-size:.74rem;color:var(--text-dim);margin-top:2px;}
.ref-bar{display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:10px 14px;margin:0 0 12px;}
.ref-pills{display:flex;flex-wrap:wrap;gap:6px;}
.ref-pill{border:1px solid var(--border);background:var(--bg);color:var(--text-dim);border-radius:999px;padding:6px 12px;font-size:.8rem;font-weight:800;cursor:pointer;font-family:inherit;}
.ref-pill.active{background:var(--accent2);color:#FDFBF7;border-color:var(--accent2);}
.ref-search{border:1px solid var(--border);background:var(--bg);color:var(--text);border-radius:999px;padding:6px 13px;font-size:.84rem;width:200px;}
.tbl-shell{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;overflow:hidden;box-shadow:var(--shadow-sm);}
.tbl-scroll{overflow-x:auto;}
table.ref-tbl{width:100%;border-collapse:collapse;font-size:.85rem;}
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
.asgn-banner{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:14px;background:var(--accent2);border-top:3px solid var(--accent);border-radius:16px;padding:16px 20px;margin:14px 0 18px;}
.other-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px;margin-top:10px;}
.other-ref{display:flex;justify-content:space-between;align-items:center;padding:8px 11px;border:1px solid var(--border);border-radius:10px;background:var(--bg-card);text-decoration:none;color:var(--text);font-size:.82rem;font-weight:700;}
.other-ref:hover{border-color:var(--accent2);}
@media(max-width:760px){.hide-md{display:none;}}
@media(max-width:520px){.hide-sm{display:none;}}
`;

function build() {
  const refPath = path.join(ROOT, "data", "nba", "referees.json");
  if (!fs.existsSync(refPath)) {
    console.log("No data/nba/referees.json found.");
    return;
  }
  const doc = JSON.parse(fs.readFileSync(refPath, "utf8"));
  const refMap = doc.referees || {};
  const todayDoc = doc.today || { date: "", games: [] };
  const todayGames = Array.isArray(todayDoc.games) ? todayDoc.games : [];
  const bt = doc.backtest || {};

  const refHref = name => `/nba/referees/${slugify(name)}/`;
  const workingTonight = new Set();
  for (const g of todayGames) for (const nm of g.crew || []) workingTonight.add(nm);

  const rows = Object.entries(refMap).map(([name, d]) => {
    const o = d.overall || {};
    return {
      name,
      slug: slugify(name),
      href: refHref(name),
      n: o.n || 0,
      lean: o.lean === "home" ? "home_ats" : o.lean === "away" ? "road_ats" : "neutral",
      ouLean: o.ou_lean || "neutral",
      homeAts: o.home_ats || "—",
      homeAtsPct: o.home_ats_pct != null ? Number(o.home_ats_pct) : null,
      homeAtsU: o.home_ats_units != null ? Number(o.home_ats_units) : null,
      homeMl: o.home_ml || "—",
      homeMlPct: o.home_ml_pct != null ? Number(o.home_ml_pct) : null,
      ou: o.over_under || "—",
      overPct: o.over_pct != null ? Number(o.over_pct) : null,
      overU: o.over_units != null ? Number(o.over_units) : null,
      avgPts: o.avg_total_pts != null ? Number(o.avg_total_pts) : null,
      avgFouls: o.avg_fouls != null ? Number(o.avg_fouls) : null,
      avgFta: o.avg_fta != null ? Number(o.avg_fta) : null,
      favAts: o.home_fav_ats || "—",
      dogAts: o.home_dog_ats || "—",
      chief: d.crew_chief || null,
      bySeason: d.by_season || {},
      recent: d.recent_games || [],
      tonight: todayGames.find(g => (g.crew || []).includes(name)) || null
    };
  }).filter(r => r.n >= 15).sort((a, b) => (b.homeAtsPct ?? 0) - (a.homeAtsPct ?? 0));

  const qual = rows.filter(r => r.n >= 35);
  const mostHome = qual[0] || rows[0];
  const mostRoad = qual[qual.length - 1] || rows[rows.length - 1];
  const mostOver = qual.slice().sort((a, b) => (b.overPct ?? 0) - (a.overPct ?? 0))[0];

  const leanBadge = l => l === "home_ats" ? '<span class="rb home">Home ATS Lean</span>' : l === "road_ats" ? '<span class="rb road">Road ATS Lean</span>' : '<span class="rb neut">Neutral</span>';
  const ouBadge = l => l === "over" ? '<span class="rb over">Over Lean</span>' : l === "under" ? '<span class="rb under">Under Lean</span>' : "";

  const assignCards = todayGames.length
    ? `<div class="asgn-grid">${todayGames.map(g => {
        const cs = g.crew_stats || {};
        const crewLean = g.lean === "home" ? "home_ats" : g.lean === "away" ? "road_ats" : "neutral";
        const href = gameHref(g.away, g.home, g.date || todayDoc.date);
        const crewLinks = (g.crew || []).map((nm, i) => {
          const found = rows.find(x => x.name === nm);
          const lbl = i === 0 ? `<b>${esc(nm)}</b> (CC)` : esc(nm);
          return found ? `<a href="${esc(found.href)}" style="color:var(--accent2);text-decoration:none">${lbl}</a>` : lbl;
        }).join(" &middot; ");
        return `<div class="asgn-card">
          <div class="ac-top"><span>${esc(g.date || todayDoc.date)}</span><span>${leanBadge(crewLean)} ${ouBadge(g.ou_lean)}</span></div>
          <a class="ac-match" href="${esc(href)}">
            <img src="${logo(g.away)}" alt="" width="22" height="22" loading="lazy">
            <span>${esc(nick(g.away))} @ ${esc(nick(g.home))}</span>
            <img src="${logo(g.home)}" alt="" width="22" height="22" loading="lazy">
          </a>
          <div class="ac-ref">${crewLinks}</div>
          <div class="ac-stats">${cs.avg_home_ats_pct != null
            ? `Crew avg Home ATS <b>${pct1(cs.avg_home_ats_pct)}</b> &middot; Over <b>${pct1(cs.avg_over_pct)}</b>${cs.avg_fouls != null ? ` &middot; ${cs.avg_fouls} fouls/g` : ""}`
            : "Crew history building"}</div>
        </div>`;
      }).join("")}</div>`
    : `<div class="card small dim">NBA referee crews publish at 9:00 AM ET each game day on official.nba.com and sync here automatically.</div>`;

  const btHtml = bt.crew_ats_follow ? `<section class="bt-box" aria-label="Walk-forward backtest">
    <div style="font-size:.66rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#8A6816">Strictly Out-of-Sample Walk-Forward Backtest (2025-26 to 2026-27)</div>
    <p style="margin:4px 0 0;font-size:.82rem;color:var(--text-dim);line-height:1.45">Every game evaluated using only prior dates (zero lookahead). Leo keeps NBA referee splits as transparent context until a filter clears a large out-of-sample profit bar.</p>
    <div class="bt-grid">
      <div class="bt-item"><div class="bk">3-Man Crew ATS Follow</div><div class="bv">${esc(bt.crew_ats_follow.record)} (${pct1(bt.crew_ats_follow.pct)})</div><div class="bs">${uFmt(bt.crew_ats_follow.units)} &middot; crew &ge;54% / &le;46%</div></div>
      <div class="bt-item"><div class="bk">Crew Chief ATS Follow</div><div class="bv">${esc(bt.chief_ats_follow.record)} (${pct1(bt.chief_ats_follow.pct)})</div><div class="bs">${uFmt(bt.chief_ats_follow.units)} &middot; chief &ge;55% / &le;45%</div></div>
      <div class="bt-item"><div class="bk">3-Man Crew O/U Follow</div><div class="bv">${esc(bt.crew_ou_follow.record)} (${pct1(bt.crew_ou_follow.pct)})</div><div class="bs">${uFmt(bt.crew_ou_follow.units)} &middot; crew &ge;54% / &le;46%</div></div>
      <div class="bt-item"><div class="bk">Leo ML: Tailwind vs Headwind</div><div class="bv">${esc(bt.leo_ml_by_alignment.tailwind.record)} vs ${esc(bt.leo_ml_by_alignment.headwind.record)}</div><div class="bs">Tailwind ${uFmt(bt.leo_ml_by_alignment.tailwind.units)} &middot; Headwind ${uFmt(bt.leo_ml_by_alignment.headwind.units)}</div></div>
    </div>
  </section>` : "";

  const tableRows = rows.map(r => {
    const atsCls = r.homeAtsPct >= 0.55 ? "pos" : r.homeAtsPct <= 0.45 ? "neg" : "";
    const ouCls = r.overPct >= 0.55 ? "pos" : r.overPct <= 0.45 ? "neg" : "";
    const tnCell = r.tonight
      ? `<a href="${esc(gameHref(r.tonight.away, r.tonight.home, r.tonight.date || todayDoc.date))}">${esc(r.tonight.away)} @ ${esc(r.tonight.home)}</a>`
      : '<span class="dim">—</span>';
    return `<tr data-lean="${esc(r.lean)}" data-ou="${esc(r.ouLean)}" data-assigned="${r.tonight ? "1" : "0"}" data-search="${esc(r.name.toLowerCase())}" data-name="${esc(r.name)}" data-n="${r.n}" data-atspct="${(r.homeAtsPct ?? 0).toFixed(4)}" data-atsu="${(r.homeAtsU ?? 0).toFixed(2)}" data-overpct="${(r.overPct ?? 0).toFixed(4)}" data-fouls="${(r.avgFouls ?? 0).toFixed(2)}" data-fta="${(r.avgFta ?? 0).toFixed(2)}">
      <td><a href="${esc(r.href)}" style="color:var(--accent2);font-weight:800">${esc(r.name)}</a></td>
      <td class="num">${r.n}</td>
      <td class="num"><span class="${atsCls}"><b>${esc(r.homeAts)}</b> (${pct1(r.homeAtsPct)})</span></td>
      <td class="num ${r.homeAtsU > 0 ? "pos" : r.homeAtsU < 0 ? "neg" : ""}">${uFmt(r.homeAtsU)}</td>
      <td class="num ${ouCls}"><b>${esc(r.ou)}</b> (${pct1(r.overPct)})</td>
      <td class="num hide-md">${r.avgFouls != null ? r.avgFouls.toFixed(1) : "—"}</td>
      <td class="num hide-md">${r.avgFta != null ? r.avgFta.toFixed(1) : "—"}</td>
      <td>${leanBadge(r.lean)} ${ouBadge(r.ouLean)}</td>
      <td class="hide-sm">${tnCell}</td>
    </tr>`;
  }).join("");

  const title = `NBA Referee ATS Trends, Over/Under & Foul Rates (2025 to 2027) | Leo`;
  const desc = `Every active NBA referee's Home ATS, Over/Under, fouls per game, and free-throw attempts per game across ${doc.total_games_analyzed} games (${rows.length} officials), plus daily 9 AM ET crew assignments.`;
  const url = "/nba/referees/";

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
          { "@type": "Question", name: "Which NBA referees favor home teams ATS?", acceptedAnswer: { "@type": "Answer", text: mostHome ? `${mostHome.name} leads high-sample NBA officials in Home ATS rate at ${mostHome.homeAts} (${pct1(mostHome.homeAtsPct)}) across ${mostHome.n} games.` : "See the sortable leaderboard above." } },
          { "@type": "Question", name: "Which NBA referees favor road teams ATS?", acceptedAnswer: { "@type": "Answer", text: mostRoad ? `${mostRoad.name} has the most road-friendly ATS profile among high-sample NBA officials: home teams are ${mostRoad.homeAts} (${pct1(mostRoad.homeAtsPct)}) across ${mostRoad.n} games.` : "See the sortable leaderboard above." } },
          { "@type": "Question", name: "When are NBA referee assignments posted?", acceptedAnswer: { "@type": "Answer", text: "The NBA posts official three-man crew assignments at 9:00 AM Eastern Time every game day. Leo syncs those assignments automatically onto the NBA scoreboard, previews, and every matchup page." } }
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
<style>${SHARED_CSS}</style>
</head>
<body>
<nav id="nav"></nav>
<main class="ref-shell">
  <header class="ref-hero">
    <p class="eyebrow">NBA Officiating Intelligence &middot; ${esc(doc.seasons)} &middot; ${doc.total_games_analyzed.toLocaleString()} Games</p>
    <h1>NBA Referee ATS Trends, Over/Under &amp; Whistle Rates</h1>
    <p class="subtitle">Track every active NBA referee&rsquo;s Home ATS record, Over/Under rate, fouls called per game, and free-throw volume across ${doc.total_games_analyzed.toLocaleString()} games, synced daily with 9:00 AM ET crew assignments.</p>
  </header>

  <section class="spot-grid" aria-label="NBA referee highlights">
    <a class="spot-card navy" href="${mostRoad ? esc(mostRoad.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Most Road-Friendly ATS</span>
      <div class="spot-v">${mostRoad ? esc(mostRoad.name) : "—"}</div>
      <div class="spot-s">${mostRoad ? `Home ATS <b>${esc(mostRoad.homeAts)}</b> (${pct1(mostRoad.homeAtsPct)}) in ${mostRoad.n} games &middot; ${uFmt(mostRoad.homeAtsU)}` : ""}</div>
    </a>
    <a class="spot-card" href="${mostHome ? esc(mostHome.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Most Home-Friendly ATS</span>
      <div class="spot-v">${mostHome ? esc(mostHome.name) : "—"}</div>
      <div class="spot-s">${mostHome ? `Home ATS <b>${esc(mostHome.homeAts)}</b> (${pct1(mostHome.homeAtsPct)}) in ${mostHome.n} games &middot; ${uFmt(mostHome.homeAtsU)}` : ""}</div>
    </a>
    <a class="spot-card" href="${mostOver ? esc(mostOver.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Highest Over % Official</span>
      <div class="spot-v">${mostOver ? esc(mostOver.name) : "—"}</div>
      <div class="spot-s">${mostOver ? `Over/Under <b>${esc(mostOver.ou)}</b> (${pct1(mostOver.overPct)} Overs) &middot; ${mostOver.avgPts ?? "—"} pts/g` : ""}</div>
    </a>
    <a class="spot-card" href="/nba/scoreboard/" style="text-decoration:none;display:block">
      <span class="spot-k">Daily 9 AM ET Sync</span>
      <div class="spot-v">${rows.length} Officials</div>
      <div class="spot-s">${todayGames.length} crew assignments loaded for ${esc(todayDoc.date || "today")} &middot; Open NBA Scoreboard &rarr;</div>
    </a>
  </section>

  <h2 class="sec-h">NBA Referee Crew Assignments (${esc(todayDoc.date || "Latest Slate")})</h2>
  ${assignCards}

  ${btHtml}

  <h2 class="sec-h">Full ${esc(doc.seasons)} NBA Referee Leaderboard</h2>
  <div class="ref-bar">
    <div class="ref-pills">
      <button type="button" class="ref-pill active" data-rf="all">All Officials (${rows.length})</button>
      <button type="button" class="ref-pill" data-rf="assigned">Working (${workingTonight.size})</button>
      <button type="button" class="ref-pill" data-rf="home_ats">Home ATS Lean</button>
      <button type="button" class="ref-pill" data-rf="road_ats">Road ATS Lean</button>
      <button type="button" class="ref-pill" data-rf="over">Over Lean</button>
      <button type="button" class="ref-pill" data-rf="under">Under Lean</button>
    </div>
    <input id="ref-q" class="ref-search" type="search" placeholder="Search referee name…" aria-label="Search NBA referee">
  </div>
  <div class="tbl-shell"><div class="tbl-scroll">
    <table class="ref-tbl" id="ref-tbl">
      <thead><tr>
        <th class="sortable" data-k="name" data-dir="asc">Official</th>
        <th class="num sortable" data-k="n" data-dir="desc">Games</th>
        <th class="num sortable" data-k="atspct" data-dir="desc">Home ATS</th>
        <th class="num sortable" data-k="atsu" data-dir="desc">Home ATS Units</th>
        <th class="num sortable" data-k="overpct" data-dir="desc">Over / Under</th>
        <th class="num sortable hide-md" data-k="fouls" data-dir="desc">Fouls/G</th>
        <th class="num sortable hide-md" data-k="fta" data-dir="desc">FTA/G</th>
        <th>Signal</th>
        <th class="hide-sm">Slate Game</th>
      </tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
  </div></div>

  <section aria-label="Free Morning Edge Email" style="background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:16px;padding:20px 22px;margin:26px 0 18px;box-shadow:0 8px 24px rgba(42,38,32,.1)"><div style="font-size:.68rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#E4C878;margin-bottom:4px">Free Daily Delivery &middot; Before Tip</div><h2 style="font-family:'EB Garamond',Georgia,serif;font-size:1.5rem;font-weight:600;color:#fff;margin:0 0 6px;line-height:1.15">Get Leo&rsquo;s Nightly NBA Card Free</h2><p style="font-size:.86rem;color:rgba(245,240,232,.82);margin:0 0 12px;line-height:1.5">Win chances, spreads, Official Prop Calls, and referee crew context delivered before tip and graded every morning.</p><form class="lydia-signup-form" data-list="free-preview" data-thanks="You&rsquo;re on the list. The next card goes straight to your inbox." style="display:flex;gap:8px;flex-wrap:wrap"><input type="hidden" name="bot-field"><input type="email" name="email" required placeholder="you@example.com" aria-label="Email address" style="flex:1 1 200px;min-width:0;border:0;border-radius:9px;padding:10px 13px;background:#fff;color:#2A2620"><button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:10px 16px;font-weight:900;cursor:pointer">Send Free Card</button></form><p style="font-size:.76rem;color:rgba(245,240,232,.7);margin:10px 0 0">More officiating hubs: <a href="/nfl/referees/" style="color:#E4C878;font-weight:700">NFL Referee Trends</a> &middot; <a href="/umpires/" style="color:#E4C878;font-weight:700">MLB Umpire Trends</a> &middot; <a href="/nba/tools/player-props/" style="color:#E4C878;font-weight:700">NBA Player Props</a></p></section>

  <div class="notice warn" style="margin-top:20px">For entertainment and informational purposes. Referee trends are historical sample data, not guarantees. 21+. If gambling stops being fun, call 1-800-MY-RESET.</div>
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>
renderNav("/nba/referees/"); renderFooter();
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
      else if (flt === "over" || flt === "under") ok = r.dataset.ou === flt;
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
</html>`;

  const outDir = path.join(ROOT, "nba", "referees");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "index.html"), html);

  // Build individual SEO profile pages (/nba/referees/<slug>/index.html)
  let profileCount = 0;
  for (const r of rows) {
    const pTitle = `${r.name} NBA Referee ATS Record, Over/Under & Foul Trends | Leo`;
    const pDesc = `${r.name} NBA referee betting trends (${doc.seasons}): Home ATS ${r.homeAts} (${pct1(r.homeAtsPct)}), Over/Under ${r.ou} (${pct1(r.overPct)} Overs), ${r.avgFouls ?? "—"} fouls/game across ${r.n} games.`;
    const seasonRows = Object.entries(r.bySeason).sort((a, b) => Number(b[0]) - Number(a[0])).map(([yr, sv]) => `<tr>
      <td><b>${Number(yr) - 1}-${String(yr).slice(-2)}</b></td>
      <td class="num">${sv.n}</td>
      <td class="num">${esc(sv.home_ats)} (${pct1(sv.home_ats_pct)})</td>
      <td class="num ${sv.home_ats_units > 0 ? "pos" : sv.home_ats_units < 0 ? "neg" : ""}">${uFmt(sv.home_ats_units)}</td>
      <td class="num">${esc(sv.over_under)} (${pct1(sv.over_pct)})</td>
      <td class="num">${sv.avg_fouls != null ? sv.avg_fouls.toFixed(1) : "—"}</td>
    </tr>`).join("");

    const gameRows = r.recent.slice(0, 20).map(g => `<tr>
      <td>${esc(g.date)}</td>
      <td><a href="${esc(gameHref(g.away, g.home, g.date))}" style="color:var(--accent2);font-weight:700">${esc(nick(g.away))} @ ${esc(nick(g.home))}</a></td>
      <td class="num">${g.as}-${g.hs}</td>
      <td class="num">${g.home_spread != null ? (g.home_spread > 0 ? "+" : "") + g.home_spread : "—"}</td>
      <td class="num">${g.total != null ? g.total : "—"}</td>
      <td>${esc(g.role)}</td>
    </tr>`).join("");

    const assignBanner = r.tonight ? `<div class="asgn-banner">
      <div>
        <div class="spot-k" style="color:#E4C878">Active Assignment &middot; ${esc(r.tonight.date || todayDoc.date)}</div>
        <div style="font-family:'EB Garamond',Georgia,serif;font-size:1.55rem;font-weight:600;color:#fff;margin:2px 0 4px">${esc(nick(r.tonight.away))} at ${esc(nick(r.tonight.home))}</div>
        <div style="font-size:.84rem;color:rgba(245,240,232,.82)">Crew: ${esc((r.tonight.crew || []).join(" · "))}</div>
      </div>
      <a href="${esc(gameHref(r.tonight.away, r.tonight.home, r.tonight.date || todayDoc.date))}" style="background:#C9A84C;color:#141D29;padding:10px 16px;border-radius:10px;font-weight:900;font-size:.86rem;text-decoration:none;white-space:nowrap">View Matchup &amp; Odds &rarr;</a>
    </div>` : "";

    const otherLinks = rows.filter(x => x.slug !== r.slug).slice(0, 24).map(x =>
      `<a class="other-ref" href="${esc(x.href)}"><span>${esc(x.name)}</span><span class="dim">${esc(x.homeAts)}</span></a>`
    ).join("");

    const pHtml = `<!DOCTYPE html>
<html lang="en">
<head>
${GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(pTitle)}</title>
<meta name="description" content="${esc(pDesc)}">
<link rel="canonical" href="${ORIGIN}${r.href}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Leo">
<meta property="og:title" content="${esc(pTitle)}"><meta property="og:description" content="${esc(pDesc)}">
<meta property="og:url" content="${ORIGIN}${r.href}"><meta property="og:image" content="${ORIGIN}/img/leo-card.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<style>${SHARED_CSS}</style>
</head>
<body>
<nav id="nav"></nav>
<main class="ref-shell">
  <p style="font-size:.82rem;margin:0 0 8px"><a href="/nba/referees/" style="color:var(--accent2);font-weight:700">&larr; All NBA Referees</a></p>
  <header class="ref-hero">
    <p class="eyebrow">NBA Official Profile &middot; ${esc(doc.seasons)}</p>
    <h1>${esc(r.name)} NBA Referee Trends</h1>
    <p class="subtitle">Home ATS, Over/Under, foul rate, and free-throw volume across ${r.n} tracked NBA games. ${leanBadge(r.lean)} ${ouBadge(r.ouLean)}</p>
  </header>
  ${assignBanner}
  <section class="spot-grid">
    <div class="spot-card navy"><span class="spot-k">Home ATS (${r.n} GP)</span><div class="spot-v">${esc(r.homeAts)} (${pct1(r.homeAtsPct)})</div><div class="spot-s">Units: ${uFmt(r.homeAtsU)} &middot; Fav ${esc(r.favAts)} / Dog ${esc(r.dogAts)}</div></div>
    <div class="spot-card"><span class="spot-k">Over / Under</span><div class="spot-v">${esc(r.ou)} (${pct1(r.overPct)})</div><div class="spot-s">Over units: ${uFmt(r.overU)} &middot; Avg ${r.avgPts ?? "—"} pts/g</div></div>
    <div class="spot-card"><span class="spot-k">Whistle Volume</span><div class="spot-v">${r.avgFouls != null ? r.avgFouls.toFixed(1) + " Fouls" : "—"}</div><div class="spot-s">${r.avgFta != null ? r.avgFta.toFixed(1) + " free-throw attempts/game" : "Boxscore fouls per game"}</div></div>
    <div class="spot-card"><span class="spot-k">Home Moneyline</span><div class="spot-v">${esc(r.homeMl)} (${pct1(r.homeMlPct)})</div><div class="spot-s">${r.chief ? `As Crew Chief: ${esc(r.chief.home_ats)} ATS (${r.chief.n} GP)` : "All crew appearances"}</div></div>
  </section>

  <h2 class="sec-h">Season Breakdown</h2>
  <div class="tbl-shell"><div class="tbl-scroll"><table class="ref-tbl"><thead><tr><th>Season</th><th class="num">Games</th><th class="num">Home ATS</th><th class="num">ATS Units</th><th class="num">Over / Under</th><th class="num">Fouls/G</th></tr></thead><tbody>${seasonRows}</tbody></table></div></div>

  <h2 class="sec-h">Recent Tracked Games</h2>
  <div class="tbl-shell"><div class="tbl-scroll"><table class="ref-tbl"><thead><tr><th>Date</th><th>Matchup</th><th class="num">Score</th><th class="num">Home Line</th><th class="num">Total</th><th>Role</th></tr></thead><tbody>${gameRows}</tbody></table></div></div>

  <h2 class="sec-h">More Active NBA Referees</h2>
  <div class="other-grid">${otherLinks}</div>
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>renderNav("/nba/referees/"); renderFooter();</script>
</body>
</html>`;

    const pDir = path.join(outDir, r.slug);
    fs.mkdirSync(pDir, { recursive: true });
    fs.writeFileSync(path.join(pDir, "index.html"), pHtml);
    profileCount++;
  }
  console.log(`Built /nba/referees/ hub + ${profileCount} NBA official profile pages.`);
}

build();
