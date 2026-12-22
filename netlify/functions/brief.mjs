import { json, fail, requireAdmin } from "./lib/http.mjs";
import { sendBriefMail } from "./lib/mail.mjs";
import { getRoster, getMeta, putMeta } from "./lib/store.mjs";

/**
 * The Morning Brief, sent by the desk (Andrew 22 Dec 2026). The brief is written each morning by a scheduled Claude run
 * (HammerHtime/general, chief-of-staff/morning-paper/ROUTINE.md); sending it through Resend from that run waited for
 * Andrew to approve it, so it came hours late. The run hands the finished issue here instead, and the desk sends it.
 *
 * It can only ever go to two people, and their addresses come from the board roster, never from the request:
 *   andrew   → the roster's president
 *   jacqulyn → the roster's VP
 * Each edition goes once a day: a second call for the same day and edition answers { already: true } and sends nothing.
 *
 *   POST /api/brief   { edition, date: "YYYY-MM-DD", subject, html, text, pdf: <base64>, filename }
 *   GET  /api/brief?date=YYYY-MM-DD   which editions went that day
 */
export const EDITIONS = { andrew: "president", jacqulyn: "vp" };
const MAX_PDF = 4 * 1024 * 1024;   // well under what a function takes in one request

export async function recipientFor(edition, roster) {
  const role = EDITIONS[edition];
  if (!role) return null;
  const m = (roster ?? []).find((x) => String(x.role ?? "").toLowerCase() === role && /@/.test(x.email ?? ""));
  return m ? { name: m.name, email: m.email } : null;
}

export default async (req) => {
  const denied = requireAdmin(req);
  if (denied) return fail(denied, 401);
  const url = new URL(req.url);

  if (req.method === "GET") {
    const date = url.searchParams.get("date") ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("Give ?date=YYYY-MM-DD", 400);
    const out = {};
    for (const ed of Object.keys(EDITIONS)) out[ed] = (await getMeta(`brief-sent:${date}:${ed}`)) ?? null;
    return json({ date, sent: out });
  }
  if (req.method !== "POST") return fail("Use POST", 405);

  let b;
  try { b = await req.json(); } catch { return fail("Send JSON", 400); }
  const { edition, date, subject, html, text, pdf, filename } = b ?? {};
  if (!EDITIONS[edition]) return fail(`edition must be one of: ${Object.keys(EDITIONS).join(", ")}`, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) return fail("date must be YYYY-MM-DD", 400);
  if (!String(subject ?? "").trim() || !String(html ?? text ?? "").trim()) return fail("subject and html (or text) are needed", 400);
  const bytes = pdf ? Buffer.from(String(pdf), "base64") : null;
  if (bytes && (bytes.length > MAX_PDF || bytes.subarray(0, 5).toString() !== "%PDF-")) return fail("pdf must be a PDF under 4 MB, base64", 400);

  const key = `brief-sent:${date}:${edition}`;
  const had = await getMeta(key);
  if (had?.at) return json({ already: true, ...had });

  const to = await recipientFor(edition, await getRoster());
  if (!to) return fail(`No ${EDITIONS[edition]} with an email on the board roster`, 409);
  const president = await recipientFor("andrew", await getRoster());

  const r = await sendBriefMail({
    to: to.email, replyTo: president?.email, subject: String(subject).slice(0, 200), html, text,
    attachments: bytes ? [{ filename: String(filename || `Morning Brief ${date}.pdf`).replace(/[\\/:*?"<>|]/g, "-"), content: bytes, contentType: "application/pdf" }] : [],
  });
  if (r?.skipped) return fail(`Not sent: ${r.reason}`, 503);
  const rec = { at: new Date().toISOString(), to: to.email, id: r?.id ?? null, transport: r?.transport ?? "resend" };
  await putMeta(key, rec);
  return json({ sent: true, ...rec });
};
