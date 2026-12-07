// RBH paying an invoice in parts (Andrew 7 Dec 2026: "May ITP was invoiced and they are still paying … add tracking for
// partial payments"). Payments against the final invoice, the balance, Paid by itself when the balance reaches nil.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
const F = REPO + "netlify/functions/";
const events = (await import(F + "events.mjs")).default;
const sowFn = (await import(F + "sow.mjs")).default;
const roster = (await import(F + "roster.mjs")).default;
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const H = { "x-admin-key": "testkey", "content-type": "application/json" };
const call = async (h, url, method = "GET", body) => { const r = await h(new Request("http://localhost" + url, { method, headers: H, body: body ? JSON.stringify(body) : undefined })); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
await call(roster, "/api/roster");
const ev = (await call(events, "/api/events", "POST", { title: "ITP Training", city: "Montreal", dayOne: "2026-05-11", lastDay: "2026-05-15", invite: false, kind: "rbh", province: "QC", invoicePrefix: "itp", board: [{ name: "Raj Jaswal", email: "treasurer@ongia.ca", lead: true }], presenters: [] })).event;
await call(sowFn, `/api/sow?event=${ev.id}&create=1`, "POST", { from: "standard" });
let r = await call(sowFn, `/api/sow?event=${ev.id}`);
const lines = r.sow.lines.map((l, i) => ({ ...l, type: "fixed", estimate: i === 0 ? 10000 : 0 }));
await call(sowFn, `/api/sow?event=${ev.id}`, "PUT", { program: r.sow.program, lines, taxes: [], taxBase: "subtotal", deposit: 0 });
// $10,000 + 20% fee, no tax: $12,000.
ok("a payment before it's invoiced is refused", (await call(sowFn, `/api/sow?event=${ev.id}&payments=1`, "PUT", { payments: [{ date: "2026-06-01", amount: 100 }] })).status === 409);
await call(sowFn, `/api/sow?event=${ev.id}&status=invoiced`, "PUT");
r = await call(sowFn, `/api/sow?event=${ev.id}&payments=1`, "PUT", { payments: [{ date: "2026-06-15", amount: "$5,000.00", note: "first cheque" }] });
ok("a first payment is kept with its date, amount and note; still Invoiced", r.status === 200 && r.sow.payments.length === 1 && r.sow.payments[0].amount === 5000 && r.sow.payments[0].note === "first cheque" && r.sow.status === "invoiced", JSON.stringify(r.sow?.payments));
const all = (await call(sowFn, "/api/sow?all=1")).events.find((e) => e.id === ev.id);
ok("the RBH SOWs list shows what's paid and what's owing", all.payments.paid === 5000 && all.payments.balance === 7000, JSON.stringify(all.payments));
ok("a payment with no amount or date is refused", (await call(sowFn, `/api/sow?event=${ev.id}&payments=1`, "PUT", { payments: [...r.sow.payments, { date: "", amount: 10 }] })).status === 400);
r = await call(sowFn, `/api/sow?event=${ev.id}&payments=1`, "PUT", { payments: [...r.sow.payments, { date: "2026-07-15", amount: 7000 }] });
ok("paid in full: marked Paid by itself, and noted", r.sow.status === "paid" && r.sow.history.some((h) => /Marked paid/.test(h.what)), r.sow.status);
r = await call(sowFn, `/api/sow?event=${ev.id}&payments=1`, "PUT", { payments: r.sow.payments.slice(0, 1) });
ok("a payment taken off that leaves a balance puts it back to Invoiced", r.sow.status === "invoiced");
r = await call(sowFn, `/api/sow?event=${ev.id}`);
await call(sowFn, `/api/sow?event=${ev.id}`, "PUT", { program: r.sow.program, lines: r.sow.lines, taxes: [], taxBase: "subtotal", deposit: 0 });
ok("saving the SOW keeps the payments", (await call(sowFn, `/api/sow?event=${ev.id}`)).sow.payments.length === 1);
await call(events, `/api/events?id=${ev.id}`, "DELETE");
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
