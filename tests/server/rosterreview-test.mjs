// A board member's new address follows them into the board review and the board thank-you (Andrew 22 Dec 2026: Kully's
// review mail kept going to his old address, a mailbox now read by someone outside the board). Made-up addresses.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
const F = REPO + "netlify/functions/";
const S = await import(F + "lib/store.mjs");
const R = await import(F + "lib/review.mjs");
const roster = (await import(F + "roster.mjs")).default;
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const H = { "x-admin-key": "testkey", "content-type": "application/json" };
const call = async (method, body, q = "") => { const r = await roster(new Request(`http://localhost/api/roster${q}`, { method, headers: H, ...(body ? { body: JSON.stringify(body) } : {}) })); return { status: r.status, body: await r.json() }; };
const OLD = "old.box@ongia.example", NEW = "new.box@ongia.example", P = "pres@ongia.example";
await S.putRoster([{ name: "Pat President", email: P, role: "president", review: true }, { name: "Kim Director", email: OLD, review: true, desk: true }, { name: "Lee Director", email: "lee@ongia.example", review: true }]);
const c = { id: "cy1", year: "2027", rolling: true, president: P, directors: [{ email: P, name: "Pat President" }, { email: OLD, name: "Kim Director" }, { email: "lee@ongia.example", name: "Lee Director" }],
  committee: [P, OLD], committeeNames: ["Pat President", "Kim Director"], facts: { [R.keyOf(OLD)]: { meetings: "6 of 8" } } };
await S.putMeta("review:cycle:cy1", c);
await S.putMeta(`review:self:cy1:${R.keyOf(OLD)}`, { answers: { delivered: "Ran the spring event" }, sentAt: "2026-12-20" });
await S.putMeta(`review:done:cy1:${R.keyOf(OLD)}`, { at: "2026-12-20" });
await S.putMeta(`review:rate:cy1:${R.keyOf(OLD)}:abc123`, { ratings: { follow: 4 } });
await S.putMeta("review:testers", { emails: [OLD], open: false });
await S.putEvent({ id: "ev-th", title: "Summit", board: [{ name: "Pat President", email: P, lead: true }], notify: [], boardThanksPeople: { [OLD]: { thanked: { at: "2026-11-19" } } } });

const members = (await call("GET")).body.members;
const r = await call("PUT", { members: members.map((m) => (m.email === OLD ? { ...m, email: NEW, was: OLD } : m)) });
ok("the roster takes the new address and keeps their desk and review switches", r.status === 200 && r.body.members.some((m) => m.email === NEW && m.desk && m.review) && !r.body.members.some((m) => m.email === OLD));
ok("it says a review was updated", r.body.reviewsUpdated === 1, JSON.stringify(r.body));
const c2 = await S.getMeta("review:cycle:cy1");
ok("the review's directors and committee carry the new address, nowhere the old", c2.directors.some((d) => d.email === NEW) && c2.committee.includes(NEW) && !JSON.stringify(c2).includes(OLD));
ok("what the review keeps about them moves to the new address's code", !!c2.facts[R.keyOf(NEW)] && !c2.facts[R.keyOf(OLD)]);
ok("their self-review and done mark move with them", (await S.getMeta(`review:self:cy1:${R.keyOf(NEW)}`))?.answers?.delivered === "Ran the spring event" && !!(await S.getMeta(`review:done:cy1:${R.keyOf(NEW)}`)) && !(await S.getMeta(`review:self:cy1:${R.keyOf(OLD)}`)));
ok("the ratings about them move too", (await S.listMetaKeys(`review:rate:cy1:${R.keyOf(NEW)}:`)).length === 1 && !(await S.listMetaKeys(`review:rate:cy1:${R.keyOf(OLD)}:`)).length);
ok("signing in as the new address finds them in the review", !!R.directorOf(c2, NEW) && !R.directorOf(c2, OLD));
ok("the testers list follows", (await S.getMeta("review:testers")).emails[0] === NEW);
ok("the board thank-you record follows, so they aren't thanked twice", !!(await S.getEvent("ev-th")).boardThanksPeople[NEW] && !(await S.getEvent("ev-th")).boardThanksPeople[OLD]);
ok("the cycle keeps its own id", c2.id === "cy1");

// An address that changed before this existed: run the move again by hand.
const OLD2 = "older@ongia.example";
await S.putMeta("review:cycle:cy2", { id: "cy2", year: "2026", directors: [{ email: OLD2, name: "Lee Director" }], committee: [OLD2] });
await S.putRoster((await S.getRoster()).map((m) => (m.email === "lee@ongia.example" ? m : m)));
ok("the move by hand refuses an address that's still on the roster", (await call("POST", { from: "lee@ongia.example", to: NEW }, "?move=1")).status === 409);
ok("and one whose new address isn't on the roster", (await call("POST", { from: OLD2, to: "nobody@ongia.example" }, "?move=1")).status === 409);
const m = await call("POST", { from: OLD2, to: "lee@ongia.example" }, "?move=1");
ok("by hand, an old address moves into the review", m.status === 200 && m.body.reviewsUpdated === 1 && (await S.getMeta("review:cycle:cy2")).directors[0].email === "lee@ongia.example");
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
