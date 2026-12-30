#!/usr/bin/env node
/**
 * Render permanent NFL matchup pages from data/nfl/matchups/<date>.json.
 *
 * These are STAT pages, not prediction pages. Both backtests said the model
 * cannot beat the closing line, so the pages lead with what is true — last
 * season beside this season, the starting QB, the skill players and the
 * touchdown scorers — and show the market number as market, not as a pick.
 *
 * Data is inlined per page so each URL is self-contained and indexable.
 */
const fs=require("fs"), path=require("path");
const ROOT=path.join(__dirname,"..");
const TEAMS=require("./lib/nfl-teams");
const URLS=require("./lib/nfl-urls");   // SEO-09 + Option A evergreen matchupUrl
const { staticNav, staticFooter }=require("./lib/static-chrome");
// A page that moved: tells browsers and search engines where it lives now.
// scripts/lib/sitemap.js leaves meta refresh pages out of the sitemap.
const redirectStub=m=>`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>${TEAMS.full(m.away)} vs ${TEAMS.full(m.home)} prediction (moved)</title>
<meta name="robots" content="noindex,follow">
<link rel="canonical" href="https://ndhorizon.com${m.url}">
<meta http-equiv="refresh" content="0; url=${m.url}">
</head><body><p>This page moved to <a href="${m.url}">${TEAMS.full(m.away)} vs ${TEAMS.full(m.home)} prediction</a>.</p></body></html>
`;
const SEO=require("./lib/game-page-seo");
const COPY=require("./lib/nfl-page-copy");
const CALLS=require("./lib/nfl-calls");
const TD_CALLS=require("./lib/nfl-td-calls");
const REC_CALLS=require("./lib/nfl-rec-calls");
const { leansPublic }=require("./lib/lean-cutover");
const EX=require("./lib/nfl-page-extras");   // head to head, rest, FAQ (Lynold, 2026-11-24)   // DEC-20261119-01: saved calls shown under today's rules
const niceDate=d=>new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
const normTdName=s=>String(s||"").toLowerCase().replace(/[^a-z]/g,"").replace(/(jr|sr|ii|iii|iv|v)$/,"");
const _tdDayCache=new Map();
function officialTdCallsForDate(date){
  if(!date || date < TD_CALLS.OFFICIAL_FROM) return [];
  if(_tdDayCache.has(date)) return _tdDayCache.get(date);
  let out=[];
  try{
    const frozenPath=path.join(ROOT,"data/nfl/td-picks",`${date}.json`);
    if(fs.existsSync(frozenPath)){
      const doc=JSON.parse(fs.readFileSync(frozenPath,"utf8"));
      if(doc&&doc.picks&&Array.isArray(doc.picks.official)&&doc.picks.official.length){
        out=doc.picks.official.map(x=>({...x,frozen:true}));
      }
    }
    if(!out.length){
      const gdPath=path.join(ROOT,"data/nfl",`props-${date}.json`);
      const earlyPath=path.join(ROOT,"data/nfl/td-early",`${date}.json`);
      let rows=[];
      if(fs.existsSync(gdPath)){
        const arr=JSON.parse(fs.readFileSync(gdPath,"utf8"));
        if(Array.isArray(arr)) rows=arr.filter(p=>p.market==="ANYTIME_TD");
      }
      if(!rows.length && fs.existsSync(earlyPath)){
        const doc=JSON.parse(fs.readFileSync(earlyPath,"utf8"));
        if(doc&&Array.isArray(doc.props)) rows=doc.props.filter(p=>p.market==="ANYTIME_TD");
      }
      if(rows.length){
        const cands=rows.map(p=>({game_id:p.game_id,player:p.player,team:p.team,position:p.position,chance:p.projection,price:p.price??null,book_chance:p.book_chance??null,sidelined:p.sidelined,td_stats:p.td_stats}));
        out=TD_CALLS.selectDay(cands,3,date).map(x=>({...x,frozen:false}));
      }
    }
  }catch(e){}
  _tdDayCache.set(date,out);
  return out;
}
function officialTdCallsForGame(m){
  if(!m||!m.date||!m.game_id||String(m.date)>="2026-12-20") return [];
  return officialTdCallsForDate(m.date).filter(c=>String(c.game_id)===String(m.game_id));
}
function fairTdOdds(p){
  if(!(p>0 && p<1)) return "";
  const v = p>=0.5 ? -100*p/(1-p) : 100*(1-p)/p;
  const r = Math.round(v/5)*5;
  return r>0 ? `+${r}` : String(r);
}
const amFromProb = p => !(p>0 && p<1) ? null : p>=0.5 ? Math.round(-100*p/(1-p)) : Math.round(100*(1-p)/p);
let _tdOddsRows = null;
function tdMarketOddsMap(){
  if(_tdOddsRows) return _tdOddsRows;
  _tdOddsRows = new Map();
  try{
    const f = path.join(ROOT,"data/nfl/odds-history-props.csv");
    if(!fs.existsSync(f)) return _tdOddsRows;
    const lines = fs.readFileSync(f,"utf8").split(/\r?\n/);
    const head = (lines.shift()||"").split(",");
    const idx = k => head.indexOf(k);
    const iM = idx("market"), iD = idx("date"), iP = idx("player"), iC = idx("captured_at"), iR = idx("implied_prob_raw"), iI = idx("implied_prob");
    for(const l of lines){
      if(!l) continue;
      const c = l.split(",");
      if(c[iM]!=="ANYTIME_TD") continue;
      const key = `${c[iD]}|${normTdName(c[iP])}`;
      const t = Date.parse(c[iC]||"");
      const pr = +(c[iR]||c[iI]);
      if(!(pr>0 && pr<1) || !Number.isFinite(t)) continue;
      if(!_tdOddsRows.has(key)) _tdOddsRows.set(key,[]);
      _tdOddsRows.get(key).push({t, p:pr});
    }
  }catch(e){}
  return _tdOddsRows;
}
function tdMarketPriceFor(date, player, kickIso){
  const list = tdMarketOddsMap().get(`${date}|${normTdName(player)}`);
  if(!list||!list.length) return null;
  const ko = kickIso ? Date.parse(kickIso) : Infinity;
  let best = null;
  for(const o of list){
    if(Number.isFinite(ko) && !(o.t<=ko)) continue;
    if(!best || o.t>best.t) best = o;
  }
  return best ? { price: amFromProb(best.p), p: best.p } : null;
}
const _fullTdCache = new Map();
function fullTdRowsForGame(m){
  if(!m||!m.date||!m.game_id) return [];
  const cKey = `${m.date}|${m.game_id}`;
  if(_fullTdCache.has(cKey)) return _fullTdCache.get(cKey);
  let rows = [], source = "game day";
  try{
    const gdPath = path.join(ROOT,"data/nfl",`props-${m.date}.json`);
    const earlyPath = path.join(ROOT,"data/nfl/td-early",`${m.date}.json`);
    if(fs.existsSync(gdPath)){
      const arr = JSON.parse(fs.readFileSync(gdPath,"utf8"));
      if(Array.isArray(arr)) rows = arr.filter(p=>p.market==="ANYTIME_TD" && String(p.game_id)===String(m.game_id) && p.projection>0);
    }
    const earlyDoc = fs.existsSync(earlyPath) ? JSON.parse(fs.readFileSync(earlyPath,"utf8")) : null;
    const earlyRows = earlyDoc && Array.isArray(earlyDoc.props) ? earlyDoc.props.filter(p=>String(p.game_id)===String(m.game_id) && p.projection>0) : [];
    if(!rows.length && earlyRows.length){ rows = earlyRows; source = "early"; }
    else if(rows.length && earlyRows.length){
      const stMap = new Map(earlyRows.filter(p=>p.td_stats).map(p=>[normTdName(p.player), p.td_stats]));
      rows = rows.map(p=>p.td_stats ? p : { ...p, td_stats: stMap.get(normTdName(p.player)) || null });
    }
  }catch(e){}
  const ko = SEO.easternToIso(m.date, m.kickoff || "13:00");
  const out = rows.sort((a,b)=>b.projection-a.projection).slice(0,8).map(p=>{
    const mk = tdMarketPriceFor(m.date, p.player, ko);
    return { ...p, source, leo_odds: fairTdOdds(p.projection), market: mk ? mk.price : (p.price ?? null), market_p: mk ? mk.p : (p.book_chance ?? null) };
  });
  _fullTdCache.set(cKey, out);
  return out;
}
const _recDayCache=new Map();
function officialRecCallsForDate(date){
  if(!date || date < REC_CALLS.OFFICIAL_FROM) return [];
  if(_recDayCache.has(date)) return _recDayCache.get(date);
  let out=[];
  try{
    const frozenPath=path.join(ROOT,"data/nfl/rec-picks",`${date}.json`);
    if(fs.existsSync(frozenPath)){
      const doc=JSON.parse(fs.readFileSync(frozenPath,"utf8"));
      if(doc&&Array.isArray(doc.calls)&&doc.calls.length){
        out=doc.calls.map(x=>({...x,frozen:!!doc.frozen}));
      }
    }
    if(!out.length){
      const gdPath=path.join(ROOT,"data/nfl",`props-${date}.json`);
      if(fs.existsSync(gdPath)){
        const arr=JSON.parse(fs.readFileSync(gdPath,"utf8"));
        if(Array.isArray(arr)) out=REC_CALLS.selectDay(arr.filter(p=>p.market==="WR_REC_YARDS")).map(x=>({...x,frozen:false}));
      }
    }
  }catch(e){}
  _recDayCache.set(date,out);
  return out;
}
function officialRecCallsForGame(m){
  if(!m||!m.date||!m.game_id) return [];
  return officialRecCallsForDate(m.date).filter(c=>String(c.game_id)===String(m.game_id));
}
// Heavy-Juice Fades removed from the site (Lynold, 2026-12-21). Past ledger files stay in data/nfl/juice-fade/.
function officialJuiceFadeForDate(){ return []; }
function officialJuiceFadeForGame(m){
  if(!m||!m.date||!m.game_id) return [];
  return officialJuiceFadeForDate(m.date).filter(c=>String(c.game_id)===String(m.game_id));
}

/* Leo's two most likely scorers in the game, from the frozen TD props.
   2023-25 backtest (data/nfl/backtest-td.json): the top pick scored 47% of the
   time and at least one of the top two scored 69%. Said on the page so
   nobody reads a 60% as a lock. */
function topScorers(m){
  const T=m.td_props; if(!T) return [];
  return [...(T[m.away]||[]),...(T[m.home]||[])].filter(x=>x.prob!=null)
    .sort((a,b)=>b.prob-a.prob).slice(0,2);
}

// Thanksgiving 2026 (SEO-26 part A, OD-06, Lynold Nov 19 and Nov 22): until the first Thanksgiving kickoff the free
// card box on every Week 12 page says the free list gets the full member brief on Thursday. Pages re-rendered after
// the kickoff go back to the usual copy by themselves.
const TG_UNTIL = Date.parse("2026-11-26T18:00:00Z");   // Bears at Lions, 1:00pm ET
const isThanksgivingWeek = (season, week) => +season === 2026 && +week === 12 && Date.now() < TG_UNTIL;
const TG_BOX = {
  head: "Free on Thanksgiving: the full member brief",
  line: "Join the free list and on Thursday you get the brief Leo members receive: every call on the Thanksgiving games, the reasoning and the inputs behind it. After that, the free card before every slate.",
  thanks: "You are on the list. Thursday&rsquo;s brief arrives before the first kickoff."
};

/* Free email signup, in the page body. Posts to the same signup Worker and
   list as the footer form (free-preview); scripts/send-nfl-card-emails.js
   sends that list the NFL card on game days. */
function signupBox(m){
  if (isThanksgivingWeek(m.season || 2026, m.week)) return `
  <div class="nfl-signup" id="free-card">
    <div><b>${TG_BOX.head}</b>
    <p>${TG_BOX.line}</p></div>
    <form class="lydia-signup-form" data-list="free-preview" data-thanks="${TG_BOX.thanks}">
      <input type="email" name="email" required placeholder="you@email.com" aria-label="Email address">
      <input type="hidden" name="bot-field">
      <button class="btn blue" type="submit">Send me the free card</button>
    </form>
  </div>`;
  return `
  <div class="nfl-signup leo-conv" id="free-card">
    <div>
      <b>Get ${esc(TEAMS.nick(m.away))} at ${esc(TEAMS.nick(m.home))} Final Read &amp; Free NFL Card</b>
      <div class="leo-proof-strip" data-leo-proof-strip="nfl"></div>
      <p>Game-day win chances, Official Calls, Anytime TDs, WR Yards, and referee splits before kickoff. Free, zero spam.</p>
    </div>
    <form class="lydia-signup-form" data-list="free-preview" data-thanks="You&rsquo;re on the list. The next free NFL &amp; NBA card arrives before the next slate.">
      <input type="email" name="email" required placeholder="Enter your email" aria-label="Email address">
      <input type="hidden" name="bot-field">
      <button class="btn blue" type="submit">Send Free Card &rarr;</button>
    </form>
    <div style="grid-column:1 / -1;font-size:.75rem;color:rgba(245,240,232,.78)">Want every call&rsquo;s reasoning &amp; morning miss reviews? <a href="/membership/#samples" style="color:#F5F0E8;font-weight:700;text-decoration:underline">Read a Member Brief sample</a> &middot; <a href="/membership/#join" style="color:#E4C878;font-weight:800;text-decoration:none">Start 7-day free trial ($0 for 7 days, then $10/wk) &rarr;</a></div>
  </div>`;
}
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const v=(x,d="—")=>(x==null||x===""||Number.isNaN(x))?d:x;
const fmtAm=x=>x==null?"—":(x>0?"+"+x:""+x);
const d2=x=>x==null?"\u2014":Number(x).toFixed(2);

function qbRow(q){
  if(!q) return `<tr><td colspan="8" class="none">No qualifying passer</td></tr>`;
  if(q.no_stats) return `<tr><td class="pl">${esc(q.name)} <span class="rl">no passes this season</span></td><td colspan="7" class="none">Starts in Leo\u2019s read</td></tr>`;
  const with_ = q.other_team ? ` <span class="rl">with the ${esc(TEAMS.nick(q.other_team))}</span>` : "";
  return `<tr><td class="pl">${esc(q.name)}${with_}</td><td>${v(q.games)}</td><td>${v(q.cmp)}/${v(q.att)}</td>
    <td>${v(q.comp_pct)}%</td><td><b>${v(q.pass_yds)}</b></td><td>${v(q.pass_ypg)}</td>
    <td>${v(q.pass_td)} / ${v(q.ints)}</td><td>${v(q.ypa)}</td></tr>`;
}
function rbRow(p){
  if(!p) return `<tr><td colspan="6" class="none">No qualifying rusher</td></tr>`;
  return `<tr><td class="pl">${esc(p.name)}</td><td>${v(p.games)}</td><td>${v(p.car)}</td>
    <td><b>${v(p.rush_yds)}</b></td><td>${v(p.ypc)}</td><td>${v(p.rush_td)}</td></tr>`;
}
function wrRow(p,label){
  if(!p) return `<tr><td colspan="7" class="none">No qualifying ${label}</td></tr>`;
  return `<tr><td class="pl">${esc(p.name)} <span class="rl">${label}</span></td><td>${v(p.games)}</td>
    <td>${v(p.rec)}/${v(p.tgt)}</td><td>${v(p.catch_pct)}%</td><td><b>${v(p.rec_yds)}</b></td>
    <td>${v(p.rec_ypg)}</td><td>${v(p.rec_td)}</td></tr>`;
}

// The game's own week page, not /nfl/week/ (which moves to the newest week).
// Season = the year the season started (January games belong to last year's).
function weekUrl(m){
  if(!m||!m.week||!m.date) return "/nfl/week/";
  const y=+m.date.slice(0,4), mo=+m.date.slice(5,7);
  return `/nfl/week/${mo>=3?y:y-1}-week-${m.week}/`;
}
function sideBlock(side, seasonKey, seasonLabel, rating){
  const p=side[seasonKey];
  // Leo's QB rating sits beside the passer's line so the two sides can be
  // compared directly without scrolling back up to the ratings band.
  // HO-0086: the starter's own rating from Leo's read when the read carries it.
  const own = p && p.qb && p.qb.leo_rating!=null ? p.qb.leo_rating : null;
  if(own!=null) rating = { ...(rating||{}), qb_rating: own };
  const qbBadge = (rating && rating.qb_rating!=null)
    ? `<span class="qbr" title="Leo QB rating: 50 is league average, 15 points per standard deviation">
         <em>Leo QB</em><b>${rating.qb_rating.toFixed(0)}</b></span>` : "";
  return `
  <div class="statcard">
    <div class="sc-head"><img src="/img/nfl/${encodeURIComponent(side.team)}.png" alt=""><b>${esc(side.team)}</b>
      <span class="sc-season">${esc(seasonLabel)}</span></div>
    <div class="sc-body">
      <h4>Quarterback ${qbBadge}</h4>
      <div class="tw"><table><thead><tr><th>${esc(side.team)} QB</th><th>G</th><th>C/A</th><th>CMP%</th><th>YDS</th><th>YPG</th><th>TD/INT</th><th>YPA</th></tr></thead>
      <tbody>${qbRow(p.qb)}</tbody></table></div>

      <h4>Running back</h4>
      <div class="tw"><table><thead><tr><th>${esc(side.team)} RB</th><th>G</th><th>CAR</th><th>YDS</th><th>YPC</th><th>TD</th></tr></thead>
      <tbody>${rbRow(p.rb1)}${p.rb2?rbRow(p.rb2):""}</tbody></table></div>

      <h4>Receivers</h4>
      <div class="tw"><table><thead><tr><th>${esc(side.team)} REC</th><th>G</th><th>R/T</th><th>CTCH%</th><th>YDS</th><th>YPG</th><th>TD</th></tr></thead>
      <tbody>${wrRow(p.wr1,"WR1")}${wrRow(p.wr2,"WR2")}${p.te?wrRow(p.te,"TE"):""}</tbody></table></div>
    </div>
  </div>`;
}

function scorers(side, label){
  const s=side.this_season.top_scorers||[];
  if(!s.length) return `<div class="tdcard"><div class="td-head"><img src="/img/nfl/${encodeURIComponent(side.team)}.png" alt=""><b>${esc(side.team)}</b></div>
    <p class="none">No touchdowns scored yet this season.</p></div>`;
  return `<div class="tdcard"><div class="td-head"><img src="/img/nfl/${encodeURIComponent(side.team)}.png" alt=""><b>${esc(side.team)}</b>
      <span class="sc-season">${esc(label)}</span></div>
    <ol class="tdlist">${s.map(x=>`<li><span class="tdn">${esc(x.name)}</span>
      <span class="tdp">${esc(x.pos)}</span>
      <span class="tdc">${x.tds}</span>
      <span class="tdd">${x.rush_td} rush &middot; ${x.rec_td} rec</span></li>`).join("")}</ol></div>`;
}


/**
 * Column heads for any comparison table: logo + abbreviation on each side,
 * repeated at every band. Module scope because both page() and
 * ratingsSection() emit these tables — a page-scoped helper was invisible to
 * the latter.
 */
function vsHead(m, band){
  return `<tr class="vshead">
    <th><span class="vst"><img src="/img/nfl/${encodeURIComponent(m.away)}.png" alt="">${esc(m.away)}</span></th>
    <th class="vsband">${esc(band)}</th>
    <th><span class="vst vsr">${esc(m.home)}<img src="/img/nfl/${encodeURIComponent(m.home)}.png" alt=""></span></th></tr>`;
}

/** One rating row: two 0-100 scores facing each other with a shared bar. */
function ratingRow(label, a, h, hint){
  if (a==null || h==null) return "";
  const aw=Math.max(2,Math.min(98,a)), hw=Math.max(2,Math.min(98,h));
  const lead = a>h ? "a" : (h>a ? "h" : "");
  return `<div class="rrow">
    <span class="rv rva ${lead==="a"?"lead":""}">${a.toFixed(0)}</span>
    <span class="rlab">${esc(label)}${hint?`<em>${esc(hint)}</em>`:""}</span>
    <span class="rv rvh ${lead==="h"?"lead":""}">${h.toFixed(0)}</span>
    <span class="rbar"><i class="ra" style="width:${aw/2}%"></i><i class="rh" style="width:${hw/2}%"></i></span>
  </div>`;
}
/** A plain stat comparison line with optional plain-English hint (lower-is-better aware). */
function statRow(label, a, h, fmt=x=>v(x), lowerBetter=false, hint=""){
  if (a==null && h==null) return "";
  const lead = (a==null||h==null) ? "" : (lowerBetter ? (a<h?"a":(h<a?"h":"")) : (a>h?"a":(h>a?"h":"")));
  return `<tr><td class="${lead==="a"?"lead":""}">${fmt(a)}</td><th>${esc(label)}${hint?`<span class="vs-hint">${esc(hint)}</span>`:""}</th><td class="${lead==="h"?"lead":""}">${fmt(h)}</td></tr>`;
}

function ratingsSection(m){
  const R=m.ratings; if(!R) return "";
  const cur=R.this_season, pri=R.last_season;
  if(!cur||!cur.away||!cur.home) return "";
  const A=cur.away, H=cur.home, Ap=pri&&pri.away, Hp=pri&&pri.home;
  const AN=TEAMS.nick(m.away), HN=TEAMS.nick(m.home);
  const g=m.leo&&m.leo.game;
  const favCode=g&&g.pick?g.pick:(H.overall>=A.overall?m.home:m.away);
  const favNick=TEAMS.nick(favCode), dogNick=favCode===m.home?AN:HN;
  const pc=x=>x==null?"—":(x*100).toFixed(1)+"%";
  const sgN=x=>x==null?"—":(x>0?"+":"")+Number(x).toFixed(2);
  const sg1=x=>x==null?"—":(x>0?"+":"")+Number(x).toFixed(1);
  const epaF=x=>x==null?"—":(x>0?"+":"")+Number(x).toFixed(3);
  const poss=s=>/s$/i.test(String(s||""))?`${s}'`:`${s}'s`;
  const spreadLabel=m.spread_line!=null&&m.spread_line!==""?(+m.spread_line===0?"Even":`${TEAMS.nick(+m.spread_line>0?m.home:m.away)} -${Math.abs(+m.spread_line)}`):null;

  // ---------- 1. RATINGS DECISION CARD ----------
  const ovDiff=(H.overall!=null&&A.overall!=null)?(H.overall-A.overall):0;
  const ovLeadNick=Math.abs(ovDiff)<2?null:(ovDiff>0?HN:AN);
  const rVerdict=ovLeadNick?`${Math.abs(ovDiff)>=7?"Clear":"Slight"} Edge: ${ovLeadNick} (+${Math.abs(ovDiff).toFixed(1)})`:"Even Overall";
  const rPillCls=ovLeadNick?(ovLeadNick===favNick?"fav":"dog"):"even";

  // Unit-vs-unit lenses: Away Off vs Home Def, Home Off vs Away Def, QB + YoY trend
  const rLenses=[];
  if(A.off_rating!=null && H.def_rating!=null){
    const d=A.off_rating-H.def_rating;
    const tag=d>=5?`${AN} Off +${Math.round(d)}`:d<=-5?`${HN} Def +${Math.round(-d)}`:"Even clash";
    const cls=d>=5?(AN===favNick?"fav":"dog"):d<=-5?(HN===favNick?"fav":"dog"):"even";
    const txt=d<=-5
      ? `The ${AN} offense (${Math.round(A.off_rating)}) walks into a stronger ${HN} defense (${Math.round(H.def_rating)}). Sustaining drives will be an uphill climb.`
      : d>=5
        ? `The ${AN} offense (${Math.round(A.off_rating)}) outgrades the ${HN} defense (${Math.round(H.def_rating)}), giving ${AN} a real scoring lane.`
        : `The ${AN} offense (${Math.round(A.off_rating)}) grades nearly even with the ${HN} defense (${Math.round(H.def_rating)}).`;
    rLenses.push({ title:`${AN} Offense vs ${HN} Defense`, badge:tag, cls, text:txt });
  }
  if(H.off_rating!=null && A.def_rating!=null){
    const d=H.off_rating-A.def_rating;
    const tag=d>=5?`${HN} Off +${Math.round(d)}`:d<=-5?`${AN} Def +${Math.round(-d)}`:"Even clash";
    const cls=d>=5?(HN===favNick?"fav":"dog"):d<=-5?(AN===favNick?"fav":"dog"):"even";
    const txt=d<=-5
      ? `The ${AN} defense (${Math.round(A.def_rating)}) outgrades the ${HN} offense (${Math.round(H.off_rating)}), which can keep ${HN} from pulling away.`
      : d>=5
        ? `The ${HN} offense (${Math.round(H.off_rating)}) holds a clear edge over the ${AN} defense (${Math.round(A.def_rating)}), supporting ${HN} scoring upside.`
        : `The ${HN} offense (${Math.round(H.off_rating)}) and ${AN} defense (${Math.round(A.def_rating)}) grade close, so red-zone execution decides possessions.`;
    rLenses.push({ title:`${HN} Offense vs ${AN} Defense`, badge:tag, cls, text:txt });
  }
  if(A.qb_rating!=null && H.qb_rating!=null){
    const qd=H.qb_rating-A.qb_rating;
    const qLead=Math.abs(qd)<3?null:(qd>0?HN:AN);
    const yoyBits=[];
    if(Ap&&Ap.overall!=null&&A.overall!=null) yoyBits.push(`${AN} ${Math.round(Ap.overall)} \u2192 ${Math.round(A.overall)}`);
    if(Hp&&Hp.overall!=null&&H.overall!=null) yoyBits.push(`${HN} ${Math.round(Hp.overall)} \u2192 ${Math.round(H.overall)}`);
    const tag=qLead?`${qLead} QB +${Math.round(Math.abs(qd))}`:"QBs even";
    const cls=qLead?(qLead===favNick?"fav":"dog"):"even";
    const txt=qLead
      ? `${qLead} hold the quarterback edge (${Math.round(Math.max(A.qb_rating,H.qb_rating))} vs ${Math.round(Math.min(A.qb_rating,H.qb_rating))}), the single highest-weighted input in Leo's win model.${yoyBits.length?` Year-over-year overall trend: ${yoyBits.join(", ")}.`:""}`
      : `Both starters grade evenly (${AN} ${Math.round(A.qb_rating)} vs ${HN} ${Math.round(H.qb_rating)}), shifting weight to supporting units and home field.${yoyBits.length?` Year-over-year overall: ${yoyBits.join(", ")}.`:""}`;
    rLenses.push({ title:"Quarterback Gap & Trajectory", badge:tag, cls, text:txt });
  }
  const rVerdictTxt=(()=>{
    const rParts=[
      { k:"quarterback", a:A.qb_rating, h:H.qb_rating },
      { k:"offense", a:A.off_rating, h:H.off_rating },
      { k:"defense", a:A.def_rating, h:H.def_rating }
    ].filter(x=>x.a!=null&&x.h!=null).sort((x,y)=>Math.abs(y.a-y.h)-Math.abs(x.a-x.h));
    const top=rParts[0];
    if(!top) return `Ratings are close across all three phases, making price and situational context more decisive than raw roster talent.`;
    const hi=top.a>top.h?AN:HN, gap=Math.round(Math.abs(top.a-top.h));
    if(ovLeadNick && ovLeadNick===favNick && Math.abs(ovDiff)>=5){
      return `Ratings clearly favor the ${favNick}${spreadLabel?` (market ${spreadLabel})`:""}: their +${gap}-point edge at ${top.k} drives a +${Math.abs(ovDiff).toFixed(1)} overall gap on Leo's 0-100 scale.`;
    }
    if(ovLeadNick && ovLeadNick!==favNick){
      return `Season ratings actually lean ${ovLeadNick} (+${Math.abs(ovDiff).toFixed(1)} overall, led by +${gap} at ${top.k}), which is a reason for caution before laying a steep price on ${favNick}.`;
    }
    return `Both rosters grade within ${Math.abs(ovDiff).toFixed(1)} points overall (widest gap: ${hi} +${gap} at ${top.k}). Tight talent profiles usually favor taking points over laying a big spread.`;
  })();

  // ---------- 2. EFFICIENCY DECISION CARD ----------
  const passDiff=(A.epa_per_dropback!=null&&H.epa_per_dropback!=null)?(H.epa_per_dropback-A.epa_per_dropback):null;
  const defDiff=(A.def_epa_per_play!=null&&H.def_epa_per_play!=null)?(A.def_epa_per_play-H.def_epa_per_play):null; // positive = home def better (lower def epa)
  let effScore=0;
  if(passDiff!=null) effScore += passDiff>0.025?1:passDiff<-0.025?-1:0;
  if(defDiff!=null) effScore += defDiff>0.02?1:defDiff<-0.02?-1:0;
  const effLead=effScore>0?HN:effScore<0?AN:null;
  const effVerdict=effLead?`Edge: ${effLead}`:"Split Efficiency";
  const effPillCls=effLead?(effLead===favNick?"fav":"dog"):"even";

  const eLenses=[];
  if(passDiff!=null){
    const pHi=passDiff>0?HN:AN, pHiV=passDiff>0?H:A, pLoV=passDiff>0?A:H;
    const gap=Math.abs(passDiff);
    const cls=gap<0.025?"even":(pHi===favNick?"fav":"dog");
    eLenses.push({
      title:"Passing Efficiency (EPA & CPOE)",
      badge:gap<0.025?"Even":`${pHi} +${gap.toFixed(3)} EPA/db`,
      cls,
      text:gap>=0.03
        ? `${pHi} generate ${epaF(pHiV.epa_per_dropback)} EPA/dropback (${sg1(pHiV.cpoe)}% CPOE) vs ${epaF(pLoV.epa_per_dropback)} (${sg1(pLoV.cpoe)}% CPOE). Passing efficiency is the stickiest predictor of scoring margin.`
        : `Both passing attacks grade closely (${AN} ${epaF(A.epa_per_dropback)} vs ${HN} ${epaF(H.epa_per_dropback)} EPA/dropback), putting pressure on pass protection and third downs.`
    });
  }
  if(A.def_sack_rate!=null && H.def_sack_rate!=null && A.sack_rate_taken!=null && H.sack_rate_taken!=null){
    const aPres=(A.def_sack_rate+H.sack_rate_taken)/2; // PIT pass rush vs JAX OL
    const hPres=(H.def_sack_rate+A.sack_rate_taken)/2; // JAX pass rush vs PIT OL
    const hiDef=aPres>hPres?AN:HN, tgtOff=aPres>hPres?HN:AN;
    const hiDefR=aPres>hPres?A.def_sack_rate:H.def_sack_rate, tgtOlR=aPres>hPres?H.sack_rate_taken:A.sack_rate_taken;
    const diffP=Math.abs(aPres-hPres);
    eLenses.push({
      title:"Pass Rush vs Protection",
      badge:diffP<0.008?"Balanced trenches":`${hiDef} rush edge`,
      cls:diffP<0.008?"even":(hiDef===favNick?"fav":"dog"),
      text:`${poss(hiDef)} pass rush (${pc(hiDefR)} Def Sack%) against ${poss(tgtOff)} protection (${pc(tgtOlR)} Sack% taken) is the cleaner pressure mismatch. Negative plays from sacks are the fastest drive killer.`
    });
  }
  if(A.def_epa_per_play!=null && H.def_epa_per_play!=null){
    const bothTough=A.def_epa_per_play<0 && H.def_epa_per_play<0;
    const bothSoft=A.def_epa_per_play>0.03 && H.def_epa_per_play>0.03;
    const dLead=A.def_epa_per_play<H.def_epa_per_play?AN:HN;
    const dGap=Math.abs(A.def_epa_per_play-H.def_epa_per_play);
    eLenses.push({
      title:"Defensive Snap Quality & Explosives",
      badge:dGap<0.015?"Defenses even":`${dLead} Def ${epaF(Math.min(A.def_epa_per_play,H.def_epa_per_play))}`,
      cls:dGap<0.015?"even":(dLead===favNick?"fav":"dog"),
      text:bothTough
        ? `Both defenses prevent expected points (${AN} ${epaF(A.def_epa_per_play)}, ${HN} ${epaF(H.def_epa_per_play)} Def EPA/play), pointing toward tighter drives where explosive plays (${AN} ${pc(A.explosive_rate)} vs ${HN} ${pc(H.explosive_rate)}) swing the scoreboard.`
        : bothSoft
          ? `Both defenses surrender positive EPA (${AN} ${epaF(A.def_epa_per_play)}, ${HN} ${epaF(H.def_epa_per_play)}), creating cleaner scoring efficiency and Over upside.`
          : `${dLead} hold the tougher per-play defense (${epaF(Math.min(A.def_epa_per_play,H.def_epa_per_play))} vs ${epaF(Math.max(A.def_epa_per_play,H.def_epa_per_play))} Def EPA/play). Explosive play rate: ${AN} ${pc(A.explosive_rate)} vs ${HN} ${pc(H.explosive_rate)}.`
    });
  }
  const effVerdictTxt=(()=>{
    const bits=[];
    if(effLead) bits.push(`Snap-for-snap efficiency favors the ${effLead} on both sides of the ball, showing their edge comes from steady play-by-play execution.`);
    else if(passDiff!=null) bits.push(`Efficiency splits across units: ${passDiff>0?HN:AN} hold the passing efficiency edge (${epaF(passDiff>0?H.epa_per_dropback:A.epa_per_dropback)} EPA/db), while ${defDiff!=null&&defDiff>0?HN:AN} grade tougher defensively.`);
    if(A.def_epa_per_play!=null && H.def_epa_per_play!=null && m.total_line!=null && m.total_line!==""){
      if(A.def_epa_per_play<0 && H.def_epa_per_play<0) bits.push(`With both defenses posting negative Def EPA/play, sustained touchdown drives will have to be earned against the ${m.total_line} total.`);
      else if(A.def_epa_per_play>0.03 && H.def_epa_per_play>0.03) bits.push(`With both defenses allowing positive EPA/play, efficient drives can push pressure toward the Over on ${m.total_line}.`);
    }
    return bits.join(" ") || `Compare EPA/dropback and Def EPA/play first: those two metrics explain more game outcomes than raw yards.`;
  })();

  // ---------- 3. TURNOVERS DECISION CARD ----------
  const toDiff=(A.turnover_diff_pg!=null&&H.turnover_diff_pg!=null)?(Number(H.turnover_diff_pg)-Number(A.turnover_diff_pg)):null;
  const toLead=toDiff!=null&&Math.abs(toDiff)>=0.20?(toDiff>0?HN:AN):null;
  const toGap=toDiff!=null?Math.abs(toDiff):0;
  const toPts=(toGap*4).toFixed(1);
  const toVerdict=toLead?`Edge: ${toLead} (+${toGap.toFixed(2)} TO/g)`:"Even Ball Security";
  const toPillCls=toLead?(toLead===favNick?"fav":"dog"):"even";

  const tLenses=[];
  if(A.turnover_diff_pg!=null && H.turnover_diff_pg!=null){
    tLenses.push({
      title:`${AN} Possession Profile`,
      badge:`${sgN(A.turnover_diff_pg)}/g margin`,
      cls:A.turnover_diff_pg>=0.3?(AN===favNick?"fav":"dog"):(A.turnover_diff_pg<=-0.3?"dog":"even"),
      text:`Force ${d2(A.takeaways_pg)} takeaways/g (${d2(A.ints_caught_pg)} INT, ${d2(A.fum_forced_pg)} FF) while committing ${d2(A.giveaways_pg)} giveaways/g (${d2(A.ints_thrown_pg)} INT, ${d2(A.fum_lost_pg)} FL).`
    });
    tLenses.push({
      title:`${HN} Possession Profile`,
      badge:`${sgN(H.turnover_diff_pg)}/g margin`,
      cls:H.turnover_diff_pg>=0.3?(HN===favNick?"fav":"dog"):(H.turnover_diff_pg<=-0.3?"dog":"even"),
      text:`Force ${d2(H.takeaways_pg)} takeaways/g (${d2(H.ints_caught_pg)} INT, ${d2(H.fum_forced_pg)} FF) while committing ${d2(H.giveaways_pg)} giveaways/g (${d2(H.ints_thrown_pg)} INT, ${d2(H.fum_lost_pg)} FL).`
    });
    const favObj=favCode===m.home?H:A, dogObj=favCode===m.home?A:H;
    const clashTxt=(favObj.ints_thrown_pg>=0.75 && dogObj.takeaways_pg>=1.4)
      ? `Watch for turnover variance: ${favNick} throw ${d2(favObj.ints_thrown_pg)} INT/g against a ${dogNick} defense forcing ${d2(dogObj.takeaways_pg)} takeaways/g.`
      : toLead
        ? `At roughly 4 points per NFL turnover, ${poss(toLead)} +${toGap.toFixed(2)}/g margin translates to ~${toPts} points of average possession equity.`
        : `Neither team holds a structural turnover edge; a single tipped pass or strip-sack can swing the spread either way.`;
    tLenses.push({
      title:"Possession Swing & Variance",
      badge:toLead?`~${toPts} pts ${toLead}`:"Live variance",
      cls:toPillCls,
      text:clashTxt
    });
  }
  const toVerdictTxt=(()=>{
    if(!toLead) return `Ball security is closely matched (${AN} ${sgN(A.turnover_diff_pg)}/g vs ${HN} ${sgN(H.turnover_diff_pg)}/g), so turnovers are a swing factor for either side.`;
    if(toLead===dogNick) return `Underdog cover/upset alert: ${dogNick} own the cleaner turnover margin (${sgN(favCode===m.home?A.turnover_diff_pg:H.turnover_diff_pg)}/g vs ${sgN(favCode===m.home?H.turnover_diff_pg:A.turnover_diff_pg)}/g). Winning the giveaway battle is ${poss(dogNick)} sharpest path to keeping this inside the spread or pulling an upset.`;
    return `The ${favNick} rate higher and also protect the ball better (+${toGap.toFixed(2)} TO/g edge), which gives them a steadier floor.`;
  })();

  const lensGrid=items=>items.length?`<div class="an-lenses">${items.map(it=>`<div class="an-lens"><div class="an-lt"><b>${esc(it.title)}</b><span class="case-pill ${it.cls}">${esc(it.badge)}</span></div><p>${esc(it.text)}</p></div>`).join("")}</div>`:"";

  return `
  <section class="an-card" id="ratings" aria-label="${esc(AN)} vs ${esc(HN)} ratings analysis">
    <div class="an-hdr">
      <div>
        <div class="an-eye">Decision Guide &middot; Core Model Inputs (Side &amp; Spread)</div>
        <h2 class="an-h">${esc(AN)} vs ${esc(HN)} ratings</h2>
      </div>
      <span class="an-pill ${rPillCls}">${esc(rVerdict)}</span>
    </div>
    <div class="an-body">
      <p class="an-purpose"><b>Why this section matters:</b> Leo grades Quarterback, Offense, and Defense on a 0&ndash;100 scale (50 = NFL average, 15 pts = 1 std dev). These unit ratings are the core inputs behind Leo&rsquo;s win probability and spread: check the cross-unit matchups below to see where one roster actually overwhelms the other.</p>
      ${lensGrid(rLenses)}
      <div class="rcard">
        <div class="rhead">
          <span class="rt"><img src="/img/nfl/${encodeURIComponent(m.away)}.png" alt=""><b>${esc(m.away)}</b></span>
          <span class="rmid">This season (50 = NFL avg)</span>
          <span class="rt rr"><b>${esc(m.home)}</b><img src="/img/nfl/${encodeURIComponent(m.home)}.png" alt=""></span>
        </div>
        <div class="rbody">
          ${ratingRow("Quarterback", A.qb_rating, H.qb_rating, "highest model weight")}
          ${ratingRow("Offense", A.off_rating, H.off_rating, "scoring + passing/rushing EPA")}
          ${ratingRow("Defense", A.def_rating, H.def_rating, "play-by-play points prevented")}
          ${ratingRow("Overall", A.overall, H.overall, "combined team strength")}
        </div>
        ${Ap&&Hp?`<div class="rprior">
          <span class="rpv"><span>QB ${Ap.qb_rating.toFixed(0)}</span> <span>OFF ${Ap.off_rating.toFixed(0)}</span> <span>DEF ${Ap.def_rating.toFixed(0)}</span></span>
          <span class="rpl">Last season</span>
          <span class="rpv rr"><span>QB ${Hp.qb_rating.toFixed(0)}</span> <span>OFF ${Hp.off_rating.toFixed(0)}</span> <span>DEF ${Hp.def_rating.toFixed(0)}</span></span>
        </div>`:""}
      </div>
      <div class="an-verdict"><b>Decision Takeaway:</b> ${esc(rVerdictTxt)}</div>
    </div>
  </section>

  <section class="an-card" id="efficiency" aria-label="${esc(AN)} vs ${esc(HN)} efficiency analysis">
    <div class="an-hdr">
      <div>
        <div class="an-eye">Decision Guide &middot; Snap-by-Snap Truth (Side &amp; Total)</div>
        <h2 class="an-h">${esc(AN)} vs ${esc(HN)} efficiency</h2>
      </div>
      <span class="an-pill ${effPillCls}">${esc(effVerdict)}</span>
    </div>
    <div class="an-body">
      <p class="an-purpose"><b>Why this section matters:</b> Raw yardage can lie when trailing teams pad stats in garbage time. Expected Points Added (EPA), accuracy above expectation (CPOE), pass rush, and explosive play rates show which team genuinely wins snap-to-snap.</p>
      ${lensGrid(eLenses)}
      <div class="an-tw"><table class="vs">
        ${vsHead(m, "Offense (higher = better except INT% & Sack%)")}
        ${statRow("EPA / dropback", A.epa_per_dropback, H.epa_per_dropback, epaF, false, "points added per pass play")}
        ${statRow("CPOE", A.cpoe, H.cpoe, x=>x==null?"—":(x>0?"+":"")+x.toFixed(1)+"%", false, "completion % above expected")}
        ${statRow("INT%", A.int_rate, H.int_rate, pc, true, "lower = cleaner ball security")}
        ${statRow("Sack% taken", A.sack_rate_taken, H.sack_rate_taken, pc, true, "lower = better pass protection")}
        ${statRow("Rush EPA / car", A.rush_epa_per_carry, H.rush_epa_per_carry, epaF, false, "value added per designed rush")}
        ${statRow("Explosive%", A.explosive_rate, H.explosive_rate, pc, false, "big-play chunk rate")}
        ${vsHead(m, "Defense (lower Def EPA & Yds/play = tougher)")}
        ${statRow("Def EPA / play", A.def_epa_per_play, H.def_epa_per_play, epaF, true, "lower = tougher defense per snap")}
        ${statRow("Yds / play allowed", A.def_yards_per_play, H.def_yards_per_play, v, true, "lower = tighter yards allowed")}
        ${statRow("Def Sack%", A.def_sack_rate, H.def_sack_rate, pc, false, "higher = stronger pass rush")}
        ${statRow("Def INT%", A.def_int_rate, H.def_int_rate, pc, false, "higher = more interceptions forced")}
      </table></div>
      <div class="an-verdict"><b>Decision Takeaway:</b> ${esc(effVerdictTxt)}</div>
    </div>
  </section>

  <section class="an-card" id="turnovers" aria-label="${esc(AN)} vs ${esc(HN)} turnovers analysis">
    <div class="an-hdr">
      <div>
        <div class="an-eye">Decision Guide &middot; Possession Swing &amp; Upset Risk</div>
        <h2 class="an-h">${esc(AN)} vs ${esc(HN)} turnovers</h2>
      </div>
      <span class="an-pill ${toPillCls}">${esc(toVerdict)}</span>
    </div>
    <div class="an-body">
      <p class="an-purpose"><b>Why this section matters:</b> One NFL turnover swings expected margin by roughly 4 points. Check whether the favorite protects the ball (giving them a steadier floor) or whether a ball-hawking underdog can steal extra possessions and flip the spread.</p>
      ${lensGrid(tLenses)}
      <div class="an-tw"><table class="vs">
        ${vsHead(m, "Per game averages")}
        ${statRow("Turnover margin", A.turnover_diff_pg, H.turnover_diff_pg, sgN, false, "takeaways minus giveaways / g")}
        ${statRow("Takeaways", A.takeaways_pg, H.takeaways_pg, d2, false, "higher = more possessions created")}
        ${statRow("Giveaways", A.giveaways_pg, H.giveaways_pg, d2, true, "lower = safer offense")}
        ${statRow("INT thrown", A.ints_thrown_pg, H.ints_thrown_pg, d2, true, "lower = cleaner passing")}
        ${statRow("INT caught", A.ints_caught_pg, H.ints_caught_pg, d2, false, "higher = ball-hawking secondary")}
        ${statRow("Fumbles lost", A.fum_lost_pg, H.fum_lost_pg, d2, true, "lower = better ball security")}
        ${statRow("Fumbles forced", A.fum_forced_pg, H.fum_forced_pg, d2, false, "higher = disruptive front")}
      </table></div>
      <div class="an-verdict"><b>Decision Takeaway:</b> ${esc(toVerdictTxt)}</div>
    </div>
  </section>`;
}

function statsSection(m){
  const A=m.sides.away, H=m.sides.home;
  const ao=A.team_offense, ho=H.team_offense, ad=A.team_defense, hd=H.team_defense;
  if(!ao||!ho||!ao.this_season||!ho.this_season) return "";
  const AN=TEAMS.nick(m.away), HN=TEAMS.nick(m.home);
  const g=m.leo&&m.leo.game;
  const favCode=g&&g.pick?g.pick:m.home;
  const favNick=TEAMS.nick(favCode);
  const soA=EX.scoring(m.away,m.date), soH=EX.scoring(m.home,m.date);
  const aCur=ao.this_season, hCur=ho.this_season, adCur=ad&&ad.this_season||{}, hdCur=hd&&hd.this_season||{};
  const aPri=ao.last_season||{}, hPri=ho.last_season||{}, adPri=ad&&ad.last_season||{}, hdPri=hd&&hd.last_season||{};
  const aTot=aCur.pass_ypg!=null&&aCur.rush_ypg!=null?Math.round((aCur.pass_ypg+aCur.rush_ypg)*10)/10:null;
  const hTot=hCur.pass_ypg!=null&&hCur.rush_ypg!=null?Math.round((hCur.pass_ypg+hCur.rush_ypg)*10)/10:null;
  const aDefTot=adCur.pass_ypg!=null&&adCur.rush_ypg!=null?Math.round((adCur.pass_ypg+adCur.rush_ypg)*10)/10:null;
  const hDefTot=hdCur.pass_ypg!=null&&hdCur.rush_ypg!=null?Math.round((hdCur.pass_ypg+hdCur.rush_ypg)*10)/10:null;

  const yDiff=(aTot!=null&&hTot!=null)?(hTot-aTot):0;
  const yLead=Math.abs(yDiff)>=15?(yDiff>0?HN:AN):null;
  const tdDiff=(aCur.scrim_td!=null&&hCur.scrim_td!=null)?(hCur.scrim_td-aCur.scrim_td):0;
  const sVerdict=yLead
    ? `Edge: ${yLead} (+${Math.round(Math.abs(yDiff))} yds/g${Math.abs(tdDiff)>=4&&(tdDiff>0)===(yDiff>0)?`, +${Math.abs(tdDiff)} TDs`:""})`
    : "Even Volume Profile";
  const sPillCls=yLead?(yLead===favNick?"fav":"dog"):"even";

  const lenses=[];
  // 1. Passing Matchup (Offense vs Opposing Defense)
  if(aCur.pass_ypg!=null && hCur.pass_ypg!=null && adCur.pass_ypg!=null && hdCur.pass_ypg!=null){
    const hAirScore=hCur.pass_ypg+adCur.pass_ypg, aAirScore=aCur.pass_ypg+hdCur.pass_ypg;
    const airLead=Math.abs(hAirScore-aAirScore)<12?null:(hAirScore>aAirScore?HN:AN);
    const airBadge=airLead?`${airLead} air lane`:"Balanced air game";
    const airCls=airLead?(airLead===favNick?"fav":"dog"):"even";
    lenses.push({
      title:"Passing Matchup (QB & WR Props)",
      badge:airBadge,
      cls:airCls,
      text:`${HN} throw for ${hCur.pass_ypg} yds/g (${v(hCur.ypa)} YPA, ${v(hCur.pass_td)} TD) vs ${AN} allowing ${adCur.pass_ypg} pass yds/g. ${AN} average ${aCur.pass_ypg} pass yds/g (${v(aCur.ypa)} YPA, ${v(aCur.pass_td)} TD) vs ${HN} allowing ${hdCur.pass_ypg}.`
    });
  }
  // 2. Rushing Matchup & Funnel Read
  if(aCur.rush_ypg!=null && hCur.rush_ypg!=null && adCur.rush_ypg!=null && hdCur.rush_ypg!=null){
    const funnelBits=[];
    if(adCur.rush_ypg<=95) funnelBits.push(`${AN} allow just ${adCur.rush_ypg} rush yds/g (pass-funnel front that pushes ${HN} to throw)`);
    if(hdCur.rush_ypg<=95) funnelBits.push(`${HN} allow just ${hdCur.rush_ypg} rush yds/g (tough sledding for ${AN} backs)`);
    const rEdge=Math.abs((hCur.rush_ypg-adCur.rush_ypg)-(aCur.rush_ypg-hdCur.rush_ypg))<15?null:((hCur.rush_ypg+adCur.rush_ypg)>(aCur.rush_ypg+hdCur.rush_ypg)?HN:AN);
    lenses.push({
      title:"Ground Game & Funnel Read (RB Props)",
      badge:funnelBits.length?"Stout run defense":(rEdge?`${rEdge} rush edge`:"Balanced run game"),
      cls:rEdge?(rEdge===favNick?"fav":"dog"):"even",
      text:`${HN} rush for ${hCur.rush_ypg} yds/g (${v(hCur.ypc)} YPC, ${v(hCur.rush_td)} TD) vs ${AN} allowing ${adCur.rush_ypg}; ${AN} rush for ${aCur.rush_ypg} yds/g (${v(aCur.ypc)} YPC, ${v(aCur.rush_td)} TD) vs ${HN} allowing ${hdCur.rush_ypg}.${funnelBits.length?` ${funnelBits[0]}.`:""}`
    });
  }
  // 3. Scoring Pace & Total Lens
  const scBits=[];
  if(soA&&soH) scBits.push(`${AN} score ${soA.pf.toFixed(1)} PPG (allow ${soA.pa.toFixed(1)}); ${HN} score ${soH.pf.toFixed(1)} PPG (allow ${soH.pa.toFixed(1)}).`);
  if(aCur.scrim_td!=null&&hCur.scrim_td!=null) scBits.push(`Scrimmage TDs: ${AN} ${aCur.scrim_td} vs ${HN} ${hCur.scrim_td}.`);
  const totBadge=(g&&g.proj_total!=null&&m.total_line!=null&&m.total_line!=="")
    ? `Leo ${g.proj_total} vs ${m.total_line} O/U`
    : (soA&&soH?`Avg ${(soA.pf+soH.pf).toFixed(1)} comb. PPG`:"Scoring pace");
  const totCls=(g&&g.proj_total!=null&&m.total_line!=null&&m.total_line!=="")?(Math.abs(g.proj_total-+m.total_line)>=3?"fav":"even"):"even";
  if(scBits.length){
    lenses.push({
      title:"Scoring Pace & Total Lens",
      badge:totBadge,
      cls:totCls,
      text:scBits.join(" ")
    });
  }

  const sVerdictTxt=(()=>{
    const bits=[];
    if(yLead) bits.push(`The ${yLead} bring the cleaner offensive volume (${Math.round(Math.max(aTot,hTot))} vs ${Math.round(Math.min(aTot,hTot))} total yds/g${aCur.scrim_td!=null&&hCur.scrim_td!=null?`, ${Math.max(aCur.scrim_td,hCur.scrim_td)} vs ${Math.min(aCur.scrim_td,hCur.scrim_td)} scrimmage TDs`:""}).`);
    else if(aTot!=null&&hTot!=null) bits.push(`Both teams move the ball at a similar volume (${aTot} vs ${hTot} total yds/g), so red-zone conversion and big plays separate the scoreboard.`);
    if(adCur.rush_ypg<=95 && adCur.pass_ypg>=225) bits.push(`Because ${AN} shut down the run (${adCur.rush_ypg} rush yds/g allowed) while giving up ${adCur.pass_ypg} pass yds/g, ${HN} passing and receiving props get the cleaner game-script boost.`);
    else if(hdCur.rush_ypg<=95 && hdCur.pass_ypg>=225) bits.push(`Because ${HN} wall off the run (${hdCur.rush_ypg} rush yds/g allowed) while allowing ${hdCur.pass_ypg} pass yds/g, ${AN} passing volume is the likelier path to points.`);
    return bits.join(" ");
  })();

  const cmp=(label,a,h,hint="",fmt=x=>v(x))=>statRow(label,a,h,fmt,false,hint);

  return `
  <section class="an-card" id="stats" aria-label="${esc(AN)} vs ${esc(HN)} team stats analysis">
    <div class="an-hdr">
      <div>
        <div class="an-eye">Decision Guide &middot; Game Script, Volume &amp; Prop Matchups</div>
        <h2 class="an-h">${esc(AN)} vs ${esc(HN)} stats</h2>
      </div>
      <span class="an-pill ${sPillCls}">${esc(sVerdict)}</span>
    </div>
    <div class="an-body">
      <p class="an-purpose"><b>Why this section matters:</b> Pairs each offense directly against what the opposing defense allows. Use these splits to judge game script, spot run-funnel vs pass-funnel defenses, and confirm side, total, and player prop angles.</p>
      ${lenses.length?`<div class="an-lenses">${lenses.map(it=>`<div class="an-lens"><div class="an-lt"><b>${esc(it.title)}</b><span class="case-pill ${it.cls}">${esc(it.badge)}</span></div><p>${esc(it.text)}</p></div>`).join("")}</div>`:""}
      <div class="an-tw"><table class="vs">
        ${vsHead(m, "This season (offense & defense)")}
        ${soA&&soH?cmp("Points scored / g", soA.pf, soH.pf, "offensive scoring pace", x=>x==null?"—":Number(x).toFixed(1)):""}
        ${soA&&soH?statRow("Points allowed / g", soA.pa, soH.pa, x=>x==null?"—":Number(x).toFixed(1), true, "lower = stingier defense"):""}
        ${cmp("Total yards / g", aTot, hTot, "combined passing + rushing")}
        ${statRow("Total yds allowed / g", aDefTot, hDefTot, v, true, "lower = tighter overall defense")}
        ${cmp("Pass yards / g", aCur.pass_ypg, hCur.pass_ypg, "air volume")}
        ${cmp("Yards / pass att (YPA)", aCur.ypa, hCur.ypa, "passing efficiency per throw")}
        ${cmp("Rush yards / g", aCur.rush_ypg, hCur.rush_ypg, "ground volume")}
        ${cmp("Yards / carry (YPC)", aCur.ypc, hCur.ypc, "rushing efficiency")}
        ${cmp("Scrimmage TDs", aCur.scrim_td, hCur.scrim_td, "passing + rushing touchdowns")}
        ${cmp("Passing TD", aCur.pass_td, hCur.pass_td)}
        ${statRow("Interceptions thrown", aCur.ints, hCur.ints, v, true, "lower = safer QB play")}
        ${statRow("Pass yards allowed / g", adCur.pass_ypg, hdCur.pass_ypg, v, true, "lower = stronger secondary")}
        ${statRow("Rush yards allowed / g", adCur.rush_ypg, hdCur.rush_ypg, v, true, "lower = stronger run front")}
        ${cmp("Interceptions forced", adCur.ints_forced, hdCur.ints_forced, "defensive takeaways")}
        ${vsHead(m, "Last season baseline")}
        ${cmp("Pass yards / g", aPri.pass_ypg, hPri.pass_ypg)}
        ${cmp("Rush yards / g", aPri.rush_ypg, hPri.rush_ypg)}
        ${cmp("Passing TD", aPri.pass_td, hPri.pass_td)}
        ${statRow("Interceptions thrown", aPri.ints, hPri.ints, v, true)}
        ${statRow("Pass yards allowed / g", adPri.pass_ypg, hdPri.pass_ypg, v, true)}
        ${statRow("Rush yards allowed / g", adPri.rush_ypg, hdPri.rush_ypg, v, true)}
      </table></div>
      <div class="an-verdict"><b>Decision Takeaway:</b> ${esc(sVerdictTxt)} <a href="/nfl/receiving-yards/" style="color:#E8CF86;font-weight:800;margin-left:6px">WR Rec Yds &rarr;</a> &middot; <a href="/nfl/anytime-touchdowns/" style="color:#E8CF86;font-weight:800">Anytime TDs &rarr;</a></div>
    </div>
  </section>`;
}

const MK={QB_PASS_YARDS:["Passing yards","yds/att","att"],RB_RUSH_YARDS:["Rushing yards","yds/carry","car"],
          WR_REC_YARDS:["Receiving yards","yds/tgt","tgt"]};
const sg=x=>x==null?"\u2014":(x>0?"+":"")+(Math.round(x*10)/10);
const pct=x=>x==null?"\u2014":Math.round(x*100)+"%";
const r1=x=>x==null?"\u2014":Math.round(x*10)/10;
// spread is stated from the HOME side (positive = home favoured). Say it the
// way a person reads it: "BAL by 9.2", "BAL -8.5".
const fav=(m,x)=>x==null?"\u2014":(x===0?"Even":(x>0?m.home:m.away)+" by "+Math.abs(Math.round(x*10)/10));
const lineTxt=(m,x)=>x==null?"\u2014":(x===0?"Even":(x>0?m.home:m.away)+" \u2212"+Math.abs(x));
const verdict=r=>r==="W"?'<span class="vd w">RIGHT</span>':r==="L"?'<span class="vd l">WRONG</span>':r==="P"?'<span class="vd p">PUSH</span>':"";

/*
  LEO'S READ — pre-game analysis. Every number here was frozen before kickoff
  (prediction-history.csv), so this section reads the same before and after the
  game. The point of the page is to be able to look back at what Leo expected
  and why, which only works if what Leo expected cannot be revised.
*/
// Winner picks paused 2026-10-17 to 2026-10-31 (DEC-20261017-06), back from
// 2026-11-01 (DEC-20261101-01). Pages for the paused week say so.
const pickPaused=d=>d>="2026-10-17"&&d<="2026-10-31";
function leoSection(m){
  const L=m.leo; if(!L) return "";
  const g=L.game;
  const when=L.captured_at?new Date(L.captured_at).toLocaleString("en-US",{timeZone:"America/New_York",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})+" ET":"";
  // DEC-20261102-01: from Nov 5, Leo's three calls lead the section, each a
  // call or PASS with the reason, and RIGHT or WRONG once the game is final.
  const C=g&&g.calls, F=m.final_report;
  const callBox=(label,c,key,ctx)=>{
    if(!c) return "";
    let r="";
    if(c.call&&F&&F.away_score!=null){
      const hs=F.home_score, as=F.away_score;
      if(key==="ml") r=hs===as?"P":((hs>as?m.home:m.away)===c.call?"W":"L");
      if(key==="spread"){const l=c.home_line!=null?+c.home_line:+g.spread_line,mg=hs-as;r=mg===l?"P":((c.call===m.home)===(mg>l)?"W":"L");}
      if(key==="total"){const l=+g.total_line,t=hs+as;r=t===l?"P":((t>l)===(c.call==="Over")?"W":"L");}
    }
    const tag=r==="W"?' <span class="ok">RIGHT</span>':r==="L"?' <span class="no">WRONG</span>':r==="P"?" PUSH":"";
    return `<div class="box${c.call?" call":" pass"}"><span class="lbl">${label}</span><span class="val">${c.call?esc(c.label):"No call"}${tag}</span><span class="lbl2">${esc(c.call?ctx:"")}</span></div>`;
  };
  const callsHtml=C?`
  <div class="leo-grid calls">
    ${callBox("Moneyline",C.ml,"ml",`Leo gives ${g.pick} ${pct(g.prob)}`)}
    ${callBox("Spread",C.spread,"spread",C.spread&&C.spread.manual?`Added by hand by Lynold. Leo ${fav(m,g.proj_spread)}`:`Leo ${fav(m,g.proj_spread)}`)}
    ${C.total&&C.total.info?"":callBox("Total",C.total,"total",`Leo ${v(g.proj_total)}`)}
  </div>`:"";
  const game=g?`
  <div class="leo-grid">
    <div class="box"><span class="lbl">${pickPaused(m.date)||g.calls?"Leo win chance":g.call==="leo_pick"?"Leo pick":"Too close to call"}</span><span class="val">${esc(g.pick)} ${pct(g.prob)}</span><span class="lbl2">${pickPaused(m.date)?"chance to win; picks were paused this week":g.calls?"chance to win":g.call==="leo_pick"?"Leo gives this team more than 60%"+(g.price!=null&&g.price!==""?"; price "+esc((+g.price>0?"+":"")+g.price)+" at the read":""):"under 60%, so no pick; win chance only"}</span></div>
    <div class="box"><span class="lbl">Leo total</span><span class="val">${v(g.proj_total)}</span><span class="lbl2">${g.proj_total!=null&&g.proj_spread!=null&&Number.isFinite(+g.proj_total)&&Number.isFinite(+g.proj_spread)?`Projected score: ${esc(TEAMS.nick(m.away))} ${Math.round((+g.proj_total + +g.proj_spread)/2)}, ${esc(TEAMS.nick(m.home))} ${Math.round((+g.proj_total - +g.proj_spread)/2)}`:"points, both teams"}</span></div>
    <div class="box"><span class="lbl">Leo margin</span><span class="val">${esc(fav(m,g.proj_spread))}</span><span class="lbl2">expected winning margin</span></div>
  </div>`:"";
  const byMk={};
  for(const p of (L.props||[])) (byMk[p.market]=byMk[p.market]||[]).push(p);
  const propTables=Object.keys(MK).filter(k=>byMk[k]).map(k=>{
    const [label,ru,vu]=MK[k];
    return `<h3 class="sec3">${label}</h3>
    <div class="fxw"><table class="fx"><thead><tr><th>Player</th><th>${ru}</th><th>${vu}</th><th>opp adj</th><th>games</th><th>Leo</th></tr></thead><tbody>`+
    byMk[k].sort((a,b)=>b.projection-a.projection).map(p=>`<tr>
      <td><b>${esc(p.player)}</b> <span class="mut">${esc(p.team)} ${esc(p.depth||"")}</span></td>
      <td>${r1(p.rate)}</td><td>${r1(p.volume)}</td><td>${r1(p.adj)}</td><td>${v(p.games_played)}</td>
      <td><b>${v(p.projection)}</b></td></tr>`).join("")+`</tbody></table></div>`;
  }).join("");
  const props=propTables?`
  <h2 class="sec" id="props">${esc(TEAMS.nick(m.away))} vs ${esc(TEAMS.nick(m.home))} player props</h2>
  <p class="sub"><a href="/nfl/receiving-yards/">WR Receiving Yards &rarr;</a> &middot; <a href="/nfl/anytime-touchdowns/">Anytime TDs &rarr;</a></p>
  ${propTables}`:"";
  return `
  <h2 class="sec" id="read">${esc(TEAMS.nick(m.away))} vs ${esc(TEAMS.nick(m.home))}: Leo&rsquo;s numbers</h2>
  ${game}${modelsSection(m)}${props}`;
}

/*
  MODELS (leo-nfl-ens-v1, Lynold Nov 28). Leo (single) next to two independent
  secondary models and their simple average, all from the same frozen read.
  Leo (single) is the number his calls come from; the ensemble is graded on its
  own on /nfl/results/. No sportsbook number goes into any of the four.
*/
function modelsSection(m){
  const M=m.leo&&m.leo.game&&m.leo.game.models; if(!M) return "";
  const side=x=>x==null||x.home_prob==null?"\u2014":(x.home_prob>=0.5?m.home:m.away)+" "+pct(Math.max(x.home_prob,1-x.home_prob));
  const row=(name,x,cls)=>`<tr${cls?` class="${cls}"`:""}><td><b>${name}</b></td><td>${esc(side(x))}</td><td>${esc(fav(m,x&&x.margin))}</td></tr>`;
  return `
  <h3 class="sec3" id="models">${esc(TEAMS.nick(m.away))} vs ${esc(TEAMS.nick(m.home))}: Models</h3>
  <div class="fxw"><table class="fx models"><thead><tr><th>Model</th><th>Win chance</th><th>Margin</th></tr></thead><tbody>
    ${row("Leo (single)",M.single,"lead")}
    ${row("Elo model",M.elo)}
    ${row("Efficiency model",M.eff)}
    ${row("Combined (average of the three)",M.ensemble,"ens")}
  </tbody></table></div>
  <p class="sub mnote"><a href="/nfl/results/#ensemble">Combined model record</a> &middot; <a href="/nfl/how-leo-works/">Methodology</a></p>`;
}

/*
  FINAL REPORT — the only place the game's own result appears. Rendered only
  once nflverse marks the game complete. It sets the frozen expectation beside
  what happened, and splits each player miss into the rate half and the volume
  half so the page says what to learn, not just whether Leo was right.
*/
/*
  FINAL REPORT — the only place the game's own result appears. Rendered only
  once nflverse marks the game complete. Shows what Leo expected, the side
  that implied against the line, and what happened -- in that order, so a
  "CHI by 4.1" projection against "CHI -4.5" reads as the MIN +4.5 side it
  actually was. Inside the model's playable threshold (1 pt spread, 1.5 pts
  total, 5% of the line on props) there is no call, and none is graded.
*/
const noLean='<span class="vd p">NO LEAN</span>';
// A side's own number against a home-stated spread line.
function sideLine(m, side, line){
  if(line==null) return "—";
  if(line===0) return esc(side)+" even";
  const homeFav=line>0, x=Math.abs(line);
  if(side===m.home) return esc(m.home)+(homeFav?" −":" +")+x;
  return esc(m.away)+(homeFav?" +":" −")+x;
}
// One short reason in words: which of Leo's two inputs was further off.
function why(p){
  if(p.projection==null||p.actual==null) return "";
  const miss=Math.abs(p.actual-p.projection);
  if(miss<=Math.max(8,0.1*p.projection)) return '<span class="mut">On target</span>';
  if(p.rate_effect==null||p.volume_effect==null) return "";
  const [, ru, vu] = MK[p.market] || [];
  const unit={att:"attempts",car:"carries",tgt:"targets"}[vu]||vu;
  if(Math.abs(p.volume_effect)>=Math.abs(p.rate_effect)){
    return (p.actual_volume<p.volume?"Fewer ":"More ")+unit+` (${r1(p.actual_volume)} vs ${r1(p.volume)} expected)`;
  }
  return (p.actual_rate<p.rate?"Less ":"More ")+`efficient (${r1(p.actual_rate)} vs ${r1(p.rate)} ${ru})`;
}
/*
  TOUCHDOWN PROPS, not season leaders. Leo's chance that each player scores in
  THIS game, from the frozen pre-kickoff capture, top three a side. Once the
  game is final each line says whether he actually scored, so the page grades
  itself in public. Falls back to season scorers on older pages that have no
  prop capture.
*/
function tdCard(m, team, rows){
  const F=m.final_report, scored=F&&F.td_scored||null;
  const offSet=new Set(officialTdCallsForGame(m).map(c=>normTdName(c.player)));
  return `<div class="tdcard"><div class="td-head"><img src="/img/nfl/${encodeURIComponent(team)}.png" alt=""><b>${esc(team)}</b>
      <span class="sc-season">Leo&rsquo;s chance</span></div>
    <ol class="tdlist tdprops">${rows.map(x=>{
      const n = scored ? (scored[x.player]||0) : null;
      const isOff = offSet.has(normTdName(x.player));
      const tag = n==null ? (isOff ? `<span class="td-off-pill">Official TD Call</span>` : "") : (n>0
        ? `<span class="td-hit">scored${n>1?` ${n}`:""}</span>`
        : `<span class="td-miss">no TD</span>`);
      return `<li><span class="tdn">${esc(x.player)}${isOff&&n!=null?' <span class="td-off-pill">Official</span>':""}</span>
        <span class="tdp">${esc(x.depth||"")}</span>
        <span class="tdc">${Math.round(x.prob*100)}%</span>
        <span class="tdd">${tag}</span></li>`;
    }).join("")}</ol></div>`;
}

/* Injury report, one card per team. Final game statuses when the team has
   filed them; otherwise that week's practice report, labelled as such. */
const injCls=st=>st==="Out"?"out":st==="Doubtful"?"dbt":"q";
const prac=t=>String(t||"").replace(/ in Practice$/i,"").replace(/ Participation$/i,"")
  .replace(/^Did Not Participate$/i,"DNP").replace(/^Limited$/i,"Limited").replace(/^Full$/i,"Full");
function injCard(side){
  const head=`<div class="td-head"><img src="/img/nfl/${encodeURIComponent(side.team)}.png" alt=""><b>${esc(side.team)}</b>
      <span class="sc-season">${side.final?"Game status":"Practice report"}</span></div>`;
  if(side.final){
    const cnt=st=>side.listed.filter(x=>x.status===st).length;
    const sum=["Out","Doubtful","Questionable"].filter(st=>cnt(st)).map(st=>`${cnt(st)} ${st.toLowerCase()}`).join(" &middot; ");
    return `<div class="tdcard injcard">${head}
    <p class="injsum">${sum}</p>
    <ul class="injlist">${side.listed.map(x=>`<li><span class="ijs ${injCls(x.status)}">${esc(x.status)}</span>
      <span class="ijn">${esc(x.player)}</span><span class="tdp">${esc(x.pos)}</span>
      <span class="iji">${esc(x.injury)}</span></li>`).join("")}</ul></div>`;
  }
  if(!side.practice.length) return `<div class="tdcard injcard">${head}<p class="none injsum">No players listed.</p></div>`;
  return `<div class="tdcard injcard">${head}
    <p class="injsum">No game statuses on file, so the latest practice report is shown</p>
    <ul class="injlist">${side.practice.map(x=>`<li><span class="ijs p">${esc(prac(x.practice)||"Listed")}</span>
      <span class="ijn">${esc(x.player)}</span><span class="tdp">${esc(x.pos)}</span>
      <span class="iji">${esc(x.injury)}</span></li>`).join("")}</ul></div>`;
}
function injurySection(m){
  const I=m.injuries;
  const done=m.final_report&&m.final_report.away_score!=null;
  if(!I){
    if(done) return "";
    return `
    <section class="an-card" id="injuries">
      <div class="an-hdr">
        <div><span class="an-eye">INJURY REPORT &middot; WEEK ${esc(v(m.week,""))}</span><h2 class="an-h">${esc(TEAMS.nick(m.away))} vs ${esc(TEAMS.nick(m.home))} injury report</h2></div>
        <span class="an-pill even">POSTS WEDNESDAY</span>
      </div>
      <div class="an-body">
        <p class="an-purpose" style="margin-bottom:0"><b>Early-week status:</b> Official Week ${esc(v(m.week,""))} practice reports begin Wednesday afternoon and finalize 90 minutes before kickoff. Leo automatically re-runs win chances, spreads, and player props as soon as starter designations and inactives post. <a href="/how-to-read-an-nfl-injury-report/">How to read the report &rarr;</a></p>
      </div>
    </section>`;
  }
  const when=I.captured_at?new Date(I.captured_at).toLocaleString("en-US",{timeZone:"America/New_York",weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})+" ET":"";
  return `
  <h2 class="sec" id="injuries">${esc(TEAMS.nick(m.away))} vs ${esc(TEAMS.nick(m.home))} injury report</h2>
  <p class="sub">${esc(TEAMS.nick(m.away))} and ${esc(TEAMS.nick(m.home))}, Week ${esc(I.week)}${when?", "+esc(when):""}. <a href="/how-to-read-an-nfl-injury-report/">Reading the report</a></p>
  <div class="tdgrid">${injCard(I.away)}${injCard(I.home)}</div>`;
}

function tdLast5Html(st){
  if(!st || !Array.isArray(st.last5) || !st.last5.length) return "";
  return `<span class="td-dots">${st.last5.map(x=>`<span class="td-dot${x.td?" y":""}" title="Week ${esc(x.wk)}${x.opp?" vs "+esc(x.opp):""}: ${x.td} TD">${x.td||""}</span>`).join("")}</span>`;
}
function tdSection(m){
  const AN = TEAMS.nick(m.away), HN = TEAMS.nick(m.home);
  const full = fullTdRowsForGame(m);
  const T = m.td_props;
  const F = m.final_report, scoredMap = F && F.td_scored || null;
  const offSet = new Set(officialTdCallsForGame(m).map(c=>normTdName(c.player)));
  const fmtUsage = st => {
    if(!st || !st.games) return "";
    const c = st.car_pg || 0, t = st.tgt_pg || 0;
    if(c>=0.5 && t>=0.5) return `<strong>${r1(c+t)} / g</strong><div class="dim small">${r1(c)} car &middot; ${r1(t)} tgt</div>`;
    if(t>=0.5) return `<strong>${r1(t)} tgt</strong><div class="dim small">per game</div>`;
    return `<strong>${r1(c)} car</strong><div class="dim small">per game</div>`;
  };
  const barHtml = p => `<span class="td-bar"><span style="width:${Math.min(100,Math.round(p*125))}%"></span></span>`;

  // Use rich full game TD rows when available (matches /nfl/anytime-touchdowns/ 1-to-1)
  if(full.length){
    const hasStats = full.some(p=>p.td_stats && p.td_stats.games);
    const hasRz = full.some(p=>p.td_stats && p.td_stats.rz_pg != null);
    const top1 = full[0], top2 = full[1];
    const rzLead = hasRz ? full.slice().filter(p=>p.td_stats && p.td_stats.rz_pg != null).sort((a,b)=>b.td_stats.rz_pg-a.td_stats.rz_pg)[0] : null;
    const whyParts = [];
    if(top1){
      const st1 = top1.td_stats || {};
      whyParts.push(`<b>${esc(top1.player)}</b> (${esc(TEAMS.nick(top1.team))} ${esc(top1.position||"")}) leads the board at <b>${Math.round(top1.projection*100)}%</b> (fair ${esc(top1.leo_odds)})${st1.games?` after scoring ${st1.tds} TDs in ${st1.games} games`:""}${st1.rz_pg!=null?` on ${Number(st1.rz_pg).toFixed(1)} red-zone touches/g (${Number(st1.i10_pg||0).toFixed(1)} inside the 10)`:""}.`);
    }
    if(top2){
      whyParts.push(`<b>${esc(top2.player)}</b> (${esc(TEAMS.nick(top2.team))}, ${Math.round(top2.projection*100)}%) ranks second.`);
    }
    if(rzLead && top1 && rzLead.player !== top1.player && rzLead.td_stats.rz_pg >= 1.5){
      whyParts.push(`${esc(rzLead.player)} carries the heaviest red-zone workload at ${Number(rzLead.td_stats.rz_pg).toFixed(1)} RZ touches/g.`);
    }
    const rowsHtml = full.map(p=>{
      const st = p.td_stats || {};
      const isOff = offSet.has(normTdName(p.player));
      const nSc = scoredMap ? (scoredMap[p.player]||0) : null;
      const resTag = nSc==null ? "" : (nSc>0 ? `<span class="td-res w">Scored${nSc>1?" "+nSc:""}</span>` : `<span class="td-res l">No TD</span>`);
      const offTag = isOff ? ' <span class="td-off-badge">Official Call</span>' : "";
      return `<tr>
        <td><div class="td-pl"><img class="td-logo" src="/img/nfl/${encodeURIComponent(p.team)}.png" alt="" width="24" height="24" loading="lazy"><div><strong>${esc(p.player)}</strong> <span class="dim">${esc(p.position||"")}, ${esc(TEAMS.nick(p.team))}</span>${offTag}${resTag?" "+resTag:""}</div></div></td>
        <td class="num"><strong>${Math.round(p.projection*100)}%</strong> <span class="dim small">${esc(p.leo_odds)}</span>${barHtml(p.projection)}</td>
        <td class="num hide-sm">${p.market!=null ? esc(fmtAm(p.market)) : '<span class="dim">game day</span>'}</td>
        ${hasStats ? `<td class="num">${st.games ? `${st.tds}<div class="dim small">scored in ${st.td_games} of ${st.games}</div>` : ""}</td>
        <td class="hide-sm">${tdLast5Html(st)}</td>
        ${hasRz ? `<td class="num hide-sm">${st.rz_pg!=null ? `<strong>${Number(st.rz_pg).toFixed(1)} RZ</strong><div class="dim small">${Number(st.i10_pg||0).toFixed(1)} inside 10</div>` : ""}</td>` : ""}
        <td class="num hide-sm">${fmtUsage(st)}</td>
        <td class="num hide-sm">${st.opp_allowed_pg!=null ? Number(st.opp_allowed_pg).toFixed(2) : ""}</td>` : ""}
      </tr>`;
    }).join("\n");
    return `
    <section class="td-board-sec" id="touchdowns">
      <div class="td-sec-hdr">
        <div>
          <h2 class="sec" style="margin:0">${esc(AN)} vs ${esc(HN)} anytime touchdown odds</h2>
          <p class="sub" style="margin:4px 0 0">Aligned with <a href="/nfl/anytime-touchdowns/">Leo&rsquo;s Week ${v(m.week,"")} Anytime Touchdowns board</a>${full[0].source==="early"?" &middot; early read, updates on game day":""}.</p>
        </div>
        <a class="td-board-cta" href="/nfl/anytime-touchdowns/">Full Week ${v(m.week,"")} TD Board &amp; EV Calc &rarr;</a>
      </div>
      ${whyParts.length ? `<p class="takeaway" style="margin:10px 0 12px">${whyParts.join(" ")}</p>` : ""}
      <div class="td-board-card"><div class="table-wrap"><table class="td-table">
        <thead><tr><th>Player</th><th class="num">Leo chance</th><th class="num hide-sm">Market</th>${hasStats ? `<th class="num">Season TDs</th><th class="hide-sm">Last 5</th>${hasRz ? '<th class="num hide-sm">Red zone / g</th>' : ""}<th class="num hide-sm">Touches / g</th><th class="num hide-sm">Opp. allows</th>` : ""}</tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table></div></div>
    </section>`;
  }

  // Fallback for older archived pages without td-early/props-<date>.json: still use aligned .td-table layout
  if(!T) return `
  <h2 class="sec" id="touchdowns">${esc(AN)} vs ${esc(HN)} touchdown leaders</h2>
  <p class="sub"><a href="/nfl/anytime-touchdowns/">Week ${v(m.week,"")} TD board &rarr;</a></p>
  <div class="tdgrid">${scorers(m.sides.away,m.date.slice(0,4))}${scorers(m.sides.home,m.date.slice(0,4))}</div>`;
  const comb = [...(T[m.away]||[]),...(T[m.home]||[])].filter(x=>x.prob!=null).sort((a,b)=>b.prob-a.prob);
  if(!comb.length) return "";
  const fbRows = comb.map(x=>{
    const isOff = offSet.has(normTdName(x.player));
    const nSc = scoredMap ? (scoredMap[x.player]||0) : null;
    const resTag = nSc==null ? "" : (nSc>0 ? `<span class="td-res w">Scored${nSc>1?" "+nSc:""}</span>` : `<span class="td-res l">No TD</span>`);
    const offTag = isOff ? ' <span class="td-off-badge">Official Call</span>' : "";
    return `<tr>
      <td><div class="td-pl"><img class="td-logo" src="/img/nfl/${encodeURIComponent(x.team)}.png" alt="" width="24" height="24" loading="lazy"><div><strong>${esc(x.player)}</strong> <span class="dim">${esc(x.depth||"")}, ${esc(TEAMS.nick(x.team))}</span>${offTag}${resTag?" "+resTag:""}</div></div></td>
      <td class="num"><strong>${Math.round(x.prob*100)}%</strong> <span class="dim small">${esc(fairTdOdds(x.prob))}</span>${barHtml(x.prob)}</td>
    </tr>`;
  }).join("\n");
  return `
  <section class="td-board-sec" id="touchdowns">
    <div class="td-sec-hdr">
      <div><h2 class="sec" style="margin:0">${esc(AN)} vs ${esc(HN)} anytime touchdown odds</h2><p class="sub" style="margin:4px 0 0"><a href="/nfl/anytime-touchdowns/">Week ${v(m.week,"")} TD board &rarr;</a></p></div>
      <a class="td-board-cta" href="/nfl/anytime-touchdowns/">Full Week ${v(m.week,"")} TD Board &rarr;</a>
    </div>
    <div class="td-board-card"><div class="table-wrap"><table class="td-table">
      <thead><tr><th>Player</th><th class="num">Leo chance</th></tr></thead>
      <tbody>${fbRows}</tbody>
    </table></div></div>
  </section>`;
}

/* The morning-after box score: what the quarterbacks, backs and receivers did. */
function boxTable(side){
  if(!side) return "";
  const q=side.qb, rb=side.rb||[], wr=side.wr||[];
  const rows=[];
  if(q) rows.push(`<tr><td class="bxp"><b>${esc(q.name)}</b> <span class="mut">QB</span></td>
    <td>${q.cmp}/${q.att}</td><td><b>${q.pass_yds}</b> yds</td><td>${q.pass_td} TD</td><td>${q.ints} INT</td></tr>`);
  rb.forEach(x=>rows.push(`<tr><td class="bxp"><b>${esc(x.name)}</b> <span class="mut">${esc(x.pos)}</span></td>
    <td>${x.car} car</td><td><b>${x.rush_yds}</b> yds</td><td>${x.rush_td} TD</td><td>${x.rec?`${x.rec} rec, ${x.rec_yds} yds`:""}</td></tr>`));
  wr.forEach(x=>rows.push(`<tr><td class="bxp"><b>${esc(x.name)}</b> <span class="mut">${esc(x.pos)}</span></td>
    <td>${x.rec}/${x.tgt}</td><td><b>${x.rec_yds}</b> yds</td><td>${x.rec_td} TD</td><td></td></tr>`));
  if(!rows.length) return "";
  return `<div class="bxcard"><div class="td-head"><img src="/img/nfl/${encodeURIComponent(side.team)}.png" alt=""><b>${esc(side.team)}</b></div>
    <table class="bx"><tbody>${rows.join("")}</tbody></table></div>`;
}

function boxScore(F){
  if(!F||!F.box) return "";
  const a=boxTable(F.box.away), h=boxTable(F.box.home);
  if(!a && !h) return "";
  return `<h3 class="sec3">Box score</h3>
  
  <div class="bxgrid">${a}${h}</div>`;
}

function finalReport(m){
  const F=m.final_report; if(!F) return "";
  const ml=F.moneyline, tp=F.total_pick, sp=F.spread;
  const off=(leo,act)=>leo==null||act==null?"":`<span class="mut">off by ${r1(Math.abs(act-leo))}</span>`;
  const row=(label,leo,line,actual,verd)=>`<tr><td>${label}</td><td>${leo}</td><td>${line}</td><td><b>${actual}</b></td><td>${verd}</td></tr>`;
  const rows=[
    ml?row("Winner", esc(ml.side)+" "+pct(ml.leo), "&mdash;", esc(ml.actual)+" won",
           ml.result===""?'<span class="vd p">NO PICK</span>':verdict(ml.result)):"",
    tp?row("Total", v(tp.leo), v(tp.market), v(tp.actual),
           '<span class="mut">Info only</span>'):"",
    sp?row("Margin", esc(fav(m,sp.leo)), esc(lineTxt(m,sp.market)), esc(fav(m,Number(sp.actual))),
           sp.side?`${esc(sideLine(m,sp.side,sp.market))} &middot; ${verdict(sp.result)}`:'<span class="mut">No side</span>'):""
  ].join("");
  const games=`<div class="fxw"><table class="fx"><thead><tr><th>Market</th><th>Leo</th><th>Line</th><th>Actual</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table></div>`;

  const byMk={};
  for(const p of (F.props||[])) (byMk[p.market]=byMk[p.market]||[]).push(p);
  const props=Object.keys(MK).filter(k=>byMk[k]).map(k=>{
    const [label]=MK[k];
    return `<h3 class="sec3">${label}</h3>
    <div class="fxw"><table class="fx"><thead><tr><th>Player</th><th>Line</th><th>Leo</th><th>Actual</th><th>Diff</th><th>Note</th></tr></thead><tbody>`+
    byMk[k].sort((a,b)=>Math.abs(b.actual-b.projection)-Math.abs(a.actual-a.projection)).map(p=>`<tr>
      <td><b>${esc(p.player)}</b> <span class="mut">${esc(p.team)}</span></td>
      <td>${v(p.line)}</td><td>${v(p.projection)}</td>
      <td><b>${v(p.actual)}</b></td>
      <td>${p.projection==null||p.actual==null?"":r1(Math.abs(p.actual-p.projection))}</td>
      <td class="why">${why(p)}</td></tr>`).join("")+`</tbody></table></div>`;
  }).join("");

  return `
  <section class="final">
    <h2 class="sec" id="final">${esc(TEAMS.nick(m.away))} vs ${esc(TEAMS.nick(m.home))} final score</h2>
    <p class="final-score"><img src="/img/nfl/${encodeURIComponent(m.away)}.png" alt=""> ${esc(m.away)} <b>${F.away_score}</b>
      &ndash; <b>${F.home_score}</b> ${esc(m.home)} <img src="/img/nfl/${encodeURIComponent(m.home)}.png" alt="">${F.overtime?' <span class="mut">(OT)</span>':""}</p>
    ${boxScore(F)}
    <h3 class="sec3">Grade</h3>
    ${F.graded?games:'<p class="sub">Grades post the morning after kickoff.</p>'}
    ${props}
  </section>`;
}
// Hero wording (Lynold, 2026-11-25, Gemini's page review): "Wednesday, Nov 25 · 8:00 PM ET"
// instead of "Wednesday 20:00", and "Indoor, turf" instead of nflverse's raw "dome · matrixturf".
function heroWhen(m){
  const [h,mi]=String(m.kickoff||"").split(":").map(Number);
  const day=new Date(m.date+"T12:00:00Z").toLocaleDateString("en-US",{weekday:"long",month:"short",day:"numeric",timeZone:"UTC"});
  return Number.isFinite(h)?`${day} \u00b7 ${((h+11)%12)+1}:${String(mi||0).padStart(2,"0")} ${h>=12?"PM":"AM"} ET`:day;
}
function venueKind(m){
  const r=String(m.roof||"").toLowerCase(), s=String(m.surface||"").toLowerCase();
  const roof=r==="dome"||r==="closed"?"Indoor":r==="outdoors"?"Outdoor":r==="open"?"Roof open":"";
  const turf=!s?"":s==="grass"?"grass":"turf";
  return roof&&turf?`${roof}, ${turf}`:roof||(turf?turf[0].toUpperCase()+turf.slice(1):"");
}

/*
  Answer first (competitor review, Lynold 2026-11-25): Leo's calls right under
  the matchup, as Covers and VSiN lead with the pick, with the record since
  Nov 2 beside it and one "stat to know" line.
*/
const REVIEW=(()=>{try{return JSON.parse(fs.readFileSync(path.join(ROOT,"data/nfl/results-review.json"),"utf8"));}catch(e){return null;}})();
const SPOTLIGHTS=(()=>{try{return JSON.parse(fs.readFileSync(path.join(ROOT,"data/nfl/spotlights.json"),"utf8"));}catch(e){return {};}})();
const pctSafe=p=>{
  if(p==null||!Number.isFinite(+p)) return "—";
  const v=+p;
  if(v<0.60 && Math.round(v*100)===60) return `${(v*100).toFixed(1)}%`;
  return pct(v);
};
/* Game of the week hero (Lynold, 2026-12-04: "i dont think these pages hype up these games enough").
   Shown only when data/nfl/spotlights.json has a "hype" block for the game. Records come from
   games-lite before the game date and Leo's line from the read on the page, so neither goes stale. */
const GAMES_LITE=(()=>{try{return JSON.parse(fs.readFileSync(path.join(ROOT,"data/nfl/games-lite.json"),"utf8")).games||[];}catch(e){return [];}})();
function recordBefore(team,date,season){
  let w=0,l=0,t=0;
  for(const g of GAMES_LITE){
    if(g.season!==season||g.type!=="REG"||g.as==null||g.hs==null||!(g.date<date)) continue;
    if(g.away!==team&&g.home!==team) continue;
    const mine=g.away===team?g.as:g.hs, opp=g.away===team?g.hs:g.as;
    if(mine>opp) w++; else if(mine<opp) l++; else t++;
  }
  return w+l+t?`${w}-${l}${t?"-"+t:""}`:"";
}
function recentFormBefore(team,date,season,limit=5){
  const list=[];
  for(const g of GAMES_LITE){
    if(g.season!==season||g.type!=="REG"||g.as==null||g.hs==null||!(g.date<date)) continue;
    if(g.away!==team&&g.home!==team) continue;
    const home=g.home===team;
    const mine=home?g.hs:g.as, oppPts=home?g.as:g.hs;
    const opp=home?g.away:g.home;
    const res=mine>oppPts?"W":mine<oppPts?"L":"T";
    list.push({date:g.date,opp,home,mine,oppPts,res});
  }
  list.sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  const last=list.slice(-limit);
  if(!last.length) return null;
  let w=0,l=0,t=0,pf=0,pa=0;
  for(const g of last){
    if(g.res==="W") w++; else if(g.res==="L") l++; else t++;
    pf+=g.mine; pa+=g.oppPts;
  }
  const n=last.length;
  return {
    games:last,
    rec:`${w}-${l}${t?"-"+t:""}`,
    ppg:(pf/n).toFixed(1),
    pag:(pa/n).toFixed(1),
    margin:((pf-pa)/n)
  };
}
const _propLineDayCache=new Map();
function propLinesForGame(m){
  const out=new Map();
  if(!m||!m.date||!m.game_id) return out;
  if(!_propLineDayCache.has(m.date)){
    let rows=[];
    try{
      const p=path.join(ROOT,"data/nfl",`props-${m.date}.json`);
      if(fs.existsSync(p)){
        const arr=JSON.parse(fs.readFileSync(p,"utf8"));
        if(Array.isArray(arr)) rows=arr;
      }
    }catch(e){}
    _propLineDayCache.set(m.date,rows);
  }
  const rows=_propLineDayCache.get(m.date)||[];
  for(const r of rows){
    if(String(r.game_id)!==String(m.game_id)) continue;
    if(r.line==null && r.book_chance==null) continue;
    out.set(`${r.market}|${normTdName(r.player)}`,r);
  }
  return out;
}
/* Leo's official NFL leans (Lynold 2026-12-19, HO-0176): focus games, graded at the posted line.
   Built by scripts/build-nfl-lean-picks.js into data/nfl/lean-picks/<date>.json. */
const _leanDayCache=new Map();
function officialLeansForGame(m){
  if(!m||!m.date||!m.game_id) return [];
  if(!_leanDayCache.has(m.date)){
    let calls=[];
    try{ const d=JSON.parse(fs.readFileSync(path.join(ROOT,"data/nfl/lean-picks",`${m.date}.json`),"utf8")); calls=Array.isArray(d.calls)?d.calls:[]; }catch(e){}
    _leanDayCache.set(m.date,calls);
  }
  return _leanDayCache.get(m.date).filter(c=>String(c.game_id)===String(m.game_id)).sort((a,b)=>(a.rank||9)-(b.rank||9));
}
let _leanRec;
function leanRecord(){
  if(_leanRec!==undefined) return _leanRec;
  try{ _leanRec=JSON.parse(fs.readFileSync(path.join(ROOT,"data/nfl/lean-picks/record.json"),"utf8")); }catch(e){ _leanRec=null; }
  return _leanRec;
}
function officialLeanSection(m){
  const leans=officialLeansForGame(m);
  if(!leans.length) return "";
  const A=TEAMS.nick(m.away), H=TEAMS.nick(m.home);
  const MK={WR_REC_YARDS:"Receiving yards",QB_PASS_YARDS:"Passing yards"};
  const fp=v=>v==null||!Number.isFinite(+v)?"":(+v>0?"+"+Math.round(+v):String(Math.round(+v)));
  const locked=leans.every(c=>c.locked_at);
  const cards=leans.map(c=>{
    const res=c.result==="W"?`<span class="vl-badge" style="background:#14532d;color:#fff">WON &middot; ${esc(c.actual)}</span>`
      :c.result==="L"?`<span class="vl-badge" style="background:#7f1d1d;color:#fff">LOST &middot; ${esc(c.actual)}</span>`
      :c.result==="P"?`<span class="vl-badge">PUSH</span>`:c.result==="void"?`<span class="vl-badge">VOID (DID NOT PLAY)</span>`
      :`<span class="vl-badge" style="background:#b8860b;color:#111">#${esc(c.rank)} LEAN &middot; GRADED</span>`;
    const liveKey=`${c.game_id||m.game_id||m.date||""}|${normTdName(c.player)}`;
    return `
    <article class="vl-item">
      <div class="vl-top"><span class="vl-mkt">${esc((MK[c.market]||c.market).toUpperCase())}</span>${res}</div>
      <h3 class="vl-title">${esc(c.player)} ${c.side==="over"?"Over":"Under"} ${esc(c.line)}</h3>
      <div class="vl-sub">${esc(TEAMS.nick(c.team))}${c.price!=null?` &middot; ${esc(fp(c.price))}`:""}</div>
      <div class="vl-nums">
        <div class="vl-num"><small>Leo projects</small><b>${esc(c.projection)} yds</b></div>
        <div class="vl-num"><small>Line</small><b>${esc(c.line)}</b></div>
        <div class="vl-num gap"><small>Gap</small><b>${c.gap>0?"+":""}${esc(c.gap)}</b></div>
      </div>
      <div data-nfl-lean-live="${esc(liveKey)}"></div>
    </article>`;
  }).join("");
  const rec=leanRecord();
  const recTxt=rec&&rec.graded?`Leo's NFL leans so far: ${rec.won}-${rec.lost}${rec.push?"-"+rec.push:""}, ${rec.units>0?"+":""}${(+rec.units).toFixed(2)} units (${rec.graded} graded since Dec 20).`:"First official NFL lean slate: Sunday, Dec 20.";
  return `
  <section class="vl-card" id="leans">
    <div class="vl-hdr">
      <div>
        <span class="vl-eye">LEO'S OFFICIAL LEANS &middot; ${esc(A.toUpperCase())} AT ${esc(H.toUpperCase())}</span>
        <h2 class="vl-h">Leo's ${leans.length} player lean${leans.length===1?"":"s"} for this game</h2>
      </div>
      <div class="vl-hdr-r"><span class="vl-pill">${locked?"FINAL LINE &middot; GRADED":"GRADED &middot; LINE FINAL 1 HR BEFORE KICKOFF"}</span></div>
    </div>
    <div class="vl-body">
      <p class="vl-disc">Ranked by how far Leo's projection sits from the line. Each lean is graded the next morning at the line and price shown, wins and misses. ${esc(recTxt)}</p>
      <div id="nfl-leans-live-bar"></div>
      <div class="vl-grid">${cards}</div>
    </div>
  </section>`;
}
function vsLineSection(m){
  const g=m.leo&&m.leo.game;
  if(!g) return "";
  const PUB=leansPublic(m.date);   // false: projection beside the line only, no side, no tally (lib/lean-cutover.js)
  const A=TEAMS.nick(m.away), H=TEAMS.nick(m.home);
  const propMap=propLinesForGame(m);
  const kickIso=SEO.easternToIso(m.date,m.kickoff);
  const fmtAmS=p=>p==null||!Number.isFinite(+p)?"":(+p>0?`+${Math.round(+p)}`:`${Math.round(+p)}`);
  const items=[];
  // 1. Game Spread gap
  const spLine=m.spread_line!=null&&Number.isFinite(+m.spread_line)?+m.spread_line:(g.spread_line!=null&&Number.isFinite(+g.spread_line)?+g.spread_line:null);
  const spProj=g.proj_spread!=null&&Number.isFinite(+g.proj_spread)?+g.proj_spread:null;
  if(spLine!=null && spProj!=null){
    const diff=spProj-spLine; // >0 means Leo likes home more than line
    const gap=Math.abs(diff);
    const leanHome=diff>=0;
    const sideTeam=leanHome?H:A;
    const teamLine=leanHome?-spLine:spLine;
    const sideStr=teamLine===0?`${sideTeam} PK`:`${sideTeam} ${teamLine>0?"+":""}${n1(teamLine)}`;
    const leoStr=Math.abs(spProj)<0.05?"Even":(spProj>0?`${H} -${n1(spProj)}`:`${A} -${n1(-spProj)}`);
    const lineStr=spLine===0?"Even":(spLine>0?`${H} -${n1(spLine)}`:`${A} -${n1(-spLine)}`);
    const ensM=g.models&&g.models.ensemble&&g.models.ensemble.margin!=null?g.models.ensemble.margin:null;
    const ensTxt=ensM!=null?` · Combined: ${Math.abs(ensM)<0.05?"Even":(ensM>0?`${H} -${n1(ensM)}`:`${A} -${n1(-ensM)}`)}`:"";
    items.push({
      kind:"spread", tag:"GAME SPREAD", hasLine:true, score:gap/2.5,
      title:sideStr,
      leoVal:leoStr, lineVal:lineStr, gapVal:`+${n1(gap)} pts`,
      note:`Leo projects ${leoStr} vs market ${lineStr}${ensTxt}.`
    });
  }
  // 2. Game Total gap
  const totLine=m.total_line!=null&&Number.isFinite(+m.total_line)?+m.total_line:(g.total_line!=null&&Number.isFinite(+g.total_line)?+g.total_line:null);
  const totProj=g.proj_total!=null&&Number.isFinite(+g.proj_total)?+g.proj_total:null;
  if(totLine!=null && totProj!=null){
    const diff=totProj-totLine;
    const gap=Math.abs(diff);
    const side=diff>=0?"Over":"Under";
    items.push({
      kind:"total", tag:"GAME TOTAL", hasLine:true, score:gap/3.0,
      title:`${side} ${n1(totLine)}`,
      leoVal:n1(totProj), lineVal:n1(totLine), gapVal:`${diff>=0?"+":"-"}${n1(gap)} pts`,
      note:`Leo's combined pace projects ${n1(totProj)} points against the ${n1(totLine)} total.`
    });
  }
  // 3. Player Yardage Props (Passing, Rushing, Receiving)
  const MK_META={
    QB_PASS_YARDS:{tag:"PASSING YARDS",unit:"yds",norm:18,label:"Pass Yds"},
    RB_RUSH_YARDS:{tag:"RUSHING YARDS",unit:"yds",norm:9,label:"Rush Yds"},
    WR_REC_YARDS:{tag:"RECEIVING YARDS",unit:"yds",norm:8,label:"Rec Yds"}
  };
  const propCands=[];
  for(const p of (m.leo.props||[])){
    const meta=MK_META[p.market];
    if(!meta || p.projection==null) continue;
    const mkt=propMap.get(`${p.market}|${normTdName(p.player)}`);
    const line=mkt&&mkt.line!=null&&Number.isFinite(+mkt.line)?+mkt.line:(p.line!=null&&Number.isFinite(+p.line)?+p.line:null);
    const proj=+p.projection;
    if(line!=null){
      const diff=proj-line;
      const gap=Math.abs(diff);
      const side=diff>=0?"Over":"Under";
      const price=diff>=0?(mkt&&mkt.over_price):(mkt&&mkt.under_price);
      propCands.push({
        kind:p.market, tag:meta.tag, hasLine:true, side, score:gap/meta.norm,
        title:`${p.player} ${side} ${n1(line)} ${meta.label}`,
        sub:`${TEAMS.nick(p.team)} ${p.depth||""}`.trim(),
        leoVal:`${n1(proj)} ${meta.unit}`,
        lineVal:`${n1(line)}${price!=null?` (${fmtAmS(price)})`:""}`,
        gapVal:`${diff>=0?"+":"-"}${n1(gap)} ${meta.unit}`,
        note:`${p.rate!=null?`${r1(p.rate)} yds/${p.market==="QB_PASS_YARDS"?"att":p.market==="RB_RUSH_YARDS"?"car":"tgt"}`:""}${p.volume!=null?` on ${r1(p.volume)} proj vol`:""}${p.games_played?` (${p.games_played} GP)`:""}.`,
        live:{type:"yards",date:m.date,game_id:m.game_id,team:p.team,player:p.player,market:p.market,side:side.toLowerCase(),line}
      });
    } else {
      // Early-week fallback before prop odds open: keep highest-profile projection per market
      const earlyScore=p.market==="QB_PASS_YARDS"?proj/220:p.market==="WR_REC_YARDS"?proj/55:proj/55;
      propCands.push({
        kind:p.market, tag:meta.tag, hasLine:false, score:earlyScore,
        title:`${p.player} · ${meta.label}`,
        sub:`${TEAMS.nick(p.team)} ${p.depth||""}`.trim(),
        leoVal:`${n1(proj)} ${meta.unit}`,
        lineVal:"Line pending",
        gapVal:"Projection only",
        note:`${p.rate!=null?`${r1(p.rate)} yds/${p.market==="QB_PASS_YARDS"?"att":p.market==="RB_RUSH_YARDS"?"car":"tgt"}`:""}${p.volume!=null?` on ${r1(p.volume)} proj vol`:""}${p.games_played?` (${p.games_played} GP)`:""}.`
      });
    }
  }
  // 4. Anytime TD Props
  const tdRows=fullTdRowsForGame(m);
  const tdFallback=[];
  if(!tdRows.length && m.td_props){
    for(const team of [m.away,m.home]){
      for(const r of (m.td_props[team]||[])) tdFallback.push({player:r.player,team,position:r.depth||"",projection:r.prob});
    }
  }
  const tdSource=tdRows.length?tdRows:tdFallback;
  for(const r of tdSource){
    const prob=+r.projection;
    if(!(prob>0 && prob<1)) continue;
    const mkt=tdMarketPriceFor(m.date,r.player,kickIso);
    if(mkt && mkt.p>0 && mkt.p<1){
      const diff=(prob-mkt.p)*100;
      if(diff>1.5){
        propCands.push({
          kind:"ANYTIME_TD", tag:"ANYTIME TD", hasLine:true, score:Math.abs(diff)/7.5,
          title:`${r.player} Anytime TD`,
          sub:`${TEAMS.nick(r.team)} ${r.position||""}`.trim(),
          leoVal:`${(prob*100).toFixed(1)}% (${fairTdOdds(prob)})`,
          lineVal:`${fmtAmS(mkt.price)} (${(mkt.p*100).toFixed(0)}%)`,
          gapVal:`+${diff.toFixed(1)}%`,
          note:`Leo's fair TD price (${fairTdOdds(prob)}) beats the current market (${fmtAmS(mkt.price)}).`,
          live:{type:"td",date:m.date,game_id:m.game_id,team:r.team,player:r.player}
        });
      }
    } else {
      propCands.push({
        kind:"ANYTIME_TD", tag:"ANYTIME TD", hasLine:false, score:prob*1.8,
        title:`${r.player} Anytime TD`,
        sub:`${TEAMS.nick(r.team)} ${r.position||""}`.trim(),
        leoVal:`${(prob*100).toFixed(1)}%`,
        lineVal:`Fair ${fairTdOdds(prob)}`,
        gapVal:"Line pending",
        note:`Top projected touchdown chance on the ${TEAMS.nick(r.team)} side (${(prob*100).toFixed(1)}% Leo prob).`,
        live:{type:"td",date:m.date,game_id:m.game_id,team:r.team,player:r.player}
      });
    }
  }
  const liveProps=propCands.filter(x=>x.hasLine).sort((a,b)=>b.score-a.score);
  const earlyProps=propCands.filter(x=>!x.hasLine).sort((a,b)=>b.score-a.score);
  const selected=[];
  const usedKinds=new Map();
  const canAdd=(x,maxPerKind)=>(usedKinds.get(x.kind)||0)<maxPerKind;
  const addItem=x=>{selected.push(x); usedKinds.set(x.kind,(usedKinds.get(x.kind)||0)+1);};
  if(liveProps.length>=2){
    // Combine game lines + live prop gaps, pick top 5 with market variety
    const pool=[...items,...liveProps].sort((a,b)=>b.score-a.score);
    for(const x of pool){
      if(selected.length>=5) break;
      const cap=(x.kind==="spread"||x.kind==="total")?1:2;
      if(canAdd(x,cap)) addItem(x);
    }
  } else {
    // Early week: include posted Spread & Total gaps first, then 1 top prop each across TD, Passing, Receiving/Rushing
    for(const x of items.sort((a,b)=>b.score-a.score)) if(selected.length<2) addItem(x);
    for(const x of liveProps) if(selected.length<5 && canAdd(x,1)) addItem(x);
    const order=["ANYTIME_TD","QB_PASS_YARDS","WR_REC_YARDS","RB_RUSH_YARDS"];
    for(const k of order){
      if(selected.length>=5) break;
      const top=earlyProps.find(x=>x.kind===k);
      if(top && canAdd(top,1)) addItem(top);
    }
  }
  if(!selected.length) return "";
  const normN=s=>String(s||"").toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g,"").replace(/[^a-z]/g,"");
  m._vlLive={
    yards:selected.filter(x=>x.live&&x.live.type==="yards").map(x=>x.live),
    td:selected.filter(x=>x.live&&x.live.type==="td").map(x=>x.live)
  };
  const hasTrackable=m._vlLive.yards.length>0||m._vlLive.td.length>0;
  const xSvg='<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';
  const cardsHtml=selected.map(x=>{
    const lk=x.live?`${x.live.game_id||x.live.date||""}|${normN(x.live.player)}`:"";
    const liveAttr=x.live?(x.live.type==="td"?`data-nfl-vl-td="${esc(lk)}"`:`data-nfl-vl-yards="${esc(lk)}"`):"";
    const badgeLabel=PUB?"LEAN":(x.side?`PROJECTS ${String(x.side).toUpperCase()}`:"PROJECTION");
    const badgeStyle=(!PUB&&x.side)?(String(x.side).toLowerCase()==="over"?' style="background:rgba(31,122,77,.12);color:#1F7A4D;border-color:rgba(31,122,77,.38)"':' style="background:rgba(26,37,53,.09);color:#1A2535;border-color:rgba(26,37,53,.28)"'):"";
    return `
    <article class="vl-item${x.hasLine?"":" early"}">
      <div class="vl-top">
        <span class="vl-mkt">${esc(x.tag)}</span>
        <span class="vl-badge"${badgeStyle}>${badgeLabel}</span>
      </div>
      <h3 class="vl-title">${esc(x.title)}</h3>
      ${x.sub?`<div class="vl-sub">${esc(x.sub)}</div>`:""}
      <div class="vl-nums">
        <div class="vl-num"><small>Leo</small><b>${esc(x.leoVal)}</b></div>
        <div class="vl-num"><small>Line</small><b>${esc(x.lineVal)}</b></div>
        <div class="vl-num gap"><small>Gap</small><b>${esc(x.gapVal)}</b></div>
      </div>
      ${liveAttr?`<div class="vl-live" ${liveAttr} style="margin-top:8px"></div>`:""}
      <p class="vl-note">${esc(x.note)}</p>
    </article>`;
  }).join("");
  const spotLead=selected.length===1?"This 1 spot shows":`These ${selected.length} spots show`;
  return `
  <section class="vl-card" id="vs-line">
    <div class="vl-hdr">
      <div>
        <span class="vl-eye">LEO'S NUMBERS VS THE LINE &middot; ${esc(A.toUpperCase())} AT ${esc(H.toUpperCase())}</span>
        <h2 class="vl-h">Biggest Model Gaps on the Board</h2>
      </div>
      <div class="vl-hdr-r">
        <span class="vl-pill">${PUB?"MATCHUP LEANS":"PROJECTIONS"}</span>
        <button type="button" class="card-share-btn" onclick="window.__leoShareMatchup && window.__leoShareMatchup()" aria-label="Share ${esc(A)} vs ${esc(H)} card on X">${xSvg}<span>Share Card</span></button>
      </div>
    </div>
    <div class="vl-body">
      <p class="vl-disc">${PUB?`<b>Matchup leans:</b> ${spotLead} where Leo's projections differ most from the market across game lines and player props. Only Official Calls in the box above count in Leo's public record.`:`<b>Projections beside the line:</b> ${spotLead} where Leo's projections sit furthest from the market across game lines and player props. They are projections, not calls, and are not graded.`}</p>
      ${hasTrackable?`<div id="nfl-vs-line-live-bar" style="margin-bottom:12px"></div>`:""}
      <div class="vl-grid">${cardsHtml}</div>
    </div>
  </section>`;
}
const NFL_INJ_OVERRIDES = (() => {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, "data/nfl/injury-overrides.json"), "utf8"));
    return Array.isArray(d.overrides) ? d.overrides : [];
  } catch (_) { return []; }
})();

function qbInjuryStatus(m, team, qbName) {
  if (!qbName) return null;
  const nk = normTdName(qbName);
  // 1. Check live matchup injury report first
  const I = m.injuries;
  if (I) {
    const side = team === m.home ? I.home : I.away;
    if (side) {
      const list = side.final ? (side.listed || []) : (side.practice || []);
      const hit = list.find(x => normTdName(x.player) === nk);
      if (hit) {
        const st = hit.status || (hit.practice && /did not|limited/i.test(hit.practice) ? hit.practice : "");
        if (st && /^(Out|Doubtful|Questionable|Did Not Participate|Limited)/i.test(st)) {
          return { status: st, injury: hit.injury || "" };
        }
      }
    }
  }
  // 2. Fallback to active manual injury overrides (e.g. before Wednesday's practice report posts)
  const ov = NFL_INJ_OVERRIDES.find(o => o && o.team === team && normTdName(o.player) === nk && (!o.until || m.date <= o.until) && (!o.week || Number(o.week) === Number(m.week)));
  if (ov && /^(Out|Doubtful|Questionable|Did Not Participate|Limited)/i.test(String(ov.status || ""))) {
    return { status: ov.status, injury: ov.injury || "" };
  }
  return null;
}

function keyMatchupFormSection(m){
  const A=TEAMS.nick(m.away), H=TEAMS.nick(m.home), season=+String(m.date).slice(0,4);
  const aQb=m.sides&&m.sides.away&&m.sides.away.this_season&&m.sides.away.this_season.qb;
  const hQb=m.sides&&m.sides.home&&m.sides.home.this_season&&m.sides.home.this_season.qb;
  const aForm=recentFormBefore(m.away,m.date,season,5);
  const hForm=recentFormBefore(m.home,m.date,season,5);
  const aForm3=recentFormBefore(m.away,m.date,season,3);
  const hForm3=recentFormBefore(m.home,m.date,season,3);
  if(!aQb && !hQb && !aForm && !hForm) return "";
  const aRec=recordBefore(m.away,m.date,season), hRec=recordBefore(m.home,m.date,season);
  const qbProjOf = (team, name) => {
    const props = (m.leo && Array.isArray(m.leo.props)) ? m.leo.props : [];
    const nk = normTdName(name || "");
    const hit = props.find(p => p && p.market === "QB_PASS_YARDS" && (normTdName(p.player) === nk || p.team === team));
    return hit && hit.projection != null ? hit : null;
  };
  const aProj = aQb ? qbProjOf(m.away, aQb.name) : null;
  const hProj = hQb ? qbProjOf(m.home, hQb.name) : null;
  const aInj = aQb ? qbInjuryStatus(m, m.away, aQb.name) : null;
  const hInj = hQb ? qbInjuryStatus(m, m.home, hQb.name) : null;
  const unconfTag = inj => inj ? `<span class="qb-unconf" title="${esc(inj.status + (inj.injury ? " (" + inj.injury + ")" : ""))}">Starter not confirmed${inj.injury ? ` &middot; ${esc(inj.injury)}` : ""}</span>` : "";

  const qbCard=(abbr,nick,rec,qb,oppQb,proj,inj)=>{
    if(!qb) return "";
    const edge=qb.leo_rating!=null && oppQb&&oppQb.leo_rating!=null && qb.leo_rating>oppQb.leo_rating+1.5;
    return `<div class="km-box">
      <div class="km-head">
        <img src="/img/nfl/${encodeURIComponent(abbr)}.png" alt="${esc(TEAMS.full(abbr))}" width="38" height="38">
        <div>
          <div class="km-name">${esc(qb.name)}</div>
          <div class="km-team">${esc(nick)}${rec?` (${esc(rec)})`:""} &middot; ${esc(qb.games||0)} GP</div>
        </div>
        ${qb.leo_rating!=null?`<span class="km-rtg${edge?" lead":""}">QB ${n1(qb.leo_rating)}</span>`:""}
      </div>
      ${inj ? `<div style="margin:-2px 0 8px">${unconfTag(inj)}</div>` : ""}
      <div class="km-stats">
        <div><small>Comp %</small><b>${qb.comp_pct!=null?`${n1(qb.comp_pct)}%`:"-"}</b></div>
        <div><small>Pass YPG</small><b>${qb.pass_ypg!=null?n1(qb.pass_ypg):"-"}</b></div>
        <div><small>TD / INT</small><b>${v(qb.pass_td,0)} / ${v(qb.ints,0)}</b></div>
        <div><small>Leo Proj</small><b>${proj ? `${Math.round(proj.projection)} yds` : "-"}</b></div>
      </div>
      <div class="km-foot">${qb.cmp!=null&&qb.att!=null?`${qb.cmp}/${qb.att} · `:""}${qb.pass_yds!=null?`${Number(qb.pass_yds).toLocaleString()} pass yds`:""}${qb.sacks!=null?` · ${qb.sacks} sacks`:""}${inj ? ` · <strong>Starter not confirmed</strong>` : ""}</div>
    </div>`;
  };

  const qbCompareHtml = (aQb && hQb) ? `
    <div class="qb-cmp-wrap" id="qb-matchup">
      <table class="qb-cmp-tbl" aria-label="${esc(aQb.name)} vs ${esc(hQb.name)} comparison">
        <thead><tr><th>QB Comparison</th><th>${esc(aQb.name)} (${esc(m.away)})</th><th>${esc(hQb.name)} (${esc(m.home)})</th></tr></thead>
        <tbody>
          <tr><td>Season Passing Line</td><td><b>${v(aQb.cmp,0)}/${v(aQb.att,0)}</b> (${aQb.comp_pct!=null?n1(aQb.comp_pct)+"%":"-"}), ${Number(aQb.pass_yds||0).toLocaleString()} yds, <b>${v(aQb.pass_td,0)} TD / ${v(aQb.ints,0)} INT</b> (${v(aQb.games,0)} GP)</td><td><b>${v(hQb.cmp,0)}/${v(hQb.att,0)}</b> (${hQb.comp_pct!=null?n1(hQb.comp_pct)+"%":"-"}), ${Number(hQb.pass_yds||0).toLocaleString()} yds, <b>${v(hQb.pass_td,0)} TD / ${v(hQb.ints,0)} INT</b> (${v(hQb.games,0)} GP)</td></tr>
          <tr><td>Pass YPG &amp; Efficiency</td><td><b>${aQb.pass_ypg!=null?n1(aQb.pass_ypg):"-"}</b> yds/g &middot; ${aQb.ypa!=null?n1(aQb.ypa):"-"} YPA &middot; ${v(aQb.sacks,0)} sacks</td><td><b>${hQb.pass_ypg!=null?n1(hQb.pass_ypg):"-"}</b> yds/g &middot; ${hQb.ypa!=null?n1(hQb.ypa):"-"} YPA &middot; ${v(hQb.sacks,0)} sacks</td></tr>
          <tr><td>Team Last 3 Games</td><td>${aForm3 ? `<b>${esc(aForm3.rec)}</b> &middot; ${esc(aForm3.ppg)} PPG scored` : "—"}</td><td>${hForm3 ? `<b>${esc(hForm3.rec)}</b> &middot; ${esc(hForm3.ppg)} PPG scored` : "—"}</td></tr>
          <tr><td>Leo Pass Yards Projection</td><td><b>${aProj ? `${Math.round(aProj.projection)} yds` : "Pending"}</b>${aProj && aProj.volume ? ` (${n1(aProj.volume)} att)` : ""}${aInj ? `<div style="margin-top:4px">${unconfTag(aInj)}</div>` : ""}</td><td><b>${hProj ? `${Math.round(hProj.projection)} yds` : "Pending"}</b>${hProj && hProj.volume ? ` (${n1(hProj.volume)} att)` : ""}${hInj ? `<div style="margin-top:4px">${unconfTag(hInj)}</div>` : ""}</td></tr>
        </tbody>
      </table>
    </div>` : "";

  const rCur = m.ratings && m.ratings.this_season;
  const dvoHtml = (rCur && rCur.away && rCur.home) ? (() => {
    const ar = rCur.away, hr = rCur.home;
    const pct1 = x => x == null ? "—" : `${(Number(x) * 100).toFixed(1)}%`;
    const pairCard = (defAbbr, defNick, defR, defForm3, offAbbr, offNick, offR) => {
      const gap = (defR.def_rating != null && offR.off_rating != null) ? (defR.def_rating - offR.off_rating) : null;
      const edgeTxt = gap == null ? "" : (gap >= 3 ? `${defNick} D +${n1(gap)}` : gap <= -3 ? `${offNick} O +${n1(Math.abs(gap))}` : "Even matchup");
      const edgeCls = gap == null ? "" : (gap >= 3 ? "fav" : gap <= -3 ? "dog" : "even");
      return `<div class="dvo-card">
        <div class="dvo-top">
          <span class="dvo-title"><img src="/img/nfl/${encodeURIComponent(defAbbr)}.png" alt="" width="22" height="22"><b>${esc(defNick)} Defense</b> vs <b>${esc(offNick)} Offense</b></span>
          ${edgeTxt ? `<span class="an-pill ${edgeCls}">${esc(edgeTxt)}</span>` : ""}
        </div>
        <div class="dvo-grid">
          <div><small>Def vs Off Rating</small><b>${n1(defR.def_rating)} vs ${n1(offR.off_rating)}</b></div>
          <div><small>Pts Allowed (Last 3)</small><b>${defForm3 ? `${esc(defForm3.pag)} / g` : "—"}</b></div>
          <div><small>Def Sack vs Taken</small><b>${pct1(defR.def_sack_rate)} vs ${pct1(offR.sack_rate_taken)}</b></div>
          <div><small>Def Yds / Play</small><b>${defR.def_yards_per_play != null ? Number(defR.def_yards_per_play).toFixed(2) : "—"}</b></div>
        </div>
      </div>`;
    };
    return `<div id="defense-vs-offense" style="margin-top:16px">
      <h3 class="km-subh">Defense vs Offense Matchup Strip</h3>
      <div class="dvo-wrap">
        ${pairCard(m.away, A, ar, aForm3, m.home, H, hr)}
        ${pairCard(m.home, H, hr, hForm3, m.away, A, ar)}
      </div>
    </div>`;
  })() : "";

  const formCard=(abbr,nick,rec,form)=>{
    if(!form) return "";
    const mStr=(form.margin>=0?"+":"")+form.margin.toFixed(1);
    const pills=form.games.map(g=>`<span class="rf-pill ${g.res.toLowerCase()}" title="${esc(g.date)} ${g.home?"vs":"@"} ${esc(g.opp)}">${esc(g.res)} ${g.mine}-${g.oppPts} ${g.home?"vs":"@"} ${esc(g.opp)}</span>`).join("");
    return `<div class="rf-box">
      <div class="rf-head">
        <span class="rf-t"><img src="/img/nfl/${encodeURIComponent(abbr)}.png" alt="" width="24" height="24"><b>${esc(nick)}</b>${rec?` <span class="rf-rec">(${esc(rec)})</span>`:""}</span>
        <span class="rf-l5">Last 5: <b>${esc(form.rec)}</b></span>
      </div>
      <div class="rf-pills">${pills}</div>
      <div class="rf-meta"><span><b>${esc(form.ppg)}</b> PPG</span><span><b>${esc(form.pag)}</b> Allowed</span><span>Margin <b>${esc(mStr)}</b></span></div>
    </div>`;
  };
  const convBar = `<div class="km-conv">
    <span><strong>Want the final pre-kickoff QB status &amp; final card?</strong> Free before kickoff, every win and loss graded in public.</span>
    <span class="km-conv-links"><a href="#signup" class="km-conv-btn">Get Free Card &rarr;</a><a href="/membership/#join" class="km-conv-trial">7 days free, then $10/wk &rarr;</a></span>
  </div>`;
  return `
  <section class="an-card" id="key-matchup">
    <div class="an-hdr">
      <div>
        <span class="an-eye">KEY MATCHUP &amp; DEFENSE VS OFFENSE</span>
        <h2 class="an-h">${aQb&&hQb?`${esc(aQb.name)} vs ${esc(hQb.name)}`:`${esc(A)} vs ${esc(H)} Matchup`}</h2>
      </div>
      <span class="an-pill even">SEASON + LAST 3 &amp; 5</span>
    </div>
    <div class="an-body">
      ${(aQb||hQb)?`<div class="km-qb-grid">${qbCard(m.away,A,aRec,aQb,hQb,aProj,aInj)}${qbCard(m.home,H,hRec,hQb,aQb,hProj,hInj)}</div>`:""}
      ${qbCompareHtml}
      ${dvoHtml}
      ${(aForm||hForm)?`<h3 class="km-subh">Recent Form (Last 5 Games)</h3><div class="rf-grid">${formCard(m.away,A,aRec,aForm)}${formCard(m.home,H,hRec,hForm)}</div>`:""}
      ${convBar}
    </div>
  </section>`;
}
const GAME_TRENDS=(()=>{
  try{
    const d=JSON.parse(fs.readFileSync(path.join(ROOT,"data/trends/nfl-game-trends.json"),"utf8"));
    return (d&&d.games)||d||{};
  }catch(e){return {};}
})();
function nextMatchupForTeam(team,afterDate){
  const list=GAMES_LITE.filter(g=>g.type==="REG"&&(g.away===team||g.home===team)&&g.date>afterDate)
    .sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  return list[0]||null;
}
function finalTopBanner(m){
  const F=m.final_report;
  if(!F||F.away_score==null||F.home_score==null) return "";
  const A=TEAMS.nick(m.away), H=TEAMS.nick(m.home), g=m.leo&&m.leo.game;
  const C=g&&g.calls||{};
  const winTeam=F.home_score>F.away_score?m.home:F.away_score>F.home_score?m.away:null;
  const grades=[];
  if(C.ml&&C.ml.call){
    const r=winTeam==null?"P":(winTeam===C.ml.call?"W":"L");
    grades.push(`ML ${nickLabel(m,C.ml.label)}: ${r==="W"?"Won":r==="L"?"Lost":"Push"}`);
  }
  if(C.spread&&C.spread.call){
    const l=C.spread.home_line!=null?+C.spread.home_line:+g.spread_line, mg=F.home_score-F.away_score;
    const r=mg===l?"P":((C.spread.call===m.home)===(mg>l)?"W":"L");
    grades.push(`Spread ${nickLabel(m,C.spread.label)}: ${r==="W"?"Won":r==="L"?"Lost":"Push"}`);
  }
  const gradeTxt=grades.length
    ? grades.join(" · ")
    : (g&&g.pick?`No official game call. Leo had the ${TEAMS.nick(g.pick)} at ${pctSafe(g.prob)}.`:"Final score archived.");
  const nextH=nextMatchupForTeam(m.home,m.date);
  const nextA=nextMatchupForTeam(m.away,m.date);
  const nextLinks=[
    nextA?`<a class="fin-btn" href="${esc(URLS.matchupUrl(nextA.away,nextA.home))}">Next ${esc(A)} game (${esc(TEAMS.nick(nextA.away))} vs ${esc(TEAMS.nick(nextA.home))}) &rarr;</a>`:"",
    nextH&&(!nextA||nextH.game_id!==nextA.game_id)?`<a class="fin-btn" href="${esc(URLS.matchupUrl(nextH.away,nextH.home))}">Next ${esc(H)} game (${esc(TEAMS.nick(nextH.away))} vs ${esc(TEAMS.nick(nextH.home))}) &rarr;</a>`:"",
    `<a class="fin-btn gold" href="/nfl/week/">Current NFL week card &rarr;</a>`
  ].filter(Boolean).join("");
  return `<section class="fin-ban" id="final-top" aria-label="Final game result">
    <div class="fin-row">
      <div>
        <span class="fin-eye">FINAL RESULT &middot; WEEK ${esc(v(m.week,""))}</span>
        <div class="fin-score">${esc(A)} ${F.away_score}, ${esc(H)} ${F.home_score}${F.overtime?" (OT)":""}</div>
        <div class="fin-grade">${esc(gradeTxt)}</div>
      </div>
      <div class="fin-links">${nextLinks}</div>
    </div>
  </section>`;
}
function directAnswerBox(m){
  const g=m.leo&&m.leo.game; if(!g||!g.pick||g.prob==null) return "";
  const A=TEAMS.nick(m.away), H=TEAMS.nick(m.home), P=TEAMS.nick(g.pick), O=g.pick===m.home?A:H;
  const leoPct=pctSafe(g.prob);
  const mktP=g.market_prob!=null&&Number.isFinite(+g.market_prob)?Math.round(+g.market_prob*100):null;
  const mktTxt=mktP!=null?` The market implies ${mktP}% for the ${P}.`:"";
  const C=g.calls||{};
  const offParts=[];
  if(C.ml&&C.ml.call) offParts.push(`Moneyline: ${nickLabel(m,C.ml.label)}`);
  if(C.spread&&C.spread.call) offParts.push(`Spread: ${nickLabel(m,C.spread.label)}`);
  const offTxt=offParts.length?` Official Leo call: ${offParts.join(", ")}.`:" No official game call on this matchup yet.";
  const mg=g.proj_spread!=null&&Number.isFinite(+g.proj_spread)?Math.abs(+g.proj_spread):null;
  const mgTxt=mg!=null&&mg>=0.5?` by ${n1(mg)} points`:"";
  return `<section class="ans-box" id="direct-answer" aria-label="Direct prediction summary">
    <b>Who wins ${esc(A)} vs ${esc(H)}?</b> Leo gives the ${esc(P)} a ${esc(leoPct)} win chance${esc(mgTxt)} against the ${esc(O)} in Week ${esc(v(m.week,""))}.${esc(mktTxt)}${esc(offTxt)}
  </section>`;
}
function topSignupBar(m){
  const A=TEAMS.nick(m.away), H=TEAMS.nick(m.home);
  return `<section class="top-su leo-conv" id="signup" aria-label="Free NFL card sign up">
    <div class="top-su-txt">
      <b>Get Leo&rsquo;s free NFL card before kickoff</b>
      <span>${esc(A)} vs ${esc(H)} final read, official calls &amp; live tracker by email. Free, graded in public.</span>
    </div>
    <form class="lydia-signup-form top-su-form" data-list="free-preview" data-slot="matchup-top" data-thanks="You&rsquo;re on the list. Leo&rsquo;s free NFL card arrives before kickoff.">
      <input type="email" name="email" required placeholder="Enter your email" aria-label="Email address">
      <input type="hidden" name="bot-field">
      <button type="submit">Send Free Card &rarr;</button>
    </form>
  </section>`;
}
function gameTrendsSection(m){
  const list=GAME_TRENDS&&m&&m.game_id?GAME_TRENDS[m.game_id]:null;
  if(!Array.isArray(list)||!list.length) return "";
  const top=list.slice(0,3);
  const A=TEAMS.nick(m.away), H=TEAMS.nick(m.home);
  const rows=top.map(t=>{
    const tmNick=TEAMS.nick(t.team);
    const sp=t.spread!=null?(+t.spread>0?`+${t.spread}`:`${t.spread}`):"";
    const decided=(+t.w||0)+(+t.l||0);
    const smallNote=decided<50?" · Small sample":"";
    const rec=`${t.w}-${t.l}${t.p?`-${t.p}`:""}`;
    return `<article class="tr-item">
      <div class="tr-top">
        <span class="vl-mkt">${esc(tmNick)}${sp?` ${esc(sp)}`:""}</span>
        <span class="tr-pct">${esc(t.pct)}% ATS</span>
      </div>
      <h3 class="tr-title">${esc(t.title)}</h3>
      <div class="tr-rec"><b>${esc(rec)}</b> (${decided} decided games${esc(smallNote)})</div>
      <a class="tr-link" href="${esc(t.url||"/nfl/trends/")}">Explore trend &rarr;</a>
    </article>`;
  }).join("");
  return `<section class="an-card" id="game-trends" aria-label="Historical trends for this game">
    <div class="an-hdr">
      <div>
        <span class="an-eye">LEO TRENDS &middot; ${esc(A.toUpperCase())} AT ${esc(H.toUpperCase())}</span>
        <h2 class="an-h">Trends for this game</h2>
      </div>
      <span class="an-pill even">PAST RESULTS &middot; NOT PREDICTIONS</span>
    </div>
    <div class="an-body">
      <p class="an-purpose"><b>Past results, not predictions:</b> These are the strongest historical ATS library trends that fit this Week ${esc(v(m.week,""))} spot. Leo never uses trends in its model or official calls. <a href="/nfl/trends/">Build your own trend &rarr;</a></p>
      <div class="tr-grid">${rows}</div>
    </div>
  </section>`;
}
function hypeHero(m,SP,canonicalPath){
  const H=SP&&SP.hype; if(!H) return "";
  const g=m.leo&&m.leo.game, A=TEAMS.nick(m.away), Hm=TEAMS.nick(m.home), season=+String(m.date).slice(0,4);
  const ra=recordBefore(m.away,m.date,season), rh=recordBefore(m.home,m.date,season);
  const pa=g&&g.prob!=null?(g.pick===m.away?g.prob:1-g.prob):null;
  const pctH=x=>x==null?"":(Math.abs(x*100-Math.round(x*100))>0.05&&Math.abs(x-0.6)<0.006?`${(x*100).toFixed(1)}%`:pctSafe(x));
  const lineTxt=m.spread_line==null?"":(+m.spread_line===0?"even":(+m.spread_line>0?`${Hm} by ${Math.abs(+m.spread_line)}`:`${A} by ${Math.abs(+m.spread_line)}`));
  const mg=g&&g.exp_margin!=null?+g.exp_margin:null;
  const leoTxt=g?`${TEAMS.nick(g.pick)} ${pctSafe(g.prob)} to win${mg!=null?`, by ${Math.abs(mg).toFixed(1)}`:""}`:"";
  const C=g&&g.calls||{};
  const call=C.spread&&C.spread.call?`Official call: ${TEAMS.nick(C.spread.call)} ${String(C.spread.line||"").replace(/^[A-Z]{2,3}\s*/,"")}`.trim()
    : C.ml&&C.ml.call?`Official call: ${TEAMS.nick(C.ml.call)} to win`:"No official call on this game";
  const F=m.final_report, done=F&&F.away_score!=null;
  const kickIso=SEO.easternToIso(m.date,m.kickoff);
  const mmdd=String(m.date).slice(5,7)+String(m.date).slice(8,10);
  const shareUrl=`https://ndhorizon.com${canonicalPath}?d=${mmdd}`;
  const xHref=`https://x.com/intent/post?text=${encodeURIComponent(H.share||"")}&url=${encodeURIComponent(shareUrl)}`;
  const pStr=pa==null?null:pctH(pa), oneDec=pStr&&pStr.includes(".");
  const pLab=(p,isAway)=>p==null?"":(oneDec?(isAway?pStr:`${(100-pa*100).toFixed(1)}%`):`${isAway?Math.round(pa*100):100-Math.round(pa*100)}%`);
  const side=(t,rec,qb,p,cls)=>`<div class="hy-team ${cls}"><img src="/img/nfl/${encodeURIComponent(t)}.png" alt="${esc(TEAMS.full(t))} logo" width="64" height="64"><b>${esc(TEAMS.nick(t))}</b>${rec?`<span class="hy-rec">${esc(rec)}</span>`:""}${qb?`<span class="hy-qb">${esc(qb)}</span>`:""}${p!=null?`<span class="hy-p">${pLab(p,cls==="a")}</span>`:""}</div>`;
  const stakes=(H.stakes||[]).map(x=>`<li>${esc(x)}</li>`).join("");
  const story=(H.storylines||[]).map((x,i)=>`<li><span class="hy-n">${i+1}</span><div><b>${esc(x.t)}</b><p>${esc(x.s)}</p></div></li>`).join("");
  return `<section class="hype" id="hype">
    <p class="hy-eye">${esc(SP.eyebrow||`Week ${v(m.week,"")} spotlight`)}</p>
    <p class="hy-tag">${esc(H.tagline)}</p>
    <div class="hy-vs">
      ${side(m.away,ra,m.away_qb_name,pa,"a")}
      <div class="hy-mid"><span class="hy-at">at</span>${done?`<span class="hy-final">Final ${F.away_score}-${F.home_score}</span>`:`<span class="hy-when" data-kick="${esc(kickIso)}">${esc(heroWhen(m))}</span>`}</div>
      ${side(m.home,rh,m.home_qb_name,pa!=null?1-pa:null,"h")}
    </div>
    ${pa!=null?`<div class="hy-bar" role="img" aria-label="Leo win chance: ${esc(A)} ${pLab(pa,true)}, ${esc(Hm)} ${pLab(1-pa,false)}"><span style="width:${(pa*100).toFixed(1)}%"></span></div>`:""}
    <div class="hy-read"><div><small>Leo</small><b>${esc(leoTxt)}</b></div><div><small>The line</small><b>${esc(lineTxt||"not posted")}</b></div><div class="hy-call${C.spread&&C.spread.call||C.ml&&C.ml.call?" on":""}"><small>Call</small><b>${esc(call)}</b></div></div>
    ${stakes?`<h2 class="hy-h">What's at stake</h2><ul class="hy-stakes">${stakes}</ul>`:""}
    ${story?`<h2 class="hy-h">Three storylines</h2><ol class="hy-story">${story}</ol>`:""}
    <div class="hy-cta"><a class="hy-x" href="${esc(xHref)}" target="_blank" rel="noopener">Share on X</a><a class="hy-free" href="#free-card">Get Leo's final read free</a></div>
  </section>
  <script>(function(){var e=document.querySelector('.hy-when[data-kick]');if(!e)return;var k=Date.parse(e.getAttribute('data-kick'));if(!k)return;function t(){var d=k-Date.now();if(d<=0){e.textContent='Live now';return;}var h=Math.floor(d/36e5),m=Math.floor(d%36e5/6e4);e.textContent='Kickoff in '+(h>=24?Math.floor(h/24)+'d '+(h%24)+'h':h+'h '+m+'m');}t();setInterval(t,6e4);})();</script>`;
}
function spotlightSection(m){
  const sp=SPOTLIGHTS&&m&&m.game_id?SPOTLIGHTS[m.game_id]:null;
  if(!sp) return "";
  const pills=(sp.kicker_pills||[]).map(t=>`<span class="sp-pill">${esc(t)}</span>`).join("");
  const secs=(sp.sections||[]).map(s=>`<div class="sp-sec"><h3>${esc(s.heading)}</h3><p>${esc(s.body)}</p></div>`).join("");
  const weekPrefix=`${String(m.date||"").slice(0,4)}_${m.week}_`;
  const others=Object.entries(SPOTLIGHTS).filter(([id])=>id!==m.game_id && id.startsWith(weekPrefix)).map(([id,o])=>{
    const parts=id.split("_"), a=parts[2], h=parts[3];
    if(!a||!h) return "";
    const href=URLS.matchupUrl(a,h);
    return `<a class="sp-other" href="${esc(href)}"><b>${esc(TEAMS.nick(a))} vs ${esc(TEAMS.nick(h))}</b><span>${esc(o.share_kicker||o.h1_sub||"")} &rarr;</span></a>`;
  }).filter(Boolean).join("");
  return `<section class="sp-card" id="spotlight">
    <p class="sp-eye">${esc(sp.eyebrow||"Marquee Matchup Breakdown")}</p>
    <h2 class="sp-h">${esc(sp.headline)}</h2>
    ${pills?`<div class="sp-pills">${pills}</div>`:""}
    <div class="sp-body">${secs}</div>
    ${others?`<div class="sp-more"><span class="sp-mlab">More Week ${v(m.week,"")} Marquee Breakdowns</span><div class="sp-mgrid">${others}</div></div>`:""}
  </section>`;
}
function refBannerHtml(m, C){
  const r = m.referee;
  if(!r || !r.name) return "";
  const s = r.since_2023 || null;
  const slug = String(r.name).toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
  const rec = s && s.n ? `${s.home_ats} home ATS (${(s.home_ats_pct*100).toFixed(1)}% across ${s.n} games since 2023)` : "";
  const detail = "Reference split only (not used as a call filter).";
  return `<div class="lx-ref neutral"><div><span class="lx-ref-tag">&#x1F993; REFEREE CREW</span><strong>${esc(r.name)}</strong>${rec ? ` &middot; ${esc(rec)}` : ""}<div style="margin-top:3px;opacity:.92">${esc(detail)}</div></div><a href="/nfl/referees/${esc(slug)}/">Crew splits &rarr;</a></div>`;
}
function pickBox(m){
  const g=m.leo&&m.leo.game; if(!g) return "";
  const C=g.calls, F=m.final_report, A=TEAMS.nick(m.away), H=TEAMS.nick(m.home), P=TEAMS.nick(g.pick);
  const done=F&&F.away_score!=null;
  const res=(key,c)=>{
    if(!c||!c.call||!done) return "";
    const hs=F.home_score, as=F.away_score;
    if(key==="ml") return hs===as?"P":((hs>as?m.home:m.away)===c.call?"W":"L");
    const l=c.home_line!=null?+c.home_line:+g.spread_line,mg=hs-as; return mg===l?"P":((c.call===m.home)===(mg>l)?"W":"L");
  };
  const tdCalls=officialTdCallsForGame(m);
  const recCalls=officialRecCallsForGame(m);
  const jfCalls=officialJuiceFadeForGame(m);
  const anyCall=(C&&((C.ml&&C.ml.call)||(C.spread&&C.spread.call)))||tdCalls.length>0||recCalls.length>0||jfCalls.length>0;
  const rawSpread=g.proj_spread!=null&&Number.isFinite(+g.proj_spread)?+g.proj_spread:null;
  const absSpread=rawSpread!=null?Math.abs(rawSpread):null;
  const marginTeam=rawSpread==null||absSpread<0.5?null:(rawSpread>0?m.home:m.away);
  const margin=absSpread!=null&&absSpread>=0.5?n1(absSpread):null;
  const marginAgrees=marginTeam!=null&&marginTeam===g.pick;
  const marginNote=marginAgrees&&margin?`by about ${margin} points`
    :marginTeam&&margin?`spread model: ${TEAMS.nick(marginTeam)} by ${margin}`
    :rawSpread!=null&&absSpread<0.5?"projected even":"";
  const hasSideCall=C&&((C.ml&&C.ml.call)||(C.spread&&C.spread.call));
  const pTxt=pctSafe(g.prob);
  let headline, sub;
  if(done){
    const W=F.home_score>F.away_score?m.home:F.away_score>F.home_score?m.away:null;
    headline=`Final: ${A} ${F.away_score}, ${H} ${F.home_score}`;
    sub=`Leo had the ${P} at ${pTxt}${W?(W===g.pick?": right winner.":": wrong winner."):"."}`;
  } else if(hasSideCall){
    headline=`Leo likes the ${P}`;
    sub=`${pTxt} to win${marginAgrees&&margin?`, by about ${margin} points`:""}.${m.leo.early?" Early read; it updates until kickoff.":""}`;
  } else if(tdCalls.length || recCalls.length || jfCalls.length){
    const parts=[];
    if(tdCalls.length) parts.push(`TD: ${tdCalls.map(c=>c.player).join(", ")}`);
    if(recCalls.length) parts.push(`Rec Yds: ${recCalls.map(c=>`${c.player} ${c.side==="over"?"Over":"Under"} ${c.line}`).join(", ")}`);
    headline=`Leo's NFL Leans: ${parts.join(" · ")}`;
    sub=`Leo has the ${P} at ${pTxt} to win.${m.leo.early?" Early read; leans finalize at kickoff.":""}`;
  } else {
    headline=`No call: Leo has the ${P} at ${pTxt}`;
    sub=`Not far enough from the line for a call.${m.leo.early?" Early read; it updates until kickoff.":""}`;
  }
  const chip=(label,c,key)=>!c?null:{label,value:c.call?nickLabel(m,c.label):"No call",note:c.call?(c.manual?"added by hand by Lynold":""):"",on:!!c.call,result:res(key,c)};
  const injStatusOf = name => {
    const I = m.injuries; if (!I || !name) return "";
    const nk = normTdName(name);
    for (const side of [I.away, I.home]) {
      if (!side) continue;
      const list = side.final ? (side.listed || []) : (side.practice || []);
      const hit = list.find(x => normTdName(x.player) === nk);
      if (hit) {
        const st = hit.status || (hit.practice && /did not|limited/i.test(hit.practice) ? hit.practice : "");
        if (st && /^(Out|Doubtful|Questionable|Did Not Participate|Limited)/i.test(st)) {
          return hit.injury ? `${st} (${hit.injury})` : st;
        }
      }
    }
    return "";
  };
  const tdChips=tdCalls.map(c=>{
    const injTag = injStatusOf(c.player);
    return {
      label:c.frozen?"Leo's TD Lean":"Leo's TD Lean (Early)",
      value:c.player,
      note:[pct(c.chance),c.price!=null?TD_CALLS.fmtPrice(c.price):(c.frozen?null:"Leo's top 3 · final at kickoff"),injTag||null].filter(Boolean).join(" · "),
      on:true,
      result:c.result==="W"?"W":c.result==="L"?"L":"",
      liveAttr:`data-nfl-td-live="${esc(`${m.game_id}|${normTdName(c.player)}`)}"`
    };
  });
  const recChips=recCalls.map(c=>{
    const injTag = injStatusOf(c.player);
    return {
      label:c.frozen?`Leo's WR Rec Lean (${c.depth})`:`Leo's WR Rec Lean (${c.depth}, Early)`,
      value:`${c.player} ${c.side==="over"?"Over":"Under"} ${c.line}`,
      note:[`Leo ${c.projection} yds`,c.price!=null?REC_CALLS.fmtPrice(c.price):null,injTag||null].filter(Boolean).join(" · "),
      on:true,
      result:c.result==="W"?"W":c.result==="L"?"L":c.result==="P"?"P":"",
      liveAttr:`data-nfl-rec-live="${esc(`${m.game_id}|${normTdName(c.player)}`)}"`
    };
  });
  const jfChips=[];
  const lineChip=(()=>{
    const sp=m.spread_line!=null&&Number.isFinite(+m.spread_line)?+m.spread_line:(g&&g.spread_line!=null&&Number.isFinite(+g.spread_line)?+g.spread_line:null);
    const aMl=m.away_moneyline!=null&&Number.isFinite(+m.away_moneyline)?+m.away_moneyline:null;
    const hMl=m.home_moneyline!=null&&Number.isFinite(+m.home_moneyline)?+m.home_moneyline:null;
    if(sp==null&&aMl==null&&hMl==null) return null;
    const fAm=v=>(v>0?"+":"")+Math.round(v);
    const spT=sp==null?"Market line":(sp===0?"Even":`${TEAMS.nick(sp>0?m.home:m.away)} -${Math.abs(sp)}`);
    let mlN="";
    if(aMl!=null&&hMl!=null){
      const hf=hMl<aMl;
      mlN=`${hf?m.home:m.away} ${fAm(hf?hMl:aMl)} · ${hf?m.away:m.home} ${fAm(hf?aMl:hMl)}`;
    }
    return {label:"The Line",value:spT,note:mlN,on:false};
  })();
  const upNfl=CALLS&&CALLS.upsetPlay?CALLS.upsetPlay({
    ...g,
    home:m.home, away:m.away, model_prob:g.prob,
    spread_line:m.spread_line!=null?m.spread_line:g.spread_line,
    home_moneyline:m.home_moneyline!=null?m.home_moneyline:g.home_moneyline,
    away_moneyline:m.away_moneyline!=null?m.away_moneyline:g.away_moneyline
  }):null;
  const upsetChip=upNfl?{
    label:"Market Split (Info Only)",
    value:`Leo favors underdog ${TEAMS.nick(upNfl.team)} (${Math.round(upNfl.prob*100)}%)`,
    note:upNfl.spread!=null&&upNfl.spread>0?`Market +${upNfl.spread}${upNfl.ml!=null?` / ML ${upNfl.ml>0?"+":""}${upNfl.ml}`:""} · Not an official call`:`Not an official call`,
    on:false,
    fade:true
  }:null;
  const chips=[{label:"Leo win chance",value:`${P} ${pTxt}`,note:marginNote,on:false},lineChip,chip("Moneyline",C&&C.ml,"ml"),chip("Spread",C&&C.spread,"spread"),upsetChip,...tdChips,...recChips,...jfChips].filter(Boolean);
  const stk=EX.statToKnow(m), bullets=[...reasonLines(m), lineVsLeo(m), /^Leo rates/.test(stk)?"":stk];
  if(C&&C.spread&&C.spread.manual) bullets.push(`The ${nickLabel(m,C.spread.label)} call was added by hand by Lynold before kickoff. Leo's own rule made no spread call here (${C.spread.leo_pass||"too close to the line"}). It is graded with Leo's spread calls.`);   // the rating line would repeat the first reason
  const xSvg='<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';
  const shareBtn=`<button type="button" class="card-share-btn" onclick="window.__leoShareMatchup && window.__leoShareMatchup()" aria-label="Share ${esc(A)} vs ${esc(H)} card on X">${xSvg}<span>Share on X</span></button>`;
  const hasLiveProps = tdCalls.length > 0 || recCalls.length > 0 || jfCalls.length > 0;
  return SEO.analysisBox({ eyebrow:`Leo's analysis · ${A} vs ${H}`, headline, sub,
    banner: refBannerHtml(m, C),
    liveBarId: hasLiveProps ? "nfl-game-live-bar" : "",
    chips, bullets,
    foot: `<a href="/nfl/results/">Graded NFL record &rarr;</a>${shareBtn}` });
}
/* The panel's reasons in numbers people know, paired with Leo's actual takeaway
   (Lynold, 2026-11-25 & 2026-12-04: "what is Leo's take from this? ... currently
   we just list facts and not analysis"). Computes Leo's implied team total from
   proj_total & proj_spread and compares it against the team's season pace & SD. */
const n1=x=>{const r=Math.round(x*10)/10;return Number.isInteger(r)?String(r):r.toFixed(1);};
function impliedTeamPts(m, off, so, sd){
  const g=m.leo&&m.leo.game;
  const tot=g&&g.proj_total!=null&&Number.isFinite(+g.proj_total)?+g.proj_total:null;
  const sp=g&&g.proj_spread!=null&&Number.isFinite(+g.proj_spread)?+g.proj_spread:0;
  if(tot!=null){
    const raw=off===m.home?(tot+sp)/2:(tot-sp)/2;
    return Math.round(raw*10)/10;
  }
  if(so&&sd&&so.pf!=null&&sd.pa!=null) return Math.round(((so.pf+sd.pa)/2)*10)/10;
  return null;
}
function unitLine(m, off){
  const def=off===m.home?m.away:m.home, O=TEAMS.nick(off), D=TEAMS.nick(def);
  const so=EX.scoring(off,m.date), sd=EX.scoring(def,m.date);
  const side=t=>m.sides[t===m.home?"home":"away"], ot=side(off).team_offense&&side(off).team_offense.this_season, dt=side(def).team_defense&&side(def).team_defense.this_season;
  const yo=ot&&ot.pass_ypg!=null?Math.round(ot.pass_ypg+ot.rush_ypg):null, yd=dt&&dt.pass_ypg!=null?Math.round(dt.pass_ypg+dt.rush_ypg):null;
  if(!so||!sd) return "";
  const base=`the ${O} average ${n1(so.pf)} points${yo?` (${yo} yds/g)`:""} against a ${D} defense allowing ${n1(sd.pa)}${yd?` (${yd} yds/g)`:""}`;
  const imp=impliedTeamPts(m, off, so, sd);
  if(imp==null) return base;
  const diff=Math.round((imp-so.pf)*10)/10;
  const band=Math.max(2.5, Math.min(5.0, (so.pf_sd||6)*0.45));
  if(diff <= -band){
    return `${base}, so Leo expects the ${O} on the lower end of their scoring range, around ${n1(imp)} points (${n1(Math.abs(diff))} below their season pace)`;
  }
  if(diff >= band){
    return `${base}, so Leo expects the ${O} above their usual scoring pace, around ${n1(imp)} points (+${n1(diff)} over their season average)`;
  }
  return `${base}, putting Leo's projection for the ${O} right near their season pace at around ${n1(imp)} points`;
}
function reasonLines(m){
  const g=m.leo.game, K=COPY.driverKind(m), fav=g.pick, other=fav===m.home?m.away:m.home, P=pctSafe(g.prob);
  const cap=t=>t?t[0].toUpperCase()+t.slice(1)+".":"";
  if(!K) return [cap(unitLine(m,fav)), cap(unitLine(m,other))];
  const T=TEAMS.nick(K.team), lead=K.team===fav?`Biggest reason for Leo's ${P}:`:`What keeps it close:`;
  const R=m.ratings&&m.ratings.this_season, rt=(t,key)=>R&&R[t===m.home?"home":"away"]&&R[t===m.home?"home":"away"][key]!=null?Math.round(R[t===m.home?"home":"away"][key]):null;
  const opp=K.team===m.home?m.away:m.home, ON=TEAMS.nick(opp);
  if(K.k==="off_diff"){ const a=rt(K.team,"off_rating"), b=rt(opp,"def_rating");
    return [`${lead} the ${T} offense${a!=null&&b!=null?`, rated ${a} out of 100 in Leo's model against a ${ON} defense at ${b}`:""}. ${cap(unitLine(m,K.team))}`, `On the other side, ${unitLine(m,opp)}.`]; }
  if(K.k==="def_diff"){ const a=rt(K.team,"def_rating"), b=rt(opp,"off_rating");
    return [`${lead} the ${T} defense${a!=null&&b!=null?`, rated ${a} out of 100 in Leo's model against a ${ON} offense at ${b}`:""}. ${cap(unitLine(m,opp))}`, `On the other side, ${unitLine(m,K.team)}.`]; }
  if(K.k==="qb_diff"){
    const q=t=>{const sd=m.sides[t===m.home?"home":"away"], Q=sd.this_season&&sd.this_season.qb, nm=t===m.home?m.home_qb_name:m.away_qb_name;
      return Q&&Q.name===nm&&Q.pass_yds!=null?`${nm}: ${Q.pass_yds.toLocaleString("en-US")} yards, ${Q.pass_td} ${Q.pass_td===1?"touchdown":"touchdowns"} and ${Q.ints} ${Q.ints===1?"interception":"interceptions"} in ${Q.games} games`:nm?`${nm}: no full season line yet`:"";};
    return [`${lead} the quarterbacks. ${q(K.team)}. ${q(K.team===m.home?m.away:m.home)}.`, cap(unitLine(m,fav))];
  }
  return [`The teams rate close, so home field ${K.team===fav?`tips it to the ${T}`:`helps the ${T}`}.`, cap(unitLine(m,fav))];
}
function lineVsLeo(m){
  const g=m.leo.game; if(g.proj_spread==null||m.spread_line==null||m.spread_line==="") return "";
  const raw=+g.proj_spread, abs=Math.abs(raw), sl=+m.spread_line, x=n1(Math.abs(sl));
  const M=TEAMS.nick(sl>0?m.home:m.away);
  const gap=Math.abs(raw-sl);
  const C=g.calls&&g.calls.spread;
  const callLine=C&&C.lineValue!=null?+C.lineValue:sl;
  const coversNow=C&&C.call?(C.call===m.home?raw>=callLine:raw<=callLine):false;
  const curRead=abs<0.5?"even":`${TEAMS.nick(raw>0?m.home:m.away)} by ${n1(abs)}`;
  const take = C&&C.call
    ? (!coversNow
        ? ` Leo's Tuesday spread call on ${nickLabel(m,C.label)} remains active, with the updated read at ${curRead}.`
        : C.locked
          ? ` Leo's Tuesday spread call on ${nickLabel(m,C.label)} remains active (${n1(gap)} pts from the current line).`
          : ` Official Spread Call: ${nickLabel(m,C.label)} (${n1(gap)} pts from the market line).`)
    : gap>=4.5
      ? ` That ${n1(gap)}-point gap is wide enough that Leo passes on the spread. Large disagreements often mean the market is pricing late injury or situational news outside season stats.`
      : gap<=1.5
        ? ` Leo and the market see this matchup nearly the same way, leaving little spread value.`
        : ` That ${n1(gap)}-point difference is not wide enough for an NFL spread call.`;
  if(abs<0.5){
    return sl===0?"Leo's spread model projects this game even, matching the market line and leaving no spread edge."
      :`Leo's spread model projects this game even, while the market line favors the ${M} by ${x}.${take}`;
  }
  const Lcode=raw>0?m.home:m.away, L=TEAMS.nick(Lcode), lm=n1(abs);
  const split=g.pick&&Lcode!==g.pick;
  const leoLead=split
    ?`Leo's spread model leans ${L} by ${lm} (while the win-chance model edges the ${TEAMS.nick(g.pick)}).`
    :`Leo expects the ${L} to win by ${lm}.`;
  if(sl===0) return `${leoLead} The betting line calls it even.${take}`;
  return M===L?`${leoLead} The betting line has them favored by ${x}.${take}`
    :`${leoLead} The betting line makes the ${M} ${x} point favorites.${take}`;
}

const nickLabel=(m,t)=>String(t||"").replace(new RegExp(`\\b(${m.away}|${m.home})\\b`,"g"),a=>TEAMS.nick(a));


// Shared game card (handoffs/2026-12-18-game-card-prototype.md): one layout across pages, scoreboards, previews and emails.
const GC=require("./lib/game-card");
function sharedGameCard(m){
  try{
    const g=m.leo&&m.leo.game; if(!g) return "";
    let C=null; try{ C = m.date>=CALLS.RULES.FROM ? CALLS.current(g.calls||CALLS.calls({...g,away:m.away,home:m.home,model_prob:g.prob}),g) : null; }catch(e){ C=g.calls||null; }
    return `<div style="margin:14px 0">${GC.renderCard(GC.fromNflMatchup(m,{calls:C}),{showLink:false})}</div>`;
  }catch(e){ console.log("  shared card skipped on "+m.game_id+": "+e.message); return ""; }
}
function page(m, opts = {}){
  const evergreen = !!opts.evergreen;
  const canonicalPath = opts.canonicalPath || URLS.matchupUrl(m.away, m.home);
  const pageUrl = evergreen ? canonicalPath : m.url;
  // Option A clean consolidation: never combine noindex + cross-URL canonical on active games.
  // Dated pages carry rel="canonical" -> /nfl/matchups/<pair>/ and are excluded from sitemap.xml
  // automatically by sitemap.js; markStaleGames() archives them with noindex,follow 7 days post-kickoff.
  const noindex = !!opts.noindex;
  const A=m.sides.away, H=m.sides.home;
  const cur=(m.ratings&&m.ratings.this_season)||null;
  const pri=(m.ratings&&m.ratings.last_season)||null;
  // Nicknames in the title: people search "Bears vs Packers prediction".
  // SEO-14 + Option A: evergreen matchup URLs target prediction, odds, player props & touchdown scorers.
  const SP=SPOTLIGHTS&&m&&m.game_id?SPOTLIGHTS[m.game_id]:null;
  const qbSub=(m.away_qb_name&&m.home_qb_name)?`${m.away_qb_name} vs. ${m.home_qb_name}`:"";
  const OCC=SEO.occasion("NFL",m.date,m.kickoff);   // "Thanksgiving", "Monday Night Football" (competitor review, 2026-11-25)
  const title=(SP&&SP.seo_title)
    ? `${SP.seo_title} | Leo`
    : `${TEAMS.nick(m.away)} vs ${TEAMS.nick(m.home)} Prediction, Odds, Props & Touchdown Scorers${OCC?": "+OCC+",":","} Week ${v(m.week,"")} ${m.date.slice(0,4)} | Leo by ND Horizon`;
  const G0=m.leo&&m.leo.game;
  const desc=(SP&&SP.seo_desc)
    ? SP.seo_desc
    : G0&&G0.pick&&G0.prob!=null
      ? `Leo gives the ${TEAMS.nick(G0.pick)} a ${pctSafe(G0.prob)} chance against the ${TEAMS.nick(G0.pick===m.home?m.away:m.home)} (${niceDate(m.date)})${qbSub?`: ${qbSub}`:""}. Projected total${G0.proj_total!=null?" "+G0.proj_total:""}, player props, anytime TD scorers and injury report, graded after the game.`
      : `Leo's prediction for the ${TEAMS.full(m.away)} at the ${TEAMS.full(m.home)}, ${niceDate(m.date)}${qbSub?` (${qbSub})`:""}: win probability, projected total, player props, anytime touchdown scorers and injury report, graded after the game.`;
  const shareFile=m.game_id?`img/share/game-nfl-${m.game_id}.jpg`:"";
  const hasShare=shareFile&&fs.existsSync(path.join(ROOT,shareFile));
  const ogImg=hasShare?`https://ndhorizon.com/${shareFile}?v=${String(m.date||"").replace(/-/g,"")}`:"https://ndhorizon.com/img/leo-card.png";
  const _faqSeen=new Set();
  const allFaq=[...(EX.faqItems(m,topScorers)||[]), ...((SP&&SP.extra_faq)||[])].filter(it=>{const k=String(it&&it.q||"").toLowerCase().trim();if(!k||_faqSeen.has(k))return false;_faqSeen.add(k);return true;});
  const spread = m.spread_line==null?"—":(m.spread_line>0?`${m.home} -${m.spread_line}`:(m.spread_line<0?`${m.away} -${Math.abs(m.spread_line)}`:"Even"));
  const cmp=(label,a,h,fmt=x=>v(x))=>{
    const lead = (a==null||h==null||a===h) ? "" : (Number(a)>Number(h) ? "a" : "h");
    return `<tr><td class="${lead==="a"?"lead":""}">${fmt(a)}</td><th>${esc(label)}</th><td class="${lead==="h"?"lead":""}">${fmt(h)}</td></tr>`;
  };

  const ao=A.team_offense, ho=H.team_offense, ad=A.team_defense, hd=H.team_defense;
  return `<!DOCTYPE html>
<html lang="en">
<head>
${require("./lib/ga").GA_HEAD}
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="https://ndhorizon.com${canonicalPath}">${noindex ? '\n<meta name="robots" content="noindex, follow">' : ""}
<meta property="og:type" content="article">
<meta property="og:site_name" content="New Dawn Horizon">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="https://ndhorizon.com${canonicalPath}">
<meta property="og:image" content="${esc(ogImg)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(ogImg)}">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<link rel="stylesheet" href="/css/matchup-upgrade.css?v=20261222">
<link rel="stylesheet" href="/css/scoreboard.css">
<link rel="stylesheet" href="/css/live-props.css">
<link rel="stylesheet" href="/css/game-card.css">
<style>
.mh{display:flex;align-items:center;justify-content:center;gap:24px;flex-wrap:wrap;margin:6px 0 4px}
.mh .t{display:flex;flex-direction:column;align-items:center;gap:6px;min-width:110px}
.mh .t img{width:66px;height:66px;object-fit:contain}
.mh .t b{font-size:1.02rem}
.mh .at{color:var(--text-dim);font-weight:700;font-size:.82rem;text-transform:uppercase;letter-spacing:.1em}
.mkt{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:18px 0}
.mkt .box{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:13px 15px;box-shadow:var(--shadow-sm);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.mkt .lbl{display:block;color:var(--text-dim);font-size:.66rem;font-weight:800;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px}
.mkt .val{font-size:1.28rem;font-weight:800;display:block}
.mkt .sub{color:var(--text-dim);font-size:.75rem}
h2.sec{font-size:1.32rem;margin:34px 0 4px}
p.sub{color:var(--text-dim);font-size:.88rem;margin:0 0 14px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.statcard{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;overflow:hidden;box-shadow:var(--shadow-sm)}
.sc-head{display:flex;align-items:center;gap:10px;padding:11px 15px;background:var(--bg-elev);border-bottom:1px solid var(--border)}
.sc-head img{width:30px;height:30px;object-fit:contain}
.sc-season{margin-left:auto;font-size:.66rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--text-dim);background:var(--bg-card);border:1px solid var(--border);padding:3px 9px;border-radius:999px}
.sc-body{padding:12px 15px}
.sc-body h4{margin:12px 0 6px;font-size:.72rem;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:var(--text-dim);font-family:"Onest",sans-serif}
.sc-body h4:first-child{margin-top:0}
.tw{overflow-x:auto}
.sc-body table{width:100%;border-collapse:collapse;font-size:.83rem}
.sc-body th,.sc-body td{padding:6px 7px;text-align:right;white-space:nowrap}
.sc-body thead th{color:var(--text-dim);font-size:.6rem;font-weight:800;text-transform:uppercase;letter-spacing:.04em;border-bottom:1px solid var(--border)}
.sc-body td.pl,.sc-body thead th:first-child{text-align:left}
.sc-body tbody tr+tr td{border-top:1px solid var(--border)}
.rl{font-size:.6rem;font-weight:800;color:var(--text-dim);background:var(--bg-elev);padding:1px 6px;border-radius:999px;margin-left:4px}
.none{color:var(--text-dim);font-style:italic;text-align:center!important}
.vs{width:100%;border-collapse:collapse;background:var(--bg-card);border:1px solid var(--border);border-radius:16px;overflow:hidden;box-shadow:var(--shadow-sm)}
.vs td,.vs th{padding:9px 14px;font-size:.9rem}
.vs td{text-align:center;font-weight:700;width:34%}
.vs th{text-align:center;color:var(--text-dim);font-size:.66rem;font-weight:800;text-transform:uppercase;letter-spacing:.06em;background:var(--bg-elev)}
.vs tr+tr td,.vs tr+tr th{border-top:1px solid var(--border)}
.tdgrid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.tdcard{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;overflow:hidden;box-shadow:var(--shadow-sm)}
.td-head{display:flex;align-items:center;gap:10px;padding:11px 15px;background:var(--bg-elev);border-bottom:1px solid var(--border)}
.td-head img{width:28px;height:28px;object-fit:contain}
.tdlist{list-style:none;margin:0;padding:6px 0}
.tdlist li{display:grid;grid-template-columns:1fr auto auto;grid-template-areas:"n p c" "d d c";gap:2px 10px;padding:10px 15px;align-items:center}
.tdlist li+li{border-top:1px solid var(--border)}
.tdn{grid-area:n;font-weight:700}
.tdp{grid-area:p;font-size:.64rem;font-weight:800;color:var(--text-dim);background:var(--bg-elev);padding:2px 7px;border-radius:999px}
.tdc{grid-area:c;font-size:1.5rem;font-weight:800;color:var(--accent2)}
.tdd{grid-area:d;color:var(--text-dim);font-size:.74rem}
.note{margin-top:8px}
.injsum{margin:0;padding:9px 15px 0;color:var(--text-dim);font-size:.78rem;font-weight:700}
.injlist{list-style:none;margin:0;padding:6px 0}
.injlist li{display:grid;grid-template-columns:auto 1fr auto;grid-template-areas:"s n p" "s i i";gap:2px 10px;padding:9px 15px;align-items:center}
.injlist li+li{border-top:1px solid var(--border)}
.ijn{grid-area:n;font-weight:700}.injlist .tdp{grid-area:p}
.iji{grid-area:i;color:var(--text-dim);font-size:.74rem}
.ijs{grid-area:s;align-self:center;min-width:92px;text-align:center;font-size:.62rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;padding:3px 8px;border-radius:999px;background:var(--bg-elev);color:var(--text-dim)}
.ijs.out{background:rgba(166,58,46,.13);color:var(--danger)}
.ijs.dbt{background:rgba(196,120,30,.16);color:var(--warn,#b0651a)}
.ijs.q{background:var(--bg-elev);color:var(--text)}
.rcard{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;overflow:hidden;box-shadow:var(--shadow-sm)}
.rhead{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 16px;background:var(--bg-elev);border-bottom:1px solid var(--border)}
.rt{display:flex;align-items:center;gap:9px;font-size:.98rem}
.rt img{width:30px;height:30px;object-fit:contain}
.rmid{font-size:.64rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--text-dim)}
.rbody{padding:6px 16px 14px}
.rrow{display:grid;grid-template-columns:48px 1fr 48px;grid-template-areas:"a l h" "b b b";gap:2px 10px;align-items:center;padding:11px 0}
.rrow+.rrow{border-top:1px solid var(--border)}
.rv{font-size:1.32rem;font-weight:800;color:var(--text-dim)}
.rv.rva{grid-area:a;text-align:left}
.rv.rvh{grid-area:h;text-align:right}
.rv.lead{color:var(--accent2)}
.rlab{grid-area:l;text-align:center;font-weight:700;font-size:.85rem;line-height:1.3}
.rlab em{display:block;font-style:normal;font-weight:500;font-size:.68rem;color:var(--text-dim)}
.rbar{grid-area:b;display:flex;height:6px;border-radius:999px;overflow:hidden;background:var(--bg-elev);margin-top:5px}
.rbar i{display:block;height:100%}
.rbar .ra{background:var(--accent2);margin-right:auto}
.rbar .rh{background:var(--accent)}
.bxgrid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:10px 0 6px}
@media(max-width:760px){.bxgrid{grid-template-columns:1fr}}
.bxcard{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;overflow:hidden}
table.bx{width:100%;border-collapse:collapse;font-size:.85rem}
table.bx td{padding:7px 10px;border-bottom:1px solid var(--border);text-align:center;white-space:nowrap;font-variant-numeric:tabular-nums}
table.bx td.bxp{text-align:left;white-space:normal}
table.bx tr:last-child td{border-bottom:0}
.tdprops .tdc{color:var(--accent2);font-weight:800}
.td-hit{color:var(--good);font-weight:800}
.td-miss{color:var(--text-dim)}
.td-off-pill{display:inline-block;padding:2px 7px;border-radius:999px;font-size:.66rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;background:#FBF5E4;color:#8A6816;border:1px solid #E7D8AC;white-space:nowrap}
.rprior{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:10px;padding:9px 16px;border-top:1px solid var(--border);background:var(--bg-elev);font-size:.76rem;color:var(--text-dim)}
.rprior .rpv{text-align:left}
.rprior .rpv.rr{text-align:right}
.rprior .rpl{text-align:center}
@media(max-width:560px){.rprior{grid-template-columns:1fr;gap:3px;text-align:center}
  .rprior .rpv,.rprior .rpv.rr,.rprior .rpl{text-align:center}.rprior .rpl{order:-1}}
.rpl{font-weight:800;text-transform:uppercase;letter-spacing:.07em;font-size:.62rem}
.rr{justify-content:flex-end;text-align:right}
.vs td.lead{color:var(--accent2);font-weight:800}
/* Column heads repeat at every band and carry the logo, so a number is never
   ambiguous about which team it belongs to. */
.vs tr.vshead th{position:sticky;top:0;z-index:2;background:var(--bg-elev)}
.vst{display:inline-flex;align-items:center;gap:7px;font-size:.78rem;font-weight:800;color:var(--text);letter-spacing:.02em;text-transform:none}
.vst img{width:22px;height:22px;object-fit:contain}
.vst.vsr{flex-direction:row}
.vs .vsband{color:var(--text-dim)}
/* Player tables: centre everything except the name column. */
.sc-body table{text-align:center}
.sc-body th,.sc-body td{text-align:center}
.sc-body td.pl,.sc-body thead th:first-child{text-align:left}
.sc-body h4{display:flex;align-items:center;gap:10px}
.qbr{margin-left:auto;display:inline-flex;align-items:center;gap:6px;background:var(--bg-elev);border:1px solid var(--border);border-radius:999px;padding:3px 10px}
.qbr em{font-style:normal;font-size:.58rem;font-weight:800;letter-spacing:.07em;color:var(--text-dim)}
.qbr b{font-size:.92rem;font-weight:800;color:var(--accent2);letter-spacing:0}
@media(max-width:820px){.grid2,.tdgrid{grid-template-columns:1fr}}
/* pre-game read + final report */
.leo-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin:6px 0 12px}
.leo-grid .box{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:11px 13px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:2px}
.leo-grid .lbl{font-size:.64rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--text-dim)}
.leo-grid .val{font-size:1.15rem;font-weight:800;font-variant-numeric:tabular-nums}
.leo-grid .lbl2{font-size:.74rem;color:var(--text-dim)}
.leo-grid.calls .box.call{border-color:rgba(47,110,74,.45);background:rgba(47,110,74,.06)}
.leo-grid.calls .box.pass .val{color:var(--text-dim)}
.fx.models td:first-child{white-space:normal}
.fx.models tr.lead td{font-weight:700}
.fx.models tr.ens td{background:rgba(47,110,74,.06)}
.mnote{font-size:.78rem;margin-top:4px}
.sec3{font-size:.9rem;margin:16px 0 6px}
.fxw{overflow-x:auto;-webkit-overflow-scrolling:touch;margin-bottom:4px}
.fx{width:100%;border-collapse:collapse;font-size:.84rem;font-variant-numeric:tabular-nums;background:transparent}
.fx th{font-size:.62rem;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:var(--text-dim);text-align:right;padding:6px 8px;border-bottom:1.5px solid var(--border);white-space:nowrap}
.fx td{text-align:right;padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap}
.fx th:first-child,.fx td:first-child{text-align:left;padding-left:0}
.fx .mut,.mut{color:var(--text-dim);font-weight:500;font-size:.78em;text-transform:none;letter-spacing:0}
.fx td.why{text-align:left;white-space:normal;min-width:190px;color:var(--text-dim)}
.fx .fxsplit{white-space:nowrap}.fx .fxr{color:#4A6478;font-weight:700;font-size:inherit}.fx .fxv{color:#8A6D3B;font-weight:700;font-size:inherit}
.vd{font-size:.62rem;font-weight:800;letter-spacing:.06em;padding:3px 9px;border-radius:999px}
.vd.w{background:rgba(47,110,74,.13);color:var(--good)}.vd.l{background:rgba(166,58,46,.13);color:var(--danger)}.vd.p{background:var(--bg-elev);color:var(--text-dim)}
.mh-title{text-align:center;font-size:clamp(1.15rem,3.6vw,1.5rem);margin:6px 0 2px}
.nfl-signup{display:grid;grid-template-columns:1.2fr 1fr;gap:14px;align-items:center;background:#1A2535;color:#F5F0E8;border:1px solid #1A2535;border-top:3px solid #C9A84C;border-radius:16px;padding:18px 20px;margin:26px 0 8px;box-shadow:0 10px 26px rgba(26,37,53,.14)}
.nfl-signup b{color:#fff;font-size:1.05rem;display:block}
.nfl-signup p{margin:4px 0 0;color:rgba(245,240,232,.84);font-size:.86rem}
.nfl-signup form{display:flex;gap:8px;flex-wrap:wrap}.nfl-signup input[type=email]{flex:1 1 170px;min-width:0;background:#fff;color:#1A2535;border:0;border-radius:10px;padding:10px 13px}
.nfl-signup .btn,.nfl-signup button[type=submit]{background:#C9A84C;color:#141D29;border:0;border-radius:10px;padding:10px 18px;font-weight:900;cursor:pointer;white-space:nowrap}
.nfl-signup .signup-terms{grid-column:1 / -1;color:rgba(245,240,232,.78)!important;margin-top:2px!important}
.nfl-signup .signup-terms a{color:#E4C878!important;text-decoration:underline}
.top2{background:var(--bg-elev);border:1px solid var(--border);border-radius:14px;padding:12px 15px;margin:0 0 14px;font-size:.92rem}
.top2 b{font-weight:800}
.pickbox .ok{color:var(--good);font-weight:800}.pickbox .no{color:var(--danger);font-weight:800}
.stk{background:var(--bg-elev);border:1px solid var(--border);border-left:3px solid var(--accent);border-radius:10px;padding:10px 13px;margin:12px 0 0;font-size:.92rem;line-height:1.5}
.wk-link{display:inline-block;margin:10px 0 0;font-weight:700}
@media (max-width:640px){.nfl-signup{grid-template-columns:1fr}}
.final{margin-top:34px;padding-top:6px;border-top:3px double var(--border)}
.final-score{display:flex;align-items:center;gap:8px;font-size:1.25rem;font-weight:700;flex-wrap:wrap;margin:4px 0 8px}
.final-score img{width:34px;height:34px;object-fit:contain}
.sp-card{background:linear-gradient(180deg,#FDFBF5 0%,var(--bg-card) 80px);border:1px solid #E7D8AC;border-left:4px solid #C9A84C;border-radius:16px;padding:18px 20px;margin:16px 0 8px;box-shadow:var(--shadow-sm)}
.sp-eye{margin:0;font-size:.68rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#8A6816}
.sp-h{font-size:clamp(1.18rem,3.4vw,1.45rem);line-height:1.25;margin:6px 0 10px;color:var(--text)}
.sp-pills{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 14px}
.sp-pill{display:inline-block;padding:3px 10px;border-radius:999px;font-size:.72rem;font-weight:800;background:#FBF5E4;color:#8A6816;border:1px solid #E7D8AC;white-space:nowrap}
.sp-body{display:grid;gap:12px}
.sp-sec h3{font-size:.98rem;margin:0 0 4px;color:var(--text)}
.sp-sec p{margin:0;font-size:.92rem;line-height:1.6;color:var(--text-dim)}
.sp-more{margin-top:14px;padding-top:12px;border-top:1px dashed var(--border)}
.hype{background:linear-gradient(160deg,#1A2535 0%,#141D2B 70%,#2a2a22 100%);color:#F5F0E8;border-radius:20px;padding:20px 18px 18px;margin:14px 0 16px;border-top:3px solid #C9A84C;box-shadow:var(--shadow-sm)}
.hy-eye{margin:0;color:#C9A84C;font-weight:800;font-size:.72rem;letter-spacing:.14em;text-transform:uppercase}
.hy-tag{font-family:"EB Garamond",Georgia,serif;font-size:1.65rem;line-height:1.15;margin:6px 0 14px;font-weight:600}
.hy-vs{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px;text-align:center}
.hy-team img{width:64px;height:64px;background:#F5F0E8;border-radius:50%;padding:6px;display:block;margin:0 auto 6px}
.hy-team b{display:block;font-size:1.15rem}
.hy-rec{display:block;color:#E8CF86;font-weight:800;font-size:.9rem}
.hy-qb{display:block;font-size:.8rem;color:rgba(245,240,232,.78)}
.hy-p{display:block;font-size:1.6rem;font-weight:900;margin-top:4px}
.hy-mid{display:flex;flex-direction:column;align-items:center;gap:4px}
.hy-at{font-family:"EB Garamond",Georgia,serif;font-style:italic;color:#C9A84C;font-size:1.1rem}
.hy-when,.hy-final{font-size:.72rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase;background:rgba(201,168,76,.16);border:1px solid rgba(201,168,76,.5);color:#E8CF86;border-radius:999px;padding:4px 9px;white-space:nowrap}
.hy-bar{height:8px;border-radius:999px;background:rgba(245,240,232,.18);margin:14px 0 12px;overflow:hidden}
.hy-bar span{display:block;height:100%;background:#C9A84C;border-radius:999px}
.hy-read{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.hy-read div{background:rgba(245,240,232,.07);border:1px solid rgba(245,240,232,.16);border-radius:12px;padding:8px 10px}
.hy-read small{display:block;font-size:.62rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:rgba(245,240,232,.66)}
.hy-read b{display:block;font-size:.88rem;line-height:1.25;margin-top:2px}
.hy-read .hy-call.on{background:rgba(201,168,76,.2);border-color:#C9A84C}
.hy-h{font-family:"EB Garamond",Georgia,serif;font-size:1.2rem;margin:16px 0 6px;color:#F5F0E8;font-weight:600}
.hy-stakes{margin:0;padding-left:18px;font-size:.92rem;line-height:1.45}
.hy-stakes li{margin:0 0 5px}
.hy-story{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.hy-story li{display:flex;gap:10px;align-items:flex-start;background:rgba(245,240,232,.06);border-radius:12px;padding:9px 11px}
.hy-n{flex:0 0 24px;height:24px;border-radius:50%;background:#C9A84C;color:#141D2B;font-weight:900;font-size:.8rem;display:flex;align-items:center;justify-content:center}
.hy-story b{display:block;font-size:.95rem}
.hy-story p{margin:2px 0 0;font-size:.86rem;color:rgba(245,240,232,.85);line-height:1.4}
.hy-cta{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}
.hy-cta a{flex:1 1 140px;text-align:center;padding:11px 12px;border-radius:999px;font-weight:800;text-decoration:none;font-size:.9rem}
.hy-x{background:#F5F0E8;color:#141D2B}
.hy-free{background:#C9A84C;color:#141D2B}
@media(max-width:520px){.hy-read{grid-template-columns:1fr}.hy-tag{font-size:1.45rem}.hy-p{font-size:1.35rem}}
.sp-mlab{display:block;font-size:.66rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--text-dim);margin-bottom:8px}
.sp-mgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px}
.sp-other{display:block;padding:9px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg-card);text-decoration:none;color:inherit}
.sp-other:hover{border-color:#C9A84C}
.sp-other b{display:block;font-size:.86rem;color:var(--text)}
.sp-other span{display:block;font-size:.76rem;color:var(--text-dim);margin-top:2px}
/* Indisputable Decision Case Card */
.case-card{background:var(--bg-card);border:1px solid var(--border);border-top:4px solid #C9A84C;border-radius:18px;padding:20px 20px 18px;margin:22px 0 12px;box-shadow:0 8px 24px rgba(26,37,53,.09)}
.case-eye{margin:0;font-size:.68rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#8A6816}
.case-h{font-family:"EB Garamond",Georgia,serif;font-size:clamp(1.38rem,3.6vw,1.72rem);line-height:1.2;margin:5px 0 6px;color:var(--text)}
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
.case-item p b{color:var(--text)}
.case-risk{margin-top:14px;padding:13px 15px;border-radius:13px;background:#FDF7ED;border:1px solid #E7D8AC;border-left:4px solid #B45309}
.case-risk-h{font-size:.73rem;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:#92400E;margin-bottom:6px}
.case-risk ul{margin:0;padding-left:18px;font-size:.86rem;line-height:1.55;color:#4A3E24}
.case-risk li+li{margin-top:4px}
.case-verdict{margin-top:12px;padding:11px 14px;border-radius:12px;background:#1A2535;color:#F5F0E8;font-size:.85rem;line-height:1.5}
.case-verdict b{color:#E8CF86}
.takeaway{margin:0 0 12px;padding:10px 14px;background:var(--bg-elev);border:1px solid var(--border);border-left:4px solid #C9A84C;border-radius:10px;font-size:.89rem;line-height:1.52;color:var(--text)}
/* Aligned Anytime Touchdowns Table (matches /nfl/anytime-touchdowns/) */
.td-board-sec{margin:28px 0 10px}
.td-sec-hdr{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:6px}
.td-board-cta{display:inline-flex;align-items:center;padding:8px 14px;border-radius:999px;background:#1A2535;color:#F5F0E8!important;font-size:.8rem;font-weight:800;text-decoration:none!important;border:1.5px solid #C9A84C;white-space:nowrap}
.td-board-cta:hover{background:#C9A84C;color:#1A2535!important}
.td-board-card{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;overflow:hidden;box-shadow:var(--shadow-sm)}
.table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
.td-table{width:100%;border-collapse:collapse;font-size:.88rem}
.td-table th,.td-table td{padding:9px 10px;border-bottom:1px solid var(--border);text-align:left;vertical-align:middle}
.td-table th{font-size:.66rem;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim);background:var(--bg-elev);white-space:nowrap}
.td-table tbody tr:last-child td{border-bottom:0}
.td-table .num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.td-table .small{font-size:.74rem;line-height:1.3}
.td-pl{display:flex;gap:8px;align-items:center}
.td-pl .td-logo{width:24px;height:24px;object-fit:contain;flex:none}
.td-bar{display:block;height:4px;border-radius:2px;background:var(--border);margin-top:5px;min-width:56px;overflow:hidden}
.td-bar span{display:block;height:100%;background:#C9A84C}
.td-dots{display:inline-flex;gap:3px}
.td-dot{width:18px;height:18px;border-radius:50%;border:1px solid var(--border);display:inline-flex;align-items:center;justify-content:center;font-size:.66rem;font-weight:800;color:#1A2535}
.td-dot.y{background:#C9A84C;border-color:#C9A84C;color:#1A2535}
.td-res{font-size:.64rem;font-weight:800;padding:2px 7px;border-radius:999px;margin-left:4px;white-space:nowrap}
.td-res.w{background:#2F6E4A;color:#fff}.td-res.l{background:#e9e4da;color:#5b5446}
.td-off-badge{display:inline-block;font-size:.62rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;padding:2px 7px;border-radius:999px;background:#C9A84C;color:#1A2535;vertical-align:middle;margin-left:5px;white-space:nowrap}
@media(max-width:620px){.td-table .hide-sm{display:none}.td-table{font-size:.84rem}}
/* Decision-Oriented Analytical Cards (Ratings, Efficiency, Turnovers, Stats) */
.an-card{background:var(--bg-card);border:1px solid var(--border);border-radius:18px;overflow:hidden;box-shadow:0 8px 24px rgba(26,37,53,.09);margin:26px 0 10px}
.an-hdr{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#1A2535;color:#F5F0E8;padding:15px 18px 14px;border-top:4px solid #C9A84C}
.an-eye{font-size:.66rem;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:#E4C878}
.an-h{font-family:"EB Garamond",Georgia,serif;font-size:clamp(1.28rem,3.4vw,1.58rem);line-height:1.18;margin:4px 0 0;color:#fff;font-weight:600}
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
.an-tw{overflow-x:auto;-webkit-overflow-scrolling:touch}
.an-card .rcard,.an-card .vs{box-shadow:none}
.vs-hint{display:block;font-weight:500;font-size:.66rem;text-transform:none;letter-spacing:0;color:var(--text-dim);margin-top:2px;opacity:.9}
.an-verdict{margin-top:14px;padding:11px 14px;border-radius:12px;background:#1A2535;color:#F5F0E8;font-size:.86rem;line-height:1.52}
.an-verdict b{color:#E8CF86}
@media(max-width:620px){.an-body{padding:14px}.an-hdr{padding:13px 14px}}
/* Leo's Numbers vs the Line (Leans, Not Graded) */
.vl-card{background:var(--bg-card);border:1px solid var(--border);border-radius:18px;overflow:hidden;box-shadow:0 10px 28px rgba(26,37,53,.11);margin:24px 0 18px}
.vl-hdr{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#1A2535;color:#F5F0E8;padding:16px 18px;border-top:4px solid #C9A84C}
.vl-eye{font-size:.66rem;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:#E4C878}
.vl-h{font-family:"EB Garamond",Georgia,serif;font-size:clamp(1.32rem,3.6vw,1.65rem);line-height:1.18;margin:4px 0 0;color:#fff;font-weight:600}
.vl-hdr-r{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.vl-pill{font-size:.66rem;font-weight:900;letter-spacing:.06em;text-transform:uppercase;padding:5px 10px;border-radius:999px;background:rgba(201,168,76,.18);color:#F3DC96;border:1px solid rgba(201,168,76,.48);white-space:nowrap}
.vl-hdr .card-share-btn{background:#C9A84C;color:#141D29;border:none;font-weight:800}
.vl-hdr .card-share-btn:hover{background:#D9BC64}
.vl-body{padding:16px 18px 18px}
.vl-disc{margin:0 0 14px;padding:10px 13px;background:#FBF5E4;border:1px solid #E7D8AC;border-left:4px solid #C9A84C;border-radius:10px;font-size:.85rem;line-height:1.5;color:#1A2535}
.vl-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:12px}
.vl-item{background:var(--bg-elev);border:1px solid var(--border);border-radius:14px;padding:13px 14px;display:flex;flex-direction:column;text-align:center}
.vl-item.early{border-style:dashed}
.vl-top{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px}
.vl-mkt{font-size:.62rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#1A2535;background:#E9E1CF;padding:3px 8px;border-radius:999px}
.vl-badge{font-size:.58rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:#6E5617;background:#FBF2D6;border:1px solid #E5CE8B;padding:2px 7px;border-radius:999px;white-space:nowrap}
.vl-title{font-family:"EB Garamond",Georgia,serif;font-size:1.18rem;line-height:1.2;margin:2px 0 2px;color:var(--text);font-weight:700}
.vl-sub{font-size:.74rem;color:var(--text-dim);margin-bottom:8px}
.vl-nums{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:8px 0 10px;padding:8px 6px;background:var(--bg-card);border:1px solid var(--border);border-radius:10px}
.vl-num small{display:block;font-size:.62rem;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim);margin-bottom:2px}
.vl-num b{display:block;font-size:.86rem;color:var(--text);font-variant-numeric:tabular-nums}
.vl-num.gap b{color:#2F6E4A}
.vl-item.early .vl-num.gap b{color:#7A6222}
.vl-note{margin:auto 0 0;font-size:.78rem;line-height:1.45;color:var(--text-dim)}
/* Key Matchup (QB H2H) + Recent Form (Last 5) */
.km-qb-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.km-box{background:var(--bg-elev);border:1px solid var(--border);border-radius:14px;padding:14px}
.km-head{display:flex;align-items:center;gap:10px;margin-bottom:12px}
.km-head img{width:38px;height:38px;object-fit:contain;flex:none}
.km-name{font-family:"EB Garamond",Georgia,serif;font-size:1.16rem;font-weight:700;line-height:1.15;color:var(--text)}
.km-team{font-size:.75rem;color:var(--text-dim);margin-top:2px}
.km-rtg{margin-left:auto;font-size:.72rem;font-weight:800;padding:4px 9px;border-radius:999px;background:#E9E4DA;color:#1A2535;white-space:nowrap}
.km-rtg.lead{background:#C9A84C;color:#141D29}
.km-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;text-align:center;background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:9px 6px}
.km-stats small{display:block;font-size:.62rem;text-transform:uppercase;letter-spacing:.05em;color:var(--text-dim);margin-bottom:2px}
.km-stats b{display:block;font-size:.9rem;color:var(--text);font-variant-numeric:tabular-nums}
.km-foot{margin-top:9px;font-size:.76rem;color:var(--text-dim);text-align:center}
.km-subh{font-size:.78rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--text-dim);margin:18px 0 10px}
.rf-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.rf-box{background:var(--bg-elev);border:1px solid var(--border);border-radius:14px;padding:13px 14px}
.rf-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}
.rf-t{display:inline-flex;align-items:center;gap:7px;font-size:.92rem;color:var(--text)}
.rf-t img{width:24px;height:24px;object-fit:contain}
.rf-rec{font-size:.78rem;color:var(--text-dim);font-weight:500}
.rf-l5{font-size:.78rem;color:var(--text-dim)}
.rf-l5 b{color:var(--text)}
.rf-pills{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
.rf-pill{font-size:.7rem;font-weight:700;padding:4px 8px;border-radius:8px;font-variant-numeric:tabular-nums}
.rf-pill.w{background:#E3F2E8;color:#1E5634;border:1px solid #B7DEC4}
.rf-pill.l{background:#F8E7E7;color:#842828;border:1px solid #E8C0C0}
.rf-pill.t{background:#EEEAE1;color:#4C463B;border:1px solid #D8D1C2}
.rf-meta{display:flex;justify-content:space-around;gap:8px;padding-top:8px;border-top:1px solid var(--border);font-size:.76rem;color:var(--text-dim)}
.rf-meta b{color:var(--text)}
@media(max-width:620px){.vl-body{padding:13px}.vl-hdr{padding:13px 14px}.km-stats{grid-template-columns:repeat(2,1fr)}}
/* Final-game banner, Direct Answer, Top Sign-Up, Trends & Progressive Disclosure */
.fin-ban{background:#1A2535;color:#F5F0E8;border-top:4px solid #C9A84C;border-radius:16px;padding:16px 18px;margin:0 0 16px;box-shadow:0 8px 24px rgba(26,37,53,.14)}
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
.tr-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(235px,1fr));gap:12px}
.tr-item{background:var(--bg-elev);border:1px solid var(--border);border-radius:13px;padding:13px 14px;display:flex;flex-direction:column;gap:6px}
.tr-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
.tr-pct{font-size:.76rem;font-weight:900;color:#1A2535;font-variant-numeric:tabular-nums}
.tr-title{font-family:"EB Garamond",Georgia,serif;font-size:1.1rem;line-height:1.25;margin:2px 0;color:var(--text)}
.tr-rec{font-size:.8rem;color:var(--text-dim)}
.tr-rec b{color:var(--text)}
.tr-link{margin-top:auto;font-size:.8rem;font-weight:800;color:#8A6816;text-decoration:none}
.full-bd{margin:24px 0 16px;border:1px solid var(--border);border-radius:16px;background:var(--bg-card);overflow:hidden}
.full-bd>summary{cursor:pointer;list-style:none;padding:15px 18px;background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;font-weight:800;font-size:.94rem;display:flex;align-items:center;justify-content:space-between;gap:10px}
.full-bd>summary::-webkit-details-marker{display:none}
.full-bd>summary::after{content:"Expand +";font-size:.74rem;text-transform:uppercase;letter-spacing:.08em;color:#E4C878;background:rgba(201,168,76,.16);padding:4px 10px;border-radius:999px;white-space:nowrap}
.full-bd[open]>summary::after{content:"Collapse -"}
.full-bd-in{padding:12px 16px 18px}
.qb-unconf{display:inline-block;background:#FEF3C7;color:#92400E;border:1px solid #F59E0B;border-radius:999px;padding:2px 9px;font-size:.7rem;font-weight:800;letter-spacing:.03em;text-transform:uppercase}
.qb-cmp-wrap{overflow-x:auto;margin-top:14px;border:1px solid var(--border);border-radius:12px;background:var(--bg-card)}
.qb-cmp-tbl{width:100%;border-collapse:collapse;font-size:.86rem}
.qb-cmp-tbl th{text-align:left;font-size:.7rem;letter-spacing:.06em;text-transform:uppercase;color:var(--text-dim);padding:9px 12px;background:var(--bg-elev);border-bottom:1px solid var(--border)}
.qb-cmp-tbl td{padding:9px 12px;border-bottom:1px solid var(--border);vertical-align:top;line-height:1.45}
.qb-cmp-tbl tr:last-child td{border-bottom:0}
.qb-cmp-tbl td:first-child{font-weight:700;color:var(--text-dim);white-space:nowrap}
.dvo-wrap{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}
.dvo-card{background:var(--bg-elev);border:1px solid var(--border);border-top:3px solid #1A2535;border-radius:14px;padding:13px 15px}
.dvo-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.dvo-title{display:inline-flex;align-items:center;gap:7px;font-size:.92rem;color:#1A2535}
.dvo-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.dvo-grid>div{background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:8px 10px}
.dvo-grid small{display:block;font-size:.66rem;font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:var(--text-dim)}
.dvo-grid b{display:block;font-size:.94rem;color:#1A2535;margin-top:2px;font-variant-numeric:tabular-nums}
.km-conv{margin-top:16px;padding:13px 16px;border-radius:13px;background:#1A2535;color:#F5F0E8;border-top:3px solid #C9A84C;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:.86rem}
.km-conv-links{display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap}
.km-conv-btn{background:#C9A84C;color:#141D29;padding:7px 14px;border-radius:9px;font-weight:900;text-decoration:none;white-space:nowrap}
.km-conv-trial{color:#E4C878;font-weight:800;text-decoration:none;white-space:nowrap}
.km-conv-trial:hover{text-decoration:underline}
@media(max-width:620px){.top-su-form{max-width:none}.full-bd-in{padding:10px 10px 14px}}
</style>
${SEO.jsonLd({sport:"NFL",url:canonicalPath,title,description:desc,startIso:SEO.easternToIso(m.date,m.kickoff),homeName:TEAMS.full(m.home),awayName:TEAMS.full(m.away),venue:m.stadium,completed:!!(m.final_report&&m.final_report.home_score!=null),modified:m.leo&&m.leo.captured_at||undefined,faq:allFaq})}
</head>
<body>
${staticNav("nfl")}
<main class="scoreboard-shell">
  ${finalTopBanner(m)}
  ${hypeHero(m,SP,canonicalPath)}
  <section class="score-hero"${SP&&SP.hype?' style="display:none"':''}>
    <p class="eyebrow">Week ${v(m.week)} &middot; ${esc(heroWhen(m))}</p>
    <div class="mh">
      <span class="t"><img src="/img/nfl/${encodeURIComponent(m.away)}.png" alt=""><b>${esc(m.away)}</b></span>
      <span class="at">at</span>
      <span class="t"><img src="/img/nfl/${encodeURIComponent(m.home)}.png" alt=""><b>${esc(m.home)}</b></span>
    </div>
    <p class="subtitle">${esc(m.stadium||"Venue TBD")}${venueKind(m)?" &middot; "+esc(venueKind(m)):""}${m.div_game?" &middot; Division game":""}${m.referee&&m.referee.name?" &middot; Ref: "+esc(m.referee.name):""}</p>
  </section>
  <h1 class="mh-title">${esc(TEAMS.full(m.away))} at ${esc(TEAMS.full(m.home))}${(() => { const sub = (SP && SP.h1_sub) ? SP.h1_sub : OCC ? `${OCC} Prediction, Odds & Props${qbSub ? ` · ${qbSub}` : ""}` : qbSub ? `Week ${v(m.week,"")} Prediction, Odds & Props · ${qbSub}` : ""; return sub ? `<span style="display:block;font-size:.6em;color:var(--text-dim);font-weight:600;margin-top:3px">${esc(sub)}</span>` : ""; })()}</h1>
  ${SEO.byline(m.leo&&m.leo.captured_at)}
  <p style="text-align:center;margin:0"><a class="wk-link" href="${weekUrl(m)}">Week ${v(m.week,"")} card &rarr;</a>${!evergreen?` &nbsp;&middot;&nbsp; <a class="wk-link" href="${esc(canonicalPath)}">Permanent ${esc(TEAMS.nick(m.away))} vs ${esc(TEAMS.nick(m.home))} hub &rarr;</a>`:""}</p>
  ${pickBox(m)}
  ${directAnswerBox(m)}
  ${topSignupBar(m)}
  <section class="mkt">
    <div class="box"><span class="lbl">${esc(m.away)} moneyline</span><span class="val">${fmtAm(m.away_moneyline)}</span></div>
    <div class="box"><span class="lbl">${esc(m.home)} moneyline</span><span class="val">${fmtAm(m.home_moneyline)}</span></div>
    <div class="box"><span class="lbl">Spread</span><span class="val">${esc(spread)}</span></div>
    <div class="box"><span class="lbl">Total</span><span class="val">${v(m.total_line)}</span></div>
  </section>
  ${SEO.jumpBar([m.leo&&m.leo.game?["pick","Pick"]:null,officialLeansForGame(m).length?["leans","Official Leans"]:(m.leo&&m.leo.game?["vs-line","Leo vs Line"]:null),SP?["spotlight","Breakdown"]:null,["key-matchup","Key Matchup & Form"],(GAME_TRENDS&&GAME_TRENDS[m.game_id]&&GAME_TRENDS[m.game_id].length)?["game-trends","Trends"]:null,m.leo&&m.leo.game?["why","Why Leo Picked"]:null,["h2h","Head to Head"],["touchdowns","Anytime TDs"],m.leo?["read","Models"]:null,m.leo&&m.leo.props&&m.leo.props.length?["props","Player Props"]:null,(m.injuries||!(m.final_report&&m.final_report.away_score!=null))?["injuries","Injuries"]:null,m.referee&&m.referee.name?["referee","Referee"]:null,m.weather?["weather","Weather"]:null,m.ratings?["ratings","Ratings"]:null,m.ratings?["efficiency","Efficiency"]:null,m.ratings?["turnovers","Turnovers"]:null,["stats","Stats"],opts.historyHtml?["archive","History"]:null,["faq","FAQ"]])}
  ${officialLeanSection(m)}
  ${officialLeansForGame(m).length?"":vsLineSection(m)}
  ${require("./lib/game-reads").nflReadLinkHtml(m.game_id)}${spotlightSection(m)}
  ${keyMatchupFormSection(m)}
  ${gameTrendsSection(m)}
  ${COPY.why(m)}

  <details class="full-bd" id="full-breakdown">
    <summary>Read the full breakdown (Head to Head, Touchdown Board, Models, Player Props, Injuries, Ratings &amp; Stats)</summary>
    <div class="full-bd-in">
      ${COPY.summary(m,{short:true})}

      ${COPY.whatHappened(m)}

      ${EX.h2hRest(m)}

      ${tdSection(m)}

      ${leoSection(m)}

      ${injurySection(m)}

      ${EX.refereeHtml(m)}

      ${EX.weatherHtml(m)}

      ${ratingsSection(m)}

      ${statsSection(m)}

      <h2 class="sec" id="leaders">${esc(TEAMS.nick(m.away))} &amp; ${esc(TEAMS.nick(m.home))} ${m.date.slice(0,4)} leaders</h2>
      <div class="grid2">${sideBlock(A,"this_season",m.date.slice(0,4),cur&&cur.away)}${sideBlock(H,"this_season",m.date.slice(0,4),cur&&cur.home)}</div>

      <h2 class="sec">${esc(TEAMS.nick(m.away))} &amp; ${esc(TEAMS.nick(m.home))} ${String(Number(m.date.slice(0,4))-1)} leaders</h2>
      <div class="grid2">${sideBlock(A,"last_season",String(Number(m.date.slice(0,4))-1),pri&&pri.away)}${sideBlock(H,"last_season",String(Number(m.date.slice(0,4))-1),pri&&pri.home)}</div>

      ${finalReport(m)}
    </div>
  </details>

  ${signupBox(m)}

  ${opts.historyHtml || ""}

  ${SEO.faqHtml(allFaq, `${TEAMS.nick(m.away)} vs ${TEAMS.nick(m.home)} FAQ`)}

${SEO.relatedLinks({sport:"NFL",root:ROOT,slug:m.slug||String(m.url).split("/").filter(Boolean).pop(),away:m.away,home:m.home,awayName:TEAMS.full(m.away),homeName:TEAMS.full(m.home),teamUrl:abbr=>"/nfl/teams/"+require("./build-nfl-team-pages").teamSlug(abbr)+"/",next:true,date:m.date,featured:[weekUrl(m),"Week "+v(m.week,"")+" NFL slate",""],hubs:[["/nfl/previews/","Picks"],["/nfl/anytime-touchdowns/","Touchdowns"],["/nfl/receiving-yards/","WR Receiving Yards"],["/nfl/trends/","NFL Trends"],["/nfl/results/","Results"],["/nfl/stats/","Stats"]]})}
</main>
${staticFooter()}<script src="/js/app.js"></script>
<script src="/js/live-props.js"></script>
<script src="/js/card-share.js"></script>
<script>renderNav("/nfl/scoreboard/"); renderFooter();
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
  const tdCalls = ${JSON.stringify(officialTdCallsForGame(m).map(c => ({ ...c, date: c.date || m.date, game_id: c.game_id || m.game_id }))).replace(/</g, "\\u003c")};
  const recCalls = ${JSON.stringify(officialRecCallsForGame(m).map(c => ({ ...c, date: c.date || m.date, game_id: c.game_id || m.game_id }))).replace(/</g, "\\u003c")};
  const leanCalls = ${JSON.stringify(officialLeansForGame(m).map(c => ({ ...c, date: c.date || m.date, game_id: c.game_id || m.game_id }))).replace(/</g, "\\u003c")};
  const jfCalls = [];
  const vlYardLeans = ${JSON.stringify((m._vlLive && m._vlLive.yards) || []).replace(/</g, "\\u003c")};
  const vlTdLeans = ${JSON.stringify((m._vlLive && m._vlLive.td) || []).replace(/</g, "\\u003c")};
  if (!window.LeoLiveProps || (!tdCalls.length && !recCalls.length && !leanCalls.length && !jfCalls.length && !vlYardLeans.length && !vlTdLeans.length)) return;
  if (tdCalls.length && LeoLiveProps.watchNflTds) {
    LeoLiveProps.watchNflTds(tdCalls, ({ byKey, summary }) => {
      const bar = document.getElementById("nfl-game-live-bar");
      if (bar && !recCalls.length) bar.innerHTML = LeoLiveProps.nflTallyBar(summary, { dark: true, alwaysShow: true });
      tdCalls.forEach(c => {
        const k = LeoLiveProps.nflKey(c);
        const slot = document.querySelector('[data-nfl-td-live="' + k.replace(/"/g, '\\"') + '"]');
        if (slot) slot.innerHTML = LeoLiveProps.nflTdMeter(c, byKey[k]);
      });
    });
  }
  if (recCalls.length && LeoLiveProps.watchNflYards) {
    LeoLiveProps.watchNflYards(recCalls, ({ byKey, summary }) => {
      const bar = document.getElementById("nfl-game-live-bar");
      if (bar) bar.innerHTML = LeoLiveProps.nflRecTallyBar(summary, { dark: true, alwaysShow: true, label: "LIVE PROP TRACKER" });
      recCalls.forEach(c => {
        const k = LeoLiveProps.nflKey(c);
        const slot = document.querySelector('[data-nfl-rec-live="' + k.replace(/"/g, '\\"') + '"]');
        if (slot) slot.innerHTML = LeoLiveProps.nflRecMeter(c, byKey[k]);
      });
    });
  }
  if (leanCalls.length && LeoLiveProps.watchNflYards) {
    LeoLiveProps.watchNflYards(leanCalls, ({ byKey, summary }) => {
      const bar = document.getElementById("nfl-leans-live-bar");
      if (bar) bar.innerHTML = LeoLiveProps.nflRecTallyBar(summary, { alwaysShow: true, label: "LIVE OFFICIAL LEANS TRACKER · GRADED" });
      leanCalls.forEach(c => {
        const k = LeoLiveProps.nflKey(c);
        const slot = document.querySelector('[data-nfl-lean-live="' + k.replace(/"/g, '\\"') + '"]');
        if (slot) slot.innerHTML = LeoLiveProps.nflRecMeter(c, byKey[k]);
      });
    });
  }
  if (vlYardLeans.length && LeoLiveProps.watchNflYards) {
    LeoLiveProps.watchNflYards(vlYardLeans, ({ byKey, summary }) => {
      const bar = document.getElementById("nfl-vs-line-live-bar");
      if (bar) bar.innerHTML = LeoLiveProps.nflRecTallyBar(summary, { alwaysShow: true, hideUnits: true, label: ${JSON.stringify(leansPublic(m.date) ? "LIVE LEANS TRACKER" : "LIVE GAME & STATS")} });
      vlYardLeans.forEach(c => {
        const k = LeoLiveProps.nflKey(c);
        const slot = document.querySelector('[data-nfl-vl-yards="' + k.replace(/"/g, '\\"') + '"]');
        if (slot) slot.innerHTML = LeoLiveProps.nflRecMeter(c, byKey[k], { hideUnits: true });
      });
    });
  }
  if (vlTdLeans.length && LeoLiveProps.watchNflTds) {
    LeoLiveProps.watchNflTds(vlTdLeans, ({ byKey, summary }) => {
      if (!vlYardLeans.length) {
        const bar = document.getElementById("nfl-vs-line-live-bar");
        if (bar) bar.innerHTML = LeoLiveProps.nflTallyBar(summary, { alwaysShow: true, hideUnits: true, label: ${JSON.stringify(leansPublic(m.date) ? "LIVE LEANS TRACKER" : "LIVE GAME & STATS")} });
      }
      vlTdLeans.forEach(c => {
        const k = LeoLiveProps.nflKey(c);
        const slot = document.querySelector('[data-nfl-vl-td="' + k.replace(/"/g, '\\"') + '"]');
        if (slot) slot.innerHTML = LeoLiveProps.nflTdMeter(c, byKey[k], { hideUnits: true });
      });
    });
  }
})();
window.__leoShareMatchup = function(){
  if (!window.LeoCardShare) return;
  LeoCardShare.open(${JSON.stringify((() => {
    const g = m.leo && m.leo.game || {};
    const F = m.final_report || m.final;
    const done = F && F.home_score != null && F.away_score != null;
    const hp = g.prob != null ? (g.pick === m.home ? g.prob : 1 - g.prob) : 0.5;
    const ap = 1 - hp;
    const C = g.calls;
    const tdC = (m.date && m.date < "2026-12-20") ? officialTdCallsForGame(m) : [];
    const recC = officialRecCallsForGame(m);
    const shareProps = [
      ...tdC.map(c => ({
        kind: "td", player: c.player, team: c.team || "",
        callText: "Anytime TD", price: c.price != null ? TD_CALLS.fmtPrice(c.price) : "",
        leoText: c.chance != null ? Math.round(c.chance * 100) + "% Leo" : "",
        statText: c.result === "W" ? "Scored TD" : c.result === "L" ? "0 TD" : null,
        status: c.result === "W" ? "hit" : c.result === "L" ? "miss" : "pre",
        label: c.result === "W" ? "Hit" : c.result === "L" ? "Miss" : "Top 3 TD",
        clock: "", pct: c.result === "W" ? 100 : 0
      })),
      ...recC.map(c => ({
        kind: "rec", player: c.player, team: c.team || "",
        callText: (c.side === "under" ? "Under " : "Over ") + c.line + " Rec Yds",
        price: c.price != null ? REC_CALLS.fmtPrice(c.price) : "",
        leoText: c.projection != null ? "Leo " + c.projection + " yds" : "",
        statText: c.actual != null ? c.actual + " yds" : null,
        status: c.result === "W" ? "hit" : c.result === "L" ? "miss" : "pre",
        label: c.result === "W" ? "Hit" : c.result === "L" ? "Miss" : "WR Rec Call",
        clock: "", pct: c.result === "W" ? 100 : 0
      }))
    ];
    const offCallSum = C ? ([C.ml && C.ml.call ? nickLabel(m, C.ml.label) : null, C.spread && C.spread.call ? nickLabel(m, C.spread.label) : null].filter(Boolean).join(", ") || null) : null;
    const ensH = g.models && g.models.ensemble && g.models.ensemble.home_prob != null ? g.models.ensemble.home_prob : null;
    const boxes = C ? [
      { label: "Moneyline", value: C.ml && C.ml.call ? nickLabel(m, C.ml.label) : "No call", sub: C.ml && C.ml.call ? (pctSafe(g.prob) + " to win") : ("Leo " + pctSafe(g.prob) + " to win") },
      { label: "Spread", value: C.spread && C.spread.call ? nickLabel(m, C.spread.label) : "No call", sub: C.spread && C.spread.call ? ("Leo " + (g.proj_spread > 0 ? m.home + " by " + n1(g.proj_spread) : m.away + " by " + n1(-g.proj_spread))) : (g.proj_spread != null ? ("Leo " + (g.proj_spread > 0 ? m.home + " by " + n1(g.proj_spread) : m.away + " by " + n1(-g.proj_spread))) : "") },
      { label: "Leo Total", value: g.proj_total != null ? String(g.proj_total) : "n/a", sub: m.total_line != null && m.total_line !== "" ? ("Line " + m.total_line) : "Model total" }
    ] : [
      { label: "Spread", value: spread, sub: "" },
      { label: "Leo Total", value: g.proj_total != null ? String(g.proj_total) : "n/a", sub: m.total_line != null ? ("Line " + m.total_line) : "" },
      { label: "Leo", value: g.pick ? (g.pick + " " + pctSafe(g.prob)) : "\u2014", sub: "" }
    ];
    const awayMlVal = m.away_moneyline != null ? m.away_moneyline : (g.away_moneyline != null ? g.away_moneyline : m.away_ml);
    const homeMlVal = m.home_moneyline != null ? m.home_moneyline : (g.home_moneyline != null ? g.home_moneyline : m.home_ml);
    return {
      sport: "nfl",
      date: m.date || "",
      time: m.kickoff ? (() => { const [hh, mm] = String(m.kickoff).split(":").map(Number); return Number.isFinite(hh) ? `${(hh % 12) || 12}:${String(mm || 0).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"} ET` : `${m.kickoff} ET`; })() : "",
      venue: m.stadium || "",
      state: done ? "post" : "pre",
      clock: done ? "Final" : "",
      away: { abbr: m.away, name: TEAMS.full(m.away), nick: TEAMS.nick(m.away), score: done ? F.away_score : null, ml: awayMlVal != null ? fmtAm(awayMlVal) : "", leoPct: Math.round(ap * 100), logo: "/img/nfl/" + encodeURIComponent(m.away) + ".png" },
      home: { abbr: m.home, name: TEAMS.full(m.home), nick: TEAMS.nick(m.home), score: done ? F.home_score : null, ml: homeMlVal != null ? fmtAm(homeMlVal) : "", leoPct: Math.round(hp * 100), logo: "/img/nfl/" + encodeURIComponent(m.home) + ".png" },
      ensAwayPct: ensH != null ? Math.round((1 - ensH) * 100) : null,
      ensHomePct: ensH != null ? Math.round(ensH * 100) : null,
      boxes,
      props: shareProps,
      officialCallSummary: offCallSum,
      matchupUrl: canonicalPath
    };
  })()).replace(/</g, "\\u003c")});
};
</script>
<script src="/js/matchup-upgrade.js?v=20261222" defer></script>
</body>
</html>`;
}

/* Calls Lynold added by hand before kickoff (data/nfl/manual-calls.json, DEC-20261126-10): shown in the
   spread box with "added by hand by Lynold", graded at their own line. Only where Leo's rule made no call. */
function applyManual(m){
  const C=m.leo&&m.leo.game&&m.leo.game.calls; if(!C) return;
  let M=[]; try{M=JSON.parse(fs.readFileSync(path.join(ROOT,"data/nfl/manual-calls.json"),"utf8")).calls||[];}catch(e){}
  for(const c of M){
    if(c.game_id!==m.game_id||c.market!=="spread"||!(Date.parse(c.added_at)<Date.parse(c.kickoff_utc))) continue;
    if(C.spread&&C.spread.call) continue;
    const ln=+c.line;
    C.spread={call:c.side,label:`${c.side} ${ln>0?"+"+ln:ln}`,manual:true,home_line:c.side===m.home?-ln:ln,leo_pass:C.spread&&(C.spread.short||C.spread.pass)||""};
  }
}

async function main(){
  const target=process.argv[2]||new Date(Date.now()+864e5).toISOString().slice(0,10);
  const src=path.join(ROOT,"data/nfl/matchups",`${target}.json`);
  if(!fs.existsSync(src)){ console.log(`No matchup data for ${target}. Run generate-nfl-matchups.js first.`); return; }
  const data=JSON.parse(fs.readFileSync(src,"utf8"));
  for(const m of data) if(m.leo&&m.leo.game&&m.leo.game.calls) m.leo.game.calls=CALLS.current(m.leo.game.calls,m.leo.game);
  for(const m of data) applyManual(m);
  // Kickoff weather for open air games (competitor review, 2026-11-25). A failed fetch leaves the box out.
  await Promise.all(data.map(async m=>{ m.weather=await EX.kickoffWeather(m); }));
  let wrote=0;
  for(const m of data){
    if(process.env.ONLY_GAME&&m.game_id!==process.env.ONLY_GAME) continue;   // re-render one page by hand
    const dir=path.join(ROOT,"nfl",m.slug);
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,"index.html"), SEO.withReadTime(page(m, { evergreen: false })));
    wrote++;
    // SEO-09 (DEC-20261107-50): a game first published at its abbreviation
    // address (WAS @ NYG, Nov 12) keeps that address as a redirect to the
    // nickname page. Only folders that already exist; never a new old one.
    const old=URLS.oldSlug(m.away,m.home,m.date);
    if(old!==m.slug && fs.existsSync(path.join(ROOT,"nfl",old,"index.html"))){
      fs.writeFileSync(path.join(ROOT,"nfl",old,"index.html"), redirectStub(m));
      console.log(`  redirect: /nfl/${old}/ -> ${m.url}`);
    }
  }
  console.log(`rendered ${wrote} dated matchup archives for ${target}`);
  try { require("./generate-nfl-week-card").build(target, { permalinkOnly: process.argv.includes("--early") }); }
  catch (e) { console.warn(`  week card NOT written: ${e.message}`); }
  // Option A: refresh evergreen canonical /nfl/matchups/<pair>/ pages right after dated renders.
  try {
    const BM = require("./build-matchup-pages");
    if (typeof BM.nfl === "function") console.log(`evergreen NFL matchups: ${BM.nfl()}`);
  } catch (e) { console.warn(`  evergreen matchups NOT written: ${e.message}`); }
  console.log(`sitemap.xml: ${require("./lib/sitemap").writeSitemap(ROOT)} pages`);
  data.slice(0,3).forEach(m=>console.log(`  ${URLS.matchupUrl(m.away,m.home)} (archive: ${m.url})`));
}

module.exports = { page, applyManual };
if (require.main === module) main();
