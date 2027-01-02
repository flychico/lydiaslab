/* New Dawn Horizon - Leo Member Hub Controller (/member-hub/)
 * Handles passwordless Magic-Link sign-in via signup.ndhorizon.com/auth/*
 * and renders the unlocked Member Hub:
 *  1. Live Lab Board (NBA, NFL, and MLB offseason-guarded lanes vs the 200-result proof bar)
 *  2. Nightly Ranked NBA Projection Sheet + NFL WR1/WR2 Receiving Yards Board
 *  3. Member-Only Full NBA Trend Spots + Leo Alignment Board
 *  4. Direct NBA & NFL Member Briefs + Edge Analytics
 */
(function () {
  "use strict";

  // Flip to true once signup.ndhorizon.com custom domain + SESSION_SECRET are live on leo-signup.
  const MEMBER_AUTH_ENABLED = true;
  const AUTH_BASE = "https://signup.ndhorizon.com";
  const ROOT = document.getElementById("mh-root");
  if (!ROOT) return;

  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtP = p => {
    const n = Math.round(Number(p));
    if (!Number.isFinite(n) || n === 0) return "-110";
    return n > 0 ? "+" + n : String(n);
  };
  const DEF_SD = { pts: 6.2, reb: 2.4, ast: 2.2, pra: 8.2 };
  const leanScoreOf = c => {
    if (c.lean_score != null && Number.isFinite(Number(c.lean_score))) return Number(c.lean_score);
    const sd = DEF_SD[String(c.market || "").toLowerCase()] || 4.0;
    return Math.abs(Number(c.gap || 0)) / sd;
  };
  const laneBonus = c => {
    const m = String(c.market || "").toLowerCase(), s = String(c.side || "").toLowerCase();
    return ((m === "reb" && s === "under") || (m === "pra" && s === "over") || (m === "pts" && s === "under")) ? 0.03 : 0;
  };
  const selectBestNba = list => {
    // Sheet rows are already ranked by gap; one row per player.
    if ((list || []).length && list[0].gap != null && list[0].result === undefined) {
      const seen = new Set();
      return list.filter(c => !seen.has(c.player) && seen.add(c.player)).slice(0, 5);
    }
    const ranked = (list || []).slice().sort((a, b) => (leanScoreOf(b) + laneBonus(b)) - (leanScoreOf(a) + laneBonus(a)));
    const strong = ranked.filter(c => leanScoreOf(c) >= 0.45);
    return (strong.length ? strong : ranked).slice(0, 5);
  };

  async function checkSession() {
    if (!MEMBER_AUTH_ENABLED) return { active: false };
    try {
      const r = await fetch(AUTH_BASE + "/auth/me", { credentials: "include", cache: "no-store" });
      if (!r.ok) return { active: false };
      return await r.json();
    } catch {
      return { active: false };
    }
  }

  function renderLoggedOut(labData) {
    const sum = (labData && labData.summary) || { total_lanes: 21, private_test: 18, by_sport: { nba: 9, nfl: 9, mlb: 3 } };
    const lanes = (labData && Array.isArray(labData.lanes)) ? labData.lanes : [];
    const previewLanes = lanes.filter(l => !l.offseason).slice(0, 6);
    const unlockedRows = previewLanes.slice(0, 2);
    const gatedRows = previewLanes.slice(2, 6);

    const laneRowHtml = (l, blurred) => {
      const sp = String(l.sport || "nba").toUpperCase();
      const cur = Number((l.progress && l.progress.current) || l.decided || 0);
      const tgt = Number((l.progress && l.progress.target) || 200);
      const pct = Math.min(100, Math.round((cur / Math.max(1, tgt)) * 100));
      const uVal = Number(l.units || 0);
      const uTxt = (uVal > 0 ? "+" : "") + uVal.toFixed(2) + "u";
      const uCls = uVal > 0 ? "pos" : uVal < 0 ? "neg" : "";
      return `<tr class="${blurred ? "mh-pv-blur" : ""}"${blurred ? ' aria-hidden="true"' : ""}>
        <td><span class="mh-pv-sp ${sp.toLowerCase()}">${esc(sp)}</span> <strong>${esc(l.label || l.lane || "Lane")}</strong></td>
        <td class="num">${esc(l.record || (l.won + "-" + l.lost))}</td>
        <td class="num"><span class="mh-pv-u ${uCls}">${esc(uTxt)}</span></td>
        <td class="num"><div class="mh-pv-prog"><span>${cur} / ${tgt}</span><i><b style="width:${pct}%"></b></i></div></td>
        <td class="num"><span class="mh-pv-st">${esc(l.status_label || "Private test")}</span></td>
      </tr>`;
    };

    const signInPanel = MEMBER_AUTH_ENABLED ? `
      <div class="mh-cmd-signin" aria-label="Member sign in">
        <div class="mh-cmd-si-head">
          <span class="mh-cmd-si-eye">Returning Members</span>
          <h2>1-Click Magic-Link Sign In</h2>
          <p>No password needed. Enter your PayPal or registered email and we send an instant sign-in link (stays active 7 days).</p>
        </div>
        <form class="mh-form" id="mh-login-form">
          <input type="email" id="mh-email" required autocomplete="email" placeholder="member@email.com" aria-label="Member email">
          <button type="submit" class="mh-btn gold" id="mh-send-btn">Email Sign-In Link &rarr;</button>
        </form>
        <div class="mh-msg" id="mh-msg" role="status"></div>
        <div class="mh-cmd-si-foot">Need help? <a href="mailto:support@ndhorizon.com">support@ndhorizon.com</a> &middot; Works on phone &amp; desktop</div>
      </div>
    ` : `
      <div class="mh-cmd-signin" aria-label="Member sign in status">
        <h2>Member Sign In Opens Soon</h2>
        <p>Active members receive every NBA and NFL Member Brief by email before lines move.</p>
        <a href="/nba/previews/" class="mh-btn gold">See Today&rsquo;s NBA Board &rarr;</a>
      </div>
    `;

    ROOT.innerHTML = `
      <div class="ph-proof-bar" role="region" aria-label="Verified model record across NFL, NBA, and MLB">
        <div class="php-links">
          <a href="/nfl/results/"><b>NFL</b> 222-146-2 <span class="php-pill">+21.1u</span></a>
          <a href="/nba/results/"><b>NBA</b> 16 of 50 graded <span class="php-pill">Public log</span></a>
          <a href="/mlb/results/"><b>MLB</b> Returns Opening Day 2027</a>
        </div>
        <div class="php-ctas">
          <a class="php-link" href="/membership/#free">Free card</a>
          <a class="php-btn" href="/membership/#join">Start 7-day free trial</a>
        </div>
      </div>

      <section class="mh-cmd-hero" aria-label="Leo Member Hub overview and sign in">
        <div class="mh-cmd-left">
          <p class="mh-cmd-eye">Leo Member Desk &middot; NFL &middot; NBA &middot; MLB</p>
          <h1 class="mh-cmd-title">Inside the Leo Member Hub</h1>
          <p class="mh-cmd-sub">Every nightly game breakdown, injury step-up, trap line to skip, ranked prop sheet, and our live ${sum.total_lanes}-lane model Lab in one desk.</p>
          <div class="mh-cmd-stats">
            <div class="mh-cmd-stat"><b>${sum.private_test}</b><span>Active Test Lanes</span></div>
            <div class="mh-cmd-stat"><b>${sum.by_sport.nba} NBA &middot; ${sum.by_sport.nfl} NFL</b><span>Live Every Slate</span></div>
            <div class="mh-cmd-stat"><b>${sum.by_sport.mlb} MLB</b><span>Returns Mar 25, 2027</span></div>
          </div>
          <div class="mh-cmd-ctas">
            <a href="/membership/#join" class="mh-btn gold" data-leo-trial-cta="member_hub_hero">Start 7-day free trial ($10/wk or $50/mo) &rarr;</a>
            <a href="/membership/#samples" class="mh-cmd-link">Read a sample brief &rarr;</a>
          </div>
        </div>
        ${signInPanel}
      </section>

      <section class="mh-showcase" aria-label="Interactive preview of the Member Hub">
        <div class="mh-sc-head">
          <div>
            <p class="mh-eyebrow">Live Product Preview</p>
            <h2 class="mh-sc-title">See What Members Unlock Tonight</h2>
          </div>
          <div class="mh-sc-tabs" role="tablist" aria-label="Preview tabs">
            <button type="button" class="mh-sc-tab active" data-pv-tab="lab" role="tab" aria-selected="true">Live Lab Board (${sum.total_lanes} Lanes)</button>
            <button type="button" class="mh-sc-tab" data-pv-tab="brief" role="tab" aria-selected="false">Game Breakdown</button>
            <button type="button" class="mh-sc-tab" data-pv-tab="sheet" role="tab" aria-selected="false">Ranked Prop Sheet</button>
          </div>
        </div>

        <div class="mh-sc-panel active" data-pv-panel="lab">
          <div class="mh-pv-table-wrap">
            <table class="mh-pv-tbl">
              <thead><tr><th>Model Lane</th><th class="num">Record</th><th class="num">Units</th><th class="num">200-Result Proof Bar</th><th class="num">Status</th></tr></thead>
              <tbody>
                ${unlockedRows.map(l => laneRowHtml(l, false)).join("")}
                ${gatedRows.map(l => laneRowHtml(l, true)).join("")}
              </tbody>
            </table>
            <div class="mh-pv-gate">
              <div class="mh-pv-gate-box">
                <span class="mh-pv-gate-eye">Member-Only Live Lab</span>
                <h3>Unlock all ${sum.total_lanes} live lanes across NFL, NBA, and MLB</h3>
                <p>Track real-time win/loss units, closing line movement, and which lanes are clearing the 200-result bar before they go public.</p>
                <div class="mh-pv-gate-actions">
                  <a href="/membership/#join" class="mh-btn gold" data-leo-trial-cta="member_hub_lab_gate">Start 7-day free trial ($10/week or $50/month after) &rarr;</a>
                  <a href="/membership/#samples" class="mh-sample-link">Read a sample brief &rarr;</a>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="mh-sc-panel" data-pv-panel="brief" hidden>
          <div class="mh-pv-brief-grid">
            <div class="mh-pv-brief-card">
              <span class="mh-pv-tag open">Unlocked Preview &middot; Injury Step-Up</span>
              <h3>How a Member Game Breakdown Reads</h3>
              <p>Every NBA and NFL matchup arrives before lines move with projected pace, blowout risk, confirmed out players, who absorbs the usage, and 2 to 3 clean prop spots.</p>
              <div class="mh-pv-callout"><b>Rotation Step-Up Flag:</b> When a starting ball-handler sits, Leo recalculates usage and minutes for the backup creator and compares it directly against the posted line.</div>
            </div>
            <div class="mh-pv-brief-card gated">
              <span class="mh-pv-tag gold">Members Only &middot; Trap Lines to Skip</span>
              <h3>Tonight&rsquo;s Red-Flag Traps &amp; Top 3 Clean Props</h3>
              <div class="mh-pv-blur-block" aria-hidden="true">
                <p>Trap Warning: Blowout risk +14.5 margin with starter minutes capped in Q4. Skip Over on high-usage wing despite recent L5 average.</p>
                <p>Clean Spot #1: Under 22.5 PRA (-111) | Leo projects 19.3 | Line moved 1.0 pt toward Leo.</p>
              </div>
              <a href="/membership/#join" class="mh-btn gold" style="width:100%">Unlock tonight&rsquo;s breakdowns (7 days free) &rarr;</a>
            </div>
          </div>
        </div>

        <div class="mh-sc-panel" data-pv-panel="sheet" hidden>
          <div class="mh-pv-table-wrap">
            <table class="mh-pv-tbl">
              <thead><tr><th>Player</th><th>Market</th><th class="num">Leo Proj</th><th class="num">Market Line</th><th class="num">Gap</th></tr></thead>
              <tbody>
                <tr><td><strong>Aaron Gordon</strong> <span class="dim">Clippers</span></td><td>Under PRA</td><td class="num"><b>19.3</b></td><td class="num">22.5 (-111)</td><td class="num"><span class="mh-pv-u pos">+3.2 edge</span></td></tr>
                <tr class="mh-pv-blur" aria-hidden="true"><td><strong>Member Spot #2</strong> <span class="dim">NBA</span></td><td>Over REB</td><td class="num"><b>11.4</b></td><td class="num">10.5 (-121)</td><td class="num"><span class="mh-pv-u pos">+0.9 edge</span></td></tr>
                <tr class="mh-pv-blur" aria-hidden="true"><td><strong>Member Spot #3</strong> <span class="dim">NBA</span></td><td>Under AST</td><td class="num"><b>6.3</b></td><td class="num">7.5 (-148)</td><td class="num"><span class="mh-pv-u pos">+1.2 edge</span></td></tr>
                <tr class="mh-pv-blur" aria-hidden="true"><td><strong>Member Spot #4</strong> <span class="dim">NFL WR1</span></td><td>Over REC YDS</td><td class="num"><b>84.2</b></td><td class="num">69.5 (-115)</td><td class="num"><span class="mh-pv-u pos">+14.7 yds</span></td></tr>
              </tbody>
            </table>
            <div class="mh-pv-gate">
              <div class="mh-pv-gate-box">
                <span class="mh-pv-gate-eye">Nightly Ranked Sheets</span>
                <h3>Get the full ranked sheet before lines move</h3>
                <p>Sorted by model gap with injury tags, max playable price, and 1-click slip copy inside the Hub.</p>
                <div class="mh-pv-gate-actions">
                  <a href="/membership/#join" class="mh-btn gold">Start 7-day free trial ($10/week or $50/month after) &rarr;</a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="mh-trust-grid" aria-label="Membership assurances">
        <div class="mh-trust-card"><b>Cancel in 1 click anytime</b><span>$0 for 7 days, then $10/week or $50/month. No long-term commitment.</span></div>
        <div class="mh-trust-card"><b>Publicly graded, wins &amp; losses</b><span>Every official call is frozen before tip or kickoff and logged in public.</span></div>
        <div class="mh-trust-card"><b>21+ &middot; Responsible play</b><span>Analysis only, not betting advice. Call 1-800-MY-RESET (1-800-697-3738).</span></div>
      </section>
    `;

    // Wire preview tabs
    ROOT.querySelectorAll("[data-pv-tab]").forEach(btn => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-pv-tab");
        ROOT.querySelectorAll("[data-pv-tab]").forEach(b => {
          const on = b === btn;
          b.classList.toggle("active", on);
          b.setAttribute("aria-selected", on ? "true" : "false");
        });
        ROOT.querySelectorAll("[data-pv-panel]").forEach(p => {
          const on = p.getAttribute("data-pv-panel") === key;
          p.classList.toggle("active", on);
          p.hidden = !on;
        });
      });
    });

    if (!MEMBER_AUTH_ENABLED) return;

    const form = document.getElementById("mh-login-form");
    const emailEl = document.getElementById("mh-email");
    const btn = document.getElementById("mh-send-btn");
    const msg = document.getElementById("mh-msg");

    form.addEventListener("submit", async e => {
      e.preventDefault();
      const email = emailEl.value.trim();
      if (!email) return;
      btn.disabled = true;
      btn.textContent = "Sending link...";
      msg.className = "mh-msg";
      msg.textContent = "";
      try {
        const res = await fetch(AUTH_BASE + "/auth/request-link", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ email, next: "/member-hub/" })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          msg.className = "mh-msg ok";
          msg.textContent = data.message || "If that email has an active membership, a sign-in link is on its way.";
        } else {
          msg.className = "mh-msg err";
          msg.textContent = data.error || "Could not process sign-in request right now.";
        }
      } catch {
        msg.className = "mh-msg err";
        msg.textContent = "Network error. Please try again in a moment.";
      } finally {
        btn.disabled = false;
        btn.textContent = "Email Sign-In Link ->";
      }
    });
  }

  function renderLabBoardSection(labData, sportFilter) {
    const allLanes = (labData && Array.isArray(labData.lanes)) ? labData.lanes : [];
    const sum = (labData && labData.summary) || {
      total_lanes: allLanes.length,
      private_test: 0,
      ready_for_lynold: 0,
      live: 0,
      offseason: 0,
      by_sport: { nba: 0, nfl: 0, mlb: 0 }
    };
    const activeFilter = ["all", "nba", "nfl", "mlb"].includes(sportFilter) ? sportFilter : "all";
    const visibleLanes = activeFilter === "all"
      ? allLanes
      : allLanes.filter(l => l.sport === activeFilter);

    const fmtUnits = l => {
      if (l.offseason) return `<span class="mh-lab-units muted">Offseason</span>`;
      const n = Number(l.units || 0);
      const cls = n > 0 ? "pos" : n < 0 ? "neg" : "muted";
      const txt = (n > 0 ? "+" : "") + n.toFixed(2) + "u";
      return `<span class="mh-lab-units ${cls}">${esc(txt)}</span>`;
    };

    const fmtLineMove = l => {
      if (l.offseason) return `<span class="mh-lab-move muted">Offseason</span>`;
      const tracked = Number(l.tracked_moves || 0);
      const decidedMoves = Number(l.decided_moves || 0);
      const toward = Number(l.moved_toward || 0);
      const against = Number(l.moved_against || 0);
      if (tracked <= 0) {
        return `<span class="mh-lab-move muted">Pending</span><span class="mh-lab-sub">Not yet logged</span>`;
      }
      if (decidedMoves <= 0) {
        return `<span class="mh-lab-move muted">0 moved</span><span class="mh-lab-sub">${tracked} flat before start</span>`;
      }
      const cls = toward > against ? "pos" : "neg";
      const share = l.move_share != null ? `${Number(l.move_share).toFixed(1)}% toward` : "";
      return `<span class="mh-lab-move ${cls}">${toward} toward / ${against} against</span><span class="mh-lab-sub">${esc(share)}</span>`;
    };

    const fmtProgress = l => {
      const prog = l.progress || { current: 0, target: 200, pct: 0 };
      const target = Number(prog.target || 200);
      const current = Number(prog.current || 0);
      const pct = Math.max(0, Math.min(100, Number(prog.pct || 0)));
      if (l.offseason) {
        const until = l.offseason_until || "2027-03-25";
        return `
          <div class="mh-lab-prog">
            <div class="mh-lab-prog-top"><span>0 / ${target}</span><span class="mh-lab-prog-pct">Opens ${esc(until)}</span></div>
            <div class="mh-lab-track"><div class="mh-lab-fill offseason" style="width:0%"></div></div>
          </div>
        `;
      }
      const metCls = current >= target ? " met" : "";
      return `
        <div class="mh-lab-prog">
          <div class="mh-lab-prog-top"><span>${current} / ${target}</span><span class="mh-lab-prog-pct">${pct.toFixed(0)}%</span></div>
          <div class="mh-lab-track"><div class="mh-lab-fill${metCls}" style="width:${pct}%"></div></div>
        </div>
      `;
    };

    const fmtStatus = l => {
      const st = String(l.proof_status || "private_test");
      const label = l.status_label || (st === "offseason" ? "Offseason" : st === "live" ? "Live" : st === "ready_for_lynold" ? "Ready for Lynold's yes" : "Private test");
      let pillCls = "";
      if (st === "live") pillCls = "green";
      else if (st === "ready_for_lynold") pillCls = "navy";
      else if (st === "send_back_to_private") pillCls = "red";
      else if (st === "offseason") pillCls = "muted";

      if (l.offseason) {
        return `<span class="mh-pill ${pillCls}">${esc(label)}</span><span class="mh-lab-sub">Until Opening Day 2027</span>`;
      }
      const c = l.criteria || {};
      return `
        <div>
          <span class="mh-pill ${pillCls}">${esc(label)}</span>
          <div class="mh-lab-checks" aria-label="Proof bar checks">
            <span class="mh-lab-chk${c.has_sample ? " pass" : ""}">200+</span>
            <span class="mh-lab-chk${c.has_positive_units ? " pass" : ""}">+u</span>
            <span class="mh-lab-chk${c.has_positive_line_move ? " pass" : ""}">Line</span>
          </div>
        </div>
      `;
    };

    const rowsHtml = visibleLanes.length ? visibleLanes.map(l => {
      const recSub = l.offseason
        ? "2027 test starts Opening Day"
        : [l.win_pct != null ? `${Number(l.win_pct).toFixed(1)}% win rate` : "", l.before ? `Before that: ${l.before.record}, ${l.before.units > 0 ? "+" : ""}${Number(l.before.units).toFixed(2)}u` : ""].filter(Boolean).join(". ");
      const laneSub = l.offseason
        ? `Offseason guard active until ${l.offseason_until || "2027-03-25"}`
        : (l.since ? `Counting since ${new Date(l.since + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}: ${l.since_what}` : "Private test");
      return `
        <tr class="${l.offseason ? "mh-lab-row-offseason" : ""}" data-lab-lane="${esc(l.id)}">
          <td>
            <span class="mh-lab-sport ${esc(l.sport)}">${esc(l.sport_label)}</span>
            <span class="mh-lab-lane-name">${esc(l.lane_name)}</span>
            <span class="mh-lab-sub">${esc(laneSub)}</span>
          </td>
          <td class="r" data-label="Record">
            <div><b>${esc(l.record)}</b>${recSub ? `<span class="mh-lab-sub">${esc(recSub)}</span>` : ""}</div>
          </td>
          <td class="r" data-label="Units">${fmtUnits(l)}</td>
          <td class="r" data-label="Line Movement"><div>${fmtLineMove(l)}</div></td>
          <td data-label="Progress to 200">${fmtProgress(l)}</td>
          <td class="r" data-label="Proof Bar Status">${fmtStatus(l)}</td>
        </tr>
      `;
    }).join("") : `<tr><td colspan="6" style="color:#64748B;text-align:center;padding:16px">Lab board data is loading or unavailable.</td></tr>`;

    const nbaWin = labData && labData.sports && labData.sports.nba && labData.sports.nba.window;
    const nflWin = labData && labData.sports && labData.sports.nfl && labData.sports.nfl.window;
    const footParts = [];
    if (nbaWin && nbaWin.from && nbaWin.to) footParts.push(`NBA shadow window: ${nbaWin.from} to ${nbaWin.to}`);
    if (nflWin && nflWin.from && nflWin.to) footParts.push(`NFL tracking window: ${nflWin.from} to ${nflWin.to}`);
    footParts.push(`MLB: offseason until Opening Day 2027 (${(labData && labData.proof_bar && labData.proof_bar.mlb_offseason_until) || "2027-03-25"})`);

    return `
      <section class="mh-card mh-lab-card mh-anchor" id="mh-lab" aria-label="Live Lab Board">
        <div class="mh-lab-head">
          <div>
            <h2>Live Lab Board: Private Test Tracker</h2>
            <p class="mh-note" style="margin:0">Every betting lane across NBA, NFL, and MLB tracked live in private. Honest numbers, including negative units. A count starts over when that lane&rsquo;s model or rules change, and the earlier record stays listed.</p>
          </div>
          <div class="mh-view-tabs" role="group" aria-label="Filter Lab board by sport">
            <button type="button" data-lab-sport="all" class="${activeFilter === "all" ? "active" : ""}">All (${sum.total_lanes})</button>
            <button type="button" data-lab-sport="nba" class="${activeFilter === "nba" ? "active" : ""}">NBA (${sum.by_sport.nba})</button>
            <button type="button" data-lab-sport="nfl" class="${activeFilter === "nfl" ? "active" : ""}">NFL (${sum.by_sport.nfl})</button>
            <button type="button" data-lab-sport="mlb" class="${activeFilter === "mlb" ? "active" : ""}">MLB (${sum.by_sport.mlb})</button>
          </div>
        </div>
        <div class="mh-lab-rule-bar">
          <b>Proof bar:</b> 200+ graded results, positive units (&gt;0u), and the line moving Leo&rsquo;s way by tip or kickoff more often than against it, plus Lynold&rsquo;s approval before any lane goes live. Any live lane whose latest 200 graded results drop below the bar returns to private testing.
        </div>
        <div class="mh-tbl-wrap">
          <table class="mh-tbl mh-lab-tbl">
            <thead>
              <tr>
                <th>Lane &amp; Sport</th>
                <th class="r">Record</th>
                <th class="r">Units</th>
                <th class="r">Line Movement</th>
                <th>Progress to 200</th>
                <th class="r">Proof Bar Status</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
        <p class="mh-lab-foot">${esc(footParts.join(" · "))}</p>
      </section>
    `;
  }

  function indexBoxscore(boxDoc) {
    const byGame = new Map();
    const byPlayer = new Map();
    if (!boxDoc || !Array.isArray(boxDoc.games)) return { byGame, byPlayer, hasFinal: false };
    const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    for (const g of boxDoc.games) {
      const key = `${String(g.away || "").toUpperCase()}@${String(g.home || "").toUpperCase()}`;
      byGame.set(key, {
        away: g.away,
        home: g.home,
        away_score: g.away_score,
        home_score: g.home_score
      });
      for (const p of (g.players || [])) {
        const st = p.stats || {};
        const pts = Number(st.points || 0);
        const reb = Number(st.rebounds || 0);
        const ast = Number(st.assists || 0);
        const row = {
          team: p.team,
          minutes: Number(p.minutes || 0),
          dnp: Boolean(p.dnp) || Number(p.minutes || 0) <= 0,
          pts,
          reb,
          ast,
          pra: pts + reb + ast
        };
        const nk = norm(p.name);
        if (nk) byPlayer.set(nk, row);
      }
    }
    return { byGame, byPlayer, hasFinal: boxDoc.games.length > 0 };
  }

  function gradePropFromBox(prop, boxIdx) {
    if (!boxIdx || !boxIdx.hasFinal || !prop) return null;
    const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const b = boxIdx.byPlayer.get(norm(prop.player));
    if (!b) return null;
    if (b.dnp) return { status: "void", label: "DNP · Void", cls: "mh-gb-res-p" };
    const mkt = String(prop.market || "").toLowerCase();
    const act = b[mkt];
    if (act == null || !Number.isFinite(Number(prop.line))) return null;
    const line = Number(prop.line);
    const isUnder = String(prop.side || "").toLowerCase() === "under";
    const status = act === line ? "P" : (isUnder ? (act < line ? "W" : "L") : (act > line ? "W" : "L"));
    const mktLbl = String(prop.market_label || mkt).toUpperCase();
    const word = status === "W" ? "Won" : status === "L" ? "Lost" : "Push";
    const cls = status === "W" ? "mh-gb-res-w" : status === "L" ? "mh-gb-res-l" : "mh-gb-res-p";
    return { status, actual: act, minutes: b.minutes, label: `${word} · ${act} ${mktLbl} (${b.minutes}m)`, cls };
  }

  function renderGameBreakdownSection(analysisMap, dt, selectedGameId, fmtTipEt, fmtDateNice, boxDoc) {
    const games = Object.values(analysisMap || {})
      .filter(g => g && g.game_id)
      .sort((a, b) => String(a.tip_utc || "").localeCompare(String(b.tip_utc || "")));

    if (!games.length) {
      return `
        <section class="mh-card" id="mh-breakdown" aria-label="NBA Game Breakdowns">
          <h2>NBA Games &middot; ${esc(fmtDateNice(dt))}</h2>
          <p class="mh-note" style="margin:0">Breakdowns post once lines and injury reports are in.</p>
        </section>
      `;
    }

    const boxIdx = indexBoxscore(boxDoc);
    let slateW = 0, slateL = 0, slateP = 0, slateV = 0;
    const gameTallies = new Map();
    if (boxIdx.hasFinal) {
      for (const g of games) {
        let gw = 0, gl = 0;
        for (const p of (g.top_props || [])) {
          const r = gradePropFromBox(p, boxIdx);
          if (!r) continue;
          if (r.status === "W") { gw++; slateW++; }
          else if (r.status === "L") { gl++; slateL++; }
          else if (r.status === "P") slateP++;
          else if (r.status === "void") slateV++;
        }
        gameTallies.set(g.game_id, { w: gw, l: gl });
      }
    }

    const nowMs = Date.now();
    const defaultGame = games.find(g => {
      const t = Date.parse(g.tip_utc || "");
      return Number.isFinite(t) && t > nowMs;
    }) || games[0];
    const showAll = selectedGameId === "all";
    const activeId = showAll
      ? "all"
      : (selectedGameId && games.some(g => g.game_id === selectedGameId) ? selectedGameId : defaultGame.game_id);
    const visibleGames = showAll ? games : games.filter(g => g.game_id === activeId);

    const chipsHtml = games.map(g => {
      const tipShort = fmtTipEt(g.tip_utc).replace(" ET", "");
      const gKey = `${String(g.away || "").toUpperCase()}@${String(g.home || "").toUpperCase()}`;
      const fin = boxIdx.byGame.get(gKey);
      const tally = gameTallies.get(g.game_id);
      const suffix = fin
        ? ` · ${fin.away_score}-${fin.home_score}${tally && (tally.w + tally.l) ? ` (${tally.w}-${tally.l})` : ""}`
        : (tipShort ? ` · ${tipShort}` : "");
      return `<button type="button" class="mh-gb-chip${activeId === g.game_id ? " active" : ""}" data-gb-game="${esc(g.game_id)}">${esc(g.away_nick)} @ ${esc(g.home_nick)}${esc(suffix)}</button>`;
    }).join("");

    const cardsHtml = visibleGames.map(g => {
      const sc = g.script || {};
      const inj = g.injuries || {};
      const awayInj = inj.away || {};
      const homeInj = inj.home || {};
      const topProps = Array.isArray(g.top_props) ? g.top_props : [];
      const traps = Array.isArray(g.traps) ? g.traps : [];
      const tipStr = fmtTipEt(g.tip_utc);
      const gKey = `${String(g.away || "").toUpperCase()}@${String(g.home || "").toUpperCase()}`;
      const fin = boxIdx.byGame.get(gKey);
      const tally = gameTallies.get(g.game_id);

      const propsHtml = topProps.length ? topProps.map(p => {
        const sideLbl = String(p.side || "").toLowerCase() === "under" ? "Under" : "Over";
        const moveTxt = (p.open_line != null && p.line_move != null && p.line_move !== 0)
          ? `Open ${p.open_line} -> ${p.line}`
          : "";
        const res = gradePropFromBox(p, boxIdx);
        const playTxt = !res ? mhPlayableTo(p.side, p.line, p.proj) : "";
        const metaLine = [
          `Leo ${Number(p.proj).toFixed(1)}`,
          playTxt,
          p.l5_avg != null ? `L5 ${Number(p.l5_avg).toFixed(1)}` : "",
          p.l10_avg != null ? `L10 ${Number(p.l10_avg).toFixed(1)}` : "",
          p.l10_hit_pct != null ? `${p.l10_hit_pct}% L10` : "",
          moveTxt
        ].filter(Boolean).join(" · ");

        return `
          <div class="mh-gb-prop">
            <div class="mh-gb-prop-top">
              <div>
                <span class="mh-gb-prop-player">${esc(p.player)}</span>
                <span class="mh-gb-prop-team">${esc(p.team_nick || p.team)}</span>
              </div>
              <div class="mh-gb-prop-tags">
                ${res ? `<span class="mh-gb-res-pill ${res.cls}">${esc(res.label)}</span>` : ""}
                <span class="mh-gb-prop-tag">${esc(p.tag || "Prop")}</span>
              </div>
            </div>
            <div class="mh-gb-prop-line">${esc(sideLbl)} ${esc(p.line)} ${esc(p.market_label || String(p.market || "").toUpperCase())} <span class="mh-gb-prop-price">(${esc(fmtP(p.price))})</span></div>
            <div class="mh-gb-meta-line">${esc(metaLine)}</div>
            <p class="mh-gb-prop-reason">${esc(p.reason || "")}</p>
          </div>
        `;
      }).join("") : `<p class="mh-note" style="margin:0">No clean prop cleared the form, injury, and -150 checks in this matchup.</p>`;

      const trapsHtml = traps.length ? `
        <div>
          <p class="mh-gb-subhead">Traps to skip</p>
          <div class="mh-gb-traps">
            ${traps.map(t => {
              const sideLbl = String(t.side || "").toLowerCase() === "under" ? "Under" : "Over";
              const res = gradePropFromBox(t, boxIdx);
              return `
                <div class="mh-gb-trap">
                  <div class="mh-gb-trap-top">
                    <span class="mh-gb-trap-head">${esc(t.player)} (${esc(t.team_nick || t.team)}): ${esc(sideLbl)} ${esc(t.line)} ${esc(t.market_label || "")}</span>
                    <div class="mh-gb-prop-tags">
                      ${res ? `<span class="mh-gb-res-pill ${res.cls}">${esc(res.label)}</span>` : ""}
                      <span class="mh-gb-trap-badge">${esc(t.trap_type || "Trap")}</span>
                    </div>
                  </div>
                  <p>${esc(t.reason || "")}</p>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      ` : "";

      return `
        <article class="mh-gb-game">
          <div class="mh-gb-game-head">
            <div class="mh-gb-game-title">
              <a href="${esc(g.url || "/nba/scoreboard/")}">${esc(g.away_nick)} at ${esc(g.home_nick)}</a>
              ${fin ? `<span class="mh-gb-final-tag">Final · ${esc(g.away)} ${fin.away_score} - ${esc(g.home)} ${fin.home_score}${tally && (tally.w + tally.l) ? ` · Props ${tally.w}-${tally.l}` : ""}</span>` : (tipStr ? `<span class="mh-gb-tip">&middot; ${esc(tipStr)}</span>` : "")}
              ${sc.blowout_watch ? `<span class="mh-gb-blowout-tag">Blowout Watch</span>` : ""}
            </div>
            <div class="mh-gb-script-line">${esc(sc.summary_line || "")}</div>
          </div>
          <div class="mh-gb-body">
            <div class="mh-gb-context">
              ${sc.blowout_note ? `<p class="mh-gb-blowout-note">${esc(sc.blowout_note)}</p>` : ""}
              ${awayInj.summary ? `<p>${esc(awayInj.summary)}</p>` : ""}
              ${homeInj.summary ? `<p>${esc(homeInj.summary)}</p>` : ""}
            </div>
            <div>
              <p class="mh-gb-subhead">Props to watch</p>
              <div class="mh-gb-props-grid">${propsHtml}</div>
            </div>
            ${trapsHtml}
          </div>
        </article>
      `;
    }).join("");

    const slateSummary = boxIdx.hasFinal && (slateW + slateL) > 0
      ? `Final results: <b>${slateW}-${slateL}${slateP ? "-" + slateP : ""}</b>${slateV ? ` (${slateV} DNP)` : ""} across Props to Watch. Research sheet, not graded calls.`
      : `Pick a matchup to see injuries, clean props, and traps to skip. Research sheet, not graded calls.`;

    return `
      <section class="mh-card" id="mh-breakdown" aria-label="NBA Game Breakdowns">
        <div class="mh-gb-toolbar">
          <div>
            <h2 style="margin:0">${boxIdx.hasFinal ? "Games" : "Tonight&rsquo;s Games"} &middot; ${esc(fmtDateNice(dt))}</h2>
            <p class="mh-note" style="margin:2px 0 0">${slateSummary}</p>
          </div>
          <button type="button" class="mh-gb-toggle" data-gb-game="${showAll ? esc(defaultGame.game_id) : "all"}">${showAll ? "Focus 1 game" : `Show all ${games.length} games`}</button>
        </div>
        <div class="mh-gb-filter" role="group" aria-label="Select game" style="margin-bottom:14px">${chipsHtml}</div>
        <div class="mh-gb-list">${cardsHtml}</div>
      </section>
    `;
  }

  function mhPlayableTo(side, lineVal, projVal) {
    const line = Number(lineVal), proj = Number(projVal);
    if (lineVal == null || projVal == null || !Number.isFinite(line) || !Number.isFinite(proj)) return "";
    const fmt = v => Number.isInteger(v) ? String(v) : Number(v).toFixed(1).replace(/\.0$/, "");
    const s = String(side || "").toLowerCase();
    if (s === "over") {
      let hi = Math.floor(proj - 0.5001) + 0.5;
      if (hi < line) hi = line;
      const lim = +hi.toFixed(1);
      return Math.abs(lim - line) < 0.01 ? `At ${fmt(line)} only` : `Play up to ${fmt(lim)}`;
    }
    if (s === "under") {
      let lo = Math.ceil(proj - 0.4999) + 0.5;
      if (lo > line) lo = line;
      const lim = +lo.toFixed(1);
      return Math.abs(lim - line) < 0.01 ? `At ${fmt(line)} only` : `Play down to ${fmt(lim)}`;
    }
    return "";
  }

  function renderLineMovesSection(lm) {
    if (!lm || !lm.leo_rollups) return "";
    const r = lm.leo_rollups;
    const fmtU = u => `${u > 0 ? "+" : ""}${Number(u || 0).toFixed(2)}u`;
    const barCard = (title, b, tone) => {
      if (!b) return "";
      const pct = b.win_pct != null ? b.win_pct : 0;
      const uColor = b.units > 0 ? "#147A52" : b.units < 0 ? "#A63A2E" : "#64748B";
      return `
        <div class="mh-lm-bar-card">
          <small>${esc(title)}</small>
          <div class="mh-lm-bar-val">
            <b>${b.win_pct != null ? esc(b.win_pct + "%") : "-"}</b>
            <span style="color:${uColor}">${esc(fmtU(b.units))}</span>
          </div>
          <div class="mh-lm-track"><div class="mh-lm-fill ${tone}" style="width:${Math.min(100, Math.max(4, pct))}%"></div></div>
          <div class="mh-lm-meta">${b.won}-${b.lost} (${b.n} leans)</div>
        </div>
      `;
    };
    const mktRows = (lm.market_open_vs_close || []).map(row => `
      <tr>
        <td><b>${esc(row.label)}</b></td>
        <td class="num">${row.n}</td>
        <td class="num">${row.over_open_pct != null ? row.over_open_pct + "%" : "-"}</td>
        <td class="num">${row.over_close_pct != null ? row.over_close_pct + "%" : "-"}</td>
        <td class="num">${row.under_close_pct != null ? row.under_close_pct + "%" : "-"}</td>
      </tr>
    `).join("");
    const ex = lm.execution_window || {};
    const rulesHtml = (lm.story && Array.isArray(lm.story.rules) && lm.story.rules.length)
      ? `<ul class="mh-lm-rules">${lm.story.rules.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
    return `
      <section class="mh-card mh-lm-card" id="mh-line-moves" aria-label="NBA Pre-Tip Line Movement Lab">
        <div class="mh-lab-head">
          <div>
            <h2 style="margin:0">NBA Pre-Tip Line Movement Lab</h2>
            <p class="mh-note" style="margin:3px 0 0">${esc(lm.totals.market_props)} market props (${esc(lm.date_range.from)} to ${esc(lm.date_range.to)}) &middot; ${esc(lm.totals.leo_graded_leans)} graded Leo leans &middot; ${ex.stayed_same_pct != null ? esc(ex.stayed_same_pct + "% hold steady in 90-min window") : ""}</p>
          </div>
        </div>
        ${lm.story && lm.story.headline ? `<div class="mh-lm-headline">${esc(lm.story.headline)}</div>` : ""}
        <div class="mh-lm-bars">
          ${barCard("Steam toward Leo", r.toward_all, "good")}
          ${barCard("Flat before tip", r.flat, "")}
          ${barCard("Steam against Leo", r.against_all, "bad")}
        </div>
        ${rulesHtml}
        <div class="mh-tbl-wrap">
          <table class="mh-tbl">
            <thead>
              <tr>
                <th>Open to Close Move</th>
                <th class="num">Props</th>
                <th class="num">Over @ Open</th>
                <th class="num">Over @ Close</th>
                <th class="num">Under @ Close</th>
              </tr>
            </thead>
            <tbody>${mktRows}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  async function renderDashboard(user, preloadedLab) {
    const v = "?v=" + Date.now();
    const [labData, nbaFeed, nflBoard, nbaTrends, trendCallsRec, lineMovesData] = await Promise.all([
      preloadedLab ? Promise.resolve(preloadedLab) : fetch("/data/member-lab.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("/data/nba/props-today.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("/data/nfl/props-workbench.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("/data/trends/nba-library.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("/data/trends/calls/record.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("/data/nba/line-moves-report.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null)
    ]);

    const fmtTipEt = iso => {
      if (!iso) return "";
      try {
        return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
      } catch { return ""; }
    };
    const fmtDateNice = iso => {
      if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || "";
      try {
        const [y, m, d] = iso.split("-").map(Number);
        return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", {
          weekday: "short", month: "short", day: "numeric", timeZone: "UTC"
        });
      } catch { return iso; }
    };
    const fmtU = u => {
      const n = Number(u);
      if (!Number.isFinite(n)) return "0.00u";
      return (n > 0 ? "+" : "") + n.toFixed(2) + "u";
    };
    const calcRec = list => {
      let w = 0, l = 0, p = 0, u = 0;
      for (const c of list) {
        if (c.result === "W") { w++; u += Number(c.units || 0); }
        else if (c.result === "L") { l++; u += Number(c.units || 0); }
        else if (c.result === "P") { p++; }
      }
      return { w, l, p, u, graded: w + l + p };
    };

    // Projection sheets (2026-12-26 cutover): every lined projection, ranked by its gap in standard deviations.
    // Leans and receiving calls are no longer public calls, so there is no record here; the Lab board tracks the lanes.
    const nbaSheet = [];
    for (const pl of (nbaFeed && Array.isArray(nbaFeed.players) ? nbaFeed.players : [])) {
      if (/^out|doubtful/i.test(pl.status || "")) continue;
      for (const mk of ["pts", "reb", "ast", "pra"]) {
        const m = pl.markets && pl.markets[mk];
        if (!m || m.line == null || m.proj == null) continue;
        const gap = Number(m.proj) - Number(m.line), side = gap >= 0 ? "over" : "under";
        nbaSheet.push({ player: pl.player, team: pl.team, market: mk, line: m.line, proj: m.proj, gap, side, tip_utc: pl.tip_utc,
          price: side === "over" ? m.over_odds : m.under_odds, lean_score: Math.abs(gap) / (Number(m.sd) || 6) });
      }
    }
    nbaSheet.sort((a, b) => b.lean_score - a.lean_score);
    const nflByDate = {};
    const nflToday = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    for (const x of (nflBoard && Array.isArray(nflBoard.props) ? nflBoard.props : [])) {
      if (x.market !== "WR_REC_YARDS" || !/^WR[12]$/.test(x.depth || "") || x.date < nflToday) continue;
      const gap = x.line != null ? x.projection - x.line : null;
      (nflByDate[x.date] = nflByDate[x.date] || []).push({ ...x, gap, price: gap == null ? null : gap >= 0 ? x.over_price : x.under_price });
    }
    for (const d of Object.keys(nflByDate)) nflByDate[d].sort((a, b) => Math.abs(b.gap || 0) - Math.abs(a.gap || 0) || b.projection - a.projection);

    const nbaByDate = {};
    const liveNbaDate = (nbaFeed && nbaFeed.date) || "";
    if (liveNbaDate) nbaByDate[liveNbaDate] = nbaSheet;
    const nflDatesAsc = Object.keys(nflByDate).sort();

    // Index Official Trend Calls by game_date
    const trendCallsByDate = {};
    for (const c of (trendCallsRec && Array.isArray(trendCallsRec.calls) ? trendCallsRec.calls : [])) {
      const dt = c.game_date || c.locked_date;
      if (!dt) continue;
      if (!trendCallsByDate[dt]) trendCallsByDate[dt] = [];
      trendCallsByDate[dt].push(c);
    }

    // Build unified chronological date list (like /nba/scoreboard/)
    const dateSet = new Set([
      ...Object.keys(nbaByDate),
      ...Object.keys(trendCallsByDate)
    ]);
    if (liveNbaDate) dateSet.add(liveNbaDate);
    const allDates = Array.from(dateSet).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const latestDate = liveNbaDate || allDates[allDates.length - 1] || "";

    // Read ?d=YYYY-MM-DD from URL if present
    const urlDate = new URLSearchParams(window.location.search).get("d") || "";
    let selectedDate = (urlDate && allDates.includes(urlDate)) ? urlDate : latestDate;
    let nbaFilterMode = "best"; // "best" | "all"
    let labSportFilter = "all"; // "all" | "nba" | "nfl" | "mlb"
    let activeTab = "games"; // "games" | "sheets" | "lab" | "trends"
    let selectedGameId = "";
    const analysisByDate = {};
    if (liveNbaDate && nbaFeed && nbaFeed.game_analysis) {
      analysisByDate[liveNbaDate] = nbaFeed.game_analysis;
    }
    const analysisRequested = new Set(liveNbaDate ? [liveNbaDate] : []);
    function ensureAnalysis(dt) {
      if (!dt || analysisRequested.has(dt)) return;
      analysisRequested.add(dt);
      fetch(`/data/nba/props-${dt}.json` + v, { cache: "no-store" })
        .then(r => r.ok ? r.json() : null)
        .then(doc => {
          if (doc && doc.game_analysis) {
            analysisByDate[dt] = doc.game_analysis;
            if (selectedDate === dt) renderForDate(dt);
          }
        })
        .catch(() => {});
    }

    const boxByDate = {};
    const boxRequested = new Set();
    function ensureBoxscore(dt) {
      if (!dt || boxRequested.has(dt)) return;
      boxRequested.add(dt);
      fetch(`/data/nba/boxscores/${dt}.json` + v, { cache: "no-store" })
        .then(r => r.ok ? r.json() : null)
        .then(doc => {
          if (doc && Array.isArray(doc.games) && doc.games.length) {
            boxByDate[dt] = doc;
            if (selectedDate === dt) renderForDate(dt);
          }
        })
        .catch(() => {});
    }

    function optionLabel(dt) {
      const nice = fmtDateNice(dt);
      const nbaAll = nbaByDate[dt] || [];
      const nbaBest = selectBestNba(nbaAll);
      const nfl = nflByDate[dt] || [];
      const parts = [nice];
      if (nbaBest.length) {
        const r = calcRec(nbaBest);
        parts.push(r.graded ? `${nbaBest.length} NBA (${r.w}-${r.l}, ${fmtU(r.u)})` : `${nbaAll.length} NBA projections`);
      } else if (nbaAll.length) {
        const r = calcRec(nbaAll);
        parts.push(r.graded ? `${nbaAll.length} NBA (${r.w}-${r.l})` : `${nbaAll.length} NBA projections`);
      }
      if (nfl.length) {
        const r = calcRec(nfl);
        parts.push(r.graded ? `${nfl.length} NFL WR (${r.w}-${r.l})` : `${nfl.length} NFL WR`);
      }
      if (dt === latestDate) parts.push("Latest");
      return parts.join(" · ");
    }

    function syncUrl(dt) {
      try {
        const u = new URL(window.location.href);
        if (dt && dt !== latestDate) u.searchParams.set("d", dt);
        else u.searchParams.delete("d");
        window.history.replaceState(null, "", u.pathname + u.search + u.hash);
      } catch {}
    }

    function renderForDate(dt) {
      if (selectedDate !== dt) selectedGameId = "";
      selectedDate = dt;
      syncUrl(dt);
      ensureAnalysis(dt);
      ensureBoxscore(dt);
      const nowMs = Date.now();
      const idx = allDates.indexOf(dt);
      const isLatest = dt === latestDate;
      const dayAnalysis = analysisByDate[dt] || {};
      const dayAnalysisCount = Object.keys(dayAnalysis).length;

      const nbaCalls = nbaByDate[dt] || [];
      const bestNba = selectBestNba(nbaCalls);
      const bestKeys = new Set(bestNba.map(c => `${c.player}|${c.market}|${c.side}`));
      const shownNba = nbaFilterMode === "all" ? nbaCalls : bestNba;

      const isTipped = c => {
        const t = Date.parse(c.tip_utc || "");
        return Number.isFinite(t) && nowMs >= t;
      };
      const isPregamePlayable = c => !c.result && !isTipped(c) && Number(c.price || -120) >= -150;
      const playableNba = bestNba.filter(isPregamePlayable).length;
      const settledOrLiveNba = bestNba.filter(c => c.result || isTipped(c)).length;
      const dayBestRec = calcRec(bestNba);
      const dayShownRec = calcRec(shownNba);

      // NFL WR calls: exact date if available, else most recent NFL slate on/before selectedDate
      let nflDateUsed = dt;
      let nflCalls = nflByDate[dt] || [];
      let nflFallbackNote = "";
      if (!nflCalls.length && nflDatesAsc.length) {
        const next = nflDatesAsc.filter(d => d >= dt);
        nflDateUsed = next.length ? next[0] : nflDatesAsc[nflDatesAsc.length - 1];
        nflCalls = nflByDate[nflDateUsed] || [];
        if (nflDateUsed !== dt) nflFallbackNote = `Next NFL slate: ${fmtDateNice(nflDateUsed)}`;
      }
      const nflDayRec = calcRec(nflCalls);
      const playableNfl = nflCalls.filter(c => !c.result && Number(c.price || -112) >= -135).length;

      // Trends: live alignment board on latest slate, plus historical Official Trend Calls for any date
      const liveTrendDate = (nbaTrends && nbaTrends.date) || liveNbaDate;
      const showLiveTrends = isLatest || (liveTrendDate && dt === liveTrendDate);
      const trendSpots = showLiveTrends ? ((nbaTrends && nbaTrends.tonight_spots) || []) : [];
      const dayTrendCalls = trendCallsByDate[dt] || [];
      const trendAgrees = trendSpots.reduce((acc, g) => acc + [g.side, g.total].filter(x => x && !x.split && x.agree === "agree").length, 0);

      const nbaRows = shownNba.length ? shownNba.map(c => {
        const price = Number(c.price || -120);
        const okPrice = price >= -150;
        const maxCap = "-150";
        const tipStr = fmtTipEt(c.tip_utc);
        const isBest = bestKeys.has(`${c.player}|${c.market}|${c.side}`);
        let badgeCls = "";
        let badgeTxt = (c.gap > 0 ? "+" : "") + Number(c.gap || 0).toFixed(1) + " vs line";
        if (c.result === "W") {
          badgeCls = "green";
          badgeTxt = "Won" + (c.actual != null ? " (" + c.actual + ")" : "") + (c.units != null ? " · " + fmtU(c.units) : "");
        } else if (c.result === "L") {
          badgeCls = "red";
          badgeTxt = "Lost" + (c.actual != null ? " (" + c.actual + ")" : "") + (c.units != null ? " · " + fmtU(c.units) : "");
        } else if (c.result === "P") {
          badgeCls = "";
          badgeTxt = "Push" + (c.actual != null ? " (" + c.actual + ")" : "");
        } else if (c.result === "void") {
          badgeCls = "";
          badgeTxt = "Void (DNP)";
        } else if (isTipped(c)) {
          badgeCls = "";
          badgeTxt = "Live · Tipped";
        }
        return `
          <tr>
            <td><b>${esc(c.player)}</b> <span style="color:#64748B">${esc(c.team || "")}</span>${nbaFilterMode === "all" && isBest ? ` <span class="mh-pill" style="font-size:.6rem;padding:1px 6px">Best</span>` : ""}${tipStr ? `<br><span style="color:#64748B;font-size:.73rem">${esc(dt)} &middot; ${esc(tipStr)}</span>` : ""}</td>
            <td><b>${esc(c.line)} ${esc(String(c.market || "").toUpperCase())}</b></td>
            <td class="r">${esc(c.proj)}</td>
            <td class="r"><b>${fmtP(price)}</b></td>
            <td class="r"><span class="mh-pill ${badgeCls}">${esc(badgeTxt)}</span></td>
          </tr>
        `;
      }).join("") : `<tr><td colspan="5" style="color:#64748B;text-align:center;padding:14px">NBA projections post once lines are up for ${esc(fmtDateNice(dt))}.</td></tr>`;

      const nflRows = nflCalls.slice(0, 8).map(c => {
        const price = Number(c.price || -112);
        const okPrice = price >= -135;
        let badgeCls = "";
        let badgeTxt = c.gap == null ? "Line pending" : (c.gap > 0 ? "+" : "") + c.gap.toFixed(1) + " vs line";
        if (c.result === "W") { badgeCls = "green"; badgeTxt = "Won" + (c.actual != null ? " (" + c.actual + " yds)" : "") + (c.units != null ? " · " + fmtU(c.units) : ""); }
        else if (c.result === "L") { badgeCls = "red"; badgeTxt = "Lost" + (c.actual != null ? " (" + c.actual + " yds)" : "") + (c.units != null ? " · " + fmtU(c.units) : ""); }
        else if (c.result === "P") { badgeCls = ""; badgeTxt = "Push"; }
        return `
          <tr>
            <td><b>${esc(c.player)}</b> <span style="color:#64748B">${esc(c.team || "")} (${esc(c.depth || "WR")})</span>${c.matchup ? `<br><span style="color:#64748B;font-size:.73rem">${esc(nflDateUsed)} &middot; ${esc(c.matchup)}</span>` : ""}</td>
            <td><b>${c.line != null ? esc(c.line) + " rec yds" : "Pending"}</b></td>
            <td class="r">${esc(c.projection)} yds</td>
            <td class="r"><b>${c.price != null ? fmtP(price) : "&mdash;"}</b></td>
            <td class="r"><span class="mh-pill ${badgeCls}">${esc(badgeTxt)}</span></td>
          </tr>
        `;
      }).join("") || `<tr><td colspan="5" style="color:#64748B;text-align:center;padding:14px">NFL receiving projections post during game week.</td></tr>`;

      let trendRows = "";
      if (showLiveTrends && trendSpots.length) {
        trendRows = trendSpots.map(g => {
          const parts = [g.side, g.total].filter(Boolean).map(grp => {
            const cls = grp.split ? "" : grp.agree === "agree" ? "green" : "";
            const tag = grp.split ? "Trends split" : grp.agree === "agree" ? "Trend + Leo agree" : "Disagree";
            return `<tr><td><b>${esc(g.matchup)}</b><br><span style="color:#64748B;font-size:.73rem">${esc(g.date)}</span></td><td><b>${esc(grp.play)}</b><br><span style="color:#64748B;font-size:.73rem">${esc(grp.trend_title || "Conflicting spots")}</span></td><td class="r">${esc(grp.leo_number || "-")}</td><td class="r"><span class="mh-pill ${cls}">${esc(tag)}</span></td></tr>`;
          });
          return parts.join("");
        }).join("");
      } else if (dayTrendCalls.length) {
        trendRows = dayTrendCalls.map(c => {
          const cls = c.result === "W" ? "green" : c.result === "L" ? "red" : "";
          const scoreStr = (c.team_score != null && c.opp_score != null) ? `${c.team_score}-${c.opp_score}` : "";
          const tag = c.result === "W" ? `Won${c.units != null ? " · " + fmtU(c.units) : ""}`
            : c.result === "L" ? `Lost${c.units != null ? " · " + fmtU(c.units) : ""}`
            : c.result === "P" ? "Push" : "Saved";
          return `<tr><td><b>${esc(String(c.sport || "").toUpperCase())} Trend Call</b><br><span style="color:#64748B;font-size:.73rem">${esc(dt)}</span></td><td><b>${esc(c.label || "")}</b><br><span style="color:#64748B;font-size:.73rem">${esc(c.trend_title || "")}${c.trend_record ? " (" + esc(c.trend_record) + ")" : ""}</span></td><td class="r">${esc(scoreStr || "-")}</td><td class="r"><span class="mh-pill ${cls}">${esc(tag)}</span></td></tr>`;
        }).join("");
      } else {
        trendRows = `<tr><td colspan="4" style="color:#64748B;text-align:center;padding:14px">No Official Trend Call logged on ${esc(fmtDateNice(dt))}.</td></tr>`;
      }

      const labSum = (labData && labData.summary) || {
        total_lanes: 0,
        private_test: 0,
        ready_for_lynold: 0,
        live: 0,
        offseason: 0,
        by_sport: { nba: 0, nfl: 0, mlb: 0 }
      };
      const kpiLabBig = labSum.live > 0
        ? `${labSum.live} Live · ${labSum.private_test} Testing`
        : labSum.ready_for_lynold > 0
          ? `${labSum.ready_for_lynold} Ready · ${labSum.private_test} Testing`
          : `${labSum.private_test} Private Tests`;
      const kpiLabSub = `${labSum.by_sport.nba} NBA · ${labSum.by_sport.nfl} NFL · ${labSum.by_sport.mlb} MLB offseason`;

      const kpiNbaBig = (!isLatest || (dayBestRec.graded > 0 && playableNba === 0))
        ? (dayBestRec.graded ? `${dayBestRec.w}-${dayBestRec.l} (${fmtU(dayBestRec.u)})` : `${bestNba.length} Top Edges`)
        : `${nbaCalls.length} Projections`;
      const kpiNbaSub = dayBestRec.graded
        ? `${bestNba.length} top edges · ${nbaCalls.length} total slate rows`
        : "Ranked by gap from the line";

      const kpiNflBig = nflDayRec.graded
        ? `${nflDayRec.w}-${nflDayRec.l} (${fmtU(nflDayRec.u)})`
        : `${nflCalls.length} Projections`;
      const kpiNflSub = `${fmtDateNice(nflDateUsed)} · WR1 and WR2`;

      const kpiTrendBig = showLiveTrends
        ? `${trendAgrees} Agree`
        : (dayTrendCalls.length ? `${dayTrendCalls.filter(c => c.result === "W").length}-${dayTrendCalls.filter(c => c.result === "L").length} Calls` : "0 Calls");
      const kpiTrendSub = showLiveTrends
        ? `${trendSpots.length} active NBA trend games`
        : `${dayTrendCalls.length} Official Trend Call${dayTrendCalls.length === 1 ? "" : "s"} on ${fmtDateNice(dt)}`;

      const optionsHtml = allDates.map(d =>
        `<option value="${esc(d)}"${d === dt ? " selected" : ""}>${esc(optionLabel(d))}</option>`
      ).join("");

      const archiveBadge = isLatest
        ? `<span class="mh-pill green">Live Slate · ${esc(fmtDateNice(dt))}</span>`
        : `<span class="mh-pill">Archive · ${esc(fmtDateNice(dt))}</span>`;

      const labStatusBadge = labSum.total_lanes
        ? `<span class="mh-pill">Lab: ${labSum.private_test} testing · ${labSum.ready_for_lynold} ready · ${labSum.offseason} MLB offseason</span>`
        : "";

      const sheetsPanelHtml = `
        <div class="mh-dash">
          <section class="mh-card" id="mh-nba">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px">
              <div>
                <h2>NBA Projections &middot; ${esc(fmtDateNice(dt))}</h2>
                <p class="mh-note" style="margin:0">${dayShownRec.graded ? `Graded: <b>${dayShownRec.w}-${dayShownRec.l}${dayShownRec.p ? "-" + dayShownRec.p : ""} (${fmtU(dayShownRec.u)})</b> &middot; ` : ""}Leo&rsquo;s number beside the line, ranked by gap. Not graded calls.</p>
              </div>
              <div class="mh-view-tabs" role="group" aria-label="Filter NBA projections">
                <button type="button" data-nba-mode="best" class="${nbaFilterMode === "best" ? "active" : ""}">Top 5 (${bestNba.length})</button>
                <button type="button" data-nba-mode="all" class="${nbaFilterMode === "all" ? "active" : ""}">All Slate (${nbaCalls.length})</button>
              </div>
            </div>
            <div class="mh-tbl-wrap">
              <table class="mh-tbl">
                <thead><tr><th>Player &amp; Tip</th><th>Line</th><th class="r">Leo Proj</th><th class="r">Posted</th><th class="r">Status / Result</th></tr></thead>
                <tbody>${nbaRows}</tbody>
              </table>
            </div>
          </section>

          <section class="mh-card" id="mh-nfl">
            <h2>NFL WR1/WR2 Receiving Yards</h2>
            <p class="mh-note">${nflFallbackNote ? `<b>${esc(nflFallbackNote)}</b> &middot; ` : ""}${nflDayRec.graded ? `Graded: <b>${nflDayRec.w}-${nflDayRec.l} (${fmtU(nflDayRec.u)})</b> &middot; ` : ""}Largest gaps first. Not graded calls.</p>
            <div class="mh-tbl-wrap">
              <table class="mh-tbl">
                <thead><tr><th>Player</th><th>Line</th><th class="r">Leo</th><th class="r">Price</th><th class="r">Status / Result</th></tr></thead>
                <tbody>${nflRows}</tbody>
              </table>
            </div>
          </section>
        </div>
      `;

      const trendsPanelHtml = `
        <div class="mh-dash">
          <section class="mh-card" id="mh-trends">
            <h2>${showLiveTrends ? "NBA Trends + Leo Alignment" : `Official Trend Calls · ${esc(fmtDateNice(dt))}`}</h2>
            <p class="mh-note">${showLiveTrends ? "Active 2-season NBA trend spots paired with Leo&rsquo;s spread or total." : "Official Trend Calls saved on this date with final score and result."}</p>
            <div class="mh-tbl-wrap">
              <table class="mh-tbl">
                <thead><tr><th>${showLiveTrends ? "Game" : "Call"}</th><th>Trend Play</th><th class="r">${showLiveTrends ? "Leo Number" : "Final"}</th><th class="r">${showLiveTrends ? "Alignment" : "Result"}</th></tr></thead>
                <tbody>${trendRows}</tbody>
              </table>
            </div>
          </section>

          <section class="mh-card" id="mh-briefs">
            <h2>Briefs &amp; Results Tools</h2>
            <div class="mh-brief-links">
              <a class="mh-brief-tile" href="/nba/member-brief/"><small>Daily NBA</small><strong>NBA Member Brief &rarr;</strong><span>Slate reads, injuries &amp; ref crews</span></a>
              <a class="mh-brief-tile" href="/nfl/member-brief/"><small>Weekly NFL</small><strong>NFL Member Brief &rarr;</strong><span>QB matchups, wind checks &amp; game reads</span></a>
              <a class="mh-brief-tile" href="/nba/results/"><small>NBA Results</small><strong>NBA Edge Heatmap &rarr;</strong><span>Profit curve &amp; market breakdown</span></a>
              <a class="mh-brief-tile" href="/nfl/results/"><small>NFL Results</small><strong>NFL Edge Heatmap &rarr;</strong><span>Spread &amp; moneyline results</span></a>
            </div>
          </section>
        </div>
      `;

      const activePanelHtml = activeTab === "sheets"
        ? sheetsPanelHtml
        : activeTab === "lab"
          ? (renderLabBoardSection(labData, labSportFilter) + ((labSportFilter === "all" || labSportFilter === "nba") ? renderLineMovesSection(lineMovesData) : ""))
          : activeTab === "trends"
            ? trendsPanelHtml
            : renderGameBreakdownSection(dayAnalysis, dt, selectedGameId, fmtTipEt, fmtDateNice, boxByDate[dt]);

      ROOT.innerHTML = `
        <header class="mh-dash-cmd">
          <div class="mh-dc-top">
            <div class="mh-dc-left">
              <div class="mh-dc-eyebrow"><span class="mh-dot-live">&#9679; Active Member</span> &middot; ${esc(user.email)}</div>
              <h1 class="mh-dc-title">Leo Member Desk${user.name ? " &middot; " + esc(user.name.split(" ")[0]) : ""}</h1>
            </div>
            <div class="mh-dc-controls">
              <div class="mh-date-inline" aria-label="Change date">
                <button type="button" id="mh-prev-day" ${idx <= 0 ? "disabled" : ""} aria-label="Previous date">&larr;</button>
                <select id="mh-date-pick" aria-label="Select date">${optionsHtml}</select>
                <button type="button" id="mh-next-day" ${idx < 0 || idx >= allDates.length - 1 ? "disabled" : ""} aria-label="Next date">&rarr;</button>
              </div>
              <button type="button" class="mh-dc-logout" id="mh-logout-btn">Sign Out</button>
            </div>
          </div>
          <div class="mh-dc-kpis" aria-label="Member Desk summary">
            <div class="mh-dc-kpi"><span>Live Lab Board</span><b>${esc(kpiLabBig)}</b><small>${esc(kpiLabSub)}</small></div>
            <div class="mh-dc-kpi"><span>NBA Slate</span><b>${esc(kpiNbaBig)}</b><small>${esc(kpiNbaSub)}</small></div>
            <div class="mh-dc-kpi"><span>NFL WR Board</span><b>${esc(kpiNflBig)}</b><small>${esc(kpiNflSub)}</small></div>
            <div class="mh-dc-kpi"><span>Trends Alignment</span><b>${esc(kpiTrendBig)}</b><small>${esc(kpiTrendSub)}</small></div>
          </div>
        </header>

        <div class="mh-workspace-tabs mh-ws-upgraded" role="navigation" aria-label="Member Hub views">
          <div class="mh-ws-group" role="tablist">
            <button type="button" role="tab" aria-selected="${activeTab === "games"}" class="mh-ws-tab${activeTab === "games" ? " active" : ""}" data-ws-tab="games">Games <span class="cnt">${dayAnalysisCount}</span></button>
            <button type="button" role="tab" aria-selected="${activeTab === "sheets"}" class="mh-ws-tab${activeTab === "sheets" ? " active" : ""}" data-ws-tab="sheets">Projections <span class="cnt">${nbaCalls.length}</span></button>
            <button type="button" role="tab" aria-selected="${activeTab === "lab"}" class="mh-ws-tab${activeTab === "lab" ? " active" : ""}" data-ws-tab="lab">Lab Board <span class="cnt">${labSum.total_lanes}</span></button>
            <button type="button" role="tab" aria-selected="${activeTab === "trends"}" class="mh-ws-tab${activeTab === "trends" ? " active" : ""}" data-ws-tab="trends">Trends &amp; Briefs</button>
          </div>
          <div class="mh-ws-ext">
            <a href="/nba/previews/">NBA Picks Desk &rarr;</a>
            <a href="/nba/tools/player-props/">Player Props &rarr;</a>
            <a href="/nfl/scoreboard/">NFL Board &rarr;</a>
          </div>
        </div>

        <div class="mh-dash">${activePanelHtml}</div>
      `;

      const logoutBtn = document.getElementById("mh-logout-btn");
      if (logoutBtn) {
        logoutBtn.addEventListener("click", async () => {
          await fetch(AUTH_BASE + "/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
          renderLoggedOut(labData);
        });
      }

      const prevBtn = document.getElementById("mh-prev-day");
      const nextBtn = document.getElementById("mh-next-day");
      const pickSel = document.getElementById("mh-date-pick");
      if (prevBtn) prevBtn.addEventListener("click", () => { if (idx > 0) renderForDate(allDates[idx - 1]); });
      if (nextBtn) nextBtn.addEventListener("click", () => { if (idx >= 0 && idx < allDates.length - 1) renderForDate(allDates[idx + 1]); });
      if (pickSel) pickSel.addEventListener("change", e => { if (e.target.value) renderForDate(e.target.value); });

      ROOT.querySelectorAll("[data-ws-tab]").forEach(btn => {
        btn.addEventListener("click", () => {
          const tab = btn.getAttribute("data-ws-tab");
          if (tab && tab !== activeTab) {
            activeTab = tab;
            renderForDate(selectedDate);
          }
        });
      });

      ROOT.querySelectorAll("[data-gb-game]").forEach(btn => {
        btn.addEventListener("click", () => {
          const gid = btn.getAttribute("data-gb-game");
          if (gid && gid !== selectedGameId) {
            selectedGameId = gid;
            renderForDate(selectedDate);
          }
        });
      });

      ROOT.querySelectorAll("[data-lab-sport]").forEach(btn => {
        btn.addEventListener("click", () => {
          const sp = btn.getAttribute("data-lab-sport");
          if (sp && sp !== labSportFilter) {
            labSportFilter = sp;
            renderForDate(selectedDate);
          }
        });
      });

      ROOT.querySelectorAll("[data-nba-mode]").forEach(btn => {
        btn.addEventListener("click", () => {
          const mode = btn.getAttribute("data-nba-mode");
          if (mode && mode !== nbaFilterMode) {
            nbaFilterMode = mode;
            renderForDate(selectedDate);
          }
        });
      });

      const copyBtn = document.getElementById("mh-copy-slip");
      if (copyBtn) {
        copyBtn.addEventListener("click", () => {
          const playableList = bestNba.filter(isPregamePlayable);
          const text = playableList.length
            ? playableList.map(c => {
                const tip = fmtTipEt(c.tip_utc);
                return `${c.player} (${c.team}) ${String(c.side).toUpperCase()} ${c.line} ${String(c.market).toUpperCase()} ${fmtP(c.price)} [Leo ${c.proj} | Max -150${tip ? " | " + tip : ""}]`;
              }).join("\n")
            : "No pregame playable NBA projections left on this slate.";
          navigator.clipboard && navigator.clipboard.writeText(text).then(() => {
            copyBtn.textContent = "Copied Slip";
            setTimeout(() => { copyBtn.textContent = "Copy Playable Slip"; }, 1800);
          });
        });
      }
    }

    renderForDate(selectedDate);
  }

  async function init() {
    ROOT.innerHTML = `<div class="mh-card" style="text-align:center;color:#64748B">Checking your Leo membership session...</div>`;
    const [sess, labData] = await Promise.all([
      checkSession(),
      fetch("/data/member-lab.json?v=" + Date.now(), { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null)
    ]);
    if (sess && sess.active) await renderDashboard(sess, labData);
    else renderLoggedOut(labData);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
