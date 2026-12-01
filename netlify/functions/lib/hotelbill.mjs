import Anthropic from "@anthropic-ai/sdk";
import { anthropicKey } from "./contract.mjs";

/**
 * A hotel's final bill, broken down onto the statement of work (Andrew 1 Dec 2026). The hotel is paid in pieces: a
 * deposit or two months out, then the balance after the event. Each payment is claimed as it is made and lands on the
 * Hotel line. The final bill is the whole of it: rooms, food and beverage, meeting space, gratuities, parking. "I would
 * typically just go to the Excel sheet, type in what the food and beverage cost and what the hotel rooms cost."
 *
 * So a bill is broken down once, by line, before tax ("we tax at the end"): room attrition under the hotel's line, food
 * attrition under food and beverage. The payments it covers (the deposits and the balance, ticked from the event's
 * receipts) come off the lines they were claimed against, and the breakdown goes on instead. Nobody's claim or payout
 * changes: only what the statement of work and the invoice say each line cost.
 *
 * An event can have more than one (the ITP week: a hotel in Montreal and a night in Quebec City). Each is checked on
 * its own: its payments against its total, so a deposit never claimed shows as missing from that hotel's bill.
 */

export const MAX_BILLS = 6;
const money = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? money(n) : null;
};
const str = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
export const billId = () => `hb${Math.random().toString(36).slice(2, 10)}`;

/** What a receipt counts as paid: tax included. */
export const paidOf = (r) => money(r.total ?? r.amount ?? 0);

/**
 * The bills as typed, checked. `lineIds` are the statement of work's lines; `itemIds` the receipts on the event.
 * Returns { problem } or { ok: bills }.
 */
export function cleanBills(body, lineIds, itemIds, had = []) {
  const list = Array.isArray(body?.bills) ? body.bills : null;
  if (!list) return { problem: "Nothing to save." };
  if (list.length > MAX_BILLS) return { problem: `${MAX_BILLS} hotel bills at most on one event.` };
  const lines = new Set(lineIds), items = new Set(itemIds), taken = new Map();
  const out = [];
  for (const b of list) {
    const id = /^hb[a-z0-9]{4,12}$/.test(String(b?.id ?? "")) ? b.id : billId();
    const hotel = str(b?.hotel, 80);
    if (!hotel) return { problem: "Give each hotel bill the hotel's name." };
    const total = num(b?.total);
    if (total === null || total <= 0) return { problem: `${hotel}: type the bill's total, tax included.` };
    const tax = num(b?.tax) ?? 0;
    if (tax < 0 || tax >= total) return { problem: `${hotel}: the tax has to be less than the total.` };
    const split = [];
    for (const s of Array.isArray(b?.split) ? b.split : []) {
      const amount = num(s?.amount);
      if (amount === null || amount === 0) continue;
      if (!lines.has(s?.lineId)) return { problem: `${hotel}: one of the amounts is on a line that's no longer on the statement of work.` };
      const same = split.find((x) => x.lineId === s.lineId);
      if (same) same.amount = money(same.amount + amount); else split.push({ lineId: s.lineId, amount });
    }
    const before = money(split.reduce((n, s) => n + s.amount, 0));
    if (split.length && Math.abs(before + tax - total) > 0.02) {
      return { problem: `${hotel}: the lines come to ${dollars(before)} and the tax ${dollars(tax)}, which is ${dollars(before + tax)}, not the bill's ${dollars(total)}.` };
    }
    const payments = [...new Set((Array.isArray(b?.payments) ? b.payments : []).filter((p) => items.has(p)))];
    for (const p of payments) {
      if (taken.has(p)) return { problem: `One payment is ticked on both ${taken.get(p)} and ${hotel}. A payment belongs to one bill.` };
      taken.set(p, hotel);
    }
    const old = had.find((x) => x.id === id);
    out.push({ id, hotel, total, tax, split, payments, ...(old?.file ? { file: old.file } : {}), ...(old?.filed ? { filed: old.filed } : {}) });
  }
  return { ok: out };
}

export const dollars = (n) => `$${money(n).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * The receipts as the statement of work counts them: a bill's payments come off their lines and its breakdown goes
 * on. A bill not broken down yet changes nothing. Returns a new list; what is stored is never touched.
 */
export function applyBills(items, bills) {
  const used = (bills ?? []).filter((b) => b.split?.length);
  if (!used.length) return items ?? [];
  const off = new Set(used.flatMap((b) => b.payments ?? []));
  const kept = (items ?? []).filter((r) => !off.has(r.id));
  const added = used.flatMap((b) => b.split.map((s) => ({ id: `${b.id}-${s.lineId}`, lineId: s.lineId, amount: s.amount, vendor: b.hotel, hotelBill: b.id })));
  return [...kept, ...added];
}

/** How a bill stands against what has been claimed: { paid, missing, over }. */
export function billCheck(bill, items) {
  const byId = new Map((items ?? []).map((r) => [r.id, r]));
  const paid = money((bill.payments ?? []).reduce((n, p) => n + (byId.has(p) ? paidOf(byId.get(p)) : 0), 0));
  const gap = money(bill.total - paid);
  return { paid, missing: gap > 0.02 ? gap : 0, over: gap < -0.02 ? -gap : 0, split: money((bill.split ?? []).reduce((n, s) => n + s.amount, 0)) };
}

/**
 * Which receipts on the event are likely payments on this hotel's bill: from the same hotel, and together coming to the
 * bill's total (the deposits plus the balance). A guest's own room, paid at checkout, is from the same hotel but is not
 * part of the bill, so a set that adds up is looked for first; failing that, only a receipt for exactly the balance.
 */
export function guessPayments(bill, items, taken = new Set(), { balance = null } = {}) {
  const word = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !["hotel", "hotels", "the", "inn", "resort", "and", "marriott", "suites"].includes(w));
  const mine = new Set(word(bill.hotel));
  const from = (items ?? []).filter((r) => !taken.has(r.id) && !r.hotelBill && (word(r.vendor).some((w) => mine.has(w)) || (mine.size === 0 && /hotel/i.test(r.vendor))));
  const want = Math.round(bill.total * 100);
  const cents = from.map((r) => Math.round(paidOf(r) * 100));
  if (from.length <= 18) {
    for (let mask = 1; mask < 1 << from.length; mask++) {
      let s = 0;
      for (let i = 0; i < from.length; i++) if (mask & (1 << i)) s += cents[i];
      if (Math.abs(s - want) <= 2) return from.filter((_, i) => mask & (1 << i)).map((r) => r.id);
    }
  }
  const bal = num(balance);
  return bal ? from.filter((r) => Math.abs(paidOf(r) - bal) <= 0.02).map((r) => r.id) : [];
}

/* ---------- Reading the bill ---------- */

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    isHotelBill: { type: "boolean" },
    hotel: { type: ["string", "null"] },
    total: { type: ["number", "null"] },
    tax: { type: ["number", "null"] },
    deposits: { type: ["number", "null"] },
    balance: { type: ["number", "null"] },
    split: { type: "array", items: { type: "object", additionalProperties: false, properties: { line: { type: "string" }, amount: { type: "number" }, what: { type: "string" } }, required: ["line", "amount", "what"] } },
    notes: { type: ["string", "null"] },
  },
  required: ["isHotelBill", "hotel", "total", "tax", "deposits", "balance", "split", "notes"],
};

const SYSTEM = `You read a hotel's final bill for an event (the group's master bill, often with the room list and banquet checks attached) and break it down onto the event's budget lines, the way the event's organiser would type it into a spreadsheet.
Return:
- hotel: the hotel's name, short (e.g. "Delta Victoria").
- total: the whole bill, tax included, BEFORE any deposits are taken off (the subtotal of all charges).
- tax: all sales tax on the bill together (GST, HST, PST, QST, liquor tax). Not the destination marketing fee, municipal or accommodation tax, gratuity or service/admin fees: those are costs.
- deposits: the advance deposits taken off, as a positive number, or null. balance: what was left to pay, or null.
- split: the bill's charges before tax, each on one of the lines you are given, copied exactly. Rules:
  rooms, room nights, destination marketing fees, municipal or accommodation tax and ROOM attrition go on the hotel or rooms line;
  banquets, food, beverage, bartender and labour fees, admin and facility fees on food, and FOOD AND BEVERAGE attrition go on the food and beverage line;
  meeting space or room rental on a meeting space line if there is one, otherwise the hotel line;
  gratuities on a gratuities line if there is one, otherwise with food and beverage;
  audio-visual on an A/V line if there is one; parking and other incidentals on an incidentals line if there is one, otherwise the hotel line;
  anything else on the closest line. One entry per line, amounts to the cent, and "what" a few words on what is in it.
  The split plus the tax must come to the total exactly.
- notes: one short sentence if anything is odd or you were unsure, otherwise null.
isHotelBill is true for any bill from a hotel, resort or venue for an event or a group: a master bill, folio, event invoice, banquet check or final statement, whatever it is titled. Set it false only for something that isn't a bill at all (a contract, a menu, a letter on its own), and then leave the rest null or empty.`;

/** Read a hotel bill. `client` is only passed by tests. Returns { hotel, total, tax, deposits, balance, split:[{lineId, amount, what}], notes }. */
export async function readHotelBill(bytes, type, lines, { client = null } = {}) {
  const api = client ?? new Anthropic({ apiKey: anthropicKey() });
  const data = Buffer.from(bytes).toString("base64");
  const file = type === "application/pdf"
    ? { type: "document", source: { type: "base64", media_type: type, data } }
    : { type: "image", source: { type: "base64", media_type: type, data } };
  const message = await api.beta.messages.create({
    model: "claude-sonnet-5-5",
    max_tokens: 2000,
    output_config: { format: { type: "json_schema", schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: "user", content: [file, { type: "text", text: `The event's budget lines are: ${lines.map((l) => l.name).join("; ")}. Break this bill down.` }] }],
  });
  if (message.stop_reason === "refusal") throw new Error("Claude declined to read this one.");
  const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error("Claude's answer could not be read."); }
  return { ...tidyRead(raw, lines), raw: text.slice(0, 4000) };
}

/** What Claude said, tidied: lines matched by name, amounts to the cent, and a note if it doesn't add up. */
export function tidyRead(raw, lines) {
  // Only a "no" with nothing read off it is a no: a bill Claude found figures on is worked with either way.
  if (raw?.isHotelBill === false && num(raw?.total) === null && !(raw?.split ?? []).length) return { isHotelBill: false, split: [], notes: "That doesn't look like a hotel bill." };
  const byName = new Map(lines.map((l) => [l.name.toLowerCase(), l.id]));
  const split = [];
  for (const s of raw?.split ?? []) {
    const lineId = byName.get(String(s.line ?? "").toLowerCase());
    const amount = num(s.amount);
    if (!lineId || amount === null) continue;
    const same = split.find((x) => x.lineId === lineId);
    if (same) { same.amount = money(same.amount + amount); same.what = `${same.what}; ${str(s.what, 120)}`; }
    else split.push({ lineId, amount, what: str(s.what, 160) });
  }
  const total = num(raw?.total), tax = num(raw?.tax);
  const before = money(split.reduce((n, s) => n + s.amount, 0));
  const adds = total !== null && Math.abs(before + (tax ?? 0) - total) <= 0.02;
  const notes = [str(raw?.notes, 240), total !== null && !adds ? `The lines and tax come to ${dollars(before + (tax ?? 0))}, not ${dollars(total)}: check them against the bill.` : ""].filter(Boolean).join(" ");
  return { isHotelBill: true, hotel: str(raw?.hotel, 80), total, tax, deposits: num(raw?.deposits), balance: num(raw?.balance), split, notes, adds };
}
