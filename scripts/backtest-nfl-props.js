#!/usr/bin/env node
/**
 * NFL player-prop backtest — walk-forward accuracy on a completed season.
 *
 * We have no historical prop LINES, so ROI is not measurable. What IS
 * measurable, and matters more at this stage, is whether the projections are
 * accurate and unbiased: MAE against actuals, systematic bias, and whether
 * the model beats the naive baselines it must beat to be worth running at all.
 *
 * Baselines:
 *   season-to-date  — the player's mean so far this season
 *   last-3          — the player's mean over their last three games
 * A projection that cannot beat both is adding nothing.
 *
 * NO LOOKAHEAD: week W is projected from weeks < W only.
 */
const { execFileSync } = require("child_process");
const fs=require("fs"), path=require("path");
const PROPS=require("./lib/nfl-props-model");
const TDM=require("./lib/nfl-td-model");
const REL="https://github.com/nflverse/nflverse-data/releases/download";
const FEED="https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv";
const argv=process.argv.slice(2);
const flag=(n,d)=>{const i=argv.indexOf("--"+n);return i>=0?argv[i+1]:d;};
const SEASON=Number(flag("season",2025)), PRIOR=SEASON-1;

const K_PSEUDO=4, CLAMP_LO=0.85, CLAMP_HI=1.15;
function weights(n){
  if(n>=6) return {recent:.60,season:.40,prior:.00};
  if(n>=3) return {recent:.45,season:.30,prior:.25};
  return {recent:.30,season:.20,prior:.50};
}
function parseCSV(text){
  const rows=[];let row=[],f="",q=false;
  for(let i=0;i<text.length;i++){const c=text[i];
    if(q){if(c==='"'){if(text[i+1]==='"'){f+='"';i++;}else q=false;}else f+=c;}
    else if(c==='"')q=true; else if(c===","){row.push(f);f="";}
    else if(c==="\n"){row.push(f);rows.push(row);row=[];f="";}
    else if(c!=="\r")f+=c;}
  if(f.length||row.length){row.push(f);rows.push(row);}
  const h=rows.shift().map(x=>x.trim());
  return rows.filter(r=>r.length>1).map(r=>Object.fromEntries(h.map((k,i)=>[k,(r[i]??"").trim()])));
}
const get=u=>parseCSV(execFileSync("curl",["-sSL","--fail","--max-time","180",u],
  {maxBuffer:1024*1024*512,encoding:"utf8"}));
const n=v=>{const x=parseFloat(v);return Number.isFinite(x)?x:0;};
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
const ewMean=(a,d)=>{if(!a.length)return 0;let s=0,ws=0;for(let i=0;i<a.length;i++){const w=Math.pow(d,a.length-1-i);s+=w*a[i];ws+=w;}return ws?s/ws:0;};
const shrink=(o,nn,p,k=K_PSEUDO)=>nn?((nn*o)+(k*p))/(nn+k):p;
function blend(cur,pri){
  const w=weights(cur.length);
  const r=mean(cur.slice(-3)), s=mean(cur), p=mean(pri);
  const wp=pri.length?w.prior:0, d=w.recent+w.season+wp;
  return d? ((r*w.recent)+(s*w.season)+(p*wp))/d : 0;
}

const MARKETS=[
  {key:"QB_PASS_YARDS", pos:"QB", rate:g=>g.att?g.pyds/g.att:0, vol:g=>g.att, act:g=>g.pyds, def:"pass"},
  {key:"RB_RUSH_YARDS", pos:"RB", rate:g=>g.car?g.ryds/g.car:0, vol:g=>g.car, act:g=>g.ryds, def:"rush"},
  {key:"WR_REC_YARDS",  pos:"WR", rate:g=>g.tgt?g.recy/g.tgt:0, vol:g=>g.tgt, act:g=>g.recy, def:"pass"}
];

(function main(){
  console.log(`\nNFL PROPS BACKTEST — ${SEASON}, walk-forward, no lookahead\n${"=".repeat(62)}`);
  const games=get(FEED);
  const cur=get(`${REL}/stats_player/stats_player_week_${SEASON}.csv`);
  const pri=get(`${REL}/stats_player/stats_player_week_${PRIOR}.csv`);
  // Injury report as published before each game: sidelined players are never
  // projected, exactly as in the live model.
  let inj=[]; try{ inj=get(`${REL}/injuries/injuries_${SEASON}.csv`); }catch(e){ console.log("injuries unavailable: "+e.message); }
  const sidelined=new Set(inj.filter(r=>(!r.game_type||r.game_type==="REG")&&PROPS.SIDELINED.test(r.report_status||""))
                               .map(r=>r.team+"|"+n(r.week)+"|"+r.gsis_id));
  const homeByWkTeam={};
  for(const g of games){if(n(g.season)!==SEASON)continue;homeByWkTeam[n(g.week)+"|"+g.home_team]=true;homeByWkTeam[n(g.week)+"|"+g.away_team]=false;}
  console.log(`weekly rows: ${SEASON}=${cur.length}  ${PRIOR}=${pri.length}`);

  const norm=r=>({id:r.player_id,player:r.player_display_name,pos:r.position,team:r.team,opp:r.opponent_team,
    week:n(r.week),att:n(r.attempts),pyds:n(r.passing_yards),car:n(r.carries),ryds:n(r.rushing_yards),
    tgt:n(r.targets),recy:n(r.receiving_yards),rair:n(r.receiving_air_yards)});
  // Regular season only: a playoff game is not part of "last season" for the
  // live model either, and post-season weeks are not projected.
  const REG=r=>!r.season_type||r.season_type==="REG";
  const C=cur.filter(REG).map(norm), P=pri.filter(REG).map(norm);
  const qbLeague=PROPS.qbLeagueBaseline(P.filter(r=>r.pos==="QB"));
  // team targets, carries, and passing yards per game, both seasons
  const teamTgt=rows=>{const m={};rows.forEach(r=>{const k=r.team+"|"+r.week;m[k]=(m[k]||0)+r.tgt;});return m;};
  const teamCar=rows=>{const m={};rows.forEach(r=>{const k=r.team+"|"+r.week;m[k]=(m[k]||0)+r.car;});return m;};
  const teamPass=rows=>{const m={};rows.forEach(r=>{const k=r.team+"|"+r.week;m[k]=(m[k]||0)+r.pyds;});return m;};
  const TC=teamTgt(C), TP=teamTgt(P);
  const CC=teamCar(C), CP=teamCar(P);
  const PC=teamPass(C), PP=teamPass(P);
  C.forEach(r=>r.team_car=CC[r.team+"|"+r.week]||0); P.forEach(r=>r.team_car=CP[r.team+"|"+r.week]||0);
  const priorTeamCarAvg={}; { const acc={}; Object.entries(CP).forEach(([k,v])=>{const t=k.split("|")[0];(acc[t]=acc[t]||[]).push(v);});
    Object.entries(acc).forEach(([t,a])=>priorTeamCarAvg[t]=mean(a)); }
  const lgTeamCar=mean(Object.values(CP));
  const priorTeamPassAvg={}; { const acc={}; Object.entries(PP).forEach(([k,v])=>{const t=k.split("|")[0];(acc[t]=acc[t]||[]).push(v);});
    Object.entries(acc).forEach(([t,a])=>priorTeamPassAvg[t]=mean(a)); }
  const lgTeamPass=mean(Object.values(PP));
  const rbPrior=P.filter(r=>r.pos==="RB");
  const rbLeagueRate=PROPS.rbLeagueRate(rbPrior);
  const rbRookieShare=PROPS.rbRookieShare(rbPrior);
  C.forEach(r=>r.team_tgt=TC[r.team+"|"+r.week]||0); P.forEach(r=>r.team_tgt=TP[r.team+"|"+r.week]||0);
  const wrLeague=PROPS.wrLeagueBaseline(P.filter(r=>r.pos==="WR"));
  const priorTeamAvg={}; { const acc={}; Object.entries(TP).forEach(([k,v])=>{const t=k.split("|")[0];(acc[t]=acc[t]||[]).push(v);});
    Object.entries(acc).forEach(([t,a])=>priorTeamAvg[t]=mean(a)); }
  const lgTeamTgt=mean(Object.values(TP));
  const priorBy={}; P.forEach(r=>{(priorBy[r.player]=priorBy[r.player]||[]).push(r);});
  const weeks=[...new Set(C.map(r=>r.week))].filter(w=>w>0).sort((a,b)=>a-b);

  const res={}; MARKETS.forEach(m=>res[m.key]={err:[],errRaw:[],errSeason:[],errLast3:[],bias:[],biasRaw:[],act:[]});

  for(const wk of weeks){
    const hist=C.filter(r=>r.week<wk);
    const slate=C.filter(r=>r.week===wk);
    if(!hist.length) continue;
    const tdScoring=TDM.teamScoring(games,SEASON,wk);
    // defensive yards & rush YPC allowed, per week, from history only
    const dw={}; hist.forEach(r=>{const k=r.opp+"|"+r.week;(dw[k]=dw[k]||{opp:r.opp,wk:r.week,pass:0,rush:0,car:0});dw[k].pass+=r.pyds;dw[k].rush+=r.ryds;dw[k].car+=r.car;});
    const def={}; Object.values(dw).sort((a,b)=>a.wk-b.wk).forEach(v=>{const d=def[v.opp]||(def[v.opp]={pass:[],rush:[],totRush:0,totCar:0});d.pass.push(v.pass);d.rush.push(v.rush);d.totRush+=v.rush;d.totCar+=v.car;});
    const lgPass=mean(Object.values(def).map(d=>mean(d.pass)));
    const totDefRush=Object.values(def).reduce((s,d)=>s+d.totRush,0);
    const totDefCar=Object.values(def).reduce((s,d)=>s+d.totCar,0);
    const lgYpc=totDefCar>0?totDefRush/totDefCar:4.3;
    const histBy={}; hist.forEach(r=>{(histBy[r.player]=histBy[r.player]||[]).push(r);});
    Object.values(histBy).forEach(a=>a.sort((x,y)=>x.week-y.week));
    // Starters exactly as the live model picks them: by usage on his current
    // team so far (recency-decayed for RB), skipping anyone Out or Doubtful.
    const qbStarter={}, wrStarters={}, rbStarters={}; { const cand={QB:{},WR:{},RB:{}};
      Object.entries(histBy).forEach(([pl,gs])=>{ const last=gs[gs.length-1]; if(!cand[last.pos]) return;
        if(sidelined.has(last.team+"|"+wk+"|"+last.id)) return;
        const onTeam=gs.filter(x=>x.team===last.team);
        const vals=onTeam.map(x=>last.pos==="QB"?x.att:(last.pos==="RB"?x.car:x.tgt));
        const use=last.pos==="RB"?ewMean(vals,PROPS.RB_SHARE_DECAY):mean(vals); if(use<=0) return;
        (cand[last.pos][last.team]=cand[last.pos][last.team]||[]).push([pl,use]); });
      Object.entries(cand.QB).forEach(([t,a])=>qbStarter[t]=a.sort((x,y)=>y[1]-x[1])[0][0]);
      Object.entries(cand.WR).forEach(([t,a])=>wrStarters[t]=new Set(a.sort((x,y)=>y[1]-x[1]).slice(0,3).map(x=>x[0])));
      Object.entries(cand.RB).forEach(([t,a])=>rbStarters[t]=new Set(a.sort((x,y)=>y[1]-x[1]).slice(0,2).map(x=>x[0]))); }
    const teamGames={}; Object.entries(TC).forEach(([k,v])=>{const [t,w]=k.split("|");if(Number(w)<wk)(teamGames[t]=teamGames[t]||[]).push(v);});
    const teamCarGames={}; Object.entries(CC).forEach(([k,v])=>{const [t,w]=k.split("|");if(Number(w)<wk)(teamCarGames[t]=teamCarGames[t]||[]).push(v);});
    const teamPassGames={}; Object.entries(PC).forEach(([k,v])=>{const [t,w]=k.split("|");if(Number(w)<wk)(teamPassGames[t]=teamPassGames[t]||[]).push(v);});
    // backfield shares per team, mirroring the live model
    const rbShares={};
    { const byTeam={};
      Object.entries(histBy).forEach(([pl,gs])=>{ const last=gs[gs.length-1]; if(last.pos!=="RB") return;
        (byTeam[last.team]=byTeam[last.team]||[]).push([pl,gs,last]); });
      Object.entries(byTeam).forEach(([t,list])=>{
        const lastWk=Math.max(0,...list.flatMap(([,gs])=>gs.filter(x=>x.team===t).map(x=>x.week)));
        let out=0, avail=0;
        for(const [pl,gs,last] of list){
          const own=gs.filter(x=>x.team===t);
          const sh=PROPS.rbCarries(own,(priorBy[pl]||[]),teamCarGames[t]||[],priorTeamCarAvg[t]||lgTeamCar,rbLeagueRate,0,0,rbRookieShare).share;
          const sidelinedNow=sidelined.has(t+"|"+wk+"|"+last.id);
          const playedLast=own.some(x=>x.week===lastWk);
          if(sidelinedNow && playedLast) out+=sh; else if(!sidelinedNow) avail+=sh;
        }
        rbShares[t]={out,avail};
      }); }
    // Precompute team starting QB projection for v4 WR backup-QB downside guard
    const oppOfTeam={}; slate.forEach(g=>{oppOfTeam[g.team]=g.opp;});
    const teamQbProj={};
    for(const [t,pl] of Object.entries(qbStarter)){
      const opp=oppOfTeam[t]; if(!opp) continue;
      const d=def[opp]||{pass:[]};
      const adj=PROPS.oppPassAdj(mean(d.pass),lgPass,d.pass.length);
      const env=PROPS.gameEnv(tdScoring(t),tdScoring(opp),homeByWkTeam[wk+"|"+t]===true);
      const q=PROPS.qbProjection(histBy[pl]||[],priorBy[pl]||[],qbLeague);
      teamQbProj[t]=Math.max(0, q.rate*(q.att*PROPS.qbScriptAdj(env.margin,env.ptsDiff))*adj + (PROPS.CALIBRATION.QB_PASS_YARDS||0));
    }

    for(const g of slate){
      for(const m of MARKETS){
        if(g.pos!==m.pos) continue;
        const h=histBy[g.player]||[]; if(h.length<1) continue;
        // QB: same starter rule as the live model -- the team's QB with the
        // most attempts per game so far. Scoring backups' cameo games would
        // measure a population the live model never projects.
        if(m.key==="QB_PASS_YARDS" && qbStarter[g.team]!==g.player) continue;
        if(m.key==="WR_REC_YARDS" && !(wrStarters[g.team]&&wrStarters[g.team].has(g.player))) continue;
        if(m.key==="RB_RUSH_YARDS" && !(rbStarters[g.team]&&rbStarters[g.team].has(g.player))) continue;
        if(m.vol(g)<=0) continue;                       // did not participate in that market
        const d=def[g.opp]||{pass:[],rush:[],totRush:0,totCar:0};
        const adj=m.def==="pass"?PROPS.oppPassAdj(mean(d.pass),lgPass,d.pass.length):PROPS.oppRushAdj(d.totRush,d.totCar,lgYpc);
        const env=PROPS.gameEnv(tdScoring(g.team),tdScoring(g.opp),homeByWkTeam[wk+"|"+g.team]===true);
        const pr=priorBy[g.player]||[];
        let rate, vol;
        if(m.key==="QB_PASS_YARDS"){            // v4: cur att>=15 filter + zero-odds qbScriptAdj
          const q=PROPS.qbProjection(h,pr,qbLeague); rate=q.rate; vol=q.att*PROPS.qbScriptAdj(env.margin,env.ptsDiff);
        } else if(m.key==="WR_REC_YARDS"){      // v4.1: shrunk YPT + aDOT prior + target share + backup-QB guard + big-fav blowout trim
          const tpg=teamPassGames[g.team]||[];
          const priorPass=priorTeamPassAvg[g.team]||lgTeamPass;
          const teamPassAvg=(tpg.reduce((a,b)=>a+b,0)+PROPS.TEAM_PASS_PRIOR_GAMES*priorPass)/(tpg.length+PROPS.TEAM_PASS_PRIOR_GAMES);
          rate=PROPS.wrRate(h,pr,wrLeague)*PROPS.wrQbAdj(teamQbProj[g.team],teamPassAvg);
          vol=PROPS.wrTargets(h.filter(x=>x.team===g.team),pr,teamGames[g.team]||[],priorTeamAvg[g.team]||lgTeamTgt,wrLeague.rookieShare).targets*PROPS.wrScriptAdj(env.margin);
        } else if(m.key==="RB_RUSH_YARDS"){      // v4: recency-decayed share + rbScriptAdj + median scale
          const sh=rbShares[g.team]||{out:0,avail:0};
          const q=PROPS.rbCarries(h.filter(x=>x.team===g.team),pr,teamCarGames[g.team]||[],
                                  priorTeamCarAvg[g.team]||lgTeamCar,rbLeagueRate,sh.out,sh.avail,rbRookieShare);
          rate=q.rate; vol=q.carries*PROPS.rbScriptAdj(env.margin)*PROPS.RB_MEDIAN_SCALE;
        } else {
          rate=blend(h.map(m.rate), pr.map(m.rate));
          vol =blend(h.map(m.vol),  pr.map(m.vol));
        }
        const rawProj=Math.max(0, rate*vol*adj);
        const proj=Math.max(0, rawProj + (PROPS.CALIBRATION[m.key]||0));
        const actual=m.act(g);
        res[m.key].err.push(Math.abs(proj-actual));
        res[m.key].errRaw.push(Math.abs(rawProj-actual));
        res[m.key].bias.push(proj-actual);
        res[m.key].biasRaw.push(rawProj-actual);
        res[m.key].act.push(actual);
        res[m.key].errSeason.push(Math.abs(mean(h.map(m.act))-actual));
        res[m.key].errLast3.push(Math.abs(mean(h.slice(-3).map(m.act))-actual));
      }
    }
  }

  console.log(`\n${"MARKET".padEnd(16)}${"n".padStart(6)}${"MAE".padStart(8)}${"season".padStart(9)}${"last3".padStart(8)}${"bias".padStart(8)}   VERDICT (${PROPS.MODEL_VERSION})`);
  const summary={};
  for(const m of MARKETS){
    const r=res[m.key]; if(!r.err.length) continue;
    const mae=mean(r.err), maeRaw=mean(r.errRaw), ms=mean(r.errSeason), m3=mean(r.errLast3), b=mean(r.bias), bRaw=mean(r.biasRaw);
    const beatsBoth = mae<ms && mae<m3;
    const v = beatsBoth ? "beats both baselines"
            : (mae<ms||mae<m3) ? "beats one baseline only"
            : "BEATS NEITHER — adds nothing";
    console.log(`${m.key.padEnd(16)}${String(r.err.length).padStart(6)}${mae.toFixed(1).padStart(8)}${ms.toFixed(1).padStart(9)}${m3.toFixed(1).padStart(8)}${(b>=0?"+":"")+b.toFixed(1).padStart(7)}   ${v}`);
    summary[m.key]={n:r.err.length,mae,mae_raw:maeRaw,mae_season_baseline:ms,mae_last3_baseline:m3,bias:b,bias_raw:bRaw,
                    mean_actual:mean(r.act),beats_both:beatsBoth};
  }
  fs.mkdirSync(path.join(__dirname,"..","data/nfl"),{recursive:true});
  fs.writeFileSync(path.join(__dirname,"..","data/nfl",`backtest-props-${SEASON}.json`),
    JSON.stringify({season:SEASON,model_version:PROPS.MODEL_VERSION,summary},null,2));
  console.log(`\nwrote data/nfl/backtest-props-${SEASON}.json`);
})();
