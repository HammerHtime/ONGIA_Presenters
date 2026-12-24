import { json, fail, text } from "./lib/http.mjs";
import { verifyIdToken, signinConfig } from "./lib/auth.mjs";
import { getRoster, listEvents } from "./lib/store.mjs";
import {
  testersOf, putTesters, mayManage, mayEnter, issueReviewSession, reviewWho, getCycle, putCycle, listCycles, phaseOf, directorOf,
  isCommittee, isPresidentOf, peersOf, setCommittee, fullSelf, committeeReadsSelf, questionsFor, newCycle, getSelf, getDone, saveSelf, sendPeer, sendBoard, factsOf, reportOf,
  resultsOf, progressOf, deleteCycleAll, makeSample, keyOf, FLOOR, SCALE, rolesOf, readyToReview, closeCycle, reopenCycle, checkDates, selfClosed, peerQuestionsFor, presidentFor,
  makeSignInLink, useSignInLink,
} from "./lib/review.mjs";
import { openMail, remindOne, releaseMail, readyMail, sendSignInLink } from "./lib/reviewmail.mjs";
import { siteUrl } from "./lib/site.mjs";
import { reportPdf } from "./lib/reviewpdf.mjs";

/**
 * The board review (lib/review.mjs), on its own page /board with its own sign-in.
 *
 *   POST /api/boardreview?signin=1                     { idToken, nonce } → a review session (the review and nothing else)
 *   GET  /api/boardreview                              who I am, whether it's open, the cycles I can see
 *   GET  /api/boardreview?cycle=…                      that cycle as I may see it: my part; the progress (committee, president)
 *   GET  /api/boardreview?cycle=…&peer=<key>           reviewing one colleague: their questions, what they delivered, the facts
 *   POST /api/boardreview?cycle=…&self=1               { answers, ratings, send }
 *   POST /api/boardreview?cycle=…&peer=<key>           { ratings, comments }  (once; stored with no reviewer)
 *   POST /api/boardreview?cycle=…&board=1              { ratings, comment }   (once)
 *   GET  /api/boardreview?cycle=…&report=<key>         a director's report: the committee any; the director their own once released
 *   GET  /api/boardreview?cycle=…&results=1            the board-wide results: the committee and the president
 *   POST /api/boardreview?cycle=…&release=<key>        the committee releases a director's report to them
 *   PUT  /api/boardreview?cycle=…&notes=<key>          { meetings, commitments } the committee's own record
 *   POST /api/boardreview?cycle=…&remind=<key>         the committee: a reminder to one director now
 *   POST /api/boardreview?cycle=new                    the president or VP: { year, selfOpens, peerOpens, closes, directors, committee, president, firstYear }
 *   POST /api/boardreview?sample=1                     the president or VP: a finished cycle of made-up directors, to see every screen
 *   DELETE /api/boardreview?cycle=…                    the president or VP: the cycle and every answer in it
 *   GET/PUT /api/boardreview?testers=1                 the president or VP: { emails, open }
 */
export default async (req) => {
  const url = new URL(req.url);
  const q = (k) => url.searchParams.get(k);
  if (req.method === "POST" && q("signin") === "email") return emailLink(req);
  if (req.method === "POST" && q("signin") === "link") return linkIn(req);
  if (req.method === "POST" && q("signin")) return signIn(req);
  const who = reviewWho(req);
  if (!who) return fail("Sign in to see the board review.", 401);
  if (!(await mayEnter(who.email))) return fail("The board review isn't open to you yet.", 403);
  const manage = mayManage(who.email);

  if (q("testers")) {
    if (!manage) return fail("Only the president and the VP can change who tests the review.", 403);
    if (req.method === "GET") return json(await testersOf());
    if (req.method !== "PUT") return fail("Not allowed.", 405);
    const body = await req.json().catch(() => ({}));
    const had = await testersOf();
    const emails = [...new Set((Array.isArray(body.emails) ? body.emails : had.emails).map((e) => text(e, 200).toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))];
    if (!emails.some((e) => mayManage(e))) return fail("Keep the president or the VP on the list.");
    const open = typeof body.open === "boolean" ? body.open : had.open;
    const next = { emails, open, ...(open !== had.open ? { openChanged: { at: new Date().toISOString(), by: who.email, open } } : { openChanged: had.openChanged }) };
    await putTesters(next);
    return json(next);
  }

  if (req.method === "POST" && q("sample")) {
    if (!manage) return fail("Only the president and the VP can make a sample.", 403);
    const c = await makeSample(who.email, (await testersOf()).emails);
    return json({ cycle: c.id });
  }

  if (req.method === "POST" && q("cycle") === "new") {
    if (!manage) return fail("Only the president and the VP can open a review.", 403);
    const t = await testersOf();
    const made = await newCycle(await req.json().catch(() => ({})), who.email, { testersOnly: !t.open, testers: t.emails.map((e) => e.toLowerCase()) });
    if (made.error) return fail(made.error);
    await putCycle(made.cycle);
    const mail = await openMail(made.cycle).catch((e) => ({ error: e.message }));
    return json({ cycle: made.cycle.id, mail });
  }

  if (!q("cycle")) return home(who, manage);
  const c = await getCycle(q("cycle"));
  if (!c) return fail("No such review.", 404);
  const me = directorOf(c, who.email);
  const committee = isCommittee(c, who.email), president = isPresidentOf(c, who.email);
  // A sample (made-up directors) is for the testers to see every screen: each of them sees it as the committee does.
  const testers = (await testersOf()).emails.map((e) => e.toLowerCase());
  if (c.sample && !testers.includes(who.email.toLowerCase())) return fail("No such review.", 404);
  if (!me && !committee && !manage) return fail("You aren't in this review.", 403);

  if (req.method === "DELETE") {
    if (!manage) return fail("Only the president and the VP can delete a review.", 403);
    const n = await deleteCycleAll(c);
    console.log(`review: cycle ${c.id} deleted by ${who.email} (${n} answers)`);
    return json({ deleted: true });
  }

  const pk = q("peer");
  if (pk && req.method === "GET") {
    if (!me) return fail("You aren't in this review.", 403);
    const target = peersOf(c, who.email).find((d) => keyOf(d.email) === pk);
    if (!target) return fail("That isn't one of the colleagues you review.", 404);
    if (c.rolling && phaseOf(c) === "open" && !(await getDone(c, who.email)).peers.includes(pk)) { const r = await readyToReview(c, who.email, target); if (r) return fail(r, 409); }
    const self = await getSelf(c, target.email);
    const done = await getDone(c, who.email);
    return json({ name: target.name, key: pk, president: isPresidentOf(c, target.email), sent: done.peers.includes(pk), phase: phaseOf(c),
      // Peers see only what the colleague delivered: the rest of a self-review is for the committee and their own report.
      delivered: self?.sentAt ? self.answers.delivered : null,
      // …and how they helped ONGIA grow, beside the rating for it (Andrew 26 Nov 2026).
      grew: self?.sentAt ? self.answers.grow ?? null : null,
      goals: self?.sentAt ? self.answers.goals ?? null : null,
      // The committee reads the whole self-review, the moment it's in (Andrew, 15 Dec 2026).
      ...(committee && committeeReadsSelf(c) ? { full: fullSelf(self), selfQuestions: questionsFor(c, target) } : {}),
      facts: await factsOf(c, target.email), questions: peerQuestionsFor(c, target), comments: [c.questions.comment, ...(isPresidentOf(c, target.email) ? c.questions.presidentComments ?? [] : [])].filter(Boolean), scale: SCALE });
  }
  // The committee reads anyone's whole self-review once it's sent, during the review too (Andrew, 15 Dec 2026).
  if (q("selfof") && req.method === "GET") {
    if (!committee) return fail("Only the review committee reads a director's whole self-review.", 403);
    if (!committeeReadsSelf(c)) return fail("Whole self-reviews open to the committee once the president or the VP confirms who is on it (Review committee).", 409);
    const d = c.directors.find((x) => keyOf(x.email) === q("selfof"));
    if (!d) return fail("No such director in this review.", 404);
    return json({ name: d.name, key: keyOf(d.email), president: isPresidentOf(c, d.email), full: fullSelf(await getSelf(c, d.email)), selfQuestions: questionsFor(c, d) });
  }
  // The president or the VP changes the committee of a review already running; nobody is emailed.
  if (req.method === "PUT" && q("committee")) {
    if (!manage) return fail("Only the president and the VP can change the review committee.", 403);
    const r = await setCommittee(c, (await req.json().catch(() => ({}))).committee, who.email, { testers: (await testersOf()).emails });
    if (r.error) return fail(r.error);
    await putCycle(r.cycle);
    console.log(`review: cycle ${c.id} committee set by ${who.email} to ${r.cycle.committee.length}`);
    return json({ committee: r.cycle.committeeNames });
  }
  if (req.method === "POST" && pk) { const r = await sendPeer(c, who.email, pk, await req.json().catch(() => ({}))); return r.error ? fail(r.error, r.status) : json(r); }
  if (req.method === "POST" && q("self")) {
    const r = await saveSelf(c, who.email, await req.json().catch(() => ({})));
    if (r.error) return fail(r.error, r.status);
    // A review with no dates: the moment a self-review is sent, everyone who reviews this director is told (Andrew,
    // 29 Nov 2026: "everyone should get notified that board member A … is looking for their review").
    if (c.rolling && r.self?.sentAt) r.mail = await readyMail(c, me).catch((e) => ({ error: e.message }));
    return json(r);
  }
  if (req.method === "POST" && q("close")) {
    if (!manage) return fail("Only the president and the VP can close a review.", 403);
    if (!c.rolling) return fail("This review closes on its date.", 409);
    if (c.closedAt) return fail("This review is already closed.", 409);
    await closeCycle(c, who.email);
    console.log(`review: cycle ${c.id} closed by ${who.email}`);
    return json({ closed: true });
  }
  if (req.method === "POST" && q("reopen")) {
    if (!manage) return fail("Only the president and the VP can reopen a review.", 403);
    if (!c.rolling || phaseOf(c) !== "closed") return fail("This review isn't closed.", 409);
    const d = checkDates(await req.json().catch(() => ({})), c);
    if (d.error) return fail(d.error);
    const r = await reopenCycle(c, who.email, d.dates);
    if (r.error) return fail(r.error, 409);
    console.log(`review: cycle ${c.id} reopened by ${who.email}`);
    return json({ reopened: true, selfBy: r.cycle.selfBy, peerBy: r.cycle.peerBy });
  }
  // The two deadlines (Andrew, 24 Dec 2026): self-reviews lock after 11:59 p.m. on the first, the review closes after
  // 11:59 p.m. on the second. Nobody is emailed.
  if (req.method === "PUT" && q("dates")) {
    if (!manage) return fail("Only the president and the VP can change the deadlines.", 403);
    if (!c.rolling) return fail("This review runs on its own dates.", 409);
    const d = checkDates(await req.json().catch(() => ({})), c);
    if (d.error) return fail(d.error);
    await putCycle({ ...c, ...d.dates });
    return json(d.dates);
  }
  if (req.method === "POST" && q("board")) { const r = await sendBoard(c, who.email, await req.json().catch(() => ({}))); return r.error ? fail(r.error, r.status) : json(r); }

  const rk = q("report");
  if (rk && req.method === "GET") {
    const d = c.directors.find((x) => keyOf(x.email) === rk);
    if (!d) return fail("No such director in this review.", 404);
    const own = d.email.toLowerCase() === who.email.toLowerCase();
    // The committee reads every report; a director (the president too) reads their own, once the committee releases it.
    if (!committee && !(own && c.released?.[rk])) return fail(own ? "Your report isn't released yet: the committee releases it, usually at your one-on-one." : "Only the review committee can read a director's report.", 403);
    if (phaseOf(c) !== "closed") return fail("Reports are made when the peer round closes.", 409);
    // A PDF copy (Andrew 26 Nov 2026): for the one-on-one, and for them to keep. Same report, same rules on who may read it.
    if (q("pdf")) {
      const R = await reportOf(c, d.email);
      if (!committee) delete R.naWhy;
      const name = `${R.name} - ONGIA annual review ${c.year}.pdf`.replace(/[^\w .,()-]+/g, "");
      return new Response(await reportPdf(c, R, { floor: FLOOR }), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
    }
    const report = await reportOf(c, d.email);
    if (!committee) delete report.naWhy;
    return json({ report, floor: FLOOR, scale: SCALE });
  }
  if (q("results") && req.method === "GET") {
    if (!committee && !president) return fail("The board-wide results are for the committee and the president.", 403);
    if (phaseOf(c) !== "closed") return fail("The results are made when the peer round closes.", 409);
    return json({ results: await resultsOf(c), floor: FLOOR });
  }
  if (req.method === "POST" && q("release")) {
    if (!committee) return fail("The review committee releases reports.", 403);
    if (phaseOf(c) !== "closed") return fail("Reports are made when the peer round closes.", 409);
    const k = q("release");
    if (!c.directors.some((d) => keyOf(d.email) === k)) return fail("No such director in this review.", 404);
    c.released = { ...(c.released ?? {}), [k]: { at: new Date().toISOString(), by: who.email } };
    await putCycle(c);
    // They're told it's ready (Andrew 26 Nov 2026), with a button to read it; a sample emails nobody.
    const mail = await releaseMail(c, c.directors.find((d) => keyOf(d.email) === k)).catch((e) => ({ failed: e.message }));
    return json({ released: c.released[k], mail });
  }
  if (req.method === "PUT" && q("notes")) {
    if (!committee) return fail("Only the review committee keeps these.", 403);
    const k = q("notes");
    if (!c.directors.some((d) => keyOf(d.email) === k)) return fail("No such director in this review.", 404);
    const body = await req.json().catch(() => ({}));
    if (body.meetings !== undefined) c.facts = { ...(c.facts ?? {}), [k]: { ...(c.facts?.[k] ?? {}), meetings: text(body.meetings, 40) } };
    if (Array.isArray(body.commitments)) c.commitments = { ...(c.commitments ?? {}), [k]: body.commitments.map((x) => text(x, 300)).filter(Boolean).slice(0, 3) };
    await putCycle(c);
    return json({ ok: true });
  }
  if (req.method === "POST" && q("remind")) {
    if (!committee) return fail("The review committee sends reminders.", 403);
    const d = c.directors.find((x) => keyOf(x.email) === q("remind"));
    if (!d) return fail("No such director in this review.", 404);
    const r = await remindOne(c, d).catch((e) => ({ error: e.message }));
    return r.error ? fail(`The reminder didn't go: ${r.error}`, 502) : json(r);
  }
  if (req.method !== "GET") return fail("Not allowed.", 405);
  return cycleView(c, who, { me, committee, president, manage });
};

// The backup sign-in. The answer is the same whether or not the address is on the board list, so it tells nobody who is.
async function emailLink(req) {
  const body = await req.json().catch(() => ({}));
  const email = text(body.email, 200).toLowerCase();
  const said = { ok: true, said: "If that address is on the ONGIA board list, a sign-in link is on its way. Check your email." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("Type your full ONGIA email address.");
  const member = ((await getRoster()) ?? []).find((m) => String(m.email).toLowerCase() === email);
  if (!member || !(await mayEnter(email))) return json(said);
  const token = await makeSignInLink(email);
  if (!token) return json(said);
  const r = await sendSignInLink({ email, name: member.name }, `${siteUrl()}/board#link=${token}`).catch((e) => ({ failed: e.message }));
  if (r?.failed) console.log(`review: sign-in link to ${email} didn't go: ${r.failed}`);
  return json(said);
}
async function linkIn(req) {
  const body = await req.json().catch(() => ({}));
  const email = await useSignInLink(body.token);
  if (!email) return fail("That link has expired or was already used. Ask for a new one below.", 401);
  if (!(await mayEnter(email))) return fail(`The board review isn't open to ${email} yet.`, 403);
  const member = ((await getRoster()) ?? []).find((m) => String(m.email).toLowerCase() === email);
  return json({ session: issueReviewSession({ email, name: member?.name || email }), me: { email, name: member?.name || email } });
}

async function signIn(req) {
  if (!signinConfig()) return fail("Microsoft sign-in isn't set up on this site yet.", 503);
  if (!process.env.ADMIN_KEY) return fail("The site isn't set up for signing in yet.", 503);
  const body = await req.json().catch(() => null);
  let person;
  try { person = await verifyIdToken(text(body?.idToken, 20000), text(body?.nonce, 200)); }
  catch (e) { return fail(e.message, 401); }
  if (!(await mayEnter(person.email))) return fail(`The board review isn't open to ${person.email} yet.`, 403);
  const member = ((await getRoster()) ?? []).find((m) => String(m.email).toLowerCase() === person.email);
  const name = member?.name || person.name;
  return json({ session: issueReviewSession({ email: person.email, name }), me: { email: person.email, name } });
}

/** Who I am, whether it's open to the board, and the cycles I can see. */
async function home(who, manage) {
  const t = await testersOf();
  const tester = t.emails.map((e) => e.toLowerCase()).includes(who.email.toLowerCase());
  const cycles = (await listCycles()).filter((c) => (c.sample ? tester : manage || directorOf(c, who.email) || isCommittee(c, who.email)));
  return json({ me: { email: who.email, name: who.name, manage, tester }, open: !!t.open,
    cycles: cycles.map((c) => ({ id: c.id, year: c.year, test: !!c.test, sample: !!c.sample, phase: phaseOf(c), rolling: !!c.rolling, selfBy: c.selfBy ?? "", peerBy: c.peerBy ?? "", selfOpens: c.selfOpens, peerOpens: c.peerOpens, closes: c.closes,
      directors: c.directors.length, mine: !!directorOf(c, who.email), committee: isCommittee(c, who.email) })),
    roster: manage ? ((await getRoster()) ?? []).map((m) => ({ email: m.email, name: m.name, role: m.role ?? "", review: m.review === true, firstYear: m.firstYear === true })) : undefined, testers: manage ? t : undefined, roles: manage ? await rolesOf() : undefined });
}

/** A cycle as this person may see it. */
async function cycleView(c, who, { me, committee, president, manage }) {
  const phase = phaseOf(c);
  const out = { id: c.id, year: c.year, test: !!c.test, sample: !!c.sample, phase, rolling: !!c.rolling, selfBy: c.selfBy ?? "", peerBy: c.peerBy ?? "", selfClosed: selfClosed(c), closedAt: c.closedAt ?? null, selfOpens: c.selfOpens, peerOpens: c.peerOpens, closes: c.closes,
    committee: c.committeeNames ?? c.directors.filter((d) => isCommittee(c, d.email)).map((d) => d.name), president: c.directors.find((d) => isPresidentOf(c, d.email))?.name ?? "",
    roles: { director: !!me, committee, president, manage }, questions: c.questions, scale: SCALE, floor: FLOOR, committeeReadsSelf: committeeReadsSelf(c),
    // For the president and the VP: who is on the committee now, and the board list to change it from.
    ...(manage ? { committeeEmails: c.committee ?? [], board: ((await getRoster()) ?? []).map((m) => ({ email: m.email, name: m.name })) } : {}) };
  if (me) {
    const [self, done] = await Promise.all([getSelf(c, who.email), getDone(c, who.email)]);
    const peers = peersOf(c, who.email);
    const theirs = await Promise.all(peers.map((d) => getSelf(c, d.email)));
    out.mine = { firstYear: !!me.firstYear, self: self ? { answers: self.answers, ratings: self.ratings, why: self.why ?? {}, sentAt: self.sentAt ?? null } : null,
      selfQuestions: questionsFor(c, me), board: done.board, pres: !!done.pres,
      // Part 3 of my review: the president I rate (none if I am the president, or in my first year).
      presStep: presidentFor(c, who.email) ? { name: presidentFor(c, who.email).name } : null,
      // ready: their self-review is in, so (once mine is too) I can review them now.
      peers: peers.map((d, i) => ({ key: keyOf(d.email), name: d.name, president: isPresidentOf(c, d.email), sent: done.peers.includes(keyOf(d.email)), ready: !!theirs[i]?.sentAt })),
      released: c.released?.[keyOf(who.email)] ? keyOf(who.email) : null };
  }
  if (committee || president) out.progress = await progressOf(c);
  if (committee) out.notes = Object.fromEntries(c.directors.map((d) => [keyOf(d.email), { meetings: c.facts?.[keyOf(d.email)]?.meetings ?? "", commitments: c.commitments?.[keyOf(d.email)] ?? [], released: c.released?.[keyOf(d.email)] ?? null }]));
  return json(out);
}


