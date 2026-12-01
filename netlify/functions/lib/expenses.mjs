import { createHmac, createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { anthropicKey } from "./contract.mjs";
import { fileBlocks } from "./pdfscan.mjs";
import { tokensMatch } from "./ids.mjs";
import { readSession } from "./auth.mjs";
import { todayIso } from "./deadlines.mjs";

/**
 * ONGIA Expenses (Andrew, Nov 2026): a board member's expense claims, in an app of its own on the phone. Receipts are
 * kept the moment they are photographed, a claim builds over days with a running total, and nothing is sent until
 * Submit. Claude reads the vendor, the date and the total off each receipt and the person checks them; a line is
 * green when what is claimed matches the receipt.
 *
 * Three kinds of line:
 *   receipt    a photo or a PDF of the receipt
 *   mileage    typed in by hand: kilometres at the mileage rate ($0.66/km), paid to the board member
 *   noreceipt  a written statement of why there is no receipt, with a screenshot of the card statement
 *
 * Who signs off (Andrew, 13 Nov 2026: "remove the treasurer from the approvals. Just the vp and myself"): every claim
 * goes to the President and the VP of Operations; the President's to the VP alone and the VP's to the President alone.
 * Nobody approves their own. The Treasurer still sees every claim once it's sent, and claims still file to the
 * Treasurer's folders.
 */

/** The ten categories on ONGIA's expense claim template, in its order and its words. */
export const CATEGORIES = [
  [1, "Advertising & Promotion"], [2, "Donations"], [3, "Insurance"], [4, "Memberships"], [5, "Officer & General"],
  [6, "Professional Fees"], [7, "Training & Development"], [8, "Travel"], [9, "Interest & Bank Charges"], [10, "Stipend"],
];
export const categoryName = (n) => CATEGORIES.find(([k]) => k === Number(n))?.[1] ?? "";
export const TRAVEL = 8;
/**
 * A speaker stipend is paid by ONGIA, not spent by the member: there is no receipt, card charge or reason to show
 * (Andrew, 3 Nov 2026: "Any receipt line for stipend, does not need a reason nor an upload or screenshot").
 */
export const STIPEND = 10;
export const isStipend = (l) => Number(l?.category) === STIPEND;
/**
 * The HST in a line (Andrew, 3 Nov 2026, over the template's 13% of every amount, which put $130 of HST on a $1,000
 * stipend and overstated every receipt): none on mileage or a speaker stipend, and on anything bought, the tax already
 * inside the total, amount × 13 ÷ 113.
 */
export const HST_RATE = 13;
export const noHst = (l) => l?.kind === "mileage" || isStipend(l) || l?.adjust === true;
/**
 * Paid on the ONGIA credit card (Andrew 1 Dec 2026: "I put that line item on the ONGIA credit card. When I submit the
 * expense, that amount is really not being paid out to me … Still a line item I need to add because it needs to go
 * against the SOW"). It stays on the claim, goes through approval and onto the event's statement of work like any other
 * line, but it is not in what ONGIA pays the person: the claim's total is what is paid back.
 */
export const paidOnCard = (l) => l?.card === true && !l?.refund && l?.kind !== "mileage";
export const CARD_WORDS = "ONGIA card";
/** Who carries the ONGIA card (Andrew 1 Dec 2026: "the only two people … are the president and vice president"). */
export const CARD_ROLES = ["president", "vp"];
export const mayUseCard = (claim) => !claim?.payee && CARD_ROLES.includes(roleOf(claim?.owner?.email));
/**
 * The lines for the claim form (the Excel and the PDF): an ONGIA card line marked as such, and one row after them taking
 * the card's total off, so the form's own total is what is paid to the person.
 */
export function withCardRow(lines) {
  const card = Math.round((lines ?? []).filter(paidOnCard).reduce((n, l) => n + (Number(l.amount) || 0), 0) * 100) / 100;
  if (!card) return lines ?? [];
  return [...lines.map((l) => (paidOnCard(l) ? { ...l, paidTo: `${l.paidTo || "Expense"} (${CARD_WORDS})` } : l)),
    { id: "card-adjust", adjust: true, kind: "adjust", paidTo: `Less: paid on the ${CARD_WORDS}`, amount: -card, date: "", category: null, purpose: "Not paid back: these were charged to ONGIA's own card" }];
}
export const hstOf = (l) => (noHst(l) || !Number.isFinite(Number(l?.amount)) ? 0 : Math.round(Number(l.amount) * HST_RATE / (100 + HST_RATE) * 100) / 100);

/** Dollars per kilometre. EXPENSE_MILEAGE_RATE replaces it if the board changes the rate. */
/*
 * The e-transfer numbers a payment went out under (Andrew 23 Nov 2026: "Our etransfer limit is 10k. So when an expense is
 * more then that we split etransfer over multiple payments"). A payment keeps them in `refs`; `ref` holds them joined, so
 * the claim form, the PDF and anything older that reads `ref` still shows every one. A payment from before keeps one `ref`.
 */
export const refsOf = (paid) => (Array.isArray(paid?.refs) && paid.refs.length ? paid.refs : paid?.ref ? [paid.ref] : []);
/*
 * Each e-transfer with the day it went (Andrew 24 Nov 2026: "Half will be sent yesterday, half will be sent today").
 * `sent` holds them; a payment from before has one date for all.
 */
export const transfersOf = (paid) => (Array.isArray(paid?.sent) && paid.sent.length ? paid.sent : refsOf(paid).map((ref) => ({ ref, date: paid?.date ?? "" })));
/**
 * The e-transfers typed on the pay form, tidied: `sent` [{ ref, date }], or `refs` with one `date`, or one `ref`.
 * Returns { refs, dates } (a date per number, `fallback` where none was given), or the reason they can't be taken.
 */
export function cleanTransfers(body, fallback, latest) {
  const sent = Array.isArray(body?.sent) ? body.sent.filter((t) => String(t?.ref ?? "").trim()) : null;
  const one = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.date ?? "")) ? body.date : fallback;
  const cr = cleanRefs(sent ? { refs: sent.map((t) => t.ref) } : body);
  if (cr.error) return cr;
  const dates = cr.refs.map((_, i) => (sent ? (/^\d{4}-\d{2}-\d{2}$/.test(String(sent[i].date ?? "")) && !Number.isNaN(Date.parse(sent[i].date)) ? sent[i].date : one) : one));
  if (dates.some((d) => d > latest)) return { error: "A payment date can't be in the future." };
  return { refs: cr.refs, dates };
}
/** The numbers typed on the pay form, tidied; or the reason they can't be taken. */
export function cleanRefs(body) {
  const raw = Array.isArray(body?.refs) ? body.refs : [body?.ref];
  const refs = raw.map((r) => String(r ?? "").trim().replace(/\s+/g, "")).filter(Boolean);
  if (!refs.length) return { error: "Type the e-transfer's transaction number, as the bank shows it." };
  if (refs.length > 10) return { error: "That's more than 10 e-transfers. Record up to 10." };
  const bad = refs.find((r) => !/^[A-Za-z0-9-]{4,40}$/.test(r));
  if (bad) return { error: `"${bad.slice(0, 40)}" doesn't look like a transaction number. Type it as the bank shows it.` };
  if (new Set(refs.map((r) => r.toUpperCase())).size < refs.length) return { error: "The same transaction number is in twice." };
  return { refs };
}

export function mileageRate() {
  const r = Number(process.env.EXPENSE_MILEAGE_RATE);
  // The federal government's rate for Ontario, for everyone (Andrew 19 Nov 2026: "Keep mileage at .66 cents").
  return Number.isFinite(r) && r > 0 && r < 5 ? r : 0.66;
}

export const money = (n) => Math.round(Number(n) * 100) / 100;

/**
 * A presenter's per diem (Andrew 17 Nov 2026): presenters who eat off site are allowed so much a meal.
 * Board members have no per diem. The rates change quarterly, so the President or the VP sets them in the
 * app (meta:expenses-per-diem); these are the ones he gave. A meal over its rate is flagged for the approvers, never
 * refused: "it'll be up to the approvers to determine if they will allow it or not."
 */
export const MEALS = ["breakfast", "lunch", "dinner"];
export const MEAL_NAME = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };
// Meals only (Andrew 19 Nov 2026: "let's leave the kilometers out of the meal per diem"): a presenter's driving is paid
// at ONGIA's one mileage rate, as a board member's is.
export const PER_DIEM_DEFAULT = { breakfast: 29.95, lunch: 30.55, dinner: 62.7 };
/** Rates as typed, tidied: each a positive amount, else the one it had. */
export function cleanPerDiem(body, had = PER_DIEM_DEFAULT) {
  const out = {};
  for (const k of MEALS) {
    const v = Number(String(body?.[k] ?? "").replace(/[$,\s]/g, ""));
    if (body?.[k] !== undefined && !(Number.isFinite(v) && v > 0 && v < 1000)) return { problem: `${MEAL_NAME[k]} needs an amount, like 29.95.` };
    out[k] = body?.[k] !== undefined ? money(v) : Number(had?.[k] ?? PER_DIEM_DEFAULT[k]);
  }
  return { ok: out };
}
/** How far a presenter's meal is over its per diem, or null. */
export function overPerDiem(line, perDiem) {
  if (!perDiem || !MEALS.includes(line?.meal) || !(Number(line?.amount) > 0)) return null;
  const limit = Number(perDiem[line.meal]);
  if (!(limit > 0)) return null;
  const over = money(Number(line.amount) - limit);
  return over > 0.004 ? { meal: line.meal, limit, over } : null;
}
const lc = (v) => String(v ?? "").trim().toLowerCase();

/* ---------- who is who ---------- */

const first = (v, fallback) => String(v || fallback).split(/[,\s]+/).map(lc).filter(Boolean)[0];
/**
 * The three officers who sign off, by ONGIA's role mailboxes, which pass from one officer to the next. Each can be
 * replaced by its own setting if a mailbox ever changes. (Deliberately not DESK_OWNERS: that is a list, and which of
 * its addresses is the President would depend on the order someone typed them in.)
 */
export function officers() {
  return {
    president: first(process.env.EXPENSE_PRESIDENT, "president@ongia.ca"),
    vp: first(process.env.EXPENSE_VP, "vp_operations@ongia.ca"),
    treasurer: first(process.env.EXPENSE_TREASURER, "treasurer@ongia.ca"),
  };
}
export const ROLE_TITLE = { president: "President", vp: "VP of Operations", treasurer: "Treasurer", member: "Board member" };
export function roleOf(email) {
  const e = lc(email), o = officers();
  return e === o.president ? "president" : e === o.vp ? "vp" : e === o.treasurer ? "treasurer" : "member";
}
/**
 * The officers a claim goes to, by role. Never the person claiming. Just the President and the VP of Operations (Andrew
 * 13 Nov 2026); the President's go to the VP alone (Andrew 6 Nov 2026: "All my receipts as president should only go to
 * the VP for approval"), and so the VP's to the President alone.
 */
export function approversFor(email) {
  const role = roleOf(email);
  if (role === "president") return ["vp"];
  if (role === "vp") return ["president"];
  return ["president", "vp"];
}
/** Anyone on the board roster may claim, and the three officers always may. */
export function mayClaim(email, roster) {
  const e = lc(email);
  if (!e) return false;
  // A presenter's own claim, by their link (lib/presenterexpense.mjs): the session is the desk's to issue, never theirs.
  if (e.endsWith("@presenters.ongia.invalid")) return true;
  if (roleOf(e) !== "member") return true;
  return (roster ?? []).some((m) => lc(m.email) === e);
}
/** The name the board roster gives someone, else what Microsoft said. */
export const rosterName = (email, roster, fallback = "") => (roster ?? []).find((m) => lc(m.email) === lc(email))?.name || fallback || email;

/** A short, stable stand-in for an address, for record keys (an address is not a good key: it has dots, @ and case). */
export const whoKey = (email) => createHash("sha256").update(lc(email)).digest("hex").slice(0, 16);

/* ---------- sign-in ---------- */

/**
 * The expense app keeps its own session: 30 days, so a phone app opened at a hotel counter does not ask for a Microsoft
 * sign-in every time. It is NOT a desk session: requireAdmin refuses it, so it opens expense claims and nothing else.
 * Every request still checks the person is on the board roster, so taking someone off the roster ends it at once.
 */
const SESSION_DAYS = 30;
const b64u = (buf) => Buffer.from(buf).toString("base64url");
const sessionKey = () => createHmac("sha256", String(process.env.ADMIN_KEY ?? "")).update("expense-session-v1").digest();
const sign = (body) => createHmac("sha256", sessionKey()).update(body).digest("base64url");

export function issueExpenseSession({ email, name }, now = Date.now()) {
  const body = b64u(JSON.stringify({ e: lc(email), n: String(name ?? ""), x: now + SESSION_DAYS * 86400e3 }));
  return `x1.${body}.${sign(body)}`;
}
export function readExpenseSession(value, now = Date.now()) {
  if (!process.env.ADMIN_KEY) return null;
  const [tag, body, mac] = String(value ?? "").split(".");
  if (tag !== "x1" || !body || !mac || !tokensMatch(mac, sign(body))) return null;
  let p;
  try { p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { return null; }
  if (!p?.e || !(p.x > now)) return null;
  return { email: p.e, name: p.n, expires: p.x };
}
/** The person behind a request: an expense session, or a Briefing Room session. The shared desk key is nobody, so it gets nothing. */
export function expenseWho(req) {
  const v = req.headers.get("x-expense-key") ?? "";
  if (v.startsWith("x1.")) return readExpenseSession(v);
  if (v.startsWith("s1.")) { const s = readSession(v); return s ? { email: s.email, name: s.name, expires: s.expires } : null; }
  return null;
}

/* ---------- lines ---------- */

/*
 * Which line of an RBH event's statement of work an expense goes under (Andrew 4 Nov 2026; lib/sowexpense.mjs puts it
 * there once the claim is approved). Each line comes with a word on what it's for and whether RBH is billed for it.
 */
/** What each kind of line is for, in words a board member can pick by. Never an amount: those are for the officers. */
const HELP = [
  [/on.?site/i, "The event team's own travel and time on site: flights, trains, taxis, mileage, per diems, meals while there."],
  [/^hotel$/i, "Hotel rooms."],
  [/meeting/i, "Renting the meeting room."],
  [/f\s*&\s*b|food|catering/i, "Food and drink from the hotel or caterer for the event."],
  [/\ba\s*\/?\s*v\b|audio/i, "Audio-visual: screens, sound, microphones."],
  [/pre.?event|post/i, "Work before and after: marketing, registration, certificates, surveys."],
  [/presenter|creative/i, "Presenter support and creative work."],
  [/rebrand|signage|sign/i, "Signs, banners and printed branding."],
  [/incidental/i, "Small costs that fit no other line."],
  [/gratuit|tip/i, "Tips and gratuities."],
];
const kindWords = (type) => (type === "fixed" ? "Fixed fee: for ONGIA's own tracking, never billed to RBH." : "Billed to RBH at cost: it goes into the invoice total.");
export const helpFor = (name, type) => `${HELP.find(([re]) => re.test(name))?.[1] ?? ""} ${kindWords(type)}`.trim();

/** The lines an expense on this event can go under, or null when it has none (not RBH, or no statement of work yet). */
export function sowLinesFor(event, sow) {
  if (event?.kind !== "rbh" || !sow?.lines?.length) return null;
  return sow.lines.map((l) => ({ id: l.id, name: l.name, type: l.type === "fixed" ? "fixed" : "cost", help: helpFor(l.name, l.type) }));
}

/** The line to suggest for an expense, from what it is: a hotel to Hotel, other travel to On Site Management. */
export function suggestLine(line, lines) {
  if (!lines?.length) return null;
  const find = (re) => lines.find((l) => re.test(l.name))?.id ?? null;
  const words = `${line?.paidTo ?? ""} ${line?.purpose ?? ""}`;
  if (/hotel|\binn\b|marriott|delta|hilton|sheraton|westin|fairmont|resort|suites?\b|folio|lodg/i.test(words)) return find(/^hotel$/i) ?? find(/on.?site/i);
  if (line?.kind === "mileage" || Number(line?.category) === TRAVEL) return find(/on.?site/i);
  return null;
}



export const KINDS = ["receipt", "mileage", "noreceipt"];
const str = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "")) && !Number.isNaN(Date.parse(v)) ? String(v) : "");
const amountOf = (v) => (v === "" || v === null || v === undefined || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : money(Number(v)));

/**
 * What a person typed into a line, tidied. Lenient on purpose: a claim is saved as it is built, so a line can be kept
 * half-filled and finished later. What is still missing is listed by lineProblems, and only Submit insists.
 * `events` are the ones a line may name (id → title).
 */
export function cleanLine(kind, body, { events = [], rate = mileageRate(), had = null } = {}) {
  // An event already on the line stays on it, though it's since dropped off the list people pick from.
  const ev = events.find((e) => e.id === String(body?.eventId ?? ""))
    ?? (had?.eventId && had.eventId === String(body?.eventId ?? "") ? { id: had.eventId, title: had.eventTitle || had.eventId } : null);
  const out = {
    date: isoDate(body?.date),
    category: CATEGORIES.some(([k]) => k === Number(body?.category)) ? Number(body.category) : null,
    eventId: ev ? ev.id : "", eventTitle: ev ? ev.title : "",
    purpose: str(body?.purpose, 240),
    // Comments (Andrew 5 Nov 2026): optional, for what it was for and why, in the person's own words.
    comment: body?.comment !== undefined ? str(body.comment, 1000) : str(had?.comment, 1000),
    // Which meal, on a presenter's claim, to match against the per diem. "none" is a person saying it isn't one.
    meal: body?.meal !== undefined ? ([...MEALS, "none"].includes(body.meal) ? body.meal : "") : [...MEALS, "none"].includes(had?.meal) ? had.meal : "",
  };
  // An RBH event with a statement of work: which of its lines this goes under. Asked for, never left to guess; a
  // suggestion from what it is (a flight goes under On Site Management) fills an empty one.
  // A stipend is ONGIA's own cost (Andrew 26 Nov 2026: "its only internal and nothing goes beyond ONGIA"): never on a
  // line RBH is billed for. It shows under the statement of work's internal Costs to ONGIA instead (lib/sowexpense.mjs).
  const sowLines = isStipend(out) ? null : ev?.sowLines ?? null;
  out.sowNeeded = !!sowLines?.length;
  const asked = body?.sowLineId !== undefined ? String(body.sowLineId) : had?.eventId === out.eventId ? had?.sowLineId ?? "" : "";
  const picked = sowLines?.find((l) => l.id === asked);
  out.sowLineId = picked ? picked.id : "";
  out.sowLineName = picked ? picked.name : "";
  if (kind === "mileage") {
    const km = Number(body?.km);
    out.km = Number.isFinite(km) && km > 0 ? Math.min(Math.round(km * 10) / 10, 10000) : null;
    out.from = str(body?.from, 120); out.to = str(body?.to, 120);
    out.rate = Number(body?.rate) > 0 ? Number(body.rate) : rate;
    out.amount = out.km ? money(out.km * out.rate) : null;
    if (out.category === null) out.category = TRAVEL;
  } else {
    out.paidTo = str(body?.paidTo, 120);
    // A refund (Andrew 21 Nov 2026: "I cancelled one of my Air Canada flights that was refunded to my credit card … so
    // it minuses that amount from one of my claims"): typed as the amount refunded, kept below zero, so every total,
    // the PDF, the spreadsheet and what the Treasurer pays all take it off. It names the expense it refunds when that
    // was claimed here.
    out.refund = body?.refund !== undefined ? body.refund === true : had?.refund === true;
    const typed = body?.amount === "" || body?.amount === null || body?.amount === undefined ? null : Math.abs(Number(body.amount));
    const a = amountOf(typed);
    out.amount = a === null ? null : out.refund ? -a : a;
    const ro = body?.refundOf !== undefined ? body.refundOf : had?.refundOf;
    out.refundOf = out.refund && ro && typeof ro === "object" && str(ro.label, 200) ? { claimId: str(ro.claimId, 80), lineId: str(ro.lineId, 80), label: str(ro.label, 200) } : null;
  }
  // On the ONGIA card: a receipt or a no-receipt line, never mileage or a refund.
  out.card = kind !== "mileage" && !out.refund && (body?.card !== undefined ? body.card === true : had?.card === true);
  if (kind === "noreceipt") out.statement = String(body?.statement ?? "").replace(/[ \t]+/g, " ").trim().slice(0, 1500);
  if (sowLines?.length && !out.sowLineId && body?.sowLineId === undefined) {
    const s = suggestLine({ ...had, ...out, kind }, sowLines);
    if (s) { out.sowLineId = s; out.sowLineName = sowLines.find((l) => l.id === s)?.name ?? ""; out.sowSuggested = true; }
  } else out.sowSuggested = false;
  return out;
}

/**
 * A line as the app shows it: what the person saved, with any box they have left empty filled from what Claude read
 * off the receipt (`fromRead` names those boxes). Nothing Claude read ever replaces something a person typed.
 */
export function viewLine(line, read) {
  const v = { ...line, fromRead: [] };
  const f = read?.state === "done" ? read.found : null;
  if (line.kind === "receipt" && f?.isReceipt !== false && f) {
    const fill = (k, val) => { if ((v[k] === "" || v[k] === null || v[k] === undefined) && val !== "" && val !== null && val !== undefined) { v[k] = val; v.fromRead.push(k); } };
    fill("paidTo", f.vendor); fill("date", f.date); fill("amount", f.total === null || f.total === undefined ? f.total : line.refund ? -Math.abs(f.total) : f.total); fill("category", f.category); fill("purpose", f.what); fill("ref", f.ref); fill("meal", f.meal);
  }
  v.check = receiptCheck(v, read);
  v.problems = lineProblems(v);
  return v;
}

/**
 * Does the amount claimed match the receipt? "match" is the green tick. "differs" says what the receipt shows.
 * Mileage and no-receipt lines have nothing to match, and say what stands in for a receipt instead.
 */
export function receiptCheck(line, read) {
  if (line.kind === "mileage") return { state: "mileage" };
  if (line.kind === "noreceipt" && isStipend(line)) return { state: "stipend" };
  if (line.kind === "noreceipt") return { state: line.shot && String(line.statement ?? "").trim().length >= MIN_REASON ? "statement" : "statement-missing" };
  if (!line.file) return { state: "nofile" };
  if (!read || read.state === "reading") return { state: "reading" };
  if (read.state === "failed") return { state: "unread", why: read.why };
  const f = read.found;
  if (f?.isReceipt === false) return { state: "notreceipt" };
  if (f?.total === null || f?.total === undefined) return { state: "nototal" };
  if (line.amount === null || line.amount === undefined) return { state: "noamount", total: f.total };
  const foreign = f.currency && f.currency !== "CAD" ? f.currency : "";
  if (Math.abs(Math.abs(money(line.amount)) - Math.abs(money(f.total))) < 0.005) return { state: "match", total: f.total, ...(foreign ? { currency: foreign } : {}) };
  return { state: "differs", total: f.total, ...(foreign ? { currency: foreign } : {}) };
}

/**
 * A reason for no receipt counts from 3 characters: "Lost it" was taken as no reason at all at 10, with nothing saying
 * why (Andrew, 3 Nov 2026). The approvers judge whether it is enough, as they do a reason for sending a claim back.
 */
export const MIN_REASON = 3;
/** "a, b and c": a list a person reads as a sentence. */
export const andList = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** What a line still needs before the claim can go for approval, in words the person can act on. */
export function lineProblems(v) {
  const p = [];
  if (v.kind === "receipt" && !v.file) p.push("the receipt");
  if (v.kind !== "mileage" && !v.paidTo) p.push("who it was paid to");
  if (!v.date) p.push("the date");
  if (v.kind === "mileage") {
    if (!v.km) p.push("the kilometres");
    if (!v.from || !v.to) p.push("where from and to");
  } else if (!(v.refund ? v.amount < 0 : v.amount > 0)) p.push(v.refund ? "the amount refunded" : "the amount");
  if (!v.category) p.push("a category");
  if (!v.purpose && !v.eventId) p.push("what it was for");
  if (v.sowNeeded && !v.sowLineId && !isStipend(v)) p.push("which line of the event's statement of work");
  if (v.kind === "noreceipt" && !isStipend(v)) {
    if (String(v.statement ?? "").trim().length < MIN_REASON) p.push("a reason there's no receipt");
    if (!v.shot) p.push("a screenshot of the card statement");
  }
  return p;
}

/** The claim's total and counts, from its lines as shown. */
export function claimSums(lines) {
  // `total` is what ONGIA pays the person; `all` is every line, ONGIA card ones included, and `card` those.
  const all = money((lines ?? []).reduce((n, l) => n + (Number(l.amount) || 0), 0));
  const cardLines = (lines ?? []).filter(paidOnCard);
  const card = money(cardLines.reduce((n, l) => n + (Number(l.amount) || 0), 0));
  const total = money(all - card);
  const count = (k) => (lines ?? []).filter((l) => l.kind === k).length;
  const refunds = (lines ?? []).filter((l) => l.refund);
  return { total, all, card, cards: cardLines.length, lines: (lines ?? []).length, receipts: count("receipt"), mileage: count("mileage"), noreceipt: count("noreceipt"),
    refunds: refunds.length, refunded: money(refunds.reduce((n, l) => n + Math.abs(Number(l.amount) || 0), 0)) };
}

/** "November 2026" for a date, in Toronto time: the month a claim is filed under. */
export function monthLabel(iso = todayIso()) {
  const [y, m] = String(iso).split("-").map(Number);
  return `${new Date(Date.UTC(y, m - 1, 15)).toLocaleString("en-CA", { month: "long", timeZone: "UTC" })} ${y}`;
}

/** Events a line can name: just over, coming, then the past three months; never a practice event. */
export function eventChoices(events, today = todayIso()) {
  // Andrew 25 Nov 2026 ("people … trying to add receipts for the Victoria event"): an event just over stays at the very
  // top for 20 days after its last day, while the receipts come in; then the coming ones, soonest first; then the
  // rest of the past three months, most recent first. Every coming event is listed, however far off.
  const day = (d) => Date.parse(`${d}T12:00:00Z`);
  const t = day(today), DAY = 86400e3;
  const end = (e) => (e.lastDay && e.lastDay >= e.dayOne ? e.lastDay : e.dayOne);
  const group = (e) => (day(end(e)) >= t ? 1 : day(end(e)) >= t - 20 * DAY ? 0 : 2);
  return (events ?? [])
    .filter((e) => !e.practice && e.dayOne && day(end(e)) >= t - 92 * DAY)
    .sort((a, b) => group(a) - group(b) || (group(a) === 1 ? String(a.dayOne).localeCompare(String(b.dayOne)) : String(end(b)).localeCompare(String(end(a)))))
    .map((e) => ({ id: e.id, title: String(e.title ?? "").trim() || e.id, date: e.dayOne, city: e.city ?? "", kind: e.kind ?? "" }));
}

/* ---------- reading a receipt ---------- */

export const MAX_BYTES = 5 * 1024 * 1024;
export const TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "application/pdf": "pdf" };
export const SHOT_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "application/pdf": "pdf" };

const nullable = (schema) => ({ anyOf: [schema, { type: "null" }] });
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["isReceipt", "vendor", "date", "total", "tax", "currency", "category", "what", "ref", "meal", "confidence", "notes"],
  properties: {
    isReceipt: { type: "boolean" },
    vendor: nullable({ type: "string" }),
    date: nullable({ type: "string", format: "date" }),
    total: nullable({ type: "number" }),
    tax: nullable({ type: "number" }),
    currency: nullable({ type: "string" }),
    category: nullable({ type: "integer", enum: CATEGORIES.map(([k]) => k) }),
    what: nullable({ type: "string" }),
    ref: nullable({ type: "string" }),
    meal: nullable({ type: "string", enum: MEALS }),
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    notes: nullable({ type: "string" }),
  },
};

const SYSTEM = `You read one receipt or invoice, shown as a photo or a PDF, for a board member's expense claim at ONGIA, a Canadian non-profit.
Report only what is printed on it. If something is not there, say null rather than guessing.
- vendor: the business's name as a person would write it (e.g. "Delta Hotels", not the legal entity).
- date: the purchase date (the invoice date for an invoice; the check-out date for a hotel folio), as YYYY-MM-DD.
- total: the amount actually charged, with tax and any tip. On a hotel folio, the balance charged to the card.
- tax: all sales tax together (HST, GST, QST, PST), or null.
- currency: the three-letter code if printed or clear from the symbol (CAD, USD...), else null. A Canadian address with $ is CAD.
- category: the best fit from ONGIA's list, by number:
  1 Advertising & Promotion (promotional items, ads, gifts and gift cards)
  2 Donations
  3 Insurance
  4 Memberships
  5 Officer & General (office supplies, printing, postage, meeting refreshments)
  6 Professional Fees (accounting, legal)
  7 Training & Development (courses, conference registrations)
  8 Travel (hotels, flights, trains, taxis and rideshare, parking, car rental, fuel, meals while travelling)
  9 Interest & Bank Charges
  10 Stipend (payment to a presenter)
- what: what was bought, in four words or fewer, plain and lower-key ("Hotel, 3 nights", "Airport parking", "Taxi").
- ref: the receipt, invoice, transaction, booking or confirmation number printed on it (an airline's booking reference, a hotel's folio number), exactly as printed, or null. Not a phone number, a card number or a date.
- meal: for a restaurant, café or food receipt, which meal it was: "breakfast", "lunch" or "dinner", by the time printed on it (before 11 am breakfast, 11 am to 4 pm lunch, after 4 pm dinner), else by what was bought. null for anything that isn't a meal, or a grocery shop.
- confidence: "high" when the figures are sharp and clear; "low" when the picture is blurry, cut off, faded or handwritten.
- notes: one short sentence if anything is odd (a tip written in by hand, a refund, two receipts in one photo, a foreign currency, a date that is hard to read). Otherwise null.
If this is not a receipt or an invoice at all, set isReceipt to false and leave the rest null.`;

/** A reason a person can act on, not an SDK error. */
export function whyItFailed(e) {
  if (e instanceof Anthropic.AuthenticationError) return "Claude couldn't read it this time (the reading service refused the desk's key). Type the details in yourself.";
  if (e instanceof Anthropic.RateLimitError) return "Claude is busy right now. Type the details in, or press Read it again in a minute.";
  if (e instanceof Anthropic.BadRequestError) return "Claude couldn't read that file. Type the details in, or take the photo again.";
  if (e instanceof Anthropic.APIConnectionError) return "Couldn't reach Claude. Type the details in, or press Read it again in a minute.";
  return "Claude couldn't read it. Type the details in, or press Read it again.";
}

/** Tidy what Claude said into what a line shows. */
export function tidyRead(raw) {
  const num = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : money(Number(v)));
  return {
    isReceipt: raw?.isReceipt !== false,
    vendor: str(raw?.vendor, 120),
    date: isoDate(raw?.date),
    total: num(raw?.total), tax: num(raw?.tax),
    currency: /^[A-Za-z]{3}$/.test(String(raw?.currency ?? "")) ? String(raw.currency).toUpperCase() : "",
    category: CATEGORIES.some(([k]) => k === Number(raw?.category)) ? Number(raw.category) : null,
    what: str(raw?.what, 60),
    ref: str(raw?.ref, 40),
    meal: MEALS.includes(raw?.meal) ? raw.meal : null,
    confidence: ["high", "medium", "low"].includes(raw?.confidence) ? raw.confidence : "low",
    notes: str(raw?.notes, 240),
  };
}

/** Read one receipt. `client` is only passed by tests. Throws; whyItFailed turns that into words. */
export async function readExpenseReceipt(bytes, type, { client = null } = {}) {
  if (!TYPES[type]) throw new Error("That kind of file can't be read.");
  const api = client ?? new Anthropic({ apiKey: anthropicKey() });
  // A PDF of scans goes as a picture of each page: Claude can't see fax-coded scans in a PDF (lib/pdfscan.mjs).
  const file = await fileBlocks(bytes, type);
  const message = await api.beta.messages.create({
    model: "claude-sonnet-5-5",
    max_tokens: 1500,
    output_config: { format: { type: "json_schema", schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: "user", content: [...file, { type: "text", text: "Read this receipt." }] }],
  });
  if (message.stop_reason === "refusal") throw new Error("Claude declined to read this one.");
  const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error("Claude's answer could not be read."); }
  return tidyRead(raw);
}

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

/* ---------- the executives, hand-offs, and who holds each sign-off ---------- */

/**
 * The executives an officer may hand their approvals to while away (Andrew, 3 Nov 2026): the President, the VP, the
 * Treasurer, the Executive Officer and the Legal Advisor. Each mailbox can be replaced by its own setting.
 */
export function executives() {
  const o = officers();
  return [
    { email: o.president, title: "President" },
    { email: o.vp, title: "VP of Operations" },
    { email: o.treasurer, title: "Treasurer" },
    { email: first(process.env.EXPENSE_EXEC_OFFICER, "executiveofficer@ongia.ca"), title: "Executive Officer" },
    { email: first(process.env.EXPENSE_LEGAL, "j.healy@ongia.ca"), title: "Legal Advisor" },
  ];
}
export const OFFICER_ROLES = ["president", "vp", "treasurer"];
/** The officers who approve claims, and so the ones who hand off their approvals while away. */
export const APPROVER_ROLES = ["president", "vp"];
/** The VP sends the e-transfers and records them (Andrew, 3 Nov 2026), her own claims included, once approved. */
export const PAYER = "vp";
export const MAX_AWAY_DAYS = 60;

/** A hand-off in force on `today` (a Toronto date), or null. `from` and `until` are both days away. */
export const inForce = (d, today = todayIso()) => (d?.to && d.from <= today && today <= d.until ? d : null);

/** A hand-off as asked for, checked. Returns { problem } or { ok }. */
export function cleanAway(role, body, today = todayIso()) {
  if (!APPROVER_ROLES.includes(role)) return { problem: "Only the President and the VP hand off approvals." };
  const me = officers()[role], ex = executives().map((x) => x.email);
  const to = lc(body?.to), backup = lc(body?.backup);
  if (!ex.includes(to) || to === me) return { problem: "Pick who will stand in for you. It has to be one of the executives, and not you." };
  if (backup && (!ex.includes(backup) || backup === me || backup === to)) return { problem: "The second person has to be another executive: not you, and not your stand-in." };
  const from = isoDate(body?.from) || today, until = isoDate(body?.until);
  if (!until) return { problem: "Say the last day you're away." };
  if (until < from) return { problem: "The last day away can't be before the first." };
  if (until < today) return { problem: "Those dates are already over." };
  if ((Date.parse(until) - Date.parse(from)) / 86400e3 + 1 > MAX_AWAY_DAYS) return { problem: `A hand-off can run for up to ${MAX_AWAY_DAYS} days.` };
  return { ok: { role, to, backup: backup || "", from, until } };
}

/** Is this person an officer who is away today? */
const awayToday = (email, aways, today) => OFFICER_ROLES.some((r) => officers()[r] === email && inForce(aways?.[r], today));

/**
 * Who holds each sign-off on a claim today. Always two different people, and never the person claiming. An officer
 * who is away hands theirs to the stand-in they named; when the stand-in can't take this one (it is their own claim,
 * or they already hold the other sign-off) it goes to the second person they named; when neither can, it stays with
 * the officer. A sign-off already given (`decided`, role → { email }) stays with whoever gave it.
 * Each slot: { role, email, for?: the officer's role when a stand-in holds it, done?, stuck? }.
 */
export function holders(ownerEmail, aways = {}, today = todayIso(), decided = {}, { practice = false } = {}) {
  const o = officers(), owner = lc(ownerEmail);
  // A test claim is practice (Andrew, 3 Nov 2026: "how do I send to myself for testing so I can see how it functions"):
  // every sign-off comes back to the person who made it, one role at a time, so they can try each step alone. A real
  // claim never does: two real approvers, never the claimant.
  if (practice) return approversFor(owner).map((role) => (decided[role]?.email ? { role, email: decided[role].email, done: true, practice: true } : { role, email: owner, practice: true }));
  const slots = approversFor(owner).map((role) => ({ role }));
  const taken = new Set([owner]);
  for (const s of slots) if (decided[s.role]?.email) { s.email = decided[s.role].email; s.done = true; if (decided[s.role].for) s.for = s.role; taken.add(s.email); }
  for (const s of slots) if (!s.done && !inForce(aways[s.role], today)) { s.email = o[s.role]; taken.add(s.email); }
  for (const s of slots) if (!s.done && !s.email) {
    const d = inForce(aways[s.role], today);
    const pick = [d.to, d.backup].filter(Boolean).find((e) => !taken.has(e) && !awayToday(e, aways, today));
    if (pick) { s.email = pick; s.for = s.role; } else { s.email = o[s.role]; s.stuck = true; }
    taken.add(s.email);
  }
  return slots;
}

/** Who records the payment on a claim today: the VP, or while she's away her stand-in (never on their own claim), else her second person. */
export function payerOf(ownerEmail, aways = {}, today = todayIso(), { practice = false } = {}) {
  if (practice) return { email: lc(ownerEmail), practice: true };   // a test claim: its maker records the pretend payment
  const vp = officers()[PAYER];
  const d = inForce(aways[PAYER], today);
  if (!d) return { email: vp };
  const pick = [d.to, d.backup].filter(Boolean).find((e) => e !== lc(ownerEmail) && !awayToday(e, aways, today));
  return pick ? { email: pick, for: PAYER } : { email: vp, stuck: true };
}

/**
 * What a hand-off would do, before it is saved: for each kind of claim the officer signs off, who takes it. `names`
 * maps an address to a name. Returns [{ label, email, stuck }].
 */
export function awayPreview(role, d, aways = {}, today = todayIso(), names = (e) => e) {
  const o = officers();
  const all = { ...aways, [role]: { ...d, from: today, until: today } };
  const rows = [];
  const kinds = [["member", "Board members' claims", "someone@board.invalid"], ...OFFICER_ROLES.filter((r) => r !== role).map((r) => [r, `${names(o[r])}'s claims`, o[r]])];
  // A stand-in or second person who isn't an officer claims like any board member: their own claims are a kind of their own.
  for (const e of [d.to, d.backup].filter(Boolean)) if (roleOf(e) === "member") kinds.push([e, `${names(e)}'s own claims`, e]);
  for (const [kind, label, owner] of kinds) {
    if (!approversFor(owner).includes(role)) continue;
    const s = holders(owner, all, today).find((x) => x.role === role);
    // A stand-in's own claims get a row only when they go somewhere other than every board member's do.
    if (kind.includes("@") && rows[0] && rows[0].email === s.email) continue;
    rows.push({ label, email: s.email, stuck: !!s.stuck });
  }
  if (role === PAYER) {
    const p = payerOf("someone@board.invalid", all, today);
    rows.push({ label: "Recording payments", email: p.email, stuck: !!p.stuck });
    for (const e of [d.to, d.backup].filter(Boolean)) {
      const q = payerOf(e, all, today);
      if (q.email !== p.email) rows.push({ label: `Paying ${names(e)}'s own claims`, email: q.email, stuck: !!q.stuck });
    }
  }
  return rows;
}

/* ---------- checking a claim before it goes, and for the approvers ---------- */

/** "Nov 1": how a date reads in a sentence. */
export const shortDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(String(iso)) ? new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" }) : String(iso ?? ""));
const sameLine = (a, b) => lc(a.paidTo) === lc(b.paidTo) && a.date === b.date && money(a.amount) === money(b.amount);

/** What stops a claim from being sent. Lines are as shown (viewLine). */
export function submitProblems(lines, today = todayIso()) {
  if (!lines?.length) return ["Add a receipt, mileage or a line with no receipt first."];
  const p = [];
  // A day's grace past Toronto's date: late in the evening it is already tomorrow in Halifax.
  const latest = new Date(Date.parse(`${today}T12:00:00Z`) + 86400e3).toISOString().slice(0, 10);
  for (const l of lines) if (l.date && l.date > latest) p.push(`${l.paidTo || (l.kind === "mileage" ? "A mileage line" : "A line")} is dated ${shortDate(l.date)}, which hasn't come yet. Check the date.`);
  if (lines.some((l) => l.check?.state === "reading")) p.push("Claude is still reading a receipt. Give it a moment.");
  // Refunds come off what ONGIA pays; a claim can't come to less than nothing.
  const sum = money(lines.reduce((n, l) => n + (Number(l.amount) || 0), 0));
  if (sum < 0) p.push(`The refunds come to more than the expenses, so the total is ${dollars(sum)}. Put the refund on a claim with other expenses, or talk to the Treasurer.`);
  for (const l of lines) if (l.problems?.length) p.push(`${l.paidTo || (l.kind === "mileage" ? "A mileage line" : "A line")}${l.date ? ` (${shortDate(l.date)})` : ""} still needs ${andList(l.problems)}.`);
  const seen = [];
  for (const l of lines) {
    // The same photo or receipt number already claimed (lib/expensedupes.mjs) can't go again.
    if (l.dupe?.level === "same") p.push(`${l.paidTo || "A receipt"}${l.date ? ` (${shortDate(l.date)})` : ""} is already on ${l.dupe.where}: ${l.dupe.why}. Remove it from this claim.`);
    else if (seen.some((s) => sameLine(s, l))) p.push(`${l.paidTo}, ${shortDate(l.date)}, ${dollars(l.amount)} is on this claim twice.`);
    seen.push(l);
  }
  return p;
}

/**
 * Claude's check, for the person approving: every receipt against what's claimed, the same receipt claimed before,
 * dates outside the claim's month, foreign currency. `earlier` are lines on the person's other sent claims.
 * { ok: true } when there is nothing to look at; otherwise { ok: false, notes: [...] }.
 */
export function claimChecks(lines, { month = "", earlier = [], perDiem = null } = {}) {
  // Each note says which line it is about, and each flagged line gets a short reason, so the approver's screen can
  // light that line up in red (Andrew 14 Nov 2026: "it would be great if the actual line item was highlighted in red").
  const notes = [], noteLines = [], flags = {};
  const say = (l, note, short) => { notes.push(note); noteLines.push(l?.id ?? null); if (l?.id && short) (flags[l.id] ??= []).push(short); };
  const receipts = lines.filter((l) => l.kind === "receipt");
  const matched = receipts.filter((l) => l.check?.state === "match").length;
  for (const l of receipts) {
    const c = l.check ?? {};
    if (c.state === "differs") say(l, `${l.paidTo}: the receipt says ${dollars(c.total)}, and ${dollars(l.amount)} is claimed.`, `Receipt says ${dollars(c.total)}, ${dollars(l.amount)} claimed`);
    else if (c.state !== "match") say(l, `${l.paidTo || "A receipt"}: Claude couldn't check it against the receipt. Look at the photo.`, "Not checked against the receipt");
    if (c.currency) say(l, `${l.paidTo}: the receipt is in ${c.currency}. Check that ${dollars(l.amount)} is what the card was charged in Canadian dollars.`, `Receipt in ${c.currency}`);
  }
  // A card statement isn't read, so a no-receipt line's amount is unconfirmed: flagged for the approvers to look at, never
  // a reason to refuse the claim (Andrew, 3 Nov 2026: "don't reject it ... flag it as unverified amount"). Without this the
  // check said "everything checks out" though no one had compared the amount.
  for (const l of lines) if (l.kind === "noreceipt" && !isStipend(l)) say(l, `${l.paidTo || "A line with no receipt"}: no receipt, so ${dollars(l.amount)} isn't confirmed. Check it against the card statement.`, "No receipt: amount not confirmed");
  for (const l of lines) if (l.dupe) say(l, `${l.paidTo || "A line"}${l.date ? `, ${shortDate(l.date)}` : ""}, ${dollars(l.amount)}: ${l.dupe.level === "same" ? "already claimed" : "may already be claimed"} on ${l.dupe.where} (${l.dupe.why}).`, l.dupe.level === "same" ? "Already claimed" : "May already be claimed");
  for (const l of lines) if (!l.dupe && earlier.some((e) => sameLine(e, l))) say(l, `${l.paidTo || "A line"}, ${shortDate(l.date)}, ${dollars(l.amount)}: the same amount to the same place on the same day was claimed before.`, "Claimed before");
  // A presenter's meal over its per diem: flagged, never refused; the approvers decide (Andrew 17 Nov 2026).
  const meals = perDiem ? lines.filter((l) => MEALS.includes(l.meal)) : [];
  const overs = [];
  // A meal the event itself served has no per diem (Andrew 19 Nov 2026): flagged for the approvers, never refused.
  const served = perDiem?.provided ?? [];
  for (const l of meals) if (served.includes(l.meal)) say(l, `${l.paidTo || "A meal"}${l.date ? `, ${shortDate(l.date)}` : ""}: ${dollars(l.amount)} for ${l.meal}, but ${l.meal} was provided at the event, so there's no per diem for it. Up to you whether to allow it.`, `${MEAL_NAME[l.meal]} was provided at the event`);
  for (const l of meals) {
    const o = overPerDiem(l, perDiem);
    if (o) overs.push({ id: l.id ?? null, paidTo: l.paidTo || "A meal", date: l.date || "", amount: money(l.amount), ...o });
    if (o) say(l, `${l.paidTo || "A meal"}${l.date ? `, ${shortDate(l.date)}` : ""}: ${dollars(l.amount)} for ${o.meal}, ${dollars(o.over)} over the ${dollars(o.limit)} per diem. Up to you whether to allow it.`, `Over the ${o.meal} per diem by ${dollars(o.over)}`);
  }
  const [mName, mYear] = String(month).split(" ");
  const mIdx = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].indexOf(mName);
  if (mIdx >= 0) {
    // An item forgotten from last month is normal (Andrew's own October claim had one from September); older is worth a look.
    const start = Date.parse(`${mYear}-${String(mIdx + 1).padStart(2, "0")}-01`);
    for (const l of lines) if (l.date && Date.parse(l.date) < start - 62 * 86400e3) say(l, `${l.paidTo || "A line"} is dated ${shortDate(l.date)} ${l.date.slice(0, 4)}, more than two months before ${month}.`, "More than two months old");
  }
  const noRec = lines.filter((l) => l.kind === "noreceipt" && !isStipend(l));
  const stipends = lines.filter((l) => l.kind === "noreceipt" && isStipend(l));
  const miles = lines.filter((l) => l.kind === "mileage");
  const rate = miles[0]?.rate ?? mileageRate();
  const summary = [
    receipts.length ? (matched === receipts.length ? (receipts.length === 1 ? "The receipt matches what's claimed" : `All ${receipts.length} receipts match what's claimed`) : `${matched} of ${receipts.length} receipts match what's claimed`) : "",
    miles.length ? `Mileage is at ${dollars(rate)} a kilometre` : "",
    noRec.length ? (noRec.length === 1 ? "The line with no receipt has a reason and the card statement" : `The ${noRec.length} lines with no receipt each have a reason and the card statement`) : "",
    meals.length && !meals.some((l) => overPerDiem(l, perDiem)) ? (meals.length === 1 ? "The meal is within the per diem" : `All ${meals.length} meals are within the per diem`) : "",
    stipends.length ? (stipends.length === 1 ? "The stipend needs no receipt" : `The ${stipends.length} stipends need no receipt`) : "",
  ].filter(Boolean);
  return { ok: notes.length === 0, notes, noteLines, overs, flags: Object.fromEntries(Object.entries(flags).map(([k, v]) => [k, v.join(" · ")])), summary };
}
const dollars = (n) => `${money(n) < 0 ? "\u2212" : ""}$${Math.abs(money(n)).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export { dollars };

/** What a claim is waiting for, in words for its list row. */
export function statusWords(c) {
  if (c.card && c.status === "paid") return "On the ONGIA card";
  return { draft: "Not sent yet", submitted: "Waiting for approval", rejected: "Sent back", approved: "Approved, waiting for payment", paid: "Paid" }[c.status] ?? c.status;
}
