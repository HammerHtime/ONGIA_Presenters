// The Morning Brief sent by the desk (Andrew 22 Dec 2026: "I don't want to have to click approve for the email to go
// out ... I want to wake up in the morning, see the brief in my inbox"). Two editions, each to one person off the board
// roster, once a day, the PDF attached. Names and addresses here are the roster's own test stand-ins.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.RESEND_API_KEY = "test-key"; process.env.ADMIN_KEY = "testkey"; delete process.env.MS_MAIL_FROM;
const sent = [];
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith("https://api.resend.com/")) { const p = JSON.parse(init.body); sent.push(p); return new Response(JSON.stringify({ id: `re_${sent.length}` }), { status: 200 }); }
  throw new Error("unexpected fetch " + url);
};
const F = REPO + "netlify/functions/";
const S = await import(F + "lib/store.mjs");
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
await S.putRoster([
  { name: "Andrew Hammond", email: "president@ongia.ca", role: "president" },
  { name: "John Healy", email: "j.healy@ongia.ca" },
  { name: "Jacqulyn Taylor", email: "vp_operations@ongia.ca", role: "vp" },
]);
const fn = (await import(F + "brief.mjs")).default;
const call = (method, body, q = "", key = "testkey") => fn(new Request(`http://x/api/brief${q}`, { method, headers: { "x-admin-key": key, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }));
const pdf = Buffer.from("%PDF-1.7\nsample\n%%EOF").toString("base64");
const issue = (edition, extra = {}) => ({ edition, date: "2026-12-23", subject: "The Morning Brief · Wed Dec 23 · Test", html: "<p>Hi</p>", text: "Hi", pdf, ...extra });

ok("no key, no brief", (await call("POST", issue("andrew"), "", "wrong")).status === 401);
let r = await call("POST", issue("andrew"));
let b = await r.json();
ok("Andrew's edition goes to the roster's president", r.status === 200 && b.sent && sent.length === 1 && String(sent[0].to) === "president@ongia.ca", JSON.stringify(b));
ok("from ONGIA Morning Brief, replies to the president", /ONGIA Morning Brief <brief@send\.ongia\.ca>/.test(sent[0].from) && /president@ongia\.ca/.test(String(sent[0].reply_to ?? sent[0].replyTo)), JSON.stringify({ from: sent[0].from, r: sent[0].reply_to }));
ok("with the PDF attached, named for the day", sent[0].attachments?.length === 1 && sent[0].attachments[0].filename === "Morning Brief 2026-12-23.pdf");
r = await call("POST", issue("andrew"));
b = await r.json();
ok("a second send the same morning sends nothing and says it already went", b.already && sent.length === 1);
r = await call("POST", issue("jacqulyn"));
ok("Jacqulyn's edition goes to the roster's VP", r.status === 200 && String(sent[1]?.to) === "vp_operations@ongia.ca");
ok("an address in the request is ignored: it can only go to the two of them", (await call("POST", issue("andrew", { date: "2026-12-24", to: "someone@example.com" }))).status === 200 && String(sent[2].to) === "president@ongia.ca");
ok("any other edition is refused", (await call("POST", issue("board"))).status === 400 && sent.length === 3);
ok("an attachment that isn't a PDF is refused", (await call("POST", issue("andrew", { date: "2026-12-25", pdf: Buffer.from("<html>").toString("base64") }))).status === 400);
b = await (await call("GET", null, "?date=2026-12-23")).json();
ok("the desk says which editions went that day", b.sent.andrew?.to === "president@ongia.ca" && b.sent.jacqulyn?.to === "vp_operations@ongia.ca");
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
