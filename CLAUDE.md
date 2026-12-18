# Ink PDF — notes for Claude

Windows PDF reader (Electron) with annotation tools in a hover rail. See README.md for user-facing features.

## Commands

| Command | Use |
|---|---|
| `npm install` then `node node_modules/electron/install.js` | Setup (npm may block Electron's postinstall) |
| `npm run typecheck` | Must be clean before finishing |
| `npm run build` | esbuild bundle to `dist/` |
| `npm test` | Real-app end-to-end test (`tools/e2e.mjs`, 42 checks). Run after every change |
| `npm run dist` | NSIS installer to `release/` |
| `node tools/check-dpi.mjs <file.pdf>` | Prints resolution of saved image stamps |

## Layout

- `src/main/main.ts` — window, `app://bundle/` protocol, file IO (atomic save + one backup per file per session), recent files, print, single instance. `preload.ts` exposes `window.ink`.
- `src/renderer/app.ts` — shell UI, menus, shortcuts, open/save flow.
- `src/renderer/pdf/viewer.ts` — wraps pdf.js `PDFViewer`. `pdfio.ts` — reads/writes our annotations with @cantoo/pdf-lib.
- `src/renderer/canvas/` — one Fabric canvas per page (`layer.ts`), coordinator with undo (`annotations.ts`), tools in `tools/`.
- `src/renderer/ui/` — rail and flyouts (`rail.ts`), sidebar, dialogs.
- `src/renderer/styles.css` — all styling, light/dark via variables.

## Invariants (break these and saved files go wrong)

- Scene units are PDF points in `page.getViewport({scale:1})` space. Layer transform = `viewport.transform × invert(base)`; this covers zoom, /Rotate and crop box.
- Saved annotations carry `/InkPDF true`; editable source JSON is in catalog `/InkPDFData`. On open, `readInk` strips both and restores objects as editable. Saving again must not duplicate (tested).
- Saves use `useObjectStreams:false` so `/InkPDFData` stays byte-searchable.
- Text/equation/graph/image become `/Stamp` with a 600 dpi PNG appearance (`RASTER` in `pdfio.ts`); bitmaps are not upsampled; 36 MP cap.
- pdf.js removes unknown children of a page div on reset; a MutationObserver re-attaches layers. Don't remove it.
- Reading mode: `.ink-layer` has `pointer-events:none` so text selection and links work.
- Open order: `ann.reset()` must run before `view.open()`. `open()` resolves after 'pagesinit' (it sets the start zoom there; pdf.js ignores earlier scale changes), and 'pagesinit' starts the page observer that `reset()` would otherwise disconnect.
- Clipboard: Electron 45 has only the async `clipboard.read/write/has` API (no readImage). Copying annotations clears the system clipboard so an older picture doesn't win on Ctrl+V.
- Title bar is a 3-column grid; media queries drop the Annotate word (<1120px), fit/rotate (<960px), quick tools (<760px).

## Known gaps / improvement ideas

- Text, equations and graphs are images in other readers (could emit `/FreeText` for plain text).
- Encrypted PDFs are saved unencrypted.
- No Read Aloud, no page organise (insert/delete/reorder pages), no form-field editing beyond filling.
- Installer is unsigned.
