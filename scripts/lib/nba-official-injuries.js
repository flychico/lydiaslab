"use strict";
/**
 * Official NBA Injury Report PDF fetcher & parser (pure Node.js, zero dependencies).
 *
 * Source: https://official.nba.com/nba-injury-report-2026-27-season/
 * PDFs:   https://ak-static.cms.nba.com/referee/injury/Injury-Report_YYYY-MM-DD_HH_MMPM.pdf
 *
 * Why this exists (Lynold, 2026-12-14):
 *   ESPN's /injuries endpoint only exposes "Out" and "Day-To-Day" and frequently leaves
 *   players marked "Out" from a prior game hours after the official NBA report upgrades
 *   them to "Questionable" or "Available" (e.g., LaMelo Ball & Jaren Jackson Jr. on
 *   2026-12-14). Only an official NBA "Out" status may mark a player OUT; Questionable
 *   and Doubtful players are preserved with their exact official status and excluded
 *   from OUT step-up splits; Available players are cleared.
 */
const zlib = require("zlib");

const INDEX_URL = "https://official.nba.com/nba-injury-report-2026-27-season/";

// Full NBA team name (as printed in official NBA injury PDFs) -> Leo / ESPN abbr
const TEAM_TO_ABBR = {
  "Atlanta Hawks": "ATL",
  "Boston Celtics": "BOS",
  "Brooklyn Nets": "BKN",
  "Charlotte Hornets": "CHA",
  "Chicago Bulls": "CHI",
  "Cleveland Cavaliers": "CLE",
  "Dallas Mavericks": "DAL",
  "Denver Nuggets": "DEN",
  "Detroit Pistons": "DET",
  "Golden State Warriors": "GS",
  "Houston Rockets": "HOU",
  "Indiana Pacers": "IND",
  "LA Clippers": "LAC",
  "Los Angeles Clippers": "LAC",
  "Los Angeles Lakers": "LAL",
  "Memphis Grizzlies": "MEM",
  "Miami Heat": "MIA",
  "Milwaukee Bucks": "MIL",
  "Minnesota Timberwolves": "MIN",
  "New Orleans Pelicans": "NO",
  "New York Knicks": "NY",
  "Oklahoma City Thunder": "OKC",
  "Orlando Magic": "ORL",
  "Philadelphia 76ers": "PHI",
  "Phoenix Suns": "PHX",
  "Portland Trail Blazers": "POR",
  "Sacramento Kings": "SAC",
  "San Antonio Spurs": "SA",
  "Toronto Raptors": "TOR",
  "Utah Jazz": "UTAH",
  "Washington Wizards": "WSH",
};

const TEAM_NAMES = Object.keys(TEAM_TO_ABBR).sort((a, b) => b.length - a.length);
const STATUS_SET = new Set(["Out", "Doubtful", "Questionable", "Probable", "Available"]);

function normName(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "")
    .replace(/[^a-z]/g, "");
}

/**
 * Convert "Last, First" or "Last Jr., First" -> "First Last Jr."
 */
function flipName(raw) {
  const s = String(raw || "").trim().replace(/\s+/g, " ");
  const idx = s.indexOf(",");
  if (idx < 0) return s;
  const lastPart = s.slice(0, idx).trim();
  const firstPart = s.slice(idx + 1).trim();
  if (!firstPart) return lastPart;
  return `${firstPart} ${lastPart}`.replace(/\s+/g, " ").trim();
}

/**
 * Extract all parenthesized PDF text tokens across decompressed streams.
 */
function extractPdfTokens(buf) {
  const str = buf.toString("latin1");
  const re = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  const tokens = [];
  let m;
  while ((m = re.exec(str))) {
    try {
      const raw = zlib.inflateSync(Buffer.from(m[1], "latin1")).toString("latin1");
      const toks = [...raw.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)]
        .map(x => x[1].replace(/\\([()\\])/g, "$1").trim())
        .filter(Boolean);
      tokens.push(...toks);
    } catch {
      // non-FlateDecode stream (e.g. font/image), ignore
    }
  }
  return tokens;
}

/**
 * Strip repeated PDF page headers ("Injury Report: 12/14/26 05:00 PM Page 2 of 8")
 * and column headers ("Game Date Game Time Matchup Team Player Name Current Status Reason").
 */
function cleanTokens(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "Injury" && tokens[i + 1] === "Report:") {
      // Skip through "Page X of Y"
      let j = i + 2;
      while (j < tokens.length && j < i + 12) {
        if (tokens[j] === "of" && /^\d+$/.test(tokens[j + 1] || "")) { j += 2; break; }
        j++;
      }
      i = j - 1;
      continue;
    }
    if (t === "Game" && tokens[i + 1] === "Date" && tokens[i + 2] === "Game") {
      // Skip column header row
      let j = i + 2;
      while (j < tokens.length && j < i + 16) {
        if (tokens[j] === "Reason") { j++; break; }
        j++;
      }
      i = j - 1;
      continue;
    }
    // A hyphenated last name can wrap inside the PDF's name cell and arrive as two
    // text runs ("Gilgeous-" then "Alexander,"). Join them so the row parses as
    // "Gilgeous-Alexander, Shai" instead of "Alexander, Shai" with "Gilgeous-"
    // stuck on the previous player's reason.
    const next = tokens[i + 1] || "";
    if (/^[A-Za-z'.]+-$/.test(t) && /^[A-Z][A-Za-z'.]*(?:\s+(?:Jr\.?|Sr\.?|II|III|IV|V))?,$/.test(next)) {
      out.push(t + next);
      i++;
      continue;
    }
    out.push(t);
  }
  return out;
}

function parseDateMmDdYyyy(s) {
  const m = String(s || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1]}-${m[2]}` : null;
}

/**
 * Parse official NBA Injury Report PDF buffer into structured rows for targetDate (YYYY-MM-DD).
 * Returns { reportUrl, reportTime, submittedTeams: Set<abbr>, notSubmittedTeams: Set<abbr>, rows: [...] }
 */
function parseOfficialPdf(buf, targetDate) {
  const rawTokens = extractPdfTokens(buf);
  const tokens = cleanTokens(rawTokens);

  let curDate = null;
  let curMatchup = null;
  let curTeam = null;
  const submittedTeams = new Set();
  const notSubmittedTeams = new Set();
  const rows = [];

  // Helper to check if tokens starting at idx match an NBA team full name
  function matchTeamAt(idx) {
    for (const full of TEAM_NAMES) {
      const parts = full.split(" ");
      let ok = true;
      for (let k = 0; k < parts.length; k++) {
        if (tokens[idx + k] !== parts[k]) { ok = false; break; }
      }
      if (ok) return { abbr: TEAM_TO_ABBR[full], len: parts.length };
    }
    return null;
  }

  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];

    // Game date token: MM/DD/YYYY
    const iso = parseDateMmDdYyyy(t);
    if (iso) {
      curDate = iso;
      i++;
      continue;
    }

    // Skip time tokens like "07:00" "(ET)"
    if (/^\d{2}:\d{2}$/.test(t) && tokens[i + 1] === "(ET)") {
      i += 2;
      continue;
    }

    // Matchup token: e.g. "MIN@UTA"
    if (/^[A-Z]{2,3}@[A-Z]{2,3}$/.test(t)) {
      curMatchup = t;
      i++;
      continue;
    }

    // Team full name
    const tm = matchTeamAt(i);
    if (tm) {
      curTeam = tm.abbr;
      i += tm.len;
      // Check for "NOT YET SUBMITTED" immediately after team name
      if (tokens[i] === "NOT" && tokens[i + 1] === "YET" && tokens[i + 2] === "SUBMITTED") {
        if (!targetDate || curDate === targetDate) notSubmittedTeams.add(curTeam);
        i += 3;
      } else {
        if (!targetDate || curDate === targetDate) submittedTeams.add(curTeam);
      }
      continue;
    }

    // Helper: does token index idx start a player name ("Last, First" or "Last Jr., First")?
    function findPlayerEnd(idx) {
      if (idx >= tokens.length) return -1;
      const t0 = tokens[idx];
      const t1 = tokens[idx + 1] || "";
      const isSuffixComma = /^(Jr\.?|Sr\.?|II|III|IV|V),$/i.test(t1);
      // Player row starts either at a token ending in ',' (e.g. "Ball,") or 1 token before a suffix ending in ',' (e.g. "Jackson" "Jr.,")
      // Also handle multi-word last names like "Van" "Vleet," or "De" "Rozan," or "Gilgeous-Alexander,"
      const startsPlayer = t0.includes(",") || isSuffixComma;
      if (!startsPlayer) return -1;
      for (let j = idx + 1; j <= Math.min(idx + 5, tokens.length - 1); j++) {
        if (STATUS_SET.has(tokens[j])) return j;
      }
      return -1;
    }

    // Player row: tokens up to STATUS_SET
    if (curTeam && (!targetDate || curDate === targetDate)) {
      const statusIdx = findPlayerEnd(i);
      if (statusIdx > i) {
        const nameChunk = tokens.slice(i, statusIdx).join(" ");
        const officialStatus = tokens[statusIdx].toLowerCase();
        // Collect reason tokens until next date, time, matchup, team name, or next player row
        let rEnd = statusIdx + 1;
        while (rEnd < tokens.length) {
          const nt = tokens[rEnd];
          if (parseDateMmDdYyyy(nt)) break;
          if (/^\d{2}:\d{2}$/.test(nt) && tokens[rEnd + 1] === "(ET)") break;
          if (/^[A-Z]{2,3}@[A-Z]{2,3}$/.test(nt)) break;
          if (matchTeamAt(rEnd)) break;
          if (findPlayerEnd(rEnd) > rEnd) break;
          rEnd++;
        }
        const reason = tokens.slice(statusIdx + 1, rEnd).join(" ").replace(/\s*-\s*/g, " - ").replace(/\s+/g, " ").trim();
        const cleanReason = reason.replace(/^Injury\/Illness\s*-\s*/i, "").trim();
        rows.push({
          date: curDate,
          matchup: curMatchup,
          team: curTeam,
          name: flipName(nameChunk),
          raw_name: nameChunk,
          official_status: officialStatus, // out | doubtful | questionable | probable | available
          detail: cleanReason || reason,
        });
        i = rEnd;
        continue;
      }
    }

    i++;
  }

  return { submittedTeams, notSubmittedTeams, rows };
}

/**
 * Fetch the latest official NBA Injury Report PDF for targetDate (YYYY-MM-DD).
 * Returns null gracefully on network/parse error so callers can fall back to ESPN.
 */
async function fetchOfficialNbaInjuries(targetDate, opts = {}) {
  try {
    const res = await fetch(INDEX_URL, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (!res.ok) return null;
    const html = await res.text();
    const re = new RegExp(`https://ak-static\\.cms\\.nba\\.com/referee/injury/Injury-Report_${targetDate}_[^"'\\s]+\\.pdf`, "gi");
    const urls = [...new Set([...html.matchAll(re)].map(m => m[0]))];
    if (!urls.length) return null;

    // Official page lists PDFs chronologically (09:00AM ... 10:30PM); pick the latest one
    const latestUrl = opts.pdfUrl || urls[urls.length - 1];
    const pdfRes = await fetch(latestUrl, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (!pdfRes.ok) return null;
    const buf = Buffer.from(await pdfRes.arrayBuffer());
    const parsed = parseOfficialPdf(buf, targetDate);
    const timeMatch = latestUrl.match(/Injury-Report_\d{4}-\d{2}-\d{2}_(\d{2}_\d{2}[AP]M)\.pdf/i);
    return {
      source: "official_nba",
      date: targetDate,
      url: latestUrl,
      report_time_et: timeMatch ? timeMatch[1].replace("_", ":") : "",
      ...parsed,
    };
  } catch (e) {
    return null;
  }
}

/**
 * Convert an ISO timestamp or YYYY-MM-DD string to its YYYY-MM-DD date in America/New_York (ET).
 * Returns "" if unparseable.
 */
function etDateOf(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // "YYYY-MM-DD 12:45AM ET" already carries an ET date prefix
  if (/^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}\s*[AP]M\s*ET$/i.test(s)) return s.slice(0, 10);
  const ms = Date.parse(s);
  if (Number.isFinite(ms)) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(ms));
  }
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : "";
}

/**
 * Parse ESPN's shortComment for fallback cases (when official NBA report hasn't submitted yet).
 * Never lets a player whose comment says "is available" or "questionable" stay marked "out".
 */
function refineFromEspnComment(espnStatus, shortComment) {
  const st = String(espnStatus || "").toLowerCase();
  const c = String(shortComment || "").toLowerCase();
  if (/\b(is available|will play|cleared to play|active for)\b/.test(c)) {
    return { status: "available", official_status: "available" };
  }
  if (/\bquestionable\b/.test(c)) {
    return { status: "day-to-day", official_status: "questionable" };
  }
  if (/\bdoubtful\b/.test(c)) {
    return { status: "day-to-day", official_status: "doubtful" };
  }
  if (/\bprobable\b/.test(c)) {
    return { status: "day-to-day", official_status: "probable" };
  }
  if (st === "out") return { status: "out", official_status: "out" };
  return { status: st || "day-to-day", official_status: st === "day-to-day" ? "questionable" : (st || "questionable") };
}

/**
 * Reconcile ESPN injury rows with the official NBA Injury Report for targetDate.
 *
 * Rules:
 *   1. For any team that HAS submitted its official NBA report for targetDate:
 *      - Official NBA status is authoritative.
 *      - "Out" -> status: "out", official_status: "out"
 *      - "Doubtful" / "Questionable" / "Probable" -> status: "day-to-day", official_status: <exact>
 *      - "Available" -> removed (player is active/playing!)
 *      - Stale ESPN entries for that team NOT on the official NBA report are dropped.
 *   2. For teams NOT YET SUBMITTED (or non-slate teams):
 *      - Fall back to ESPN rows refined via refineFromEspnComment(), so "available" is dropped
 *        and "questionable"/"doubtful" comments are never marked "out".
 *      - Stamp report_date (in ET) and stale flag when report_date < targetDate so downstream
 *        pages never present a prior-day ESPN entry under a newer official report timestamp.
 *      - If opts.playedAfterMap provides a played date strictly after report_date, drop the stale row.
 */
function reconcileInjuries(espnList, officialDoc, opts = {}) {
  const espnByKey = new Map();
  for (const r of espnList || []) {
    espnByKey.set(`${r.team}|${normName(r.name)}`, r);
  }

  const targetDate = opts.targetDate || (officialDoc && officialDoc.date) || "";
  const playedAfterMap = opts.playedAfterMap || null;
  const submitted = (officialDoc && officialDoc.submittedTeams) ? officialDoc.submittedTeams : new Set();
  const out = [];
  const seenKeys = new Set();

  // 1) Authoritative rows from official NBA Injury Report for submitted teams
  if (officialDoc && Array.isArray(officialDoc.rows)) {
    for (const o of officialDoc.rows) {
      if (!submitted.has(o.team)) continue;
      const key = `${o.team}|${normName(o.name)}`;
      seenKeys.add(key);
      if (o.official_status === "available") continue; // Cleared to play!
      const espnMatch = espnByKey.get(key);
      const modelStatus = o.official_status === "out" ? "out" : "day-to-day";
      const repDate = o.date || targetDate || "";
      out.push({
        id: espnMatch ? espnMatch.id : "",
        name: espnMatch ? espnMatch.name : o.name,
        team: o.team,
        status: modelStatus,
        official_status: o.official_status, // out | doubtful | questionable | probable
        detail: o.detail || (espnMatch ? espnMatch.detail : ""),
        updated: officialDoc.report_time_et ? `${repDate} ${officialDoc.report_time_et} ET` : (espnMatch ? espnMatch.updated : ""),
        report_date: repDate,
        source: "official_nba",
      });
    }
  }

  // 2) Fallback ESPN rows ONLY for teams that have NOT submitted an official NBA report yet
  for (const r of espnList || []) {
    if (submitted.has(r.team)) continue; // Official NBA report is authoritative for this team
    const nKey = normName(r.name);
    const key = `${r.team}|${nKey}`;
    if (seenKeys.has(key)) continue;
    const refined = refineFromEspnComment(r.status, r.short_comment || "");
    if (refined.official_status === "available") continue;
    const repDate = etDateOf(r.updated);
    if (playedAfterMap && repDate) {
      const lastPlayed = playedAfterMap.get(nKey) || "";
      if (lastPlayed && lastPlayed > repDate) continue; // Player already played after this stale ESPN listing
    }
    const isStale = !!(targetDate && repDate && repDate < targetDate);
    out.push({
      id: r.id || "",
      name: r.name,
      team: r.team,
      status: refined.status,
      official_status: refined.official_status,
      detail: r.detail || "",
      updated: r.updated || "",
      report_date: repDate,
      ...(isStale ? { stale: true } : {}),
      source: "espn_fallback",
    });
  }

  return out;
}

module.exports = {
  fetchOfficialNbaInjuries,
  parseOfficialPdf,
  reconcileInjuries,
  refineFromEspnComment,
  etDateOf,
  normName,
};
