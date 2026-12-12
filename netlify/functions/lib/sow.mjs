/**
 * Costing for an RBH event: the statement of work (SOW) and the final invoice.
 *
 * Laid out the way ONGIA's own SOW sheet is (Andrew, 19 Oct 2026):
 *   header lines, each with a total, and an optional free-text description under it;
 *   SUBTOTAL, then ONGIA SERVICE FEE (always 20% of the subtotal), DEPOSIT PAID,
 *   NEW SUBTOTAL, the tax lines for where the event is held, and TOTAL BALANCE DUE.
 *
 * The same lines carry both numbers: `estimate` is the SOW, `actual` the invoice. A line is
 * either a FIXED FEE (the actual is the estimate unless changed) or AT COST (the actual is
 * what the receipts add up to). `actual` is only ever a hand-typed override; blank means "work it out".
 */

export const SERVICE_FEE_RATE = 0.2;
export const STATUSES = ["draft", "submitted", "approved", "invoiced", "paid"];

/** The lines ONGIA's ITP sheet starts with. */
export const STANDARD_LINES = [
  { name: "Hotel", type: "fixed" },
  { name: "AV", type: "cost" },
  { name: "Dinners", type: "cost" },
  { name: "Transportation", type: "cost" },
  { name: "Via Rail Train Tickets", type: "cost" },
  { name: "On Site Management", type: "fixed" },
  { name: "Presenter Support / Creative Development", type: "fixed" },
  { name: "Pre/Post Event Management", type: "fixed" },
];

/**
 * Other starting points for a statement of work. The Canadian Forum Against Organized Crime (CFAOC) runs one-day
 * forums with their own, longer list of lines (Andrew's sheet "ONGIA RBH 1 Day Training", Victoria tab, 20 Oct 2026).
 * The generic forum template has no rebranding/signage line; the Victoria preset is that sheet as it stands,
 * with its amounts, its notes under each line and the rebranding/signage line, for the December 2026 forum.
 */
const L = (name, type, estimate = 0, description = "") => ({ name, type, estimate, description });
const FORUM_LINES = (withRebrand) => [
  L("Hotel", "cost"), L("Meeting Space", "cost"), L("Hotel F&B", "cost"), L("A/V — Main Conference", "cost"),
  L("On Site Management", "fixed"), L("Pre-Event & Post Management", "fixed"), L("Presenter Support / Creative Development", "fixed"),
  ...(withRebrand ? [L("Rebranding / Signage", "fixed")] : []),
  L("Incidentals", "cost"), L("Gratuities", "cost"),
];
export const TEMPLATES = {
  cfaoc: {
    title: "CFAOC one-day forum",
    blurb: "The forum's lines: hotel, meeting space, hotel F&B, A/V, on-site and pre/post management, presenter support, incidentals, gratuities. Amounts empty.",
    lines: FORUM_LINES(false), note: "",
  },
  "cfaoc-victoria": {
    title: "Victoria forum, December 2026",
    blurb: "Your sheet's Victoria tab as it stands, amounts and notes included, with Rebranding / Signage ($6,000).",
    note: "Based on approx. 70 people",
    lines: [
      L("Hotel", "cost", 4000, "4 rooms × 3 nights $2,500 (about $700 per room for the stay) · 1 suite $1,500"),
      L("Meeting Space", "cost", 2500, "Meeting room rental"),
      L("Hotel F&B", "cost", 17550, "Based on 60 people: continental breakfast $30 each ($1,800) · coffee / breaks $10 each ($600) · lunch $35 each ($2,100) · dinner / cocktails ($9,000) · gratuity 30% ($4,050)"),
      L("A/V — Main Conference", "cost", 5000),
      L("On Site Management", "fixed", 7000, "Event managers / per diems / transportation: flights 3 × $1,000 · on site 3 × $750 / $1,000"),
      L("Pre-Event & Post Management", "fixed", 8400, "Marketing / registrations, certificates / surveys etc."),
      L("Presenter Support / Creative Development", "fixed", 3500),
      L("Rebranding / Signage", "fixed", 6000),
      L("Incidentals", "cost", 4000),
      L("Gratuities", "cost", 0),
    ],
  },
};

/**
 * Sales tax by province, as the standard federal and provincial rates. Provincial sales tax on
 * services (BC, Saskatchewan, Manitoba) has its own rules, so only GST is preset there: add a
 * line if it applies. The tax lines can be edited on every SOW.
 */
export const PROVINCES = {
  AB: { name: "Alberta", taxes: [{ name: "GST", rate: 5 }] },
  BC: { name: "British Columbia", taxes: [{ name: "GST", rate: 5 }] },
  MB: { name: "Manitoba", taxes: [{ name: "GST", rate: 5 }] },
  NB: { name: "New Brunswick", taxes: [{ name: "HST", rate: 15 }] },
  NL: { name: "Newfoundland and Labrador", taxes: [{ name: "HST", rate: 15 }] },
  NS: { name: "Nova Scotia", taxes: [{ name: "HST", rate: 14 }] },
  NT: { name: "Northwest Territories", taxes: [{ name: "GST", rate: 5 }] },
  NU: { name: "Nunavut", taxes: [{ name: "GST", rate: 5 }] },
  ON: { name: "Ontario", taxes: [{ name: "HST", rate: 13 }] },
  PE: { name: "Prince Edward Island", taxes: [{ name: "HST", rate: 15 }] },
  QC: { name: "Quebec", taxes: [{ name: "GST", rate: 5 }, { name: "QST", rate: 9.975 }] },
  SK: { name: "Saskatchewan", taxes: [{ name: "GST", rate: 5 }] },
  YT: { name: "Yukon", taxes: [{ name: "GST", rate: 5 }] },
};
export const provinceTaxes = (code) => (PROVINCES[code]?.taxes ?? []).map((t) => ({ ...t }));

export const money = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const num = (v) => (v === "" || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

/** What a line comes to. `which` is "estimate" (the SOW) or "actual" (the invoice). */
export function lineAmount(line, which) {
  if (which === "estimate") return money(num(line.estimate) ?? 0);
  const typed = num(line.actual);
  if (typed !== null) return money(typed);
  return money(line.type === "fixed" ? (num(line.estimate) ?? 0) : (num(line.receiptsTotal) ?? 0));
}

/** The whole page of figures for the SOW or the invoice. */
export function totals(sow, which = "estimate") {
  const lines = (sow.lines ?? []).map((l) => ({ id: l.id, amount: lineAmount(l, which) }));
  // "Other" is receipts that fit no line of the SOW. It exists only on the invoice (the SOW has no such line).
  const other = which === "actual" ? money(num(sow.otherActual) ?? num(sow.receiptsOther) ?? 0) : 0;
  const subtotal = money(lines.reduce((n, l) => n + l.amount, 0) + other);
  const fee = money(subtotal * SERVICE_FEE_RATE);
  const deposit = money(num(sow.deposit) ?? 0);
  const newSubtotal = money(subtotal + fee - deposit);
  const base = sow.taxBase === "subtotal" ? subtotal : money(subtotal + fee);
  const taxes = (sow.taxes ?? []).map((t) => ({ name: t.name, rate: Number(t.rate) || 0, amount: money(base * (Number(t.rate) || 0) / 100) }));
  const taxTotal = money(taxes.reduce((n, t) => n + t.amount, 0));
  // A credit owed to RBH from an earlier invoice (Andrew 12 Dec 2026: tax overcharged on September 2026's ITP, credited
  // on the first invoice of 2027). On the invoice only, after tax: it isn't a cost and has no tax or fee on it.
  const credit = which === "actual" ? money(Math.max(0, num(sow.credit?.amount) ?? 0)) : 0;
  return { lines, other, subtotal, fee, deposit, newSubtotal, taxBase: base, taxes, taxTotal, credit, creditNote: credit ? String(sow.credit?.note ?? "") : "", total: money(newSubtotal + taxTotal - credit) };
}

/** A first guess at the province from the city, so the tax line starts right; the desk always shows it to be changed. */
const CITY_PROVINCE = [
  [/montr[eé]al|qu[eé]bec|laval|gatineau|sherbrooke|trois-rivi/i, "QC"],
  [/toronto|ottawa|hamilton|london|kingston|mississauga|brampton|windsor|niagara|barrie|sudbury|thunder bay|kitchener|waterloo/i, "ON"],
  [/vancouver|victoria|kelowna|surrey|burnaby|nanaimo/i, "BC"],
  [/calgary|edmonton|red deer|lethbridge/i, "AB"],
  [/winnipeg|brandon/i, "MB"], [/regina|saskatoon/i, "SK"],
  [/halifax|sydney/i, "NS"], [/moncton|fredericton|saint john/i, "NB"], [/st\.? john'?s|corner brook/i, "NL"], [/charlottetown/i, "PE"],
];
export const guessProvince = (city) => CITY_PROVINCE.find(([re]) => re.test(String(city ?? "")))?.[1] ?? "";

/**
 * Under ONGIA's contract with RBH, an invoice that comes to 20% or more above the statement of work needs a
 * written explanation. Compared on the subtotal: the fee and the tax scale with it, so the percentage is the same.
 */
export const INCREASE_LIMIT = 20;
export function increase(sow) {
  const est = totals(sow, "estimate").subtotal, act = totals(sow, "actual").subtotal;
  const pct = est > 0 ? Math.round((act - est) / est * 1000) / 10 : 0;
  return { pct, over: est > 0 && pct >= INCREASE_LIMIT, limit: INCREASE_LIMIT };
}

/**
 * What an RBH event looks like to someone who may not see its costs (anyone but the president and the VP, the
 * event's lead included): the hotel's name, contact and dates stay, because the lead books the rooms; the rate
 * and the notes from the contract go. `hotelCostsHidden` tells the desk why they are blank.
 */
export function redactEvent(event) {
  if (event?.kind !== "rbh") return event;
  return { ...event, hotel: event.hotel ? { ...event.hotel, rate: "", notes: "" } : event.hotel,
    ...(event.moreHotels ? { moreHotels: event.moreHotels.map((h) => ({ ...h, rate: "", notes: "" })) } : {}), hotelCostsHidden: true };
}
/** A hotel's offer is a price list: out of sight on an RBH event for anyone who may not see costs. */
export const withoutOffers = (items) => (items ?? []).filter((x) => x.kind !== "offer");

/* ---------- invoice numbers ---------- */
/**
 * What an RBH event's invoice numbers start with, unless someone types another (Andrew, 20 Oct 2026): the ITP
 * trainings use ITP, the Canadian Forum Against Organized Crime uses CFAOC, and every other RBH event RBH.
 */
export function defaultPrefix(title = "") {
  const t = String(title);
  if (/ITP\b|illicit trade/i.test(t)) return "ITP";
  if (/organi[sz]ed crime|\bCFAOC\b/i.test(t)) return "CFAOC";
  return "RBH";
}
export const cleanPrefix = (p) => String(p ?? "").toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 8) || "RBH";
export const invoiceNumber = (prefix, year, seq) => `${cleanPrefix(prefix)}-${year}-${String(seq).padStart(3, "0")}`;

/* ---------- cleaning what the desk sends ---------- */
const clip = (s, n) => String(s ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n);
let counter = 0;
const newId = () => `l${Date.now().toString(36)}${(counter++).toString(36)}`;

export function cleanLines(lines, had = []) {
  const known = new Map(had.map((l) => [l.id, l]));
  return (Array.isArray(lines) ? lines : []).slice(0, 60).map((l) => {
    const id = clip(l.id, 40) && known.has(l.id) ? l.id : newId();
    return {
      id,
      name: clip(l.name, 120),
      description: clip(l.description, 400),
      type: l.type === "cost" ? "cost" : "fixed",
      estimate: money(Math.max(0, num(l.estimate) ?? 0)),
      actual: num(l.actual) === null ? null : money(Math.max(0, num(l.actual))),
      // Added after RBH approved it (Andrew 29 Oct 2026: "sporting event tickets ... even though there is no approved
      // set amount"): on the invoice, never on the statement of work.
      ...(l.added === true ? { added: true } : {}),
    };
  }).filter((l) => l.name);
}

/**
 * ONGIA's own costs for the event (Andrew 29 Oct 2026: "a couple of rows that do not show up on the invoice or SOW that
 * gets sent to RBH. This is for my own internal calculations only"): the stipends paid to the board members who run it,
 * and anything else he adds. Planned and paid, as paid: no tax. They are kept apart from the lines, so nothing that
 * makes the SOW, the invoice or their PDFs can pick them up; only the profit reads them.
 */
export const STANDARD_INTERNAL = [{ name: "Stipends" }];
export function cleanInternal(rows, had = []) {
  const known = new Set(had.map((r) => r.id));
  const amt = (v) => (num(v) === null ? null : money(Math.max(0, num(v))));
  return (Array.isArray(rows) ? rows : []).slice(0, 20).map((r) => ({
    id: clip(r.id, 40) && known.has(r.id) ? r.id : newId(),
    name: clip(r.name, 120), planned: amt(r.planned), paid: amt(r.paid),
  })).filter((r) => r.name);
}
export const internalOf = (sow) => (Array.isArray(sow?.internal) ? sow.internal : cleanInternal(STANDARD_INTERNAL));

/**
 * Stipends claimed on expense claims (lib/sowexpense.mjs stipendsByEvent), set on the SOW for showing as sow.stipends,
 * matched to the internal rows Andrew types per person ("Inis", "Stipends - Steve") by the person's first name. Each
 * claimed stipend goes to one row at most; one that matches no row is still a cost to ONGIA. Returns each stipend with
 * the row it went to (row: id or null).
 */
const words = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
export function matchStipends(sow) {
  const rows = internalOf(sow);
  return (Array.isArray(sow?.stipends) ? sow.stipends : []).map((st) => {
    const first = words(st.name)[0];
    // "Jacq" is Jacqulyn: a typed short name matches the start of the first name, and the other way round.
    const same = (w) => w === first || (w.length >= 3 && first.startsWith(w)) || (first.length >= 3 && w.startsWith(first));
    // Andrew's own pick ("Stephen" claims, the row says "Steve") wins over the first-name match; "none" is no row.
    const picked = sow?.stipendRows?.[`${st.claim}:${st.line}`];
    if (picked === "none") return { ...st, row: null, picked: true };
    if (picked && rows.some((r) => r.id === picked)) return { ...st, row: picked, picked: true };
    const row = first ? rows.find((r) => words(r.name).some(same)) : null;
    return { ...st, row: row?.id ?? null, picked: false };
  });
}
/**
 * The internal costs. The SOW side: what's planned. The invoice side, per row: what's typed as paid, else the stipends
 * approved or paid on claims for that person, else what's planned; plus any approved stipend that matches no row.
 */
/** Which internal row each claimed stipend counts under, as picked on the SOW: { "<claim>:<line>": rowId | "none" }. */
export function cleanStipendRows(v) {
  const out = {};
  for (const [k, r] of Object.entries(v && typeof v === "object" ? v : {}).slice(0, 200))
    if (/^[\w-]{1,80}:[\w-]{1,80}$/.test(k) && typeof r === "string" && /^[\w-]{1,40}$/.test(r)) out[k] = r;
  return out;
}
export function internalCost(sow, which = "estimate") {
  const rows = internalOf(sow);
  if (which === "estimate") return money(rows.reduce((n, r) => n + (r.planned ?? 0), 0));
  const counted = matchStipends(sow).filter((st) => st.status === "approved" || st.status === "paid");
  const claimed = (id) => { const m = counted.filter((st) => st.row === id); return m.length ? m.reduce((n, st) => n + (st.amount ?? 0), 0) : null; };
  return money(rows.reduce((n, r) => n + (r.paid ?? claimed(r.id) ?? r.planned ?? 0), 0) + counted.filter((st) => !st.row).reduce((n, st) => n + (st.amount ?? 0), 0));
}

/**
 * What ONGIA keeps (Andrew 29 Oct 2026): the fixed fees and the 20% fee are ONGIA's; the at-cost lines are billed as
 * receipted, so they pass through (only an invoice amount typed above or below the receipts makes or loses money); the
 * internal costs come off. Tax is the government's, so none of it counts. The SOW side uses what is planned; the invoice
 * side uses what was paid, or what is planned where nothing is paid yet, so the profit isn't overstated.
 */
export function profit(sow, which = "estimate") {
  const t = totals(sow, which);
  const amount = (l) => t.lines.find((x) => x.id === l.id)?.amount ?? 0;
  const fixed = money((sow.lines ?? []).filter((l) => l.type === "fixed").reduce((n, l) => n + amount(l), 0));
  const margin = which === "actual"
    // Only where there are receipts to compare with (Andrew 27 Nov 2026): an at-cost line with none (an event from before
    // the Receipts app, its actuals typed in) passes through, rather than all of it reading as profit.
    ? money((sow.lines ?? []).filter((l) => l.type !== "fixed" && (num(l.receiptsTotal) ?? 0) > 0).reduce((n, l) => n + amount(l) - num(l.receiptsTotal), 0)
      + ((num(sow.receiptsOther) ?? 0) > 0 ? t.other - num(sow.receiptsOther) : 0))
    : 0;
  const internal = internalCost(sow, which);
  const billed = money(t.subtotal + t.fee);
  const kept = money(fixed + t.fee + margin - internal);
  return { fixed, fee: t.fee, margin, internal, billed, profit: kept, pct: billed > 0 ? Math.round((kept / billed) * 1000) / 10 : null };
}

export function cleanTaxes(taxes) {
  return (Array.isArray(taxes) ? taxes : []).slice(0, 6)
    .map((t) => ({ name: clip(t.name, 20), rate: Math.min(100, Math.max(0, Number(t.rate) || 0)) })).filter((t) => t.name);
}

/** Dates the status passed through, kept so the page can say when. */
export function stampStatus(sow, status, now = new Date().toISOString()) {
  sow.status = status;
  sow.statusAt = { ...(sow.statusAt ?? {}), [status]: now };
}
// The amounts lock the moment it is sent to RBH (Andrew 21 Oct 2026), not only once RBH approves: what RBH has is what stands.
export const isLocked = (sow) => STATUSES.indexOf(sow.status) >= STATUSES.indexOf("submitted") && !sow.unlocked;

/** The copy RBH was sent: kept when it is marked sent, to say exactly what has changed since. */
export const sentCopy = (sow, at = new Date().toISOString()) => ({ at, lines: sow.lines.map((l) => ({ id: l.id, name: l.name, type: l.type, estimate: l.estimate })), taxes: sow.taxes });

/** Each line whose name or amount differs from the copy RBH was sent, and lines added or taken out since. */
export function changesSinceSent(sow) {
  const sent = sow.sent;
  if (!sent?.lines) return [];
  const now = new Map(sow.lines.map((l) => [l.id, l])), then = new Map(sent.lines.map((l) => [l.id, l]));
  const out = [];
  for (const l of sent.lines) {
    const n = now.get(l.id);
    if (!n) out.push({ name: l.name, was: l.estimate, now: null, what: "taken out" });
    else if (n.estimate !== l.estimate || n.name !== l.name || n.type !== l.type) out.push({ name: n.name, was: l.estimate, now: n.estimate, what: n.name !== l.name ? `renamed from "${l.name}"` : n.type !== l.type ? "type changed" : "amount changed" });
  }
  for (const n of sow.lines) if (!then.has(n.id)) out.push({ name: n.name, was: null, now: n.estimate, what: "added" });
  return out;
}

/**
 * RBH's payments against the final invoice (Andrew 7 Dec 2026: "May ITP was invoiced and they are still paying … add
 * tracking for partial payments"). Each one a date, an amount and an optional note; the balance is the invoice total less
 * what has come in. Up to 60, newest last.
 */
export const MAX_PAYMENTS = 60;
export function cleanPayments(list) {
  const out = [];
  for (const p of Array.isArray(list) ? list.slice(0, MAX_PAYMENTS) : []) {
    const amount = money(Number(String(p?.amount ?? "").replace(/[$,\s]/g, "")));
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(p?.date ?? "")) ? p.date : "";
    if (!(amount > 0) || !date) return { error: "Each payment needs a date and an amount over $0." };
    const id = /^p[a-z0-9]{4,12}$/.test(String(p?.id ?? "")) ? p.id : `p${Math.random().toString(36).slice(2, 10)}`;
    out.push({ id, date, amount, note: String(p?.note ?? "").trim().slice(0, 200) });
  }
  return { payments: out.sort((a, b) => a.date.localeCompare(b.date)) };
}
/** What RBH has paid and what is left, against the invoice total (the "actual" total, tax in). */
export function paymentsOf(sow, invoiceTotal) {
  const paid = money((sow?.payments ?? []).reduce((n, p) => n + (p.amount || 0), 0));
  return { paid, balance: money(Math.max(0, invoiceTotal - paid)), over: money(Math.max(0, paid - invoiceTotal)), count: (sow?.payments ?? []).length };
}
