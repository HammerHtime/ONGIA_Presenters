// The board review's emails come from "ONGIA Board Review", not the presenters' mailbox (Andrew 2 Dec 2026: "The email
// for the 360 review comes from the Ongiaspeakers@ email"). Replies go to the president on the board roster.
process.env.RESEND_API_KEY = "test-key";
process.env.MS_MAIL_FROM = "ongiaspeakers@ongia.ca";
const sent = [];
globalThis.fetch = async (url, init) => {
  if (String(url).includes("api.resend.com")) { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: "r1" })); }
  throw new Error("unexpected fetch " + url);
};
const REPO = new URL("../../", import.meta.url).pathname;
const F = REPO + "netlify/functions/";
const S = await import(F + "lib/store.mjs");
const M = await import(F + "lib/reviewmail.mjs");
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };

await S.putRoster([{ name: "Pat President", email: "pres@example.org", role: "president", review: true }, { name: "Alex Sample", email: "alex@example.org", review: true }]);
const c = { id: "2026-abc", year: 2026, rolling: true, selfBy: "2026-12-15", committee: [], directors: [{ email: "pres@example.org", name: "Pat President" }, { email: "alex@example.org", name: "Alex Sample" }] };
const out = await M.openMail(c);
ok("every director's opening email went", sent.length === 2 && out.every?.((r) => r.sent) !== false, JSON.stringify(out));
ok("from ONGIA Board Review, never the presenters' mailbox", sent.every((m) => m.from === "ONGIA Board Review <review@send.ongia.ca>") && !JSON.stringify(sent.map((m) => m.from)).includes("ongiaspeakers"), sent.map((m) => m.from).join());
ok("replies go to the president on the board roster", sent.every((m) => m.reply_to === "pres@example.org"), sent.map((m) => m.reply_to).join());
sent.length = 0;
await M.sendSignInLink({ name: "Alex Sample", email: "alex@example.org" }, "https://example.org/x");
ok("the sign-in link comes from ONGIA Board Review too", sent[0]?.from === "ONGIA Board Review <review@send.ongia.ca>");
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
