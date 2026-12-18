/**
 * Leo game cards on the hubs (/nfl/previews/, /nba/previews/, /nfl/scoreboard/, /nba/scoreboard/).
 * Uses the shared component (/scripts/lib/game-card.js, window.LeoGameCard) so the card matches the
 * matchup pages and the free emails. Adds a "Leo vs the market" section above the existing board with
 * Sort by biggest edge (official calls first) or start time, and an optional compact table view.
 *
 *   <div id="leo-game-cards" data-sport="nfl|nba" data-table="1"></div>
 */
(function () {
  "use strict";
  var GC = window.LeoGameCard;
  var host = document.getElementById("leo-game-cards");
  if (!GC || !host) return;
  var sport = host.getAttribute("data-sport") === "nba" ? "nba" : "nfl";
  var allowTable = host.getAttribute("data-table") === "1";
  var state = { sort: "edge", view: "cards", cards: [] };

  function etDate(offsetDays) {
    var d = new Date(Date.now() + (offsetDays || 0) * 864e5);
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
  }
  function getJson(u) {
    return fetch(u + (u.indexOf("?") >= 0 ? "&" : "?") + "v=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  function loadNfl() {
    // The next NFL slate: today plus the following 6 days (Thu to Mon covers a full week).
    var dates = [];
    for (var i = 0; i <= 6; i++) dates.push(etDate(i));
    return Promise.all(dates.map(function (d) { return getJson("/data/nfl/matchups/" + d + ".json"); }))
      .then(function (docs) {
        var calls = window.NFL_CALLS;
        var out = [];
        var week = null;
        docs.forEach(function (arr) {
          if (!Array.isArray(arr)) return;
          arr.forEach(function (m) {
            if (!m || !m.leo || !m.leo.game) return;
            if (week == null) week = m.week;
            if (m.week !== week) return; // one NFL week at a time
            var g = m.leo.game, C = null;
            try { C = calls && m.date >= calls.RULES.FROM ? calls.current(g.calls || calls.calls(Object.assign({}, g, { away: m.away, home: m.home, model_prob: g.prob })), g) : g.calls; }
            catch (e) { C = g.calls || null; }
            out.push(GC.fromNflMatchup(m, { calls: C }));
          });
        });
        return out;
      });
  }

  function loadNba() {
    var pick = document.getElementById("date-pick");
    var date = pick && /^\d{4}-\d{2}-\d{2}$/.test(pick.value) ? pick.value : etDate(0);
    return Promise.all([getJson("/data/nba/picks-" + date + ".json"), getJson("/data/nba/prop-picks/" + date + ".json")])
      .then(function (res) {
        var doc = res[0], props = (res[1] && res[1].calls) || [];
        if (!doc || !Array.isArray(doc.games)) return [];
        var MK = { pts: "points", reb: "rebounds", ast: "assists", pra: "points, rebounds and assists", "3pm": "threes" };
        return doc.games.filter(function (g) { return g && g.leo; }).map(function (g) {
          var extra = props.filter(function (c) { return String(c.game_id) === String(g.game_id); })
            .map(function (c) { return c.player + " " + (c.side === "under" ? "Under" : "Over") + " " + c.line + " " + (MK[c.market] || c.market); });
          return GC.fromNbaGame(g, doc, { extraCalls: extra });
        });
      });
  }

  function draw() {
    var cards = GC.sortCards(state.cards, state.sort);
    var bar = '<div class="lgc-bar">' +
      '<div class="lgc-ctrl"><span class="lgc-ctrl-label">Sort</span>' +
      '<button type="button" class="lgc-btn' + (state.sort === "edge" ? " is-on" : "") + '" data-lgc-sort="edge">Biggest edge</button>' +
      '<button type="button" class="lgc-btn' + (state.sort === "time" ? " is-on" : "") + '" data-lgc-sort="time">Start time</button></div>' +
      (allowTable ? '<div class="lgc-ctrl"><span class="lgc-ctrl-label">View</span>' +
        '<button type="button" class="lgc-btn' + (state.view === "cards" ? " is-on" : "") + '" data-lgc-view="cards">Cards</button>' +
        '<button type="button" class="lgc-btn' + (state.view === "table" ? " is-on" : "") + '" data-lgc-view="table">Table</button></div>' : "") +
      '</div>';
    var body = state.view === "table" ? GC.renderTable(cards)
      : '<div class="lgc-grid">' + cards.map(function (c) { return GC.renderCard(c); }).join("") + '</div>';
    host.innerHTML = '<h2 style="margin:6px 0 4px">Leo vs the market</h2>' +
      '<p class="dim small" style="margin:0 0 12px">Leo&rsquo;s number beside the market&rsquo;s on every game. A gold border means Leo has an official call.</p>' +
      bar + body;
  }

  host.addEventListener("click", function (e) {
    var s = e.target.closest("[data-lgc-sort]"), v = e.target.closest("[data-lgc-view]");
    if (s) { state.sort = s.getAttribute("data-lgc-sort"); draw(); }
    if (v) { state.view = v.getAttribute("data-lgc-view"); draw(); }
  });

  function load() {
    (sport === "nfl" ? loadNfl() : loadNba()).then(function (cards) {
      state.cards = cards || [];
      if (!state.cards.length) { host.innerHTML = ""; return; }
      draw();
    });
  }
  var pick = document.getElementById("date-pick");
  if (pick) pick.addEventListener("change", load);
  load();
})();
