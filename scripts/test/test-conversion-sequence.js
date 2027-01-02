"use strict";
const assert = require("assert");
const SEQ = require("../lib/conversion-sequence-email");

// 1. Verify all 7 templates pass copy rules, compliance, 3-sport parity, and UTM links
const all = SEQ.buildAll({ firstName: "Sam", date: "2027-01-01" });
assert.strictEqual(all.length, 7, "expected 4 free-to-trial + 3 trial-to-paid steps");

for (const item of all) {
  assert(item.subject && item.subject.length > 10, `${item.id}: missing subject`);
  assert(item.preheader && item.preheader.length > 10, `${item.id}: missing preheader`);
  assert(!/undefined|NaN/.test(item.html + item.text), `${item.id}: contains undefined/NaN`);
  assert(Buffer.byteLength(item.html) < 25000, `${item.id}: HTML too large`);
  assert(/21\+/.test(item.html) && /1-800-MY-RESET/.test(item.html), `${item.id}: missing RG footer`);
  assert(/unsubscribe/i.test(item.html) && /unsubscribe/i.test(item.text), `${item.id}: missing unsubscribe`);
  assert(/Opening Day 2027/.test(item.text), `${item.id}: missing MLB 2027 guard`);
  const bad = SEQ.copyCheck([item.subject, item.preheader, item.text]);
  assert.deepStrictEqual(bad, [], `${item.id}: copy rules failed: ${bad.join("; ")}`);
  if (item.sequence === "free-to-trial") {
    assert(/\$0 for 7 days/.test(item.text) && /\$10\/week/.test(item.text), `${item.id}: missing honest trial pricing`);
    assert(/ndhorizon\.com\/membership\/\?utm_source=leo_card[^"]*#join/.test(item.html), `${item.id}: missing UTM-tagged membership CTA link`);
  } else {
    assert(/ndhorizon\.com\/member-hub\/\?utm_source=leo_card/.test(item.html), `${item.id}: missing UTM-tagged Member Hub CTA link`);
  }
}

// 2. Verify cohort eligibility, auto-exit, unsubscribe suppression, and zero-PII dedup
const NOW = Date.parse("2027-01-15T15:30:00Z");
const daysAgo = d => new Date(NOW - d * 864e5).toISOString();

const freeRows = [
  { email: "day0@example.com", name: "Zero", welcomed_at: daysAgo(0), unsub_token: "t0" },
  { email: "day2@example.com", name: "Two", welcomed_at: daysAgo(2), unsub_token: "t2" },
  { email: "day4@example.com", name: "Four", welcomed_at: daysAgo(4), unsub_token: "t4" },
  { email: "day6@example.com", name: "Six", welcomed_at: daysAgo(6), unsub_token: "t6" },
  { email: "day10@example.com", name: "Ten", welcomed_at: daysAgo(10), unsub_token: "t10" },
  { email: "old@example.com", name: "Old", welcomed_at: daysAgo(40), unsub_token: "told" },
  { email: "converted@example.com", name: "Conv", welcomed_at: daysAgo(4), unsub_token: "tc" },
  { email: "unsub@example.com", name: "Off", welcomed_at: daysAgo(2), unsub_token: "tu" }
];
const membersRows = [
  // Active trial Day 1 -> trial-day-1 (also auto-exits free list for converted@example.com!)
  { subscription_id: "I-1", status: "active", email: "converted@example.com", plan_id: "P-9V0708598B332941FNMLRRZY", welcomed_at: daysAgo(1), unsub_token: "m1" },
  // Active trial Day 4 -> trial-day-4
  { subscription_id: "I-2", status: "active", email: "trial4@example.com", plan_id: "P-9V0708598B332941FNMLRRZY", welcomed_at: daysAgo(4), unsub_token: "m2" },
  // Active trial Day 6 -> trial-day-6
  { subscription_id: "I-3", status: "active", email: "trial6@example.com", plan_id: "P-9V0708598B332941FNMLRRZY", welcomed_at: daysAgo(6), unsub_token: "m3" },
  // Cancelled trial Day 2 -> auto-exit (never mailed)
  { subscription_id: "I-4", status: "cancelled", email: "cancel@example.com", plan_id: "P-9V0708598B332941FNMLRRZY", welcomed_at: daysAgo(2), unsub_token: "m4" },
  // Paid past Day 7 -> auto-exit (never mailed)
  { subscription_id: "I-5", status: "active", email: "paid9@example.com", plan_id: "P-9V0708598B332941FNMLRRZY", welcomed_at: daysAgo(9), unsub_token: "m5" }
];
const unsubRows = [{ email: "unsub@example.com" }];

// Dedup: pretend day2@example.com already received free-day-2
const state = { sent: { [SEQ.hashEmail("day2@example.com")]: { "free-day-2": "2027-01-14" } } };
const queue = SEQ.planDueSends({ freeRows, memberRows: [], membersRows, unsubRows, state, nowMs: NOW });
const byEmail = Object.fromEntries(queue.map(q => [q.email, q.stepId]));

assert.deepStrictEqual(byEmail, {
  "converted@example.com": "trial-day-1",
  "trial4@example.com": "trial-day-4",
  "trial6@example.com": "trial-day-6",
  "day4@example.com": "free-day-4",
  "day6@example.com": "free-day-6",
  "day10@example.com": "free-day-10"
}, `unexpected queue: ${JSON.stringify(byEmail)}`);

// A reader whose payment failed gets no email from either sequence, by PayPal email or by the email typed at sign-up.
const dayAgo = d => new Date(NOW - d * 864e5).toISOString();
const failedQueue = SEQ.planDueSends({
  freeRows: ["failed@example.com", "typed@example.com", "plain@example.com"].map(email => ({ email, name: "", created_at: dayAgo(4) })),
  memberRows: [{ subscription_id: "I-T", email: "typed@example.com", created_at: dayAgo(4) }],
  membersRows: [
    { subscription_id: "I-F", email: "failed@example.com", plan_id: "P-9V0708598B332941FNMLRRZY", status: "payment_failed", updated_at: dayAgo(4) },
    { subscription_id: "I-T", email: "paypal@example.com", plan_id: "P-9V0708598B332941FNMLRRZY", status: "payment_failed", updated_at: dayAgo(4) }
  ],
  unsubRows: [], state: { sent: {} }, nowMs: NOW
});
assert.deepStrictEqual(failedQueue.map(q => q.email), ["plain@example.com"], "payment_failed readers must be skipped");

assert(!JSON.stringify(state).includes("@"), "dedup state must never contain raw email addresses");
console.log(`conversion sequence: ok (${all.length} templates + cohort/dedup/auto-exit verified)`);
