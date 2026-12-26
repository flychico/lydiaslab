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
            <li><b>1. Best Leans Priority Board + Max Playable Price</b>Tonight&rsquo;s top 5 highest-edge NBA player prop leans across all markets plus NFL WR1/WR2 Receiving Yards calls with exact price ceilings (play up to -150, pass worse) and 1-click Copy Slip.</li>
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
    const [nbaFeed, nbaRec, nflRec, nbaTrends, trendCallsRec] = await Promise.all([
      fetch("/data/nba/props-today.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("/data/nba/prop-picks/record.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("/data/nfl/rec-picks/record.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("/data/trends/nba-library.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("/data/trends/calls/record.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null)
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

    // Index all NBA days (merge record.json history with live props-today.json)
    const nbaByDate = {};
    for (const d of (nbaRec && Array.isArray(nbaRec.days) ? nbaRec.days : [])) {
      if (d && d.date) nbaByDate[d.date] = Array.isArray(d.calls) ? d.calls.slice() : [];
    }
    const liveNbaDate = (nbaFeed && nbaFeed.date) || "";
    if (liveNbaDate && Array.isArray(nbaFeed.official_calls)) {
      const existing = nbaByDate[liveNbaDate] || [];
      const exMap = new Map(existing.map(c => [`${c.player}|${c.market}|${c.side}`, c]));
      const merged = nbaFeed.official_calls.map(c => {
        const prev = exMap.get(`${c.player}|${c.market}|${c.side}`);
        return prev && prev.result ? { ...c, ...prev } : c;
      });
      const seen = new Set(merged.map(c => `${c.player}|${c.market}|${c.side}`));
      for (const c of existing) {
        const k = `${c.player}|${c.market}|${c.side}`;
        if (!seen.has(k)) merged.push(c);
      }
      nbaByDate[liveNbaDate] = merged;
    }

    // Index NFL WR days
    const nflByDate = {};
    for (const d of (nflRec && Array.isArray(nflRec.days) ? nflRec.days : [])) {
      if (d && d.date) nflByDate[d.date] = Array.isArray(d.calls) ? d.calls.slice() : [];
    }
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
      ...Object.keys(nflByDate),
      ...Object.keys(trendCallsByDate)
    ]);
    if (liveNbaDate) dateSet.add(liveNbaDate);
    const allDates = Array.from(dateSet).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const latestDate = liveNbaDate || allDates[allDates.length - 1] || "";

    // Cumulative Best Leans record across all historical NBA days (top 5 highest-edge per slate)
    const allBestCalls = [];
    for (const dt of Object.keys(nbaByDate)) {
      for (const c of selectBestNba(nbaByDate[dt])) {
        allBestCalls.push(c);
      }
    }
    const seasonBestRec = calcRec(allBestCalls);

    // Read ?d=YYYY-MM-DD from URL if present
    const urlDate = new URLSearchParams(window.location.search).get("d") || "";
    let selectedDate = (urlDate && allDates.includes(urlDate)) ? urlDate : latestDate;
    let nbaFilterMode = "best"; // "best" | "all"

    function optionLabel(dt) {
      const nice = fmtDateNice(dt);
      const nbaAll = nbaByDate[dt] || [];
      const nbaBest = selectBestNba(nbaAll);
      const nfl = nflByDate[dt] || [];
      const parts = [nice];
      if (nbaBest.length) {
        const r = calcRec(nbaBest);
        parts.push(r.graded ? `${nbaBest.length} Best (${r.w}-${r.l}, ${fmtU(r.u)})` : `${nbaBest.length} Best Leans`);
      } else if (nbaAll.length) {
        const r = calcRec(nbaAll);
        parts.push(r.graded ? `${nbaAll.length} NBA (${r.w}-${r.l})` : `${nbaAll.length} NBA leans`);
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
      selectedDate = dt;
      syncUrl(dt);
      const nowMs = Date.now();
      const idx = allDates.indexOf(dt);
      const isLatest = dt === latestDate;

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
        const prior = nflDatesAsc.filter(d => d <= dt);
        nflDateUsed = prior.length ? prior[prior.length - 1] : nflDatesAsc[nflDatesAsc.length - 1];
        nflCalls = nflByDate[nflDateUsed] || [];
        if (nflDateUsed !== dt) nflFallbackNote = `Latest NFL slate as of ${fmtDateNice(dt)}: ${fmtDateNice(nflDateUsed)}`;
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
        let badgeCls = okPrice ? "green" : "red";
        let badgeTxt = okPrice ? "Play to " + maxCap : "Pass (past " + maxCap + ")";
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
            <td><b>${esc(String(c.side || "").toUpperCase())} ${esc(c.line)} ${esc(String(c.market || "").toUpperCase())}</b></td>
            <td class="r">${esc(c.proj)}</td>
            <td class="r"><b>${fmtP(price)}</b></td>
            <td class="r"><span class="mh-pill ${badgeCls}">${esc(badgeTxt)}</span></td>
          </tr>
        `;
      }).join("") : `<tr><td colspan="5" style="color:#64748B;text-align:center;padding:14px">No NBA ${nbaFilterMode === "best" ? "Best " : ""}Leans logged for ${esc(fmtDateNice(dt))}.${nbaFilterMode === "best" && nbaCalls.length ? ` (${nbaCalls.length} other leans on this slate; switch to All Slate above.)` : ""}</td></tr>`;

      const nflRows = nflCalls.slice(0, 8).map(c => {
        const price = Number(c.price || -112);
        const okPrice = price >= -135;
        let badgeCls = okPrice ? "green" : "red";
        let badgeTxt = okPrice ? "Play to -135" : "Pass (past -135)";
        if (c.result === "W") { badgeCls = "green"; badgeTxt = "Won" + (c.actual != null ? " (" + c.actual + " yds)" : "") + (c.units != null ? " · " + fmtU(c.units) : ""); }
        else if (c.result === "L") { badgeCls = "red"; badgeTxt = "Lost" + (c.actual != null ? " (" + c.actual + " yds)" : "") + (c.units != null ? " · " + fmtU(c.units) : ""); }
        else if (c.result === "P") { badgeCls = ""; badgeTxt = "Push"; }
        return `
          <tr>
            <td><b>${esc(c.player)}</b> <span style="color:#64748B">${esc(c.team || "")} (${esc(c.depth || "WR")})</span>${c.matchup ? `<br><span style="color:#64748B;font-size:.73rem">${esc(nflDateUsed)} &middot; ${esc(c.matchup)}</span>` : ""}</td>
            <td><b>${esc(String(c.side || "").toUpperCase())} ${esc(c.line)} rec yds</b></td>
            <td class="r">${esc(c.projection)} yds</td>
            <td class="r"><b>${fmtP(price)}</b></td>
            <td class="r"><span class="mh-pill ${badgeCls}">${esc(badgeTxt)}</span></td>
          </tr>
        `;
      }).join("") || `<tr><td colspan="5" style="color:#64748B;text-align:center;padding:14px">No NFL WR Receiving Yards calls posted for this period.</td></tr>`;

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
            : c.result === "P" ? "Push" : "Locked";
          return `<tr><td><b>${esc(String(c.sport || "").toUpperCase())} Trend Call</b><br><span style="color:#64748B;font-size:.73rem">${esc(dt)}</span></td><td><b>${esc(c.label || "")}</b><br><span style="color:#64748B;font-size:.73rem">${esc(c.trend_title || "")}${c.trend_record ? " (" + esc(c.trend_record) + ")" : ""}</span></td><td class="r">${esc(scoreStr || "-")}</td><td class="r"><span class="mh-pill ${cls}">${esc(tag)}</span></td></tr>`;
        }).join("");
      } else {
        trendRows = `<tr><td colspan="4" style="color:#64748B;text-align:center;padding:14px">No Official Trend Call logged on ${esc(fmtDateNice(dt))}.</td></tr>`;
      }

      const kpiNbaBig = (!isLatest || (dayBestRec.graded > 0 && playableNba === 0))
        ? (dayBestRec.graded ? `${dayBestRec.w}-${dayBestRec.l} (${fmtU(dayBestRec.u)})` : `${bestNba.length} Leans`)
        : `${playableNba} Playable`;
      const kpiNbaSub = dayBestRec.graded
        ? `${bestNba.length} Best Leans · ${nbaCalls.length} total slate leans`
        : `${settledOrLiveNba ? `${settledOrLiveNba} live/final · ` : ""}${bestNba.length} Best Leans · max -150`;

      const kpiNflBig = nflDayRec.graded
        ? `${nflDayRec.w}-${nflDayRec.l} (${fmtU(nflDayRec.u)})`
        : `${playableNfl} Playable`;
      const kpiNflSub = `${nflDateUsed} · ${nflCalls.length} calls · max -135`;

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

      const seasonBestBadge = seasonBestRec.graded
        ? `<span class="mh-pill ${seasonBestRec.u >= 0 ? "green" : ""}">Best Leans Since Dec 16: ${seasonBestRec.w}-${seasonBestRec.l} (${fmtU(seasonBestRec.u)})</span>`
        : "";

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

        <section class="mh-date-bar" aria-label="Member Hub history date controls">
          <div class="mh-date-controls">
            <button type="button" class="mh-ctrl-btn" id="mh-prev-day" ${idx <= 0 ? "disabled" : ""} aria-label="Previous date">&larr;</button>
            <div class="mh-date-field">
              <label for="mh-date-pick">Hub Day</label>
              <select id="mh-date-pick">${optionsHtml}</select>
            </div>
            <button type="button" class="mh-ctrl-btn${isLatest ? " active" : ""}" id="mh-latest-day">Latest</button>
            <button type="button" class="mh-ctrl-btn" id="mh-next-day" ${idx < 0 || idx >= allDates.length - 1 ? "disabled" : ""} aria-label="Next date">&rarr;</button>
          </div>
          <div class="mh-date-meta">
            ${archiveBadge}
            ${seasonBestBadge}
          </div>
        </section>

        <nav class="mh-subnav" aria-label="Member Hub sections">
          <div class="mh-subnav-links">
            <a class="mh-tab" href="#mh-nba">NBA Best Leans <span class="cnt">${bestNba.length}</span></a>
            <a class="mh-tab" href="#mh-nfl">NFL WR Yards <span class="cnt">${nflCalls.length}</span></a>
            <a class="mh-tab" href="#mh-trends">Trends <span class="cnt">${showLiveTrends ? trendSpots.length : dayTrendCalls.length}</span></a>
            <a class="mh-tab" href="#mh-briefs">Briefs &amp; Tools</a>
          </div>
          <div class="mh-subnav-links">
            <a class="mh-tab ext" href="/nba/scoreboard/?d=${encodeURIComponent(dt)}">NBA Scoreboard (${esc(dt.slice(5))}) &rarr;</a>
            <a class="mh-tab ext" href="/nfl/scoreboard/">NFL Board &rarr;</a>
          </div>
        </nav>

        <div class="mh-kpis" aria-label="Member Hub day snapshot">
          <a class="mh-kpi" href="#mh-nba">
            <small>NBA Best Leans &middot; ${esc(fmtDateNice(dt))}</small>
            <strong>${esc(kpiNbaBig)}</strong>
            <span>${esc(kpiNbaSub)}</span>
          </a>
          <a class="mh-kpi" href="#mh-nfl">
            <small>NFL WR Receiving Yards</small>
            <strong>${esc(kpiNflBig)}</strong>
            <span>${esc(kpiNflSub)}</span>
          </a>
          <a class="mh-kpi" href="#mh-trends">
            <small>${showLiveTrends ? "Trend + Leo Alignment" : "Official Trend Calls"}</small>
            <strong>${esc(kpiTrendBig)}</strong>
            <span>${esc(kpiTrendSub)}</span>
          </a>
        </div>

        <div class="mh-dash">
          <section class="mh-card mh-anchor" id="mh-nba">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px">
              <div>
                <h2>Member Priority Card: NBA ${nbaFilterMode === "best" ? "Best Leans" : "All Slate Leans"} &middot; ${esc(fmtDateNice(dt))}</h2>
                <p class="mh-note" style="margin:0">${dayShownRec.graded ? `Graded result: <b>${dayShownRec.w}-${dayShownRec.l}${dayShownRec.p ? "-" + dayShownRec.p : ""} (${fmtU(dayShownRec.u)})</b> &middot; ` : ""}Top 5 highest-edge leans across all 8 markets (edge score &ge; 0.45, max price -150). Games lock 90m before tip.</p>
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <div class="mh-view-tabs" role="group" aria-label="Filter NBA leans">
                  <button type="button" data-nba-mode="best" class="${nbaFilterMode === "best" ? "active" : ""}">Best Leans (${bestNba.length})</button>
                  <button type="button" data-nba-mode="all" class="${nbaFilterMode === "all" ? "active" : ""}">All Slate (${nbaCalls.length})</button>
                </div>
                ${isLatest ? `<button type="button" class="mh-btn" id="mh-copy-slip">Copy Playable Slip</button>` : ""}
              </div>
            </div>
            <div class="mh-tbl-wrap">
              <table class="mh-tbl">
                <thead><tr><th>Player &amp; Tip</th><th>Lean</th><th class="r">Leo Proj</th><th class="r">Posted</th><th class="r">Status / Result</th></tr></thead>
                <tbody>${nbaRows}</tbody>
              </table>
            </div>
          </section>

          <div class="mh-grid2">
            <section class="mh-card mh-anchor" id="mh-nfl">
              <h2>NFL WR1/WR2 Receiving Yards Priority</h2>
              <p class="mh-note">${nflFallbackNote ? `<b>${esc(nflFallbackNote)}</b> &middot; ` : ""}${nflDayRec.graded ? `Graded: <b>${nflDayRec.w}-${nflDayRec.l} (${fmtU(nflDayRec.u)})</b> &middot; ` : ""}Play up to -135, skips 15+ mph outdoor wind Overs.</p>
              <div class="mh-tbl-wrap">
                <table class="mh-tbl">
                  <thead><tr><th>Player</th><th>Call</th><th class="r">Leo</th><th class="r">Price</th><th class="r">Status / Result</th></tr></thead>
                  <tbody>${nflRows}</tbody>
                </table>
              </div>
            </section>

            <section class="mh-card mh-anchor" id="mh-trends">
              <h2>${showLiveTrends ? "Member Trend + Leo Alignment Board" : `Official Trend Calls · ${esc(fmtDateNice(dt))}`}</h2>
              <p class="mh-note">${showLiveTrends ? "Every active 2-season-proven NBA trend spot paired with Leo&rsquo;s spread or total." : "Every Official Trend Call locked on this date with final score and graded result."}</p>
              <div class="mh-tbl-wrap">
                <table class="mh-tbl">
                  <thead><tr><th>${showLiveTrends ? "Game" : "Call"}</th><th>Trend Play</th><th class="r">${showLiveTrends ? "Leo Number" : "Final"}</th><th class="r">${showLiveTrends ? "Alignment" : "Result"}</th></tr></thead>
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

      const logoutBtn = document.getElementById("mh-logout-btn");
      if (logoutBtn) {
        logoutBtn.addEventListener("click", async () => {
          await fetch(AUTH_BASE + "/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
          renderLoggedOut();
        });
      }

      const prevBtn = document.getElementById("mh-prev-day");
      const nextBtn = document.getElementById("mh-next-day");
      const latestBtn = document.getElementById("mh-latest-day");
      const pickSel = document.getElementById("mh-date-pick");
      if (prevBtn) prevBtn.addEventListener("click", () => { if (idx > 0) renderForDate(allDates[idx - 1]); });
      if (nextBtn) nextBtn.addEventListener("click", () => { if (idx >= 0 && idx < allDates.length - 1) renderForDate(allDates[idx + 1]); });
      if (latestBtn) latestBtn.addEventListener("click", () => { if (latestDate) renderForDate(latestDate); });
      if (pickSel) pickSel.addEventListener("change", e => { if (e.target.value) renderForDate(e.target.value); });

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
            : "No pregame playable NBA Best Leans left on this slate.";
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
    const sess = await checkSession();
    if (sess && sess.active) await renderDashboard(sess);
    else renderLoggedOut();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
