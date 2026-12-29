/* New Dawn Horizon - Interactive Matchup Page Upgrade (NBA, NFL, MLB)
 * 1. Turns long vertical matchup pages into clean, scannable interactive tabs (SEO HTML preserved)
 * 2. Adds Projection-vs-Line visual gap bars onto player prop cards (.vl-card)
 */
(function () {
  "use strict";

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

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
    if (document.getElementById("mu-tabs")) return;
    const anchor = document.querySelector(".leo-box, .lx-box, article, main");
    if (!anchor || !anchor.parentNode) return;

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

    const hub = document.createElement("div");
    hub.id = "mu-hub";
    hub.className = "mu-hub";
    const bar = document.createElement("div");
    bar.id = "mu-tabs";
    bar.className = "mu-tabs";
    bar.setAttribute("role", "navigation");
    bar.setAttribute("aria-label", "Matchup view tabs");
    bar.innerHTML = tabs.map((t, i) => `<button type="button" class="mu-tab${i === 0 ? " active" : ""}" data-mtab="${t.id}">${t.label}</button>`).join("");
    hub.appendChild(bar);
    anchor.parentNode.insertBefore(hub, anchor);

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
    enhancePropCards();
    buildSectionTabs();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
