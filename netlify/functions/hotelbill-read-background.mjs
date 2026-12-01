import { requireInternal } from "./lib/http.mjs";
import { getEvent, getSow, getReceipts, getReceiptFile, putMeta } from "./lib/store.mjs";
import { readHotelBill, guessPayments } from "./lib/hotelbill.mjs";
import { whyItFailed } from "./lib/receipts.mjs";

/**
 * Background reader for a hotel's final bill (started by /api/sow?hotelfile=…). A ten-page scanned bill takes Claude
 * longer than a request may stay open. What it read, and the payments on the event that look like this bill's, land in
 * hotelbillread:<event>:<bill>; nothing is saved to the statement of work until the President checks it and saves.
 */
export default async (req) => {
  if (requireInternal(req)) return new Response("Not authorized.", { status: 401 });
  const params = new URL(req.url).searchParams;
  const eventId = params.get("event"), id = params.get("id");
  if (!eventId || !/^hb[a-z0-9]{4,12}$/.test(id ?? "")) return new Response("Bad request.", { status: 400 });
  const [event, sow, file, rec] = await Promise.all([getEvent(eventId), getSow(eventId), getReceiptFile(eventId, id), getReceipts(eventId)]);
  const key = `hotelbillread:${eventId}:${id}`;
  if (!event || !sow || !file) return new Response("Nothing to read.", { status: 404 });
  try {
    const found = await readHotelBill(file.bytes, file.type, sow.lines ?? []);
    const taken = new Set((rec.hotelBills ?? []).filter((b) => b.id !== id).flatMap((b) => b.payments ?? []));
    const payments = found.total ? guessPayments({ hotel: found.hotel, total: found.total }, rec.items ?? [], taken, { balance: found.balance }) : [];
    await putMeta(key, { state: "done", at: new Date().toISOString(), found: { ...found, payments } });
  } catch (e) {
    console.error("hotel bill read failed", eventId, id, e?.status ?? "", e?.message);
    await putMeta(key, { state: "failed", at: new Date().toISOString(), why: whyItFailed(e).replace("Fill the boxes in by hand", "Type the breakdown in") });
  }
  return new Response(null, { status: 202 });
};
