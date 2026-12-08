/*
  Leo: search basics shared by the NFL and NBA game pages (2026-10-31,
  business/SITE_AND_REPO_REVIEW.md section 4). The MLB game pages already
  carry the same structured data; this gives NFL and NBA pages:
    - jsonLd(): Article + SportsEvent + BreadcrumbList as schema.org JSON-LD
    - relatedLinks(): a "Keep reading" block linking the sport's card and
      record, and each team's other Leo game pages, so a visitor who lands
      from search has somewhere to go next
  Display only. Reads no model output and changes no number.
*/
"use strict";
const fs = require("fs");
const path = require("path");

const ORIGIN = "https://ndhorizon.com";
const AUTHOR = { "@type": "Person", "@id": `${ORIGIN}/writers/lynold/#person`, name: "Lynold Rivera", url: `${ORIGIN}/writers/lynold/` };
const PUBLISHER = { "@type": "Organization", "@id": `${ORIGIN}/#organization`, name: "New Dawn Horizon", alternateName: "ND Horizon", url: `${ORIGIN}/` };

const escHtml = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// "2026-10-29" + "20:15" Eastern -> ISO string in UTC. Daylight saving is
// worked out for that date, not assumed.
function easternToIso(date, hhmm) {
  if (!date || !/^\d{1,2}:\d{2}$/.test(String(hhmm || ""))) return null;
  const [h, m] = hhmm.split(":").map(Number);
  const guess = new Date(`${date}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(guess).reduce((o, p) => (o[p.type] = p.value, o), {});
  const asEastern = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute);
  const offsetMs = asEastern - guess.getTime();
  return new Date(guess.getTime() - offsetMs).toISOString().replace(".000Z", "Z");
}

/*
  o: { sport: "NFL"|"NBA", url: "/nfl/.../", title, description, startIso,
       homeName, awayName, venue, completed, published, modified }
*/
function jsonLd(o) {
  const url = ORIGIN + o.url;
  const hub = o.sport === "NFL" ? "/nfl/scoreboard/" : "/nba/scoreboard/";
  const event = {
    "@type": "SportsEvent", "@id": `${url}#event`,
    name: `${o.awayName} at ${o.homeName}`,
    sport: o.sport === "NFL" ? "American football" : "Basketball",
    url,
    homeTeam: { "@type": "SportsTeam", name: o.homeName },
    awayTeam: { "@type": "SportsTeam", name: o.awayName },
    competitor: [{ "@type": "SportsTeam", name: o.awayName }, { "@type": "SportsTeam", name: o.homeName }],
  };
  if (o.startIso) event.startDate = o.startIso;
  if (o.venue) event.location = { "@type": "Place", name: o.venue };
  if (o.completed) event.eventStatus = "https://schema.org/EventCompleted";
  const article = {
    "@type": "Article", "@id": `${url}#article`,
    headline: String(o.title || "").replace(/\s*\|\s*Leo.*$/, ""),
    description: o.description, url, mainEntityOfPage: url,
    author: o.author || PUBLISHER, publisher: PUBLISHER,   // the page is the model's work (byline "By Leo"), 2026-11-25 isAccessibleForFree: true,
    about: { "@id": `${url}#event` },
  };
  if (o.published) article.datePublished = o.published;
  if (o.modified) article.dateModified = o.modified;
  const crumbs = {
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Leo", item: `${ORIGIN}/` },
      { "@type": "ListItem", position: 2, name: o.sport, item: ORIGIN + hub },
      { "@type": "ListItem", position: 3, name: `${o.awayName} at ${o.homeName}`, item: url },
    ],
  };
  const graph = { "@context": "https://schema.org", "@graph": [article, event, crumbs] };
  // FAQ on the page (Lynold, 2026-11-24). The same questions and answers as the visible FAQ block (faqHtml).
  if (o.faq && o.faq.length) graph["@graph"].push({ "@type": "FAQPage", "@id": `${url}#faq`,
    mainEntity: o.faq.map(x => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })) });
  // "<" escaped so no value can close the script tag.
  return `<script type="application/ld+json">${JSON.stringify(graph).replace(/</g, "\\u003c")}</script>`;
}

/*
  Competitor review (Lynold, 2026-11-25: VSiN, Covers, VegasInsider): a byline
  with the update time and reading time, a jump bar of section links, and the
  occasion (Thanksgiving, Monday Night Football, Christmas) for titles.
*/
const etStamp = iso => {
  const d = new Date(iso); if (!Number.isFinite(d.getTime())) return "";
  return d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
};
/** Byline with a reading-time placeholder; withReadTime(html) fills it from the page's own words. */
function byline(updatedIso, how = "/nfl/how-leo-works/") {
  const when = updatedIso ? etStamp(updatedIso) : "";
  return `<p class="byline" style="text-align:center;color:var(--text-dim);font-size:.84rem;margin:4px 0 0"><a href="${how}">Leo</a>${when ? ` &middot; ${escHtml(when)}` : ""} &middot; __READMIN__ min read</p>`;
}
function withReadTime(html) {
  const body = (html.split("<main")[1] || html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ");
  const words = body.split(/\s+/).filter(w => /[A-Za-z0-9]/.test(w)).length;
  return html.replace("__READMIN__", String(Math.max(2, Math.round(words / 230))));
}
/** A row of links to the page's sections: [[id, label], ...]. */
function jumpBar(items) {
  const list = (items || []).filter(Boolean);
  if (!list.length) return "";
  return `<div class="jump" role="navigation" aria-label="Jump to section" style="display:flex;gap:8px;overflow-x:auto;-webkit-overflow-scrolling:touch;padding:4px 0 8px;margin:14px 0 4px;scrollbar-width:none">${list.map(([id, label]) => `<a href="#${id}" style="flex:none;white-space:nowrap;font-size:.82rem;font-weight:700;padding:6px 12px;border:1px solid var(--border);border-radius:999px;background:var(--bg-card);color:var(--text);text-decoration:none">${escHtml(label)}</a>`).join("")}</div>
<style>[id]{scroll-margin-top:72px}.jump::-webkit-scrollbar{display:none}</style>`;
}
/** "Thanksgiving", "Monday Night Football", "Christmas Day" or "" for date (YYYY-MM-DD) and kickoff "HH:MM" Eastern. */
function occasion(sport, date, hhmm) {
  const d = new Date(date + "T12:00:00Z"), y = d.getUTCFullYear(), mo = d.getUTCMonth(), day = d.getUTCDate(), wd = d.getUTCDay();
  const firstThu = (4 - new Date(Date.UTC(y, 10, 1)).getUTCDay() + 7) % 7 + 1, tg = firstThu + 21;
  if (mo === 10 && day === tg) return "Thanksgiving";
  if (mo === 11 && day === 25) return "Christmas Day";
  if (sport === "NFL") {
    if (mo === 10 && day === tg + 1) return "Black Friday";
    if (wd === 1) return "Monday Night Football";
    if (wd === 4) return "Thursday Night Football";
    if (wd === 0 && Number(String(hhmm || "").split(":")[0]) >= 20) return "Sunday Night Football";
  }
  return "";
}

/*
  Leo's analysis panel (Lynold, 2026-11-25: "its hard to tell where our
  analysis is. it blends in with the page ... most readers are not going to
  read the full website so this section needs to catch their attention").
  One dark brand panel near the top: the verdict in a headline, the calls as
  gold tiles, three or four short reasons, the record. Plain text in.
  o: { id, eyebrow, headline, sub, chips: [{ label, value, note, on, result }], bullets: [], foot (html) }
*/
function analysisBox(o) {
  const chip = c => `<div class="lx-chip${c.on ? " on" : ""}${c.fade ? " fade" : ""}"><span class="lx-l">${escHtml(c.label)}</span><span class="lx-v">${escHtml(c.value)}${c.result ? ` <span class="lx-r ${c.result === "W" ? "w" : c.result === "L" ? "l" : "p"}">${c.result === "W" ? "RIGHT" : c.result === "L" ? "WRONG" : "PUSH"}</span>` : ""}</span>${c.note ? `<span class="lx-n">${escHtml(c.note)}</span>` : ""}${c.liveAttr ? `<div class="lx-live-slot" ${c.liveAttr}></div>` : ""}</div>`;
  const bl = (o.bullets || []).filter(Boolean);
  return `<section class="lx" id="${o.id || "pick"}">
  <p class="lx-eye">${escHtml(o.eyebrow || "Leo's analysis")}</p>
  <h2 class="lx-h">${escHtml(o.headline)}</h2>
  ${o.sub ? `<p class="lx-sub">${escHtml(o.sub)}</p>` : ""}
  ${o.banner || ""}
  ${o.liveBarId ? `<div id="${escHtml(o.liveBarId)}"></div>` : ""}
  ${(o.chips || []).length ? `<div class="lx-chips">${o.chips.map(chip).join("")}</div>` : ""}
  ${bl.length ? `<p class="lx-why">Why</p><ul class="lx-list">${bl.map(b => `<li>${escHtml(b)}</li>`).join("")}</ul>` : ""}
  ${o.foot ? `<p class="lx-foot">${o.foot}</p>` : ""}
</section>
<style>
.lx{background:#1A2535;color:#F5F0E8;border-radius:18px;padding:20px 20px 16px;margin:18px 0 10px;box-shadow:0 10px 28px rgba(26,37,53,.28);border-top:4px solid #C9A84C}
.lx-eye{margin:0;font-size:.7rem;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#C9A84C}
.lx .lx-h{font-size:clamp(1.35rem,4.6vw,1.75rem);line-height:1.2;margin:6px 0 4px;color:#F5F0E8;border:0;padding:0}
.lx-sub{margin:0 0 12px;font-size:1rem;color:#E4DCCB}
.lx-ref{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:2px 0 12px;padding:10px 14px;border-radius:12px;font-size:.86rem;line-height:1.42}
.lx-ref.tailwind{background:rgba(47,110,74,.24);border:1.5px solid #48B077;color:#EBF8F0}
.lx-ref.headwind{background:rgba(166,58,46,.24);border:1.5px solid #E57368;color:#FDECEB}
.lx-ref.neutral{background:rgba(245,240,232,.07);border:1px solid rgba(201,168,76,.35);color:#E4DCCB}
.lx-ref-tag{display:inline-flex;align-items:center;gap:6px;font-size:.66rem;font-weight:900;letter-spacing:.09em;text-transform:uppercase;padding:3px 8px;border-radius:999px;margin-right:8px;vertical-align:middle}
.lx-ref.tailwind .lx-ref-tag{background:#2F6E4A;color:#fff}
.lx-ref.headwind .lx-ref-tag{background:#B42318;color:#fff}
.lx-ref.neutral .lx-ref-tag{background:rgba(201,168,76,.22);color:#E8CF86}
.lx-ref a{color:#E8CF86;font-weight:800;white-space:nowrap;text-decoration:none}
.lx-ref a:hover{text-decoration:underline}
.lx-chips{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin:4px 0 14px}
@media (max-width:520px){.lx-chips{grid-template-columns:1fr 1fr}.lx-chips .lx-chip:nth-child(3):last-child{grid-column:1/-1}}
.lx-chip{border:1px solid rgba(245,240,232,.22);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:3px;background:rgba(245,240,232,.04);min-width:0;overflow:hidden}
.lx-chip.on{border-color:#C9A84C;background:rgba(201,168,76,.14)}
.lx-chip.fade{border-color:rgba(201,168,76,.6);background:rgba(201,168,76,.08)}
.lx-live-slot{margin-top:6px;width:100%;min-width:0}
.lx-live-slot .lp-meter{margin-top:4px;border-top:1px solid rgba(245,240,232,.14);padding-top:6px;width:100%}
.lx-live-slot .lp-meter-top{flex-wrap:wrap;justify-content:center;gap:4px 6px}
.lx-live-slot .lp-stat{color:#F5F0E8}
.lx-live-slot .lp-stat span,.lx-live-slot .lp-meter-bot{color:#CFC6B4}
.lx-live-slot .lp-track{background:rgba(245,240,232,.14)}
.lx-l{font-size:.62rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#C9A84C}
.lx-v{font-size:1.12rem;font-weight:800;color:#F5F0E8;overflow-wrap:anywhere}
.lx-chip:not(.on):not(.fade) .lx-v{color:#B9B2A4}
.lx-n{font-size:.76rem;color:#CFC6B4;line-height:1.35}
.lx-r{font-size:.62rem;font-weight:800;letter-spacing:.06em;padding:2px 7px;border-radius:999px;vertical-align:middle}
.lx-r.w{background:#2F6E4A;color:#fff}.lx-r.l{background:#A63A2E;color:#fff}.lx-r.p{background:#5b6470;color:#fff}
.lx-why{margin:0 0 4px;font-size:.66rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#C9A84C}
.lx-list{margin:0 0 12px;padding:0;list-style:none}
.lx-list li{position:relative;padding:7px 0 7px 18px;font-size:.98rem;line-height:1.5;color:#F5F0E8;border-top:1px solid rgba(245,240,232,.1)}
.lx-list li:first-child{border-top:0}
.lx-list li:before{content:"";position:absolute;left:2px;top:15px;width:7px;height:7px;border-radius:50%;background:#C9A84C}
.lx-foot{margin:0;font-size:.8rem;color:#CFC6B4;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.lx-foot a{color:#C9A84C;font-weight:700}
.lx-foot .card-share-btn{background:rgba(201,168,76,.16);color:#F5F0E8;border:1px solid #C9A84C}
.lx-foot .card-share-btn:hover{background:#C9A84C;color:#1A2535}
</style>`;
}

/** The visible FAQ block. Plain text in, escaped here; matches the FAQPage markup from jsonLd({ faq }). */
function faqHtml(items, heading = "Questions about this game") {
  if (!items || !items.length) return "";
  const e = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  return `<h2 class="sec faq-h" id="faq">${e(heading)}</h2>
  <div class="faq">${items.map(x => `<details><summary>${e(x.q)}</summary><p>${e(x.a)}</p></details>`).join("")}</div>
  <style>.faq details{border:1px solid var(--border);border-radius:12px;background:var(--bg-card);margin:0 0 8px;padding:0 14px}.faq summary{cursor:pointer;font-weight:700;padding:12px 0;font-size:.95rem}.faq details p{margin:0 0 12px;line-height:1.55;font-size:.92rem}</style>`;
}

// Game folders look like <away>-vs-<home>-prediction-odds-<date>. A team is an
// abbreviation (buf, older pages) or a nickname slug that may hold hyphens
// (bills, trail-blazers, 76ers; SEO-09, HO-0023 part A, 2026-11-07).
const TEAM_PART = "[a-z0-9]+(?:-[a-z0-9]+)*?";
const GAME_DIR = new RegExp(`^(${TEAM_PART})-vs-(${TEAM_PART})-prediction-odds-(\\d{4}-\\d{2}-\\d{2})$`);

// "trail-blazers" -> "Trail Blazers", "buf" -> "BUF" (fallback label only;
// real labels come from the page title).
function teamLabel(part) {
  const p = String(part || "");
  if (p.length <= 3 && !/^\d/.test(p)) return p.toUpperCase();
  return p.split("-").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

// The nickname slug for a full team name: last word, except two-word
// nicknames ("Trail Blazers", "Red Sox", "White Sox", "Blue Jays").
const TWO_WORD = ["trail blazers", "red sox", "white sox", "blue jays"];
function nickSlug(fullName) {
  const n = String(fullName || "").trim().toLowerCase();
  if (!n) return "";
  const two = TWO_WORD.find(t => n.endsWith(t));
  const nick = two || n.split(/\s+/).pop();
  return nick.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
// A folder whose page is a meta refresh stub (an old address that moved, e.g.
// was-vs-nyg -> commanders-vs-giants, HO-0024) is not a game page: archives
// and Keep reading skip it, as scripts/lib/sitemap.js does.
function isRedirectStub(file) {
  try {
    const head = fs.readFileSync(file, "utf8").slice(0, 4000);
    return /<meta[^>]+http-equiv=["']refresh["']/i.test(head);
  } catch (e) { return false; }
}
function listGames(sportDir) {
  if (!fs.existsSync(sportDir)) return [];
  return fs.readdirSync(sportDir).map(n => {
    const m = n.match(GAME_DIR);
    if (!m) return null;
    const file = path.join(sportDir, n, "index.html");
    return fs.existsSync(file) && !isRedirectStub(file) ? { slug: n, away: m[1], home: m[2], date: m[3] } : null;
  }).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
}

/*
  o: { sport: "NFL"|"NBA", root, slug, away, home, awayName, homeName,
       hubs: [[href, label], ...], per: games per team (default 4),
       featured: [href, label, sub] optional - shown as a button-like link above the hubs
       (NBA, 2026-11-02, HO-0004: the night's page was easy to miss in the dotted row) }
*/
function relatedLinks(o) {
  const dir = path.join(o.root, o.sport.toLowerCase());
  const games = listGames(dir).filter(g => g.slug !== o.slug);
  const per = o.per || 4;
  const teamBlock = (abbr, name) => {
    // A past game belongs to this team under its abbreviation (older pages)
    // or its nickname slug (pages from SEO-09). o.teamSlug(abbr) wins when a
    // renderer passes it; otherwise the nickname comes from the full name.
    const keys = new Set([String(abbr).toLowerCase()]);
    const nick = typeof o.teamSlug === "function" ? o.teamSlug(abbr) : nickSlug(name);
    if (nick) keys.add(String(nick).toLowerCase());
    // o.next (NFL, Lynold 2026-11-25): the team's next games after this one, never
    // past ones, which leave the index after 7 days (DEC-20261122-05).
    const mine = games.filter(g => (keys.has(g.away) || keys.has(g.home)) && (!o.next || g.date > o.date))
      .sort((a, b) => o.next ? a.date.localeCompare(b.date) : 0).slice(0, per);
    // o.teamUrl(abbr) -> the team's page (NFL team pages, 2026-11-02), linked first.
    const teamHref = typeof o.teamUrl === "function" ? o.teamUrl(abbr) : null;
    if (!mine.length && !teamHref) return "";
    return `<div><h3 style="margin:0 0 6px;font-size:1rem">${o.next ? "Next" : "More"} ${escHtml(name)} games</h3><ul style="margin:0;padding-left:18px;line-height:1.7">`
      + (teamHref ? `<li><a href="${teamHref}">All ${escHtml(name)} predictions this season</a></li>` : "")
      + mine.map(g => `<li><a href="/${o.sport.toLowerCase()}/${g.slug}/">${escHtml(linkText(dir, g))}, ${escHtml(niceShort(g.date))}</a></li>`).join("")
      + `</ul></div>`;
  };
  const hubs = (o.hubs || []).map(([href, label]) => `<a href="${href}">${escHtml(label)}</a>`).join(" &middot; ");
  const teams = [teamBlock(o.away, o.awayName), teamBlock(o.home, o.homeName)].filter(Boolean).join("");
  return `<section class="card" style="margin-top:22px">
  <h2 style="margin:0 0 8px;font-size:1.15rem">Keep reading</h2>
  ${o.featured ? `<a href="${o.featured[0]}" style="display:block;margin:0 0 12px;padding:12px 14px;border:1px solid var(--accent,#C9A84C);border-radius:12px;background:var(--bg-elev,#EDE6D9);text-decoration:none;color:inherit"><b style="font-size:1.05rem">${escHtml(o.featured[1])} &rarr;</b>${o.featured[2] ? `<span style="display:block;font-size:.9rem;opacity:.8;margin-top:2px">${escHtml(o.featured[2])}</span>` : ""}</a>` : ""}
  <p style="margin:0 0 10px">${hubs}</p>
  ${teams ? `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px">${teams}</div>` : ""}
</section>`;
}

// "Panthers vs Packers Prediction" read from the linked page's title, so the
// link carries the words people search; falls back to "CAR at GB".
function linkText(dir, g) {
  try {
    const t = (fs.readFileSync(path.join(dir, g.slug, "index.html"), "utf8").slice(0, 6000).match(/<title>([^<]*?) Prediction/i) || [])[1];
    if (t) return `${t.replace(/&amp;/g, "&").replace(/&#39;/g, "\u2019")} Prediction`;
  } catch (e) { /* fall through */ }
  return `${teamLabel(g.away)} at ${teamLabel(g.home)}`;
}

function niceShort(date) {
  const d = new Date(date + "T12:00:00Z");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

module.exports = { analysisBox, byline, withReadTime, jumpBar, occasion, etStamp, jsonLd, faqHtml, relatedLinks, easternToIso, listGames, teamLabel, nickSlug, GAME_DIR };
