// Adding a line to an approved statement of work, on the screen (Andrew 29 Oct 2026: sporting event tickets).
const REPO = new URL("../../", import.meta.url).pathname;   // the repository root
process.env.ADMIN_KEY = "testkey";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const { issueSession } = await import(REPO + "netlify/functions/lib/auth.mjs");
const D = new URL(".", import.meta.url).pathname;
const S = process.env.DESK_URL || "http://127.0.0.1:8788", H = { "x-admin-key": "testkey", "content-type": "application/json" };
const api = async (p, i = {}) => (await fetch(S + p, { ...i, headers: { ...H, ...(i.headers ?? {}) } })).json();
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
await api("/api/roster");
const T = Date.now().toString(36);
const ev = (await api("/api/events", { method: "POST", body: JSON.stringify({ title: `RBH VIP ${T}`, city: "Montreal, QC", venue: "V", dayOne: "2026-11-23", lastDay: "2026-11-27", invite: false, kind: "rbh", province: "QC", invoicePrefix: "ADU",
  board: [{ name: "Andrew Hammond", email: "president@ongia.ca", lead: true }] }) })).event;
let s = await api(`/api/sow?event=${ev.id}&create=1`, { method: "POST", body: JSON.stringify({ from: "standard" }) });
await api(`/api/sow?event=${ev.id}`, { method: "PUT", body: JSON.stringify({ lines: s.sow.lines.map((l, i) => ({ ...l, estimate: 1000 * (i + 1) })), taxes: s.sow.taxes }) });
for (const st of ["submitted", "approved"]) await api(`/api/sow?event=${ev.id}&status=${st}`, { method: "PUT", body: "{}" });

const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
for (const [w, h, tag] of [[1280, 900, "laptop"], [390, 844, "phone"]]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const token = issueSession({ email: "president@ongia.ca", name: "Andrew Hammond" });
  await p.addInitScript(([t, who]) => { try { sessionStorage.setItem("ongia-admin-key", t); sessionStorage.setItem("ongia-desk-who", JSON.stringify(who)); } catch {} }, [token, { email: "president@ongia.ca", name: "Andrew Hammond", owner: true }]);
  const errs = []; p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`${S}/admin.html#event/${ev.id}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
  await p.locator('.etab[data-tab="money"]').click(); await p.waitForTimeout(1200);
  const fold = p.locator("#sowcard"); if (!(await fold.evaluate((d) => d.open))) await fold.locator("summary").first().click();
  const add = p.locator("#sw-add");
  ok(`${tag}: on an approved SOW, Add a line is there and says it's not in the agreed SOW`, await add.isEnabled() && /not in the agreed SOW/.test(await add.innerText()), await add.innerText());
  if (tag === "laptop") {
    await add.click(); await p.waitForTimeout(800);
    const row = p.locator("#sw-table tr.added").last();
    await row.locator(".ln-name").fill(`Entertainment: sporting event tickets ${T}`);
    await row.locator(".ln-act").fill("1240"); await p.waitForTimeout(2800);
    const saved = (await api(`/api/sow?event=${ev.id}`)).sow.lines.find((l) => l.added);
    ok(`${tag}: it saves as typed, marked added, with no agreed amount`, saved?.name === `Entertainment: sporting event tickets ${T}` && saved.actual === 1240 && saved.estimate === 0, JSON.stringify(saved));
  }
  const row = p.locator("#sw-table tr.added").first();
  if (tag === "phone") {   // one row per line on a phone: it says so on the row, and a tap opens it (Andrew 20 Dec 2026)
    ok(`${tag}: closed, its row says it was added after approval`, /added after approval/.test(await row.locator(".s-sub").innerText()), await row.locator(".s-sub").innerText());
    await row.locator(".ln-sum").click(); await p.waitForTimeout(200);
  }
  ok(`${tag}: the new line says it was added after approval and is on the invoice only`, /Added after approval/.test(await row.innerText()));
  ok(`${tag}: its name can be typed in, its SOW estimate can't; the agreed lines stay locked`, await row.locator(".ln-name").isEnabled() && !(await row.locator(".ln-est").isEnabled()) && !(await p.locator("#sw-table tr:not(.added) .ln-name").first().isEnabled()));
  await p.locator("#sw-table").screenshot({ path: D + `sow-addline-${tag}.png` });
  ok(`${tag}: fits, no page errors`, (await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) && !errs.length, errs.join(" | "));
  await p.close();
}

// RBH asks for the SOW again with the added line on it (Andrew 3 Nov 2026): unlock, give it an estimate, and it is on the SOW.
for (const [w, h, tag] of [[1280, 900, "laptop"], [390, 844, "phone"]]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const token = issueSession({ email: "president@ongia.ca", name: "Andrew Hammond" });
  await p.addInitScript(([t, who]) => { try { sessionStorage.setItem("ongia-admin-key", t); sessionStorage.setItem("ongia-desk-who", JSON.stringify(who)); } catch {} }, [token, { email: "president@ongia.ca", name: "Andrew Hammond", owner: true }]);
  const errs = []; p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`${S}/admin.html#event/${ev.id}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
  await p.locator('.etab[data-tab="money"]').click(); await p.waitForTimeout(1200);
  const fold = p.locator("#sowcard"); if (!(await fold.evaluate((d) => d.open))) await fold.locator("summary").first().click();
  if (tag === "laptop") {
    await p.locator("#sw-unlock").click(); await p.locator("#sw-word").fill("EDIT"); await p.locator("#sw-unlockgo").click(); await p.waitForTimeout(1200);
  }
  const row = p.locator("#sw-table tr.added").first();
  if (tag === "laptop") {
    ok(`${tag}: unlocked, the added line says an estimate puts it on the SOW`, /type an estimate to put it on the SOW/.test(await row.innerText()) && await row.locator(".ln-est").isEnabled(), await row.innerText());
    await p.locator("#sw-table").screenshot({ path: D + `sow-addline-unlocked-${tag}.png` });
    await row.locator(".ln-est").fill("1500"); await row.locator(".ln-est").blur(); await p.waitForTimeout(2800);
    const saved = (await api(`/api/sow?event=${ev.id}`)).sow.lines.find((l) => /sporting event tickets/.test(l.name));
    ok(`${tag}: typed in, it saves as a SOW line at $1,500`, saved && !saved.added && saved.estimate === 1500, JSON.stringify(saved));
    ok(`${tag}: the "added after approval" tag goes without a reload`, !(await p.locator("#sw-table tr.added").count()) && !(await p.locator("#sw-table .addtag").count()));
  } else {
    ok(`${tag}: after a reload it is an ordinary line on the SOW`, !(await p.locator("#sw-table tr.added").count()) && (await p.locator("#sw-table .ln-name").evaluateAll((a) => a.map((i) => i.value))).some((v) => /sporting event tickets/.test(v)));
    const said = await p.locator("#sw-body").innerText();
    ok(`${tag}: and the page says RBH's copy doesn't have it yet`, /Changed since you sent it to RBH/.test(said) && /sporting event tickets[^\n]*added → \$1,500\.00/.test(said), said.slice(0, 600));
    await p.locator("#sw-body").screenshot({ path: D + `sow-addline-changed-${tag}.png` });
  }
  await p.locator("#sw-table").screenshot({ path: D + `sow-addline-onsow-${tag}.png` });
  ok(`${tag}: fits, no page errors (unlocked)`, (await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) && !errs.length, errs.join(" | "));
  await p.close();
}
// Moving a line while the last move is still saving (Andrew 3 Nov 2026: two lines on the VIP event's SOW traded ids
// this way, and receipts are filed by line id). The saves are slowed so each move lands while one is on its way.
{
  const ev2 = (await api("/api/events", { method: "POST", body: JSON.stringify({ title: `RBH Move ${T}`, city: "Montreal, QC", venue: "V", dayOne: "2026-11-23", lastDay: "2026-11-27", invite: false, kind: "rbh", province: "QC", invoicePrefix: "MVU",
    board: [{ name: "Andrew Hammond", email: "president@ongia.ca", lead: true }] }) })).event;
  let s2 = await api(`/api/sow?event=${ev2.id}&create=1`, { method: "POST", body: JSON.stringify({ from: "standard" }) });
  s2 = await api(`/api/sow?event=${ev2.id}`, { method: "PUT", body: JSON.stringify({ lines: s2.sow.lines.map((l, i) => ({ ...l, estimate: 100 * (i + 1) })), taxes: s2.sow.taxes }) });
  const idOf = new Map(s2.sow.lines.map((l) => [l.name, l.id])), n = s2.sow.lines.length, last = s2.sow.lines[n - 1].name;
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const token = issueSession({ email: "president@ongia.ca", name: "Andrew Hammond" });
  await p.addInitScript(([t, who]) => { try { sessionStorage.setItem("ongia-admin-key", t); sessionStorage.setItem("ongia-desk-who", JSON.stringify(who)); } catch {} }, [token, { email: "president@ongia.ca", name: "Andrew Hammond", owner: true }]);
  const errs = []; p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`${S}/admin.html#event/${ev2.id}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
  await p.locator('.etab[data-tab="money"]').click(); await p.waitForTimeout(1200);
  const fold = p.locator("#sowcard"); if (!(await fold.evaluate((d) => d.open))) await fold.locator("summary").first().click();
  await p.route(/\/api\/sow\?event=/, async (route) => { if (route.request().method() === "PUT") await new Promise((r) => setTimeout(r, 900)); await route.continue(); });
  for (let k = 1; k <= 3; k++) { await p.locator(`#sw-table [data-up="${n - k}"]`).click(); await p.waitForTimeout(250); }
  await p.waitForTimeout(5000);
  const after = (await api(`/api/sow?event=${ev2.id}`)).sow.lines;
  ok("moved up three places while saving: it is where it was put", after[n - 4]?.name === last, after.map((l) => l.name).join(" | "));
  const traded = after.filter((l) => idOf.get(l.name) !== l.id).map((l) => l.name);
  ok("…and every line kept its own id (none traded)", !traded.length, traded.join(", "));
  ok("no page errors (moving)", !errs.length, errs.join(" | "));
  await p.close();
}
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
