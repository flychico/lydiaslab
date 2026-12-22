/* New Dawn Horizon - Interactive Scoreboard Upgrade (NBA, NFL, MLB)
 * 1. Moves live games grid immediately above the fold (above the email signup card)
 * 2. Adds a visual Leo-vs-Line Edge Ruler onto every game card
 * 3. Collapses verbose injuries & why-lines into a 1-click "Quick Peek" drawer per card
 * 4. Adds a "Calls & Leans Only" filter button to the control bar
 */
(function () {
  "use strict";

  function parseSpreadNum(text) {
    if (!text) return null;
    if (/^(even|pk)$/i.test(String(text).trim())) return 0;
    const m = String(text).match(/([+-]?\d+(?:\.\d+)?)/);
    return m ? Number(m[1]) : null;
  }

  function enhanceCard(card) {
    if (!card || card.dataset.sbUpgraded === "1") return;
    card.dataset.sbUpgraded = "1";

    const body = card.querySelector(".card-body") || card;
    const hasBadge = !!card.querySelector(".lean-badge, .prop-badge, .lotto-badge, .sb-props, .sb-td-calls");
    if (hasBadge) card.classList.add("sb-has-edge");

    // 1. Add visual Leo-vs-Line Edge Ruler if market-grid has Leo spread + The Line
    const boxes = card.querySelectorAll(".market-grid .market-box");
    if (boxes.length >= 2 && !card.querySelector(".sb-edge-ruler")) {
      const leoVal = (boxes[0].querySelector(".market-value") || {}).textContent || "";
      const lineVal = (boxes[1].querySelector(".market-value") || {}).textContent || "";
      const leoN = parseSpreadNum(leoVal);
      const lineN = parseSpreadNum(lineVal);
      if (leoN != null && lineN != null) {
        const teamOf = s => String(s || "").replace(/[+-]?\d+(?:\.\d+)?/g, "").replace(/\b(even|pk)\b/gi, "").trim().toLowerCase();
        const tLeo = teamOf(leoVal), tLine = teamOf(lineVal);
        const opposite = tLeo && tLine && tLeo !== tLine;
        const diff = opposite ? (Math.abs(leoN) + Math.abs(lineN)) : Math.abs(Math.abs(leoN) - Math.abs(lineN));
        const pct = Math.min(100, Math.max(12, (diff / 6) * 100));
        const ruler = document.createElement("div");
        ruler.className = "sb-edge-ruler";
        ruler.innerHTML =
          `<div class="sb-edge-head">` +
            `<span class="sb-edge-tag">Leo vs. Market Spread</span>` +
            `<span class="sb-edge-gap${diff < 1.5 ? " tight" : ""}">${diff < 0.2 ? "Aligned" : diff.toFixed(1) + " pt gap" + (opposite ? " · Opposite sides" : "")}</span>` +
          `</div>` +
          `<div class="sb-ruler-track"><div class="sb-ruler-bar" style="left:0;width:${pct.toFixed(0)}%"></div></div>` +
          `<div class="sb-ruler-labels"><span>Leo: <b>${leoVal.trim()}</b></span><span>Market: <b>${lineVal.trim()}</b></span></div>`;
        const mGrid = card.querySelector(".market-grid");
        if (mGrid && mGrid.parentNode) mGrid.parentNode.insertBefore(ruler, mGrid);
      }
    }

    // 2. Tuck verbose why-lines + out-list into a 1-click Quick Peek drawer so cards stay crisp
    const extras = [...body.querySelectorAll(":scope > .why-line, :scope > .out-list")];
    if (extras.length && !body.querySelector(".sb-peek-btn")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sb-peek-btn";
      const hasInj = extras.some(el => el.classList.contains("out-list"));
      btn.innerHTML = `<span>${hasInj ? "Quick Peek: Injuries & Model Read" : "Quick Peek: Model Read"}</span><span class="sb-peek-chev">▾</span>`;

      const wrap = document.createElement("div");
      wrap.className = "sb-peek-body";
      const foot = body.querySelector(".card-foot-row");
      extras.forEach(el => wrap.appendChild(el));

      btn.addEventListener("click", e => {
        e.stopPropagation();
        const open = wrap.classList.toggle("open");
        const chev = btn.querySelector(".sb-peek-chev");
        if (chev) chev.textContent = open ? "▴" : "▾";
      });
      wrap.addEventListener("click", e => e.stopPropagation());

      if (foot && foot.parentNode === body) {
        body.insertBefore(btn, foot);
        body.insertBefore(wrap, foot);
      } else {
        body.appendChild(btn);
        body.appendChild(wrap);
      }
    }
  }

  function enhanceAll() {
    const grid = document.getElementById("games");
    if (!grid) return;
    grid.querySelectorAll(".score-card").forEach(enhanceCard);
  }

  function hoistGamesAboveFold() {
    const main = document.querySelector("main.scoreboard-shell");
    const games = document.getElementById("games");
    const signup = document.getElementById("signup");
    const bestLeans = document.getElementById("sb-best-leans");
    if (!main || !games || !signup) return;
    // Move games grid (and Best Leans strip if present) right before #signup so live games appear above the fold
    if (signup.compareDocumentPosition(games) & Node.DOCUMENT_POSITION_FOLLOWING) {
      main.insertBefore(games, signup);
      if (bestLeans) main.insertBefore(bestLeans, signup);
    }
  }

  function addCallsOnlyFilter() {
    const vc = document.querySelector(".view-controls");
    if (!vc || vc.querySelector("[data-sb-edge-only]")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "control-btn";
    btn.dataset.sbEdgeOnly = "1";
    btn.textContent = "Calls & Leans";
    btn.addEventListener("click", () => {
      const on = btn.classList.toggle("active");
      const grid = document.getElementById("games");
      if (!grid) return;
      grid.querySelectorAll(".score-card").forEach(card => {
        if (!on) card.style.display = "";
        else card.style.display = card.classList.contains("sb-has-edge") ? "" : "none";
      });
    });
    vc.appendChild(btn);
  }

  function init() {
    hoistGamesAboveFold();
    addCallsOnlyFilter();
    enhanceAll();
    const grid = document.getElementById("games");
    if (grid && typeof MutationObserver !== "undefined") {
      const obs = new MutationObserver(() => enhanceAll());
      obs.observe(grid, { childList: true });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
