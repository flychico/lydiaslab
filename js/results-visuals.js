/* New Dawn Horizon - First Light Visual Edge Analytics (NBA, NFL, MLB)
 * Plain-English Cumulative Units Line Graph, Editorial Diverging Bar Charts,
 * Interactive Edge Heatmap (Market x Price Band), and Team/Player Winners vs Leaks.
 * Zero external dependencies. Reads live graded ledgers directly.
 */
(function () {
  "use strict";

  const ROOT = document.getElementById("leo-visual-lab");
  if (!ROOT) return;
  const SPORT = String(ROOT.dataset.sport || "nba").toLowerCase();

  // ---- Helpers ----
  const num = v => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtU = v => (v > 0 ? "+" : "") + v.toFixed(2) + "u";
  const fmtDollar = v => (v >= 0 ? "+$" : "-$") + Math.abs(Math.round(v * 100)).toLocaleString("en-US");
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
    if (!Number.isFinite(p)) return "-101 to -120";
    if (p >= 100) return "Plus Money (+100+)";
    if (p >= -120) return "-101 to -120";
    if (p >= -135) return "-121 to -135";
    if (p >= -150) return "-136 to -150";
    return "-151 or worse";
  }

  const BUCKETS = [
    "Plus Money (+100+)",
    "-101 to -120",
    "-121 to -135",
    "-136 to -150",
    "-151 or worse"
  ];

  const MKT_LABEL = { pts: "PTS", reb: "REB", ast: "AST", pra: "PRA" };
  const DEF_SD = { pts: 6.2, reb: 2.4, ast: 2.2, pra: 8.2 };
  const isNbaBest = c => {
    const sc = c.lean_score != null && Number.isFinite(Number(c.lean_score))
      ? Number(c.lean_score)
      : Math.abs(Number(c.gap || 0)) / (DEF_SD[String(c.market || "").toLowerCase()] || 4.0);
    return sc >= 0.45;
  };

  // ---- Data Loaders ----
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
          const price = num(c.price) != null ? num(c.price) : -110;
          const u = num(c.units) != null ? num(c.units) : (c.result === "W" ? payout(price) : -1);
          bets.push({
            date: dt,
            category: "lean",
            lane: `${MKT_LABEL[mkt] || mkt.toUpperCase()} ${side === "over" ? "Over" : "Under"}`,
            isBest: isNbaBest(c),
            player: c.player || "Player",
            team: c.team || "",
            callText: `${side === "over" ? "Over" : "Under"} ${c.line} ${MKT_LABEL[mkt] || mkt.toUpperCase()}`,
            leoText: c.proj != null ? String(c.proj) : "-",
            actualText: c.actual != null ? String(c.actual) : "-",
            price,
            breakeven: impliedPct(price),
            result: c.result,
            units: u,
            units110: c.result === "W" ? 100 / 110 : -1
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
        const p = num(r.pick_p) != null ? Math.round(num(r.pick_p) * 100) : 65;
        const u = num(r.pick_units) != null ? num(r.pick_units) : (res === "win" ? payout(price) : -1);
        bets.push({
          date: r.date,
          category: "ml",
          lane: "Moneyline Pick",
          isBest: false,
          player: r.pick_team || "Team",
          team: r.pick_team || "",
          callText: `${r.pick_team} ML`,
          leoText: `${p}%`,
          actualText: r.away_score && r.home_score ? `${r.away} ${r.away_score}, ${r.home} ${r.home_score}` : (res === "win" ? "Won" : "Lost"),
          price,
          breakeven: impliedPct(price),
          result: res === "win" ? "W" : "L",
          units: u,
          units110: res === "win" ? 100 / 110 : -1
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
          const price = num(c.price) != null ? num(c.price) : -112;
          const u = num(c.units) != null ? num(c.units) : (c.result === "W" ? payout(price) : -1);
          bets.push({
            date: c.date || day.date,
            category: "rec",
            lane: `${c.depth || "WR"} ${side === "over" ? "Over" : "Under"}`,
            isBest: true,
            player: c.player || "WR",
            team: c.team || "",
            callText: `${side === "over" ? "Over" : "Under"} ${c.line} rec yds`,
            leoText: c.projection != null ? `${c.projection} yds` : "-",
            actualText: c.actual != null ? `${c.actual} yds` : "-",
            price,
            breakeven: impliedPct(price),
            result: c.result,
            units: u,
            units110: c.result === "W" ? 100 / 110 : -1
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
          const u = num(c.units) != null ? num(c.units) : (c.result === "W" ? payout(price) : -1);
          const pickedHome = txt.includes(g.home_name || g.home);
          const team = pickedHome ? g.home : g.away;
          const teamName = pickedHome ? (g.home_name || g.home) : (g.away_name || g.away);
          bets.push({
            date: g.date,
            category: mkt,
            lane: mkt === "ml" ? "Moneyline Call" : "Spread Call",
            isBest: mkt === "spread",
            player: teamName,
            team,
            callText: txt.split(",")[0] || `${teamName} ${mkt.toUpperCase()}`,
            leoText: g.leo ? `${g.leo.pick} ${Math.round(g.leo.prob)}%` : "-",
            actualText: g.score ? `${g.away} ${g.score.away}, ${g.home} ${g.score.home}` : "-",
            price,
            breakeven: impliedPct(price),
            result: c.result,
            units: u,
            units110: c.result === "W" ? 100 / 110 : -1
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
      const isK = String(r.market || "").toLowerCase() === "pitcher_strikeouts";
      const price = num(r.price) != null ? num(r.price) : -115;
      const u = res === "W" ? payout(price) : -1;
      const side = String(r.pick || (isK ? "Over" : "ML"));
      const name = r.pitcher || r.pick || "MLB Pick";
      bets.push({
        date: r.date,
        category: isK ? "k" : "ml",
        lane: isK ? `Strikeouts ${side}` : "Moneyline",
        isBest: !isK || side.toLowerCase() === "under",
        player: name,
        team: isK ? name : name,
        callText: isK ? `${side} ${r.line} K` : `${name} ML`,
        leoText: fmtP(price),
        actualText: res === "W" ? "Won" : "Lost",
        price,
        breakeven: impliedPct(price),
        result: res,
        units: u,
        units110: res === "W" ? 100 / 110 : -1
      });
    }
    bets.sort((a, b) => a.date.localeCompare(b.date));
    return bets;
  }

  function summarize(arr) {
    let w = 0, l = 0, u = 0, u110 = 0, pSum = 0, beSum = 0;
    for (const b of arr) {
      if (b.result === "W") w++;
      else if (b.result === "L") l++;
      u += b.units;
      u110 += b.units110;
      pSum += b.price;
      beSum += b.breakeven;
    }
    const n = w + l;
    const avgBe = n ? beSum / n : 52.4;
    const pBe = Math.min(0.99, Math.max(0.01, avgBe / 100));
    const avgPrice = n
      ? (pBe >= 0.5 ? -Math.round((pBe / (1 - pBe)) * 100) : Math.round(((1 - pBe) / pBe) * 100))
      : -110;
    return {
      n, w, l,
      winPct: n ? (w / n) * 100 : 0,
      units: u,
      units110: u110,
      roi: n ? (u / n) * 100 : 0,
      avgPrice,
      avgBe
    };
  }

  // ---- Cumulative Profit Line Chart ----
  function drawLineChart(canvas, tipEl, seriesList, dates, hoverIdx) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(280, rect.width);
    const H = Math.max(210, rect.height);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, W, H);

    const pad = { l: 46, r: 16, t: 14, b: 28 };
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

    // Gridlines
    ctx.font = "600 11px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 4; i++) {
      const val = minY + ((maxY - minY) * i) / 4;
      const y = yAt(val);
      ctx.strokeStyle = "#EFECE4";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(W - pad.r, y);
      ctx.stroke();
      const cv = Math.abs(val) < 0.5 ? 0 : Math.round(val);
      ctx.fillStyle = "#64748B";
      ctx.fillText((cv > 0 ? "+" : "") + cv + "u", pad.l - 7, y);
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

    // X labels
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#64748B";
    const xCount = Math.min(dates.length, 6);
    for (let k = 0; k < xCount; k++) {
      const idx = xCount === 1 ? 0 : Math.round((k / (xCount - 1)) * (dates.length - 1));
      ctx.fillText(dates[idx] ? dates[idx].slice(5) : "", xAt(idx), H - pad.b + 8);
    }

    // Soft area fill under top series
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
        grad.addColorStop(0, "rgba(20, 122, 82, 0.2)");
        grad.addColorStop(1, "rgba(20, 122, 82, 0.01)");
      } else {
        grad.addColorStop(0, "rgba(192, 57, 43, 0.02)");
        grad.addColorStop(1, "rgba(192, 57, 43, 0.16)");
      }
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // Lines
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
        const rows = seriesList.map(s => {
          const val = s.values[hoverIdx] || 0;
          return `<div style="display:flex;justify-content:space-between;gap:12px"><span style="color:${s.tipColor || s.color};font-weight:700">${esc(s.label)}</span><b>${fmtU(val)} (${fmtDollar(val)})</b></div>`;
        }).join("");
        tipEl.innerHTML = `<div style="font-weight:800;color:#E2C572;margin-bottom:4px">${esc(dates[hoverIdx])}</div>${rows}`;
        tipEl.style.display = "block";
        const tx = hx + 12 > W - 220 ? Math.max(8, hx - 225) : hx + 12;
        tipEl.style.left = tx + "px";
        tipEl.style.top = "12px";
      }
    } else if (tipEl) {
      tipEl.style.display = "none";
    }
    ctx.restore();
  }

  function renderTicketDrawer(container, title, list, onClose) {
    if (!title || !list || !list.length) {
      container.innerHTML = "";
      return;
    }
    const s = summarize(list);
    container.innerHTML = `
      <div class="rv-drawer">
        <div class="rv-drawer-head">
          <div class="rv-drawer-title">${esc(title)} · ${s.w}-${s.l} (${s.winPct.toFixed(0)}%, ${fmtU(s.units)}, ${fmtP(s.avgPrice)} avg)</div>
          <button type="button" class="rv-drawer-close">Close</button>
        </div>
        <div style="overflow-x:auto">
          <table class="rv-drawer-tbl">
            <thead><tr><th>Date</th><th>Player / Team</th><th>Call</th><th class="r">Price</th><th class="r">Leo</th><th class="r">Actual</th><th class="r">Result</th><th class="r">Units</th></tr></thead>
            <tbody>
              ${list.slice().reverse().slice(0, 30).map(b => `
                <tr>
                  <td>${esc(b.date.slice(5))}</td>
                  <td><b>${esc(b.player)}</b>${b.team && b.team !== b.player ? ` <span style="color:#64748B">${esc(b.team)}</span>` : ""}</td>
                  <td>${esc(b.callText)}</td>
                  <td class="r">${fmtP(b.price)}</td>
                  <td class="r">${esc(b.leoText)}</td>
                  <td class="r">${esc(b.actualText)}</td>
                  <td class="r"><span class="${b.result === "W" ? "rv-tag-w" : "rv-tag-l"}">${b.result === "W" ? "Won" : "Lost"}</span></td>
                  <td class="r"><b class="${b.units >= 0 ? "rv-tag-w" : "rv-tag-l"}">${fmtU(b.units)}</b></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
    const btn = container.querySelector(".rv-drawer-close");
    if (btn) btn.addEventListener("click", onClose);
  }

  // ---- Main Init ----
  async function init() {
    ROOT.className = "rv-lab";
    ROOT.innerHTML = `<div class="rv-shell"><div class="rv-loading">Loading visual edge charts...</div></div>`;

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
      barMode: "lane", // lane | price
      wlMode: "team",  // team | player
      minTwo: true,
      search: "",
      hmSelected: null,
      wlSelected: null
    };

    const sportTitle = SPORT === "nfl" ? "NFL" : SPORT === "mlb" ? "MLB 2026" : "NBA";

    ROOT.innerHTML = `
      <div class="rv-shell">
        <div class="rv-head">
          <div>
            <p class="rv-eyebrow">New Dawn Horizon · First Light Visual Breakdown</p>
            <h2 class="rv-title">${sportTitle} Edge &amp; Results Breakdown</h2>
            <p class="rv-sub">Plain-English profit curves, market and price bar charts, an interactive Edge Heatmap, and team or player winners vs. leaks.</p>
          </div>
          <div class="rv-pills" id="rv-scopes">
            ${scopeDefs.map(s => `<button type="button" class="rv-pill${s.id === state.scope ? " active" : ""}" data-scope="${s.id}">${esc(s.label)}</button>`).join("")}
          </div>
        </div>

        <div class="rv-kpis" id="rv-kpis"></div>

        <div class="rv-body">
          <div class="rv-grid2">
            <div class="rv-card">
              <div class="rv-card-head">
                <div>
                  <h3 class="rv-card-title">Cumulative Profit Curve</h3>
                  <p class="rv-card-note">Hover any date to compare actual units against best lanes and flat -110</p>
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
                  <p class="rv-card-note">Net units by bet type or actual betting price</p>
                </div>
                <div class="rv-seg" id="rv-bar-seg">
                  <button type="button" class="active" data-bmode="lane">Market &amp; Side</button>
                  <button type="button" data-bmode="price">Bet Price</button>
                </div>
              </div>
              <div class="rv-bars" id="rv-bars"></div>
            </div>
          </div>

          <div class="rv-card">
            <div class="rv-card-head">
              <div>
                <h3 class="rv-card-title">Edge Heatmap: Bet Type vs. Actual Price</h3>
                <p class="rv-card-note">Green and gold cells are profitable pockets; red cells are leaks. Click any cell to see the exact graded bets.</p>
              </div>
            </div>
            <div class="rv-hm-wrap" id="rv-heatmap"></div>
            <div id="rv-hm-drawer"></div>
          </div>

          <div class="rv-card">
            <div class="rv-card-head">
              <div>
                <h3 class="rv-card-title">Winners vs. Leaks by Team &amp; Player</h3>
                <p class="rv-card-note">Click any team or player to inspect every graded bet and actual result</p>
              </div>
              <div class="rv-wl-controls">
                <div class="rv-seg" id="rv-wl-seg">
                  <button type="button" class="active" data-wlmode="team">By Team</button>
                  <button type="button" data-wlmode="player">By Player</button>
                </div>
                <label class="rv-check"><input type="checkbox" id="rv-min2" checked> 2+ bets only</label>
                <input type="search" id="rv-wl-search" class="rv-search-light" placeholder="Search team or player..." aria-label="Search team or player">
              </div>
            </div>
            <div class="rv-wl-grid" id="rv-wl-grid"></div>
            <div id="rv-wl-drawer"></div>
          </div>
        </div>
      </div>
    `;

    const kpisEl = document.getElementById("rv-kpis");
    const lineCanvas = document.getElementById("rv-line-canvas");
    const lineTip = document.getElementById("rv-line-tip");
    const lineLegend = document.getElementById("rv-line-legend");
    const barsEl = document.getElementById("rv-bars");
    const hmEl = document.getElementById("rv-heatmap");
    const hmDrawer = document.getElementById("rv-hm-drawer");
    const wlGrid = document.getElementById("rv-wl-grid");
    const wlDrawer = document.getElementById("rv-wl-drawer");

    let scopedBets = [];
    let activeDates = [];
    let activeSeries = [];

    function getScoped() {
      if (state.scope === "all") return allBets;
      if (state.scope === "best") return allBets.filter(b => b.category === "lean" && b.isBest);
      return allBets.filter(b => b.category === state.scope);
    }

    function renderKpis(bets) {
      const s = summarize(bets);
      const juiceDrag = s.units110 - s.units;
      kpisEl.innerHTML = `
        <div class="rv-kpi">
          <span class="rv-kpi-l">Graded Record</span>
          <span class="rv-kpi-v">${s.w}-${s.l}</span>
          <span class="rv-kpi-s">${s.winPct.toFixed(1)}% win rate (${s.n} bets)</span>
        </div>
        <div class="rv-kpi">
          <span class="rv-kpi-l">Net Units ($100/bet)</span>
          <span class="rv-kpi-v ${s.units >= 0 ? "pos" : "neg"}">${fmtU(s.units)}</span>
          <span class="rv-kpi-s">${fmtDollar(s.units)} · ROI ${s.roi >= 0 ? "+" : ""}${s.roi.toFixed(1)}%</span>
        </div>
        <div class="rv-kpi">
          <span class="rv-kpi-l">Average Bet Price</span>
          <span class="rv-kpi-v">${fmtP(s.avgPrice)}</span>
          <span class="rv-kpi-s">Break-even: ${s.avgBe.toFixed(1)}% (actual ${(s.winPct - s.avgBe >= 0 ? "+" : "") + (s.winPct - s.avgBe).toFixed(1)} pts)</span>
        </div>
        <div class="rv-kpi">
          <span class="rv-kpi-l">What-If Flat -110</span>
          <span class="rv-kpi-v ${s.units110 >= 0 ? "gold" : "neg"}">${fmtU(s.units110)}</span>
          <span class="rv-kpi-s">${fmtDollar(s.units110)} · Juice tax ${juiceDrag >= 0 ? "-" : "+"}${Math.abs(juiceDrag).toFixed(2)}u</span>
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
        { label: "Actual Units", color: "#1A2535", tipColor: "#E2E8F0", width: 2.8, values: cumBy(b => b.units) },
        { label: "What-If Flat -110", color: "#64748B", tipColor: "#94A3B8", width: 1.8, dashed: true, values: cumBy(b => b.units110) }
      ];
      const hasBest = bets.some(b => b.isBest) && bets.some(b => !b.isBest);
      if (hasBest) {
        series.unshift({
          label: SPORT === "nfl" ? "WR Rec + Spread" : SPORT === "mlb" ? "Strikeout Unders + ML" : "Best Leans (Edge >= 0.45)",
          color: "#147A52",
          tipColor: "#34D399",
          width: 2.8,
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
        rows = [...m.entries()].map(([k, list]) => ({ key: k, label: k, list, isBest: false, ...summarize(list) }))
          .sort((a, b) => b.units - a.units);
      } else {
        const m = new Map();
        for (const b of bets) {
          const bk = priceBucket(b.price);
          if (!m.has(bk)) m.set(bk, []);
          m.get(bk).push(b);
        }
        rows = BUCKETS.filter(k => m.has(k)).map(k => ({ key: k, label: k, list: m.get(k), isBest: false, ...summarize(m.get(k)) }));
      }

      const maxAbs = Math.max(2, ...rows.map(r => Math.abs(r.units)));
      barsEl.innerHTML = rows.map(r => {
        const pct = Math.min(48, (Math.abs(r.units) / maxAbs) * 48);
        const cls = r.units >= 0 ? (r.isBest ? "best" : "pos") : "neg";
        return `
          <div class="rv-bar-row" data-bkey="${esc(r.key)}">
            <div class="rv-bar-lbl" title="${esc(r.label)}">
              ${esc(r.label)}
              <span class="rv-bar-sub">${r.w}-${r.l} (${r.winPct.toFixed(0)}%) · ${fmtP(r.avgPrice)} avg</span>
            </div>
            <div class="rv-bar-track">
              <div class="rv-bar-zero"></div>
              <div class="rv-bar-fill ${cls}" style="width:${pct.toFixed(1)}%"></div>
            </div>
            <div class="rv-bar-val ${r.units >= 0 ? "pos" : "neg"}">${fmtU(r.units)}</div>
          </div>
        `;
      }).join("");

      barsEl.querySelectorAll(".rv-bar-row").forEach(el => {
        el.addEventListener("click", () => {
          const r = rows.find(x => x.key === el.dataset.bkey);
          if (!r) return;
          state.hmSelected = { title: r.label, list: r.list, key: "bar|" + r.key };
          renderTicketDrawer(hmDrawer, r.label, r.list, () => {
            state.hmSelected = null;
            hmDrawer.innerHTML = "";
          });
          hmDrawer.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
      });
    }

    function cellColor(units, n) {
      if (!n) return "";
      const strength = clamp(Math.abs(units) / 5.5, 0.14, 0.88);
      if (units >= 0) {
        return `background:rgba(20, 122, 82, ${(strength * 0.28).toFixed(2)});color:#0C5132;`;
      }
      return `background:rgba(192, 57, 43, ${(strength * 0.26).toFixed(2)});color:#8C1D18;`;
    }

    function renderHeatmap(bets) {
      const lanesMap = new Map();
      const usedBuckets = new Set();
      for (const b of bets) {
        const bk = priceBucket(b.price);
        usedBuckets.add(bk);
        if (!lanesMap.has(b.lane)) lanesMap.set(b.lane, { list: [], byBucket: new Map() });
        const entry = lanesMap.get(b.lane);
        entry.list.push(b);
        if (!entry.byBucket.has(bk)) entry.byBucket.set(bk, []);
        entry.byBucket.get(bk).push(b);
      }
      const cols = BUCKETS.filter(bk => usedBuckets.has(bk));
      const lanes = [...lanesMap.entries()]
        .map(([lane, obj]) => ({ lane, ...obj, sum: summarize(obj.list) }))
        .sort((a, b) => b.sum.units - a.sum.units);

      const cellLookup = new Map();
      const bodyRows = lanes.map(row => {
        const tds = cols.map(bk => {
          const list = row.byBucket.get(bk) || [];
          if (!list.length) return `<td class="rv-cell empty">&mdash;</td>`;
          const s = summarize(list);
          const ck = `${row.lane}|${bk}`;
          cellLookup.set(ck, { title: `${row.lane} at ${bk}`, list });
          const sel = state.hmSelected && state.hmSelected.key === ck ? " selected" : "";
          return `<td class="rv-cell${sel}" data-ck="${esc(ck)}" style="${cellColor(s.units, s.n)}"><span class="rv-cell-u">${fmtU(s.units)}</span><span class="rv-cell-wl">${s.w}-${s.l} (${s.winPct.toFixed(0)}%)</span></td>`;
        }).join("");
        const tk = `${row.lane}|ALL`;
        cellLookup.set(tk, { title: `${row.lane} (All Prices)`, list: row.list });
        const tSel = state.hmSelected && state.hmSelected.key === tk ? " selected" : "";
        return `
          <tr>
            <td class="rv-hm-row">${esc(row.lane)}</td>
            ${tds}
            <td class="rv-cell${tSel}" data-ck="${esc(tk)}" style="${cellColor(row.sum.units, row.sum.n)}font-weight:800"><span class="rv-cell-u">${fmtU(row.sum.units)}</span><span class="rv-cell-wl">${row.sum.w}-${row.sum.l} (${row.sum.winPct.toFixed(0)}%)</span></td>
          </tr>
        `;
      }).join("");

      hmEl.innerHTML = `
        <table class="rv-hm">
          <thead>
            <tr>
              <th>Bet Type</th>
              ${cols.map(c => `<th>${esc(c)}</th>`).join("")}
              <th>Total</th>
            </tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>
      `;

      hmEl.querySelectorAll("td.rv-cell[data-ck]").forEach(td => {
        td.addEventListener("click", () => {
          const ck = td.dataset.ck;
          if (state.hmSelected && state.hmSelected.key === ck) {
            state.hmSelected = null;
            hmDrawer.innerHTML = "";
            renderHeatmap(bets);
            return;
          }
          const found = cellLookup.get(ck);
          if (!found) return;
          state.hmSelected = { key: ck, ...found };
          renderHeatmap(bets);
          renderTicketDrawer(hmDrawer, found.title, found.list, () => {
            state.hmSelected = null;
            hmDrawer.innerHTML = "";
            renderHeatmap(bets);
          });
        });
      });
    }

    function renderWinnersLeaks(bets) {
      const isTeam = state.wlMode === "team";
      const m = new Map();
      for (const b of bets) {
        const k = isTeam ? (b.team || b.player) : b.player;
        if (!k) continue;
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(b);
      }
      const q = state.search.trim().toLowerCase();
      let items = [...m.entries()].map(([k, list]) => ({
        key: k,
        label: k,
        subTeam: !isTeam && list[0].team && list[0].team !== k ? list[0].team : "",
        list,
        ...summarize(list)
      }));
      if (state.minTwo) items = items.filter(x => x.n >= 2);
      if (q) items = items.filter(x => x.label.toLowerCase().includes(q) || x.subTeam.toLowerCase().includes(q));

      const winners = items.filter(x => x.units > 0).sort((a, b) => b.units - a.units).slice(0, 10);
      const leaks = items.filter(x => x.units < 0).sort((a, b) => a.units - b.units).slice(0, 10);
      const maxWin = Math.max(1.5, ...winners.map(x => x.units));
      const maxLeak = Math.max(1.5, ...leaks.map(x => Math.abs(x.units)));

      const makeRows = (arr, kind, maxV) => arr.map(x => {
        const wPct = Math.min(100, (Math.abs(x.units) / maxV) * 100);
        const sel = state.wlSelected && state.wlSelected.key === x.key ? " selected" : "";
        return `
          <div class="rv-wl-row${sel}" data-wlkey="${esc(x.key)}">
            <div class="rv-bar-lbl" title="${esc(x.label)}">
              ${esc(x.label)}${x.subTeam ? ` <span style="color:#64748B;font-weight:600">${esc(x.subTeam)}</span>` : ""}
              <span class="rv-bar-sub">${x.w}-${x.l} (${x.winPct.toFixed(0)}%) · ${fmtP(x.avgPrice)}</span>
            </div>
            <div class="rv-wl-bar-wrap"><div class="rv-wl-bar ${kind}" style="width:${wPct.toFixed(1)}%"></div></div>
            <div class="rv-bar-val ${kind === "win" ? "pos" : "neg"}">${fmtU(x.units)}</div>
          </div>
        `;
      }).join("") || `<div class="rv-loading" style="padding:16px">No ${isTeam ? "teams" : "players"} match this filter.</div>`;

      wlGrid.innerHTML = `
        <div class="rv-wl-col">
          <div class="rv-wl-head win"><span>Top Edge Producers</span><span>${winners.length} shown</span></div>
          <div class="rv-wl-list">${makeRows(winners, "win", maxWin)}</div>
        </div>
        <div class="rv-wl-col">
          <div class="rv-wl-head leak"><span>Biggest Unit Leaks</span><span>${leaks.length} shown</span></div>
          <div class="rv-wl-list">${makeRows(leaks, "leak", maxLeak)}</div>
        </div>
      `;

      const lookup = new Map([...winners, ...leaks].map(x => [x.key, x]));
      wlGrid.querySelectorAll(".rv-wl-row").forEach(el => {
        el.addEventListener("click", () => {
          const k = el.dataset.wlkey;
          if (state.wlSelected && state.wlSelected.key === k) {
            state.wlSelected = null;
            wlDrawer.innerHTML = "";
            renderWinnersLeaks(bets);
            return;
          }
          const found = lookup.get(k);
          if (!found) return;
          state.wlSelected = found;
          renderWinnersLeaks(bets);
          renderTicketDrawer(wlDrawer, `${isTeam ? "Team" : "Player"}: ${found.label}`, found.list, () => {
            state.wlSelected = null;
            wlDrawer.innerHTML = "";
            renderWinnersLeaks(bets);
          });
        });
      });
    }

    function refreshAll() {
      scopedBets = getScoped();
      state.hmSelected = null;
      state.wlSelected = null;
      hmDrawer.innerHTML = "";
      wlDrawer.innerHTML = "";
      renderKpis(scopedBets);
      const built = buildSeries(scopedBets);
      activeDates = built.dates;
      activeSeries = built.series;
      lineLegend.innerHTML = activeSeries.map(s => `<span class="rv-leg-item">${s.dashed ? `<span class="rv-leg-dash"></span>` : `<span class="rv-leg-dot" style="background:${s.color}"></span>`}${esc(s.label)}</span>`).join("");
      drawLineChart(lineCanvas, lineTip, activeSeries, activeDates, null);
      renderBars(scopedBets);
      renderHeatmap(scopedBets);
      renderWinnersLeaks(scopedBets);
    }

    // Events
    document.querySelectorAll("#rv-scopes button").forEach(btn => {
      btn.addEventListener("click", () => {
        state.scope = btn.dataset.scope;
        document.querySelectorAll("#rv-scopes button").forEach(b => b.classList.toggle("active", b === btn));
        refreshAll();
      });
    });

    document.querySelectorAll("#rv-bar-seg button").forEach(btn => {
      btn.addEventListener("click", () => {
        state.barMode = btn.dataset.bmode;
        document.querySelectorAll("#rv-bar-seg button").forEach(b => b.classList.toggle("active", b === btn));
        renderBars(scopedBets);
      });
    });

    document.querySelectorAll("#rv-wl-seg button").forEach(btn => {
      btn.addEventListener("click", () => {
        state.wlMode = btn.dataset.wlmode;
        state.wlSelected = null;
        wlDrawer.innerHTML = "";
        document.querySelectorAll("#rv-wl-seg button").forEach(b => b.classList.toggle("active", b === btn));
        renderWinnersLeaks(scopedBets);
      });
    });

    document.getElementById("rv-min2").addEventListener("change", e => {
      state.minTwo = !!e.target.checked;
      renderWinnersLeaks(scopedBets);
    });

    document.getElementById("rv-wl-search").addEventListener("input", e => {
      state.search = e.target.value;
      renderWinnersLeaks(scopedBets);
    });

    lineCanvas.addEventListener("mousemove", e => {
      const rect = lineCanvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const pw = rect.width - 46 - 16;
      if (!activeDates.length) return;
      const idx = clamp(Math.round(((x - 46) / Math.max(1, pw)) * (activeDates.length - 1)), 0, activeDates.length - 1);
      drawLineChart(lineCanvas, lineTip, activeSeries, activeDates, idx);
    });
    lineCanvas.addEventListener("mouseleave", () => {
      drawLineChart(lineCanvas, lineTip, activeSeries, activeDates, null);
    });

    window.addEventListener("resize", () => {
      drawLineChart(lineCanvas, lineTip, activeSeries, activeDates, null);
    });

    refreshAll();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
