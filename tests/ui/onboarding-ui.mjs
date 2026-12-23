// New directors in ONGIA HQ (Andrew 23 Dec 2026): someone added to the board list shows on the home screen and in
// Admin › Board members with a checklist of three; the president ticks the Board group. Phone width. Made-up people.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const { issueSession } = await import(REPO + "netlify/functions/lib/auth.mjs");
const D = new URL(".", import.meta.url).pathname;
const S = "http://127.0.0.1:8788", H = { "x-admin-key": "testkey", "content-type": "application/json" };
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const NEW = "ob.newdirector@ongia.ca";
const r0 = (await (await fetch(S + "/api/roster", { headers: H })).json()).members ?? [];
await fetch(S + "/api/roster", { method: "PUT", headers: H, body: JSON.stringify({ members: [...r0.filter((m) => m.email !== NEW), { name: "Olive Newdirector", email: NEW }] }) });
const after = (await (await fetch(S + "/api/roster", { headers: H })).json()).members;
ok("added to the board list: first year, in the review", after.some((m) => m.email === NEW && m.firstYear && m.review));

const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const who = { email: "president@ongia.ca", name: "Andrew Hammond", canCost: true, owner: true };
const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await p.addInitScript(([t, x]) => { try { sessionStorage.setItem("ongia-admin-key", t); sessionStorage.setItem("ongia-desk-who", JSON.stringify(x)); } catch {} }, [issueSession(who), who]);
p.errs = []; p.on("pageerror", (e) => p.errs.push(String(e)));
await p.goto(`${S}/admin.html`, { waitUntil: "networkidle" }); await p.waitForTimeout(1800);
if (await p.locator("dialog.walk[open]").count()) { await p.locator("#wclose").click(); await p.waitForTimeout(400); }
ok("the home screen has one line: New directors · Olive Newdirector: 0 of 3", /New directors · Olive Newdirector: 0 of 3/.test(await p.locator("#onbhome").innerText()), await p.locator("#onbhome").innerText());
await p.locator("#onbgo").click(); await p.waitForTimeout(1500);
const row = p.locator(".onbrow", { hasText: "Olive Newdirector" });
ok("Open goes to Admin, where the New directors card has their line", await row.count() === 1 && /0 of 3/.test(await row.innerText()));
const h = await row.evaluate((e) => Math.round(e.getBoundingClientRect().height));
ok("one line, about 40px, nothing sideways", h <= 46 && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(h));
ok("it says the emails are off until approved", /emails are off until you approve/.test(await p.locator("#onbcard").innerText()));
await p.screenshot({ path: `${D}onboarding-admin-phone.png`, fullPage: false, clip: { x: 0, y: 0, width: 390, height: 844 } });
await row.locator("[data-onbgrp]").click(); await p.waitForTimeout(1200);
ok("Group added: 1 of 3", /1 of 3/.test(await p.locator(".onbrow", { hasText: "Olive Newdirector" }).innerText()));
ok("no page errors", p.errs.length === 0, p.errs.join(" | "));
await b.close();
await fetch(S + "/api/roster", { method: "PUT", headers: H, body: JSON.stringify({ members: r0 }) });

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
