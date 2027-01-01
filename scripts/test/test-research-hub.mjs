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

test('4. Watchlist privacy scrub, zero raw-pipe tables, and 32-ticker 3-tier compliance', () => {
  const wl = readDoc('watchlist');
  assert.equal(wl.date, '2026-12-31');
  const forbidden = /operating_brief|Phase 1|\$800 cap|\$75|growth-log|2026 Grow|Drawing Properties|claude\/[\w.-]+\.md|fib-style\.md|voice\.md|Warren Buffett|\bDIA\b|\|---\|/i;
  assert.ok(!forbidden.test(wl.html), 'watchlist.json must have zero privacy leaks, broken pipe tables, DIA, or Buffett mentions');
  assert.ok(/Tier 1: Armed/.test(wl.html) && /Tier 2: Developing/.test(wl.html) && /Tier 3: Macro &amp; Signal/.test(wl.html), 'watchlist must have 3 tiers');
  const trCount = (wl.html.match(/<tbody>[\s\S]*?<\/tbody>/)[0].match(/<tr>/g) || []).length;
  assert.equal(trCount, 32, `expected 32 watchlist rows, got ${trCount}`);
  assert.ok(/\$40/.test(wl.html) && /500/.test(wl.html) && /10%/.test(wl.html), 'watchlist must state $40 floor and liquidity gates');
});

test('5. Themes restructure & Humanizer #25 / stale ticker compliance', () => {
  const th = readDoc('themes');
  assert.equal(th.date, '2026-12-31');
  const forbidden = /claude\/watchlist\.md|How the reports use this doc|After any change, write the full doc back|he set these|His tested edge|Warren Buffett|\bDIA\b/i;
  assert.ok(!forbidden.test(th.html), 'themes.json must have zero internal workflow narration or pronoun clashes');
  const accordionCount = (th.html.match(/<details class="theme-log-details">/g) || []).length;
  assert.equal(accordionCount, 11, `expected 11 theme accordions, got ${accordionCount}`);
  const ideasSection = th.html.match(/id="current-ideas"[\s\S]*?<h3/)?.[0] || '';
  assert.ok(!/\b(HLT|RCL)\b/.test(ideasSection), 'removed tickers HLT/RCL must not appear in current positioning');
  const liMatches = [...th.html.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  const unbalancedLis = liMatches.filter((li) => (li.match(/\(/g) || []).length !== (li.match(/\)/g) || []).length);
  assert.equal(unbalancedLis.length, 0, `themes.json has unbalanced-parenthesis <li> items: ${unbalancedLis.slice(0, 2).join(' | ')}`);
  assert.ok(!/\bhis\s+(?:weekly\s+)?[0-9.]+/i.test(th.html), 'themes.json must have zero "his <Fib>" pronoun clashes');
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
  for (const fn of ['buildSetupExpectancySVG', 'buildFedRatePathSVG', 'themesPage', 'dailyReportsPage', 'watchlistPage', 'fomcTimelinePage']) {
    assert.ok(hubJs.includes(`function ${fn}`), `missing function ${fn} in research-hub.js`);
  }
  assert.ok(hubJs.includes("h === 'themes' || h === 'doc/themes'"), 'both #/themes and #/doc/themes must route to themesPage');
  assert.ok(hubJs.includes("h === 'doc/watchlist'"), '#/doc/watchlist must route to watchlistPage');
  assert.ok(hubJs.includes("h === 'doc/fomc-minutes-timeline'"), '#/doc/fomc-minutes-timeline must route to fomcTimelinePage');
  assert.ok(hubJs.includes("h === 's/daily-reports'"), '#/s/daily-reports must route to dailyReportsPage');

  execFileSync('node', ['--check', path.join(RES, 'research-hub.js')], { stdio: 'pipe' });
  execFileSync('node', ['--check', path.join(ROOT, 'scripts/research/research.mjs')], { stdio: 'pipe' });
});

test('8. Static mirrors exist, are non-empty, styled standalone without /css/style.css', () => {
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
    assert.ok(!/\/css\/style\.css/i.test(html), `static mirror ${id} must not depend on /css/style.css`);
    assert.ok(html.includes('--bg: #F5F0E8'), `static mirror ${id} must inline First Light CSS`);
  }
  const hubHtml = fs.readFileSync(path.join(RES, 'index.html'), 'utf8');
  assert.ok(hubHtml.includes('/research/strategy-playbook/') && hubHtml.includes('/research/2026-12-09-fomc-minutes/'), 'research/index.html STATIC-LIST must include new docs');
});

console.log(`\nSummary: ${passed}/8 test suites passed.`);
if (process.exitCode) process.exit(process.exitCode);
