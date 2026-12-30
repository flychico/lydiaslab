/*
  Leo: sign-up form receiver.

  2026-11-11 (launch plan, access A and B): rewritten to store customer
  details in the PRIVATE repository flychico/leo-signups. The site's own
  repository is public, so a name, email or phone number must never be written
  there. Before this the Worker wrote emails to a "signups" branch of the
  public repo; that path is gone (it never recorded a sign-up).

  What it does
    POST (form or JSON) with: email (required), name, phone, sms_consent,
    list, source, subscription-id, bot-field (honeypot).
    Appends one row to signups/<list>.csv in leo-signups (branch main) through
    the GitHub Contents API. One row per email per list; a repeat sign-up
    fills in a name or phone that was missing but never adds a second row.

  CSV columns
    submitted_at, list, name, email, phone, sms_consent, source, subscription_id

  Lists
    newsletter / free-preview -> signups/free.csv     (free card list)
    member-email              -> signups/member.csv   (paid members; the
                                 PayPal subscription ID links a payment)

  PayPal membership events arrive at /paypal (see handlePaypal below).

  Unsubscribe (launch plan day 3): every row carries a random unsub_token.
  The send scripts put /unsubscribe?e=<email>&t=<token> in each email; a GET
  shows a confirm button, a POST (the button, or a mail app's one-click
  unsubscribe) adds the address to signups/unsubscribed.csv. Signing up
  again takes the address off that file.

  Confirmation email: a new sign-up gets one email through Resend saying
  what they joined, with its unsubscribe link. Needs RESEND_API_KEY (secret)
  and EMAIL_FROM; EMAIL_POSTAL_ADDRESS is printed in the footer when set.
  Without RESEND_API_KEY the sign-up is saved and no email is sent.

  Member welcome (2026-11-14, business/launch/2026-11-14-member-welcome-and-
  first-week.md): when PayPal reports a new membership active, the member gets
  "Welcome to Leo membership: what arrives and when" once per subscription,
  at the address they typed after paying when there is one, else PayPal's.
  members.csv column welcomed_at records it, so a PayPal retry or a later
  re-activation never sends a second welcome. An address typed after the
  welcome went out gets a short "Saved" note instead.

  Worker settings (Cloudflare dashboard, Settings, Variables and Secrets)
    GITHUB_TOKEN    secret. Fine-grained token limited to flychico/leo-signups,
                    Contents: Read and write. Never in this file or the repo.
    ALLOWED_ORIGIN  https://ndhorizon.com (also set in wrangler.toml)

  The Worker never returns stored data: there is no read endpoint.
  (The send scripts read leo-signups directly with their own read-only token.)
*/
const GITHUB_OWNER = "flychico";
const GITHUB_REPO = "leo-signups";
const BRANCH = "main";

const LISTS = {
  "member-email": "signups/member.csv",
  "newsletter": "signups/free.csv",
  "free-preview": "signups/free.csv"
};
const DEFAULT_LIST = "newsletter";
const HEADER = "submitted_at,list,name,email,phone,sms_consent,source,subscription_id,unsub_token,welcomed_at";
const UNSUB_PATH = "signups/unsubscribed.csv";
const UNSUB_HEADER = "email,unsubscribed_at";
const SELF = "https://leo-signup.lynoldmercado.workers.dev";
const SITE = "https://ndhorizon.com";
const UA = "leo-signup-worker";

function isValidEmail(e) {
  const s = String(e || "").trim();
  return s.length <= 254 && /^[^\s@,"]+@[^\s@,"]+\.[^\s@,"]+$/.test(s);
}

function emailTypoSuggestion(e) {
  const m = String(e || "").trim().match(/^([^@\s]+)@([^@\s]+)$/);
  if (!m) return "";
  const local = m[1], dom = m[2].toLowerCase();
  const FIX = {
    "gmial.com": "gmail.com", "gamil.com": "gmail.com", "gmal.com": "gmail.com", "gmaill.com": "gmail.com",
    "gmail.con": "gmail.com", "gmail.cmo": "gmail.com", "gmail.ocm": "gmail.com", "gmail.co": "gmail.com",
    "yaho.com": "yahoo.com", "yahooo.com": "yahoo.com", "yahoo.con": "yahoo.com", "yahoo.co": "yahoo.com",
    "hotmial.com": "hotmail.com", "hotmail.con": "hotmail.com", "outlok.com": "outlook.com", "outlook.con": "outlook.com",
    "icoud.com": "icloud.com", "icloud.con": "icloud.com", "aol.con": "aol.com", "proton.m": "proton.me"
  };
  if (FIX[dom]) return `${local}@${FIX[dom]}`;
  if (/\.(con|cmo|ocm)$/i.test(dom)) return `${local}@${dom.replace(/\.(con|cmo|ocm)$/i, ".com")}`;
  return "";
}

// One line of plain text, trimmed and capped. Control characters removed.
function clean(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
}

// Keep what a person typed for a phone number, digits and + ( ) - . space only.
// Returns "" when it does not look like a phone number (7 to 15 digits).
function cleanPhone(v) {
  const s = clean(v, 32).replace(/[^0-9+()\-. ]/g, "");
  const digits = s.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 ? s : "";
}

// CSV field: quoted when needed; a leading = + - @ is prefixed with ' so a
// spreadsheet never runs it as a formula.
function csv(v) {
  let s = String(v == null ? "" : v);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function parseCsvLine(line) {
  const out = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

// Base64 that is safe for any language (btoa alone breaks on accents).
function toBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
function fromBase64(b64) {
  const bin = atob(String(b64 || "").replace(/\n/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

// 24 hex characters from the platform's secure random source.
function newToken() {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}

// Gives every data row (after the header) a token in column `col` if it has none.
function fillTokens(lines, col) {
  for (let i = 1; i < lines.length; i++) {
    const f = parseCsvLine(lines[i]);
    if (f[col]) continue;
    while (f.length < col) f.push("");
    f[col] = newToken();
    lines[i] = f.map(csv).join(",");
  }
}

function corsHeaders(origin, allowedOrigin) {
  const h = { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Accept", "Vary": "Origin" };
  if (origin === allowedOrigin) {
    h["Access-Control-Allow-Origin"] = allowedOrigin;
    h["Access-Control-Allow-Credentials"] = "true";
  }
  return h;
}

async function parseBody(request) {
  const ct = request.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    const j = await request.json().catch(() => ({}));
    return j && typeof j === "object" ? j : {};
  }
  const text = await request.text();
  if (text.length > 4000) throw new Error("too large");
  const out = {};
  for (const [k, v] of new URLSearchParams(text).entries()) out[k] = v;
  return out;
}

function thanksPage(message) {
  const safe = String(message).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Leo</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<style>body{font-family:system-ui,-apple-system,sans-serif;background:#F5F0E8;color:#2B2620;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
.card{max-width:420px;padding:32px;text-align:center}
a{color:#8a6d1f}</style></head>
<body><div class="card"><h1>${safe}</h1><p><a href="https://ndhorizon.com/">Back to Leo</a></p></div></body></html>`;
}

function gh(env, path, init) {
  return fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${path}${init && init.method === "PUT" ? "" : `?ref=${BRANCH}`}`, {
    ...(init || {}),
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      "User-Agent": UA,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init && init.body ? { "Content-Type": "application/json" } : {})
    }
  });
}

async function getFile(env, path) {
  const res = await gh(env, path);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub read failed: HTTP ${res.status}`);
  const json = await res.json();
  return { sha: json.sha, content: fromBase64(json.content) };
}

// row: { list, name, email, phone, sms_consent, source, subscription_id }
// Returns { added } or { updated } or { duplicate }.
async function saveSignup(env, path, row) {
  const emailLower = row.email.toLowerCase();
  // Two people can sign up in the same second; GitHub answers 409 when the
  // file changed under us, so read again and retry a few times.
  for (let attempt = 0; attempt < 4; attempt++) {
    const existing = await getFile(env, path);
    const lines = existing ? existing.content.split("\n").filter(l => l.trim()) : [HEADER];
    if (!lines.length || !/^submitted_at,/.test(lines[0])) lines.unshift(HEADER);
    lines[0] = HEADER;

    let result = "added", token = "", welcomed_at = "";
    const at = lines.findIndex((l, i) => i > 0 && (parseCsvLine(l)[3] || "").trim().toLowerCase() === emailLower);
    if (at > 0) {
      const f = parseCsvLine(lines[at]);
      while (f.length < 10) f.push("");
      let changed = !f[8];
      if (!f[8]) f[8] = newToken();
      if (!f[2] && row.name) { f[2] = row.name; changed = true; }
      if (!f[4] && row.phone) { f[4] = row.phone; f[5] = row.sms_consent; changed = true; }
      if (f[5] !== "yes" && row.sms_consent === "yes" && row.phone) { f[4] = row.phone; f[5] = "yes"; changed = true; }
      if (!f[7] && row.subscription_id) { f[7] = row.subscription_id; changed = true; }
      token = f[8];
      welcomed_at = f[9] || "";
      if (!changed) return { duplicate: true, token, welcomed_at };
      lines[at] = f.map(csv).join(",");
      result = "updated";
    } else {
      token = newToken();
      lines.push([new Date().toISOString(), row.list, row.name, row.email, row.phone, row.sms_consent, row.source, row.subscription_id, token, ""].map(csv).join(","));
    }
    fillTokens(lines, 8);

    const body = { message: `Sign-up (${row.list})`, content: toBase64(lines.join("\n") + "\n"), branch: BRANCH };
    if (existing) body.sha = existing.sha;
    const put = await gh(env, path, { method: "PUT", body: JSON.stringify(body) });
    if (put.ok) return { [result]: true, token, welcomed_at };
    if (put.status !== 409 && put.status !== 422) throw new Error(`GitHub write failed: HTTP ${put.status}`);
  }
  throw new Error("GitHub write failed: file kept changing");
}

// Records welcomed_at on a free.csv row so the free-reader welcome goes out once.
async function setFreeWelcomed(env, path, email, value) {
  const emailLower = email.toLowerCase();
  for (let attempt = 0; attempt < 4; attempt++) {
    const existing = await getFile(env, path);
    if (!existing) return;
    const lines = existing.content.split("\n").filter(l => l.trim());
    const at = lines.findIndex((l, i) => i > 0 && (parseCsvLine(l)[3] || "").trim().toLowerCase() === emailLower);
    if (at < 0) return;
    const f = parseCsvLine(lines[at]);
    while (f.length < 10) f.push("");
    if (f[9] === value) return;
    f[9] = value;
    lines[at] = f.map(csv).join(",");
    lines[0] = HEADER;
    const body = { message: "Free welcome", content: toBase64(lines.join("\n") + "\n"), branch: BRANCH, sha: existing.sha };
    const put = await gh(env, path, { method: "PUT", body: JSON.stringify(body) });
    if (put.ok) return;
    if (put.status !== 409 && put.status !== 422) throw new Error(`GitHub write failed: HTTP ${put.status}`);
  }
}

// ---------- Unsubscribe ----------
// Adds (unsubscribe) or removes (sign-up again) an address on unsubscribed.csv.
// Returns true when the file changed.
async function setUnsubscribed(env, email, on) {
  const emailLower = email.toLowerCase();
  for (let attempt = 0; attempt < 4; attempt++) {
    const existing = await getFile(env, UNSUB_PATH);
    if (!existing && !on) return false;
    const lines = existing ? existing.content.split("\n").filter(l => l.trim()) : [UNSUB_HEADER];
    if (!/^email,/.test(lines[0] || "")) lines.unshift(UNSUB_HEADER);
    const at = lines.findIndex((l, i) => i > 0 && (parseCsvLine(l)[0] || "").trim().toLowerCase() === emailLower);
    if (on && at > 0) return false;
    if (!on && at < 0) return false;
    if (on) lines.push([emailLower, new Date().toISOString()].map(csv).join(","));
    else lines.splice(at, 1);
    const body = { message: on ? "Unsubscribe" : "Re-subscribe", content: toBase64(lines.join("\n") + "\n"), branch: BRANCH };
    if (existing) body.sha = existing.sha;
    const put = await gh(env, UNSUB_PATH, { method: "PUT", body: JSON.stringify(body) });
    if (put.ok) return true;
    if (put.status !== 409 && put.status !== 422) throw new Error(`GitHub write failed: HTTP ${put.status}`);
  }
  throw new Error("GitHub write failed: file kept changing");
}

// True when this email and token match a row in any list file.
async function tokenMatches(env, email, token) {
  const emailLower = email.toLowerCase();
  const files = [["signups/free.csv", 3, 8], ["signups/member.csv", 3, 8], [MEMBERS_PATH, 2, 7]];
  for (const [path, ec, tc] of files) {
    const f = await getFile(env, path);
    if (!f) continue;
    for (const l of f.content.split("\n").slice(1)) {
      const r = parseCsvLine(l);
      if ((r[ec] || "").trim().toLowerCase() === emailLower && r[tc] && r[tc] === token) return true;
    }
  }
  return false;
}

function page(title, inner, status) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title} | Leo</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<style>body{font-family:system-ui,-apple-system,sans-serif;background:#F5F0E8;color:#2B2620;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
.card{max-width:440px;padding:32px;text-align:center}button{font:inherit;font-weight:700;background:#1F2A44;color:#fff;border:0;border-radius:999px;padding:12px 22px;cursor:pointer}
a{color:#8a6d1f}</style></head><body><div class="card">${inner}<p><a href="${SITE}/">Back to Leo</a></p></div></body></html>`,
    { status: status || 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

async function handleUnsubscribe(request, env) {
  const url = new URL(request.url);
  const email = clean(url.searchParams.get("e"), 254);
  const token = clean(url.searchParams.get("t"), 64);
  const bad = page("Unsubscribe", "<h1>That link did not work</h1><p>Write to support@ndhorizon.com and we will take you off the list.</p>", 400);
  if (!isValidEmail(email) || !/^[0-9a-f]{24}$/.test(token)) return bad;
  const safe = email.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  if (request.method === "GET") {
    // A GET never unsubscribes: mail scanners open links on their own.
    return page("Unsubscribe", `<h1>Unsubscribe from Leo emails?</h1><p>${safe} will stop getting Leo's emails.</p>
<form method="post" action="${SELF}/unsubscribe?e=${encodeURIComponent(email)}&amp;t=${token}"><button type="submit">Unsubscribe</button></form>`);
  }
  try {
    if (!(await tokenMatches(env, email, token))) return bad;
    await setUnsubscribed(env, email, true);
  } catch (e) {
    console.error(String(e.message || e));
    return page("Unsubscribe", "<h1>Something went wrong</h1><p>Try the link again in a minute, or write to support@ndhorizon.com.</p>", 502);
  }
  return page("Unsubscribed", `<h1>You are unsubscribed</h1><p>${safe} will not get Leo's emails anymore. Changed your mind? Sign up again on the site.</p>`);
}

// ---------- Emails ----------
function unsubLink(email, token) {
  return `${SELF}/unsubscribe?e=${encodeURIComponent(email)}&t=${token}`;
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const P = "font-size:15px;line-height:1.6;margin:0 0 12px";
const A = "color:#1F2A44;font-weight:700";

// One Leo email through Resend. paras: [{ html, text }]. Same look and footer
// for every email the Worker sends (21+, problem gambling line, postal address,
// the reader's own unsubscribe link and the one-click headers).
async function sendEmail(env, to, token, subject, heading, paras) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM || !token || !isValidEmail(to)) return false;
  const unsub = unsubLink(to, token);
  const addr = String(env.EMAIL_POSTAL_ADDRESS || "").trim();
  const html = `<div style="background:#F5F0E8;padding:24px 12px;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#2B2620">
<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #E3DACB;border-radius:16px;padding:24px">
<div style="font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#8C8273">Leo</div>
<h1 style="font-size:22px;margin:8px 0 14px">${esc(heading)}</h1>
${paras.map(p => `<p style="${P}">${p.html}</p>`).join("\n")}
<p style="font-size:12px;line-height:1.6;color:#8C8273;border-top:1px solid #E3DACB;padding-top:14px;margin:18px 0 0">
Leo provides analysis and education only, not betting advice. 21+. If you or someone you know has a gambling problem, call 1-800-MY-RESET (1-800-697-3738).<br>
${addr ? esc(addr) + "<br>" : ""}You are getting this because this address was entered at ndhorizon.com. Not you, or changed your mind? <a href="${unsub}" style="color:#8C8273">Unsubscribe</a>.</p>
</div></div>`;
  const text = [...paras.flatMap(p => [p.text, ""]),
    "Analysis and education only, not betting advice. 21+. If you or someone you know has a gambling problem, call 1-800-MY-RESET (1-800-697-3738).",
    ...(addr ? [addr] : []), `Unsubscribe: ${unsub}`].join("\n");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM, to: [to], reply_to: "support@ndhorizon.com", subject, html, text,
      headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
    })
  });
  if (!res.ok) console.error(`Email "${subject}" failed: HTTP ${res.status}`);
  return res.ok;
}

const t = s => ({ html: esc(s), text: s });
function hiLine(name) {
  const first = clean(name, 80).split(" ")[0];
  return first ? `Hi ${first},` : "Hi,";
}

// Free list: what they joined (immediate confirmation).
function sendConfirmation(env, row, token) {
  return sendEmail(env, row.email, token, "You are on the Leo list", "You are on the list", [
    t(hiLine(row.name)),
    t("You are on the Leo free card list. Before NFL and NBA games (MLB returns Opening Day 2027), you will get Leo's win chances, spreads, player projections beside the line, and injury updates."),
    { html: `Projections and research tools stay free forever at <a href="${SITE}/" style="${A}">ndhorizon.com</a>. Every betting lane is tested in the Lab before it earns live call status.`,
      text: `Projections and research tools stay free forever at ${SITE}/. Every betting lane is tested in the Lab before it earns live call status.` }
  ]);
}

// Free list: separate welcome email scheduled 5 minutes later (sent once per reader, tracked via welcomed_at).
// Styled with Leo's email-theme.js First Light palette (cream ground, navy preview card, gold CTA).
async function sendFreeWelcome(env, row, token) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM || !token || !isValidEmail(row.email)) return false;
  const unsub = unsubLink(row.email, token);
  const addr = String(env.EMAIL_POSTAL_ADDRESS || "").trim();
  const utm = "?utm_source=leo_card&utm_medium=email&utm_campaign=free_welcome";
  const hi = hiLine(row.name);
  const subject = "Welcome to Leo: when your free cards arrive (plus a look inside the Member Brief)";
  const preheader = "When your free NBA and NFL cards arrive, plus how the Member Brief breaks down every slate.";
  const SANS = "'Onest',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
  const SERIF = "'EB Garamond',Georgia,'Times New Roman',serif";
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#F5F0E8;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#F5F0E8">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#F5F0E8">
<tr><td align="center" style="padding:18px 10px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" align="center" style="border-collapse:separate;max-width:600px">
<tr><td>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate">
    <tr>
      <td style="padding:2px 4px 12px;font-family:${SANS};font-size:24px;font-weight:800;letter-spacing:-.02em;color:#C9A84C"><a href="${SITE}/${utm}" style="color:#C9A84C;text-decoration:none">Leo</a></td>
      <td align="right" style="padding:2px 4px 12px;font-family:${SANS}"><span style="display:inline-block;font-size:12px;font-weight:700;padding:5px 12px;border-radius:9px;background:#C9A84C;color:#ffffff">Free card</span></td>
    </tr>
  </table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background-color:#F3ECDE;background-image:linear-gradient(135deg,#FBF7EF 0%,#F3ECDE 52%,#EDE3CE 100%);border:1px solid rgba(26,37,53,.22);border-radius:18px;margin:0 0 12px">
    <tr><td style="padding:22px 22px 18px;font-family:${SANS}">
      <div style="font-family:${SERIF};font-size:28px;line-height:1.1;font-weight:700;color:#1A2535;margin:0 0 8px">You&rsquo;re on the free list.</div>
      <div style="font-size:15px;line-height:1.55;color:#524A3E">${esc(hi)} thanks for signing up. Your free pre-game cards arrive before tipoff or kickoff, and every number freezes before start time on the public record.</div>
    </td></tr>
  </table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#FDFBF7;border:1px solid #DED4C2;border-radius:14px;margin:0 0 12px">
    <tr><td style="padding:16px 18px;font-family:${SANS};color:#2A2620">
      <div style="font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#675D4F;margin-bottom:8px">What arrives in your free card</div>
      <p style="margin:0 0 7px;font-size:14px;line-height:1.5"><strong>NBA:</strong> Daily before tipoff after the evening injury report, with win chances, spreads, and headline player projections.</p>
      <p style="margin:0 0 7px;font-size:14px;line-height:1.5"><strong>NFL:</strong> Game days before kickoff, with win chances, spreads, and key injuries.</p>
      <p style="margin:0;font-size:14px;line-height:1.5"><strong>MLB:</strong> Returns Opening Day 2027.</p>
    </td></tr>
  </table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#1A2535;border-top:4px solid #C9A84C;border-radius:16px;margin:0 0 14px">
    <tr><td style="padding:18px 18px 16px;font-family:${SANS};color:#F5F0E8">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin-bottom:8px">
        <tr>
          <td style="font-size:11px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#E4C878">Inside the Member Brief</td>
          <td align="right" style="font-size:11px;font-weight:700;color:rgba(245,240,232,.68)">Layout preview</td>
        </tr>
      </table>
      <div style="font-family:${SERIF};font-size:23px;line-height:1.15;font-weight:600;color:#ffffff;margin:0 0 8px">What members get before tipoff and kickoff</div>
      <p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:rgba(245,240,232,.86)">The free card gives you the headline numbers. Membership opens the full pre-game breakdown for every game on the slate:</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:rgba(245,240,232,.06);border:1px solid rgba(201,168,76,.32);border-radius:12px;margin:0 0 14px">
        <tr><td style="padding:12px 14px;border-bottom:1px solid rgba(245,240,232,.10);font-size:13px;line-height:1.45;color:#F5F0E8">
          <div style="font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#E4C878;margin-bottom:2px">1. Game Script &amp; Blowout Watch</div>
          Projected spread, pace, and blowout flags when Leo sees a lopsided margin.
        </td></tr>
        <tr><td style="padding:12px 14px;border-bottom:1px solid rgba(245,240,232,.10);font-size:13px;line-height:1.45;color:#F5F0E8">
          <div style="font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#E4C878;margin-bottom:2px">2. Who&rsquo;s Out &amp; Injury Step-Ups</div>
          Missing starters and which active teammates absorb the extra minutes and usage.
        </td></tr>
        <tr><td style="padding:12px 14px;border-bottom:1px solid rgba(245,240,232,.10);font-size:13px;line-height:1.45;color:#F5F0E8">
          <div style="font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#E4C878;margin-bottom:2px">3. Traps to Avoid (Do Not Chase)</div>
          Step-up Under traps, late line steam against Leo, and heavy-juice flags before you bet.
        </td></tr>
        <tr><td style="padding:12px 14px;font-size:13px;line-height:1.45;color:#F5F0E8">
          <div style="font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#E4C878;margin-bottom:2px">4. Live Lab Board &amp; Morning Miss Reviews</div>
          Every NBA and NFL lane tracked live to 200 graded results, positive units, and line movement, plus next-morning miss reviews.
        </td></tr>
      </table>
      <p style="margin:0 0 8px"><a href="${SITE}/membership/${utm}#join" style="display:inline-block;background:#C9A84C;color:#141D29;text-decoration:none;font-weight:900;font-size:14px;padding:12px 20px;border-radius:10px">Try the Member Hub free for 7 days &rarr;</a></p>
      <div style="font-size:12px;line-height:1.5;color:rgba(245,240,232,.78)">$0 today, then $10 a week. Cancel anytime. &middot; <a href="${SITE}/membership/${utm}#samples" style="color:#E4C878;font-weight:700;text-decoration:underline">Read a sample brief</a></div>
    </td></tr>
  </table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate">
    <tr><td style="padding:10px 4px 0;font-family:${SANS};font-size:12px;line-height:1.6;color:#675D4F;border-top:1px solid #DED4C2">
      Public records: <a href="${SITE}/nba/results/${utm}" style="color:#1A2535;font-weight:700">NBA</a> &middot; <a href="${SITE}/nfl/results/${utm}" style="color:#1A2535;font-weight:700">NFL</a> &middot; <a href="${SITE}/nba/double-doubles/${utm}" style="color:#1A2535;font-weight:700">NBA Double-Doubles</a> &middot; <a href="${SITE}/nfl/anytime-touchdowns/${utm}" style="color:#1A2535;font-weight:700">NFL Touchdowns</a><br>
      <span style="color:#8C8273">Leo provides analysis and education only, not betting advice. 21+. If you or someone you know has a gambling problem, call 1-800-MY-RESET (1-800-697-3738).<br>
      ${addr ? esc(addr) + "<br>" : ""}You are getting this because you signed up at ndhorizon.com. <a href="${unsub}" style="color:#8C8273">Unsubscribe</a>.</span>
    </td></tr>
  </table>
</td></tr></table>
</td></tr></table></body></html>`;
  const text = [
    hi, "",
    "Thanks for signing up. Your free pre-game cards arrive before tipoff or kickoff, and every number freezes before start time on the public record.", "",
    "WHAT ARRIVES IN YOUR FREE CARD",
    "- NBA: Daily before tipoff after the evening injury report, with win chances, spreads, and headline player projections.",
    "- NFL: Game days before kickoff, with win chances, spreads, and key injuries.",
    "- MLB: Returns Opening Day 2027.", "",
    "INSIDE THE MEMBER BRIEF (LAYOUT PREVIEW)",
    "The free card gives you the headline numbers. Membership opens the full pre-game breakdown for every game:",
    "1. Game Script & Blowout Watch: projected spread, pace, and blowout flags.",
    "2. Who's Out & Injury Step-Ups: missing starters and which active teammates absorb the extra minutes and usage.",
    "3. Traps to Avoid (Do Not Chase): step-up Under traps, late line steam against Leo, and heavy-juice flags.",
    "4. Live Lab Board & Morning Miss Reviews: every NBA and NFL lane tracked live to 200 graded results, positive units, and line movement, plus next-morning miss reviews.", "",
    `Try the Member Hub free for 7 days ($0 today, then $10 a week, cancel anytime): ${SITE}/membership/${utm}#join`,
    `Read a sample brief: ${SITE}/membership/${utm}#samples`, "",
    `Public records: NBA (${SITE}/nba/results/${utm}) · NFL (${SITE}/nfl/results/${utm})`,
    "Analysis and education only, not betting advice. 21+. If you or someone you know has a gambling problem, call 1-800-MY-RESET (1-800-697-3738).",
    ...(addr ? [addr] : []),
    `Unsubscribe: ${unsub}`
  ].join("\n");
  const scheduled_at = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM, to: [row.email], ...welcomeBcc(env, row.email), reply_to: "support@ndhorizon.com", subject, html, text, scheduled_at,
      headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
    })
  });
  if (!res.ok) console.error(`Free welcome email failed: HTTP ${res.status}`);
  return res.ok;
}

// New paid member: First Light editorial welcome email (sent once per active member email).
async function sendWelcome(env, to, name, token) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM || !token || !isValidEmail(to)) return false;
  const unsub = unsubLink(to, token);
  const addr = String(env.EMAIL_POSTAL_ADDRESS || "").trim();
  const utm = "?utm_source=leo_member&utm_medium=email&utm_campaign=member_welcome";
  const hi = hiLine(name);
  const subject = "Welcome to Leo: your Member Hub and email schedule";
  const preheader = "Your Member Hub is live with tonight's game breakdowns, trap warnings, and the Lab board.";
  const SANS = "'Onest',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
  const SERIF = "'EB Garamond',Georgia,'Times New Roman',serif";

  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#F5F0E8;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#F5F0E8">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#F5F0E8">
<tr><td align="center" style="padding:20px 10px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" align="center" style="border-collapse:separate;max-width:600px">
<tr><td>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:0 0 12px">
    <tr>
      <td valign="middle" style="padding:2px 4px">
        <a href="${SITE}/${utm}" style="text-decoration:none;color:#1A2535">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
            <td valign="middle" style="padding-right:10px"><img src="${SITE}/apple-touch-icon.png" alt="Leo" width="32" height="32" style="display:block;border-radius:8px;border:1px solid #DED4C2"></td>
            <td valign="middle">
              <div style="font-family:${SERIF};font-size:21px;font-weight:700;line-height:1;color:#1A2535">Leo</div>
              <div style="font-family:${SANS};font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#8A6816;margin-top:2px">New Dawn Horizon</div>
            </td>
          </tr></table>
        </a>
      </td>
      <td align="right" valign="middle" style="padding:2px 4px;font-family:${SANS}">
        <span style="display:inline-block;font-size:11px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;padding:5px 12px;border-radius:999px;background:#1A2535;color:#E2C572;border:1px solid #C9A84C">Leo Member</span>
      </td>
    </tr>
  </table>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background-color:#1A2535;background-image:linear-gradient(135deg,#131D2B 0%,#1A2535 60%,#23344C 100%);border-top:4px solid #C9A84C;border-radius:16px;margin:0 0 12px">
    <tr><td style="padding:24px 22px 22px;font-family:${SANS}">
      <div style="font-family:${SERIF};font-size:28px;line-height:1.12;font-weight:700;color:#FFFFFF;margin:0 0 8px">You&rsquo;re in.</div>
      <div style="font-size:15px;line-height:1.55;color:#E2E8F0;margin:0 0 16px">${esc(hi)} thanks for joining Leo. Your Member Hub is live now with tonight&rsquo;s game breakdowns, injury step-ups, trap warnings, projection sheets, and the Lab board.</div>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="padding-right:10px;padding-bottom:4px"><a href="${SITE}/member-hub/${utm}" style="display:inline-block;background:#C9A84C;color:#131D2B;text-decoration:none;font-weight:800;font-size:14px;padding:11px 18px;border-radius:10px">Open Member Hub &rarr;</a></td>
        <td style="padding-bottom:4px"><a href="${SITE}/nba/results/${utm}" style="display:inline-block;background:rgba(255,255,255,.10);color:#FAF7F2;border:1px solid rgba(226,197,114,.45);text-decoration:none;font-weight:700;font-size:14px;padding:10px 16px;border-radius:10px">Public Records &rarr;</a></td>
      </tr></table>
    </td></tr>
  </table>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#FFFFFF;border:1px solid #DED4C2;border-radius:14px;margin:0 0 12px">
    <tr><td style="padding:18px 20px;font-family:${SANS};color:#1A2535">
      <div style="font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#8A6816;margin-bottom:10px">What arrives and when</div>
      <p style="margin:0 0 10px;font-size:14px;line-height:1.5;color:#334155"><strong style="color:#1A2535">Member Hub (anytime):</strong> Sign in with your email for a 1-click link (no password). Pick any game to see injuries, props to watch, traps to skip, projection sheets, and the Lab board tracking every NBA, NFL, and MLB lane to 200 graded results.</p>
      <p style="margin:0 0 10px;font-size:14px;line-height:1.5;color:#334155"><strong style="color:#1A2535">Member Brief (before every NBA and NFL slate):</strong> Game-by-game breakdowns, key outs, referee crews, and any official calls. Your first brief arrives before the next slate.</p>
      <p style="margin:0;font-size:14px;line-height:1.5;color:#334155"><strong style="color:#1A2535">Morning Review (after 7:00 AM ET):</strong> Every miss explained against the box score and closing line, plus upsets and what Leo got right. Never sent overnight.</p>
    </td></tr>
  </table>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#FDFBF7;border:1px solid #DED4C2;border-radius:14px;margin:0 0 14px">
    <tr><td style="padding:16px 20px;font-family:${SANS};color:#1A2535">
      <div style="font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#64748B;margin-bottom:6px">Billing &amp; support</div>
      <div style="font-size:13.5px;line-height:1.55;color:#475569">
        Your plan renews through PayPal ($10/wk after your 7-day free trial, or $50/mo). Cancel anytime in PayPal or email <a href="mailto:support@ndhorizon.com" style="color:#1A2535;font-weight:700">support@ndhorizon.com</a>; access continues through the paid period (<a href="${SITE}/refunds/${utm}" style="color:#1A2535;font-weight:700">Refund policy</a>). Reply to this email anytime and a real person will write back.
      </div>
    </td></tr>
  </table>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate">
    <tr><td style="padding:4px 4px 12px;font-family:${SANS}">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="border-left:3px solid #C9A84C;padding-left:12px">
          <div style="font-family:${SERIF};font-size:18px;font-weight:700;color:#1A2535;line-height:1.2">Lynold Rivera</div>
          <div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8A6816;margin-top:2px">Founder &middot; Leo by New Dawn Horizon</div>
        </td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:12px 4px 0;font-family:${SANS};font-size:12px;line-height:1.6;color:#8C8273;border-top:1px solid #DED4C2">
      Leo provides analysis and education only, not betting advice. 21+. If you or someone you know has a gambling problem, call 1-800-MY-RESET (1-800-697-3738).<br>
      ${addr ? esc(addr) + "<br>" : ""}You are getting this because you joined Leo membership at ndhorizon.com. <a href="${unsub}" style="color:#8C8273">Unsubscribe</a>.
    </td></tr>
  </table>
</td></tr></table>
</td></tr></table></body></html>`;

  const text = [
    hi, "",
    "Thanks for joining Leo. Your Member Hub is live now with tonight's game breakdowns, injury step-ups, trap warnings, projection sheets, and the Lab board.",
    `Open Member Hub: ${SITE}/member-hub/${utm}`, "",
    "WHAT ARRIVES AND WHEN",
    "- Member Hub (anytime): Sign in with your email for a 1-click link (no password). Pick any game for injuries, props to watch, traps to skip, projection sheets, and the Lab board.",
    "- Member Brief (before every NBA and NFL slate): Game-by-game breakdowns, key outs, referee crews, and any official calls. Your first brief arrives before the next slate.",
    "- Morning Review (after 7:00 AM ET): Every miss explained against the box score and closing line, plus upsets and what Leo got right. Never sent overnight.", "",
    `Public records: NBA (${SITE}/nba/results/${utm}) · NFL (${SITE}/nfl/results/${utm}) · MLB 2026 (${SITE}/results/${utm})`, "",
    "BILLING & SUPPORT",
    `Your plan renews through PayPal ($10/wk after your 7-day free trial, or $50/mo). Cancel anytime in PayPal or email support@ndhorizon.com; access continues through the paid period (${SITE}/refunds/${utm}). Reply to this email anytime and a real person will write back.`, "",
    "Lynold Rivera",
    "Founder, Leo by New Dawn Horizon", "",
    "Analysis and education only, not betting advice. 21+. If you or someone you know has a gambling problem, call 1-800-MY-RESET (1-800-697-3738).",
    ...(addr ? [addr] : []),
    `Unsubscribe: ${unsub}`
  ].join("\n");

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM, to: [to], ...welcomeBcc(env, to), reply_to: "support@ndhorizon.com", subject, html, text,
      headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
    })
  });
  if (!res.ok) console.error(`Member welcome email failed: HTTP ${res.status}`);
  return res.ok;
}

// An address typed on the member form when no welcome is due for it.
function sendSaved(env, to, token) {
  return sendEmail(env, to, token, "Saved: your Leo member emails and Member Hub access", "Saved", [
    t("Your Leo Member Briefs, Morning Reviews, and 1-click Member Hub sign-in links for the live Lab board will go to this address from now on."),
    { html: `Open the <a href="${SITE}/member-hub/" style="${A}">Member Hub</a> anytime with your email. If your membership is not active yet, nothing arrives until it is: <a href="${SITE}/membership/" style="${A}">ndhorizon.com/membership</a>. Questions go to support@ndhorizon.com.`,
      text: `Open the Member Hub anytime with your email: ${SITE}/member-hub/. If your membership is not active yet, nothing arrives until it is: ${SITE}/membership/. Questions go to support@ndhorizon.com.` },
    t("Leo")
  ]);
}

// Automated heads-up email when PayPal reports BILLING.SUBSCRIPTION.PAYMENT.FAILED.
// Humanized, low-pressure, BCCs Lynold via WELCOME_BCC / ALERT_EMAIL.
async function sendPaymentFailed(env, to, name, token) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM || !isValidEmail(to)) return false;
  const first = clean(String(name || "").split(/\s+/)[0] || "", 40);
  const hi = first ? `Hi ${first},` : "Hi there,";
  const unsub = `${SITE}/unsubscribe?t=${encodeURIComponent(token || "")}`;
  const addr = clean(env.EMAIL_POSTAL_ADDRESS || "", 180);
  const subject = "Quick heads-up on your Leo membership";
  const SANS = "'Onest',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
  const SERIF = "'EB Garamond',Georgia,'Times New Roman',serif";
  const bccAddr = clean(env.WELCOME_BCC || env.ALERT_EMAIL || "", 254);
  const bccOpt = isValidEmail(bccAddr) && bccAddr.toLowerCase() !== String(to).toLowerCase() ? { bcc: [bccAddr] } : {};
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#F5F0E8;-webkit-text-size-adjust:100%">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#F5F0E8">
<tr><td align="center" style="padding:20px 10px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" align="center" style="border-collapse:separate;max-width:600px">
<tr><td style="background:#FFFFFF;border:1px solid #DED4C2;border-radius:14px;padding:24px 22px;font-family:${SANS};color:#1A2535">
  <div style="font-family:${SERIF};font-size:21px;font-weight:700;color:#1A2535;margin:0 0 14px">Leo by New Dawn Horizon</div>
  <p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#1A2535">${esc(hi)}</p>
  <p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#334155">PayPal let us know your recurring Leo membership payment did not go through, so your Member Brief and Member Hub access are paused for now. PayPal will automatically retry your payment in five days.</p>
  <p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#334155">If you would like to keep getting the daily briefs, you can update your payment method in your PayPal account under Automatic Payments. Once the payment clears, your access turns back on automatically.</p>
  <p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#334155">If you meant to wrap up after your trial, no worries at all. You can cancel in PayPal anytime and you are still welcome on the free daily card at <a href="${SITE}/" style="color:#1A2535;font-weight:700">ndhorizon.com</a>.</p>
  <p style="margin:0;font-size:15px;line-height:1.55;color:#1A2535">Best,<br><strong>Lynold Rivera</strong><br><span style="font-size:12px;color:#8A6816">Founder &middot; Leo by New Dawn Horizon</span></p>
</td></tr>
<tr><td style="padding:12px 4px 0;font-family:${SANS};font-size:12px;line-height:1.6;color:#8C8273">
  ${addr ? esc(addr) + "<br>" : ""}Reply to this email anytime if you need help, or <a href="${unsub}" style="color:#8C8273">unsubscribe</a>.
</td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    hi, "",
    "PayPal let us know your recurring Leo membership payment did not go through, so your Member Brief and Member Hub access are paused for now. PayPal will automatically retry your payment in five days.", "",
    "If you would like to keep getting the daily briefs, you can update your payment method in your PayPal account under Automatic Payments. Once the payment clears, your access turns back on automatically.", "",
    `If you meant to wrap up after your trial, no worries at all. You can cancel in PayPal anytime and you are still welcome on the free daily card at ${SITE}/.`, "",
    "Best,",
    "Lynold Rivera",
    "Founder, Leo by New Dawn Horizon", "",
    ...(addr ? [addr] : []),
    `Unsubscribe: ${unsub}`
  ].join("\n");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM, to: [to], ...bccOpt, reply_to: "support@ndhorizon.com", subject, html, text,
      headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
    })
  });
  if (!res.ok) console.error(`Payment-failed email failed: HTTP ${res.status}`);
  return res.ok;
}

// One-line ops alert to Lynold when an email already has an active PayPal subscription
// and a second subscription activates (suppresses the duplicate welcome email).
async function sendDuplicateAlert(env, info) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return false;
  const to = clean(env.ALERT_EMAIL || "support@ndhorizon.com", 254);
  if (!isValidEmail(to)) return false;
  const line = `Duplicate active PayPal subscription for ${info.email}: existing ${info.existing_id}, new ${info.new_id}. Second welcome email was suppressed.`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [to],
      subject: `Duplicate Leo subscription: ${info.new_id}`,
      text: line,
      html: `<p style="font-family:system-ui,-apple-system,sans-serif;font-size:15px;color:#1A2535">${esc(line)}</p>`
    })
  });
  if (!res.ok) console.error(`Duplicate alert email failed: HTTP ${res.status}`);
  return res.ok;
}

function respond(wantsJson, origin, allowedOrigin, status, jsonBody, thanksMessage) {
  const headers = corsHeaders(origin, allowedOrigin);
  headers["Cache-Control"] = "no-store";
  if (wantsJson) {
    headers["Content-Type"] = "application/json";
    return new Response(JSON.stringify(jsonBody), { status, headers });
  }
  headers["Content-Type"] = "text/html; charset=utf-8";
  return new Response(thanksPage(thanksMessage || jsonBody.error || "Something went wrong."), { status, headers });
}


// ---------- PayPal membership webhook (launch plan day 4, item C) ----------
// PayPal posts subscription events to /paypal. Each event is verified with
// PayPal's own verify-webhook-signature API before anything is saved, then the
// member's row in signups/members.csv (private leo-signups repo) is created or
// updated, keyed by the PayPal subscription ID.
//
// Worker settings needed (Cloudflare dashboard, Settings, Variables and Secrets;
// Lynold enters them, they are never in this file or the repo):
//   PAYPAL_CLIENT_ID      from the PayPal REST app (Live)
//   PAYPAL_CLIENT_SECRET  secret, from the same app
//   PAYPAL_WEBHOOK_ID     secret, the ID PayPal shows for the webhook
// members.csv columns: subscription_id, status, email, name, plan_id, updated_at, last_event, unsub_token, welcomed_at
const PAYPAL_API = "https://api-m.paypal.com";
const MEMBERS_PATH = "signups/members.csv";
const MEMBERS_HEADER = "subscription_id,status,email,name,plan_id,updated_at,last_event,unsub_token,welcomed_at";
// Events that start a membership: the welcome goes out on the first of these.
const WELCOME_EVENTS = new Set(["BILLING.SUBSCRIPTION.ACTIVATED", "PAYMENT.SALE.COMPLETED"]);
const STATUS_BY_EVENT = {
  "BILLING.SUBSCRIPTION.ACTIVATED": "active",
  "BILLING.SUBSCRIPTION.RE-ACTIVATED": "active",
  "BILLING.SUBSCRIPTION.UPDATED": null,          // keep status, refresh details
  "BILLING.SUBSCRIPTION.CANCELLED": "cancelled",
  "BILLING.SUBSCRIPTION.SUSPENDED": "suspended",
  "BILLING.SUBSCRIPTION.EXPIRED": "expired",
  "BILLING.SUBSCRIPTION.PAYMENT.FAILED": "payment_failed",
  "PAYMENT.SALE.COMPLETED": "active"
};

async function paypalToken(env) {
  const res = await fetch(PAYPAL_API + "/v1/oauth2/token", {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(env.PAYPAL_CLIENT_ID + ":" + env.PAYPAL_CLIENT_SECRET), "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials"
  });
  if (!res.ok) throw new Error("PayPal token failed: HTTP " + res.status);
  return (await res.json()).access_token;
}

async function verifyPaypal(env, request, event) {
  const h = n => request.headers.get(n) || "";
  const token = await paypalToken(env);
  const res = await fetch(PAYPAL_API + "/v1/notifications/verify-webhook-signature", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({
      auth_algo: h("paypal-auth-algo"), cert_url: h("paypal-cert-url"),
      transmission_id: h("paypal-transmission-id"), transmission_sig: h("paypal-transmission-sig"),
      transmission_time: h("paypal-transmission-time"), webhook_id: env.PAYPAL_WEBHOOK_ID,
      webhook_event: event
    })
  });
  if (!res.ok) return false;
  return (await res.json()).verification_status === "SUCCESS";
}

// Creates or updates one subscription's row. With row.claimWelcome, an empty
// welcomed_at is set to now in the same write and claimed is true: only that
// event sends the welcome. If the same email already has another active
// subscription in members.csv, claimed stays false, welcomed_at is stamped
// "dup:<existing_id>", and duplicate_of is returned so the caller alerts Lynold
// instead of sending a second welcome email.
async function upsertMember(env, row) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const existing = await getFile(env, MEMBERS_PATH);
    const lines = existing ? existing.content.split("\n").filter(l => l.trim()) : [MEMBERS_HEADER];
    if (!/^subscription_id,/.test(lines[0] || "")) lines.unshift(MEMBERS_HEADER);
    lines[0] = MEMBERS_HEADER;
    const at = lines.findIndex((l, i) => i > 0 && parseCsvLine(l)[0] === row.subscription_id);
    const old = at > 0 ? parseCsvLine(lines[at]) : [];
    const mergedEmail = (row.email || old[2] || "").trim();
    const emailLower = mergedEmail.toLowerCase();
    let existingActiveId = "";
    if (emailLower) {
      for (let i = 1; i < lines.length; i++) {
        if (i === at) continue;
        const r = parseCsvLine(lines[i]);
        if ((r[1] || "").trim().toLowerCase() === "active" && (r[2] || "").trim().toLowerCase() === emailLower) {
          existingActiveId = r[0] || "";
          break;
        }
      }
    }
    const wantsWelcome = !!row.claimWelcome && !old[8];
    const duplicate_of = wantsWelcome && existingActiveId ? existingActiveId : "";
    const claimed = wantsWelcome && !duplicate_of;
    const m = {
      subscription_id: row.subscription_id,
      status: row.status || old[1] || "",
      email: mergedEmail,
      name: row.name || old[3] || "",
      plan_id: row.plan_id || old[4] || "",
      updated_at: new Date().toISOString(),
      last_event: row.event,
      unsub_token: old[7] || newToken(),
      welcomed_at: old[8] || (duplicate_of ? "dup:" + duplicate_of : claimed ? new Date().toISOString() : "")
    };
    const merged = [m.subscription_id, m.status, m.email, m.name, m.plan_id, m.updated_at, m.last_event, m.unsub_token, m.welcomed_at].map(csv).join(",");
    if (at > 0) lines[at] = merged; else lines.push(merged);
    fillTokens(lines, 7);
    const body = { message: "Member update (" + row.event + ")", content: toBase64(lines.join("\n") + "\n"), branch: BRANCH };
    if (existing) body.sha = existing.sha;
    const put = await gh(env, MEMBERS_PATH, { method: "PUT", body: JSON.stringify(body) });
    if (put.ok) return { ...m, claimed, duplicate_of, prev_status: old[1] || "" };
    if (put.status !== 409 && put.status !== 422) throw new Error("GitHub write failed: HTTP " + put.status);
  }
  throw new Error("GitHub write failed: file kept changing");
}

// Sets welcomed_at on one subscription's row ("" clears it so a retry sends).
async function setWelcomed(env, subscription_id, value) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const existing = await getFile(env, MEMBERS_PATH);
    if (!existing) return;
    const lines = existing.content.split("\n").filter(l => l.trim());
    const at = lines.findIndex((l, i) => i > 0 && parseCsvLine(l)[0] === subscription_id);
    if (at < 0) return;
    const f = parseCsvLine(lines[at]);
    while (f.length < 9) f.push("");
    if (f[8] === value) return;
    f[8] = value;
    lines[at] = f.map(csv).join(",");
    lines[0] = MEMBERS_HEADER;
    const body = { message: "Member welcome", content: toBase64(lines.join("\n") + "\n"), branch: BRANCH, sha: existing.sha };
    const put = await gh(env, MEMBERS_PATH, { method: "PUT", body: JSON.stringify(body) });
    if (put.ok) return;
    if (put.status !== 409 && put.status !== 422) throw new Error("GitHub write failed: HTTP " + put.status);
  }
  throw new Error("GitHub write failed: file kept changing");
}

// The row in members.csv for a subscription, or null.
async function findMember(env, subscription_id) {
  if (!subscription_id) return null;
  const f = await getFile(env, MEMBERS_PATH);
  if (!f) return null;
  for (const l of f.content.split("\n").slice(1)) {
    const r = parseCsvLine(l);
    if (r[0] === subscription_id) return { status: r[1] || "", email: r[2] || "", name: r[3] || "", unsub_token: r[7] || "", welcomed_at: r[8] || "" };
  }
  return null;
}

// Another active subscription in members.csv for the same email, or null.
async function findActiveMemberByEmail(env, email, excludeSubId) {
  const emailLower = String(email || "").trim().toLowerCase();
  if (!emailLower) return null;
  const f = await getFile(env, MEMBERS_PATH);
  if (!f) return null;
  for (const l of f.content.split("\n").slice(1)) {
    const r = parseCsvLine(l);
    if (!r[0] || r[0] === excludeSubId) continue;
    if ((r[1] || "").trim().toLowerCase() === "active" && (r[2] || "").trim().toLowerCase() === emailLower) {
      return { subscription_id: r[0], status: r[1] || "", email: r[2] || "", name: r[3] || "", welcomed_at: r[8] || "" };
    }
  }
  return null;
}

// The address the member typed after paying (member.csv), or null.
async function findTyped(env, subscription_id) {
  const f = await getFile(env, LISTS["member-email"]);
  if (!f) return null;
  let found = null;
  for (const l of f.content.split("\n").slice(1)) {
    const r = parseCsvLine(l);
    if (r[7] === subscription_id && isValidEmail(r[3]) && r[8]) found = { email: r[3].trim(), name: r[2] || "", token: r[8] };
  }
  return found;   // the latest row wins
}

async function handlePaypal(request, env) {
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET || !env.PAYPAL_WEBHOOK_ID) {
    return new Response("not configured", { status: 503 });
  }
  const text = await request.text();
  if (text.length > 100000) return new Response("too large", { status: 413 });
  let event;
  try { event = JSON.parse(text); } catch (e) { return new Response("bad json", { status: 400 }); }
  let ok = false;
  try { ok = await verifyPaypal(env, request, event); } catch (e) { console.error(String(e.message || e)); }
  if (!ok) return new Response("not verified", { status: 400 });

  const type = String(event.event_type || "");
  if (!(type in STATUS_BY_EVENT)) return new Response("ignored", { status: 200 });
  const r = event.resource || {};
  const sub = r.subscriber || {};
  const subscription_id = clean(type === "PAYMENT.SALE.COMPLETED" ? r.billing_agreement_id : r.id, 40).replace(/[^A-Za-z0-9\-]/g, "");
  if (!subscription_id) return new Response("no subscription", { status: 200 });
  const nm = sub.name || {};
  let saved;
  try {
    saved = await upsertMember(env, {
      subscription_id,
      status: STATUS_BY_EVENT[type],
      email: isValidEmail(sub.email_address) ? clean(sub.email_address, 254) : "",
      name: clean([nm.given_name, nm.surname].filter(Boolean).join(" "), 80),
      plan_id: clean(r.plan_id, 40),
      event: type,
      claimWelcome: WELCOME_EVENTS.has(type) && !!env.RESEND_API_KEY
    });
  } catch (e) {
    console.error(String(e.message || e));
    return new Response("save failed", { status: 500 });   // PayPal retries
  }

  if (saved.duplicate_of) {
    // Email already has an active subscription: do not send a second welcome;
    // email Lynold one line with both subscription IDs instead.
    try {
      await sendDuplicateAlert(env, { email: saved.email, existing_id: saved.duplicate_of, new_id: subscription_id });
    } catch (e) { console.error("Duplicate alert error: " + String(e.message || e)); }
  } else if (saved.claimed) {
    // First event of a new membership: send the welcome once. The address the
    // member typed after paying wins over PayPal's.
    let sent = false;
    try {
      const typed = await findTyped(env, subscription_id);
      const to = typed ? typed.email : saved.email;
      const token = typed ? typed.token : saved.unsub_token;
      const otherActive = isValidEmail(to) && to.toLowerCase() !== (saved.email || "").toLowerCase()
        ? await findActiveMemberByEmail(env, to, subscription_id)
        : null;
      if (otherActive) {
        await setWelcomed(env, subscription_id, "dup:" + otherActive.subscription_id);
        await sendDuplicateAlert(env, { email: to, existing_id: otherActive.subscription_id, new_id: subscription_id });
        return new Response("ok", { status: 200 });
      }
      // A new payment means they want member emails, even if this address
      // unsubscribed from the free list before.
      if (isValidEmail(to)) await setUnsubscribed(env, to, false);
      sent = await sendWelcome(env, to, saved.name || (typed && typed.name), token);
    } catch (e) { console.error("Welcome email error: " + String(e.message || e)); }
    if (!sent) {
      // Clear the mark so PayPal's retry of this event tries the welcome again.
      try { await setWelcomed(env, subscription_id, ""); } catch (e) { console.error(String(e.message || e)); }
      return new Response("saved, welcome not sent", { status: 500 });
    }
  } else if (type === "BILLING.SUBSCRIPTION.PAYMENT.FAILED" && saved.prev_status === "active") {
    // First payment failure of an active membership: send one low-pressure heads-up email (BCC Lynold). Repeat
    // failures, and failures after a cancel, send nothing.
    try {
      const typed = await findTyped(env, subscription_id);
      const to = typed ? typed.email : saved.email;
      const token = typed ? typed.token : saved.unsub_token;
      // Another active membership on the same address keeps their access on, so the email would be wrong.
      if (isValidEmail(to) && !(await findActiveMemberByEmail(env, to, subscription_id))) {
        await sendPaymentFailed(env, to, saved.name || (typed && typed.name), token);
      }
    } catch (e) { console.error("Payment-failed email error: " + String(e.message || e)); }
  }
  return new Response("ok", { status: 200 });
}

// ---------- Passwordless Magic-Link Member Auth & Gated Member Data ----------
// Uses HMAC-SHA256 signed tokens (15m magic link, 7d HttpOnly cookie on .ndhorizon.com)
// backed live by signups/members.csv (plus signups/member.csv typed emails).
// Auto-revokes immediately when PayPal cancels or suspends a subscription.
// Requires:
//   1. Custom domain signup.ndhorizon.com attached to leo-signup (cookie Domain=.ndhorizon.com)
//   2. Dedicated SESSION_SECRET secret (>=16 chars) in Cloudflare Worker settings (never reuses GITHUB_TOKEN)
const SESSION_COOKIE = "leo_member";
const AUTH_HOST = "https://signup.ndhorizon.com";
const MAGIC_TTL_MS = 15 * 60 * 1000;
const SESSION_TTL_SEC = 7 * 24 * 60 * 60;
const AUTH_WINDOW_MS = 60 * 60 * 1000; // 1 hour sliding window
const AUTH_EMAIL_LIMIT = 3;            // max 3 link requests / email / hour
const AUTH_IP_LIMIT = 10;              // max 10 link requests / IP / hour
const AUTH_UNIFORM_MSG = "If that email has an active membership, a sign-in link is on its way. Check your inbox (expires in 15 minutes).";

const authRateBuckets = new Map();
function checkRateLimit(key, limit, now = Date.now()) {
  if (authRateBuckets.size > 2000) {
    for (const [k, arr] of authRateBuckets) {
      const fresh = arr.filter(ts => now - ts < AUTH_WINDOW_MS);
      if (fresh.length) authRateBuckets.set(k, fresh);
      else authRateBuckets.delete(k);
    }
  }
  const prev = (authRateBuckets.get(key) || []).filter(ts => now - ts < AUTH_WINDOW_MS);
  if (prev.length >= limit) {
    authRateBuckets.set(key, prev);
    return false;
  }
  prev.push(now);
  authRateBuckets.set(key, prev);
  return true;
}

function hasSessionSecret(env) {
  return String(env && env.SESSION_SECRET || "").trim().length >= 16;
}

function b64uEncode(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64uDecode(str) {
  const pad = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function hmacKey(env) {
  const raw = String(env && env.SESSION_SECRET || "").trim();
  if (raw.length < 16) throw new Error("Missing SESSION_SECRET");
  return crypto.subtle.importKey("raw", new TextEncoder().encode(raw), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function signToken(env, payloadObj) {
  const key = await hmacKey(env);
  const body = b64uEncode(new TextEncoder().encode(JSON.stringify(payloadObj)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  return `${body}.${b64uEncode(sig)}`;
}
async function verifyToken(env, token) {
  if (!hasSessionSecret(env)) return null;
  const parts = String(token || "").split(".");
  if (parts.length !== 2) return null;
  try {
    const key = await hmacKey(env);
    const ok = await crypto.subtle.verify("HMAC", key, b64uDecode(parts[1]), new TextEncoder().encode(parts[0]));
    if (!ok) return null;
    const obj = JSON.parse(new TextDecoder().decode(b64uDecode(parts[0])));
    if (!obj || typeof obj !== "object" || !obj.exp || Date.now() > obj.exp) return null;
    return obj;
  } catch { return null; }
}
function readCookie(request, name) {
  const hdr = request.headers.get("cookie") || "";
  for (const part of hdr.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return "";
}
function sessionCookieHeader(val, maxAge) {
  return `${SESSION_COOKIE}=${val}; Path=/; Domain=.ndhorizon.com; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

// Finds an active membership matching `email` either directly in members.csv OR via a typed email in member.csv.
async function findActiveMembershipForEmail(env, email) {
  const emailLower = String(email || "").trim().toLowerCase();
  if (!emailLower) return null;
  const mf = await getFile(env, MEMBERS_PATH);
  if (!mf) return null;
  const activeBySub = new Map();
  for (const l of mf.content.split("\n").slice(1)) {
    const r = parseCsvLine(l);
    if (!r[0]) continue;
    if ((r[1] || "").trim().toLowerCase() !== "active") continue;
    const rec = { subscription_id: r[0], status: "active", email: (r[2] || "").trim(), name: (r[3] || "").trim(), plan_id: (r[4] || "").trim() };
    activeBySub.set(r[0], rec);
    if (rec.email.toLowerCase() === emailLower) return rec;
  }
  // Check typed member-email overrides (signups/member.csv) linked to an active subscription_id
  const tf = await getFile(env, LISTS["member-email"]);
  if (tf) {
    for (const l of tf.content.split("\n").slice(1)) {
      const r = parseCsvLine(l);
      if ((r[3] || "").trim().toLowerCase() === emailLower && r[7] && activeBySub.has(r[7])) {
        const base = activeBySub.get(r[7]);
        return { ...base, email: r[3].trim(), name: r[2] || base.name };
      }
    }
  }
  return null;
}

async function sendMagicLinkEmail(env, to, name, linkUrl) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return false;
  const SANS = "'Onest',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
  const SERIF = "'EB Garamond',Georgia,'Times New Roman',serif";
  const subject = "Your 1-click sign-in link to Leo Member Hub";
  const html = `<!DOCTYPE html><html lang="en"><body style="margin:0;padding:24px 12px;background:#F5F0E8;font-family:${SANS};color:#1A2535">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" align="center" style="max-width:540px;background:#FFFFFF;border:1px solid #DED4C2;border-top:4px solid #C9A84C;border-radius:16px">
    <tr><td style="padding:26px 24px">
      <div style="font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#8A6816;margin-bottom:6px">Leo Member Hub</div>
      <div style="font-family:${SERIF};font-size:26px;font-weight:700;color:#1A2535;margin:0 0 10px">Sign in to your member dashboard</div>
      <p style="font-size:15px;line-height:1.55;color:#475569;margin:0 0 18px">${esc(hiLine(name))} click the button below to unlock the Leo Member Hub on ndhorizon.com. This link expires in 15 minutes.</p>
      <p style="margin:0 0 18px"><a href="${linkUrl}" style="display:inline-block;background:#1A2535;color:#E2C572;text-decoration:none;font-weight:800;font-size:15px;padding:12px 22px;border-radius:10px;border:1px solid #C9A84C">Open Leo Member Hub &rarr;</a></p>
      <p style="font-size:12px;line-height:1.5;color:#8C8273;margin:0">If you did not request this sign-in link, you can safely ignore this email.</p>
    </td></tr>
  </table></body></html>`;
  const text = `${hiLine(name)}\n\nOpen your Leo Member Hub (expires in 15 minutes):\n${linkUrl}\n\nIf you did not request this link, you can ignore this email.`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], reply_to: "support@ndhorizon.com", subject, html, text })
  });
  if (!res.ok) console.error(`Magic link email failed: HTTP ${res.status}`);
  return res.ok;
}

async function handleAuth(request, env, pathname, origin, allowedOrigin) {
  const jsonResp = (status, data, extraHeaders = {}) => new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders(origin, allowedOrigin), "Content-Type": "application/json", "Cache-Control": "no-store", ...extraHeaders }
  });

  if (!hasSessionSecret(env)) {
    if (pathname === "/auth/me" && request.method === "GET") {
      return jsonResp(200, { active: false, auth_disabled: true });
    }
    if (pathname === "/auth/verify" && request.method === "GET") {
      return new Response(thanksPage("Member sign-in opens soon. Your member briefs arrive by email."), {
        status: 503,
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
      });
    }
    return jsonResp(503, { ok: false, error: "Member sign-in opens soon; your member briefs arrive by email." });
  }

  if (pathname === "/auth/request-link" && request.method === "POST") {
    if (origin !== allowedOrigin) return jsonResp(403, { ok: false, error: "Sign in from ndhorizon.com." });
    let body;
    try { body = await parseBody(request); } catch { return jsonResp(400, { ok: false, error: "Invalid request." }); }
    const email = clean(body.email, 254);
    if (!isValidEmail(email)) return jsonResp(400, { ok: false, error: "Enter a valid email address." });

    // Rate-limit BEFORE membership lookup so limits never reveal whether an email is a member.
    const ip = (request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
    if (!checkRateLimit("ip:" + ip, AUTH_IP_LIMIT) || !checkRateLimit("em:" + email.toLowerCase(), AUTH_EMAIL_LIMIT)) {
      return jsonResp(429, { ok: false, error: "Too many sign-in requests. Please wait an hour and try again." });
    }

    const nextRaw = String(body.next || "/member-hub/");
    const nextPath = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw.slice(0, 120) : "/member-hub/";
    try {
      const mem = await findActiveMembershipForEmail(env, email);
      if (!mem) {
        // Non-revealing reply: never confirm or deny whether an email has an active membership.
        return jsonResp(200, { ok: true, message: AUTH_UNIFORM_MSG });
      }
      const token = await signToken(env, { kind: "magic", email: mem.email, sub: mem.subscription_id, exp: Date.now() + MAGIC_TTL_MS });
      // Always build magic links on signup.ndhorizon.com (never workers.dev) so Domain=.ndhorizon.com cookies work.
      const linkUrl = `${AUTH_HOST}/auth/verify?t=${encodeURIComponent(token)}&next=${encodeURIComponent(nextPath)}`;
      await sendMagicLinkEmail(env, email, mem.name, linkUrl);
      return jsonResp(200, { ok: true, message: AUTH_UNIFORM_MSG });
    } catch (e) {
      console.error("Auth request error: " + String(e && e.message || e));
      return jsonResp(500, { ok: false, error: "Could not process sign-in request right now." });
    }
  }

  if (pathname === "/auth/verify" && request.method === "GET") {
    const url = new URL(request.url);
    const tok = url.searchParams.get("t") || "";
    const nextRaw = url.searchParams.get("next") || "/member-hub/";
    const nextPath = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "/member-hub/";
    const payload = await verifyToken(env, tok);
    if (!payload || payload.kind !== "magic" || !payload.email) {
      return new Response(thanksPage("That sign-in link has expired. Request a fresh link at ndhorizon.com/member-hub/."), { status: 400, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    }
    const mem = await findActiveMembershipForEmail(env, payload.email);
    if (!mem) {
      return new Response(thanksPage("Your Leo membership is not currently active. Visit ndhorizon.com/membership/ to renew."), { status: 403, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    }
    const sessTok = await signToken(env, { kind: "session", email: mem.email, sub: mem.subscription_id, exp: Date.now() + SESSION_TTL_SEC * 1000 });
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${SITE}${nextPath}${nextPath.includes("?") ? "&" : "?"}signed_in=1`,
        "Set-Cookie": sessionCookieHeader(sessTok, SESSION_TTL_SEC),
        "Cache-Control": "no-store"
      }
    });
  }

  if (pathname === "/auth/me" && request.method === "GET") {
    const tok = readCookie(request, SESSION_COOKIE);
    const payload = await verifyToken(env, tok);
    if (!payload || payload.kind !== "session" || !payload.email) return jsonResp(200, { active: false });
    try {
      const mem = await findActiveMembershipForEmail(env, payload.email);
      if (!mem) return jsonResp(200, { active: false }, { "Set-Cookie": sessionCookieHeader("", 0) });
      return jsonResp(200, { active: true, email: mem.email, name: mem.name, subscription_id: mem.subscription_id, plan_id: mem.plan_id });
    } catch { return jsonResp(200, { active: false }); }
  }

  if (pathname === "/auth/logout" && request.method === "POST") {
    return jsonResp(200, { ok: true }, { "Set-Cookie": sessionCookieHeader("", 0) });
  }

  if (pathname.startsWith("/member-data/") && request.method === "GET") {
    const tok = readCookie(request, SESSION_COOKIE);
    const payload = await verifyToken(env, tok);
    if (!payload || payload.kind !== "session" || !payload.email) return jsonResp(401, { ok: false, error: "Member sign-in required." });
    const mem = await findActiveMembershipForEmail(env, payload.email);
    if (!mem) return jsonResp(403, { ok: false, error: "Active membership required." }, { "Set-Cookie": sessionCookieHeader("", 0) });
    const key = pathname.slice("/member-data/".length).replace(/[^a-zA-Z0-9._-]/g, "");
    if (!key) return jsonResp(400, { ok: false, error: "Invalid key." });
    const f = await getFile(env, `member-content/${key}`);
    if (!f) return jsonResp(404, { ok: false, error: "Not found." });
    return new Response(f.content, {
      status: 200,
      headers: { ...corsHeaders(origin, allowedOrigin), "Content-Type": "application/json", "Cache-Control": "no-store" }
    });
  }

  return jsonResp(404, { ok: false, error: "Not found." });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("origin") || "";
    const allowedOrigin = env.ALLOWED_ORIGIN || "https://ndhorizon.com";

    const pathname = new URL(request.url).pathname;
    if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders(origin, allowedOrigin) });
    if (pathname.startsWith("/auth/") || pathname.startsWith("/member-data/")) return handleAuth(request, env, pathname, origin, allowedOrigin);
    if (pathname === "/unsubscribe" && (request.method === "GET" || request.method === "POST")) return handleUnsubscribe(request, env);
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    if (pathname === "/paypal") return handlePaypal(request, env);

    const wantsJson = (request.headers.get("accept") || "").includes("application/json")
      || (request.headers.get("content-type") || "").includes("application/json");

    // Only the site's own pages may post. (A browser always sends Origin on a
    // cross-site POST; a script without it is not our form.)
    if (origin !== allowedOrigin) {
      return respond(wantsJson, origin, allowedOrigin, 403, { ok: false, error: "Sign up from ndhorizon.com." });
    }

    let body;
    try { body = await parseBody(request); }
    catch (e) { return respond(wantsJson, origin, allowedOrigin, 400, { ok: false, error: "Could not read the form." }); }

    // Honeypot: a filled hidden field means a bot. Pretend success.
    if (body["bot-field"]) return respond(wantsJson, origin, allowedOrigin, 200, { ok: true }, "You are on the list.");

    const email = clean(body.email, 254);
    if (!isValidEmail(email)) {
      return respond(wantsJson, origin, allowedOrigin, 400, { ok: false, error: "Enter a valid email address." });
    }
    const typo = emailTypoSuggestion(email);
    if (typo) {
      return respond(wantsJson, origin, allowedOrigin, 400, { ok: false, error: `Check your email address. Did you mean ${typo}?` });
    }

    const listKey = clean(body.list || body["form-name"] || DEFAULT_LIST, 40).toLowerCase();
    const list = LISTS[listKey] ? listKey : DEFAULT_LIST;
    const phone = cleanPhone(body.phone);
    const consent = phone && /^(yes|on|true|1)$/i.test(String(body.sms_consent || "")) ? "yes" : "no";
    const row = {
      list: list === "member-email" ? "member" : "free",
      name: clean(body.name, 80),
      email,
      phone,
      sms_consent: phone ? consent : "",
      source: clean(body.source, 80),
      subscription_id: clean(body["subscription-id"], 40).replace(/[^A-Za-z0-9\-]/g, "")
    };

    let emailed = false;
    try {
      const saved = await saveSignup(env, LISTS[list], row);
      // Signing up again cancels an earlier unsubscribe.
      const wasOff = await setUnsubscribed(env, email, false);
      try {
        if (row.list === "member") {
          // Member form (after paying, or the "register your address" box).
          const m = await findMember(env, row.subscription_id);
          if (m && m.status === "active" && !m.welcomed_at) {
            const otherActive = await findActiveMemberByEmail(env, email, row.subscription_id);
            if (otherActive) {
              await setWelcomed(env, row.subscription_id, "dup:" + otherActive.subscription_id);
              await sendDuplicateAlert(env, { email, existing_id: otherActive.subscription_id, new_id: row.subscription_id });
            } else {
              // Paid, but PayPal's event has not sent the welcome yet: send it here.
              emailed = await sendWelcome(env, email, row.name || m.name, saved.token);
              if (emailed) await setWelcomed(env, row.subscription_id, new Date().toISOString());
            }
          } else if ((saved.added || saved.updated || wasOff)
            // With a subscription ID but no PayPal event yet, stay quiet: the
            // welcome is on its way and will go to this address.
            && (!row.subscription_id || (m && m.welcomed_at))
            // The welcome already went to this same PayPal address (or was suppressed as duplicate).
            && !(m && m.welcomed_at && (m.welcomed_at.startsWith("dup:") || m.email.toLowerCase() === email.toLowerCase()))) {
            emailed = await sendSaved(env, email, saved.token);
          }
        } else if (saved.added || wasOff) {
          emailed = await sendConfirmation(env, row, saved.token);
          if (saved.added && !saved.welcomed_at) {
            const welcomed = await sendFreeWelcome(env, row, saved.token);
            if (welcomed) await setFreeWelcomed(env, LISTS[list], email, new Date().toISOString());
          }
        }
      } catch (e) { console.error("Confirmation email error: " + String(e.message || e)); }
    } catch (err) {
      console.error(String(err && err.message || err));   // never logs the person's details
      return respond(wantsJson, origin, allowedOrigin, 502, { ok: false, error: "Sign up failed, try again shortly." });
    }
    return respond(wantsJson, origin, allowedOrigin, 200, { ok: true, emailed }, "You are on the list.");
  }
};
function welcomeBcc(env, to) { const bcc = clean(env.WELCOME_BCC || "", 254); return isValidEmail(bcc) && bcc.toLowerCase() !== String(to || "").toLowerCase() ? { bcc: [bcc] } : {}; }
