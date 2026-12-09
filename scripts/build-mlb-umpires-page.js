#!/usr/bin/env node
/**
 * Build the 10x MLB Home Plate Umpire Trends Hub & individual profile pages:
 *   /umpires/index.html
 *   /umpires/<slug>/index.html
 *
 * Reads data/mlb/umpires.json (built by scripts/build-mlb-umpires.js).
 * Pure display script.
 *
 * Usage: node scripts/build-mlb-umpires-page.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { GA_HEAD } = require("./lib/ga");

const ROOT = path.resolve(__dirname, "..");
const ORIGIN = "https://ndhorizon.com";
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct1 = v => v == null ? "—" : (v * 100).toFixed(1) + "%";
const uFmt = v => v == null ? "—" : (v > 0 ? "+" : "") + Number(v).toFixed(2) + "u";
const sgn2 = v => v == null ? "—" : (v > 0 ? "+" : "") + Number(v).toFixed(2);
const slugify = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const mlbGameHref = (aShort, hShort, date) => `/mlb/${slugify(aShort)}-vs-${slugify(hShort)}-prediction-odds-${date}/`;

const SHARED_CSS = `
.ref-shell{max-width:1140px;margin:0 auto;}
.ref-hero{margin:4px 0 18px;text-align:center;}
.ref-hero .eyebrow{color:var(--gold-deep);font-size:.74rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;margin:0 0 6px;}
.ref-hero h1{font-family:"EB Garamond",Georgia,serif;font-size:clamp(2rem,3.6vw,2.75rem);font-weight:600;color:var(--accent2);margin:0 0 8px;line-height:1.08;}
.ref-hero .subtitle{color:var(--text-dim);font-size:.96rem;max-width:780px;margin:0 auto;line-height:1.55;}
.spot-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:16px 0 22px;}
@media(max-width:900px){.spot-grid{grid-template-columns:repeat(2,minmax(0,1fr));}}
@media(max-width:500px){.spot-grid{grid-template-columns:1fr;}}
.spot-card{background:var(--bg-card);border:1px solid var(--border);border-top:3px solid var(--accent);border-radius:14px;padding:15px 16px;box-shadow:var(--shadow-sm);text-align:center;transition:transform .12s,border-color .12s;}
.spot-card:hover{transform:translateY(-1px);border-color:var(--accent2);}
.spot-card.navy{background:var(--accent2);border-color:var(--accent2);border-top-color:var(--accent);color:#F5F0E8;}
.spot-k{display:block;font-size:.64rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--gold-deep);}
.spot-card.navy .spot-k{color:#E4C878;}
.spot-v{font-size:1.3rem;font-weight:900;color:var(--accent2);margin:4px 0 2px;font-variant-numeric:tabular-nums;}
.spot-card.navy .spot-v{color:#fff;}
.spot-s{font-size:.78rem;color:var(--text-dim);line-height:1.4;}
.spot-card.navy .spot-s{color:rgba(245,240,232,.82);}
.sec-h{font-family:"EB Garamond",Georgia,serif;font-size:1.55rem;font-weight:600;color:var(--accent2);margin:26px 0 10px;padding-bottom:6px;border-bottom:1.5px solid var(--border);display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;}
.sec-h small{font-family:inherit;font-size:.82rem;font-weight:500;color:var(--text-dim);}
.asgn-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(285px,1fr));gap:12px;margin:0 0 20px;}
.asgn-card{display:flex;flex-direction:column;gap:6px;background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:14px 15px;color:inherit;box-shadow:var(--shadow-sm);transition:border-color .12s,transform .12s;text-align:center;}
.asgn-card:hover{border-color:var(--accent2);transform:translateY(-1px);}
.ac-top{display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;font-size:.72rem;font-weight:800;color:var(--text-dim);text-transform:uppercase;}
.ac-match{font-weight:900;color:var(--accent2);font-size:.98rem;text-decoration:none;}
.ac-ref{font-size:.88rem;color:var(--text);}
.ac-stats{font-size:.78rem;color:var(--text-dim);line-height:1.4;}
.ac-stats b{color:var(--text);}
.rb{display:inline-block;padding:2px 8px;border-radius:999px;font-size:.65rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;white-space:nowrap;}
.rb.home{background:rgba(47,110,74,.13);color:var(--good);}
.rb.road{background:rgba(166,58,46,.12);color:var(--danger);}
.rb.over{background:#FBF5E4;border:1px solid #E7D8AC;color:#8A6816;}
.rb.under{background:rgba(26,37,53,.10);color:var(--accent2);}
.rb.neut{background:var(--bg-elev);color:var(--text-dim);}
.bt-box{background:linear-gradient(180deg,#FDFBF5 0%,var(--bg-card) 60px);border:1px solid #E7D8AC;border-radius:16px;padding:15px 18px;margin:0 0 20px;text-align:center;}
.bt-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin-top:12px;}
.bt-item{background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:10px 12px;text-align:center;}
.bt-item .bk{font-size:.64rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--text-dim);}
.bt-item .bv{font-size:1.15rem;font-weight:900;color:var(--accent2);margin-top:2px;font-variant-numeric:tabular-nums;}
.bt-item .bs{font-size:.74rem;color:var(--text-dim);margin-top:2px;}
.lookup-box{background:var(--bg-card);border:1px solid var(--border);border-top:3px solid var(--accent2);border-radius:16px;padding:16px 18px;margin:0 0 22px;box-shadow:var(--shadow-sm);}
.lookup-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;}
.lookup-head h3{font-family:"EB Garamond",Georgia,serif;font-size:1.3rem;margin:0;color:var(--accent2);}
.lookup-sel{border:1px solid var(--border);background:var(--bg);color:var(--text);border-radius:10px;padding:7px 12px;font-size:.86rem;font-weight:800;font-family:inherit;min-width:220px;}
.lookup-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;}
@media(max-width:860px){.lookup-grid{grid-template-columns:1fr;}}
.lookup-col{background:var(--bg-elev);border:1px solid var(--border);border-radius:12px;padding:11px 13px;}
.lookup-col h4{margin:0 0 8px;font-size:.68rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--text-dim);text-align:center;}
.lk-row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--border);font-size:.8rem;}
.lk-row:last-child{border-bottom:0;}
.lk-row a{color:var(--accent2);font-weight:800;text-decoration:none;}
.lk-row a:hover{text-decoration:underline;}
.mode-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 10px;}
.mode-btn{border:1.5px solid var(--border);background:var(--bg-card);color:var(--text-dim);border-radius:10px;padding:7px 13px;font-size:.8rem;font-weight:800;cursor:pointer;font-family:inherit;}
.mode-btn.active{background:var(--accent);color:#141D29;border-color:var(--accent);}
.ref-bar{display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:10px 14px;margin:0 0 12px;}
.ref-pills{display:flex;flex-wrap:wrap;gap:6px;}
.ref-pill{border:1px solid var(--border);background:var(--bg);color:var(--text-dim);border-radius:999px;padding:6px 12px;font-size:.8rem;font-weight:800;cursor:pointer;font-family:inherit;}
.ref-pill.active{background:var(--accent2);color:#FDFBF7;border-color:var(--accent2);}
.ref-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}
.ref-select{width:auto;max-width:100%;border:1.5px solid var(--accent2);background:var(--bg);color:var(--accent2);border-radius:999px;padding:6px 13px;font-size:.82rem;font-weight:800;font-family:inherit;cursor:pointer;}
.ref-search{border:1px solid var(--border);background:var(--bg);color:var(--text);border-radius:999px;padding:6px 13px;font-size:.84rem;width:190px;}
.ga-box{background:var(--accent2);color:#F5F0E8;border-top:3px solid var(--accent);border-radius:16px;padding:18px 20px;margin:0 0 14px;box-shadow:var(--shadow-sm);}
.ga-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,.14);margin-bottom:12px;}
.ga-title{font-family:"EB Garamond",Georgia,serif;font-size:1.45rem;font-weight:600;color:#fff;}
.ga-eyebrow{font-size:.64rem;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:#E4C878;margin-bottom:2px;}
.ga-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;}
.ga-btn{border:1px solid rgba(255,255,255,.28);background:rgba(255,255,255,.08);color:#fff;border-radius:9px;padding:6px 11px;font-size:.76rem;font-weight:800;cursor:pointer;text-decoration:none;font-family:inherit;}
.ga-btn.gold{background:#C9A84C;color:#141D29;border-color:#C9A84C;}
.ga-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:0 0 12px;}
@media(max-width:700px){.ga-grid{grid-template-columns:1fr;}}
.ga-play{background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);border-radius:12px;padding:12px 13px;text-align:center;}
.ga-play.strong{background:rgba(201,168,76,.16);border-color:#C9A84C;}
.ga-play-k{font-size:.64rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#E4C878;}
.ga-play-v{font-size:1.08rem;font-weight:900;color:#fff;margin:4px 0 3px;}
.ga-play-s{font-size:.76rem;color:rgba(245,240,232,.84);line-height:1.4;}
.ga-verdict{background:rgba(201,168,76,.14);border:1px solid rgba(201,168,76,.45);border-radius:11px;padding:10px 13px;font-size:.84rem;color:#fff;line-height:1.48;}
.ga-verdict b{color:#E4C878;}
.ac-analyze{margin-top:4px;border:1px solid var(--accent2);background:transparent;color:var(--accent2);border-radius:8px;padding:5px 10px;font-size:.73rem;font-weight:800;cursor:pointer;font-family:inherit;}
.ac-analyze:hover{background:var(--accent2);color:#fff;}
.tbl-shell{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;overflow:hidden;box-shadow:var(--shadow-sm);margin-bottom:16px;}
.tbl-scroll{overflow-x:auto;}
table.ref-tbl{width:100%;border-collapse:collapse;font-size:.85rem;}
table.ref-tbl th,table.ref-tbl td{padding:10px;border-bottom:1px solid var(--border);text-align:left;vertical-align:middle;}
table.ref-tbl th{background:var(--bg-elev);font-size:.66rem;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:var(--text-dim);white-space:nowrap;user-select:none;}
table.ref-tbl th.sortable{cursor:pointer;}
table.ref-tbl th.sortable:hover{color:var(--accent2);}
table.ref-tbl th.num,table.ref-tbl td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;}
table.ref-tbl tbody tr:hover{background:#F8F4EC;}
table.ref-tbl tbody tr:last-child td{border-bottom:0;}
.mbar{width:54px;height:5px;background:var(--bg-elev);border-radius:999px;overflow:hidden;display:inline-block;vertical-align:middle;margin-left:6px;}
.mbar-f{height:100%;border-radius:999px;}
.pos{color:var(--good);font-weight:700;}
.neg{color:var(--danger);font-weight:700;}
.hidden{display:none !important;}
.other-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px;margin-top:10px;}
.other-ref{display:flex;justify-content:space-between;align-items:center;padding:8px 11px;border:1px solid var(--border);border-radius:10px;background:var(--bg-card);text-decoration:none;color:var(--text);font-size:.82rem;font-weight:700;}
.other-ref:hover{border-color:var(--accent2);}
@media(max-width:760px){.hide-md{display:none;}}
@media(max-width:520px){.hide-sm{display:none;}}
`;

function packUmpView(o) {
  if (!o || !o.n) return null;
  return {
    n: o.n || 0,
    lean: o.lean === "home" ? "home_ml" : o.lean === "away" ? "road_ml" : "neutral",
    zoneLean: o.zone_lean || "neutral",
    homeMl: o.home_ml || "—",
    homeWinPct: o.home_win_pct != null ? Number(o.home_win_pct) : null,
    homeVsLg: o.home_vs_lg != null ? Number(o.home_vs_lg) : null,
    avgRuns: o.avg_runs != null ? Number(o.avg_runs) : null,
    runsVsLg: o.runs_vs_lg != null ? Number(o.runs_vs_lg) : null,
    ou: o.over_under || "—",
    overPct: o.over_pct != null ? Number(o.over_pct) : null,
    overU: o.over_units != null ? Number(o.over_units) : null
  };
}

function build() {
  const inPath = path.join(ROOT, "data", "mlb", "umpires.json");
  if (!fs.existsSync(inPath)) {
    console.log("No data/mlb/umpires.json found.");
    return;
  }
  const doc = JSON.parse(fs.readFileSync(inPath, "utf8"));
  const umpMap = doc.umpires || {};
  const lg = doc.league_baseline || { avg_runs: 8.8, home_win_pct: 0.535 };
  const bt = doc.backtest || {};
  const latest = doc.latest_slate || { date: "", games: [] };
  const umpHref = name => `/umpires/${slugify(name)}/`;

  // Build Team x Umpire matrix directly from doc.season_cache (2024-2026 regular season)
  const teamUmpMap = {}; // teamName -> umpName -> { n, w, l, runs }
  const allTeamNames = new Set();
  for (const list of Object.values(doc.season_cache || {})) {
    if (!Array.isArray(list)) continue;
    for (const g of list) {
      if (!g || !g.umpire || !g.home || !g.away || g.hs == null || g.as == null) continue;
      const tot = Number(g.hs) + Number(g.as);
      for (const [tm, won] of [[g.home, g.hs > g.as], [g.away, g.as > g.hs]]) {
        allTeamNames.add(tm);
        teamUmpMap[tm] = teamUmpMap[tm] || {};
        const b = teamUmpMap[tm][g.umpire] || (teamUmpMap[tm][g.umpire] = { n: 0, w: 0, l: 0, runs: 0 });
        b.n++;
        if (won) b.w++; else b.l++;
        b.runs += tot;
      }
    }
  }

  const latestUmpSet = new Set((latest.games || []).slice(0, 15).map(g => g && g.umpire).filter(Boolean));
  const rows = Object.entries(umpMap).map(([name, d]) => {
    const o = d.overall || {};
    const vAll = packUmpView(o);
    const v26 = packUmpView((d.by_season || {})["2026"]);
    const v25 = packUmpView((d.by_season || {})["2025"]);
    return {
      name,
      slug: slugify(name),
      href: umpHref(name),
      ...vAll,
      bySeason: d.by_season || {},
      recent: d.recent_games || [],
      views: { all: vAll, y26: v26, y25: v25 }
    };
  }).filter(r => r.n >= 20 || (r.n > 0 && latestUmpSet.has(r.name))).sort((a, b) => (b.runsVsLg ?? 0) - (a.runsVsLg ?? 0));

  const qual = rows.filter(r => r.n >= 45);
  const mostOver = qual[0] || rows[0];
  const mostUnder = qual[qual.length - 1] || rows[rows.length - 1];
  const mostHome = qual.slice().sort((a, b) => (b.homeWinPct ?? 0) - (a.homeWinPct ?? 0))[0];
  const mostRoad = qual.slice().sort((a, b) => (a.homeWinPct ?? 1) - (b.homeWinPct ?? 1))[0];

  const zoneBadge = z => z === "over" ? '<span class="rb over">Hitter Zone</span>' : z === "under" ? '<span class="rb under">Pitcher Zone</span>' : '<span class="rb neut">Neutral Zone</span>';
  const sideBadge = l => l === "home_ml" ? '<span class="rb home">Home Lean</span>' : l === "road_ml" ? '<span class="rb road">Road Lean</span>' : "";
  const renderRunBar = rv => {
    if (rv == null) return "";
    const w = Math.max(8, Math.min(100, Math.round(50 + rv * 30)));
    const col = rv >= 0.4 ? "#C9A84C" : rv <= -0.4 ? "#1A2535" : "#A79E8D";
    return `<span class="mbar"><span class="mbar-f" style="width:${w}%;background:${col}"></span></span>`;
  };

  const latestGames = (latest.games || []).slice(0, 15);
  const latestByUmp = new Map();
  const gamesPayload = {};
  for (const g of latestGames) {
    const key = `${g.away_short} @ ${g.home_short}`;
    const found = rows.find(x => x.name === g.umpire) || null;
    const st = g.stats || {};
    if (g.umpire && !latestByUmp.has(g.umpire)) latestByUmp.set(g.umpire, { key, text: key });
    gamesPayload[key] = {
      key,
      date: g.date || latest.date || "",
      away: g.away_short,
      home: g.home_short,
      score: (g.as != null && g.hs != null) ? `${g.as}-${g.hs}` : "",
      href: mlbGameHref(g.away_short, g.home_short, g.date),
      ump: {
        name: g.umpire || "TBD",
        href: found ? found.href : "",
        n: found ? found.n : (st.n || 0),
        avgRuns: found ? found.avgRuns : (st.avg_runs != null ? Number(st.avg_runs) : null),
        runsVsLg: found ? found.runsVsLg : (st.runs_vs_lg != null ? Number(st.runs_vs_lg) : null),
        zoneLean: found ? found.zoneLean : (st.zone_lean || "neutral"),
        homeMl: found ? found.homeMl : (st.home_ml || "—"),
        homeWinPct: found ? found.homeWinPct : (st.home_win_pct != null ? Number(st.home_win_pct) : null),
        homeVsLg: found ? found.homeVsLg : (st.home_vs_lg != null ? Number(st.home_vs_lg) : null),
        lean: found ? found.lean : (st.lean === "home" ? "home_ml" : st.lean === "away" ? "road_ml" : "neutral"),
        ou: found ? found.ou : (st.over_under || "—"),
        overPct: found ? found.overPct : (st.over_pct != null ? Number(st.over_pct) : null)
      }
    };
  }
  const gameFilterOptions = latestGames.map(g => {
    const key = `${g.away_short} @ ${g.home_short}`;
    return `<option value="${esc(key)}">${esc(key)} (${esc(g.umpire || "TBD")})</option>`;
  }).join("");

  const latestCards = latestGames.length
    ? `<div class="asgn-grid">${latestGames.map(g => {
        const st = g.stats || {};
        const found = rows.find(x => x.name === g.umpire);
        const href = mlbGameHref(g.away_short, g.home_short, g.date);
        const gk = `${g.away_short} @ ${g.home_short}`;
        return `<div class="asgn-card">
          <div class="ac-top"><span>${esc(g.date)}</span><span>${zoneBadge(st.zone_lean || "neutral")} ${sideBadge(st.lean === "home" ? "home_ml" : st.lean === "away" ? "road_ml" : "neutral")}</span></div>
          <a class="ac-match" href="${esc(href)}">${esc(g.away_short)} @ ${esc(g.home_short)} (${g.as}-${g.hs})</a>
          <div class="ac-ref">HP: ${found ? `<a href="${esc(found.href)}" style="color:var(--accent2);font-weight:800">${esc(g.umpire)}</a>` : `<b>${esc(g.umpire)}</b>`}</div>
          <div class="ac-stats">${st.n ? `Avg <b>${st.avg_runs}</b> runs (${sgn2(st.runs_vs_lg)} vs lg) &middot; Home ML <b>${pct1(st.home_win_pct)}</b> (${st.n} GP)` : "Sample building"}</div>
          <div><button type="button" class="ac-analyze" data-pick-game="${esc(gk)}">Filter Umpire &amp; Bet Analysis &rarr;</button></div>
        </div>`;
      }).join("")}</div>`
    : `<div class="card small dim" style="text-align:center">Daily Home Plate Umpire assignments sync automatically before first pitch once Opening Day 2027 begins.</div>`;

  const btHtml = bt.hitters_zone_over ? `<section class="bt-box" aria-label="Walk-forward backtest">
    <div style="font-size:.66rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#8A6816">Strictly Out-of-Sample Walk-Forward Backtest (2024 to 2026)</div>
    <p style="margin:4px auto 0;max-width:780px;font-size:.82rem;color:var(--text-dim);line-height:1.45">Each game is evaluated using only prior games for that Home Plate umpire (zero lookahead). League baseline: <b>${lg.avg_runs}</b> runs/game, <b>${pct1(lg.home_win_pct)}</b> home win rate.</p>
    <div class="bt-grid">
      <div class="bt-item"><div class="bk">Hitter&rsquo;s Zone (&ge;+0.40 runs)</div><div class="bv">${bt.hitters_zone_over.actual_avg_runs ?? "—"} runs/g (${sgn2(bt.hitters_zone_over.run_diff)})</div><div class="bs">${bt.hitters_zone_over.n_games} OOS games &middot; 2026 O/U ${esc(bt.hitters_zone_over.ou_record)}</div></div>
      <div class="bt-item"><div class="bk">Pitcher&rsquo;s Zone (&le;-0.40 runs)</div><div class="bv">${bt.pitchers_zone_under.actual_avg_runs ?? "—"} runs/g (${sgn2(bt.pitchers_zone_under.run_diff)})</div><div class="bs">${bt.pitchers_zone_under.n_games} OOS games &middot; 2026 Under ${esc(bt.pitchers_zone_under.ou_record)}</div></div>
      <div class="bt-item"><div class="bk">Home-Leaning Umps</div><div class="bv">${esc(bt.home_leaning_umps.record)} (${pct1(bt.home_leaning_umps.pct)})</div><div class="bs">vs ${pct1(lg.home_win_pct)} league avg</div></div>
      <div class="bt-item"><div class="bk">Road-Leaning Umps</div><div class="bv">${esc(bt.road_leaning_umps.record)} (${pct1(bt.road_leaning_umps.pct)})</div><div class="bs">Home win rate when ump leans road</div></div>
    </div>
  </section>` : "";

  const activeSet = new Set(rows.map(r => r.name));
  const teamLookupPayload = {};
  for (const tm of [...allTeamNames].sort()) {
    const list = [];
    for (const [uNm, b] of Object.entries(teamUmpMap[tm] || {})) {
      if (b.n < 4 || !activeSet.has(uNm)) continue;
      list.push({ name: uNm, href: umpHref(uNm), n: b.n, su: `${b.w}-${b.l}`, pct: Math.round((b.w / b.n) * 1000) / 1000, avgRuns: Math.round((b.runs / b.n) * 100) / 100 });
    }
    if (list.length) teamLookupPayload[tm] = list;
  }
  const teamOptions = Object.keys(teamLookupPayload).sort().map(tm => `<option value="${esc(tm)}">${esc(tm)}</option>`).join("");
  const defaultTeam = teamLookupPayload["Los Angeles Dodgers"] ? "Los Angeles Dodgers" : Object.keys(teamLookupPayload).sort()[0] || "";

  const tablePayload = rows.map(r => {
    const lgm = latestByUmp.get(r.name) || null;
    return { name: r.name, href: r.href, gameKey: lgm ? lgm.key : "", gameText: lgm ? lgm.text : "", views: r.views };
  });

  const tableRows = rows.map(r => {
    const rCls = r.runsVsLg >= 0.40 ? "pos" : r.runsVsLg <= -0.40 ? "neg" : "";
    const hCls = r.homeVsLg >= 0.045 ? "pos" : r.homeVsLg <= -0.045 ? "neg" : "";
    const lgm = latestByUmp.get(r.name) || null;
    const gmCell = lgm ? `<a href="#leaderboard" data-pick-game="${esc(lgm.key)}" style="color:var(--accent2);font-weight:700">${esc(lgm.text)}</a>` : '<span class="dim">—</span>';
    return `<tr>
      <td><a href="${esc(r.href)}" style="color:var(--accent2);font-weight:800">${esc(r.name)}</a></td>
      <td class="num">${r.n}</td>
      <td class="num"><span class="${rCls}"><b>${r.avgRuns != null ? r.avgRuns.toFixed(2) : "—"}</b> (${sgn2(r.runsVsLg)})</span>${renderRunBar(r.runsVsLg)}</td>
      <td class="num"><span class="${hCls}"><b>${esc(r.homeMl)}</b> (${pct1(r.homeWinPct)})</span></td>
      <td class="num hide-md">${esc(r.ou)}${r.overPct != null ? ` (${pct1(r.overPct)})` : ""}</td>
      <td>${zoneBadge(r.zoneLean)} ${sideBadge(r.lean)}</td>
      <td class="hide-sm">${gmCell}</td>
    </tr>`;
  }).join("");

  const title = `MLB Home Plate Umpire Trends, Run Totals & Home Win Rates (2024 to 2026) | Leo`;
  const desc = `Every active MLB Home Plate umpire's average total runs vs league average, Home Win %, Team x Umpire records, and Over/Under tendencies across ${doc.total_games_analyzed.toLocaleString()} regular-season games (${rows.length} umpires).`;
  const url = "/umpires/";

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
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<style>${SHARED_CSS}</style>
</head>
<body>
<nav id="nav"></nav>
<main class="ref-shell">
  <header class="ref-hero">
    <p class="eyebrow">MLB Officiating Intelligence &middot; ${esc(doc.seasons)} &middot; ${doc.total_games_analyzed.toLocaleString()} Games &middot; ${rows.length} Umpires</p>
    <h1>MLB Home Plate Umpire Trends &amp; Run Environments</h1>
    <p class="subtitle">Track every active MLB Home Plate umpire&rsquo;s scoring environment vs. the ${lg.avg_runs}-run league baseline, Home Win %, Team &times; Umpire splits, and Over/Under records. Live pre-game sync turns on automatically for Opening Day 2027.</p>
  </header>

  <section class="spot-grid" aria-label="MLB umpire highlights">
    <a class="spot-card navy" href="${mostOver ? esc(mostOver.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Top Hitter&rsquo;s Zone (Over)</span>
      <div class="spot-v">${mostOver ? esc(mostOver.name) : "—"}</div>
      <div class="spot-s">${mostOver ? `Avg <b>${mostOver.avgRuns.toFixed(2)}</b> runs/g (${sgn2(mostOver.runsVsLg)} vs lg) in ${mostOver.n} GP` : ""}</div>
    </a>
    <a class="spot-card" href="${mostUnder ? esc(mostUnder.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Top Pitcher&rsquo;s Zone (Under)</span>
      <div class="spot-v">${mostUnder ? esc(mostUnder.name) : "—"}</div>
      <div class="spot-s">${mostUnder ? `Avg <b>${mostUnder.avgRuns.toFixed(2)}</b> runs/g (${sgn2(mostUnder.runsVsLg)} vs lg) in ${mostUnder.n} GP` : ""}</div>
    </a>
    <a class="spot-card" href="${mostHome ? esc(mostHome.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Highest Home Win % Ump</span>
      <div class="spot-v">${mostHome ? esc(mostHome.name) : "—"}</div>
      <div class="spot-s">${mostHome ? `Home ML <b>${esc(mostHome.homeMl)}</b> (${pct1(mostHome.homeWinPct)}) across ${mostHome.n} GP` : ""}</div>
    </a>
    <a class="spot-card" href="${mostRoad ? esc(mostRoad.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Most Road-Friendly Ump</span>
      <div class="spot-v">${mostRoad ? esc(mostRoad.name) : "—"}</div>
      <div class="spot-s">${mostRoad ? `Home ML <b>${esc(mostRoad.homeMl)}</b> (${pct1(mostRoad.homeWinPct)}) across ${mostRoad.n} GP` : ""}</div>
    </a>
  </section>

  ${btHtml}

  <section class="lookup-box" aria-label="Team by Umpire Lookup">
    <div class="lookup-head">
      <div>
        <h3>Team &times; Home Plate Umpire Explorer</h3>
        <div style="font-size:.8rem;color:var(--text-dim)">Pick any MLB club to see their best &amp; worst records and highest-scoring umpires (${esc(doc.seasons)}, min 4 GP).</div>
      </div>
      <select id="tm-sel" class="lookup-sel" aria-label="Select MLB team">${teamOptions}</select>
    </div>
    <div id="tm-out" class="lookup-grid"></div>
  </section>

  <h2 class="sec-h"><span>Latest Regular-Season Home Plate Assignments (${esc(latest.date || "2026")})</span><small>Auto-updates daily on Opening Day 2027</small></h2>
  ${latestCards}

  <h2 class="sec-h" id="leaderboard"><span>Full ${esc(doc.seasons)} MLB Home Plate Umpire Leaderboard</span><small>Filter by game to generate a Total &amp; Moneyline umpire read</small></h2>
  <div class="mode-bar" role="tablist" aria-label="MLB season view switcher">
    <button type="button" class="mode-btn active" data-mode="all">All (${esc(doc.seasons)})</button>
    <button type="button" class="mode-btn" data-mode="y26">2026 Season Only</button>
    <button type="button" class="mode-btn" data-mode="y25">2025 Season</button>
  </div>
  <div class="ref-bar">
    <div class="ref-pills">
      <button type="button" class="ref-pill active" data-rf="all">All Umpires (${rows.length})</button>
      <button type="button" class="ref-pill" data-rf="over">Hitter Zone (Over)</button>
      <button type="button" class="ref-pill" data-rf="under">Pitcher Zone (Under)</button>
      <button type="button" class="ref-pill" data-rf="home_ml">Home Lean</button>
      <button type="button" class="ref-pill" data-rf="road_ml">Road Lean</button>
    </div>
    <div class="ref-controls">
      <select id="game-flt" class="ref-select" aria-label="Filter by MLB game">
        <option value="">All Games (${latestGames.length} listed)</option>
        ${gameFilterOptions}
      </select>
      <input id="ref-q" class="ref-search" type="search" placeholder="Search umpire name…" aria-label="Search MLB umpire">
    </div>
  </div>
  <div id="game-analysis" class="ga-box hidden" aria-live="polite"></div>
  <div class="tbl-shell"><div class="tbl-scroll">
    <table class="ref-tbl" id="ref-tbl">
      <thead><tr>
        <th class="sortable" data-k="name" data-dir="asc">Home Plate Umpire</th>
        <th class="num sortable" data-k="n" data-dir="desc">Games</th>
        <th class="num sortable" data-k="rvslg" data-dir="desc">Avg Runs (vs Lg)</th>
        <th class="num sortable" data-k="hpct" data-dir="desc">Home Win %</th>
        <th class="num sortable hide-md" data-k="overpct" data-dir="desc">2026 O/U</th>
        <th>Signal</th>
        <th class="hide-sm">Game</th>
      </tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
  </div></div>

  <section aria-label="Free Morning Edge Email" style="background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:16px;padding:20px 22px;margin:26px 0 18px;box-shadow:0 8px 24px rgba(42,38,32,.1)"><div style="font-size:.68rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#E4C878;margin-bottom:4px">All Three Sports &middot; Officiating Parity</div><h2 style="font-family:'EB Garamond',Georgia,serif;font-size:1.5rem;font-weight:600;color:#fff;margin:0 0 6px;line-height:1.15">Get Leo&rsquo;s Daily Card Free</h2><p style="font-size:.86rem;color:rgba(245,240,232,.82);margin:0 0 12px;line-height:1.5">NFL, NBA, and Opening Day 2027 MLB projections, props, and officiating splits delivered free by email.</p><form class="lydia-signup-form" data-list="free-preview" data-thanks="You&rsquo;re on the list. The next card goes straight to your inbox." style="display:flex;gap:8px;flex-wrap:wrap"><input type="hidden" name="bot-field"><input type="email" name="email" required placeholder="you@example.com" aria-label="Email address" style="flex:1 1 200px;min-width:0;border:0;border-radius:9px;padding:10px 13px;background:#fff;color:#2A2620"><button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:10px 16px;font-weight:900;cursor:pointer">Send Free Card</button></form><p style="font-size:.76rem;color:rgba(245,240,232,.7);margin:10px 0 0">More officiating hubs: <a href="/nfl/referees/" style="color:#E4C878;font-weight:700">NFL Referee Trends</a> &middot; <a href="/nba/referees/" style="color:#E4C878;font-weight:700">NBA Referee Trends</a> &middot; <a href="/tools/strikeout-projections/" style="color:#E4C878;font-weight:700">MLB Strikeout Projections</a></p></section>

  <div class="notice warn" style="margin-top:20px">For entertainment and informational purposes. Umpire trends are historical sample data, not guarantees. 21+. If gambling stops being fun, call 1-800-MY-RESET.</div>
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>
renderNav("/umpires/"); renderFooter();
(function(){
  const DATA = ${JSON.stringify(tablePayload).replace(/</g, "\\u003c")};
  const GAMES = ${JSON.stringify(gamesPayload).replace(/</g, "\\u003c")};
  const TEAMS = ${JSON.stringify(teamLookupPayload).replace(/</g, "\\u003c")};
  const DEFAULT_TM = ${JSON.stringify(defaultTeam)};
  const pct = v => v == null ? "—" : (v * 100).toFixed(1) + "%";
  const sgn2 = v => v == null ? "—" : (v > 0 ? "+" : "") + Number(v).toFixed(2);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));

  const tmSel = document.getElementById("tm-sel"), tmOut = document.getElementById("tm-out");
  function renderTeam(tm) {
    if (!tmOut) return;
    const list = TEAMS[tm] || [];
    if (!list.length) { tmOut.innerHTML = '<div class="dim">No umpires with 4+ games for this club yet.</div>'; return; }
    const best = list.slice().sort((a,b) => b.pct - a.pct || b.n - a.n).slice(0, 5);
    const worst = list.slice().sort((a,b) => a.pct - b.pct || b.n - a.n).slice(0, 5);
    const highRuns = list.slice().sort((a,b) => b.avgRuns - a.avgRuns).slice(0, 5);
    const col = (t, items, fmt) => '<div class="lookup-col"><h4>' + t + '</h4>' +
      items.map(x => '<div class="lk-row"><a href="' + esc(x.href) + '">' + esc(x.name) + '</a><span>' + fmt(x) + '</span></div>').join("") + '</div>';
    tmOut.innerHTML =
      col("Best Umpires SU (Min 4 GP)", best, x => '<b class="pos">' + esc(x.su) + '</b> (' + pct(x.pct) + ')') +
      col("Worst Umpires SU (Min 4 GP)", worst, x => '<b class="neg">' + esc(x.su) + '</b> (' + pct(x.pct) + ')') +
      col("Highest Scoring Games (Runs/G)", highRuns, x => '<b>' + x.avgRuns.toFixed(2) + ' r/g</b> <span class="dim">(' + x.n + ' GP)</span>');
  }
  if (tmSel && DEFAULT_TM) {
    tmSel.value = DEFAULT_TM;
    renderTeam(tmSel.value);
    tmSel.addEventListener("change", () => renderTeam(tmSel.value));
  }

  const gaBox = document.getElementById("game-analysis");
  const gameFltEl = document.getElementById("game-flt");
  const tbl = document.getElementById("ref-tbl"), tbody = tbl && tbl.querySelector("tbody");
  const qEl = document.getElementById("ref-q");
  if (!tbody) return;
  let mode = "all", flt = "all", gameKey = "", sk = "rvslg", asc = false;

  function renderGameAnalysis(gk) {
    if (!gaBox) return;
    const g = gk ? GAMES[gk] : null;
    if (!g) { gaBox.classList.add("hidden"); gaBox.innerHTML = ""; return; }
    const u = g.ump || {};
    let ouTitle = "Pass / Neutral Total", ouSub = "Strike zone sits near league average (" + (u.avgRuns != null ? u.avgRuns.toFixed(2) : "—") + " runs/g).", ouStrong = false;
    if (u.zoneLean === "over" || (u.runsVsLg != null && u.runsVsLg >= 0.40)) {
      ouStrong = true;
      ouTitle = "Lean OVER (Hitter Zone)";
      ouSub = u.name + " averages " + (u.avgRuns != null ? u.avgRuns.toFixed(2) : "—") + " runs/g (" + sgn2(u.runsVsLg) + " vs lg)" + (u.ou && u.ou !== "—" ? " · 2026 O/U " + u.ou : "") + ".";
    } else if (u.zoneLean === "under" || (u.runsVsLg != null && u.runsVsLg <= -0.40)) {
      ouStrong = true;
      ouTitle = "Lean UNDER (Pitcher Zone)";
      ouSub = u.name + " averages " + (u.avgRuns != null ? u.avgRuns.toFixed(2) : "—") + " runs/g (" + sgn2(u.runsVsLg) + " vs lg)" + (u.ou && u.ou !== "—" ? " · 2026 O/U " + u.ou : "") + ".";
    }

    let mlTitle = "Pass / Neutral Side", mlSub = "Home win rate (" + pct(u.homeWinPct) + ") sits close to league baseline.", mlStrong = false;
    if (u.lean === "home_ml" || (u.homeVsLg != null && u.homeVsLg >= 0.045)) {
      mlStrong = true;
      mlTitle = "Umpire favors Home team (" + g.home + ")";
      mlSub = "Home clubs are " + (u.homeMl || "—") + " (" + pct(u.homeWinPct) + ") behind " + u.name + " (" + u.n + " GP).";
    } else if (u.lean === "road_ml" || (u.homeVsLg != null && u.homeVsLg <= -0.045)) {
      mlStrong = true;
      mlTitle = "Umpire favors Away team (" + g.away + ")";
      mlSub = "Home clubs are just " + (u.homeMl || "—") + " (" + pct(u.homeWinPct) + ") behind " + u.name + " (" + u.n + " GP).";
    }

    const picks = [];
    if (ouStrong) picks.push("<b>" + esc(ouTitle) + "</b>");
    if (mlStrong) picks.push("<b>" + esc(mlTitle) + "</b>");
    const verdict = picks.length
      ? "<b>Bottom-Line Umpire Read (" + esc(g.key) + "):</b> Behind Home Plate umpire " + esc(u.name) + ", the cleanest officiating angles are " + picks.join(" and ") + "."
      : "<b>Bottom-Line Umpire Read (" + esc(g.key) + "):</b> " + esc(u.name) + " grades neutral for both total runs and side win rate, so lean on Leo&rsquo;s starting-pitcher and bullpen projection.";

    gaBox.classList.remove("hidden");
    gaBox.innerHTML =
      '<div class="ga-head">' +
        '<div><div class="ga-eyebrow">Filtered Game Umpire Betting Analysis &middot; ' + esc(g.date) + ' &middot; HP: ' + esc(u.name) + '</div>' +
        '<div class="ga-title">' + esc(g.away) + ' @ ' + esc(g.home) + (g.score ? ' (' + esc(g.score) + ')' : '') + '</div></div>' +
        '<div class="ga-actions"><a class="ga-btn gold" href="' + esc(g.href) + '">Full Game Page &rarr;</a><button type="button" class="ga-btn" id="ga-clear">Clear Filter &times;</button></div>' +
      '</div>' +
      '<div class="ga-grid">' +
        '<div class="ga-play' + (ouStrong ? ' strong' : '') + '"><div class="ga-play-k">Total (O/U) Read</div><div class="ga-play-v">' + esc(ouTitle) + '</div><div class="ga-play-s">' + esc(ouSub) + '</div></div>' +
        '<div class="ga-play' + (mlStrong ? ' strong' : '') + '"><div class="ga-play-k">Moneyline Side Read</div><div class="ga-play-v">' + esc(mlTitle) + '</div><div class="ga-play-s">' + esc(mlSub) + '</div></div>' +
      '</div>' +
      '<div class="ga-verdict">' + verdict + '</div>';

    const clr = document.getElementById("ga-clear");
    if (clr) clr.addEventListener("click", () => selectGame("", false));
  }

  function selectGame(gk, scrollToPanel) {
    gameKey = gk || "";
    if (gameFltEl) gameFltEl.value = gameKey;
    if (gameKey) {
      flt = "all";
      document.querySelectorAll(".ref-pill[data-rf]").forEach(x => x.classList.toggle("active", x.dataset.rf === "all"));
      if (qEl) qEl.value = "";
    }
    renderGameAnalysis(gameKey);
    renderTable();
    if (scrollToPanel && gaBox && gameKey) gaBox.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const runBar = rv => {
    if (rv == null) return "";
    const w = Math.max(8, Math.min(100, Math.round(50 + rv * 30)));
    const col = rv >= 0.4 ? "#C9A84C" : rv <= -0.4 ? "#1A2535" : "#A79E8D";
    return '<span class="mbar"><span class="mbar-f" style="width:' + w + '%;background:' + col + '"></span></span>';
  };
  const badgeHtml = v => (v.zoneLean === "over" ? '<span class="rb over">Hitter Zone</span>' : v.zoneLean === "under" ? '<span class="rb under">Pitcher Zone</span>' : '<span class="rb neut">Neutral Zone</span>') +
    (v.lean === "home_ml" ? ' <span class="rb home">Home Lean</span>' : v.lean === "road_ml" ? ' <span class="rb road">Road Lean</span>' : "");

  function renderTable() {
    const q = (qEl ? qEl.value : "").trim().toLowerCase();
    const list = [];
    for (const row of DATA) {
      const v = row.views[mode];
      if (!v || !v.n) continue;
      if (gameKey && row.gameKey !== gameKey) continue;
      if ((flt === "over" || flt === "under") && v.zoneLean !== flt) continue;
      if ((flt === "home_ml" || flt === "road_ml") && v.lean !== flt) continue;
      if (q && !row.name.toLowerCase().includes(q)) continue;
      list.push({ row, v });
    }
    const valOf = ({ row, v }) => {
      if (sk === "name") return row.name;
      if (sk === "n") return v.n;
      if (sk === "rvslg") return v.runsVsLg ?? -99;
      if (sk === "hpct") return v.homeWinPct ?? -1;
      if (sk === "overpct") return v.overPct ?? -1;
      return v.runsVsLg ?? -99;
    };
    list.sort((a, b) => {
      const av = valOf(a), bv = valOf(b);
      if (typeof av === "string") return asc ? av.localeCompare(bv) : bv.localeCompare(av);
      return asc ? av - bv : bv - av;
    });
    tbody.innerHTML = list.map(({ row, v }) => {
      const rCls = v.runsVsLg >= 0.40 ? "pos" : v.runsVsLg <= -0.40 ? "neg" : "";
      const hCls = v.homeVsLg >= 0.045 ? "pos" : v.homeVsLg <= -0.045 ? "neg" : "";
      const gmCell = row.gameText ? '<a href="#leaderboard" data-pick-game="' + esc(row.gameKey) + '" style="color:var(--accent2);font-weight:700">' + esc(row.gameText) + '</a>' : '<span class="dim">—</span>';
      return '<tr>' +
        '<td><a href="' + esc(row.href) + '" style="color:var(--accent2);font-weight:800">' + esc(row.name) + '</a></td>' +
        '<td class="num">' + v.n + '</td>' +
        '<td class="num"><span class="' + rCls + '"><b>' + (v.avgRuns != null ? v.avgRuns.toFixed(2) : "—") + '</b> (' + sgn2(v.runsVsLg) + ')</span>' + runBar(v.runsVsLg) + '</td>' +
        '<td class="num"><span class="' + hCls + '"><b>' + esc(v.homeMl) + '</b> (' + pct(v.homeWinPct) + ')</span></td>' +
        '<td class="num hide-md">' + esc(v.ou) + (v.overPct != null ? ' (' + pct(v.overPct) + ')' : '') + '</td>' +
        '<td>' + badgeHtml(v) + '</td>' +
        '<td class="hide-sm">' + gmCell + '</td>' +
      '</tr>';
    }).join("") || '<tr><td colspan="7" style="text-align:center;padding:18px;color:var(--text-dim)">No umpires match this filter.</td></tr>';
  }
  document.addEventListener("click", e => {
    const btn = e.target.closest("[data-pick-game]");
    if (!btn) return;
    e.preventDefault();
    selectGame(btn.dataset.pickGame, true);
  });
  if (gameFltEl) gameFltEl.addEventListener("change", () => selectGame(gameFltEl.value, false));
  document.querySelectorAll(".mode-btn[data-mode]").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll(".mode-btn[data-mode]").forEach(x => x.classList.remove("active"));
    b.classList.add("active"); mode = b.dataset.mode; renderTable();
  }));
  document.querySelectorAll(".ref-pill[data-rf]").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll(".ref-pill[data-rf]").forEach(x => x.classList.remove("active"));
    b.classList.add("active"); flt = b.dataset.rf; renderTable();
  }));
  if (qEl) qEl.addEventListener("input", renderTable);
  tbl.querySelectorAll("th.sortable").forEach(th => th.addEventListener("click", () => {
    const k = th.dataset.k;
    if (sk === k) asc = !asc; else { sk = k; asc = th.dataset.dir === "asc"; }
    renderTable();
  }));
})();
</script>
</body>
</html>`;

  const outDir = path.join(ROOT, "umpires");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "index.html"), html);

  // Build individual SEO profile pages (/umpires/<slug>/index.html)
  let profileCount = 0;
  for (const r of rows) {
    const pTitle = `${r.name} MLB Umpire Trends, Run Totals & Home Win % (2024 to 2026) | Leo`;
    const pDesc = `${r.name} MLB Home Plate umpire profile (${doc.seasons}): ${r.avgRuns != null ? r.avgRuns.toFixed(2) : "—"} runs/game (${sgn2(r.runsVsLg)} vs league avg), Home ML ${r.homeMl} (${pct1(r.homeWinPct)}) across ${r.n} games.`;
    const seasonRows = Object.entries(r.bySeason).sort((a, b) => Number(b[0]) - Number(a[0])).map(([yr, sv]) => `<tr>
      <td><b>${esc(yr)}</b></td>
      <td class="num">${sv.n}</td>
      <td class="num">${sv.avg_runs != null ? sv.avg_runs.toFixed(2) : "—"} (${sgn2(sv.runs_vs_lg)})</td>
      <td class="num">${esc(sv.home_ml)} (${pct1(sv.home_win_pct)})</td>
      <td class="num">${esc(sv.over_under)}</td>
    </tr>`).join("");

    const gameRows = r.recent.slice(0, 20).map(g => {
      const tot = Number(g.as) + Number(g.hs);
      const winPill = g.hs > g.as ? '<span class="rb home">Home W</span>' : '<span class="rb road">Road W</span>';
      const ouPill = g.total_line != null
        ? (tot > g.total_line ? '<span class="rb over">Over</span>' : tot < g.total_line ? '<span class="rb under">Under</span>' : '<span class="rb neut">Push</span>')
        : "—";
      return `<tr>
        <td>${esc(g.date)}</td>
        <td><a href="${esc(mlbGameHref(g.away, g.home, g.date))}" style="color:var(--accent2);font-weight:700">${esc(g.away)} @ ${esc(g.home)}</a></td>
        <td class="num">${g.as}-${g.hs}</td>
        <td>${winPill}</td>
        <td class="num">${tot}</td>
        <td class="num">${g.total_line != null ? g.total_line : "—"}</td>
        <td>${ouPill}</td>
      </tr>`;
    }).join("");

    const otherLinks = rows.filter(x => x.slug !== r.slug).slice(0, 24).map(x =>
      `<a class="other-ref" href="${esc(x.href)}"><span>${esc(x.name)}</span><span class="dim">${x.avgRuns != null ? x.avgRuns.toFixed(2) : "—"} r/g</span></a>`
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
  <p style="font-size:.82rem;margin:0 0 8px"><a href="/umpires/" style="color:var(--accent2);font-weight:700">&larr; All MLB Umpires</a></p>
  <header class="ref-hero">
    <p class="eyebrow">MLB Home Plate Umpire Profile &middot; ${esc(doc.seasons)}</p>
    <h1>${esc(r.name)} MLB Umpire Trends</h1>
    <p class="subtitle">Scoring environment, Home Win %, and Over/Under splits across ${r.n} games behind home plate. ${zoneBadge(r.zoneLean)} ${sideBadge(r.lean)}</p>
  </header>
  <section class="spot-grid">
    <div class="spot-card navy"><span class="spot-k">Run Environment (${r.n} GP)</span><div class="spot-v">${r.avgRuns != null ? r.avgRuns.toFixed(2) : "—"} runs/g</div><div class="spot-s">${sgn2(r.runsVsLg)} vs ${lg.avg_runs} league average</div></div>
    <div class="spot-card"><span class="spot-k">Home Win %</span><div class="spot-v">${esc(r.homeMl)} (${pct1(r.homeWinPct)})</div><div class="spot-s">${r.homeVsLg != null ? ((r.homeVsLg > 0 ? "+" : "") + (r.homeVsLg * 100).toFixed(1) + "% vs lg") : ""}</div></div>
    <div class="spot-card"><span class="spot-k">2026 Over / Under</span><div class="spot-v">${esc(r.ou)}</div><div class="spot-s">${r.overPct != null ? pct1(r.overPct) + " Overs (" + uFmt(r.overU) + ")" : "Tracked on posted totals"}</div></div>
    <div class="spot-card"><span class="spot-k">Zone Classification</span><div class="spot-v">${r.zoneLean === "over" ? "Hitter Zone" : r.zoneLean === "under" ? "Pitcher Zone" : "Neutral"}</div><div class="spot-s">Threshold: &plusmn;0.40 runs/g vs league</div></div>
  </section>

  <h2 class="sec-h">Season Breakdown</h2>
  <div class="tbl-shell"><div class="tbl-scroll"><table class="ref-tbl"><thead><tr><th>Season</th><th class="num">Games</th><th class="num">Avg Runs (vs Lg)</th><th class="num">Home ML</th><th class="num">O/U</th></tr></thead><tbody>${seasonRows}</tbody></table></div></div>

  <h2 class="sec-h">Recent Home Plate Games (Graded Side &amp; O/U)</h2>
  <div class="tbl-shell"><div class="tbl-scroll"><table class="ref-tbl"><thead><tr><th>Date</th><th>Matchup</th><th class="num">Score</th><th>Winner</th><th class="num">Total</th><th class="num">Line</th><th>O/U</th></tr></thead><tbody>${gameRows}</tbody></table></div></div>

  <h2 class="sec-h">More Active MLB Umpires</h2>
  <div class="other-grid">${otherLinks}</div>
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>renderNav("/umpires/"); renderFooter();</script>
</body>
</html>`;

    const pDir = path.join(outDir, r.slug);
    fs.mkdirSync(pDir, { recursive: true });
    fs.writeFileSync(path.join(pDir, "index.html"), pHtml);
    profileCount++;
  }
  try { require("./build-officiating-feeds").build(); } catch (e) {}
  console.log(`Built 10x /umpires/ hub + ${profileCount} MLB umpire profile pages.`);
}

build();
