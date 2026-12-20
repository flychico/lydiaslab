"use strict";
/**
 * NBA Traded-Player Incoming Credit (Shadow for Monday 2026-12-21 rule review).
 *
 * Problem: data/nba/roster-moves.json marks traded players OUT for their old team
 * (`from`), subtracting their value there, but credits nothing to their new team
 * (`to`) until they log enough games for `to`'s rolling ratings and rotation
 * impacts to absorb them.
 *
 * Shadow rule (zero sportsbook inputs):
 *   - For each active move (effective <= date) where `mv.to === team`:
 *     1. Count `nNew` games played for `mv.to` on/after `mv.effective` (before `date`).
 *     2. Linear fade-out `decay = Math.max(0, 1 - nNew / FADE_GAMES)` (FADE_GAMES = 15)
 *        so team ratings never double-count once the player is baked into `to`.
 *     3. Compute his pre-trade `value` (same formula as `nba-model.js` `regulars()`)
 *        and `rawImpact` (from `impacts` map) from his `mv.from` games.
 *     4. Check his availability for `mv.to` via `newTeamSitWeight(player)` (0 = active,
 *        1 = Out). If he is Out for his new team, incoming credit is 0.
 *     5. Apply `CHEM_DISCOUNT = 0.75` (initial role/chemistry ramp-up on a new team):
 *          lost_credit = decay * (1 - sitNew) * 0.75 * oldValue
 *          bpm_credit  = (not yet in impacts under mv.to) ? decay * (1 - sitNew) * 0.75 * oldRawImpact : 0
 *   - In `leo-nba-v3`:
 *       f_shadow.lost_d       = f.lost_d - (home.lost_credit - away.lost_credit)
 *       f_shadow.active_bpm_d = f.active_bpm_d + (home.bpm_credit - away.bpm_credit)
 */
const fs = require("fs");
const path = require("path");
const OFF_INJ = require("./nba-official-injuries");
const M = require("./nba-model");

const FADE_GAMES = 15;
const CHEM_DISCOUNT = 0.75;
const REPLACEMENT_GPM = 0.35; // matches nba-model.js REPLACEMENT_GPM

function loadMoves(dataDir, date) {
  try {
    const doc = JSON.parse(fs.readFileSync(path.join(dataDir, "roster-moves.json"), "utf8"));
    return (doc.moves || []).filter(mv => mv && mv.name && mv.from && mv.to && !(mv.effective && mv.effective > date));
  } catch (e) {
    return [];
  }
}

/**
 * Compute incoming trade credit for `team` on `date`.
 */
function incomingCredit(team, date, moves, { regs, impacts, seasonPlayers, newTeamSitWeight }) {
  const mine = moves.filter(mv => mv.to === team);
  if (!mine.length) return { lost_credit: 0, bpm_credit: 0, players: [] };

  let lost_credit = 0;
  let bpm_credit = 0;
  const players = [];

  for (const mv of mine) {
    const key = OFF_INJ.normName(mv.name);
    // Count games already played for the new team on/after effective date.
    let nNew = 0;
    let playerId = "";
    const oldRows = [];
    for (const p of seasonPlayers || []) {
      if (OFF_INJ.normName(p.name) !== key) continue;
      if (!playerId && p.id) playerId = String(p.id);
      if (p.played && p.minutes > 0) {
        if (p.team === mv.to && (!mv.effective || p.date >= mv.effective)) nNew++;
        if (p.team === mv.from) oldRows.push(p);
      }
    }
    const decay = Math.max(0, 1 - nNew / FADE_GAMES);
    if (decay <= 0) continue;

    // Pre-trade regular value: prefer existing `regs` entry on `mv.from`, else compute from `oldRows`.
    const regOld = (regs || []).find(r => r.team === mv.from && OFF_INJ.normName(r.name) === key);
    let oldValue = regOld ? regOld.value : 0;
    let mpg = regOld ? regOld.mpg : 0;
    if (!regOld && oldRows.length >= 3) {
      const g = oldRows.slice(-20);
      const mins = g.reduce((s, r) => s + r.minutes, 0);
      mpg = mins / g.length;
      const gpm = mins > 0 ? g.reduce((s, r) => s + r.gmsc, 0) / Math.max(1, mins) : 0;
      if (mpg >= 14) oldValue = Math.max(0, mpg * (gpm - REPLACEMENT_GPM));
    }
    if (!playerId && regOld && regOld.id) playerId = String(regOld.id);

    // Pre-trade active lineup impact (only credit if not already under `mv.to` in `impacts`).
    let oldImpact = null;
    if (impacts) {
      for (const imp of impacts.values()) {
        if (OFF_INJ.normName(imp.name) === key) { oldImpact = imp; break; }
      }
    }
    const rawImpact = (oldImpact && oldImpact.team !== mv.to) ? (oldImpact.rawImpact || 0) : 0;

    if (oldValue <= 0 && rawImpact === 0) continue;

    const sitW = typeof newTeamSitWeight === "function"
      ? newTeamSitWeight({ id: playerId, name: mv.name, team: mv.to })
      : 0;
    const activeShare = Math.max(0, Math.min(1, 1 - (sitW || 0)));
    const mult = decay * activeShare * CHEM_DISCOUNT;
    const lc = mult * oldValue;
    const bc = mult * rawImpact;

    lost_credit += lc;
    bpm_credit += bc;
    players.push({
      name: mv.name,
      from: mv.from,
      to: mv.to,
      effective: mv.effective || "",
      new_team_games: nNew,
      decay: +decay.toFixed(2),
      active_share: +activeShare.toFixed(2),
      mpg: +mpg.toFixed(1),
      old_value: +oldValue.toFixed(2),
      lost_credit: +lc.toFixed(2),
      bpm_credit: +bc.toFixed(3)
    });
  }

  return {
    lost_credit: +lost_credit.toFixed(3),
    bpm_credit: +bpm_credit.toFixed(4),
    players
  };
}

/**
 * Evaluate shadow `leo-nba-v3` prediction with incoming trade credits applied.
 * Returns null if neither team has any active incoming traded players.
 */
function shadowPredict(model, f, basePred, homeCredit, awayCredit) {
  if (!homeCredit.players.length && !awayCredit.players.length) return null;
  const fs = {
    ...f,
    lost_d: (f.lost_d || 0) - (homeCredit.lost_credit - awayCredit.lost_credit),
    active_bpm_d: (f.active_bpm_d || 0) + (homeCredit.bpm_credit - awayCredit.bpm_credit)
  };
  const pred = M.predict(model, fs);
  const r1 = x => Math.round(x * 10) / 10;
  return {
    margin: r1(pred.margin),
    p_home: +pred.p_home.toFixed(4),
    delta_margin: r1(pred.margin - basePred.margin),
    delta_p_home: +(pred.p_home - basePred.p_home).toFixed(4),
    chem_discount: CHEM_DISCOUNT,
    fade_games: FADE_GAMES,
    incoming: {
      home: homeCredit.players,
      away: awayCredit.players
    }
  };
}

module.exports = { loadMoves, incomingCredit, shadowPredict, FADE_GAMES, CHEM_DISCOUNT };
