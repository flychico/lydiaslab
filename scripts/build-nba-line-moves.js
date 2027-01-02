#!/usr/bin/env node
/**
 * Daily NBA Pre-Tip Prop Line-Movement Tracker (Lynold, 2027-01-01)
 *
 * Reads:
 *   - data/nba/prop-lines/*.csv     (strictly pre-tip captures: captured_at < tip_utc)
 *   - data/nba/boxscores/*.json     (actual box score stats for graded outcomes)
 *   - data/nba/prop-picks/*.json    (graded historical Leo leans)
 *   - data/nba/test-leans/*.json    (graded nightly Leo Leans, Dec 26+)
 *
 * Writes:
 *   - data/nba/line-moves-report.json
 *
 * Zero sportsbook inputs enter any model. Strictly post-hoc telemetry and
 * operational learning for the Member Lab and Monday reviews.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const BOX_DIR = path.join(ROOT, "data/nba/boxscores");
const PL_DIR = path.join(ROOT, "data/nba/prop-lines");
const PP_DIR = path.join(ROOT, "data/nba/prop-picks");
const TL_DIR = path.join(ROOT, "data/nba/test-leans");
const OUT_FILE = path.join(ROOT, "data/nba/line-moves-report.json");

function pct(w, n) {
  return n ? +((w / n) * 100).toFixed(1) : null;
}

function loadActuals() {
  const actuals = {};
  if (!fs.existsSync(BOX_DIR)) return actuals;
  for (const f of fs.readdirSync(BOX_DIR).filter(x => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort()) {
    const dt = f.slice(0, 10);
    if (dt < "2026-12-17") continue;
    let d;
    try { d = JSON.parse(fs.readFileSync(path.join(BOX_DIR, f), "utf8")); } catch (_) { continue; }
    for (const g of d.games || []) {
      const gid = String(g.game_id || g.id || "");
      for (const p of g.players || []) {
        const aid = String(p.id || "");
        const min = Number(p.minutes ?? 0);
        if (!aid || p.dnp || min <= 0 || !p.stats) continue;
        const pts = Number(p.stats.points);
        const reb = Number(p.stats.rebounds);
        const ast = Number(p.stats.assists);
        if (!Number.isFinite(pts) || !Number.isFinite(reb) || !Number.isFinite(ast)) continue;
        actuals[`${dt}|${gid}|${aid}`] = { pts, reb, ast, pra: pts + reb + ast, min, name: p.name };
      }
    }
  }
  return actuals;
}

function loadMarketProps(actuals) {
  const props = [];
  const dates = [];
  if (!fs.existsSync(PL_DIR)) return { props, dates };
  for (const f of fs.readdirSync(PL_DIR).filter(x => /^\d{4}-\d{2}-\d{2}\.csv$/.test(x)).sort()) {
    const dt = f.slice(0, 10);
    if (dt < "2026-12-17") continue;
    const raw = fs.readFileSync(path.join(PL_DIR, f), "utf8").trim();
    if (!raw) continue;
    const lines = raw.split("\n");
    const hdr = lines[0].split(",");
    const idx = Object.fromEntries(hdr.map((h, i) => [h.trim(), i]));
    const map = {};
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(",");
      if (cols.length < 11) continue;
      const cap = cols[idx.captured_at];
      const tip = cols[idx.tip_utc];
      if (cap && tip && Date.parse(cap) >= Date.parse(tip)) continue;
      const gid = cols[idx.game_id];
      const aid = cols[idx.athlete_id];
      const mkt = cols[idx.market];
      const line = Number(cols[idx.line]);
      const open = Number(cols[idx.open_line] || cols[idx.line]);
      if (!Number.isFinite(line) || !Number.isFinite(open)) continue;
      const k = `${gid}|${aid}|${mkt}`;
      if (!map[k]) {
        map[k] = {
          date: dt, game_id: gid, athlete_id: aid, player: cols[idx.player],
          team: cols[idx.team], market: mkt,
          firstCap: cap, open_line: open, lastCap: cap, close_line: line
        };
      }
      if (cap < map[k].firstCap) { map[k].firstCap = cap; map[k].open_line = open; }
      if (cap >= map[k].lastCap) { map[k].lastCap = cap; map[k].close_line = line; }
    }
    let matchedToday = 0;
    for (const r of Object.values(map)) {
      const a = actuals[`${dt}|${r.game_id}|${r.athlete_id}`];
      if (!a || a[r.market] == null) continue;
      matchedToday++;
      props.push({
        ...r,
        move: +(r.close_line - r.open_line).toFixed(2),
        actual: a[r.market],
        minutes: a.min
      });
    }
    if (matchedToday > 0) dates.push(dt);
  }
  return { props, dates };
}

function loadLeoCalls() {
  const graded = [];
  const testAll = [];
  for (const [dir, src] of [[PP_DIR, "official"], [TL_DIR, "test"]]) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter(x => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort()) {
      const dt = f.slice(0, 10);
      let d;
      try { d = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (_) { continue; }
      for (const c of d.calls || []) {
        const rec = { date: dt, source: src, ...c };
        if (src === "test" && dt >= "2026-12-26") testAll.push(rec);
        if ((c.result === "W" || c.result === "L") && c.clv != null) graded.push(rec);
      }
    }
  }
  return { graded, testAll };
}

function summarizeLeoBucket(key, label, arr) {
  const won = arr.filter(c => c.result === "W").length;
  const lost = arr.filter(c => c.result === "L").length;
  const n = won + lost;
  const units = +arr.reduce((s, c) => s + (typeof c.units === "number" ? c.units : 0), 0).toFixed(2);
  return {
    key, label, n, won, lost,
    win_pct: pct(won, n),
    units,
    roi_pct: n ? +((units / n) * 100).toFixed(1) : null
  };
}

function buildReport() {
  const actuals = loadActuals();
  const { props, dates } = loadMarketProps(actuals);
  const { graded, testAll } = loadLeoCalls();

  // 1. Leo graded leans by CLV bucket
  const leoBuckets = [
    summarizeLeoBucket("against", "Steam against (<= -1.0)", graded.filter(c => c.clv <= -1.0)),
    summarizeLeoBucket("flat", "Flat (0)", graded.filter(c => c.clv === 0)),
    summarizeLeoBucket("toward_sm", "Steam toward (+0.5 to +1.0)", graded.filter(c => c.clv > 0 && c.clv <= 1.0)),
    summarizeLeoBucket("toward_md", "Strong toward (+1.5 to +2.0)", graded.filter(c => c.clv > 1.0 && c.clv <= 2.0)),
    summarizeLeoBucket("toward_lg", "Spike toward (>= +2.5)", graded.filter(c => c.clv > 2.0))
  ];
  const leoRollups = {
    toward_all: summarizeLeoBucket("toward_all", "All steam toward (> 0)", graded.filter(c => c.clv > 0)),
    flat: summarizeLeoBucket("flat", "Flat (0)", graded.filter(c => c.clv === 0)),
    against_all: summarizeLeoBucket("against_all", "All steam against (< 0)", graded.filter(c => c.clv < 0))
  };

  // 2. Market-wide Open vs Close by move size
  const mktDefs = [
    ["dn_2plus", "Down <= -2.0", p => p.move <= -2.0],
    ["dn_1", "Down -1.5 to -1.0", p => p.move <= -1.0 && p.move > -2.0],
    ["flat", "Flat (0)", p => p.move === 0],
    ["up_1", "Up +1.0 to +1.5", p => p.move >= 1.0 && p.move < 2.0],
    ["up_2", "Up +2.0 to +2.5", p => p.move >= 2.0 && p.move < 3.0],
    ["up_3plus", "Up >= +3.0", p => p.move >= 3.0]
  ];
  const marketOpenVsClose = mktDefs.map(([key, label, fn]) => {
    const sub = props.filter(fn);
    const n = sub.length;
    const oOpen = sub.filter(p => p.actual > p.open_line).length;
    const uOpen = sub.filter(p => p.actual < p.open_line).length;
    const oClose = sub.filter(p => p.actual > p.close_line).length;
    const uClose = sub.filter(p => p.actual < p.close_line).length;
    return {
      key, label, n,
      over_open_pct: pct(oOpen, n),
      under_open_pct: pct(uOpen, n),
      over_close_pct: pct(oClose, n),
      under_close_pct: pct(uClose, n)
    };
  });

  // 3. Per-market big moves (|move| >= 2.0)
  const byMarket = {};
  for (const mkt of ["pts", "reb", "ast", "pra"]) {
    const up = props.filter(p => p.market === mkt && p.move >= 2.0);
    const dn = props.filter(p => p.market === mkt && p.move <= -2.0);
    byMarket[mkt] = {
      up_2plus: {
        n: up.length,
        over_open_pct: pct(up.filter(p => p.actual > p.open_line).length, up.length),
        over_close_pct: pct(up.filter(p => p.actual > p.close_line).length, up.length),
        under_close_pct: pct(up.filter(p => p.actual < p.close_line).length, up.length)
      },
      dn_2plus: {
        n: dn.length,
        under_open_pct: pct(dn.filter(p => p.actual < p.open_line).length, dn.length),
        under_close_pct: pct(dn.filter(p => p.actual < p.close_line).length, dn.length),
        over_close_pct: pct(dn.filter(p => p.actual > p.close_line).length, dn.length)
      }
    };
  }

  // 4. Execution window (90-min pre-tip Leo Leans stability)
  const withClose = testAll.filter(c => c.close_line != null && c.line != null);
  let stayedSame = 0, movedToward = 0, movedPastProj = 0, movedAgainst = 0;
  const pastProjExamples = [];
  for (const c of withClose) {
    const diff = c.side === "over" ? +(c.close_line - c.line).toFixed(2) : +(c.line - c.close_line).toFixed(2);
    const pastProj = c.proj != null && (c.side === "over" ? c.close_line >= c.proj : c.close_line <= c.proj);
    if (Math.abs(diff) < 0.01) stayedSame++;
    else if (diff > 0) {
      movedToward++;
      if (pastProj) {
        movedPastProj++;
        pastProjExamples.push({
          date: c.date, player: c.player, market: c.market, side: c.side,
          locked_line: c.line, close_line: c.close_line, proj: c.proj,
          actual: c.actual, result: c.result
        });
      }
    } else {
      movedAgainst++;
    }
  }

  // 5. Recent notable big moves (|move| >= 2.0, most recent 15)
  const recentBigMoves = props
    .filter(p => Math.abs(p.move) >= 2.0)
    .sort((a, b) => b.date.localeCompare(a.date) || Math.abs(b.move) - Math.abs(a.move))
    .slice(0, 15)
    .map(p => ({
      date: p.date, player: p.player, team: p.team, market: p.market,
      open_line: p.open_line, close_line: p.close_line, move: p.move,
      actual: p.actual,
      hit_open_over: p.actual > p.open_line,
      hit_close_over: p.actual > p.close_line
    }));

  const report = {
    generated_at: new Date().toISOString(),
    date_range: {
      from: dates[0] || null,
      to: dates[dates.length - 1] || null,
      days: dates.length
    },
    totals: {
      market_props: props.length,
      leo_graded_leans: graded.length,
      execution_window_leans: withClose.length
    },
    story: {
      headline: `Steam toward Leo hits ${leoRollups.toward_all.win_pct}% (${leoRollups.toward_all.units >= 0 ? "+" : ""}${leoRollups.toward_all.units}u); reverse steam drops to ${leoRollups.against_all.win_pct}% (${leoRollups.against_all.units}u).`,
      rules: [
        "Bet in the 60 to 90 minute pre-tip window when injury reports settle.",
        "Follow each lean's Playable To cutoff. Never chase a line that jumped past Leo's projection.",
        "Treat reverse steam of 1.0 or more against Leo as a caution flag."
      ]
    },
    leo_by_clv: leoBuckets,
    leo_rollups: leoRollups,
    market_open_vs_close: marketOpenVsClose,
    by_market: byMarket,
    execution_window: {
      n: withClose.length,
      stayed_same: stayedSame,
      stayed_same_pct: pct(stayedSame, withClose.length),
      moved_toward: movedToward,
      moved_past_proj: movedPastProj,
      moved_against: movedAgainst,
      past_proj_examples: pastProjExamples.slice(-10).reverse()
    },
    recent_big_moves: recentBigMoves
  };

  fs.writeFileSync(OUT_FILE, JSON.stringify(report, null, 2) + "\n");
  return report;
}

if (require.main === module) {
  const r = buildReport();
  console.log(
    `NBA line-moves report written: ${r.totals.market_props} market props (${r.date_range.from}..${r.date_range.to}), ` +
    `${r.totals.leo_graded_leans} Leo leans (toward ${r.leo_rollups.toward_all.win_pct}%, against ${r.leo_rollups.against_all.win_pct}%).`
  );
}

module.exports = { buildReport };
