// pdf.js setup. The viewer components read the library from globalThis.pdfjsLib,
// so this module must be imported before 'pdfjs-dist/web/pdf_viewer.mjs'.
import * as pdfjsLib from 'pdfjs-dist';

(globalThis as any).pdfjsLib = pdfjsLib;
pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.mjs';

export const PDF_DATA = {
  cMapUrl: 'vendor/pdfjs/cmaps/',
  cMapPacked: true,
  standardFontDataUrl: 'vendor/pdfjs/standard_fonts/',
  wasmUrl: 'vendor/pdfjs/wasm/',
  iccUrl: 'vendor/pdfjs/iccs/',
};

export { pdfjsLib };
