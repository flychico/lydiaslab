/* One-tap X / Twitter Card Image + Automated Live Prop Text Share Sheet.
   Renders a crisp 2x Retina First Light PNG of any NBA or NFL scoreboard card
   directly on HTML5 Canvas (zero external libraries) and writes a compliant,
   under-280-char X post summarizing the game, official player props, and
   whether they are on track / cashed / trailing. Display only. */
(function () {
  "use strict";

  const FONT_SANS = '"Onest", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const FONT_SERIF = '"EB Garamond", Georgia, serif';

  const C = {
    canvasBg: "#F5F0E8",
    cardBg: "#FFFFFF",
    tileBg: "#F7F4EE",
    propBg: "#FFFDF7",
    border: "#E5DEC9",
    gold: "#C9A84C",
    goldDeep: "#7A5D14",
    navy: "#1A2535",
    ink: "#1E1B16",
    muted: "#6B6255",
    good: "#1F6E43",
    goodBg: "#E3F4EA",
    solidGoodBg: "#1F6E43",
    warn: "#8A5A00",
    warnBg: "#FEF3D6",
    bad: "#A63A2E",
    badBg: "#FBE8E6",
    live: "#B42318",
    liveBg: "#FEECEB",
    navyBg: "#EBF0F6"
  };

  function injectStyles() {
    if (document.getElementById("leo-card-share-css")) return;
    const st = document.createElement("style");
    st.id = "leo-card-share-css";
    st.textContent = `
      .card-foot-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:auto;padding-top:4px}
      .card-foot-row .card-cta{margin-top:0;padding-top:0;flex:1;min-width:0}
      .card-share-btn{
        display:inline-flex;align-items:center;gap:5px;flex-shrink:0;
        background:#1A2535;color:#F5F0E8;border:1px solid #1A2535;border-radius:999px;
        padding:6px 12px;font-family:inherit;font-size:.73rem;font-weight:800;letter-spacing:.02em;
        cursor:pointer;transition:transform .12s,background .12s,border-color .12s;white-space:nowrap;
      }
      .card-share-btn:hover{background:#25354B;border-color:#C9A84C;transform:translateY(-1px)}
      .card-share-btn svg{width:12px;height:12px;fill:currentColor;display:block}
      .lcs-backdrop{
        position:fixed;inset:0;z-index:9999;background:rgba(20,29,41,.72);
        backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;
        padding:14px;overflow-y:auto;-webkit-overflow-scrolling:touch;
      }
      .lcs-modal{
        background:#FFFDF9;border:1px solid #E5DEC9;border-top:3px solid #C9A84C;
        border-radius:20px;width:100%;max-width:560px;max-height:94vh;overflow-y:auto;
        box-shadow:0 24px 64px rgba(15,23,42,.35);padding:18px 20px 20px;
        color:#1E1B16;font-family:${FONT_SANS};
      }
      .lcs-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}
      .lcs-title{margin:0;font-family:${FONT_SERIF};font-size:1.45rem;font-weight:600;color:#1A2535;line-height:1.15}
      .lcs-sub{font-size:.74rem;color:#6B6255;margin:2px 0 0}
      .lcs-close{
        width:34px;height:34px;padding:0;line-height:1;border-radius:999px;border:1px solid #DFD6C3;background:#F5F0E8;
        color:#1A2535;font-size:1.2rem;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;
      }
      .lcs-close:hover{background:#1A2535;color:#F5F0E8}
      .lcs-preview-wrap{
        background:#F5F0E8;border:1px solid #E5DEC9;border-radius:14px;padding:10px;
        text-align:center;margin-bottom:14px;
      }
      .lcs-preview-img{
        display:block;width:100%;max-height:360px;object-fit:contain;border-radius:10px;margin:0 auto;
      }
      .lcs-preview-hint{font-size:.7rem;color:#6B6255;margin:6px 0 0}
      .lcs-label-row{display:flex;justify-content:space-between;align-items:center;margin-bottom:5px}
      .lcs-label{font-size:.7rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#7A5D14}
      .lcs-count{font-size:.72rem;font-weight:800;color:#1F6E43;font-variant-numeric:tabular-nums}
      .lcs-count.over{color:#A63A2E}
      .lcs-text{
        width:100%;box-sizing:border-box;min-height:112px;resize:vertical;
        border:1.5px solid #D8CEB8;border-radius:12px;padding:10px 12px;
        font-family:inherit;font-size:.86rem;line-height:1.45;color:#1A2535;background:#fff;
      }
      .lcs-text:focus{outline:none;border-color:#1A2535;box-shadow:0 0 0 3px rgba(201,168,76,.22)}
      .lcs-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px}
      .lcs-btn{
        display:inline-flex;align-items:center;justify-content:center;gap:6px;
        border-radius:11px;padding:10px 14px;font-family:inherit;font-size:.82rem;font-weight:800;
        cursor:pointer;border:1px solid #DFD6C3;background:#F5F0E8;color:#1A2535;text-decoration:none;
        transition:filter .12s,transform .12s;
      }
      .lcs-btn:hover{filter:brightness(.97);transform:translateY(-1px);text-decoration:none}
      .lcs-btn.primary{background:#1A2535;border-color:#1A2535;color:#F5F0E8;grid-column:1 / -1}
      .lcs-btn.gold{background:#C9A84C;border-color:#C9A84C;color:#141D29}
      .lcs-btn.full{grid-column:1 / -1}
      .lcs-toast{
        margin-top:10px;font-size:.78rem;font-weight:700;color:#1F6E43;background:#E3F4EA;
        border:1px solid #B7E4C7;border-radius:10px;padding:8px 11px;display:none;
      }
      .lcs-toast.show{display:block}
      .lcs-toast.err{color:#A63A2E;background:#FBE8E6;border-color:#F5C2C7}
      @media(max-width:520px){
        .lcs-modal{padding:14px 14px 16px;border-radius:16px}
        .lcs-actions{grid-template-columns:1fr}
        .lcs-btn.primary{grid-column:auto}
      }
    `;
    document.head.appendChild(st);
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function cleanClock(clk) {
    // Remove hyphen dashes inside X post text per Leo post rules ("8:18 - 1st" -> "8:18 1st")
    return String(clk || "").replace(/\s*[-–—]\s*/g, " ").replace(/\s+/g, " ").trim();
  }

  function shortPlayer(name) {
    const parts = String(name || "").trim().split(/\s+/);
    if (parts.length < 2) return name || "";
    return parts[0][0] + ". " + parts.slice(1).join(" ");
  }

  function sanitizeBoxLabel(label) {
    const s = String(label || "");
    if (/draftkings|sportsbook|vegas|fanduel|books/i.test(s)) return "THE LINE";
    return s.toUpperCase();
  }

  function statusCategory(p) {
    const st = String(p.status || "pre").toLowerCase();
    if (st === "won" || st === "cashed" || st === "scored") return "hit";
    if (st === "holding") return "ontrack";
    if (st === "lost" || st === "busted" || st === "missed") return "miss";
    if (st === "close") return "watch";
    if (st === "push" || st === "void") return "neutral";
    if (st === "live") return "live";
    return "pre";
  }

  function buildVerdict(props, state, sport) {
    const n = props.length;
    if (!n) {
      return sport === "nfl"
        ? "Set before kickoff, graded in public."
        : "Set before tip, graded in public.";
    }
    const cats = props.map(statusCategory);
    const hits = cats.filter(x => x === "hit").length;
    const onTrack = cats.filter(x => x === "ontrack").length;
    const misses = cats.filter(x => x === "miss").length;
    const watches = cats.filter(x => x === "watch").length;
    const live = cats.filter(x => x === "live").length;
    const good = hits + onTrack;

    if (state === "post") {
      if (hits === n) return (n === 2 ? "Both official props hit." : hits + " of " + n + " official props hit.") + " Graded in public.";
      if (hits === 0 && misses === n) return "Finished 0 of " + n + " on official props. Every miss stays on the record.";
      return "Final: " + hits + " of " + n + " official props hit. Graded in public.";
    }
    if (state === "in") {
      if (hits === n) return (n === 2 ? "Both props already cashed." : "All " + n + " props cashed.") + " Set before tip.";
      if (good === n) {
        if (hits > 0) return hits + " cashed, " + onTrack + " on track. " + (n === 2 ? "Both" : "All " + n) + " looking good.";
        return (n === 1 ? "On track right now." : n + " of " + n + " on track right now.") + " Tracked live.";
      }
      if (hits > 0 && misses === 0) return hits + " cashed, " + (n - hits) + " still live. Tracked in real time.";
      if (good > 0 && (watches > 0 || misses > 0)) {
        const bits = [];
        if (hits) bits.push(hits + " cashed");
        if (onTrack) bits.push(onTrack + " on track");
        if (watches) bits.push(watches + " to watch");
        if (misses) bits.push(misses + " missed");
        return bits.join(", ") + ".";
      }
      if (misses === n) return "Rough bounce so far, " + misses + " of " + n + " missed. Graded in public.";
      if (live > 0) return "Tracking live now. Set before " + (sport === "nfl" ? "kickoff." : "tip.");
      return "Tracking live now.";
    }
    return "Locked before " + (sport === "nfl" ? "kickoff" : "tip") + ". Tracking live.";
  }

  function expandTeamCodes(text, away, home) {
    let s = String(text || "");
    if (away && away.abbr && away.nick) {
      s = s.replace(new RegExp("\\b" + away.abbr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "g"), away.nick);
    }
    if (home && home.abbr && home.nick) {
      s = s.replace(new RegExp("\\b" + home.abbr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "g"), home.nick);
    }
    return s;
  }

  function buildTweetText(d) {
    const away = d.away || {}, home = d.home || {};
    const aName = away.nick || away.name || away.abbr || "";
    const hName = home.nick || home.name || home.abbr || "";
    const props = Array.isArray(d.props) ? d.props : [];
    const state = d.state || "pre";
    const clk = cleanClock(d.clock);

    // Header line (full team names, zero dashes)
    let head = "";
    if (state === "in" && away.score != null && home.score != null) {
      head = aName + " " + away.score + ", " + hName + " " + home.score + (clk ? " (" + clk + ")" : " (Live)");
    } else if (state === "post" && away.score != null && home.score != null) {
      head = "Final: " + aName + " " + away.score + ", " + hName + " " + home.score;
    } else {
      head = aName + " at " + hName + (d.time ? " (" + d.time + ")" : "");
    }

    if (props.length) {
      const renderLines = (compact) => {
        const title = "Leo Official Props:";
        const lines = props.map(p => {
          const nm = compact ? shortPlayer(p.player) : p.player;
          const call = p.callText || "";
          if (state === "pre" || (!p.statText && !p.label)) {
            return nm + " " + call + (p.leoText && !compact ? " (" + p.leoText + ")" : "");
          }
          if (p.kind === "td") {
            const detail = p.clock && p.status === "scored" ? " (" + cleanClock(p.clock) + ")" : "";
            return nm + " " + call + ": " + cleanClock(p.label || p.statText) + detail;
          }
          const lbl = p.label ? " (" + cleanClock(p.label) + ")" : "";
          return nm + " " + call + ": " + p.statText + lbl;
        });
        const verdict = buildVerdict(props, state, d.sport);
        return head + "\n\n" + title + "\n" + lines.join("\n") + "\n\n" + verdict;
      };

      let txt = renderLines(false);
      if (txt.length > 276) txt = renderLines(true);
      if (txt.length > 276) {
        const lines = props.map(p => {
          const nm = shortPlayer(p.player);
          if (p.kind === "td") return nm + " " + (p.callText || "") + ": " + cleanClock(p.label || p.statText || "");
          const lbl = p.label ? " (" + cleanClock(p.label) + ")" : "";
          return nm + " " + (p.callText || "") + (p.statText ? ": " + p.statText + lbl : "");
        });
        txt = head + "\n\n" + lines.join("\n");
      }
      return txt.slice(0, 278);
    }

    // No official props on this game: clean game read summary (never hypes a no-call!)
    const aPct = Number(away.leoPct), hPct = Number(home.leoPct);
    const favName = aPct >= hPct ? aName : hName;
    const favPct = Math.max(aPct || 0, hPct || 0);
    const parts = [head];
    if (favPct > 0) {
      let line = "Leo gives the " + favName + " " + Math.round(favPct) + "% to win.";
      if (d.officialCallSummary) line += " Official call: " + expandTeamCodes(d.officialCallSummary, away, home) + ".";
      parts.push(line);
    }
    parts.push(d.sport === "nfl" ? "Set before kickoff, graded in public." : "Set before tip, graded in public.");
    return parts.join("\n\n").slice(0, 278);
  }

  function buildReplyLink(d) {
    const raw = d.matchupUrl || window.location.href;
    let u;
    try { u = new URL(raw, window.location.origin); } catch (e) { return raw; }
    const dt = String(d.date || "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(dt)) u.searchParams.set("d", dt.slice(5, 7) + dt.slice(8, 10));
    return u.toString();
  }

  /* ---------------- 2x RETINA CANVAS RENDERER ---------------- */

  function loadImage(url) {
    return new Promise((resolve) => {
      if (!url) return resolve(null);
      const img = new Image();
      img.crossOrigin = "anonymous";
      const timer = setTimeout(() => resolve(null), 3500);
      img.onload = () => { clearTimeout(timer); resolve(img); };
      img.onerror = () => { clearTimeout(timer); resolve(null); };
      img.src = url;
    });
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function drawPill(ctx, text, x, y, opts) {
    const fs = opts.fontSize || 22;
    const padX = opts.padX || 18;
    const h = opts.height || 40;
    ctx.font = "800 " + fs + "px " + FONT_SANS;
    const tw = ctx.measureText(text).width;
    const dotW = opts.dot ? 16 : 0;
    const w = tw + padX * 2 + dotW;
    const rx = opts.alignRight ? x - w : x;
    roundRect(ctx, rx, y, w, h, h / 2);
    ctx.fillStyle = opts.bg;
    ctx.fill();
    if (opts.border) {
      ctx.strokeStyle = opts.border;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    let tx = rx + padX;
    if (opts.dot) {
      ctx.beginPath();
      ctx.arc(tx + 5, y + h / 2, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = opts.dot;
      ctx.fill();
      tx += 16;
    }
    ctx.fillStyle = opts.color;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(text, tx, y + h / 2 + 1);
    return { x: rx, w };
  }

  function pillColorsForStatus(status) {
    const s = String(status || "pre").toLowerCase();
    if (s === "won" || s === "cashed" || s === "scored") return { bg: C.solidGoodBg, color: "#FFFFFF" };
    if (s === "holding") return { bg: C.goodBg, color: C.good };
    if (s === "close") return { bg: C.warnBg, color: C.warn };
    if (s === "lost" || s === "busted" || s === "missed") return { bg: C.badBg, color: C.bad };
    if (s === "live") return { bg: C.navyBg, color: C.navy };
    return { bg: "#ECE6D8", color: C.muted };
  }

  function wrapText(ctx, text, maxW, maxLines) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = "";
    for (const w of words) {
      const test = cur ? cur + " " + w : w;
      if (ctx.measureText(test).width <= maxW) cur = test;
      else {
        if (cur) lines.push(cur);
        cur = w;
        if (maxLines && lines.length >= maxLines - 1) break;
      }
    }
    if (cur) lines.push(cur);
    return maxLines ? lines.slice(0, maxLines) : lines;
  }

  async function renderCardPng(d) {
    if (document.fonts && document.fonts.ready) {
      try { await document.fonts.ready; } catch (e) {}
    }
    const [awayImg, homeImg, brandImg] = await Promise.all([
      loadImage(d.away && d.away.logo),
      loadImage(d.home && d.home.logo),
      loadImage("/brand/logos/ndh-icon-gold.svg")
    ]);

    const W = 1080;
    const padOuter = 32;
    const cardX = padOuter;
    const cardW = W - padOuter * 2;
    const innerX = cardX + 40;
    const innerW = cardW - 80;

    const props = Array.isArray(d.props) ? d.props : [];
    const boxes = Array.isArray(d.boxes) ? d.boxes.slice(0, 3) : [];
    const hasEns = d.ensAwayPct != null && d.ensHomePct != null;
    const hasLiveProps = props.some(p => p.statText || (p.status && p.status !== "pre"));

    // Calculate dynamic height precisely so zero empty gaps or clipped elements
    const propRowH = hasLiveProps ? 104 : 64;
    const propBoxH = props.length ? (66 + props.length * propRowH + 14) : 0;
    const boxesH = boxes.length ? 164 : 0;
    const ensH = hasEns ? 38 : 0;
    const totalCardH =
      20 +          // top stripe + top breathing
      92 +          // header row (time/venue + badges)
      224 +         // 2 team tiles
      84 + ensH +   // win chance bar + optional ensemble
      (boxesH ? boxesH + 22 : 0) +
      (propBoxH ? propBoxH + 24 : 0) +
      88;           // Leo editorial footer

    const H = totalCardH + padOuter * 2;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // 1. Warm ivory outer canvas
    ctx.fillStyle = C.canvasBg;
    ctx.fillRect(0, 0, W, H);

    // 2. Main First Light card with soft shadow
    ctx.save();
    ctx.shadowColor = "rgba(26, 37, 53, 0.12)";
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, cardX, padOuter, cardW, totalCardH, 34);
    ctx.fillStyle = C.cardBg;
    ctx.fill();
    ctx.restore();

    roundRect(ctx, cardX, padOuter, cardW, totalCardH, 34);
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 2;
    ctx.stroke();

    // 3. Top split navy/gold accent bar clipped to card top
    ctx.save();
    roundRect(ctx, cardX, padOuter, cardW, totalCardH, 34);
    ctx.clip();
    const awayPctNum = Number(d.away && d.away.leoPct);
    const splitFrac = Number.isFinite(awayPctNum) && awayPctNum > 0 && awayPctNum < 100 ? awayPctNum / 100 : 0.5;
    ctx.fillStyle = C.navy;
    ctx.fillRect(cardX, padOuter, cardW * splitFrac, 12);
    ctx.fillStyle = C.gold;
    ctx.fillRect(cardX + cardW * splitFrac, padOuter, cardW * (1 - splitFrac), 12);
    ctx.restore();

    let y = padOuter + 36;

    // 4. Header row: Time + Venue on left, Status + Props pills on right
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = C.navy;
    ctx.font = "800 32px " + FONT_SANS;
    ctx.fillText(d.time || "", innerX, y);
    ctx.fillStyle = C.muted;
    ctx.font = "500 23px " + FONT_SANS;
    ctx.fillText(String(d.venue || "").slice(0, 34), innerX, y + 40);

    let rx = innerX + innerW;
    if (d.state === "in") {
      if (d.clock) {
        ctx.font = "800 24px " + FONT_SANS;
        ctx.fillStyle = C.live;
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        const clkTxt = String(d.clock);
        ctx.fillText(clkTxt, rx, y + 26);
        rx -= ctx.measureText(clkTxt).width + 14;
      }
      const lp = drawPill(ctx, "LIVE", rx, y + 6, {
        bg: C.liveBg, color: C.live, dot: C.live, alignRight: true, fontSize: 22, height: 42, padX: 16
      });
      rx = lp.x - 12;
    } else if (d.state === "post") {
      const fp = drawPill(ctx, "FINAL", rx, y + 6, {
        bg: "#ECE6D8", color: C.navy, alignRight: true, fontSize: 22, height: 42, padX: 18
      });
      rx = fp.x - 12;
    } else {
      const pp = drawPill(ctx, "PREGAME", rx, y + 6, {
        bg: C.tileBg, color: C.muted, border: C.border, alignRight: true, fontSize: 21, height: 42, padX: 16
      });
      rx = pp.x - 12;
    }
    if (props.length) {
      drawPill(ctx, props.length + (props.length === 1 ? " Prop" : " Props"), rx, y + 6, {
        bg: C.propBg, color: C.goldDeep, border: C.gold, alignRight: true, fontSize: 22, height: 42, padX: 16
      });
    }

    y += 92;

    // 5. Team Rows
    const drawTeamTile = (tm, img, ty) => {
      const rowH = 98;
      roundRect(ctx, innerX, ty, innerW, rowH, 22);
      ctx.fillStyle = C.tileBg;
      ctx.fill();

      // White logo badge
      const lx = innerX + 16, ly = ty + 13, ls = 72;
      roundRect(ctx, lx, ly, ls, ls, 18);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
      ctx.strokeStyle = "#ECE6D8";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      if (img) {
        const pad = 8;
        ctx.drawImage(img, lx + pad, ly + pad, ls - pad * 2, ls - pad * 2);
      } else {
        ctx.fillStyle = C.navy;
        ctx.font = "800 24px " + FONT_SANS;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(tm.abbr || "", lx + ls / 2, ly + ls / 2 + 1);
      }

      // Team name
      ctx.fillStyle = C.navy;
      ctx.font = "800 34px " + FONT_SANS;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(tm.name || tm.abbr || "", lx + ls + 22, ty + rowH / 2 + 1);

      // Right side: score (if live/final) OR ML + Leo %
      ctx.textAlign = "right";
      if ((d.state === "in" || d.state === "post") && tm.score != null && tm.score !== "") {
        ctx.fillStyle = C.navy;
        ctx.font = "900 52px " + FONT_SANS;
        ctx.textBaseline = "middle";
        ctx.fillText(String(tm.score), innerX + innerW - 26, ty + rowH / 2 + 2);
      } else {
        ctx.fillStyle = C.navy;
        ctx.font = "800 32px " + FONT_SANS;
        ctx.textBaseline = "top";
        ctx.fillText(tm.ml || "—", innerX + innerW - 24, ty + 18);
        if (tm.leoPct != null) {
          ctx.fillStyle = C.muted;
          ctx.font = "600 22px " + FONT_SANS;
          ctx.fillText("Leo " + Math.round(tm.leoPct) + "%", innerX + innerW - 24, ty + 56);
        }
      }
    };

    drawTeamTile(d.away || {}, awayImg, y);
    drawTeamTile(d.home || {}, homeImg, y + 112);
    y += 224;

    // 6. Leo Win Chance Split Bar + Ensemble
    const ap = Math.round(Number(d.away && d.away.leoPct) || 50);
    const hp = 100 - ap;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillStyle = C.muted;
    ctx.font = "600 23px " + FONT_SANS;
    ctx.fillText("Leo win chance", innerX, y);
    ctx.textAlign = "right";
    ctx.fillStyle = C.navy;
    ctx.font = "700 23px " + FONT_SANS;
    ctx.fillText((d.away.abbr || "") + " " + ap + "%  \u00b7  " + (d.home.abbr || "") + " " + hp + "%", innerX + innerW, y);

    const barY = y + 36, barH = 16;
    ctx.save();
    roundRect(ctx, innerX, barY, innerW, barH, 8);
    ctx.clip();
    ctx.fillStyle = C.navy;
    ctx.fillRect(innerX, barY, innerW * (ap / 100), barH);
    ctx.fillStyle = C.gold;
    ctx.fillRect(innerX + innerW * (ap / 100), barY, innerW * (hp / 100), barH);
    ctx.restore();
    y += 66;

    if (hasEns) {
      ctx.textAlign = "left";
      ctx.fillStyle = C.navy;
      ctx.font = "800 22px " + FONT_SANS;
      ctx.fillText("Ensemble", innerX, y);
      ctx.textAlign = "right";
      ctx.fillText((d.away.abbr || "") + " " + d.ensAwayPct + "%  \u00b7  " + (d.home.abbr || "") + " " + d.ensHomePct + "%", innerX + innerW, y);
      y += 42;
    } else {
      y += 14;
    }

    // 7. Three Market / Call Boxes
    if (boxes.length) {
      const gap = 18;
      const bw = (innerW - gap * (boxes.length - 1)) / boxes.length;
      const bh = 160;
      boxes.forEach((b, i) => {
        const bx = innerX + i * (bw + gap);
        roundRect(ctx, bx, y, bw, bh, 22);
        ctx.fillStyle = C.tileBg;
        ctx.fill();
        ctx.strokeStyle = C.border;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const cx = bx + bw / 2;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = C.muted;
        ctx.font = "800 19px " + FONT_SANS;
        ctx.fillText(sanitizeBoxLabel(b.label), cx, y + 22);

        ctx.fillStyle = C.navy;
        ctx.font = "900 32px " + FONT_SANS;
        ctx.fillText(String(b.value || "—").slice(0, 14), cx, y + 54);

        ctx.fillStyle = C.muted;
        ctx.font = "500 19px " + FONT_SANS;
        const subLines = wrapText(ctx, b.sub || "", bw - 28, 2);
        subLines.forEach((ln, li) => ctx.fillText(ln, cx, y + 100 + li * 23));
      });
      y += bh + 24;
    }

    // 8. Gold-Bordered Official Prop Calls Box
    if (props.length) {
      roundRect(ctx, innerX, y, innerW, propBoxH, 24);
      ctx.fillStyle = C.propBg;
      ctx.fill();
      ctx.strokeStyle = C.gold;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      const px = innerX + 26;
      const pw = innerW - 52;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = C.goldDeep;
      ctx.font = "800 21px " + FONT_SANS;
      const propHeader = d.sport === "nfl"
        ? "OFFICIAL PROP CALL" + (props.length === 1 ? "" : "S")
        : "OFFICIAL PROP CALL" + (props.length === 1 ? "" : "S");
      ctx.fillText(propHeader, px, y + 20);

      // Summary rollup pill in top-right of prop box when live/final
      if (d.state === "in" || d.state === "post") {
        const cats = props.map(statusCategory);
        const goodN = cats.filter(x => x === "hit" || x === "ontrack").length;
        const hitN = cats.filter(x => x === "hit").length;
        const missN = cats.filter(x => x === "miss").length;
        let tag = "";
        let tagColors = { bg: C.goodBg, color: C.good };
        if (d.state === "post") {
          tag = hitN + "-" + missN + " FINAL";
          tagColors = hitN >= missN ? { bg: C.solidGoodBg, color: "#FFFFFF" } : { bg: C.badBg, color: C.bad };
        } else if (hitN === props.length) {
          tag = "ALL CASHED";
          tagColors = { bg: C.solidGoodBg, color: "#FFFFFF" };
        } else if (hitN > 0 && goodN > hitN) {
          tag = hitN + " CASHED \u00b7 " + (goodN - hitN) + " ON TRACK";
        } else if (goodN > 0) {
          tag = goodN + " OF " + props.length + " ON TRACK";
        } else if (missN > 0) {
          tag = missN + " MISSED";
          tagColors = { bg: C.badBg, color: C.bad };
        }
        if (tag) {
          drawPill(ctx, tag, innerX + innerW - 24, y + 14, {
            bg: tagColors.bg, color: tagColors.color, alignRight: true, fontSize: 18, height: 34, padX: 14
          });
        }
      }

      let py = y + 66;
      props.forEach((p, idx) => {
        if (idx > 0) {
          ctx.strokeStyle = "#EFE7D6";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(px, py - 10);
          ctx.lineTo(px + pw, py - 10);
          ctx.stroke();
        }
        // Line 1: Player (TEAM) · Over/Under Line Price (Leo proj)
        let cx = px;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.font = "800 26px " + FONT_SANS;
        ctx.fillStyle = C.navy;
        ctx.fillText(p.player || "", cx, py);
        cx += ctx.measureText(p.player || "").width + 8;

        if (p.team) {
          ctx.font = "600 23px " + FONT_SANS;
          ctx.fillStyle = C.muted;
          const tmTxt = "(" + p.team + ")  \u00b7  ";
          ctx.fillText(tmTxt, cx, py + 2);
          cx += ctx.measureText(tmTxt).width;
        }
        ctx.font = "800 26px " + FONT_SANS;
        ctx.fillStyle = C.ink;
        const callTxt = p.callText || "";
        ctx.fillText(callTxt, cx, py);
        cx += ctx.measureText(callTxt).width + 10;

        if (p.price) {
          ctx.font = "700 23px " + FONT_SANS;
          ctx.fillStyle = C.navy;
          ctx.fillText(String(p.price), cx, py + 2);
          cx += ctx.measureText(String(p.price)).width + 10;
        }
        if (p.leoText && cx + 110 < px + pw) {
          ctx.font = "500 22px " + FONT_SANS;
          ctx.fillStyle = C.muted;
          ctx.fillText("(" + p.leoText + ")", cx, py + 2);
        }

        // Line 2 (when live/final): Stat + Status Pill + Clock + mini progress bar
        if (hasLiveProps) {
          const sy = py + 42;
          let sx = px;
          if (p.statText && p.kind !== "td") {
            ctx.font = "900 25px " + FONT_SANS;
            ctx.fillStyle = C.navy;
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.fillText(p.statText, sx, sy + 18);
            sx += ctx.measureText(p.statText).width + 14;
          }
          if (p.label) {
            const pc = pillColorsForStatus(p.status);
            const pl = drawPill(ctx, String(p.label).toUpperCase(), sx, sy, {
              bg: pc.bg, color: pc.color, fontSize: 19, height: 36, padX: 14
            });
            sx = pl.x + pl.w + 14;
          }
          if (p.clock) {
            ctx.font = "600 21px " + FONT_SANS;
            ctx.fillStyle = C.muted;
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.fillText(p.clock, sx, sy + 18);
          }

          // Subtle progress bar on right side of prop row
          if (p.pct != null && Number.isFinite(p.pct) && p.kind !== "td") {
            const barW = 160, barH2 = 10;
            const bx = px + pw - barW, by = sy + 13;
            roundRect(ctx, bx, by, barW, barH2, 5);
            ctx.fillStyle = "#EAE3D5";
            ctx.fill();
            const fillW = Math.max(8, Math.min(barW, barW * (p.pct / 100)));
            const pc = pillColorsForStatus(p.status);
            roundRect(ctx, bx, by, fillW, barH2, 5);
            ctx.fillStyle = pc.bg === C.solidGoodBg ? C.good : (pc.color === C.bad ? C.bad : pc.color === C.warn ? C.warn : C.good);
            ctx.fill();
          }
        }
        py += propRowH;
      });
      y += propBoxH + 22;
    }

    // 9. Editorial Leo Footer
    ctx.strokeStyle = "#ECE6D8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(innerX, y);
    ctx.lineTo(innerX + innerW, y);
    ctx.stroke();

    const fy = y + 26;
    if (brandImg) {
      ctx.drawImage(brandImg, innerX, fy - 4, 38, 38);
    }
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = C.navy;
    ctx.font = "700 26px " + FONT_SERIF;
    const brandX = brandImg ? innerX + 48 : innerX;
    ctx.fillText("Leo", brandX, fy + 15);
    ctx.fillStyle = C.muted;
    ctx.font = "600 22px " + FONT_SANS;
    ctx.fillText("  \u00b7  ndhorizon.com", brandX + 44, fy + 15);

    ctx.textAlign = "right";
    ctx.fillStyle = C.muted;
    ctx.font = "600 21px " + FONT_SANS;
    const tagRight = d.sport === "nfl" ? "Set before kickoff  \u00b7  Graded in public" : "Set before tip  \u00b7  Graded in public";
    ctx.fillText(tagRight, innerX + innerW, fy + 15);

    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (!blob) return reject(new Error("Could not render card image"));
        resolve(blob);
      }, "image/png");
    });
  }

  /* ---------------- FULL OFFICIAL PROP BOARD PNG & TWEET ---------------- */

  function lastNameOnly(name) {
    const clean = String(name || "").replace(/\s+(Jr\.?|Sr\.?|II|III|IV|V)$/i, "").trim();
    const parts = clean.split(/\s+/);
    return parts.length > 1 ? parts[parts.length - 1] : clean;
  }

  function fmtUnits(u) {
    const n = Number(u || 0);
    return (n >= 0 ? "+" : "") + n.toFixed(2) + "u";
  }

  function buildPropBoardTweet(d) {
    const calls = Array.isArray(d.calls) ? d.calls : [];
    const sportTag = d.sport === "nfl" ? "NFL" : "NBA";
    const kindTitle = d.boardKind === "td"
      ? "Leo NFL Official TD Calls"
      : d.boardKind === "rec"
        ? "Leo NFL WR Receiving Yards Calls"
        : ("Leo " + sportTag + " Official Props");
    const whenTag = d.whenLabel || "tonight";
    const s = d.summary || null;
    const settled = s ? ((s.won || 0) + (s.lost || 0) + (s.push || 0) + (s.scored || 0) + (s.missed || 0)) : 0;
    const anyLive = !!(s && s.anyLive);
    const wonN = s ? ((s.won || 0) + (s.scored || 0)) : 0;
    const lostN = s ? ((s.lost || 0) + (s.missed || 0)) : 0;
    const pushN = s ? (s.push || 0) : 0;
    const activeN = s ? (s.active || 0) : 0;
    const recStr = d.recordShort ? (" (Season " + d.recordShort + ")") : "";

    let head = "";
    if (settled > 0 || anyLive) {
      const bits = [];
      if (settled > 0) {
        const uBit = s && s.units != null && d.boardKind !== "td" ? (", " + fmtUnits(s.units)) : "";
        bits.push(wonN + "-" + lostN + (pushN ? "-" + pushN : "") + uBit);
      }
      if (activeN > 0) bits.push(activeN + " live");
      head = kindTitle + " " + whenTag + ": " + bits.join(", ") + recStr;
    } else {
      head = kindTitle + " " + whenTag + " (" + calls.length + " call" + (calls.length === 1 ? "" : "s") + (d.recordShort ? ", Season " + d.recordShort : "") + "):";
    }

    const render = (nameMode, includeFooter) => {
      const lines = calls.map(c => {
        const nm = nameMode === "full" ? c.player : nameMode === "short" ? shortPlayer(c.player) : lastNameOnly(c.player);
        const callTxt = c.callText || "";
        const isPre = !c.status || c.status === "pre";
        if (isPre) {
          return nm + " " + callTxt + (c.price ? " (" + c.price + ")" : "");
        }
        if (c.kind === "td") {
          const clk = c.clock && c.status === "scored" ? " (" + cleanClock(c.clock) + ")" : "";
          return nm + " " + callTxt + ": " + cleanClock(c.label || "Live") + clk;
        }
        const stat = c.statShort || c.statText || "";
        const lbl = c.label ? " (" + cleanClock(c.label) + ")" : "";
        return nm + " " + callTxt + (stat ? ": " + stat : "") + lbl;
      });
      const foot = includeFooter
        ? ("\n\nLocked before " + (d.sport === "nfl" ? "kickoff" : "tip") + ", graded in public.")
        : "";
      return head + "\n\n" + lines.join("\n") + foot;
    };

    const attempts = [
      render("full", true),
      render("short", true),
      render("last", true),
      render("last", false)
    ];
    for (const a of attempts) {
      if (a.length <= 278) return a;
    }
    // Ultra-compact fallback if 5+ long calls
    const tightHead = kindTitle + ": " + (settled ? (wonN + "-" + lostN + (activeN ? ", " + activeN + " live" : "")) : (calls.length + " calls"));
    const tightLines = calls.map(c => {
      const nm = lastNameOnly(c.player);
      const isPre = !c.status || c.status === "pre";
      if (isPre) return nm + " " + (c.callText || "");
      return nm + " " + (c.callText || "") + ": " + (c.statShort || "") + " (" + cleanClock(c.label || "Live") + ")";
    });
    return (tightHead + "\n\n" + tightLines.join("\n")).slice(0, 278);
  }

  async function renderPropBoardPng(d) {
    if (document.fonts && document.fonts.ready) {
      try { await document.fonts.ready; } catch (e) {}
    }
    const calls = Array.isArray(d.calls) ? d.calls.slice(0, 6) : [];
    const logoImgs = await Promise.all(calls.map(c => loadImage(c.logo)));
    const brandImg = await loadImage("/brand/logos/ndh-icon-gold.svg");

    const W = 1080;
    const padOuter = 32;
    const cardX = padOuter;
    const cardW = W - padOuter * 2;
    const innerX = cardX + 36;
    const innerW = cardW - 72;

    const anyLiveOrDone = calls.some(c => c.status && c.status !== "pre");
    const rowH = anyLiveOrDone ? 186 : 126;
    const rowGap = 16;
    const headerH = 112;
    const footerH = 84;
    const rowsBlockH = calls.length ? (calls.length * rowH + (calls.length - 1) * rowGap) : 120;
    const totalCardH = 26 + headerH + rowsBlockH + 26 + footerH;
    const H = totalCardH + padOuter * 2;

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // 1. Warm ivory outer frame
    ctx.fillStyle = C.canvasBg;
    ctx.fillRect(0, 0, W, H);

    // 2. Main card
    ctx.save();
    ctx.shadowColor = "rgba(26, 37, 53, 0.12)";
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, cardX, padOuter, cardW, totalCardH, 34);
    ctx.fillStyle = C.cardBg;
    ctx.fill();
    ctx.restore();

    roundRect(ctx, cardX, padOuter, cardW, totalCardH, 34);
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Gold + Navy top bar
    ctx.save();
    roundRect(ctx, cardX, padOuter, cardW, totalCardH, 34);
    ctx.clip();
    ctx.fillStyle = C.navy;
    ctx.fillRect(cardX, padOuter, cardW * 0.65, 12);
    ctx.fillStyle = C.gold;
    ctx.fillRect(cardX + cardW * 0.65, padOuter, cardW * 0.35, 12);
    ctx.restore();

    let y = padOuter + 36;

    // 3. Header: Eyebrow + Record on left, Live Tally Pill on right
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = C.goldDeep;
    ctx.font = "800 22px " + FONT_SANS;
    ctx.fillText(String(d.eyebrow || ("OFFICIAL " + (d.sport === "nfl" ? "NFL" : "NBA") + " PROP CALLS")).toUpperCase(), innerX, y);

    ctx.fillStyle = C.navy;
    ctx.font = "700 38px " + FONT_SERIF;
    ctx.fillText(d.headline || ("Official Prop Calls (" + calls.length + ")"), innerX, y + 30);

    if (d.recordLine) {
      ctx.fillStyle = C.muted;
      ctx.font = "600 21px " + FONT_SANS;
      ctx.fillText(d.recordLine, innerX, y + 76);
    }

    // Top-right Live Tally / Status Pill
    const s = d.summary || null;
    const settled = s ? ((s.won || 0) + (s.lost || 0) + (s.push || 0) + (s.scored || 0) + (s.missed || 0)) : 0;
    const wonN = s ? ((s.won || 0) + (s.scored || 0)) : 0;
    const lostN = s ? ((s.lost || 0) + (s.missed || 0)) : 0;
    const activeN = s ? (s.active || 0) : 0;
    if (s && (settled > 0 || s.anyLive)) {
      const bits = [];
      if (settled > 0) {
        const uStr = s.units != null && d.boardKind !== "td" ? (" (" + fmtUnits(s.units) + ")") : "";
        bits.push(wonN + "-" + lostN + uStr);
      }
      if (activeN > 0) bits.push(activeN + " LIVE");
      const isGood = wonN >= lostN;
      drawPill(ctx, bits.join("  \u00b7  "), innerX + innerW, y + 26, {
        bg: s.anyLive ? C.navy : (isGood ? C.solidGoodBg : C.badBg),
        color: s.anyLive ? "#F5F0E8" : (isGood ? "#FFFFFF" : C.bad),
        dot: s.anyLive ? "#4ADE80" : null,
        alignRight: true, fontSize: 21, height: 46, padX: 18
      });
    } else {
      drawPill(ctx, calls.length + " LOCKED CALL" + (calls.length === 1 ? "" : "S"), innerX + innerW, y + 26, {
        bg: C.propBg, color: C.goldDeep, border: C.gold,
        alignRight: true, fontSize: 20, height: 44, padX: 16
      });
    }

    y += headerH;

    // 4. Stacked Prop Call Cards (matching IMG_0761.png!)
    calls.forEach((c, idx) => {
      const ry = y + idx * (rowH + rowGap);
      roundRect(ctx, innerX, ry, innerW, rowH, 24);
      ctx.fillStyle = C.tileBg;
      ctx.fill();
      ctx.strokeStyle = C.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Team logo badge
      const lx = innerX + 20, ly = ry + 20, ls = 66;
      roundRect(ctx, lx, ly, ls, ls, 16);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
      ctx.strokeStyle = "#ECE6D8";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      const lImg = logoImgs[idx];
      if (lImg) {
        ctx.drawImage(lImg, lx + 7, ly + 7, ls - 14, ls - 14);
      } else {
        ctx.fillStyle = C.navy;
        ctx.font = "800 22px " + FONT_SANS;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(c.team || "", lx + ls / 2, ly + ls / 2 + 1);
      }

      const tx = lx + ls + 20;
      const rightEdge = innerX + innerW - 22;

      // Line 1: Player name + dark navy market pill + right-aligned status pill
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = C.navy;
      ctx.font = "800 29px " + FONT_SANS;
      ctx.fillText(c.player || "", tx, ry + 18);
      const nameW = ctx.measureText(c.player || "").width;

      if (c.marketBadge) {
        drawPill(ctx, String(c.marketBadge).toUpperCase(), tx + nameW + 14, ry + 18, {
          bg: C.navy, color: "#FFFFFF", fontSize: 17, height: 32, padX: 12
        });
      }

      // Status pill on top-right
      const stLabel = c.badgeLabel || c.label || (c.status && c.status !== "pre" ? c.status : "LOCKED");
      const pc = c.status && c.status !== "pre" ? pillColorsForStatus(c.status) : { bg: C.propBg, color: C.goldDeep };
      drawPill(ctx, String(stLabel).toUpperCase(), rightEdge, ry + 16, {
        bg: pc.bg, color: pc.color,
        border: (!c.status || c.status === "pre") ? C.gold : null,
        alignRight: true, fontSize: 19, height: 36, padX: 15
      });

      // Line 2: Call + Price + Subline + CLV pill
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = C.ink;
      ctx.font = "800 26px " + FONT_SANS;
      const mainCall = (c.callText || "") + (c.price ? " (" + c.price + ")" : "");
      ctx.fillText(mainCall, tx, ry + 56);
      let subX = tx;
      ctx.fillStyle = C.muted;
      ctx.font = "500 21px " + FONT_SANS;
      const subTxt = c.subText || "";
      if (subTxt) {
        ctx.fillText(subTxt, subX, ry + 90);
        subX += ctx.measureText(subTxt).width + 12;
      }
      if (c.clvText && subX + 160 < rightEdge) {
        drawPill(ctx, c.clvText, subX, ry + 86, {
          bg: C.goodBg, color: C.good, fontSize: 17, height: 28, padX: 10
        });
      }

      // Line 3 (Live/Final progress meter matching IMG_0761.png!)
      if (anyLiveOrDone) {
        const my = ry + 126;
        const barW = rightEdge - tx;
        const statLeft = c.meterStat || (c.statText ? c.statText : "Upcoming");
        const metaRight = c.meterRight || (c.clock ? c.clock : "");

        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillStyle = C.navy;
        ctx.font = "800 21px " + FONT_SANS;
        ctx.fillText(statLeft, tx, my);

        if (metaRight) {
          ctx.textAlign = "right";
          ctx.fillStyle = C.muted;
          ctx.font = "600 19px " + FONT_SANS;
          ctx.fillText(metaRight, rightEdge, my + 2);
        }

        const trackY = my + 32, trackH = 12;
        roundRect(ctx, tx, trackY, barW, trackH, 6);
        ctx.fillStyle = "#E7E0D0";
        ctx.fill();
        if (c.status && c.status !== "pre") {
          const pctVal = c.pct != null && Number.isFinite(c.pct) ? c.pct : (c.status === "scored" || c.status === "won" || c.status === "cashed" ? 100 : 12);
          const fillW = Math.max(12, Math.min(barW, barW * (pctVal / 100)));
          const barColor = (c.status === "won" || c.status === "cashed" || c.status === "scored" || c.status === "holding")
            ? C.good
            : (c.status === "lost" || c.status === "busted" || c.status === "missed")
              ? C.bad
              : c.status === "close" ? C.warn : C.navy;
          roundRect(ctx, tx, trackY, fillW, trackH, 6);
          ctx.fillStyle = barColor;
          ctx.fill();
        }
      }
    });

    y += rowsBlockH + 26;

    // 5. Editorial Footer
    ctx.strokeStyle = "#ECE6D8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(innerX, y);
    ctx.lineTo(innerX + innerW, y);
    ctx.stroke();

    const fy = y + 26;
    if (brandImg) ctx.drawImage(brandImg, innerX, fy - 4, 38, 38);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = C.navy;
    ctx.font = "700 26px " + FONT_SERIF;
    const brandX = brandImg ? innerX + 48 : innerX;
    ctx.fillText("Leo", brandX, fy + 15);
    ctx.fillStyle = C.muted;
    ctx.font = "600 22px " + FONT_SANS;
    ctx.fillText("  \u00b7  ndhorizon.com", brandX + 44, fy + 15);

    ctx.textAlign = "right";
    ctx.fillStyle = C.muted;
    ctx.font = "600 21px " + FONT_SANS;
    const tagRight = d.sport === "nfl" ? "Locked before kickoff  \u00b7  Graded in public" : "Locked before tip  \u00b7  Graded in public";
    ctx.fillText(tagRight, innerX + innerW, fy + 15);

    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (!blob) return reject(new Error("Could not render board image"));
        resolve(blob);
      }, "image/png");
    });
  }

  /* ---------------- MODAL + NATIVE / DESKTOP SHARE FLOW ---------------- */

  let activeUrl = null;
  let activeModal = null;

  function closeModal() {
    if (activeModal) { activeModal.remove(); activeModal = null; }
    if (activeUrl) { URL.revokeObjectURL(activeUrl); activeUrl = null; }
    document.removeEventListener("keydown", onKey);
  }
  function onKey(e) { if (e.key === "Escape") closeModal(); }

  async function copyText(str) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(str);
      return true;
    }
    const ta = document.createElement("textarea");
    ta.value = str; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }

  function supportsFileShare(file) {
    try {
      return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [file] }));
    } catch (e) {
      return false;
    }
  }

  function supportsImageClipboard() {
    return !!(navigator.clipboard && navigator.clipboard.write && typeof ClipboardItem !== "undefined");
  }

  async function openModal(cfg) {
    injectStyles();
    closeModal();

    const { filename, tweetText, replyUrl, renderBlob, title, subtitle } = cfg;

    const backdrop = document.createElement("div");
    backdrop.className = "lcs-backdrop";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-label", title || "Share card on X");
    backdrop.innerHTML = `
      <div class="lcs-modal">
        <div class="lcs-head">
          <div>
            <h3 class="lcs-title">${esc(title || "Share Card to X")}</h3>
            <p class="lcs-sub">${esc(subtitle || "Live card image + automated player prop status, ready to post.")}</p>
          </div>
          <button type="button" class="lcs-close" aria-label="Close">&times;</button>
        </div>
        <div class="lcs-preview-wrap">
          <div class="lcs-loading" style="padding:36px 12px;color:#6B6255;font-size:.85rem">Rendering high-res card&hellip;</div>
          <img class="lcs-preview-img" alt="Leo share card preview" style="display:none">
          <p class="lcs-preview-hint">2&times; Retina PNG &middot; Tip: on iPhone you can also press &amp; hold the card to Save to Photos.</p>
        </div>
        <div class="lcs-label-row">
          <span class="lcs-label">Automated X Post Text</span>
          <span class="lcs-count${tweetText.length > 280 ? " over" : ""}" id="lcs-count">${tweetText.length} / 280</span>
        </div>
        <textarea class="lcs-text" id="lcs-text" aria-label="X post text">${esc(tweetText)}</textarea>
        <div class="lcs-actions" id="lcs-actions"></div>
        <div class="lcs-toast" id="lcs-toast" role="status" aria-live="polite"></div>
      </div>
    `;

    backdrop.addEventListener("click", e => { if (e.target === backdrop) closeModal(); });
    backdrop.querySelector(".lcs-close").addEventListener("click", closeModal);
    document.body.appendChild(backdrop);
    activeModal = backdrop;
    document.addEventListener("keydown", onKey);

    const ta = backdrop.querySelector("#lcs-text");
    const cnt = backdrop.querySelector("#lcs-count");
    const toast = backdrop.querySelector("#lcs-toast");
    const actionsEl = backdrop.querySelector("#lcs-actions");
    const imgEl = backdrop.querySelector(".lcs-preview-img");
    const loadEl = backdrop.querySelector(".lcs-loading");

    function showToast(msg, isErr) {
      toast.textContent = msg;
      toast.className = "lcs-toast show" + (isErr ? " err" : "");
    }
    ta.addEventListener("input", () => {
      const n = ta.value.length;
      cnt.textContent = n + " / 280";
      cnt.className = "lcs-count" + (n > 280 ? " over" : "");
    });

    let blob = null, file = null;
    try {
      blob = await renderBlob();
      activeUrl = URL.createObjectURL(blob);
      file = new File([blob], filename, { type: "image/png" });
      imgEl.src = activeUrl;
      imgEl.style.display = "block";
      loadEl.style.display = "none";
    } catch (err) {
      loadEl.textContent = "Could not render card image: " + err.message;
      showToast("Image render failed, but your automated X text is ready below.", true);
    }

    const canNativeShare = file && supportsFileShare(file);
    const canCopyImg = blob && supportsImageClipboard();

    const btns = [];
    if (canNativeShare) {
      btns.push('<button type="button" class="lcs-btn primary" data-act="native">Share Card Image &amp; Copy Text</button>');
    } else if (canCopyImg) {
      btns.push('<button type="button" class="lcs-btn primary" data-act="copy-img">Copy Card Image (Paste into X)</button>');
    }
    btns.push('<button type="button" class="lcs-btn gold" data-act="post-x">Open X with Text &rarr;</button>');
    btns.push('<button type="button" class="lcs-btn" data-act="copy-text">Copy Post Text</button>');
    if (blob) {
      btns.push('<button type="button" class="lcs-btn" data-act="download">Save Card PNG</button>');
    }
    btns.push('<button type="button" class="lcs-btn" data-act="copy-reply">Copy Reply Link</button>');
    actionsEl.innerHTML = btns.join("");

    actionsEl.addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-act]");
      if (!btn) return;
      const act = btn.dataset.act;
      const currentText = ta.value.trim();
      if (act === "native" && file) {
        try { await copyText(currentText); } catch (_) {}
        try {
          await navigator.share({ files: [file], text: currentText, title: title || "Leo Live Card" });
          showToast("Text copied & Share Sheet opened. If X clears the caption, tap Paste.");
        } catch (err) {
          if (err && err.name !== "AbortError") showToast("Share canceled or unavailable. Use Save Card PNG + Open X.", true);
        }
      } else if (act === "copy-img" && blob) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
          showToast("Card PNG copied! Click Open X with Text, then press Paste (Cmd+V / Ctrl+V) to attach the card.");
        } catch (err) {
          showToast("Browser blocked image copy. Use Save Card PNG instead.", true);
        }
      } else if (act === "post-x") {
        if (blob && canCopyImg && !canNativeShare) {
          try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); } catch (_) {}
          showToast("Opening X with your text — press Paste (Cmd+V / Ctrl+V) to drop the card image right in!");
        } else {
          showToast("Opening X composer with your automated prop text.");
        }
        const xUrl = "https://x.com/intent/post?text=" + encodeURIComponent(currentText);
        window.open(xUrl, "_blank", "noopener,noreferrer");
      } else if (act === "copy-text") {
        try {
          await copyText(currentText);
          showToast("Automated X post text copied to clipboard.");
        } catch (err) {
          showToast("Could not copy text automatically. Select and copy from the box above.", true);
        }
      } else if (act === "download" && activeUrl) {
        const a = document.createElement("a");
        a.href = activeUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        showToast("Saved " + filename + ".");
      } else if (act === "copy-reply") {
        try {
          await copyText(replyUrl);
          showToast("Reply link copied! Drop this in the first reply under your post.");
        } catch (err) {
          showToast(replyUrl, false);
        }
      }
    });
  }

  async function open(payload) {
    const slug = ((payload.away && payload.away.nick) || "away").toLowerCase().replace(/[^a-z0-9]+/g, "-") +
      "-vs-" + ((payload.home && payload.home.nick) || "home").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return openModal({
      filename: "leo-" + slug + "-" + (payload.date || "card") + ".png",
      tweetText: buildTweetText(payload),
      replyUrl: buildReplyLink(payload),
      renderBlob: () => renderCardPng(payload),
      title: "Share Card to X",
      subtitle: "Live card image + automated player prop status, ready to post."
    });
  }

  async function openPropBoard(payload) {
    const tag = (payload.sport || "nba") + "-" + (payload.boardKind || "props");
    return openModal({
      filename: "leo-" + tag + "-" + (payload.date || "board") + ".png",
      tweetText: buildPropBoardTweet(payload),
      replyUrl: buildReplyLink({ matchupUrl: payload.boardUrl || window.location.pathname, date: payload.date }),
      renderBlob: () => renderPropBoardPng(payload),
      title: "Share Official Prop Board to X",
      subtitle: "Full live prop board PNG + automated status rollup, ready to post."
    });
  }

  const X_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';

  function buttonHtml(key, label) {
    injectStyles();
    return '<button type="button" class="card-share-btn" data-share-key="' + esc(key) + '" onclick="event.stopPropagation();window.__leoShareCard && window.__leoShareCard(this.dataset.shareKey)" aria-label="Share card on X">' +
      X_SVG + '<span>' + esc(label || "Share") + '</span></button>';
  }

  function boardButtonHtml(fnName, label) {
    injectStyles();
    return '<button type="button" class="card-share-btn" onclick="event.stopPropagation();window.' + fnName + ' && window.' + fnName + '()" aria-label="Share official prop board on X">' +
      X_SVG + '<span>' + esc(label || "Share Board on X") + '</span></button>';
  }

  if (document.head) injectStyles();
  else document.addEventListener("DOMContentLoaded", injectStyles);

  window.LeoCardShare = {
    open,
    openPropBoard,
    renderCardPng,
    renderPropBoardPng,
    buildTweetText,
    buildPropBoardTweet,
    buildReplyLink,
    buttonHtml,
    boardButtonHtml
  };
})();
