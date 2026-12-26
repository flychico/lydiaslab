/**
 * Leo NFL results, rendered (First Light Executive Scorecard).
 *
 * One renderer for the page script on /nfl/results/ (browser) and for
 * scripts/build-nfl-results-pages.js (Node), which writes the same HTML into
 * the page and the permanent week pages /nfl/results/<season>-week-N/.
 *
 * Inputs: data/nfl/tracker.json, data/nfl/results-review.json,
 * data/nfl/learning.json. Pure: no network, filesystem or clock reads.
 */
(function () {
'use strict';

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt1 = v => String(Math.round(v * 10) / 10);
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const longDate = d => { const x = new Date(d + "T12:00:00Z"); return DAYS[x.getUTCDay()] + ", " + MONTHS[x.getUTCMonth()] + " " + x.getUTCDate(); };
const shortDate = d => { const x = new Date(d + "T12:00:00Z"); return MONTHS[x.getUTCMonth()].slice(0, 3) + " " + x.getUTCDate(); };
const rec = (w, l, p) => w + "-" + l + (p ? "-" + p : "");
const u = v => (v > 0 ? "+" : v < 0 ? "-" : "") + Math.abs(v).toFixed(2) + "u";
const uCls = v => v > 0.004 ? "pos" : v < -0.004 ? "neg" : "flat";
const cls = r => r === "W" ? "ok" : r === "L" ? "no" : "dim";
const mark = r => r === "W" ? "&#10004;" : r === "L" ? "&#10008;" : "&#8213;";
const weekSlug = (season, w) => `${season}-week-${w}`;
const nflLogo = abbr => "/img/nfl/" + encodeURIComponent(String(abbr || "")) + ".png";

const REASON = { injury_input: "Injury input", market_knew: "The market knew", overtime: "Overtime", blowout: "Blowout", variance: "Variance", model_error: "Leo&rsquo;s error", volume: "Usage", efficiency: "Efficiency" };
const REASON_HELP = { injury_input: "a quarterback Leo&rsquo;s read counted on did not play", market_knew: "the line moved away from Leo&rsquo;s side before kickoff", overtime: "tied after regulation", blowout: "decided by 21 or more, and the line missed about as badly", variance: "the closing line missed by about as much as Leo, or more", model_error: "the closing line was closer than Leo by more than 3 points", volume: "he was used more or less than Leo expected", efficiency: "his yards per attempt, carry or target were off" };
const reasonTag = r => '<span class="reason r-' + esc(r) + '">' + (REASON[r] || esc(r)) + '</span>';

function makeNick(review) {
  const N = {};
  (review.games || []).forEach(g => { N[g.away] = g.away_name; N[g.home] = g.home_name; });
  return a => N[a] || a;
}

/* ---- KPI scorecard tiles ------------------------------------------------ */
function tallyFor(rows) {
  const s = { w: 0, l: 0, p: 0 }, errs = [];
  for (const r of rows) { if (r.result === "W") s.w++; else if (r.result === "L") s.l++; else if (r.result === "P") s.p++; if (typeof r.err === "number") errs.push(Math.abs(r.err)); }
  const dec = s.w + s.l;
  return { ...s, decided: dec, win_pct: dec ? 100 * s.w / dec : null, mae: errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : null };
}

function kpiCard(label, big, unitBadge, sub, tone) {
  return '<article class="kpi-card' + (tone ? ' ' + tone : '') + '">' +
    '<span class="kpi-lab">' + label + '</span>' +
    '<div class="kpi-top"><span class="kpi-big">' + big + '</span>' + (unitBadge || '') + '</div>' +
    '<span class="kpi-sub">' + sub + '</span></article>';
}

function oldTile(label, s, note) {
  if (!s || !s.decided) return "";
  return kpiCard(esc(label), rec(s.w, s.l, s.p),
    s.win_pct != null ? '<span class="kpi-unit flat">' + s.win_pct.toFixed(0) + '%</span>' : '',
    (s.mae != null ? 'Off by <b>' + s.mae.toFixed(1) + '</b> per projection' : 'Historical rule') + (note ? ' &middot; ' + note : ''), '');
}

function marketTile(label, t, rule, tone) {
  const n = t.w + t.l + t.p;
  if (!n) return kpiCard(label, "0-0", '<span class="kpi-unit flat">0.00u</span>', rule, tone);
  const sample = n < 50 ? n + " of 50 graded calls" : n + " graded calls";
  const pct = (t.w + t.l) ? Math.round((t.w / (t.w + t.l)) * 100) + "% hit rate &middot; " : "";
  const border = tone || (t.units > 0.004 ? "good" : t.units < -0.004 ? "bad" : "accent");
  return kpiCard(label, rec(t.w, t.l, t.p), '<span class="kpi-unit ' + uCls(t.units) + '">' + u(t.units) + '</span>', pct + sample, border);
}

function records(tracker, review) {
  const T = review.three || { ml: { w: 0, l: 0, p: 0, units: 0 }, spread: { w: 0, l: 0, p: 0, units: 0 } };
  const from = shortDate(T.from || "2026-11-02");
  const comb = {
    w: (T.ml.w || 0) + (T.spread.w || 0),
    l: (T.ml.l || 0) + (T.spread.l || 0),
    p: (T.ml.p || 0) + (T.spread.p || 0),
    units: (T.ml.units || 0) + (T.spread.units || 0)
  };
  const allGames = review.games || [];
  const judged = allGames.filter(g => g.leo_right_winner != null);
  const right = judged.filter(g => g.leo_right_winner === true).length;
  const winPct = judged.length ? Math.round((right / judged.length) * 100) : 0;

  const td = tracker.summary && tracker.summary.anytime_td;
  const before = r => r.date < (T.from || "2026-11-02");
  const g = tracker.games || [];

  const now =
    marketTile("Combined Calls &middot; since " + from, comb, "ML &amp; spread combined", "navy") +
    marketTile("Moneyline Calls", T.ml, "&gt;60% Leo prob, better than -230") +
    marketTile("Spread Calls", T.spread, "1+ pt edge, both models agree") +
    kpiCard("Straight-Up Winners", right + "-" + (judged.length - right),
      '<span class="kpi-unit ' + (winPct >= 60 ? "pos" : "flat") + '">' + winPct + '%</span>',
      '<b>' + right + ' of ' + judged.length + '</b> games pre-kickoff', 'accent');

  const extra = td && td.n
    ? kpiCard("TD Probability Calibration", Math.round(td.predicted_pct) + "%",
        '<span class="kpi-unit flat">' + Math.round(td.scored_pct) + '% actual</span>',
        'Avg Leo chance vs actual rate across <b>' + td.n.toLocaleString("en-US") + '</b> players', '')
    : "";

  const older =
    oldTile("Moneyline picks, Nov 1", tallyFor(g.filter(x => x.model_version !== "leo-nflml-v1" && x.date >= "2026-11-01" && before(x))), "above 60%, no price limit yet") +
    oldTile("Winner picks, Sep 27 to Oct 11", tallyFor(g.filter(x => x.model_version !== "leo-nflml-v1" && x.date < "2026-10-17")), "above 60%") +
    oldTile("Week 2 winners, retired model", tallyFor(g.filter(x => x.model_version === "leo-nflml-v1")), "every game") +
    oldTile("Spread sides, before " + from, tallyFor((tracker.spreads || []).filter(x => x.side && before(x))), "1 point off the line");

  return { now, older, extra, comb };
}

/* ---- Ensemble comparison (in bottom analytics drawer) ------------------- */
function ensemble(E) {
  if (!E || !E.games) {
    return '<p class="small dim" style="margin:0 0 10px">Average of Leo (single), Elo, and Efficiency models. Graded from its first frozen read under Leo&rsquo;s call rules.</p>' +
      '<div class="kpi-grid">' + kpiCard("Ensemble calls", "None yet", "", "Awaiting first graded slate", "") + '</div>';
  }
  const t = (label, o) => {
    const n = o.w + o.l + o.p;
    return kpiCard(label, n ? rec(o.w, o.l, o.p) : "None yet", "", esc(E.label), "");
  };
  const p = x => x == null ? "n/a" : Math.round(100 * x) + "%";
  const f = x => x == null ? "n/a" : x.toFixed(1);
  const f3 = x => x == null ? "n/a" : x.toFixed(3);
  const methodRows = [
    ["Leo (single)", E.single_same_games],
    ["Elo model", E.elo],
    ["Efficiency model", E.eff],
    ["Ensemble (average of all 3)", E.ensemble]
  ].filter(([, d]) => d && d.winner_right != null).map(([nm, d]) => {
    const wl = (d.w != null && d.l != null) ? (d.w + "-" + d.l) : (Math.round(d.winner_right * E.games) + "-" + (E.games - Math.round(d.winner_right * E.games)));
    return '<tr><td><b>' + nm + '</b></td><td class="n">' + wl + ' (' + p(d.winner_right) + ')</td><td class="n">' + f(d.margin_miss) + ' pts</td><td class="n">' + f3(d.brier) + '</td></tr>';
  }).join("");
  const methodTable = methodRows ? '<div class="tbl-wrap" style="margin-top:12px"><table><thead><tr><th>Method (' + E.games + ' games)</th><th class="n">Straight-Up</th><th class="n">Avg Margin Miss</th><th class="n">Brier</th></tr></thead><tbody>' + methodRows + '</tbody></table></div>' : "";
  return '<p class="small dim" style="margin:0 0 10px">Simple average of three models (Leo single, Elo, Efficiency), tracked separately on the exact same frozen games.</p>' +
    '<div class="kpi-grid">' +
    t("Ensemble Moneyline", E.moneyline) +
    t("Ensemble Spread", E.spread) +
    kpiCard("Ensemble Winners (" + E.games + "g)", p(E.ensemble.winner_right), "",
      "Leo (single) <b>" + p(E.single_same_games.winner_right) + "</b> same games &middot; avg miss " + f(E.ensemble.margin_miss) + " vs " + f(E.single_same_games.margin_miss), "accent") +
    '</div>' + methodTable;
}

/* ---- What Leo is learning ----------------------------------------------- */
function learning(review, tests) {
  const T = review.tally, weeks = review.weeks.slice().sort((a, b) => Number(a) - Number(b));
  const cur = weeks[weeks.length - 1], prev = weeks[weeks.length - 2];
  const row = (kind, keys) => keys.map(k => {
    const c = (T.weeks[cur] && T.weeks[cur][kind][k]) || 0, p = prev ? ((T.weeks[prev] && T.weeks[prev][kind][k]) || 0) : null, s = T.season[kind][k] || 0;
    if (!s) return "";
    return '<tr><td>' + reasonTag(k) + '<span class="small dim">' + REASON_HELP[k] + '</span></td><td class="n">' + c + '</td><td class="n">' + (p == null ? "" : p) + '</td><td class="n">' + s + '</td></tr>';
  }).join("");
  const gameKeys = ["model_error", "variance", "blowout", "overtime", "injury_input", "market_knew"];
  const top = gameKeys.map(k => [k, T.season.games[k] || 0]).sort((a, b) => b[1] - a[1])[0];
  const total = gameKeys.reduce((n, k) => n + (T.season.games[k] || 0), 0);
  const errNow = (T.weeks[cur] && T.weeks[cur].games.model_error) || 0, errPrev = prev ? ((T.weeks[prev] && T.weeks[prev].games.model_error) || 0) : null;
  const trend = errPrev == null ? "" : " Misses that were Leo&rsquo;s own error: <b>" + errNow + "</b> in Week " + esc(cur) + ", <b>" + errPrev + "</b> in Week " + esc(prev) + ".";
  const list = tests && Array.isArray(tests.tests) ? tests.tests : [];
  const testsHtml = list.length
    ? '<h3 class="learn-h3">Changes under test</h3><ul class="learn-tests">' +
      list.map(x => '<li><span class="test-status s-' + esc(x.status) + '">' + esc(x.status) + '</span> <b>' + esc(x.title) + '</b>' + (x.result ? ' &mdash; ' + esc(x.result) : '') + '</li>').join("") + '</ul>'
    : "";
  return '<p class="small dim" style="margin:0 0 8px">Every missed game gets one data-backed reason at grading. Across ' + total + ' missed games this season the most common is <b>' + (REASON[top[0]] || "") + '</b> (' + top[1] + ').' + trend +
    ' Only misses tagged Leo&rsquo;s error drive model updates, one backtested change at a time.</p>' +
    '<div class="tbl-wrap"><table><thead><tr><th>Why the game was missed</th><th class="n">Wk ' + esc(cur) + '</th><th class="n">' + (prev ? 'Wk ' + esc(prev) : '') + '</th><th class="n">Season</th></tr></thead><tbody>' + row("games", gameKeys) + '</tbody></table></div>' + testsHtml;
}

/* ---- Game cards --------------------------------------------------------- */
function sumCalls(calls) {
  const w = calls.filter(c => c.result === "W").length, l = calls.filter(c => c.result === "L").length, p = calls.filter(c => c.result === "P").length;
  return { w, l, p, units: calls.reduce((a, c) => a + (c.units || 0), 0) };
}

function runningAfter(review) {
  const days = [...new Set(review.games.filter(g => g.three).map(g => g.date))].sort();
  const run = { w: 0, l: 0, p: 0, units: 0 }, after = {};
  for (const d of days) {
    const s = sumCalls(review.games.filter(g => g.three && g.date === d).flatMap(g => g.calls));
    run.w += s.w; run.l += s.l; run.p += s.p; run.units += s.units; after[d] = { ...run };
  }
  return after;
}

function propsGrid(props) {
  const G = { QB: 0, RB: 1, WR: 2 };
  const sorted = props.slice().sort((a, b) => (G[a.group] ?? 9) - (G[b.group] ?? 9));
  return '<details class="gm-props"><summary>Player projections on this game (' + sorted.length + ')</summary><div class="props-grid">' +
    sorted.map(p => '<div class="prop-chip"><b>' + esc(p.group) + ' ' + esc(p.player) + '</b><br>Line ' + esc(String(p.line)) +
      ' &middot; Leo ' + esc(String(p.leo)) + ' &middot; Actual <b>' + esc(String(p.actual)) + '</b> ' + esc(p.unit || "") + '</div>').join("") +
    '</div></details>';
}

function gameRow(g, tracker, nick) {
  const N = c => esc(nick(c));
  const teamLine = (c, sc) => '<div class="gm-team' + (g.winner === c ? ' w' : '') + '"><span class="gm-team-id"><img class="gm-logo" src="' + nflLogo(c) + '" alt="" width="22" height="22" loading="lazy"><span>' + N(c) + '</span></span><b>' + sc + '</b></div>';
  const MK = { ml: "Moneyline", moneyline: "Moneyline", spread: "Spread", total: "Total" };
  const word = r => r === "W" ? "Won" : r === "L" ? "Lost" : "Push";
  const hasCall = g.calls && g.calls.length > 0;
  const callSum = hasCall ? sumCalls(g.calls) : null;
  const cardTone = !hasCall ? "" : callSum.units > 0.004 ? " has-call call-win" : callSum.units < -0.004 ? " has-call call-loss" : " has-call";

  const callsHtml = hasCall
    ? g.calls.map(c => {
        let side = String(c.text || "").split(/, Leo /)[0];
        if (c.market === "ml" || c.market === "moneyline") side = side.replace(/ ([+-]\d+)$/, " ML $1");
        return '<div class="call-pill ' + cls(c.result) + '"><span class="cp-left"><span class="cp-mk">' + mark(c.result) + '</span><span class="cp-txt"><small>' + (MK[c.market] || esc(c.market)) + '</small><strong>' + esc(side) + '</strong></span></span><span class="cp-u">' + (c.units != null ? u(c.units) : word(c.result)) + '</span></div>';
      }).join("")
    : '<div class="call-pill none"><span>No official call</span></div>';

  const cleanPass = raw => {
    let s = String(raw || "").trim();
    s = s.replace(/^([A-Z]{2,3}) /, (m, c) => nick(c) + " ");
    s = s.replace(/,\s*past\s+-230\b/i, ", price heavier than -230");
    s = s.replace(/\bRef favors Home\b(?!\s+team)/g, "Ref favors Home team");
    s = s.replace(/\bRef favors Away\b(?!\s+team)/g, "Ref favors Away team");
    s = s.replace(/^below call bar$/i, "did not meet call bar");
    s = s.replace(/^models disagree$/i, "win chance and spread disagreed");
    return s;
  };
  const passes = (g.read || []).filter(x => !x.call).map(x => x.market.toLowerCase() + " (" + esc(cleanPass(x.pass)) + ")");
  const read = g.leo && g.leo.pick && g.leo.prob != null
    ? 'Leo pre-kickoff: <b>' + N(g.leo.pick) + ' ' + Math.round(g.leo.prob) + '%</b> ' + (g.leo_right_winner == null ? '' : '<span class="' + (g.leo_right_winner ? 'ok">&#10004; Right' : 'no">&#10008; Wrong') + '</span>')
    : '';
  const props = (tracker.props || []).filter(x => String(x.week) === String(g.week) && x.matchup === g.matchup);
  const tags = [];
  if (g.upset) tags.push('<span class="gr-tag upset">Upset' + (g.upset.leo_saw_it ? ' &middot; Leo saw it' : '') + '</span>');
  if (g.overtime) tags.push('<span class="gr-tag">Overtime</span>');

  return '<article class="gm-card' + cardTone + '" data-has-call="' + (hasCall ? '1' : '0') + '" data-away="' + esc(g.away) + '" data-home="' + esc(g.home) + '">' +
    '<div class="gm-top"><div class="gm-teams">' + teamLine(g.away, g.score.away) + teamLine(g.home, g.score.home) + '</div><div class="gm-calls">' + callsHtml + '</div></div>' +
    '<div class="gm-notes">' +
      (read ? '<p>' + read + (passes.length ? ' <span class="dim">&middot; Pass: ' + passes.join(", ") + '</span>' : '') + '</p>' : '') +
      (g.miss ? '<p>' + reasonTag(g.miss.reason) + esc(g.miss.evidence) + '</p>' : '') +
    '</div>' +
    (props.length ? propsGrid(props) : '') +
    '<div class="gm-foot">' + tags.join("") + (g.url ? '<a href="' + esc(g.url) + '">Game analysis &rarr;</a>' : '') + '</div></article>';
}

function dayBlock(review, tracker, date, games, open, after, nick) {
  const three = games.some(g => g.three);
  const s = sumCalls(games.flatMap(g => g.calls));
  const right = games.filter(g => g.leo_right_winner === true).length, judged = games.filter(g => g.leo_right_winner != null).length;
  const order = games.filter(g => g.calls.length).concat(games.filter(g => !g.calls.length));
  const n = s.w + s.l + s.p;
  const head = (n ? 'Calls ' + rec(s.w, s.l, s.p) + (three ? ' (' + u(s.units) + ')' : '') : 'No official calls') + ' &middot; winners ' + right + '/' + judged + (three ? '' : ' &middot; pre-Nov 2 rules');
  const run = after[date];
  return '<details class="day" data-has-calls="' + (n > 0 ? '1' : '0') + '"' + (open ? ' open' : '') + '><summary><span class="day-date">' + esc(longDate(date)) +
    '</span><span class="day-sum">' + head + '</span></summary><div class="day-body">' + order.map(g => gameRow(g, tracker, nick)).join("") +
    (three && run ? '<p class="day-line">Running season calls after this day: <b>' + rec(run.w, run.l, run.p) + ', ' + u(run.units) + '</b></p>' : '') +
    '</div></details>';
}

function weekBadges(gs) {
  const s = sumCalls(gs.flatMap(g => g.calls));
  const ups = gs.filter(g => g.upset), seen = ups.filter(g => g.upset.leo_saw_it).length;
  const right = gs.filter(g => g.leo_right_winner === true).length, judged = gs.filter(g => g.leo_right_winner != null).length;
  const n = s.w + s.l + s.p;
  const callCls = !n || !gs.some(g => g.three) ? "" : s.units > 0.004 ? " pos" : s.units < -0.004 ? " neg" : "";
  const badges = [
    '<span class="wk-badge' + callCls + '">Calls ' + rec(s.w, s.l, s.p) + (gs.some(g => g.three) && n ? ' (' + u(s.units) + ')' : '') + '</span>',
    '<span class="wk-badge">Winners ' + right + '/' + judged + '</span>',
    '<span class="wk-badge">' + gs.length + ' ' + (gs.length === 1 ? 'game' : 'games') + (ups.length ? ' &middot; ' + seen + '/' + ups.length + ' upsets seen' : '') + '</span>'
  ];
  return '<div class="wk-badges">' + badges.join("") + '</div>';
}

function weekSummaryText(gs) {
  const s = sumCalls(gs.flatMap(g => g.calls));
  const right = gs.filter(g => g.leo_right_winner === true).length, judged = gs.filter(g => g.leo_right_winner != null).length;
  return gs.length + ' games &middot; Calls ' + rec(s.w, s.l, s.p) + (gs.some(g => g.three) ? ' (' + u(s.units) + ')' : '') + ' &middot; Winners ' + right + '/' + judged;
}

function weekSection(review, tracker, w, opts = {}) {
  const nick = makeNick(review), after = runningAfter(review);
  const gs = review.games.filter(g => String(g.week) === String(w));
  if (!gs.length) return "";
  const title = opts.link ? '<a href="/nfl/results/' + weekSlug(opts.season, w) + '/">Week ' + esc(w) + '</a>' : 'Week ' + esc(w);
  let html = '<div class="wk-wrap" data-week="' + esc(w) + '"><div class="wk-head"><h2>' + title + '</h2>' + weekBadges(gs) + '</div>';
  const dates = [...new Set(gs.map(g => g.date))].sort((a, b) => b.localeCompare(a));
  dates.forEach((d, i) => {
    const dayGames = gs.filter(g => g.date === d).sort((a, b) => a.matchup.localeCompare(b.matchup));
    const autoOpen = opts.open === "all" || (!!opts.open && i === 0) || (opts.openFirstCall && dayGames.some(g => g.calls.length));
    html += dayBlock(review, tracker, d, dayGames, autoOpen, after, nick);
    if (i === 0 && opts.afterFirst) html += opts.afterFirst;
  });
  html += '</div>';
  return html;
}

function weekList(review, season, current) {
  const weeks = review.weeks.slice().sort((a, b) => Number(b) - Number(a));
  return '<nav class="wk-list" aria-label="Jump to week"><span class="lab">All weeks</span> ' + weeks.map(w =>
    String(w) === String(current) ? '<b>Wk ' + esc(w) + '</b>' : '<a href="/nfl/results/' + weekSlug(season, w) + '/">Wk ' + esc(w) + '</a>').join(" ") + '</nav>';
}

function teamOptions(review) {
  const map = new Map();
  for (const g of (review.games || [])) {
    if (g.away) map.set(g.away, g.away_name || g.away);
    if (g.home) map.set(g.home, g.home_name || g.home);
  }
  return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
}

/** Main page: interactive filter toolbar + the three latest weeks in full, then older week cards. */
function main(review, tracker, season, opts = {}) {
  const weeks = review.weeks.slice().sort((a, b) => Number(b) - Number(a));
  const show = weeks.slice(0, 3);
  const older = weeks.slice(3);
  const teams = teamOptions(review);

  const filterBar = '<section class="res-bar" aria-label="Filter graded NFL games">' +
    '<div class="res-pills">' +
      '<button type="button" class="res-pill active" data-nfl-mode="all">All Graded Games</button>' +
      '<button type="button" class="res-pill" data-nfl-mode="calls">Official Calls Only</button>' +
    '</div>' +
    '<div class="res-controls">' +
      '<select id="nfl-team-filter" class="res-select" aria-label="Filter by team"><option value="">All 32 teams</option>' +
        teams.map(([c, n]) => '<option value="' + esc(c) + '">' + esc(n) + '</option>').join("") +
      '</select>' +
      '<button type="button" id="nfl-filter-reset" class="chip-reset hidden">Reset</button>' +
    '</div></section>';

  let html = filterBar + show.map((w, i) => weekSection(review, tracker, w, { open: i === 0, openFirstCall: i === 1, link: true, season, afterFirst: i === 0 ? opts.signup : "" })).join("");
  html += '<div id="nfl-empty-msg" class="score-empty hidden">No graded games match this filter in the recent weeks. Select a specific week below to view earlier games.</div>';
  if (older.length) {
    html += '<section class="older-weeks"><h2>Earlier Weeks</h2><ul class="older-grid">' + older.map(w => {
      const gs = review.games.filter(g => String(g.week) === String(w));
      return '<li><a href="/nfl/results/' + weekSlug(season, w) + '/"><strong>Week ' + esc(w) + '</strong><span>' + weekSummaryText(gs) + '</span></a></li>';
    }).join("") + '</ul></section>';
  }
  return html;
}

function signup() {
  return '<div><b>Get the next card free before kickoff</b><p>Leo&rsquo;s official calls by email before games lock, graded publicly here win or lose.</p></div>'
    + '<form class="lydia-signup-form" data-list="free-preview" data-thanks="You are on the list. The next card arrives before the next slate.">'
    + '<input type="email" name="email" required placeholder="you@email.com" aria-label="Email address">'
    + '<input type="hidden" name="bot-field">'
    + '<button class="btn" type="submit">Send me the card</button></form>';
}

const signupBox = () => '<section class="nfl-signup" aria-label="Free card by email">' + signup() + '</section>';
const api = { signupBox, ensemble, records, learning, weekSection, weekList, main, weekSlug, longDate, signup, REASON, REASON_HELP };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else if (typeof window !== "undefined") window.NFL_RESULTS = api;
})();
