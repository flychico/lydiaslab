// DEC-20270102-01: no NBA Leo Pick on a traded player's first game with his new team.
const assert = require("assert");
const PK = require("../lib/nba-picks.js");
const base = { home: "GS", away: "BKN", date: "2026-12-28", leo: { p_home: 0.72 }, market: { home_ml: -180, away_ml: 150, home_spread: -4.5 } };
const debut = JSON.parse(JSON.stringify(base));
debut.leo.trade_shadow = { incoming: { home: [{ name: "New Player", new_team_games: 0 }], away: [] } };
const later = JSON.parse(JSON.stringify(base));
later.leo.trade_shadow = { incoming: { home: [{ name: "New Player", new_team_games: 1 }], away: [] } };
assert.strictEqual(PK.isTradeDebut(base), false);
assert.strictEqual(PK.isTradeDebut(debut), true);
assert.strictEqual(PK.isTradeDebut(later), false, "second game with the new team is not a debut");
assert.strictEqual(PK.pickForGame(debut), null, "no pick on a debut game");
assert.deepStrictEqual(PK.pickForGame(later), PK.pickForGame(base), "later games pick as before");
console.log("test-nba-trade-debut: ok");
