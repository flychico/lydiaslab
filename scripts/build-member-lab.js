#!/usr/bin/env node
"use strict";

/**
 * Build data/member-lab.json for the Leo Member Hub Lab Board (/member-hub/).
 *
 * Reads real data files across all 3 sports:
 *   - NBA (8 prop lanes): data/nba/prop-shadow/report.json
 *   - NFL (8 lanes: Moneyline, Spread, QB/RB/WR Over & Under): data/nfl/clv-log.csv
 *   - Nightly test leans, one lane per sport: data/<sport>/test-leans/*.json (scripts/build-test-leans.js)
 *   - MLB (3 lanes: Moneyline, Game Totals, Pitcher Strikeouts): guarded by
 *     data/mlb-offseason.json and scripts/lib/proof-bar.js until Opening Day 2027.
 *
 * Uses scripts/lib/proof-bar.js as the single source of truth for proof-bar
 * thresholds, rolling latest-200 evaluation, and MLB offseason status.
 */

const fs = require("fs");
const path = require("path");
const {
  PROOF_BAR,
  MIN_GRADED_RESULTS,
  MLB_OFFSEASON_UNTIL,
  STATUS,
  STATUS_LABELS,
  isMlbOffseason,
  classifyLineMove,
  evaluateLane,
  formatProofBarStatus,
  summarizeResults
} = require("./lib/proof-bar");
const { laneSince, laneWhat, heldReason } = require("./lib/lane-rules");

const ROOT = path.resolve(__dirname, "..");

const NBA_LANE_NAMES = {
  "PTS OVER": "Points Over",
  "PTS UNDER": "Points Under",
  "REB OVER": "Rebounds Over",
  "REB UNDER": "Rebounds Under",
  "AST OVER": "Assists Over",
  "AST UNDER": "Assists Under",
  "PRA OVER": "PRA Over",
  "PRA UNDER": "PRA Under"
};

const NFL_LANE_DEFS = [
  { id: "nfl-moneyline", code: "MONEYLINE", name: "Moneyline", kind: "moneyline", group: "ML", side: null },
  { id: "nfl-spread", code: "SPREAD", name: "Spread", kind: "spread", group: "SP", side: null },
  { id: "nfl-wr-over", code: "WR OVER", name: "WR Receiving Yards Over", kind: "prop", group: "WR", side: "over" },
  { id: "nfl-wr-under", code: "WR UNDER", name: "WR Receiving Yards Under", kind: "prop", group: "WR", side: "under" },
  { id: "nfl-rb-over", code: "RB OVER", name: "RB Rushing Yards Over", kind: "prop", group: "RB", side: "over" },
  { id: "nfl-rb-under", code: "RB UNDER", name: "RB Rushing Yards Under", kind: "prop", group: "RB", side: "under" },
  { id: "nfl-qb-over", code: "QB OVER", name: "QB Passing Yards Over", kind: "prop", group: "QB", side: "over" },
  { id: "nfl-qb-under", code: "QB UNDER", name: "QB Passing Yards Under", kind: "prop", group: "QB", side: "under" }
];

const MLB_LANE_DEFS = [
  { id: "mlb-moneyline", code: "MONEYLINE", name: "Moneyline" },
  { id: "mlb-game-totals", code: "GAME TOTALS", name: "Game Totals" },
  { id: "mlb-pitcher-strikeouts", code: "PITCHER STRIKEOUTS", name: "Pitcher Strikeouts" }
];

function r2(n) {
  return Math.round(n * 100) / 100;
}

function readJsonSafe(absPath) {
  try {
    return JSON.parse(fs.readFileSync(absPath, "utf8"));
  } catch {
    return null;
  }
}

function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function slugId(sport, lane) {
  return `${sport}-${String(lane || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")}`;
}

/** Lynold, 2026-12-28: a lane's count restarts when its model or rules change; the earlier record stays visible. */
function countFields(id, before) {
  const decided = before ? before.won + before.lost : 0;
  return {
    since: laneSince(id),
    since_what: laneWhat(id),
    before: decided ? { decided, record: formatRecord(before.won, before.lost, before.pushed), units: r2(before.units) } : null
  };
}
/** A lane whose model changed without a new start date is never offered for approval. */
function holdIfModelChanged(lane) {
  const why = heldReason(lane.id);
  if (!why) return lane;
  console.warn(`member-lab: ${lane.id} held. ${why}`);
  const ready = lane.proof_status === "ready_for_lynold";
  return { ...lane, held: why, ready_for_lynold: false, needs_lynold_yes: false,
    ...(ready ? { proof_status: "private_test", status_label: "Private test", formatted: { ...lane.formatted, status_label: "Private test" } } : {}) };
}

function formatRecord(won, lost, pushed) {
  return pushed > 0 ? `${won}-${lost}-${pushed}` : `${won}-${lost}`;
}

function buildNbaLanes(rootDir) {
  const reportRel = "data/nba/prop-shadow/report.json";
  const report = readJsonSafe(path.join(rootDir, reportRel));
  if (!report || !Array.isArray(report.lanes)) {
    throw new Error(`Missing or invalid ${reportRel}`);
  }

  const lanes = report.lanes.map(row => {
    const code = String(row.lane || "").toUpperCase();
    const displayName = NBA_LANE_NAMES[code] || row.lane;
    const evaluation = evaluateLane({
      sport: "nba",
      lane: code,
      currentStatus: row.status === "live" ? "live" : "private",
      ruleVersion: row.rule_version || report.rule_version || null,
      sinceDate: row.since || null,
      decided: row.decided,
      won: row.won,
      lost: row.lost,
      pushed: row.pushed || 0,
      units: row.units,
      moved_toward: row.moved_toward,
      moved_against: row.moved_against,
      moved_flat: row.moved_flat,
      moved_unavailable: row.moved_unavailable,
      latest200: row.latest_200 || null
    });
    const m = evaluation.metrics;
    return {
      id: slugId("nba", code),
      ...countFields(slugId("nba", code), row.before),
      ...(row.since ? { since: row.since } : {}),
      sport: "nba",
      sport_label: "NBA",
      lane: code,
      lane_name: displayName,
      market: row.market || null,
      side: row.side || null,
      rule_version: evaluation.rule_version,
      offseason: false,
      offseason_until: null,
      decided: m.decided,
      won: m.won,
      lost: m.lost,
      pushed: m.pushed,
      record: formatRecord(m.won, m.lost, m.pushed),
      win_pct: m.win_pct,
      units: m.units,
      roi_pct: m.roi_pct,
      moved_toward: m.moved_toward,
      moved_against: m.moved_against,
      moved_flat: m.moved_flat,
      moved_unavailable: m.moved_unavailable,
      tracked_moves: m.tracked_moves,
      decided_moves: m.decided_moves,
      moved_toward_pct: m.moved_toward_pct,
      moved_against_pct: m.moved_against_pct,
      move_share: m.move_share,
      clv_rate: m.clv_rate,
      progress: evaluation.progress,
      latest_200: evaluation.latest_200,
      criteria: evaluation.criteria,
      proof_status: evaluation.proof_status,
      status_label: evaluation.formatted.status_label,
      ready_for_lynold: evaluation.ready_for_lynold,
      needs_lynold_yes: evaluation.needs_lynold_yes,
      should_demote: evaluation.should_demote,
      formatted: evaluation.formatted,
      source: reportRel
    };
  });

  return {
    meta: {
      sport: "nba",
      label: "NBA",
      lanes_count: lanes.length,
      offseason: false,
      window: report.window || null,
      rule_version: report.rule_version || null,
      updated_at: report.updated_at || null,
      source: reportRel
    },
    lanes
  };
}

function buildNflLanes(rootDir) {
  const csvRel = "data/nfl/clv-log.csv";
  const csvPath = path.join(rootDir, csvRel);
  if (!fs.existsSync(csvPath)) {
    throw new Error(`Missing ${csvRel}`);
  }
  const raw = fs.readFileSync(csvPath, "utf8").trim();
  const lines = raw ? raw.split(/\r?\n/) : [];
  if (lines.length < 2) {
    throw new Error(`Empty ${csvRel}`);
  }

  const header = parseCsvLine(lines[0]);
  const col = Object.fromEntries(header.map((h, i) => [h.trim(), i]));
  const buckets = new Map(NFL_LANE_DEFS.map(def => [def.id, []]));
  let minDate = null;
  let maxDate = null;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const r = parseCsvLine(line);
    const result = String(r[col.result] || "").trim().toUpperCase();
    if (result !== "W" && result !== "L" && result !== "P") continue;

    const kind = String(r[col.kind] || "").trim().toLowerCase();
    const group = String(r[col.group] || "").trim().toUpperCase();
    const side = String(r[col.side] || "").trim().toLowerCase();
    const date = String(r[col.date] || "").trim();
    const units = Number(r[col.units]);
    const clvRaw = r[col.clv_pts];
    const clvPts = clvRaw !== "" && clvRaw != null && Number.isFinite(Number(clvRaw)) ? Number(clvRaw) : null;

    let def = null;
    if (kind === "moneyline") {
      def = NFL_LANE_DEFS[0];
    } else if (kind === "spread") {
      def = NFL_LANE_DEFS[1];
    } else if (kind === "prop" && (side === "over" || side === "under")) {
      def = NFL_LANE_DEFS.find(d => d.kind === "prop" && d.group === group && d.side === side) || null;
    }
    if (!def) continue;

    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      if (!minDate || date < minDate) minDate = date;
      if (!maxDate || date > maxDate) maxDate = date;
    }

    buckets.get(def.id).push({
      date,
      result,
      units: Number.isFinite(units) ? units : (result === "L" ? -1 : 0),
      clvPts
    });
  }

  const clvJson = readJsonSafe(path.join(rootDir, "data/nfl/clv.json"));

  const lanes = NFL_LANE_DEFS.map(def => {
    const rows = buckets.get(def.id) || [];
    const since = laneSince(def.id);
    const evaluation = evaluateLane({
      sinceDate: since,
      sport: "nfl",
      lane: def.code,
      currentStatus: "private",
      results: rows
    });
    const m = evaluation.metrics;
    return {
      id: def.id,
      ...countFields(def.id, summarizeResults(rows.filter(r => r.date < since))),
      sport: "nfl",
      sport_label: "NFL",
      lane: def.code,
      lane_name: def.name,
      market: def.kind === "prop" ? def.group.toLowerCase() : def.kind,
      side: def.side,
      rule_version: null,
      offseason: false,
      offseason_until: null,
      decided: m.decided,
      won: m.won,
      lost: m.lost,
      pushed: m.pushed,
      record: formatRecord(m.won, m.lost, m.pushed),
      win_pct: m.win_pct,
      units: m.units,
      roi_pct: m.roi_pct,
      moved_toward: m.moved_toward,
      moved_against: m.moved_against,
      moved_flat: m.moved_flat,
      moved_unavailable: m.moved_unavailable,
      tracked_moves: m.tracked_moves,
      decided_moves: m.decided_moves,
      moved_toward_pct: m.moved_toward_pct,
      moved_against_pct: m.moved_against_pct,
      move_share: m.move_share,
      clv_rate: m.clv_rate,
      progress: evaluation.progress,
      latest_200: evaluation.latest_200,
      criteria: evaluation.criteria,
      proof_status: evaluation.proof_status,
      status_label: evaluation.formatted.status_label,
      ready_for_lynold: evaluation.ready_for_lynold,
      needs_lynold_yes: evaluation.needs_lynold_yes,
      should_demote: evaluation.should_demote,
      formatted: evaluation.formatted,
      source: csvRel
    };
  });

  return {
    meta: {
      sport: "nfl",
      label: "NFL",
      lanes_count: lanes.length,
      offseason: false,
      window: minDate && maxDate ? { from: minDate, to: maxDate } : null,
      updated_at: (clvJson && clvJson.generated_at) || null,
      source: csvRel
    },
    lanes
  };
}

const TEST_LEAN_LANES = {
  nba: { id: "nba-nightly-leans", code: "NIGHTLY LEANS", name: "Nightly NBA leans", from: "2026-12-26" },
  nfl: { id: "nfl-receiving-leans", code: "RECEIVING LEANS", name: "NFL receiving leans", from: "2026-12-27" }
};

/** The nightly test leans as one lane, counted from zero on the ledger's first day. */
function buildTestLeanLane(rootDir, sport) {
  const def = TEST_LEAN_LANES[sport];
  const rel = `data/${sport}/test-leans`;
  const dir = path.join(rootDir, rel);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) && f.slice(0, 10) >= def.from).sort() : [];
  const results = [];
  for (const f of files) {
    const doc = readJsonSafe(path.join(dir, f));
    for (const c of (doc && doc.calls) || []) {
      if (!["W", "L", "P"].includes(c.result)) continue;
      results.push({ date: f.slice(0, 10), result: c.result, units: c.units, moved: classifyLineMove({ side: c.side, openLine: c.line, closeLine: c.close_line }) });
    }
  }
  const ev = evaluateLane({ sport, lane: def.code, currentStatus: "private", results, sinceDate: laneSince(def.id) });
  const m = ev.metrics;
  return {
    id: def.id, sport, sport_label: sport.toUpperCase(), lane: def.code, lane_name: def.name, market: "mixed", side: null,
    ...countFields(def.id, summarizeResults(results.filter(r => r.date < laneSince(def.id)))),
    rule_version: null, offseason: false, offseason_until: null,
    ...m, record: formatRecord(m.won, m.lost, m.pushed),
    progress: ev.progress, latest_200: ev.latest_200, criteria: ev.criteria, proof_status: ev.proof_status,
    status_label: ev.formatted.status_label, ready_for_lynold: ev.ready_for_lynold, needs_lynold_yes: ev.needs_lynold_yes,
    should_demote: ev.should_demote, formatted: ev.formatted, source: rel
  };
}

function buildMlbLanes(rootDir, { asOfDate, checkOffseasonFile = true, offseasonFilePath = null } = {}) {
  const offseasonRel = "data/mlb-offseason.json";
  const resolvedOffseasonPath = offseasonFilePath || path.join(rootDir, offseasonRel);
  const offseasonDoc = readJsonSafe(resolvedOffseasonPath);
  const offseasonActive = isMlbOffseason(asOfDate, {
    checkFile: checkOffseasonFile,
    offseasonFilePath: resolvedOffseasonPath
  });

  const lanes = MLB_LANE_DEFS.map(def => {
    const evaluation = evaluateLane({
      sport: "mlb",
      lane: def.code,
      currentStatus: "private",
      asOfDate,
      checkOffseasonFile,
      offseasonFilePath: resolvedOffseasonPath,
      results: []
    });
    const m = evaluation.metrics;
    return {
      id: def.id,
      sport: "mlb",
      sport_label: "MLB",
      lane: def.code,
      lane_name: def.name,
      market: def.id.replace(/^mlb-/, ""),
      side: null,
      rule_version: null,
      offseason: evaluation.offseason,
      offseason_until: evaluation.offseason ? MLB_OFFSEASON_UNTIL : null,
      decided: m.decided,
      won: m.won,
      lost: m.lost,
      pushed: m.pushed,
      record: evaluation.offseason ? "Offseason" : formatRecord(m.won, m.lost, m.pushed),
      win_pct: m.win_pct,
      units: m.units,
      roi_pct: m.roi_pct,
      moved_toward: m.moved_toward,
      moved_against: m.moved_against,
      moved_flat: m.moved_flat,
      moved_unavailable: m.moved_unavailable,
      tracked_moves: m.tracked_moves,
      decided_moves: m.decided_moves,
      moved_toward_pct: m.moved_toward_pct,
      moved_against_pct: m.moved_against_pct,
      move_share: m.move_share,
      clv_rate: m.clv_rate,
      progress: evaluation.progress,
      latest_200: evaluation.latest_200,
      criteria: evaluation.criteria,
      proof_status: evaluation.proof_status,
      status_label: evaluation.formatted.status_label,
      ready_for_lynold: evaluation.ready_for_lynold,
      needs_lynold_yes: evaluation.needs_lynold_yes,
      should_demote: evaluation.should_demote,
      formatted: evaluation.formatted,
      source: offseasonActive ? offseasonRel : "data/results.json"
    };
  });

  return {
    meta: {
      sport: "mlb",
      label: "MLB",
      lanes_count: lanes.length,
      offseason: offseasonActive,
      offseason_until: offseasonActive ? MLB_OFFSEASON_UNTIL : null,
      season_archived: offseasonDoc && offseasonDoc.season ? String(offseasonDoc.season) : null,
      note: offseasonActive
        ? `MLB is in offseason until Opening Day 2027 (${MLB_OFFSEASON_UNTIL}). All 3 MLB lanes start fresh at 0 / ${MIN_GRADED_RESULTS} on Opening Day.`
        : "MLB active season tracking.",
      source: offseasonActive ? offseasonRel : "data/results.json"
    },
    lanes
  };
}

function buildMemberLab(opts = {}) {
  const rootDir = opts.rootDir || ROOT;
  const asOfDate = opts.asOfDate || new Date().toISOString().slice(0, 10);
  const checkOffseasonFile = opts.checkOffseasonFile !== undefined ? Boolean(opts.checkOffseasonFile) : true;
  const offseasonFilePath = opts.offseasonFilePath || null;

  const nba = buildNbaLanes(rootDir);
  const nfl = buildNflLanes(rootDir);
  for (const s of [nba, nfl]) { s.lanes.unshift(buildTestLeanLane(rootDir, s.meta.sport)); s.meta.lanes_count = s.lanes.length; }
  const mlb = buildMlbLanes(rootDir, { asOfDate, checkOffseasonFile, offseasonFilePath });

  const lanes = [...nba.lanes, ...nfl.lanes, ...mlb.lanes].map(holdIfModelChanged);

  const countByStatus = status => lanes.filter(l => l.proof_status === status).length;
  const summary = {
    total_lanes: lanes.length,
    private_test: countByStatus(STATUS.PRIVATE_TEST),
    ready_for_lynold: countByStatus(STATUS.READY_FOR_LYNOLD),
    live: countByStatus(STATUS.LIVE),
    send_back_to_private: countByStatus(STATUS.SEND_BACK_TO_PRIVATE),
    offseason: countByStatus(STATUS.OFFSEASON),
    by_sport: {
      nba: nba.lanes.length,
      nfl: nfl.lanes.length,
      mlb: mlb.lanes.length
    }
  };

  return {
    generated_at: new Date().toISOString(),
    as_of_date: asOfDate,
    proof_bar: {
      min_graded: PROOF_BAR.minGraded,
      rolling_window: PROOF_BAR.rollingWindow,
      min_units: PROOF_BAR.minUnits,
      require_positive_line_move: PROOF_BAR.requirePositiveLineMove,
      require_lynold_approval: PROOF_BAR.requireLynoldApproval,
      mlb_offseason_until: PROOF_BAR.mlbOffseasonUntil,
      description: PROOF_BAR.description
    },
    status_labels: { ...STATUS_LABELS },
    summary,
    sports: {
      nba: nba.meta,
      nfl: nfl.meta,
      mlb: mlb.meta
    },
    lanes
  };
}

function main() {
  const outRel = "data/member-lab.json";
  const outPath = path.join(ROOT, outRel);
  const data = buildMemberLab({ rootDir: ROOT });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(data, null, 2) + "\n", "utf8");
  console.log(
    `Built ${outRel}: ${data.summary.total_lanes} lanes ` +
    `(NBA ${data.summary.by_sport.nba}, NFL ${data.summary.by_sport.nfl}, MLB ${data.summary.by_sport.mlb} offseason=${data.sports.mlb.offseason})`
  );
}

if (require.main === module) {
  main();
}

module.exports = {
  buildMemberLab,
  buildNbaLanes,
  buildNflLanes,
  buildMlbLanes,
  buildTestLeanLane,
  NBA_LANE_NAMES,
  NFL_LANE_DEFS,
  MLB_LANE_DEFS
};
