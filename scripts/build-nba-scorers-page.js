#!/usr/bin/env node
/**
 * NBA 20+ & 30+ Point Scorers Tonight: /nba/20-point-scorers/
 * High-intent daily binary NBA prop hub (twin to /nba/double-doubles/ and /nfl/anytime-touchdowns/):
 *   - Built purely from Leo's pre-tip PTS projections & empirical SDs in data/nba/props-<date>.json
 *   - Zero sportsbook lines or odds used as model inputs
 *   - Projections only (information only, not graded official calls)
 *   - 2-Column Sports Desk with Top-3 Spotlight Cards, above-the-fold AI Direct Answer,
 *     FAQPage JSON-LD, 30+ Point Watch, 20+ Point Sleepers, sortable Top 25 table with
 *     sort-pinned inline Free Card & 7-day trial CTA, and sticky right Edge Rail.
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
const HUB = "/nba/20-point-scorers/";
const NOW = Number(process.env.SCORERS_NOW_MS) || Date.now();
const todayET = new Date(NOW).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

const readJson = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return null; } };
const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pct = p => `${Math.round(Math.max(0, Math.min(1, p)) * 100)}%`;
const r1 = x => (Math.round(Number(x || 0) * 10) / 10).toFixed(1);

function normCdf(z) {
  if (z < -8) return 0;
  if (z > 8) return 1;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * y);
}

function probAtLeast(proj, sd, threshold) {
  const mu = Number(proj);
  if (!Number.isFinite(mu) || mu <= 0) return 0;
  const sigma = Number.isFinite(Number(sd)) && Number(sd) > 1.0 ? Number(sd) : Math.max(4.5, mu * 0.33);
  const p = 1 - normCdf(((threshold - 0.5) - mu) / sigma);
  return Math.max(0.001, Math.min(0.99, p));
}

function fairOdds(p) {
  if (!(p > 0.002 && p < 0.998)) return "";
  const v = p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p;
  const r = Math.round(v / 5) * 5;
  return r > 0 ? `+${r}` : String(r);
}

function scorePlayer(p, gameMap) {
  const m = p.markets || {};
  const ptsObj = m.pts || {};
  const pts = Number(ptsObj.proj || 0);
  if (!(pts > 0)) return null;

  const p20 = probAtLeast(pts, ptsObj.sd, 20);
  const p25 = probAtLeast(pts, ptsObj.sd, 25);
  const p30 = probAtLeast(pts, ptsObj.sd, 30);

  const rawLog = Array.isArray(p.log) ? p.log.filter(r => Array.isArray(r) && Number(r[2] || 0) > 0) : [];
  let hit20 = 0, hit30 = 0;
  const parsedLog = rawLog.map(r => {
    const lp = Number(r[3] || 0);
    if (lp >= 20) hit20++;
    if (lp >= 30) hit30++;
    return { date: String(r[0] || ""), opp: String(r[1] || ""), pts: lp, h20: lp >= 20, h30: lp >= 30 };
  });
  const last5 = parsedLog.slice(-5).reverse();

  const g = gameMap.get(String(p.game_id || "")) || null;
  const status = String(p.status || "").trim();
  const isHealthy = !/^(out|doubtful|questionable|day-to-day|dtd|ir|injured|inactive|suspended)/i.test(status);
  const stepUp = (Number(p.team_absent_min || 0) >= 30) && (p.out_scorer || p.out_creator);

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
    step_up: stepUp,
    pts,
    p20, p25, p30,
    odds20: fairOdds(p20),
    odds25: fairOdds(p25),
    odds30: fairOdds(p30),
    hit20, hit30,
    games_logged: parsedLog.length,
    last5
  };
}

function loadSlate(targetDate) {
  if (targetDate) {
    const doc = readJson(path.join(NBA_DIR, `props-${targetDate}.json`));
    if (doc && Array.isArray(doc.players) && doc.players.length) return doc;
  }
  const files = fs.readdirSync(NBA_DIR)
    .filter(f => /^props-\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort()
    .reverse();
  const todayFile = `props-${todayET}.json`;
  if (files.includes(todayFile)) {
    const doc = readJson(path.join(NBA_DIR, todayFile));
    if (doc && Array.isArray(doc.players) && doc.players.length) return doc;
  }
  const upcoming = files.filter(f => f.slice(6, 16) >= todayET).reverse();
  for (const f of [...upcoming, ...files]) {
    const doc = readJson(path.join(NBA_DIR, f));
    if (doc && Array.isArray(doc.players) && doc.players.length) return doc;
  }
  return null;
}

const fmtDateLong = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" });
const fmtDateShort = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const fmtTip = iso => iso ? new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) + " ET" : "";
const LOGO = t => `<img class="dd-logo" src="https://a.espncdn.com/i/teamlogos/nba/500/${encodeURIComponent(String(t || "").toLowerCase())}.png" alt="" width="28" height="28">`;
const BAR = p => `<span class="dd-bar"><span style="width:${Math.round(Math.min(1, p) * 100)}%"></span></span>`;

let PLAYER_PAGES = null;
function playerLinkHtml(name) {
  if (!PLAYER_PAGES) {
    PLAYER_PAGES = new Set();
    const dir = path.join(ROOT, "nba/players");
    if (fs.existsSync(dir)) {
      for (const e of fs.readdirSync(dir)) {
        if (fs.existsSync(path.join(dir, e, "index.html"))) PLAYER_PAGES.add(e);
      }
    }
  }
  const slug = String(name || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return PLAYER_PAGES.has(slug)
    ? `<a href="/nba/players/${slug}/" style="color:inherit;text-decoration:underline;text-decoration-color:rgba(201,168,76,.65);text-underline-offset:2px">${esc(name)}</a>`
    : esc(name);
}

function matchupText(p) {
  return `${p.home ? "vs" : "at"} ${NBA.nick(p.opp)}`;
}

function scoutHook(p) {
  const parts = [`Proj ${r1(p.pts)} PTS (${r1(p.minutes)} min)`];
  if (p.games_logged) {
    const l5hits = p.last5.filter(x => x.h20).length;
    parts.push(`${p.hit20} of ${p.games_logged} games with 20+ (${l5hits} of last ${p.last5.length})`);
  }
  if (p.step_up) parts.push(`step-up usage (${Math.round(p.team_absent_min)} team min out)`);
  else if (p.b2b) parts.push("on a back-to-back");
  return parts.join(" · ");
}

function last5Dots(p) {
  if (!p.last5.length) return '<span class="dim small">no log</span>';
  return `<span class="dd-dots">${p.last5.map(x => {
    const cls = x.h30 ? "td" : x.h20 ? "y" : "";
    return `<span class="dd-dot ${cls}" title="${esc(x.date)} vs ${esc(x.opp)}: ${x.pts} pts">${x.pts}</span>`;
  }).join("")}</span>`;
}

const selectTop20 = (players, n = 6) =>
  players.filter(p => p.is_healthy).sort((a, b) => (b.p20 - a.p20) || (b.pts - a.pts)).slice(0, n);

const selectTop30 = (players, n = 6) =>
  players.filter(p => p.is_healthy && p.p30 >= 0.08).sort((a, b) => (b.p30 - a.p30) || (b.pts - a.pts)).slice(0, n);

const selectSleepers = (players, n = 6) =>
  players.filter(p => p.is_healthy && p.minutes >= 22 && p.p20 >= 0.25 && p.p20 <= 0.52)
    .sort((a, b) => ((b.step_up ? 1 : 0) - (a.step_up ? 1 : 0)) || (b.p20 - a.p20))
    .slice(0, n);

function buildHtml(slate) {
  const dateStr = slate.date || todayET;
  const games = Array.isArray(slate.games) ? slate.games : [];
  const gameMap = new Map(games.map(g => [String(g.game_id), g]));
  const players = (slate.players || []).map(p => scorePlayer(p, gameMap)).filter(Boolean);
  const best = selectTop20(players, 6);
  const top30 = selectTop30(players, 6);
  const sleepers = selectSleepers(players, 6);
  const top25 = players.filter(p => p.is_healthy).sort((a, b) => (b.p20 - a.p20) || (b.pts - a.pts)).slice(0, 25);

  const dLong = fmtDateLong(dateStr);
  const dShort = fmtDateShort(dateStr);
  const updated = new Date(NOW).toISOString();

  const title = `NBA 20+ Point Scorers Predictions Tonight (${dShort}): Leo's Odds | Leo by ND Horizon`;
  const desc = `NBA 20+ and 30+ point scorer probabilities for ${dShort}: ${best.slice(0, 3).map(p => `${p.player} ${pct(p.p20)}`).join(", ")}. Pre-tip scoring projections, last-five logs, and value sleepers with no book odds used.`;

  const faq = [
    {
      q: "Who is most likely to score 20+ points in the NBA tonight?",
      a: `On ${dShort} (${games.length} games), ${best.slice(0, 3).map(p => `${p.player} (${NBA.nick(p.team)}, ${pct(p.p20)}, fair ${p.odds20}, proj ${r1(p.pts)} PTS)`).join(", ")} lead tonight's 20+ point scorer board.${sleepers[0] ? ` Value sleeper to watch: ${sleepers[0].player} (${NBA.nick(sleepers[0].team)}, ${pct(sleepers[0].p20)}).` : ""}`
    },
    {
      q: "Who has the best chance to score 30+ points in the NBA tonight?",
      a: top30[0]
        ? `On ${dShort}, ${top30[0].player} (${NBA.nick(top30[0].team)}) leads the 30+ point board at ${pct(top30[0].p30)} (fair ${top30[0].odds30}), projected for ${r1(top30[0].pts)} points.`
        : "30+ point scorer odds post daily once the NBA slate and injury reports are out."
    },
    {
      q: "How does Leo calculate 20+ and 30+ point probabilities?",
      a: "Each probability comes from Leo's pre-tip points projection and that player's game-to-game scoring variance, adjusted for confirmed starters, minutes trends, rest, and injured teammates. Sportsbook odds are never used as model inputs."
    },
    {
      q: "When does this page update?",
      a: "It rebuilds before every NBA slate and updates through game day as injury reports and starting lineups are confirmed."
    }
  ];

  const top3Spot = best.slice(0, 3).map((p, i) => `<article class="dk-spot${i === 0 ? " lead" : ""}">
<div class="dk-spot-top"><span class="dk-spot-rank">#${i + 1} 20+ Point Shot</span></div>
<div class="dk-spot-who">${LOGO(p.team)}<div><div class="dk-spot-name">${playerLinkHtml(p.player)}</div><div class="dk-spot-meta">${esc(NBA.nick(p.team))} ${esc(matchupText(p))}</div></div></div>
<div class="dk-spot-num"><span class="dk-spot-pct">${pct(p.p20)}</span><span class="dk-spot-odds">Fair ${esc(p.odds20)}</span></div>
<div class="dk-spot-foot">Proj <strong>${r1(p.pts)} PTS</strong> &middot; 30+ chance ${pct(p.p30)}</div>
</article>`).join("\n");

  const leadSentence = best.length >= 3
    ? `${esc(best[0].player)} (${pct(best[0].p20)}, fair ${esc(best[0].odds20)}), ${esc(best[1].player)} (${pct(best[1].p20)}, fair ${esc(best[1].odds20)}), and ${esc(best[2].player)} (${pct(best[2].p20)}, fair ${esc(best[2].odds20)}) lead tonight's ${games.length}-game slate for 20+ points.${top30[0] ? ` Top 30+ point shot: ${esc(top30[0].player)} (${pct(top30[0].p30)}, fair ${esc(top30[0].odds30)}).` : ""}${sleepers[0] ? ` Sleeper: ${esc(sleepers[0].player)} (${pct(sleepers[0].p20)}).` : ""}`
    : "Tonight's 20+ point scorer probabilities update as starting lineups post.";

  const directAnswer = `<section class="dd-answer" id="direct-answer" aria-label="NBA 20+ point leaders for ${esc(dShort)}">
<div class="dd-ans-head">
<span class="dd-ans-eye">NBA Slate &middot; ${esc(dShort)}</span>
<a class="dd-ans-next" href="/nba/tools/player-props/">Full PTS / REB / AST Props &rarr;</a>
</div>
<h2>NBA 20+ Point Scorer Leaders (${esc(dShort)})</h2>
<p class="dd-ans-lead">${leadSentence}</p>
<div class="dd-ans-facts">
<span>${games.length} games, ${players.length} players</span>
<span><a href="#top25">Full Top 25 table</a> &middot; <a href="#free-card">Free pre-tip email</a></span>
</div>
</section>`;

  const ldrRows = best.map((p, i) => `<li class="ldr-row">
<span class="ldr-rank">${i + 1}</span>${LOGO(p.team)}
<span class="ldr-who"><span class="ldr-name">${playerLinkHtml(p.player)}</span><span class="ldr-meta">${esc(NBA.nick(p.team))} ${esc(matchupText(p))}${p.tip_utc ? ` · ${esc(fmtTip(p.tip_utc))}` : ""}</span><span class="ldr-meta" style="color:#E8CF86;margin-top:2px">${esc(scoutHook(p))}</span></span>
<span class="ldr-num"><span class="ldr-pct">${pct(p.p20)}</span><span class="ldr-odds">${esc(p.odds20)}</span></span>
<span class="ldr-bar"><span style="width:${Math.round(p.p20 * 100)}%"></span></span>
</li>`).join("\n");

  const inlineCtaRow = `<tr class="dd-inline-cta-row" data-no-sort="1"><td colspan="6"><div class="dd-inline-cta">
<div class="dd-inline-copy">
<div class="dd-inline-eye">Free Pre-Tip Card &middot; Zero Spam &middot; 1-Click Unsubscribe</div>
<div class="dd-inline-title">Get tonight's NBA scoring &amp; prop card before tip</div>
<p class="dd-inline-sub">Points, rebounds, assists, injury step-ups, and referee splits in one free email.</p>
</div>
<div class="dd-inline-right">
<form class="lydia-signup-form dd-inline-form" data-list="free-preview" data-slot="scorers-inline" data-thanks="You are on the list. Tonight's free NBA card arrives before tip.">
<input type="email" name="email" required placeholder="Enter your email" aria-label="Email address for free NBA card">
<input type="hidden" name="bot-field">
<button type="submit">Send Free Card &rarr;</button>
</form>
<div class="dd-inline-trial">Want the live Lab board and nightly sheets? <a href="/membership/#join" data-leo-trial-cta="nba_scorers_inline">Start 7-day free trial ($10/week or $50/month after) &rarr;</a></div>
</div>
</div></td></tr>`;

  const rowList = [];
  top25.forEach((p, i) => {
    rowList.push(`<tr data-rank="${i}" data-p20="${p.p20.toFixed(4)}" data-p30="${p.p30.toFixed(4)}" data-pts="${p.pts.toFixed(2)}">
<td class="num dim">${i + 1}</td>
<td><span class="dd-pl">${LOGO(p.team)}<span><strong>${playerLinkHtml(p.player)}</strong><div class="dim small">${esc(NBA.nick(p.team))} ${esc(matchupText(p))} · ${r1(p.minutes)} min</div></span></span></td>
<td class="num"><strong>${pct(p.p20)}</strong> <span class="dim small">${esc(p.odds20)}</span>${BAR(p.p20)}</td>
<td class="num hide-sm"><strong>${pct(p.p30)}</strong> <span class="dim small">${esc(p.odds30)}</span></td>
<td class="num"><strong>${r1(p.pts)}</strong><div class="dim small">25+ ${pct(p.p25)}</div></td>
<td class="hide-sm">${last5Dots(p)}</td>
</tr>`);
    if (i === 4 && top25.length > 5) rowList.push(inlineCtaRow);
  });
  if (top25.length <= 5) rowList.push(inlineCtaRow);

  const rail30 = top30.slice(0, 4).map(p => `<div class="dk-mini-row"><div class="dk-mini-who"><b>${esc(p.player)}</b><span>${esc(NBA.nick(p.team))} ${esc(matchupText(p))}</span></div><div class="dk-mini-val"><b>${pct(p.p30)}</b><span>Fair ${esc(p.odds30)}</span></div></div>`).join("");
  const railSleep = sleepers.slice(0, 4).map(p => `<div class="dk-mini-row"><div class="dk-mini-who"><b>${esc(p.player)}</b><span>${esc(NBA.nick(p.team))} ${esc(matchupText(p))}</span></div><div class="dk-mini-val"><b>${pct(p.p20)}</b><span>Fair ${esc(p.odds20)}</span></div></div>`).join("");

  const pub = { "@type": "Organization", "@id": ORIGIN + "/#organization", name: "New Dawn Horizon", alternateName: "ND Horizon", url: ORIGIN + "/" };
  const jsonld = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Article", headline: title.replace(/\s*\|.*$/, ""), description: desc, url: ORIGIN + HUB, mainEntityOfPage: ORIGIN + HUB, author: pub, publisher: pub, dateModified: updated, isAccessibleForFree: true },
      { "@type": "FAQPage", mainEntity: faq.map(x => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })) },
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "Leo", item: ORIGIN + "/" },
        { "@type": "ListItem", position: 2, name: "NBA", item: ORIGIN + "/nba/scoreboard/" },
        { "@type": "ListItem", position: 3, name: "20+ Point Scorers", item: ORIGIN + HUB }
      ] }
    ]
  };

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
<meta property="og:image" content="${ORIGIN}/img/leo-card.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" href="/favicon.ico" sizes="any"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/props-hub-upgrade.css?v=20270101">
<link rel="stylesheet" href="/css/desk-remake.css?v=20270101">
<style>
.dd-answer{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:12px 16px;margin:0}
.dd-ans-head{display:flex;align-items:center;justify-content:space-between;gap:8px 12px;flex-wrap:wrap;margin-bottom:6px}
.dd-ans-eye{font-size:.7rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--gold-deep)}
.dd-ans-next{display:inline-flex;align-items:center;font-size:.76rem;font-weight:800;color:#1A2535;background:rgba(201,168,76,.22);border:1px solid rgba(201,168,76,.65);padding:5px 10px;border-radius:999px;text-decoration:none;white-space:nowrap}
.dd-answer h2{margin:0 0 6px;font-size:1.22rem;line-height:1.25;color:#1A2535}
.dd-ans-lead{margin:0 0 8px;font-size:.94rem;line-height:1.52;color:var(--text)}
.dd-ans-facts{display:flex;flex-wrap:wrap;gap:6px 16px;padding-top:8px;border-top:1px solid var(--border);font-size:.78rem;color:var(--text-dim)}
.dd-ans-facts a{color:#1A2535;font-weight:700;text-decoration:underline;text-decoration-color:#C9A84C;text-underline-offset:2px}
.ldr-list{list-style:none;margin:0;padding:0}
.ldr-row{display:grid;grid-template-columns:22px 32px 1fr auto;grid-template-rows:auto 6px;align-items:start;column-gap:10px;row-gap:6px;padding:10px 0;border-bottom:1px solid var(--border)}
.ldr-row:last-child{border-bottom:0}
.ldr-rank{font-family:Georgia,serif;font-size:1.3rem;font-weight:700;text-align:center}
.ldr-row .dd-logo{width:30px;height:30px;border-radius:50%;padding:3px;box-sizing:border-box;object-fit:contain}
.ldr-who{display:flex;flex-direction:column;min-width:0}
.ldr-name{font-weight:800;font-size:1rem;line-height:1.2}
.ldr-meta{font-size:.78rem;line-height:1.35}
.ldr-num{display:flex;flex-direction:column;align-items:flex-end}
.ldr-pct{font-size:1.38rem;font-weight:800;line-height:1}
.ldr-odds{font-size:.76rem;font-weight:700;margin-top:3px}
.ldr-bar{grid-column:3 / 5;height:6px;border-radius:3px;overflow:hidden}
.ldr-bar span{display:block;height:100%;background:linear-gradient(90deg,#9c7f33,#C9A84C,#E8CF86);border-radius:3px}
.dd-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px}
.dd-card{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:12px 14px}
.dd-card-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
.dd-card-who{display:flex;align-items:center;gap:8px;min-width:0}
.dd-card-name{font-weight:800;font-size:.94rem}
.dd-card-num{text-align:right;white-space:nowrap}
.dd-card-pct{font-weight:900;font-size:1.05rem;color:var(--gold-deep)}
.dd-card-line{margin:8px 0 4px;font-size:.83rem;color:var(--text)}
.dd-card-meta{margin:0;font-size:.76rem;color:var(--text-dim)}
.dd-table{width:100%;border-collapse:collapse;font-size:.88rem}
.dd-table th,.dd-table td{padding:8px;border-bottom:1px solid var(--border);text-align:left;vertical-align:middle}
.dd-table th{font-size:.68rem;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim);white-space:nowrap}
.dd-table .num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.dd-table .small{font-size:.74rem}
.table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
.dd-sort th button{all:unset;cursor:pointer;text-decoration:underline dotted;text-underline-offset:3px}
.dd-bar{display:block;height:4px;border-radius:2px;background:var(--border);margin-top:5px;min-width:54px;overflow:hidden}
.dd-bar span{display:block;height:100%;background:#C9A84C}
.dd-pl{display:flex;gap:8px;align-items:center}.dd-pl .dd-logo{width:24px;height:24px;flex:none;object-fit:contain}
.dd-dots{display:inline-flex;gap:3px}
.dd-dot{width:22px;height:22px;border-radius:50%;border:1px solid var(--border);display:inline-flex;align-items:center;justify-content:center;font-size:.6rem;font-weight:800;color:#1A2535}
.dd-dot.y{background:#C9A84C;border-color:#C9A84C;color:#1A2535}
.dd-dot.td{background:#1A2535;border-color:#C9A84C;color:#E8CF86}
.dd-inline-cta-row td{padding:10px 0!important;border-bottom:1px solid var(--border)!important;background:transparent!important}
.dd-inline-cta{background:#1A2535;color:#F5F0E8;border-radius:12px;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;position:relative;overflow:hidden}
.dd-inline-cta::before{content:"";position:absolute;top:0;left:0;right:0;height:3px;background:#C9A84C}
.dd-inline-copy{flex:1 1 240px;min-width:0}
.dd-inline-eye{font-size:.65rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#E4C878;margin-bottom:3px}
.dd-inline-title{font-family:'EB Garamond',Georgia,serif;font-size:1.22rem;font-weight:600;color:#fff;margin-bottom:4px}
.dd-inline-sub{margin:0;font-size:.8rem;color:rgba(245,240,232,.84)}
.dd-inline-right{flex:1 1 280px;min-width:0}
.dd-inline-form{display:flex;gap:8px;flex-wrap:wrap}
.dd-inline-form input[type="email"]{flex:1 1 170px;min-width:0;min-height:42px;border:0;border-radius:9px;padding:9px 12px;background:#fff;color:#1A2535;font-size:.9rem;box-sizing:border-box}
.dd-inline-form button[type="submit"]{background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:9px 15px;min-height:42px;font-weight:900;font-size:.84rem;cursor:pointer;white-space:nowrap}
.dd-inline-trial{margin-top:6px;font-size:.73rem;color:rgba(245,240,232,.84)}
.dd-inline-trial a{color:#E4C878;font-weight:800;text-decoration:none}
@media (max-width:560px){.dd-table .hide-sm{display:none}}
</style>
<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>
</head>
<body>
${staticNav("nba")}
<main class="dd-main dk-shell">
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
    <p class="eyebrow"><a href="/nba/scoreboard/">NBA</a> &middot; 20+ &amp; 30+ Point Scorers Desk</p>
    <h1>NBA 20+ point scorer predictions tonight, ${esc(dLong)}</h1>
    <p class="dk-sub">Tonight&rsquo;s 20+, 25+, and 30+ point probabilities, fair odds, and last-five scoring logs for ${esc(dShort)}. By <a href="/methodology/">Leo</a>, New Dawn Horizon &middot; Updated ${esc(new Date(NOW).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))} ET.</p>
  </div>
</header>
<div class="dk-grid">
<div class="dk-main">
  <section class="dk-spot-grid" aria-label="Tonight's top 3 20+ point scorer shots">${top3Spot}</section>
  ${directAnswer}
  <section class="ldr" id="leaders">
    <p class="ldr-eye">${esc(dShort)} &middot; Leo&rsquo;s top 20+ point chances</p>
    <ol class="ldr-list">${ldrRows}</ol>
  </section>
  <div id="free-card" data-leo-top-signup="1">${SIGNUP.box("night")}</div>
  ${top30.length ? `<section id="thirty-plus"><h2 style="margin:0 0 4px">NBA 30+ Point Scorers Watch (${esc(dShort)})</h2><p class="dim small" style="margin:0 0 12px">Players with the highest probability of dropping 30+ points tonight.</p><div class="dd-grid">${top30.map(p => `<article class="dd-card"><div class="dd-card-top"><div class="dd-card-who">${LOGO(p.team)}<div><div class="dd-card-name">${playerLinkHtml(p.player)}</div><div class="dim small">${esc(NBA.nick(p.team))} ${esc(matchupText(p))}</div></div></div><div class="dd-card-num"><div class="dd-card-pct">${pct(p.p30)}</div><div class="dim small">Fair ${esc(p.odds30)}</div></div></div><p class="dd-card-line">Proj <strong>${r1(p.pts)} PTS</strong> &middot; 20+ chance ${pct(p.p20)}</p><p class="dd-card-meta">${p.games_logged ? `${p.hit30} games with 30+ in ${p.games_logged} played` : "Pre-tip scoring model"}</p></article>`).join("\n")}</div></section>` : ""}
  ${sleepers.length ? `<section id="sleepers"><h2 style="margin:0 0 4px">20+ Point Value Sleepers (${esc(dShort)})</h2><p class="dim small" style="margin:0 0 12px">Healthy players in the 25% to 52% range, with injury step-up usage listed first.</p><div class="dd-grid">${sleepers.map(p => `<article class="dd-card"><div class="dd-card-top"><div class="dd-card-who">${LOGO(p.team)}<div><div class="dd-card-name">${playerLinkHtml(p.player)}</div><div class="dim small">${esc(NBA.nick(p.team))} ${esc(matchupText(p))}</div></div></div><div class="dd-card-num"><div class="dd-card-pct">${pct(p.p20)}</div><div class="dim small">Fair ${esc(p.odds20)}</div></div></div><p class="dd-card-line">Proj <strong>${r1(p.pts)} PTS</strong> (${r1(p.minutes)} min)</p><p class="dd-card-meta">${esc(scoutHook(p))}</p></article>`).join("\n")}</div></section>` : ""}
  <section id="top25">
    <h2>Top 25 NBA 20+ point scorer chances (${esc(dShort)})</h2>
    <p class="dim small">Healthy players on tonight&rsquo;s slate, highest 20+ point chance first. Tap a column heading to sort.</p>
    <div class="table-wrap"><table class="dd-table dd-sort">
      <thead><tr><th class="num"><button type="button" data-sort="rank">#</button></th><th>Player &amp; game</th><th class="num"><button type="button" data-sort="p20">20+ chance</button></th><th class="num hide-sm"><button type="button" data-sort="p30">30+ chance</button></th><th class="num"><button type="button" data-sort="pts">Proj PTS</button></th><th class="hide-sm">Last 5 PTS</th></tr></thead>
      <tbody>${rowList.join("\n")}</tbody>
    </table></div>
    <script>(function(){var t=document.currentScript.previousElementSibling.querySelector("table");if(!t)return;var b=t.tBodies[0],dir={};t.querySelectorAll("button[data-sort]").forEach(function(btn){btn.addEventListener("click",function(){var k=btn.getAttribute("data-sort"),asc=k==="rank"?true:!!dir[k];dir[k]=!asc;var allRows=[].slice.call(b.rows);var cta=allRows.find(function(r){return r.getAttribute("data-no-sort")==="1";});var rows=allRows.filter(function(r){return r.getAttribute("data-no-sort")!=="1";});rows.sort(function(x,y){var a=+x.getAttribute("data-"+k),c=+y.getAttribute("data-"+k);return asc?a-c:c-a});rows.forEach(function(r,idx){b.appendChild(r);if(cta&&idx===4)b.appendChild(cta);});if(cta&&rows.length<=5)b.appendChild(cta);});});})();</script>
  </section>
  ${SEO.faqHtml(faq, `Questions about NBA 20+ point scorers (${dShort})`)}
  <div class="notice warn" style="margin-top:20px">For entertainment and informational purposes. Leo&rsquo;s 20+ and 30+ point probabilities are projections only, not betting advice, and no model can promise outcomes. 21+. If gambling stops being fun, call 1-800-MY-RESET (1-800-697-3738).</div>
</div>
<aside class="dk-rail" aria-label="30+ point watch and Leo Membership">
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
  ${rail30 ? `<section class="dk-rail-card"><p class="dk-rail-eye">High-Ceiling Scoring</p><h2 class="dk-rail-title">30+ Point Watch</h2>${rail30}<p style="margin:10px 0 0;font-size:.75rem"><a href="#thirty-plus" style="font-weight:800;color:var(--accent2)">Full 30+ Point Watch &rarr;</a></p></section>` : ""}
  ${railSleep ? `<section class="dk-rail-card"><p class="dk-rail-eye">25% to 52% Value Range</p><h2 class="dk-rail-title">20+ Point Sleepers</h2>${railSleep}<p style="margin:10px 0 0;font-size:.75rem"><a href="#sleepers" style="font-weight:800;color:var(--accent2)">All Sleepers &rarr;</a></p></section>` : ""}
  <section class="dk-rail-card">
    <p class="dk-rail-eye">NBA Prop Desks</p>
    <h2 class="dk-rail-title">More Tonight&rsquo;s Boards</h2>
    <div class="dk-mini-row"><div class="dk-mini-who"><b><a href="/nba/double-doubles/" style="color:inherit;text-decoration:none">Double-Doubles &amp; TDs &rarr;</a></b><span>Binary DD/TD probabilities</span></div></div>
    <div class="dk-mini-row"><div class="dk-mini-who"><b><a href="/nba/tools/player-props/" style="color:inherit;text-decoration:none">Player Props Workbench &rarr;</a></b><span>PTS, REB, AST &amp; PRA vs. line</span></div></div>
    <div class="dk-mini-row"><div class="dk-mini-who"><b><a href="/nba/previews/" style="color:inherit;text-decoration:none">NBA Picks Desk &rarr;</a></b><span>Leo spread vs. market line</span></div></div>
  </section>
</aside>
</div>
</main>
${staticFooter()}<script src="/js/app.js"></script><script>renderNav("${HUB}"); renderFooter();</script>
</body>
</html>
`;
}

function main() {
  const argDate = process.argv[2] && /^\d{4}-\d{2}-\d{2}$/.test(process.argv[2]) ? process.argv[2] : null;
  const slate = loadSlate(argDate);
  if (!slate) { console.log("NBA 20+ point scorers page: no props slate found."); return; }
  const html = buildHtml(slate);
  const outDir = path.join(ROOT, "nba/20-point-scorers");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "index.html"), html, "utf8");
  const gameMap = new Map((slate.games || []).map(g => [String(g.game_id), g]));
  const scored = (slate.players || []).map(p => scorePlayer(p, gameMap)).filter(Boolean);
  const top3 = selectTop20(scored, 3);
  console.log(`NBA 20+ point scorers (${slate.date}): ${scored.length} players across ${(slate.games || []).length} games -> ${HUB}`);
  console.log("  Top 3:", top3.map(p => `${p.player} ${pct(p.p20)} (${p.odds20})`).join(", "));
}

if (require.main === module) main();
module.exports = { normCdf, probAtLeast, fairOdds, scorePlayer, selectTop20, selectTop30, selectSleepers, loadSlate, buildHtml };
