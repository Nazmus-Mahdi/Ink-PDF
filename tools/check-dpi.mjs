// Prints the resolution of every image stamp in a saved PDF: node tools/check-dpi.mjs file.pdf
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import fs from 'node:fs';
const d = await PDFDocument.load(fs.readFileSync(process.argv[2]));
d.getPages().forEach((p, n) => {
  const a = p.node.Annots();
  for (let i = 0; i < (a?.size() ?? 0); i++) {
    const x = a.lookup(i);
    if (x.get(PDFName.of('Subtype'))?.toString() !== '/Stamp') continue;
    const ap = x.lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
    const im = ap.dict.lookup(PDFName.of('Resources')).lookup(PDFName.of('XObject')).lookup(PDFName.of('Im0'));
    const r = x.lookup(PDFName.of('Rect')).asArray().map(v => v.asNumber());
    const w = im.dict.lookup(PDFName.of('Width')).asNumber();
    const h = im.dict.lookup(PDFName.of('Height')).asNumber();
    const wPt = r[2] - r[0] - 1;
    console.log(`page ${n + 1}: ${w}x${h} px over ${wPt.toFixed(1)} pt wide = ${Math.round(w / (wPt / 72))} dpi`);
  }
});
