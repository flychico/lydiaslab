/* New Dawn Horizon - Forward-Tracked NBA Trends Hub (/nba/trends/)
 * Renders:
 *  1. Honest Trust Strip (Official Trend Calls record + Active vs Retired counts)
 *  2. Tonight's Trend Spots (1 row per game, single line read + timestamp, Leo's number beside every play, agree/disagree/split badges)
 *  3. Active Trends ranked by Since-Found forward record (backtest in small grey text) + Retired Trends drawer
 *  4. Filterable Forward-Graded Ledger with CSV download
 */
(function () {
  "use strict";

  const HOST = document.getElementById("nba-trends-hub");
  if (!HOST) return;

  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtU = v => (Number(v) > 0 ? "+" : "") + Number(v || 0).toFixed(2) + "u";
  const fmtTimeEt = iso => {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
    } catch { return ""; }
  };

  async function init() {
    const v = "?v=" + Date.now();
    const [lib, callsRec] = await Promise.all([
      fetch("/data/trends/nba-library.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("/data/trends/calls/record.json" + v, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null),
    ]);
    if (!lib) return;

    const active = lib.trends || [];
    const retired = lib.retired || [];
    const spots = lib.tonight_spots || [];
    const ledger = lib.forward_ledger || [];

    // Official Trend Calls NBA record (always show count while under 50)
    const nbaCalls = callsRec && callsRec.record && callsRec.record.nba
      ? callsRec.record.nba
      : (callsRec && callsRec.by_sport && callsRec.by_sport.nba ? callsRec.by_sport.nba : null);
    const callGraded = nbaCalls
      ? (nbaCalls.bets != null ? nbaCalls.bets : (nbaCalls.graded != null ? nbaCalls.graded : (nbaCalls.won || 0) + (nbaCalls.lost || 0)))
      : 0;
    const callRecTxt = nbaCalls ? `${nbaCalls.won}-${nbaCalls.lost}` : "0-0";
    const callUnitsTxt = nbaCalls ? fmtU(nbaCalls.units) : "+0.00u";
    const callCountTxt = callGraded < 50 ? `${callGraded} of 50 graded` : `${callGraded} graded`;

    // Combined forward since-found record across active trends
    const sfW = active.reduce((s, t) => s + (t.since_found ? t.since_found.w : 0), 0);
    const sfL = active.reduce((s, t) => s + (t.since_found ? t.since_found.l : 0), 0);
    const sfU = active.reduce((s, t) => s + (t.since_found ? t.since_found.units : 0), 0);
    const sfTotal = sfW + sfL;

    // 1. Tonight's Trend Spots
    const spotRowsHtml = spots.length ? spots.map(g => {
      const blocks = [];
      for (const grp of [g.side, g.total].filter(Boolean)) {
        const agreeCls = grp.split ? "split" : grp.agree === "agree" ? "agree" : "disagree";
        const badgeTxt = grp.split ? "Trends split: no play" : grp.agree === "agree" ? "Trend + Leo agree" : grp.agree === "disagree" ? "Trend vs Leo disagree" : "No Leo edge";
        const leoTxt = grp.group === "total"
          ? (grp.leo_number ? `Leo's total: ${grp.leo_number}` : "")
          : (grp.leo_number ? `Leo's spread: ${grp.leo_number}` : "");
        const sfN = grp.since_found ? (grp.since_found.decided != null ? grp.since_found.decided : (grp.since_found.w || 0) + (grp.since_found.l || 0)) : 0;
        const foN = grp.found_on ? (grp.found_on.decided != null ? grp.found_on.decided : (grp.found_on.w || 0) + (grp.found_on.l || 0)) : 0;
        const sfTxt = grp.since_found
          ? `Since found: ${grp.since_found.w}-${grp.since_found.l} (${fmtU(grp.since_found.units)}, ${sfN} graded) · Found on: ${grp.found_on.w}-${grp.found_on.l} (${foN} graded)`
          : "";
        blocks.push(`
          <div class="nth-spot-row ${agreeCls}">
            <div>
              <div class="nth-game-name">${esc(g.matchup)}</div>
              <div class="nth-game-meta">${esc(g.date)} · Line read ${esc(fmtTimeEt(g.line_read_at))}</div>
            </div>
            <div>
              <div class="nth-play-main">
                <b>Trend: ${esc(grp.play)}</b>
                ${leoTxt ? `<span class="nth-leo-cmp">&middot; ${esc(leoTxt)}</span>` : ""}
              </div>
              <div class="nth-trend-sub">${grp.split ? `${grp.spots.length} conflicting spots netted out` : `${esc(grp.trend_title)} &middot; ${esc(sfTxt)}`}</div>
            </div>
            <div><span class="nth-badge ${agreeCls}">${esc(badgeTxt)}</span></div>
          </div>
        `);
      }
      return blocks.join("");
    }).join("") : `<div style="padding:14px;color:#64748B;font-size:.86rem">No active 2-season-proven trend spots have a posted market line on the current slate yet. Lines refresh automatically before tipoff.</div>`;

    // 2. Active Forward-Tracked Library Cards
    const activeCardsHtml = active.map(t => {
      const sf = t.since_found || { w: 0, l: 0, units: 0, pct: null, decided: 0 };
      const fo = t.found_on || { w: t.w, l: t.l, units: t.units, pct: t.pct };
      const sfN = sf.decided != null ? sf.decided : (sf.w || 0) + (sf.l || 0);
      const foN = fo.decided != null ? fo.decided : (fo.w || 0) + (fo.l || 0);
      const sfLabel = sfN ? `${sf.w}-${sf.l} (${sf.pct}%, ${fmtU(sf.units)} · ${sfN} graded)` : "Tracking forward (0 graded)";
      return `
        <article class="nth-tcard">
          <h3>${esc(t.title)}</h3>
          <div class="nth-sf-box">
            <div>
              <div class="nth-sf-lab">Since Found (${esc(t.found_date)})</div>
              <div class="nth-sf-val">${esc(sfLabel)}</div>
            </div>
            <span class="nth-badge agree">${esc(t.market.toUpperCase())}</span>
          </div>
          <div class="nth-bt-line">Found on (backtest): ${fo.w}-${fo.l} (${fo.pct != null ? fo.pct + "%" : "-"}, ${fmtU(fo.units)}, ${foN} graded) &middot; Held positive in ${t.seasons_up}/${t.seasons} seasons</div>
          <div class="nth-cond">${esc((t.conditions || []).join(" "))}</div>
          ${t.upcoming && t.upcoming.length ? `<div style="font-size:.78rem;font-weight:700;color:#1A2535">Active now: ${esc(t.upcoming.join(" · "))}</div>` : `<div style="font-size:.75rem;color:#64748B">No active games on the posted board.</div>`}
        </article>
      `;
    }).join("");

    // 3. Retired Trends Drawer
    const retiredHtml = retired.length ? `
      <details class="nth-retired" style="margin-top:14px">
        <summary>Retired &amp; Filtered Trends (${retired.length}) &mdash; kept public so nothing disappears quietly</summary>
        <div class="nth-tbl-wrap" style="margin-top:8px">
          <table class="nth-tbl">
            <thead><tr><th>Trend</th><th>Market</th><th class="r">Backtest</th><th class="r">Since Found</th><th>Why Retired</th></tr></thead>
            <tbody>
              ${retired.map(r => {
                const rSfN = r.since_found.decided != null ? r.since_found.decided : (r.since_found.w || 0) + (r.since_found.l || 0);
                return `
                <tr>
                  <td><b>${esc(r.title)}</b></td>
                  <td>${esc(r.market.toUpperCase())}</td>
                  <td class="r">${r.found_on.w}-${r.found_on.l} (${fmtU(r.found_on.units)})</td>
                  <td class="r">${r.since_found.w}-${r.since_found.l} (${fmtU(r.since_found.units)}, ${rSfN} graded)</td>
                  <td style="color:#64748B">${esc(r.retire_reason)}</td>
                </tr>
              `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </details>
    ` : "";

    HOST.className = "nth-wrap";
    HOST.innerHTML = `
      <section class="nth-card navy" aria-label="Forward-tracked NBA trends trust summary">
        <div class="nth-head">
          <div>
            <p class="nth-eyebrow">Honest Forward Tracking · Ranked by Record Since Found</p>
            <h2 class="nth-title">NBA Trends: Only What Holds Up After We Find It</h2>
            <p class="nth-sub">Leo grades every trend forward from the day it was found, retires losers in public, and places Leo&rsquo;s own projection beside every play.</p>
          </div>
        </div>
        <div class="nth-kpis">
          <div class="nth-kpi">
            <small>Active Trends (Since Found)</small>
            <b class="${sfU >= 0 ? "pos" : "neg"}">${sfW}-${sfL} (${fmtU(sfU)})</b>
            <span>${sfTotal} graded · ${active.length} active · ${retired.length} retired</span>
          </div>
          <div class="nth-kpi">
            <small>Official NBA Trend Calls</small>
            <b class="${nbaCalls && nbaCalls.units >= 0 ? "pos" : "gold"}">${esc(callRecTxt)} (${esc(callUnitsTxt)})</b>
            <span>${esc(callCountTxt)} · flat 1u</span>
          </div>
          <div class="nth-kpi">
            <small>Tonight&rsquo;s Active Spots</small>
            <b class="gold">${spots.length}</b>
            <span>Same line read · conflicts netted</span>
          </div>
          <div class="nth-kpi">
            <small>Noise Filter Bar</small>
            <b>30+ Games</b>
            <span>Positive in both seasons required</span>
          </div>
        </div>
      </section>

      <section class="nth-card" aria-label="Tonight's trend spots">
        <div class="nth-head">
          <div>
            <p class="nth-eyebrow">One Line Per Game · Conflict-Netted</p>
            <h2 class="nth-title">Tonight&rsquo;s Trend Spots vs. Leo&rsquo;s Number</h2>
            <p class="nth-sub">Every active play uses the same line read with its timestamp. When spots disagree on a game, Leo shows &ldquo;Trends split: no play.&rdquo;</p>
          </div>
        </div>
        <div class="nth-spots">${spotRowsHtml}</div>
        <div class="nth-mem-bar">
          <span><strong>Free:</strong> tonight&rsquo;s top spot per game and the full forward record. <strong>Members:</strong> every spot with reasoning, Trend + Leo alignment alerts in the Member Brief, and the morning review (7 days free, then $10/wk).</span>
          <a href="/membership/#join">Start 7-day free trial &rarr;</a>
        </div>
      </section>

      <section class="nth-card" aria-label="Active trends ranked by forward record">
        <div class="nth-head">
          <div>
            <p class="nth-eyebrow">Ranked by Since-Found Record · Zero Red Noise Cards</p>
            <h2 class="nth-title">Active Forward-Tracked NBA Trends</h2>
            <p class="nth-sub">Only trends with 30+ games that held positive in both 2025-26 and 2026-27 stay active. Backtest numbers sit in grey below the forward record.</p>
          </div>
        </div>
        <div class="nth-grid">${activeCardsHtml}</div>
        ${retiredHtml}
      </section>

      <section class="nth-card" aria-label="Forward-graded NBA trend ledger">
        <div class="nth-head">
          <div>
            <p class="nth-eyebrow">Every Forward Play Graded in Public</p>
            <h2 class="nth-title">Since-Found Forward Ledger</h2>
            <p class="nth-sub">Filter by trend or market, or download the CSV.</p>
          </div>
        </div>
        <div class="nth-filters">
          <select id="nth-f-trend" aria-label="Filter by trend">
            <option value="">All active trends</option>
            ${[...new Set(ledger.map(r => r.trend_title))].map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join("")}
          </select>
          <select id="nth-f-mkt" aria-label="Filter by market">
            <option value="">All markets</option>
            <option value="ats">ATS</option>
            <option value="ml">ML</option>
            <option value="over">Over</option>
            <option value="under">Under</option>
          </select>
          <button type="button" id="nth-csv-btn">Download CSV</button>
        </div>
        <div class="nth-tbl-wrap">
          <table class="nth-tbl">
            <thead><tr><th>Date</th><th>Matchup</th><th>Trend</th><th>Play</th><th class="r">Score</th><th class="r">Result</th><th class="r">Units</th></tr></thead>
            <tbody id="nth-ledger-body"></tbody>
          </table>
        </div>
      </section>
    `;

    const fTrend = document.getElementById("nth-f-trend");
    const fMkt = document.getElementById("nth-f-mkt");
    const tbody = document.getElementById("nth-ledger-body");

    function filteredLedger() {
      return ledger.filter(r =>
        (!fTrend.value || r.trend_title === fTrend.value) &&
        (!fMkt.value || r.market === fMkt.value)
      );
    }

    function drawLedger() {
      const rows = filteredLedger();
      tbody.innerHTML = rows.length ? rows.map(r => `
        <tr>
          <td>${esc(r.date)}</td>
          <td>${esc(r.matchup)}</td>
          <td>${esc(r.trend_title)}</td>
          <td><b>${esc(r.play)}</b></td>
          <td class="r">${esc(r.score)}</td>
          <td class="r"><span class="${r.result === "W" ? "nth-w" : r.result === "L" ? "nth-l" : ""}">${r.result === "W" ? "Won" : r.result === "L" ? "Lost" : "Push"}</span></td>
          <td class="r"><b class="${r.units >= 0 ? "nth-w" : "nth-l"}">${fmtU(r.units)}</b></td>
        </tr>
      `).join("") : `<tr><td colspan="7" style="color:#64748B;text-align:center;padding:14px">No forward-graded plays match this filter yet.</td></tr>`;
    }

    fTrend.addEventListener("change", drawLedger);
    fMkt.addEventListener("change", drawLedger);
    document.getElementById("nth-csv-btn").addEventListener("click", () => {
      const rows = filteredLedger();
      const hdr = "date,matchup,trend,market,play,score,result,units";
      const csvLines = [hdr, ...rows.map(r => [r.date, r.matchup, r.trend_title, r.market, r.play, r.score, r.result, r.units].map(x => `"${String(x == null ? "" : x).replace(/"/g, '""')}"`).join(","))];
      const blob = new Blob([csvLines.join("\n") + "\n"], { type: "text/csv" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "leo-nba-trends-since-found.csv";
      a.click();
    });
    drawLedger();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
