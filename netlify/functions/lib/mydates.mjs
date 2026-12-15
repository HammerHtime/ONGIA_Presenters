/**
 * A board member's own dates on the year calendar (Andrew, 15 Dec 2026: "add a couple of potential events outside of
 * ONGIA, so family vacations, into that calendar that I only have access to and I can only see"). Kept per person in
 * the desk's own store (meta:mydates:<who>), never in this repository, and drawn only on that person's own PDF.
 */
const isIso = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? "")) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** [{ id, title, from, to }], sorted, at most 60; anything without a name or a first day is dropped. */
export function cleanDates(list) {
  return (Array.isArray(list) ? list : []).map((d, i) => {
    const title = String(d?.title ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    const from = String(d?.from ?? "").trim(), to0 = String(d?.to ?? "").trim();
    if (!title || !isIso(from)) return null;
    return { id: String(d?.id ?? "").replace(/[^\w-]/g, "").slice(0, 20) || `d${i + 1}`, title, from, to: isIso(to0) && to0 >= from ? to0 : from };
  }).filter(Boolean).sort((a, b) => a.from.localeCompare(b.from)).slice(0, 60);
}

/** As calendar items, for the PDF: their own colour, no place, nobody named. */
export const datesAsItems = (dates) => cleanDates(dates).map((d) => ({ kind: "mine", title: d.title, place: "", from: d.from, to: d.to, who: [] }));
