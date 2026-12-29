/* Shared live tracker for Leo Official NBA Player Prop Calls & NFL Official TD Calls.
   Polls ESPN's public CORS-enabled summary/scoreboard API directly in the browser.
   Display only: never modifies locked lines, model projections, or graded records. */
(function () {
  "use strict";

  const NBA_SUMMARY = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=";
  const NFL_SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=";
  const NFL_SUMMARY = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=";
  const MKT_MAP = { pts: "PTS", reb: "REB", ast: "AST", pra: "PRA" };
  const NFL_FROM_ESPN = { LAR: "LA", WSH: "WAS" };
  let _lastSnap = null;
  const _snaps = {};
  let _snapSeq = 0;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }
  function normName(s) {
    return String(s || "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "").replace(/[^a-z]/g, "");
  }
  function fmtUnits(u) {
    return (u >= 0 ? "+" : "") + Number(u || 0).toFixed(2) + "u";
  }
  function winUnits(price) {
    const p = Number(price);
    if (!Number.isFinite(p) || p === 0) return 0.91;
    return p > 0 ? p / 100 : 100 / Math.abs(p);
  }
  function fmtClockTime(dt) {
    const d = dt instanceof Date ? dt : (dt ? new Date(dt) : new Date());
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  function nbaKey(c) {
    return String(c.player_id || normName(c.player)) + "|" + String(c.market || "").toLowerCase();
  }
  function nflKey(c) {
    return String(c.game_id || c.date || "") + "|" + normName(c.player);
  }
  function parseClockElapsed(clock, sport) {
    const s = String(clock || "").trim().toLowerCase();
    if (!s) return null;
    if (/halftime|\bhalf\b/.test(s)) return 0.5;
    if (/\bot\b|overtime/.test(s)) return 1.0;
    const endM = s.match(/end\s+of\s+(\d)/);
    if (endM) return Math.min(1, Number(endM[1]) * 0.25);
    const qLen = sport === "nfl" ? 15 : 12;
    const m = s.match(/(\d+):(\d+(?:\.\d+)?)\s*(?:-\s*)?(?:q(\d)|(\d)(?:st|nd|rd|th))/)
      || s.match(/(?:q(\d)|(\d)(?:st|nd|rd|th))\s*(?:-\s*)?(\d+):(\d+(?:\.\d+)?)/);
    let remMin = null, q = null;
    if (m) {
      if (m[3] || m[4]) { remMin = Number(m[1]) + Number(m[2]) / 60; q = Number(m[3] || m[4]); }
      else { q = Number(m[1] || m[2]); remMin = Number(m[3]) + Number(m[4]) / 60; }
    } else {
      // Sub-1-minute ESPN format without colon, e.g. "4.7 - 1st" or "32.4 - 4th"
      const sm = s.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*(?:-\s*)?(?:q(\d)|(\d)(?:st|nd|rd|th))/);
      if (sm) { remMin = Number(sm[1]) / 60; q = Number(sm[2] || sm[3]); }
    }
    if (!Number.isFinite(q) || q < 1 || remMin == null) return null;
    if (q > 4) return 1.0;
    const elapsedMin = (q - 1) * qLen + Math.max(0, qLen - remMin);
    return Math.max(0, Math.min(1, elapsedMin / (qLen * 4)));
  }

  /* ---------------- NBA LIVE PROP TRACKER ---------------- */

  async function fetchNbaGame(gameId) {
    const r = await fetch(NBA_SUMMARY + encodeURIComponent(gameId), { cache: "no-store" });
    if (!r.ok) return null;
    const d = await r.json();
    const comp = (d.header && d.header.competitions && d.header.competitions[0]) || {};
    const st = (comp.status && comp.status.type) || {};
    const comps = Array.isArray(comp.competitors) ? comp.competitors : [];
    const awayC = comps.find(x => x.homeAway === "away");
    const homeC = comps.find(x => x.homeAway === "home");
    let scoreText = "";
    if (awayC && homeC && (st.state === "in" || st.state === "post")) {
      const aName = (awayC.team && (awayC.team.shortDisplayName || awayC.team.abbreviation)) || "";
      const hName = (homeC.team && (homeC.team.shortDisplayName || homeC.team.abbreviation)) || "";
      const aSc = awayC.score != null ? awayC.score : "0";
      const hSc = homeC.score != null ? homeC.score : "0";
      const det = st.shortDetail || st.description || "";
      scoreText = `${aName} ${aSc} - ${hName} ${hSc}${det ? ` · ${det}` : ""}`;
    }
    const players = [];
    for (const tm of (d.boxscore && d.boxscore.players) || []) {
      const grp = (tm.statistics && tm.statistics[0]) || {};
      const labels = grp.labels || [];
      for (const a of grp.athletes || []) {
        const kv = {};
        labels.forEach((L, i) => { kv[L] = a.stats && a.stats[i]; });
        players.push({
          id: String((a.athlete && a.athlete.id) || ""),
          name: (a.athlete && a.athlete.displayName) || "",
          norm: normName(a.athlete && a.athlete.displayName),
          dnp: !!a.didNotPlay,
          min: kv.MIN != null && kv.MIN !== "--" ? Number(String(kv.MIN).split(":")[0]) : null,
          kv
        });
      }
    }
    return {
      state: st.state || "pre",
      detail: st.shortDetail || st.description || "",
      scoreText,
      players
    };
  }

  function evalNbaCall(c, g) {
    const mk = String(c.market || "").toLowerCase();
    const statKey = MKT_MAP[mk] || mk.toUpperCase();
    const side = String(c.side || "over").toLowerCase();
    const line = Number(c.line);
    const state = g ? g.state : "pre";
    const clock = g ? g.detail : "";

    let actual = null, minutes = null, dnp = false;
    if (g && state !== "pre") {
      const p = g.players.find(x => c.player_id && x.id === String(c.player_id))
        || g.players.find(x => x.norm === normName(c.player));
      if (p) {
        dnp = p.dnp || (state === "post" && (!p.min || p.min === 0));
        minutes = p.dnp ? 0 : (Number.isFinite(p.min) ? p.min : null);
        if (!p.dnp) {
          if (mk === "pra") {
            const pts = Number(p.kv.PTS), reb = Number(p.kv.REB), ast = Number(p.kv.AST);
            if (Number.isFinite(pts) && Number.isFinite(reb) && Number.isFinite(ast)) actual = pts + reb + ast;
          } else {
            const val = Number(p.kv[statKey]);
            if (Number.isFinite(val)) actual = val;
          }
        }
      } else if (state === "post") {
        dnp = true;
      }
    }

    // If official grader already settled this call in JSON, honor the official result
    if (c.result === "W" || c.result === "L" || c.result === "P" || c.result === "void") {
      const act = c.actual != null ? Number(c.actual) : actual;
      const stMap = { W: "won", L: "lost", P: "push", void: "void" };
      const lbMap = { W: "Won", L: "Lost", P: "Push", void: "Void (DNP)" };
      const pct = act != null ? Math.min(100, Math.round((act / Math.max(0.5, line)) * 100)) : 0;
      return {
        actual: act, minutes: c.actual_minutes != null ? c.actual_minutes : minutes,
        dnp: c.result === "void", gameState: "post", clock: "Final",
        status: stMap[c.result], label: lbMap[c.result], pct,
        units: c.units != null ? Number(c.units) : (c.result === "W" ? winUnits(c.price) : c.result === "L" ? -1 : 0),
        settled: true
      };
    }

    let status = "pre", label = "Upcoming", units = null, settled = false;
    if (state === "post") {
      settled = true;
      if (dnp || actual == null) { status = "void"; label = "Void (DNP)"; units = 0; }
      else if (side === "over") {
        if (actual > line) { status = "won"; label = "Won"; units = winUnits(c.price); }
        else if (actual === line) { status = "push"; label = "Push"; units = 0; }
        else { status = "lost"; label = "Lost"; units = -1; }
      } else {
        if (actual < line) { status = "won"; label = "Won"; units = winUnits(c.price); }
        else if (actual === line) { status = "push"; label = "Push"; units = 0; }
        else { status = "lost"; label = "Lost"; units = -1; }
      }
    } else if (state === "in") {
      if (actual == null) actual = 0;
      const el = parseClockElapsed(clock, "nba");
      if (side === "over") {
        if (actual > line) { status = "cashed"; label = "Cashed"; units = winUnits(c.price); settled = true; }
        else if (el != null && el >= 0.04 && actual >= line * el * 0.95) { status = "holding"; label = "On track"; }
        else if (el != null && el >= 0.55 && actual < line * el * 0.65) { status = "close"; label = "Trailing"; }
        else { status = "live"; label = "Live"; }
      } else {
        if (actual > line) { status = "busted"; label = "Missed"; units = -1; settled = true; }
        else if (actual >= line - 1.5 || (el != null && el >= 0.20 && actual >= line * 0.5 && actual > line * el * 1.25)) { status = "close"; label = "Watch"; }
        else { status = "holding"; label = "On track"; }
      }
    }

    const pct = actual != null ? Math.min(100, Math.round((actual / Math.max(0.5, line)) * 100)) : 0;
    return { actual, minutes, dnp, gameState: state, clock: state === "post" ? "Final" : clock, status, label, pct, units, settled };
  }

  function summarizeNba(calls, byKey) {
    let won = 0, lost = 0, push = 0, voidN = 0, active = 0, pre = 0, units = 0, anyLive = false, anyPre = false;
    for (const c of calls) {
      const lv = byKey[nbaKey(c)];
      if (!lv) { pre++; anyPre = true; continue; }
      if (lv.gameState === "in") anyLive = true;
      if (lv.gameState === "pre") anyPre = true;
      if (lv.status === "won" || lv.status === "cashed") { won++; units += lv.units || 0; }
      else if (lv.status === "lost" || lv.status === "busted") { lost++; units += lv.units || -1; }
      else if (lv.status === "push") push++;
      else if (lv.status === "void") voidN++;
      else if (lv.gameState === "in") active++;
      else pre++;
    }
    return { won, lost, push, void: voidN, active, pre, total: calls.length, units, anyLive, anyPre, updatedAt: new Date() };
  }

  function watchNba(calls, onUpdate, opts) {
    const list = Array.isArray(calls) ? calls.filter(c => c && c.game_id) : [];
    const snapId = "nba-" + (++_snapSeq);
    let stopped = false, timer = null;
    const doneGames = new Set();
    const gameCache = {};
    const intervalMs = (opts && opts.intervalMs) || 30000;

    async function tick() {
      if (stopped) return;
      clearTimeout(timer);
      const gids = [...new Set(list.map(c => String(c.game_id)))];
      await Promise.all(gids.map(async id => {
        if (doneGames.has(id)) return;
        try {
          const g = await fetchNbaGame(id);
          if (g) {
            gameCache[id] = g;
            if (g.state === "post") doneGames.add(id);
          }
        } catch (e) {}
      }));
      if (stopped) return;
      const byKey = {};
      for (const c of list) byKey[nbaKey(c)] = evalNbaCall(c, gameCache[String(c.game_id)]);
      const summary = summarizeNba(list, byKey);
      if (gids.length === 1 && gameCache[gids[0]] && gameCache[gids[0]].scoreText) {
        summary.gameScore = gameCache[gids[0]].scoreText;
      }
      summary._snapId = snapId;
      _snaps[snapId] = _lastSnap = { sport: "nba", calls: list, byKey, summary };
      try { onUpdate({ byKey, summary }); } catch (e) {}

      // Keep polling if any game is live, or if a pre-game tips within 25 minutes
      const now = Date.now();
      const soon = list.some(c => {
        const g = gameCache[String(c.game_id)];
        if (g && g.state === "post") return false;
        const tipMs = Date.parse(c.tip_utc);
        return Number.isFinite(tipMs) && tipMs - now <= 25 * 60 * 1000;
      });
      if ((summary.anyLive || soon) && doneGames.size < gids.length) {
        timer = setTimeout(() => { if (!document.hidden) tick(); }, intervalMs);
      }
    }

    const onVis = () => { if (!stopped && !document.hidden && doneGames.size < new Set(list.map(c => String(c.game_id))).size) tick(); };
    document.addEventListener("visibilitychange", onVis);
    if (list.length) tick();

    return {
      stop() { stopped = true; clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); },
      refresh: tick
    };
  }

  function nbaCardMeter(c, lv, opts) {
    if (!lv) return "";
    const mk = MKT_MAP[String(c.market || "").toLowerCase()] || String(c.market || "").toUpperCase();
    if (lv.gameState === "pre") {
      if (!(opts && opts.alwaysShow)) return "";
      return `<div class="lp-meter">` +
        `<div class="lp-meter-top"><span class="lp-stat">0 / ${esc(c.line)} ${esc(mk)}</span><span class="lp-pill pre">Pre-tip</span></div>` +
        `<div class="lp-track"><div class="lp-fill pre" style="width:0%"></div></div>` +
        `<div class="lp-meter-bot"><span>${esc(lv.clock || "Tipoff pending")}</span><span>${c.side === "over" ? "Need > " + c.line : "Stay < " + c.line}</span></div>` +
      `</div>`;
    }
    const statTxt = lv.dnp ? "DNP" : `${lv.actual != null ? lv.actual : 0} / ${c.line} ${mk}`;
    const minTxt = lv.minutes != null && !lv.dnp ? ` · ${lv.minutes} min` : "";
    const hideUnits = !!(opts && opts.hideUnits);
    const uTxt = !hideUnits && lv.settled && lv.units != null ? ` (${fmtUnits(lv.units)})` : "";
    return `<div class="lp-meter">` +
      `<div class="lp-meter-top">` +
        `<span class="lp-stat">${esc(statTxt)}<span>${esc(minTxt)}</span></span>` +
        `<span class="lp-pill ${esc(lv.status)}">${esc(lv.label)}${esc(uTxt)}</span>` +
      `</div>` +
      `<div class="lp-track"><div class="lp-fill ${esc(lv.status)}" style="width:${lv.pct}%"></div></div>` +
      `<div class="lp-meter-bot"><span>${esc(lv.clock || "")}</span><span>${c.side === "over" ? "Need > " + c.line : "Stay < " + c.line}</span></div>` +
    `</div>`;
  }

  function nbaInlineBadge(c, lv) {
    if (!lv || lv.gameState === "pre") return "";
    const mk = MKT_MAP[String(c.market || "").toLowerCase()] || String(c.market || "").toUpperCase();
    const statTxt = lv.dnp ? "DNP" : `${lv.actual != null ? lv.actual : 0} ${mk}`;
    const clk = lv.gameState === "in" && lv.clock ? `<span class="lp-inline-clk">${esc(lv.clock)}</span>` : "";
    return `<span class="lp-inline"><span class="lp-inline-stat">${esc(statTxt)}</span><span class="lp-pill ${esc(lv.status)}">${esc(lv.label)}</span>${clk}</span>`;
  }

  function nbaTallyBar(s, opts) {
    if (!s) return "";
    const always = !!(opts && opts.alwaysShow);
    if (!always && !s.anyLive && s.won === 0 && s.lost === 0 && s.push === 0 && s.void === 0) return "";
    const dark = opts && opts.dark ? " dark" : "";
    const hideUnits = !!(opts && opts.hideUnits);
    const hideRecord = !!(opts && opts.hideRecord);
    const parts = [];
    if (s.gameScore) {
      parts.push(`<strong style="color:inherit">${esc(s.gameScore)}</strong>`);
    }
    if (!hideRecord && (s.won || s.lost || s.push)) {
      const uCls = hideUnits ? "" : (s.units > 0 ? "lp-tally-pos" : s.units < 0 ? "lp-tally-neg" : "");
      const uPart = hideUnits ? "" : ` (${fmtUnits(s.units)})`;
      parts.push(`<span class="${uCls}">${s.won}-${s.lost}${s.push ? "-" + s.push : ""}${uPart}</span>`);
    }
    if (s.active) parts.push(`${s.active} live`);
    if (s.pre) parts.push(`${s.pre} upcoming`);
    if (s.void && !hideRecord) parts.push(`${s.void} void`);
    const tag = (opts && opts.label) || (s.anyLive ? "LIVE PROP TRACKER" : (s.won || s.lost || s.push) ? "TONIGHT’S LEANS" : "LIVE PROP TRACKER");
    const right = s.anyLive ? `Auto-updates 30s · Updated ${esc(fmtClockTime(s.updatedAt))}`
      : (s.won || s.lost || s.push) ? `Updated ${esc(fmtClockTime(s.updatedAt))}`
      : "Auto-updates every 30s at tipoff";
    const shareBtns = `<span class="lp-share-btns" style="display:inline-flex;gap:6px;margin-left:10px;vertical-align:middle">` +
      `<button type="button" data-lp-share="x" data-lp-snap="${esc(s._snapId || "")}" data-lp-label="${esc(tag)}" data-lp-hideunits="${hideUnits ? "1" : "0"}" style="border:0;background:#1A2535;color:#F5F0E8;border-radius:7px;padding:3px 9px;font-size:.7rem;font-weight:800;cursor:pointer;font-family:inherit">Post on X</button>` +
      `<button type="button" data-lp-share="png" data-lp-snap="${esc(s._snapId || "")}" data-lp-label="${esc(tag)}" data-lp-hideunits="${hideUnits ? "1" : "0"}" style="border:1px solid #C9A84C;background:rgba(201,168,76,.14);color:#8A6816;border-radius:7px;padding:2px 8px;font-size:.7rem;font-weight:800;cursor:pointer;font-family:inherit">PNG</button>` +
    `</span>`;
    return `<div class="lp-bar${dark}">` +
      `<span class="lp-bar-left"><span class="lp-dot${s.anyLive ? "" : " done"}"></span><span>${esc(tag)}:</span> ${parts.join(" &middot; ")}</span>` +
      `<span class="lp-bar-right">${right}${shareBtns}</span>` +
    `</div>`;
  }

  /* ---------------- NFL LIVE OFFICIAL TD CALLS TRACKER ---------------- */

  function tdScorerName(text) {
    const m = String(text || "").match(/^(.*?)\s+\d+\s*(?:yd|yds|yrd|yard|yards)\b/i);
    return m ? m[1].trim() : "";
  }

  async function fetchNflDayScores(date) {
    const r = await fetch(NFL_SCOREBOARD + encodeURIComponent(String(date).replace(/-/g, "")), { cache: "no-store" });
    if (!r.ok) return {};
    const d = await r.json();
    const out = {};
    for (const ev of d.events || []) {
      const c = (ev.competitions && ev.competitions[0]) || {};
      const t = ((c.status || ev.status || {}).type) || {};
      const h = (c.competitors || []).find(x => x.homeAway === "home");
      const a = (c.competitors || []).find(x => x.homeAway === "away");
      if (!h || !a) continue;
      const away = NFL_FROM_ESPN[a.team.abbreviation] || a.team.abbreviation;
      const home = NFL_FROM_ESPN[h.team.abbreviation] || h.team.abbreviation;
      const rec = { id: ev.id, away, home, state: t.state || "pre", detail: t.shortDetail || "" };
      out[away] = rec;
      out[home] = rec;
    }
    return out;
  }

  async function fetchNflGameTds(eventId) {
    const r = await fetch(NFL_SUMMARY + encodeURIComponent(eventId), { cache: "no-store" });
    if (!r.ok) return [];
    const d = await r.json();
    return (d.scoringPlays || []).filter(p => {
      const t = ((p.scoringType && p.scoringType.abbreviation) || (p.type && p.type.abbreviation) || "") + " " +
                ((p.scoringType && p.scoringType.displayName) || (p.type && p.type.text) || "");
      return /\bTD\b|touchdown/i.test(t);
    }).map(p => ({
      who: tdScorerName(p.text),
      norm: normName(tdScorerName(p.text)),
      team: NFL_FROM_ESPN[(p.team && p.team.abbreviation) || ""] || ((p.team && p.team.abbreviation) || ""),
      q: p.period && p.period.number,
      clock: (p.clock && p.clock.displayValue) || ""
    }));
  }

  function watchNflTds(calls, onUpdate, opts) {
    const list = Array.isArray(calls) ? calls.filter(c => c && c.player && c.date) : [];
    let stopped = false, timer = null;
    const doneEvents = new Set();
    const tdCache = {};
    const intervalMs = (opts && opts.intervalMs) || 45000;

    async function tick() {
      if (stopped) return;
      clearTimeout(timer);
      const dates = [...new Set(list.map(c => c.date))];
      const byDateTeam = {};
      await Promise.all(dates.map(async d => {
        try { byDateTeam[d] = await fetchNflDayScores(d); } catch (e) { byDateTeam[d] = {}; }
      }));

      const liveEvents = new Map();
      for (const c of list) {
        const g = (byDateTeam[c.date] || {})[c.team];
        if (g && g.id && g.state !== "pre" && !doneEvents.has(g.id)) liveEvents.set(g.id, g);
      }
      await Promise.all([...liveEvents.values()].map(async g => {
        try {
          tdCache[g.id] = await fetchNflGameTds(g.id);
          if (g.state === "post") doneEvents.add(g.id);
        } catch (e) {}
      }));
      if (stopped) return;

      const byKey = {};
      let scored = 0, missed = 0, active = 0, pre = 0, units = 0, anyLive = false;
      for (const c of list) {
        const g = (byDateTeam[c.date] || {})[c.team] || null;
        const state = g ? g.state : "pre";
        const tds = g && tdCache[g.id] ? tdCache[g.id] : [];
        const pNorm = normName(c.player);
        const hits = tds.filter(x => x.norm === pNorm && (!x.team || !c.team || x.team === c.team));

        let status = "pre", label = "Pre-game", clock = g ? g.detail : "", u = null;
        if (c.result === "W" || hits.length > 0) {
          status = "scored";
          label = hits.length > 1 ? `Scored ${hits.length} TDs` : "Scored TD";
          clock = hits[0] && hits[0].q ? `Q${hits[0].q} ${hits[0].clock}` : (g ? g.detail : "Final");
          u = c.units != null ? Number(c.units) : (c.price != null ? winUnits(c.price) : null);
          scored++; if (u != null) units += u;
        } else if (c.result === "L" || state === "post") {
          status = "missed"; label = "No TD"; clock = "Final";
          u = -1; missed++; units -= 1;
        } else if (state === "in") {
          status = "live"; label = "Live · Hunting"; clock = g.detail || "Live";
          active++; anyLive = true;
        } else {
          pre++;
        }
        byKey[nflKey(c)] = { status, label, clock, tdCount: hits.length, gameState: state, units: u };
      }

      const summary = { scored, missed, active, pre, total: list.length, units, anyLive, updatedAt: new Date() };
      try { onUpdate({ byKey, summary }); } catch (e) {}

      if (anyLive) timer = setTimeout(() => { if (!document.hidden) tick(); }, intervalMs);
    }

    const onVis = () => { if (!stopped && !document.hidden) tick(); };
    document.addEventListener("visibilitychange", onVis);
    if (list.length) tick();
    return { stop() { stopped = true; clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); }, refresh: tick };
  }

  function nflTdBadge(lv) {
    if (!lv || lv.status === "pre") return "";
    const clk = lv.clock ? ` <span class="lp-inline-clk">${esc(lv.clock)}</span>` : "";
    const uTxt = lv.units != null && (lv.status === "scored" || lv.status === "missed") ? ` (${fmtUnits(lv.units)})` : "";
    return `<span class="lp-inline"><span class="lp-pill ${esc(lv.status)}">${esc(lv.label)}${esc(uTxt)}</span>${clk}</span>`;
  }

  function nflTdMeter(c, lv, opts) {
    if (!lv) return "";
    if (lv.status === "pre") {
      return `<div class="lp-meter">` +
        `<div class="lp-meter-top"><span class="lp-stat">Anytime TD</span><span class="lp-pill pre">Pre-kickoff</span></div>` +
        `<div class="lp-track"><div class="lp-fill pre" style="width:0%"></div></div>` +
        `<div class="lp-meter-bot"><span>${esc(lv.clock || "Kickoff pending")}</span><span>Tracks live on kickoff</span></div>` +
      `</div>`;
    }
    const fillCls = lv.status === "scored" ? "won" : lv.status === "missed" ? "lost" : "live";
    const pct = lv.status === "scored" ? 100 : lv.status === "live" ? 38 : 0;
    const statTxt = lv.status === "scored" ? (lv.tdCount > 1 ? `${lv.tdCount} TDs` : "1+ TD Scored") : lv.status === "missed" ? "0 TDs" : "0 TDs so far";
    const hideUnits = !!(opts && opts.hideUnits);
    const uTxt = !hideUnits && lv.units != null && (lv.status === "scored" || lv.status === "missed") ? ` (${fmtUnits(lv.units)})` : "";
    return `<div class="lp-meter">` +
      `<div class="lp-meter-top">` +
        `<span class="lp-stat">${esc(statTxt)}</span>` +
        `<span class="lp-pill ${esc(lv.status)}">${esc(lv.label)}${esc(uTxt)}</span>` +
      `</div>` +
      `<div class="lp-track"><div class="lp-fill ${fillCls}" style="width:${pct}%"></div></div>` +
      `<div class="lp-meter-bot"><span>${esc(lv.clock || "")}</span><span>${lv.status === "scored" ? "Cashed" : lv.status === "missed" ? "Final" : "Need 1+ TD"}</span></div>` +
    `</div>`;
  }

  function nflTallyBar(s, opts) {
    if (!s) return "";
    const always = !!(opts && opts.alwaysShow);
    if (!always && !s.anyLive && s.scored === 0 && s.missed === 0) return "";
    const dark = opts && opts.dark ? " dark" : "";
    const hideUnits = !!(opts && opts.hideUnits);
    const parts = [];
    if (s.scored || s.missed) {
      const uCls = hideUnits ? "" : (s.units > 0 ? "lp-tally-pos" : s.units < 0 ? "lp-tally-neg" : "");
      const uStr = !hideUnits && Number.isFinite(s.units) ? ` (${fmtUnits(s.units)})` : "";
      parts.push(`<span class="${uCls}">${s.scored}-${s.missed}${uStr}</span>`);
    }
    if (s.active) parts.push(`${s.active} live`);
    if (s.pre) parts.push(`${s.pre} upcoming`);
    const tag = (opts && opts.label) || (s.anyLive ? "LIVE TD TRACKER" : (s.scored || s.missed) ? "TOP TD PROJECTIONS" : "LIVE TD TRACKER");
    const right = s.anyLive ? `Auto-updates 45s · Updated ${esc(fmtClockTime(s.updatedAt))}`
      : (s.scored || s.missed) ? `Updated ${esc(fmtClockTime(s.updatedAt))}`
      : "Auto-updates every 45s at kickoff";
    return `<div class="lp-bar${dark}">` +
      `<span class="lp-bar-left"><span class="lp-dot${s.anyLive ? "" : " done"}"></span><span>${esc(tag)}:</span> ${parts.join(" &middot; ")}</span>` +
      `<span class="lp-bar-right">${right}</span>` +
    `</div>`;
  }

  /* ---------------- NFL LIVE YARDAGE TRACKER (WR REC / QB PASS / RB RUSH) ---------------- */

  async function fetchNflGameYards(eventId) {
    const r = await fetch(NFL_SUMMARY + encodeURIComponent(eventId), { cache: "no-store" });
    if (!r.ok) return { receiving: {}, passing: {}, rushing: {} };
    const d = await r.json();
    const out = { receiving: {}, passing: {}, rushing: {} };
    for (const grp of ((d.boxscore && d.boxscore.players) || [])) {
      const team = NFL_FROM_ESPN[(grp.team && grp.team.abbreviation) || ""] || ((grp.team && grp.team.abbreviation) || "");
      for (const st of (grp.statistics || [])) {
        const cat = String(st.name || "").toLowerCase();
        if (cat !== "receiving" && cat !== "passing" && cat !== "rushing") continue;
        const labels = (st.labels || []).map(x => String(x || "").toUpperCase());
        const iYds = labels.indexOf("YDS");
        const iRec = labels.indexOf("REC");
        const iTgts = labels.indexOf("TGTS");
        const iCar = labels.indexOf("CAR");
        const iCa = labels.indexOf("C/ATT");
        if (iYds < 0) continue;
        for (const a of (st.athletes || [])) {
          const name = (a.athlete && (a.athlete.displayName || a.athlete.shortName)) || "";
          const norm = normName(name);
          if (!norm) continue;
          const stats = a.stats || [];
          const yds = Number(stats[iYds]);
          out[cat][norm] = {
            team,
            yds: Number.isFinite(yds) ? yds : 0,
            rec: iRec >= 0 ? Number(stats[iRec]) : null,
            tgts: iTgts >= 0 ? Number(stats[iTgts]) : null,
            car: iCar >= 0 ? Number(stats[iCar]) : null,
            ca: iCa >= 0 ? String(stats[iCa] || "") : null
          };
        }
      }
    }
    return out;
  }

  function marketToCat(mkt) {
    const m = String(mkt || "").toUpperCase();
    if (m.includes("PASS")) return "passing";
    if (m.includes("RUSH")) return "rushing";
    return "receiving";
  }

  function watchNflYards(calls, onUpdate, opts) {
    const list = Array.isArray(calls) ? calls.filter(c => c && c.player && c.date) : [];
    const snapId = "nfl-" + (++_snapSeq);
    let stopped = false, timer = null;
    const doneEvents = new Set();
    const boxCache = {};
    const intervalMs = (opts && opts.intervalMs) || 45000;

    async function tick() {
      if (stopped) return;
      clearTimeout(timer);
      const dates = [...new Set(list.map(c => c.date))];
      const byDateTeam = {};
      await Promise.all(dates.map(async d => {
        try { byDateTeam[d] = await fetchNflDayScores(d); } catch (e) { byDateTeam[d] = {}; }
      }));

      const liveEvents = new Map();
      for (const c of list) {
        const g = (byDateTeam[c.date] || {})[c.team];
        if (g && g.id && g.state !== "pre" && !doneEvents.has(g.id)) liveEvents.set(g.id, g);
      }
      await Promise.all([...liveEvents.values()].map(async g => {
        try {
          boxCache[g.id] = await fetchNflGameYards(g.id);
          if (g.state === "post") doneEvents.add(g.id);
        } catch (e) {}
      }));
      if (stopped) return;

      const byKey = {};
      let won = 0, lost = 0, push = 0, active = 0, pre = 0, units = 0, anyLive = false;
      for (const c of list) {
        const g = (byDateTeam[c.date] || {})[c.team] || null;
        const state = g ? g.state : "pre";
        const cat = marketToCat(c.market);
        const box = (g && boxCache[g.id] && boxCache[g.id][cat]) ? boxCache[g.id][cat] : {};
        const p = box[normName(c.player)] || null;
        const actual = c.actual != null ? Number(c.actual) : (p ? p.yds : (state !== "pre" ? 0 : null));
        const line = Number(c.line);
        const side = String(c.side || "over").toLowerCase();
        let status = "pre", label = "Upcoming", clock = g ? g.detail : "", u = null, settled = false;

        if (c.result === "W" || c.result === "L" || c.result === "P" || c.result === "void") {
          settled = true;
          status = c.result === "W" ? "won" : c.result === "L" ? "lost" : c.result === "P" ? "push" : "void";
          label = c.result === "W" ? "Won" : c.result === "L" ? "Lost" : c.result === "P" ? "Push" : "Void";
          u = c.units != null ? Number(c.units) : (c.result === "W" ? winUnits(c.price) : c.result === "L" ? -1 : 0);
        } else if (state === "post") {
          settled = true;
          clock = "Final";
          if (actual === line) { status = "push"; label = "Push"; u = 0; }
          else if ((side === "over" && actual > line) || (side === "under" && actual < line)) {
            status = "won"; label = "Won"; u = winUnits(c.price);
          } else {
            status = "lost"; label = "Lost"; u = -1;
          }
        } else if (state === "in") {
          anyLive = true;
          const el = parseClockElapsed(clock, "nfl");
          if (side === "over") {
            if (actual > line) { status = "cashed"; label = "Cashed"; u = winUnits(c.price); settled = true; }
            else if (el != null && el >= 0.05 && actual >= line * el * 0.95) { status = "holding"; label = "On track"; }
            else if (el != null && el >= 0.55 && actual < line * el * 0.60) { status = "close"; label = "Trailing"; }
            else { status = "live"; label = "Live"; }
          } else {
            if (actual > line) { status = "busted"; label = "Missed"; u = -1; settled = true; }
            else if (actual >= line - 12 || (el != null && el >= 0.20 && actual >= line * 0.5 && actual > line * el * 1.25)) { status = "close"; label = "Watch"; }
            else { status = "holding"; label = "On track"; }
          }
        }

        if (status === "won" || status === "cashed") { won++; if (u != null) units += u; }
        else if (status === "lost" || status === "busted") { lost++; units += (u != null ? u : -1); }
        else if (status === "push") push++;
        else if (state === "in") active++;
        else pre++;

        const pct = actual != null && Number.isFinite(line) ? Math.min(100, Math.round((actual / Math.max(1, line)) * 100)) : 0;
        byKey[nflKey(c)] = {
          actual, rec: p ? p.rec : null, tgts: p ? p.tgts : null, car: p ? p.car : null, ca: p ? p.ca : null,
          gameState: state, clock: state === "post" ? "Final" : clock, status, label, pct, units: u, settled
        };
      }
      const summary = { won, lost, push, active, pre, total: list.length, units, anyLive, updatedAt: new Date() };
      summary._snapId = snapId;
      _snaps[snapId] = _lastSnap = { sport: "nfl", calls: list, byKey, summary };
      try { onUpdate({ byKey, summary }); } catch (e) {}
      if (anyLive) timer = setTimeout(() => { if (!document.hidden) tick(); }, intervalMs);
    }

    const onVis = () => { if (!stopped && !document.hidden) tick(); };
    document.addEventListener("visibilitychange", onVis);
    if (list.length) tick();
    return { stop() { stopped = true; clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); }, refresh: tick };
  }

  function watchNflRec(calls, onUpdate, opts) {
    return watchNflYards(calls, onUpdate, opts);
  }

  function nflRecMeter(c, lv, opts) {
    if (!lv) return "";
    if (lv.gameState === "pre") {
      return `<div class="lp-meter">` +
        `<div class="lp-meter-top"><span class="lp-stat">0 / ${esc(c.line)} yds</span><span class="lp-pill pre">Pre-kickoff</span></div>` +
        `<div class="lp-track"><div class="lp-fill pre" style="width:0%"></div></div>` +
        `<div class="lp-meter-bot"><span>${esc(lv.clock || "Kickoff pending")}</span><span>${c.side === "over" ? "Need > " + c.line : "Stay < " + c.line}</span></div>` +
      `</div>`;
    }
    const statTxt = `${lv.actual != null ? lv.actual : 0} / ${c.line} yds`;
    const subTxt = lv.rec != null ? ` · ${lv.rec} rec${lv.tgts != null ? " / " + lv.tgts + " tgt" : ""}`
      : lv.car != null ? ` · ${lv.car} car`
      : lv.ca ? ` · ${lv.ca}` : "";
    const hideUnits = !!(opts && opts.hideUnits);
    const uTxt = !hideUnits && lv.settled && lv.units != null ? ` (${fmtUnits(lv.units)})` : "";
    return `<div class="lp-meter">` +
      `<div class="lp-meter-top">` +
        `<span class="lp-stat">${esc(statTxt)}<span>${esc(subTxt)}</span></span>` +
        `<span class="lp-pill ${esc(lv.status)}">${esc(lv.label)}${esc(uTxt)}</span>` +
      `</div>` +
      `<div class="lp-track"><div class="lp-fill ${esc(lv.status)}" style="width:${lv.pct}%"></div></div>` +
      `<div class="lp-meter-bot"><span>${esc(lv.clock || "")}</span><span>${c.side === "over" ? "Need > " + c.line : "Stay < " + c.line}</span></div>` +
    `</div>`;
  }

  function nflRecInlineBadge(c, lv) {
    if (!lv || lv.gameState === "pre") return "";
    const statTxt = `${lv.actual != null ? lv.actual : 0} yds`;
    const clk = lv.gameState === "in" && lv.clock ? `<span class="lp-inline-clk">${esc(lv.clock)}</span>` : "";
    return `<span class="lp-inline"><span class="lp-inline-stat">${esc(statTxt)}</span><span class="lp-pill ${esc(lv.status)}">${esc(lv.label)}</span>${clk}</span>`;
  }

  function nflRecTallyBar(s, opts) {
    if (!s) return "";
    const always = !!(opts && opts.alwaysShow);
    if (!always && !s.anyLive && s.won === 0 && s.lost === 0 && s.push === 0) return "";
    const dark = opts && opts.dark ? " dark" : "";
    const hideUnits = !!(opts && opts.hideUnits);
    const parts = [];
    if (s.won || s.lost || s.push) {
      const uCls = hideUnits ? "" : (s.units > 0 ? "lp-tally-pos" : s.units < 0 ? "lp-tally-neg" : "");
      const uPart = hideUnits ? "" : ` (${fmtUnits(s.units)})`;
      parts.push(`<span class="${uCls}">${s.won}-${s.lost}${s.push ? "-" + s.push : ""}${uPart}</span>`);
    }
    if (s.active) parts.push(`${s.active} live`);
    if (s.pre) parts.push(`${s.pre} upcoming`);
    const tag = (opts && opts.label) || (s.anyLive ? "LIVE WR REC YARDS TRACKER" : (s.won || s.lost || s.push) ? "OFFICIAL WR REC YARDS CALLS" : "LIVE WR REC YARDS TRACKER");
    const right = s.anyLive ? `Auto-updates 45s · Updated ${esc(fmtClockTime(s.updatedAt))}`
      : (s.won || s.lost || s.push) ? `Updated ${esc(fmtClockTime(s.updatedAt))}`
      : "Auto-updates every 45s at kickoff";
    const shareBtns = `<span class="lp-share-btns" style="display:inline-flex;gap:6px;margin-left:10px;vertical-align:middle">` +
      `<button type="button" data-lp-share="x" data-lp-snap="${esc(s._snapId || "")}" data-lp-label="${esc(tag)}" data-lp-hideunits="${hideUnits ? "1" : "0"}" style="border:0;background:#1A2535;color:#F5F0E8;border-radius:7px;padding:3px 9px;font-size:.7rem;font-weight:800;cursor:pointer;font-family:inherit">Post on X</button>` +
      `<button type="button" data-lp-share="png" data-lp-snap="${esc(s._snapId || "")}" data-lp-label="${esc(tag)}" data-lp-hideunits="${hideUnits ? "1" : "0"}" style="border:1px solid #C9A84C;background:rgba(201,168,76,.14);color:#8A6816;border-radius:7px;padding:2px 8px;font-size:.7rem;font-weight:800;cursor:pointer;font-family:inherit">PNG</button>` +
    `</span>`;
    return `<div class="lp-bar${dark}">` +
      `<span class="lp-bar-left"><span class="lp-dot${s.anyLive ? "" : " done"}"></span><span>${esc(tag)}:</span> ${parts.join(" &middot; ")}</span>` +
      `<span class="lp-bar-right">${right}${shareBtns}</span>` +
    `</div>`;
  }

  /* ---------------- 1-CLICK FIRST LIGHT PNG + X SHARE ---------------- */

  function lpRoundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function lpWrapLines(ctx, text, maxW, maxLines) {
    const words = String(text || "").trim().split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = "";
    for (const w of words) {
      const next = cur ? cur + " " + w : w;
      if (ctx.measureText(next).width <= maxW || !cur) {
        cur = next;
      } else {
        lines.push(cur);
        cur = w;
        if (maxLines && lines.length >= maxLines - 1) break;
      }
    }
    if (cur) {
      if (maxLines && lines.length >= maxLines) lines[maxLines - 1] = cur;
      else lines.push(cur);
    }
    return maxLines ? lines.slice(0, maxLines) : lines;
  }

  function lpReadDomCards(btn) {
    const root = btn && btn.closest ? (btn.closest(".vl-body") || btn.closest("section")) : null;
    if (!root) return null;
    const els = Array.from(root.querySelectorAll(".vl-item"));
    if (!els.length) return null;
    return els.slice(0, 6).map(el => {
      const mkt = (el.querySelector(".vl-mkt") || {}).textContent || "";
      const badge = (el.querySelector(".vl-badge") || {}).textContent || "LEAN · NOT GRADED";
      const title = (el.querySelector(".vl-title") || {}).textContent || "";
      const sub = (el.querySelector(".vl-sub") || {}).textContent || "";
      const nums = Array.from(el.querySelectorAll(".vl-nums .vl-num b")).map(b => b.textContent.trim());
      const statEl = el.querySelector(".lp-stat");
      const statTxt = statEl ? statEl.textContent.trim() : "";
      const pillEl = el.querySelector(".lp-pill");
      const pillTxt = pillEl ? pillEl.textContent.trim().toUpperCase() : "";
      const pillCls = pillEl ? pillEl.className : "";
      let st = "live";
      if (/cashed|won/.test(pillCls)) st = "cashed";
      else if (/busted|lost/.test(pillCls)) st = "busted";
      else if (/close/.test(pillCls)) st = "close";
      else if (/holding/.test(pillCls)) st = "holding";
      else if (/pre/.test(pillCls)) st = "pre";
      const fillEl = el.querySelector(".lp-fill");
      const pct = fillEl && fillEl.style.width ? parseFloat(fillEl.style.width) || 0 : 0;
      const bots = Array.from(el.querySelectorAll(".lp-meter-bot span")).map(s => s.textContent.trim());
      const note = (el.querySelector(".vl-note") || {}).textContent || "";
      return {
        mkt: mkt.trim(),
        badge: badge.trim(),
        title: title.trim(),
        sub: sub.trim(),
        leo: nums[0] || "—",
        line: nums[1] || "—",
        gap: nums[2] || "—",
        statTxt,
        pillTxt,
        status: st,
        pct,
        clock: bots[0] || "",
        target: bots[1] || "",
        note: note.trim()
      };
    });
  }

  function drawGridLeansPng(cards, snap, opts) {
    const cols = cards.length <= 2 ? cards.length : 3;
    const rowsN = Math.ceil(cards.length / cols);
    const padX = 28, padTop = 26, headerH = 56, gap = 18;
    const cardW = cols === 3 ? 368 : 561;
    const cardH = 382;
    const footH = 44;
    const W = padX * 2 + cols * cardW + (cols - 1) * gap;
    const H = padTop + headerH + 18 + rowsN * cardH + (rowsN - 1) * gap + footH + 16;

    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");

    // Warm First Light parchment canvas
    ctx.fillStyle = "#F5F0E8";
    ctx.fillRect(0, 0, W, H);

    // Outer white rounded container
    lpRoundRect(ctx, 10, 10, W - 20, H - 20, 18);
    ctx.fillStyle = "#FDFBF7";
    ctx.fill();
    ctx.strokeStyle = "#E2D9CA";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Top tracker header bar (matches screenshot)
    const barX = padX, barY = padTop, barW = W - padX * 2;
    lpRoundRect(ctx, barX, barY, barW, headerH, 12);
    ctx.fillStyle = "#F3EEE4";
    ctx.fill();
    ctx.strokeStyle = "#DFD6C5";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const s = (snap && snap.summary) || {};
    const label = (opts && opts.label) || "LIVE LEANS TRACKER (NOT GRADED)";
    const recParts = [];
    if (s.won || s.lost || s.push) recParts.push(`${s.won}-${s.lost}${s.push ? "-" + s.push : ""}`);
    if (s.active) recParts.push(`${s.active} live`);
    if (s.pre) recParts.push(`${s.pre} upcoming`);
    const tallyTxt = recParts.join(" · ") || `${cards.length} leans`;

    // Live green dot
    ctx.beginPath();
    ctx.arc(barX + 22, barY + headerH / 2, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = s.anyLive ? "#2F6E4A" : "#8A6816";
    ctx.fill();

    ctx.fillStyle = "#1A2535";
    ctx.font = "800 16px system-ui, -apple-system, sans-serif";
    const leftPrefix = `${label.toUpperCase()}:  `;
    ctx.fillText(leftPrefix, barX + 38, barY + 34);
    const prefW = ctx.measureText(leftPrefix).width;
    ctx.fillStyle = "#141D29";
    ctx.font = "800 17px system-ui, -apple-system, sans-serif";
    ctx.fillText(tallyTxt, barX + 38 + prefW, barY + 34);

    // Matchup title on right of header bar
    const h1 = document.querySelector("h1");
    const pageTitle = (h1 ? h1.textContent : document.title).replace(/\s*\|.*$/, "").replace(/Prediction.*$/i, "").trim();
    ctx.textAlign = "right";
    ctx.fillStyle = "#5C6470";
    ctx.font = "700 15px system-ui, -apple-system, sans-serif";
    ctx.fillText(`${pageTitle}  ·  ndhorizon.com`, barX + barW - 18, barY + 34);
    ctx.textAlign = "left";

    // Draw each card matching the screenshot
    const gridY = barY + headerH + 18;
    const pillPalette = {
      cashed: { bg: "#DDF1E5", fg: "#235C3B", bar: "#2F6E4A" },
      holding: { bg: "#DDF1E5", fg: "#235C3B", bar: "#2F6E4A" },
      busted: { bg: "#F6DFDC", fg: "#9B2C24", bar: "#B83B32" },
      close: { bg: "#F6EBD0", fg: "#8A6414", bar: "#C99A2E" },
      pre: { bg: "#E7E1D6", fg: "#5C6470", bar: "#9CA3AF" },
      live: { bg: "#E7E1D6", fg: "#1A2535", bar: "#1A2535" }
    };

    cards.forEach((c, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = padX + col * (cardW + gap);
      const y = gridY + row * (cardH + gap);

      // Card container
      lpRoundRect(ctx, x, y, cardW, cardH, 16);
      ctx.fillStyle = "#EFEAE0";
      ctx.fill();
      ctx.strokeStyle = "#DCD3C3";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Top pills row
      ctx.font = "800 12px system-ui, -apple-system, sans-serif";
      const mktTxt = (c.mkt || "PROP").toUpperCase();
      const mktW = ctx.measureText(mktTxt).width + 20;
      lpRoundRect(ctx, x + 18, y + 18, mktW, 24, 12);
      ctx.fillStyle = "#E4DDD0";
      ctx.fill();
      ctx.fillStyle = "#1A2535";
      ctx.textAlign = "center";
      ctx.fillText(mktTxt, x + 18 + mktW / 2, y + 34);

      const bdgTxt = (c.badge || "LEAN · NOT GRADED").toUpperCase();
      const bdgW = ctx.measureText(bdgTxt).width + 20;
      lpRoundRect(ctx, x + cardW - 18 - bdgW, y + 18, bdgW, 24, 12);
      ctx.fillStyle = "#F5ECD4";
      ctx.fill();
      ctx.strokeStyle = "#D4B86A";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = "#8A6816";
      ctx.fillText(bdgTxt, x + cardW - 18 - bdgW / 2, y + 34);

      // Centered serif title + team subtitle
      ctx.fillStyle = "#141D29";
      ctx.font = "700 22px Georgia, 'EB Garamond', serif";
      const tLines = lpWrapLines(ctx, c.title, cardW - 36, 2);
      let cy = y + 72;
      tLines.forEach(ln => { ctx.fillText(ln, x + cardW / 2, cy); cy += 26; });

      ctx.fillStyle = "#6B7280";
      ctx.font = "600 14px system-ui, -apple-system, sans-serif";
      ctx.fillText(c.sub, x + cardW / 2, cy - 2);
      cy += 16;

      // White inner metrics box (LEO | LINE | GAP)
      const boxX = x + 18, boxW = cardW - 36, boxH = 74;
      lpRoundRect(ctx, boxX, cy, boxW, boxH, 12);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
      ctx.strokeStyle = "#E5DDD0";
      ctx.lineWidth = 1;
      ctx.stroke();

      const colW = boxW / 3;
      const metrics = [
        { k: "LEO", v: c.leo, color: "#141D29" },
        { k: "LINE", v: c.line, color: "#141D29" },
        { k: "GAP", v: c.gap, color: "#2F6E4A" }
      ];
      metrics.forEach((m, mi) => {
        const mx = boxX + colW * mi + colW / 2;
        ctx.fillStyle = "#78716C";
        ctx.font = "700 11px system-ui, -apple-system, sans-serif";
        ctx.fillText(m.k, mx, cy + 22);
        ctx.fillStyle = m.color;
        ctx.font = "800 17px system-ui, -apple-system, sans-serif";
        const vLines = lpWrapLines(ctx, m.v, colW - 10, 2);
        if (vLines.length === 1) {
          ctx.fillText(vLines[0], mx, cy + 50);
        } else {
          ctx.font = "800 15px system-ui, -apple-system, sans-serif";
          ctx.fillText(vLines[0], mx, cy + 43);
          ctx.fillText(vLines[1], mx, cy + 62);
        }
      });

      // Live meter block
      const mY = cy + boxH + 28;
      ctx.textAlign = "left";
      ctx.fillStyle = "#1A2535";
      ctx.font = "800 14px system-ui, -apple-system, sans-serif";
      ctx.fillText(c.statTxt || "Live", boxX, mY);

      const pal = pillPalette[c.status] || pillPalette.live;
      if (c.pillTxt) {
        ctx.font = "800 11px system-ui, -apple-system, sans-serif";
        const sw = Math.max(76, ctx.measureText(c.pillTxt).width + 18);
        lpRoundRect(ctx, boxX + boxW - sw, mY - 16, sw, 22, 11);
        ctx.fillStyle = pal.bg;
        ctx.fill();
        ctx.fillStyle = pal.fg;
        ctx.textAlign = "center";
        ctx.fillText(c.pillTxt, boxX + boxW - sw / 2, mY - 1);
        ctx.textAlign = "left";
      }

      // Progress bar
      const pbY = mY + 11;
      lpRoundRect(ctx, boxX, pbY, boxW, 8, 4);
      ctx.fillStyle = "#DDD5C6";
      ctx.fill();
      const fw = Math.max(8, Math.round(boxW * Math.min(100, c.pct || 0) / 100));
      lpRoundRect(ctx, boxX, pbY, fw, 8, 4);
      ctx.fillStyle = pal.bar;
      ctx.fill();

      // Clock & Target row
      ctx.fillStyle = "#6B7280";
      ctx.font = "600 12px system-ui, -apple-system, sans-serif";
      ctx.fillText(c.clock || "", boxX, pbY + 24);
      ctx.textAlign = "right";
      ctx.fillText(c.target || "", boxX + boxW, pbY + 24);

      // Bottom centered note
      ctx.textAlign = "center";
      ctx.fillStyle = "#5C6470";
      ctx.font = "500 13px system-ui, -apple-system, sans-serif";
      const nLines = lpWrapLines(ctx, c.note, cardW - 40, 2);
      let ny = y + cardH - 36;
      if (nLines.length === 1) ny = y + cardH - 24;
      nLines.forEach(ln => { ctx.fillText(ln, x + cardW / 2, ny); ny += 18; });
      ctx.textAlign = "left";
    });

    // Clean footer
    ctx.fillStyle = "#5C6470";
    ctx.font = "700 14px system-ui, -apple-system, sans-serif";
    ctx.fillText("Leo by New Dawn Horizon  ·  ndhorizon.com", padX, H - 24);
    ctx.textAlign = "right";
    ctx.fillText((opts && opts.hideUnits) ? "Leans (not graded in Leo's record)" : "Official calls graded in public", W - padX, H - 24);
    ctx.textAlign = "left";

    return cv.toDataURL("image/png");
  }

  function drawLivePropsPng(snap, opts, btn) {
    const domCards = lpReadDomCards(btn);
    if (domCards && domCards.length) return drawGridLeansPng(domCards, snap, opts);

    const W = 1080, H = 1080;
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");

    // First Light Navy background + gold top bar
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#1A2535");
    bg.addColorStop(1, "#121B28");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#C9A84C";
    ctx.fillRect(0, 0, W, 10);

    const h1 = document.querySelector("h1");
    const pageTitle = (h1 ? h1.textContent : document.title).replace(/\s*\|.*$/, "").trim();
    const label = (opts && opts.label) || "LIVE PROPS TRACKER";
    const hideUnits = !!(opts && opts.hideUnits);
    const s = snap.summary || {};

    // Eyebrow + Title
    ctx.fillStyle = "#E4C878";
    ctx.font = "800 22px system-ui, -apple-system, sans-serif";
    ctx.fillText(`@NDHORIZON  ·  ${label.toUpperCase()}`, 60, 74);

    ctx.fillStyle = "#F5F0E8";
    ctx.font = "700 46px Georgia, 'EB Garamond', serif";
    const titleShort = pageTitle.length > 36 ? pageTitle.slice(0, 35) + "…" : pageTitle;
    ctx.fillText(titleShort, 60, 134);

    // Record pill top-right
    const recParts = [];
    if (s.won || s.lost || s.push) recParts.push(`${s.won}-${s.lost}${s.push ? "-" + s.push : ""}`);
    if (s.active) recParts.push(`${s.active} LIVE`);
    if (!recParts.length) recParts.push(`${(snap.calls || []).length} PLAYS`);
    const recTxt = recParts.join(" · ");
    ctx.font = "800 26px system-ui, -apple-system, sans-serif";
    const pw = Math.max(180, ctx.measureText(recTxt).width + 44);
    lpRoundRect(ctx, W - 60 - pw, 48, pw, 54, 27);
    ctx.fillStyle = (s.won || 0) >= (s.lost || 0) ? "rgba(52,211,153,0.18)" : "rgba(248,113,113,0.18)";
    ctx.fill();
    ctx.strokeStyle = (s.won || 0) >= (s.lost || 0) ? "#34D399" : "#F87171";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = (s.won || 0) >= (s.lost || 0) ? "#6EE7B7" : "#FCA5A5";
    ctx.textAlign = "center";
    ctx.fillText(recTxt, W - 60 - pw / 2, 84);
    ctx.textAlign = "left";

    // Rows (up to 6)
    const calls = (snap.calls || []).slice(0, 6);
    const keyFn = snap.sport === "nba" ? nbaKey : nflKey;
    const startY = 178;
    const rowH = calls.length <= 4 ? 176 : calls.length === 5 ? 148 : 124;
    const gap = 14;

    calls.forEach((c, idx) => {
      const lv = (snap.byKey || {})[keyFn(c)] || {};
      const y = startY + idx * (rowH + gap);
      lpRoundRect(ctx, 60, y, W - 120, rowH, 18);
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fill();
      ctx.strokeStyle = "rgba(201,168,76,0.28)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const mk = snap.sport === "nba"
        ? (MKT_MAP[String(c.market || "").toLowerCase()] || String(c.market || "").toUpperCase())
        : "YDS";
      const sideStr = String(c.side || "").toLowerCase() === "under" ? "Under" : "Over";
      const playLine = `${c.player} ${sideStr} ${c.line} ${mk}`;

      ctx.fillStyle = "#F5F0E8";
      ctx.font = "800 30px system-ui, -apple-system, sans-serif";
      ctx.fillText(playLine, 88, y + 48);

      const statStr = lv.dnp ? "DNP" : `${lv.actual != null ? lv.actual : 0} / ${c.line} ${mk}` + (lv.minutes != null && !lv.dnp ? `  ·  ${lv.minutes} min` : "") + (lv.clock ? `  ·  ${lv.clock}` : "");
      ctx.fillStyle = "rgba(245,240,232,0.78)";
      ctx.font = "600 22px system-ui, -apple-system, sans-serif";
      ctx.fillText(statStr, 88, y + 84);

      const st = String(lv.status || "live");
      const stLbl = String(lv.label || "Live").toUpperCase();
      const colors = {
        cashed: { bg: "rgba(52,211,153,0.22)", bd: "#34D399", fg: "#6EE7B7" },
        won: { bg: "rgba(52,211,153,0.22)", bd: "#34D399", fg: "#6EE7B7" },
        busted: { bg: "rgba(248,113,113,0.22)", bd: "#F87171", fg: "#FCA5A5" },
        lost: { bg: "rgba(248,113,113,0.22)", bd: "#F87171", fg: "#FCA5A5" },
        close: { bg: "rgba(251,191,36,0.22)", bd: "#FBBF24", fg: "#FDE68A" },
        holding: { bg: "rgba(201,168,76,0.22)", bd: "#C9A84C", fg: "#E4C878" }
      }[st] || { bg: "rgba(148,163,184,0.22)", bd: "#94A3B8", fg: "#E2E8F0" };

      ctx.font = "800 20px system-ui, -apple-system, sans-serif";
      const sw = Math.max(122, ctx.measureText(stLbl).width + 34);
      lpRoundRect(ctx, W - 88 - sw, y + 22, sw, 40, 20);
      ctx.fillStyle = colors.bg;
      ctx.fill();
      ctx.strokeStyle = colors.bd;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = colors.fg;
      ctx.textAlign = "center";
      ctx.fillText(stLbl, W - 88 - sw / 2, y + 49);
      ctx.textAlign = "left";

      const barY = y + rowH - 28;
      const barW = W - 176;
      lpRoundRect(ctx, 88, barY, barW, 10, 5);
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fill();
      const fillW = Math.max(10, Math.round(barW * Math.min(100, lv.pct || 0) / 100));
      lpRoundRect(ctx, 88, barY, fillW, 10, 5);
      ctx.fillStyle = colors.bd;
      ctx.fill();
    });

    ctx.fillStyle = "rgba(245,240,232,0.58)";
    ctx.font = "600 22px system-ui, -apple-system, sans-serif";
    ctx.fillText("via Leo  ·  ndhorizon.com", 60, H - 38);
    ctx.textAlign = "right";
    ctx.fillText(hideUnits ? "Leans (not graded)" : "Graded in public", W - 60, H - 38);
    ctx.textAlign = "left";

    return cv.toDataURL("image/png");
  }

  function lpDataUrlToBlob(dataUrl) {
    const parts = dataUrl.split(",");
    const bin = atob(parts[1]);
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return new Blob([buf], { type: "image/png" });
  }

  function lpDownloadPng(dataUrl) {
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = "leo-live-leans.png";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  function lpCopyPng(dataUrl) {
    if (!navigator.clipboard || typeof navigator.clipboard.write !== "function" || typeof window.ClipboardItem !== "function") {
      return Promise.resolve(false);
    }
    try {
      return navigator.clipboard.write([new window.ClipboardItem({ "image/png": lpDataUrlToBlob(dataUrl) })])
        .then(() => true).catch(() => false);
    } catch (_) {
      return Promise.resolve(false);
    }
  }

  function lpTweetText(snap, opts) {
    // Headline (Lynold, 2026-12-16): "Leo's 5 leans in Nuggets at Trail Blazers, 2-1, 2 live (not graded):"
    // No dashes, no page title words; matchup pages say "Away vs Home", so it becomes "Away at Home".
    const h1 = document.querySelector("h1");
    const matchup = (h1 ? h1.textContent : document.title)
      .replace(/\s*\|.*$/, "")
      .replace(/\s*:.*$/, "")
      .replace(/\s*Prediction.*$/i, "")
      .split(/\s+vs\.?\s+|\s+at\s+/i)
      .map(t => { const w = t.trim().split(/\s+/); return /^blazers$/i.test(w[w.length - 1]) && w.length > 1 ? w.slice(-2).join(" ") : w[w.length - 1]; })
      .join(" at ")
      .replace(/[\u2012-\u2015]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const s = snap.summary || {};
    const rec = (s.won || s.lost || s.push) ? `${s.won}-${s.lost}${s.push ? "-" + s.push : ""}` : "";
    const liveStr = s.active ? `${s.active} live` : "";
    const hideUnits = !!(opts && opts.hideUnits);
    const n = (snap.calls || []).length;
    const noun = hideUnits ? (n === 1 ? "lean" : "leans") : (n === 1 ? "call" : "calls");
    const tail = [rec, liveStr].filter(Boolean).join(", ");
    const head = `Leo's ${n} ${noun} in ${matchup}${tail ? ", " + tail : ""}${hideUnits ? " (not graded)" : ""}:`;
    const keyFn = snap.sport === "nba" ? nbaKey : nflKey;
    const rows = (snap.calls || []).slice(0, 5).map(c => {
      const lv = (snap.byKey || {})[keyFn(c)] || {};
      const mk = snap.sport === "nba" ? (MKT_MAP[String(c.market || "").toLowerCase()] || String(c.market || "").toUpperCase()) : "yds";
      const sideStr = String(c.side || "").toLowerCase() === "under" ? "Under" : "Over";
      const icon = (lv.status === "cashed" || lv.status === "won") ? "✅" : (lv.status === "busted" || lv.status === "lost") ? "❌" : "⏳";
      const fullName = String(c.player || "").trim();
      return `${icon} ${fullName} ${sideStr} ${c.line} ${mk}: ${lv.dnp ? "DNP" : (lv.actual != null ? lv.actual : 0)}`;
    });
    return [head, "", ...rows].join("\n");
  }

  // Share modal variants for the live tracker (Lynold, 2026-12-16: same "Share Card to X" modal as the game cards).
  function lpMatchupPath() {
    const can = document.querySelector('link[rel="canonical"]');
    let p = window.location.pathname;
    try { if (can && can.href) p = new URL(can.href).pathname; } catch (_) {}
    return p;
  }
  function lpReplyText(snap, opts) {
    const sp = snap.sport === "nfl" ? "NFL" : "NBA";
    const link = "ndhorizon.com" + lpMatchupPath() + "?c=2&src=x-tracker#signup";
    const noun = (opts && opts.hideUnits) ? "leans" : "calls";
    return "Track Leo's " + noun + " live and get the free " + sp + " card by email before lines move:\n" + link;
  }
  function lpXLen(t) {
    try { if (window.LeoCardShare && window.LeoCardShare.xLen) return window.LeoCardShare.xLen(t); } catch (_) {}
    return Array.from(String(t || "")).reduce((n, ch) => n + (ch.codePointAt(0) > 0x2000 ? 2 : 1), 0);
  }
  function lpTweetVariants(snap, opts) {
    const clean = lpTweetText(snap, opts);
    const lines = clean.split("\n");
    const head = lines[0];
    const rows = lines.slice(2);
    const noun = (opts && opts.hideUnits) ? "lean" : "call";
    function fit(top, bottom) {
      let r = rows.slice();
      let out = [top, "", ...r, "", bottom].join("\n");
      while (lpXLen(out) > 280 && r.length > 1) {
        r = r.slice(0, -1);
        const more = rows.length - r.length;
        out = [top, "", ...r, "+" + more + " more on the card", "", bottom].join("\n");
      }
      return out;
    }
    return {
      timeline: fit("\uD83D\uDD25 " + head, "Reply #InLeoWeTrust or #FadeLeo \uD83D\uDC47 Live tracker in reply"),
      debate: fit(head.replace(/:$/, "") + ". Which " + noun + " misses?", "Drop your take below \uD83D\uDC47 Live tracker in reply"),
      clean: fit(head, "Live tracker in reply \uD83D\uDC47")
    };
  }

  function openLpDesktopShareModal(dataUrl, text) {
    const old = document.getElementById("lp-share-modal");
    if (old) old.remove();
    const wrap = document.createElement("div");
    wrap.id = "lp-share-modal";
    wrap.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,.74);display:flex;align-items:center;justify-content:center;padding:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";
    wrap.innerHTML =
      `<div style="background:#FDFBF7;border:1px solid #DFD6C5;border-top:4px solid #C9A84C;border-radius:16px;max-width:760px;width:100%;max-height:92vh;overflow:auto;padding:18px 20px;box-shadow:0 24px 60px rgba(0,0,0,.35)">` +
        `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">` +
          `<div style="font-weight:800;font-size:1rem;color:#1A2535">Share Live Leans Card on X</div>` +
          `<button type="button" id="lp-sm-close" style="border:1px solid #DCD3C3;background:#F3EEE4;color:#1A2535;border-radius:8px;padding:4px 10px;font-weight:800;cursor:pointer">Close &times;</button>` +
        `</div>` +
        `<div id="lp-sm-status" style="margin-bottom:10px;padding:8px 12px;border-radius:9px;background:#DDF1E5;border:1px solid #A7D7BA;color:#235C3B;font-size:.82rem;font-weight:700">Copying card image to clipboard&hellip;</div>` +
        `<div style="background:#F5F0E8;border:1px solid #E2D9CA;border-radius:12px;padding:8px;text-align:center;margin-bottom:12px">` +
          `<img src="${dataUrl}" alt="Leo Live Leans card" style="max-width:100%;max-height:54vh;height:auto;border-radius:8px;display:block;margin:0 auto">` +
        `</div>` +
        `<div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end">` +
          `<button type="button" id="lp-sm-copy" style="border:1px solid #1A2535;background:#fff;color:#1A2535;border-radius:9px;padding:9px 14px;font-size:.84rem;font-weight:800;cursor:pointer">Copy Image Again</button>` +
          `<button type="button" id="lp-sm-dl" style="border:1px solid #C9A84C;background:rgba(201,168,76,.16);color:#8A6816;border-radius:9px;padding:9px 14px;font-size:.84rem;font-weight:800;cursor:pointer">Download PNG</button>` +
          `<a id="lp-sm-x" href="https://x.com/intent/post?text=${encodeURIComponent(text)}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;border:0;background:#1A2535;color:#F5F0E8;border-radius:9px;padding:9px 16px;font-size:.84rem;font-weight:800;text-decoration:none">Open X (then press Ctrl/Cmd+V) &rarr;</a>` +
        `</div>` +
      `</div>`;
    document.body.appendChild(wrap);
    const st = wrap.querySelector("#lp-sm-status");
    const runCopy = () => lpCopyPng(dataUrl).then(ok => {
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
    wrap.addEventListener("click", e => { if (e.target === wrap) wrap.remove(); });
    wrap.querySelector("#lp-sm-close").addEventListener("click", () => wrap.remove());
    wrap.querySelector("#lp-sm-copy").addEventListener("click", runCopy);
    wrap.querySelector("#lp-sm-dl").addEventListener("click", () => lpDownloadPng(dataUrl));
  }

  document.addEventListener("click", function (ev) {
    const btn = ev.target && ev.target.closest ? ev.target.closest("[data-lp-share]") : null;
    if (!btn) return;
    const snapId = btn.getAttribute("data-lp-snap") || "";
    const snap = (snapId && _snaps[snapId]) || _lastSnap;
    if (!snap) return;
    const mode = btn.getAttribute("data-lp-share");
    const opts = {
      label: btn.getAttribute("data-lp-label") || "LIVE PROPS TRACKER",
      hideUnits: btn.getAttribute("data-lp-hideunits") === "1"
    };
    const dataUrl = drawLivePropsPng(snap, opts, btn);
    if (mode === "png") {
      lpDownloadPng(dataUrl);
      return;
    }
    const text = lpTweetText(snap, opts);
    const blob = lpDataUrlToBlob(dataUrl);

    // Same "Share Card to X" modal as the game cards: preview, Hook / Debate / Clean, Post to X, copy first reply.
    if (window.LeoCardShare && typeof window.LeoCardShare.openModal === "function") {
      const variants = lpTweetVariants(snap, opts);
      const replyText = lpReplyText(snap, opts);
      window.LeoCardShare.openModal({
        filename: "leo-live-" + (opts.hideUnits ? "leans" : "props") + ".png",
        tweetText: variants.timeline,
        tweetVariants: variants,
        replyUrl: "https://" + replyText.split("\n").pop(),
        replyText: replyText,
        renderBlob: () => Promise.resolve(blob),
        title: "Share Card to X",
        subtitle: "Live tracker card + timeline-ready post text (switch style in 1 tap)."
      });
      return;
    }
    const file = typeof File === "function" ? new File([blob], "leo-live-leans.png", { type: "image/png" }) : null;

    // On iPhone/Android: native Share Sheet attaches the actual PNG file straight into the X app
    if (file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], text }).catch(() => {});
      return;
    }

    // On Desktop: show the actual card preview modal + auto-copy image to clipboard + Open X button
    openLpDesktopShareModal(dataUrl, text);
  });

  window.LeoLiveProps = {
    parseClockElapsed,
    nbaKey, nflKey, watchNba, nbaCardMeter, nbaInlineBadge, nbaTallyBar,
    watchNflTds, nflTdBadge, nflTdMeter, nflTallyBar,
    watchNflRec, watchNflYards, nflRecMeter, nflRecInlineBadge, nflRecTallyBar,
    drawLivePropsPng
  };
})();
