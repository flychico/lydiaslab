/**
 * Leo NBA "Models" display (Lynold, 2026-11-28): Leo (single), the Elo model, the Efficiency model and the
 * ensemble (average of the three), in Node (game pages, night pages, results page) and the browser
 * (scoreboard, previews: window.NBA_MODELS). The numbers come frozen on the card: g.leo.models, saved with
 * the read Leo published (scripts/lib/nba-ensemble.js). Leo (single) stays the primary number everywhere.
 * House rules for copy: no dashes, no exclamation marks, no sportsbook names.
 */
(function () {
'use strict';

const ROWS = [["single", "Leo (single)"], ["elo", "Elo model"], ["eff", "Efficiency model"], ["ensemble", "Ensemble (average of the three)"]];
const EARLY_N = 50;
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = p => Math.round(p * 100) + "%";

/** The four rows when the card has them, else null. */
function models(g) {
  const m = g && g.leo && g.leo.models;
  return m && ROWS.every(([k]) => m[k] && Number.isFinite(+m[k].p_home) && Number.isFinite(+m[k].home_margin)) ? m : null;
}
/** { side, team, p, by } for one model row. */
function fav(g, x) {
  const home = +x.p_home >= 0.5;
  return { side: home ? "home" : "away", team: home ? g.home : g.away, p: home ? +x.p_home : 1 - +x.p_home, by: Math.abs(+x.home_margin) };
}
const byTxt = (g, x, name) => { const m = +x.home_margin; return Math.abs(m) < 0.05 ? "Even" : name(m > 0 ? g.home : g.away) + " by " + Math.abs(m).toFixed(1); };

/** Short card line: "Ensemble: Spurs 63%, by 4.7". name(code) gives the team name used on that card. */
function cardLine(g, name) {
  const m = models(g); if (!m) return "";
  name = name || (c => c);
  const f = fav(g, m.ensemble);
  return "Ensemble: " + name(f.team) + " " + pct(f.p) + (f.by >= 0.05 ? ", by " + f.by.toFixed(1) : "");
}
/** Record words for the ensemble: "early read, 12 of 50" until 50 graded calls. rec = results.json ensemble block. */
function recordLabel(rec) {
  if (!rec || !rec.n) return "no graded calls yet";
  return rec.n < EARLY_N ? "early read, " + rec.n + " of " + EARLY_N : rec.n + " graded";
}

/**
 * Game page section. opts: name(code) -> team name, record (results.json ensemble block), how (link to how Leo works),
 * results (link to the record).
 */
function section(g, opts) {
  const m = models(g); if (!m) return "";
  opts = opts || {};
  const name = opts.name || (c => c), A = esc(name(g.away)), H = esc(name(g.home));
  const row = ([k, label]) => {
    const x = m[k], f = fav(g, x), cls = k === "ensemble" ? ' class="ens"' : k === "single" ? ' class="lead"' : "";
    return "<tr" + cls + "><th scope=\"row\">" + esc(label) + "</th><td class=\"num\">" + pct(1 - +x.p_home) + "</td><td class=\"num\">" + pct(+x.p_home) + "</td><td class=\"num\">" + esc(byTxt(g, x, name)) + "</td></tr>";
  };
  const rec = opts.record;
  const recTxt = rec && rec.n ? "Ensemble record: " + (rec.ensemble && rec.ensemble.winner != null ? Math.round(rec.ensemble.winner * rec.n) + " of " + rec.n + " winners right" : rec.n + " graded") + ", " + recordLabel(rec) + "." : "Ensemble record: " + recordLabel(rec) + ".";
  return '<h2 id="models">Models</h2>' +
    '<p class="dim">Leo (single) is Leo&rsquo;s number and the one every pick is made from. Two more models read the same game with the same injury report: an Elo model built on results and margins, and an Efficiency model built on recent offensive rating, defensive rating, pace and rest. The ensemble is the simple average of the three. No betting line goes into any of them.</p>' +
    '<div class="card tbl"><table class="mdl"><thead><tr><th>Model</th><th class="num">' + A + '</th><th class="num">' + H + '</th><th class="num">Margin</th></tr></thead><tbody>' +
    ROWS.map(row).join("") + "</tbody></table></div>" +
    '<p class="dim">' + esc(recTxt) + (opts.results ? ' <a href="' + esc(opts.results) + '">Graded record</a>' : "") + (opts.how ? ' &middot; <a href="' + esc(opts.how) + '">How Leo works</a>' : "") + "</p>";
}

const CSS = ".mdl th.num{text-align:right}.mdl th[scope=row]{font-size:.84rem;text-transform:none;letter-spacing:0;color:var(--text);font-weight:600}.mdl tr.lead th,.mdl tr.lead td{font-weight:800}.mdl tr.ens td,.mdl tr.ens th{background:var(--bg-elev)}";

const api = { ROWS, EARLY_N, models, fav, cardLine, recordLabel, section, CSS };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else if (typeof window !== "undefined") window.NBA_MODELS = api;
})();
