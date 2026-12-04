/**
 * Leo NBA results page: the one renderer for the static page built at grading
 * (scripts/build-nba-results-page.js) and for the page script in the browser
 * (HO-0031, business/RESULTS_DESIGN.md section 1, DEC-20261110-30).
 *
 *   render(doc, { team, date, all, nick, today }) -> HTML for #app
 *
 * doc is data/nba/results-days.json. Team nicknames in all visible text;
 * codes only in URLs, data attributes and filter values. No dashes in copy.
 */
(function () {
'use strict';

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sgn = v => v == null ? "" : v === 0 ? "PK" : (v > 0 ? "+" : "") + v;
const u = v => (v > 0 ? "+" : "") + (+v).toFixed(2);
const unitsTxt = v => u(v) + (Math.abs(v) === 1 ? " unit" : " units");
const pct = p => Math.round(p * 100) + "%";
const dayLong = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const dayShort = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const rec = c => c.w + "-" + c.l + (c.p ? "-" + c.p : "");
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
  const title = g => N(g.away) + " at " + N(g.home);
  const link = g => '<a href="' + esc(g.url) + '">' + title(g) + "</a>";
  /** "The Thunder beat the Grizzlies 128 to 97" */
  function finalWords(g) {
    const hw = g.hs > g.as, w = hw ? g.home : g.away, l = hw ? g.away : g.home;
    return "The " + N(w) + " beat " + the(l) + " " + Math.max(g.hs, g.as) + " to " + Math.min(g.hs, g.as) + (g.ot ? " in overtime" : "");
  }
  /** "Leo had the Raptors to win (66%), by 5.5" */
  function leoRead(g) {
    const fav = g.p_home >= .5 ? g.home : g.away, p = Math.max(g.p_home, 1 - g.p_home), by = Math.abs(g.leo_spread);
    return "Leo had " + the(fav) + " to win (" + (Math.round(p * 100) === 50 ? (p * 100).toFixed(1) + "%" : pct(p)) + ")" + (by ? ", by " + by : ", close to even");
  }
  function dkRead(g) {
    if (g.mkt_spread == null) return "No DraftKings line was saved";
    if (g.mkt_spread === 0) return "DraftKings had it a pick'em";
    return "DraftKings had " + the(g.mkt_spread < 0 ? g.home : g.away) + " by " + Math.abs(g.mkt_spread);
  }
  /** One game as a small final score, Leo's pick and read beside it (results first, Nov 16 rebuild). */
  function gameRow(g) {
    const t = (c, sc, w) => '<div class="gr-t' + (w ? " w" : "") + '"><span>' + N(c) + "</span><b>" + sc + "</b></div>";
    const p = g.pick, lt = g.lotto, mk = r => r === "win" ? "&#10004;" : r === "loss" ? "&#10008;" : "&#8213;";
    const call = p
      ? '<div class="gr-call ' + (p.result === "win" ? "ok" : p.result === "loss" ? "no" : "") + '"><span class="gr-mk">' + mk(p.result) + '</span><span><small>Leo Pick</small><span class="nw">' + N(p.team) + " ML " + sgn(p.price) + '</span><em>' + (p.result === "win" ? "Won " : p.result === "loss" ? "Lost " : "Push ") + u(p.units) + "u</em></span></div>"
      : lt
      ? '<div class="gr-call lotto ' + (lt.result === "win" ? "ok" : lt.result === "loss" ? "no" : "") + '"><span class="gr-mk">' + mk(lt.result) + '</span><span><small>Value Dog / Lotto (separate)</small><span class="nw">' + N(lt.team) + " ML " + sgn(lt.price) + '</span><em>' + (lt.result === "win" ? "Won " : lt.result === "loss" ? "Lost " : "Push ") + u(lt.units) + "u</em></span></div>"
      : '<div class="gr-call none-call"><span>No Leo Pick</span></div>';
    const tags = [];
    if (g.upset) tags.push('<span class="gr-tag">Upset' + (g.upset.leo_saw_it ? ", Leo saw it" : "") + "</span>");
    if (g.ot) tags.push('<span class="gr-tag">Overtime</span>');
    return '<article class="gr" data-away="' + esc(g.away) + '" data-home="' + esc(g.home) + '"><div class="gr-main"><div class="gr-score">' +
      t(g.away, g.as, g.as > g.hs) + t(g.home, g.hs, g.hs > g.as) + "</div>" + call + "</div>" +
      '<p class="gr-read">' + leoRead(g) + '. <span class="' + (g.leo_right ? "ok" : "no") + '">' + (g.leo_right ? "Right" : "Wrong") + "</span>.</p>" +
      (g.miss ? '<p class="gr-why"><span class="reason r-' + esc(g.miss.reason) + '">' + esc(g.miss.label) + "</span> " + esc(g.miss.evidence) + "</p>" : "") +
      '<div class="gr-foot">' + tags.join("") + '<a href="' + esc(g.url) + '">Game page</a></div></article>';
  }

  function dayBlock(d, open, team) {
    const games = team ? d.games.filter(g => g.away === team || g.home === team) : d.games;
    if (!games.length) return "";
    const order = games.filter(g => g.pick).concat(games.filter(g => !g.pick && g.lotto)).concat(games.filter(g => !g.pick && !g.lotto));
    const right = games.filter(g => g.leo_right).length;
    const callsTxt = d.calls.n ? "Leo Picks " + rec(d.calls) + ", " + u(d.calls.units) + "u" : "No Leo Pick";
    return '<details class="day" id="d-' + d.date + '" data-date="' + d.date + '"' + (open ? " open" : "") + '><summary><span class="day-date">' + esc(dayLong(d.date)) + '</span><span class="day-sum">' +
      (team ? games.length + (games.length === 1 ? " game" : " games") : callsTxt + " &middot; winner right in " + right + " of " + games.length) + "</span></summary>" +
      '<div class="day-body">' + order.map(gameRow).join("") +
      (team ? "" : '<p class="day-line">Leo Picks this season after this day: <b>' + rec(d.running) + ", " + u(d.running.units) + "u</b></p>") +
      "</div></details>";
  }

  function tiles(items) { return '<section class="rec-row">' + items.map(([l, b, s]) => '<div class="rec"><span class="lab">' + l + '</span><span class="big">' + b + '</span><span class="beat">' + s + "</span></div>").join("") + "</section>"; }

  /* Ensemble record (Lynold, 2026-11-28): its own tiles, never mixed into Leo's record. Shows "N of 50 graded" until 50 graded calls. */
  function ensemble(doc) {
    const E = doc.ensemble;
    if (!E) return "";
    const early = E.n < 50 ? E.n + " of 50 graded." : E.n + " graded.";
    const head = '<h2 class="sub-h" id="ensemble" style="margin:18px 0 8px">Ensemble record</h2>' +
      '<p class="sec-p">The ensemble is the simple average of three models: Leo (single), an Elo model and an Efficiency model, each read at the same time with the same injury report. It is graded on its own, on the same games as Leo. Leo (single) stays the number every Leo Pick is made from.</p>';
    if (!E.n) return head + '<p class="sec-p">No graded calls yet. The first ensemble reads are graded the morning after they go out.</p>';
    return head + tiles([
      ["Ensemble winner right", E.right + " of " + E.n, "Leo (single) " + E.single_right + " of " + E.n + " on the same games. " + early],
      ["Ensemble picks", E.picks.n ? rec(E.picks) : "0-0", E.picks.n ? u(E.picks.units) + " units. Same rule as Leo Picks." : "Same rule as Leo Picks."],
      ["Average miss", E.miss != null ? E.miss + " pts" : "n/a", "Leo (single) " + (E.single_miss != null ? E.single_miss + " pts" : "n/a")]
    ]);
  }

  function learning(doc) {
    const L = doc.learning, T = L.tally;
    const rows = L.order.map(r => "<tr><td><span class=\"reason r-" + r + '">' + esc(L.labels[r]) + '</span><span class="help">' + esc(REASON_HELP[r] || "") + '</span></td><td data-l="This week">' + (T.this_week[r] || 0) + '</td><td data-l="Last week">' + (T.last_week[r] || 0) + '</td><td data-l="Season">' + (T.season[r] || 0) + "</td></tr>").join("");
    const st = { testing: "Testing", measuring: "Measuring", next: "Next test", proposed: "Proposed", adopted: "Adopted", rejected: "Rejected" };
    const tests = (L.tests || []).map(t => '<li><span class="t-status t-' + esc(t.status) + '">' + esc(st[t.status] || t.status) + "</span> <b>" + esc(t.title) + "</b>" + (t.result ? " " + esc(t.result) : "") + "</li>").join("");
    return '<details class="card learn"><summary>Why Leo misses, and what it is testing</summary>' +
      '<p class="sec-p">Every miss gets one reason, worked out from the data: the box score, the injury report Leo read, and how the DraftKings line moved. ' + esc(L.trend) + "</p>" +
      '<section class="card tbl-card"><table class="calls tally"><thead><tr><th>Reason for the miss</th><th>This week</th><th>Last week</th><th>Season</th></tr></thead><tbody>' + rows + "</tbody></table></section>" +
      (tests ? '<h3 class="sub-h">Changes under test</h3><ul class="tests">' + tests + "</ul>" : "") +
      '<p class="sec-p rule">' + esc(L.rule || "Changes are made one at a time, each backed by a backtest.") + "</p></details>";
  }

  /** opts: team (code), date (YYYY-MM-DD), all (show every day) */
  function render(doc, opts) {
    opts = opts || {};
    const S = doc.season, team = opts.team || "", date = opts.date || "";
    let days = doc.days;
    if (date) days = days.filter(d => d.date === date);
    const limited = !opts.all && !team && !date && days.length > STATIC_DAYS;
    const list = limited ? days.slice(0, STATIC_DAYS) : days;
    const opt = (v, t, sel) => '<option value="' + esc(v) + '"' + (sel ? " selected" : "") + ">" + t + "</option>";
    const filters = '<section class="filters" aria-label="Filter by team">' +
      '<div class="field"><label for="f-team">Show one team</label><select id="f-team" onchange="setFilter(\'team\',this.value)">' + opt("", "All teams", !team) +
        doc.teams.map(t => opt(t, N(t), team === t)).join("") + "</select></div>" +
      (date || team ? '<button class="chip-reset" type="button" onclick="clearFilters()">' + (team ? "Show every team" : "Show every day") + "</button>" : "") +
      (team && opts.teamUrl ? '<a class="chip-reset" style="text-decoration:none" href="' + esc(opts.teamUrl(team)) + '">Open the ' + N(team) + " team page</a>" : "") + "</section>";

    const blocks = list.map((d, i) => dayBlock(d, !!date || !!team || i === 0, team)).filter(Boolean);
    const P = S.picks;
    const PC = doc.prop_calls || null;
    const pcRec = PC && PC.graded ? (PC.won + "-" + PC.lost + (PC.push ? "-" + PC.push : "")) : "0-0";
    const pcBeat = PC
      ? (PC.graded
        ? u(PC.units) + " units since Nov 30" + (PC.graded < 50 ? ". " + PC.graded + " of 50 graded." : ".")
        : (PC.picks ? PC.picks + " pending grade · since Nov 30" : "Starts Nov 30 · REB (-135 cap)"))
      : "";
    const propSection = (() => {
      if (!PC || team || date) return "";
      const rows = (PC.days || []).slice().reverse().flatMap(d => (d.calls || []).map(c => ({ date: d.date, ...c })));
      const head = '<p class="sec-p" id="prop-calls"><b>Official NBA Prop Calls</b> (' + esc(PC.rule || "Rebounds · -135 cap · +5 pts edge · up to 3/night") + ', 1 unit each at captured DraftKings odds, kept apart from moneyline picks). <a href="/nba/tools/player-props/">Every player prop projection</a></p>';
      if (!rows.length) return head;
      const body = rows.map(c => {
        const mk = String(c.market || "").toUpperCase();
        const sd = c.side === "over" ? "Over" : "Under";
        const res = c.result === "W" ? '<span class="ok">Won &#10004;</span>' : c.result === "L" ? '<span class="no">Lost &#10008;</span>' : c.result === "P" ? "Push" : c.result === "void" ? "Void (DNP)" : "Pending";
        return '<tr><td>' + esc(c.date) + '</td><td><b>' + esc(c.player) + '</b> <span style="color:var(--text-dim)">' + esc(c.team || "") + '</span> &middot; ' + sd + ' ' + esc(c.line) + ' ' + esc(mk) + '</td><td>' + sgn(c.price) + '</td><td>' + esc(c.proj) + '</td><td>' + (c.actual != null ? esc(c.actual) : "&mdash;") + '</td><td>' + res + '</td><td>' + (c.units != null ? u(c.units) + 'u' : "&mdash;") + '</td></tr>';
      }).join("");
      return head + '<details class="day" style="margin-bottom:14px"><summary><span class="day-date">Official NBA Prop Calls log</span><span class="day-sum">' + pcRec + ', ' + u(PC.units || 0) + 'u &middot; ' + rows.length + (rows.length === 1 ? ' call' : ' calls') + '</span></summary><div class="day-body"><section class="card tbl-card"><table class="calls"><thead><tr><th>Date</th><th>Player &amp; Prop</th><th>Odds</th><th>Leo</th><th>Actual</th><th>Result</th><th>Units</th></tr></thead><tbody>' + body + '</tbody></table></section></div></details>';
    })();
    const LT = doc.lotto || null;
    const lottoSection = (() => {
      if (!LT || team || date) return "";
      const sinceTxt = LT.since ? esc(dayShort(LT.since).replace(/^\w+, /, "")) : "Dec 4";
      const sumTxt = LT.n
        ? rec(LT) + ", " + u(LT.units) + "u since " + sinceTxt + (LT.n < 50 ? " (" + LT.n + " of 50 graded)" : "")
        : "0-0, 0.00u since " + sinceTxt + " (none graded yet)";
      const head = '<p class="sec-p" id="value-lotto"><b>Value Dog / Lotto</b> (underdogs Leo rates 50% or lower with a +3% price edge at +100 to +180, kept apart from Leo Picks like parlays): <b>' + sumTxt + '</b>.</p>';
      const items = LT.items || [];
      if (!items.length) return head;
      const body = items.map(x => {
        const res = x.result === "win" ? '<span class="ok">Won &#10004;</span>' : x.result === "loss" ? '<span class="no">Lost &#10008;</span>' : "Push";
        return '<tr><td>' + esc(x.date) + '</td><td><a href="' + esc(x.url) + '">' + N(x.away) + ' at ' + N(x.home) + '</a> <span style="color:var(--text-dim)">(' + x.as + '&ndash;' + x.hs + ')</span></td><td><b>' + N(x.team) + ' ML ' + sgn(x.price) + '</b></td><td>' + (x.p * 100).toFixed(1) + '%</td><td>+' + (x.edge * 100).toFixed(1) + '%</td><td>' + res + '</td><td>' + u(x.units) + 'u</td></tr>';
      }).join("");
      return head + '<details class="day" style="margin-bottom:14px"><summary><span class="day-date">Value Dog / Lotto log</span><span class="day-sum">' + rec(LT) + ', ' + u(LT.units || 0) + 'u &middot; ' + items.length + (items.length === 1 ? ' play' : ' plays') + '</span></summary><div class="day-body"><section class="card tbl-card"><table class="calls"><thead><tr><th>Date</th><th>Game</th><th>Lotto Play</th><th>Leo</th><th>Edge</th><th>Result</th><th>Units</th></tr></thead><tbody>' + body + '</tbody></table></section></div></details>';
    })();
    return tiles([
        ["Leo Picks", P.n ? rec(P) : "0-0", P.n ? u(P.units) + " units since " + esc(dayShort(P.from).replace(/^\w+, /, "")) + (P.n < 50 ? ". " + P.n + " of 50 graded." : ".") : "Leo >50% & +3% edge"],
        ...(PC ? [["Official Prop Calls", pcRec, pcBeat]] : []),
        ["Winner right", S.games ? S.right + " of " + S.games : "0", "DraftKings favorite " + S.mkt_right + " of " + S.mkt_games]
      ]) +
      '<p class="sec-p">A <b>Leo Pick</b> is Leo&rsquo;s projected winner (&gt;50% win chance) with at least a +3% edge over DraftKings implied odds, priced between -180 and +180 (updated Dec 4 from earlier 60%/65% rules; 1 unit each at the price locked before tip). Underdogs Leo rates 50% or lower with a +3% price edge are tracked separately below as <b>Value Dog / Lotto</b> plays and never count against Leo Picks. Every game below is graded on Leo&rsquo;s last read before tip.</p>' +
      propSection +
      lottoSection +
      (team || date ? "" : ensemble(doc)) +
      filters +
      (blocks.length ? blocks[0] + (team || date ? "" : (opts.signup || "")) + blocks.slice(1).join("") : '<div class="score-empty">No graded games for this filter.</div>') +
      (limited ? '<p class="more"><button class="chip-reset" type="button" onclick="showAll()">Show earlier days (' + (days.length - STATIC_DAYS) + " more)</button></p>" : "") +
      learning(doc);
  }
  return { render, finalWords, leoRead, dkRead };
}

const api = { make, STATIC_DAYS };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else if (typeof window !== "undefined") window.NBA_RESULTS_VIEW = api;
})();
