// A second hotel on the Hotel card (Andrew 1 Dec 2026: the ITP week, Montreal plus a night in Quebec City, two contracts).
// Add it by name, upload its contract, Claude (stood in) reads its cut-off and food and beverage date, put them in, save.
// The first hotel is untouched. 390 wide first, nothing sideways.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const { issueSession } = await import(REPO + "netlify/functions/lib/auth.mjs");
const PDFDocument = (await import("pdfkit")).default;
const S = "http://127.0.0.1:8788", H = { "x-admin-key": "testkey", "content-type": "application/json" };
const api = async (p, i = {}) => (await fetch(S + p, { ...i, headers: { ...H, ...(i.headers ?? {}) } })).json();
const D = new URL(".", import.meta.url).pathname;
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const pdf = await new Promise((res) => { const d = new PDFDocument({ size: "LETTER" }); const ch = []; d.on("data", (c) => ch.push(c)); d.on("end", () => res(Buffer.concat(ch))); d.text("GROUP AGREEMENT, Quebec City. Cut-off January 20, 2027."); d.end(); });
await fetch("http://127.0.0.1:8799/__set", { method: "POST", body: JSON.stringify({ reply: {
  hotelName: "Hôtel Sample Québec", city: "Québec, QC", rate: "$199 + tax", arrival: "2027-02-17", departure: "2027-02-18", meetingFirst: "2027-02-18", meetingLast: "2027-02-18",
  dates: [{ kind: "cutoff", what: "Rooms released", date: "2027-01-20", quote: "Cut-off January 20, 2027.", page: 1 }, { kind: "foodAndBev", what: "Final numbers", date: "2027-02-08", quote: "Guarantees ten days prior.", page: 1 }],
  money: { roomRate: 199, roomTaxPct: null, blockNights: 12, minimumPct: null, fbMinimum: null, servicePct: null, adminPct: null, rebatePerNight: null, facilityFee: null }, notes: "", issues: [] } }) });

await api("/api/roster");
const T = Date.now().toString(36);
const ev = (await api("/api/events", { method: "POST", body: JSON.stringify({ title: `RBH ITP Training ${T}`, city: "Montréal, QC", dayOne: "2027-02-14", lastDay: "2027-02-18", invite: false, kind: "rbh", province: "QC", invoicePrefix: "ITP", presenters: [],
  board: [{ name: "Andrew Hammond", email: "president@ongia.ca", lead: true }] }) })).event;
await api(`/api/events?id=${ev.id}&hotel=1`, { method: "PUT", body: JSON.stringify({ hotel: { name: "Pure Hotel Montréal", cutoff: "2027-01-15", foodAndBev: "2027-02-05" } }) });

const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await p.addInitScript(([t]) => { try { sessionStorage.setItem("ongia-admin-key", t); sessionStorage.setItem("ongia-desk-who", JSON.stringify({ email: "president@ongia.ca", name: "Andrew Hammond" })); } catch {} }, [issueSession({ email: "president@ongia.ca", name: "Andrew Hammond" })]);
const errs = []; p.on("pageerror", (e) => errs.push(String(e)));
p.on("dialog", (d) => d.accept());
const openCard = async () => {
  await p.locator('.etab[data-tab="logistics"]').click(); await p.waitForTimeout(1200);
  await p.evaluate(() => document.getElementById("hotelfold")?.setAttribute("open", ""));
  await p.waitForTimeout(300);
};
await p.goto(`${S}/admin.html#event/${ev.id}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
await p.addStyleTag({ content: ".bar{position:static !important}" });
await openCard();
ok("the Hotel card has Other hotels, empty, with Add a hotel", /Other hotels[\s\S]*second hotel/.test(await p.locator(".mh").innerText()) && await p.isVisible("#mh-add"));
await p.fill("#mh-new", "Hôtel Sample Québec");
await p.click("#mh-add"); await p.waitForTimeout(1500);
await openCard();
const hid = (await api(`/api/events?id=${ev.id}`)).event?.moreHotels?.[0]?.id;
ok("it's added and opened straight away, with its own contract box", !!hid && await p.isVisible(`#${hid}-ct-body`), hid);
await p.locator(`#${hid}-ct-file`).setInputFiles({ name: "quebec-contract.pdf", mimeType: "application/pdf", buffer: pdf });
await p.waitForSelector(`#${hid}-ct-body [data-ct="fill"]`, { timeout: 20000 }).catch(async () => { console.log("BODY:", await p.locator(`#${hid}-ct-body`).innerText()); });
const read = await p.locator(`#${hid}-ct-body`).innerText();
ok("Claude's read shows the second hotel's dates, not the training days or the city", /Room block cut-off/.test(read) && /Food and beverage/.test(read) && !/Training days/.test(read) && !/City:/.test(read), read);
await p.locator(`#${hid}-ct-body [data-ct="fill"]`).click(); await p.waitForTimeout(400);
ok("Copy into the boxes below fills this hotel's boxes, room nights too", (await p.inputValue(`#${hid}-e-hcut`)) === "2027-01-20" && (await p.inputValue(`#${hid}-e-hfb`)) === "2027-02-08" && (await p.inputValue(`#${hid}-e-hrate`)) === "$199 + tax" && (await p.inputValue(`#${hid}-e-hnights`)) === "12 room nights");
ok("…and not the first hotel's", (await p.inputValue("#e-hcut")) === "2027-01-15" && (await p.inputValue("#e-hotel")) === "Pure Hotel Montréal");
await p.fill(`#${hid}-e-hfor`, "Wednesday night, Thursday breakfast and meeting room");
await p.fill(`#${hid}-e-hlink`, "https://book.example.com/quebec-itp");
ok("nothing scrolls sideways", await p.evaluate(() => document.documentElement.scrollWidth <= 390));
await p.locator(".mh").screenshot({ path: D + "morehotels-open-phone.png" });
await p.click(`[data-mhsave="${hid}"]`); await p.waitForTimeout(1500);
const saved = (await api(`/api/events?id=${ev.id}`)).event;
ok("saved: the second hotel with its dates; the first unchanged", saved.moreHotels[0].cutoff === "2027-01-20" && saved.moreHotels[0].foodAndBev === "2027-02-08" && saved.moreHotels[0].for.startsWith("Wednesday") && saved.moreHotels[0].link === "https://book.example.com/quebec-itp" && saved.moreHotels[0].nights === "12 room nights" && saved.hotel.cutoff === "2027-01-15", JSON.stringify(saved.moreHotels));
await openCard();
const row = await p.locator(".mhrow").first().innerText();
ok("one line for it: name, what it's for, its cut-off", /Hôtel Sample Québec/.test(row) && /cut-off Wed 20 Jan/.test(row), row);
await p.locator("#hotelfold").screenshot({ path: D + "morehotels-card-phone.png" });
ok("no errors", !errs.length, errs.join(" | "));
await b.close();
await fetch(`${S}/api/events?id=${ev.id}`, { method: "DELETE", headers: H }).catch(() => {});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
