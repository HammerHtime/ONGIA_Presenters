import { createHash, createHmac, randomBytes } from "node:crypto";
import { getMeta, putMeta, listMetaKeys, deleteMeta, getRoster, listEvents } from "./store.mjs";
import { isOwner, mayCost, deskOwners, readSession } from "./auth.mjs";
import { tokensMatch } from "./ids.mjs";
import { todayIso, formatDate } from "./deadlines.mjs";

/**
 * The board review: an annual 360 for every director, the president included (spec: HammerHtime/general,
 * chief-of-staff/board-review-spec.md; Andrew 24–25 Nov 2026). Everyone reviews everyone on a short form, with
 * "not enough contact" on every question; a score shows only when at least FLOOR colleagues gave one.
 *
 * Anonymity is built into what is stored, not only into what is shown: a peer's ratings are written with no reviewer
 * on them at all (review:rate:<cycle>:<reviewed>:<random>), and who has reviewed whom is a separate list
 * (review:done:<cycle>:<reviewer>) that holds names, never answers. Nothing joins the two, so no screen, no API and no
 * one with the desk's keys can pair a rating with its author. Drafts of a peer review stay on the reviewer's own device.
 *
 * Until Andrew opens it to the board, only the testers (the president, the VP and John Healy) can see or use any of it,
 * and the server refuses everyone else. The desk's shared key is nobody here.
 */
export const FLOOR = 5;
// Andrew, 2 Dec 2026: "1 = rarely, 5 = consistently, — = can't judge." The points between read the same way.
export const SCALE = { 5: "Consistently", 4: "Usually", 3: "Often", 2: "Sometimes", 1: "Rarely" };

/** The questions, kept on each cycle when it opens so a later year can change the wording without rewriting old reports. */
export const QUESTIONS = {
  // Rating yourself, the same question reads in the first person (selfText, selfHelp): Andrew, 29 Nov 2026, "the way
  // the questions read … might confuse the individual rating themselves".
  // Andrew, 29 Nov 2026: "ONGIA 2026 Anonymous Peer Review", his wording. Each question is asked as written, with
  // what to consider under it; the title is the short name used in reports and reminders.
  director: [
    { id: "prep", title: "Prepared and contributes", text: "How well does this director show up prepared and contribute at meetings?", help: "Consider whether they arrive on time, review materials beforehand and take an active part in the discussion.", selfText: "How well do I show up prepared and contribute at meetings?", selfHelp: "Consider whether I arrive on time, review materials beforehand and take an active part in the discussion." },
    { id: "follow", title: "Follows through", text: "How reliably does this director follow through on commitments?", help: "Consider whether they complete the work they agreed to take on by the agreed deadline.", selfText: "How reliably do I follow through on commitments?", selfHelp: "Consider whether I complete the work I agreed to take on by the agreed deadline." },
    { id: "beyond", title: "Contributes between meetings", text: "How well does this director contribute between meetings?", help: "Consider the work they do in their portfolio, on committees, at events or on other agreed assignments.", selfText: "How well do I contribute between meetings?", selfHelp: "Consider the work I do in my portfolio, on committees, at events or on other agreed assignments." },
    { id: "goals26", title: "Advances the 2026 goals", text: "How well did this director help advance ONGIA's 2026 goals?", help: "Consider their contribution to one or more of the three pillars: Legitimize ONGIA as the \"Go-To Centre\"; Growth & Gaps; and Website: enhance with material publications.", selfText: "How well did I help advance ONGIA's 2026 goals?", selfHelp: "Consider my contribution to one or more of the three pillars: Legitimize ONGIA as the \"Go-To Centre\"; Growth & Gaps; and Website: enhance with material publications." },
  ],
  president: [
    { id: "meetings", title: "Chairs meetings", text: "How effectively does the president chair meetings?", help: "Consider whether directors have a fair chance to speak and leave knowing what was decided.", selfText: "How effectively do I chair meetings?", selfHelp: "Consider whether directors have a fair chance to speak and leave knowing what was decided." },
    { id: "direction", title: "Leads strategic discussions", text: "How effectively does the president lead strategic discussions?", help: "Consider whether the president helps directors set clear priorities and keeps discussions focused on what ONGIA needs to achieve.", selfText: "How effectively do I lead strategic discussions?", selfHelp: "Consider whether I help directors set clear priorities and keep discussions focused on what ONGIA needs to achieve." },
    { id: "followup", title: "Follows up on commitments", text: "How well does the president follow up on board commitments?", help: "Consider whether the president makes clear who is responsible for each action and checks progress.", selfText: "How well do I follow up on board commitments?", selfHelp: "Consider whether I make clear who is responsible for each action and check progress." },
  ],
  executive: [
    { id: "priorities", title: "Sets clear priorities", text: "How well does the executive set clear strategic priorities for ONGIA?", help: "Consider whether the executive explains what it wants ONGIA to achieve and why those priorities matter." },
    { id: "informed", title: "Keeps directors informed and involved", text: "How well does the executive keep directors informed and involved?", help: "Consider whether directors receive updates and information early enough to ask questions and contribute to decisions." },
    { id: "forward", title: "Moves priorities forward", text: "How well does the executive move agreed priorities forward?", help: "Consider whether the executive turns priorities into action and keeps directors informed about progress or delays." },
  ],
  // One piece of written feedback, once, at the end (no comment box per colleague any more).
  comment: null,
  presidentComments: [],
  self: [
    { id: "delivered", text: "What did I deliver in 2026? Three examples." },
    // Andrew, 28 Nov 2026: what each director did toward the board's three pillars for 2026.
    { id: "goals", text: "What did I do to help ONGIA reach its 2026 goals? For each of the three pillars, list what I did: (1) Legitimize ONGIA as the \"Go-To Centre\"; (2) Growth & Gaps; (3) Website: enhance with material publications." },
    { id: "portfolio", text: "How did I strengthen my portfolio in 2026 to benefit ONGIA? Give examples of how I grew or improved it." },
    { id: "short", text: "Where did I fall short, and why?" },
    // Andrew, 2 Dec 2026: the two questions about 2027 split: what I'll do in my current role, and something new.
    { id: "commit", text: "What will I commit to in my current role in 2027?" },
    { id: "next", text: "What new responsibility or project would I like to take on in 2027?" },
    // The president's own self-review reads "How can the board support me?" (Andrew, 30 Nov 2026).
    { id: "support", text: "How can the board or the president support me?", presidentText: "How can the board support me?" },
  ],
  // Andrew, 29 Nov 2026: "Remove the section of the board as a whole. Don't need those." The board part of the
  // review is now the executive's questions alone; reviews that ran with board questions keep them.
  board: [],
  boardComment: { id: "feedback", text: "What's one specific thing a director, the president or the executive should keep doing or improve?", help: "Identify who the feedback is for and keep it to one or two sentences." },
};

const lc = (v) => String(v ?? "").trim().toLowerCase();
export const keyOf = (email) => createHash("sha256").update(lc(email)).digest("hex").slice(0, 12);
const rand = () => randomBytes(9).toString("base64url").replace(/[^a-zA-Z0-9]/g, "x");

/* ---------- who may come in ---------- */

/** The testers and the switch that opens the review to the board. Starts with the president, the VP and John Healy. */
/**
 * Advisors to the board (Andrew 25 Nov 2026: "Andy Bain and John Healy don't get a review. They are advisors to the
 * board"): never in a review, as reviewer or reviewed. An advisor can still sit on the review committee. Kept as a
 * list on this setting, changed on the review's own page, never decided by a name in the code.
 */
/**
 * Who is in the review, from each person's profile on the board list (Admin › Board members; Andrew 25 Nov 2026):
 * "Annual 360 review?" ticked means they're in it; "First year" ticked means a self-review only; the President gets
 * the extra questions and starts on the committee (Andrew 9 Dec 2026; it used to be the VP). Advisors are left unticked: nothing here names anyone.
 */
export async function rolesOf(roster = null) {
  const r = roster ?? (await getRoster()) ?? [];
  const has = (role) => r.filter((m) => m.role === role).map((m) => lc(m.email));
  return { president: has("president")[0] ?? "", vp: has("vp")[0] ?? "",
    included: r.filter((m) => m.review === true && m.role !== "advisor").map((m) => lc(m.email)), firstYear: r.filter((m) => m.firstYear === true).map((m) => lc(m.email)) };
}
export async function testersOf() {
  const saved = await getMeta("review:testers");
  if (saved) { const { advisors, ...rest } = saved; return rest; }
  const vp = String(process.env.COSTING_USERS || "vp_operations@ongia.ca").split(/[,\s]+/).map(lc).filter(Boolean);
  return { emails: [...new Set([...deskOwners(), ...vp, "j.healy@ongia.ca"])], open: false };
}
export const putTesters = (t) => putMeta("review:testers", t);
/** The president and the VP manage the review: who tests it, opening it to the board, starting and deleting a cycle. */
export const mayManage = (email) => !!email && (isOwner(email) || mayCost({ email }));

/** May this person see the review at all? A tester always; anyone on the board list once it's open. */
export async function mayEnter(email) {
  const e = lc(email);
  if (!e) return false;
  const t = await testersOf();
  if (t.emails.map(lc).includes(e)) return true;
  if (!t.open) return false;
  return ((await getRoster()) ?? []).some((m) => lc(m.email) === e);
}

/* ---------- its own sign-in: the review and nothing else ---------- */
const SESSION_DAYS = 30;
const sessionKey = () => createHmac("sha256", String(process.env.ADMIN_KEY ?? "")).update("review-session-v1").digest();
const sign = (body) => createHmac("sha256", sessionKey()).update(body).digest("base64url");
export function issueReviewSession({ email, name }, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ e: lc(email), n: String(name ?? ""), x: now + SESSION_DAYS * 86400e3 })).toString("base64url");
  return `r1.${body}.${sign(body)}`;
}
/**
 * A sign-in link by email, the backup to Microsoft (Andrew, 30 Nov 2026: Peglar's Microsoft sign-in said "The credential
 * is invalid"). One use, 15 minutes, for the review only: opening the ONGIA mailbox it went to is the proof.
 */
const LINK_MINUTES = 15;
export async function makeSignInLink(email, now = Date.now()) {
  const last = await getMeta(`review:linkrate:${keyOf(email)}`);
  if (last && now - Date.parse(last.at) < 60e3) return null; // one a minute per address
  await putMeta(`review:linkrate:${keyOf(email)}`, { at: new Date(now).toISOString() });
  const token = randomBytes(24).toString("base64url");
  await putMeta(`review:link:${token}`, { email: lc(email), exp: now + LINK_MINUTES * 60e3 });
  return token;
}
export async function useSignInLink(token, now = Date.now()) {
  const t = String(token ?? "");
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(t)) return null;
  const rec = await getMeta(`review:link:${t}`);
  if (!rec) return null;
  await deleteMeta(`review:link:${t}`);
  return rec.exp > now ? rec.email : null;
}
function readReviewSession(value, now = Date.now()) {
  if (!process.env.ADMIN_KEY) return null;
  const [tag, body, mac] = String(value ?? "").split(".");
  if (tag !== "r1" || !body || !mac || !tokensMatch(mac, sign(body))) return null;
  let p; try { p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { return null; }
  return p?.e && p.x > now ? { email: p.e, name: p.n } : null;
}
/** The person behind a request: a review sign-in, or a Briefing Room sign-in. The desk's shared key is nobody. */
export function reviewWho(req) {
  const v = req.headers.get("x-review-key") ?? "";
  if (v.startsWith("r1.")) return readReviewSession(v);
  if (v.startsWith("s1.")) { const s = readSession(v); return s ? { email: s.email, name: s.name } : null; }
  return null;
}

/* ---------- a cycle ---------- */
// A cycle keeps the questions it opened with, but until it closes their wording follows the current list (Andrew,
// 28 Nov 2026: reworded "Prepared" and the portfolio question). Same ids, same answers; a closed cycle stays as it ran.
export function freshWording(c) {
  if (!c?.questions || phaseOf(c) === "closed") return c;
  for (const [group, qs] of Object.entries(c.questions)) {
    const now = QUESTIONS[group];
    if (Array.isArray(qs) && Array.isArray(now)) qs.forEach((q) => { const n = now.find((x) => x.id === q.id); if (n) Object.assign(q, n.title ? { title: n.title } : {}, { text: n.text }); });
    else if (qs?.id && now?.id === qs.id) Object.assign(qs, { text: now.text }, now.title ? { title: now.title } : {});
  }
  // The president's questions and the executive's follow the current list too (Andrew, 29 Nov 2026).
  for (const g of ["director", "president", "executive", "board", "boardComment", "comment", "presidentComments"]) c.questions[g] = JSON.parse(JSON.stringify(QUESTIONS[g]));
  // A written self-review question added since it opened joins too (never a rated one: those who sent already
  // couldn't answer it).
  const have = new Map(c.questions.self.map((q) => [q.id, q]));
  // Andrew, 29 Nov 2026: "drop the growth question, keep the pillars": an open review follows the current list exactly.
  c.questions.self = QUESTIONS.self.map((q) => ({ ...(have.get(q.id) ?? {}), ...q }));
  return c;
}
export const getCycle = async (id) => freshWording(await getMeta(`review:cycle:${id}`));
export const putCycle = (c) => putMeta(`review:cycle:${c.id}`, c);
export async function listCycles() {
  const keys = await listMetaKeys("review:cycle:");
  return (await Promise.all(keys.map((k) => getMeta(k)))).filter(Boolean).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

/** Where a cycle stands today: scheduled, self (week 1), peer (weeks 2–3), closed (reports). From its dates, never a flag. */
export function phaseOf(c, today = todayIso()) {
  // Andrew, 29 Nov 2026: no dates. A review opens when he sends it and stays open until he closes it; each director's
  // colleagues can review them as soon as their self-review is in.
  // Andrew, 24 Dec 2026: "hold people accountable to deadlines". The self-review date locks self-reviews after 11:59 p.m.
  // Toronto that day (see selfClosed); the peer-review date closes the whole review after 11:59 p.m. that day.
  if (c.rolling) return c.closedAt || (c.peerBy && today > c.peerBy) ? "closed" : "open";
  if (today < c.selfOpens) return "scheduled";
  if (today < c.peerOpens) return "self";
  if (today <= c.closes) return "peer";
  return "closed";
}
/** Self-reviews (and the parts sent with them) are locked once the self-review date has passed, Toronto time. */
export const selfClosed = (c, today = todayIso()) => !!(c.rolling && c.selfBy && today > c.selfBy);
const SELF_LOCKED = (c) => `Self-reviews closed at 11:59 p.m. on ${formatDate(c.selfBy)}. Yours can no longer be sent.`;
export const directorOf = (c, email) => c.directors.find((d) => lc(d.email) === lc(email)) ?? null;
export const isCommittee = (c, email) => (c.committee ?? []).map(lc).includes(lc(email));
export const isPresidentOf = (c, email) => !!email && lc(c.president) === lc(email);
/**
 * Whom a director reviews: every other director, except anyone in their first year. A first-year director only does
 * a self-review: they're not rated yet, and don't rate colleagues they barely know (Treasury Board guidance).
 */
export const peersOf = (c, email) => (directorOf(c, email)?.firstYear ? [] : c.directors.filter((d) => lc(d.email) !== lc(email) && !d.firstYear));
export const questionsFor = (c, d) => [...c.questions.director, ...(isPresidentOf(c, d.email) ? c.questions.president : [])];
/**
 * One review in three parts (Andrew, 30 Nov 2026): self-review, the executive team, the president's leadership, sent
 * together. So in a review with no dates, a colleague reviewing the president answers the same director questions as
 * for anyone; the leadership questions come from part 3 of each director's own review.
 */
export const peerQuestionsFor = (c, target) => (c.rolling ? c.questions.director : questionsFor(c, target));
/** Who rates the president's leadership in part 3: anyone in the review but the president, and not in their first year. */
export const presidentFor = (c, email) => {
  if (!c.rolling) return null;
  const me = directorOf(c, email), p = c.directors.find((x) => isPresidentOf(c, x.email));
  return me && p && !me.firstYear && !p.firstYear && lc(p.email) !== lc(email) ? p : null;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A new cycle, checked. Returns { cycle } or { error }. */
export async function newCycle(body, by, { testersOnly, testers }) {
  const year = Number(body.year) || new Date().getFullYear();
  const { selfOpens, peerOpens, closes } = body;
  const rolling = body.rolling === true;
  if (rolling) {
    if (body.selfBy && !DAY.test(body.selfBy)) return { error: "Pick a date for the self-reviews, or leave it empty." };
    if (body.peerBy && !DAY.test(body.peerBy)) return { error: "Pick a date for the peer reviews, or leave it empty." };
    if (body.selfBy && body.peerBy && body.peerBy < body.selfBy) return { error: "The peer-review date comes on or after the self-review date." };
  }
  else {
    if (![selfOpens, peerOpens, closes].every((d) => DAY.test(d ?? ""))) return { error: "Pick the three dates." };
    if (!(selfOpens < peerOpens && peerOpens <= closes)) return { error: "The peer round opens after the self-review week, and closes on or after it opens." };
  }
  const roster = (await getRoster()) ?? [];
  const named = (e) => roster.find((m) => lc(m.email) === lc(e))?.name || e;
  // Who's in it comes from the profiles, never from this form.
  const roles = await rolesOf(roster);
  let emails = roles.included;
  // A test review is the testers, every one of them on the board list, advisors included (Andrew, 30 Nov 2026: John
  // Healy "will know the right questions to ask"). A real review is still the ticked directors, never an advisor.
  if (testersOnly) emails = roster.map((m) => lc(m.email)).filter((e) => testers.includes(e));
  if (emails.length < 2) return { error: testersOnly ? "Add at least two people from the board list as testers (Who can see it)." : "Tick \"Annual 360 review?\" for the directors on Admin › Board members first." };
  const first = new Set(roles.firstYear);
  // The committee: anyone on the board list (a tester, while it's in testing), in the review or not.
  const onList = new Set(roster.map((m) => lc(m.email)));
  const committee = [...new Set((body.committee ?? []).map(lc).filter((e) => onList.has(e) && (!testersOnly || testers.includes(e))))];
  const president = roles.president;
  if (!committee.length) return { error: "Name the review committee: at least one person." };
  // The president may sit on the committee (Andrew 9 Dec 2026: "John and I will be the review committee. So ensure I have
  // access"). Ratings and comments are still stored with no reviewer on them, so the committee can't tell who said what.
  return { cycle: {
    id: `${year}-${rand().slice(0, 6).toLowerCase()}`, year, test: testersOnly || body.test === true, createdAt: new Date().toISOString(), createdBy: by,
    ...(rolling ? { rolling: true, selfBy: body.selfBy || "", peerBy: body.peerBy || "", selfOpens: todayIso(), peerOpens: "", closes: "" } : { selfOpens, peerOpens, closes }), committee, committeeNames: committee.map(named), committeeConfirmed: true, president: emails.includes(president) ? president : "",
    directors: emails.map((e) => ({ email: e, name: named(e), firstYear: first.has(e) })),
    questions: JSON.parse(JSON.stringify(QUESTIONS)), facts: {}, released: {}, commitments: {}, mail: {},
  } };
}

/* ---------- answers ---------- */
const selfKey = (c, email) => `review:self:${c.id}:${keyOf(email)}`;
const doneKey = (c, email) => `review:done:${c.id}:${keyOf(email)}`;
export const getSelf = (c, email) => getMeta(selfKey(c, email));
export const getDone = async (c, email) => (await getMeta(doneKey(c, email))) ?? { peers: [], board: false };

const score = (v) => (v === null || v === "na" ? "na" : Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 5 ? Number(v) : undefined);
/** Ratings for a set of questions: every one answered (1–5 or "na"). Returns { ratings } or { error }. */
// Andrew, 29 Nov 2026: "If someone checks off not enough firsthand knowledge there needs to be a box that they have
// to explain why." Every "—" carries its reason; the committee reads them, never with a name.
const NA_WHY = (q) => `Say why you haven't seen enough to rate "${q.title}".`;
function cleanRatings(qs, given, why = {}) {
  const ratings = {}, reasons = {};
  for (const q of qs) {
    const s = score(given?.[q.id]);
    if (s === undefined) return { error: `Answer "${q.title}": a number, or — if you haven't seen enough to give a fair rating.` };
    if (s === "na") { const w = String(why?.[q.id] ?? "").trim().slice(0, 300); if (!w) return { error: NA_WHY(q) }; reasons[q.id] = w; }
    ratings[q.id] = s;
  }
  return { ratings, why: reasons };
}
const words = (v, n = 2000) => String(v ?? "").trim().slice(0, n);

/** Save (or send) one's own self-review. Sent is locked. */
export async function saveSelf(c, email, body, today = todayIso()) {
  const d = directorOf(c, email);
  if (!d) return { error: "You aren't in this review.", status: 403 };
  const phase = phaseOf(c, today);
  if (phase === "scheduled" || phase === "closed") return { error: phase === "closed" ? "This review has closed." : "The self-review hasn't opened yet.", status: 409 };
  const had = await getSelf(c, email);
  if (had?.sentAt) return { error: "Your self-review is sent, so it can't be changed.", status: 409 };
  if (selfClosed(c, today)) return { error: SELF_LOCKED(c), status: 409 };
  const answers = Object.fromEntries(c.questions.self.map((q) => [q.id, words(body.answers?.[q.id])]));
  const qs = questionsFor(c, d);
  const ratings = Object.fromEntries(qs.map((q) => [q.id, score(body.ratings?.[q.id]) ?? null]));
  const why = Object.fromEntries(qs.filter((q) => ratings[q.id] === "na").map((q) => [q.id, String(body.why?.[q.id] ?? "").trim().slice(0, 300)]));
  const rec = { answers, ratings, why, savedAt: new Date().toISOString() };
  if (body.send === true) {
    if (!answers.delivered) return { error: "Say what you delivered in 2026 before you send it.", status: 400 };
    if (c.questions.self.some((q) => q.id === "grow") && !answers.grow) return { error: "Say how you helped ONGIA grow in 2026, with an example or two, before you send it.", status: 400 };
    if (c.questions.self.some((q) => q.id === "goals") && !answers.goals) return { error: "Say what you did toward the 2026 goals, pillar by pillar, before you send it.", status: 400 };
    const missing = qs.find((q) => ratings[q.id] === null);
    if (missing) return { error: `Rate yourself on "${missing.title}" before you send it.`, status: 400 };
    const noWhy = qs.find((q) => ratings[q.id] === "na" && !why[q.id]);
    if (noWhy) return { error: NA_WHY(noWhy), status: 400 };
    // Parts 2 and 3 go in with it, each checked first; stored apart from the self-review and with no name.
    if (c.rolling) {
      const done = await getDone(c, email);
      const ex = !done.board && c.questions.executive?.length ? cleanRatings(c.questions.executive, body.exec?.ratings, body.exec?.why) : null;
      if (ex?.error) return { error: `Executive team: ${ex.error}`, status: 400 };
      const P = !done.pres ? presidentFor(c, email) : null;
      const pr = P ? cleanRatings(c.questions.president, body.pres?.ratings, body.pres?.why) : null;
      if (pr?.error) return { error: `The president's leadership: ${pr.error}`, status: 400 };
      rec.sentAt = rec.savedAt;
      await putMeta(doneKey(c, email), { ...done, ...(ex ? { board: true } : {}), ...(pr ? { pres: true } : {}) });
      if (ex) await putMeta(`review:board:${c.id}:${rand()}`, { ratings: ex.ratings, why: ex.why, comment: c.questions.boardComment ? words(body.comment, 600) : "" });
      if (pr) await putMeta(`review:rate:${c.id}:${keyOf(P.email)}:${rand()}`, { ratings: pr.ratings, why: pr.why, comments: {} });
    } else rec.sentAt = rec.savedAt;
  }
  await putMeta(selfKey(c, email), rec);
  return { self: rec };
}

/** One peer review, sent: stored with no reviewer on it; the reviewer's done list gets the name. Once only. */
export async function sendPeer(c, email, revieweeKey, body, today = todayIso()) {
  if (!directorOf(c, email)) return { error: "You aren't in this review.", status: 403 };
  if (c.rolling ? phaseOf(c, today) !== "open" : phaseOf(c, today) !== "peer") return { error: c.rolling ? "This review has closed." : "The peer round isn't open.", status: 409 };
  const target = peersOf(c, email).find((d) => keyOf(d.email) === revieweeKey);
  if (!target) return { error: "That isn't one of the colleagues you review.", status: 404 };
  if (c.rolling) { const r = await readyToReview(c, email, target); if (r) return { error: r, status: 409 }; }
  const done = await getDone(c, email);
  if (done.peers.includes(revieweeKey)) return { error: "You've already sent your review of this colleague.", status: 409 };
  const r = cleanRatings(peerQuestionsFor(c, target), body.ratings, body.why);
  if (r.error) return { error: r.error, status: 400 };
  const comments = Object.fromEntries([c.questions.comment, ...(isPresidentOf(c, target.email) ? c.questions.presidentComments ?? [] : [])].filter(Boolean).map((q) => [q.id, words(body.comments?.[q.id], 1200)]).filter(([, v]) => v));
  // Marked done first: a second press, or a retry after a dropped connection, finds it and can't add a second rating.
  await putMeta(doneKey(c, email), { ...done, peers: [...done.peers, revieweeKey] });
  await putMeta(`review:rate:${c.id}:${revieweeKey}:${rand()}`, { ratings: r.ratings, comments, why: r.why });
  return { ok: true };
}

/**
 * Can this director review that colleague now? (A review with no dates.) Their own self-review first, so they reflect
 * before judging others; and the colleague's, so the reviewer sees what the colleague delivered. Null when ready.
 */
export async function readyToReview(c, email, target) {
  if (!(await getSelf(c, email))?.sentAt) return "Send your own self-review first; then you can review your colleagues.";
  if (!(await getSelf(c, target.email))?.sentAt) return `${String(target.name).split(" ")[0]} hasn't sent their self-review yet. You'll get an email when they do.`;
  return null;
}
/** Who reviews this director: everyone whose list of colleagues includes them. */
export const reviewersOf = (c, d) => c.directors.filter((x) => peersOf(c, x.email).some((p) => lc(p.email) === lc(d.email)));
/** The president or VP closes a review with no dates: no more answers; the reports and results are made. */
export async function closeCycle(c, by) {
  const next = { ...c, closedAt: new Date().toISOString(), closedBy: by };
  await putCycle(next);
  return next;
}

/**
 * Reopen a closed review (Andrew, 24 Dec 2026: "I didn't realize closing it stops people from reviewing their peers").
 * Closing only stamped it; every answer is kept, so reopening just lifts the stamp. Who reopened it, and when, is kept.
 */
export async function reopenCycle(c, by, dates = {}, today = todayIso()) {
  const { closedAt, closedBy, ...rest } = c;
  const next = { ...rest, ...dates, reopened: [...(c.reopened ?? []), { at: new Date().toISOString(), by, wasClosedAt: closedAt ?? null }] };
  if (phaseOf(next, today) === "closed") return { error: "The peer-review date has passed. Pick a later one to reopen it." };
  await putCycle(next);
  return { cycle: next };
}
/** The president or VP changes the two dates of a review with no rounds (Andrew, 24 Dec 2026). Empty means no date. */
export function checkDates(body, c) {
  const pick = (k) => (k in (body ?? {}) ? String(body[k] ?? "") : c[k] ?? "");
  const selfBy = pick("selfBy"), peerBy = pick("peerBy");
  if ((selfBy && !DAY.test(selfBy)) || (peerBy && !DAY.test(peerBy))) return { error: "Pick real dates, or leave one empty." };
  if (selfBy && peerBy && peerBy < selfBy) return { error: "The peer-review date comes on or after the self-review date." };
  return { dates: { selfBy, peerBy } };
}

/** The board as a whole, once per director: stored with no name on it. */
export async function sendBoard(c, email, body, today = todayIso()) {
  if (!directorOf(c, email)) return { error: "You aren't in this review.", status: 403 };
  if (c.rolling ? phaseOf(c, today) !== "open" : phaseOf(c, today) !== "peer") return { error: c.rolling ? "This review has closed." : "The peer round isn't open.", status: 409 };
  if (c.rolling && !(await getSelf(c, email))?.sentAt) return { error: selfClosed(c, today) ? SELF_LOCKED(c) : "Send your own self-review first; then this part opens.", status: 409 };
  const done = await getDone(c, email);
  if (done.board) return { error: "You've already sent this part.", status: 409 };
  const r = cleanRatings([...c.questions.board, ...(c.questions.executive ?? [])], body.ratings, body.why);
  if (r.error) return { error: r.error, status: 400 };
  await putMeta(doneKey(c, email), { ...done, board: true });
  await putMeta(`review:board:${c.id}:${rand()}`, { ratings: r.ratings, why: r.why, comment: c.questions.boardComment ? words(body.comment, 600) : "" });
  return { ok: true };
}

/* ---------- facts beside the ratings ---------- */
/** Events this director was a board member on, and led, in the review year (the year before the cycle's). */
export async function factsOf(c, email, events = null) {
  const year = String((c.year || new Date().getFullYear()) - 1);
  const list = (events ?? (await listEvents())).filter((e) => String(e.dayOne ?? "").startsWith(year) && !e.practice && !e.project);
  const mine = list.filter((e) => (e.board ?? []).some((m) => lc(m.email) === lc(email)));
  const led = mine.filter((e) => (e.board ?? []).some((m) => m.lead && lc(m.email) === lc(email)));
  return { year, on: mine.length, led: led.map((e) => e.city?.split(",")[0] || e.title).slice(0, 4), meetings: c.facts?.[keyOf(email)]?.meetings ?? "" };
}

/* ---------- reports ---------- */
const avg = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
const shuffle = (xs) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
async function ratesOf(c, revieweeKey) {
  const keys = await listMetaKeys(`review:rate:${c.id}:${revieweeKey}:`);
  return (await Promise.all(keys.map((k) => getMeta(k)))).filter(Boolean);
}
/** Every rating on every director, for the board averages. */
async function allRates(c) {
  const out = {};
  for (const d of c.directors) out[keyOf(d.email)] = await ratesOf(c, keyOf(d.email));
  return out;
}

/** One director's report: averages beside the board's and their own, comments in random order, the facts. */
export async function reportOf(c, email, { all = null, events = null } = {}) {
  const d = directorOf(c, email);
  if (!d) return null;
  const k = keyOf(email);
  all ??= await allRates(c);
  const mine = all[k] ?? [];
  const self = await getSelf(c, email);
  const board = (qid) => avg(Object.values(all).flat().map((r) => r.ratings?.[qid]).filter((v) => typeof v === "number"));
  const rows = questionsFor(c, d).map((q) => {
    const vals = mine.map((r) => r.ratings?.[q.id]).filter((v) => typeof v === "number");
    return { id: q.id, title: q.title, n: vals.length, avg: vals.length >= FLOOR ? avg(vals) : null, board: board(q.id), self: typeof self?.ratings?.[q.id] === "number" && self?.sentAt ? self.ratings[q.id] : null };
  });
  const commentQs = [c.questions.comment, ...(isPresidentOf(c, email) ? c.questions.presidentComments ?? [] : [])].filter(Boolean);
  const comments = commentQs.map((q) => {
    const said = mine.map((r) => r.comments?.[q.id]).filter(Boolean);
    return { id: q.id, text: q.text, n: said.length, items: said.length >= FLOOR ? shuffle(said) : [] };
  });
  // Why colleagues said "—", per question, in random order: for the committee only (the endpoint strips it otherwise).
  const naWhy = questionsFor(c, d).map((q) => ({ id: q.id, title: q.title, items: shuffle(mine.map((r) => r.why?.[q.id]).filter(Boolean)) })).filter((x) => x.items.length);
  return { name: d.name, key: k, firstYear: !!d.firstYear, president: isPresidentOf(c, email), raters: mine.filter((r) => c.questions.director.some((q) => r.ratings?.[q.id] !== undefined)).length, rows, comments, naWhy,
    self: self?.sentAt ? { answers: self.answers, sentAt: self.sentAt } : null, facts: await factsOf(c, email, events),
    released: c.released?.[k] ?? null, commitments: c.commitments?.[k] ?? [] };
}

/** The board-wide results: averages per question, the board-as-a-whole answers, how many finished. No individual scores. */
export async function resultsOf(c) {
  const all = await allRates(c);
  const flat = Object.values(all).flat();
  const qs = [...c.questions.director, ...c.questions.president];
  const rows = qs.map((q) => { const v = flat.map((r) => r.ratings?.[q.id]).filter((x) => typeof x === "number"); return { id: q.id, title: q.title, n: v.length, avg: v.length >= FLOOR ? avg(v) : null }; });
  const bkeys = await listMetaKeys(`review:board:${c.id}:`);
  const B = (await Promise.all(bkeys.map((k) => getMeta(k)))).filter(Boolean);
  const boardRows = c.questions.board.map((q) => { const v = B.map((r) => r.ratings?.[q.id]).filter((x) => typeof x === "number"); return { id: q.id, title: q.title, n: v.length, avg: v.length >= FLOOR ? avg(v) : null }; });
  const execRows = (c.questions.executive ?? []).map((q) => { const v = B.map((r) => r.ratings?.[q.id]).filter((x) => typeof x === "number"); return { id: q.id, title: q.title, n: v.length, avg: v.length >= FLOOR ? avg(v) : null }; });
  const said = B.map((r) => r.comment).filter(Boolean);
  const progress = await progressOf(c);
  const owed = progress.reduce((n, p) => n + p.peersOwed, 0), sent = progress.reduce((n, p) => n + p.peersSent, 0);
  const execWhy = (c.questions.executive ?? []).map((q) => ({ id: q.id, title: q.title, items: shuffle(B.map((r) => r.why?.[q.id]).filter(Boolean)) })).filter((x) => x.items.length);
  return { rows, board: boardRows, executive: execRows, execWhy, boardComments: said.length >= FLOOR ? shuffle(said) : [], boardAnswered: B.length,
    completion: { selves: progress.filter((p) => p.self).length, directors: progress.length, reviews: sent, reviewsOwed: owed } };
}

/** Who has done what: names and counts, never answers. For the committee and the president. */
export async function progressOf(c) {
  return Promise.all(c.directors.map(async (d) => {
    const [self, done] = await Promise.all([getSelf(c, d.email), getDone(c, d.email)]);
    const owed = peersOf(c, d.email).length;
    // How many colleagues have rated them so far, and how many can (Andrew 23 Dec 2026: "a count of finished peer reviews
    // per director"). A count of the saved ratings about them, which carry no reviewer. The president is also rated by
    // the whole board in the executive questions, so theirs has no "of".
    const president = isPresidentOf(c, d.email);
    const ratedBy = (await listMetaKeys(`review:rate:${c.id}:${keyOf(d.email)}:`)).length;
    return { key: keyOf(d.email), name: d.name, firstYear: !!d.firstYear, president, committee: isCommittee(c, d.email),
      self: !!self?.sentAt, peersSent: done.peers.length, peersOwed: owed, board: !!done.board,
      ratedBy, raters: president || d.firstYear ? null : reviewersOf(c, d).length,
      finished: !!self?.sentAt && done.peers.length >= owed && !!done.board };
  }));
}

/**
 * The committee changed on a running review (Andrew, 15 Dec 2026: "the executive should be able to see what everyone
 * wrote about themselves"). Anyone on the board list (a tester, on a test review); nobody is emailed. Each change is
 * kept on the review with who made it.
 */
export async function setCommittee(c, emails, by, { testers = [] } = {}) {
  const roster = (await getRoster()) ?? [];
  const onList = new Set(roster.map((m) => lc(m.email)));
  const named = (e) => roster.find((m) => lc(m.email) === lc(e))?.name || e;
  const committee = [...new Set((emails ?? []).map(lc).filter((e) => onList.has(e) && (!c.test || testers.map(lc).includes(e))))];
  if (!committee.length) return { error: "Name the review committee: at least one person." };
  c.committee = committee; c.committeeNames = committee.map(named); c.committeeConfirmed = true;
  c.committeeLog = [...(c.committeeLog ?? []), { at: new Date().toISOString(), by, committee }];
  return { cycle: c };
}
/**
 * Whether this review's committee may read whole self-reviews while it runs. A review started from 15 Dec 2026 chose its
 * committee knowing that; an older one waits until the president or the VP saves its committee once (Review committee),
 * so nobody on a committee picked under the old rule reads more than they were picked to.
 */
export const committeeReadsSelf = (c) => c.committeeConfirmed === true;
/** A director's whole self-review, as sent: for the committee only, the moment it's in. Null until it is sent. */
export const fullSelf = (self) => self?.sentAt ? { answers: self.answers ?? {}, ratings: self.ratings ?? {}, why: self.why ?? {}, sentAt: self.sentAt } : null;

/** Everything a cycle has stored, for deleting it. */
export async function deleteCycleAll(c) {
  const keys = (await Promise.all([`review:self:${c.id}:`, `review:done:${c.id}:`, `review:rate:${c.id}:`, `review:board:${c.id}:`].map((p) => listMetaKeys(p)))).flat();
  for (const k of keys) await deleteMeta(k);
  await deleteMeta(`review:cycle:${c.id}`);
  return keys.length;
}

/* ---------- a sample cycle, made-up names, for seeing every screen ---------- */
const SAMPLE = [["Alex Morgan", true], ["Dana Cole"], ["Jordan Reyes"], ["Sam Okafor"], ["Lee Park"], ["Riley Tremblay"], ["Casey Lee"], ["Morgan Blake"], ["Taylor Singh"], ["Robin Ashe", false, true]];
const SAMPLE_NOTES = ["Brings new sponsors to every conversation.", "Always willing to help at the door.", "Could share updates from their area between meetings.",
  "Asks the question nobody else will.", "Follows up quickly after every meeting.", "Would love to see them at more events.", "Calm and fair when we disagree.", "Knows the agencies well."];
const SAMPLE_STRENGTHS = ["Clear about where ONGIA is going.", "Knows every partner agency by name.", "Calm when things go wrong at an event.", "Gets things done between meetings.", "Speaks well for ONGIA in public.", "Brings new people onto the board.", "Keeps meetings on time."];
const SAMPLE_IMPROVE = ["Share decisions with the board earlier.", "Delegate more of the event work.", "Send the papers a week ahead.", "Ask quieter directors for their view.", "Explain the budget in plainer terms.", "Give directors a clear job each.", "Check in between meetings."];
/** A finished cycle of made-up directors with made-up answers: only the testers see it; deleting it removes everything. */
export async function makeSample(by, testers) {
  const today = todayIso();
  const minus = (n) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86400e3).toISOString().slice(0, 10);
  const directors = SAMPLE.map(([name, , first]) => ({ email: `${name.toLowerCase().replace(/ /g, ".")}@example.invalid`, name, firstYear: !!first }));
  const c = { id: `sample-${rand().slice(0, 6).toLowerCase()}`, year: Number(today.slice(0, 4)) + 1, test: true, sample: true, createdAt: new Date().toISOString(), createdBy: by,
    selfOpens: minus(30), peerOpens: minus(23), closes: minus(2), committee: testers, president: directors[0].email, directors,
    questions: JSON.parse(JSON.stringify(QUESTIONS)), facts: Object.fromEntries(directors.map((d, i) => [keyOf(d.email), { meetings: `${8 - (i % 3)} of 8` }])),
    released: {}, commitments: {}, mail: {} };
  await putCycle(c);
  let seed = 7; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  for (const d of directors) {
    const base = 2.6 + rnd() * 2;
    const qs = questionsFor(c, d);
    await putMeta(selfKey(c, d.email), { answers: { delivered: "Led one of our trainings; brought in a new partner agency; helped at the Summit door.", grow: "Brought two new police services to the fall symposium; introduced a presenter from the border agency.", portfolio: "Moved forward slowly.", short: "Missed two meetings in the spring.", commit: "Attend every meeting; take on one event.", support: "Earlier notice of event needs.", next: "Help plan the next symposium." },
      ratings: Object.fromEntries(qs.map((q) => [q.id, Math.min(5, Math.max(1, Math.round(base + 0.6 + rnd())))])), savedAt: c.selfOpens, sentAt: c.selfOpens });
    await putMeta(doneKey(c, d.email), { peers: peersOf(c, d.email).map((p) => keyOf(p.email)), board: true });
  }
  for (const d of directors.filter((x) => !x.firstYear)) {
    const reviewers = directors.filter((x) => x.email !== d.email && !x.firstYear);
    const base = 2.4 + rnd() * 2.2;
    for (const [i] of reviewers.entries()) {
      const ratings = Object.fromEntries(questionsFor(c, d).map((q) => [q.id, rnd() < 0.12 ? "na" : Math.min(5, Math.max(1, Math.round(base + (rnd() - 0.5) * 2)))]));
      const comments = rnd() < 0.7 ? { note: SAMPLE_NOTES[(i + d.name.length) % SAMPLE_NOTES.length] } : {};
      if (isPresidentOf(c, d.email) && rnd() < 0.8) Object.assign(comments, { strength: SAMPLE_STRENGTHS[i % SAMPLE_STRENGTHS.length], improve: SAMPLE_IMPROVE[i % SAMPLE_IMPROVE.length] });
      await putMeta(`review:rate:${c.id}:${keyOf(d.email)}:${rand()}`, { ratings, comments });
    }
  }
  for (let i = 0; i < directors.length; i++) await putMeta(`review:board:${c.id}:${rand()}`, { ratings: { decisions: 3 + (i % 3), chance: 2 + (i % 4), priorities: 3 + (i % 2), informed: 4, forward: 3 + (i % 3) }, comment: ["Send papers a week ahead.", "More time on strategy, less on updates.", "", "Pair new directors with a mentor."][i % 4] });
  return c;
}

/**
 * A board member's address changed on the roster follows them into every board review, open or closed (Andrew 22 Dec
 * 2026: Kully's review emails still went to his old address, a mailbox now read by someone outside the board). The
 * review keeps its own copy of each address, and files each person's answers under a code made from it (keyOf), so
 * both move: the cycle's lists and fields, the testers, and their self-review, "done" mark and the ratings about them.
 * Returns how many reviews changed.
 */
export async function moveReviewAddresses(moved) {
  const pairs = (moved ?? []).map((m) => ({ from: lc(m.from), to: String(m.to ?? "").trim() })).filter((m) => m.from && m.to && m.from !== lc(m.to));
  if (!pairs.length) return 0;
  const byFrom = new Map(pairs.map((p) => [p.from, p.to]));
  const byKey = new Map(pairs.map((p) => [keyOf(p.from), keyOf(p.to)]));
  // Every string that is one of the old addresses, and every object key that is one or is its code, becomes the new one.
  const swap = (v) => {
    if (typeof v === "string") return byFrom.get(lc(v)) ?? (byKey.get(v) ?? v);
    if (Array.isArray(v)) return v.map(swap);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [byFrom.get(lc(k)) ?? byKey.get(k) ?? k, swap(x)]));
    return v;
  };
  let changed = 0;
  for (const key of await listMetaKeys("review:cycle:")) {
    const c = await getMeta(key);
    if (!c) continue;
    const next = swap(c);
    if (JSON.stringify(next) === JSON.stringify(c)) continue;
    next.id = c.id;   // never the cycle's own id
    await putMeta(key, next);
    changed++;
    // Their own answers and the ratings about them, filed under the old address's code.
    for (const [oldK, newK] of byKey) {
      for (const kind of ["self", "done"]) {
        const v = await getMeta(`review:${kind}:${c.id}:${oldK}`);
        if (v && !(await getMeta(`review:${kind}:${c.id}:${newK}`))) { await putMeta(`review:${kind}:${c.id}:${newK}`, v); await deleteMeta(`review:${kind}:${c.id}:${oldK}`); }
      }
      for (const k of await listMetaKeys(`review:rate:${c.id}:${oldK}:`)) {
        const v = await getMeta(k);
        await putMeta(k.replace(`:${oldK}:`, `:${newK}:`), v); await deleteMeta(k);
      }
    }
  }
  const t = await getMeta("review:testers");
  if (t) { const n = swap(t); if (JSON.stringify(n) !== JSON.stringify(t)) await putMeta("review:testers", n); }
  return changed;
}
