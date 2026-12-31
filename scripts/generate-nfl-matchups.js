#!/usr/bin/env node
/**
 * NFL matchup data — one record per game on a slate.
 *
 * Deliberately NOT a projection. The 2025 backtest and a fitted logistic
 * regression both showed the model cannot beat the closing line
 * (claude/NFL_BACKTEST_RESULTS.md, claude/NFL_RATINGS_SPEC.md), so these
 * pages present STATS, not predictions: last season alongside this season,
 * the starting QB, the RB / WR1 / WR2, and each side's top three touchdown
 * scorers.
 *
 * Roles are assigned by ACTUAL USAGE, not depth chart:
 *   QB  most pass attempts        RB  most carries        WR  most targets
 */
const { execFileSync } = require("child_process");
const CALLS = require("./lib/nfl-calls");   // DEC-20261102-01
const URLS = require("./lib/nfl-urls");     // SEO-09: nickname addresses from Week 10
const GC = require("./lib/game-card");      // shared cover_prob, over_prob, under_prob, market_p_home, reliability
const { buildRatings, headToHead } = require("./lib/nfl-ratings.js");
const { frozenPredictions, frozenProps } = require("./lib/prediction-history.js");
const { earlyReads } = require("./lib/nfl-early-read.js");
const { splitCsv } = require("./lib/odds-history.js");
const fs=require("fs"), path=require("path");
const ROOT=path.join(__dirname,"..");
const REF_DOC=(()=>{try{return JSON.parse(fs.readFileSync(path.join(ROOT,"data/nfl/referees.json"),"utf8"));}catch(e){return null;}})();
const FEED="https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv";
const REL="https://github.com/nflverse/nflverse-data/releases/download";
const SEASON=2026, PRIOR=2025;

function parseCSV(t){const rows=[];let row=[],f="",q=false;
 for(let i=0;i<t.length;i++){const c=t[i];
  if(q){if(c==='"'){if(t[i+1]==='"'){f+='"';i++;}else q=false;}else f+=c;}
  else if(c==='"')q=true; else if(c===","){row.push(f);f="";}
  else if(c==="\n"){row.push(f);rows.push(row);row=[];f="";} else if(c!=="\r")f+=c;}
 if(f.length||row.length){row.push(f);rows.push(row);}
 const h=rows.shift().map(x=>x.trim());
 return rows.filter(r=>r.length>1).map(r=>Object.fromEntries(h.map((k,i)=>[k,(r[i]??"").trim()])));}
const get=u=>parseCSV(execFileSync("curl",["-sSL","--fail","--max-time","180",u],{maxBuffer:1<<29,encoding:"utf8"}));
const n=v=>{const x=parseFloat(v);return Number.isFinite(x)?x:0;};
const r1=x=>Math.round(x*10)/10;
const r2=x=>Math.round(x*100)/100;
const slug=s=>String(s).toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");

/** Aggregate a player's weekly rows into a season line. */
function agg(rows){
  const s={games:rows.length,att:0,cmp:0,pass_yds:0,pass_td:0,ints:0,sacks:0,
           car:0,rush_yds:0,rush_td:0,tgt:0,rec:0,rec_yds:0,rec_td:0,epa:0};
  rows.forEach(r=>{
    s.att+=n(r.attempts); s.cmp+=n(r.completions); s.pass_yds+=n(r.passing_yards);
    s.pass_td+=n(r.passing_tds); s.ints+=n(r.passing_interceptions); s.sacks+=n(r.sacks_suffered);
    s.car+=n(r.carries); s.rush_yds+=n(r.rushing_yards); s.rush_td+=n(r.rushing_tds);
    s.tgt+=n(r.targets); s.rec+=n(r.receptions); s.rec_yds+=n(r.receiving_yards);
    s.rec_td+=n(r.receiving_tds); s.epa+=n(r.passing_epa)+n(r.rushing_epa)+n(r.receiving_epa);
  });
  const g=s.games||1;
  return {
    games:s.games,
    // passing
    att:s.att, cmp:s.cmp, comp_pct: s.att?r1(100*s.cmp/s.att):null,
    pass_yds:s.pass_yds, pass_ypg:r1(s.pass_yds/g), pass_td:s.pass_td, ints:s.ints,
    ypa: s.att?r1(s.pass_yds/s.att):null, sacks:s.sacks,
    td_int: s.ints?r2(s.pass_td/s.ints):(s.pass_td?null:0),
    // rushing
    car:s.car, rush_yds:s.rush_yds, rush_ypg:r1(s.rush_yds/g), rush_td:s.rush_td,
    ypc: s.car?r1(s.rush_yds/s.car):null,
    // receiving
    tgt:s.tgt, rec:s.rec, rec_yds:s.rec_yds, rec_ypg:r1(s.rec_yds/g), rec_td:s.rec_td,
    ypr: s.rec?r1(s.rec_yds/s.rec):null, catch_pct: s.tgt?r1(100*s.rec/s.tgt):null,
    total_td: s.pass_td+s.rush_td+s.rec_td,
    scrim_td: s.rush_td+s.rec_td,
    epa:r1(s.epa)
  };
}

// Who led the team in pass attempts each week: starts per QB, and the latest.
function qbStarts(rows, team){
  const wk={};
  rows.filter(r=>r.team===team && r.position==="QB").forEach(r=>{
    const w=Number(r.week), a=Number(r.attempts)||0;
    if(a>0 && (!wk[w] || a>wk[w].a)) wk[w]={name:r.player_display_name, a};
  });
  const weeks=Object.keys(wk).map(Number).sort((a,b)=>a-b);
  const count={}; weeks.forEach(w=>{count[wk[w].name]=(count[wk[w].name]||0)+1;});
  return { last: weeks.length ? wk[weeks[weeks.length-1]].name : null,
           starts: Object.entries(count).map(([name,starts])=>({name,starts})).sort((a,b)=>b.starts-a.starts||a.name.localeCompare(b.name)) };
}

/*
  HO-0086: starter = the quarterback in Leo's read (picks file / prediction
  history, the depth chart since DEC-20261031-08). The QB box shows him, with
  his season line from another team when he changed teams, instead of the
  team's leading passer. Without a starter (last season) it stays the leader.
*/
function teamProfile(rows, team, active, starter){
  const mine=rows.filter(r=>r.team===team);
  const byPlayer={};
  mine.forEach(r=>{(byPlayer[r.player_display_name]=byPlayer[r.player_display_name]||[]).push(r);});
  const lines=Object.entries(byPlayer).map(([name,rs])=>({
    name, pos:rs[0].position, ...agg(rs)
  })).filter(p=>!active || active.has(p.name) || p.games>0);

  const top=(pos,key,count)=>lines.filter(p=>p.pos===pos&&p[key]>0)
      .sort((a,b)=>b[key]-a[key]).slice(0,count);
  let qb = top("QB","att",1)[0]||null;
  if(starter && (!qb || qb.name!==starter)){
    const own=lines.find(p=>p.name===starter && p.pos==="QB");
    const else_=rows.filter(r=>r.player_display_name===starter && r.position==="QB");
    qb = own || (else_.length ? { name:starter, pos:"QB", ...agg(else_), other_team: else_[else_.length-1].team }
                              : { name:starter, pos:"QB", games:0, no_stats:true });
  }
  const rbs= top("RB","car",2);
  const wrs= top("WR","tgt",2);
  const te = top("TE","tgt",1)[0]||null;
  // top three touchdown scorers of any position (scrimmage TDs — rushing + receiving)
  const scorers = lines.filter(p=>p.scrim_td>0)
      .sort((a,b)=>b.scrim_td-a.scrim_td || b.total_td-a.total_td)
      .slice(0,3)
      .map(p=>({name:p.name,pos:p.pos,tds:p.scrim_td,rush_td:p.rush_td,rec_td:p.rec_td,games:p.games}));
  return {
    qb, rb1:rbs[0]||null, rb2:rbs[1]||null,
    wr1:wrs[0]||null, wr2:wrs[1]||null, te,
    top_scorers:scorers,
    team_totals: agg(mine)
  };
}

(function main(){
  const target = process.argv[2] || new Date(Date.now()+864e5).toISOString().slice(0,10);
  console.log(`NFL matchups for ${target}`);
  // ESPN fills finals nflverse has not posted yet (HO-0076, DEC-20261115-52).
  const games = require("./lib/nfl-finals").espnOverlay(get(FEED), target).filter(g=>g.gameday===target)
                  .sort((a,b)=>String(a.gametime).localeCompare(String(b.gametime)));
  if(!games.length){ console.log("No games on that date. Nothing written."); return; }

  /*
    PRE-GAME DATA ONLY. The weekly file holds every 2026 stat line, so a rerun
    after kickoff folded THIS game into "this season", the team comparison and
    the Leo ratings -- the page described a game using the game itself.
    Everything in the analysis body now stops at the week before. What
    happened in the game lives only in the Final report at the bottom.
  */
  const gameWeek = Math.min(...games.map(g=>n(g.week)).filter(Number.isFinite));
  const wkCurAll=get(`${REL}/stats_player/stats_player_week_${SEASON}.csv`);
  const wkCur=wkCurAll.filter(r=>Number(r.week) < gameWeek);
  console.log(`  pre-game stats: weeks before ${gameWeek} (${wkCur.length} of ${wkCurAll.length} stat lines)`);
  const wkPri=get(`${REL}/stats_player/stats_player_week_${PRIOR}.csv`);
  let active=null;
  try{
    const ros=get(`${REL}/rosters/roster_${SEASON}.csv`);
    active=new Set(ros.filter(r=>r.status==="ACT").map(r=>r.full_name));
  }catch(e){ console.log("  roster unavailable; including all players with snaps"); }

  // team season totals, both seasons, for the team-vs-team band.
  // agg() sets games = row count, which is right for ONE player but wrong for a
  // team (it counts player-weeks). Team rates must divide by distinct weeks.
  const teamAgg=(rows,team)=>{
    const mine=rows.filter(r=>r.team===team);
    const a=agg(mine);
    const wks=new Set(mine.map(r=>r.week)).size||1;
    return {...a, games:wks,
      pass_ypg:r1(a.pass_yds/wks), rush_ypg:r1(a.rush_yds/wks), rec_ypg:r1(a.rec_yds/wks)};
  };
  const defAgg=(rows,team)=>{
    const opp=rows.filter(r=>r.opponent_team===team);
    const a=agg(opp);
    const wks=new Set(opp.map(r=>r.week)).size||1;
    return {games:wks, pass_ypg:r1(a.pass_yds/wks), rush_ypg:r1(a.rush_yds/wks),
            pass_td:a.pass_td, rush_td:a.rush_td, ints_forced:a.ints};
  };

  // Component ratings for the head-to-head band. Context only: the 2025
  // backtest and a fitted regression both showed these do not improve win
  // probability (claude/NFL_RATINGS_SPEC.md), so they describe the teams --
  // they do not price the game.
  let RTG={}, RTG_PRI={};
  try{
    RTG     = buildRatings(wkCur, wkPri);
    RTG_PRI = buildRatings(wkPri, []);
    console.log(`  ratings: ${Object.keys(RTG).length} teams this season, ${Object.keys(RTG_PRI).length} last`);
  }catch(e){ console.log("  ratings unavailable: "+e.message); }

  // Leo's numbers as they stood BEFORE kickoff -- never the revised file.
  const DATA=path.join(ROOT,"data/nfl");
  const FROZEN_GAMES=frozenPredictions(path.join(DATA,"prediction-history.csv"), target);
  // EARLY READ (DEC-20261102-52, SEO-04): before game day there is no frozen
  // read yet, so the page shows the latest early read from picks-<date>.json,
  // marked early. The game-day gathers replace it with the frozen read.
  const EARLY=process.argv.includes("--early");
  // Any rebuild before kickoff keeps it too, not only --early (scripts/lib/nfl-early-read.js).
  const readJson=f=>{ try{ return JSON.parse(fs.readFileSync(path.join(DATA,f),"utf8")); }catch(e){ return []; } };
  const EARLY_GAMES=earlyReads({ picks:readJson(`picks-${target}.json`), games, prev:readJson(`matchups/${target}.json`), target, early:EARLY });
  const FROZEN_PROPS=frozenProps(path.join(DATA,"prop-prediction-history.csv"), target);
  // Early-read player props & TD chances (Tue/Wed onward, never graded until frozen at kickoff).
  let EARLY_PROPS=[];
  try{
    const pe=JSON.parse(fs.readFileSync(path.join(DATA,"props-early",`${target}.json`),"utf8"));
    if(pe && Array.isArray(pe.props)) EARLY_PROPS=pe.props;
  }catch(e){}
  if(!EARLY_PROPS.length){
    try{
      const te=JSON.parse(fs.readFileSync(path.join(DATA,"td-early",`${target}.json`),"utf8"));
      if(te && Array.isArray(te.props)) EARLY_PROPS=te.props;
    }catch(e){}
  }
  const readLedger=f=>{
    const fp=path.join(DATA,f); if(!fs.existsSync(fp)) return [];
    const L=fs.readFileSync(fp,"utf8").split(/\r?\n/).filter(Boolean); if(L.length<2) return [];
    const h=splitCsv(L[0]);
    return L.slice(1).map(l=>{const c=splitCsv(l);const o={};h.forEach((k,i)=>o[k]=c[i]);return o;})
            .filter(r=>r.date===target);
  };
  const GRADED_GAMES=readLedger("nfl-results-log.csv");
  const GRADED_PROPS=readLedger("nfl-props-graded.csv");
  const num=v=>{const x=parseFloat(v);return Number.isFinite(x)?x:null;};

  const leoRead=(g,matchup)=>{
    const fg=FROZEN_GAMES.find(x=>x.game_id===g.game_id) || EARLY_GAMES.find(x=>x.game_id===g.game_id);
    const frozenYards=FROZEN_PROPS.filter(x=>x.matchup===matchup && x.market!=="ANYTIME_TD");
    const earlyYards=frozenYards.length ? [] : EARLY_PROPS.filter(x=>x.matchup===matchup && x.market!=="ANYTIME_TD");
    const fp=frozenYards.length ? frozenYards : earlyYards;
    const propsEarly=!frozenYards.length && earlyYards.length>0;
    if(!fg && !fp.length) return null;
    return {
      early: !!(fg && fg.early),
      props_early: propsEarly,
      captured_at: fg?fg.captured_at:(fp[0]&&fp[0].captured_at)||null,
      minutes_before_kickoff: fg?fg.minutes_before_kickoff:null,
      game: fg ? { pick:fg.pick, prob:fg.model_prob, market_prob:fg.market_prob, price:fg.price,
                   // leo-nflml-v2: a Leo Pick only above 60%, else Too Close to Call
                   call: String(fg.model_version||"").startsWith("leo-nflml-v2") ? (fg.model_prob>0.60?"leo_pick":"too_close_to_call") : null,
                   // DEC-20261102-01: the three calls, from the frozen read.
                   calls: fg.date >= CALLS.RULES.FROM ? (({ml,spread,total,count})=>({ml,spread,total,count}))(CALLS.calls(fg)) : null,
                   proj_total:fg.proj_total, total_line:fg.total_line, total_side:fg.total_side,
                   proj_spread:fg.proj_spread, spread_line:fg.spread_line, spread_side:fg.spread_side,
                   exp_margin:fg.exp_margin,
                   // Secondary models and the ensemble (leo-nfl-ens-v1), frozen with the same read. Leo (single) stays primary.
                   models: fg.ens_home_prob!=null && fg.ens_home_prob!=="" ? {
                     ens_model: fg.ens_model||"leo-nfl-ens-v1",
                     single: { home_prob: num(fg.raw_model_prob), margin: num(fg.exp_margin) },
                     elo: { home_prob: num(fg.elo_home_prob), margin: num(fg.elo_margin) },
                     eff: { home_prob: num(fg.eff_home_prob), margin: num(fg.eff_margin) },
                     ensemble: { home_prob: num(fg.ens_home_prob), margin: num(fg.ens_margin) } } : null } : null,
      props: fp.map(x=>({ player:x.player, team:x.team, depth:x.depth, market:x.market,
                          projection:x.projection, rate:x.rate_used, volume:x.expected_volume,
                          adj:x.opp_adjustment, games_played:x.games_played }))
    };
  };

  /*
    BOX SCORE. What the people who came for the projection actually want the
    morning after: what the quarterbacks, backs and receivers did. Built from
    the same weekly rows the pre-game profile uses, filtered to this game's
    week, so no new feed and no new failure mode.
  */
  const boxFor=(team, week)=>{
    // wkCurAll, not wkCur: the pre-game profile deliberately stops at the week
    // before kickoff, and the box score is the one place we want THIS game.
    const rows=wkCurAll.filter(r=>r.team===team && n(r.week)===n(week));
    const line=r=>({
      name:r.player_display_name, pos:r.position,
      att:n(r.attempts), cmp:n(r.completions), pass_yds:n(r.passing_yards),
      pass_td:n(r.passing_tds), ints:n(r.passing_interceptions),
      car:n(r.carries), rush_yds:n(r.rushing_yards), rush_td:n(r.rushing_tds),
      tgt:n(r.targets), rec:n(r.receptions), rec_yds:n(r.receiving_yards), rec_td:n(r.receiving_tds)
    });
    const top=(f,k)=>rows.map(line).filter(f).sort((a,b)=>b[k]-a[k]).slice(0,3);
    return {
      team,
      qb: top(x=>x.att>0,"att")[0]||null,
      rb: top(x=>x.car>0 && x.pos!=="QB","car"),   // a QB kneel is not a rushing leader
      wr: top(x=>x.tgt>0 && x.pos!=="QB","rec_yds")
    };
  };

  /*
    TOUCHDOWN PROPS, not touchdown leaders: who Leo gives the best chance of
    scoring IN THIS GAME. Read from the frozen pre-kickoff capture when present,
    falling back to early-read TD projections (Tue/Wed onward) before game day.
  */
  const tdProps=(matchup, teams)=>{
    const frozen=FROZEN_PROPS.filter(x=>x.matchup===matchup && x.market==="ANYTIME_TD");
    const rows=frozen.length ? frozen : EARLY_PROPS.filter(x=>x.matchup===matchup && x.market==="ANYTIME_TD");
    if(!rows.length) return null;
    const bySide={};
    for(const t of teams) bySide[t]=rows.filter(x=>x.team===t)
      .map(x=>({player:x.player, team:x.team, depth:x.depth, prob:num(x.projection)}))
      .filter(x=>x.prob!=null)
      .sort((a,b)=>b.prob-a.prob).slice(0,3);
    if(!(bySide[teams[0]].length||bySide[teams[1]].length)) return null;
    return bySide;
  };
  const tdPropsIsEarly=(matchup)=>{
    const frozen=FROZEN_PROPS.filter(x=>x.matchup===matchup && x.market==="ANYTIME_TD");
    return !frozen.length && EARLY_PROPS.some(x=>x.matchup===matchup && x.market==="ANYTIME_TD");
  };

  // Only once the game is actually over -- nflverse fills `result` on completion.
  const finalReport=(g,matchup)=>{
    if(String(g.result??"").trim()==="") return null;
    const as=n(g.away_score), hs=n(g.home_score);
    if(as==null||hs==null) return null;
    const gg=GRADED_GAMES.filter(x=>x.game_id===g.game_id);
    const pick=m=>{const r=gg.find(x=>x.market===m); return r?{side:r.leo_side, leo:num(r.leo_value),
                   market:num(r.market_value), actual:r.actual_value, result:r.result, beat:r.beat_market}:null;};
    const props=GRADED_PROPS.filter(x=>x.matchup===matchup && x.market!=="ANYTIME_TD" && x.excluded!=="Y" && x.actual!=="")
      .map(x=>({ player:x.player, team:x.team, depth:x.depth, market:x.market,
                 projection:num(x.projection), line:num(x.line), lean:x.lean, actual:num(x.actual),
                 result:x.result, beat:x.beat_line,
                 rate:num(x.rate_used), actual_rate:num(x.actual_rate),
                 volume:num(x.expected_volume), actual_volume:num(x.actual_volume),
                 rate_effect:num(x.rate_effect), volume_effect:num(x.volume_effect) }));
    const tdScored={};
    for(const side of [g.away_team, g.home_team])
      for(const r of wkCurAll.filter(r=>r.team===side && n(r.week)===n(g.week)))
        tdScored[r.player_display_name]=n(r.rushing_tds)+n(r.receiving_tds);
    return { away_score:as, home_score:hs, total:as+hs, margin:hs-as,
             box:{ away: boxFor(g.away_team, g.week), home: boxFor(g.home_team, g.week) },
             td_scored: tdScored,
             winner: hs>as?g.home_team:(as>hs?g.away_team:"TIE"),
             overtime: g.overtime==="1",
             moneyline:pick("moneyline"), total_pick:pick("total"), spread:pick("spread"),
             props, graded: gg.length>0 || props.length>0 };
  };

  /*
    INJURY REPORT, per team. Read from data/nfl/injuries-<date>.json, which
    generate-nfl-model.js writes from the nflverse feed earlier in the same
    gather. Kept only when the report is for THIS game's week. Once a report
    has been captured for a game it is never replaced by a worse one: if a
    later rerun finds no usable report (feed down, or the feed has rolled to
    next week), the copy already in matchups/<date>.json is carried forward.
    Game statuses (Out / Doubtful / Questionable) come with Friday's final
    report; before then a team shows its practice report instead.
  */
  const INJ_ORDER={Out:0,Doubtful:1,Questionable:2};
  const POS_ORDER=["QB","RB","WR","TE","FB","T","G","C","OL","DE","DT","NT","DL","LB","OLB","ILB","MLB","CB","S","FS","SS","DB","K","P","LS"];
  const posRank=p=>{const i=POS_ORDER.indexOf(p);return i<0?99:i;};
  let INJ=null;
  try{
    const fp=path.join(DATA,`injuries-${target}.json`);
    if(fs.existsSync(fp)) INJ=JSON.parse(fs.readFileSync(fp,"utf8"));
  }catch(e){ console.log("  injuries: unreadable ("+e.message+")"); }
  let PREV={};
  try{
    const pf=path.join(ROOT,"data/nfl/matchups",`${target}.json`);
    if(fs.existsSync(pf)) for(const m of JSON.parse(fs.readFileSync(pf,"utf8"))) if(m.injuries) PREV[m.game_id]=m.injuries;
  }catch(e){}
  const injuryReport=g=>{
    const wk=n(g.week);
    const rows=Array.isArray(INJ)?INJ.filter(r=>n(r.week)===wk):[];
    const side=team=>{
      const mine=rows.filter(r=>r.team===team);
      const listed=mine.filter(r=>r.status in INJ_ORDER)
        .sort((a,b)=>INJ_ORDER[a.status]-INJ_ORDER[b.status] || posRank(a.position)-posRank(b.position) || a.player.localeCompare(b.player))
        .map(r=>({player:r.player, pos:r.position, status:r.status, injury:r.injury||"", practice:r.practice||""}));
      const practice=mine.filter(r=>!(r.status in INJ_ORDER))
        .sort((a,b)=>posRank(a.position)-posRank(b.position) || a.player.localeCompare(b.player))
        .map(r=>({player:r.player, pos:r.position, practice:r.practice||"", injury:r.injury||""}));
      return { team, final: listed.length>0, listed, practice };
    };
    const now={ week:wk, captured_at:new Date().toISOString(), away:side(g.away_team), home:side(g.home_team) };
    const usable=rows.length>0;
    const prev=PREV[g.game_id];
    if(!usable) return prev||null;
    // never trade a final report for a practice-only one
    const finals=r=>(r.away.final?1:0)+(r.home.final?1:0);
    if(prev && finals(prev)>finals(now)) return prev;
    return now;
  };

  // HO-0086: quarterback names people read come from the read the numbers
  // came from (prediction history row, else picks-<date>.json), never from
  // games.csv's named QB, which DEC-20261031-08 replaced in the models.
  let PICKS_QB={};
  try{ const pk=JSON.parse(fs.readFileSync(path.join(DATA,`picks-${target}.json`),"utf8"));
       (Array.isArray(pk)?pk:[]).forEach(x=>{PICKS_QB[x.game_id]=x;}); }catch(e){}
  const readQb=(g,side)=>{
    const fg=FROZEN_GAMES.find(x=>x.game_id===g.game_id);
    return (fg && fg[side+"_qb"]) || (PICKS_QB[g.game_id]||{})[side+"_qb"] || g[side+"_qb_name"] || "";
  };

  const out=games.map(g=>{
    const pageSlug=URLS.gameSlug(g.away_team, g.home_team, target);
    const QBN={ [g.away_team]: readQb(g,"away"), [g.home_team]: readQb(g,"home") };
    const qbChange=team=>{
      const st=qbStarts(wkCur, team), now=QBN[team];
      if(!now || !st.last || st.last===now) return null;
      return { starter:now, last_starter:st.last, earlier:st.starts.filter(x=>x.name!==now) };
    };
    // The player QB rating the moneyline model used for that starter (picks file), when it names the same QB.
    const qbRating=team=>{ const side=team===g.home_team?"home":"away", P=PICKS_QB[g.game_id]||{};
      return P[side+"_qb"]===QBN[team] && Number.isFinite(+P[side+"_qb_rating"]) ? +P[side+"_qb_rating"] : null; };
    const profile=team=>{ const t=teamProfile(wkCur, team, active, QBN[team]); const r=qbRating(team);
      if(t.qb && r!=null) t.qb={...t.qb, leo_rating:r}; return t; };
    const build=(team)=>({
      team,
      this_season: profile(team),
      qb_change: qbChange(team),
      last_season: teamProfile(wkPri, team, null),
      team_offense: { this_season: teamAgg(wkCur,team), last_season: teamAgg(wkPri,team) },
      team_defense: { this_season: defAgg(wkCur,team),  last_season: defAgg(wkPri,team) }
    });
    const leoObj = leoRead(g, `${g.away_team} @ ${g.home_team}`);
    const injObj = injuryReport(g);
    const rec = {
      date:target, game_id:g.game_id, slug:pageSlug,
      url:`/nfl/${pageSlug}/`,
      matchup:`${g.away_team} @ ${g.home_team}`,
      away:g.away_team, home:g.home_team,
      kickoff:g.gametime, weekday:g.weekday, week:n(g.week), stadium:g.stadium,
      roof:g.roof, surface:g.surface, div_game:g.div_game==="1",
      away_moneyline:n(g.away_moneyline)||null, home_moneyline:n(g.home_moneyline)||null,
      spread_line:g.spread_line===""?null:n(g.spread_line),
      total_line:g.total_line===""?null:n(g.total_line),
      away_qb_name:QBN[g.away_team], home_qb_name:QBN[g.home_team],
      listed_qb:{ away:g.away_qb_name||"", home:g.home_qb_name||"" },   // games.csv, kept for reference only
      away_coach:g.away_coach, home_coach:g.home_coach,
      sides:{ away: build(g.away_team), home: build(g.home_team) },
      pregame_through_week: gameWeek-1,
      leo: leoObj,
      final_report: finalReport(g, `${g.away_team} @ ${g.home_team}`),
      td_props: tdProps(`${g.away_team} @ ${g.home_team}`, [g.away_team, g.home_team]),
      td_props_early: tdPropsIsEarly(`${g.away_team} @ ${g.home_team}`),
      injuries: injObj,
      referee: (()=>{
        if (!REF_DOC) return null;
        const rg = (REF_DOC.games && REF_DOC.games[g.game_id]) || null;
        if (!rg || !rg.referee) return null;
        const refAll = (REF_DOC.referees && REF_DOC.referees[rg.referee]) || null;
        return {
          name: rg.referee,
          source: rg.source || "",
          location: rg.location || g.location || "Home",
          lean: rg.lean || "neutral",
          rolling_4y: rg.rolling_4y || (refAll && refAll.rolling_4y) || null,
          since_2023: (refAll && refAll.since_2023) || rg.since_2023 || null,
          by_season: (refAll && refAll.by_season) || null
        };
      })(),
      ratings:{
        this_season:{ away: RTG[g.away_team]||null, home: RTG[g.home_team]||null },
        last_season:{ away: RTG_PRI[g.away_team]||null, home: RTG_PRI[g.home_team]||null },
        h2h: headToHead(RTG, g.away_team, g.home_team)
      }
    };
    if (rec.leo && rec.leo.game) {
      const lg = rec.leo.game;
      const probs = GC.computeProbs({
        sport: "nfl",
        leoHomeMargin: num(lg.exp_margin) ?? num(lg.proj_spread),
        mktHomeMargin: lg.spread_line != null ? num(lg.spread_line) : rec.spread_line,
        leoTotal: num(lg.proj_total),
        mktTotal: lg.total_line != null ? num(lg.total_line) : rec.total_line,
        homeMl: rec.home_moneyline,
        awayMl: rec.away_moneyline
      });
      lg.cover_prob = probs.cover_prob;
      lg.cover_side = probs.cover_side;
      lg.spread_diff = probs.spread_diff;
      lg.over_prob = probs.over_prob;
      lg.under_prob = probs.under_prob;
      lg.market_p_home = probs.market_p_home;
      rec.leo.reliability = GC.nflReliability(rec);
      rec.leo.model_at = rec.leo.captured_at || new Date().toISOString();
      rec.leo.lines_at = rec.leo.captured_at || new Date().toISOString();
    }
    return rec;
  });

  const dir=path.join(ROOT,"data/nfl/matchups");
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,`${target}.json`), JSON.stringify(out,null,2));
  if(!EARLY) fs.writeFileSync(path.join(dir,"today.json"), JSON.stringify(out,null,2));

  const withQb=out.filter(m=>m.sides.away.this_season.qb&&m.sides.home.this_season.qb).length;
  const withScorers=out.filter(m=>m.sides.away.this_season.top_scorers.length).length;
  console.log(`  ${out.length} matchups  ·  ${withQb} with both starting QBs  ·  ${withScorers} with TD scorers`);
  console.log(`  injury report on ${out.filter(m=>m.injuries).length} (final game statuses on ${out.filter(m=>m.injuries&&m.injuries.away.final&&m.injuries.home.final).length})`);
  console.log(`  Leo pre-kickoff read on ${out.filter(m=>m.leo).length}  ·  final report on ${out.filter(m=>m.final_report).length}`);
  console.log(`  wrote data/nfl/matchups/${target}.json`);
  out.slice(0,2).forEach(m=>console.log(`    ${m.url}`));
})();
