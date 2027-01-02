/*
  Leo scheduler: starts Leo's GitHub workflows on time, for free.

  WHY
  GitHub's own schedule starts workflows hours late. Since Nov 18 a Claude
  scheduled task (the "Leo runner") has pressed the start button 17 times a
  day at :47. That costs 17 AI runs a day for a job with no judgment in it.
  Lynold, Jan 1, 2027: replace it with this worker (Cloudflare Cron Trigger,
  free).

  WHAT
  One cron fires every 15 minutes (UTC). The worker reads the ET time and
  starts the rows below whose hour and minute match, through GitHub's
  workflow_dispatch API. The table is the Leo runner table
  (claude/LEO_RUNNER_SCHEDULE.md in the Claude Project, as of Jan 1, 2027),
  moved from :47 to :45. Rows marked "then" start 15 minutes later, at :00,
  and only when the run they follow finished green.

  SECRET (Cloudflare, never in git): GITHUB_TOKEN, a fine-grained token with
  "Actions: Read and write" on flychico/lydiaslab only.
  Optional plain variable DRY = "1": log what would start, start nothing.

  GET /            what the current slot would start (never starts anything)
  GET /?at=<ISO>   the same for any time, for checking the table
*/
const OWNER = "flychico", REPO = "lydiaslab";
const ALLOWED = new Set(["nba-publish.yml", "nba-grade.yml", "nba-member-review.yml",
  "nfl-prepare-slate.yml", "nfl-publish-picks.yml", "nfl-grade-results.yml"]);

const EVERY = [0, 1, 2, 3, 4, 5, 6], SUN = 0, MON = 1, TUE = 2, THU = 4, FRI = 5;
// Inputs: "today" = today's ET date; "game" = ET date of now minus 6 hours.
const W = { wave: "true", date: "game" }, E = { early: "true", date: "today" }, T = { date: "today" };

// [hour ET, days, workflow, inputs, after] ; after = workflow this row waits for ("then" rows)
const ROWS = [
  [0, EVERY, "nba-publish.yml", { preview_unless_tip_before: "00:00" }],
  [0, [MON, TUE, FRI], "nfl-grade-results.yml", W],
  [0, EVERY, "nba-grade.yml", W],
  [1, [MON, TUE, FRI], "nfl-grade-results.yml", W],
  [1, EVERY, "nba-grade.yml", W],
  [2, EVERY, "nba-grade.yml", {}],
  [2, [MON, TUE, FRI], "nfl-prepare-slate.yml", E],
  [5, EVERY, "nfl-grade-results.yml", {}],
  [7, EVERY, "nfl-grade-results.yml", {}],
  [7, EVERY, "nba-member-review.yml", {}],
  [8, EVERY, "nfl-prepare-slate.yml", E],
  [8, EVERY, "nba-publish.yml", { preview_unless_tip_before: "13:00" }],
  [8, [SUN], "nfl-prepare-slate.yml", T],
  [8, [SUN], "nfl-publish-picks.yml", T, "nfl-prepare-slate.yml"],
  [11, EVERY, "nba-publish.yml", { preview_unless_tip_before: "14:30" }],
  [11, [SUN, MON, THU], "nfl-prepare-slate.yml", T],
  [11, [SUN, MON, THU], "nfl-publish-picks.yml", T, "nfl-prepare-slate.yml"],
  [12, EVERY, "nba-publish.yml", { preview_unless_tip_before: "17:30" }],
  [12, [SUN], "nfl-prepare-slate.yml", T],
  [12, [SUN], "nfl-publish-picks.yml", T, "nfl-prepare-slate.yml"],
  [12, [SUN], "nfl-grade-results.yml", W],
  [14, EVERY, "nba-publish.yml", { only_if_tip_before: "17:30" }],
  [15, [SUN, THU], "nfl-grade-results.yml", W],
  [15, [THU], "nfl-prepare-slate.yml", T],
  [15, [THU], "nfl-publish-picks.yml", T, "nfl-prepare-slate.yml"],
  [16, [SUN], "nfl-prepare-slate.yml", T],
  [16, [SUN], "nfl-publish-picks.yml", T, "nfl-prepare-slate.yml"],
  [16, [SUN], "nfl-grade-results.yml", W],
  [17, EVERY, "nba-publish.yml", {}],
  [18, EVERY, "nba-publish.yml", {}],
  [18, EVERY, "nba-grade.yml", W],
  [19, [SUN, THU], "nfl-grade-results.yml", W],
  [21, EVERY, "nba-publish.yml", {}],
  [21, EVERY, "nba-publish.yml", E],
  [22, EVERY, "nba-grade.yml", W],
  [23, EVERY, "nba-grade.yml", W]
];

function eastern(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short"
  }).formatToParts(d).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute),
           dow: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday) };
}

// The rows to start in the 15-minute slot that contains time d.
// Plain rows start in the :45 slot of their hour. A "then" row starts in the
// next :00 slot, on the same ET day and weekday as the row it follows.
function due(d) {
  const slot = Math.floor(d.getTime() / 900000) * 900000;   // cron can land a few seconds late
  const now = eastern(new Date(slot));
  if (now.minute === 45) return ROWS.filter(r => !r[4] && r[0] === now.hour && r[1].includes(now.dow)).map(r => job(r, slot));
  if (now.minute === 0) {
    const prev = eastern(new Date(slot - 900000));          // the :45 slot just before
    return ROWS.filter(r => r[4] && r[0] === prev.hour && r[1].includes(prev.dow)).map(r => job(r, slot - 900000));
  }
  return [];
}

function job(r, atMs) {
  const today = eastern(new Date(atMs)).date, game = eastern(new Date(atMs - 6 * 3600000)).date;
  const inputs = {};
  for (const [k, v] of Object.entries(r[3])) inputs[k] = v === "today" ? today : v === "game" ? game : v;
  return { file: r[2], inputs, after: r[4] || null };
}

const gh = (env, path, opt = {}) => fetch(`https://api.github.com/repos/${OWNER}/${REPO}/${path}`, {
  ...opt,
  headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json",
             "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "leo-scheduler" }
});
const sleep = ms => new Promise(r => setTimeout(r, ms));

// The newest run of `file` started in the last 40 minutes: wait (up to 8 minutes) for it to finish.
async function lastRunGreen(env, file) {
  for (let i = 0; i < 16; i++) {
    const res = await gh(env, `actions/workflows/${file}/runs?per_page=1`);
    const run = res.ok ? (await res.json()).workflow_runs?.[0] : null;
    if (!run || Date.now() - Date.parse(run.created_at) > 40 * 60000) return { ok: false, why: "no recent run" };
    if (run.status === "completed") return { ok: run.conclusion === "success", why: `${run.conclusion} ${run.html_url}` };
    await sleep(30000);
  }
  return { ok: false, why: "still running after 8 minutes" };
}

async function start(env, j) {
  if (!ALLOWED.has(j.file)) return { ...j, result: "skipped: workflow not allowed" };
  if (j.after) {
    const g = await lastRunGreen(env, j.after);
    if (!g.ok) return { ...j, result: `skipped: ${j.after} ${g.why}` };
  }
  if (env.DRY === "1") return { ...j, result: "dry run, not started" };
  for (let tries = 0; tries < 2; tries++) {
    const res = await gh(env, `actions/workflows/${j.file}/dispatches`, {
      method: "POST", body: JSON.stringify({ ref: "main", inputs: j.inputs })
    });
    if (res.status === 204) return { ...j, result: "dispatched" };
    if (tries === 0) await sleep(30000);
    else return { ...j, result: `FAILED: HTTP ${res.status} ${(await res.text()).slice(0, 200)}` };
  }
}

export default {
  async scheduled(event, env, ctx) {
    const jobs = due(new Date(event.scheduledTime));
    if (!jobs.length) return;
    if (!env.GITHUB_TOKEN) { console.log("leo-scheduler: GITHUB_TOKEN not set, nothing started"); return; }
    // Plain rows start together; a "then" row waits for the run it follows.
    const out = await Promise.all(jobs.map(j => start(env, j)));
    console.log(JSON.stringify({ at: new Date(event.scheduledTime).toISOString(), eastern: eastern(new Date(event.scheduledTime)), out }));
  },
  async fetch(request) {
    const at = new URL(request.url).searchParams.get("at");
    const d = at ? new Date(at) : new Date();
    if (isNaN(d)) return new Response("bad at", { status: 400 });
    return new Response(JSON.stringify({ eastern: eastern(d), due: due(d), rows: ROWS.length }, null, 2),
      { headers: { "content-type": "application/json" } });
  }
};

export { due, ROWS, eastern };
