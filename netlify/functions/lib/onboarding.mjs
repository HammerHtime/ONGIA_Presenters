import { getMeta, putMeta, listMetaKeys, getRoster, putRoster } from "./store.mjs";
import { keyOf } from "./review.mjs";
import { settingsOf, recordsOf, statusOf, profileOf, directors, latestOf, coiCurrent } from "./signoff.mjs";
import { graphConfigured, graphAccessToken, graphGet, tokenRoles } from "./graph.mjs";

/**
 * A new director's onboarding (Andrew, 23 Dec 2026: "when I onboard a new board member and I set up their user account
 * and email in Microsoft, can you pick that up in the HQ and then send the new board member the agreement docs … and
 * anything else that would make my life easier").
 *
 *   - Picked up: a new @ongia.ca account in Microsoft shows in Admin as "Board member? Add / Not board" (not every new
 *     account is a director); added by hand to the board list starts it too.
 *   - Started: they are ticked "first year" for the annual review (a self-review only) and get a checklist of three:
 *     their details (the profile form), the four sign-off documents, and the Board group (the president ticks it: the
 *     HQ can't add anyone to a Microsoft group).
 *   - Emails (welcome, a weekly reminder until done, each January's conflict-of-interest renewal) go only once Andrew has
 *     approved their wording and switched them on (`mail` in the settings), and only once the sign-off is open.
 *
 * No headshots for directors (Andrew, 23 Dec 2026).
 */
const lc = (v) => String(v ?? "").trim().toLowerCase();
const recKey = (email) => `onboard:rec:${keyOf(email)}`;

export const getOnboard = (email) => getMeta(recKey(email));
export const putOnboard = (rec) => putMeta(recKey(rec.email), rec);
export async function listOnboard() {
  const keys = await listMetaKeys("onboard:rec:");
  return (await Promise.all(keys.map((k) => getMeta(k)))).filter(Boolean);
}

/** Start one, unless it has started already. Returns the record. */
export async function startOnboarding({ email, name }, source = "board list", now = new Date()) {
  const had = await getOnboard(email);
  if (had) return had;
  const rec = { email: lc(email), name: name || email, source, startedAt: now.toISOString(), group: false, mail: [] };
  await putOnboard(rec);
  return rec;
}

/** Their details are complete: phone, home agency, rank and a short bio (the Bonvoy number is optional). */
export const profileDone = (p, member) => !!(String(member?.phone ?? "").trim() && p?.agency && p?.rank && String(p?.bio ?? "").trim());

/** The checklist for one record: three steps, each done or not. */
export async function stepsOf(rec, roster = null) {
  const r = roster ?? (await getRoster()) ?? [];
  const member = r.find((m) => lc(m.email) === rec.email);
  const [p, recs] = await Promise.all([profileOf(rec.email), recordsOf(rec.email)]);
  const so = statusOf(recs);
  const steps = { profile: profileDone(p, member), signoff: so.status === "complete", group: rec.group === true };
  return { ...steps, done: Object.values(steps).filter(Boolean).length, of: 3, signed: so.signed, onBoard: !!member };
}

/* ---------- picking up new Microsoft accounts ---------- */
/**
 * The HQ reads the organization's user list once a night (Microsoft's User.Read.All application permission, which
 * Andrew grants in Entra; until then it says so and does nothing). A new account is one created since the HQ first
 * looked, not on the board list, not a shared mailbox (it needs a person's name), and not already answered.
 */
export async function pickUpAccounts({ now = new Date(), getter = null } = {}) {
  if (!graphConfigured() && !getter) return { skipped: "Microsoft isn't set up on this site." };
  const state = (await getMeta("onboard:accounts")) ?? { since: null, seen: [], answered: {}, pending: [] };
  let get = getter;
  if (!get) {
    const token = await graphAccessToken();
    if (!tokenRoles(token).some((r) => r === "User.Read.All" || r === "Directory.Read.All")) {
      await putMeta("onboard:accounts", { ...state, needsPermission: true, checkedAt: now.toISOString() });
      return { needsPermission: true };
    }
    get = (path) => graphGet(token, path);
  }
  const users = [];
  let path = "/users?$select=id,displayName,givenName,surname,mail,userPrincipalName,accountEnabled,createdDateTime,userType&$top=999";
  for (let i = 0; path && i < 10; i++) {
    const page = await get(path);
    users.push(...(page.value ?? []));
    path = page["@odata.nextLink"] ? page["@odata.nextLink"].replace("https://graph.microsoft.com/v1.0", "") : null;
  }
  const roster = new Set(((await getRoster()) ?? []).map((m) => lc(m.email)));
  const first = !state.since;
  const pending = new Map((state.pending ?? []).map((p) => [p.email, p]));
  for (const u of users) {
    const email = lc(u.mail || u.userPrincipalName);
    if (!/@ongia\.ca$/.test(email) || u.userType === "Guest" || u.accountEnabled === false) continue;
    // A person has a first and last name; a shared mailbox (events@, business@) usually has neither.
    if (!u.givenName || !u.surname) continue;
    if (roster.has(email) || state.answered?.[email] || pending.has(email)) continue;
    // The first look only learns who is already there, so twenty old accounts don't all ask "Board member?".
    if (first || (state.since && Date.parse(u.createdDateTime) < Date.parse(state.since))) continue;
    pending.set(email, { email, name: u.displayName || `${u.givenName} ${u.surname}`, createdAt: u.createdDateTime, foundAt: now.toISOString() });
  }
  const next = { since: state.since ?? now.toISOString(), answered: state.answered ?? {}, pending: [...pending.values()], checkedAt: now.toISOString(), needsPermission: false };
  await putMeta("onboard:accounts", next);
  return { found: next.pending.length, first };
}
export async function accountsState() {
  return (await getMeta("onboard:accounts")) ?? { since: null, answered: {}, pending: [], needsPermission: null };
}
/** The president's answer to "Board member?": Add puts them on the board list and starts their onboarding. */
export async function answerAccount(email, add, by) {
  const s = await accountsState();
  const p = (s.pending ?? []).find((x) => x.email === lc(email));
  if (!p) return { error: "That account isn't waiting for an answer." };
  s.pending = s.pending.filter((x) => x.email !== p.email);
  s.answered = { ...(s.answered ?? {}), [p.email]: { add: !!add, at: new Date().toISOString(), by: lc(by) } };
  await putMeta("onboard:accounts", s);
  if (!add) return { ok: true };
  const roster = (await getRoster()) ?? [];
  if (!roster.some((m) => lc(m.email) === p.email)) {
    roster.push({ name: p.name, email: p.email, phone: "", bonvoy: "", sponsorLead: false, desk: false, role: "", review: true, firstYear: true });
    await putRoster(roster);
  }
  return { ok: true, record: await startOnboarding(p, "Microsoft") };
}

/* ---------- the emails, once switched on ---------- */
const DAY = 86400e3;
const lastMail = (rec, kind) => [...(rec.mail ?? [])].reverse().find((m) => m.kind === kind && m.sent);

/**
 * What the morning run should send, without sending it: the welcome once, then a reminder each 7 days until all three
 * steps are done (the Board group step is the president's, so it doesn't hold a reminder); and in January, a renewal to
 * any director whose declaration is due, once a year. Nothing while the mail is off or the sign-off isn't open.
 */
export async function plannedMail(now = new Date()) {
  const S = await settingsOf();
  if (!S.open || !S.mail) return [];
  const out = [];
  const roster = (await getRoster()) ?? [];
  for (const rec of await listOnboard()) {
    if (rec.finishedAt) continue;
    const st = await stepsOf(rec, roster);
    if (!st.onBoard) continue;
    if (!lastMail(rec, "welcome")) { out.push({ kind: "welcome", rec, st }); continue; }
    if (st.profile && st.signoff) continue;
    const last = Math.max(...(rec.mail ?? []).filter((m) => m.sent).map((m) => Date.parse(m.at)));
    if (now - last >= 7 * DAY) out.push({ kind: "reminder", rec, st });
  }
  if (now.getUTCMonth() === 0 && now.getUTCDate() >= 4) {
    const year = now.getUTCFullYear();
    const sent = (await getMeta(`onboard:renewals:${year}`)) ?? {};
    for (const d of await directors(roster)) {
      if (sent[d.email]) continue;
      const coi = latestOf(await recordsOf(d.email)).coi;
      // A director who has never declared is the welcome's job (or the January opening email's), not a renewal.
      if (coi && !coiCurrent(coi, now.getTime())) out.push({ kind: "renewal", rec: { email: d.email, name: d.name }, year });
    }
  }
  return out;
}
export async function noteMail(item, result, now = new Date()) {
  if (item.kind === "renewal") {
    const k = `onboard:renewals:${item.year}`;
    const sent = (await getMeta(k)) ?? {};
    if (result.sent) await putMeta(k, { ...sent, [item.rec.email]: now.toISOString() });
    return;
  }
  const rec = (await getOnboard(item.rec.email)) ?? item.rec;
  rec.mail = [...(rec.mail ?? []), { kind: item.kind, at: now.toISOString(), sent: !!result.sent, ...(result.error ? { error: String(result.error).slice(0, 300) } : {}) }].slice(-20);
  await putOnboard(rec);
}
