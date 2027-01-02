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
    const markerRe = /(?:^|[.;]\s+)((?:Week of (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}(?:[–-]\d{1,2})?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}(?:\s*\([^)]+\))?):)/g;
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
    const renderTlItem = (e) => {
      let cleanTxt = cleanSummary(scrubDeskJargon(e.text), 135);
      if (cleanTxt) cleanTxt = cleanTxt.charAt(0).toUpperCase() + cleanTxt.slice(1);
      return `<li class="idea-tl-item"><span class="idea-tl-dot" aria-hidden="true"></span><span class="idea-tl-date">${escH(e.date)}</span><p class="idea-tl-text">${escH(cleanTxt)}</p></li>`;
    };
    const recentHist = histCount ? th.history.slice(0, 6) : [];
    const olderHist = histCount > 6 ? th.history.slice(6) : [];
    const histSummary = histCount > 6
      ? `How this idea evolved (${recentHist.length} key milestones · ${histCount} total) ▾`
      : `How this idea evolved (${histCount} updates) ▾`;
    const histHTML = histCount
      ? `<details class="theme-hist"><summary>${histSummary}</summary>
          <ol class="idea-timeline">${recentHist.map(renderTlItem).join('')}</ol>
          ${olderHist.length ? `<details style="margin-top:6px"><summary style="font-size:.76rem;color:var(--text-dim);cursor:pointer;font-weight:600">Show all ${olderHist.length} earlier updates ▾</summary><ol class="idea-timeline">${olderHist.map(renderTlItem).join('')}</ol></details>` : ''}
        </details>`
      : '';

    const movedRows = th.tickers
      .map((t) => {
        const raw = th.companyMoves && th.companyMoves.get(t);
        if (!raw) return null;
        const num = parseFloat(raw.replace('−', '-').replace('%', ''));
        return Number.isFinite(num) ? { tk: t, raw, num } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.num - a.num);
    const maxAbs = movedRows.length ? Math.max(2, ...movedRows.map((r) => Math.abs(r.num))) : 10;
    const perfBarsHTML = movedRows.length
      ? `<div class="theme-perf-bars" aria-label="Company recent performance">
          ${movedRows.map((r) => {
            const pctW = Math.max(12, Math.min(100, (Math.abs(r.num) / maxAbs) * 100)).toFixed(0);
            const cls = r.num >= 0 ? 'is-up' : 'is-dn';
            return `<a class="theme-pb-row" href="#/t/${r.tk}">
              <span class="theme-pb-tk">${r.tk}</span>
              <span class="theme-pb-track"><span class="theme-pb-fill ${cls}" style="width:${pctW}%"></span></span>
              <span class="theme-pb-val ${cls}">${escH(r.raw)}</span>
            </a>`;
          }).join('')}
        </div>`
      : '';

    const otherTickers = th.tickers.filter((t) => !(th.companyMoves && th.companyMoves.has(t)));
    const companyPills = (movedRows.length ? otherTickers : th.tickers).map((t) => `<a class="tk-pill" href="#/t/${t}">${t}</a>`).join('');

    return `<article class="theme-card theme-card-light">
      <div class="theme-card-top">
        <div class="theme-card-badges">
          <span class="theme-signal ${th.sigClass}">${escH(th.signal)}</span>
          <span class="theme-sector-tag">${escH(th.sector)}</span>
        </div>
        <span style="font-size:.74rem;opacity:.75;font-variant-numeric:tabular-nums">${escH(th.latestDate)}</span>
      </div>
      <h3 class="theme-title">${escH(th.name)}</h3>
      <p class="theme-catalyst" style="color:var(--text);margin-bottom:8px;flex:none">${escH(th.growth)}</p>
      <div class="earn-split-notes" style="margin-bottom:10px">
        <div class="earn-note-box is-driver"><strong>Key drivers</strong>${escH(th.drivers)}</div>
        <div class="earn-note-box is-risk"><strong>What to be cautious about</strong>${escH(th.cautions)}</div>
      </div>
      <div class="theme-co-section">
        <span class="theme-co-lbl">Companies &amp; ETFs in this theme (recent move)</span>
        ${perfBarsHTML}
        ${companyPills ? `<div class="theme-tickers" style="margin-top:6px;padding-top:0;border-top:0">${companyPills}</div>` : ''}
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
    const minV = -6, maxV = 46;
    const pctOf = (v) => ((v - minV) / (maxV - minV)) * 100;
    const zeroPct = pctOf(0);
    const spxPct = pctOf(spxYtd);

    const rowsHTML = sectors.map((s) => {
      const valPct = pctOf(s.ytd);
      const left = Math.min(zeroPct, valPct).toFixed(2);
      const width = Math.max(1.2, Math.abs(valPct - zeroPct)).toFixed(2);
      const cls = s.ytd < 0 ? 'is-neg' : s.ytd >= spxYtd ? 'is-beat' : 'is-lag';
      const ytdStr = (s.ytd >= 0 ? '+' : '−') + Math.abs(s.ytd).toFixed(1) + '%';
      const wkStr = typeof s.wk === 'number' ? `wk ${s.wk >= 0 ? '+' : '−'}${Math.abs(s.wk).toFixed(1)}%` : '';
      return `<div class="hbar-row">
        <div class="hbar-label"><span class="hbar-name">${escH(s.name)}</span><span class="hbar-sub">${escH(s.etf)}</span></div>
        <div class="hbar-track" role="img" aria-label="${escH(s.name)} ${ytdStr}">
          <span class="hbar-zero" style="left:${zeroPct.toFixed(2)}%"></span>
          <span class="hbar-bench" style="left:${spxPct.toFixed(2)}%" title="SPX +${spxYtd.toFixed(1)}%"></span>
          <span class="hbar-bar ${cls}" style="left:${left}%;width:${width}%"></span>
        </div>
        <div class="hbar-vals ${cls}"><span>${ytdStr}</span>${wkStr ? `<span class="hbar-wk">${escH(wkStr)}</span>` : ''}</div>
      </div>`;
    }).join('');

    return `<div class="hbar-chart" role="region" aria-label="2026 S&amp;P Sector Performance vs SPX">
      <div class="hbar-legend">
        <span class="hbar-legend-item"><span class="hbar-dot" style="background:var(--good)"></span>Beat SPX (+${spxYtd.toFixed(1)}%)</span>
        <span class="hbar-legend-item"><span class="hbar-dot" style="background:#5C6B7A"></span>Positive, under SPX</span>
        <span class="hbar-legend-item"><span class="hbar-dot" style="background:var(--danger)"></span>Negative 2026</span>
        <span class="hbar-legend-item"><span style="width:12px;border-top:2px dashed var(--accent);display:inline-block"></span>SPX +${spxYtd.toFixed(1)}% line</span>
      </div>
      ${rowsHTML}
    </div>`;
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

  function buildDailyMoversSVG(movers) {
    const maxAbs = Math.max(3, ...movers.map((m) => Math.abs(m.day)));
    const bound = Math.ceil(maxAbs + 0.6);
    const pctOf = (v) => ((v + bound) / (2 * bound)) * 100;
    const zeroPct = pctOf(0);

    const rowsHTML = movers.map((m) => {
      const valPct = pctOf(m.day);
      const left = Math.min(zeroPct, valPct).toFixed(2);
      const width = Math.max(1.5, Math.abs(valPct - zeroPct)).toFixed(2);
      const cls = m.day >= 0 ? 'is-beat' : 'is-neg';
      const valStr = (m.day >= 0 ? '+' : '−') + Math.abs(m.day).toFixed(1) + '%';
      return `<a class="hbar-row" href="#/t/${m.tk}">
        <div class="hbar-label"><span class="hbar-name">${escH(m.tk)}</span><span class="hbar-sub">${escH(m.close)}</span></div>
        <div class="hbar-track" role="img" aria-label="${escH(m.tk)} ${valStr}">
          <span class="hbar-zero" style="left:${zeroPct.toFixed(2)}%"></span>
          <span class="hbar-bar ${cls}" style="left:${left}%;width:${width}%"></span>
        </div>
        <div class="hbar-vals ${cls}"><span>${valStr}</span></div>
      </a>`;
    }).join('');

    return `<div class="hbar-chart" role="region" aria-label="Latest Session Watchlist Movers">
      <div class="hbar-legend">
        <span class="hbar-legend-item"><span class="hbar-dot" style="background:var(--good)"></span>Session Gainers</span>
        <span class="hbar-legend-item"><span class="hbar-dot" style="background:var(--danger)"></span>Session Decliners</span>
        <span class="hbar-legend-item">Tap any company to open its full analysis →</span>
      </div>
      ${rowsHTML}
    </div>`;
  }

  async function dailyReportsPage() {
    markNav('daily-reports');
    const daily = bySection('Daily Reports');
    const weekly = bySection('Weekly Reports').filter((x) => /weekly coaching/i.test(x.title));
    let chip = 'all';
    let q = '';

    // Parse live watchlist movers & breadth from the newest Daily Debrief
    let movers = [];
    let upCount = 0, dnCount = 0, flatCount = 0;
    const latest = daily[0];
    if (latest) {
      try {
        const ld = await getDoc(latest.id);
        const dom = new DOMParser().parseFromString(ld.html, 'text/html');
        for (const tbl of dom.querySelectorAll('table')) {
          const ths = [...tbl.querySelectorAll('thead th')].map((th) => th.textContent.trim().toLowerCase());
          const iTk = ths.findIndex((h) => h === 'ticker' || h === 'name');
          const iClose = ths.indexOf('close');
          const iDay = ths.indexOf('day');
          if (iTk === -1 || iClose === -1 || iDay === -1) continue;
          const rows = [];
          tbl.querySelectorAll('tbody tr').forEach((tr) => {
            const tds = [...tr.querySelectorAll('td')].map((td) => td.textContent.replace(/\s+/g, ' ').trim());
            const tk = (tds[iTk] || '').toUpperCase();
            const dNum = parseFloat((tds[iDay] || '').replace(/[−–]/g, '-').replace('%', ''));
            if (!tk || !Number.isFinite(dNum)) return;
            if (dNum > 0.05) upCount++; else if (dNum < -0.05) dnCount++; else flatCount++;
            rows.push({ tk, close: tds[iClose] || '', day: dNum });
          });
          if (rows.length >= 6) {
            rows.sort((a, b) => b.day - a.day);
            const topUp = rows.slice(0, 4);
            const topDn = rows.slice(-5).reverse();
            movers = [...topUp, ...topDn.filter((r) => !topUp.some((u) => u.tk === r.tk))];
            break;
          }
        }
      } catch {}
    }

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

      const totalBreadth = upCount + dnCount + flatCount;
      const upPct = totalBreadth ? ((upCount / totalBreadth) * 100).toFixed(1) : '0';
      const dnPct = totalBreadth ? ((dnCount / totalBreadth) * 100).toFixed(1) : '0';
      const moversCardHTML = movers.length ? `
        <section class="ds-svg-card">
          <div class="ds-svg-head">
            <div>
              <h2 class="ds-svg-title">Latest session pulse (${latest ? fmt(latest.date) : ''}): top leaders vs. laggards across the watchlist</h2>
              <p class="ds-svg-sub">Daily % change across tracked companies from the latest market debrief. Click any ticker below to open its full company analysis and chart.</p>
            </div>
          </div>
          <div class="ds-svg-wrap">${buildDailyMoversSVG(movers)}</div>
          ${totalBreadth ? `<div class="daily-breadth-wrap">
            <div class="daily-breadth-top">
              <span style="color:var(--good)">Advancers: ${upCount} (${upPct}%)</span>
              <span>Tracked Roster Breadth (${totalBreadth} names)</span>
              <span style="color:var(--danger)">Decliners: ${dnCount} (${dnPct}%)</span>
            </div>
            <div class="earn-bar-track">
              <span class="earn-bar-seg is-new" style="width:${upPct}%"></span>
              <span class="earn-bar-seg is-rest" style="width:${Math.max(0, 100 - Number(upPct) - Number(dnPct)).toFixed(1)}%"></span>
              <span class="earn-bar-seg is-risk1" style="width:${dnPct}%"></span>
            </div>
          </div>` : ''}
          <div class="ds-svg-foot">
            <span>Source: Daily Market Debrief (${latest ? fmt(latest.date) : ''}) · Tracked watchlist leaders &amp; laggards</span>
            ${latest ? `<a href="#/doc/${latest.id}">Open full session debrief →</a>` : ''}
          </div>
        </section>` : '';

      $('#view').innerHTML = `
        <section class="ds-hero">
          <div class="ds-hero-in">
            <span class="kicker kicker-light">Daily Reports Hub · ${daily.length} Sessions Logged (Oct 21 – Dec 31, 2026)</span>
            <h1 class="hero-h1">SPX 7,265.61 below its 200-day in a Fed-hiking Chop</h1>
            <p class="hero-summary">Every session debrief stays intact as a dated market record. Track daily breadth, sector movers, and the key catalysts driving companies into January 2027.</p>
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
            <div class="ds-kpi"><span class="ds-kpi-lbl">VIX &amp; Rates</span><span class="ds-kpi-val">17.69 · 4.99%</span><span class="ds-kpi-sub">2Y 4.99% · 10Y 5.21% · <span style="white-space:nowrap">Fed 4.00–4.25%</span></span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">2026 Sector Leader</span><span class="ds-kpi-val is-good">XLE +44.1%</span><span class="ds-kpi-sub">Energy led · XLV +18.0% · SPX +6.1%</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">Next Catalysts</span><span class="ds-kpi-val">Jan 1 · 8 · 27</span><span class="ds-kpi-sub">Export Law · Jobs · FOMC (~87% hike)</span></div>
          </div>

          ${moversCardHTML}

          <section class="ds-action-box" aria-label="Key market watchpoints">
            <div class="ds-action-head">
              <h2 class="ds-action-title">Key Market Catalysts &amp; Sector Watchpoints (Entering Jan 2027)</h2>
              <a class="sec-link" href="#/themes">Explore all 11 themes →</a>
            </div>
            <div class="ds-action-grid">
              <div class="ds-action-item">
                <strong>Rates &amp; Small Caps (<a href="#/t/IWM">IWM</a> · <a href="#/t/TLT">TLT</a>)</strong>
                Higher yields after hawkish FOMC minutes pushed IWM ($259.94) below its December floor and TLT ($77.79) to its lowest close since October.
              </div>
              <div class="ds-action-item">
                <strong>Software &amp; Energy Leaders (<a href="#/t/PLTR">PLTR</a> · <a href="#/t/XOM">XOM</a>)</strong>
                XOM ($163.73) closed at session highs as Brent topped $90; PLTR ($210.54) tested new highs before fading slightly on light holiday volume.
              </div>
              <div class="ds-action-item">
                <strong>January Event Calendar (<a href="#/t/NVDA">NVDA</a> · <a href="#/t/ANT">ANT</a>)</strong>
                NVDA ($134.85) holds its 10-day box as the Jan 1 chip export law begins; ANT ($144.70) faces a 303M-share insider lock-up expiry on Jan 5.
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

  function buildEarningsVisual(docHtml, compact = false) {
    const eb = new DOMParser().parseFromString(docHtml || '', 'text/html').body;
    eb.querySelectorAll('style, svg, figure').forEach((el) => el.remove());

    const getSectionAfter = (re) => {
      const h = [...eb.querySelectorAll('h2, h3, h4')].find((el) => re.test(el.textContent));
      if (!h) return [];
      const nodes = [];
      let n = h.nextElementSibling;
      while (n && !/^H[1-3]$/.test(n.tagName)) {
        nodes.push(n);
        n = n.nextElementSibling;
      }
      return nodes;
    };

    const leadP = [...eb.querySelectorAll('p')].find((p) => p.textContent.trim().length > 40 && !/research,\s*not investment advice/i.test(p.textContent));
    const leadText = leadP ? leadP.textContent.trim() : '';

    const shortNodes = getSectionAfter(/short version|summary|takeaway|key numbers/i);
    const shortUl = shortNodes.find((n) => n.tagName === 'UL') || eb.querySelector('ul');
    const map = { demand: '', guidance: '', worry: '', chart: '' };
    if (shortUl) {
      shortUl.querySelectorAll('li').forEach((li) => {
        const raw = li.textContent.replace(/\s+/g, ' ').trim();
        if (/^demand:/i.test(raw)) map.demand = raw.replace(/^demand:\s*/i, '').trim();
        else if (/^guidance:/i.test(raw)) map.guidance = raw.replace(/^guidance:\s*/i, '').trim();
        else if (/^(biggest worry|worry|risk|caution):/i.test(raw)) map.worry = raw.replace(/^[^:]+:\s*/i, '').trim();
        else if (/^chart:/i.test(raw)) map.chart = raw.replace(/^chart:\s*/i, '').trim();
      });
    }

    const numNodes = getSectionAfter(/^the numbers/i);
    const numText = numNodes.map((n) => n.textContent.replace(/\s+/g, ' ').trim()).join(' ');
    const roadNodes = getSectionAfter(/road ahead|what management said/i);
    const chartNodes = getSectionAfter(/does the chart agree/i);
    const changeNodes = getSectionAfter(/what would change this read/i);

    const businessBullets = [];
    roadNodes.forEach((n) => {
      if (n.tagName === 'UL') {
        n.querySelectorAll('li').forEach((li) => {
          const t = li.textContent.replace(/\s+/g, ' ').trim();
          if (t.length > 20 && businessBullets.length < 3) businessBullets.push(cleanSummary(t, 135));
        });
      } else if (n.tagName === 'P') {
        const t = n.textContent.replace(/\s+/g, ' ').trim();
        if (t.length > 25 && businessBullets.length < 3) businessBullets.push(cleanSummary(t, 135));
      }
    });

    const capFirst = (s) => {
      const t = (s || '').trim();
      return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
    };
    const rawChartTxt = (chartNodes.map((n) => n.textContent.replace(/\s+/g, ' ').trim()).join(' ') || map.chart)
      .replace(/these\s+lines\s+are\s+mine,\s*not\s+yours:\s*/gi, 'Key levels: ')
      .replace(/these\s+are\s+my\s+lines[^:]*:\s*/gi, 'Key levels: ')
      .replace(/these\s+are\s+(?:your\s+)?own\s+/gi, 'Key ')
      .replace(/\byour\s+own\s+/gi, 'the ')
      .replace(/\bmy\s+own\s+/gi, 'the ')
      .replace(/\byour\s+/gi, 'the ')
      .replace(/\bmy\s+/gi, 'the ');
    const chartRead = capFirst(cleanSummary(rawChartTxt, 210));
    const changeRead = capFirst(cleanSummary(
      changeNodes.map((n) => n.textContent.replace(/\s+/g, ' ').trim()).join(' '),
      190
    ));

    const combined = `${map.demand} ${map.guidance} ${map.worry} ${numText}`;
    if (!combined.trim() && !leadText) return null;

    // 1) Outlook classification
    const gLower = map.guidance.toLowerCase();
    const dLower = map.demand.toLowerCase();
    let outlookLbl = 'Outlook Steady · Watch';
    let outlookCls = 'is-warn';
    let outlookKey = 'steady';
    if (/raised|higher|up\s+to|beat/i.test(gLower)) {
      outlookLbl = /slow|cut|weak/i.test(dLower) ? 'Guidance Raised · Mixed Demand' : 'Expected Growth · Guidance Raised';
      outlookCls = 'is-up';
      outlookKey = 'raised';
    } else if (/cut|lower|miss|decline|down/i.test(gLower) || /slowing|fell|declined|weaker/i.test(dLower)) {
      outlookLbl = 'Caution · Slowing / Lowered';
      outlookCls = 'is-dn';
      outlookKey = 'caution';
    } else if (/stronger|\+\d{2,3}%|up\s+\d{2,3}%/i.test(dLower) && !/cut|lower/i.test(gLower)) {
      outlookLbl = 'Strong Demand · Growth Momentum';
      outlookCls = 'is-up';
      outlookKey = 'raised';
    } else if (/held|reaffirmed|inline|in line|none on revenue/i.test(gLower)) {
      outlookLbl = 'Outlook Steady · Guidance Held';
      outlookCls = 'is-warn';
      outlookKey = 'steady';
    }

    // 2) Extract KPI Tiles from BOTH short version AND "The numbers"
    const tiles = [];
    const seenLbl = new Set();
    const pushTile = (lbl, val, cls, sub) => {
      if (!val || seenLbl.has(lbl) || tiles.length >= 4) return;
      seenLbl.add(lbl);
      tiles.push({ lbl, val, cls, sub });
    };

    const numRev = numText.match(/revenue\s+(\$[\d.]+[BMK])\s*\(([+−-]?\d+(?:\.\d+)?%)\)/i);
    if (numRev) {
      const g = numRev[2].replace(/^-/, '−');
      pushTile('Quarter Revenue', numRev[1], g.startsWith('−') ? 'is-bad' : 'is-good', `${g} YoY reported`);
    }
    const revGrowth = map.demand.match(/(?:cloud\s+revenue|revenue|oci|sales|commercial)[^.;]*?([+−-]?\d+(?:\.\d+)?%|\bup\s+\d+(?:\.\d+)?%|\bdown\s+\d+(?:\.\d+)?%)/i);
    if (revGrowth) {
      let v = revGrowth[1].replace(/^up\s+/i, '+').replace(/^down\s+/i, '−').replace(/^-/, '−');
      if (!/^[+−]/.test(v)) v = '+' + v;
      const lbl = /cloud/i.test(revGrowth[0]) ? 'Cloud Growth' : 'Demand Growth';
      pushTile(lbl, v, v.startsWith('−') ? 'is-bad' : 'is-good', 'Latest reported pace');
    }
    const opInc = numText.match(/operating income[^.;]*?(?:to\s+)?(\$[\d.]+[BMK])/i);
    if (opInc) {
      const opPct = numText.match(/operating income[^.;]*?(\d+(?:\.\d+)?%)/i);
      pushTile('Operating Income', opInc[1], 'is-good', opPct ? `Up ${opPct[1]} YoY` : 'Core profitability');
    }
    const revVal = map.demand.match(/revenue\s+(\$[\d.]+[BMK])/i);
    if (revVal) pushTile('Quarter Revenue', revVal[1], '', 'Reported top line');
    const revGuide = map.guidance.match(/(?:202\d|q[1-4]|fy\d+)?\s*revenue\s+(\$[\d.]+[BMK]?(?:[–-]\$?[\d.]+[BMK]?)?)/i);
    if (revGuide) pushTile('Revenue Guide', revGuide[1], outlookCls === 'is-up' ? 'is-good' : '', /raised/i.test(map.guidance) ? 'Raised outlook' : 'Management guide');
    const epsGuide = map.guidance.match(/(?:non-gaap\s+)?eps\s+(\$[\d.]+(?:[–-]\$?[\d.]+)?)/i);
    if (epsGuide) pushTile('EPS Outlook', epsGuide[1], outlookCls === 'is-up' ? 'is-good' : '', 'Guided range');
    const backlogVal = combined.match(/backlog\s+(\$[\d.]+[BMKT])/i);
    if (backlogVal) pushTile('Cloud Backlog', backlogVal[1], 'is-good', 'Committed demand');
    const gmMatch = combined.match(/(?:cloud\s+operating|gross)\s+margin[^.;]*?(\d+(?:\.\d+)?(?:[–-]\d+(?:\.\d+)?)?%)/i);
    if (gmMatch) pushTile(/cloud/i.test(gmMatch[0]) ? 'Cloud Margin' : 'Gross Margin', gmMatch[1], '', 'Operating efficiency');
    const fcfMatch = combined.match(/free cash flow[^.;]*?(?:was\s+)?(?:negative\s+)?([+−-]?\$[\d.]+(?:[–-]\$?[\d.]+)?[BMK])/i);
    if (fcfMatch) {
      let fv = fcfMatch[1].replace(/^-/, '−');
      if (/negative/i.test(fcfMatch[0]) && !fv.startsWith('−')) fv = '−' + fv;
      pushTile('Free Cash Flow', fv, fv.startsWith('−') ? 'is-bad' : 'is-good', 'Quarterly cash flow');
    }
    const capexMatch = combined.match(/capital spending[^.;]*?(\$[\d.]+[–-]\$?[\d.]+[BMK]?)/i);
    if (capexMatch) pushTile('2026 Capex', capexMatch[1], '', 'Infrastructure spend');

    // 3) Visual Comparison Bars (Guidance Revision, Backlog Growth, Margin Expansion, Customer Concentration)
    const visBars = [];
    const parseRangeMid = (str) => {
      const nums = (str.match(/[\d.]+/g) || []).map(Number).filter(Number.isFinite);
      return nums.length >= 2 ? (nums[0] + nums[1]) / 2 : (nums[0] || 0);
    };
    const addRevisionBar = (title, newStr, oldStr) => {
      const newMid = parseRangeMid(newStr), oldMid = parseRangeMid(oldStr);
      if (!(newMid > 0 && oldMid > 0)) return;
      const pctChg = ((newMid - oldMid) / oldMid) * 100;
      const priorPct = Math.min(92, Math.max(20, (oldMid / Math.max(newMid, oldMid)) * 100));
      const liftPct = Math.max(4, 100 - priorPct);
      visBars.push(`<div class="earn-bar-box">
        <div class="earn-bar-top"><strong>${escH(title)}</strong><span class="earn-bar-delta ${pctChg >= 0 ? 'is-good' : 'is-bad'}">${pctChg >= 0 ? '▲ +' : '▼ −'}${Math.abs(pctChg).toFixed(1)}%</span></div>
        <div class="earn-bar-track"><span class="earn-bar-seg is-prior" style="width:${priorPct.toFixed(1)}%"></span><span class="earn-bar-seg ${pctChg >= 0 ? 'is-new' : 'is-risk1'}" style="width:${liftPct.toFixed(1)}%"></span></div>
        <div class="earn-bar-legend"><span>Prior: ${escH(oldStr)}</span><span>Updated: <strong>${escH(newStr)}</strong></span></div>
      </div>`);
    };

    const revRevise = map.guidance.match(/revenue\s+(\$[\d.]+[BMK]?(?:[–-]\$?[\d.]+[BMK]?)?),?\s*\(?from\s+(\$[\d.]+[BMK]?(?:[–-]\$?[\d.]+[BMK]?)?)\)?/i);
    if (revRevise) addRevisionBar('Revenue Guidance Revision', revRevise[1], revRevise[2]);
    const epsRevise = map.guidance.match(/eps\s+(\$[\d.]+(?:[–-]\$?[\d.]+)?),?\s*\(?from\s+(\$[\d.]+(?:[–-]\$?[\d.]+)?)\)?/i);
    if (epsRevise) addRevisionBar('EPS Guidance Revision', epsRevise[1], epsRevise[2]);
    const backlogRevise = combined.match(/backlog\s+(\$[\d.]+[BMKT]),?\s*up\s+from\s+(\$[\d.]+[BMKT])/i);
    if (backlogRevise) addRevisionBar('Backlog Expansion', backlogRevise[1], backlogRevise[2]);
    const marginRevise = numText.match(/cloud operating margin\s+(\d+(?:\.\d+)?%)\s*\((\d+(?:\.\d+)?%)\s+a year ago\)/i);
    if (marginRevise) addRevisionBar('Cloud Operating Margin YoY', marginRevise[1], marginRevise[2]);

    const concMatch = map.worry.match(/(\d+(?:\.\d+)?)%\s+and\s+(\d+(?:\.\d+)?)%\s+of\s+revenue/i);
    if (concMatch) {
      const c1 = Number(concMatch[1]), c2 = Number(concMatch[2]), rest = Math.max(0, 100 - c1 - c2);
      visBars.push(`<div class="earn-bar-box">
        <div class="earn-bar-top"><strong>Customer Revenue Concentration</strong><span class="earn-bar-delta is-bad">${(c1 + c2).toFixed(0)}% in top 2 customers</span></div>
        <div class="earn-bar-track"><span class="earn-bar-seg is-risk1" style="width:${c1}%"></span><span class="earn-bar-seg is-risk2" style="width:${c2}%"></span><span class="earn-bar-seg is-rest" style="width:${rest}%"></span></div>
        <div class="earn-bar-legend"><span>Customer #1: ${c1}%</span><span>Customer #2: ${c2}%</span><span>All others: ${rest.toFixed(0)}%</span></div>
      </div>`);
    }

    const driverText = capFirst(cleanSummary(map.demand || leadText, 145));
    const riskText = capFirst(cleanSummary(map.worry, 145));
    const bizHtml = !compact && businessBullets.length
      ? `<div class="earn-biz-box"><h4>What the company is doing &amp; how it is growing</h4><ul class="earn-biz-list">${businessBullets.map((b) => `<li>${escH(b)}</li>`).join('')}</ul></div>`
      : '';

    const html = `<div class="earn-outlook-row"><span class="earn-outlook-badge ${outlookCls}">${escH(outlookLbl)}</span></div>
      ${tiles.length ? `<div class="earn-kpi-grid">${tiles.map((t) => `<div class="earn-kpi-tile"><span class="earn-kpi-lbl">${escH(t.lbl)}</span><span class="earn-kpi-val ${t.cls}">${escH(t.val)}</span><span class="earn-kpi-sub">${escH(t.sub)}</span></div>`).join('')}</div>` : ''}
      ${!compact && visBars.length ? `<div class="earn-vis-list">${visBars.join('')}</div>` : ''}
      ${bizHtml}
      ${(driverText || riskText) ? `<div class="earn-split-notes">
        ${driverText ? `<div class="earn-note-box is-driver"><strong>Growth Driver</strong>${escH(driverText)}</div>` : ''}
        ${riskText ? `<div class="earn-note-box is-risk"><strong>Key Risk</strong>${escH(riskText)}</div>` : ''}
      </div>` : (leadText ? `<p>${escH(cleanSummary(leadText, 200))}</p>` : '')}`;

    return { html, outlookLbl, outlookCls, outlookKey, tiles, chartRead, changeRead, driverText, riskText };
  }

  async function watchlistPage() {
    markNav('watchlist-and-levels');
    $('#view').innerHTML = '<div class="sub-wrap"><p class="busy">Loading live company watchlist…</p></div>';

    // Pull live prices, Day/Wk/Mo/YTD %, Trend, RSI, Support/Resistance directly from newest Daily Debrief
    const daily = bySection('Daily Reports');
    const latestDaily = daily[0];
    const thData = await loadThemes();
    const themeByTk = new Map();
    (thData.themes || []).forEach((th) => {
      th.tickers.forEach((t) => {
        if (!themeByTk.has(t)) themeByTk.set(t, th.name);
      });
    });

    const rows = [];
    let asOf = latestDaily?.date || '';
    if (latestDaily) {
      try {
        const ld = await getDoc(latestDaily.id);
        const dom = new DOMParser().parseFromString(ld.html, 'text/html');
        for (const tbl of dom.querySelectorAll('table')) {
          const ths = [...tbl.querySelectorAll('thead th')].map((th) => th.textContent.trim().toLowerCase());
          const iTk = ths.findIndex((h) => h === 'ticker' || h === 'name');
          const iClose = ths.indexOf('close');
          const iDay = ths.indexOf('day');
          const iWk = ths.indexOf('wk');
          const iMo = ths.indexOf('mo');
          const iYtd = ths.indexOf('ytd');
          const iTr = ths.indexOf('trend');
          const iRsi = ths.indexOf('rsi');
          const iSup = ths.indexOf('supp');
          const iRes = ths.indexOf('res');
          if (iTk === -1 || iClose === -1 || iYtd === -1) continue;
          let curGroup = 'Core Watchlist';
          tbl.querySelectorAll('tbody tr').forEach((tr) => {
            const tds = [...tr.querySelectorAll('td')].map((td) => td.textContent.replace(/\s+/g, ' ').trim());
            const nonEmpty = tds.filter(Boolean);
            if (nonEmpty.length === 1 && tds.length > 2) { curGroup = nonEmpty[0]; return; }
            if (tds.length < 6) return;
            const rawTk = (tds[iTk] || '').toUpperCase();
            if (!/^[A-Z]{1,5}$/.test(rawTk)) return;
            const tk = rawTk === 'SPY' ? 'SPX' : rawTk;
            const pNum = (s) => { const v = parseFloat((s || '').replace(/[−–]/g, '-').replace(/[%$,]/g, '')); return Number.isFinite(v) ? v : null; };
            const normPct = (s) => (s || '—').replace(/^-/, '−');
            rows.push({
              ticker: tk,
              group: curGroup,
              theme: themeByTk.get(tk) || curGroup,
              close: tds[iClose] || '—',
              day: normPct(tds[iDay]),
              dayNum: pNum(tds[iDay]),
              wk: normPct(tds[iWk]),
              wkNum: pNum(tds[iWk]),
              mo: normPct(tds[iMo]),
              moNum: pNum(tds[iMo]),
              ytd: normPct(tds[iYtd]),
              ytdNum: pNum(tds[iYtd]),
              trend: (iTr > -1 ? tds[iTr] : '') || '—',
              rsi: iRsi > -1 ? tds[iRsi] : '—',
              rsiNum: iRsi > -1 ? pNum(tds[iRsi]) : null,
              supp: iSup > -1 ? tds[iSup] : '—',
              res: iRes > -1 ? tds[iRes] : '—',
            });
          });
          if (rows.length >= 10) break;
        }
      } catch {}
    }

    const groupsList = [...new Set(rows.map((r) => r.group))];
    let trendFilter = 'all';
    let groupFilter = 'all';
    let sortBy = 'ytd';
    let q = '';

    const upCount = rows.filter((r) => /^up/i.test(r.trend)).length;
    const dnCount = rows.filter((r) => /^down/i.test(r.trend)).length;
    const oversold = rows.filter((r) => r.rsiNum !== null && r.rsiNum < 40);
    const overbought = rows.filter((r) => r.rsiNum !== null && r.rsiNum > 65);
    const ytdSorted = [...rows].filter((r) => r.ytdNum !== null).sort((a, b) => b.ytdNum - a.ytdNum);
    const topYtd = ytdSorted[0];
    const ytdMovers = [...ytdSorted.slice(0, 5), ...ytdSorted.slice(-4).reverse()].filter((r, i, arr) => arr.findIndex((x) => x.ticker === r.ticker) === i);

    const buildYtdBars = (list) => {
      if (!list.length) return '';
      const maxP = Math.max(25, ...list.map((r) => r.ytdNum));
      const minP = Math.min(-15, ...list.map((r) => r.ytdNum));
      const pctOf = (v) => ((v - minP) / (maxP - minP)) * 100;
      const zeroPct = pctOf(0);
      return `<div class="hbar-chart" role="region" aria-label="2026 YTD Watchlist Leaders and Laggards">
        <div class="hbar-legend">
          <span class="hbar-legend-item"><span class="hbar-dot" style="background:var(--good)"></span>2026 YTD Leaders</span>
          <span class="hbar-legend-item"><span class="hbar-dot" style="background:var(--danger)"></span>2026 YTD Laggards</span>
          <span class="hbar-legend-item">Tap any company for full analysis →</span>
        </div>
        ${list.map((r) => {
          const valPct = pctOf(r.ytdNum);
          const left = Math.min(zeroPct, valPct).toFixed(2);
          const width = Math.max(1.5, Math.abs(valPct - zeroPct)).toFixed(2);
          const cls = r.ytdNum >= 0 ? 'is-beat' : 'is-neg';
          return `<a class="hbar-row" href="#/t/${r.ticker}">
            <div class="hbar-label"><span class="hbar-name">${escH(r.ticker)}</span><span class="hbar-sub">${escH(r.close)}</span></div>
            <div class="hbar-track"><span class="hbar-zero" style="left:${zeroPct.toFixed(2)}%"></span><span class="hbar-bar ${cls}" style="left:${left}%;width:${width}%"></span></div>
            <div class="hbar-vals ${cls}"><span>${escH(r.ytd)}</span><span class="hbar-wk">${escH(r.group)}</span></div>
          </a>`;
        }).join('')}
      </div>`;
    };

    function render() {
      const term = q.trim().toLowerCase();
      let filtered = rows.filter((r) => {
        if (trendFilter === 'up' && !/^up/i.test(r.trend)) return false;
        if (trendFilter === 'down' && !/^down/i.test(r.trend)) return false;
        if (trendFilter === 'os' && !(r.rsiNum !== null && r.rsiNum < 40)) return false;
        if (trendFilter === 'ob' && !(r.rsiNum !== null && r.rsiNum > 65)) return false;
        if (groupFilter !== 'all' && r.group !== groupFilter) return false;
        if (term && !(r.ticker + ' ' + r.group + ' ' + r.theme).toLowerCase().includes(term)) return false;
        return true;
      });
      filtered.sort((a, b) => {
        if (sortBy === 'ticker') return a.ticker.localeCompare(b.ticker);
        const key = sortBy + 'Num';
        return (b[key] ?? -9999) - (a[key] ?? -9999);
      });

      const pctCls = (n) => (n === null ? '' : n > 0 ? 'val-pos n' : n < 0 ? 'val-neg n' : 'n');

      $('#view').innerHTML = `
        <section class="ds-hero">
          <div class="ds-hero-in">
            <span class="kicker kicker-light">Company Watchlist · Updated ${fmt(asOf)}</span>
            <h1 class="hero-h1">${rows.length} tracked companies across ${groupsList.length} sectors: live prices, trends, and levels</h1>
            <p class="hero-summary">Every company on the Market Desk roster with latest closing price, Daily/Weekly/Monthly/YTD % performance, trend direction, RSI(14), and key support/resistance. Click any ticker to open its full analysis, visual earnings, and interactive chart.</p>
            <div class="ds-hero-actions">
              <a class="ds-btn-primary" href="#/themes">Explore Investment Themes →</a>
            </div>
          </div>
        </section>
        <div class="sub-wrap">
          <div class="ds-kpi-strip">
            <div class="ds-kpi"><span class="ds-kpi-lbl">Tracked Companies</span><span class="ds-kpi-val">${rows.length}</span><span class="ds-kpi-sub">${groupsList.length} sector &amp; theme groups</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">2026 YTD Leader</span><span class="ds-kpi-val is-good">${topYtd ? escH(topYtd.ticker + ' ' + topYtd.ytd) : '—'}</span><span class="ds-kpi-sub">${topYtd ? `Close ${escH(topYtd.close)} · ${escH(topYtd.group)}` : ''}</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">Trend Breadth</span><span class="ds-kpi-val">${upCount} Up · ${dnCount} Down</span><span class="ds-kpi-sub">Based on 14/30/50/200-day structure</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">Oversold (RSI &lt; 40)</span><span class="ds-kpi-val is-warn">${oversold.length}</span><span class="ds-kpi-sub">${oversold.slice(0, 4).map((r) => r.ticker).join(', ') || 'None under 40'}</span></div>
          </div>

          ${ytdMovers.length ? `<section class="ds-svg-card">
            <div class="ds-svg-head">
              <div>
                <h2 class="ds-svg-title">2026 Watchlist Leaders vs. Laggards (YTD %)</h2>
                <p class="ds-svg-sub">Top performers and deepest pullbacks across the tracked roster as of ${fmt(asOf)}.</p>
              </div>
            </div>
            <div class="ds-svg-wrap">${buildYtdBars(ytdMovers)}</div>
          </section>` : ''}

          <div class="ds-controls">
            <div class="ds-chips">
              <button class="filter-btn${trendFilter === 'all' ? ' on' : ''}" data-t="all">All (${rows.length})</button>
              <button class="filter-btn${trendFilter === 'up' ? ' on' : ''}" data-t="up">Uptrend (${upCount})</button>
              <button class="filter-btn${trendFilter === 'down' ? ' on' : ''}" data-t="down">Downtrend (${dnCount})</button>
              <button class="filter-btn${trendFilter === 'os' ? ' on' : ''}" data-t="os">Oversold RSI &lt; 40 (${oversold.length})</button>
              <button class="filter-btn${trendFilter === 'ob' ? ' on' : ''}" data-t="ob">Overbought RSI &gt; 65 (${overbought.length})</button>
            </div>
            <div class="ds-inputs">
              <select class="ds-select" id="wl-group" aria-label="Filter by sector group">
                <option value="all">All sector groups</option>
                ${groupsList.map((g) => `<option value="${escH(g)}"${groupFilter === g ? ' selected' : ''}>${escH(g)}</option>`).join('')}
              </select>
              <select class="ds-select" id="wl-sort" aria-label="Sort watchlist">
                <option value="ytd"${sortBy === 'ytd' ? ' selected' : ''}>Sort: YTD %</option>
                <option value="mo"${sortBy === 'mo' ? ' selected' : ''}>Sort: Monthly %</option>
                <option value="wk"${sortBy === 'wk' ? ' selected' : ''}>Sort: Weekly %</option>
                <option value="day"${sortBy === 'day' ? ' selected' : ''}>Sort: Daily %</option>
                <option value="rsi"${sortBy === 'rsi' ? ' selected' : ''}>Sort: RSI(14)</option>
                <option value="ticker"${sortBy === 'ticker' ? ' selected' : ''}>Sort: Ticker A–Z</option>
              </select>
              <input type="search" class="ds-input" id="wl-search" placeholder="Search ticker or theme…" value="${escH(q)}" aria-label="Search watchlist">
            </div>
          </div>

          <article class="doc doc-wide" style="margin-top:8px">
            <div class="tw">
              <table>
                <thead><tr><th>Ticker</th><th>Group / Theme</th><th class="n">Close</th><th class="n">Day</th><th class="n">Wk</th><th class="n">Mo</th><th class="n">YTD</th><th>Trend</th><th class="n">RSI</th><th class="n">Support</th><th class="n">Resistance</th></tr></thead>
                <tbody>
                  ${filtered.length ? filtered.map((r) => `<tr>
                    <td><a class="tbl-tk" href="#/t/${escH(r.ticker)}">${escH(r.ticker)}</a></td>
                    <td>${escH(r.group)}</td>
                    <td class="n"><strong>${escH(r.close)}</strong></td>
                    <td class="${pctCls(r.dayNum)}">${escH(r.day)}</td>
                    <td class="${pctCls(r.wkNum)}">${escH(r.wk)}</td>
                    <td class="${pctCls(r.moNum)}">${escH(r.mo)}</td>
                    <td class="${pctCls(r.ytdNum)}">${escH(r.ytd)}</td>
                    <td><span class="ds-badge ${/^up/i.test(r.trend) ? 'ds-badge-t1' : /^down/i.test(r.trend) ? 'ds-badge-hike' : 'ds-badge-t3'}">${escH(r.trend)}</span></td>
                    <td class="n">${escH(r.rsi)}</td>
                    <td class="n">${escH(r.supp)}</td>
                    <td class="n">${escH(r.res)}</td>
                  </tr>`).join('') : '<tr><td colspan="11" style="text-align:center;color:var(--text-dim)">No tickers match those filters.</td></tr>'}
                </tbody>
              </table>
            </div>
          </article>
        </div>`;

      document.querySelectorAll('.filter-btn[data-t]').forEach((b) => {
        b.onclick = () => { trendFilter = b.dataset.t; render(); };
      });
      const gSel = document.getElementById('wl-group');
      if (gSel) gSel.onchange = (e) => { groupFilter = e.target.value; render(); };
      const sSel = document.getElementById('wl-sort');
      if (sSel) sSel.onchange = (e) => { sortBy = e.target.value; render(); };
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

  async function earningsHubPage() {
    markNav('earnings');
    $('#view').innerHTML = '<div class="sub-wrap"><p class="busy">Building visual earnings hub…</p></div>';
    const items = bySection('Earnings');
    const docs = await Promise.all(items.map(async (x) => {
      try {
        const d = await getDoc(x.id);
        const vis = buildEarningsVisual(d.html, true);
        const symMatch = x.title.match(/^([A-Z]{1,5})\b/);
        const sym = symMatch ? symMatch[1] : '';
        return { x, sym, vis };
      } catch {
        return { x, sym: '', vis: null };
      }
    }));

    // Keep latest report per company by default, with toggle to show all historical quarters
    const seenSym = new Set();
    const latestPerCo = docs.filter((item) => {
      if (!item.sym) return true;
      if (seenSym.has(item.sym)) return false;
      seenSym.add(item.sym);
      return true;
    });

    let filterKey = 'all';
    let showAllQuarters = false;
    let q = '';

    const raisedCount = latestPerCo.filter((i) => i.vis?.outlookKey === 'raised').length;
    const steadyCount = latestPerCo.filter((i) => i.vis?.outlookKey === 'steady').length;
    const cautionCount = latestPerCo.filter((i) => i.vis?.outlookKey === 'caution').length;

    function render() {
      const base = showAllQuarters ? docs : latestPerCo;
      const term = q.trim().toLowerCase();
      const filtered = base.filter((i) => {
        if (filterKey !== 'all' && i.vis?.outlookKey !== filterKey) return false;
        if (term && !(i.x.title + ' ' + i.sym + ' ' + (i.vis?.driverText || '') + ' ' + (i.vis?.riskText || '')).toLowerCase().includes(term)) return false;
        return true;
      });

      $('#view').innerHTML = `
        <section class="ds-hero">
          <div class="ds-hero-in">
            <span class="kicker kicker-light">Earnings Research · ${latestPerCo.length} Companies · ${items.length} Quarterly Reports</span>
            <h1 class="hero-h1">Earnings breakdowns: revenue growth, guidance revisions, and key risks</h1>
            <p class="hero-summary">Every quarterly report distilled into headline numbers, expected growth or slowdown signals, and the single biggest risk to watch. Click any company to open its full earnings report or live stock analysis.</p>
            <div class="ds-hero-actions">
              <a class="ds-btn-primary" href="#/doc/watchlist">Open Live Watchlist →</a>
            </div>
          </div>
        </section>
        <div class="sub-wrap">
          <div class="ds-kpi-strip">
            <div class="ds-kpi"><span class="ds-kpi-lbl">Companies Covered</span><span class="ds-kpi-val">${latestPerCo.length}</span><span class="ds-kpi-sub">${items.length} total quarterly breakdowns</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">Growth / Raised</span><span class="ds-kpi-val is-good">${raisedCount}</span><span class="ds-kpi-sub">Guidance raised or accelerating demand</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">Steady / Held</span><span class="ds-kpi-val is-warn">${steadyCount}</span><span class="ds-kpi-sub">In-line or guidance held</span></div>
            <div class="ds-kpi"><span class="ds-kpi-lbl">Caution / Slowing</span><span class="ds-kpi-val is-bad">${cautionCount}</span><span class="ds-kpi-sub">Cut guidance or slowing pace</span></div>
          </div>

          <div class="ds-controls">
            <div class="ds-chips">
              <button class="filter-btn${filterKey === 'all' ? ' on' : ''}" data-ef="all">All (${base.length})</button>
              <button class="filter-btn${filterKey === 'raised' ? ' on' : ''}" data-ef="raised">Growth / Raised</button>
              <button class="filter-btn${filterKey === 'steady' ? ' on' : ''}" data-ef="steady">Steady / Held</button>
              <button class="filter-btn${filterKey === 'caution' ? ' on' : ''}" data-ef="caution">Caution / Slowing</button>
              <button class="filter-btn${showAllQuarters ? ' on' : ''}" id="ef-allq">${showAllQuarters ? 'Showing All Quarters' : 'Latest Quarter Only'}</button>
            </div>
            <div class="ds-inputs">
              <input type="search" class="ds-input" id="ef-search" placeholder="Filter company or metric…" value="${escH(q)}" aria-label="Search earnings">
            </div>
          </div>

          <div class="earn-hub-grid">
            ${filtered.length ? filtered.map((item) => `
              <article class="earn-hub-card">
                <div class="earn-hub-head">
                  <div>
                    ${item.sym ? `<a class="chart-tk-badge" href="#/t/${escH(item.sym)}" style="text-decoration:none">${escH(item.sym)}</a>` : ''}
                    <h3 class="earn-hub-title">${escH(cleanTitle(item.x.title))}</h3>
                  </div>
                  <span class="tk-contract-meta">${fmt(item.x.date)}</span>
                </div>
                ${item.vis ? item.vis.html : `<p class="tk-analysis-body">${escH(cleanSummary(item.x.summary || '', 180))}</p>`}
                <div class="earn-hub-actions">
                  ${item.sym ? `<a href="#/t/${escH(item.sym)}">${escH(item.sym)} Company Page →</a>` : '<span></span>'}
                  <a href="#/doc/${item.x.id}">Full Earnings Report →</a>
                </div>
              </article>`).join('') : '<p class="empty">No earnings reports match that filter.</p>'}
          </div>
        </div>`;

      document.querySelectorAll('.filter-btn[data-ef]').forEach((b) => {
        b.onclick = () => { filterKey = b.dataset.ef; render(); };
      });
      const allqBtn = document.getElementById('ef-allq');
      if (allqBtn) allqBtn.onclick = () => { showAllQuarters = !showAllQuarters; render(); };
      const inp = document.getElementById('ef-search');
      if (inp) {
        inp.addEventListener('input', (e) => {
          q = e.target.value;
          const pos = e.target.selectionStart;
          render();
          const next = document.getElementById('ef-search');
          if (next) { next.focus(); next.setSelectionRange(pos, pos); }
        });
      }
    }
    render();
    document.title = 'Earnings Breakdowns · Market Desk';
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

    const isEarningsDoc = meta.section === 'Earnings';
    const earnVis = isEarningsDoc && !d.styled ? buildEarningsVisual(d.html, false) : null;
    const earnSymMatch = isEarningsDoc ? d.title.match(/^([A-Z]{1,5})\b/) : null;
    const earnSym = earnSymMatch ? earnSymMatch[1] : '';
    const earnVisCardHTML = earnVis ? `
      <section class="tk-analysis-card is-earnings" style="margin:18px 0 24px" aria-label="Visual Earnings Summary">
        <div class="tk-analysis-hd">
          <h2 class="tk-analysis-title" style="font-size:1.08rem">${earnSym ? `${escH(earnSym)} Visual Earnings Snapshot` : 'Visual Earnings Snapshot'}</h2>
          ${earnSym ? `<a class="sec-link" href="#/t/${escH(earnSym)}">Open ${escH(earnSym)} Company Page →</a>` : ''}
        </div>
        <div class="tk-analysis-body">${earnVis.html}</div>
        ${(earnVis.chartRead || earnVis.changeRead) ? `<div class="tk-analysis-body" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border)">
          ${earnVis.chartRead ? `<p style="margin:0 0 6px"><strong>Chart &amp; Price Structure:</strong> ${escH(earnVis.chartRead)}</p>` : ''}
          ${earnVis.changeRead ? `<p style="margin:0"><strong>What Would Change This Read:</strong> ${escH(earnVis.changeRead)}</p>` : ''}
        </div>` : ''}
      </section>` : '';

    // Extract tracked tickers mentioned in title or summary for instant 1-click jump from the Executive Strip
    const knownSet = new Set([...TICKERS, 'SPX', 'VRT', 'CRDO', 'INTC', 'HOOD', 'SHOP', 'ANT', 'JPM', 'BAC', 'XLF', 'USO', 'AVGO', 'META', 'MSFT', 'WMT', 'TSM', 'UAL', 'CVX', 'CRWV']);
    const titleTks = [...new Set(((d.title + ' ' + (meta.summary || '')).match(/\b[A-Z]{2,5}\b/g) || []).filter((t) => knownSet.has(t)).map((t) => (t === 'SPY' ? 'SPX' : t)))].slice(0, 6);
    const plainBodyStart = (d.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 260).toLowerCase();
    const execSummary = meta.summary ? cleanSummary(meta.summary, 200) : '';
    const isDup = execSummary && plainBodyStart.includes(execSummary.slice(0, 40).toLowerCase());
    const execStripHTML = !d.styled && !earnVisCardHTML && ((!isDup && execSummary) || titleTks.length) ? `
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
        : `${staleNote(meta)}${earnVisCardHTML}${execStripHTML}<article class="doc">${d.html}</article>`}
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

      // Parse candle geometry (x, topY, botY, isUp) for vector zoom & quantitative pattern recognition
      const wickMap = new Map();
      svg.querySelectorAll('line.c-up, line.c-dn').forEach((ln) => {
        const x = Math.round(Number(ln.getAttribute('x1') || 0));
        const y1 = Number(ln.getAttribute('y1') || 0);
        const y2 = Number(ln.getAttribute('y2') || 0);
        wickMap.set(x, { hiY: Math.min(y1, y2), loY: Math.max(y1, y2) });
      });
      const candles = candleRects.map((r) => {
        const x = Number(r.getAttribute('x') || 0) + Number(r.getAttribute('width') || 0) / 2;
        const y = Number(r.getAttribute('y') || 0);
        const h = Number(r.getAttribute('height') || 0);
        const wk = wickMap.get(Math.round(x)) || { hiY: y, loY: y + h };
        const isUp = r.classList.contains('c-up');
        return { x, hiY: Math.min(y, wk.hiY), loY: Math.max(y + h, wk.loY), midY: y + h / 2, closeY: isUp ? y : y + h, isUp };
      }).sort((a, b) => a.x - b.x);

      // Compute 14/30/50-day Moving Averages & Wilder's RSI(14) directly from candle geometry for Full Annotations
      let rsiSeries = [];
      let latestRsi = null;
      const hasFullIndicators = candles.length >= 16;
      if (hasFullIndicators) {
        const NS = 'http://www.w3.org/2000/svg';
        const fg = document.createElementNS(NS, 'g');
        fg.setAttribute('class', 'chart-full-indicators');
        const addSMA = (period, stroke, width, dash) => {
          if (candles.length < period) return;
          const pts = [];
          let sum = 0;
          for (let i = 0; i < candles.length; i++) {
            sum += candles[i].closeY;
            if (i >= period) sum -= candles[i - period].closeY;
            if (i >= period - 1) pts.push(`${candles[i].x.toFixed(1)},${(sum / period).toFixed(1)}`);
          }
          if (pts.length >= 2) {
            const pl = document.createElementNS(NS, 'polyline');
            pl.setAttribute('points', pts.join(' '));
            pl.setAttribute('fill', 'none');
            pl.setAttribute('stroke', stroke);
            pl.setAttribute('stroke-width', width);
            if (dash) pl.setAttribute('stroke-dasharray', dash);
            pl.setAttribute('opacity', '0.92');
            fg.appendChild(pl);
          }
        };
        // Only draw computed MAs when source SVG lacks them, or layer cleanly in Full Annotations
        const existingPolys = svg.querySelectorAll('polyline.chart-ma-soft').length;
        if (existingPolys === 0) {
          addSMA(14, '#1F6F54', '1.8', '');
          addSMA(30, '#C9A84C', '1.9', '');
          addSMA(50, '#1A2535', '2.0', '5 3');
        }
        svg.appendChild(fg);

        // Compute Wilder's RSI(14) (invert Y because lower SVG Y = higher price)
        const period = 14;
        let avgGain = 0, avgLoss = 0;
        for (let i = 1; i <= period && i < candles.length; i++) {
          const diff = -(candles[i].closeY - candles[i - 1].closeY);
          if (diff > 0) avgGain += diff; else avgLoss += -diff;
        }
        avgGain /= period;
        avgLoss /= period;
        const calcRsi = (g, l) => l === 0 ? 100 : 100 - (100 / (1 + g / l));
        if (candles.length > period) {
          rsiSeries.push({ x: candles[period].x, val: calcRsi(avgGain, avgLoss) });
          for (let i = period + 1; i < candles.length; i++) {
            const diff = -(candles[i].closeY - candles[i - 1].closeY);
            const g = diff > 0 ? diff : 0;
            const l = diff < 0 ? -diff : 0;
            avgGain = (avgGain * (period - 1) + g) / period;
            avgLoss = (avgLoss * (period - 1) + l) / period;
            rsiSeries.push({ x: candles[i].x, val: calcRsi(avgGain, avgLoss) });
          }
          latestRsi = Math.round(rsiSeries[rsiSeries.length - 1].val);
        }
      }

      // Quantitative chart-pattern detector (SVG Y decreases as price increases)
      function detectChartPattern(cs, lvls) {
        if (cs.length < 18) return null;
        const win = cs.slice(-65);
        const minY = Math.min(...win.map((c) => c.hiY));
        const maxY = Math.max(...win.map((c) => c.loY));
        const spanY = Math.max(10, maxY - minY);
        const swingHighs = [];
        const swingLows = [];
        const k = 3;
        for (let i = k; i < win.length - k; i++) {
          const slice = win.slice(i - k, i + k + 1);
          if (win[i].hiY <= Math.min(...slice.map((c) => c.hiY))) swingHighs.push(win[i]);
          if (win[i].loY >= Math.max(...slice.map((c) => c.loY))) swingLows.push(win[i]);
        }
        const fitLine = (pts) => {
          if (pts.length < 2) return null;
          const n = pts.length;
          const mx = pts.reduce((a, p) => a + p.x, 0) / n;
          const my = pts.reduce((a, p) => a + p.y, 0) / n;
          let num = 0, den = 0;
          for (const p of pts) { num += (p.x - mx) * (p.y - my); den += (p.x - mx) ** 2; }
          const slope = den > 1 ? num / den : 0;
          const intercept = my - slope * mx;
          const x1 = win[0].x, x2 = win[win.length - 1].x;
          return { x1, y1: slope * x1 + intercept, x2, y2: slope * x2 + intercept, slope };
        };
        const hiPts = swingHighs.slice(-4).map((c) => ({ x: c.x, y: c.hiY }));
        const loPts = swingLows.slice(-4).map((c) => ({ x: c.x, y: c.loY }));
        const upperLine = fitLine(hiPts);
        const lowerLine = fitLine(loPts);

        // Remember SVG Y is inverted: positive slope = falling price, negative slope = rising price
        const hiPriceSlope = upperLine ? -upperLine.slope * (win[win.length - 1].x - win[0].x) / spanY : 0;
        const loPriceSlope = lowerLine ? -lowerLine.slope * (win[win.length - 1].x - win[0].x) / spanY : 0;

        const recent14 = win.slice(-14);
        const recSpan = Math.max(...recent14.map((c) => c.loY)) - Math.min(...recent14.map((c) => c.hiY));
        const compression = recSpan / spanY;

        let name = 'Range-Bound Channel';
        let bias = 'Neutral / Watch';
        let biasCls = 'is-neutral';
        let desc = 'Price is rotating between established horizontal support and resistance without a confirmed breakout yet.';

        const last2Lows = loPts.slice(-2);
        const last2Highs = hiPts.slice(-2);
        const isDoubleBottom = last2Lows.length === 2 && Math.abs(last2Lows[0].y - last2Lows[1].y) / spanY < 0.06 && (last2Lows[1].x - last2Lows[0].x) > 45;
        const isDoubleTop = last2Highs.length === 2 && Math.abs(last2Highs[0].y - last2Highs[1].y) / spanY < 0.06 && (last2Highs[1].x - last2Highs[0].x) > 45;

        if (compression < 0.28) {
          name = 'Tight Consolidation Box';
          bias = 'Coiling for Breakout';
          biasCls = 'is-neutral';
          desc = `The last 14 sessions compressed into ${(compression * 100).toFixed(0)}% of the recent price range. Tight boxes typically resolve with a sharp directional move once either boundary breaks on volume.`;
        } else if (isDoubleBottom && win[win.length - 1].midY < last2Lows[1].y - spanY * 0.08) {
          name = 'Double Bottom / Floor Base';
          bias = 'Bullish Base Watch';
          biasCls = 'is-bull';
          desc = 'Two separate swing lows held nearly the same horizontal floor, suggesting buyers are defending demand at support. Needs a close above interim resistance to confirm.';
        } else if (isDoubleTop && win[win.length - 1].midY > last2Highs[1].y + spanY * 0.08) {
          name = 'Double Top / Ceiling Rejection';
          bias = 'Bearish Caution';
          biasCls = 'is-bear';
          desc = 'Two rallies stalled near the same resistance ceiling, signaling supply overhead. Watch support closely for breakdown risk.';
        } else if (hiPriceSlope < -0.18 && Math.abs(loPriceSlope) <= 0.14) {
          name = 'Descending Triangle';
          bias = 'Bearish Compression';
          biasCls = 'is-bear';
          desc = 'Lower highs are pressing down against a flat support shelf. A clean close below support confirms continuation lower; reclaiming the upper trendline negates it.';
        } else if (loPriceSlope > 0.18 && Math.abs(hiPriceSlope) <= 0.14) {
          name = 'Ascending Triangle';
          bias = 'Bullish Compression';
          biasCls = 'is-bull';
          desc = 'Higher lows are building pressure beneath a flat resistance ceiling. A volume breakout above resistance confirms upward continuation.';
        } else if (hiPriceSlope < -0.14 && loPriceSlope > 0.14) {
          name = 'Symmetrical Triangle / Wedge';
          bias = 'Volatility Squeeze';
          biasCls = 'is-neutral';
          desc = 'Lower highs and higher lows are converging into an apex. Wait for a confirmed break outside the converging trendlines before committing direction.';
        } else if (hiPriceSlope < -0.16 && loPriceSlope < -0.12) {
          name = 'Descending Channel (Lower Highs)';
          bias = 'Downtrend Structure';
          biasCls = 'is-bear';
          desc = 'Both swing highs and swing lows are stepping downward inside a falling channel. Rallies toward the upper channel line face supply until structure breaks higher.';
        } else if (hiPriceSlope > 0.16 && loPriceSlope > 0.12) {
          name = 'Ascending Channel (Higher Lows)';
          bias = 'Uptrend Structure';
          biasCls = 'is-bull';
          desc = 'Swing highs and swing lows are stepping upward consistently. Pullbacks toward the lower channel line have attracted buyers.';
        }

        const topLv = lvls.length ? lvls[0] : null;
        const botLv = lvls.length ? lvls[lvls.length - 1] : null;
        return { name, bias, biasCls, desc, upperLine, lowerLine, hiPts, loPts, topLv, botLv, recent14 };
      }

      const pattern = detectChartPattern(candles, levelPairs);
      if (pattern) {
        const NS = 'http://www.w3.org/2000/svg';
        const pg = document.createElementNS(NS, 'g');
        pg.setAttribute('class', 'chart-pattern-overlay');
        if (pattern.upperLine) {
          const u = document.createElementNS(NS, 'line');
          u.setAttribute('x1', pattern.upperLine.x1.toFixed(1));
          u.setAttribute('y1', Math.max(24, Math.min(376, pattern.upperLine.y1)).toFixed(1));
          u.setAttribute('x2', pattern.upperLine.x2.toFixed(1));
          u.setAttribute('y2', Math.max(24, Math.min(376, pattern.upperLine.y2)).toFixed(1));
          u.setAttribute('stroke', '#1A2535');
          u.setAttribute('stroke-width', '2.2');
          u.setAttribute('stroke-dasharray', '6 4');
          pg.appendChild(u);
        }
        if (pattern.lowerLine) {
          const l = document.createElementNS(NS, 'line');
          l.setAttribute('x1', pattern.lowerLine.x1.toFixed(1));
          l.setAttribute('y1', Math.max(24, Math.min(376, pattern.lowerLine.y1)).toFixed(1));
          l.setAttribute('x2', pattern.lowerLine.x2.toFixed(1));
          l.setAttribute('y2', Math.max(24, Math.min(376, pattern.lowerLine.y2)).toFixed(1));
          l.setAttribute('stroke', '#C9A84C');
          l.setAttribute('stroke-width', '2.2');
          l.setAttribute('stroke-dasharray', '6 4');
          pg.appendChild(l);
        }
        [...pattern.hiPts, ...pattern.loPts].forEach((pt, idx) => {
          const c = document.createElementNS(NS, 'circle');
          c.setAttribute('cx', pt.x.toFixed(1));
          c.setAttribute('cy', pt.y.toFixed(1));
          c.setAttribute('r', '4');
          c.setAttribute('fill', idx < pattern.hiPts.length ? '#1A2535' : '#C9A84C');
          c.setAttribute('stroke', '#FDFBF7');
          c.setAttribute('stroke-width', '1.4');
          pg.appendChild(c);
        });
        svg.appendChild(pg);
      }

      const origVB = (svg.getAttribute('viewBox') || '0 0 760 400').split(/\s+/).map(Number);
      // Scrub personal "your " / "(mine)" phrasing from right-edge level labels & store original x coords
      rTexts.forEach((tx) => {
        tx.dataset.origX = tx.getAttribute('x') || '616';
        tx.childNodes.forEach((nd) => {
          if (nd.nodeType === 3 && /\byour\s+|\(mine\)/i.test(nd.nodeValue)) {
            nd.nodeValue = nd.nodeValue.replace(/\byour\s+/gi, '').replace(/\s*\(mine\)/gi, '');
          }
        });
      });
      levelPairs.forEach((lv) => {
        lv.label = lv.label.replace(/\byour\s+/gi, '').replace(/\s*\(mine\)/gi, '').trim();
        if (lv.line) lv.line.dataset.origX2 = lv.line.getAttribute('x2') || '610';
      });

      function applyZoom(rangeKey) {
        if (rangeKey === 'full' || candles.length < 28) {
          svg.setAttribute('viewBox', origVB.join(' '));
          rTexts.forEach((tx) => tx.setAttribute('x', tx.dataset.origX || '616'));
          levelPairs.forEach((lv) => { if (lv.line && lv.line.dataset.origX2) lv.line.setAttribute('x2', lv.line.dataset.origX2); });
          return;
        }
        const isDesktop = window.innerWidth > 720;
        const count = rangeKey === '1m' ? (isDesktop ? 42 : 24) : 64;
        const slice = candles.slice(-Math.min(count, candles.length));
        const lastX = slice[slice.length - 1].x;
        let xMin = Math.max(0, slice[0].x - 24);
        const visible = candles.filter((c) => c.x >= xMin - 2 && c.x <= lastX + 4);
        const visLabelYs = (kept.length ? kept : levelPairs).map((k) => k.y);
        const yMin = Math.max(0, Math.min(...visible.map((c) => c.hiY)) - 26);
        const maxCandleLo = Math.max(...visible.map((c) => c.loY));
        const maxLabelY = visLabelYs.length ? Math.max(...visLabelYs.filter((y) => y <= maxCandleLo + 45)) : maxCandleLo;
        const yMax = Math.min(origVB[3], Math.max(maxCandleLo + 24, maxLabelY + 18));
        const vbH = Math.max(130, yMax - yMin);
        const labelPad = 118;
        let labelX = lastX + 14;
        let xMax = labelX + labelPad;
        // On desktop, match the wide container aspect ratio (~2.15) by expanding cleanly across the full card width
        if (isDesktop) {
          const targetW = Math.min(origVB[2], vbH * 2.18);
          if ((xMax - xMin) < targetW) {
            const need = targetW - (xMax - xMin);
            const takeLeft = Math.min(xMin, need * 0.65);
            xMin = Math.max(0, xMin - takeLeft);
            xMax = Math.min(origVB[2], xMin + targetW);
            labelX = xMax - labelPad;
          }
        }
        rTexts.forEach((tx) => tx.setAttribute('x', labelX.toFixed(1)));
        levelPairs.forEach((lv) => { if (lv.line) lv.line.setAttribute('x2', (labelX - 6).toFixed(1)); });
        svg.setAttribute('viewBox', `${xMin.toFixed(1)} ${yMin.toFixed(1)} ${Math.max(180, xMax - xMin).toFixed(1)} ${vbH.toFixed(1)}`);
      }

      const plot = document.createElement('div');
      plot.className = 'chart-plot';
      svg.parentNode.insertBefore(plot, svg);
      plot.appendChild(svg);

      const hasZoom = candles.length >= 30;
      const defaultZoom = hasZoom && candles.length > 75 ? '3m' : 'full';
      const hd = document.createElement('div');
      hd.className = 'chart-hd';
      hd.innerHTML = `<div class="chart-hd-left">
          <div class="chart-hd-top">
            ${tickerSym ? `<span class="chart-tk-badge">${escH(tickerSym)}</span>` : ''}
            <span class="chart-sub">Daily Price Action${latestCloseStr ? ' · Latest Close ' + escH(latestCloseStr) : ''}</span>
          </div>
          <h4 class="chart-takeaway">${escH(takeaway)}</h4>
        </div>
        <div class="chart-toolbar">
          ${hasZoom ? `<div class="chart-zoom-grp" role="group" aria-label="Chart zoom">
            <button type="button" class="chart-zoom-btn${defaultZoom === '1m' ? ' on' : ''}" data-zoom="1m">1M Zoom</button>
            <button type="button" class="chart-zoom-btn${defaultZoom === '3m' ? ' on' : ''}" data-zoom="3m">3M</button>
            <button type="button" class="chart-zoom-btn${defaultZoom === 'full' ? ' on' : ''}" data-zoom="full">Full</button>
          </div>` : ''}
          <div class="chart-controls" role="group" aria-label="Chart view mode">
            <button type="button" class="chart-btn on" data-mode="clean">Clean View</button>
            ${pattern ? `<button type="button" class="chart-btn" data-mode="pattern">Chart Pattern</button>` : ''}
            ${(noiseCount > 0 || hasFullIndicators) ? `<button type="button" class="chart-btn" data-mode="full">Full Annotations</button>` : ''}
          </div>
        </div>`;
      fig.insertBefore(hd, plot);

      if (hasZoom) {
        applyZoom(defaultZoom);
        hd.querySelectorAll('.chart-zoom-btn').forEach((btn) => {
          btn.onclick = () => {
            applyZoom(btn.dataset.zoom);
            hd.querySelectorAll('.chart-zoom-btn').forEach((b) => b.classList.toggle('on', b === btn));
          };
        });
      }

      hd.querySelectorAll('.chart-btn').forEach((btn) => {
        btn.onclick = () => {
          const mode = btn.dataset.mode;
          fig.classList.toggle('chart-clean', mode === 'clean');
          fig.classList.toggle('chart-pattern-on', mode === 'pattern');
          fig.classList.toggle('chart-full-on', mode === 'full');
          hd.querySelectorAll('.chart-btn').forEach((b) => b.classList.toggle('on', b === btn));
        };
      });

      if (rsiSeries.length >= 4) {
        const RW = 760, RH = 92, rPadL = 12, rPadR = 44, rPadT = 10, rPadB = 12;
        const rxMin = rsiSeries[0].x, rxMax = Math.max(rxMin + 10, rsiSeries[rsiSeries.length - 1].x);
        const rxOf = (x) => rPadL + ((x - rxMin) / (rxMax - rxMin)) * (RW - rPadL - rPadR);
        const ryOf = (v) => rPadT + ((100 - v) / 100) * (RH - rPadT - rPadB);
        const rPts = rsiSeries.map((p) => `${rxOf(p.x).toFixed(1)},${ryOf(p.val).toFixed(1)}`).join(' ');
        const rsiCls = latestRsi >= 70 ? 'is-ob' : latestRsi <= 30 ? 'is-os' : 'is-mid';
        const rsiState = latestRsi >= 70 ? 'Overbought' : latestRsi <= 30 ? 'Oversold' : 'Neutral';
        const rsiEl = document.createElement('div');
        rsiEl.className = 'chart-rsi-panel';
        rsiEl.innerHTML = `<div class="chart-ind-legend">
            <div class="chart-ind-items">
              <span class="chart-ind-item"><span class="chart-ind-swatch" style="background:#1F6F54"></span>14-MA</span>
              <span class="chart-ind-item"><span class="chart-ind-swatch" style="background:#C9A84C"></span>30-MA</span>
              <span class="chart-ind-item"><span class="chart-ind-swatch" style="background:transparent;border-top:2.5px dashed #1A2535;height:0"></span>50-MA</span>
            </div>
            <span class="chart-rsi-badge ${rsiCls}">RSI(14): ${latestRsi} · ${rsiState}</span>
          </div>
          <svg viewBox="0 0 ${RW} ${RH}" role="img" aria-label="14-day Relative Strength Index" xmlns="http://www.w3.org/2000/svg">
            <rect x="${rPadL}" y="${ryOf(100).toFixed(1)}" width="${RW - rPadL - rPadR}" height="${(ryOf(70) - ryOf(100)).toFixed(1)}" fill="rgba(158,42,43,0.08)"/>
            <rect x="${rPadL}" y="${ryOf(30).toFixed(1)}" width="${RW - rPadL - rPadR}" height="${(ryOf(0) - ryOf(30)).toFixed(1)}" fill="rgba(31,111,84,0.08)"/>
            <line x1="${rPadL}" y1="${ryOf(70).toFixed(1)}" x2="${RW - rPadR}" y2="${ryOf(70).toFixed(1)}" stroke="#9E2A2B" stroke-width="1" stroke-dasharray="3 3"/>
            <line x1="${rPadL}" y1="${ryOf(50).toFixed(1)}" x2="${RW - rPadR}" y2="${ryOf(50).toFixed(1)}" stroke="#DED4C2" stroke-width="1"/>
            <line x1="${rPadL}" y1="${ryOf(30).toFixed(1)}" x2="${RW - rPadR}" y2="${ryOf(30).toFixed(1)}" stroke="#1F6F54" stroke-width="1" stroke-dasharray="3 3"/>
            <text x="${RW - rPadR + 6}" y="${(ryOf(70) + 3.5).toFixed(1)}" fill="#9E2A2B" font-family="Onest, sans-serif" font-size="10" font-weight="700">70</text>
            <text x="${RW - rPadR + 6}" y="${(ryOf(50) + 3.5).toFixed(1)}" fill="#675D4F" font-family="Onest, sans-serif" font-size="9.5">50</text>
            <text x="${RW - rPadR + 6}" y="${(ryOf(30) + 3.5).toFixed(1)}" fill="#1F6F54" font-family="Onest, sans-serif" font-size="10" font-weight="700">30</text>
            <polyline points="${rPts}" fill="none" stroke="#1A2535" stroke-width="2"/>
            <circle cx="${rxOf(rsiSeries[rsiSeries.length - 1].x).toFixed(1)}" cy="${ryOf(rsiSeries[rsiSeries.length - 1].val).toFixed(1)}" r="3.8" fill="#C9A84C" stroke="#141D29" stroke-width="1.2"/>
          </svg>`;
        fig.appendChild(rsiEl);
      }

      if (pattern) {
        const patEl = document.createElement('div');
        patEl.className = 'chart-pattern-panel';
        patEl.innerHTML = `<div class="chart-pat-top">
            <h5 class="chart-pat-name">Recognized Pattern: ${escH(pattern.name)}</h5>
            <span class="chart-pat-bias ${pattern.biasCls}">${escH(pattern.bias)}</span>
          </div>
          <p class="chart-pat-desc">${escH(pattern.desc)}</p>
          <div class="chart-pat-lvls">
            ${pattern.topLv ? `<span>Breakout / Resistance: <strong>${escH(pattern.topLv.price)}</strong> (${escH(pattern.topLv.label)})</span>` : ''}
            ${pattern.botLv ? `<span>Support / Floor: <strong>${escH(pattern.botLv.price)}</strong> (${escH(pattern.botLv.label)})</span>` : ''}
            <span>Overlay: <strong>Navy</strong> upper trend · <strong>Gold</strong> lower trend</span>
          </div>`;
        fig.appendChild(patEl);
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

    const cleanBriefHtml = (html) => html
      .replace(/\bYour\s+(rungs|ladder|1\.\d+|0\.\d+|2\.\d+|fib)/g, 'The $1')
      .replace(/\byour\s+(rungs|ladder|1\.\d+|0\.\d+|2\.\d+|fib)/gi, 'the $1');

    const startsOtherTicker = (node) => {
      if (!node || node.tagName !== 'P') return false;
      const raw = node.textContent.replace(/\s+/g, ' ').trim();
      const lead = raw.match(/^([A-Z]{2,5})\s+\$[\d,.]+/);
      if (lead && lead[1] !== sym) return true;
      const firstStrong = node.querySelector('strong:first-child');
      if (firstStrong) {
        const st = firstStrong.textContent.replace(/\s+/g, ' ').trim();
        const m = st.match(/^([A-Z]{2,5})(?:\s+\$|\s+and\s+[A-Z]{2,5}|\s*[:(—–-])/);
        if (m && m[1] !== sym) return true;
      }
      return false;
    };

    for (const [x, , d] of reports.slice(0, 20)) {
      if (latestBrief && companyWatch) break;
      const b = parse(d.html);
      for (const h4 of b.querySelectorAll('h4')) {
        const txt = h4.textContent.replace(/\s+/g, ' ').trim();
        // Dedicated ticker card heading: "NVDA $134.85 (−1.3%) · ..."
        if (!latestBrief && new RegExp('^' + sym + '\\s+\\$', 'i').test(txt)) {
          let n = h4.nextElementSibling, htmlBuf = '';
          while (n && !/^H[1-4]$/.test(n.tagName)) {
            if (startsOtherTicker(n)) break;
            if (n.tagName !== 'FIGURE' && n.tagName !== 'SVG' && n.tagName !== 'TABLE') htmlBuf += n.outerHTML;
            n = n.nextElementSibling;
          }
          if (htmlBuf.trim()) {
            latestBrief = { date: x.date, docId: x.id, docTitle: cleanTitle(x.title), heading: txt.replace(new RegExp('\\s*' + sym + '$'), '').trim(), html: cleanBriefHtml(htmlBuf) };
          }
        }
        // Company watch block: "NVDA and ANT: company watch"
        if (!companyWatch && /company watch/i.test(txt) && new RegExp('\\b' + sym + '\\b', 'i').test(txt)) {
          let n = h4.nextElementSibling, htmlBuf = '', capturing = false;
          while (n && !/^H[1-4]$/.test(n.tagName)) {
            if (n.tagName === 'P' && n.querySelector('strong') && n.textContent.trim().length <= 12) {
              capturing = n.textContent.trim().toUpperCase() === sym;
            } else if (capturing) {
              if (startsOtherTicker(n)) break;
              htmlBuf += n.outerHTML;
            }
            n = n.nextElementSibling;
          }
          if (htmlBuf.trim()) {
            companyWatch = { date: x.date, docId: x.id, html: cleanBriefHtml(htmlBuf) };
          }
        }
      }
      // Fallback: standalone bold-lead ticker paragraph (e.g. "<p><strong>AMZN $270.02 (−1.5% wk).</strong> ...</p>")
      if (!latestBrief) {
        for (const p of b.querySelectorAll('p')) {
          const firstStrong = p.querySelector('strong:first-child');
          if (!firstStrong) continue;
          const st = firstStrong.textContent.replace(/\s+/g, ' ').trim();
          if (new RegExp('^' + sym + '\\s+\\$[\\d,.]+', 'i').test(st) && !/\band\s+[A-Z]{2,5}\s+\$/i.test(st)) {
            latestBrief = { date: x.date, docId: x.id, docTitle: cleanTitle(x.title), heading: st, html: cleanBriefHtml(p.outerHTML) };
            break;
          }
        }
      }
    }

    let latestEarnings = null;
    if (earn && earn.length) {
      const [ex, , ed] = earn[0];
      const vis = buildEarningsVisual(ed.html, false);
      if (vis) {
        latestEarnings = {
          date: ex.date,
          docId: ex.id,
          title: cleanTitle(ex.title),
          html: vis.html,
          chartRead: vis.chartRead,
          changeRead: vis.changeRead,
          outlookLbl: vis.outlookLbl,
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
        let n = h4.nextElementSibling, parts = [];
        while (n && !/^H[1-4]$/.test(n.tagName)) {
          if (n.tagName === 'P') {
            const t = n.textContent.replace(/\s+/g, ' ').trim();
            if (t.length > 15 && parts.length < 2) parts.push(`<p>${escH(cleanSummary(t, 210))}</p>`);
          } else if (n.tagName === 'UL' && parts.length < 2) {
            const items = [...n.querySelectorAll('li')].slice(0, 3).map((li) => `<li>${escH(cleanSummary(li.textContent.replace(/\s+/g, ' ').trim(), 130))}</li>`).join('');
            if (items) parts.push(`<ul>${items}</ul>`);
          }
          n = n.nextElementSibling;
        }
        const htmlBuf = parts.join('');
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
    const myHash = location.hash;
    markNav('');
    $('#view').innerHTML = `<div class="sub-wrap"><p class="crumb"><a href="#/">Overview</a> / Companies</p><h1 class="page-h1">${escH(sym)}</h1><p class="busy">Loading price data, visual earnings, and trade analysis for ${escH(sym)}…</p></div>`;

    const re = new RegExp('(^|[^A-Za-z0-9$])' + sym.replace('.', '\\.') + '(?![A-Za-z0-9])');
    const parse = (html) => new DOMParser().parseFromString(html, 'text/html').body;

    // Fast-load core documents first (<150ms) instead of blocking on all 238 JSONs
    const fastMeta = [
      ...bySection('Daily Reports').slice(0, 4),
      ...bySection('Weekly Reports').slice(0, 2),
      ...bySection('Watchlist & Levels').filter((x) => /levels/i.test(x.id)).slice(0, 2),
      ...bySection('Earnings').filter((x) => new RegExp('^' + sym + '\\b').test(x.title)),
      ...bySection('Fib Library'),
    ];
    const seenMeta = new Set();
    const uniqueFast = fastMeta.filter((x) => { if (seenMeta.has(x.id)) return false; seenMeta.add(x.id); return true; });
    const [fastLoaded, thData] = await Promise.all([
      Promise.all(uniqueFast.map((x) => getDoc(x.id).then((d) => [x, d.html.replace(/<[^>]+>/g, ' '), d]).catch(() => null))),
      loadThemes(),
    ]);
    if (location.hash !== myHash) return;
    const fastAll = fastLoaded.filter(Boolean);

    const snap = extractTickerSnapshot(sym, fastAll);
    const earn = fastAll.filter(([x]) => x.section === 'Earnings' && new RegExp('^' + sym + '\\b').test(x.title)).sort((a, b) => (b[0].date || '').localeCompare(a[0].date || ''));
    const analysis = extractCompanyAnalysis(sym, fastAll, earn);

    let levels = '', chart = '';
    for (const [x, , d] of fastAll.filter(([x]) => x.section === 'Fib Library')) {
      const b = parse(d.html);
      for (const hd of b.querySelectorAll('h3,h4')) {
        if (!new RegExp('^' + sym + '\\b').test(hd.textContent.trim())) continue;
        let n = hd.nextElementSibling, buf = '';
        while (n && !/^H[1-4]$/.test(n.tagName)) { buf += n.outerHTML; n = n.nextElementSibling; }
        levels += `<h3>${escH(hd.textContent)}</h3>${buf}`;
      }
    }

    const findChartIn = (docsArr) => {
      const dated = docsArr.filter(([x]) => x.date).sort((a, b) => b[0].date.localeCompare(a[0].date));
      const chartRe = new RegExp('<figure class="chart"><svg[^>]*data-ticker="' + sym + '"[\\s\\S]*?</svg></figure>');
      for (const [x, , d] of dated) {
        const m = d.html.match(chartRe);
        if (m) return `${m[0]}<p class="lead" style="font-size:.86rem">Chart from <a href="#/doc/${x.id}">${escH(cleanTitle(x.title))}</a></p>`;
      }
      return '';
    };
    chart = findChartIn(fastAll);

    const earnHtml = earn.length ? `<h2 class="sec-h2" style="margin-top:34px">All Earnings Breakdowns</h2><div class="list" style="margin-top:12px">${earn.map(([x]) => rowHTML(x, false)).join('')}</div>` : '';
    const matchedThemes = (thData.themes || []).filter((th) => th.tickers.includes(sym));
    const latestDateStr = snap.asOf ? fmt(snap.asOf) : (earn[0]?.[0]?.date ? fmt(earn[0][0].date) : '');

    const pctClass = (v) => !v ? '' : v.startsWith('+') ? 'is-good' : (v.startsWith('−') || v.startsWith('-')) ? 'is-bad' : '';
    const pillClass = (v) => !v ? 'is-flat' : v.startsWith('+') ? 'is-up' : (v.startsWith('−') || v.startsWith('-')) ? 'is-dn' : 'is-flat';
    const parseVal = (s) => { const v = parseFloat((s || '').replace(/[^0-9.]/g, '')); return Number.isFinite(v) ? v : null; };
    const priceNum = parseVal(snap.price);
    const suppNum = parseVal(snap.supp);
    const resNum = parseVal(snap.res);
    const rsiNum = parseVal(snap.rsi);
    const maCls = (maStr) => {
      const m = parseVal(maStr);
      if (priceNum === null || m === null) return '';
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

    // Build visual Support-to-Resistance Range Bar + Trade & Technical Analysis Card for EVERY company
    let rangeBarHtml = '';
    if (priceNum !== null && suppNum !== null && resNum !== null && resNum > suppNum) {
      const posPct = Math.max(2, Math.min(98, ((priceNum - suppNum) / (resNum - suppNum)) * 100));
      const toSupp = (((priceNum - suppNum) / priceNum) * 100).toFixed(1);
      const toRes = (((resNum - priceNum) / priceNum) * 100).toFixed(1);
      rangeBarHtml = `<div class="trade-range-box">
        <div class="trade-range-top">
          <span>Support <strong>${escH(snap.supp)}</strong> (−${toSupp}%)</span>
          <span>Price <strong>${escH(snap.price)}</strong></span>
          <span>Resistance <strong>${escH(snap.res)}</strong> (+${toRes}%)</span>
        </div>
        <div class="trade-range-track">
          <span class="trade-range-fill" style="width:${posPct.toFixed(1)}%"></span>
          <span class="trade-range-dot" style="left:${posPct.toFixed(1)}%" title="${escH(snap.price)}"></span>
        </div>
      </div>`;
    }

    const maNums = [
      ['14-day', parseVal(snap.ma14)],
      ['30-day', parseVal(snap.ma30)],
      ['50-day', parseVal(snap.ma50)],
      ['200-day', parseVal(snap.ma200)],
    ].filter(([, v]) => v !== null);
    const aboveCount = priceNum !== null ? maNums.filter(([, v]) => priceNum >= v).length : 0;
    const rsiRead = rsiNum === null ? '' : rsiNum < 35 ? `RSI ${rsiNum.toFixed(0)} (oversold)` : rsiNum > 68 ? `RSI ${rsiNum.toFixed(0)} (stretched)` : `RSI ${rsiNum.toFixed(0)} (neutral momentum)`;
    const structSummary = maNums.length && priceNum !== null
      ? `Trading above <strong>${aboveCount} of ${maNums.length}</strong> key moving averages${snap.trend ? ` (${escH(snap.trend)} trend)` : ''}${rsiRead ? ` · ${rsiRead}` : ''}${snap.atr ? ` · Daily ATR ${escH(snap.atr)}` : ''}.`
      : '';

    const analysisCards = [];
    const hasTradeData = !!(analysis.latestBrief || analysis.companyWatch || rangeBarHtml || structSummary || analysis.latestEarnings?.chartRead || analysis.latestEarnings?.changeRead);
    if (hasTradeData) {
      const briefDate = analysis.latestBrief?.date || analysis.companyWatch?.date || snap.asOf || analysis.latestEarnings?.date;
      const briefDocId = analysis.latestBrief?.docId || analysis.companyWatch?.docId || snap.sourceId || analysis.latestEarnings?.docId;
      analysisCards.push(`<article class="tk-analysis-card">
        <div class="tk-analysis-hd">
          <h3 class="tk-analysis-title">Trade &amp; Technical Analysis</h3>
          ${briefDate ? `<span class="tk-contract-meta">${fmt(briefDate)}</span>` : ''}
        </div>
        <div class="tk-analysis-body">
          ${rangeBarHtml}
          ${structSummary ? `<p style="margin:0 0 10px">${structSummary}</p>` : ''}
          ${analysis.latestBrief ? analysis.latestBrief.html : ''}
          ${analysis.companyWatch ? `<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border)"><strong>Company Watch (${fmt(analysis.companyWatch.date)}):</strong>${analysis.companyWatch.html}</div>` : ''}
          ${analysis.latestEarnings?.chartRead ? `<div class="earn-note-box is-driver" style="margin-top:10px"><strong>Chart &amp; Price Structure</strong>${escH(analysis.latestEarnings.chartRead)}</div>` : ''}
          ${analysis.latestEarnings?.changeRead ? `<div class="earn-note-box is-risk" style="margin-top:8px"><strong>What Would Change This Read</strong>${escH(analysis.latestEarnings.changeRead)}</div>` : ''}
        </div>
        ${briefDocId ? `<div class="tk-analysis-foot">
          <span>Source: Market Desk Levels &amp; Reports</span>
          <a href="#/doc/${briefDocId}">Read source report →</a>
        </div>` : ''}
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

    const themeContextHtml = matchedThemes.length ? `
      <div class="sec-head" style="margin-top:34px;margin-bottom:14px">
        <div>
          <span class="kicker">Theme Context</span>
          <h2 class="sec-h2">Where ${escH(sym)} Fits in Our Research</h2>
        </div>
        <a class="sec-link" href="#/themes">All Investment Themes →</a>
      </div>
      <div class="themes-grid themes-grid-detailed${matchedThemes.length === 1 ? ' is-single' : ''}">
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
                <span><strong id="tk-hits-count">…</strong> Research Notes</span>
                <span><strong>${earn.length}</strong> Earnings Breakdown${earn.length === 1 ? '' : 's'}</span>
                ${snap.trend ? `<span>Trend <strong>${escH(snap.trend)}</strong></span>` : ''}
                ${snap.rsi ? `<span>RSI <strong>${escH(snap.rsi)}</strong></span>` : ''}
              </div>
              ${matchedThemes.length ? `<div class="dossier-themes">${matchedThemes.map((th) => `<a class="dossier-theme-tag" href="#/themes">Theme: ${escH(th.name)}</a>`).join('')}</div>` : ''}
            </div>
            <a class="ds-btn-primary" href="#/doc/watchlist">View full watchlist <span aria-hidden="true">→</span></a>
          </div>
        </div>
      </section>
      <div class="sub-wrap" style="padding-top:24px">
        ${perfKpiHtml}
        ${maStripHtml}
        ${analysisSectionHtml}
        <div id="tk-chart-slot">${chart}</div>
        <div id="tk-contracts-slot">
          <div class="sec-head" style="margin-top:28px;margin-bottom:8px">
            <div>
              <span class="kicker">Options Research</span>
              <h2 class="sec-h2">${escH(sym)} Option Contracts &amp; Structure</h2>
            </div>
            <a class="sec-link" href="#/doc/options-playbook">Options Playbook →</a>
          </div>
          <p class="busy" style="margin:10px 0">Scanning session reports for ${escH(sym)} option contracts…</p>
        </div>
        ${themeContextHtml}
        ${earnHtml}
        ${levels ? `<h2 class="sec-h2" style="margin-top:34px">Key Levels</h2><article class="doc">${levels}</article>` : ''}
        <h2 class="sec-h2" style="margin-top:34px">Recent Coverage</h2>
        <div id="tk-coverage-slot"><p class="busy" style="margin:10px 0">Loading full archive coverage…</p></div>
      </div>`;
    document.title = (snap.price ? `${sym} ${snap.price} · ` : `${sym} · `) + 'Market Desk';
    enhanceCharts();
    enhanceTables();
    window.scrollTo(0, 0);

    // Background hydration for full archive (older charts, option contracts, and recent coverage)
    loadAll().then((all) => {
      if (location.hash !== myHash) return;
      if (!chart) {
        const deepChart = findChartIn(all);
        const chartSlot = document.getElementById('tk-chart-slot');
        if (deepChart && chartSlot) {
          chartSlot.innerHTML = deepChart;
          enhanceCharts();
        }
      }
      const contracts = extractOptionContracts(sym, all);
      const contractsSlot = document.getElementById('tk-contracts-slot');
      if (contractsSlot) {
        contractsSlot.innerHTML = `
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
      }
      const hits = all.filter(([x, text]) => x.section !== 'Scorecard' && (re.test(x.title) || re.test(text))).sort((a, b) => (b[0].date || '').localeCompare(a[0].date || ''));
      const hitsCountEl = document.getElementById('tk-hits-count');
      if (hitsCountEl) hitsCountEl.textContent = String(hits.length);
      const cleanProseSnip = (x, d) => {
        if (x.summary && !/\$[\d.]+\s*close/i.test(x.summary)) return escH(cleanSummary(x.summary, 165));
        const b = parse(d.html);
        b.querySelectorAll('table, svg, figure, pre').forEach((el) => el.remove());
        const ps = [...b.querySelectorAll('p, li')].map((el) => el.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t.length > 30 && re.test(t));
        return ps.length ? escH(cleanSummary(ps[0], 165)) : '';
      };
      const covSlot = document.getElementById('tk-coverage-slot');
      if (covSlot) {
        covSlot.innerHTML = hits.length
          ? `<div class="list" style="margin-top:12px">${hits.slice(0, 15).map(([x, , d]) => { const sn = cleanProseSnip(x, d); return `<a class="row" href="#/doc/${x.id}"><span class="d">${fmt(x.date)}</span><span class="tt"><span class="tag">${escH(x.section)}</span>${escH(cleanTitle(x.title))}</span>${sn ? `<span class="sm">${sn}</span>` : ''}</a>`; }).join('')}</div>`
          : '<p class="empty">No notes mention it yet.</p>';
      }
    }).catch(() => {});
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
    else if (h === 's/daily-reports') dailyReportsPage().catch(err);
    else if (h === 's/earnings') earningsHubPage().catch(err);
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
