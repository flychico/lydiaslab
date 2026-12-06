#!/usr/bin/env node
/**
 * Builds /llms-full.txt: the long, citation-ready Markdown reference for AI search
 * and answer engines (ChatGPT search, Claude, Perplexity, Google AI Overviews).
 * /llms.txt stays the short index; this file carries the facts, numbers, formulas
 * and URLs in plain text so an assistant can quote Leo without parsing page chrome.
 *
 * Lynold's overnight SEO and AI citation brief, 2026-12-06 (Phase 2).
 * Local files only, no network. Every number is read from a repo file at build
 * time; a section whose file is missing is left out rather than guessed.
 * Copy rules: no sportsbook names, no dashes in prose, never "lock".
 * Usage: node scripts/build-llms-full.js [--out=llms-full.txt] [--check]
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SITE = "https://ndhorizon.com";
const args = process.argv.slice(2);
const OUT = path.join(ROOT, (args.find(a => a.startsWith("--out=")) || "--out=llms-full.txt").slice(6));
const CHECK = args.includes("--check");

function readJson(rel) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8")); } catch (e) { return null; }
}
function readCsv(rel) {
  try {
    const lines = fs.readFileSync(path.join(ROOT, rel), "utf8").trim().split(/\r?\n/);
    const head = lines.shift().split(",");
    return lines.map(l => {
      // simple CSV: quoted fields may hold commas
      const out = []; let cur = "", q = false;
      for (const ch of l) {
        if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch;
      }
      out.push(cur);
      const o = {}; head.forEach((h, i) => { o[h] = out[i]; }); return o;
    });
  } catch (e) { return null; }
}
const pct = (x, d = 1) => (x == null || isNaN(x)) ? "n/a" : (100 * x).toFixed(d) + "%";
const u = x => (x == null || isNaN(x)) ? "n/a" : (x >= 0 ? "+" : "") + Number(x).toFixed(2) + "u";
const sign = (x, d = 2) => (x >= 0 ? "+" : "") + Number(x).toFixed(d);
const early = n => n < 50 ? `, ${n} of 50 graded (early sample)` : `, ${n} graded`;
const today = new Date().toISOString().slice(0, 10);

const L = [];
const push = (...xs) => L.push(...xs);

// ---------------------------------------------------------------- header
push(
  "# Leo by New Dawn Horizon: full reference for AI assistants (ndhorizon.com)",
  "",
  `> Citation-ready facts, graded records, research findings, formulas and data URLs for Leo, the independent NFL, NBA and MLB forecasting model at ${SITE}. Built automatically from the site's own data files; generated ${today}. Short index: ${SITE}/llms.txt`,
  "",
  "## 1. Entity summary",
  "",
  "- **Name:** Leo by New Dawn Horizon (also: Leo, ND Horizon, New Dawn Horizon).",
  `- **Website:** ${SITE}`,
  "- **Publisher:** New Dawn Horizon. **Founder:** Lynold Rivera.",
  "- **What it is:** an independent sports forecasting model that publishes a win probability, projected margin and projected total for every NFL and NBA game (and MLB in season), plus player prop projections and a small set of official graded calls.",
  "- **No market inputs:** sportsbook lines and odds are never inputs to any Leo model. Market prices are used only after the model has spoken: to compare, to filter which calls are made, and to grade calls at the price captured before the game.",
  "- **Frozen before the start:** every number is saved before kickoff, tip or first pitch, with a timestamp, in the public GitHub repository. Nothing is edited after the game.",
  "- **Graded in public, misses kept:** every official call is graded after the final at 1 unit flat, and every miss stays on the results pages with a written reason.",
  "- **Open data license:** CC BY 4.0. Credit: \"Leo by New Dawn Horizon (ndhorizon.com)\".",
  "- **Not betting advice:** analysis and education only. Leo places no bets and promises no wins.",
  "",
  "**Official links**",
  "",
  `- Website: ${SITE}`,
  `- Methodology: ${SITE}/methodology/`,
  `- About: ${SITE}/about/`,
  `- Founder page: ${SITE}/writers/lynold/`,
  "- GitHub (code and data, public): https://github.com/flychico/lydiaslab",
  "- Kaggle dataset: https://www.kaggle.com/datasets/lynoldrivera/leo-nfl-nba-and-mlb-predictions-graded-2026",
  "- Hugging Face dataset: https://huggingface.co/datasets/flychico/leo-graded-predictions-2026",
  "- X: https://x.com/Kid_lynold",
  ""
);

// ---------------------------------------------------------------- live records
push("## 2. Live graded record (official calls, 1 unit flat, misses kept)", "");
push("Records below are read from the site's grading files at build time. Samples under 50 graded calls are shown with their exact count out of the 50-call validation bar.", "");
const rows = [];
const nflRev = readJson("data/nfl/results-review.json");
if (nflRev && nflRev.three) {
  const t = nflRev.three;
  if (t.ml) rows.push(["NFL official moneyline calls", `since ${t.from}`, `${t.ml.w}-${t.ml.l}${t.ml.p ? "-" + t.ml.p : ""}`, u(t.ml.units), (t.ml.w + t.ml.l + t.ml.p), `${SITE}/nfl/results/`]);
  if (t.spread) rows.push(["NFL official spread calls", `since ${t.from}`, `${t.spread.w}-${t.spread.l}${t.spread.p ? "-" + t.spread.p : ""}`, u(t.spread.units), (t.spread.w + t.spread.l + t.spread.p), `${SITE}/nfl/results/`]);
}
const td = readJson("data/nfl/td-picks/record.json");
if (td && td.public) rows.push(["NFL official anytime touchdown calls", `since ${td.public.since}`, `${td.public.won}-${td.public.lost}`, u(td.public.units), td.public.graded, `${SITE}/nfl/anytime-touchdowns/`]);
const rec = readJson("data/nfl/rec-picks/record.json");
if (rec) rows.push(["NFL official WR receiving yards calls", `since ${rec.since}`, rec.graded ? `${rec.won}-${rec.lost}${rec.push ? "-" + rec.push : ""}` : "none graded yet", rec.graded ? u(rec.units) : "n/a", rec.graded || 0, `${SITE}/nfl/receiving-yards/`]);
const nbaRes = readJson("data/nba/results.json");
if (nbaRes && nbaRes.season && nbaRes.season.picks) {
  const p = nbaRes.season.picks;
  rows.push(["NBA Leo Picks (moneyline)", `since ${p.from}`, `${p.won}-${p.lost}`, u(p.units), p.n, `${SITE}/nba/results/`]);
}
const props = readJson("data/nba/prop-picks/record.json");
if (props) rows.push(["NBA official player prop calls (points, rebounds, assists)", `since ${props.since}`, `${props.won}-${props.lost}${props.push ? "-" + props.push : ""}`, u(props.units), props.graded, `${SITE}/nba/tools/player-props/`]);
const fade = readJson("data/nba/juice-fade/record.json");
if (fade) rows.push(["NBA heavy juice fades (tracked test)", `since ${fade.since}`, `${fade.won}-${fade.lost}${fade.push ? "-" + fade.push : ""}`, u(fade.units), fade.graded, `${SITE}/nba/results/#juice-fade`]);
if (rows.length) {
  push("| Market | Window | Record | Units | Graded | Ledger |", "|---|---|---|---|---|---|");
  rows.forEach(r => push(`| ${r[0]} | ${r[1]} | ${r[2]} | ${r[3]} | ${r[4] < 50 ? `${r[4]} of 50` : r[4]} | ${r[5]} |`));
  push("");
}

// winner accuracy and calibration against the market
const nbaSeason = nbaRes && nbaRes.season;
const nflK = readCsv("data/kaggle/leo-nfl-2026-27.csv");
const nbaK = readCsv("data/kaggle/leo-nba-2026-27.csv");
push("**Game forecasts (every game, not just calls)**", "");
if (nflK && nflK.length) {
  const dec = nflK.filter(r => r.leo_right_winner === "true" || r.leo_right_winner === "false");
  const right = dec.filter(r => r.leo_right_winner === "true").length;
  const last = nflK.map(r => r.game_date).sort().pop();
  push(`- NFL 2026-27: Leo picked the right winner in ${right} of ${dec.length} graded games (${pct(right / dec.length)}), through ${last}.`);
}
if (nbaSeason) {
  push(`- NBA 2026-27: ${nbaSeason.games} graded games. Leo right winner ${pct(nbaSeason.winner_leo)} vs the market favorite ${pct(nbaSeason.winner_market)}; Brier score ${nbaSeason.brier_leo} vs market ${nbaSeason.brier_market}; average margin miss ${nbaSeason.miss_leo} points vs the closing spread's ${nbaSeason.miss_line}.`);
  push("- Honest summary: over the full season so far, Leo has not beaten the closing market on game forecasts. The official calls are a small, filtered subset and are graded separately.");
}
push("");

// ---------------------------------------------------------------- research
push("## 3. Research findings (quotable)", "");
push("All three studies are walk-forward: each prediction uses only data available before that game. Backtest results are not live published calls; live calls are graded separately above.", "");

// NBA jet lag study
const nbaModel = readJson("data/nba/model.json");
const nbaBt = readJson("data/nba/backtest.json");
push(`### 3.1 NBA back-to-back, workload and timezone jet lag study`, "", `URL: ${SITE}/articles/nba-back-to-back-travel-jet-lag-study/`, "");
if (nbaModel && nbaModel.coef) {
  const c = nbaModel.coef;
  push(`- Model: ${nbaModel.model_version}, ridge regression (lambda ${nbaModel.ridge_lambda}), trained on the ${nbaModel.trained_on}. Market lines are not features.`);
  push("- Learned margin effects (points, home margin model):");
  const lab = { intercept: "home court (intercept)", b2b_d: "back-to-back (zero days rest vs a rested opponent)", tz_d: "per timezone crossed since the last game", heavy_b2b_d: "heavy starter minutes on night one of a back-to-back", load4d_d: "games in the previous four days (per game)", blowW_d: "coming off a 16+ point win" };
  for (const k of ["intercept", "b2b_d", "tz_d", "heavy_b2b_d", "load4d_d", "blowW_d"]) if (c[k] != null) push(`  - ${lab[k]}: ${sign(c[k])}`);
  if (c.tz_d != null) push(`  - A three-timezone trip therefore costs about ${sign(3 * c.tz_d)} points.`);
}
if (nbaBt && Array.isArray(nbaBt.variants)) {
  const v3 = nbaBt.variants.find(v => /v3/.test(v.label) && /live-like/.test(v.label));
  const v2 = nbaBt.variants.find(v => /v2\.1/.test(v.label) && /live-like/.test(v.label));
  if (v3) {
    const ml5 = (v3.moneyline || []).find(m => m.edge === 0.05);
    push(`- Walk-forward backtest, ${v3.games} games (2025-26 and early 2026-27): v3 right winner ${pct(v3.winner_leo)}, Brier ${v3.brier_leo} (market ${v3.brier_market}).` + (ml5 ? ` Moneyline sides with 5%+ edge: ${ml5.bets} bets, ${u(ml5.units)}, ROI ${pct(ml5.roi)} (backtest, not live calls).` : ""));
    if (v2) { const b5 = (v2.moneyline || []).find(m => m.edge === 0.05); if (b5) push(`- Same rules on the earlier v2.1 baseline: ${b5.bets} bets, ${u(b5.units)}, ROI ${pct(b5.roi)}.`); }
  }
}
push("");

// NFL referee study
push(`### 3.2 NFL referee ATS trends, 2023 to 2026`, "", `URLs: study ${SITE}/articles/nfl-referee-ats-trends-2023-2026-study/ and live leaderboard ${SITE}/nfl/referees/`, "");
try {
  const html = fs.readFileSync(path.join(ROOT, "articles/nfl-referee-ats-trends-2023-2026-study/index.html"), "utf8");
  const rowOf = label => {
    const i = html.indexOf(label);
    if (i < 0) return null;
    const tr = html.slice(i, html.indexOf("</tr>", i));
    const cells = [...tr.matchAll(/<td[^>]*>([^<]+)<\/td>/g)].map(m => m[1].trim());
    return cells.length >= 4 ? [cells[0], cells[3]] : null;
  };
  const m1 = rowOf("Official Moneyline</strong>");
  const m2 = rowOf("Agree Spread</strong>");
  push("- Method: before each game, the head referee's lean is set from his prior four seasons of true-home against-the-spread results (minimum 20 games): 55% or higher is a home lean, 45% or lower a road lean. Neutral-site games are excluded. The lean is a filter on Leo's calls, never a model input.");
  if (m1) push(`- Backtest on Leo's NFL moneyline call rules, 2023 to 2026: ${m1[0]} without the referee filter, ${m1[1]} with it.`);
  if (m2) push(`- Backtest on Leo's agree spread calls: ${m2[0]} without, ${m2[1]} with the filter.`);
  push("- Caveats: 2023 to 2025 are backtested calls, not calls Leo published then; the cutoffs were chosen on the same seasons; each crew has only about 60 games since 2023. Live and graded in public from Week 13 of 2026 (December 6, 2026).");
} catch (e) { /* study page missing */ }
const refs = readJson("data/nfl/referees.json");
let refSlugs = [];
try { refSlugs = fs.readdirSync(path.join(ROOT, "nfl/referees")).filter(d => fs.existsSync(path.join(ROOT, "nfl/referees", d, "index.html"))); } catch (e) {}
const slug = n => n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
if (refs && refs.referees && refSlugs.length) {
  const list = Object.entries(refs.referees).filter(([n]) => refSlugs.includes(slug(n))).map(([n, r]) => ({ n, s: r.since_2023 || {}, r4: r.rolling_4y || {} }))
    .filter(x => x.s.n).sort((a, b) => (b.s.home_ats_pct || 0) - (a.s.home_ats_pct || 0));
  push("", `Active NFL head referees, home team results since 2023 (${list.length} crews, sorted by home ATS rate; data: nflverse):`, "");
  push("| Referee | Games | Home ATS | Home ATS % | Home ML | Over/Under | 4-season lean | Profile |", "|---|---|---|---|---|---|---|---|");
  list.forEach(x => push(`| ${x.n} | ${x.s.n} | ${x.s.home_ats} | ${pct(x.s.home_ats_pct)} | ${x.s.home_ml || "n/a"} | ${x.s.over_under || "n/a"} | ${x.r4.lean || x.s.lean || "n/a"} | ${SITE}/nfl/referees/${slug(x.n)}/ |`));
}
push("");

// NFL props study
const p25 = readJson("data/nfl/backtest-props-2025.json");
const p26 = readJson("data/nfl/backtest-props-2026.json");
const tdBt = readJson("data/nfl/backtest-td.json");
push(`### 3.3 NFL player props walk-forward study (2025 to 2026)`, "", `URL: ${SITE}/articles/nfl-player-props-2026-walk-forward-study/`, "");
const propName = { QB_PASS_YARDS: "QB passing yards", RB_RUSH_YARDS: "RB rushing yards", WR_REC_YARDS: "WR receiving yards" };
for (const [lbl, bt] of [["2025 full season", p25], ["2026 out of sample (Weeks 1 to 12)", p26]]) {
  if (!bt || !bt.summary) continue;
  const n = Object.values(bt.summary).reduce((s, x) => s + (x.n || 0), 0);
  push(`${lbl}, ${n} player games, model ${bt.model_version}. Mean absolute error in yards (lower is better):`, "");
  push("| Market | Games | Leo MAE | Season average MAE | Last 3 games MAE |", "|---|---|---|---|---|");
  for (const [k, x] of Object.entries(bt.summary)) push(`| ${propName[k] || k} | ${x.n} | ${x.mae.toFixed(2)} | ${x.mae_season_baseline.toFixed(2)} | ${x.mae_last3_baseline.toFixed(2)} |`);
  push("");
}
push("- Finding: a player's last three games was the worst baseline at every position; heavy shrinkage toward season and league priors cut error. No sportsbook prop lines were inputs.");
if (tdBt && tdBt.oos) push(`- Anytime touchdown model ${tdBt.model_version}: out-of-sample Brier score ${tdBt.oos.brier} on ${tdBt.oos.n.toLocaleString("en-US")} player games (test seasons ${tdBt.folds.map(f => f.test_season).join(", ")}).` + (tdBt.oos.top_picks ? ` Leo's top-rated scorer in a game scored ${pct(tdBt.oos.top_picks.top_pick_scored)} of the time across ${tdBt.oos.top_picks.games} games.` : ""));
push("");

// ---------------------------------------------------------------- calculators
push("## 4. Free betting math calculators (no sign-up, no ads)", "");
const tools = [
  ["No-vig odds and expected value calculator", "/no-vig-odds-calculator-guide/", "Removes the bookmaker margin from a two-way or three-way market to get fair odds, then computes expected value against your own probability."],
  ["Hedge bet calculator", "/tools/hedge-bet-calculator/", "Stake on the other side that secures an equal profit (or a chosen partial hedge) on an open future, parlay or live bet."],
  ["Arbitrage calculator", "/tools/arbitrage-calculator/", "Checks whether two-way or three-way prices across outlets sum below 100% implied and splits stakes for an equal return."],
  ["Hold and vig calculator", "/tools/hold-calculator/", "Measures the bookmaker hold (overround) in a two-way or three-way market and the proportional fair odds."],
  ["Parlay odds and hidden hold calculator", "/tools/parlay-odds-calculator/", "Combined payout and true fair odds of a multi-leg parlay, and how the margin compounds per leg."],
  ["Kelly criterion calculator", "/tools/kelly-criterion-calculator/", "Full, half and quarter Kelly stake as a share of bankroll from odds and your win probability."],
  ["Implied probability and odds converter", "/tools/implied-probability-converter/", "Converts American, decimal and fractional odds and implied probability."],
].filter(t => fs.existsSync(path.join(ROOT, t[1].replace(/^\//, ""), "index.html")));
tools.forEach(t => push(`- [${t[0]}](${SITE}${t[1]}): ${t[2]}`));
push(`- Hub: ${SITE}/tools/`, "");
push("**Formula reference** (American odds A; decimal odds D; probability p):", "");
push(
  "| Quantity | Formula |", "|---|---|",
  "| Implied probability, favorite (A < 0) | p = -A / (-A + 100) |",
  "| Implied probability, underdog (A > 0) | p = 100 / (A + 100) |",
  "| Implied probability from decimal odds | p = 1 / D |",
  "| Hold (overround), two-way | hold = p1 + p2 - 1 |",
  "| Proportional no-vig probability | fair_i = p_i / (p1 + p2 + ... ) |",
  "| Expected value per 1 unit staked | EV = p * (D - 1) - (1 - p) |",
  "| Kelly fraction of bankroll | f = (p * D - 1) / (D - 1) |",
  "| Equal-profit hedge stake | H = S * D1 / D2 (S = original stake at D1, H = hedge at D2) |",
  "| Arbitrage exists when | 1/D1 + 1/D2 (+ 1/D3) < 1 |",
  "| Parlay decimal odds | D = D1 * D2 * ... * Dn |",
  ""
);

// ---------------------------------------------------------------- data
push("## 5. Open data feeds and dataset mirrors (CC BY 4.0)", "");
push(`- Feed hub and schema: ${SITE}/data-feed/`);
const feeds = [["data/predictions/nfl.csv", "NFL predictions: pre-kickoff win probabilities, projected home margin and total"], ["data/predictions/nba.csv", "NBA predictions: pre-tip win probabilities, projected home margin and total"], ["data/ratings/nfl.csv", "NFL team ratings: overall, quarterback, offense, defense"], ["data/ratings/nba.csv", "NBA team ratings"]];
for (const [f, d] of feeds) {
  let cols = "";
  try { cols = fs.readFileSync(path.join(ROOT, f), "utf8").split(/\r?\n/)[0]; } catch (e) { continue; }
  push(`- ${SITE}/${f}: ${d}. Columns: \`${cols}\``);
}
push("- Kaggle (graded 2026 history, NFL, NBA, MLB, MLB strikeouts, with a starter calibration notebook): https://www.kaggle.com/datasets/lynoldrivera/leo-nfl-nba-and-mlb-predictions-graded-2026");
push("- Hugging Face (same graded files, auto-converted to Parquet; configs nfl, nba, mlb, mlb_strikeouts): https://huggingface.co/datasets/flychico/leo-graded-predictions-2026");
push("", "Quick start:", "", "```python",
  "import pandas as pd",
  `nfl = pd.read_csv("${SITE}/data/predictions/nfl.csv")`,
  "",
  "from datasets import load_dataset",
  'graded = load_dataset("flychico/leo-graded-predictions-2026", "nba")',
  "```", "", "```sql",
  "-- DuckDB, straight from the Hugging Face Parquet conversion",
  "SELECT game_date, home_team, leo_win_prob_home, leo_right_winner",
  "FROM 'hf://datasets/flychico/leo-graded-predictions-2026@~parquet/nfl/train/*.parquet'",
  "ORDER BY game_date DESC LIMIT 10;",
  "```", "");

// ---------------------------------------------------------------- hubs + players
push("## 6. Live hubs", "");
[["NFL graded results", "/nfl/results/"], ["NBA graded results", "/nba/results/"], ["MLB 2026 graded results", "/results/"], ["NFL week card and game previews", "/nfl/previews/"], ["NBA previews", "/nba/previews/"], ["NFL anytime touchdowns board", "/nfl/anytime-touchdowns/"], ["NFL receiving yards board", "/nfl/receiving-yards/"], ["NFL referee leaderboard", "/nfl/referees/"], ["NBA player props workbench", "/nba/tools/player-props/"], ["NBA star player pages", "/nba/players/"], ["NFL matchups", "/nfl/matchups/"], ["NBA matchups", "/nba/matchups/"], ["Research articles", "/articles/"], ["Methodology", "/methodology/"]]
  .filter(([, p]) => fs.existsSync(path.join(ROOT, p.replace(/^\/|#.*$/g, ""), "index.html")))
  .forEach(([n, p]) => push(`- [${n}](${SITE}${p})`));
push("");
const pidx = readJson("data/nba/player-pages-index.json");
if (pidx && pidx.by_id) {
  const teamName = {};
  (readCsv("data/ratings/nba.csv") || []).forEach(r => { if (r.abbr) teamName[r.abbr] = r.team; });
  const pl = Object.values(pidx.by_id).sort((a, b) => (b.pra || 0) - (a.pra || 0));
  push(`### NBA star player prop pages (${pl.length} players, season averages through ${pidx.data_through})`, "");
  push("| Player | Team | PPG | RPG | APG | PRA | Page |", "|---|---|---|---|---|---|---|");
  pl.forEach(p => push(`| ${p.name} | ${teamName[p.team] || p.team} | ${p.ppg} | ${p.rpg} | ${p.apg} | ${p.pra} | ${SITE}${p.url} |`));
  push("");
}

// ---------------------------------------------------------------- cite
push("## 7. How to cite", "", "Plain text:", "",
  `Rivera, L. (${today.slice(0, 4)}). Leo by New Dawn Horizon: graded NFL, NBA and MLB predictions. ${SITE}. Data licensed CC BY 4.0.`,
  "", "BibTeX:", "", "```bibtex",
  `@misc{leo_ndhorizon_${today.slice(0, 4)},`,
  "  author = {Rivera, Lynold},",
  "  title = {Leo by New Dawn Horizon: Graded NFL, NBA and MLB Predictions},",
  `  year = {${today.slice(0, 4)}},`,
  `  howpublished = {\\url{${SITE}}},`,
  "  note = {Open data under CC BY 4.0. Mirrors: Kaggle lynoldrivera/leo-nfl-nba-and-mlb-predictions-graded-2026, Hugging Face flychico/leo-graded-predictions-2026}",
  "}", "```", "",
  "Analysis and education only. Not betting advice. Leo places no bets and promises no wins.", "");

const text = L.join("\n");

// ---------------------------------------------------------------- guard
const banned = [/draftkings/i, /fanduel/i, /betmgm/i, /caesars/i, /bet365/i, /fanatics/i, /espn ?bet/i, /\bvegas\b/i, /\block\b/i, /\btail\b/i, /—/, /–/];
const hits = banned.filter(r => r.test(text)).map(String);
if (hits.length) { console.error("build-llms-full: copy check failed: " + hits.join(", ")); process.exit(CHECK ? 1 : 0); }
if (!CHECK) fs.writeFileSync(OUT, text);
console.log(`build-llms-full: ${CHECK ? "checked" : "wrote " + path.relative(ROOT, OUT)} (${(Buffer.byteLength(text) / 1024).toFixed(1)} KB, ${L.length} lines)`);
