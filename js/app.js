/* Leo — shared utilities */

// ---------- Odds math ----------
const Odds = {
  // American odds -> decimal
  amToDec(am) {
    am = Number(am);
    return am > 0 ? 1 + am / 100 : 1 + 100 / Math.abs(am);
  },
  // Decimal -> American
  decToAm(dec) {
    dec = Number(dec);
    return dec >= 2 ? Math.round((dec - 1) * 100) : Math.round(-100 / (dec - 1));
  },
  // American odds -> implied probability (0..1)
  amToProb(am) {
    am = Number(am);
    return am > 0 ? 100 / (am + 100) : Math.abs(am) / (Math.abs(am) + 100);
  },
  // Probability -> fair American odds
  probToAm(p) {
    return p >= 0.5 ? Math.round(-100 * p / (1 - p)) : Math.round(100 * (1 - p) / p);
  },
  fmtAm(am) {
    am = Math.round(Number(am));
    return am > 0 ? "+" + am : String(am);
  },
  fmtPct(p, dp = 1) {
    return (p * 100).toFixed(dp) + "%";
  },
  // Two-way no-vig: returns {p1, p2, vig}
  noVig(am1, am2) {
    const q1 = this.amToProb(am1), q2 = this.amToProb(am2);
    const total = q1 + q2;
    return { p1: q1 / total, p2: q2 / total, vig: total - 1 };
  },
  // EV per $1 staked given your win probability and American odds
  ev(prob, am) {
    const dec = this.amToDec(am);
    return prob * (dec - 1) - (1 - prob);
  },
  // Full Kelly fraction
  kelly(prob, am) {
    const b = this.amToDec(am) - 1;
    return (prob * b - (1 - prob)) / b;
  },
  // Standard-normal CDF (Zelen & Severo approximation) — used for total-runs
  // and run-line probability estimates from a projected mean and std dev.
  normCdf(z) {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989423 * Math.exp(-z * z / 2);
    let p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    if (z > 0) p = 1 - p;
    return p;
  }
};

// ---------- API key storage (The Odds API) ----------
const ApiKey = {
  KEY: "mlbedge_odds_api_key",
  get() { try { return localStorage.getItem(this.KEY) || ""; } catch (e) { return ""; } },
  set(v) { try { localStorage.setItem(this.KEY, v.trim()); } catch (e) {} },
  clear() { try { localStorage.removeItem(this.KEY); } catch (e) {} }
};

// ---------- Sport Selector ----------
const Sport = {
  KEY: "leo_selected_sport",
  SPORTS: ["NFL", "NBA", "MLB"],   // MLB last in the offseason (Lynold, 2026-11-25)
  // The URL wins when it names a sport. Without this, landing straight on an
  // /nfl/ page (search result, shared link, bookmark) read the stored value --
  // which defaults to MLB -- and rendered MLB nav, MLB links and an MLB-active
  // toggle on top of an NFL page. Only /nfl/ and /mlb/ are unambiguous; MLB
  // also lives at the root, so every other path falls through to the stored
  // preference. Matching the URL also PERSISTS it, so the rest of the session
  // follows the sport you actually navigated into.
  fromPath() {
    try {
      const p = String(location.pathname || "").toLowerCase();
      if (p.startsWith("/nfl/")) return "NFL";
      if (p.startsWith("/nba/")) return "NBA";
      if (p.startsWith("/mlb/")) return "MLB";
      // MLB guides and articles live at the root as /mlb-<topic>/.
      if (p.startsWith("/mlb-")) return "MLB";
      // All-sports betting math calculators hub and tools stay sport-neutral.
      if (p === "/tools/" || /^\/tools\/(parlay-odds-calculator|kelly-criterion-calculator|implied-probability-converter|hedge-bet-calculator|arbitrage-calculator|hold-calculator)\//.test(p)) return null;
      // MLB's own sections live at the root. Treat them as MLB too, or a
      // visitor coming back from NFL got NFL nav on an MLB page and the
      // toggle did nothing. Home, membership and articles stay neutral.
      if (/^\/(scoreboard|previews|picks|stats|results|recaps|tools|member-brief|learning|matchups)\//.test(p)) return "MLB";
    } catch (e) {}
    return null;
  },
  get() {
    const fromUrl = this.fromPath();
    if (fromUrl) { this.set(fromUrl); return fromUrl; }
    try { return localStorage.getItem(this.KEY) || this.seasonDefault(); } catch (e) { return this.seasonDefault(); }
  },
  // A first-time visitor lands on the sport that is in season: NFL from
  // September 1 through mid-February, NBA from then until MLB starts
  // (late March), MLB through August. A visitor who has picked a sport keeps it.
  seasonDefault() {
    const d = new Date(), m = d.getMonth() + 1, day = d.getDate();
    if (m >= 9 || m === 1 || (m === 2 && day <= 15)) return "NFL";
    if (m === 2 || (m === 3 && day < 24)) return "NBA";
    return "MLB";
  },
  set(v) { try { localStorage.setItem(this.KEY, v); } catch (e) {} },
  prefix() { const sport = this.get(); return sport === "MLB" ? "/" : "/" + sport.toLowerCase() + "/"; }
};

// ---------- Nav ----------
// Tab order is deliberate: Scoreboard, Picks, Pitchers, Lab, Stats, Results,
// Recaps. There is no Home tab — the Leo wordmark is the route home. Picks
// points at /previews/, the unified picks product; /picks/ redirects there and
// is still matched for the active state so older pages highlight correctly.
function renderNav(active) {
  const sport = Sport.get();
  const prefix = Sport.prefix();
  
  // One menu shape for every sport (Lynold, 2026-11-10: "Everything we create
  // should be easy and logical to find"): Scoreboard, Picks (drop menu with
  // the other ways to browse predictions), Props or Pitchers, Teams, Lab (drop
  // menu), Stats, Results, More. A third item on a link is its drop menu.
  // NBA has no Props tab: no free source for NBA prop lines yet (2026-10-31).
  // NFL and NBA recaps are folded into Results (HO-0035, HO-0043), so no
  // Recaps tab there; MLB's daily recaps sit under its Results drop menu.
  const LAB = sport === "NBA"
    ? [
        ["/member-hub/", "Member Hub (Sign In)"],
        [prefix + "referees/", "Referee ATS Trends"],
        [prefix + "tools/player-props/", "Player Props Workbench"],
        [prefix + "tools/model-tuner/", "Model Tuner"],
        [prefix + "member-brief/", "Daily Member Brief"],
        [prefix + "tools/injury-tracker/", "Injury Tracker"],
        [prefix + "players/", "Player Scoring"],
        [prefix + "stats/", "Team Ratings"]
      ]
    : sport === "MLB"
    ? [
        ["/member-hub/", "Member Hub (Sign In)"],
        ["/umpires/", "Umpire Trends"],
        [prefix + "member-brief/", "Daily Member Brief"],
        [prefix + "tools/offense-matchups/", "Offense Matchup"],
        [prefix + "tools/pitcher-matchups/", "Pitcher Matchup"],
        [prefix + "tools/bullpen-fatigue/", "Bullpen Fatigue"],
        [prefix + "tools/strikeout-projections/", "Strikeout Projections"],
        [prefix + "tools/totals-projections/", "Totals Projections"]
      ]
    : [
        ["/member-hub/", "Member Hub (Sign In)"],
        [prefix + "referees/", "Referee ATS Trends"],
        [prefix + "tools/injury-tracker/", "Injury Tracker"],
        [prefix + "tools/model-tuner/", "Model Tuner"],
        [prefix + "member-brief/", "Daily Member Brief"]
      ];
  const links = sport === "NBA" ? [
    [prefix + "scoreboard/", "Scoreboard"],
    [prefix + "previews/", "Picks", [
      [prefix + "previews/", "Tonight\u2019s picks"],
      [prefix + "predictions/", "Predictions by night"],
      [prefix + "matchups/", "Matchups"]
    ]],
    [prefix + "tools/player-props/", "Props", [
      [prefix + "tools/player-props/", "Tonight\u2019s leans"],
      [prefix + "leans/", "Lean tracker"]
    ]],
    [prefix + "trends/", "Trends"],
    [prefix + "teams/", "Teams"],
    [prefix + "tools/", "Lab", LAB],
    [prefix + "stats/", "Stats"],
    [prefix + "results/", "Results", [
      [prefix + "results/", "Season results"],
      [prefix + "leans/", "Lean tracker"]
    ]]
  ] : sport === "MLB" ? [
    ["/scoreboard/", "Scoreboard"],
    ["/previews/", "Picks", [
      ["/previews/", "Daily previews"],
      ["/mlb/matchups/", "Every game"]
    ]],
    ["/tools/strikeout-projections/", "Pitchers"],
    ["/mlb/trends/", "Trends"],
    ["/mlb/teams/", "Teams"],
    ["/tools/", "Lab", LAB],
    ["/stats/", "Stats"],
    ["/results/", "Results", [
      ["/results/", "Season results"],
      ["/recaps/", "Daily recaps"]
    ]]
  ] : [
    [prefix + "scoreboard/", "Scoreboard"],
    [prefix + "previews/", "Picks", [
      [prefix + "week/", "This week\u2019s card"],
      [prefix + "previews/", "Official picks & reads"],
      [prefix + "matchups/", "Matchups"]
    ]],
    // Props dropdown: our two dedicated NFL prop hubs (Anytime Touchdowns & WR Receiving Yards).
    [prefix + "anytime-touchdowns/", "Props", [
      [prefix + "anytime-touchdowns/", "Anytime Touchdowns"],
      [prefix + "receiving-yards/", "WR Receiving Yards"]
    ]],
    [prefix + "trends/", "Trends"],
    [prefix + "teams/", "Teams"],
    [prefix + "tools/", "Lab", LAB],
    [prefix + "stats/", "Stats"],
    [prefix + "results/", "Results"]
  ];
  
  links.push(["/parlay/", "More", [
    ["/member-hub/", "Member Hub (Sign In)"],
    ["/parlay/", "Leo Parlay"],
    ["/nfl/trends/", "NFL Trends Explorer"],
    ["/nba/trends/", "NBA Trends Explorer"],
    ["/no-vig-odds-calculator-guide/", "No-Vig & +EV Calculator"],
    ["/tools/hedge-bet-calculator/", "Hedge Bet Calculator"],
    ["/tools/arbitrage-calculator/", "Arbitrage Calculator"],
    ["/tools/hold-calculator/", "Sportsbook Hold Calculator"],
    ["/tools/parlay-odds-calculator/", "Parlay Odds & Hold Calculator"],
    ["/tools/kelly-criterion-calculator/", "Kelly Criterion Calculator"],
    ["/tools/implied-probability-converter/", "Odds & Probability Converter"],
    ["/nfl/referees/", "NFL Referee Trends"],
    ["/nba/referees/", "NBA Referee Trends"],
    ["/umpires/", "MLB Umpire Trends"],
    ["/data-feed/", "Data feed"],
    ["/articles/", "Studies & guides"]
  ]]);

  // A page may report an old or more specific path than the tab it belongs to.
  const ALIASES = {};
  ALIASES[prefix + "picks/"] = prefix + "previews/";
  // Pages that live under a tab's drop menu light that tab.
  if (sport === "NFL") { ALIASES["/nfl/week/"] = "/nfl/previews/"; ALIASES["/nfl/matchups/"] = "/nfl/previews/"; ALIASES["/nfl/games/"] = "/nfl/previews/"; ALIASES["/nfl/recaps/"] = "/nfl/results/"; ALIASES["/nfl/receiving-yards/"] = "/nfl/anytime-touchdowns/"; ALIASES["/nfl/referees/"] = "/nfl/tools/"; }
  if (sport === "NBA") { ALIASES["/nba/predictions/"] = "/nba/previews/"; ALIASES["/nba/games/"] = "/nba/previews/"; ALIASES["/nba/matchups/"] = "/nba/previews/"; ALIASES["/nba/recaps/"] = "/nba/results/"; ALIASES["/nba/players/"] = "/nba/tools/"; ALIASES["/nba/referees/"] = "/nba/tools/"; }
  if (sport === "MLB") { ALIASES["/mlb/matchups/"] = "/previews/"; ALIASES["/recaps/"] = "/results/"; ALIASES["/umpires/"] = "/tools/"; }
  ALIASES["/articles/"] = null;
  ALIASES["/"] = null;
  
  const current = Object.prototype.hasOwnProperty.call(ALIASES, active) ? ALIASES[active] : active;
  const isActive = href => href === current
    || (sport === "MLB" && href === "/tools/strikeout-projections/" && current === "/tools/strikeout-projections/");

  const el = document.getElementById("nav");
  if (!el) return;
  
  let navHtml = '<div class="nav-inner">'
    // New Dawn Horizon header (Lynold, 2026-11-26: "this does not feel very new dawn horizon"): the gold wolf
    // mark beside the Leo wordmark on the First Light navy bar; no "by New Dawn Horizon" line (his choice).
    + '<a class="brand" href="/" aria-label="Leo by New Dawn Horizon, home">'
    + '<img class="brand-mark" src="/brand/logos/ndh-icon-gold.svg" alt="" width="34" height="34">'
    + '<span class="brand-words"><span class="brand-leo">Leo</span></span></a>'
    + '<div class="nav-sport-selector">';
  
  // Add sport selector
  Sport.SPORTS.forEach(function (s) {
    navHtml += '<button class="nav-sport' + (s === sport ? ' active' : '') + '" data-sport="' + s + '">' + s + '</button>';
  });
  navHtml += '</div>';
  
  // The hamburger and the .nav-links wrapper are what style.css's
  // @media (max-width:760px) block targets. Without them the mobile rules
  // never apply and the tabs overflow the viewport sideways.
  navHtml += '<button class="nav-toggle" type="button" aria-label="Menu" aria-expanded="false">\u2630</button>';
  navHtml += '<div class="nav-links">';

  navHtml += links.map(function (l) {
        if (l[2]) {
          return '<span class="nav-drop' + (isActive(l[0]) ? ' active-wrap' : '') + '">'
            + '<a class="navlink nav-drop-toggle' + (isActive(l[0]) ? ' active' : '') + '" href="' + l[0] + '">' + l[1] + ' \u25BE</a>'
            + '<span class="nav-drop-menu">'
            + l[2].map(function (t) { return '<a href="' + t[0] + '">' + t[1] + '</a>'; }).join("")
            + '</span></span>';
        }
        return '<a class="navlink' + (isActive(l[0]) ? ' active' : '') + '" href="' + l[0] + '">' + l[1] + '</a>';
      }).join("")
    + '<a class="navlink navlink-signin' + (current === "/member-hub/" ? ' active' : '') + '" id="leo-nav-signin" href="/member-hub/">Sign In</a>'
    + '<a class="navlink navlink-cta' + (current === "/membership/" ? ' active' : '') + '" id="leo-nav-join" href="/membership/">Join from $10</a>'
    + '</div>'      // .nav-links
    + '</div>';     // .nav-inner

  el.innerHTML = navHtml;

  // Upgrade "Sign In" -> "Member Hub" (and hide "Join from $10") when an active member is signed in.
  try {
    if (!window.__leoAuthPromise) {
      window.__leoAuthPromise = fetch("https://signup.ndhorizon.com/auth/me", { credentials: "include", cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : { active: false }; })
        .catch(function () { return { active: false }; });
    }
    window.__leoAuthPromise.then(function (sess) {
      if (!sess || !sess.active) return;
      var signInEl = document.getElementById("leo-nav-signin");
      var joinEl = document.getElementById("leo-nav-join");
      if (signInEl) {
        signInEl.textContent = "\u25CF Member Hub";
        signInEl.classList.add("member-on");
      }
      if (joinEl) joinEl.style.display = "none";
    });
  } catch (_) {}

  // Wire sport selector buttons
  var sportBtns = el.querySelectorAll(".nav-sport");
  sportBtns.forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      var newSport = btn.getAttribute("data-sport");
      if (newSport === sport) return;
      // Go to the same page in the other sport when one exists, otherwise to
      // that sport's scoreboard. MLB sections live at the site root but MLB
      // game pages live under /mlb/, NFL everything under /nfl/ -- so strip
      // whichever prefix the URL actually has, not the sport's nav prefix
      // (that is what sent /mlb/<game>/ to /nfl/mlb/<game>/).
      var newPrefix = newSport === "MLB" ? "/" : "/" + newSport.toLowerCase() + "/";
      var board = newPrefix + "scoreboard/";
      var path = window.location.pathname;
      var slug = path.replace(/^\/(nfl|mlb|nba)\//i, "").replace(/^\//, "");
      // Pages whose route genuinely differs between the two sports.
      var XWALK = {
        "MLB>NFL": { "tools/strikeout-projections/": "receiving-yards/" },
        "NBA>NFL": { "tools/player-props/": "receiving-yards/" },
        "NFL>MLB": { "receiving-yards/": "tools/strikeout-projections/", "anytime-touchdowns/": "tools/strikeout-projections/" },
        "NFL>NBA": { "receiving-yards/": "tools/player-props/", "anytime-touchdowns/": "tools/player-props/" }
      };
      var map = XWALK[sport + ">" + newSport] || {};
      if (map[slug]) slug = map[slug];
      Sport.set(newSport);
      // A game page never has a twin in the other sport; home has no sport.
      if (!slug || slug === "index.html" || /-prediction-odds-/.test(slug)) {
        window.location.href = board; return;
      }
      var target = newPrefix + slug;
      // Ask the server whether the twin exists; anything but a 2xx (404,
      // offline, timeout) falls back to the scoreboard.
      var done = false;
      var go = function (url) { if (!done) { done = true; window.location.href = url; } };
      setTimeout(function () { go(board); }, 2500);
      try {
        fetch(target, { method: "HEAD", cache: "no-store" })
          .then(function (r) { go(r.ok ? target : board); })
          .catch(function () { go(board); });
      } catch (err) { go(board); }
    });
  });

  // Hamburger: open/close the stacked link panel on phones.
  var navToggle = el.querySelector(".nav-toggle");
  var navLinks  = el.querySelector(".nav-links");
  if (navToggle && navLinks) {
    navToggle.addEventListener("click", function () {
      var open = navLinks.classList.toggle("open");
      navToggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
    // Tapping any destination closes the panel behind you.
    navLinks.addEventListener("click", function (e) {
      if (e.target.closest("a")) { navLinks.classList.remove("open"); navToggle.setAttribute("aria-expanded","false"); }
    });
  }

  // Mobile/touch: first tap on a drop menu tab ("Picks ▾", "Lab ▾") opens
  // its menu instead of navigating; tapping elsewhere closes it. A second tap
  // follows the tab's own link. Desktop hover keeps working via CSS.
  var drops = el.querySelectorAll(".nav-drop");
  drops.forEach(function (drop) {
    var toggle = drop.querySelector(".nav-drop-toggle");
    if (!toggle) return;
    toggle.addEventListener("click", function (e) {
      if (!drop.classList.contains("open")) {
        e.preventDefault();
        e.stopPropagation();   // keep the phone panel open while the menu shows
        drops.forEach(function (d) { if (d !== drop) d.classList.remove("open"); });
        drop.classList.add("open");
      }
    });
  });
  if (drops.length) {
    document.addEventListener("click", function (e) {
      drops.forEach(function (drop) { if (!drop.contains(e.target)) drop.classList.remove("open"); });
    });
  }
}


// ---------- Sign up forms ----------
// The site is static (GitHub Pages), so forms post to a Cloudflare Worker,
// cloudflare-worker/signup-worker.js, deployed in the dashboard as "leo-signup".
// 2026-11-12 (launch plan, access B): every sign up goes to Leo's own sign up
// service, which saves it to the private leo-signups repository (name, email,
// list, page). 2026-11-13 (day 3): that service also sends the confirmation
// email and handles unsubscribe, and the card emails read the private list
// (scripts/lib/subscribers.js), so forms no longer post to Buttondown.
const SIGNUP_ENDPOINT = "https://leo-signup.lynoldmercado.workers.dev/";
const SIGNUP_TERMS_LINE = 'By signing up you confirm you are 21 or over and agree to the <a href="/terms/">Terms of Use</a> and <a href="/privacy/">Privacy Policy</a>. Leo publishes analysis, not betting advice.';

// Wires every <form class="lydia-signup-form"> on the page (static ones already
// in the HTML, e.g. matchup pages, previews, membership — plus any injected
// later, e.g. the footer form built by renderFooter() below). Safe to call more
// than once: already-wired forms are skipped via a data attribute flag.
//
// Expected markup on the form:
//   <form class="lydia-signup-form" data-list="newsletter" data-thanks="...">
//     <input type="email" name="email" required>
//     <input type="hidden" name="bot-field">      (optional honeypot, left empty by humans)
//     <input type="hidden" name="subscription-id"> (optional, membership page only)
//     <button type="submit">...</button>
//   </form>
function suggestEmailTypo(email) {
  const m = String(email || "").trim().match(/^([^@\s]+)@([^@\s]+)$/);
  if (!m) return "";
  const local = m[1], dom = m[2].toLowerCase();
  const DOMAIN_FIX = {
    "gmial.com": "gmail.com", "gamil.com": "gmail.com", "gmal.com": "gmail.com", "gmaill.com": "gmail.com",
    "gmail.con": "gmail.com", "gmail.cmo": "gmail.com", "gmail.ocm": "gmail.com", "gmail.co": "gmail.com",
    "yaho.com": "yahoo.com", "yahooo.com": "yahoo.com", "yahoo.con": "yahoo.com", "yahoo.co": "yahoo.com",
    "hotmial.com": "hotmail.com", "hotmail.con": "hotmail.com", "outlok.com": "outlook.com", "outlook.con": "outlook.com",
    "icoud.com": "icloud.com", "icloud.con": "icloud.com", "aol.con": "aol.com", "proton.m": "proton.me"
  };
  if (DOMAIN_FIX[dom]) return local + "@" + DOMAIN_FIX[dom];
  if (/\.(con|cmo|ocm)$/i.test(dom)) return local + "@" + dom.replace(/\.(con|cmo|ocm)$/i, ".com");
  return "";
}

// ---------- Zero-PII Sign-up Source Attribution (Foundation Checklist Item 3, 2026-12-09) ----------
// Captures clean channel tags (?src=, ?utm_source=, ?ref=, or external document.referrer host),
// rejects personal identifiers (emails, phone numbers, raw URLs), persists across internal page
// clicks for 14 days, and formats body.source cleanly within the Worker's 80-char limit:
//   "src=<tag> | <pathname> [<slot>]"
const LEO_ATTR_KEY = "leo_attr_v1";
const LEO_ATTR_TTL_MS = 14 * 864e5;
const LEO_SRC_ALIAS = {
  producthunt: "ph", "product-hunt": "ph", product_hunt: "ph", ph: "ph",
  twitter: "x", "x.com": "x", "t.co": "x", x: "x",
  huggingface: "hf", "hugging-face": "hf", hugging_face: "hf", hf: "hf",
  thepredictiontracker: "predtracker", predictiontracker: "predtracker", "prediction-tracker": "predtracker",
  masseyratings: "massey", "massey-ratings": "massey",
  leo_card: "email", "leo-card": "email", email: "email", newsletter: "email",
  openai: "chatgpt", chatgpt: "chatgpt", perplexity: "perplexity", claude: "claude",
  gemini: "gemini", grok: "grok", github: "github", kaggle: "kaggle",
  substack: "substack", alternativeto: "alternativeto", saashub: "saashub",
  gbp: "gbp", "google-business": "gbp", google_business: "gbp", "google-business-profile": "gbp", googlebusiness: "gbp", "google-post": "gbp",
  outreach: "outreach", invite: "invite", "direct-invite": "invite"
};
function sanitizeSourceTag(raw, allowDot) {
  const s = String(raw || "").trim();
  if (!s || /@|%40|mailto:|tel:|https?:|www\./i.test(s)) return "";
  if (/\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(s)) return "";
  if (/^i-[a-z0-9]{8,}$/i.test(s)) return "";
  if (s.replace(/\D/g, "").length >= 10) return "";
  const low = s.toLowerCase();
  if (LEO_SRC_ALIAS[low]) return LEO_SRC_ALIAS[low];
  const clean = low
    .replace(/[\s/]+/g, "-")
    .replace(allowDot ? /[^a-z0-9:._-]/g : /[^a-z0-9:_-]/g, "")
    .replace(/^[-_.:]+|[-_.:]+$/g, "");
  if (!clean || /^i-[a-z0-9]{8,}$/i.test(clean)) return "";
  return (LEO_SRC_ALIAS[clean] || clean).slice(0, 24);
}
function sourceFromReferrer(ref) {
  if (!ref) return "";
  let host = "";
  try { host = new URL(ref).hostname.toLowerCase().replace(/^www\./, ""); } catch (_) { return ""; }
  if (!host || host === "ndhorizon.com" || /\.ndhorizon\.com$/.test(host) || host === "localhost" || host === "127.0.0.1" || host === "[::1]") return "";
  if (host === "t.co" || host === "x.com" || host === "twitter.com" || /\.twitter\.com$/.test(host)) return "x";
  if (host === "producthunt.com" || /\.producthunt\.com$/.test(host)) return "ph";
  if (host === "gemini.google.com") return "gemini";
  if (host === "business.google.com" || host === "posts.gle" || host === "share.google") return "gbp";
  if (/(^|\.)google\.[a-z.]+$/.test(host)) return "google";
  if (host === "bing.com" || /\.bing\.com$/.test(host)) return "bing";
  if (host === "duckduckgo.com" || /\.duckduckgo\.com$/.test(host)) return "ddg";
  if (host === "search.yahoo.com" || host === "yahoo.com" || /\.yahoo\.com$/.test(host)) return "yahoo";
  if (host === "search.brave.com") return "brave";
  if (host === "chatgpt.com" || host === "chat.openai.com") return "chatgpt";
  if (host === "perplexity.ai" || /\.perplexity\.ai$/.test(host)) return "perplexity";
  if (host === "claude.ai") return "claude";
  if (host === "grok.com") return "grok";
  if (host === "kaggle.com" || /\.kaggle\.com$/.test(host)) return "kaggle";
  if (host === "huggingface.co" || /\.huggingface\.co$/.test(host)) return "hf";
  if (host === "github.com" || /\.github\.com$/.test(host)) return "github";
  if (host === "thepredictiontracker.com") return "predtracker";
  if (host === "masseyratings.com") return "massey";
  if (host === "substack.com" || /\.substack\.com$/.test(host)) return "substack";
  if (host === "alternativeto.net") return "alternativeto";
  if (host === "saashub.com") return "saashub";
  if (host === "news.ycombinator.com") return "hn";
  const parts = host.split(".").filter(Boolean);
  const root = parts.length >= 2 ? parts.slice(-2).join(".") : host;
  const tag = sanitizeSourceTag(root, true);
  return tag ? ("ref:" + tag).slice(0, 24) : "";
}
function readStoredAttribution() {
  const stores = [];
  try { stores.push(sessionStorage); } catch (_) {}
  try { stores.push(localStorage); } catch (_) {}
  for (let i = 0; i < stores.length; i++) {
    try {
      const raw = stores[i].getItem(LEO_ATTR_KEY);
      if (!raw) continue;
      const obj = JSON.parse(raw);
      if (obj && obj.src && (!obj.ts || (Date.now() - obj.ts) < LEO_ATTR_TTL_MS)) {
        const clean = sanitizeSourceTag(obj.src, true);
        if (clean) return { src: clean, landing: String(obj.landing || "/"), ts: obj.ts || Date.now() };
      }
    } catch (_) {}
  }
  return null;
}
function saveAttribution(obj) {
  const payload = JSON.stringify({ src: obj.src, landing: String(obj.landing || "/").slice(0, 60), ts: Date.now() });
  try { sessionStorage.setItem(LEO_ATTR_KEY, payload); } catch (_) {}
  try { localStorage.setItem(LEO_ATTR_KEY, payload); } catch (_) {}
}
function detectAttributionFromUrl(searchStr) {
  let sp;
  try { sp = new URLSearchParams(searchStr != null ? searchStr : location.search); } catch (_) { return ""; }
  const srcParam = sanitizeSourceTag(sp.get("src"), false);
  if (srcParam) return srcParam;
  const utmSource = sanitizeSourceTag(sp.get("utm_source"), false);
  const utmCamp = sanitizeSourceTag(sp.get("utm_campaign"), false);
  if (utmSource) {
    if (utmCamp && utmCamp !== utmSource) {
      if (utmCamp.startsWith(utmSource + "-") || utmCamp.startsWith(utmSource + "_")) return utmCamp.slice(0, 24);
      return (utmSource + "-" + utmCamp).slice(0, 24);
    }
    return utmSource;
  }
  const refParam = sanitizeSourceTag(sp.get("ref"), false);
  if (refParam) return refParam;
  if (utmCamp) return (utmCamp.startsWith("x-") ? utmCamp : ("x-" + utmCamp)).slice(0, 24);
  return "";
}
function captureSignupSource() {
  const fromUrl = detectAttributionFromUrl();
  if (fromUrl) {
    const rec = { src: fromUrl, landing: location.pathname || "/", ts: Date.now() };
    saveAttribution(rec);
    return rec;
  }
  const fromRef = sourceFromReferrer(typeof document !== "undefined" ? document.referrer : "");
  if (fromRef) {
    const rec = { src: fromRef, landing: location.pathname || "/", ts: Date.now() };
    saveAttribution(rec);
    return rec;
  }
  return readStoredAttribution() || { src: "direct", landing: location.pathname || "/", ts: Date.now() };
}
function getSignupSlot(form) {
  if (!form || !form.closest) return "page";
  if (form.closest(".leo-pop")) return "popup";
  if (form.closest(".leo-bar")) return "bar";
  if (form.closest("[data-leo-top-signup]")) return "top";
  if (form.closest("#footer, footer")) return "footer";
  if ((form.getAttribute("data-list") || "") === "member-email") return "member";
  return "page";
}
function formatSignupSource(form) {
  const attr = captureSignupSource();
  const tag = (attr && attr.src) || "direct";
  const slot = getSignupSlot(form);
  const path = String(location.pathname || "/");
  const prefix = "src=" + tag + " | ";
  const suffix = " [" + slot + "]";
  const maxPath = Math.max(4, 80 - prefix.length - suffix.length);
  const safePath = path.length > maxPath ? (path.slice(0, maxPath - 1) + "~") : path;
  return (prefix + safePath + suffix).slice(0, 80);
}
if (typeof window !== "undefined") {
  captureSignupSource();
  window.__leoGetAttribution = captureSignupSource;
  window.__leoGetSignupSource = formatSignupSource;
}

function wireAllSignupForms(root) {
  const scope = root || document;
  // Wired forms are marked with a JS property, never an attribute: prerendered pages save the HTML
  // after this runs, and a saved attribute made the next visit skip the form (HO-0096 item 4).
  const forms = scope.querySelectorAll("form.lydia-signup-form");
  forms.forEach(function (form) {
    if (form.__leoSignupWired) return;
    form.__leoSignupWired = true;
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      const emailEl = form.querySelector('[name="email"]');
      const email = emailEl ? emailEl.value.trim() : "";
      if (!email) return;

      const botEl = form.querySelector('[name="bot-field"]');
      const subIdEl = form.querySelector('[name="subscription-id"]');
      const list = form.getAttribute("data-list") || "newsletter";
      const thanks = form.getAttribute("data-thanks") || "You are on the list.";
      const errorEl = form.querySelector(".signup-error");
      const submitBtn = form.querySelector('button[type="submit"]');

      const typo = suggestEmailTypo(email);
      if (typo) {
        showSignupError(form, errorEl, "Check that email address. Did you mean " + typo + "?");
        if (emailEl) emailEl.focus();
        return;
      }

      if (errorEl) errorEl.textContent = "";
      if (submitBtn) submitBtn.disabled = true;

      const nameEl = form.querySelector('[name="name"]');
      if (botEl && botEl.value) {   // honeypot filled: a bot, drop it quietly
        form.outerHTML = '<div class="small" style="color:#2f9e44;font-weight:600">' + thanks + '</div>';
        return;
      }
      const attrSnap = captureSignupSource();
      const signupSlot = getSignupSlot(form);
      const formattedSource = formatSignupSource(form);
      try {
        const res = await fetch(SIGNUP_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
          body: new URLSearchParams({
            email: email,
            name: nameEl ? nameEl.value.trim() : "",
            list: list,
            // Zero-PII channel tag + signup page + slot within the Worker's 80-char limit (Foundation Checklist #3).
            source: formattedSource,
            "bot-field": "",
            "subscription-id": subIdEl ? subIdEl.value : ""
          }).toString()
        });
        if (!res.ok) {
          let message = "We could not save your sign up. Please try again in a minute.";
          try { const body = await res.json(); if (body && body.error) message = body.error; } catch (_) { /* keep default */ }
          showSignupError(form, errorEl, message);
          return;
        }
        let emailed = false;
        try { const body = await res.json(); emailed = !!(body && body.emailed); } catch (_) { /* older service: no note */ }
        try { localStorage.setItem("leo_signed_up", String(Date.now())); } catch (_) {}   // the sign-up pop up never shows again
        // GA4 key events (Lynold, Nov 27 & Dec 16): list, page, slot, form_id, and channel source. No email or name is sent.
        try {
          const cleanSrc = (attrSnap && sanitizeSourceTag(attrSnap.src, true)) || "direct";
          const cleanPath = (typeof window !== "undefined" && window.LeoFunnel && window.LeoFunnel.sanitizePath)
            ? window.LeoFunnel.sanitizePath(location.pathname)
            : String(location.pathname || "/").split(/[?#]/)[0].slice(0, 80);
          if (typeof gtag === "function") {
            const evParams = {
              method: list,
              page_path: cleanPath,
              signup_page: cleanPath,
              form_id: form.id || signupSlot,
              signup_form: signupSlot,
              signup_source: cleanSrc
            };
            gtag("event", "sign_up", evParams);
            gtag("event", "generate_lead", evParams);
          }
          if (list !== "member-email" && typeof window !== "undefined" && window.LeoFunnel && window.LeoFunnel.trackFreeSignup) {
            window.LeoFunnel.trackFreeSignup(signupSlot, list);
          }
        } catch (_) {}
        const done = form.closest(".leo-pop");
        if (list === "member-email") {
          form.outerHTML = '<div class="small" style="color:#2f9e44;font-weight:600">' + thanks + (emailed ? ' A confirmation email is on its way.' : '') + '</div>';
          if (done) setTimeout(function () { closeSignupPopup(); }, 3500);
        } else {
          const isDark = !!(form.closest(".leo-conv, .lead-box, .nfl-signup, .free-box, .leo-pop") && !form.closest(".leo-pop"));
          form.outerHTML = '<div class="leo-post-signup' + (isDark ? ' dark' : '') + '">'
            + '<div class="lps-ok">&#10003; ' + thanks + (emailed ? ' Check your inbox for the confirmation email.' : '') + '</div>'
            + '<div class="lps-sub">While you wait for the next free card, see what Leo Members get before every NFL &amp; NBA slate (full call reasoning + morning miss reviews):</div>'
            + '<div class="lps-actions">'
            + '<a class="lps-btn primary" href="/membership/?src=post-signup#join">Start 7-Day Free Trial ($0 today, then $10/wk) &rarr;</a>'
            + '<a class="lps-btn" href="/membership/?src=post-signup#samples">Read a Member Brief Sample</a>'
            + '</div></div>';
        }
      } catch (err) {
        showSignupError(form, errorEl, "We could not save your sign up. Check your connection and try again.");
      } finally {
        if (submitBtn && submitBtn.isConnected) submitBtn.disabled = false;
      }
    });
    // The terms line under every sign up form (launch plan day 2).
    const next = form.nextElementSibling;
    if (!(next && next.classList && next.classList.contains("signup-terms"))) {
      form.insertAdjacentHTML("afterend", '<div class="signup-terms dim small" style="margin-top:6px;font-size:.75rem;line-height:1.4">' + SIGNUP_TERMS_LINE + '</div>');
    }
  });
  if (typeof window !== "undefined" && window.__leoHydrateProof) window.__leoHydrateProof(scope);
}

function showSignupError(form, errorEl, message) {
  if (errorEl) { errorEl.textContent = message; return; }
  form.insertAdjacentHTML("beforeend", '<div class="signup-error small" style="color:#c0392b;margin-top:6px">' + escapeHtml(message) + '</div>');
}

function renderFooter() {
  const el = document.getElementById("footer");
  if (!el) return;
  el.innerHTML = '<div style="max-width:420px;margin:0 auto 14px">'
    + '<form class="lydia-signup-form" data-list="free-preview" style="display:flex;gap:8px">'
    + '<input type="email" name="email" required placeholder="you@email.com" style="flex:1;min-width:0">'
    + '<input type="hidden" name="bot-field">'
    + '<button class="btn blue" type="submit">Free card by email</button>'
    + '</form>'
    + '<div class="dim small" style="margin-top:5px">Leo&rsquo;s game-day card and model reads, free by email. Unsubscribe anytime.</div>'
    + '</div>'
    + '<div style="margin-bottom:6px;font-weight:700">New Dawn Horizon (ND Horizon) &middot; Leo Sports Predictions &amp; Analytics</div>'
    + "Leo provides analysis and education only, not betting advice. "
    + "Odds and stats can change quickly; always verify with your sportsbook. "
    // 1-800-GAMBLER moved to a New Jersey operator in Jan 2026; NCPG's national
    // helpline is now 1-800-MY-RESET (1-800-697-3738).
    + "21+. Please bet responsibly. If gambling stops being fun, call 1-800-MY-RESET (1-800-697-3738)."
    + '<div style="margin-top:8px"><a href="/member-hub/">Member Hub</a> &middot; <a href="/about/">About New Dawn Horizon</a> &middot; <a href="/methodology/">Methodology</a> &middot; <a href="/tools/">Calculators</a> &middot; <a href="/data-feed/">Open Data</a> &middot; <a href="/writers/lynold/">Lynold Rivera</a> &middot; <a href="/privacy/">Privacy</a> &middot; <a href="/terms/">Terms</a> &middot; <a href="/refunds/">Refunds</a> &middot; <a href="mailto:support@ndhorizon.com">Contact</a></div>';
  wireAllSignupForms(el);
  scheduleSignupPopup();
  scheduleSignupBar();
}

// ---------- Sticky sign-up bar (Lynold, 2026-12-14: "reshape ... so the viewers turn into readers") ----------
// GA4, Nov 16 to Dec 13: real visitors on the top landing pages averaged 6 to 50 seconds, and the
// in-page sign-up box sits 2 to 17 phone screens down (matchup pages 11,000px). Most visitors leave
// before the 14 second pop up. This slim bar gives every reader one tap to the free card from the
// first screen: it appears after 4 seconds or the first scroll, sits at the bottom, and goes away
// for 3 days when closed and for good after a sign-up. It hides while the pop up is open.
const SIGNUP_BAR = { KEY_CLOSED: "leo_bar_closed", AWAY_DAYS: 3, WAIT_MS: 4000 };
function isSignupExcludedPath() {
  const p = location.pathname || "";
  if (/^\/(membership|member-hub|terms|privacy|refunds|gym|research|x|x-live|desk|member-brief)(\/|$)/.test(p)) return true;
  if (/^\/(nba|nfl)\/member-brief(\/|$)/.test(p)) return true;
  if (/[?&]embed=1(&|$)/.test(location.search || "")) return true;
  return false;
}
function signupBarAllowed() {
  try {
    if (navigator.webdriver) return false;
    if (isSignupExcludedPath()) return false;
    if (localStorage.getItem(SIGNUP_POPUP.KEY_DONE)) return false;
    const closed = +localStorage.getItem(SIGNUP_BAR.KEY_CLOSED) || 0;
    if (closed && Date.now() - closed < SIGNUP_BAR.AWAY_DAYS * 864e5) return false;
    return true;
  } catch (_) { return false; }
}
function scheduleSignupBar() {
  if (window.__leoBarScheduled || !signupBarAllowed()) return;
  window.__leoBarScheduled = true;
  let shown = false;
  const go = function () {
    if (shown) return; shown = true;
    window.removeEventListener("scroll", go);
    clearTimeout(t);
    showSignupBar();
  };
  const t = setTimeout(go, SIGNUP_BAR.WAIT_MS);
  window.addEventListener("scroll", go, { passive: true, once: true });
}
function showSignupBar() {
  if (document.querySelector(".leo-bar") || !signupBarAllowed()) return;
  const sport = /^\/nba(\/|$)/.test(location.pathname) ? "NBA" : (/^\/nfl(\/|$)/.test(location.pathname) ? "NFL" : "NFL and NBA");
  if (!document.getElementById("leo-bar-css")) {
    document.head.insertAdjacentHTML("beforeend", '<style id="leo-bar-css">'
      + '.leo-bar{position:fixed;left:0;right:0;bottom:0;z-index:9990;background:var(--navy-deep,#141D29);color:#fff;'
      + 'border-top:3px solid var(--accent,#C9A84C);padding:10px 44px calc(10px + env(safe-area-inset-bottom)) 14px;'
      + 'box-shadow:0 -6px 24px rgba(0,0,0,.18);transform:translateY(110%);transition:transform .25s ease}'
      + '.leo-bar.in{transform:translateY(0)}.leo-bar.hide{transform:translateY(110%)}'
      + '.leo-bar-in{max-width:760px;margin:0 auto;display:flex;align-items:center;gap:10px;flex-wrap:wrap}'
      + '.leo-bar-t{font-weight:800;font-size:.92rem;line-height:1.25;flex:1 1 220px}.leo-bar-t span{color:var(--accent,#C9A84C)}'
      + '.leo-bar form{display:flex;gap:6px;flex:1 1 280px;margin:0}.leo-bar input[type=email]{flex:1;min-width:0;padding:9px 10px;border-radius:8px;border:0;font-size:16px}'
      + '.leo-bar button[type=submit]{background:var(--accent,#C9A84C);color:#141D29;border:0;border-radius:8px;font-weight:850;padding:9px 12px;white-space:nowrap;cursor:pointer}'
      + '.leo-bar-x{position:absolute;top:6px;right:6px;width:34px;height:34px;border:0;background:transparent;color:#cfd6df;font-size:22px;cursor:pointer}'
      + '.leo-bar .signup-terms{flex-basis:100%;margin-top:0!important;font-size:.66rem!important;color:#aab4c0}.leo-bar .signup-terms a{color:#e3cf8f}.leo-bar .leo-post-signup{color:#fff}.leo-bar .lps-sub,.leo-bar .lps-actions{display:none}'
      + 'body.leo-bar-on{padding-bottom:96px}'
      + '@media (max-width:600px){.leo-bar{padding-top:8px;padding-bottom:calc(8px + env(safe-area-inset-bottom))}.leo-bar-in{gap:6px}.leo-bar-t{font-size:.82rem;flex-basis:100%}body.leo-bar-on{padding-bottom:120px}}'
      + '</style>');
  }
  document.body.insertAdjacentHTML("beforeend",
    '<div class="leo-bar" role="region" aria-label="Free Leo card by email">'
    + '<button type="button" class="leo-bar-x" aria-label="Close">&times;</button>'
    + '<div class="leo-bar-in">'
    + '<div class="leo-bar-t">Leo&rsquo;s free ' + sport + ' card, <span>every call before the game</span>, graded in public.</div>'
    + '<form class="lydia-signup-form" data-list="free-preview" data-leo-top-signup data-thanks="You are on the list.">'
    + '<input type="email" name="email" required placeholder="you@email.com" aria-label="Email">'
    + '<input type="hidden" name="bot-field">'
    + '<button type="submit">Get it free</button>'
    + '</form><div class="signup-terms">21+ only. By signing up you agree to the <a href="/terms/">Terms</a> and <a href="/privacy/">Privacy Policy</a>. Analysis, not betting advice.</div></div></div>');
  const bar = document.querySelector(".leo-bar");
  document.body.classList.add("leo-bar-on");
  wireAllSignupForms(bar);
  requestAnimationFrame(function () { bar.classList.add("in"); });
  bar.querySelector(".leo-bar-x").addEventListener("click", function () {
    try { localStorage.setItem(SIGNUP_BAR.KEY_CLOSED, String(Date.now())); } catch (_) {}
    bar.classList.remove("in"); document.body.classList.remove("leo-bar-on");
    setTimeout(function () { bar.remove(); }, 260);
  });
  try { if (typeof gtag === "function") gtag("event", "signup_bar_shown", { signup_page: location.pathname }); } catch (_) {}
  // Out of the way while the pop up is open; gone after a sign-up there.
  const sync = function () {
    if (!bar.isConnected) return;
    const pop = document.querySelector(".leo-pop");
    bar.classList.toggle("hide", !!pop);
    let done = false; try { done = !!localStorage.getItem(SIGNUP_POPUP.KEY_DONE); } catch (_) {}
    if (done && !bar.querySelector(".leo-post-signup")) { bar.remove(); document.body.classList.remove("leo-bar-on"); }
  };
  setInterval(sync, 800);
}

// ---------- Sign-up pop up (Lynold, 2026-11-21) ----------
// A small free card offer that a visitor closes with the X, Escape, a tap outside it, or by signing up.
// It waits until the reader has looked at the page (14 seconds or 40% of the way down), shows once,
// then stays away 7 days after a close and for good after a sign-up. On phones it is a sheet at the
// bottom that leaves the page visible (Google treats full-screen pop ups on arrival as intrusive).
// Not on membership, legal, gym or Market Desk pages, nor for automated browsers (the prerender).
const SIGNUP_POPUP = { KEY_CLOSED: "leo_pop_closed", KEY_DONE: "leo_signed_up", WAIT_MS: 14000, SCROLL: 0.4, AWAY_DAYS: 7 };
function signupPopupAllowed() {
  try {
    if (navigator.webdriver) return false;
    if (isSignupExcludedPath()) return false;
    if (localStorage.getItem(SIGNUP_POPUP.KEY_DONE)) return false;
    const closed = +localStorage.getItem(SIGNUP_POPUP.KEY_CLOSED) || 0;
    if (closed && Date.now() - closed < SIGNUP_POPUP.AWAY_DAYS * 864e5) return false;
    return true;
  } catch (_) { return false; }   // no storage: never nag
}
function scheduleSignupPopup() {
  if (window.__leoPopScheduled || !signupPopupAllowed()) return;
  window.__leoPopScheduled = true;
  let fired = false;
  const fire = function () {
    if (fired) return; fired = true;
    window.removeEventListener("scroll", onScroll);
    clearTimeout(timer);
    showSignupPopup();
  };
  const onScroll = function () {
    const h = document.documentElement.scrollHeight - window.innerHeight;
    if (h > 0 && window.scrollY / h >= SIGNUP_POPUP.SCROLL) fire();
  };
  const timer = setTimeout(fire, SIGNUP_POPUP.WAIT_MS);
  window.addEventListener("scroll", onScroll, { passive: true });
}
function showSignupPopup() {
  if (document.querySelector(".leo-pop") || !signupPopupAllowed()) return;
  if (!document.getElementById("leo-pop-css")) {
    document.head.insertAdjacentHTML("beforeend", '<style id="leo-pop-css">'
      + '.leo-pop-back{position:fixed;inset:0;background:rgba(20,29,41,.45);z-index:9998;opacity:0;transition:opacity .2s}'
      + '.leo-pop{position:fixed;z-index:9999;left:50%;top:50%;transform:translate(-50%,-46%);width:min(420px,calc(100vw - 32px));'
      + 'background:var(--bg-card,#FDFBF7);color:var(--text,#2A2620);border:1px solid var(--border,#DED4C2);border-radius:var(--radius,14px);'
      + 'box-shadow:var(--shadow-md,0 18px 48px rgba(42,38,32,.11));padding:24px 22px 18px;opacity:0;transition:opacity .2s,transform .2s}'
      + '.leo-pop.in,.leo-pop-back.in{opacity:1}.leo-pop.in{transform:translate(-50%,-50%)}'
      + '.leo-pop h2{margin:0 26px 6px 0;font-size:1.25rem;line-height:1.25}'
      + '.leo-pop p{margin:0 0 12px;color:var(--text-dim,#675D4F);font-size:.92rem;line-height:1.45}'
      + '.leo-pop form{display:flex;flex-direction:column;gap:8px}.leo-pop input{width:100%;box-sizing:border-box}'
      + '.leo-pop-x{position:absolute;top:8px;right:8px;width:34px;height:34px;border:0;background:transparent;color:var(--text-dim,#675D4F);'
      + 'font-size:22px;line-height:34px;cursor:pointer;border-radius:50%}.leo-pop-x:hover{background:var(--bg-elev,#EDE6D9)}'
      + '.leo-pop-more{margin:10px 0 0;font-size:.85rem;text-align:center}'
      + '@media (max-width:600px){.leo-pop-back{background:rgba(20,29,41,.25)}'
      + '.leo-pop{left:0;right:0;top:auto;bottom:0;width:auto;transform:translateY(100%);border-radius:var(--radius,14px) var(--radius,14px) 0 0;'
      + 'padding:20px 16px calc(14px + env(safe-area-inset-bottom))}.leo-pop.in{transform:translateY(0)}}'
      + '</style>');
  }
  document.body.insertAdjacentHTML("beforeend",
    '<div class="leo-pop-back" data-leo-pop-close></div>'
    + '<div class="leo-pop" role="dialog" aria-modal="true" aria-labelledby="leo-pop-h">'
    + '<button type="button" class="leo-pop-x" aria-label="Close" data-leo-pop-close>&times;</button>'
    + '<h2 id="leo-pop-h">Get Leo&rsquo;s picks free before every game</h2>'
    + '<p>Every NFL and NBA call by email before kickoff or tip, graded the next morning, misses included. Unsubscribe anytime.</p>'
    + '<form class="lydia-signup-form" data-list="free-preview" data-thanks="You are on the list. The next card arrives before the next slate.">'
    + '<input type="text" name="name" autocomplete="given-name" maxlength="80" placeholder="First name (optional)">'
    + '<input type="email" name="email" required autocomplete="email" placeholder="you@email.com">'
    + '<input type="hidden" name="bot-field">'
    + '<button class="btn blue" type="submit">Send me the free card</button>'
    + '</form>'
    + '<p class="leo-pop-more">Want the full reasoning behind every call? <a href="/membership/">Try a week for $10</a></p>'
    + '</div>');
  const pop = document.querySelector(".leo-pop"), back = document.querySelector(".leo-pop-back");
  wireAllSignupForms(pop);
  document.querySelectorAll("[data-leo-pop-close]").forEach(function (b) { b.addEventListener("click", function () { closeSignupPopup(true); }); });
  document.addEventListener("keydown", signupPopupEsc);
  requestAnimationFrame(function () { pop.classList.add("in"); back.classList.add("in"); });
  if (window.matchMedia && window.matchMedia("(min-width: 601px)").matches) {
    const em = pop.querySelector('input[name="email"]'); if (em) setTimeout(function () { em.focus(); }, 220);
  }
}
function signupPopupEsc(e) { if (e.key === "Escape") closeSignupPopup(true); }
function closeSignupPopup(byReader) {
  if (byReader) { try { localStorage.setItem(SIGNUP_POPUP.KEY_CLOSED, String(Date.now())); } catch (_) {} }
  document.removeEventListener("keydown", signupPopupEsc);
  document.querySelectorAll(".leo-pop, .leo-pop-back").forEach(function (el) { el.classList.remove("in"); setTimeout(function () { el.remove(); }, 220); });
}

function escapeHtml(s) {
  const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(s).replace(/[&<>"']/g, function (c) { return map[c]; });
}

// ---------- Permanent matchup URLs ----------
// Every Lab tool links its game headings to the permanent matchup page. The
// function lived nowhere, so `permanentMatchupUrl is not defined` was thrown by
// the Offense Matchup tool (caught, and the raw message shown to users) and by
// the Pitcher Matchup tool (uncaught, leaving it stuck on "Loading…" forever).
//
// The slug must match scripts/generate-matchup-pages.js exactly:
//   {away-short}-vs-{home-short}-prediction-odds-{date}
// with split doubleheaders ordered by first pitch and game 2+ suffixed.
function matchupShortTeam(name) {
  const twoWord = ["Red Sox", "White Sox", "Blue Jays"];
  const s = String(name || "").trim();
  for (const t of twoWord) if (s.endsWith(t)) return t;
  return s.split(" ").pop();
}
function matchupSlugify(v) {
  return String(v).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}
function permanentMatchupUrl(game, allGames, date) {
  // Never throw: a broken link is a nuisance, an exception takes the page down.
  try {
    const away = game.teams.away.team.name;
    const home = game.teams.home.team.name;
    const day = date || game.officialDate || String(game.gameDate || "").slice(0, 10);
    if (!away || !home || !day) return "/mlb/matchups/";
    const base = matchupSlugify(matchupShortTeam(away)) + "-vs-"
      + matchupSlugify(matchupShortTeam(home)) + "-prediction-odds-" + day;

    // Split doubleheaders share a slug, so schedule order decides the suffix.
    let gameNumber = null;
    if (Array.isArray(allGames) && allGames.length > 1) {
      const key = g => matchupShortTeam(g.teams.away.team.name) + "|" + matchupShortTeam(g.teams.home.team.name);
      const mine = key(game);
      const sameMatchup = allGames.filter(function (g) {
        return g && g.teams && g.teams.away && g.teams.home && key(g) === mine;
      });
      if (sameMatchup.length > 1) {
        sameMatchup.sort(function (a, b) {
          return String(a.gameDate || "").localeCompare(String(b.gameDate || ""));
        });
        const index = sameMatchup.findIndex(function (g) { return g.gamePk === game.gamePk; });
        if (index >= 0) gameNumber = index + 1;
      }
    }
    return "/mlb/" + base + (gameNumber && gameNumber > 1 ? "-game-" + gameNumber : "") + "/";
  } catch (e) {
    return "/mlb/matchups/";
  }
}

// Fetch the public results record for trust badges on the homepage / membership page.
// Returns null on any failure so callers can render a graceful fallback.
async function fetchRecord() {
  try {
    const res = await fetch("/data/results.json", { cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json();
    const days = Object.values(data.days || {});
    if (!days.length) return null;
    let w = 0, l = 0;
    for (const d of days) { w += d.wins; l += d.losses; }
    return { wins: w, losses: l, days: days.length, pct: w + l ? w / (w + l) : null };
  } catch (e) { return null; }
}

// ---------- Ballparks (home team -> park, coords, run environment) ----------
const Parks = {
  "Arizona Diamondbacks": { park: "Chase Field", lat: 33.445, lon: -112.067, roof: true, env: "neutral", runFactor: 1.02 },
  "Atlanta Braves": { park: "Truist Park", lat: 33.891, lon: -84.468, roof: false, env: "hitter-friendly", runFactor: 1.05 },
  "Baltimore Orioles": { park: "Camden Yards", lat: 39.284, lon: -76.622, roof: false, env: "neutral", runFactor: 1.00 },
  "Boston Red Sox": { park: "Fenway Park", lat: 42.346, lon: -71.097, roof: false, env: "hitter-friendly", runFactor: 1.06 },
  "Chicago Cubs": { park: "Wrigley Field", lat: 41.948, lon: -87.655, roof: false, env: "wind-dependent", runFactor: 1.02 },
  "Chicago White Sox": { park: "Rate Field", lat: 41.830, lon: -87.634, roof: false, env: "hitter-friendly", runFactor: 1.04 },
  "Cincinnati Reds": { park: "Great American Ball Park", lat: 39.097, lon: -84.507, roof: false, env: "hitter-friendly", runFactor: 1.07 },
  "Cleveland Guardians": { park: "Progressive Field", lat: 41.496, lon: -81.685, roof: false, env: "neutral", runFactor: 0.99 },
  "Colorado Rockies": { park: "Coors Field", lat: 39.756, lon: -104.994, roof: false, env: "extreme hitter's park", runFactor: 1.18 },
  "Detroit Tigers": { park: "Comerica Park", lat: 42.339, lon: -83.049, roof: false, env: "pitcher-friendly", runFactor: 0.95 },
  "Houston Astros": { park: "Daikin Park", lat: 29.757, lon: -95.355, roof: true, env: "neutral", runFactor: 0.99 },
  "Kansas City Royals": { park: "Kauffman Stadium", lat: 39.051, lon: -94.480, roof: false, env: "pitcher-friendly", runFactor: 0.96 },
  "Los Angeles Angels": { park: "Angel Stadium", lat: 33.800, lon: -117.883, roof: false, env: "neutral", runFactor: 1.00 },
  "Los Angeles Dodgers": { park: "Dodger Stadium", lat: 34.074, lon: -118.240, roof: false, env: "pitcher-friendly", runFactor: 0.94 },
  "Miami Marlins": { park: "loanDepot park", lat: 25.778, lon: -80.220, roof: true, env: "pitcher-friendly", runFactor: 0.93 },
  "Milwaukee Brewers": { park: "American Family Field", lat: 43.028, lon: -87.971, roof: true, env: "neutral", runFactor: 1.00 },
  "Minnesota Twins": { park: "Target Field", lat: 44.982, lon: -93.278, roof: false, env: "neutral", runFactor: 0.99 },
  "New York Mets": { park: "Citi Field", lat: 40.757, lon: -73.846, roof: false, env: "pitcher-friendly", runFactor: 0.96 },
  "New York Yankees": { park: "Yankee Stadium", lat: 40.829, lon: -73.926, roof: false, env: "hitter-friendly", runFactor: 1.05 },
  "Athletics": { park: "Sutter Health Park", lat: 38.580, lon: -121.513, roof: false, env: "neutral", runFactor: 1.01 },
  "Philadelphia Phillies": { park: "Citizens Bank Park", lat: 39.906, lon: -75.166, roof: false, env: "hitter-friendly", runFactor: 1.06 },
  "Pittsburgh Pirates": { park: "PNC Park", lat: 40.447, lon: -80.006, roof: false, env: "pitcher-friendly", runFactor: 0.97 },
  "San Diego Padres": { park: "Petco Park", lat: 32.707, lon: -117.157, roof: false, env: "pitcher-friendly", runFactor: 0.93 },
  "San Francisco Giants": { park: "Oracle Park", lat: 37.778, lon: -122.389, roof: false, env: "strong pitcher's park", runFactor: 0.91 },
  "Seattle Mariners": { park: "T-Mobile Park", lat: 47.591, lon: -122.332, roof: true, env: "strong pitcher's park", runFactor: 0.92 },
  "St. Louis Cardinals": { park: "Busch Stadium", lat: 38.622, lon: -90.193, roof: false, env: "pitcher-friendly", runFactor: 0.97 },
  "Tampa Bay Rays": { park: "home park", lat: 27.768, lon: -82.653, roof: true, env: "neutral", runFactor: 0.98 },
  "Texas Rangers": { park: "Globe Life Field", lat: 32.747, lon: -97.084, roof: true, env: "neutral", runFactor: 1.00 },
  "Toronto Blue Jays": { park: "Rogers Centre", lat: 43.641, lon: -79.389, roof: true, env: "hitter-friendly", runFactor: 1.03 },
  "Washington Nationals": { park: "Nationals Park", lat: 38.873, lon: -77.007, roof: false, env: "neutral", runFactor: 0.98 }
};

function windCompass(deg) {
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}

// Forecast at first pitch from Open-Meteo (free, no key). Returns null on any failure.
const _wxCache = {};
async function gameWeather(homeTeam, gameIso) {
  const pk = Parks[homeTeam];
  if (!pk) return null;
  try {
    if (!_wxCache[homeTeam]) {
      const res = await fetch("https://api.open-meteo.com/v1/forecast?latitude=" + pk.lat +
        "&longitude=" + pk.lon +
        "&hourly=temperature_2m,wind_speed_10m,wind_direction_10m" +
        "&temperature_unit=fahrenheit&wind_speed_unit=mph&forecast_days=3&timezone=auto");
      if (!res.ok) return null;
      _wxCache[homeTeam] = await res.json();
    }
    const h = _wxCache[homeTeam].hourly;
    if (!h || !h.time) return null;
    const target = new Date(gameIso).getTime();
    let best = 0, bestDiff = Infinity;
    for (let i = 0; i < h.time.length; i++) {
      const diff = Math.abs(new Date(h.time[i]).getTime() - target);
      if (diff < bestDiff) { bestDiff = diff; best = i; }
    }
    return {
      temp: Math.round(h.temperature_2m[best]),
      wind: Math.round(h.wind_speed_10m[best]),
      dir: windCompass(h.wind_direction_10m[best])
    };
  } catch (e) { return null; }
}

// Wire any signup forms already present in the static HTML (matchup pages,
// preview pages, membership page). Safe no-op if none exist on this page.
// This script tag is placed at the end of <body>, after the page's own HTML,
// so the forms are already in the DOM by the time this line runs.
wireAllSignupForms();

// ---------- Embeddable Free Calculator Widgets (?embed=1 + 1-click copy box) ----------
(function initCalculatorEmbed() {
  try {
    const p = String(location.pathname || "").toLowerCase();
    const CALC_META = {
      "/tools/hedge-bet-calculator/": { name: "Leo Free Hedge Bet Calculator", h: 640 },
      "/tools/arbitrage-calculator/": { name: "Leo Free Arbitrage Calculator", h: 640 },
      "/tools/hold-calculator/": { name: "Leo Free Hold & Vig Calculator", h: 620 },
      "/tools/parlay-odds-calculator/": { name: "Leo Free Parlay Odds & Hold Calculator", h: 720 },
      "/tools/kelly-criterion-calculator/": { name: "Leo Free Kelly Criterion Calculator", h: 640 },
      "/tools/implied-probability-converter/": { name: "Leo Free Odds & Implied Probability Converter", h: 620 },
      "/no-vig-odds-calculator-guide/": { name: "Leo Free No-Vig Fair Odds & +EV Calculator", h: 700 }
    };
    const meta = CALC_META[p];
    if (!meta) return;
    const shell = document.querySelector(".calc-shell, .nv-shell");
    if (!shell) return;

    const isEmbed = new URLSearchParams(location.search).get("embed") === "1";
    const fullUrl = "https://ndhorizon.com" + p;
    const embedUrl = fullUrl + "?embed=1";

    if (isEmbed) {
      document.documentElement.classList.add("leo-embed");
      const st = document.createElement("style");
      st.textContent = [
        "html.leo-embed,html.leo-embed body{background:#F5F0E8!important;margin:0;padding:0}",
        "html.leo-embed #nav,html.leo-embed #footer,html.leo-embed .calc-hero,html.leo-embed .bc,html.leo-embed .crumbs,html.leo-embed .leo-pop-back,html.leo-embed .leo-pop,html.leo-embed .leo-bar{display:none!important}",
        "html.leo-embed main{max-width:860px!important;margin:0 auto!important;padding:10px!important}",
        "html.leo-embed main > *:not(.calc-shell):not(.nv-shell):not(.post):not(.leo-embed-credit){display:none!important}",
        "html.leo-embed article.post > *:not(.nv-shell):not(.leo-embed-credit){display:none!important}",
        "html.leo-embed .calc-shell,html.leo-embed .nv-shell{margin:0!important}",
        ".leo-embed-credit{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:10px 0 2px;padding:8px 12px;background:#1A2535;color:#F5F0E8;border-radius:10px;font-size:.76rem}",
        ".leo-embed-credit a{color:#E4C878;font-weight:800;text-decoration:none}"
      ].join("");
      document.head.appendChild(st);
      const bar = document.createElement("div");
      bar.className = "leo-embed-credit";
      bar.innerHTML = '<span>Free ad-free calculator by <strong>Leo (New Dawn Horizon)</strong></span><a href="' + fullUrl + '" target="_blank" rel="noopener">Open full tool on ndhorizon.com &rarr;</a>';
      shell.insertAdjacentElement("afterend", bar);
      return;
    }

    const snippet = '<iframe src="' + embedUrl + '" title="' + meta.name + '" width="100%" height="' + meta.h + '" style="border:1px solid #E5DEC9;border-radius:14px;max-width:860px" loading="lazy"></iframe>\n<p style="font-size:12px;margin:6px 0 0">Free calculator by <a href="' + fullUrl + '" target="_blank" rel="noopener">' + meta.name + ' (ndhorizon.com)</a></p>';
    const box = document.createElement("details");
    box.className = "leo-embed-box";
    box.style.cssText = "margin:14px 0 22px;background:#FFFDF9;border:1px solid #E5DEC9;border-radius:12px;padding:10px 14px";
    box.innerHTML =
      '<summary style="cursor:pointer;font-size:.82rem;font-weight:800;color:#1A2535;list-style:none;display:flex;justify-content:space-between;align-items:center;gap:8px">'
      + '<span>&lt;/&gt; Embed this free calculator on your blog, Substack or website</span>'
      + '<span style="font-size:.74rem;color:#7A5D14">Free &middot; Zero ads</span>'
      + '</summary>'
      + '<div style="margin-top:10px">'
      + '<p class="small dim" style="margin:0 0 8px">Copy and paste this HTML snippet to embed an interactive, ad-free version on any page.</p>'
      + '<textarea readonly rows="3" aria-label="Calculator embed code" style="width:100%;box-sizing:border-box;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.76rem;padding:8px 10px;border:1px solid #D8CEB8;border-radius:8px;background:#F8F4EC;color:#1A2535"></textarea>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px">'
      + '<button type="button" class="btn secondary leo-copy-embed" style="font-size:.8rem;padding:6px 12px">Copy Embed Code</button>'
      + '<a href="' + p + '?embed=1" target="_blank" rel="noopener" class="small" style="font-weight:700;color:#1A2535">Preview clean embed &rarr;</a>'
      + '</div></div>';
    const ta = box.querySelector("textarea");
    ta.value = snippet;
    const btn = box.querySelector(".leo-copy-embed");
    btn.addEventListener("click", function () {
      ta.select();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(snippet).then(function () {
          btn.textContent = "Copied!";
          setTimeout(function () { btn.textContent = "Copy Embed Code"; }, 1800);
        }).catch(function () { document.execCommand("copy"); btn.textContent = "Copied!"; });
      } else {
        document.execCommand("copy");
        btn.textContent = "Copied!";
        setTimeout(function () { btn.textContent = "Copy Embed Code"; }, 1800);
      }
    });
    shell.insertAdjacentElement("afterend", box);
  } catch (e) {}
})();

// ---------- High-Contrast Signup Box Contrast, Live Proof Strip & #signup Arrival ----------
(function initSignupConversion() {
  try {
    if (!document.getElementById("leo-conv-css")) {
      const st = document.createElement("style");
      st.id = "leo-conv-css";
      st.textContent = [
        ".leo-conv .signup-terms{color:rgba(245,240,232,.72)!important}",
        ".leo-conv .signup-terms a{color:#E4C878!important}",
        ".leo-conv .signup-error{color:#FCA5A5!important;font-weight:700}",
        ".leo-conv button[type='submit']:hover{filter:brightness(1.06)}",
        ".leo-proof-strip{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 8px}",
        ".leo-proof-chip{display:inline-block;padding:3px 9px;border-radius:999px;font-size:.73rem;font-weight:800;background:rgba(201,168,76,.16);border:1px solid rgba(201,168,76,.42);color:#F3DFA0;text-decoration:none}",
        ".leo-proof-chip:hover{background:rgba(201,168,76,.26)}",
        ".leo-conv.leo-hash-focus{box-shadow:0 0 0 3px #E4C878,0 12px 30px rgba(26,37,53,.24)!important}",
        ".leo-post-signup{background:#F7F5EE;border:1px solid rgba(26,37,53,.14);border-left:4px solid #C9A84C;border-radius:12px;padding:12px 14px;margin-top:4px;text-align:left}",
        ".leo-post-signup.dark{background:rgba(255,255,255,.08);border-color:rgba(201,168,76,.45);color:#F5F0E8}",
        ".leo-post-signup .lps-ok{font-size:.88rem;font-weight:800;color:#2F6E4A}",
        ".leo-post-signup.dark .lps-ok{color:#7EE2A8}",
        ".leo-post-signup .lps-sub{font-size:.81rem;line-height:1.45;margin:6px 0 10px;color:#464036}",
        ".leo-post-signup.dark .lps-sub{color:rgba(245,240,232,.86)}",
        ".leo-post-signup .lps-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}",
        ".leo-post-signup .lps-btn{display:inline-block;padding:8px 12px;border-radius:9px;font-size:.79rem;font-weight:800;text-decoration:none;border:1px solid rgba(26,37,53,.22);color:#1A2535;background:#fff}",
        ".leo-post-signup.dark .lps-btn{border-color:rgba(245,240,232,.32);color:#F5F0E8;background:rgba(255,255,255,.08)}",
        ".leo-post-signup .lps-btn.primary{background:#C9A84C;border-color:#C9A84C;color:#141D29}"
      ].join("");
      document.head.appendChild(st);
    }

    // Highlight #signup cleanly when arriving from X first replies.
    if (String(location.hash || "").toLowerCase() === "#signup") {
      const target = document.getElementById("signup");
      if (target) {
        target.classList.add("leo-hash-focus");
        setTimeout(function () { try { target.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (_) {} }, 120);
      }
    }

    // Hydrate live verified graded-record chips from repo JSON (never hardcoded).
    const fmtU = function (v) { const n = Number(v || 0); return (n >= 0 ? "+" : "") + n.toFixed(2) + "u"; };
    const fmtN = function (n) { return n < 50 ? (n + " of 50 graded") : (n + " graded"); };
    const cache = {};
    const fetchJson = function (u) {
      if (!cache[u]) {
        cache[u] = fetch(u + "?v=" + Date.now(), { cache: "no-store" })
          .then(function (r) { return r.ok ? r.json() : null; })
          .catch(function () { return null; });
      }
      return cache[u];
    };
    const pathLow = String(location.pathname || "").toLowerCase();
    const resolveKind = function (raw) {
      if (raw && raw !== "auto") return raw;
      if (pathLow.startsWith("/nfl/")) return "nfl";
      if (pathLow.startsWith("/nba/")) return "nba";
      if (pathLow.startsWith("/mlb/")) return "mlb";
      return "all";
    };

    function hydrateProof(root) {
      const strips = (root || document).querySelectorAll("[data-leo-proof-strip]");
      if (!strips.length) return;
      const kinds = new Set();
      strips.forEach(function (el) { kinds.add(resolveKind(el.getAttribute("data-leo-proof-strip"))); });
      const needNfl = kinds.has("nfl") || kinds.has("all");
      const needNba = kinds.has("nba") || kinds.has("all");
      const needMlb = kinds.has("mlb") || kinds.has("all");
      Promise.all([
        needNfl ? fetchJson("/data/nfl/results-review.json") : null,
        needNfl ? fetchJson("/data/nfl/rec-picks/record.json") : null,
        needNba ? fetchJson("/data/nba/prop-picks/record.json") : null,
        needMlb ? fetchJson("/data/review/mlb-2026/summary.json") : null
      ]).then(function (arr) {
        const nflRev = arr[0], nflRec = arr[1], nbaProps = arr[2], mlbSum = arr[3];
        const nflChips = [];
        if (nflRev && nflRev.three) {
          const sp = nflRev.three.spread, ml = nflRev.three.ml;
          if (sp && (sp.w + sp.l) > 0 && Number(sp.units) > 0) nflChips.push('<a class="leo-proof-chip" href="/nfl/results/">NFL Spread ' + sp.w + "-" + sp.l + " (" + fmtU(sp.units) + ", " + fmtN(sp.w + sp.l + (sp.p || 0)) + ")</a>");
          if (ml && (ml.w + ml.l) > 0 && Number(ml.units) > 0) nflChips.push('<a class="leo-proof-chip" href="/nfl/results/">NFL ML ' + ml.w + "-" + ml.l + " (" + fmtU(ml.units) + ", " + fmtN(ml.w + ml.l + (ml.p || 0)) + ")</a>");
        }
        if (nflRec && nflRec.graded > 0 && Number(nflRec.units) > 0) {
          nflChips.push('<a class="leo-proof-chip" href="/nfl/receiving-yards/">WR Yards ' + nflRec.won + "-" + nflRec.lost + " (" + fmtU(nflRec.units) + ", " + fmtN(nflRec.graded) + ")</a>");
        }
        if (!nflChips.length) nflChips.push('<a class="leo-proof-chip" href="/nfl/results/">All NFL reads frozen before kickoff &middot; Public ledger</a>');

        const nbaChips = [];
        if (nbaProps && nbaProps.graded > 0) {
          nbaChips.push('<a class="leo-proof-chip" href="/nba/leans/">NBA Leans ' + nbaProps.won + "-" + nbaProps.lost + " (" + nbaProps.graded + " graded, " + fmtU(nbaProps.units) + ")</a>");
        }
        if (!nbaChips.length) {
          nbaChips.push('<a class="leo-proof-chip" href="/nba/leans/">Every NBA read frozen pre-tip &middot; Graded public</a>');
          nbaChips.push('<a class="leo-proof-chip" href="/methodology/">Zero market inputs inside the model</a>');
        }

        const mlbChips = [];
        const mlbMl = mlbSum && mlbSum.official_picks && mlbSum.official_picks.moneyline && mlbSum.official_picks.moneyline.frozen;
        if (mlbMl && mlbMl.record && Number(mlbMl.units) > 0) {
          mlbChips.push('<a class="leo-proof-chip" href="/results/">MLB 2026 ML ' + mlbMl.record + " (" + fmtU(mlbMl.units) + ")</a>");
        }
        mlbChips.push('<a class="leo-proof-chip" href="/results/">Every pick frozen pre-first-pitch &middot; Misses kept</a>');

        strips.forEach(function (el) {
          const k = resolveKind(el.getAttribute("data-leo-proof-strip"));
          const chips = k === "nfl" ? nflChips
            : k === "nba" ? nbaChips
            : k === "mlb" ? mlbChips
            : [].concat(nbaChips.slice(0, 1), nflChips.slice(0, 2), mlbChips.slice(0, 1));
          if (chips.length) el.innerHTML = chips.join("");
        });
      }).catch(function () {});
    }
    window.__leoHydrateProof = hydrateProof;
    hydrateProof(document);
  } catch (e) {}
})();

// ---------- Zero-PII 5-Stage Funnel Measurement (visit -> free_signup -> trial_click -> trial_start -> paid) ----------
// Counts every funnel stage by sanitized source tag (?src=, ?utm_source=, ?ref=, or referrer host)
// with zero personal details (no emails, names, phone numbers, PayPal subscription IDs, or IPs).
(function initFunnelMeasurement() {
  if (typeof window === "undefined") return;
  try {
    const STAGES = ["visit", "free_signup", "trial_click", "trial_start", "paid"];
    const KEY_VISIT = "leo_funnel_visit_v1";
    const KEY_LAST_PLAN = "leo_funnel_last_plan_v1";
    const KEY_TRIAL_START = "leo_funnel_trial_start_v1";
    const KEY_PAID = "leo_funnel_paid_v1";
    const PII_KEY_RE = /(email|mail|name|phone|tel|sub_?id|subscription_?id|subscriber_?id|payer|user_?id|client_?id|ip_?addr|^ip$|address|token|secret)/i;
    const PII_VAL_RE = /(@|%40|mailto:|tel:|https?:\/\/|www\.|\b\d{1,3}(?:\.\d{1,3}){3}\b|\bi-[a-z0-9]{8,}\b)/i;
    const PLAN_WEEKLY_ID = "p-9v0708598b332941fnmlrrzy";
    const PLAN_MONTHLY_ID = "p-80k39906hm965882knma4owa";
    const lastClickAt = {};

    function readSession(key) {
      try { return sessionStorage.getItem(key) || ""; } catch (_) { return ""; }
    }
    function writeSession(key, val) {
      try { sessionStorage.setItem(key, String(val)); } catch (_) {}
    }

    function sanitizePath(raw) {
      const base = String(raw || "/").split(/[?#]/)[0].trim();
      if (!base || PII_VAL_RE.test(base) || base.replace(/\D/g, "").length >= 10) return "/";
      const clean = base.replace(/[^a-zA-Z0-9/._-]/g, "");
      if (!clean) return "/";
      return (clean.charAt(0) === "/" ? clean : "/" + clean).slice(0, 80);
    }

    function sanitizePlanType(raw) {
      const s = String(raw || "").trim().toLowerCase();
      if (!s) return "unknown";
      if (s === "weekly_trial" || s === "trial" || s === "weekly" || s === PLAN_WEEKLY_ID || /week|trial/.test(s)) {
        return s === "weekly" ? "weekly" : "weekly_trial";
      }
      if (s === "monthly" || s === PLAN_MONTHLY_ID || /month/.test(s)) return "monthly";
      return "unknown";
    }

    function sanitizeSlot(raw) {
      const s = String(raw || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24);
      return s || "page";
    }

    function sanitizeSport(raw) {
      const s = String(raw || "").trim().toUpperCase();
      if (s === "NFL" || s === "NBA" || s === "MLB") return s;
      const fromUrl = typeof Sport !== "undefined" && Sport.fromPath ? Sport.fromPath() : null;
      return fromUrl || "ALL";
    }

    function currentSource() {
      const attr = typeof captureSignupSource === "function" ? captureSignupSource() : null;
      const clean = sanitizeSourceTag(attr && attr.src, true);
      return clean || "direct";
    }

    function stripPiiParams(params) {
      const out = {};
      if (!params || typeof params !== "object") return out;
      const keys = Object.keys(params);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (!k || PII_KEY_RE.test(k)) continue;
        const v = params[k];
        if (v == null) continue;
        if (typeof v === "number" || typeof v === "boolean") {
          out[k] = v;
          continue;
        }
        const s = String(v).trim();
        if (!s || PII_VAL_RE.test(s) || s.replace(/\D/g, "").length >= 10) continue;
        out[k] = s.slice(0, 80);
      }
      return out;
    }

    function emit(eventName, rawParams) {
      const params = stripPiiParams(rawParams);
      try {
        if (typeof gtag === "function") gtag("event", eventName, params);
      } catch (_) {}
      try {
        if (typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
          window.dispatchEvent(new CustomEvent("leo:funnel", { detail: { event: eventName, params: params } }));
        }
      } catch (_) {}
      return { event: eventName, params: params };
    }

    function trackVisit(opts) {
      const o = opts || {};
      if (!o.force && typeof navigator !== "undefined" && navigator.webdriver) return null;
      const src = o.source ? (sanitizeSourceTag(o.source, true) || "direct") : currentSource();
      const explicitUrlSrc = typeof detectAttributionFromUrl === "function" ? detectAttributionFromUrl() : "";
      const prev = readSession(KEY_VISIT);
      if (!o.force && prev && (!explicitUrlSrc || prev === src)) return null;
      writeSession(KEY_VISIT, src);
      return emit("funnel_visit", {
        funnel_stage: "visit",
        source: src,
        landing_path: sanitizePath(o.landingPath || (typeof location !== "undefined" ? location.pathname : "/")),
        sport: sanitizeSport(o.sport)
      });
    }

    function trackFreeSignup(slot, list, opts) {
      const o = opts || {};
      const cleanList = String(list || "free-preview").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24) || "free-preview";
      if (cleanList === "member-email" && !o.force) return null;
      return emit("funnel_free_signup", {
        funnel_stage: "free_signup",
        source: o.source ? (sanitizeSourceTag(o.source, true) || "direct") : currentSource(),
        page_path: sanitizePath(o.pagePath || (typeof location !== "undefined" ? location.pathname : "/")),
        slot: sanitizeSlot(slot),
        list: cleanList
      });
    }

    function trackTrialClick(planType, slot, opts) {
      const o = opts || {};
      const plan = sanitizePlanType(planType);
      const cleanSlot = sanitizeSlot(slot || "cta");
      const now = Date.now();
      const dedupeKey = plan + "|" + cleanSlot;
      if (!o.force && lastClickAt[dedupeKey] && (now - lastClickAt[dedupeKey]) < 1500) return null;
      lastClickAt[dedupeKey] = now;
      if (plan !== "unknown") writeSession(KEY_LAST_PLAN, plan);
      return emit("funnel_trial_click", {
        funnel_stage: "trial_click",
        source: o.source ? (sanitizeSourceTag(o.source, true) || "direct") : currentSource(),
        plan_type: plan,
        page_path: sanitizePath(o.pagePath || (typeof location !== "undefined" ? location.pathname : "/")),
        slot: cleanSlot
      });
    }

    function trackTrialStart(planType, opts) {
      const o = opts || {};
      if (!o.force && readSession(KEY_TRIAL_START)) return null;
      const plan = sanitizePlanType(planType || readSession(KEY_LAST_PLAN) || "weekly_trial");
      writeSession(KEY_TRIAL_START, plan);
      return emit("funnel_trial_start", {
        funnel_stage: "trial_start",
        source: o.source ? (sanitizeSourceTag(o.source, true) || "direct") : currentSource(),
        plan_type: plan === "unknown" ? "weekly_trial" : plan,
        page_path: sanitizePath(o.pagePath || (typeof location !== "undefined" ? location.pathname : "/"))
      });
    }

    function trackPaid(planType, opts) {
      const o = opts || {};
      if (!o.force && readSession(KEY_PAID)) return null;
      const plan = sanitizePlanType(planType || readSession(KEY_LAST_PLAN) || "monthly");
      writeSession(KEY_PAID, plan);
      return emit("funnel_paid", {
        funnel_stage: "paid",
        source: o.source ? (sanitizeSourceTag(o.source, true) || "direct") : currentSource(),
        plan_type: plan === "unknown" ? "monthly" : plan,
        page_path: sanitizePath(o.pagePath || (typeof location !== "undefined" ? location.pathname : "/"))
      });
    }

    function inferClickSlot(el) {
      if (!el || !el.closest) return "cta";
      const explicit = el.getAttribute && el.getAttribute("data-leo-slot");
      if (explicit) return sanitizeSlot(explicit);
      if (el.closest("#paypal-weekly")) return "paypal-weekly";
      if (el.closest("#paypal-monthly")) return "paypal-monthly";
      if (el.closest("#nav, nav")) return "nav";
      if (el.closest(".leo-post-signup")) return "post-signup";
      if (el.closest(".leo-pop")) return "popup";
      if (el.closest(".leo-bar")) return "bar";
      if (el.closest(".mem-hero, .hero")) return "hero";
      if (el.closest("#footer, footer")) return "footer";
      return "cta";
    }

    function isMembershipCtaHref(href) {
      if (!href) return false;
      const raw = String(href).trim();
      const curPath = sanitizePath(typeof location !== "undefined" ? location.pathname : "/").toLowerCase();
      if (curPath === "/membership/" && raw === "#join") return true;
      let u;
      try { u = new URL(raw, typeof location !== "undefined" ? location.origin : "https://ndhorizon.com"); } catch (_) { return false; }
      const p = String(u.pathname || "").toLowerCase();
      if (p !== "/membership/" && p !== "/membership") return false;
      if (u.hash === "#samples" || u.hash === "#free") return false;
      return true;
    }

    function handleDelegatedClick(e) {
      const target = e && e.target;
      if (!target || !target.closest) return;

      const paypalWrap = target.closest("#paypal-weekly, #paypal-monthly, [data-paypal-plan]");
      if (paypalWrap) {
        const plan = paypalWrap.id === "paypal-monthly"
          ? "monthly"
          : (paypalWrap.getAttribute("data-paypal-plan") || "weekly_trial");
        trackTrialClick(plan, paypalWrap.id || "paypal");
        return;
      }

      const explicitCta = target.closest("[data-leo-trial-cta]");
      if (explicitCta) {
        const plan = explicitCta.getAttribute("data-plan-type") || explicitCta.getAttribute("data-leo-trial-cta") || "weekly_trial";
        trackTrialClick(plan, inferClickSlot(explicitCta));
        return;
      }

      const link = target.closest("a[href]");
      if (link && isMembershipCtaHref(link.getAttribute("href"))) {
        const plan = link.getAttribute("data-plan-type") || "weekly_trial";
        trackTrialClick(plan, inferClickSlot(link));
      }
    }

    function handlePaypalIframeBlur() {
      try {
        const ae = document.activeElement;
        if (!ae || String(ae.tagName || "").toUpperCase() !== "IFRAME") return;
        const wrap = ae.closest && ae.closest("#paypal-weekly, #paypal-monthly");
        if (!wrap) return;
        const plan = wrap.id === "paypal-monthly" ? "monthly" : "weekly_trial";
        trackTrialClick(plan, wrap.id);
      } catch (_) {}
    }

    function observePaypalApproval() {
      const box = typeof document !== "undefined" ? document.getElementById("sub-success") : null;
      if (!box || !box.hidden) return; // already visible from prior reload -> do not double-count
      if (typeof MutationObserver !== "function") return;
      const obs = new MutationObserver(function () {
        if (!box.hidden) {
          obs.disconnect();
          const plan = sanitizePlanType(readSession(KEY_LAST_PLAN) || "weekly_trial");
          if (plan === "monthly") {
            trackPaid("monthly");
          } else {
            trackTrialStart(plan === "unknown" ? "weekly_trial" : plan);
          }
        }
      });
      obs.observe(box, { attributes: true, attributeFilter: ["hidden", "style", "class"] });
    }

    function detectReturnStateFromUrl() {
      try {
        const path = sanitizePath(location.pathname).toLowerCase();
        if (path !== "/membership/" && path !== "/member-hub/") return;
        const sp = new URLSearchParams(location.search || "");
        const trialFlag = (sp.get("trial") || "").toLowerCase();
        const checkoutFlag = (sp.get("checkout") || "").toLowerCase();
        const paypalFlag = (sp.get("paypal") || "").toLowerCase();
        const statusFlag = (sp.get("status") || "").toLowerCase();
        const paidFlag = (sp.get("paid") || "").toLowerCase();
        const plan = sanitizePlanType(sp.get("plan") || readSession(KEY_LAST_PLAN) || "weekly_trial");

        if (paidFlag === "1" || paidFlag === "true" || checkoutFlag === "paid" || statusFlag === "paid") {
          trackPaid(plan === "unknown" ? "monthly" : plan);
        } else if (
          trialFlag === "started" || trialFlag === "1" ||
          checkoutFlag === "success" || paypalFlag === "approved" ||
          statusFlag === "trial_started"
        ) {
          trackTrialStart(plan === "unknown" ? "weekly_trial" : plan);
        }
      } catch (_) {}
    }

    if (typeof document !== "undefined") {
      document.addEventListener("click", handleDelegatedClick, true);
      window.addEventListener("blur", handlePaypalIframeBlur);
      observePaypalApproval();
    }

    window.LeoFunnel = {
      STAGES: STAGES,
      sanitizeSourceTag: sanitizeSourceTag,
      sanitizePath: sanitizePath,
      sanitizePlanType: sanitizePlanType,
      stripPiiParams: stripPiiParams,
      getSource: currentSource,
      trackVisit: trackVisit,
      trackFreeSignup: trackFreeSignup,
      trackTrialClick: trackTrialClick,
      trackTrialStart: trackTrialStart,
      trackPaid: trackPaid
    };

    trackVisit();
    detectReturnStateFromUrl();
  } catch (e) {}
})();

