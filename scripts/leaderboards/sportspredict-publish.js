#!/usr/bin/env node
// Answers the "Will <team> win the game?" questions in SportsPredict's
// probability challenges (NFL Weekly Challenge 2026, and NBA if joined) with
// Leo's pregame win chance (Ready 30 in business/growth/GROWTH_SPRINT.md).
//
// Only winner questions are answered: Leo does not model third downs,
// turnovers or player yards, and its total and margin chances are not yet
// shown to be calibrated (LEO_HANDOFF.md, Dec 18). Each answer is sent once
// the game is inside the window and then updated (PATCH) on later runs until
// kickoff, so the scored number is Leo's last pregame read.
//
// Env: SPORTSPREDICT_API_KEY, DRY_RUN=1 to print only, WINDOW_MIN (default 360).
'use strict';
const { leoSlate, norm, minutesUntil } = require('./common');

const BASE = 'https://api.sportspredict.com/api/v1';
const KEY = process.env.SPORTSPREDICT_API_KEY || '';
const DRY = process.env.DRY_RUN === '1' || !KEY;
const WINDOW = Number(process.env.WINDOW_MIN || 360);

async function api(path, opts = {}) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok && !(res.status === 409 && opts.allow409)) throw new Error(`${opts.method || 'GET'} ${path} -> ${res.status} ${JSON.stringify(body)}`);
  return body;
}

const list = (x) => (Array.isArray(x) ? x : (x && (x.data || x.items || x.results || x.matches || x.markets || x.lobbies || x.predictions)) || []);
const sportOf = (title) => (/\bnfl\b/i.test(title) ? 'nfl' : /\bnba\b/i.test(title) ? 'nba' : null);
const clamp = (p) => Math.min(99, Math.max(1, Math.round(p * 100)));

async function main() {
  if (!KEY) { console.log('No SPORTSPREDICT_API_KEY: dry run against Leo files only.'); }
  const now = new Date();
  const slates = {};
  for (const s of ['nfl', 'nba']) {
    slates[s] = (await leoSlate(s)).filter((g) => g.status === 'open' && minutesUntil(g.start, now) > 2 && minutesUntil(g.start, now) <= WINDOW);
    console.log(`Leo ${s.toUpperCase()} games inside the ${WINDOW} minute window: ${slates[s].length}`);
  }
  if (!KEY) return;

  const raw = await api('/events?limit=100');
  const all = Array.isArray(raw) ? raw : (raw.data || raw.events || []);
  const events = all.filter((e) => !/ended|closed|completed|finished/i.test(String(e.status)) && sportOf(e.title));
  if (!events.length) console.log(`No NFL or NBA challenge matched. Events seen: ${JSON.stringify(all.map((e) => [e.title, e.type, e.status])).slice(0, 800)}${Array.isArray(raw) ? '' : ' keys ' + Object.keys(raw)}`);
  const mine = list(await api('/predictions'));
  const existing = new Map((Array.isArray(mine) ? mine : []).map((p) => [p.market_id, p]));

  console.log(`Key works: ${events.length} active challenge(s): ${events.map((e) => e.title).join(', ')}; ${existing.size} answer(s) on record`);
  for (const ev of events) {
    const sport = sportOf(ev.title);
    if (!slates[sport].length) continue;
    const lobbies = list(await api(`/lobbies?event_id=${ev.id}`));
    const lobby = lobbies[0];
    console.log(`Lobbies: ${lobbies.length}${lobby ? `, joined ${lobby.joined}` : ''}`);
    if (!lobby) continue;
    if (!lobby.joined) {
      if (DRY) { console.log(`Would join lobby ${lobby.name}`); continue; }
      await api(`/lobbies/${lobby.id}/join`, { method: 'POST', allow409: true });
    }
    const matches = list(await api(`/matches?event_id=${ev.id}&lobby_id=${lobby.id}`));
    console.log(`Matches open: ${matches.length}; ${matches.slice(0, 3).map((m) => `${m.name} @ ${m.closing_time}`).join(' | ')}`);
    const fresh = [];
    for (const m of matches) {
      const g = slates[sport].find((x) => norm(m.name).includes(norm(x.home)) && norm(m.name).includes(norm(x.away))
        && Math.abs(new Date(m.closing_time) - x.start) <= 12 * 3600e3);
      if (!g) continue;
      const markets = list(await api(`/markets?lobby_id=${lobby.id}&match_id=${m.id}`));
      const winQs = markets.filter((mk) => /win the game/i.test(mk.question)).map((mk) => mk.question);
      console.log(`${m.name}: ${markets.length} markets, winner questions: ${JSON.stringify(winQs)}`);
      for (const mk of markets) {
        const hit = /^Will (.+) win the game\?$/i.exec(String(mk.question).trim());
        if (!hit) continue;
        const team = norm(hit[1]);
        const p = team === norm(g.home) ? g.pHome : team === norm(g.away) ? g.pAway : null;
        if (p == null) continue;
        const prob = clamp(p);
        const had = existing.get(mk.id);
        console.log(`${ev.title} | ${mk.question} -> ${prob}${had ? ` (now ${had.probability})` : ''}`);
        if (DRY) continue;
        if (had) { if (had.probability !== prob) await api(`/predictions/${had.id}`, { method: 'PATCH', body: JSON.stringify({ probability: prob }) }); }
        else fresh.push({ market_id: mk.id, lobby_id: lobby.id, probability: prob });
      }
    }
    for (let i = 0; i < fresh.length; i += 50) {
      const r = await api('/predictions/batch', { method: 'POST', body: JSON.stringify({ predictions: fresh.slice(i, i + 50) }) });
      console.log(`Batch: ${r.succeeded}/${r.total} sent`);
      for (const x of r.results || []) if (!x.success) console.log(`  failed ${x.market_id}: ${x.error}`);
    }
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
