/* Filters, sorting and the graded list on /nfl/trends/ and /nba/trends/ (Lynold, 2026-12-27).
 * The games are already in the page (scripts/build-trends-hub.js), so everything reads without this file. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id), sport = document.body.dataset.trendSport;
  const track = (n, p) => { try { if (typeof gtag === "function") gtag("event", n, Object.assign({ sport }, p)); } catch (_) {} };
  const list = $("th-list"), rest = $("th-rest"), more = $("more-games");
  const top = list ? Array.from(list.children) : [], tail = rest ? Array.from(rest.children) : [];
  const cards = top.concat(tail).filter((e) => e.classList.contains("th-card"));

  // A game that started after the page was built says so.
  cards.forEach((c) => { if (c.dataset.start && Date.now() >= Date.parse(c.dataset.start)) c.querySelector(".th-top i").textContent = "Started"; });

  function show(f) {
    const none = $("th-none");
    if (f === "all") { list.replaceChildren(...top); if (rest) rest.replaceChildren(...tail); if (more) more.hidden = false; none.hidden = true; return; }
    const keep = f === "agree" ? cards.filter((c) => c.dataset.key === "agree")
      : cards.filter((c) => c.dataset.gap !== "" && !c.dataset.final).sort((a, b) => b.dataset.gap - a.dataset.gap);
    list.replaceChildren(...keep);
    if (more) more.hidden = true;
    none.textContent = f === "agree" ? "No game has Leo and the trend leaning the same way right now." : "No upcoming game has both a line and Leo's number yet.";
    none.hidden = keep.length > 0;
  }
  document.querySelectorAll(".th-chips button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll(".th-chips button").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); });
    show(b.dataset.f);
    track("trend_games_filter", { filter: b.dataset.f });
  }));
  cards.forEach((c) => c.addEventListener("toggle", () => { if (c.open) track("trend_game_open", { game: c.dataset.gid, status: c.dataset.key }); }));

  // The graded list loads when someone opens it.
  const graded = $("graded");
  let rows = null;
  const pick = () => rows.filter((r) => (!$("th-f-trend").value || r.trend === $("th-f-trend").value) && (!$("th-f-res").value || r.result === $("th-f-res").value));
  function draw() {
    const body = $("th-ledger"), out = pick();
    body.replaceChildren(...(out.length ? out : [null]).map((r) => {
      const tr = document.createElement("tr");
      if (!r) { const td = tr.insertCell(); td.colSpan = 7; td.textContent = rows.length ? "No graded game matches these filters." : "No games graded yet. Tracking starts now."; return tr; }
      [r.date, r.matchup, r.trend, r.side, r.score, { W: "Won", L: "Lost", P: "Push" }[r.result], (r.units > 0 ? "+" : "") + Number(r.units).toFixed(2)].forEach((v) => { tr.insertCell().textContent = v; });
      tr.cells[5].className = r.result === "W" ? "up" : r.result === "L" ? "down" : "";
      return tr;
    }));
  }
  if (graded) graded.addEventListener("toggle", async () => {
    if (!graded.open || rows) return;
    try { rows = (await (await fetch(`/data/trends/${sport}-hub.json`, { cache: "no-cache" })).json()).ledger; }
    catch (_) { $("th-ledger").rows[0].cells[0].textContent = "The list did not load. Close and open it to try again."; return; }
    Array.from(new Set(rows.map((r) => r.trend))).sort().forEach((t) => $("th-f-trend").add(new Option(t, t)));
    draw();
  });
  ["th-f-trend", "th-f-res"].forEach((id) => { if ($(id)) $(id).addEventListener("change", () => { if (!rows) return; draw(); track("trend_ledger_filter", { filter: id.slice(5) }); }); });
  if ($("th-csv")) $("th-csv").addEventListener("click", () => {
    if (!rows) return;
    const cols = ["date", "matchup", "trend", "side", "score", "result", "units"];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([[cols.join(",")].concat(pick().map((r) => cols.map((k) => `"${String(r[k]).replace(/"/g, '""')}"`).join(","))).join("\n") + "\n"], { type: "text/csv" }));
    a.download = `leo-${sport}-trends-since-found.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    track("trend_ledger_csv", {});
  });
})();
