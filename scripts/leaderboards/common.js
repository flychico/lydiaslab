// Shared helpers for publishing Leo's pregame win chances to outside
// leaderboards (Pickpockt, SportsPredict). Reads the same public files
// readers see at https://ndhorizon.com/data-feed/.
'use strict';

const SITE = process.env.LEO_SITE || 'https://ndhorizon.com';

async function readCsv(url) {
  const res = await fetch(url, { headers: { 'cache-control': 'no-cache' } });
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
  const text = await res.text();
  const [head, ...lines] = text.trim().split(/\r?\n/);
  const cols = head.split(',');
  return lines.filter(Boolean).map((line) => {
    const vals = line.split(',');
    const row = {};
    cols.forEach((c, i) => { row[c] = vals[i]; });
    return row;
  });
}

// Leo's current slate for a sport ("nba" or "nfl").
async function leoSlate(sport) {
  const rows = await readCsv(`${SITE}/data/predictions/${sport}.csv`);
  return rows.map((r) => ({
    sport,
    gameId: r.game_id,
    start: new Date(r.start_utc),
    away: r.away_team,
    home: r.home_team,
    pAway: Number(r.leo_win_prob_away),
    pHome: Number(r.leo_win_prob_home),
    status: r.status,
    model: r.model_version,
  })).filter((g) => g.away && g.home && Number.isFinite(g.pHome) && Number.isFinite(g.pAway));
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Fair American odds for probability p (no margin).
function fairAmerican(p) {
  if (p >= 0.5) return -Math.max(100, Math.round((100 * p) / (1 - p)));
  return Math.max(100, Math.round((100 * (1 - p)) / p));
}

const minutesUntil = (d, now = new Date()) => (d.getTime() - now.getTime()) / 60000;

module.exports = { SITE, readCsv, leoSlate, norm, fairAmerican, minutesUntil };
