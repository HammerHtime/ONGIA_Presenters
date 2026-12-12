// RBH paying in parts, on the statement of work (Andrew 7 Dec 2026). Add a payment, see the balance, then the RBH SOWs
// list's Not paid view shows what's owing. A phone first, nothing sideways.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const { issueSession } = await import(REPO + "netlify/functions/lib/auth.mjs");
const D = new URL(".", import.meta.url).pathname;
const S = "http://127.0.0.1:8788", H = { "x-admin-key": "testkey", "content-type": "application/json" };
const api = async (p, i = {}) => (await fetch(S + p, { ...i, headers: { ...H, ...(i.headers ?? {}) } })).json();
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
await api("/api/roster");
const T = Date.now().toString(36);
const ev = (await api("/api/events", { method: "POST", body: JSON.stringify({ title: `RBH Pay ${T}`, city: "Montreal, QC", dayOne: "2026-05-11", lastDay: "2026-05-15", invite: false, kind: "rbh", province: "QC", invoicePrefix: "PAY",
  board: [{ name: "Andrew Hammond", email: "president@ongia.ca", lead: true }] }) })).event;
const s = await api(`/api/sow?event=${ev.id}&create=1`, { method: "POST", body: JSON.stringify({ from: "standard" }) });
const lines = s.sow.lines.map((l, i) => ({ ...l, type: "fixed", estimate: i === 0 ? 10000 : 0 }));
await api(`/api/sow?event=${ev.id}`, { method: "PUT", body: JSON.stringify({ program: s.sow.program, lines, taxes: [], taxBase: "subtotal", deposit: 0 }) });
for (const st of ["submitted", "approved", "invoiced"]) await api(`/api/sow?event=${ev.id}&status=${st}`, { method: "PUT", body: "{}" });

const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await p.addInitScript(([t, who]) => { try { sessionStorage.setItem("ongia-admin-key", t); sessionStorage.setItem("ongia-desk-who", JSON.stringify(who)); } catch {} }, [issueSession({ email: "president@ongia.ca", name: "Andrew Hammond" }), { email: "president@ongia.ca", name: "Andrew Hammond", owner: true, canCost: true }]);
const errs = []; p.on("pageerror", (e) => errs.push(String(e)));
p.on("dialog", (d) => d.accept());
const openSow = async () => {
  await p.goto(`${S}/admin.html#event/${ev.id}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
  await p.locator('.etab[data-tab="money"]').click(); await p.waitForTimeout(1200);
  const fold = p.locator("#sowcard"); if (!(await fold.evaluate((d) => d.open))) await fold.locator("summary").first().click();
  await p.waitForTimeout(500);
};
await openSow();
ok("an invoiced SOW has Payments from RBH, $12,000.00 owing", /Payments/.test(await p.locator("#sw-pay").innerText()) && /\$12,000\.00 owing/.test(await p.locator("#sw-pay").innerText()), await p.locator("#sw-pay").innerText());
await p.click("#sp-toggle");
await p.fill("#sp-date", "2026-06-15"); await p.fill("#sp-amt", "5000"); await p.fill("#sp-note", "First cheque");
await p.click("#sp-add"); await p.waitForTimeout(1200);
let t = await p.locator("#sw-pay").innerText();
ok("the payment shows on one line, with the balance at the top", /\$7,000\.00 owing/.test(t) && /\$5,000\.00/.test(t) && /15 Jun/.test(t) && /First cheque/.test(t), t);
ok("typing a payment doesn't mark the SOW unsaved", !/Not saved|Saving/.test(await p.locator("#sw-save").innerText()));
ok("nothing scrolls sideways", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await p.locator("#sw-pay").screenshot({ path: D + "sowpayments-phone.png" });
ok("saved on the server", (await api(`/api/sow?event=${ev.id}`)).sow.payments?.length === 1);
await p.click("#sp-toggle"); await p.fill("#sp-amt", "7000"); await p.click("#sp-add"); await p.waitForTimeout(2000);
ok("paid in full: the SOW now says Paid", (await api(`/api/sow?event=${ev.id}`)).sow.status === "paid");
// A credit to RBH (Andrew 12 Dec 2026): typed under Deposit paid, it comes off the invoice's total after tax.
await openSow();
await p.fill("#sw-cred", "6591"); await p.fill("#sw-crednote", "Tax overcharged on ITP-2026-002"); await p.locator("#sw-crednote").blur(); await p.waitForTimeout(400);
const sums = await p.locator("#sw-sums").innerText();
ok("the credit shows on the invoice side, in brackets, and the balance drops by it", /Less credit to RBH[\s\S]*\(\$6,591\.00\)/.test(sums) && /TOTAL BALANCE DUE[\s\S]*\$5,409\.00/.test(sums), sums);
await p.locator(".swbottom").screenshot({ path: D + "sowcredit-phone.png" });
ok("nothing scrolls sideways with the credit", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
ok("no errors", !errs.length, errs.join(" | "));
await b.close();
await fetch(`${S}/api/events?id=${ev.id}`, { method: "DELETE", headers: H }).catch(() => {});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
