#!/usr/bin/env node
/**
 * Leo NBA daily card: win chance and Leo's spread for every game, with the
 * injury report as an input.
 *
 *   node scripts/generate-nba-slate.js [YYYY-MM-DD]     default: today, New York
 *
 * Reads
 *   sportsdataverse release CSVs   this season's results and player lines
 *   ESPN scoreboard                today's games, tip times, DraftKings lines,
 *                                  and the last few days' finals (the release
 *                                  files can trail by a day)
 *   ESPN injury report             who is out or day-to-day right now
 *   data/nba/model.json            coefficients and last season's ratings
 * Writes
 *   data/nba/picks-<date>.json, data/nba/picks-today.json
 *   data/nba/prediction-history.csv   append-only; one row per game per run,
 *                                     only while the game has not started.
 *                                     The last row before tip is the read
 *                                     of record that grading uses.
 *
 * The DraftKings line is shown beside Leo and used to grade Leo. It is never
 * an input. A "lean" is recorded when Leo and the spread are 4+ points apart;
 * it is a tracked test, not a bet (DEC-20261031-01).
 */
const fs = require("fs");
const path = require("path");
const M = require("./lib/nba-model");
const P = require("./lib/nba-points");
const { appendPreTipInjurySnapshot } = require("./lib/execution-odds");

const ROOT = path.join(__dirname, "..");
const DIR = path.join(ROOT, "data", "nba");
const HISTORY = path.join(DIR, "prediction-history.csv");
const HIST_COLS = ["captured_at", "date", "game_id", "kickoff_utc", "away", "home", "leo_home_margin", "leo_p_home",
  "mkt_home_spread", "home_ml", "away_ml", "lean_side", "lean_line", "edge_pts", "home_lost", "away_lost", "home_out", "away_out", "model_version",
  "home_spread_odds", "away_spread_odds",   // spread prices added 2026-11-02 for units (DEC-20261102-30)
  // Secondary models and the ensemble (Lynold, 2026-11-28; lib/nba-ensemble.js). Leo (single) above is unchanged.
  "elo_home_margin", "elo_p_home", "eff_home_margin", "eff_p_home", "ens_home_margin", "ens_p_home", "ens_pick_side", "ens_pick_price", "ens_version"];
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba";

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const DATE = (process.argv.slice(2).find(a => /^\d{4}-\d{2}-\d{2}$/.test(a))) || today();
// Early read (Lynold, 2026-11-24): the evening before, publish tomorrow's games so the pages can be indexed before
// game day. Win chances and spreads only: no Leo Pick, no price lock, no hold or gate, no prediction history (so it
// is never graded), and picks-today, injuries-today and slates.json are left alone. A game-day card replaces it.
const EARLY = process.argv.includes("--early");
const shift = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const num = v => { const x = parseFloat(String(v).replace(/^\+/, "")); return Number.isFinite(x) ? x : null; };
const r1 = v => v == null ? null : Math.round(v * 10) / 10;
const WHYL = require("./lib/nba-why");   // shown spread: .5 grid, rounded toward DraftKings (DEC-20261102-03)
const half = v => Math.round(v * 2) / 2;
const PK = require("./lib/nba-picks");   // Leo Pick rule: 60%+ and priced better than -230 (DEC-20261102-30)
const URLS = require("./lib/nba-urls");
const SW = require("./lib/nba-swing");   // day-to-day swing check (HO-0097, NBA-H36): flags only, never picks
const PUBLIC = require("./lib/nba-public-read");   // the published read is the graded one (Lynold, 2026-11-24)
const ENS = require("./lib/nba-ensemble");   // Elo model, Efficiency model and the ensemble (Lynold, 2026-11-28)
const LOCK = require("./lib/nba-pick-lock");   // one price per Leo Pick, locked at the first read that makes it (DEC-20261116-30)   // game page addresses (SEO-09, DEC-20261107-30)
const GC = require("./lib/game-card");
const RM_SHADOW = require("./lib/nba-roster-moves");         // shared cover_prob, over_prob, under_prob, market_p_home, reliability

/* New history columns are added once at the end of the header; old rows keep every value and get blanks. */
function upgradeHistory() {
  const lines = fs.readFileSync(HISTORY, "utf8").split(/\r?\n/).filter(Boolean);
  const head = lines[0].split(",");
  if (HIST_COLS.every(c => head.includes(c))) return;
  const rows = lines.slice(1).map(l => { const c = l.split(","); return Object.fromEntries(head.map((k, i) => [k, c[i] ?? ""])); });
  fs.writeFileSync(HISTORY, HIST_COLS.join(",") + "\n" + rows.map(o => HIST_COLS.map(c => String(o[c] ?? "")).join(",")).join("\n") + "\n");
  console.log("  history: new columns added (" + HIST_COLS.filter(c => !head.includes(c)).join(", ") + ")");
}

async function getJson(url, tries = 3) {
  // Tests only: NBA_FIXTURES=<dir> serves scoreboard_<yyyymmdd>.json and injuries.json from disk.
  if (process.env.NBA_FIXTURES) {
    const m = url.match(/dates=(\d{8})/), f = path.join(process.env.NBA_FIXTURES, m ? `scoreboard_${m[1]}.json` : "injuries.json");
    if (!fs.existsSync(f)) throw new Error("no fixture " + f);
    return JSON.parse(fs.readFileSync(f, "utf8"));
  }
  for (let i = 1; ; i++) {
    try { const r = await fetch(url, { headers: { "user-agent": "leo-nba/1.0" } }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
    catch (e) { if (i >= tries) throw new Error(url + ": " + e.message); await new Promise(s => setTimeout(s, 1500 * i)); }
  }
}

/** One scoreboard day -> plain game objects with the DraftKings line. */
async function scoreboard(date) {
  const j = await getJson(`${ESPN}/scoreboard?dates=${date.replace(/-/g, "")}`);
  return (j.events || []).filter(e => !e.season || e.season.type === 2 || e.season.slug === "regular-season").map(e => {
    const c = e.competitions[0], side = h => c.competitors.find(x => x.homeAway === h);
    const H = side("home"), A = side("away"), o = (c.odds || []).find(x => /draftkings/i.test(x.provider && x.provider.name || "")) || (c.odds || [])[0];
    let market = null;
    if (o) {
      const ps = o.pointSpread || {}, ml = o.moneyline || {};
      const homeSpread = num(ps.home && ps.home.close && ps.home.close.line) ?? (o.spread != null ? num(o.spread) : null);
      market = {
        provider: (o.provider && o.provider.name) || "DraftKings",
        home_spread: homeSpread,
        home_ml: num(ml.home && ml.home.close && ml.home.close.odds) ?? num(o.homeTeamOdds && o.homeTeamOdds.moneyLine),
        away_ml: num(ml.away && ml.away.close && ml.away.close.odds) ?? num(o.awayTeamOdds && o.awayTeamOdds.moneyLine),
        total: num(o.overUnder),
        // DraftKings price on each side of the spread (American odds), for lean units.
        home_spread_odds: num(ps.home && ps.home.close && ps.home.close.odds) ?? num(o.homeTeamOdds && o.homeTeamOdds.spreadOdds),
        away_spread_odds: num(ps.away && ps.away.close && ps.away.close.odds) ?? num(o.awayTeamOdds && o.awayTeamOdds.spreadOdds)
      };
      market.p_home = M.noVig(market.home_ml, market.away_ml);
    }
    const st = e.status && e.status.type || {};
    return {
      game_id: String(e.id), date, tip_utc: new Date(e.date).toISOString(), state: st.state, completed: !!st.completed, status: st.shortDetail || st.description || "",
      home: H.team.abbreviation, away: A.team.abbreviation, home_name: H.team.displayName, away_name: A.team.displayName,
      hs: num(H.score), as: num(A.score), neutral: !!c.neutralSite, venue: c.venue && c.venue.fullName || "", market
    };
  });
}

const OFF_INJ = require("./lib/nba-official-injuries");

async function injuries() {
  const j = await getJson(`${ESPN}/injuries`);
  const espnList = [];
  for (const t of j.injuries || []) for (const i of t.injuries || []) {
    const a = i.athlete || {}, href = ((a.links || [])[0] || {}).href || "", m = href.match(/\/id\/(\d+)/);
    const status = String(i.status || (i.type && i.type.description) || "").toLowerCase();
    espnList.push({
      id: m ? m[1] : "",
      name: a.displayName || "",
      team: a.team && a.team.abbreviation || "",
      status,
      detail: [i.details && i.details.type, i.details && i.details.detail].filter(Boolean).join(" "),
      short_comment: i.shortComment || "",
      updated: i.date || ""
    });
  }
  const officialDoc = process.env.NBA_FIXTURES ? null : await OFF_INJ.fetchOfficialNbaInjuries(DATE);
  const list = officialDoc ? OFF_INJ.reconcileInjuries(espnList, officialDoc, { targetDate: DATE }) : espnList.map(r => {
    const ref = OFF_INJ.refineFromEspnComment(r.status, r.short_comment);
    const repDate = OFF_INJ.etDateOf(r.updated);
    const isStale = !!(repDate && repDate < DATE);
    return ref.official_status === "available" ? null : { ...r, status: ref.status, official_status: ref.official_status, report_date: repDate, ...(isStale ? { stale: true } : {}), source: "espn_fallback" };
  }).filter(Boolean);
  // Roster moves (data/nba/roster-moves.json): a traded player is OUT for his old team, never "questionable"
  // (Lynold, 2026-12-19, Aaron Gordon). Overrides whatever ESPN still lists under the old team.
  try {
    const RM = JSON.parse(fs.readFileSync(path.join(DIR, "roster-moves.json"), "utf8"));
    for (const mv of RM.moves || []) {
      if (!mv.name || !mv.from || (mv.effective && mv.effective > DATE)) continue;
      const key = OFF_INJ.normName(mv.name);
      const detail = `Traded to the ${mv.to_name || mv.to}`;
      // Every row for him (ESPN and the official report can both list him), not just the first.
      const hits = list.filter(r => OFF_INJ.normName(r.name) === key && (r.team === mv.from || !r.team));
      for (const hit of hits) Object.assign(hit, { team: mv.from, status: "out", official_status: "out", detail, short_comment: detail, traded: true });
      if (!hits.length) list.push({ id: "", name: mv.name, team: mv.from, status: "out", official_status: "out", detail, short_comment: detail, updated: mv.effective || "", traded: true });
    }
  } catch (e) { /* no roster moves file */ }
  const byId = new Map(), byName = new Map();
  for (const row of list) {
    if (row.id) byId.set(row.id, row);
    byName.set(row.name.toLowerCase() + "|" + row.team, row);
    byName.set(OFF_INJ.normName(row.name) + "|" + row.team, row);
  }
  if (officialDoc) console.log(`NBA ${DATE}: reconciled injuries with official NBA report (${officialDoc.report_time_et} ET, ${officialDoc.submittedTeams.size} teams submitted, ${list.length} active entries)`);
  return {
    byId, byName, list,
    timestamp: j.timestamp || new Date().toISOString(),
    official_report_et: officialDoc ? officialDoc.report_time_et : null,
    submitted_teams: officialDoc ? [...officialDoc.submittedTeams].sort() : [],
    not_submitted_teams: officialDoc ? [...officialDoc.notSubmittedTeams].sort() : []
  };
}

function readHistory() {
  if (!fs.existsSync(HISTORY)) return [];
  const [head, ...lines] = fs.readFileSync(HISTORY, "utf8").split(/\r?\n/).filter(Boolean);
  const h = head.split(",");
  return lines.map(l => { const c = l.split(","); return Object.fromEntries(h.map((k, i) => [k, c[i] ?? ""])); });
}

(async () => {
  const model = JSON.parse(fs.readFileSync(path.join(DIR, "model.json"), "utf8"));
  const GATE = require("./lib/nba-pick-gate");
  let PRIOR = null; try { PRIOR = JSON.parse(fs.readFileSync(path.join(DIR, "prior-players.json"), "utf8")).values; } catch (e) { console.log("::warning::no prior-players.json; Pick Safety Gate off"); }
  const season = model.season;
  const slate = await scoreboard(DATE);
  console.log(`NBA ${DATE}: ${slate.length} games on the scoreboard`);
  fs.mkdirSync(DIR, { recursive: true });
  if (!slate.length) { console.log("No games. Nothing written."); return; }

  // Results so far: the release file, topped up with ESPN finals it lacks.
  const { games, players } = await M.loadSeason(season);
  const known = new Set(games.map(g => g.game_id));
  const upcoming = [];   // early reads 2+ days out: games scheduled before DATE that are not played yet (rest only)
  for (let k = 1; k <= 4; k++) {
    for (const g of await scoreboard(shift(DATE, -k)).catch(() => [])) {
      if (EARLY && !g.completed) upcoming.push({ date: g.date || shift(DATE, -k), home: g.home, away: g.away });
      if (g.completed && !known.has(g.game_id) && g.hs != null) { games.push({ game_id: g.game_id, date: g.date, home: g.home, away: g.away, hs: g.hs, as: g.as, margin: g.hs - g.as }); known.add(g.game_id); }
    }
  }
  games.sort((a, b) => a.date.localeCompare(b.date) || String(a.game_id).localeCompare(String(b.game_id)));
  const prev = games.filter(g => g.date < DATE);
  const teams = [...new Set([...Object.keys(model.prior_ratings), ...prev.flatMap(g => [g.home, g.away]), ...slate.flatMap(g => [g.home, g.away])])].sort();
  const isV3 = model.coef && model.coef.active_bpm_d != null;
  const injAdjMap = isV3 ? M.buildInjAdjMap(prev, players, DATE, model.prior_player_values || PRIOR) : null;
  const { r, hca } = M.ratings(prev, teams, model.prior_ratings, isV3 ? { luck3W: M.THREE_LUCK, useCap: true, injMap: injAdjMap } : { luck3W: 0.50, useCap: false, injMap: null });
  const top5Map = isV3 ? M.top5MinutesByGameTeam(players) : new Map();
  const lastDate = {};
  for (const g of prev) { lastDate[g.home] = g.date; lastDate[g.away] = g.date; }
  // An early read for a later day counts the games each team plays before it as already played (Lynold,
  // 2026-11-24: early pages 3 days ahead), so rest and back to backs are right. Ratings use finals only.
  for (const g of upcoming) for (const t of [g.home, g.away]) if (g.date < DATE && (!lastDate[t] || g.date > lastDate[t])) lastDate[t] = g.date;
  const regs = M.regulars(players, DATE, model.prior_player_values || PRIOR);
  const impacts = isV3 ? M.playerImpacts(players, DATE, model.prior_player_bpm || null) : null;
  // NBA-H08 + Option 1 (2026-12-09): Points-First Four-Factors Scoring Model (leo-nba-points-v2), display-only total + shadow margin. A failure never blocks the card.
  let PR = null, PM_V2 = null, PTS_STATE = null;
  try {
    const pmFile = path.join(DIR, "points-model.json");
    if (fs.existsSync(pmFile)) {
      const pm = JSON.parse(fs.readFileSync(pmFile, "utf8"));
      if (pm.model === P.MODEL_VERSION && pm.pace_coef && pm.off_coef) {
        PM_V2 = pm;
        const richPlayers = await P.loadRichPlayers(season, { maxAgeHours: 3 });
        const { injOffMap, injDefMap } = P.buildOffDefInjMaps(prev, richPlayers, DATE, pm.prior_profiles || null);
        const pTeams = [...new Set([...Object.keys((pm.priors && pm.priors.off) || {}), ...teams])].sort();
        const odp = P.fitOffDefPace(prev, pTeams, pm.priors || {}, { luck3W: 0.55, capPts: 20, injOffMap, injDefMap });
        const profByTeam = P.buildPlayerProfiles(richPlayers, DATE, pm.prior_profiles || null);
        PTS_STATE = { odp, profByTeam, prevGames: prev };
      } else {
        const tg = await P.loadTeamGames(season);
        PR = P.rate(tg.filter(g => g.date < DATE), [...new Set([...Object.keys((pm.priors && pm.priors.off) || {}), ...slate.flatMap(g => [g.home, g.away])])].sort(), pm.priors);
      }
    }
  } catch (e) { console.log("Projected score skipped: " + e.message); }
  // Secondary models (Lynold, 2026-11-28): Elo and efficiency state from this season's finals. Shown and graded
  // beside Leo (single); never changes Leo's number or pick. A failure here never blocks the card.
  let ENSM = null, ENS_STATE = null;
  try {
    ENSM = JSON.parse(fs.readFileSync(path.join(DIR, "ensemble-model.json"), "utf8"));
    if (ENSM.season !== season) throw new Error(`ensemble-model.json is for ${ENSM.season}, card is ${season}`);
    ENS_STATE = ENS.liveState(ENSM, games, await ENS.loadPossessions(season), DATE);
  } catch (e) { ENSM = null; console.log("Secondary models skipped: " + e.message); }
  const inj = await injuries();
  // A traded player's old-team row wins over his id row: ESPN files him under the new team by id
  // (Aaron Gordon showed as a Clippers day to day while Leo still counted him for Denver).
  let MOVES = [];
  try { MOVES = (JSON.parse(fs.readFileSync(path.join(DIR, "roster-moves.json"), "utf8")).moves || []).filter(mv => mv.name && mv.from && !(mv.effective && mv.effective > DATE)); } catch (e) {}
  const tradedRow = p => {
    const k = OFF_INJ.normName(p.name || "");
    const mv = MOVES.find(m => m.from === p.team && OFF_INJ.normName(m.name) === k);
    if (!mv) return null;
    const detail = `Traded to the ${mv.to_name || mv.to}`;
    return { id: p.id || "", name: p.name, team: p.team, status: "out", official_status: "out", detail, short_comment: detail, traded: true };
  };
  const statusOf = p => tradedRow(p) || inj.byId.get(p.id) || inj.byName.get(p.name.toLowerCase() + "|" + p.team) || inj.byName.get(OFF_INJ.normName(p.name) + "|" + p.team);
  console.log(`NBA ${DATE}: roster moves loaded: ${MOVES.map(m => m.name + " " + m.from + "->" + m.to).join(", ") || "none"}`);

  // Matchup context for the game pages: form, key players, the full injury list.
  const seasonPlayers = players.filter(p => p.date < DATE);
  // NBA-H43: minutes played yesterday (for day-to-day B2B sit probability weighting).
  const yestDate = new Date(Date.parse(DATE + "T12:00:00Z") - 864e5).toISOString().slice(0, 10);
  const minYestById = new Map();
  for (const p of seasonPlayers) {
    if (p.date === yestDate && p.played && p.minutes > 0) {
      minYestById.set(p.id, (minYestById.get(p.id) || 0) + p.minutes);
    }
  }
  function form(team) {
    const gs = prev.filter(g => g.home === team || g.away === team).map(g => {
      const home = g.home === team, pts = home ? g.hs : g.as, opp = home ? g.as : g.hs;
      return { date: g.date, opp: home ? g.away : g.home, home, pts, opp_pts: opp, won: pts > opp };
    });
    const w = gs.filter(x => x.won).length, avg = k => gs.length ? r1(gs.reduce((s, x) => s + x[k], 0) / gs.length) : null;
    return { wins: w, losses: gs.length - w, ppg: avg("pts"), opp_ppg: avg("opp_pts"), last5: gs.slice(-5).reverse() };
  }
  function keyPlayers(team) {
    const by = new Map();
    for (const p of seasonPlayers) { if (!by.has(p.id)) by.set(p.id, []); by.get(p.id).push(p); }
    const out = [];
    for (const [id, rows] of by) {
      if (rows[rows.length - 1].team !== team) continue;
      const mine = rows.filter(r => r.team === team && r.played); if (!mine.length) continue;
      const avg = k => r1(mine.reduce((s, r) => s + r[k], 0) / mine.length);
      const st = statusOf({ id, name: rows[0].name, team });
      out.push({ name: rows[0].name, gp: mine.length, mpg: avg("minutes"), ppg: avg("pts"), rpg: avg("reb"), apg: avg("ast"), status: st ? (st.official_status || st.status) : "" });
    }
    return out.sort((a, b) => b.mpg - a.mpg).slice(0, 8);
  }
  const teamInjuries = team => inj.list.filter(x => x.team === team).map(x => ({ name: x.name, status: x.status, official_status: x.official_status || x.status, detail: x.detail, source: x.source || "" }));

  const prevFile = path.join(DIR, `picks-${DATE}.json`);
  if (EARLY && fs.existsSync(prevFile) && !JSON.parse(fs.readFileSync(prevFile, "utf8")).early) { console.log(`NBA ${DATE}: game-day card already exists; early read skipped`); return; }
  const previous = fs.existsSync(prevFile) ? Object.fromEntries(JSON.parse(fs.readFileSync(prevFile, "utf8")).games.map(g => [g.game_id, g])) : {};
  // Load earliest non-null opening spread/ML for DATE (early-reads first, then prediction-history fallback) for Steam Guard.
  const openMarketByGame = new Map();
  try {
    const ef = path.join(DIR, "early-reads", `${DATE}.json`);
    if (fs.existsSync(ef)) {
      const edoc = JSON.parse(fs.readFileSync(ef, "utf8"));
      for (const rd of edoc.reads || []) {
        for (const eg of rd.games || []) {
          const gid = String(eg.game_id);
          if (openMarketByGame.has(gid)) continue;
          if (eg.home_spread != null || (eg.home_ml != null && eg.away_ml != null)) {
            openMarketByGame.set(gid, {
              home_spread: eg.home_spread ?? null,
              home_ml: eg.home_ml ?? null,
              away_ml: eg.away_ml ?? null,
              captured_at: rd.captured_at || null
            });
          }
        }
      }
    }
    for (const hr of readHistory()) {
      if (hr.date !== DATE) continue;
      const gid = String(hr.game_id);
      if (openMarketByGame.has(gid)) continue;
      if (hr.mkt_home_spread !== "" || (hr.home_ml !== "" && hr.away_ml !== "")) {
        openMarketByGame.set(gid, {
          home_spread: hr.mkt_home_spread !== "" ? num(hr.mkt_home_spread) : null,
          home_ml: hr.home_ml !== "" ? num(hr.home_ml) : null,
          away_ml: hr.away_ml !== "" ? num(hr.away_ml) : null,
          captured_at: hr.captured_at || null
        });
      }
    }
  } catch (e) { console.log(`NBA ${DATE}: open market lookup skipped (${e.message})`); }
  const now = new Date().toISOString();
  const out = [], hist = [];
  let locksChanged = false, publicChanged = false;
  for (const g of slate) {
    const started = g.state !== "pre" || g.tip_utc <= now;
    // Once a game tips, the card keeps the last read made before tip.
    if (started && previous[g.game_id] && previous[g.game_id].leo) {
      { const kept = { ...previous[g.game_id], state: g.state, completed: g.completed, status: g.status, hs: g.hs, as: g.as };
        kept.url = URLS.gamePath(kept); out.push(kept); }
      continue;
    }
    const ch = isV3 ? M.teamContext(prev, top5Map, g.home, DATE, upcoming) : null;
    const ca = isV3 ? M.teamContext(prev, top5Map, g.away, DATE, upcoming) : null;
    const rest = {
      home: ch ? { rest: ch.rest, b2b: ch.b2b } : M.restDays(lastDate[g.home], DATE),
      away: ca ? { rest: ca.rest, b2b: ca.b2b } : M.restDays(lastDate[g.away], DATE)
    };
    const f = {
      rating_diff: r[g.home] - r[g.away],
      b2b_d: rest.home.b2b - rest.away.b2b,
      rest_d: rest.home.rest - rest.away.rest
    };
    const miss = {}, actImpact = {}, sitFns = {};
    for (const side of ["home", "away"]) {
      const isB2b = !!rest[side].b2b;
      const sitFn = p => {
        const s = statusOf(p);
        return s ? M.statusWeight(s.official_status || s.status, { b2b: isB2b, minYest: minYestById.get(p.id) || 0, statusMap: model.status_weight }) : 0;
      };
      sitFns[side] = sitFn;
      miss[side] = M.lostValue(regs, g[side], sitFn);
      for (const r0 of regs) if (r0.team === g[side] && tradedRow(r0)) console.log(`  roster move: ${r0.name} counted out for ${g[side]} (weight ${sitFn(r0)})`);
      if (isV3) actImpact[side] = M.activeLineupImpact(impacts, g[side], sitFn);
    }
    f.lost_d = miss.home.lost - miss.away.lost;
    if (isV3) {
      f.active_bpm_d = actImpact.home - actImpact.away;
      f.heavy_b2b_d = ch.heavyB2b - ca.heavyB2b;
      f.load4d_d = ch.load4d - ca.load4d;
      f.tz_d = Math.abs((M.ARENA_TZ[g.home] || 0) - (M.ARENA_TZ[ch.prevLoc] || 0))
             - Math.abs((M.ARENA_TZ[g.home] || 0) - (M.ARENA_TZ[ca.prevLoc] || 0));
      f.orb_d = ch.orbD - ca.orbD;
      f.ftr_d = ch.ftrD - ca.ftrD;
      f.blowW_d = ch.blowW - ca.blowW;
    }
    const { margin, p_home } = M.predict(model, f);
    // Shadow-only (Monday rule review, Item 4): credit incoming traded players to their new team without touching live margin/p_home.
    let tradeShadow = null;
    if (MOVES.length) {
      try {
        const newTeamSit = side => p => {
          const st = inj.byId.get(p.id) || inj.byName.get(String(p.name || "").toLowerCase() + "|" + p.team);
          return st ? M.statusWeight(st.official_status || st.status, { b2b: !!rest[side].b2b, minYest: minYestById.get(p.id) || 0, statusMap: model.status_weight }) : 0;
        };
        const hc = RM_SHADOW.incomingCredit(g.home, DATE, MOVES, { regs, impacts, seasonPlayers, newTeamSitWeight: newTeamSit("home") });
        const ac = RM_SHADOW.incomingCredit(g.away, DATE, MOVES, { regs, impacts, seasonPlayers, newTeamSitWeight: newTeamSit("away") });
        tradeShadow = RM_SHADOW.shadowPredict(model, f, { margin, p_home }, hc, ac);
      } catch (e) { /* shadow only */ }
    }
    const openMk = openMarketByGame.get(String(g.game_id)) || null;
    if (g.market && openMk) g.market.open_market = openMk;
    const mk = g.market && g.market.home_spread != null ? g.market : null;
    // Points-First Four-Factors Scoring projection (display total + live shadow margin/win prob; never alters Leo v3 or Ensemble).
    let ptsV2 = null;
    if (PM_V2 && PTS_STATE && ch && ca) {
      try {
        ptsV2 = P.projectV2(PTS_STATE, PM_V2, {
          home: g.home, away: g.away, ch, ca,
          sitHome: sitFns.home, sitAway: sitFns.away,
          hLostV3: miss.home.lost, aLostV3: miss.away.lost,
          hActV3: actImpact.home || 0, aActV3: actImpact.away || 0
        });
      } catch (e) { console.log(`Points-First v2 skipped on ${g.game_id}: ${e.message}`); }
    }
    // Leo (single), the Elo model, the Efficiency model and their average. Same injury input as Leo.
    let models = null;
    if (ENSM) try {
      models = ENS.liveModels(ENSM, ENS_STATE, model.coef.lost_d, g, f, { home_margin: margin, p_home });
      if (ptsV2) {
        models.scoring = { home_margin: r1(ptsV2.scoring_margin), p_home: +ptsV2.scoring_p_home.toFixed(3), shadow: true };
      }
      if (!EARLY) { const ep = PK.pick({ p_home: models.ensemble.p_home, home_ml: g.market && g.market.home_ml, away_ml: g.market && g.market.away_ml, home: g.home, away: g.away, date: DATE, home_spread: g.market && g.market.home_spread, open_home_spread: openMk && openMk.home_spread, open_home_ml: openMk && openMk.home_ml, open_away_ml: openMk && openMk.away_ml });
        models.ensemble.pick = ep ? { side: ep.side, team: ep.team, p: +ep.p.toFixed(4), price: ep.price, ok: ep.ok, why: ep.why } : null; }
    } catch (e) { models = null; console.log(`Secondary models skipped on ${g.game_id}: ${e.message}`); }
    const edge = mk ? margin - (-mk.home_spread) : null;
    let lean = null;
    // Leans ended after PK.LEANS_UNTIL (Lynold, 2026-11-11). The gap (edge_pts) is still saved for study.
    if (PK.leansOn(DATE) && edge != null && Math.abs(edge) >= model.lean_edge_pts) {
      const side = edge > 0 ? "home" : "away";
      lean = { side, team: g[side], line: side === "home" ? mk.home_spread : -mk.home_spread, edge_pts: r1(Math.abs(edge)) };
    }
    const named = side => miss[side].missing.map(p => { const st = statusOf({ ...p, team: g[side] }) || {};
      return { ...p, status: st.status || "", official_status: st.official_status || st.status || "", detail: st.detail || "" }; });
    const c = model.coef;
    const parts = {
      home_court: r1(c.intercept),
      ratings: r1(c.rating_diff * f.rating_diff),
      back_to_back: r1(c.b2b_d * f.b2b_d),
      rest: r1((c.rest_d || 0) * f.rest_d),
      missing_players: r1(c.lost_d * f.lost_d),
      ...(isV3 ? {
        active_lineup: r1(c.active_bpm_d * f.active_bpm_d),
        workload: r1(c.heavy_b2b_d * f.heavy_b2b_d + c.load4d_d * f.load4d_d),
        jet_lag: r1(c.tz_d * f.tz_d),
        rebounding: r1(c.orb_d * f.orb_d),
        free_throws: r1(c.ftr_d * f.ftr_d),
        blowout_rest: r1(c.blowW_d * f.blowW_d)
      } : {})
    };
    const context = {};
    for (const side of ["home", "away"]) context[side] = { form: form(g[side]), players: keyPlayers(g[side]), injuries: teamInjuries(g[side]) };
    const projected = ptsV2 ? {
      model: ptsV2.model,
      total: Math.round(ptsV2.total_raw),
      home: Math.round((ptsV2.total_raw + margin) / 2),
      away: Math.round((ptsV2.total_raw - margin) / 2),
      pace: r1(ptsV2.pace),
      home_ortg: r1(ptsV2.home_ortg),
      away_ortg: r1(ptsV2.away_ortg),
      scoring_home: r1(ptsV2.home_pts_raw),
      scoring_away: r1(ptsV2.away_pts_raw),
      scoring_margin: r1(ptsV2.scoring_margin),
      scoring_p_home: +ptsV2.scoring_p_home.toFixed(3),
      breakdown: ptsV2.breakdown
    } : (PR ? (() => { const t = P.project(PR, g.home, g.away).total; return { total: Math.round(t), home: Math.round((t + margin) / 2), away: Math.round((t - margin) / 2) }; })() : null);
    const cardProbs = GC.computeProbs({
      sport: "nba",
      marginSd: model.resid_sd || GC.MODEL_SD.nba_margin,
      leoHomeMargin: margin,
      mktHomeMargin: mk && mk.home_spread != null ? -mk.home_spread : null,
      leoTotal: projected ? projected.total : null,
      mktTotal: g.market && g.market.total != null ? g.market.total : null,
      homeMl: g.market && g.market.home_ml,
      awayMl: g.market && g.market.away_ml,
      marketPHome: g.market && g.market.p_home
    });
    const game = {
      ...g, model_version: model.model_version, context,
      leo: {
        home_margin: r1(margin), home_spread: WHYL.leoLine({ leo: { home_margin: margin }, market: mk }), p_home: +p_home.toFixed(3), p_away: +(1 - p_home).toFixed(3),
        cover_prob: cardProbs.cover_prob, cover_side: cardProbs.cover_side, spread_diff: cardProbs.spread_diff,
        over_prob: cardProbs.over_prob, under_prob: cardProbs.under_prob, market_p_home: cardProbs.market_p_home,
        model_at: now, lines_at: now,
        rating: { home: r1(r[g.home]), away: r1(r[g.away]), home_court: r1(hca) },
        rest: { home: rest.home.rest, away: rest.away.rest }, back_to_back: { home: rest.home.b2b, away: rest.away.b2b },
        missing: { home: named("home"), away: named("away") }, lost: { home: r1(miss.home.lost), away: r1(miss.away.lost) },
        edge_pts: r1(edge), lean, parts, ...(models ? { models } : {}),
        ...(tradeShadow ? { trade_shadow: tradeShadow } : {}),
        projected
      }
    };
    game.leo.reliability = GC.nbaReliability(game);
    const PUB = EARLY ? null : PUBLIC.get(DATE, g.game_id);
    // Per-game freeze gate (Audit fix 2026-12-25): on matinee/weekend/holiday slates or morning dispatches,
    // never permanently freeze 7pm-10:30pm ET evening games at 5am-8am ET before the 5pm ET injury report.
    // A game becomes official once within 3 hours of its tip OR after 5:00 PM ET on game day (or if already started).
    const tipMs = Date.parse(g.tip_utc || "");
    const nowMs = Date.now();
    const etHourNow = Number(new Date(nowMs).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", hour12: false }));
    const etDateNow = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(nowMs));
    const isAfter5pmGameDay = (etDateNow > DATE) || (etDateNow === DATE && etHourNow >= 17);
    const within3hOfTip = Number.isFinite(tipMs) && nowMs >= (tipMs - 3 * 60 * 60 * 1000);
    const gameEarly = EARLY || (!PUB && !started && !within3hOfTip && !isAfter5pmGameDay);
    if (gameEarly) { game.early = true; game.leo.pick = { early: true }; }
    else if (PUB) {
      const hasOfficialPick = !!(PUB.leo && PUB.leo.pick && PUB.leo.pick.ok);
      const pShift = Math.abs((game.leo.p_home ?? 0) - (PUB.leo.p_home ?? 0));
      const mShift = Math.abs((game.leo.home_margin ?? 0) - (PUB.leo.home_margin ?? 0));
      if (!started && !hasOfficialPick && DATE >= "2026-12-30" && (pShift >= 0.05 || mShift >= 1.5)) {
        // Non-pick game before tipoff with major late injury shift: refresh the public read so the page matches Leo's current read.
        game.leo.pick = null;
        if (PUBLIC.put(DATE, g.game_id, now, game.leo, { force: true })) {
          publicChanged = true;
          game.public_at = now;
        }
      } else {
        // Published read (Lynold, 2026-11-24, lib/nba-public-read.js): keep official picks and already-started games frozen.
        game.latest = { captured_at: now, p_home: game.leo.p_home, home_margin: game.leo.home_margin, home_spread: game.leo.home_spread, missing: game.leo.missing, ...(models ? { models } : {}) };
        game.leo = PUB.leo; game.public_at = PUB.captured_at;
      }
    }
    else { let pk = LOCK.apply(DATE, g.game_id, PK.pickForGame(game), { ignoreHold: true, ignoreGate: true });
      const shape = x => x ? { side: x.side, team: x.team, p: +x.p.toFixed(4), price: x.price, ok: x.ok, why: x.why, ...(x.edge != null ? { edge: +x.edge.toFixed(4) } : {}), ...(x.v4 ? { v4: true } : {}), ...(x.v3 ? { v3: true } : {}), ...(x.upset ? { upset: true } : {}), ...(x.trap_edge ? { trap_edge: true } : {}), ...(x.steam_guard ? { steam_guard: true } : {}), ...(x.dtd_star ? { dtd_star: true } : {}), ...(x.ens_disagree ? { ens_disagree: true } : {}), ...(x.lotto ? { lotto: true } : {}), ...(x.under ? { under: true } : {}), ...(x.locked ? { locked: true } : {}), ...(x.held ? { held: true } : {}), ...(x.monday ? { monday: true } : {}), ...(x.gate ? { gate: true } : {}) } : null;
      game.leo.pick = shape(pk);
      const sw = SW.check(game, model); if (sw.flags.length) game.leo.depends = sw.flags;
      // Option B (Lynold, 2026-11-16, HO-0097): a pick that rests on an open day-to-day status is not made.
      // A pick already locked at an earlier read stays (DEC-20261116-30).
      // Sticky skip (Lynold, 2026-11-16): once a game is held, it stays no pick for that date, even if a later
      // read learns the status. "If it really comes down to the wire I rather skip it." No late recheck read.
      const drop = pk && pk.ok && !pk.locked ? sw.flags.find(f => f.before.ok && !(f.after.ok && f.after.side === pk.side)) : null;
      const prior = pk && !pk.locked ? LOCK.heldFor(DATE, g.game_id) : null;
      const skipBy = drop ? drop.players.map(p => p.name) : prior ? prior.players : null;
      if (!started && (drop || !prior)) { if (LOCK.hold(DATE, g.game_id, drop ? { side: pk.side, players: skipBy, at: now } : null)) locksChanged = true; }
      if (skipBy) { for (const f of (game.leo.depends || [])) if (f.before.ok) f.text = f.text.replace(/ and this is no pick\.$/, ". Too close to call: no Leo Pick on this game.").replace(/ No Leo Pick until his status is known\.$/, " Too close to call: no Leo Pick on this game.");
        if (pk && pk.ok) { pk = { ...pk, ok: false, held: true, why: `too close to call: rested on ${skipBy.join(" and ")} (day-to-day)` }; game.leo.pick = shape(pk); } }
      // Pick Safety Gate (Lynold, 2026-11-23, lib/nba-pick-gate.js): skip the pick when a top two player of the
      // favoured team by last season's value is out with under 3 games this season. Saved per read in the lock file.
      if (!started) try {
        const side = pk && pk.ok ? pk.side : null;
        const hit = side ? GATE.check({ team: g[side], injuries: inj.list, seasonPlayers, prior: PRIOR }) : null;
        if (LOCK.gate(DATE, g.game_id, hit ? { side, players: hit.players, why: GATE.reason(hit), at: now } : null)) locksChanged = true;
        if (hit) { pk = { ...pk, ok: false, gate: true, why: GATE.reason(hit) }; game.leo.pick = { ...shape(pk), gate: true }; game.leo.gate = hit.players; }
      } catch (e) { console.log(`::warning::Pick Safety Gate error on ${g.game_id}: ${e.message}`); }
      if (LOCK.lock(DATE, g.game_id, pk, now)) locksChanged = true;
      if (!started && PUBLIC.put(DATE, g.game_id, now, game.leo)) { publicChanged = true; game.public_at = now; } }
    game.url = URLS.gamePath(game);   // the game page address, for the home page card and every link (SEO-09)
    out.push(game);
    if (!started && !EARLY) hist.push({
      captured_at: now, date: DATE, game_id: g.game_id, kickoff_utc: g.tip_utc, away: g.away, home: g.home,
      leo_home_margin: margin.toFixed(2), leo_p_home: p_home.toFixed(4),
      mkt_home_spread: mk ? mk.home_spread : "", home_ml: mk ? mk.home_ml ?? "" : "", away_ml: mk ? mk.away_ml ?? "" : "",
      lean_side: lean ? lean.side : "", lean_line: lean ? lean.line : "", edge_pts: edge == null ? "" : edge.toFixed(2),
      home_lost: miss.home.lost.toFixed(2), away_lost: miss.away.lost.toFixed(2),
      home_out: miss.home.missing.filter(p => p.weight >= 1).length, away_out: miss.away.missing.filter(p => p.weight >= 1).length,
      model_version: model.model_version,
      home_spread_odds: mk ? mk.home_spread_odds ?? "" : "", away_spread_odds: mk ? mk.away_spread_odds ?? "" : "",
      ...(models ? { elo_home_margin: models.elo.home_margin, elo_p_home: models.elo.p_home, eff_home_margin: models.eff.home_margin, eff_p_home: models.eff.p_home,
        ens_home_margin: models.ensemble.home_margin, ens_p_home: models.ensemble.p_home,
        ens_pick_side: models.ensemble.pick && models.ensemble.pick.ok ? models.ensemble.pick.side : "", ens_pick_price: models.ensemble.pick && models.ensemble.pick.ok ? models.ensemble.pick.price : "",
        ens_version: models.version } : {})
    });
  }

  const doc = {
    date: DATE, ...(EARLY ? { early: true } : {}), generated_at: now, model_version: model.model_version, injuries_as_of: inj.timestamp,
    data_through: prev.length ? prev[prev.length - 1].date : null, games_rated: prev.length, lean_edge_pts: model.lean_edge_pts,
    games: out.sort((a, b) => a.tip_utc.localeCompare(b.tip_utc)),
    // Flagged games want one more injury read 30 to 45 minutes before tip (HO-0097 ask 4). Drop once passed.
    rechecks: out.filter(g => g.leo && g.leo.depends && g.state === "pre" && (Date.parse(g.tip_utc) - 40 * 60e3) > Date.now()).map(g => ({ game_id: g.game_id, tip_utc: g.tip_utc, recheck_utc: new Date(Date.parse(g.tip_utc) - 40 * 60e3).toISOString(), player: g.leo.depends[0].players.map(p => p.name).join(", ") }))
  };
  if (locksChanged) LOCK.save(DATE);
  if (publicChanged) PUBLIC.save(DATE);
  fs.writeFileSync(prevFile, JSON.stringify(doc, null, 1) + "\n");
  // Immutable pre-tip injury snapshot archive (captured_at < tip_utc hard-enforced)
  // so future walk-forward NBA game and prop backtests never rely on post-game box scores.
  try {
    const snap = appendPreTipInjurySnapshot(path.join(DIR, "injury-snapshots", `${DATE}.jsonl`), {
      capturedAt: now, date: DATE, injuriesAsOf: inj.timestamp, games: out, injuries: inj.list
    });
    if (snap.appended) console.log(`NBA ${DATE}: archived pre-tip injury snapshot (${snap.games} pre-tip games, ${snap.injuries} injury rows)`);
  } catch (e) { console.log(`NBA ${DATE}: injury snapshot skipped (${e.message})`); }
  if (EARLY) {
    // Private test (Lynold, 2026-11-27, after a 1:33am capper card whose lines moved his way by tip): every early
    // read's sides and lines are kept, so scripts/build-nba-early-clv.js can measure whether Leo's early sides beat
    // the closing line. Never shown on the site, never graded as picks.
    try {
      const ef = path.join(DIR, "early-reads", `${DATE}.json`);
      const prevE = fs.existsSync(ef) ? JSON.parse(fs.readFileSync(ef, "utf8")) : { date: DATE, reads: [] };
      prevE.reads.push({ captured_at: now, model_version: model.model_version, games: out.map(g => ({
        game_id: g.game_id, home: g.home, away: g.away, tip_utc: g.tip_utc,
        leo_home_margin: g.leo && g.leo.home_margin, leo_p_home: g.leo && g.leo.p_home, leo_total: g.leo && g.leo.projected && g.leo.projected.total,
        home_spread: g.market && g.market.home_spread, total: g.market && g.market.total, home_ml: g.market && g.market.home_ml, away_ml: g.market && g.market.away_ml })) });
      fs.mkdirSync(path.dirname(ef), { recursive: true });
      fs.writeFileSync(ef, JSON.stringify(prevE, null, 1) + "\n");
    } catch (e) { console.log(`NBA ${DATE}: early read log skipped (${e.message})`); }
    if (DATE === today()) {
      fs.writeFileSync(path.join(DIR, "injuries-today.json"), JSON.stringify({ date: DATE, as_of: inj.timestamp, official_report_et: inj.official_report_et || null, submitted_teams: inj.submitted_teams || [], not_submitted_teams: inj.not_submitted_teams || [], players: inj.list }, null, 1) + "\n");
    }
    console.log(`NBA ${DATE}: early read written (${out.length} games, not graded)`); return;
  }
  if (DATE === today()) fs.writeFileSync(path.join(DIR, "picks-today.json"), JSON.stringify(doc, null, 1) + "\n");
  fs.writeFileSync(path.join(DIR, "injuries-today.json"), JSON.stringify({ date: DATE, as_of: inj.timestamp, official_report_et: inj.official_report_et || null, submitted_teams: inj.submitted_teams || [], not_submitted_teams: inj.not_submitted_teams || [], players: inj.list }, null, 1) + "\n");
  if (hist.length) {
    const exists = fs.existsSync(HISTORY);
    if (exists) upgradeHistory();
    fs.appendFileSync(HISTORY, (exists ? "" : HIST_COLS.join(",") + "\n") + hist.map(h => HIST_COLS.map(c => String(h[c] ?? "").replace(/,/g, " ")).join(",")).join("\n") + "\n");
  }
  // Slate index for the page's date picker.
  const idxFile = path.join(DIR, "slates.json");
  const idx = fs.existsSync(idxFile) ? JSON.parse(fs.readFileSync(idxFile, "utf8")) : [];
  const rest_ = idx.filter(d => d.date !== DATE);
  rest_.push({ date: DATE, games: out.length, leans: out.filter(g => g.leo && g.leo.lean).length, picks: out.filter(g => g.leo && g.leo.pick && g.leo.pick.ok).length });
  fs.writeFileSync(idxFile, JSON.stringify(rest_.sort((a, b) => a.date.localeCompare(b.date)), null, 1) + "\n");

  for (const g of doc.games) {
    const L = g.leo, mk = g.market;
    console.log(`  ${g.away}@${g.home}  Leo ${g.home} ${L.home_spread > 0 ? "+" : ""}${L.home_spread} (${(L.p_home * 100).toFixed(0)}%)  DK ${mk && mk.home_spread != null ? mk.home_spread : "-"}  missing ${L.lost.away}/${L.lost.home}${L.lean ? "  LEAN " + L.lean.team + " " + L.lean.line : ""}${L.pick && L.pick.ok ? "  PICK " + L.pick.team + " " + PK.fmtPrice(L.pick.price) : ""}`);
  }
  console.log(`Data through ${doc.data_through} (${prev.length} games). ${hist.length} pre-tip reads frozen.`);
})().catch(e => { console.error(e); process.exit(1); });
