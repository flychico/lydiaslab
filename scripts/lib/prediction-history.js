/*
  Leo — append-only NFL prediction history.

  THE BUG THIS EXISTS TO PREVENT
  ------------------------------
  generate-nfl-model.js rebuilds team ratings from every COMPLETED game, then
  projects the slate. prepare-slate runs several times a day, and each run
  rewrites picks-{date}.json in place. On 2026-09-20 that file was rewritten
  four times AFTER the 1:02pm kickoffs -- so by Monday it held "predictions"
  computed from ratings that already contained Sunday's results.

  Every one of the 14 games was affected. Pre-kickoff Leo had ATL at 69.1%;
  the file graded on Monday said 34.8%, because ATL had lost in between. The
  first graded day came out 10-3 / 8-5 / 10-3. Against the genuine pre-kickoff
  file it was 6-7 / 6-7 / 6-7.

  A model that grades itself on numbers it revised after the whistle is not
  being measured at all. So predictions are frozen here, append-only, with the
  time they were made and the kickoff they precede.

      the prediction of record = the last row captured BEFORE kickoff

  Identical in shape and reasoning to lib/odds-history.js, which solved the
  same problem for market lines. Two different files, one lesson: anything
  rewritten in place cannot be graded honestly.
*/
const fs = require("fs");
const path = require("path");
const { appendObservations, splitCsv } = require("./odds-history");

const COLS = [
  "captured_at","date","game_id","matchup","away","home","week","kickoff_utc",
  "model_version","pick","model_prob","raw_model_prob","market_prob","price","edge",
  "value_side","proj_total","total_line","total_side","proj_spread","spread_line",
  "spread_side","exp_margin",
  /*
    THE FACTORS BEHIND THE GAME NUMBER, frozen with it.

    The first version stored only the outputs, so when the per-projection
    factor report was built the component ratings had to be recovered from a
    git commit. That worked once; it is not a process. Ratings are rebuilt
    from completed games on every run, so an unfrozen rating is exactly as
    contaminated as an unfrozen projection -- and being inputs, they are the
    ones the learning system reasons about.
  */
  "away_rating","home_rating","model_weight",
  "away_qb","away_off","away_def","away_epa_db","away_def_epa",
  "home_qb","home_off","home_def","home_epa_db","home_def_epa",
  "h2h_net_home","h2h_qb_edge_home","h2h_turnover_edge_home",
  "away_exp_points","home_exp_points","roof_adj","wind_adj","over_prob","cover_prob",
  // The Tuesday spread lock (scripts/lib/nfl-spread-lock.js, from the 2026-11-25 games). Added 2026-11-22 at the
  // end so older rows keep their layout; record() widens the header once.
  "spread_lock_status","spread_lock_side","spread_lock_line","spread_lock_reason","spread_lock_at",
  // Secondary models and the ensemble (scripts/lib/nfl-ensemble.js, Lynold Nov 28). Added at the end, same
  // widening as the lock columns. Leo (single) is still model_prob / exp_margin above; these never replace it.
  "ens_model","elo_home_prob","elo_margin","eff_home_prob","eff_margin","ens_home_prob","ens_margin","ens_pick","ens_prob","ens_price",
  // Head referee assignment & rolling 4-season true-home ATS lean (scripts/build-nfl-referees.js, Lynold Dec 3).
  // Added at the end so older rows keep their layout; record() widens the header once.
  "referee","ref_lean","ref_home_ats_pct","ref_home_ats","ref_games"
];

// The values whose change constitutes a new prediction. Anything derived from
// these (edge, value_side) is along for the ride.
const VALUES = ["pick","model_prob","raw_model_prob","proj_total","proj_spread","market_prob","price",
                "away_rating","home_rating","spread_lock_status","ens_home_prob","ens_margin","ref_lean"];

/*
  gameday + a "HH:MM" Eastern gametime -> a real UTC instant.

  Built by asking what the candidate UTC instant looks like in New York and
  correcting the difference, so it lands right on both sides of the November
  DST change without hardcoding an offset (NFL_WATCH_LIST #5 is the same
  hazard in the cron schedules).
*/
function kickoffUtc(dateStr, hhmm) {
  if (!dateStr || !hhmm) return "";
  const m = String(hhmm).match(/^(\d{1,2}):(\d{2})/);
  if (!m) return "";
  const [h, mi] = [Number(m[1]), Number(m[2])];
  let guess = Date.parse(`${dateStr}T${String(h).padStart(2,"0")}:${m[2]}:00Z`);
  if (!Number.isFinite(guess)) return "";
  for (let i = 0; i < 3; i++) {
    const asET = new Date(guess).toLocaleString("en-US", { timeZone: "America/New_York", hour12: false });
    const p = asET.match(/(\d{1,2})\/(\d{1,2})\/(\d{4}),\s*(\d{1,2}):(\d{2})/);
    if (!p) break;
    const etH = Number(p[4]) % 24, etM = Number(p[5]);
    const driftMin = (h * 60 + mi) - (etH * 60 + etM);
    if (driftMin === 0) break;
    guess += driftMin * 60000;
  }
  return new Date(guess).toISOString();
}

// Older files were written before the spread lock columns existed: put the full header on line 1 once.
// Old rows simply end early, and every reader maps cells by header name, so their values read as empty.
function widenHeader(file) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, "utf8");
  const nl = text.indexOf("\n");
  const head = (nl < 0 ? text : text.slice(0, nl)).replace(/\r$/, "");
  if (head === COLS.join(",")) return;
  const have = splitCsv(head);
  if (!COLS.slice(0, have.length).every((c, i) => c === have[i])) return;   // unknown layout: leave it alone
  fs.writeFileSync(file, COLS.join(",") + (nl < 0 ? "\n" : text.slice(nl)));
}

function record(dir, picks) {
  if (!Array.isArray(picks) || !picks.length) return { appended: 0, unchanged: 0 };
  const capturedAt = new Date().toISOString();
  const rows = picks.map(g => {
    const aR = g.away_ratings || {}, hR = g.home_ratings || {}, h2 = g.h2h || {};
    return {
    captured_at: capturedAt, date: g.date, game_id: g.game_id, matchup: g.matchup,
    away: g.away, home: g.home, week: g.week,
    kickoff_utc: kickoffUtc(g.date, g.kickoff),
    model_version: g.model_version, pick: g.pick,
    model_prob: g.model_prob ?? "", raw_model_prob: g.raw_model_prob ?? "",
    market_prob: g.market_prob ?? "", price: g.price ?? "", edge: g.edge ?? "",
    value_side: g.value_side ?? "",
    proj_total: g.proj_total ?? "", total_line: g.total_line ?? "", total_side: g.total_side ?? "",
    proj_spread: g.proj_spread ?? "", spread_line: g.spread_line ?? "", spread_side: g.spread_side ?? "",
    exp_margin: g.exp_margin ?? "",
    away_rating: g.away_rating ?? "", home_rating: g.home_rating ?? "", model_weight: g.model_weight ?? "",
    away_qb: aR.qb ?? "", away_off: aR.off ?? "", away_def: aR.def ?? "",
    away_epa_db: aR.epa_per_dropback ?? "", away_def_epa: aR.def_epa_per_play ?? "",
    home_qb: hR.qb ?? "", home_off: hR.off ?? "", home_def: hR.def ?? "",
    home_epa_db: hR.epa_per_dropback ?? "", home_def_epa: hR.def_epa_per_play ?? "",
    h2h_net_home: h2.net_home ?? "", h2h_qb_edge_home: h2.qb_edge_home ?? "",
    h2h_turnover_edge_home: h2.turnover_edge_home ?? "",
    away_exp_points: g.away_exp_points ?? "", home_exp_points: g.home_exp_points ?? "",
    roof_adj: g.roof_adj ?? "", wind_adj: g.wind_adj ?? "",
    over_prob: g.over_prob ?? "", cover_prob: g.cover_prob ?? "",
    spread_lock_status: g.spread_lock_status ?? "", spread_lock_side: g.spread_lock_side ?? "",
    spread_lock_line: g.spread_lock_line ?? "", spread_lock_reason: g.spread_lock_reason ?? "", spread_lock_at: g.spread_lock_at ?? "",
    ens_model: g.ens_model ?? "", elo_home_prob: g.elo_home_prob ?? "", elo_margin: g.elo_margin ?? "",
    eff_home_prob: g.eff_home_prob ?? "", eff_margin: g.eff_margin ?? "", ens_home_prob: g.ens_home_prob ?? "",
    ens_margin: g.ens_margin ?? "", ens_pick: g.ens_pick ?? "", ens_prob: g.ens_prob ?? "", ens_price: g.ens_price ?? "",
    referee: g.referee ?? "", ref_lean: g.ref_lean ?? "", ref_home_ats_pct: g.ref_home_ats_pct ?? "",
    ref_home_ats: g.ref_home_ats ?? "", ref_games: g.ref_games ?? ""
  };});
  widenHeader(path.join(dir, "prediction-history.csv"));
  return appendObservations(path.join(dir, "prediction-history.csv"), COLS, rows,
                            ["date","game_id"], VALUES);
}

/*
  The prediction of record for each game on `date`: the last one captured
  strictly before that game's kickoff. Returns [] when nothing qualifies,
  which is the correct answer for a slate that has not been predicted yet.
*/
/*
  Published read (Lynold, 2026-11-24: "Grade on what we sent out to the public.
  Cannot be switching picks after we send them."). From PUBLIC_FROM, an NFL game is
  graded on the last read saved at or before the first time that date's card went
  out: the card email (data/email-log/nfl-card-<date>.json sent_at) or the first X
  post email (data/email-log/x-posts-nfl-<date>.json, entries not marked skipped),
  whichever came first. A game with no read by then (added later) keeps the last
  read before kickoff. Calls follow the same cut: a call in the published read
  stays (nfl-calls.js held()), a call that first appears after it is not graded.
*/
const PUBLIC_FROM = "2026-11-25";
function publishedAt(date) {
  if (!date || String(date) < PUBLIC_FROM) return null;
  const dir = path.join(__dirname, "..", "..", "data", "email-log");
  const times = [];
  try { const c = JSON.parse(fs.readFileSync(path.join(dir, `nfl-card-${date}.json`), "utf8")); if (c.sent_at && (c.sent > 0 || c.sent == null)) times.push(Date.parse(c.sent_at)); } catch (e) {}
  try { const x = JSON.parse(fs.readFileSync(path.join(dir, `x-posts-nfl-${date}.json`), "utf8"));
    for (const v of Object.values(x.sent || {})) if (v && v.at && !v.skipped) times.push(Date.parse(v.at)); } catch (e) {}
  const t = times.filter(Number.isFinite);
  return t.length ? Math.min(...t) : null;
}

function frozenPredictions(file, date) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const header = splitCsv(lines[0]);
  const idx = {}; header.forEach((h, i) => idx[h] = i);

  const best = new Map(), beforePub = new Map(), PUB = publishedAt(date);
  let afterKick = 0;
  for (let i = 1; i < lines.length; i++) {
    const c = splitCsv(lines[i]);
    const row = {}; header.forEach((h, j) => row[h] = c[j]);
    if (date && row.date !== date) continue;
    const cap = Date.parse(row.captured_at), kick = Date.parse(row.kickoff_utc);
    if (!Number.isFinite(kick) || !Number.isFinite(cap)) continue;
    if (!(cap < kick)) { afterKick++; continue; }   // revised after the whistle
    const prev = best.get(row.game_id);
    if (!prev || cap > prev._cap) { row._cap = cap; best.set(row.game_id, row); }
    if (PUB != null && cap <= PUB) { const bp = beforePub.get(row.game_id); if (!bp || cap > bp._cap) beforePub.set(row.game_id, { ...row, _cap: cap }); }
  }
  for (const [id, r] of beforePub) best.set(id, r);   // the published read wins

  const num = v => { const x = parseFloat(v); return Number.isFinite(x) ? x : null; };
  const out = [...best.values()].map(r => ({
    date: r.date, game_id: r.game_id, matchup: r.matchup, away: r.away, home: r.home,
    week: r.week, model_version: r.model_version,
    captured_at: r.captured_at, kickoff_utc: r.kickoff_utc,
    minutes_before_kickoff: Math.round((Date.parse(r.kickoff_utc) - r._cap) / 60000),
    pick: r.pick, model_prob: num(r.model_prob), raw_model_prob: num(r.raw_model_prob),
    market_prob: num(r.market_prob), price: num(r.price), edge: num(r.edge),
    value_side: r.value_side || null,
    proj_total: num(r.proj_total), total_line: num(r.total_line), total_side: r.total_side || null,
    proj_spread: num(r.proj_spread), spread_line: num(r.spread_line), spread_side: r.spread_side || null,
    exp_margin: num(r.exp_margin),
    status: "frozen", total_status: "frozen", spread_status: "frozen",
    spread_lock_status: r.spread_lock_status || "", spread_lock_side: r.spread_lock_side || "",
    spread_lock_line: num(r.spread_lock_line), spread_lock_reason: r.spread_lock_reason || "", spread_lock_at: r.spread_lock_at || "",
    ens_model: r.ens_model || "", elo_home_prob: num(r.elo_home_prob), elo_margin: num(r.elo_margin),
    eff_home_prob: num(r.eff_home_prob), eff_margin: num(r.eff_margin), ens_home_prob: num(r.ens_home_prob),
    ens_margin: num(r.ens_margin), ens_pick: r.ens_pick || "", ens_prob: num(r.ens_prob), ens_price: num(r.ens_price),
    referee: r.referee || "", ref_lean: r.ref_lean || "", ref_home_ats_pct: num(r.ref_home_ats_pct),
    ref_home_ats: r.ref_home_ats || "", ref_games: num(r.ref_games)
  }));
  out._skippedAfterKickoff = afterKick;
  return out;
}

/*
  Every read saved before kickoff for a date, by game_id, oldest first, in the
  same shape as frozenPredictions(). Used with nfl-calls.js held(): a call made
  by an earlier read before kickoff is not removed by a later one
  (DEC-20261115-53).
*/
function preKickoffReads(file, date) {
  const out = new Map(), pubSeen = new Set();
  if (!fs.existsSync(file)) return out;
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return out;
  const header = splitCsv(lines[0]);
  const num = v => { const x = parseFloat(v); return Number.isFinite(x) ? x : null; };
  for (let i = 1; i < lines.length; i++) {
    const c = splitCsv(lines[i]);
    const r = {}; header.forEach((h, j) => r[h] = c[j]);
    if (date && r.date !== date) continue;
    const cap = Date.parse(r.captured_at), kick = Date.parse(r.kickoff_utc);
    if (!Number.isFinite(kick) || !Number.isFinite(cap) || !(cap < kick)) continue;
    const pub = publishedAt(r.date);
    if (pub != null && cap > pub && pubSeen.has(r.game_id)) continue;   // reads after the card went out do not change calls
    if (pub != null && cap <= pub) pubSeen.add(r.game_id);
    const row = { date: r.date, game_id: r.game_id, matchup: r.matchup, away: r.away, home: r.home,
      captured_at: r.captured_at, kickoff_utc: r.kickoff_utc, pick: r.pick,
      model_prob: num(r.model_prob), price: num(r.price), proj_total: num(r.proj_total), total_line: num(r.total_line),
      proj_spread: num(r.proj_spread), spread_line: num(r.spread_line), exp_margin: num(r.exp_margin),
      spread_lock_status: r.spread_lock_status || "", spread_lock_side: r.spread_lock_side || "",
      spread_lock_line: num(r.spread_lock_line), spread_lock_reason: r.spread_lock_reason || "",
      referee: r.referee || "", ref_lean: r.ref_lean || "", ref_home_ats_pct: num(r.ref_home_ats_pct),
      ref_home_ats: r.ref_home_ats || "", ref_games: num(r.ref_games) };
    if (!out.has(r.game_id)) out.set(r.game_id, []);
    out.get(r.game_id).push(row);
  }
  for (const v of out.values()) v.sort((a, b) => a.captured_at.localeCompare(b.captured_at));
  return out;
}

/*
  PROP PREDICTIONS — same freeze, same reason.

  generate-nfl-props.js rebuilds every projection from weekly player stats,
  and a rerun after kickoff has that week's stats in hand. On 2026-09-20, 198
  of 290 projections were rewritten post-kickoff; Tyler Shough's passing
  projection moved from 297 to 269 once the model could see he threw for 252,
  turning a 45-yard miss into an apparent 17-yard one.

  The FACTORS are frozen alongside the projection -- rate_used,
  expected_volume, opp_adjustment, games_played. Those are the inputs the
  learning system attributes error to, so a revised factor is exactly as
  corrupting as a revised projection, and harder to notice.
*/
const PROP_COLS = [
  "captured_at","date","game_id","matchup","kickoff_utc","team","opponent",
  "player","position","depth","market","model_version","projection",
  "rate_used","expected_volume","opp_adjustment","games_played"
];
const PROP_VALUES = ["projection","rate_used","expected_volume","opp_adjustment","games_played"];

function recordProps(dir, props, kickoffByMatchup) {
  if (!Array.isArray(props) || !props.length) return { appended: 0, unchanged: 0 };
  const capturedAt = new Date().toISOString();
  const rows = props.map(p => ({
    captured_at: capturedAt, date: p.date, game_id: p.game_id, matchup: p.matchup,
    kickoff_utc: (kickoffByMatchup && kickoffByMatchup[p.matchup]) || "",
    team: p.team, opponent: p.opponent, player: p.player,
    position: p.position, depth: p.depth || "", market: p.market,
    model_version: p.model_version, projection: p.projection,
    rate_used: p.rate_used ?? "", expected_volume: p.expected_volume ?? "",
    opp_adjustment: p.opp_adjustment ?? "", games_played: p.games_played ?? ""
  }));
  return appendObservations(path.join(dir, "prop-prediction-history.csv"), PROP_COLS, rows,
                            ["date","matchup","market","player"], PROP_VALUES);
}

function frozenProps(file, date) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const header = splitCsv(lines[0]);
  const best = new Map();
  let afterKick = 0, noKick = 0;
  for (let i = 1; i < lines.length; i++) {
    const c = splitCsv(lines[i]);
    const row = {}; header.forEach((h, j) => row[h] = c[j]);
    if (date && row.date !== date) continue;
    const cap = Date.parse(row.captured_at), kick = Date.parse(row.kickoff_utc);
    if (!Number.isFinite(kick)) { noKick++; continue; }
    if (!(cap < kick)) { afterKick++; continue; }
    const k = `${row.matchup}\u0001${row.market}\u0001${row.player}`;
    const prev = best.get(k);
    if (!prev || cap > prev._cap) { row._cap = cap; best.set(k, row); }
  }
  const num = v => { const x = parseFloat(v); return Number.isFinite(x) ? x : null; };
  const out = [...best.values()].map(r => ({
    date: r.date, game_id: r.game_id, matchup: r.matchup,
    team: r.team, opponent: r.opponent, player: r.player,
    position: r.position, depth: r.depth || null, market: r.market,
    model_version: r.model_version, projection: num(r.projection),
    rate_used: num(r.rate_used), expected_volume: num(r.expected_volume),
    opp_adjustment: num(r.opp_adjustment), games_played: num(r.games_played),
    captured_at: r.captured_at, kickoff_utc: r.kickoff_utc,
    minutes_before_kickoff: Math.round((Date.parse(r.kickoff_utc) - r._cap) / 60000)
  }));
  out._skippedAfterKickoff = afterKick;
  out._skippedNoKickoff = noKick;
  return out;
}

module.exports = { publishedAt, PUBLIC_FROM, record, frozenPredictions, preKickoffReads, recordProps, frozenProps, kickoffUtc, COLS, PROP_COLS };
