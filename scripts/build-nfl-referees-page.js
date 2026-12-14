#!/usr/bin/env node
/**
 * Build the 10x NFL Referee Crew ATS, Home ML & O/U Trends Hub + individual profile pages:
 *   /nfl/referees/index.html
 *   /nfl/referees/<slug>/index.html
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

const ROOT = path.resolve(__dirname, "..");
const ORIGIN = "https://ndhorizon.com";
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct1 = v => v == null ? "—" : (v * 100).toFixed(1) + "%";
const uFmt = v => v == null ? "—" : (v > 0 ? "+" : "") + Number(v).toFixed(2) + "u";
const mlFmt = v => v == null ? "—" : (Number(v) > 0 ? "+" : "") + Math.round(Number(v));
const spFmt = v => v == null ? "—" : (Number(v) > 0 ? "+" : "") + Number(v);
const slugify = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const pairHref = (a, h) => `/nfl/matchups/${[slugify(TEAMS.nick(a)), slugify(TEAMS.nick(h))].sort().join("-vs-")}/`;

function loadActiveWeekGames() {
  const dir = path.join(ROOT, "data/nfl");
  const now = Date.now();
  const all = [];
  const gradedByGameId = new Map();
  // Load graded game results from data/nfl/nfl-graded.csv (if present) for profile game logs
  const gradedPath = path.join(dir, "nfl-graded.csv");
  if (fs.existsSync(gradedPath)) {
    const lines = fs.readFileSync(gradedPath, "utf8").trim().split(/\r?\n/);
    const head = (lines.shift() || "").split(",");
    const idx = k => head.indexOf(k);
    const iGid = idx("game_id"), iMkt = idx("market"), iLine = idx("line"), iAs = idx("away_score"), iHs = idx("home_score");
    for (const l of lines) {
      const cols = l.split(",");
      const gid = cols[iGid]; if (!gid) continue;
      const rec = gradedByGameId.get(gid) || { as: null, hs: null, spread: null, total: null };
      const as = Number(cols[iAs]), hs = Number(cols[iHs]);
      if (Number.isFinite(as) && Number.isFinite(hs)) { rec.as = as; rec.hs = hs; }
      const mkt = cols[iMkt], lv = Number(cols[iLine]);
      if (Number.isFinite(lv)) {
        if (mkt === "spread") rec.spread = lv;
        else if (mkt === "total") rec.total = lv;
      }
      gradedByGameId.set(gid, rec);
    }
  }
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
  return { week: activeWeek, games, gradedByGameId };
}

function packNflView(s) {
  if (!s || !s.n) return null;
  const rawLean = s.lean || "neutral";
  const lean = rawLean === "home" ? "home_ats" : rawLean === "away" ? "road_ats" : rawLean;
  const overPct = s.over_pct != null ? Number(s.over_pct) : null;
  const ouLean = (s.n >= 15 && overPct != null) ? (overPct >= 0.56 ? "over" : overPct <= 0.44 ? "under" : "neutral") : "neutral";
  return {
    n: s.n || 0,
    lean,
    ouLean,
    homeAts: s.home_ats || "—",
    homeAtsPct: s.home_ats_pct != null ? Number(s.home_ats_pct) : null,
    homeAtsU: s.home_ats_units != null ? Number(s.home_ats_units) : null,
    homeMl: s.home_ml || "—",
    homeMlPct: s.home_ml_pct != null ? Number(s.home_ml_pct) : null,
    homeMlU: s.home_ml_units != null ? Number(s.home_ml_units) : null,
    favAts: s.home_fav_ats || "—",
    dogAts: s.home_dog_ats || "—",
    ou: s.over_under || "—",
    overPct
  };
}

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
.asgn-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:13px;margin:0 0 22px;}
.asgn-card{display:flex;flex-direction:column;gap:7px;background:var(--bg-card);border:1px solid var(--border);border-radius:15px;padding:14px 16px;text-decoration:none;color:inherit;box-shadow:var(--shadow-sm);transition:border-color .12s,transform .12s;text-align:center;}
.asgn-card:hover{border-color:var(--accent2);transform:translateY(-1px);text-decoration:none;}
.ac-top{display:flex;justify-content:space-between;align-items:center;font-size:.72rem;font-weight:800;color:var(--text-dim);text-transform:uppercase;}
.ac-match{display:flex;align-items:center;justify-content:center;gap:8px;font-weight:900;color:var(--accent2);font-size:1.02rem;}
.ac-match img{width:23px;height:23px;object-fit:contain;}
.odds-strip{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;}
.os-chip{background:var(--bg-elev);border:1px solid var(--border);border-radius:8px;padding:3px 8px;font-size:.72rem;font-weight:700;color:var(--text);font-variant-numeric:tabular-nums;}
.os-chip b{color:var(--accent2);}
.ac-ref{font-size:.9rem;color:var(--text);}
.ac-stats{font-size:.78rem;color:var(--text-dim);line-height:1.4;}
.ac-stats b{color:var(--text);}
.ac-sig{font-size:.76rem;padding:5px 9px;border-radius:9px;background:var(--bg-elev);color:var(--text);font-weight:700;}
.ac-sig.tailwind{background:rgba(47,110,74,.12);color:var(--good);}
.ac-sig.headwind{background:rgba(166,58,46,.1);color:var(--danger);}
.rb{display:inline-block;padding:2px 8px;border-radius:999px;font-size:.65rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;white-space:nowrap;}
.rb.home{background:rgba(47,110,74,.13);color:var(--good);}
.rb.road{background:rgba(166,58,46,.12);color:var(--danger);}
.rb.over{background:#FBF5E4;border:1px solid #E7D8AC;color:#8A6816;}
.rb.under{background:rgba(26,37,53,.10);color:var(--accent2);}
.rb.neut{background:var(--bg-elev);color:var(--text-dim);}
.mode-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 10px;}
.mode-btn{border:1.5px solid var(--border);background:var(--bg-card);color:var(--text-dim);border-radius:10px;padding:7px 13px;font-size:.8rem;font-weight:800;cursor:pointer;font-family:inherit;}
.mode-btn.active{background:var(--accent);color:#141D29;border-color:var(--accent);}
.ref-bar{display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:10px 14px;margin:0 0 12px;}
.ref-pills{display:flex;flex-wrap:wrap;gap:6px;}
.ref-pill{border:1px solid var(--border);background:var(--bg);color:var(--text-dim);border-radius:999px;padding:6px 11px;font-size:.78rem;font-weight:800;cursor:pointer;font-family:inherit;}
.ref-pill.active{background:var(--accent2);color:#FDFBF7;border-color:var(--accent2);}
.ref-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}
.ref-select{width:auto;max-width:100%;border:1.5px solid var(--accent2);background:var(--bg);color:var(--accent2);border-radius:999px;padding:6px 13px;font-size:.82rem;font-weight:800;font-family:inherit;cursor:pointer;}
.ref-search{border:1px solid var(--border);background:var(--bg);color:var(--text);border-radius:999px;padding:6px 13px;font-size:.84rem;width:190px;}
.ga-box{background:var(--accent2);color:#F5F0E8;border-top:3px solid var(--accent);border-radius:16px;padding:18px 20px;margin:0 0 14px;box-shadow:var(--shadow-sm);}
.ga-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,.14);margin-bottom:12px;}
.ga-title{display:flex;align-items:center;gap:8px;font-family:"EB Garamond",Georgia,serif;font-size:1.45rem;font-weight:600;color:#fff;}
.ga-title img{width:24px;height:24px;object-fit:contain;}
.ga-eyebrow{font-size:.64rem;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:#E4C878;margin-bottom:2px;}
.ga-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;}
.ga-btn{border:1px solid rgba(255,255,255,.28);background:rgba(255,255,255,.08);color:#fff;border-radius:9px;padding:6px 11px;font-size:.76rem;font-weight:800;cursor:pointer;text-decoration:none;font-family:inherit;}
.ga-btn.gold{background:#C9A84C;color:#141D29;border-color:#C9A84C;}
.ga-lines{display:flex;flex-wrap:wrap;justify-content:center;gap:7px;margin:0 0 13px;}
.ga-chip{background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.16);border-radius:9px;padding:4px 10px;font-size:.76rem;font-weight:700;color:#F5F0E8;}
.ga-chip b{color:#E4C878;}
.ga-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:0 0 13px;}
@media(max-width:760px){.ga-grid{grid-template-columns:1fr;}}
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
.qa-box{background:#FFFDF8;border:1px solid #E5DEC9;border-left:4px solid #C9A84C;border-radius:12px;padding:14px 18px;margin:0 0 16px;box-shadow:var(--shadow-sm);}
.qa-k{font-size:.66rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#8A6B1E;margin:0 0 4px;}
.qa-p{margin:0;font-size:.93rem;line-height:1.55;color:#1A2535;}
.top-signup{background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:14px;padding:14px 18px;margin:0 0 18px;display:grid;grid-template-columns:1.15fr 1fr;gap:12px;align-items:center;box-shadow:var(--shadow-sm);}
.top-signup .ts-k{font-size:.64rem;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:#E4C878;margin:0 0 2px;}
.top-signup .ts-h{font-family:"EB Garamond",Georgia,serif;font-size:1.25rem;font-weight:600;color:#fff;margin:0 0 2px;line-height:1.15;}
.top-signup .ts-p{margin:0;font-size:.8rem;color:rgba(245,240,232,.82);line-height:1.4;}
@media(max-width:720px){.top-signup{grid-template-columns:1fr;}}
.mbar{width:54px;height:5px;background:var(--bg-elev);border-radius:999px;overflow:hidden;display:inline-block;vertical-align:middle;margin-left:6px;}
.mbar-f{height:100%;border-radius:999px;}
.pos{color:var(--good);font-weight:700;}
.neg{color:var(--danger);font-weight:700;}
.hidden{display:none !important;}
.asgn-banner{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;background:var(--accent2);color:#F5F0E8;border-top:3px solid var(--accent);border-radius:14px;padding:16px 20px;margin:0 0 18px;box-shadow:var(--shadow-sm);}
.info-card{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:16px 18px;font-size:.9rem;line-height:1.6;color:var(--text);}
.other-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px;margin:10px 0 22px;}
.other-ref{display:flex;justify-content:space-between;align-items:center;padding:8px 12px;background:var(--bg-card);border:1px solid var(--border);border-radius:10px;text-decoration:none;color:var(--accent2);font-size:.82rem;font-weight:700;}
.other-ref:hover{border-color:var(--accent2);text-decoration:none;}
.bc{font-size:.8rem;color:var(--text-dim);margin:2px 0 10px;}
.bc a{color:var(--accent2);font-weight:700;text-decoration:none;}
@media(max-width:760px){.hide-md{display:none;}}
@media(max-width:520px){.hide-sm{display:none;}}
`;

function build() {
  const refPath = path.join(ROOT, "data/nfl/referees.json");
  if (!fs.existsSync(refPath)) {
    console.log("No data/nfl/referees.json found.");
    return;
  }
  const doc = JSON.parse(fs.readFileSync(refPath, "utf8"));
  const refMap = doc.referees || {};
  const { week, games, gradedByGameId } = loadActiveWeekGames();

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
    const vAll = packNflView({ ...s, lean: (r4 && r4.lean) || s.lean || "neutral" });
    const vR4 = packNflView(r4);
    const v26 = packNflView((d.by_season || {})["2026"]);
    return {
      name,
      slug: slugify(name),
      href: refHref(name),
      ...vAll,
      rolling4y: r4,
      bySeason: d.by_season || {},
      games2026: gamesByRef[name] || [],
      views: { all: vAll, r4: vR4, cur: v26 }
    };
  }).filter(r => r.n >= 10).sort((a, b) => (b.homeAtsPct ?? 0) - (a.homeAtsPct ?? 0));

  const qual = rows.filter(r => r.n >= 30);
  const mostHome = qual[0] || rows[0];
  const mostRoad = qual[qual.length - 1] || rows[rows.length - 1];
  const mostOver = qual.slice().sort((a, b) => (b.overPct ?? 0) - (a.overPct ?? 0))[0];
  const mostUnder = qual.slice().sort((a, b) => (a.overPct ?? 1) - (b.overPct ?? 1))[0];
  const assignedGames = games.filter(g => g.referee);

  const leanBadge = l => l === "home_ats" ? '<span class="rb home">Home ATS Lean</span>' : l === "road_ats" ? '<span class="rb road">Road ATS Lean</span>' : '<span class="rb neut">Neutral</span>';
  const ouBadge = l => l === "over" ? '<span class="rb over">Over Lean</span>' : l === "under" ? '<span class="rb under">Under Lean</span>' : "";
  const renderBar = p => {
    if (p == null) return "";
    const w = Math.max(8, Math.min(100, Math.round(p * 100)));
    const col = p >= 0.56 ? "#2F6E4A" : p <= 0.44 ? "#A63A2E" : "#A79E8D";
    return `<span class="mbar"><span class="mbar-f" style="width:${w}%;background:${col}"></span></span>`;
  };

  const assignCards = assignedGames.length
    ? `<div class="asgn-grid">${assignedGames.map(g => {
        const r = rows.find(x => x.name === g.referee) || null;
        const align = g.calls && g.calls.spread && g.calls.spread.ref_alignment ? g.calls.spread.ref_alignment : (g.calls && g.calls.ml && g.calls.ml.ref_alignment) || "neutral";
        const day = new Date(g.date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
        const href = pairHref(g.away, g.home);
        const gk = `${g.away} @ ${g.home}`;
        const hSp = g.spread_line != null ? -Number(g.spread_line) : (g.market && g.market.home_spread != null ? Number(g.market.home_spread) : null);
        const tot = g.total_line != null ? g.total_line : (g.market && g.market.total != null ? g.market.total : null);
        const aMl = g.away_ml != null ? g.away_ml : (g.market && g.market.away_ml != null ? g.market.away_ml : null);
        const hMl = g.home_ml != null ? g.home_ml : (g.market && g.market.home_ml != null ? g.market.home_ml : null);
        const oddsStrip = (hSp != null || tot != null || hMl != null)
          ? `<div class="odds-strip">
              ${hSp != null ? `<span class="os-chip">Spread <b>${esc(g.home)} ${spFmt(hSp)}</b></span>` : ""}
              ${tot != null ? `<span class="os-chip">O/U <b>${tot}</b></span>` : ""}
              ${aMl != null ? `<span class="os-chip">${esc(g.away)} <b>${mlFmt(aMl)}</b></span>` : ""}
              ${hMl != null ? `<span class="os-chip">${esc(g.home)} <b>${mlFmt(hMl)}</b></span>` : ""}
            </div>`
          : "";
        return `<div class="asgn-card">
          <div class="ac-top"><span>${esc(day)}</span><span>${r ? leanBadge(r.lean) : ""} ${r ? ouBadge(r.ouLean) : ""}</span></div>
          <a class="ac-match" href="${esc(href)}" style="text-decoration:none;color:var(--accent2)">
            <img src="/img/nfl/${encodeURIComponent(g.away)}.png" alt="" width="23" height="23" loading="lazy">
            <span>${esc(TEAMS.nick(g.away))} @ ${esc(TEAMS.nick(g.home))}</span>
            <img src="/img/nfl/${encodeURIComponent(g.home)}.png" alt="" width="23" height="23" loading="lazy">
          </a>
          ${oddsStrip}
          <div class="ac-ref">${r ? `<a href="${esc(r.href)}" style="color:var(--accent2);font-weight:800">${esc(g.referee)}</a>` : `<b>${esc(g.referee)}</b>`}</div>
          <div class="ac-stats">${r
            ? `Home ATS <b>${esc(r.homeAts)}</b> (${pct1(r.homeAtsPct)}) &middot; Home ML <b>${esc(r.homeMl)}</b> (${pct1(r.homeMlPct)}) &middot; O/U <b>${esc(r.ou)}</b>`
            : "Crew history pending"}</div>
          ${r && r.lean === "home_ats" ? `<div class="ac-sig ${align}"><b>Ref favors Home team (${esc(g.home)})</b></div>` : r && r.lean === "road_ats" ? `<div class="ac-sig ${align}"><b>Ref favors Away team (${esc(g.away)})</b></div>` : ""}
          <div><button type="button" class="ac-analyze" data-pick-game="${esc(gk)}">Filter Crew &amp; Bet Analysis &rarr;</button></div>
        </div>`;
      }).join("")}</div>`
    : `<div class="card small dim" style="text-align:center">Week ${week || ""} referee assignments appear here as soon as the NFL posts official crews (typically Wednesday/Thursday).</div>`;

  const gamesPayload = {};
  for (const g of assignedGames) {
    const key = `${g.away} @ ${g.home}`;
    const r = rows.find(x => x.name === g.referee) || null;
    const align = g.calls && g.calls.spread && g.calls.spread.ref_alignment ? g.calls.spread.ref_alignment : (g.calls && g.calls.ml && g.calls.ml.ref_alignment) || "neutral";
    const hSp = g.spread_line != null ? -Number(g.spread_line) : (g.market && g.market.home_spread != null ? Number(g.market.home_spread) : null);
    const tot = g.total_line != null ? Number(g.total_line) : (g.market && g.market.total != null ? Number(g.market.total) : null);
    const aMl = g.away_ml != null ? Number(g.away_ml) : (g.market && g.market.away_ml != null ? Number(g.market.away_ml) : null);
    const hMl = g.home_ml != null ? Number(g.home_ml) : (g.market && g.market.home_ml != null ? Number(g.market.home_ml) : null);
    const leoTeam = (g.calls && g.calls.ml && g.calls.ml.team) || g.pick || null;
    const leoProb = (g.calls && g.calls.ml && g.calls.ml.prob != null) ? Number(g.calls.ml.prob) : (g.model_prob != null ? Number(g.model_prob) : null);
    gamesPayload[key] = {
      key,
      week: week || "",
      date: g.date || "",
      away: g.away,
      home: g.home,
      awayNick: TEAMS.nick(g.away),
      homeNick: TEAMS.nick(g.home),
      awayLogo: `/img/nfl/${encodeURIComponent(g.away)}.png`,
      homeLogo: `/img/nfl/${encodeURIComponent(g.home)}.png`,
      href: pairHref(g.away, g.home),
      align,
      market: { home_spread: hSp, total: tot, away_ml: aMl, home_ml: hMl },
      leo: leoTeam && leoProb != null ? {
        team: leoTeam,
        side: leoTeam === g.home ? "home" : "away",
        prob: leoProb,
        projTotal: g.proj_total != null ? Number(g.proj_total) : null
      } : null,
      ref: r ? {
        name: r.name,
        href: r.href,
        n: r.n,
        lean: r.lean,
        ouLean: r.ouLean,
        homeAts: r.homeAts,
        homeAtsPct: r.homeAtsPct,
        homeAtsU: r.homeAtsU,
        homeMl: r.homeMl,
        homeMlPct: r.homeMlPct,
        favAts: r.favAts,
        dogAts: r.dogAts,
        ou: r.ou,
        overPct: r.overPct
      } : { name: g.referee, href: "", n: 0, lean: "neutral", ouLean: "neutral" }
    };
  }
  const gameFilterOptions = assignedGames.map(g => {
    const key = `${g.away} @ ${g.home}`;
    return `<option value="${esc(key)}">${esc(TEAMS.nick(g.away))} @ ${esc(TEAMS.nick(g.home))} (${esc(key)})</option>`;
  }).join("");

  const tablePayload = rows.map(r => {
    const assigned = assignedGames.find(g => g.referee === r.name);
    const gk = assigned ? `${assigned.away} @ ${assigned.home}` : "";
    return {
      name: r.name,
      href: r.href,
      assigned: assigned ? 1 : 0,
      gameKey: gk,
      wkText: assigned ? `${TEAMS.nick(assigned.away)} @ ${TEAMS.nick(assigned.home)}` : "",
      wkHref: assigned ? pairHref(assigned.away, assigned.home) : "",
      views: r.views
    };
  });

  const tableRows = rows.map(r => {
    const atsCls = r.homeAtsPct >= 0.56 ? "pos" : r.homeAtsPct <= 0.44 ? "neg" : "";
    const ouCls = r.overPct >= 0.56 ? "pos" : r.overPct <= 0.44 ? "neg" : "";
    const assigned = assignedGames.find(g => g.referee === r.name);
    const gk = assigned ? `${assigned.away} @ ${assigned.home}` : "";
    const wkCell = assigned ? `<a href="#leaderboard" data-pick-game="${esc(gk)}" style="color:var(--accent2);font-weight:700">${esc(TEAMS.nick(assigned.away))} @ ${esc(TEAMS.nick(assigned.home))}</a>` : '<span class="dim">—</span>';
    return `<tr>
      <td><a href="${esc(r.href)}" style="color:var(--accent2);font-weight:800">${esc(r.name)}</a></td>
      <td class="num">${r.n}</td>
      <td class="num"><span class="${atsCls}"><b>${esc(r.homeAts)}</b> (${pct1(r.homeAtsPct)})</span>${renderBar(r.homeAtsPct)}</td>
      <td class="num ${r.homeAtsU > 0 ? "pos" : r.homeAtsU < 0 ? "neg" : ""}">${uFmt(r.homeAtsU)}</td>
      <td class="num">${esc(r.homeMl)} (${pct1(r.homeMlPct)})</td>
      <td class="num hide-md">${esc(r.favAts)} / ${esc(r.dogAts)}</td>
      <td class="num ${ouCls}">${esc(r.ou)} (${pct1(r.overPct)})</td>
      <td>${leanBadge(r.lean)} ${ouBadge(r.ouLean)}</td>
      <td class="hide-sm">${wkCell}</td>
    </tr>`;
  }).join("");

  const title = `NFL Referee ATS Trends & Home ML Records (2023 to 2026)${week ? ` · Week ${week} Crews` : ""} | Leo`;
  const desc = `Every active NFL head referee's Home ATS, Home Moneyline, and Over/Under record since 2023 (${rows.length} crews), plus Week ${week || ""} crew assignments and whether each ref favors the Home or Away team.`;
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
          { "@type": "Question", name: "How does Leo use NFL referee trends?", acceptedAnswer: { "@type": "Answer", text: "Leo treats strong multi-season referee Home/Away ATS skews (20+ games) as a spread/ML filter: blocking official calls when the assigned ref favors the opposing team, while preserving every matchup's pure model projection." } }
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
    <p class="eyebrow">NFL Officiating Intelligence &middot; 2023 to 2026 Regular Season &middot; ${rows.length} Active Crews</p>
    <h1>NFL Referee ATS Trends &amp; Home ML Records</h1>
    <p class="subtitle">Track every active NFL head referee&rsquo;s against-the-spread (ATS), moneyline, and Over/Under tendencies since 2023, plus ${week ? `Week ${week}` : "this week&rsquo;s"} crew assignments and whether the ref favors the Home or Away team.</p>
  </header>

  <section class="spot-grid" aria-label="Referee highlights">
    <a class="spot-card navy" href="${mostRoad ? esc(mostRoad.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Most Road-Friendly ATS</span>
      <div class="spot-v">${mostRoad ? esc(mostRoad.name) : "—"}</div>
      <div class="spot-s">${mostRoad ? `Home ATS <b>${esc(mostRoad.homeAts)}</b> (${pct1(mostRoad.homeAtsPct)}) in ${mostRoad.n} GP &middot; ${uFmt(mostRoad.homeAtsU)}` : ""}</div>
    </a>
    <a class="spot-card" href="${mostHome ? esc(mostHome.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Most Home-Friendly ATS</span>
      <div class="spot-v">${mostHome ? esc(mostHome.name) : "—"}</div>
      <div class="spot-s">${mostHome ? `Home ATS <b>${esc(mostHome.homeAts)}</b> (${pct1(mostHome.homeAtsPct)}) in ${mostHome.n} GP &middot; ${uFmt(mostHome.homeAtsU)}` : ""}</div>
    </a>
    <a class="spot-card" href="${mostOver ? esc(mostOver.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Highest Over % Crew</span>
      <div class="spot-v">${mostOver ? esc(mostOver.name) : "—"}</div>
      <div class="spot-s">${mostOver ? `O/U <b>${esc(mostOver.ou)}</b> (${pct1(mostOver.overPct)} Overs) across ${mostOver.n} GP` : ""}</div>
    </a>
    <a class="spot-card" href="${mostUnder ? esc(mostUnder.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Highest Under % Crew</span>
      <div class="spot-v">${mostUnder ? esc(mostUnder.name) : "—"}</div>
      <div class="spot-s">${mostUnder ? `O/U <b>${esc(mostUnder.ou)}</b> (${pct1(mostUnder.overPct)} Overs) across ${mostUnder.n} GP` : ""}</div>
    </a>
  </section>

  <h2 class="sec-h"><span>${week ? `Week ${week}` : "This Week&rsquo;s"} Referee Crew Assignments</span><small><a href="/articles/nfl-referee-ats-trends-2023-2026-study/" style="color:var(--accent2);font-weight:700">Read 4-Season Walk-Forward Study &rarr;</a></small></h2>
  ${assignCards}

  <h2 class="sec-h" id="leaderboard"><span>Full 2023 to 2026 NFL Referee Leaderboard</span><small>Filter by game to generate a Spread, ML &amp; Total crew betting read</small></h2>
  <div class="mode-bar" role="tablist" aria-label="NFL sample view switcher">
    <button type="button" class="mode-btn active" data-mode="all">Since 2023 (4 Seasons)</button>
    <button type="button" class="mode-btn" data-mode="cur">2026 Season Only</button>
    <button type="button" class="mode-btn" data-mode="r4">4-Yr Rolling True Home</button>
  </div>
  <div class="ref-bar">
    <div class="ref-pills">
      <button type="button" class="ref-pill active" data-rf="all">All Crews (${rows.length})</button>
      <button type="button" class="ref-pill" data-rf="assigned">Working Wk ${week || ""}</button>
      <button type="button" class="ref-pill" data-rf="home_ats">Home ATS Lean</button>
      <button type="button" class="ref-pill" data-rf="road_ats">Road ATS Lean</button>
      <button type="button" class="ref-pill" data-rf="over">Over Lean</button>
      <button type="button" class="ref-pill" data-rf="under">Under Lean</button>
    </div>
    <div class="ref-controls">
      <select id="game-flt" class="ref-select" aria-label="Filter by NFL game">
        <option value="">All Games (${assignedGames.length} active)</option>
        ${gameFilterOptions}
      </select>
      <input id="ref-q" class="ref-search" type="search" placeholder="Search referee name…" aria-label="Search NFL referee">
    </div>
  </div>
  <div id="game-analysis" class="ga-box hidden" aria-live="polite"></div>
  <div class="tbl-shell"><div class="tbl-scroll">
    <table class="ref-tbl" id="ref-tbl">
      <thead><tr>
        <th class="sortable" data-k="name" data-dir="asc">Head Official</th>
        <th class="num sortable" data-k="n" data-dir="desc">Games</th>
        <th class="num sortable" data-k="atspct" data-dir="desc">Home ATS</th>
        <th class="num sortable" data-k="atsu" data-dir="desc">ATS Units</th>
        <th class="num sortable" data-k="mlpct" data-dir="desc">Home ML</th>
        <th class="num hide-md">Home Fav / Dog ATS</th>
        <th class="num sortable" data-k="overpct" data-dir="desc">Over / Under</th>
        <th>Signal</th>
        <th class="hide-sm">Game</th>
      </tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
  </div></div>

  <!--leo-guide-cta--><section aria-label="Free Morning Edge Email" style="background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:16px;padding:20px 22px;margin:26px 0 18px;box-shadow:0 8px 24px rgba(42,38,32,.1)"><div style="font-size:.68rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#E4C878;margin-bottom:4px">Free Daily Delivery &middot; 10 AM ET</div><h2 style="font-family:'EB Garamond',Georgia,serif;font-size:1.5rem;font-weight:600;color:#fff;margin:0 0 6px;line-height:1.15">Get Leo&rsquo;s Weekly NFL Card Free</h2><p style="font-size:.86rem;color:rgba(245,240,232,.82);margin:0 0 12px;line-height:1.5">Official moneyline, spread, Anytime TD, and WR Receiving Yards calls delivered before kickoff, with opposing referee splits already filtered out.</p><form class="lydia-signup-form" data-list="free-preview" data-thanks="You&rsquo;re on the list. The next Morning Edge card goes straight to your inbox." style="display:flex;gap:8px;flex-wrap:wrap"><input type="hidden" name="bot-field"><input type="email" name="email" required placeholder="you@example.com" aria-label="Email address" style="flex:1 1 200px;min-width:0;border:0;border-radius:9px;padding:10px 13px;background:#fff;color:#2A2620"><button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:10px 16px;font-weight:900;cursor:pointer">Send Free Card</button></form><p style="font-size:.76rem;color:rgba(245,240,232,.7);margin:10px 0 0">More officiating hubs: <a href="/nba/referees/" style="color:#E4C878;font-weight:700">NBA Referee Trends</a> &middot; <a href="/umpires/" style="color:#E4C878;font-weight:700">MLB Umpire Trends</a> &middot; <a href="/nfl/week/" style="color:#E4C878;font-weight:700">Week ${week || ""} Card</a> &middot; <a href="/nfl/anytime-touchdowns/" style="color:#E4C878;font-weight:700">Anytime TDs</a></p></section><!--/leo-guide-cta-->

  <div class="notice warn" style="margin-top:20px">For entertainment and informational purposes. Referee trends are historical sample data, not guarantees. 21+. If gambling stops being fun, call 1-800-MY-RESET.</div>
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>
renderNav("/nfl/referees/"); renderFooter();
(function(){
  const DATA = ${JSON.stringify(tablePayload).replace(/</g, "\\u003c")};
  const GAMES = ${JSON.stringify(gamesPayload).replace(/</g, "\\u003c")};
  const pct = v => v == null ? "—" : (v * 100).toFixed(1) + "%";
  const uFmt = v => v == null ? "—" : (v > 0 ? "+" : "") + Number(v).toFixed(2) + "u";
  const spFmt = v => v == null ? "—" : (Number(v) > 0 ? "+" : "") + Number(v);
  const mlFmt = v => v == null ? "—" : (Number(v) > 0 ? "+" : "") + Math.round(Number(v));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  const gaBox = document.getElementById("game-analysis");
  const gameFltEl = document.getElementById("game-flt");
  const tbl = document.getElementById("ref-tbl"), tbody = tbl && tbl.querySelector("tbody");
  const qEl = document.getElementById("ref-q");
  if (!tbody) return;
  let mode = "all", flt = "all", gameKey = "", sk = "atspct", asc = false;

  function renderGameAnalysis(gk) {
    if (!gaBox) return;
    const g = gk ? GAMES[gk] : null;
    if (!g) { gaBox.classList.add("hidden"); gaBox.innerHTML = ""; return; }
    const r = g.ref || {};
    const mkt = g.market || {};
    const leo = g.leo || null;
    const hSp = mkt.home_spread != null ? Number(mkt.home_spread) : null;
    const aSp = hSp != null ? -hSp : null;
    const tot = mkt.total != null ? Number(mkt.total) : null;
    const hMl = mkt.home_ml != null ? Number(mkt.home_ml) : null;
    const aMl = mkt.away_ml != null ? Number(mkt.away_ml) : null;

    let spScore = 0, ouScore = 0;
    const spReasons = [], ouReasons = [];
    if (r.lean === "home_ats") { spScore += 2.4; spReasons.push(r.name + " Home ATS lean (" + r.homeAts + ", " + pct(r.homeAtsPct) + ")"); }
    else if (r.lean === "road_ats") { spScore -= 2.4; spReasons.push(r.name + " Road ATS lean (" + r.homeAts + " home, " + pct(r.homeAtsPct) + ")"); }
    else if (r.homeAtsPct != null && r.homeAtsPct >= 0.54) { spScore += 0.9; spReasons.push(r.name + " mild home lean (" + r.homeAts + ")"); }
    else if (r.homeAtsPct != null && r.homeAtsPct <= 0.46) { spScore -= 0.9; spReasons.push(r.name + " mild road lean (" + r.homeAts + " home)"); }

    if (r.ouLean === "over") { ouScore += 2.2; ouReasons.push(r.name + " Over lean (" + r.ou + ", " + pct(r.overPct) + ")"); }
    else if (r.ouLean === "under") { ouScore -= 2.2; ouReasons.push(r.name + " Under lean (" + r.ou + ", " + pct(r.overPct) + ")"); }

    if (leo && leo.prob >= 0.56) {
      if (leo.side === "home") { spScore += 1.1; spReasons.push("Leo backs " + g.homeNick + " (" + Math.round(leo.prob * 100) + "%)"); }
      else { spScore -= 1.1; spReasons.push("Leo backs " + g.awayNick + " (" + Math.round(leo.prob * 100) + "%)"); }
    }
    if (leo && leo.projTotal != null && tot != null) {
      const diff = leo.projTotal - tot;
      if (diff >= 2.5) { ouScore += 1.0; ouReasons.push("Leo projects " + leo.projTotal.toFixed(1) + " vs " + tot + " line"); }
      else if (diff <= -2.5) { ouScore -= 1.0; ouReasons.push("Leo projects " + leo.projTotal.toFixed(1) + " vs " + tot + " line"); }
    }

    let spTitle = "Pass / Neutral", spSub = "Crew ATS profile is balanced (" + (r.homeAts || "—") + ").", spStrong = false, spSide = null;
    if (spScore >= 1.5) {
      spSide = "home"; spStrong = true;
      spTitle = g.homeNick + (hSp != null ? " " + spFmt(hSp) : " ATS");
      spSub = spReasons.join(" · ");
    } else if (spScore <= -1.5) {
      spSide = "away"; spStrong = true;
      spTitle = g.awayNick + (aSp != null ? " " + spFmt(aSp) : " ATS");
      spSub = spReasons.join(" · ");
    }

    let ouTitle = "Pass / Neutral", ouSub = "No strong crew O/U tilt (" + (r.ou || "—") + ").", ouStrong = false;
    if (ouScore >= 1.6) {
      ouStrong = true;
      ouTitle = "OVER " + (tot != null ? tot : "Total");
      ouSub = ouReasons.join(" · ");
    } else if (ouScore <= -1.6) {
      ouStrong = true;
      ouTitle = "UNDER " + (tot != null ? tot : "Total");
      ouSub = ouReasons.join(" · ");
    }

    let mlTitle = "Pass / Spread Preferred", mlSub = "Use the spread unless Leo has a clear ML edge and the ref does not favor the other side.", mlStrong = false;
    if (leo) {
      const leoMl = leo.side === "home" ? hMl : aMl;
      const leoNick = leo.side === "home" ? g.homeNick : g.awayNick;
      const agrees = spSide === leo.side;
      const opposes = (spSide && spSide !== leo.side) || g.align === "headwind";
      const refFavTxt = spSide === "home" ? ("Ref favors Home team (" + g.home + ")") : spSide === "away" ? ("Ref favors Away team (" + g.away + ")") : (leo.side === "home" ? ("Ref favors Away team (" + g.away + ")") : ("Ref favors Home team (" + g.home + ")"));
      if (opposes) {
        mlTitle = "Pass ML (" + refFavTxt + ")";
        mlSub = "Leo leans " + leoNick + " (" + Math.round(leo.prob * 100) + "%), but " + refFavTxt + ".";
      } else if (leoMl != null && leoMl > 0 && leo.prob >= 0.52 && agrees) {
        mlStrong = true;
        mlTitle = leoNick + " ML " + mlFmt(leoMl);
        mlSub = "Underdog ML value with Leo (" + Math.round(leo.prob * 100) + "%) plus " + refFavTxt + ".";
      } else if (leoMl != null && leoMl >= -230 && leo.prob >= 0.60) {
        mlStrong = true;
        mlTitle = leoNick + " ML " + mlFmt(leoMl);
        mlSub = "Leo " + Math.round(leo.prob * 100) + "% win chance with " + (agrees ? refFavTxt : "neutral ref crew") + ".";
      } else {
        mlSub = "Leo has " + leoNick + " (" + Math.round(leo.prob * 100) + "%)" + (leoMl != null ? " at " + mlFmt(leoMl) : "") + "; spread gives better protection.";
      }
    }

    const picks = [];
    if (spStrong) picks.push("<b>" + esc(spTitle) + "</b>");
    if (ouStrong) picks.push("<b>" + esc(ouTitle) + "</b>");
    if (mlStrong) picks.push("<b>" + esc(mlTitle) + "</b>");
    const verdict = picks.length
      ? "<b>Bottom-Line Crew Read (" + esc(g.key) + "):</b> With " + esc(r.name) + " (" + esc(r.homeAts || "—") + " Home ATS, " + esc(r.ou || "—") + " O/U), the strongest angles are " + picks.join(" and ") + "."
      : "<b>Bottom-Line Crew Read (" + esc(g.key) + "):</b> " + esc(r.name) + " grades neutral across ATS and totals, so stick strictly to Leo&rsquo;s matchup edge.";

    const lineChips = [
      hSp != null ? '<span class="ga-chip">Spread <b>' + esc(g.home) + ' ' + spFmt(hSp) + '</b></span>' : "",
      tot != null ? '<span class="ga-chip">Total <b>O/U ' + tot + '</b></span>' : "",
      aMl != null ? '<span class="ga-chip">' + esc(g.away) + ' ML <b>' + mlFmt(aMl) + '</b></span>' : "",
      hMl != null ? '<span class="ga-chip">' + esc(g.home) + ' ML <b>' + mlFmt(hMl) + '</b></span>' : "",
      leo ? '<span class="ga-chip">Leo <b>' + esc(leo.team) + ' ' + Math.round(leo.prob * 100) + '%</b></span>' : "",
      r.name ? '<span class="ga-chip">Ref <b>' + esc(r.name) + '</b></span>' : ""
    ].filter(Boolean).join("");

    gaBox.classList.remove("hidden");
    gaBox.innerHTML =
      '<div class="ga-head">' +
        '<div><div class="ga-eyebrow">Filtered Game Crew Betting Analysis &middot; Week ' + esc(g.week) + ' &middot; ' + esc(g.date) + '</div>' +
        '<div class="ga-title"><img src="' + esc(g.awayLogo) + '" alt=""><span>' + esc(g.awayNick) + ' @ ' + esc(g.homeNick) + '</span><img src="' + esc(g.homeLogo) + '" alt=""></div></div>' +
        '<div class="ga-actions"><a class="ga-btn gold" href="' + esc(g.href) + '">Full Matchup Page &rarr;</a><button type="button" class="ga-btn" id="ga-clear">Clear Filter &times;</button></div>' +
      '</div>' +
      (lineChips ? '<div class="ga-lines">' + lineChips + '</div>' : '') +
      '<div class="ga-grid">' +
        '<div class="ga-play' + (spStrong ? ' strong' : '') + '"><div class="ga-play-k">Spread Read</div><div class="ga-play-v">' + esc(spTitle) + '</div><div class="ga-play-s">' + esc(spSub) + '</div></div>' +
        '<div class="ga-play' + (ouStrong ? ' strong' : '') + '"><div class="ga-play-k">Total (O/U) Read</div><div class="ga-play-v">' + esc(ouTitle) + '</div><div class="ga-play-s">' + esc(ouSub) + '</div></div>' +
        '<div class="ga-play' + (mlStrong ? ' strong' : '') + '"><div class="ga-play-k">Moneyline Read</div><div class="ga-play-v">' + esc(mlTitle) + '</div><div class="ga-play-s">' + esc(mlSub) + '</div></div>' +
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

  const mbar = p => {
    if (p == null) return "";
    const w = Math.max(8, Math.min(100, Math.round(p * 100)));
    const col = p >= 0.56 ? "#2F6E4A" : p <= 0.44 ? "#A63A2E" : "#A79E8D";
    return '<span class="mbar"><span class="mbar-f" style="width:' + w + '%;background:' + col + '"></span></span>';
  };
  const badgeHtml = v => (v.lean === "home_ats" ? '<span class="rb home">Home ATS Lean</span>' : v.lean === "road_ats" ? '<span class="rb road">Road ATS Lean</span>' : '<span class="rb neut">Neutral</span>') +
    (v.ouLean === "over" ? ' <span class="rb over">Over Lean</span>' : v.ouLean === "under" ? ' <span class="rb under">Under Lean</span>' : "");

  function renderTable() {
    const q = (qEl ? qEl.value : "").trim().toLowerCase();
    const list = [];
    for (const row of DATA) {
      const v = row.views[mode];
      if (!v || !v.n) continue;
      if (gameKey && row.gameKey !== gameKey) continue;
      if (flt === "assigned" && !row.assigned) continue;
      if (flt === "home_ats" && v.lean !== "home_ats") continue;
      if (flt === "road_ats" && v.lean !== "road_ats") continue;
      if (flt === "over" && v.ouLean !== "over") continue;
      if (flt === "under" && v.ouLean !== "under") continue;
      if (q && !row.name.toLowerCase().includes(q)) continue;
      list.push({ row, v });
    }
    const valOf = ({ row, v }) => {
      if (sk === "name") return row.name;
      if (sk === "n") return v.n;
      if (sk === "atspct") return v.homeAtsPct ?? -1;
      if (sk === "atsu") return v.homeAtsU ?? -999;
      if (sk === "mlpct") return v.homeMlPct ?? -1;
      if (sk === "overpct") return v.overPct ?? -1;
      return v.homeAtsPct ?? -1;
    };
    list.sort((a, b) => {
      const av = valOf(a), bv = valOf(b);
      if (typeof av === "string") return asc ? av.localeCompare(bv) : bv.localeCompare(av);
      return asc ? av - bv : bv - av;
    });
    tbody.innerHTML = list.map(({ row, v }) => {
      const atsCls = v.homeAtsPct >= 0.56 ? "pos" : v.homeAtsPct <= 0.44 ? "neg" : "";
      const ouCls = v.overPct >= 0.56 ? "pos" : v.overPct <= 0.44 ? "neg" : "";
      const uCls = v.homeAtsU > 0 ? "pos" : v.homeAtsU < 0 ? "neg" : "";
      const wkCell = row.wkText ? '<a href="#leaderboard" data-pick-game="' + esc(row.gameKey) + '" style="color:var(--accent2);font-weight:700">' + esc(row.wkText) + '</a>' : '<span class="dim">—</span>';
      return '<tr>' +
        '<td><a href="' + esc(row.href) + '" style="color:var(--accent2);font-weight:800">' + esc(row.name) + '</a></td>' +
        '<td class="num">' + v.n + '</td>' +
        '<td class="num"><span class="' + atsCls + '"><b>' + esc(v.homeAts) + '</b> (' + pct(v.homeAtsPct) + ')</span>' + mbar(v.homeAtsPct) + '</td>' +
        '<td class="num ' + uCls + '">' + uFmt(v.homeAtsU) + '</td>' +
        '<td class="num">' + esc(v.homeMl) + ' (' + pct(v.homeMlPct) + ')</td>' +
        '<td class="num hide-md">' + esc(v.favAts) + ' / ' + esc(v.dogAts) + '</td>' +
        '<td class="num ' + ouCls + '">' + esc(v.ou) + ' (' + pct(v.overPct) + ')</td>' +
        '<td>' + badgeHtml(v) + '</td>' +
        '<td class="hide-sm">' + wkCell + '</td>' +
      '</tr>';
    }).join("") || '<tr><td colspan="9" style="text-align:center;padding:18px;color:var(--text-dim)">No crews match this filter.</td></tr>';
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
    const pTitle = assigned && week
      ? `${r.name} Referee ATS Record & Week ${week} Assignment (${TEAMS.nick(assigned.away)} at ${TEAMS.nick(assigned.home)}) | Leo`
      : `${r.name} NFL Referee ATS, Home ML & Over/Under Record (2023 to 2026) | Leo`;
    const pDesc = `${r.name} NFL referee ATS record since 2023: Home ATS ${r.homeAts} (${pct1(r.homeAtsPct)}), Home ML ${r.homeMl} (${pct1(r.homeMlPct)}), Over/Under ${r.ou} (${pct1(r.overPct)} Overs) across ${r.n} games.${assigned ? ` Assigned to Week ${week} ${TEAMS.nick(assigned.away)} at ${TEAMS.nick(assigned.home)}.` : ""}`;
    const pUrl = r.href;
    const plainSide = r.lean === "home_ats" ? "Ref favors Home team" : r.lean === "road_ats" ? "Ref favors Away team" : "Neutral crew";
    const leanText = r.lean === "home_ats"
      ? `Ref favors Home team: ${r.name} qualifies under Leo's rolling 4-season true-home ATS filter (${r4.home_ats || r.homeAts}, ${pct1(r4.home_ats_pct ?? r.homeAtsPct)} across ${r4.n || r.n} games).`
      : r.lean === "road_ats"
        ? `Ref favors Away team: ${r.name} qualifies under Leo's rolling 4-season true-home ATS filter (${r4.home_ats || r.homeAts} home ATS, ${pct1(roadAtsPct)} road cover rate across ${r4.n || r.n} games).`
        : `${r.name} currently grades as Neutral under Leo's rolling 4-season true-home ATS filter (${r4.home_ats || r.homeAts}, ${pct1(r4.home_ats_pct ?? r.homeAtsPct)} across ${r4.n || r.n} games), meaning Leo applies no referee adjustment.`;
    const quickAnswerText = `${plainSide}. Across ${r.n} NFL games since 2023, home teams are ${r.homeAts} (${pct1(r.homeAtsPct)}) ATS and ${r.homeMl} (${pct1(r.homeMlPct)}) straight up under ${r.name}, while totals have gone ${r.ou} (${pct1(r.overPct)} Overs).${assigned ? ` Week ${week} assignment: ${TEAMS.nick(assigned.away)} at ${TEAMS.nick(assigned.home)} (${assigned.date}).` : ""}`;

    const seasonRows = Object.entries(r.bySeason)
      .sort((a, b) => Number(b[0]) - Number(a[0]))
      .map(([yr, sv]) => `<tr>
        <td><b>${esc(yr)}</b></td>
        <td class="num">${sv.n ?? "—"}</td>
        <td class="num">${esc(sv.home_ats || "—")} (${pct1(sv.home_ats_pct)})</td>
        <td class="num ${sv.home_ats_units > 0 ? "pos" : sv.home_ats_units < 0 ? "neg" : ""}">${uFmt(sv.home_ats_units)}</td>
        <td class="num">${esc(sv.home_ml || "—")}</td>
        <td class="num ${sv.home_ml_units > 0 ? "pos" : sv.home_ml_units < 0 ? "neg" : ""}">${uFmt(sv.home_ml_units)}</td>
        <td class="num">${esc(sv.over_under || "—")} (${pct1(sv.over_pct)})</td>
      </tr>`).join("");

    const gameLogRows = r.games2026.map(g => {
      const mHref = pairHref(g.away, g.home);
      const isNeu = g.location === "Neutral";
      const as = g.away_score != null ? Number(g.away_score) : null;
      const hs = g.home_score != null ? Number(g.home_score) : null;
      const sp = g.spread_line != null ? Number(g.spread_line) : null; // nflverse: positive = home favored
      const tl = g.total_line != null ? Number(g.total_line) : null;
      const scoreStr = as != null && hs != null ? `${as}-${hs}` : "—";
      let atsBadge = '<span class="dim">—</span>', ouB = '<span class="dim">—</span>';
      if (as != null && hs != null) {
        if (sp != null) {
          const d = (hs - as) - sp;
          const hLine = -sp;
          const lineTag = ` <span class="dim" style="font-size:.72rem">(${esc(g.home)} ${spFmt(hLine)})</span>`;
          atsBadge = (d > 0 ? '<span class="rb home">Home Cover</span>' : d < 0 ? '<span class="rb road">Road Cover</span>' : '<span class="rb neut">Push</span>') + lineTag;
        }
        if (tl != null) {
          const tot = as + hs;
          const totTag = ` <span class="dim" style="font-size:.72rem">(${tot} vs ${tl})</span>`;
          ouB = (tot > tl ? '<span class="rb over">Over</span>' : tot < tl ? '<span class="rb under">Under</span>' : '<span class="rb neut">Push</span>') + totTag;
        }
      }
      return `<tr>
        <td class="num">Wk ${esc(g.week)}</td>
        <td>${esc(g.date || "")}</td>
        <td><a href="${esc(mHref)}" style="display:inline-flex;align-items:center;gap:6px;color:var(--accent2);font-weight:700"><img src="/img/nfl/${encodeURIComponent(g.away)}.png" alt="" width="18" height="18" loading="lazy">${esc(TEAMS.nick(g.away))} @ <img src="/img/nfl/${encodeURIComponent(g.home)}.png" alt="" width="18" height="18" loading="lazy">${esc(TEAMS.nick(g.home))}</a></td>
        <td class="num"><b>${scoreStr}</b></td>
        <td>${atsBadge}</td>
        <td>${ouB}</td>
        <td class="hide-sm">${isNeu ? '<span class="rb neut">Neutral</span>' : '<span class="dim">True Home</span>'}</td>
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
            <div style="font-size:.84rem;color:rgba(245,240,232,.82)">${esc(assigned.date)} &middot; ${r.lean === "home_ats" ? `Ref favors Home team (${TEAMS.nick(assigned.home)})` : r.lean === "road_ats" ? `Ref favors Away team (${TEAMS.nick(assigned.away)})` : "Neutral referee profile"}</div>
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
            { "@type": "Question", name: `Does ${r.name} favor home or road teams ATS?`, acceptedAnswer: { "@type": "Answer", text: leanText } },
            { "@type": "Question", name: `What is ${r.name}'s NFL Home ATS record since 2023?`, acceptedAnswer: { "@type": "Answer", text: `In ${r.n} NFL games officiated by ${r.name} since 2023, home teams are ${r.homeAts} (${pct1(r.homeAtsPct)}) against the spread (${uFmt(r.homeAtsU)}) and ${r.homeMl} (${pct1(r.homeMlPct)}) straight up on the moneyline.` } },
            { "@type": "Question", name: `What is ${r.name}'s Over/Under record since 2023?`, acceptedAnswer: { "@type": "Answer", text: `Games officiated by ${r.name} since 2023 have gone ${r.ou} to the Over/Under (${pct1(r.overPct)} Overs across ${r.n} games).` } }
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
<style>${SHARED_CSS}</style>
</head>
<body>
<nav id="nav"></nav>
<main class="ref-shell">
  <div class="bc"><a href="/">Home</a> &rsaquo; <a href="/nfl/referees/">NFL Referees</a> &rsaquo; ${esc(r.name)}</div>
  <header class="ref-hero">
    <p class="eyebrow">NFL Head Official Profile &middot; 2023 to 2026 Regular Season${assigned && week ? ` &middot; Week ${week} Assigned` : ""}</p>
    <h1>${esc(r.name)} ${leanBadge(r.lean)} ${ouBadge(r.ouLean)}</h1>
    <p class="subtitle">Historical against-the-spread (ATS), moneyline, and Over/Under betting profile for NFL referee ${esc(r.name)} across ${r.n} regular-season games since 2023 (4-season rolling true-home filter: ${esc(r4.home_ats || r.homeAts)}, ${r4.n || r.n} games).</p>
  </header>

  <section class="qa-box" id="quick-answer" aria-label="Quick answer for ${esc(r.name)}">
    <div class="qa-k">Quick Answer &middot; Does ${esc(r.name)} Favor Home or Away Teams?</div>
    <p class="qa-p">${esc(quickAnswerText)}</p>
  </section>

  ${assignBanner}

  <section class="top-signup" id="signup" data-leo-top-signup aria-label="Get Leo's Free Weekly NFL Card">
    <div>
      <div class="ts-k">Free Weekly NFL Card &middot; Opposing Referees Filtered Out</div>
      <div class="ts-h">Get Leo&rsquo;s official NFL calls before kickoff</div>
      <p class="ts-p">Spread, moneyline, Anytime TD, and WR Rec Yards calls frozen pre-kickoff and graded in public.</p>
    </div>
    <form class="lydia-signup-form" data-list="free-preview" data-thanks="You&#39;re on the list. The next NFL card arrives before kickoff." style="display:flex;gap:8px;flex-wrap:wrap">
      <input type="hidden" name="bot-field">
      <input type="email" name="email" required placeholder="you@example.com" aria-label="Email address" style="flex:1 1 160px;min-width:0;border:0;border-radius:9px;padding:9px 12px;background:#fff;color:#2A2620">
      <button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:9px 15px;font-weight:900;cursor:pointer;white-space:nowrap">Send Free Card</button>
    </form>
  </section>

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
    <p style="margin:0">Sportsbook lines and referee identities are never model inputs inside Leo. Instead, Leo uses each official&rsquo;s strictly prior 4-season rolling true-home ATS rate (minimum 20 games; neutral on international/neutral sites) as a pre-kickoff call filter: blocking official moneyline and spread calls when the assigned ref favors the opposing team, and lowering the moneyline threshold from 60% to 56% when the ref favors Leo&rsquo;s side. <a href="/articles/nfl-referee-ats-trends-2023-2026-study/" style="color:var(--accent2);font-weight:800">Read our full 4-season walk-forward referee study &rarr;</a></p>
  </div>

  ${seasonRows ? `<h2 class="sec-h">Season-by-Season Record (${esc(r.name)})</h2>
  <div class="tbl-shell"><div class="tbl-scroll">
    <table class="ref-tbl">
      <thead><tr>
        <th>Season</th><th class="num">Games</th><th class="num">Home ATS</th><th class="num">Home ATS Units</th><th class="num">Home ML</th><th class="num">Home ML Units</th><th class="num">O/U</th>
      </tr></thead>
      <tbody>${seasonRows}</tbody>
    </table>
  </div></div>` : ""}

  ${gameLogRows ? `<h2 class="sec-h">2026 NFL Games Officiated by ${esc(r.name)} (${r.games2026.length})</h2>
  <div class="tbl-shell"><div class="tbl-scroll">
    <table class="ref-tbl">
      <thead><tr><th class="num">Week</th><th>Date</th><th>Matchup</th><th class="num">Score</th><th>ATS</th><th>O/U</th><th class="hide-sm">Site</th></tr></thead>
      <tbody>${gameLogRows}</tbody>
    </table>
  </div></div>` : ""}

  <!--leo-guide-cta--><section aria-label="Free Morning Edge Email" style="background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:16px;padding:20px 22px;margin:24px 0 18px;box-shadow:0 8px 24px rgba(42,38,32,.1)"><div style="font-size:.68rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#E4C878;margin-bottom:4px">Free Weekly Delivery &middot; Before Kickoff</div><h2 style="font-family:'EB Garamond',Georgia,serif;font-size:1.5rem;font-weight:600;color:#fff;margin:0 0 6px;line-height:1.15">Get Leo&rsquo;s NFL Card &amp; Referee Filter Alerts Free</h2><p style="font-size:.86rem;color:rgba(245,240,232,.82);margin:0 0 12px;line-height:1.5">Official moneyline, spread, Anytime TD, and WR Receiving Yards calls with opposing referee splits already filtered out.</p><form class="lydia-signup-form" data-list="free-preview" data-thanks="You&rsquo;re on the list. The next Morning Edge card goes straight to your inbox." style="display:flex;gap:8px;flex-wrap:wrap"><input type="hidden" name="bot-field"><input type="email" name="email" required placeholder="you@example.com" aria-label="Email address" style="flex:1 1 200px;min-width:0;border:0;border-radius:9px;padding:10px 13px;background:#fff;color:#2A2620"><button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:10px 16px;font-weight:900;cursor:pointer">Send Free Card</button></form></section><!--/leo-guide-cta-->

  <h2 class="sec-h">Other Active NFL Referees (2023 to 2026)</h2>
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
  try { require("./build-officiating-feeds").build(); } catch (e) {}
  console.log(`NFL Referees 10x hub + ${profileCount} individual crew pages written (${assignedGames.length} Week ${week || ""} assignments)`);
}

if (require.main === module) build();
module.exports = { build };
