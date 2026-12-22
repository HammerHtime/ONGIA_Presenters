// One desk event pulling from two Wix events (Andrew 26 Oct 2026): the National Gang Summit's justice partners register
// on one Wix event and its community partners on another. Both lists land on the one desk event, the second labelled
// "Community partners"; each pull only withdraws people from its own Wix event; letters still go once per address.
const REPO = new URL("../../", import.meta.url).pathname;
// Andrew 26 Oct 2026: the community partners register on a separate Wix site, reached with its own site id.
process.env.WIX_API_KEY = "k"; process.env.WIX_SITE_ID = "11111111-1111-4111-8111-111111111111"; process.env.WIX_SITE_ID_2 = "22222222-2222-4222-8222-222222222222"; process.env.WIX_SITE_2_NAME = "the community partners' website";
const siteOfEvent = { justice: "11111111-1111-4111-8111-111111111111", community: "22222222-2222-4222-8222-222222222222" };
const guests = {
  justice: [["j1", "Jay", "Justice", "jay@example.ca"], ["j2", "Kim", "Court", "kim@example.ca"]],
  community: [["c1", "Cam", "Community", "cam@example.ca"], ["c2", "Dee", "Both", "kim@example.ca"]],   // shares an address with a justice partner
};
const scans = {};   // guest id → Wix's checkInDetails (the Summit's door scans, 14 Nov 2026)
const wixGuest = (ev, [id, first, last, email]) => ({ id, eventId: ev, guestType: "RSVP", attendanceStatus: "ATTENDING", totalGuests: 1,
  guestDetails: { firstName: first, lastName: last, email, checkedIn: false, ...(scans[id] ? { checkInDetails: scans[id] } : {}), formResponse: { inputValues: [{ inputName: "email", value: email }, { inputName: ev === "justice" ? "agency_name" : "Organization", value: `${last} Agency` }] } } });
const calls = [];
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body ?? "{}");
  const site = init.headers["wix-site-id"];
  calls.push(site);
  if (String(url).endsWith("/events/v3/events/query")) return Response.json({ events: [
    { id: "justice", title: "National Gang Summit", status: "UPCOMING", dateAndTimeSettings: { startDate: "2026-11-09T13:00:00Z" }, eventPageUrl: { url: "https://www.ongia.org/event-details/ngs" } },
    { id: "community", title: "National Gang Summit — Community Partners", status: "UPCOMING", dateAndTimeSettings: { startDate: "2026-11-10T13:00:00Z" }, eventPageUrl: { url: "https://partners.example.org/event-details/ngs" } }].filter((e) => siteOfEvent[e.id] === site) });
  if (String(url).endsWith("/events/v2/guests/query")) {
    const ev = body.query?.filter?.eventId;
    const all = Object.entries(guests).flatMap(([e, list]) => (siteOfEvent[e] === site && (!ev || ev === e) ? list.map((g) => wixGuest(e, g)) : []));
    return Response.json({ guests: all, pagingMetadata: {} });
  }
  throw new Error("unexpected fetch " + url);
};
const F = REPO + "netlify/functions/";
const wix = (await import(F + "wix.mjs")).default;
const { sweepWix } = await import(F + "wix.mjs");
const { putEvent, getEvent, getAttendees } = await import(F + "lib/store.mjs");
const { writeableTo } = await import(F + "lib/attendees.mjs");
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const H = { "x-admin-key": "testkey" };
const put = async (qs) => { const r = await wix(new Request(`http://localhost/api/wix?${qs}`, { method: "PUT", headers: H })); return { status: r.status, body: await r.json() }; };

await putEvent({ id: "ngs", title: "National Gang Summit", city: "Toronto, ON", dayOne: "2026-11-09", lastDay: "2026-11-12", board: [] });
const listed = await (await wix(new Request("http://localhost/api/wix?events=1", { headers: H }))).json();
const health = await (await wix(new Request("http://localhost/api/wix", { headers: H }))).json();
ok("the Wix check reports the second site answering", health.ok && health.sites.length === 1 && health.sites[0].ok && health.sites[0].name === "the community partners' website", JSON.stringify(health));
// The second site refusing the key is said in the list, not swallowed.
const refuse = globalThis.fetch;
globalThis.fetch = async (url, init) => (init.headers["wix-site-id"] === "22222222-2222-4222-8222-222222222222" ? new Response(JSON.stringify({ message: "Forbidden" }), { status: 403 }) : refuse(url, init));
const refused = await (await wix(new Request("http://localhost/api/wix?events=1", { headers: H }))).json();
globalThis.fetch = refuse;
ok("when Wix refuses the key for the second site, the list says so and how to fix it, and still shows the first site's events", refused.events.length === 1 && /refused the key for the community partners' website/.test(refused.problems.join(" ")), JSON.stringify(refused));
ok("the link list shows events from both Wix sites, naming the second", listed.events.length === 2 && listed.events.find((e) => e.id === "community").siteName === "the community partners' website" && listed.events.find((e) => e.id === "justice").site === "1");
ok("the second Wix event needs the first one linked", (await put("event=ngs&link=community&also=1")).status === 409);
await put("event=ngs&link=justice");
const both = await put("event=ngs&link=community&also=1&group=Community%20partners");
ok("linking the community partners' Wix event pulls them straight away", both.status === 200 && both.body.read === 4, JSON.stringify(both.body));
let people = (await getAttendees("ngs")).people;
ok("everyone from both Wix events is on the one list", people.filter((p) => p.status === "ATTENDING").length === 4);
ok("the community partners are read from their own Wix site", (await getEvent("ngs")).wixMore[0].site === "2" && calls.includes("22222222-2222-4222-8222-222222222222"));
ok("the community partners are labelled, the justice partners are not", people.filter((p) => p.group === "Community partners").map((p) => p.first).sort().join() === "Cam,Dee" && !people.find((p) => p.first === "Jay").group);
ok("two people at one address (one from each Wix event) get one letter", writeableTo(people).length === 3);
ok("the agency someone gave on the Wix form comes across, so the housekeeping form can fill it in", people.find((p) => p.first === "Jay").organization === "Justice Agency" && people.find((p) => p.first === "Cam").organization === "Community Agency");
ok("a Wix event linked here cannot be linked to another desk event", await (async () => { await putEvent({ id: "other", title: "Other", city: "X", dayOne: "2026-12-01", board: [] }); return (await put("event=other&link=community")).status === 409; })());

// Someone cancels on the community side only.
guests.community = guests.community.filter(([id]) => id !== "c1");
await sweepWix();
people = (await getAttendees("ngs")).people;
ok("a community partner who cancels shows as withdrawn", people.find((p) => p.first === "Cam").status === "WITHDRAWN");
ok("and nobody from the justice side is touched by the community pull", people.filter((p) => !p.group).every((p) => p.status === "ATTENDING"));
const again = await sweepWix();
ok("pulling again changes nothing", again.events.find((e) => e.event === "ngs").added === 0 && again.events.find((e) => e.event === "ngs").withdrawn === 0, JSON.stringify(again.events));

await put("event=ngs&unlinkAlso=community");
ok("the second Wix event can be unlinked, and the people already pulled are kept", !(await getEvent("ngs")).wixMore.length && (await getAttendees("ngs")).people.length === 4);
await sweepWix();
ok("and the next pull does not mark them as withdrawn", (await getAttendees("ngs")).people.find((p) => p.first === "Dee").status === "ATTENDING");

// A link saved as Wix's { base, path } (22 Dec 2026, all 11 linked events) is put right by the sweep, nothing else touched.
{
  const before = await getEvent("ngs");
  await putEvent({ ...before, wix: { ...before.wix, url: { base: "https://www.ongia.org", path: "/event-details/ngs" } }, note: "keep me" });
  await sweepWix();
  const after = await getEvent("ngs");
  ok("the nightly sweep turns a { base, path } link into one web address", after.wix.url === "https://www.ongia.org/event-details/ngs", JSON.stringify(after.wix.url));
  ok("and leaves the rest of the event as it was", after.note === "keep me" && after.wix.eventId === before.wix.eventId && after.title === before.title);
}

// Checked in at the door: Wix leaves checkedIn false and lists the scans in checkInDetails.
scans.j1 = [{ checkedIn: true, checkInDate: "2026-11-09T13:05:00Z", checkedInBy: "x" }, { checkedIn: true, checkInDate: "2026-11-10T12:50:00Z" }];
scans.c1 = [{ checkedIn: false }];
await sweepWix();
people = (await getAttendees("ngs")).people;
ok("a door scan in Wix's check-in details counts as checked in, with the days scanned", people.find((p) => p.first === "Jay").checkedIn === true && people.find((p) => p.first === "Jay").checkInDays.join() === "2026-11-09,2026-11-10", JSON.stringify(people.find((p) => p.first === "Jay")));
ok("an unscanned ticket isn't", !people.find((p) => p.first === "Cam").checkedIn && !people.find((p) => p.first === "Kim").checkedIn);
delete scans.j1;
await sweepWix();
ok("a check-in, once seen, stays", (await getAttendees("ngs")).people.find((p) => p.first === "Jay").checkedIn === true);

// A wrong address corrected on the desk (Andrew 14 Nov 2026: a certificate bounced, and fixing it in Wix didn't reach the
// ticket): it stays through every pull, and what Wix has is kept beside it.
const attendees = (await import(F + "attendees.mjs")).default;
const fixEmail = async (key, email) => attendees(new Request(`http://localhost/api/attendees?event=ngs&key=${encodeURIComponent(key)}`, { method: "PUT", headers: { ...H, "content-type": "application/json" }, body: JSON.stringify({ email }) }));
const jay = (await getAttendees("ngs")).people.find((p) => p.first === "Jay");
ok("an address that isn't one is refused", (await fixEmail(jay.key, "not-an-email")).status === 400);
ok("a corrected address is saved", (await fixEmail(jay.key, "Jay.Right@Example.ca")).status === 200 && (await getAttendees("ngs")).people.find((p) => p.first === "Jay").email === "jay.right@example.ca");
await sweepWix();
const jay2 = (await getAttendees("ngs")).people.find((p) => p.first === "Jay");
ok("and kept through the next pull from Wix, with Wix's own beside it", jay2.email === "jay.right@example.ca" && jay2.asWix?.email === "jay@example.ca", JSON.stringify({ e: jay2.email, w: jay2.asWix }));
ok("putting Wix's address back removes the correction", (await fixEmail(jay.key, "jay@example.ca")).status === 200 && !(await getAttendees("ngs")).people.find((p) => p.first === "Jay").fixed);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
