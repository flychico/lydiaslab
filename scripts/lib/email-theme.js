/**
 * Leo email theme: the website's look, built for inboxes.
 *
 * Colours and type come from css/style.css and css/scoreboard.css (cream
 * ground, navy, gold; Onest for text, EB Garamond for headlines). Inboxes
 * strip <style>, <link> and most CSS, so everything here is tables with
 * inline styles, and each web font names a safe fallback (Gmail shows
 * Helvetica/Arial and Georgia; Apple Mail loads the web fonts).
 *
 * Pieces: shell(), header(), hero(), tiles(), panel(), footer().
 * The footer's mailing address comes from the EMAIL_POSTAL_ADDRESS secret
 * (CAN-SPAM requires a physical postal address in commercial email); until it
 * is set the line is left out.
 */
const T = {
  bg: "#F5F0E8", card: "#FDFBF7", elev: "#EDE6D9", border: "#DED4C2", text: "#2A2620", dim: "#675D4F",
  gold: "#C9A84C", navy: "#1A2535", steel: "#4A6478", goldDeep: "#7A5D14", good: "#2F6E4A", danger: "#A63A2E",
  heroBg: "#F3ECDE", leanBg: "#E2EFE6", noBg: "#ECE6DA"
};
const SANS = `'Onest',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif`;
const SERIF = `'EB Garamond',Georgia,'Times New Roman',serif`;
const SITE = "https://ndhorizon.com";
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const tbl = (inner, style = "", attrs = "") => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" ${attrs} style="border-collapse:separate;${style}">${inner}</table>`;

/** Derive a clean GA4 utm_campaign slug from an email title. */
function emailCampaign(title = "") {
  const s = String(title).toLowerCase();
  if (/weekly note|what leo learned/.test(s)) return "weekly_note";
  if (/free week/.test(s)) return "free_week";
  if (/nba/.test(s) && /review|recap|grade/.test(s)) return "nba_review";
  if (/nfl/.test(s) && /review|recap|grade/.test(s)) return "nfl_review";
  if (/nba/.test(s) && /member|brief/.test(s)) return "nba_member";
  if (/nfl/.test(s) && /member|brief/.test(s)) return "nfl_member";
  if (/nba/.test(s)) return "nba_card";
  if (/nfl/.test(s)) return "nfl_card";
  return "leo_email";
}

/** Tag ndhorizon.com anchor links with GA4 Email channel UTM parameters (never touches <img> src or already-tagged links). */
function tagEmailLinks(html, campaign = "leo_email") {
  if (!html) return html;
  return String(html).replace(/href="(https:\/\/(?:www\.)?ndhorizon\.com[^"]*)"/gi, (full, rawUrl) => {
    try {
      const decoded = rawUrl.replace(/&amp;/g, "&");
      const u = new URL(decoded);
      if (u.searchParams.has("utm_source")) return full;
      u.searchParams.set("utm_source", "leo_card");
      u.searchParams.set("utm_medium", "email");
      u.searchParams.set("utm_campaign", campaign);
      return `href="${u.toString().replace(/&/g, "&amp;")}"`;
    } catch (_) {
      return full;
    }
  });
}

/** The whole email: cream page, 600px column, hidden preheader. */
function shell({ title, preheader, body, campaign }) {
  const taggedBody = tagEmailLinks(body, campaign || emailCampaign(title));
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Onest:wght@400;600;800&family=EB+Garamond:wght@600&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:${T.bg};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${T.bg}">${esc(preheader || "")}</div>
${tbl(`<tr><td align="center" style="padding:18px 10px 28px">
${tbl(`<tr><td>${taggedBody}</td></tr>`, "max-width:600px", 'align="center"')}
</td></tr>`, `background:${T.bg}`)}
</body></html>`;
}

/** Leo wordmark and the sport, centered cleanly at top. */
function header(sport) {
  return tbl(`<tr>
    <td align="center" style="padding:2px 4px 14px;font-family:${SANS};text-align:center">
      <a href="${SITE}/" style="font-size:24px;font-weight:800;letter-spacing:-.02em;color:${T.gold};text-decoration:none;vertical-align:middle">Leo</a>
      &nbsp;&nbsp;<span style="display:inline-block;font-size:12px;font-weight:700;padding:5px 12px;border-radius:9px;background:${T.gold};color:#ffffff;vertical-align:middle">${esc(sport)}</span>
    </td>
  </tr>`);
}

/** The headline panel (.score-hero): eyebrow, serif headline, subtitle, chips. */
function hero({ eyebrow, title, subtitle, chips = [] }) {
  const chipHtml = chips.map(c => `<span style="display:inline-block;margin:0 4px 6px;padding:6px 11px;border:1px solid ${T.border};border-radius:999px;background:${T.card};font-family:${SANS};font-size:12px;font-weight:600;color:${T.text}">${c}</span>`).join("");
  return tbl(`<tr><td align="center" style="padding:24px 22px 18px;font-family:${SANS};text-align:center">
    <div style="font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${T.goldDeep}">${eyebrow}</div>
    <div style="font-family:${SERIF};font-size:32px;line-height:1.05;font-weight:600;color:${T.text};margin:8px 0 10px">${title}</div>
    <div style="font-size:15px;line-height:1.55;color:${T.dim}">${subtitle}</div>
    ${chipHtml ? `<div style="margin-top:14px">${chipHtml}</div>` : ""}
  </td></tr>`, `background-color:${T.heroBg};background-image:linear-gradient(135deg,#FBF7EF 0%,#F3ECDE 52%,#EDE3CE 100%);border:1px solid rgba(26,37,53,.25);border-radius:22px;margin:0 0 14px`);
}

/** Summary tiles (.kpi), two per row so they read on a phone. */
function tiles(items) {
  const cell = it => `<td width="50%" valign="top" style="padding:5px">${tbl(`<tr><td align="center" style="padding:13px 14px;font-family:${SANS};text-align:center">
    <div style="font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:${T.dim}">${it.label}</div>
    <div style="font-size:22px;font-weight:800;letter-spacing:-.02em;color:${T.text};margin-top:4px">${it.value}</div>
    <div style="font-size:12px;color:${T.dim};margin-top:3px">${it.sub || "&nbsp;"}</div></td></tr>`, `background:${T.card};border:1px solid ${T.border};border-radius:16px`)}</td>`;
  const rows = [];
  for (let i = 0; i < items.length; i += 2) rows.push(`<tr>${cell(items[i])}${items[i + 1] ? cell(items[i + 1]) : '<td width="50%"></td>'}</tr>`);
  return tbl(rows.join(""), "margin:0 0 12px");
}

/** A plain white panel with a small uppercase label (used for the leans list). */
function panel(label, inner) {
  return tbl(`<tr><td align="center" style="padding:14px 16px;font-family:${SANS};text-align:center">
    <div style="font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:${T.dim};margin-bottom:8px">${label}</div>${inner}</td></tr>`,
    `background:${T.card};border:1px solid ${T.border};border-radius:16px;margin:0 0 16px`);
}

/** Links, the record promise, responsible gambling, address, unsubscribe. */
function footer({ links = [], note = "" } = {}) {
  const addr = (process.env.EMAIL_POSTAL_ADDRESS || "").trim();
  return tbl(`<tr><td align="center" style="padding:6px 4px 0;font-family:${SANS};text-align:center">
    <div style="font-size:14px;margin-bottom:16px">${links.map(([h, t], i) => `<a href="${h}" style="color:${T.navy};font-weight:${i ? 600 : 800};text-decoration:none">${t} &rarr;</a>`).join(" &nbsp;&nbsp; ")}</div>
    <div style="font-size:12px;line-height:1.6;color:#8C8273;border-top:1px solid ${T.border};padding-top:14px">
      ${note ? note + "<br>" : ""}Leo provides analysis and education only, not betting advice. 21+. If you or someone you know has a gambling problem, call 1-800-MY-RESET (1-800-697-3738).<br>
      ${addr ? esc(addr) + "<br>" : ""}You are getting this because you signed up at ndhorizon.com. To unsubscribe, reply with &ldquo;unsubscribe&rdquo;.
    </div></td></tr>`);
}

/** Load NBA Leo Leans (data/nba/test-leans/) for a slate date plus running graded record. */
function loadNbaLeoLeans(date) {
  const fs = require("fs"), path = require("path");
  const dir = path.join(__dirname, "..", "..", "data", "nba", "test-leans");
  const out = { calls: [], days: [], record: { won: 0, lost: 0, push: 0, graded: 0, units: 0, from: "" } };
  if (!fs.existsSync(dir)) return out;
  const files = fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  for (const f of files) {
    const d = f.slice(0, 10);
    let doc = null;
    try { doc = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (_) { continue; }
    const calls = Array.isArray(doc && doc.calls) ? doc.calls : [];
    if (d === date) out.calls = calls;
    if (date && d >= date) continue;
    let won = 0, lost = 0, push = 0, units = 0;
    for (const c of calls) {
      if (c.result === "W") { won++; units += Number(c.units || 0); }
      else if (c.result === "L") { lost++; units += Number(c.units || 0); }
      else if (c.result === "P") { push++; }
    }
    const graded = won + lost;
    if (graded > 0) {
      if (!out.record.from) out.record.from = d;
      out.days.push({ date: d, won, lost, push, graded, units: Math.round(units * 100) / 100 });
      out.record.won += won;
      out.record.lost += lost;
      out.record.push += push;
      out.record.graded += graded;
      out.record.units = Math.round((out.record.units + units) * 100) / 100;
    }
  }
  return out;
}

/** Centered top banner showing yesterday's / last slate's graded record + units strictly from data files. */
function yesterdayBanner(sport, date) {
  const fs = require("fs"), path = require("path");
  const ROOT = path.join(__dirname, "..", "..");
  const sp = String(sport || "").toLowerCase();
  const readJ = rel => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8")); } catch (_) { return null; } };
  const fmtU = v => `${v >= 0 ? "+" : ""}${Number(v).toFixed(2)}u`;
  const fmtDate = d => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const isYesterday = d => {
    const t1 = Date.parse(`${date}T12:00:00Z`), t0 = Date.parse(`${d}T12:00:00Z`);
    return Number.isFinite(t1) && Number.isFinite(t0) && Math.round((t1 - t0) / 864e5) === 1;
  };

  const LEANS = require("./lean-cutover").leansPublic(date);   // old prop-picks ledger froze on 2026-12-25; NBA Leo Leans started 2026-12-26
  let lastDate = "", w = 0, l = 0, p = 0, u = 0, detail = "", resultsUrl = `${SITE}/${sp}/results/`;
  let highlights = [];

  if (sp === "nba") {
    const mlPaused = require("./nba-picks").isMlPaused(date);
    const propDoc = LEANS ? readJ("data/nba/prop-picks/record.json") : null;
    const leoLeans = !LEANS ? loadNbaLeoLeans(date) : null;
    const mlDoc = mlPaused ? null : readJ("data/nba/results-days.json");
    const propDays = LEANS
      ? ((propDoc && propDoc.days) || []).filter(d => d.date < date && d.graded && ((d.won || 0) + (d.lost || 0)) > 0)
      : (leoLeans ? leoLeans.days : []);
    const mlDays = ((mlDoc && mlDoc.days) || []).filter(d => d.date < date && d.calls && ((d.calls.w || 0) + (d.calls.l || 0)) > 0);
    const dates = [...new Set([...propDays.map(d => d.date), ...mlDays.map(d => d.date)])].sort();
    lastDate = dates[dates.length - 1] || "";
    if (!lastDate) return { html: "", text: "" };
    const pd = propDays.find(d => d.date === lastDate);
    const md = mlDays.find(d => d.date === lastDate);
    const pw = pd ? (pd.won || 0) : 0, pl = pd ? (pd.lost || 0) : 0, pp = pd ? (pd.push || 0) : 0, pu = pd ? Number(pd.units || 0) : 0;
    const mw = md ? (md.calls.w || 0) : 0, ml = md ? (md.calls.l || 0) : 0, mp = md ? (md.calls.p || 0) : 0, mu = md ? Number(md.calls.units || 0) : 0;
    w = pw + mw; l = pl + ml; p = pp + mp; u = Math.round((pu + mu) * 100) / 100;
    const parts = [];
    if (mw + ml) parts.push(`ML ${mw}-${ml} (${fmtU(mu)})`);
    if (pw + pl) parts.push(`${LEANS ? "Props" : "Leo Leans"} ${pw}-${pl} (${fmtU(pu)})`);
    if (parts.length > 1) detail = parts.join(" · ");
    if (!LEANS && pw + pl && !(mw + ml)) resultsUrl = `${SITE}/nba/scoreboard/?d=${lastDate}`;
    if (!LEANS) {
      const dayDoc = readJ(`data/nba/test-leans/${lastDate}.json`);
      const graded = ((dayDoc && dayDoc.calls) || []).filter(c => (c.result === "W" || c.result === "L") && c.actual != null);
      const mktShort = m => ({ pts: "PTS", reb: "REB", ast: "AST", pra: "PRA" }[String(m || "").toLowerCase()] || String(m || "").toUpperCase());
      const fmtCall = c => ({
        res: c.result,
        pick: `${c.player} ${String(c.side || "").toLowerCase() === "under" ? "Under" : "Over"} ${c.line} ${mktShort(c.market)}`,
        stat: `${c.actual} actual (${fmtU(c.units || 0)})`
      });
      const wins = graded.filter(c => c.result === "W").sort((a, b) => Number(b.units || 0) - Number(a.units || 0));
      const losses = graded.filter(c => c.result === "L").sort((a, b) => Math.abs((a.actual || 0) - (a.line || 0)) - Math.abs((b.actual || 0) - (b.line || 0)));
      if (wins[0]) highlights.push(fmtCall(wins[0]));
      if (losses[0]) highlights.push(fmtCall(losses[0]));
    }
  } else if (sp === "nfl") {
    const rv = readJ("data/nfl/results-review.json");
    const recDoc = LEANS ? readJ("data/nfl/rec-picks/record.json") : null;
    const tdDoc = LEANS ? readJ("data/nfl/td-picks/record.json") : null;
    const rvDates = [...new Set(((rv && rv.games) || []).filter(g => g.date < date && (g.calls || []).some(c => c.result)).map(g => g.date))];
    const recDays = ((recDoc && recDoc.days) || []).filter(d => d.date < date && d.graded && ((d.won || 0) + (d.lost || 0)) > 0);
    const tdDays = (((tdDoc && tdDoc.public && tdDoc.public.days) || [])).filter(d => d.date < date && d.graded && ((d.won || 0) + (d.lost || 0)) > 0);
    const dates = [...new Set([...rvDates, ...recDays.map(d => d.date), ...tdDays.map(d => d.date)])].sort();
    lastDate = dates[dates.length - 1] || "";
    if (!lastDate) return { html: "", text: "" };
    const gCalls = ((rv && rv.games) || []).filter(g => g.date === lastDate).flatMap(g => (g.calls || []).filter(c => c.result));
    const gw = gCalls.filter(c => c.result === "W").length, gl = gCalls.filter(c => c.result === "L").length, gp = gCalls.filter(c => c.result === "P").length;
    const gu = gCalls.reduce((a, c) => a + Number(c.units || 0), 0);
    const rd = recDays.find(d => d.date === lastDate);
    const td = tdDays.find(d => d.date === lastDate);
    const rw = rd ? (rd.won || 0) : 0, rl = rd ? (rd.lost || 0) : 0, rp = rd ? (rd.push || 0) : 0, ru = rd ? Number(rd.units || 0) : 0;
    const tw = td ? (td.won || 0) : 0, tl = td ? (td.lost || 0) : 0, tu = td ? Number(td.units || 0) : 0;
    w = gw + rw + tw; l = gl + rl + tl; p = gp + rp; u = Math.round((gu + ru + tu) * 100) / 100;
    const parts = [];
    if (gw + gl) parts.push(`Game ${gw}-${gl} (${fmtU(gu)})`);
    if (rw + rl) parts.push(`WR Yards ${rw}-${rl} (${fmtU(ru)})`);
    if (tw + tl) parts.push(`TD ${tw}-${tl} (${fmtU(tu)})`);
    if (parts.length > 1) detail = parts.join(" · ");
    const nflGraded = gCalls.filter(c => (c.result === "W" || c.result === "L") && c.text);
    const fmtNflCall = c => ({
      res: c.result,
      pick: String(c.text).split(",")[0].trim(),
      stat: fmtU(c.units || 0)
    });
    const nflWins = nflGraded.filter(c => c.result === "W").sort((a, b) => Number(b.units || 0) - Number(a.units || 0));
    const nflLosses = nflGraded.filter(c => c.result === "L").sort((a, b) => Number(a.units || 0) - Number(b.units || 0));
    if (nflWins[0]) highlights.push(fmtNflCall(nflWins[0]));
    if (nflLosses[0]) highlights.push(fmtNflCall(nflLosses[0]));
  } else {
    return { html: "", text: "" };
  }

  if (w + l === 0) return { html: "", text: "" };
  const labelTxt = isYesterday(lastDate) ? `Yesterday · ${fmtDate(lastDate)}` : `Last slate · ${fmtDate(lastDate)}`;
  const recTxt = `${w}-${l}${p ? `-${p}` : ""} (${fmtU(u)})`;
  const pos = u > 0;
  const valCol = pos ? "#1E5634" : T.navy;
  const hiHtml = highlights.length
    ? `<tr><td colspan="2" style="padding:10px 16px 12px;border-top:1px solid #EAE2D3;font-family:${SANS}">${tbl(highlights.map((h, i) => {
        const isW = h.res === "W";
        const pillBg = isW ? "#E3F2E8" : "#F5E5E3";
        const pillCol = isW ? "#1E5634" : "#A63A2E";
        return `<tr>
          <td style="padding:${i ? "6px" : "0"} 8px 0 0;vertical-align:middle;font-family:${SANS};font-size:13px;color:${T.text}">
            <span style="display:inline-block;width:18px;text-align:center;font-size:10px;font-weight:800;padding:2px 0;border-radius:4px;background:${pillBg};color:${pillCol};margin-right:6px;vertical-align:middle">${h.res}</span><span style="vertical-align:middle;font-weight:600">${esc(h.pick)}</span>
          </td>
          <td align="right" style="padding:${i ? "6px" : "0"} 0 0 0;vertical-align:middle;font-family:${SANS};font-size:12px;font-weight:700;color:${isW ? "#1E5634" : T.dim};white-space:nowrap">${esc(h.stat)}</td>
        </tr>`;
      }).join(""))}</td></tr>`
    : "";
  const html = tbl(`<tr>
    <td style="padding:12px 8px 12px 16px;vertical-align:middle;font-family:${SANS}">
      <div style="font-size:10px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:${T.dim}">${esc(labelTxt)}</div>
      <div style="font-size:20px;font-weight:800;color:${valCol};margin-top:2px;letter-spacing:-.01em">${esc(recTxt)}</div>
      ${detail ? `<div style="font-size:12px;color:${T.dim};margin-top:2px">${esc(detail)}</div>` : ""}
    </td>
    <td align="right" style="padding:12px 16px 12px 8px;vertical-align:middle;font-family:${SANS};white-space:nowrap">
      <a href="${resultsUrl}" style="font-size:12px;font-weight:700;color:${T.navy};text-decoration:none">Graded record &rarr;</a>
    </td>
  </tr>${hiHtml}`, `background:${T.card};border:1px solid ${pos ? "#B7DEC4" : T.border};border-radius:16px;margin:0 0 14px`);
  const hiText = highlights.length ? ` | ${highlights.map(h => `${h.res} ${h.pick}: ${h.stat}`).join("; ")}` : "";
  const text = `${labelTxt}: ${recTxt}${detail ? ` · ${detail}` : ""}${hiText}`;
  return { html, text };
}

module.exports = { T, SANS, SERIF, SITE, esc, tbl, emailCampaign, tagEmailLinks, shell, header, hero, tiles, panel, footer, yesterdayBanner, loadNbaLeoLeans };
