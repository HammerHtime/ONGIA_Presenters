import { createHash } from "node:crypto";
import { json, fail, requireAdmin, adminWho } from "./lib/http.mjs";
import { listEvents, getMeta, putMeta, deleteMeta } from "./lib/store.mjs";
import { buildYearPdf, calendarItems } from "./lib/yearpdf.mjs";
import { cleanSchedule, describe } from "./lib/myschedule.mjs";
import { cleanDates, datesAsItems } from "./lib/mydates.mjs";
import { todayIso, formatDate } from "./lib/deadlines.mjs";

/**
 * The year calendar as a PDF, and the viewer's own work schedule that goes on it (lib/yearpdf.mjs, lib/myschedule.mjs).
 *
 *   GET /api/calendar?year=2027             the year, one month a page, every event, with the viewer's schedule
 *   GET /api/calendar?schedule=1            the viewer's own schedule ({ schedule, says })
 *   PUT /api/calendar?schedule=1            set it ({ pattern: "DDDDDDDOOOOOOONNNNNNNOOOOOOO", start: "2026-11-13" }), or
 *                                           { off: true } to take it off
 *   GET /api/calendar?mydates=1             the viewer's own dates, outside ONGIA ({ dates })
 *   PUT /api/calendar?mydates=1             set them ({ dates: [{ title, from, to }] }); an empty list takes them off
 *   POST /api/calendar?mydates=1&email=…    the desk key adds dates to someone's own (Andrew, 15 Dec 2026: "put the
 *                                           dates in"): add only. It never reads, changes or removes what is there,
 *                                           and answers with how many it added, nothing else.
 * A schedule, and own dates, are the signed-in person's own: drawn on their PDF only, never anyone else's. The desk key (no person) may name one with &email=.
 */
const datesKey = (email) => `mydates:${createHash("sha256").update(String(email).trim().toLowerCase()).digest("hex").slice(0, 16)}`;
const keyOf = (email) => `schedule:${createHash("sha256").update(String(email).trim().toLowerCase()).digest("hex").slice(0, 16)}`;

export default async (req) => {
  const denied = requireAdmin(req);
  if (denied) return fail(denied, 401);
  const url = new URL(req.url);
  const who = adminWho(req);
  const email = who.email || (who.key ? url.searchParams.get("email") ?? "" : "");

  if (url.searchParams.get("schedule")) {
    if (!email) return fail("Sign in with your ONGIA account to keep your own schedule.", 400);
    if (req.method === "PUT") {
      const body = await req.json().catch(() => ({}));
      if (body?.off) { await deleteMeta(keyOf(email)); return json({ schedule: null, says: "" }); }
      const s = cleanSchedule(body);
      if (!s) return fail("Type the rotation as letters, D for days, N for nights, O for off, and the day it starts.");
      await putMeta(keyOf(email), { ...s, at: new Date().toISOString() });
      return json({ schedule: s, says: describe(s) });
    }
    const s = cleanSchedule(await getMeta(keyOf(email)));
    return json({ schedule: s, says: describe(s) });
  }

  // Own dates are read and drawn for the signed-in person alone: the desk key naming someone (&email=) never reaches them.
  const own = who.email || "";
  if (url.searchParams.get("mydates") && req.method === "POST") {
    const to = own || (who.key ? String(url.searchParams.get("email") ?? "").trim().toLowerCase() : "");
    if (!to) return fail("Whose dates?", 400);
    const add = cleanDates((await req.json().catch(() => ({})))?.dates);
    if (!add.length) return fail("Give each date a name and a first day.");
    const had = cleanDates((await getMeta(datesKey(to)))?.dates);
    const fresh = add.filter((d) => !had.some((h) => h.title.toLowerCase() === d.title.toLowerCase() && h.from === d.from && h.to === d.to));
    const stamp = Date.now().toString(36);
    await putMeta(datesKey(to), { dates: cleanDates([...had, ...fresh.map((d, i) => ({ ...d, id: `a${stamp}${i}` }))]), at: new Date().toISOString() });
    return json({ added: fresh.length });
  }
  if (url.searchParams.get("mydates")) {
    if (!own) return fail("Sign in with your ONGIA account to keep your own dates.", 400);
    if (req.method === "PUT") {
      const dates = cleanDates((await req.json().catch(() => ({})))?.dates);
      if (!dates.length) { await deleteMeta(datesKey(own)); return json({ dates: [] }); }
      await putMeta(datesKey(own), { dates, at: new Date().toISOString() });
      return json({ dates });
    }
    return json({ dates: cleanDates((await getMeta(datesKey(own)))?.dates) });
  }

  const year = Number(url.searchParams.get("year"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return fail("Which year?");
  const [events, confs, sched, mine] = await Promise.all([listEvents(), getMeta("conferences"), email ? getMeta(keyOf(email)) : null, own ? getMeta(datesKey(own)) : null]);
  // The viewer's own dates go on their copy only: another board member's download never reads them.
  const items = [...calendarItems(events ?? [], confs?.items ?? []), ...datesAsItems(mine?.dates)].sort((a, b) => a.from.localeCompare(b.from) || a.title.localeCompare(b.title));
  const pdf = await buildYearPdf({ year, items, schedule: cleanSchedule(sched), printed: formatDate(todayIso()) });
  return new Response(pdf, { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="ONGIA calendar ${year}.pdf"`, "cache-control": "no-store" } });
};
