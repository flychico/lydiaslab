#!/usr/bin/env node
"use strict";
/**
 * Build data/seo/gsc-queue.json — pre-computed daily Google Search Console
 * indexing & scoring manifest for Claude's Search Console scheduled task.
 *
 * Pre-verifies every candidate URL against sitemap.xml, excludes dated
 * "-prediction-odds-" URLs, filters out OUT/Doubtful players, and splits
 * candidates into clean priority buckets:
 *   1. priority_hubs         (editable priority-urls.json + active NFL week/TD hubs + recent new sitemap hubs)
 *   2. games_tomorrow        (tomorrow's NBA & NFL evergreen matchup pages)
 *   3. nfl_next_7d           (NFL evergreen matchup pages 2 to 7 days out)
 *   4. nba_2_to_3d           (NBA evergreen matchup pages 2 to 3 days out)
 *   5. players_tomorrow      (healthy top players in tomorrow's games, never today's)
 *   6. today_games_for_score (today's NBA & NFL matchup pages for Part B3 SCORE, capped at 10)
 */

const fs = require("fs");
const path = require("path");
const NBA_URLS = require("./lib/nba-urls");

const ROOT = path.join(__dirname, "..");
const ORIGIN = "https://ndhorizon.com";
const OUT_FILE = path.join(ROOT, "data/seo/gsc-queue.json");

function readJson(rel, fb = null) {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
  } catch (_) {
    return fb;
  }
}

function nyDate(dt = new Date()) {
  return dt.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

function addDays(ymd, days) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function diffDays(aYmd, bYmd) {
  const a = Date.parse(aYmd + "T12:00:00Z");
  const b = Date.parse(bYmd + "T12:00:00Z");
  return Math.round((b - a) / 86400000);
}

function slugify(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function normName(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "")
    .replace(/[^a-z]/g, "");
}

function nflNick(full) {
  const s = String(full || "").trim();
  if (!s) return "";
  return s.split(/\s+/).pop();
}

function nflMatchupUrl(awayName, homeName) {
  const pair = [slugify(nflNick(awayName)), slugify(nflNick(homeName))].sort().join("-vs-");
  return `${ORIGIN}/nfl/matchups/${pair}/`;
}

function loadSitemap() {
  const urls = new Set();
  const entries = [];
  try {
    const xml = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
    const re = /<url>\s*<loc>([^<]+)<\/loc>(?:\s*<lastmod>([^<]+)<\/lastmod>)?/g;
    let m;
    while ((m = re.exec(xml)) !== null) {
      const loc = m[1].trim();
      const lastmod = m[2] ? m[2].trim().slice(0, 10) : null;
      urls.add(loc);
      entries.push({ url: loc, lastmod });
    }
  } catch (_) {}
  return { urls, entries };
}

function main() {
  const today = nyDate(new Date());
  const tomorrow = addDays(today, 1);
  const { urls: sitemapSet, entries: sitemapEntries } = loadSitemap();
  const skippedNotInSitemap = [];

  const verifyUrl = (url, reason) => {
    if (!url || url.includes("-prediction-odds-")) return false;
    if (sitemapSet.has(url)) return true;
    skippedNotInSitemap.push({ url, reason });
    return false;
  };

  // 1. Priority Hubs & Tentpoles
  const priorityHubs = [];
  const seenPriority = new Set();
  const addPriority = (url, label, source) => {
    if (!url || seenPriority.has(url)) return;
    if (!verifyUrl(url, `priority:${source}`)) return;
    seenPriority.add(url);
    priorityHubs.push({ url, label, source });
  };

  const prioDoc = readJson("data/seo/priority-urls.json", { urls: [] });
  for (const item of (prioDoc.urls || [])) {
    if (item.expires && item.expires < today) continue;
    addPriority(item.url, item.label || item.url, "priority-urls.json");
  }

  // Auto-detect active NFL Week & TD hubs from data/predictions/nfl.json
  const nflPred = readJson("data/predictions/nfl.json", { games: [] });
  const nflGames = Array.isArray(nflPred.games) ? nflPred.games : [];
  const upcomingNflWeeks = [...new Set(
    nflGames
      .filter(g => g.game_date && g.game_date >= today && g.week)
      .map(g => Number(g.week))
  )].sort((a, b) => a - b);
  for (const wk of upcomingNflWeeks.slice(0, 1)) {
    const season = Number(nflGames.find(g => Number(g.week) === wk)?.season || today.slice(0, 4));
    // While a week is current, its dated page canonicalizes to the evergreen hub (/nfl/week/, /nfl/anytime-touchdowns/)
    // and is left out of sitemap.xml on purpose, so the evergreen hub is the page to request.
    for (const [base, label] of [["anytime-touchdowns", `NFL Week ${wk} Anytime Touchdowns`], ["week", `NFL Week ${wk} Predictions Card`]]) {
      const dated = `${ORIGIN}/nfl/${base}/${season}-week-${wk}/`;
      const evergreen = `${ORIGIN}/nfl/${base}/`;
      if (sitemapSet.has(dated)) addPriority(dated, label, "auto-nfl-week");
      else addPriority(evergreen, label, "auto-nfl-week (current week, canonical hub)");
    }
  }

  // Auto-detect newly added non-matchup / non-player hub pages in sitemap.xml (lastmod within 7 days)
  const sevenDaysAgo = addDays(today, -7);
  for (const e of sitemapEntries) {
    if (!e.lastmod || e.lastmod < sevenDaysAgo) continue;
    if (/\/(matchups|players|referees|umpires|teams|trends|results|recaps|predictions)\//.test(e.url)) continue;
    if (e.url.includes("-prediction-odds-")) continue;
    if (/christmas-day-player-props/.test(e.url) && today > "2026-12-26") continue;
    const datedArticle = e.url.match(/(\d{4}-\d{2}-\d{2})\/$/);
    if (datedArticle && datedArticle[1] < today) continue;
    if (/^https:\/\/ndhorizon\.com\/(nba|nfl)\/[a-z0-9-]+-player-props\/$/.test(e.url) || /\/articles\/[a-z0-9-]+\/$/.test(e.url)) {
      addPriority(e.url, "New tentpole or article in sitemap", "auto-sitemap-new");
    }
  }

  // 2. Collect NBA & NFL games by NY date
  const nbaSched = readJson("data/nba/schedule.json", { days: [] });
  const allGames = [];

  for (const day of (nbaSched.days || [])) {
    for (const g of (day.games || [])) {
      const gDate = g.tip_utc ? nyDate(new Date(g.tip_utc)) : day.date;
      if (!gDate) continue;
      const dDelta = diffDays(today, gDate);
      if (dDelta < 0 || dDelta > 3) continue;
      const mUrl = `${ORIGIN}${NBA_URLS.matchupUrl(g.away, g.home, g.away_name, g.home_name)}`;
      allGames.push({
        sport: "nba",
        date: gDate,
        days_ahead: dDelta,
        start_utc: g.tip_utc || "",
        away: g.away,
        home: g.home,
        away_name: g.away_name || g.away,
        home_name: g.home_name || g.home,
        matchup: `${NBA_URLS.nick(g.away, g.away_name)} at ${NBA_URLS.nick(g.home, g.home_name)}`,
        url: mUrl
      });
    }
  }

  for (const g of nflGames) {
    const gDate = g.start_utc ? nyDate(new Date(g.start_utc)) : g.game_date;
    if (!gDate) continue;
    const dDelta = diffDays(today, gDate);
    if (dDelta < 0 || dDelta > 7) continue;
    const mUrl = nflMatchupUrl(g.away_team, g.home_team);
    allGames.push({
      sport: "nfl",
      date: gDate,
      days_ahead: dDelta,
      start_utc: g.start_utc || "",
      away: g.away_team,
      home: g.home_team,
      away_name: g.away_team,
      home_name: g.home_team,
      matchup: `${nflNick(g.away_team)} at ${nflNick(g.home_team)}`,
      url: mUrl
    });
  }

  const dedupGames = list => {
    const seen = new Set();
    const out = [];
    for (const g of list) {
      if (seen.has(g.url)) continue;
      if (!verifyUrl(g.url, `game:${g.sport}:${g.date}`)) continue;
      seen.add(g.url);
      out.push(g);
    }
    return out.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.start_utc).localeCompare(String(b.start_utc)));
  };

  const todayGamesForScore = dedupGames(allGames.filter(g => g.days_ahead === 0)).slice(0, 10);
  const nflUpcoming = dedupGames(allGames.filter(g => g.sport === "nfl" && g.days_ahead >= 1 && g.days_ahead <= 7));
  const gamesTomorrow = dedupGames(allGames.filter(g => g.days_ahead === 1));
  const nflNext7d = dedupGames(allGames.filter(g => g.sport === "nfl" && g.days_ahead >= 2 && g.days_ahead <= 7));
  const nba2To3d = dedupGames(allGames.filter(g => g.sport === "nba" && g.days_ahead >= 2 && g.days_ahead <= 3));

  // 3. Healthy Top Players in Tomorrow's Games (never today's)
  const outNba = new Set();
  const nbaInj = readJson("data/nba/injuries-today.json", { players: [] });
  for (const p of (nbaInj.players || [])) {
    const st = String(p.official_status || p.status || "").toLowerCase();
    if (/out|doubtful/.test(st)) outNba.add(normName(p.name));
  }

  const outNfl = new Set();
  const nflInj = readJson("data/nfl/injury-overrides.json", { overrides: [] });
  for (const p of (nflInj.overrides || [])) {
    const st = String(p.status || "").toLowerCase();
    if (/out|doubtful|ir/.test(st)) outNfl.add(normName(p.player || p.name));
  }

  const playersTomorrow = [];
  const seenPlayers = new Set();

  // NBA players playing tomorrow
  const nbaTomorrowTeams = new Map();
  for (const g of gamesTomorrow.filter(x => x.sport === "nba")) {
    nbaTomorrowTeams.set(g.away, g);
    nbaTomorrowTeams.set(g.home, g);
  }
  const nbaIdx = readJson("data/nba/player-pages-index.json", { players: [] });
  const nbaCandidates = (nbaIdx.players || [])
    .filter(p => nbaTomorrowTeams.has(p.team) && !outNba.has(normName(p.name)))
    .sort((a, b) => (Number(b.pra || 0) - Number(a.pra || 0)) || (Number(b.ppg || 0) - Number(a.ppg || 0)));

  const perNbaTeam = new Map();
  for (const p of nbaCandidates) {
    const cnt = perNbaTeam.get(p.team) || 0;
    if (cnt >= 2) continue;
    const url = `${ORIGIN}${p.url || `/nba/players/${p.slug}/`}`;
    if (seenPlayers.has(url) || !verifyUrl(url, `player:nba:${tomorrow}`)) continue;
    seenPlayers.add(url);
    perNbaTeam.set(p.team, cnt + 1);
    const g = nbaTomorrowTeams.get(p.team);
    playersTomorrow.push({
      sport: "nba",
      date: tomorrow,
      player: p.name,
      team: p.team,
      game: g.matchup,
      game_url: g.url,
      ppg: p.ppg,
      pra: p.pra,
      url
    });
  }

  // NFL players playing tomorrow
  const nflTomorrowGames = gamesTomorrow.filter(x => x.sport === "nfl");
  if (nflTomorrowGames.length) {
    const nflWb = readJson("data/nfl/props-workbench.json", { props: [] });
    const nflTeamNicks = new Map();
    for (const g of nflTomorrowGames) {
      nflTeamNicks.set(nflNick(g.away_name).toLowerCase(), g);
      nflTeamNicks.set(nflNick(g.home_name).toLowerCase(), g);
    }
    const nflSeenByGame = new Map();
    for (const pr of (nflWb.props || [])) {
      if (pr.date !== tomorrow) continue;
      if (outNfl.has(normName(pr.player))) continue;
      const slug = slugify(pr.player);
      const url = `${ORIGIN}/nfl/players/${slug}/`;
      if (seenPlayers.has(url) || !verifyUrl(url, `player:nfl:${tomorrow}`)) continue;
      const g = nflTomorrowGames.find(x => x.url.includes(slugify(nflNick(x.away_name))) && (pr.matchup || "").length);
      const gKey = pr.game_id || pr.matchup || "nfl";
      const cnt = nflSeenByGame.get(gKey) || 0;
      if (cnt >= 2) continue;
      seenPlayers.add(url);
      nflSeenByGame.set(gKey, cnt + 1);
      playersTomorrow.push({
        sport: "nfl",
        date: tomorrow,
        player: pr.player,
        team: pr.team,
        game: pr.matchup || (g ? g.matchup : ""),
        game_url: g ? g.url : "",
        position: pr.position || "",
        url
      });
    }
  }

  const out = {
    generated_at: new Date().toISOString(),
    today_ny: today,
    tomorrow_ny: tomorrow,
    request_budget: {
      max_daily_requests: 10,
      order: "2 priority_hubs -> 4 nfl_upcoming (1-7d, soonest first) -> 2 players_tomorrow -> 2 nba_2_to_3d (unused slots spill into nba_2_to_3d, then games_tomorrow)",
      stale_crawl_days: 3,
      request_cooldown_days: 7,
      score_cap: 10
    },
    priority_hubs: priorityHubs,
    nfl_upcoming: nflUpcoming,
    nba_2_to_3d: nba2To3d,
    games_tomorrow: gamesTomorrow,
    nfl_next_7d: nflNext7d,
    players_tomorrow: playersTomorrow.slice(0, 24),
    today_games_for_score: todayGamesForScore,
    skipped_not_in_sitemap: skippedNotInSitemap
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(out, null, 2) + "\n", "utf8");
  console.log(
    `wrote data/seo/gsc-queue.json (${today} NY): ` +
    `${priorityHubs.length} priority hubs, ${nflUpcoming.length} NFL upcoming (1-7d), ` +
    `${nba2To3d.length} NBA 2-3d, ${gamesTomorrow.length} tomorrow games, ` +
    `${out.players_tomorrow.length} tomorrow players, ${todayGamesForScore.length} today score games` +
    (skippedNotInSitemap.length ? `, ${skippedNotInSitemap.length} skipped (not in sitemap)` : "")
  );
}

main();
