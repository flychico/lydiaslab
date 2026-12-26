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
      .lcs-label-row{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px}
      .lcs-label{font-size:.7rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#7A5D14}
      .lcs-styles{display:inline-flex;gap:5px;align-items:center;flex-wrap:wrap}
      .lcs-style-btn{
        appearance:none;border:1px solid #DFD6C3;background:#F5F0E8;color:#5B5246;
        border-radius:999px;padding:3px 9px;font-family:inherit;font-size:.69rem;font-weight:700;
        cursor:pointer;transition:background .12s,color .12s,border-color .12s;
      }
      .lcs-style-btn:hover{border-color:#C9A84C;color:#1A2535}
      .lcs-style-btn.active{background:#1A2535;border-color:#1A2535;color:#F5F0E8}
      .lcs-count{font-size:.72rem;font-weight:800;color:#1F6E43;font-variant-numeric:tabular-nums}
      .lcs-count.over{color:#A63A2E}
      .lcs-text{
        width:100%;box-sizing:border-box;min-height:124px;resize:vertical;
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

  function sportStart(sport) {
    const s = String(sport || "").toLowerCase();
    if (s === "nfl") return "kickoff";
    if (s === "mlb") return "first pitch";
    return "tip";
  }

  function sportLabel(sport) {
    const s = String(sport || "").toLowerCase();
    if (s === "nfl") return "NFL";
    if (s === "mlb") return "MLB";
    return "NBA";
  }

  function sportEmoji(sport) {
    const s = String(sport || "").toLowerCase();
    if (s === "nfl") return "\uD83C\uDFC8";
    if (s === "mlb") return "\u26BE";
    return "\uD83C\uDFC0";
  }

  function xLen(str) {
    let n = 0;
    for (const ch of String(str || "")) {
      const cp = ch.codePointAt(0);
      n += cp > 0x2000 && !(cp >= 0x2010 && cp <= 0x201F) ? 2 : 1;
    }
    return n;
  }

  function fitFirst(candidates, max) {
    const limit = max || 278;
    for (const c of candidates) {
      if (c && xLen(c) <= limit) return c;
    }
    const last = candidates[candidates.length - 1] || "";
    let out = "";
    for (const ch of last) {
      const next = out + ch;
      if (xLen(next) > limit) break;
      out = next;
    }
    return out.trim();
  }

  function propMarker(p, isPre, sport, isFade) {
    if (isPre) return isFade ? "\uD83D\uDCB0" : sportEmoji(sport);
    const cat = statusCategory(p);
    if (cat === "hit") return "\u2705";
    if (cat === "ontrack") return "\uD83D\uDFE2";
    if (cat === "watch") return "\uD83D\uDC40";
    if (cat === "miss") return "\u274C";
    return "\u23F3";
  }

  function detectMarketDisagreement(d) {
    const away = d.away || {}, home = d.home || {};
    const aPct = Number(away.leoPct), hPct = Number(home.leoPct);
    if (!Number.isFinite(aPct) || !Number.isFinite(hPct) || Math.max(aPct, hPct) < 52) return null;
    const leoSide = aPct >= hPct ? "away" : "home";
    const leoTeam = leoSide === "away" ? away : home;
    const oppTeam = leoSide === "away" ? home : away;
    const leoPct = Math.round(Math.max(aPct, hPct));
    const boxes = Array.isArray(d.boxes) ? d.boxes : [];
    const mktBox = boxes.find(b => /line|draftkings|market|spread/i.test(String(b.label || "")) && !/leo/i.test(String(b.label || "")));
    if (mktBox && mktBox.value) {
      const val = String(mktBox.value).trim();
      const m = val.match(/^([A-Za-z0-9. ]+?)\s+(-\d+(?:\.\d+)?)$/);
      if (m) {
        const favCode = m[1].trim().toUpperCase();
        const oppCodes = [oppTeam.abbr, oppTeam.nick, oppTeam.name].filter(Boolean).map(x => String(x).toUpperCase());
        if (oppCodes.some(c => c === favCode || c.endsWith(" " + favCode))) {
          return {
            marketLine: expandTeamCodes(val, away, home),
            leoFav: leoTeam.nick || leoTeam.name || leoTeam.abbr || "",
            oppFav: oppTeam.nick || oppTeam.name || oppTeam.abbr || "",
            leoPct
          };
        }
      }
    }
    const leoMl = Number(String(leoTeam.ml || "").replace(/[^\d+-]/g, ""));
    const oppMl = Number(String(oppTeam.ml || "").replace(/[^\d+-]/g, ""));
    if (Number.isFinite(leoMl) && Number.isFinite(oppMl) && leoMl > 0 && oppMl < 0) {
      return {
        marketLine: (oppTeam.nick || oppTeam.abbr || "") + " (" + oppTeam.ml + ")",
        leoFav: leoTeam.nick || leoTeam.name || leoTeam.abbr || "",
        oppFav: oppTeam.nick || oppTeam.name || oppTeam.abbr || "",
        leoPct,
        dogMl: leoTeam.ml
      };
    }
    return null;
  }

  function buildVerdict(props, state, sport) {
    const startW = sportStart(sport);
    const n = props.length;
    if (!n) return "Set before " + startW + ", graded in public.";
    const cats = props.map(statusCategory);
    const hits = cats.filter(x => x === "hit").length;
    const onTrack = cats.filter(x => x === "ontrack").length;
    const misses = cats.filter(x => x === "miss").length;
    const watches = cats.filter(x => x === "watch").length;
    const good = hits + onTrack;

    const propWord = String(sport || "").toLowerCase() === "nba" ? "leans" : "official props";
    if (state === "post") {
      if (hits === n) return (n === 2 ? "Both " + propWord + " cashed." : hits + " of " + n + " " + propWord + " cashed.") + " Graded in public.";
      if (hits === 0 && misses === n) return "Finished 0-" + n + " on " + propWord + ". Every miss stays on the public record.";
      return "Final: " + hits + "-" + misses + " on " + propWord + ". Graded in public.";
    }
    if (state === "in") {
      if (hits === n) return (n === 2 ? "Both props already cashed." : "All " + n + " props cashed.") + " Set before " + startW + ".";
      if (good === n) {
        if (hits > 0) return hits + " cashed, " + onTrack + " on track. All " + n + " looking strong.";
        return (n === 1 ? "On track right now." : n + " of " + n + " on track right now.") + " Tracking live.";
      }
      if (hits > 0 && misses === 0) return hits + " cashed, " + (n - hits) + " still live. Tracking in real time.";
      if (good > 0 && (watches > 0 || misses > 0)) {
        const bits = [];
        if (hits) bits.push(hits + " cashed");
        if (onTrack) bits.push(onTrack + " on track");
        if (watches) bits.push(watches + " close");
        if (misses) bits.push(misses + " missed");
        return bits.join(", ") + ".";
      }
      if (misses === n) return "Tough break (" + misses + " of " + n + " missed). Every call stays on the public record.";
      return "Tracking live now. Set before " + startW + ".";
    }
    return "Set before " + startW + ". Full live tracker in reply \uD83D\uDC47";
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

  function buildTweetText(d, style) {
    const mode = style || "timeline";
    const away = d.away || {}, home = d.home || {};
    const aName = away.nick || away.name || away.abbr || "";
    const hName = home.nick || home.name || home.abbr || "";
    const props = Array.isArray(d.props) ? d.props : [];
    const state = d.state || "pre";
    const clk = cleanClock(d.clock);
    const startW = sportStart(d.sport);
    const em = sportEmoji(d.sport);
    const spLbl = sportLabel(d.sport);
    const isNba = String(d.sport || "").toLowerCase() === "nba";
    const propTitle = isNba ? "Leo's Leans" : "Leo Official Props";
    const scoreLine = (away.score != null && home.score != null)
      ? (aName + " " + away.score + ", " + hName + " " + home.score)
      : (aName + " at " + hName);
    const matchupWhen = aName + " at " + hName + (d.time ? " (" + d.time + ")" : "");

    if (props.length) {
      const cats = props.map(statusCategory);
      const hits = cats.filter(x => x === "hit").length;
      const onTrack = cats.filter(x => x === "ontrack").length;
      const misses = cats.filter(x => x === "miss").length;
      const n = props.length;

      let hook = "";
      let cta = "";
      let ctaShort = "";

      if (mode === "clean") {
        hook = state === "in" ? (scoreLine + (clk ? " (" + clk + ")" : " (Live)"))
          : state === "post" ? ("Final: " + scoreLine)
          : matchupWhen + " \u00b7 " + propTitle;
        cta = buildVerdict(props, state, d.sport);
        ctaShort = "Graded in public.";
      } else if (state === "post") {
        if (hits === n) {
          hook = "\uD83E\uDDF9 CLEAN SWEEP in " + scoreLine + ": " + (n === 1 ? "Leo's prop cashed." : "all " + n + " Leo props cashed.");
          cta = "Drop #InLeoWeTrust if you saw this coming. Full graded log in reply \uD83D\uDC47";
          ctaShort = "#InLeoWeTrust \u00b7 Log in reply \uD83D\uDC47";
        } else if (hits > misses) {
          hook = "\uD83D\uDD25 " + hits + "-" + misses + " on " + propTitle + " in " + scoreLine + ":";
          cta = "Every number set before " + startW + ". Which call did you like best? Full log in reply \uD83D\uDC47";
          ctaShort = "Which call hit best? Log in reply \uD83D\uDC47";
        } else {
          hook = "\uD83D\uDCCA Final (" + scoreLine + "): " + hits + "-" + misses + " on " + propTitle + ":";
          cta = "Every win and miss stays on the public record. Full log in reply \uD83D\uDC47";
          ctaShort = "Every miss stays on the record \uD83D\uDC47";
        }
      } else if (state === "in") {
        const clkBit = clk ? " (" + clk + ")" : "";
        if (hits === n) {
          hook = "\u2705 CASHED: " + (n === 1 ? "prop already hit" : "all " + n + " props hit") + " in " + scoreLine + clkBit + ":";
          cta = "Drop #InLeoWeTrust \uD83D\uDD25 Live tracker in reply \uD83D\uDC47";
          ctaShort = "#InLeoWeTrust \u00b7 Tracker in reply \uD83D\uDC47";
        } else if (hits > 0 || onTrack === n) {
          const prog = hits > 0
            ? (hits + " cashed" + (onTrack > 0 ? ", " + onTrack + " on track" : ""))
            : (n === 1 ? "On track" : onTrack + " of " + n + " on track");
          hook = "\uD83D\uDD25 " + prog + " in " + scoreLine + clkBit + ":";
          cta = "Sweating the rest live? Drop your read below (tracker in reply \uD83D\uDC47)";
          ctaShort = "Sweating live? Tracker in reply \uD83D\uDC47";
        } else {
          hook = "\u26A1 Live sweat in " + scoreLine + clkBit + ":";
          cta = "Holding or sweating this finish? Live tracker in reply \uD83D\uDC47";
          ctaShort = "Holding or sweating? Tracker in reply \uD83D\uDC47";
        }
      } else {
        if (mode === "debate") {
          hook = "\uD83D\uDC40 " + matchupWhen + ": #InLeoWeTrust or #FadeLeo on these " + n + " " + (d.sport === "nba" ? "lean" : "prop call") + (n === 1 ? "" : "s") + "?";
          cta = "Drop #InLeoWeTrust or #FadeLeo below \uD83D\uDC47 Full projections in reply";
          ctaShort = "#InLeoWeTrust or #FadeLeo? Card in reply \uD83D\uDC47";
        } else {
          hook = "\uD83D\uDD25 " + (d.sport === "nba" ? "Leo\u2019s " + n + " Lean" + (n === 1 ? "" : "s") : n + " Official Leo Prop" + (n === 1 ? "" : "s")) + " for " + matchupWhen + ":";
          cta = "Reply #InLeoWeTrust or #FadeLeo \uD83D\uDC47 Live tracker in reply";
          ctaShort = "#InLeoWeTrust or #FadeLeo? Tracker in reply \uD83D\uDC47";
        }
      }

      const fmtLine = (p, nameMode, includeExtra) => {
        const isPre = state === "pre" || (!p.statText && !p.label);
        const mk = mode === "clean" ? "\u2022" : propMarker(p, isPre, d.sport, false);
        const nm = nameMode === "full" ? p.player : nameMode === "short" ? shortPlayer(p.player) : lastNameOnly(p.player);
        const call = p.callText || "";
        if (isPre) {
          const priceBit = p.price ? " (" + p.price + ")" : "";
          const leoBit = includeExtra && p.leoText ? " \u00b7 " + p.leoText : "";
          return mk + " " + nm + " " + call + priceBit + leoBit;
        }
        if (p.kind === "td") {
          const detail = includeExtra && p.clock && p.status === "scored" ? " (" + cleanClock(p.clock) + ")" : "";
          return mk + " " + nm + " " + call + ": " + cleanClock(p.label || p.statText) + detail;
        }
        const lbl = p.label ? " (" + cleanClock(p.label) + ")" : "";
        return mk + " " + nm + " " + call + ": " + p.statText + lbl;
      };

      const build = (nameMode, includeExtra, footer) => {
        const lines = props.map(p => fmtLine(p, nameMode, includeExtra));
        return hook + "\n\n" + lines.join("\n") + (footer ? "\n\n" + footer : "");
      };

      return fitFirst([
        build("full", true, cta),
        build("full", false, cta),
        build("full", false, ctaShort),
        build("full", false, ""),
        build("short", false, ctaShort),
        build("short", false, ""),
        build("last", false, "")
      ], 278);
    }

    // No official props on this game: official game call OR high-engagement model vs market read (never hypes a no-call!)
    const aPct = Number(away.leoPct), hPct = Number(home.leoPct);
    const favName = aPct >= hPct ? aName : hName;
    const oppName = aPct >= hPct ? hName : aName;
    const favPct = Math.max(aPct || 0, hPct || 0);
    const dis = state === "pre" ? detectMarketDisagreement(d) : null;

    if (mode === "clean") {
      const head = state === "in" ? (scoreLine + (clk ? " (" + clk + ")" : " (Live)"))
        : state === "post" ? ("Final: " + scoreLine) : matchupWhen;
      const parts = [head];
      if (favPct > 0) {
        let line = "Leo gives the " + favName + " " + Math.round(favPct) + "% to win.";
        if (d.officialCallSummary) line += " Official call: " + expandTeamCodes(d.officialCallSummary, away, home) + ".";
        parts.push(line);
      }
      parts.push("Set before " + startW + ", graded in public.");
      return fitFirst([parts.join("\n\n")], 278);
    }

    if (d.officialCallSummary && state === "pre") {
      const callClean = expandTeamCodes(d.officialCallSummary, away, home);
      const hook = mode === "debate"
        ? ("\uD83D\uDC40 " + matchupWhen + ": Leo's official call is " + callClean + ". #InLeoWeTrust or #FadeLeo?")
        : ("\uD83D\uDEA8 OFFICIAL " + spLbl + " CALL: " + callClean);
      const mid = matchupWhen + (favPct > 0 ? " \u00b7 Leo gives the " + favName + " " + Math.round(favPct) + "% to win." : "");
      const cta = favName + " or " + oppName + "? Reply #InLeoWeTrust or #FadeLeo (breakdown in reply \uD83D\uDC47)";
      const ctaShort = "#InLeoWeTrust or #FadeLeo? Breakdown in reply \uD83D\uDC47";
      return fitFirst([
        hook + "\n\n" + mid + "\n\n" + cta,
        hook + "\n\n" + mid + "\n\n" + ctaShort,
        hook + "\n\n" + mid
      ], 278);
    }

    if (dis && state === "pre") {
      const hook = mode === "debate"
        ? ("\uD83D\uDC40 The line has " + dis.marketLine + ", but Leo gives the " + dis.leoFav + " " + dis.leoPct + "% to win. Who's wrong here?")
        : ("\uD83D\uDEA8 UPSET WATCH? The line has " + dis.marketLine + ", but Leo gives the " + dis.leoFav + " " + dis.leoPct + "% to win.");
      const mid = em + " " + aName + " at " + hName + (d.time ? " \u00b7 " + d.time : "") + " (model read, no official call)";
      const cta = "Model or market? Reply #InLeoWeTrust or #FadeLeo (breakdown in reply \uD83D\uDC47)";
      const ctaShort = "#InLeoWeTrust or #FadeLeo? Breakdown in reply \uD83D\uDC47";
      return fitFirst([
        hook + "\n\n" + mid + "\n\n" + cta,
        hook + "\n\n" + mid + "\n\n" + ctaShort,
        hook + "\n\n" + mid
      ], 278);
    }

    if (state === "in" || state === "post") {
      const head = state === "post" ? ("\uD83D\uDCCA Final: " + scoreLine) : ("\u26A1 Live: " + scoreLine + (clk ? " (" + clk + ")" : ""));
      const mid = favPct > 0
        ? ("Pre-" + startW + " read: Leo had the " + favName + " at " + Math.round(favPct) + "%" + (d.officialCallSummary ? " (" + expandTeamCodes(d.officialCallSummary, away, home) + ")" : "") + ".")
        : "";
      const cta = state === "post" ? "Every read graded in public. Full recap in reply \uD83D\uDC47" : "Who closes this one out? Live card in reply \uD83D\uDC47";
      return fitFirst([
        [head, mid, cta].filter(Boolean).join("\n\n"),
        [head, mid].filter(Boolean).join("\n\n")
      ], 278);
    }

    const head = mode === "debate"
      ? (em + " " + aName + " or " + hName + "? Leo gives the " + favName + " " + Math.round(favPct) + "% to win" + (d.time ? " (" + d.time + ")" : "") + ".")
      : (em + " " + matchupWhen + ": Leo gives the " + favName + " " + Math.round(favPct) + "% to win.");
    const cta = mode === "debate"
      ? "Reply #InLeoWeTrust or #FadeLeo \uD83D\uDC47 Full model breakdown in reply"
      : (favName + " or " + oppName + "? Reply #InLeoWeTrust or #FadeLeo (breakdown in reply \uD83D\uDC47)");
    const ctaShort = "#InLeoWeTrust or #FadeLeo? Breakdown in reply \uD83D\uDC47";
    return fitFirst([
      head + "\n\n" + cta,
      head + "\n\n" + ctaShort,
      head
    ], 278);
  }

  function buildReplyLink(d) {
    const raw = String((d && d.matchupUrl) || window.location.pathname || "/");
    const sport = String((d && d.sport) || "").toLowerCase();
    let boardPath = "/scoreboard/";
    let spCode = "mlb";
    if (sport === "nfl" || /^\/nfl\b/i.test(raw) || /\/nfl\//i.test(raw)) { boardPath = "/nfl/scoreboard/"; spCode = "nfl"; }
    else if (sport === "nba" || /^\/nba\b/i.test(raw) || /\/nba\//i.test(raw)) { boardPath = "/nba/scoreboard/"; spCode = "nba"; }
    const srcTag = "x-hand-" + spCode + (d && d.kind === "board" ? "-board" : "");
    let u;
    try { u = new URL(boardPath, "https://ndhorizon.com"); } catch (e) { return "https://ndhorizon.com" + boardPath + "?c=2&src=" + srcTag + "#signup"; }
    const dt = String((d && d.date) || "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(dt)) u.searchParams.set("d", dt.slice(5, 7) + dt.slice(8, 10));
    // c=2: scoreboards share the dated night card from Dec 7; a new address makes X fetch it fresh (Lynold, 2026-12-07).
    u.searchParams.set("c", "2");
    u.searchParams.set("src", srcTag);
    u.hash = "signup";
    return u.toString();
  }

  function buildReplyText(d) {
    const link = buildReplyLink(d);
    const sp = sportLabel(d && d.sport);
    const lane = (d && d.lane) || (d && d.state === "post" ? "final" : d && d.state === "in" ? "live" : "upcoming");
    const clean = link.replace(/^https?:\/\//, "");
    if (lane === "final") {
      return "Get tomorrow's free " + sp + " card by email before lines move (+ full graded log):\n" + clean;
    }
    if (lane === "live") {
      return "Track live & get tomorrow's free " + sp + " card by email before lines move:\n" + clean;
    }
    return "Get Leo's free " + sp + " card by email before lines move (+ live tracker):\n" + clean;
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
        : "LEO’S LEAN" + (props.length === 1 ? "" : "S");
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
    const tagRight = "Set before " + sportStart(d.sport) + "  \u00b7  Graded in public";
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
    if (parts.length > 2 && /^(da|de|del|della|di|du|van|von|der|la|le|st\.?)$/i.test(parts[parts.length - 2])) return parts.slice(-2).join(" ");
    return parts.length > 1 ? parts[parts.length - 1] : clean;
  }

  function fmtUnits(u) {
    const n = Number(u || 0);
    return (n >= 0 ? "+" : "") + n.toFixed(2) + "u";
  }

  function buildPropBoardTweet(d, style) {
    const mode = style || "timeline";
    const calls = Array.isArray(d.calls) ? d.calls : [];
    const sportTag = sportLabel(d.sport);
    const startW = sportStart(d.sport);
    const em = sportEmoji(d.sport);
    const isNba = String(d.sport || "").toLowerCase() === "nba";
    const kindTitle = d.boardKind === "td"
      ? "Leo NFL Anytime TD Projections"
      : d.boardKind === "rec"
        ? "Leo NFL WR Rec Yards Calls"
        : d.boardKind === "leans"
          ? (d.matchupTitle ? ("Leo NFL Leans: " + d.matchupTitle) : "Leo NFL Leans")
          : isNba
            ? "Leo NBA Player Leans"
            : ("Leo " + sportTag + " Official Props");
    const kindShort = d.boardKind === "td"
      ? "NFL Anytime TD Projections"
      : d.boardKind === "rec"
        ? "NFL WR Rec Yards"
        : d.boardKind === "leans"
          ? (d.matchupTitle ? ("NFL Leans: " + d.matchupTitle) : "NFL Leans")
          : isNba
            ? "NBA Player Leans"
            : (sportTag + " Official Props");
    const whenTag = d.whenLabel || "tonight";
    const fmtFullDate = (iso) => {
      const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) return "";
      const dt = new Date(iso + "T12:00:00Z");
      const wd = dt.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
      return wd + " " + Number(m[2]) + "/" + Number(m[3]) + "/" + m[1];
    };
    const fmtCompactDate = (iso) => {
      const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) return "";
      const dt = new Date(iso + "T12:00:00Z");
      const wd = dt.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
      return wd + " " + Number(m[2]) + "/" + Number(m[3]);
    };
    const fullDateStr = fmtFullDate(d.date);
    const shortDateStr = fmtCompactDate(d.date);
    const forDate = fullDateStr ? (" for " + fullDateStr) : (" " + whenTag);
    const forShortDate = shortDateStr ? (" (" + shortDateStr + ")") : "";
    const s = d.summary || null;
    const settled = s ? ((s.won || 0) + (s.lost || 0) + (s.push || 0) + (s.scored || 0) + (s.missed || 0)) : 0;
    const anyLive = !!(s && s.anyLive);
    const wonN = s ? ((s.won || 0) + (s.scored || 0)) : 0;
    const lostN = s ? ((s.lost || 0) + (s.missed || 0)) : 0;
    const pushN = s ? (s.push || 0) : 0;
    const activeN = s ? (s.active || 0) : 0;
    const recStr = d.recordShort ? (" (Season " + d.recordShort + ")") : "";
    const uBit = s && s.units != null && d.boardKind !== "td" ? (", " + fmtUnits(s.units)) : "";
    const wlStr = wonN + "-" + lostN + (pushN ? "-" + pushN : "") + uBit;
    const itemWord = isNba ? "lean" : (d.boardKind === "td" ? "projection" : "call");

    let head = "";
    let headShort = "";
    let cta = "";
    let ctaShort = "";

    if (mode === "clean") {
      if (settled > 0 || anyLive) {
        const bits = [];
        if (settled > 0) bits.push(wlStr);
        if (activeN > 0) bits.push(activeN + " live");
        head = kindTitle + forDate + ": " + bits.join(", ") + recStr;
      } else {
        head = kindTitle + forDate + " (" + calls.length + " " + itemWord + (calls.length === 1 ? "" : "s") + (d.recordShort ? ", Season " + d.recordShort : "") + "):";
      }
      headShort = kindShort + forShortDate + ": " + (settled ? wlStr : (calls.length + " " + itemWord + (calls.length === 1 ? "" : "s")));
      cta = "Set before " + startW + ", graded in public.";
      ctaShort = "Graded in public.";
    } else if (settled > 0 || anyLive) {
      if (settled > 0 && lostN === 0 && activeN === 0) {
        head = "\uD83E\uDDF9 CLEAN SWEEP: " + wlStr + " on " + kindShort + forDate + recStr + ".";
        headShort = "\uD83E\uDDF9 CLEAN SWEEP: " + wlStr + " on " + kindShort + forShortDate + ".";
        cta = "Drop #InLeoWeTrust if you saw this coming. Full graded log in reply \uD83D\uDC47";
        ctaShort = "#InLeoWeTrust \u00b7 Log in reply \uD83D\uDC47";
      } else if (wonN > lostN && activeN > 0) {
        head = "\uD83D\uDD25 " + wlStr + " and rolling: " + activeN + " still live on " + kindShort + forShortDate + ":";
        headShort = "\uD83D\uDD25 " + wlStr + ", " + activeN + " live" + forShortDate + ":";
        cta = "Which remaining leg hits next? Live tracker in reply \uD83D\uDC47";
        ctaShort = "Which leg hits next? Board in reply \uD83D\uDC47";
      } else if (wonN > lostN && activeN === 0) {
        head = "\uD83D\uDD25 " + wlStr + " on " + kindShort + forDate + recStr + ":";
        headShort = "\uD83D\uDD25 " + wlStr + " on " + kindShort + forShortDate + ":";
        cta = "Drop #InLeoWeTrust \uD83D\uDD25 Full graded record in reply \uD83D\uDC47";
        ctaShort = "#InLeoWeTrust \u00b7 Record in reply \uD83D\uDC47";
      } else if (activeN > 0) {
        head = "\u26A1 Live sweat on " + kindShort + forShortDate + " (" + (settled ? wlStr + ", " : "") + activeN + " live):";
        headShort = "\u26A1 Live sweat" + forShortDate + " (" + activeN + " live):";
        cta = "Which leg cashes next? Live tracker in reply \uD83D\uDC47";
        ctaShort = "Live tracker in reply \uD83D\uDC47";
      } else {
        head = "\uD83D\uDCCA Final on " + kindShort + forDate + ": " + wlStr + recStr + ". Every miss stays on the record:";
        headShort = "\uD83D\uDCCA Final " + kindShort + forShortDate + ": " + wlStr;
        cta = "Full transparent log in reply \uD83D\uDC47";
        ctaShort = "Full log in reply \uD83D\uDC47";
      }
    } else if (mode === "debate") {
      head = "\uD83D\uDC40 " + kindShort + forDate + (d.recordShort ? (" (Season " + d.recordShort + ")") : "") + ". #InLeoWeTrust or #FadeLeo?";
      headShort = "\uD83D\uDC40 #InLeoWeTrust or #FadeLeo: " + kindShort + forShortDate + "?";
      cta = "Drop #InLeoWeTrust or #FadeLeo below \uD83D\uDC47 Full live board in reply";
      ctaShort = "#InLeoWeTrust or #FadeLeo? Board in reply \uD83D\uDC47";
    } else {
      head = d.recordShort
        ? ("\uD83D\uDD25 " + kindShort + forDate + " (" + d.recordShort + "): " + calls.length + " " + itemWord + (calls.length === 1 ? "" : "s") + " set before " + startW + ":")
        : (em + " " + kindShort + forDate + ": " + calls.length + " " + itemWord + (calls.length === 1 ? "" : "s") + " set before " + startW + ":");
      headShort = d.recordShort
        ? ("\uD83D\uDD25 " + d.recordShort + " \u00b7 " + kindShort + forShortDate + ":")
        : (em + " " + kindShort + forShortDate + " (" + calls.length + " " + itemWord + (calls.length === 1 ? "" : "s") + "):");
      cta = "Reply #InLeoWeTrust or #FadeLeo \uD83D\uDC47 Live board in reply";
      ctaShort = "#InLeoWeTrust or #FadeLeo? Board in reply \uD83D\uDC47";
    }

    const compactCall = (txt) => String(txt || "")
      .replace(/\bOver\s+/i, "O")
      .replace(/\bUnder\s+/i, "U")
      .replace(/\bAnytime TD\b/i, "TD")
      .replace(/\bRec Yds\b/i, "REC");

    const render = (hText, nameMode, compactLine, footer) => {
      const lines = calls.map(c => {
        const isPre = !c.status || c.status === "pre";
        const mk = mode === "clean" ? "\u2022" : propMarker(c, isPre, d.sport, isFade);
        const nm = nameMode === "full" ? c.player : nameMode === "short" ? shortPlayer(c.player) : lastNameOnly(c.player);
        const callTxt = compactLine ? compactCall(c.callText) : (c.callText || "");
        if (isPre) {
          return mk + " " + nm + " " + callTxt + (c.price ? " (" + c.price + ")" : "");
        }
        if (c.kind === "td") {
          const clk = !compactLine && c.clock && c.status === "scored" ? " (" + cleanClock(c.clock) + ")" : "";
          return mk + " " + nm + " " + callTxt + ": " + cleanClock(c.label || "Live") + clk;
        }
        const stat = c.statShort || c.statText || "";
        const lbl = c.label ? " (" + cleanClock(c.label) + ")" : "";
        return mk + " " + nm + " " + callTxt + (stat ? ": " + stat : "") + lbl;
      });
      return hText + "\n\n" + lines.join("\n") + (footer ? "\n\n" + footer : "");
    };

    // Pre-game boards with Best Leans lead with them (Lynold, 2026-12-19): list only the Best Leans and
    // point to the board for the rest.
    const bestCalls = calls.filter(c => c && c.best);
    if (bestCalls.length && !(settled > 0 || anyLive) && !isFade && mode !== "clean") {
      const restN = calls.length - bestCalls.length;
      const bHead = em + " " + kindShort + forDate + (d.recordShort ? " (Season " + d.recordShort + ")" : "") + ": Leo's " + bestCalls.length + " Best Lean" + (bestCalls.length === 1 ? "" : "s") + " tonight:";
      const bHeadShort = em + " Leo's Best Leans" + forShortDate + ":";
      const bFoot = (restN > 0 ? "+" + restN + " more calls on the board. " : "") + "Reply #InLeoWeTrust or #FadeLeo \uD83D\uDC47";
      const bFootShort = (restN > 0 ? "+" + restN + " more on the board \uD83D\uDC47" : "Board in reply \uD83D\uDC47");
      const renderBest = (hText, nameMode, compactLine, footer, list) => {
        const lines = list.map(c => {
          const nm = nameMode === "full" ? c.player : nameMode === "short" ? shortPlayer(c.player) : lastNameOnly(c.player);
          const callTxt = compactLine ? compactCall(c.callText) : (c.callText || "");
          return "\u2B50 " + nm + " " + callTxt + (!compactLine && c.price ? " (" + c.price + ")" : "");
        });
        return hText + "\n\n" + lines.join("\n") + (footer ? "\n\n" + footer : "");
      };
      const opts = [];
      for (let k = bestCalls.length; k >= Math.min(3, bestCalls.length); k--) {
        const list = bestCalls.slice(0, k), more = calls.length - k;
        const f = more > 0 ? "+" + more + " more on the board \uD83D\uDC47" : "Board in reply \uD83D\uDC47";
        opts.push(renderBest(bHead, "full", false, k === bestCalls.length ? bFoot : f, list));
        opts.push(renderBest(bHead, "short", true, k === bestCalls.length ? bFootShort : f, list));
        opts.push(renderBest(bHeadShort, "last", true, f, list));
      }
      const fit = opts.find(t => xLen(t) <= 278);
      if (fit) return fit;
    }
    return fitFirst([
      render(head, "full", false, cta),
      render(head, "full", false, ctaShort),
      render(head, "short", false, ctaShort),
      render(head, "short", true, ctaShort),
      render(headShort, "short", true, ctaShort),
      render(headShort, "last", true, ctaShort),
      render(headShort, "last", true, "")
    ], 278);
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
    ctx.fillText(String(d.eyebrow || (d.sport === "nba" ? "LEO’S NBA LEANS" : ("OFFICIAL " + sportLabel(d.sport) + " PROP CALLS"))).toUpperCase(), innerX, y);

    ctx.fillStyle = C.navy;
    ctx.font = "700 38px " + FONT_SERIF;
    ctx.fillText(d.headline || ((d.sport === "nba" ? "Leo’s Leans (" : "Official Prop Calls (") + calls.length + ")"), innerX, y + 30);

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
      const pillWord = d.boardKind === "td" ? "PROJECTION" : (String(d.sport || "").toLowerCase() === "nba" || d.boardKind === "leans") ? "LEO LEAN" : "OFFICIAL CALL";
      drawPill(ctx, calls.length + " " + pillWord + (calls.length === 1 ? "" : "S"), innerX + innerW, y + 26, {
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
      const stLabel = c.badgeLabel || c.label || (c.status && c.status !== "pre" ? c.status : "SET");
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
    const tagRight = "Set before " + sportStart(d.sport) + "  \u00b7  Graded in public";
    ctx.fillText(tagRight, innerX + innerW, fy + 15);

    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (!blob) return reject(new Error("Could not render board image"));
        resolve(blob);
      }, "image/png");
    });
  }

  /* ---------------- EVERGREEN DATA CARD PNG & TWEET (QUIET-DAY GROWTH) ---------------- */

  function buildEvergreenTweet(d, style) {
    const mode = style || "timeline";
    const rows = Array.isArray(d.rows) ? d.rows : [];
    const hTimeline = d.tweetHook || d.headline || "Leo Data Note";
    const hDebate = d.tweetDebate || hTimeline;
    const hClean = d.tweetClean || d.headline || "Leo Data Note";
    const ctaTimeline = d.tweetCta || "Do you use this in your handicap? Full data in reply \uD83D\uDC47";
    const ctaDebate = d.tweetDebateCta || "Drop your take below \uD83D\uDC47 Full hub in reply";
    const ctaClean = d.tweetCleanCta || "Full interactive tracker in reply \uD83D\uDC47";
    const ctaShort = d.tweetCtaShort || "Full hub in reply \uD83D\uDC47";

    const head = mode === "debate" ? hDebate : mode === "clean" ? hClean : hTimeline;
    const cta = mode === "debate" ? ctaDebate : mode === "clean" ? ctaClean : ctaTimeline;
    const bullet = mode === "clean" ? "\u2022" : (d.bulletEmoji || "\u25AA\uFE0F");

    const build = (maxRows, compact, footer) => {
      const lines = rows.slice(0, maxRows).map(r => {
        const txt = compact && r.shortTweetLine ? r.shortTweetLine : (r.tweetLine || (r.title + ": " + (r.metric || r.badge || "")));
        return bullet + " " + txt;
      });
      return [head, lines.join("\n"), footer].filter(Boolean).join("\n\n");
    };

    return fitFirst([
      build(4, false, cta),
      build(4, true, cta),
      build(4, true, ctaShort),
      build(3, true, ctaShort),
      build(3, true, "")
    ], 278);
  }

  async function renderEvergreenCardPng(d) {
    if (document.fonts && document.fonts.ready) {
      try { await document.fonts.ready; } catch (e) {}
    }
    const rows = Array.isArray(d.rows) ? d.rows.slice(0, 4) : [];
    const brandImg = await loadImage("/brand/logos/ndh-icon-gold.svg");

    const W = 1080;
    const padOuter = 32;
    const cardX = padOuter;
    const cardW = W - padOuter * 2;
    const innerX = cardX + 36;
    const innerW = cardW - 72;

    const headerH = 122;
    const rowH = 124;
    const rowGap = 16;
    const footerH = 84;
    const rowsBlockH = rows.length ? (rows.length * rowH + (rows.length - 1) * rowGap) : 120;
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

    // 3. Header
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = C.goldDeep;
    ctx.font = "800 21px " + FONT_SANS;
    ctx.fillText(String(d.eyebrow || "LEO RESEARCH & TOOLS").toUpperCase(), innerX, y);

    ctx.fillStyle = C.navy;
    ctx.font = "700 37px " + FONT_SERIF;
    ctx.fillText(d.headline || "Leo Data Report", innerX, y + 30);

    if (d.subtitle) {
      ctx.fillStyle = C.muted;
      ctx.font = "600 20px " + FONT_SANS;
      ctx.fillText(d.subtitle, innerX, y + 78);
    }

    if (d.headerPill) {
      drawPill(ctx, String(d.headerPill).toUpperCase(), innerX + innerW, y + 24, {
        bg: C.navy, color: "#F5F0E8",
        alignRight: true, fontSize: 19, height: 42, padX: 16
      });
    }

    y += headerH;

    // 4. Stacked Data Rows
    const toneStyle = (tone) => {
      if (tone === "good") return { bg: C.goodBg, color: C.good, border: null };
      if (tone === "warn") return { bg: C.warnBg, color: C.warn, border: null };
      if (tone === "navy") return { bg: C.navy, color: "#F5F0E8", border: null };
      return { bg: C.propBg, color: C.goldDeep, border: C.gold };
    };

    rows.forEach((r, idx) => {
      const ry = y + idx * (rowH + rowGap);
      roundRect(ctx, innerX, ry, innerW, rowH, 22);
      ctx.fillStyle = C.tileBg;
      ctx.fill();
      ctx.strokeStyle = C.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Left numbered / code chip (auto-fit single line or stack away@home cleanly)
      const cx = innerX + 20, cy = ry + 24, cs = 74;
      roundRect(ctx, cx, cy, cs, cs, 16);
      ctx.fillStyle = C.navy;
      ctx.fill();
      ctx.fillStyle = C.gold;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const rawTag = String(r.tag || ("#" + (idx + 1))).trim();
      if (rawTag.includes("@")) {
        const [tTop, tBot] = rawTag.split("@");
        ctx.font = "800 17px " + FONT_SANS;
        ctx.fillText(tTop.slice(0, 4), cx + cs / 2, cy + cs / 2 - 11);
        ctx.fillStyle = "#E7D8AC";
        ctx.font = "700 16px " + FONT_SANS;
        ctx.fillText("@" + (tBot || "").slice(0, 4), cx + cs / 2, cy + cs / 2 + 12);
      } else {
        const lbl = rawTag.slice(0, 5);
        const fs = lbl.length >= 5 ? 16 : lbl.length === 4 ? 18 : 22;
        ctx.font = "800 " + fs + "px " + FONT_SANS;
        ctx.fillText(lbl, cx + cs / 2, cy + cs / 2 + 1);
      }

      const tx = cx + cs + 22;
      const rightEdge = innerX + innerW - 22;

      // Top line: Title + right pill
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = C.navy;
      ctx.font = "800 28px " + FONT_SANS;
      ctx.fillText(r.title || "", tx, ry + 20);

      if (r.badge) {
        const ts = toneStyle(r.tone);
        drawPill(ctx, String(r.badge).toUpperCase(), rightEdge, ry + 18, {
          bg: ts.bg, color: ts.color, border: ts.border,
          alignRight: true, fontSize: 17, height: 34, padX: 14
        });
      }

      // Middle line: Bold stat / metric
      if (r.metric) {
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillStyle = C.ink;
        ctx.font = "800 23px " + FONT_SANS;
        ctx.fillText(r.metric, tx, ry + 56);
      }

      // Bottom line: Context / subline
      if (r.sub) {
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillStyle = C.muted;
        ctx.font = "500 20px " + FONT_SANS;
        ctx.fillText(r.sub, tx, ry + 88);
      }
    });

    y += rowsBlockH + 26;

    // 5. Editorial Leo Footer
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
    ctx.fillText(d.footerRight || "Open research  \u00b7  Free tools & daily cards", innerX + innerW, fy + 15);

    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (!blob) return reject(new Error("Could not render evergreen card image"));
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

    const { filename, tweetText, tweetVariants, replyUrl, replyText, renderBlob, title, subtitle } = cfg;
    const firstReplyCopy = replyText || replyUrl;
    const initLen = xLen(tweetText);
    const stylePills = tweetVariants
      ? `<div class="lcs-styles" role="group" aria-label="Post style">
          <button type="button" class="lcs-style-btn active" data-style="timeline">\uD83D\uDD25 Hook</button>
          <button type="button" class="lcs-style-btn" data-style="debate">\uD83D\uDCAC Debate</button>
          <button type="button" class="lcs-style-btn" data-style="clean">\uD83D\uDCCB Clean</button>
        </div>`
      : "";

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
          ${stylePills}
          <span class="lcs-count${initLen > 280 ? " over" : ""}" id="lcs-count">${initLen} / 280</span>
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

    function updateCount() {
      const n = xLen(ta.value);
      cnt.textContent = n + " / 280";
      cnt.className = "lcs-count" + (n > 280 ? " over" : "");
    }
    function showToast(msg, isErr) {
      toast.textContent = msg;
      toast.className = "lcs-toast show" + (isErr ? " err" : "");
    }
    ta.addEventListener("input", updateCount);

    if (tweetVariants) {
      backdrop.querySelectorAll(".lcs-style-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          const st = btn.dataset.style;
          if (!tweetVariants[st]) return;
          backdrop.querySelectorAll(".lcs-style-btn").forEach(b => b.classList.toggle("active", b === btn));
          ta.value = tweetVariants[st];
          updateCount();
        });
      });
    }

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
      btns.push('<button type="button" class="lcs-btn primary" data-act="native">Post to X (Image + Text) &rarr;</button>');
      btns.push('<button type="button" class="lcs-btn gold" data-act="post-x">Open X with Text + Copy Image &rarr;</button>');
    } else if (canCopyImg) {
      btns.push('<button type="button" class="lcs-btn primary" data-act="post-x">Post to X (Text + Copy Image) &rarr;</button>');
      btns.push('<button type="button" class="lcs-btn gold" data-act="copy-img">Copy Card Image Only</button>');
    } else {
      btns.push('<button type="button" class="lcs-btn gold" data-act="post-x">Open X with Text &rarr;</button>');
    }
    btns.push('<button type="button" class="lcs-btn" data-act="copy-text">Copy Post Text</button>');
    if (blob) {
      btns.push('<button type="button" class="lcs-btn" data-act="download">Save Card PNG</button>');
    }
    btns.push('<button type="button" class="lcs-btn" data-act="copy-reply">Copy First Reply</button>');
    actionsEl.innerHTML = btns.join("");

    actionsEl.addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-act]");
      if (!btn) return;
      const act = btn.dataset.act;
      const currentText = ta.value.trim();
      if (act === "native" && file) {
        // Trigger navigator.share FIRST inside the user gesture (iOS Safari blocks share if awaited clipboard runs before it).
        try {
          const sharePromise = navigator.share({ files: [file], text: currentText, title: title || "Leo Live Card" });
          copyText(currentText).catch(() => {});
          await sharePromise;
          showToast("Sent image + text to Share Sheet (text also copied in case X clears caption).");
        } catch (err) {
          if (err && err.name !== "AbortError") {
            try { await copyText(currentText); } catch (_) {}
            showToast("Share Sheet blocked. Text copied — tap Open X with Text + Copy Image.", true);
          }
        }
      } else if (act === "copy-img" && blob) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
          showToast("Card PNG copied! Open X and tap Paste (Cmd+V / Ctrl+V) to attach the card.");
        } catch (err) {
          showToast("Browser blocked image copy. Use Save Card PNG instead.", true);
        }
      } else if (act === "post-x") {
        let imgCopied = false;
        if (blob && canCopyImg) {
          try {
            await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
            imgCopied = true;
          } catch (_) {}
        }
        if (imgCopied) {
          showToast("Card image copied + opening X with text! Tap Paste inside X to attach the card.");
        } else {
          showToast("Opening X with your text. Tap Save Card PNG to attach the image.");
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
          await copyText(firstReplyCopy);
          showToast("First reply copied! Drop this right under your post so readers can claim the free card.");
        } catch (err) {
          showToast(firstReplyCopy, false);
        }
      }
    });
  }

  async function open(payload) {
    const slug = ((payload.away && payload.away.nick) || "away").toLowerCase().replace(/[^a-z0-9]+/g, "-") +
      "-vs-" + ((payload.home && payload.home.nick) || "home").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const variants = {
      timeline: buildTweetText(payload, "timeline"),
      debate: buildTweetText(payload, "debate"),
      clean: buildTweetText(payload, "clean")
    };
    return openModal({
      filename: "leo-" + slug + "-" + (payload.date || "card") + ".png",
      tweetText: variants.timeline,
      tweetVariants: variants,
      replyUrl: buildReplyLink(payload),
      replyText: buildReplyText(payload),
      renderBlob: () => renderCardPng(payload),
      title: "Share Card to X",
      subtitle: "High-res card image + timeline-ready post text (switch style in 1 tap)."
    });
  }

  async function openPropBoard(payload) {
    const tag = (payload.sport || "nba") + "-" + (payload.boardKind || "props");
    const variants = {
      timeline: buildPropBoardTweet(payload, "timeline"),
      debate: buildPropBoardTweet(payload, "debate"),
      clean: buildPropBoardTweet(payload, "clean")
    };
    const sum = payload && payload.summary;
    const settled = sum ? ((sum.won || 0) + (sum.lost || 0) + (sum.push || 0) + (sum.scored || 0) + (sum.missed || 0)) : 0;
    const lane = sum && sum.anyLive ? "live" : (settled > 0 && (!sum.pre || sum.pre === 0) ? "final" : "upcoming");
    const replyPayload = { sport: payload.sport, matchupUrl: payload.boardUrl || window.location.pathname, date: payload.date, lane };
    return openModal({
      filename: "leo-" + tag + "-" + (payload.date || "board") + ".png",
      tweetText: variants.timeline,
      tweetVariants: variants,
      replyUrl: buildReplyLink(replyPayload),
      replyText: buildReplyText(replyPayload),
      renderBlob: () => renderPropBoardPng(payload),
      title: payload.boardKind === "td" ? "Share TD Projections Board to X" : (String(payload.sport || "").toLowerCase() === "nba" || payload.boardKind === "leans") ? "Share Leo's Leans Board to X" : "Share Official Prop Board to X",
      subtitle: "Full live board PNG + timeline-ready post text (switch style in 1 tap)."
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
    openModal,
    openPropBoard,
    renderCardPng,
    renderPropBoardPng,
    renderEvergreenCardPng,
    buildTweetText,
    buildPropBoardTweet,
    buildEvergreenTweet,
    buildReplyLink,
    buildReplyText,
    xLen,
    buttonHtml,
    boardButtonHtml
  };
})();
