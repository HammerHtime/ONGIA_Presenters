// ONGIA card receipts need no approval (Andrew 1 Dec 2026: "after I load an invoice that went onto the ONGIA card, I
// don't need that to be approved"). Sent, they are recorded at once on a claim of their own, marked paid on the card:
// on the event's statement of work, filed, nobody asked to approve or pay. The rest of the claim goes for approval.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.MS_TENANT_ID; delete process.env.MS_CLIENT_ID; delete process.env.MS_CLIENT_SECRET;
const F = REPO + "netlify/functions/";
const exp = (await import(F + "expenses.mjs")).default;
const roster = (await import(F + "roster.mjs")).default;
const X = await import(F + "lib/expenses.mjs");
const S = await import(F + "lib/store.mjs");
const { todayIso } = await import(F + "lib/deadlines.mjs");
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const as = (email, name = email) => ({ "x-expense-key": X.issueExpenseSession({ email, name }), "content-type": "application/json" });
const call = async (url, method = "GET", body, headers) => { const r = await exp(new Request("http://localhost" + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })); return { status: r.status, ...(await r.json()) }; };
await roster(new Request("http://localhost/api/roster", { headers: { "x-admin-key": "testkey" } }));
const day = (n) => todayIso(new Date(Date.now() + n * 86400e3));
const PRES = as("president@ongia.ca", "Andrew Hammond"), INIS = as("treasurer@ongia.ca", "Raj Jaswal");

await S.putEvent({ id: "itpx", kind: "rbh", title: "Sample ITP Training", city: "Montreal", dayOne: day(-3), lastDay: day(-2), board: [] });
await S.putSow("itpx", { status: "approved", lines: [{ id: "din", name: "Dinners", type: "cost", estimate: 5000 }, { id: "trav", name: "Transportation", type: "cost", estimate: 1000 }], taxes: [] });
const line = (id, paidTo, amount, sowLineId, card) => ({ id, kind: "noreceipt", paidTo, date: day(-2), amount, category: 8, eventId: "itpx", eventTitle: "Sample ITP Training", sowLineId, sowLineName: sowLineId,
  purpose: "ITP", statement: "On the card statement", shot: { name: "s.png", type: "image/png" }, ...(card ? { card: true } : {}), addedAt: new Date().toISOString() });
const put = async (claimId, l) => { await S.putClaimLine(claimId, l); await S.putClaimFile("shot", claimId, l.id, new Uint8Array([137, 80, 78, 71]), { name: "s.png", type: "image/png" }); };
const owner = { email: "president@ongia.ca", name: "Andrew Hammond", role: "president" };

// All on the card: recorded at once.
await S.putClaim({ id: "andrew-91", owner, status: "draft", createdAt: new Date().toISOString(), history: [] });
await S.markMine(X.whoKey("president@ongia.ca"), "andrew-91");
await put("andrew-91", line("dinner1", "Joe Beef", 2100, "din", true));
await put("andrew-91", line("dinner2", "Bouillon Bilk", 2400, "din", true));
let r = await call("/api/expenses?submit=andrew-91", "POST", undefined, PRES);
ok("all on the ONGIA card: recorded, not sent for approval", r.status === 200 && r.claim.status === "paid" && r.claim.card && r.claim.words === "On the ONGIA card", JSON.stringify(r).slice(0, 300));
ok("it says how much was recorded", r.recorded?.amount === 4500 && r.recorded.lines === 2);
ok("nobody is waiting on it", !(await S.listWaitingIds()).includes("andrew-91"));
ok("its history says so", /no approval needed/.test(r.claim.history.at(-1).what));
const din = () => S.getReceipts("itpx").then((x) => x.items.filter((i) => i.lineId === "din"));
ok("both dinners are on the event's Dinners line at once, paid by the ONGIA card", (await din()).length === 2 && (await din()).every((i) => i.paidBy?.name === "ONGIA card"));

// Mixed: the card dinner recorded on its own; the taxi goes for approval.
await S.putClaim({ id: "andrew-92", owner, status: "draft", createdAt: new Date().toISOString(), history: [] });
await S.markMine(X.whoKey("president@ongia.ca"), "andrew-92");
await put("andrew-92", line("dinner3", "Toqué", 1800, "din", true));
await put("andrew-92", line("taxi1", "Taxi Diamond", 45.2, "trav", false));
r = await call("/api/expenses?submit=andrew-92", "POST", undefined, PRES);
ok("mixed: the claim goes for approval with only the taxi", r.status === 200 && r.claim.status === "submitted" && r.claim.lines.length === 1 && r.claim.lines[0].id === "taxi1" && r.claim.sums.total === 45.2, JSON.stringify(r).slice(0, 300));
ok("…saying the card part was recorded", r.recorded?.amount === 1800);
const mine = (await S.listMineIds(X.whoKey("president@ongia.ca"))).filter((id) => id.startsWith("andrew-92-c"));
const rec = mine.length === 1 ? await S.getClaim(mine[0]) : null;
ok("…the dinner is on a claim of its own, recorded on the card", rec?.status === "paid" && rec.card && rec.paid.card);
const recLines = rec ? await S.listClaimLines(rec.id) : [];
ok("…with its line and its card statement moved across", recLines.length === 1 && recLines[0].id === "dinner3" && !!(await S.getClaimFile("shot", rec.id, "dinner3")));
ok("…and gone from the first claim", !(await S.getClaimLine("andrew-92", "dinner3")) && !(await S.getClaimFile("shot", "andrew-92", "dinner3")));
ok("…on the event already; the taxi isn't until it's approved", (await din()).length === 3 && !(await S.getReceipts("itpx")).items.some((i) => i.lineId === "trav"));
ok("the approvers get the taxi only", (await S.listWaitingIds()).includes("andrew-92") && !(await S.listWaitingIds()).includes(rec?.id));

// A board member can't record anything on the card: the claim goes for approval as it is.
await S.putClaim({ id: "inis-91", owner: { email: "treasurer@ongia.ca", name: "Raj Jaswal", role: "treasurer" }, status: "draft", createdAt: new Date().toISOString(), history: [] });
await S.markMine(X.whoKey("treasurer@ongia.ca"), "inis-91");
await put("inis-91", line("inisdin", "Joe Beef", 300, "din", true));
r = await call("/api/expenses?submit=inis-91", "POST", undefined, INIS);
ok("a board member's claim goes for approval, card or not", r.status === 200 && r.claim.status === "submitted" && !r.recorded, JSON.stringify(r).slice(0, 300));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
