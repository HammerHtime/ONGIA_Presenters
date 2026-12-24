// ONGIA Board › Review (spec: chief-of-staff/board-review-spec.md; Andrew 25 Nov 2026), driven as the testers would use it.
// The sample review is all made-up names; the test review holds only the three testers, as it would on the live site.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const { issueSession } = await import(REPO + "netlify/functions/lib/auth.mjs");
const { issueReviewSession } = await import(REPO + "netlify/functions/lib/review.mjs");
const D = new URL(".", import.meta.url).pathname;
const S = "http://127.0.0.1:8788", H = { "x-admin-key": "testkey", "content-type": "application/json" };
const api = async (p, i = {}) => (await fetch(S + p, { ...i, headers: { ...H, ...(i.headers ?? {}) } })).json();
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };

// The three testers on the board list (the president, the VP and John Healy), plus one director who isn't a tester.
const r0 = (await api("/api/roster")).members ?? [];
const need = [["president@ongia.ca", "Andrew Hammond"], ["vp_operations@ongia.ca", "Jacqulyn Taylor"], ["j.healy@ongia.ca", "John Healy"], ["d.sample@ongia.ca", "Dana Sample"]];
const members = [...r0]; for (const [email, name] of need) if (!members.some((m) => m.email === email)) members.push({ name, email });
// Each person's profile (Andrew 25 Nov 2026): "Annual 360 review?" ticked for the president, the VP and a director;
// John Healy, an advisor, is left unticked. The president and the VP marked by role.
const role = { "president@ongia.ca": "president", "vp_operations@ongia.ca": "vp" };
await api("/api/roster", { method: "PUT", body: JSON.stringify({ members: members.map((m) => ({ ...m, role: role[m.email] ?? "", review: ["president@ongia.ca", "vp_operations@ongia.ca", "d.sample@ongia.ca"].includes(m.email), firstYear: false })) }) });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const open = async (vp, { desk, review } = {}) => {
  const page = await b.newPage({ viewport: vp, deviceScaleFactor: 2 });
  await page.addInitScript(([d, r]) => { try { if (d) sessionStorage.setItem("ongia-admin-key", d); if (r) localStorage.setItem("ongia-rv-session", r); } catch {} }, [desk ?? "", review ?? ""]);
  page.errs = []; page.on("pageerror", (e) => page.errs.push(String(e)));
  page.popups = []; page.on("dialog", (d) => { page.popups.push(d.message()); d.accept(); });
  return page;
};
const go = async (p, hash = "") => { await p.goto(`${S}/board.html${hash}`, { waitUntil: "networkidle" }); await p.waitForTimeout(700); };
const desk = (email, name) => issueSession({ email, name });
const PHONE = { width: 390, height: 844 }, WIDE = { width: 1200, height: 900 };

// Signed out: Microsoft, with the email link as the backup (Andrew, 30 Nov 2026).
let p = await open(PHONE);
await go(p);
ok("signed out: Sign in with Microsoft, and Microsoft not working? folded under it", await p.locator("#ms").count() === 1 && /Microsoft not working\?/.test(await p.locator("main").innerText()));
await p.locator("summary", { hasText: "Microsoft not working" }).click();
await p.locator("#lk").fill("d.sample@ongia.ca"); await p.locator("#lkgo").click(); await p.waitForTimeout(800);
ok("…asking for a link says to check your email, whoever it is", /a sign-in link is on its way/.test(await p.locator("#lksaid").innerText()));
await p.screenshot({ path: `${D}boardreview-signin-phone.png`, fullPage: true });
await p.close(); p = await open(PHONE);
await go(p, "#link=" + "x".repeat(32));
ok("an old or made-up link says so and offers a new one", /expired or was already used/.test(await p.locator("main").innerText()));
ok("no page errors (sign-in)", p.errs.length === 0, p.errs.join(" | "));
await p.close();

// Someone who isn't a tester: refused.
p = await open(PHONE, { review: issueReviewSession({ email: "d.sample@ongia.ca", name: "Dana Sample" }) });
await go(p);
ok("a director who isn't a tester is refused while it's in testing", /isn't open to you/.test(await p.locator("main").innerText()), await p.locator("main").innerText());
await p.close();

// The president, through the desk's own sign-in in this tab: the sample.
p = await open(PHONE, { desk: desk("president@ongia.ca", "Andrew Hammond") });
await go(p);
ok("the president gets in with the desk's sign-in, and sees it's in testing", /Testing: only the testers can see this/.test(await p.locator("main").innerText()));
await p.locator("summary", { hasText: "Run a review" }).click();
await p.locator("#sample").click(); await p.waitForTimeout(1500);
let text = await p.locator("main").innerText();
ok("a sample opens: made-up names, closed, every director's progress", /every name and answer here is made up/.test(text) && /Alex Morgan/.test(text) && /Robin Ashe/.test(text), text.slice(0, 400));
// Participation counts for everyone (Andrew 26 Nov 2026): self-review, colleagues rated out of owed, board questions.
ok("progress shows how much each person did, never answers", /Self ✓ · 8\/8 · Exec ✓/.test(text) && /Counts only: nobody can see who rated whom/.test(text) && !/Brings new sponsors/.test(text), text.slice(0, 500));
ok("nothing scrolls sideways on a phone", !(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
await p.screenshot({ path: `${D}boardreview-progress-phone.png`, fullPage: true });
await p.locator(".row", { hasText: "Alex Morgan" }).locator("a", { hasText: "Report" }).click(); await p.waitForTimeout(1000);
text = await p.locator("main").innerText();
ok("the president's report: 7 questions, averages, the facts, the self-review", (await p.locator(".bar").count()) === 7 && /Chairs meetings/.test(text) && /board meetings/.test(text) && /Self-review/.test(text), text.slice(0, 500));
ok("…and the committee's part: meetings, commitments", await p.locator("#mt").count() === 1);
await p.screenshot({ path: `${D}boardreview-report-phone.png`, fullPage: true });
await p.locator("a.back").click(); await p.waitForTimeout(800);
await p.locator("a", { hasText: "Board-wide results" }).click(); await p.waitForTimeout(1000);
text = await p.locator("main").innerText();
ok("board-wide results: no individual scores, and no board-as-a-whole section", /Board-wide/.test(text) && !/board as a whole/i.test(text) && !/Alex Morgan/.test(text), text.slice(0, 500));
ok("…and the executive team", /executive team/i.test(text) && /Moves priorities forward/.test(text));
ok("no page errors (president)", p.errs.length === 0, p.errs.join(" | "));
await p.close();

// The VP starts a test review: only the three testers can be in it.
p = await open(WIDE, { desk: desk("vp_operations@ongia.ca", "Jacqulyn Taylor") });
await go(p, "#/new");
text = (await p.locator("main").innerText()).replace(/\s+/g, " ");
ok("a test review is every tester: the president, the VP and John (an advisor, testing), not the director who isn't a tester", /In the review · 3/i.test(text) && /Andrew Hammond President/.test(text) && /Jacqulyn Taylor VP/.test(text) && /John Healy/.test(text) && !/Dana Sample/.test(text), text.slice(0, 500));
ok("John can be on the committee too", await p.locator('[data-cm="j.healy@ongia.ca"]').count() === 1);
ok("the president starts on the committee (Andrew 9 Dec 2026), the VP doesn't", await p.locator('[data-cm="president@ongia.ca"]').isChecked() && await p.locator('[data-cm="president@ongia.ca"]').isEnabled() && !(await p.locator('[data-cm="vp_operations@ongia.ca"]').isChecked()));
// The rest of this walk-through has the VP and John as the committee, as it was written.
await p.locator('[data-cm="president@ongia.ca"]').uncheck(); await p.locator('[data-cm="vp_operations@ongia.ca"]').check();
await p.locator('[data-cm="j.healy@ongia.ca"]').check();
// The review counts days in Toronto, as the server does.
const day = (n) => new Date(Date.now() + n * 86400e3).toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
ok("two deadlines, each optional: self-reviews close, then peer reviews close (Andrew, 24 Dec 2026)", await p.locator("#d1").count() === 1 && await p.locator("#d2").count() === 1 && await p.locator("#d3").count() === 0 && /After the first date nobody can send a self-review; after the second the review closes by itself/.test(await p.locator("main").innerText()));
await p.locator("#d1").fill(day(7));
await p.screenshot({ path: `${D}boardreview-new-wide.png`, fullPage: true });
await p.locator("#go").click(); await p.waitForTimeout(1500);
ok("it asks before emailing, and names exactly who gets it", p.popups.some((m) => /email these 3/.test(m) && /John Healy/.test(m) && /Andrew Hammond \(president@ongia\.ca\)/.test(m) && /Jacqulyn Taylor/.test(m) && !/Dana Sample/.test(m)), p.popups.join(" | "));
text = await p.locator("main").innerText();
ok("the test review is open, with the self-review date", /A test review/.test(text) && /open · self-reviews by/.test(text) && /Your review\s*3 parts/.test(text), text.slice(0, 300));
const cid = decodeURIComponent((await p.evaluate(() => location.hash)).split("/")[2]);
await p.close();

// Andrew, 15 Dec 2026: "why the extra screen?" With one review open, the president and VP go straight into it from the
// desk's Annual review link, as the directors do; Back shows the list, with Run a review.
p = await open(WIDE, { desk: desk("vp_operations@ongia.ca", "Jacqulyn Taylor") });
await go(p);
ok("with one review open, the VP lands straight in it, not on the list", (await p.evaluate(() => location.hash)) === `#/c/${encodeURIComponent(cid)}` || (await p.evaluate(() => location.hash)) === `#/c/${cid}`, await p.evaluate(() => location.hash));
await go(p, "#/");
ok("…and Back shows the list with Run a review", /Run a review/.test(await p.locator("main").innerText()));
await p.close();

// John Healy, with the review's own sign-in (no desk), on the committee: the progress, and no review of his own.
p = await open(PHONE, { review: issueReviewSession({ email: "j.healy@ongia.ca", name: "John Healy" }) });
await go(p, `#/c/${cid}`);
text = await p.locator("main").innerText();
ok("John, testing and on the committee, has his own review and the Progress tab", /Your review/.test(text) && await p.locator("nav.tabs a", { hasText: "Progress" }).count() === 1, text.slice(0, 400));
ok("no page errors (John)", p.errs.length === 0, p.errs.join(" | "));
await p.close();

// The VP, through the desk: her self-review on a phone.
p = await open(PHONE, { desk: desk("vp_operations@ongia.ca", "Jacqulyn Taylor") });
await go(p, `#/c/${cid}/self`);
await p.locator('textarea[data-a="delivered"]').fill("Reviewed every contract this year; drafted the conflict-of-interest policy.");
for (const q of ["prep", "follow", "beyond", "goals26"]) await p.locator(`[data-q="${q}"][data-v="4"]`).click();
ok("the scale says what each number means", /4 · Usually/.test(await p.locator('[data-w="prep"]').innerText()));
ok("the scale is labelled: 1 = rarely, 5 = consistently, — = can't judge", /1 = rarely, 5 = consistently, — = can't judge/.test(await p.locator("main").innerText()));
ok("44px tap targets on a phone", (await p.locator('[data-q="prep"][data-v="4"]').boundingBox()).height >= 44);
ok("a director's self-review asks how the board or the president can support them", /How can the board or the president support me\?/.test(await p.locator("main").innerText()));
ok("rating yourself uses the same four questions, in Andrew's words", /How well do I show up prepared and contribute at meetings\?/.test(await p.locator("main").innerText()) && /Consider the work I do in my portfolio/.test(await p.locator("main").innerText()) && !/this director/.test(await p.locator("main").innerText()) && (await p.locator(".q .scale").count()) === 4);
await p.locator('textarea[data-a="goals"]').fill("Spoke at two police conferences; mapped the training gaps in the Prairies.");
ok("the 2026 goals question lists the three pillars", /Go-To Centre/.test(await p.locator("main").innerText()) && /Growth & Gaps/.test(await p.locator("main").innerText()));
ok("the portfolio question asks how they strengthened it for ONGIA", /strengthen my portfolio in 2026 to benefit ONGIA/.test(await p.locator("main").innerText()));
text = await p.locator("main").innerText();
ok("years, not 'this year' or 'next year': 2026 looking back, 2027 looking ahead", /What did I deliver in 2026\?/.test(text) && !/this year|next year|coming year/i.test(text), text.match(/.*(this year|next year|coming year).*/i)?.[0]);
ok("2027 is two questions: my current role, and a new responsibility or project", /What will I commit to in my current role in 2027\?/.test(text) && /What new responsibility or project would I like to take on in 2027\?/.test(text));
ok("rating yourself on the goals reads 'did I', with the pillars by name", /How well did I help advance ONGIA's 2026 goals\?/.test(text) && /three pillars: Legitimize ONGIA as the "Go-To Centre"; Growth & Gaps; and Website: enhance with material publications/.test(text));
await p.locator("#save").click(); await p.waitForTimeout(800);
ok("Save says plainly it's a draft, not sent", /Saved as a draft. Not sent yet./.test(await p.locator("#said").innerText()));
await p.screenshot({ path: `${D}boardreview-self-phone.png`, fullPage: true });
// One review, three parts (Andrew, 30 Nov 2026): Next, the executive team; Next, the president; Submit sends it all.
ok("part 1 of 3, with Next and no Submit yet", /part 1 of 3/.test(await p.locator("main").innerText()) && await p.locator("#next").count() === 1 && await p.locator("#send").count() === 0);
await p.locator("#next").click(); await p.waitForTimeout(500);
text = await p.locator("main").innerText();
ok("part 2: the executive team, three questions", /part 2 of 3/.test(text) && /Rate the four executive members together as one team/.test(text) && (await p.locator(".q .scale").count()) === 3, text.slice(0, 300));
await p.locator("#next").click(); await p.waitForTimeout(400);
ok("Next with a question unanswered says which", /Answer "Sets clear priorities"/.test(await p.locator(".toast").innerText()));
for (const q of ["priorities", "informed", "forward"]) await p.locator(`[data-q="${q}"][data-v="4"]`).click();
await p.screenshot({ path: `${D}boardreview-part2-phone.png`, fullPage: true });
await p.locator("#next").click(); await p.waitForTimeout(500);
text = await p.locator("main").innerText();
ok("part 3: the president's leadership, by name, and the written feedback, with Submit", /part 3 of 3/.test(text) && /Andrew Hammond, as president/.test(text) && /How effectively does the president chair meetings/.test(text) && /Optional written feedback/.test(text) && await p.locator("#send").count() === 1, text.slice(0, 300));
for (const q of ["meetings", "direction", "followup"]) await p.locator(`[data-q="${q}"][data-v="5"]`).click();
await p.locator("#bc").fill("The executive should send board papers a week ahead.");
await p.locator("a.back").click(); await p.waitForTimeout(400);
ok("Back a part keeps what was answered", /part 2 of 3/.test(await p.locator("main").innerText()) && await p.locator('[data-q="forward"][data-v="4"].on').count() === 1);
await p.locator("#next").click(); await p.waitForTimeout(400);
ok("…both ways", await p.locator('[data-q="meetings"][data-v="5"].on').count() === 1 && /board papers a week ahead/.test(await p.locator("#bc").inputValue()));
await p.screenshot({ path: `${D}boardreview-part3-phone.png`, fullPage: true });
await p.locator("#send").click(); await p.waitForTimeout(1500);
text = await p.locator("main").innerText();
ok("submitted: one page that says the review is in", p.popups.some((m) => /Submit your review/.test(m)) && /✓/.test(text) && /Your review is in/.test(text) && /get an email as each colleague/.test(text), text.slice(0, 300));
await p.screenshot({ path: `${D}boardreview-sent-phone.png`, fullPage: true });
await p.locator("a", { hasText: "Back to your review" }).click(); await p.waitForTimeout(1000);
ok("…and back on the list it reads Sent ✓, with no executive review left to find", /Sent ✓/.test(await p.locator(".row", { hasText: "Your review" }).first().innerText()) && /All done|Nothing ready/.test(await (async () => { await go(p, `#/c/${cid}/todo`); return p.locator("main").innerText(); })()) && !/Executive team review/.test(await p.locator("main").innerText()));
ok("no page errors (VP's self-review)", p.errs.length === 0, p.errs.join(" | "));
await p.close();

// No dates: the president can't review the VP until his own self-review is in; then she's Ready.
const { keyOf } = await import(REPO + "netlify/functions/lib/review.mjs");
const pid = cid;
p = await open(PHONE, { desk: desk("president@ongia.ca", "Andrew Hammond") });
await go(p, `#/c/${pid}/todo`);
text = await p.locator("main").innerText();
ok("before his own self-review, To review is empty and says why; the VP is listed as not ready", /Send your own self-review first/.test(text) && /Not ready yet: .*Jacqulyn.*after your self-review/.test(text) && await p.locator(`a[href="#/c/${pid}/peer/${keyOf("vp_operations@ongia.ca")}"]`).count() === 0, text.slice(0, 400));
const pres = { "x-review-key": issueReviewSession({ email: "president@ongia.ca", name: "Andrew Hammond" }), "content-type": "application/json" };
const early = await fetch(`${S}/api/boardreview?cycle=${encodeURIComponent(pid)}&peer=${keyOf("vp_operations@ongia.ca")}`, { headers: pres });
ok("…and the desk refuses it too", early.status === 409);
const presRatings = Object.fromEntries(["prep", "follow", "beyond", "goals26", "meetings", "direction", "followup"].map((k) => [k, 4]));
const sentSelf = await fetch(`${S}/api/boardreview?cycle=${encodeURIComponent(pid)}&self=1`, { method: "POST", headers: pres, body: JSON.stringify({ answers: { delivered: "Ran the summit.", goals: "Grew membership in three provinces." }, ratings: presRatings, exec: { ratings: { priorities: 4, informed: 4, forward: 4 } }, send: true }) });
ok("the president sends his self-review", sentSelf.status === 200);
await go(p, `#/c/${pid}/self`); await p.waitForTimeout(800);
ok("the president's own self-review asks how the board can support him, not the president", /How can the board support me\?/.test(await p.locator("main").innerText()) && !/or the president support me/.test(await p.locator("main").innerText()));
await go(p, `#/c/${pid}/todo`);
await p.reload(); await p.waitForTimeout(1500);
ok("…and now the VP is on To review: Ready, with Start, and the tab shows 1 to do (her; his executive part went in with his review)", /Ready/.test(await p.locator(".row", { hasText: "Jacqulyn Taylor" }).first().innerText()) && /To review\s*1/.test(await p.locator("nav.tabs").innerText()) && /Not ready yet: John/.test(await p.locator("main").innerText()));
await p.screenshot({ path: `${D}boardreview-ready-phone.png`, fullPage: true });
await p.close();
p = await open(PHONE, { desk: desk("president@ongia.ca", "Andrew Hammond") });
await go(p, `#/c/${pid}/todo`);
text = await p.locator("main").innerText();
ok("in the peer round, each colleague has Start", /Jacqulyn Taylor/.test(text) && await p.locator(`a[href="#/c/${pid}/peer/${keyOf("vp_operations@ongia.ca")}"]`).count() === 1, text.slice(0, 400));
await p.locator(`a[href="#/c/${pid}/peer/${keyOf("vp_operations@ongia.ca")}"]`).click(); await p.waitForTimeout(1000);
text = await p.locator("main").innerText();
ok("reviewing a colleague: the facts, what they delivered and did toward the 2026 goals, in their words, the Director review section with 4 questions in Andrew's words, no comment box", /on the desk/.test(text) && /Reviewed every contract this year/.test(text) && /What I did toward the 2026 goals/.test(text) && /Spoke at two police conferences/.test(text) && /Director review/.test(text) && /How reliably does Jacqulyn follow through on commitments\?/.test(text) && !/this director/.test(text) && /Consider whether they complete the work/.test(text) && (await p.locator(".q .scale").count()) === 4 && (await p.locator("textarea[data-c]").count()) === 0, text.slice(0, 500));
await p.locator('[data-q="prep"][data-v="5"]').click(); await p.locator('[data-q="follow"][data-v="na"]').click();
ok("choosing — opens a box asking why", await p.locator('textarea[data-why="follow"]').count() === 1);
await p.locator('[data-q="follow"][data-v="4"]').click();
ok("…and picking a number takes it away", await p.locator('textarea[data-why="follow"]').count() === 0);
await p.locator('[data-q="follow"][data-v="na"]').click();
await p.locator("#save").click(); await p.waitForTimeout(800);
ok("Save and come back keeps it on this device only", /Saved here/.test(await p.locator("main").innerText()));
const serverHasDraft = await p.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("ongia-rv-draft:")));
ok("…the draft is in this browser", serverHasDraft);
await p.locator(`a[href="#/c/${pid}/peer/${keyOf("vp_operations@ongia.ca")}"]`).click(); await p.waitForTimeout(1000);
ok("…and comes back when reopened", await p.locator('[data-q="prep"][data-v="5"].on').count() === 1);
await p.locator("#send").click(); await p.waitForTimeout(600);
ok("sending with questions unanswered says which", /Answer "Contributes between meetings"/.test(await p.locator(".toast").innerText()));
for (const q of ["beyond", "goals26"]) await p.locator(`[data-q="${q}"][data-v="4"]`).click();
await p.locator("#send").click(); await p.waitForTimeout(600);
ok("sending a — with no reason says so", /Say why you haven't seen enough to rate "Follows through"/.test(await p.locator(".toast").innerText()));
await p.locator('textarea[data-why="follow"]').fill("We've only worked together by email.");
await p.screenshot({ path: `${D}boardreview-peer-phone.png`, fullPage: true });
await p.locator("#send").click(); await p.waitForTimeout(1500);
text = await p.locator("main").innerText();
ok("sent: back on To review, it says Sent and she's gone from the list; the draft gone", /✓ Sent\. Your review of Jacqulyn Taylor is in/.test(text) && await p.locator(".row", { hasText: "Jacqulyn Taylor" }).count() === 0 && !/To review\s*\d/.test(await p.locator("nav.tabs").innerText()) && /Nothing ready right now/.test(text) && /Not ready yet: John/.test(text) && !(await p.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("ongia-rv-draft:")))));
await p.screenshot({ path: `${D}boardreview-todo-phone.png`, fullPage: true });
await p.locator("nav.tabs a", { hasText: "Done" }).click(); await p.waitForTimeout(800);
ok("Done lists what was sent", /Jacqulyn Taylor/.test(await p.locator("main").innerText()) && /Executive team review/.test(await p.locator("main").innerText()));
// Andrew, 15 Dec 2026: "I like to be able to reread them after send." A copy stays on the device it was sent from.
ok("Done has Read for the review sent from this device", await p.locator(".row", { hasText: "Jacqulyn Taylor" }).locator("a", { hasText: "Read" }).count() === 1);
await p.screenshot({ path: `${D}boardreview-done-phone.png`, fullPage: true });
await p.locator(".row", { hasText: "Jacqulyn Taylor" }).locator("a", { hasText: "Read" }).click(); await p.waitForTimeout(800);
text = await p.locator("main").innerText();
ok("Read shows her own words and your ratings and reason as sent, read-only", /Jacqulyn Taylor/.test(text) && /Sent ✓/.test(text) && /What I delivered/.test(text) && /Your ratings/.test(text) && /5 · /.test(text) && /— · Can't judge: We've only worked together by email\./.test(text) && await p.locator("main button, main textarea").count() === 0, text.slice(0, 500));
await p.screenshot({ path: `${D}boardreview-copy-phone.png`, fullPage: true });
ok("…the copy is only in this browser", await p.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("ongia-rv-sent:"))));
ok("no page errors (copy)", p.errs.length === 0, p.errs.join(" | "));
await p.close();
p = await open(WIDE, { desk: desk("president@ongia.ca", "Andrew Hammond") });
await go(p, `#/c/${pid}/done`);
ok("on another device the sent review still has Read", await p.locator(".row", { hasText: "Jacqulyn Taylor" }).locator("a", { hasText: "Read" }).count() === 1);
await p.locator(".row", { hasText: "Jacqulyn Taylor" }).locator("a", { hasText: "Read" }).click(); await p.waitForTimeout(1000);
text = await p.locator("main").innerText();
ok("…it shows what she wrote, and says the ratings are only on the device they were sent from", /What I delivered/.test(text) && /only be shown on the phone or computer you sent them from/.test(text) && !/kept on this device only/.test(text), text.slice(0, 500));
await p.screenshot({ path: `${D}boardreview-sent-other-wide.png`, fullPage: true });
ok("no page errors (peer)", p.errs.length === 0, p.errs.join(" | "));
await p.close();
// Reviewing the president: the director questions, then the President's leadership section.
p = await open(PHONE, { desk: desk("vp_operations@ongia.ca", "Jacqulyn Taylor") });
await go(p, `#/c/${pid}/peer/${keyOf("president@ongia.ca")}`);
text = await p.locator("main").innerText();
ok("reviewing the president as a colleague: the same four director questions; his leadership is part 3 of each review", /Director review/.test(text) && !/President's leadership/.test(text) && /How well does Andrew show up prepared/.test(text) && (await p.locator(".q .scale").count()) === 4, text.slice(0, 600));
await p.screenshot({ path: `${D}boardreview-president-phone.png`, fullPage: true });
await p.close();

// Andrew, 15 Dec 2026: the committee (the executive) reads everyone's whole self-review as soon as it's sent.
p = await open(WIDE, { desk: desk("vp_operations@ongia.ca", "Jacqulyn Taylor") });
await go(p, `#/c/${pid}/progress`);
ok("on the committee, the VP's Progress names link to a sent self-review", await p.locator(`a[href="#/c/${pid}/selfof/${keyOf("president@ongia.ca")}"]`).count() === 1);
await p.locator(`a[href="#/c/${pid}/selfof/${keyOf("president@ongia.ca")}"]`).click(); await p.waitForTimeout(1000);
text = await p.locator("main").innerText();
ok("…it opens his whole self-review and how he rated himself, marked committee only", /Andrew's self-review/.test(text) && /for the committee only/.test(text) && /How Andrew rated themselves/.test(text), text.slice(0, 500));
await p.screenshot({ path: `${D}boardreview-selfof-wide.png`, fullPage: true });
ok("no page errors (self-review)", p.errs.length === 0, p.errs.join(" | "));
await p.close();
// The president changes the committee of the running review; nobody is emailed.
p = await open(PHONE, { desk: desk("president@ongia.ca", "Andrew Hammond") });
await go(p, `#/c/${pid}`);
ok("the review page has a folded Review committee line for the president", /Review committee · 2 · Change/.test(await p.locator("main").innerText()));
await p.locator("summary", { hasText: "Review committee" }).click();
await p.locator('[data-cmte="president@ongia.ca"]').check(); await p.locator("#cmtesave").click(); await p.waitForTimeout(1200);
text = await p.locator("main").innerText();
ok("…ticking himself and saving puts him on it", /committee: .*Andrew Hammond/.test(text) && /Review committee · 3/.test(text), text.slice(0, 400));
await p.screenshot({ path: `${D}boardreview-committee-phone.png`, fullPage: true });
await go(p, `#/c/${pid}/progress`);
ok("…and he can open self-reviews from Progress at once", await p.locator(`a[href^="#/c/${pid}/selfof/"]`).count() >= 1);
ok("no page errors (committee)", p.errs.length === 0, p.errs.join(" | "));
await p.close();

// The VP turns the review on for the board, then off again: asked, and logged.
p = await open(WIDE, { desk: desk("vp_operations@ongia.ca", "Jacqulyn Taylor") });
await go(p, "#/testers");
ok("the testers are listed", (await p.locator("[data-rm]").count()) === 3);
ok("adding a tester suggests board members not already on the list, by name", await p.locator('#board-people option[value="d.sample@ongia.ca"]').count() === 1 && /Dana Sample/.test(await p.locator('#board-people option[value="d.sample@ongia.ca"]').textContent()) && await p.locator('#board-people option[value="president@ongia.ca"]').count() === 0);
await p.locator("#add").fill("Dana Sample"); await p.locator("#addgo").click(); await p.waitForTimeout(800);
ok("…and a name typed in full adds their address", await p.locator('[data-rm="d.sample@ongia.ca"]').count() === 1);
await p.locator('[data-rm="d.sample@ongia.ca"]').click(); await p.waitForTimeout(800);
await p.locator("#open").check(); await p.waitForTimeout(800);
ok("opening it to the board asks first and says who did it", p.popups.some((m) => /Open the review to the whole board/.test(m)) && /Opened by vp_operations@ongia.ca/.test(await p.locator("main").innerText()));
await p.locator("#open").uncheck(); await p.waitForTimeout(800);
await p.close();

await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
