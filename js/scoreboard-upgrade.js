/* New Dawn Horizon - Interactive Scoreboard Upgrade (NBA, NFL, MLB)
 * 1. Moves live games grid immediately above the fold (above the email signup card)
 * 2. Auto-sizes 2-box market grids cleanly when ML calls are paused
 * 3. Collapses verbose injuries & why-lines into a 1-click "Quick Peek" drawer per card
 * 4. Adds a "Calls & Leans Only" filter button to the control bar
 */
(function () {
  "use strict";

  function enhanceCard(card) {
    if (!card || card.dataset.sbUpgraded === "1") return;
    card.dataset.sbUpgraded = "1";

    const body = card.querySelector(".card-body") || card;
    const hasBadge = !!card.querySelector(".lean-badge, .prop-badge, .sb-props, .sb-td-calls");
    if (hasBadge) card.classList.add("sb-has-edge");

    // 1. Remove any legacy prerendered edge ruler and size 2-box market grids cleanly
    const oldRuler = card.querySelector(".sb-edge-ruler");
    if (oldRuler) oldRuler.remove();
    const mGrid = card.querySelector(".market-grid");
    if (mGrid) {
      const boxCount = mGrid.querySelectorAll(".market-box").length;
      if (boxCount > 0 && boxCount <= 2) {
        mGrid.style.gridTemplateColumns = `repeat(${boxCount}, 1fr)`;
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

  function applyEdgeFilter() {
    const btn = document.querySelector("[data-sb-edge-only]");
    const on = !!(btn && btn.classList.contains("active"));
    const grid = document.getElementById("games");
    if (!grid) return;
    grid.querySelectorAll(".score-card").forEach(card => {
      if (!on) card.style.display = "";
      else card.style.display = card.classList.contains("sb-has-edge") ? "" : "none";
    });
  }

  function enhanceAll() {
    const grid = document.getElementById("games");
    if (!grid) return;
    grid.querySelectorAll(".score-card").forEach(enhanceCard);
    applyEdgeFilter();
  }

  function hoistGamesAboveFold() {
    const main = document.querySelector("main.scoreboard-shell");
    const games = document.getElementById("games");
    const signup = document.getElementById("signup");
    if (!main || !games || !signup) return;
    if (signup.compareDocumentPosition(games) & Node.DOCUMENT_POSITION_FOLLOWING) {
      main.insertBefore(games, signup);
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
      btn.classList.toggle("active");
      applyEdgeFilter();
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
