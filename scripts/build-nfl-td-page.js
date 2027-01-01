#!/usr/bin/env node
/**
 * NFL anytime touchdown page: /nfl/anytime-touchdowns/ (this week) and one permanent page per week,
 * /nfl/anytime-touchdowns/<season>-week-<n>/.
 * Lynold, 2026-11-27: "I want the any time touchdowns to be its own page and its own tab on the website menu.
 * we should be posting it a week / a few days in advance so google has enough time to index it. ... post the
 * any time touchdown scores with the odds leo rates them. maybe even throw in some recent stats".
 *
 * Data, per game date of the week:
 *   Leo's chance: the game-day read (data/nfl/props-<date>.json, ANYTIME_TD) when there is one, else the early
 *     read (data/nfl/td-early/<date>.json, from generate-nfl-props.js --early; never graded).
 *   Leo's odds: Leo's chance as a fair American price (no bookmaker margin).
 *   Market: the books' average price at the latest capture before kickoff (data/nfl/odds-history-props.csv),
 *     shown beside Leo's, never used by Leo.
 *   Stats: td_stats on each row (season touchdowns, games with one, last five games, usage, what the opponent
 *     allows to the position), from nflverse weekly stats.
 *   Result: data/nfl/nfl-props-graded.csv once graded.
 *   Leo's top 3: the TOUCHDOWN WATCH players (data/nfl/td-picks/<date>.json top3_day once frozen); graded picks
 *     publicly from Week 13 (2026-12-03, DEC-20261126-08), reads before that.
 *
 *   node scripts/build-nfl-td-page.js        builds every week with data from today back 7 days and ahead 9 days
 */
"use strict";
const fs = require("fs");
const path = require("path");
const TEAMS = require("./lib/nfl-teams");
const URLS = require("./lib/nfl-urls");
const SEO = require("./lib/game-page-seo");
const { GA_HEAD } = require("./lib/ga");
const { staticNav, staticFooter } = require("./lib/static-chrome");
const SIGNUP = require("./lib/nba-signup-box");
const TD_CALLS = require("./lib/nfl-td-calls");

const ROOT = path.join(__dirname, "..");
const DIR = path.join(ROOT, "data/nfl");
const ORIGIN = "https://ndhorizon.com";
const HUB = "/nfl/anytime-touchdowns/";
const PICKS_FROM = TD_CALLS.OFFICIAL_FROM;
const TOP_N = 8;   // players shown per game, highest chance first
const NOW = Number(process.env.TD_NOW_MS) || Date.now();   // TD_NOW_MS: previews only
const todayET = new Date(NOW).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const addDays = (d, n) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return null; } };
const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pct = p => `${Math.round(p * 100)}%`;
const norm = s => String(s || "").toLowerCase().replace(/[^a-z]/g, "").replace(/(jr|sr|ii|iii|iv)$/, "");

function parseCsv(text) {
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  const h = rows.shift() || [];
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""])));
}
const readCsv = f => fs.existsSync(f) ? parseCsv(fs.readFileSync(f, "utf8")) : [];

/** Leo's chance as a fair American price, rounded to 5. */
function fairOdds(p) {
  if (!(p > 0 && p < 1)) return "";
  const v = p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p;
  const r = Math.round(v / 5) * 5;
  return r > 0 ? `+${r}` : String(r);
}
const american = p => !(p > 0 && p < 1) ? null : p >= 0.5 ? Math.round(-100 * p / (1 - p)) : Math.round(100 * (1 - p) / p);
const fmtPrice = v => v == null ? "" : v > 0 ? `+${v}` : String(v);

function kickUtc(date, hhmm) { try { return SEO.easternToIso(date, hhmm || "13:00"); } catch (e) { return `${date}T18:00:00Z`; } }
function whenText(date, hhmm) {
  const d = new Date(kickUtc(date, hhmm));
  const day = d.toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "short", day: "numeric" });
  const t = d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  return `${day} · ${t} ET`;
}

let ODDS = null, GRADED = null;
function marketPrice(date, player, kickIso) {
  if (!ODDS) ODDS = readCsv(path.join(DIR, "odds-history-props.csv")).filter(r => r.market === "ANYTIME_TD");
  let best = null;
  const ko = Date.parse(kickIso);
  for (const o of ODDS) {
    if (o.date !== date || norm(o.player) !== norm(player)) continue;
    const t = Date.parse(o.captured_at); if (!(t <= ko)) continue;
    const p = +(o.implied_prob_raw || o.implied_prob); if (!(p > 0 && p < 1)) continue;
    if (!best || t > best.t) best = { t, p };
  }
  return best ? { price: american(best.p), p: best.p } : null;
}
function scored(date, player, gameId) {
  if (!GRADED) GRADED = readCsv(path.join(DIR, "nfl-props-graded.csv")).filter(r => r.market === "ANYTIME_TD");
  const g = GRADED.find(r => r.date === date && r.game_id === gameId && norm(r.player) === norm(player) && r.actual !== "");
  return g ? (+g.actual > 0 ? "W" : "L") : null;
}

/** Every game of every date in [from, to] with touchdown reads, grouped by NFL week. */
function collect(from, to) {
  const weeks = new Map();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const games = readJson(path.join(DIR, "matchups", `${d}.json`));
    if (!Array.isArray(games) || !games.length) continue;
    const gameDay = readJson(path.join(DIR, `props-${d}.json`));
    const early = readJson(path.join(DIR, "td-early", `${d}.json`));
    let rows = Array.isArray(gameDay) ? gameDay.filter(p => p.market === "ANYTIME_TD") : [];
    let source = "game day";
    if (!rows.length && early && early.props) { rows = early.props; source = "early"; }
    // Game-day rows saved before td_stats existed (Thanksgiving 2026) borrow the early read's stats for the same player.
    if (source === "game day" && early && early.props) {
      const st = new Map(early.props.filter(p => p.td_stats).map(p => [`${p.game_id}|${norm(p.player)}`, p.td_stats]));
      rows = rows.map(p => p.td_stats ? p : { ...p, td_stats: st.get(`${p.game_id}|${norm(p.player)}`) || null });
    }
    if (!rows.length) continue;
    const picks = readJson(path.join(DIR, "td-picks", `${d}.json`));
    const dayGames = [];
    for (const m of games) {
      const ko = kickUtc(d, m.kickoff);
      const injMap = new Map();
      for (const sd of ["away", "home"]) {
        const raw = m.injuries && m.injuries[sd];
        const list = Array.isArray(raw) ? raw : ((raw && Array.isArray(raw.listed)) ? raw.listed : []);
        for (const r of list) if (r && (r.player || r.name)) injMap.set(norm(r.player || r.name), r);
      }
      const players = rows.filter(p => p.game_id === m.game_id && p.projection > 0)
        .sort((a, b) => b.projection - a.projection)
        .map(p => {
          const mk = marketPrice(d, p.player, ko);
          const inj = injMap.get(norm(p.player)) || null;
          const injStatus = inj ? String(inj.status || inj.game_status || "").trim() : "";
          return { ...p, leo_odds: fairOdds(p.projection), market: mk ? mk.price : null, market_p: mk ? mk.p : null, result: scored(d, p.player, m.game_id), injury_status: injStatus, injury_note: inj ? String(inj.injury || "") : "" };
        });
      if (!players.length) continue;
      dayGames.push({ date: d, m, ko, source, players, top3: picks && picks.picks && picks.picks.top3_day, official: picks && picks.picks && picks.picks.official });
    }
    // Official TD Calls retired from public records on 2026-12-20 (Lynold): projections remain information-only.
    const OFFICIAL_OFF_FROM = "2026-12-20";
    const frozenOff = d < OFFICIAL_OFF_FROM && picks && picks.picks && Array.isArray(picks.picks.official) && picks.picks.official.length ? picks.picks.official : null;
    const liveOff = d >= OFFICIAL_OFF_FROM || frozenOff ? null : TD_CALLS.selectDay(
      dayGames.flatMap(g => g.players.map(p => ({ game_id: g.m.game_id, player: p.player, team: p.team, position: p.position, chance: p.projection, price: p.market, book_chance: p.market_p, sidelined: p.sidelined, td_stats: p.td_stats }))), null, d
    );
    const offKeys = new Set((frozenOff || liveOff || []).map(x => `${x.game_id}|${norm(x.player)}`));
    for (const g of dayGames) {
      g.players = g.players.map(p => ({ ...p, official_call: d < OFFICIAL_OFF_FROM && offKeys.has(`${g.m.game_id}|${norm(p.player)}`) }));
      const w = g.m.week;
      const W = weeks.get(w) || weeks.set(w, { week: w, season: Number(String(g.m.game_id).slice(0, 4)) || 2026, games: [], dates: new Set() }).get(w);
      W.dates.add(d);
      W.games.push(g);
    }
  }
  for (const W of weeks.values()) W.games.sort((a, b) => a.ko.localeCompare(b.ko));
  return [...weeks.values()].sort((a, b) => a.week - b.week);
}

/** The public Official TD Calls record (null once retired 2026-12-20). */
const PUB = (() => { const r = readJson(path.join(DIR, "td-picks", "record.json")); return (r && r.public) || null; })();
const su = u => `${u >= 0 ? "+" : ""}${Number(u).toFixed(2)}u`;
function dayLine(d) {
  const day = PUB && PUB.days && PUB.days.find(x => x.date === d.date);
  return day && day.graded ? ` This day: ${day.won}-${day.lost}${day.void ? `, ${day.void} void` : ""}, ${su(day.units)}.` : "";
}
function publicFoot() {
  if (!PUB || !PUB.graded) return `Anytime touchdown projections are information only (not part of Leo's official graded record). <a href="/nfl/results/">Leo's official NFL record</a>`;
  return `Leo's Official TD Calls since Nov 30: <strong>${PUB.won}-${PUB.lost}, ${su(PUB.units)}</strong>${PUB.void ? `, ${PUB.void} void` : ""}${PUB.graded < 50 ? `, ${PUB.graded} of 50 graded` : ""}. <a href="/nfl/results/">Every result</a>`;
}
/** Leo's top touchdown chances of each game day (information-only from 2026-12-20). */
function dayTop3(W) {
  const out = [];
  for (const d of [...W.dates].sort()) {
    const gs = W.games.filter(g => g.date === d);
    const isOfficialEra = d >= PICKS_FROM && d < "2026-12-20";
    const hasOdds = gs.some(g => g.players.some(p => p.market != null));
    if (isOfficialEra) {
      const frozen = gs.find(g => g.official && g.official.length);
      let calls = [];
      if (frozen) {
        calls = frozen.official.map(p => {
          const g = gs.find(x => x.m.game_id === p.game_id) || gs[0];
          const live = g.players.find(x => norm(x.player) === norm(p.player)) || {};
          return { player: p.player, team: p.team || live.team, projection: p.chance, leo_odds: fairOdds(p.chance), market: p.price ?? live.market, market_p: p.book_chance ?? live.market_p, edge: p.edge ?? null, result: p.result || live.result, units: p.units, frozen: true, official_call: true, g };
        });
      } else if (hasOdds) {
        calls = gs.flatMap(g => g.players.filter(p => p.official_call).map(p => ({ ...p, g })))
          .sort((a, b) => d >= TD_CALLS.TOP3_FROM
            ? (b.projection - a.projection) || String(a.player || "").localeCompare(String(b.player || ""))
            : ((b.projection - (b.market_p || 0)) * b.projection) - ((a.projection - (a.market_p || 0)) * a.projection));
      }
      if (calls.length) {
        out.push({ date: d, top: calls, picks: true, mode: "official" });
      } else if (hasOdds) {
        out.push({ date: d, top: [], picks: true, mode: "official_none" });
      } else {
        const preview = gs.flatMap(g => g.players.map(p => ({ ...p, g }))).sort((a, b) => b.projection - a.projection).slice(0, 3);
        out.push({ date: d, top: preview, picks: true, mode: "early_preview" });
      }
    } else if (d >= "2026-12-20") {
      const dayPlayers = gs.flatMap(g => g.players.map(p => ({ ...p, g })));
      out.push({ date: d, top: selectTopScorers(dayPlayers, 3), picks: false, mode: "watch" });
    } else {
      const frozen = gs.find(g => g.top3 && g.top3.length);
      let top = frozen ? frozen.top3.map(p => {
        const g = gs.find(x => x.m.game_id === p.game_id) || gs[0];
        const live = g.players.find(x => norm(x.player) === norm(p.player)) || {};
        return { player: p.player, team: p.team || live.team, projection: p.chance, leo_odds: fairOdds(p.chance), market: p.price ?? live.market, result: p.result || live.result, units: p.units, frozen: true, official_call: false, g };
      }) : selectTopScorers(gs.flatMap(g => g.players.map(p => ({ ...p, g }))), 3);
      out.push({ date: d, top, picks: false, mode: "watch" });
    }
  }
  return out;
}

function last5(st) {
  if (!st || !st.last5 || !st.last5.length) return "";
  return `<span class="td-dots">${st.last5.map(x => `<span class="td-dot${x.td ? " y" : ""}" title="Week ${x.wk}${x.opp ? " vs " + esc(x.opp) : ""}: ${x.td} TD">${x.td || ""}</span>`).join("")}</span>`;
}

function gameTable(g, avg) {
  const m = g.m, away = TEAMS.nick(m.away), home = TEAMS.nick(m.home);
  const hasStats = g.players.some(p => p.td_stats && p.td_stats.games);
  const hasRz = g.players.some(p => p.td_stats && p.td_stats.rz_pg != null);
  const fmtUsage = st => {
    if (!st.games) return "";
    const c = st.car_pg || 0, t = st.tgt_pg || 0;
    if (c >= 0.5 && t >= 0.5) return `<strong>${r1(c + t)} / g</strong><div class="dim small">${r1(c)} car &middot; ${r1(t)} tgt</div>`;
    if (t >= 0.5) return `<strong>${r1(t)} tgt</strong><div class="dim small">per game</div>`;
    return `<strong>${r1(c)} car</strong><div class="dim small">per game</div>`;
  };
  const rows = g.players.slice(0, TOP_N).map(p => {
    const st = p.td_stats || {};
    const res = p.result === "W" ? '<span class="td-res w">Scored</span>' : p.result === "L" ? '<span class="td-res l">No TD</span>' : "";
    const off = p.official_call ? ' <span class="td-off-badge">Official Call</span>' : "";
    const tdKey = `${g.date}|${String(p.player || "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "").replace(/[^a-z]/g, "")}`;
    return `<tr>
<td><strong>${esc(p.player)}</strong> <span class="dim">${esc(p.position || "")}, ${esc(TEAMS.nick(p.team))}</span>${off}${res ? " " + res : ""}<span class="td-live-slot" data-td-key="${esc(tdKey)}"></span></td>
<td class="num"><strong>${pct(p.projection)}</strong> <span class="dim small">${esc(p.leo_odds)}</span>${BAR(p.projection)}</td>
<td class="num hide-sm">${p.market != null ? esc(fmtPrice(p.market)) : '<span class="dim">game day</span>'}</td>
${hasStats ? `<td class="num">${st.games ? `${st.tds}<div class="dim small">scored in ${st.td_games} of ${st.games}</div>` : ""}</td>
<td class="hide-sm">${last5(st)}</td>
${hasRz ? `<td class="num hide-sm">${st.rz_pg != null ? `<strong>${Number(st.rz_pg).toFixed(1)} RZ</strong><div class="dim small">${Number(st.i10_pg || 0).toFixed(1)} inside 10</div>` : ""}</td>` : ""}
<td class="num hide-sm">${fmtUsage(st)}</td>
<td class="num hide-sm">${st.opp_allowed_pg != null ? st.opp_allowed_pg.toFixed(2) : ""}</td>` : ""}
</tr>`;
  }).join("\n");
  return `<section class="td-game" id="${esc(m.slug || m.game_id)}">
<h2>${esc(away)} vs ${esc(home)} anytime touchdown odds</h2>
<p class="dim">${esc(whenText(g.date, m.kickoff))}${g.source === "early" ? " · early read, updated on game day" : ""} · <a href="${esc(URLS.matchupUrl(m.away, m.home))}">full ${esc(away)} vs ${esc(home)} matchup &amp; props</a></p>
${avg ? whyText(g, avg) : ""}
<div class="table-wrap"><table class="td-table">
<thead><tr><th>Player</th><th class="num">Leo chance</th><th class="num hide-sm">Market</th>${hasStats ? `<th class="num">Season TDs</th><th class="hide-sm">Last 5</th>${hasRz ? '<th class="num hide-sm">Red zone / g</th>' : ""}<th class="num hide-sm">Touches / g</th><th class="num hide-sm">Opp. allows</th>` : ""}</tr></thead>
<tbody>
${rows}
</tbody></table></div>
</section>`;
}

// Interactive Touchdown Research Workbench, Payout/EV Calculator & Social Share Card Builder:
// Lets visitors search/filter every player, see clear win payout + profit alongside long-run edge/EV,
// and copy a social post or download a branded 1200x675 PNG card for any player.
function researchExplorer(all, games) {
  if (!all.length) return "";
  const wkNum = (games[0] && games[0].m && games[0].m.week) || "";
  const payload = all.slice().sort((a, b) => b.projection - a.projection || a.player.localeCompare(b.player)).map(p => {
    const st = p.td_stats || {}, m = p.g.m;
    const oppTeam = p.team === m.home ? m.away : m.home;
    return {
      player: p.player, team: p.team, team_nick: TEAMS.nick(p.team), opp: oppTeam, opp_nick: TEAMS.nick(oppTeam),
      pos: p.position || "", home: p.team === m.home, date: p.g.date || "",
      game_id: m.game_id, game_slug: m.slug || m.game_id,
      game_label: `${TEAMS.nick(m.away)} at ${TEAMS.nick(m.home)} (${DAY(p.g.date)})`,
      chance: Math.round(p.projection * 1000) / 1000,
      leo_odds: p.leo_odds,
      market: p.market, market_p: p.market_p ? Math.round(p.market_p * 1000) / 1000 : null,
      tds: st.games ? st.tds : null, td_games: st.games ? st.td_games : null, games: st.games || 0,
      car_pg: st.car_pg ?? null, tgt_pg: st.tgt_pg ?? null,
      rz_pg: st.rz_pg ?? null, i10_pg: st.i10_pg ?? null,
      opp_allowed: st.opp_allowed_pg ?? null,
      l5: (st.last5 || []).map(x => x.td || 0),
      healthy: isHealthyTd(p),
      injury_status: p.injury_status || ""
    };
  });
  const gameOpts = games.map(g => `<option value="${esc(g.m.game_id)}">${esc(TEAMS.nick(g.m.away))} at ${esc(TEAMS.nick(g.m.home))} (${esc(DAY(g.date))})</option>`).join("");
  const hasRz = payload.some(p => p.rz_pg != null);
  const hasMkt = payload.some(p => p.market != null);
  return `<section class="td-lab" id="research">
<div class="td-lab-head">
  <div>
    <p class="td-lab-eye">Touchdown Finder &amp; Payout Calculator</p>
    <h2>Find your Week ${esc(wkNum)} TD spots &amp; check your book&rsquo;s odds</h2>
    <p class="dim small" style="margin:4px 0 0">Filter all ${payload.length} players by game, position, or red-zone touches. Click any row to plug in your odds and see payout, edge, and fair price.</p>
  </div>
</div>
<div class="td-calc" id="td-ev-calc" hidden>
  <div class="td-calc-top">
    <div class="td-calc-who">
      <img id="td-calc-logo" class="td-calc-logo" src="" alt="" width="38" height="38">
      <div>
        <strong id="td-calc-name" style="font-size:1.12rem;display:block;line-height:1.2"></strong>
        <div id="td-calc-meta" style="font-size:.8rem;color:rgba(245,240,232,.76);margin-top:2px"></div>
      </div>
    </div>
    <div class="td-calc-actions">
      <button type="button" class="td-share-btn gold" id="td-share-x">Share on X</button>
      <button type="button" class="td-share-btn" id="td-copy-post">Copy Post</button>
      <button type="button" class="td-share-btn" id="td-save-png">Save Card PNG</button>
      <button type="button" class="td-calc-x" id="td-calc-close" aria-label="Close calculator">&times;</button>
    </div>
  </div>
  <div class="td-calc-inputs">
    <div>
      <label for="td-calc-odds">Your Sportsbook Odds</label>
      <input id="td-calc-odds" type="number" step="5" value="-150">
    </div>
    <div>
      <label for="td-calc-stake">Stake ($)</label>
      <input id="td-calc-stake" type="number" step="10" min="1" value="50">
    </div>
    <div class="td-calc-stat hi"><span class="lbl">If He Scores</span><strong id="td-calc-payout">—</strong><small id="td-calc-profit">—</small></div>
    <div class="td-calc-stat"><span class="lbl">Leo Fair Odds</span><strong id="td-calc-fair">—</strong><small id="td-calc-imp">—</small></div>
    <div class="td-calc-stat"><span class="lbl">Edge &amp; Long-Run EV</span><strong id="td-calc-edge">—</strong><small id="td-calc-ev">—</small></div>
    <div class="td-calc-stat"><span class="lbl">1/4 Kelly Size</span><strong id="td-calc-kelly">—</strong><small>Bankroll guide</small></div>
  </div>
  <div class="td-calc-foot">
    <div class="td-calc-ctx-row">
      <span id="td-calc-l5" class="td-calc-l5"></span>
      <span id="td-calc-ctx"></span>
    </div>
    <div class="td-calc-brand">
      <img src="/brand/logos/ndh-icon-gold.svg" alt="" width="16" height="16">
      <span>LEO BY NEW DAWN HORIZON &middot; ndhorizon.com/nfl/anytime-touchdowns</span>
    </div>
  </div>
</div>
<div class="td-controls">
  <div class="td-pos-pills" id="td-pos-pills">
    <button type="button" class="td-pill active" data-pos="">All</button>
    <button type="button" class="td-pill" data-pos="RB">RB</button>
    <button type="button" class="td-pill" data-pos="WR">WR</button>
    <button type="button" class="td-pill" data-pos="TE">TE</button>
    <button type="button" class="td-pill" data-pos="QB">QB</button>
  </div>
  <div class="td-filter-grid">
    <input type="search" id="td-q" placeholder="Search player or team...">
    <select id="td-game"><option value="">All games (${games.length})</option>${gameOpts}</select>
    <select id="td-minp">
      <option value="0">Any Leo chance</option>
      <option value="0.25">25%+ chance</option>
      <option value="0.35">35%+ chance</option>
      <option value="0.45">45%+ chance</option>
    </select>
    <select id="td-sort">
      <option value="chance">Sort: Leo chance</option>
      ${hasRz ? '<option value="rz">Sort: Red-zone / g</option><option value="i10">Sort: Inside-10 / g</option>' : ""}
      <option value="tds">Sort: Season TDs</option>
      <option value="opp">Sort: Opp TDs allowed</option>
      ${hasMkt ? '<option value="diff">Sort: Leo minus market</option>' : ""}
    </select>
  </div>
  <div class="td-toggles">
    <label><input type="checkbox" id="td-healthy-only" checked> Healthy only (hide Q/D/O)</label>
    ${hasRz ? '<label><input type="checkbox" id="td-rz-only"> High red-zone (1.5+ RZ/g)</label>' : ""}
    ${hasMkt ? '<label><input type="checkbox" id="td-edge-only"> Leo above market price</label>' : ""}
    <span style="margin-left:auto;display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap">
      <span class="dim small" id="td-res-count"></span>
      <span id="td-wb-share-slot"></span>
    </span>
  </div>
</div>
<div class="table-wrap"><table class="td-table td-research-tbl">
<thead><tr><th>Player</th><th class="num">Leo chance</th><th class="num">Market</th>${hasRz ? '<th class="num">Red zone / g</th>' : ""}<th class="num hide-sm">Season TDs</th><th class="hide-sm">Last 5</th><th class="num hide-sm">Touches / g</th><th class="num hide-sm">Opp allows</th><th class="num">Calculator</th></tr></thead>
<tbody id="td-res-body"></tbody>
</table></div>
<script type="application/json" id="td-research-data">${JSON.stringify(payload).replace(/</g, "\\u003c")}</script>
<script>(function(){
var raw=document.getElementById("td-research-data");if(!raw)return;
var DATA=JSON.parse(raw.textContent||"[]");
var hasRz=${hasRz ? "true" : "false"};
var st={pos:"",q:"",game:"",minp:0,sort:"chance",healthyOnly:true,rzOnly:false,edgeOnly:false,selected:null};
var fmtAm=function(v){v=Math.round(v);return v>0?"+"+v:String(v);};
var amToDec=function(am){return am>0?1+am/100:1+100/Math.abs(am);};
var amToProb=function(am){return am>0?100/(am+100):Math.abs(am)/(Math.abs(am)+100);};
var escH=function(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];});};
var fmtTouch=function(p){
  if(!p.games)return "—";
  var c=Number(p.car_pg)||0,t=Number(p.tgt_pg)||0;
  if(c>=0.5&&t>=0.5)return '<strong>'+(c+t).toFixed(1)+' / g</strong><div class="dim small">'+c.toFixed(1)+' car · '+t.toFixed(1)+' tgt</div>';
  if(t>=0.5)return '<strong>'+t.toFixed(1)+' tgt</strong><div class="dim small">per game</div>';
  return '<strong>'+c.toFixed(1)+' car</strong><div class="dim small">per game</div>';
};
var fmtTouchPlain=function(p){
  if(!p.games)return "";
  var c=Number(p.car_pg)||0,t=Number(p.tgt_pg)||0;
  if(c>=0.5&&t>=0.5)return c.toFixed(1)+" carries & "+t.toFixed(1)+" targets/g";
  if(t>=0.5)return t.toFixed(1)+" targets/g";
  return c.toFixed(1)+" carries/g";
};
var dotsHtml=function(arr,dark){
  if(!arr||!arr.length)return "";
  return '<span class="td-dots">'+arr.map(function(v){return '<span class="td-dot'+(v?" y":"")+(dark?" dk":"")+'" title="'+v+' TD">'+(v||"")+'</span>';}).join("")+'</span>';
};
function calcNumbers(p){
  var odds=parseFloat(document.getElementById("td-calc-odds").value);
  var stake=Math.max(1,parseFloat(document.getElementById("td-calc-stake").value)||50);
  var valid=Number.isFinite(odds)&&Math.abs(odds)>=100;
  if(!valid)return {valid:false,odds:odds,stake:stake};
  var imp=amToProb(odds),dec=amToDec(odds),payout=stake*dec,profit=payout-stake;
  var edge=(p.chance-imp)*100,ev=(p.chance*profit)-((1-p.chance)*stake),roi=(ev/stake)*100;
  var b=dec-1,qk=Math.max(0,((p.chance*b-(1-p.chance))/b)*25);
  return {valid:true,odds:odds,stake:stake,imp:imp,dec:dec,payout:payout,profit:profit,edge:edge,ev:ev,roi:roi,qk:qk};
}
function updateCalc(){
  var p=st.selected;if(!p)return;
  var r=calcNumbers(p);
  var logoEl=document.getElementById("td-calc-logo");
  logoEl.src="/img/nfl/"+encodeURIComponent(p.team)+".png";
  document.getElementById("td-calc-name").innerHTML=escH(p.player+" ("+p.pos+", "+p.team_nick+")")+(p.injury_status?' <span class="td-off-badge dk">'+escH(p.injury_status)+'</span>':"");
  document.getElementById("td-calc-meta").textContent=p.game_label+(p.market!=null?" · Market "+fmtAm(p.market):" · Game-day market posts before kickoff");
  document.getElementById("td-calc-fair").textContent=Math.round(p.chance*100)+"% ("+p.leo_odds+")";
  if(r.valid){
    document.getElementById("td-calc-payout").textContent="$"+r.payout.toFixed(2);
    document.getElementById("td-calc-profit").textContent="+$"+r.profit.toFixed(2)+" profit on $"+r.stake.toFixed(0);
    document.getElementById("td-calc-imp").textContent="vs "+(r.imp*100).toFixed(1)+"% book implied";
    var eEl=document.getElementById("td-calc-edge"),evEl=document.getElementById("td-calc-ev");
    eEl.textContent=(r.edge>=0?"+":"")+r.edge.toFixed(1)+" pts";
    eEl.style.color=r.edge>=0?"#7ee2a8":"#fca5a5";
    evEl.textContent=(r.ev>=0?"+$":"-$")+Math.abs(r.ev).toFixed(2)+" EV ("+(r.roi>=0?"+":"")+r.roi.toFixed(1)+"% ROI)";
    document.getElementById("td-calc-kelly").textContent=r.qk.toFixed(1)+"%";
  }else{
    document.getElementById("td-calc-payout").textContent="—";
    document.getElementById("td-calc-profit").textContent="Enter +/-100+ odds";
    document.getElementById("td-calc-imp").textContent="—";
    document.getElementById("td-calc-edge").textContent="—";
    document.getElementById("td-calc-ev").textContent="—";
    document.getElementById("td-calc-kelly").textContent="—";
  }
  var l5El=document.getElementById("td-calc-l5");
  l5El.innerHTML=p.l5&&p.l5.length?'<span style="opacity:.72;margin-right:5px">Last 5:</span>'+dotsHtml(p.l5,true):"";
  var bits=[];
  if(p.games)bits.push(p.tds+" TDs in "+p.games+" games (scored in "+p.td_games+")");
  if(p.rz_pg!=null)bits.push(Number(p.rz_pg).toFixed(1)+" red-zone touches/g ("+Number(p.i10_pg||0).toFixed(1)+" inside 10)");
  var tp=fmtTouchPlain(p);if(tp)bits.push(tp);
  if(p.opp_allowed!=null)bits.push(p.opp_nick+" allow "+p.opp_allowed.toFixed(2)+" "+p.pos+" TD/g");
  document.getElementById("td-calc-ctx").textContent=bits.join(" · ");
}
function openCalc(p){
  st.selected=p;
  var box=document.getElementById("td-ev-calc");
  box.hidden=false;
  var defOdds=p.market!=null?p.market:parseInt(String(p.leo_odds).replace("+",""),10)||150;
  document.getElementById("td-calc-odds").value=defOdds;
  updateCalc();
  box.scrollIntoView({behavior:"smooth",block:"nearest"});
}
function buildPostText(p){
  var r=calcNumbers(p);
  var lines=[p.player+" ("+p.team_nick+" "+p.pos+"): Anytime TD Watch ("+p.game_label+")"];
  var oddsLine="Leo chance: "+Math.round(p.chance*100)+"% (fair "+p.leo_odds+")";
  if(p.market!=null){var d=Math.round((p.chance-p.market_p)*100);oddsLine+=" vs market "+fmtAm(p.market)+(d>0?" (+"+d+" pts edge)":"");}
  lines.push(oddsLine);
  var stats=[];
  if(p.games)stats.push(p.tds+" TDs in "+p.games+" games (scored in "+p.td_games+")");
  if(p.rz_pg!=null)stats.push(Number(p.rz_pg).toFixed(1)+" red-zone touches/g ("+Number(p.i10_pg||0).toFixed(1)+" inside the 10)");
  var tp=fmtTouchPlain(p);if(tp)stats.push(tp);
  if(stats.length)lines.push(stats.join(" · "));
  if(r.valid)lines.push("$"+r.stake.toFixed(0)+" at "+fmtAm(r.odds)+" pays $"+r.payout.toFixed(2)+" (+$"+r.profit.toFixed(2)+" profit)");
  lines.push("Full Week ${(games[0] && games[0].m && games[0].m.week) ? games[0].m.week + " " : ""}slate + payout calculator: https://ndhorizon.com/nfl/anytime-touchdowns/${(games[0] && games[0].m && games[0].m.week) ? "?w=" + games[0].m.week : ""}");
  return lines.join("\\n\\n");
}
function saveSharePng(p){
  var r=calcNumbers(p);
  var cv=document.createElement("canvas");cv.width=1200;cv.height=675;
  var c=cv.getContext("2d");
  // Navy editorial background + gold top bar
  c.fillStyle="#1A2535";c.fillRect(0,0,1200,675);
  var g=c.createLinearGradient(0,0,1200,0);g.addColorStop(0,"#9c7f33");g.addColorStop(0.5,"#C9A84C");g.addColorStop(1,"#E8CF86");
  c.fillStyle=g;c.fillRect(0,0,1200,10);
  // Subtle glow
  var rg=c.createRadialGradient(1050,120,40,1050,120,460);rg.addColorStop(0,"rgba(201,168,76,0.16)");rg.addColorStop(1,"rgba(201,168,76,0)");
  c.fillStyle=rg;c.fillRect(0,0,1200,675);
  var rr=function(x,y,w,h,rad,fill,stroke){
    c.beginPath();c.roundRect(x,y,w,h,rad);
    if(fill){c.fillStyle=fill;c.fill();}
    if(stroke){c.strokeStyle=stroke;c.lineWidth=2;c.stroke();}
  };
  var drawContent=function(logoImg){
    c.fillStyle="#C9A84C";c.font="800 20px system-ui,-apple-system,sans-serif";
    c.fillText("LEO BY NEW DAWN HORIZON  ·  NFL ANYTIME TOUCHDOWN",56,64);
    if(logoImg){
      c.save();c.beginPath();c.arc(96,144,40,0,Math.PI*2);c.fillStyle="#F5F0E8";c.fill();c.clip();
      c.drawImage(logoImg,62,110,68,68);c.restore();
    }
    var tx=logoImg?156:56;
    c.fillStyle="#F5F0E8";c.font="800 50px Georgia,serif";c.fillText(p.player,tx,142);
    c.fillStyle="rgba(245,240,232,0.75)";c.font="600 24px system-ui,-apple-system,sans-serif";
    c.fillText(p.pos+" · "+p.team_nick+" · "+p.game_label,tx,180);
    // 3 Hero Stat Cards
    var shownOdds=r.valid?r.odds:p.market;
    var oddsLbl=(p.market!=null&&(!r.valid||r.odds===p.market))?"MARKET PRICE":"SPORTSBOOK ODDS";
    var cards=[
      {lbl:"LEO TOUCHDOWN CHANCE",val:Math.round(p.chance*100)+"%",sub:"Fair odds "+p.leo_odds,hi:true},
      {lbl:oddsLbl,val:shownOdds!=null?fmtAm(shownOdds):"Game day",sub:r.valid?("$"+r.stake.toFixed(0)+" pays $"+r.payout.toFixed(2)+" (+$"+r.profit.toFixed(2)+")"):"Updated before kickoff",hi:false},
      {lbl:"RED-ZONE USAGE",val:p.rz_pg!=null?(Number(p.rz_pg).toFixed(1)+" / g"):"—",sub:p.i10_pg!=null?(Number(p.i10_pg).toFixed(1)+" touches inside 10 / g"):"",hi:false}
    ];
    cards.forEach(function(k,i){
      var x=56+i*372,y=232,w=348,h=186;
      rr(x,y,w,h,18,k.hi?"rgba(201,168,76,0.14)":"rgba(245,240,232,0.06)",k.hi?"#C9A84C":"rgba(245,240,232,0.15)");
      c.fillStyle="#C9A84C";c.font="800 16px system-ui,-apple-system,sans-serif";c.fillText(k.lbl,x+24,y+40);
      c.fillStyle="#F5F0E8";c.font="800 60px system-ui,-apple-system,sans-serif";c.fillText(k.val,x+24,y+116);
      c.fillStyle="rgba(245,240,232,0.8)";c.font="600 20px system-ui,-apple-system,sans-serif";c.fillText(k.sub,x+24,y+156);
    });
    // Season & Last 5 strip
    rr(56,448,1088,128,16,"rgba(245,240,232,0.05)","rgba(245,240,232,0.12)");
    c.fillStyle="#F5F0E8";c.font="700 24px system-ui,-apple-system,sans-serif";
    var s1=(p.games?(p.tds+" TDs in "+p.games+" games (scored in "+p.td_games+")"):"")+(fmtTouchPlain(p)?("  ·  "+fmtTouchPlain(p)):"");
    c.fillText(s1,84,496);
    c.fillStyle="rgba(245,240,232,0.75)";c.font="600 21px system-ui,-apple-system,sans-serif";
    var s2=(p.opp_allowed!=null?(p.opp_nick+" allow "+p.opp_allowed.toFixed(2)+" "+p.pos+" TD/g"):"")+(r.valid?("  ·  Model edge "+(r.edge>=0?"+":"")+r.edge.toFixed(1)+" pts"):"");
    c.fillText(s2,84,540);
    // Last 5 dots on right
    if(p.l5&&p.l5.length){
      c.fillStyle="rgba(245,240,232,0.7)";c.font="700 16px system-ui,-apple-system,sans-serif";
      c.fillText("LAST 5 GAMES",952,482);
      p.l5.forEach(function(v,idx){
        var cx=968+idx*36,cy=524;
        c.beginPath();c.arc(cx,cy,14,0,Math.PI*2);
        c.fillStyle=v?"#C9A84C":"rgba(245,240,232,0.12)";c.fill();
        if(v){c.fillStyle="#1A2535";c.font="800 16px system-ui,sans-serif";c.fillText(String(v),cx-5,cy+6);}
      });
    }
    // Footer URL
    c.fillStyle="#C9A84C";c.font="700 22px system-ui,-apple-system,sans-serif";
    c.fillText("ndhorizon.com/nfl/anytime-touchdowns/",56,634);
    c.textAlign="right";
    c.fillStyle="rgba(245,240,232,0.55)";c.font="500 18px system-ui,-apple-system,sans-serif";
    c.fillText("Independent model · No sportsbook inputs · Info only (21+)",1144,634);
    c.textAlign="left";
    var a=document.createElement("a");
    a.download=p.player.toLowerCase().replace(/[^a-z0-9]+/g,"-")+"-td-card.png";
    a.href=cv.toDataURL("image/png");a.click();
  };
  var img=new Image();img.crossOrigin="anonymous";
  img.onload=function(){drawContent(img);};
  img.onerror=function(){drawContent(null);};
  img.src="/img/nfl/"+encodeURIComponent(p.team)+".png";
}
function render(){
  var q=st.q.trim().toLowerCase();
  var list=DATA.filter(function(p){
    if(st.pos&&p.pos!==st.pos)return false;
    if(st.game&&p.game_id!==st.game)return false;
    if(st.minp&&p.chance<st.minp)return false;
    if(st.healthyOnly&&!p.healthy)return false;
    if(st.rzOnly&&!(p.rz_pg!=null&&p.rz_pg>=1.5))return false;
    if(st.edgeOnly&&!(p.market_p!=null&&p.chance>p.market_p))return false;
    if(q&&!(p.player.toLowerCase().indexOf(q)>=0||p.team.toLowerCase().indexOf(q)>=0||p.team_nick.toLowerCase().indexOf(q)>=0||p.opp.toLowerCase().indexOf(q)>=0))return false;
    return true;
  });
  list.sort(function(a,b){
    if(st.sort==="rz")return (b.rz_pg||-1)-(a.rz_pg||-1)||b.chance-a.chance;
    if(st.sort==="i10")return (b.i10_pg||-1)-(a.i10_pg||-1)||b.chance-a.chance;
    if(st.sort==="tds")return (b.tds||-1)-(a.tds||-1)||b.chance-a.chance;
    if(st.sort==="opp")return (b.opp_allowed||-1)-(a.opp_allowed||-1)||b.chance-a.chance;
    if(st.sort==="diff")return ((b.market_p!=null?b.chance-b.market_p:-9)-(a.market_p!=null?a.chance-a.market_p:-9));
    return b.chance-a.chance||a.player.localeCompare(b.player);
  });
  var shown=list.slice(0,60);
  document.getElementById("td-res-count").textContent="Showing "+shown.length+" of "+list.length+" players";
  var body=document.getElementById("td-res-body");
  if(!shown.length){
    body.innerHTML='<tr><td colspan="'+(hasRz?9:8)+'" class="dim" style="text-align:center;padding:22px">No players match your filters.</td></tr>';
    return;
  }
  body.innerHTML=shown.map(function(p,idx){
    var diffHtml="";
    if(p.market_p!=null){var d=Math.round((p.chance-p.market_p)*100);diffHtml='<div class="small" style="font-weight:700;color:'+(d>0?"#1f5b39":d<0?"#8f1d1d":"var(--text-dim)")+'">'+(d>0?"+":"")+d+' pts</div>';}
    var injBadge=p.injury_status?' <span class="td-off-badge">'+escH(p.injury_status)+'</span>':"";
    return '<tr data-ridx="'+idx+'">'
      +'<td><span class="td-pl"><img class="td-logo" src="/img/nfl/'+encodeURIComponent(p.team)+'.png" alt="" width="24" height="24" loading="lazy"><span><strong>'+escH(p.player)+'</strong> <span class="dim">'+escH(p.pos)+'</span>'+injBadge+'<div class="dim small">'+escH(p.team_nick)+' '+(p.home?"vs":"at")+' '+escH(p.opp_nick)+'</div></span></span></td>'
      +'<td class="num"><strong>'+Math.round(p.chance*100)+'%</strong> <span class="dim small">'+escH(p.leo_odds)+'</span></td>'
      +'<td class="num">'+(p.market!=null?'<strong>'+escH(fmtAm(p.market))+'</strong>'+diffHtml:'<span class="dim small">game day</span>')+'</td>'
      +(hasRz?'<td class="num">'+(p.rz_pg!=null?'<strong>'+Number(p.rz_pg).toFixed(1)+' RZ</strong><div class="dim small">'+Number(p.i10_pg||0).toFixed(1)+' inside 10</div>':'—')+'</td>':"")
      +'<td class="num hide-sm">'+(p.games?'<strong>'+p.tds+'</strong><div class="dim small">'+p.td_games+'/'+p.games+' gp</div>':'—')+'</td>'
      +'<td class="hide-sm">'+dotsHtml(p.l5,false)+'</td>'
      +'<td class="num hide-sm">'+fmtTouch(p)+'</td>'
      +'<td class="num hide-sm">'+(p.opp_allowed!=null?p.opp_allowed.toFixed(2):'—')+'</td>'
      +'<td class="num"><button type="button" class="td-calc-btn">Payout &amp; EV</button></td>'
      +'</tr>';
  }).join("");
  body._shown=shown;
}
document.getElementById("td-pos-pills").addEventListener("click",function(e){
  var b=e.target.closest("button[data-pos]");if(!b)return;
  document.querySelectorAll("#td-pos-pills .td-pill").forEach(function(x){x.classList.remove("active");});
  b.classList.add("active");st.pos=b.getAttribute("data-pos");render();
});
document.getElementById("td-q").addEventListener("input",function(e){st.q=e.target.value;render();});
document.getElementById("td-game").addEventListener("change",function(e){st.game=e.target.value;render();});
document.getElementById("td-minp").addEventListener("change",function(e){st.minp=parseFloat(e.target.value)||0;render();});
document.getElementById("td-sort").addEventListener("change",function(e){st.sort=e.target.value;render();});
var hEl=document.getElementById("td-healthy-only");if(hEl)hEl.addEventListener("change",function(e){st.healthyOnly=e.target.checked;render();});
var rzEl=document.getElementById("td-rz-only");if(rzEl)rzEl.addEventListener("change",function(e){st.rzOnly=e.target.checked;render();});
var edEl=document.getElementById("td-edge-only");if(edEl)edEl.addEventListener("change",function(e){st.edgeOnly=e.target.checked;render();});
document.getElementById("td-res-body").addEventListener("click",function(e){
  var tr=e.target.closest("tr[data-ridx]");if(!tr)return;
  var shown=this._shown||[],p=shown[+tr.getAttribute("data-ridx")];if(p)openCalc(p);
});
document.getElementById("td-calc-odds").addEventListener("input",updateCalc);
document.getElementById("td-calc-stake").addEventListener("input",updateCalc);
document.getElementById("td-calc-close").addEventListener("click",function(){document.getElementById("td-ev-calc").hidden=true;});
document.getElementById("td-copy-post").addEventListener("click",function(){
  if(!st.selected)return;
  var btn=this,txt=buildPostText(st.selected);
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(txt).then(function(){btn.textContent="Copied!";setTimeout(function(){btn.textContent="Copy Post";},1800);});
  }else{prompt("Copy this post:",txt);}
});
document.getElementById("td-save-png").addEventListener("click",function(){if(st.selected)saveSharePng(st.selected);});
function toTdShareCard(p, customOdds){
  var pr = customOdds != null && Number.isFinite(customOdds) ? customOdds : p.market;
  var rzTxt = p.rz_pg != null ? (" · " + Number(p.rz_pg).toFixed(1) + " RZ/g") : "";
  return {
    kind: "td",
    player: p.player,
    team: p.team,
    logo: "/img/nfl/" + encodeURIComponent(p.team) + ".png",
    marketBadge: p.pos || "TD",
    callText: "Anytime TD",
    price: pr != null ? fmtAm(pr) : p.leo_odds,
    subText: p.team_nick + " " + (p.home ? "vs" : "at") + " " + p.opp_nick + " · Leo " + Math.round(p.chance * 100) + "%" + rzTxt,
    status: "pre",
    label: "",
    badgeLabel: Math.round(p.chance * 100) + "% Leo",
    statShort: "",
    meterStat: "",
    meterRight: "",
    clock: "",
    pct: Math.round(p.chance * 100)
  };
}
window.__leoShareNflTdWorkbench = function(singlePlayer){
  if (!window.LeoCardShare) return;
  var body = document.getElementById("td-res-body");
  var list = singlePlayer ? [singlePlayer] : ((body && body._shown) || []).slice(0, 5);
  if (!list.length) return;
  var tags = [];
  if (st.healthyOnly) tags.push("Healthy");
  if (st.rzOnly) tags.push("High Red-Zone");
  if (st.edgeOnly) tags.push("Leo Above Market");
  if (st.pos) tags.push(st.pos);
  if (st.q.trim()) tags.push(st.q.trim());
  var customOdds = singlePlayer ? parseFloat((document.getElementById("td-calc-odds") || {}).value) : null;
  var headline = singlePlayer
    ? (singlePlayer.player + " Anytime TD (" + Math.round(singlePlayer.chance * 100) + "%)")
    : (tags.length ? (tags.join(" · ") + " (" + list.length + ")") : ("Week ${wkNum} Anytime TD Board (" + list.length + ")"));
  LeoCardShare.openPropBoard({
    sport: "nfl",
    boardKind: "td",
    date: (list[0] && list[0].date) || "",
    whenLabel: "Week ${wkNum}",
    eyebrow: "LEO NFL ANYTIME TOUCHDOWNS · WEEK ${wkNum}",
    headline: headline,
    recordShort: "",
    recordLine: "Zero sportsbook inputs · Leo touchdown model",
    summary: null,
    calls: list.map(function(p){ return toTdShareCard(p, singlePlayer ? customOdds : null); }),
    boardUrl: "/nfl/anytime-touchdowns/"
  });
};
var shareXBtn = document.getElementById("td-share-x");
if (shareXBtn) shareXBtn.addEventListener("click", function(){ if (st.selected) window.__leoShareNflTdWorkbench(st.selected); });
function mountTdWbShare(){
  var slot = document.getElementById("td-wb-share-slot");
  if (slot && window.LeoCardShare && !slot.firstChild) {
    slot.innerHTML = LeoCardShare.boardButtonHtml("__leoShareNflTdWorkbench", "Share Filtered View on X");
  }
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountTdWbShare);
else setTimeout(mountTdWbShare, 0);
render();
})();</script>
</section>`;
}

// Lynold, 2026-11-27 (outside review): a "Top 20 Leo chances this week" table up top, the biggest gaps between
// Leo's chance and the market's implied chance once prices are in (numbers side by side, no "edge" or "value"
// wording), and one line pointing to the free card email under the intro and at the bottom.
const DAY = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
function matchup(p) {
  const m = p.g.m, home = p.team === m.home;
  return `${home ? "vs" : "at"} ${TEAMS.nick(home ? m.away : m.home)}, ${DAY(p.g.date)}`;
}
function top20Table(all, W) {
  const top = all.slice().sort((a, b) => b.projection - a.projection || a.player.localeCompare(b.player)).slice(0, 20);
  if (!top.length) return "";
  const hasStats = top.some(p => p.td_stats && p.td_stats.games);
  const hasRz = top.some(p => p.td_stats && p.td_stats.rz_pg != null);
  const colCount = 4 + (hasRz ? 1 : 0) + (hasStats ? 1 : 0);
  const wkLabel = W && W.week ? `Week ${W.week}` : "this week";
  const inlineCtaRow = `<tr class="td-inline-cta-row" data-no-sort="1"><td colspan="${colCount}"><div class="td-inline-cta">
<div class="td-inline-copy">
<div class="td-inline-eye">Free Game-Day Card</div>
<div class="td-inline-title">Get final ${esc(wkLabel)} TD numbers by email before kickoff</div>
<p class="td-inline-sub">Updated after final injury reports with red-zone touches and WR yardage projections. Free.</p>
</div>
<div class="td-inline-right">
<form class="lydia-signup-form td-inline-form" data-list="free-preview" data-slot="td-inline" data-thanks="You are on the list. Final ${esc(wkLabel)} game-day TD projections arrive before kickoff.">
<input type="email" name="email" required placeholder="Enter your email" aria-label="Email address for free TD card">
<input type="hidden" name="bot-field">
<button type="submit">Send Free Card &rarr;</button>
</form>
<div class="td-inline-trial">Want full game breakdowns and the live Lab board? <a href="/membership/#join" data-leo-trial-cta="td_table_inline">Start 7-day free trial ($10/week or $50/month after) &rarr;</a></div>
</div>
</div></td></tr>`;
  const rowList = [];
  top.forEach((p, i) => {
    const st = p.td_stats || {};
    rowList.push(`<tr data-chance="${p.projection.toFixed(4)}" data-tds="${st.games ? st.tds : -1}" data-rz="${st.rz_pg != null ? st.rz_pg : -1}" data-rank="${i}">
<td class="num dim">${i + 1}</td>
<td><span class="td-pl">${LOGO(p.team)}<span><strong>${playerLinkHtml(p.player)}</strong> <span class="dim">${esc(p.position || "")}</span><div class="dim small">${esc(TEAMS.nick(p.team))} ${esc(matchup(p))}</div></span></span></td>
<td class="num"><strong>${pct(p.projection)}</strong> <span class="dim small">${esc(p.leo_odds)}</span>${BAR(p.projection)}</td>
${hasRz ? `<td class="num hide-sm">${st.rz_pg != null ? `<strong>${r1(st.rz_pg)}</strong><div class="dim small">${r1(st.i10_pg || 0)} i10</div>` : ""}</td>` : ""}
${hasStats ? `<td class="num">${st.games ? `${st.tds}<div class="dim small">in ${st.games} games</div>` : ""}</td>` : ""}
<td class="num hide-sm">${p.market != null ? esc(fmtPrice(p.market)) : '<span class="dim">game day</span>'}</td>
</tr>`);
    if (i === 4 && top.length > 5) rowList.push(inlineCtaRow);
  });
  if (top.length <= 5) rowList.push(inlineCtaRow);
  const rows = rowList.join("\n");
  return `<section id="top20">
<h2>Top 20 Leo chances ${W && W.week ? `for Week ${W.week}` : "this week"}</h2>
<p class="dim small">Every game, highest chance first. Tap a heading to sort.</p>
<div class="table-wrap"><table class="td-table td-sort">
<thead><tr><th class="num"><button type="button" data-sort="rank">#</button></th><th>Player and game</th><th class="num"><button type="button" data-sort="chance">Leo chance</button></th>${hasRz ? '<th class="num hide-sm"><button type="button" data-sort="rz">RZ / g</button></th>' : ""}${hasStats ? '<th class="num"><button type="button" data-sort="tds">Season TDs</button></th>' : ""}<th class="num hide-sm">Market</th></tr></thead>
<tbody>
${rows}
</tbody></table></div>
<script>(function(){var t=document.currentScript.previousElementSibling.querySelector("table");if(!t)return;var b=t.tBodies[0],dir={};t.querySelectorAll("button[data-sort]").forEach(function(btn){btn.addEventListener("click",function(){var k=btn.getAttribute("data-sort"),asc=k==="rank"?true:!!dir[k];dir[k]=!asc;var allRows=[].slice.call(b.rows);var cta=allRows.find(function(r){return r.getAttribute("data-no-sort")==="1";});var rows=allRows.filter(function(r){return r.getAttribute("data-no-sort")!=="1";});rows.sort(function(x,y){var a=+x.getAttribute("data-"+k),c=+y.getAttribute("data-"+k);return asc?a-c:c-a});rows.forEach(function(r,idx){b.appendChild(r);if(cta&&idx===4)b.appendChild(cta);});if(cta&&rows.length<=5)b.appendChild(cta);});});})();</script>
</section>`;
}
function gapsTable(all) {
  const priced = all.filter(p => p.market_p > 0 && p.market_p < 1);
  if (priced.length < 3) return `<section id="market"><h2>Leo and the market, side by side</h2><p class="dim">Market prices post on game day. This table then lists the players where Leo's chance and the market's implied chance are furthest apart.</p></section>`;
  const top = priced.map(p => ({ ...p, diff: p.projection - p.market_p })).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.player.localeCompare(b.player)).slice(0, 5);
  const rows = top.map(p => { const d = Math.round(p.diff * 100);
    return `<tr>
<td><strong>${esc(p.player)}</strong> <span class="dim">${esc(TEAMS.nick(p.team))}</span><div class="dim small">${esc(matchup(p))}</div></td>
<td class="num"><strong>${pct(p.projection)}</strong><div class="dim small">${esc(p.leo_odds)}</div></td>
<td class="num">${pct(p.market_p)}<div class="dim small">${esc(fmtPrice(p.market))}</div></td>
<td class="num"><strong>${d === 0 ? "0" : `${d > 0 ? "+" : "&minus;"}${Math.abs(d)}`}</strong><div class="dim small">pts</div></td>
</tr>`; }).join("\n");
  return `<section id="market">
<h2>Leo and the market, side by side</h2>
<p class="dim small">The five players where Leo's chance and the market's implied chance are furthest apart, either way: a plus means Leo's chance is higher, a minus means it is lower. The market chance comes from the average price and includes the bookmaker's margin. Leo never uses the market's numbers.</p>
<div class="table-wrap"><table class="td-table">
<thead><tr><th>Player and game</th><th class="num">Leo</th><th class="num">Market</th><th class="num" style="white-space:normal">Leo minus market</th></tr></thead>
<tbody>
${rows}
</tbody></table></div>
</section>`;
}
const LOGO = t => `<img class="td-logo" src="/img/nfl/${encodeURIComponent(t)}.png" alt="" width="28" height="28">`;
const BAR = p => `<span class="td-bar"><span style="width:${Math.round(Math.min(1, p) * 100)}%"></span></span>`;
// Lynold, 2026-11-27: "you have good content here but i do think people are reading it because the appearnace".
// The page opens with a visual leaderboard instead of a paragraph, the free card box right under it, and bars for chances.
const playerSlug = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
function playerLinkHtml(name) {
  const sl = playerSlug(name);
  if (sl && fs.existsSync(path.join(ROOT, "nfl", "players", sl, "index.html"))) {
    return `<a href="/nfl/players/${esc(sl)}/" style="color:inherit;text-decoration:underline;text-decoration-color:rgba(201,168,76,.65);text-underline-offset:2px">${esc(name)}</a>`;
  }
  return esc(name);
}
const isHealthyTd = p => !p.sidelined && !/^(out|doubtful|questionable|ir|injured|inactive|suspended|pup)/i.test(String(p.injury_status || ""));
const hasRzConfirm = p => {
  const st = p.td_stats || {};
  if (st.rz_pg == null && st.i10_pg == null) return true;
  return Number(st.rz_pg || 0) >= 1.0 || Number(st.i10_pg || 0) >= 0.4;
};
function tdScoutHook(p) {
  const st = p.td_stats || {};
  const bits = [];
  if (st.rz_pg != null && Number(st.rz_pg) >= 0.8) {
    bits.push(`${Number(st.rz_pg).toFixed(1)} red-zone touches/g` + (st.i10_pg != null && Number(st.i10_pg) >= 0.3 ? ` (${Number(st.i10_pg).toFixed(1)} inside the 10)` : ""));
  }
  const l5 = Array.isArray(st.last5) ? st.last5 : [];
  if (l5.length >= 3) {
    const scoredN = l5.filter(x => x.td > 0).length;
    bits.push(`scored in ${scoredN} of last ${l5.length}`);
  } else if (st.games) {
    bits.push(`${st.tds} TD in ${st.games} games`);
  }
  if (st.opp_allowed_pg != null && Number(st.opp_allowed_pg) >= 0.7) {
    bits.push(`opponent allows ${Number(st.opp_allowed_pg).toFixed(2)} ${p.position || ""} TDs/g`);
  }
  return bits.join(" · ");
}
function selectTopScorers(all, n = 6) {
  const sorted = all.slice().sort((a, b) => (b.projection - a.projection) || String(a.player || "").localeCompare(String(b.player || "")));
  const healthyRz = sorted.filter(p => isHealthyTd(p) && hasRzConfirm(p));
  const pool = healthyRz.length >= n ? healthyRz : sorted.filter(isHealthyTd);
  return (pool.length ? pool : sorted).slice(0, n);
}
function leaderboard(all, W) {
  const best = selectTopScorers(all, 6);
  const rows = best.map((p, i) => {
    const hook = tdScoutHook(p);
    return `<li class="ldr-row">
<span class="ldr-rank">${i + 1}</span>${LOGO(p.team)}
<span class="ldr-who"><span class="ldr-name">${playerLinkHtml(p.player)}</span><span class="ldr-meta">${esc(p.position || "")} · ${esc(TEAMS.nick(p.team))} ${esc(matchup(p))}${p.market != null ? ` · Market ${esc(fmtPrice(p.market))}` : ""}</span>${hook ? `<span class="ldr-meta" style="color:#E8CF86;margin-top:2px">${esc(hook)}</span>` : ""}</span>
<span class="ldr-num"><span class="ldr-pct">${pct(p.projection)}</span><span class="ldr-odds">${esc(p.leo_odds)}</span></span>
<span class="ldr-bar"><span style="width:${Math.round(p.projection * 100)}%"></span></span>
</li>`;
  }).join("\n");
  return `<section class="ldr" id="leaders">
<p class="ldr-eye">Week ${W.week} · Top 6 Healthy Scorers (Red-Zone Confirmed)</p>
<ol class="ldr-list">
${rows}
</ol>
<p class="ldr-foot"><a href="#research">Filter all players &amp; check payouts</a> · <a href="#sleepers">Longshot sleepers</a> · <a href="#top20">Top 20</a> · <a href="#how">How it works</a></p>
</section>`;
}
function dateRangeLabel(W) {
  const ds = [...(W && W.dates ? W.dates : [])].sort();
  if (!ds.length) return "";
  const fmt = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return ds.length === 1 ? fmt(ds[0]) : `${fmt(ds[0])} to ${fmt(ds[ds.length - 1])}`;
}
function selectSleepers(all, n = 6) {
  const hasMarket = all.some(p => p.market != null);
  return all
    .filter(p => isHealthyTd(p) && hasRzConfirm(p) && (hasMarket ? (p.market != null && p.market >= 200 && p.projection >= 0.22) : (p.projection >= 0.22 && p.projection <= 0.38)))
    .sort((a, b) => b.projection - a.projection || String(a.player || "").localeCompare(String(b.player || "")))
    .slice(0, n);
}
function directAnswerBox(all, W, { hub, next, nextWeek, early }) {
  const best = selectTopScorers(all, 6);
  if (!best.length) return "";
  const top3 = best.slice(0, 3);
  const sleepers = selectSleepers(all, 1);
  const sleeper = sleepers[0] || null;
  const range = dateRangeLabel(W);
  const sleeperBit = sleeper
    ? ` Top sleeper: ${esc(sleeper.player)} (${pct(sleeper.projection)}${sleeper.market != null ? `, ${esc(fmtPrice(sleeper.market))}` : `, fair ${esc(sleeper.leo_odds)}`}).`
    : "";
  const leadSentence = top3.length >= 3
    ? `${esc(top3[0].player)} (${pct(top3[0].projection)}), ${esc(top3[1].player)} (${pct(top3[1].projection)}), and ${esc(top3[2].player)} (${pct(top3[2].projection)}) lead the ${W.games.length}-game slate.${sleeperBit}`
    : `${top3.map(p => `${esc(p.player)} (${pct(p.projection)})`).join(" and ")} lead the ${W.games.length}-game slate.${sleeperBit}`;
  const nextRange = nextWeek ? dateRangeLabel(nextWeek) : "";
  const nextLink = (hub && next && nextWeek)
    ? `<a class="td-ans-next" href="${esc(next)}">Week ${nextWeek.week} board${nextRange ? ` (${esc(nextRange)})` : ""} &rarr;</a>`
    : "";
  return `<section class="td-answer" id="direct-answer" aria-label="NFL Week ${W.week} anytime touchdown leaders">
<div class="td-ans-head">
<span class="td-ans-eye">NFL Week ${W.week}${range ? ` (${esc(range)})` : ""}</span>
${nextLink}
</div>
<h2>Week ${W.week} Anytime Touchdown Leaders</h2>
<p class="td-ans-lead">${leadSentence}</p>
<div class="td-ans-facts">
<span>${W.games.length} games, ${all.length} players</span>
<span><a href="#research">TD Finder &amp; Calculator</a> &middot; <a href="#top20">Top 20</a> &middot; <a href="#free-card">Free email</a></span>
</div>
</section>`;
}
function longshotSleepersSection(all, W) {
  const hasMarket = all.some(p => p.market != null);
  const sleepers = selectSleepers(all, 6);
  if (!sleepers.length) return "";
  const cards = sleepers.map(p => {
    const hook = tdScoutHook(p) || `Projected ${pct(p.projection)} to score.`;
    return `<article style="background:var(--bg-card);border:1px solid var(--border);border-top:3px solid #C9A84C;border-radius:12px;padding:12px 14px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <div style="display:flex;align-items:center;gap:8px;min-width:0">${LOGO(p.team)}<div><div style="font-weight:800;font-size:.96rem">${playerLinkHtml(p.player)} <span class="dim" style="font-weight:600;font-size:.8rem">${esc(p.position || "")}</span></div><div class="dim small">${esc(TEAMS.nick(p.team))} ${esc(matchup(p))}</div></div></div>
        <div style="text-align:right;white-space:nowrap"><div style="font-weight:900;font-size:1.05rem;color:#8A6816">${pct(p.projection)}</div><div class="dim small">${p.market != null ? `Market ${esc(fmtPrice(p.market))}` : `Fair ${esc(p.leo_odds)}`}</div></div>
      </div>
      <p style="margin:8px 0 0;font-size:.82rem;color:var(--text-dim);line-height:1.45">${esc(hook)}</p>
    </article>`;
  }).join("\n");
  return `<section id="sleepers" style="margin:18px 0 22px">
<h2 style="margin:0 0 4px">Week ${W.week} Longshot Sleepers${hasMarket ? " (+200 or higher)" : ""}</h2>
<p class="dim small" style="margin:0 0 12px">Healthy players getting red-zone work outside the heavy favorites.</p>
<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:10px">${cards}</div>
</section>`;
}
const PLURAL = { RB: "running backs", WR: "receivers", TE: "tight ends", QB: "quarterbacks", FB: "fullbacks" };
const r1 = x => (Math.round(x * 10) / 10).toString();
function posAvg(W) {
  const acc = {};
  for (const g of W.games) for (const p of g.players) { const st = p.td_stats; if (!st || st.opp_allowed_pg == null) continue;
    (acc[p.position] = acc[p.position] || []).push(st.opp_allowed_pg); }
  const out = {}; for (const [k, v] of Object.entries(acc)) out[k] = v.reduce((a, b) => a + b, 0) / v.length; return out;
}
function whyText(g, avg) {
  const [a, b] = g.players, m = g.m;
  if (!a) return "";
  const st = a.td_stats || {}, opp = TEAMS.nick(a.team === m.home ? m.away : m.home);
  const l5 = Array.isArray(st.last5) ? st.last5 : [];
  const l5Hits = l5.filter(x => x.td > 0).length;
  const av = avg && PLURAL[a.position] ? avg[a.position] : null;
  const softDef = st.opp_allowed_pg != null && av && st.opp_allowed_pg >= av * 1.15;

  // Vary the lead angle based on what actually stands out for this player (no copy-pasted template)
  let lead;
  if (l5.length >= 4 && l5Hits >= 4) {
    lead = `${esc(a.player)} leads this matchup at ${pct(a.projection)} (${esc(a.leo_odds)}) after scoring in ${l5Hits} of his last ${l5.length} games.`;
  } else if (st.rz_pg != null && st.rz_pg >= 2.5) {
    lead = `${esc(a.player)} tops the board at ${pct(a.projection)} (${esc(a.leo_odds)}), averaging ${r1(st.rz_pg)} red-zone touches per game${st.i10_pg >= 0.8 ? ` (${r1(st.i10_pg)} inside the 10)` : ""}.`;
  } else if (softDef) {
    lead = `${esc(a.player)} sits at ${pct(a.projection)} (${esc(a.leo_odds)}) against a ${esc(opp)} defense allowing ${st.opp_allowed_pg.toFixed(2)} TDs per game to ${PLURAL[a.position]}.`;
  } else {
    lead = `${esc(a.player)} is Leo&rsquo;s top scorer here at ${pct(a.projection)} (fair ${esc(a.leo_odds)})${st.games ? ` with ${st.tds} TDs across ${st.games} games` : ""}.`;
  }

  const bits = [];
  if (st.rz_pg != null && st.rz_pg >= 1 && !(st.rz_pg >= 2.5 && !(l5.length >= 4 && l5Hits >= 4))) {
    bits.push(`${r1(st.rz_pg)} red-zone touches/g`);
  }
  if (softDef && !(l5.length >= 4 && l5Hits < 4 && st.rz_pg < 2.5)) {
    bits.push(`${esc(opp)} allow ${st.opp_allowed_pg.toFixed(2)} ${esc(a.position)} TDs/g`);
  }
  if (a.market != null) {
    bits.push(`market ${esc(fmtPrice(a.market))}`);
  }
  if (b) {
    bits.push(`next up: ${esc(b.player)} at ${pct(b.projection)} (${esc(b.leo_odds)})`);
  }
  const second = bits.length ? ` ${bits[0].charAt(0).toUpperCase() + bits[0].slice(1)}${bits.length > 1 ? "; " + bits.slice(1).join("; ") : ""}.` : "";
  return `<p class="td-why">${lead}${second}</p>`;
}
function everyGameTable(games) {
  if (!games.length) return "";
  const rows = games.map(g => { const a = g.players[0], m = g.m;
    return `<tr>
<td><span class="td-pl td-pair">${LOGO(m.away)}${LOGO(m.home)}<span><a href="#${esc(m.slug || m.game_id)}">${esc(TEAMS.nick(m.away))} at ${esc(TEAMS.nick(m.home))}</a><div class="dim small">${esc(DAY(g.date))}</div></span></span></td>
<td><span class="td-pl">${LOGO(a.team)}<span><strong>${esc(a.player)}</strong> <span class="dim">${esc(a.position || "")}</span></span></span></td>
<td class="num"><strong>${pct(a.projection)}</strong> <span class="dim small">${esc(a.leo_odds)}</span>${BAR(a.projection)}</td>
</tr>`; }).join("\n");
  return `<section id="every-game">
<h2>Top scorer in every game</h2>
<div class="table-wrap"><table class="td-table">
<thead><tr><th>Game</th><th>Player</th><th class="num">Leo</th></tr></thead>
<tbody>
${rows}
</tbody></table></div>
</section>`;
}
const CARD_LINE = `<p class="td-next"><a class="td-cta" href="#free-card">Get the final game-day numbers free by email &rarr;</a></p>`;

function page(W, { hub, prev, next, nextWeek, current }) {
  const permanent = `/nfl/anytime-touchdowns/${W.season}-week-${W.week}/`;
  // The hub is the page to rank (Lynold, Nov 27: "make sure this page gets indexed asap"): it and the current week's
  // own page point their canonical at the hub; a week's own page points at itself once it is no longer current.
  const canon = (hub || current) ? HUB : permanent;
  const url = hub ? HUB : permanent;
  const upcoming = W.games.filter(g => Date.parse(g.ko) > NOW), played = W.games.filter(g => !(Date.parse(g.ko) > NOW)).reverse();
  const focus = upcoming.length ? upcoming : W.games;
  const all = focus.flatMap(g => g.players.map(p => ({ ...p, g })));
  const best = selectTopScorers(all, 6);
  const topSleeper = selectSleepers(all, 1)[0] || null;
  const range = dateRangeLabel(W);
  const upDates = new Set(upcoming.map(g => g.date));
  const days = dayTop3(W).sort((a, b) => (upDates.has(b.date) - upDates.has(a.date)) || (upDates.has(a.date) ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));
  const early = W.games.some(g => g.source === "early");
  const AVG = posAvg(W);
  const firstDate = days[0].date;
  const title = `NFL Anytime Touchdown Predictions Week ${W.week} ${W.season}: Leo's Odds for Every Player | Leo by ND Horizon`;
  const desc = `Week ${W.week} anytime touchdown odds from Leo: ${best.slice(0, 3).map(p => `${p.player} ${pct(p.projection)}`).join(", ")}. Every player's chance, red-zone usage, recent touchdowns and matchup.`;
  const updated = new Date(NOW).toISOString();
  const shownDays = days.filter(d => upDates.has(d.date) || !upcoming.length);
  const laterDays = shownDays.slice(1);
  const laterLine = laterDays.length ? `<p class="td-later"><strong>Leo's top 3 on later days:</strong> ${laterDays.map(d => `${esc(new Date(d.date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }))}: ${esc(d.top.map(p => `${p.player} ${pct(p.projection)}`).join(", "))}`).join(" · ")}</p>` : "";
  const lastNm = n => String(n || "").replace(/\s+(Jr\.?|Sr\.?|II|III|IV|V)$/i, "").split(" ").pop();
  const top3Box = shownDays.slice(0, 1).map(d => {
    const dayStr = new Date(d.date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
    if (d.mode === "official") {
      return SEO.analysisBox({
        id: `top-${d.date}`,
        eyebrow: `Leo's Top Touchdown Projections · ${dayStr}`,
        headline: d.top.map(p => lastNm(p.player)).join(", "),
        sub: `Historical touchdown projections for ${dayStr}.${dayLine(d)}`,
        chips: d.top.map(p => {
          const edgePts = p.edge != null ? Math.round(p.edge * 100) : (p.market_p != null ? Math.round((p.projection - p.market_p) * 100) : null);
          return {
            label: `${p.player} (${TEAMS.nick(p.team)})`,
            value: p.market != null ? `${fmtPrice(p.market)} · Leo ${pct(p.projection)}` : `${pct(p.projection)} · ${p.leo_odds}`,
            on: true,
            note: [edgePts != null ? `${edgePts > 0 ? "+" : ""}${edgePts} pts vs market` : null, p.result === "void" ? "did not play, void" : null].filter(Boolean).join(" · "),
            result: /^[WL]$/.test(p.result || "") ? p.result : null
          };
        }),
        foot: publicFoot()
      });
    }
    return SEO.analysisBox({
      id: `top-${d.date}`,
      eyebrow: `Leo's Top 3 Touchdown Projections · ${dayStr}`,
      headline: d.top.map(p => lastNm(p.player)).join(", "),
      sub: "Three healthy players with the strongest combination of Leo touchdown probability and red-zone usage. Projections only, not part of Leo's official graded record.",
      chips: d.top.map(p => {
        const hook = tdScoutHook(p);
        return {
          label: `${p.player} (${TEAMS.nick(p.team)})`,
          value: p.market != null ? `${pct(p.projection)} · Market ${fmtPrice(p.market)}` : `${pct(p.projection)} · ${p.leo_odds}`,
          on: true,
          note: hook || (p.market != null ? `Fair ${p.leo_odds}` : "Market posts on game day"),
          result: /^[WL]$/.test(p.result || "") ? p.result : null
        };
      }),
      foot: publicFoot()
    });
  }).join("\n");
  const faq = [
    { q: `Who are the best anytime touchdown scorers in NFL Week ${W.week}?`, a: `For NFL Week ${W.week}${range ? ` (${range})` : ""}, Leo projects ${best.slice(0, 3).map(p => `${p.player} (${TEAMS.nick(p.team)}, ${pct(p.projection)}, fair ${p.leo_odds})`).join(", ")} as the top healthy, red-zone-confirmed anytime touchdown scorers across ${W.games.length} games.${topSleeper ? ` Top longshot sleeper: ${topSleeper.player} (${TEAMS.nick(topSleeper.team)}, ${pct(topSleeper.projection)}).` : ""}` },
    { q: "How does Leo pick the top scorers and sleepers?", a: "Players listed Out, Doubtful, or Questionable are excluded, and every featured player must average at least 1.0 red-zone touch or 0.4 inside-the-10 touches per game. Top scorers rank by touchdown chance; sleepers use the same filter for longer prices (+200 or higher)." },
    { q: "What are Leo's fair odds?", a: "Leo turns its touchdown percentage into a fair American price with no sportsbook hold. A 60% chance is -150 and a 25% chance is +300. If your sportsbook offers a longer price than Leo's fair odds, Leo rates the player higher than the market." },
    { q: "What goes into the touchdown projection?", a: "Recency-weighted carries and targets, inside-the-10 red-zone touches, touchdown rate this season and last, team scoring, opponent touchdowns allowed to the position, home field, and depth chart role. Sportsbook odds are never model inputs." },
    { q: "When does this page update?", a: "Early reads post several days before kickoff, then refresh on game day with final injury reports and market prices. After games finish, each row shows who scored." }
  ];
  const jump = SEO.jumpBar([["direct-answer", "Quick Answer"], ["leaders", "Top 6"], ["research", "TD Finder & Calc"], ["sleepers", "Sleepers"], ["top20", "Top 20"], ["every-game", "Every Game"], ["market", "Leo vs Market"], ...upcoming.map(g => [g.m.slug || g.m.game_id, `${TEAMS.nick(g.m.away)} vs ${TEAMS.nick(g.m.home)}`]), played.length ? ["played", "Already played"] : null, ["faq", "FAQ"]]);
  const finishedBanner = (hub && !upcoming.length)
    ? `<div style="margin:12px 0 16px;padding:12px 16px;border-radius:12px;background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:.9rem"><div><b style="color:#E8CF86">Week ${W.week} is complete.</b> Week ${W.week + 1} anytime touchdown board posts Tuesday. Last week&rsquo;s results stay below.</div><div style="display:flex;gap:10px;flex-wrap:wrap"><a href="/nfl/week/" style="color:#E8CF86;font-weight:800;text-decoration:none">Week ${W.week + 1} card &rarr;</a><a href="/nfl/results/" style="color:#F5F0E8;font-weight:700;text-decoration:underline">Graded results</a></div></div>`
    : "";
  const tdMatchup = p => {
    const m = p.g && p.g.m;
    if (!m) return TEAMS.nick(p.team);
    const home = p.team === m.home;
    return `${TEAMS.nick(p.team)} ${home ? "vs" : "at"} ${TEAMS.nick(home ? m.away : m.home)}`;
  };
  const top3Td = selectTopScorers(all, 3).map((p, i) => `<article class="dk-spot${i === 0 ? " lead" : ""}">
<div class="dk-spot-top"><span class="dk-spot-rank">#${i + 1} Anytime TD Shot</span></div>
<div class="dk-spot-who">${LOGO(p.team)}<div><div class="dk-spot-name">${esc(p.player)}</div><div class="dk-spot-meta">${esc(tdMatchup(p))}${p.position ? ` &middot; ${esc(p.position)}` : ""}</div></div></div>
<div class="dk-spot-num"><span class="dk-spot-pct">${pct(p.projection)}</span><span class="dk-spot-odds">Fair ${esc(fairOdds(p.projection))}</span></div>
<div class="dk-spot-foot">${esc(tdScoutHook(p) || "Pre-kickoff red-zone projection")}</div>
</article>`).join("\n");
  const railTdSleep = selectSleepers(all, 4).map(p => `<div class="dk-mini-row"><div class="dk-mini-who"><b>${esc(p.player)}</b><span>${esc(tdMatchup(p))}</span></div><div class="dk-mini-val"><b>${pct(p.projection)}</b><span>Fair ${esc(fairOdds(p.projection))}</span></div></div>`).join("");

  const body = `
<div class="ph-proof-bar" role="region" aria-label="Verified model record across NFL, NBA, and MLB">
  <div class="php-links">
    <a href="/nfl/results/"><b>NFL</b> 222-146-2 <span class="php-pill">+21.1u</span></a>
    <a href="/nba/results/"><b>NBA</b> 16 of 50 graded <span class="php-pill">Public log</span></a>
    <a href="/mlb/results/"><b>MLB</b> Returns Opening Day 2027</a>
  </div>
  <div class="php-ctas">
    <a class="php-link" href="#free-card">Free card</a>
    <a class="php-btn" href="/membership/#join">Start 7-day free trial</a>
  </div>
</div>
<header class="dk-masthead">
  <div>
    <p class="eyebrow"><a href="/nfl/">NFL</a> &middot; Anytime Touchdowns Desk</p>
    <h1>NFL anytime touchdown predictions, Week ${W.week}</h1>
    <p class="dk-sub">Week ${W.week} touchdown projections, red-zone usage, and payout calculator.${early ? " Updates on game day." : ""} By <a href="/nfl/how-leo-works/">Leo</a>, New Dawn Horizon &middot; Updated ${esc(new Date(NOW).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))} ET.</p>
  </div>
</header>
${finishedBanner}
<div class="dk-grid">
<div class="dk-main">
${top3Td ? `<section class="dk-spot-grid" aria-label="Week ${W.week} top 3 anytime touchdown shots">${top3Td}</section>` : ""}
${directAnswerBox(all, W, { hub, next, nextWeek, early })}
${leaderboard(all, W)}
<div id="free-card" data-leo-top-signup="1">${SIGNUP.box("td")}</div>
${jump}
${researchExplorer(all, focus)}
${longshotSleepersSection(all, W)}
${top20Table(all, W)}
${everyGameTable(upcoming.length ? upcoming : W.games)}
${gapsTable(all)}
${upcoming.map(g => gameTable(g, AVG)).join("\n")}
${played.length ? `<h2 id="played">Already played in Week ${W.week}</h2>\n<p class="dim">Pre-kickoff reads and who scored.</p>\n${played.map(g => gameTable(g)).join("\n")}` : ""}
<section id="how">
<h2>How to read the numbers</h2>
<p>Every player shows Leo&rsquo;s touchdown probability, fair odds, red-zone and inside-the-10 touches, season and last-5 scoring, and what the defense allows to that position. Projections are for research only and are not part of Leo&rsquo;s official graded record.</p>
<ul class="key">
<li><strong>Leo chance &amp; fair odds:</strong> Probability of scoring at least one rushing or receiving TD, converted to a no-vig American price.</li>
<li><strong>Market:</strong> Average sportsbook price for comparison only (never fed into the model).</li>
<li><strong>RZ / g (i10):</strong> Carries plus targets inside the 20-yard line per game, with inside-the-10 touches underneath.</li>
<li><strong>Last 5:</strong> Touchdowns in each of the last five games, newest first (gold = scored).</li>
<li><strong>Opp. allows:</strong> Touchdowns per game allowed to that position this season.</li>
</ul>
</section>
${SEO.faqHtml(faq, `Week ${W.week} touchdown FAQ`)}
<section class="td-more"><h2>More Week ${W.week} NFL</h2><ul>
<li><a href="/nfl/receiving-yards/">NFL WR1 &amp; WR2 Receiving Yards</a></li>
<li><a href="/nfl/week/">Week ${W.week} win chances, spreads, and totals</a></li>
<li><a href="/nfl/previews/">Moneyline and spread calls</a></li>
<li><a href="/nfl/scoreboard/">Live scores</a></li>
<li><a href="/nfl/results/">Graded NFL record</a></li>
</ul></section>
${CARD_LINE}
<p class="dim">${prev ? `<a href="${prev}">Previous week</a>` : ""}${prev && next ? " · " : ""}${next ? `<a href="${next}">Next week</a>` : ""}${prev || next ? " · " : ""}<a href="/nfl/previews/">This week's picks</a> · <a href="/nfl/results/">Leo's record</a></p>
</div>
<aside class="dk-rail" aria-label="Leo Membership and TD Sleepers">
  <section class="dk-rail-card dk-rail-cta" aria-label="Leo Membership trial">
    <p class="dk-rail-eye">Leo Member Brief</p>
    <h2 class="dk-rail-title">Unlock every NFL &amp; NBA breakdown</h2>
    <ul class="dk-rail-list">
      <li>Weekly NFL QB, wind &amp; red-zone breakdowns</li>
      <li>Nightly NBA injury step-ups &amp; trap warnings</li>
      <li>Live 21-lane Lab board across NFL, NBA &amp; MLB</li>
    </ul>
    <a class="dk-cta-btn" href="/membership/#join">Start 7-day free trial &rarr;</a>
    <span class="dk-cta-sub">$0 for 7 days &middot; $10/wk or $50/mo &middot; <a href="/membership/#samples">Sample brief</a></span>
  </section>
  ${railTdSleep ? `<section class="dk-rail-card"><p class="dk-rail-eye">Value Longshots</p><h2 class="dk-rail-title">Week ${W.week} TD Sleepers</h2>${railTdSleep}<p style="margin:10px 0 0;font-size:.75rem"><a href="#sleepers" style="font-weight:800;color:var(--accent2)">All TD Sleepers &rarr;</a></p></section>` : ""}
  <section class="dk-rail-card">
    <p class="dk-rail-eye">NFL Desks</p>
    <h2 class="dk-rail-title">More Week ${W.week} Boards</h2>
    <div class="dk-mini-row"><div class="dk-mini-who"><b><a href="/nfl/receiving-yards/" style="color:inherit;text-decoration:none">WR1 &amp; WR2 Receiving Yards &rarr;</a></b><span>Projected yards vs. line</span></div></div>
    <div class="dk-mini-row"><div class="dk-mini-who"><b><a href="/nfl/scoreboard/" style="color:inherit;text-decoration:none">NFL Scoreboard &rarr;</a></b><span>Live scores &amp; Leo leans</span></div></div>
    <div class="dk-mini-row"><div class="dk-mini-who"><b><a href="/nfl/trends/" style="color:inherit;text-decoration:none">NFL Trends Desk &rarr;</a></b><span>Historical spots vs. Leo</span></div></div>
  </section>
</aside>
</div>`;
  const pub = { "@type": "Organization", "@id": ORIGIN + "/#organization", name: "New Dawn Horizon", alternateName: "ND Horizon", url: ORIGIN + "/" };
  const jsonld = { "@context": "https://schema.org", "@graph": [
    { "@type": "Article", headline: title.replace(/\s*\|.*$/, ""), description: desc, url: ORIGIN + url, mainEntityOfPage: ORIGIN + url, author: pub, publisher: pub, dateModified: updated, isAccessibleForFree: true },
    { "@type": "FAQPage", mainEntity: faq.map(x => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })) },
    { "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Leo", item: ORIGIN + "/" },
      { "@type": "ListItem", position: 2, name: "NFL", item: ORIGIN + "/nfl/scoreboard/" },
      { "@type": "ListItem", position: 3, name: "Anytime touchdowns", item: ORIGIN + HUB }] }] };
  // Share card (render-td-share.js draws it in prerender-hubs.yml): a new file name each week so X fetches it fresh.
  const image = `/img/share/nfl-td-${W.season}-w${W.week}.png`;
  const share = {
    week: W.week, season: W.season, image, updated: `Updated ${new Date(NOW).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" })}`,
    top: best.map(p => ({ player: p.player, team: p.team, chance: p.projection, meta: `${p.position || ""} · ${TEAMS.nick(p.team)} ${matchup(p)}` }))
  };
  const liveDays = shownDays
    .filter(d => Array.isArray(d.top) && d.top.length)
    .map(d => ({
      date: d.date,
      boxId: "top-" + d.date,
      calls: d.top.map(p => ({
        date: d.date,
        game_id: (p.g && p.g.m && p.g.m.game_id) || p.game_id || "",
        player: p.player,
        team: p.team,
        pos: p.position || "",
        chance: p.projection != null ? p.projection : null,
        matchup: matchup(p),
        price: p.market != null ? p.market : null,
        result: /^[WL]$/.test(p.result || "") ? p.result : null,
        units: p.units != null ? p.units : null
      }))
    }));
  const liveTdScript = liveDays.length ? `<script>
(function(){
  const days = ${JSON.stringify(liveDays).replace(/</g, "\\u003c")};
  const weekNum = ${JSON.stringify(W.week)};
  const liveByDate = {};
  const sumByDate = {};
  window.__leoShareNflTdBoard = function(dateStr){
    if(!window.LeoCardShare) return;
    const target = (dateStr && days.find(d => d.date === dateStr)) || days[days.length - 1] || days[0];
    if(!target || !target.calls.length) return;
    const fmtAm = v => v == null ? "" : (v > 0 ? "+" + v : String(v));
    const byKey = liveByDate[target.date] || {};
    const cards = target.calls.map(c => {
      const k = window.LeoLiveProps ? LeoLiveProps.nflKey(c) : "";
      const lv = byKey[k] || null;
      const chTxt = c.chance != null ? ("Leo " + Math.round(c.chance * 100) + "%") : "";
      return {
        kind: "td", player: c.player, team: c.team,
        logo: "/img/nfl/" + encodeURIComponent(c.team) + ".png",
        marketBadge: c.pos || "TD",
        callText: "Anytime TD",
        price: fmtAm(c.price),
        subText: (c.team + (c.matchup ? " " + c.matchup : "")) + (chTxt ? " · " + chTxt : ""),
        status: lv ? lv.status : "pre",
        label: lv && lv.status !== "pre" ? lv.label : "",
        badgeLabel: lv && lv.status !== "pre" ? lv.label : "Top Projection",
        statShort: lv && lv.status === "scored" ? "TD" : "",
        meterStat: lv && lv.status !== "pre" ? lv.label : "Upcoming",
        meterRight: lv && lv.clock ? lv.clock : "",
        clock: lv ? lv.clock : "",
        pct: lv && lv.status === "scored" ? 100 : (lv && lv.status === "live" ? 38 : 0)
      };
    });
    LeoCardShare.openPropBoard({
      sport: "nfl", boardKind: "td", date: target.date,
      whenLabel: "Week " + weekNum,
      eyebrow: "LEO NFL ANYTIME TD PROJECTIONS · WEEK " + weekNum,
      headline: "Top " + target.calls.length + " Anytime TD Projections",
      recordShort: "", recordLine: "Healthy, red-zone confirmed touchdown projections · Information only",
      summary: sumByDate[target.date] || null, calls: cards, boardUrl: "/nfl/anytime-touchdowns/"
    });
  };
  function start(){
    days.forEach((day, dIdx) => {
      const box = document.getElementById(day.boxId);
      if(box && window.LeoCardShare && !box.querySelector(".td-share-wrap")){
        const chips = box.querySelector(".lx-chips");
        if(chips){
          const fnName = "__leoShareNflTdBoard_" + dIdx;
          window[fnName] = () => window.__leoShareNflTdBoard(day.date);
          const w = document.createElement("div");
          w.className = "td-share-wrap";
          w.style.cssText = "margin:8px 0 4px;display:flex;justify-content:flex-end";
          w.innerHTML = LeoCardShare.boardButtonHtml(fnName, "Share TD Board on X");
          chips.parentNode.insertBefore(w, chips);
        }
      }
      if(!window.LeoLiveProps) return;
      LeoLiveProps.watchNflTds(day.calls, ({ byKey, summary }) => {
        liveByDate[day.date] = byKey;
        sumByDate[day.date] = summary;
        if(box){
          let bar = box.querySelector(".td-live-bar");
          if(!bar){
            const chips = box.querySelector(".lx-chips");
            if(chips){ bar = document.createElement("div"); bar.className = "td-live-bar"; chips.parentNode.insertBefore(bar, chips); }
          }
          if(bar) bar.innerHTML = LeoLiveProps.nflTallyBar(summary, { dark: true, alwaysShow: true, label: "TOP TD PROJECTIONS" });
          const chipNodes = box.querySelectorAll(".lx-chip");
          day.calls.forEach((c, idx) => {
            const lv = byKey[LeoLiveProps.nflKey(c)];
            const ch = chipNodes[idx];
            if(!ch || !lv) return;
            let slot = ch.querySelector(".lx-live-slot");
            if(!slot){ slot = document.createElement("div"); slot.className = "lx-live-slot"; ch.appendChild(slot); }
            slot.innerHTML = LeoLiveProps.nflTdMeter(c, lv);
          });
        }
        document.querySelectorAll("[data-td-key]").forEach(el => {
          const k = el.getAttribute("data-td-key");
          const lv = byKey[k];
          if(lv && lv.status !== "pre") el.innerHTML = LeoLiveProps.nflTdBadge(lv);
        });
      });
    });
  }
  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
</script>` : "";
  const html = shell({ title, desc, url, canonical: canon, jsonld, body: SEO.withReadTime(body) + liveTdScript, image,
    imageAlt: `Week ${W.week} anytime touchdown odds: ${best.slice(0, 3).map(p => `${p.player} ${pct(p.projection)}`).join(", ")}`,
    shareTitle: `Week ${W.week} anytime touchdown odds: who's most likely to score` });
  return { url, canonical: canon, html, share };
}

function shell({ title, desc, url, canonical, jsonld, body, image = "/img/leo-card.png", imageAlt = "Leo by New Dawn Horizon", shareTitle = title }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
${GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${ORIGIN}${canonical}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="New Dawn Horizon">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${ORIGIN}${url}">
<meta property="og:image" content="${ORIGIN}${image}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(imageAlt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${ORIGIN}${image}">
<meta name="twitter:title" content="${esc(shareTitle)}">
<meta name="twitter:description" content="${esc(desc)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" href="/favicon.ico" sizes="any"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/live-props.css">
<link rel="stylesheet" href="/css/props-hub-upgrade.css?v=20270101">
<link rel="stylesheet" href="/css/desk-remake.css?v=20270101">
<style>
.td-table{width:100%;border-collapse:collapse;font-size:.9rem}
.td-table th,.td-table td{padding:8px 8px;border-bottom:1px solid var(--border);text-align:left;vertical-align:middle}
.td-table th{font-size:.7rem;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim);white-space:nowrap}
.td-table .num{text-align:right;white-space:nowrap}
.table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
.td-game{margin:26px 0}
.td-sort th button{all:unset;cursor:pointer;text-decoration:underline dotted;text-underline-offset:3px}
.td-table .small{font-size:.75rem;line-height:1.3}
.td-sort td:nth-child(2){min-width:0;white-space:normal}
.td-table th[style]{min-width:64px}
@media (max-width:560px){.td-sort th,.td-sort td{padding:7px 5px}.td-sort th{white-space:normal}}
.td-next{margin:22px 0;text-align:center}
.td-cta{display:inline-block;background:#1A2535;color:#F5F0E8!important;font-weight:700;padding:12px 18px;border-radius:999px;text-decoration:none!important;box-shadow:0 0 0 2px #C9A84C inset}
.td-dek{font-size:1.12rem;text-align:center;color:var(--text-dim);margin:6px auto 4px;max-width:560px}
.ldr{background:#1A2535;color:#F5F0E8;border-radius:18px;padding:18px 16px 14px;margin:8px 0 16px;border-top:4px solid #C9A84C;box-shadow:var(--shadow-sm)}
.ldr-eye{margin:0 0 10px;color:#C9A84C;font-weight:800;font-size:.74rem;letter-spacing:.12em;text-transform:uppercase}
.ldr-list{list-style:none;margin:0;padding:0}
.ldr-row{display:grid;grid-template-columns:22px 32px 1fr auto;grid-template-rows:auto 6px;align-items:center;column-gap:10px;row-gap:6px;padding:11px 0;border-bottom:1px solid rgba(245,240,232,.10)}
.ldr-row:last-child{border-bottom:0}
.ldr-rank{font-family:Georgia,serif;font-size:1.35rem;color:#C9A84C;font-weight:700;text-align:center}
.ldr-row .td-logo{width:32px;height:32px;background:#F5F0E8;border-radius:50%;padding:3px;box-sizing:border-box}
.ldr-who{display:flex;flex-direction:column;min-width:0}
.ldr-name{font-weight:800;font-size:1.02rem;line-height:1.2}
.ldr-meta{font-size:.78rem;color:rgba(245,240,232,.68);line-height:1.35}
.ldr-num{display:flex;flex-direction:column;align-items:flex-end}
.ldr-pct{font-size:1.45rem;font-weight:800;line-height:1}
.ldr-odds{font-size:.78rem;color:#C9A84C;font-weight:700;margin-top:3px}
.ldr-bar{grid-column:3 / 5;height:6px;border-radius:3px;background:rgba(245,240,232,.12);overflow:hidden}
.ldr-bar span{display:block;height:100%;background:linear-gradient(90deg,#9c7f33,#C9A84C,#E8CF86);border-radius:3px}
.ldr-foot{margin:10px 0 0;font-size:.85rem;text-align:center}.ldr-foot a{color:#C9A84C}
.td-lab{margin:24px 0 28px;background:var(--bg-card);border:1px solid var(--border);border-radius:16px;padding:18px;box-shadow:var(--shadow-sm)}
.td-lab-eye{margin:0 0 4px;font-size:.72rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#9c7f33}
.td-lab h2{margin:0 0 4px;font-size:1.25rem}
.td-controls{margin:14px 0 12px;display:flex;flex-direction:column;gap:10px}
.td-pos-pills{display:flex;flex-wrap:wrap;gap:6px}
.td-pill{border:1px solid var(--border);background:transparent;color:var(--text);font-weight:700;font-size:.8rem;padding:6px 13px;border-radius:999px;cursor:pointer}
.td-pill.active{background:#1A2535;color:#F5F0E8;border-color:#1A2535;box-shadow:0 0 0 1.5px #C9A84C inset}
.td-filter-grid{display:grid;grid-template-columns:1.3fr 1.2fr 1fr 1fr;gap:8px}
@media (max-width:720px){.td-filter-grid{grid-template-columns:1fr 1fr}}
@media (max-width:460px){.td-filter-grid{grid-template-columns:1fr}}
.td-filter-grid input,.td-filter-grid select{width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text);font-size:.86rem}
.td-toggles{display:flex;flex-wrap:wrap;gap:14px;align-items:center;font-size:.82rem}
.td-toggles label{display:inline-flex;align-items:center;gap:7px;cursor:pointer;white-space:nowrap}
.td-toggles input[type="checkbox"]{width:auto;height:auto;margin:0;flex:none;accent-color:#1A2535}
.td-research-tbl tbody tr{cursor:pointer}.td-research-tbl tbody tr:hover{background:rgba(201,168,76,.09)}
.td-calc-btn{border:1px solid #1A2535;background:#1A2535;color:#F5F0E8;font-weight:700;font-size:.74rem;padding:4px 10px;border-radius:999px;cursor:pointer}
.td-calc-btn:hover{background:#C9A84C;border-color:#C9A84C;color:#1A2535}
.td-calc{background:#1A2535;color:#F5F0E8;border-radius:16px;padding:16px 18px 14px;margin:14px 0 6px;border-top:4px solid #C9A84C;box-shadow:0 8px 24px rgba(26,37,53,.18)}
.td-calc-top{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;flex-wrap:wrap}
.td-calc-who{display:flex;align-items:center;gap:11px;min-width:0}
.td-calc-logo{width:38px;height:38px;border-radius:50%;background:#F5F0E8;padding:4px;box-sizing:border-box;flex:none;object-fit:contain}
.td-calc-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.td-share-btn{border:1px solid rgba(245,240,232,.28);background:rgba(245,240,232,.08);color:#F5F0E8;font-weight:700;font-size:.75rem;padding:6px 11px;border-radius:999px;cursor:pointer;white-space:nowrap}
.td-share-btn:hover{border-color:#C9A84C;color:#E8CF86}
.td-share-btn.gold{background:#C9A84C;border-color:#C9A84C;color:#1A2535}
.td-share-btn.gold:hover{background:#E8CF86;border-color:#E8CF86}
.td-calc-x{border:1px solid rgba(245,240,232,.25);background:transparent;color:#F5F0E8;border-radius:8px;width:30px;height:30px;padding:0;display:inline-flex;align-items:center;justify-content:center;font-size:1.15rem;line-height:1;cursor:pointer}
.td-calc-inputs{display:grid;grid-template-columns:1fr .72fr 1.15fr 1.05fr 1.25fr .85fr;gap:10px;align-items:stretch}
@media (max-width:860px){.td-calc-inputs{grid-template-columns:repeat(2,1fr)}}
.td-calc-inputs label{display:block;font-size:.66rem;text-transform:uppercase;letter-spacing:.08em;color:#C9A84C;font-weight:800;margin-bottom:5px}
.td-calc-inputs input{width:100%;box-sizing:border-box;padding:9px 10px;border-radius:9px;border:1px solid rgba(245,240,232,.25);background:rgba(255,255,255,.08);color:#F5F0E8;font-weight:800;font-size:1rem}
.td-calc-stat{background:rgba(245,240,232,.07);border:1px solid rgba(245,240,232,.08);border-radius:10px;padding:9px 11px;display:flex;flex-direction:column;justify-content:center}
.td-calc-stat.hi{background:rgba(201,168,76,.15);border-color:rgba(201,168,76,.55)}
.td-calc-stat .lbl{display:block;font-size:.64rem;text-transform:uppercase;letter-spacing:.07em;color:rgba(245,240,232,.72);font-weight:700}
.td-calc-stat.hi .lbl{color:#E8CF86}
.td-calc-stat strong{display:block;font-size:1.12rem;margin-top:2px;font-variant-numeric:tabular-nums;line-height:1.2}
.td-calc-stat.hi strong{color:#7ee2a8;font-size:1.22rem}
.td-calc-stat small{display:block;font-size:.71rem;color:rgba(245,240,232,.72);margin-top:3px;line-height:1.25}
.td-calc-foot{margin-top:12px;border-top:1px solid rgba(245,240,232,.14);padding-top:10px;display:flex;flex-direction:column;gap:8px}
.td-calc-ctx-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;font-size:.79rem;color:rgba(245,240,232,.82)}
.td-calc-l5{display:inline-flex;align-items:center}
.td-calc-brand{display:flex;align-items:center;gap:7px;font-size:.68rem;letter-spacing:.09em;color:#C9A84C;font-weight:700;opacity:.92}
.td-bar{display:block;height:4px;border-radius:2px;background:var(--border);margin-top:5px;min-width:56px;overflow:hidden}
.td-bar span{display:block;height:100%;background:#C9A84C}
.td-pl{display:flex;gap:8px;align-items:center}.td-pl .td-logo{width:24px;height:24px;flex:none}
.td-pair{gap:4px}.td-pair .td-logo{width:18px;height:18px}.td-pair>span{margin-left:4px}
.td-why{margin:6px 0 12px;line-height:1.6;max-width:720px}
.td-more ul{padding-left:18px;line-height:1.8}
.td-later{font-size:.9rem;color:var(--text-dim);margin:-4px 0 18px;line-height:1.5}
.td-dots{display:inline-flex;gap:3px}
.td-dot{width:18px;height:18px;border-radius:50%;border:1px solid var(--border);display:inline-flex;align-items:center;justify-content:center;font-size:.66rem;font-weight:800;color:#1A2535}
.td-dot.dk{border-color:rgba(245,240,232,.28);color:rgba(245,240,232,.65)}
.td-dot.y{background:#C9A84C;border-color:#C9A84C;color:#1A2535}
.td-res{font-size:.66rem;font-weight:800;padding:2px 7px;border-radius:999px;margin-left:4px}
.td-res.w{background:#2F6E4A;color:#fff}.td-res.l{background:#e9e4da;color:#5b5446}
.td-off-badge{display:inline-block;font-size:.64rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;padding:2px 7px;border-radius:999px;background:#C9A84C;color:#1A2535;vertical-align:middle;margin-left:5px}
.td-off-badge.dk{background:rgba(201,168,76,.22);color:#F3D98B;border:1px solid rgba(201,168,76,.55)}
.dim{color:var(--text-dim)}
.key{padding-left:18px;line-height:1.6}
@media (max-width:560px){.td-table .hide-sm{display:none}.td-table{font-size:.85rem}}
.td-answer{background:var(--bg-card);border:1px solid var(--border);border-left:4px solid #C9A84C;border-radius:14px;padding:15px 17px;margin:10px 0 14px;box-shadow:var(--shadow-sm)}
.td-ans-head{display:flex;align-items:center;justify-content:space-between;gap:8px 12px;flex-wrap:wrap;margin-bottom:6px}
.td-ans-eye{font-size:.7rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#8A6816}
.td-ans-next{display:inline-flex;align-items:center;font-size:.76rem;font-weight:800;color:#1A2535;background:rgba(201,168,76,.22);border:1px solid rgba(201,168,76,.65);padding:5px 10px;border-radius:999px;text-decoration:none;white-space:nowrap}
.td-ans-next:hover{background:#C9A84C;color:#141D29}
.td-answer h2{margin:0 0 8px;font-size:1.22rem;line-height:1.25;color:#1A2535}
.td-ans-lead{margin:0 0 8px;font-size:.95rem;line-height:1.55;color:var(--text)}
.td-ans-sub{margin:0 0 10px;font-size:.83rem;line-height:1.5;color:var(--text-dim)}
.td-ans-facts{display:flex;flex-wrap:wrap;gap:6px 16px;padding-top:9px;border-top:1px solid var(--border);font-size:.78rem;color:var(--text-dim)}
.td-ans-facts strong{color:#1A2535}
.td-ans-facts a{color:#1A2535;font-weight:700;text-decoration:underline;text-decoration-color:#C9A84C;text-underline-offset:2px}
.td-inline-cta-row td{padding:10px 0!important;border-bottom:1px solid var(--border)!important;background:transparent!important}
.td-inline-cta{background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:12px;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
.td-inline-copy{flex:1 1 260px;min-width:0}
.td-inline-eye{font-size:.66rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#E4C878;margin-bottom:3px}
.td-inline-title{font-family:'EB Garamond',Georgia,serif;font-size:1.22rem;font-weight:600;color:#fff;line-height:1.2;margin-bottom:4px}
.td-inline-sub{margin:0;font-size:.8rem;line-height:1.45;color:rgba(245,240,232,.84)}
.td-inline-right{flex:1 1 300px;min-width:0}
.td-inline-form{display:flex;gap:8px;flex-wrap:wrap}
.td-inline-form input[type="email"]{flex:1 1 180px;min-width:0;min-height:44px;border:0;border-radius:9px;padding:10px 12px;background:#fff;color:#1A2535;font-size:.9rem;box-sizing:border-box}
.td-inline-form button[type="submit"]{background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:10px 16px;min-height:44px;font-weight:900;font-size:.86rem;cursor:pointer;white-space:nowrap}
.td-inline-form .signup-terms{color:rgba(245,240,232,.72)!important}
.td-inline-form .signup-terms a{color:#E4C878!important}
.td-inline-trial{margin-top:7px;font-size:.74rem;line-height:1.4;color:rgba(245,240,232,.82)}
.td-inline-trial a{color:#E4C878;font-weight:800;text-decoration:none}
@media (max-width:560px){.td-answer{padding:13px 14px}.td-answer h2{font-size:1.1rem}.td-ans-next{white-space:normal}.td-inline-cta{padding:13px 12px}.td-inline-form input[type="email"],.td-inline-form button[type="submit"]{width:100%;flex:1 1 100%}}
</style>
<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>
</head>
<body>
${staticNav("nfl")}
<main class="td-main dk-shell">
${body}
<div class="notice warn" style="margin-top:28px">For entertainment and informational purposes. Leo&rsquo;s touchdown chances are information, not betting advice, and no model can promise outcomes. 21+. If gambling stops being fun, call 1-800-MY-RESET (1-800-697-3738).</div>
</main>
${staticFooter()}<script src="/js/app.js"></script><script src="/js/live-props.js"></script><script src="/js/card-share.js"></script><script>renderNav("${HUB}"); renderFooter();</script>
</body>
</html>
`;
}

function main() {
  const weeks = collect(addDays(todayET, -7), addDays(todayET, 9));
  if (!weeks.length) { console.log("NFL touchdown page: no touchdown reads in range."); return; }
  const permanentOf = W => `/nfl/anytime-touchdowns/${W.season}-week-${W.week}/`;
  // Link a neighbouring week only when its page exists or is built this run (Week 11 was linked before it existed).
  const willBuild = W => !(NOW > Math.max(...W.games.map(g => Date.parse(g.ko))) + 3 * 864e5);
  const linkable = W => { const u = permanentOf(W); return willBuild(W) || fs.existsSync(path.join(ROOT, u, "index.html")) ? u : null; };
  // This week: the earliest week with a game not yet started; else the latest week.
  const cur = weeks.find(W => W.games.some(g => Date.parse(g.ko) > NOW)) || weeks[weeks.length - 1];
  const shares = [];
  weeks.forEach((W, i) => {
    const lastKick = Math.max(...W.games.map(g => Date.parse(g.ko)));
    const dir = path.join(ROOT, permanentOf(W));
    const file = path.join(dir, "index.html");
    // A finished week's page is kept once all its results are in (never rewritten later in the season).
    if (NOW > lastKick + 3 * 864e5) return;   // finished weeks keep the page they had (or never get one if they ended before the page existed)
    const prev = i > 0 ? linkable(weeks[i - 1]) : null, next = i < weeks.length - 1 ? linkable(weeks[i + 1]) : null;
    const nextWeek = i < weeks.length - 1 ? weeks[i + 1] : null;
    const pg = page(W, { hub: false, prev, next, nextWeek, current: W === cur });
    shares.push(pg.share);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, pg.html);
    console.log(`  ${pg.url}: ${W.games.length} games, ${W.games.reduce((s, g) => s + g.players.length, 0)} players${W.games.some(g => g.source === "early") ? " (early read)" : ""}`);
  });
  const ci = weeks.indexOf(cur);
  const nextWeek = ci < weeks.length - 1 ? weeks[ci + 1] : null;
  const hub = page(cur, { hub: true, prev: ci > 0 ? linkable(weeks[ci - 1]) : null, next: nextWeek ? linkable(nextWeek) : null, nextWeek });
  fs.mkdirSync(path.join(ROOT, HUB), { recursive: true });
  fs.writeFileSync(path.join(ROOT, HUB, "index.html"), hub.html);
  // Share card data for every week page built this run (the hub uses its week's card); render-td-share.js draws them.
  fs.writeFileSync(path.join(DIR, "td-share.json"), JSON.stringify({ cards: shares }, null, 1) + "\n");
  console.log(`NFL touchdown page: ${HUB} shows Week ${cur.week}`);
}

if (require.main === module) main();
module.exports = { fairOdds, collect, dateRangeLabel, selectTopScorers, selectSleepers };
