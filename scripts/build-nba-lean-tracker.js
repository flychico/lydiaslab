#!/usr/bin/env node
/**
 * /nba/leans/: Leo's NBA lean tracker (Lynold, 2026-12-20: "i want to be able to track these leans and
 * try to spot where we are falling short or making really good calls but its nearly impossible with how
 * the data is being stored. its almost hidden").
 *
 * Writes the page shell once; the page reads /data/nba/prop-picks/record.json in the browser, so it is
 * always current with no rebuild. Rerun only when the layout changes.
 *   node scripts/build-nba-lean-tracker.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const URLS = require("./lib/nba-urls");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "nba/leans/index.html");
const results = fs.readFileSync(path.join(ROOT, "nba/results/index.html"), "utf8");
const nav = (results.match(/<nav id="nav">[\s\S]*?<\/nav>/) || [""])[0];
const TEAMS = ["ATL", "BOS", "BKN", "CHA", "CHI", "CLE", "DAL", "DEN", "DET", "GS", "HOU", "IND", "LAC", "LAL", "MEM", "MIA", "MIL", "MIN", "NO", "NY", "OKC", "ORL", "PHI", "PHX", "POR", "SAC", "SA", "TOR", "UTAH", "WSH"];
const NICK = Object.fromEntries(TEAMS.map(t => [t, URLS.nick(t)]));

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-XVWTMDNBJK"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','G-XVWTMDNBJK');</script>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Leo NBA Lean Tracker: Every Player Lean Graded | Leo</title>
<meta name="description" content="Every Leo NBA player prop lean since Dec 16, graded at the posted line. Filter by night, lean type, team, price and rank in game to see where Leo wins and where it misses.">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Leo">
<meta property="og:title" content="Leo NBA Lean Tracker: Every Player Lean Graded">
<meta property="og:url" content="https://ndhorizon.com/nba/leans/">
<meta property="og:image" content="https://ndhorizon.com/img/share/nba-results-2026-12-19.jpg">
<link rel="canonical" href="https://ndhorizon.com/nba/leans/">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/css/style.css">
<style>
.lt{max-width:1180px;margin:0 auto;padding:18px 16px 40px}
.lt h1{font-family:"EB Garamond",Georgia,serif;font-size:2rem;line-height:1.15;margin:6px 0 4px;color:var(--text)}
.lt .sub{color:var(--text-dim);margin:0 0 16px;font-size:.95rem}
.lt-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin:0 0 14px}
.lt-kpi{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:12px 14px}
.lt-kpi small{display:block;font-size:.7rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--text-dim)}
.lt-kpi b{display:block;font-size:1.5rem;font-variant-numeric:tabular-nums;margin-top:2px}
.lt-kpi span{font-size:.85rem;color:var(--text-dim)}
.pos{color:#1f7a3a}.neg{color:#a12a2a}.flat{color:var(--text-dim)}
.lt-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;background:var(--bg-elev);border:1px solid var(--border);border-radius:14px;padding:12px;margin:0 0 14px}
.lt-filters label{display:flex;flex-direction:column;gap:3px;font-size:.72rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--text-dim)}
.lt-filters select,.lt-filters input{font:inherit;font-size:.92rem;text-transform:none;letter-spacing:0;font-weight:500;padding:7px 8px;border:1px solid var(--border);border-radius:9px;background:var(--bg-card);color:var(--text);min-width:0}
.lt-actions{display:flex;gap:8px;align-items:end}
.lt-btn{font:inherit;font-size:.86rem;font-weight:700;padding:8px 12px;border-radius:9px;border:1px solid var(--border);background:var(--bg-card);color:var(--text);cursor:pointer}
.lt-btn.dark{background:#1A2535;color:#F5F0E8;border-color:#1A2535}
.lt-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;margin:0 0 16px}
.lt-box{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:12px 14px;overflow-x:auto}
.lt-box h2{font-size:.8rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#8A6816;margin:0 0 8px}
.lt table{width:100%;border-collapse:collapse;font-size:.88rem;font-variant-numeric:tabular-nums}
.lt th{text-align:left;font-size:.7rem;letter-spacing:.04em;text-transform:uppercase;color:var(--text-dim);padding:6px 6px;border-bottom:1px solid var(--border);white-space:nowrap}
.lt td{padding:6px 6px;border-bottom:1px solid var(--border);vertical-align:top}
.lt td.n,.lt th.n{text-align:right}
.lt tr.click{cursor:pointer}.lt tr.click:hover td{background:var(--bg-elev)}
.lt .bar{display:inline-block;height:6px;border-radius:3px;background:#C9A84C;vertical-align:middle;margin-left:6px}
.best{background:#C9A84C;color:#111;border-radius:6px;padding:1px 6px;font-size:.68rem;font-weight:800;margin-left:4px;white-space:nowrap}
.won{color:#1f7a3a;font-weight:800}.lost{color:#a12a2a;font-weight:800}
.lt-all th[data-k]{cursor:pointer}.lt-all th[data-k]:hover{color:var(--text)}
.dim{color:var(--text-dim)}
.lt-note{font-size:.85rem;color:var(--text-dim);margin:6px 0 0}
@media(max-width:620px){.lt h1{font-size:1.6rem}.lt-all .hide-m{display:none}}
</style>
</head>
<body>
${nav}
<main class="lt" id="main">
  <p class="dim" style="margin:0"><a href="/nba/results/">NBA Results</a> &middot; Lean tracker</p>
  <h1>Leo&rsquo;s NBA Lean Tracker</h1>
  <p class="sub">Every player lean since Dec 16, graded at the line and price posted before tip. Filter it any way you like. Tap a row in any table to filter by it. <a href="/nba/tools/player-props/">Tonight&rsquo;s leans &rarr;</a> &middot; <a href="/nba/christmas-day-player-props/">Christmas Day props &rarr;</a></p>
  <section class="lt-kpis" id="kpis"><div class="lt-kpi"><small>Loading</small><b>&hellip;</b></div></section>
  <section class="lt-filters" id="filters" aria-label="Filters">
    <label>Night<select id="f-date"><option value="">All nights</option></select></label>
    <label>Lean type<select id="f-type"><option value="">All types</option><option value="best">Best Leans only</option><option value="other">Everything but Best Leans</option></select></label>
    <label>Result<select id="f-res"><option value="">All results</option><option value="W">Won</option><option value="L">Lost</option><option value="pend">Not graded yet</option></select></label>
    <label>Team<select id="f-team"><option value="">All teams</option></select></label>
    <label>Home or road<select id="f-home"><option value="">Both</option><option value="home">Home players</option><option value="road">Road players</option></select></label>
    <label>Rank in game<select id="f-rank"><option value="">Any rank</option><option value="1">#1</option><option value="2">#2</option><option value="3">#3</option><option value="4">#4</option><option value="5">#5</option></select></label>
    <label>Price<select id="f-price"><option value="">Any price</option></select></label>
    <label>Player<input id="f-player" type="search" placeholder="Name"></label>
    <div class="lt-actions"><button class="lt-btn" id="f-reset" type="button">Reset</button><button class="lt-btn dark" id="f-csv" type="button">Download CSV</button></div>
  </section>
  <section class="lt-grid" id="breakdowns"></section>
  <section class="lt-box lt-all">
    <h2 id="all-h">Every lean</h2>
    <table><thead><tr><th data-k="date">Night</th><th data-k="game" class="hide-m">Game</th><th data-k="player">Player &amp; lean</th><th data-k="rank" class="n hide-m">Rank</th><th data-k="price" class="n">Price</th><th data-k="proj" class="n">Leo</th><th data-k="actual" class="n">Final</th><th data-k="result" class="n">Result</th><th data-k="units" class="n">Units</th></tr></thead><tbody id="rows"></tbody></table>
    <p class="lt-note">1 unit a lean at the posted price. A push or a player who did not play counts as zero. Records under 50 leans are small samples.</p>
  </section>
  ${require("./lib/nba-signup-box").box("night")}
</main>
<footer id="footer"></footer>
<script src="/js/app.js"></script>
<script>
(function(){
  var NICK=${JSON.stringify(NICK)};
  var MK={pts:"points",reb:"rebounds",ast:"assists",pra:"points + rebounds + assists"};
  var TYPES=[["reb","under"],["ast","under"],["pra","over"],["pts","under"],["pts","over"],["reb","over"],["ast","over"],["pra","under"]];
  var PRICES=[["p1","Better than -120",function(p){return p>-120}],["p2","-120 to -139",function(p){return p<=-120&&p>-140}],["p3","-140 to -164",function(p){return p<=-140}]];
  var nick=function(t){return NICK[t]||t||""};
  var slug=function(s){return String(s).toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")};
  var esc=function(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})};
  var isBest=function(c){return (c.market==="reb"&&c.side==="under")||(c.market==="ast"&&c.side==="under")||(c.market==="pra"&&c.side==="over")};
  var typeKey=function(c){return c.market+"|"+c.side};
  var typeName=function(k){var a=k.split("|");return (a[1]==="over"?"Over ":"Under ")+MK[a[0]]};
  var u=function(v){return (v>0?"+":v<0?"-":"")+Math.abs(v).toFixed(2)+"u"};
  var uc=function(v){return v>0.004?"pos":v<-0.004?"neg":"flat"};
  var day=function(d){return new Date(d+"T12:00:00Z").toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric",timeZone:"UTC"})};
  var pr=function(p){return p==null?"":(p>0?"+":"")+p};
  var priceKey=function(p){for(var i=0;i<PRICES.length;i++)if(p!=null&&PRICES[i][2](p))return PRICES[i][0];return ""};
  var ALL=[],sortK="date",sortDir=-1;
  var $=function(id){return document.getElementById(id)};
  function load(){
    fetch("/data/nba/prop-picks/record.json?t="+Date.now()).then(function(r){return r.json()}).then(function(rec){
      (rec.days||[]).forEach(function(d){
        var byGame={};
        (d.calls||[]).forEach(function(c){if(c.source&&c.source!=="lean")return;(byGame[c.game_id]=byGame[c.game_id]||[]).push(c)});
        Object.keys(byGame).forEach(function(g){
          byGame[g].sort(function(a,b){return (b.lean_score||0)-(a.lean_score||0)}).forEach(function(c,i){
            var away=c.home?c.opp:c.team,home=c.home?c.team:c.opp;
            ALL.push({date:d.date,game:nick(away)+" at "+nick(home),url:"/nba/"+slug(nick(away))+"-vs-"+slug(nick(home))+"-prediction-odds-"+d.date+"/",
              player:c.player,team:c.team,home:!!c.home,market:c.market,side:c.side,line:c.line,price:c.price,proj:c.proj,
              actual:c.actual,result:c.result||"",units:c.units,rank:i+1,best:isBest(c),type:typeKey(c),minutes:c.minutes,
              gap:c.proj!=null&&c.line!=null?Math.abs(c.proj-c.line):null});
          });
        });
      });
      fill();render();
    }).catch(function(){ $("kpis").innerHTML='<div class="lt-kpi"><small>Could not load the leans</small><b>Try again</b></div>'; });
  }
  function fill(){
    var dates=[],teams={};ALL.forEach(function(c){if(dates.indexOf(c.date)<0)dates.push(c.date);teams[c.team]=1});
    dates.sort().reverse().forEach(function(d){$("f-date").insertAdjacentHTML("beforeend",'<option value="'+d+'">'+esc(day(d))+'</option>')});
    TYPES.forEach(function(t){$("f-type").insertAdjacentHTML("beforeend",'<option value="'+t[0]+"|"+t[1]+'">'+esc(typeName(t[0]+"|"+t[1]))+(isBest({market:t[0],side:t[1]})?" (Best Lean)":"")+'</option>')});
    Object.keys(teams).sort(function(a,b){return nick(a).localeCompare(nick(b))}).forEach(function(t){$("f-team").insertAdjacentHTML("beforeend",'<option value="'+esc(t)+'">'+esc(nick(t))+'</option>')});
    PRICES.forEach(function(p){$("f-price").insertAdjacentHTML("beforeend",'<option value="'+p[0]+'">'+esc(p[1])+'</option>')});
    ["f-date","f-type","f-res","f-team","f-home","f-rank","f-price"].forEach(function(id){$(id).addEventListener("change",render)});
    $("f-player").addEventListener("input",render);
    $("f-reset").addEventListener("click",function(){["f-date","f-type","f-res","f-team","f-home","f-rank","f-price","f-player"].forEach(function(id){$(id).value=""});render()});
    $("f-csv").addEventListener("click",csv);
    document.querySelectorAll(".lt-all th[data-k]").forEach(function(th){th.addEventListener("click",function(){var k=th.getAttribute("data-k");sortDir=sortK===k?-sortDir:-1;sortK=k;render()})});
  }
  function filtered(){
    var f={date:$("f-date").value,type:$("f-type").value,res:$("f-res").value,team:$("f-team").value,home:$("f-home").value,rank:$("f-rank").value,price:$("f-price").value,player:$("f-player").value.trim().toLowerCase()};
    return ALL.filter(function(c){
      if(f.date&&c.date!==f.date)return false;
      if(f.type==="best"&&!c.best)return false;if(f.type==="other"&&c.best)return false;if(f.type&&f.type.indexOf("|")>0&&c.type!==f.type)return false;
      if(f.res==="pend"&&c.result)return false;if((f.res==="W"||f.res==="L")&&c.result!==f.res)return false;
      if(f.team&&c.team!==f.team)return false;
      if(f.home==="home"&&!c.home)return false;if(f.home==="road"&&c.home)return false;
      if(f.rank&&String(c.rank)!==f.rank)return false;
      if(f.price&&priceKey(c.price)!==f.price)return false;
      if(f.player&&c.player.toLowerCase().indexOf(f.player)<0)return false;
      return true;
    });
  }
  function tally(list){var w=0,l=0,un=0,p=0;list.forEach(function(c){if(c.result==="W")w++;else if(c.result==="L")l++;else if(c.result)p++;if(c.units!=null)un+=c.units});return{w:w,l:l,u:Math.round(un*100)/100,n:w+l,all:list.length,pend:list.filter(function(c){return !c.result}).length}}
  function rowHtml(label,t,setter){
    var pct=t.n?Math.round(t.w/t.n*100):0;
    return '<tr class="click" data-set="'+esc(setter)+'"><td>'+label+'</td><td class="n">'+t.w+"-"+t.l+'</td><td class="n">'+(t.n?pct+"%":"")+'<span class="bar" style="width:'+(t.n?Math.max(2,pct*0.5):0)+'px"></span></td><td class="n '+uc(t.u)+'">'+u(t.u)+'</td></tr>';
  }
  function box(title,rows){return '<div class="lt-box"><h2>'+esc(title)+'</h2><table><thead><tr><th></th><th class="n">Record</th><th class="n">Win %</th><th class="n">Units</th></tr></thead><tbody>'+rows+'</tbody></table></div>'}
  function render(){
    var L=filtered(),T=tally(L),B=tally(L.filter(function(c){return c.best})),O=tally(L.filter(function(c){return !c.best}));
    var nights={};L.forEach(function(c){nights[c.date]=1});
    $("kpis").innerHTML=
      '<div class="lt-kpi"><small>Record</small><b>'+T.w+"-"+T.l+'</b><span class="'+uc(T.u)+'">'+u(T.u)+'</span> <span>&middot; '+T.n+' graded</span></div>'+
      '<div class="lt-kpi"><small>Win rate</small><b>'+(T.n?Math.round(T.w/T.n*100)+"%":"&ndash;")+'</b><span>'+Object.keys(nights).length+' nights</span></div>'+
      '<div class="lt-kpi"><small>Best Leans</small><b>'+B.w+"-"+B.l+'</b><span class="'+uc(B.u)+'">'+u(B.u)+'</span></div>'+
      '<div class="lt-kpi"><small>All other leans</small><b>'+O.w+"-"+O.l+'</b><span class="'+uc(O.u)+'">'+u(O.u)+'</span></div>'+
      (T.pend?'<div class="lt-kpi"><small>Not graded yet</small><b>'+T.pend+'</b><span>graded tomorrow morning</span></div>':"");
    var by=function(keyFn,list){var m={};list.forEach(function(c){var k=keyFn(c);if(k==null||k==="")return;(m[k]=m[k]||[]).push(c)});return m};
    var out="";
    var bt=by(function(c){return c.type},L);
    out+=box("By lean type",TYPES.map(function(t){var k=t[0]+"|"+t[1];return bt[k]?rowHtml(esc(typeName(k))+(isBest({market:t[0],side:t[1]})?'<span class="best">BEST</span>':""),tally(bt[k]),"f-type="+k):""}).join(""));
    var bd=by(function(c){return c.date},L);
    out+=box("By night",Object.keys(bd).sort().reverse().map(function(d){return rowHtml(esc(day(d)),tally(bd[d]),"f-date="+d)}).join(""));
    var bp=by(function(c){return priceKey(c.price)},L);
    out+=box("By price",PRICES.map(function(p){return bp[p[0]]?rowHtml(esc(p[1]),tally(bp[p[0]]),"f-price="+p[0]):""}).join(""));
    var br=by(function(c){return c.rank},L);
    out+=box("By rank in the game",[1,2,3,4,5].map(function(r){return br[r]?rowHtml("#"+r+" lean in its game",tally(br[r]),"f-rank="+r):""}).join(""));
    var bh=by(function(c){return c.home?"home":"road"},L);
    out+=box("Home or road player",["home","road"].map(function(h){return bh[h]?rowHtml(h==="home"?"Home players":"Road players",tally(bh[h]),"f-home="+h):""}).join(""));
    var gb=function(c){if(c.gap==null)return "";var g=c.gap;return g<1.5?"g1":g<3?"g2":"g3"};
    var bg=by(gb,L),GL={g1:"Leo within 1.5 of the line",g2:"Leo 1.5 to 3 off the line",g3:"Leo 3 or more off the line"};
    out+=box("How far Leo is from the line",["g1","g2","g3"].map(function(g){return bg[g]?rowHtml(GL[g],tally(bg[g]),""):""}).join(""));
    var bm=by(function(c){if(c.minutes==null)return "";return c.minutes<20?"m1":c.minutes<30?"m2":"m3"},L),ML={m1:"Under 20 minutes a game",m2:"20 to 29 minutes",m3:"30 or more minutes"};
    out+=box("By player minutes",["m1","m2","m3"].map(function(m){return bm[m]?rowHtml(ML[m],tally(bm[m]),""):""}).join(""));
    var tm=by(function(c){return c.team},L);
    out+=box("By team (most leans first)",Object.keys(tm).sort(function(a,b){return tm[b].length-tm[a].length}).slice(0,12).map(function(t){return rowHtml(esc(nick(t)),tally(tm[t]),"f-team="+t)}).join(""));
    $("breakdowns").innerHTML=out;
    document.querySelectorAll("#breakdowns tr.click").forEach(function(tr){tr.addEventListener("click",function(){var s=tr.getAttribute("data-set");if(!s)return;var a=s.split("=");$(a[0]).value=a.slice(1).join("=");render();window.scrollTo({top:$("filters").offsetTop-10,behavior:"smooth"})})});
    var rows=L.slice().sort(function(a,b){var x=a[sortK],y=b[sortK];if(sortK==="date"){if(a.date!==b.date)return (a.date<b.date?-1:1)*sortDir;return (a.game<b.game?-1:a.game>b.game?1:a.rank-b.rank)}if(x==null)x=-1e9;if(y==null)y=-1e9;return (x<y?-1:x>y?1:0)*sortDir});
    $("all-h").textContent="Every lean ("+rows.length+")";
    $("rows").innerHTML=rows.map(function(c){
      var res=c.result==="W"?'<span class="won">Won</span>':c.result==="L"?'<span class="lost">Lost</span>':c.result==="P"?"Push":c.result==="void"?"Void":'<span class="dim">Tonight</span>';
      return '<tr><td>'+esc(day(c.date).replace(/^\\w+, /,""))+'</td><td class="hide-m"><a href="'+esc(c.url)+'">'+esc(c.game)+'</a></td><td><b>'+esc(c.player)+'</b> <span class="dim">'+esc(nick(c.team))+'</span>'+(c.best?'<span class="best">BEST</span>':"")+'<br><span class="dim">'+(c.side==="over"?"Over":"Under")+" "+esc(c.line)+" "+esc(MK[c.market]||c.market)+'</span></td><td class="n hide-m">#'+c.rank+'</td><td class="n">'+esc(pr(c.price))+'</td><td class="n">'+esc(c.proj)+'</td><td class="n">'+(c.actual!=null?esc(c.actual):"&ndash;")+'</td><td class="n">'+res+'</td><td class="n '+(c.units!=null?uc(c.units):"")+'">'+(c.units!=null?u(c.units):"&ndash;")+'</td></tr>';
    }).join("");
  }
  function csv(){
    var L=filtered(),head=["night","game","player","team","home_or_road","lean","line","price","leo","final","result","units","rank_in_game","best_lean","minutes"];
    var q=function(v){v=v==null?"":String(v);return /[",\\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
    var lines=[head.join(",")].concat(L.map(function(c){return [c.date,c.game,c.player,nick(c.team),c.home?"home":"road",(c.side==="over"?"Over ":"Under ")+MK[c.market],c.line,c.price,c.proj,c.actual,c.result,c.units,c.rank,c.best?"yes":"no",c.minutes].map(q).join(",")}));
    var a=document.createElement("a");a.href=URL.createObjectURL(new Blob([lines.join("\\n")],{type:"text/csv"}));a.download="leo-nba-leans.csv";document.body.appendChild(a);a.click();a.remove();
  }
  load();
})();
</script>
</body>
</html>
`;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html);
console.log(`lean tracker: wrote ${path.relative(ROOT, OUT)}`);
