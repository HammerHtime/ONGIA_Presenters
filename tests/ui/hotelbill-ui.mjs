// A hotel's final bill on the statement of work (Andrew 1 Dec 2026): add the bill, Claude splits it onto the lines before
// tax, the deposits and the balance are ticked as its payments, and the lines show the breakdown. Figures from the
// Victoria forum's Delta bill; one deposit ($5,600) left unclaimed, as it is on the real event.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const { issueSession } = await import(REPO + "netlify/functions/lib/auth.mjs");
const D = new URL(".", import.meta.url).pathname;
const S = "http://127.0.0.1:8788", H = { "x-admin-key": "testkey", "content-type": "application/json" };
const api = async (p, i = {}) => (await fetch(S + p, { ...i, headers: { ...H, ...(i.headers ?? {}) } })).json();
const mock = (reply) => fetch("http://127.0.0.1:8799/__set", { method: "POST", body: JSON.stringify({ reply }) });
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
await api("/api/roster");
const T = Date.now().toString(36);
const ev = (await api("/api/events", { method: "POST", body: JSON.stringify({ title: `RBH Hotel ${T}`, city: "Victoria, BC", venue: "V", dayOne: "2026-11-23", lastDay: "2026-11-25", invite: false, kind: "rbh", province: "BC", invoicePrefix: "HBT",
  board: [{ name: "Andrew Hammond", email: "president@ongia.ca", lead: true }] }) })).event;
let s = await api(`/api/sow?event=${ev.id}&create=1`, { method: "POST", body: JSON.stringify({ from: "standard" }) });
const lines = [["Hotel", "cost", 4000], ["Meeting Space", "cost", 2500], ["Hotel F&B", "cost", 17550], ["A/V — Main Conference", "cost", 5000], ["On Site Management", "fixed", 7000], ["Incidentals", "cost", 4000], ["Gratuities", "cost", 0]]
  .map(([name, type, estimate], i) => ({ ...(s.sow.lines[i] ?? {}), id: s.sow.lines[i]?.id ?? `l${i}`, name, type, estimate, description: "", actual: null }));
s = await api(`/api/sow?event=${ev.id}`, { method: "PUT", body: JSON.stringify({ program: s.sow.program, lines, taxes: s.sow.taxes, taxBase: s.sow.taxBase, deposit: 0 }) });
const L = Object.fromEntries(s.sow.lines.map((l) => [l.name, l.id]));
for (const [vendor, date, amount, total] of [["Delta Hotels", "2026-11-16", 11434, 11434], ["Delta Hotels", "2026-11-27", 2700.87, 2700.87], ["Delta Hotels Victoria Ocean Pointe Resort", "2026-11-25", 1758, 1960.83]]) {
  await mock({ isReceipt: true, vendor, date, subtotal: amount, tax: 0, total, currency: "CAD", confidence: "high", suggestedLine: "Hotel", notes: null });
  const up = await (await fetch(`${S}/api/receipts?event=${ev.id}`, { method: "POST", headers: { "x-admin-key": "testkey", "x-file-name": "r.jpg" }, body: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) })).json();
  await api(`/api/receipts?event=${ev.id}&confirm=${up.started}`, { method: "POST", body: JSON.stringify({ paidBy: "president@ongia.ca", lineId: L.Hotel, vendor, date, amount, total, tax: Math.round((total - amount) * 100) / 100, force: true }) });
}
for (const st of ["submitted", "approved"]) await api(`/api/sow?event=${ev.id}&status=${st}`, { method: "PUT", body: "{}" });
ok("set up: three hotel receipts on Hotel", (await api(`/api/sow?event=${ev.id}`)).sow.lines.find((l) => l.name === "Hotel").receiptCount === 3);

const READ = { isHotelBill: true, hotel: "Delta Victoria", total: 19734.87, tax: 1204.47, deposits: 17034, balance: 2700.87, notes: null,
  split: [{ line: "Hotel", amount: 4345.42, what: "rooms, fees, room attrition" }, { line: "Meeting Space", amount: 1800, what: "meeting space rental" }, { line: "Hotel F&B", amount: 10883.56, what: "banquets, bartender, admin fee, F&B attrition" },
    { line: "Gratuities", amount: 1472.42, what: "15% gratuity" }, { line: "Incidentals", amount: 29, what: "parking" }] };
const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");

const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
for (const [w, h, tag] of [[390, 844, "phone"], [1280, 900, "laptop"]]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const token = issueSession({ email: "president@ongia.ca", name: "Andrew Hammond" });
  await p.addInitScript(([t, who]) => { try { sessionStorage.setItem("ongia-admin-key", t); sessionStorage.setItem("ongia-desk-who", JSON.stringify(who)); } catch {} }, [token, { email: "president@ongia.ca", name: "Andrew Hammond", owner: true }]);
  const errs = []; p.on("pageerror", (e) => errs.push(String(e)));
  p.on("dialog", (d) => d.accept());
  await p.goto(`${S}/admin.html#event/${ev.id}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  if (tag === "phone") await p.addStyleTag({ content: ".bar{position:static !important}" });
  await p.locator('.etab[data-tab="money"]').click(); await p.waitForTimeout(1000);
  const fold = p.locator("#sowcard"); if (!(await fold.evaluate((d) => d.open))) await fold.locator("summary").first().click();
  await p.waitForTimeout(400);
  const hb = p.locator("#sw-hotel");
  if (tag === "phone") {
    ok(`${tag}: Hotel bills shows under the lines, with what it's for`, /Hotel bills[\s\S]*None yet[\s\S]*Claude reads it/.test(await hb.innerText()), await hb.innerText());
    await mock(READ);
    await hb.locator("#hb-file").setInputFiles({ name: "Delta final bill.pdf", mimeType: "application/pdf", buffer: pdf });
    await p.waitForSelector("#hb-name", { timeout: 5000 });
    await p.waitForFunction(() => document.getElementById("hb-name")?.value === "Delta Victoria", null, { timeout: 15000 });
    const t = await hb.innerText();
    ok(`${tag}: Claude's breakdown fills the boxes and adds up`, (await p.locator(`[data-hbl="${L["Hotel F&B"]}"]`).inputValue()) === "$10,883.56" && /Lines \$18,530\.40 \+ tax \$1,204\.47 = \$19,734\.87 ✓/.test(t), t);
    ok(`${tag}: it says what deposits the bill shows`, /\$17,034\.00 in deposits/.test(t));
    ok(`${tag}: with a deposit unclaimed, only the balance is ticked, and the gap shows`, (await p.locator("[data-hbp]:checked").count()) === 1 && /\$17,034\.00 not on any claim yet/.test(t), t);
    ok(`${tag}: the guest's own room is offered but not ticked`, /Delta Hotels Victoria Ocean Pointe Resort/.test(t));
    await p.locator(".hbpay", { hasText: "11,434" }).locator("input").click(); await p.waitForTimeout(400);
    ok(`${tag}: deposit and balance ticked: $5,600 short`, /Paid \$14,134\.87 of \$19,734\.87 · \$5,600\.00 not on any claim yet/.test(await hb.innerText()), await hb.innerText());
    const sw = await p.evaluate(() => document.documentElement.scrollWidth);
    ok(`${tag}: nothing scrolls sideways`, sw <= 390, sw);
    await hb.screenshot({ path: D + `hotelbill-edit-${tag}.png` });
    await p.locator("#hb-save").click(); await p.waitForTimeout(1500);
    const fold2 = p.locator("#sowcard"); if (!(await fold2.evaluate((d) => d.open))) await fold2.locator("summary").first().click();
    await p.waitForTimeout(400);
    const row = await p.locator("#sw-hotel .hbrow").first().innerText();
    ok(`${tag}: one line per bill: name, total, what's missing`, /Delta Victoria[\s\S]*\$19,734\.87[\s\S]*\$5,600\.00 not claimed/.test(row), row);
    await p.locator("#sw-hotel").scrollIntoViewIfNeeded(); await p.evaluate(() => window.scrollBy(0, -200)); await p.locator("#sw-hotel").screenshot({ path: D + `hotelbill-saved-${tag}.png` });
  }
  if (tag === "phone") {
    const i = await p.evaluate(() => [...document.querySelectorAll("#sw-table tr[data-i]")].findIndex((tr) => /F&B/.test(tr.querySelector(".ln-name")?.value ?? "")));
    await p.locator("#sw-table tr[data-i] .ln-sum").nth(Math.max(0, i)).click();
  }   // one row per line on a phone: tap to open (Andrew 20 Dec 2026)
  const tbl = await p.locator("#sw-table").innerText();
  ok(`${tag}: the lines carry the breakdown: F&B $10,883.56 from the hotel bill`, /\$10,883\.56[\s\S]*from the hotel bill/.test(tbl), tbl.slice(0, 600));
  ok(`${tag}: Hotel keeps the guest's own room plus the hotel's share`, /\$6,103\.42/.test(tbl), tbl.slice(0, 600));
  if (tag === "laptop") await p.locator("#sowcard").screenshot({ path: D + `hotelbill-sow-${tag}.png` });
  ok(`${tag}: no errors`, !errs.length, errs.join(" | "));
  await p.close();
}
const v = await api(`/api/sow?event=${ev.id}`);
ok("the receipts are as claimed; only the statement of work counts them differently", v.hotel.payments.length === 3 && v.hotel.bills[0].check.missing === 5600);
ok("the invoice bills food and beverage at $10,883.56", v.actual.lines.find((l) => l.id === L["Hotel F&B"]).amount === 10883.56);
await b.close();
await fetch(`${S}/api/events?id=${ev.id}`, { method: "DELETE", headers: H }).catch(() => {});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
