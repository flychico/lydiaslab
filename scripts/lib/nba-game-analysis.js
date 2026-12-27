/**
 * Shared NBA Game-by-Game Prop Breakdown & Trap Analysis Generator.
 * Single source of truth for:
 *   1. data/nba/props-<date>.json (via scripts/build-nba-props-feed.js -> /member-hub/)
 *   2. NBA Member Brief email (via scripts/lib/nba-member-email.js)
 *
 * Copy rules (copywriting skill + Leo standing rules):
 *   - Plain English, specific facts from today's data files, active voice.
 *   - Zero AI tells, zero em-dashes, zero exclamation marks, zero sportsbook names.
 *   - Full team nicknames (never 3-letter codes in reader-facing copy).
 *   - Research & prop breakdown only (not graded public calls).
 */
"use strict";

const URLS = require("./nba-urls");

const N = code => URLS.nick(code);
const MKT_LABEL = { pts: "PTS", reb: "REB", ast: "AST", pra: "PRA" };
const MKT_WORD = { pts: "points", reb: "rebounds", ast: "assists", pra: "PTS+REB+AST" };
const DEF_SD = { pts: 6.2, reb: 2.4, ast: 2.2, pra: 8.2 };
const MIN_GAP = { pts: 0.8, reb: 0.5, ast: 0.5, pra: 1.2 };
const MAX_PRICE = -150;

const r1 = x => (x == null || !Number.isFinite(Number(x))) ? null : Math.round(Number(x) * 10) / 10;
const fmt1 = x => (x == null || !Number.isFinite(Number(x))) ? "" : Number(x).toFixed(1);
const fmtPrice = p => {
  if (p == null || !Number.isFinite(Number(p))) return "even";
  const n = Math.round(Number(p));
  return n > 0 ? `+${n}` : String(n);
};

function statOf(row, mk) {
  // row = [date, opp, min, pts, reb, ast]
  if (mk === "pts") return Number(row[3] || 0);
  if (mk === "reb") return Number(row[4] || 0);
  if (mk === "ast") return Number(row[5] || 0);
  return Number(row[3] || 0) + Number(row[4] || 0) + Number(row[5] || 0);
}

function fmtSpread(game, homeSpread) {
  if (homeSpread == null || !Number.isFinite(Number(homeSpread))) return "Line pending";
  const s = Number(homeSpread);
  if (Math.abs(s) < 0.05) return "Even";
  return s < 0
    ? `${N(game.home)} -${Math.abs(s).toFixed(1)}`
    : `${N(game.away)} -${Math.abs(s).toFixed(1)}`;
}

function joinNames(arr) {
  if (!arr.length) return "";
  if (arr.length === 1) return arr[0];
  if (arr.length === 2) return `${arr[0]} and ${arr[1]}`;
  return `${arr.slice(0, -1).join(", ")}, and ${arr[arr.length - 1]}`;
}

function buildTeamInjuries(game, side, teamPlayers) {
  const code = game[side];
  const nick = N(code);
  const missingObj = (game.latest && game.latest.missing) || (game.leo && game.leo.missing) || {};
  const rawList = Array.isArray(missingObj[side]) ? missingObj[side] : [];

  const outs = [];
  const questionable = [];
  const seen = new Set();

  for (const m of rawList) {
    if (!m || !m.name) continue;
    const key = m.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const st = String(m.official_status || m.status || "").toLowerCase();
    const wt = Number(m.weight || 0);
    const mpg = r1(m.mpg);
    const detail = String(m.detail || "").replace(/\s+-\s+/g, "-").replace(/\s+/g, " ").trim();
    const isGLeague = /g league/i.test(detail);
    const isOut = st === "out" || wt >= 1;
    const isDoubt = st === "doubtful" || (wt >= 0.7 && wt < 1);
    if (isGLeague && (mpg == null || mpg < 16)) continue;
    if ((isOut || isDoubt) && (mpg == null || mpg >= 12 || Number(m.value || 0) >= 1.5)) {
      outs.push({ name: m.name, status: isOut ? "Out" : "Doubtful", mpg, detail });
    } else if ((mpg == null || mpg >= 16) && wt > 0) {
      questionable.push({ name: m.name, status: st ? st.replace("day-to-day", "Day-to-Day") : "Questionable", mpg, detail });
    }
  }

  outs.sort((a, b) => (b.mpg || 0) - (a.mpg || 0));
  questionable.sort((a, b) => (b.mpg || 0) - (a.mpg || 0));
  const outNameSet = new Set(outs.map(o => o.name.toLowerCase()));

  const activePlayers = (teamPlayers || [])
    .filter(p => !/out|doubtful/i.test(p.status || "") && !outNameSet.has(String(p.player || "").toLowerCase()))
    .sort((a, b) => (b.minutes || 0) - (a.minutes || 0));

  const stepUps = activePlayers.slice(0, 3).map(p => ({
    name: p.player,
    minutes: r1(p.minutes)
  }));

  let summary = "";
  if (outs.length) {
    const outLabels = outs.slice(0, 3).map(o => o.mpg != null ? `${o.name} (${o.mpg} mpg)` : o.name);
    const stepText = stepUps.length
      ? ` Next up: ${stepUps.map(s => s.name).join(", ")}.`
      : "";
    summary = `${nick} out: ${outLabels.join(", ")}.${stepText}`;
  } else if (questionable.length) {
    const qLabels = questionable.slice(0, 2).map(q => q.mpg != null ? `${q.name} (${q.status}, ${q.mpg} mpg)` : `${q.name} (${q.status})`);
    summary = `${nick} questionable: ${qLabels.join(", ")}.`;
  } else {
    summary = `${nick}: full rotation expected.`;
  }

  return { team: code, nick, outs, questionable, step_ups: stepUps, summary, _outNameSet: outNameSet };
}

function checkTrap(player, mk, m, side, teamInj) {
  const line = Number(m.line);
  const proj = Number(m.proj);
  const gap = proj - line;
  const openLine = m.open_line != null ? Number(m.open_line) : null;
  const lineMove = m.line_move != null ? Number(m.line_move) : (openLine != null ? r1(line - openLine) : 0);
  const l5 = m.l5_avg != null ? Number(m.l5_avg) : null;
  const l10 = m.l10_avg != null ? Number(m.l10_avg) : null;
  const season = m.season_avg != null ? Number(m.season_avg) : null;
  const l10Hit = m.l10_hit != null ? Number(m.l10_hit) : null;
  const price = side === "over" ? m.over_odds : m.under_odds;

  const played = (player.log || []).filter(row => Number(row[2]) > 0 && row[3] != null);
  const last5 = played.slice(-5);
  const last5Mins = last5.map(r => Number(r[2] || 0));
  const shortExit = last5Mins.some(mn => mn > 0 && mn <= 15);
  const latestRow = last5.length ? last5[last5.length - 1] : null;
  const latestMin = latestRow ? Number(latestRow[2] || 0) : 0;
  const latestVal = latestRow ? statOf(latestRow, mk) : null;

  const mainOut = teamInj && teamInj.outs && teamInj.outs.length ? teamInj.outs[0] : null;
  const teamNick = N(player.team);
  const mktWord = MKT_WORD[mk] || mk;
  const lastName = String(player.player || "").split(" ").slice(-1)[0] || player.player;

  // 1. Skewed-sample Under trap: short-minute exit dragged L5 down, but latest full game cleared the line
  if (side === "under" && shortExit && latestMin >= 26 && latestVal != null && latestVal > line) {
    const shortMin = Math.min(...last5Mins.filter(x => x > 0));
    return {
      trap_type: "Skewed L5 sample",
      severity: Math.abs(gap) + 1.5,
      reason: `A ${shortMin}-minute exit dragged down his L5 (${fmt1(l5)}). He played ${latestMin} minutes and put up ${latestVal} ${mktWord} last game.`
    };
  }

  // 2. Step-Up Under trap: key teammate in this role is OUT and/or line steamed up
  const roleOut =
    (mk === "ast" && player.out_creator) ||
    (mk === "pts" && player.out_scorer) ||
    (mk === "reb" && player.out_rebounder) ||
    (mk === "pra" && (player.out_scorer || player.out_creator));
  const heavyOut = Number(player.team_absent_min || 0) >= 24 && Number(player.minutes || 0) >= 24;

  if (side === "under" && (roleOut || heavyOut) && mainOut) {
    let reason;
    if (lineMove > 0 && openLine != null && l5 != null && l5 >= line) {
      reason = `Line moved from ${openLine} to ${line} and he is averaging ${fmt1(l5)} over his last 5 with ${mainOut.name} out.`;
    } else if (lineMove > 0 && openLine != null) {
      reason = `Line moved up from ${openLine} to ${line} with ${mainOut.name} (${mainOut.mpg} mpg) out. Skip fading ${lastName} into extra usage.`;
    } else if (l5 != null && l5 >= line) {
      reason = `Averaging ${fmt1(l5)} over his last 5 while ${mainOut.name} sits, well above Leo's ${fmt1(proj)}.`;
    } else {
      reason = `${teamNick} are missing ${mainOut.name} (${mainOut.mpg} mpg), leaving ${lastName} with more touches than his baseline.`;
    }
    return {
      trap_type: "Step-up Under trap",
      severity: Math.abs(gap) + (lineMove > 0 ? 1.4 : 0.9) + (l5 != null && l5 >= line ? 0.6 : 0),
      reason
    };
  }

  // 3. Hot-form Under trap: L5, L10, and season averages all sit above the line
  if (side === "under" && l5 != null && l10 != null && l5 > line && l10 > line && (season == null || season >= line - 0.5)) {
    const moveNote = (lineMove > 0 && openLine != null) ? ` Line already moved from ${openLine} to ${line}.` : "";
    return {
      trap_type: "Hot-form Under trap",
      severity: Math.abs(gap) + 0.8 + (lineMove > 0 ? 0.6 : 0),
      reason: `Cleared ${line} across both his last 5 (${fmt1(l5)}) and last 10 (${fmt1(l10)}), despite Leo's ${fmt1(proj)}.${moveNote}`
    };
  }

  // 4. Reverse line-steam trap: market moved sharply against Leo
  if (side === "under" && lineMove >= 1.0 && openLine != null) {
    return {
      trap_type: "Line-steam trap",
      severity: Math.abs(gap) + 0.7,
      reason: `Market steamed this from ${openLine} to ${line} against Leo's ${fmt1(proj)}.`
    };
  }
  if (side === "over" && lineMove <= -1.0 && openLine != null && l5 != null && l5 < line) {
    return {
      trap_type: "Line-steam trap",
      severity: Math.abs(gap) + 0.7,
      reason: `Line dropped from ${openLine} to ${line} and his L5 sits at ${fmt1(l5)}.`
    };
  }

  // 5. Cold-form Over trap: both L5 and L10 well below line with no injury vacuum
  if (side === "over" && l5 != null && l10 != null && l5 < line - 0.5 && l10 < line - 0.5 && (l10Hit == null || l10Hit <= 0.4) && Number(player.team_absent_min || 0) < 20) {
    return {
      trap_type: "Cold-form Over trap",
      severity: Math.abs(gap) + 0.4,
      reason: `Cleared ${line} in only ${Math.round((l10Hit || 0) * 100)}% of his last 10 (L5 ${fmt1(l5)}) with no rotation absence to lift volume.`
    };
  }

  // 6. Heavy-juice price trap (worse than -150)
  if (price != null && Number(price) < MAX_PRICE) {
    return {
      trap_type: "Price-cap trap",
      severity: Math.abs(gap) + 0.2,
      reason: `At ${fmtPrice(price)}, the juice is past the -150 cap.`
    };
  }

  return null;
}

function buildPropReason(player, mk, m, side, teamInj, blowoutWatch) {
  const line = Number(m.line);
  const openLine = m.open_line != null ? Number(m.open_line) : null;
  const lineMove = m.line_move != null ? Number(m.line_move) : 0;
  const l5 = m.l5_avg != null ? Number(m.l5_avg) : null;
  const l10 = m.l10_avg != null ? Number(m.l10_avg) : null;
  const l10Hit = m.l10_hit != null ? Number(m.l10_hit) : null;
  const price = side === "over" ? m.over_odds : m.under_odds;
  const mainOut = teamInj && teamInj.outs && teamInj.outs.length ? teamInj.outs[0] : null;
  const mktWord = MKT_WORD[mk] || mk;
  const minTxt = player.minutes != null ? `${Math.round(Number(player.minutes))} min` : "";

  let tag = side === "over" ? "Form + model align" : "Clean under";
  let reason = "";

  if (side === "over") {
    const hitN = l10Hit != null ? Math.round(l10Hit * 10) : null;
    const hasOut = Boolean(mainOut && Number(player.team_absent_min || 0) >= 20);
    if (lineMove > 0 && openLine != null) {
      tag = "Line moving Leo's way";
      reason = hasOut
        ? `Line moved from ${openLine} to ${line} with ${mainOut.name} out${l5 != null ? `, and he is at ${fmt1(l5)} ${mktWord} over his last 5` : ""}.`
        : `Line moved from ${openLine} to ${line}${hitN != null ? ` after clearing this in ${hitN} of his last 10` : ""}.`;
    } else if (hasOut && hitN != null && hitN >= 6) {
      tag = "Injury vacuum";
      reason = `Cleared this in ${hitN} of his last 10, and ${mainOut.name} sitting leaves ${minTxt || "heavy minutes"} open.`;
    } else if (hasOut) {
      tag = "Injury vacuum";
      reason = `${mainOut.name} (${mainOut.mpg} mpg) is out${l5 != null ? `, and recent form sits at ${fmt1(l5)} L5` : ""} across ${minTxt || "projected minutes"}.`;
    } else if (hitN != null && hitN >= 6 && l5 != null) {
      reason = `Hit in ${hitN} of his last 10 (L5 ${fmt1(l5)})${price != null && Number(price) >= -115 ? ` at a playable ${fmtPrice(price)}` : ""}.`;
    } else {
      reason = `Projected for ${minTxt || "full minutes"}${l5 != null && l10 != null ? ` with ${fmt1(l5)} L5 and ${fmt1(l10)} L10` : ""}.`;
    }
  } else {
    const underN = l10Hit != null ? Math.round((1 - l10Hit) * 10) : null;
    if (lineMove < 0 && openLine != null) {
      tag = "Line moving Leo's way";
      reason = `Line dropped from ${openLine} to ${line}${underN != null ? `, and he stayed under in ${underN} of his last 10` : ""}.`;
    } else if (blowoutWatch && Number(player.minutes || 0) >= 28) {
      tag = "Blowout risk";
      reason = `Blowout risk could cost late minutes${l5 != null ? `, and his L5 is already at ${fmt1(l5)}` : ""}.`;
    } else if (underN != null && underN >= 6) {
      reason = `Stayed under in ${underN} of his last 10${l5 != null ? ` (L5 ${fmt1(l5)})` : ""} across ${minTxt || "projected minutes"}.`;
    } else {
      reason = `Recent pace (${l5 != null ? `${fmt1(l5)} L5` : "below line"}) sits under ${line}${price != null && Number(price) >= -115 ? ` at ${fmtPrice(price)}` : ""}.`;
    }
  }

  return { tag, reason };
}

function analyzeGame(game, gamePlayers) {
  const L = game.leo || {};
  const mk = game.market || {};
  const proj = L.projected || {};
  const homeMargin = L.home_margin != null ? Number(L.home_margin) : null;
  const absMargin = homeMargin != null ? Math.abs(homeMargin) : 0;
  const leoFavCode = (L.p_home != null ? L.p_home >= 0.5 : (homeMargin || 0) >= 0) ? game.home : game.away;
  const leoProbPct = L.p_home != null ? Math.round(Math.max(L.p_home, 1 - L.p_home) * 100) : null;
  const leoSpreadVal = homeMargin != null ? -homeMargin : null; // home spread convention: negative = home favored
  const leoSpreadText = fmtSpread(game, leoSpreadVal);
  const marketSpreadText = fmtSpread(game, mk.home_spread);
  const blowoutWatch = absMargin >= 8.5;
  const blowoutNote = blowoutWatch
    ? `Blowout watch: Leo projects a ${absMargin.toFixed(1)}-point ${N(leoFavCode)} win. Starters risk losing 3 to 5 fourth-quarter minutes if the margin opens up.`
    : "";

  const totalBits = [];
  if (mk.total != null) totalBits.push(`Total ${mk.total}${proj.total != null ? ` (Leo ${proj.total})` : ""}`);
  else if (proj.total != null) totalBits.push(`Leo total ${proj.total}`);
  if (proj.pace != null) totalBits.push(`Pace ${proj.pace}`);

  const summaryLine = [
    `Market ${marketSpreadText} (Leo ${leoSpreadText})`,
    ...totalBits
  ].join(" · ");

  const awayPlayers = (gamePlayers || []).filter(p => p.team === game.away);
  const homePlayers = (gamePlayers || []).filter(p => p.team === game.home);
  const awayInj = buildTeamInjuries(game, "away", awayPlayers);
  const homeInj = buildTeamInjuries(game, "home", homePlayers);
  const injByTeam = { [game.away]: awayInj, [game.home]: homeInj };

  const cleanCandidates = [];
  const trapCandidates = [];

  for (const p of (gamePlayers || [])) {
    if (/out|doubtful/i.test(p.status || "")) continue;
    const teamInj = injByTeam[p.team];
    if (teamInj && teamInj._outNameSet && teamInj._outNameSet.has(String(p.player || "").toLowerCase())) continue;
    if (Number(p.minutes || 0) < 18) continue;
    const played = (p.log || []).filter(row => Number(row[2]) > 0 && row[3] != null);
    const last5Rows = played.slice(-5);

    for (const mkKey of ["pts", "reb", "ast", "pra"]) {
      const m = p.markets && p.markets[mkKey];
      if (!m || m.line == null || m.proj == null) continue;
      const line = Number(m.line);
      const pVal = Number(m.proj);
      const gap = r1(pVal - line);
      if (gap == null || Math.abs(gap) < (MIN_GAP[mkKey] || 0.5)) continue;
      const side = gap > 0 ? "over" : "under";
      const price = side === "over" ? m.over_odds : m.under_odds;
      const sd = Number(m.sd) || DEF_SD[mkKey] || 4.0;
      const zScore = Math.abs(gap) / sd;
      const trap = checkTrap(p, mkKey, m, side, teamInj);

      if (trap) {
        trapCandidates.push({
          player: p.player,
          team: p.team,
          team_nick: N(p.team),
          market: mkKey,
          market_label: MKT_LABEL[mkKey],
          side,
          line,
          open_line: m.open_line != null ? Number(m.open_line) : null,
          line_move: m.line_move != null ? Number(m.line_move) : null,
          price: price != null ? Math.round(Number(price)) : null,
          proj: r1(pVal),
          gap,
          z_score: Math.round(zScore * 100) / 100,
          trap_type: trap.trap_type,
          severity: trap.severity,
          reason: trap.reason
        });
        continue;
      }

      if (Number(p.minutes || 0) < 20) continue;

      let score = zScore;
      const l5 = m.l5_avg != null ? Number(m.l5_avg) : null;
      const l10 = m.l10_avg != null ? Number(m.l10_avg) : null;
      const l10Hit = m.l10_hit != null ? Number(m.l10_hit) : null;
      const lineMove = m.line_move != null ? Number(m.line_move) : 0;

      if (l5 != null && (side === "over" ? l5 > line : l5 < line)) score += 0.25;
      if (l10 != null && (side === "over" ? l10 > line : l10 < line)) score += 0.20;
      if (l10Hit != null && (side === "over" ? l10Hit >= 0.6 : l10Hit <= 0.4)) score += 0.15;
      if (side === "over" && (
        (mkKey === "ast" && p.out_creator) ||
        (mkKey === "pts" && p.out_scorer) ||
        (mkKey === "reb" && p.out_rebounder) ||
        (mkKey === "pra" && (p.out_scorer || p.out_creator))
      ) && Number(p.minutes || 0) >= 24) {
        score += 0.28;
      }
      if (side === "over" && lineMove > 0) score += 0.12;
      if (side === "under" && lineMove < 0) score += 0.12;
      if (blowoutWatch && side === "over" && Number(p.minutes || 0) >= 30) score -= 0.10;
      if (price != null && Number(price) < -130) score -= 0.08;

      const { tag, reason } = buildPropReason(p, mkKey, m, side, teamInj, blowoutWatch);
      cleanCandidates.push({
        player: p.player,
        team: p.team,
        team_nick: N(p.team),
        market: mkKey,
        market_label: MKT_LABEL[mkKey],
        side,
        line,
        open_line: m.open_line != null ? Number(m.open_line) : null,
        line_move: m.line_move != null ? Number(m.line_move) : null,
        price: price != null ? Math.round(Number(price)) : null,
        proj: r1(pVal),
        gap,
        z_score: Math.round(zScore * 100) / 100,
        l5_avg: l5,
        l10_avg: l10,
        season_avg: m.season_avg != null ? Number(m.season_avg) : null,
        l10_hit_pct: l10Hit != null ? Math.round((side === "over" ? l10Hit : (1 - l10Hit)) * 100) : null,
        last5_vals: last5Rows.map(r => statOf(r, mkKey)),
        tag,
        reason,
        _score: score
      });
    }
  }

  // Pick up to 3 top props (max 1 per player)
  cleanCandidates.sort((a, b) => b._score - a._score);
  const topProps = [];
  const usedPropPlayers = new Set();
  for (const c of cleanCandidates) {
    if (usedPropPlayers.has(c.player)) continue;
    usedPropPlayers.add(c.player);
    const { _score, ...clean } = c;
    topProps.push(clean);
    if (topProps.length >= 3) break;
  }

  // Pick up to 2 biggest traps (max 1 per player, prefer non-price-cap traps first)
  trapCandidates.sort((a, b) => {
    const aPriceOnly = a.trap_type === "Price-cap trap" ? 1 : 0;
    const bPriceOnly = b.trap_type === "Price-cap trap" ? 1 : 0;
    if (aPriceOnly !== bPriceOnly) return aPriceOnly - bPriceOnly;
    return b.severity - a.severity;
  });
  const traps = [];
  const usedTrapPlayers = new Set();
  for (const t of trapCandidates) {
    if (usedTrapPlayers.has(t.player)) continue;
    usedTrapPlayers.add(t.player);
    const { severity, ...clean } = t;
    traps.push(clean);
    if (traps.length >= 2) break;
  }

  const { _outNameSet: _a, ...awayInjClean } = awayInj;
  const { _outNameSet: _h, ...homeInjClean } = homeInj;
  return {
    game_id: String(game.game_id),
    away: game.away,
    home: game.home,
    away_nick: N(game.away),
    home_nick: N(game.home),
    tip_utc: game.tip_utc,
    url: game.url || URLS.gamePath(game),
    script: {
      leo_fav_nick: N(leoFavCode),
      leo_prob_pct: leoProbPct,
      leo_margin: r1(absMargin),
      leo_spread_text: leoSpreadText,
      market_spread_text: marketSpreadText,
      market_total: mk.total != null ? Number(mk.total) : null,
      leo_total: proj.total != null ? Number(proj.total) : null,
      pace: proj.pace != null ? Number(proj.pace) : null,
      blowout_watch: blowoutWatch,
      blowout_note: blowoutNote,
      summary_line: summaryLine
    },
    injuries: {
      away: awayInjClean,
      home: homeInjClean
    },
    top_props: topProps,
    traps
  };
}

function analyzeSlate(picksDoc, playersList) {
  const byGame = new Map();
  for (const p of (playersList || [])) {
    const gid = String(p.game_id);
    if (!byGame.has(gid)) byGame.set(gid, []);
    byGame.get(gid).push(p);
  }
  const out = {};
  for (const g of ((picksDoc && picksDoc.games) || [])) {
    if (!g.leo) continue;
    const gid = String(g.game_id);
    out[gid] = analyzeGame(g, byGame.get(gid) || []);
  }
  return out;
}

module.exports = { analyzeGame, analyzeSlate, fmtPrice, MKT_LABEL };
