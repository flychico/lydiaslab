/**
 * Game day reads: short written pieces that sit on matchup and player pages.
 *
 * Which games get one is set in data/nba/reads.json (keyed by ESPN game id).
 * Every number in the text is read from today's files when the page is built,
 * so the read follows the injury report and the line through the day.
 * No calls, no units and no record: projections and player status only.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..", "..");
const readJson = (p, fb = null) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8")); } catch (e) { return fb; } };
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slugify = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const norm = s => String(s || "").toLowerCase().replace(/[^a-z]/g, "");
const pct = p => `${Math.round(p * 100)}%`;
const f1 = v => (Math.round(v * 10) / 10).toFixed(1);
const nick = full => (/Trail Blazers$/.test(String(full || "")) ? "Trail Blazers" : String(full || "").split(" ").pop());
const andList = a => (a.length <= 1 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const shortDate = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const tipEt = utc => new Date(utc).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
const last = name => String(name || "").split(" ").slice(1).join(" ") || name;

function statusWord(raw) {
  const s = String(raw || "").toLowerCase();
  if (s === "out") return "out";
  if (s === "doubtful") return "doubtful";
  if (s === "questionable" || s === "day-to-day") return "questionable";
  if (s === "probable") return "probable";
  return "";
}

/** The story block for an NBA game, or null when the game has no read. */
function nbaStory(gameId, date) {
  const cfg = (readJson("data/nba/reads.json", {}) || {})[String(gameId)];
  if (!cfg || cfg.date !== date || !Array.isArray(cfg.players) || cfg.players.length !== 2) return null;
  const picks = readJson(`data/nba/picks-${date}.json`, {}) || {};
  const g = (picks.games || []).find(x => String(x.game_id) === String(gameId));
  const props = readJson(`data/nba/props-${date}.json`, {}) || {};
  const inj = readJson("data/nba/injuries-today.json", {}) || {};
  if (!g || !g.leo || !Array.isArray(props.players)) return null;
  const injOf = name => (inj.date === date ? (inj.players || []) : []).find(p => norm(p.name) === norm(name));
  const P = cfg.players.map(name => props.players.find(p => norm(p.player) === norm(name) && String(p.game_id) === String(gameId)));
  if (P.some(p => !p)) return null;

  const H = nick(g.home_name), A = nick(g.away_name);
  const homeFav = g.leo.p_home >= 0.5;
  const fav = homeFav ? H : A, favP = homeFav ? g.leo.p_home : g.leo.p_away, margin = Math.abs(g.leo.home_margin);
  const mk = g.market || {};
  const mkFavHome = mk.p_home != null ? mk.p_home >= 0.5 : null;
  let marketTxt = "";
  if (mk.p_home != null && mk.home_spread != null) {
    const mFav = mkFavHome ? H : A, mP = mkFavHome ? mk.p_home : 1 - mk.p_home;
    marketTxt = ` The market has the ${mFav} at ${pct(mP)} and favored by ${f1(Math.abs(mk.home_spread)).replace(/\.0$/, "")}.`;
  }
  const sections = [{
    heading: "The game",
    body: `${P[0].player} and the ${nick(P[0].home ? g.home_name : g.away_name)} meet ${P[1].player} and the ${nick(P[1].home ? g.home_name : g.away_name)} at ${tipEt(g.tip_utc)} ${g.venue ? `at ${g.venue}` : "tonight"}. Leo gives the ${fav} a ${pct(favP)} win chance and projects them to win by ${f1(margin)}.${marketTxt}`
  }];

  for (const p of P) {
    const row = injOf(p.player), st = statusWord(row && (row.official_status || row.status));
    const m = p.markets || {}, L = last(p.player);
    if (st === "out") {
      sections.push({ heading: `${p.player} tonight`, body: `${p.player} is listed out on the official injury report${row.detail ? ` (${row.detail})` : ""}, so Leo has no projection for him tonight.` });
      continue;
    }
    const statusTxt = st ? `${L} is listed ${st} on the official injury report${row.detail ? ` (${row.detail})` : ""}.` : `${L} is not on the official injury report.`;
    const bits = [];
    if (m.pts && m.reb && m.ast) bits.push(`Leo projects ${p.player} for ${f1(m.pts.proj)} points, ${f1(m.reb.proj)} rebounds and ${f1(m.ast.proj)} assists in ${f1(p.minutes)} minutes.`);
    if (m.pts && m.pts.line != null) bits.push(`His points line is ${m.pts.line}.`);
    if (m.pra && m.pra.line != null) bits.push(`For points, rebounds and assists together Leo has ${f1(m.pra.proj)} beside a line of ${m.pra.line}.`);
    if (m.pts && m.pts.l5_avg != null && m.pts.season_avg != null) bits.push(`He has averaged ${f1(m.pts.l5_avg)} points over his last 5 games and ${f1(m.pts.season_avg)} for the season.`);
    sections.push({ heading: `${p.player} tonight`, body: `${statusTxt} ${bits.join(" ")}` });
  }

  // The last time the two met this season, from each player's game log.
  const oppOf = p => p.opp;
  const meet = P.map(p => (p.log || []).filter(r => r[1] === oppOf(p)).pop());
  if (meet[0] && meet[1] && meet[0][0] === meet[1][0]) {
    const line = (p, r) => `${last(p.player)} had ${r[3]} points, ${r[4]} rebounds and ${r[5]} assists in ${r[2]} minutes`;
    sections.push({ heading: "The last meeting", body: `These teams last played on ${shortDate(meet[0][0])}. ${line(P[0], meet[0])}. ${line(P[1], meet[1])}.` });
  }

  const miss = (g.leo.missing || {});
  const listSide = (side, name) => {
    const rows = miss[side] || [];
    const out = rows.filter(r => statusWord(r.official_status || r.status) === "out").map(r => r.name);
    const q = rows.filter(r => ["questionable", "doubtful"].includes(statusWord(r.official_status || r.status))).map(r => r.name);
    const parts = [];
    if (out.length) parts.push(`${andList(out)} ${out.length > 1 ? "are" : "is"} out`);
    if (q.length) parts.push(`${andList(q)} ${q.length > 1 ? "are" : "is"} questionable or doubtful`);
    return parts.length ? `${name}: ${parts.join("; ")}.` : "";
  };
  const who = [listSide("home", H), listSide("away", A)].filter(Boolean).join(" ");
  if (who) sections.push({ heading: "Who else is out", body: `${who} Statuses follow the official injury report${inj.official_report_et ? ` (${inj.official_report_et.replace(/^0/, "").replace(/(AM|PM)$/, " $1")} ET)` : ""} and this page is rebuilt when it changes.` });

  return {
    eyebrow: cfg.eyebrow || "Saturday read",
    headline: cfg.headline || `${last(P[0].player)} Against ${last(P[1].player)}: Leo's Projections for ${A} at ${H}`,
    sections,
    player_slugs: (cfg.player_pages || []).map(String),
    matchup_url: cfg.matchup_url || ""
  };
}

/** The same read as a light panel for a player page, or "" when none applies. */
function nbaPlayerReadHtml(playerSlug, date) {
  const cfgs = readJson("data/nba/reads.json", {}) || {};
  for (const id of Object.keys(cfgs)) {
    const c = cfgs[id];
    if (!c || c.date !== date || !(c.player_pages || []).includes(playerSlug)) continue;
    const s = nbaStory(id, date);
    if (!s) continue;
    const secs = s.sections.map(x => `<h3 style="margin:12px 0 3px;font-size:.95rem">${esc(x.heading)}</h3><p style="margin:0;line-height:1.55">${esc(x.body)}</p>`).join("");
    return `
      <section class="panel" id="read" aria-label="Game read">
        <p class="eyebrow" style="margin:0 0 3px">${esc(s.eyebrow)}</p>
        <h2 style="margin:0 0 4px">${esc(s.headline)}</h2>
        ${secs}
        ${s.matchup_url ? `<p style="margin:12px 0 0"><a class="btn secondary" href="${esc(s.matchup_url)}">Full matchup page &rarr;</a></p>` : ""}
      </section>`;
  }
  return "";
}

/** Link card to a written NFL read for a game, or "" when there is none. */
function nflReadLinkHtml(gameId) {
  const idx = readJson("data/nfl/reads.json", {}) || {};
  const r = idx[String(gameId)];
  if (!r || !r.url || !fs.existsSync(path.join(ROOT, r.url.replace(/^\//, ""), "index.html"))) return "";
  return `<p class="read-link" style="margin:10px 0 14px;padding:11px 14px;border:1px solid #DFD4BC;border-left:4px solid #C9A84C;border-radius:12px;background:#FAF7F0;font-size:.93rem"><b>Leo&rsquo;s read:</b> <a href="${esc(r.url)}" style="color:#1A2535;font-weight:700">${esc(r.title)} &rarr;</a></p>`;
}

module.exports = { nbaStory, nbaPlayerReadHtml, nflReadLinkHtml, slugify };
