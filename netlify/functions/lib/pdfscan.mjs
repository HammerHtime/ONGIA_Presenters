import { deflateSync } from "node:zlib";

/**
 * Scanned PDFs as pictures, for Claude to read. A hotel's bill scanned on an office copier comes as black-and-white
 * fax-coded pages (CCITT), which Claude's PDF reader takes as blank (1 Dec 2026: the Victoria Delta bill, "All 10 pages
 * came through blank"). A PDF with no text on any page has each page's scan taken out and made a PNG here; a PDF with
 * text is left to be read as itself. Returns PNG buffers, or null when the PDF should go as it is.
 */
export async function scannedPages(bytes, opts = {}) { return (await scanned(bytes, opts)).pages; }

async function scanned(bytes, opts = {}) {
  // pdf.js's own warnings, kept with the answer when no scan comes out.
  const said = [], log = console.log, warn = console.warn;
  console.log = console.warn = (...a) => { said.push(a.join(" ").slice(0, 160)); };
  try {
    const r = await scanPages(bytes, opts);
    if (!r.pages && said.length) r.why = `${r.why ?? ""}; pdf.js said: ${[...new Set(said)].slice(0, 4).join(" | ")}`;
    return r;
  } finally { console.log = log; console.warn = warn; }
}

async function scanPages(bytes, { max = 20 } = {}) {
  globalThis.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // A copy: pdf.js takes over the memory it is given, and the caller still needs the file.
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes).slice(), useSystemFonts: false, isEvalSupported: false, disableFontFace: true, isOffscreenCanvasSupported: false, verbosity: 1 }).promise;
  const out = [], why = [];
  for (let n = 1; n <= Math.min(doc.numPages, max); n++) {
    const page = await doc.getPage(n);
    if ((await page.getTextContent()).items.some((i) => String(i.str ?? "").trim())) return { pages: null, why: `text on page ${n}` };
    const ops = await page.getOperatorList();
    let best = null; const skipped = [];
    for (let i = 0; i < ops.fnArray.length; i++) {
      if (ops.fnArray[i] !== pdfjs.OPS.paintImageXObject) continue;
      const id = ops.argsArray[i][0];
      const img = await new Promise((resolve) => { try { page.objs.get(id, resolve); } catch { resolve(null); } });
      if (!img?.data) skipped.push(img ? `kind ${img.kind ?? "?"} ${Object.keys(img).join("/")}` : "none");
      if (img?.data && (!best || img.width * img.height > best.width * best.height)) best = img;
    }
    if (best) { const png = toPng(best); if (png) out.push(png); else why.push(`page ${n}: kind ${best.kind} not made a PNG`); }
    else {
      const names = Object.fromEntries(Object.entries(pdfjs.OPS).map(([k, v]) => [v, k]));
      const used = [...new Set(ops.fnArray)].map((f) => names[f] ?? f).join(",");
      why.push(`page ${n}: ${ops.fnArray.length} ops [${used}], ${skipped.join(", ") || "none drawn"}, pdf.js ${pdfjs.version}, node ${process.version}`);
    }
  }
  return { pages: out.length ? out : null, why: why.slice(0, 3).join("; ") };
}

/** pdf.js image data (kind 1: 1-bit grey, rows padded to a byte, 1 = white; 2: RGB; 3: RGBA) as a PNG. */
export function toPng({ width, height, kind, data }) {
  const [depth, colour, rowBytes] = kind === 1 ? [1, 0, Math.ceil(width / 8)] : kind === 2 ? [8, 2, width * 3] : kind === 3 ? [8, 6, width * 4] : [];
  if (!depth || data.length < rowBytes * height) return null;
  const raw = Buffer.alloc((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) Buffer.from(data.buffer, data.byteOffset + y * rowBytes, rowBytes).copy(raw, y * (rowBytes + 1) + 1);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = depth; ihdr[9] = colour;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, body) {
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
  const tb = Buffer.concat([Buffer.from(type, "ascii"), body]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(tb));
  return Buffer.concat([len, tb, crc]);
}

/**
 * What to send Claude for a file: a photo as itself; a PDF as itself, or, when it is only scans, as a picture of each
 * page. A scan that can't be taken out leaves the PDF to go as it is.
 */
export async function fileBlocks(bytes, type) {
  const b64 = (b) => Buffer.from(b).toString("base64");
  if (type !== "application/pdf") return [{ type: "image", source: { type: "base64", media_type: type, data: b64(bytes) } }];
  let why = "";
  const pages = await scanned(bytes).then((r) => { why = r.why ?? ""; return r.pages; }).catch((e) => { why = String(e?.message ?? e).slice(0, 200); console.error("scan pages failed", why); return null; });
  // `how` says what went, for checking a read that came back wrong.
  return Object.assign(pages ? pages.map((p) => ({ type: "image", source: { type: "base64", media_type: "image/png", data: b64(p) } }))
    : [{ type: "document", source: { type: "base64", media_type: type, data: b64(bytes) } }], { how: pages ? `${pages.length} page pictures` : `the PDF${why ? ` (scans not taken out: ${why})` : ""}` });
}
