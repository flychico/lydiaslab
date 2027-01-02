(() => {
  const DATA = '/research/data/';
  const $ = (s) => document.querySelector(s);
  let IDX = null;
  const cache = new Map();
  let themesParsed = null;

  const escH = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const getJSON = async (url) => {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(url + ' ' + r.status);
    return r.json();
  };
  const sectionSlug = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-');
  const bySection = (s) => IDX.items.filter((x) => x.section === s);
  const fmt = (d) => {
    if (!d) return '';
    const [y, m, day] = d.split('-').map(Number);
    return new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };
  function cleanTitle(s) {
    return String(s || '').replace(/\s+[—–]\s+/g, ': ').replace(/\s+/g, ' ').trim();
  }
  // Decimal-safe sentence extractor: NEVER splits on decimal points ($134.85, 3.5, 7,311.64) or abbreviations (U.S., S&P)
  function cleanSummary(s, maxLen = 195) {
    let t = String(s || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    // Protect decimal points and common abbreviations with placeholder before splitting
    const P = '\u0000';
    let safe = t
      .replace(/(\d)\.(\d)/g, '$1' + P + '$2')
      .replace(/\b(U\.S|S&P|Mr|Mrs|Ms|Dr|St|Inc|Corp|Ltd|Co|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|vs|approx|est)\./gi, (m) => m.slice(0, -1) + P);
    // Split into complete sentences (must end with . ! or ?)
    const parts = [];
    const re = /[^.!?]+[.!?]+(?=\s|$)/g;
    let m;
    while ((m = re.exec(safe)) !== null) {
      parts.push(m[0].replaceAll(P, '.').trim());
    }
    if (parts.length) {
      let out = parts[0];
      for (let i = 1; i < parts.length; i++) {
        const next = out + ' ' + parts[i];
        if (next.length <= maxLen) out = next;
        else break;
      }
      // If first sentence alone is very long, prefer breaking cleanly at a semicolon or colon clause (never mid-word/mid-list)
      if (out.length > maxLen + 45) {
        const semi = out.indexOf(';');
        if (semi > 45 && semi <= maxLen + 25) return out.slice(0, semi).trim() + '.';
        const colon = out.indexOf(':');
        if (colon > 45 && colon <= maxLen) return out.slice(0, colon).trim() + '.';
      }
      return out;
    }
    // No terminal sentence punctuation in source snippet — trim cleanly before dangling fragment
    let cut = t.length <= maxLen ? t : t.slice(0, maxLen);
    const semi = cut.lastIndexOf(';');
    if (semi > 55) return cut.slice(0, semi) + '.';
    const comma = cut.lastIndexOf(',');
    if (comma > 65) return cut.slice(0, comma) + '.';
    const sp = cut.lastIndexOf(' ');
    return (sp > 40 ? cut.slice(0, sp) : cut).replace(/[,;:\-–—(]+$/, '') + '.';
  }

  async function getDoc(id) {
    if (!cache.has(id)) cache.set(id, getJSON(DATA + 'docs/' + id + '.json'));
    return cache.get(id);
  }

  // Curated editorial context for each theme (resilient to nightly 3-column themes.json syncs)
  const THEME_PROFILES = {
    'ai infrastructure capex': {
      sector: 'Semiconductors & Cloud',
      signal: 'Under Pressure',
      sigClass: 'sig-bear',
      growth: 'Hyperscaler spend remains massive, but the theme is shifting from pure chip demand to financing discipline, backlog quality, and export-policy friction.',
      drivers: 'Multi-year data center buildouts, custom ASIC orders (Broadcom guided $26B AI revenue), and memory demand (Micron Q1 revenue $63.6B).',
      cautions: 'Export Controls Modernization Act taking effect Jan 1, slowing quarterly growth rates, heavy debt-funded capex at cloud builders like Oracle, and potential Chinese retaliation.'
    },
    'ai vs software': {
      sector: 'Enterprise Software',
      signal: 'Developing',
      sigClass: 'sig-watch',
      growth: 'Capital is rotating selectively inside software: defense and security platforms are breaking out while traditional seat-based SaaS faces pricing skepticism.',
      drivers: 'Enterprise AI deployment, defense contract wins (Palantir near record highs), and rising cybersecurity budgets as AI-assisted threats increase.',
      cautions: 'Legacy software valuations remain under pressure (ServiceNow near multi-year sales multiples) and breakout moves without volume can quickly fade in a choppy market.'
    },
    'ai listings and ai backers': {
      sector: 'AI Platforms & Hyperscalers',
      signal: 'Developing',
      sigClass: 'sig-watch',
      growth: 'Public-market access to frontier AI labs (Anthropic entering the Nasdaq-100) is widening investor participation alongside cloud backers Amazon and Alphabet.',
      drivers: 'Index inclusion flows, long-term power agreements (Amazon 1,900 MW nuclear deal), and rapid enterprise adoption of frontier models.',
      cautions: 'Major insider lock-up expirations (up to 303M ANT shares Jan 5, 353M Jan 19), data-privacy and security audits, and ad-market scrutiny on legacy search.'
    },
    'oil shock / iran': {
      sector: 'Energy & Commodities',
      signal: 'Growing / Tailwind',
      sigClass: 'sig-bull',
      growth: 'Energy led every S&P sector in 2026 (+44.1% for XLE) and was the only sector positive in the final week of the year as Strait of Hormuz risks kept a firm bid under crude.',
      drivers: 'Brent above $90 and WTI above $80 (+41% in 2026), escalating Hormuz shipping attacks, new LNG approvals (Papua LNG), and strong shareholder buybacks.',
      cautions: 'Diplomatic de-escalation or surprise inventory builds can pull crude down 5–7% in a single week; a projected 2027 supply surplus caps runaway upside if tensions cool.'
    },
    'rates and a hiking fed': {
      sector: 'Macro & Fixed Income',
      signal: 'Under Pressure',
      sigClass: 'sig-bear',
      growth: 'The Fed pivoted back to hiking in late 2026 (4.00–4.25%, 2027 median dot at 4.6%), pushing the 2-year near 4.99% and the 10-year to 5.21%.',
      drivers: 'Sticky core PCE (3.4% y/y), resilient jobless claims under 200K, and hawkish Dec 8–9 FOMC minutes showing broad support for further tightening.',
      cautions: 'Higher financing costs squeeze rate-sensitive small caps (IWM) and long-duration bonds (TLT); a sharp labor-market slowdown would force a sudden regime reversal.'
    },
    'banks': {
      sector: 'Financials',
      signal: 'Under Pressure',
      sigClass: 'sig-bear',
      growth: 'Large and regional banks spent December testing support after the KBW Bank Index slipped into a bear market, though quarter-end flows sparked a late bounce.',
      drivers: 'Quarter-end institutional rebalancing, net interest income resilience at money-center banks, and potential loan-growth stabilization if the economy avoids recession.',
      cautions: 'A flat yield curve (2s10s near 13bp), rising 2027 expense guidance at JPMorgan ($116–117B), softer investment-banking fees, and credit-quality concerns in regional lending.'
    },
    'travel and aerospace': {
      sector: 'Industrials & Travel',
      signal: 'Developing',
      sigClass: 'sig-watch',
      growth: 'Leisure and cruise demand stays resilient (Carnival posted record results), while airlines and aircraft makers face a tug-of-war between demand and fuel or supply hurdles.',
      drivers: 'Steady consumer travel spending, major freighter orders (UPS ordering 20 Boeing 777s), and potential international aircraft orders.',
      cautions: 'Crude oil above $90 directly compresses airline margins (DAL), and ongoing Boeing 777X engine seal testing delays continue to weigh on aerospace execution.'
    },
    'defensive rotation': {
      sector: 'Health Care & Staples',
      signal: 'Growing / Tailwind',
      sigClass: 'sig-bull',
      growth: 'Health care (+18.0% in 2026) and consumer staples (+16.5%) quietly outperformed the S&P 500 (+6.1%) as institutions rotated toward steady cash flows.',
      drivers: 'Steady fund inflows into health care and money markets, predictable earnings during a Fed hiking cycle, and equal-weight market breadth holding up better than mega-cap tech.',
      cautions: 'Rising Treasury yields above 5% compete directly with dividend-paying staples and utilities, and sudden risk-on tech rallies tend to leave defensives behind.'
    },
    'mega-cap consumer and cloud': {
      sector: 'Consumer Tech & Platforms',
      signal: 'Developing',
      sigClass: 'sig-watch',
      growth: 'Mega-cap leaders are diverging: cloud and retail ecosystems are holding key trends better than hardware-heavy consumer brands exposed to China.',
      drivers: 'Recurring cloud infrastructure growth, AI-assisted commerce, and massive balance-sheet buyback capacity across the largest US platforms.',
      cautions: 'China consumer softness (highlighted by Nike and hardware supply chains), sluggish relative strength in AAPL, and high valuation sensitivity to 5%+ yields.'
    },
    'musk complex': {
      sector: 'Autonomy & Space',
      signal: 'Developing',
      sigClass: 'sig-watch',
      growth: 'Autonomy and commercial space milestones are accelerating, with Tesla delivering its first Cybercab in Austin and SpaceX advancing Starship flights.',
      drivers: 'Driverless-testing permit filings in California, rising analyst targets on SpaceX (SPCX), and high retail and institutional momentum around autonomy.',
      cautions: 'Event-driven volatility is extreme (Tesla dropped 10.4% in one session when SpaceX merger talks ended), and analyst valuation targets remain widely split.'
    },
    'retail trading & commerce': {
      sector: 'Fintech & E-Commerce',
      signal: 'Developing',
      sigClass: 'sig-watch',
      growth: 'E-commerce platforms integrating AI shopping agents (Shopify with Meta in the EU) are showing steadier momentum than crypto-linked retail brokerages.',
      drivers: 'AI-driven checkout adoption, cross-border merchant growth at Shopify, and bursts of retail trading activity whenever crypto rebounds.',
      cautions: 'Brokerage stocks like Robinhood remain tightly tethered to bitcoin swings (bitcoin fell under $50K in December with heavy spot ETF outflows).'
    }
  };

  function splitEvidenceTimeline(rawEv) {
    if (!rawEv) return [];
    const markerRe = /(?:^|\s)((?:Week of (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}(?:[–-]\d{1,2})?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}(?:\s*\([^)]+\))?):)/g;
    const matches = [...rawEv.matchAll(markerRe)];
    if (!matches.length) return [];
    const entries = [];
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const date = m[1].replace(/:$/, '').trim();
      const start = m.index + m[0].length;
      const end = i + 1 < matches.length ? matches[i + 1].index : rawEv.length;
      const text = rawEv.slice(start, end).trim().replace(/[.;\s]+$/, '');
      if (text) entries.push({ date, text });
    }
    return entries;
  }

  function extractCompanyMoves(tickers, text) {
    const moves = new Map();
    if (!text) return moves;
    for (const tk of tickers) {
      const re = new RegExp(`\\b${tk}\\b\\s*(?:≈\\s*)?([+\\-−]\\d+(?:\\.\\d+)?%)`, 'i');
      const m = text.match(re);
      if (m) {
        const val = m[1].replace('-', '−');
        moves.set(tk, val);
      }
    }
    return moves;
  }

  function scrubDeskJargon(txt) {
    return (txt || '')
      .replace(/\s*\([^)]*(?:call idea|put idea|the desk['’]s|his\s+\d|Fib|RSI|box|trigger|out line|entered|cancelled)[^)]*\)/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Parse themes.json into structured theme records (works with both 3-column live sync and 6-column tables)
  async function loadThemes() {
    if (themesParsed) return themesParsed;
    try {
      const d = await getDoc('themes');
      const dom = new DOMParser().parseFromString(d.html, 'text/html');
      const themes = [];
      const h3 = dom.querySelector('#theme-map');
      const tbl = h3 ? h3.nextElementSibling?.querySelector('table') : dom.querySelector('table');
      const stopWords = ['AI', 'ETF', 'US', 'UK', 'EU', 'FED', 'YTD', 'QOQ', 'YOY', 'PUT', 'SIDE', 'HURT', 'RSI', 'EMA', 'SMA', 'FIB', 'CPI', 'PPI', 'GDP', 'FOMC', 'API', 'EPS', 'PE', 'IV', 'OI', 'DTE', 'MD', 'FT', 'AP', 'WSJ', 'NYT', 'SOX', 'WTI', 'CEO', 'IPO', 'SEC', 'USD', 'DEC', 'NOV', 'OCT', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'DEBT', 'BEN', 'BENEFIT'];
      const extractTickers = (txt) => [...new Set((txt.match(/\b[A-Z]{2,5}\b/g) || []).filter((t) => !stopWords.includes(t)))].map((t) => (t === 'SPY' ? 'SPX' : t));

      const logMap = new Map();
      dom.querySelectorAll('details.theme-log-details').forEach((det) => {
        const sumText = det.querySelector('summary')?.textContent || '';
        const key = sumText.split('—')[0].trim().toLowerCase();
        const items = [...det.querySelectorAll('li')].map((li) => {
          const strong = li.querySelector('strong')?.textContent.replace(/:$/, '').trim() || '';
          const txt = li.textContent.replace(/^[^:]+:\s*/, '').trim();
          return { date: strong, text: txt };
        });
        if (key) logMap.set(key, items);
      });

      if (tbl) {
        tbl.querySelectorAll('tbody tr').forEach((tr) => {
          const tds = tr.querySelectorAll('td');
          if (tds.length >= 6) {
            const name = tds[0].textContent.trim();
            const prof = THEME_PROFILES[name.toLowerCase()] || {};
            const stanceRaw = tds[1].textContent.trim();
            const catalyst = tds[3].textContent.trim();
            const invalidation = tds[4].textContent.trim();
            const rawNames = tds[5].textContent.trim();
            const tickers = extractTickers(rawNames);
            const dateMatch = catalyst.match(/^((?:Week of )?(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}(?:[–-]\d{1,2})?)/);
            const latestDate = dateMatch ? dateMatch[1] : fmt(d.date);
            const sl = stanceRaw.toLowerCase();
            const sigClass = prof.sigClass || (sl.includes('tailwind') ? 'sig-bull' : sl.includes('pressure') ? 'sig-bear' : 'sig-watch');
            const history = logMap.get(name.toLowerCase()) || [];
            const recentText = catalyst + ' ' + history.slice(0, 3).map((e) => e.text).join(' ');
            themes.push({
              name,
              sector: prof.sector || 'Market Theme',
              rawNames,
              tickers,
              companyMoves: extractCompanyMoves(tickers, recentText),
              latestDate,
              latestNote: cleanSummary(scrubDeskJargon(catalyst), 190),
              growth: prof.growth || cleanSummary(scrubDeskJargon(catalyst), 180),
              drivers: prof.drivers || cleanSummary(scrubDeskJargon(catalyst), 160),
              cautions: prof.cautions || invalidation,
              history,
              signal: prof.signal || stanceRaw,
              sigClass
            });
          } else if (tds.length >= 3) {
            const name = tds[0].textContent.trim();
            const prof = THEME_PROFILES[name.toLowerCase()] || {};
            const rawNames = tds[1].textContent.trim();
            const rawEv = tds[2].textContent.trim();
            const tickers = extractTickers(rawNames);
            const history = splitEvidenceTimeline(rawEv);
            const latestEntry = history[0] || { date: fmt(d.date), text: rawEv };
            const recentText = history.slice(0, 3).map((e) => e.text).join(' ') || rawEv;
            themes.push({
              name,
              sector: prof.sector || 'Market Theme',
              rawNames,
              tickers,
              companyMoves: extractCompanyMoves(tickers, recentText),
              latestDate: latestEntry.date,
              latestNote: cleanSummary(scrubDeskJargon(latestEntry.text), 195),
              growth: prof.growth || cleanSummary(scrubDeskJargon(latestEntry.text), 180),
              drivers: prof.drivers || cleanSummary(scrubDeskJargon(latestEntry.text), 160),
              cautions: prof.cautions || 'Watch for trend breaks, macro rate shifts, or earnings disappointments across sector leaders.',
              history,
              signal: prof.signal || 'Developing',
              sigClass: prof.sigClass || 'sig-watch'
            });
          }
        });
      }

      themesParsed = { themes, updated: d.date, rawDoc: d };
      return themesParsed;
    } catch {
      return { themes: [], updated: '', rawDoc: null };
    }
  }

  function themeCardHTML(th, light = false, detailed = false) {
    if (!detailed) {
      const shown = th.tickers.slice(0, 5);
      const extra = th.tickers.length - shown.length;
      return `<article class="theme-card${light ? ' theme-card-light' : ''}">
        <div class="theme-card-top">
          <span class="theme-signal ${th.sigClass}">${escH(th.signal)}</span>
          <span style="font-size:.74rem;opacity:.75;font-variant-numeric:tabular-nums">Updated: ${escH(th.latestDate)}</span>
        </div>
        <h3 class="theme-title">${escH(th.name)}</h3>
        <p class="theme-catalyst">${escH(th.growth)}</p>
        <div class="theme-tickers">
          ${shown.map((t) => `<a class="tk-pill" href="#/t/${t}">${t}</a>`).join('')}
          ${extra > 0 ? `<span class="tk-pill">+${extra}</span>` : ''}
        </div>
      </article>`;
    }

    const histCount = th.history ? th.history.length : 0;
    const histSummary = histCount > 10
      ? `How this idea evolved (latest 10 of ${histCount} dated updates) ▾`
      : `How this idea evolved (${histCount} dated updates) ▾`;
    const histHTML = histCount
      ? `<details class="theme-hist"><summary>${histSummary}</summary><ul>${th.history.slice(0, 10).map((e) => `<li><strong>${escH(e.date)}:</strong> ${escH(e.text)}</li>`).join('')}</ul></details>`
      : '';

    const companyPills = th.tickers.map((t) => {
      const mv = th.companyMoves && th.companyMoves.get(t);
      const isUp = mv && mv.startsWith('+');
      const mvHTML = mv ? `<span class="tk-chg ${isUp ? 'is-up' : 'is-dn'}">${escH(mv)}</span>` : '';
      return `<a class="tk-pill tk-pill-perf" href="#/t/${t}"><span>${t}</span>${mvHTML}</a>`;
    }).join('');

    return `<article class="theme-card theme-card-light">
      <div class="theme-card-top">
        <div class="theme-card-badges">
          <span class="theme-signal ${th.sigClass}">${escH(th.signal)}</span>
          <span class="theme-sector-tag">${escH(th.sector)}</span>
        </div>
        <span style="font-size:.74rem;opacity:.75;font-variant-numeric:tabular-nums">${escH(th.latestDate)}</span>
      </div>
      <h3 class="theme-title">${escH(th.name)}</h3>
      <div class="theme-block">
        <strong>How the idea is growing</strong>
        ${escH(th.growth)}
        ${th.latestNote ? `<div style="margin-top:5px;font-size:.8rem;color:var(--text-dim)"><em>Latest (${escH(th.latestDate)}):</em> ${escH(th.latestNote)}</div>` : ''}
      </div>
      <div class="theme-block theme-block-drivers">
        <strong>Key drivers</strong>
        ${escH(th.drivers)}
      </div>
      <div class="theme-block theme-block-caution">
        <strong>What to be cautious about</strong>
        ${escH(th.cautions)}
      </div>
      <div class="theme-co-section">
        <span class="theme-co-lbl">Companies &amp; ETFs in this theme (recent move)</span>
        <div class="theme-tickers" style="margin-top:0;padding-top:0;border-top:0">
          ${companyPills}
        </div>
      </div>
      ${histHTML}
    </article>`;
  }

  function markNav(key) {
    document.querySelectorAll('.md-nav a, .md-mobile-bar a').forEach((a) => {
      a.classList.toggle('on', a.dataset.nav === key);
    });
  }

  const rowHTML = (x, showSec) => `<a class="row" href="#/doc/${x.id}">
    <span class="d">${fmt(x.date)}</span>
    <span class="tt">${showSec ? `<span class="tag">${escH(x.section)}</span>` : ''}${escH(cleanTitle(x.title))}</span>
    ${x.summary ? `<span class="sm">${escH(cleanSummary(x.summary, 180))}</span>` : ''}
  </a>`;

  async function home() {
    markNav('home');
    const reportSecs = ['Pre-Market', 'Daily Reports', 'Week Ahead', 'Weekly Reports'];
    const reports = IDX.items.filter((x) => reportSecs.includes(x.section) && x.date);
    const latest = reports[0];
    const leadSecondary = reports.find((x) => x.id !== latest?.id && (x.section === 'Pre-Market' || x.section === 'Week Ahead')) || reports[1];
    const feed = reports.filter((x) => x.id !== latest?.id && x.id !== leadSecondary?.id).slice(0, 3);
    const wl = IDX.items.filter((x) => x.tickers && x.tickers.length > 5).sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
    const rawTickers = wl ? wl.tickers : TICKERS;
    const tickers = [...new Set(rawTickers.map((t) => (t === 'SPY' ? 'SPX' : t)))];
    const earningsCount = bySection('Earnings').length;
    const thData = await loadThemes();
    const featuredThemes = thData.themes.slice(0, 3);

    const updatedStr = new Date(IDX.updated).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

    // Minimalist BII-style high-contrast editorial area motif (purely visual, zero competing CTAs)
    const motifSVG = `<svg class="hero-motif-svg" viewBox="0 0 420 190" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Market Desk Regime Signal">
      <line x1="0" y1="108" x2="420" y2="108" stroke="rgba(245,240,232,0.22)" stroke-width="1"/>
      <path d="M10 108 L46 82 L76 34 L108 108 Z" fill="#C9A84C"/>
      <path d="M158 108 L184 74 L212 108 Z" fill="#C9A84C" opacity="0.85"/>
      <path d="M294 108 L328 24 L362 66 L396 108 Z" fill="#C9A84C"/>
      <path d="M108 108 L132 146 L158 108 Z" fill="#A63A2E" opacity="0.82"/>
      <path d="M212 108 L248 168 L294 108 Z" fill="#A63A2E" opacity="0.82"/>
      <circle cx="328" cy="24" r="5" fill="#FDFBF7"/>
      <text x="10" y="18" fill="rgba(245,240,232,0.62)" font-family="Onest, sans-serif" font-size="10" font-weight="700" letter-spacing="1.4">REGIME SIGNAL · OIL &amp; RATES</text>
    </svg>`;

    const heroHTML = latest ? `
      <section class="hero-band">
        <div class="md-container hero-grid">
          <div>
            <span class="kicker kicker-light">Flagship Brief · ${escH(latest.section)} · ${fmt(latest.date)}</span>
            <h1 class="hero-h1">${escH(cleanTitle(latest.title))}</h1>
            <p class="hero-summary">${escH(cleanSummary(latest.summary, 220))}</p>
            <a class="hero-cta" href="#/doc/${latest.id}">Read full brief <span aria-hidden="true">→</span></a>
          </div>
          <div class="hero-motif" aria-hidden="false">
            ${motifSVG}
            <div class="hero-motif-cap">
              <span><strong>${thData.themes.length || 11}</strong> Themes · <strong>${earningsCount}</strong> Earnings · <strong>${tickers.length}</strong> Tickers</span>
              <span>Updated ${escH(updatedStr)}</span>
            </div>
          </div>
        </div>
      </section>` : '';

    const pillarsHTML = `
      <section class="md-band-tight">
        <div class="md-container">
          <div class="sec-head">
            <div>
              <span class="kicker">Start Here</span>
              <h2 class="sec-h2">Ongoing Market Research</h2>
            </div>
            <a class="sec-link" href="#/library">Browse all ${IDX.items.length} notes →</a>
          </div>
          <div class="pillars-grid">
            <a class="pillar" href="#/themes">
              <span class="pillar-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/></svg></span>
              <div class="pillar-title">Investment Themes</div>
              <div class="pillar-desc">11 active macro and sector drivers mapped directly to tradable tickers and daily catalysts.</div>
              <div class="pillar-go">Explore themes →</div>
            </a>
            <a class="pillar" href="#/s/earnings">
              <span class="pillar-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 14l3-3 3 2 4-5"/></svg></span>
              <div class="pillar-title">Earnings Breakdowns</div>
              <div class="pillar-desc">Quarter-by-quarter revenue, guidance, and price-level reactions across ${earningsCount} companies.</div>
              <div class="pillar-go">View earnings →</div>
            </a>
            <a class="pillar" href="#/doc/watchlist">
              <span class="pillar-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg></span>
              <div class="pillar-title">Watchlist &amp; Levels</div>
              <div class="pillar-desc">Active ticker roster, sector groupings, key price levels, and liquidity screens.</div>
              <div class="pillar-go">Open watchlist →</div>
            </a>
            <a class="pillar" href="#/s/fed-and-macro">
              <span class="pillar-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 20h18M5 20V10m4 10V10m6 10V10m4 10V10M2 10l10-6 10 6"/></svg></span>
              <div class="pillar-title">Fed &amp; Macro Archive</div>
              <div class="pillar-desc">FOMC minutes, Beige Book timelines, yield curve shifts, and institutional bank views.</div>
              <div class="pillar-go">Read macro →</div>
            </a>
          </div>
        </div>
      </section>`;

    const splitHTML = leadSecondary ? `
      <section class="md-band md-band-alt">
        <div class="md-container">
          <div class="sec-head">
            <div>
              <span class="kicker">Latest Published</span>
              <h2 class="sec-h2">Daily Briefings &amp; Market Pulse</h2>
            </div>
            <a class="sec-link" href="#/s/daily-reports">All daily reports →</a>
          </div>
          <div class="split-grid">
            <a class="lead-card" href="#/doc/${leadSecondary.id}">
              <div>
                <span class="kicker">${escH(leadSecondary.section)} · ${fmt(leadSecondary.date)}</span>
                <h3 class="lead-card-title">${escH(cleanTitle(leadSecondary.title))}</h3>
                <p class="lead-card-body">${escH(cleanSummary(leadSecondary.summary, 320))}</p>
              </div>
              <div class="lead-card-foot">
                <span style="font-size:.82rem;color:var(--text-dim);font-weight:600">${Math.max(1, Math.round((leadSecondary.words || 400) / 230))} min read</span>
                <span class="lead-card-go">Read briefing →</span>
              </div>
            </a>
            <div class="feed-list">
              ${feed.map((x) => `
                <a class="feed-item" href="#/doc/${x.id}">
                  <div class="feed-meta"><span>${escH(x.section)}</span><time>${fmt(x.date)}</time></div>
                  <div class="feed-title">${escH(cleanTitle(x.title))}</div>
                  ${x.summary ? `<div class="feed-snip">${escH(cleanSummary(x.summary, 165))}</div>` : ''}
                </a>`).join('')}
            </div>
          </div>
        </div>
      </section>` : '';

    const themesBandHTML = featuredThemes.length ? `
      <section class="theme-spotlight-band">
        <div class="md-container">
          <div class="theme-spotlight-head">
            <div>
              <span class="kicker kicker-light">Mega Forces · Active Desk Themes</span>
              <h2 class="theme-spotlight-h2">Where Capital &amp; Catalysts Are Moving</h2>
            </div>
            <a class="theme-spotlight-cta" href="#/themes">View all ${thData.themes.length} themes →</a>
          </div>
          <div class="themes-grid">
            ${featuredThemes.map((th) => themeCardHTML(th, false)).join('')}
          </div>
        </div>
      </section>` : '';

    const tickerRadarHTML = `
      <section class="md-band-tight">
        <div class="md-container">
          <div class="sec-head">
            <div>
              <span class="kicker">Ticker Radar</span>
              <h2 class="sec-h2">Explore Tracked Companies</h2>
            </div>
            <a class="sec-link" href="#/doc/watchlist">Full Watchlist →</a>
          </div>
          <div class="ticker-strip">
            ${tickers.slice(0, 18).map((t) => `<a class="chip" href="#/t/${t}">${t}</a>`).join('')}
            ${tickers.length > 18 ? `<a class="chip" href="#/doc/watchlist" style="border-style:dashed">+${tickers.length - 18} more</a>` : ''}
          </div>
        </div>
      </section>`;

    $('#view').innerHTML = heroHTML + pillarsHTML + splitHTML + themesBandHTML + tickerRadarHTML;
    document.title = 'Market Desk · New Dawn Horizon';
    window.scrollTo(0, 0);
  }

  function buildSectorPerformanceSVG(sectors, spxYtd = 6.14) {
    const W = 820, rowH = 26, gap = 8, padL = 178, padR = 138, padT = 30, padB = 34;
    const H = padT + sectors.length * (rowH + gap) + padB;
    const minV = -8, maxV = 48;
    const xOf = (v) => padL + ((v - minV) / (maxV - minV)) * (W - padL - padR);
    const x0 = xOf(0);
    const xSpx = xOf(spxYtd);
    const ticks = [-5, 0, 10, 20, 30, 40];

    const grid = ticks.map((t) => {
      const x = xOf(t).toFixed(1);
      const isZero = t === 0;
      return `<line x1="${x}" y1="${padT - 8}" x2="${x}" y2="${H - padB}" stroke="${isZero ? '#1A2535' : '#DED4C2'}" stroke-width="${isZero ? '1.5' : '1'}" ${isZero ? '' : 'stroke-dasharray="3 3"'}/>` +
        `<text x="${x}" y="${H - 12}" text-anchor="middle" fill="#675D4F" font-family="Onest, sans-serif" font-size="10.5">${t > 0 ? '+' + t + '%' : t + '%'}</text>`;
    }).join('');

    const spxLine = `<line x1="${xSpx.toFixed(1)}" y1="${padT - 10}" x2="${xSpx.toFixed(1)}" y2="${H - padB}" stroke="#C9A84C" stroke-width="2" stroke-dasharray="4 3"/>` +
      `<text x="${(xSpx + 5).toFixed(1)}" y="${padT - 14}" text-anchor="start" fill="#7A5D14" font-family="Onest, sans-serif" font-size="10" font-weight="700">SPX +${spxYtd.toFixed(1)}%</text>`;

    const bars = sectors.map((s, i) => {
      const y = padT + i * (rowH + gap);
      const xVal = xOf(s.ytd);
      const bx = Math.min(x0, xVal).toFixed(1);
      const bw = Math.max(4, Math.abs(xVal - x0)).toFixed(1);
      const fill = s.ytd < 0 ? '#9E2A2B' : s.ytd >= spxYtd ? '#1F6F54' : '#5C6B7A';
      const ytdStr = (s.ytd >= 0 ? '+' : '−') + Math.abs(s.ytd).toFixed(1) + '%';
      const wkStr = typeof s.wk === 'number' ? ` · wk ${s.wk >= 0 ? '+' : '−'}${Math.abs(s.wk).toFixed(1)}%` : '';
      const lblX = (Math.max(x0, xVal) + 8).toFixed(1);
      return `<text x="${padL - 12}" y="${(y + 16.5).toFixed(1)}" text-anchor="end" fill="#1A2535" font-family="Onest, sans-serif" font-size="11.5" font-weight="600">${escH(s.name)} <tspan fill="#675D4F" font-weight="500">(${escH(s.etf)})</tspan></text>` +
        `<rect x="${bx}" y="${y + 3}" width="${bw}" height="${rowH - 6}" rx="4" fill="${fill}" opacity="0.9"/>` +
        `<text x="${lblX}" y="${(y + 16.5).toFixed(1)}" text-anchor="start" fill="${fill}" font-family="Onest, sans-serif" font-size="11" font-weight="700">${ytdStr}<tspan fill="#675D4F" font-weight="500">${escH(wkStr)}</tspan></text>`;
    }).join('');

    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="2026 S&amp;P Sector Performance vs SPX" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${W}" height="${H}" fill="#FDFBF7"/>
      ${grid}
      ${spxLine}
      ${bars}
    </svg>`;
  }

  function buildFedRatePathSVG() {
    const pts = [
      { label: 'Jan 25', rate: 4.375, act: 'hold', dissents: 0 },
      { label: 'Mar 25', rate: 4.375, act: 'hold', dissents: 1 },
      { label: 'May 25', rate: 4.375, act: 'hold', dissents: 0 },
      { label: 'Jun 25', rate: 4.375, act: 'hold', dissents: 0 },
      { label: 'Jul 25', rate: 4.375, act: 'hold', dissents: 2 },
      { label: 'Sep 25', rate: 4.125, act: 'cut', dissents: 1 },
      { label: 'Oct 25', rate: 3.875, act: 'cut', dissents: 2 },
      { label: 'Dec 25', rate: 3.625, act: 'cut', dissents: 3 },
      { label: 'Jan 26', rate: 3.625, act: 'hold', dissents: 2 },
      { label: 'Mar 26', rate: 3.625, act: 'hold', dissents: 1 },
      { label: 'Apr 26', rate: 3.625, act: 'hold', dissents: 4 },
      { label: 'Jun 26', rate: 3.625, act: 'hold', dissents: 0 },
      { label: 'Jul 26', rate: 3.625, act: 'hold', dissents: 3 },
      { label: 'Sep 26', rate: 3.875, act: 'hike', dissents: 0 },
      { label: 'Oct 26', rate: 3.875, act: 'hold', dissents: 2 },
      { label: 'Dec 26', rate: 4.125, act: 'hike', dissents: 0 },
      { label: '2027 Dot', rate: 4.6, act: 'dot', dissents: 0 },
    ];
    const W = 820, H = 268, padL = 58, padR = 32, padT = 36, padB = 46;
    const minY = 3.25, maxY = 4.85;
    const xOf = (i) => padL + (i / (pts.length - 1)) * (W - padL - padR);
    const yOf = (r) => padT + ((maxY - r) / (maxY - minY)) * (H - padT - padB);

    // Shaded hiking regime band (Sep 26 to Dec 26)
    const hikeBand = `<rect x="${xOf(13).toFixed(1)}" y="${padT}" width="${(xOf(15) - xOf(13)).toFixed(1)}" height="${H - padT - padB}" fill="rgba(158,42,43,0.08)"/>` +
      `<text x="${((xOf(13) + xOf(15)) / 2).toFixed(1)}" y="${padT + 14}" text-anchor="middle" fill="#9E2A2B" font-family="Onest, sans-serif" font-size="9.5" font-weight="700">2026 HIKING CYCLE</text>`;

    const yTicks = [3.5, 3.75, 4.0, 4.25, 4.5, 4.75];
    const grid = yTicks.map((t) => {
      const y = yOf(t).toFixed(1);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#DED4C2" stroke-width="1" stroke-dasharray="3 3"/>` +
        `<text x="${padL - 8}" y="${(Number(y) + 3.5).toFixed(1)}" text-anchor="end" fill="#675D4F" font-family="Onest, sans-serif" font-size="10.5">${t.toFixed(2)}%</text>`;
    }).join('');

    // Stepped path through Dec 26 (index 0..15)
    let dStep = `M ${xOf(0).toFixed(1)} ${yOf(pts[0].rate).toFixed(1)}`;
    for (let i = 1; i <= 15; i++) {
      dStep += ` H ${xOf(i).toFixed(1)} V ${yOf(pts[i].rate).toFixed(1)}`;
    }
    // Dashed projection to 2027 median dot
    const dProj = `M ${xOf(15).toFixed(1)} ${yOf(pts[15].rate).toFixed(1)} L ${xOf(16).toFixed(1)} ${yOf(pts[16].rate).toFixed(1)}`;

    const dots = pts.map((p, i) => {
      const x = xOf(i).toFixed(1), y = yOf(p.rate).toFixed(1);
      const fill = p.act === 'cut' ? '#1F6F54' : p.act === 'hike' ? '#9E2A2B' : p.act === 'dot' ? '#C9A84C' : '#1A2535';
      const ring = p.dissents > 0 ? `<circle cx="${x}" cy="${y}" r="7.5" fill="none" stroke="#C9A84C" stroke-width="2"/>` : '';
      const showLbl = i === 0 || i === 5 || i === 7 || i === 10 || i === 13 || i === 14 || i === 15 || i === 16;
      const xLbl = showLbl ? `<text x="${x}" y="${H - 22}" text-anchor="middle" fill="#675D4F" font-family="Onest, sans-serif" font-size="9.5" font-weight="${i >= 15 ? '700' : '500'}">${p.label}</text>` : '';
      return `${ring}<circle cx="${x}" cy="${y}" r="${p.act === 'dot' ? 5.5 : 4.2}" fill="${fill}" stroke="#FDFBF7" stroke-width="1.2"/>${xLbl}`;
    }).join('');

    const callouts = [
      `<text x="${xOf(6).toFixed(1)}" y="${(yOf(3.875) + 22).toFixed(1)}" text-anchor="middle" fill="#1F6F54" font-family="Onest, sans-serif" font-size="10" font-weight="700">3 cuts (3.50–3.75%)</text>`,
      `<text x="${xOf(14).toFixed(1)}" y="${(yOf(3.875) + 24).toFixed(1)}" text-anchor="middle" fill="#7A5D14" font-family="Onest, sans-serif" font-size="9.5" font-weight="700">Oct: 10–2</text>`,
      `<text x="${xOf(15).toFixed(1)}" y="${(yOf(4.125) - 12).toFixed(1)}" text-anchor="middle" fill="#9E2A2B" font-family="Onest, sans-serif" font-size="10" font-weight="700">4.00–4.25%</text>`,
      `<text x="${xOf(16).toFixed(1)}" y="${(yOf(4.6) - 11).toFixed(1)}" text-anchor="end" fill="#7A5D14" font-family="Onest, sans-serif" font-size="10.5" font-weight="700">4.6% dot</text>`,
    ].join('');

    const legend = `<g font-family="Onest, sans-serif" font-size="10" fill="#675D4F">
      <circle cx="${padL + 6}" cy="${H - 6}" r="4" fill="#1F6F54"/><text x="${padL + 14}" y="${H - 2.5}">Cut</text>
      <circle cx="${padL + 58}" cy="${H - 6}" r="4" fill="#9E2A2B"/><text x="${padL + 66}" y="${H - 2.5}">Hike</text>
      <circle cx="${padL + 114}" cy="${H - 6}" r="4" fill="#1A2535"/><text x="${padL + 122}" y="${H - 2.5}">Hold</text>
      <circle cx="${padL + 170}" cy="${H - 6}" r="5.5" fill="none" stroke="#C9A84C" stroke-width="2"/><text x="${padL + 180}" y="${H - 2.5}">Dissent vote</text>
      <line x1="${padL + 262}" y1="${H - 6}" x2="${padL + 286}" y2="${H - 6}" stroke="#C9A84C" stroke-width="2" stroke-dasharray="4 3"/><text x="${padL + 292}" y="${H - 2.5}">2027 SEP median dot (4.6%)</text>
    </g>`;

    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Federal Funds Rate Midpoint Path 2025 to 2027 Median Dot" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${W}" height="${H}" fill="#FDFBF7"/>
      ${hikeBand}
      ${grid}
      <path d="${dStep}" fill="none" stroke="#1A2535" stroke-width="2.4"/>
      <path d="${dProj}" fill="none" stroke="#C9A84C" stroke-width="2.2" stroke-dasharray="5 4"/>
      ${dots}
      ${callouts}
      ${legend}
    </svg>`;
  }

  async function themesPage() {
    markNav('themes');
    $('#view').innerHTML = '<div class="sub-wrap"><p class="busy">Loading investment themes…</p></div>';
    const thData = await loadThemes();
    let activeFilter = 'all';

    // Default verified 2026 full-year + latest-week SPDR sector returns (from Jan 1, 2027 Weekly Coaching)
    const sectorRows = [
      { name: 'Energy', etf: 'XLE', ytd: 44.1, wk: 1.1 },
      { name: 'Health care', etf: 'XLV', ytd: 18.0, wk: -1.0 },
      { name: 'Staples', etf: 'XLP', ytd: 16.5, wk: -1.3 },
      { name: 'Tech', etf: 'XLK', ytd: 13.8, wk: -2.7 },
      { name: 'Real estate', etf: 'XLRE', ytd: 12.0, wk: -3.3 },
      { name: 'Materials', etf: 'XLB', ytd: 10.2, wk: -1.6 },
      { name: 'Industrials', etf: 'XLI', ytd: 7.8, wk: -2.5 },
      { name: 'Utilities', etf: 'XLU', ytd: 2.8, wk: -2.4 },
      { name: 'Financials', etf: 'XLF', ytd: 1.9, wk: -2.1 },
      { name: 'Discretionary', etf: 'XLY', ytd: -1.3, wk: -1.8 },
      { name: 'Communication', etf: 'XLC', ytd: -2.0, wk: -3.5 },
    ];

    const counts = {
      all: thData.themes.length,
      'sig-bull': thData.themes.filter((t) => t.sigClass === 'sig-bull').length,
      'sig-bear': thData.themes.filter((t) => t.sigClass === 'sig-bear').length,
      'sig-watch': thData.themes.filter((t) => t.sigClass === 'sig-watch').length,
    };

    const totalUpdates = thData.themes.reduce((acc, t) => acc + (t.history ? t.history.length : 0), 0);

    function render() {
      const list = activeFilter === 'all' ? thData.themes : thData.themes.filter((t) => t.sigClass === activeFilter);
      $('#view').innerHTML = `
        <section class="ds-hero">
          <div class="ds-hero-in">
            <span class="kicker kicker-light">Investment Themes &amp; Sector Record · Updated ${fmt(thData.updated)}</span>
            <h1 class="hero-h1">${counts.all} active market themes: how ideas are growing, what drives them, and where to be cautious</h1>
            <p class="hero-summary">A living record of the market themes shaping 2027. Energy (+44.1%) and defensive sectors led 2026 while higher rates and chip export rules tested AI hardware. Each theme below tracks how the thesis is evolving, how companies in the sector are performing, the core drivers, and the key risks.</p>
            <div class="ds-hero-actions">
              <a class="ds-btn-primary" href="#/doc/watchlist">Explore Company Watchlist →</a>
              <a class="ds-btn-ghost" href="#/doc/sectors-sector-tracker">Sector Tracker</a>
              <a class="ds-btn-ghost" href="#/doc/fomc-minutes-timeline">FOMC &amp; Macro Timeline</a>
            </div>
          </div>
        </section>
        <div class="sub-wrap">
          <div class="ds-kpi-strip">
            <div class="ds-kpi"><span class="ds-kpi-lbl">Themes Tracked</span><span class="ds-kpi-val">${counts.all}</span><span class="ds-kpi-sub">${counts['sig-bull']} Growing · ${counts['sig-watch']} Developing · ${counts['sig-bear']} Under Pressure</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">2026 Sector Leader</span><span class="ds-kpi-val is-good">XLE +44.1%</span><span class="ds-kpi-sub">Only sector up last week (+1.1%) · Brent $90.33</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">Defensive Strength</span><span class="ds-kpi-val is-good">XLV +18.0%</span><span class="ds-kpi-sub">Health care &amp; Staples (+16.5%) beat SPX (+6.1%)</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">Macro Backdrop</span><span class="ds-kpi-val is-warn">4.00–4.25%</span><span class="ds-kpi-sub">SPX 7,265.61 · 10Y 5.21% · ${totalUpdates} dated notes</span></div>
          </div>

          <section class="ds-svg-card">
            <div class="ds-svg-head">
              <div>
                <h2 class="ds-svg-title">Where capital flowed in 2026: Energy and defensives beat SPX while discretionary and comms lagged</h2>
                <p class="ds-svg-sub">Full-year 2026 S&amp;P sector ETF performance alongside final-week moves (Dec 28–31). Green bars beat SPX (+6.14%); red bars finished 2026 negative.</p>
              </div>
            </div>
            <div class="ds-svg-wrap">${buildSectorPerformanceSVG(sectorRows, 6.14)}</div>
            <div class="ds-svg-foot">
              <span>Source: <a href="#/doc/2027-01-01-weekly-coaching">Weekly Sector Breakdown (Jan 1, 2027)</a> · Benchmark: SPX +6.14%</span>
              <a href="#/doc/sectors-sector-tracker">Open Sector Tracker →</a>
            </div>
          </section>

          <div class="sec-head" style="margin-bottom:8px">
            <div>
              <span class="kicker">Idea Record</span>
              <h2 class="sec-h2">All ${thData.themes.length} Investment Themes</h2>
            </div>
          </div>
          <div class="filter-bar">
            <button class="filter-btn${activeFilter === 'all' ? ' on' : ''}" data-f="all">All Themes (${counts.all})</button>
            <button class="filter-btn${activeFilter === 'sig-bull' ? ' on' : ''}" data-f="sig-bull">Growing / Tailwind (${counts['sig-bull']})</button>
            <button class="filter-btn${activeFilter === 'sig-watch' ? ' on' : ''}" data-f="sig-watch">Developing (${counts['sig-watch']})</button>
            <button class="filter-btn${activeFilter === 'sig-bear' ? ' on' : ''}" data-f="sig-bear">Under Pressure (${counts['sig-bear']})</button>
          </div>
          <div class="themes-grid themes-grid-detailed">
            ${list.map((th) => themeCardHTML(th, true, true)).join('')}
          </div>
        </div>`;
      document.querySelectorAll('.filter-btn[data-f]').forEach((b) => {
        b.onclick = () => { activeFilter = b.dataset.f; render(); };
      });
    }
    render();
    document.title = 'Investment Themes · Market Desk';
    window.scrollTo(0, 0);
  }

  function dailyReportsPage() {
    markNav('daily-reports');
    const daily = bySection('Daily Reports');
    const weekly = bySection('Weekly Reports').filter((x) => /weekly coaching/i.test(x.title));
    let chip = 'all';
    let q = '';

    const isFedRegime = (x) => /fed|fomc|minutes|hike|cpi|jobs|export|iran|oil|200-day|chop|rates/i.test(x.title + ' ' + (x.summary || ''));
    const isStyled = (x) => (x.date || '') >= '2026-11-02';
    const isArchival = (x) => (x.date || '') < '2026-11-02';

    const monthLabel = (d) => {
      if (!d) return 'Undated';
      const [y, m] = d.split('-').map(Number);
      return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    };

    function render() {
      let pool = chip === 'weekly' ? weekly : daily;
      if (chip === 'fed') pool = daily.filter(isFedRegime);
      else if (chip === 'styled') pool = daily.filter(isStyled);
      else if (chip === 'archival') pool = daily.filter(isArchival);

      const term = q.trim().toLowerCase();
      if (term) pool = pool.filter((x) => (x.title + ' ' + (x.summary || '') + ' ' + (x.date || '')).toLowerCase().includes(term));

      const grouped = new Map();
      pool.forEach((x) => {
        const k = monthLabel(x.date);
        if (!grouped.has(k)) grouped.set(k, []);
        grouped.get(k).push(x);
      });

      const archiveHTML = pool.length
        ? [...grouped.entries()].map(([m, items]) => `
            <h3 class="ds-month-hd">${escH(m)} <span>${items.length} report${items.length === 1 ? '' : 's'}</span></h3>
            <div class="list">${items.map((x) => rowHTML(x, chip === 'weekly')).join('')}</div>`).join('')
        : '<p class="empty">No reports match that filter. Clear the search or switch filter chips.</p>';

      const latest = daily[0];

      $('#view').innerHTML = `
        <section class="ds-hero">
          <div class="ds-hero-in">
            <span class="kicker kicker-light">Daily Reports Hub · ${daily.length} Sessions Logged (Oct 21 – Dec 31, 2026)</span>
            <h1 class="hero-h1">SPX 7,265.61 below its 200-day in a Fed-hiking Chop</h1>
            <p class="hero-summary">Every session debrief stays intact as a dated market record. Use the market snapshot and watchpoints below to track macro shifts, sector leadership, and key catalysts.</p>
            <div class="ds-hero-actions">
              ${latest ? `<a class="ds-btn-primary" href="#/doc/${latest.id}">Open Latest Debrief (${fmt(latest.date)}) →</a>` : ''}
              <a class="ds-btn-ghost" href="#/themes">Investment Themes</a>
              <a class="ds-btn-ghost" href="#/doc/fomc-minutes-timeline">FOMC Timeline</a>
            </div>
          </div>
        </section>
        <div class="sub-wrap">
          <div class="ds-kpi-strip">
            <div class="ds-kpi"><span class="ds-kpi-lbl">Market Regime</span><span class="ds-kpi-val is-warn">CHOP</span><span class="ds-kpi-sub">SPX 7,265.61 vs 200d 7,404.78</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">VIX &amp; Rates</span><span class="ds-kpi-val">17.69 · 4.99%</span><span class="ds-kpi-sub">2Y ~4.99% · 10Y ~5.21% · Fed 4.00–4.25%</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">2026 Sector Leader</span><span class="ds-kpi-val is-good">XLE +44.1%</span><span class="ds-kpi-sub">Energy led · XLV +18.0% · SPX +6.1%</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">Next Catalysts</span><span class="ds-kpi-val">Jan 1 · 8 · 27</span><span class="ds-kpi-sub">Export Law · Jobs · FOMC (~87% hike)</span></div>
          </div>

          <section class="ds-action-box" aria-label="Pre-committed If/Then action box">
            <div class="ds-action-head">
              <h2 class="ds-action-title">Pre-Committed If/Then Action Box (Entering Jan 2027)</h2>
              <a class="sec-link" href="#/doc/strategy-playbook">Full 7-Pillar Playbook →</a>
            </div>
            <div class="ds-action-grid">
              <div class="ds-action-item">
                <strong>Rates / Small Caps (<a href="#/t/IWM">IWM</a>)</strong>
                Broke Dec 22–29 floor ($264.57) on Fed minutes. In Chop, use vertical put debit spreads and enforce the 7–10 day time stop + Target 1 booking.
              </div>
              <div class="ds-action-item">
                <strong>Software Breakout (<a href="#/t/PLTR">PLTR</a>)</strong>
                Dec 31 open above $212.94 lacked volume and closed $210.54 under Fib 2.0 ($211.87). Wait for a confirmed 15-min close over $212.94 with volume.
              </div>
              <div class="ds-action-item">
                <strong>Focus Events (<a href="#/t/NVDA">NVDA</a> · <a href="#/t/ANT">ANT</a>)</strong>
                NVDA sits in its 10-day box ($133.61–145.93) ahead of the Jan 1 export law; ANT ($144.70) faces its Jan 5 lock-up expiry (up to 303M shares). No overnight holds into binary events.
              </div>
            </div>
          </section>

          <div class="ds-controls">
            <div class="ds-chips">
              <button class="filter-btn${chip === 'all' ? ' on' : ''}" data-c="all">All Daily (${daily.length})</button>
              <button class="filter-btn${chip === 'fed' ? ' on' : ''}" data-c="fed">Fed &amp; Regime Days (${daily.filter(isFedRegime).length})</button>
              <button class="filter-btn${chip === 'weekly' ? ' on' : ''}" data-c="weekly">Weekly Coaching (${weekly.length})</button>
              <button class="filter-btn${chip === 'styled' ? ' on' : ''}" data-c="styled">Styled Debriefs (${daily.filter(isStyled).length})</button>
              <button class="filter-btn${chip === 'archival' ? ' on' : ''}" data-c="archival">Archival Recaps (${daily.filter(isArchival).length})</button>
            </div>
            <div class="ds-inputs">
              <input type="search" class="ds-input" id="dr-search" placeholder="Filter reports by date or topic…" value="${escH(q)}" aria-label="Filter daily reports">
            </div>
          </div>

          ${archiveHTML}
        </div>`;

      document.querySelectorAll('.filter-btn[data-c]').forEach((b) => {
        b.onclick = () => { chip = b.dataset.c; render(); };
      });
      const inp = document.getElementById('dr-search');
      if (inp) {
        inp.addEventListener('input', (e) => {
          q = e.target.value;
          const pos = e.target.selectionStart;
          render();
          const next = document.getElementById('dr-search');
          if (next) { next.focus(); next.setSelectionRange(pos, pos); }
        });
      }
    }
    render();
    document.title = 'Daily Reports · Market Desk';
    window.scrollTo(0, 0);
  }

  async function watchlistPage() {
    markNav('watchlist-and-levels');
    $('#view').innerHTML = '<div class="sub-wrap"><p class="busy">Loading 3-tier watchlist…</p></div>';
    const d = await getDoc('watchlist');
    const dom = new DOMParser().parseFromString(d.html, 'text/html');
    const rows = [];
    const tbl = dom.querySelector('table');
    if (tbl) {
      tbl.querySelectorAll('tbody tr').forEach((tr) => {
        const tds = tr.querySelectorAll('td');
        if (tds.length < 6) return;
        const ticker = tds[0].textContent.trim();
        const tier = tds[1].textContent.trim();
        const theme = tds[2].textContent.trim();
        const role = tds[3].textContent.trim();
        const liquidity = tds[4].textContent.trim();
        const watch = tds[5].textContent.trim();
        const tierKey = /tier 1/i.test(tier) ? 't1' : /tier 2/i.test(tier) ? 't2' : 't3';
        rows.push({ ticker, tier, tierKey, theme, role, liquidity, watch });
      });
    }
    const rulesUl = dom.querySelector('#hygiene-and-liquidity-rules')?.nextElementSibling?.outerHTML || '';
    const archiveDet = dom.querySelector('details.archive-log')?.outerHTML || '';
    const themesList = [...new Set(rows.map((r) => r.theme))].sort();

    let tierFilter = 'all';
    let themeFilter = 'all';
    let q = '';

    const counts = {
      all: rows.length,
      t1: rows.filter((r) => r.tierKey === 't1').length,
      t2: rows.filter((r) => r.tierKey === 't2').length,
      t3: rows.filter((r) => r.tierKey === 't3').length,
    };

    function render() {
      const term = q.trim().toLowerCase();
      const filtered = rows.filter((r) => {
        if (tierFilter !== 'all' && r.tierKey !== tierFilter) return false;
        if (themeFilter !== 'all' && r.theme !== themeFilter) return false;
        if (term && !(r.ticker + ' ' + r.theme + ' ' + r.role + ' ' + r.watch).toLowerCase().includes(term)) return false;
        return true;
      });

      const badgeCls = (k) => (k === 't1' ? 'ds-badge-t1' : k === 't2' ? 'ds-badge-t2' : 'ds-badge-t3');

      $('#view').innerHTML = `
        <section class="ds-hero">
          <div class="ds-hero-in">
            <span class="kicker kicker-light">Watchlist Explorer · Updated ${fmt(d.date)}</span>
            <h1 class="hero-h1">${counts.all} tracked tickers across 3 tiers: every name above $40</h1>
            <p class="hero-summary">Separated into Armed setups, Developing focus names, and Macro/Signal gauges so tactical capital only touches liquid contracts at defined levels. SPX is the primary gauge; SPY appears only for its tradable options vehicle.</p>
            <div class="ds-hero-actions">
              <a class="ds-btn-primary" href="#/doc/strategy-playbook">Strategy &amp; Risk Rules →</a>
              <a class="ds-btn-ghost" href="#/doc/themes">Theme Map</a>
            </div>
          </div>
        </section>
        <div class="sub-wrap">
          <div class="ds-kpi-strip">
            <div class="ds-kpi"><span class="ds-kpi-lbl">Total Roster</span><span class="ds-kpi-val">${counts.all}</span><span class="ds-kpi-sub">$40 price floor · 4-week pruning</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">Tier 1 · Armed</span><span class="ds-kpi-val is-good">${counts.t1}</span><span class="ds-kpi-sub">Liquid options near active triggers</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">Tier 2 · Developing</span><span class="ds-kpi-val is-warn">${counts.t2}</span><span class="ds-kpi-sub">Includes Focus Names NVDA &amp; ANT</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">Tier 3 · Macro &amp; Signal</span><span class="ds-kpi-val">${counts.t3}</span><span class="ds-kpi-sub">SPX, QQQ, XLE, SMH + group leaders</span></div>
          </div>

          <div class="ds-focus-strip">
            <div class="ds-focus-card">
              <h3>Focus Name: <a href="#/t/NVDA">NVDA Dossier →</a></h3>
              <p>Closed $134.85 (−1.3% Dec 31), 10th session inside its $133.61–145.93 range box. Tracked daily for chart levels plus January 1 chip export law impacts and product releases.</p>
            </div>
            <div class="ds-focus-card">
              <h3>Focus Name: <a href="#/t/ANT">ANT Dossier →</a></h3>
              <p>Closed $144.70 (−5.7% Dec 31) after Anthropic shifted researchers to security for January. Second lock-up expires January 5 (up to 303M shares).</p>
            </div>
          </div>

          <div class="ds-controls">
            <div class="ds-chips">
              <button class="filter-btn${tierFilter === 'all' ? ' on' : ''}" data-t="all">All (${counts.all})</button>
              <button class="filter-btn${tierFilter === 't1' ? ' on' : ''}" data-t="t1">Tier 1: Armed (${counts.t1})</button>
              <button class="filter-btn${tierFilter === 't2' ? ' on' : ''}" data-t="t2">Tier 2: Developing (${counts.t2})</button>
              <button class="filter-btn${tierFilter === 't3' ? ' on' : ''}" data-t="t3">Tier 3: Macro &amp; Signal (${counts.t3})</button>
            </div>
            <div class="ds-inputs">
              <select class="ds-select" id="wl-theme" aria-label="Filter by theme">
                <option value="all">All themes / drivers</option>
                ${themesList.map((th) => `<option value="${escH(th)}"${themeFilter === th ? ' selected' : ''}>${escH(th)}</option>`).join('')}
              </select>
              <input type="search" class="ds-input" id="wl-search" placeholder="Search ticker or catalyst…" value="${escH(q)}" aria-label="Search watchlist">
            </div>
          </div>

          <article class="doc doc-wide" style="margin-top:8px">
            <div class="tw">
              <table>
                <thead><tr><th>Ticker</th><th>Tier</th><th>Theme / Driver</th><th>Role</th><th>Liquidity &amp; Vehicle</th><th>Key Watch / Invalidation</th></tr></thead>
                <tbody>
                  ${filtered.length ? filtered.map((r) => `<tr>
                    <td><a class="tbl-tk" href="#/t/${escH(r.ticker)}">${escH(r.ticker)}</a></td>
                    <td><span class="ds-badge ${badgeCls(r.tierKey)}">${escH(r.tier)}</span></td>
                    <td>${escH(r.theme)}</td>
                    <td>${escH(r.role)}</td>
                    <td>${escH(r.liquidity)}</td>
                    <td>${escH(r.watch)}</td>
                  </tr>`).join('') : '<tr><td colspan="6" style="text-align:center;color:var(--text-dim)">No tickers match those filters.</td></tr>'}
                </tbody>
              </table>
            </div>
          </article>

          <div class="ds-two-col">
            <div class="ds-panel">
              <h3>Hygiene &amp; Liquidity Rules</h3>
              ${rulesUl}
            </div>
            <div class="ds-panel">
              <h3>Archived 2026 Roster Changes</h3>
              <p style="font-size:.86rem;color:var(--text-dim);margin:0 0 10px">Historical additions and removals are kept collapsed so expired contracts never mix with active setups.</p>
              ${archiveDet}
            </div>
          </div>
        </div>`;

      document.querySelectorAll('.filter-btn[data-t]').forEach((b) => {
        b.onclick = () => { tierFilter = b.dataset.t; render(); };
      });
      const sel = document.getElementById('wl-theme');
      if (sel) sel.onchange = (e) => { themeFilter = e.target.value; render(); };
      const inp = document.getElementById('wl-search');
      if (inp) {
        inp.addEventListener('input', (e) => {
          q = e.target.value;
          const pos = e.target.selectionStart;
          render();
          const next = document.getElementById('wl-search');
          if (next) { next.focus(); next.setSelectionRange(pos, pos); }
        });
      }
    }
    render();
    document.title = 'Watchlist · Market Desk';
    window.scrollTo(0, 0);
  }

  async function fomcTimelinePage() {
    markNav('fed-and-macro');
    $('#view').innerHTML = '<div class="sub-wrap"><p class="busy">Loading FOMC policy timeline…</p></div>';
    const d = await getDoc('fomc-minutes-timeline');
    const dom = new DOMParser().parseFromString(d.html, 'text/html');
    const tables = dom.querySelectorAll('table');
    const meetings = [];
    if (tables[0]) {
      tables[0].querySelectorAll('tbody tr').forEach((tr) => {
        const tds = tr.querySelectorAll('td');
        if (tds.length < 5) return;
        const meetingHTML = tds[0].innerHTML;
        const decision = tds[1].textContent.trim();
        const range = tds[2].textContent.trim();
        const vote = tds[3].textContent.trim();
        const takeawayHTML = tds[4].innerHTML;
        const dl = decision.toLowerCase();
        const act = dl.includes('hike') ? 'hike' : dl.includes('cut') ? 'cut' : 'hold';
        const hasDissent = !/^\d+[–-]0$/i.test(vote.trim());
        meetings.push({ meetingHTML, decision, range, vote, takeawayHTML, act, hasDissent });
      });
    }
    const actsUl = dom.querySelector('#the-regime-shift-in-three-acts')?.nextElementSibling?.outerHTML || '';
    const calTable = tables[1] ? `<div class="tw">${tables[1].outerHTML}</div>` : '';
    const postureTable = tables[2] ? `<div class="tw">${tables[2].outerHTML}</div>` : '';

    let actFilter = 'all';
    const counts = {
      all: meetings.length,
      hike: meetings.filter((m) => m.act === 'hike').length,
      cut: meetings.filter((m) => m.act === 'cut').length,
      hold: meetings.filter((m) => m.act === 'hold').length,
      dissent: meetings.filter((m) => m.hasDissent).length,
    };

    function render() {
      const filtered = meetings.filter((m) => {
        if (actFilter === 'all') return true;
        if (actFilter === 'dissent') return m.hasDissent;
        return m.act === actFilter;
      });
      const badgeFor = (a) => (a === 'hike' ? 'ds-badge-hike' : a === 'cut' ? 'ds-badge-cut' : 'ds-badge-hold');

      $('#view').innerHTML = `
        <section class="ds-hero">
          <div class="ds-hero-in">
            <span class="kicker kicker-light">Federal Reserve Policy Archive · Updated ${fmt(d.date)}</span>
            <h1 class="hero-h1">4.00–4.25% after two 2026 hikes: 2027 dot points to 4.6%</h1>
            <p class="hero-summary">After cutting three times in late 2025, the Fed pivoted back into an active hiking cycle under Chair Kevin Warsh. The December 30 minutes showed almost all officials expecting further firming, with ~85% odds priced for January 26–27.</p>
            <div class="ds-hero-actions">
              <a class="ds-btn-primary" href="#/doc/2026-12-09-fomc-minutes">Read Dec 8–9 Minutes (Released Dec 30) →</a>
              <a class="ds-btn-ghost" href="#/doc/2026-12-09-fomc-statement">Dec 9 Statement &amp; SEP</a>
              <a class="ds-btn-ghost" href="#/doc/federal-reserve">Fed Hub</a>
            </div>
          </div>
        </section>
        <div class="sub-wrap">
          <div class="ds-kpi-strip">
            <div class="ds-kpi"><span class="ds-kpi-lbl">Current Fed Funds</span><span class="ds-kpi-val is-bad">4.00–4.25%</span><span class="ds-kpi-sub">Up +50bp from Dec 2025 trough</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">Last Vote (Dec 9)</span><span class="ds-kpi-val">12–0</span><span class="ds-kpi-sub">Unanimous (Oct was 10–2 hawkish)</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">2027 Median Dot</span><span class="ds-kpi-val is-warn">4.6%</span><span class="ds-kpi-sub">9 see two hikes · 8 see three</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">Next FOMC Meeting</span><span class="ds-kpi-val">Jan 26–27</span><span class="ds-kpi-sub">~85% hike odds · Mar ~62%</span></div>
          </div>

          <section class="ds-svg-card">
            <div class="ds-svg-head">
              <div>
                <h2 class="ds-svg-title">The 2025–2026 policy U-turn: Fed funds midpoint &amp; dissent votes</h2>
                <p class="ds-svg-sub">All 16 FOMC meetings from Jan 2025 through Dec 2026 plus the December SEP 2027 median dot (4.6%). Gold rings mark meetings with formal dissents.</p>
              </div>
            </div>
            <div class="ds-svg-wrap">${buildFedRatePathSVG()}</div>
            <div class="ds-svg-foot">
              <span>Source: Federal Reserve FOMC statements, minutes, and Dec 9, 2026 SEP tables</span>
              <a href="#/doc/fed-macro-fed-tracker">Open Fed Tracker →</a>
            </div>
          </section>

          <div class="ds-panel" style="margin-bottom:24px">
            <h3>The regime shift in three acts</h3>
            ${actsUl}
          </div>

          <div class="ds-controls">
            <div class="ds-chips">
              <button class="filter-btn${actFilter === 'all' ? ' on' : ''}" data-a="all">All Meetings (${counts.all})</button>
              <button class="filter-btn${actFilter === 'hike' ? ' on' : ''}" data-a="hike">Hikes (${counts.hike})</button>
              <button class="filter-btn${actFilter === 'cut' ? ' on' : ''}" data-a="cut">Cuts (${counts.cut})</button>
              <button class="filter-btn${actFilter === 'hold' ? ' on' : ''}" data-a="hold">Holds (${counts.hold})</button>
              <button class="filter-btn${actFilter === 'dissent' ? ' on' : ''}" data-a="dissent">Dissents (${counts.dissent})</button>
            </div>
          </div>

          <article class="doc doc-wide" style="margin-top:8px">
            <div class="tw">
              <table>
                <thead><tr><th>Meeting</th><th>Decision</th><th>Rate range after</th><th>Vote</th><th>Key takeaway</th></tr></thead>
                <tbody>
                  ${filtered.map((m) => `<tr>
                    <td>${m.meetingHTML}</td>
                    <td><span class="ds-badge ${badgeFor(m.act)}">${escH(m.decision)}</span></td>
                    <td class="n">${escH(m.range)}</td>
                    <td>${escH(m.vote)}${m.hasDissent ? ' <span class="ds-badge ds-badge-dissent">Dissent</span>' : ''}</td>
                    <td>${m.takeawayHTML}</td>
                  </tr>`).join('')}
                </tbody>
              </table>
            </div>
            <h3 id="revised-2027-calendar">Revised 2027 FOMC meeting schedule</h3>
            <p>Announced November 12, 2026: eight Tuesday–Wednesday meetings, seven rate decisions, October 26–27 strategy-only (no rate decision), and no December 2027 meeting.</p>
            ${calTable}
            <h3 id="fed-to-desk-posture">Fed regime to desk posture</h3>
            ${postureTable}
          </article>
        </div>`;

      document.querySelectorAll('.filter-btn[data-a]').forEach((b) => {
        b.onclick = () => { actFilter = b.dataset.a; render(); };
      });
    }
    render();
    document.title = 'FOMC Minutes Timeline · Market Desk';
    window.scrollTo(0, 0);
  }

  function libraryPage() {
    markNav('library');
    let h = `<div class="sub-wrap">
      <p class="crumb"><a href="#/">Overview</a> / Research Library</p>
      <h1 class="page-h1">Research Library</h1>
      <p class="lead">All ${IDX.items.length} published notes organized by desk category.</p>`;
    for (const [g, secs] of IDX.groups) {
      const present = secs.filter((s) => bySection(s).length);
      if (!present.length) continue;
      h += `<p class="grp-label">${escH(g)}</p><div class="tiles">` + present.map((s) => {
        const it = bySection(s);
        const d = it.find((x) => x.date);
        return `<a class="tile" href="#/s/${sectionSlug(s)}"><span class="n">${escH(s)}</span><span class="c">${it.length} note${it.length > 1 ? 's' : ''}${d ? ' · latest ' + fmt(d.date) : ''}</span></a>`;
      }).join('') + '</div>';
    }
    h += '</div>';
    $('#view').innerHTML = h;
    document.title = 'Research Library · Market Desk';
    window.scrollTo(0, 0);
  }

  function section(slugv) {
    const s = IDX.groups.flatMap((g) => g[1]).find((x) => sectionSlug(x) === slugv);
    if (!s) return notFound();
    markNav(slugv);
    const items = bySection(s);
    $('#view').innerHTML = `<div class="sub-wrap">
      <p class="crumb"><a href="#/">Overview</a> / <a href="#/library">Library</a> / ${escH(s)}</p>
      <h1 class="page-h1">${escH(s)}</h1>
      <p class="lead">${items.length} note${items.length > 1 ? 's' : ''}.</p>
      <div class="list" style="margin-top:22px">${items.map((x) => rowHTML(x, false)).join('')}</div>
    </div>`;
    document.title = s + ' · Market Desk';
    window.scrollTo(0, 0);
  }

  function staleNote(meta) {
    const reportSecs = ['Pre-Market', 'Daily Reports', 'Week Ahead', 'Weekly Reports'];
    if (!meta.date || reportSecs.includes(meta.section) || meta.section === 'Earnings') return '';
    const days = Math.floor((Date.now() - new Date(meta.date + 'T12:00:00').getTime()) / 864e5);
    if (days < 7) return '';
    const latest = IDX.items.filter((x) => reportSecs.includes(x.section) && x.date).sort((a, b) => b.date.localeCompare(a.date))[0];
    return `<div class="stale"><strong>Snapshot from ${fmt(meta.date)}.</strong> Prices and calendars in this note are from that date.${latest ? ` <a href="#/doc/${latest.id}">Latest report: ${escH(latest.title)} →</a>` : ''}</div>`;
  }

  function enhanceTables() {
    const knownSet = new Set([...TICKERS, 'SPX', 'VRT', 'CRDO', 'INTC', 'HOOD', 'SHOP', 'ANT', 'JPM', 'BAC', 'XLF', 'USO', 'AVGO', 'META', 'MSFT', 'WMT', 'TSM', 'UAL', 'CVX', 'CRWV']);
    document.querySelectorAll('.doc table').forEach((tbl) => {
      if (tbl.dataset.enhanced === '1') return;
      tbl.dataset.enhanced = '1';
      tbl.querySelectorAll('tbody tr').forEach((tr) => {
        const tds = tr.querySelectorAll('td');
        tds.forEach((td, idx) => {
          const txt = td.textContent.trim();
          // Semantic color tinting on directional percentage / signed change cells
          if (/^\+\d[\d.,]*%$/.test(txt) || /^\+\$[\d.,]+$/.test(txt)) {
            td.classList.add('val-pos', 'n');
          } else if (/^[-−]\d[\d.,]*%$/.test(txt) || /^[-−]\$[\d.,]+$/.test(txt)) {
            td.classList.add('val-neg', 'n');
          } else if (/^\$?[\d,]+(?:\.\d+)?%?$/.test(txt)) {
            td.classList.add('n');
          }
          // Make standalone tracked tickers in the first column 1-click links to their Dossier page
          if (idx === 0 && !td.querySelector('a') && /^[A-Z]{2,5}$/.test(txt) && knownSet.has(txt)) {
            const target = txt === 'SPY' ? 'SPX' : txt;
            td.innerHTML = `<a class="tbl-tk" href="#/t/${target}">${escH(target)}</a>`;
          }
        });
      });
    });
  }

  async function doc(id) {
    const meta = IDX.items.find((x) => x.id === id);
    if (!meta) return notFound();
    markNav(sectionSlug(meta.section));
    $('#view').innerHTML = '<div class="sub-wrap"><p class="busy">Opening note…</p></div>';
    const d = await getDoc(id);
    const sib = bySection(meta.section);
    const i = sib.findIndex((x) => x.id === id);
    const newer = sib[i - 1], older = sib[i + 1];

    // Extract tracked tickers mentioned in title or summary for instant 1-click jump from the Executive Strip
    const knownSet = new Set([...TICKERS, 'SPX', 'VRT', 'CRDO', 'INTC', 'HOOD', 'SHOP', 'ANT', 'JPM', 'BAC', 'XLF', 'USO', 'AVGO', 'META', 'MSFT', 'WMT', 'TSM', 'UAL', 'CVX', 'CRWV']);
    const titleTks = [...new Set(((d.title + ' ' + (meta.summary || '')).match(/\b[A-Z]{2,5}\b/g) || []).filter((t) => knownSet.has(t)).map((t) => (t === 'SPY' ? 'SPX' : t)))].slice(0, 6);
    const plainBodyStart = (d.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 260).toLowerCase();
    const execSummary = meta.summary ? cleanSummary(meta.summary, 200) : '';
    const isDup = execSummary && plainBodyStart.includes(execSummary.slice(0, 40).toLowerCase());
    const execStripHTML = !d.styled && ((!isDup && execSummary) || titleTks.length) ? `
      <aside class="doc-exec" aria-label="Tickers and quick actions">
        <span class="doc-exec-lbl">${titleTks.length ? 'Tickers in Focus' : 'Key Takeaway'} · ${escH(meta.section)}</span>
        ${titleTks.length ? `<div class="doc-exec-tickers">${titleTks.map((t) => `<a class="tk-pill" style="background:var(--bg-elev);color:var(--accent2)" href="#/t/${t}">${t} Dossier →</a>`).join('')}</div>` : ''}
        ${!isDup && execSummary ? `<p class="doc-exec-text">${escH(execSummary)}</p>` : ''}
      </aside>` : '';

    $('#view').innerHTML = `<div class="sub-wrap">
      <p class="crumb"><a href="#/">Overview</a> / <a href="#/s/${sectionSlug(meta.section)}">${escH(meta.section)}</a></p>
      ${d.styled ? '' : `<h1 class="page-h1">${escH(cleanTitle(d.title))}</h1>`}
      <div class="doc-meta"${d.styled ? ' hidden' : ''}>
        ${meta.date ? `<span>${fmt(meta.date)}</span>` : ''}
        <span>${Math.max(1, Math.round((meta.words || 230) / 230))} min read</span>
        ${d.page ? `<a href="${escH(d.page)}" target="_blank" rel="noopener">Open styled report →</a>` : ''}
      </div>
      ${d.styled
        ? `<div class="styled-wrap"><iframe class="styled" title="${escH(cleanTitle(d.title))}" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" scrolling="no"></iframe></div><details class="plain"><summary>Plain text &amp; sharp chart version</summary><article class="doc">${d.html}</article></details>`
        : `${staleNote(meta)}${execStripHTML}<article class="doc">${d.html}</article>`}
      ${(older || newer) ? `<nav class="pager" aria-label="More in ${escH(meta.section)}">${older ? `<a href="#/doc/${older.id}"><span>${meta.date ? 'Earlier' : 'Next'}</span>${escH(cleanTitle(older.title))}</a>` : ''}${newer ? `<a class="next" href="#/doc/${newer.id}"><span>${meta.date ? 'Later' : 'Previous'}</span>${escH(cleanTitle(newer.title))}</a>` : ''}</nav>` : ''}
    </div>`;
    if (d.styled) showStyled(d.styled);
    enhanceCharts();
    enhanceTables();
    document.title = cleanTitle(d.title) + ' · Market Desk';
    window.scrollTo(0, 0);
  }

  function showStyled(html) {
    const f = document.querySelector('iframe.styled');
    if (!f) return;
    let ro = null;
    const fit = () => {
      try {
        const d = f.contentDocument;
        if (!d || !d.documentElement) return;
        // Measure true content height accurately even when <details> collapses or expands
        const prev = f.style.height;
        f.style.height = '0px';
        const h = Math.max(d.documentElement.scrollHeight, d.body ? d.body.scrollHeight : 0);
        f.style.height = (h > 100 ? h + 24 : 600) + 'px';
        if (!h && prev) f.style.height = prev;
      } catch {}
    };
    f.addEventListener('load', () => {
      try {
        const d = f.contentDocument;
        if (d) {
          // Wrap wide tables inside iframe so they scroll horizontally cleanly without slicing columns
          d.querySelectorAll('table').forEach((tbl) => {
            if (tbl.parentElement && tbl.parentElement.classList.contains('md-tbl-scroll')) return;
            const wrap = d.createElement('div');
            wrap.className = 'md-tbl-scroll';
            wrap.style.cssText = 'overflow-x:auto;-webkit-overflow-scrolling:touch;width:100%';
            tbl.parentNode.insertBefore(wrap, tbl);
            wrap.appendChild(tbl);
          });
          // Refit height immediately whenever any <details> (like "The full watchlist") opens or closes
          d.addEventListener('toggle', () => { fit(); setTimeout(fit, 60); }, true);
          d.addEventListener('click', () => { setTimeout(fit, 80); }, true);
          if (typeof ResizeObserver === 'function' && d.body) {
            ro = new ResizeObserver(() => fit());
            ro.observe(d.body);
          }
          if (d.fonts && d.fonts.ready) d.fonts.ready.then(fit);
        }
      } catch {}
      fit();
      setTimeout(fit, 350);
      setTimeout(fit, 1200);
    });
    window.addEventListener('resize', fit);
    const extra = '<base target="_blank"><style>html,body{overflow-y:hidden!important;overflow-x:hidden!important;max-width:100%!important}body{margin:0 auto!important;box-sizing:border-box!important}.md-tbl-scroll{overflow-x:auto!important;max-width:100%!important}</style>';
    f.srcdoc = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + extra) : extra + html;
  }

  function enhanceCharts() {
    document.querySelectorAll('figure.chart').forEach((fig) => {
      if (fig.dataset.enhanced === '1') return;
      const svg = fig.querySelector('svg');
      if (!svg) return;
      fig.dataset.enhanced = '1';
      fig.classList.add('chart-clean');

      const tickerSym = (svg.getAttribute('data-ticker') || '').toUpperCase().replace(/^SPY$/, 'SPX');
      const titleEl = svg.querySelector('text.c-ink');
      if (titleEl && Number(titleEl.getAttribute('y') || 99) < 28) titleEl.style.display = 'none';

      // Extract any embedded callout text (e.g. "Dec 31 low 7,217.92 tags the 14-day, closes 7,265.61") for plain-English takeaway
      let noiseCount = 0;
      const calloutLines = [];
      svg.querySelectorAll('line[marker-end]').forEach((el) => { el.classList.add('chart-noise'); noiseCount++; });
      svg.querySelectorAll('rect[rx]').forEach((rect) => {
        const rx = Number(rect.getAttribute('x') || 0);
        const ry = Number(rect.getAttribute('y') || 0);
        const rw = Number(rect.getAttribute('width') || 0);
        const rh = Number(rect.getAttribute('height') || 0);
        if (rw > 60 && rh > 16) {
          rect.classList.add('chart-noise');
          noiseCount++;
          const boxTexts = [];
          svg.querySelectorAll('text').forEach((tx) => {
            const x = Number(tx.getAttribute('x') || 0);
            const y = Number(tx.getAttribute('y') || 0);
            if (x >= rx - 2 && x <= rx + rw + 2 && y >= ry && y <= ry + rh + 4) {
              tx.classList.add('chart-noise');
              boxTexts.push(tx.textContent.trim());
            }
          });
          if (boxTexts.length) calloutLines.push(boxTexts.join(' '));
        }
      });

      // Hide green/shaded cluster zone overlays & their inline text in Clean View so candles breathe
      svg.querySelectorAll('rect[opacity]').forEach((r) => {
        const rw = Number(r.getAttribute('width') || 0);
        if (rw > 200) { r.classList.add('chart-noise'); noiseCount++; }
      });
      svg.querySelectorAll('text').forEach((tx) => {
        const x = Number(tx.getAttribute('x') || 0);
        const y = Number(tx.getAttribute('y') || 0);
        if (x < 60 && y > 30 && y < 380 && /cluster|floor|zone|ceiling/i.test(tx.textContent)) {
          tx.classList.add('chart-noise'); noiseCount++;
        }
      });

      // Hide multicolor moving average polylines & MA legends (14-MA / 30-MA / 50-MA / 200-MA) in Clean View
      svg.querySelectorAll('polyline, path[fill="none"]').forEach((pl) => {
        if (!pl.closest('defs')) { pl.classList.add('chart-ma-soft'); noiseCount++; }
      });
      svg.querySelectorAll('text').forEach((tx) => {
        if (/\b\d{1,3}-(?:day|MA)\b/i.test(tx.textContent) || /14\/30\/50\/200/.test(tx.textContent)) {
          tx.classList.add('chart-ma-soft');
          noiseCount++;
        }
      });

      // Collect horizontal price level lines & right-edge labels, harmonize colors to First Light (navy / gold / green / red)
      const levelPairs = [];
      const hLines = [...svg.querySelectorAll('line')].filter((ln) => {
        if (ln.classList.contains('c-grid') || ln.classList.contains('c-up') || ln.classList.contains('c-dn') || ln.classList.contains('chart-noise')) return false;
        const x1 = Number(ln.getAttribute('x1') || 0);
        const x2 = Number(ln.getAttribute('x2') || 0);
        return (x2 - x1) > 350;
      });
      const rTexts = [...svg.querySelectorAll('text')].filter((tx) => Number(tx.getAttribute('x') || 0) > 580 && tx.querySelector('tspan'));

      rTexts.forEach((tx) => {
        const ty = Number(tx.getAttribute('y') || 0);
        const price = tx.querySelector('tspan').textContent.trim();
        const label = tx.textContent.replace(price, '').trim();
        // Match closest horizontal line by Y
        let bestLine = null, bestDist = 24;
        hLines.forEach((ln) => {
          const d = Math.abs(Number(ln.getAttribute('y1') || 0) - (ty - 4));
          if (d < bestDist) { bestDist = d; bestLine = ln; }
        });
        // Harmonize non-semantic colors (cyan/grey) into Navy (#1A2535) or Dawn Gold (#9A7418)
        let col = (tx.getAttribute('fill') || '#1A2535').toUpperCase();
        if (col === '#1B8FA8' || col === '#6B6152' || col === '#20242C') col = '#1A2535';
        if (col === '#B8912F') col = '#9A7418';
        tx.setAttribute('fill', col);
        if (bestLine) bestLine.setAttribute('stroke', col);
        levelPairs.push({ tx, line: bestLine, y: ty, price, label, col });
      });

      // In Clean View, keep at most 4 well-spaced levels (>=38px apart vertically) — prioritize top resistance, bottom support, and 2 key pivots
      levelPairs.sort((a, b) => a.y - b.y);
      const kept = [];
      if (levelPairs.length > 4) {
        const candidates = [levelPairs[0], levelPairs[levelPairs.length - 1], ...levelPairs.slice(1, -1)];
        for (const lv of candidates) {
          if (kept.length >= 4) break;
          if (kept.every((k) => Math.abs(k.y - lv.y) >= 34)) kept.push(lv);
        }
        levelPairs.forEach((lv) => {
          if (!kept.includes(lv)) {
            lv.tx.classList.add('chart-lvl-secondary');
            if (lv.line) lv.line.classList.add('chart-lvl-secondary');
            noiseCount++;
          }
        });
      }

      // Highlight latest price with a dawn-gold reference line & crisp right-edge pill inside the SVG
      const lastCloseText = calloutLines.find((s) => /closes?\s+[\d,]+/i.test(s)) || '';
      const closeMatch = lastCloseText.match(/closes?\s+\$?([\d,]+(?:\.\d+)?)/i);
      const latestCloseStr = closeMatch ? '$' + closeMatch[1] : '';

      const candleRects = [...svg.querySelectorAll('rect.c-up, rect.c-dn')];
      const lastCandle = candleRects[candleRects.length - 1];
      if (lastCandle && latestCloseStr) {
        const cy = Number(lastCandle.getAttribute('y') || 0) + Number(lastCandle.getAttribute('height') || 0) / 2;
        const cx = Number(lastCandle.getAttribute('x') || 0) + Number(lastCandle.getAttribute('width') || 0) / 2;
        const NS = 'http://www.w3.org/2000/svg';
        const g = document.createElementNS(NS, 'g');
        g.setAttribute('class', 'chart-latest-callout');
        const ln = document.createElementNS(NS, 'line');
        ln.setAttribute('x1', String(cx.toFixed(1)));
        ln.setAttribute('x2', '610');
        ln.setAttribute('y1', String(cy.toFixed(1)));
        ln.setAttribute('y2', String(cy.toFixed(1)));
        ln.setAttribute('stroke', '#C9A84C');
        ln.setAttribute('stroke-width', '1.6');
        const dot = document.createElementNS(NS, 'circle');
        dot.setAttribute('cx', String(cx.toFixed(1)));
        dot.setAttribute('cy', String(cy.toFixed(1)));
        dot.setAttribute('r', '4');
        dot.setAttribute('fill', '#C9A84C');
        dot.setAttribute('stroke', '#141D29');
        dot.setAttribute('stroke-width', '1.2');
        const pill = document.createElementNS(NS, 'rect');
        pill.setAttribute('x', '614');
        pill.setAttribute('y', String((cy - 10).toFixed(1)));
        pill.setAttribute('width', '96');
        pill.setAttribute('height', '20');
        pill.setAttribute('rx', '4');
        pill.setAttribute('fill', '#141D29');
        const lbl = document.createElementNS(NS, 'text');
        lbl.setAttribute('x', '662');
        lbl.setAttribute('y', String((cy + 4).toFixed(1)));
        lbl.setAttribute('text-anchor', 'middle');
        lbl.setAttribute('font-size', '11');
        lbl.setAttribute('font-weight', '700');
        lbl.setAttribute('fill', '#C9A84C');
        lbl.textContent = latestCloseStr + ' close';
        g.appendChild(ln); g.appendChild(dot); g.appendChild(pill); g.appendChild(lbl);
        svg.appendChild(g);
      }

      // Synthesize a clean, self-contained plain-English takeaway headline (never truncated or MA-dependent)
      let takeaway = '';
      if (latestCloseStr && levelPairs.length >= 2) {
        const topLv = levelPairs[0], botLv = levelPairs[levelPairs.length - 1];
        takeaway = `${tickerSym || 'Price'} closed at ${latestCloseStr}, holding between ${botLv.price} support and ${topLv.price} resistance.`;
      } else if (levelPairs.length >= 2) {
        const topLv = levelPairs[0], botLv = levelPairs[levelPairs.length - 1];
        takeaway = `${tickerSym || 'Price'} trading between ${botLv.price} support and ${topLv.price} resistance.`;
      } else {
        takeaway = `${tickerSym || 'Price'} daily price action and key desk levels.`;
      }

      const plot = document.createElement('div');
      plot.className = 'chart-plot';
      svg.parentNode.insertBefore(plot, svg);
      plot.appendChild(svg);

      const hd = document.createElement('div');
      hd.className = 'chart-hd';
      hd.innerHTML = `<div class="chart-hd-left">
          <div class="chart-hd-top">
            ${tickerSym ? `<span class="chart-tk-badge">${escH(tickerSym)}</span>` : ''}
            <span class="chart-sub">Daily Price Action${latestCloseStr ? ' · Latest Close ' + escH(latestCloseStr) : ''}</span>
          </div>
          <h4 class="chart-takeaway">${escH(takeaway)}</h4>
        </div>
        ${noiseCount > 0 ? `<div class="chart-controls" role="group" aria-label="Chart detail">
          <button type="button" class="chart-btn on" data-mode="clean">Clean View</button>
          <button type="button" class="chart-btn" data-mode="full">Full Annotations</button>
        </div>` : ''}`;
      fig.insertBefore(hd, plot);

      if (noiseCount > 0) {
        hd.querySelectorAll('.chart-btn').forEach((btn) => {
          btn.onclick = () => {
            const isClean = btn.dataset.mode === 'clean';
            fig.classList.toggle('chart-clean', isClean);
            hd.querySelectorAll('.chart-btn').forEach((b) => b.classList.toggle('on', b === btn));
          };
        });
      }

      const mobileLevels = kept.length ? kept : levelPairs.slice(0, 4);
      if (mobileLevels.length) {
        const bar = document.createElement('div');
        bar.className = 'chart-levels-bar';
        bar.innerHTML = (latestCloseStr ? `<span class="chart-lvl-item"><span class="chart-lvl-dot" style="background:#C9A84C"></span><strong>${escH(latestCloseStr)}</strong> Close</span>` : '') +
          mobileLevels.map((lv) =>
            `<span class="chart-lvl-item"><span class="chart-lvl-dot" style="background:${escH(lv.col)}"></span><strong>${escH(lv.price)}</strong> ${escH(lv.label)}</span>`
          ).join('');
        fig.appendChild(bar);
      }
    });
  }

  function chartsToLatest() {
    enhanceCharts();
  }

  let allLoaded = null;
  const TICKERS = ['SPY', 'QQQ', 'DAL', 'PLTR', 'BA', 'RCL', 'HLT', 'XOM', 'V', 'AMZN', 'BE', 'DELL', 'SMH', 'NVDA', 'NOW', 'AAPL', 'TSLA', 'MU', 'AMD', 'ABNB', 'GOOGL', 'LMT', 'KO', 'SMCI', 'DRAM', 'SPCX', 'ET', 'OSCR', 'IWM', 'XLE', 'TLT', 'OXY', 'CCL', 'RTX', 'ORCL'];
  function loadAll() {
    if (!allLoaded) allLoaded = Promise.all(IDX.items.map((x) => getDoc(x.id).then((d) => [x, new DOMParser().parseFromString(d.html, 'text/html').body.textContent.replace(/\s+/g, ' '), d])));
    return allLoaded;
  }

  function extractTickerSnapshot(sym, all) {
    const parse = (html) => new DOMParser().parseFromString(html, 'text/html').body;
    const snap = { price: '', day: '', wk: '', mo: '', ytd: '', trend: '', rsi: '', supp: '', res: '', ma14: '', ma30: '', ma50: '', ma200: '', atr: '', asOf: '', sourceId: '' };
    const normMoney = (v) => {
      if (!v || v === '—' || v === '-') return '';
      const c = v.trim();
      return /^\d/.test(c) ? '$' + c : c;
    };
    const normPct = (v) => (v || '').trim().replace(/^-/, '−');

    // 1) Grab Close, Day, Wk, Mo, YTD, Trend, RSI, Supp, Res from newest Daily Debrief or Weekly Coaching
    const quoteDocs = all
      .filter(([x]) => (x.section === 'Daily Reports' || x.section === 'Weekly Reports' || x.section === 'Watchlist & Levels') && x.date)
      .sort((a, b) => b[0].date.localeCompare(a[0].date));

    for (const [x, , d] of quoteDocs.slice(0, 12)) {
      if (snap.price && snap.day && snap.ytd) break;
      const b = parse(d.html);
      for (const tbl of b.querySelectorAll('table')) {
        const ths = [...tbl.querySelectorAll('thead th')].map((th) => th.textContent.trim().toLowerCase());
        const iTk = ths.findIndex((h) => h === 'ticker' || h === 'name');
        const iClose = ths.indexOf('close');
        const iDay = ths.indexOf('day');
        const iWk = ths.indexOf('wk');
        const iMo = ths.indexOf('mo');
        const iYtd = ths.indexOf('ytd');
        if (iTk === -1 || iClose === -1 || iDay === -1 || iYtd === -1) continue;
        for (const tr of tbl.querySelectorAll('tbody tr')) {
          const tds = [...tr.querySelectorAll('td')].map((td) => td.textContent.replace(/\s+/g, ' ').trim());
          if ((tds[iTk] || '').toUpperCase() !== sym) continue;
          const rawClose = tds[iClose] || '';
          // Prefer exact cents ($134.85) over rounded integer (135)
          if (!snap.price || (!snap.price.includes('.') && rawClose.includes('.'))) snap.price = normMoney(rawClose);
          if (!snap.day) snap.day = normPct(tds[iDay]);
          if (!snap.wk && iWk > -1) snap.wk = normPct(tds[iWk]);
          if (!snap.mo && iMo > -1) snap.mo = normPct(tds[iMo]);
          if (!snap.ytd) snap.ytd = normPct(tds[iYtd]);
          const iTr = ths.indexOf('trend');
          const iRsi = ths.indexOf('rsi');
          const iSup = ths.indexOf('supp');
          const iRes = ths.indexOf('res');
          if (!snap.trend && iTr > -1) snap.trend = tds[iTr] || '';
          if (!snap.rsi && iRsi > -1) snap.rsi = tds[iRsi] || '';
          if (!snap.supp && iSup > -1) snap.supp = normMoney(tds[iSup]);
          if (!snap.res && iRes > -1) snap.res = normMoney(tds[iRes]);
          if (!snap.asOf) { snap.asOf = x.date; snap.sourceId = x.id; }
          break;
        }
      }
    }

    // 2) Grab exact Close + 14/30/50/200 MAs + ATR from newest Levels doc
    const levelDocs = all
      .filter(([x]) => x.section === 'Watchlist & Levels' && /levels/i.test(x.id) && x.date)
      .sort((a, b) => b[0].date.localeCompare(a[0].date));
    for (const [x, , d] of levelDocs.slice(0, 4)) {
      if (snap.ma14 && snap.ma200) break;
      const b = parse(d.html);
      for (const tbl of b.querySelectorAll('table')) {
        const ths = [...tbl.querySelectorAll('thead th')].map((th) => th.textContent.trim().toLowerCase());
        const iTk = ths.findIndex((h) => h === 'name' || h === 'ticker');
        const i14 = ths.indexOf('14');
        const i30 = ths.indexOf('30');
        const i50 = ths.indexOf('50');
        const i200 = ths.indexOf('200');
        const iAtr = ths.indexOf('atr');
        const iClose = ths.indexOf('close');
        const iTr = ths.indexOf('trend');
        if (iTk === -1 || i14 === -1 || i200 === -1) continue;
        for (const tr of tbl.querySelectorAll('tbody tr')) {
          const tds = [...tr.querySelectorAll('td')].map((td) => td.textContent.replace(/\s+/g, ' ').trim());
          if ((tds[iTk] || '').toUpperCase() !== sym) continue;
          if (iClose > -1 && tds[iClose] && (!snap.price || !snap.price.includes('.'))) snap.price = normMoney(tds[iClose]);
          snap.ma14 = normMoney(tds[i14]);
          if (i30 > -1) snap.ma30 = normMoney(tds[i30]);
          if (i50 > -1) snap.ma50 = normMoney(tds[i50]);
          snap.ma200 = normMoney(tds[i200]);
          if (iAtr > -1) snap.atr = normMoney(tds[iAtr]);
          if (!snap.trend && iTr > -1) snap.trend = tds[iTr] || '';
          if (!snap.asOf) { snap.asOf = x.date; snap.sourceId = x.id; }
          break;
        }
      }
    }
    return snap;
  }

  function extractCompanyAnalysis(sym, all, earn) {
    const parse = (html) => new DOMParser().parseFromString(html, 'text/html').body;
    const reports = all
      .filter(([x]) => (x.section === 'Daily Reports' || x.section === 'Weekly Reports') && x.date)
      .sort((a, b) => b[0].date.localeCompare(a[0].date));

    let latestBrief = null;
    let companyWatch = null;

    for (const [x, , d] of reports.slice(0, 20)) {
      if (latestBrief && companyWatch) break;
      const b = parse(d.html);
      for (const h4 of b.querySelectorAll('h4')) {
        const txt = h4.textContent.replace(/\s+/g, ' ').trim();
        // Dedicated ticker card heading: "NVDA $134.85 (−1.3%) · ..."
        if (!latestBrief && new RegExp('^' + sym + '\\s+\\$', 'i').test(txt)) {
          let n = h4.nextElementSibling, htmlBuf = '';
          while (n && !/^H[1-4]$/.test(n.tagName)) {
            if (n.tagName !== 'FIGURE' && n.tagName !== 'SVG') htmlBuf += n.outerHTML;
            n = n.nextElementSibling;
          }
          if (htmlBuf.trim()) {
            latestBrief = { date: x.date, docId: x.id, docTitle: cleanTitle(x.title), heading: txt.replace(new RegExp('\\s*' + sym + '$'), '').trim(), html: htmlBuf };
          }
        }
        // Company watch block: "NVDA and ANT: company watch"
        if (!companyWatch && /company watch/i.test(txt) && new RegExp('\\b' + sym + '\\b', 'i').test(txt)) {
          let n = h4.nextElementSibling, htmlBuf = '', capturing = false;
          while (n && !/^H[1-4]$/.test(n.tagName)) {
            if (n.tagName === 'P' && n.querySelector('strong') && n.textContent.trim().length <= 12) {
              capturing = n.textContent.trim().toUpperCase() === sym;
            } else if (capturing) {
              htmlBuf += n.outerHTML;
            }
            n = n.nextElementSibling;
          }
          if (htmlBuf.trim()) {
            companyWatch = { date: x.date, docId: x.id, html: htmlBuf };
          }
        }
      }
    }

    let latestEarnings = null;
    if (earn && earn.length) {
      const [ex, , ed] = earn[0];
      const eb = parse(ed.html);
      eb.querySelectorAll('style, svg, figure').forEach((el) => el.remove());
      const leadP = [...eb.querySelectorAll('p')].find((p) => p.textContent.trim().length > 40 && !/research,\s*not investment advice/i.test(p.textContent));
      const shortH = [...eb.querySelectorAll('h2, h3')].find((h) => /short version|summary|takeaway|key numbers/i.test(h.textContent));
      let shortHtml = '';
      if (shortH) {
        let n = shortH.nextElementSibling;
        while (n && !/^H[1-3]$/.test(n.tagName)) {
          if (n.tagName === 'UL' || n.tagName === 'P') { shortHtml += n.outerHTML; if (n.tagName === 'UL') break; }
          n = n.nextElementSibling;
        }
      } else {
        const firstUl = eb.querySelector('ul');
        if (firstUl) shortHtml = firstUl.outerHTML;
      }
      if (leadP || shortHtml) {
        latestEarnings = {
          date: ex.date,
          docId: ex.id,
          title: cleanTitle(ex.title),
          html: (leadP ? `<p><strong>${escH(leadP.textContent.trim())}</strong></p>` : '') + shortHtml
        };
      }
    }
    return { latestBrief, companyWatch, latestEarnings };
  }

  function extractOptionContracts(sym, all) {
    const parse = (html) => new DOMParser().parseFromString(html, 'text/html').body;
    const reports = all
      .filter(([x]) => (x.section === 'Daily Reports' || x.section === 'Weekly Reports') && x.date)
      .sort((a, b) => b[0].date.localeCompare(a[0].date));
    const seen = new Set();
    const contracts = [];
    const reContract = new RegExp('\\b' + sym + '\\s+((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\\s+\\d{1,2}\\s+\\$[\\d.]+\\s+(?:call|put|[CP]))\\b', 'i');

    for (const [x, , d] of reports.slice(0, 35)) {
      if (contracts.length >= 4) break;
      const b = parse(d.html);
      for (const h4 of b.querySelectorAll('h4')) {
        const txt = h4.textContent.replace(/\s+/g, ' ').trim();
        const m = txt.match(reContract);
        if (!m) continue;
        const contractName = m[1].replace(/\s+/g, ' ').trim();
        const key = contractName.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        let n = h4.nextElementSibling, htmlBuf = '';
        while (n && !/^H[1-4]$/.test(n.tagName)) {
          if (n.tagName !== 'FIGURE' && n.tagName !== 'SVG') htmlBuf += n.outerHTML;
          n = n.nextElementSibling;
        }
        const statusClean = txt.replace(/^\d+\.\s*/, '').replace(new RegExp('^' + sym + '\\s+' + sym + '\\s+', 'i'), sym + ' ');
        contracts.push({
          contract: `${sym} ${contractName}`,
          heading: statusClean,
          date: x.date,
          docId: x.id,
          docTitle: cleanTitle(x.title),
          html: htmlBuf
        });
        if (contracts.length >= 4) break;
      }
    }
    return contracts;
  }

  async function ticker(sym) {
    sym = sym.toUpperCase().replace(/[^A-Z.]/g, '');
    markNav('');
    $('#view').innerHTML = `<div class="sub-wrap"><p class="crumb"><a href="#/">Overview</a> / Companies</p><h1 class="page-h1">${escH(sym)}</h1><p class="busy">Gathering price data, analysis, and option contracts for ${escH(sym)}…</p></div>`;
    const all = await loadAll();
    const re = new RegExp('(^|[^A-Za-z0-9$])' + sym.replace('.', '\\.') + '(?![A-Za-z0-9])');
    const parse = (html) => new DOMParser().parseFromString(html, 'text/html').body;

    const snap = extractTickerSnapshot(sym, all);
    const earn = all.filter(([x]) => x.section === 'Earnings' && new RegExp('^' + sym + '\\b').test(x.title)).sort((a, b) => (b[0].date || '').localeCompare(a[0].date || ''));
    const analysis = extractCompanyAnalysis(sym, all, earn);
    const contracts = extractOptionContracts(sym, all);

    let levels = '', chart = '';
    for (const [x, , d] of all.filter(([x]) => x.section === 'Fib Library')) {
      const b = parse(d.html);
      for (const hd of b.querySelectorAll('h3,h4')) {
        if (!new RegExp('^' + sym + '\\b').test(hd.textContent.trim())) continue;
        let n = hd.nextElementSibling, buf = '';
        while (n && !/^H[1-4]$/.test(n.tagName)) { buf += n.outerHTML; n = n.nextElementSibling; }
        levels += `<h3>${escH(hd.textContent)}</h3>${buf}`;
      }
    }

    const earnHtml = earn.length ? `<h2 class="sec-h2" style="margin-top:34px">All Earnings Breakdowns</h2><div class="list" style="margin-top:12px">${earn.map(([x]) => rowHTML(x, false)).join('')}</div>` : '';
    const dated = all.filter(([x]) => x.date).sort((a, b) => b[0].date.localeCompare(a[0].date));
    for (const [x, , d] of dated) {
      const m = d.html.match(new RegExp('<figure class="chart"><svg[^>]*data-ticker="' + sym + '"[\\s\\S]*?</svg></figure>'));
      if (m) { chart = `${m[0]}<p class="lead" style="font-size:.86rem">Chart from <a href="#/doc/${x.id}">${escH(cleanTitle(x.title))}</a></p>`; break; }
    }
    const hits = all.filter(([x, text]) => x.section !== 'Scorecard' && (re.test(x.title) || re.test(text))).sort((a, b) => (b[0].date || '').localeCompare(a[0].date || ''));
    const cleanProseSnip = (x, d) => {
      if (x.summary && !/\$[\d.]+\s*close/i.test(x.summary)) return escH(cleanSummary(x.summary, 165));
      const b = parse(d.html);
      b.querySelectorAll('table, svg, figure, pre').forEach((el) => el.remove());
      const ps = [...b.querySelectorAll('p, li')].map((el) => el.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t.length > 30 && re.test(t));
      return ps.length ? escH(cleanSummary(ps[0], 165)) : '';
    };
    const thData = await loadThemes();
    const matchedThemes = (thData.themes || []).filter((th) => th.tickers.includes(sym));
    const latestDateStr = snap.asOf ? fmt(snap.asOf) : (hits[0]?.[0]?.date ? fmt(hits[0][0].date) : '');

    const pctClass = (v) => !v ? '' : v.startsWith('+') ? 'is-good' : (v.startsWith('−') || v.startsWith('-')) ? 'is-bad' : '';
    const pillClass = (v) => !v ? 'is-flat' : v.startsWith('+') ? 'is-up' : (v.startsWith('−') || v.startsWith('-')) ? 'is-dn' : 'is-flat';
    const priceNum = parseFloat((snap.price || '').replace(/[^0-9.]/g, ''));
    const maCls = (maStr) => {
      const m = parseFloat((maStr || '').replace(/[^0-9.]/g, ''));
      if (!Number.isFinite(priceNum) || !Number.isFinite(m)) return '';
      return priceNum >= m ? 'is-up' : 'is-dn';
    };

    const perfKpiHtml = (snap.price || snap.day || snap.wk || snap.mo || snap.ytd) ? `
      <div class="ds-kpi-strip" style="margin-top:0">
        <div class="ds-kpi"><span class="ds-kpi-lbl">Daily Change</span><span class="ds-kpi-val ${pctClass(snap.day)}">${escH(snap.day || '—')}</span><span class="ds-kpi-sub">Close ${escH(snap.price || '—')}${snap.asOf ? ' · ' + fmt(snap.asOf) : ''}</span></div>
        <div class="ds-kpi"><span class="ds-kpi-lbl">Weekly Change</span><span class="ds-kpi-val ${pctClass(snap.wk)}">${escH(snap.wk || '—')}</span><span class="ds-kpi-sub">5-session move</span></div>
        <div class="ds-kpi"><span class="ds-kpi-lbl">Monthly Change</span><span class="ds-kpi-val ${pctClass(snap.mo)}">${escH(snap.mo || '—')}</span><span class="ds-kpi-sub">1-month move</span></div>
        <div class="ds-kpi"><span class="ds-kpi-lbl">YTD Change</span><span class="ds-kpi-val ${pctClass(snap.ytd)}">${escH(snap.ytd || '—')}</span><span class="ds-kpi-sub">2026 full-year return</span></div>
      </div>` : '';

    const maItems = [
      snap.trend && `<span class="tk-ma-item"><span class="tk-ma-lbl">Trend</span><span class="tk-ma-val">${escH(snap.trend)}</span></span>`,
      snap.rsi && `<span class="tk-ma-item"><span class="tk-ma-lbl">RSI(14)</span><span class="tk-ma-val">${escH(snap.rsi)}</span></span>`,
      snap.ma14 && `<span class="tk-ma-item"><span class="tk-ma-lbl">14-day</span><span class="tk-ma-val ${maCls(snap.ma14)}">${escH(snap.ma14)}</span></span>`,
      snap.ma30 && `<span class="tk-ma-item"><span class="tk-ma-lbl">30-day</span><span class="tk-ma-val ${maCls(snap.ma30)}">${escH(snap.ma30)}</span></span>`,
      snap.ma50 && `<span class="tk-ma-item"><span class="tk-ma-lbl">50-day</span><span class="tk-ma-val ${maCls(snap.ma50)}">${escH(snap.ma50)}</span></span>`,
      snap.ma200 && `<span class="tk-ma-item"><span class="tk-ma-lbl">200-day</span><span class="tk-ma-val ${maCls(snap.ma200)}">${escH(snap.ma200)}</span></span>`,
      snap.atr && `<span class="tk-ma-item"><span class="tk-ma-lbl">ATR</span><span class="tk-ma-val">${escH(snap.atr)}</span></span>`,
      snap.supp && `<span class="tk-ma-item"><span class="tk-ma-lbl">Support</span><span class="tk-ma-val">${escH(snap.supp)}</span></span>`,
      snap.res && `<span class="tk-ma-item"><span class="tk-ma-lbl">Resistance</span><span class="tk-ma-val">${escH(snap.res)}</span></span>`,
    ].filter(Boolean);
    const maStripHtml = maItems.length ? `<div class="tk-ma-strip" aria-label="Technical levels and moving averages">${maItems.join('')}</div>` : '';

    const analysisCards = [];
    if (analysis.latestBrief || analysis.companyWatch) {
      const briefDate = analysis.latestBrief?.date || analysis.companyWatch?.date;
      const briefDocId = analysis.latestBrief?.docId || analysis.companyWatch?.docId;
      analysisCards.push(`<article class="tk-analysis-card">
        <div class="tk-analysis-hd">
          <h3 class="tk-analysis-title">Latest Market &amp; Technical Analysis</h3>
          <span class="tk-contract-meta">${fmt(briefDate)}</span>
        </div>
        <div class="tk-analysis-body">
          ${analysis.latestBrief ? analysis.latestBrief.html : ''}
          ${analysis.companyWatch ? `<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border)"><strong>Company Watch (${fmt(analysis.companyWatch.date)}):</strong>${analysis.companyWatch.html}</div>` : ''}
        </div>
        <div class="tk-analysis-foot">
          <span>Source: Daily Market Debrief</span>
          <a href="#/doc/${briefDocId}">Read full session report →</a>
        </div>
      </article>`);
    }
    if (analysis.latestEarnings) {
      analysisCards.push(`<article class="tk-analysis-card is-earnings">
        <div class="tk-analysis-hd">
          <h3 class="tk-analysis-title">${escH(analysis.latestEarnings.title)}</h3>
          <span class="tk-contract-meta">${fmt(analysis.latestEarnings.date)}</span>
        </div>
        <div class="tk-analysis-body">${analysis.latestEarnings.html}</div>
        <div class="tk-analysis-foot">
          <span>Fundamental &amp; Earnings Breakdown</span>
          <a href="#/doc/${analysis.latestEarnings.docId}">Read full earnings report →</a>
        </div>
      </article>`);
    }
    const analysisSectionHtml = analysisCards.length ? `
      <div class="sec-head" style="margin-top:8px;margin-bottom:8px">
        <div>
          <span class="kicker">Up-to-Date Analysis</span>
          <h2 class="sec-h2">${escH(sym)} Research Summary</h2>
        </div>
      </div>
      <div class="tk-analysis-grid${analysisCards.length === 1 ? ' is-single' : ''}">
        ${analysisCards.join('')}
      </div>` : '';

    const contractsSectionHtml = `
      <div class="sec-head" style="margin-top:28px;margin-bottom:8px">
        <div>
          <span class="kicker">Options Research</span>
          <h2 class="sec-h2">${escH(sym)} Option Contracts &amp; Structure</h2>
        </div>
        <a class="sec-link" href="#/doc/options-playbook">Options Playbook →</a>
      </div>
      ${contracts.length ? `<div class="tk-contract-grid${contracts.length === 1 ? ' is-single' : ''}">
        ${contracts.map((c) => `
          <article class="tk-contract-card">
            <div class="tk-contract-hd">
              <h3 class="tk-contract-name">${escH(c.contract)}</h3>
              <span class="tk-contract-meta">${fmt(c.date)}</span>
            </div>
            <div class="tk-contract-body">${c.html || `<p>${escH(c.heading)}</p>`}</div>
            <div class="tk-analysis-foot" style="margin-top:12px">
              <span>${escH(c.docTitle)}</span>
              <a href="#/doc/${c.docId}">Open report →</a>
            </div>
          </article>`).join('')}
      </div>` : `<div class="tk-analysis-card" style="margin:12px 0 24px">
        <div class="tk-analysis-body"><p>No active ${escH(sym)} option contract is currently on deck in the latest session reports. Check the <a href="#/doc/options-playbook">Options Playbook</a> or <a href="#/doc/options-cheap-liquid-options">Cheap &amp; Liquid Options screen</a> for liquidity and contract-selection standards.</p></div>
      </div>`}`;

    const themeContextHtml = matchedThemes.length ? `
      <div class="sec-head" style="margin-top:34px;margin-bottom:14px">
        <div>
          <span class="kicker">Theme Context</span>
          <h2 class="sec-h2">Where ${escH(sym)} Fits in Our Research</h2>
        </div>
        <a class="sec-link" href="#/themes">All Investment Themes →</a>
      </div>
      <div class="themes-grid themes-grid-detailed">
        ${matchedThemes.map((th) => themeCardHTML(th, true, true)).join('')}
      </div>` : '';

    $('#view').innerHTML = `
      <section class="dossier-band">
        <div class="md-container">
          <div class="dossier-grid">
            <div>
              <span class="kicker kicker-light">Company Research · Market Desk${latestDateStr ? ' · As of ' + escH(latestDateStr) : ''}</span>
              <div class="dossier-title-row">
                <h1 class="hero-h1" style="margin:6px 0 6px">${escH(sym)}</h1>
                ${snap.price ? `<span class="dossier-price">${escH(snap.price)}</span>` : ''}
                ${snap.day ? `<span class="dossier-chg-pill ${pillClass(snap.day)}">${escH(snap.day)} today</span>` : ''}
              </div>
              <div class="dossier-meta">
                <span><strong>${hits.length}</strong> Research Notes</span>
                <span><strong>${earn.length}</strong> Earnings Breakdowns</span>
                ${snap.trend ? `<span>Trend <strong>${escH(snap.trend)}</strong></span>` : ''}
                ${snap.rsi ? `<span>RSI <strong>${escH(snap.rsi)}</strong></span>` : ''}
              </div>
              ${matchedThemes.length ? `<div class="dossier-themes">${matchedThemes.map((th) => `<a class="dossier-theme-tag" href="#/themes">Theme: ${escH(th.name)}</a>`).join('')}</div>` : ''}
            </div>
            <a class="hero-cta" href="#/doc/watchlist">View full watchlist <span aria-hidden="true">→</span></a>
          </div>
        </div>
      </section>
      <div class="sub-wrap" style="padding-top:24px">
        ${perfKpiHtml}
        ${maStripHtml}
        ${analysisSectionHtml}
        ${chart ? `${chart}` : ''}
        ${contractsSectionHtml}
        ${themeContextHtml}
        ${earnHtml}
        ${levels ? `<h2 class="sec-h2" style="margin-top:34px">Key Levels</h2><article class="doc">${levels}</article>` : ''}
        <h2 class="sec-h2" style="margin-top:34px">Recent Coverage</h2>
        ${hits.length ? `<div class="list" style="margin-top:12px">${hits.slice(0, 15).map(([x, , d]) => { const sn = cleanProseSnip(x, d); return `<a class="row" href="#/doc/${x.id}"><span class="d">${fmt(x.date)}</span><span class="tt"><span class="tag">${escH(x.section)}</span>${escH(cleanTitle(x.title))}</span>${sn ? `<span class="sm">${sn}</span>` : ''}</a>`; }).join('')}</div>` : '<p class="empty">No notes mention it yet.</p>'}
      </div>`;
    document.title = (snap.price ? `${sym} ${snap.price} · ` : `${sym} · `) + 'Market Desk';
    enhanceCharts();
    enhanceTables();
    window.scrollTo(0, 0);
  }

  async function search(q) {
    markNav('');
    q = q.trim();
    if (!q) return home();
    $('#view').innerHTML = `<div class="sub-wrap"><h1 class="page-h1">Search</h1><p class="busy">Searching ${IDX.items.length} notes…</p></div>`;
    const all = await loadAll();
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = [];
    for (const [x, text] of all) {
      const hay = (x.title + ' ' + text).toLowerCase();
      if (!terms.every((t) => hay.includes(t))) continue;
      const score = terms.reduce((s, t) => s + (x.title.toLowerCase().includes(t) ? 20 : 0) + hay.split(t).length - 1, 0);
      const pos = text.toLowerCase().indexOf(terms[0]);
      let snip = pos > -1 ? text.slice(Math.max(0, pos - 80), pos + 160) : x.summary;
      snip = escH(snip);
      for (const t of terms) snip = snip.replace(new RegExp('(' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>');
      hits.push({ x, score, snip });
    }
    hits.sort((a, b) => b.score - a.score || (b.x.date || '').localeCompare(a.x.date || ''));
    if ($('#q').value.trim() !== q && location.hash.indexOf('#/search/') !== 0) return;
    $('#view').innerHTML = `<div class="sub-wrap">
      <p class="crumb"><a href="#/">Overview</a> / Search</p>
      <h1 class="page-h1">Search</h1>
      <p class="lead">${hits.length} result${hits.length === 1 ? '' : 's'} for “${escH(q)}”.</p>
      ${hits.length ? `<div class="list" style="margin-top:20px">${hits.slice(0, 60).map(({ x, snip }) => `<a class="row" href="#/doc/${x.id}"><span class="d">${fmt(x.date)}</span><span class="tt"><span class="tag">${escH(x.section)}</span>${escH(x.title)}</span><span class="sm">…${snip}…</span></a>`).join('')}</div>` : '<p class="empty">Nothing matches. Try a ticker or a single word.</p>'}
    </div>`;
    document.title = 'Search · Market Desk';
  }

  function notFound() {
    $('#view').innerHTML = '<div class="sub-wrap"><h1 class="page-h1">Not found</h1><p class="lead"><a href="#/">Back to Market Desk</a></p></div>';
  }

  function route() {
    if (!IDX) return;
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    const err = (e) => { $('#view').innerHTML = `<div class="sub-wrap"><p class="empty">This note could not be opened (${escH(e.message)}).</p></div>`; };
    if (h === 'themes' || h === 'doc/themes') themesPage().catch(err);
    else if (h === 'doc/watchlist') watchlistPage().catch(err);
    else if (h === 'doc/fomc-minutes-timeline') fomcTimelinePage().catch(err);
    else if (h === 's/daily-reports') dailyReportsPage();
    else if (h === 'library') libraryPage();
    else if (h.startsWith('doc/')) {
      const id = h.slice(4);
      doc(id).then(() => { if (id === 'strategy-playbook') markNav('strategy'); }).catch(err);
    }
    else if (h.startsWith('s/')) section(h.slice(2));
    else if (h.startsWith('t/')) ticker(h.slice(2)).catch((e) => { $('#view').innerHTML = `<div class="sub-wrap"><p class="empty">Could not build this page (${escH(e.message)}).</p></div>`; });
    else if (h.startsWith('search/')) { const q = h.slice(7); if ($('#q').value !== q) $('#q').value = q; search(q); }
    else home();
  }

  async function boot() {
    try { IDX = await getJSON(DATA + 'index.json'); }
    catch { $('#view').innerHTML = '<div class="sub-wrap"><p class="empty">The research could not be loaded. Try again in a minute.</p></div>'; return; }
    route();
  }

  window.addEventListener('hashchange', route);
  let t;
  $('#q').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => {
      const v = e.target.value.trim();
      location.hash = v ? '#/search/' + encodeURIComponent(v) : '#/';
    }, 300);
  });
  boot();
})();
