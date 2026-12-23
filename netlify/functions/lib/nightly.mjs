import { pickUpAccounts } from "./onboarding.mjs";
import { runOnboardingMail } from "./onboardmail.mjs";
import { runReminders } from "./reminders.mjs";
import { sweepWix } from "./wixsync.mjs";
import { runHotelReminders } from "./hotel.mjs";
import { runLetterRounds } from "./sendletters.mjs";
import { listEvents, putMeta } from "./store.mjs";
import { pacer } from "./bulk.mjs";
import { runInbox } from "./inbox.mjs";
import { watchBackup } from "./backup.mjs";
import { settle, everyone } from "./agencies.mjs";
import { runReports } from "./reports.mjs";
import { runReviewMail } from "./reviewmail.mjs";

// The site's own address lives in site.mjs; passed on here for anything that still asks the nightly run for it.
export { siteOrigin } from "./site.mjs";

/**
 * Everything the desk does each morning, in order:
 *  1. the Wix guest lists, so anything sent goes to today's list
 *  2. presenter chase-ups, the board digests and the Monday summary
 *  2b. Andrew's email of the day, filed on the event it is about
 *  3. room-block reminders to attendees
 *  4. welcome letters and surveys
 * Steps 3 and 4 can be hundreds of emails, sent at the pace the mailbox
 * allows; past `deadline` no new send starts and the rest are reported as
 * `left`. With `sendsOnly` (a follow-up run the same day) 1 and 2 are skipped.
 */
export async function runNight({ origin = siteOrigin(), deadline = null, sendsOnly = false, pace = pacer() } = {}) {
  const out = { at: new Date().toISOString(), sendsOnly };

  if (!sendsOnly) {
    // The backup has its own 4 a.m. run; this only notices if it has gone quiet.
    out.backup = await watchBackup().catch((e) => ({ error: e.message }));
    // A Wix outage must not stop the presenter reminders.
    const wix = await sweepWix().catch((e) => ({ error: e.message }));
    out.wix = wix.error ? { error: wix.error } : wix.skipped ? { skipped: wix.reason } : { events: wix.events.length, failed: wix.events.filter((e) => e.error).length };
    console.log(`wix sweep: ${JSON.stringify(out.wix)}`);

    // New agency spellings from the sweep, placed on the master list (Andrew 30 Oct 2026). Never holds up the rest.
    const ag = await settle(await everyone()).catch((e) => ({ error: e.message }));
    out.agencies = ag.error ? { error: ag.error } : { matched: ag.near + ag.email + ag.claude, waiting: ag.waiting };
    await putMeta("agencies:run", { state: ag.error ? "failed" : "done", at: new Date().toISOString(), ...(ag.error ? { why: ag.error } : ag) }).catch(() => {});
    console.log(`agencies: ${JSON.stringify(out.agencies)}`);

    // RBH survey reports: made at half the surveys back, then again each night more come in (Andrew 30 Oct 2026).
    const rep = await runReports().catch((e) => [{ error: e.message }]);
    out.reports = { made: rep.filter((x) => !x.error).length, errors: rep.filter((x) => x.error).length };
    for (const x of rep) console.log(`report ${x.kind ?? ""} for ${x.event ?? "?"}: ${x.error ?? `${x.reason}, ${x.answered} of ${x.invited} answered`}`);

    // The board review: the peer round's email on its day, and a reminder every three days to anyone not finished.
    const rv = await runReviewMail().catch((e) => [{ error: e.message }]);
    out.review = { sent: rv.filter((x) => x.sent).length, failed: rv.filter((x) => x.failed || x.error).length };
    for (const x of rv.filter((r) => r.failed || r.error)) console.log(`board review mail to ${x.to ?? "?"} failed: ${x.failed ?? x.error}`);

    // A new director's onboarding: new Microsoft accounts to ask about, then the welcome, its weekly reminder and each
    // January's conflict-of-interest renewal (only once Andrew has switched those emails on).
    const pick = await pickUpAccounts().catch((e) => ({ error: e.message }));
    const ob = await runOnboardingMail().catch((e) => [{ error: e.message }]);
    out.onboarding = { accounts: pick.error ? { error: pick.error } : pick, sent: ob.filter((x) => x.sent).length, failed: ob.filter((x) => x.error).length };
    for (const x of ob.filter((r) => r.error)) console.log(`onboarding ${x.kind ?? "mail"} to ${x.to ?? "?"} failed: ${x.error}`);

    const rem = await runReminders({ origin }).catch((e) => ({ error: e.message, results: [] }));
    out.reminders = rem.error ? { error: rem.error } : { planned: rem.count, sent: rem.results.filter((r) => r.sent).length, failed: rem.results.filter((r) => r.error).length };
    console.log(`reminders: ${JSON.stringify(out.reminders)}`);

    // Andrew's email, filed on its event. Capped at five minutes so the sends
    // after it keep most of the run; whatever is left is read tomorrow.
    const five = Date.now() + 5 * 60 * 1000;
    const inbox = await runInbox({ deadline: deadline ? Math.min(deadline, five) : five }).catch((e) => ({ error: e.message }));
    out.inbox = inbox.error ? { error: inbox.error } : inbox.skipped ? { skipped: inbox.reason } : { read: inbox.read, added: inbox.added, replied: inbox.replied, errors: inbox.errors };
    console.log(`inbox: ${JSON.stringify(out.inbox)}`);
  }

  // Practice events (Sandbox) are never written to.
  const real = (await listEvents()).filter((e) => !e.practice);
  const hotel = await runHotelReminders(real, { deadline, pace }).catch((e) => [{ error: e.message }]);
  for (const r of hotel) console.log(`hotel ${r.days ?? "?"}-day for ${r.title ?? r.event}: ${r.error ?? `${r.sent} sent, ${r.failed ?? 0} failed, ${r.left ?? 0} left`}`);

  // A letter with a problem in it is held back and the reason logged, rather
  // than sent with a blank or a note left in.
  const letters = await runLetterRounds(real, { deadline, pace }).catch((e) => [{ error: e.message }]);
  for (const r of letters.filter((x) => !x.skipped || x.blocked)) {
    console.log(`${r.kind ?? "letter"} for ${r.title ?? r.event}: ${r.error ?? (r.blocked ? `held back — ${r.blocked[0]}` : `${r.sent} sent, ${r.failed ?? 0} failed, ${r.left ?? 0} left`)}`);
  }

  const total = (rows, k) => rows.reduce((n, r) => n + (r[k] ?? 0), 0);
  out.hotel = { sent: total(hotel, "sent"), failed: total(hotel, "failed"), errors: hotel.filter((r) => r.error).length };
  out.letters = { sent: total(letters, "sent"), failed: total(letters, "failed"), blocked: letters.filter((r) => r.blocked).length, errors: letters.filter((r) => r.error).length };
  out.left = total(hotel, "left") + total(letters, "left");
  out.detail = { hotel, letters };
  return out;
}

/** What the health check shows about the last run — counts only, no names or addresses. */
export async function noteNight(out, extra = {}) {
  const { detail, ...summary } = out;
  await putMeta("nightly", { ...summary, ...extra, finishedAt: new Date().toISOString() });
}
