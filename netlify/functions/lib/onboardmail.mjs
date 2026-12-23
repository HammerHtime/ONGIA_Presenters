import { esc } from "./text.mjs";
import { layout, sendBoardMail } from "./mail.mjs";
import { siteUrl } from "./site.mjs";
import { getRoster } from "./store.mjs";
import { plannedMail, noteMail } from "./onboarding.mjs";

/**
 * The onboarding emails (lib/onboarding.mjs). Each has one button to the sign-off page, where a director fills in their
 * details and signs the four documents. Replies go to the president. Sent only once Andrew has switched them on.
 */
const first = (name) => String(name ?? "").trim().split(/\s+/)[0] || "";
const strip = (l) => String(l).replace(/<li[^>]*>/g, "- ").replace(/<\/li>/g, "\n").replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
const FOOTER = "ONGIA HQ · Organization for National Gang Information & Awareness";

async function president() {
  const p = ((await getRoster()) ?? []).find((m) => m.role === "president");
  return p ? { name: p.name, email: p.email } : { name: "The President", email: "" };
}
function message(to, subject, heading, lines, label, signer) {
  const href = `${siteUrl()}/board#/signoff`;
  const all = [...lines, `${esc(signer.name)}<br>President, ONGIA`];
  return { to, ...(signer.email ? { replyTo: signer.email } : {}), subject,
    html: layout({ heading, lines: all, button: { label, href }, footer: FOOTER }),
    text: [heading, "", ...all.map((l) => `${strip(l)}\n`), `${label}: ${href}`, "", "--", FOOTER].join("\n") };
}

export async function welcomeMessage(rec) {
  const p = await president();
  return message(rec.email, "Welcome to the ONGIA board", "Welcome to the board", [
    `Hello ${esc(first(rec.name))},`,
    "Welcome to the ONGIA board. I'm glad you're with us.",
    "Before your first meeting, please take ten minutes to do two things in ONGIA HQ, our board's online desk:",
    `<ul style="margin:0 0 14px;padding-left:20px;line-height:1.55"><li>Fill in your details: phone, home agency, rank and a short bio.</li><li>Sign four documents: consent to act as a director, confidentiality, a conflict-of-interest declaration, and the bylaws and code of conduct.</li></ul>`,
    "Sign in with your new ONGIA Microsoft account. You type your name to sign, and you can stop and come back.",
    "Any questions, just reply to this email.",
  ], "Open ONGIA HQ", p);
}

export async function reminderMessage(rec, st) {
  const p = await president();
  const left = [!st.profile ? "your details" : "", !st.signoff ? `${["", "one", "two", "three", "all four"][4 - (st.signed ?? 0)]}${st.signed ? " of the four documents" : " documents"}` : ""].filter(Boolean).join(" and ");
  return message(rec.email, "A reminder: your ONGIA board sign-off", "Still to do", [
    `Hello ${esc(first(rec.name))},`,
    `A quick reminder that your board sign-off isn't finished yet. Still to do in ONGIA HQ: ${esc(left)}. It takes about ten minutes.`,
    "Any questions, just reply to this email.",
  ], "Finish in ONGIA HQ", p);
}

export async function renewalMessage(d, year) {
  const p = await president();
  return message(d.email, `Your ${year} conflict-of-interest declaration`, `Your ${year} declaration`, [
    `Hello ${esc(first(d.name))},`,
    `It's time to renew your conflict-of-interest declaration for ${year}. Every director renews it once a year. It takes a minute.`,
    "Any questions, just reply to this email.",
  ], "Renew in ONGIA HQ", p);
}

/** The morning run's part: send what plannedMail says is due, and note each one. */
export async function runOnboardingMail({ now = new Date(), send = sendBoardMail } = {}) {
  const out = [];
  for (const item of await plannedMail(now)) {
    const msg = item.kind === "welcome" ? await welcomeMessage(item.rec) : item.kind === "reminder" ? await reminderMessage(item.rec, item.st) : await renewalMessage(item.rec, item.year);
    let r;
    try { r = await send(msg); r = r?.skipped ? { error: r.reason } : { sent: true }; } catch (e) { r = { error: e.message }; }
    await noteMail(item, r, now);
    out.push({ kind: item.kind, to: item.rec.email, ...r });
  }
  return out;
}
