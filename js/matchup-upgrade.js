/* New Dawn Horizon - Interactive Visual Matchup Page Upgrade (NBA, NFL, MLB)
 * 1. Injects a Broadcast Win-Probability Tug-of-War + Live What-If Injury & Line Simulator
 * 2. Turns long vertical matchup pages into clean, scannable interactive tabs (SEO HTML preserved)
 * 3. Adds Projection-vs-Line visual gap bars onto every player prop card (.vl-card)
 * 4. Adds subtle visual comparison bars to stat tables so mismatches pop visually
 */
(function () {
  "use strict";

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const normCdf = x => {
    const sign = x < 0 ? -1 : 1;
    const z = Math.abs(x) / Math.SQRT2;
    const t = 1 / (1 + 0.3275911 * z);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
    return 0.5 * (1 + sign * y);
  };
  const fairAmerican = p => {
    const q = clamp(p, 0.02, 0.98);
    if (q >= 0.5) return "-" + Math.round((q / (1 - q)) * 100);
    return "+" + Math.round(((1 - q) / q) * 100);
  };

  function detectSport() {
    const p = location.pathname.toLowerCase();
    if (p.startsWith("/nfl/")) return "nfl";
    if (p.startsWith("/nba/")) return "nba";
    return "mlb";
  }

  function extractMatchupBasics() {
    const rawTitle = String(document.title || "").split("|")[0].split(":")[0].trim();
    const m = rawTitle.match(/^(.+?)\s+(?:vs\.?|at)\s+(.+?)(?:\s+(?:Prediction|Odds|Picks|Preview|Props)\b|$)/i);
    const away = m ? m[1].trim() : "Away";
    const home = m ? m[2].trim() : "Home";

    // Parse Leo win chance & team from .leo-box or .lx-chips or spotlight
    let favPct = 55;
    let favIsHome = true;
    const boxText = (document.querySelector(".leo-box, .lx-box, #pick, main") || document.body).textContent || "";
    const pm = boxText.match(/Leo has (?:the )?([A-Za-z0-9 .'-]+?) at (\d{2})%/i) || boxText.match(/Leo gives (?:the )?([A-Za-z0-9 .'-]+?) a (\d{2})%/i);
    if (pm) {
      favPct = clamp(Number(pm[2]), 50, 95);
      const favName = pm[1].trim().toLowerCase();
      const awayWord = away.split(/\s+/).pop().toLowerCase();
      const homeWord = home.split(/\s+/).pop().toLowerCase();
      if (favName.includes(awayWord) && !favName.includes(homeWord)) favIsHome = false;
      else favIsHome = true;
    }

    const homePct = favIsHome ? favPct : (100 - favPct);
    const awayPct = 100 - homePct;

    // Parse market spread if available ("The Line Thunder -2.5" or "The Line Texans by 7")
    let mktMargin = 0; // positive = home favored by X
    const sm = boxText.match(/The Line\s+([A-Za-z0-9 .'-]+?)\s+(?:by\s+)?([+-]?\d+(?:\.\d+)?)/i);
    if (sm) {
      const spTeam = sm[1].trim().toLowerCase();
      const spVal = Math.abs(Number(sm[2]));
      const homeWord = home.split(/\s+/).pop().toLowerCase();
      mktMargin = spTeam.includes(homeWord) ? spVal : -spVal;
    }

    return { away, home, awayPct, homePct, mktMargin };
  }

  function buildInteractiveHub(sport) {
    const anchor = document.querySelector(".leo-box, .lx-box, article, main");
    if (!anchor || document.getElementById("mu-hub")) return;

    const info = extractMatchupBasics();
    const sd = sport === "nfl" ? 12.9 : sport === "nba" ? 13.8 : 3.2;
    // Approximate Leo expected home margin from homePct
    const invNorm = p => {
      // Binary search on normCdf
      let lo = -3.5, hi = 3.5;
      for (let i = 0; i < 20; i++) {
        const mid = (lo + hi) / 2;
        if (normCdf(mid) < p) lo = mid; else hi = mid;
      }
      return (lo + hi) / 2;
    };
    const baseHomeMargin = invNorm(clamp(info.homePct / 100, 0.05, 0.95)) * sd;

    const hub = document.createElement("section");
    hub.id = "mu-hub";
    hub.className = "mu-hub";
    hub.setAttribute("aria-label", "Interactive Matchup Visual Breakdown and What-If Simulator");

    hub.innerHTML = `
      <div class="mu-visual-bar">
        <div class="mu-vb-top">
          <span class="mu-vb-eyebrow">Interactive Matchup Edge Lab · What-If Simulator</span>
          <span class="mu-vb-pill" id="mu-fair-pill">Fair Line: ${info.homePct >= 50 ? info.home : info.away} ${fairAmerican(Math.max(info.homePct, info.awayPct) / 100)}</span>
        </div>
        <div class="mu-tug-labels">
          <span>${info.away} <span class="mu-tug-pct light" id="mu-away-pct">${info.awayPct}%</span></span>
          <span><span class="mu-tug-pct gold" id="mu-home-pct">${info.homePct}%</span> ${info.home}</span>
        </div>
        <div class="mu-tug-track">
          <div class="mu-tug-away" id="mu-bar-away" style="width:${info.awayPct}%"></div>
          <div class="mu-tug-home" id="mu-bar-home" style="width:${info.homePct}%"></div>
        </div>
        <div class="mu-sim">
          <div class="mu-sim-ctl">
            <label for="mu-inj-slider">Late Injury / Roster Swing <b id="mu-inj-val">0.0 pts</b></label>
            <input type="range" id="mu-inj-slider" min="-7" max="7" step="0.5" value="0">
          </div>
          <div class="mu-sim-ctl">
            <label for="mu-line-slider">Your Book Spread (${info.home}) <b id="mu-line-val">${info.mktMargin === 0 ? "PK" : (info.mktMargin > 0 ? "-" + info.mktMargin.toFixed(1) : "+" + Math.abs(info.mktMargin).toFixed(1))}</b></label>
            <input type="range" id="mu-line-slider" min="-14.5" max="14.5" step="0.5" value="${clamp(-info.mktMargin, -14.5, 14.5)}">
          </div>
          <div class="mu-sim-out" id="mu-sim-out">
            <small>Simulated Spread Edge</small>
            <b id="mu-edge-val">0.0 pts</b>
          </div>
        </div>
      </div>
    `;

    // Insert right before the main analysis box (or inside main after h1)
    if (anchor.parentNode) {
      anchor.parentNode.insertBefore(hub, anchor);
    }

    const injSlider = document.getElementById("mu-inj-slider");
    const lineSlider = document.getElementById("mu-line-slider");
    const injVal = document.getElementById("mu-inj-val");
    const lineVal = document.getElementById("mu-line-val");
    const awayPctEl = document.getElementById("mu-away-pct");
    const homePctEl = document.getElementById("mu-home-pct");
    const barAway = document.getElementById("mu-bar-away");
    const barHome = document.getElementById("mu-bar-home");
    const fairPill = document.getElementById("mu-fair-pill");
    const simOut = document.getElementById("mu-sim-out");
    const edgeVal = document.getElementById("mu-edge-val");

    function recalc() {
      const adj = Number(injSlider.value); // positive helps home, negative helps away
      const bookHomeSpread = Number(lineSlider.value); // e.g. -3.5 means home -3.5
      const simHomeMargin = baseHomeMargin + adj;
      const pHome = clamp(normCdf(simHomeMargin / sd), 0.04, 0.96);
      const hp = Math.round(pHome * 100);
      const ap = 100 - hp;

      injVal.textContent = adj === 0 ? "0.0 pts" : (adj > 0 ? `+${adj.toFixed(1)} ${info.home.split(" ").pop()}` : `+${Math.abs(adj).toFixed(1)} ${info.away.split(" ").pop()}`);
      lineVal.textContent = bookHomeSpread === 0 ? "PK" : (bookHomeSpread > 0 ? `+${bookHomeSpread.toFixed(1)}` : bookHomeSpread.toFixed(1));

      awayPctEl.textContent = ap + "%";
      homePctEl.textContent = hp + "%";
      barAway.style.width = ap + "%";
      barHome.style.width = hp + "%";

      const favName = hp >= 50 ? info.home : info.away;
      const favP = Math.max(pHome, 1 - pHome);
      fairPill.textContent = `Fair ML: ${favName} ${fairAmerican(favP)} · Leo Margin: ${simHomeMargin >= 0 ? info.home.split(" ").pop() + " -" + Math.abs(simHomeMargin).toFixed(1) : info.away.split(" ").pop() + " -" + Math.abs(simHomeMargin).toFixed(1)}`;

      // Home cover margin = simHomeMargin + bookHomeSpread
      const coverDiff = simHomeMargin + bookHomeSpread;
      const sideLabel = coverDiff >= 0 ? `${info.home.split(" ").pop()} ${bookHomeSpread > 0 ? "+" + bookHomeSpread.toFixed(1) : bookHomeSpread.toFixed(1)}` : `${info.away.split(" ").pop()} ${-bookHomeSpread > 0 ? "+" + (-bookHomeSpread).toFixed(1) : (-bookHomeSpread).toFixed(1)}`;
      const absEdge = Math.abs(coverDiff);
      edgeVal.textContent = `${sideLabel} (+${absEdge.toFixed(1)} pts)`;
      simOut.classList.toggle("neg", absEdge < 1.5);
    }

    injSlider.addEventListener("input", recalc);
    lineSlider.addEventListener("input", recalc);
    recalc();
  }

  function enhancePropCards() {
    document.querySelectorAll(".vl-card").forEach(card => {
      if (card.dataset.muEnhanced === "1") return;
      card.dataset.muEnhanced = "1";
      const headEl = card.querySelector(".vl-title, .vl-head, h3, h4");
      const txt = (headEl ? headEl.textContent : card.textContent) || "";
      const isUnder = /\bUnder\b/i.test(txt);
      const isOver = !isUnder && /\bOver\b/i.test(txt);
      if (!isOver && !isUnder) return;

      const nums = [...card.querySelectorAll(".vl-num b")].map(el => {
        const m = el.textContent.match(/(\d+(?:\.\d+)?)/);
        return m ? Number(m[1]) : null;
      }).filter(v => v != null);
      if (nums.length < 2) return;

      const leo = nums[0];
      const line = nums[1];
      const diff = Math.abs(leo - line);
      const pct = clamp((diff / Math.max(1.5, line * 0.28)) * 100, 14, 100);

      const bar = document.createElement("div");
      bar.className = "mu-prop-bar-wrap";
      bar.innerHTML =
        `<div class="mu-prop-bar-head"><span>Leo ${leo} vs Line ${line}</span><span style="color:${isOver ? "#147A52" : "#9A7417"}">${isOver ? "OVER" : "UNDER"} by ${diff.toFixed(1)}</span></div>` +
        `<div class="mu-prop-bar-track"><div class="mu-prop-bar-fill ${isOver ? "over" : "under"}" style="width:${pct.toFixed(0)}%"></div></div>`;
      card.appendChild(bar);
    });
  }

  function buildSectionTabs() {
    const hub = document.getElementById("mu-hub");
    if (!hub || document.getElementById("mu-tabs")) return;

    // Collect major sections on the matchup page
    const candidates = [...document.querySelectorAll("section[id], div[id].card, div[id].sec")].filter(el => {
      const id = el.id || "";
      if (!id || id === "mu-hub" || id === "nav" || id === "footer") return false;
      return el.offsetHeight > 40;
    });
    if (candidates.length < 3) return;

    const bucketFor = el => {
      const s = (el.id + " " + (el.textContent || "").slice(0, 120)).toLowerCase();
      if (/prop|lean|rec|td|touchdown|scorer|vs-line/.test(s)) return "props";
      if (/injur|step-up|out|missing|availability/.test(s)) return "injuries";
      if (/ref|ump|trend|weather|head-to-head|h2h/.test(s)) return "context";
      if (/model|why|scoring|key-matchup|qb|defense/.test(s)) return "breakdown";
      return "other";
    };

    const groups = { props: [], breakdown: [], injuries: [], context: [] };
    candidates.forEach(el => {
      const b = bucketFor(el);
      if (groups[b]) groups[b].push(el);
    });

    const tabs = [{ id: "all", label: "Full Breakdown" }];
    if (groups.props.length) tabs.push({ id: "props", label: "Player Props" });
    if (groups.breakdown.length) tabs.push({ id: "breakdown", label: "Matchup & Model" });
    if (groups.injuries.length) tabs.push({ id: "injuries", label: "Injuries & Step-Ups" });
    if (groups.context.length) tabs.push({ id: "context", label: "Refs & Trends" });
    if (tabs.length < 3) return;

    const bar = document.createElement("nav");
    bar.id = "mu-tabs";
    bar.className = "mu-tabs";
    bar.setAttribute("aria-label", "Matchup view tabs");
    bar.innerHTML = tabs.map((t, i) => `<button type="button" class="mu-tab${i === 0 ? " active" : ""}" data-mtab="${t.id}">${t.label}</button>`).join("");
    hub.appendChild(bar);

    bar.querySelectorAll("button").forEach(btn => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.mtab;
        bar.querySelectorAll("button").forEach(b => b.classList.toggle("active", b === btn));
        candidates.forEach(el => {
          if (mode === "all") el.classList.remove("mu-hidden-tab");
          else {
            const b = bucketFor(el);
            el.classList.toggle("mu-hidden-tab", b !== mode);
          }
        });
      });
    });
  }

  function init() {
    const sport = detectSport();
    buildInteractiveHub(sport);
    enhancePropCards();
    buildSectionTabs();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
