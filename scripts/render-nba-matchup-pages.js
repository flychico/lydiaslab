#!/usr/bin/env node
/**
 * One permanent page per NBA game: /nba/<away>-vs-<home>-prediction-odds-<date>/ (team nicknames from
 * 2026-11-07, abbreviations before; scripts/lib/nba-urls.js)
 *
 *   node scripts/render-nba-matchup-pages.js [YYYY-MM-DD ...]   default: today, New York
 *
 * Reads data/nba/picks-<date>.json (Leo's read, the DraftKings line, what
 * moved Leo's number, form, key players, the injury list as of the read) and
 * data/nba/results.json (the final and how Leo was graded, once graded).
 * Re-run after grading to add the final.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DIR = path.join(ROOT, "data", "nba");
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const DATES = process.argv.slice(2).filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a));
if (!DATES.length) DATES.push(today());

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sgn = v => v == null ? "&mdash;" : v === 0 ? "PK" : (v > 0 ? "+" : "") + v;
const pct = p => p == null ? "&mdash;" : Math.round(p * 100) + "%";
const am = v => v == null ? "&mdash;" : (v > 0 ? "+" : "") + v;
const nick = name => String(name || "").split(" ").slice(-1)[0].replace("Blazers", "Trail Blazers");
const logo = t => "https://a.espncdn.com/i/teamlogos/nba/500/" + String(t).toLowerCase() + ".png";
const URLS = require("./lib/nba-urls");
const { staticNav, staticFooter } = require("./lib/static-chrome");
const COPY = require("./lib/nba-game-copy");
const RC = require("./lib/nba-read-change");   // the read moved after the card email (Lynold, 2026-11-17)   // unique opening and What happened (HO-0069 part B)
const SCHED = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "nba", "schedule.json"), "utf8")); } catch (e) { return null; } })();
const HOW = "/nba/how-leo-works/";   // the explainers every page used to repeat   // one address helper for page, nightly page, email, picks data (SEO-09, DEC-20261107-30)
const slug = g => URLS.gameSlug(g);
const longDate = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const tip = iso => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
const statusTxt = s => s === "day-to-day" ? "Day to day" : s ? s[0].toUpperCase() + s.slice(1) : "";

/** Published read rule (Lynold, 2026-11-24): the card keeps the read that went out; a later read is shown, not graded. */
function latestNote(g) {
  const L = g.latest; if (!L || !g.leo || L.p_home == null || g.leo.p_home == null) return "";
  const nm = ab => URLS.nick(ab, ab === g.home ? g.home_name : g.away_name);
  const side = p => p >= 0.5 ? g.home : g.away, pct = p => Math.round(Math.max(p, 1 - p) * 100);
  const flip = side(L.p_home) !== side(g.leo.p_home);
  if (!flip && Math.abs(L.p_home - g.leo.p_home) < 0.03) return "";
  const t = iso => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
  return `<p class="moved">Leo&rsquo;s later read (${esc(t(L.captured_at))}) has the ${esc(nm(side(L.p_home)))} at ${pct(L.p_home)}%. Leo is graded on the read it published${g.public_at ? ` (${esc(t(g.public_at))})` : ""}: the ${esc(nm(side(g.leo.p_home)))} at ${pct(g.leo.p_home)}%.</p>`;
}

function results() {
  const f = path.join(DIR, "results.json");
  const out = {};
  if (fs.existsSync(f)) for (const g of JSON.parse(fs.readFileSync(f, "utf8")).games || []) out[g.game_id] = g;
  return out;
}

// Leo's read in plain words (DEC-20261031-10). Same text as the nightly card.
const WHY = require("./lib/nba-why");
const PKS = require("./lib/nba-picks");   // Leo Pick rule (DEC-20261102-30)
const SW = require("./lib/nba-swing");
const EX = require("./lib/nba-page-extras");
const SEO = require("./lib/game-page-seo");
const FOCUS = require("./lib/nba-focus-data");
const SEASON_PICKS = (() => { try { return JSON.parse(fs.readFileSync(path.join(DIR, "results-days.json"), "utf8")).season.picks; } catch (e) { return null; } })();   // stat table, head to head, rest, FAQ (Lynold, 2026-11-24)   // "Depends on <player>" line (HO-0097)
// Player lines for finished games: ESPN's game summary saved at grading
// (data/nba/boxscores/<date>.json, full line), else the season player log
// (data/nba/player-log.json: minutes, points, rebounds, assists).
const PLOG = (() => { try { return JSON.parse(fs.readFileSync(path.join(DIR, "player-log.json"), "utf8")).players; } catch (e) { return []; } })();
const BOXES = {};
function espnBox(date, id) {
  if (!(date in BOXES)) { const f = path.join(DIR, "boxscores", `${date}.json`); BOXES[date] = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")).games : []; }
  return BOXES[date].find(x => x.game_id === String(id)) || null;
}
function lastN(team, name, date, k = 5) {
  const p = PLOG.find(x => x.team === team && x.name === name); if (!p) return null;
  const g = p.log.filter(l => l[0] < date && l[3] != null).slice(-k);
  return g.length ? Math.round(g.reduce((s, l) => s + l[3], 0) / g.length * 10) / 10 : null;
}
function boxBlock(g, res) {
  if (!res) return "";
  const eb = espnBox(g.date, g.game_id), counted = {};
  for (const side of ["home", "away"]) for (const p of ((g.leo.missing || {})[side]) || []) counted[g[side] + "|" + p.name] = p;
  const n = v => { const x = parseFloat(String(v ?? "").replace(/^\+/, "")); return Number.isFinite(x) ? x : null; };
  const side = sd => {
    const team = g[sd];
    let rows = eb ? eb.players.filter(p => p.team === team).map(p => ({ name: p.name, starter: p.starter, min: p.dnp ? 0 : Math.round(p.minutes || 0), dnp: p.dnp || !(p.minutes > 0), reason: p.reason,
        pts: n(p.stats.points), reb: n(p.stats.rebounds), ast: n(p.stats.assists), fg: p.stats["fieldGoalsMade-fieldGoalsAttempted"], tp: p.stats["threePointFieldGoalsMade-threePointFieldGoalsAttempted"],
        ft: p.stats["freeThrowsMade-freeThrowsAttempted"], pm: p.stats.plusMinus }))
      : PLOG.filter(p => p.team === team).map(p => { const l = p.log.find(x => x[0] === g.date); return l ? { name: p.name, min: l[2], dnp: !l[2], pts: l[3], reb: l[4], ast: l[5] } : null; }).filter(Boolean);
    if (!rows.length) return `<p class="dim">${esc(team)} box score not in yet.</p>`;
    rows.sort((a, b) => (a.dnp - b.dnp) || (b.min - a.min));
    const full = !!eb, tot = rows.reduce((s, r) => s + (r.pts || 0), 0);
    const leoTag = r => { const c = counted[team + "|" + r.name]; if (!c) return "";
      const was = c.status === "out" ? "out" : c.status === "day-to-day" ? "day to day" : c.status;
      return ` <span class="tag">Leo counted ${esc(was)}: ${r.dnp ? "sat" : "played"}</span>`; };
    return `<div class="card tbl"><table><thead><tr><th>${esc(g[sd + "_name"] || team)}</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th>${full ? "<th>FG</th><th>3PT</th><th>FT</th><th>+/-</th>" : ""}</tr></thead><tbody>
    ${rows.map(r => r.dnp
      ? `<tr class="dnp"><td>${esc(r.name)}${leoTag(r)}</td><td colspan="${full ? 8 : 4}" class="dim">Did not play${r.reason && !/coach/i.test(r.reason) ? ": " + esc(r.reason.toLowerCase()) : ""}</td></tr>`
      : `<tr><td>${esc(r.name)}${r.starter ? ' <span class="st5">S</span>' : ""}${leoTag(r)}</td><td>${r.min}</td><td><b>${r.pts ?? "&mdash;"}</b></td><td>${r.reb ?? "&mdash;"}</td><td>${r.ast ?? "&mdash;"}</td>${full ? `<td>${esc(r.fg || "")}</td><td>${esc(r.tp || "")}</td><td>${esc(r.ft || "")}</td><td>${esc(r.pm || "")}</td>` : ""}</tr>`).join("")}
    <tr class="tot"><td>Team</td><td></td><td><b>${tot}</b></td><td colspan="${full ? 6 : 2}"></td></tr>
    </tbody></table></div>`;
  };
  return `<h2 id="box">${esc(URLS.nick(g.away, g.away_name))} vs ${esc(URLS.nick(g.home, g.home_name))} box score</h2>${side("away")}${side("home")}`;
}

const MV = require("./lib/nba-models-view");   // Models section (Lynold, 2026-11-28)
const ENS_REC = (() => { try { return JSON.parse(fs.readFileSync(path.join(DIR, "results.json"), "utf8")).ensemble || null; } catch (e) { return null; } })();
const MODEL = (() => { try { return JSON.parse(fs.readFileSync(path.join(DIR, "model.json"), "utf8")); } catch (e) { return {}; } })();
function whyBlock(g) {
  const w = WHY.why(g, { lostCoef: MODEL.coef && MODEL.coef.lost_d, leanPts: MODEL.lean_edge_pts });
  if (!w.leo) return "";
  const nm = COPY.names(g), L = g.leo || {}, mk = g.market || {};
  const NA = URLS.nick(g.away, g.away_name), NH = URLS.nick(g.home, g.home_name);
  const favHome = L.p_home >= 0.5;
  const favCode = favHome ? g.home : g.away, dogCode = favHome ? g.away : g.home;
  const favNick = favHome ? NH : NA, dogNick = favHome ? NA : NH;
  const favPct = Math.round(Math.max(L.p_home, 1 - L.p_home) * 100);

  // Model consensus (Leo + Elo + Efficiency + Ensemble)
  const M = MV.models(g);
  let consHtml = "";
  if (M && M.single && M.elo && M.eff) {
    const pickOf = x => x && x.p_home != null ? (x.p_home >= 0.5 ? g.home : g.away) : null;
    const agreeCnt = [M.single, M.elo, M.eff].filter(x => pickOf(x) === favCode).length;
    const fmtM = x => x && x.p_home != null ? `${URLS.nick(pickOf(x))} ${Math.round(Math.max(x.p_home, 1 - x.p_home) * 100)}%` : "";
    const cls = agreeCnt === 3 ? "agree" : "split";
    const head = agreeCnt === 3 ? `All 3 Models Agree on ${favNick}` : `${agreeCnt} of 3 Models Back ${favNick}`;
    consHtml = `<div class="case-cons ${cls}"><b>${esc(head)}</b><span>Leo ${favPct}% &middot; Efficiency ${esc(fmtM(M.eff))} &middot; Elo ${esc(fmtM(M.elo))}${M.ensemble ? ` &middot; Ensemble ${esc(fmtM(M.ensemble))}` : ""}</span></div>`;
  }

  // Factor cards from Leo's margin drivers
  const cards = (w.drivers || []).slice(0, 4).map(d => {
    const pts = Math.abs(Number(d.pts) || 0);
    const bCls = pts < 0.4 ? "even" : (d.team === favCode ? "fav" : "dog");
    const badge = pts < 0.4 ? "Even" : `+${pts.toFixed(1)} pts ${URLS.nick(d.team)}`;
    const titles = { ratings: "Team Strength & Rating Edge", missing_players: "Injuries & Rotation Impact", home_court: "Home-Court Edge", back_to_back: "Back-to-Back Fatigue", rest: "Rest & Schedule Edge" };
    return `<div class="case-item"><div class="case-it-top"><b>${esc(titles[d.key] || "Key Model Driver")}</b><span class="case-pill ${bCls}">${esc(badge)}</span></div><p>${esc(nm(d.text))}.</p></div>`;
  });

  // What Could Flip This Game (Counter-Case Risk Audit)
  const risks = [];
  if (w.swing && w.swing.length) {
    risks.push(`<b>Injury / swing alert:</b> ${w.swing.map(x => esc(nm(x))).join(" ")}`);
  }
  const fFav = g.context && g.context[favHome ? "home" : "away"] && g.context[favHome ? "home" : "away"].form;
  const fDog = g.context && g.context[favHome ? "away" : "home"] && g.context[favHome ? "away" : "home"].form;
  if (fDog && fFav && Array.isArray(fDog.last5) && Array.isArray(fFav.last5)) {
    const dw = fDog.last5.filter(x => x.won).length, fw = fFav.last5.filter(x => x.won).length;
    if (dw > fw) risks.push(`<b>Recent form leans ${esc(dogNick)}:</b> ${esc(dogNick)} are <b>${dw}-${fDog.last5.length - dw}</b> over their last ${fDog.last5.length} games while ${esc(favNick)} are <b>${fw}-${fFav.last5.length - fw}</b>.`);
  }
  const ra = EX.restOf(g.away, g.date), rh = EX.restOf(g.home, g.date);
  const favRest = favHome ? rh : ra, dogRest = favHome ? ra : rh;
  if (favRest && favRest.rest === 0 && dogRest && dogRest.rest > 0) {
    risks.push(`<b>Fatigue risk:</b> ${esc(favNick)} are on the second night of a back-to-back while ${esc(dogNick)} had ${dogRest.rest} ${dogRest.rest === 1 ? "day" : "days"} off.`);
  }
  const refDoc = getNbaRefDoc();
  const rg = refDoc && ((refDoc.games && g.game_id && refDoc.games[String(g.game_id)]) || (refDoc.today && Array.isArray(refDoc.today.games) && refDoc.today.games.find(x => x.date === g.date && x.away === g.away && x.home === g.home)));
  if (rg && rg.crew_chief) {
    const rl = rg.lean || (rg.crew_stats && rg.crew_stats.lean) || "neutral";
    if (rl !== "neutral" && rl !== (favHome ? "home" : "away")) {
      risks.push(`<b>Officiating split:</b> Crew chief ${esc(rg.crew_chief)} favors ${rl === "home" ? `Home team (${esc(NH)})` : `Away team (${esc(NA)})`} historically.`);
    }
  }
  const PT = PKS.pickText(g);
  const verdict = PT && PT.line ? nm(PT.line) : `Leo projects ${nm(w.leo)} (${favPct}% win chance).`;
  return `
  <section class="case-card" id="why" aria-label="Why Leo made this decision">
    <div class="case-head">
      <p class="case-eye">The Indisputable Case Behind Leo&rsquo;s Read</p>
      <h2 class="case-h" style="border:0;padding:0;margin:5px 0 6px">Why Leo has ${esc(nm(w.leo))} (${favPct}%)</h2>
      <p class="case-sub">Every factor driving Leo&rsquo;s projection for ${esc(NA)} at ${esc(NH)}, built from zero sportsbook inputs.</p>
      ${consHtml}
    </div>
    ${cards.length ? `<div class="case-grid">${cards.join("")}</div>` : ""}
    ${risks.length ? `<div class="case-risk"><div class="case-risk-h">What Could Flip This Game (${esc(dogNick)} Path)</div><ul>${risks.slice(0, 4).map(x => `<li>${x}</li>`).join("")}</ul></div>` : ""}
    <div class="case-verdict"><b>Bottom-Line Read:</b> ${esc(verdict)}</div>
  </section>`;
}

function partsTable(g) {
  const p = g.leo.parts; if (!p) return "";
  const Hraw = URLS.nick(g.home, g.home_name), AWraw = URLS.nick(g.away, g.away_name);
  const H = esc(Hraw), AW = esc(AWraw);
  const row = (label, v, note) => `<tr><td>${label}</td><td class="num"><b>${v == null ? "&mdash;" : (v > 0 ? "+" : "") + v.toFixed(1)}</b></td><td class="dim">${note}</td></tr>`;
  const L = g.leo;
  const favNick = L.home_margin < 0 ? AWraw : Hraw;
  const absM = Math.abs(L.home_margin || 0);
  const v3Rows = [
    p.active_lineup != null ? row("Active lineup strength", p.active_lineup, "healthy rotation BPM & plus-minus") : "",
    p.rebounding != null ? row("Offensive rebounding", p.rebounding, "12-game ORB% differential") : "",
    p.free_throws != null ? row("Free-throw pressure", p.free_throws, "12-game FTR differential") : "",
    p.workload != null ? row("4-day minutes workload", p.workload, "starter minutes fatigue") : "",
    p.jet_lag != null ? row("Travel & jet lag", p.jet_lag, "timezone shift differential") : "",
    p.blowout_rest != null && Math.abs(p.blowout_rest) >= 0.05 ? row("Fresh legs (blowout win)", p.blowout_rest, "coming off 16+ pt win") : ""
  ].filter(Boolean).join("\n        ");
  const comps = [
    ["Team ratings", p.ratings],
    ["Missing players", p.missing_players],
    ["Active lineup strength", p.active_lineup],
    ["Home court", p.home_court],
    ["Back-to-back fatigue", p.back_to_back],
    ["Rest edge", p.rest],
    ["Offensive rebounding", p.rebounding],
    ["Free-throw pressure", p.free_throws],
    ["4-day workload", p.workload],
    ["Travel & jet lag", p.jet_lag],
    ["Blowout rest", p.blowout_rest]
  ].filter(x => x[1] != null && Math.abs(x[1]) >= 0.3).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const topDriver = comps[0] ? `${comps[0][0]} (${comps[0][1] > 0 ? Hraw : AWraw} ${comps[0][1] > 0 ? "+" : ""}${comps[0][1].toFixed(1)} pts)` : "balanced factors";
  return `
  <section class="an-card" id="margin-breakdown" aria-label="${AW} vs ${H} margin breakdown">
    <div class="an-hdr">
      <div>
        <div class="an-eye">Decision Guide &middot; Exact Model Math (Side &amp; Spread)</div>
        <h2 class="an-h" style="border:0;padding:0;margin:4px 0 0">${AW} vs ${H}: margin breakdown</h2>
      </div>
      <span class="an-pill ${absM >= 2 ? "fav" : "even"}">${esc(favNick)} by ${absM.toFixed(1)}</span>
    </div>
    <div class="an-body">
      <p class="an-purpose"><b>Why this section matters:</b> Shows the exact point contribution of every input in Leo's read from ${H}&rsquo;s perspective (positive = helps ${H}, negative = helps ${AW}). Zero sportsbook lines enter this calculation.</p>
      <div class="card tbl" style="box-shadow:none"><table>
        ${row("Home court", p.home_court, H)}
        ${row("Team ratings", p.ratings, `${H} ${sgn(L.rating && L.rating.home)}, ${AW} ${sgn(L.rating && L.rating.away)} (injury &amp; 3PT-luck adjusted)`)}
        ${row("Missing players", p.missing_players, `Injured value: ${H} ${L.lost.home}, ${AW} ${L.lost.away}`)}
        ${row("Back to back", p.back_to_back, L.back_to_back ? [L.back_to_back.home ? H + " B2B" : "", L.back_to_back.away ? AW + " B2B" : ""].filter(Boolean).join(", ") || "None" : "")}
        ${row("Rest", p.rest, L.rest ? `${H} ${L.rest.home}d, ${AW} ${L.rest.away}d` : "")}
        ${v3Rows}
        <tr class="total"><td>Leo&rsquo;s margin</td><td class="num"><b>${(L.home_margin > 0 ? "+" : "") + L.home_margin}</b></td><td class="dim">${L.home_margin < 0 ? AW : H} by ${Math.abs(L.home_margin)}</td></tr>
      </table></div>
      <div class="an-verdict"><b>Decision Takeaway:</b> The largest single lever in Leo&rsquo;s spread is ${esc(topDriver)}, summing to a projected margin of ${esc(favNick)} by ${absM.toFixed(1)} points.</div>
    </div>
  </section>`;
}

function scoringBlock(g) {
  const pr = g.leo && g.leo.projected;
  if (!pr || !pr.breakdown || !pr.breakdown.home || !pr.breakdown.away) return "";
  const Hraw = URLS.nick(g.home, g.home_name), AWraw = URLS.nick(g.away, g.away_name);
  const H = esc(Hraw), AW = esc(AWraw);
  const bh = pr.breakdown.home, ba = pr.breakdown.away;
  const sg1 = v => v == null ? "&mdash;" : (v > 0 ? "+" : "") + Number(v).toFixed(1);
  const mkTot = g.market && g.market.total != null ? Number(g.market.total) : null;
  const sideCard = (abbr, nickTxt, b, oppNick) => `
    <div class="sc-col">
      <div class="sc-top">
        <span class="sc-tm"><img src="${logo(abbr)}" alt="" width="26" height="26" loading="lazy" onerror="this.style.visibility='hidden'"><b>${esc(nickTxt)}</b></span>
        <span class="sc-pts">${Number(b.pts).toFixed(1)} <small>pts</small></span>
      </div>
      <div class="sc-eq">${Number(pr.pace).toFixed(1)} poss &times; ${Number(b.ortg).toFixed(1)} pts/100</div>
      <table class="sc-tbl"><tbody>
        <tr><td>League baseline</td><td class="num">${Number(b.base_lg).toFixed(1)}</td></tr>
        <tr><td>${esc(nickTxt)} Adj OffRtg (${Number(b.off_rtg_raw).toFixed(1)})</td><td class="num"><b>${sg1(b.team_off)}</b></td></tr>
        <tr><td>vs ${esc(oppNick)} Adj DefRtg (${Number(b.opp_def_raw).toFixed(1)})</td><td class="num"><b>${sg1(b.opp_def)}</b></td></tr>
        <tr><td>Four Factors (eFG/TOV/ORB/FTR)</td><td class="num"><b>${sg1(b.four_factors)}</b></td></tr>
        <tr><td>Scorer &amp; opp defender injuries</td><td class="num"><b>${sg1(b.injuries)}</b></td></tr>
        <tr><td>Active lineup BPM</td><td class="num"><b>${sg1(b.active_lineup)}</b></td></tr>
        <tr><td>Home court, B2B &amp; travel</td><td class="num"><b>${sg1((b.home_court || 0) + (b.fatigue_travel || 0))}</b></td></tr>
        <tr class="tot"><td>Projected Pts / 100 poss</td><td class="num"><b>${Number(b.ortg).toFixed(1)}</b></td></tr>
      </tbody></table>
    </div>`;
  const sm = Number(pr.scoring_margin || 0);
  const smFav = sm >= 0 ? Hraw : AWraw;
  const totNote = mkTot != null
    ? `Points-First projects <b>${pr.total} total points</b> (${AWraw} ${Number(ba.pts).toFixed(1)}, ${Hraw} ${Number(bh.pts).toFixed(1)} at ${Number(pr.pace).toFixed(1)} possessions) vs the ${mkTot} market total (totals are information only).`
    : `Points-First projects <b>${pr.total} total points</b> (${AWraw} ${Number(ba.pts).toFixed(1)}, ${Hraw} ${Number(bh.pts).toFixed(1)} at ${Number(pr.pace).toFixed(1)} possessions; totals are information only).`;
  return `
  <section class="an-card" id="scoring-breakdown" aria-label="${AW} vs ${H} projected scoring math">
    <div class="an-hdr">
      <div>
        <div class="an-eye">Decision Guide &middot; Points-First Scoring Math (Pace &times; Efficiency)</div>
        <h2 class="an-h" style="border:0;padding:0;margin:4px 0 0">How Leo projects ${AW} vs ${H} points</h2>
      </div>
      <span class="an-pill fav">Total ${pr.total} &middot; Pace ${Number(pr.pace).toFixed(1)}</span>
    </div>
    <div class="an-body">
      <p class="an-purpose"><b>Why this section matters:</b> Shows the exact basketball mechanics behind each team&rsquo;s projected score: expected possessions (pace) multiplied by opponent-adjusted scoring efficiency (Pts/100), Four Factors matchups (eFG%, TOV%, ORB% vs DRB%, FTR), role-split scorer/defender injuries, and B2B/travel fatigue.</p>
      <div class="two">${sideCard(g.away, AWraw, ba, Hraw)}${sideCard(g.home, Hraw, bh, AWraw)}</div>
      <div class="an-verdict"><b>Scoring Takeaway:</b> ${totNote} Shadow scoring margin: <b>${esc(smFav)} by ${Math.abs(sm).toFixed(1)}</b> (${Math.round(Math.max(pr.scoring_p_home, 1 - pr.scoring_p_home) * 100)}%).</div>
    </div>
  </section>`;
}

function injuries(g, side) {
  const c = g.context && g.context[side];
  const counted = new Map(((g.leo.missing || {})[side] || []).map(p => [p.name, p]));
  const list = c ? c.injuries : [...counted.values()].map(p => ({ name: p.name, status: p.status, official_status: p.official_status, detail: p.detail }));
  if (!list.length) return `<p class="dim">Nobody listed.</p>`;
  return `<ul class="inj">${list.map(p => {
    const k = counted.get(p.name);
    const st = p.official_status || p.status;
    return `<li><b>${esc(p.name)}</b> <span class="tag">${esc(statusTxt(st))}</span>${p.detail ? ` <span class="dim">${esc(p.detail)}</span>` : ""}${k ? ` <span class="dim">&middot; counted${(k.weight ?? 1) < 1 ? ` ${Math.round(k.weight * 100)}%` : ""}, ${k.mpg} min</span>` : ""}</li>`;
  }).join("")}</ul>`;
}

function formBlock(g, side) {
  const c = g.context && g.context[side]; if (!c) return `<p class="dim">Not available for this read.</p>`;
  const f = c.form;
  const last = f.last5.map(x => `<li><span class="${x.won ? "ok" : "no"}">${x.won ? "W" : "L"}</span> ${x.pts}-${x.opp_pts} ${x.home ? "vs" : "at"} ${esc(URLS.nick(x.opp))} <span class="dim">${esc(x.date.slice(5))}</span></li>`).join("");
  return `<p><b>${f.wins}-${f.losses}</b> &middot; ${f.ppg ?? "&mdash;"} scored, ${f.opp_ppg ?? "&mdash;"} allowed</p>${last ? `<ul class="last5">${last}</ul>` : ""}`;
}

function playersBlock(g, side) {
  const c = g.context && g.context[side]; if (!c || !c.players.length) return "";
  return `<div class="card tbl"><table><thead><tr><th>Player</th><th>GP</th><th>MIN</th><th>PTS</th><th>Last 5</th><th>REB</th><th>AST</th></tr></thead><tbody>
  ${c.players.map(p => { const l5 = lastN(g[side], p.name, g.date); return `<tr><td>${esc(p.name)}${p.status ? ` <span class="tag">${esc(statusTxt(p.status))}</span>` : ""}</td><td>${p.gp}</td><td>${p.mpg}</td><td><b>${p.ppg}</b></td><td>${l5 ?? "&mdash;"}</td><td>${p.rpg}</td><td>${p.apg}</td></tr>`; }).join("")}
  </tbody></table></div>`;
}

const MISSES = {};
function missOf(g) {
  if (!(g.date in MISSES)) { const f = path.join(DIR, "misses", `${g.date}.json`); MISSES[g.date] = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")).games : null; }
  return MISSES[g.date] ? MISSES[g.date].find(x => String(x.game_id) === String(g.game_id)) || {} : null;
}
function finalBlock(g, res) {
  if (!res) return "";
  const H = URLS.nick(g.home, g.home_name), A = URLS.nick(g.away, g.away_name), margin = res.home_score - res.away_score;
  return `<h2 id="final">${esc(A)} vs ${esc(H)} final score</h2><div class="card final">
    <p class="score">${esc(g.away_name)} ${res.away_score}, ${esc(g.home_name)} ${res.home_score}</p>
    <p>${COPY.whatHappened(g, res, missOf(g)).map(esc).join(" ")}</p>
    <ul>
      <li>Leo&rsquo;s margin for the ${esc(H)} was ${(res.leo_home_margin > 0 ? "+" : "") + res.leo_home_margin.toFixed(1)} and they finished ${(margin > 0 ? "+" : "") + margin}, so Leo missed by ${Math.abs(res.leo_home_margin - margin).toFixed(1)}${res.mkt_home_spread != null ? ` and the market spread by ${Math.abs(-res.mkt_home_spread - margin).toFixed(1)}` : ""}.</li>
      ${res.pick_result && !res.pick_replay ? `<li>Leo Pick ${esc(URLS.nick(res.pick_team))} ${PKS.fmtPrice(res.pick_price)}: <b class="${res.pick_result === "win" ? "ok" : "no"}">${res.pick_result === "win" ? "won" : "lost"}</b>, ${res.pick_units > 0 ? "+" : ""}${(+res.pick_units).toFixed(2)} units${res.pick_close_price != null ? `. Price at tip ${PKS.fmtPrice(res.pick_close_price)}` : ""}.</li>` : ""}
    </ul></div>`;
}

const _nbaPropCache = new Map();
const _nbaJfCache = new Map();
function nbaPropsForGame(g) {
  if (!g || !g.date || !g.game_id) return [];
  if (!_nbaPropCache.has(g.date)) {
    let arr = [];
    try {
      const f = path.join(DIR, "prop-picks", `${g.date}.json`);
      if (fs.existsSync(f)) {
        const d = JSON.parse(fs.readFileSync(f, "utf8"));
        if (Array.isArray(d.calls)) arr = d.calls;
      }
    } catch (e) {}
    _nbaPropCache.set(g.date, arr);
  }
  return _nbaPropCache.get(g.date).filter(c => String(c.game_id) === String(g.game_id) && c.source !== "lean");
}
// Leans are Official Prop Calls from 2026-12-16 (Lynold, 2026-12-16 1:54am ET). They keep their own section on the page,
// now showing the calls frozen in data/nba/prop-picks/<date>.json (source "lean") instead of the moving board.
const LEANS_OFFICIAL_FROM = "2026-12-16";
function leansOfficial(g) { return !!(g && g.date && g.date >= LEANS_OFFICIAL_FROM); }
function officialLeanBundle(g, b) {
  if (!leansOfficial(g) || !b) return b;
  nbaPropsForGame(g);
  const frozen = (_nbaPropCache.get(g.date) || []).filter(c => String(c.game_id) === String(g.game_id) && c.source === "lean");
  if (!frozen.length) return b;
  const LBL = { pts: "PTS", reb: "REB", ast: "AST", pra: "PRA" };
  const fmt = v => v == null ? null : (v > 0 ? "+" + v : String(v));
  // Best Leans (Lynold, 2026-12-18): rebounds unders, assists unders and points + rebounds + assists overs are
  // labeled "Best Lean" and shown first; the rest are ranked by lean_score. Selection is unchanged.
  const isBest = c => (c.market === "reb" && c.side === "under") || (c.market === "ast" && c.side === "under") || (c.market === "pra" && c.side === "over");
  const ranked = frozen.slice().sort((a, b) => (isBest(b) - isBest(a)) || ((b.lean_score || 0) - (a.lean_score || 0)));
  const items = ranked.map(c => ({ best: isBest(c),
    player: c.player, team: c.team, teamNick: URLS.nick(c.team), market: c.market, marketLabel: LBL[c.market] || String(c.market).toUpperCase(),
    side: c.side === "under" ? "Under" : "Over", leo: c.proj, line: c.line, gap: c.gap, odds: fmt(c.price), isStepUp: !!c.step_up && c.side === "over",
    result: c.result || null, actual: c.actual,
    // Step up wording only fits an over. On an under it read as a contradiction (Lynold, Dec 20, Goga Bitadze).
    note: (() => { const mn = c.minutes != null ? ` on about ${Math.round(c.minutes)} minutes` : "";
      if (c.step_up && c.side === "over") return `A key teammate is out and Leo projects a bigger role: ${c.proj} ${LBL[c.market] || ""}${mn} against a ${c.line} line.`;
      if (c.step_up) return `A key teammate is out, but Leo still projects ${c.proj} ${LBL[c.market] || ""}${mn}, under the ${c.line} line.`;
      return `Leo projects ${c.proj} ${LBL[c.market] || ""}${mn} against a ${c.line} line.`; })()
  }));
  return { ...b, props: { hasLines: true, official: true, items } };
}
function nbaFadesForGame(g) {
  if (!g || !g.date || !g.game_id) return [];
  if (!_nbaJfCache.has(g.date)) {
    let arr = [];
    try {
      const f = path.join(DIR, "juice-fade", `${g.date}.json`);
      if (fs.existsSync(f)) {
        const d = JSON.parse(fs.readFileSync(f, "utf8"));
        if (Array.isArray(d.calls)) arr = d.calls;
      }
    } catch (e) {}
    _nbaJfCache.set(g.date, arr);
  }
  return _nbaJfCache.get(g.date).filter(c => String(c.game_id) === String(g.game_id));
}
const nbaMktShort = m => ({ pts: "PTS", reb: "REB", ast: "AST", pra: "PRA" }[String(m || "").toLowerCase()] || String(m || "").toUpperCase());
const nbaNormName = s => String(s || "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "").replace(/[^a-z]/g, "");
const nbaLiveKey = c => `${c.player_id || nbaNormName(c.player)}|${String(c.market || "").toLowerCase()}`;

/* Leo's analysis panel (Lynold, 2026-11-25 & 2026-12-06): the verdict, every
   official bet in this game (ML, Official Props, Heavy-Juice Fades, Value Dog)
   with live progress meters, and the reasons in one dark panel near the top. */
function analysis(g, res) {
  const L = g.leo, NM = COPY.names(g), nm = ab => URLS.nick(ab, ab === g.home ? g.home_name : g.away_name);
  const fav = L.p_home >= 0.5 ? g.home : g.away, p = Math.max(L.p_home, 1 - L.p_home), P = Math.round(p * 100) + "%";
  const pk = (L.pick !== undefined) ? L.pick : PKS.pickForGame(g), cb = PKS.callBox(g), PT = PKS.pickText(g);
  const lt = PKS.lottoPick ? PKS.lottoPick(g) : null;
  const up = PKS.upsetPlay ? PKS.upsetPlay(g) : null;
  const gProps = nbaPropsForGame(g);
  const gFades = nbaFadesForGame(g);
  const LS = WHY.leoLine(g), lbl = c => URLS.nick(c, c === g.home ? g.home_name : g.away_name);
  let headline, sub;
  if (res && res.home_score != null) {
    const W = res.home_score > res.away_score ? g.home : g.away;
    headline = `Final: ${nm(g.away)} ${res.away_score}, ${nm(g.home)} ${res.home_score}`;
    sub = `Leo had the ${nm(fav)} at ${P}: ${W === fav ? "right winner" : "wrong winner"}.`;
  } else if (pk && pk.ok) {
    headline = `Leo Pick: ${nm(fav)} to win`;
    sub = `Leo gives them ${P}, at ${PKS.fmtPrice(pk.price)}. Tracked in units, not a bet.`;
  } else if (up && !(pk && pk.early)) {
    headline = `Upset Watch: Leo favors ${nm(up.team)} (${Math.round(up.p * 100)}%)`;
    sub = NM(up.line);
  } else if (gProps.length || gFades.length) {
    const parts = [];
    if (gProps.length) parts.push(gProps.map(c => `${c.player} ${c.side === "under" ? "Under" : "Over"} ${c.line} ${nbaMktShort(c.market)}`).join(", "));
    if (!gProps.length && gFades.length) parts.push(`Juice Fade: ${gFades.map(c => `${c.player} ${c.side === "under" ? "Under" : "Over"} ${c.line} ${nbaMktShort(c.market)}`).join(", ")}`);
    headline = `${gProps.length ? "Leo’s Lean" : "Heavy-Juice Fade"}: ${parts.join(" · ")}`;
    sub = `Leo has the ${nm(fav)} at ${P} to win${g.early ? (PKS.isEarlyTip && PKS.isEarlyTip(g) ? ". Early read: ML picks lock before afternoon tip." : ". Early read: ML picks lock after the 5pm ET injury report.") : "."}`;
  } else if (pk && pk.early) {
    headline = `Leo has the ${nm(fav)} at ${P}`;
    sub = PKS.isEarlyTip && PKS.isEarlyTip(g)
      ? "Early read. For afternoon tips, Leo Picks lock on the midday graded card before tipoff."
      : "Early read. Leo Picks come with the graded card, after the 5pm ET injury report on game day.";
  } else {
    headline = `No pick on this game. Leo has the ${nm(fav)} at ${P}`;
    sub = PT ? NM(PT.line).replace(/^No pick: [^,]*, (but )?/, "").replace(/^./, c => c.toUpperCase()) : cb.sub;
  }
  const pr = res && res.pick_result && !res.pick_replay ? (res.pick_result === "win" ? "W" : res.pick_result === "loss" || res.pick_result === "lose" ? "L" : res.pick_result === "push" ? "P" : "L") : "";
  const propChips = gProps.map(c => ({
    label: "Leo’s Lean",
    value: `${c.player} ${c.side === "under" ? "Under" : "Over"} ${c.line} ${nbaMktShort(c.market)}`,
    note: `Leo ${c.proj} · ${PKS.fmtPrice(c.price)}`,
    on: true,
    result: c.result === "W" ? "W" : c.result === "L" ? "L" : c.result === "P" ? "P" : "",
    liveAttr: `data-nba-live="${esc(nbaLiveKey(c))}"`
  }));
  const fadeChips = [].concat(gFades.slice(0, 0)).map(c => ({
    label: "Heavy-Juice Fade (Separate)",
    value: `${c.player} ${c.side === "under" ? "Under" : "Over"} ${c.line} ${nbaMktShort(c.market)}`,
    note: `Fade ${c.juiced_side === "under" ? "Under" : "Over"} ${PKS.fmtPrice(c.juiced_price)} · ${PKS.fmtPrice(c.price)} · Leo ${c.proj}`,
    on: false,
    fade: true,
    result: c.result === "W" ? "W" : c.result === "L" ? "L" : c.result === "P" ? "P" : "",
    liveAttr: `data-nba-fade-live="${esc(nbaLiveKey(c))}"`
  }));
  const upsetChip = up ? {
    label: "Upset Play Options",
    value: up.spread != null && up.spread > 0 ? `${nm(up.team)} +${up.spread} (${PKS.fmtPrice(up.spread_odds)})` : `${nm(up.team)} ML ${PKS.fmtPrice(up.ml)}`,
    note: up.spread != null && up.spread > 0 && up.ml != null ? `Spread cushion or ML ${PKS.fmtPrice(up.ml)} (or split)` : `Leo ${Math.round(up.p * 100)}% outright`,
    on: false,
    fade: true
  } : null;
  const lottoChip = lt && lt.lotto ? {
    label: "Value Dog / Lotto (Separate)",
    value: `${nm(lt.team)} ${PKS.fmtPrice(lt.price)}`,
    note: `Leo ${Math.round(lt.prob * 100)}% vs ${Math.round(lt.implied * 100)}% market (+${Math.round(lt.edge * 100)}% edge)`,
    on: false,
    fade: true
  } : null;
  const lineChip = (() => {
    const mk = g.market || {};
    const sp = mk.home_spread != null && Number.isFinite(+mk.home_spread) ? +mk.home_spread : null;
    const aMl = mk.away_ml != null && Number.isFinite(+mk.away_ml) ? +mk.away_ml : null;
    const hMl = mk.home_ml != null && Number.isFinite(+mk.home_ml) ? +mk.home_ml : null;
    if (sp == null && aMl == null && hMl == null) return null;
    const spT = sp != null ? WHY.favLine(g, sp, lbl) : "Market line";
    let mlN = "";
    if (aMl != null && hMl != null) {
      const hf = hMl < aMl;
      mlN = `${hf ? g.home : g.away} ${PKS.fmtPrice(hf ? hMl : aMl)} · ${hf ? g.away : g.home} ${PKS.fmtPrice(hf ? aMl : hMl)}`;
    }
    return { label: "The Line", value: spT, note: mlN, on: false };
  })();
  const chips = [
    { label: "Leo win chance", value: `${nm(fav)} ${P}`, on: false },
    { label: "Leo spread", value: WHY.favLine(g, LS, lbl), on: false },
    lineChip,
    { label: cb.upset ? "Upset Options" : "Leo Pick", value: NM(cb.value), note: NM(cb.sub), on: !!cb.on, result: pr },
    !cb.upset ? upsetChip : null,
    lottoChip,
    ...propChips,
    ...fadeChips
  ].filter(Boolean);
  const bullets = nbaReasons(g, fav, P);
  const xSvg = '<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';
  const shareBtn = `<button type="button" class="card-share-btn" onclick="window.__leoShareMatchup && window.__leoShareMatchup()" aria-label="Share ${esc(nm(g.away))} vs ${esc(nm(g.home))} card on X">${xSvg}<span>Share on X</span></button>`;
  const hasLiveProps = gProps.length > 0 || gFades.length > 0;
  const refBanner = nbaRefBanner(g, fav);
  return SEO.analysisBox({ eyebrow: `Leo's analysis · ${nm(g.away)} vs ${nm(g.home)}`, headline, sub,
    banner: refBanner,
    liveBarId: hasLiveProps ? "nba-game-live-bar" : "",
    chips, bullets,
    foot: `<a href="/nba/results/">Graded NBA record &rarr;</a> &middot; <a href="/nba/referees/">NBA Referee Trends &rarr;</a>${hasLiveProps ? ' &middot; <a href="/nba/tools/player-props/">All NBA player props &rarr;</a>' : ""}${shareBtn}` });
}

let _nbaRefDoc = undefined;
function getNbaRefDoc() {
  if (_nbaRefDoc !== undefined) return _nbaRefDoc;
  try {
    const f = path.join(DIR, "referees.json");
    _nbaRefDoc = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
  } catch (e) { _nbaRefDoc = null; }
  return _nbaRefDoc;
}
function nbaRefBanner(g, fav) {
  const doc = getNbaRefDoc();
  if (!doc || !g) return "";
  const rg = (doc.games && g.game_id && doc.games[String(g.game_id)])
    || (doc.today && Array.isArray(doc.today.games) && doc.today.games.find(x => x.date === g.date && x.away === g.away && x.home === g.home))
    || null;
  if (!rg || !rg.crew_chief) return "";
  const cs = rg.crew_stats || {};
  const lean = rg.lean || cs.lean || "neutral";
  const favSide = fav === g.home ? "home" : "away";
  const isTail = lean !== "neutral" && lean === favSide;
  const isHead = lean !== "neutral" && lean !== favSide;
  const cls = isTail ? "tailwind" : isHead ? "headwind" : "neutral";
  const tag = lean === "home" ? `REF FAVORS HOME TEAM (${g.home})` : lean === "away" ? `REF FAVORS AWAY TEAM (${g.away})` : (rg.ou_lean === "over" ? "OVER-LEANING CREW" : rg.ou_lean === "under" ? "UNDER-LEANING CREW" : "REFEREE CREW");
  const slug = String(rg.crew_chief).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const stats = [];
  if (cs.avg_home_ats_pct != null) stats.push(`Crew Home ATS ${(cs.avg_home_ats_pct * 100).toFixed(1)}%`);
  if (cs.avg_over_pct != null) stats.push(`Over ${(cs.avg_over_pct * 100).toFixed(1)}%`);
  if (cs.avg_fouls != null) stats.push(`${cs.avg_fouls} fouls/g`);
  const crewLine = (rg.crew || []).length > 1 ? `Crew: ${rg.crew.join(" · ")}` : "";
  return `<div class="lx-ref ${cls}"><div><span class="lx-ref-tag">&#x1F993; ${esc(tag)}</span><strong>${esc(rg.crew_chief)} (Crew Chief)</strong>${stats.length ? ` &middot; ${esc(stats.join(" · "))}` : ""}${crewLine ? `<div style="margin-top:3px;opacity:.9">${esc(crewLine)}</div>` : ""}</div><a href="/nba/referees/${esc(slug)}/">Crew splits &rarr;</a></div>`;
}

/* The panel's reasons in numbers people know, paired with Leo's actual takeaway
   (cross-sport parity with NFL, 2026-12-04): scoring matchup vs opponent defense,
   injured player scoring impact, and what the Leo vs market spread gap means. */
const r1 = x => { const v = Math.round(x * 10) / 10; return Number.isInteger(v) ? String(v) : v.toFixed(1); };
function seasonPpg(team, name, date) {
  const p = PLOG.find(x => x.team === team && x.name === name); if (!p) return null;
  const g = p.log.filter(l => l[0] < date && l[3] != null && l[2] > 0);
  return g.length ? { ppg: r1(g.reduce((s, l) => s + l[3], 0) / g.length), games: g.length } : null;
}
function nbaReasons(g, fav, P) {
  const L = g.leo, nm = ab => URLS.nick(ab, ab === g.home ? g.home_name : g.away_name), other = fav === g.home ? g.away : g.home;
  const sideOf = ab => ab === g.home ? "home" : "away", F = ab => g.context && g.context[sideOf(ab)] && g.context[sideOf(ab)].form;
  const scoreMatchup = ab => {
    const opp = ab === g.home ? g.away : g.home;
    const f = F(ab), fo = F(opp);
    if (!f || f.ppg == null) return "";
    const base = `the ${nm(ab)} (${f.wins}-${f.losses}) average ${r1(f.ppg)} points a game`;
    if (!fo || fo.opp_ppg == null) return `${base} and allow ${r1(f.opp_ppg)}`;
    const est = Math.round(((Number(f.ppg) + Number(fo.opp_ppg)) / 2) * 10) / 10;
    const diff = Math.round((est - Number(f.ppg)) * 10) / 10;
    const take = diff <= -2.5
      ? `so Leo expects the ${nm(ab)} on the lower end of their scoring range around ${r1(est)} points (${r1(Math.abs(diff))} below their season pace)`
      : diff >= 2.5
        ? `so Leo expects the ${nm(ab)} above their usual scoring pace around ${r1(est)} points (+${r1(diff)} over their average)`
        : `putting their projected scoring right near their season pace at around ${r1(est)} points`;
    return `${base} against a ${nm(opp)} defense allowing ${r1(fo.opp_ppg)}, ${take}`;
  };
  const injury = ab => {
    const out = ((L.missing || {})[sideOf(ab)] || []).filter(x => x.status === "out").sort((a, b) => b.value - a.value)[0];
    if (!out) return "";
    const s = seasonPpg(ab, out.name, g.date);
    return `${out.name} is out for the ${nm(ab)}${out.detail ? ` (${/^Traded to the /.test(out.detail) ? "traded to the " + out.detail.slice(14) : out.detail.toLowerCase().replace(/\s*not specified$/, "")})` : ""}${s ? `, pulling ${s.ppg} PPG out of their rotation (${s.games} ${s.games === 1 ? "game" : "games"})` : "; he has not played this season"}`;
  };
  const cap = t => t ? t[0].toUpperCase() + t.slice(1) + "." : "";
  const w = WHY.why(g, { lostCoef: MODEL.coef && MODEL.coef.lost_d, leanPts: MODEL.lean_edge_pts });
  const top = (w.drivers || [])[0], key = top && top.key, helps = top && top.team === fav;
  const lead = helps === false ? "What keeps it close:" : Math.max(L.p_home, 1 - L.p_home) < 0.53 ? "Leo's biggest factor:" : `Biggest reason for Leo's ${P}:`;
  const out = [];
  if (key === "ratings") out.push(`${lead} the ${nm(top.team)} rate about ${r1(Math.abs(top.pts))} points a game stronger in Leo's model. ${cap(scoreMatchup(top.team))}`, cap(scoreMatchup(top.team === g.home ? g.away : g.home)));
  else if (key === "missing_players") { const hurt = top.team === g.home ? g.away : g.home; out.push(`${lead} injuries. ${cap(injury(hurt)) || `The ${nm(hurt)} are missing more rotation minutes.`}`, cap(scoreMatchup(fav))); }
  else if (key === "home_court") out.push(`The teams rate close, so home court ${helps ? `tips it to the ${nm(top.team)}` : `helps the ${nm(top.team)}`}.`, cap(scoreMatchup(fav)));
  else if (key === "back_to_back" || key === "rest") { const ra = EX.restOf(g.away, g.date).rest, rh = EX.restOf(g.home, g.date).rest;
    out.push(`${lead} rest. The ${nm(g.away)} had ${ra} ${ra === 1 ? "day" : "days"} off and the ${nm(g.home)} ${rh}${ra === 0 || rh === 0 ? `, so fatigue weighs on the ${nm(ra === 0 ? g.away : g.home)} on the second night of a back-to-back` : ""}.`, cap(scoreMatchup(fav))); }
  else out.push(cap(scoreMatchup(fav)), cap(scoreMatchup(other)));
  if (key !== "missing_players") { const inj = injury(g.home) || injury(g.away); if (inj && out.length < 3) out.push(cap(inj)); }
  const ms = g.market && g.market.home_spread, LSv = WHY.leoLine(g), leoHomeLine = LSv == null ? -L.home_margin : LSv;
  const lm = r1(Math.abs(leoHomeLine)), LT = nm(leoHomeLine <= 0 ? g.home : g.away);
  if (ms == null || ms === "") {
    out.push(`Leo expects the ${LT} to win by ${lm}. Market lines have not posted yet.`);
  } else {
    const gap = Math.abs(leoHomeLine - (+ms));
    const MT = nm(+ms < 0 ? g.home : g.away);
    const take = gap >= 4
      ? ` That ${r1(gap)}-point gap signals Leo sees real separation from the market number.`
      : gap <= 1.5
        ? ` Leo and the market line are closely aligned here, leaving minimal spread discrepancy.`
        : ` That ${r1(gap)}-point gap is a modest lean rather than a major market mismatch.`;
    out.push(+ms === 0 ? `Leo expects the ${LT} to win by ${lm}, while the line calls it even.${take}`
      : MT === LT ? `Leo expects the ${LT} to win by ${lm}, compared to the market line at ${r1(Math.abs(+ms))}.${take}`
        : `Leo expects the ${LT} to win by ${lm}, while the line makes the ${MT} ${r1(Math.abs(+ms))}-point favorites.${take}`);
  }
  const st = EX.statToKnow(g); if (st && out.length < 4) out.push(st);
  return out.filter(Boolean).slice(0, 4);
}

const NBA_PROP_REC = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data/nba/prop-picks/record.json"), "utf8")); } catch (e) { return null; } })();
const isBestNbaLean = c => (c.market === "reb" && c.side === "under") || (c.market === "ast" && c.side === "under") || (c.market === "pra" && c.side === "over");
function yesterdayLeansStrip(gameDate) {
  const rec = NBA_PROP_REC;
  if (!rec || !Array.isArray(rec.days) || !rec.days.length) return "";
  const prev = rec.days.filter(d => d.date && d.date < gameDate && (d.won + d.lost) > 0).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!prev) return "";
  const fmtU = u => `${u >= 0 ? "+" : ""}${Number(u || 0).toFixed(2)}u`;
  const shortDt = new Date(prev.date + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const prevBest = (prev.calls || []).filter(c => isBestNbaLean(c) && (c.result === "W" || c.result === "L"));
  const pbW = prevBest.filter(c => c.result === "W").length;
  const pbL = prevBest.filter(c => c.result === "L").length;
  const pbU = prevBest.reduce((s, c) => s + (Number(c.units) || 0), 0);
  const allBest = rec.days.flatMap(d => d.calls || []).filter(c => isBestNbaLean(c) && (c.result === "W" || c.result === "L"));
  const abW = allBest.filter(c => c.result === "W").length;
  const abL = allBest.filter(c => c.result === "L").length;
  const abU = allBest.reduce((s, c) => s + (Number(c.units) || 0), 0);
  const prevBestTxt = (pbW + pbL) > 0 ? ` &middot; Best Leans ${pbW}-${pbL} (${fmtU(pbU)})` : "";
  const sinceTxt = rec.graded ? `Since Dec 16: <b>${rec.won}-${rec.lost}</b> (${fmtU(rec.units)})${(abW + abL) > 0 ? ` &middot; Best Leans <b>${abW}-${abL}</b> (${fmtU(abU)})` : ""}` : "";
  return `<div class="vl-prev" style="display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;justify-content:space-between;background:#F7F3EA;border:1px solid #DFD4BC;border-left:3px solid #C9A84C;border-radius:10px;padding:9px 12px;margin:0 0 12px;font-size:.82rem;color:#1A2535">
    <div><span style="font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:#8A6816;font-size:.72rem;margin-right:6px">Last night (${esc(shortDt)})</span><b>${prev.won}-${prev.lost}</b> (${fmtU(prev.units)})${prevBestTxt}</div>
    <div style="color:#4A5568">${sinceTxt} &middot; <a href="/nba/tools/player-props/" style="color:#8A6816;font-weight:700;text-decoration:none">Full board &rarr;</a></div>
  </div>`;
}

function focusPropLeansSection(g, b) {
  const pr = b && b.props;
  if (!pr || !pr.items || !pr.items.length) return "";
  const NA = URLS.nick(g.away, g.away_name), NH = URLS.nick(g.home, g.home_name);
  const xSvg = '<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';
  const normN = s => String(s || "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "").replace(/[^a-z]/g, "");
  const hasTrackable = pr.items.slice(0, 5).some(p => p.line != null && p.market);
  const OFF = !!pr.official;
  const slugifyP = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const cards = pr.items.slice(0, 5).map(p => {
    const pSlug = slugifyP(p.player);
    const hasPage = pSlug && fs.existsSync(path.join(__dirname, "..", "nba", "players", pSlug, "index.html"));
    const playerHtml = hasPage ? `<a href="/nba/players/${esc(pSlug)}/" style="color:inherit;text-decoration:underline;text-decoration-color:rgba(201,168,76,.65);text-underline-offset:2px">${esc(p.player)}</a>` : esc(p.player);
    const titleHtml = p.line != null ? `${playerHtml} ${esc(p.side)} ${esc(p.line)} ${esc(p.marketLabel)}` : `${playerHtml} (${esc(p.marketLabel)})`;
    const lineVal = p.line != null ? `${p.line}${p.odds ? ` (${p.odds})` : ""}` : "Line not posted yet";
    const gapVal = p.gap != null ? `${p.gap >= 0 ? "+" : ""}${p.gap}` : "Line pending";
    const liveKey = p.line != null && p.market ? `${normN(p.player)}|${String(p.market).toLowerCase()}` : "";
    return `<article class="vl-item${p.line == null ? " early" : ""}">
      <div class="vl-top">
        <span class="vl-mkt">${esc(p.marketLabel)}${p.isStepUp ? " · STEP UP" : ""}</span>
        <span class="vl-badge"${p.best ? ' style="background:#1A2535;color:#C9A84C;border-color:#C9A84C"' : ""}>${OFF ? (p.best ? "BEST LEAN · GRADED" : "LEAN · GRADED") : "LEAN · NOT GRADED"}</span>
      </div>
      <h3 class="vl-title">${titleHtml}</h3>
      <div class="vl-sub">${esc(p.teamNick)}</div>
      <div class="vl-nums">
        <div class="vl-num"><small>Leo</small><b>${esc(p.leo)}</b></div>
        <div class="vl-num"><small>Line</small><b>${esc(lineVal)}</b></div>
        <div class="vl-num gap"><small>Gap</small><b>${esc(gapVal)}</b></div>
      </div>
      ${liveKey ? `<div class="vl-live" data-nba-vl-live="${esc(liveKey)}" style="margin-top:8px"></div>` : ""}
      <p class="vl-note">${esc(p.note)}</p>
    </article>`;
  }).join("");
  return `
  <section class="vl-card" id="vs-line" aria-label="Leo's numbers vs the line, ${OFF ? "Leo's leans" : "early leans, not graded"}">
    <div class="vl-hdr">
      <div>
        <span class="vl-eye">LEO'S NUMBERS VS THE LINE · ${esc(NA.toUpperCase())} AT ${esc(NH.toUpperCase())}</span>
        <h2 class="vl-h" style="border:0;padding:0;margin:4px 0 0">Leo&rsquo;s numbers vs the line, ${OFF ? "Leo&rsquo;s leans" : "early leans, not graded"}</h2>
      </div>
      <div class="vl-hdr-r">
        <span class="vl-pill">${OFF ? "LEO&rsquo;S LEANS &middot; GRADED" : "LEANS &middot; NOT GRADED"}</span>
        <button type="button" class="card-share-btn" onclick="window.__leoShareMatchup && window.__leoShareMatchup()" aria-label="Share ${esc(NA)} vs ${esc(NH)} card on X">${xSvg}<span>Share Card</span></button>
      </div>
    </div>
    <div class="vl-body">
      ${OFF ? `<p class="vl-disc"><b>Leo&rsquo;s Leans:</b> From December 16, the ${pr.items.length} player props where Leo&rsquo;s projection differs most from the line are graded as Leo&rsquo;s Leans. Each is frozen before tip at the price shown and graded in public at 1 unit, wins and losses, in Leo&rsquo;s NBA lean record.</p>` : `<p class="vl-disc"><b>Early player leans:</b> These ${pr.items.length} player props show where Leo&rsquo;s projection differs most from the line, leading with teammates stepping up for injured starters. Lines and leans finalize after the afternoon injury report.</p>`}
      ${OFF ? yesterdayLeansStrip(g.date) : ""}
      ${hasTrackable ? `<div id="nba-vs-line-live-bar" style="margin-bottom:12px"></div>` : ""}
      <div class="vl-grid">${cards}</div>
    </div>
  </section>`;
}

function focusMlVsSpreadSection(g, b) {
  const ms = b && b.mlSpread;
  if (!ms) return "";
  const fmtA = v => v == null ? "Pending" : (v > 0 ? `+${v}` : `${v}`);
  return `
  <section class="an-card" id="ml-vs-spread" aria-label="Moneyline vs spread comparison">
    <div class="an-hdr">
      <div>
        <div class="an-eye">MONEYLINE VS SPREAD · ${esc(ms.awayNick.toUpperCase())} AT ${esc(ms.homeNick.toUpperCase())}</div>
        <h2 class="an-h" style="border:0;padding:0;margin:4px 0 0">${esc(ms.awayNick)} vs ${esc(ms.homeNick)}: moneyline vs spread</h2>
      </div>
      <span class="an-pill ${ms.hasMarket ? "fav" : "even"}">${esc(ms.favorsWhich)}</span>
    </div>
    <div class="an-body">
      <p class="an-purpose"><b>${esc(ms.plainSpreadLine)}</b> Information only unless listed under Official Calls above.</p>
      <div class="two">
        <div class="km-box">
          <div class="km-subt">Moneyline Price Check</div>
          <div class="km-stats km-s2">
            <div><small>Leo Fair (${esc(ms.favNick)})</small><b>${esc(fmtA(ms.leoFairFav))} (${ms.favPct}%)</b></div>
            <div><small>Market (${esc(ms.favNick)})</small><b>${ms.hasMarket && ms.mktFavMl != null ? `${esc(fmtA(ms.mktFavMl))} (${ms.mktFavPct ?? "N/A"}%)` : "Not posted"}</b></div>
          </div>
          <div class="km-foot">${ms.mlEdgePts != null ? `Model vs market gap: ${ms.mlEdgePts >= 0 ? "+" : ""}${ms.mlEdgePts} percentage points (${esc(ms.dogNick)} fair ${esc(fmtA(ms.leoFairDog))}).` : `Fair underdog price for ${esc(ms.dogNick)}: ${esc(fmtA(ms.leoFairDog))} (${ms.dogPct}%).`}</div>
        </div>
        <div class="km-box">
          <div class="km-subt">Spread Margin Check</div>
          <div class="km-stats km-s2">
            <div><small>Leo Margin</small><b>${esc(ms.leoSpreadNick)} by ${esc(ms.leoMarginFav)}</b></div>
            <div><small>Market Spread</small><b>${ms.hasMarket && ms.mktSpreadHome != null ? (ms.mktSpreadHome === 0 ? "Pick em" : `${esc(ms.mktSpreadHome < 0 ? ms.homeNick : ms.awayNick)} by ${Math.abs(ms.mktSpreadHome)}`) : "Not posted"}</b></div>
          </div>
          <div class="km-foot">${ms.spreadLeanLine ? `Spread gap: ${ms.spreadGapPts} points leaning ${esc(ms.spreadLeanLine)}.` : "Spread gap updates automatically once opening spreads post."}</div>
        </div>
      </div>
      <div class="an-verdict"><b>Which Leo favors more:</b> ${esc(ms.favorsWhich)}. ${esc(ms.favorsDetail)}</div>
    </div>
  </section>`;
}

function focusStepUpsSection(g, b) {
  const su = b && b.stepUps;
  if (!su) return "";
  const totalOuts = (su.away.outs.length || 0) + (su.home.outs.length || 0);
  const totalDtd = (su.away.dtd.length || 0) + (su.home.dtd.length || 0);
  if (!totalOuts && !totalDtd) return "";
  const sideHtml = s => {
    const renderTbl = rows => `<div class="su-scroll"><table class="su-tbl"><thead><tr><th>Teammate</th><th class="num">MIN</th><th class="num">PTS</th><th class="num">FGA</th><th class="num">USG</th><th class="num">GP</th></tr></thead><tbody>`
      + rows.map(t => `<tr>
          <td><b>${esc(t.name)}</b></td>
          <td class="num">${t.minWith != null ? `${t.minWith} &rarr; ` : ""}<b>${t.minWithout}</b></td>
          <td class="num">${t.ptsWith != null ? `${t.ptsWith} &rarr; ` : ""}<b>${t.ptsWithout}</b></td>
          <td class="num">${t.fgaWith != null ? `${t.fgaWith} &rarr; ` : ""}<b>${t.fgaWithout}</b></td>
          <td class="num">${t.usgWith != null ? `${t.usgWith} &rarr; ` : ""}<b>${t.usgWithout}</b></td>
          <td class="num">${t.gamesWithout}</td>
        </tr>`).join("")
      + `</tbody></table></div>`;
    let blocks = "";
    if (s.outs.length >= 2 && s.combinedStepUps && s.combinedStepUps.rows && s.combinedStepUps.rows.length) {
      const outHeaders = s.outs.map(o =>
        `<div class="su-out-h" style="margin-bottom:4px"><b>${esc(o.name)}</b> <span class="tag">OUT</span> <span class="dim">${o.mpg} min${o.detail ? `, ${esc(o.detail)}` : ""}</span></div>`
      ).join("");
      const nW = +(String(s.combinedStepUps.basis || "").match(/(\d+)g without/) || [])[1];
      const small = Number.isFinite(nW) && nW < 5 ? ` <b style="color:#a12a2a">Small sample: ${nW} game${nW === 1 ? "" : "s"}.</b>` : "";
      blocks = `<div class="su-out">${outHeaders}<div class="dim" style="font-size:.74rem;margin:6px 0">What teammates averaged in past games with and without them (${esc(s.combinedStepUps.basis)}). These are past averages, not Leo&rsquo;s projection; Leo&rsquo;s numbers are in the leans.${small}</div>${renderTbl(s.combinedStepUps.rows)}</div>`;
    } else {
      blocks = s.outs.map(o => {
        const rows = o.stepUps.length
          ? renderTbl(o.stepUps)
          : `<p class="dim" style="margin:6px 0 0">${esc(o.note)}</p>`;
        return `<div class="su-out">
          <div class="su-out-h"><b>${esc(o.name)}</b> <span class="tag">OUT</span> <span class="dim">${o.mpg} min${o.detail ? `, ${esc(o.detail)}` : ""} &middot; ${o.gamesWithout}g without, ${o.gamesWith}g with${o.gamesWithout < 5 ? ` &middot; <b style="color:#a12a2a">small sample</b>` : ""} &middot; past averages, not Leo&rsquo;s projection</span></div>
          ${rows}
        </div>`;
      }).join("");
    }
    const dtdHtml = s.dtd.length
      ? `<div class="su-dtd" style="margin-top:10px;padding-top:8px;border-top:1px dashed var(--border);font-size:.82rem"><div class="dim" style="margin-bottom:4px"><b>Questionable / Game-time decisions</b> (excluded from step-up splits until ruled Out):</div>${s.dtd.map(d => {
          const lbl = String(d.status || "questionable").toUpperCase();
          return `<div style="margin:3px 0"><b>${esc(d.name)}</b> <span class="tag" style="background:rgba(201,168,76,.18);color:#7A5D14;border:1px solid rgba(201,168,76,.45)">${esc(lbl)}</span> <span class="dim">${d.mpg} min${d.detail ? `, ${esc(d.detail)}` : ""}</span></div>`;
        }).join("")}</div>`
      : "";
    return `<div class="km-box">
      <div class="km-subt">${esc(s.nick)}</div>
      ${blocks || `<p class="dim" style="margin:6px 0 0">No key starters officially ruled out.</p>`}
      ${dtdHtml}
    </div>`;
  };
  return `
  <section class="an-card" id="step-ups" aria-label="Who is out and who steps up">
    <div class="an-hdr">
      <div>
        <div class="an-eye">INJURIES &amp; ROTATION SPLITS · 2026-27 BOX SCORES</div>
        <h2 class="an-h" style="border:0;padding:0;margin:4px 0 0">Who is out and who steps up</h2>
      </div>
      <span class="an-pill fav">${totalOuts} KEY OUT${totalDtd ? ` · ${totalDtd} Q` : ""}</span>
    </div>
    <div class="an-body">
      <p class="an-purpose"><b>From Leo&rsquo;s 2026-27 box scores:</b> Only players with an official NBA <b>Out</b> status appear in step-up splits (Questionable and Doubtful players are labeled separately and excluded). For each starter ruled out, the table shows active teammates whose minutes, points, shot attempts (FGA), and usage proxy (FGA + 0.44 &times; FTA) rose in games without that player this season (before &rarr; after).</p>
      <div class="two">${sideHtml(su.away)}${sideHtml(su.home)}</div>
    </div>
  </section>`;
}

function focusRefereesSection(g, b) {
  const rf = b && b.refs;
  if (!rf) return "";
  const NA = URLS.nick(g.away, g.away_name), NH = URLS.nick(g.home, g.home_name);
  if (!rf.assigned) {
    return `
    <section class="an-card" id="referees" aria-label="NBA referee crew">
      <div class="an-hdr">
        <div>
          <div class="an-eye">OFFICIATING CREW · ${esc(NA.toUpperCase())} AT ${esc(NH.toUpperCase())}</div>
          <h2 class="an-h" style="border:0;padding:0;margin:4px 0 0">Referee crew &amp; whistle numbers</h2>
        </div>
        <span class="an-pill even">POSTS ~9AM ET</span>
      </div>
      <div class="an-body">
        <p class="an-purpose" style="margin-bottom:0"><b>Crew posts about 9am ET.</b> Once the league posts tonight&rsquo;s three officials, this section automatically fills each referee&rsquo;s home win rate, over rate, fouls and free throws per game versus league average (${rf.leagueAvg.avg_fouls} fouls, ${rf.leagueAvg.avg_fta} FTA), and sample size. <a href="/nba/referees/">Browse all NBA referees &rarr;</a></p>
      </div>
    </section>`;
  }
  const rows = rf.officials.map(o => `<tr>
    <td><b>${esc(o.name)}</b>${o.isChief ? ' <span class="vl-mkt">CHIEF</span>' : ""}${o.smallSample ? ' <span class="vl-badge">SMALL SAMPLE</span>' : ""}</td>
    <td class="num">${o.n}</td>
    <td class="num">${o.homeWinPct != null ? `<b>${o.homeWinPct}%</b>` : "N/A"}${o.homeMl ? ` <span class="dim">(${esc(o.homeMl)})</span>` : ""}</td>
    <td class="num">${o.overPct != null ? `<b>${o.overPct}%</b>` : "N/A"}${o.overUnder ? ` <span class="dim">(${esc(o.overUnder)})</span>` : ""}</td>
    <td class="num">${o.avgFouls != null ? `${o.avgFouls} <span class="dim">(${o.foulsDelta >= 0 ? "+" : ""}${o.foulsDelta})</span>` : "N/A"}</td>
    <td class="num">${o.avgFta != null ? `${o.avgFta} <span class="dim">(${o.ftaDelta >= 0 ? "+" : ""}${o.ftaDelta})</span>` : "N/A"}</td>
  </tr>`).join("");
  return `
  <section class="an-card" id="referees" aria-label="NBA referee crew">
    <div class="an-hdr">
      <div>
        <div class="an-eye">OFFICIATING CREW · ${esc(NA.toUpperCase())} AT ${esc(NH.toUpperCase())}</div>
        <h2 class="an-h" style="border:0;padding:0;margin:4px 0 0">Referee crew &amp; whistle numbers</h2>
      </div>
      <span class="an-pill fav">CHIEF: ${esc(rf.crewChief.toUpperCase())}</span>
    </div>
    <div class="an-body">
      <p class="an-purpose"><b>League baseline:</b> ${rf.leagueAvg.avg_fouls} fouls and ${rf.leagueAvg.avg_fta} free throws per game across Leo&rsquo;s tracked NBA box scores. Officials under 50 games are marked <b>Small sample</b>. <a href="/nba/referees/">Full NBA referee hub &rarr;</a></p>
      <div class="card tbl" style="box-shadow:none"><table>
        <thead><tr><th>Official</th><th class="num">Games</th><th class="num">Home Win %</th><th class="num">Over %</th><th class="num">Fouls (vs avg)</th><th class="num">FTA (vs avg)</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </div>
  </section>`;
}

function focusH2hProfileSection(g, b) {
  const h2 = b && b.h2h;
  if (!h2) return "";
  const sideCard = (s, splitLbl, splitVal) => `<div class="km-box">
    <div class="km-subt">${esc(s.nick)} (${esc(s.record)})</div>
    <div class="km-stats">
      <div><small>Off Rtg</small><b>${s.offRtg != null ? esc(s.offRtg) : "N/A"}</b></div>
      <div><small>Def Rtg</small><b>${s.defRtg != null ? esc(s.defRtg) : "N/A"}</b></div>
      <div><small>Last 10</small><b>${esc(s.last10)}</b></div>
      <div><small>${esc(splitLbl)}</small><b>${esc(splitVal)}</b></div>
    </div>
    <div class="km-foot">Home ${esc(s.homeRec)} &middot; Road ${esc(s.roadRec)}${s.pace != null ? ` &middot; Proj pace ${esc(s.pace)}` : ""}</div>
  </div>`;
  const meetHtml = h2.meetings.length
    ? `<div class="card tbl" style="box-shadow:none;margin-top:12px"><table>
        <thead><tr><th>2026-27 Meeting</th><th>Score</th><th>Spread Cover</th></tr></thead>
        <tbody>${h2.meetings.map(m => `<tr><td>${esc(m.date)}</td><td><b>${esc(m.score)}</b></td><td>${esc(m.cover)}</td></tr>`).join("")}</tbody>
      </table></div>`
    : `<p class="dim" style="margin:10px 0 0">First meeting between the ${esc(h2.awayNick)} and ${esc(h2.homeNick)} in the 2026-27 season.</p>`;
  return `
  <section class="an-card" id="h2h-profile" aria-label="Head to head and season ratings profile">
    <div class="an-hdr">
      <div>
        <div class="an-eye">HEAD TO HEAD &amp; TEAM RATINGS · 2026-27 SEASON</div>
        <h2 class="an-h" style="border:0;padding:0;margin:4px 0 0">${esc(h2.awayNick)} vs ${esc(h2.homeNick)}: ratings, pace &amp; meetings</h2>
      </div>
      <span class="an-pill even">${h2.meetings.length ? `${h2.meetings.length} MEETING${h2.meetings.length === 1 ? "" : "S"}` : "FIRST MEETING"}</span>
    </div>
    <div class="an-body">
      <div class="two">${sideCard(h2.away, "Road", h2.away.roadRec)}${sideCard(h2.home, "Home", h2.home.homeRec)}</div>
      ${meetHtml}
    </div>
  </section>`;
}

function nbaFinalTopBanner(g, res) {
  if (!res || res.home_score == null || res.away_score == null) return "";
  const NA = URLS.nick(g.away, g.away_name), NH = URLS.nick(g.home, g.home_name);
  const L = g.leo || {};
  const fav = L.p_home >= 0.5 ? NH : NA;
  const favPct = Math.round(Math.max(L.p_home || 0.5, 1 - (L.p_home || 0.5)) * 100);
  const gradeTxt = res.pick_result && !res.pick_replay
    ? `Official Leo Pick ${URLS.nick(res.pick_team)} (${PKS.fmtPrice(res.pick_price)}): ${res.pick_result === "win" ? "Won" : res.pick_result === "push" ? "Push" : "Lost"} (${res.pick_units > 0 ? "+" : ""}${(+res.pick_units).toFixed(2)}u).`
    : `No official moneyline pick. Leo had the ${fav} at ${favPct}%.`;
  return `<section class="fin-ban" id="final-top" aria-label="Final game result">
    <div class="fin-row">
      <div>
        <span class="fin-eye">FINAL RESULT &middot; ${esc(g.date)}</span>
        <div class="fin-score">${esc(NA)} ${res.away_score}, ${esc(NH)} ${res.home_score}</div>
        <div class="fin-grade">${esc(gradeTxt)}</div>
      </div>
      <div class="fin-links">
        <a class="fin-btn gold" href="/nba/scoreboard/">Tonight&rsquo;s NBA card &rarr;</a>
        <a class="fin-btn" href="/nba/matchups/">All NBA matchups &rarr;</a>
      </div>
    </div>
  </section>`;
}

function nbaDirectAnswerBox(g) {
  const L = g.leo || {}, mk = g.market || {};
  const NA = URLS.nick(g.away, g.away_name), NH = URLS.nick(g.home, g.home_name);
  const favHome = (L.p_home ?? 0.5) >= 0.5;
  const favNick = favHome ? NH : NA, dogNick = favHome ? NA : NH;
  const favPct = Math.round(Math.max(L.p_home ?? 0.5, 1 - (L.p_home ?? 0.5)) * 100);
  const mktP = mk.p_home != null ? Math.round((favHome ? mk.p_home : (1 - mk.p_home)) * 100) : null;
  const mktTxt = mktP != null ? ` The market implies ${mktP}% for the ${favNick}.` : "";
  const pk = (L.pick !== undefined) ? L.pick : PKS.pickForGame(g);
  const callTxt = pk && pk.ok
    ? ` Official Leo Pick: ${URLS.nick(pk.team, pk.team === g.home ? g.home_name : g.away_name)} moneyline (${PKS.fmtPrice(pk.price)}).`
    : (pk && pk.early ? " Official Leo Picks post after the 5pm ET injury report." : " No official moneyline call on this game.");
  const mg = L.home_margin != null ? Math.abs(L.home_margin).toFixed(1) : null;
  const mgTxt = mg ? ` by ${mg} points` : "";
  return `<section class="ans-box" id="direct-answer" aria-label="Direct prediction summary">
    <b>Who wins ${esc(NA)} vs ${esc(NH)}?</b> Leo gives the ${esc(favNick)} a ${favPct}% win chance${esc(mgTxt)} against the ${esc(dogNick)}.${esc(mktTxt)}${esc(callTxt)}
  </section>`;
}

/* Storyline block for focus games (Lynold 2026-12-19: each focus game gets its own enriched page).
   Copy lives in data/nba/spotlights.json by game id; Leo's numbers stay in the live sections. */
const NBA_SPOTLIGHTS = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data/nba/spotlights.json"), "utf8")); } catch (e) { return {}; } })();
function nbaStorySection(g) {
  const sp = NBA_SPOTLIGHTS[String(g.game_id)];
  if (!sp || !Array.isArray(sp.sections) || !sp.sections.length) return "";
  const secs = sp.sections.map(x => `<div class="story-sec"><h3>${esc(x.heading)}</h3><p>${esc(x.body)}</p></div>`).join("");
  return `<section class="story" id="storyline" aria-label="Game storyline">
    <p class="story-eye">${esc(sp.eyebrow || "Game spotlight")}</p>
    <h2 class="story-h">${esc(sp.headline || "")}</h2>
    ${secs}
  </section>`;
}

function nbaTopSignupBar(g) {
  const NA = URLS.nick(g.away, g.away_name), NH = URLS.nick(g.home, g.home_name);
  return `<section class="top-su leo-conv" id="signup" aria-label="Free NBA card sign up">
    <div class="top-su-txt">
      <b>Get Leo&rsquo;s free NBA card before tipoff</b>
      <span>${esc(NA)} vs ${esc(NH)} final read, leans &amp; live tracker by email. Free, graded in public.</span>
    </div>
    <form class="lydia-signup-form top-su-form" data-list="free-preview" data-slot="matchup-top" data-thanks="You&rsquo;re on the list. Leo&rsquo;s free NBA card arrives before tipoff.">
      <input type="email" name="email" required placeholder="Enter your email" aria-label="Email address">
      <input type="hidden" name="bot-field">
      <button type="submit">Send Free Card &rarr;</button>
    </form>
  </section>`;
}

const NBA_GAME_TRENDS = (() => {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, "data/trends/nba-game-trends.json"), "utf8"));
    return (d && d.games) || d || {};
  } catch (e) { return {}; }
})();

function nbaGameTrendsSection(g) {
  const list = NBA_GAME_TRENDS && g && g.game_id ? NBA_GAME_TRENDS[String(g.game_id)] : null;
  if (!Array.isArray(list) || !list.length) return "";
  const top = list.slice(0, 3);
  const NA = URLS.nick(g.away, g.away_name), NH = URLS.nick(g.home, g.home_name);
  const mktLab = m => m === "over" ? "Over" : m === "under" ? "Under" : m === "ml" ? "ML" : "ATS";
  const rows = top.map(t => {
    const decided = (+t.w || 0) + (+t.l || 0);
    const smallNote = decided < 50 ? " · Small sample" : "";
    const rec = `${t.w}-${t.l}${t.p ? `-${t.p}` : ""}`;
    const badge = t.badge || URLS.nick(t.team, t.team === g.home ? g.home_name : g.away_name);
    return `<article class="tr-item">
      <div class="tr-top">
        <span class="vl-mkt">${esc(badge)}</span>
        <span class="tr-pct">${esc(t.pct)}% ${esc(mktLab(t.market))}</span>
      </div>
      <h3 class="tr-title">${esc(t.title)}</h3>
      <div class="tr-rec"><b>${esc(rec)}</b> (${decided} decided games${esc(smallNote)})</div>
      <a class="tr-link" href="${esc(t.url || "/nba/trends/")}">Explore trend &rarr;</a>
    </article>`;
  }).join("");
  return `<section class="an-card" id="game-trends" aria-label="Historical trends for this game">
    <div class="an-hdr">
      <div>
        <span class="an-eye">LEO TRENDS &middot; ${esc(NA.toUpperCase())} AT ${esc(NH.toUpperCase())}</span>
        <h2 class="an-h">Trends for this game</h2>
      </div>
      <span class="an-pill even">PAST RESULTS &middot; NOT PREDICTIONS</span>
    </div>
    <div class="an-body">
      <p class="an-purpose"><b>Past results, not predictions:</b> These are the strongest historical NBA trends (2025-26 to 2026-27) that fit this matchup. Leo never uses trends in its model or official calls. <a href="/nba/trends/">Build your own trend &rarr;</a></p>
      <div class="tr-grid">${rows}</div>
    </div>
  </section>`;
}

// The game's own share card (drawn by scripts/render-share-cards.js) instead of the plain Leo card, so an X link to a
// matchup page never shows the general preview (Lynold, Dec 15: "i never want to see this general preview ever again").
function shareImage(g) {
  const f = g && g.game_id ? `img/share/game-nba-${g.game_id}.jpg` : "";
  if (f && fs.existsSync(path.join(ROOT, f))) return `https://ndhorizon.com/${f}`;
  const dated = g && g.date ? `img/share/nba-night-${g.date}.png` : "";
  if (dated && fs.existsSync(path.join(ROOT, dated))) return `https://ndhorizon.com/${dated}`;
  try {
    const files = fs.readdirSync(path.join(ROOT, "img/share")).filter(x => /^nba-night-\d{4}-\d{2}-\d{2}\.png$/.test(x)).sort();
    if (files.length) return `https://ndhorizon.com/img/share/${files[files.length - 1]}`;
  } catch (_) {}
  return "https://ndhorizon.com/img/share/nba-props-2026-12-20.jpg";
}


// Shared game card (handoffs/2026-12-18-game-card-prototype.md).
const GC = require("./lib/game-card");
function sharedGameCardNba(g) {
  try {
    if (!g.leo || g.leo.early && g.leo.home_margin == null) return "";
    const props = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data/nba/prop-picks", `${g.date}.json`), "utf8")).calls || []; } catch (e) { return []; } })()
      .filter(c => String(c.game_id) === String(g.game_id))
      .map(c => `${c.player} ${c.side === "under" ? "Under" : "Over"} ${c.line} ${({ pts: "points", reb: "rebounds", ast: "assists", pra: "points, rebounds and assists", "3pm": "threes" })[c.market] || c.market}`);
    return `<div style="margin:14px 0">${GC.renderCard(GC.fromNbaGame(g, null, { extraCalls: props }), { showLink: false })}</div>`;
  } catch (e) { console.log("  shared card skipped on " + g.game_id + ": " + e.message); return ""; }
}
/* Previous / next game of the same night (Lynold, Dec 20: "i want to be able to go from game to game on
   the scoreboard / match up pages for that day"). Dated pages link dated pages; evergreen pages link evergreen pages. */
const _dayGames = new Map();
function dayGames(date) {
  if (!_dayGames.has(date)) {
    let list = [];
    try { list = (JSON.parse(fs.readFileSync(path.join(DIR, `picks-${date}.json`), "utf8")).games || [])
      .filter(x => x.leo && x.away && x.home && !/^tbd$/i.test(x.away) && !/^tbd$/i.test(x.home))
      .sort((a, b) => String(a.tip_utc || "").localeCompare(String(b.tip_utc || "")) || String(a.game_id).localeCompare(String(b.game_id))); } catch (e) {}
    _dayGames.set(date, list);
  }
  return _dayGames.get(date);
}
function dayNavHtml(g, evergreen) {
  const list = dayGames(g.date), i = list.findIndex(x => String(x.game_id) === String(g.game_id));
  if (i < 0 || list.length < 2) return "";
  const href = x => evergreen ? URLS.matchupUrl(x.away, x.home, x.away_name, x.home_name) : URLS.gamePath(x);
  const lab = x => `${URLS.nick(x.away, x.away_name)} at ${URLS.nick(x.home, x.home_name)}`;
  const t = x => x.tip_utc ? new Date(x.tip_utc).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) : "";
  const prev = list[i - 1], next = list[i + 1];
  const a = (x, dir) => x ? `<a class="dn-a ${dir}" href="${esc(href(x))}"><small>${dir === "prev" ? "&larr; Previous game" : "Next game &rarr;"}</small><b>${esc(lab(x))}</b><span>${esc(t(x))}</span></a>` : `<span class="dn-a ${dir} off"></span>`;
  return `<nav class="day-nav" aria-label="Other games this night">${a(prev, "prev")}<span class="dn-mid">Game ${i + 1} of ${list.length}<br><a href="/nba/scoreboard/?d=${esc(String(g.date).slice(5, 7) + String(g.date).slice(8, 10))}">All games</a></span>${a(next, "next")}</nav>`;
}

function page(g, res, opts = {}) {
  const evergreen = !!opts.evergreen;
  const canonicalPath = opts.canonicalPath || URLS.matchupUrl(g.away, g.home, g.away_name, g.home_name);
  const canonicalUrl = `https://ndhorizon.com${canonicalPath}`;
  // Option A clean consolidation: never combine noindex + cross-URL canonical on active games.
  // Dated NBA pages carry rel="canonical" -> /nba/matchups/<pair>/ and stay excluded from sitemap.xml
  // automatically via sitemap.js; markStaleGames() archives them with noindex,follow 7 days post-tip.
  const noindex = !!opts.noindex;
  const genAt = opts.generatedAt || GEN;
  const L = g.leo, mk = g.market || {}, H = g.home, A = g.away;
  const OCC = SEO.occasion("NBA", g.date);   // "Christmas Day" (competitor review, 2026-11-25)
  const title = `${nick(g.away_name)} vs ${nick(g.home_name)} Prediction, Spread and Odds${OCC ? ": " + OCC + "," : ","} ${new Date(g.date + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })} | Leo by ND Horizon`;
  // Lead the search snippet with Leo's pick, not always the home team (growth runner audit, 2026-12-19).
  const _homeFav = Number(L.p_home) >= 0.5;
  const desc = `Leo gives the ${_homeFav ? g.home_name : g.away_name} a ${pct(_homeFav ? L.p_home : 1 - L.p_home)} chance to beat the ${_homeFav ? g.away_name : g.home_name}. Leo's spread ${H} ${WHY.leoLine(g) === 0 ? "PK" : sgn(WHY.leoLine(g))}, injury report, form and key players.`;
  // Same winner or not, by how much, and Leo's side (shared with the card and email).
  const LS = WHY.leoLine(g), GS = WHY.gapShown(g);
  const NM = COPY.names(g), NA = URLS.nick(A, g.away_name), NH = URLS.nick(H, g.home_name), lbl = c => URLS.nick(c, c === H ? g.home_name : g.away_name);
  const gapTxt = esc(NM(WHY.compare(g, MODEL.lean_edge_pts || 4)));
  const PT = PKS.pickText(g);
  const leanTxt = (PT ? (PT.ok ? `<div class="lean">${esc(NM(PT.line))}</div>` : `<p class="gapread">${esc(NM(PT.line))}</p>`) : "")
    + (!g.completed && SW.line(g) ? `<p class="gapread"><b>${esc(SW.line(g))}</b></p>` : "");   // HO-0097
  const FAQ = EX.faqItems(g, res);
  const lede = COPY.opening(g, { sched: SCHED, lostCoef: MODEL.coef && MODEL.coef.lost_d });
  const FB = officialLeanBundle(g, FOCUS.getGameFocusBundle(g));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<script async src="https://www.googletagmanager.com/gtag/js?id=G-XVWTMDNBJK"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','G-XVWTMDNBJK');</script>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="article"><meta property="og:site_name" content="New Dawn Horizon">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonicalUrl}"><meta property="og:image" content="${shareImage(g)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${shareImage(g)}">
<link rel="canonical" href="${canonicalUrl}">${noindex ? '\n<meta name="robots" content="noindex, follow">' : ""}
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/live-props.css">
<link rel="stylesheet" href="/css/game-card.css">
<style>
.mx{max-width:900px;margin:0 auto;padding:26px 16px 40px}
.mx h1{font-size:clamp(1.5rem,4vw,2.2rem);margin:6px 0 4px}
.mx h2{font-size:1.1rem;margin:26px 0 8px;padding-bottom:6px;border-bottom:1.5px solid var(--border)}
.dim{color:var(--text-dim);font-size:.86rem}
.eyebrow{font-size:.7rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--gold-deep)}
.hdr{display:flex;align-items:center;justify-content:space-between;gap:12px;background:var(--bg-card);border:1px solid var(--border);border-radius:16px;padding:16px;margin:14px 0}
.tm{display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center;flex:1}
.tm img{width:58px;height:58px;object-fit:contain}
.tm b{font-size:.95rem}.tm .p{font-size:1.5rem;font-weight:800}
.mid{text-align:center;font-size:.8rem;color:var(--text-dim)}
.boxes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.box{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:11px 12px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.box .l{font-size:.64rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--text-dim)}
.box .v{font-size:1.15rem;font-weight:800;margin-top:3px}.box .s{font-size:.76rem;color:var(--text-dim)}
.lean{margin-top:10px;background:rgba(47,110,74,.1);border:1px solid rgba(47,110,74,.35);border-radius:10px;padding:9px 12px;font-size:.88rem}
.two{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.tbl{overflow-x:auto}.tbl tr.dnp td{color:var(--text-dim)}.tbl tr.tot td{border-top:2px solid var(--border);font-weight:700}.st5{font-size:.62rem;font-weight:800;color:var(--text-dim)}
.card.tbl{padding:0;overflow-x:auto}
.card table{width:100%;border-collapse:collapse;font-size:.86rem}
.card th,.card td{padding:8px 10px;border-bottom:1px solid var(--border);text-align:left}
.card th{font-size:.68rem;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim)}
.card td.num{text-align:right;white-space:nowrap}
.card tr.total td{border-bottom:0;background:var(--bg-elev)}
.tag{display:inline-block;padding:0 6px;border-radius:999px;font-size:.66rem;font-weight:800;background:var(--bg-elev);border:1px solid var(--border);color:var(--danger)}
ul.inj,ul.last5{margin:6px 0 0;padding-left:18px;font-size:.86rem;line-height:1.6}
.ok{color:var(--good);font-weight:800}.no{color:var(--danger);font-weight:800}
.why{padding:12px 16px}.why ol{margin:6px 0 8px;padding-left:20px;line-height:1.6;font-size:.9rem}.why p{margin:6px 0}
.final{padding:14px 16px}.final .score{font-size:1.25rem;font-weight:800;margin:0 0 6px}
.lede{font-size:1rem;line-height:1.6;margin:10px 0 4px}
.stk{background:var(--bg-elev);border:1px solid var(--border);border-left:3px solid var(--gold,#C9A84C);border-radius:10px;padding:10px 13px;margin:12px 0 0;font-size:.92rem;line-height:1.5}
.moved{margin:10px 0 0;padding:8px 12px;border-left:3px solid var(--gold,#C9A84C);font-size:.92rem;line-height:1.5}
.lede2{font-size:.9rem;line-height:1.55;margin:6px 0 4px;color:var(--text-dim)}
.final p{margin:0 0 8px;line-height:1.55}
.final ul{margin:0;padding-left:18px;line-height:1.6;font-size:.9rem}
.cmp td{text-align:center;width:28%;white-space:nowrap}.cmp th{text-align:center}.cmp tbody th{font-size:.78rem;text-transform:none;letter-spacing:0;color:var(--text)}.cmp tbody th span{display:block;font-weight:400;font-size:.68rem;color:var(--text-dim)}.cmp td.lead{font-weight:800}
.nfl-signup{display:grid;grid-template-columns:1.2fr 1fr;gap:14px;align-items:center;background:#1A2535;color:#F5F0E8;border:1px solid #1A2535;border-top:3px solid #C9A84C;border-radius:16px;padding:18px 20px;margin:26px 0 8px;box-shadow:0 10px 26px rgba(26,37,53,.14)}
.nfl-signup b{color:#fff;font-size:1.05rem;display:block}
.nfl-signup p{margin:4px 0 0;color:rgba(245,240,232,.84);font-size:.86rem}
.nfl-signup form{display:flex;gap:8px;flex-wrap:wrap}.nfl-signup input[type=email]{flex:1 1 170px;min-width:0;padding:10px 13px;border:0;border-radius:10px;background:#fff;color:#1A2535}
.nfl-signup .btn,.nfl-signup button[type=submit]{background:#C9A84C;color:#141D29;border:0;border-radius:10px;padding:10px 18px;font-weight:900;cursor:pointer;white-space:nowrap}
.nfl-signup .signup-terms{grid-column:1 / -1;color:rgba(245,240,232,.78)!important;margin-top:2px!important}
.nfl-signup .signup-terms a{color:#E4C878!important;text-decoration:underline}
.an-card{background:var(--bg-card);border:1px solid var(--border);border-radius:18px;overflow:hidden;box-shadow:0 8px 24px rgba(26,37,53,.09);margin:24px 0 10px}
.an-hdr{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#1A2535;color:#F5F0E8;padding:15px 18px 14px;border-top:4px solid #C9A84C}
.an-eye{font-size:.66rem;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:#E4C878}
.an-h{font-family:"EB Garamond",Georgia,serif;font-size:clamp(1.28rem,3.4vw,1.58rem);line-height:1.18;color:#fff;font-weight:600}
.an-pill{font-size:.7rem;font-weight:900;letter-spacing:.05em;text-transform:uppercase;padding:5px 11px;border-radius:999px;white-space:nowrap}
.an-pill.fav{background:#C9A84C;color:#141D29}
.an-pill.dog{background:rgba(248,113,113,.2);color:#FECACA;border:1px solid rgba(248,113,113,.45)}
.an-pill.even{background:rgba(245,240,232,.14);color:#F5F0E8;border:1px solid rgba(245,240,232,.28)}
.an-body{padding:16px 18px 18px}
.an-purpose{margin:0 0 14px;padding:10px 13px;background:#FBF5E4;border:1px solid #E7D8AC;border-left:4px solid #C9A84C;border-radius:10px;font-size:.87rem;line-height:1.52;color:#1A2535}
.an-purpose b{color:#1A2535}
.an-lenses{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin:0 0 14px}
.an-lens{background:var(--bg-elev);border:1px solid var(--border);border-radius:12px;padding:11px 13px}
.an-lt{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:5px}
.an-lt b{font-size:.84rem;color:var(--text)}
.an-lens p{margin:0;font-size:.83rem;line-height:1.5;color:var(--text-dim)}
.an-verdict{margin-top:14px;padding:11px 14px;border-radius:12px;background:#1A2535;color:#F5F0E8;font-size:.86rem;line-height:1.52}
.an-verdict b{color:#E8CF86}
@media(max-width:620px){.an-body{padding:14px}.an-hdr{padding:13px 14px}}
.case-card{background:var(--bg-card);border:1px solid var(--border);border-top:4px solid #C9A84C;border-radius:18px;padding:20px 20px 18px;margin:20px 0 12px;box-shadow:0 8px 24px rgba(26,37,53,.09)}
.case-eye{margin:0;font-size:.68rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#8A6816}
.case-h{font-family:"EB Garamond",Georgia,serif;font-size:clamp(1.38rem,3.6vw,1.72rem);line-height:1.2;color:var(--text)}
.case-sub{margin:0 0 12px;color:var(--text-dim);font-size:.9rem;line-height:1.5}
.case-cons{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:9px 13px;border-radius:11px;font-size:.82rem;margin:0 0 14px}
.case-cons.agree{background:#E8F5EE;border:1px solid #2F6E4A;color:#144229}
.case-cons.split{background:#FBF5E4;border:1px solid #C9A84C;color:#4A3E24}
.case-cons b{font-weight:900;text-transform:uppercase;letter-spacing:.05em;font-size:.73rem}
.case-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media(max-width:720px){.case-grid{grid-template-columns:1fr}}
.case-item{background:var(--bg-elev);border:1px solid var(--border);border-radius:13px;padding:12px 14px}
.case-it-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px}
.case-it-top b{font-size:.88rem;color:var(--text)}
.case-pill{font-size:.66rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;padding:2px 8px;border-radius:999px;white-space:nowrap}
.case-pill.fav{background:#1A2535;color:#E8CF86}
.case-pill.dog{background:rgba(180,35,24,.12);color:#9B1C1C;border:1px solid rgba(180,35,24,.28)}
.case-pill.even{background:var(--bg-card);color:var(--text-dim);border:1px solid var(--border)}
.case-item p{margin:0;font-size:.86rem;line-height:1.52;color:var(--text-dim)}
.case-risk{margin-top:14px;padding:13px 15px;border-radius:13px;background:#FDF7ED;border:1px solid #E7D8AC;border-left:4px solid #B45309}
.case-risk-h{font-size:.73rem;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:#92400E;margin-bottom:6px}
.case-risk ul{margin:0;padding-left:18px;font-size:.86rem;line-height:1.55;color:#4A3E24}
.case-risk li+li{margin-top:4px}
.case-verdict{margin-top:12px;padding:11px 14px;border-radius:12px;background:#1A2535;color:#F5F0E8;font-size:.85rem;line-height:1.5}
.case-verdict b{color:#E8CF86}
.sc-col{background:var(--bg-elev);border:1px solid var(--border);border-radius:13px;padding:12px 14px}
.sc-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:2px}
.sc-tm{display:flex;align-items:center;gap:8px;font-size:.96rem}
.sc-tm img{width:26px;height:26px;object-fit:contain}
.sc-pts{font-size:1.35rem;font-weight:900;color:#1A2535;font-variant-numeric:tabular-nums}
.sc-pts small{font-size:.66rem;font-weight:700;text-transform:uppercase;color:var(--text-dim)}
.sc-eq{font-size:.74rem;font-weight:700;color:#8A6816;margin-bottom:8px}
.sc-tbl{width:100%;border-collapse:collapse;font-size:.82rem}
.sc-tbl td{padding:5px 2px;border-top:1px solid var(--border);color:var(--text-dim)}
.sc-tbl td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--text)}
.sc-tbl tr.tot td{border-top:2px solid var(--border);font-weight:800;color:var(--text);padding-top:7px}
${MV.CSS}
.vl-card{background:var(--bg-card);border:1px solid var(--border);border-radius:18px;overflow:hidden;box-shadow:0 10px 28px rgba(26,37,53,.11);margin:24px 0 18px}
.vl-hdr{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#1A2535;color:#F5F0E8;padding:16px 18px;border-top:4px solid #C9A84C}
.vl-eye{font-size:.66rem;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:#E4C878}
.vl-h{font-family:"EB Garamond",Georgia,serif;font-size:clamp(1.32rem,3.6vw,1.65rem);line-height:1.18;color:#fff;font-weight:600}
.vl-hdr-r{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.vl-pill{font-size:.66rem;font-weight:900;letter-spacing:.06em;text-transform:uppercase;padding:5px 10px;border-radius:999px;background:rgba(201,168,76,.18);color:#F3DC96;border:1px solid rgba(201,168,76,.48);white-space:nowrap}
.vl-hdr .card-share-btn{background:#C9A84C;color:#141D29;border:none;font-weight:800}
.vl-hdr .card-share-btn:hover{background:#D9BC64}
.vl-body{padding:16px 18px 18px}
.vl-disc{margin:0 0 14px;padding:10px 13px;background:#FBF5E4;border:1px solid #E7D8AC;border-left:4px solid #C9A84C;border-radius:10px;font-size:.85rem;line-height:1.5;color:#1A2535}
.vl-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px}
.vl-item{background:var(--bg-elev);border:1px solid var(--border);border-radius:14px;padding:13px 14px;display:flex;flex-direction:column;text-align:center}
.vl-item.early{border-style:dashed}
.vl-top{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px}
.vl-mkt{font-size:.62rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#1A2535;background:#E9E1CF;padding:3px 8px;border-radius:999px}
.vl-badge{font-size:.58rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:#6E5617;background:#FBF2D6;border:1px solid #E5CE8B;padding:2px 7px;border-radius:999px;white-space:nowrap}
.vl-title{font-family:"EB Garamond",Georgia,serif;font-size:1.14rem;line-height:1.2;margin:2px 0 2px;color:var(--text);font-weight:700}
.vl-sub{font-size:.74rem;color:var(--text-dim);margin-bottom:8px}
.vl-nums{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:8px 0 10px;padding:8px 6px;background:var(--bg-card);border:1px solid var(--border);border-radius:10px}
.vl-num small{display:block;font-size:.62rem;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim);margin-bottom:2px}
.vl-num b{display:block;font-size:.85rem;color:var(--text);font-variant-numeric:tabular-nums}
.vl-num.gap b{color:#2F6E4A}
.vl-item.early .vl-num.gap b{color:#7A6222}
.vl-note{margin:auto 0 0;font-size:.78rem;line-height:1.45;color:var(--text-dim)}
.km-box{background:var(--bg-elev);border:1px solid var(--border);border-radius:14px;padding:13px 14px}
.km-box{min-width:0;max-width:100%}
.km-subt{font-size:.76rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#1A2535;margin-bottom:10px}
.km-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;text-align:center;background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:9px 6px}
.km-stats.km-s2{grid-template-columns:repeat(2,1fr)}
.km-stats small{display:block;font-size:.62rem;text-transform:uppercase;letter-spacing:.05em;color:var(--text-dim);margin-bottom:2px}
.km-stats b{display:block;font-size:.88rem;color:var(--text);font-variant-numeric:tabular-nums}
.km-foot{margin-top:9px;font-size:.77rem;color:var(--text-dim);text-align:center;line-height:1.45}
.su-out+.su-out{margin-top:12px;padding-top:12px;border-top:1px solid var(--border)}
.su-out-h{font-size:.85rem;margin-bottom:6px;line-height:1.4;overflow-wrap:anywhere}
.su-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;max-width:100%;background:var(--bg-card);border:1px solid var(--border);border-radius:8px}
.su-tbl{width:100%;min-width:440px;border-collapse:collapse;font-size:.76rem;background:var(--bg-card);border:0}
.su-tbl th,.su-tbl td{padding:6px 6px;border-bottom:1px solid var(--border);text-align:left}
.su-tbl th{font-size:.6rem;text-transform:uppercase;letter-spacing:.05em;color:var(--text-dim);background:var(--bg-elev);white-space:nowrap}
.su-tbl td.num,.su-tbl th.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.su-tbl tbody tr:last-child td{border-bottom:0}
@media(max-width:700px){.two,.nfl-signup{grid-template-columns:1fr}.boxes{grid-template-columns:1fr 1fr}.km-stats{grid-template-columns:repeat(2,1fr)}.vl-body{padding:13px}.vl-hdr{padding:13px 14px}}
.fin-ban{background:#1A2535;color:#F5F0E8;border-top:4px solid #C9A84C;border-radius:16px;padding:16px 18px;margin:0 0 14px;box-shadow:0 8px 24px rgba(26,37,53,.14)}
.fin-row{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
.fin-eye{font-size:.66rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#E4C878}
.fin-score{font-family:"EB Garamond",Georgia,serif;font-size:clamp(1.35rem,3.8vw,1.8rem);font-weight:700;color:#fff;margin:3px 0}
.fin-grade{font-size:.86rem;color:rgba(245,240,232,.88)}
.fin-links{display:flex;gap:8px;flex-wrap:wrap}
.fin-btn{display:inline-block;padding:8px 13px;border-radius:10px;background:rgba(245,240,232,.12);color:#F5F0E8;border:1px solid rgba(245,240,232,.28);font-size:.8rem;font-weight:700;text-decoration:none}
.fin-btn.gold{background:#C9A84C;color:#141D29;border-color:#C9A84C;font-weight:800}
.ans-box{margin:12px 0;padding:12px 15px;background:#FBF5E4;border:1px solid #E7D8AC;border-left:4px solid #C9A84C;border-radius:12px;font-size:.92rem;line-height:1.55;color:#1A2535}
.top-su{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;border-radius:14px;padding:13px 16px;margin:12px 0 14px;box-shadow:0 8px 20px rgba(26,37,53,.12)}
.top-su-txt b{display:block;color:#fff;font-size:.96rem}
.top-su-txt span{display:block;color:rgba(245,240,232,.82);font-size:.8rem;margin-top:2px}
.top-su-form{display:flex;gap:8px;flex:1 1 260px;max-width:420px}
.top-su-form input[type=email]{flex:1 1 150px;min-width:0;padding:9px 12px;border:0;border-radius:9px;background:#fff;color:#1A2535;font-size:.86rem}
.top-su-form button[type=submit]{background:#C9A84C;color:#141D29;border:0;border-radius:9px;padding:9px 15px;font-weight:900;font-size:.84rem;cursor:pointer;white-space:nowrap}
.full-bd{margin:24px 0 16px;border:1px solid var(--border);border-radius:16px;background:var(--bg-card);overflow:hidden}
.full-bd>summary{cursor:pointer;list-style:none;padding:15px 18px;background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;font-weight:800;font-size:.94rem;display:flex;align-items:center;justify-content:space-between;gap:10px}
.full-bd>summary::-webkit-details-marker{display:none}
.full-bd>summary::after{content:"Expand +";font-size:.74rem;text-transform:uppercase;letter-spacing:.08em;color:#E4C878;background:rgba(201,168,76,.16);padding:4px 10px;border-radius:999px;white-space:nowrap}
.full-bd[open]>summary::after{content:"Collapse -"}
.full-bd-in{padding:12px 16px 18px}
.tr-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(235px,1fr));gap:12px}
.tr-item{background:var(--bg-elev);border:1px solid var(--border);border-radius:13px;padding:13px 14px;display:flex;flex-direction:column;gap:6px}
.tr-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
.tr-pct{font-size:.76rem;font-weight:900;color:#1A2535;font-variant-numeric:tabular-nums}
.tr-title{font-family:"EB Garamond",Georgia,serif;font-size:1.1rem;line-height:1.25;margin:2px 0;color:var(--text)}
.tr-rec{font-size:.8rem;color:var(--text-dim)}
.tr-rec b{color:var(--text)}
.tr-link{margin-top:auto;font-size:.8rem;font-weight:800;color:#8A6816;text-decoration:none}
@media(max-width:620px){.top-su-form{max-width:none}.full-bd-in{padding:10px 10px 14px}}
.day-nav{display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:stretch;margin:10px 0 12px}
.dn-a{display:flex;flex-direction:column;gap:1px;background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:8px 11px;text-decoration:none;color:var(--text);min-width:0}
.dn-a:hover{border-color:#C9A84C;text-decoration:none}
.dn-a.next{text-align:right}
.dn-a.off{background:transparent;border-color:transparent}
.dn-a small{font-size:.68rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:#8A6816}
.dn-a b{font-size:.9rem;line-height:1.25;overflow:hidden;text-overflow:ellipsis}
.dn-a span{font-size:.76rem;color:var(--text-dim)}
.dn-mid{align-self:center;text-align:center;font-size:.74rem;color:var(--text-dim);line-height:1.4;background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:5px 8px}
@media(max-width:520px){.dn-a b{font-size:.82rem}.dn-mid{font-size:.68rem}}
.story{background:linear-gradient(160deg,#1A2535 0%,#141D2B 75%,#2a2a22 100%);color:#F5F0E8;border-radius:18px;padding:18px 16px 8px;margin:14px 0 16px;border-top:3px solid #C9A84C}
.story-eye{margin:0 0 4px;font-size:.72rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#C9A84C}
.story-h{margin:0 0 10px;font-family:"EB Garamond",Georgia,serif;font-size:1.35rem;line-height:1.2;color:#F5F0E8}
.story-sec{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:11px 13px;margin:0 0 10px}
.story-sec h3{margin:0 0 4px;font-size:.82rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#C9A84C}
.story-sec p{margin:0;font-size:.92rem;line-height:1.5;color:#E8E2D6}
</style>
${require("./lib/game-page-seo").jsonLd({sport:"NBA",url:canonicalPath,title,description:desc,startIso:g.tip_utc?new Date(g.tip_utc).toISOString().replace(".000Z","Z"):null,homeName:g.home_name,awayName:g.away_name,venue:g.venue,completed:!!(g.completed||res),modified:g.public_at||genAt||undefined,faq:FAQ})}
</head>
<body>
${staticNav("nba")}
<main class="mx">
  ${nbaFinalTopBanner(g, res)}
  <p class="eyebrow"><a href="/nba/scoreboard/">NBA</a> &middot; ${esc(longDate(g.date))} &middot; ${esc(tip(g.tip_utc))}${g.venue ? " &middot; " + esc(g.venue) : ""}${g.early ? " &middot; <b>Early read</b>" : ""}</p>
  ${dayNavHtml(g, evergreen)}
  <h1>${esc(g.away_name)} vs ${esc(g.home_name)}: ${OCC ? esc(OCC) + " " : ""}Prediction and Odds</h1>
  ${SEO.byline(g.public_at || genAt, HOW)}
  ${(c => c && !g.public_at ? `<p class="moved">${esc(c.text)}</p>` : "")(RC.change(g, { nick: (a, n) => URLS.nick(a, n) }))}
  ${latestNote(g)}

  ${analysis(g, res)}
  ${nbaDirectAnswerBox(g)}
  ${nbaTopSignupBar(g)}
  ${nbaStorySection(g)}
  ${SEO.jumpBar([["pick", "Pick"], ["vs-line", "Props vs Line"], ["ml-vs-spread", "ML vs Spread"], ["step-ups", "Who Steps Up"], ["referees", "Referees"], ["h2h-profile", "Head to Head"], NBA_GAME_TRENDS[String(g.game_id)] && NBA_GAME_TRENDS[String(g.game_id)].length ? ["game-trends", "Trends"] : null, ["why", "Why Leo Picked"], ["numbers", "Leo's numbers"], g.leo && g.leo.projected && g.leo.projected.breakdown ? ["scoring-breakdown", "Scoring Math"] : null, res ? ["box", "Box score"] : null, MV.models(g) ? ["models", "Models"] : null, ["injuries", "Injuries"], ["stats", "Stats"], ["form", "Form"], ["players", "Players"], opts.historyHtml ? ["archive", "Archive"] : null, ["faq", "FAQ"]])}
  ${finalBlock(g, res)}
  ${focusPropLeansSection(g, FB)}
  ${focusMlVsSpreadSection(g, FB)}
  ${focusStepUpsSection(g, FB)}
  ${focusRefereesSection(g, FB)}
  ${focusH2hProfileSection(g, FB)}
  ${nbaGameTrendsSection(g)}
  <details class="full-bd" id="full-breakdown">
    <summary>Read the full breakdown (Why Leo Picked, Scoring Math, Margin Drivers, Models, Injuries, Form &amp; Key Players)</summary>
    <div class="full-bd-in">
      ${whyBlock(g)}
      ${EX.h2hRest(g)}
      <h2 id="numbers">${esc(NA)} vs ${esc(NH)}: Leo&rsquo;s numbers</h2>
      <div class="hdr">
        ${(() => { const hp = Math.round(L.p_home * 100), ap = 100 - hp; return `<div class="tm"><img src="${logo(A)}" alt="" onerror="this.style.visibility='hidden'"><b>${esc(g.away_name)}</b><span class="p">${ap}%</span><span class="dim">Leo win chance</span></div>
        <div class="mid">at</div>
        <div class="tm"><img src="${logo(H)}" alt="" onerror="this.style.visibility='hidden'"><b>${esc(g.home_name)}</b><span class="p">${hp}%</span><span class="dim">Leo win chance</span></div>`; })()}
      </div>
      <div class="boxes">
        <div class="box"><div class="l">Leo spread</div><div class="v">${esc(require("./lib/nba-why").favLine(g, LS, lbl))}</div><div class="s">Leo projected margin</div></div>
        <div class="box"><div class="l">Market line</div><div class="v">${mk.home_spread == null ? "&mdash;" : esc(require("./lib/nba-why").favLine(g, mk.home_spread, lbl))}</div><div class="s">Moneyline ${esc(NA)} ${am(mk.away_ml)}, ${esc(NH)} ${am(mk.home_ml)}</div></div>
      </div>
      ${WHY.projScore(g) ? `<p class="gapread">Projected score: ${esc(NA)} ${WHY.projScore(g).away}, ${esc(NH)} ${WHY.projScore(g).home}, total ${WHY.projScore(g).total} (<a href="${HOW}#total">information only</a>).</p>` : ""}
      ${!g.completed && SW.line(g) ? `<p class="gapread"><b>${esc(SW.line(g))}</b></p>` : ""}
      ${lede.length ? `<p class="lede">${lede.slice(0, lede.indexOf(null)).map(esc).join(" ")}</p><p class="lede2">${lede.slice(lede.indexOf(null) + 1).map(esc).join(" ")}</p>` : ""}
      <p style="margin:6px 0 0;font-size:.92rem">Every game this season: <a href="/nba/teams/${URLS.slugify(URLS.nick(g.away))}/">${esc(URLS.nick(g.away, g.away_name))} team page</a> &middot; <a href="/nba/teams/${URLS.slugify(URLS.nick(g.home))}/">${esc(URLS.nick(g.home, g.home_name))} team page</a> &middot; <a href="/nba/matchups/">All NBA matchups</a></p>
      ${boxBlock(g, res)}
      ${scoringBlock(g)}
      ${partsTable(g)}
      ${MV.section(g, { name: c => URLS.nick(c, c === g.home ? g.home_name : g.away_name), record: ENS_REC, results: "/nba/results/#ensemble", how: HOW })}

      <h2 id="injuries">${esc(NA)} vs ${esc(NH)} injuries</h2>
      <div class="two"><div><b>${esc(g.away_name)}</b>${injuries(g, "away")}</div><div><b>${esc(g.home_name)}</b>${injuries(g, "home")}</div></div>

      ${EX.statTable(g)}

      <h2 id="form">${esc(NA)} and ${esc(NH)} form</h2>
      <div class="two"><div><b>${esc(g.away_name)}</b>${formBlock(g, "away")}</div><div><b>${esc(g.home_name)}</b>${formBlock(g, "home")}</div></div>

      <h2 id="players">${esc(NA)} and ${esc(NH)} key players</h2>
      <div class="two"><div><b>${esc(g.away_name)}</b>${playersBlock(g, "away")}</div><div><b>${esc(g.home_name)}</b>${playersBlock(g, "home")}</div></div>
    </div>
  </details>

  ${opts.historyHtml || ""}

  ${require("./lib/game-page-seo").faqHtml(FAQ, `${NA} vs ${NH} FAQ`)}

  <div class="nfl-signup leo-conv" id="free-card">
    <div>
      <b>Get ${esc(NA)} at ${esc(NH)} Final Read &amp; Free NBA Card</b>
      <div class="leo-proof-strip" data-leo-proof-strip="nba"></div>
      <p>Pre-tip win probabilities, Leo’s Leans, injury adjustments, and referee context before tipoff. Free, zero spam.</p>
    </div>
    <form class="lydia-signup-form" data-list="free-preview" data-thanks="You&rsquo;re on the list. Tonight&rsquo;s free NBA &amp; NFL card arrives before tip or kickoff.">
      <input type="email" name="email" required placeholder="Enter your email" aria-label="Email address">
      <input type="hidden" name="bot-field">
      <button class="btn blue" type="submit">Send Free Card &rarr;</button>
    </form>
    <div style="grid-column:1 / -1;font-size:.75rem;color:rgba(245,240,232,.78)">Want every call&rsquo;s reasoning &amp; morning miss reviews? <a href="/membership/#samples" style="color:#F5F0E8;font-weight:700;text-decoration:underline">Read a Member Brief sample</a> &middot; <a href="/membership/#join" style="color:#E4C878;font-weight:800;text-decoration:none">Start 7-day free trial ($0 for 7 days, then $10/wk) &rarr;</a></div>
  </div>
${require("./lib/game-page-seo").relatedLinks({sport:"NBA",root:ROOT,slug:slug(g),away:g.away,home:g.home,teamSlug:a=>URLS.slugify(URLS.nick(a)),teamUrl:a=>"/nba/teams/"+URLS.slugify(URLS.nick(a))+"/",awayName:g.away_name,homeName:g.home_name,featured:[`/nba/predictions/${g.date}/`,`${new Date(g.date+"T12:00:00Z").toLocaleDateString("en-US",{month:"long",day:"numeric",timeZone:"UTC"})} NBA slate`,""],hubs:[["/nba/tools/player-props/","NBA player props"],["/nba/matchups/","All NBA matchups"],["/nba/scoreboard/","Scoreboard"],["/nba/previews/","Picks"],["/nba/results/","Results"],["/nba/stats/","Stats"]]})}
</main>
${staticFooter()}<script src="/js/app.js"></script><script src="/js/live-props.js"></script><script src="/js/card-share.js"></script><script>renderNav("/nba/scoreboard/"); renderFooter();
(function(){
  function openBreakdownFor(hash){
    if(!hash||hash.length<2) return;
    var el=document.getElementById(hash.slice(1));
    var bd=document.getElementById("full-breakdown");
    if(el&&bd&&bd.contains(el)&&!bd.open){ bd.open=true; setTimeout(function(){ el.scrollIntoView({behavior:"smooth"}); }, 40); }
  }
  document.addEventListener("click",function(e){
    var a=e.target&&e.target.closest&&e.target.closest('a[href^="#"]');
    if(a) openBreakdownFor(a.getAttribute("href"));
  });
  if(location.hash) openBreakdownFor(location.hash);
})();
(function(){
  const propCalls = ${JSON.stringify(nbaPropsForGame(g).map(c => ({ ...c, tip_utc: c.tip_utc || g.tip_utc }))).replace(/</g, "\\u003c")};
  const fadeCalls = ${JSON.stringify(nbaFadesForGame(g).map(c => ({ ...c, tip_utc: c.tip_utc || g.tip_utc }))).replace(/</g, "\\u003c")};
  const leanCalls = ${JSON.stringify(((FB && FB.props && FB.props.items) || []).slice(0, 5).filter(p => p.line != null && p.market).map(p => ({ game_id: g.game_id, tip_utc: g.tip_utc, player: p.player, market: String(p.market).toLowerCase(), side: String(p.side || "over").toLowerCase(), line: Number(p.line), price: p.odds != null && Number.isFinite(Number(p.odds)) ? Number(p.odds) : null }))).replace(/</g, "\\u003c")};
  if (!window.LeoLiveProps || (!propCalls.length && !fadeCalls.length && !leanCalls.length)) return;
  if (propCalls.length) {
    LeoLiveProps.watchNba(propCalls, ({ byKey, summary }) => {
      const bar = document.getElementById("nba-game-live-bar");
      if (bar) bar.innerHTML = LeoLiveProps.nbaTallyBar(summary, { dark: true, alwaysShow: true });
      propCalls.forEach(c => {
        const k = LeoLiveProps.nbaKey(c);
        const slot = document.querySelector('[data-nba-live="' + k.replace(/"/g, '\\"') + '"]');
        if (slot) slot.innerHTML = LeoLiveProps.nbaCardMeter(c, byKey[k], { alwaysShow: true });
      });
    });
  }
  if (fadeCalls.length) {
    LeoLiveProps.watchNba(fadeCalls, ({ byKey, summary }) => {
      if (!propCalls.length) {
        const bar = document.getElementById("nba-game-live-bar");
        if (bar) bar.innerHTML = LeoLiveProps.nbaTallyBar(summary, { dark: true, alwaysShow: true });
      }
      fadeCalls.forEach(c => {
        const k = LeoLiveProps.nbaKey(c);
        const slot = document.querySelector('[data-nba-fade-live="' + k.replace(/"/g, '\\"') + '"]');
        if (slot) slot.innerHTML = LeoLiveProps.nbaCardMeter(c, byKey[k], { alwaysShow: true });
      });
    });
  }
  if (leanCalls.length) {
    LeoLiveProps.watchNba(leanCalls, ({ byKey, summary }) => {
      const bar = document.getElementById("nba-vs-line-live-bar");
      if (bar) bar.innerHTML = LeoLiveProps.nbaTallyBar(summary, { alwaysShow: true, hideUnits: ${leansOfficial(g) ? "false" : "true"}, label: ${JSON.stringify(leansOfficial(g) ? "LIVE LEANS TRACKER" : "LIVE LEANS TRACKER (NOT GRADED)")} });
      leanCalls.forEach(c => {
        const k = LeoLiveProps.nbaKey(c);
        const slot = document.querySelector('[data-nba-vl-live="' + k.replace(/"/g, '\\"') + '"]');
        if (slot) slot.innerHTML = LeoLiveProps.nbaCardMeter(c, byKey[k], { alwaysShow: true, hideUnits: ${leansOfficial(g) ? "false" : "true"} });
      });
    });
  }
})();
window.__leoShareMatchup = function(){
  if (!window.LeoCardShare) return;
  LeoCardShare.open(${JSON.stringify((() => {
    const done = res && res.home_score != null && res.away_score != null;
    const hp = L.p_home != null ? L.p_home : 0.5;
    const ap = 1 - hp;
    const pk = (L.pick !== undefined) ? L.pick : PKS.pickForGame(g);
    const cb = PKS.callBox(g);
    const propFile = path.join(DIR, "prop-picks", `${g.date}.json`);
    let gProps = [];
    try {
      const pd = JSON.parse(fs.readFileSync(propFile, "utf8"));
      gProps = (pd.calls || []).filter(c => String(c.game_id) === String(g.game_id)).map(c => ({
        kind: "nba", player: c.player, team: c.team || "",
        callText: (c.side === "under" ? "Under " : "Over ") + c.line + " " + String(c.market || "").toUpperCase(),
        price: c.price != null ? PKS.fmtPrice(c.price) : "",
        leoText: c.proj != null ? ("Leo " + c.proj) : "",
        statText: c.actual != null ? (c.actual + " " + String(c.market || "").toUpperCase()) : null,
        status: c.result === "W" ? "hit" : c.result === "L" ? "miss" : "pre",
        label: c.result === "W" ? "Hit" : c.result === "L" ? "Miss" : "Official Prop",
        clock: "", pct: c.result === "W" ? 100 : 0
      }));
    } catch (e) {}
    const ensH = L.ensemble && L.ensemble.p_home != null ? L.ensemble.p_home : null;
    const boxes = [
      { label: "Leo Spread", value: WHY.favLine(g, LS, lbl), sub: mk.home_spread != null ? ("Line " + H + " " + sgn(mk.home_spread)) : "" },
      { label: "Leo Pick", value: NM(cb.value), sub: NM(cb.sub) },
      { label: "Total", value: mk.total != null ? String(mk.total) : "\u2014", sub: "Market O/U" }
    ];
    return {
      sport: "nba",
      date: g.date || "",
      time: g.tip_utc ? new Date(g.tip_utc).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : "",
      venue: g.venue || "",
      state: done ? "post" : "pre",
      clock: done ? "Final" : "",
      away: { abbr: A, name: g.away_name || A, nick: NA, score: done ? res.away_score : null, ml: mk.away_ml != null ? PKS.fmtPrice(mk.away_ml) : "", leoPct: Math.round(ap * 100), logo: "/img/nba/" + encodeURIComponent(A) + ".png" },
      home: { abbr: H, name: g.home_name || H, nick: NH, score: done ? res.home_score : null, ml: mk.home_ml != null ? PKS.fmtPrice(mk.home_ml) : "", leoPct: Math.round(hp * 100), logo: "/img/nba/" + encodeURIComponent(H) + ".png" },
      ensAwayPct: ensH != null ? Math.round((1 - ensH) * 100) : null,
      ensHomePct: ensH != null ? Math.round(ensH * 100) : null,
      boxes,
      props: gProps,
      officialCallSummary: pk && pk.ok ? (URLS.nick(pk.team, pk.team === H ? g.home_name : g.away_name) + " ML " + PKS.fmtPrice(pk.price)) : null,
      matchupUrl: canonicalPath
    };
  })()).replace(/</g, "\\u003c")});
};
</script>
</body>
</html>
`;
}

let GEN = null;   // the card file's generated_at, for the byline when a game has no public read time
function main() {
  const RES = results();
  let n = 0;
  for (const date of DATES) {
    const f = path.join(DIR, `picks-${date}.json`);
    if (!fs.existsSync(f)) { console.log(`No NBA card for ${date}.`); continue; }
    const CARD = JSON.parse(fs.readFileSync(f, "utf8")); GEN = CARD.generated_at || null;
    for (const g of CARD.games) {
      if (!g.leo || !g.away || !g.home || /^tbd$/i.test(g.away) || /^tbd$/i.test(g.home) || /^tbd$/i.test(g.away_name || "") || /^tbd$/i.test(g.home_name || "")) continue;
      const dir = path.join(ROOT, "nba", slug(g));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "index.html"), SEO.withReadTime(page(g, RES[g.game_id], { evergreen: false, generatedAt: GEN })));
      n++;
    }
    try {
      const ff = FOCUS.writeFocusFeed(date, CARD.games);
      if (ff) console.log(`NBA focus /x-live/ feed (${date}): ${ff.count} section cards written.`);
    } catch (e) { console.warn(`  NBA focus feed NOT written: ${e.message}`); }
  }
  console.log(`NBA dated matchup archives: ${n} written for ${DATES.join(", ")}.`);
  // Option A: refresh evergreen canonical /nba/matchups/<pair>/ pages right after dated renders.
  try {
    const BM = require("./build-matchup-pages");
    if (typeof BM.nba === "function") console.log(`evergreen NBA matchups: ${BM.nba()}`);
  } catch (e) { console.warn(`  evergreen NBA matchups NOT written: ${e.message}`); }
  // Every page writer rebuilds sitemap.xml from the pages that exist (scripts/lib/sitemap.js).
  console.log(`sitemap.xml: ${require("./lib/sitemap").writeSitemap(ROOT)} pages`);
}

module.exports = { page };
if (require.main === module) main();
