// Scanned PDFs read as pictures (1 Dec 2026): the Victoria Delta bill's fax-coded scans came through to Claude as ten
// blank pages. A PDF with no text has each page's scan taken out as a PNG; a PDF with text goes as itself.
const REPO = new URL("../../", import.meta.url).pathname;
const { scannedPages, toPng, fileBlocks } = await import(REPO + "netlify/functions/lib/pdfscan.mjs");
const PDFDocument = (await import("pdfkit")).default;
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const make = (draw) => new Promise((res) => { const d = new PDFDocument({ size: "LETTER" }); const parts = []; d.on("data", (c) => parts.push(c)); d.on("end", () => res(Buffer.concat(parts))); draw(d); d.end(); });

// A 1-bit page, 16 × 2: the first row black, the second white.
const one = toPng({ width: 16, height: 2, kind: 1, data: new Uint8Array([0, 0, 255, 255]) });
ok("a 1-bit scan becomes a 1-bit greyscale PNG", one.subarray(1, 4).toString() === "PNG" && one[24] === 1 && one[25] === 0);
const pic = toPng({ width: 40, height: 30, kind: 2, data: new Uint8Array(40 * 30 * 3).fill(200) });
const scan = await make((d) => { d.image(pic, 50, 50, { width: 400 }); d.addPage(); d.image(pic, 50, 50, { width: 400 }); });
const pages = await scannedPages(scan);
ok("a PDF of scans gives one picture a page", pages?.length === 2 && pages[0].subarray(1, 4).toString() === "PNG", pages?.length);
const typed = await make((d) => d.text("Delta Hotels invoice, total $19,734.87"));
ok("a PDF with text is left to go as itself", (await scannedPages(typed)) === null);
const blocks = await fileBlocks(scan, "application/pdf");
ok("Claude is sent the pictures", blocks.length === 2 && blocks.every((b) => b.type === "image" && b.source.media_type === "image/png"));
ok("a text PDF is sent as a document", (await fileBlocks(typed, "application/pdf"))[0].type === "document");
ok("a broken PDF still goes, as itself", (await fileBlocks(Buffer.from("%PDF-1.4 junk"), "application/pdf"))[0].type === "document");
ok("a photo goes as itself", (await fileBlocks(Buffer.from([0xff, 0xd8]), "image/jpeg"))[0].type === "image");
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
