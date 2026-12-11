import { json, fail, requireAdmin, adminWho, fileName, text } from "./lib/http.mjs";
import { mayCost } from "./lib/auth.mjs";
import { token } from "./lib/ids.mjs";
import { getEvent, getRoster, getReceipts, putReceipts, putReceiptFile, getReceiptFile, deleteReceiptFile, getReceiptRead, putReceiptRead, deleteReceiptRead, getClaimLine, putClaimLine } from "./lib/store.mjs";
import { MAX_BYTES, TYPES, OTHER, cleanConfirm, receiptSums, isDuplicate, payerChoices, paidByPerson, receiptLines } from "./lib/receipts.mjs";
import { STATUSES } from "./lib/sow.mjs";
import { anthropicKey } from "./lib/contract.mjs";
import { fileEventDocument, removeEventDocument, RECEIPTS_FOLDER } from "./lib/graph.mjs";

/**
 * Receipts for any event (RBH from 29 Oct 2026; ONGIA's own events too from 30 Oct 2026, where Andrew: "every single
 * line item is not going to have a receipt attached, but at least people could upload it ... the receipts aren't
 * mandatory"). On an RBH event they go under the statement of work's lines and count toward its invoice; on one of
 * ONGIA's own events they go under the budget's lines, or none, and nothing asks for one that isn't there. Who: the president and the VP on every event, and the board members attached to
 * the event on that event (the lead included). Everyone else is refused. Board members see their event's
 * receipts and the names of the SOW's lines, never the SOW's amounts: only the president and the VP see those.
 *
 *   GET    /api/receipts?event=…                    receipts, pending uploads (with what Claude read), and the lines to pick from
 *   GET    /api/receipts?event=…&file=<id>          the photo or PDF
 *   POST   /api/receipts?event=…                    upload (body = the file); starts the reading, answers with the pending one
 *   POST   /api/receipts?event=…&again=<id>         read a pending one again
 *   POST   /api/receipts?event=…&confirm=<id>       keep it: { lineId, otherNote, vendor, date, amount, tax, total, currency, force }
 *   PUT    /api/receipts?event=…&item=<id>          change a kept one
 *   DELETE /api/receipts?event=…&item=<id> | &draft=<id>
 *   POST   /api/receipts?event=…&move=<id>          to another event: { to }; its file goes with it, filed there
 *   POST   /api/receipts?event=…&refile=<id>        put a kept one in the SharePoint "Receipts" folder again
 *
 * Claude only ever fills in the boxes; nothing counts toward the invoice until a person has confirmed it.
 */
const STALE_MS = 5 * 60 * 1000;

/** What the file really is, from its first bytes, whatever the browser called it. */
export function sniff(b) {
  const s = (from, to) => String.fromCharCode(...b.slice(from, to));
  if (s(0, 5) === "%PDF-") return "application/pdf";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && s(1, 4) === "PNG") return "image/png";
  if (s(0, 4) === "GIF8") return "image/gif";
  if (s(0, 4) === "RIFF" && s(8, 12) === "WEBP") return "image/webp";
  return null;
}

const mine = (r, who) => who.key === true || (r.addedBy?.email && r.addedBy.email === String(who.email ?? "").toLowerCase());
const publicItem = (r) => { const { ...x } = r; return x; };

export default async (req) => {
  const denied = requireAdmin(req);
  if (denied) return fail(denied, 401);
  const who = adminWho(req);
  const url = new URL(req.url);
  const id = url.searchParams.get("event");
  const event = id && (await getEvent(id));
  if (!event) return fail("No such event.", 404);
  const email = String(who.email ?? "").toLowerCase();
  const costs = mayCost(who);
  const onBoard = !!email && (event.board ?? []).some((m) => String(m.email ?? "").toLowerCase() === email);
  if (!costs && !onBoard) return fail("An event's receipts are for the board members on that event, the president and the VP of operations.", 403);
  const q = (k) => url.searchParams.get(k);
  const who2 = { name: who.name || who.email || "", email };
  const L = await receiptLines(event, { costs });
  const sow = L.sow, optional = L.from === "budget";
  const lineIds = L.lines.map((l) => l.id), nameOf = (lid) => (lid === OTHER ? (optional ? "" : "Other") : L.lines.find((l) => l.id === lid)?.name);
  const closed = !costs && !!sow && STATUSES.indexOf(sow.status) >= STATUSES.indexOf("invoiced");

  if (req.method === "GET" && q("file")) {
    const f = await getReceiptFile(id, q("file"));
    if (!f) return fail("That file is not on record.", 404);
    return new Response(f.bytes, { headers: { "content-type": f.type, "content-disposition": `inline; filename="${f.name.replace(/[^\w.\- ]+/g, "_")}"`, "cache-control": "no-store" } });
  }
  if (req.method === "GET") return json(await view(id, L, costs, who, event));

  if (req.method === "POST" && q("again")) {
    const rec = await getReceipts(id);
    const d = rec.drafts.find((x) => x.id === q("again"));
    if (!d) return fail("That upload is no longer pending.", 404);
    return start(req, id, d, url.origin, L, costs, who, event);
  }

  if (req.method === "POST" && q("confirm")) {
    const rec = await getReceipts(id);
    const d = rec.drafts.find((x) => x.id === q("confirm"));
    if (!d) return fail("That upload is no longer pending. Reload and look again.", 404);
    if (closed) return fail("The invoice has gone out, so only the president or the VP can add receipts now.", 403);
    const body = await req.json().catch(() => null);
    const ok = cleanConfirm(body, lineIds, payerChoices(event, await getRoster(), rec.items), { optional });
    if (ok.problem) return fail(ok.problem);
    const c = ok.ok;
    if (!body.force && isDuplicate(rec.items, c)) return fail("This looks like a receipt already on this event: same vendor, date and total. If it really is another one, confirm it again.", 409);
    const read = await getReceiptRead(id, d.id);
    const item = { id: d.id, ...c, name: d.name, type: d.type, size: d.size, addedBy: d.by, addedAt: d.at, confirmedAt: new Date().toISOString(), confirmedBy: who2, readBy: read?.state === "done" ? "claude" : "hand" };
    await filed(event, item, nameOf(c.lineId));
    rec.items.push(item);
    rec.drafts = rec.drafts.filter((x) => x.id !== d.id);
    await putReceipts(id, rec);
    await deleteReceiptRead(id, d.id);
    return json(await view(id, L, costs, who, event), 201);
  }

  /*
   * A receipt put on the wrong event (Andrew 11 Dec 2026: a Hotel PUR bill from October on the February 2027 ITP
   * event, when it belongs to September 2026's). It moves with its file to the other event, onto the line of the same
   * name there (else Other), and is filed in that event's Receipts folder. Every event, not one.
   */
  if (req.method === "POST" && q("move")) {
    const rec = await getReceipts(id);
    const item = rec.items.find((x) => x.id === q("move"));
    if (!item) return fail("No such receipt.", 404);
    const body = await req.json().catch(() => ({}));
    const toId = text(body.to, 120);
    const to = toId && toId !== id ? await getEvent(toId) : null;
    if (!to) return fail("Pick the event it belongs to.");
    const onTo = (to.board ?? []).some((m) => String(m.email ?? "").toLowerCase() === email);
    if (!costs && (!mine(item, who2) || closed || !onTo)) return fail("The president or the VP can move a receipt to another event, or you can move your own to another event you're on.", 403);
    if (item.source?.claim) return fail("This one came from an expense claim. Change its event on the claim, in the expense app, and it moves with it.", 409);
    if ((rec.hotelBills ?? []).some((b) => (b.payments ?? []).includes(item.id))) return fail("This one is ticked as a payment on a hotel bill here. Untick it on the bill first, then move it.", 409);
    const L2 = await receiptLines(to, { costs });
    const was = String(nameOf(item.lineId) ?? "").trim().toLowerCase();
    const same = L2.lines.find((l) => String(l.name ?? "").trim().toLowerCase() === was);
    const lineId = same ? same.id : OTHER;
    const f = await getReceiptFile(id, item.id);
    if (f) await putReceiptFile(toId, item.id, f.bytes, { name: f.name, type: f.type, size: f.size ?? item.size });
    const moved = { ...item, lineId, otherNote: same ? item.otherNote ?? "" : item.otherNote || nameOf(item.lineId) || "", movedFrom: { event: id, title: event.title, at: new Date().toISOString(), by: who2 } };
    delete moved.filed; delete moved.filedProblem;
    const rec2 = await getReceipts(toId);
    if (rec2.items.some((x) => x.id === item.id)) return fail("That receipt is already on the other event.", 409);
    await filed(to, moved, same ? same.name : "Other");
    rec2.items.push(moved);
    await putReceipts(toId, rec2);
    rec.items = rec.items.filter((x) => x.id !== item.id);
    await putReceipts(id, rec);
    if (f) await deleteReceiptFile(id, item.id);
    // The old event's SharePoint copy comes out once the new one is filed, so the receipt is only ever in the folder of
    // the event it belongs to. Its name there is the one it was filed under (or the end of its link, for older ones).
    let spNote = "";
    if (item.filed) {
      const oldName = item.filed.name || decodeURIComponent(String(item.filed.url ?? "").split("/").pop() ?? "");
      if (!moved.filed) spNote = ` It couldn't be filed in ${to.title}'s SharePoint folder (${moved.filedProblem ?? "not filed"}), so the copy in this event's folder was left; use Try again on it there.`;
      else {
        const gone = await removeEventDocument({ event, folder: RECEIPTS_FOLDER, name: oldName }).catch((e) => ({ error: e.message }));
        spNote = gone.removed || gone.gone ? ` In SharePoint it's now in ${to.title}'s Receipts folder, and out of this event's.` : ` It's filed in ${to.title}'s Receipts folder, but the copy in this event's folder couldn't be removed (${gone.error ?? gone.reason}); delete it there.`;
      }
    }
    const out = await view(id, L, costs, who, event);
    return json({ ...out, note: `Moved to ${to.title}${same ? `, under ${same.name}` : ", under Other"}.${spNote}` });
  }

  if (req.method === "POST" && q("refile")) {
    const rec = await getReceipts(id);
    const item = rec.items.find((x) => x.id === q("refile"));
    if (!item) return fail("No such receipt.", 404);
    await filed(event, item, nameOf(item.lineId));
    await putReceipts(id, rec);
    return json(await view(id, L, costs, who, event));
  }

  if (req.method === "POST") {
    const buffer = await req.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (!bytes.length) return fail("That file was empty.");
    if (bytes.length > MAX_BYTES) return fail("That file is over 5 MB. Take the photo again at a lower size, or save a smaller PDF.", 413);
    const type = sniff(bytes);
    if (!type || !TYPES[type]) return fail("That kind of file can't be read. Use a photo (JPEG or PNG) or a PDF.", 415);
    if (closed) return fail("The invoice has gone out, so only the president or the VP can add receipts now.", 403);
    const rec = await getReceipts(id);
    if (rec.drafts.length >= 30) return fail("There are 30 uploads waiting to be confirmed. Confirm or discard some first.");
    const draft = { id: token(12).replace(/[^a-z0-9]/gi, "").toLowerCase(), name: fileName(req.headers.get("x-file-name"), `receipt.${TYPES[type]}`), type, size: bytes.length, by: who2, at: new Date().toISOString() };
    await putReceiptFile(id, draft.id, buffer, { name: draft.name, type, size: bytes.length });
    rec.drafts.push(draft);
    await putReceipts(id, rec);
    return start(req, id, draft, url.origin, L, costs, who, event);
  }

  if (req.method === "PUT" && q("item")) {
    const rec = await getReceipts(id);
    const item = rec.items.find((x) => x.id === q("item"));
    if (!item) return fail("No such receipt.", 404);
    if (!costs && (!mine(item, who2) || closed)) return fail("You can change the receipts you added, until the invoice goes out. The president or the VP can change any.", 403);
    const body = await req.json().catch(() => null);
    const ok = cleanConfirm(body, lineIds, payerChoices(event, await getRoster(), rec.items), { optional });
    if (ok.problem) return fail(ok.problem);
    // One that came from an expense claim moves with the claim's line, so the two never disagree (lib/sowexpense.mjs).
    if (item.source?.claim && ok.ok.lineId !== item.lineId) {
      if (ok.ok.lineId === OTHER) return fail("This one came from an expense claim, so it stays under a line of the statement of work. Pick the line it belongs to.");
      const line = await getClaimLine(item.source.claim, item.source.line);
      if (line) await putClaimLine(item.source.claim, { ...line, sowLineId: ok.ok.lineId, sowLineName: nameOf(ok.ok.lineId) ?? "", sowSuggested: false, sowMovedBy: who2, sowMovedAt: new Date().toISOString() });
    }
    Object.assign(item, ok.ok, { editedAt: new Date().toISOString(), editedBy: who2 });
    await putReceipts(id, rec);
    return json(await view(id, L, costs, who, event));
  }

  if (req.method === "DELETE") {
    const rec = await getReceipts(id);
    if (q("draft")) {
      if (!rec.drafts.some((x) => x.id === q("draft"))) return fail("That upload is no longer pending.", 404);
      rec.drafts = rec.drafts.filter((x) => x.id !== q("draft"));
      await Promise.all([putReceipts(id, rec), deleteReceiptFile(id, q("draft")), deleteReceiptRead(id, q("draft"))]);
      return json(await view(id, L, costs, who, event));
    }
    const item = rec.items.find((x) => x.id === q("item"));
    if (!item) return fail("No such receipt.", 404);
    if (!costs && (!mine(item, who2) || closed)) return fail("You can remove the receipts you added, until the invoice goes out. The president or the VP can remove any.", 403);
    // Taken off here, it stays off: the claim's line no longer names a line of this statement of work.
    if (item.source?.claim && !item.source.linked) {
      const line = await getClaimLine(item.source.claim, item.source.line);
      if (line) await putClaimLine(item.source.claim, { ...line, sowLineId: "", sowLineName: "", sowRemovedBy: who2 });
    }
    rec.items = rec.items.filter((x) => x.id !== item.id);
    await Promise.all([putReceipts(id, rec), deleteReceiptFile(id, item.id)]);
    // The copy on SharePoint is left where it is: the desk can't safely delete from the shared library.
    const out = await view(id, L, costs, who, event);
    return json(item.filed ? { ...out, note: "Removed from the invoice. The copy already in the SharePoint Receipts folder is still there; delete it there if it shouldn't be." } : out);
  }
  return fail("Method not allowed.", 405);
};

/** Put the file in the SharePoint "Receipts" folder, named so the folder sorts by date. A failure is kept on the receipt, not thrown. */
async function filed(event, item, lineName) {
  const f = await getReceiptFile(event.id, item.id);
  if (!f) { item.filedProblem = "The file is missing."; return; }
  const safe = (s) => String(s).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  const name = `${item.date} ${safe(item.vendor)} ${safe(lineName ?? "")} $${item.amount.toFixed(2)}.${TYPES[f.type] ?? "bin"}`.replace(/\s+/g, " ");
  try {
    const out = await fileEventDocument({ event, folder: RECEIPTS_FOLDER, name, bytes: f.bytes, contentType: f.type });
    if (out.skipped) { item.filed = null; item.filedProblem = out.reason; return; }
    item.filed = { at: out.filedAt, url: out.url, folderUrl: out.folderUrl, name: out.name };
    delete item.filedProblem;
  } catch (e) { item.filed = null; item.filedProblem = e.message; }
}

async function start(req, eventId, draft, origin, L, costs, who, event) {
  if (!anthropicKey()) {
    await putReceiptRead(eventId, draft.id, { state: "failed", at: new Date().toISOString(), why: "The desk has no Anthropic API key, so Claude cannot read this. Fill the boxes in by hand." });
  } else {
    await putReceiptRead(eventId, draft.id, { state: "reading", startedAt: new Date().toISOString() });
    try {
      const r = await fetch(`${origin}/api/receipt-read-background?event=${encodeURIComponent(eventId)}&id=${encodeURIComponent(draft.id)}`, { method: "POST", headers: { "x-admin-key": process.env.ADMIN_KEY ?? "" } });
      if (r.status >= 400) throw new Error(`the reader answered ${r.status}`);
    } catch (e) {
      await putReceiptRead(eventId, draft.id, { state: "failed", at: new Date().toISOString(), why: `Could not start the reader (${e.message}). Fill the boxes in by hand, or press Read it again.` });
    }
  }
  return json({ ...(await view(eventId, L, costs, who, event)), started: draft.id }, 202);
}

async function view(eventId, L, costs, who, event) {
  const sow = L.sow;
  const rec = await getReceipts(eventId);
  const email = String(who.email ?? "").toLowerCase();
  const drafts = [];
  for (const d of rec.drafts) {
    let r = await getReceiptRead(eventId, d.id);
    if (r?.state === "reading" && Date.now() - Date.parse(r.startedAt) > STALE_MS) r = { state: "failed", why: "Reading took too long. Press Read it again, or fill the boxes in by hand." };
    drafts.push({ ...d, read: r ?? { state: "failed", why: "Not read yet. Press Read it again, or fill the boxes in by hand." } });
  }
  const items = [...rec.items].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || (b.confirmedAt ?? "").localeCompare(a.confirmedAt ?? ""));
  const closed = !costs && !!sow && STATUSES.indexOf(sow.status) >= STATUSES.indexOf("invoiced");
  return {
    allowed: true, canCost: costs, closed, hasSow: !!sow,
    // "sow": an RBH event, receipts required and counted toward the invoice. "budget": one of ONGIA's own, all optional.
    linesFrom: L.from, optional: L.from === "budget",
    // Names only: what each line is budgeted at is the president's and the VP's to see.
    lines: L.lines,
    items: items.map((r) => ({ ...publicItem(r), mine: costs || r.addedBy?.email === email })),
    drafts,
    sums: costs ? receiptSums(rec.items) : null,
    // The board members a receipt can be attached to, and (for the president and the VP) what each has paid.
    payers: payerChoices(event, await getRoster(), rec.items),
    byPayer: costs ? paidByPerson(rec.items) : null,
    total: Math.round(rec.items.reduce((n, r) => n + r.amount, 0) * 100) / 100,
  };
}
