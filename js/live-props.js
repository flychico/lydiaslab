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
    return dt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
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
    const parts = [];
    if (s.won || s.lost || s.push) {
      const uCls = hideUnits ? "" : (s.units > 0 ? "lp-tally-pos" : s.units < 0 ? "lp-tally-neg" : "");
      const uPart = hideUnits ? "" : ` (${fmtUnits(s.units)})`;
      parts.push(`<span class="${uCls}">${s.won}-${s.lost}${s.push ? "-" + s.push : ""}${uPart}</span>`);
    }
    if (s.active) parts.push(`${s.active} live`);
    if (s.pre) parts.push(`${s.pre} upcoming`);
    if (s.void) parts.push(`${s.void} void`);
    const tag = (opts && opts.label) || (s.anyLive ? "LIVE PROP TRACKER" : (s.won || s.lost || s.push) ? "TONIGHT'S PROP CALLS" : "LIVE PROP TRACKER");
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
    const tag = (opts && opts.label) || (s.anyLive ? "LIVE TD TRACKER" : (s.scored || s.missed) ? "OFFICIAL TD CALLS" : "LIVE TD TRACKER");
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

  function drawLivePropsPng(snap, opts) {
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

      // Status pill on right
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

      // Progress bar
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

    // Footer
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
    const h1 = document.querySelector("h1");
    const title = (h1 ? h1.textContent : document.title).replace(/\s*\|.*$/, "").trim();
    const s = snap.summary || {};
    const rec = (s.won || s.lost || s.push) ? `${s.won}-${s.lost}${s.push ? "-" + s.push : ""}` : "";
    const liveStr = s.active ? ` · ${s.active} live` : "";
    const hideUnits = !!(opts && opts.hideUnits);
    const head = `${title} — ${hideUnits ? "Live Leans" : "Live Props"}${rec ? ` (${rec}${liveStr})` : ""}:`;
    const keyFn = snap.sport === "nba" ? nbaKey : nflKey;
    const rows = (snap.calls || []).slice(0, 5).map(c => {
      const lv = (snap.byKey || {})[keyFn(c)] || {};
      const mk = snap.sport === "nba" ? (MKT_MAP[String(c.market || "").toLowerCase()] || String(c.market || "").toUpperCase()) : "yds";
      const sideStr = String(c.side || "").toLowerCase() === "under" ? "Under" : "Over";
      const icon = (lv.status === "cashed" || lv.status === "won") ? "✅" : (lv.status === "busted" || lv.status === "lost") ? "❌" : "⏳";
      return `${icon} ${c.player} ${sideStr} ${c.line} ${mk} (${lv.actual != null ? lv.actual : 0} ${mk})`;
    });
    return [head, "", ...rows].join("\n");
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
    const dataUrl = drawLivePropsPng(snap, opts);
    if (mode === "png") {
      lpDownloadPng(dataUrl);
      return;
    }
    const copyP = lpCopyPng(dataUrl);
    const text = lpTweetText(snap, opts);
    window.open("https://x.com/intent/post?text=" + encodeURIComponent(text) + "&url=" + encodeURIComponent(location.href), "_blank", "noopener");
    copyP.then(copied => {
      if (!copied) lpDownloadPng(dataUrl);
      const old = btn.dataset.origLabel || btn.textContent;
      btn.dataset.origLabel = old;
      btn.textContent = copied ? "Copied — Ctrl/Cmd+V in X" : "PNG saved";
      clearTimeout(btn._t);
      btn._t = setTimeout(() => { btn.textContent = old; }, 4000);
    });
  });

  window.LeoLiveProps = {
    parseClockElapsed,
    nbaKey, nflKey, watchNba, nbaCardMeter, nbaInlineBadge, nbaTallyBar,
    watchNflTds, nflTdBadge, nflTdMeter, nflTallyBar,
    watchNflRec, watchNflYards, nflRecMeter, nflRecInlineBadge, nflRecTallyBar,
    drawLivePropsPng
  };
})();
