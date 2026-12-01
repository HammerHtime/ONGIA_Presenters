// More than one hotel on an event (Andrew 1 Dec 2026: the ITP week has a hotel in Montreal and one in Quebec City for
// Wednesday night and Thursday morning, "2 contracts, 2 hotel bills"). The first hotel stays as it was; the others each
// have their own contract, read by Claude, and their own cut-off and food and beverage date in the event's key dates.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
delete process.env.ANTHROPIC_API_KEY; delete process.env.Claude_API;
const F = REPO + "netlify/functions/";
const S = await import(F + "lib/store.mjs");
const events = (await import(F + "events.mjs")).default;
const contract = (await import(F + "contract.mjs")).default;
const { keyDates } = await import(F + "lib/checklist.mjs");
const { redactEvent } = await import(F + "lib/sow.mjs");
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const H = { "x-admin-key": "testkey", "content-type": "application/json" };
const call = async (fn, url, method = "GET", body, headers = H) => { const r = await fn(new Request("http://localhost" + url, { method, headers, body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body) })); const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch {} return { status: r.status, ...j }; };

await S.putEvent({ id: "itp-test", kind: "rbh", title: "Sample ITP Training", city: "Montréal, QC", dayOne: "2027-02-14", lastDay: "2027-02-18", board: [],
  hotel: { name: "Pure Hotel Montréal", cutoff: "2027-01-15", foodAndBev: "2027-02-05", rate: "$219", notes: "", link: "", contact: "" } });
let r = await call(events, "/api/events?id=itp-test&hotels=1", "PUT", { hotels: [{ name: "Hôtel Sample Québec", for: "Wednesday night, Thursday breakfast and meeting room", cutoff: "2027-01-20", foodAndBev: "2027-02-08", rate: "$199" }] });
ok("a second hotel is saved beside the first", r.status === 200 && r.moreHotels.length === 1 && /^h[a-z0-9]{4,12}$/.test(r.moreHotels[0].id) && r.moreHotels[0].for.startsWith("Wednesday"), JSON.stringify(r));
const hid = r.moreHotels[0].id;
let ev = await S.getEvent("itp-test");
ok("the first hotel is untouched", ev.hotel.name === "Pure Hotel Montréal" && ev.hotel.cutoff === "2027-01-15");
ok("each hotel needs a name", (await call(events, "/api/events?id=itp-test&hotels=1", "PUT", { hotels: [{ cutoff: "2027-01-20" }] })).status === 400);

const dates = keyDates(ev, "2026-12-01");
ok("key dates: both hotels' cut-offs, named, and the second hotel's food and beverage date",
  dates.some((d) => d.what === "Hotel cut-off · Pure Hotel Montréal" && d.date === "2027-01-15") && dates.some((d) => d.what === "Hotel cut-off · Hôtel Sample Québec" && d.date === "2027-01-20")
  && dates.some((d) => d.what === "Food and beverage numbers · Hôtel Sample Québec"), JSON.stringify(dates.map((d) => d.what)));
ok("an event with one hotel reads as before", keyDates({ hotel: { cutoff: "2027-01-15" }, tasks: [] }, "2026-12-01")[0].what === "Hotel cut-off");
const hidden = redactEvent(ev);
ok("on an RBH event, someone who may not see costs doesn't see the second hotel's rate either", hidden.moreHotels[0].rate === "" && hidden.moreHotels[0].cutoff === "2027-01-20");

// Its own contract.
const pdf = new TextEncoder().encode("%PDF-1.4\n% Quebec City contract\n%%EOF");
r = await call(contract, `/api/contract?event=itp-test&hotel=${hid}`, "POST", pdf, { "x-admin-key": "testkey", "x-file-name": "quebec.pdf" });
ok("the second hotel's contract is uploaded on its own", r.file?.name === "quebec.pdf", JSON.stringify(r));
ok("…kept apart from the first hotel's", !!(await S.getContract(`itp-test~${hid}`)) && !(await S.getContract("itp-test")));
r = await call(contract, "/api/contract?event=itp-test");
ok("the first hotel still has no contract", !r.file);
r = await call(contract, `/api/contract?event=itp-test&hotel=${hid}`);
ok("the second hotel's contract is there when asked for", r.file?.name === "quebec.pdf");
ok("a hotel that isn't on the event is refused", (await call(contract, "/api/contract?event=itp-test&hotel=hnothere1")).status === 404);

// Taken off: its contract goes with it.
r = await call(events, "/api/events?id=itp-test&hotels=1", "PUT", { hotels: [] });
ok("a hotel taken off loses its contract", r.status === 200 && !(await S.getContract(`itp-test~${hid}`)) && (await S.getEvent("itp-test")).moreHotels.length === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
