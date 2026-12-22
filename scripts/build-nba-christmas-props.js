#!/usr/bin/env node
"use strict";
/**
 * Build the NBA Christmas Day 2026 Player Props & Leo's Leans hub:
 *   /nba/christmas-day-player-props/index.html
 *
 * Targets high-intent Google queries ("best nba player props christmas day",
 * "nba christmas games player props") with all 5 Dec 25 games from
 * data/nba/schedule.json, live-hydrating Dec 25 leans & projections, verified
 * player-page links, First Light design, FAQPage JSON-LD, and #signup form.
 */

const fs = require("fs");
const path = require("path");
const URLS = require("./lib/nba-urls");
const SIGNUP = require("./lib/nba-signup-box");

const ROOT = path.join(__dirname, "..");
const DATE = "2026-12-25";
const OUT_DIR = path.join(ROOT, "nba/christmas-day-player-props");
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

function latestNbaShareImg() {
  try {
    const dir = path.join(ROOT, "img/share");
    const exact = `nba-night-${DATE}.png`;
    if (fs.existsSync(path.join(dir, exact))) return `${ORIGIN}/img/share/${exact}`;
    const files = fs.readdirSync(dir).filter(f => /^nba-night-\d{4}-\d{2}-\d{2}\.png$/.test(f)).sort();
    if (files.length) return `${ORIGIN}/img/share/${files[files.length - 1]}`;
  } catch (_) {}
  return `${ORIGIN}/img/share/nba-props-2026-12-20.jpg`;
}

function build() {
  const sched = readJson(path.join(ROOT, "data/nba/schedule.json"), { days: [] });
  const dayDoc = (sched.days || []).find(d => d.date === DATE) || { date: DATE, games: [] };
  const games = dayDoc.games || [];

  const rec = readJson(path.join(ROOT, "data/nba/prop-picks/record.json"), { won: 0, lost: 0, graded: 0, units: 0, days: [] });
  const xmasLeansDoc = readJson(path.join(ROOT, `data/nba/prop-picks/${DATE}.json`), { calls: [] });
  const xmasCalls = xmasLeansDoc.calls || [];

  // Compute Best Leans (REB U / AST U / PRA O) live record from record.json
  let bestW = 0, bestL = 0, bestU = 0;
  for (const d of (rec.days || [])) {
    for (const c of (d.calls || [])) {
      const isBest = (c.market === "reb" && c.side === "under") || (c.market === "ast" && c.side === "under") || (c.market === "pra" && c.side === "over");
      if (!isBest) continue;
      if (c.result === "W") bestW++;
      else if (c.result === "L") bestL++;
      if (c.units != null) bestU += Number(c.units);
    }
  }
  const bestGraded = bestW + bestL;

  // Map existing player pages for the 10 Christmas Day teams (zero 404s)
  const xmasTeams = new Set(games.flatMap(g => [g.away, g.home]));
  const playerIdx = readJson(path.join(ROOT, "data/nba/player-pages-index.json"), { players: [] });
  const starsByTeam = new Map();
  for (const p of (playerIdx.players || [])) {
    if (!p || !xmasTeams.has(p.team)) continue;
    const sl = p.slug || slugify(p.name);
    if (!fs.existsSync(path.join(ROOT, "nba/players", sl, "index.html"))) continue;
    if (!starsByTeam.has(p.team)) starsByTeam.set(p.team, []);
    starsByTeam.get(p.team).push({ name: p.name, slug: sl, ppg: Number(p.ppg || 0) });
  }
  for (const [t, arr] of starsByTeam) {
    arr.sort((a, b) => b.ppg - a.ppg);
    starsByTeam.set(t, arr.slice(0, 4));
  }

  const title = "Best NBA Player Props Christmas Day 2026: All 5 Games & Leo's Leans | Leo";
  const desc = `Free NBA Christmas Day 2026 player props and Leo's Leans for all 5 games (Spurs at Knicks, Heat at Celtics, 76ers at Lakers, Thunder at Timberwolves, Nuggets at Warriors). Every lean locks before tip and grades publicly.`;
  const canonical = `${ORIGIN}/nba/christmas-day-player-props/`;
  const shareImg = latestNbaShareImg();

  const gameCardsHtml = games.map(g => {
    const mUrl = URLS.matchupUrl(g.away, g.home, g.away_name, g.home_name);
    const hasMatchup = fs.existsSync(path.join(ROOT, mUrl.replace(/^\//, ""), "index.html"));
    const awayStars = starsByTeam.get(g.away) || [];
    const homeStars = starsByTeam.get(g.home) || [];
    const allStars = [...awayStars.slice(0, 3), ...homeStars.slice(0, 3)];
    const gCalls = xmasCalls.filter(c => String(c.game_id) === String(g.game_id));
    const callsLine = gCalls.length
      ? `<div class="x-calls">${gCalls.map(c => `<div class="x-call"><strong>${esc(c.player)}</strong> (${esc(c.team)}): <b>${c.side === "under" ? "Under" : "Over"} ${esc(c.line)} ${esc(String(c.market || "").toUpperCase())}</b> (${esc(fmtAm(c.price))}) &middot; Leo ${esc(c.proj)}</div>`).join("")}</div>`
      : `<p class="x-wait">Christmas morning leans lock automatically once official injury reports and market prop lines post on Dec 25.</p>`;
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
      ${callsLine}
      ${allStars.length ? `<div class="x-stars"><span class="x-sk">Player pages:</span> ${allStars.map(s => `<a href="/nba/players/${esc(s.slug)}/">${esc(s.name)}</a>`).join(" &middot; ")}</div>` : ""}
    </article>`;
  }).join("\n");

  const faqItems = [
    {
      q: "What are the 5 NBA Christmas Day 2026 games?",
      a: "The 5 NBA Christmas Day 2026 matchups are San Antonio Spurs at New York Knicks (12:00 PM ET), Miami Heat at Boston Celtics (2:30 PM ET), Philadelphia 76ers at Los Angeles Lakers (5:00 PM ET), Oklahoma City Thunder at Minnesota Timberwolves (8:00 PM ET), and Denver Nuggets at Golden State Warriors (10:30 PM ET)."
    },
    {
      q: "When do Leo's NBA Christmas Day player prop leans post?",
      a: "Early projections publish on Christmas Eve and update automatically on Christmas morning (December 25) as official NBA injury reports and market prop lines post. Every lean freezes before tipoff and is graded publicly on the NBA Lean Tracker."
    },
    {
      q: "Which NBA player prop markets perform best in Leo's public ledger?",
      a: `Since December 16, Leo's three Best Lean lanes (rebounds unders, assists unders, and points + rebounds + assists overs) are ${bestW}-${bestL} (${fmtU(bestU)} across ${bestGraded} graded leans), while overall NBA Leans across all 8 lanes are ${rec.won}-${rec.lost} (${fmtU(rec.units)}, ${rec.graded} graded) with every loss kept on the board.`
    },
    {
      q: "Are NBA Christmas Day player props priced differently than regular-season games?",
      a: "Yes. National TV Christmas slates draw heavier public action on star points overs, which can push juice to -135 or worse. Leo caps prop leans at -150 or better (effective Dec 22) and focuses on injury-adjusted minutes, pace, and opponent matchup edges rather than last-10 hit rates."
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
        datePublished: "2026-12-22",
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
.x-game h3{display:flex;align-items:center;gap:9px;margin:0 0 10px;font-size:1.15rem;color:#1A2535}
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
  <p class="small dim" style="margin:0 0 10px"><a href="/nba/tools/player-props/">NBA Player Props</a> &middot; <a href="/nba/leans/">NBA Lean Tracker</a> &middot; Christmas Day 2026</p>
  <section class="x-hero">
    <p class="x-eye">NBA Christmas Day 2026 &middot; Thursday, December 25 &middot; 5 Games</p>
    <h1>Best NBA Player Props for Christmas Day 2026</h1>
    <p>Independent points, rebounds, assists, and PRA projections for all five Christmas Day NBA games. Every Leo&rsquo;s Lean locks before tip at the exact posted market price, caps juice at -150 or better, and stays on the public ledger win or lose.</p>
  </section>

  <section class="x-kpis" aria-label="Leo public NBA prop lean record">
    <article class="x-kpi"><small>Best Lean Lanes (REB U / AST U / PRA O)</small><b>${bestW}-${bestL} (${fmtU(bestU)})</b><span>${bestGraded} graded since Dec 16 &middot; 1u flat</span></article>
    <article class="x-kpi"><small>All NBA Leans (Losses Kept)</small><b>${rec.won}-${rec.lost} (${fmtU(rec.units)})</b><span>${rec.graded} graded publicly &middot; <a href="/nba/leans/">full ledger</a></span></article>
    <article class="x-kpi"><small>Christmas Day Slate</small><b>5 Games</b><span>12:00 PM ET to 10:30 PM ET</span></article>
    <article class="x-kpi"><small>Price Discipline</small><b>-150 Max Juice</b><span>Skips heavy-juice traps &middot; <a href="/articles/why-55-percent-on-nba-player-props-still-loses/">why price matters</a></span></article>
  </section>

  <section class="x-live" id="xmas-live-leans" aria-label="Live Christmas Day Leo's Leans">
    <h2 class="x-sec" style="margin-top:0">Christmas Day Leo&rsquo;s Leans Board</h2>
    <p class="small dim" id="xmas-live-status" style="margin:0 0 10px">${xmasCalls.length ? `${xmasCalls.length} Christmas Day leans locked for Dec 25.` : "Waiting for December 25 morning injury reports and posted market lines. As soon as lines open on Christmas morning, every lean populates here automatically."}</p>
    <div id="xmas-live-list">${xmasCalls.length ? xmasCalls.map(c => `<div class="x-call"><strong>${esc(c.player)}</strong> (${esc(c.team)}): <b>${c.side === "under" ? "Under" : "Over"} ${esc(c.line)} ${esc(String(c.market || "").toUpperCase())}</b> (${esc(fmtAm(c.price))}) &middot; Leo ${esc(c.proj)}</div>`).join("") : ""}</div>
  </section>

  <h2 class="x-sec">All 5 NBA Christmas Day Games &amp; Player Prop Pages</h2>
  <section class="x-grid">
${gameCardsHtml}
  </section>

  <div style="margin-top:18px">${SIGNUP.box("night")}</div>

  <section class="x-faq" id="faq" aria-label="Christmas Day NBA Player Props FAQ">
    <h2 class="x-sec" style="margin-top:0">Christmas Day NBA Player Props FAQ</h2>
    ${faqItems.map((f, i) => `<details${i === 0 ? " open" : ""}><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("\n    ")}
  </section>

  <p class="data-note">Projections use team pace, opponent defense, rest, travel, and official NBA injury reports with zero sportsbook lines as model inputs. Analysis and information only, not betting advice. 21+. If gambling stops being fun, call 1-800-MY-RESET.</p>
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>
renderNav("/nba/tools/player-props/"); renderFooter();
(function(){
  fetch("/data/nba/prop-picks/${DATE}.json?t=" + Date.now(), { cache: "no-store" })
    .then(function(r){ return r.ok ? r.json() : null; })
    .then(function(doc){
      if (!doc || !Array.isArray(doc.calls) || !doc.calls.length) return;
      var st = document.getElementById("xmas-live-status");
      var list = document.getElementById("xmas-live-list");
      if (st) st.textContent = doc.calls.length + " Christmas Day Leo's Leans live for December 25 (updated " + (doc.generated_at ? new Date(doc.generated_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : "today") + ").";
      if (list) {
        list.innerHTML = doc.calls.map(function(c){
          var pr = c.price == null ? "" : (c.price > 0 ? "+" + c.price : String(c.price));
          return '<div class="x-call"><strong>' + String(c.player || "") + '</strong> (' + String(c.team || "") + '): <b>' + (c.side === "under" ? "Under" : "Over") + ' ' + c.line + ' ' + String(c.market || "").toUpperCase() + '</b> (' + pr + ') &middot; Leo ' + c.proj + '</div>';
        }).join("");
      }
    }).catch(function(){});
})();
</script>
</body>
</html>
`;

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, "index.html"), html);
  console.log(`wrote nba/christmas-day-player-props/index.html (${games.length} games, ${xmasCalls.length} leans)`);
}

build();
