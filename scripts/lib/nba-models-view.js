/**
 * Leo NBA "Models" display (Lynold, 2026-11-28): Leo (single), the Elo model, the Efficiency model and the
 * ensemble (average of the three), in Node (game pages, night pages, results page) and the browser
 * (scoreboard, previews: window.NBA_MODELS). The numbers come frozen on the card: g.leo.models, saved with
 * the read Leo published (scripts/lib/nba-ensemble.js). Leo (single) stays the primary number everywhere.
 * House rules for copy: no dashes, no exclamation marks, no sportsbook names.
 */
(function () {
'use strict';

const ROWS = [["single", "Leo (single)"], ["elo", "Elo model"], ["eff", "Efficiency model"], ["ensemble", "Combined (average of the three)"]];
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

/** Short card line: "Combined: Spurs 63%, by 4.7". name(code) gives the team name used on that card. */
function cardLine(g, name) {
  const m = models(g); if (!m) return "";
  name = name || (c => c);
  const f = fav(g, m.ensemble);
  return "Combined: " + name(f.team) + " " + pct(f.p) + (f.by >= 0.05 ? ", by " + f.by.toFixed(1) : "");
}
/** Record words for the combined model: "12 of 50 graded" until 50 graded calls. rec = results.json ensemble block. */
function recordLabel(rec) {
  if (!rec || !rec.n) return "no graded calls yet";
  return rec.n < EARLY_N ? rec.n + " of " + EARLY_N + " graded" : rec.n + " graded";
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
  const shadowRow = (m.scoring && Number.isFinite(+m.scoring.p_home) && Number.isFinite(+m.scoring.home_margin))
    ? '<tr class="shd"><th scope="row">Scoring model <span class="shd-tag">tracking</span></th><td class="num">' + pct(1 - +m.scoring.p_home) + '</td><td class="num">' + pct(+m.scoring.p_home) + '</td><td class="num">' + esc(byTxt(g, m.scoring, name)) + '</td></tr>'
    : "";
  return '<h2 id="models">' + A + ' vs ' + H + ': Models</h2>' +
    '<div class="card tbl"><table class="mdl"><thead><tr><th>Model</th><th class="num">' + A + '</th><th class="num">' + H + '</th><th class="num">Margin</th></tr></thead><tbody>' +
    ROWS.map(row).join("") + shadowRow + "</tbody></table></div>" +
    '<p class="dim">' + (opts.results ? '<a href="' + esc(opts.results) + '">Combined model record</a>' : "") + (opts.how ? (opts.results ? ' &middot; ' : '') + '<a href="' + esc(opts.how) + '">Methodology</a>' : "") + "</p>";
}

const CSS = ".mdl th.num{text-align:right}.mdl th[scope=row]{font-size:.84rem;text-transform:none;letter-spacing:0;color:var(--text);font-weight:600}.mdl tr.lead th,.mdl tr.lead td{font-weight:800}.mdl tr.ens td,.mdl tr.ens th{background:var(--bg-elev)}.mdl tr.shd td,.mdl tr.shd th{color:var(--text-dim);border-top:1px dashed var(--border)}.shd-tag{display:inline-block;font-size:.6rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;padding:1px 6px;border-radius:999px;background:#FBF5E4;color:#8A6816;border:1px solid #E7D8AC;margin-left:5px;vertical-align:middle}";

const api = { ROWS, EARLY_N, models, fav, cardLine, recordLabel, section, CSS };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else if (typeof window !== "undefined") window.NBA_MODELS = api;
})();
