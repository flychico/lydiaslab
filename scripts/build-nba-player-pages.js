#!/usr/bin/env node
/*
  Build static SEO player prop projection pages for the top 64+ NBA stars at
  /nba/players/<slug>/ plus data/nba/player-pages-index.json.

  Reads only local repo files (zero network calls):
    - data/nba/player-log.json   (season averages & full game logs)
    - data/nba/props-today.json  (today's Leo PTS/REB/AST/PRA projections & lines)
    - data/nba/schedule.json     (full team names & next scheduled game)

  Display only: changes no model numbers, names no sportsbooks, and preserves
  previously generated player slugs while those players remain active in
  player-log.json so indexed URLs do not churn into 404s.

  Usage: node scripts/build-nba-player-pages.js
*/
"use strict";
const fs = require("fs");
const path = require("path");
const { GA_HEAD } = require("./lib/ga");
const URLS = require("./lib/nba-urls");

const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data", "nba");
const PLAYERS_DIR = path.join(ROOT, "nba", "players");
const ORIGIN = "https://ndhorizon.com";
const TARGET_COUNT = 64;

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

function slugifyPlayer(name) {
  return String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’.]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (e) { return fallback; }
}

function fmtAm(am) {
  if (am == null || !Number.isFinite(+am)) return "N/A";
  const n = Math.round(+am);
  return n > 0 ? `+${n}` : String(n);
}

function probToFairAm(p) {
  if (!Number.isFinite(p) || p <= 0) return "N/A";
  if (p >= 1) return "-10000";
  if (p >= 0.5) return String(Math.round(-100 * p / (1 - p)));
  return "+" + String(Math.round(100 * (1 - p) / p));
}

function niceDate(iso) {
  if (!iso) return "";
  return new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", {
    month: "short", day: "numeric", timeZone: "UTC"
  });
}

function longDate(iso) {
  if (!iso) return "";
  return new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", {
    weekday: "short", month: "long", day: "numeric", year: "numeric", timeZone: "UTC"
  });
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function teamSlug(abbr) {
  return URLS.slugify(URLS.nick(abbr));
}

function teamLogo(abbr) {
  return `https://a.espncdn.com/i/teamlogos/nba/500/${String(abbr || "").toLowerCase()}.png`;
}

function loadSchedule(todayIso) {
  const sched = readJson(path.join(DATA_DIR, "schedule.json"), { days: [] });
  const teamNames = {};
  const nextGame = {};
  for (const day of (sched.days || [])) {
    for (const g of (day.games || [])) {
      if (g.home && g.home_name) teamNames[g.home] = g.home_name;
      if (g.away && g.away_name) teamNames[g.away] = g.away_name;
      if (day.date >= todayIso && !g.final) {
        if (!nextGame[g.home]) nextGame[g.home] = { date: day.date, opp: g.away, home: true, status: g.status || "" };
        if (!nextGame[g.away]) nextGame[g.away] = { date: day.date, opp: g.home, home: false, status: g.status || "" };
      }
    }
  }
  return { teamNames, nextGame };
}

function thresholdsFor(avg, step, minVal) {
  const base = Math.max(minVal, Math.floor((avg - step) / step) * step);
  return [base, base + step, base + step * 2, base + step * 3];
}

function computeHitRates(playedLogs, idxOrFn, thresholds) {
  const total = playedLogs.length;
  const last10 = playedLogs.slice(-10);
  const last5 = playedLogs.slice(-5);
  const valOf = typeof idxOrFn === "function" ? idxOrFn : (row => row[idxOrFn]);
  return thresholds.map(th => {
    const sHit = playedLogs.filter(r => valOf(r) >= th).length;
    const l10Hit = last10.filter(r => valOf(r) >= th).length;
    const l5Hit = last5.filter(r => valOf(r) >= th).length;
    const sPct = total ? sHit / total : 0;
    const l10Pct = last10.length ? l10Hit / last10.length : 0;
    const l5Pct = last5.length ? l5Hit / last5.length : 0;
    return {
      threshold: th,
      sHit, total, sPct,
      l10Hit, l10N: last10.length, l10Pct,
      l5Hit, l5N: last5.length, l5Pct,
      fairAm: probToFairAm(sPct)
    };
  });
}

function existingSlugs() {
  if (!fs.existsSync(PLAYERS_DIR)) return new Set();
  const set = new Set();
  for (const e of fs.readdirSync(PLAYERS_DIR, { withFileTypes: true })) {
    if (e.isDirectory() && fs.existsSync(path.join(PLAYERS_DIR, e.name, "index.html"))) {
      set.add(e.name);
    }
  }
  return set;
}

// Lean records by type since Dec 16, and Leo's three focus types (Lynold, 2026-12-18 11:10pm).
const FOCUS_TYPES = new Set(["reb|under", "ast|under", "pra|over"]);
const MKT_WORD = { pts: "points", reb: "rebounds", ast: "assists", pra: "points + rebounds + assists" };
function leanTypeRecords() {
  const out = {};
  const dir = path.join(DATA_DIR, "prop-picks");
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) && f >= "2026-12-16")) {
    const d = readJson(path.join(dir, f), { calls: [] });
    for (const c of d.calls || []) {
      if (c.source !== "lean" || !["W", "L"].includes(c.result)) continue;
      const k = `${c.market}|${c.side}`;
      const r = out[k] || (out[k] = { w: 0, l: 0 });
      if (c.result === "W") r.w++; else r.l++;
    }
  }
  return out;
}
const TYPE_REC = leanTypeRecords();

function leanHistoryByPlayer() {
  const byId = new Map(), bySlug = new Map();
  const dir = path.join(ROOT, "data/nba/prop-picks");
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) && f >= "2026-12-16").sort().reverse(); } catch (e) {}
  for (const f of files) {
    const dt = f.slice(0, 10);
    const d = readJson(path.join(dir, f), { calls: [] });
    for (const c of d.calls || []) {
      if (c.source !== "lean") continue;
      const entry = { date: dt, market: c.market, side: c.side, line: c.line, proj: c.proj, price: c.price, actual: c.actual, result: c.result || null, units: c.units };
      if (c.player_id) {
        const k = String(c.player_id);
        if (!byId.has(k)) byId.set(k, []);
        byId.get(k).push(entry);
      }
      const sl = slugifyPlayer(c.player || "");
      if (sl) {
        if (!bySlug.has(sl)) bySlug.set(sl, []);
        bySlug.get(sl).push(entry);
      }
    }
  }
  return { byId, bySlug };
}
const LEAN_HIST = leanHistoryByPlayer();

function normPlayerKey(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "").replace(/(jr|sr|ii|iii|iv|v)$/, "");
}

function etDateOf(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}\s*[AP]M\s*ET$/i.test(s)) return s.slice(0, 10);
  const ms = Date.parse(s);
  if (Number.isFinite(ms)) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(ms));
  }
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : "";
}

function loadInjuriesAndMoves() {
  const injDoc = readJson(path.join(DATA_DIR, "injuries-today.json"), { date: "", official_report_et: "", players: [] });
  const movesDoc = readJson(path.join(DATA_DIR, "roster-moves.json"), { moves: [] });
  const submittedTeams = new Set(Array.isArray(injDoc.submitted_teams) ? injDoc.submitted_teams : []);
  if (!submittedTeams.size) {
    for (const r of (injDoc.players || [])) {
      if (String(r.source || "").toLowerCase() === "official_nba" && r.team) submittedTeams.add(r.team);
    }
  }
  const injByName = new Map();
  for (const r of (injDoc.players || [])) {
    if (r.traded || /\btraded to\b/i.test(String(r.detail || ""))) continue;
    const isOfficial = String(r.source || "").toLowerCase() === "official_nba";
    if (!isOfficial && r.team && submittedTeams.has(r.team)) continue;
    const k = normPlayerKey(r.name || r.player);
    if (!k) continue;
    const prev = injByName.get(k);
    if (!prev || (isOfficial && String(prev.source || "").toLowerCase() !== "official_nba")) {
      injByName.set(k, r);
    }
  }
  const moveByName = new Map();
  const moveSlugs = new Set();
  for (const mv of (movesDoc.moves || [])) {
    const k = normPlayerKey(mv.name);
    if (k) moveByName.set(k, mv);
    const sl = slugifyPlayer(mv.name);
    if (sl) moveSlugs.add(sl);
  }
  return { injDoc, injByName, submittedTeams, moveByName, moveSlugs };
}

function resolveFreshInjuryRow(player, injRow, injDoc, submittedTeams) {
  if (!injRow) return null;
  const isOfficial = String(injRow.source || "").toLowerCase() === "official_nba";
  if (isOfficial) return injRow;
  if (submittedTeams && submittedTeams.has(player.team)) return null;
  const updDate = injRow.report_date || etDateOf(injRow.updated);
  if (updDate && Array.isArray(player.log) && player.log.length) {
    let lastPlayed = "";
    for (const row of player.log) {
      if (row && row[0] && row[2] != null && Number(row[2]) > 0 && String(row[0]) > lastPlayed) {
        lastPlayed = String(row[0]);
      }
    }
    if (lastPlayed && lastPlayed > updDate) return null;
  }
  return injRow;
}

function statusTonightMeta(player, injRow, injDoc, move, opts = {}) {
  const todayDate = opts.todayDate || (injDoc && injDoc.date) || "";
  const isPlayingToday = opts.isPlayingToday !== undefined ? !!opts.isPlayingToday : true;
  const teamSubmitted = !!opts.teamSubmitted;
  const hasSubmittedList = !!opts.hasSubmittedList;
  const repTime = injDoc && injDoc.official_report_et ? `${injDoc.date ? niceDate(injDoc.date) + " " : ""}${injDoc.official_report_et} ET` : (injDoc && injDoc.date ? niceDate(injDoc.date) : "latest report");
  const tradeNote = move ? ` Recently traded to the ${move.to_name || move.to} (${niceDate(move.effective)}).` : "";
  if (!injRow) {
    if (!isPlayingToday) {
      return {
        code: "available",
        pill: "Active · Not on injury report",
        cls: "good",
        line: `Status: Active (no game scheduled tonight; not listed on the latest NBA injury report).${tradeNote}`
      };
    }
    if (hasSubmittedList && !teamSubmitted && injDoc && injDoc.date === todayDate) {
      return {
        code: "available",
        pill: "Expected active · Report pending",
        cls: "good",
        line: `Status tonight: Expected available (no injury listed; team has not yet submitted its ${niceDate(todayDate)} official NBA injury report).${tradeNote}`
      };
    }
    return {
      code: "available",
      pill: "Active · Not on injury report",
      cls: "good",
      line: `Status tonight: Available (not listed on the ${repTime} NBA injury report).${tradeNote}`
    };
  }
  const raw = String(injRow.official_status || injRow.status || "").trim();
  const low = raw.toLowerCase();
  const detail = injRow.detail ? ` (${injRow.detail})` : "";
  const isOfficial = String(injRow.source || "").toLowerCase() === "official_nba";
  const updDate = injRow.report_date || etDateOf(injRow.updated);
  const refDate = todayDate || (injDoc && injDoc.date) || "";
  const isPriorDay = !!(updDate && refDate && updDate < refDate);
  const srcPhrase = isOfficial
    ? (isPriorDay
      ? `per the prior ${repTime} NBA injury report (awaiting today's update)`
      : `per the ${repTime} NBA injury report`)
    : isPriorDay
    ? `from a prior ${niceDate(updDate)} injury listing (not confirmed on today's official NBA injury report)`
    : `per a ${updDate ? niceDate(updDate) : "recent"} injury update (awaiting team submission on the official NBA report)`;
  const stPrefix = isPlayingToday ? "Status tonight" : "Status";
  if (/^out\b/.test(low)) {
    return {
      code: "out",
      stale: isPriorDay && !isOfficial,
      pill: isPriorDay && !isOfficial ? `Out (prior ${niceDate(updDate)} listing)${detail}` : `Out${detail}`,
      cls: "bad",
      line: `${stPrefix}: OUT${detail} ${srcPhrase}.${tradeNote}`
    };
  }
  if (/doubtful/.test(low)) {
    return {
      code: "doubtful",
      stale: isPriorDay && !isOfficial,
      pill: `Doubtful${detail}`,
      cls: "bad",
      line: `${stPrefix}: Doubtful${detail} ${srcPhrase}. Final status confirms before tipoff.${tradeNote}`
    };
  }
  if (/questionable|day-to-day/.test(low)) {
    return {
      code: "questionable",
      stale: isPriorDay && !isOfficial,
      pill: `Questionable${detail}`,
      cls: "warn",
      line: `${stPrefix}: Questionable${detail} ${srcPhrase}. Final status confirms before tipoff.${tradeNote}`
    };
  }
  if (/probable/.test(low)) {
    return {
      code: "probable",
      stale: isPriorDay && !isOfficial,
      pill: `Probable${detail}`,
      cls: "good",
      line: `${stPrefix}: Probable${detail} ${srcPhrase}.${tradeNote}`
    };
  }
  return {
    code: "active",
    stale: isPriorDay && !isOfficial,
    pill: `${raw || "Active"}${detail}`,
    cls: "good",
    line: `${stPrefix}: ${raw || "Active"}${detail} ${srcPhrase}.${tradeNote}`
  };
}

function selectStars(allPlayers, propsById, mustInclude = new Set(), mustIncludeSlugs = new Set()) {
  const existing = existingSlugs();
  const scored = allPlayers
    .filter(p => p.gp >= 3 && p.name && p.team)
    .map(p => {
      const impact = (p.ppg || 0) + 0.55 * (p.rpg || 0) + 0.75 * (p.apg || 0);
      const sampleMult = p.gp >= 8 ? 1.0 : 0.92;
      const slug = slugifyPlayer(p.name);
      return {
        ...p,
        slug,
        pra: round1((p.ppg || 0) + (p.rpg || 0) + (p.apg || 0)),
        impact: impact * sampleMult,
        hasToday: propsById.has(String(p.id))
      };
    })
    .sort((a, b) => b.impact - a.impact || b.ppg - a.ppg || a.name.localeCompare(b.name));

  const seenSlugs = new Set();
  const chosen = [];
  for (const p of scored) {
    if (!p.slug || seenSlugs.has(p.slug)) continue;
    // Every player with a lean today or active trade gets a page too, so searches find it (Lynold, 2026-12-18).
    if (chosen.length < TARGET_COUNT || existing.has(p.slug) || mustInclude.has(String(p.id)) || mustIncludeSlugs.has(p.slug)) {
      seenSlugs.add(p.slug);
      chosen.push(p);
    }
  }
  return chosen;
}

function renderPlayerPage({ player, propEntry, todayDate, todayGame, officialCalls, dataThrough, teamNames, nextGame, teammates, topPeers, statusTonight }) {
  // Share card: never the plain Leo card (Lynold, 2026-12-15). Tonight's game card when the player plays
  // today, else today's props card, else the newest NBA night card.
  const shareImg = (() => {
    const dir = path.join(ROOT, "img", "share");
    const has = f => fs.existsSync(path.join(dir, f));
    const gid = todayGame && todayGame.game_id != null ? String(todayGame.game_id) : "";
    if (gid && has(`game-nba-${gid}.jpg`)) return `/img/share/game-nba-${gid}.jpg`;
    if (todayDate && has(`nba-props-${todayDate}.jpg`)) return `/img/share/nba-props-${todayDate}.jpg`;
    try {
      const nights = fs.readdirSync(dir).filter(f => /^nba-(props|night)-\d{4}-\d{2}-\d{2}\.(jpg|png)$/.test(f)).sort((x, y) => x.slice(-14).localeCompare(y.slice(-14)));
      if (nights.length) return `/img/share/${nights[nights.length - 1]}`;
    } catch (e) {}
    return "/img/leo-card.png";
  })();
  const fullTeam = teamNames[player.team] || URLS.nick(player.team) || player.team;
  const tSlug = teamSlug(player.team);
  const tUrl = `/nba/teams/${tSlug}/`;
  const urlPath = `/nba/players/${player.slug}/`;
  const fullUrl = ORIGIN + urlPath;

  const playedLogs = (player.log || []).filter(r => r[3] != null && r[2] != null);
  const last10 = playedLogs.slice(-10).reverse();
  const l5Delta = round1((player.last5 || 0) - (player.ppg || 0));
  const l5Trend = l5Delta > 0.3 ? `+${l5Delta} vs season` : l5Delta < -0.3 ? `${l5Delta} vs season` : "Right on season avg";

  const ptsThresholds = thresholdsFor(player.ppg, 5, 10);
  const rebThresholds = thresholdsFor(player.rpg, 2, 4);
  const astThresholds = thresholdsFor(player.apg, 2, 2);
  const praThresholds = thresholdsFor(player.pra, 5, 20);

  const ptsRates = computeHitRates(playedLogs, 3, ptsThresholds);
  const rebRates = computeHitRates(playedLogs, 4, rebThresholds);
  const astRates = computeHitRates(playedLogs, 5, astThresholds);
  const praRates = computeHitRates(playedLogs, r => (r[3] || 0) + (r[4] || 0) + (r[5] || 0), praThresholds);

  // Pick a headline threshold near PPG for FAQ copy
  const headlinePts = ptsRates[1] || ptsRates[0];
  const headlinePtsText = headlinePts
    ? `${player.name} has scored ${headlinePts.threshold}+ points in ${headlinePts.sHit} of ${headlinePts.total} games (${Math.round(headlinePts.sPct * 100)}%) this season, and ${headlinePts.l5Hit} of the last ${headlinePts.l5N} games.`
    : `${player.name} is averaging ${player.ppg} points per game across ${player.gp} games this season.`;

  // Today's prop projection section + direct answer for search & AI
  let todayHtml = "";
  let todayFaqAnswer = "";
  let quickAnswerHtml = "";
  let title = `${player.name} NBA Player Props & Projections (${player.team}): Points, Rebounds & Assists | Leo`;
  let desc = `${player.name} (${fullTeam}) NBA player prop projections (${player.ppg} PPG, ${player.rpg} RPG, ${player.apg} APG), scoring floor hit rates, and 10-game log on Leo.`;
  let heroEyebrow = `${fullTeam} &middot; NBA Player Prop Profile &middot; Through ${niceDate(dataThrough)}`;
  let heroH1 = `${player.name} Player Props &amp; Projections`;

  if (propEntry && propEntry.markets) {
    const oppAbbr = propEntry.opp || "";
    const oppName = teamNames[oppAbbr] || URLS.nick(oppAbbr) || oppAbbr;
    const oppNick = URLS.nick(oppAbbr) || oppAbbr;
    const locWord = propEntry.home ? "vs" : "@";
    const locTitle = propEntry.home ? "vs" : "at";
    const matchupHref = todayGame && todayGame.url && fs.existsSync(path.join(ROOT, todayGame.url.replace(/^\/|\/$/g, ""), "index.html"))
      ? todayGame.url : "/nba/previews/";
    const b2bTag = propEntry.b2b
      ? `<span class="pill warn">Back-to-back game</span>`
      : `<span class="pill good">Rested</span>`;
    const statusTag = propEntry.status
      ? `<span class="pill warn">Injury report: ${esc(propEntry.status)}</span>`
      : "";

    const mDefs = [
      ["pts", "Points (PTS)"],
      ["reb", "Rebounds (REB)"],
      ["ast", "Assists (AST)"],
      ["pra", "Pts + Reb + Ast (PRA)"]
    ];

    const mRows = mDefs.map(([key, label]) => {
      const m = propEntry.markets[key];
      if (!m || m.proj == null) return "";
      const hasLine = m.line != null;
      const edgeVal = hasLine && m.edge != null ? m.edge : null;
      const edgeCls = edgeVal == null ? "" : edgeVal > 0.3 ? "pos" : edgeVal < -0.3 ? "neg" : "";
      const edgeStr = edgeVal == null ? "No line posted" : `${edgeVal > 0 ? "+" : ""}${edgeVal.toFixed(1)}`;
      const leanStr = edgeVal == null ? "Projection only" : edgeVal > 0.3 ? "Leo projects above the line" : edgeVal < -0.3 ? "Leo projects below the line" : "Near the line";
      const oddsStr = hasLine && m.over_odds != null && m.under_odds != null
        ? `O ${fmtAm(m.over_odds)} / U ${fmtAm(m.under_odds)}`
        : "Pending";
      const hitStr = hasLine && m.season_hit != null
        ? `${Math.round(m.season_hit * 100)}% season`
        : "N/A";
      return `<tr>
        <td><strong>${label}</strong>${m.official_call ? ' <span class="badge pos">Leo&#39;s Lean</span>' : ""}</td>
        <td class="num"><strong>${m.proj.toFixed(1)}</strong></td>
        <td class="num">${hasLine ? m.line.toFixed(1) : "N/A"}</td>
        <td class="num ${edgeCls}"><strong>${edgeStr}</strong></td>
        <td class="num">${m.l5_avg != null ? m.l5_avg.toFixed(1) : "N/A"}</td>
        <td class="num">${hitStr}</td>
        <td><span class="small dim">${esc(leanStr)} (${esc(oddsStr)})</span></td>
      </tr>`;
    }).filter(Boolean).join("");

    const isPlayerOut = !!(statusTonight && statusTonight.code === "out");
    const isPlayerDoubtful = !!(statusTonight && statusTonight.code === "doubtful");
    const hideProps = isPlayerOut || isPlayerDoubtful;
    const statusTitleWord = isPlayerOut ? "OUT" : "Doubtful";
    const statusActionPhrase = isPlayerOut ? "is ruled out" : "is listed doubtful";
    const statusHeadingPhrase = isPlayerOut ? "Ruled Out" : "Listed Doubtful";
    const callByMkt = new Map((officialCalls || []).map(c => [String(c.market || "").toLowerCase(), c]));
    const callBanner = (!hideProps && officialCalls.length) ? officialCalls.map(c => {
      const k = `${c.market}|${String(c.side || "").toLowerCase()}`;
      const rec = TYPE_REC[k];
      const typeWord = `${MKT_WORD[c.market] || c.market} ${String(c.side || "").toLowerCase()}s`;
      const focus = FOCUS_TYPES.has(k);
      return `
      <div class="call-banner"${focus ? ' style="border-color:#C9A84C;background:#FBF3DC"' : ""}>
        ${focus ? '<span style="display:inline-block;background:#1A2535;color:#C9A84C;font-weight:800;font-size:.7rem;letter-spacing:.06em;padding:2px 8px;border-radius:999px;margin-right:6px">BEST LEAN</span>' : ""}<strong>Leo&#39;s Lean tonight:</strong>
        ${esc(player.name)} <strong>${String(c.side || "").toLowerCase() === "under" ? "Under" : "Over"} ${c.line} ${esc(MKT_WORD[c.market] || c.market)}</strong>
        at ${fmtAm(c.price)}. Leo projects ${c.proj}.${rec ? ` Leo's ${esc(typeWord)} are ${rec.w}-${rec.l} since Dec 16.` : ""}
      </div>`;
    }).join("") : "";

    const ptsM = propEntry.markets.pts || {};
    const rebM = propEntry.markets.reb || {};
    const astM = propEntry.markets.ast || {};
    const ptsP = ptsM.proj != null ? ptsM.proj.toFixed(1) : String(player.ppg);
    const rebP = rebM.proj != null ? rebM.proj.toFixed(1) : String(player.rpg);
    const astP = astM.proj != null ? astM.proj.toFixed(1) : String(player.apg);
    const minP = propEntry.minutes != null ? propEntry.minutes.toFixed(1) : String(player.mpg);

    const lineComparisons = [];
    if (!hideProps) {
      for (const [k, nm] of [["pts", "points"], ["reb", "rebounds"], ["ast", "assists"]]) {
        const locked = callByMkt.get(k);
        if (locked && locked.line != null) {
          const sideLbl = String(locked.side || "").toLowerCase() === "under" ? "Under lean" : "Over lean";
          const projVal = locked.proj != null ? Number(locked.proj).toFixed(1) : (propEntry.markets[k] && propEntry.markets[k].proj != null ? propEntry.markets[k].proj.toFixed(1) : "");
          lineComparisons.push(`${nm} line ${Number(locked.line).toFixed(1)} (Leo ${projVal}, ${sideLbl})`);
          continue;
        }
        const m = propEntry.markets[k];
        if (m && m.line != null && m.proj != null) {
          const diff = m.proj - m.line;
          const lean = diff > 0.3 ? "Over lean" : diff < -0.3 ? "Under lean" : "near the line";
          lineComparisons.push(`${nm} line ${m.line.toFixed(1)} (Leo ${m.proj.toFixed(1)}, ${lean})`);
        }
      }
    }
    const lineSentence = lineComparisons.length
      ? ` Against posted market lines: ${lineComparisons.join("; ")}.`
      : ` Market prop lines update automatically as soon as they post.`;
    const callSentence = (!hideProps && officialCalls.length)
      ? ` Leo's Lean active today: ${officialCalls.map(c => `${String(c.side || "").toUpperCase()} ${c.line} ${String(c.market || "").toUpperCase()} (${fmtAm(c.price)})`).join(", ")}.`
      : ` Projections are shown for research unless badged Leo's Lean.`;

    title = hideProps
      ? `Is ${player.name} Playing Tonight ${locTitle} ${oppNick} (${niceDate(todayDate)})? ${statusTitleWord} Injury Update | Leo`
      : `${player.name} Props Tonight ${locTitle} ${oppNick} (${niceDate(todayDate)}): Injury Status, Points, Rebounds & Assists | Leo`;
    desc = hideProps
      ? `${statusTonight.line} No active player prop projections or leans are posted while ${player.name} ${statusActionPhrase}.`
      : `${statusTonight ? statusTonight.line + " " : ""}Leo projects ${player.name} for ${ptsP} PTS, ${rebP} REB, and ${astP} AST ${locTitle} ${oppName} on ${longDate(todayDate)}.${lineComparisons.length ? ` ${lineComparisons[0]}.` : ""}`;
    heroEyebrow = `${fullTeam} ${locWord} ${oppAbbr} &middot; ${longDate(todayDate)} &middot; ${hideProps ? "Injury Status Update" : "Live Prop Projections"}`;
    heroH1 = hideProps
      ? `${player.name} Injury Status ${locTitle} ${esc(oppNick)}`
      : `${player.name} Props Tonight ${locTitle} ${esc(oppNick)}`;

    todayFaqAnswer = hideProps
      ? `${statusTonight.line} Because ${player.name} ${statusActionPhrase} for ${longDate(todayDate)} (${player.team} ${locWord} ${oppAbbr}), Leo does not post player prop projections or leans for him tonight.`
      : `${statusTonight ? statusTonight.line + " " : ""}For ${longDate(todayDate)} (${player.team} ${locWord} ${oppAbbr}), Leo projects ${player.name} for ${ptsP} points, ${rebP} rebounds, and ${astP} assists in ${minP} projected minutes.${lineSentence}${callSentence} Leo computes every projection independently with zero sportsbook lines as inputs.`;

    quickAnswerHtml = hideProps
      ? `
      <section class="qa-box" id="quick-answer" aria-label="Quick answer for tonight's status">
        <div class="qa-k">Quick Answer &middot; ${esc(longDate(todayDate))} (${esc(player.team)} ${locWord} ${esc(oppAbbr)})</div>
        <p class="qa-p" id="status-tonight" style="margin:0 0 6px"><strong>${esc(statusTonight.line)}</strong></p>
        <p class="qa-p">No player prop projections or leans are posted for <strong>${esc(player.name)}</strong> while he ${statusActionPhrase}. See the <a href="${esc(matchupHref)}">${esc(player.team)} ${locWord} ${esc(oppAbbr)} matchup page</a> for teammate usage and updated win probabilities.</p>
      </section>`
      : `
      <section class="qa-box" id="quick-answer" aria-label="Quick answer for tonight's status and props">
        <div class="qa-k">Quick Answer &middot; ${esc(longDate(todayDate))} (${esc(player.team)} ${locWord} ${esc(oppAbbr)})</div>
        ${statusTonight ? `<p class="qa-p" id="status-tonight" style="margin:0 0 6px"><strong>${esc(statusTonight.line)}</strong></p>` : ""}
        <p class="qa-p">Leo projects <strong>${esc(player.name)}</strong> for <strong>${esc(ptsP)} points, ${esc(rebP)} rebounds, and ${esc(astP)} assists</strong> in ${esc(minP)} projected minutes ${locTitle} the ${esc(oppName)}.${esc(lineSentence)}${esc(callSentence)}</p>
      </section>`;

    todayHtml = hideProps
      ? `
      <section class="panel" aria-label="Player ${statusHeadingPhrase.toLowerCase()} tonight">
        <div class="panel-head">
          <div>
            <p class="eyebrow" style="margin:0 0 3px">Slate: ${esc(longDate(todayDate))} &middot; Injury Report</p>
            <h2 style="margin:0">${esc(player.name)} ${statusHeadingPhrase} ${locWord} ${esc(oppName)}</h2>
          </div>
          <div class="chips">${statusTag}</div>
        </div>
        <p style="margin:0 0 12px">${esc(statusTonight.line)} Prop projections and leans are hidden while ${esc(player.name)} ${statusActionPhrase}.</p>
        <div class="btn-row">
          <a class="btn" href="${esc(matchupHref)}">View ${esc(player.team)} ${locWord} ${esc(oppAbbr)} Matchup &rarr;</a>
          <a class="btn secondary" href="/nba/tools/player-props/">All Active NBA Player Props &rarr;</a>
        </div>
      </section>`
      : `
      <section class="panel" aria-label="Today's Leo Prop Projections">
        <div class="panel-head">
          <div>
            <p class="eyebrow" style="margin:0 0 3px">Slate: ${esc(longDate(todayDate))} &middot; Independent Model</p>
            <h2 style="margin:0">${esc(player.name)} Projections ${locWord} ${esc(oppName)}</h2>
          </div>
          <div class="chips">
            <span class="pill">Proj MIN: ${esc(minP)}</span>
            ${b2bTag}
            ${statusTag}
          </div>
        </div>
        ${callBanner}
        <p class="small dim" style="margin:0 0 12px">Leo projects points, rebounds, assists, and PRA from player game logs, opponent pace, rest/travel workload, and teammate injury minutes before comparing against posted market lines. <a href="${esc(matchupHref)}">View ${esc(player.team)} ${locWord} ${esc(oppAbbr)} matchup page &rarr;</a></p>
        <div class="table-wrap">
          <table class="p-table">
            <thead>
              <tr>
                <th>Market</th>
                <th class="num">Leo Proj</th>
                <th class="num">Market Line</th>
                <th class="num">Model Diff</th>
                <th class="num">Last 5 Avg</th>
                <th class="num">Over Hit %</th>
                <th>Read &amp; Odds</th>
              </tr>
            </thead>
            <tbody>${mRows}</tbody>
          </table>
        </div>
        <div class="btn-row" style="margin-top:12px">
          <a class="btn" href="/nba/tools/player-props/">Open NBA Player Props Workbench &rarr;</a>
          <a class="btn secondary" href="${esc(matchupHref)}">Full Game Matchup &rarr;</a>
        </div>
      </section>`;
  } else {
    const ng = nextGame[player.team];
    const nextLine = ng
      ? `Next scheduled game: <strong>${esc(player.team)} ${ng.home ? "vs" : "@"} ${esc(teamNames[ng.opp] || ng.opp)}</strong> on <strong>${esc(longDate(ng.date))}</strong>. Live prop projections publish automatically each morning on game day.`
      : `Live prop projections publish automatically each morning when the ${esc(fullTeam)} are on the NBA slate.`;
    title = `Is ${player.name} Playing Tonight? Injury Status & NBA Props (${player.team}) | Leo`;
    desc = `${statusTonight ? statusTonight.line + " " : ""}${player.name} (${fullTeam}) averages ${player.ppg} PPG, ${player.rpg} RPG, and ${player.apg} APG with 10-game logs and hit rates on Leo.`;
    todayFaqAnswer = `${statusTonight ? statusTonight.line + " " : ""}When the ${fullTeam} are on the slate, Leo publishes pre-tip projections for ${player.name} across points, rebounds, assists, and PRA. Season baseline: ${player.ppg} PPG, ${player.rpg} RPG, ${player.apg} APG (${player.pra} PRA) in ${player.mpg} MPG.${ng ? ` Next scheduled game is ${longDate(ng.date)} ${ng.home ? "vs" : "@"} ${teamNames[ng.opp] || ng.opp}.` : ""}`;
    quickAnswerHtml = `
      <section class="qa-box" id="quick-answer" aria-label="Status tonight and season prop baseline">
        <div class="qa-k">Quick Answer &middot; Status Tonight &amp; 2026-27 Baseline</div>
        ${statusTonight ? `<p class="qa-p" id="status-tonight" style="margin:0 0 6px"><strong>${esc(statusTonight.line)}</strong></p>` : ""}
        <p class="qa-p"><strong>${esc(player.name)}</strong> (${esc(fullTeam)}) averages <strong>${player.ppg} PPG, ${player.rpg} RPG, and ${player.apg} APG</strong> (${player.pra} PRA) in ${player.mpg} MPG across ${player.gp} games (${player.last5} PPG over his last 5). ${nextLine}</p>
      </section>`;
    todayHtml = `
      <section class="panel" aria-label="Next Game and Season Baseline">
        <p class="eyebrow" style="margin:0 0 3px">Off-Day Baseline &middot; Auto-Updates Daily</p>
        <h2 style="margin:0 0 8px">Next Matchup &amp; Prop Baseline</h2>
        <p style="margin:0 0 12px">${nextLine}</p>
        <div class="btn-row">
          <a class="btn" href="/nba/tools/player-props/">See Tonight&#39;s Active NBA Props &rarr;</a>
          <a class="btn secondary" href="${esc(tUrl)}">${esc(fullTeam)} Team Page &rarr;</a>
        </div>
      </section>`;
  }

  function renderRateRows(label, rates) {
    return rates.map(r => `<tr>
      <td><strong>${r.threshold}+ ${label}</strong></td>
      <td class="num"><strong>${Math.round(r.sPct * 100)}%</strong> <span class="small dim">(${r.sHit}/${r.total})</span></td>
      <td class="num">${Math.round(r.l10Pct * 100)}% <span class="small dim">(${r.l10Hit}/${r.l10N})</span></td>
      <td class="num">${Math.round(r.l5Pct * 100)}% <span class="small dim">(${r.l5Hit}/${r.l5N})</span></td>
      <td class="num">${esc(r.fairAm)}</td>
    </tr>`).join("");
  }

  const logRows = last10.map(r => {
    const pra = (r[3] || 0) + (r[4] || 0) + (r[5] || 0);
    return `<tr>
      <td>${esc(niceDate(r[0]))}</td>
      <td><strong>${esc(r[1])}</strong></td>
      <td class="num">${r[2]}</td>
      <td class="num"><strong>${r[3]}</strong></td>
      <td class="num">${r[4]}</td>
      <td class="num">${r[5]}</td>
      <td class="num"><strong>${pra}</strong></td>
    </tr>`;
  }).join("");

  // Item 13: "Leo's leans on <player>" history table (date, lean, line, actual, result)
  const pLeans = LEAN_HIST.byId.get(String(player.id)) || LEAN_HIST.bySlug.get(player.slug) || [];
  const mkLabel = m => ({ pts: "Points", reb: "Rebounds", ast: "Assists", pra: "PRA" }[m] || String(m || "").toUpperCase());
  const leanHistRows = pLeans.map(h => {
    const sideStr = h.side === "under" ? "Under" : "Over";
    const resBadge = h.result === "W" ? `<span class="pill good">Won</span>`
      : h.result === "L" ? `<span class="pill warn">Lost</span>`
      : h.result === "P" ? `<span class="pill">Push</span>`
      : h.result === "void" ? `<span class="pill">Void</span>`
      : `<span class="pill">Pending</span>`;
    return `<tr>
      <td>${esc(niceDate(h.date))}</td>
      <td><strong>${esc(sideStr)} ${esc(h.line)} ${esc(mkLabel(h.market))}</strong>${h.price != null ? ` <span class="small dim">(${esc(fmtAm(h.price))})</span>` : ""}</td>
      <td class="num">${esc(h.line)}</td>
      <td class="num">${h.actual != null ? `<strong>${esc(h.actual)}</strong>` : "Pending"}</td>
      <td>${resBadge}</td>
    </tr>`;
  }).join("");
  const gradedLeans = pLeans.filter(h => h.result === "W" || h.result === "L");
  const lw = gradedLeans.filter(h => h.result === "W").length;
  const ll = gradedLeans.filter(h => h.result === "L").length;
  const leanHistoryHtml = pLeans.length ? `
  <section class="panel" id="lean-history" aria-label="Leo's leans on ${esc(player.name)}">
    <p class="eyebrow" style="margin:0 0 3px">Graded Lean Log &middot; Since Dec 16${gradedLeans.length ? ` &middot; ${lw}-${ll}` : ""}</p>
    <h2 style="margin:0 0 10px">Leo&rsquo;s leans on ${esc(player.name)}</h2>
    <div class="table-wrap">
      <table class="p-table">
        <thead><tr><th>Date</th><th>Lean</th><th class="num">Line</th><th class="num">Actual</th><th>Result</th></tr></thead>
        <tbody>${leanHistRows}</tbody>
      </table>
    </div>
  </section>` : "";

  const faqItems = [
    ...(statusTonight ? [{
      q: `Is ${player.name} playing tonight?`,
      a: statusTonight.line
    }] : []),
    {
      q: `${player.name} points, rebounds, assists prop tonight`,
      a: todayFaqAnswer
    },
    {
      q: `What are ${player.name}'s NBA season averages for points, rebounds, and assists?`,
      a: `Through ${dataThrough}, ${player.name} (${fullTeam}) is averaging ${player.ppg} points, ${player.rpg} rebounds, and ${player.apg} assists (${player.pra} PRA) in ${player.mpg} minutes per game across ${player.gp} games, with a season high of ${player.high} points and a ${player.last5} PPG average over the last five games.`
    },
    {
      q: `How often has ${player.name} hit key scoring prop floors this season?`,
      a: headlinePtsText
    }
  ];

  const dateModifiedIso = /^\d{4}-\d{2}-\d{2}$/.test(String(dataThrough || ""))
    ? `${dataThrough}T12:00:00Z`
    : new Date().toISOString();
  const jsonldProfile = {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    "dateModified": dateModifiedIso,
    "mainEntity": {
      "@type": "Person",
      "name": player.name,
      "memberOf": {
        "@type": "SportsTeam",
        "name": fullTeam,
        "sport": "Basketball"
      },
      "description": `${player.name} (${fullTeam}) NBA player prop projections, PTS/REB/AST/PRA floor hit rates, and recent game logs on Leo by New Dawn Horizon.`
    }
  };

  const jsonldBreadcrumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Home", "item": `${ORIGIN}/` },
      { "@type": "ListItem", "position": 2, "name": "NBA", "item": `${ORIGIN}/nba/previews/` },
      { "@type": "ListItem", "position": 3, "name": "NBA Players", "item": `${ORIGIN}/nba/players/` },
      { "@type": "ListItem", "position": 4, "name": player.name, "item": fullUrl }
    ]
  };

  const jsonldFaq = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": faqItems.map(item => ({
      "@type": "Question",
      "name": item.q,
      "acceptedAnswer": { "@type": "Answer", "text": item.a }
    }))
  };

  const peerLinksHtml = [
    ...teammates.map(t => `<a class="peer-chip" href="/nba/players/${esc(t.slug)}/"><strong>${esc(t.name)}</strong><span>${esc(t.team)} &middot; ${t.ppg} PPG</span></a>`),
    ...topPeers.map(t => `<a class="peer-chip" href="/nba/players/${esc(t.slug)}/"><strong>${esc(t.name)}</strong><span>${esc(t.team)} &middot; ${t.ppg} PPG</span></a>`)
  ].join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
${GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(fullUrl)}">
<meta property="og:type" content="profile">
<meta property="og:site_name" content="Leo">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(fullUrl)}">
<meta property="og:image" content="${ORIGIN}${shareImg}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${ORIGIN}${shareImg}">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/scoreboard.css">
<script type="application/ld+json">${JSON.stringify(jsonldProfile)}</script>
<script type="application/ld+json">${JSON.stringify(jsonldBreadcrumbs)}</script>
<script type="application/ld+json">${JSON.stringify(jsonldFaq)}</script>
<style>
.pl-wrap{max-width:1040px;margin:0 auto}
.crumbs{font-size:.78rem;color:var(--text-dim);margin:0 0 12px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.crumbs a{color:var(--accent2);text-decoration:none;font-weight:700}
.crumbs a:hover{text-decoration:underline}
.pl-hero{background:var(--bg-card);border:1px solid var(--border);border-top:3px solid #C9A84C;border-radius:16px;padding:22px 24px;margin-bottom:18px;box-shadow:var(--shadow-sm);display:flex;gap:18px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.pl-hero-left{display:flex;gap:16px;align-items:center;min-width:0;flex:1 1 320px}
.pl-logo{width:56px;height:56px;object-fit:contain;flex:none;background:var(--bg-elev);border-radius:12px;padding:6px;border:1px solid var(--border)}
.pl-hero h1{margin:2px 0 6px;font-size:clamp(1.6rem,3.4vw,2.2rem);line-height:1.12}
.pl-kpis{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin:0 0 20px}
.pl-kpi{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:12px 13px}
.pl-kpi.navy{background:#1A2535;border-color:#1A2535;color:#F5F0E8}
.pl-kpi .lbl{font-size:.66rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#8A6B1E;margin-bottom:3px}
.pl-kpi.navy .lbl{color:#E4C878}
.pl-kpi .val{font-family:'EB Garamond',Georgia,serif;font-size:1.55rem;font-weight:700;line-height:1.1;color:var(--accent2)}
.pl-kpi.navy .val{color:#fff}
.pl-kpi .sub{font-size:.72rem;color:var(--text-dim);margin-top:3px}
.pl-kpi.navy .sub{color:rgba(245,240,232,.78)}
.panel{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;padding:20px 22px;margin:0 0 18px;box-shadow:var(--shadow-sm)}
.panel-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:10px}
.chips{display:flex;gap:6px;flex-wrap:wrap}
.pill{display:inline-block;padding:4px 10px;border-radius:999px;font-size:.74rem;font-weight:800;background:var(--bg-elev);color:var(--accent2);border:1px solid var(--border)}
.pill.good{background:#E3F5EA;color:#166534;border-color:#B7E4C7}
.pill.warn{background:#FEF3D6;color:#7A5D14;border-color:#E7D39E}
.call-banner{background:#EEF9F1;border:1px solid #B7E4C7;border-left:4px solid #166534;color:#14532D;border-radius:10px;padding:10px 14px;margin:0 0 12px;font-size:.88rem}
.table-wrap{overflow-x:auto;border:1px solid var(--border);border-radius:12px}
table.p-table{width:100%;border-collapse:collapse;font-size:.86rem;margin:0}
table.p-table th{background:var(--bg-elev);color:var(--text-dim);font-size:.66rem;font-weight:800;text-transform:uppercase;letter-spacing:.06em;padding:9px 11px;text-align:left;white-space:nowrap}
table.p-table td{padding:9px 11px;border-top:1px solid var(--border);white-space:nowrap}
table.p-table .num{text-align:right;font-variant-numeric:tabular-nums}
.pos{color:#166534;font-weight:700}
.neg{color:#991B1B;font-weight:700}
.rate-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:0 0 18px}
.btn-row{display:flex;gap:8px;flex-wrap:wrap}
.peer-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(185px,1fr));gap:9px;margin-top:10px}
.peer-chip{display:block;padding:10px 12px;background:var(--bg-elev);border:1px solid var(--border);border-radius:10px;text-decoration:none;color:var(--accent2)}
.peer-chip:hover{border-color:#C9A84C;background:#FFFDF9}
.peer-chip strong{display:block;font-size:.86rem}
.peer-chip span{font-size:.74rem;color:var(--text-dim)}
.faq-item{padding:12px 0;border-top:1px solid var(--border)}
.faq-item:first-of-type{border-top:0;padding-top:0}
.faq-item h3{margin:0 0 5px;font-size:1.02rem}
.faq-item p{margin:0;font-size:.9rem;line-height:1.55}
.pl-lead{background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:16px;padding:18px 20px;margin:18px 0 8px;display:grid;grid-template-columns:1.25fr 1fr;gap:14px;align-items:center}
.qa-box{background:#FFFDF8;border:1px solid #E5DEC9;border-left:4px solid #C9A84C;border-radius:12px;padding:14px 18px;margin:0 0 16px;box-shadow:var(--shadow-sm)}
.qa-k{font-size:.66rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#8A6B1E;margin:0 0 4px}
.qa-p{margin:0;font-size:.93rem;line-height:1.55;color:#1A2535}
.top-signup{background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:14px;padding:14px 18px;margin:0 0 18px;display:grid;grid-template-columns:1.15fr 1fr;gap:12px;align-items:center;box-shadow:var(--shadow-sm)}
.top-signup .ts-k{font-size:.64rem;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:#E4C878;margin:0 0 2px}
.top-signup .ts-h{font-family:'EB Garamond',Georgia,serif;font-size:1.25rem;font-weight:600;color:#fff;margin:0 0 2px;line-height:1.15}
.top-signup .ts-p{margin:0;font-size:.8rem;color:rgba(245,240,232,.82);line-height:1.4}
@media (max-width:860px){.pl-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}.rate-grid{grid-template-columns:1fr}}
@media (max-width:720px){.pl-lead,.top-signup{grid-template-columns:1fr}}
@media (max-width:520px){.pl-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.pl-hero{padding:16px}.panel{padding:16px}}
</style>
</head>
<body>
<nav id="nav"></nav>
<main class="scoreboard-shell pl-wrap">
  <nav class="crumbs" aria-label="Breadcrumb">
    <a href="/">Home</a> &rsaquo;
    <a href="/nba/previews/">NBA</a> &rsaquo;
    <a href="/nba/players/">Players</a> &rsaquo;
    <span>${esc(player.name)}</span>
  </nav>

  <section class="pl-hero">
    <div class="pl-hero-left">
      <img class="pl-logo" src="${esc(teamLogo(player.team))}" alt="${esc(fullTeam)} logo" width="56" height="56" onerror="this.style.visibility='hidden'">
      <div>
        <p class="eyebrow" style="margin:0">${heroEyebrow}</p>
        <h1>${heroH1}</h1>
        <p class="subtitle" style="margin:0">${player.ppg} PPG &middot; ${player.rpg} RPG &middot; ${player.apg} APG &middot; ${player.pra} PRA across ${player.gp} games (${player.mpg} MPG).</p>
      </div>
    </div>
    <div class="btn-row">
      <a class="btn" href="/nba/tools/player-props/">All NBA Props &rarr;</a>
      <a class="btn secondary" href="${esc(tUrl)}">${esc(player.team)} Team Page</a>
    </div>
  </section>

  ${quickAnswerHtml}

  ${todayHtml}

  ${leanHistoryHtml}

  <section class="top-signup" id="signup" data-leo-top-signup aria-label="Get Leo's Free NBA Card">
    <div>
      <div class="ts-k">Free Daily NBA Card &middot; Before Tipoff</div>
      <div class="ts-h">Get tonight&rsquo;s free NBA card by email</div>
      <p class="ts-p">Projections, injury updates, and official calls before tip, graded in public. Or <a href="/membership/#join" style="color:#E4C878;font-weight:700;text-decoration:underline">start a 7-day free trial</a> for the Member Lab.</p>
    </div>
    <form class="lydia-signup-form" data-list="free-preview" data-thanks="You&#39;re on the list. Tonight&#39;s NBA card arrives before tip." style="display:flex;gap:8px;flex-wrap:wrap">
      <input type="hidden" name="bot-field">
      <input type="email" name="email" required placeholder="you@example.com" aria-label="Email address" style="flex:1 1 160px;min-width:0;border:0;border-radius:9px;padding:9px 12px;background:#fff;color:#2A2620">
      <button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:9px 15px;font-weight:900;cursor:pointer;white-space:nowrap">Send Free Card</button>
    </form>
  </section>

  <section class="pl-kpis" aria-label="Season Averages">
    <div class="pl-kpi navy"><div class="lbl">Points</div><div class="val">${player.ppg}</div><div class="sub">${player.gp} games played</div></div>
    <div class="pl-kpi"><div class="lbl">Rebounds</div><div class="val">${player.rpg}</div><div class="sub">Season RPG</div></div>
    <div class="pl-kpi"><div class="lbl">Assists</div><div class="val">${player.apg}</div><div class="sub">Season APG</div></div>
    <div class="pl-kpi"><div class="lbl">PRA</div><div class="val">${player.pra}</div><div class="sub">Pts + Reb + Ast</div></div>
    <div class="pl-kpi"><div class="lbl">Last 5 PPG</div><div class="val">${player.last5}</div><div class="sub">${esc(l5Trend)}</div></div>
    <div class="pl-kpi"><div class="lbl">Season High</div><div class="val">${player.high}</div><div class="sub">${player.mpg} MPG avg</div></div>
  </section>

  <div class="rate-grid">
    <section class="panel" style="margin:0">
      <h2 style="margin:0 0 6px;font-size:1.15rem">Points Prop Floor Hit Rates</h2>
      <p class="small dim" style="margin:0 0 10px">Share of games ${esc(player.name)} cleared each scoring threshold, with implied fair odds.</p>
      <div class="table-wrap">
        <table class="p-table">
          <thead><tr><th>Floor</th><th class="num">Season</th><th class="num">Last 10</th><th class="num">Last 5</th><th class="num">Fair Odds</th></tr></thead>
          <tbody>${renderRateRows("PTS", ptsRates)}</tbody>
        </table>
      </div>
    </section>

    <section class="panel" style="margin:0">
      <h2 style="margin:0 0 6px;font-size:1.15rem">PTS + REB + AST (PRA) Hit Rates</h2>
      <p class="small dim" style="margin:0 0 10px">Combined box-score production hit rates across the full ${player.gp}-game sample.</p>
      <div class="table-wrap">
        <table class="p-table">
          <thead><tr><th>Floor</th><th class="num">Season</th><th class="num">Last 10</th><th class="num">Last 5</th><th class="num">Fair Odds</th></tr></thead>
          <tbody>${renderRateRows("PRA", praRates)}</tbody>
        </table>
      </div>
    </section>

    <section class="panel" style="margin:0">
      <h2 style="margin:0 0 6px;font-size:1.15rem">Rebounds Floor Hit Rates</h2>
      <div class="table-wrap">
        <table class="p-table">
          <thead><tr><th>Floor</th><th class="num">Season</th><th class="num">Last 10</th><th class="num">Last 5</th><th class="num">Fair Odds</th></tr></thead>
          <tbody>${renderRateRows("REB", rebRates)}</tbody>
        </table>
      </div>
    </section>

    <section class="panel" style="margin:0">
      <h2 style="margin:0 0 6px;font-size:1.15rem">Assists Floor Hit Rates</h2>
      <div class="table-wrap">
        <table class="p-table">
          <thead><tr><th>Floor</th><th class="num">Season</th><th class="num">Last 10</th><th class="num">Last 5</th><th class="num">Fair Odds</th></tr></thead>
          <tbody>${renderRateRows("AST", astRates)}</tbody>
        </table>
      </div>
    </section>
  </div>

  <section class="panel" aria-label="Recent 10-Game Log">
    <h2 style="margin:0 0 6px">Recent 10-Game Box Score Log</h2>
    <p class="small dim" style="margin:0 0 12px">Most recent played games through ${esc(niceDate(dataThrough))}. Use the <a href="/no-vig-odds-calculator-guide/">No-Vig Fair Odds Calculator</a> or <a href="/tools/hold-calculator/">Hold Calculator</a> to strip sportsbook margin before comparing prop prices.</p>
    <div class="table-wrap">
      <table class="p-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Opp</th>
            <th class="num">MIN</th>
            <th class="num">PTS</th>
            <th class="num">REB</th>
            <th class="num">AST</th>
            <th class="num">PRA</th>
          </tr>
        </thead>
        <tbody>${logRows || '<tr><td colspan="7">No played games logged yet.</td></tr>'}</tbody>
      </table>
    </div>
  </section>

  <section class="panel" aria-label="Frequently Asked Questions">
    <h2 style="margin:0 0 12px">Frequently Asked Questions</h2>
    ${faqItems.map(item => `<div class="faq-item"><h3>${esc(item.q)}</h3><p>${esc(item.a)}</p></div>`).join("")}
  </section>

  <section class="panel" aria-label="More NBA Star Player Prop Profiles">
    <h2 style="margin:0 0 4px;font-size:1.15rem">More NBA Star Prop Profiles &amp; Research</h2>
    <p class="small dim" style="margin:0">Browse all 490 players on the <a href="/nba/players/">NBA Player Scoring Leaderboard</a>, read the <a href="/articles/nba-back-to-back-travel-jet-lag-study/">NBA Back-to-Back &amp; Jet-Lag Study</a>, or check <a href="/nba/results/">Leo&#39;s graded NBA results</a>.</p>
    <div class="peer-grid">${peerLinksHtml}</div>
  </section>

  <section class="pl-lead" aria-label="Free Morning Edge Email">
    <div>
      <div style="font-size:.66rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#E4C878">Free 10 AM ET Delivery</div>
      <div style="font-family:'EB Garamond',Georgia,serif;font-size:1.38rem;font-weight:600;color:#fff;margin:2px 0 4px">Get Tonight&#39;s NBA Prop Cheat Sheet Free</div>
      <p style="margin:0;font-size:.82rem;color:rgba(245,240,232,.8)">Points, rebounds, assists, and PRA projections delivered before tip. <a href="/membership/#join" style="color:#E4C878;font-weight:700;text-decoration:underline">Start a 7-day free trial</a> ($0 for 7 days, then $10/wk).</p>
    </div>
    <form class="lydia-signup-form" data-list="free-preview" data-thanks="You&#39;re on the list. Tonight&#39;s NBA Prop Cheat Sheet arrives before tip." style="display:flex;gap:8px;flex-wrap:wrap">
      <input type="hidden" name="bot-field">
      <input type="email" name="email" required placeholder="you@example.com" aria-label="Email address" style="flex:1 1 160px;min-width:0;border:0;border-radius:9px;padding:9px 12px;background:#fff;color:#2A2620">
      <button type="submit" style="background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:9px 15px;font-weight:900;cursor:pointer">Send Free Card</button>
    </form>
  </section>

  <div class="notice warn" style="margin-top:14px">
    Analysis and statistical projections only, not betting advice. All projections are independent of sportsbook lines and graded publicly with misses included. 21+. If gambling stops being fun, call 1-800-MY-RESET.
  </div>
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>renderNav("/nba/players/"); renderFooter();</script>
</body>
</html>
`;
}

function main() {
  const pl = readJson(path.join(DATA_DIR, "player-log.json"), null);
  if (!pl || !Array.isArray(pl.players) || !pl.players.length) {
    console.log("build-nba-player-pages: data/nba/player-log.json missing or empty; skipping.");
    return;
  }

  const props = readJson(path.join(DATA_DIR, "props-today.json"), { date: "", players: [], games: [], official_calls: [] });
  const todayDate = props.date || pl.data_through || new Date().toISOString().slice(0, 10);
  const { teamNames, nextGame } = loadSchedule(todayDate);

  const propsById = new Map();
  for (const p of (props.players || [])) propsById.set(String(p.id), p);

  const gamesById = new Map();
  for (const g of (props.games || [])) gamesById.set(String(g.game_id), g);

  const callsByPlayerId = new Map();
  for (const c of (props.official_calls || [])) {
    const k = String(c.player_id);
    if (!callsByPlayerId.has(k)) callsByPlayerId.set(k, []);
    callsByPlayerId.get(k).push(c);
  }

  const { injDoc, injByName, submittedTeams, moveByName, moveSlugs } = loadInjuriesAndMoves();
  const adjustedPlayers = pl.players.map(p => {
    const mv = moveByName.get(normPlayerKey(p.name));
    if (mv && mv.to && todayDate >= mv.effective && p.team === mv.from) {
      return { ...p, team: mv.to };
    }
    return p;
  });

  // Include rotation players (>=15 MPG) on today's injury report so searched injured vets (e.g. Draymond Green, Al Horford) never 404.
  const todayTeams = new Set();
  for (const g of gamesById.values()) {
    if (g.home) todayTeams.add(g.home);
    if (g.away) todayTeams.add(g.away);
  }
  const mustSlugs = new Set(moveSlugs);
  for (const p of adjustedPlayers) {
    if (p.gp >= 3 && (p.mpg || 0) >= 15 && todayTeams.has(p.team) && injByName.has(normPlayerKey(p.name))) {
      const sl = slugifyPlayer(p.name);
      if (sl) mustSlugs.add(sl);
    }
  }

  const stars = selectStars(adjustedPlayers, propsById, new Set(callsByPlayerId.keys()), mustSlugs);
  const byTeam = new Map();
  for (const s of stars) {
    if (!byTeam.has(s.team)) byTeam.set(s.team, []);
    byTeam.get(s.team).push(s);
  }

  const indexById = {};
  const indexList = [];

  for (let i = 0; i < stars.length; i++) {
    const player = stars[i];
    const propEntry = propsById.get(String(player.id)) || null;
    const todayGame = propEntry ? (gamesById.get(String(propEntry.game_id)) || null) : null;
    const officialCalls = callsByPlayerId.get(String(player.id)) || [];
    const pKey = normPlayerKey(player.name);
    const rawInjRow = injByName.get(pKey) || null;
    const injRow = resolveFreshInjuryRow(player, rawInjRow, injDoc, submittedTeams);
    const move = moveByName.get(pKey) || null;
    const statusTonight = statusTonightMeta(player, injRow, injDoc, move, {
      todayDate,
      isPlayingToday: !!propEntry || todayTeams.has(player.team),
      teamSubmitted: submittedTeams.has(player.team),
      hasSubmittedList: submittedTeams.size > 0
    });

    const teammates = (byTeam.get(player.team) || []).filter(t => t.id !== player.id).slice(0, 3);
    const teammateIds = new Set([player.id, ...teammates.map(t => t.id)]);
    const topPeers = stars
      .filter(s => !teammateIds.has(s.id))
      .slice(0, Math.max(4, 8 - teammates.length));

    const html = renderPlayerPage({
      player,
      propEntry,
      todayDate,
      todayGame,
      officialCalls,
      dataThrough: pl.data_through || todayDate,
      teamNames,
      nextGame,
      teammates,
      topPeers,
      statusTonight
    });

    const dir = path.join(PLAYERS_DIR, player.slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), html, "utf8");

    const entry = {
      id: String(player.id),
      name: player.name,
      team: player.team,
      slug: player.slug,
      url: `/nba/players/${player.slug}/`,
      ppg: player.ppg,
      rpg: player.rpg,
      apg: player.apg,
      pra: player.pra,
      has_today: !!propEntry
    };
    indexById[entry.id] = entry;
    indexList.push(entry);
  }

  const indexPayload = {
    updated_at: new Date().toISOString(),
    data_through: pl.data_through || todayDate,
    slate_date: todayDate,
    count: indexList.length,
    by_id: indexById,
    players: indexList
  };
  fs.writeFileSync(path.join(DATA_DIR, "player-pages-index.json"), JSON.stringify(indexPayload, null, 2) + "\n", "utf8");

  const withToday = indexList.filter(p => p.has_today).length;
  console.log(`build-nba-player-pages: wrote ${indexList.length} player pages (${withToday} with ${todayDate} live prop projections)`);
}

if (require.main === module) main();
module.exports = { slugifyPlayer, selectStars, etDateOf, resolveFreshInjuryRow, statusTonightMeta, main };
