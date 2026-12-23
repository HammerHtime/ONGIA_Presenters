import { json, fail, text } from "./lib/http.mjs";
import { reviewWho, keyOf } from "./lib/review.mjs";
import { getRoster, putRoster, getMeta, putMeta } from "./lib/store.mjs";
import { formatPhone } from "./lib/phone.mjs";
import { esc } from "./lib/text.mjs";
import { layout, sendReviewMail } from "./lib/mail.mjs";
import { siteUrl } from "./lib/site.mjs";
import {
  DOCS, VERSION, ESIG, settingsOf, putSettings, directors, mayEnter, maySeeAll, maySeeConflicts, recordsOf, latestOf, statusOf, dueFor,
  profileOf, sign, shown, isPresident,
} from "./lib/signoff.mjs";
import { signoffPdf } from "./lib/signoffpdf.mjs";

/**
 * The directors' onboarding sign-off (lib/signoff.mjs), on the review page /board, with the review's sign-in.
 *
 *   GET  /api/signoff                    my documents, what I've signed, my saved details; whether I see everyone
 *   POST /api/signoff?sign=<doc>         { legalName, agency, rank, checks, choice, details, esign, signature }
 *   GET  /api/signoff?all=1              everyone's status (the president and the "sees everyone" list)
 *   GET  /api/signoff?person=<key>       one director's signed records (them, or the president and the list)
 *   GET  /api/signoff?pdf=<key>          the same as a PDF; a conflict's details only for the conflicts list
 *   GET  /api/signoff?export=csv         every director's status, one line each, for the board's files
 *   PUT  /api/signoff?settings=1         the president: { open, viewers, coiTo }
 *
 * Signed records are never changed or deleted here.
 */
const lc = (v) => String(v ?? "").trim().toLowerCase();

export default async (req) => {
  const url = new URL(req.url);
  const q = (k) => url.searchParams.get(k);
  const who = reviewWho(req);
  if (!who) return fail("Sign in to see your sign-off.", 401);
  const S = await settingsOf();
  if (!(await mayEnter(who.email, S))) return fail("The sign-off isn't open to you yet.", 403);
  const [all, conflicts, president] = await Promise.all([maySeeAll(who.email, S), maySeeConflicts(who.email, S), isPresident(who.email)]);

  if (q("settings")) {
    if (!president) return fail("Only the president can change this.", 403);
    if (req.method !== "PUT") return fail("Not allowed.", 405);
    const body = await req.json().catch(() => ({}));
    const emails = (v, had) => (Array.isArray(v) ? [...new Set(v.map((e) => lc(text(e, 200))).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))] : had);
    const next = { open: typeof body.open === "boolean" ? body.open : S.open, mail: typeof body.mail === "boolean" ? body.mail : S.mail, viewers: emails(body.viewers, S.viewers), coiTo: emails(body.coiTo, S.coiTo),
      changed: { at: new Date().toISOString(), by: lc(who.email) } };
    await putSettings(next);
    return json(next);
  }

  // Their details (Andrew, 23 Dec 2026; no headshots for directors): phone and Bonvoy number onto their board-list row,
  // home agency, rank and a short bio kept with their sign-off (and filled into the documents).
  if (req.method === "POST" && q("profile")) {
    const body = await req.json().catch(() => ({}));
    const roster = (await getRoster()) ?? [];
    const m = roster.find((x) => lc(x.email) === lc(who.email));
    if (!m) return fail("You're not on the board list, so there are no details to keep.", 403);
    const phone = formatPhone(text(body.phone, 60)), bonvoy = text(body.bonvoy, 40).replace(/[^0-9A-Za-z]/g, "").slice(0, 20);
    const agency = text(body.agency, 160), rank = text(body.rank, 120), bio = text(body.bio, 1200);
    if (!phone) return fail("Please give a phone number.");
    if (!agency || !rank) return fail("Please give your home agency and your position or rank.");
    if (bio.split(/\s+/).filter(Boolean).length > 150) return fail("Please keep the bio to 150 words.");
    if (!bio) return fail("Please add a short bio.");
    m.phone = phone; m.bonvoy = bonvoy;
    await putRoster(roster);
    const key = `signoff:profile:${keyOf(who.email)}`;
    await putMeta(key, { ...((await getMeta(key)) ?? {}), agency, rank, bio, savedAt: new Date().toISOString() });
    return json({ profile: { ...(await profileOf(who.email)), phone, bonvoy } });
  }

  if (req.method === "POST" && q("sign")) {
    const body = await req.json().catch(() => ({}));
    const r = await sign(who, q("sign"), body);
    if (r.error) return fail(r.error);
    // A copy for the board's files in SharePoint (Board/Director sign-offs/<name>), without a conflict's details.
    const filing = await fileCopy(r.record).catch((e) => ({ error: e.message }));
    const notice = r.record.doc === "coi" && r.record.choice === 1 ? await conflictNotice(r.record, S).catch((e) => ({ error: e.message })) : null;
    return json({ record: shown(r.record, { self: true }), status: statusOf(await recordsOf(who.email)), filing, ...(notice ? { notice } : {}) });
  }

  if (req.method !== "GET") return fail("Not allowed.", 405);

  if (q("all") || q("export")) {
    if (!all) return fail("Only the president and the executive can see everyone's sign-off.", 403);
    const list = await directors();
    const rows = await Promise.all(list.map(async (d) => {
      const recs = await recordsOf(d.email);
      const st = statusOf(recs);
      return { key: keyOf(d.email), name: d.name, email: d.email, ...st,
        docs: Object.fromEntries(Object.entries(latestOf(recs)).map(([k, r]) => [k, r ? r.signedAt : null])),
        ...(conflicts ? { conflict: latestOf(recs).coi?.choice === 1 } : {}) };
    }));
    rows.sort((a, b) => a.name.localeCompare(b.name));
    if (q("export")) {
      const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const head = ["Name", "Email", "Status", "Signed", ...DOCS.map((d) => d.short), "Declaration renews"];
      const lines = [head, ...rows.map((r) => [r.name, r.email, LABEL[r.status], `${r.signed} of ${r.of}`, ...DOCS.map((d) => (r.docs[d.id] ?? "").slice(0, 10)), (r.coiDueAt ?? "").slice(0, 10)])];
      return new Response(lines.map((l) => l.map(cell).join(",")).join("\r\n") + "\r\n", { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="ONGIA director sign-off ${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "no-store" } });
    }
    return json({ rows, settings: president ? { ...S, advisors: ((await getRoster()) ?? []).filter((m) => m.role === "advisor").map((m) => ({ name: m.name, email: lc(m.email) })),
      board: ((await getRoster()) ?? []).map((m) => ({ name: m.name, email: lc(m.email) })) } : undefined, conflicts });
  }

  if (q("person") || q("pdf")) {
    const key = q("person") || q("pdf");
    const self = key === keyOf(who.email);
    if (!self && !all) return fail("You can see your own sign-off only.", 403);
    const d = self ? { email: lc(who.email), name: who.name } : (await directors()).find((x) => keyOf(x.email) === key);
    if (!d) return fail("No such director.", 404);
    const latest = Object.values(latestOf(await recordsOf(d.email))).filter(Boolean);
    if (q("pdf")) {
      const bytes = await signoffPdf({ name: d.name || latest[0]?.legalName || d.email, email: d.email }, latest, { conflicts: self || conflicts });
      return new Response(bytes, { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${String(d.name || "Director").replace(/[^\w .-]/g, "")} - ONGIA sign-off.pdf"`, "cache-control": "no-store" } });
    }
    return json({ name: d.name, email: d.email, records: latest.map((r) => shown(r, { conflicts, self })), status: statusOf(latest) });
  }

  const mine = await recordsOf(who.email);
  const L = latestOf(mine);
  const onBoard = (await directors()).some((d) => d.email === lc(who.email));
  return json({
    me: { email: lc(who.email), name: who.name, key: keyOf(who.email), mustSign: onBoard, profile: await meProfile(who.email) },
    version: VERSION, esign: ESIG,
    docs: DOCS.map((d) => ({ ...d, signed: shown(L[d.id], { self: true }), due: dueFor(d, L[d.id]) })),
    status: statusOf(mine), all, conflicts, owner: president, open: S.open,
  });
};

async function fileCopy(rec) {
  const { fileLibraryDocument } = await import("./lib/graph.mjs");
  const name = String(rec.legalName).replace(/[\\/:*?"<>|#%]/g, "").trim() || "Director";
  const bytes = await signoffPdf({ name: rec.legalName, email: rec.email }, [rec], { conflicts: false });
  const title = DOCS.find((d) => d.id === rec.doc)?.short ?? rec.doc;
  return fileLibraryDocument({ folder: `Board/Director sign-offs/${name}`, name: `${name} - ${title}${rec.year ? ` ${rec.year}` : ""} - ${rec.signedAt.slice(0, 10)}.pdf`, bytes, contentType: "application/pdf" });
}

async function meProfile(email) {
  const m = ((await getRoster()) ?? []).find((x) => lc(x.email) === lc(email));
  const p = (await profileOf(email)) ?? {};
  return { ...p, phone: m?.phone ?? "", bonvoy: m?.bonvoy ?? "" };
}

export const LABEL = { "not-started": "Not started", "in-progress": "In progress", complete: "Complete", "coi-due": "COI renewal due" };

/**
 * A declared conflict goes to the president and the conflicts list (Andrew, 23 Dec 2026: "Any conflict of interests can
 * come to the president and the legal advisor"). The email says who declared one and links to the record; the details
 * themselves stay on the desk, behind the sign-in.
 */
async function conflictNotice(rec, S) {
  const roster = (await getRoster()) ?? [];
  const pres = roster.find((m) => m.role === "president")?.email;
  const to = [...new Set([pres, ...S.coiTo].filter(Boolean).map(lc))];
  if (!to.length) return { skipped: "no president on the board list" };
  const heading = "A conflict of interest was declared";
  const lines = [`${esc(rec.legalName)} declared a conflict of interest on their ${rec.year} declaration.`, "The details are in the director sign-off on the review page. Sign in to read them."];
  const href = `${siteUrl()}/board#/signoff/all`;
  const r = await sendReviewMail({ to, subject: `Conflict of interest declared: ${rec.legalName}`, html: layout({ heading, lines, button: { label: "Open the sign-off", href }, footer: "ONGIA director sign-off" }),
    text: [heading, "", `${rec.legalName} declared a conflict of interest on their ${rec.year} declaration.`, "", "The details are in the director sign-off on the review page. Sign in to read them.", "", `Open the sign-off: ${href}`].join("\n") });
  return { sent: to.length, ...(r?.id ? { id: r.id } : {}) };
}
