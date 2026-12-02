/* Shared interactive helpers for NFL (/nfl/stats/), NBA (/nba/stats/), and MLB (/stats/).
   Provides collision-free SVG team scatter map with hover tooltips and diverging rating bars. */
(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  /** Centered diverging horizontal bar + formatted number. */
  function ratingBar(val, maxAbs, text, invertGood) {
    if (val == null || !Number.isFinite(val)) return '<span class="val-dim">—</span>';
    const pct = Math.min(50, Math.round((Math.abs(val) / (maxAbs || 1)) * 50));
    const good = invertGood ? val < 0 : val > 0;
    const bad = invertGood ? val > 0 : val < 0;
    const cls = good ? "pos" : bad ? "neg" : "";
    const txtCls = good ? "val-pos" : bad ? "val-neg" : "val-dim";
    return `<span class="bar-cell">` +
      `<span class="bar-track" aria-hidden="true">` +
        `<span class="bar-mid"></span>` +
        (pct > 0 ? `<span class="bar-fill ${cls}" style="width:${pct}%"></span>` : "") +
      `</span>` +
      `<span class="bar-num ${txtCls}">${esc(text)}</span>` +
    `</span>`;
  }

  /** Format signed number to fixed decimals. */
  function signed(v, dp) {
    if (v == null || !Number.isFinite(v)) return "—";
    const s = v.toFixed(dp == null ? 1 : dp);
    return v > 0 ? "+" + s : s;
  }

  /**
   * Render a crisp, collision-avoiding SVG team scatter map with floating tooltip.
   *
   * opts:
   *  - host: HTMLElement (the .map-stage element)
   *  - captionEl: HTMLElement (optional caption element)
   *  - teams: Array of objects with { id, abbr, name, record, logo, url, group, extraLabel, extraVal, ... }
   *  - xAxis: { key, label, fmt, invert }
   *  - yAxis: { key, label, fmt, invert }
   *  - activeGroup: "ALL" or group value to highlight (others softly dimmed)
   *  - quadrants: [topRight, topLeft, bottomRight, bottomLeft]
   */
  function renderTeamMap(opts) {
    const host = opts.host;
    if (!host) return;
    const { teams, xAxis, yAxis, activeGroup, quadrants } = opts;
    const pts = teams
      .map(t => ({ t, x: Number(t[xAxis.key]), y: Number(t[yAxis.key]) }))
      .filter(p => Number.isFinite(p.x) && Number.isFinite(p.y));

    if (!pts.length) {
      host.innerHTML = '<div class="stats-empty">Not enough data to plot these axes yet.</div>';
      return;
    }

    const W = Math.max(320, Math.round(host.clientWidth || 1080));
    const narrow = W < 560;
    const H = Math.round(narrow ? Math.max(360, W * 0.96) : Math.min(540, Math.max(430, W * 0.48)));
    const L = narrow ? 28 : 36;
    const R = L / 2;
    const padL = narrow ? 46 : 62;
    const padR = R + 16;
    const padT = R + 22;
    const padB = narrow ? 46 : 52;

    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const xMinRaw = Math.min(...xs), xMaxRaw = Math.max(...xs);
    const yMinRaw = Math.min(...ys), yMaxRaw = Math.max(...ys);
    const xPad = ((xMaxRaw - xMinRaw) || 1) * 0.08;
    const yPad = ((yMaxRaw - yMinRaw) || 1) * 0.10;
    const xmin = xMinRaw - xPad, xmax = xMaxRaw + xPad;
    const ymin = yMinRaw - yPad, ymax = yMaxRaw + yPad;

    // Higher on screen / further right ALWAYS means "better" when invert=true.
    const mapX = v => {
      const frac = (v - xmin) / ((xmax - xmin) || 1);
      const u = xAxis.invert ? (1 - frac) : frac;
      return padL + u * (W - padL - padR);
    };
    const mapY = v => {
      const frac = (v - ymin) / ((ymax - ymin) || 1);
      const u = yAxis.invert ? frac : (1 - frac);
      return padT + u * (H - padT - padB);
    };

    const xAvg = xs.reduce((s, v) => s + v, 0) / xs.length;
    const yAvg = ys.reduce((s, v) => s + v, 0) / ys.length;
    const xMid = mapX(xAvg);
    const yMid = mapY(yAvg);

    // Build initial positions and run deterministic collision-avoidance passes
    const nodes = pts.map(p => {
      const tx = mapX(p.x), ty = mapY(p.y);
      return { ...p, tx, ty, cx: tx, cy: ty };
    });
    const minDist = L * 0.94;
    for (let iter = 0; iter < 28; iter++) {
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i], b = nodes[j];
          let dx = b.cx - a.cx, dy = b.cy - a.cy;
          let d = Math.hypot(dx, dy);
          if (d < 0.01) { dx = 1; dy = (i % 2 ? 0.6 : -0.6); d = Math.hypot(dx, dy); }
          if (d < minDist) {
            const push = (minDist - d) * 0.52;
            const ux = dx / d, uy = dy / d;
            a.cx -= ux * push; a.cy -= uy * push;
            b.cx += ux * push; b.cy += uy * push;
          }
        }
      }
      // Gently pull back toward true coordinates & clamp within plot box
      for (const n of nodes) {
        n.cx += (n.tx - n.cx) * 0.08;
        n.cy += (n.ty - n.cy) * 0.08;
        n.cx = Math.max(padL + R * 0.6, Math.min(W - padR - R * 0.3, n.cx));
        n.cy = Math.max(padT + R * 0.6, Math.min(H - padB - R * 0.6, n.cy));
      }
    }

    // Subtle ticks (4 steps per axis)
    const ticks = [];
    for (let i = 0; i <= 4; i++) {
      const frac = i / 4;
      const vx = xAxis.invert ? xmax - frac * (xmax - xmin) : xmin + frac * (xmax - xmin);
      const vy = yAxis.invert ? ymin + frac * (ymax - ymin) : ymax - frac * (ymax - ymin);
      const tx = padL + frac * (W - padL - padR);
      const ty = padT + frac * (H - padT - padB);
      ticks.push(
        `<line x1="${tx.toFixed(1)}" y1="${padT}" x2="${tx.toFixed(1)}" y2="${H - padB}" stroke="rgba(26,37,53,.05)"/>`,
        `<line x1="${padL}" y1="${ty.toFixed(1)}" x2="${W - padR}" y2="${ty.toFixed(1)}" stroke="rgba(26,37,53,.05)"/>`,
        `<text class="map-tick" x="${tx.toFixed(1)}" y="${H - padB + 16}" text-anchor="middle">${esc(xAxis.fmt(vx))}</text>`,
        `<text class="map-tick" x="${padL - 8}" y="${(ty + 3.5).toFixed(1)}" text-anchor="end">${esc(yAxis.fmt(vy))}</text>`
      );
    }

    const q = quadrants || ["Elite · Both Ends", "Strong Top-Left", "Strong Bottom-Right", "Rebuilding"];
    const xLabel = xAxis.label + (xAxis.invert ? " (lower →)" : " →");
    const yLabel = yAxis.label + (yAxis.invert ? " (lower ↑)" : " ↑");

    const tethers = nodes.map(n => {
      const shift = Math.hypot(n.cx - n.tx, n.cy - n.ty);
      if (shift < 6) return "";
      return `<line x1="${n.tx.toFixed(1)}" y1="${n.ty.toFixed(1)}" x2="${n.cx.toFixed(1)}" y2="${n.cy.toFixed(1)}" stroke="rgba(26,37,53,.24)" stroke-width="1"/>` +
             `<circle cx="${n.tx.toFixed(1)}" cy="${n.ty.toFixed(1)}" r="2.3" fill="rgba(26,37,53,.42)"/>`;
    }).join("");

    // Draw dimmed nodes first so active nodes sit on top
    const ordered = nodes.slice().sort((a, b) => {
      const da = activeGroup && activeGroup !== "ALL" && a.t.group !== activeGroup ? 0 : 1;
      const db = activeGroup && activeGroup !== "ALL" && b.t.group !== activeGroup ? 0 : 1;
      return da - db;
    });

    const logoSvg = ordered.map((n, idx) => {
      const dim = activeGroup && activeGroup !== "ALL" && n.t.group !== activeGroup;
      const imgSize = Math.round(L * 0.78);
      return `<g class="map-node${dim ? " dimmed" : ""}" data-idx="${idx}" tabindex="0" role="button" aria-label="${esc(n.t.name)}">` +
        `<circle class="node-ring" cx="${n.cx.toFixed(1)}" cy="${n.cy.toFixed(1)}" r="${(R + 1).toFixed(1)}"/>` +
        `<image href="${esc(n.t.logo)}" x="${(n.cx - imgSize / 2).toFixed(1)}" y="${(n.cy - imgSize / 2).toFixed(1)}" width="${imgSize}" height="${imgSize}" preserveAspectRatio="xMidYMid meet"/>` +
      `</g>`;
    }).join("");

    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const trW = Math.max(0, (W - padR) - xMid);
    const trH = Math.max(0, yMid - padT);

    host.innerHTML =
      `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(xAxis.label)} vs ${esc(yAxis.label)} team scatter map">` +
        `<rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" rx="10" fill="rgba(245,240,232,.46)" stroke="rgba(222,212,194,.9)"/>` +
        `<rect x="${xMid.toFixed(1)}" y="${padT}" width="${trW.toFixed(1)}" height="${trH.toFixed(1)}" fill="rgba(47,110,74,.055)"/>` +
        ticks.join("") +
        `<line x1="${xMid.toFixed(1)}" y1="${padT}" x2="${xMid.toFixed(1)}" y2="${H - padB}" stroke="rgba(26,37,53,.28)" stroke-dasharray="4 4"/>` +
        `<line x1="${padL}" y1="${yMid.toFixed(1)}" x2="${W - padR}" y2="${yMid.toFixed(1)}" stroke="rgba(26,37,53,.28)" stroke-dasharray="4 4"/>` +
        `<text class="map-qd elite" x="${W - padR - 10}" y="${padT + 17}" text-anchor="end">${esc(q[0])}</text>` +
        `<text class="map-qd" x="${padL + 10}" y="${padT + 17}" text-anchor="start">${esc(q[1])}</text>` +
        `<text class="map-qd" x="${W - padR - 10}" y="${H - padB - 9}" text-anchor="end">${esc(q[2])}</text>` +
        `<text class="map-qd" x="${padL + 10}" y="${H - padB - 9}" text-anchor="start">${esc(q[3])}</text>` +
        `<text class="map-axl" x="${(padL + plotW / 2).toFixed(1)}" y="${H - 10}" text-anchor="middle">${esc(xLabel)}</text>` +
        `<text class="map-axl" x="14" y="${(padT + plotH / 2).toFixed(1)}" text-anchor="middle" transform="rotate(-90 14 ${(padT + plotH / 2).toFixed(1)})">${esc(yLabel)}</text>` +
        tethers +
        logoSvg +
      `</svg>` +
      `<div class="map-tip" aria-live="polite"></div>`;

    if (opts.captionEl) {
      opts.captionEl.innerHTML =
        `<span>Dashed lines mark the league average (<b>${esc(xAxis.fmt(xAvg))}</b> · <b>${esc(yAxis.fmt(yAvg))}</b>). Top-right shaded corner = best on both axes.</span>` +
        `<span>Hover or tap any logo for exact stats · click to open team page</span>`;
    }

    // Wire floating hover / focus / tap tooltip
    const tip = host.querySelector(".map-tip");
    let pinnedIdx = null;

    function showTip(idx) {
      const n = ordered[idx];
      if (!n || !tip) return;
      const t = n.t;
      tip.innerHTML =
        `<div class="map-tip-head">` +
          `<img src="${esc(t.logo)}" alt="">` +
          `<div><div class="map-tip-name">${esc(t.name)}</div><div class="map-tip-rec">${esc(t.record)}${t.division ? " · " + esc(t.division) : ""}</div></div>` +
        `</div>` +
        `<div class="map-tip-rows">` +
          `<div class="map-tip-row"><span>${esc(xAxis.label)}</span><b>${esc(xAxis.fmt(n.x))}</b></div>` +
          `<div class="map-tip-row"><span>${esc(yAxis.label)}</span><b>${esc(yAxis.fmt(n.y))}</b></div>` +
          (t.extraLabel ? `<div class="map-tip-row"><span>${esc(t.extraLabel)}</span><b>${esc(t.extraVal)}</b></div>` : "") +
        `</div>` +
        (t.url ? `<div class="map-tip-foot">Click logo for team profile →</div>` : "");

      const svgRect = host.querySelector("svg").getBoundingClientRect();
      const scaleX = svgRect.width / W;
      const scaleY = svgRect.height / H;
      const px = n.cx * scaleX;
      const py = n.cy * scaleY;
      const tipW = 235;
      let left = px + 22;
      if (left + tipW > host.clientWidth - 6) left = Math.max(6, px - tipW - 22);
      let top = py - 44;
      if (top < 6) top = 6;
      if (top + 132 > host.clientHeight) top = Math.max(6, host.clientHeight - 138);

      tip.style.left = left.toFixed(0) + "px";
      tip.style.top = top.toFixed(0) + "px";
      tip.classList.add("show");
    }

    function hideTip() {
      if (tip) tip.classList.remove("show");
      host.querySelectorAll(".map-node.active").forEach(el => el.classList.remove("active"));
    }

    host.querySelectorAll(".map-node").forEach(el => {
      const idx = Number(el.dataset.idx);
      const t = ordered[idx].t;
      el.addEventListener("mouseenter", () => {
        el.classList.add("active");
        showTip(idx);
      });
      el.addEventListener("mouseleave", () => {
        if (pinnedIdx !== idx) {
          el.classList.remove("active");
          hideTip();
        }
      });
      el.addEventListener("focus", () => { el.classList.add("active"); showTip(idx); });
      el.addEventListener("blur", () => { el.classList.remove("active"); hideTip(); });
      el.addEventListener("click", ev => {
        ev.stopPropagation();
        const isTouch = window.matchMedia && window.matchMedia("(hover: none)").matches;
        if (isTouch && pinnedIdx !== idx) {
          pinnedIdx = idx;
          host.querySelectorAll(".map-node.active").forEach(x => x.classList.remove("active"));
          el.classList.add("active");
          showTip(idx);
          return;
        }
        if (t.url) window.location.href = t.url;
      });
    });

    host.onclick = () => { pinnedIdx = null; hideTip(); };
  }

  window.LeoStats = { esc, ratingBar, signed, renderTeamMap };
})();
