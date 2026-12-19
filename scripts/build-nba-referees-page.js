#!/usr/bin/env node
/**
 * Build the 10x NBA Referee ATS, Home ML, Over/Under & Whistle Intelligence Hub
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
const sgn1 = v => v == null ? "—" : (v > 0 ? "+" : "") + Number(v).toFixed(1);
const sgn2 = v => v == null ? "—" : (v > 0 ? "+" : "") + Number(v).toFixed(2);
const mlFmt = v => v == null ? "—" : (Number(v) > 0 ? "+" : "") + Math.round(Number(v));
const spFmt = v => v == null ? "—" : (Number(v) > 0 ? "+" : "") + Number(v);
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
.ref-shell{max-width:1140px;margin:0 auto;}
.ref-hero{margin:4px 0 18px;text-align:center;}
.ref-hero .eyebrow{color:var(--gold-deep);font-size:.74rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;margin:0 0 6px;}
.ref-hero h1{font-family:"EB Garamond",Georgia,serif;font-size:clamp(2rem,3.6vw,2.75rem);font-weight:600;color:var(--accent2);margin:0 0 8px;line-height:1.08;}
.ref-hero .subtitle{color:var(--text-dim);font-size:.96rem;max-width:780px;margin:0 auto;line-height:1.55;}
.spot-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:16px 0 14px;}
@media(max-width:900px){.spot-grid{grid-template-columns:repeat(2,minmax(0,1fr));}}
@media(max-width:500px){.spot-grid{grid-template-columns:1fr;}}
.spot-card{background:var(--bg-card);border:1px solid var(--border);border-top:3px solid var(--accent);border-radius:14px;padding:15px 16px;box-shadow:var(--shadow-sm);text-align:center;transition:transform .12s,border-color .12s;}
.spot-card:hover{transform:translateY(-1px);border-color:var(--accent2);}
.spot-card.navy{background:var(--accent2);border-color:var(--accent2);border-top-color:var(--accent);color:#F5F0E8;}
.spot-k{display:block;font-size:.64rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--gold-deep);}
.spot-card.navy .spot-k{color:#E4C878;}
.spot-v{font-size:1.3rem;font-weight:900;color:var(--accent2);margin:4px 0 3px;font-variant-numeric:tabular-nums;}
.spot-card.navy .spot-v{color:#fff;}
.spot-s{font-size:.78rem;color:var(--text-dim);line-height:1.4;}
.spot-card.navy .spot-s{color:rgba(245,240,232,.84);}

.whistle-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:0 0 22px;}
@media(max-width:900px){.whistle-strip{grid-template-columns:repeat(2,minmax(0,1fr));}}
@media(max-width:500px){.whistle-strip{grid-template-columns:1fr;}}
.ws-item{background:var(--bg-elev);border:1px solid var(--border);border-radius:12px;padding:10px 12px;text-align:center;text-decoration:none;color:inherit;display:block;}
.ws-item:hover{border-color:var(--accent2);}
.ws-k{font-size:.62rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--text-dim);}
.ws-v{font-size:.96rem;font-weight:900;color:var(--accent2);margin:2px 0;}
.ws-s{font-size:.73rem;color:var(--text-dim);}

.sec-h{font-family:"EB Garamond",Georgia,serif;font-size:1.55rem;font-weight:600;color:var(--accent2);margin:26px 0 10px;padding-bottom:6px;border-bottom:1.5px solid var(--border);display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;}
.sec-h small{font-family:inherit;font-size:.82rem;font-weight:500;color:var(--text-dim);}

.asgn-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(335px,1fr));gap:14px;margin:0 0 22px;}
@media(max-width:520px){.asgn-grid{grid-template-columns:1fr;}}
.asgn-card{display:flex;flex-direction:column;gap:8px;background:var(--bg-card);border:1px solid var(--border);border-top:3px solid var(--border);border-radius:16px;padding:15px 16px;color:inherit;box-shadow:var(--shadow-sm);transition:border-color .12s,transform .12s;}
.asgn-card.hot{border-top-color:#C9A84C;}
.asgn-card.cold{border-top-color:#1A2535;}
.asgn-card:hover{border-color:var(--accent2);transform:translateY(-1px);}
.ac-top{display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;font-size:.7rem;font-weight:800;color:var(--text-dim);text-transform:uppercase;}
.ac-badges{display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-end;}
.ac-match{display:flex;align-items:center;justify-content:center;gap:8px;font-weight:900;color:var(--accent2);font-size:1.05rem;text-decoration:none;padding:2px 0;}
.ac-match img{width:24px;height:24px;object-fit:contain;}
.odds-strip{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin:0;}
.os-chip{background:var(--bg-elev);border:1px solid var(--border);border-radius:8px;padding:3px 8px;font-size:.72rem;font-weight:700;color:var(--text);font-variant-numeric:tabular-nums;}
.os-chip b{color:var(--accent2);}
.ac-align{display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;padding:6px 10px;border-radius:10px;font-size:.77rem;font-weight:700;text-align:center;background:var(--bg-elev);color:var(--text);}
.ac-align.tailwind{background:rgba(47,110,74,.12);color:var(--good);}
.ac-align.headwind{background:rgba(166,58,46,.11);color:var(--danger);}
.crew-mini{width:100%;border-collapse:collapse;font-size:.75rem;margin-top:2px;}
.crew-mini th,.crew-mini td{padding:4px 5px;border-bottom:1px solid var(--border);text-align:left;font-variant-numeric:tabular-nums;}
.crew-mini th{font-size:.6rem;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim);font-weight:800;background:transparent;}
.crew-mini th.n,.crew-mini td.n{text-align:right;white-space:nowrap;}
.crew-mini tr:last-child td{border-bottom:0;}
.crew-mini a{color:var(--accent2);font-weight:800;text-decoration:none;}
.crew-mini a:hover{text-decoration:underline;}
.ac-foot{display:flex;flex-direction:column;gap:5px;padding-top:6px;border-top:1px dashed var(--border);font-size:.74rem;color:var(--text-dim);text-align:center;}
.ac-foot b{color:var(--text);}
.ac-props{background:#FBF5E4;border:1px solid #E7D8AC;border-radius:9px;padding:6px 9px;font-size:.73rem;color:#5E460E;text-align:center;}
.ac-props a{color:#1A2535;font-weight:800;text-decoration:none;}

.rb{display:inline-block;padding:2px 8px;border-radius:999px;font-size:.64rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;white-space:nowrap;}
.rb.home{background:rgba(47,110,74,.13);color:var(--good);}
.rb.road{background:rgba(166,58,46,.12);color:var(--danger);}
.rb.over{background:#FBF5E4;border:1px solid #E7D8AC;color:#8A6816;}
.rb.under{background:rgba(26,37,53,.10);color:var(--accent2);}
.rb.hot{background:rgba(196,81,34,.13);color:#A83A12;}
.rb.cold{background:rgba(36,89,140,.12);color:#1E4E79;}
.rb.neut{background:var(--bg-elev);color:var(--text-dim);}

.bt-box{background:linear-gradient(180deg,#FDFBF5 0%,var(--bg-card) 70px);border:1px solid #E7D8AC;border-radius:16px;padding:16px 18px;margin:0 0 22px;text-align:center;}
.bt-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(168px,1fr));gap:10px;margin-top:12px;}
.bt-item{background:var(--bg-card);border:1px solid var(--border);border-radius:11px;padding:10px 12px;text-align:center;}
.bt-item .bk{font-size:.62rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--text-dim);}
.bt-item .bv{font-size:1.12rem;font-weight:900;color:var(--accent2);margin-top:3px;font-variant-numeric:tabular-nums;}
.bt-item .bs{font-size:.72rem;color:var(--text-dim);margin-top:2px;}

.lookup-box{background:var(--bg-card);border:1px solid var(--border);border-top:3px solid var(--accent2);border-radius:16px;padding:16px 18px;margin:0 0 22px;box-shadow:var(--shadow-sm);}
.lookup-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;}
.lookup-head h3{font-family:"EB Garamond",Georgia,serif;font-size:1.3rem;margin:0;color:var(--accent2);}
.lookup-sel{border:1px solid var(--border);background:var(--bg);color:var(--text);border-radius:10px;padding:7px 12px;font-size:.86rem;font-weight:800;font-family:inherit;min-width:210px;}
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
.ga-play.conflict{background:rgba(245,158,11,.13);border-color:#F59E0B;}
.ga-conflict-tag{display:inline-block;margin-top:7px;padding:3px 8px;border-radius:6px;background:rgba(245,158,11,.22);border:1px solid rgba(245,158,11,.55);color:#FDE68A;font-size:.7rem;font-weight:800;line-height:1.3;}
.ga-align-tag{display:inline-block;margin-top:7px;padding:3px 8px;border-radius:6px;background:rgba(16,185,129,.18);border:1px solid rgba(16,185,129,.45);color:#A7F3D0;font-size:.7rem;font-weight:800;line-height:1.3;}
.ga-conflict-banner{background:rgba(245,158,11,.15);border:1px solid rgba(245,158,11,.55);border-radius:11px;padding:10px 13px;margin:0 0 11px;font-size:.82rem;color:#FEF3C7;line-height:1.48;}
.ga-conflict-banner b{color:#FCD34D;}
.ga-conflict-banner a{color:#FDE68A;font-weight:800;text-decoration:underline;}
.ga-play-k{font-size:.64rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#E4C878;}
.ga-play-v{font-size:1.08rem;font-weight:900;color:#fff;margin:4px 0 3px;}
.ga-play-s{font-size:.76rem;color:rgba(245,240,232,.84);line-height:1.4;}
.ga-notes{margin:0 0 11px;padding-left:18px;font-size:.82rem;color:rgba(245,240,232,.9);line-height:1.5;}
.ga-notes li{margin-bottom:3px;}
.ga-verdict{background:rgba(201,168,76,.14);border:1px solid rgba(201,168,76,.45);border-radius:11px;padding:10px 13px;font-size:.84rem;color:#fff;line-height:1.48;}
.ga-verdict b{color:#E4C878;}
.ac-analyze{margin-top:4px;border:1px solid var(--accent2);background:transparent;color:var(--accent2);border-radius:8px;padding:5px 10px;font-size:.73rem;font-weight:800;cursor:pointer;font-family:inherit;}
.ac-analyze:hover{background:var(--accent2);color:#fff;}

.tbl-shell{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;overflow:hidden;box-shadow:var(--shadow-sm);margin-bottom:16px;}
.tbl-scroll{overflow-x:auto;}
table.ref-tbl{width:100%;border-collapse:collapse;font-size:.84rem;}
table.ref-tbl th,table.ref-tbl td{padding:9px 10px;border-bottom:1px solid var(--border);text-align:left;vertical-align:middle;}
table.ref-tbl th{background:var(--bg-elev);font-size:.65rem;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:var(--text-dim);white-space:nowrap;user-select:none;}
table.ref-tbl th.sortable{cursor:pointer;}
table.ref-tbl th.sortable:hover{color:var(--accent2);}
table.ref-tbl th.num,table.ref-tbl td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;}
table.ref-tbl tbody tr:hover{background:#F8F4EC;}
table.ref-tbl tbody tr:last-child td{border-bottom:0;}
.pos{color:var(--good);font-weight:700;}
.neg{color:var(--danger);font-weight:700;}
.dtag{display:inline-block;font-size:.68rem;font-weight:800;padding:1px 5px;border-radius:5px;margin-left:3px;}
.dtag.up{background:rgba(196,81,34,.12);color:#A83A12;}
.dtag.dn{background:rgba(36,89,140,.12);color:#1E4E79;}
.mbar{width:54px;height:5px;background:var(--bg-elev);border-radius:999px;overflow:hidden;display:inline-block;vertical-align:middle;margin-left:6px;}
.mbar-f{height:100%;border-radius:999px;}
.hidden{display:none !important;}

.pct-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:0 0 18px;}
@media(max-width:860px){.pct-grid{grid-template-columns:repeat(2,minmax(0,1fr));}}
@media(max-width:500px){.pct-grid{grid-template-columns:1fr;}}
.pct-card{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:12px 14px;text-align:center;}
.pct-k{font-size:.64rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--text-dim);}
.pct-v{font-size:1.12rem;font-weight:900;color:var(--accent2);margin:3px 0 6px;font-variant-numeric:tabular-nums;}
.pct-track{height:7px;background:var(--bg-elev);border-radius:999px;overflow:hidden;margin:0 0 4px;}
.pct-fill{height:100%;background:linear-gradient(90deg,#1A2535,#C9A84C);border-radius:999px;}
.pct-s{font-size:.72rem;color:var(--text-dim);}

.asgn-banner{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:14px;background:var(--accent2);border-top:3px solid var(--accent);border-radius:16px;padding:16px 20px;margin:14px 0 18px;}
.other-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px;margin-top:10px;}
.other-ref{display:flex;justify-content:space-between;align-items:center;padding:8px 11px;border:1px solid var(--border);border-radius:10px;background:var(--bg-card);text-decoration:none;color:var(--text);font-size:.82rem;font-weight:700;}
.other-ref:hover{border-color:var(--accent2);}
@media(max-width:840px){.hide-md{display:none;}}
@media(max-width:560px){.hide-sm{display:none;}}
`;

function packView(o, lg) {
  if (!o) return null;
  const fDelta = o.avg_fouls != null && lg.avg_fouls != null ? Math.round((o.avg_fouls - lg.avg_fouls) * 10) / 10 : null;
  const ftaDelta = o.avg_fta != null && lg.avg_fta != null ? Math.round((o.avg_fta - lg.avg_fta) * 10) / 10 : null;
  const wTier = (fDelta != null && fDelta >= 1.2) || (ftaDelta != null && ftaDelta >= 1.8) ? "hot" : ((fDelta != null && fDelta <= -1.2) || (ftaDelta != null && ftaDelta <= -1.8) ? "cold" : "avg");
  return {
    n: o.n || 0,
    lean: o.lean === "home" ? "home_ats" : o.lean === "away" ? "road_ats" : "neutral",
    ouLean: o.ou_lean || "neutral",
    homeAts: o.home_ats || "—",
    homeAtsPct: o.home_ats_pct != null ? Number(o.home_ats_pct) : null,
    homeAtsU: o.home_ats_units != null ? Number(o.home_ats_units) : null,
    ou: o.over_under || "—",
    overPct: o.over_pct != null ? Number(o.over_pct) : null,
    overU: o.over_units != null ? Number(o.over_units) : null,
    ouDiff: o.avg_ou_diff != null ? Number(o.avg_ou_diff) : null,
    avgFouls: o.avg_fouls != null ? Number(o.avg_fouls) : null,
    fDelta,
    avgFta: o.avg_fta != null ? Number(o.avg_fta) : null,
    ftaDelta,
    hFtaDiff: o.avg_home_fta_diff != null ? Number(o.avg_home_fta_diff) : null,
    wTier
  };
}

function build() {
  const refPath = path.join(ROOT, "data", "nba", "referees.json");
  if (!fs.existsSync(refPath)) {
    console.log("No data/nba/referees.json found.");
    return;
  }
  const doc = JSON.parse(fs.readFileSync(refPath, "utf8"));
  const refMap = doc.referees || {};
  const lg = doc.league_avg || { avg_total_pts: 229.2, avg_fouls: 39.8, avg_fta: 46.5, avg_home_foul_diff: -0.4, avg_home_fta_diff: 0.6 };
  const todayDoc = doc.today || { date: "", games: [] };
  const todayGames = Array.isArray(todayDoc.games) ? todayDoc.games : [];
  const bt = doc.backtest || {};

  const refHref = name => `/nba/referees/${slugify(name)}/`;
  const workingTonight = new Set();
  for (const g of todayGames) for (const nm of g.crew || []) workingTonight.add(nm);

  const rows = Object.entries(refMap).map(([name, d]) => {
    const o = d.overall || {};
    const vAll = packView(o, lg);
    const vCur = packView((d.by_season || {})["2027"], lg);
    const vChief = packView(d.crew_chief, lg);
    const vL10 = packView(d.last10, lg);
    return {
      name,
      slug: slugify(name),
      href: refHref(name),
      ...vAll,
      homeMl: o.home_ml || "—",
      homeMlPct: o.home_ml_pct != null ? Number(o.home_ml_pct) : null,
      avgPts: o.avg_total_pts != null ? Number(o.avg_total_pts) : null,
      hFoulDiff: o.avg_home_foul_diff != null ? Number(o.avg_home_foul_diff) : null,
      foulsPctile: o.fouls_pctile ?? null,
      ftaPctile: o.fta_pctile ?? null,
      ptsPctile: o.pts_pctile ?? null,
      hFtaDiffPctile: o.home_fta_diff_pctile ?? null,
      favAts: o.home_fav_ats || "—",
      dogAts: o.home_dog_ats || "—",
      chief: d.crew_chief || null,
      last10: d.last10 || null,
      bySeason: d.by_season || {},
      teamSplits: d.team_splits || {},
      recent: d.recent_games || [],
      tonight: todayGames.find(g => (g.crew || []).includes(name)) || null,
      views: { all: vAll, cur: vCur, chief: vChief, l10: vL10 }
    };
  }).filter(r => r.n >= 15).sort((a, b) => (b.homeAtsPct ?? 0) - (a.homeAtsPct ?? 0));

  const qual = rows.filter(r => r.n >= 35);
  const mostHome = qual[0] || rows[0];
  const mostRoad = qual[qual.length - 1] || rows[rows.length - 1];
  const mostOver = qual.slice().sort((a, b) => (b.overPct ?? 0) - (a.overPct ?? 0))[0];
  const mostUnder = qual.slice().sort((a, b) => (a.overPct ?? 1) - (b.overPct ?? 1))[0];
  const hottestWhistle = qual.filter(r => r.avgFouls != null).sort((a, b) => b.avgFouls - a.avgFouls)[0];
  const coldestWhistle = qual.filter(r => r.avgFouls != null).sort((a, b) => a.avgFouls - b.avgFouls)[0];
  const topHomeFta = qual.filter(r => r.hFtaDiff != null).sort((a, b) => b.hFtaDiff - a.hFtaDiff)[0];

  const leanBadge = l => l === "home_ats" ? '<span class="rb home">Home ATS</span>' : l === "road_ats" ? '<span class="rb road">Road ATS</span>' : '<span class="rb neut">No reliable lean</span>';
  const ouBadge = l => l === "over" ? '<span class="rb over">Over Lean</span>' : l === "under" ? '<span class="rb under">Under Lean</span>' : "";
  const whistleBadge = (t, ftaDelta) => t === "hot"
    ? `<span class="rb hot">Hot Whistle${ftaDelta != null ? ` ${sgn1(ftaDelta)} FTA` : ""}</span>`
    : t === "cold"
      ? `<span class="rb cold">Let &rsquo;Em Play${ftaDelta != null ? ` ${sgn1(ftaDelta)} FTA` : ""}</span>`
      : "";

  // Sort tonight's games by biggest officiating signal (extreme crew/chief ATS, O/U, or hot/cold whistle first)
  const signalScore = g => {
    const cs = g.crew_stats || {};
    const ch = g.chief_stats || {};
    let sc = 0;
    if (g.lean !== "neutral") sc += 3;
    if (g.ou_lean !== "neutral") sc += 3;
    if (ch.lean && ch.lean !== "neutral") sc += 2;
    if (ch.ou_lean && ch.ou_lean !== "neutral") sc += 2;
    if (cs.whistle_tier === "hot" || cs.whistle_tier === "cold") sc += 2;
    return sc + Math.abs(cs.fouls_delta ?? 0) * 2 + Math.abs(cs.fta_delta ?? 0); // biggest whistle difference first
  };
  const sortedToday = todayGames.slice().sort((a, b) => signalScore(b) - signalScore(a));

  const assignCards = sortedToday.length
    ? `<div class="asgn-grid">${sortedToday.map(g => {
        const cs = g.crew_stats || {};
        const crewLean = g.lean === "home" ? "home_ats" : g.lean === "away" ? "road_ats" : "neutral";
        const href = gameHref(g.away, g.home, g.date || todayDoc.date);
        const mkt = g.market || null;
        const align = g.alignment || null;
        const members = Array.isArray(g.crew_members) && g.crew_members.length ? g.crew_members : (g.crew || []).map((nm, i) => ({ name: nm, role: i === 0 ? "CC" : "Ref" }));
        const oddsStrip = mkt && (mkt.home_spread != null || mkt.total != null || mkt.home_ml != null)
          ? `<div class="odds-strip">
              ${mkt.home_spread != null ? `<span class="os-chip">Spread <b>${esc(g.home)} ${spFmt(mkt.home_spread)}</b></span>` : ""}
              ${mkt.total != null ? `<span class="os-chip">O/U <b>${mkt.total}</b></span>` : ""}
              ${mkt.away_ml != null ? `<span class="os-chip">${esc(g.away)} <b>${mlFmt(mkt.away_ml)}</b></span>` : ""}
              ${mkt.home_ml != null ? `<span class="os-chip">${esc(g.home)} <b>${mlFmt(mkt.home_ml)}</b></span>` : ""}
            </div>`
          : "";
        const refLean = g.lean || (g.crew_stats && g.crew_stats.lean) || "neutral";
        const refSideTxt = refLean === "home" ? `Ref favors Home team (${esc(g.home)})` : refLean === "away" ? `Ref favors Away team (${esc(g.away)})` : "Ref: Neutral";
        const alignBar = align
          ? `<div class="ac-align ${esc(align.status)}">
              <span>Leo: <b>${esc(nick(align.leo_team))} ${Math.round(align.leo_prob * 100)}%</b></span>
              <span>&middot;</span>
              <span><b>${refSideTxt}</b>${align.basis === "chief" ? " (Chief)" : ""}</span>
            </div>`
          : "";
        const memberRows = members.map(m => {
          const found = rows.find(x => x.name === m.name);
          const atsCls = m.home_ats_pct != null ? (m.home_ats_pct >= 0.55 ? "pos" : m.home_ats_pct <= 0.45 ? "neg" : "") : "";
          const ovCls = m.over_pct != null ? (m.over_pct >= 0.55 ? "pos" : m.over_pct <= 0.45 ? "neg" : "") : "";
          return `<tr>
            <td>${found ? `<a href="${esc(found.href)}">${esc(m.name)}</a>` : `<b>${esc(m.name)}</b>`} <span class="dim">(${esc(m.role)})</span></td>
            <td class="n ${atsCls}">${m.home_ats_pct != null ? pct1(m.home_ats_pct) : "—"}</td>
            <td class="n ${ovCls}">${m.over_pct != null ? pct1(m.over_pct) : "—"}</td>
            <td class="n">${m.avg_fouls != null ? m.avg_fouls.toFixed(1) : "—"}</td>
            <td class="n">${m.avg_home_fta_diff != null ? sgn1(m.avg_home_fta_diff) : "—"}</td>
          </tr>`;
        }).join("");
        const cts = g.chief_team_splits || {};
        const teamNotes = [];
        if (cts.away && cts.away.n >= 2) teamNotes.push(`${esc(g.away)} w/ ${esc(g.crew_chief.split(" ").pop())}: <b>${esc(cts.away.ats)} ATS</b> (${esc(cts.away.ou)} O/U)`);
        if (cts.home && cts.home.n >= 2) teamNotes.push(`${esc(g.home)} w/ ${esc(g.crew_chief.split(" ").pop())}: <b>${esc(cts.home.ats)} ATS</b> (${esc(cts.home.ou)} O/U)`);
        const showProps = Array.isArray(g.prop_watch) && g.prop_watch.length && (cs.whistle_tier === "hot" || g.ou_lean === "over" || (g.chief_stats && g.chief_stats.ou_lean === "over"));
        const propBox = showProps
          ? `<div class="ac-props"><b>Whistle Prop Watch:</b> ${g.prop_watch.map(p => `${esc(p.player)} (${esc(p.team)} ${p.pts_proj} proj)`).join(" &middot; ")} &middot; <a href="/nba/tools/player-props/">Open Props &rarr;</a></div>`
          : "";
        return `<div class="asgn-card ${esc(cs.whistle_tier || "")}">
          <div class="ac-top"><span>${esc(g.date || todayDoc.date)}</span><div class="ac-badges">${leanBadge(crewLean)} ${ouBadge(g.ou_lean)} ${whistleBadge(cs.whistle_tier, cs.fta_delta)}</div></div>
          <a class="ac-match" href="${esc(href)}">
            <img src="${logo(g.away)}" alt="" width="24" height="24" loading="lazy">
            <span>${esc(nick(g.away))} @ ${esc(nick(g.home))}</span>
            <img src="${logo(g.home)}" alt="" width="24" height="24" loading="lazy">
          </a>
          ${oddsStrip}
          ${cs.expected_fouls != null ? `<div class="ac-props" style="margin-top:6px"><b>Expected whistle:</b> about ${cs.expected_fouls} fouls and ${cs.expected_fta} free throws (${sgn1(cs.fouls_delta)} fouls, ${sgn1(cs.fta_delta)} free throws vs the league)</div>` : ""}
          ${alignBar}
          <table class="crew-mini"><thead><tr><th>Official</th><th class="n">H-ATS</th><th class="n">Over%</th><th class="n">Fls</th><th class="n">H-FTA</th></tr></thead><tbody>${memberRows}</tbody></table>
          ${propBox}
          <div class="ac-foot">
            <div>${cs.avg_home_ats_pct != null
              ? `Crew Avg: Home ATS <b>${pct1(cs.avg_home_ats_pct)}</b> &middot; Over <b>${pct1(cs.avg_over_pct)}</b> &middot; <b>${cs.avg_fouls ?? "—"}</b> fls (${sgn1(cs.fouls_delta)}) &middot; <b>${cs.avg_fta ?? "—"}</b> FTA`
              : "Crew history building"}</div>
            ${teamNotes.length ? `<div>${teamNotes.join(" &middot; ")}</div>` : ""}
            <div><button type="button" class="ac-analyze" data-pick-game="${esc(g.matchup)}">Filter Crew &amp; Bet Analysis &rarr;</button></div>
          </div>
        </div>`;
      }).join("")}</div>`
    : `<div class="card small dim" style="text-align:center">NBA referee crews publish at 9:00 AM ET each game day on official.nba.com and sync here automatically.</div>`;

  const btHtml = bt.crew_ats_follow ? `<section class="bt-box" aria-label="Walk-forward backtest">
    <div style="font-size:.66rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#8A6816">Strictly Out-of-Sample Walk-Forward Backtest (${esc(doc.seasons)} &middot; ${doc.total_games_analyzed.toLocaleString()} Games)</div>
    <p style="margin:4px auto 0;max-width:780px;font-size:.82rem;color:var(--text-dim);line-height:1.45">How following each referee signal would have done, using only what was known before each game. None of these beat the price, which is why this page treats referee records as context and leads with the whistle.</p>
    <div class="bt-grid">
      <div class="bt-item"><div class="bk">3-Man Crew ATS</div><div class="bv">${esc(bt.crew_ats_follow.record)} (${pct1(bt.crew_ats_follow.pct)})</div><div class="bs">${uFmt(bt.crew_ats_follow.units)} &middot; &ge;54% / &le;46%</div></div>
      <div class="bt-item"><div class="bk">Crew Chief ATS</div><div class="bv">${esc(bt.chief_ats_follow.record)} (${pct1(bt.chief_ats_follow.pct)})</div><div class="bs">${uFmt(bt.chief_ats_follow.units)} &middot; chief &ge;55% / &le;45%</div></div>
      <div class="bt-item"><div class="bk">3-Man Crew O/U</div><div class="bv">${esc(bt.crew_ou_follow.record)} (${pct1(bt.crew_ou_follow.pct)})</div><div class="bs">${uFmt(bt.crew_ou_follow.units)} &middot; &ge;54% / &le;46%</div></div>
      ${bt.unanimous_ou_follow ? `<div class="bt-item"><div class="bk">Unanimous 3-Ref O/U</div><div class="bv">${esc(bt.unanimous_ou_follow.record)} (${pct1(bt.unanimous_ou_follow.pct)})</div><div class="bs">${uFmt(bt.unanimous_ou_follow.units)} &middot; all 3 same side</div></div>` : ""}
      ${bt.whistle_ou_follow ? `<div class="bt-item"><div class="bk">Whistle FTA O/U</div><div class="bv">${esc(bt.whistle_ou_follow.record)} (${pct1(bt.whistle_ou_follow.pct)})</div><div class="bs">${uFmt(bt.whistle_ou_follow.units)} &middot; &plusmn;1.5 FTA vs lg</div></div>` : ""}
      ${bt.chief_road_dog_fade ? `<div class="bt-item"><div class="bk">Road Chief vs Home Dog</div><div class="bv">${esc(bt.chief_road_dog_fade.record)} (${pct1(bt.chief_road_dog_fade.pct)})</div><div class="bs">${uFmt(bt.chief_road_dog_fade.units)} &middot; road fav ATS</div></div>` : ""}
    </div>
  </section>` : "";

  // Build compact client-side data payloads for (1) Season/Role table switcher, (2) Team x Referee lookup, (3) Game Filter + Crew Betting Analysis
  const tablePayload = rows.map(r => ({
    name: r.name,
    href: r.href,
    assigned: r.tonight ? 1 : 0,
    gameKey: r.tonight ? `${r.tonight.away} @ ${r.tonight.home}` : "",
    tnText: r.tonight ? `${r.tonight.away} @ ${r.tonight.home}` : "",
    tnHref: r.tonight ? gameHref(r.tonight.away, r.tonight.home, r.tonight.date || todayDoc.date) : "",
    views: r.views
  }));

  const gamesPayload = {};
  let trendCallByGid = {};
  let spotlightTrendsByGid = {};
  try {
    const tcDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "data/trends/calls/record.json"), "utf8"));
    for (const c of (tcDoc.calls || [])) {
      if (c.sport !== "nba") continue;
      if (c.status === "pending") { // a graded call is never shown as active (Lynold, 2026-12-19)
        trendCallByGid[String(c.gid)] = {
          market: c.market,
          team: c.team,
          line: c.line,
          label: c.label,
          title: c.trend_title,
          record: c.trend_record,
          pct: c.trend_pct
        };
      }
    }
  } catch {}
  try {
    const spDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "data/trends/daily-spotlight-nba.json"), "utf8"));
    const list = Array.isArray(spDoc.trends) ? spDoc.trends : (spDoc.spotlight ? [spDoc.spotlight] : []);
    for (const t of list) {
      for (const u of (t.upcoming || [])) {
        const k = String(u.gid);
        if (!spotlightTrendsByGid[k]) spotlightTrendsByGid[k] = [];
        spotlightTrendsByGid[k].push({
          market: t.market || "ats",
          team: u.team,
          title: t.title,
          record: `${t.w}-${t.l}${t.p ? "-" + t.p : ""}`,
          pct: t.pct,
          label: u.label
        });
      }
    }
  } catch {}

  for (const g of sortedToday) {
    const key = `${g.away} @ ${g.home}`;
    const members = (g.crew || []).map((nm, i) => {
      const found = rows.find(x => x.name === nm);
      return {
        name: nm,
        role: i === 0 ? "Crew Chief" : "Official",
        href: found ? found.href : refHref(nm),
        n: found ? found.n : 0,
        homeAts: found ? found.homeAts : "—",
        homeAtsPct: found ? found.homeAtsPct : null,
        ou: found ? found.ou : "—",
        overPct: found ? found.overPct : null,
        avgFouls: found ? found.avgFouls : null,
        fDelta: found ? found.fDelta : null,
        avgFta: found ? found.avgFta : null,
        ftaDelta: found ? found.ftaDelta : null,
        hFtaDiff: found ? found.hFtaDiff : null,
        lean: found ? found.lean : "neutral",
        ouLean: found ? found.ouLean : "neutral",
        wTier: found ? found.wTier : "avg"
      };
    });
    const gidStr = String(g.game_id || "");
    gamesPayload[key] = {
      key,
      gameId: gidStr,
      date: g.date || todayDoc.date,
      away: g.away,
      home: g.home,
      awayNick: nick(g.away),
      homeNick: nick(g.home),
      awayLogo: logo(g.away),
      homeLogo: logo(g.home),
      href: gameHref(g.away, g.home, g.date || todayDoc.date),
      crewChief: g.crew_chief,
      market: g.market || null,
      alignment: g.alignment || null,
      crewStats: g.crew_stats || null,
      chiefTeamSplits: g.chief_team_splits || null,
      propWatch: g.prop_watch || [],
      trendCall: trendCallByGid[gidStr] || null,
      activeTrends: (spotlightTrendsByGid[gidStr] || []).slice(0, 3),
      members
    };
  }
  const gameFilterOptions = sortedToday.map(g => {
    const key = `${g.away} @ ${g.home}`;
    return `<option value="${esc(key)}">${esc(nick(g.away))} @ ${esc(nick(g.home))} (${esc(key)})</option>`;
  }).join("");

  const teamLookupPayload = {};
  for (const abbr of Object.keys(NBA_NICKS).sort()) {
    const list = [];
    for (const r of rows) {
      const sp = r.teamSplits[abbr];
      if (!sp || sp.n < 3) continue;
      list.push({
        name: r.name, href: r.href, n: sp.n,
        ats: sp.ats, atsPct: sp.ats_pct ?? 0.5,
        ou: sp.ou, overPct: sp.over_pct ?? 0.5,
        ftaDiff: sp.fta_diff
      });
    }
    teamLookupPayload[abbr] = list;
  }

  const renderDeltaTag = (d, unit) => {
    if (d == null || Math.abs(d) < 0.8) return "";
    return `<span class="dtag ${d > 0 ? "up" : "dn"}">${d > 0 ? "+" : ""}${d.toFixed(1)}${unit || ""}</span>`;
  };
  const renderBar = (pct, goodColor, badColor) => {
    if (pct == null) return "";
    const w = Math.max(8, Math.min(100, Math.round(pct * 100)));
    const col = pct >= 0.55 ? goodColor : pct <= 0.45 ? badColor : "#A79E8D";
    return `<span class="mbar"><span class="mbar-f" style="width:${w}%;background:${col}"></span></span>`;
  };

  const tableRows = rows.map(r => {
    const atsCls = r.homeAtsPct >= 0.55 ? "pos" : r.homeAtsPct <= 0.45 ? "neg" : "";
    const ouCls = r.overPct >= 0.55 ? "pos" : r.overPct <= 0.45 ? "neg" : "";
    const hftCls = r.hFtaDiff != null ? (r.hFtaDiff >= 2.0 ? "pos" : r.hFtaDiff <= -1.0 ? "neg" : "") : "";
    const tnKey = r.tonight ? `${r.tonight.away} @ ${r.tonight.home}` : "";
    const tnCell = r.tonight
      ? `<a href="#ref-tbl" data-pick-game="${esc(tnKey)}" style="color:var(--accent2);font-weight:700">${esc(tnKey)}</a>`
      : '<span class="dim">—</span>';
    return `<tr data-lean="${esc(r.lean)}" data-ou="${esc(r.ouLean)}" data-wt="${esc(r.wTier)}" data-assigned="${r.tonight ? "1" : "0"}" data-game="${esc(tnKey)}" data-search="${esc(r.name.toLowerCase())}" data-name="${esc(r.name)}" data-n="${r.n}" data-atspct="${(r.homeAtsPct ?? 0).toFixed(4)}" data-atsu="${(r.homeAtsU ?? 0).toFixed(2)}" data-overpct="${(r.overPct ?? 0).toFixed(4)}" data-fouls="${(r.avgFouls ?? 0).toFixed(2)}" data-fta="${(r.avgFta ?? 0).toFixed(2)}" data-hftadiff="${(r.hFtaDiff ?? 0).toFixed(2)}">
      <td><a href="${esc(r.href)}" style="color:var(--accent2);font-weight:800">${esc(r.name)}</a></td>
      <td class="num">${r.n}</td>
      <td class="num"><span class="${atsCls}"><b>${esc(r.homeAts)}</b> (${pct1(r.homeAtsPct)})</span>${renderBar(r.homeAtsPct, "#2F6E4A", "#A63A2E")}</td>
      <td class="num ${r.homeAtsU > 0 ? "pos" : r.homeAtsU < 0 ? "neg" : ""}">${uFmt(r.homeAtsU)}</td>
      <td class="num ${ouCls}"><b>${esc(r.ou)}</b> (${pct1(r.overPct)})${r.ouDiff != null ? ` <span class="dim">${sgn1(r.ouDiff)}</span>` : ""}</td>
      <td class="num hide-md">${r.avgFouls != null ? r.avgFouls.toFixed(1) : "—"}${renderDeltaTag(r.fDelta, "")}</td>
      <td class="num hide-md">${r.avgFta != null ? r.avgFta.toFixed(1) : "—"}${renderDeltaTag(r.ftaDelta, "")}</td>
      <td class="num hide-md ${hftCls}">${r.hFtaDiff != null ? sgn1(r.hFtaDiff) : "—"}</td>
      <td>${leanBadge(r.lean)} ${ouBadge(r.ouLean)} ${whistleBadge(r.wTier, null)}</td>
      <td class="hide-sm">${tnCell}</td>
    </tr>`;
  }).join("");

  const title = `NBA Referee ATS Trends, Over/Under, Foul Rates & Home FTA Splits (${doc.seasons}) | Leo`;
  const desc = `Every active NBA referee's Home ATS, Over/Under margin, fouls/game, Home vs Road FTA differential, and Team x Referee records across ${doc.total_games_analyzed} games (${rows.length} officials), synced daily at 9 AM ET.`;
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
          { "@type": "Question", name: "Which NBA referees call the most fouls and free throws?", acceptedAnswer: { "@type": "Answer", text: hottestWhistle ? `${hottestWhistle.name} calls ${hottestWhistle.avgFouls.toFixed(1)} fouls/g (${sgn1(hottestWhistle.fDelta)} vs the ${lg.avg_fouls} league avg) and ${hottestWhistle.avgFta.toFixed(1)} FTA/g.` : "See the whistle tracker above." } },
          { "@type": "Question", name: "When are NBA referee assignments posted?", acceptedAnswer: { "@type": "Answer", text: "The NBA posts official three-man crew assignments at 9:00 AM Eastern Time every game day. Leo syncs those assignments automatically onto the NBA scoreboard, previews, and every matchup page." } }
        ]
      }
    ]
  };

  const teamOptions = Object.entries(NBA_NICKS).sort((a, b) => a[1].localeCompare(b[1])).map(([abbr, nm]) =>
    `<option value="${esc(abbr)}">${esc(nm)} (${esc(abbr)})</option>`
  ).join("");
  const defaultTeam = (sortedToday[0] && sortedToday[0].home) || "LAL";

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
    <p class="eyebrow">NBA Officiating Intelligence &middot; ${esc(doc.seasons)} &middot; ${doc.total_games_analyzed.toLocaleString()} Games &middot; ${rows.length} Active Officials</p>
    <h1>NBA Referee ATS Trends, Over/Under &amp; Whistle Intelligence</h1>
    <p class="subtitle">Every active NBA official&rsquo;s home ATS record, over/under record, foul and free throw rates, and team splits, with tonight&rsquo;s crews synced at 9:00 AM ET. Leo tests each signal before calling it a lean, and shows you which ones hold up.</p>
  </header>

  <section class="bt-box" aria-label="What the referee data says" style="text-align:left">
    <div style="font-size:.66rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#8A6816">What ${doc.total_games_analyzed.toLocaleString()} games say about referees</div>
    <ul style="margin:8px 0 0;padding-left:18px;font-size:.88rem;line-height:1.55;color:var(--text)">
      <li><b>Whistle is the real trait.</b> Fouls carry over from one stretch of an official&rsquo;s games to the next. Crews with the heaviest foul history called about 2 more fouls a game than the lightest crews, tested only on games after the history was known. Leo adjusts every whistle number for sample size.</li>
      <li><b>ATS records do not repeat.</b> An official&rsquo;s home ATS record in half his games says nothing about the other half. Following crew ATS records went ${esc((bt.crew_ats_follow || {}).record || "even")}.</li>
      <li><b>Over/under records repeat only weakly.</b> Following crew over/under records went ${esc((bt.crew_ou_follow || {}).record || "about even")}, short of what it takes to beat the price.</li>
      <li><b>So a lean is rare here.</b> A record is called a lean only with ${(doc.rule_thresholds || {}).min_games || 60}+ decided games and a result far enough from even that chance is an unlikely explanation. Most officials show &ldquo;No reliable lean&rdquo;, and that is the honest answer.</li>
    </ul>
  </section>

  <section class="spot-grid" aria-label="NBA referee ATS and O/U highlights">
    <a class="spot-card navy" href="${mostRoad ? esc(mostRoad.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Lowest Home ATS Record</span>
      <div class="spot-v">${mostRoad ? esc(mostRoad.name) : "—"}</div>
      <div class="spot-s">${mostRoad ? `Home ATS <b>${esc(mostRoad.homeAts)}</b> (${pct1(mostRoad.homeAtsPct)}) in ${mostRoad.n} GP &middot; ${uFmt(mostRoad.homeAtsU)}` : ""}</div>
    </a>
    <a class="spot-card" href="${mostHome ? esc(mostHome.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Highest Home ATS Record</span>
      <div class="spot-v">${mostHome ? esc(mostHome.name) : "—"}</div>
      <div class="spot-s">${mostHome ? `Home ATS <b>${esc(mostHome.homeAts)}</b> (${pct1(mostHome.homeAtsPct)}) in ${mostHome.n} GP &middot; ${uFmt(mostHome.homeAtsU)}` : ""}</div>
    </a>
    <a class="spot-card" href="${mostOver ? esc(mostOver.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Highest Over % Official</span>
      <div class="spot-v">${mostOver ? esc(mostOver.name) : "—"}</div>
      <div class="spot-s">${mostOver ? `O/U <b>${esc(mostOver.ou)}</b> (${pct1(mostOver.overPct)} Overs) &middot; ${sgn1(mostOver.ouDiff)} pts vs line` : ""}</div>
    </a>
    <a class="spot-card" href="${mostUnder ? esc(mostUnder.href) : url}" style="text-decoration:none;display:block">
      <span class="spot-k">Highest Under % Official</span>
      <div class="spot-v">${mostUnder ? esc(mostUnder.name) : "—"}</div>
      <div class="spot-s">${mostUnder ? `O/U <b>${esc(mostUnder.ou)}</b> (${pct1(mostUnder.overPct)} Overs) &middot; ${sgn1(mostUnder.ouDiff)} pts vs line` : ""}</div>
    </a>
  </section>

  <section class="whistle-strip" aria-label="Whistle volume extremes">
    <a class="ws-item" href="${hottestWhistle ? esc(hottestWhistle.href) : url}">
      <div class="ws-k">Hottest Whistle (Most Fouls)</div>
      <div class="ws-v">${hottestWhistle ? esc(hottestWhistle.name) : "—"}</div>
      <div class="ws-s">${hottestWhistle ? `${hottestWhistle.avgFouls.toFixed(1)} fls/g (${sgn1(hottestWhistle.fDelta)}) &middot; ${hottestWhistle.avgFta.toFixed(1)} FTA` : ""}</div>
    </a>
    <a class="ws-item" href="${coldestWhistle ? esc(coldestWhistle.href) : url}">
      <div class="ws-k">Let &rsquo;Em Play (Fewest Fouls)</div>
      <div class="ws-v">${coldestWhistle ? esc(coldestWhistle.name) : "—"}</div>
      <div class="ws-s">${coldestWhistle ? `${coldestWhistle.avgFouls.toFixed(1)} fls/g (${sgn1(coldestWhistle.fDelta)}) &middot; ${coldestWhistle.avgFta.toFixed(1)} FTA` : ""}</div>
    </a>
    <a class="ws-item" href="${topHomeFta ? esc(topHomeFta.href) : url}">
      <div class="ws-k">Biggest Home FTA Whistle</div>
      <div class="ws-v">${topHomeFta ? esc(topHomeFta.name) : "—"}</div>
      <div class="ws-s">${topHomeFta ? `${sgn1(topHomeFta.hFtaDiff)} Home FTA/g vs road &middot; ${esc(topHomeFta.homeAts)} ATS` : ""}</div>
    </a>
    <a class="ws-item" href="/nba/tools/player-props/">
      <div class="ws-k">NBA League Baseline</div>
      <div class="ws-v">${lg.avg_fouls} Fls &middot; ${lg.avg_fta} FTA</div>
      <div class="ws-s">${lg.avg_total_pts} pts/g &middot; ${sgn1(lg.avg_home_fta_diff)} Home FTA edge</div>
    </a>
  </section>

  <h2 class="sec-h"><span>NBA Referee Crew Assignments (${esc(todayDoc.date || "Latest Slate")})</span><small>Expected whistle for each crew &middot; 9:00 AM ET auto-sync</small></h2>
  ${assignCards}

  <section class="lookup-box" aria-label="Team by Referee Lookup">
    <div class="lookup-head">
      <div>
        <h3>Team &times; Referee Record Explorer</h3>
        <div style="font-size:.8rem;color:var(--text-dim)">Pick any NBA team to see their best &amp; worst ATS referees and biggest Free-Throw whistle edges (${esc(doc.seasons)}, min 3 GP).</div>
      </div>
      <select id="tm-sel" class="lookup-sel" aria-label="Select NBA team">${teamOptions}</select>
    </div>
    <div id="tm-out" class="lookup-grid"></div>
  </section>

  ${btHtml}

  <h2 class="sec-h" id="leaderboard"><span>Full ${esc(doc.seasons)} NBA Referee Leaderboard</span><small>Filter by game to generate a Spread, ML &amp; Total crew betting read</small></h2>
  <div class="mode-bar" role="tablist" aria-label="Sample view switcher">
    <button type="button" class="mode-btn active" data-mode="all">All (${esc(doc.seasons)})</button>
    <button type="button" class="mode-btn" data-mode="cur">2026-27 Season Only</button>
    <button type="button" class="mode-btn" data-mode="chief">As Crew Chief Only</button>
    <button type="button" class="mode-btn" data-mode="l10">Last 10 Games</button>
  </div>
  <div class="ref-bar">
    <div class="ref-pills">
      <button type="button" class="ref-pill active" data-rf="all">All (${rows.length})</button>
      <button type="button" class="ref-pill" data-rf="assigned">Working (${workingTonight.size})</button>
      <button type="button" class="ref-pill" data-rf="home_ats">Home ATS</button>
      <button type="button" class="ref-pill" data-rf="road_ats">Road ATS</button>
      <button type="button" class="ref-pill" data-rf="over">Over Lean</button>
      <button type="button" class="ref-pill" data-rf="under">Under Lean</button>
      <button type="button" class="ref-pill" data-rf="hot">Hot Whistle</button>
      <button type="button" class="ref-pill" data-rf="cold">Let &rsquo;Em Play</button>
    </div>
    <div class="ref-controls">
      <select id="game-flt" class="ref-select" aria-label="Filter by game">
        <option value="">All Games (${sortedToday.length} active)</option>
        ${gameFilterOptions}
      </select>
      <input id="ref-q" class="ref-search" type="search" placeholder="Search referee name…" aria-label="Search NBA referee">
    </div>
  </div>
  <div id="game-analysis" class="ga-box hidden" aria-live="polite"></div>
  <div class="tbl-shell"><div class="tbl-scroll">
    <table class="ref-tbl" id="ref-tbl">
      <thead><tr>
        <th class="sortable" data-k="name" data-dir="asc">Official</th>
        <th class="num sortable" data-k="n" data-dir="desc">GP</th>
        <th class="num sortable" data-k="atspct" data-dir="desc">Home ATS</th>
        <th class="num sortable" data-k="atsu" data-dir="desc">ATS Units</th>
        <th class="num sortable" data-k="overpct" data-dir="desc">Over / Under (Margin)</th>
        <th class="num sortable hide-md" data-k="fouls" data-dir="desc">Fouls/G</th>
        <th class="num sortable hide-md" data-k="fta" data-dir="desc">FTA/G</th>
        <th class="num sortable hide-md" data-k="hftadiff" data-dir="desc">H-FTA Diff</th>
        <th>Signal</th>
        <th class="hide-sm">Game</th>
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
  const DATA = ${JSON.stringify(tablePayload).replace(/</g, "\\u003c")};
  const REF_LEAGUE = ${JSON.stringify({ avg_fouls: lg.avg_fouls, avg_fta: lg.avg_fta })};
  const GAMES = ${JSON.stringify(gamesPayload).replace(/</g, "\\u003c")};
  const TEAMS = ${JSON.stringify(teamLookupPayload).replace(/</g, "\\u003c")};
  const DEFAULT_TM = ${JSON.stringify(defaultTeam)};
  const pct = v => v == null ? "—" : (v * 100).toFixed(1) + "%";
  const uFmt = v => v == null ? "—" : (v > 0 ? "+" : "") + Number(v).toFixed(2) + "u";
  const sgn1 = v => v == null ? "—" : (v > 0 ? "+" : "") + Number(v).toFixed(1);
  const spFmt = v => v == null ? "—" : (Number(v) > 0 ? "+" : "") + Number(v);
  const mlFmt = v => v == null ? "—" : (Number(v) > 0 ? "+" : "") + Math.round(Number(v));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));

  // 1. Team x Referee Explorer
  const tmSel = document.getElementById("tm-sel");
  const tmOut = document.getElementById("tm-out");
  function renderTeam(abbr) {
    if (!tmOut) return;
    const list = TEAMS[abbr] || [];
    if (!list.length) { tmOut.innerHTML = '<div class="dim">Not enough tracked games yet for this team.</div>'; return; }
    const bestAts = list.slice().sort((a,b) => b.atsPct - a.atsPct || b.n - a.n).slice(0, 5);
    const worstAts = list.slice().sort((a,b) => a.atsPct - b.atsPct || b.n - a.n).slice(0, 5);
    const bestFta = list.filter(x => x.ftaDiff != null).sort((a,b) => b.ftaDiff - a.ftaDiff).slice(0, 5);
    const col = (title, items, fmt) => '<div class="lookup-col"><h4>' + title + '</h4>' +
      items.map(x => '<div class="lk-row"><a href="' + esc(x.href) + '">' + esc(x.name) + '</a><span>' + fmt(x) + '</span></div>').join("") + '</div>';
    tmOut.innerHTML =
      col("Best Refs ATS (Min 3 GP)", bestAts, x => '<b class="pos">' + esc(x.ats) + '</b> (' + pct(x.atsPct) + ')') +
      col("Worst Refs ATS (Min 3 GP)", worstAts, x => '<b class="neg">' + esc(x.ats) + '</b> (' + pct(x.atsPct) + ')') +
      col("Biggest Team FTA Whistle Edge", bestFta, x => '<b class="' + (x.ftaDiff > 0 ? "pos" : "neg") + '">' + sgn1(x.ftaDiff) + ' FTA/g</b> <span class="dim">(' + x.n + ' GP)</span>');
  }
  if (tmSel) {
    tmSel.value = DEFAULT_TM;
    renderTeam(tmSel.value);
    tmSel.addEventListener("change", () => renderTeam(tmSel.value));
  }

  // 2. Game Filter + Dynamic Spread / ML / Total Crew Betting Analysis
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
    const mkt = g.market || {};
    const cs = g.crewStats || {};
    const align = g.alignment || null;
    const hSp = mkt.home_spread != null ? Number(mkt.home_spread) : null;
    const aSp = hSp != null ? -hSp : null;
    const tot = mkt.total != null ? Number(mkt.total) : null;
    const hMl = mkt.home_ml != null ? Number(mkt.home_ml) : null;
    const aMl = mkt.away_ml != null ? Number(mkt.away_ml) : null;

    // Score Spread, Total, and Moneyline transparently from the 3 officials + crew stats + Leo
    let spScore = 0, ouScore = 0;
    const spHomeReasons = [], spAwayReasons = [], ouOverReasons = [], ouUnderReasons = [], memberBullets = [];
    for (const m of g.members || []) {
      const isCC = m.role === "Crew Chief";
      const w = isCC ? 2.2 : 1.8;
      const traits = [];
      if (m.lean === "home_ats") { spScore += w; spHomeReasons.push(m.name + " Home ATS (" + m.homeAts + ", " + pct(m.homeAtsPct) + ")"); traits.push("<b>Home ATS lean</b> (" + m.homeAts + ", " + pct(m.homeAtsPct) + ")"); }
      else if (m.lean === "road_ats") { spScore -= w; spAwayReasons.push(m.name + " Road ATS (" + m.homeAts + " home, " + pct(m.homeAtsPct) + ")"); traits.push("<b>Road ATS lean</b> (" + m.homeAts + " home)"); }
      if (m.ouLean === "over") { ouScore += w; ouOverReasons.push(m.name + " Over lean (" + m.ou + ", " + pct(m.overPct) + ")"); traits.push("<b>Over lean</b> (" + m.ou + ", " + pct(m.overPct) + ")"); }
      else if (m.ouLean === "under") { ouScore -= w; ouUnderReasons.push(m.name + " Under lean (" + m.ou + ", " + pct(m.overPct) + ")"); traits.push("<b>Under lean</b> (" + m.ou + ", " + pct(m.overPct) + ")"); }
      if (m.wTier === "hot") { ouScore += 1.3; ouOverReasons.push(m.name + " Hot Whistle (" + (m.avgFouls != null ? m.avgFouls.toFixed(1) : "—") + " fls, " + (m.avgFta != null ? m.avgFta.toFixed(1) : "—") + " FTA)"); traits.push("<b>Hot Whistle</b> (" + (m.avgFouls != null ? m.avgFouls.toFixed(1) : "—") + " fls/g, " + (m.avgFta != null ? m.avgFta.toFixed(1) : "—") + " FTA/g)"); }
      else if (m.wTier === "cold") { ouScore -= 1.3; ouUnderReasons.push(m.name + " Let 'Em Play whistle (" + (m.avgFouls != null ? m.avgFouls.toFixed(1) : "—") + " fls)"); traits.push("<b>Let &rsquo;Em Play</b> (" + (m.avgFouls != null ? m.avgFouls.toFixed(1) : "—") + " fls/g)"); }
      if (m.hFtaDiff != null && m.hFtaDiff >= 1.8) traits.push("<b>" + sgn1(m.hFtaDiff) + " Home FTA edge</b>");
      else if (m.hFtaDiff != null && m.hFtaDiff <= -1.2) traits.push("<b>" + sgn1(m.hFtaDiff) + " Road FTA edge</b>");
      if (!traits.length) traits.push("Neutral profile (" + m.homeAts + " H-ATS, " + m.ou + " O/U)");
      memberBullets.push("<li><b>" + esc(m.name) + "</b> (" + esc(m.role) + "): " + traits.join(" &middot; ") + "</li>");
    }
    if (cs.avg_home_ats_pct != null) {
      if (cs.avg_home_ats_pct >= 0.54) spScore += 1.2;
      else if (cs.avg_home_ats_pct <= 0.46) spScore -= 1.2;
      else if (cs.avg_home_ats_pct >= 0.52) spScore += 0.5;
      else if (cs.avg_home_ats_pct <= 0.48) spScore -= 0.5;
    }
    if (cs.avg_home_fta_diff != null) {
      if (cs.avg_home_fta_diff >= 1.4) { spScore += 1.2; spHomeReasons.push("Crew gives home " + sgn1(cs.avg_home_fta_diff) + " FTA/g"); }
      else if (cs.avg_home_fta_diff <= -0.5) { spScore -= 1.2; spAwayReasons.push("Crew gives road " + sgn1(-cs.avg_home_fta_diff) + " FTA/g"); }
    }
    if (cs.whistle_tier === "hot") { ouScore += 1.4; ouOverReasons.push("Crew Hot Whistle (" + cs.avg_fouls + " fls, " + cs.avg_fta + " FTA)"); }
    else if (cs.whistle_tier === "cold") { ouScore -= 1.4; ouUnderReasons.push("Crew Let 'Em Play (" + cs.avg_fouls + " fls, " + cs.avg_fta + " FTA)"); }
    if (cs.avg_over_pct != null) {
      if (cs.avg_over_pct >= 0.54) ouScore += 1.2;
      else if (cs.avg_over_pct <= 0.46) ouScore -= 1.2;
    }
    const cts = g.chiefTeamSplits || {};
    if (cts.home && cts.home.n >= 3 && cts.home.ats_pct >= 0.65) {
      spScore += 1.0;
      spHomeReasons.push(g.homeNick + " are " + cts.home.ats + " ATS w/ " + g.crewChief);
    }
    if (cts.away && cts.away.n >= 3 && cts.away.ats_pct >= 0.65) {
      spScore -= 1.0;
      spAwayReasons.push(g.awayNick + " are " + cts.away.ats + " ATS w/ " + g.crewChief);
    }
    if (align && align.leo_prob >= 0.55) {
      if (align.leo_side === "home") { spScore += 1.1; spHomeReasons.push("Leo backs " + g.homeNick + " (" + Math.round(align.leo_prob * 100) + "%)"); }
      else { spScore -= 1.1; spAwayReasons.push("Leo backs " + g.awayNick + " (" + Math.round(align.leo_prob * 100) + "%)"); }
    }

    // Honest crew read (Lynold, 2026-12-19). The old point system turned 3 game team splits and 54% averages
    // into spread, total and moneyline calls; walk-forward those went 218-218 ATS and 263-246 on totals.
    // A side is now named only when the crew's pooled record clears the reliability bar set in
    // build-nba-referees.js (150+ crew games and 2 standard errors from even). Everything else is context.
    void spScore; void ouScore;
    const crewGames = cs.crew_games != null ? cs.crew_games : null;
    let spTitle = "No reliable ref lean", spStrong = false, spSide = null;
    let spSub = "Combined crew home ATS " + (cs.avg_home_ats_pct != null ? pct(cs.avg_home_ats_pct) : "n/a") + (crewGames ? " over " + crewGames + " official-games" : "") + ". Inside coin-flip range.";
    if (cs.lean === "home" || cs.lean === "away") {
      spSide = cs.lean; spStrong = true;
      spTitle = "Crew record leans " + (spSide === "home" ? g.homeNick + " (home)" : g.awayNick + " (road)");
      spSub = "Pooled home ATS " + pct(cs.avg_home_ats_pct) + " over " + crewGames + " official-games clears Leo's test. Context, not a call: ref ATS records have not repeated out of sample.";
    }
    let ouTitle = "No reliable ref lean", ouStrong = false, ouSide = null;
    let ouSub = "Combined crew over rate " + (cs.avg_over_pct != null ? pct(cs.avg_over_pct) : "n/a") + ". Inside coin-flip range.";
    if (cs.ou_lean === "over" || cs.ou_lean === "under") {
      ouSide = cs.ou_lean; ouStrong = true;
      ouTitle = "Crew record leans " + ouSide.toUpperCase() + (tot != null ? " " + tot : "");
      ouSub = "Pooled over rate " + pct(cs.avg_over_pct) + " over " + crewGames + " official-games clears Leo's test. Context, not a call.";
    }
    // Third box: the whistle, the one ref trait with some carry-over (adjusted for sample size).
    const lgF = REF_LEAGUE.avg_fouls, lgT = REF_LEAGUE.avg_fta;
    let mlTitle = "Average whistle expected", mlStrong = false;
    let mlSub = "This crew projects close to the league's " + lgF + " fouls and " + lgT + " free throws a game.";
    if (cs.expected_fouls != null && cs.expected_fta != null) {
      mlTitle = "About " + cs.expected_fouls + " fouls, " + cs.expected_fta + " free throws";
      mlSub = (cs.whistle_tier === "hot" ? "Heavier whistle than average" : cs.whistle_tier === "cold" ? "Lighter whistle than average" : "Close to average") +
        " (" + sgn1(cs.fouls_delta) + " fouls, " + sgn1(cs.fta_delta) + " free throws vs the league, adjusted for sample size).";
      mlStrong = cs.whistle_tier === "hot" || cs.whistle_tier === "cold";
    }
    const leoLine = align && align.leo_prob != null
      ? "Leo's own number: " + (align.leo_side === "home" ? g.homeNick : g.awayNick) + " " + Math.round(align.leo_prob * 100) + "% to win."
      : "";

    // Cross-page check against Leo Trends (Official Trend Call + active spotlight trends)
    const trendList = [];
    if (g.trendCall) trendList.push({ ...g.trendCall, isOfficial: true });
    for (const t of (g.activeTrends || [])) {
      if (!g.trendCall || t.title !== g.trendCall.title) trendList.push({ ...t, isOfficial: false });
    }
    let ouConflict = null, ouAlign = null, spConflict = null, spAlign = null;
    for (const tr of trendList) {
      if ((tr.market === "over" || tr.market === "under") && ouSide) {
        if (tr.market !== ouSide && !ouConflict) ouConflict = tr;
        else if (tr.market === ouSide && !ouAlign) ouAlign = tr;
      }
      if (tr.market === "ats" && spSide) {
        const trSide = tr.team === g.home ? "home" : (tr.team === g.away ? "away" : null);
        if (trSide && trSide !== spSide && !spConflict) spConflict = tr;
        else if (trSide && trSide === spSide && !spAlign) spAlign = tr;
      }
    }

    const spTag = spConflict
      ? '<div class="ga-conflict-tag">&#9888; Conflicts w/ ' + (spConflict.isOfficial ? "Official Trend Call" : "Leo Trend") + ': ' + esc(spConflict.title) + ' (' + esc(spConflict.record) + ')</div>'
      : (spAlign ? '<div class="ga-align-tag">&#10003; Aligns w/ ' + (spAlign.isOfficial ? "Official Trend Call" : "Leo Trend") + ' (' + esc(spAlign.record) + ')</div>' : '');
    const ouTag = ouConflict
      ? '<div class="ga-conflict-tag">&#9888; Conflicts w/ ' + (ouConflict.isOfficial ? "Official Trend Call" : "Leo Trend") + ': ' + esc(ouConflict.market.toUpperCase()) + (tot != null ? " " + tot : "") + ' (' + esc(ouConflict.record) + ')</div>'
      : (ouAlign ? '<div class="ga-align-tag">&#10003; Aligns w/ ' + (ouAlign.isOfficial ? "Official Trend Call" : "Leo Trend") + ' (' + esc(ouAlign.record) + ')</div>' : '');

    const conflictMsgs = [];
    if (ouConflict) {
      conflictMsgs.push(
        "<b>Total Conflict:</b> This referee crew leans <b>" + esc(ouTitle) + "</b>, while " +
        (ouConflict.isOfficial ? "Leo&rsquo;s Official Trend Call" : "an active Leo Trend") +
        " is <b>" + esc(ouConflict.market.toUpperCase()) + (tot != null ? " " + tot : "") + "</b> (" +
        esc(ouConflict.title) + ", " + esc(ouConflict.record) + ", " + esc(ouConflict.pct) + "%). A ref record is context only."
      );
    }
    if (spConflict) {
      conflictMsgs.push(
        "<b>Spread Conflict:</b> This referee crew leans <b>" + esc(spTitle) + "</b>, while " +
        (spConflict.isOfficial ? "Leo&rsquo;s Official Trend Call" : "an active Leo Trend") +
        " backs <b>" + esc(spConflict.team) + " ATS</b> (" + esc(spConflict.title) + ", " + esc(spConflict.record) + ")."
      );
    }
    const conflictBanner = conflictMsgs.length
      ? '<div class="ga-conflict-banner">&#9888; <b>Cross-Page Signal Conflict:</b> ' + conflictMsgs.join(" ") + ' <a href="/nba/trends/">View NBA Trends &rarr;</a></div>'
      : '';

    // Bottom line: what the crew tells you and what it does not.
    const whistleTxt = cs.expected_fouls != null
      ? "Expect about <b>" + cs.expected_fouls + " fouls</b> and <b>" + cs.expected_fta + " free throws</b>" + (cs.whistle_tier === "hot" ? ", a heavier whistle than average" : cs.whistle_tier === "cold" ? ", a lighter whistle than average" : ", close to average") + "."
      : "No whistle estimate for this crew yet.";
    const leanTxt = (spSide || ouSide)
      ? " The crew's record clears Leo's reliability test on " + [spSide ? "the spread" : "", ouSide ? "the total" : ""].filter(Boolean).join(" and ") + ", which is context, not a call."
      : " No spread or total lean: this crew's records are inside coin-flip range.";
    const verdict = "<b>What this crew tells you (" + esc(g.key) + "):</b> " + whistleTxt + leanTxt + (leoLine ? " " + esc(leoLine) : "") +
      (conflictMsgs.length ? " A Leo trend on this game points the other way from the crew's record." : "");

    const lineChips = [
      hSp != null ? '<span class="ga-chip">Spread <b>' + esc(g.home) + ' ' + spFmt(hSp) + '</b></span>' : "",
      tot != null ? '<span class="ga-chip">Total <b>O/U ' + tot + '</b></span>' : "",
      aMl != null ? '<span class="ga-chip">' + esc(g.away) + ' ML <b>' + mlFmt(aMl) + '</b></span>' : "",
      hMl != null ? '<span class="ga-chip">' + esc(g.home) + ' ML <b>' + mlFmt(hMl) + '</b></span>' : "",
      align ? '<span class="ga-chip">Leo <b>' + esc(align.leo_team) + ' ' + Math.round(align.leo_prob * 100) + '%</b></span>' : ""
    ].filter(Boolean).join("");

    gaBox.classList.remove("hidden");
    gaBox.innerHTML =
      '<div class="ga-head">' +
        '<div><div class="ga-eyebrow">Crew Read &middot; ' + esc(g.date) + '</div>' +
        '<div class="ga-title"><img src="' + esc(g.awayLogo) + '" alt=""><span>' + esc(g.awayNick) + ' @ ' + esc(g.homeNick) + '</span><img src="' + esc(g.homeLogo) + '" alt=""></div></div>' +
        '<div class="ga-actions"><a class="ga-btn gold" href="' + esc(g.href) + '">Full Matchup Page &rarr;</a><button type="button" class="ga-btn" id="ga-clear">Clear Filter &times;</button></div>' +
      '</div>' +
      (lineChips ? '<div class="ga-lines">' + lineChips + '</div>' : '') +
      '<div class="ga-grid">' +
        '<div class="ga-play' + (spConflict ? ' conflict' : (spStrong ? ' strong' : '')) + '"><div class="ga-play-k">Spread Read</div><div class="ga-play-v">' + esc(spTitle) + '</div><div class="ga-play-s">' + esc(spSub) + '</div>' + spTag + '</div>' +
        '<div class="ga-play' + (ouConflict ? ' conflict' : (ouStrong ? ' strong' : '')) + '"><div class="ga-play-k">Total (O/U) Read</div><div class="ga-play-v">' + esc(ouTitle) + '</div><div class="ga-play-s">' + esc(ouSub) + '</div>' + ouTag + '</div>' +
        '<div class="ga-play' + (mlStrong ? ' strong' : '') + '"><div class="ga-play-k">Expected Whistle</div><div class="ga-play-v">' + esc(mlTitle) + '</div><div class="ga-play-s">' + esc(mlSub) + '</div></div>' +
      '</div>' +
      conflictBanner +
      '<ul class="ga-notes">' + memberBullets.join("") + '</ul>' +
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
    if (scrollToPanel && gaBox && gameKey) {
      gaBox.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  const badgeHtml = (v) => {
    const b1 = v.lean === "home_ats" ? '<span class="rb home">Home ATS</span>' : v.lean === "road_ats" ? '<span class="rb road">Road ATS</span>' : '<span class="rb neut">Neutral</span>';
    const b2 = v.ouLean === "over" ? ' <span class="rb over">Over Lean</span>' : v.ouLean === "under" ? ' <span class="rb under">Under Lean</span>' : "";
    const b3 = v.wTier === "hot" ? ' <span class="rb hot">Hot Whistle</span>' : v.wTier === "cold" ? ' <span class="rb cold">Let &rsquo;Em Play</span>' : "";
    return b1 + b2 + b3;
  };
  const dtag = d => (d == null || Math.abs(d) < 0.8) ? "" : '<span class="dtag ' + (d > 0 ? "up" : "dn") + '">' + (d > 0 ? "+" : "") + d.toFixed(1) + '</span>';
  const mbar = p => {
    if (p == null) return "";
    const w = Math.max(8, Math.min(100, Math.round(p * 100)));
    const col = p >= 0.55 ? "#2F6E4A" : p <= 0.45 ? "#A63A2E" : "#A79E8D";
    return '<span class="mbar"><span class="mbar-f" style="width:' + w + '%;background:' + col + '"></span></span>';
  };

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
      if (flt === "hot" && v.wTier !== "hot") continue;
      if (flt === "cold" && v.wTier !== "cold") continue;
      if (q && !row.name.toLowerCase().includes(q)) continue;
      list.push({ row, v });
    }
    const valOf = ({ row, v }) => {
      if (sk === "name") return row.name;
      if (sk === "n") return v.n;
      if (sk === "atspct") return v.homeAtsPct ?? -1;
      if (sk === "atsu") return v.homeAtsU ?? -999;
      if (sk === "overpct") return v.overPct ?? -1;
      if (sk === "fouls") return v.avgFouls ?? -1;
      if (sk === "fta") return v.avgFta ?? -1;
      if (sk === "hftadiff") return v.hFtaDiff ?? -999;
      return v.homeAtsPct ?? -1;
    };
    list.sort((a, b) => {
      const av = valOf(a), bv = valOf(b);
      if (typeof av === "string") return asc ? av.localeCompare(bv) : bv.localeCompare(av);
      return asc ? av - bv : bv - av;
    });
    tbody.innerHTML = list.map(({ row, v }) => {
      const atsCls = v.homeAtsPct >= 0.55 ? "pos" : v.homeAtsPct <= 0.45 ? "neg" : "";
      const ouCls = v.overPct >= 0.55 ? "pos" : v.overPct <= 0.45 ? "neg" : "";
      const uCls = v.homeAtsU > 0 ? "pos" : v.homeAtsU < 0 ? "neg" : "";
      const hftCls = v.hFtaDiff != null ? (v.hFtaDiff >= 2.0 ? "pos" : v.hFtaDiff <= -1.0 ? "neg" : "") : "";
      const tnCell = row.tnText ? '<a href="#leaderboard" data-pick-game="' + esc(row.gameKey) + '" style="color:var(--accent2);font-weight:700">' + esc(row.tnText) + '</a>' : '<span class="dim">—</span>';
      return '<tr>' +
        '<td><a href="' + esc(row.href) + '" style="color:var(--accent2);font-weight:800">' + esc(row.name) + '</a></td>' +
        '<td class="num">' + v.n + '</td>' +
        '<td class="num"><span class="' + atsCls + '"><b>' + esc(v.homeAts) + '</b> (' + pct(v.homeAtsPct) + ')</span>' + mbar(v.homeAtsPct) + '</td>' +
        '<td class="num ' + uCls + '">' + uFmt(v.homeAtsU) + '</td>' +
        '<td class="num ' + ouCls + '"><b>' + esc(v.ou) + '</b> (' + pct(v.overPct) + ')' + (v.ouDiff != null ? ' <span class="dim">' + sgn1(v.ouDiff) + '</span>' : '') + '</td>' +
        '<td class="num hide-md">' + (v.avgFouls != null ? v.avgFouls.toFixed(1) : "—") + dtag(v.fDelta) + '</td>' +
        '<td class="num hide-md">' + (v.avgFta != null ? v.avgFta.toFixed(1) : "—") + dtag(v.ftaDelta) + '</td>' +
        '<td class="num hide-md ' + hftCls + '">' + (v.hFtaDiff != null ? sgn1(v.hFtaDiff) : "—") + '</td>' +
        '<td>' + badgeHtml(v) + '</td>' +
        '<td class="hide-sm">' + tnCell + '</td>' +
      '</tr>';
    }).join("") || '<tr><td colspan="10" style="text-align:center;padding:18px;color:var(--text-dim)">No officials match this filter in the selected view.</td></tr>';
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

  const outDir = path.join(ROOT, "nba", "referees");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "index.html"), html);

  // Build 10x individual SEO profile pages (/nba/referees/<slug>/index.html)
  let profileCount = 0;
  for (const r of rows) {
    const pTitle = `${r.name} NBA Referee ATS Record, Over/Under, Foul & FTA Splits | Leo`;
    const pDesc = `${r.name} NBA referee betting trends (${doc.seasons}): Home ATS ${r.homeAts} (${pct1(r.homeAtsPct)}), Over/Under ${r.ou} (${pct1(r.overPct)} Overs), ${r.avgFouls ?? "—"} fouls/g, ${sgn1(r.hFtaDiff)} Home FTA diff across ${r.n} games.`;

    const splitSummaryRows = [];
    for (const [yr, sv] of Object.entries(r.bySeason).sort((a, b) => Number(b[0]) - Number(a[0]))) {
      splitSummaryRows.push({ label: `${Number(yr) - 1}-${String(yr).slice(-2)} Season`, sv });
    }
    if (r.chief && r.chief.n) splitSummaryRows.push({ label: "As Crew Chief", sv: r.chief });
    if (r.last10 && r.last10.n) splitSummaryRows.push({ label: "Last 10 Games", sv: r.last10 });

    const seasonRows = splitSummaryRows.map(({ label, sv }) => `<tr>
      <td><b>${esc(label)}</b></td>
      <td class="num">${sv.n}</td>
      <td class="num">${esc(sv.home_ats)} (${pct1(sv.home_ats_pct)})</td>
      <td class="num ${sv.home_ats_units > 0 ? "pos" : sv.home_ats_units < 0 ? "neg" : ""}">${uFmt(sv.home_ats_units)}</td>
      <td class="num">${esc(sv.over_under)} (${pct1(sv.over_pct)})</td>
      <td class="num">${sv.avg_fouls != null ? sv.avg_fouls.toFixed(1) : "—"}</td>
      <td class="num">${sv.avg_home_fta_diff != null ? sgn1(sv.avg_home_fta_diff) : "—"}</td>
    </tr>`).join("");

    const teamSplitRows = Object.entries(r.teamSplits || {})
      .sort((a, b) => b[1].n - a[1].n || (b[1].ats_pct ?? 0) - (a[1].ats_pct ?? 0))
      .slice(0, 15)
      .map(([tm, sp]) => `<tr>
        <td><b>${esc(nick(tm))}</b> <span class="dim">(${esc(tm)})</span></td>
        <td class="num">${sp.n}</td>
        <td class="num">${esc(sp.su)}</td>
        <td class="num ${sp.ats_pct >= 0.6 ? "pos" : sp.ats_pct <= 0.4 ? "neg" : ""}"><b>${esc(sp.ats)}</b> (${pct1(sp.ats_pct)})</td>
        <td class="num">${esc(sp.ou)} (${pct1(sp.over_pct)})</td>
        <td class="num ${sp.fta_diff != null ? (sp.fta_diff >= 2 ? "pos" : sp.fta_diff <= -2 ? "neg" : "") : ""}">${sp.fta_diff != null ? sgn1(sp.fta_diff) : "—"}</td>
      </tr>`).join("");

    const gameRows = r.recent.slice(0, 20).map(g => {
      const atsPill = g.ats_res === "H" ? '<span class="rb home">Home Cover</span>' : g.ats_res === "A" ? '<span class="rb road">Road Cover</span>' : g.ats_res === "P" ? '<span class="rb neut">Push</span>' : "—";
      const ouPill = g.ou_res === "O" ? '<span class="rb over">Over</span>' : g.ou_res === "U" ? '<span class="rb under">Under</span>' : g.ou_res === "P" ? '<span class="rb neut">Push</span>' : "—";
      const flStr = g.away_fouls != null && g.home_fouls != null ? `${g.fouls} <span class="dim">(${g.away_fouls}-${g.home_fouls})</span>` : (g.fouls != null ? String(g.fouls) : "—");
      const ftaStr = g.away_fta != null && g.home_fta != null ? `${g.fta} <span class="dim">(${g.away_fta}-${g.home_fta})</span>` : (g.fta != null ? String(g.fta) : "—");
      return `<tr>
        <td>${esc(g.date)}</td>
        <td><a href="${esc(gameHref(g.away, g.home, g.date))}" style="color:var(--accent2);font-weight:700">${esc(nick(g.away))} @ ${esc(nick(g.home))}</a></td>
        <td class="num">${g.as}-${g.hs}</td>
        <td class="num">${g.home_spread != null ? spFmt(g.home_spread) : "—"}</td>
        <td>${atsPill}</td>
        <td class="num">${g.total != null ? g.total : "—"}</td>
        <td>${ouPill}</td>
        <td class="num hide-md">${flStr}</td>
        <td class="num hide-md">${ftaStr}</td>
        <td class="hide-sm">${esc(g.role)}</td>
      </tr>`;
    }).join("");

    const assignBanner = r.tonight ? `<div class="asgn-banner">
      <div>
        <div class="spot-k" style="color:#E4C878">Active Assignment &middot; ${esc(r.tonight.date || todayDoc.date)}</div>
        <div style="font-family:'EB Garamond',Georgia,serif;font-size:1.55rem;font-weight:600;color:#fff;margin:2px 0 4px">${esc(nick(r.tonight.away))} at ${esc(nick(r.tonight.home))}</div>
        <div style="font-size:.84rem;color:rgba(245,240,232,.82)">Crew: ${esc((r.tonight.crew || []).join(" · "))}</div>
      </div>
      <a href="${esc(gameHref(r.tonight.away, r.tonight.home, r.tonight.date || todayDoc.date))}" style="background:#C9A84C;color:#141D29;padding:10px 16px;border-radius:10px;font-weight:900;font-size:.86rem;text-decoration:none;white-space:nowrap">View Matchup &amp; Odds &rarr;</a>
    </div>` : "";

    const pctCard = (k, val, pctl, sub) => `<div class="pct-card">
      <div class="pct-k">${k}</div>
      <div class="pct-v">${val}</div>
      <div class="pct-track"><div class="pct-fill" style="width:${pctl != null ? Math.max(5, pctl) : 50}%"></div></div>
      <div class="pct-s">${pctl != null ? `${pctl}th percentile` : "Building"} &middot; ${sub}</div>
    </div>`;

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
    <p class="eyebrow">NBA Official Intelligence Profile &middot; ${esc(doc.seasons)}</p>
    <h1>${esc(r.name)} NBA Referee Trends</h1>
    <p class="subtitle">Home ATS, Over/Under margin, foul volume, and Home vs. Road FTA splits across ${r.n} tracked NBA games. ${leanBadge(r.lean)} ${ouBadge(r.ouLean)} ${whistleBadge(r.wTier, r.ftaDelta)}</p>
  </header>
  ${assignBanner}
  <section class="spot-grid">
    <div class="spot-card navy"><span class="spot-k">Home ATS (${r.n} GP)</span><div class="spot-v">${esc(r.homeAts)} (${pct1(r.homeAtsPct)})</div><div class="spot-s">Units: ${uFmt(r.homeAtsU)} &middot; Fav ${esc(r.favAts)} / Dog ${esc(r.dogAts)}</div></div>
    <div class="spot-card"><span class="spot-k">Over / Under</span><div class="spot-v">${esc(r.ou)} (${pct1(r.overPct)})</div><div class="spot-s">Over units: ${uFmt(r.overU)} &middot; ${sgn1(r.ouDiff)} pts vs total</div></div>
    <div class="spot-card"><span class="spot-k">Home vs Road Whistle</span><div class="spot-v">${r.hFtaDiff != null ? sgn1(r.hFtaDiff) + " H-FTA" : "—"}</div><div class="spot-s">${r.hFoulDiff != null ? sgn1(r.hFoulDiff) + " Home foul diff" : "Home minus Away"} (lg: ${sgn1(lg.avg_home_fta_diff)} FTA)</div></div>
    <div class="spot-card"><span class="spot-k">Home Moneyline</span><div class="spot-v">${esc(r.homeMl)} (${pct1(r.homeMlPct)})</div><div class="spot-s">${r.chief ? `As Crew Chief: ${esc(r.chief.home_ats)} ATS (${r.chief.n} GP)` : "All crew appearances"}</div></div>
  </section>

  <h2 class="sec-h">Whistle Profile &amp; League Percentiles</h2>
  <section class="pct-grid">
    ${pctCard("Fouls / Game", r.avgFouls != null ? r.avgFouls.toFixed(1) : "—", r.foulsPctile, `lg avg ${lg.avg_fouls}`)}
    ${pctCard("Free Throws / Game", r.avgFta != null ? r.avgFta.toFixed(1) : "—", r.ftaPctile, `lg avg ${lg.avg_fta}`)}
    ${pctCard("Total Points / Game", r.avgPts != null ? r.avgPts.toFixed(1) : "—", r.ptsPctile, `lg avg ${lg.avg_total_pts}`)}
    ${pctCard("Home FTA Advantage", r.hFtaDiff != null ? sgn1(r.hFtaDiff) : "—", r.hFtaDiffPctile, `lg avg ${sgn1(lg.avg_home_fta_diff)}`)}
  </section>

  <h2 class="sec-h">Season, Crew Chief &amp; Recent Form Splits</h2>
  <div class="tbl-shell"><div class="tbl-scroll"><table class="ref-tbl"><thead><tr><th>Split</th><th class="num">GP</th><th class="num">Home ATS</th><th class="num">ATS Units</th><th class="num">Over / Under</th><th class="num">Fouls/G</th><th class="num">H-FTA Diff</th></tr></thead><tbody>${seasonRows}</tbody></table></div></div>

  ${teamSplitRows ? `<h2 class="sec-h">Team-by-Team Records With ${esc(r.name)}</h2>
  <div class="tbl-shell"><div class="tbl-scroll"><table class="ref-tbl"><thead><tr><th>Team</th><th class="num">GP</th><th class="num">SU</th><th class="num">Team ATS</th><th class="num">O/U</th><th class="num">Team FTA Diff</th></tr></thead><tbody>${teamSplitRows}</tbody></table></div></div>` : ""}

  <h2 class="sec-h">Recent Tracked Games (Graded ATS, O/U &amp; Boxscore Whistle)</h2>
  <div class="tbl-shell"><div class="tbl-scroll"><table class="ref-tbl"><thead><tr><th>Date</th><th>Matchup</th><th class="num">Score</th><th class="num">H-Line</th><th>ATS</th><th class="num">Total</th><th>O/U</th><th class="num hide-md">Fouls (A-H)</th><th class="num hide-md">FTA (A-H)</th><th class="hide-sm">Role</th></tr></thead><tbody>${gameRows}</tbody></table></div></div>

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
  try { require("./build-officiating-feeds").build(); } catch (e) {}
  console.log(`Built 10x /nba/referees/ hub + ${profileCount} NBA official profile pages.`);
}

build();
