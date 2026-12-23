import PDFDocument from "pdfkit";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { formatDate } from "./deadlines.mjs";
import { ESIG } from "./signoff.mjs";

/**
 * A director's signed onboarding documents as one PDF, for the board's files (Andrew, 23 Dec 2026: "store the completed
 * record against the director's profile; allow export"). Each record is printed in the wording it was signed against,
 * with every box ticked, the typed signature in the script face the presenter agreements use, and the date and time.
 * A declared conflict's details print only when the reader may see them (`conflicts`).
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASSET_DIRS = [path.resolve(HERE, "../../../public/assets"), path.resolve(HERE, "../../public/assets"), path.resolve(process.cwd(), "public/assets"), "/var/task/public/assets"];
const ASSETS = ASSET_DIRS.find((d) => existsSync(path.join(d, "fonts", "GreatVibes-Regular.ttf"))) ?? ASSET_DIRS[0];
const SCRIPT_FONT = path.join(ASSETS, "fonts", "GreatVibes-Regular.ttf");
const NAVY = "#14213d", GOLD = "#b8922a", INK = "#1b2333", MUTED = "#6b7280", LINE = "#d9d4c4";
const stamp = (iso) => `${formatDate(String(iso).slice(0, 10))}, ${new Date(iso).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit", timeZone: "America/Toronto" })} Toronto`;

export function signoffPdf(person, records, { conflicts = false } = {}) {
  const doc = new PDFDocument({ size: "LETTER", margins: { top: 54, bottom: 54, left: 54, right: 54 }, info: { Title: `${person.name} · ONGIA director sign-off` } });
  const chunks = [];
  doc.on("data", (b) => chunks.push(b));
  const done = new Promise((res) => doc.on("end", () => res(Buffer.concat(chunks))));
  const hasScript = existsSync(SCRIPT_FONT);
  if (hasScript) doc.registerFont("Script", SCRIPT_FONT);
  const W = doc.page.width - 108, X = 54;
  const room = (h) => { if (doc.y + h > doc.page.height - 60) doc.addPage(); };
  const para = (t, o = {}) => { room(24); doc.font(o.bold ? "Helvetica-Bold" : o.italic ? "Helvetica-Oblique" : "Helvetica").fontSize(o.size ?? 10).fillColor(o.color ?? INK).text(t, X + (o.indent ?? 0), doc.y, { width: W - (o.indent ?? 0), lineGap: 1.5 }); };
  const tick = (t, on) => {
    room(28); const y = doc.y;
    doc.lineWidth(0.8).strokeColor(NAVY).rect(X, y + 1, 9, 9).stroke();
    if (on) doc.font("Helvetica-Bold").fontSize(9).fillColor(NAVY).text("X", X + 1.6, y + 1.2, { lineBreak: false });
    doc.font("Helvetica").fontSize(10).fillColor(INK).text(t, X + 16, y, { width: W - 16, lineGap: 1.5 });
    doc.moveDown(0.25);
  };

  doc.rect(0, 0, doc.page.width, 78).fill(NAVY);
  doc.rect(0, 78, doc.page.width, 3).fill(GOLD);
  doc.font("Helvetica-Bold").fontSize(18).fillColor("#ffffff").text("ONGIA director sign-off", X, 26);
  doc.font("Helvetica").fontSize(10).fillColor("#d6d9e0").text("Organization for National Gang Information & Awareness, Inc. · Confidential board record", X, 50);
  doc.y = 104;
  doc.font("Helvetica-Bold").fontSize(16).fillColor(INK).text(person.name, X, doc.y);
  para(`${person.email} · ${records.length} of 4 documents signed`, { color: MUTED });

  records.forEach((r, i) => {
    const d = r.wording;
    if (i) { room(60); doc.moveDown(0.8); doc.lineWidth(0.6).strokeColor(LINE).moveTo(X, doc.y).lineTo(X + W, doc.y).stroke(); }
    doc.moveDown(0.8);
    para(d.title, { bold: true, size: 13, color: NAVY });
    para(`${d.renews === "yearly" ? `Renews every year${r.year ? ` · ${r.year} declaration` : ""}` : "Signed once"} · wording of ${r.version}`, { color: MUTED, size: 9 });
    doc.moveDown(0.4);
    const facts = [["Full legal name", r.legalName], ["Email", r.email], ["Home agency / employer", r.agency], ...(r.rank ? [["Position / rank", r.rank]] : []), ...(r.year ? [["Declaration year", String(r.year)]] : [])];
    for (const [k, v] of facts) para(`${k}: ${v}`, { size: 10 });
    doc.moveDown(0.4);
    for (const [b, t] of d.body ?? []) {
      room(40);
      doc.font("Helvetica-Bold").fontSize(10).fillColor(INK).text(`${b} `, X, doc.y, { width: W, lineGap: 1.5, continued: true }).font("Helvetica").text(t);
      doc.moveDown(0.3);
    }
    (d.checks ?? []).forEach((t, k) => tick(t, r.checks?.[k]));
    if (d.heading2) { doc.moveDown(0.3); para(d.heading2, { bold: true }); doc.moveDown(0.2); }
    (d.checks2 ?? []).forEach((t, k) => tick(t, r.checks?.[(d.checks ?? []).length + k]));
    if (d.choice) {
      if (conflicts) {
        d.choice.forEach((t, k) => tick(t, r.choice === k));
        if (r.choice === 1) { para("Details:", { bold: true }); para(r.details || "", { indent: 16 }); }
      } else para("Declaration made. Its contents go to the President and the Legal Advisor.", { italic: true, color: MUTED });
    }
    if (d.statement) { doc.moveDown(0.3); para(`"${d.statement}"`, { italic: true }); }
    doc.moveDown(0.3);
    tick(ESIG, r.esign);
    room(70); doc.moveDown(0.4);
    const y = doc.y;
    if (hasScript) doc.font("Script").fontSize(26).fillColor(NAVY).text(r.signature, X, y, { width: W, lineBreak: false });
    else doc.font("Helvetica-Oblique").fontSize(16).fillColor(NAVY).text(r.signature, X, y + 6, { width: W, lineBreak: false });
    doc.lineWidth(0.6).strokeColor(LINE).moveTo(X, y + 36).lineTo(X + 280, y + 36).stroke();
    doc.y = y + 40;
    para(`Electronic signature of ${r.legalName} · signed ${stamp(r.signedAt)}`, { color: MUTED, size: 9 });
  });
  if (!records.length) { doc.moveDown(1); para("Nothing signed yet.", { italic: true, color: MUTED }); }
  doc.end();
  return done;
}
