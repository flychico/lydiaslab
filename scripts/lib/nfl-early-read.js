"use strict";
/**
 * Which early reads a matchup rebuild may show (2026-12-31).
 * The overnight grading run rebuilds today's pages without --early, before the game-day gather has frozen
 * a read, and Ravens at Bengals lost Leo's win chance at 5:53am ET. So any rebuild before kickoff keeps the
 * latest early read, marked early, with the time it was made. The frozen read always wins (the caller looks
 * there first), and after kickoff an early read is never brought back.
 */
function etNow(now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(now).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}
/** picks: picks-<date>.json rows. games: [{game_id, gametime "HH:MM" ET}]. prev: the matchup file being replaced. */
function earlyReads({ picks, games, prev, target, early, now = new Date() }) {
  const at = now.toISOString(), clock = etNow(now);
  const open = new Set((games || []).filter(g => /^\d\d:\d\d$/.test(g.gametime || "") && `${target} ${g.gametime}` > clock).map(g => g.game_id));
  const was = new Map((Array.isArray(prev) ? prev : []).filter(m => m.leo && m.leo.early && m.leo.captured_at).map(m => [m.game_id, m.leo.captured_at]));
  return (Array.isArray(picks) ? picks : []).filter(x => early || open.has(x.game_id))
    .map(x => ({ ...x, captured_at: x.generated_at || (early ? at : was.get(x.game_id) || null), minutes_before_kickoff: null, early: true }));
}
module.exports = { earlyReads };
