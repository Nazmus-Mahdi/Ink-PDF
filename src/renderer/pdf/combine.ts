// Merge and split: pages copied from other PDFs into the open one, and chosen pages copied
// out into new PDFs. The source files are only read; new files are written by the caller.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFObjectCopier } from '@cantoo/pdf-lib';

/**
 * Copies every page of `src` into `doc`, starting at index `at`. Pages keep their own
 * annotations from other apps. Returns the number of pages added.
 * (Synchronous, so it can run inside App.changePages.)
 */
export function insertPdf(doc: PDFDocument, src: PDFDocument, at: number): number {
  const copier = PDFObjectCopier.for(src.context, doc.context);
  const pages = src.getPages();
  pages.forEach((p, k) => {
    const node = copier.copy(p.node);
    const ref = doc.context.register(node);
    const parent = doc.catalog.insertLeafNode(ref, at + k);
    node.setParent(parent);
  });
  (doc as any).pageCount = undefined;
  (doc as any).pageCache.invalidate();
  return pages.length;
}

/**
 * Removes this app's private mark from a document's annotations, so they become ordinary
 * annotations (used for files whose editable data can't be carried over, like infinite canvases).
 */
export function unmarkInk(doc: PDFDocument) {
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!(annots instanceof PDFArray)) continue;
    for (let i = 0; i < annots.size(); i++) {
      const d = annots.lookup(i);
      if (d instanceof PDFDict) d.delete(PDFName.of('InkPDF'));
    }
  }
  doc.catalog.delete(PDFName.of('InkPDFData'));
}

/** A new PDF with only these pages (0-based, in this order). */
export async function extractPages(base: Uint8Array, indices: number[], password?: string): Promise<Uint8Array> {
  const src = await PDFDocument.load(base, { updateMetadata: false, ignoreEncryption: true, password } as any);
  const out = await PDFDocument.create({ updateMetadata: false });
  const title = src.getTitle();
  if (title) out.setTitle(title);
  for (const p of await out.copyPages(src, indices)) out.addPage(p);
  return out.save({ useObjectStreams: false, updateFieldAppearances: false });
}

/**
 * Reads a page list like "1-3, 5, 8-" (1-based, as people type it) into 0-based indexes,
 * in the order given, without repeats. "all" or "" is every page. Returns null when a part
 * is not a page number or is out of range.
 */
export function parsePageRange(text: string, count: number): number[] | null {
  const t = text.trim().toLowerCase();
  if (!t || t === 'all') return [...Array(count).keys()];
  const out: number[] = [];
  for (const part of t.split(/[,;]+/).map(s => s.trim()).filter(Boolean)) {
    const m = /^(\d+)?\s*(?:(-|–|to)\s*(\d+)?)?$/.exec(part);
    if (!m || (!m[1] && !m[3])) return null;
    const a = m[1] ? Number(m[1]) : 1;
    const b = m[2] ? (m[3] ? Number(m[3]) : count) : a;
    if (a < 1 || b < 1 || a > count || b > count) return null;
    const step = a <= b ? 1 : -1;
    for (let i = a; i !== b + step; i += step) if (!out.includes(i - 1)) out.push(i - 1);
  }
  return out.length ? out : null;
}

/** "1–3, 5" for a list of 0-based indexes: the short form used in file names and messages. */
export function describePages(indices: number[]): string {
  const parts: string[] = [];
  for (let k = 0; k < indices.length; ) {
    let j = k;
    while (j + 1 < indices.length && indices[j + 1] === indices[j] + 1) j++;
    parts.push(j > k ? `${indices[k] + 1}-${indices[j] + 1}` : String(indices[k] + 1));
    k = j + 1;
  }
  return parts.join(', ');
}
