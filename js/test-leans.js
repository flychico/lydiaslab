/* Test leans panel (Lynold, 2026-12-26): nightly NBA and NFL leans, saved before each game and graded after it.
   Not official calls: no units, no record here. The running record is in the members' Lab.
   LeoTestLeans.mount(el, "nba" | "nfl", ["YYYY-MM-DD", ...], { limit }) reads data/<sport>/test-leans/<date>.json.
   Live progress comes from js/live-props.js; without it the saved list still shows. */
(function () {
  "use strict";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var MARKET = { pts: "points", reb: "rebounds", ast: "assists", pra: "pts + reb + ast", WR_REC_YARDS: "receiving yards", QB_PASS_YARDS: "passing yards" };
  var WORD = { W: "Won", L: "Lost", P: "Push", "void": "Void" }, CLS = { W: "won", L: "lost", P: "push", "void": "push" };
  var state = new WeakMap();
  var nick = function (n) { n = String(n || ""); return /Trail Blazers$/.test(n) ? "Trail Blazers" : n.split(" ").pop(); };
  var today = function () { return new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }); };

  function when(iso) {
    var d = new Date(iso);
    return isNaN(d) ? "Upcoming" : "Starts " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
  }
  function dayName(date) { return new Date(date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }); }

  function status(c, lv) {
    var r = c.result || (lv && lv.gameState === "post" ? { won: "W", lost: "L", push: "P", "void": "void" }[lv.status] : null);
    if (r) {
      var n = c.result ? c.actual : lv.actual;
      return { done: true, cls: CLS[r], pct: 100, text: r === "void" ? "Void: did not play" : WORD[r] + (n != null ? ": finished with " + n : "") };
    }
    if (lv && lv.gameState === "in") {
      var past = lv.actual != null && lv.actual > c.line;
      return { live: true, cls: past ? (c.side === "over" ? "won" : "lost") : "live", pct: lv.pct || 0, text: "Live: " + (lv.actual == null ? 0 : lv.actual) + " of " + c.line + (lv.clock ? ", " + lv.clock : "") };
    }
    var t = Date.parse(c.tip_utc);
    return t && Date.now() > t ? { cls: "up", pct: 0, text: "Started, waiting on the result" } : { cls: "up", pct: 0, text: when(c.tip_utc) };
  }
  function card(c, lv) {
    var s = status(c, lv), price = c.price == null ? "" : (c.price > 0 ? "+" : "") + c.price;
    return '<article class="tl-card"><div class="tl-row"><b class="tl-name">' + esc(c.player) + '</b><span class="tl-game">' + esc(nick(c.team_name || c.team)) + (c.home ? " vs " : " at ") + esc(nick(c.opp_name || c.opp)) + '</span></div>' +
      '<div class="tl-call">' + (c.side === "over" ? "Over " : "Under ") + esc(c.line) + " " + esc(MARKET[c.market] || "") + ' <span>' + esc(price) + '</span></div>' +
      '<div class="tl-leo">Leo projects ' + esc(c.proj) + '</div>' +
      '<div class="tl-bar"><i class="' + s.cls + '" style="width:' + s.pct + '%"></i></div>' +
      '<div class="tl-status ' + s.cls + '">' + esc(s.text) + '</div></article>';
  }
  function draw(el, sport, docs, byKey, limit) {
    var key = window.LeoLiveProps ? (sport === "nba" ? LeoLiveProps.nbaKey : LeoLiveProps.nflKey) : null;
    var note = sport === "nba" ? "Each game&rsquo;s list is final 90 minutes before tip." : "The list is final at the day&rsquo;s first kickoff.";
    var frozen = docs.length === 1 && docs[0].frozen_list;
    var one = docs.length === 1, SP = sport.toUpperCase(), open = el.getAttribute("data-tl-open") === "1";
    var lvOf = function (c) { return byKey && key ? byKey[key(c)] : null; };
    el.innerHTML = '<section class="tl-box" aria-label="Test leans, not official calls"><div class="tl-top"><div class="tl-eye">' + (one && docs[0].date === today() ? "Tonight&rsquo;s leans" : "Leo&rsquo;s leans") +
      '</div><div class="tl-title">' + SP + ' leans' + (one ? ", " + esc(dayName(docs[0].date)) : "") + '</div></div><div class="tl-body"><div class="tl-head"><h2>Test leans</h2><span class="tl-tag">Not official calls</span></div>' +
      '<p class="tl-note">Saved before each game and graded the next morning, wins and losses. ' + (frozen ? "This list is shown " + esc(docs[0].frozen_list.charAt(0).toLowerCase() + docs[0].frozen_list.slice(1)) + "." : note) + '</p>' +
      docs.map(function (d) {
        var cs = d.calls.slice(), n = limit && !open ? limit : cs.length;
        if (limit) { var rk = function (c) { var s = status(c, lvOf(c)); return s.live ? 0 : s.done ? 2 : 1; }; cs = cs.map(function (c, i) { return [rk(c), i, c]; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (x) { return x[2]; }); }
        return (!one ? '<h3 class="tl-day">' + esc(dayName(d.date)) + '</h3>' : "") + (d.calls.length
          ? '<div class="tl-grid">' + cs.slice(0, n).map(function (c) { return card(c, lvOf(c)); }).join("") + '</div>' + (limit && cs.length > limit ? '<button type="button" class="tl-more" aria-expanded="' + open + '">' + (open ? "Show fewer" : "Show all " + cs.length + " leans") + '</button>' : "")
          : '<p class="tl-none">No test leans on the list for ' + esc(dayName(d.date)) + '.</p>');
      }).join("") +
      '<p class="tl-foot"><a href="/member-hub/">Members see the running record in the Lab</a></p></div></section>';
    Array.prototype.forEach.call(el.querySelectorAll(".tl-more"), function (b) { b.addEventListener("click", function () { el.setAttribute("data-tl-open", open ? "0" : "1"); draw(el, sport, docs, byKey, limit); }); });
  }
  function mount(el, sport, dates, opts) {
    if (!el) return;
    var limit = (opts && opts.limit) || 0;
    el.setAttribute("data-tl-open", "0");
    var prev = state.get(el), token = {};
    if (prev && prev.watch) prev.watch.stop();
    state.set(el, token);
    var list = [].concat(dates || []).filter(Boolean);
    return Promise.all(list.map(function (d) {
      return fetch("/data/" + sport + "/test-leans/" + d + ".json?v=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    })).then(function (docs) {
      if (state.get(el) !== token) return;   // the reader already moved to another day
      docs = docs.filter(function (d) { return d && Array.isArray(d.calls); });
      if (list.length > 1) { var full = docs.filter(function (d) { return d.calls.length; }); if (full.length) docs = full; }
      if (!docs.length) { el.innerHTML = ""; return; }
      docs.forEach(function (d) { d.calls.sort(function (a, b) { return String(a.tip_utc).localeCompare(String(b.tip_utc)) || String(a.player).localeCompare(String(b.player)); }); });
      draw(el, sport, docs, null, limit);
      var calls = [].concat.apply([], docs.map(function (d) { return d.calls; }));
      var L = window.LeoLiveProps;
      if (!L || !calls.some(function (c) { return !c.result; })) return;
      token.watch = (sport === "nba" ? L.watchNba : L.watchNflYards)(calls, function (u) { if (state.get(el) === token) draw(el, sport, docs, u.byKey, limit); });
    });
  }
  window.LeoTestLeans = { mount: mount, status: status };
})();
