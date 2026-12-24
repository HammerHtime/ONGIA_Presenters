import { esc } from "./text.mjs";
import { layout, sendReviewMail } from "./mail.mjs";
import { siteUrl } from "./site.mjs";
import { formatDate, todayIso } from "./deadlines.mjs";
import { putMeta, getMeta } from "./store.mjs";
import { rolesOf, listCycles, phaseOf, peersOf, getSelf, getDone, keyOf, isCommittee, reviewersOf, isPresidentOf } from "./review.mjs";

/**
 * The board review's emails (lib/review.mjs): one when a cycle opens (the self-review), one when the peer round opens,
 * and a reminder every three days to anyone not finished, which stops once they are. Each has one button to /board.
 * A test cycle's subject starts [TEST]. A sample cycle (made-up names) never emails. Failures are logged by the morning run.
 */
const REMIND_EVERY = 3;
const first = (name) => String(name ?? "").trim().split(/\s+/)[0] || "";
const day = (iso) => formatDate(iso);
const dayBefore = (iso) => new Date(Date.parse(`${iso}T12:00:00Z`) - 86400e3).toISOString().slice(0, 10);
const tag = (c) => (c.test ? "[TEST] " : "");
const committeeNames = (c) => c.committeeNames ?? c.directors.filter((d) => isCommittee(c, d.email)).map((d) => d.name);
// "A, B and C" (Andrew's test, 30 Nov 2026: the footer read "A and B and C").
const andList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0] ?? "");
const FOOTER = (c) => `ONGIA board review ${c.year} · review committee: ${andList(committeeNames(c)) || "to be named"}`;
const replyTo = (c) => c.committee?.[0] || undefined;
const strip = (l) => String(l).replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
// Exact, not overstated: who has reviewed whom is kept (for the progress counts); what each person said never carries their name.
// Who they'll review, said naturally (Andrew 26 Nov 2026: "your 1 colleague … Asking to review 1 person?"): one colleague by
// name, several by number.
const whom = (c, d) => { const p = peersOf(c, d.email); return p.length === 1 ? esc(p[0].name) : `your ${p.length} colleagues`; };
const RATINGS = (c) => c.questions?.director?.length ?? 7;
// A test review with too few people for scores (Andrew's first test: two people): said up front, so nobody is surprised.
const testNote = (c) => (c.test && c.directors.length < 6
  ? `This is a test with just ${c.directors.length} people${c.directors.length === 2 ? ", and each of you reviews the other" : ""}. A score shows only once 5 colleagues have given one, so for now the report will say "not enough".` : "");
const ANON = "Your ratings are saved without your name. Nobody, the committee included, can tell which ones are yours.";

function message(c, d, subject, heading, lines, label) {
  const button = { label, href: `${siteUrl()}/board` };
  const all = [`Hello ${esc(first(d.name))},`, ...lines].filter(Boolean);
  return { to: d.email, replyTo: replyTo(c), subject: `${tag(c)}${subject}`, html: layout({ heading, lines: all, button, footer: FOOTER(c) }),
    text: [heading, "", ...all.map((l) => `${strip(l)}\n`), `${label}: ${button.href}`, "", "--", FOOTER(c)].join("\n") };
}

/** The backup sign-in: a one-time link to the review, for 15 minutes. */
export async function sendSignInLink(person, url) {
  const heading = "Your sign-in link";
  const lines = [`Hello ${esc(first(person.name) || "there")},`, "Here is your link to the ONGIA annual review. It works once, for the next 15 minutes.", "If you didn't ask for it, you can ignore this email."];
  const button = { label: "Open the review", href: url };
  return send({ to: person.email, subject: "Your sign-in link: ONGIA annual review", html: layout({ heading, lines, button, footer: "ONGIA annual review" }),
    text: [heading, "", ...lines.map((l) => `${strip(l)}\n`), `Open the review: ${url}`, "", "--", "ONGIA annual review"].join("\n") });
}

/** When a cycle opens: the self-review. */
export function openMessage(c, d) {
  const peers = peersOf(c, d.email).length;
  // A review with no dates (Andrew, 29 Nov 2026): self-review first; each colleague opens for review as their self-review comes in.
  if (c.rolling) return message(c, d, `Board review ${c.year}: your self-review`, "Your self-review is open", [
    `The ${c.year} board review has started. Every director, the president included, gets honest feedback from colleagues and sets a few commitments for ${Number(c.year) + 1}. The aim is to help each of us do better.`,
    `Start with your review. It has three parts, sent together: your self-review (what you delivered, what you did toward the ${c.year} goals, and what you'll take on in ${Number(c.year) + 1}), a few ratings of the executive team, and a few on the president's leadership. It takes about 20 minutes.${c.selfBy ? ` Please send it by <b>${esc(day(c.selfBy))}</b>: self-reviews close at 11:59 p.m. that day, and one not sent by then can't be sent.` : ""}`,
    peers ? `Once you've sent yours, you can review each colleague whose review is in. You'll get an email each time a colleague is ready. Each one is ${RATINGS(c)} quick ratings, about 2 minutes, so you can do a few whenever you have time.${c.peerBy ? ` Peer reviews close at 11:59 p.m. on <b>${esc(day(c.peerBy))}</b>.` : ""}`
      : "This is your first year on the board, so this time you won't rate colleagues and they won't rate you. Once your self-review is in, you'll also do the executive team review.",
    peers ? ANON : "",
    testNote(c),
  ], "Start my self-review");
  return message(c, d, `Board review ${c.year}: your self-review`, "Your self-review is open", [
    `The ${c.year} board review has started. Every director, the president included, gets honest feedback from colleagues and sets a few commitments for ${Number(c.year) + 1}. The aim is to help each of us do better.`,
    `Start with your self-review: what you delivered, where you fell short, and what you'll take on in ${Number(c.year) + 1}. It takes about 15 minutes. Please send it by <b>${esc(day(dayBefore(c.peerOpens)))}</b>.`,
    peers ? `On ${esc(day(c.peerOpens))} you'll get a second email asking you to review ${whom(c, d)}. It's ${RATINGS(c)} quick ratings${peers === 1 ? " and takes about 2 minutes" : " per person, about 2 minutes each"}.`
      : "This is your first year on the board, so this time you won't rate colleagues and they won't rate you. You'll still do the executive team review.",
    peers ? ANON : "",
    testNote(c),
  ], "Start my self-review");
}

/** When the peer round opens. */
export function peerMessage(c, d) {
  const peers = peersOf(c, d.email).length;
  const one = peers === 1 ? first(peersOf(c, d.email)[0].name) : "";
  return message(c, d, `Board review ${c.year}: ${one ? `review ${one}` : "review your colleagues"}`, one ? `Time to review ${one}` : "Time to review your colleagues", [
    peers ? `The self-review week is over. You can now review ${whom(c, d)} and do the executive team review.`
      : "The self-review week is over. You can now do the executive team review.",
    peers ? `${peers === 1 ? "It's" : "Each colleague is"} ${RATINGS(c)} quick ratings and an optional comment, about 2 minutes. Where you haven't had enough contact with someone to judge, choose —. You can stop and pick up later on the same phone or computer.` : "",
    `Please finish by <b>${esc(day(c.closes))}</b>.`,
    peers ? ANON : "",
    testNote(c),
  ], peers === 1 ? "Start the review" : peers ? "Review my colleagues" : "Answer the executive questions");
}

/** A colleague's self-review is in: they're ready for this director's review (a review with no dates). */
export function readyMessage(c, to, d, toSent) {
  const n = first(d.name);
  const qs = RATINGS(c) + (!c.rolling && isPresidentOf(c, d.email) ? c.questions?.president?.length ?? 0 : 0);
  return message(c, to, `Board review ${c.year}: ${n} is ready for your review`, `${n} is ready for your review`, [
    toSent ? `${esc(d.name)} has sent their self-review, so you can review ${esc(n)} now. It's ${qs} quick ratings and takes about 2 minutes.`
      : `${esc(d.name)} has sent their self-review. Send your own first, and then you can review ${esc(n)}: ${qs} quick ratings, about 2 minutes.`,
    c.rolling && c.peerBy ? `Peer reviews close at 11:59 p.m. on <b>${esc(day(c.peerBy))}</b>; after that the review is closed.` : "",
    ANON,
    testNote(c),
  ], toSent ? `Review ${n}` : "Start my self-review");
}
/** Everyone who reviews this director, told that they're ready. Kept in the mail log; a failure is listed there. */
export async function readyMail(c, d) {
  if (!real(c) || !d) return { skipped: "a sample" };
  const out = [];
  for (const r of reviewersOf(c, d)) out.push(await send(readyMessage(c, r, d, !!(await getSelf(c, r.email))?.sentAt)));
  const m = (await getMeta(`review:mail:${c.id}`)) ?? {};
  await putMeta(`review:mail:${c.id}`, { ...m, ready: { ...(m.ready ?? {}), [keyOf(d.email)]: { at: new Date().toISOString(), sent: out.filter((x) => x.sent).length, failed: out.filter((x) => x.failed) } } });
  return { sent: out.filter((x) => x.sent).length, failed: out.filter((x) => x.failed) };
}

/** What a director still has to do, in a few words, or null when finished. */
export async function stillToDo(c, d, today = todayIso()) {
  const phase = phaseOf(c, today);
  if (phase === "scheduled" || phase === "closed") return null;
  const [self, done] = await Promise.all([getSelf(c, d.email), getDone(c, d.email)]);
  const left = [];
  if (!self?.sentAt) left.push("your self-review");
  if (c.rolling && self?.sentAt) {
    // Only colleagues whose self-reviews are in can be reviewed yet.
    const peers = peersOf(c, d.email);
    const ready = (await Promise.all(peers.map(async (p) => (!done.peers.includes(keyOf(p.email)) && (await getSelf(c, p.email))?.sentAt ? p : null)))).filter(Boolean);
    if (ready.length) left.push(ready.length === 1 ? `your review of ${first(ready[0].name)}` : `${ready.length} colleagues ready for your review`);
    if (!done.board) left.push("the executive team review");
  }
  if (phase === "peer") {
    const peers = peersOf(c, d.email);
    const owed = peers.filter((p) => !done.peers.includes(keyOf(p.email))).length;
    if (owed) left.push(`${owed} of ${peers.length} colleague${peers.length === 1 ? "" : "s"}`);
    if (!done.board) left.push("the executive team review");
  }
  return left.length ? left : null;
}

export async function reminderMessage(c, d, left, today = todayIso()) {
  if (c.rolling) {
    const list = left.length > 1 ? `${left.slice(0, -1).join(", ")} and ${left.at(-1)}` : left[0];
    const by = (c.selfBy && left.includes("your self-review") ? ` Self-reviews close at 11:59 p.m. on <b>${esc(day(c.selfBy))}</b>.` : "")
      + (c.peerBy ? ` Peer reviews close at 11:59 p.m. on <b>${esc(day(c.peerBy))}</b>.` : "");
    return message(c, d, "Reminder: board review", "A few minutes left to do", [`Still to do: ${esc(list)}.${by} Thank you.`], "Finish my review");
  }
  const closes = phaseOf(c, today) === "self" ? dayBefore(c.peerOpens) : c.closes;
  const list = left.length > 1 ? `${left.slice(0, -1).join(", ")} and ${left.at(-1)}` : left[0];
  return message(c, d, `Reminder: board review, by ${day(closes)}`, "A few minutes left to do", [
    `Still to do: ${esc(list)}.`,
    `Please finish by <b>${esc(day(closes))}</b>. Thank you.`,
  ], "Finish my review");
}

// Replies reach the president, as named on the board roster (Andrew 2 Dec 2026), never a per-review field.
async function send(msg) {
  const replyTo = msg.replyTo ?? ((await rolesOf().catch(() => null))?.president || undefined);
  const r = await sendReviewMail({ ...msg, ...(replyTo ? { replyTo } : {}) }).catch((e) => ({ skipped: true, reason: e.message }));
  return r?.skipped ? { to: msg.to, failed: r.reason } : { to: msg.to, sent: true };
}
const real = (c) => !c.sample;

/** Every director, the opening email. */
export async function openMail(c) {
  if (!real(c)) return { skipped: "a sample" };
  const out = [];
  for (const d of c.directors) out.push(await send(openMessage(c, d)));
  await putMeta(`review:mail:${c.id}`, { ...((await getMeta(`review:mail:${c.id}`)) ?? {}), opened: new Date().toISOString() });
  return { sent: out.filter((x) => x.sent).length, failed: out.filter((x) => x.failed) };
}

/** When the committee releases someone's report (Andrew 26 Nov 2026): it's ready to read, with a PDF to keep. */
export function releasedMessage(c, d) {
  return message(c, d, `Board review ${c.year}: your report is ready`, "Your review is ready to read", [
    `The review committee has released your report from the ${c.year} board review. It has your colleagues' ratings and comments, your self-review, and the commitments you agreed with the committee.`,
    "Comments appear without names. You can read it any time and download a PDF copy to keep.",
  ], "Read my report");
}
export async function releaseMail(c, d) {
  if (!real(c) || !d) return { skipped: "a sample" };
  const r = await send(releasedMessage(c, d));
  const m = (await getMeta(`review:mail:${c.id}`)) ?? {};
  await putMeta(`review:mail:${c.id}`, { ...m, released: { ...(m.released ?? {}), [keyOf(d.email)]: { at: new Date().toISOString(), ...(r.failed ? { failed: r.failed } : { sent: true }) } } });
  return r;
}

/** A reminder to one director now (the committee's Remind). */
export async function remindOne(c, d) {
  if (!real(c)) return { error: "A sample doesn't send email." };
  const left = await stillToDo(c, d);
  if (!left) return { error: `${d.name} has nothing left to do.` };
  const r = await send(await reminderMessage(c, d, left));
  if (r.failed) return { error: r.failed };
  const m = (await getMeta(`review:mail:${c.id}`)) ?? {};
  await putMeta(`review:mail:${c.id}`, { ...m, reminded: { ...(m.reminded ?? {}), [keyOf(d.email)]: todayIso() } });
  return { sent: true };
}

/**
 * The morning run: the peer round's email on its first day, and a reminder every three days to anyone not finished.
 * Nobody is sent the same email twice in a day; a finished director gets nothing more.
 */
export async function runReviewMail(today = todayIso()) {
  const out = [];
  for (const c of (await listCycles()).filter(real)) {
    // A review with no dates sends its emails as things happen (readyMail); reminders are the committee's Remind.
    if (c.rolling) continue;
    const phase = phaseOf(c, today);
    if (phase === "scheduled" || phase === "closed") continue;
    const m = (await getMeta(`review:mail:${c.id}`)) ?? {};
    m.reminded ??= {};
    if (phase === "peer" && !m.peer) {
      for (const d of c.directors) out.push({ cycle: c.id, kind: "peer", ...(await send(peerMessage(c, d))) });
      m.peer = today;
      for (const d of c.directors) m.reminded[keyOf(d.email)] = today;
    } else {
      const since = (iso) => Math.round((Date.parse(today) - Date.parse(iso)) / 86400e3);
      for (const d of c.directors) {
        const last = m.reminded[keyOf(d.email)] || (phase === "self" ? c.selfOpens : m.peer || c.peerOpens);
        if (since(last) < REMIND_EVERY) continue;
        const left = await stillToDo(c, d, today);
        if (!left) continue;
        out.push({ cycle: c.id, kind: "reminder", ...(await send(await reminderMessage(c, d, left, today))) });
        m.reminded[keyOf(d.email)] = today;
      }
    }
    await putMeta(`review:mail:${c.id}`, m);
  }
  return out;
}
