// The directors' onboarding sign-off (Andrew, 23 Dec 2026). Four documents, typed signatures, status only, records
// never changed, conflicts to the president and the Legal Advisor. Made-up directors throughout.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
process.env.DESK_OWNERS = "pres@example.ca";
process.env.COSTING_USERS = "vp@example.ca";
process.env.RESEND_API_KEY = "test-key"; delete process.env.MS_MAIL_FROM;
const sent = [];
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith("https://api.resend.com/")) { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: `re_${sent.length}` }), { status: 200 }); }
  throw new Error("unexpected fetch " + url);
};
const F = REPO + "netlify/functions/";
const api = (await import(F + "signoff.mjs")).default;
const S = await import(F + "lib/store.mjs");
const R = await import(F + "lib/review.mjs");
const O = await import(F + "lib/signoff.mjs");
const { issueSession } = await import(F + "lib/auth.mjs");
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const E = (n) => `${n}@example.ca`;
const call = async (who, qs, method = "GET", body, raw = false) => {
  const headers = { "content-type": "application/json", ...(who === "KEY" ? { "x-admin-key": "testkey" } : who ? { "x-review-key": issueSession({ email: who, name: who.split("@")[0] }) } : {}) };
  const r = await api(new Request(`http://x/api/signoff${qs}`, { method, headers, body: body ? JSON.stringify(body) : undefined }));
  if (raw) return r;
  return { ...(await r.json().catch(() => ({}))), code: r.status };
};
await S.putRoster([
  { name: "Pres Sample", email: E("pres"), role: "president" }, { name: "Vp Sample", email: E("vp"), role: "vp" },
  { name: "Exec Officer", email: E("eo") }, { name: "Dee One", email: E("d1") }, { name: "Dee Two", email: E("d2") },
  { name: "Legal Advisor", email: E("law"), role: "advisor" },
]);
await R.putTesters({ emails: [E("pres"), E("vp"), E("d1")], open: false });
await O.putSettings({ open: false, viewers: [E("eo")], coiTo: [E("law")] });

ok("no sign-in, no entry", (await call(null, "")).code === 401);
ok("the desk's shared key is nobody here", (await call("KEY", "")).code === 401);
ok("a tester gets in", (await call(E("d1"), "")).code === 200);
ok("a director who isn't a tester is refused while it's closed", (await call(E("d2"), "")).code === 403);

let me = await call(E("d1"), "");
ok("four documents, the declaration yearly and the rest once", me.docs.length === 4 && me.docs.map((d) => d.renews).join() === "once,once,yearly,once");
ok("nothing signed yet: Not started", me.status.status === "not-started" && me.docs.every((d) => d.due));
ok("a tester who isn't a viewer doesn't see everyone", !me.all && (await call(E("d1"), "?all=1")).code === 403);

const good = { legalName: "Dee Anne One", agency: "Sample Police Service", rank: "Sergeant", esign: true, signature: "dee anne one" };
const consent = { ...good, checks: Array(6).fill(true) };
ok("a box left unticked is refused", /tick every box/.test((await call(E("d1"), "?sign=consent", "POST", { ...consent, checks: [...Array(5).fill(true), false] })).error));
ok("a signature that isn't the legal name is refused", /full legal name/.test((await call(E("d1"), "?sign=consent", "POST", { ...consent, signature: "D. One" })).error));
ok("one name alone isn't a full legal name", /full legal name/.test((await call(E("d1"), "?sign=consent", "POST", { ...consent, legalName: "Dee", signature: "Dee" })).error));
ok("the e-signature confirmation is required", /electronic signature/.test((await call(E("d1"), "?sign=consent", "POST", { ...consent, esign: false })).error));
ok("rank is required where the document asks for it", /rank/.test((await call(E("d1"), "?sign=consent", "POST", { ...consent, rank: "" })).error));
let r = await call(E("d1"), "?sign=consent", "POST", consent);
ok("signing the consent records it, dated, with the wording version", r.code === 200 && r.record.signedAt && r.record.version === O.VERSION && r.status.status === "in-progress", JSON.stringify(r));
ok("without Microsoft set up, the SharePoint copy says it was skipped", r.filing?.skipped === true);
ok("a signed document can't be signed again", /already signed/.test((await call(E("d1"), "?sign=consent", "POST", consent)).error));
me = await call(E("d1"), "");
ok("my details are kept for the next document", me.me.profile?.agency === "Sample Police Service" && me.me.profile?.rank === "Sergeant");
ok("the signed record is read back with its signature", me.docs[0].signed?.signature === "dee anne one" && !me.docs[0].due);

ok("the declaration needs a choice", /choose one/.test((await call(E("d1"), "?sign=coi", "POST", { ...good })).error));
ok("a declared conflict needs details", /describe/.test((await call(E("d1"), "?sign=coi", "POST", { ...good, choice: 1, details: "" })).error));
r = await call(E("d1"), "?sign=coi", "POST", { ...good, choice: 1, details: "Sits on a vendor's advisory panel." });
ok("a declared conflict is recorded for the year", r.code === 200 && r.record.year === new Date().getUTCFullYear() && r.record.details);
ok("…and goes by email to the president and the Legal Advisor only", sent.length === 1 && JSON.stringify(sent[0].to) === JSON.stringify([E("pres"), E("law")]), JSON.stringify(sent.map((m) => m.to)));
ok("…the email names the director but not the conflict", /Dee Anne One/.test(sent[0].subject) && !/vendor/.test(sent[0].html + sent[0].text));
r = await call(E("d1"), "?sign=confidentiality", "POST", { ...good, checks: [true] });
r = await call(E("d1"), "?sign=conduct", "POST", { ...good, checks: Array(5).fill(true) });
ok("all four signed: Complete", r.code === 200 && r.status.status === "complete" && r.status.signed === 4, JSON.stringify(r.status));

// Who sees what.
let all = await call(E("eo"), "?all=1");
ok("the Executive Officer (on the list) can't get in while it's closed", all.code === 403);
await R.putTesters({ emails: [E("pres"), E("vp"), E("d1"), E("eo"), E("law")], open: false });
all = await call(E("eo"), "?all=1");
ok("the Executive Officer sees every director but the advisor", all.code === 200 && all.rows.length === 5 && !all.rows.some((x) => x.email === E("law")));
ok("…with status, but not who declared a conflict", all.rows.find((x) => x.email === E("d1")).status === "complete" && !("conflict" in all.rows[0]) && !all.settings);
const key = R.keyOf(E("d1"));
let p = await call(E("eo"), `?person=${key}`);
ok("…and the signed records, without the conflict's details", p.records.length === 4 && !p.records.find((x) => x.doc === "coi").details && p.records.find((x) => x.doc === "coi").choice === undefined);
p = await call(E("pres"), `?person=${key}`);
ok("the president sees the conflict's details", /vendor/.test(p.records.find((x) => x.doc === "coi").details));
all = await call(E("pres"), "?all=1");
ok("the president sees who declared one, and the settings", all.rows.find((x) => x.email === E("d1")).conflict === true && all.settings?.advisors?.[0]?.email === E("law"));
ok("the Legal Advisor (conflicts list) isn't a viewer, so can't list everyone", (await call(E("law"), "?all=1")).code === 403);
ok("a director can't read another's records", (await call(E("d1"), `?person=${R.keyOf(E("d2"))}`)).code === 403);

const pdf = await call(E("pres"), `?pdf=${key}`, "GET", null, true);
const bytes = Buffer.from(await pdf.arrayBuffer());
ok("the PDF of a director's sign-off is a PDF", pdf.status === 200 && bytes.subarray(0, 5).toString() === "%PDF-" && bytes.length > 3000);
const csv = await (await call(E("eo"), "?export=csv", "GET", null, true)).text();
ok("the export lists each director on one line", csv.split("\r\n").filter(Boolean).length === 6 && /"Dee One","d1@example.ca","Complete","4 of 4"/.test(csv), csv);

// Status rules.
const now = Date.now(), old = new Date(now - 400 * 86400e3).toISOString();
const recs = ["consent", "confidentiality", "conduct"].map((doc) => ({ doc, signedAt: old })).concat([{ doc: "coi", signedAt: old }]);
ok("a declaration more than 12 months old: COI renewal due", O.statusOf(recs, now).status === "coi-due");
ok("once-only documents never fall due", O.statusOf(recs.slice(0, 3), now).status === "in-progress" && !O.dueFor(O.docOf("consent"), recs[0], now));

// Settings and opening it.
ok("only the president changes the settings", (await call(E("vp"), "?settings=1", "PUT", { open: true })).code === 403);
r = await call(E("pres"), "?settings=1", "PUT", { open: true });
ok("the president opens it to the board", r.open === true && r.viewers.includes(E("eo")) && r.coiTo.includes(E("law")));
ok("once open, any director on the board list gets in", (await call(E("d2"), "")).code === 200);
ok("someone not on the board list still doesn't", (await call("stranger@example.ca", "")).code === 403);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
