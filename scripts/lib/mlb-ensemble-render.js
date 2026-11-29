/*
  Markup for the MLB secondary models (2027 onward; built 2026-11-28).
    renderModelsSection(read, graded)  matchup page "Models" section
    renderEnsembleTile(graded)         /results/ ensemble tile
  Both return "" when there is nothing to show, so a page without an ensemble
  read (every 2026 page) renders exactly as before.
  Public copy rules: no dashes, no exclamation marks, no sportsbook names.
*/
const EARLY_READ_N = 50;

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const TWO_WORD = ["Red Sox", "White Sox", "Blue Jays"];
const nick = n => TWO_WORD.find(t => String(n).endsWith(t)) || String(n).split(" ").pop();
const pct = p => `${(p * 100).toFixed(1)}%`;

function statusLine(graded) {
  const n = graded && graded.summary && graded.summary.ens ? graded.summary.ens.n || 0 : 0;
  return n < EARLY_READ_N ? `early read, ${n} of ${EARLY_READ_N}` : `${n} graded games`;
}

function modelRow(label, homeProb, homeMargin, read, strong) {
  if (!Number.isFinite(homeProb)) return `<tr><th>${esc(label)}</th><td colspan="2">Not available for this game</td></tr>`;
  const homeSide = homeProb >= 0.5;
  const team = nick(homeSide ? read.home_team : read.away_team);
  const p = homeSide ? homeProb : 1 - homeProb;
  const m = Number.isFinite(homeMargin) ? (homeSide ? homeMargin : -homeMargin) : null;
  const marginText = m === null ? "Not available" : m >= 0 ? `${esc(team)} by ${m.toFixed(1)}` : `${esc(nick(homeSide ? read.away_team : read.home_team))} by ${(-m).toFixed(1)}`;
  const tag = strong ? "strong" : "span";
  return `<tr${strong ? ' class="ens-row"' : ""}><th><${tag}>${esc(label)}</${tag}></th><td>${esc(team)} ${pct(p)}</td><td>${marginText}</td></tr>`;
}

function renderModelsSection(read, graded) {
  if (!read || !Number.isFinite(read.ens_home_prob)) return "";
  const used = read.ens_models_used === 3 ? "" : ` This read averages ${read.ens_models_used} models; one was not available.`;
  return `<section class="card" id="models">
    <div class="sec-head"><h2>Models</h2></div>
    <p class="small dim">Leo (single) is the official model and the one every pick comes from. Two secondary models read the same game on their own, and the ensemble is the plain average of all three. No betting line goes into any of them.</p>
    <table class="matchup-table">
      <thead><tr><th>Model</th><th>Win chance</th><th>Run margin</th></tr></thead>
      <tbody>
        ${modelRow("Leo (single)", read.single_home_prob, read.single_home_margin, read)}
        ${modelRow("Elo model", read.elo_home_prob, read.elo_home_margin, read)}
        ${modelRow("Efficiency model", read.eff_home_prob, read.eff_home_margin, read)}
        ${modelRow("Ensemble (average of the three)", read.ens_home_prob, read.ens_home_margin, read, true)}
      </tbody>
    </table>
    <p class="small dim">Elo model: team ratings built on results, plus each starter&rsquo;s run prevention. Efficiency model: each side&rsquo;s runs from its offense, the other side&rsquo;s run prevention and starter, and home field. Ensemble: ${esc(statusLine(graded))}, graded apart from Leo&rsquo;s record.${used} Read frozen before first pitch.</p>
  </section>
  `;
}

function renderEnsembleTile(graded) {
  if (!graded || !graded.summary || !graded.summary.ens || !graded.summary.ens.n) return "";
  const s = graded.summary;
  const row = (label, x) => x && x.n
    ? `<tr><th>${esc(label)}</th><td>${x.right}-${x.n - x.right}</td><td>${(x.winner_pct * 100).toFixed(1)}%</td><td>${x.margin_miss === null ? "n/a" : x.margin_miss.toFixed(2)}</td><td>${x.brier.toFixed(3)}</td></tr>`
    : "";
  return `<section id="mlb-ensemble-tile" class="card" style="margin:16px 0 24px">
  <h2 style="margin-top:0">Ensemble, ${esc(statusLine(graded))}</h2>
  <p class="small dim">Every game&rsquo;s read frozen before first pitch, winner side only. Graded apart from the official record, which comes from Leo (single) alone.</p>
  <table class="matchup-table">
    <thead><tr><th>Model</th><th>Record</th><th>Winner</th><th>Run margin miss</th><th>Brier</th></tr></thead>
    <tbody>
      ${row("Ensemble (average of the three)", s.ens)}
      ${row("Leo (single)", s.single)}
      ${row("Elo model", s.elo)}
      ${row("Efficiency model", s.eff)}
    </tbody>
  </table>
</section>`;
}

module.exports = { renderModelsSection, renderEnsembleTile, statusLine, EARLY_READ_N };
