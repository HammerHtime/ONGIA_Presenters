// E-transfers over several days (Andrew 8 Dec 2026: a $60,000 claim, six $10,000 e-transfers; entering one number locked
// the claim). Save keeps them and leaves it open; Confirm payment locks it; unlocking brings them back.
// Based on the multiref test: More than one e-transfer on a payment (Andrew 23 Nov 2026: "Our etransfer limit is 10k. So when an expense is more then
// that we split etransfer over multiple payments. Therefore I need to record the transaction numbers"). A $14,500 claim
// opens to pay with two boxes; Add another adds a third, × takes it away; both numbers are kept and shown when paid.
// Under $10,000 it is one box, as before. 390 wide, and a desktop shot.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
const { issueExpenseSession } = await import(REPO + "netlify/functions/lib/expenses.mjs");
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const S = process.env.DESK_URL || "http://127.0.0.1:8788";
const D = new URL(".", import.meta.url).pathname;
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const as = (e, n) => issueExpenseSession({ email: e, name: n });
const ME = as("s.hammond@ongia.ca", "Stephen Hammond"), VP = as("vp_operations@ongia.ca", "Jacqulyn Taylor");
const call = async (q, key, body, method = "POST") => (await fetch(`${S}/api/expenses${q}`, { method, headers: { "x-expense-key": key, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })).json();
await fetch(`${S}/api/roster`, { headers: { "x-admin-key": "testkey" } });
const day = (n) => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(300, 3)]);

async function approvedClaim(amount, what) {
  const a = await call("?add=noreceipt", ME, { paidTo: "Hotel Saskatchewan", date: day(-20), amount, category: 8, purpose: what, statement: "Paid on my card; the hotel's folio is to follow." });
  await fetch(`${S}/api/expenses?claim=${a.claim.id}&shot=${a.line}`, { method: "POST", headers: { "x-expense-key": ME }, body: PNG });
  await call(`?submit=${a.claim.id}`, ME);
  await call(`?decide=${a.claim.id}`, as("president@ongia.ca", "Andrew Hammond"), { decision: "approve" });
  await call(`?decide=${a.claim.id}`, VP, { decision: "approve" });
  return a.claim.id;
}
const big = await approvedClaim(60000, "Rooms for the Toronto summit");
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const errs = [];
const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
p.on("pageerror", (e) => errs.push(String(e)));
await p.addInitScript(([t, me]) => { localStorage.setItem("ongia-exp-session", t); localStorage.setItem("ongia-exp-me", JSON.stringify(me)); }, [VP, { email: "vp_operations@ongia.ca", name: "Jacqulyn Taylor" }]);
const open = async () => { await p.goto(`${S}/expenses#claim=${big}`, { waitUntil: "networkidle" }); await p.waitForSelector("#refs"); await p.waitForTimeout(500); };
const nums = () => p.locator("#refs .refbox .refnum"), days = () => p.locator("#refs .refbox .refday");
await open();
ok("$60,000: six boxes, Confirm payment and Save, more to send", await nums().count() === 6 && await p.isVisible("#savebtn") && /all sent/.test(await p.locator("#paybtn").innerText()));
// Day one: the first transfer.
await nums().nth(0).fill("CA1111aaaa"); await days().nth(0).fill(day(-2));
await p.click("#savebtn"); await p.waitForTimeout(1500);
let got = (await call(`?claim=${big}`, VP, undefined, "GET")).claim;
ok("Save keeps it approved, not paid, with the one number", got.status === "approved" && !got.paid && got.sending.length === 1 && got.sending[0].ref === "CA1111aaaa" && got.sending[0].date === day(-2), JSON.stringify(got.sending));
// Day two: it opens with that one filled in, and the next goes in.
await open();
ok("next day: the saved one is filled in, the rest empty", await nums().nth(0).inputValue() === "CA1111aaaa" && await days().nth(0).inputValue() === day(-2) && await nums().nth(1).inputValue() === "" && /1 saved so far/.test(await p.locator("#refs").innerText()));
await nums().nth(1).fill("CA2222bbbb"); await p.click("#savebtn"); await p.waitForTimeout(1500);
const home = await call("", VP, undefined, "GET");
ok("the To pay list knows two have gone", JSON.stringify(home).includes(`"id":"${big}"`) && (home.toPay ?? []).find((c) => c.id === big)?.sendingN === 2, JSON.stringify(Object.keys(home)));
ok("nothing scrolls sideways", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await p.locator(".card:has(#refs)").screenshot({ path: D + "transfers-saved.png" });
// The last day: the rest, then Confirm payment.
await open();
for (let i = 2; i < 6; i++) await nums().nth(i).fill(`CA${i}${i}${i}${i}cccc`);
await p.click("#paybtn"); await p.waitForTimeout(1500);
got = (await call(`?claim=${big}`, VP, undefined, "GET")).claim;
ok("Confirm payment: paid and locked with all six, the saved list cleared", got.status === "paid" && got.paid.refs.length === 6 && got.paid.refs[0] === "CA1111aaaa" && got.sending.length === 0, JSON.stringify(got.paid));
// Unlocked: the six come back, ready for a seventh.
await call(`?unlock=${big}`, as("president@ongia.ca", "Andrew Hammond"), { reason: "One more transfer to enter" });
await open();
ok("unlocked: the six numbers come back filled in, to add another", await nums().count() === 6 && await nums().nth(5).inputValue() === "CA5555cccc");
ok("no page errors", !errs.length, errs.join(" | "));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
