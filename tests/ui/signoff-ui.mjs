// The directors' onboarding sign-off on the review page (Andrew 23 Dec 2026, option A), driven at phone width as a
// director, the president and the Executive Officer would use it. Made-up directors; testers only, as it starts live.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const { issueReviewSession } = await import(REPO + "netlify/functions/lib/review.mjs");
const D = new URL(".", import.meta.url).pathname;
const S = "http://127.0.0.1:8788", H = { "x-admin-key": "testkey", "content-type": "application/json" };
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const PRES = "president@ongia.ca", DIR = "so.director@ongia.ca", EO = "so.exec@ongia.ca", LAW = "so.legal@ongia.ca";
const sess = (email, name) => issueReviewSession({ email, name });
const as = (email, name) => ({ "x-review-key": sess(email, name), "content-type": "application/json" });

const r0 = (await (await fetch(S + "/api/roster", { headers: H })).json()).members ?? [];
const add = [[PRES, "Andrew Hammond", "president"], [DIR, "Sam Director", ""], [EO, "Pat Exec", ""], [LAW, "Lee Legal", "advisor"]];
const members = r0.filter((m) => !add.some(([e]) => e === m.email)).map((m) => ({ ...m, role: m.role === "president" ? "" : m.role }));
for (const [email, name, role] of add) members.push({ name, email, role });
await fetch(S + "/api/roster", { method: "PUT", headers: H, body: JSON.stringify({ members }) });
const was = await (await fetch(S + "/api/boardreview?testers=1", { headers: as(PRES, "Andrew Hammond") })).json();
await fetch(S + "/api/boardreview?testers=1", { method: "PUT", headers: as(PRES, "Andrew Hammond"), body: JSON.stringify({ emails: [...new Set([...(was.emails ?? []), PRES, DIR, EO, LAW])] }) });
await fetch(S + "/api/signoff?settings=1", { method: "PUT", headers: as(PRES, "Andrew Hammond"), body: JSON.stringify({ open: false, viewers: [EO], coiTo: [LAW] }) });

const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const open = async (review) => {
  const page = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await page.addInitScript((r) => { try { localStorage.setItem("ongia-rv-session", r); } catch {} }, review);
  page.errs = []; page.on("pageerror", (e) => page.errs.push(String(e)));
  return page;
};
const go = async (p, hash) => { await p.goto(`${S}/board.html${hash}`, { waitUntil: "networkidle" }); await p.waitForTimeout(600); };
const sideways = (p) => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);

// A director.
let p = await open(sess(DIR, "Sam Director"));
await go(p, "#/signoff");
const rows = p.locator(".card .row");
ok("your details, then four documents, one line each", await rows.count() === 5 && /Your details/.test(await rows.nth(0).innerText()), await p.locator("main").innerText());
const hs = await rows.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
ok("each row is about 42px on a phone", hs.every((h) => h <= 46), JSON.stringify(hs));
ok("details To fill in, all four To sign, with the testers-only bar", /To fill in/.test(await rows.nth(0).innerText()) && (await rows.allInnerTexts()).slice(1).every((t) => /To sign/.test(t)) && await p.locator(".testbar").count() === 1);
ok("the Sign-off tab shows 5 to do", /Sign-off\s*5/.test(await p.locator("nav.tabs").innerText()));
ok("nothing scrolls sideways", !(await sideways(p)));
await rows.nth(0).locator("button").click();
ok("Fill in opens the details form, no headshot", await p.locator("#pf-phone").count() === 1 && await p.locator('input[type=file]').count() === 0);
await p.locator("#pf-phone").fill("4165550100"); await p.locator("#pf-agency").fill("Sample Police Service"); await p.locator("#pf-rank").fill("Detective");
await p.locator("#pf-bio").fill("Twelve years in gang enforcement and community outreach.");
ok("the bio counts its words", /8 of 150 words/.test(await p.locator("#pf-n").innerText()), await p.locator("#pf-n").innerText());
await p.screenshot({ path: `${D}signoff-details-phone.png`, fullPage: true });
await p.locator("#pf-go").click(); await p.waitForTimeout(900);
ok("saved: Done, and the consent opens next", /Done/.test(await rows.nth(0).innerText()) && /eighteen \(18\)/.test(await p.locator("#so-doc").innerText()));
ok("tapping Sign opens the document in place", await p.locator("#so-doc").count() === 1 && /eighteen \(18\)/.test(await p.locator("#so-doc").innerText()));
ok("…with my agency and rank from my details", await p.locator("#so-agency").inputValue() === "Sample Police Service" && await p.locator("#so-rank").inputValue() === "Detective");
await p.locator("#so-legal").fill("Samuel J Director");
await p.locator("#so-sign").fill("Samuel J Director");
ok("the typed name shows in the signature face as you type", (await p.locator("#so-line").innerText()).trim() === "Samuel J Director"
  && /Signature/.test(await p.locator("#so-line").evaluate((e) => getComputedStyle(e).fontFamily)));
await p.locator("#so-go").click(); await p.waitForTimeout(500);
ok("signing with boxes unticked says so, and nothing is signed", /tick every box/.test(await p.locator("#so-why").innerText()));
for (const c of await p.locator("#so-doc input[type=checkbox]").all()) await c.check();
await p.screenshot({ path: `${D}signoff-consent-phone.png`, fullPage: true });
await p.locator("#so-go").click(); await p.waitForTimeout(900);
ok("signed: the consent row says Signed, and the next document opens", /Signed/.test(await rows.nth(1).innerText()) && /Confidential Information/.test(await p.locator("#so-doc").innerText()));
ok("…with my name, agency and rank already filled in", await p.locator("#so-legal").inputValue() === "Samuel J Director" && await p.locator("#so-rank").inputValue() === "Detective");
for (const c of await p.locator("#so-doc input[type=checkbox]").all()) await c.check();
await p.locator("#so-sign").fill("samuel j director");
await p.locator("#so-go").click(); await p.waitForTimeout(900);
ok("the declaration opens next", /Choose one/.test(await p.locator("#so-doc").innerText()));
ok("…the details box hides until a conflict is declared", await p.locator("#so-det").isHidden());
await p.locator('input[name="coi"][value="1"]').check();
ok("…and shows once it is", await p.locator("#so-det").isVisible());
await p.locator("#so-details").fill("Advises a body-camera vendor.");
await p.locator("#so-doc input[data-ck=esign]").check();
await p.locator("#so-sign").fill("Samuel J Director");
await p.screenshot({ path: `${D}signoff-coi-phone.png`, fullPage: true });
await p.locator("#so-go").click(); await p.waitForTimeout(900);
for (const c of await p.locator("#so-doc input[type=checkbox]").all()) await c.check();
await p.locator("#so-sign").fill("Samuel J Director");
await p.locator("#so-go").click(); await p.waitForTimeout(900);
ok("all four signed: 4 of 4, nothing open, no count on the tab", /4 of 4 signed/i.test(await p.locator("main").innerText()) && await p.locator("#so-doc").count() === 0 && !/Sign-off\s*\d/.test(await p.locator("nav.tabs").innerText()));
await rows.nth(3).locator("button").click();
ok("a signed document opens read-only, with the signature", await p.locator("#so-go").count() === 0 && await p.locator("#so-doc input:not([disabled])").count() === 0 && /Samuel J Director/.test(await p.locator("#so-doc .sigline").innerText()));
await p.screenshot({ path: `${D}signoff-done-phone.png`, fullPage: true });
ok("a director doesn't get Everyone's status", await p.locator('a[href="#/signoff/all"]').count() === 0);
ok("no page errors (director)", p.errs.length === 0, p.errs.join(" | "));
await p.close();

// The president: everyone, who declared a conflict, the settings.
p = await open(sess(PRES, "Andrew Hammond"));
await go(p, "#/signoff/all");
ok("it opens on Not done, and a finished director isn't in it", /Not done/.test(await p.locator(".chip.on").innerText()) && await p.locator(".row", { hasText: "Sam Director" }).count() === 0);
await p.locator("[data-f=all]").click(); await p.waitForTimeout(400);
const me = p.locator(".row", { hasText: "Sam Director" });
ok("the president sees the director Complete, with the conflict flagged", /Complete/.test(await me.innerText()) && /· conflict/.test(await me.innerText()));
ok("…the advisor isn't on the list", await p.locator(".row", { hasText: "Lee Legal" }).count() === 0);
const ah = await p.locator(".card .row").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
ok("the list is one line per director, about 42px", ah.every((h) => h <= 46), JSON.stringify(ah));
ok("…and the settings fold away behind one line", /Testers only · emails off · sees everyone: Pat Exec · conflicts to: you, Lee Legal · Change/.test(await p.locator("details.fold summary").innerText()), await p.locator("details.fold summary").innerText());
ok("nothing scrolls sideways (everyone)", !(await sideways(p)));
await p.screenshot({ path: `${D}signoff-all-phone.png`, fullPage: true });
const [pop] = await Promise.all([p.waitForEvent("popup", { timeout: 8000 }).catch(() => null), p.locator(".row", { hasText: "Sam Director" }).locator("[data-pdf]").click()]);
ok("PDF opens the director's signed documents", !!pop);
ok("no page errors (president)", p.errs.length === 0, p.errs.join(" | "));
await p.close();

// The Executive Officer: everyone's status, but not who declared a conflict, and no settings.
p = await open(sess(EO, "Pat Exec"));
await go(p, "#/signoff/all");
await p.locator("[data-f=all]").click(); await p.waitForTimeout(400);
ok("the Executive Officer sees the status but no conflict flag or settings", /Complete/.test(await p.locator(".row", { hasText: "Sam Director" }).innerText()) && !/· conflict/.test(await p.locator("main").innerText()) && await p.locator("details.fold").count() === 0);
ok("no page errors (exec)", p.errs.length === 0, p.errs.join(" | "));
await p.close();
await b.close();
await fetch(S + "/api/boardreview?testers=1", { method: "PUT", headers: as(PRES, "Andrew Hammond"), body: JSON.stringify({ emails: was.emails ?? [PRES] }) });

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
