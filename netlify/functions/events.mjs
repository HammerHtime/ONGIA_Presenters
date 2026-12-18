import { attentionOf, countStatuses, HAS_AGREEMENT } from "./lib/presenterstatus.mjs";
export { attentionOf, countStatuses, HAS_AGREEMENT };
import { AUTO_KINDS, setAuto, autoState, autoAllOff } from "./lib/autosend.mjs";
import { setWhen, whenAll } from "./lib/sendat.mjs";
import { json, fail, requireAdmin, adminWho, text, isEmail } from "./lib/http.mjs";
import { mayCost, mayEditEvent, VIEW_ONLY } from "./lib/auth.mjs";
import { formatPhone } from "./lib/phone.mjs";
import { putEvent, getEvent, listEvents, putPresenter, listPresenters, getPresenter, deleteKey, getRoster, deleteSurveyData,
  getContract, putContract, getContractRead, putContractRead, getInbox, listVolunteers, getSow, getReceipts, getReplies,
  countSurveyResponses, getSeen, putSeen, getAttendees, contractInfo, getContractSign } from "./lib/store.mjs";
import { tally } from "./lib/attendees.mjs";
import { inboxCounts, inboxConfigured, inboxForList, UNFILED } from "./lib/inbox.mjs";
import { eventId, token, reference, safeFileName } from "./lib/ids.mjs";
import { deadlinesFor, formatDate, offsetsOf, offsetsProblem } from "./lib/deadlines.mjs";
import { ensureEventFolder, resolveFolderInput, inspectSharingLink, createUploadLink, graphConfigured } from "./lib/graph.mjs";
import { sendMail, invitationMail, coordinatorOf } from "./lib/mail.mjs";
import { xlsx } from "./lib/xlsx.mjs";
import { eventFile, disposition } from "./lib/filenames.mjs";
import { describeEvent, travelWindow, rangeProblem } from "./lib/deadlines.mjs";
import { siteUrl } from "./lib/site.mjs";
import { PROVINCES, cleanPrefix, redactEvent, withoutOffers, guessProvince, defaultPrefix } from "./lib/sow.mjs";
import { materialsStatus } from "./lib/materials.mjs";
import { starterTasks, checklistOf, jobsForRename, keyDates } from "./lib/checklist.mjs";

/**
 * Events and their presenters.
 *
 *   GET    /api/events                      list events with progress counts
 *   GET    /api/events?id=…                 one event plus its presenters
 *   POST   /api/events                      create an event
 *   PUT    /api/events?id=…                 update an event's details (deadlines re-derive)
 *   PUT    /api/events?id=…&attendeeMail=1  { on: true|false } — attendee emails on or off, nothing else
 *   PUT    /api/events?id=…&quiet=1         { on: true|false } — Nothing automatic: nothing goes by itself for this event
 *   DELETE /api/events?id=…                 delete an event and everything under it
 *   POST   /api/events?id=…&add=1           add presenters to an event; a row with from: { event, presenter } brings their
 *                                            bio, talk, outline and phone (and website extras) over from that event
 *   GET    /api/events?people=1[&for=<event>] everyone who has signed an agreement before, newest first, one per email
 *   DELETE /api/events?id=…&presenter=…     remove one presenter (&final=1 for a signed, filed agreement)
 *   POST   /api/events?id=…&folder=1        create the event's SharePoint folder by convention
 *   POST   /api/events?id=…&uploadlink=1    create the folder if needed and mint an upload-only link on it
 *   PUT    /api/events?id=…&room=1          the main room's seats and the VIPs seated in it ({ seats, vips })
 *   PUT    /api/events?id=…&presenter=…&arranged=1  finalize without an agreement: { on, note, hotel, covers } (or undo)
 *   PUT    /api/events?id=…&hotel=1               { hotel } the hotel alone, from its card on Logistics
 */
export default async (req) => {
  const denied = requireAdmin(req);
  if (denied) return fail(denied, 401);

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  // Costs on an RBH event (its hotel rate, its contract, its offers, its SOW) are for the president and the VP.
  const who = adminWho(req);
  const canCost = mayCost(who);

  if (req.method === "GET" && url.searchParams.get("people")) return pastPresenters(url.searchParams.get("for"));
  if (req.method === "GET" && id && url.searchParams.get("presentersheet")) return presenterSheet(id);
  if (req.method === "GET") return id ? showEvent(id, canCost, who) : showList(canCost, who);
  // What this board member has now seen on a tab: anyone who can open the event, view-only too.
  if (req.method === "PUT" && id && url.searchParams.get("seen")) return markSeen(id, who, await req.json().catch(() => null));
  // A change to an existing event is for its own board members, the president and the VP; everyone else may only look.
  if (id) { const target = await getEvent(id); if (target && !mayEditEvent(who, target)) return fail(VIEW_ONLY, 403); }
  if (req.method === "POST") {
    if (url.searchParams.get("folder")) return createFolder(id);
    if (url.searchParams.get("uploadlink")) return createUpload(id);
    const body = await req.json().catch(() => null);
    if (!body) return fail("Expected a JSON body.");
    const origin = siteUrl(req);
    return url.searchParams.get("add") ? addPresenters(id, body, origin) : createEvent(body, origin, canCost);
  }
  if (req.method === "PUT") {
    const body = await req.json().catch(() => null);
    if (!body) return fail("Expected a JSON body.");
    if (url.searchParams.get("attendeeMail")) return setAttendeeMail(id, body);
    if (url.searchParams.get("auto")) return setAutoMail(id, body);
    if (url.searchParams.get("sendat")) return setSendAt(id, body);
    if (url.searchParams.get("quiet")) return setQuiet(id, body);
    if (url.searchParams.get("groups")) return setGroups(id, body);
    if (url.searchParams.get("rbh")) return setRbh(id, body, canCost);
    if (url.searchParams.get("rbhspot")) return setRbhSpot(id, body, canCost);
    if (url.searchParams.get("countregistered")) return setCountRegistered(id, body);
    if (url.searchParams.get("lead")) return setLead(id, body);
    if (url.searchParams.get("room")) return setRoom(id, body);
    if (url.searchParams.get("hotel")) return setHotel(id, body, canCost);
    if (url.searchParams.get("hotels")) return setMoreHotels(id, body, canCost);
    const presenterId = url.searchParams.get("presenter");
    if (presenterId && url.searchParams.get("arranged")) return setArranged(id, presenterId, body, who);
    return presenterId ? updatePresenter(id, presenterId, body) : updateEvent(id, body, canCost);
  }
  if (req.method === "DELETE") {
    const presenterId = url.searchParams.get("presenter");
    // A removal may carry why, in the body rather than the address, so it never sits in a log line.
    const why = presenterId ? text((await req.json().catch(() => null))?.reason, 600) : "";
    return presenterId ? removePresenter(id, presenterId, url.searchParams.get("final") === "1", why) : deleteEvent(id, canCost);
  }
  return fail("Method not allowed.", 405);
};

/**
 * The main room's capacity (Andrew 30 Oct 2026: "every one of those events will have a capacity ... It'd be nice to know
 * when we are getting close"). Every event has one, RBH or ONGIA's own; the seats are the venue's, and the VIPs are
 * seated in it too, so both come off what's left for attendees. Changes those two numbers and nothing else.
 */
async function setRoom(id, body) {
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  const n = (v, max) => { if (v === "" || v === null || v === undefined) return null; const x = Math.round(Number(v)); return Number.isFinite(x) && x >= 0 && x <= max ? x : undefined; };
  const seats = n(body.seats, 20000), vips = n(body.vips, 2000);
  if (seats === undefined || vips === undefined) return fail("That isn't a number of seats.");
  event.room = seats || vips ? { seats, vips: vips ?? 0 } : null;
  event.updatedAt = new Date().toISOString();
  await putEvent(event);
  return json({ ok: true, room: event.room });
}

/** The hotel, saved from its card on Logistics (audit 24 Nov 2026): that one field, as Edit event cleans it. */
async function setHotel(id, body, canCost) {
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  event.hotel = hideCostsFromEdit(cleanHotel(body.hotel, event.hotel), event, canCost);
  event.updatedAt = new Date().toISOString();
  await putEvent(event);
  return json({ ok: true, hotel: event.hotel });
}

/**
 * The event's other hotels (Andrew 1 Dec 2026: the ITP week has "one at the Pure Hotel … one in hotel in Quebec City for
 * Wednesday night and Thursday morning … and … a hotel in Montreal", two contracts). The first hotel stays `hotel`, as it
 * always was: presenters' letters, the website and the booking reminders use it alone. The others are `moreHotels`, each
 * with its own id, the same fields, and its own contract (contract.mjs, &hotel=<id>). A hotel taken off loses its contract.
 */
export const HOTEL_ID = /^h[a-z0-9]{4,12}$/;
async function setMoreHotels(id, body, canCost) {
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  const list = Array.isArray(body?.hotels) ? body.hotels.slice(0, 5) : null;
  if (!list) return fail("Expected { hotels }.");
  const had = new Map((event.moreHotels ?? []).map((h) => [h.id, h]));
  const next = [];
  for (const h of list) {
    const old = HOTEL_ID.test(String(h?.id ?? "")) ? had.get(h.id) : null;
    const clean = hideCostsFromEdit(cleanHotel(h, old), event, canCost);
    if (!clean?.name) return fail("Give each hotel its name.");
    next.push({ id: old?.id ?? `h${Math.random().toString(36).slice(2, 9)}`, ...clean, for: text(h?.for, 120) });
  }
  const kept = new Set(next.map((h) => h.id));
  for (const hid of had.keys()) if (!kept.has(hid)) await dropHotelContract(id, hid);
  event.moreHotels = next;
  event.updatedAt = new Date().toISOString();
  await putEvent(event);
  return json({ ok: true, moreHotels: event.moreHotels });
}
const dropHotelContract = (id, hid) => Promise.all(["contract", "contractread", "contractsign", "contractsigned"].map((k) => deleteKey(`${k}:${id}~${hid}`)));

/**
 * The switch at the top of an event: may the desk email this event's attendees
 * (welcome letter, survey, hotel reminders)? Changes that one field and nothing
 * else, so it can never disturb the folder, the upload link or the board.
 */
async function setAttendeeMail(id, body) {
  if (typeof body.on !== "boolean") return fail("Say on or off.");
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  if (body.on && event.quiet === true) return fail("Nothing automatic is on for this event. Turn it off first, in the event's settings.", 409);
  // The old one switch, kept for anything still calling it: the four attendee emails together (not certificates).
  for (const k of ["welcome", "reply", "hotel", "survey"]) setAuto(event, k, body.on);
  event.attendeeMail = body.on;
  event.attendeeMailChangedAt = new Date().toISOString();
  event.updatedAt = event.attendeeMailChangedAt;
  await putEvent(event);
  return json({ ok: true, attendeeMail: event.attendeeMail });
}

/**
 * One automatic email on or off (Andrew 24 Nov 2026: "a toggle (on and off) for each of the auto emails"): lib/autosend.mjs.
 * Changes that switch and nothing else. Each email's own rules still hold when it's turned on late: the welcome letter
 * never goes to the backlog once the event has begun; the survey and certificates go to whoever is still owed them.
 */
async function setAutoMail(id, body) {
  if (typeof body.on !== "boolean" || !AUTO_KINDS.includes(body.kind)) return fail("Which email, on or off?");
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  if (body.on && event.quiet === true) return fail("Nothing automatic is on for this event. Turn it off first, in the event's settings.", 409);
  setAuto(event, body.kind, body.on);
  event.updatedAt = new Date().toISOString();
  await putEvent(event);
  return json({ ok: true, auto: autoState(event) });
}

/** The day and time one automatic email goes (lib/sendat.mjs): { kind, day, time } in the event's own time. */
async function setSendAt(id, body) {
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  const problem = setWhen(event, String(body.kind ?? ""), String(body.day ?? ""), String(body.time ?? ""));
  if (problem) return fail(problem, 409);
  event.updatedAt = new Date().toISOString();
  await putEvent(event);
  return json({ ok: true, when: whenAll(event) });
}

/**
 * Nothing automatic (Andrew 18 Nov 2026, the RBH VIP Event: "turn off all automation… I don't need reminders. I don't
 * need survey. I don't even need certificates."). While on, nothing goes by itself for this event: no presenter or
 * volunteer chases, no attendee emails, survey or thank-yous, no RBH reports, and it is left out of the board's
 * reminder emails and the Monday summary. Turning it on turns attendee emails off too; turning it off leaves them off.
 * Anything sent by hand still goes.
 */
async function setQuiet(id, body) {
  if (typeof body.on !== "boolean") return fail("Say on or off.");
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  event.quiet = body.on;
  if (body.on) event.attendeeMail = false;
  event.quietChangedAt = new Date().toISOString();
  event.updatedAt = event.quietChangedAt;
  await putEvent(event);
  return json({ ok: true, quiet: event.quiet, attendeeMail: event.attendeeMail });
}

/**
 * What an event's groups are called and when the further ones come (Andrew 25 Nov 2026: settings on the event, not
 * worked out from its name). The main group's name ("Justice partners"; empty is "Everyone else"), and each linked
 * Wix group's own days, which a letter written for that group gives.
 */
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
async function setGroups(id, body) {
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  if (body.mainGroup !== undefined) event.mainGroup = text(body.mainGroup, 60);
  for (const d of Array.isArray(body.days) ? body.days : []) {
    const l = (event.wixMore ?? []).find((x) => x?.eventId && x.eventId === d?.eventId);
    if (!l) return fail("That group is not linked to this event.", 404);
    const one = d.dayOne ? String(d.dayOne) : "", last = d.lastDay ? String(d.lastDay) : "";
    if ((one && !ISO_DAY.test(one)) || (last && !ISO_DAY.test(last))) return fail("Pick the days from the calendar.");
    if (one && last && last < one) return fail(`${l.group || "That group"}'s last day is before its first.`);
    l.dayOne = one || null;
    l.lastDay = one ? (last || one) : null;
  }
  event.updatedAt = new Date().toISOString();
  await putEvent(event);
  return json({ ok: true, mainGroup: event.mainGroup ?? "", wixMore: event.wixMore ?? [] });
}

/** ONGIA's filing convention: the training library, then year, then "year City". */
export function conventionalFolder(dayOne, city) {
  const year = String(dayOne ?? "").slice(0, 4);
  const town = safeFileName(String(city ?? "").split(",")[0].trim(), "Event");
  return year && town ? `ONGIA Board/ONGIA Training/${year}/${year} ${town}` : "";
}

/** The fields a coordinator may change after creation; ids and counters stay. */
async function applyDetails(event, body, { creating = false, canCost = true } = {}) {
  const title = text(body.title, 200);
  const city = text(body.city, 120);
  const dayOne = text(body.dayOne, 10);
  // An RBH project (website development, Andrew 6 Nov 2026) is an RBH event without the training: no city needed.
  const project = canCost && body.project !== undefined ? body.project === true && body.kind === "rbh" : !!event.project;
  if (!title) return project ? "The project needs a title." : "The event needs a title.";
  if (!city && !project) return "The event needs a city.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayOne)) return project ? "Pick the day the project starts." : "Day one must be a date, as YYYY-MM-DD.";
  const lastDay = /^\d{4}-\d{2}-\d{2}$/.test(text(body.lastDay, 10)) ? text(body.lastDay, 10) : dayOne;
  if (lastDay < dayOne) return project ? "The target finish can't be before the start." : "The event cannot end before it starts.";

  // How far ahead this event wants each thing. A regional half-day does not need
  // the ninety days a national summit does, so the numbers travel with the event.
  const num = (v, fallback) => (v === undefined || v === null || v === "" ? fallback : Math.round(Number(v)));
  const current = offsetsOf(event);
  const offsets = {
    agreement: num(body.offsets?.agreement, current.agreement),
    draft: num(body.offsets?.draft, current.draft),
    final: num(body.offsets?.final, current.final),
  };
  const offsetTrouble = offsetsProblem(offsets);
  if (offsetTrouble) return offsetTrouble;
  const inbox = body.boardInbox === undefined ? null : text(body.boardInbox, 120);
  if (inbox && !isEmail(inbox)) return fail(`"${inbox}" is not an email address.`);

  const before = { folder: event.sharePointFolder ?? "", materials: event.materialsFolderPath ?? "", link: event.materialsUploadUrl ?? "", appMade: !!event.materialsLinkCheck?.createdByApp };

  Object.assign(event, {
    title,
    city,
    venue: text(body.venue, 200),
    dayOne,
    lastDay,
    sessionMinutes: Number(body.sessionMinutes) || event.sessionMinutes || 70,
    // Not every ONGIA event suits a sponsor table, so an event says whether it
    // should appear on the list a sponsor picks from.
    sponsorsWelcome: body.sponsorsWelcome === undefined ? (event.sponsorsWelcome ?? false) : body.sponsorsWelcome === true,
    offsets,
    // Derived, never typed. Change a training date or an offset and all three move.
    deadlines: deadlinesFor(dayOne, offsets),
    contact: { name: "", email: "", phone: "" },
    // The room block: where to book, and the day the contracted rate ends.
    // The cut-off is what the attendee reminders count back from, so it is a
    // date on the event rather than a job on a checklist.
    hotel: hideCostsFromEdit(cleanHotel(body.hotel, event.hotel), event, canCost),
    // Whether the desk may email this event's attendees at all — welcome letter,
    // survey, hotel reminders. Andrew (6 Oct 2026): only events he adds from now
    // on, never the ones already on the desk unless he says so. So a new event
    // starts on; one saved before the switch existed has none and stays off.
    attendeeMail: body.attendeeMail === undefined ? (event.attendeeMail ?? false) : body.attendeeMail === true,
    // Two exceptions for one event at a time (Andrew, 17 Oct 2026, the National Gang
    // Summit): agreements re-sent to presenters who are already on the agenda. Their bio
    // and outline are on file, so the form skips them; and the presenters see no due
    // dates, so nothing chases them by date. Every other event keeps both, off by default.
    talkOnFile: body.talkOnFile === undefined ? (event.talkOnFile ?? false) : body.talkOnFile === true,
    noDeadlines: body.noDeadlines === undefined ? (event.noDeadlines ?? false) : body.noDeadlines === true,
    // Nothing automatic: see setQuiet. Off on every event unless ticked.
    quiet: body.quiet === undefined ? (event.quiet ?? false) : body.quiet === true,
    // A paragraph of Andrew's own for this event's presenter invitation (and its "Email again"),
    // in English and, if he gives one, French. Empty on every event unless he writes it.
    inviteNote: body.inviteNote === undefined ? (event.inviteNote ?? "") : text(body.inviteNote, 1500),
    inviteNoteFr: body.inviteNoteFr === undefined ? (event.inviteNoteFr ?? "") : text(body.inviteNoteFr, 1500),
    // An RBH event is run for RBH, apart from ONGIA's own training: it has a statement of work and an
    // invoice (only the president and the VP see them), and the province says which sales tax applies.
    // Only someone who may see the costs can make an event an RBH event, unmake it, or change its tax and numbering.
    kind: !canCost || body.kind === undefined ? (event.kind ?? "") : (body.kind === "rbh" ? "rbh" : ""),
    // One of ONGIA's own events where RBH presented (Andrew 17 Nov 2026): it counts in RBH's annual sponsorship KPI
    // report. Never on an RBH event, which is RBH's own and is counted in the other report.
    rbhPresented: !canCost || body.rbhPresented === undefined ? (event.rbhPresented ?? false) : body.rbhPresented === true,
    // …or had a spot there but couldn't present (the National Gang Summit, 2026): listed as a spot held for RBH, not reach.
    // Count everyone registered as attended, where the check-in list is short of who came (Andrew 17 Nov 2026, Regina).
    countRegistered: body.countRegistered === undefined ? (event.countRegistered ?? false) : body.countRegistered === true,
    // The meals this event serves its presenters (Andrew 19 Nov 2026): no per diem for those, on a presenter's claim.
    mealsProvided: body.mealsProvided === undefined ? (event.mealsProvided ?? null) : { breakfast: body.mealsProvided?.breakfast === true, lunch: body.mealsProvided?.lunch === true, dinner: body.mealsProvided?.dinner === true },
    rbhCancelled: !canCost || body.rbhCancelled === undefined ? (event.rbhCancelled ?? false) : body.rbhCancelled === true,
    province: !canCost || body.province === undefined ? (event.province ?? "") : (PROVINCES[text(body.province, 2).toUpperCase()] ? text(body.province, 2).toUpperCase() : ""),
    // The board inbox letters signed "ONGIA Board" come from and answers go to (the Summit's ngs@ongia.ca); empty is info@ongia.ca.
    boardInbox: inbox === null ? (event.boardInbox ?? "") : inbox.toLowerCase(),
    invoicePrefix: !canCost || body.invoicePrefix === undefined ? (event.invoicePrefix ?? "") : cleanPrefix(text(body.invoicePrefix, 20) || defaultPrefix(text(body.title, 200) || event.title)),
    // Which saved letter each automatic email uses, and the survey's address.
    // No letter chosen means that email does not go — the choice is the switch.
    letters: cleanLetters(body.letters, event.letters),
    surveyLink: body.surveyLink === undefined ? (event.surveyLink ?? "")
      : (/^https?:\/\//i.test(text(body.surveyLink, 800)) ? text(body.surveyLink, 800) : ""),
    materialsUploadUrl: text(body.materialsUploadUrl, 800),
    updatedAt: new Date().toISOString(),
  });
  // A project has its statement of work and invoice, and nothing for attendees or presenters to be emailed.
  if (event.kind === "rbh") { event.rbhPresented = false; event.rbhCancelled = false; }
  if (event.rbhPresented) event.rbhCancelled = false;
  if (project) Object.assign(event, { project: true, attendeeMail: false, noDeadlines: true });
  else delete event.project;
  if (event.quiet) event.attendeeMail = false;
  // A new event starts with every automatic email off: each is turned on when it's wanted (Andrew 24 Nov 2026).
  if (creating && !event.auto) autoAllOff(event);

  // Board members on this event: any number, exactly one lead. The lead
  // reviews and signs; everyone picked is notified. Older clients that still
  // send reviewerName/notify are folded into the same shape.
  const board = (Array.isArray(body.board) ? body.board : [])
    .map((m) => ({ name: text(m.name, 120), email: text(m.email, 200), phone: formatPhone(text(m.phone, 60)), lead: m.lead === true }))
    .filter((m) => m.name && isEmail(m.email))
    .slice(0, 20);
  if (!board.length && text(body.reviewerName, 120)) {
    board.push({ name: text(body.reviewerName, 120), email: text(body.reviewerEmail, 200), lead: true });
    for (const e of Array.isArray(body.notify) ? body.notify : []) if (isEmail(text(e, 200))) board.push({ name: "", email: text(e, 200), lead: false });
  }
  // One entry per person (Andrew 5 Nov 2026: Peglar Artinian twice on the Summit, once under an old address): the same
  // name twice keeps the one at the roster's address (or the lead), so nobody is listed or emailed twice.
  {
    const roster = new Set(((await getRoster()) ?? []).map((m) => String(m.email ?? "").toLowerCase()));
    const key = (m) => m.name.toLowerCase().replace(/\s+/g, " ").trim();
    const rank = (m) => (m.lead ? 2 : 0) + (roster.has(m.email.toLowerCase()) ? 1 : 0);
    const best = new Map();
    for (const m of board) { const had = best.get(key(m)); if (!had || rank(m) > rank(had)) best.set(key(m), m); }
    for (let i = board.length - 1; i >= 0; i--) if (best.get(key(board[i])) !== board[i]) board.splice(i, 1);
  }
  if (board.length && !board.some((m) => m.lead)) board[0].lead = true;
  if (board.filter((m) => m.lead).length > 1) return "Only one board member can be the lead.";
  const lead = board.find((m) => m.lead);
  // Every event needs someone presenters can reach; the PDF and every email depend on it.
  if (!lead) return "Pick the board members for this event and mark one as the lead. Presenters reply to the lead, and their name goes on the agreement.";
  // A phone typed on the roster fills in by itself; one typed on the form wins.
  if (!lead.phone) {
    const roster = (await getRoster()) ?? [];
    lead.phone = roster.find((m) => m.email.toLowerCase() === lead.email.toLowerCase())?.phone ?? "";
  }
  event.board = board;
  event.reviewer = { name: lead.name, email: lead.email, phone: lead.phone };
  // The volunteer lead, kept as a copy when picked, follows the roster by name (Andrew 19 Nov 2026: the Summit's still
  // had Peglar's old address). Board contact details come from the roster.
  if (event.volunteerLead?.name) {
    const r = ((await getRoster()) ?? []).find((m) => String(m.name ?? "").toLowerCase().replace(/\s+/g, " ").trim() === String(event.volunteerLead.name).toLowerCase().replace(/\s+/g, " ").trim());
    if (r?.email) event.volunteerLead = { ...event.volunteerLead, email: r.email, phone: r.phone || event.volunteerLead.phone || "" };
  }
  // The lead IS the ONGIA contact: the name, address and number on the agreement,
  // and where replies go. The number comes from that person's entry on the board
  // list and nowhere else, so it cannot be typed against the wrong person — which
  // is how one event ended up printing a previous lead's number under a new lead.
  event.contact = { name: lead.name, email: lead.email, phone: lead.phone };
  event.notify = board.filter((m) => !m.lead).map((m) => m.email);

  // The materials link is the one thing presenters receive that points at
  // SharePoint. Refuse anything that would let them browse the folder; note
  // when the app couldn't tell so the event page can warn.
  if (event.materialsUploadUrl) {
    const check = await inspectSharingLink(event.materialsUploadUrl);
    if (check.verdict === "exposes-folder") {
      return `That materials link would let presenters open the folder (it is a "${check.type}" link${check.scope ? `, ${check.scope}` : ""}). In SharePoint, right-click the folder → Request files, and paste that link instead.`;
    }
    event.materialsLinkCheck = {
      verdict: check.verdict, type: check.type ?? null, reason: check.reason ?? null, at: new Date().toISOString(),
      createdByApp: before.appMade && event.materialsUploadUrl === before.link,
    };
  } else {
    event.materialsLinkCheck = null;
  }

  // Where presenters' slides land, if not the event folder itself (Andrew 27 Oct 2026: "create a different path to a
  // different folder"). Left out of a save, it stays as it was.
  if (body.materialsFolder !== undefined) {
    try {
      const mf = await resolveFolderInput(text(body.materialsFolder, 800));
      event.materialsFolderPath = mf.path || "";
      event.materialsFolderUrl = mf.url || "";
    } catch (e) {
      return `Folder for presenters' slides: ${e.message}`;
    }
  }

  // The folder may arrive as a path, a folder URL, or a sharing link.
  try {
    const folder = await resolveFolderInput(text(body.sharePointFolder, 800));
    // A project's papers go under RBH projects, by year and title, unless a folder is given.
    event.sharePointFolder = folder.path || (project ? `ONGIA Board/RBH Projects/${dayOne.slice(0, 4)}/${safeFileName(title, "Project")}` : conventionalFolder(dayOne, city));
    if (folder.url) event.sharePointFolderUrl = folder.url;
    else if (!folder.path) event.sharePointFolderUrl = "";
  } catch (e) {
    return e.message;
  }

  // An upload link the app made belongs to the folder it was made on. If the folder
  // moved, drop it so a fresh one is made for the new folder.
  const slidesTo = (e) => e.materials || e.folder;
  if (event.materialsLinkCheck?.createdByApp && slidesTo({ materials: event.materialsFolderPath ?? "", folder: event.sharePointFolder }) !== slidesTo(before)) {
    event.materialsUploadUrl = "";
    event.materialsLinkCheck = null;
  }
  if (creating) event.createdAt = event.updatedAt;
  return null;
}

/**
 * Mark an event as an RBH event (or take the mark off) without going through the whole Edit form: the president
 * and the VP only. Province and invoice prefix go with it; the province is guessed from the city if none is given.
 * An event that already has a statement of work or receipts cannot be unmarked: its costing would vanish from view.
 */
/**
 * Change only the lead, from the event page (Andrew 21 Oct 2026), without touching anything else on the event. The new
 * lead may be on the event's board already or anyone on the board list; the old lead stays on the event's board.
 *   PUT /api/events?id=…&lead=1   { email }
 */
async function setLead(id, body) {
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  const email = text(body.email, 200).toLowerCase();
  if (!isEmail(email)) return fail("Pick the board member who should lead this event.");
  const roster = (await getRoster()) ?? [];
  const fromRoster = roster.find((m) => (m.email ?? "").toLowerCase() === email);
  const board = (event.board ?? []).map((m) => ({ ...m, lead: false }));
  let lead = board.find((m) => (m.email ?? "").toLowerCase() === email);
  if (!lead) {
    if (!fromRoster?.name) return fail("That person is not on the board list. Add them under Admin → Board members first.");
    lead = { name: fromRoster.name, email: fromRoster.email, phone: formatPhone(fromRoster.phone ?? ""), lead: false };
    board.push(lead);
  }
  lead.lead = true;
  if (!lead.phone) lead.phone = fromRoster?.phone ?? "";
  event.board = board;
  // The same three places a save from Edit event keeps in step: who reviews, who presenters reach, who else is told.
  event.reviewer = { name: lead.name, email: lead.email, phone: lead.phone };
  event.contact = { name: lead.name, email: lead.email, phone: lead.phone };
  event.notify = board.filter((m) => !m.lead).map((m) => m.email);
  event.updatedAt = new Date().toISOString();
  await putEvent(event);
  return json({ ok: true, event });
}

async function setRbh(id, body, canCost) {
  if (!canCost) return fail("Only the president and the VP of operations can mark an event as an RBH event.", 403);
  const event = id && (await getEvent(id));
  if (!event) return fail("No such event.", 404);
  if (body.kind === "rbh") {
    event.kind = "rbh";
    const given = text(body.province, 2).toUpperCase();
    event.province = PROVINCES[given] ? given : (event.province || guessProvince(event.city));
    event.invoicePrefix = cleanPrefix(body.invoicePrefix || event.invoicePrefix || defaultPrefix(event.title));
  } else {
    if (event.kind === "rbh" && ((await getSow(id)) || (await getReceipts(id)).items.length)) return fail("This event already has a statement of work or receipts, so it can't be changed back. They would disappear from view.", 409);
    event.kind = "";
  }
  await putEvent(event);
  return json({ event, canCost: true });
}

/**
 * RBH at one of ONGIA's own events, on its own (Andrew 17 Nov 2026): { spot: "presented" | "cancelled" | "" }. Changes
 * nothing else on the event, so it can be set without saving the whole Edit event form.
 */
async function setRbhSpot(id, body, canCost) {
  if (!canCost) return fail("Only the president and the VP of operations can change this.", 403);
  const event = id && (await getEvent(id));
  if (!event) return fail("No such event.", 404);
  if (event.kind === "rbh") return fail("This is an RBH event; it's counted in the RBH trainings report.", 409);
  const spot = ["presented", "cancelled"].includes(body.spot) ? body.spot : "";
  event.rbhPresented = spot === "presented";
  event.rbhCancelled = spot === "cancelled";
  event.updatedAt = new Date().toISOString();
  await putEvent(event);
  return json({ ok: true, rbhPresented: event.rbhPresented, rbhCancelled: event.rbhCancelled });
}

/** "Count everyone registered as attended" on its own (Andrew 17 Nov 2026, Regina), without the whole Edit event form. */
/**
 * An event's presenters as an Excel sheet (Andrew 19 Nov 2026: "download all the presenters into an Excel sheet. One
 * column is first name and last name in the same column. And the next column would have their agency"). Everyone
 * still presenting, by last name; someone who withdrew is left off.
 */
async function presenterSheet(id) {
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  const people = (await listPresenters(id)).filter((p) => p.status !== "withdrawn")
    .sort((a, b) => String(a.last ?? "").localeCompare(String(b.last ?? ""), "en", { sensitivity: "base" }) || String(a.first ?? "").localeCompare(String(b.first ?? ""), "en", { sensitivity: "base" }));
  // Made to be imported (he prints their ID cards from it): the headings on row 1, one presenter a row, nothing else.
  const bytes = xlsx({ sheet: "Presenters", plain: true,
    columns: [{ head: "Name", width: 34 }, { head: "Agency", width: 54 }],
    rows: people.map((p) => [`${String(p.first ?? "").trim()} ${String(p.last ?? "").trim()}`.trim(), String(p.organization ?? "").trim()]) });
  return new Response(bytes, { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "content-disposition": disposition(eventFile(event, "Presenters", "", "xlsx")), "cache-control": "no-store" } });
}

async function setCountRegistered(id, body) {
  const event = id && (await getEvent(id));
  if (!event) return fail("No such event.", 404);
  event.countRegistered = body.on === true;
  event.updatedAt = new Date().toISOString();
  await putEvent(event);
  return json({ ok: true, countRegistered: event.countRegistered });
}

async function updateEvent(id, body, canCost) {
  if (!id) return fail("Which event? Pass ?id=…");
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  const oldTitle = event.title;
  const problem = await applyDetails(event, body, { canCost });
  if (problem) return fail(problem);
  // Only an event that already has a checklist gains jobs from a rename; one
  // that never had the list is left for Andrew to add it whole.
  if (event.tasks?.length) await jobsForRename(event, oldTitle);
  await putEvent(event);
  // Same as on create: no link means the app makes the folder and an upload-only link.
  if (!event.materialsUploadUrl && graphConfigured()) {
    try {
      await provisionUpload(event);
    } catch (e) {
      event.provisioningError = e.message;
    }
    await putEvent(event);
  }
  return json({ event: canCost ? event : redactEvent(event), deadlinesReadable: readableDeadlines(event) });
}

async function deleteEvent(id, canCost = true) {
  if (!id) return fail("Which event? Pass ?id=…");
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  // Deleting an RBH event deletes its statement of work and invoice too, so only those who may see them can.
  if (!canCost) return fail("Only the president and the VP of operations can delete an event.", 403);
  const people = await listPresenters(id);
  for (const p of people) {
    await Promise.all([
      deleteKey(`presenter:${id}:${p.id}`),
      p.token ? deleteKey(`token:${p.token}`) : null,
      deleteKey(`pdf:${id}:${p.id}`),
      deleteKey(`headshot:${id}:${p.id}`),
    ]);
  }
  const volunteers = await listVolunteers(id);
  for (const v of volunteers) {
    await Promise.all([deleteKey(`volunteer:${id}:${v.id}`), v.token ? deleteKey(`vtoken:${v.token}`) : null, deleteKey(`pdf:vol:${id}:${v.id}`)]);
  }
  // Attendees' answers to the housekeeping questions (food allergies, socials) go with the event.
  for (const a of (await getReplies(id)).answers) await deleteKey(`reply:${id}:${a.id}`);
  // So do the survey's answers and the would-be presenters' names (the summary PDF and spreadsheets are made from them).
  await deleteSurveyData(id);
  for (const f of event.welcomeFiles ?? []) await deleteKey(`wfile:${id}:${f.id}`);
  for (const h of event.moreHotels ?? []) await dropHotelContract(id, h.id);
  await Promise.all([deleteKey(`contract:${id}`), deleteKey(`contractread:${id}`), deleteKey(`attendees:${id}`), deleteKey(`meta:budget:${id}`),
    deleteKey(`agenda:${id}`), deleteKey(`agendaread:${id}`), deleteKey(`inbox:${id}`), deleteKey(`sheet:${id}`), deleteKey(`sow:${id}`), deleteKey(`meta:reports:${id}`)]);
  await deleteKey(`event:${id}`);
  // Filed PDFs in SharePoint are deliberately left alone — they are the record.
  return json({ ok: true, removedPresenters: people.length, removedVolunteers: volunteers.length });
}

/**
 * Correct a presenter's details after the fact. A mistyped address used to mean
 * removing them and starting over, which threw away their link — and, if they had
 * already filled the form in, their answers. The token is deliberately untouched,
 * so a link that is already out keeps working.
 */
async function updatePresenter(id, presenterId, body) {
  const presenter = await getPresenter(id, presenterId);
  if (!presenter) return fail("No such presenter.", 404);

  const first = text(body.first, 80);
  const last = text(body.last, 80);
  const email = text(body.email, 200);
  if (!first || !last) return fail("A presenter needs a first and last name.");
  // Blank is allowed for someone listed without one (never emailed); a typed address must be real.
  if (email && !isEmail(email)) return fail(`"${email}" is not an email address.`);

  const before = { first: presenter.first, last: presenter.last, email: presenter.email };
  presenter.first = first;
  presenter.last = last;
  presenter.email = email;
  presenter.organization = text(body.organization, 200);
  if (body.language === "en" || body.language === "fr") presenter.language = body.language;
  // A corrected address clears the bounce, so the row stops shouting about a send
  // that failed to somewhere that no longer applies.
  if (before.email !== email) delete presenter.lastSendError;
  presenter.updatedAt = new Date().toISOString();
  await putPresenter(presenter);

  return json({
    ok: true,
    presenter,
    emailChanged: before.email !== email,
    nameChanged: before.first !== first || before.last !== last,
    // The filed PDF carries the details as they were at approval.
    filed: presenter.status === "approved",
  });
}

/**
 * Finalized without an agreement (Andrew 3 Nov 2026): someone arranged by phone or through their office (a paid keynote
 * whose office signed its own contract, the Joy Smith Foundation) is never sent the presenter agreement. Andrew finalizes
 * them with a note saying how it was arranged, and the hotel nights and costs as agreed, so the rooming list and the
 * hotel still know. Nothing is emailed, filed or chased. Saving again changes it; undo puts them back as they were.
 * Someone who has already signed here is never overwritten.
 *
 * Body: { on: true, note, hotel: { from, to, block: "master" | "own" } | null, covers: { transport, hotel, meals, other } }
 *       { on: false }
 */
const ARRANGED_COSTS = ["transport", "hotel", "meals", "other"];
async function setArranged(id, presenterId, body, who) {
  const presenter = await getPresenter(id, presenterId);
  if (!presenter) return fail("No such presenter.", 404);
  if (body.on === false) {
    if (presenter.status !== "arranged") return fail("They are not finalized without an agreement.", 409);
    presenter.status = presenter.arranged?.was || "invited";
    delete presenter.arranged;
    if (presenter.review?.arranged) delete presenter.review;
  } else if (body.on === true) {
    if (presenter.status === "submitted" || presenter.status === "approved") return fail("They have already signed their agreement here, so it is finalized through Review.", 409);
    const note = text(body.note, 1000);
    if (note.length < 3) return fail("Say in a few words how it was arranged, for example: spoke to them on the phone, everything is booked.");
    const event = await getEvent(id);
    let hotel = null;
    if (body.hotel) {
      const block = body.hotel.block === "master" || body.hotel.block === "own" ? body.hotel.block : null;
      if (!block) return fail("Say who pays for the room: ONGIA, or they pay their own.");
      const from = text(body.hotel.from, 10), to = text(body.hotel.to, 10);
      const problem = rangeProblem(from, to, travelWindow(event), "Hotel");
      if (problem) return fail(problem);
      hotel = { from, to, block, changed: false };
    }
    const covers = Object.fromEntries(ARRANGED_COSTS.map((k) => [k, body.covers?.[k] === true]));
    if (hotel) covers.hotel = hotel.block === "master";
    const now = new Date().toISOString();
    const was = presenter.status === "arranged" ? presenter.arranged?.was : presenter.status || "invited";
    presenter.arranged = { was, note, at: presenter.arranged?.at ?? now, by: who?.name || who?.email || "", updatedAt: now };
    // The same shape an approval leaves, so the rooming list and the hotel sheet read it the same way.
    presenter.review = { arranged: true, ongiaCovers: covers, travel: null, hotel, note };
    presenter.status = "arranged";
  } else return fail("Say on: true or on: false.");
  presenter.updatedAt = new Date().toISOString();
  await putPresenter(presenter);
  return json({ ok: true, presenter });
}

/**
 * Take a presenter off an event. A signed, filed agreement can go too — someone is
 * called to court, or ONGIA no longer wants them (Andrew, 17 Oct 2026) — but only
 * when the request says so (&final=1), and the signed copy stays in SharePoint. The
 * event keeps a line saying who was removed and when, so nobody simply vanishes.
 */
async function removePresenter(id, presenterId, finalToo = false, reason = "") {
  const presenter = await getPresenter(id, presenterId);
  if (!presenter) return fail("No such presenter.", 404);
  if (presenter.status === "approved" && !finalToo) return fail("This agreement is final and filed. Confirm that you want to remove it anyway.", 409);
  const event = await getEvent(id);
  if (event) {
    event.removedPresenters = [...(event.removedPresenters ?? []), {
      name: `${presenter.first ?? ""} ${presenter.last ?? ""}`.trim() || presenter.email, email: presenter.email ?? "",
      status: presenter.status, at: new Date().toISOString(), filedTo: presenter.delivery?.filing?.folderUrl ?? null,
      reason,
    }].slice(-50);
    await putEvent(event);
  }
  await Promise.all([
    deleteKey(`presenter:${id}:${presenterId}`),
    presenter.token ? deleteKey(`token:${presenter.token}`) : null,
    deleteKey(`headshot:${id}:${presenterId}`),
    deleteKey(`pdf:${id}:${presenterId}`),
  ]);
  return json({ ok: true });
}

/** Folder by convention (if missing) plus a Request-files link on the folder slides go to: their own, else the event's. */
async function provisionUpload(event) {
  const path = event.sharePointFolder || conventionalFolder(event.dayOne, event.city);
  const folder = await ensureEventFolder(path);
  event.sharePointFolder = folder.path;
  event.sharePointFolderUrl = folder.url;
  let target = folder.path;
  if (event.materialsFolderPath) {
    const slides = await ensureEventFolder(event.materialsFolderPath);
    event.materialsFolderPath = slides.path;
    event.materialsFolderUrl = slides.url;
    target = slides.path;
  }
  const link = await createUploadLink(target);
  event.materialsUploadUrl = link.url;
  event.materialsLinkCheck = { verdict: "upload-only", type: "createOnly", reason: null, at: new Date().toISOString(), createdByApp: true };
  event.provisioningError = null;
  return link;
}

async function createUpload(id) {
  if (!id) return fail("Which event? Pass ?id=…");
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  if (event.materialsUploadUrl && event.materialsLinkCheck?.verdict === "upload-only") {
    return fail("This event already has a verified upload-only link. Remove it on the edit form first if you want a new one.", 409);
  }
  try {
    const link = await provisionUpload(event);
    await putEvent(event);
    return json({ ok: true, link: link.url, event });
  } catch (e) {
    return fail(e.message, 502);
  }
}

async function createFolder(id) {
  if (!id) return fail("Which event? Pass ?id=…");
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  const path = event.sharePointFolder || conventionalFolder(event.dayOne, event.city);
  try {
    const out = await ensureEventFolder(path);
    event.sharePointFolder = out.path;
    event.sharePointFolderUrl = out.url;
    await putEvent(event);
    return json({ ok: true, folder: out, event });
  } catch (e) {
    return fail(e.message, 502);
  }
}

async function contractState(id) {
  const [file, sign] = await Promise.all([contractInfo(id).catch(() => null), getContractSign(id).catch(() => null)]);
  return file ? (sign?.state === "done" ? "signed" : "in") : null;
}

async function showList(canCost = true, viewer = { key: true }) {
  const events = await listEvents();
  const withCounts = await Promise.all(
    events.map(async (event) => {
      // Every read for the event at once (audit 24 Nov 2026: the registrations and the contract waited on the others).
      const [people, box, guests, contract, sow] = await Promise.all([listPresenters(event.id), getInbox(event.id),
        event.room?.seats ? getAttendees(event.id) : null, canCost || event.kind !== "rbh" ? contractState(event.id) : null,
        // An RBH project's statement of work too, so its final invoice is asked for (Andrew, 18 Dec 2026).
        canCost && event.kind === "rbh" ? getSow(event.id).catch(() => null) : null]);
      const mats = people.map((p) => materialsStatus(p, event.materialsScan ?? null));
      const seen = canCost ? event : redactEvent(event);
      return {
        ...seen,
        canEdit: mayEditEvent(viewer, event),
        counts: countStatuses(people),
        presenterCount: people.length,
        // Who is coming, for the room's "Nearly full" badge (Andrew 30 Oct 2026); only read where the seats are set.
        registered: event.room?.seats ? tally(guests?.people ?? []).attending : null,
        // The desk's own jobs, tallied here so the year view and the attention
        // strip do not have to redo the working-day arithmetic in the browser.
        checklist: checklistOf(event).counts,
        // The hotel cut-off and the dated jobs still to do, for the event's card.
        dates: keyDates(event),
        materials: { draft: mats.filter((m) => m.draft).length, final: mats.filter((m) => m.final).length },
        // What the night's read of Andrew's email left open on this event.
        inbox: canCost || event.kind !== "rbh" ? inboxCounts(box) : { ...inboxCounts(box), offers: 0 },
        inboxItems: canCost || event.kind !== "rbh" ? inboxForList(box) : withoutOffers(inboxForList(box)),
        // Enough to name a problem on the dashboard without opening the event.
        attention: attentionOf(people),
        // Where the hotel contract stands, for the list's Hotel column (Andrew 21 Nov 2026: "I need a way to see which
        // events the contract has been signed and locked in"): "signed" in the app, "in" (uploaded), or null. An RBH
        // event's contract is the president's and the VP's, so others see only whether it's locked.
        contract,
        // Where its statement of work stands, so a finished RBH event whose final invoice hasn't gone asks for it
        // (Andrew 26 Nov 2026). The president's and the VP's only, like the rest of the money.
        ...(sow ? { sowStatus: sow.status ?? "" } : {}),
      };
    })
  );
  const unfiledBox = inboxConfigured() ? await getInbox(UNFILED) : null;
  return json({ canCost, events: withCounts, inbox: { connected: inboxConfigured(), unfiled: unfiledBox ? inboxCounts(unfiledBox) : null, unfiledItems: inboxForList(unfiledBox) } });
}

// The same attention and checklist tally as the list carries, so the event page need not load every event to show its own to-do rows.
async function showEvent(id, canCost = true, who = { key: true }) {
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);
  const presenters = await listPresenters(id);
  return json({ event: { ...(canCost ? event : redactEvent(event)), autoOn: autoState(event), sendWhen: whenAll(event) }, canCost, canEdit: mayEditEvent(who, event), provinceGuess: canCost ? guessProvince(event.city) : "", presenters, counts: countStatuses(presenters),
    attention: attentionOf(presenters), checklistCounts: checklistOf(event).counts,
    // For the tabs' "new since you last looked" badges: answers that only load when their tab is opened, and what this
    // board member had seen.
    fresh: { survey: event.survey ? await countSurveyResponses(id) : 0, reply: event.reply ? ((await getReplies(id))?.answers ?? []).length : 0 },
    seen: (await getSeen(who?.email, id)) ?? null });
}

/** A tab opened: remember its counts for this board member, so its badge starts again from here. */
async function markSeen(id, who, body) {
  const counts = body?.counts && typeof body.counts === "object" ? body.counts : null;
  if (!counts) return fail("Expected { counts }.");
  const had = (await getSeen(who?.email, id)) ?? {};
  const clean = Object.fromEntries(Object.entries(counts).filter(([k, n]) => /^[a-z]{2,20}$/.test(k) && Number.isFinite(n) && n >= 0).map(([k, n]) => [k, Math.floor(n)]));
  const next = { ...had, ...clean, at: new Date().toISOString() };
  await putSeen(who?.email, id, next);
  return json({ seen: next });
}

/**
 * A date typed here is a real calendar date, not an offset, because it is the
 * hotel's date and not ONGIA's — it moves when the hotel says so and not when
 * the training moves.
 */
function cleanHotel(given, had) {
  if (given === undefined) return had ?? null;
  const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "").trim()) ? String(v).trim() : "");
  const link = text(given?.link, 800);
  const out = {
    name: text(given?.name, 200),
    link: /^https?:\/\//i.test(link) ? link : "",
    cutoff: date(given?.cutoff),
    foodAndBev: date(given?.foodAndBev),
    rate: text(given?.rate, 120),
    // The room block, as words (Andrew 11 Dec 2026, for the ITP week's second hotel: "its own rate, room night").
    ...(given?.nights !== undefined ? { nights: text(given.nights, 120) } : had?.nights ? { nights: had.nights } : {}),
    notes: text(given?.notes, 2000),
    // Where the rooming list goes: the hotel's group sales or reservations address.
    contact: isEmail(text(given?.contact, 200)) ? text(given?.contact, 200) : "",
  };
  return Object.values(out).some(Boolean) ? out : null;
}

/** Someone who may not see an RBH event's hotel rate and notes cannot change them either: they come back as they were. */
function hideCostsFromEdit(hotel, event, canCost) {
  if (canCost || event.kind !== "rbh") return hotel;
  const had = event.hotel ?? {};
  const kept = { ...(hotel ?? {}), rate: had.rate ?? "", notes: had.notes ?? "" };
  return Object.values(kept).some(Boolean) ? kept : null;
}

function cleanLetters(given, had) {
  if (given === undefined) return had ?? {};
  const id = (v) => (/^[a-z0-9]{4,40}$/i.test(String(v ?? "")) ? String(v) : null);
  // welcomeGroup: the welcome letter for the people from the event's second Wix event (the Summit's community partners);
  // empty, they get the same one as everyone.
  return { welcome: id(given?.welcome), survey: id(given?.survey), welcomeGroup: id(given?.welcomeGroup) };
}

/**
 * A contract uploaded on the New event screen was kept as a draft; once the
 * event exists it becomes the event's contract, with what Claude read from it.
 * If Claude is still reading, the event remembers the draft and picks the
 * answer up when it lands (contract.mjs).
 */
async function adoptDraftContract(event, draft) {
  if (!/^[a-z0-9]{16,40}$/i.test(String(draft ?? ""))) return;
  const key = `draft-${draft}`;
  const doc = await getContract(key);
  if (!doc) return;
  await putContract(event.id, doc.bytes, { name: doc.name, size: doc.size, uploadedAt: doc.uploadedAt });
  const read = await getContractRead(key);
  if (read) await putContractRead(event.id, read);
  await deleteKey(`contract:${key}`);
  if (read?.state === "reading") event.contractDraft = draft;
  else await deleteKey(`contractread:${key}`);
}

async function createEvent(body, origin, canCost = true) {
  const event = { id: null, nextSequence: 1 };
  const problem = await applyDetails(event, body, { creating: true, canCost });
  if (problem) return fail(problem);
  event.id = eventId(event.dayOne.slice(0, 4), event.city || (event.project ? event.title : ""));
  // The desk's own checklist comes with the event, so nobody has to remember to
  // ask for it. Every job is stored as days before day one, so moving the
  // training moves the whole list with it. A project has none of a training's jobs.
  event.tasks = event.project ? [] : await starterTasks(event.title);
  await adoptDraftContract(event, body.contractDraft);
  await putEvent(event);

  // With Microsoft connected, a new event gets its folder and upload link
  // made for it — the coordinator pastes nothing. (Not a project: nobody uploads slides to it.)
  if (!event.materialsUploadUrl && graphConfigured() && !event.project) {
    try {
      await provisionUpload(event);
      await putEvent(event);
    } catch (e) {
      event.provisioningError = e.message;
      await putEvent(event);
    }
  }

  // Presenters pasted into the same form become invitations straight away.
  const people = Array.isArray(body.presenters) && body.presenters.length
    ? await addPeople(event, body.presenters, { invite: body.invite !== false, origin })
    : { added: [], rejected: [] };
  return json({ event, deadlinesReadable: readableDeadlines(event), ...people }, 201);
}

async function addPresenters(id, body, origin) {
  if (!id) return fail("Which event? Pass ?id=…");
  const event = await getEvent(id);
  if (!event) return fail("No such event.", 404);

  const rows = Array.isArray(body.presenters) ? body.presenters : [];
  if (!rows.length) return fail("No presenters supplied.");
  return json(await addPeople(event, rows, { invite: body.invite !== false, origin }), 201);
}

/**
 * Presenters who have signed before (Andrew 4 Nov 2026: "some of the presenters will be the same at the other CFAOC
 * events … select the presenter name and all the info (bio and presentation outline) will prefill"). One per email, the
 * most recent event they signed for first; practice events left out, and anyone already on the event being added to.
 */
async function pastPresenters(forEvent = null) {
  const events = (await listEvents()).filter((e) => !e.practice && !/^practice-/.test(e.id));
  const already = forEvent ? new Set((await listPresenters(forEvent)).map((p) => String(p.email ?? "").toLowerCase()).filter(Boolean)) : new Set();
  const seen = new Map();
  for (const e of events.sort((a, b) => String(b.dayOne ?? "").localeCompare(String(a.dayOne ?? "")))) {
    if (e.id === forEvent) continue;
    for (const p of await listPresenters(e.id)) {
      const s = p.submission;
      const email = String(p.email ?? "").toLowerCase();
      if (!s || !email || seen.has(email) || already.has(email)) continue;
      if (p.status !== "submitted" && p.status !== "approved") continue;
      seen.set(email, { event: e.id, presenter: p.id, eventTitle: e.title, city: e.city ?? "", dayOne: e.dayOne ?? "",
        first: p.first, last: p.last, email: p.email, organization: p.organization ?? "", talk: s.talk ?? "", hasBio: !!s.bio, hasOutline: !!s.outline });
    }
  }
  return json({ people: [...seen.values()] });
}

/**
 * What a presenter brings from an earlier event: what they wrote about themselves and their talk, waiting in their new
 * agreement for them to check (never signed for them: hotel, travel, consent and the signature are this event's own), and
 * the website's job title and French. Nothing when the source can't be found.
 */
async function carriedFrom(from) {
  if (!from?.event || !from?.presenter) return {};
  const src = await getPresenter(String(from.event), String(from.presenter)).catch(() => null);
  const s = src?.submission;
  if (!s) return {};
  const prefill = Object.fromEntries(Object.entries({ phone: s.phone, talk: s.talk, bio: s.bio, outline: s.outline }).filter(([, v]) => v));
  const web = src.web ? Object.fromEntries(Object.entries({ title: src.web.title, titleFr: src.web.titleFr, orgFr: src.web.orgFr, talkFr: src.web.talkFr, bioFr: src.web.bioFr, outlineFr: src.web.outlineFr }).filter(([, v]) => v)) : null;
  return { prefill, prefillFrom: { event: from.event, presenter: from.presenter, at: new Date().toISOString() }, ...(web && Object.keys(web).length ? { web } : {}) };
}

/**
 * Create presenters and, unless told not to, email each their link straight
 * away — adding someone to an event is the moment the coordinator means
 * "send them the agreement", not a staging step.
 */
async function addPeople(event, rows, { invite = true, origin = "" } = {}) {
  const added = [];
  const rejected = [];
  let seq = event.nextSequence ?? 1;

  for (const row of rows.slice(0, 100)) {
    const first = text(row.first, 80);
    const last = text(row.last, 80);
    const email = text(row.email, 200);
    if (!first || !last) {
      rejected.push({ row, why: "Needs a first and last name." });
      continue;
    }
    // No email at all is allowed (Andrew 3 Nov 2026: "put him in with no email just so we have a list of presenters"):
    // such a presenter is never emailed and is finalized without an agreement. A typed address must be a real one.
    if (email && !isEmail(email)) {
      rejected.push({ row, why: `"${email}" is not an email address.` });
      continue;
    }
    const carried = await carriedFrom(row.from);
    const presenter = {
      ...carried,
      id: token(10),
      eventId: event.id,
      first,
      last,
      email,
      organization: text(row.organization, 200),
      token: token(24),
      reference: reference(event.id, seq++),
      status: "invited",
      createdAt: new Date().toISOString(),
      openedAt: null,
      submittedAt: null,
      approvedAt: null,
      submission: null,
      review: null,
    };
    await putPresenter(presenter);
    added.push(presenter);
  }

  event.nextSequence = seq;
  await putEvent(event);

  const invited = [];
  const notSent = [];
  if (invite && origin && added.some((x) => x.email)) {
    const ev = describeEvent(event);
    for (const p of added.filter((x) => x.email)) {
      const mail = invitationMail({ event: ev, presenter: p, link: `${origin}/a/${p.token}`, remind: false });
      try {
        const out = await sendMail({ to: p.email, replyTo: coordinatorOf(event).email || undefined, ...mail });
        if (out.skipped) { notSent.push({ id: p.id, name: `${p.first} ${p.last}`, why: out.reason }); continue; }
        p.mail = [{ type: "invitation", at: new Date().toISOString(), id: out.id }];
        p.invitedAt = p.mail[0].at;
        await putPresenter(p);
        invited.push(p.id);
      } catch (e) {
        notSent.push({ id: p.id, name: `${p.first} ${p.last}`, why: e.message });
      }
    }
  }

  return {
    added: added.map((p) => ({
      id: p.id,
      name: `${p.first} ${p.last}`,
      email: p.email,
      link: `/a/${p.token}`,
      reference: p.reference,
      invited: invited.includes(p.id),
    })),
    rejected,
    notSent,
  };
}

function readableDeadlines(event) {
  return {
    agreement: formatDate(event.deadlines.agreement),
    draft: formatDate(event.deadlines.draft),
    final: formatDate(event.deadlines.final),
  };
}
