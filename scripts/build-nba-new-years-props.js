#!/usr/bin/env node
"use strict";
/**
 * Build the NBA New Year's Eve & New Year's Day (Dec 31, 2026 - Jan 1, 2027)
 * Player Props & Leo's Leans hub:
 *   /nba/new-years-player-props/index.html
 *
 * Repeats the /nba/christmas-day-player-props/ tentpole playbook (which
 * converted a Yahoo search sign-up within 48 hours) for the 15-game New Year's
 * NBA slate (9 games Dec 31 + 6 games Jan 1).
 */

const fs = require("fs");
const path = require("path");
const URLS = require("./lib/nba-urls");
const SIGNUP = require("./lib/nba-signup-box");

const ROOT = path.join(__dirname, "..");
const DATES = ["2026-12-31", "2027-01-01"];
const OUT_DIR = path.join(ROOT, "nba/new-years-player-props");
const ORIGIN = "https://ndhorizon.com";

const readJson = (p, fb = null) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (_) { return fb; } };
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slugify = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const fmtAm = v => v == null ? "" : (Number(v) > 0 ? `+${Math.round(Number(v))}` : String(Math.round(Number(v))));
const fmtU = v => (Number(v) > 0 ? "+" : "") + Number(v || 0).toFixed(2) + "u";
const fmtTip = iso => {
  try {
    return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
  } catch (_) { return ""; }
};
const niceDay = d => d === "2026-12-31" ? "New Year's Eve (Thu, Dec 31)" : "New Year's Day (Fri, Jan 1)";

function latestNbaShareImg() {
  try {
    const dir = path.join(ROOT, "img/share");
    const files = fs.readdirSync(dir).filter(f => /^nba-night-\d{4}-\d{2}-\d{2}\.png$/.test(f)).sort();
    if (files.length) return `${ORIGIN}/img/share/${files[files.length - 1]}`;
  } catch (_) {}
  return `${ORIGIN}/img/share/nba-props-2026-12-20.jpg`;
}

function build() {
  const sched = readJson(path.join(ROOT, "data/nba/schedule.json"), { days: [] });
  const slates = DATES.map(dt => {
    const dayDoc = (sched.days || []).find(d => d.date === dt) || { date: dt, games: [] };
    return { date: dt, label: niceDay(dt), games: dayDoc.games || [] };
  });
  const totalGames = slates.reduce((s, d) => s + d.games.length, 0);

  const allTeams = new Set(slates.flatMap(s => s.games.flatMap(g => [g.away, g.home])));
  const playerIdx = readJson(path.join(ROOT, "data/nba/player-pages-index.json"), { players: [] });
  const starsByTeam = new Map();
  for (const p of (playerIdx.players || [])) {
    if (!p || !allTeams.has(p.team)) continue;
    const sl = p.slug || slugify(p.name);
    if (!fs.existsSync(path.join(ROOT, "nba/players", sl, "index.html"))) continue;
    if (!starsByTeam.has(p.team)) starsByTeam.set(p.team, []);
    starsByTeam.get(p.team).push({ name: p.name, slug: sl, ppg: Number(p.ppg || 0) });
  }
  for (const [t, arr] of starsByTeam) {
    arr.sort((a, b) => b.ppg - a.ppg);
    starsByTeam.set(t, arr.slice(0, 3));
  }

  const title = "Best NBA Player Props New Year's Eve & New Year's Day (Dec 31 and Jan 1) | Leo";
  const desc = `Free NBA New Year's Eve (Dec 31) and New Year's Day (Jan 1) player props across all ${totalGames} games. Independent points, rebounds, assists, and PRA projections beside the posted line, updated with official pre-tip injury reports and step-up notes.`;
  const canonical = `${ORIGIN}/nba/new-years-player-props/`;
  const shareImg = latestNbaShareImg();

  const slatesHtml = slates.map(sl => {
    const cards = sl.games.map(g => {
      const mUrl = URLS.matchupUrl(g.away, g.home, g.away_name, g.home_name);
      const hasMatchup = fs.existsSync(path.join(ROOT, mUrl.replace(/^\//, ""), "index.html"));
      const allStars = [...(starsByTeam.get(g.away) || []).slice(0, 2), ...(starsByTeam.get(g.home) || []).slice(0, 2)];
      const projLine = `<p class="x-wait">Free points, rebounds, assists, and PRA projections beside the posted line go live on ${esc(sl.date === "2026-12-31" ? "Dec 31" : "Jan 1")} and update after official NBA injury reports with step-up notes. Check the <a href="/nba/tools/player-props/">Player Props Workbench</a> before tip.</p>`;
      return `<article class="x-game">
        <div class="x-top">
          <span class="x-tip">${esc(fmtTip(g.tip_utc))} &middot; ${esc(g.venue || "")}</span>
          ${hasMatchup ? `<a class="x-mlnk" href="${esc(mUrl)}">Full Matchup &rarr;</a>` : `<a class="x-mlnk" href="/nba/predictions/">Matchup Analyzer &rarr;</a>`}
        </div>
        <h3>
          <img src="https://a.espncdn.com/i/teamlogos/nba/500/${g.away.toLowerCase()}.png" alt="" width="26" height="26" loading="lazy">
          <span>${esc(g.away_name)} at ${esc(g.home_name)}</span>
          <img src="https://a.espncdn.com/i/teamlogos/nba/500/${g.home.toLowerCase()}.png" alt="" width="26" height="26" loading="lazy">
        </h3>
        ${projLine}
        ${allStars.length ? `<div class="x-stars"><span class="x-sk">Player pages:</span> ${allStars.map(s => `<a href="/nba/players/${esc(s.slug)}/">${esc(s.name)}</a>`).join(" &middot; ")}</div>` : ""}
      </article>`;
    }).join("\n");
    return `<h2 class="x-sec">${esc(sl.label)} (${sl.games.length} Games)</h2>
    <section class="x-grid">${cards}</section>`;
  }).join("\n");

  const faqItems = [
    {
      q: "How many NBA games are played on New Year's Eve and New Year's Day?",
      a: `There are ${totalGames} NBA games across the New Year's holiday slate: ${slates[0].games.length} games on New Year's Eve (Thursday, December 31, 2026) and ${slates[1].games.length} games on New Year's Day (Friday, January 1, 2027).`
    },
    {
      q: "When do Leo's New Year's Eve and New Year's Day NBA player props update?",
      a: "Early player projections publish the morning of each slate and update automatically after the official NBA injury report and posted lines come out, including step-up notes when a starter is ruled out."
    },
    {
      q: "How does Leo build New Year's Eve and New Year's Day NBA player projections?",
      a: "Leo projects points, rebounds, assists, and PRA from team pace, opponent defense, rest, travel, and official NBA injury reports, with no sportsbook lines in the model. Free pages show each projection beside the posted line along with pre-tip injury and step-up notes."
    }
  ];

  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: title.replace(/\s*\|.*$/, ""),
        description: desc,
        url: canonical,
        mainEntityOfPage: canonical,
        datePublished: "2026-12-27",
        dateModified: new Date().toISOString().slice(0, 10),
        author: { "@type": "Organization", name: "New Dawn Horizon", url: `${ORIGIN}/` },
        publisher: { "@type": "Organization", "@id": `${ORIGIN}/#organization`, name: "New Dawn Horizon", url: `${ORIGIN}/` },
        image: shareImg
      },
      {
        "@type": "FAQPage",
        mainEntity: faqItems.map(f => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a }
        }))
      }
    ]
  };

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-XVWTMDNBJK"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-XVWTMDNBJK');
</script>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="New Dawn Horizon">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${shareImg}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${shareImg}">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/scoreboard.css">
<script type="application/ld+json">${JSON.stringify(ld)}</script>
<style>
.x-wrap{max-width:1040px;margin:0 auto;padding:20px 16px 56px}
.x-hero{background:linear-gradient(135deg,#1A2535 0%,#24344B 100%);color:#F5F0E8;border-radius:20px;padding:26px 24px;border-top:4px solid #C9A84C;margin-bottom:18px;box-shadow:0 12px 28px rgba(26,37,53,.14)}
.x-eye{font-size:.72rem;font-weight:800;letter-spacing:.13em;text-transform:uppercase;color:#E8CF86;margin:0 0 8px}
.x-hero h1{font-family:'EB Garamond',Georgia,serif;font-size:clamp(1.7rem,3.6vw,2.45rem);line-height:1.12;margin:0 0 10px;color:#fff}
.x-hero p{margin:0;color:rgba(245,240,232,.86);font-size:.96rem;line-height:1.55;max-width:760px}
.x-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin:0 0 20px}
.x-kpi{background:var(--bg-card);border:1px solid var(--border);border-top:3px solid #C9A84C;border-radius:14px;padding:12px 14px}
.x-kpi small{display:block;font-size:.66rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--text-dim)}
.x-kpi b{display:block;font-size:1.35rem;color:#1A2535;margin:3px 0 2px}
.x-kpi span{font-size:.76rem;color:var(--text-dim)}
.x-sec{font-family:'EB Garamond',Georgia,serif;font-size:1.5rem;margin:22px 0 10px;color:#1A2535}
.x-grid{display:grid;gap:12px}
.x-game{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;padding:16px 18px;box-shadow:var(--shadow-sm)}
.x-top{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px}
.x-tip{font-size:.76rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#8A6816}
.x-mlnk{font-size:.82rem;font-weight:800;color:#1A2535;text-decoration:none}
.x-mlnk:hover{text-decoration:underline}
.x-game h3{display:flex;align-items:center;gap:9px;margin:0 0 10px;font-size:1.12rem;color:#1A2535}
.x-wait{margin:0 0 10px;font-size:.88rem;color:var(--text-dim);line-height:1.48}
.x-calls{display:grid;gap:6px;margin:0 0 10px}
.x-call{background:#FAF6EE;border-left:3px solid #C9A84C;border-radius:8px;padding:8px 11px;font-size:.88rem}
.x-stars{font-size:.82rem;color:var(--text-dim);line-height:1.55;border-top:1px solid var(--border);padding-top:8px}
.x-sk{font-weight:800;color:#1A2535;margin-right:4px}
.x-stars a{color:#1A2535;font-weight:700;text-decoration:none}
.x-stars a:hover{text-decoration:underline}
.x-live{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;padding:16px 18px;margin:16px 0}
.x-faq{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;padding:18px 20px;margin:18px 0}
.x-faq details{border-bottom:1px solid var(--border);padding:10px 0}
.x-faq details:last-child{border-bottom:0}
.x-faq summary{cursor:pointer;font-weight:800;color:#1A2535;font-size:.95rem}
.x-faq p{margin:8px 0 0;font-size:.9rem;line-height:1.55;color:var(--text)}
</style>
</head>
<body>
<nav id="nav"></nav>
<main class="x-wrap" id="main">
  <p class="small dim" style="margin:0 0 10px"><a href="/nba/tools/player-props/">NBA Player Props</a> &middot; <a href="/nba/tools/injury-tracker/">NBA Injury Tracker</a> &middot; New Year&rsquo;s Slate</p>
  <section class="x-hero">
    <p class="x-eye">NBA New Year&rsquo;s Slate &middot; Dec 31, 2026 &amp; Jan 1, 2027 &middot; ${totalGames} Games</p>
    <h1>Best NBA Player Props for New Year&rsquo;s Eve &amp; New Year&rsquo;s Day</h1>
    <p>Free points, rebounds, assists, and PRA projections beside the posted line for all ${totalGames} New Year&rsquo;s NBA games (${slates[0].games.length} on Dec 31, ${slates[1].games.length} on Jan 1). Updated through tipoff with official NBA injury reports and step-up notes.</p>
  </section>

  <section class="x-kpis" aria-label="New Year's NBA player projections overview">
    <article class="x-kpi"><small>Holiday Slate</small><b>${totalGames} Games</b><span>${slates[0].games.length} on Dec 31 &middot; ${slates[1].games.length} on Jan 1</span></article>
    <article class="x-kpi"><small>Markets Covered</small><b>PTS, REB, AST, PRA</b><span>Free projections beside the posted line</span></article>
    <article class="x-kpi"><small>Injury Updates</small><b>Pre-Tip Sync</b><span>Official NBA reports + step-up notes &middot; <a href="/nba/tools/injury-tracker/">tracker</a></span></article>
    <article class="x-kpi"><small>Model Inputs</small><b>Independent</b><span>No sportsbook lines inside the model &middot; <a href="/nba/tools/player-props/">workbench</a></span></article>
  </section>

  <section class="x-live" id="ny-live-leans" aria-label="New Year's NBA Player Projections">
    <h2 class="x-sec" style="margin-top:0">New Year&rsquo;s NBA Player Projections Board</h2>
    <p class="small dim" id="ny-live-status" style="margin:0 0 10px">Free points, rebounds, assists, and PRA projections beside the posted line publish on the morning of Dec 31 and Jan 1 and refresh after each official NBA injury report. Open the <a href="/nba/tools/player-props/">NBA Player Props Workbench</a> for live projections and step-up notes.</p>
    <div id="ny-live-list"></div>
  </section>

  <div style="margin:18px 0">${SIGNUP.box("night")}</div>

${slatesHtml}

  <section class="x-faq" id="faq" aria-label="New Year's NBA Player Props FAQ">
    <h2 class="x-sec" style="margin-top:0">New Year&rsquo;s NBA Player Props FAQ</h2>
    ${faqItems.map((f, i) => `<details${i === 0 ? " open" : ""}><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("\n    ")}
  </section>

  <p class="data-note">Projections use team pace, opponent defense, rest, travel, and official NBA injury reports with no sportsbook lines in the model. Analysis and information only, not betting advice. 21+. If gambling stops being fun, call 1-800-MY-RESET.</p>
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>
renderNav("/nba/tools/player-props/"); renderFooter();
</script>
</body>
</html>
`;

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, "index.html"), html);
  console.log(`wrote nba/new-years-player-props/index.html (${totalGames} games)`);
}

build();
