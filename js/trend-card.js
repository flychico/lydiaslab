/*
 * Leo Trends — Viral First Light Shareable Trend Card & 2x PNG Canvas Exporter.
 * Shared by /nfl/trends/, /nba/trends/, static /nfl/trends/<slug>/ pages, and /x-live/.
 *
 * Past results, not predictions. Never feeds any Leo model or official call.
 */
(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  /**
   * Honest 0–100 Sample & Signal Score:
   * Rewards ROI & win rate above breakeven, scaled by sample depth (n/50) and multi-season consistency.
   */
  function computeScore(t) {
    const decided = (t.w || 0) + (t.l || 0);
    if (!decided) return 0;
    const winPct = (100 * t.w) / decided;
    const roi = t.roi != null ? Number(t.roi) : (t.n ? (100 * t.u) / t.n : 0);
    const sampleFactor = Math.min(1, Math.sqrt(decided / 50));
    const edgeScore = t.market === "ml"
      ? Math.max(0, Math.min(1, (roi + 10) / 35))
      : Math.max(0, Math.min(1, (winPct - 45) / 25));
    const roiScore = Math.max(0, Math.min(1, (roi + 10) / 40));
    const seasonRatio = t.seasons > 0 ? Math.min(1, (t.seasonsUp || 0) / t.seasons) : 0.5;
    const raw = (edgeScore * 0.45 + roiScore * 0.30 + seasonRatio * 0.25) * (0.45 + 0.55 * sampleFactor) * 100;
    return Math.max(5, Math.min(99, Math.round(raw)));
  }

  function scoreColor(score) {
    if (score >= 65) return "#34D399";
    if (score >= 45) return "#C9A84C";
    return "#F87171";
  }

  function marketLabel(sport, market) {
    const sp = String(sport || "NFL").toUpperCase();
    const map = { ats: "Spread bet", ml: "Money line bet", over: "Over bet", under: "Under bet" };
    return `${sp} ${map[market] || "Spread bet"}`;
  }

  function sportIconSvg(sport) {
    const sp = String(sport || "NFL").toUpperCase();
    if (sp === "NBA") {
      return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5v19M5.2 5.2c4.2 3.8 4.2 9.8 0 13.6M18.8 5.2c-4.2 3.8-4.2 9.8 0 13.6"/></svg>';
    }
    return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><ellipse cx="12" cy="12" rx="10" ry="6.2" transform="rotate(-35 12 12)"/><path d="M9.5 14.5l5-5M10 11l1.5 1.5M12.5 8.5L14 10"/></svg>';
  }

  function sparklineSvg(curve, positive) {
    const pts = Array.isArray(curve) && curve.length >= 2 ? curve : [0, 0];
    const W = 640, H = 88, padY = 8;
    let min = Math.min(0, ...pts), max = Math.max(0, ...pts);
    if (max === min) { max += 1; min -= 1; }
    const step = W / (pts.length - 1);
    const toY = (v) => padY + ((max - v) / (max - min)) * (H - padY * 2);
    const coords = pts.map((v, i) => [+(i * step).toFixed(1), +toY(v).toFixed(1)]);
    const lineD = coords.map((c, i) => (i === 0 ? "M" : "L") + c[0] + " " + c[1]).join(" ");
    const areaD = `${lineD} L${W} ${H} L0 ${H} Z`;
    const zeroY = +toY(0).toFixed(1);
    const stroke = positive ? "#34D399" : "#F87171";
    const fillId = "trSparkGrad_" + Math.random().toString(36).slice(2, 8);
    return `<svg class="tc-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Cumulative units curve">
      <defs>
        <linearGradient id="${fillId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${stroke}" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="${stroke}" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      <line x1="0" y1="${zeroY}" x2="${W}" y2="${zeroY}" stroke="rgba(245,240,232,0.12)" stroke-dasharray="4 4" stroke-width="1"/>
      <path d="${areaD}" fill="url(#${fillId})"/>
      <path d="${lineD}" fill="none" stroke="${stroke}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }

  function ringSvg(score) {
    const col = scoreColor(score);
    const r = 22, c = 2 * Math.PI * r;
    const offset = c * (1 - Math.max(0, Math.min(100, score)) / 100);
    return `<div class="tc-ring" title="Sample and signal score (0 to 100)">
      <svg viewBox="0 0 56 56" width="56" height="56" aria-hidden="true">
        <circle cx="28" cy="28" r="${r}" fill="none" stroke="rgba(245,240,232,0.14)" stroke-width="4.5"/>
        <circle cx="28" cy="28" r="${r}" fill="none" stroke="${col}" stroke-width="4.5" stroke-linecap="round"
          stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" transform="rotate(-90 28 28)"/>
      </svg>
      <span class="tc-ring-v" style="color:${col}">${score}</span>
    </div>`;
  }

  function renderHtml(t) {
    const decided = (t.w || 0) + (t.l || 0);
    const winRate = decided ? ((100 * t.w) / decided) : 0;
    const roi = t.roi != null ? Number(t.roi) : (t.n ? (100 * t.u) / t.n : 0);
    const score = t.score != null ? t.score : computeScore(t);
    const positive = (t.u || 0) >= 0;
    const recStr = `${t.w}-${t.l}-${t.p || 0}`;
    const roiStr = `${roi >= 0 ? "+" : ""}${roi.toFixed(1)}%`;
    const wrStr = `${winRate.toFixed(1)}%`;
    const uStr = `${t.u >= 0 ? "+" : ""}${Number(t.u || 0).toFixed(1)}`;
    const l10Str = t.last10 || "0-0-0";
    const stkStr = t.streak || "None";
    const stkCls = stkStr.startsWith("W") ? "pos" : stkStr.startsWith("L") ? "neg" : "";
    const activeList = Array.isArray(t.activeGames) ? t.activeGames : [];
    const activeConflicts = Array.isArray(t.activeConflicts) ? t.activeConflicts : [];
    const conds = Array.isArray(t.conditions) && t.conditions.length ? t.conditions : ["All games in selected window."];

    const activeBanner = activeList.length
      ? `<div class="tc-active"><span class="tc-active-dot"></span><b>Active on upcoming slate:</b><div class="tc-active-pills">${activeList.slice(0, 6).map((g) => `<span class="tc-active-pill">${esc(g)}</span>`).join("")}${activeList.length > 6 ? `<span class="tc-active-more">+${activeList.length - 6} more</span>` : ""}</div></div>`
      : `<div class="tc-active empty"><b>Active on upcoming slate:</b> <span>No games fit this trend right now.</span></div>`;
    const conflictBanner = activeConflicts.length
      ? `<div style="margin-top:8px;padding:9px 12px;border-radius:10px;background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.5);color:#FEF3C7;font-size:.78rem;line-height:1.45"><b style="color:#FCD34D">&#9888; Ref Crew Conflict:</b> ${activeConflicts.slice(0, 2).map((c) => esc(c)).join(" &middot; ")} &middot; <a href="/nba/referees/" style="color:#FDE68A;font-weight:800;text-decoration:underline">Crew Analysis &rarr;</a></div>`
      : "";

    return `<div class="tc-card">
      <div class="tc-head">
        <div class="tc-head-l">
          <div class="tc-handle">@ndhorizon &middot; LEO TRENDS</div>
          <h2 class="tc-title">${esc(t.title || "Custom Trend")}</h2>
        </div>
        ${ringSvg(score)}
      </div>
      <div class="tc-mkt">${sportIconSvg(t.sport)}<span>${esc(marketLabel(t.sport, t.market))}</span></div>
      <div class="tc-stats">
        <div class="tc-stat"><b class="${positive ? "pos" : "neg"}">${esc(recStr)}</b><span>Record</span></div>
        <div class="tc-stat"><b class="${roi >= 0 ? "pos" : "neg"}">${esc(roiStr)}</b><span>ROI</span></div>
        <div class="tc-stat"><b class="${winRate >= 52.4 ? "pos" : "neg"}">${esc(wrStr)}</b><span>Win rate</span></div>
        <div class="tc-stat"><b class="${positive ? "pos" : "neg"}">${esc(uStr)}</b><span>Units</span></div>
        <div class="tc-stat"><b style="color:${scoreColor(score)}">${score}</b><span>Signal</span></div>
        <div class="tc-stat"><b class="${stkCls}">${esc(stkStr)}</b><span>Streak</span></div>
        <div class="tc-stat"><b>${esc(l10Str)}</b><span>Last 10</span></div>
        <div class="tc-stat"><b>${t.n || 0}</b><span>Games</span></div>
        <div class="tc-stat"><b>${t.seasons || 1}</b><span>Seasons</span></div>
        <div class="tc-stat"><b class="${activeList.length ? "gold" : ""}">${activeList.length ? activeList.length + " fit" : "0"}</b><span>Upcoming</span></div>
      </div>
      <div class="tc-spark-wrap">${sparklineSvg(t.curve, positive)}</div>
      <ul class="tc-conds">${conds.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
      ${activeBanner}
      ${conflictBanner}
      <div class="tc-foot">
        <span>via <b>Leo</b> &middot; ndhorizon.com</span>
        <span>Past results, not predictions</span>
      </div>
    </div>`;
  }

  /**
   * Draw crisp 1080x1080 2x PNG share card on an offscreen canvas and return a data URL.
   */
  function drawPngDataUrl(t) {
    const W = 1080, H = 1080;
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");

    const decided = (t.w || 0) + (t.l || 0);
    const winRate = decided ? ((100 * t.w) / decided) : 0;
    const roi = t.roi != null ? Number(t.roi) : (t.n ? (100 * t.u) / t.n : 0);
    const score = t.score != null ? t.score : computeScore(t);
    const positive = (t.u || 0) >= 0;
    const accent = positive ? "#34D399" : "#F87171";

    // Background (First Light Navy deep)
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#141D2A");
    bg.addColorStop(1, "#1A2535");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Top Gold Brand Bar
    ctx.fillStyle = "#C9A84C";
    ctx.fillRect(0, 0, W, 10);

    // Handle
    ctx.fillStyle = "#C9A84C";
    ctx.font = "700 26px system-ui, -apple-system, sans-serif";
    ctx.fillText("@ndhorizon  ·  LEO TRENDS", 64, 78);

    // Title (wrap up to 2 lines)
    ctx.fillStyle = "#F5F0E8";
    ctx.font = "800 48px system-ui, -apple-system, sans-serif";
    const words = String(t.title || "Custom Trend").split(/\s+/);
    let line = "", y = 144, lines = 0;
    for (const w of words) {
      const test = line ? line + " " + w : w;
      if (ctx.measureText(test).width > 790 && line) {
        ctx.fillText(line, 64, y);
        line = w; y += 58; lines++;
        if (lines >= 2) break;
      } else line = test;
    }
    if (line && lines < 2) { ctx.fillText(line, 64, y); y += 58; }

    // Score Ring top right
    const rx = W - 118, ry = 128, rr = 48;
    ctx.beginPath(); ctx.arc(rx, ry, rr, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(245,240,232,0.14)"; ctx.lineWidth = 9; ctx.stroke();
    ctx.beginPath();
    ctx.arc(rx, ry, rr, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * score) / 100);
    ctx.strokeStyle = scoreColor(score); ctx.lineWidth = 9; ctx.lineCap = "round"; ctx.stroke();
    ctx.fillStyle = scoreColor(score);
    ctx.font = "800 36px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(String(score), rx, ry + 13);
    ctx.textAlign = "left";

    // Divider 1
    let curY = Math.max(y + 12, 224);
    ctx.strokeStyle = "rgba(201,168,76,0.28)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(64, curY); ctx.lineTo(W - 64, curY); ctx.stroke();

    // Market label
    curY += 48;
    ctx.fillStyle = "rgba(245,240,232,0.82)";
    ctx.font = "700 28px system-ui, -apple-system, sans-serif";
    ctx.fillText(marketLabel(t.sport, t.market), 64, curY);

    // 2x5 KPI grid
    const activeList = Array.isArray(t.activeGames) ? t.activeGames : [];
    const stkStr = t.streak || "None";
    const rows = [
      [
        { v: `${t.w}-${t.l}-${t.p || 0}`, l: "Record", c: accent },
        { v: `${roi >= 0 ? "+" : ""}${roi.toFixed(1)}%`, l: "ROI", c: roi >= 0 ? "#34D399" : "#F87171" },
        { v: `${winRate.toFixed(1)}%`, l: "Win rate", c: winRate >= 52.4 ? "#34D399" : "#F87171" },
        { v: `${t.u >= 0 ? "+" : ""}${Number(t.u || 0).toFixed(1)}`, l: "Units", c: accent },
        { v: String(score), l: "Signal", c: scoreColor(score) },
      ],
      [
        { v: stkStr, l: "Streak", c: stkStr.startsWith("W") ? "#34D399" : stkStr.startsWith("L") ? "#F87171" : "#F5F0E8" },
        { v: t.last10 || "0-0-0", l: "Last 10", c: "#F5F0E8" },
        { v: String(t.n || 0), l: "Games", c: "#F5F0E8" },
        { v: String(t.seasons || 1), l: "Seasons", c: "#F5F0E8" },
        { v: activeList.length ? `${activeList.length} fit` : "0", l: "Upcoming", c: activeList.length ? "#E4C878" : "#F5F0E8" },
      ]
    ];
    const colW = (W - 128) / 5;
    curY += 66;
    for (const row of rows) {
      row.forEach((cell, idx) => {
        const cx = 64 + idx * colW;
        ctx.fillStyle = cell.c;
        ctx.font = "800 36px system-ui, -apple-system, sans-serif";
        ctx.fillText(cell.v, cx, curY);
        ctx.fillStyle = "rgba(245,240,232,0.58)";
        ctx.font = "600 22px system-ui, -apple-system, sans-serif";
        ctx.fillText(cell.l, cx, curY + 32);
      });
      curY += 102;
    }

    // Cumulative Units Area Sparkline
    const spX = 64, spY = curY - 12, spW = W - 128, spH = 136;
    const pts = Array.isArray(t.curve) && t.curve.length >= 2 ? t.curve : [0, 0];
    let min = Math.min(0, ...pts), max = Math.max(0, ...pts);
    if (max === min) { max += 1; min -= 1; }
    const toX = (i) => spX + (i / (pts.length - 1)) * spW;
    const toY = (v) => spY + 10 + ((max - v) / (max - min)) * (spH - 20);

    // Zero baseline
    const zy = toY(0);
    ctx.strokeStyle = "rgba(245,240,232,0.14)"; ctx.setLineDash([6, 6]); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(spX, zy); ctx.lineTo(spX + spW, zy); ctx.stroke();
    ctx.setLineDash([]);

    // Area fill
    const grad = ctx.createLinearGradient(0, spY, 0, spY + spH);
    grad.addColorStop(0, positive ? "rgba(52,211,153,0.34)" : "rgba(248,113,113,0.32)");
    grad.addColorStop(1, "rgba(26,37,53,0.02)");
    ctx.beginPath();
    pts.forEach((v, i) => { if (i === 0) ctx.moveTo(toX(i), toY(v)); else ctx.lineTo(toX(i), toY(v)); });
    ctx.lineTo(spX + spW, spY + spH); ctx.lineTo(spX, spY + spH); ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();

    // Stroke
    ctx.beginPath();
    pts.forEach((v, i) => { if (i === 0) ctx.moveTo(toX(i), toY(v)); else ctx.lineTo(toX(i), toY(v)); });
    ctx.strokeStyle = accent; ctx.lineWidth = 4.5; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.stroke();

    // Divider 2
    curY = spY + spH + 28;
    ctx.strokeStyle = "rgba(201,168,76,0.28)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(64, curY); ctx.lineTo(W - 64, curY); ctx.stroke();

    // Conditions list
    const conds = Array.isArray(t.conditions) && t.conditions.length ? t.conditions.slice(0, 6) : ["All games in selected window."];
    curY += 50;
    ctx.fillStyle = "rgba(245,240,232,0.88)";
    ctx.font = "500 28px system-ui, -apple-system, sans-serif";
    for (const c of conds) {
      ctx.fillText(c, 64, curY);
      curY += 44;
    }

    // Active banner if upcoming games fit
    if (activeList.length) {
      const boxY = H - 156;
      ctx.fillStyle = "rgba(201,168,76,0.16)";
      ctx.strokeStyle = "rgba(201,168,76,0.55)";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(64, boxY, W - 128, 56, 12); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#E4C878";
      ctx.font = "700 24px system-ui, -apple-system, sans-serif";
      const txt = "Active now: " + activeList.slice(0, 2).join("  ·  ") + (activeList.length > 2 ? ` (+${activeList.length - 2} more)` : "");
      ctx.fillText(txt.slice(0, 68), 86, boxY + 36);
    }

    // Footer
    ctx.fillStyle = "rgba(245,240,232,0.56)";
    ctx.font = "600 24px system-ui, -apple-system, sans-serif";
    ctx.fillText("via Leo  ·  ndhorizon.com", 64, H - 46);
    ctx.textAlign = "right";
    ctx.fillText("Past results, not predictions", W - 64, H - 46);
    ctx.textAlign = "left";

    return cv.toDataURL("image/png");
  }

  function downloadPng(t) {
    const url = drawPngDataUrl(t);
    const a = document.createElement("a");
    const slug = String(t.title || "leo-trend").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
    a.href = url;
    a.download = `leo-trend-${slug || "card"}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  function dataUrlToBlob(dataUrl) {
    const parts = dataUrl.split(",");
    const mime = (parts[0].match(/:(.*?);/) || [])[1] || "image/png";
    const bin = atob(parts[1]);
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return new Blob([buf], { type: mime });
  }

  function copyPngToClipboard(t) {
    if (!navigator.clipboard || typeof navigator.clipboard.write !== "function" || typeof window.ClipboardItem !== "function") {
      return Promise.resolve(false);
    }
    try {
      const blob = dataUrlToBlob(drawPngDataUrl(t));
      return navigator.clipboard.write([new window.ClipboardItem({ "image/png": blob })])
        .then(() => true)
        .catch(() => false);
    } catch (_) {
      return Promise.resolve(false);
    }
  }

  function tweetText(t) {
    const decided = (t.w || 0) + (t.l || 0);
    const wr = decided ? ((100 * t.w) / decided).toFixed(1) : "0.0";
    const mk = { ats: "ATS", ml: "ML", over: "Over", under: "Under" }[t.market] || "ATS";
    const lines = [
      `${t.title}:`,
      "",
      `${t.w}-${t.l}${t.p ? "-" + t.p : ""} ${mk} (${wr}%)`,
    ];
    if (t.activeGames && t.activeGames.length) {
      lines.push(`Active on ${t.activeGames[0]}`);
    }
    lines.push("", "Past results, not predictions.");
    return lines.join("\n");
  }

  window.LeoTrendCard = { computeScore, renderHtml, drawPngDataUrl, downloadPng, copyPngToClipboard, tweetText };
})();
