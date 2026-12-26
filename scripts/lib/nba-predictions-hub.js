"use strict";
const fs = require("fs");
const path = require("path");
const PKS = require("./nba-picks");
const URLS = require("./nba-urls");
const SIGNUP = require("./nba-signup-box");

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nick = n => {
  const w = String(n || "").split(" ").pop();
  return w === "Blazers" ? "Trail Blazers" : w;
};
const longDay = d => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortDay = d => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return null; } };

function slimGame(g, r) {
  const L = g.leo || {};
  const mk = g.market || {};
  const PT = g.date >= PKS.TRACK_FROM ? PKS.pickText(g) : null;
  const CB = g.date >= PKS.TRACK_FROM ? PKS.callBox(g) : null;
  return {
    game_id: String(g.game_id || ""),
    date: g.date || "",
    tip_utc: g.tip_utc || "",
    venue: g.venue || "",
    away: g.away || "",
    home: g.home || "",
    away_name: g.away_name || g.away || "",
    home_name: g.home_name || g.home || "",
    url: URLS.matchupUrl(g.away, g.home, g.away_name, g.home_name),
    completed: !!g.completed,
    as: r ? r.away_score : (g.as ?? null),
    hs: r ? r.home_score : (g.hs ?? null),
    winner_ok: r ? r.leo_winner_correct : null,
    pick_ok: !!(PT && PT.ok),
    pick_badge: PT && PT.ok ? PT.badge : "",
    pick_line: PT ? PT.line : "",
    upset: !!(CB && CB.upset),
    call_val: CB ? CB.value : "",
    call_sub: CB ? CB.sub : "",
    leo: {
      p_home: L.p_home ?? null,
      home_margin: L.home_margin ?? null,
      home_spread: L.home_spread ?? null,
      cover_prob: L.cover_prob ?? null,
      cover_side: L.cover_side || null,
      spread_diff: L.spread_diff ?? null,
      over_prob: L.over_prob ?? null,
      under_prob: L.under_prob ?? null,
      rest: L.rest || null,
      b2b: L.back_to_back || null,
      rating: L.rating || null,
      parts: L.parts || null,
      missing: L.missing || { home: [], away: [] },
      lost: L.lost || { home: 0, away: 0 },
      models: L.models ? { single: L.models.single, elo: L.models.elo, eff: L.models.eff, scoring: L.models.scoring, ensemble: L.models.ensemble } : null,
      projected: L.projected ? {
        home: L.projected.home,
        away: L.projected.away,
        total: L.projected.total,
        pace: L.projected.pace,
        home_ortg: L.projected.home_ortg,
        away_ortg: L.projected.away_ortg,
        breakdown: L.projected.breakdown || null
      } : null,
      reliability: L.reliability || null
    },
    market: {
      home_spread: mk.home_spread ?? null,
      home_ml: mk.home_ml ?? null,
      away_ml: mk.away_ml ?? null,
      total: mk.total ?? null,
      p_home: mk.p_home ?? null,
      open_spread: mk.open_market ? (mk.open_market.home_spread ?? null) : null
    }
  };
}

function renderPredictionsHub({ all, results, DATA, ORIGIN, GA_HEAD, staticNav, staticFooter, CTA }) {
  const todayET = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const defaultDate = all.includes(todayET) ? todayET : (all.find(d => d >= todayET) || all[all.length - 1]);
  const resByDate = {};
  for (const r of results || []) {
    if (!r || !r.date) continue;
    (resByDate[r.date] = resByDate[r.date] || []).push(r);
  }
  const initSlateRaw = readJson(path.join(DATA, `picks-${defaultDate}.json`)) || { games: [] };
  const initResMap = Object.fromEntries((resByDate[defaultDate] || []).map(r => [String(r.game_id), r]));
  const initGames = (initSlateRaw.games || [])
    .filter(g => g.date === defaultDate || !g.date)
    .map(g => slimGame(g, initResMap[String(g.game_id)]))
    .sort((a, b) => (b.pick_ok - a.pick_ok) || String(a.tip_utc).localeCompare(String(b.tip_utc)));

  const nightsMeta = [...all].reverse().map(d => {
    const gr = resByDate[d] || [];
    const w = gr.filter(r => r.leo_winner_correct === 1).length;
    const l = gr.filter(r => r.leo_winner_correct === 0).length;
    const pk = gr.filter(r => r.pick_result && !r.pick_replay);
    const pw = pk.filter(r => r.pick_result === "win").length;
    return { d, label: shortDay(d), full: longDay(d), g: gr.length, w, l, pw, pl: pk.length - pw };
  });

  const url = "/nba/predictions/";
  const title = "NBA Predictions & Interactive Game Analyzer, 2026-27 Season | Leo by ND Horizon";
  const desc = `Interactive NBA predictions workbench for ${longDay(defaultDate)} and every night of the 2026-27 season. Filter matchups, simulate questionable injuries live, inspect model drivers, and calculate fair odds and EV.`;

  const quickDates = [];
  const idx = all.indexOf(defaultDate);
  if (idx > 0) quickDates.push({ d: all[idx - 1], tag: "Yesterday" });
  quickDates.push({ d: defaultDate, tag: defaultDate === todayET ? "Today" : shortDay(defaultDate) });
  if (idx >= 0 && idx < all.length - 1) quickDates.push({ d: all[idx + 1], tag: "Tomorrow" });

  const archiveHtml = nightsMeta.map(m => {
    const rec = m.w + m.l > 0 ? `<span class="arch-rec">${m.w}-${m.l} SU${m.pw + m.pl > 0 ? ` · ${m.pw}-${m.pl} Picks` : ""}</span>` : `<span class="arch-rec upcoming">Upcoming</span>`;
    return `<a class="arch-tile" href="/nba/predictions/${esc(m.d)}/" data-date="${esc(m.d)}"><strong>${esc(m.label)}</strong>${rec}</a>`;
  }).join("\n");

  const ld = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "Leo NBA Interactive Predictions & Matchup Analyzer",
    applicationCategory: "SportsApplication",
    operatingSystem: "Any",
    url: ORIGIN + url,
    description: desc,
    publisher: { "@type": "Organization", "@id": `${ORIGIN}/#organization`, name: "New Dawn Horizon", alternateName: "ND Horizon", url: `${ORIGIN}/` }
  };

  const shareDir = path.join(__dirname, "../../img/share");
  const datedShare = `nba-night-${defaultDate}.png`;
  const shareImg = (() => {
    if (fs.existsSync(path.join(shareDir, datedShare))) return `/img/share/${datedShare}`;
    try {
      const files = fs.readdirSync(shareDir).filter(f => /^nba-night-\d{4}-\d{2}-\d{2}\.png$/.test(f)).sort();
      if (files.length) return `/img/share/${files[files.length - 1]}`;
    } catch (_) {}
    return "/img/share/nba-props-2026-12-20.jpg";
  })();

  return `<!DOCTYPE html>
<html lang="en">
<head>
${GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${ORIGIN}${url}">
<meta property="og:type" content="website"><meta property="og:site_name" content="New Dawn Horizon">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${ORIGIN}${url}"><meta property="og:image" content="${ORIGIN}${shareImg}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${ORIGIN}${shareImg}">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/scoreboard.css">
<style>
.nba-lab-shell{max-width:1120px;margin:0 auto;padding:18px 16px 48px}
.lab-hero{background:linear-gradient(135deg,#1A2535 0%,#24344B 100%);color:#F5F0E8;border-radius:20px;padding:22px 22px 20px;border-top:4px solid #C9A84C;box-shadow:0 10px 28px rgba(26,37,53,.14)}
.lab-hero .eyebrow{color:#E8CF86;font-size:.74rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;margin:0 0 6px}
.lab-hero h1{margin:0;font-size:clamp(1.45rem,3vw,2.1rem);color:#F5F0E8;line-height:1.18}
.lab-hero-sub{margin:8px 0 0;color:rgba(245,240,232,.84);font-size:.94rem;max-width:740px;line-height:1.5}
.date-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid rgba(255,255,255,.14)}
.date-btn{background:rgba(255,255,255,.08);color:#F5F0E8;border:1px solid rgba(255,255,255,.22);border-radius:999px;padding:7px 14px;font-size:.82rem;font-weight:700;cursor:pointer;transition:.15s}
.date-btn:hover{background:rgba(201,168,76,.22);border-color:#E8CF86}
.date-btn.active{background:#C9A84C;color:#1A2535;border-color:#C9A84C}
.date-sel{background:#121B28;color:#F5F0E8;border:1px solid rgba(201,168,76,.55);border-radius:10px;padding:7px 12px;font-size:.82rem;font-weight:700;cursor:pointer}
.date-night-link{margin-left:auto;color:#E8CF86;font-size:.82rem;font-weight:700;text-decoration:none}
.date-night-link:hover{text-decoration:underline}

.kpi-strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin:14px 0}
.kpi-card{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:12px 14px;box-shadow:var(--shadow-sm)}
.kpi-card small{display:block;font-size:.66rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--text-dim)}
.kpi-card b{display:block;font-size:1.35rem;color:var(--navy,#1A2535);margin:3px 0 2px}
.kpi-card span{font-size:.76rem;color:var(--text-dim)}

.ctrl-panel{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;padding:14px 16px;margin-bottom:14px;box-shadow:var(--shadow-sm)}
.pill-row{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:10px}
.flt-pill{background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:999px;padding:6px 13px;font-size:.8rem;font-weight:700;cursor:pointer;transition:.14s}
.flt-pill:hover{border-color:#C9A84C}
.flt-pill.active{background:#1A2535;color:#F5F0E8;border-color:#1A2535}
.ctrl-grid{display:grid;grid-template-columns:1.4fr 1fr auto;gap:10px;align-items:center}
@media(max-width:720px){.ctrl-grid{grid-template-columns:1fr}}
.ctrl-in,.ctrl-sel{width:100%;padding:9px 12px;border:1px solid var(--border);border-radius:10px;background:#fff;color:var(--text);font-size:.86rem}
.ctrl-count{font-size:.8rem;color:var(--text-dim);font-weight:700;white-space:nowrap}

.workbench-grid{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1.15fr);gap:16px;align-items:start}
@media(max-width:960px){.workbench-grid{grid-template-columns:1fr}}

.slate-list{display:grid;gap:10px}
.g-row{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;padding:13px 15px;cursor:pointer;transition:.15s;position:relative}
.g-row:hover{border-color:#C9A84C;transform:translateY(-1px);box-shadow:0 6px 18px rgba(26,37,53,.08)}
.g-row.selected{border:2px solid #1A2535;box-shadow:0 8px 22px rgba(26,37,53,.13);background:#FFFDF8}
.g-top{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;font-size:.76rem;color:var(--text-dim)}
.g-badges{display:flex;gap:5px;flex-wrap:wrap;align-items:center}
.tag{font-size:.66rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;padding:3px 8px;border-radius:999px;background:var(--bg);color:var(--text-dim)}
.tag.pick{background:#E6EFE6;color:#1F5B39}
.tag.upset{background:#FDF1DC;color:#8A5A00}
.tag.rel-low{background:#FCE8E8;color:#9B1C1C}
.tag.rel-med{background:#FEF5E1;color:#8A5A00}
.tag.rel-high{background:#E8F3EC;color:#1F5B39}
.tag.b2b{background:#E8EEF6;color:#1A2535}
.g-teams{display:grid;gap:6px}
.g-tline{display:flex;align-items:center;gap:9px}
.g-tline img{width:26px;height:26px;object-fit:contain;flex:none}
.g-tname{flex:1;font-weight:700;font-size:.94rem}
.g-tpct{font-weight:800;font-size:.96rem;color:var(--navy,#1A2535)}
.g-bar{height:6px;border-radius:999px;background:#1A2535;margin:8px 0;overflow:hidden}.g-bar i{display:block;height:100%;background:#C9A84C}
.g-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:6px}
.g-m{background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:6px 8px;text-align:center}
.g-m small{display:block;font-size:.62rem;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim)}
.g-m b{display:block;font-size:.86rem;margin-top:2px;color:var(--text)}
.g-m span{display:block;font-size:.68rem;color:var(--text-dim)}
.g-m.edge{background:#FBF5E4;border-color:#E7D8AC}
.g-final{margin-top:8px;padding:6px 10px;border-radius:8px;background:var(--bg);font-size:.8rem;font-weight:700}
.g-final .ok{color:#1F5B39}.g-final .no{color:#9B1C1C}

.analyzer{background:var(--bg-card);border:1px solid rgba(26,37,53,.18);border-radius:18px;padding:18px;box-shadow:0 10px 26px rgba(26,37,53,.09);position:sticky;top:14px}
@media(max-width:960px){.analyzer{position:static}}
.an-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;padding-bottom:12px;border-bottom:1px solid var(--border)}
.an-title{margin:0;font-size:1.15rem;color:var(--navy,#1A2535)}
.an-sub{margin:3px 0 0;font-size:.8rem;color:var(--text-dim)}
.an-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0}
.an-tab{background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:10px;padding:7px 12px;font-size:.8rem;font-weight:800;cursor:pointer}
.an-tab.active{background:#1A2535;color:#F5F0E8;border-color:#1A2535}

.sim-banner{background:#1A2535;color:#F5F0E8;border-radius:14px;padding:13px 14px;margin-bottom:12px;border-left:4px solid #C9A84C}
.sim-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:8px}
.sim-stat{background:rgba(255,255,255,.08);border-radius:10px;padding:8px;text-align:center}
.sim-stat small{display:block;font-size:.62rem;text-transform:uppercase;letter-spacing:.08em;color:#E8CF86;font-weight:800}
.sim-stat b{display:block;font-size:1.05rem;margin-top:2px;color:#fff}
.sim-stat span{display:block;font-size:.7rem;color:rgba(245,240,232,.75)}
.sim-delta{font-size:.76rem;color:#E8CF86;font-weight:700;margin-top:6px;display:flex;justify-content:space-between;align-items:center;gap:8px}
.sim-reset{background:rgba(255,255,255,.14);color:#fff;border:1px solid rgba(255,255,255,.28);border-radius:8px;padding:4px 10px;font-size:.74rem;font-weight:700;cursor:pointer}

.inj-group{margin-top:10px}
.inj-group h4{margin:0 0 6px;font-size:.76rem;text-transform:uppercase;letter-spacing:.08em;color:var(--text-dim)}
.inj-row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 9px;border:1px solid var(--border);border-radius:10px;margin-bottom:6px;background:#fff}
.inj-who{min-width:0}
.inj-who b{display:block;font-size:.86rem}
.inj-who small{display:block;font-size:.72rem;color:var(--text-dim)}
.tri-tog{display:inline-flex;border:1px solid var(--border);border-radius:8px;overflow:hidden;flex:none}
.tri-tog button{border:0;background:var(--bg);color:var(--text-dim);padding:5px 9px;font-size:.72rem;font-weight:800;cursor:pointer}
.tri-tog button.on-play{background:#1F5B39;color:#fff}
.tri-tog button.on-mod{background:#1A2535;color:#F5F0E8}
.tri-tog button.on-out{background:#9B1C1C;color:#fff}

.drv-row{display:grid;grid-template-columns:118px 1fr 48px;gap:8px;align-items:center;margin-bottom:8px;font-size:.8rem}
.drv-track{height:12px;background:var(--bg);border-radius:999px;position:relative;overflow:hidden;border:1px solid var(--border)}
.drv-mid{position:absolute;left:50%;top:0;bottom:0;width:1px;background:rgba(26,37,53,.35)}
.drv-fill{position:absolute;top:1px;bottom:1px;border-radius:999px}
.drv-val{text-align:right;font-weight:800;font-variant-numeric:tabular-nums}

.mod-tbl{width:100%;border-collapse:collapse;font-size:.84rem;margin-top:6px}
.mod-tbl th,.mod-tbl td{padding:8px 6px;border-bottom:1px solid var(--border);text-align:left}
.mod-tbl th.num,.mod-tbl td.num{text-align:right;font-variant-numeric:tabular-nums}
.mod-tbl th{font-size:.7rem;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim)}

.ev-box{display:grid;gap:10px}
.ev-modes{display:flex;gap:6px;flex-wrap:wrap}
.ev-mbtn{background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:6px 11px;font-size:.78rem;font-weight:700;cursor:pointer}
.ev-mbtn.active{background:#C9A84C;color:#1A2535;border-color:#C9A84C}
.ev-inputs{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.ev-inputs label{display:block;font-size:.72rem;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim);margin-bottom:4px}
.ev-inputs input{width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:10px;font-size:.94rem;font-weight:700}
.ev-out{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.ev-cell{background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:9px 10px}
.ev-cell small{display:block;font-size:.66rem;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim);font-weight:800}
.ev-cell b{display:block;font-size:1.05rem;margin-top:2px}
.ev-cell b.pos{color:#1F5B39}.ev-cell b.neg{color:#9B1C1C}

.an-links{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px solid var(--border);font-size:.82rem;font-weight:800}
.an-links a{text-decoration:none;color:var(--navy,#1A2535)}
.an-links a:hover{text-decoration:underline}

.arch-sec{margin-top:28px;background:var(--bg-card);border:1px solid var(--border);border-radius:18px;padding:18px}
.arch-sec h2{margin:0 0 4px;font-size:1.1rem}
.arch-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(175px,1fr));gap:8px;margin-top:12px}
.arch-tile{display:flex;flex-direction:column;gap:3px;padding:10px 12px;border:1px solid var(--border);border-radius:12px;text-decoration:none;color:var(--text);background:#fff;transition:.14s}
.arch-tile:hover{border-color:#C9A84C;background:#FFFDF8}
.arch-tile strong{font-size:.86rem}
.arch-rec{font-size:.74rem;color:var(--text-dim);font-weight:700}
.arch-rec.upcoming{color:#8A6816}
${CTA.CSS}
</style>
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>
</head>
<body>
${staticNav("nba")}
<main class="nba-lab-shell">
  <section class="lab-hero">
    <p class="eyebrow">NBA · Interactive Predictions &amp; Analysis Workbench</p>
    <h1>NBA Predictions &amp; Matchup Analyzer</h1>
    <p class="lab-hero-sub">Filter tonight's slate, toggle Questionable or Out players to simulate how injuries move Leo's spread and win probability in real time, inspect model drivers, and test fair odds against your own number.</p>
    <div class="date-bar">
      ${quickDates.map(q => `<button type="button" class="date-btn${q.d === defaultDate ? " active" : ""}" data-date="${esc(q.d)}">${esc(q.tag)}</button>`).join("")}
      <select id="nba-date-sel" class="date-sel" aria-label="Choose slate date">
        ${nightsMeta.map(m => `<option value="${esc(m.d)}"${m.d === defaultDate ? " selected" : ""}>${esc(m.label)}${m.w + m.l > 0 ? ` (${m.w}-${m.l})` : ""}</option>`).join("")}
      </select>
      <a id="nba-night-link" class="date-night-link" href="/nba/predictions/${esc(defaultDate)}/">Open full ${esc(shortDay(defaultDate))} page &rarr;</a>
    </div>
  </section>

  <section class="kpi-strip" id="nba-kpis"></section>

  <section class="ctrl-panel">
    <div class="pill-row" id="nba-flt-pills">
      <button type="button" class="flt-pill active" data-flt="all">All Games</button>
      <button type="button" class="flt-pill" data-flt="picks">Leo Picks</button>
      <button type="button" class="flt-pill" data-flt="spread_edge">Spread Edges (2+ pts)</button>
      <button type="button" class="flt-pill" data-flt="upsets">Upset Alerts (Dog &gt;50%)</button>
      <button type="button" class="flt-pill" data-flt="b2b">B2B / Fatigue Spots</button>
      <button type="button" class="flt-pill" data-flt="injuries">Injury Watch</button>
    </div>
    <div class="ctrl-grid">
      <input type="search" id="nba-q" class="ctrl-in" placeholder="Search team or injured player (e.g. Lakers, Anthony Davis)...">
      <select id="nba-sort" class="ctrl-sel" aria-label="Sort games">
        <option value="default">Sort: Picks first, then tip time</option>
        <option value="winp">Sort: Highest Leo win %</option>
        <option value="spread_edge">Sort: Biggest spread edge vs market</option>
        <option value="total_edge">Sort: Biggest total gap vs market</option>
        <option value="pace">Sort: Highest projected total</option>
        <option value="inj">Sort: Most injury impact</option>
      </select>
      <span class="ctrl-count" id="nba-count"></span>
    </div>
  </section>

  <section class="workbench-grid">
    <div class="slate-list" id="nba-slate-list"></div>
    <aside class="analyzer" id="nba-analyzer" aria-live="polite"></aside>
  </section>

  <div style="margin-top:20px">${SIGNUP.box("night")}</div>

  <section class="arch-sec" id="archive">
    <h2>Every NBA Night, 2026-27 Season (${nightsMeta.length} slates)</h2>
    <p class="small" style="color:var(--text-dim);margin:0">Click any date to open its permanent recap page, or use the date picker at the top to load that slate into the interactive analyzer above.</p>
    <p class="small" style="margin:8px 0 0"><a href="/nba/scoreboard/">Tonight's NBA card</a> &middot; <a href="/nba/tools/player-props/">NBA player props</a> &middot; <a href="/nba/matchups/">All NBA matchups</a> &middot; <a href="/nba/referees/">NBA referees</a> &middot; <a href="/nba/results/">Leo's NBA record</a></p>
    <div class="arch-grid">
${archiveHtml}
    </div>
  </section>

  <p class="data-note" style="margin-top:18px">Leo's win probabilities, spreads, and totals come from team ratings, rest, travel, and injury reports frozen before tip. Market lines are shown for comparison only and are never model inputs. Analysis only, not betting advice. 21+. If gambling stops being fun, call 1-800-MY-RESET.</p>
</main>
${staticFooter()}
<script src="/js/app.js"></script>
<script>renderNav("/nba/predictions/"); renderFooter();</script>
<script type="application/json" id="nba-init-data">${JSON.stringify({ defaultDate, games: initGames }).replace(/</g, "\\u003c")}</script>
<script>
(function(){
  var INIT = JSON.parse(document.getElementById("nba-init-data").textContent || "{}");
  var SIGMA = 13.82;
  var LOST_COEF = -0.1983;
  var slateCache = {};
  slateCache[INIT.defaultDate] = INIT.games || [];
  var resultsCache = null;

  var state = {
    date: INIT.defaultDate,
    games: INIT.games || [],
    flt: "all",
    q: "",
    sort: "default",
    selectedId: (INIT.games && INIT.games[0]) ? INIT.games[0].game_id : null,
    tab: "sim",
    simOverrides: {},
    evMode: "ml_home",
    evOdds: "",
    evStake: 100
  };

  function escH(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
  function nickOf(n){ var w = String(n || "").split(" ").pop(); return w === "Blazers" ? "Trail Blazers" : w; }
  function logoUrl(t){ return "https://a.espncdn.com/i/teamlogos/nba/500/" + String(t || "").toLowerCase() + ".png"; }
  function fmtTip(iso){
    if(!iso) return "";
    try { return new Date(iso).toLocaleTimeString("en-US", { hour:"numeric", minute:"2-digit", timeZone:"America/New_York" }) + " ET"; } catch(e){ return ""; }
  }
  function fmtAm(v){
    if(v == null || !isFinite(v)) return "n/a";
    v = Math.round(v);
    return v > 0 ? "+" + v : String(v);
  }
  function probToAm(p){
    if(p == null || p <= 0.005 || p >= 0.995) return "n/a";
    return p >= 0.5 ? fmtAm(-Math.round((p / (1 - p)) * 100)) : fmtAm(Math.round(((1 - p) / p) * 100));
  }
  function amToProb(am){
    if(!isFinite(am) || am === 0) return null;
    return am > 0 ? 100 / (am + 100) : Math.abs(am) / (Math.abs(am) + 100);
  }
  function amToDec(am){
    return am > 0 ? 1 + am / 100 : 1 + 100 / Math.abs(am);
  }
  function normCdf(z){
    var t = 1 / (1 + 0.2316419 * Math.abs(z));
    var d = 0.3989422804014327 * Math.exp(-z * z / 2);
    var p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return z >= 0 ? 1 - p : p;
  }
  function fmtSpread(homeMargin, awayName, homeName){
    if(homeMargin == null) return "n/a";
    var favHome = homeMargin >= 0;
    var val = Math.abs(homeMargin).toFixed(1);
    if(Math.abs(homeMargin) < 0.05) return "Even";
    return (favHome ? nickOf(homeName) : nickOf(awayName)) + " -" + val;
  }
  function fmtMktSpread(homeSpread, awayName, homeName){
    if(homeSpread == null) return "n/a";
    if(Math.abs(homeSpread) < 0.05) return "Even";
    return (homeSpread < 0 ? nickOf(homeName) : nickOf(awayName)) + " -" + Math.abs(homeSpread).toFixed(1);
  }
  function spreadGap(g){
    if(g.leo.home_margin == null || g.market.home_spread == null) return 0;
    return Math.abs(g.leo.home_margin + g.market.home_spread);
  }
  function totalGap(g){
    if(!g.leo.projected || g.leo.projected.total == null || g.market.total == null) return 0;
    return Math.abs(g.leo.projected.total - g.market.total);
  }
  function isUpset(g){
    if(g.leo.p_home == null || g.market.home_spread == null) return false;
    return (g.leo.p_home > 0.5 && g.market.home_spread >= 1.5) || (g.leo.p_home < 0.5 && g.market.home_spread <= -1.5);
  }
  function hasB2b(g){
    return !!(g.leo.b2b && (g.leo.b2b.home || g.leo.b2b.away));
  }
  function injImpact(g){
    return (g.leo.lost ? ((g.leo.lost.home || 0) + (g.leo.lost.away || 0)) : 0);
  }

  function simForGame(g){
    var ov = state.simOverrides[g.game_id] || {};
    var baseMargin = g.leo.home_margin != null ? g.leo.home_margin : 0;
    var deltaLostD = 0;
    var changedCount = 0;
    ["home", "away"].forEach(function(side){
      var list = (g.leo.missing && g.leo.missing[side]) || [];
      list.forEach(function(p){
        var key = side + ":" + (p.id || p.name);
        if(ov[key] != null){
          var newW = ov[key];
          var oldW = p.weight != null ? p.weight : 1;
          var dLost = (newW - oldW) * (p.value || 0);
          deltaLostD += (side === "home" ? dLost : -dLost);
          if(Math.abs(newW - oldW) > 0.001) changedCount++;
        }
      });
    });
    var deltaMargin = deltaLostD * LOST_COEF;
    var adjMargin = baseMargin + deltaMargin;
    var adjPHome = changedCount ? normCdf(adjMargin / SIGMA) : (g.leo.p_home != null ? g.leo.p_home : normCdf(adjMargin / SIGMA));
    var adjCoverHome = g.market.home_spread != null ? normCdf((adjMargin + g.market.home_spread) / SIGMA) : null;
    return {
      changedCount: changedCount,
      deltaMargin: deltaMargin,
      margin: adjMargin,
      pHome: adjPHome,
      pAway: 1 - adjPHome,
      coverHome: adjCoverHome,
      coverAway: adjCoverHome != null ? 1 - adjCoverHome : null
    };
  }

  function renderKpis(){
    var gs = state.games;
    var picks = gs.filter(function(g){ return g.pick_ok; }).length;
    var graded = gs.filter(function(g){ return g.winner_ok === 0 || g.winner_ok === 1; });
    var won = graded.filter(function(g){ return g.winner_ok === 1; }).length;
    var topSpread = gs.slice().sort(function(a,b){ return spreadGap(b) - spreadGap(a); })[0];
    var topTotal = gs.slice().sort(function(a,b){ return totalGap(b) - totalGap(a); })[0];
    var lowRel = gs.filter(function(g){ return g.leo.reliability && g.leo.reliability.level !== "High"; }).length;
    var cards = [
      { l: "Slate", b: gs.length + " games", s: state.date },
      graded.length
        ? { l: "Graded Winners", b: won + "-" + (graded.length - won), s: Math.round(won / graded.length * 100) + "% straight up" }
        : { l: "Leo Picks", b: String(picks), s: picks ? "Qualified ML calls" : "No qualified ML call" },
      topSpread && spreadGap(topSpread) > 0
        ? { l: "Biggest Spread Gap", b: "+" + spreadGap(topSpread).toFixed(1) + " pts", s: nickOf(topSpread.away_name) + " at " + nickOf(topSpread.home_name) }
        : { l: "Biggest Spread Gap", b: "n/a", s: "Waiting on market lines" },
      topTotal && totalGap(topTotal) > 0
        ? { l: "Biggest Total Gap", b: "+" + totalGap(topTotal).toFixed(1) + " pts", s: nickOf(topTotal.away_name) + " at " + nickOf(topTotal.home_name) }
        : { l: "Injury Watch", b: lowRel + " games", s: "Med/Low reliability" }
    ];
    document.getElementById("nba-kpis").innerHTML = cards.map(function(c){
      return '<div class="kpi-card"><small>' + escH(c.l) + '</small><b>' + escH(c.b) + '</b><span>' + escH(c.s) + '</span></div>';
    }).join("");
  }

  function filteredGames(){
    var q = state.q.trim().toLowerCase();
    var list = state.games.filter(function(g){
      if(state.flt === "picks" && !g.pick_ok) return false;
      if(state.flt === "spread_edge" && spreadGap(g) < 2) return false;
      if(state.flt === "upsets" && !isUpset(g)) return false;
      if(state.flt === "b2b" && !hasB2b(g)) return false;
      if(state.flt === "injuries" && !(g.leo.reliability && g.leo.reliability.level !== "High")) return false;
      if(q){
        var hay = [g.away, g.home, g.away_name, g.home_name]
          .concat(((g.leo.missing && g.leo.missing.away) || []).map(function(p){ return p.name; }))
          .concat(((g.leo.missing && g.leo.missing.home) || []).map(function(p){ return p.name; }))
          .join(" ").toLowerCase();
        if(hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    list.sort(function(a, b){
      if(state.sort === "winp"){
        var pa = Math.max(a.leo.p_home || 0.5, 1 - (a.leo.p_home || 0.5));
        var pb = Math.max(b.leo.p_home || 0.5, 1 - (b.leo.p_home || 0.5));
        return pb - pa;
      }
      if(state.sort === "spread_edge") return spreadGap(b) - spreadGap(a);
      if(state.sort === "total_edge") return totalGap(b) - totalGap(a);
      if(state.sort === "pace") return ((b.leo.projected && b.leo.projected.total) || 0) - ((a.leo.projected && a.leo.projected.total) || 0);
      if(state.sort === "inj") return injImpact(b) - injImpact(a);
      return (b.pick_ok - a.pick_ok) || String(a.tip_utc).localeCompare(String(b.tip_utc));
    });
    return list;
  }

  function renderList(){
    var list = filteredGames();
    document.getElementById("nba-count").textContent = "Showing " + list.length + " of " + state.games.length + " games";
    var wrap = document.getElementById("nba-slate-list");
    if(!list.length){
      wrap.innerHTML = '<div class="card" style="text-align:center;padding:24px;color:var(--text-dim)">No games match your current filter. Try switching filters or dates.</div>';
      return;
    }
    if(!list.some(function(g){ return g.game_id === state.selectedId; })){
      state.selectedId = list[0].game_id;
    }
    wrap.innerHTML = list.map(function(g){
      var sim = simForGame(g);
      var pa = Math.round(sim.pAway * 100), ph = Math.round(sim.pHome * 100);
      var sGap = g.market.home_spread != null ? (sim.margin + g.market.home_spread) : null;
      var rel = g.leo.reliability && g.leo.reliability.level;
      var badges = [];
      if(g.pick_ok) badges.push('<span class="tag pick">' + escH(g.pick_badge) + '</span>');
      else if(isUpset(g)) badges.push('<span class="tag upset">Upset Alert</span>');
      if(hasB2b(g)) badges.push('<span class="tag b2b">B2B</span>');
      if(rel) badges.push('<span class="tag rel-' + escH(rel.toLowerCase()) + '">' + escH(rel) + ' Rel</span>');
      if(sim.changedCount) badges.push('<span class="tag upset">Sim Active</span>');
      var finHtml = "";
      if((g.completed || g.winner_ok != null) && g.as != null && g.hs != null){
        finHtml = '<div class="g-final">Final: ' + escH(nickOf(g.away_name)) + ' ' + g.as + ', ' + escH(nickOf(g.home_name)) + ' ' + g.hs + (g.winner_ok === 1 ? ' · <span class="ok">Leo Right</span>' : g.winner_ok === 0 ? ' · <span class="no">Leo Missed</span>' : '') + '</div>';
      }
      return '<article class="g-row' + (g.game_id === state.selectedId ? ' selected' : '') + '" data-gid="' + escH(g.game_id) + '">'
        + '<div class="g-top"><span>' + escH(fmtTip(g.tip_utc) || g.date) + '</span><span class="g-badges">' + badges.join("") + '</span></div>'
        + '<div class="g-teams">'
        + '<div class="g-tline"><img src="' + logoUrl(g.away) + '" alt="" width="26" height="26" loading="lazy"><span class="g-tname">' + escH(g.away_name) + '</span><span class="g-tpct">' + pa + '%</span></div>'
        + '<div class="g-tline"><img src="' + logoUrl(g.home) + '" alt="" width="26" height="26" loading="lazy"><span class="g-tname">' + escH(g.home_name) + '</span><span class="g-tpct">' + ph + '%</span></div>'
        + '</div>'
        + '<div class="g-bar"><i style="width:' + Math.max(4, Math.min(96, pa)) + '%"></i></div>'
        + '<div class="g-metrics">'
        + '<div class="g-m' + (sGap != null && Math.abs(sGap) >= 2 ? ' edge' : '') + '"><small>Leo Spread</small><b>' + escH(fmtSpread(sim.margin, g.away_name, g.home_name)) + '</b><span>Mkt ' + escH(fmtMktSpread(g.market.home_spread, g.away_name, g.home_name)) + '</span></div>'
        + '<div class="g-m"><small>Leo Total</small><b>' + (g.leo.projected && g.leo.projected.total != null ? escH(g.leo.projected.total) : 'n/a') + '</b><span>Mkt ' + (g.market.total != null ? escH(g.market.total) : 'n/a') + '</span></div>'
        + '<div class="g-m"><small>Spread Edge</small><b>' + (sGap != null ? (Math.abs(sGap).toFixed(1) + ' pts') : 'n/a') + '</b><span>' + (sGap != null ? ('Lean ' + escH(sGap >= 0 ? nickOf(g.home_name) : nickOf(g.away_name))) : 'Click to analyze') + '</span></div>'
        + '</div>'
        + finHtml
        + '</article>';
    }).join("");
  }

  function renderAnalyzer(){
    var el = document.getElementById("nba-analyzer");
    var g = state.games.find(function(x){ return x.game_id === state.selectedId; }) || state.games[0];
    if(!g){
      el.innerHTML = '<p style="color:var(--text-dim);margin:0">Select a game on the left to launch the interactive analyzer.</p>';
      return;
    }
    var sim = simForGame(g);
    var awayN = nickOf(g.away_name), homeN = nickOf(g.home_name);
    var tabs = [
      { id: "sim", label: "What-If Injury Sim" },
      { id: "drivers", label: "Model Drivers" },
      { id: "models", label: "4-Model Consensus" },
      { id: "ev", label: "Odds & EV Calc" }
    ];
    var tabHtml = "";

    if(state.tab === "sim"){
      var ov = state.simOverrides[g.game_id] || {};
      var renderTeamInj = function(side, teamName){
        var list = (g.leo.missing && g.leo.missing[side]) || [];
        if(!list.length) return '<div class="inj-group"><h4>' + escH(teamName) + ' Injury Report</h4><p class="small" style="color:var(--text-dim);margin:0">No rotation regulars listed out or questionable.</p></div>';
        return '<div class="inj-group"><h4>' + escH(teamName) + ' (' + list.length + ' listed)</h4>' + list.map(function(p){
          var key = side + ":" + (p.id || p.name);
          var cur = ov[key] != null ? ov[key] : "mod";
          var stLab = p.official_status || p.status || "listed";
          var ptsSwing = ((p.value || 0) * Math.abs(LOST_COEF)).toFixed(1);
          return '<div class="inj-row">'
            + '<div class="inj-who"><b>' + escH(p.name) + ' <span style="font-weight:600;color:var(--text-dim);font-size:.76rem">(' + escH(stLab) + ')</span></b>'
            + '<small>' + (p.mpg ? Number(p.mpg).toFixed(1) + ' mpg · ' : '') + 'Impact ~' + ptsSwing + ' pts' + (p.detail ? ' · ' + escH(p.detail) : '') + '</small></div>'
            + '<div class="tri-tog">'
            + '<button type="button" data-simkey="' + escH(key) + '" data-simval="0" class="' + (cur === 0 ? 'on-play' : '') + '">Plays</button>'
            + '<button type="button" data-simkey="' + escH(key) + '" data-simval="mod" class="' + (cur === 'mod' ? 'on-mod' : '') + '">Model</button>'
            + '<button type="button" data-simkey="' + escH(key) + '" data-simval="1" class="' + (cur === 1 ? 'on-out' : '') + '">Out</button>'
            + '</div></div>';
        }).join("") + '</div>';
      };
      var sEdge = g.market.home_spread != null ? (sim.margin + g.market.home_spread) : null;
      tabHtml = '<div class="sim-banner">'
        + '<div style="font-size:.74rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#E8CF86">Live What-If Output</div>'
        + '<div class="sim-grid">'
        + '<div class="sim-stat"><small>Leo Spread</small><b>' + escH(fmtSpread(sim.margin, g.away_name, g.home_name)) + '</b><span>Mkt ' + escH(fmtMktSpread(g.market.home_spread, g.away_name, g.home_name)) + '</span></div>'
        + '<div class="sim-stat"><small>Win Prob</small><b>' + Math.round(sim.pAway * 100) + '% / ' + Math.round(sim.pHome * 100) + '%</b><span>' + escH(awayN) + ' / ' + escH(homeN) + '</span></div>'
        + '<div class="sim-stat"><small>Fair ML (' + escH(sim.pHome >= 0.5 ? homeN : awayN) + ')</small><b>' + escH(probToAm(Math.max(sim.pHome, sim.pAway))) + '</b><span>' + (sEdge != null ? ('Edge ' + Math.abs(sEdge).toFixed(1) + ' pts') : 'No market line') + '</span></div>'
        + '</div>'
        + (sim.changedCount ? '<div class="sim-delta"><span>Simulated shift: ' + (sim.deltaMargin >= 0 ? '+' : '') + sim.deltaMargin.toFixed(1) + ' pts toward ' + escH(homeN) + ' (' + sim.changedCount + ' toggle' + (sim.changedCount > 1 ? 's' : '') + ')</span><button type="button" class="sim-reset" id="nba-sim-reset">Reset</button></div>' : '<div class="sim-delta"><span style="color:rgba(245,240,232,.75)">Toggle any player below between Plays and Out to recalculate Leo&rsquo;s spread and win % instantly.</span></div>')
        + '</div>'
        + renderTeamInj("away", g.away_name)
        + renderTeamInj("home", g.home_name);
    } else if(state.tab === "drivers"){
      var parts = g.leo.parts || {};
      var items = [
        ["Team Ratings", parts.ratings],
        ["Home Court", parts.home_court],
        ["Missing Players", parts.missing_players],
        ["Active Lineup", parts.active_lineup],
        ["Back-to-Back", parts.back_to_back],
        ["Rest Advantage", parts.rest],
        ["Workload (4-day)", parts.workload],
        ["Travel / Jet Lag", parts.jet_lag],
        ["Rebounding (ORB%)", parts.rebounding],
        ["Free-Throw Rate", parts.free_throws]
      ].filter(function(x){ return x[1] != null; });
      var maxAbs = Math.max(3, Math.max.apply(null, items.map(function(x){ return Math.abs(x[1]); }).concat([1])));
      tabHtml = '<p class="small" style="color:var(--text-dim);margin:0 0 10px">Positive gold bars favor <strong>' + escH(homeN) + '</strong> (home). Negative navy bars favor <strong>' + escH(awayN) + '</strong> (away). Values are points of projected margin.</p>'
        + items.map(function(x){
          var v = Number(x[1]) || 0;
          var w = Math.min(48, Math.abs(v) / maxAbs * 48);
          var left = v >= 0 ? 50 : (50 - w);
          var bg = v >= 0 ? "#C9A84C" : "#1A2535";
          return '<div class="drv-row"><span>' + escH(x[0]) + '</span><div class="drv-track"><div class="drv-mid"></div><div class="drv-fill" style="left:' + left.toFixed(1) + '%;width:' + w.toFixed(1) + '%;background:' + bg + '"></div></div><span class="drv-val">' + (v > 0 ? '+' : '') + v.toFixed(1) + '</span></div>';
        }).join("")
        + (g.leo.rest ? '<p class="small" style="margin:10px 0 0;color:var(--text-dim)"><strong>Rest days:</strong> ' + escH(awayN) + ' ' + g.leo.rest.away + 'd' + (g.leo.b2b && g.leo.b2b.away ? ' (B2B)' : '') + ' · ' + escH(homeN) + ' ' + g.leo.rest.home + 'd' + (g.leo.b2b && g.leo.b2b.home ? ' (B2B)' : '') + '</p>' : '');
    } else if(state.tab === "models"){
      var ms = g.leo.models || {};
      var rows = [
        ["Leo Primary", ms.single || { home_margin: g.leo.home_margin, p_home: g.leo.p_home }],
        ["Elo Ratings", ms.elo],
        ["Team Efficiency", ms.eff],
        ["Points-First Scoring", ms.scoring],
        ["Ensemble Average", ms.ensemble]
      ].filter(function(r){ return r[1] && r[1].p_home != null; });
      var proj = g.leo.projected;
      tabHtml = '<table class="mod-tbl"><thead><tr><th>Model</th><th class="num">Spread</th><th class="num">' + escH(awayN) + '</th><th class="num">' + escH(homeN) + '</th></tr></thead><tbody>'
        + rows.map(function(r){
          var m = r[1], ph = Math.round(m.p_home * 100);
          return '<tr><td><strong>' + escH(r[0]) + '</strong></td><td class="num">' + escH(fmtSpread(m.home_margin, g.away_name, g.home_name)) + '</td><td class="num">' + (100 - ph) + '%</td><td class="num">' + ph + '%</td></tr>';
        }).join("")
        + '</tbody></table>'
        + (proj ? '<div style="margin-top:12px;padding:12px;border-radius:12px;background:var(--bg);border:1px solid var(--border)">'
          + '<div style="font-size:.72rem;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:var(--text-dim);margin-bottom:6px">Projected Score &amp; Pace</div>'
          + '<div style="display:flex;justify-content:space-between;font-weight:800;font-size:1rem"><span>' + escH(awayN) + ' ' + proj.away + ' - ' + escH(homeN) + ' ' + proj.home + '</span><span>Total ' + proj.total + ' (Pace ' + proj.pace + ')</span></div>'
          + (proj.home_ortg ? '<div class="small" style="color:var(--text-dim);margin-top:4px">Projected ORtg: ' + escH(awayN) + ' ' + proj.away_ortg + ' · ' + escH(homeN) + ' ' + proj.home_ortg + (g.market.total != null ? ' · Market Total ' + g.market.total : '') + '</div>' : '')
          + '</div>' : '');
    } else if(state.tab === "ev"){
      var opts = [
        { id: "ml_home", label: homeN + " ML", prob: sim.pHome, defOdds: g.market.home_ml != null ? g.market.home_ml : -110 },
        { id: "ml_away", label: awayN + " ML", prob: sim.pAway, defOdds: g.market.away_ml != null ? g.market.away_ml : -110 },
        { id: "spr_home", label: homeN + " Spread", prob: sim.coverHome != null ? sim.coverHome : 0.5, defOdds: -110 },
        { id: "spr_away", label: awayN + " Spread", prob: sim.coverAway != null ? sim.coverAway : 0.5, defOdds: -110 },
        { id: "tot_over", label: "Over " + (g.market.total != null ? g.market.total : ""), prob: g.leo.over_prob != null ? g.leo.over_prob : 0.5, defOdds: -110 },
        { id: "tot_under", label: "Under " + (g.market.total != null ? g.market.total : ""), prob: g.leo.under_prob != null ? g.leo.under_prob : 0.5, defOdds: -110 }
      ];
      var curOpt = opts.find(function(o){ return o.id === state.evMode; }) || opts[0];
      var oddsVal = state.evOdds !== "" ? Number(state.evOdds) : curOpt.defOdds;
      var stake = Math.max(1, Number(state.evStake) || 100);
      tabHtml = '<div class="ev-box">'
        + '<div class="ev-modes">' + opts.map(function(o){ return '<button type="button" class="ev-mbtn' + (o.id === curOpt.id ? ' active' : '') + '" data-evmode="' + escH(o.id) + '" data-defodds="' + escH(o.defOdds) + '">' + escH(o.label) + '</button>'; }).join("") + '</div>'
        + '<div class="ev-inputs">'
        + '<div><label for="ev-odds-in">Your American Odds</label><input type="number" id="ev-odds-in" value="' + escH(oddsVal) + '" step="5"></div>'
        + '<div><label for="ev-stake-in">Stake ($)</label><input type="number" id="ev-stake-in" value="' + escH(stake) + '" min="1" step="10"></div>'
        + '</div>'
        + '<div id="ev-out-wrap">' + buildEvOutHtml(curOpt.prob, oddsVal, stake, sim.changedCount) + '</div>'
        + '</div>';
    }

    el.innerHTML = '<div class="an-head">'
      + '<div><h2 class="an-title">' + escH(g.away_name) + ' at ' + escH(g.home_name) + '</h2>'
      + '<p class="an-sub">' + escH(fmtTip(g.tip_utc) || g.date) + (g.venue ? ' · ' + escH(g.venue) : '') + (g.leo.reliability ? ' · ' + escH(g.leo.reliability.level) + ' reliability' + (g.leo.reliability.reason ? ' (' + escH(g.leo.reliability.reason) + ')' : '') : '') + '</p></div>'
      + '</div>'
      + '<div class="an-tabs">' + tabs.map(function(t){ return '<button type="button" class="an-tab' + (state.tab === t.id ? ' active' : '') + '" data-tab="' + t.id + '">' + escH(t.label) + '</button>'; }).join("") + '</div>'
      + tabHtml
      + '<div class="an-links"><a href="' + escH(g.url) + '">Full Matchup Preview &rarr;</a><a href="/nba/predictions/' + escH(state.date) + '/">Full ' + escH(state.date) + ' Slate &rarr;</a><a href="/nba/tools/player-props/">NBA Player Props &rarr;</a></div>';
  }

  function buildEvOutHtml(prob, oddsVal, stake, simActive){
    var imp = amToProb(oddsVal);
    var edgePts = imp != null ? ((prob - imp) * 100) : null;
    var dec = isFinite(oddsVal) && oddsVal !== 0 ? amToDec(oddsVal) : null;
    var evDollar = dec != null ? (stake * (prob * (dec - 1) - (1 - prob))) : null;
    var winPay = dec != null ? (stake * dec) : null;
    return '<div class="ev-out">'
      + '<div class="ev-cell"><small>Leo Probability' + (simActive ? ' (Sim)' : '') + '</small><b>' + (prob * 100).toFixed(1) + '%</b></div>'
      + '<div class="ev-cell"><small>Leo Fair Odds</small><b>' + escH(probToAm(prob)) + '</b></div>'
      + '<div class="ev-cell"><small>Edge vs Your Price</small><b class="' + (edgePts != null ? (edgePts >= 0 ? 'pos' : 'neg') : '') + '">' + (edgePts != null ? ((edgePts >= 0 ? '+' : '') + edgePts.toFixed(1) + ' pts') : 'n/a') + '</b></div>'
      + '<div class="ev-cell"><small>Expected Value</small><b class="' + (evDollar != null ? (evDollar >= 0 ? 'pos' : 'neg') : '') + '">' + (evDollar != null ? ((evDollar >= 0 ? '+$' : '-$') + Math.abs(evDollar).toFixed(2)) : 'n/a') + '</b></div>'
      + '</div>'
      + (winPay != null ? '<p class="small" style="margin:8px 0 0;color:var(--text-dim)">Implied break-even: <strong>' + (imp * 100).toFixed(1) + '%</strong> · Total return on win: <strong>$' + winPay.toFixed(2) + '</strong></p>' : '');
  }

  function updateEvInPlace(){
    var wrap = document.getElementById("ev-out-wrap");
    var g = state.games.find(function(x){ return x.game_id === state.selectedId; });
    if(!wrap || !g) return;
    var sim = simForGame(g);
    var probMap = {
      ml_home: sim.pHome, ml_away: sim.pAway,
      spr_home: sim.coverHome != null ? sim.coverHome : 0.5,
      spr_away: sim.coverAway != null ? sim.coverAway : 0.5,
      tot_over: g.leo.over_prob != null ? g.leo.over_prob : 0.5,
      tot_under: g.leo.under_prob != null ? g.leo.under_prob : 0.5
    };
    var prob = probMap[state.evMode] != null ? probMap[state.evMode] : 0.5;
    var oddsVal = Number(state.evOdds);
    var stake = Math.max(1, Number(state.evStake) || 100);
    wrap.innerHTML = buildEvOutHtml(prob, oddsVal, stake, sim.changedCount);
  }

  function renderAll(){
    renderKpis();
    renderList();
    renderAnalyzer();
  }

  function normalizeFetchedGame(g, resMap){
    var r = resMap[String(g.game_id)];
    var L = g.leo || {};
    var mk = g.market || {};
    var pk = L.pick && L.pick.ok ? L.pick : null;
    var slugify = function(s){ return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); };
    var pair = [slugify(nickOf(g.away_name || g.away)), slugify(nickOf(g.home_name || g.home))].sort().join("-vs-");
    return {
      game_id: String(g.game_id || ""),
      date: g.date || state.date,
      tip_utc: g.tip_utc || "",
      venue: g.venue || "",
      away: g.away || "",
      home: g.home || "",
      away_name: g.away_name || g.away || "",
      home_name: g.home_name || g.home || "",
      url: "/nba/matchups/" + pair + "/",
      completed: !!g.completed,
      as: r ? r.away_score : (g.as ?? null),
      hs: r ? r.home_score : (g.hs ?? null),
      winner_ok: r ? r.leo_winner_correct : null,
      pick_ok: !!pk,
      pick_badge: pk ? ("Pick " + nickOf(pk.team === g.home ? g.home_name : g.away_name) + " " + fmtAm(pk.price)) : "",
      upset: false,
      leo: {
        p_home: L.p_home ?? null,
        home_margin: L.home_margin ?? null,
        home_spread: L.home_spread ?? null,
        cover_prob: L.cover_prob ?? null,
        cover_side: L.cover_side || null,
        spread_diff: L.spread_diff ?? null,
        over_prob: L.over_prob ?? null,
        under_prob: L.under_prob ?? null,
        rest: L.rest || null,
        b2b: L.back_to_back || null,
        rating: L.rating || null,
        parts: L.parts || null,
        missing: L.missing || { home: [], away: [] },
        lost: L.lost || { home: 0, away: 0 },
        models: L.models || null,
        projected: L.projected || null,
        reliability: L.reliability || null
      },
      market: {
        home_spread: mk.home_spread ?? null,
        home_ml: mk.home_ml ?? null,
        away_ml: mk.away_ml ?? null,
        total: mk.total ?? null,
        p_home: mk.p_home ?? null
      }
    };
  }

  function loadDate(dateStr){
    state.date = dateStr;
    state.evOdds = "";
    document.getElementById("nba-date-sel").value = dateStr;
    document.querySelectorAll(".date-btn").forEach(function(b){ b.classList.toggle("active", b.getAttribute("data-date") === dateStr); });
    var nl = document.getElementById("nba-night-link");
    if(nl){ nl.href = "/nba/predictions/" + dateStr + "/"; nl.textContent = "Open full " + dateStr + " page →"; }
    if(slateCache[dateStr]){
      state.games = slateCache[dateStr];
      state.selectedId = state.games[0] ? state.games[0].game_id : null;
      renderAll();
      return;
    }
    document.getElementById("nba-slate-list").innerHTML = '<div class="card" style="text-align:center;padding:24px;color:var(--text-dim)">Loading ' + escH(dateStr) + ' slate...</div>';
    var resPromise = resultsCache ? Promise.resolve(resultsCache) : fetch("/data/nba/results.json").then(function(r){ return r.ok ? r.json() : { games: [] }; }).then(function(d){ resultsCache = d.games || []; return resultsCache; }).catch(function(){ return []; });
    Promise.all([
      fetch("/data/nba/picks-" + dateStr + ".json").then(function(r){ return r.ok ? r.json() : { games: [] }; }),
      resPromise
    ]).then(function(arr){
      var raw = arr[0] || { games: [] };
      var resList = (arr[1] || []).filter(function(r){ return r.date === dateStr; });
      var resMap = {};
      resList.forEach(function(r){ resMap[String(r.game_id)] = r; });
      var games = (raw.games || []).filter(function(g){ return g.date === dateStr || !g.date; }).map(function(g){ return normalizeFetchedGame(g, resMap); });
      slateCache[dateStr] = games;
      state.games = games;
      state.selectedId = games[0] ? games[0].game_id : null;
      renderAll();
    }).catch(function(){
      document.getElementById("nba-slate-list").innerHTML = '<div class="card" style="text-align:center;padding:24px;color:var(--text-dim)">Could not load ' + escH(dateStr) + '.</div>';
    });
  }

  document.querySelectorAll(".date-btn").forEach(function(b){
    b.addEventListener("click", function(){ loadDate(b.getAttribute("data-date")); });
  });
  document.getElementById("nba-date-sel").addEventListener("change", function(e){ loadDate(e.target.value); });
  document.getElementById("nba-flt-pills").addEventListener("click", function(e){
    var b = e.target.closest("button[data-flt]"); if(!b) return;
    document.querySelectorAll("#nba-flt-pills .flt-pill").forEach(function(x){ x.classList.remove("active"); });
    b.classList.add("active");
    state.flt = b.getAttribute("data-flt");
    renderList();
    renderAnalyzer();
  });
  document.getElementById("nba-q").addEventListener("input", function(e){ state.q = e.target.value; renderList(); renderAnalyzer(); });
  document.getElementById("nba-sort").addEventListener("change", function(e){ state.sort = e.target.value; renderList(); renderAnalyzer(); });

  document.getElementById("nba-slate-list").addEventListener("click", function(e){
    var row = e.target.closest(".g-row[data-gid]"); if(!row) return;
    state.selectedId = row.getAttribute("data-gid");
    state.evOdds = "";
    renderList();
    renderAnalyzer();
    if(window.innerWidth <= 960){
      var an = document.getElementById("nba-analyzer");
      if(an) an.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });

  document.getElementById("nba-analyzer").addEventListener("click", function(e){
    var tab = e.target.closest("button[data-tab]");
    if(tab){ state.tab = tab.getAttribute("data-tab"); renderAnalyzer(); return; }
    var simBtn = e.target.closest("button[data-simkey]");
    if(simBtn){
      var k = simBtn.getAttribute("data-simkey");
      var v = simBtn.getAttribute("data-simval");
      state.simOverrides[state.selectedId] = state.simOverrides[state.selectedId] || {};
      if(v === "mod") delete state.simOverrides[state.selectedId][k];
      else state.simOverrides[state.selectedId][k] = Number(v);
      renderList();
      renderAnalyzer();
      return;
    }
    if(e.target.id === "nba-sim-reset"){
      delete state.simOverrides[state.selectedId];
      renderList();
      renderAnalyzer();
      return;
    }
    var evBtn = e.target.closest("button[data-evmode]");
    if(evBtn){
      state.evMode = evBtn.getAttribute("data-evmode");
      state.evOdds = evBtn.getAttribute("data-defodds") || "";
      renderAnalyzer();
      return;
    }
  });
  document.getElementById("nba-analyzer").addEventListener("input", function(e){
    if(e.target.id === "ev-odds-in"){ state.evOdds = e.target.value; updateEvInPlace(); }
    if(e.target.id === "ev-stake-in"){ state.evStake = e.target.value; updateEvInPlace(); }
  });

  renderAll();
})();
</script>
</body>
</html>
`;
}

module.exports = { renderPredictionsHub };
