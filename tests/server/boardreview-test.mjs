// The board review (spec: chief-of-staff/board-review-spec.md; Andrew 24–25 Nov 2026). Made-up directors throughout.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
process.env.DESK_OWNERS = "pres@example.ca";
process.env.COSTING_USERS = "vp@example.ca";
delete process.env.MS_MAIL_FROM; delete process.env.RESEND_API_KEY;
const F = REPO + "netlify/functions/";
const api = (await import(F + "boardreview.mjs")).default;
const S = await import(F + "lib/store.mjs");
const R = await import(F + "lib/review.mjs");
const M = await import(F + "lib/reviewmail.mjs");
const { issueSession } = await import(F + "lib/auth.mjs");
const { todayIso } = await import(F + "lib/deadlines.mjs");
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const as = (email) => issueSession({ email, name: email.split("@")[0] });
const call = async (who, qs, method = "GET", body) => {
  const headers = { "content-type": "application/json", ...(who === "KEY" ? { "x-admin-key": "testkey" } : who ? { "x-review-key": as(who) } : {}) };
  const r = await api(new Request(`http://x/api/boardreview${qs}`, { method, headers, body: body ? JSON.stringify(body) : undefined }));
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
const day = (n) => new Date(Date.parse(`${todayIso()}T12:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);

const people = ["pres", "vp", "jh", "d1", "d2", "d3", "d4", "d5", "d6", "newbie"].map((n) => ({ email: `${n}@example.ca`, name: `${n[0].toUpperCase()}${n.slice(1)} Sample` }));
await S.putRoster(people);
// Who's in a review comes from each person's profile on the board list (Andrew 25 Nov 2026).
const profiles = (inIt, { president = "", vp = "", first = [] } = {}) => S.putRoster(people.map((m) => ({ ...m, review: inIt.includes(m.email), firstYear: first.includes(m.email), role: m.email === president ? "president" : m.email === vp ? "vp" : "" })));
const E = (n) => `${n}@example.ca`;

// Who may come in.
ok("with nobody ticked on the board list, nobody is in a review", (await R.rolesOf()).included.length === 0 && (await R.rolesOf()).president === "");
ok("the starting testers are the president, the VP and John Healy", JSON.stringify((await R.testersOf()).emails) === JSON.stringify(["pres@example.ca", "vp@example.ca", "j.healy@ongia.ca"]));
await R.putTesters({ emails: [E("pres"), E("vp"), E("jh")], open: false });
ok("a tester gets in", (await call(E("jh"), "")).status === 200);
ok("a director who isn't a tester is refused while it's closed", (await call(E("d1"), "")).status === 403);
ok("the desk's shared key is nobody here", (await call("KEY", "")).status === 401);
ok("no sign-in, no entry", (await call(null, "")).status === 401);
ok("only the president or VP can change the testers", (await call(E("jh"), "?testers=1", "PUT", { open: true })).status === 403);

// Testers-only: a cycle can hold only testers.
{ // Andrew, 30 Nov 2026: a test review is every tester on the board list, ticked or not (John Healy, an advisor, included).
  const t0 = await call(E("pres"), "?cycle=new", "POST", { selfOpens: day(0), peerOpens: day(7), closes: day(21), committee: [E("vp")] });
  const c0 = await R.getCycle(t0.cycle);
  ok("a test review takes every tester, ticked or not", c0 && c0.directors.length === 3 && c0.directors.some((d) => d.email === E("jh")) && c0.test === true, JSON.stringify(t0));
  await call(E("pres"), `?cycle=${c0.id}`, "DELETE");
}
await profiles([E("pres"), E("vp"), E("jh"), E("d1")], { president: E("pres"), vp: E("vp") });
const t1 = await call(E("pres"), "?cycle=new", "POST", { year: 2027, selfOpens: day(0), peerOpens: day(7), closes: day(21), directors: [E("pres"), E("vp"), E("jh"), E("d1")], committee: [E("vp"), E("jh")], president: E("pres") });
const tc = await R.getCycle(t1.cycle);
ok("while closed, a cycle keeps only the testers, and is a test", tc && tc.directors.length === 3 && !tc.directors.some((d) => d.email === E("d1")) && tc.test === true, JSON.stringify(t1));
// Andrew 9 Dec 2026: "John and I will be the review committee. So ensure I have access."
const pc = await call(E("pres"), "?cycle=new", "POST", { year: 2027, rolling: true, directors: [E("pres"), E("vp"), E("jh")], committee: [E("pres"), E("jh")], president: E("pres") });
const pcc = await R.getCycle(pc.cycle);
ok("the president can sit on the committee, with John", pc.status !== 400 && pcc?.committee?.includes(E("pres")) && pcc.committee.includes(E("jh")), JSON.stringify(pc));
const vpKey = R.keyOf(E("vp"));
const asPres = await call(E("pres"), `?cycle=${pcc.id}&report=${vpKey}`);
const asVp = await call(E("vp"), `?cycle=${pcc.id}&report=${R.keyOf(E("pres"))}`);
ok("on the committee, the president can open a colleague's report; the VP, not on it, can't open his", asPres.status !== 403 && asVp.status === 403, JSON.stringify([asPres.status, asPres.error, asVp.status]));
await call(E("pres"), `?cycle=${pcc.id}`, "DELETE");
ok("the opening email was tried for each director (no mail transport here)", t1.mail && t1.mail.failed?.length === 3);
await call(E("pres"), `?cycle=${tc.id}`, "DELETE");

// Advisors to the board (Andrew 25 Nov 2026): never reviewed, never reviewing; they can sit on the committee.
// Roles on the board list (Andrew 25 Nov 2026): the president, the VP, the advisors.
// An advisor is simply left unticked: John isn't in the review, and can sit on the committee.
await profiles([E("pres"), E("vp")], { president: E("pres"), vp: E("vp") });
ok("roles and ticks come from the board list", JSON.stringify(await R.rolesOf()) === JSON.stringify({ president: E("pres"), vp: E("vp"), included: [E("pres"), E("vp")], firstYear: [] }));
// …in a real review (open to the board). A test review takes every tester, as above.
await call(E("pres"), "?testers=1", "PUT", { open: true });
const ta = await call(E("pres"), "?cycle=new", "POST", { year: 2027, selfOpens: day(0), peerOpens: day(7), closes: day(21), directors: [E("pres"), E("vp"), E("jh")], committee: [E("vp"), E("jh")], president: E("vp") });
const tac = await R.getCycle(ta.cycle);
ok("someone not ticked is left out of the review, whatever the form sends", tac && tac.directors.length === 2 && !tac.directors.some((d) => d.email === E("jh")), JSON.stringify(ta));
ok("…but can sit on the committee, named", tac.committee.includes(E("jh")) && tac.committeeNames.includes("Jh Sample"));
ok("the president is the one marked on the board list, whatever the form said", tac.president === E("pres"));
ok("someone not in the review, on the committee, sees the progress and has no review of their own", Array.isArray((await call(E("jh"), `?cycle=${tac.id}`)).progress) && !(await call(E("jh"), `?cycle=${tac.id}`)).mine);
ok("nobody reviews someone not in it", !R.peersOf(tac, E("pres")).some((d) => d.email === E("jh")));
await call(E("pres"), `?cycle=${tac.id}`, "DELETE");
await call(E("pres"), "?testers=1", "PUT", { open: false });
await S.putRoster(people);

// Open it to the board, then a real-sized cycle: 8 directors, one in their first year.
await call(E("pres"), "?testers=1", "PUT", { open: true });
ok("open: a director on the board list gets in", (await call(E("d1"), "")).status === 200);
const dirs = ["pres", "vp", "jh", "d1", "d2", "d3", "d4", "newbie"].map(E);
await profiles(dirs, { president: E("pres"), vp: E("vp"), first: [E("newbie")] });
const made = await call(E("pres"), "?cycle=new", "POST", { year: 2027, selfOpens: day(0), peerOpens: day(7), closes: day(21), directors: dirs, committee: [E("vp"), E("jh")], president: E("pres"), firstYear: [E("newbie")] });
let c = await R.getCycle(made.cycle);
ok("the cycle has all eight", c.directors.length === 8 && c.test === false);
ok("a first-year director reviews nobody and isn't reviewed", R.peersOf(c, E("newbie")).length === 0 && !R.peersOf(c, E("d1")).some((d) => d.email === E("newbie")));
ok("the president gets the extra questions; nobody else does", R.questionsFor(c, R.directorOf(c, E("pres"))).length === 7 && R.questionsFor(c, R.directorOf(c, E("d1"))).length === 4);
ok("…they follow the role, not the name", R.questionsFor({ ...c, president: E("d1") }, R.directorOf(c, E("d1"))).length === 7 && R.questionsFor({ ...c, president: E("d1") }, R.directorOf(c, E("pres"))).length === 4);

// Week 1: self-reviews. Peers can't rate yet.
const rate7 = (v) => Object.fromEntries(c.questions.director.map((q) => [q.id, v]));
ok("no peer reviews in the self-review week", (await call(E("d1"), `?cycle=${c.id}&peer=${R.keyOf(E("d2"))}`, "POST", { ratings: rate7(4) })).status === 409);
const selfBody = (v) => ({ answers: { delivered: "Ran the spring training.", goals: "Spoke at two police conferences.", short: "Missed a meeting." }, ratings: rate7(v), send: true });
// Helps ONGIA grow (Andrew 26 Nov 2026): a rating for colleagues, and the person's own examples, needed to send.
ok("the 2026 goals are one of the four ratings", c.questions.director.length === 4 && c.questions.director.some((q) => q.id === "goals26" && /2026 goals/.test(q.text)));
{ const r = await call(E("d1"), `?cycle=${c.id}&self=1`, "POST", { ...selfBody(5), answers: { delivered: "Ran the spring training." } });
  ok("a self-review can't be sent without what they did toward the 2026 goals", r.status === 400 && /toward the 2026 goals/.test(r.error ?? r.body?.error ?? JSON.stringify(r)), JSON.stringify(r).slice(0, 200)); }
ok("sending a self-review needs every self-rating", (await call(E("d1"), `?cycle=${c.id}&self=1`, "POST", { answers: { delivered: "x" }, ratings: {}, send: true })).status === 400);
ok("a self-review sends", (await call(E("d1"), `?cycle=${c.id}&self=1`, "POST", selfBody(5))).status === 200);
ok("…and is then locked", (await call(E("d1"), `?cycle=${c.id}&self=1`, "POST", selfBody(3))).status === 409);
await call(E("d2"), `?cycle=${c.id}&self=1`, "POST", selfBody(4));

// The peer round opens on its date, whoever hasn't done their self-review.
c = { ...c, selfOpens: day(-8), peerOpens: day(-1) }; await R.putCycle(c);
ok("the peer round opens on its date even with self-reviews missing", R.phaseOf(c) === "peer");
const view = await call(E("d3"), `?cycle=${c.id}&peer=${R.keyOf(E("d1"))}`);
ok("a peer sees what the colleague delivered and did toward the 2026 goals, and nothing else of their self-review", view.delivered === "Ran the spring training." && view.goals === "Spoke at two police conferences." && !view.grew && !JSON.stringify(view).includes("Missed a meeting"), JSON.stringify(view).slice(0, 300));
ok("a reviewer never sees the colleague's self-ratings", !("ratings" in view) && !/"self"/.test(JSON.stringify(view)));
ok("the growth question is gone from the self-review", !c.questions.self.some((q) => q.id === "grow") && c.questions.self.some((q) => q.id === "goals"));
ok("a colleague with no self-review shows none", (await call(E("d3"), `?cycle=${c.id}&peer=${R.keyOf(E("d4"))}`)).delivered === null);
// Andrew, 15 Dec 2026: "the executive should be able to see what everyone wrote about themselves". The committee reads
// the whole self-review the moment it's sent; a director who isn't on it still sees only the two answers.
// A review started before 15 Dec 2026 (no committeeConfirmed): its committee was picked under the old rule, so whole
// self-reviews stay closed to it until the president or the VP saves the committee once.
{ const old = { ...(await R.getCycle(c.id)) }; delete old.committeeConfirmed; await R.putCycle(old);
  ok("an older review: the committee doesn't see whole self-reviews yet", !("full" in (await call(E("vp"), `?cycle=${c.id}&peer=${R.keyOf(E("d1"))}`))) && (await call(E("vp"), `?cycle=${c.id}&selfof=${R.keyOf(E("d2"))}`)).status === 409);
  ok("…and the page is told so", (await call(E("pres"), `?cycle=${c.id}`)).committeeReadsSelf === false);
  await call(E("pres"), `?cycle=${c.id}&committee=1`, "PUT", { committee: [E("vp"), E("jh")] });
  ok("…once the president saves the committee, it does", (await call(E("vp"), `?cycle=${c.id}&selfof=${R.keyOf(E("d2"))}`)).full?.answers && (await call(E("pres"), `?cycle=${c.id}`)).committeeReadsSelf === true); }
{ const asVp = await call(E("vp"), `?cycle=${c.id}&peer=${R.keyOf(E("d1"))}`);
  ok("on the committee, the VP reviewing d1 sees d1's whole self-review and self-ratings", asVp.full?.answers?.short === "Missed a meeting." && asVp.full.ratings && asVp.selfQuestions?.length === 4, JSON.stringify(asVp).slice(0, 300));
  ok("…a director not on it doesn't", !("full" in view) && !JSON.stringify(view).includes("Missed a meeting"));
  const so = await call(E("vp"), `?cycle=${c.id}&selfof=${R.keyOf(E("d2"))}`);
  ok("the committee can open any director's self-review from Progress", so.full?.answers?.short === "Missed a meeting." && so.name, JSON.stringify(so).slice(0, 200));
  ok("…a director who isn't on it can't", (await call(E("d3"), `?cycle=${c.id}&selfof=${R.keyOf(E("d2"))}`)).status === 403);
  ok("…and nobody sees one before it's sent", (await call(E("vp"), `?cycle=${c.id}&selfof=${R.keyOf(E("d4"))}`)).full === null);
  ok("only the president or the VP can change the committee", (await call(E("d3"), `?cycle=${c.id}&committee=1`, "PUT", { committee: [E("d3")] })).status === 403);
  ok("…it needs at least one person on the board list", (await call(E("pres"), `?cycle=${c.id}&committee=1`, "PUT", { committee: ["nobody@else.ca"] })).status === 400);
  const ch = await call(E("pres"), `?cycle=${c.id}&committee=1`, "PUT", { committee: [E("vp"), E("d3")] });
  ok("the president changes the committee of a running review", ch.status !== 400 && (await R.getCycle(c.id)).committee.join() === [E("vp"), E("d3")].join() && (await R.getCycle(c.id)).committeeLog?.at(-1)?.by === E("pres"), JSON.stringify(ch));
  ok("…the new member reads self-reviews at once, the one taken off can't", (await call(E("d3"), `?cycle=${c.id}&selfof=${R.keyOf(E("d2"))}`)).full?.answers && (await call(E("jh"), `?cycle=${c.id}&selfof=${R.keyOf(E("d2"))}`)).status === 403);
  await call(E("pres"), `?cycle=${c.id}&committee=1`, "PUT", { committee: [E("vp"), E("jh")] });
  c = await R.getCycle(c.id); }

// Peer reviews of d1: five raters, one says "not enough contact" on preparation.
const raters = ["pres", "vp", "jh", "d2", "d3", "d4"].map(E);
for (const [i, r] of raters.entries()) {
  const ratings = rate7(i < 3 ? 4 : 2); if (i === 5) ratings.prep = "na";
  if (i === 5) ok("a — with no reason is refused", (await call(r, `?cycle=${c.id}&peer=${R.keyOf(E("d1"))}`, "POST", { ratings })).status === 400);
  const out = await call(r, `?cycle=${c.id}&peer=${R.keyOf(E("d1"))}`, "POST", { ratings, comments: { note: `Comment ${i}` }, why: i === 5 ? { prep: "We've only met once, by phone." } : {} });
  if (out.status !== 200) ok(`rater ${i} sends`, false, JSON.stringify(out));
}
ok("a second review of the same colleague is refused", (await call(E("vp"), `?cycle=${c.id}&peer=${R.keyOf(E("d1"))}`, "POST", { ratings: rate7(1) })).status === 409);
ok("you can't review yourself", (await call(E("d1"), `?cycle=${c.id}&peer=${R.keyOf(E("d1"))}`, "POST", { ratings: rate7(5) })).status === 404);
ok("…nor a first-year director", (await call(E("d1"), `?cycle=${c.id}&peer=${R.keyOf(E("newbie"))}`, "POST", { ratings: rate7(5) })).status === 404);
ok("every question needs an answer, a number or —", (await call(E("d1"), `?cycle=${c.id}&peer=${R.keyOf(E("d2"))}`, "POST", { ratings: { prep: 4 } })).status === 400);

// What's stored: the ratings carry no reviewer at all.
const rateKeys = await S.listMetaKeys(`review:rate:${c.id}:`);
const stored = await Promise.all(rateKeys.map((k) => S.getMeta(k)));
const reviewerKeys = raters.map(R.keyOf);
ok("each rating is stored with no email, name or key of who wrote it", rateKeys.length === 6 && stored.every((r) => { const s = JSON.stringify(r); return !/@/.test(s) && !raters.some((e) => s.includes(e.split("@")[0])) && !reviewerKeys.some((k) => s.includes(k)); }), JSON.stringify(stored[0]));
ok("…and its key names only the colleague rated", rateKeys.every((k) => k.startsWith(`review:rate:${c.id}:${R.keyOf(E("d1"))}:`) && !reviewerKeys.some((rk) => k.endsWith(rk))));

// Progress: names and counts, never answers. The committee and the president see it; a director doesn't.
const prog = await call(E("vp"), `?cycle=${c.id}`);
ok("the committee sees who's done", prog.progress?.find((p) => p.name === "Vp Sample")?.peersSent === 1 && prog.progress.find((p) => p.name === "D1 Sample").self === true);
ok("…with no answers in it", !JSON.stringify(prog.progress).includes("Comment") && !JSON.stringify(prog.progress).includes("ratings"));
// How many colleagues have rated each director (Andrew 23 Dec 2026): a count of the ratings about them, and how many can.
{
  const d1 = prog.progress.find((p) => p.name === "D1 Sample"), d2 = prog.progress.find((p) => p.name === "D2 Sample");
  ok("each director shows how many colleagues have rated them, of how many can", d1.ratedBy === 6 && d1.raters === 6 && d2.ratedBy === 0 && d2.raters === 6, JSON.stringify({ d1, d2 }));
  ok("the president's is a count only (the whole board rates them in the executive questions)", prog.progress.find((p) => p.president).raters === null);
  ok("a first-year director has none to count", prog.progress.find((p) => p.firstYear).raters === null);
}
ok("the president sees the progress too", Array.isArray((await call(E("pres"), `?cycle=${c.id}`)).progress));
ok("a director doesn't", (await call(E("d2"), `?cycle=${c.id}`)).progress === undefined);

// Reminders stop for anyone finished.
ok("someone with colleagues left is still owed a reminder", (await M.stillToDo(c, R.directorOf(c, E("d2")))) !== null);
const d5 = R.directorOf(c, E("newbie"));
await call(E("newbie"), `?cycle=${c.id}&self=1`, "POST", selfBody(3));
ok("the board part needs the executive questions too", (await call(E("newbie"), `?cycle=${c.id}&board=1`, "POST", { ratings: { decisions: 4, chance: 3 } })).status === 400);
await call(E("newbie"), `?cycle=${c.id}&board=1`, "POST", { ratings: { priorities: 4, informed: 5, forward: 3 }, comment: "The executive should send papers a week ahead." });
ok("a director who has finished gets no more reminders", (await M.stillToDo(c, d5)) === null);
ok("the board questions go once", (await call(E("newbie"), `?cycle=${c.id}&board=1`, "POST", { ratings: { decisions: 4, chance: 3 } })).status === 409);

// Close it. Reports.
c = { ...c, closes: day(-1), peerOpens: day(-7), selfOpens: day(-14) }; await R.putCycle(c);
ok("a director can't read a colleague's report", (await call(E("d2"), `?cycle=${c.id}&report=${R.keyOf(E("d1"))}`)).status === 403);
ok("…nor their own before it's released", (await call(E("d1"), `?cycle=${c.id}&report=${R.keyOf(E("d1"))}`)).status === 403);
ok("…nor the board-wide results", (await call(E("d1"), `?cycle=${c.id}&results=1`)).status === 403);
const rep = (await call(E("vp"), `?cycle=${c.id}&report=${R.keyOf(E("d1"))}`)).report;
const prep = rep?.rows.find((r) => r.id === "prep"), follow = rep?.rows.find((r) => r.id === "follow");
ok("the committee reads it: six raters, an average where five or more rated", rep.raters === 6 && follow.n === 6 && follow.avg === 3, JSON.stringify(follow));
ok("— never counts: five ratings on preparation, averaged without it", prep.n === 5 && prep.avg === 3.2, JSON.stringify(prep));
ok("their own rating sits beside it", follow.self === 5);
ok("the committee reads why someone said —, with no name", rep.naWhy?.[0]?.id === "prep" && rep.naWhy[0].items[0] === "We've only met once, by phone.");
ok("no comment box per colleague any more (one written feedback, at the end)", rep.comments.length === 0);
ok("the report holds no reviewer", !/@/.test(JSON.stringify(rep.rows)) && !JSON.stringify(rep).includes("Vp Sample"));
const rep2 = (await call(E("vp"), `?cycle=${c.id}&report=${R.keyOf(E("d2"))}`)).report;
ok("with fewer than five raters, no average", rep2.rows.every((r) => r.avg === null));
ok("the president reads the board-wide results", (await call(E("pres"), `?cycle=${c.id}&results=1`)).status === 200);
ok("…but not a director's report", (await call(E("pres"), `?cycle=${c.id}&report=${R.keyOf(E("d1"))}`)).status === 403);
ok("only the committee releases", (await call(E("d1"), `?cycle=${c.id}&release=${R.keyOf(E("d1"))}`, "POST")).status === 403);
const rel = await call(E("jh"), `?cycle=${c.id}&release=${R.keyOf(E("d1"))}`, "POST");
// Released, they're emailed (Andrew 26 Nov 2026). No mail is set up here, so it comes back as not sent, saying why.
ok("releasing emails them, and says if it didn't go", rel.status === 200 && rel.mail && (rel.mail.sent || rel.mail.failed), JSON.stringify(rel));
ok("released: the director reads their own report", (await call(E("d1"), `?cycle=${c.id}&report=${R.keyOf(E("d1"))}`)).status === 200);
ok("…still not a colleague's", (await call(E("d1"), `?cycle=${c.id}&report=${R.keyOf(E("d2"))}`)).status === 403);
await call(E("vp"), `?cycle=${c.id}&notes=${R.keyOf(E("d1"))}`, "PUT", { meetings: "6 of 8", commitments: ["Attend every meeting", "Lead one event"] });
ok("the committee records meetings and commitments", (await call(E("d1"), `?cycle=${c.id}&report=${R.keyOf(E("d1"))}`)).report.commitments.length === 2);
// A PDF copy (Andrew 26 Nov 2026): the committee any; the director their own once released; nobody else.
const raw = async (who, qs) => api(new Request(`http://x/api/boardreview${qs}`, { headers: { "x-review-key": as(who) } }));
{ const r = await raw(E("vp"), `?cycle=${c.id}&report=${R.keyOf(E("d1"))}&pdf=1`); const b = Buffer.from(await r.arrayBuffer());
  ok("the committee downloads a report as a PDF", r.status === 200 && r.headers.get("content-type") === "application/pdf" && b.subarray(0, 4).toString() === "%PDF" && /attachment; filename=".*annual review/.test(r.headers.get("content-disposition")), r.status);
  const { writeFileSync } = await import("node:fs"); writeFileSync(process.env.REVIEW_PDF_OUT || "/tmp/review-sample.pdf", b); }
ok("the director downloads their own, once released", (await raw(E("d1"), `?cycle=${c.id}&report=${R.keyOf(E("d1"))}&pdf=1`)).status === 200);
ok("…but not a colleague's", (await raw(E("d1"), `?cycle=${c.id}&report=${R.keyOf(E("d2"))}&pdf=1`)).status === 403);
ok("…and someone not yet released can't download theirs", (await raw(E("d2"), `?cycle=${c.id}&report=${R.keyOf(E("d2"))}&pdf=1`)).status === 403);

// A sample cycle: made-up names, only for the testers.
const s = await call(E("pres"), "?sample=1", "POST");
ok("a sample is made", !!s.cycle);
ok("a tester sees it", (await call(E("jh"), `?cycle=${s.cycle}`)).sample === true);
ok("a director who isn't a tester doesn't", (await call(E("d1"), `?cycle=${s.cycle}`)).status === 404);
const srep = await call(E("jh"), `?cycle=${s.cycle}&report=${R.keyOf("alex.morgan@example.invalid")}`);
ok("its president's report has the extra questions and averages", srep.report?.rows.length === 7 && srep.report.rows.some((r) => r.avg !== null), JSON.stringify(srep).slice(0, 200));
ok("only the president or VP can delete", (await call(E("jh"), `?cycle=${s.cycle}`, "DELETE")).status === 403);
await call(E("pres"), `?cycle=${s.cycle}`, "DELETE");
ok("deleting removes it and every answer", !(await R.getCycle(s.cycle)) && (await S.listMetaKeys(`review:rate:${s.cycle}:`)).length === 0);

// The emails read right.
const om = M.openMessage(c, R.directorOf(c, E("d1")));
ok("the opening email: self-review first, the date, the peer round, and that ratings are anonymous", /self-review/.test(om.text) && /about 15 minutes/.test(om.text) && /saved without your name/.test(om.text) && !/\n\n\n/.test(om.text) && om.subject === "Board review 2027: your self-review");
ok("a first-year director's says they won't rate or be rated", /first year/.test(M.openMessage(c, d5).text));

// Andrew, 29 Nov 2026: no dates. Each director opens for review when their self-review is in; the president closes it.
{
  const cr = { ...c, id: `${c.id}-r`, rolling: true, selfBy: "", closedAt: null, selfOpens: day(0), peerOpens: "", closes: "" };
  await R.putCycle(cr);
  const peer = (who, of, body = { ratings: rate7(4) }) => call(E(who), `?cycle=${cr.id}&peer=${R.keyOf(E(of))}`, "POST", body);
  ok("a review with no dates is open from the start", R.phaseOf(cr) === "open");
  const before = await peer("d2", "d1");
  ok("you can't review a colleague before your own self-review is in", before.status === 409 && /your own self-review first/.test(JSON.stringify(before)));
  // One review, three parts (Andrew, 30 Nov 2026): parts 2 and 3 go in with the self-review.
  const whole = (v) => ({ ...selfBody(v), exec: { ratings: { priorities: v, informed: v, forward: v } }, pres: { ratings: { meetings: v, direction: v, followup: v } }, comment: "Keep the papers coming early." });
  const half = await call(E("d2"), `?cycle=${cr.id}&self=1`, "POST", selfBody(4));
  ok("a review without the executive part is refused, and says which", half.status === 400 && /Executive team/.test(JSON.stringify(half)));
  const noPres = await call(E("d2"), `?cycle=${cr.id}&self=1`, "POST", { ...whole(4), pres: undefined });
  ok("…and without the president's part", noPres.status === 400 && /president's leadership/.test(JSON.stringify(noPres)));
  const sent = await call(E("d2"), `?cycle=${cr.id}&self=1`, "POST", whole(4));
  ok("the whole review goes in: the executive part is done, and the president's ratings are stored without a name", sent.status === 200 && (await R.getDone(cr, E("d2"))).board === true && (await R.getDone(cr, E("d2"))).pres === true && (await S.listMetaKeys(`review:rate:${cr.id}:${R.keyOf(E("pres"))}:`)).length === 1 && !JSON.stringify(await S.getMeta((await S.listMetaKeys(`review:rate:${cr.id}:${R.keyOf(E("pres"))}:`))[0])).includes("@"));
  ok("…and the president's own review has no part 3", R.presidentFor(cr, E("pres")) === null && R.presidentFor(cr, E("d2"))?.email === E("pres"));
  ok("a colleague reviewing the president answers the same four questions as for anyone", R.peerQuestionsFor(cr, R.directorOf(cr, E("pres"))).length === 4);
  ok("sending a self-review tells everyone who reviews that director", sent.status === 200 && sent.mail && (await S.getMeta(`review:mail:${cr.id}`))?.ready?.[R.keyOf(E("d2"))] !== undefined);
  ok("…which is every colleague but first-years and themselves", R.reviewersOf(cr, R.directorOf(cr, E("d2"))).every((x) => x.email !== E("d2") && !x.firstYear) && R.reviewersOf(cr, R.directorOf(cr, E("d2"))).length === cr.directors.filter((x) => !x.firstYear).length - 1);
  const notYet = await peer("d2", "d1");
  ok("…and a colleague whose self-review isn't in can't be reviewed yet", notYet.status === 409 && /hasn't sent their self-review/.test(JSON.stringify(notYet)));
  await call(E("d1"), `?cycle=${cr.id}&self=1`, "POST", whole(4));
  ok("once both are in, the review goes", (await peer("d2", "d1")).status === 200);
  const msg = M.readyMessage(cr, R.directorOf(cr, E("d3")), R.directorOf(cr, E("d1")), false);
  ok("the email names who is ready, and asks for your own self-review first if it isn't in", /D1 is ready for your review/.test(msg.subject) && /Send your own first, and then you can review D1/.test(msg.text) && !/review D1 now/.test(msg.text) && !/\n\n\n/.test(msg.text));
  ok("the opening email has no peer-round date", !/second email|On .* you'll get/.test(M.openMessage(cr, R.directorOf(cr, E("d1"))).text) && /You'll get an email each time a colleague is ready/.test(M.openMessage(cr, R.directorOf(cr, E("d1"))).text));
  ok("only the president or VP can close it", (await call(E("d3"), `?cycle=${cr.id}&close=1`, "POST")).status === 403);
  ok("the president closes it", (await call(E("pres"), `?cycle=${cr.id}&close=1`, "POST")).status === 200 && R.phaseOf(await R.getCycle(cr.id)) === "closed");
  ok("after closing, no more reviews", (await peer("d1", "d2")).status === 409);
  // Reopening (Andrew, 24 Dec 2026: closed too soon). Every answer is kept; reviews can be sent again.
  ok("only the president or VP can reopen it", (await call(E("d3"), `?cycle=${cr.id}&reopen=1`, "POST")).status === 403);
  ok("the president reopens it: open again, who and when kept", (await call(E("pres"), `?cycle=${cr.id}&reopen=1`, "POST")).status === 200 && R.phaseOf(await R.getCycle(cr.id)) === "open" && (await R.getCycle(cr.id)).reopened?.[0]?.by === E("pres"));
  ok("…the reviews already sent are still there", (await peer("d2", "d1")).status === 409);
  ok("…and a colleague can be reviewed again", (await peer("d1", "d2")).status === 200);
  ok("reopening an open review is refused", (await call(E("pres"), `?cycle=${cr.id}&reopen=1`, "POST")).status === 409);
}


// Deadlines that hold (Andrew, 24 Dec 2026: "once that date hits, 11:59 p.m., after that it closes for the self-review
// … You could still do your peer review until that deadline closes. And then when that deadline closes, it's done").
{
  const c0 = (await R.newCycle({ year: 2031, rolling: true, selfBy: "2031-01-10", peerBy: "2031-01-20", committee: [E("jh")] }, E("pres"), { testersOnly: true, testers: [E("pres"), E("vp"), E("jh")] })).cycle;
  ok("a review takes a peer-review date too", c0.selfBy === "2031-01-10" && c0.peerBy === "2031-01-20");
  ok("the peer date can't come before the self date", /on or after/.test((await R.newCycle({ year: 2031, rolling: true, selfBy: "2031-01-10", peerBy: "2031-01-05", committee: [E("jh")] }, E("pres"), { testersOnly: true, testers: [E("pres"), E("vp"), E("jh")] })).error ?? ""));
  await R.putCycle(c0);
  const [a, b] = c0.directors.filter((d) => !R.isPresidentOf(c0, d.email));
  const body4 = { ...selfBody(4), exec: { ratings: { priorities: 4, informed: 4, forward: 4 } }, pres: { ratings: { meetings: 4, direction: 4, followup: 4 } } };
  const sendSelf = (who, today) => R.saveSelf(c0, who.email, { ...body4, send: true }, today);
  const onDay = await sendSelf(a, "2031-01-10");
  ok("on the self-review date itself (to 11:59 p.m.), a self-review can still be sent", !onDay.error, JSON.stringify(onDay));
  const late = await sendSelf(b, "2031-01-11");
  ok("the day after, a self-review is refused, saying when it closed", late.status === 409 && /closed at 11:59 p\.m\./.test(late.error), JSON.stringify(late));
  ok("…and a draft can't be saved either", (await R.saveSelf(c0, b.email, { answers: { delivered: "x" } }, "2031-01-11")).status === 409);
  ok("…while the review is still open for peer reviews", R.phaseOf(c0, "2031-01-15") === "open" && R.selfClosed(c0, "2031-01-15"));
  ok("on the peer-review date the review is open; the day after it is closed", R.phaseOf(c0, "2031-01-20") === "open" && R.phaseOf(c0, "2031-01-21") === "closed");
  const peerLate = await R.sendPeer(c0, b.email, R.keyOf(a.email), { ratings: Object.fromEntries(c0.questions.director.map((q) => [q.id, 4])) }, "2031-01-21");
  ok("after the peer date, a peer review is refused", peerLate.status === 409);
  ok("reopening with a peer date already passed is refused", /passed/.test((await R.reopenCycle({ ...c0 }, E("pres"), { peerBy: "2031-01-20" }, "2031-01-22")).error ?? ""));
  const re = await R.reopenCycle({ ...c0 }, E("pres"), { selfBy: "2031-01-25", peerBy: "2031-01-30" }, "2031-01-22");
  ok("reopening with new dates opens it again, self-reviews included", R.phaseOf(re.cycle, "2031-01-22") === "open" && !R.selfClosed(re.cycle, "2031-01-22"));
  ok("checkDates keeps a date not sent, and refuses a bad order", R.checkDates({ peerBy: "2031-02-01" }, c0).dates.selfBy === "2031-01-10" && !!R.checkDates({ selfBy: "2031-02-02", peerBy: "2031-02-01" }, c0).error);
}

// The backup sign-in by email (Andrew, 30 Nov 2026: Peglar's Microsoft sign-in said "The credential is invalid").
{
  const links = async () => S.listMetaKeys("review:link:");
  const before = (await links()).length;
  const r1 = await call(null, "?signin=email", "POST", { email: E("d3") });
  const made = (await links()).filter((k) => true);
  ok("a board member asks for a link: one is made (the email is tried), and the answer gives nothing away", r1.status === 200 && /If that address is on the ONGIA board list/.test(r1.said) && made.length === before + 1);
  const r2 = await call(null, "?signin=email", "POST", { email: "stranger@example.com" });
  ok("someone not on the board list gets the same answer, and no link", r2.status === 200 && r2.said === r1.said && (await links()).length === before + 1);
  await call(null, "?signin=email", "POST", { email: E("d3") });
  ok("one link a minute per address", (await links()).length === before + 1);
  const token = made.at(-1).slice("review:link:".length);
  const inn = await call(null, "?signin=link", "POST", { token });
  ok("the link signs them in to the review, as themselves", inn.status === 200 && /^r1\./.test(inn.session) && inn.me.email === E("d3"));
  ok("…once only", (await call(null, "?signin=link", "POST", { token })).status === 401);
  const t2 = await R.makeSignInLink(E("d4"), Date.now() - 16 * 60e3);
  ok("…and not after 15 minutes", (await call(null, "?signin=link", "POST", { token: t2 })).status === 401);
  ok("a made-up link does nothing", (await call(null, "?signin=link", "POST", { token: "x".repeat(32) })).status === 401);
}

// Andrew, 28 Nov 2026: an open review picks up reworded questions; a closed one keeps what it ran with.
{
  const R = await import("../../netlify/functions/lib/review.mjs");
  const old = (sel, clo) => ({ selfOpens: sel, peerOpens: sel, closes: clo, questions: { director: [{ id: "prep", title: "Prepared", text: "Attends meetings" }], self: [{ id: "portfolio", text: "How did my area of responsibility move forward?" }] } });
  const open = R.freshWording(old("2020-01-01", "2999-01-01"));
  ok("an open review takes the new wording, by question id", open.questions.director[0].title === "Prepared and contributes" && /show up prepared/.test(open.questions.director[0].text) && open.questions.director.length === 4 && /strengthen my portfolio/.test(open.questions.self.find((q) => q.id === "portfolio").text));
  const closed = R.freshWording(old("2020-01-01", "2020-02-01"));
  ok("a closed review keeps the wording it ran with", closed.questions.director[0].title === "Prepared");
  ok("an open review gains the new 2026 goals question, second in the self-review", open.questions.self[1].id === "goals" && /Go-To Centre/.test(open.questions.self[1].text) && open.questions.self.some((q) => q.id === "portfolio"));
  ok("a closed review doesn't", !closed.questions.self.some((q) => q.id === "goals"));
  ok("an open review takes the president's three and the executive's four", (() => { const x = R.freshWording({ ...old("2020-01-01", "2999-01-01"), questions: { ...old().questions, president: [{ id: "account", title: "Holds to the rules", text: "x" }] } }); return x.questions.president.map((q) => q.id).join() === "meetings,direction,followup" && x.questions.executive.length === 3 && x.questions.boardComment.id === "feedback" && x.questions.comment === null; })());
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
