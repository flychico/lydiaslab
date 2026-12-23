/* New Dawn Horizon - Shared Member Gate Helper (js/member-gate.js)
 * Checks live active membership via signup.ndhorizon.com/auth/me (HttpOnly cookie)
 * and renders either the unlocked Member Priority Bar (Max Playable Price + Hub link)
 * or a crisp First Light Member Sign-In / 7-Day Free Trial banner inside any [data-member-gate] host.
 */
(function () {
  "use strict";

  // Flip to true once signup.ndhorizon.com custom domain + SESSION_SECRET are live on leo-signup.
  const MEMBER_AUTH_ENABLED = false;
  const AUTH_BASE = "https://signup.ndhorizon.com";
  let cachedPromise = null;

  function getSession() {
    if (!MEMBER_AUTH_ENABLED) return Promise.resolve({ active: false });
    if (!cachedPromise) {
      cachedPromise = fetch(AUTH_BASE + "/auth/me", { credentials: "include", cache: "no-store" })
        .then(r => (r.ok ? r.json() : { active: false }))
        .catch(() => ({ active: false }));
    }
    return cachedPromise;
  }

  window.LeoMemberAuth = { getSession, enabled: MEMBER_AUTH_ENABLED };

  async function mountGates() {
    const hosts = [...document.querySelectorAll("[data-member-gate]")];
    if (!hosts.length) return;
    const sess = await getSession();
    for (const el of hosts) {
      const sport = String(el.dataset.memberGate || "nba").toUpperCase();
      const maxCap = sport === "NFL" ? "-135" : "-150";
      if (MEMBER_AUTH_ENABLED && sess && sess.active) {
        el.innerHTML = `
          <div style="background:linear-gradient(135deg,#121C2A,#1A2535);color:#FAF7F2;border:1px solid #283A54;border-left:4px solid #10B981;border-radius:12px;padding:12px 16px;margin:12px 0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;font-family:-apple-system,BlinkMacSystemFont,sans-serif">
            <div style="font-size:.84rem;line-height:1.45">
              <span style="display:inline-block;font-size:.66rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#6EE7B7;margin-right:8px">LEO MEMBER UNLOCKED</span>
              <strong>${sport} Max Playable Price Cap: ${maxCap}</strong> &middot; Play Best Leans up to ${maxCap}, pass heavier juice.
            </div>
            <a href="/member-hub/" style="background:#C9A84C;color:#131D2B;text-decoration:none;font-weight:800;font-size:.78rem;padding:7px 13px;border-radius:8px;white-space:nowrap">Open Member Hub &rarr;</a>
          </div>
        `;
      } else {
        const signInBtn = MEMBER_AUTH_ENABLED
          ? `<a href="/member-hub/" style="background:#FFFFFF;color:#1A2535;border:1px solid #D5CEC0;text-decoration:none;font-weight:800;font-size:.78rem;padding:7px 12px;border-radius:8px;white-space:nowrap">Member Sign In</a>`
          : "";
        const subNote = MEMBER_AUTH_ENABLED
          ? `Unlock the <strong>${sport} Best Leans Priority Board</strong>, exact <strong>Max Playable Price</strong> guidance, and 1-click Copy Slip.`
          : `<strong>${sport} Member Briefs</strong> arrive by email before lines move (Best Leans, price ceilings, and morning reviews). Member sign-in opens soon.`;
        el.innerHTML = `
          <div style="background:#FAF7F0;color:#1A2535;border:1px solid #DFD4BC;border-left:4px solid #C9A84C;border-radius:12px;padding:12px 16px;margin:12px 0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;font-family:-apple-system,BlinkMacSystemFont,sans-serif">
            <div style="font-size:.83rem;line-height:1.45">
              <span style="display:inline-block;font-size:.66rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#8A6816;margin-right:8px">LEO MEMBERS</span>
              ${subNote}
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              ${signInBtn}
              <a href="/membership/#join" style="background:#1A2535;color:#E2C572;text-decoration:none;font-weight:800;font-size:.78rem;padding:7px 13px;border-radius:8px;white-space:nowrap">7 Days Free &rarr;</a>
            </div>
          </div>
        `;
      }
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountGates);
  else mountGates();
})();
