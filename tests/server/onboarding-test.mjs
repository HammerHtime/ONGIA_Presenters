// A new director's onboarding (Andrew, 23 Dec 2026): picked up from Microsoft or added to the board list, ticked first
// year, a checklist of three, and emails only once switched on. Made-up people throughout.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
process.env.DESK_OWNERS = "pres@example.ca";
process.env.COSTING_USERS = "vp@example.ca";
process.env.RESEND_API_KEY = "test-key"; delete process.env.MS_MAIL_FROM; delete process.env.MS_TENANT_ID;
const sent = [];
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith("https://api.resend.com/")) { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: `re_${sent.length}` }), { status: 200 }); }
  throw new Error("unexpected fetch " + url);
};
const F = REPO + "netlify/functions/";
const S = await import(F + "lib/store.mjs");
const O = await import(F + "lib/onboarding.mjs");
const M = await import(F + "lib/onboardmail.mjs");
const SO = await import(F + "lib/signoff.mjs");
const R = await import(F + "lib/review.mjs");
const roster = (await import(F + "roster.mjs")).default;
const onboarding = (await import(F + "onboarding.mjs")).default;
const signoff = (await import(F + "signoff.mjs")).default;
const { issueSession } = await import(F + "lib/auth.mjs");
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const E = (n) => `${n}@ongia.ca`;
const desk = (email) => ({ "x-admin-key": issueSession({ email, name: email }), "content-type": "application/json" });
const req = (fn, path, method, headers, body) => fn(new Request(`http://x${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }));
const J = async (r) => ({ ...(await r.json().catch(() => ({}))), code: r.status });
const sess = (email) => ({ "x-review-key": issueSession({ email, name: email }), "content-type": "application/json" });

const base = [{ name: "Pres Sample", email: "pres@example.ca", role: "president" }, { name: "Vp Sample", email: "vp@example.ca", role: "vp" }, { name: "Old Hand", email: E("old.hand") }];
await S.putRoster(base);
let r = await J(await req(roster, "/api/roster", "PUT", { "x-admin-key": "testkey", "content-type": "application/json" }, { members: [...base, { name: "New Person", email: E("new.person") }, { name: "Ad Visor", email: E("ad.visor"), role: "advisor" }] }));
ok("the board list saves", r.code === 200, JSON.stringify(r));
const after = await S.getRoster();
const np = after.find((m) => m.email === E("new.person"));
ok("someone new on the board list is ticked first year and in the review", np.firstYear === true && np.review === true);
ok("…and their onboarding starts", !!(await O.getOnboard(E("new.person"))));
ok("an advisor added doesn't start onboarding", !(await O.getOnboard(E("ad.visor"))));
ok("someone already on the list doesn't either", !(await O.getOnboard(E("old.hand"))) && after.find((m) => m.email === E("old.hand")).firstYear !== true);

r = await J(await req(onboarding, "/api/onboarding", "GET", desk("pres@example.ca")));
ok("the president sees one onboarding, 0 of 3 done", r.rows.length === 1 && r.rows[0].steps.done === 0 && r.rows[0].steps.of === 3, JSON.stringify(r));
ok("a director who isn't an officer can't see onboarding", (await req(onboarding, "/api/onboarding", "GET", desk(E("old.hand")))).status === 403);
ok("the emails start switched off", r.mail === false);

// Their details.
await R.putTesters({ emails: ["pres@example.ca", E("new.person")], open: false });
let p = await J(await req(signoff, "/api/signoff?profile=1", "POST", sess(E("new.person")), { phone: "4165550100", agency: "Sample Police", rank: "Constable", bio: "" }));
ok("the bio is required", /bio/.test(p.error));
p = await J(await req(signoff, "/api/signoff?profile=1", "POST", sess(E("new.person")), { phone: "4165550100", bonvoy: "123 456", agency: "Sample Police", rank: "Constable", bio: "Twelve years in policing." }));
ok("details save: phone formatted onto the board list", p.code === 200 && (await S.getRoster()).find((m) => m.email === E("new.person")).phone === "416-555-0100" && p.profile.bonvoy === "123456", JSON.stringify(p));
const me = await J(await req(signoff, "/api/signoff", "GET", sess(E("new.person"))));
ok("…and come back with the sign-off, to fill in the documents", me.me.profile.agency === "Sample Police" && me.me.profile.phone === "416-555-0100" && me.me.profile.bio);
r = await J(await req(onboarding, "/api/onboarding", "GET", desk("pres@example.ca")));
ok("details done: 1 of 3", r.rows[0].steps.profile === true && r.rows[0].steps.done === 1);
await J(await req(onboarding, `/api/onboarding?group=${E("new.person")}`, "PUT", desk("pres@example.ca"), { done: true }));
r = await J(await req(onboarding, "/api/onboarding", "GET", desk("pres@example.ca")));
ok("the president ticks the Board group: 2 of 3", r.rows[0].steps.group === true && r.rows[0].steps.done === 2);

// Emails: none while off or closed.
ok("no emails while they're switched off", (await M.runOnboardingMail()).length === 0 && sent.length === 0);
await SO.putSettings({ ...(await SO.settingsOf()), mail: true, open: false });
ok("none while the sign-off is testers only", (await M.runOnboardingMail()).length === 0);
await SO.putSettings({ ...(await SO.settingsOf()), mail: true, open: true });
let out = await M.runOnboardingMail({ now: new Date("2027-01-02T12:00:00Z") });
ok("switched on and open: the welcome goes once", out.length === 1 && out[0].kind === "welcome" && out[0].sent && sent.length === 1 && sent[0].to?.[0] === E("new.person"), JSON.stringify(out));
ok("…from ONGIA HQ, replies to the president", /ONGIA HQ <board@send\.ongia\.ca>/.test(sent[0].from) && sent[0].reply_to === "pres@example.ca");
ok("…with one button to the sign-off", /\/board#\/signoff/.test(sent[0].html) && /Welcome to the ONGIA board/.test(sent[0].text));
ok("the next morning, nothing (a week between)", (await M.runOnboardingMail({ now: new Date("2027-01-03T12:00:00Z") })).length === 0);
out = await M.runOnboardingMail({ now: new Date("2027-01-09T13:00:00Z") });
ok("a week on with documents unsigned: one reminder, naming what's left", out.length === 1 && out[0].kind === "reminder" && /4 of the four documents/.test(sent.at(-1).text), sent.at(-1)?.text);

// Signing all four ends it.
const good = { legalName: "New A Person", agency: "Sample Police", rank: "Constable", esign: true, signature: "New A Person" };
for (const [doc, extra] of [["consent", { checks: Array(6).fill(true) }], ["confidentiality", { checks: [true] }], ["coi", { choice: 0 }], ["conduct", { checks: Array(5).fill(true) }]]) {
  await req(signoff, `/api/signoff?sign=${doc}`, "POST", sess(E("new.person")), { ...good, ...extra });
}
r = await J(await req(onboarding, "/api/onboarding", "GET", desk("pres@example.ca")));
ok("all three done: they leave the onboarding list", r.rows.length === 0);
ok("…and get no more reminders", (await M.runOnboardingMail({ now: new Date("2027-01-20T13:00:00Z") })).filter((x) => x.to === E("new.person")).length === 0);

// January renewals: once a year, to a director whose declaration has run out.
await S.putMeta(`signoff:rec:${R.keyOf(E("old.hand"))}:coi:2025-12-01T00:00:00.000Z:aaa`, { doc: "coi", email: E("old.hand"), signedAt: "2025-12-01T00:00:00.000Z", choice: 0 });
out = await M.runOnboardingMail({ now: new Date("2027-01-05T13:00:00Z") });
ok("in January, a director whose declaration is due gets the renewal", out.some((x) => x.kind === "renewal" && x.to === E("old.hand") && x.sent));
ok("…once a year", !(await M.runOnboardingMail({ now: new Date("2027-01-12T13:00:00Z") })).some((x) => x.kind === "renewal"));

// New Microsoft accounts.
const users = (list) => async () => ({ value: list });
const u = (first, last, email, created) => ({ givenName: first, surname: last, displayName: `${first} ${last}`, mail: email, createdDateTime: created, accountEnabled: true, userType: "Member" });
let pick = await O.pickUpAccounts({ getter: users([u("Old", "Account", E("old.account"), "2026-01-01T00:00:00Z")]), now: new Date("2027-01-01T00:00:00Z") });
ok("the first look learns who's there and asks nothing", pick.first === true && (await O.accountsState()).pending.length === 0);
pick = await O.pickUpAccounts({ getter: users([u("Old", "Account", E("old.account"), "2026-01-01T00:00:00Z"), u("Jane", "Newdirector", E("j.newdirector"), "2027-01-02T10:00:00Z"),
  { displayName: "Events", mail: E("events2"), createdDateTime: "2027-01-02T10:00:00Z", accountEnabled: true }, u("Guest", "Person", "guest@gmail.com", "2027-01-02T10:00:00Z")]), now: new Date("2027-01-03T00:00:00Z") });
const pend = (await O.accountsState()).pending;
ok("a new account with a person's name is asked about; a shared mailbox and an outside address aren't", pend.length === 1 && pend[0].email === E("j.newdirector"), JSON.stringify(pend));
r = await J(await req(onboarding, "/api/onboarding", "GET", desk("pres@example.ca")));
ok("…it shows in the HQ as waiting for an answer", r.accounts.pending.length === 1);
r = await J(await req(onboarding, `/api/onboarding?answer=${E("j.newdirector")}`, "POST", desk("pres@example.ca"), { add: true }));
ok("Add puts them on the board list, first year, and starts onboarding", r.code === 200 && (await S.getRoster()).some((m) => m.email === E("j.newdirector") && m.firstYear) && !!(await O.getOnboard(E("j.newdirector"))));
ok("…and they aren't asked about again", (await O.accountsState()).pending.length === 0);
await O.pickUpAccounts({ getter: users([u("Tess", "Sponsor", E("t.sponsor"), "2027-01-04T10:00:00Z")]), now: new Date("2027-01-05T00:00:00Z") });
await J(await req(onboarding, `/api/onboarding?answer=${E("t.sponsor")}`, "POST", desk("pres@example.ca"), { add: false }));
ok("Not board: never on the list, never asked again", !(await S.getRoster()).some((m) => m.email === E("t.sponsor")) && (await O.accountsState()).pending.length === 0);
ok("without Microsoft set up, the pickup says so and does nothing", (await O.pickUpAccounts()).skipped);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
