import { json, fail, requireAdmin, adminWho } from "./lib/http.mjs";
import { mayCost } from "./lib/auth.mjs";
import { getRoster } from "./lib/store.mjs";
import { listOnboard, putOnboard, getOnboard, stepsOf, accountsState, answerAccount, pickUpAccounts } from "./lib/onboarding.mjs";
import { settingsOf } from "./lib/signoff.mjs";

/**
 * New directors' onboarding, for the president and the VP in ONGIA HQ (lib/onboarding.mjs).
 *
 *   GET  /api/onboarding                 who is onboarding and their checklist; new Microsoft accounts waiting for an answer
 *   PUT  /api/onboarding?group=<email>   { done } the president has added them to the Board group in Microsoft
 *   POST /api/onboarding?answer=<email>  { add } "Board member?": Add puts them on the board list and starts it
 *   POST /api/onboarding?check=1         look for new Microsoft accounts now
 */
const lc = (v) => String(v ?? "").trim().toLowerCase();

export default async (req) => {
  const denied = requireAdmin(req);
  if (denied) return fail(denied, 401);
  const who = adminWho(req);
  if (!mayCost(who)) return fail("Only the president and the VP see onboarding.", 403);
  const url = new URL(req.url);
  const q = (k) => url.searchParams.get(k);

  if (req.method === "PUT" && q("group")) {
    const rec = await getOnboard(q("group"));
    if (!rec) return fail("No onboarding for that address.", 404);
    const body = await req.json().catch(() => ({}));
    rec.group = body.done !== false;
    await putOnboard(rec);
    return json({ ok: true });
  }
  if (req.method === "POST" && q("answer")) {
    const body = await req.json().catch(() => ({}));
    const r = await answerAccount(q("answer"), body.add === true, who.email ?? "desk key");
    return r.error ? fail(r.error) : json(r);
  }
  if (req.method === "POST" && q("check")) return json(await pickUpAccounts().catch((e) => ({ error: e.message })));
  if (req.method !== "GET") return fail("Not allowed.", 405);

  const roster = (await getRoster()) ?? [];
  const recs = await listOnboard();
  const rows = [];
  for (const rec of recs) {
    const st = await stepsOf(rec, roster);
    if (!st.onBoard) continue;
    // Done once all three are: it leaves the list (the sign-off list still shows them).
    if (st.done === st.of) { if (!rec.finishedAt) { rec.finishedAt = new Date().toISOString(); await putOnboard(rec); } continue; }
    const last = [...(rec.mail ?? [])].reverse().find((m) => m.sent);
    rows.push({ name: rec.name, email: rec.email, startedAt: rec.startedAt, source: rec.source, steps: st, lastMail: last ? { kind: last.kind, at: last.at } : null,
      failed: [...(rec.mail ?? [])].reverse().find((m) => !m.sent)?.error ?? null });
  }
  rows.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  const A = await accountsState();
  const S = await settingsOf();
  return json({ rows, accounts: { pending: A.pending ?? [], needsPermission: A.needsPermission ?? null, checkedAt: A.checkedAt ?? null }, mail: S.mail, open: S.open });
};
