#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const RES = path.join(ROOT, 'research');
const DATA = path.join(RES, 'data');
const DOCS = path.join(DATA, 'docs');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}\n      ${err.message}`);
    process.exitCode = 1;
  }
}

const idx = JSON.parse(fs.readFileSync(path.join(DATA, 'index.json'), 'utf8'));
const readDoc = (id) => JSON.parse(fs.readFileSync(path.join(DOCS, `${id}.json`), 'utf8'));

test('1. JSON & index.json integrity (all entries resolve to valid doc JSONs)', () => {
  assert.ok(Array.isArray(idx.items) && idx.items.length >= 237, `expected >= 237 items, got ${idx.items?.length}`);
  const seen = new Set();
  const knownEmptyStubs = new Set(['masters-ken-griffin']);
  for (const item of idx.items) {
    assert.ok(item.id && !seen.has(item.id), `duplicate or missing id: ${item.id}`);
    seen.add(item.id);
    const f = path.join(DOCS, `${item.id}.json`);
    assert.ok(fs.existsSync(f), `missing doc json: ${item.id}.json`);
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.equal(d.id, item.id, `id mismatch in ${item.id}.json`);
    assert.equal(typeof d.html, 'string', `missing html field in ${item.id}.json`);
    if (!knownEmptyStubs.has(item.id)) {
      assert.ok(d.html.length > 0, `empty html in ${item.id}.json`);
    }
  }
});

test('2. Standalone /research/ isolation parity with /gym/ (zero betting links, no /css/style.css, no app.js)', () => {
  const indexHtml = fs.readFileSync(path.join(RES, 'index.html'), 'utf8');
  const hubCss = fs.readFileSync(path.join(RES, 'research-hub.css'), 'utf8');
  const hubJs = fs.readFileSync(path.join(RES, 'research-hub.js'), 'utf8');

  assert.ok(!/\/css\/style\.css/i.test(indexHtml), 'research/index.html must not load /css/style.css');
  assert.ok(!/\/js\/app\.js|<nav id="nav"|<footer id="footer"/i.test(indexHtml), 'research/index.html must not load Leo nav/footer/app.js');
  assert.ok(!/href="\/(nba|nfl|mlb|picks|odds|parlay|membership|results|scoreboard|tools)/i.test(indexHtml + hubJs), 'zero links to Leo sports betting pages');
  assert.ok(/Educational research only, not personal investment advice/i.test(indexHtml), 'educational disclaimer required in footer');

  // Verify First Light :root CSS tokens & responsive/contrast overrides in research-hub.css
  for (const token of ['--bg: #F5F0E8', '--accent2: #1A2535', '--navy-deep: #141D29', '--accent: #C9A84C', '--gold-deep: #7A5D14']) {
    assert.ok(hubCss.includes(token), `missing First Light token in research-hub.css: ${token}`);
  }
  assert.ok(hubCss.includes('.doc.doc-wide'), 'research-hub.css must define .doc.doc-wide for full-width hub tables');
  assert.ok(hubCss.includes('.theme-card-light .theme-meta-line'), 'research-hub.css must define .theme-card-light .theme-meta-line contrast override');
});

test('3. FOMC & Federal Reserve freshness through Dec 31, 2026', () => {
  const m12 = readDoc('2026-12-09-fomc-minutes');
  assert.equal(m12.date, '2026-12-09');
  assert.ok(/4\.00–4\.25%/.test(m12.html) && /12–0/.test(m12.html) && /4\.6%/.test(m12.html) && /50bp/.test(m12.html), 'Dec 8-9 minutes must include verified rate, vote, 4.6% dot, and 50bp debate');

  const tl = readDoc('fomc-minutes-timeline');
  assert.equal(tl.date, '2026-12-31');
  assert.ok(tl.html.includes('#/doc/2026-12-09-fomc-minutes'), 'timeline must link 2026-12-09-fomc-minutes');
  assert.ok(tl.html.includes('#/doc/2026-10-28-fomc-minutes'), 'timeline must link 2026-10-28-fomc-minutes');
  assert.ok(/Oct 26–27, 2027/.test(tl.html) && /Nov 16–17, 2027/.test(tl.html), 'timeline must include revised 2027 FOMC calendar');
  assert.ok(/Fed regime to desk posture/i.test(tl.html), 'timeline must include Fed regime to desk posture table');

  for (const id of ['federal-reserve', 'fed-macro-fed-tracker', 'beige-book-timeline']) {
    const d = readDoc(id);
    assert.equal(d.date, '2026-12-31', `${id} must be synced to 2026-12-31`);
  }
  const bb = readDoc('beige-book-timeline');
  assert.ok(/Nov 25, 2026/.test(bb.html) && /8 grew, 4 flat/i.test(bb.html), 'Beige Book timeline must include Nov 25, 2026 release');
});

test('4. Watchlist freshness & valid structure', () => {
  const wl = readDoc('watchlist');
  assert.ok(wl.date >= '2026-12-31', `expected watchlist date >= 2026-12-31, got ${wl.date}`);
  const forbidden = /Warren Buffett|\bDIA\b/i;
  assert.ok(!forbidden.test(wl.html), 'watchlist.json must have zero DIA or Buffett mentions');
  assert.ok(wl.html.length > 500, 'watchlist.json must contain non-empty watchlist content');
});

test('5. Themes live data & theme-first SPA framing (visual bars, drivers, cautions, RSI; zero personal P&L)', () => {
  const th = readDoc('themes');
  assert.ok(th.date >= '2026-12-31', `expected themes date >= 2026-12-31, got ${th.date}`);
  assert.ok(/id="theme-map"/i.test(th.html), 'themes.json must contain #theme-map table');
  const hubJs = fs.readFileSync(path.join(RES, 'research-hub.js'), 'utf8');
  assert.ok(hubJs.includes('theme-perf-bars'), 'themeCardHTML must render inline company performance bars');
  assert.ok(hubJs.includes('Key drivers'), 'themeCardHTML must highlight key drivers');
  assert.ok(hubJs.includes('What to be cautious about'), 'themeCardHTML must highlight cautions');
  assert.ok(hubJs.includes('chart-rsi-panel'), 'Full Annotations must include RSI(14) indicator panel');
  assert.ok(!hubJs.includes('Paper Expectancy'), 'hub must not feature Paper Expectancy KPI');
  assert.ok(!hubJs.includes('Only Positive Setup'), 'themes page must not feature personal setup P&L KPI');
  assert.ok(!hubJs.includes('Scorecard Plays'), 'ticker pages must not render personal Scorecard Plays');
});

test('6. Strategy Playbook & Options Playbook completeness (zero TBD / Oct 2026 earnings)', () => {
  const sp = readDoc('strategy-playbook');
  assert.equal(sp.date, '2026-12-31');
  for (const phrase of ['−$80.77', '−$2,623.50', '32%', '55%', 'Core Compounding', 'Dry Powder', 'Tactical Options', 'vertical debit spreads', 'Driver Cap 2', 'Net Directional Beta Cap 2', 'Pre-Mortem', 'Edge Study v2']) {
    assert.ok(sp.html.includes(phrase), `strategy-playbook.json missing required content: ${phrase}`);
  }
  assert.ok(!sp.html.includes('2,593'), 'strategy-playbook.json must not contain miscomputed drawdown 2,593');
  assert.ok(/Educational research, not personalized investment advice/i.test(sp.html), 'strategy-playbook needs educational disclaimer');

  const op = readDoc('options-playbook');
  assert.equal(op.date, '2026-12-31');
  assert.ok(!/\bTBD\b|TSLA.*Oct 21|XOM.*Oct 30|AAPL.*Nov 2/i.test(op.html), 'options-playbook.json must not have TBD caps or stale Oct 2026 earnings');
  assert.ok(op.html.includes('#/doc/strategy-playbook'), 'options-playbook.json must link strategy-playbook');
});

test('7. SPA routes & SVG chart builders present + valid JS syntax', () => {
  const hubJs = fs.readFileSync(path.join(RES, 'research-hub.js'), 'utf8');
  for (const fn of ['buildSectorPerformanceSVG', 'buildDailyMoversSVG', 'buildFedRatePathSVG', 'buildEarningsVisual', 'themesPage', 'dailyReportsPage', 'watchlistPage', 'earningsHubPage', 'fomcTimelinePage', 'extractTickerSnapshot', 'extractCompanyAnalysis', 'extractOptionContracts']) {
    assert.ok(hubJs.includes(`function ${fn}`), `missing function ${fn} in research-hub.js`);
  }
  assert.ok(hubJs.includes("h === 'themes' || h === 'doc/themes'"), 'both #/themes and #/doc/themes must route to themesPage');
  assert.ok(hubJs.includes("h === 'doc/watchlist'"), '#/doc/watchlist must route to watchlistPage');
  assert.ok(hubJs.includes("h === 'doc/fomc-minutes-timeline'"), '#/doc/fomc-minutes-timeline must route to fomcTimelinePage');
  assert.ok(hubJs.includes("h === 's/daily-reports'"), '#/s/daily-reports must route to dailyReportsPage');
  assert.ok(hubJs.includes("h === 's/earnings'"), '#/s/earnings must route to earningsHubPage');

  execFileSync('node', ['--check', path.join(RES, 'research-hub.js')], { stdio: 'pipe' });
  execFileSync('node', ['--check', path.join(ROOT, 'scripts/research/research.mjs')], { stdio: 'pipe' });
});

test('8. Static mirrors exist and are non-empty', () => {
  const targets = [
    '2026-12-09-fomc-minutes',
    'fomc-minutes-timeline',
    'federal-reserve',
    'fed-macro-fed-tracker',
    'beige-book-timeline',
    'watchlist',
    'themes',
    'strategy-playbook',
    'options-playbook',
  ];
  for (const id of targets) {
    const p = path.join(RES, id, 'index.html');
    assert.ok(fs.existsSync(p), `missing static mirror: research/${id}/index.html`);
    const html = fs.readFileSync(p, 'utf8');
    assert.ok(html.length > 200, `static mirror ${id} appears empty`);
  }
  const hubHtml = fs.readFileSync(path.join(RES, 'index.html'), 'utf8');
  assert.ok(hubHtml.includes('/research/strategy-playbook/') && hubHtml.includes('/research/2026-12-09-fomc-minutes/'), 'research/index.html STATIC-LIST must include new docs');
});

console.log(`\nSummary: ${passed}/8 test suites passed.`);
if (process.exitCode) process.exit(process.exitCode);
