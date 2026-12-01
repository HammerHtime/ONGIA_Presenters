// A hotel's final bill broken down onto the statement of work (Andrew 1 Dec 2026): "Final bill for a hotel event … $25,000.
// Of the $25,000 … $8,000 goes to hotel, and the remainder goes to food and beverage. I would typically just go to the
// Excel sheet, type in what the food and beverage cost and what the hotel rooms cost … because I put deposits down prior
// to the event, sometimes 2 or 3, it really messes with things." Line amounts before tax ("we tax at the end"); room
// attrition under hotel, food attrition under food and beverage. Figures from the Victoria forum's Delta bill.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
delete process.env.MS_TENANT_ID; delete process.env.MS_CLIENT_ID; delete process.env.MS_CLIENT_SECRET; delete process.env.ANTHROPIC_API_KEY;
const F = REPO + "netlify/functions/";
const { putEvent, putSow, getSow, putReceipts, getReceipts, putMeta } = await import(F + "lib/store.mjs");
const { cleanBills, applyBills, billCheck, guessPayments, tidyRead, readHotelBill } = await import(F + "lib/hotelbill.mjs");
const { withReceipts } = await import(F + "lib/receipts.mjs");
const { totals, profit } = await import(F + "lib/sow.mjs");
const sowFn = (await import(F + "sow.mjs")).default;
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };

const lines = [
  { id: "hotel", name: "Hotel", type: "cost", estimate: 4000 },
  { id: "meet", name: "Meeting Space", type: "cost", estimate: 2500 },
  { id: "fb", name: "Hotel F&B", type: "cost", estimate: 17550 },
  { id: "av", name: "A/V — Main Conference", type: "cost", estimate: 5000 },
  { id: "onsite", name: "On Site Management", type: "fixed", estimate: 7000 },
  { id: "inc", name: "Incidentals", type: "cost", estimate: 4000 },
  { id: "grat", name: "Gratuities", type: "cost", estimate: 0 },
];
const items = [
  { id: "dep1", vendor: "Delta Hotels", date: "2026-09-01", amount: 5600, total: 5600, lineId: "hotel" },
  { id: "dep2", vendor: "Delta Hotels", date: "2026-11-16", amount: 11434, total: 11434, lineId: "hotel" },
  { id: "final", vendor: "Delta Hotels", date: "2026-11-27", amount: 2700.87, total: 2700.87, lineId: "hotel" },
  // A board member's own room, paid at checkout: same hotel, not on the group's bill.
  { id: "room", vendor: "Delta Hotels Victoria Ocean Pointe Resort", date: "2026-11-25", amount: 1758, total: 1960.83, lineId: "hotel" },
  { id: "car", vendor: "Budget", date: "2026-11-25", amount: 712.57, total: 804.51, lineId: "inc" },
];
const split = [
  { lineId: "hotel", amount: 4345.42 }, { lineId: "meet", amount: 1800 }, { lineId: "fb", amount: 10883.56 },
  { lineId: "grat", amount: 1472.42 }, { lineId: "inc", amount: 29 },
];
const body = { bills: [{ hotel: "Delta Victoria", total: 19734.87, tax: 1204.47, split, payments: ["dep1", "dep2", "final"] }] };

const c = cleanBills(body, lines.map((l) => l.id), items.map((i) => i.id));
ok("a bill whose lines and tax come to its total is accepted", c.ok?.length === 1 && c.ok[0].split.length === 5, JSON.stringify(c));
const off = cleanBills({ bills: [{ ...body.bills[0], tax: 1000 }] }, lines.map((l) => l.id), items.map((i) => i.id));
ok("one that doesn't add up is refused, saying by how much", /\$19,530\.40, not the bill's \$19,734\.87/.test(off.problem ?? ""), off.problem);
const twice = cleanBills({ bills: [body.bills[0], { hotel: "Quebec City", total: 100, tax: 0, payments: ["final"] }] }, lines.map((l) => l.id), items.map((i) => i.id));
ok("a payment can't be on two bills", /both Delta Victoria and Quebec City/.test(twice.problem ?? ""), twice.problem);
ok("a bill needs the hotel's name", /hotel's name/.test(cleanBills({ bills: [{ total: 5 }] }, [], []).problem ?? ""));

const bill = c.ok[0];
const sow = withReceipts({ lines, taxes: [] }, items, [bill]);
const L = Object.fromEntries(sow.lines.map((l) => [l.id, l]));
ok("the deposits and the balance come off Hotel; the breakdown goes on; the board member's own room stays",
  L.hotel.receiptsTotal === 4345.42 + 1758 && L.fb.receiptsTotal === 10883.56 && L.meet.receiptsTotal === 1800 && L.grat.receiptsTotal === 1472.42, JSON.stringify(sow.lines.map((l) => [l.id, l.receiptsTotal])));
ok("incidentals has the car and the hotel's parking", L.inc.receiptsTotal === 712.57 + 29);
ok("each line says how much came from hotel bills", L.fb.fromHotelBills === 10883.56 && L.hotel.fromHotelBills === 4345.42 && !L.av.fromHotelBills);
ok("the invoice's at-cost lines follow (food and beverage billed $10,883.56, not $0)", totals(sow, "actual").lines.find((l) => l.id === "fb").amount === 10883.56);
const before = withReceipts({ lines, taxes: [] }, items, []);
ok("without a bill nothing changes: everything paid to the hotel sits on Hotel", before.lines[0].receiptsTotal === money(5600 + 11434 + 2700.87 + 1758) && before.lines[2].receiptsTotal === 0);
ok("a bill not broken down yet changes nothing", applyBills(items, [{ ...bill, split: [] }]).length === items.length);
ok("the profit isn't thrown: at-cost lines with the breakdown pass through", profit(sow, "actual").margin === 0, JSON.stringify(profit(sow, "actual")));

ok("paid in full: no gap", billCheck(bill, items).missing === 0 && billCheck(bill, items).paid === 19734.87);
const short = billCheck({ ...bill, payments: ["dep2", "final"] }, items);
ok("a deposit never claimed shows as missing from the bill ($5,600 at Victoria)", short.missing === 5600 && short.paid === 14134.87, JSON.stringify(short));

ok("the payments are found: the ones that add up to the bill, not the guest's own room",
  JSON.stringify(guessPayments({ hotel: "Delta Victoria", total: 19734.87 }, items).sort()) === JSON.stringify(["dep1", "dep2", "final"]));
ok("with a deposit unclaimed, only the balance is ticked", JSON.stringify(guessPayments({ hotel: "Delta Victoria", total: 19734.87 }, items.filter((i) => i.id !== "dep1"), new Set(), { balance: 2700.87 })) === JSON.stringify(["final"]));
ok("a payment already on another bill isn't offered again", guessPayments({ hotel: "Delta Victoria", total: 19734.87 }, items, new Set(["dep1"])).length === 0);

// What Claude reads, tidied onto the lines by name.
const read = tidyRead({ isHotelBill: true, hotel: "Delta Victoria", total: 19734.87, tax: 1204.47, deposits: 17034, balance: 2700.87, notes: null,
  split: [{ line: "Hotel", amount: 4345.42, what: "rooms, attrition" }, { line: "meeting space", amount: 1800, what: "rental" }, { line: "Hotel F&B", amount: 10883.56, what: "banquets" },
    { line: "Gratuities", amount: 1472.42, what: "15%" }, { line: "Incidentals", amount: 29, what: "parking" }] }, lines);
ok("Claude's breakdown lands on the lines by name, and adds up", read.split.length === 5 && read.adds && read.split.find((s) => s.lineId === "meet").amount === 1800 && !read.notes);
const wrong = tidyRead({ isHotelBill: true, total: 19734.87, tax: 0, split: [{ line: "Hotel", amount: 100, what: "" }] }, lines);
ok("if it doesn't add up, it says so", !wrong.adds && /check them against the bill/.test(wrong.notes));
ok("not a hotel bill: said plainly", tidyRead({ isHotelBill: false }, lines).isHotelBill === false);
ok("a \"no\" with figures on it is worked with anyway", tidyRead({ isHotelBill: false, total: 100, tax: 5, split: [{ line: "Hotel", amount: 95, what: "" }] }, lines).split.length === 1);

// The reader, with a stand-in for Anthropic.
let asked = null;
const client = { beta: { messages: { create: async (m) => { asked = m; return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ isHotelBill: true, hotel: "Delta Victoria", total: 100, tax: 5, deposits: null, balance: 100, notes: null, split: [{ line: "Hotel", amount: 95, what: "rooms" }] }) }] }; } } } };
const r = await readHotelBill(new Uint8Array([37, 80, 68, 70]), "application/pdf", lines, { client });
ok("the reader sends the PDF and the line names, asks for before-tax amounts and attrition rules", r.split[0].amount === 95 && asked.messages[0].content[0].type === "document" && /Hotel F&B/.test(asked.messages[0].content[1].text) && /ROOM attrition/.test(asked.system) && /FOOD AND BEVERAGE attrition/.test(asked.system));

// Through the desk: save a bill on the event, and the statement of work shows it.
await putEvent({ id: "vic", kind: "rbh", title: "Western Symposium", city: "Victoria, BC", dayOne: "2026-11-24", board: [] });
await putSow("vic", { status: "approved", invoice: { number: "CFAOC-2026-001" }, program: { title: "", place: "", note: "" }, lines, taxes: [] });
await putReceipts("vic", { items, drafts: [] });
const call = (method, q, b) => sowFn(new Request(`http://x/api/sow?event=vic${q}`, { method, headers: { "x-admin-key": "testkey", "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined }));
let res = await call("PUT", "&hotel=1", body);
let v = await res.json();
ok("saved through the desk", res.status === 200 && v.hotel.bills.length === 1 && v.hotel.bills[0].check.missing === 0, JSON.stringify(v).slice(0, 300));
ok("the statement of work shows the breakdown", v.sow.lines.find((l) => l.id === "fb").receiptsTotal === 10883.56);
ok("the history says so", (await getSow("vic")).history.at(-1).what === "Hotel bills: Delta Victoria $19734.87");
ok("the receipts themselves are untouched (the claims are what they were)", (await getReceipts("vic")).items.length === 5 && (await getReceipts("vic")).items[0].lineId === "hotel");
ok("the payments are offered with what was paid and the line", v.hotel.payments.length === 5 && v.hotel.payments.find((p) => p.id === "room").paid === 1960.83);
res = await call("PUT", "", { lines: lines.filter((l) => l.id !== "grat"), program: {} });
ok("a line with a hotel bill amount on it can't be deleted", res.status === 409 && /Gratuities/.test((await res.json()).error ?? ""));
res = await call("PUT", "&hotel=1", { bills: [] });
v = await res.json();
ok("removing the bill puts everything back on Hotel", v.sow.lines.find((l) => l.id === "fb").receiptsTotal === 0 && v.sow.lines.find((l) => l.id === "hotel").receiptsTotal === money(5600 + 11434 + 2700.87 + 1758));
await putMeta("hotelbillread:vic:hbabc123", { state: "done", found: { total: 1 } });
res = await call("GET", "&hotelread=hbabc123");
ok("what Claude read can be fetched", (await res.json()).found.total === 1);
res = await call("POST", "&hotelfile=new");
ok("an empty upload is refused", res.status === 400);

function money(n) { return Math.round(n * 100) / 100; }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
