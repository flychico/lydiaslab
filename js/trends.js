/*
 * Leo Trends explorer, NFL & NBA (Lynold, 2026-12-14).
 * Runs entirely in the browser on data/trends/{nfl,nba}-games.json.
 * Pick a market, stack conditions, see the TrendsCenter-style First Light Shareable Trend Card
 * with Score Ring, 2x5 stats, cumulative units sparkline, plain-English conditions, 2x PNG download,
 * season breakdown, upcoming games that fit, and every game log.
 *
 * Trends are past results, not predictions, and nothing here feeds a Leo call.
 */
(function () {
  "use strict";

  const SPORT = String((document.body && document.body.dataset && document.body.dataset.trendSport) || "nfl").toLowerCase();
  const IS_NBA = SPORT === "nba";

  const NFL_NAMES = {
    ARI: "Arizona Cardinals", ATL: "Atlanta Falcons", BAL: "Baltimore Ravens", BUF: "Buffalo Bills",
    CAR: "Carolina Panthers", CHI: "Chicago Bears", CIN: "Cincinnati Bengals", CLE: "Cleveland Browns",
    DAL: "Dallas Cowboys", DEN: "Denver Broncos", DET: "Detroit Lions", GB: "Green Bay Packers",
    HOU: "Houston Texans", IND: "Indianapolis Colts", JAX: "Jacksonville Jaguars", KC: "Kansas City Chiefs",
    LA: "Los Angeles Rams", LAC: "Los Angeles Chargers", LV: "Las Vegas Raiders", MIA: "Miami Dolphins",
    MIN: "Minnesota Vikings", NE: "New England Patriots", NO: "New Orleans Saints", NYG: "New York Giants",
    NYJ: "New York Jets", PHI: "Philadelphia Eagles", PIT: "Pittsburgh Steelers", SEA: "Seattle Seahawks",
    SF: "San Francisco 49ers", TB: "Tampa Bay Buccaneers", TEN: "Tennessee Titans", WAS: "Washington Commanders"
  };
  const NBA_NAMES = {
    ATL: "Atlanta Hawks", BOS: "Boston Celtics", BKN: "Brooklyn Nets", CHA: "Charlotte Hornets",
    CHI: "Chicago Bulls", CLE: "Cleveland Cavaliers", DAL: "Dallas Mavericks", DEN: "Denver Nuggets",
    DET: "Detroit Pistons", GS: "Golden State Warriors", HOU: "Houston Rockets", IND: "Indiana Pacers",
    LAC: "LA Clippers", LAL: "Los Angeles Lakers", MEM: "Memphis Grizzlies", MIA: "Miami Heat",
    MIL: "Milwaukee Bucks", MIN: "Minnesota Timberwolves", NO: "New Orleans Pelicans", NY: "New York Knicks",
    OKC: "Oklahoma City Thunder", ORL: "Orlando Magic", PHI: "Philadelphia 76ers", PHX: "Phoenix Suns",
    POR: "Portland Trail Blazers", SAC: "Sacramento Kings", SA: "San Antonio Spurs", TOR: "Toronto Raptors",
    UTAH: "Utah Jazz", WSH: "Washington Wizards"
  };
  const NAMES = IS_NBA ? NBA_NAMES : NFL_NAMES;
  const nick = (a) => (NAMES[a] ? NAMES[a].split(" ").pop() : a);
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const REST_OPTS = IS_NBA
    ? [["", "Any"], ["b2b", "0 days rest (Back to back)"], ["1d", "1 day rest"], ["2d", "2+ days rest"], ["more", "More rest than opponent"], ["less", "Less rest than opponent"], ["oppb2b", "Opponent on back to back"], ["opp1d", "Opponent on 1 day rest"]]
    : [["", "Any"], ["bye", "Off a bye (13+ days)"], ["short", "Short week (5 days or less)"], ["more", "More rest than the opponent"], ["less", "Less rest than the opponent"], ["oppbye", "Opponent off a bye"]];

  const F_ALL = [
    { k: "from", label: "From season", type: "num" },
    { k: "to", label: "To season", type: "num" },
    ...(!IS_NBA ? [{ k: "type", label: "Season", type: "sel", opts: [["", "Regular and playoffs"], ["reg", "Regular season"], ["post", "Playoffs"]] }] : []),
    { k: "team", label: "Team", type: "team" },
    { k: "opp", label: "Opponent", type: "team" },
    { k: "venue", label: "Where", type: "sel", opts: IS_NBA ? [["", "Home or road"], ["home", "Home"], ["road", "Road"]] : [["", "Home or road"], ["home", "Home"], ["road", "Road"], ["neutral", "Neutral site"]] },
    { k: "role", label: "Role", type: "sel", opts: [["", "Favorite or underdog"], ["fav", "Favorite"], ["dog", "Underdog"], ["pk", "Pick em"]] },
    { k: "smin", label: "Team spread from", type: "num", step: 0.5, hint: "-7 = favored by 7" },
    { k: "smax", label: "Team spread to", type: "num", step: 0.5 },
    { k: "tmin", label: "Total from", type: "num", step: 0.5 },
    { k: "tmax", label: "Total to", type: "num", step: 0.5 },
    { k: "mlmin", label: "Moneyline from", type: "num", step: 5, hint: "-200, +150 ..." },
    { k: "mlmax", label: "Moneyline to", type: "num", step: 5 },
    { k: "prev", label: "Last game", type: "sel", opts: [["", "Any"], ["w", "Won"], ["l", "Lost"]] },
    { k: "prevats", label: "Last game against the spread", type: "sel", opts: [["", "Any"], ["c", "Covered"], ["n", "Did not cover"]] },
    { k: "prevloc", label: "Last game was", type: "sel", opts: [["", "Anywhere"], ["h", "At home"], ["a", "On the road"]] },
    { k: "prevmin", label: "Last game margin at least", type: "num", hint: "14 = won by 14+" },
    { k: "prevmax", label: "Last game margin at most", type: "num", hint: IS_NBA ? "-20 = lost by 20+" : "-14 = lost by 14+" },
    { k: "prevou", label: "Last game total", type: "sel", opts: [["", "Any"], ["o", "Went over"], ["u", "Went under"]] },
    { k: "wstk", label: "Win streak at least", type: "num" },
    { k: "lstk", label: "Losing streak at least", type: "num" },
    { k: "wpmin", label: "Win % before game at least", type: "num" },
    { k: "wpmax", label: "Win % before game at most", type: "num" },
    { k: "oprev", label: "Opponent's last game", type: "sel", opts: [["", "Any"], ["w", "Won"], ["l", "Lost"]] },
    { k: "rest", label: "Rest", type: "sel", opts: REST_OPTS },
    ...(!IS_NBA ? [
      { k: "div", label: "Division game", type: "sel", opts: [["", "Any"], ["y", "Division"], ["n", "Not division"]] },
      { k: "prime", label: "Kickoff", type: "sel", opts: [["", "Any"], ["y", "Prime time"], ["n", "Daytime"]] },
      { k: "day", label: "Day", type: "sel", opts: [["", "Any"], ["0", "Sunday"], ["1", "Monday"], ["4", "Thursday"], ["6", "Saturday"]] },
      { k: "wmin", label: "Week from", type: "num" },
      { k: "wmax", label: "Week to", type: "num" },
      { k: "roof", label: "Stadium", type: "sel", opts: [["", "Any"], ["out", "Outdoors"], ["in", "Dome or closed roof"]] },
      { k: "turf", label: "Surface", type: "sel", opts: [["", "Any"], ["grass", "Grass"], ["turf", "Turf"]] },
      { k: "tpmax", label: "Temperature at most (F)", type: "num" },
      { k: "wnmin", label: "Wind at least (mph)", type: "num" }
    ] : [
      { k: "day", label: "Day", type: "sel", opts: [["", "Any"], ["0", "Sunday"], ["1", "Monday"], ["2", "Tuesday"], ["3", "Wednesday"], ["4", "Thursday"], ["5", "Friday"], ["6", "Saturday"]] }
    ])
  ];
  const F = F_ALL;
  const MARKETS = [["ats", "Spread"], ["ml", "Moneyline"], ["over", "Over"], ["under", "Under"]];

  let D = null, C = null, LIB = null, state = { m: "ats", f: {} }, lastCardPayload = null;

  function test(i, f) {
    const v = (k) => f[k] !== undefined && f[k] !== "";
    const n = (k) => Number(f[k]);
    if (v("from") && C.s[i] < n("from")) return false;
    if (v("to") && C.s[i] > n("to")) return false;
    if (!IS_NBA && f.type === "reg" && C.post && C.post[i]) return false;
    if (!IS_NBA && f.type === "post" && C.post && !C.post[i]) return false;
    if (v("team") && C.tm[i] !== f.team) return false;
    if (v("opp") && C.op[i] !== f.opp) return false;
    if (f.venue === "home" && C.ha[i] !== 1) return false;
    if (f.venue === "road" && C.ha[i] !== 0) return false;
    if (f.venue === "neutral" && C.ha[i] !== 2) return false;
    const sl = C.sl[i];
    if ((f.role || v("smin") || v("smax")) && sl == null) return false;
    if (f.role === "fav" && !(sl < 0)) return false;
    if (f.role === "dog" && !(sl > 0)) return false;
    if (f.role === "pk" && sl !== 0) return false;
    if (v("smin") && sl < n("smin")) return false;
    if (v("smax") && sl > n("smax")) return false;
    const tl = C.tl[i];
    if ((v("tmin") || v("tmax")) && tl == null) return false;
    if (v("tmin") && tl < n("tmin")) return false;
    if (v("tmax") && tl > n("tmax")) return false;
    const ml = C.ml[i];
    if ((v("mlmin") || v("mlmax")) && ml == null) return false;
    if (v("mlmin") && ml < n("mlmin")) return false;
    if (v("mlmax") && ml > n("mlmax")) return false;
    if (f.prev === "w" && C.pW[i] !== 1) return false;
    if (f.prev === "l" && C.pW[i] !== 0) return false;
    if (f.prevats === "c" && C.pA[i] !== 1) return false;
    if (f.prevats === "n" && C.pA[i] !== 0) return false;
    if (f.prevloc === "h" && C.pH[i] !== 1) return false;
    if (f.prevloc === "a" && C.pH[i] !== 0) return false;
    if (v("prevmin") && (C.pM[i] == null || C.pM[i] < n("prevmin"))) return false;
    if (v("prevmax") && (C.pM[i] == null || C.pM[i] > n("prevmax"))) return false;
    if (f.prevou === "o" && C.pO[i] !== 1) return false;
    if (f.prevou === "u" && C.pO[i] !== 0) return false;
    if (v("wstk") && C.stk[i] < n("wstk")) return false;
    if (v("lstk") && -C.stk[i] < n("lstk")) return false;
    if (v("wpmin") && (C.wp[i] == null || C.wp[i] < n("wpmin") * (IS_NBA ? 10 : 1))) return false;
    if (v("wpmax") && (C.wp[i] == null || C.wp[i] > n("wpmax") * (IS_NBA ? 10 : 1))) return false;
    if (f.oprev === "w" && C.oW[i] !== 1) return false;
    if (f.oprev === "l" && C.oW[i] !== 0) return false;
    const r = C.rst[i], o = C.ors[i];
    if (f.rest === "bye" && !(r >= 13)) return false;
    if (f.rest === "short" && !(r != null && r <= 5)) return false;
    if (f.rest === "b2b" && r !== 0) return false;
    if (f.rest === "1d" && r !== 1) return false;
    if (f.rest === "2d" && !(r != null && r >= 2)) return false;
    if (f.rest === "oppb2b" && o !== 0) return false;
    if (f.rest === "opp1d" && o !== 1) return false;
    if (f.rest === "more" && !(r != null && o != null && r > o)) return false;
    if (f.rest === "less" && !(r != null && o != null && r < o)) return false;
    if (f.rest === "oppbye" && !(o >= 13)) return false;
    if (v("day") && C.wd[i] !== n("day")) return false;
    if (!IS_NBA) {
      if (f.div === "y" && !C.dv[i]) return false;
      if (f.div === "n" && C.dv[i]) return false;
      if (f.prime === "y" && !C.pt[i]) return false;
      if (f.prime === "n" && C.pt[i]) return false;
      if (v("wmin") && C.w[i] < n("wmin")) return false;
      if (v("wmax") && C.w[i] > n("wmax")) return false;
      if (f.roof === "out" && C.rf[i] !== 0 && C.rf[i] !== 3) return false;
      if (f.roof === "in" && C.rf[i] !== 1 && C.rf[i] !== 2) return false;
      if (f.turf === "grass" && C.tf[i] !== 0) return false;
      if (f.turf === "turf" && C.tf[i] !== 1) return false;
      if (v("tpmax") && (C.tp[i] == null || C.tp[i] > n("tpmax"))) return false;
      if (v("wnmin") && (C.wn[i] == null || C.wn[i] < n("wnmin"))) return false;
    }
    return true;
  }

  function grade(i, m) {
    const pf = C.pf[i], pa = C.pa[i];
    if (m === "ats") { if (C.sl[i] == null) return null; const x = pf - pa + C.sl[i]; return x > 0 ? 1 : x < 0 ? 0 : 0.5; }
    if (m === "ml") { if (C.ml[i] == null) return null; return pf > pa ? 1 : pf < pa ? 0 : 0.5; }
    if (C.tl[i] == null) return null;
    const t = pf + pa - C.tl[i];
    if (m === "over") return t > 0 ? 1 : t < 0 ? 0 : 0.5;
    return t < 0 ? 1 : t > 0 ? 0 : 0.5;
  }
  function unitsFor(i, m, g) {
    if (g === 0.5) return 0;
    if (g === 0) return -1;
    if (m === "ml") { const ml = C.ml[i]; return ml > 0 ? ml / 100 : 100 / -ml; }
    return 100 / 110;
  }

  function run() {
    const m = state.m, f = state.f;
    const totals = m === "over" || m === "under";
    const seenGame = new Set();
    let w = 0, l = 0, p = 0, u = 0, both = 0;
    const games = [], upcoming = [], bySeason = {}, curve = [0];
    const rowGame = {};
    for (let i = 0; i < C.s.length; i++) {
      if (!test(i, f)) continue;
      if (C.pf[i] == null) {
        const hasLine = (m === "over" || m === "under") ? C.tl[i] != null : m === "ats" ? C.sl[i] != null : C.ml[i] != null;
        if (hasLine && !(totals && seenGame.has(C.gid[i]))) upcoming.push(i);
        seenGame.add(C.gid[i]);
        continue;
      }
      if (totals) { if (seenGame.has(C.gid[i])) continue; seenGame.add(C.gid[i]); }
      else { if (rowGame[C.gid[i]]) both++; rowGame[C.gid[i]] = 1; }
      const g = grade(i, m);
      if (g == null) continue;
      if (g === 1) w++; else if (g === 0) l++; else p++;
      const du = unitsFor(i, m, g);
      u += du;
      curve.push(+u.toFixed(2));
      const s = C.s[i]; bySeason[s] = bySeason[s] || { w: 0, l: 0, p: 0, u: 0 };
      const B = bySeason[s]; if (g === 1) B.w++; else if (g === 0) B.l++; else B.p++; B.u += du;
      games.push([i, g]);
    }
    const sampledCurve = curve.length > 120
      ? curve.filter((_, idx) => idx === 0 || idx === curve.length - 1 || idx % Math.ceil(curve.length / 120) === 0)
      : curve;
    return { w, l, p, u, games, upcoming, bySeason, both, n: w + l + p, curve: sampledCurve };
  }

  function describe() {
    const f = state.f, bits = [];
    const vAdj = f.venue === "home" ? "home" : f.venue === "road" ? "road" : f.venue === "neutral" ? "neutral site" : "";
    const rNoun = f.role === "fav" ? "favorites" : f.role === "dog" ? "underdogs" : f.role === "pk" ? "teams in pick em games" : "";
    let who;
    if (f.team) who = nick(f.team) + ((vAdj || rNoun) ? " as " + [vAdj, rNoun || "team"].filter(Boolean).join(" ") : "");
    else if (vAdj || rNoun) { const t = [vAdj, rNoun || "teams"].filter(Boolean).join(" "); who = t.charAt(0).toUpperCase() + t.slice(1); }
    else who = "All teams";
    if ((f.smin !== undefined && f.smin !== "") || (f.smax !== undefined && f.smax !== "")) bits.push("spread " + (f.smin || "any") + " to " + (f.smax || "any"));
    if (f.opp) bits.push("vs the " + nick(f.opp));
    if (f.prev === "w") bits.push("after a win"); if (f.prev === "l") bits.push("after a loss");
    if (f.prevats === "c") bits.push("after covering"); if (f.prevats === "n") bits.push("after failing to cover");
    if (f.prevmin) bits.push("after winning by " + f.prevmin + "+"); if (f.prevmax) bits.push("after a margin of " + f.prevmax + " or worse");
    if (f.prevou === "o") bits.push("after an Over"); if (f.prevou === "u") bits.push("after an Under");
    if (f.lstk) bits.push("on a " + f.lstk + "+ game losing streak"); if (f.wstk) bits.push("on a " + f.wstk + "+ game win streak");
    if (f.rest === "bye") bits.push("off a bye"); if (f.rest === "short") bits.push("on a short week");
    if (f.rest === "b2b") bits.push("on a back to back"); if (f.rest === "1d") bits.push("on 1 day rest");
    if (f.rest === "2d") bits.push("on 2+ days rest"); if (f.rest === "oppb2b") bits.push("vs opponent on back to back");
    if (f.rest === "opp1d") bits.push("vs opponent on 1 day rest");
    if (f.rest === "more") bits.push("with a rest edge"); if (f.rest === "less") bits.push("with less rest"); if (f.rest === "oppbye") bits.push("vs opponent off a bye");
    if (f.div === "y") bits.push("in division games"); if (f.div === "n") bits.push("outside the division");
    if (f.prime === "y") bits.push("in prime time");
    if (f.tpmax) bits.push("at " + f.tpmax + "F or colder"); if (f.wnmin) bits.push("with " + f.wnmin + "+ mph wind");
    if (f.type === "post") bits.push("in the playoffs");
    return who + (bits.length ? " " + bits.join(", ") : "");
  }

  function buildConditions() {
    const f = state.f, out = [];
    if (f.from && f.to) out.push(`The season is ${f.from} to ${f.to}.`);
    else if (f.from) out.push(`The season is >= ${f.from}.`);
    else if (f.to) out.push(`The season is <= ${f.to}.`);
    if (f.team) out.push(`The team is the ${nick(f.team)}.`);
    if (f.opp) out.push(`The opponent is the ${nick(f.opp)}.`);
    if (f.venue === "home") out.push("The team is at home.");
    if (f.venue === "road") out.push("The team is on the road.");
    if (f.venue === "neutral") out.push("The game is at a neutral site.");
    if (f.role === "fav") out.push("The team is favored to win.");
    if (f.role === "dog") out.push("The team is the underdog.");
    if (f.role === "pk") out.push("The game is a pick em.");
    if (f.smin !== undefined && f.smin !== "") out.push(`The team spread is >= ${f.smin}.`);
    if (f.smax !== undefined && f.smax !== "") out.push(`The team spread is <= ${f.smax}.`);
    if (f.tmin !== undefined && f.tmin !== "") out.push(`The closing total is >= ${f.tmin}.`);
    if (f.tmax !== undefined && f.tmax !== "") out.push(`The closing total is <= ${f.tmax}.`);
    if (f.prev === "w") out.push("The team won its previous game.");
    if (f.prev === "l") out.push("The team lost its previous game.");
    if (f.prevats === "c") out.push("The team covered its previous game.");
    if (f.prevats === "n") out.push("The team failed to cover its previous game.");
    if (f.prevmin) out.push(`The team's previous game margin >= +${f.prevmin}.`);
    if (f.prevmax) out.push(`The team's previous game margin <= ${f.prevmax}.`);
    if (f.prevou === "o") out.push("The previous game went over the point total.");
    if (f.prevou === "u") out.push("The previous game went under the point total.");
    if (f.wstk) out.push(`The team is on a ${f.wstk}+ game win streak.`);
    if (f.lstk) out.push(`The team is on a ${f.lstk}+ game losing streak.`);
    if (f.rest === "bye") out.push("The team is coming off a bye (13+ days rest).");
    if (f.rest === "short") out.push("The team is on a short week (5 days or less).");
    if (f.rest === "b2b") out.push("The team is on 0 days rest (back to back).");
    if (f.rest === "1d") out.push("The team is on = 1 day rest.");
    if (f.rest === "2d") out.push("The team is on 2+ days rest.");
    if (f.rest === "oppb2b") out.push("The opponent is on 0 days rest (back to back).");
    if (f.rest === "opp1d") out.push("The opponent is on = 1 day rest.");
    if (f.rest === "more") out.push("The team has more rest than the opponent.");
    if (f.rest === "less") out.push("The team has less rest than the opponent.");
    if (f.rest === "oppbye") out.push("The opponent is coming off a bye.");
    if (f.div === "y") out.push("The game is a division matchup.");
    if (f.div === "n") out.push("The game is outside the division.");
    if (f.prime === "y") out.push("The game is in prime time.");
    if (f.type === "reg") out.push("The game is in the regular season.");
    if (f.type === "post") out.push("The game is in the playoffs.");
    if (f.tpmax) out.push(`Kickoff temperature is <= ${f.tpmax}F.`);
    if (f.wnmin) out.push(`Wind speed is >= ${f.wnmin} mph.`);
    return out.length ? out : [`All ${SPORT.toUpperCase()} games in the selected window.`];
  }

  const pct = (w, l) => (w + l ? (100 * w / (w + l)).toFixed(1) : "0.0");
  const sgn = (x) => (x > 0 ? "+" : "") + x.toFixed(1);

  function formatUpcomingLabel(i) {
    const where = C.ha[i] === 1 ? "vs" : "at";
    const d = String(C.d[i] || "");
    const dateTag = d.length === 8 ? `${Number(d.slice(4, 6))}/${Number(d.slice(6))}` : "";
    const when = !IS_NBA && C.w && C.w[i] ? `Wk ${C.w[i]}` : dateTag;
    const suf = when ? ` (${when})` : "";
    if (state.m === "over") return `Over ${C.tl[i]} ${nick(C.tm[i])} ${where} ${nick(C.op[i])}${suf}`;
    if (state.m === "under") return `Under ${C.tl[i]} ${nick(C.tm[i])} ${where} ${nick(C.op[i])}${suf}`;
    if (state.m === "ml") return `${nick(C.tm[i])} ML ${where} ${nick(C.op[i])}${suf}`;
    const sp = C.sl[i] != null ? (C.sl[i] > 0 ? "+" + C.sl[i] : String(C.sl[i])) : "";
    return `${nick(C.tm[i])} ${sp} ${where} ${nick(C.op[i])}${suf}`.trim();
  }

  function render() {
    const R = run();
    const decided = R.w + R.l;
    const roi = R.n ? 100 * R.u / R.n : 0;
    const last = R.games.slice(-10);
    const lw = last.filter((x) => x[1] === 1).length, ll = last.filter((x) => x[1] === 0).length, lp = last.filter((x) => x[1] === 0.5).length;
    let streak = 0, sv = null;
    for (let k = R.games.length - 1; k >= 0; k--) { const g = R.games[k][1]; if (g === 0.5) continue; if (sv == null) sv = g; if (g !== sv) break; streak++; }
    const small = decided < 50;
    const ss = Object.keys(R.bySeason).sort();
    const upS = ss.filter((s) => R.bySeason[s].u > 0).length;
    const activeGames = R.upcoming.map(formatUpcomingLabel);
    const activeConflicts = IS_NBA
      ? R.upcoming.map((i) => refConflictForIndex(i)).filter(Boolean)
      : [];

    const cardPayload = {
      sport: SPORT.toUpperCase(),
      market: state.m,
      title: describe(),
      w: R.w, l: R.l, p: R.p, n: R.n, u: R.u, roi,
      seasons: ss.length || 1,
      seasonsUp: upS,
      last10: `${lw}-${ll}-${lp}`,
      streak: streak ? (sv === 1 ? "W" : "L") + streak : "None",
      curve: R.curve,
      conditions: buildConditions(),
      activeGames,
      activeConflicts
    };
    lastCardPayload = cardPayload;

    const cardHost = $("#tr-card-host");
    if (cardHost && window.LeoTrendCard) {
      cardHost.innerHTML = window.LeoTrendCard.renderHtml(cardPayload);
      if ($("#tr-desc")) $("#tr-desc").style.display = "none";
      if ($("#tr-kpis")) $("#tr-kpis").style.display = "none";
    } else {
      if ($("#tr-desc")) $("#tr-desc").textContent = cardPayload.title;
      if ($("#tr-kpis")) {
        $("#tr-kpis").innerHTML =
          kpi("Record", R.w + "-" + R.l + (R.p ? "-" + R.p : ""), R.n + " games") +
          kpi("Win rate", pct(R.w, R.l) + "%", state.m === "ml" ? "straight up" : "52.4% breaks even at -110", R.w + R.l && R.w / (R.w + R.l) > 0.524 ? "up" : "down") +
          kpi("Units", sgn(R.u), state.m === "ml" ? "1 unit per game at the moneyline" : "1 unit per game at -110", R.u > 0 ? "up" : "down") +
          kpi("ROI", sgn(roi) + "%", "return per unit risked", roi > 0 ? "up" : "down") +
          kpi("Last 10", lw + "-" + ll, "most recent fits") +
          kpi("Streak", streak ? (sv === 1 ? "W" : "L") + streak : "None", "current run");
      }
    }

    $("#tr-warn").innerHTML = (small ? '<strong>Small sample.</strong> Under 50 decided games, a record like this happens by chance all the time. ' : "") +
      (R.both > 20 && !(state.m === "over" || state.m === "under") ? "In " + R.both + " games both teams fit, so their results cancel out. Narrow it with Where or Role. " : "") +
      "Past results, not predictions. Leo does not use trends in its calls.";

    // Seasons
    const maxN = Math.max(1, ...ss.map((s) => R.bySeason[s].w + R.bySeason[s].l));
    $("#tr-seasons").innerHTML = ss.length ? ss.map((s) => {
      const B = R.bySeason[s], t = B.w + B.l, h = Math.max(6, Math.round(64 * t / maxN));
      const up = B.u > 0;
      return '<div class="tr-sb" title="' + s + ": " + B.w + "-" + B.l + (B.p ? "-" + B.p : "") + ", " + sgn(B.u) + ' units"><div class="tr-sbbar ' + (up ? "up" : B.u === 0 ? "even" : "down") + '" style="height:' + h + 'px"></div><div class="tr-sbl">' + String(s).slice(2) + '</div></div>';
    }).join("") : '<p class="dim">No games fit yet.</p>';
    $("#tr-seasons-note").textContent = ss.length ? "Profitable in " + upS + " of " + ss.length + " seasons." : "";

    // Upcoming
    $("#tr-up").innerHTML = R.upcoming.length ? R.upcoming.map((i) => {
      const d = String(C.d[i]), date = d.slice(4, 6) + "/" + d.slice(6);
      const side = state.m === "over" ? "Over " + C.tl[i] : state.m === "under" ? "Under " + C.tl[i] : nick(C.tm[i]) + " " + (state.m === "ml" ? (C.ml[i] > 0 ? "+" : "") + C.ml[i] : (C.sl[i] > 0 ? "+" : "") + C.sl[i]);
      const away = C.ha[i] === 1 ? C.op[i] : C.tm[i], home = C.ha[i] === 1 ? C.tm[i] : C.op[i];
      const meta = !IS_NBA && C.w && C.w[i] ? `Week ${C.w[i]} &middot; ${date}` : date;
      const rc = IS_NBA ? refConflictForIndex(i) : null;
      const rcHtml = rc ? `<span style="display:inline-block;margin-left:8px;padding:2px 7px;border-radius:6px;background:rgba(245,158,11,.15);border:1px solid rgba(245,158,11,.5);color:#92400E;font-size:.74rem;font-weight:800">&#9888; ${esc(rc)} &middot; <a href="/nba/referees/" style="color:#92400E;text-decoration:underline">Refs</a></span>` : "";
      return '<li><span class="tr-upg">' + esc(nick(away) + " at " + nick(home)) + '</span><span class="tr-ups">' + esc(side) + rcHtml + '</span><span class="dim">' + meta + "</span></li>";
    }).join("") : '<li class="dim">No game on the upcoming schedule fits this trend right now.</li>';

    // Game log, newest first
    const log = R.games.slice(-60).reverse();
    $("#tr-log").innerHTML = log.length ? log.map(([i, g]) => {
      const d = String(C.d[i]);
      const where = C.ha[i] === 1 ? "vs" : C.ha[i] === 0 ? "at" : "vs";
      const line = state.m === "ml" ? (C.ml[i] > 0 ? "+" : "") + C.ml[i] : state.m === "ats" ? (C.sl[i] > 0 ? "+" : "") + C.sl[i] : "O/U " + C.tl[i];
      return "<tr><td>" + d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6) + "</td><td>" + esc(nick(C.tm[i]) + " " + where + " " + nick(C.op[i])) + "</td><td>" + C.pf[i] + "-" + C.pa[i] + "</td><td>" + esc(line) + '</td><td class="' + (g === 1 ? "up" : g === 0 ? "down" : "") + '">' + (g === 1 ? "W" : g === 0 ? "L" : "P") + "</td></tr>";
    }).join("") : '<tr><td colspan="5" class="dim">No games fit.</td></tr>';
    $("#tr-log-note").textContent = R.games.length > 60 ? "Latest 60 of " + R.games.length + " games." : "";
    writeHash();
  }
  function kpi(k, v, s, cls) { return '<div class="tr-kpi ' + (cls || "") + '"><div class="k">' + k + '</div><div class="v">' + esc(v) + '</div><div class="s">' + esc(s) + "</div></div>"; }

  function buildControls() {
    const teams = Object.keys(NAMES).sort((a, b) => nick(a).localeCompare(nick(b)));
    const CORE = IS_NBA
      ? ["from", "to", "team", "opp", "venue", "role", "smin", "smax", "prev", "prevats", "prevmax", "rest"]
      : ["from", "to", "type", "team", "opp", "venue", "role", "smin", "smax", "prev", "prevats", "rest"];
    const html = (x) => {
      let input;
      if (x.type === "sel") input = '<select data-k="' + x.k + '">' + x.opts.map((o) => '<option value="' + o[0] + '">' + esc(o[1]) + "</option>").join("") + "</select>";
      else if (x.type === "team") input = '<select data-k="' + x.k + '"><option value="">Any</option>' + teams.map((t) => '<option value="' + t + '">' + esc(nick(t)) + "</option>").join("") + "</select>";
      else input = '<input type="number" inputmode="decimal" data-k="' + x.k + '" step="' + (x.step || 1) + '" placeholder="' + esc(x.hint || "Any") + '">';
      return '<label class="tr-f"><span>' + esc(x.label) + "</span>" + input + "</label>";
    };
    $("#tr-filters").innerHTML = F.filter((x) => CORE.includes(x.k)).map(html).join("");
    $("#tr-filters-more").innerHTML = F.filter((x) => !CORE.includes(x.k)).map(html).join("");
    $("#tr-markets").innerHTML = MARKETS.map((m) => '<button type="button" data-m="' + m[0] + '">' + m[1] + "</button>").join("");
    $("#tr-markets").addEventListener("click", (e) => { const b = e.target.closest("[data-m]"); if (!b) return; state.m = b.dataset.m; syncControls(); render(); track("trend_market", { market: state.m, sport: SPORT }); });
    const onInput = (e) => { const el = e.target.closest("[data-k]"); if (!el) return; if (el.value === "") delete state.f[el.dataset.k]; else state.f[el.dataset.k] = el.value; renderSoon(); };
    $("#tr-filters").addEventListener("input", onInput);
    $("#tr-filters-more").addEventListener("input", onInput);
    $("#tr-reset").addEventListener("click", () => { state = { m: state.m, f: IS_NBA ? {} : { from: String(D.last_season - 9) } }; syncControls(); render(); });
    const doCopy = (btn) => {
      const url = location.href;
      const prev = btn.textContent;
      const done = () => { btn.textContent = "Link copied"; setTimeout(() => (btn.textContent = prev), 1800); };
      try { navigator.clipboard.writeText(url).then(done, done); } catch (_) { done(); }
      track("trend_share", { how: "copy", sport: SPORT });
    };
    const openTrendShareModal = (dataUrl, text) => {
      const old = document.getElementById("tr-share-modal");
      if (old) old.remove();
      const wrap = document.createElement("div");
      wrap.id = "tr-share-modal";
      wrap.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,.74);display:flex;align-items:center;justify-content:center;padding:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";
      wrap.innerHTML =
        `<div style="background:#FDFBF7;border:1px solid #DFD6C5;border-top:4px solid #C9A84C;border-radius:16px;max-width:620px;width:100%;max-height:92vh;overflow:auto;padding:18px 20px;box-shadow:0 24px 60px rgba(0,0,0,.35)">` +
          `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">` +
            `<div style="font-weight:800;font-size:1rem;color:#1A2535">Share Leo Trend Card on X</div>` +
            `<button type="button" id="tr-sm-close" style="border:1px solid #DCD3C3;background:#F3EEE4;color:#1A2535;border-radius:8px;padding:4px 10px;font-weight:800;cursor:pointer">Close &times;</button>` +
          `</div>` +
          `<div id="tr-sm-status" style="margin-bottom:10px;padding:8px 12px;border-radius:9px;background:#DDF1E5;border:1px solid #A7D7BA;color:#235C3B;font-size:.82rem;font-weight:700">Copying card image to clipboard&hellip;</div>` +
          `<div style="background:#1A2535;border-radius:12px;padding:8px;text-align:center;margin-bottom:12px">` +
            `<img src="${dataUrl}" alt="Leo Trend card" style="max-width:100%;max-height:54vh;height:auto;border-radius:8px;display:block;margin:0 auto">` +
          `</div>` +
          `<div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end">` +
            `<button type="button" id="tr-sm-copy" style="border:1px solid #1A2535;background:#fff;color:#1A2535;border-radius:9px;padding:9px 14px;font-size:.84rem;font-weight:800;cursor:pointer">Copy Image Again</button>` +
            `<button type="button" id="tr-sm-dl" style="border:1px solid #C9A84C;background:rgba(201,168,76,.16);color:#8A6816;border-radius:9px;padding:9px 14px;font-size:.84rem;font-weight:800;cursor:pointer">Download PNG</button>` +
            `<a href="https://x.com/intent/post?text=${encodeURIComponent(text)}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;border:0;background:#1A2535;color:#F5F0E8;border-radius:9px;padding:9px 16px;font-size:.84rem;font-weight:800;text-decoration:none">Open X (then press Ctrl/Cmd+V) &rarr;</a>` +
          `</div>` +
        `</div>`;
      document.body.appendChild(wrap);
      const st = wrap.querySelector("#tr-sm-status");
      const runCopy = () => (window.LeoTrendCard && window.LeoTrendCard.copyPngToClipboard ? window.LeoTrendCard.copyPngToClipboard(lastCardPayload) : Promise.resolve(false)).then((ok) => {
        if (!st) return;
        if (ok) {
          st.style.background = "#DDF1E5"; st.style.borderColor = "#A7D7BA"; st.style.color = "#235C3B";
          st.textContent = "✓ Card image copied! Click 'Open X' below, then press Ctrl+V (or Cmd+V) to drop the image right into your post.";
        } else {
          st.style.background = "#F6EBD0"; st.style.borderColor = "#D4B86A"; st.style.color = "#8A6414";
          st.textContent = "Browser blocked clipboard image copy — click 'Download PNG' and drag it into X.";
        }
      });
      runCopy();
      wrap.addEventListener("click", (e) => { if (e.target === wrap) wrap.remove(); });
      wrap.querySelector("#tr-sm-close").addEventListener("click", () => wrap.remove());
      wrap.querySelector("#tr-sm-copy").addEventListener("click", runCopy);
      wrap.querySelector("#tr-sm-dl").addEventListener("click", () => window.LeoTrendCard && window.LeoTrendCard.downloadPng(lastCardPayload));
    };
    const doX = () => {
      if (!lastCardPayload) return;
      const text = window.LeoTrendCard ? window.LeoTrendCard.tweetText(lastCardPayload) : (describe() + ": Past results, not predictions.");
      const dataUrl = window.LeoTrendCard && window.LeoTrendCard.drawPngDataUrl ? window.LeoTrendCard.drawPngDataUrl(lastCardPayload) : null;
      if (dataUrl && navigator.share && navigator.canShare && typeof File === "function") {
        try {
          const bin = atob(dataUrl.split(",")[1]);
          const buf = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
          const file = new File([new Blob([buf], { type: "image/png" })], "leo-trend.png", { type: "image/png" });
          if (navigator.canShare({ files: [file] })) {
            navigator.share({ files: [file], text }).catch(() => {});
            track("trend_share", { how: "x_native_image", sport: SPORT });
            return;
          }
        } catch (_) {}
      }
      if (dataUrl) {
        openTrendShareModal(dataUrl, text);
      } else {
        window.open("https://x.com/intent/post?text=" + encodeURIComponent(text), "_blank", "noopener");
      }
      track("trend_share", { how: "x", sport: SPORT });
    };
    const doPng = () => {
      if (!lastCardPayload || !window.LeoTrendCard) return;
      window.LeoTrendCard.downloadPng(lastCardPayload);
      track("trend_share", { how: "png", sport: SPORT });
    };
    if ($("#tr-copy")) $("#tr-copy").addEventListener("click", () => doCopy($("#tr-copy")));
    if ($("#tr-x")) $("#tr-x").addEventListener("click", () => doX($("#tr-x")));
    if ($("#tr-png")) $("#tr-png").addEventListener("click", doPng);
    if ($("#tr-card-png")) $("#tr-card-png").addEventListener("click", doPng);
    if ($("#tr-card-x")) $("#tr-card-x").addEventListener("click", () => doX($("#tr-card-x")));
    if ($("#tr-card-copy")) $("#tr-card-copy").addEventListener("click", () => doCopy($("#tr-card-copy")));
  }
  let timer = null;
  function renderSoon() { clearTimeout(timer); timer = setTimeout(render, 120); }
  function syncControls() {
    $$("#tr-markets [data-m]").forEach((b) => b.classList.toggle("on", b.dataset.m === state.m));
    $$(".tr-filters [data-k]").forEach((el) => { el.value = state.f[el.dataset.k] != null ? state.f[el.dataset.k] : ""; });
  }
  function writeHash() {
    const q = new URLSearchParams({ m: state.m, ...state.f }).toString();
    try { history.replaceState(null, "", location.pathname + "#" + q); } catch (_) {}
  }
  function readHash() {
    const h = location.hash.replace(/^#/, "");
    if (!h) return false;
    const q = new URLSearchParams(h);
    state = { m: q.get("m") || "ats", f: {} };
    for (const [k, v] of q) if (k !== "m" && F.some((x) => x.k === k) && v !== "") state.f[k] = v;
    return true;
  }
  function track(name, params) { try { if (typeof gtag === "function") gtag("event", name, params || {}); } catch (_) {} }

  const ROLE_TO_F = {
    "favorites": { role: "fav" }, "underdogs": { role: "dog" },
    "small favorites (1 to 3)": { role: "fav", smin: "-3", smax: "-1" }, "big favorites (7 or more)": { role: "fav", smax: "-7" },
    "small underdogs (1 to 3)": { role: "dog", smin: "1", smax: "3" }, "big underdogs (7 or more)": { role: "dog", smin: "7" }
  };
  const SITU_TO_F = {
    "": {}, "after a loss": { prev: "l" }, "after a win": { prev: "w" }, "after a loss by 14 or more": { prevmax: "-14" }, "after a win by 14 or more": { prevmin: "14" },
    "after failing to cover": { prevats: "n" }, "after covering": { prevats: "c" }, "off a bye": { rest: "bye" }, "on short rest": { rest: "short" },
    "in division games": { div: "y" }, "outside the division": { div: "n" }, "in prime time": { prime: "y" }, "on a 3 game losing streak or worse": { lstk: "3" },
    "with more rest than the opponent": { rest: "more" }, "in December or January": null
  };

  let SPOTLIGHT = null;

  function renderLibrary() {
    const spotItems = (SPOTLIGHT && Array.isArray(SPOTLIGHT.trends) ? SPOTLIGHT.trends : []).map((t) => ({ ...t, _isNightly: true }));
    const libRaw = (LIB && Array.isArray(LIB.trends) ? LIB.trends : [])
      .filter((t) => IS_NBA || SITU_TO_F[t.q.situation] !== null);
    libRaw.sort((a, b) => ((b.upcoming && b.upcoming.length ? 1 : 0) - (a.upcoming && a.upcoming.length ? 1 : 0)) || (Math.abs(b.roi || 0) - Math.abs(a.roi || 0)));

    const seenId = new Set();
    const items = [];
    for (const t of [...spotItems, ...libRaw]) {
      if (items.length >= 14) break;
      const key = t.id || t.title;
      if (seenId.has(key)) continue;
      seenId.add(key);
      items.push(t);
    }
    if (!items.length) return;

    const fmtUp = (u, t) => {
      if (typeof u === "string") return u;
      if (u && u.label) return u.label;
      const sp = u.spread != null ? (u.spread > 0 ? "+" + u.spread : String(u.spread)) : "";
      const where = t.q && t.q.venue === "home" ? "vs" : "at";
      return `${nick(u.team)} ${sp} ${where} ${nick(u.opp)}`.trim();
    };
    $("#tr-lib").innerHTML = items.map((t, k) => {
      const up = (t.units || 0) >= 0;
      const ups = Array.isArray(t.activeGames) && t.activeGames.length ? t.activeGames : (Array.isArray(t.upcoming) ? t.upcoming : []);
      const mkTag = t.market ? String(t.market).toUpperCase() : "ATS";
      const badge = t._isNightly ? '<div style="font-size:.66rem;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:#8a6b17;margin-bottom:3px">★ NIGHTLY FIND · ACTIVE NEXT SLATE</div>' : "";
      const actHtml = ups.length
        ? '<div class="tr-card-act">Active: ' + esc(ups.slice(0, 2).map((u) => fmtUp(u, t)).join(" · ")) + (ups.length > 2 ? ` (+${ups.length - 2})` : "") + "</div>"
        : "";
      return '<button type="button" class="tr-card" data-lib="' + k + '">' + badge + '<div class="tr-card-t">' + esc(t.title) + '</div><div class="tr-card-r ' + (up ? "up" : "down") + '">' + t.w + "-" + t.l + (t.p ? "-" + t.p : "") + " " + mkTag + " &middot; " + t.pct + '%</div><div class="tr-card-s">' + (t.units > 0 ? "+" : "") + t.units + " units &middot; up in " + t.seasons_up + " of " + t.seasons + " seasons</div>" + actHtml + "</button>";
    }).join("");
    $("#tr-lib-note").textContent = (SPOTLIGHT && SPOTLIGHT.trends && SPOTLIGHT.trends.length ? `Nightly Trend Hunter scanned ${SPOTLIGHT.searched.toLocaleString()} combinations after grading and found ${SPOTLIGHT.found} active positive spots. ` : "") + (LIB ? (LIB.window + ", at least " + LIB.min_games + " games. " + LIB.note) : "Past results, not predictions.");
    $("#tr-lib").addEventListener("click", (e) => {
      const b = e.target.closest("[data-lib]"); if (!b) return;
      const t = items[+b.dataset.lib];
      if (t.f) {
        state = { m: t.market || "ats", f: Object.assign({}, t.f || {}) };
      } else {
        state = { m: "ats", f: Object.assign({ from: String(D.last_season - 9), type: "reg", venue: t.q.venue }, ROLE_TO_F[t.q.role] || {}, SITU_TO_F[t.q.situation] || {}) };
      }
      syncControls(); render();
      $("#tr-results").scrollIntoView({ behavior: "smooth", block: "start" });
      track("trend_library_open", { trend: t.id, sport: SPORT });
    });
  }

  let TREND_CALLS = null;
  let REF_BY_GID = {};

  function buildRefIndex(refDoc) {
    REF_BY_GID = {};
    const games = (refDoc && refDoc.today && Array.isArray(refDoc.today.games)) ? refDoc.today.games : [];
    for (const g of games) {
      const cs = g.crew_stats || {};
      const ch = g.chief_stats || {};
      let ouSide = null, ouWhy = [];
      if (cs.whistle_tier === "hot") { ouSide = "over"; ouWhy.push(`Hot Whistle ${cs.avg_fouls} fls/g`); }
      else if (cs.whistle_tier === "cold") { ouSide = "under"; ouWhy.push(`Let 'Em Play ${cs.avg_fouls} fls/g`); }
      if (g.ou_lean === "over" || (cs.avg_over_pct != null && cs.avg_over_pct >= 0.54)) {
        if (!ouSide) ouSide = "over";
        if (ouSide === "over") ouWhy.push(`Crew Over ${(cs.avg_over_pct * 100).toFixed(0)}%`);
      } else if (g.ou_lean === "under" || (cs.avg_over_pct != null && cs.avg_over_pct <= 0.46)) {
        if (!ouSide) ouSide = "under";
        if (ouSide === "under") ouWhy.push(`Crew Under ${((1 - cs.avg_over_pct) * 100).toFixed(0)}%`);
      }
      let atsSide = null, atsWhy = [];
      if (g.lean === "home" || (cs.avg_home_ats_pct != null && cs.avg_home_ats_pct >= 0.54)) {
        atsSide = "home"; atsWhy.push(`Home ATS ${(cs.avg_home_ats_pct * 100).toFixed(0)}%`);
      } else if (g.lean === "away" || (cs.avg_home_ats_pct != null && cs.avg_home_ats_pct <= 0.46)) {
        atsSide = "away"; atsWhy.push(`Road ATS ${((1 - cs.avg_home_ats_pct) * 100).toFixed(0)}%`);
      } else if (ch.lean === "home" || ch.lean === "away") {
        atsSide = ch.lean; atsWhy.push(`Chief ${g.crew_chief}`);
      }
      REF_BY_GID[String(g.game_id)] = {
        away: g.away, home: g.home, crewChief: g.crew_chief || "",
        ouSide, ouWhy: ouWhy.join(" · "), atsSide, atsWhy: atsWhy.join(" · ")
      };
    }
  }

  function refConflictForIndex(i) {
    if (!IS_NBA || !C) return null;
    const r = REF_BY_GID[String(C.gid[i])];
    if (!r) return null;
    if (state.m === "under" && r.ouSide === "over") return `Ref leans OVER (${r.crewChief} · ${r.ouWhy})`;
    if (state.m === "over" && r.ouSide === "under") return `Ref leans UNDER (${r.crewChief} · ${r.ouWhy})`;
    if (state.m === "ats" && r.atsSide) {
      const tm = C.tm[i];
      if ((tm === r.home && r.atsSide === "away") || (tm === r.away && r.atsSide === "home")) {
        const opp = r.atsSide === "home" ? r.home : r.away;
        return `Ref favors ${opp} ATS (${r.crewChief} · ${r.atsWhy})`;
      }
    }
    return null;
  }

  function renderTrendCallsLedger() {
    const el = $("#tr-trend-calls");
    if (!el || !TREND_CALLS) return;
    const sp = SPORT;
    const rec = (TREND_CALLS.record && TREND_CALLS.record[sp]) || { bets: 0, pending: 0, won: 0, lost: 0, pushed: 0, units: 0, roi: null };
    const ov = (TREND_CALLS.record && TREND_CALLS.record.overall) || rec;
    const list = (TREND_CALLS.calls || []).filter((c) => c.sport === sp).slice(-10).reverse();
    if (!list.length && !ov.bets && !ov.pending) return;
    el.style.display = "block";
    const fmtRec = (r) => r.bets ? `${r.won}-${r.lost}${r.pushed ? "-" + r.pushed : ""} (${r.units >= 0 ? "+" : ""}${r.units}u)` : `0-0 (${r.pending} active)`;
    const rows = list.map((c) => {
      const st = c.status === "graded"
        ? `<td class="${c.result === "W" ? "up" : c.result === "L" ? "down" : ""}"><b>${esc(c.result)}</b> (${c.units >= 0 ? "+" : ""}${Number(c.units || 0).toFixed(2)}u)</td>`
        : `<td style="color:#8a6b17;font-weight:800">ACTIVE</td>`;
      const rcNote = c.ref_conflict && c.ref_conflict.summary
        ? `<div style="margin-top:3px;font-size:.74rem;color:#92400E;font-weight:700">&#9888; ${esc(c.ref_conflict.summary)} &middot; <a href="/nba/referees/" style="color:#92400E;text-decoration:underline">Crew Analysis</a></div>`
        : "";
      return `<tr><td>${esc(c.game_date)}</td><td><b>${esc(c.label)}</b>${rcNote}</td><td>${esc(c.trend_title)} (${esc(c.trend_record)})</td>${st}</tr>`;
    }).join("");
    el.innerHTML =
      `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px">` +
        `<h2 class="tr-h" style="margin:0">Official ${sp.toUpperCase()} Trend Calls <span style="font-size:.75rem;font-weight:700;color:var(--text-dim)">(Separate ledger from Leo model calls)</span></h2>` +
        `<span style="font-size:.82rem;font-weight:800;background:#1A2535;color:#E4C878;padding:4px 10px;border-radius:999px">${sp.toUpperCase()}: ${esc(fmtRec(rec))} &middot; All Sports: ${esc(fmtRec(ov))}</span>` +
      `</div>` +
      `<div class="tr-tablewrap"><table class="tr-log"><thead><tr><th>Date</th><th>Official Trend Call</th><th>Historical Trend</th><th>Result</th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="dim">No trend calls locked yet.</td></tr>'}</tbody></table></div>` +
      `<p class="tr-warn" style="margin-top:8px">Locked pre-game from the Nightly Trend Hunter&rsquo;s #1 active spot, graded flat 1u at -110. Tracked strictly separate from Leo&rsquo;s statistical model record.</p>`;
  }

  async function init() {
    try {
      const [g, l, sp, tc, rf] = await Promise.all([
        fetch(`/data/trends/${SPORT}-games.json`).then((r) => r.json()),
        fetch(`/data/trends/${SPORT}-library.json`).then((r) => r.json()).catch(() => null),
        fetch(`/data/trends/daily-spotlight-${SPORT}.json`).then((r) => r.json()).catch(() => null),
        fetch(`/data/trends/calls/record.json`).then((r) => r.json()).catch(() => null),
        IS_NBA ? fetch(`/data/nba/referees.json`).then((r) => r.json()).catch(() => null) : Promise.resolve(null)
      ]);
      D = g; C = g.cols; LIB = l; SPOTLIGHT = sp; TREND_CALLS = tc;
      if (rf) buildRefIndex(rf);
    } catch (e) {
      if ($("#tr-desc")) $("#tr-desc").textContent = "The trends data did not load. Refresh the page to try again.";
      return;
    }
    buildControls();
    if (!readHash()) {
      // Automatically open on tonight's #1 Nightly Trend Hunter find (fresh, rotated daily, active on next slate)
      const spot = SPOTLIGHT && SPOTLIGHT.spotlight;
      if (spot && spot.f) {
        state = { m: spot.market || "ats", f: Object.assign({}, spot.f) };
      } else {
        const activeLib = LIB && Array.isArray(LIB.trends)
          ? (LIB.trends.find((t) => (t.units || 0) > 0 && Array.isArray(t.upcoming) && t.upcoming.length > 0 && (IS_NBA || SITU_TO_F[t.q.situation] !== null))
            || LIB.trends.find((t) => Array.isArray(t.upcoming) && t.upcoming.length > 0 && (IS_NBA || SITU_TO_F[t.q.situation] !== null)))
          : null;
        if (activeLib) {
          state = IS_NBA
            ? { m: activeLib.market || "ats", f: Object.assign({}, activeLib.f || {}) }
            : { m: "ats", f: Object.assign({ from: String(D.last_season - 9), type: "reg", venue: activeLib.q.venue }, ROLE_TO_F[activeLib.q.role] || {}, SITU_TO_F[activeLib.q.situation] || {}) };
        } else {
          state = IS_NBA
            ? { m: "ats", f: { role: "dog", prevmin: "15" } }
            : { m: "ats", f: { from: String(D.last_season - 9), type: "reg", venue: "road", role: "dog", prevats: "n" } };
        }
      }
    }
    syncControls();
    render();
    renderTrendCallsLedger();
    renderLibrary();
    $("#tr-updated").textContent = "Data through " + D.updated_at.slice(0, 10) + " · " + D.first_season + " to " + D.last_season + " · " + Math.round(C.s.length / 2).toLocaleString() + " games";
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
