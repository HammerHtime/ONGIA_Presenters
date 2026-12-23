import { createHash, randomBytes } from "node:crypto";
import { getMeta, putMeta, listMetaKeys, getRoster } from "./store.mjs";
import { testersOf, keyOf, rolesOf } from "./review.mjs";

/**
 * The directors' onboarding sign-off (Andrew, 23 Dec 2026): four documents every director signs in the Briefing Room,
 * on the review page beside the annual review. Three are signed once; the Conflict-of-Interest Declaration every year.
 *
 *   - A signature is the director's typed full legal name, the same as on the presenter agreement. It is dated and
 *     kept as it was signed: nothing here changes or deletes a signed record, and each record carries the wording it
 *     was signed against, so a later change of wording never rewrites what someone agreed to.
 *   - Status only (Andrew: no blocking). Not started / In progress / Complete / COI due (a declaration over 12 months).
 *   - Who sees what: every director their own. The president, and anyone on the "sees everyone" list (the Executive
 *     Officer to start), every director's status and signed records. A declared conflict's details go to the president
 *     and whoever is on the "conflicts go to" list (the Legal Advisor, picked on the page), never to anyone else.
 *   - Until Andrew opens it to the board, only the review's testers can see or use it.
 *
 * The wording is Andrew's spec of 23 Dec 2026, to be checked by the exec and the Legal Advisor before it opens. A change
 * of wording is a new VERSION; old records keep theirs.
 */
export const VERSION = "2026-12-23";
const lc = (v) => String(v ?? "").trim().toLowerCase();

export const DOCS = [
  {
    id: "consent", title: "Consent to Act as a Director", short: "Consent to act", renews: "once", fields: ["agency", "rank"],
    checks: [
      "I am an individual who is at least eighteen (18) years of age.",
      "I have not been found incapable of managing property by a court or under relevant legislation.",
      "I am not an undischarged bankrupt.",
      "I meet the eligibility requirements for a director in the Corporation's bylaws, including being a member in good standing of the justice community.",
      "I am not currently under suspension, or the subject of an active investigation, complaint, or criminal or disciplinary charge, by any policing, regulatory, professional, or other body, and I am in good standing with my home agency and profession.",
      "I understand that, as a director, I must act honestly and in good faith with a view to the best interests of the Corporation, and exercise the care, diligence, and skill that a reasonably prudent person would exercise.",
    ],
    statement: "I consent to act as a director of the Organization for National Gang Information & Awareness, Inc. This consent takes effect on the later of my election or appointment and the date I sign, and remains in effect until I cease to hold office under the Act and the bylaws.",
  },
  {
    id: "confidentiality", title: "Confidentiality & Information-Handling Undertaking", short: "Confidentiality", renews: "once", fields: ["agency", "rank"],
    body: [
      ["Confidential Information", "means any non-public information I receive or access through my role with the Corporation, including gang- and organized-crime intelligence and investigative information, law-enforcement-sensitive material, member and personal data, event security and operational details, financial information, and the deliberations of the board and its committees."],
      ["Protection and use.", "I will keep Confidential Information secure and use it only for the proper purposes of the Corporation. I will not disclose it to anyone, inside or outside the Corporation, who is not authorized and does not need it."],
      ["Agency protocols.", "I will handle all information in accordance with the originating agency's protocols and the Corporation's data-protection bylaw, following the more restrictive rule where they differ."],
      ["No personal gain.", "I will not use any Confidential Information, image, logo, or contact obtained through the Corporation for personal gain or any unrelated purpose."],
      ["Return of materials; obligation continues.", "On leaving the board, or on request, I will promptly return or securely destroy all Corporation property and Confidential Information in my possession. My confidentiality obligations continue even after I am no longer a director."],
    ],
    checks: ["I have read, understood, and agree to be bound by this Confidentiality & Information-Handling Undertaking."],
  },
  {
    id: "coi", title: "Conflict-of-Interest Declaration", short: "Conflict of interest", renews: "yearly", fields: ["agency", "year"],
    choice: [
      "I am not aware of any actual, potential, or perceived conflict of interest between my duties to the Corporation and any personal, financial, professional, or agency interest.",
      "I declare the actual, potential, or perceived conflict(s) of interest described below.",
    ],
    statement: "I will promptly declare to the President and the Legal Advisor any conflict of interest that arises after the date of this declaration, and I understand this declaration must be renewed each year.",
  },
  {
    id: "conduct", title: "Bylaw & Code of Conduct Acknowledgment", short: "Bylaws & conduct", renews: "once", fields: ["agency", "rank"],
    checks: [
      "I have received, read, and agree to abide by the Corporation's bylaws, as amended from time to time.",
      "I will observe the limitations of authority in the bylaws, including not speaking on behalf of the Corporation without authorization, not making negative public comments about any agency or its members, and not using the Corporation's name, image, logo, information, or property for personal gain.",
      "I will conduct myself in a civil, open, respectful, and ethical manner in my dealings on behalf of the Corporation and with its members.",
    ],
    heading2: "Continuing obligations to home agency and governing bodies",
    checks2: [
      "I acknowledge that my membership on the board does not suspend, replace, or reduce the obligations I owe to my home agency or employer. As a member of the justice community, I remain bound by the code of conduct, rules, and procedures of my home agency and, where applicable, by the Community Safety and Policing Act, 2019 (which replaced the Police Services Act), or successor legislation, and by the oversight of my governing body or professional authority.",
      "I understand that conduct arising in the course of my work with the Corporation may be reviewed and disciplined not only by the Corporation under its bylaws, but also by my home agency and its oversight bodies. In particular, where a conduct issue arises involving me at any ONGIA event or activity, the President (or the President's delegate) may, where appropriate and lawful, refer the matter to the professional standards, internal affairs, or equivalent unit of my home agency.",
    ],
    statement: "I acknowledge and agree to the continuing obligations set out above.",
  },
];
export const docOf = (id) => DOCS.find((d) => d.id === id) ?? null;
/** Every tick-box line of a document, in order: the ones under the second heading follow the first. */
export const allChecks = (d) => [...(d.checks ?? []), ...(d.checks2 ?? [])];
export const ESIG = "I understand that my typed name is my electronic signature on this document, and that it is dated and kept as a record of what I signed.";
const wordingHash = (d) => createHash("sha256").update(JSON.stringify(d)).digest("hex").slice(0, 16);

/* ---------- settings ---------- */
/**
 * Open to the board (false: the testers only), who sees everyone (the president always does), and who gets a declared
 * conflict's details (the president always does). Changed by the president on the page; nothing in the code names a
 * Legal Advisor.
 */
export async function settingsOf() {
  const s = (await getMeta("signoff:settings")) ?? {};
  return { open: s.open === true, mail: s.mail === true, viewers: Array.isArray(s.viewers) ? s.viewers.map(lc) : ["executiveofficer@ongia.ca"], coiTo: Array.isArray(s.coiTo) ? s.coiTo.map(lc) : [],
    ...(s.changed ? { changed: s.changed } : {}) };
}
export const putSettings = (s) => putMeta("signoff:settings", s);

/** Who has to sign: everyone on the board list but the advisors, who are not directors. */
export async function directors(roster = null) {
  const r = roster ?? (await getRoster()) ?? [];
  return r.filter((m) => m.role !== "advisor" && m.email).map((m) => ({ email: lc(m.email), name: m.name || m.email }));
}
export async function mayEnter(email, S = null) {
  const e = lc(email);
  if (!e) return false;
  if ((await testersOf()).emails.map(lc).includes(e)) return true;
  if (!(S ?? (await settingsOf())).open) return false;
  return ((await getRoster()) ?? []).some((m) => lc(m.email) === e);
}
/**
 * "The president" here is whoever holds the President role on the board list, not the desk's owners (which include
 * the VP): the spec gives everyone's status to the president and the Executive Officer, and a conflict's details to
 * the president and the Legal Advisor.
 */
export const isPresident = async (email) => !!lc(email) && (await rolesOf()).president === lc(email);
export const maySeeAll = async (email, S) => (await isPresident(email)) || S.viewers.includes(lc(email));
export const maySeeConflicts = async (email, S) => (await isPresident(email)) || S.coiTo.includes(lc(email));

/* ---------- records ---------- */
const recPrefix = (email) => `signoff:rec:${keyOf(email)}:`;
export async function recordsOf(email) {
  const keys = await listMetaKeys(recPrefix(email));
  const recs = (await Promise.all(keys.map((k) => getMeta(k)))).filter(Boolean);
  return recs.sort((a, b) => String(a.signedAt).localeCompare(String(b.signedAt)));
}
/** The latest signed record of each document. */
export const latestOf = (recs) => Object.fromEntries(DOCS.map((d) => [d.id, [...recs].reverse().find((r) => r.doc === d.id) ?? null]));
const YEAR_MS = 365 * 86400e3;
export const coiCurrent = (rec, now = Date.now()) => !!rec && now - Date.parse(rec.signedAt) < YEAR_MS;
/** When this document next needs signing: never for a once-only one signed; a declaration a year after it was signed. */
export const dueFor = (d, rec, now = Date.now()) => !rec ? true : d.renews === "yearly" ? !coiCurrent(rec, now) : false;

export function statusOf(recs, now = Date.now()) {
  const L = latestOf(recs);
  const signed = DOCS.filter((d) => L[d.id] && !dueFor(d, L[d.id], now)).length;
  const any = DOCS.some((d) => L[d.id]);
  const status = !any ? "not-started" : signed === DOCS.length ? "complete"
    : DOCS.every((d) => L[d.id]) && !coiCurrent(L.coi, now) ? "coi-due" : "in-progress";
  return { status, signed, of: DOCS.length, coiAt: L.coi?.signedAt ?? null, coiDueAt: L.coi ? new Date(Date.parse(L.coi.signedAt) + YEAR_MS).toISOString() : null };
}

export const profileOf = async (email) => (await getMeta(`signoff:profile:${keyOf(email)}`)) ?? null;

const clip = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const sameName = (a, b) => clip(a, 200).toLowerCase() === clip(b, 200).toLowerCase();

/**
 * Sign one document. Every tick-box must be ticked, the conflict declaration needs one choice (and details if a
 * conflict is declared), and the signature is the full legal name typed again. A once-only document already signed
 * is not signed again; a declaration is signed again only once it is due.
 */
export async function sign(who, docId, body, now = Date.now()) {
  const d = docOf(docId);
  if (!d) return { error: "No such document." };
  const recs = await recordsOf(who.email);
  const had = latestOf(recs)[d.id];
  if (had && !dueFor(d, had, now)) return { error: d.renews === "yearly" ? "Your declaration is current: it renews a year after you signed it." : "You've already signed this one." };
  const legalName = clip(body?.legalName, 120), signature = clip(body?.signature, 120);
  const agency = clip(body?.agency, 160), rank = clip(body?.rank, 120);
  if (!legalName || legalName.split(" ").length < 2) return { error: "Please give your full legal name." };
  if (d.fields.includes("agency") && !agency) return { error: "Please give your home agency or employer." };
  if (d.fields.includes("rank") && !rank) return { error: "Please give your position or rank." };
  const checks = Array.isArray(body?.checks) ? body.checks.map((c) => c === true) : [];
  const want = allChecks(d).length;
  if (want && (checks.length !== want || checks.some((c) => !c))) return { error: "Please tick every box." };
  let choice = null, details = "";
  if (d.choice) {
    choice = body?.choice === 0 || body?.choice === 1 ? body.choice : null;
    if (choice === null) return { error: "Please choose one." };
    details = choice === 1 ? String(body?.details ?? "").trim().slice(0, 4000) : "";
    if (choice === 1 && details.length < 3) return { error: "Please describe the conflict." };
  }
  if (body?.esign !== true) return { error: "Please confirm your electronic signature." };
  if (!signature || !sameName(signature, legalName)) return { error: "Type your full legal name to sign, the same as above." };
  const at = new Date(now);
  const rec = {
    doc: d.id, email: lc(who.email), name: who.name || legalName, legalName, agency, ...(d.fields.includes("rank") ? { rank } : {}),
    ...(d.fields.includes("year") ? { year: at.getUTCFullYear() } : {}),
    checks, ...(d.choice ? { choice, details } : {}), signature, esign: true, signedAt: at.toISOString(),
    version: VERSION, wordingHash: wordingHash(d), wording: d,
  };
  await putMeta(`${recPrefix(who.email)}${d.id}:${at.toISOString()}:${randomBytes(3).toString("hex")}`, rec);
  const prof = (await profileOf(who.email)) ?? {};
  await putMeta(`signoff:profile:${keyOf(who.email)}`, { ...prof, legalName, agency, ...(rank ? { rank } : {}) });
  return { record: rec };
}

/** A record as a person may see it: a declared conflict's details only for the director and the conflicts list. */
export function shown(rec, { conflicts = false, self = false } = {}) {
  if (!rec) return null;
  const { wording, ...r } = rec;
  if (r.doc === "coi" && !(conflicts || self)) { delete r.details; delete r.choice; }
  return { ...r, title: wording?.title ?? docOf(r.doc)?.title };
}
