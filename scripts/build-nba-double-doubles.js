#!/usr/bin/env node
/**
 * NBA Double-Doubles & Triple-Doubles Tonight: /nba/double-doubles/
 * The basketball equivalent of /nfl/anytime-touchdowns/:
 *   - Built purely from Leo's pre-tip PTS, REB, AST projections & empirical SDs in data/nba/props-<date>.json
 *   - Zero sportsbook lines or odds used as model inputs
 *   - Projections only (information only, not graded official calls)
 *   - Above-the-fold AI direct-answer block + FAQPage JSON-LD + visual leaderboard + Triple-Double watch
 *     + Double-Double sleepers + sortable Top 20 table with sort-pinned inline free-card & 7-day trial CTA.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const NBA = require("./lib/nba-urls");
const SEO = require("./lib/game-page-seo");
const { GA_HEAD } = require("./lib/ga");
const { staticNav, staticFooter } = require("./lib/static-chrome");
const SIGNUP = require("./lib/nba-signup-box");

const ROOT = path.join(__dirname, "..");
const NBA_DIR = path.join(ROOT, "data/nba");
const ORIGIN = "https://ndhorizon.com";
const HUB = "/nba/double-doubles/";
const NOW = Number(process.env.DD_NOW_MS) || Date.now();
const todayET = new Date(NOW).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

const readJson = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return null; } };
const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pct = p => `${Math.round(Math.max(0, Math.min(1, p)) * 100)}%`;
const r1 = x => (Math.round(Number(x || 0) * 10) / 10).toFixed(1);

// Standard normal CDF (Abramowitz & Stegun 7.1.26, max error < 1.5e-7)
function normCdf(z) {
  if (z < -8) return 0;
  if (z > 8) return 1;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * y);
}

/** Continuity-corrected probability that a non-negative stat reaches >= 10. */
function probAtLeast10(proj, sd, fallbackFn) {
  const mu = Number(proj);
  if (!Number.isFinite(mu) || mu <= 0) return 0;
  const sigma = Number.isFinite(Number(sd)) && Number(sd) > 0.5 ? Number(sd) : fallbackFn(mu);
  const p = 1 - normCdf((9.5 - mu) / sigma);
  return Math.max(0.001, Math.min(0.995, p));
}

/** Fair no-vig American odds rounded to 5. */
function fairOdds(p) {
  if (!(p > 0.002 && p < 0.998)) return "";
  const v = p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p;
  const r = Math.round(v / 5) * 5;
  return r > 0 ? `+${r}` : String(r);
}

/** Compute Double-Double and Triple-Double probabilities + season/L5 log stats for a player. */
function scorePlayer(p, gameMap) {
  const m = p.markets || {};
  const ptsObj = m.pts || {};
  const rebObj = m.reb || {};
  const astObj = m.ast || {};
  const pts = Number(ptsObj.proj || 0);
  const reb = Number(rebObj.proj || 0);
  const ast = Number(astObj.proj || 0);
  if (!(pts > 0 || reb > 0 || ast > 0)) return null;

  const pPts = probAtLeast10(pts, ptsObj.sd, mu => Math.max(4.0, mu * 0.34));
  const pReb = probAtLeast10(reb, rebObj.sd, mu => Math.max(1.8, Math.sqrt(Math.max(1, mu)) * 0.95));
  const pAst = probAtLeast10(ast, astObj.sd, mu => Math.max(1.6, Math.sqrt(Math.max(1, mu)) * 0.92));

  // P(at least 2 of 3 >= 10) and P(all 3 >= 10)
  const tdProb = Math.max(0, Math.min(0.95, pPts * pReb * pAst));
  const ddProb = Math.max(
    tdProb,
    Math.min(0.98, pPts * pReb * (1 - pAst) + pPts * pAst * (1 - pReb) + pReb * pAst * (1 - pPts) + tdProb)
  );

  // Season & Last-5 DD/TD counts from game log: [date, opp, min, pts, reb, ast]
  const rawLog = Array.isArray(p.log) ? p.log.filter(r => Array.isArray(r) && Number(r[2] || 0) > 0) : [];
  let ddCount = 0, tdCount = 0;
  const parsedLog = rawLog.map(r => {
    const lp = Number(r[3] || 0), lr = Number(r[4] || 0), la = Number(r[5] || 0);
    const cats = (lp >= 10 ? 1 : 0) + (lr >= 10 ? 1 : 0) + (la >= 10 ? 1 : 0);
    if (cats >= 2) ddCount++;
    if (cats >= 3) tdCount++;
    return { date: String(r[0] || ""), opp: String(r[1] || ""), min: Number(r[2] || 0), pts: lp, reb: lr, ast: la, dd: cats >= 2, td: cats >= 3 };
  });
  const last5 = parsedLog.slice(-5).reverse(); // newest first

  const g = gameMap.get(String(p.game_id || "")) || null;
  const status = String(p.status || "").trim();
  const isHealthy = !/^(out|doubtful|questionable|day-to-day|dtd|ir|injured|inactive|suspended)/i.test(status);
  const stepUp = (Number(p.team_absent_min || 0) >= 30) && (p.out_rebounder || p.out_creator || p.out_scorer);

  // Secondary category driving the double-double alongside points
  const secondCat = pReb >= pAst ? "REB" : "AST";
  const secondVal = pReb >= pAst ? reb : ast;

  return {
    id: String(p.id || ""),
    player: String(p.player || ""),
    team: String(p.team || ""),
    opp: String(p.opp || ""),
    home: !!p.home,
    game_id: String(p.game_id || ""),
    tip_utc: p.tip_utc || (g && g.tip_utc) || "",
    status,
    is_healthy: isHealthy,
    minutes: Number(p.minutes || 0),
    b2b: !!p.b2b,
    team_absent_min: Number(p.team_absent_min || 0),
    out_creator: !!p.out_creator,
    out_scorer: !!p.out_scorer,
    out_rebounder: !!p.out_rebounder,
    step_up: stepUp,
    pts, reb, ast,
    p_pts: pPts, p_reb: pReb, p_ast: pAst,
    dd_prob: ddProb,
    td_prob: tdProb,
    dd_odds: fairOdds(ddProb),
    td_odds: fairOdds(tdProb),
    second_cat: secondCat,
    second_val: secondVal,
    games_logged: parsedLog.length,
    dd_count: ddCount,
    td_count: tdCount,
    last5,
    game: g
  };
}

/** Pick the best active NBA props slate file (prefer todayET or next upcoming slate with games). */
function loadSlate(explicitDate) {
  if (explicitDate) {
    const f = path.join(NBA_DIR, `props-${explicitDate}.json`);
    const d = readJson(f);
    if (d && Array.isArray(d.players) && d.players.length) return d;
  }
  const files = fs.readdirSync(NBA_DIR)
    .filter(f => /^props-\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort();
  const candidates = files.map(f => ({ date: f.slice(6, 16), file: path.join(NBA_DIR, f) }));
  // First try todayET or future date that has games with players
  for (const c of candidates.filter(x => x.date >= todayET)) {
    const d = readJson(c.file);
    if (d && Array.isArray(d.players) && d.players.length && Array.isArray(d.games) && d.games.length) {
      return d;
    }
  }
  // Fallback to props-today.json or newest props file
  const todayObj = readJson(path.join(NBA_DIR, "props-today.json"));
  if (todayObj && Array.isArray(todayObj.players) && todayObj.players.length) return todayObj;
  for (let i = candidates.length - 1; i >= 0; i--) {
    const d = readJson(candidates[i].file);
    if (d && Array.isArray(d.players) && d.players.length) return d;
  }
  return null;
}

const ESPN_LOGO_CODE = { GS: "gs", NO: "no", NY: "ny", SA: "sa", UTAH: "utah", WSH: "wsh" };
function teamLogoUrl(abbr) {
  const code = ESPN_LOGO_CODE[abbr] || String(abbr || "").toLowerCase();
  return `https://a.espncdn.com/i/teamlogos/nba/500/${encodeURIComponent(code)}.png`;
}
const LOGO = t => `<img class="dd-logo" src="${teamLogoUrl(t)}" alt="" width="28" height="28" loading="lazy">`;
const BAR = p => `<span class="dd-bar"><span style="width:${Math.round(Math.min(1, p) * 100)}%"></span></span>`;

const playerSlug = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
function playerLinkHtml(name) {
  const sl = playerSlug(name);
  if (sl && fs.existsSync(path.join(ROOT, "nba", "players", sl, "index.html"))) {
    return `<a href="/nba/players/${esc(sl)}/" style="color:inherit;text-decoration:underline;text-decoration-color:rgba(201,168,76,.65);text-underline-offset:2px">${esc(name)}</a>`;
  }
  return esc(name);
}

function fmtDateLong(isoDate) {
  return new Date(isoDate + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
}
function fmtDateShort(isoDate) {
  return new Date(isoDate + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
function fmtTip(tipUtc) {
  if (!tipUtc) return "";
  const ms = Date.parse(tipUtc);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) + " ET";
}

function matchupText(p) {
  return `${p.home ? "vs" : "at"} ${NBA.nick(p.opp)}`;
}

function last5Dots(p) {
  if (!p.last5 || !p.last5.length) return '<span class="dim small">n/a</span>';
  return `<span class="dd-dots">${p.last5.map(x => {
    const cls = x.td ? " td" : (x.dd ? " y" : "");
    const label = x.td ? "TD" : (x.dd ? "DD" : "");
    const tip = `${x.date} vs ${NBA.nick(x.opp)}: ${x.pts}p / ${x.reb}r / ${x.ast}a`;
    return `<span class="dd-dot${cls}" title="${esc(tip)}">${label}</span>`;
  }).join("")}</span>`;
}

function scoutHook(p) {
  const bits = [`Proj ${r1(p.pts)} PTS / ${r1(p.reb)} REB / ${r1(p.ast)} AST (${r1(p.minutes)} min)`];
  if (p.games_logged >= 5) {
    const l5Hits = p.last5.filter(x => x.dd).length;
    bits.push(`${p.dd_count} DD in ${p.games_logged} games (${l5Hits} of last ${p.last5.length})`);
  }
  if (p.step_up) {
    const roles = [p.out_rebounder ? "rebounding" : null, p.out_creator ? "playmaking" : null, p.out_scorer ? "scoring" : null].filter(Boolean);
    bits.push(`step-up spot (${Math.round(p.team_absent_min)} team min out${roles.length ? ", extra " + roles.slice(0, 2).join(" & ") : ""})`);
  }
  return bits.join(" · ");
}

function selectTopDoubleDoubles(players, n = 6) {
  const sorted = players.slice().sort((a, b) => (b.dd_prob - a.dd_prob) || (b.pts + b.reb + b.ast) - (a.pts + a.reb + a.ast) || a.player.localeCompare(b.player));
  const healthy = sorted.filter(p => p.is_healthy && p.minutes >= 20);
  return (healthy.length >= n ? healthy : sorted).slice(0, n);
}

function selectTripleDoubles(players, n = 6) {
  const sorted = players
    .filter(p => p.is_healthy && p.minutes >= 22 && p.td_prob >= 0.03)
    .sort((a, b) => (b.td_prob - a.td_prob) || (b.dd_prob - a.dd_prob) || a.player.localeCompare(b.player));
  if (sorted.length) return sorted.slice(0, n);
  return players
    .filter(p => p.is_healthy && p.minutes >= 22)
    .sort((a, b) => (b.td_prob - a.td_prob) || a.player.localeCompare(b.player))
    .slice(0, Math.min(3, n));
}

function selectSleepers(players, n = 6) {
  const pool = players
    .filter(p => p.is_healthy && p.minutes >= 22 && p.dd_prob >= 0.16 && p.dd_prob <= 0.44)
    .sort((a, b) => ((b.step_up ? 1 : 0) - (a.step_up ? 1 : 0)) || (b.dd_prob - a.dd_prob) || a.player.localeCompare(b.player));
  return pool.slice(0, n);
}

function directAnswerBox(players, games, dateStr) {
  const best = selectTopDoubleDoubles(players, 6);
  if (!best.length) return "";
  const top3 = best.slice(0, 3);
  const topTd = selectTripleDoubles(players, 1)[0] || null;
  const topSleeper = selectSleepers(players, 1)[0] || null;
  const dShort = fmtDateShort(dateStr);
  const tdBit = topTd && topTd.td_prob >= 0.05
    ? ` Top triple-double shot: ${esc(topTd.player)} (${pct(topTd.td_prob)}, fair ${esc(topTd.td_odds)}).`
    : "";
  const sleepBit = topSleeper
    ? ` Sleeper: ${esc(topSleeper.player)} (${pct(topSleeper.dd_prob)}, fair ${esc(topSleeper.dd_odds)}).`
    : "";
  const leadSentence = top3.length >= 3
    ? `${esc(top3[0].player)} (${pct(top3[0].dd_prob)}), ${esc(top3[1].player)} (${pct(top3[1].dd_prob)}), and ${esc(top3[2].player)} (${pct(top3[2].dd_prob)}) lead tonight's ${games.length}-game slate.${tdBit}${sleepBit}`
    : `${top3.map(p => `${esc(p.player)} (${pct(p.dd_prob)})`).join(" and ")} lead tonight's ${games.length}-game slate.${tdBit}${sleepBit}`;
  return `<section class="dd-answer" id="direct-answer" aria-label="NBA double-double leaders for ${esc(dShort)}">
<div class="dd-ans-head">
<span class="dd-ans-eye">NBA Slate &middot; ${esc(dShort)}</span>
<a class="dd-ans-next" href="/nba/tools/player-props/">Full PTS / REB / AST Props &rarr;</a>
</div>
<h2>NBA Double-Double Leaders (${esc(dShort)})</h2>
<p class="dd-ans-lead">${leadSentence}</p>
<div class="dd-ans-facts">
<span>${games.length} games, ${players.length} players</span>
<span><a href="#top20">Full Top 20 table</a> &middot; <a href="#free-card">Free pre-tip email</a></span>
</div>
</section>`;
}

function leaderboard(players, dateStr) {
  const best = selectTopDoubleDoubles(players, 6);
  const rows = best.map((p, i) => `<li class="ldr-row">
<span class="ldr-rank">${i + 1}</span>${LOGO(p.team)}
<span class="ldr-who"><span class="ldr-name">${playerLinkHtml(p.player)}</span><span class="ldr-meta">${esc(NBA.nick(p.team))} ${esc(matchupText(p))}${p.tip_utc ? ` · ${esc(fmtTip(p.tip_utc))}` : ""}</span><span class="ldr-meta" style="color:#E8CF86;margin-top:2px">${esc(scoutHook(p))}</span></span>
<span class="ldr-num"><span class="ldr-pct">${pct(p.dd_prob)}</span><span class="ldr-odds">${esc(p.dd_odds)}</span></span>
<span class="ldr-bar"><span style="width:${Math.round(p.dd_prob * 100)}%"></span></span>
</li>`).join("\n");
  return `<section class="ldr" id="leaders">
<p class="ldr-eye">${esc(fmtDateShort(dateStr))} · Leo's top double-double chances</p>
<ol class="ldr-list">
${rows}
</ol>
<p class="ldr-foot"><a href="#triple-doubles">Triple-double watch</a> · <a href="#sleepers">Double-double sleepers</a> · <a href="#top20">Top 20</a> · <a href="#how">How Leo calculates this</a></p>
</section>`;
}

function tripleDoubleSection(players, dateStr) {
  const tds = selectTripleDoubles(players, 6);
  if (!tds.length) return "";
  const cards = tds.map(p => `<article class="dd-card">
<div class="dd-card-top">
<div class="dd-card-who">${LOGO(p.team)}<div><div class="dd-card-name">${playerLinkHtml(p.player)}</div><div class="dim small">${esc(NBA.nick(p.team))} ${esc(matchupText(p))}</div></div></div>
<div class="dd-card-num"><div class="dd-card-pct">${pct(p.td_prob)}</div><div class="dim small">Fair ${esc(p.td_odds)}</div></div>
</div>
<p class="dd-card-line">Proj <strong>${r1(p.pts)} PTS</strong> (${pct(p.p_pts)}) · <strong>${r1(p.reb)} REB</strong> (${pct(p.p_reb)}) · <strong>${r1(p.ast)} AST</strong> (${pct(p.p_ast)})</p>
<p class="dd-card-meta">${p.games_logged ? `${p.td_count} triple-double${p.td_count === 1 ? "" : "s"} in ${p.games_logged} games · ` : ""}Double-double chance: ${pct(p.dd_prob)}</p>
</article>`).join("\n");
  return `<section id="triple-doubles" style="margin:18px 0 22px">
<h2 style="margin:0 0 4px">NBA Triple-Double Watch (${esc(fmtDateShort(dateStr))})</h2>
<p class="dim small" style="margin:0 0 12px">Players with the best shot at 10+ in points, rebounds, and assists tonight.</p>
<div class="dd-grid">${cards}</div>
</section>`;
}

function sleepersSection(players, dateStr) {
  const sleepers = selectSleepers(players, 6);
  if (!sleepers.length) return "";
  const cards = sleepers.map(p => `<article class="dd-card">
<div class="dd-card-top">
<div class="dd-card-who">${LOGO(p.team)}<div><div class="dd-card-name">${playerLinkHtml(p.player)}</div><div class="dim small">${esc(NBA.nick(p.team))} ${esc(matchupText(p))}</div></div></div>
<div class="dd-card-num"><div class="dd-card-pct">${pct(p.dd_prob)}</div><div class="dim small">Fair ${esc(p.dd_odds)}</div></div>
</div>
<p class="dd-card-line">Proj <strong>${r1(p.pts)} PTS</strong> / <strong>${r1(p.reb)} REB</strong> / <strong>${r1(p.ast)} AST</strong> (${r1(p.minutes)} min)</p>
<p class="dd-card-meta">${esc(scoutHook(p))}</p>
</article>`).join("\n");
  return `<section id="sleepers" style="margin:18px 0 22px">
<h2 style="margin:0 0 4px">Double-Double Sleepers (${esc(fmtDateShort(dateStr))})</h2>
<p class="dim small" style="margin:0 0 12px">Healthy players in the 16% to 44% range (fair +130 to +525), with rotation step-ups listed first when teammates are out.</p>
<div class="dd-grid">${cards}</div>
</section>`;
}

function everyGameTable(players, games) {
  if (!games.length) return "";
  const rows = games.map(g => {
    const gp = players
      .filter(p => p.game_id === String(g.game_id) && p.is_healthy)
      .sort((a, b) => b.dd_prob - a.dd_prob);
    const top = gp[0] || players.filter(p => p.game_id === String(g.game_id)).sort((a, b) => b.dd_prob - a.dd_prob)[0];
    if (!top) return "";
    const mUrl = NBA.matchupUrl(g.away, g.home, g.away_name, g.home_name);
    return `<tr>
<td><span class="dd-pl dd-pair">${LOGO(g.away)}${LOGO(g.home)}<span><a href="${esc(mUrl)}">${esc(NBA.nick(g.away, g.away_name))} at ${esc(NBA.nick(g.home, g.home_name))}</a><div class="dim small">${esc(fmtTip(g.tip_utc))}</div></span></span></td>
<td><span class="dd-pl">${LOGO(top.team)}<span><strong>${playerLinkHtml(top.player)}</strong><div class="dim small">${r1(top.pts)}p / ${r1(top.reb)}r / ${r1(top.ast)}a</div></span></span></td>
<td class="num"><strong>${pct(top.dd_prob)}</strong> <span class="dim small">${esc(top.dd_odds)}</span>${BAR(top.dd_prob)}</td>
</tr>`;
  }).filter(Boolean).join("\n");
  if (!rows) return "";
  return `<section id="every-game">
<h2>Most likely double-double in every game</h2>
<div class="table-wrap"><table class="dd-table">
<thead><tr><th>Game</th><th>Top player</th><th class="num">DD chance</th></tr></thead>
<tbody>
${rows}
</tbody></table></div>
</section>`;
}

function top20Table(players, dateStr) {
  const top = players
    .filter(p => p.is_healthy)
    .sort((a, b) => (b.dd_prob - a.dd_prob) || (b.td_prob - a.td_prob) || a.player.localeCompare(b.player))
    .slice(0, 20);
  if (!top.length) return "";
  const dShort = fmtDateShort(dateStr);
  const colCount = 6;
  const inlineCtaRow = `<tr class="dd-inline-cta-row" data-no-sort="1"><td colspan="${colCount}"><div class="dd-inline-cta">
<div class="dd-inline-copy">
<div class="dd-inline-eye">Free Pre-Tip Card &middot; Zero Spam &middot; 1-Click Unsubscribe</div>
<div class="dd-inline-title">Get tonight's NBA projections before tip</div>
<p class="dd-inline-sub">Points, rebounds, assists, injury step-ups, and referee splits in one free email.</p>
</div>
<div class="dd-inline-right">
<form class="lydia-signup-form dd-inline-form" data-list="free-preview" data-slot="dd-inline" data-thanks="You are on the list. Tonight's free NBA card arrives before tip.">
<input type="email" name="email" required placeholder="Enter your email" aria-label="Email address for free NBA card">
<input type="hidden" name="bot-field">
<button type="submit">Send Free Card &rarr;</button>
</form>
<div class="dd-inline-trial">Want the live Lab board and nightly sheets? <a href="/membership/#join" data-leo-trial-cta="nba_dd_inline">Start 7-day free trial ($10/week or $50/month after) &rarr;</a></div>
</div>
</div></td></tr>`;
  const rowList = [];
  top.forEach((p, i) => {
    rowList.push(`<tr data-rank="${i}" data-dd="${p.dd_prob.toFixed(4)}" data-td="${p.td_prob.toFixed(4)}" data-dds="${p.dd_count}">
<td class="num dim">${i + 1}</td>
<td><span class="dd-pl">${LOGO(p.team)}<span><strong>${playerLinkHtml(p.player)}</strong><div class="dim small">${esc(NBA.nick(p.team))} ${esc(matchupText(p))} · ${r1(p.minutes)} min</div></span></span></td>
<td class="num"><strong>${pct(p.dd_prob)}</strong> <span class="dim small">${esc(p.dd_odds)}</span>${BAR(p.dd_prob)}</td>
<td class="num hide-sm"><strong>${r1(p.pts)} / ${r1(p.reb)} / ${r1(p.ast)}</strong><div class="dim small">TD ${pct(p.td_prob)}</div></td>
<td class="num">${p.games_logged ? `${p.dd_count}<div class="dim small">in ${p.games_logged} games</div>` : '<span class="dim">n/a</span>'}</td>
<td class="hide-sm">${last5Dots(p)}</td>
</tr>`);
    if (i === 4 && top.length > 5) rowList.push(inlineCtaRow);
  });
  if (top.length <= 5) rowList.push(inlineCtaRow);
  return `<section id="top20">
<h2>Top 20 NBA double-double chances (${esc(dShort)})</h2>
<p class="dim small">Healthy players on tonight's slate, highest chance first. Tap a column heading to sort.</p>
<div class="table-wrap"><table class="dd-table dd-sort">
<thead><tr><th class="num"><button type="button" data-sort="rank">#</button></th><th>Player and game</th><th class="num"><button type="button" data-sort="dd">DD chance</button></th><th class="num hide-sm"><button type="button" data-sort="td">Proj PTS/REB/AST</button></th><th class="num"><button type="button" data-sort="dds">Season DD</button></th><th class="hide-sm">Last 5</th></tr></thead>
<tbody>
${rowList.join("\n")}
</tbody></table></div>
<script>(function(){var t=document.currentScript.previousElementSibling.querySelector("table");if(!t)return;var b=t.tBodies[0],dir={};t.querySelectorAll("button[data-sort]").forEach(function(btn){btn.addEventListener("click",function(){var k=btn.getAttribute("data-sort"),asc=k==="rank"?true:!!dir[k];dir[k]=!asc;var allRows=[].slice.call(b.rows);var cta=allRows.find(function(r){return r.getAttribute("data-no-sort")==="1";});var rows=allRows.filter(function(r){return r.getAttribute("data-no-sort")!=="1";});rows.sort(function(x,y){var a=+x.getAttribute("data-"+k),c=+y.getAttribute("data-"+k);return asc?a-c:c-a});rows.forEach(function(r,idx){b.appendChild(r);if(cta&&idx===4)b.appendChild(cta);});if(cta&&rows.length<=5)b.appendChild(cta);});});})();</script>
</section>`;
}

function buildHtml(slate) {
  const dateStr = slate.date || todayET;
  const games = Array.isArray(slate.games) ? slate.games : [];
  const gameMap = new Map(games.map(g => [String(g.game_id), g]));
  const players = (slate.players || []).map(p => scorePlayer(p, gameMap)).filter(Boolean);
  const best = selectTopDoubleDoubles(players, 6);
  const topTd = selectTripleDoubles(players, 1)[0] || null;
  const topSleeper = selectSleepers(players, 1)[0] || null;
  const dLong = fmtDateLong(dateStr);
  const dShort = fmtDateShort(dateStr);
  const updated = new Date(NOW).toISOString();

  const title = `NBA Double-Double & Triple-Double Predictions Tonight (${dShort}): Leo's Odds | Leo by ND Horizon`;
  const desc = `NBA double-double and triple-double chances for ${dShort}: ${best.slice(0, 3).map(p => `${p.player} ${pct(p.dd_prob)}`).join(", ")}. Stat projections, last-five logs, and sleepers with no book odds used.`;

  const faq = [
    {
      q: "Who is most likely to get a double-double in the NBA tonight?",
      a: `On ${dShort} (${games.length} games), ${best.slice(0, 3).map(p => `${p.player} (${NBA.nick(p.team)}, ${pct(p.dd_prob)}, fair ${p.dd_odds})`).join(", ")} have the best chance at a double-double.${topSleeper ? ` Sleeper to watch: ${topSleeper.player} (${NBA.nick(topSleeper.team)}, ${pct(topSleeper.dd_prob)}).` : ""}`
    },
    {
      q: "Who has the best chance for a triple-double in the NBA tonight?",
      a: topTd
        ? `On ${dShort}, ${topTd.player} (${NBA.nick(topTd.team)}) leads at ${pct(topTd.td_prob)} (fair ${topTd.td_odds}), projected for ${r1(topTd.pts)} points, ${r1(topTd.reb)} rebounds, and ${r1(topTd.ast)} assists.`
        : `Triple-double numbers post daily once the NBA slate and injury reports are out.`
    },
    {
      q: "How does Leo calculate double-double and triple-double probabilities?",
      a: "Each player's chance comes from his projected points, rebounds, and assists and his game-to-game spread in those stats, adjusted for confirmed starters, minutes trends, rest, and injured teammates. Sportsbook odds are never used in the model."
    },
    {
      q: "When does this page update?",
      a: "It rebuilds before every NBA slate and updates through the day as injury reports and starting lineups come in."
    }
  ];

  const jump = SEO.jumpBar([
    ["direct-answer", "Direct Answer"],
    ["leaders", "Top Double-Doubles"],
    ["triple-doubles", "Triple-Double Watch"],
    ["sleepers", "Sleepers"],
    ["every-game", "Every Game"],
    ["top20", "Top 20"],
    ["how", "How It Works"],
    ["faq", "FAQ"]
  ]);

  const top3Spot = best.slice(0, 3).map((p, i) => `<article class="dk-spot${i === 0 ? " lead" : ""}">
<div class="dk-spot-top"><span class="dk-spot-rank">#${i + 1} Double-Double Shot</span></div>
<div class="dk-spot-who">${LOGO(p.team)}<div><div class="dk-spot-name">${playerLinkHtml(p.player)}</div><div class="dk-spot-meta">${esc(NBA.nick(p.team))} ${esc(matchupText(p))}</div></div></div>
<div class="dk-spot-num"><span class="dk-spot-pct">${pct(p.dd_prob)}</span><span class="dk-spot-odds">Fair ${esc(p.dd_odds)}</span></div>
<div class="dk-spot-foot">Proj <strong>${r1(p.pts)} PTS / ${r1(p.reb)} REB / ${r1(p.ast)} AST</strong></div>
</article>`).join("\n");

  const railTds = selectTripleDoubles(players, 4).map(p => `<div class="dk-mini-row"><div class="dk-mini-who"><b>${esc(p.player)}</b><span>${esc(NBA.nick(p.team))} ${esc(matchupText(p))}</span></div><div class="dk-mini-val"><b>${pct(p.td_prob)}</b><span>Fair ${esc(p.td_odds)}</span></div></div>`).join("");
  const railSleep = selectSleepers(players, 4).map(p => `<div class="dk-mini-row"><div class="dk-mini-who"><b>${esc(p.player)}</b><span>${esc(NBA.nick(p.team))} ${esc(matchupText(p))}</span></div><div class="dk-mini-val"><b>${pct(p.dd_prob)}</b><span>Fair ${esc(p.dd_odds)}</span></div></div>`).join("");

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
    <p class="eyebrow"><a href="/nba/scoreboard/">NBA</a> &middot; Double-Doubles &amp; Triple-Doubles Desk</p>
    <h1>NBA double-double predictions tonight, ${esc(dLong)}</h1>
    <p class="dk-sub">Tonight&rsquo;s double-double and triple-double chances, projected stat lines, and last-five logs for ${esc(dShort)}. By <a href="/methodology/">Leo</a>, New Dawn Horizon &middot; Updated ${esc(new Date(NOW).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))} ET.</p>
  </div>
</header>
<div class="dk-grid">
<div class="dk-main">
<section class="dk-spot-grid" aria-label="Tonight's top 3 double-double shots">${top3Spot}</section>
${directAnswerBox(players, games, dateStr)}
${leaderboard(players, dateStr)}
<div id="free-card" data-leo-top-signup="1">${SIGNUP.box("night")}</div>
${jump}
${tripleDoubleSection(players, dateStr)}
${sleepersSection(players, dateStr)}
${everyGameTable(players, games)}
${top20Table(players, dateStr)}
<section id="how">
<h2>How to read the double-double board</h2>
<p>Each chance comes from Leo's pre-tip points, rebounds, and assists projections and that player's own game-to-game variance. Players listed Out, Doubtful, or Questionable are left off the featured boards, and Leo never uses sportsbook lines as model inputs.</p>
<ul class="key">
<li><strong>DD chance &amp; Fair odds</strong>: chance a player hits 10+ in at least two of points, rebounds, and assists, shown as fair American odds with no bookmaker margin.</li>
<li><strong>Triple-Double Watch</strong>: chance a player hits 10+ in all three categories.</li>
<li><strong>Last 5</strong>: the player's five most recent played games, newest first (gold DD = double-double, navy-gold TD = triple-double).</li>
</ul>
</section>
${SEO.faqHtml(faq, `Questions about NBA double-doubles (${dShort})`)}
<section class="dd-more"><h2>More NBA &amp; Cross-Sport Tools from Leo</h2><ul>
<li><a href="/nba/tools/player-props/">NBA Player Props Workbench (PTS, REB, AST &amp; PRA)</a></li>
<li><a href="/nba/scoreboard/">NBA Live Scoreboard &amp; Win Probabilities</a></li>
<li><a href="/nba/tools/injury-tracker/">NBA Injury Tracker &amp; Rotation Step-Ups</a></li>
<li><a href="/nba/referees/">NBA Referee Crew Totals &amp; Foul Splits</a></li>
<li><a href="/nfl/anytime-touchdowns/">NFL Anytime Touchdown Predictions</a> &middot; <a href="/tools/strikeout-projections/">MLB Strikeout Projections (returns Opening Day 2027)</a></li>
</ul></section>
<p class="dd-next"><a class="dd-cta" href="#free-card">Get tonight's free NBA card by email before tip &rarr;</a></p>
</div>
<aside class="dk-rail" aria-label="Triple-double watch and Leo Membership">
  <section class="dk-rail-card dk-rail-cta" aria-label="Leo Membership trial">
    <p class="dk-rail-eye">Leo Member Brief</p>
    <h2 class="dk-rail-title">Unlock every game breakdown &amp; trap warning</h2>
    <ul class="dk-rail-list">
      <li>Nightly NBA injury step-ups &amp; rotation shifts</li>
      <li>Trap lines to skip before tipoff</li>
      <li>Live 21-lane Lab board across NFL, NBA &amp; MLB</li>
    </ul>
    <a class="dk-cta-btn" href="/membership/#join">Start 7-day free trial &rarr;</a>
    <span class="dk-cta-sub">$0 for 7 days &middot; $10/wk or $50/mo &middot; <a href="/membership/#samples">Sample brief</a></span>
  </section>
  ${railTds ? `<section class="dk-rail-card"><p class="dk-rail-eye">10+ In All 3 Categories</p><h2 class="dk-rail-title">Triple-Double Watch</h2>${railTds}<p style="margin:10px 0 0;font-size:.75rem"><a href="#triple-doubles" style="font-weight:800;color:var(--accent2)">Full Triple-Double Watch &rarr;</a></p></section>` : ""}
  ${railSleep ? `<section class="dk-rail-card"><p class="dk-rail-eye">16% to 44% Value Range</p><h2 class="dk-rail-title">Double-Double Sleepers</h2>${railSleep}<p style="margin:10px 0 0;font-size:.75rem"><a href="#sleepers" style="font-weight:800;color:var(--accent2)">All Sleepers &rarr;</a></p></section>` : ""}
</aside>
</div>`;

  const pub = { "@type": "Organization", "@id": ORIGIN + "/#organization", name: "New Dawn Horizon", alternateName: "ND Horizon", url: ORIGIN + "/" };
  const jsonld = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Article", headline: title.replace(/\s*\|.*$/, ""), description: desc, url: ORIGIN + HUB, mainEntityOfPage: ORIGIN + HUB, author: pub, publisher: pub, dateModified: updated, isAccessibleForFree: true },
      { "@type": "FAQPage", mainEntity: faq.map(x => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })) },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Leo", item: ORIGIN + "/" },
          { "@type": "ListItem", position: 2, name: "NBA", item: ORIGIN + "/nba/scoreboard/" },
          { "@type": "ListItem", position: 3, name: "Double-Doubles", item: ORIGIN + HUB }
        ]
      }
    ]
  };

  const shareImg = fs.existsSync(path.join(ROOT, `img/share/nba-props-${dateStr}.jpg`))
    ? `/img/share/nba-props-${dateStr}.jpg`
    : "/img/leo-card.png";

  return `<!DOCTYPE html>
<html lang="en">
<head>
${GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${ORIGIN}${HUB}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="New Dawn Horizon">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${ORIGIN}${HUB}">
<meta property="og:image" content="${ORIGIN}${shareImg}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${ORIGIN}${shareImg}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" href="/favicon.ico" sizes="any"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/props-hub-upgrade.css?v=20270101">
<link rel="stylesheet" href="/css/desk-remake.css?v=20270101">
<style>
.dd-dek{font-size:1.08rem;text-align:center;color:var(--text-dim);margin:6px auto 4px;max-width:600px}
.dd-answer{background:var(--bg-card);border:1px solid var(--border);border-left:4px solid #C9A84C;border-radius:14px;padding:15px 17px;margin:10px 0 14px;box-shadow:var(--shadow-sm)}
.dd-ans-head{display:flex;align-items:center;justify-content:space-between;gap:8px 12px;flex-wrap:wrap;margin-bottom:6px}
.dd-ans-eye{font-size:.7rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#8A6816}
.dd-ans-next{display:inline-flex;align-items:center;font-size:.76rem;font-weight:800;color:#1A2535;background:rgba(201,168,76,.22);border:1px solid rgba(201,168,76,.65);padding:5px 10px;border-radius:999px;text-decoration:none;white-space:nowrap}
.dd-ans-next:hover{background:#C9A84C;color:#141D29}
.dd-answer h2{margin:0 0 8px;font-size:1.22rem;line-height:1.25;color:#1A2535}
.dd-ans-lead{margin:0 0 8px;font-size:.95rem;line-height:1.55;color:var(--text)}
.dd-ans-sub{margin:0 0 10px;font-size:.83rem;line-height:1.5;color:var(--text-dim)}
.dd-ans-facts{display:flex;flex-wrap:wrap;gap:6px 16px;padding-top:9px;border-top:1px solid var(--border);font-size:.78rem;color:var(--text-dim)}
.dd-ans-facts strong{color:#1A2535}
.dd-ans-facts a{color:#1A2535;font-weight:700;text-decoration:underline;text-decoration-color:#C9A84C;text-underline-offset:2px}
.ldr{background:#1A2535;color:#F5F0E8;border-radius:18px;padding:18px 16px 14px;margin:8px 0 16px;border-top:4px solid #C9A84C;box-shadow:var(--shadow-sm)}
.ldr-eye{margin:0 0 10px;color:#C9A84C;font-weight:800;font-size:.74rem;letter-spacing:.12em;text-transform:uppercase}
.ldr-list{list-style:none;margin:0;padding:0}
.ldr-row{display:grid;grid-template-columns:22px 32px 1fr auto;grid-template-rows:auto 6px;align-items:center;column-gap:10px;row-gap:6px;padding:11px 0;border-bottom:1px solid rgba(245,240,232,.10)}
.ldr-row:last-child{border-bottom:0}
.ldr-rank{font-family:Georgia,serif;font-size:1.35rem;color:#C9A84C;font-weight:700;text-align:center}
.ldr-row .dd-logo{width:32px;height:32px;background:#F5F0E8;border-radius:50%;padding:3px;box-sizing:border-box;object-fit:contain}
.ldr-who{display:flex;flex-direction:column;min-width:0}
.ldr-name{font-weight:800;font-size:1.02rem;line-height:1.2}
.ldr-meta{font-size:.78rem;color:rgba(245,240,232,.72);line-height:1.35}
.ldr-num{display:flex;flex-direction:column;align-items:flex-end}
.ldr-pct{font-size:1.45rem;font-weight:800;line-height:1}
.ldr-odds{font-size:.78rem;color:#C9A84C;font-weight:700;margin-top:3px}
.ldr-bar{grid-column:3 / 5;height:6px;border-radius:3px;background:rgba(245,240,232,.12);overflow:hidden}
.ldr-bar span{display:block;height:100%;background:linear-gradient(90deg,#9c7f33,#C9A84C,#E8CF86);border-radius:3px}
.ldr-foot{margin:10px 0 0;font-size:.85rem;text-align:center}.ldr-foot a{color:#C9A84C}
.dd-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:10px}
.dd-card{background:var(--bg-card);border:1px solid var(--border);border-top:3px solid #C9A84C;border-radius:12px;padding:12px 14px}
.dd-card-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
.dd-card-who{display:flex;align-items:center;gap:8px;min-width:0}
.dd-card-name{font-weight:800;font-size:.96rem}
.dd-card-num{text-align:right;white-space:nowrap}
.dd-card-pct{font-weight:900;font-size:1.05rem;color:#8A6816}
.dd-card-line{margin:8px 0 4px;font-size:.84rem;color:var(--text);line-height:1.4}
.dd-card-meta{margin:0;font-size:.78rem;color:var(--text-dim);line-height:1.45}
.dd-table{width:100%;border-collapse:collapse;font-size:.9rem}
.dd-table th,.dd-table td{padding:8px 8px;border-bottom:1px solid var(--border);text-align:left;vertical-align:middle}
.dd-table th{font-size:.7rem;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim);white-space:nowrap}
.dd-table .num{text-align:right;white-space:nowrap}
.dd-table .small{font-size:.75rem;line-height:1.3}
.table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
.dd-sort th button{all:unset;cursor:pointer;text-decoration:underline dotted;text-underline-offset:3px}
.dd-bar{display:block;height:4px;border-radius:2px;background:var(--border);margin-top:5px;min-width:56px;overflow:hidden}
.dd-bar span{display:block;height:100%;background:#C9A84C}
.dd-pl{display:flex;gap:8px;align-items:center}.dd-pl .dd-logo{width:24px;height:24px;flex:none;object-fit:contain}
.dd-pair{gap:4px}.dd-pair .dd-logo{width:18px;height:18px}.dd-pair>span{margin-left:4px}
.dd-dots{display:inline-flex;gap:3px}
.dd-dot{width:22px;height:22px;border-radius:50%;border:1px solid var(--border);display:inline-flex;align-items:center;justify-content:center;font-size:.58rem;font-weight:800;color:#1A2535}
.dd-dot.y{background:#C9A84C;border-color:#C9A84C;color:#1A2535}
.dd-dot.td{background:#1A2535;border-color:#C9A84C;color:#E8CF86}
.dd-inline-cta-row td{padding:10px 0!important;border-bottom:1px solid var(--border)!important;background:transparent!important}
.dd-inline-cta{background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:12px;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
.dd-inline-copy{flex:1 1 260px;min-width:0}
.dd-inline-eye{font-size:.66rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#E4C878;margin-bottom:3px}
.dd-inline-title{font-family:'EB Garamond',Georgia,serif;font-size:1.22rem;font-weight:600;color:#fff;line-height:1.2;margin-bottom:4px}
.dd-inline-sub{margin:0;font-size:.8rem;line-height:1.45;color:rgba(245,240,232,.84)}
.dd-inline-right{flex:1 1 300px;min-width:0}
.dd-inline-form{display:flex;gap:8px;flex-wrap:wrap}
.dd-inline-form input[type="email"]{flex:1 1 180px;min-width:0;min-height:44px;border:0;border-radius:9px;padding:10px 12px;background:#fff;color:#1A2535;font-size:.9rem;box-sizing:border-box}
.dd-inline-form button[type="submit"]{background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:10px 16px;min-height:44px;font-weight:900;font-size:.86rem;cursor:pointer;white-space:nowrap}
.dd-inline-form .signup-terms{color:rgba(245,240,232,.72)!important}
.dd-inline-form .signup-terms a{color:#E4C878!important}
.dd-inline-trial{margin-top:7px;font-size:.74rem;line-height:1.4;color:rgba(245,240,232,.82)}
.dd-inline-trial a{color:#E4C878;font-weight:800;text-decoration:none}
.dd-next{margin:22px 0;text-align:center}
.dd-cta{display:inline-block;background:#1A2535;color:#F5F0E8!important;font-weight:700;padding:12px 18px;border-radius:999px;text-decoration:none!important;box-shadow:0 0 0 2px #C9A84C inset}
.dd-more ul{padding-left:18px;line-height:1.8}
.dim{color:var(--text-dim)}
.key{padding-left:18px;line-height:1.6}
@media (max-width:560px){.dd-table .hide-sm{display:none}.dd-table{font-size:.85rem}.dd-sort th,.dd-sort td{padding:7px 5px}.dd-sort th{white-space:normal}.dd-answer{padding:13px 14px}.dd-answer h2{font-size:1.1rem}.dd-ans-next{white-space:normal}.dd-inline-cta{padding:13px 12px}.dd-inline-form input[type="email"],.dd-inline-form button[type="submit"]{width:100%;flex:1 1 100%}}
</style>
<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>
</head>
<body>
${staticNav("nba")}
<main class="dd-main dk-shell">
${body}
<div class="notice warn" style="margin-top:28px">For entertainment and informational purposes. Leo's double-double and triple-double probabilities are projections only, not betting advice, and no model can promise outcomes. 21+. If gambling stops being fun, call 1-800-MY-RESET (1-800-697-3738).</div>
</main>
${staticFooter()}<script src="/js/app.js"></script><script>renderNav("${HUB}"); renderFooter();</script>
</body>
</html>
`;
}

function main() {
  const argDate = process.argv[2] && /^\d{4}-\d{2}-\d{2}$/.test(process.argv[2]) ? process.argv[2] : null;
  const slate = loadSlate(argDate);
  if (!slate) {
    console.log("NBA double-doubles page: no props slate found.");
    return;
  }
  const html = buildHtml(slate);
  const outDir = path.join(ROOT, "nba/double-doubles");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "index.html"), html, "utf8");
  const gameMap = new Map((slate.games || []).map(g => [String(g.game_id), g]));
  const scored = (slate.players || []).map(p => scorePlayer(p, gameMap)).filter(Boolean);
  const top3 = selectTopDoubleDoubles(scored, 3);
  console.log(`NBA double-doubles (${slate.date}): ${scored.length} players across ${(slate.games || []).length} games -> ${HUB}`);
  console.log("  Top 3:", top3.map(p => `${p.player} ${pct(p.dd_prob)} (${p.dd_odds})`).join(", "));
}

if (require.main === module) main();
module.exports = { normCdf, probAtLeast10, fairOdds, scorePlayer, selectTopDoubleDoubles, selectTripleDoubles, selectSleepers, loadSlate, buildHtml };
