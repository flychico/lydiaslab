"use strict";
/*
  Leo — truth-grade execution-tier odds and pre-tip injury snapshot logging.

  WHY THIS EXISTS (2026-12-11 Independent Audit)
  ----------------------------------------------
  1. Logging only bestOver/bestUnder across all books overstates real-world ROI
     by 2-4% compared to single-book / consensus execution. Recording best,
     median (computed in decimal payout space), and worst prices at the
     consensus line lets future audits grade all three execution tiers directly.
  2. Overwriting injuries-today.json in place forced historical NBA backtests
     to fall back to post-game box-score absences (look-ahead bias). Appending
     immutable JSONL snapshots strictly for unstarted games (captured_at < tip_utc)
     gives future walk-forward backtests true pre-tip injury inputs.
*/
const fs = require("fs");
const path = require("path");

function americanToDecimal(am) {
  const n = Number(am);
  if (!Number.isFinite(n) || n === 0 || (n > -100 && n < 100)) return null;
  return n > 0 ? 1 + n / 100 : 1 + 100 / (-n);
}

function decimalToAmerican(dec) {
  const d = Number(dec);
  if (!Number.isFinite(d) || d <= 1.000001) return null;
  if (d >= 2.0) return Math.round((d - 1) * 100);
  return Math.round(-100 / (d - 1));
}

/**
 * Summarize a list of American odds across books in decimal payout space.
 * Guarantees decimal(best) >= decimal(median) >= decimal(worst) and never
 * produces invalid American odds in (-100, +100).
 */
function summarizeAmericanPrices(prices) {
  const decs = (prices || [])
    .map(americanToDecimal)
    .filter(d => d !== null)
    .sort((a, b) => a - b);
  if (!decs.length) return { best: null, median: null, worst: null, books: 0 };
  const n = decs.length;
  const mid = n % 2 === 1 ? decs[(n - 1) / 2] : (decs[n / 2 - 1] + decs[n / 2]) / 2;
  return {
    best: decimalToAmerican(decs[n - 1]),
    median: decimalToAmerican(mid),
    worst: decimalToAmerican(decs[0]),
    books: n
  };
}

/**
 * Append an immutable pre-tip injury snapshot for unstarted games only.
 * Hard-enforces capturedAt < game.tip_utc && game.state === "pre" so post-tip
 * information can never leak into the snapshot archive.
 * Deduplicates consecutive identical snapshots to keep files compact.
 */
function appendPreTipInjurySnapshot(file, { capturedAt, date, injuriesAsOf, games, injuries }) {
  const capMs = Date.parse(capturedAt);
  if (!Number.isFinite(capMs)) return { appended: false, reason: "invalid_captured_at", games: 0 };

  const preGames = (games || []).filter(g => {
    const tipMs = Date.parse(g && g.tip_utc);
    return g && g.state === "pre" && Number.isFinite(tipMs) && capMs < tipMs;
  });
  if (!preGames.length) return { appended: false, reason: "no_pretip_games", games: 0 };

  const activeTeams = new Set();
  const gameList = preGames.map(g => {
    activeTeams.add(g.home);
    activeTeams.add(g.away);
    return { game_id: String(g.game_id), tip_utc: g.tip_utc, away: g.away, home: g.home };
  }).sort((a, b) => a.game_id.localeCompare(b.game_id));

  const filteredInj = (injuries || [])
    .filter(p => p && activeTeams.has(p.team))
    .map(p => ({
      id: p.id != null ? String(p.id) : "",
      name: p.name || "",
      team: p.team || "",
      status: p.status || "",
      official_status: p.official_status || p.status || ""
    }))
    .sort((a, b) => (a.team + "|" + a.name).localeCompare(b.team + "|" + b.name));

  const sig = JSON.stringify({ games: gameList, injuries: filteredInj });
  if (fs.existsSync(file)) {
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
    if (lines.length) {
      try {
        const last = JSON.parse(lines[lines.length - 1]);
        const lastSig = JSON.stringify({ games: last.games || [], injuries: last.injuries || [] });
        if (lastSig === sig) return { appended: false, reason: "unchanged", games: gameList.length };
      } catch (_) {}
    }
  }

  fs.mkdirSync(path.dirname(file), { recursive: true });
  const record = {
    captured_at: capturedAt,
    date,
    injuries_as_of: injuriesAsOf || null,
    games: gameList,
    injuries: filteredInj
  };
  fs.appendFileSync(file, JSON.stringify(record) + "\n");
  return { appended: true, games: gameList.length, injuries: filteredInj.length };
}

module.exports = {
  americanToDecimal,
  decimalToAmerican,
  summarizeAmericanPrices,
  appendPreTipInjurySnapshot
};
