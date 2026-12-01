// Paid on the ONGIA card (Andrew 1 Dec 2026): "I pay for the dinner, $2,100. I put it on the ONGIA credit card … that
// amount is really not being paid out to me … Still a line item I need to add because it needs to go against the SOW …
// But I don't need it to add to my total payout." It stays on the claim and goes through approval; the Treasurer, when
// there is one, sees it on the claim marked as not being paid out.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
delete process.env.MS_TENANT_ID; delete process.env.MS_CLIENT_ID; delete process.env.MS_CLIENT_SECRET;
const F = REPO + "netlify/functions/";
const store = await import(F + "lib/store.mjs");
const { putEvent, putSow, getSow, getReceipts, putClaim, putClaimLine } = store;
const { cleanLine, viewLine, claimSums, withCardRow, paidOnCard, eventChoices, sowLinesFor, hstOf, mayUseCard } = await import(F + "lib/expenses.mjs");
const { syncClaimToSow } = await import(F + "lib/sowexpense.mjs");
const { needsApprovalMail } = await import(F + "lib/expensemail.mjs");
const { claimPdf } = await import(F + "lib/expensepdf.mjs");
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };

const event = { id: "itp", kind: "rbh", title: "RBH ITP Training", city: "Montreal, QC", dayOne: "2026-11-23", lastDay: "2026-11-27", board: [] };
await putEvent(event);
await putSow("itp", { status: "approved", lines: [{ id: "din", name: "Dinners", type: "cost", estimate: 5000 }, { id: "trav", name: "Transportation", type: "cost", estimate: 2000 }], taxes: [] });
const events = [{ ...eventChoices([event], "2026-11-04")[0], sowLines: sowLinesFor(event, await getSow("itp")) }];

const dinner = cleanLine("receipt", { paidTo: "Joe Beef", date: "2026-11-24", amount: 2100, category: 8, eventId: "itp", sowLineId: "din", purpose: "Group dinner", card: true }, { events });
ok("a line can be marked ONGIA card", dinner.card === true && paidOnCard({ kind: "receipt", ...dinner }));
ok("it still needs its line of the statement of work, like any other", viewLine({ kind: "receipt", file: true, ...cleanLine("receipt", { paidTo: "X", date: "2026-11-24", amount: 5, category: 8, eventId: "itp", sowLineId: "", card: true }, { events }) }).problems.includes("which line of the event's statement of work"));
ok("kept when the form doesn't send it", cleanLine("receipt", { paidTo: "Joe Beef", amount: 2100 }, { events, had: { card: true } }).card === true);
ok("a refund is never on the card", cleanLine("receipt", { paidTo: "Air Canada", amount: 400, refund: true, card: true }, { events }).card === false);
ok("mileage is never on the card", cleanLine("mileage", { km: 100, from: "A", to: "B", card: true }, { events }).card === false);
const taxi = cleanLine("receipt", { paidTo: "Taxi", date: "2026-11-24", amount: 45.2, category: 8, eventId: "itp", sowLineId: "trav" }, { events });
const lines = [{ id: "l1", kind: "receipt", file: true, ...dinner }, { id: "l2", kind: "receipt", file: true, ...taxi },
  { id: "l3", kind: "receipt", file: true, ...cleanLine("receipt", { paidTo: "Bouillon Bilk", date: "2026-11-25", amount: 2400, category: 8, eventId: "itp", sowLineId: "din", card: true }, { events }) }];

const s = claimSums(lines);
ok("the total is what's paid back: the taxi, not the two dinners on the card", s.total === 45.2 && s.all === 4545.2 && s.card === 4500 && s.cards === 2, JSON.stringify(s));

const form = withCardRow(lines);
ok("the claim form lists the dinners, marked, and takes the card's total off at the end", form.length === 4 && form[0].paidTo === "Joe Beef (ONGIA card)" && form.at(-1).adjust && form.at(-1).amount === -4500);
ok("the form's own sum is what's paid back", Math.round(form.reduce((n, l) => n + l.amount, 0) * 100) / 100 === 45.2);
ok("the taking-off row carries no HST", hstOf(form.at(-1)) === 0);
ok("a claim with nothing on the card is unchanged", withCardRow([lines[1]]).length === 1);

const claim = { id: "cc1card", status: "submitted", month: "November 2026", owner: { email: "president@ongia.ca", name: "Andrew Hammond" }, total: s.total, sentAt: "2026-11-26T00:00:00Z" };
const mail = needsApprovalMail({ claim, lines: lines.map((l) => viewLine(l)), waitingOn: ["VP Stephen Hammond"] });
const html = mail.html ?? JSON.stringify(mail);
ok("the approval email lists the card dinners, takes them off, and the total is what's paid back",
  /ONGIA card: Joe Beef/.test(html) && /Less: on the ONGIA card[\s\S]*[-−]\$4,500\.00/.test(html) && /Paid back[\s\S]*\$45\.20/.test(html), html.slice(0, 400));

const pdf = await claimPdf({ claim, lines: withCardRow(lines), signers: [] });
ok("the claim PDF builds with the row", pdf.length > 1000);

// Approved: every line goes on the event, the card ones paid by the ONGIA card.
await putClaim({ ...claim, status: "approved" });
for (const l of lines) await putClaimLine("cc1card", l);
await syncClaimToSow({ ...claim, status: "approved" }, await store.listClaimLines("cc1card"));
const items = (await getReceipts("itp")).items;
ok("approved: the dinners are on the event's Dinners line, before tax, paid by the ONGIA card",
  items.filter((i) => i.lineId === "din").length === 2 && items.filter((i) => i.lineId === "din").every((i) => i.paidBy?.name === "ONGIA card") && items.find((i) => i.lineId === "din").total === 2100, JSON.stringify(items));
ok("the taxi is paid by the person", items.find((i) => i.lineId === "trav").paidBy?.email === "president@ongia.ca");

// Only the president and the VP carry the card.
ok("the president and the VP may use the ONGIA card", mayUseCard({ owner: { email: "president@ongia.ca" } }) && mayUseCard({ owner: { email: "vp_operations@ongia.ca" } }));
ok("a board member may not", !mayUseCard({ owner: { email: "treasurer@ongia.ca" } }) && !mayUseCard({ owner: { email: "j.johal@ongia.ca" } }));
ok("nor a claim for a presenter", !mayUseCard({ owner: { email: "president@ongia.ca" }, payee: { name: "P", email: "p@x.ca" } }));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
