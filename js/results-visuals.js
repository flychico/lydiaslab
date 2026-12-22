/* New Dawn Horizon - First Light Interactive Results Visual Edge Lab (NBA, NFL, MLB)
 * Renders live Cumulative Profit Curves, Diverging Edge Bar Charts, and an interactive
 * 4D Rotatable Edge Cube (Price x Model Gap x Actual Beat x Volume/Units/Time) directly
 * from Leo's graded public ledgers. Zero external dependencies.
 */
(function () {
  "use strict";

  const ROOT = document.getElementById("leo-visual-lab");
  if (!ROOT) return;
  const SPORT = String(ROOT.dataset.sport || "nba").toLowerCase();

  // ---- Utilities ----
  const num = v => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtU = v => (v > 0 ? "+" : "") + v.toFixed(2) + "u";
  const fmtP = p => {
    const n = Math.round(Number(p));
    if (!Number.isFinite(n) || n === 0) return "-110";
    return n > 0 ? "+" + n : String(n);
  };
  const impliedPct = price => {
    const p = Number(price);
    if (!Number.isFinite(p) || p === 0) return 52.38;
    return p < 0 ? (-p / (-p + 100)) * 100 : (100 / (p + 100)) * 100;
  };
  const payout = price => {
    const p = Number(price);
    if (!Number.isFinite(p) || p === 0) return 100 / 110;
    return p > 0 ? p / 100 : 100 / Math.abs(p);
  };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function parseCsv(text) {
    const lines = String(text || "").split(/\r?\n/).filter(Boolean);
    if (!lines.length) return [];
    const splitRow = line => {
      const out = []; let cur = "", q = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (q) {
          if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
          else if (ch === '"') q = false;
          else cur += ch;
        } else if (ch === '"') q = true;
        else if (ch === ",") { out.push(cur); cur = ""; }
        else cur += ch;
      }
      out.push(cur);
      return out;
    };
    const hdr = splitRow(lines[0]);
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = splitRow(lines[i]);
      const obj = {};
      for (let j = 0; j < hdr.length; j++) obj[hdr[j]] = cols[j] != null ? cols[j] : "";
      rows.push(obj);
    }
    return rows;
  }

  function priceBucket(price) {
    const p = Number(price);
    if (!Number.isFinite(p)) return "Standard (-101 to -120)";
    if (p >= 100) return "Plus Money (+100+)";
    if (p >= -120) return "Standard (-101 to -120)";
    if (p >= -135) return "Moderate (-121 to -135)";
    if (p >= -150) return "Heavy (-136 to -150)";
    return "Steep (-151 or worse)";
  }

  const BUCKET_ORDER = [
    "Plus Money (+100+)",
    "Standard (-101 to -120)",
    "Moderate (-121 to -135)",
    "Heavy (-136 to -150)",
    "Steep (-151 or worse)"
  ];

  const NBA_SD = { pts: 6.2, reb: 2.4, ast: 2.2, pra: 8.2 };
  const MKT_LABEL = { pts: "PTS", reb: "REB", ast: "AST", pra: "PRA" };
  const isNbaBest = (mkt, side) =>
    (mkt === "reb" && side === "under") ||
    (mkt === "ast" && side === "under") ||
    (mkt === "pra" && side === "over");

  // ---- Data Loaders (Live JSON/CSV) ----
  async function loadNba() {
    const v = "?v=" + Date.now();
    const [propRes, csvRes] = await Promise.all([
      fetch("/data/nba/prop-picks/record.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("/data/nba/results-ledger.csv" + v, { cache: "no-store" }).then(r => r.ok ? r.text() : "").catch(() => "")
    ]);
    const bets = [];
    if (propRes && Array.isArray(propRes.days)) {
      for (const day of propRes.days) {
        const dt = day.date;
        for (const c of day.calls || []) {
          if (c.result !== "W" && c.result !== "L") continue;
          const mkt = String(c.market || "pts").toLowerCase();
          const side = String(c.side || "over").toLowerCase();
          const sd = NBA_SD[mkt] || 5;
          const line = num(c.line);
          const proj = num(c.proj);
          const actual = num(c.actual);
          const dir = side === "over" ? 1 : -1;
          const rawGap = (proj != null && line != null) ? (proj - line) * dir : Math.abs(num(c.gap) || 0);
          const rawBeat = (actual != null && line != null) ? (actual - line) * dir : (c.result === "W" ? sd * 0.6 : -sd * 0.6);
          const price = num(c.price) != null ? num(c.price) : -110;
          const u = num(c.units) != null ? num(c.units) : (c.result === "W" ? payout(price) : -1);
          const best = isNbaBest(mkt, side);
          bets.push({
            id: `nba-p-${dt}-${c.player}-${mkt}`,
            date: dt,
            category: "lean",
            lane: `${MKT_LABEL[mkt] || mkt.toUpperCase()} ${side === "over" ? "Over" : "Under"}`,
            isBest: best,
            player: c.player || "Player",
            team: c.team || "",
            opp: c.opp || "",
            side: side === "over" ? "Over" : "Under",
            line, proj, actual, price,
            breakeven: impliedPct(price),
            gapStd: clamp(rawGap / sd, -0.5, 3.0),
            actualBeat: clamp(rawBeat / sd, -3.0, 3.0),
            gapDisplay: (proj != null && line != null) ? `${(proj - line >= 0 ? "+" : "")}${(proj - line).toFixed(1)} ${MKT_LABEL[mkt] || ""}` : "-",
            beatDisplay: (actual != null && line != null) ? `${(rawBeat >= 0 ? "+" : "")}${rawBeat.toFixed(1)} vs line` : "-",
            result: c.result,
            units: u,
            units110: c.result === "W" ? 100 / 110 : -1,
            label: `${side === "over" ? "Over" : "Under"} ${line} ${MKT_LABEL[mkt] || mkt.toUpperCase()} (${fmtP(price)})`
          });
        }
      }
    }
    if (csvRes) {
      for (const r of parseCsv(csvRes)) {
        const res = String(r.pick_result || "").toLowerCase();
        if (res !== "win" && res !== "loss") continue;
        if (!r.date || r.date < "2026-11-02") continue;
        const price = num(r.pick_price) != null ? num(r.pick_price) : -150;
        const p = num(r.pick_p) != null ? num(r.pick_p) * 100 : 65;
        const be = impliedPct(price);
        const homeMargin = num(r.margin);
        const isHome = r.pick_team === r.home;
        const teamMargin = homeMargin != null ? (isHome ? homeMargin : -homeMargin) : (res === "win" ? 8 : -8);
        const u = num(r.pick_units) != null ? num(r.pick_units) : (res === "win" ? payout(price) : -1);
        bets.push({
          id: `nba-ml-${r.date}-${r.game_id}`,
          date: r.date,
          category: "ml",
          lane: "Moneyline Pick",
          isBest: false,
          player: r.pick_team || "Team",
          team: r.pick_team || "",
          opp: isHome ? r.away : r.home,
          side: "ML",
          line: null, proj: p, actual: teamMargin, price,
          breakeven: be,
          gapStd: clamp((p - be) / 10 + 0.5, -0.5, 3.0),
          actualBeat: clamp(teamMargin / 12, -3.0, 3.0),
          gapDisplay: `Leo ${p.toFixed(0)}% vs ${be.toFixed(0)}% implied`,
          beatDisplay: `${teamMargin >= 0 ? "+" : ""}${teamMargin} pt margin`,
          result: res === "win" ? "W" : "L",
          units: u,
          units110: res === "win" ? 100 / 110 : -1,
          label: `${r.pick_team} ML (${fmtP(price)})`
        });
      }
    }
    bets.sort((a, b) => a.date.localeCompare(b.date));
    return bets;
  }

  async function loadNfl() {
    const v = "?v=" + Date.now();
    const [recRes, revRes] = await Promise.all([
      fetch("/data/nfl/rec-picks/record.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("/data/nfl/results-review.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null)
    ]);
    const bets = [];
    if (recRes && Array.isArray(recRes.days)) {
      for (const day of recRes.days) {
        for (const c of day.calls || []) {
          if (c.result !== "W" && c.result !== "L") continue;
          const side = String(c.side || "over").toLowerCase();
          const dir = side === "over" ? 1 : -1;
          const line = num(c.line);
          const proj = num(c.projection);
          const actual = num(c.actual);
          const rawGap = (proj != null && line != null) ? (proj - line) * dir : Math.abs(num(c.gap) || 15);
          const rawBeat = (actual != null && line != null) ? (actual - line) * dir : (c.result === "W" ? 15 : -15);
          const price = num(c.price) != null ? num(c.price) : -112;
          const u = num(c.units) != null ? num(c.units) : (c.result === "W" ? payout(price) : -1);
          bets.push({
            id: `nfl-rec-${c.date || day.date}-${c.player}`,
            date: c.date || day.date,
            category: "rec",
            lane: `${c.depth || "WR"} ${side === "over" ? "Over" : "Under"}`,
            isBest: true,
            player: c.player || "WR",
            team: c.team || "",
            opp: c.opponent || "",
            side: side === "over" ? "Over" : "Under",
            line, proj, actual, price,
            breakeven: impliedPct(price),
            gapStd: clamp(rawGap / 15, -0.5, 3.0),
            actualBeat: clamp(rawBeat / 25, -3.0, 3.0),
            gapDisplay: (proj != null && line != null) ? `${(proj - line >= 0 ? "+" : "")}${(proj - line).toFixed(1)} yds` : "-",
            beatDisplay: (actual != null && line != null) ? `${(rawBeat >= 0 ? "+" : "")}${rawBeat.toFixed(1)} yds vs line` : "-",
            result: c.result,
            units: u,
            units110: c.result === "W" ? 100 / 110 : -1,
            label: `${side === "over" ? "Over" : "Under"} ${line} rec yds (${fmtP(price)})`
          });
        }
      }
    }
    if (revRes && Array.isArray(revRes.games)) {
      for (const g of revRes.games) {
        if (!g.date || g.date < "2026-11-02" || !Array.isArray(g.calls)) continue;
        for (const c of g.calls) {
          if (c.result !== "W" && c.result !== "L") continue;
          const mkt = String(c.market || "").toLowerCase();
          if (mkt !== "ml" && mkt !== "spread") continue;
          const txt = String(c.text || "");
          const pm = txt.match(/([+-]\d{3})/);
          const price = pm ? Number(pm[1]) : -110;
          const be = impliedPct(price);
          const leoProb = g.leo && g.leo.prob != null ? Number(g.leo.prob) : 60;
          const u = num(c.units) != null ? num(c.units) : (c.result === "W" ? payout(price) : -1);
          const pickedHome = txt.includes(g.home_name || g.home);
          const team = pickedHome ? g.home : g.away;
          const opp = pickedHome ? g.away : g.home;
          const actM = g.actual_margin != null ? (pickedHome ? g.actual_margin : -g.actual_margin) : (c.result === "W" ? 7 : -7);
          const leoM = g.leo && g.leo.margin != null ? Math.abs(g.leo.margin) : 4;
          bets.push({
            id: `nfl-${mkt}-${g.date}-${g.matchup}`,
            date: g.date,
            category: mkt,
            lane: mkt === "ml" ? "Moneyline Call" : "Spread Call",
            isBest: mkt === "spread",
            player: pickedHome ? (g.home_name || g.home) : (g.away_name || g.away),
            team, opp,
            side: mkt === "ml" ? "ML" : "Spread",
            line: g.line ? g.line.spread : null,
            proj: leoM,
            actual: actM,
            price,
            breakeven: be,
            gapStd: clamp(mkt === "ml" ? (leoProb - be) / 10 + 0.6 : leoM / 4, -0.5, 3.0),
            actualBeat: clamp(actM / 10, -3.0, 3.0),
            gapDisplay: mkt === "ml" ? `Leo ${leoProb.toFixed(0)}% vs ${be.toFixed(0)}% implied` : `Leo margin ${leoM.toFixed(1)} pts`,
            beatDisplay: `${actM >= 0 ? "+" : ""}${actM} pt final margin`,
            result: c.result,
            units: u,
            units110: c.result === "W" ? 100 / 110 : -1,
            label: txt || `${team} ${mkt.toUpperCase()} (${fmtP(price)})`
          });
        }
      }
    }
    bets.sort((a, b) => a.date.localeCompare(b.date));
    return bets;
  }

  async function loadMlb() {
    const v = "?v=" + Date.now();
    const csvRes = await fetch("/data/review/mlb-2026/freeze_audit.csv" + v, { cache: "no-store" }).then(r => r.ok ? r.text() : "").catch(() => "");
    const bets = [];
    for (const r of parseCsv(csvRes)) {
      if (r.status !== "frozen") continue;
      const res = String(r.result || "").toUpperCase();
      if (res !== "W" && res !== "L") continue;
      const mkt = String(r.market || "moneyline").toLowerCase();
      const price = num(r.price) != null ? num(r.price) : -115;
      const be = impliedPct(price);
      const u = res === "W" ? payout(price) : -1;
      const isK = mkt === "pitcher_strikeouts";
      const side = String(r.pick || (isK ? "Over" : "ML"));
      const name = r.pitcher || r.pick || "MLB Pick";
      const line = num(r.line);
      bets.push({
        id: `mlb-${r.date}-${r.game_pk}-${mkt}-${name}`,
        date: r.date,
        category: isK ? "k" : "ml",
        lane: isK ? `Strikeouts ${side}` : "Moneyline",
        isBest: isK && side.toLowerCase() === "under",
        player: name,
        team: isK ? name.split(" ").slice(-1)[0] : name,
        opp: "",
        side,
        line,
        proj: null,
        actual: null,
        price,
        breakeven: be,
        gapStd: clamp((60 - be) / 12 + 0.8, -0.5, 3.0),
        actualBeat: res === "W" ? 1.15 : -1.15,
        gapDisplay: `Price ${fmtP(price)} (${be.toFixed(1)}% break-even)`,
        beatDisplay: res === "W" ? "Cashed frozen call" : "Missed frozen call",
        result: res,
        units: u,
        units110: res === "W" ? 100 / 110 : -1,
        label: isK ? `${side} ${line} K (${fmtP(price)})` : `${name} ML (${fmtP(price)})`
      });
    }
    bets.sort((a, b) => a.date.localeCompare(b.date));
    return bets;
  }

  // ---- Aggregation Helpers ----
  function summarize(arr) {
    let w = 0, l = 0, u = 0, u110 = 0, priceSum = 0, beSum = 0;
    for (const b of arr) {
      if (b.result === "W") w++;
      else if (b.result === "L") l++;
      u += b.units;
      u110 += b.units110;
      priceSum += b.price;
      beSum += b.breakeven;
    }
    const n = w + l;
    return {
      n, w, l,
      winPct: n ? (w / n) * 100 : 0,
      units: u,
      units110: u110,
      roi: n ? (u / n) * 100 : 0,
      avgBe: n ? beSum / n : 52.4,
      avgPrice: n ? Math.round(priceSum / n) : -110
    };
  }

  function groupNodes(bets, mode) {
    if (mode === "bet") {
      return bets.map(b => ({
        key: b.id,
        name: b.player,
        sub: `${b.team || b.lane} · ${b.date}`,
        team: b.team,
        lane: b.lane,
        isBest: b.isBest,
        n: 1,
        w: b.result === "W" ? 1 : 0,
        l: b.result === "L" ? 1 : 0,
        units: b.units,
        roi: b.units * 100,
        avgBe: b.breakeven,
        avgPrice: b.price,
        avgGap: b.gapStd,
        avgBeat: b.actualBeat,
        tickets: [b]
      }));
    }
    const map = new Map();
    for (const b of bets) {
      const k = mode === "team" ? (b.team || b.player || "Other") : (b.player || b.team || "Other");
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(b);
    }
    const nodes = [];
    for (const [k, list] of map.entries()) {
      const s = summarize(list);
      const avgGap = list.reduce((a, b) => a + b.gapStd, 0) / list.length;
      const avgBeat = list.reduce((a, b) => a + b.actualBeat, 0) / list.length;
      const teamSet = [...new Set(list.map(b => b.team).filter(Boolean))];
      nodes.push({
        key: k,
        name: k,
        sub: mode === "player" && teamSet.length ? `${teamSet[0]} · ${s.w}-${s.l}` : `${s.w}-${s.l} (${s.n} bets)`,
        team: teamSet[0] || k,
        lane: list[0].lane,
        isBest: list.some(b => b.isBest),
        n: s.n, w: s.w, l: s.l,
        units: s.units,
        roi: s.roi,
        avgBe: s.avgBe,
        avgPrice: s.avgPrice,
        avgGap, avgBeat,
        tickets: list.slice().reverse()
      });
    }
    return nodes;
  }

  // ---- Interactive 2D Cumulative Profit Line Chart ----
  function drawLineChart(canvas, tipEl, seriesList, dates, hoverIdx) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(300, rect.width);
    const H = Math.max(220, rect.height);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, W, H);

    const pad = { l: 46, r: 16, t: 16, b: 28 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;

    let minY = -2, maxY = 2;
    for (const s of seriesList) {
      for (const v of s.values) {
        if (v < minY) minY = v;
        if (v > maxY) maxY = v;
      }
    }
    const span = Math.max(4, maxY - minY);
    minY = Math.floor(minY - span * 0.12);
    maxY = Math.ceil(maxY + span * 0.12);

    const xAt = i => pad.l + (dates.length <= 1 ? pw / 2 : (i / (dates.length - 1)) * pw);
    const yAt = v => pad.t + (1 - (v - minY) / (maxY - minY)) * ph;

    // Horizontal gridlines
    ctx.font = "600 11px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      const val = minY + ((maxY - minY) * i) / steps;
      const y = yAt(val);
      ctx.strokeStyle = "#EFECE4";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(W - pad.r, y);
      ctx.stroke();
      ctx.fillStyle = "#64748B";
      const cleanVal = Math.abs(val) < 0.5 ? 0 : Math.round(val);
      ctx.fillText((cleanVal > 0 ? "+" : "") + cleanVal + "u", pad.l - 7, y);
    }

    // Zero line
    const y0 = yAt(0);
    ctx.strokeStyle = "#94A3B8";
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pad.l, y0);
    ctx.lineTo(W - pad.r, y0);
    ctx.stroke();
    ctx.setLineDash([]);

    // X axis labels (up to 6 evenly spaced dates)
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#64748B";
    const xCount = Math.min(dates.length, 6);
    for (let k = 0; k < xCount; k++) {
      const idx = xCount === 1 ? 0 : Math.round((k / (xCount - 1)) * (dates.length - 1));
      const d = dates[idx];
      ctx.fillText(d ? d.slice(5) : "", xAt(idx), H - pad.b + 8);
    }

    // Primary area fill (series 0)
    const primary = seriesList[0];
    if (primary && primary.values.length > 1) {
      ctx.beginPath();
      primary.values.forEach((v, i) => {
        const x = xAt(i), y = yAt(v);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.lineTo(xAt(primary.values.length - 1), y0);
      ctx.lineTo(xAt(0), y0);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, pad.t, 0, H - pad.b);
      const lastV = primary.values[primary.values.length - 1];
      if (lastV >= 0) {
        grad.addColorStop(0, "rgba(20, 122, 82, 0.22)");
        grad.addColorStop(1, "rgba(20, 122, 82, 0.01)");
      } else {
        grad.addColorStop(0, "rgba(192, 57, 43, 0.03)");
        grad.addColorStop(1, "rgba(192, 57, 43, 0.18)");
      }
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // Draw series lines
    for (let sIdx = seriesList.length - 1; sIdx >= 0; sIdx--) {
      const s = seriesList[sIdx];
      if (!s.values.length) continue;
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width || 2.4;
      if (s.dashed) ctx.setLineDash([6, 4]);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      s.values.forEach((v, i) => {
        const x = xAt(i), y = yAt(v);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();

      // End dot
      const li = s.values.length - 1;
      ctx.beginPath();
      ctx.arc(xAt(li), yAt(s.values[li]), 4, 0, Math.PI * 2);
      ctx.fillStyle = s.color;
      ctx.fill();
    }

    // Hover crosshair
    if (hoverIdx != null && hoverIdx >= 0 && hoverIdx < dates.length) {
      const hx = xAt(hoverIdx);
      ctx.strokeStyle = "rgba(26, 37, 53, 0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, pad.t);
      ctx.lineTo(hx, H - pad.b);
      ctx.stroke();
      for (const s of seriesList) {
        const v = s.values[hoverIdx];
        if (v == null) continue;
        ctx.beginPath();
        ctx.arc(hx, yAt(v), 5, 0, Math.PI * 2);
        ctx.fillStyle = s.color;
        ctx.fill();
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      if (tipEl) {
        const rows = seriesList.map(s => `<div style="display:flex;justify-content:space-between;gap:10px"><span style="color:${s.color};font-weight:700">${esc(s.label)}</span><b>${fmtU(s.values[hoverIdx] || 0)}</b></div>`).join("");
        tipEl.innerHTML = `<div style="font-weight:800;color:#E2C572;margin-bottom:4px">${esc(dates[hoverIdx])}</div>${rows}`;
        tipEl.style.display = "block";
        const tx = hx + 12 > W - 180 ? Math.max(8, hx - 185) : hx + 12;
        tipEl.style.left = tx + "px";
        tipEl.style.top = "14px";
      }
    } else if (tipEl) {
      tipEl.style.display = "none";
    }
    ctx.restore();
  }

  // ---- Interactive 4D Rotatable Edge Cube Engine ----
  class EdgeCube4D {
    constructor(canvas, tipEl, onSelect) {
      this.canvas = canvas;
      this.tipEl = tipEl;
      this.onSelect = onSelect;
      this.nodes = [];
      this.projected = [];
      this.rotY = -0.58;
      this.rotX = 0.36;
      this.zoom = 1.0;
      this.autoOrbit = true;
      this.dragging = false;
      this.lastX = 0;
      this.lastY = 0;
      this.hoverKey = null;
      this.selectedKey = null;
      this.searchTerm = "";
      this.raf = null;
      this._bind();
      this._loop();
    }

    setNodes(nodes, selectedKey) {
      this.nodes = nodes || [];
      if (selectedKey !== undefined) this.selectedKey = selectedKey;
      this.render();
    }

    setPreset(name) {
      this.autoOrbit = false;
      if (name === "iso") { this.rotY = -0.58; this.rotX = 0.36; this.zoom = 1.0; }
      else if (name === "top") { this.rotY = 0; this.rotX = 1.48; this.zoom = 1.05; }
      else if (name === "front") { this.rotY = 0; this.rotX = 0.05; this.zoom = 1.05; }
      else if (name === "side") { this.rotY = -Math.PI / 2; this.rotX = 0.05; this.zoom = 1.05; }
      this.render();
    }

    _bind() {
      const c = this.canvas;
      const pt = e => (e.touches && e.touches[0]) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : { x: e.clientX, y: e.clientY };

      const onDown = e => {
        const p = pt(e);
        this.dragging = true;
        this.autoOrbit = false;
        this.lastX = p.x;
        this.lastY = p.y;
        this.moved = false;
      };
      const onMove = e => {
        const p = pt(e);
        const rect = c.getBoundingClientRect();
        const mx = p.x - rect.left;
        const my = p.y - rect.top;
        if (this.dragging) {
          const dx = p.x - this.lastX;
          const dy = p.y - this.lastY;
          if (Math.abs(dx) + Math.abs(dy) > 2) this.moved = true;
          this.rotY += dx * 0.008;
          this.rotX = clamp(this.rotX + dy * 0.008, -1.5, 1.5);
          this.lastX = p.x;
          this.lastY = p.y;
          this.render();
          return;
        }
        this._hitTest(mx, my);
      };
      const onUp = e => {
        if (!this.dragging) return;
        this.dragging = false;
        if (!this.moved && this.hoverKey) {
          this.selectedKey = this.hoverKey;
          const nd = this.nodes.find(n => n.key === this.selectedKey);
          if (nd && this.onSelect) this.onSelect(nd);
          this.render();
        }
      };

      c.addEventListener("mousedown", onDown);
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      c.addEventListener("touchstart", e => { e.preventDefault(); onDown(e); }, { passive: false });
      c.addEventListener("touchmove", e => { e.preventDefault(); onMove(e); }, { passive: false });
      c.addEventListener("touchend", onUp);
      c.addEventListener("wheel", e => {
        e.preventDefault();
        this.zoom = clamp(this.zoom * (e.deltaY > 0 ? 0.93 : 1.07), 0.65, 1.85);
        this.render();
      }, { passive: false });
      c.addEventListener("mouseleave", () => {
        this.hoverKey = null;
        if (this.tipEl) this.tipEl.style.display = "none";
      });
    }

    _hitTest(mx, my) {
      let best = null, bestDist = 22;
      for (let i = this.projected.length - 1; i >= 0; i--) {
        const p = this.projected[i];
        const d = Math.hypot(p.sx - mx, p.sy - my);
        if (d < Math.max(p.r + 5, 13) && d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
      this.hoverKey = best ? best.node.key : null;
      if (best && this.tipEl) {
        const n = best.node;
        const col = n.units >= 0 ? "#34D399" : "#FB7185";
        this.tipEl.innerHTML =
          `<div style="font-weight:800;color:#F3D98B">${esc(n.name)}</div>` +
          `<div style="color:#CBD5E1;font-size:.7rem;margin-bottom:4px">${esc(n.sub)}</div>` +
          `<div>Units: <b style="color:${col}">${fmtU(n.units)}</b> (${n.roi >= 0 ? "+" : ""}${n.roi.toFixed(1)}% ROI)</div>` +
          `<div>Avg Price: <b>${fmtP(n.avgPrice)}</b> (${n.avgBe.toFixed(1)}% BE)</div>` +
          `<div>Actual Beat: <b>${n.avgBeat >= 0 ? "+" : ""}${n.avgBeat.toFixed(2)} SD</b></div>` +
          `<div style="color:#94A3B8;font-size:.66rem;margin-top:3px">Click sphere to inspect tickets</div>`;
        this.tipEl.style.display = "block";
        const rect = this.canvas.getBoundingClientRect();
        const tx = best.sx + 16 > rect.width - 210 ? Math.max(8, best.sx - 215) : best.sx + 16;
        const ty = clamp(best.sy - 20, 10, rect.height - 120);
        this.tipEl.style.left = tx + "px";
        this.tipEl.style.top = ty + "px";
      } else if (this.tipEl) {
        this.tipEl.style.display = "none";
      }
      this.render();
    }

    _project(x, y, z, W, H) {
      const cy = Math.cos(this.rotY), sy = Math.sin(this.rotY);
      const cx = Math.cos(this.rotX), sx = Math.sin(this.rotX);
      // Rotate around Y then X
      const x1 = x * cy - z * sy;
      const z1 = x * sy + z * cy;
      const y2 = y * cx - z1 * sx;
      const z2 = y * sx + z1 * cx;
      const dist = 4.2 / this.zoom;
      const scale = Math.min(W, H) * 0.44 * (dist / (dist - z2));
      return {
        sx: W * 0.5 + x1 * scale,
        sy: H * 0.52 - y2 * scale,
        depth: z2,
        scale: dist / (dist - z2)
      };
    }

    _loop() {
      const tick = () => {
        if (this.autoOrbit && !this.dragging && !this.hoverKey) {
          this.rotY += 0.0032;
          this.render();
        }
        this.raf = requestAnimationFrame(tick);
      };
      this.raf = requestAnimationFrame(tick);
    }

    render() {
      const canvas = this.canvas;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = rect.width, H = rect.height;
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }
      const ctx = canvas.getContext("2d");
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, W, H);

      const P = (x, y, z) => this._project(x, y, z, W, H);

      // 1. Draw translucent Win/Loss Zero Plane (y = 0, i.e. Actual Beat = 0)
      const q = [P(-1, 0, -1), P(1, 0, -1), P(1, 0, 1), P(-1, 0, 1)];
      ctx.beginPath();
      ctx.moveTo(q[0].sx, q[0].sy);
      q.slice(1).forEach(pt => ctx.lineTo(pt.sx, pt.sy));
      ctx.closePath();
      ctx.fillStyle = "rgba(201, 168, 76, 0.07)";
      ctx.fill();
      ctx.strokeStyle = "rgba(201, 168, 76, 0.28)";
      ctx.lineWidth = 1;
      ctx.stroke();

      // Grid lines on zero plane
      ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 0.8;
      for (let g = -0.5; g <= 0.5; g += 0.5) {
        const a = P(g, 0, -1), b = P(g, 0, 1);
        ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
        const c = P(-1, 0, g), d = P(1, 0, g);
        ctx.beginPath(); ctx.moveTo(c.sx, c.sy); ctx.lineTo(d.sx, d.sy); ctx.stroke();
      }

      // 2. Wireframe outer cube edges
      const corners = [
        [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
        [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]
      ].map(([x, y, z]) => P(x, y, z));
      const edges = [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7]
      ];
      ctx.strokeStyle = "rgba(148, 163, 184, 0.17)";
      ctx.lineWidth = 1;
      for (const [i, j] of edges) {
        ctx.beginPath();
        ctx.moveTo(corners[i].sx, corners[i].sy);
        ctx.lineTo(corners[j].sx, corners[j].sy);
        ctx.stroke();
      }

      // 3. Primary 3D Coordinate Axes with Gold/Emerald labels
      const drawAxis = (a, b, color, label) => {
        const pa = P(a[0], a[1], a[2]), pb = P(b[0], b[1], b[2]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(pa.sx, pa.sy);
        ctx.lineTo(pb.sx, pb.sy);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.font = "700 10.5px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(label, pb.sx, pb.sy - 6);
      };
      drawAxis([-1, 0, 0], [1.12, 0, 0], "#F3D98B", "X: Heavier Juice ->");
      drawAxis([0, -1, 0], [0, 1.14, 0], "#34D399", "Z: Actual Beat vs Line ^");
      drawAxis([0, 0, -1], [0, 0, 1.12], "#7DD3FC", "Y: Bigger Leo Gap ->");

      // 4. Map nodes into 3D coordinates:
      // X = Bet Price / Break-Even % (45% -> -0.95, 65% -> +0.95)
      // Y (vertical in screen = Actual Beat vs Line) (-2.2 SD -> -0.95, +2.2 SD -> +0.95)
      // Z (depth = Leo Model Gap / Conviction) (0 -> -0.85, 2.2 SD -> +0.95)
      const qTerm = this.searchTerm.trim().toLowerCase();
      const maxN = Math.max(1, ...this.nodes.map(n => n.n));
      const pts = this.nodes.map(node => {
        const nx = clamp(((node.avgBe - 55) / 11), -0.95, 0.95);
        const ny = clamp(node.avgBeat / 2.2, -0.95, 0.95);
        const nz = clamp((node.avgGap - 0.85) / 1.15, -0.95, 0.95);
        const pr = P(nx, ny, nz);
        const base = P(nx, 0, nz);
        const volRatio = Math.sqrt(node.n / maxN);
        const r = clamp((5.5 + volRatio * 13.5) * pr.scale, 4.5, 23);
        const matched = qTerm ? (node.name.toLowerCase().includes(qTerm) || String(node.team || "").toLowerCase().includes(qTerm)) : true;
        return { node, nx, ny, nz, sx: pr.sx, sy: pr.sy, bx: base.sx, by: base.sy, depth: pr.depth, r, matched };
      });

      // Depth-sort back to front
      pts.sort((a, b) => a.depth - b.depth);
      this.projected = pts;

      // 5. Render drop-lines + 3D lit spheres
      for (const pt of pts) {
        const n = pt.node;
        const isSel = n.key === this.selectedKey || n.key === this.hoverKey;
        const alpha = qTerm && !pt.matched ? 0.14 : (isSel ? 1 : 0.9);

        // Drop line to zero win/loss plane
        ctx.save();
        ctx.strokeStyle = n.units >= 0
          ? `rgba(52, 211, 153, ${alpha * 0.28})`
          : `rgba(251, 113, 133, ${alpha * 0.24})`;
        ctx.lineWidth = isSel ? 1.8 : 0.9;
        ctx.beginPath();
        ctx.moveTo(pt.sx, pt.sy);
        ctx.lineTo(pt.bx, pt.by);
        ctx.stroke();

        // Shadow dot on zero plane
        ctx.beginPath();
        ctx.arc(pt.bx, pt.by, Math.max(1.8, pt.r * 0.28), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.16})`;
        ctx.fill();

        // 3D sphere shading (4th dimension color: gold for big Best Lean winners, emerald for positive units, crimson for negative)
        let cLight, cMid, cDark;
        if (n.units >= 1.5 && n.isBest) {
          cLight = "#FEF08A"; cMid = "#D4AF37"; cDark = "#78570C";
        } else if (n.units >= 0) {
          cLight = "#6EE7B7"; cMid = "#10B981"; cDark = "#065F46";
        } else {
          cLight = "#FDA4AF"; cMid = "#E11D48"; cDark = "#881337";
        }

        const grad = ctx.createRadialGradient(
          pt.sx - pt.r * 0.32, pt.sy - pt.r * 0.32, pt.r * 0.12,
          pt.sx, pt.sy, pt.r
        );
        grad.addColorStop(0, cLight);
        grad.addColorStop(0.55, cMid);
        grad.addColorStop(1, cDark);

        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, pt.r, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        if (isSel || (qTerm && pt.matched)) {
          ctx.strokeStyle = "#F3D98B";
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }

        // Labels for selected, hovered, searched, or top volume nodes
        if (isSel || (qTerm && pt.matched) || (pt.r >= 13.5 && pts.length <= 45)) {
          ctx.globalAlpha = 1;
          ctx.font = isSel ? "800 11px -apple-system, BlinkMacSystemFont, sans-serif" : "600 10px -apple-system, BlinkMacSystemFont, sans-serif";
          ctx.textAlign = "center";
          ctx.fillStyle = isSel ? "#F3D98B" : "#E2E8F0";
          ctx.fillText(n.name, pt.sx, pt.sy - pt.r - 5);
        }
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // ---- Edge Pocket Auto-Detector ----
  function findEdgeInsights(bets) {
    const groups = [];
    const addMap = (prefix, fn) => {
      const m = new Map();
      for (const b of bets) {
        const k = fn(b);
        if (!k) continue;
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(b);
      }
      for (const [k, list] of m.entries()) {
        if (list.length < 3) continue;
        const s = summarize(list);
        groups.push({ label: `${prefix}: ${k}`, ...s });
      }
    };
    addMap("Lane", b => b.lane);
    addMap("Price", b => priceBucket(b.price));
    addMap("Team", b => b.team);
    addMap("Player", b => b.player);

    const best = groups.filter(g => g.units > 0).sort((a, b) => b.units - a.units).slice(0, 2);
    const leaks = groups.filter(g => g.units < 0).sort((a, b) => a.units - b.units).slice(0, 2);
    return { best, leaks };
  }

  // ---- Main Mount & Controller ----
  async function init() {
    ROOT.className = "rv-lab";
    ROOT.innerHTML = `<div class="rv-shell"><div class="rv-loading">Loading interactive edge charts and 4D model...</div></div>`;

    const allBets = SPORT === "nfl" ? await loadNfl() : SPORT === "mlb" ? await loadMlb() : await loadNba();
    if (!allBets.length) {
      ROOT.innerHTML = "";
      return;
    }

    const scopeDefs = SPORT === "nfl"
      ? [
          { id: "all", label: "All Official Calls" },
          { id: "rec", label: "WR Rec Yards" },
          { id: "spread", label: "Spread" },
          { id: "ml", label: "Moneyline" }
        ]
      : SPORT === "mlb"
      ? [
          { id: "all", label: "All 2026 Frozen" },
          { id: "k", label: "Pitcher Strikeouts" },
          { id: "ml", label: "Moneyline" }
        ]
      : [
          { id: "lean", label: "Player Leans" },
          { id: "best", label: "Best Leans Only" },
          { id: "ml", label: "Moneyline Picks" },
          { id: "all", label: "All NBA Bets" }
        ];

    const state = {
      scope: scopeDefs[0].id,
      barMode: "lane", // lane | price | team | player
      cubeGroup: SPORT === "mlb" ? "player" : "player", // player | team | bet
      dateIdx: null,
      playing: false,
      playTimer: null,
      selectedBar: null,
      selectedNode: null,
      lineHoverIdx: null
    };

    const sportTitle = SPORT === "nfl" ? "NFL" : SPORT === "mlb" ? "MLB 2026" : "NBA";

    ROOT.innerHTML = `
      <div class="rv-shell">
        <div class="rv-head">
          <div>
            <p class="rv-eyebrow">New Dawn Horizon · First Light Visual Analytics</p>
            <h2 class="rv-title">${sportTitle} Edge &amp; Performance Visual Lab</h2>
            <p class="rv-sub">Visual profit curves, diverging edge bars, and an interactive 4D Edge Cube mapping bet price, Leo conviction, actual boxscore beat, and volume by player or team.</p>
          </div>
          <div class="rv-pills" id="rv-scopes">
            ${scopeDefs.map(s => `<button type="button" class="rv-pill${s.id === state.scope ? " active" : ""}" data-scope="${s.id}">${esc(s.label)}</button>`).join("")}
          </div>
        </div>

        <div class="rv-kpis" id="rv-kpis"></div>

        <div class="rv-grid2">
          <div class="rv-card">
            <div class="rv-card-head">
              <div>
                <h3 class="rv-card-title">Cumulative Units Curve</h3>
                <p class="rv-card-note">Actual graded profit vs best lanes and flat -110 benchmark</p>
              </div>
            </div>
            <div class="rv-line-wrap">
              <canvas id="rv-line-canvas"></canvas>
              <div class="rv-tip" id="rv-line-tip"></div>
            </div>
            <div class="rv-legend" id="rv-line-legend"></div>
          </div>

          <div class="rv-card">
            <div class="rv-card-head">
              <div>
                <h3 class="rv-card-title">Where the Edge Lives</h3>
                <p class="rv-card-note">Click any bar to spotlight it in the 4D cube below</p>
              </div>
              <div class="rv-seg" id="rv-bar-seg">
                <button type="button" class="active" data-bmode="lane">Market</button>
                <button type="button" data-bmode="price">Price</button>
                <button type="button" data-bmode="team">Team</button>
                <button type="button" data-bmode="player">Player</button>
              </div>
            </div>
            <div class="rv-bars" id="rv-bars"></div>
          </div>
        </div>

        <div class="rv-cube-wrap">
          <div class="rv-cube-card">
            <div class="rv-cube-top">
              <div>
                <h3 class="rv-cube-title">4D Edge Space: Bets vs. Actual Performance <span class="rv-cube-badge">Drag to Orbit · 4D</span></h3>
                <p class="rv-cube-sub">X: Bet Price (Break-Even %) · Y: Leo Conviction Gap · Z: Actual Beat vs Line · 4th Dim: Color (Units), Size (Volume), Time Replay</p>
              </div>
              <div class="rv-cube-controls">
                <div class="rv-dark-seg" id="rv-cube-group">
                  <button type="button" class="active" data-cgroup="player">By Player</button>
                  <button type="button" data-cgroup="team">By Team</button>
                  <button type="button" data-cgroup="bet">Every Bet</button>
                </div>
                <input type="search" id="rv-cube-search" class="rv-search" placeholder="Spotlight player/team..." aria-label="Spotlight player or team">
              </div>
            </div>

            <div class="rv-cube-body">
              <div class="rv-stage-col">
                <div class="rv-stage">
                  <div class="rv-cam-bar" id="rv-cam-bar">
                    <button type="button" class="rv-cam-btn active" data-cam="iso">3D Iso</button>
                    <button type="button" class="rv-cam-btn" data-cam="front">Price x Actual</button>
                    <button type="button" class="rv-cam-btn" data-cam="side">Gap x Actual</button>
                    <button type="button" class="rv-cam-btn" data-cam="top">Price x Gap</button>
                    <button type="button" class="rv-cam-btn active" id="rv-orbit-btn">Auto-Orbit</button>
                  </div>
                  <canvas id="rv-cube-canvas"></canvas>
                  <div class="rv-tip" id="rv-cube-tip"></div>
                  <div class="rv-axis-hint">Green/Gold = Profitable Edge · Red = Negative Units · Above Gold Plane = Beat the Line</div>
                </div>
                <div class="rv-scrubber">
                  <button type="button" class="rv-play-btn" id="rv-play-btn">Play 4D</button>
                  <span>Through: <b id="rv-date-label">All Dates</b></span>
                  <input type="range" id="rv-date-range" min="0" max="1" value="1" aria-label="Time scrubber">
                </div>
              </div>

              <div class="rv-inspect" id="rv-inspect"></div>
            </div>
          </div>
        </div>
      </div>
    `;

    const lineCanvas = document.getElementById("rv-line-canvas");
    const lineTip = document.getElementById("rv-line-tip");
    const lineLegend = document.getElementById("rv-line-legend");
    const barsEl = document.getElementById("rv-bars");
    const kpisEl = document.getElementById("rv-kpis");
    const inspectEl = document.getElementById("rv-inspect");
    const rangeEl = document.getElementById("rv-date-range");
    const dateLabelEl = document.getElementById("rv-date-label");
    const playBtn = document.getElementById("rv-play-btn");
    const orbitBtn = document.getElementById("rv-orbit-btn");
    const searchEl = document.getElementById("rv-cube-search");

    const cube = new EdgeCube4D(
      document.getElementById("rv-cube-canvas"),
      document.getElementById("rv-cube-tip"),
      node => {
        state.selectedNode = node;
        renderInspector();
      }
    );

    let scopedBets = [];
    let allDates = [];
    let activeSeries = [];

    function getScopedBets() {
      if (state.scope === "all") return allBets;
      if (state.scope === "best") return allBets.filter(b => b.category === "lean" && b.isBest);
      return allBets.filter(b => b.category === state.scope);
    }

    function getTimeBets() {
      if (!allDates.length || state.dateIdx == null || state.dateIdx >= allDates.length - 1) return scopedBets;
      const cutoff = allDates[state.dateIdx];
      return scopedBets.filter(b => b.date <= cutoff);
    }

    function renderKpis(bets) {
      const s = summarize(bets);
      const edgeGap = s.winPct - s.avgBe;
      const juiceTax = s.units110 - s.units;
      kpisEl.innerHTML = `
        <div class="rv-kpi">
          <span class="rv-kpi-l">Graded Record</span>
          <span class="rv-kpi-v">${s.w}-${s.l}</span>
          <span class="rv-kpi-s">${s.winPct.toFixed(1)}% win rate (${s.n} bets)</span>
        </div>
        <div class="rv-kpi">
          <span class="rv-kpi-l">Net Units</span>
          <span class="rv-kpi-v ${s.units >= 0 ? "pos" : "neg"}">${fmtU(s.units)}</span>
          <span class="rv-kpi-s">ROI ${s.roi >= 0 ? "+" : ""}${s.roi.toFixed(1)}% · flat 1u</span>
        </div>
        <div class="rv-kpi">
          <span class="rv-kpi-l">Avg Bet Price</span>
          <span class="rv-kpi-v">${fmtP(s.avgPrice)}</span>
          <span class="rv-kpi-s">Needs ${s.avgBe.toFixed(1)}% to break even</span>
        </div>
        <div class="rv-kpi">
          <span class="rv-kpi-l">Win % vs Break-Even</span>
          <span class="rv-kpi-v ${edgeGap >= 0 ? "pos" : "neg"}">${edgeGap >= 0 ? "+" : ""}${edgeGap.toFixed(1)} pts</span>
          <span class="rv-kpi-s">${edgeGap >= 0 ? "Beating the price" : "Below price break-even"}</span>
        </div>
        <div class="rv-kpi">
          <span class="rv-kpi-l">What-If Flat -110</span>
          <span class="rv-kpi-v ${s.units110 >= 0 ? "gold" : "neg"}">${fmtU(s.units110)}</span>
          <span class="rv-kpi-s">Juice drag: ${juiceTax >= 0 ? "-" : "+"}${Math.abs(juiceTax).toFixed(2)}u</span>
        </div>
      `;
    }

    function buildSeries(bets) {
      const dates = [...new Set(bets.map(b => b.date))].sort();
      const cumBy = fn => {
        let tot = 0;
        return dates.map(d => {
          for (const b of bets) if (b.date === d) tot += fn(b);
          return Number(tot.toFixed(2));
        });
      };
      const series = [
        { label: "Selected Scope (Actual)", color: "#1A2535", width: 2.8, values: cumBy(b => b.units) },
        { label: "What-If Flat -110", color: "#64748B", width: 1.8, dashed: true, values: cumBy(b => b.units110) }
      ];
      const hasBest = bets.some(b => b.isBest) && bets.some(b => !b.isBest);
      if (hasBest) {
        series.unshift({
          label: SPORT === "nfl" ? "WR Rec + Spread" : SPORT === "mlb" ? "Strikeout Unders" : "Best Leans (REB U / AST U / PRA O)",
          color: "#147A52",
          width: 2.6,
          values: cumBy(b => b.isBest ? b.units : 0)
        });
      }
      return { dates, series };
    }

    function renderBars(bets) {
      let rows = [];
      if (state.barMode === "lane") {
        const m = new Map();
        for (const b of bets) {
          if (!m.has(b.lane)) m.set(b.lane, []);
          m.get(b.lane).push(b);
        }
        rows = [...m.entries()].map(([k, list]) => ({ key: k, label: k, isBest: list.some(b => b.isBest), ...summarize(list) }))
          .sort((a, b) => b.units - a.units);
      } else if (state.barMode === "price") {
        const m = new Map();
        for (const b of bets) {
          const bk = priceBucket(b.price);
          if (!m.has(bk)) m.set(bk, []);
          m.get(bk).push(b);
        }
        rows = BUCKET_ORDER.filter(k => m.has(k)).map(k => ({ key: k, label: k, isBest: false, ...summarize(m.get(k)) }));
      } else {
        const isTeam = state.barMode === "team";
        const m = new Map();
        for (const b of bets) {
          const k = isTeam ? (b.team || b.player) : b.player;
          if (!k) continue;
          if (!m.has(k)) m.set(k, []);
          m.get(k).push(b);
        }
        const all = [...m.entries()].map(([k, list]) => ({ key: k, label: k, isBest: list.some(b => b.isBest), ...summarize(list) }))
          .sort((a, b) => b.units - a.units);
        const top = all.filter(r => r.units >= 0).slice(0, 6);
        const bot = all.filter(r => r.units < 0).slice(-6);
        rows = [...top, ...bot];
      }

      const maxAbs = Math.max(2, ...rows.map(r => Math.abs(r.units)));
      barsEl.innerHTML = rows.map(r => {
        const pct = Math.min(48, (Math.abs(r.units) / maxAbs) * 48);
        const cls = r.units >= 0 ? (r.isBest ? "best" : "pos") : "neg";
        const sel = state.selectedBar === r.key ? " selected" : "";
        return `
          <div class="rv-bar-row${sel}" data-bkey="${esc(r.key)}">
            <div class="rv-bar-lbl" title="${esc(r.label)}">
              ${esc(r.label)}
              <span class="rv-bar-sub">${r.w}-${r.l} (${r.winPct.toFixed(0)}%) · ${fmtP(r.avgPrice)}</span>
            </div>
            <div class="rv-bar-track">
              <div class="rv-bar-zero"></div>
              <div class="rv-bar-fill ${cls}" style="width:${pct.toFixed(1)}%"></div>
            </div>
            <div class="rv-bar-val ${r.units >= 0 ? "pos" : "neg"}">${fmtU(r.units)}</div>
          </div>
        `;
      }).join("") || `<div class="rv-loading">No graded bets in this view.</div>`;

      barsEl.querySelectorAll(".rv-bar-row").forEach(el => {
        el.addEventListener("click", () => {
          const k = el.dataset.bkey;
          state.selectedBar = state.selectedBar === k ? null : k;
          if (state.barMode === "team" || state.barMode === "player") {
            state.cubeGroup = state.barMode;
            document.querySelectorAll("#rv-cube-group button").forEach(b => b.classList.toggle("active", b.dataset.cgroup === state.cubeGroup));
            searchEl.value = state.selectedBar || "";
            cube.searchTerm = searchEl.value;
          }
          refreshCube();
          renderBars(bets);
        });
      });
    }

    function renderInspector() {
      const bets = getTimeBets();
      const insights = findEdgeInsights(bets);
      const n = state.selectedNode;

      const nodeHtml = n ? `
        <div class="rv-ins-box">
          <div class="rv-ins-lab">Selected 4D Sphere</div>
          <h4 class="rv-ins-name">${esc(n.name)}</h4>
          <div style="font-size:.73rem;color:#94A3B8">${esc(n.sub)}</div>
          <div class="rv-ins-grid">
            <div class="rv-ins-stat"><small>Net Units</small><b class="${n.units >= 0 ? "pos" : "neg"}">${fmtU(n.units)}</b></div>
            <div class="rv-ins-stat"><small>ROI / Avg Price</small><b>${n.roi >= 0 ? "+" : ""}${n.roi.toFixed(1)}% · ${fmtP(n.avgPrice)}</b></div>
            <div class="rv-ins-stat"><small>Leo Gap (Y)</small><b>${n.avgGap >= 0 ? "+" : ""}${n.avgGap.toFixed(2)} SD</b></div>
            <div class="rv-ins-stat"><small>Actual Beat (Z)</small><b class="${n.avgBeat >= 0 ? "pos" : "neg"}">${n.avgBeat >= 0 ? "+" : ""}${n.avgBeat.toFixed(2)} SD</b></div>
          </div>
          <ul class="rv-ticket-list">
            ${n.tickets.slice(0, 12).map(t => `
              <li class="${t.result === "W" ? "w" : "l"}">
                <span><b>${esc(t.date.slice(5))}</b> ${esc(t.label)}</span>
                <b style="color:${t.units >= 0 ? "#34D399" : "#FB7185"}">${fmtU(t.units)}</b>
              </li>
            `).join("")}
          </ul>
        </div>
      ` : `
        <div class="rv-ins-box">
          <div class="rv-ins-lab">How to Read the 4D Cube</div>
          <div style="font-size:.76rem;color:#CBD5E1;line-height:1.45">
            Drag to rotate in 3D or click any sphere to inspect its graded tickets. Spheres floating <b>above the gold zero-plane</b> beat the posted line; <b>gold &amp; emerald</b> spheres show positive-unit edge pockets, and larger spheres hold more graded bets.
          </div>
        </div>
      `;

      const pocketsHtml = `
        <div class="rv-ins-box">
          <div class="rv-ins-lab">Auto-Detected Edge Pockets</div>
          ${insights.best.map(g => `<div class="rv-edge-item good"><b>${esc(g.label)}</b><br>${g.w}-${g.l} (${g.winPct.toFixed(0)}%) · <b style="color:#34D399">${fmtU(g.units)}</b> (${fmtP(g.avgPrice)} avg)</div>`).join("") || `<div style="font-size:.74rem;color:#94A3B8">Need 3+ bets per cluster to surface pockets.</div>`}
          <div class="rv-ins-lab" style="margin-top:11px">Biggest Unit Leaks</div>
          ${insights.leaks.map(g => `<div class="rv-edge-item bad"><b>${esc(g.label)}</b><br>${g.w}-${g.l} (${g.winPct.toFixed(0)}%) · <b style="color:#FB7185">${fmtU(g.units)}</b> (${fmtP(g.avgPrice)} avg)</div>`).join("") || `<div style="font-size:.74rem;color:#94A3B8">No negative clusters detected.</div>`}
        </div>
      `;

      inspectEl.innerHTML = nodeHtml + pocketsHtml;
    }

    function refreshCube() {
      let bets = getTimeBets();
      if (state.selectedBar && state.barMode === "lane") bets = bets.filter(b => b.lane === state.selectedBar);
      else if (state.selectedBar && state.barMode === "price") bets = bets.filter(b => priceBucket(b.price) === state.selectedBar);
      const nodes = groupNodes(bets, state.cubeGroup);
      if (state.selectedNode && !nodes.some(n => n.key === state.selectedNode.key)) state.selectedNode = null;
      cube.setNodes(nodes, state.selectedNode ? state.selectedNode.key : null);
      renderInspector();
    }

    function refreshAll() {
      scopedBets = getScopedBets();
      allDates = [...new Set(scopedBets.map(b => b.date))].sort();
      state.dateIdx = Math.max(0, allDates.length - 1);
      rangeEl.min = 0;
      rangeEl.max = Math.max(0, allDates.length - 1);
      rangeEl.value = state.dateIdx;
      dateLabelEl.textContent = allDates.length ? `All (${allDates[0].slice(5)} to ${allDates[allDates.length - 1].slice(5)})` : "All";

      renderKpis(scopedBets);
      const built = buildSeries(scopedBets);
      activeSeries = built.series;
      lineLegend.innerHTML = activeSeries.map(s => `<span class="rv-leg-item">${s.dashed ? `<span class="rv-leg-dash"></span>` : `<span class="rv-leg-dot" style="background:${s.color}"></span>`}${esc(s.label)}</span>`).join("");
      drawLineChart(lineCanvas, lineTip, activeSeries, built.dates, null);
      renderBars(scopedBets);
      refreshCube();
    }

    // ---- Event Wiring ----
    document.querySelectorAll("#rv-scopes button").forEach(btn => {
      btn.addEventListener("click", () => {
        state.scope = btn.dataset.scope;
        state.selectedBar = null;
        state.selectedNode = null;
        document.querySelectorAll("#rv-scopes button").forEach(b => b.classList.toggle("active", b === btn));
        refreshAll();
      });
    });

    document.querySelectorAll("#rv-bar-seg button").forEach(btn => {
      btn.addEventListener("click", () => {
        state.barMode = btn.dataset.bmode;
        state.selectedBar = null;
        document.querySelectorAll("#rv-bar-seg button").forEach(b => b.classList.toggle("active", b === btn));
        renderBars(scopedBets);
        refreshCube();
      });
    });

    document.querySelectorAll("#rv-cube-group button").forEach(btn => {
      btn.addEventListener("click", () => {
        state.cubeGroup = btn.dataset.cgroup;
        state.selectedNode = null;
        document.querySelectorAll("#rv-cube-group button").forEach(b => b.classList.toggle("active", b === btn));
        refreshCube();
      });
    });

    document.querySelectorAll("#rv-cam-bar button[data-cam]").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#rv-cam-bar button[data-cam]").forEach(b => b.classList.toggle("active", b === btn));
        orbitBtn.classList.remove("active");
        cube.setPreset(btn.dataset.cam);
      });
    });

    orbitBtn.addEventListener("click", () => {
      cube.autoOrbit = !cube.autoOrbit;
      orbitBtn.classList.toggle("active", cube.autoOrbit);
    });

    searchEl.addEventListener("input", () => {
      cube.searchTerm = searchEl.value;
      cube.render();
    });

    rangeEl.addEventListener("input", () => {
      state.dateIdx = Number(rangeEl.value);
      dateLabelEl.textContent = allDates[state.dateIdx] || "All";
      refreshCube();
    });

    playBtn.addEventListener("click", () => {
      if (state.playing) {
        clearInterval(state.playTimer);
        state.playing = false;
        playBtn.textContent = "Play 4D";
        return;
      }
      if (allDates.length < 2) return;
      state.playing = true;
      playBtn.textContent = "Pause";
      state.dateIdx = 0;
      rangeEl.value = 0;
      dateLabelEl.textContent = allDates[0];
      refreshCube();
      state.playTimer = setInterval(() => {
        state.dateIdx++;
        if (state.dateIdx >= allDates.length) {
          clearInterval(state.playTimer);
          state.playing = false;
          playBtn.textContent = "Play 4D";
          state.dateIdx = allDates.length - 1;
          return;
        }
        rangeEl.value = state.dateIdx;
        dateLabelEl.textContent = allDates[state.dateIdx];
        refreshCube();
      }, 650);
    });

    // Line chart hover
    lineCanvas.addEventListener("mousemove", e => {
      const rect = lineCanvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const padL = 46, padR = 16;
      const pw = rect.width - padL - padR;
      if (!allDates.length) return;
      const idx = clamp(Math.round(((x - padL) / Math.max(1, pw)) * (allDates.length - 1)), 0, allDates.length - 1);
      drawLineChart(lineCanvas, lineTip, activeSeries, allDates, idx);
    });
    lineCanvas.addEventListener("mouseleave", () => {
      drawLineChart(lineCanvas, lineTip, activeSeries, allDates, null);
    });

    window.addEventListener("resize", () => {
      drawLineChart(lineCanvas, lineTip, activeSeries, allDates, null);
      cube.render();
    });

    refreshAll();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
