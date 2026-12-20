/**
 * Leo NBA results page: shared First Light Executive Scorecard renderer
 * for scripts/build-nba-results-page.js (Node) and /nba/results/ (browser).
 *
 *   render(doc, { team, date, mode, all, nick, signup, teamUrl }) -> HTML for #app
 */
(function () {
'use strict';

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sgn = v => v == null ? "" : v === 0 ? "PK" : (v > 0 ? "+" : "") + v;
const u = v => (v > 0 ? "+" : v < 0 ? "-" : "") + Math.abs(+v).toFixed(2) + "u";
const uCls = v => (+v) > 0.004 ? "pos" : (+v) < -0.004 ? "neg" : "flat";
const pct = p => Math.round(p * 100) + "%";
const dayLong = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const dayShort = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const rec = c => c.w + "-" + c.l + (c.p ? "-" + c.p : "");
const nbaLogo = c => "https://a.espncdn.com/i/teamlogos/nba/500/" + encodeURIComponent(String(c || "").toLowerCase()) + ".png";
const STATIC_DAYS = 21;
const REASON_HELP = {
  injury_input: "Leo had the wrong players in or out.",
  market_knew: "The line moved away from Leo before tip, and was right to.",
  overtime: "Level after regulation, settled in overtime.",
  blowout: "A runaway that the line missed about as badly.",
  variance: "The line missed by about as much as Leo, within 3 points. Shooting and luck.",
  model_error: "The line was closer than Leo by more than 3 points. These drive model changes."
};

function make(nick) {
  const N = c => esc(nick(c));
  const the = c => "the " + N(c);
  function finalWords(g) {
    const hw = g.hs > g.as, w = hw ? g.home : g.away, l = hw ? g.away : g.home;
    return "The " + N(w) + " beat " + the(l) + " " + Math.max(g.hs, g.as) + " to " + Math.min(g.hs, g.as) + (g.ot ? " in overtime" : "");
  }
  function leoRead(g) {
    const fav = g.p_home >= .5 ? g.home : g.away, p = Math.max(g.p_home, 1 - g.p_home), by = Math.abs(g.leo_spread);
    return "Leo pre-tip: <b>" + N(fav) + " " + (Math.round(p * 100) === 50 ? (p * 100).toFixed(1) + "%" : pct(p)) + "</b>" + (by ? " (by " + by + ")" : " (even)");
  }
  function dkRead(g) {
    if (g.mkt_spread == null) return "No DraftKings line saved";
    if (g.mkt_spread === 0) return "DK pick'em";
    return "DK " + N(g.mkt_spread < 0 ? g.home : g.away) + " -" + Math.abs(g.mkt_spread);
  }

  function kpiCard(label, big, unitBadge, sub, tone) {
    return '<article class="kpi-card' + (tone ? ' ' + tone : '') + '">' +
      '<span class="kpi-lab">' + label + '</span>' +
      '<div class="kpi-top"><span class="kpi-big">' + big + '</span>' + (unitBadge || '') + '</div>' +
      '<span class="kpi-sub">' + sub + '</span></article>';
  }

  function gameRow(g) {
    const teamLine = (c, sc, w) => '<div class="gm-team' + (w ? " w" : "") + '"><span class="gm-team-id"><img class="gm-logo" src="' + nbaLogo(c) + '" alt="" width="22" height="22" loading="lazy"><span>' + N(c) + '</span></span><b>' + sc + '</b></div>';
    const p = g.pick, lt = g.lotto, mk = r => r === "win" ? "&#10004;" : r === "loss" ? "&#10008;" : "&#8213;";
    const tone = p
      ? (" has-call" + (p.result === "win" ? " call-win" : p.result === "loss" ? " call-loss" : ""))
      : lt ? " has-call call-lotto" : "";
    const callHtml = p
      ? '<div class="call-pill ' + (p.result === "win" ? "ok" : p.result === "loss" ? "no" : "") + '"><span class="cp-left"><span class="cp-mk">' + mk(p.result) + '</span><span class="cp-txt"><small>Leo Pick</small><strong>' + N(p.team) + ' ML ' + sgn(p.price) + '</strong></span></span><span class="cp-u">' + u(p.units) + '</span></div>'
      : lt
      ? '<div class="call-pill lotto ' + (lt.result === "win" ? "ok" : lt.result === "loss" ? "no" : "") + '"><span class="cp-left"><span class="cp-mk">' + mk(lt.result) + '</span><span class="cp-txt"><small>Value Dog / Lotto (separate)</small><strong>' + N(lt.team) + ' ML ' + sgn(lt.price) + '</strong></span></span><span class="cp-u">' + u(lt.units) + '</span></div>'
      : '<div class="call-pill none"><span>No Leo Pick</span></div>';

    const tags = [];
    if (g.upset) tags.push('<span class="gr-tag upset">Upset' + (g.upset.leo_saw_it ? " &middot; Leo saw it" : "") + "</span>");
    if (g.ot) tags.push('<span class="gr-tag">Overtime</span>');

    return '<article class="gm-card' + tone + '" data-away="' + esc(g.away) + '" data-home="' + esc(g.home) + '">' +
      '<div class="gm-top"><div class="gm-teams">' + teamLine(g.away, g.as, g.as > g.hs) + teamLine(g.home, g.hs, g.hs > g.as) + '</div><div class="gm-calls">' + callHtml + '</div></div>' +
      '<div class="gm-notes">' +
        '<p>' + leoRead(g) + ' <span class="' + (g.leo_right ? "ok" : "no") + '">' + (g.leo_right ? "&#10004; Right" : "&#10008; Wrong") + '</span> <span class="dim">&middot; ' + dkRead(g) + '</span></p>' +
        (g.miss ? '<p><span class="reason r-' + esc(g.miss.reason) + '">' + esc(g.miss.label) + '</span>' + esc(g.miss.evidence) + '</p>' : '') +
      '</div>' +
      '<div class="gm-foot">' + tags.join("") + '<a href="' + esc(g.url) + '">Game analysis &rarr;</a></div></article>';
  }

  function dayBlock(d, open, team, callsOnly) {
    let games = d.games;
    if (team) games = games.filter(g => g.away === team || g.home === team);
    if (callsOnly) games = games.filter(g => g.pick || g.lotto);
    if (!games.length) return "";
    const order = games.filter(g => g.pick).concat(games.filter(g => !g.pick && g.lotto)).concat(games.filter(g => !g.pick && !g.lotto));
    const right = games.filter(g => g.leo_right).length;
    const callsTxt = d.calls.n ? "Leo Picks " + rec(d.calls) + " (" + u(d.calls.units) + ")" : "No Leo Pick";
    return '<details class="day" id="d-' + d.date + '" data-date="' + d.date + '"' + (open ? " open" : "") + '><summary><span class="day-date">' + esc(dayLong(d.date)) + '</span><span class="day-sum">' +
      (team || callsOnly ? games.length + (games.length === 1 ? " game" : " games") + (d.calls.n && callsOnly ? " &middot; " + callsTxt : "") : callsTxt + " &middot; winners " + right + "/" + games.length) +
      '</span></summary><div class="day-body">' + order.map(gameRow).join("") +
      (team || callsOnly ? "" : '<p class="day-line">Running Leo Picks after this night: <b>' + rec(d.running) + ", " + u(d.running.units) + '</b></p>') +
      "</div></details>";
  }

  function ensembleDrawer(doc) {
    const E = doc.ensemble;
    if (!E) return "";
    const early = E.n < 50 ? E.n + " of 50 graded" : E.n + " graded";
    const inner = !E.n
      ? '<p class="small dim" style="margin:0">No graded calls yet. First ensemble reads grade the morning after they go out.</p>'
      : '<p class="small dim" style="margin:0 0 10px">Simple average of Leo (single), Elo, and Efficiency models using the exact same injury report and tip lock. Tracked separately from Leo Picks.</p>' +
        '<div class="kpi-grid">' +
          kpiCard("Ensemble Winners", E.right + " of " + E.n, '<span class="kpi-unit flat">' + Math.round((E.right / E.n) * 100) + '%</span>', "Leo (single) " + E.single_right + " of " + E.n + " &middot; " + early, "accent") +
          kpiCard("Ensemble Picks", E.picks.n ? rec(E.picks) : "0-0", '<span class="kpi-unit ' + uCls(E.picks.units || 0) + '">' + u(E.picks.units || 0) + '</span>', "Same rule as Leo Picks", "") +
          kpiCard("Average Margin Miss", E.miss != null ? E.miss + " pts" : "n/a", "", "Leo (single) <b>" + (E.single_miss != null ? E.single_miss + " pts" : "n/a") + "</b>", "") +
        '</div>' +
        '<div class="tbl-wrap" style="margin-top:12px"><table><thead><tr><th>Method (' + E.n + ' games)</th><th class="n">Straight-Up</th><th class="n">Avg Margin Miss</th><th class="n">Brier</th></tr></thead><tbody>' +
          [
            ["Leo (single)", E.single_right, E.single_miss, E.single_brier],
            ["Elo model", E.elo_right, E.elo_miss, E.elo_brier],
            ["Efficiency model", E.eff_right, E.eff_miss, E.eff_brier],
            ["Ensemble (average of all 3)", E.right, E.miss, E.brier]
          ].filter(r => r[1] != null).map(([nm, w, ms, br]) =>
            '<tr><td><b>' + nm + '</b></td><td class="n">' + w + '-' + (E.n - w) + ' (' + Math.round(w / E.n * 100) + '%)</td><td class="n">' + (ms != null ? ms.toFixed(2) + ' pts' : 'n/a') + '</td><td class="n">' + (br != null ? br.toFixed(4) : 'n/a') + '</td></tr>'
          ).join("") +
        '</tbody></table></div>';
    return '<details class="an-drawer" id="ensemble"><summary>Ensemble Model Comparison (Leo + Elo + Efficiency)</summary><div class="an-drawer-body">' + inner + '</div></details>';
  }

  function learningDrawer(doc) {
    const L = doc.learning, T = L.tally;
    const rows = L.order.map(r => '<tr><td><span class="reason r-' + r + '">' + esc(L.labels[r]) + '</span><span class="small dim">' + esc(REASON_HELP[r] || "") + '</span></td><td class="n">' + (T.this_week[r] || 0) + '</td><td class="n">' + (T.last_week[r] || 0) + '</td><td class="n">' + (T.season[r] || 0) + '</td></tr>').join("");
    const st = { testing: "Testing", measuring: "Measuring", next: "Next test", proposed: "Proposed", adopted: "Adopted", rejected: "Rejected" };
    const tests = (L.tests || []).map(t => '<li><span class="t-status t-' + esc(t.status) + '">' + esc(st[t.status] || t.status) + '</span> <b>' + esc(t.title) + '</b>' + (t.result ? " &mdash; " + esc(t.result) : "") + '</li>').join("");
    return '<details class="an-drawer"><summary>Why Leo Misses &amp; Active Model Tests</summary><div class="an-drawer-body">' +
      '<p class="small dim" style="margin:0 0 8px">Every miss receives one data-backed reason from the box score, injury report, and closing DraftKings line. ' + esc(L.trend) + '</p>' +
      '<div class="tbl-wrap"><table><thead><tr><th>Miss Reason</th><th class="n">This Wk</th><th class="n">Last Wk</th><th class="n">Season</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      (tests ? '<h3 class="learn-h3">Changes under test</h3><ul class="tests">' + tests + '</ul>' : "") +
      '<p class="small dim" style="margin:10px 0 0">' + esc(L.rule || "Changes are made one at a time, each backed by a backtest.") + '</p></div></details>';
  }

  function render(doc, opts) {
    opts = opts || {};
    const S = doc.season, P = S.picks, PC = doc.prop_calls || null, LT = doc.lotto || null;
    const team = opts.team || "", date = opts.date || "", callsOnly = opts.mode === "calls";
    let days = doc.days;
    if (date) days = days.filter(d => d.date === date);
    const limited = !opts.all && !team && !date && !callsOnly && days.length > STATIC_DAYS;
    const list = limited ? days.slice(0, STATIC_DAYS) : days;

    // 4-card Primary Executive Scorecard
    const winPct = S.games ? Math.round((S.right / S.games) * 100) : 0;
    const pcRec = PC && PC.graded ? (PC.won + "-" + PC.lost + (PC.push ? "-" + PC.push : "")) : "0-0";
    const pcSample = PC ? (PC.graded ? (PC.graded < 50 ? PC.graded + " of 50 graded" : PC.graded + " graded") : (PC.picks ? PC.picks + " pending" : "0 of 50 graded")) : "";
    const ltSince = LT && LT.since ? esc(dayShort(LT.since).replace(/^\w+, /, "")) : "Dec 4";
    const ltRec = LT && LT.n ? rec(LT) : "0-0";
    const ltSample = LT ? (LT.n ? (LT.n < 50 ? LT.n + " of 50 graded" : LT.n + " graded") : "0 of 50 graded · since " + ltSince) : "Separate tracker";

    const kpiHtml = '<section class="kpi-grid" aria-label="NBA running record">' +
      kpiCard("Leo Picks (ML) &middot; since " + esc(dayShort(P.from).replace(/^\w+, /, "")), P.n ? rec(P) : "0-0",
        '<span class="kpi-unit ' + uCls(P.units || 0) + '">' + u(P.units || 0) + '</span>',
        (P.n < 50 ? P.n + " of 50 graded calls" : P.n + " graded calls") + " &middot; 65%+ fav (-230 to -115, guarded)", "navy") +
      (PC ? kpiCard("Player Leans &middot; since Dec 16", pcRec,
        '<span class="kpi-unit ' + uCls(PC.units || 0) + '">' + u(PC.units || 0) + '</span>',
        pcSample + ' &middot; <a href="#prop-calls">every lean, day by day</a>', PC.units > 0.004 ? "good" : PC.units < -0.004 ? "bad" : "accent") : "") +
      kpiCard("Value Dog / Lotto (Retired)", ltRec,
        '<span class="kpi-unit ' + uCls((LT && LT.units) || 0) + '">' + u((LT && LT.units) || 0) + '</span>',
        ltSample + " &middot; Dec 4&ndash;8 archive", "accent") +
      kpiCard("Straight-Up Winners", S.games ? (S.right + "-" + (S.games - S.right)) : "0-0",
        '<span class="kpi-unit ' + (winPct >= 60 ? "pos" : "flat") + '">' + winPct + '%</span>',
        "<b>" + S.right + " of " + S.games + "</b> vs market fav " + S.mkt_right + "/" + S.mkt_games, "") +
      '</section>';

    // Separate logs strip (Official Prop Calls log + Value Dog / Lotto archive)
    const propCard = (() => {
      if (!PC || team || date) return "";
      // Leo's player leans: record, Best Lean record, by type, then every graded day (Lynold, Dec 20:
      // "where on the website i click to see our previous day's leans or even so where do i see the record").
      const MK = { pts: "points", reb: "rebounds", ast: "assists", pra: "points + rebounds + assists" };
      const isBest = c => (c.market === "reb" && c.side === "under") || (c.market === "ast" && c.side === "under") || (c.market === "pra" && c.side === "over");
      const tally = list => { let w = 0, l = 0, un = 0; list.forEach(c => { if (c.result === "W") w++; else if (c.result === "L") l++; if (c.units != null) un += c.units; }); return { w: w, l: l, un: Math.round(un * 100) / 100, n: w + l }; };
      const recTxt = t => t.w + "-" + t.l + ' <span class="kpi-unit ' + uCls(t.un) + '">' + u(t.un) + '</span>';
      const all = (PC.days || []).flatMap(d => (d.calls || []).map(c => ({ date: d.date, ...c })));
      const graded = all.filter(c => c.result === "W" || c.result === "L" || c.result === "P" || c.result === "void");
      const best = tally(graded.filter(isBest));
      const types = [["reb", "under"], ["ast", "under"], ["pra", "over"], ["pts", "under"], ["pts", "over"], ["reb", "over"], ["ast", "over"], ["pra", "under"]].map(([m, sd]) => {
        const t = tally(graded.filter(c => c.market === m && c.side === sd));
        if (!t.n) return "";
        const b = isBest({ market: m, side: sd });
        return '<tr' + (b ? ' style="font-weight:700"' : '') + '><td>' + (sd === "over" ? "Over" : "Under") + " " + esc(MK[m]) + (b ? ' <span style="background:#C9A84C;color:#111;border-radius:6px;padding:1px 6px;font-size:.72rem">BEST LEAN</span>' : '') + '</td><td class="n">' + t.w + "-" + t.l + '</td><td class="n">' + u(t.un) + '</td></tr>';
      }).join("");
      const days = (PC.days || []).slice().reverse().filter(d => (d.calls || []).some(c => c.result));
      const pending = (PC.days || []).filter(d => (d.calls || []).length && (d.calls || []).every(c => !c.result));
      const dayHtml = days.map((d, i) => {
        const t = tally(d.calls || []);
        const rows = (d.calls || []).slice().sort((a, b) => (isBest(b) - isBest(a)) || ((b.lean_score || 0) - (a.lean_score || 0))).map(c => {
          const res = c.result === "W" ? '<span class="ok">Won</span>' : c.result === "L" ? '<span class="no">Lost</span>' : c.result === "P" ? "Push" : c.result === "void" ? "Void" : "Pend.";
          return '<tr><td><b>' + esc(c.player) + '</b> <span class="dim">' + N(c.team || "") + '</span>' + (isBest(c) ? ' <span style="color:#8A6816;font-weight:800;font-size:.72rem">BEST</span>' : '') + '<br><span class="dim">' + (c.side === "over" ? "Over" : "Under") + ' ' + esc(c.line) + ' ' + esc(MK[c.market] || c.market) + '</span></td><td class="n">' + sgn(c.price) + '</td><td class="n">' + esc(c.proj) + '</td><td class="n">' + (c.actual != null ? esc(c.actual) : "&mdash;") + '</td><td class="n">' + res + '</td><td class="n">' + (c.units != null ? u(c.units) : "&mdash;") + '</td></tr>';
        }).join("");
        return '<details class="sep-log"' + (i === 0 ? ' open' : '') + '><summary>' + esc(dayShort(d.date)) + ': ' + recTxt(t) + '</summary><div class="sep-tbl-wrap"><table class="mini-tbl"><thead><tr><th>Player &amp; lean</th><th class="n">Price</th><th class="n">Leo</th><th class="n">Final</th><th class="n">Result</th><th class="n">Units</th></tr></thead><tbody>' + rows + '</tbody></table></div></details>';
      }).join("");
      const pendN = pending.reduce((n, d) => n + d.calls.length, 0);
      return '<article class="sep-card" id="prop-calls" style="grid-column:1/-1"><div class="sep-head"><span class="sep-lab">Leo&rsquo;s player leans &middot; since Dec 16</span><span><a class="sep-link" href="/nba/leans/" style="margin-right:12px">Lean tracker: filter every lean &rarr;</a><a class="sep-link" href="/nba/tools/player-props/">Tonight&rsquo;s leans &rarr;</a></span></div>' +
        '<div class="sep-stat"><span class="sep-rec">' + pcRec + '</span><span class="kpi-unit ' + uCls(PC.units || 0) + '">' + u(PC.units || 0) + '</span><span class="sep-sample">' + pcSample + '</span></div>' +
        (best.n ? '<p class="sep-desc"><b>Best Leans: ' + recTxt(best) + '</b> (rebounds unders, assists unders, points + rebounds + assists overs).</p>' : '') +
        '<p class="sep-desc">Every lean is posted before tip and graded the next morning at 1 unit, wins and misses.' + (pendN ? ' Tonight&rsquo;s ' + pendN + ' leans are on the <a href="/nba/tools/player-props/">player props page</a> and get graded tomorrow.' : '') + '</p>' +
        (types ? '<div class="sep-tbl-wrap"><table class="mini-tbl"><thead><tr><th>Lean type</th><th class="n">Record</th><th class="n">Units</th></tr></thead><tbody>' + types + '</tbody></table></div>' : '') +
        dayHtml +
        '</article>';
    })();

    const lottoCard = (() => {
      if (!LT || team || date) return "";
      const items = LT.items || [];
      const body = items.map(x => {
        const res = x.result === "win" ? '<span class="ok">Won</span>' : x.result === "loss" ? '<span class="no">Lost</span>' : "Push";
        return '<tr><td>' + esc(x.date.slice(5)) + '</td><td><a href="' + esc(x.url) + '">' + N(x.away) + ' @ ' + N(x.home) + '</a></td><td><b>' + N(x.team) + ' ' + sgn(x.price) + '</b></td><td class="n">' + (x.p * 100).toFixed(0) + '%</td><td class="n">+' + (x.edge * 100).toFixed(1) + '%</td><td class="n">' + res + '</td><td class="n">' + u(x.units) + '</td></tr>';
      }).join("");
      return '<article class="sep-card" id="value-lotto"><div class="sep-head"><span class="sep-lab">Value Dog / Lotto &middot; Dec 4&ndash;8 (Retired)</span><a class="sep-link" href="/nba/previews/">Tonight&rsquo;s Slate &rarr;</a></div>' +
        '<div class="sep-stat"><span class="sep-rec">' + ltRec + '</span><span class="kpi-unit ' + uCls(LT.units || 0) + '">' + u(LT.units || 0) + '</span><span class="sep-sample">' + ltSample + '</span></div>' +
        '<p class="sep-desc">Retired after Dec 8 (4-13 live, steam-trap prone). Historical Dec 4&ndash;8 plays stay on the record; Leo no longer posts plays against its projected winner.</p>' +
        (items.length ? '<details class="sep-log"><summary>Value Dog / Lotto log (' + items.length + ')</summary><div class="sep-tbl-wrap"><table class="mini-tbl"><thead><tr><th>Date</th><th>Matchup</th><th>Play</th><th class="n">Leo</th><th class="n">Edge</th><th class="n">Res</th><th class="n">Units</th></tr></thead><tbody>' + body + '</tbody></table></div></details>' : '') +
        '</article>';
    })();

    const JF = doc.juice_fade || null;
    const juiceFadeCard = (() => {
      if (!JF || team || date) return "";
      const jfSince = JF.since ? esc(dayShort(JF.since).replace(/^\w+, /, "")) : "Dec 5";
      const jfRec = JF.graded ? (JF.won + "-" + JF.lost + (JF.push ? "-" + JF.push : "")) : "0-0";
      const jfSample = JF.graded ? (JF.graded < 50 ? JF.graded + " of 50 graded" : JF.graded + " graded") : (JF.picks ? JF.picks + " pending" : "0 of 50 graded · since " + jfSince);
      const rows = (JF.days || []).slice().reverse().flatMap(d => (d.calls || []).map(c => ({ date: d.date, ...c })));
      const body = rows.map(c => {
        const mk = String(c.market || "").toUpperCase();
        const sd = c.side === "over" ? "O" : "U";
        const jSd = c.juiced_side === "over" ? "O" : "U";
        const res = c.result === "W" ? '<span class="ok">Won</span>' : c.result === "L" ? '<span class="no">Lost</span>' : c.result === "P" ? "Push" : c.result === "void" ? "Void" : "Pend.";
        return '<tr><td>' + esc(c.date.slice(5)) + '</td><td><b>' + esc(c.player) + '</b> <span class="dim">' + esc(c.team || "") + '</span> &middot; ' + sd + ' ' + esc(c.line) + ' ' + esc(mk) + ' <span class="dim">(fade ' + jSd + ' ' + sgn(c.juiced_price) + ')</span></td><td class="n">' + sgn(c.price) + '</td><td class="n">' + esc(c.proj) + '</td><td class="n">' + (c.actual != null ? esc(c.actual) : "&mdash;") + '</td><td class="n">' + res + '</td><td class="n">' + (c.units != null ? u(c.units) : "&mdash;") + '</td></tr>';
      }).join("");
      return '<article class="sep-card" id="juice-fade"><div class="sep-head"><span class="sep-lab">Prop Juice Fades (Paused after Dec 10) &middot; Dec 5&ndash;10 archive</span><a class="sep-link" href="/nba/tools/player-props/">Player Props &rarr;</a></div>' +
        '<div class="sep-stat"><span class="sep-rec">' + jfRec + '</span><span class="kpi-unit ' + uCls(JF.units || 0) + '">' + u(JF.units || 0) + '</span><span class="sep-sample">' + jfSample + '</span></div>' +
        '<p class="sep-desc">Paused effective Dec 11 after 5-10 (-4.09u) live. Historical Dec 5&ndash;10 calls stay on the public record untouched.</p>' +
        (rows.length ? '<details class="sep-log"><summary>Juice Fade log (' + rows.length + ')</summary><div class="sep-tbl-wrap"><table class="mini-tbl"><thead><tr><th>Date</th><th>Player &amp; Fade</th><th class="n">Odds</th><th class="n">Leo</th><th class="n">Act</th><th class="n">Res</th><th class="n">Units</th></tr></thead><tbody>' + body + '</tbody></table></div></details>' : '') +
        '</article>';
    })();

    const sepStrip = (propCard || juiceFadeCard || lottoCard) ? '<section class="sep-strip" aria-label="Prop calls, Juice Fades, and retired trackers">' + propCard + juiceFadeCard + lottoCard + '</section>' : "";

    const ruleStrip = (team || date) ? "" :
      '<div class="rule-strip"><b>How the record works:</b> every Leo Pick and Official Prop Call is locked before tip and graded at 1 unit each at the posted price, wins and losses.</div>';

    const opt = (v, t, sel) => '<option value="' + esc(v) + '"' + (sel ? " selected" : "") + ">" + t + "</option>";
    const filterBar = '<section class="res-bar" aria-label="Filter graded NBA games">' +
      '<div class="res-pills">' +
        '<button type="button" class="res-pill' + (!callsOnly ? " active" : "") + '" onclick="setFilter(\'mode\',\'\')">All Graded Games</button>' +
        '<button type="button" class="res-pill' + (callsOnly ? " active" : "") + '" onclick="setFilter(\'mode\',\'calls\')">Official Calls Only</button>' +
      '</div>' +
      '<div class="res-controls">' +
        '<select id="f-team" class="res-select" aria-label="Filter by team" onchange="setFilter(\'team\',this.value)">' + opt("", "All 30 teams", !team) +
          doc.teams.map(t => opt(t, N(t), team === t)).join("") + '</select>' +
        (date || team || callsOnly ? '<button class="chip-reset" type="button" onclick="clearFilters()">Reset</button>' : '') +
        (team && opts.teamUrl ? '<a class="chip-reset" href="' + esc(opts.teamUrl(team)) + '">' + N(team) + ' team page &rarr;</a>' : '') +
      '</div></section>';

    const blocks = list.map((d, i) => dayBlock(d, !!date || !!team || callsOnly || i === 0, team, callsOnly)).filter(Boolean);

    return kpiHtml +
      ruleStrip +
      sepStrip +
      filterBar +
      (blocks.length ? blocks[0] + (team || date || callsOnly ? "" : (opts.signup || "")) + blocks.slice(1).join("") : '<div class="score-empty">No graded games match this filter.</div>') +
      (limited ? '<p class="more"><button class="chip-reset" type="button" onclick="showAll()">Show earlier days (' + (days.length - STATIC_DAYS) + ' more)</button></p>' : '') +
      '<h2 class="drawers-head">Model Audit &amp; Methodology</h2>' +
      (team || date ? "" : ensembleDrawer(doc)) +
      learningDrawer(doc);
  }
  return { render, finalWords, leoRead, dkRead };
}

const api = { make, STATIC_DAYS };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else if (typeof window !== "undefined") window.NBA_RESULTS_VIEW = api;
})();
