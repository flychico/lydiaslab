/**
 * Leo shared game card component (UMD: works in Node.js and the browser).
 *
 * Single source of truth for:
 *   - Model probability & no-vig math (cover_prob, over_prob, under_prob, market_p_home)
 *   - Reliability tags from real injury/practice reports + 6-hour stale-line check
 *   - Normalized card data from NFL matchup JSON or NBA picks JSON
 *   - Web card HTML (used on matchup pages, scoreboards, and previews)
 *   - Compact table HTML (optional view on previews)
 *   - Inline-styled email card HTML (used in both free NFL and NBA emails)
 *
 * Walk-forward calibration gate (2026-12-18):
 *   cover_prob and over_prob/under_prob are computed and stored in JSON from each
 *   model's own residual SD, but DISPLAY_CALIBRATED stays false until walk-forward
 *   buckets support the percentages. Cards show points better than the line only.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LeoGameCard = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MODEL_SD = {
    nfl_margin: 12.928, // data/nfl/margin-v2-model.json resid_sd
    nfl_total: 13.151,  // 2022-2025 leo-nfltot-v2 resid_sd
    nba_margin: 13.82,  // data/nba/model.json walk-forward resid_sd
    nba_total: 18.5     // leo-nba-points-v2 residual SD
  };

  // Calibration gate: only flip to true once walk-forward buckets track predicted %.
  const DISPLAY_CALIBRATED = {
    nflSpread: false,
    nflTotal: false,
    nbaSpread: false,
    nbaTotal: false
  };

  const STALE_MS = 6 * 3600 * 1000;

  const NFL_NICK = {
    ARI: "Cardinals", ATL: "Falcons", BAL: "Ravens", BUF: "Bills",
    CAR: "Panthers", CHI: "Bears", CIN: "Bengals", CLE: "Browns",
    DAL: "Cowboys", DEN: "Broncos", DET: "Lions", GB: "Packers",
    HOU: "Texans", IND: "Colts", JAX: "Jaguars", JAC: "Jaguars",
    KC: "Chiefs", LA: "Rams", LAR: "Rams", LAC: "Chargers",
    LV: "Raiders", MIA: "Dolphins", MIN: "Vikings", NE: "Patriots",
    NO: "Saints", NYG: "Giants", NYJ: "Jets", PHI: "Eagles",
    PIT: "Steelers", SEA: "Seahawks", SF: "49ers", TB: "Buccaneers",
    TEN: "Titans", WAS: "Commanders", WSH: "Commanders"
  };

  const NBA_NICK = {
    ATL: "Hawks", BOS: "Celtics", BKN: "Nets", CHA: "Hornets",
    CHI: "Bulls", CLE: "Cavaliers", DAL: "Mavericks", DEN: "Nuggets",
    DET: "Pistons", GS: "Warriors", GSW: "Warriors", HOU: "Rockets",
    IND: "Pacers", LAC: "Clippers", LAL: "Lakers", MEM: "Grizzlies",
    MIA: "Heat", MIL: "Bucks", MIN: "Timberwolves", NO: "Pelicans",
    NOP: "Pelicans", NY: "Knicks", NYK: "Knicks", OKC: "Thunder",
    ORL: "Magic", PHI: "76ers", PHX: "Suns", POR: "Trail Blazers",
    SAC: "Kings", SA: "Spurs", SAS: "Spurs", TOR: "Raptors",
    UTA: "Jazz", UTAH: "Jazz", WAS: "Wizards", WSH: "Wizards"
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function nflNick(code, fallback) {
    const k = String(code || "").toUpperCase();
    return NFL_NICK[k] || fallback || k;
  }

  function nbaNick(code, fullName) {
    const k = String(code || "").toUpperCase();
    if (NBA_NICK[k]) return NBA_NICK[k];
    if (fullName) {
      const parts = String(fullName).trim().split(/\s+/);
      return parts[parts.length - 1];
    }
    return k;
  }

  function normCdf(x) {
    if (!Number.isFinite(x)) return null;
    const sign = x < 0 ? -1 : 1;
    const z = Math.abs(x) / Math.SQRT2;
    const t = 1 / (1 + 0.3275911 * z);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
    return 0.5 * (1 + sign * y);
  }

  function mlToImplied(ml) {
    const v = Number(ml);
    if (!Number.isFinite(v) || v === 0) return null;
    return v < 0 ? (-v) / (-v + 100) : 100 / (v + 100);
  }

  function noVigHome(homeMl, awayMl) {
    const ph = mlToImplied(homeMl);
    const pa = mlToImplied(awayMl);
    if (ph == null || pa == null || (ph + pa) <= 0) return null;
    return +(ph / (ph + pa)).toFixed(4);
  }

  function round1(x) {
    return x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10;
  }

  function round3(x) {
    return x == null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000;
  }

  function fmtSigned(v) {
    if (v == null || !Number.isFinite(v)) return "";
    if (v === 0) return "PK";
    const s = Math.abs(v % 1) < 1e-6 ? String(Math.round(v)) : String(round1(v));
    return v > 0 ? "+" + s : s;
  }

  function fmtAm(v) {
    const x = Number(v);
    if (!Number.isFinite(x) || x === 0) return "";
    return (x > 0 ? "+" : "") + Math.round(x);
  }

  // Convert home margin (>0 = home favored) into "Bills -4.4" or "Pick'em"
  function fmtFavFromHomeMargin(homeMargin, homeName, awayName) {
    if (homeMargin == null || !Number.isFinite(homeMargin)) return null;
    const r = round1(homeMargin);
    if (Math.abs(r) < 0.05) return "Pick'em";
    if (r > 0) return homeName + " -" + r;
    return awayName + " -" + Math.abs(r);
  }

  // Convert market home spread (sportsbook convention: negative = home favored, e.g. -3.5)
  function fmtMarketSpread(homeSpread, homeName, awayName) {
    if (homeSpread == null || !Number.isFinite(homeSpread)) return null;
    if (Math.abs(homeSpread) < 0.05) return "Pick'em";
    const abs = Math.abs(homeSpread);
    const txt = Math.abs(abs % 1) < 1e-6 ? String(Math.round(abs)) : String(round1(abs));
    return homeSpread < 0 ? homeName + " -" + txt : awayName + " -" + txt;
  }

  function fmtTipEt(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString("en-US", {
      timeZone: "America/New_York",
      weekday: "short",
      hour: "numeric",
      minute: "2-digit"
    }) + " ET";
  }

  function fmtStampEt(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString("en-US", {
      timeZone: "America/New_York",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit"
    });
  }

  function nflKickoffIso(date, hhmm) {
    if (!date) return null;
    if (String(hhmm || "").includes("T")) return hhmm;
    const offset = date < "2026-11-01" || date >= "2027-03-14" ? "-04:00" : "-05:00";
    const t = /^\d{1,2}:\d{2}/.test(String(hhmm || "")) ? String(hhmm).padStart(5, "0") : "13:00";
    const d = new Date(date + "T" + t + ":00" + offset);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }

  function isStaleLines(linesAt, tipIso, nowMs) {
    if (!linesAt) return false;
    const tLines = Date.parse(linesAt);
    if (!Number.isFinite(tLines)) return false;
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    if (tipIso) {
      const tTip = Date.parse(tipIso);
      if (Number.isFinite(tTip) && now >= tTip) return false;
    }
    return (now - tLines) > STALE_MS;
  }

  /**
   * Compute model-based spread/total probabilities and no-vig market win chance.
   * Convention:
   *   leoHomeMargin: positive when home team is projected to win by X pts
   *   mktHomeMargin: positive when market favors home team by X pts (i.e. NFL spread_line, or -NBA home_spread)
   */
  function computeProbs(opts) {
    const sport = opts.sport === "nba" ? "nba" : "nfl";
    const marginSd = opts.marginSd || (sport === "nfl" ? MODEL_SD.nfl_margin : MODEL_SD.nba_margin);
    const totalSd = opts.totalSd || (sport === "nfl" ? MODEL_SD.nfl_total : MODEL_SD.nba_total);

    let cover_prob = null, cover_side = null, spread_diff = null;
    if (Number.isFinite(opts.leoHomeMargin) && Number.isFinite(opts.mktHomeMargin)) {
      const diff = opts.leoHomeMargin - opts.mktHomeMargin; // >0 => Leo likes home ATS
      spread_diff = round1(Math.abs(diff));
      cover_side = diff >= 0 ? "home" : "away";
      cover_prob = round3(normCdf(Math.abs(diff) / marginSd));
    }

    let over_prob = null, under_prob = null, total_side = null, total_diff = null;
    if (Number.isFinite(opts.leoTotal) && Number.isFinite(opts.mktTotal)) {
      const diff = opts.leoTotal - opts.mktTotal;
      total_diff = round1(Math.abs(diff));
      over_prob = round3(normCdf(diff / totalSd));
      under_prob = round3(1 - over_prob);
      total_side = diff >= 0 ? "Over" : "Under";
    }

    const market_p_home = opts.marketPHome != null && Number.isFinite(Number(opts.marketPHome))
      ? round3(Number(opts.marketPHome))
      : noVigHome(opts.homeMl, opts.awayMl);

    return {
      cover_prob: cover_prob,
      cover_side: cover_side,
      spread_diff: spread_diff,
      over_prob: over_prob,
      under_prob: under_prob,
      total_side: total_side,
      total_diff: total_diff,
      market_p_home: market_p_home
    };
  }

  /** Real-data reliability tag for an NFL matchup record. */
  function nflReliability(m) {
    const inj = m && m.injuries;
    if (!inj) return { level: "Medium", reason: "final injury report not out yet" };

    const sides = [inj.away, inj.home].filter(Boolean);
    const bothFinal = !!(inj.away && inj.away.final && inj.home && inj.home.final);

    // Check starting QBs first (highest impact)
    for (let i = 0; i < sides.length; i++) {
      const s = sides[i];
      for (const p of (s.listed || [])) {
        if (p.pos === "QB" && /^(Questionable|Doubtful)$/i.test(p.status || "")) {
          return { level: "Low", reason: p.player + " (QB) " + String(p.status).toLowerCase() };
        }
      }
      for (const p of (s.practice || [])) {
        if (p.pos === "QB" && /did not participate/i.test(p.practice || "")) {
          return { level: "Low", reason: p.player + " (QB) did not practice" };
        }
      }
    }

    if (!bothFinal) {
      return { level: "Medium", reason: "final injury report not out yet" };
    }

    // Check key skill starters listed Questionable or Doubtful on the final report
    for (let i = 0; i < sides.length; i++) {
      const s = sides[i];
      for (const p of (s.listed || [])) {
        if (/^(RB|WR|TE)$/i.test(p.pos || "") && /^(Questionable|Doubtful)$/i.test(p.status || "")) {
          return { level: "Medium", reason: p.player + " (" + p.pos + ") " + String(p.status).toLowerCase() };
        }
      }
    }

    return { level: "High", reason: "final injury report in" };
  }

  /** Real-data reliability tag for an NBA game record. */
  function nbaReliability(g) {
    const candidates = [];
    const ctx = (g && g.context) || {};
    const missing = (g && g.leo && g.leo.missing) || {};

    for (const side of ["away", "home"]) {
      const players = (ctx[side] && ctx[side].players) || [];
      const mpgByName = {};
      for (const pl of players) {
        if (pl && pl.name) mpgByName[String(pl.name).toLowerCase()] = Number(pl.mpg) || 0;
      }
      // Check key players with questionable/doubtful/day-to-day status
      for (const pl of players) {
        const st = String(pl.status || "").toLowerCase();
        if (/questionable|doubtful|day-to-day|dtd/.test(st)) {
          candidates.push({ name: pl.name, mpg: Number(pl.mpg) || 0, status: /doubtful/.test(st) ? "doubtful" : "questionable" });
        }
      }
      // Also check leo.missing list
      for (const mp of (missing[side] || [])) {
        const st = String(mp.official_status || mp.status || "").toLowerCase();
        if (/questionable|doubtful|day-to-day|dtd/.test(st)) {
          const mpg = Number(mp.mpg) || mpgByName[String(mp.name || "").toLowerCase()] || 0;
          candidates.push({ name: mp.name, mpg: mpg, status: /doubtful/.test(st) ? "doubtful" : "questionable" });
        }
      }
    }

    candidates.sort(function (a, b) { return b.mpg - a.mpg; });
    const top = candidates[0];
    if (top && top.mpg >= 25) {
      return { level: "Low", reason: top.name + " " + top.status };
    }
    if (top && top.mpg >= 15) {
      return { level: "Medium", reason: top.name + " " + top.status };
    }
    return { level: "High", reason: "no key player questionable" };
  }

  /** Replace 2-3 letter team codes in an official call label with full nicknames. */
  function expandCallLabel(label, sport) {
    if (!label) return "";
    const map = sport === "nba" ? NBA_NICK : NFL_NICK;
    return String(label).replace(/\b([A-Z]{2,4})\b/g, function (m) {
      return map[m] || m;
    });
  }

  /** Normalize an NFL matchup JSON record into the shared card shape. */
  function fromNflMatchup(m, opts) {
    opts = opts || {};
    const home = nflNick(m.home);
    const away = nflNick(m.away);
    const g = (m.leo && m.leo.game) || {};
    const tip = nflKickoffIso(m.date, m.kickoff);

    const leoMargin = Number.isFinite(Number(g.exp_margin)) ? Number(g.exp_margin)
      : (Number.isFinite(Number(g.proj_spread)) ? Number(g.proj_spread) : null);
    // In NFL matchup JSON, spread_line is positive when home is favored (nflverse convention)
    const mktHomeMargin = g.spread_line != null && Number.isFinite(Number(g.spread_line))
      ? Number(g.spread_line)
      : (m.spread_line != null && Number.isFinite(Number(m.spread_line)) ? Number(m.spread_line) : null);
    const mktHomeSpread = mktHomeMargin != null ? -mktHomeMargin : null;

    const leoTotal = g.proj_total != null && Number.isFinite(Number(g.proj_total)) ? Number(g.proj_total) : null;
    const mktTotal = g.total_line != null && Number.isFinite(Number(g.total_line))
      ? Number(g.total_line)
      : (m.total_line != null && Number.isFinite(Number(m.total_line)) ? Number(m.total_line) : null);

    const computed = computeProbs({
      sport: "nfl",
      leoHomeMargin: leoMargin,
      mktHomeMargin: mktHomeMargin,
      leoTotal: leoTotal,
      mktTotal: mktTotal,
      homeMl: m.home_moneyline,
      awayMl: m.away_moneyline,
      marketPHome: g.market_p_home
    });

    const coverProb = g.cover_prob != null ? Number(g.cover_prob) : computed.cover_prob;
    const overProb = g.over_prob != null ? Number(g.over_prob) : computed.over_prob;
    const underProb = g.under_prob != null ? Number(g.under_prob) : computed.under_prob;
    const marketPHome = g.market_p_home != null ? Number(g.market_p_home) : computed.market_p_home;

    // Leo win chance for home team
    let leoPHome = null;
    if (g.prob != null && g.pick) {
      leoPHome = g.pick === m.home ? Number(g.prob) : 1 - Number(g.prob);
    } else if (g.models && g.models.single && g.models.single.home_prob != null) {
      leoPHome = Number(g.models.single.home_prob);
    }

    // Official calls (strictly official calls only; never PASS)
    const official = [];
    let hasOfficialSpread = false;
    const calls = opts.calls || (g && g.calls) || null;
    if (calls) {
      if (calls.spread && calls.spread.call) {
        hasOfficialSpread = true;
        const sTeam = nflNick(calls.spread.call);
        const sLine = calls.spread.line || "";
        official.push(sLine ? (sTeam + " " + sLine) : expandCallLabel(calls.spread.label, "nfl"));
      }
      if (calls.ml && calls.ml.call) {
        const mTeam = nflNick(calls.ml.call);
        const price = calls.ml.price != null ? " (" + fmtAm(calls.ml.price) + ")" : "";
        official.push(mTeam + " to win" + price);
      }
      if (calls.total && calls.total.call) {
        official.push(expandCallLabel(calls.total.label, "nfl"));
      }
    }
    if (Array.isArray(opts.extraCalls)) {
      for (const c of opts.extraCalls) if (c) official.push(c);
    }

    // Spread side text
    let sideTeam = null, sideLine = null;
    if (computed.cover_side && mktHomeSpread != null) {
      if (computed.cover_side === "home") {
        sideTeam = home;
        sideLine = home + " " + fmtSigned(mktHomeSpread);
      } else {
        sideTeam = away;
        sideLine = away + " " + fmtSigned(-mktHomeSpread);
      }
    }

    // Final result block
    let result = null;
    if (m.final_report) {
      const fr = m.final_report;
      const hs = fr.home_score, as = fr.away_score;
      const winTxt = hs > as ? (home + " " + hs + ", " + away + " " + as)
        : as > hs ? (away + " " + as + ", " + home + " " + hs)
          : (away + " " + as + ", " + home + " " + hs + " (Tie)");
      let spreadRes = "";
      if (mktHomeMargin != null) {
        const cov = (hs - as) - mktHomeMargin;
        if (cov > 0) spreadRes = home + " " + fmtSigned(mktHomeSpread) + " covered";
        else if (cov < 0) spreadRes = away + " " + fmtSigned(-mktHomeSpread) + " covered";
        else spreadRes = "Spread push";
      }
      let totalRes = "";
      if (mktTotal != null) {
        const tot = hs + as;
        totalRes = tot > mktTotal ? ("Over " + mktTotal + " (" + tot + " points)")
          : tot < mktTotal ? ("Under " + mktTotal + " (" + tot + " points)")
            : ("Total push (" + tot + " points)");
      }
      const grades = [];
      let anyMiss = false, anyWin = false;
      for (const k of ["spread", "moneyline", "total_pick"]) {
        const pk = fr[k];
        if (pk && pk.result) {
          const r = String(pk.result).toLowerCase();
          if (r === "win" || r === "w") anyWin = true;
          if (r === "loss" || r === "l") anyMiss = true;
          grades.push((k === "moneyline" ? "Moneyline" : k === "spread" ? "Spread" : "Total") + ": " + pk.result);
        }
      }
      result = {
        text: winTxt,
        spread: spreadRes,
        total: totalRes,
        grades: grades.join(" · "),
        tone: anyMiss && !anyWin ? "miss" : anyWin ? "hit" : "neutral"
      };
    }

    const rel = (m.leo && m.leo.reliability) || nflReliability(m);
    const modelAt = (m.leo && (m.leo.model_at || m.leo.captured_at)) || null;
    const linesAt = (m.leo && (m.leo.lines_at || m.leo.captured_at)) || modelAt;

    return {
      sport: "nfl",
      id: m.game_id || m.slug || "",
      away: away,
      home: home,
      tip: tip,
      url: m.url || "",
      official: official,
      hasOfficialSpread: hasOfficialSpread,
      result: result,
      leo_line: fmtFavFromHomeMargin(leoMargin, home, away),
      mkt_line: fmtMarketSpread(mktHomeSpread, home, away),
      side: sideTeam,
      side_line: sideLine,
      diff: computed.spread_diff,
      cover_prob: coverProb,
      total: (leoTotal != null || mktTotal != null) ? {
        leo: leoTotal != null ? round1(leoTotal) : null,
        mkt: mktTotal != null ? round1(mktTotal) : null,
        side: computed.total_side,
        diff: computed.total_diff,
        over_prob: overProb,
        under_prob: underProb,
        hit_prob: computed.total_side === "Over" ? overProb : underProb
      } : null,
      leo_p_home: leoPHome != null ? round3(leoPHome) : null,
      mkt_p_home: marketPHome != null ? round3(marketPHome) : null,
      home_ml: m.home_moneyline,
      away_ml: m.away_moneyline,
      reliability: rel,
      model_at: modelAt,
      lines_at: linesAt,
      stale_lines: isStaleLines(linesAt, tip, opts.nowMs)
    };
  }

  /** Normalize an NBA picks game record into the shared card shape. */
  function fromNbaGame(g, doc, opts) {
    opts = opts || {};
    const home = nbaNick(g.home, g.home_name);
    const away = nbaNick(g.away, g.away_name);
    const L = g.leo || {};
    const mk = g.market || {};
    const tip = g.tip_utc || null;

    const leoMargin = Number.isFinite(Number(L.home_margin)) ? Number(L.home_margin) : null;
    const mktHomeSpread = mk.home_spread != null && Number.isFinite(Number(mk.home_spread)) ? Number(mk.home_spread) : null;
    const mktHomeMargin = mktHomeSpread != null ? -mktHomeSpread : null;

    const leoTotal = L.projected && Number.isFinite(Number(L.projected.total)) ? Number(L.projected.total) : null;
    const mktTotal = mk.total != null && Number.isFinite(Number(mk.total)) ? Number(mk.total) : null;

    const computed = computeProbs({
      sport: "nba",
      leoHomeMargin: leoMargin,
      mktHomeMargin: mktHomeMargin,
      leoTotal: leoTotal,
      mktTotal: mktTotal,
      homeMl: mk.home_ml,
      awayMl: mk.away_ml,
      marketPHome: mk.p_home != null ? mk.p_home : L.market_p_home
    });

    const coverProb = L.cover_prob != null ? Number(L.cover_prob) : computed.cover_prob;
    const overProb = L.over_prob != null ? Number(L.over_prob) : computed.over_prob;
    const underProb = L.under_prob != null ? Number(L.under_prob) : computed.under_prob;
    const marketPHome = L.market_p_home != null ? Number(L.market_p_home) : computed.market_p_home;

    // Official calls (moneyline Leo Pick + any passed-in prop calls)
    const official = [];
    if (L.pick && L.pick.ok && L.pick.team) {
      const pTeam = nbaNick(L.pick.team, L.pick.team === g.home ? g.home_name : g.away_name);
      const price = L.pick.price != null ? " (" + fmtAm(L.pick.price) + ")" : "";
      official.push(pTeam + " to win" + price);
    }
    if (Array.isArray(opts.extraCalls)) {
      for (const c of opts.extraCalls) if (c) official.push(c);
    }

    let sideTeam = null, sideLine = null;
    if (computed.cover_side && mktHomeSpread != null) {
      if (computed.cover_side === "home") {
        sideTeam = home;
        sideLine = home + " " + fmtSigned(mktHomeSpread);
      } else {
        sideTeam = away;
        sideLine = away + " " + fmtSigned(-mktHomeSpread);
      }
    }

    let result = null;
    if (g.completed && g.hs != null && g.as != null) {
      const hs = Number(g.hs), as = Number(g.as);
      const winTxt = hs > as ? (home + " " + hs + ", " + away + " " + as) : (away + " " + as + ", " + home + " " + hs);
      let spreadRes = "";
      if (mktHomeSpread != null) {
        const cov = (hs - as) + mktHomeSpread;
        if (cov > 0) spreadRes = home + " " + fmtSigned(mktHomeSpread) + " covered";
        else if (cov < 0) spreadRes = away + " " + fmtSigned(-mktHomeSpread) + " covered";
        else spreadRes = "Spread push";
      }
      let totalRes = "";
      if (mktTotal != null) {
        const tot = hs + as;
        totalRes = tot > mktTotal ? ("Over " + mktTotal + " (" + tot + " points)")
          : tot < mktTotal ? ("Under " + mktTotal + " (" + tot + " points)")
            : ("Total push (" + tot + " points)");
      }
      let tone = "neutral";
      if (L.pick && L.pick.ok) {
        const wonPick = (L.pick.side === "home" && hs > as) || (L.pick.side === "away" && as > hs);
        tone = wonPick ? "hit" : "miss";
      }
      result = { text: winTxt, spread: spreadRes, total: totalRes, grades: "", tone: tone };
    }

    const rel = L.reliability || nbaReliability(g);
    const modelAt = L.model_at || g.public_at || (doc && doc.generated_at) || null;
    const linesAt = L.lines_at || (mk && mk.lines_at) || (doc && doc.generated_at) || modelAt;

    return {
      sport: "nba",
      id: g.game_id || "",
      away: away,
      home: home,
      tip: tip,
      url: g.url || "",
      official: official,
      hasOfficialSpread: false,
      result: result,
      leo_line: fmtFavFromHomeMargin(leoMargin, home, away),
      mkt_line: fmtMarketSpread(mktHomeSpread, home, away),
      side: sideTeam,
      side_line: sideLine,
      diff: computed.spread_diff,
      cover_prob: coverProb,
      total: mktTotal != null ? {
        leo: null, // NBA cards show Market total (points model total stays internal/uncalibrated)
        mkt: round1(mktTotal),
        side: computed.total_side,
        diff: computed.total_diff,
        over_prob: overProb,
        under_prob: underProb,
        hit_prob: computed.total_side === "Over" ? overProb : underProb
      } : null,
      leo_p_home: L.p_home != null ? round3(Number(L.p_home)) : null,
      mkt_p_home: marketPHome != null ? round3(marketPHome) : null,
      home_ml: mk.home_ml,
      away_ml: mk.away_ml,
      reliability: rel,
      model_at: modelAt,
      lines_at: linesAt,
      stale_lines: isStaleLines(linesAt, tip, opts.nowMs)
    };
  }

  /** Sort normalized cards: "edge" (official calls first, then largest spread diff) or "time". */
  function sortCards(cards, mode) {
    const arr = cards.slice();
    if (mode === "time") {
      arr.sort(function (a, b) {
        return String(a.tip || "").localeCompare(String(b.tip || ""));
      });
      return arr;
    }
    arr.sort(function (a, b) {
      const ca = a.official && a.official.length ? 1 : 0;
      const cb = b.official && b.official.length ? 1 : 0;
      if (cb !== ca) return cb - ca;
      const da = a.diff != null ? a.diff : -1;
      const db = b.diff != null ? b.diff : -1;
      if (db !== da) return db - da;
      return String(a.tip || "").localeCompare(String(b.tip || ""));
    });
    return arr;
  }

  /** Render one shared web game card. */
  function renderCard(c, opts) {
    opts = opts || {};
    const showLink = opts.showLink !== false && !!c.url;
    const hasCall = !!(c.official && c.official.length);
    const showCoverPct = c.sport === "nfl" ? DISPLAY_CALIBRATED.nflSpread : DISPLAY_CALIBRATED.nbaSpread;
    const showTotalPct = c.sport === "nfl" ? DISPLAY_CALIBRATED.nflTotal : DISPLAY_CALIBRATED.nbaTotal;

    const favIsHome = c.leo_p_home == null ? true : c.leo_p_home >= 0.5;
    const favName = favIsHome ? c.home : c.away;
    const leoFavPct = c.leo_p_home == null ? null : Math.round(Math.max(c.leo_p_home, 1 - c.leo_p_home) * 100);
    const mktFavPct = c.mkt_p_home == null ? null : Math.round((favIsHome ? c.mkt_p_home : 1 - c.mkt_p_home) * 100);

    let h = '<article class="lgc-card' + (hasCall ? " is-call" : "") + '">';
    h += '<div class="lgc-top"><div class="lgc-matchup">' + esc(c.away) + ' at ' + esc(c.home) + '</div>';
    if (c.tip) h += '<div class="lgc-time">' + esc(fmtTipEt(c.tip)) + '</div>';
    h += '</div>';

    // 1. Official calls box (ONLY when an official call exists; never PASS)
    if (hasCall) {
      h += '<div class="lgc-badge"><span class="lgc-badge-kicker">Leo\'s official call' + (c.official.length > 1 ? 's' : '') + '</span>' +
        c.official.map(esc).join('<br>') + '</div>';
    }

    // Final result box (when completed)
    if (c.result) {
      const cls = c.result.tone === "miss" ? " is-miss" : c.result.tone === "neutral" ? " is-neutral" : "";
      h += '<div class="lgc-res' + cls + '"><strong>Final: ' + esc(c.result.text) + '</strong>';
      if (c.result.spread) h += '<br>' + esc(c.result.spread);
      if (c.result.total) h += '<br>' + esc(c.result.total);
      if (c.result.grades) h += '<br>' + esc(c.result.grades);
      h += '</div>';
    }

    // 2. Spread row
    if (c.leo_line || c.mkt_line) {
      h += '<div class="lgc-row"><div class="lgc-lab">Spread</div>';
      h += '<div class="lgc-vs"><div><span class="lgc-vs-sub">Leo</span><strong>' + esc(c.leo_line || "Pending") + '</strong></div>' +
        '<div><span class="lgc-vs-sub">Market</span><strong>' + esc(c.mkt_line || "Pending") + '</strong></div></div>';
      if (c.side_line && c.diff != null) {
        const ungradedTag = c.hasOfficialSpread ? "" : ' <span class="lgc-ungraded">(not graded)</span>';
        const coverSuffix = (showCoverPct && c.cover_prob != null)
          ? ' &middot; covers <span class="lgc-n">' + Math.round(c.cover_prob * 100) + '%</span>'
          : '';
        h += '<div class="lgc-edge">Leo\'s side' + ungradedTag + ': <span class="lgc-n">' + esc(c.side_line) + '</span> &middot; ' +
          '<span class="lgc-n">' + esc(c.diff) + '</span> pts better than the line' + coverSuffix + '</div>';
        if (showCoverPct && c.cover_prob != null) {
          h += '<div class="lgc-meter"><i style="width:' + Math.round(c.cover_prob * 100) + '%"></i></div>';
        }
      }
      h += '</div>';
    }

    // 3. Total row
    if (c.total && c.total.leo != null && c.total.mkt != null) {
      const dirWord = c.total.side === "Over" ? "above the line" : "below the line";
      const totSuffix = (showTotalPct && c.total.hit_prob != null)
        ? ' &middot; hits <span class="lgc-n">' + Math.round(c.total.hit_prob * 100) + '%</span>'
        : '';
      h += '<div class="lgc-row"><div class="lgc-lab">Total</div>';
      h += '<div class="lgc-vs"><div><span class="lgc-vs-sub">Leo</span><strong>' + esc(c.total.leo) + '</strong></div>' +
        '<div><span class="lgc-vs-sub">Market</span><strong>' + esc(c.total.mkt) + '</strong></div></div>';
      if (c.total.side && c.total.diff != null) {
        h += '<div class="lgc-edge">Leo\'s side <span class="lgc-ungraded">(not graded)</span>: <span class="lgc-n">' +
          esc(c.total.side + " " + c.total.mkt) + '</span> &middot; <span class="lgc-n">' + esc(c.total.diff) + '</span> pts ' + dirWord + totSuffix + '</div>';
        if (showTotalPct && c.total.hit_prob != null) {
          h += '<div class="lgc-meter"><i style="width:' + Math.round(c.total.hit_prob * 100) + '%"></i></div>';
        }
      }
      h += '</div>';
    } else if (c.total && c.total.mkt != null) {
      h += '<div class="lgc-row"><div class="lgc-lab">Total</div><div class="lgc-small">Market ' + esc(c.total.mkt) + '</div></div>';
    }

    // 4. Win chance row
    if (leoFavPct != null) {
      h += '<div class="lgc-row"><div class="lgc-lab">Win chance: ' + esc(favName) + '</div>';
      h += '<div class="lgc-vs"><div><span class="lgc-vs-sub">Leo</span><strong>' + leoFavPct + '%</strong></div>' +
        '<div><span class="lgc-vs-sub">Market</span><strong>' + (mktFavPct == null ? "n/a" : mktFavPct + "%") + '</strong></div></div></div>';
    }

    // 5. Reliability & stale-lines footer
    const rel = c.reliability || { level: "Medium", reason: "update pending" };
    h += '<div class="lgc-foot"><span class="lgc-rel ' + esc(rel.level) + '">' + esc(rel.level) + '</span><span>' + esc(rel.reason) + '</span>';
    if (c.stale_lines) {
      h += '<span class="lgc-stale">Lines older than 6 hours</span>';
    }
    h += '</div>';

    // 6. Update timestamps + breakdown link
    const stampBits = [];
    if (c.model_at) stampBits.push("Leo updated " + fmtStampEt(c.model_at));
    if (c.lines_at) stampBits.push("lines " + fmtStampEt(c.lines_at));
    if (stampBits.length || showLink) {
      h += '<div class="lgc-foot">';
      if (stampBits.length) h += '<span>' + esc(stampBits.join(" · ")) + '</span>';
      if (showLink) h += '<a class="lgc-link" href="' + esc(c.url) + '">Full breakdown</a>';
      h += '</div>';
    }

    h += '</article>';
    return h;
  }

  /** Render compact comparison table (optional view on /previews/). */
  function renderTable(cards) {
    let h = '<div class="lgc-table-wrap"><table class="lgc-table"><thead><tr>' +
      '<th>Game</th><th>Official call</th><th>Spread (Leo vs Market)</th><th>Leo\'s side</th><th>Win chance</th><th>Reliability</th>' +
      '</tr></thead><tbody>';
    for (const c of cards) {
      const hasCall = !!(c.official && c.official.length);
      const favIsHome = c.leo_p_home == null ? true : c.leo_p_home >= 0.5;
      const favName = favIsHome ? c.home : c.away;
      const leoFavPct = c.leo_p_home == null ? null : Math.round(Math.max(c.leo_p_home, 1 - c.leo_p_home) * 100);
      const mktFavPct = c.mkt_p_home == null ? null : Math.round((favIsHome ? c.mkt_p_home : 1 - c.mkt_p_home) * 100);
      const rel = c.reliability || { level: "Medium", reason: "" };
      h += '<tr class="' + (hasCall ? 'is-call' : '') + '">';
      h += '<td><a class="lgc-link" style="margin-left:0" href="' + esc(c.url || "#") + '">' + esc(c.away) + ' at ' + esc(c.home) + '</a><br><span class="lgc-small">' + esc(fmtTipEt(c.tip)) + '</span></td>';
      h += '<td>' + (hasCall ? '<strong>' + c.official.map(esc).join('<br>') + '</strong>' : '') + '</td>';
      h += '<td><strong>' + esc(c.leo_line || "n/a") + '</strong> vs ' + esc(c.mkt_line || "n/a") + '</td>';
      h += '<td>' + (c.side_line && c.diff != null ? esc(c.side_line) + ' (' + esc(c.diff) + ' pts)' : '') + '</td>';
      h += '<td>' + (leoFavPct != null ? esc(favName) + ' ' + leoFavPct + '%' + (mktFavPct != null ? ' vs ' + mktFavPct + '%' : '') : 'n/a') + '</td>';
      h += '<td><span class="lgc-rel ' + esc(rel.level) + '">' + esc(rel.level) + '</span></td>';
      h += '</tr>';
    }
    h += '</tbody></table></div>';
    return h;
  }

  /** Render an inline-styled email card matching the exact same 4-question hierarchy. */
  function renderEmailCard(c, opts) {
    opts = opts || {};
    const site = opts.site || "https://ndhorizon.com";
    const href = c.url ? (String(c.url).startsWith("http") ? c.url : site + c.url) : "";
    const hasCall = !!(c.official && c.official.length);
    const SANS = "Onest, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
    const SERIF = "'EB Garamond', Georgia, serif";
    const border = hasCall ? "2px solid #C9A84C" : "1px solid #E4DCCB";
    const rel = c.reliability || { level: "Medium", reason: "" };
    const relStyles = {
      High: "background:#E6F3EC;color:#1F7A4D",
      Medium: "background:#FFF4D6;color:#9A6B00",
      Low: "background:#FBE9E5;color:#A23B2A"
    };
    const favIsHome = c.leo_p_home == null ? true : c.leo_p_home >= 0.5;
    const favName = favIsHome ? c.home : c.away;
    const leoFavPct = c.leo_p_home == null ? null : Math.round(Math.max(c.leo_p_home, 1 - c.leo_p_home) * 100);
    const mktFavPct = c.mkt_p_home == null ? null : Math.round((favIsHome ? c.mkt_p_home : 1 - c.mkt_p_home) * 100);

    const rows = [];

    // Header
    rows.push('<tr><td style="padding:14px 16px 10px">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>' +
      '<td style="font-family:' + SERIF + ';font-size:20px;font-weight:700;color:#1A2535;line-height:1.15">' + esc(c.away) + ' at ' + esc(c.home) + '</td>' +
      '<td align="right" style="font-family:' + SANS + ';font-size:12px;color:#5E6878;white-space:nowrap">' + esc(fmtTipEt(c.tip)) + '</td>' +
      '</tr></table></td></tr>');

    // Official call box (ONLY if call exists)
    if (hasCall) {
      rows.push('<tr><td style="padding:0 16px 10px">' +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FBF3DC;border:1px solid #C9A84C;border-radius:9px"><tr><td style="padding:8px 11px;font-family:' + SANS + ';font-size:13.5px;color:#1A2535">' +
        '<div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#7A5D14;margin-bottom:2px">Leo\'s official call' + (c.official.length > 1 ? 's' : '') + '</div>' +
        '<strong>' + c.official.map(esc).join('<br>') + '</strong>' +
        '</td></tr></table></td></tr>');
    }

    // Spread row
    if (c.leo_line || c.mkt_line) {
      const ungraded = c.hasOfficialSpread ? "" : ' <span style="color:#5E6878;font-size:11.5px">(not graded)</span>';
      const edgeLine = (c.side_line && c.diff != null)
        ? '<div style="margin-top:6px;font-family:' + SANS + ';font-size:13.5px;color:#1A2535">Leo\'s side' + ungraded + ': <strong>' + esc(c.side_line) + '</strong> &middot; <strong>' + esc(c.diff) + '</strong> pts better than the line</div>'
        : '';
      rows.push('<tr><td style="padding:9px 16px;border-top:1px solid #E4DCCB">' +
        '<div style="font-family:' + SANS + ';font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:#5E6878;margin-bottom:4px">Spread</div>' +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>' +
        '<td width="50%" style="font-family:' + SANS + '"><div style="font-size:11px;color:#5E6878">Leo</div><div style="font-size:16px;font-weight:700;color:#1A2535">' + esc(c.leo_line || "Pending") + '</div></td>' +
        '<td width="50%" style="font-family:' + SANS + '"><div style="font-size:11px;color:#5E6878">Market</div><div style="font-size:16px;font-weight:700;color:#1A2535">' + esc(c.mkt_line || "Pending") + '</div></td>' +
        '</tr></table>' + edgeLine + '</td></tr>');
    }

    // Total row
    if (c.total && c.total.leo != null && c.total.mkt != null) {
      const dirWord = c.total.side === "Over" ? "above the line" : "below the line";
      rows.push('<tr><td style="padding:9px 16px;border-top:1px solid #E4DCCB">' +
        '<div style="font-family:' + SANS + ';font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:#5E6878;margin-bottom:4px">Total</div>' +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>' +
        '<td width="50%" style="font-family:' + SANS + '"><div style="font-size:11px;color:#5E6878">Leo</div><div style="font-size:16px;font-weight:700;color:#1A2535">' + esc(c.total.leo) + '</div></td>' +
        '<td width="50%" style="font-family:' + SANS + '"><div style="font-size:11px;color:#5E6878">Market</div><div style="font-size:16px;font-weight:700;color:#1A2535">' + esc(c.total.mkt) + '</div></td>' +
        '</tr></table>' +
        (c.total.side && c.total.diff != null
          ? '<div style="margin-top:6px;font-family:' + SANS + ';font-size:13.5px;color:#1A2535">Leo\'s side <span style="color:#5E6878;font-size:11.5px">(not graded)</span>: <strong>' + esc(c.total.side + " " + c.total.mkt) + '</strong> &middot; <strong>' + esc(c.total.diff) + '</strong> pts ' + dirWord + '</div>'
          : '') + '</td></tr>');
    } else if (c.total && c.total.mkt != null) {
      rows.push('<tr><td style="padding:9px 16px;border-top:1px solid #E4DCCB">' +
        '<div style="font-family:' + SANS + ';font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:#5E6878;margin-bottom:3px">Total</div>' +
        '<div style="font-family:' + SANS + ';font-size:13px;color:#5E6878">Market ' + esc(c.total.mkt) + '</div></td></tr>');
    }

    // Win chance row
    if (leoFavPct != null) {
      rows.push('<tr><td style="padding:9px 16px;border-top:1px solid #E4DCCB">' +
        '<div style="font-family:' + SANS + ';font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:#5E6878;margin-bottom:4px">Win chance: ' + esc(favName) + '</div>' +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>' +
        '<td width="50%" style="font-family:' + SANS + '"><div style="font-size:11px;color:#5E6878">Leo</div><div style="font-size:16px;font-weight:700;color:#1A2535">' + leoFavPct + '%</div></td>' +
        '<td width="50%" style="font-family:' + SANS + '"><div style="font-size:11px;color:#5E6878">Market</div><div style="font-size:16px;font-weight:700;color:#1A2535">' + (mktFavPct == null ? "n/a" : mktFavPct + "%") + '</div></td>' +
        '</tr></table></td></tr>');
    }

    // Optional extra notes (e.g., referee / top TD scorer for NFL email)
    if (Array.isArray(opts.notes) && opts.notes.length) {
      rows.push('<tr><td style="padding:8px 16px;border-top:1px solid #E4DCCB;font-family:' + SANS + ';font-size:13px;line-height:1.5;color:#5E6878">' +
        opts.notes.join('<br>') + '</td></tr>');
    }

    // Reliability + timestamps + link footer
    const stampBits = [];
    if (c.model_at) stampBits.push("Leo updated " + fmtStampEt(c.model_at));
    if (c.lines_at) stampBits.push("lines " + fmtStampEt(c.lines_at));
    rows.push('<tr><td style="padding:9px 16px;border-top:1px solid #E4DCCB;font-family:' + SANS + ';font-size:12px;color:#5E6878">' +
      '<span style="display:inline-block;font-weight:700;border-radius:999px;padding:2px 9px;font-size:11.5px;' + (relStyles[rel.level] || relStyles.Medium) + '">' + esc(rel.level) + '</span> ' +
      '<span>' + esc(rel.reason) + '</span>' +
      (c.stale_lines ? ' <span style="display:inline-block;font-weight:700;border-radius:999px;padding:2px 9px;font-size:11.5px;background:#FFF4D6;color:#9A6B00">Lines older than 6 hours</span>' : '') +
      '</td></tr>');

    rows.push('<tr><td style="padding:9px 16px 13px;border-top:1px solid #E4DCCB">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>' +
      '<td style="font-family:' + SANS + ';font-size:12px;color:#5E6878">' + esc(stampBits.join(" · ")) + '</td>' +
      (href ? '<td align="right" style="font-family:' + SANS + ';font-size:12.5px;font-weight:700;white-space:nowrap"><a href="' + esc(href) + '" style="color:#1A2535;text-decoration:none;border-bottom:1px solid #C9A84C">Full breakdown</a></td>' : '') +
      '</tr></table></td></tr>');

    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FFFDF8;border:' + border + ';border-radius:14px;margin:0 0 14px">' +
      rows.join("") + '</table>';
  }

  return {
    MODEL_SD: MODEL_SD,
    DISPLAY_CALIBRATED: DISPLAY_CALIBRATED,
    NFL_NICK: NFL_NICK,
    NBA_NICK: NBA_NICK,
    nflNick: nflNick,
    nbaNick: nbaNick,
    normCdf: normCdf,
    noVigHome: noVigHome,
    computeProbs: computeProbs,
    nflReliability: nflReliability,
    nbaReliability: nbaReliability,
    isStaleLines: isStaleLines,
    fromNflMatchup: fromNflMatchup,
    fromNbaGame: fromNbaGame,
    sortCards: sortCards,
    renderCard: renderCard,
    renderTable: renderTable,
    renderEmailCard: renderEmailCard
  };
});
