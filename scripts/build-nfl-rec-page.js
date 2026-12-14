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
const JF = require("./lib/nfl-juice-fade");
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

  // Attach frozen/live Heavy-Juice Fade calls (separate tracker, effective 2026-12-06)
  const excludeKeys = new Set(officialCalls.map(c => `${JF.normName(c.player)}|WR_REC_YARDS`));
  const juiceFadeCalls = [];
  let hasTwoSidedForActive = false;
  for (const dt of activeDates) {
    if (dt < JF.JUICE_FADE_FROM) continue;
    const frozenJf = readJson(path.join(NFL_DIR, "juice-fade", `${dt}.json`));
    const fullDay = allByDate.get(dt) || [];
    if (fullDay.some(p => p.over_price != null && p.under_price != null && p.line != null)) hasTwoSidedForActive = true;
    if (frozenJf && Array.isArray(frozenJf.calls) && frozenJf.calls.length) {
      for (const c of frozenJf.calls) juiceFadeCalls.push({ ...c, date: dt, frozen: !!frozenJf.frozen });
    } else if (fullDay.length) {
      const selJf = JF.selectJuiceFadeSlate(fullDay, { excludeKeys });
      for (const c of selJf) juiceFadeCalls.push({ ...c, date: dt, frozen: false });
    }
  }

  return { weekNum, activeDates, rows, officialCalls, juiceFadeCalls, hasTwoSidedForActive };
}

function buildHtml() {
  const { weekNum, activeDates, rows, officialCalls, juiceFadeCalls, hasTwoSidedForActive } = loadUpcomingSlate();
  const record = readJson(path.join(NFL_DIR, "rec-picks", "record.json")) || {
    since: REC_CALLS.OFFICIAL_FROM, picks: 0, graded: 0, won: 0, lost: 0, push: 0, units: 0, days: []
  };
  const jfRecord = readJson(path.join(NFL_DIR, "juice-fade", "record.json")) || {
    since: JF.JUICE_FADE_FROM, picks: 0, graded: 0, won: 0, lost: 0, push: 0, units: 0, days: []
  };

  const wkLabel = weekNum ? `Week ${weekNum}` : "This Week";
  const title = `NFL WR1 & WR2 Receiving Yards Props & Official Calls (${wkLabel}) | Leo`;
  const desc = `Free NFL WR1 and WR2 receiving yards projections (${PROPS_MODEL.MODEL_VERSION}) and Official Calls for ${wkLabel}: 10-30 yard gap vs market lines, Questionable/Rest Over guard, P10-P90 target and yardage ranges, and live Sunday tracking.`;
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
          <div class="rc-range">P10&ndash;P90 Range: <b>${rng.yards.p10}&ndash;${rng.yards.p90} yds</b> &middot; <b>${rng.targets.p10}&ndash;${rng.targets.p90} tgts</b></div>
          <div class="rc-live" data-rec-live="${esc(key)}"></div>
        </article>`;
      }).join("")}</div>`
    : `<div class="rc-empty">
        <h3>Official WR1 / WR2 Receiving Yards Calls lock on game day</h3>
        <p>${activeDates.length ? `Upcoming slate: <b>${activeDates.map(niceDate).join(" &middot; ")}</b> (${sortedRows.length} WR1 &amp; WR2 projections ready below).` : "No active slate right now."} Market receiving yards lines post on game morning. Up to <b>5 Official Calls</b> lock automatically at first kickoff when Leo's <code>${esc(PROPS_MODEL.MODEL_VERSION)}</code> projection sits <b>10 to 30 yards</b> off the line at <b>-135 to +150</b> (WR1 priority, skipping Questionable/Rest Overs and 15+ mph wind Overs).</p>
      </div>`;

  const gamesList = [...new Set(sortedRows.map(r => r.matchup))].sort();
  const tableRows = sortedRows.map(r => {
    const isOff = offKeySet.has(`${r.game_id}|${norm(r.player)}`);
    const gap = r.line != null ? Math.round((r.projection - r.line) * 10) / 10 : null;
    const lean = gap == null ? "" : (gap > 0 ? "Over" : gap < 0 ? "Under" : "Even");
    const parts = String(r.matchup || "").split(/\s*@\s*/);
    const mUrl = parts.length === 2 ? URLS.matchupUrl(parts[0], parts[1]) : "/nfl/matchups/";
    const oppPct = r.opp_adjustment != null ? `${r.opp_adjustment >= 1 ? "+" : ""}${((r.opp_adjustment - 1) * 100).toFixed(1)}%` : "—";
    const yr = r.yards_range || PROPS_MODEL.wrRange(r.expected_volume, r.projection).yards;
    const tr = r.target_range || PROPS_MODEL.wrRange(r.expected_volume, r.projection).targets;
    return `<tr data-depth="${esc(r.depth)}" data-game="${esc(r.matchup)}" data-search="${esc((r.player + " " + r.team + " " + r.matchup).toLowerCase())}"${isOff ? ' class="is-off"' : ""}>
      <td><b>${esc(r.player)}</b>${isOff ? ' <span class="tag-off">Official Call</span>' : ""}${availBadgeHtml(r)}<div class="sub-td">${esc(r.team)} &middot; <a href="${esc(mUrl)}">${esc(r.matchup)}</a> &middot; ${esc(niceDate(r.date))}</div></td>
      <td><span class="rc-depth ${r.depth === "WR1" ? "wr1" : "wr2"}">${esc(r.depth)}</span></td>
      <td class="num"><b>${esc(r.projection)}</b></td>
      <td class="num">${r.line != null ? esc(r.line) : '<span class="mut">Game day</span>'}</td>
      <td class="num">${gap != null ? `<span class="${gap > 0 ? "pos" : "neg"}">${gap > 0 ? "+" : ""}${gap} (${lean})</span>` : '<span class="mut">&mdash;</span>'}</td>
      <td class="num"><b>${yr.p10}&ndash;${yr.p90} yds</b><div class="sub-td">${tr.p10}&ndash;${tr.p90} tgts</div></td>
      <td class="num">${r.expected_volume != null ? esc(r.expected_volume) : "—"}</td>
      <td class="num">${r.rate_used != null ? esc(r.rate_used) : "—"}</td>
      <td class="num">${esc(oppPct)}</td>
    </tr>`;
  }).join("");

  const faqLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: "How does Leo pick Official NFL WR Receiving Yards Calls?",
        acceptedAnswer: { "@type": "Answer", text: `Leo evaluates WR1 and WR2 wide receivers only using ${PROPS_MODEL.MODEL_VERSION} (zero sportsbook line inputs). Official Calls fire when Leo's projection sits 10 to 30 yards off the posted line at -135 to +150, skipping Questionable/Rest Overs and Overs in 15+ mph outdoor wind, ranked WR1 ahead of WR2, capped at 5 calls per game day and frozen at first kickoff.` }
      },
      {
        "@type": "Question",
        name: "Why are WR3 receivers and 35+ yard gaps excluded?",
        acceptedAnswer: { "@type": "Answer", text: "In live 2026 tracking across 700 graded receiving yards props (Weeks 2-12), WR3 receivers went 47.1% (-20.7u) and 35+ yard gaps went 47.1% (-1.7u) due to stale injury or QB-change traps, while WR1 and WR2 calls inside the 10-30 yard band hit 59.2% (+12.7u capped Top 5/day; 57.6%, +23.6u uncapped)." }
      },
      {
        "@type": "Question",
        name: "Can I track Official WR Receiving Yards Calls live during Sunday games?",
        acceptedAnswer: { "@type": "Answer", text: "Yes. Every Official Call card on this page and on the NFL Scoreboard polls ESPN live receiving box scores every 45 seconds during active games, updating live yards, catches, targets, and Over/Under progress automatically." }
      }
    ]
  };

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
<meta property="og:image" content="https://ndhorizon.com/img/leo-card.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="https://ndhorizon.com/img/leo-card.png">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/scoreboard.css">
<link rel="stylesheet" href="/css/live-props.css">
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
  .jf-box{background:#FAF6EE;border:1px solid var(--border);border-top:3px solid #7A5D14;border-radius:16px;padding:16px 18px;margin:0 0 20px;box-shadow:var(--shadow-sm)}
  .jf-eye{font-size:.7rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#7A5D14}
  .jf-head{margin:4px 0 10px;font-size:1.12rem;color:#1A2535}
  .jf-chips{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:10px}
  .jf-chip{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:11px 13px;display:flex;flex-direction:column;gap:5px}
  .jf-chip-top{display:flex;align-items:center;gap:7px}
  .jf-chip-top img{width:22px;height:22px;object-fit:contain;flex:none}
  .jf-chip-lbl{font-size:.82rem;font-weight:800;color:#1A2535;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .jf-badge{margin-left:auto;font-size:.64rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;padding:2px 7px;border-radius:999px;background:#F3EBDD;color:#7A5D14;white-space:nowrap}
  .jf-val{font-size:1rem;font-weight:900;color:#1A2535;font-variant-numeric:tabular-nums}
  .jf-note{font-size:.76rem;color:var(--text-dim);line-height:1.4}
  .jf-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:12px 0 0;font-size:.79rem;color:var(--text-dim);line-height:1.45}
</style>
</head>
<body>
${staticNav("nfl")}
<main class="rc-wrap">
  <section class="rc-hero">
    <p class="rc-eyebrow">NFL Player Props &middot; ${esc(wkLabel)} &middot; ${esc(PROPS_MODEL.MODEL_VERSION)}</p>
    <h1>WR1 &amp; WR2 Receiving Yards: Official Calls &amp; Projections</h1>
    <p>WR1 &amp; WR2 receiving yards projections built with zero sportsbook inputs, including right-skew median alignment (0.88 scale, effective Dec 14) and big-favorite blowout trims. Official calls filter for 10&ndash;30 yd gaps priced -135 to +150, excluding Q/Rest and 15+ mph wind Overs.</p>
  </section>

  ${activeDates.length && activeDates.every(d => d < etToday()) ? `<div style="margin:0 0 18px;padding:12px 16px;border-radius:12px;background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:.9rem"><div><b style="color:#E8CF86">${esc(wkLabel)} is complete.</b> ${weekNum ? `Week ${weekNum + 1}` : "Next week's"} WR receiving yards board posts Tuesday. Last week&rsquo;s graded results stay below.</div><div style="display:flex;gap:10px;flex-wrap:wrap"><a href="/nfl/week/" style="color:#E8CF86;font-weight:800;text-decoration:none">${weekNum ? `Week ${weekNum + 1}` : "Next week"} card &rarr;</a><a href="/nfl/results/" style="color:#F5F0E8;font-weight:700;text-decoration:underline">Graded results</a></div></div>` : ""}

  <section class="rc-kpis" aria-label="Receiving yards summary">
    <article class="rc-kpi" style="text-align:center"><div class="lbl">Official Calls (${esc(wkLabel)})</div><div class="val">${officialCalls.length}</div><div class="sub">${officialCalls.length ? "Up to 5/day · WR1 priority" : "Locks on game morning"}</div></article>
    <article class="rc-kpi" style="text-align:center"><div class="lbl">Official Record (since Dec 6)</div><div class="val">${esc(recStr)}</div><div class="sub">${esc(recSub)}</div></article>
    <article class="rc-kpi" style="text-align:center"><div class="lbl">WR1 &amp; WR2 Board</div><div class="val">${sortedRows.length}</div><div class="sub">${sortedRows.filter(r => r.depth === "WR1").length} WR1 &middot; ${sortedRows.filter(r => r.depth === "WR2").length} WR2 projected</div></article>
    <article class="rc-kpi" style="text-align:center"><div class="lbl">Rule Gate</div><div class="val">10&ndash;30 yds</div><div class="sub">-135 to +150 &middot; no Q/Rest or 15+ mph wind Overs</div></article>
  </section>

  <div id="rec-live-bar"></div>

  <h2 class="rc-sec"><span>Official WR1 / WR2 Receiving Yards Calls</span><span style="display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap"><a class="wk-link" href="/nfl/anytime-touchdowns/" style="font-size:.86rem">Anytime Touchdowns &rarr;</a>${officialCalls.length ? '<span id="rec-share-slot"></span>' : ""}</span></h2>
  ${callsHtml}

  <section class="jf-box" id="juice-fade-box" aria-label="NFL Heavy-Juice Fade Watch (Tracked Separately)">
    <div class="jf-eye">Heavy-Juice Fade Watch (Tracked Separately)${activeDates[0] ? ` &middot; ${esc(niceDate(activeDates[0]))}` : ""}</div>
    <h2 class="jf-head">${juiceFadeCalls.length ? esc(juiceFadeCalls.map(c => String(c.player || "").split(" ").slice(-1)[0]).join(", ")) : (hasTwoSidedForActive ? "No Heavy-Juice Fades on this slate" : "Waiting for game-day two-sided odds")}</h2>
    <div id="jf-live-bar"></div>
    <div class="jf-chips">${juiceFadeCalls.length ? juiceFadeCalls.map(c => {
      const MK_SHORT = { QB_PASS_YARDS: "Pass Yds", RB_RUSH_YARDS: "Rush Yds", WR_REC_YARDS: "Rec Yds" };
      const sideLabel = c.side === "over" ? "Over" : "Under";
      const jLabel = c.juiced_side === "over" ? "Over" : "Under";
      const mk = MK_SHORT[c.market] || c.market;
      const dec = c.price > 0 ? (1 + c.price / 100) : (1 + 100 / Math.abs(c.price || 100));
      const pay50 = (50 * dec).toFixed(2);
      const edgePct = c.edge != null ? `+${(c.edge * 100).toFixed(1)} pts` : "";
      const resTag = c.result === "W" ? ` · Won (+${Number(c.units || 0).toFixed(2)}u)` : c.result === "L" ? " · Lost (-1.00u)" : c.result === "P" ? " · Push (0.00u)" : c.result === "void" ? " · Void" : "";
      const jKey = `${c.game_id || c.date || ""}|${norm(c.player)}`;
      return `<article class="jf-chip">
        <div class="jf-chip-top"><img src="/img/nfl/${encodeURIComponent(c.team)}.png" alt="" loading="lazy"><span class="jf-chip-lbl">${esc(c.player)} (${esc(c.team)})</span><span class="jf-badge">Fade ${jLabel} ${esc(JF.fmtPrice(c.juiced_price))}</span></div>
        <div class="jf-val">${sideLabel} ${esc(c.line)} ${esc(mk)} &middot; ${esc(JF.fmtPrice(c.price))}</div>
        <div class="jf-note">Leo proj ${esc(c.projection)} (${Math.round((c.model_p || 0.5) * 100)}%, ${esc(edgePct)}) &middot; $50 pays $${pay50}${esc(resTag)}</div>
        <div class="rc-live" data-jf-live="${esc(jKey)}"></div>
      </article>`;
    }).join("") : `<div style="grid-column:1/-1;color:var(--text-dim);font-size:.86rem;padding:2px 0">${hasTwoSidedForActive ? "No eligible QB/RB/WR prop had -135+ juice on one side with Leo favoring the plus-money opposite side (50%+ &amp; +3% edge) outside Official Calls." : "NFL Heavy-Juice Fades populate automatically once game-day two-sided market prop odds post before kickoff (first tracked slate: Week 13 Sunday, Dec 6)."}</div>`}</div>
    <p class="jf-foot">
      <span>${jfRecord.graded > 0 ? `NFL Juice Fades since Dec 6 (separate): <strong>${jfRecord.won}-${jfRecord.lost}${jfRecord.push ? "-" + jfRecord.push : ""}, ${uFmt(jfRecord.units)}</strong> (${jfRecord.graded < 50 ? `${jfRecord.graded} of 50 graded` : `${jfRecord.graded} graded`})` : "Tracked separately from Official Calls starting <strong>Dec 6</strong> &middot; opposite plus-money side (+100 to +250) of -135+ juiced props where Leo favors our side (50%+ &amp; +3% edge, up to 3/day)."}</span>
      <span style="display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap"><a href="/nfl/results/#juice-fade" style="font-weight:700;color:#7A5D14;text-decoration:none">Separate ledger &rarr;</a>${juiceFadeCalls.length ? '<span id="jf-share-slot"></span>' : ""}</span>
    </p>
  </section>

  <section aria-label="Morning Edge Email" style="background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:16px;padding:18px 20px;margin:0 0 20px;display:grid;grid-template-columns:1.25fr 1fr;gap:14px;align-items:center">
    <div>
      <div style="font-size:.66rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#E4C878">Free Game-Morning Delivery</div>
      <div style="font-family:'EB Garamond',Georgia,serif;font-size:1.38rem;font-weight:600;color:#fff;margin:2px 0 4px">Get Sunday&rsquo;s Official WR &amp; TD Calls Before Lines Move</div>
      <p style="margin:0;font-size:.82rem;color:rgba(245,240,232,.8)">Delivered free by email as soon as lines lock. Every call graded publicly in <a href="/nfl/results/" style="color:#E4C878">NFL Results</a>.</p>
    </div>
    <form class="lydia-signup-form" data-list="free-preview" data-thanks="You&rsquo;re on the list. Sunday&rsquo;s official calls arrive before kickoff." style="display:flex;gap:8px;flex-wrap:wrap">
      <input type="hidden" name="bot-field">
      <input type="email" name="email" required placeholder="you@example.com" aria-label="Email address" style="flex:1 1 160px;min-width:0;border:0;border-radius:9px;padding:9px 12px;background:#fff;color:#2A2620">
      <button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:9px 15px;font-weight:900;cursor:pointer">Send Free Card</button>
    </form>
  </section>

  <h2 class="rc-sec"><span>Full ${esc(wkLabel)} WR1 &amp; WR2 Receiving Yards Board</span><span style="display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap"><a class="wk-link" href="/nfl/results/#rec-picks" style="font-size:.86rem">Graded NFL Results &rarr;</a><span id="rec-wb-share-slot"></span></span></h2>
  <div class="rc-controls">
    <input id="rec-q" type="search" placeholder="Search player, team, or matchup..." aria-label="Search WR receiving yards">
    <select id="rec-depth" aria-label="Filter depth"><option value="">WR1 &amp; WR2</option><option value="WR1">WR1 only</option><option value="WR2">WR2 only</option></select>
    <select id="rec-game" aria-label="Filter game"><option value="">All games (${gamesList.length})</option>${gamesList.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join("")}</select>
  </div>
  <div class="rc-tbl-wrap">
    <table class="rc-tbl" id="rec-tbl">
      <thead><tr><th>Receiver</th><th>Depth</th><th class="num">Leo Proj</th><th class="num">Market Line</th><th class="num">Gap</th><th class="num">P10&ndash;P90 Range</th><th class="num">Exp Tgts</th><th class="num">YPT</th><th class="num">Opp Adj</th></tr></thead>
      <tbody>${tableRows || '<tr><td colspan="9" class="mut" style="text-align:center;padding:24px">No WR1/WR2 projections loaded yet for this week.</td></tr>'}</tbody>
    </table>
  </div>

  <p class="small dim" style="margin-top:16px"><b>Method:</b> Projections use <code>${esc(PROPS_MODEL.MODEL_VERSION)}</code> (volume-weighted empirical-Bayes shrunk yards per target, air-yards aDOT prior, rookie share shrinkage, zero-odds big-favorite blowout trim, backup-QB downside guard, and opponent pass-yards adjustment). P10&ndash;P90 target and yardage ranges show empirical floor-to-ceiling tail risk; Questionable and Rest designations skip Over calls. Explore <a href="/nfl/anytime-touchdowns/">Anytime TDs</a> &middot; <a href="/nfl/teams/">Team Edge Explorer</a> &middot; <a href="/nfl/referees/">Referee ATS Trends</a> &middot; <a href="/nfl/results/">NFL Results</a>.</p>
</main>
${staticFooter()}
<script src="/js/app.js"></script>
<script src="/js/live-props.js?v=20261204"></script>
<script src="/js/card-share.js"></script>
<script>
renderNav("/nfl/receiving-yards/"); renderFooter();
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
      status:"pre", label:"", badgeLabel:r.official?"Official Call":"Projection",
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
      headline, recordShort:"", recordLine:"Zero sportsbook inputs · leo-nflprop-v3 projections",
      summary:null, calls:pickList.map(toRecCard), boardUrl:"/nfl/receiving-yards/"
    });
  };
  rows.forEach((tr,idx)=>{
    tr.style.cursor="pointer";
    tr.title="Click to share on X";
    tr.addEventListener("click",e=>{ if(e.target.closest("a")) return; if(BOARD_ROWS[idx]) window.__leoShareNflRecWorkbench(BOARD_ROWS[idx]); });
  });

  const CALLS=${JSON.stringify(officialCalls)};
  const JF_CALLS=${JSON.stringify(juiceFadeCalls)};
  let REC_LIVE={}, REC_SUM=null;
  const shareSlot=document.getElementById("rec-share-slot");
  if(shareSlot && CALLS.length && window.LeoCardShare){
    shareSlot.innerHTML=LeoCardShare.boardButtonHtml("__leoShareNflRecBoard","Share WR Board on X");
  }
  const jfShareSlot=document.getElementById("jf-share-slot");
  if(jfShareSlot && JF_CALLS.length && window.LeoCardShare){
    jfShareSlot.innerHTML=LeoCardShare.boardButtonHtml("__leoShareNflJuiceFadeBoard","Share Fades on X");
  }
  window.__leoShareNflJuiceFadeBoard=function(){
    if(!window.LeoCardShare||!JF_CALLS.length) return;
    const MK_SHORT={QB_PASS_YARDS:"Pass Yds",RB_RUSH_YARDS:"Rush Yds",WR_REC_YARDS:"Rec Yds"};
    const fmtOdd=v=>v==null?"":(Number(v)>0?"+"+Math.round(Number(v)):String(Math.round(Number(v))));
    const cards=JF_CALLS.map(c=>{
      const mk=MK_SHORT[c.market]||c.market;
      const sideTxt=c.side==="over"?"Over":"Under";
      const jTxt=c.juiced_side==="over"?"Over":"Under";
      return {
        kind:"nfl", player:c.player, team:c.team,
        logo:"/img/nfl/"+encodeURIComponent(c.team)+".png",
        marketBadge:mk, callText:sideTxt+" "+c.line+" "+mk, price:fmtOdd(c.price),
        subText:"Fade "+jTxt+" "+fmtOdd(c.juiced_price)+" · Leo "+c.projection+" ("+Math.round((c.model_p||0.5)*100)+"%)",
        status:c.result==="W"?"hit":c.result==="L"?"miss":"pre",
        label:c.result==="W"?"Hit":c.result==="L"?"Miss":"",
        badgeLabel:c.result==="W"?"Won":c.result==="L"?"Lost":"Juice Fade",
        statShort:c.actual!=null?(c.actual+" yds"):"",
        meterStat:"", meterRight:"", clock:"", pct:0
      };
    });
    LeoCardShare.openPropBoard({
      sport:"nfl", boardKind:"props", date:(JF_CALLS[0]&&JF_CALLS[0].date)||"",
      whenLabel:${JSON.stringify(wkLabel)},
      eyebrow:"NFL HEAVY-JUICE FADE WATCH · "+${JSON.stringify(wkLabel.toUpperCase())},
      headline:"Plus-Money Juice Fades ("+JF_CALLS.length+")",
      recordShort:${JSON.stringify(jfRecord.graded > 0 ? `${jfRecord.won}-${jfRecord.lost}, ${uFmt(jfRecord.units)}` : "")},
      recordLine:${JSON.stringify(jfRecord.graded > 0 ? `Separate tracker: ${jfRecord.won}-${jfRecord.lost} (${uFmt(jfRecord.units)}, ${jfRecord.graded} of 50 graded)` : "Separate tracker · Opposite side of -135+ juiced props")},
      summary:null, calls:cards, boardUrl:"/nfl/receiving-yards/#juice-fade-box"
    });
  };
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
      eyebrow:"OFFICIAL NFL WR RECEIVING YARDS · "+${JSON.stringify(wkLabel.toUpperCase())},
      headline:"WR1 & WR2 Official Calls ("+CALLS.length+")",
      recordShort:${JSON.stringify(recStr !== "0-0" ? recStr : "")},
      recordLine:${JSON.stringify(recStr !== "0-0" ? ("Official record: " + recStr) : "Locked before kickoff, graded flat 1u")},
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
  if(JF_CALLS.length && window.LeoLiveProps && LeoLiveProps.watchNflYards){
    LeoLiveProps.watchNflYards(JF_CALLS, ({byKey, summary})=>{
      const bar=document.getElementById("jf-live-bar");
      if(bar) bar.innerHTML=LeoLiveProps.nflRecTallyBar(summary, { alwaysShow: true, label: "LIVE JUICE FADE TRACKER" });
      for(const c of JF_CALLS){
        const k=LeoLiveProps.nflKey(c);
        const slot=document.querySelector('[data-jf-live="'+k.replace(/"/g,'\\"')+'"]');
        if(slot) slot.innerHTML=LeoLiveProps.nflRecMeter(c, byKey[k]);
      }
    });
  }
})();
</script>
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
