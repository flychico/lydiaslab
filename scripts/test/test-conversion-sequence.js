"use strict";
const assert = require("assert");
const SEQ = require("../lib/conversion-sequence-email");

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

console.log(`conversion sequence: ok (${all.length} steps verified)`);
