"use strict";
/**
 * Which of a game's two teams a player is on today. One player, one team: a saved line says which GAME he is in, not
 * which side (2026-12-26: lined players were projected for both teams and 28 of 110 landed on their opponent).
 *
 * In order, the first that is one of the two teams: a known trade (data/nba/roster-moves.json) he has not yet shown in
 * a box score, the team he last played for, the team saved with his line. Otherwise null, and he is not projected:
 * no projection beats one for the wrong team.
 */
function teamInGame({ home, away, lastTeam, lineTeam, move }) {
  const here = t => !!t && (t === home || t === away);
  if (move && move.from === lastTeam && here(move.to)) return move.to;
  if (here(lastTeam)) return lastTeam;
  if (here(lineTeam)) return lineTeam;
  return null;
}
module.exports = { teamInGame };
