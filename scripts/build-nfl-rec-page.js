#!/usr/bin/env node
/**
 * Build the NFL WR1 / WR2 Receiving Yards Props & Official Calls hub:
 *   /nfl/receiving-yards/index.html
 *
 * Sister page to /nfl/anytime-touchdowns/ (Lynold, 2026-12-03):
 *   - Official WR1/WR2 Receiving Yards Calls (up to 5/day, 10-30 yd gap, -135 to +150,
 *     WR1 priority, frozen at first kickoff) with real-time Sunday boxscore tracker
 *     (js/live-props.js -> LeoLiveProps.watchNflRec).
 *   - Full WR1/WR2 receiving yards projections table (leo-nflprop-v3: expected targets,
 *     EB-shrunk YPT, opponent pass adjustment, market line, and yardage gap) with
 *     instant search, depth filter (WR1/WR2), and matchup links.
 *   - Public Official Calls record since Dec 6 + FAQPage JSON-LD.
 *
 * Usage: node scripts/build-nfl-rec-page.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const TEAMS = require("./lib/nfl-teams");
const URLS = require("./lib/nfl-urls");
const REC_CALLS = require("./lib/nfl-rec-calls");
const PROPS_MODEL = require("./lib/nfl-props-model");
// Heavy-Juice Fades removed (Lynold, 2026-12-21)
const { staticNav, staticFooter } = require("./lib/static-chrome");

const ROOT = path.join(__dirname, "..");
const NFL_DIR = path.join(ROOT, "data/nfl");
const OUT_FILE = path.join(ROOT, "nfl/receiving-yards/index.html");
const SEASON = 2026;

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return null; } };
const norm = s => String(s || "").toLowerCase().replace(/[^a-z]/g, "").replace(/(jr|sr|ii|iii|iv|v)$/, "");
const etToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

function niceDate(d) {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

function loadUpcomingSlate() {
  const today = etToday();
  // Collect dates from props-<date>.json and props-early/<date>.json within [today - 1, today + 8]
  const minD = new Date(Date.parse(today + "T12:00:00Z") - 864e5).toISOString().slice(0, 10);
  const maxD = new Date(Date.parse(today + "T12:00:00Z") + 8 * 864e5).toISOString().slice(0, 10);

  const byDate = new Map();
  const allByDate = new Map();
  const earlyDir = path.join(NFL_DIR, "props-early");
  if (fs.existsSync(earlyDir)) {
    for (const f of fs.readdirSync(earlyDir).filter(x => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort()) {
      const dt = f.slice(0, 10);
      if (dt < minD || dt > maxD) continue;
      const doc = readJson(path.join(earlyDir, f));
      const full = doc && Array.isArray(doc.props) ? doc.props : [];
      const arr = full.filter(p => p.market === "WR_REC_YARDS");
      if (arr.length) byDate.set(dt, { date: dt, early: true, props: arr });
      if (full.length) allByDate.set(dt, full);
    }
  }
  for (const f of fs.readdirSync(NFL_DIR).filter(x => /^props-\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort()) {
    const dt = f.slice(6, 16);
    if (dt < minD || dt > maxD) continue;
    const full = readJson(path.join(NFL_DIR, f)) || [];
    const arr = full.filter(p => p.market === "WR_REC_YARDS");
    if (arr.length) byDate.set(dt, { date: dt, early: false, props: arr });
    if (full.length) allByDate.set(dt, full);
  }

  // Pick the active NFL week (prefer upcoming Sunday/Monday dates >= today, fallback to latest available)
  const dates = [...byDate.keys()].sort();
  const upcoming = dates.filter(d => d >= today);
  const activeDates = upcoming.length ? upcoming : dates.slice(-2);

  // Determine week number from matchups files
  let weekNum = null;
  const rows = [];
  for (const dt of activeDates) {
    const entry = byDate.get(dt);
    const mDoc = readJson(path.join(NFL_DIR, "matchups", `${dt}.json`));
    if (Array.isArray(mDoc) && mDoc[0] && mDoc[0].week && weekNum == null) weekNum = mDoc[0].week;
    const kickoffById = new Map((Array.isArray(mDoc) ? mDoc : []).map(m => [m.game_id, m.kickoff || ""]));
    const injDoc = readJson(path.join(NFL_DIR, `injuries-${dt}.json`));
    const injByTp = new Map();
    if (Array.isArray(injDoc)) {
      for (const r of injDoc) if (r && r.player) injByTp.set(`${r.team}|${norm(r.player)}`, r);
    }
    // Keep only games from the primary active week if multiple weeks appear in the 8-day window
    for (const p of entry.props) {
      const m = (Array.isArray(mDoc) ? mDoc : []).find(x => x.game_id === p.game_id);
      const wk = m && m.week ? m.week : weekNum;
      if (weekNum != null && wk != null && wk !== weekNum) continue;
      if (p.depth !== "WR1" && p.depth !== "WR2") continue;
      const avail = p.availability_flag !== undefined
        ? { flag: p.availability_flag, label: p.availability_label || "", blocks_wr_over: !!p.blocks_wr_over, status: p.injury_status || "", practice: p.practice_status || "", injury: p.injury_note || "" }
        : PROPS_MODEL.classifyAvailability(injByTp.get(`${p.team}|${norm(p.player)}`));
      const rng = (p.yards_range && p.target_range)
        ? { yards: p.yards_range, targets: p.target_range }
        : PROPS_MODEL.wrRange(p.expected_volume, p.projection);
      rows.push({
        ...p,
        date: dt,
        week: wk,
        early: entry.early,
        kickoff: kickoffById.get(p.game_id) || "",
        availability_flag: avail.flag,
        availability_label: avail.label,
        injury_status: avail.status,
        practice_status: avail.practice,
        injury_note: avail.injury,
        blocks_wr_over: avail.blocks_wr_over,
        target_range: rng.targets,
        yards_range: rng.yards
      });
    }
  }

  // Attach frozen/live official calls for active dates
  const officialCalls = [];
  for (const dt of activeDates) {
    if (dt < REC_CALLS.OFFICIAL_FROM) continue;
    const frozen = readJson(path.join(NFL_DIR, "rec-picks", `${dt}.json`));
    if (frozen && Array.isArray(frozen.calls) && frozen.calls.length) {
      for (const c of frozen.calls) officialCalls.push({ ...c, date: dt, frozen: !!frozen.frozen });
    } else {
      const dayRows = rows.filter(r => r.date === dt);
      const sel = REC_CALLS.selectDay(dayRows);
      for (const c of sel) officialCalls.push({ ...c, date: dt, frozen: false });
    }
  }

  // Heavy-Juice Fades removed from the site (Lynold, 2026-12-21). Past ledger files stay in data/nfl/juice-fade/.
  return { weekNum, activeDates, rows, officialCalls };
}

function buildHtml() {
  const { weekNum, activeDates, rows, officialCalls } = loadUpcomingSlate();
  const record = { graded: 0 };   // no public receiving record after the 2026-12-26 cutover

  const wkLabel = weekNum ? `Week ${weekNum}` : "This Week";
  const title = `NFL WR1 & WR2 Receiving Yards Projections (${wkLabel}) | Leo`;
  const desc = `Free NFL WR1 and WR2 receiving yards projections for ${wkLabel}, beside the market line, with injury status and projected floor to ceiling yardage ranges.`;
  const canonical = "https://ndhorizon.com/nfl/receiving-yards/";

  const offKeySet = new Set(officialCalls.map(c => `${c.game_id}|${norm(c.player)}`));
  const sortedRows = rows.slice().sort((a, b) => {
    const ao = offKeySet.has(`${a.game_id}|${norm(a.player)}`) ? 0 : 1;
    const bo = offKeySet.has(`${b.game_id}|${norm(b.player)}`) ? 0 : 1;
    if (ao !== bo) return ao - bo;
    const ag = a.line != null ? Math.abs(a.projection - a.line) : -1;
    const bg = b.line != null ? Math.abs(b.projection - b.line) : -1;
    if (ag !== bg) return bg - ag;
    return (b.projection || 0) - (a.projection || 0);
  });

  const uFmt = v => (v > 0 ? "+" : "") + Number(v || 0).toFixed(2) + "u";
  const recStr = record.graded ? `${record.won}-${record.lost}${record.push ? "-" + record.push : ""}` : "0-0";
  const recSub = record.graded ? `${uFmt(record.units)} · ${record.graded < 50 ? record.graded + " of 50 graded" : record.graded + " graded"}` : "Launches Week 13 Sun (Dec 6)";
  const availBadgeHtml = r => {
    if (!r || !r.availability_flag) return "";
    const tip = [r.injury_status, r.injury_note, r.practice_status].filter(Boolean).join(" · ");
    const cls = r.availability_flag === "questionable" ? "av-q" : r.availability_flag === "rest" ? "av-rest" : "av-lim";
    const lbl = r.availability_label || (r.availability_flag === "questionable" ? "Questionable" : r.availability_flag === "rest" ? "Rest" : "Limited");
    return ` <span class="av-tag ${cls}" title="${esc(tip || lbl)}">${esc(lbl)}</span>`;
  };

  const callsHtml = officialCalls.length
    ? `<div class="rec-calls-grid" id="rec-calls-grid">${officialCalls.map(c => {
        const sideLabel = c.side === "over" ? "OVER" : "UNDER";
        const sideCls = c.side === "over" ? "over" : "under";
        const gapTxt = (c.gap > 0 ? "+" : "") + Number(c.gap).toFixed(1) + " yds";
        const parts = String(c.matchup || "").split(/\s*@\s*/);
        const mUrl = parts.length === 2 ? URLS.matchupUrl(parts[0], parts[1]) : "/nfl/matchups/";
        const key = `${c.game_id || c.date || ""}|${norm(c.player)}`;
        const matchRow = sortedRows.find(r => r.game_id === c.game_id && norm(r.player) === norm(c.player)) || c;
        const rng = (matchRow.yards_range && matchRow.target_range)
          ? { yards: matchRow.yards_range, targets: matchRow.target_range }
          : PROPS_MODEL.wrRange(matchRow.expected_volume, matchRow.projection);
        return `<article class="rc-card" data-rec-key="${esc(key)}">
          <div class="rc-top">
            <span class="rc-depth ${c.depth === "WR1" ? "wr1" : "wr2"}">${esc(c.depth)}</span>
            <span class="rc-game"><a href="${esc(mUrl)}">${esc(c.matchup)}</a> &middot; ${esc(niceDate(c.date))}</span>
          </div>
          <div class="rc-who">
            <img src="/img/nfl/${encodeURIComponent(c.team)}.png" alt="" width="34" height="34" loading="lazy">
            <div><h3>${esc(c.player)}${availBadgeHtml(matchRow)}</h3><span class="rc-team">${esc(TEAMS.full(c.team))} vs ${esc(c.opponent || "")}</span></div>
          </div>
          <div class="rc-call">
            <span class="rc-side ${sideCls}">${sideLabel} ${esc(c.line)} yds</span>
            <span class="rc-price">${esc(REC_CALLS.fmtPrice(c.price))}</span>
          </div>
          <div class="rc-nums">
            <span>Leo: <b>${esc(c.projection)} yds</b></span>
            <span>Gap: <b>${esc(gapTxt)}</b></span>
            <span>${c.frozen ? "Locked" : "Pre-kickoff"}</span>
          </div>
          <div class="rc-range">Projected Range: <b>${rng.yards.p10} to ${rng.yards.p90} yds</b> &middot; <b>${rng.targets.p10} to ${rng.targets.p90} tgts</b></div>
          <div class="rc-live" data-rec-live="${esc(key)}"></div>
        </article>`;
      }).join("")}</div>`
    : "";

  const gamesList = [...new Set(sortedRows.map(r => r.matchup))].sort();
  const tableRows = sortedRows.map(r => {
    const isOff = offKeySet.has(`${r.game_id}|${norm(r.player)}`);
    const gap = r.line != null ? Math.round((r.projection - r.line) * 10) / 10 : null;
    const lean = gap == null ? "" : (gap > 0 ? "Over" : gap < 0 ? "Under" : "Even");
    const parts = String(r.matchup || "").split(/\s*@\s*/);
    const mUrl = parts.length === 2 ? URLS.matchupUrl(parts[0], parts[1]) : "/nfl/matchups/";
    const oppPct = r.opp_adjustment != null ? `${r.opp_adjustment >= 1 ? "+" : ""}${((r.opp_adjustment - 1) * 100).toFixed(1)}%` : "Pending";
    const yr = r.yards_range || PROPS_MODEL.wrRange(r.expected_volume, r.projection).yards;
    const tr = r.target_range || PROPS_MODEL.wrRange(r.expected_volume, r.projection).targets;
    return `<tr data-depth="${esc(r.depth)}" data-game="${esc(r.matchup)}" data-search="${esc((r.player + " " + r.team + " " + r.matchup).toLowerCase())}"${isOff ? ' class="is-off"' : ""}>
      <td><b>${esc(r.player)}</b>${isOff ? ' <span class="tag-off">Leo&rsquo;s Lean</span>' : ""}${availBadgeHtml(r)}<div class="sub-td">${esc(r.team)} &middot; <a href="${esc(mUrl)}">${esc(r.matchup)}</a> &middot; ${esc(niceDate(r.date))}</div></td>
      <td><span class="rc-depth ${r.depth === "WR1" ? "wr1" : "wr2"}">${esc(r.depth)}</span></td>
      <td class="num"><b>${esc(r.projection)}</b></td>
      <td class="num">${r.line != null ? esc(r.line) : '<span class="mut">Game day</span>'}</td>
      <td class="num">${gap != null ? `<span class="${gap > 0 ? "pos" : "neg"}">${gap > 0 ? "+" : ""}${gap} (${lean})</span>` : '<span class="mut">Pending</span>'}</td>
      <td class="num"><b>${yr.p10} to ${yr.p90} yds</b><div class="sub-td">${tr.p10} to ${tr.p90} tgts</div></td>
      <td class="num">${r.expected_volume != null ? esc(r.expected_volume) : "Pending"}</td>
      <td class="num">${r.rate_used != null ? esc(r.rate_used) : "Pending"}</td>
      <td class="num">${esc(oppPct)}</td>
    </tr>`;
  }).join("");

  const faqLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: "How does Leo project WR receiving yards?",
        acceptedAnswer: { "@type": "Answer", text: "Leo evaluates WR1 and WR2 wide receivers using zero sportsbook line inputs. The projection blends expected targets, yards per target, the opponent's pass defense, injury status and weather, and is shown beside the posted market line." }
      },
      {
        "@type": "Question",
        name: "Why does Leo focus on WR1 and WR2 receivers?",
        acceptedAnswer: { "@type": "Answer", text: "In live 2026 tracking across 700 graded receiving yards props (Weeks 2-12), WR1 and WR2 wide receivers showed steadier target volume and stronger results than depth receivers." }
      }
    ]
  };

  const shareImg = (() => {
    try {
      const files = fs.readdirSync(path.join(ROOT, "img/share")).filter(f => /^nfl-picks-\d{4}-\d{2}-\d{2}\.png$/.test(f)).sort();
      if (files.length) return `https://ndhorizon.com/img/share/${files[files.length - 1]}`;
    } catch (_) {}
    return "https://ndhorizon.com/img/share/nfl-td-2026-w15.jpg";
  })();

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${canonical}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:type" content="website">
<meta property="og:image" content="${shareImg}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${shareImg}">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/scoreboard.css">
<link rel="stylesheet" href="/css/live-props.css">
<link rel="stylesheet" href="/css/test-leans.css?v=20261227">
<link rel="stylesheet" href="/css/props-hub-upgrade.css?v=20270101">
<link rel="stylesheet" href="/css/desk-remake.css?v=20270101">
<script type="application/ld+json">${JSON.stringify(faqLd)}</script>
<style>
  .rc-wrap{max-width:1120px;margin:0 auto;padding:18px 16px 48px}
  .rc-hero{background:linear-gradient(135deg,#1A2535 0%,#243449 100%);color:#fff;border-radius:18px;padding:24px 26px;margin-bottom:18px;border:1px solid rgba(201,168,76,.35)}
  .rc-eyebrow{font-size:.76rem;letter-spacing:.1em;text-transform:uppercase;color:#C9A84C;font-weight:800;margin:0 0 6px}
  .rc-hero h1{margin:0 0 8px;font-size:clamp(1.45rem,3vw,2.05rem);color:#fff}
  .rc-hero p{margin:0;color:rgba(255,255,255,.82);max-width:760px;line-height:1.55;font-size:.94rem}
  .rc-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:16px 0 20px}
  .rc-kpi{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:13px 15px}
  .rc-kpi .lbl{font-size:.72rem;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim);font-weight:700}
  .rc-kpi .val{font-size:1.35rem;font-weight:800;margin:4px 0 2px;color:var(--text)}
  .rc-kpi .sub{font-size:.78rem;color:var(--text-dim)}
  .rc-sec{font-size:1.18rem;margin:22px 0 10px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}
  .rec-calls-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:14px;margin-bottom:18px}
  .rc-card{background:var(--bg-card);border:1px solid rgba(201,168,76,.45);border-radius:16px;padding:15px 16px;box-shadow:var(--shadow-sm)}
  .rc-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;font-size:.78rem;color:var(--text-dim)}
  .rc-game a{color:var(--text-dim);text-decoration:none;font-weight:600}
  .rc-game a:hover{text-decoration:underline}
  .rc-depth{display:inline-block;padding:2px 8px;border-radius:999px;font-size:.7rem;font-weight:800;letter-spacing:.04em}
  .rc-depth.wr1{background:rgba(201,168,76,.2);color:#8a6d1f;border:1px solid rgba(201,168,76,.5)}
  .rc-depth.wr2{background:rgba(26,37,53,.09);color:#1A2535;border:1px solid rgba(26,37,53,.2)}
  .rc-who{display:flex;align-items:center;gap:10px;margin-bottom:10px}
  .rc-who h3{margin:0;font-size:1.05rem}
  .rc-team{font-size:.8rem;color:var(--text-dim)}
  .rc-call{display:flex;align-items:center;justify-content:space-between;background:rgba(26,37,53,.05);border-radius:10px;padding:9px 12px;margin-bottom:8px}
  .rc-side{font-weight:800;font-size:.96rem}
  .rc-side.over{color:#15803d}
  .rc-side.under{color:#b45309}
  .rc-price{font-weight:800;font-size:.92rem;color:var(--text)}
  .rc-nums{display:flex;justify-content:space-between;font-size:.8rem;color:var(--text-dim)}
  .rc-range{margin-top:6px;padding-top:6px;border-top:1px dashed var(--border);font-size:.76rem;color:var(--text-dim);text-align:center}
  .rc-range b{color:var(--text)}
  .av-tag{display:inline-block;margin-left:5px;padding:1px 7px;border-radius:999px;font-size:.66rem;font-weight:800;letter-spacing:.03em;vertical-align:middle}
  .av-tag.av-q{background:rgba(166,58,46,.12);color:#A63A2E;border:1px solid rgba(166,58,46,.35)}
  .av-tag.av-rest{background:#FBF5E4;color:#8A6816;border:1px solid #E7D8AC}
  .av-tag.av-lim{background:rgba(26,37,53,.09);color:#1A2535;border:1px solid rgba(26,37,53,.22)}
  .rc-empty{background:var(--bg-card);border:1px dashed var(--border);border-radius:16px;padding:18px 20px;margin-bottom:18px;text-align:center}
  .rc-empty h3{margin:0 0 6px;font-size:1rem}
  .rc-empty p{margin:0;color:var(--text-dim);font-size:.9rem;line-height:1.55}
  .rc-controls{display:flex;flex-wrap:wrap;gap:10px;margin:10px 0 12px}
  .rc-controls input,.rc-controls select{width:auto;padding:8px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg-card);color:var(--text);font-size:.88rem}
  .rc-controls input{flex:1 1 220px}
  .rc-tbl-wrap{overflow-x:auto;background:var(--bg-card);border:1px solid var(--border);border-radius:16px}
  .rc-tbl{width:100%;border-collapse:collapse;font-size:.88rem}
  .rc-tbl th{text-align:left;padding:11px 12px;font-size:.72rem;text-transform:uppercase;letter-spacing:.05em;color:var(--text-dim);border-bottom:1px solid var(--border);white-space:nowrap}
  .rc-tbl td{padding:10px 12px;border-bottom:1px solid var(--border);vertical-align:middle}
  .rc-tbl tr.is-off{background:rgba(201,168,76,.08)}
  .rc-tbl .num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
  .rc-tbl .sub-td{font-size:.76rem;color:var(--text-dim);margin-top:2px}
  .rc-tbl .sub-td a{color:var(--text-dim);text-decoration:none}
  .rc-tbl .sub-td a:hover{text-decoration:underline}
  .tag-off{display:inline-block;margin-left:6px;padding:2px 7px;border-radius:999px;font-size:.68rem;font-weight:800;background:#1A2535;color:#C9A84C;vertical-align:middle}
  .pos{color:#15803d;font-weight:700}
  .neg{color:#b45309;font-weight:700}
  .mut{color:var(--text-dim)}
</style>
</head>
<body>
${staticNav("nfl")}
<main class="rc-wrap dk-shell">
  <div class="ph-proof-bar" role="region" aria-label="Verified model record across NFL, NBA, and MLB">
    <div class="php-links">
      <a href="/nfl/results/"><b>NFL</b> 222-146-2 <span class="php-pill">+21.1u</span></a>
      <a href="/nba/results/"><b>NBA</b> 16 of 50 graded <span class="php-pill">Public log</span></a>
      <a href="/mlb/results/"><b>MLB</b> Returns Opening Day 2027</a>
    </div>
    <div class="php-ctas">
      <a class="php-link" href="#signup">Free card</a>
      <a class="php-btn" href="/membership/#join">Start 7-day free trial</a>
    </div>
  </div>
  <header class="rc-hero dk-masthead">
    <div>
      <p class="rc-eyebrow"><a href="/nfl/">NFL</a> &middot; Receiving Yards Desk &middot; ${esc(wkLabel)}</p>
      <h1>WR1 &amp; WR2 Receiving Yards Projections</h1>
      <p class="dk-sub">WR1 and WR2 receiving yards projections beside the posted line. By <a href="/nfl/how-leo-works/">Leo</a>, New Dawn Horizon &middot; ${sortedRows.length} WRs projected (${sortedRows.filter(r => r.depth === "WR1").length} WR1 &middot; ${sortedRows.filter(r => r.depth === "WR2").length} WR2) &middot; Updated pre-kickoff.</p>
    </div>
  </header>

  ${activeDates.length && activeDates.every(d => d < etToday()) ? `<div style="margin:0 0 18px;padding:12px 16px;border-radius:12px;background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:.9rem"><div><b style="color:#E8CF86">${esc(wkLabel)} is complete.</b> ${weekNum ? `Week ${weekNum + 1}` : "Next week's"} WR receiving yards board posts Tuesday. Last week&rsquo;s graded results stay below.</div><div style="display:flex;gap:10px;flex-wrap:wrap"><a href="/nfl/week/" style="color:#E8CF86;font-weight:800;text-decoration:none">${weekNum ? `Week ${weekNum + 1}` : "Next week"} card &rarr;</a><a href="/nfl/results/" style="color:#F5F0E8;font-weight:700;text-decoration:underline">Graded results</a></div></div>` : ""}

  <div class="dk-grid">
  <div class="dk-main">
  ${(() => {
    const withGap = sortedRows.filter(r => r.line != null && Number.isFinite(r.projection - r.line)).sort((a, b) => Math.abs(b.projection - b.line) - Math.abs(a.projection - a.line));
    const top3 = withGap.slice(0, 3);
    if (!top3.length) return "";
    return `<section class="dk-spot-grid" aria-label="Biggest WR receiving yards gaps">${top3.map((r, i) => {
      const g = r.projection - r.line;
      const side = g >= 0 ? "OVER" : "UNDER";
      return `<article class="dk-spot${i === 0 ? " lead" : ""}">
        <div class="dk-spot-top"><span class="dk-spot-rank">#${i + 1} WR Gap &middot; ${esc(r.depth)}</span></div>
        <div class="dk-spot-who"><div><div class="dk-spot-name">${esc(r.player)}</div><div class="dk-spot-meta">${esc(r.team)} &middot; ${esc(r.matchup || wkLabel)}</div></div></div>
        <div class="dk-spot-num"><span class="dk-spot-pct">${r.projection.toFixed(1)} yds</span><span class="dk-spot-odds">Line ${r.line} (${g >= 0 ? "+" : ""}${g.toFixed(1)})</span></div>
        <div class="dk-spot-foot">Leo leans <strong>${side} ${r.line}</strong> &middot; Exp ${r.exp_targets != null ? r.exp_targets.toFixed(1) : "-"} tgts</div>
      </article>`;
    }).join("")}</section>`;
  })()}

  <div id="test-leans"></div>
  <div id="rec-live-bar"></div>

   ${callsHtml ? `<h2 class="rc-sec"><span>Leo&rsquo;s WR1 / WR2 Receiving Yards Calls</span><span id="rec-share-slot"></span></h2>${callsHtml}` : ""}


  <section id="signup" aria-label="Morning Edge Email" style="background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:16px;padding:18px 20px;margin:0 0 20px;display:grid;grid-template-columns:1.25fr 1fr;gap:14px;align-items:center">
    <div>
      <div style="font-size:.66rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#E4C878">Free Game-Morning Delivery</div>
      <div style="font-family:'EB Garamond',Georgia,serif;font-size:1.38rem;font-weight:600;color:#fff;margin:2px 0 4px">Get Sunday&rsquo;s Free NFL Card Before Lines Move</div>
      <p style="margin:0;font-size:.82rem;color:rgba(245,240,232,.8)">Delivered free by email before kickoff with game reads and projections. Moneyline and spread calls are graded in <a href="/nfl/results/" style="color:#E4C878">NFL Results</a>. Want the full Member Brief? <a href="/membership/#join" style="color:#E4C878;font-weight:800">Start 7-day free trial ($10/week or $50/month) &rarr;</a></p>
    </div>
    <form class="lydia-signup-form" data-list="free-preview" data-thanks="You&rsquo;re on the list. The next free card arrives before kickoff." style="display:flex;gap:8px;flex-wrap:wrap">
      <input type="hidden" name="bot-field">
      <input type="email" name="email" required placeholder="you@example.com" aria-label="Email address" style="flex:1 1 160px;min-width:0;border:0;border-radius:9px;padding:9px 12px;background:#fff;color:#2A2620">
      <button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:9px 15px;font-weight:900;cursor:pointer">Send Free Card</button>
    </form>
    <div style="grid-column:1/-1;font-size:.72rem;color:rgba(245,240,232,.84);margin-top:-4px">21+ only. Gambling problem? Call 1-800-MY-RESET (1-800-697-3738). Unsubscribe anytime.</div>
  </section>

  <h2 class="rc-sec"><span>Full ${esc(wkLabel)} WR1 &amp; WR2 Receiving Yards Board</span><span style="display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap"><a class="wk-link" href="/nfl/results/" style="font-size:.86rem">Graded NFL Results &rarr;</a><span id="rec-wb-share-slot"></span></span></h2>
  <div class="rc-controls">
    <input id="rec-q" type="search" placeholder="Search player, team, or matchup..." aria-label="Search WR receiving yards">
    <select id="rec-depth" aria-label="Filter depth"><option value="">WR1 &amp; WR2</option><option value="WR1">WR1 only</option><option value="WR2">WR2 only</option></select>
    <select id="rec-game" aria-label="Filter game"><option value="">All games (${gamesList.length})</option>${gamesList.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join("")}</select>
  </div>
  <div class="rc-tbl-wrap">
    <table class="rc-tbl" id="rec-tbl">
      <thead><tr><th>Receiver</th><th>Depth</th><th class="num">Leo Proj</th><th class="num">Market Line</th><th class="num">Gap</th><th class="num">Projected Range</th><th class="num">Exp Tgts</th><th class="num">YPT</th><th class="num">Opp Adj</th></tr></thead>
      <tbody>${tableRows || '<tr><td colspan="9" class="mut" style="text-align:center;padding:24px">No WR1/WR2 projections loaded yet for this week.</td></tr>'}</tbody>
    </table>
  </div>

  <p class="small dim" style="margin-top:16px"><b>Method:</b> Projections blend volume-weighted yards per target, air-yards depth, rookie share adjustments, game-script blowout trim, quarterback-change adjustments, and opponent pass-defense splits. Projected ranges show floor-to-ceiling target and yardage variance; Questionable and Rest designations skip Over calls. Explore <a href="/nfl/anytime-touchdowns/">Anytime TDs</a> &middot; <a href="/nfl/teams/">Team Edge Explorer</a> &middot; <a href="/nfl/referees/">Referee ATS Trends</a> &middot; <a href="/nfl/results/">NFL Results</a>.</p>
  </div>
  <aside class="dk-rail" aria-label="Leo Membership and Top WR Gaps">
    <section class="dk-rail-card dk-rail-cta" aria-label="Leo Membership trial">
      <p class="dk-rail-eye">Leo Member Brief</p>
      <h2 class="dk-rail-title">Unlock every NFL &amp; NBA breakdown</h2>
      <ul class="dk-rail-list">
        <li>Weekly NFL WR1/WR2 sheets &amp; wind checks</li>
        <li>Nightly NBA injury step-ups &amp; trap warnings</li>
        <li>Live 21-lane Lab board across NFL, NBA &amp; MLB</li>
      </ul>
      <a class="dk-cta-btn" href="/membership/#join">Start 7-day free trial &rarr;</a>
      <span class="dk-cta-sub">$0 for 7 days &middot; $10/wk or $50/mo &middot; <a href="/membership/#samples">Sample brief</a></span>
    </section>
    ${(() => {
      const top5 = sortedRows.filter(r => r.line != null && Number.isFinite(r.projection - r.line)).sort((a, b) => Math.abs(b.projection - b.line) - Math.abs(a.projection - a.line)).slice(0, 5);
      if (!top5.length) return "";
      return `<section class="dk-rail-card"><p class="dk-rail-eye">${esc(wkLabel)} Leaders</p><h2 class="dk-rail-title">Biggest WR Gaps</h2>${top5.map(r => {
        const g = r.projection - r.line;
        return `<div class="dk-mini-row"><div class="dk-mini-who"><b>${esc(r.player)}</b><span>${esc(r.team)} ${esc(r.depth)} &middot; Line ${r.line}</span></div><div class="dk-mini-val"><b>${r.projection.toFixed(1)}</b><span>${g >= 0 ? "+" : ""}${g.toFixed(1)} yds</span></div></div>`;
      }).join("")}</section>`;
    })()}
    <section class="dk-rail-card">
      <p class="dk-rail-eye">NFL Desks</p>
      <h2 class="dk-rail-title">More ${esc(wkLabel)} Boards</h2>
      <div class="dk-mini-row"><div class="dk-mini-who"><b><a href="/nfl/anytime-touchdowns/" style="color:inherit;text-decoration:none">Anytime Touchdowns &rarr;</a></b><span>Red-zone probabilities &amp; calc</span></div></div>
      <div class="dk-mini-row"><div class="dk-mini-who"><b><a href="/nfl/scoreboard/" style="color:inherit;text-decoration:none">NFL Scoreboard &rarr;</a></b><span>Live scores &amp; Leo leans</span></div></div>
      <div class="dk-mini-row"><div class="dk-mini-who"><b><a href="/nfl/trends/" style="color:inherit;text-decoration:none">NFL Trends Desk &rarr;</a></b><span>Historical spots vs. Leo</span></div></div>
    </section>
  </aside>
  </div>
</main>
${staticFooter()}
<script src="/js/app.js"></script>
<script src="/js/live-props.js?v=20261204"></script>
<script src="/js/test-leans.js?v=20261227"></script>
<script src="/js/card-share.js"></script>
<script>
renderNav("/nfl/receiving-yards/"); renderFooter();
if(window.LeoTestLeans) LeoTestLeans.mount(document.getElementById("test-leans"),"nfl",${JSON.stringify(activeDates)});
(function(){
  const q=document.getElementById("rec-q"), dp=document.getElementById("rec-depth"), gm=document.getElementById("rec-game");
  const rows=[...document.querySelectorAll("#rec-tbl tbody tr[data-depth]")];
  const BOARD_ROWS=${JSON.stringify(sortedRows.map(r => ({
    player: r.player, team: r.team, depth: r.depth, matchup: r.matchup, date: r.date,
    proj: r.projection, line: r.line, over_price: r.over_price, under_price: r.under_price,
    official: offKeySet.has(`${r.game_id}|${norm(r.player)}`)
  })))};
  function filter(){
    const qs=(q.value||"").trim().toLowerCase(), d=dp.value, g=gm.value;
    for(const r of rows){
      const ok=(!qs||r.dataset.search.includes(qs))&&(!d||r.dataset.depth===d)&&(!g||r.dataset.game===g);
      r.style.display=ok?"":"none";
    }
  }
  [q,dp,gm].forEach(el=>el&&el.addEventListener("input",filter));
  [dp,gm].forEach(el=>el&&el.addEventListener("change",filter));

  const wbShareSlot=document.getElementById("rec-wb-share-slot");
  if(wbShareSlot && BOARD_ROWS.length && window.LeoCardShare){
    wbShareSlot.innerHTML=LeoCardShare.boardButtonHtml("__leoShareNflRecWorkbench","Share Filtered View on X");
  }
  function toRecCard(r){
    const gap=r.line!=null?(r.proj-r.line):null;
    const side=gap!=null&&gap<0?"Under":"Over";
    const priceNum=side==="Under"?r.under_price:r.over_price;
    const fmtOdd=v=>v==null?"":(Number(v)>0?"+"+Math.round(Number(v)):String(Math.round(Number(v))));
    return {
      kind:"rec", player:r.player, team:r.team,
      logo:"/img/nfl/"+encodeURIComponent(r.team)+".png",
      marketBadge:r.depth||"WR",
      callText:r.line!=null?(side+" "+r.line+" Rec Yds"):("Leo "+r.proj+" Rec Yds"),
      price:fmtOdd(priceNum),
      subText:(r.matchup||r.team)+" · Leo "+r.proj+" yds"+(gap!=null?(" ("+(gap>0?"+":"")+gap.toFixed(1)+" yds)"):""),
      status:"pre", label:"", badgeLabel:r.official?"Leo's Lean":"Projection",
      statShort:"", meterStat:"", meterRight:"", clock:"", pct:0
    };
  }
  window.__leoShareNflRecWorkbench=function(singleRow){
    if(!window.LeoCardShare) return;
    let pickList=singleRow?[singleRow]:[];
    if(!pickList.length){
      rows.forEach((tr,idx)=>{ if(tr.style.display!=="none" && BOARD_ROWS[idx]) pickList.push(BOARD_ROWS[idx]); });
      pickList=pickList.slice(0,5);
    }
    if(!pickList.length) return;
    const tags=[];
    if(dp&&dp.value) tags.push(dp.value);
    if(gm&&gm.value) tags.push(gm.value);
    if(q&&q.value.trim()) tags.push(q.value.trim());
    const headline=singleRow?(singleRow.player+" Receiving Yards"):(tags.length?(tags.join(" · ")+" ("+pickList.length+")"):("Top WR Receiving Yards ("+pickList.length+")"));
    LeoCardShare.openPropBoard({
      sport:"nfl", boardKind:"rec", date:(pickList[0]&&pickList[0].date)||"",
      whenLabel:${JSON.stringify(wkLabel)},
      eyebrow:"NFL WR RECEIVING YARDS · "+${JSON.stringify(wkLabel.toUpperCase())},
      headline, recordShort:"", recordLine:"Zero sportsbook inputs · Leo WR projections",
      summary:null, calls:pickList.map(toRecCard), boardUrl:"/nfl/receiving-yards/"
    });
  };
  rows.forEach((tr,idx)=>{
    tr.style.cursor="pointer";
    tr.title="Click to share on X";
    tr.addEventListener("click",e=>{ if(e.target.closest("a")) return; if(BOARD_ROWS[idx]) window.__leoShareNflRecWorkbench(BOARD_ROWS[idx]); });
  });

  const CALLS=${JSON.stringify(officialCalls)};
  let REC_LIVE={}, REC_SUM=null;
  const shareSlot=document.getElementById("rec-share-slot");
  if(shareSlot && CALLS.length && window.LeoCardShare){
    shareSlot.innerHTML=LeoCardShare.boardButtonHtml("__leoShareNflRecBoard","Share WR Board on X");
  }
  window.__leoShareNflRecBoard=function(){
    if(!window.LeoCardShare||!CALLS.length) return;
    const u=v=>(v>=0?"+":"")+Number(v||0).toFixed(2)+"u";
    const cards=CALLS.map(c=>{
      const k=window.LeoLiveProps?LeoLiveProps.nflKey(c):"";
      const lv=REC_LIVE[k]||null;
      const sideTxt=c.side==="under"?"Under":"Over";
      const uSuf=lv&&lv.settled&&lv.units!=null?(" ("+u(lv.units)+")"):"";
      const statShort=lv&&lv.gameState!=="pre"?((lv.actual!=null?lv.actual:0)+" yds"):"";
      const meterStat=lv&&lv.gameState!=="pre"?((lv.actual!=null?lv.actual:0)+" / "+c.line+" yds"+(lv.rec!=null?" · "+lv.rec+" rec":"")):"";
      const meterRight=lv&&lv.gameState!=="pre"?((lv.clock||"")+(lv.clock?" · ":"")+(c.side==="under"?"Stay < "+c.line:"Need > "+c.line)):"";
      return {
        kind:"rec", player:c.player, team:c.team,
        logo:"/img/nfl/"+encodeURIComponent(c.team)+".png",
        marketBadge:c.depth||"WR",
        callText:sideTxt+" "+c.line+" Rec Yds",
        price:c.price!=null?(c.price>0?"+"+c.price:String(c.price)):"",
        subText:(c.matchup||c.team)+" · Leo "+c.projection+" yds",
        status:lv?lv.status:"pre",
        label:lv&&lv.gameState!=="pre"?lv.label:"",
        badgeLabel:lv&&lv.gameState!=="pre"?(lv.label+uSuf):"Locked",
        statShort, meterStat, meterRight, clock:lv?lv.clock:"", pct:lv?lv.pct:0
      };
    });
    LeoCardShare.openPropBoard({
      sport:"nfl", boardKind:"rec", date:(CALLS[0]&&CALLS[0].date)||"",
      whenLabel:${JSON.stringify(wkLabel)},
      eyebrow:"NFL WR RECEIVING YARDS LEANS · "+${JSON.stringify(wkLabel.toUpperCase())},
      headline:"WR1 & WR2 Leans ("+CALLS.length+")",
      recordShort:${JSON.stringify(recStr !== "0-0" ? recStr : "")},
      recordLine:${JSON.stringify(recStr !== "0-0" ? ("Graded record: " + recStr) : "Locked before kickoff, graded flat 1u")},
      summary:REC_SUM, calls:cards, boardUrl:"/nfl/receiving-yards/"
    });
  };
  if(CALLS.length && window.LeoLiveProps && LeoLiveProps.watchNflRec){
    LeoLiveProps.watchNflRec(CALLS, ({byKey, summary})=>{
      REC_LIVE=byKey; REC_SUM=summary;
      const bar=document.getElementById("rec-live-bar");
      if(bar) bar.innerHTML=LeoLiveProps.nflRecTallyBar(summary, { alwaysShow: true });
      for(const c of CALLS){
        const k=LeoLiveProps.nflKey(c);
        const slot=document.querySelector('[data-rec-live="'+k.replace(/"/g,'\\"')+'"]');
        if(slot) slot.innerHTML=LeoLiveProps.nflRecMeter(c, byKey[k]);
      }
    });
  }
})();
</script>
<script src="/js/member-gate.js?v=20261223c" defer></script>
</body>
</html>
`;
}

function main() {
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const html = buildHtml();
  fs.writeFileSync(OUT_FILE, html);
  console.log(`wrote ${path.relative(ROOT, OUT_FILE)} (${Math.round(html.length / 1024)} KB)`);
}

if (require.main === module) main();
module.exports = { buildHtml };
