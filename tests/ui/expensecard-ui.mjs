// Paid on the ONGIA card, in the app on a phone (Andrew 1 Dec 2026): Expense | ONGIA card | Refund on each receipt. The
// card dinner stays on the claim, marked, and the running total is what is paid back.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const { issueExpenseSession } = await import(REPO + "netlify/functions/lib/expenses.mjs");
const D = new URL(".", import.meta.url).pathname;
const S = process.env.DESK_URL || "http://127.0.0.1:8788", H = { "x-admin-key": "testkey", "content-type": "application/json" };
const api = async (p, i = {}) => (await fetch(S + p, { ...i, headers: { ...H, ...(i.headers ?? {}) } })).json();
const mock = (reply) => fetch("http://127.0.0.1:8799/__set", { method: "POST", body: JSON.stringify({ reply }) });
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
await api("/api/roster");
const day = (n) => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10);

const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const p = await ctx.newPage();
const email = "president@ongia.ca", name = "Andrew Hammond", key = issueExpenseSession({ email, name });
await p.addInitScript(([t, me]) => { if (!localStorage.getItem("ongia-exp-session")) { localStorage.setItem("ongia-exp-session", t); localStorage.setItem("ongia-exp-me", JSON.stringify(me)); } }, [key, { email, name }]);
p.on("dialog", (d) => d.accept());
const errs = []; p.on("pageerror", (e) => errs.push(String(e)));
await p.goto(`${S}/expenses`, { waitUntil: "networkidle" }); await p.waitForSelector("#running");
const before = Number(String(await p.textContent("#running .big")).replace(/[$,]/g, ""));

const add = async (vendor, total, card) => {
  await mock({ isReceipt: true, vendor, date: day(-3), total, tax: Math.round(total * 13 / 113 * 100) / 100, currency: "CAD", category: 8, what: "Group dinner", confidence: "high", notes: null });
  await p.locator("#cam").setInputFiles(D + "receipt1.jpg");
  await p.waitForFunction((v) => document.getElementById("f-paidTo")?.value === v, vendor, { timeout: 15000 });
  if (card) {
    ok("the receipt offers Expense, ONGIA card and Refund on one row", (await p.locator("#f-rfrow button").allInnerTexts()).join("|") === "Expense|ONGIA card|Refund");
    await p.click('[data-rf="card"]');
    ok("ONGIA card says what it means", await p.isVisible("#cardnote") && /isn't paid back to you/.test(await p.textContent("#cardnote")));
    ok("nothing scrolls sideways", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.screenshot({ path: D + "expcard-line-phone.png" });
  }
  await p.click("#save");
  await p.waitForSelector("#running", { timeout: 10000 }); await p.waitForTimeout(800);
};
await add("Joe Beef", 2100, true);
const fresh = before === 0;
if (fresh) ok("only card receipts: the button says Record it, no approval", (await p.textContent("#submit")) === "Record it" && /no approval/.test(await p.textContent("body")), await p.textContent("#submit"));
await add("Taxi Diamond", 45.2, false);
ok("with one of your own too: the button sends for approval and says the card one needs none", (await p.textContent("#submit")) === "Send for approval" && /ONGIA card ones are recorded straight away, no approval/.test(await p.textContent("body")));
const big = Number(String(await p.textContent("#running .big")).replace(/[$,]/g, ""));
ok("the running total grows by the taxi only: what's paid back", Math.round((big - before) * 100) / 100 === 45.2, `${before} → ${big}`);
ok("under it: plus $2,100 on the ONGIA card, not paid back", /plus \$2,100\.00 on the ONGIA card, not paid back/.test(await p.textContent("#running")), await p.textContent("#running"));
const row = p.locator("button", { hasText: "Joe Beef" }).first();
ok("the dinner's row is tagged ONGIA card", /ONGIA card/i.test(await row.innerText()), await row.innerText());
await p.screenshot({ path: D + "expcard-claim-phone.png" });
ok("no errors", !errs.length, errs.join(" | "));
// A board member: no ONGIA card choice, only Expense and Refund.
{
  const mctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const m = await mctx.newPage();
  const mk = issueExpenseSession({ email: "j.johal@ongia.ca", name: "Jessy Johal" });
  await m.addInitScript(([t, me]) => { localStorage.setItem("ongia-exp-session", t); localStorage.setItem("ongia-exp-me", JSON.stringify(me)); }, [mk, { email: "j.johal@ongia.ca", name: "Jessy Johal" }]);
  m.on("dialog", (d) => d.accept());
  await m.goto(`${S}/expenses`, { waitUntil: "networkidle" }); await m.waitForSelector("#running");
  await mock({ isReceipt: true, vendor: "Staples", date: day(-1), total: 12, tax: 1.38, currency: "CAD", category: 5, what: "Paper", confidence: "high", notes: null });
  await m.locator("#cam").setInputFiles(D + "receipt1.jpg");
  await m.waitForFunction(() => document.getElementById("f-paidTo")?.value === "Staples", null, { timeout: 15000 });
  ok("a board member sees Expense and Refund only", (await m.locator("#f-rfrow button").allInnerTexts()).join("|") === "Expense|Refund");
  const mh = await (await fetch(`${S}/api/expenses`, { headers: { "x-expense-key": mk } })).json();
  for (const c of [mh.current, ...(mh.open ?? [])].filter((c) => c?.id && c.status === "draft")) await fetch(`${S}/api/expenses?claim=${c.id}`, { method: "DELETE", headers: { "x-expense-key": mk } });
}
const b2 = b;
// A card-only claim, recorded: a new page, a new claim with one dinner, Record it.
{
  const h0 = await (await fetch(`${S}/api/expenses`, { headers: { "x-expense-key": key } })).json();
  for (const c of [h0.current, ...(h0.open ?? [])].filter((c) => c?.id && c.status === "draft")) await fetch(`${S}/api/expenses?claim=${c.id}`, { method: "DELETE", headers: { "x-expense-key": key } });
  const c2 = await b2.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const q = await c2.newPage();
  await q.addInitScript(([t, me]) => { localStorage.setItem("ongia-exp-session", t); localStorage.setItem("ongia-exp-me", JSON.stringify(me)); }, [key, { email, name }]);
  q.on("dialog", (d) => d.accept());
  await q.goto(`${S}/expenses`, { waitUntil: "networkidle" }); await q.waitForSelector("#running");
  await mock({ isReceipt: true, vendor: "Toqué", date: day(-2), total: 1800, tax: 207.08, currency: "CAD", category: 8, what: "Group dinner", confidence: "high", notes: null });
  await q.locator("#cam").setInputFiles(D + "receipt1.jpg");
  await q.waitForFunction(() => document.getElementById("f-paidTo")?.value === "Toqué", null, { timeout: 15000 });
  await q.click('[data-rf="card"]'); await q.click("#save");
  await q.waitForSelector("#submit", { timeout: 10000 }); await q.waitForTimeout(600);
  ok("one card receipt: Record it", (await q.textContent("#submit")) === "Record it");
  await q.screenshot({ path: D + "expcard-record-phone.png" });
  await q.click("#submit"); await q.waitForTimeout(2500);
  const t = await q.textContent("body");
  ok("recorded at once: On the ONGIA card, no approval or payment needed", /On the ONGIA card/.test(t) && /No approval or payment needed/.test(t), t.slice(0, 400));
  await q.screenshot({ path: D + "expcard-recorded-phone.png" });
  const hh = await (await fetch(`${S}/api/expenses`, { headers: { "x-expense-key": key } })).json();
  const recd = JSON.stringify(hh).match(/"id":"([^"]+)","owner":\{[^}]*\},"payee":null,"status":"paid","words":"On the ONGIA card"/);
  if (recd) await fetch(`${S}/api/expenses?claim=${recd[1]}`, { method: "DELETE", headers: { "x-expense-key": key } });
  ok("the recorded test claim is cleaned up", !!recd);
  await c2.close();
}
await b.close();
// Leave nothing behind for the screen tests after this one.
const home = await (await fetch(`${S}/api/expenses`, { headers: { "x-expense-key": key } })).json();
for (const c of [home.current, ...(home.open ?? [])].filter((c) => c?.id && c.status === "draft")) await fetch(`${S}/api/expenses?claim=${c.id}`, { method: "DELETE", headers: { "x-expense-key": key } });
const after = await (await fetch(`${S}/api/expenses`, { headers: { "x-expense-key": key } })).json();
ok("cleaned up", !after.current?.lines?.length, JSON.stringify(after.current ?? {}).slice(0, 200));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
