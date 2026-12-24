/* New Dawn Horizon - Leo Member Hub Controller (/member-hub/)
 * Handles passwordless Magic-Link sign-in via signup.ndhorizon.com/auth/*
 * and renders the unlocked Member Command Center:
 *  1. Best Leans Priority Board with Max Playable Price & 1-click Copy Slip
 *  2. NFL WR1/WR2 Receiving Yards Priority Board with Max Playable Price
 *  3. Member-Only Full NBA Trend Spots + Leo Alignment Board
 *  4. Direct NBA & NFL Member Briefs + Morning Review Hub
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
  const isNbaBest = (m, s) =>
    (m === "reb" && s === "under") ||
    (m === "ast" && s === "under") ||
    (m === "pra" && s === "over");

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

  function renderLoggedOut() {
    const signInCard = MEMBER_AUTH_ENABLED ? `
        <section class="mh-card" aria-label="Member sign in">
          <h2>Member Sign In</h2>
          <p class="mh-note">No password needed. Enter the email tied to your PayPal membership (or the delivery email you registered).</p>
          <div class="mh-steps" aria-label="How sign in works">
            <div class="mh-step"><b>1. Enter email</b>Use your PayPal or registered email.</div>
            <div class="mh-step"><b>2. Click 1-click link</b>Arrives in your inbox in seconds.</div>
            <div class="mh-step"><b>3. Stay signed in</b>Works across the site for 7 days.</div>
          </div>
          <form class="mh-form" id="mh-login-form">
            <input type="email" id="mh-email" required autocomplete="email" placeholder="member@email.com" aria-label="Member email">
            <button type="submit" class="mh-btn" id="mh-send-btn">Email Sign-In Link &rarr;</button>
          </form>
          <div class="mh-msg" id="mh-msg" role="status"></div>
          <p style="font-size:.76rem;color:#64748B;margin:12px 0 0">Don&rsquo;t see it? Check spam or promotions, or write to <a href="mailto:support@ndhorizon.com" style="color:#1A2535;font-weight:700">support@ndhorizon.com</a>.</p>
        </section>
    ` : `
        <section class="mh-card" aria-label="Member sign in status">
          <h2>Member Sign In Opens Soon</h2>
          <p class="mh-note">Web sign-in for the Leo Member Hub is being connected now. While it is being set up, active members receive every NBA and NFL Member Brief by email before lines move.</p>
          <p style="font-size:.82rem;color:#475569;line-height:1.55;margin:0 0 14px">Already a member and want to update your delivery email? Write to <a href="mailto:support@ndhorizon.com" style="color:#1A2535;font-weight:700">support@ndhorizon.com</a>.</p>
          <a href="/nba/previews/" class="mh-btn">See Today&rsquo;s NBA Board &rarr;</a>
        </section>
    `;

    ROOT.innerHTML = `
      <header class="mh-hero">
        <div>
          <p class="mh-eyebrow">New Dawn Horizon · Leo Members Only</p>
          <h1 class="mh-title">Leo Member Hub</h1>
          <p class="mh-sub">Best Leans Priority Board with Max Playable Prices, full trend alignments, and daily NBA &amp; NFL Member Briefs.</p>
        </div>
      </header>

      <div class="mh-gate-grid">
        ${signInCard}

        <section class="mh-card" aria-label="What unlocks inside">
          <h2>What Unlocks Inside Member Hub</h2>
          <p class="mh-note">Built to give members an actionable edge over the public board before lines move.</p>
          <ul class="mh-perk-list">
            <li><b>1. Best Leans Priority Board + Max Playable Price</b>Tonight&rsquo;s top NBA REB Unders, AST Unders, PRA Overs, and NFL WR1/WR2 Receiving Yards calls with exact price ceilings (play up to -150, pass worse) and 1-click Copy Slip.</li>
            <li><b>2. Full NBA &amp; NFL Member Briefs</b>Every call&rsquo;s plain-English reasoning, starting QBs, late injury step-ups, referee crews, and morning miss reviews in one place.</li>
            <li><b>3. Full Trend + Leo Alignment Board</b>Every active 2-season-proven NBA trend spot paired with Leo&rsquo;s spread and total projection, flagging where the trend and Leo agree.</li>
          </ul>
          <a href="/membership/#join" class="mh-btn gold">Start 7-Day Free Trial ($0 for 7 days, then $10/wk) &rarr;</a>
        </section>
      </div>
    `;

    if (!MEMBER_AUTH_ENABLED) return;

    const form = document.getElementById("mh-login-form");
    const emailEl = document.getElementById("mh-email");
    const btn = document.getElementById("mh-send-btn");
    const msg = document.getElementById("mh-msg");
    if (emailEl && window.innerWidth >= 768) emailEl.focus();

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

  async function renderDashboard(user) {
    const v = "?v=" + Date.now();
    const [nbaFeed, nflRec, nbaTrends] = await Promise.all([
      fetch("/data/nba/props-today.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("/data/nfl/rec-picks/record.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("/data/trends/nba-library.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null)
    ]);

    const nowMs = Date.now();
    const fmtTipEt = iso => {
      if (!iso) return "";
      try {
        return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
      } catch { return ""; }
    };
    const slateDate = (nbaFeed && nbaFeed.date) || "";
    const nbaCalls = (nbaFeed && nbaFeed.official_calls) || [];
    const bestNba = nbaCalls.filter(c => isNbaBest(String(c.market || "").toLowerCase(), String(c.side || "").toLowerCase()));
    const isTipped = c => {
      const t = Date.parse(c.tip_utc || "");
      return Number.isFinite(t) && nowMs >= t;
    };
    const isPregamePlayable = c => !c.result && !isTipped(c) && Number(c.price || -120) >= -150;
    const playableNba = bestNba.filter(isPregamePlayable).length;
    const settledOrLiveNba = bestNba.filter(c => c.result || isTipped(c)).length;
    const latestNflDay = nflRec && Array.isArray(nflRec.days) && nflRec.days.length ? nflRec.days[0] : null;
    const nflCalls = (latestNflDay && latestNflDay.calls) || [];
    const playableNfl = nflCalls.filter(c => !c.result && Number(c.price || -112) >= -135).length;
    const trendSpots = (nbaTrends && nbaTrends.tonight_spots) || [];
    const trendAgrees = trendSpots.reduce((acc, g) => acc + [g.side, g.total].filter(x => x && !x.split && x.agree === "agree").length, 0);

    const nbaRows = bestNba.length ? bestNba.map(c => {
      const price = Number(c.price || -120);
      const okPrice = price >= -150;
      const maxCap = "-150";
      const tipStr = fmtTipEt(c.tip_utc);
      let badgeCls = okPrice ? "green" : "red";
      let badgeTxt = okPrice ? "Play to " + maxCap : "Pass (past " + maxCap + ")";
      if (c.result === "W") {
        badgeCls = "green";
        badgeTxt = "Won" + (c.actual != null ? " (" + c.actual + ")" : "");
      } else if (c.result === "L") {
        badgeCls = "red";
        badgeTxt = "Lost" + (c.actual != null ? " (" + c.actual + ")" : "");
      } else if (c.result === "P") {
        badgeCls = "";
        badgeTxt = "Push" + (c.actual != null ? " (" + c.actual + ")" : "");
      } else if (isTipped(c)) {
        badgeCls = "";
        badgeTxt = "Live · Tipped";
      }
      return `
        <tr>
          <td><b>${esc(c.player)}</b> <span style="color:#64748B">${esc(c.team || "")}</span>${tipStr ? `<br><span style="color:#64748B;font-size:.73rem">${esc(slateDate)} &middot; ${esc(tipStr)}</span>` : ""}</td>
          <td><b>${esc(String(c.side || "").toUpperCase())} ${esc(c.line)} ${esc(String(c.market || "").toUpperCase())}</b></td>
          <td class="r">${esc(c.proj)}</td>
          <td class="r"><b>${fmtP(price)}</b></td>
          <td class="r"><span class="mh-pill ${badgeCls}">${esc(badgeTxt)}</span></td>
        </tr>
      `;
    }).join("") : `<tr><td colspan="5" style="color:#64748B;text-align:center;padding:14px">No NBA Best Leans locked yet for this slate. Check back 90 minutes before tip.</td></tr>`;

    const nflRows = nflCalls.slice(0, 8).map(c => {
      const price = Number(c.price || -112);
      const okPrice = price >= -135;
      let badgeCls = okPrice ? "green" : "red";
      let badgeTxt = okPrice ? "Play to -135" : "Pass (past -135)";
      if (c.result === "W") { badgeCls = "green"; badgeTxt = "Won" + (c.actual != null ? " (" + c.actual + " yds)" : ""); }
      else if (c.result === "L") { badgeCls = "red"; badgeTxt = "Lost" + (c.actual != null ? " (" + c.actual + " yds)" : ""); }
      else if (c.result === "P") { badgeCls = ""; badgeTxt = "Push"; }
      return `
        <tr>
          <td><b>${esc(c.player)}</b> <span style="color:#64748B">${esc(c.team || "")} (${esc(c.depth || "WR")})</span></td>
          <td><b>${esc(String(c.side || "").toUpperCase())} ${esc(c.line)} rec yds</b></td>
          <td class="r">${esc(c.projection)} yds</td>
          <td class="r"><b>${fmtP(price)}</b></td>
          <td class="r"><span class="mh-pill ${badgeCls}">${esc(badgeTxt)}</span></td>
        </tr>
      `;
    }).join("") || `<tr><td colspan="5" style="color:#64748B;text-align:center;padding:14px">No NFL WR Receiving Yards calls posted yet for this week.</td></tr>`;

    const trendRows = trendSpots.length ? trendSpots.map(g => {
      const parts = [g.side, g.total].filter(Boolean).map(grp => {
        const cls = grp.split ? "" : grp.agree === "agree" ? "green" : "";
        const tag = grp.split ? "Trends split" : grp.agree === "agree" ? "Trend + Leo agree" : "Disagree";
        return `<tr><td><b>${esc(g.matchup)}</b><br><span style="color:#64748B;font-size:.73rem">${esc(g.date)}</span></td><td><b>${esc(grp.play)}</b><br><span style="color:#64748B;font-size:.73rem">${esc(grp.trend_title || "Conflicting spots")}</span></td><td class="r">${esc(grp.leo_number || "-")}</td><td class="r"><span class="mh-pill ${cls}">${esc(tag)}</span></td></tr>`;
      });
      return parts.join("");
    }).join("") : `<tr><td colspan="4" style="color:#64748B;text-align:center;padding:14px">No active 2-season-proven trend spots with posted lines right now.</td></tr>`;

    ROOT.innerHTML = `
      <header class="mh-hero">
        <div>
          <p class="mh-eyebrow">New Dawn Horizon · Active Leo Member</p>
          <h1 class="mh-title">Welcome back${user.name ? ", " + esc(user.name.split(" ")[0]) : ""}</h1>
          <p class="mh-sub">Signed in as <b>${esc(user.email)}</b> &middot; PayPal ID ${esc(user.subscription_id || "Active")}</p>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <span class="mh-status-pill">&#9679; Active Membership</span>
          <button type="button" class="mh-logout" id="mh-logout-btn">Sign Out</button>
        </div>
      </header>

      <nav class="mh-subnav" aria-label="Member Hub sections">
        <div class="mh-subnav-links">
          <a class="mh-tab" href="#mh-nba">NBA Best Leans <span class="cnt">${bestNba.length}</span></a>
          <a class="mh-tab" href="#mh-nfl">NFL WR Yards <span class="cnt">${nflCalls.length}</span></a>
          <a class="mh-tab" href="#mh-trends">Trend + Leo <span class="cnt">${trendSpots.length}</span></a>
          <a class="mh-tab" href="#mh-briefs">Briefs &amp; Tools</a>
        </div>
        <div class="mh-subnav-links">
          <a class="mh-tab ext" href="/nba/scoreboard/">NBA Board &rarr;</a>
          <a class="mh-tab ext" href="/nfl/scoreboard/">NFL Board &rarr;</a>
        </div>
      </nav>

      <div class="mh-kpis" aria-label="Today's member snapshot">
        <a class="mh-kpi" href="#mh-nba">
          <small>NBA Best Leans${slateDate ? " · " + esc(slateDate) : ""}</small>
          <strong>${playableNba} Playable</strong>
          <span>${settledOrLiveNba ? `${settledOrLiveNba} live/final · ` : ""}${bestNba.length} total &middot; max price -150</span>
        </a>
        <a class="mh-kpi" href="#mh-nfl">
          <small>NFL WR Receiving Yards</small>
          <strong>${playableNfl} Playable</strong>
          <span>${nflCalls.length} latest calls &middot; max price -135</span>
        </a>
        <a class="mh-kpi" href="#mh-trends">
          <small>Trend + Leo Alignment</small>
          <strong>${trendAgrees} Agree</strong>
          <span>${trendSpots.length} active NBA trend games tonight</span>
        </a>
      </div>

      <div class="mh-dash">
        <section class="mh-card mh-anchor" id="mh-nba">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px">
            <div>
              <h2>Member Priority Card: NBA Best Leans + Max Playable Price</h2>
              <p class="mh-note" style="margin:0">${slateDate ? `Slate: <b>${esc(slateDate)}</b> &middot; ` : ""}Filtered to Leo&rsquo;s top-performing lanes (REB Under, AST Under, PRA Over) with the -150 cap. Games lock 90m before tip.</p>
            </div>
            <button type="button" class="mh-btn" id="mh-copy-slip">Copy Playable Slip</button>
          </div>
          <div class="mh-tbl-wrap">
            <table class="mh-tbl">
              <thead><tr><th>Player &amp; Tip</th><th>Lean</th><th class="r">Leo Proj</th><th class="r">Posted</th><th class="r">Status / Guidance</th></tr></thead>
              <tbody>${nbaRows}</tbody>
            </table>
          </div>
        </section>

        <div class="mh-grid2">
          <section class="mh-card mh-anchor" id="mh-nfl">
            <h2>NFL WR1/WR2 Receiving Yards Priority</h2>
            <p class="mh-note">Latest WR receiving yards calls (play up to -135, skips 15+ mph outdoor wind Overs).</p>
            <div class="mh-tbl-wrap">
              <table class="mh-tbl">
                <thead><tr><th>Player</th><th>Call</th><th class="r">Leo</th><th class="r">Price</th><th class="r">Guidance</th></tr></thead>
                <tbody>${nflRows}</tbody>
              </table>
            </div>
          </section>

          <section class="mh-card mh-anchor" id="mh-trends">
            <h2>Member Trend + Leo Alignment Board</h2>
            <p class="mh-note">Every active 2-season-proven NBA trend spot paired with Leo&rsquo;s spread or total.</p>
            <div class="mh-tbl-wrap">
              <table class="mh-tbl">
                <thead><tr><th>Game</th><th>Trend Play</th><th class="r">Leo Number</th><th class="r">Alignment</th></tr></thead>
                <tbody>${trendRows}</tbody>
              </table>
            </div>
          </section>
        </div>

        <section class="mh-card mh-anchor" id="mh-briefs">
          <h2>Daily Member Briefs &amp; Visual Edge Tools</h2>
          <p class="mh-note">Direct links to every member brief and interactive edge explorer.</p>
          <div class="mh-brief-links">
            <a class="mh-brief-tile" href="/nba/member-brief/"><small>Daily NBA</small><strong>NBA Member Brief &rarr;</strong><span>Full slate reasoning, injury inputs &amp; referee crew splits</span></a>
            <a class="mh-brief-tile" href="/nfl/member-brief/"><small>Weekly NFL</small><strong>NFL Member Brief &rarr;</strong><span>QB matchups, weather wind checks &amp; official calls</span></a>
            <a class="mh-brief-tile" href="/nba/results/"><small>Edge Analytics</small><strong>NBA Results Edge Heatmap &rarr;</strong><span>Profit curve, Market x Price heatmap &amp; team/player leaks</span></a>
            <a class="mh-brief-tile" href="/nfl/results/"><small>Edge Analytics</small><strong>NFL Results Edge Heatmap &rarr;</strong><span>WR rec yards, spread &amp; moneyline visual breakdown</span></a>
          </div>
        </section>
      </div>
    `;

    document.getElementById("mh-logout-btn").addEventListener("click", async () => {
      await fetch(AUTH_BASE + "/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
      renderLoggedOut();
    });

    document.getElementById("mh-copy-slip").addEventListener("click", () => {
      const playableList = bestNba.filter(isPregamePlayable);
      const text = playableList.length
        ? playableList.map(c => {
            const tip = fmtTipEt(c.tip_utc);
            return `${c.player} (${c.team}) ${String(c.side).toUpperCase()} ${c.line} ${String(c.market).toUpperCase()} ${fmtP(c.price)} [Leo ${c.proj} | Max -150${tip ? " | " + tip : ""}]`;
          }).join("\n")
        : "No pregame playable NBA Best Leans left on this slate.";
      navigator.clipboard && navigator.clipboard.writeText(text).then(() => {
        const b = document.getElementById("mh-copy-slip");
        if (b) { b.textContent = "Copied Slip"; setTimeout(() => { b.textContent = "Copy Best Leans Slip"; }, 1800); }
      });
    });
  }

  async function init() {
    ROOT.innerHTML = `<div class="mh-card" style="text-align:center;color:#64748B">Checking your Leo membership session...</div>`;
    const sess = await checkSession();
    if (sess && sess.active) await renderDashboard(sess);
    else renderLoggedOut();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
