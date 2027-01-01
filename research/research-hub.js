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

  // Parse themes.json into structured actionable theme cards + active desk stance
  async function loadThemes() {
    if (themesParsed) return themesParsed;
    try {
      const d = await getDoc('themes');
      const dom = new DOMParser().parseFromString(d.html, 'text/html');
      const themes = [];
      const h3 = dom.querySelector('#theme-map');
      const tbl = h3 ? h3.nextElementSibling?.querySelector('table') : dom.querySelector('table');
      const stopWords = ['AI', 'ETF', 'US', 'UK', 'EU', 'FED', 'YTD', 'QOQ', 'YOY', 'PUT', 'SIDE', 'HURT', 'RSI', 'EMA', 'SMA', 'FIB', 'CPI', 'PPI', 'GDP', 'FOMC', 'API', 'EPS', 'PE', 'IV', 'OI', 'DTE', 'MD', 'FT', 'AP', 'WSJ', 'NYT', 'SOX', 'WTI', 'CEO', 'IPO', 'SEC', 'USD', 'DEC', 'NOV', 'OCT', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP'];
      const extractTickers = (txt) => [...new Set((txt.match(/\b[A-Z]{2,5}\b/g) || []).filter((t) => !stopWords.includes(t)))].map((t) => (t === 'SPY' ? 'SPX' : t));

      const conciseClause = (raw, maxLen = 96) => {
        const clean = raw.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
        if (!clean) return '';
        const cap = clean.charAt(0).toUpperCase() + clean.slice(1);
        const cIdx = cap.indexOf(':');
        if (cIdx > 22 && cIdx <= maxLen) return cap.slice(0, cIdx).trim() + '.';
        const sIdx = cap.indexOf(';');
        if (sIdx > 22 && sIdx <= maxLen) return cap.slice(0, sIdx).trim() + '.';
        let out = cleanSummary(cap, maxLen);
        if (out.length > maxLen) {
          const cut = out.slice(0, maxLen);
          const quote = cut.search(/\s+[“"]/);
          if (quote > 35) return cut.slice(0, quote).trim() + '.';
          const conj = cut.search(/,\s+(?:then|after|while|which|even|though|and\s)/i);
          if (conj > 30) return cut.slice(0, conj).trim() + '.';
          const comma = cut.lastIndexOf(',');
          if (comma > 35) return cut.slice(0, comma).trim() + '.';
          const prep = cut.search(/\s+(?:in\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)|after|while|even if|ahead of|following|citing|despite)\b/i);
          if (prep >= 14) return cut.slice(0, prep).trim() + '.';
          const sp = cut.lastIndexOf(' ');
          if (sp > 40) return cut.slice(0, sp).trim().replace(/[,;:\-–—]+$/, '') + '.';
        }
        return out;
      };

      if (tbl) {
        tbl.querySelectorAll('tbody tr').forEach((tr) => {
          const tds = tr.querySelectorAll('td');
          if (tds.length < 3) return;
          const name = tds[0].textContent.trim();
          const rawNames = tds[1].textContent.trim();
          const rawEv = tds[2].textContent.trim();
          const tickers = extractTickers(rawNames);
          // Parse chronological dated entries (up to 3 recent)
          const dateRegex = /((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}):\s*([\s\S]*?)(?=(?:\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}:)|$)/g;
          const entries = [];
          let dm;
          while ((dm = dateRegex.exec(rawEv)) !== null && entries.length < 4) {
            entries.push({ date: dm[1], text: conciseClause(dm[2], 96) });
          }
          const latestDate = entries[0]?.date || fmt(d.date);
          const catalyst = entries[0]?.text || conciseClause(rawEv, 96);
          const lower = (entries[0]?.text || rawEv.slice(0, 140)).toLowerCase();
          let signal = 'Watch', sigClass = 'sig-watch';
          if (/benefit|surge|jump|rally|up \+|broke over|breakout|new high|beat|strong|higher|rose/.test(lower) && !/fell|drop|sold|hurt|under|cut|down/.test(lower.slice(0, 90))) {
            signal = 'Tailwind'; sigClass = 'sig-bull';
          } else if (/fell|drop|sold|pressure|hurt|export law|barred|cut|put side|down -|−/.test(lower.slice(0, 110))) {
            signal = 'Pressure / Hedge'; sigClass = 'sig-bear';
          }
          themes.push({ name, rawNames, tickers, latestDate, catalyst, history: entries.slice(1, 4), signal, sigClass });
        });
      }

      // Parse Active Desk Stance from "the desk's current ideas" list (strip internal .md file references)
      const stance = { bull: null, bear: null, watch: null };
      const ideasH = [...dom.querySelectorAll('h3')].find((el) => /current ideas/i.test(el.textContent));
      const ideasUl = ideasH ? ideasH.nextElementSibling : null;
      if (ideasUl && ideasUl.tagName === 'UL') {
        ideasUl.querySelectorAll('li').forEach((li) => {
          const raw = li.textContent.replace(/\s*\(see [^)]*\.md[^)]*\)/gi, '').replace(/\s+/g, ' ').trim();
          const tks = extractTickers(raw);
          if (/^Long:/i.test(raw)) {
            stance.bull = { title: 'Long Focus', text: cleanSummary(raw.replace(/^Long:\s*/i, ''), 108), tickers: tks };
          } else if (/^Downside:/i.test(raw)) {
            stance.bear = { title: 'Downside & Hedge Watch', text: cleanSummary(raw.replace(/^Downside:\s*/i, ''), 108), tickers: tks };
          } else if (/^Follow closely/i.test(raw)) {
            stance.watch = { title: 'Core Focus Names', text: cleanSummary(raw.replace(/^Follow closely[^:]*:\s*/i, ''), 108), tickers: tks };
          }
        });
      }

      themesParsed = { themes, stance, updated: d.date, rawDoc: d };
      return themesParsed;
    } catch {
      return { themes: [], stance: {}, updated: '', rawDoc: null };
    }
  }

  function themeCardHTML(th, light = false, detailed = false) {
    const shown = th.tickers.slice(0, 4);
    const extra = th.tickers.length - shown.length;
    const histHTML = detailed && th.history && th.history.length
      ? `<details class="theme-hist"><summary>Recent catalysts (${th.history.length}) ▾</summary><ul>${th.history.map((e) => `<li><strong>${escH(e.date)}:</strong> ${escH(e.text)}</li>`).join('')}</ul></details>`
      : '';
    return `<article class="theme-card${light ? ' theme-card-light' : ''}">
      <div class="theme-card-top">
        <span class="theme-signal ${th.sigClass}">${escH(th.signal)}</span>
        <span style="font-size:.74rem;opacity:.7;font-variant-numeric:tabular-nums">${escH(th.latestDate)}</span>
      </div>
      <h3 class="theme-title">${escH(th.name)}</h3>
      <p class="theme-catalyst">${escH(th.catalyst)}</p>
      <div class="theme-tickers">
        ${shown.map((t) => `<a class="tk-pill" href="#/t/${t}">${t}</a>`).join('')}
        ${extra > 0 ? `<a class="tk-pill" href="#/doc/themes">+${extra}</a>` : ''}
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
              <div class="pillar-desc">Active ticker roster, key Fibonacci levels, liquidity screens, and the desk Play Scorecard.</div>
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
              <h2 class="sec-h2">Jump Straight to a Setup</h2>
            </div>
            <a class="sec-link" href="#/doc/scorecard-play-scorecard">Play Scorecard →</a>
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

  async function themesPage() {
    markNav('themes');
    $('#view').innerHTML = '<div class="sub-wrap"><p class="busy">Loading investment themes…</p></div>';
    const thData = await loadThemes();
    let activeFilter = 'all';

    const counts = {
      all: thData.themes.length,
      'sig-bull': thData.themes.filter((t) => t.sigClass === 'sig-bull').length,
      'sig-bear': thData.themes.filter((t) => t.sigClass === 'sig-bear').length,
      'sig-watch': thData.themes.filter((t) => t.sigClass === 'sig-watch').length,
    };

    const stanceItems = [
      thData.stance?.bull && { cls: 'st-bull', ...thData.stance.bull },
      thData.stance?.bear && { cls: 'st-bear', ...thData.stance.bear },
      thData.stance?.watch && { cls: 'st-watch', ...thData.stance.watch },
    ].filter(Boolean);

    const stanceHTML = stanceItems.length ? `
      <div class="sec-head" style="margin-bottom:16px">
        <div>
          <span class="kicker">Current Desk Positioning</span>
          <h2 class="sec-h2">Actionable Focus Ideas</h2>
        </div>
        <a class="sec-link" href="#/doc/scorecard-play-scorecard">Open Play Scorecard →</a>
      </div>
      <div class="stance-grid">
        ${stanceItems.map((st) => `
          <div class="stance-card ${st.cls}">
            <div class="stance-head"><span class="stance-dot"></span>${escH(st.title)}</div>
            <p class="stance-text">${escH(st.text)}</p>
            <div class="stance-pills">
              ${st.tickers.map((t) => `<a class="tk-pill" style="background:var(--bg-elev);color:var(--accent2)" href="#/t/${t}">${t}</a>`).join('')}
            </div>
          </div>`).join('')}
      </div>` : '';

    const themesMotif = `<svg class="hero-motif-svg" viewBox="0 0 420 175" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Theme Signal Distribution">
      <line x1="0" y1="100" x2="420" y2="100" stroke="rgba(245,240,232,0.22)" stroke-width="1"/>
      <path d="M12 100 L64 42 L118 100 Z" fill="#2F6E4A" opacity="0.9"/>
      <path d="M136 104 L194 42 L252 104 Z" fill="#C9A84C"/>
      <path d="M270 104 L334 156 L398 104 Z" fill="#A63A2E" opacity="0.88"/>
      <circle cx="194" cy="42" r="4.5" fill="#FDFBF7"/>
      <text x="12" y="18" fill="rgba(245,240,232,0.65)" font-family="Onest, sans-serif" font-size="10" font-weight="700" letter-spacing="1.4">MEGA FORCES · ${counts['sig-bull']} TAILWIND · ${counts['sig-bear']} PRESSURE · ${counts['sig-watch']} WATCH</text>
    </svg>`;

    const archiveCardHTML = `<article class="theme-card theme-card-light" style="border-style:dashed;justify-content:space-between">
      <div class="theme-card-top">
        <span class="kicker">Archive</span>
        <span style="font-size:.74rem;color:var(--text-dim)">${fmt(thData.updated)}</span>
      </div>
      <h3 class="theme-title">Full Chronological Theme Log</h3>
      <p class="theme-catalyst">Browse every dated catalyst entry, edge study, and historical theme rotation.</p>
      <div class="theme-tickers">
        <a class="tk-pill" href="#/doc/themes" style="background:var(--accent2);color:#FDFBF7">Open full log →</a>
      </div>
    </article>`;

    function render() {
      const list = activeFilter === 'all' ? thData.themes : thData.themes.filter((t) => t.sigClass === activeFilter);
      $('#view').innerHTML = `
        <section class="theme-spotlight-band" style="padding:52px 0 56px">
          <div class="md-container hero-grid">
            <div>
              <span class="kicker kicker-light">Mega Forces · Updated ${fmt(thData.updated)}</span>
              <h1 class="hero-h1" style="margin-bottom:14px">Actionable Investment Themes</h1>
              <p class="hero-summary" style="margin-bottom:24px">Every active macro and sector driver tracked by Market Desk, paired with its latest catalyst, directional bias, and direct links to each ticker's levels and earnings.</p>
              <a class="hero-cta" href="#/doc/themes">Read full chronological log <span aria-hidden="true">→</span></a>
            </div>
            <div class="hero-motif">
              ${themesMotif}
              <div class="hero-motif-cap">
                <span><strong>${counts.all}</strong> Active Themes · <strong>${stanceItems.length}</strong> Desk Focus Lanes</span>
                <span>Updated ${fmt(thData.updated)}</span>
              </div>
            </div>
          </div>
        </section>
        <div class="sub-wrap">
          ${stanceHTML}
          <div class="sec-head" style="margin-bottom:8px">
            <div>
              <span class="kicker">Theme Map</span>
              <h2 class="sec-h2">All ${thData.themes.length} Active Themes</h2>
            </div>
          </div>
          <div class="filter-bar">
            <button class="filter-btn${activeFilter === 'all' ? ' on' : ''}" data-f="all">All Themes (${counts.all})</button>
            <button class="filter-btn${activeFilter === 'sig-bull' ? ' on' : ''}" data-f="sig-bull">Tailwind (${counts['sig-bull']})</button>
            <button class="filter-btn${activeFilter === 'sig-bear' ? ' on' : ''}" data-f="sig-bear">Pressure / Hedge (${counts['sig-bear']})</button>
            <button class="filter-btn${activeFilter === 'sig-watch' ? ' on' : ''}" data-f="sig-watch">Watch (${counts['sig-watch']})</button>
          </div>
          <div class="themes-grid">
            ${list.map((th) => themeCardHTML(th, true, true)).join('')}
            ${activeFilter === 'all' && list.length % 3 === 2 ? archiveCardHTML : ''}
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

  async function ticker(sym) {
    sym = sym.toUpperCase().replace(/[^A-Z.]/g, '');
    markNav('');
    $('#view').innerHTML = `<div class="sub-wrap"><p class="crumb"><a href="#/">Overview</a> / Tickers</p><h1 class="page-h1">${escH(sym)}</h1><p class="busy">Gathering research on ${escH(sym)}…</p></div>`;
    const all = await loadAll();
    const re = new RegExp('(^|[^A-Za-z0-9$])' + sym.replace('.', '\\.') + '(?![A-Za-z0-9])');
    const parse = (html) => new DOMParser().parseFromString(html, 'text/html').body;
    let levels = '', plays = '', chart = '';
    for (const [x, , d] of all.filter(([x]) => x.section === 'Fib Library')) {
      const b = parse(d.html);
      for (const hd of b.querySelectorAll('h3,h4')) {
        if (!new RegExp('^' + sym + '\\b').test(hd.textContent.trim())) continue;
        let n = hd.nextElementSibling, buf = '';
        while (n && !/^H[1-4]$/.test(n.tagName)) { buf += n.outerHTML; n = n.nextElementSibling; }
        levels += `<h3>${escH(hd.textContent)}</h3>${buf}`;
      }
    }
    const playCards = [];
    for (const [x, , d] of all.filter(([x]) => x.section === 'Scorecard')) {
      const b = parse(d.html);
      for (const tbl of b.querySelectorAll('table')) {
        const headers = [...tbl.querySelectorAll('thead th')].map((th) => th.textContent.trim());
        const rows = [...tbl.querySelectorAll('tbody tr')].filter((r) => re.test(r.textContent));
        if (!rows.length) continue;
        const secEl = tbl.closest('.tw')?.previousElementSibling;
        const rawSec = secEl && /^H/.test(secEl.tagName) ? secEl.textContent.trim() : 'Scorecard';
        const secTitle = rawSec.replace(/^\d+\.\s*/, '').replace(/\s*\([^)]*\)/g, '').trim() || 'Scorecard';
        rows.forEach((r) => {
          const cells = [...r.querySelectorAll('td')].map((td) => td.textContent.replace(/\s+/g, ' ').trim());
          const shortKvs = [];
          const longNotes = [];
          headers.forEach((hd, idx) => {
            const val = cells[idx] || '';
            if (!val || val === '—' || val === '-') return;
            if (val.length <= 42 && shortKvs.length < 4) shortKvs.push({ k: hd, v: val });
            else longNotes.push({ k: hd, v: val });
          });
          const leadNote = longNotes[0] ? cleanSummary(longNotes[0].v, 130) : '';
          const fullNote = longNotes.map((n) => `<strong>${escH(n.k)}:</strong> ${escH(n.v)}`).join(' · ');
          playCards.push(`<article class="play-card">
            <div class="play-card-hd">
              <span class="kicker">${escH(secTitle)}</span>
              <a style="font-size:.76rem;font-weight:700;white-space:nowrap;flex-shrink:0" href="#/doc/${x.id}">Full scorecard →</a>
            </div>
            ${shortKvs.length ? `<div class="play-card-kv">${shortKvs.map((kv) => `<div><div class="play-kv-lbl">${escH(kv.k)}</div><div class="play-kv-val">${escH(kv.v)}</div></div>`).join('')}</div>` : ''}
            ${leadNote ? `<p class="play-card-note">${escH(leadNote)}</p>` : ''}
            ${longNotes.length && fullNote.length > 150 ? `<details class="theme-hist"><summary>Full play notes ▾</summary><p style="margin-top:6px;line-height:1.5">${fullNote}</p></details>` : ''}
          </article>`);
        });
      }
    }
    const balancedCount = playCards.length > 4 && playCards.length % 2 === 1 ? playCards.length - 1 : Math.min(playCards.length, 6);
    plays = playCards.length ? `<div class="play-cards">${playCards.slice(0, balancedCount).join('')}</div>` : '';

    const earn = all.filter(([x]) => x.section === 'Earnings' && new RegExp('^' + sym + '\\b').test(x.title)).sort((a, b) => (b[0].date || '').localeCompare(a[0].date || ''));
    const earnHtml = earn.length ? `<h2 class="sec-h2" style="margin-top:34px">Earnings</h2><div class="list" style="margin-top:12px">${earn.map(([x]) => rowHTML(x, false)).join('')}</div>` : '';
    const dated = all.filter(([x]) => x.date).sort((a, b) => b[0].date.localeCompare(a[0].date));
    for (const [x, , d] of dated) {
      const m = d.html.match(new RegExp('<figure class="chart"><svg[^>]*data-ticker="' + sym + '"[\\s\\S]*?</svg></figure>'));
      if (m) { chart = `${m[0]}<p class="lead" style="font-size:.86rem">From <a href="#/doc/${x.id}">${escH(cleanTitle(x.title))}</a></p>`; break; }
    }
    const hits = all.filter(([x, text]) => re.test(x.title) || re.test(text)).sort((a, b) => (b[0].date || '').localeCompare(a[0].date || ''));
    const cleanProseSnip = (x, d) => {
      if (x.summary && !/\$[\d.]+\s*close/i.test(x.summary)) return escH(cleanSummary(x.summary, 165));
      const b = parse(d.html);
      b.querySelectorAll('table, svg, figure, pre').forEach((el) => el.remove());
      const ps = [...b.querySelectorAll('p, li')].map((el) => el.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t.length > 30 && re.test(t));
      return ps.length ? escH(cleanSummary(ps[0], 165)) : '';
    };
    const thData = await loadThemes();
    const matchedThemes = (thData.themes || []).filter((th) => th.tickers.includes(sym));
    const latestDateStr = hits[0]?.[0]?.date ? fmt(hits[0][0].date) : '';

    $('#view').innerHTML = `
      <section class="dossier-band">
        <div class="md-container">
          <div class="dossier-grid">
            <div>
              <span class="kicker kicker-light">Ticker Dossier · Market Desk</span>
              <h1 class="hero-h1" style="margin:6px 0 6px">${escH(sym)}</h1>
              <div class="dossier-meta">
                <span><strong>${hits.length}</strong> Research Notes</span>
                <span><strong>${earn.length}</strong> Earnings Breakdowns</span>
                ${latestDateStr ? `<span>Latest Mention <strong>${escH(latestDateStr)}</strong></span>` : ''}
              </div>
              ${matchedThemes.length ? `<div class="dossier-themes">${matchedThemes.map((th) => `<a class="dossier-theme-tag" href="#/themes">Theme: ${escH(th.name)}</a>`).join('')}</div>` : ''}
            </div>
            <a class="hero-cta" href="#/doc/watchlist">View full watchlist <span aria-hidden="true">→</span></a>
          </div>
        </div>
      </section>
      <div class="sub-wrap" style="padding-top:24px">
        ${chart ? `${chart}` : ''}
        ${earnHtml}
        ${levels ? `<h2 class="sec-h2" style="margin-top:34px">Key Levels</h2><article class="doc">${levels}</article>` : ''}
        ${plays ? `<h2 class="sec-h2" style="margin-top:34px">Scorecard Plays</h2>${plays}` : ''}
        <h2 class="sec-h2" style="margin-top:34px">Recent Coverage</h2>
        ${hits.length ? `<div class="list" style="margin-top:12px">${hits.slice(0, 15).map(([x, , d]) => { const sn = cleanProseSnip(x, d); return `<a class="row" href="#/doc/${x.id}"><span class="d">${fmt(x.date)}</span><span class="tt"><span class="tag">${escH(x.section)}</span>${escH(cleanTitle(x.title))}</span>${sn ? `<span class="sm">${sn}</span>` : ''}</a>`; }).join('')}</div>` : '<p class="empty">No notes mention it yet.</p>'}
      </div>`;
    document.title = sym + ' · Market Desk';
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
    if (h === 'themes') themesPage();
    else if (h === 'library') libraryPage();
    else if (h.startsWith('doc/')) doc(h.slice(4)).catch((e) => { $('#view').innerHTML = `<div class="sub-wrap"><p class="empty">This note could not be opened (${escH(e.message)}).</p></div>`; });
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
