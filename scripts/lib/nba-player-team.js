"use strict";
/**
 * Which of a game's two teams a player is on today. One player, one team: a saved line says which GAME he is in, not
 * which side (2026-12-26: lined players were projected for both teams and 28 of 110 landed on their opponent).
 *
 * In order, the first that is one of the two teams: a known trade (data/nba/roster-moves.json) he has not yet shown in
 * a box score (and then no other team), the team he last played for, the team saved with his line. Otherwise null, and he is not projected:
 * no projection beats one for the wrong team.
 */
function teamInGame({ home, away, lastTeam, lineTeam, move }) {
  const here = t => !!t && (t === home || t === away);
  // Traded away and not yet in a box score for his new team: he is on the new team only. If the new team is not in
  // this game, he is in neither side (2027-01-01: Anthony Davis, traded to the Warriors, was projected for the Wizards).
  if (move && move.from === lastTeam) return here(move.to) ? move.to : null;
  if (here(lastTeam)) return lastTeam;
  if (here(lineTeam)) return lineTeam;
  return null;
}
module.exports = { teamInGame };
