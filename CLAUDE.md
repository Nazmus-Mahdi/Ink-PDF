# Ink PDF — notes for Claude

Windows PDF reader (Electron) with annotation tools in a hover rail. See README.md for user-facing features.

## Commands

| Command | Use |
|---|---|
| `npm install` then `node node_modules/electron/install.js` | Setup (npm may block Electron's postinstall) |
| `npm run typecheck` | Must be clean before finishing |
| `npm run build` | esbuild bundle to `dist/` |
| `npm test` | Real-app end-to-end test (`tools/e2e.mjs`, 59 checks). Run after every change |
| `npm run dist` | NSIS installer to `release/` |
| `node tools/check-dpi.mjs <file.pdf>` | Prints resolution of saved image stamps |

## Layout

- `src/main/main.ts` — window, `app://bundle/` protocol, file IO (atomic save + one backup per file per session), recent files, print, single instance. `preload.ts` exposes `window.ink`.
- `src/renderer/app.ts` — shell UI, menus, shortcuts, open/save flow.
- `src/renderer/pdf/viewer.ts` — wraps pdf.js `PDFViewer`. `pdfio.ts` — reads/writes our annotations with @cantoo/pdf-lib.
- `src/renderer/canvas/` — one Fabric canvas per page (`layer.ts`), coordinator with undo (`annotations.ts`), tools in `tools/`. `canvasView.ts` is the infinite-canvas camera; in canvas mode `Annotations` drives a single layer (index 0) from it instead of pdf.js pages.
- `src/renderer/pdf/templates.ts` — page backgrounds as PDF content (grid and dots are tiling patterns), new documents, insert page. `ui/pageDialogs.ts` — New PDF and Insert page dialogs.
- `src/renderer/ui/` — rail and flyouts (`rail.ts`), tab strip (`tabbar.ts`), sidebar, dialogs.
- `src/renderer/styles.css` — all styling, light/dark via variables.

## Invariants (break these and saved files go wrong)

- Tabs: each tab (`DocTab` in `app.ts`) has its own pane (`.tab-pane`: scroll area, canvas host, rail), `DocViewer`, `Annotations`, `Sidebar` and undo history. Only the active pane is shown; `App.doc/view/ann/rail/canvas` are getters for the active tab and `el.container` is swapped on switch. Viewer/annotation events of a hidden tab must not touch the title bar (check `tab === this.tab`). Main keeps each window's open files (`win:set-files`) and asks the window to close (`app:close-request`), which asks about every edited tab.
- Scene units are PDF points in `page.getViewport({scale:1})` space. Layer transform = `viewport.transform × invert(base)`; this covers zoom, /Rotate and crop box.
- Saved annotations carry `/InkPDF true`; editable source JSON is in catalog `/InkPDFData`. On open, `readInk` strips both and restores objects as editable. Saving again must not duplicate (tested).
- Saves use `useObjectStreams:false` so `/InkPDFData` stays byte-searchable.
- Text/equation/graph/image become `/Stamp` with a 600 dpi PNG appearance (`RASTER` in `pdfio.ts`); bitmaps are not upsampled; 36 MP cap.
- pdf.js removes unknown children of a page div on reset; a MutationObserver re-attaches layers. Don't remove it.
- Reading mode: `.ink-layer` has `pointer-events:none` so text selection and links work.
- Open order: `ann.reset()` must run before `view.open()`. `open()` resolves after 'pagesinit' (it sets the start zoom there; pdf.js ignores earlier scale changes), and 'pagesinit' starts the page observer that `reset()` would otherwise disconnect.
- Clipboard: Electron 45 has only the async `clipboard.read/write/has` API (no readImage). Copying annotations clears the system clipboard so an older picture doesn't win on Ctrl+V.
- Page insert/delete (`App.changePages`) rewrites the base bytes with pdf-lib, remaps annotation page indexes, then reloads (reset → open). Undo is the toast; it is not in the annotation undo stack.
- Infinite canvas files: `/InkPDFData` has a `canvas` field (`bg`, `view`). The page is regenerated on every save from the content bounds + 24 pt; transform user→scene is `[k,0,0,-k,left,bottom]` (k = UserUnit, >1 only past 14,000 pt). The screen background (CSS) and the PDF pattern both anchor cells at scene multiples of `CELL`.
- Untitled documents have `doc.path === ''`; Save goes to Save As (main resolves a bare name into Documents). New PDF and Open in a window that has a document open a new tab (`win:new` with a spec still starts a window with a new document; `app:initial` returns it as `newDoc`).
- Quick tools (title bar, P/H/E) set `rail.quiet`, so the rail stays hidden; their flyout is anchored under the button (`from-top`).
- Title bar is a 3-column grid; media queries drop the Annotate word (<1120px), fit/rotate (<960px), quick tools (<760px).

## Known gaps / improvement ideas

- Text, equations and graphs are images in other readers (could emit `/FreeText` for plain text).
- Encrypted PDFs are saved unencrypted.
- No Read Aloud, no page reorder (insert/delete exist), no form-field editing beyond filling.
- Installer is unsigned.
