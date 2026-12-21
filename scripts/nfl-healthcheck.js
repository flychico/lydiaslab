#!/usr/bin/env node
/**
 * NFL health check — the smell tests for bugs that have ACTUALLY bitten us.
 *
 * Every check here corresponds to a real defect that shipped or nearly shipped
 * during the NFL build. They are cheap, they are mechanical, and they catch the
 * class of bug that looks like working output: plausible-shaped numbers that
 * are silently wrong.
 *
 * Exit 0 = clean, 1 = at least one FAIL. WARNs never fail the run.
 * See claude/NFL_WATCH_LIST.md for the story behind each one.
 */
const fs=require("fs"), path=require("path");
const ROOT=path.join(__dirname,"..");
const P=p=>path.join(ROOT,p);
const read=p=>{try{return JSON.parse(fs.readFileSync(P(p),"utf8"));}catch(e){return null;}};

let fails=0, warns=0, passes=0;
const ok  =(id,m)=>{passes++;console.log(`  PASS  [${id}] ${m}`);};
const warn=(id,m)=>{warns++; console.log(`  WARN  [${id}] ${m}`);};
const fail=(id,m)=>{fails++; console.log(`  FAIL  [${id}] ${m}`);};

console.log("\nNFL HEALTH CHECK\n" + "=".repeat(58));

// ---- 1. team rates computed per-GAME, not per player-week row -------------
// Bug: agg() sets games = rows.length. Correct for one player, catastrophic
// for a team. Showed "GAMES 40" and "PASS YARDS/G 9" on a 2-game season.
const mu = read("data/nfl/matchups/today.json");
if (!mu) warn("TEAM-RATE","no matchup data to check");
else {
  const bad=[];
  for (const m of mu) for (const s of ["away","home"]) {
    const o=m.sides[s].team_offense;
    for (const [k,tot] of Object.entries(o)) {
      if (tot.games > 25) bad.push(`${m.sides[s].team} ${k} games=${tot.games}`);
      if (tot.games >= 3 && (tot.pass_ypg < 80 || tot.pass_ypg > 400))
        bad.push(`${m.sides[s].team} ${k} pass_ypg=${tot.pass_ypg}`);
    }
  }
  bad.length ? fail("TEAM-RATE",`implausible team rates: ${bad.slice(0,3).join("; ")}`)
             : ok("TEAM-RATE","team per-game rates in plausible range");
}

// ---- 2. defensive stats keyed to the right team ---------------------------
// Bug: all def_* keyed by opponent_team, so every team's "INTs caught" was
// really its own INTs thrown. Symptom: the two columns matched league-wide.
const ts = read("data/nfl/team-stats-today.json");
if (!ts) warn("DEF-KEY","no team stats to check");
else {
  const withBoth = ts.filter(t=>t.ints_thrown_pg!=null && t.ints_caught_pg!=null);
  if (!withBoth.length) warn("DEF-KEY","turnover fields absent");
  else {
    const same = withBoth.filter(t=>Math.abs(t.ints_thrown_pg-t.ints_caught_pg)<1e-9).length;
    const r = same/withBoth.length;
    r > 0.5 ? fail("DEF-KEY",`${same}/${withBoth.length} teams have ints_thrown == ints_caught — def_* keying is inverted`)
            : ok("DEF-KEY",`${same}/${withBoth.length} teams coincidentally equal (expected: a few)`);
  }
}

// ---- 3. published rolling files are never blanked -------------------------
// Bug: generators wrote *-today.json unconditionally, so a Tuesday gather
// (no NFL games) overwrote the live card with [].
for (const f of ["picks","team-stats","props","results"]) {
  const d = read(`data/nfl/${f}-today.json`);
  if (d==null) warn("NOT-EMPTY",`${f}-today.json missing`);
  else if (!Array.isArray(d) || d.length===0) fail("NOT-EMPTY",`${f}-today.json is empty — a no-games day blanked it`);
  else ok("NOT-EMPTY",`${f}-today.json has ${d.length} records`);
}

// ---- 4. every referenced team has a logo ----------------------------------
const picks = read("data/nfl/picks-today.json");
if (picks) {
  const teams=[...new Set(picks.flatMap(g=>[g.away,g.home]))];
  const missing=teams.filter(t=>!fs.existsSync(P(`img/nfl/${t}.png`)));
  missing.length ? fail("LOGO-EXISTS",`missing logos: ${missing.join(" ")}`)
                 : ok("LOGO-EXISTS",`all ${teams.length} referenced teams have logos`);
}

// ---- 5. logos actually FILL their box -------------------------------------
// Bug: Image.thumbnail() never upscales, so cropped logos sat at 14-27% fill.
const logoDir=P("img/nfl");
if (fs.existsSync(logoDir)) {
  const files=fs.readdirSync(logoDir).filter(f=>f.endsWith(".png"));
  const small=[];
  for (const f of files) {
    const b=fs.readFileSync(path.join(logoDir,f));
    if (b.length<24 || b.readUInt32BE(12)!==0x49484452) continue;   // not IHDR
    const w=b.readUInt32BE(16), h=b.readUInt32BE(20);
    if (w<96 || h<96) small.push(`${f} ${w}x${h}`);
  }
  small.length ? warn("LOGO-SIZE",`under-sized logos: ${small.slice(0,4).join(", ")}`)
               : ok("LOGO-SIZE",`${files.length} logos at adequate resolution`);
}

// ---- 6. matchup pages exist for every game on the card --------------------
if (picks && mu) {
  const slug=t=>String(t).toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
  // SEO-09: read the folder from the matchup data (nickname addresses from Week 10).
  const URLS=require("./lib/nfl-urls");
  const miss=mu.filter(m=>!fs.existsSync(P(`nfl/${m.slug||URLS.gameSlug(m.away,m.home,m.date)}/index.html`)));
  miss.length ? fail("MATCHUP-PAGE",`${miss.length} games have no matchup page`)
              : ok("MATCHUP-PAGE",`all ${mu.length} matchup pages rendered`);
}

// ---- 7. nav links resolve, both sports ------------------------------------
{
  const pre=s=>s==="MLB"?"/":"/"+s.toLowerCase()+"/";
  const links=s=>{const p=pre(s);return [p+"scoreboard/",p+"previews/",p+"tools/",p+"stats/",
    p+"results/",p+"recaps/",p+"member-brief/",
    s==="MLB"?"/tools/strikeout-projections/":p+"receiving-yards/",
    ...(s==="NFL"?[p+"anytime-touchdowns/"]:[])];};
  const bad=[];
  for (const s of ["MLB","NFL"]) for (const h of links(s))
    if (!fs.existsSync(P("."+h+"index.html"))) bad.push(h);
  bad.length ? fail("NAV",`broken nav links: ${bad.join(" ")}`)
             : ok("NAV","all nav links resolve for both sports");
}

// ---- 8. prop projections stay inside sane bounds --------------------------
// Bug: tiny samples produced a -5 yard receiver and an 89.6% anytime TD.
const props = read("data/nfl/props-today.json");
if (props) {
  const neg=props.filter(p=>p.market.endsWith("YARDS") && p.projection<0);
  const hotTD=props.filter(p=>p.market==="ANYTIME_TD" && p.projection>0.75);
  const adj=props.filter(p=>p.market.endsWith("YARDS")).map(p=>p.opp_adjustment).filter(x=>x!=null);
  const pegged=adj.filter(a=>a<=0.85||a>=1.15).length;
  neg.length   ? fail("PROP-RANGE",`${neg.length} negative yardage projections`)
               : ok("PROP-RANGE","no negative yardage projections");
  hotTD.length ? fail("PROP-RANGE",`${hotTD.length} anytime-TD above 75%`)
               : ok("PROP-RANGE","anytime-TD within ceiling");
  // The adjustment is set per opposing defence, so every player facing one
  // defence shares it. On a slate under 4 games (a Monday or Thursday night)
  // two defences decide the whole share, so the rail share is a warning
  // there, not a failure (Nov 2: CHI @ SEA alone read 27% and blocked the
  // publish). DEC-20261102-53.
  const games=new Set(props.map(p=>p.matchup||p.game_id).filter(Boolean)).size;
  adj.length && pegged/adj.length > 0.25 && games < 4
    ? warn("OPP-ADJ",`${Math.round(100*pegged/adj.length)}% of opponent adjustments at the rails on a ${games} game slate (too few defences to judge)`)
  : adj.length && pegged/adj.length > 0.25
    ? fail("OPP-ADJ",`${Math.round(100*pegged/adj.length)}% of opponent adjustments pinned to the clamp rails — shrinkage is not working`)
    : ok("OPP-ADJ",`${adj.length?Math.round(100*pegged/adj.length):0}% of opponent adjustments at the rails`);
}

// ---- 9. a large disagreement must never become a wager --------------------
// Leo's number is deliberately unblended, so large gaps vs the market are
// EXPECTED, not bugs -- the model is allowed to disagree loudly. What is
// never allowed is turning one into a pick: the backtest shows this model's
// most confident disagreements are its worst bets (-38.7% ROI at a 20%
// threshold across 599 bets). So the check is on PICKS, not on edges.
if (picks) {
  const bigPicks = picks.filter(g=>g.status==="official_pick" && g.edge!=null && Math.abs(g.edge)>0.15);
  bigPicks.length
    ? fail("EDGE-SANITY",`${bigPicks.length} OFFICIAL PICKS with >15% edge — the model's worst historical bets`)
    : ok("EDGE-SANITY","no official pick rests on an implausible edge");

  const loud = picks.filter(g=>g.edge!=null && Math.abs(g.edge)>0.15).length;
  if (loud) warn("EDGE-SANITY",`${loud} games disagree with the market by >15% (expected while unblended, but watch the direction)`);

  // Picks must stay gated until a backtest opens them.
  const anyPick = picks.filter(g=>g.status==="official_pick").length
                + picks.filter(g=>g.total_status==="official_pick").length
                + picks.filter(g=>g.spread_status==="official_pick").length;
  anyPick
    ? warn("PICKS-GATE",`${anyPick} official picks published — confirm PICKS_ENABLED was opened on backtest evidence`)
    : ok("PICKS-GATE","no official picks; gate is closed as intended");
}

// ---- 10. palette discipline ----------------------------------------------
// Gold on cream is 2.0:1 and fails as text; navy carries every text role.
for (const f of ["css/style.css","css/scoreboard.css"]) {
  if (!fs.existsSync(P(f))) continue;
  const css=fs.readFileSync(P(f),"utf8");
  const leftovers=(css.match(/6d5dfc|109,\s*93,\s*252|d9468f|217,\s*70,\s*143|23b8c7/g)||[]).length;
  leftovers ? fail("PALETTE",`${f} has ${leftovers} pre-rebrand colour refs`)
            : ok("PALETTE",`${f} clean of old palette`);
}

// ---- 11. matchup directory growth ----------------------------------------
{
  const dirs=fs.readdirSync(P("nfl")).filter(d=>/-vs-.*-prediction-odds-/.test(d));
  dirs.length > 200 ? warn("DIR-GROWTH",`${dirs.length} matchup directories — time to prune or archive`)
                    : ok("DIR-GROWTH",`${dirs.length} matchup directories`);
}

// ---- 12. team name map covers every team in use --------------------------
// gameKeyFromFullNames() turns the book's "Kansas City Chiefs" into our "KC".
// A relocation, rename or new abbreviation silently drops that game's lines --
// which is indistinguishable from "no lines were posted". Fail, don't warn.
{
  try {
    const { assertTeamMap } = require("./lib/nfl-names");
    const ts = P("data/nfl/team-stats-today.json");
    if (fs.existsSync(ts)) {
      const inUse = JSON.parse(fs.readFileSync(ts,"utf8")).map(t=>t.team);
      const r = assertTeamMap(inUse);
      r.ok ? ok("TEAM-MAP",`all ${inUse.length} teams map to a full club name`)
           : fail("TEAM-MAP",`no full-name mapping for: ${r.missing.join(", ")} — those games lose every prop line`);
    }
  } catch (e) { fail("TEAM-MAP",`team map check could not run: ${e.message}`); }
}

// ---- 13. prop line coverage ----------------------------------------------
// Props are publishable without lines, so absence is not a failure. But a
// SUDDEN COLLAPSE in coverage means name matching broke, and that looks
// exactly like "the books posted nothing" (NFL_WATCH_LIST #23). Surface it.
{
  const pf = P("data/nfl/props-today.json"), of = P("data/nfl/prop-odds-today.json");
  if (!fs.existsSync(pf)) {
    warn("LINE-COVER","no props-today.json to check");
  } else if (!fs.existsSync(of)) {
    warn("LINE-COVER","no prop odds fetched yet — projections publish without lines or leans");
  } else {
    const props = JSON.parse(fs.readFileSync(pf,"utf8"));
    const odds  = JSON.parse(fs.readFileSync(of,"utf8"));
    const posted = (odds.entries||[]).length;
    /*
      DENOMINATOR MATTERS. The first version of this check divided by `posted`,
      which is every player the books price -- 715 entries, most of them
      anytime-TD longshots deep on a roster. We only project 304 players, so
      that ratio could never exceed ~42% and the check FAILED on a perfectly
      healthy run, blocking the publish.

      The question this check actually asks is: of the players WE projected,
      how many found a line? Injured and sidelined players are excluded,
      because a missing line for a player listed Out is correct behaviour, not
      a matching failure.
    */
    const eligible = props.filter(x => !x.sidelined);
    const linked = eligible.filter(x=>x.line!=null||x.market_prob!=null||x.lean_blocked==="one_sided_no_devig").length;
    const rate = eligible.length ? linked/eligible.length : 0;
    if (!posted)          warn("LINE-COVER","odds file present but empty");
    else if (rate < 0.75) fail("LINE-COVER",`only ${linked}/${eligible.length} active projections got a line (${(rate*100).toFixed(0)}%) — name matching is likely broken`);
    else                  ok("LINE-COVER",`${linked}/${eligible.length} active projections matched a line (${(rate*100).toFixed(0)}%) from ${posted} posted`);
  }
}

// ---- 14. no lean may be presented as a pick ------------------------------
// A lean is descriptive. Prop ROI has never been backtested, so nothing in
// the props file may carry a pick flag until it has been.
{
  const pf = P("data/nfl/props-today.json");
  if (fs.existsSync(pf)) {
    const props = JSON.parse(fs.readFileSync(pf,"utf8"));
    const picky = props.filter(x=>x.status==="official_pick"||x.pick===true||x.is_pick===true).length;
    picky ? fail("PROP-GATE",`${picky} prop(s) flagged as a pick — prop ROI has never been measured`)
          : ok("PROP-GATE","no prop is flagged as a pick; gate is closed as intended");
  }
}

// ---- 15. grading ledgers -------------------------------------------------
// The whole point of the NFL grading side is that it ACCUMULATES. A ledger
// that stops growing is indistinguishable from one that is working, until you
// go looking months later and find the sample never moved.
{
  const ledgers = [
    ["nfl-results-log.csv",   "game"],
    ["nfl-props-graded.csv",  "prop"],
    ["odds-history-props.csv","odds observation"]
  ];
  for (const [f, label] of ledgers) {
    const fp = P(`data/nfl/${f}`);
    if (!fs.existsSync(fp)) {
      warn("LEDGER", `${label} ledger not created yet (${f}) — expected until the first graded slate`);
      continue;
    }
    const lines = fs.readFileSync(fp, "utf8").split(/\r?\n/).filter(Boolean);
    const rows = Math.max(0, lines.length - 1);
    // A header with no rows means something wrote the file and then never
    // populated it — worse than the file being absent, because it looks done.
    rows === 0 ? fail("LEDGER", `${f} exists but has 0 rows — created and never written`)
               : ok("LEDGER", `${label} ledger has ${rows} rows`);
  }
}

// ---- 16. tracker feed matches the ledger ---------------------------------
// /nfl/results/ reads tracker.json, not the CSVs. If the generator stops
// running, the page keeps serving a stale record that looks perfectly healthy
// -- the worst failure mode on a page whose whole job is an honest count.
{
  const tf = P("data/nfl/tracker.json"), pf = P("data/nfl/nfl-props-graded.csv");
  if (!fs.existsSync(pf)) {
    warn("TRACKER", "no graded props yet — tracker not expected");
  } else if (!fs.existsSync(tf)) {
    fail("TRACKER", "graded props exist but tracker.json was never built — /nfl/results/ will be empty");
  } else {
    const t = JSON.parse(fs.readFileSync(tf, "utf8"));
    const ledgerDates = new Set(fs.readFileSync(pf, "utf8").split(/\r?\n/).slice(1)
      .filter(Boolean).map(l => l.split(",")[0]));
    // Game calls can be graded on game day (waves, HO-0076) before props are,
    // so the tracker is current when it reaches the newest date in either ledger.
    const gf = P("data/nfl/nfl-results-log.csv");
    // Only dates with a graded call count: a slate with no calls (every game too close or priced out, as
    // Sunday Nov 29's 1pm games) has ledger rows but nothing for the tracker, and failed every publish after.
    if (fs.existsSync(gf)) {
      const [gh, ...gl] = fs.readFileSync(gf, "utf8").split(/\r?\n/).filter(Boolean);
      const hdr = gh.split(",");
      const ri = hdr.indexOf("result"), si = hdr.indexOf("status");
      for (const l of gl) { const c = l.split(","); if ((ri < 0 || c[ri]) && (si < 0 || c[si] === "official_pick")) ledgerDates.add(c[0]); }
    }
    const newest = [...ledgerDates].sort().pop();
    if (t.through !== newest) {
      fail("TRACKER", `tracker covers through ${t.through} but the ledger has ${newest} — rebuild it`);
    } else {
      const calls = (t.counts && t.counts.prop_calls) || 0;
      ok("TRACKER", `tracker current through ${t.through} (${calls} prop calls, ${(t.games||[]).length} games)`);
    }
  }
}

// ---- 17. predictions are frozen before kickoff ---------------------------
// picks-{date}.json is rewritten by every prepare-slate run, including reruns
// that fire after kickoff with the results already in the ratings. Grading
// that file turned a real 6-7 into a published 10-3. The frozen history is the
// only honest source, so verify it is actually being written.
{
  const hf = P("data/nfl/prediction-history.csv");
  const pf = P("data/nfl/picks-today.json");
  if (!fs.existsSync(pf)) {
    warn("FREEZE", "no picks-today.json to check against");
  } else if (!fs.existsSync(hf)) {
    fail("FREEZE", "prediction-history.csv missing — grading would fall back to the rewritable picks file");
  } else {
    const picks = JSON.parse(fs.readFileSync(pf, "utf8"));
    const rows = fs.readFileSync(hf, "utf8").split(/\r?\n/).slice(1).filter(Boolean);
    const dates = new Set(rows.map(l => l.split(",")[1]));
    const slateDate = picks[0] && picks[0].date;
    if (slateDate && !dates.has(slateDate)) {
      fail("FREEZE", `today's slate (${slateDate}) has no frozen prediction — it would be graded from the rewritable file`);
    } else {
      ok("FREEZE", `prediction history covers ${dates.size} slate date(s), ${rows.length} rows`);
    }
  }
}

// ---- 17b. every game got a capture before it kicked off ------------------
// PHI @ JAX (London, 9:30am ET, 2026-10-11) was first captured at 12:34pm ET,
// three hours after kickoff. With no frozen read the grader rightly skipped
// it, so the game and its props left the record without a sound. Warn when
// any game in the last 14 days (the catch-up window) has no capture strictly
// before kickoff, in either prediction history.
{
  const DAYS = 14, now = Number(process.env.NFL_HEALTH_NOW) || Date.now(), missed = new Map();
  for (const f of ["data/nfl/prediction-history.csv", "data/nfl/prop-prediction-history.csv"]) {
    if (!fs.existsSync(P(f))) continue;
    const lines = fs.readFileSync(P(f), "utf8").split(/\r?\n/).filter(Boolean);
    const h = lines.shift().split(",");
    const iC = h.indexOf("captured_at"), iK = h.indexOf("kickoff_utc"), iG = h.indexOf("game_id"), iM = h.indexOf("matchup"), iD = h.indexOf("date");
    if ([iC, iK, iG].some(i => i < 0)) { warn("KICKOFF-COVER", `${f} lacks captured_at/kickoff_utc/game_id columns`); continue; }
    const games = new Map();
    for (const l of lines) {
      const c = l.split(","), k = Date.parse(c[iK]), t = Date.parse(c[iC]);
      if (!Number.isFinite(k) || !Number.isFinite(t)) continue;
      const g = games.get(c[iG]) || { k, first: t, label: `${c[iM]} ${c[iD]}` };
      g.first = Math.min(g.first, t); games.set(c[iG], g);
    }
    for (const [id, g] of games)
      if (g.first >= g.k && g.k <= now && now - g.k <= DAYS * 864e5)
        missed.set(id, `${g.label} (first capture ${Math.round((g.first - g.k) / 6e4)} min after kickoff)`);
  }
  missed.size
    ? warn("KICKOFF-COVER", `${missed.size} game(s) in the last ${DAYS} days had no capture before kickoff and cannot be graded: ${[...missed.values()].slice(0, 3).join("; ")}. Run early kickoffs by hand.`)
    : ok("KICKOFF-COVER", `every game in the last ${DAYS} days was captured before kickoff`);
}

// ---- 18. no published pick contradicts the model -------------------------
// The pick is the side Leo's own probability favours. A pick below 50% means
// the market crept back into the selection, which is exactly what produced
// six cards on teams Leo expected to lose.
{
  const pf = P("data/nfl/picks-today.json");
  if (fs.existsSync(pf)) {
    const picks = JSON.parse(fs.readFileSync(pf, "utf8"));
    const wrong = picks.filter(p => p.model_prob != null && p.model_prob < 0.5);
    wrong.length
      ? fail("PICK-SIDE", `${wrong.length} pick(s) are on a side Leo gives under 50% (e.g. ${wrong[0].pick} ${Math.round(wrong[0].model_prob*100)}%)`)
      : ok("PICK-SIDE", `all ${picks.length} picks are on the side Leo favours`);
  }
}

// ---- 19. moneyline v2 labels match the 60% rule ---------------------------
// A Leo Pick must be strictly above 60%; 60% or less must read Too Close to Call.
{
  const pf = P("data/nfl/picks-today.json");
  if (fs.existsSync(pf)) {
    const picks = JSON.parse(fs.readFileSync(pf, "utf8"));
    const v2 = picks.filter(p => String(p.model_version||"").startsWith("leo-nflml-v2"));
    const bad = v2.filter(p => p.model_prob == null
      || (p.ml_call === "leo_pick") !== (p.model_prob > 0.60)
      || !["leo_pick","too_close_to_call"].includes(p.ml_call));
    if (!v2.length) warn("ML-V2", "picks-today.json is not on leo-nflml-v2 yet");
    else if (bad.length) fail("ML-V2", `${bad.length} game(s) labelled against the 60% rule (e.g. ${bad[0].matchup} ${bad[0].ml_call} at ${Math.round((bad[0].model_prob||0)*100)}%)`);
    else ok("ML-V2", `${v2.length} games on leo-nflml-v2: ${v2.filter(p=>p.ml_call==="leo_pick").length} Leo Picks, ${v2.filter(p=>p.ml_call!=="leo_pick").length} Too Close to Call`);
  }
}

// ---- 20. the Model Tuner runs the live moneyline, not a copy ---------------
// The tuner must load scripts/lib/nfl-moneyline.js and the live model file,
// and at 100% it must reproduce every published probability.
{
  const tuner = P("nfl/tools/model-tuner/index.html");
  const html = fs.existsSync(tuner) ? fs.readFileSync(tuner, "utf8") : "";
  const pf = P("data/nfl/picks-today.json");
  const problems = [];
  if (!html.includes('src="/scripts/lib/nfl-moneyline.js"')) problems.push("tuner does not load scripts/lib/nfl-moneyline.js");
  if (!html.includes("/data/nfl/moneyline-v2-model.json")) problems.push("tuner does not load moneyline-v2-model.json");
  if (fs.existsSync(pf)) {
    const ML = require(P("scripts/lib/nfl-moneyline.js"));
    const live = JSON.parse(fs.readFileSync(P("data/nfl/moneyline-v2-model.json"), "utf8"));
    // A read saved before a refit is checked against the model it was made with (the old file is kept as
    // data/nfl/moneyline-<model_version>-model.json, e.g. leo-nflml-v2 before the Nov 27 QB prior refit).
    const byVersion = v => { if (!v || v === live.model_version) return live; const f = P(`data/nfl/moneyline-${v}-model.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : live; };
    for (const g of JSON.parse(fs.readFileSync(pf, "utf8")).filter(g => g.ml_inputs)) {
      const model = byVersion(g.model_version);
      const home = ML.predictWeighted(model, g.ml_inputs, {});
      const pub = g.pick === g.home ? g.model_prob : 1 - g.model_prob;
      // Neutral sites carry no home field (DEC-20261120-07). Reads saved before the neutral flag was stored
      // (Nov 20 to 22) reproduce only without the intercept: accept that, it is the same live code.
      const neutralOk = !g.ml_inputs.neutral && Math.abs(ML.predictWeighted(model, { ...g.ml_inputs, neutral: 1 }, {}) - pub) <= 0.0006;
      if (Math.abs(home - pub) > 0.0006 && !neutralOk) problems.push(`${g.matchup}: tuner ${home.toFixed(3)} vs published ${pub.toFixed(3)}`);
    }
  }
  problems.length ? fail("TUNER-SYNC", problems[0] + (problems.length > 1 ? ` (+${problems.length-1} more)` : ""))
                  : ok("TUNER-SYNC", "Model Tuner runs the live moneyline code and reproduces today's published numbers");
}

// ---- 21. one copy of the prop model constants -----------------------------
// generate-nfl-props.js, backtest-nfl-props.js and the Model Tuner must all
// read scripts/lib/nfl-props-model.js; a hand-typed copy anywhere drifts.
{
  const problems = [];
  const read = f => fs.existsSync(P(f)) ? fs.readFileSync(P(f), "utf8") : "";
  if (!read("scripts/generate-nfl-props.js").includes('require("./lib/nfl-props-model")')) problems.push("generator does not load lib/nfl-props-model.js");
  if (!read("scripts/backtest-nfl-props.js").includes('require("./lib/nfl-props-model")')) problems.push("backtest does not load lib/nfl-props-model.js");
  const tuner = read("nfl/tools/model-tuner/index.html");
  if (!tuner.includes('src="/scripts/lib/nfl-props-model.js"')) problems.push("tuner does not load scripts/lib/nfl-props-model.js");
  if (/QB\s*:\s*-?\d/.test(tuner.match(/const CAL = \{[^}]*\}/)?.[0] || "")) problems.push("tuner hard-codes its own calibration");
  problems.length ? fail("PROPS-SYNC", problems.join("; "))
                  : ok("PROPS-SYNC", "Generator, backtest and Model Tuner share one prop model file");
}

console.log("=".repeat(58));
console.log(`  ${passes} passed · ${warns} warnings · ${fails} failures\n`);
process.exit(fails ? 1 : 0);
