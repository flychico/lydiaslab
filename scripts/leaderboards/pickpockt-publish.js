#!/usr/bin/env node
// Publishes Leo's NBA winner for each game to the private Pickpockt model
// "Leo NBA Moneyline" (Ready 28 in business/growth/GROWTH_SPRINT.md).
//
// One pick per game: the side Leo gives the higher win chance, at Leo's fair
// American price. Published only once the game is inside the publish window
// (default 3 hours before tip; the run after each Leo NBA publish catches it) so the number is Leo's last pregame read.
// Pickpockt picks are permanent and cannot be edited; externalId is
// deterministic, so a rerun returns "existing" instead of a duplicate.
//
// Env: PICKPOCKT_API_KEY (GitHub secret PICKPOCT_API_KEY), DRY_RUN=1 to print only,
//      WINDOW_MIN (default 180).
'use strict';
const { leoSlate, norm, fairAmerican, minutesUntil } = require('./common');

const BASE = 'https://pickpockt.com/api/publisher/v1';
const KEY = process.env.PICKPOCKT_API_KEY || '';
const DRY = process.env.DRY_RUN === '1' || !KEY;
const WINDOW = Number(process.env.WINDOW_MIN || 180);

async function api(path, opts = {}) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${opts.method || 'GET'} ${path} -> ${res.status} ${JSON.stringify(body.error || body)}`);
  return body;
}

async function listEvents(from, to) {
  const out = [];
  let offset = 0;
  for (;;) {
    const q = new URLSearchParams({ sport: 'nba', from: from.toISOString(), to: to.toISOString(), limit: '100', offset: String(offset) });
    const page = await api(`/events?${q}`);
    out.push(...(page.events || []));
    if (page.nextOffset == null) break;
    offset = page.nextOffset;
  }
  return out;
}

const names = (c) => [c && c.name, c && c.shortName].filter(Boolean).map(norm);
const sameTeam = (leoName, comp) => {
  const n = norm(leoName);
  return names(comp).some((x) => x && (x === n || n.endsWith(' ' + x)));
};

async function main() {
  const now = new Date();
  if (KEY) {
    const me = await api('/me');
    console.log(`Key model: ${me.account.displayName} (${me.account.visibility}), scope ${JSON.stringify(me.account.scope)}`);
  }
  const slate = (await leoSlate('nba')).filter((g) => {
    const m = minutesUntil(g.start, now);
    return g.status === 'open' && m > 2 && m <= WINDOW;
  });
  console.log(`Leo NBA games inside the ${WINDOW} minute window: ${slate.length}`);
  if (!slate.length) return;

  if (DRY && !KEY) console.log('No PICKPOCKT_API_KEY: dry run, nothing is sent.');
  let events = [];
  if (KEY) {
    events = await listEvents(new Date(now.getTime() - 3600e3), new Date(now.getTime() + (WINDOW + 180) * 60e3));
  }

  const picks = [];
  for (const g of slate) {
    const homeSide = g.pHome >= g.pAway;
    const p = homeSide ? g.pHome : g.pAway;
    const pick = { selection: homeSide ? 'home' : 'away', predictedPrice: fairAmerican(p), confidence: Math.round(p * 100) };
    const ev = events.find((e) => e.homeCompetitor && e.awayCompetitor
      && sameTeam(g.home, e.homeCompetitor) && sameTeam(g.away, e.awayCompetitor)
      && Math.abs(new Date(e.startsAt) - g.start) <= 3 * 3600e3
      && (e.allowedMarkets || []).includes('moneyline'));
    console.log(`${g.away} at ${g.home}: Leo ${homeSide ? g.home : g.away} ${Math.round(p * 1000) / 10}% -> ${pick.selection} ${pick.predictedPrice}${KEY ? (ev ? ` (event ${ev.id})` : ' (NO MATCHING EVENT, skipped)') : ''}`);
    if (!ev) continue;
    picks.push({ externalId: `leo.${g.model}.nba.${g.gameId}.moneyline`, eventId: ev.id, market: 'moneyline', isPick: true, ...pick });
  }
  if (DRY || !picks.length) { if (picks.length) console.log(JSON.stringify({ picks }, null, 2)); return; }
  const res = await api('/picks', { method: 'POST', body: JSON.stringify({ picks }) });
  for (const r of res.results || []) console.log(`${r.externalId}: ${r.status} ${r.publishedAt || ''}`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
