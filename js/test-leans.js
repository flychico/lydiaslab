/* Test leans panel (Lynold, 2026-12-26): nightly NBA and NFL leans, saved before each game and graded after it.
   Not official calls: no units, no record here. The running record is in the members' Lab.
   LeoTestLeans.mount(el, "nba" | "nfl", ["YYYY-MM-DD", ...]) reads data/<sport>/test-leans/<date>.json.
   Live progress comes from js/live-props.js; without it the saved list still shows. */
(function () {
  "use strict";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var MARKET = { pts: "points", reb: "rebounds", ast: "assists", pra: "points + rebounds + assists", WR_REC_YARDS: "receiving yards", QB_PASS_YARDS: "passing yards" };
  var WORD = { W: "Won", L: "Lost", P: "Push", "void": "Void" }, CLS = { W: "won", L: "lost", P: "push", "void": "push" };
  var state = new WeakMap();

  function when(iso) {
    var d = new Date(iso);
    return isNaN(d) ? "Upcoming" : "Starts " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
  }
  function dayName(date) { return new Date(date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }); }

  function status(c, lv) {
    var r = c.result || (lv && lv.gameState === "post" ? { won: "W", lost: "L", push: "P", "void": "void" }[lv.status] : null);
    if (r) {
      var n = c.result ? c.actual : lv.actual;
      return { cls: CLS[r], pct: 100, text: r === "void" ? "Void: did not play" : WORD[r] + (n != null ? ": finished with " + n : "") };
    }
    if (lv && lv.gameState === "in") {
      var past = lv.actual != null && lv.actual > c.line;
      return { cls: past ? (c.side === "over" ? "won" : "lost") : "live", pct: lv.pct || 0, text: "Live: " + (lv.actual == null ? 0 : lv.actual) + " so far, line " + c.line + (lv.clock ? ", " + lv.clock : "") };
    }
    var t = Date.parse(c.tip_utc);
    return t && Date.now() > t ? { cls: "up", pct: 0, text: "Started, waiting on the result" } : { cls: "up", pct: 0, text: when(c.tip_utc) };
  }
  function card(c, lv) {
    var s = status(c, lv), price = c.price == null ? "" : (c.price > 0 ? "+" : "") + c.price;
    return '<article class="tl-card"><div class="tl-row"><b class="tl-name">' + esc(c.player) + '</b></div>' +
      '<div class="tl-game">' + esc(c.team_name || c.team) + (c.home ? " vs " : " at ") + esc(c.opp_name || c.opp) + '</div>' +
      '<div class="tl-call">' + (c.side === "over" ? "Over " : "Under ") + esc(c.line) + " " + esc(MARKET[c.market] || "") + ' <span>' + esc(price) + '</span></div>' +
      '<div class="tl-leo">Leo projects ' + esc(c.proj) + '</div>' +
      '<div class="tl-bar"><i class="' + s.cls + '" style="width:' + s.pct + '%"></i></div>' +
      '<div class="tl-status ' + s.cls + '">' + esc(s.text) + '</div></article>';
  }
  function draw(el, sport, docs, byKey) {
    var key = window.LeoLiveProps ? (sport === "nba" ? LeoLiveProps.nbaKey : LeoLiveProps.nflKey) : null;
    var note = sport === "nba" ? "Each game&rsquo;s list is final 90 minutes before tip." : "The list is final at the day&rsquo;s first kickoff.";
    var frozen = docs.length === 1 && docs[0].frozen_list;
    el.innerHTML = '<section class="tl-box" aria-label="Test leans, not official calls"><div class="tl-head"><h2>Test leans</h2><span class="tl-tag">Not official calls</span></div>' +
      '<p class="tl-note">Saved before each game and graded the next morning, wins and losses. ' + (frozen ? "This list is shown " + esc(docs[0].frozen_list.charAt(0).toLowerCase() + docs[0].frozen_list.slice(1)) + "." : note) + '</p>' +
      docs.map(function (d) {
        return (docs.length > 1 || d.showDay ? '<h3 class="tl-day">' + esc(dayName(d.date)) + '</h3>' : "") + (d.calls.length
          ? '<div class="tl-grid">' + d.calls.map(function (c) { return card(c, byKey && key ? byKey[key(c)] : null); }).join("") + '</div>'
          : '<p class="tl-none">No test leans on the list for ' + esc(dayName(d.date)) + '.</p>');
      }).join("") +
      '<p class="tl-foot"><a href="/member-hub/">Members see the running record in the Lab</a></p></section>';
  }
  function mount(el, sport, dates) {
    if (!el) return;
    var prev = state.get(el), token = {};
    if (prev && prev.watch) prev.watch.stop();
    state.set(el, token);
    var list = [].concat(dates || []).filter(Boolean);
    return Promise.all(list.map(function (d) {
      return fetch("/data/" + sport + "/test-leans/" + d + ".json?v=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    })).then(function (docs) {
      if (state.get(el) !== token) return;   // the reader already moved to another day
      docs = docs.filter(function (d) { return d && Array.isArray(d.calls); });
      if (list.length > 1) { var full = docs.filter(function (d) { return d.calls.length; }); if (full.length) docs = full; docs.forEach(function (d) { d.showDay = true; }); }
      if (!docs.length) { el.innerHTML = ""; return; }
      docs.forEach(function (d) { d.calls.sort(function (a, b) { return String(a.tip_utc).localeCompare(String(b.tip_utc)) || String(a.player).localeCompare(String(b.player)); }); });
      draw(el, sport, docs, null);
      var calls = [].concat.apply([], docs.map(function (d) { return d.calls; }));
      var L = window.LeoLiveProps;
      if (!L || !calls.some(function (c) { return !c.result; })) return;
      token.watch = (sport === "nba" ? L.watchNba : L.watchNflYards)(calls, function (u) { if (state.get(el) === token) draw(el, sport, docs, u.byKey); });
    });
  }
  window.LeoTestLeans = { mount: mount, status: status };
})();
