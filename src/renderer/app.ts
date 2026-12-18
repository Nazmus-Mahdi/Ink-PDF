// The window controller: title bar, start screen, document lifecycle, saving, printing,
// search, zoom, drag and drop, and keyboard shortcuts.
import { FabricImage, type FabricObject } from 'fabric';
import type { InkApi } from '../main/preload';
import { Annotations } from './canvas/annotations';
import type { PageLayer } from './canvas/layer';
import { loadToolSettings, toolSettings, saveToolSettings } from './canvas/settings';
import type { ToolName } from './canvas/tool';
import { makeGraph } from './math/graph';
import { makeEquation } from './math/latex';
import { readInk, writeInk } from './pdf/pdfio';
import { pdfjsLib } from './pdf/pdfjs';
import { DocViewer } from './pdf/viewer';
import { clear, h, icon } from './ui/dom';
import { equationDialog, graphDialog } from './ui/mathDialogs';
import { closeMenu, showDialog, showMenu, toast, type MenuItem } from './ui/overlay';
import { Rail } from './ui/rail';
import { Sidebar } from './ui/sidebar';

declare global {
  interface Window {
    ink: InkApi;
  }
}

const api = window.ink;

interface OpenDoc {
  path: string;
  name: string;
  base: Uint8Array;
  password?: string;
  hadInk: boolean;
}

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

export class App {
  private root = document.getElementById('app')!;
  private doc: OpenDoc | null = null;
  private dirty = false;
  private busy = false;
  private view!: DocViewer;
  private ann!: Annotations;
  private rail!: Rail;
  private sidebar!: Sidebar;
  private el = {} as {
    titlebar: HTMLElement;
    name: HTMLElement;
    state: HTMLElement;
    sideBtn: HTMLButtonElement;
    center: HTMLElement;
    pageIn: HTMLInputElement;
    pageCount: HTMLElement;
    zoomBtn: HTMLButtonElement;
    fitBtn: HTMLButtonElement;
    quick: HTMLDivElement;
    annotBtn: HTMLButtonElement;
    saveBtn: HTMLButtonElement;
    searchBtn: HTMLButtonElement;
    more: HTMLButtonElement;
    stage: HTMLElement;
    container: HTMLDivElement;
    start: HTMLElement;
    recent: HTMLElement;
    findbar: HTMLElement;
    findInput: HTMLInputElement;
    findCount: HTMLElement;
    loading: HTMLElement;
    drop: HTMLElement;
  };
  private findOpts = { caseSensitive: false, entireWord: false };

  async init() {
    loadToolSettings();
    this.buildShell();
    this.view = new DocViewer(this.el.container, this.el.container.querySelector('.pdfViewer') as HTMLDivElement);
    this.ann = new Annotations(this.view);
    this.sidebar = new Sidebar(this.view);
    this.el.stage.before(this.sidebar.el);
    this.rail = new Rail(this.el.stage, this.ann, {
      equation: () => void this.insertEquation(),
      graph: () => void this.insertGraph(),
      image: anchor => void this.imageMenu(anchor),
      edit: o => void this.editObject(this.ann.active!, o),
      done: () => this.setAnnotating(false),
      activate: t => this.useTool(t),
    });
    this.el.quick.append(...this.rail.quickButtons(['pen', 'highlighter', 'eraser']));
    this.wireViewer();
    this.wireAnnotations();
    this.wireWindow();
    const init = await api.initial();
    this.root.classList.toggle('dev', !!init.dev);
    if (init.file) await this.openPath(init.file);
    else await this.showStart();
  }

  // ================================================================== shell

  private buildShell() {
    const tb = (name: string, title: string, onClick: (e: MouseEvent) => void, cls = '') =>
      h('button', { type: 'button', class: 'tb ' + cls, title, 'aria-label': title, onclick: onClick }, icon(name, 18));

    const logo = h('div', { class: 'logo', 'aria-hidden': 'true' });
    logo.innerHTML = LOGO_SVG;
    this.el.sideBtn = tb('sidebar', 'Pages and contents', () => this.toggleSidebar(), 'doc-only');
    this.el.name = h('span', { class: 'docname' }, 'Ink PDF');
    this.el.state = h('span', { class: 'docstate' });

    this.el.pageIn = h('input', { class: 'page-in', type: 'text', inputmode: 'numeric', 'aria-label': 'Page number', value: '1' });
    this.el.pageCount = h('span', { class: 'page-count' }, '/ 0');
    this.el.pageIn.addEventListener('change', () => {
      const n = parseInt(this.el.pageIn.value, 10);
      if (Number.isFinite(n)) this.view.page = n;
      this.el.pageIn.value = String(this.view.page);
      this.el.container.focus();
    });
    this.el.pageIn.addEventListener('focus', () => this.el.pageIn.select());
    this.el.pageIn.addEventListener('keydown', e => {
      if (e.key === 'Enter') this.el.pageIn.dispatchEvent(new Event('change'));
      if (e.key === 'Escape') {
        this.el.pageIn.value = String(this.view.page);
        this.el.container.focus();
      }
    });
    this.el.zoomBtn = h('button', { type: 'button', class: 'zoom-btn', title: 'Zoom options', onclick: () => this.zoomMenu() }, h('span', {}, '100%'), icon('chevronDown', 14));
    this.el.center = h('div', { class: 'tb-center doc-only' },
      h('div', { class: 'pill' }, this.el.pageIn, this.el.pageCount),
      h('div', { class: 'tsep' }),
      tb('zoomOut', 'Zoom out (Ctrl+−)', () => this.view.zoomOut()),
      this.el.zoomBtn,
      tb('zoomIn', 'Zoom in (Ctrl++)', () => this.view.zoomIn()),
      h('div', { class: 'tsep opt' }),
      (this.el.fitBtn = tb('fitPage', 'Fit to page', () => this.toggleFit(), 'opt')),
      tb('rotateRight', 'Rotate page clockwise', () => this.view.rotate(90), 'opt'),
    );

    this.el.searchBtn = tb('search', 'Find (Ctrl+F)', () => this.openFind(), 'doc-only');
    // Pen, highlighter and eraser are one click away; they share a group with Annotate.
    this.el.quick = h('div', { class: 'quick', role: 'group', 'aria-label': 'Quick tools' });
    this.el.annotBtn = h('button', { type: 'button', class: 'annot-btn', title: 'Annotate (A)', 'aria-pressed': 'false', onclick: () => this.setAnnotating(!this.ann.annotating) }, icon('annotate', 17), h('span', {}, 'Annotate'));
    this.el.saveBtn = tb('save', 'Save (Ctrl+S)', () => void this.save(), 'doc-only');
    this.el.more = tb('more', 'More options', () => this.moreMenu());

    this.el.titlebar = h('header', { class: 'titlebar' },
      h('div', { class: 'tb-left' }, logo, this.el.sideBtn, h('div', { class: 'title' }, this.el.name, this.el.state)),
      this.el.center,
      h('div', { class: 'tb-right' }, this.el.searchBtn, h('div', { class: 'annot-group doc-only' }, this.el.quick, this.el.annotBtn), this.el.saveBtn, this.el.more, h('div', { class: 'wco' })),
    );

    // Stage: the scrolling document, find bar, start screen and overlays.
    this.el.container = h('div', { class: 'doc-scroll', tabindex: '0' }, h('div', { class: 'pdfViewer' })) as HTMLDivElement;
    this.el.findInput = h('input', { type: 'search', class: 'find-in', placeholder: 'Find in document', 'aria-label': 'Find in document', spellcheck: false });
    this.el.findCount = h('span', { class: 'find-count' });
    const caseBtn = h('button', { type: 'button', class: 'fb toggle', title: 'Match case', 'aria-pressed': 'false' }, icon('caseSensitive', 17));
    const wordBtn = h('button', { type: 'button', class: 'fb toggle', title: 'Whole words', 'aria-pressed': 'false' }, icon('wholeWord', 17));
    caseBtn.onclick = () => { this.findOpts.caseSensitive = !this.findOpts.caseSensitive; caseBtn.classList.toggle('on', this.findOpts.caseSensitive); this.runFind(); };
    wordBtn.onclick = () => { this.findOpts.entireWord = !this.findOpts.entireWord; wordBtn.classList.toggle('on', this.findOpts.entireWord); this.runFind(); };
    this.el.findbar = h('div', { class: 'findbar', role: 'search' },
      icon('search', 16), this.el.findInput, this.el.findCount,
      caseBtn, wordBtn,
      h('div', { class: 'vsep' }),
      h('button', { type: 'button', class: 'fb', title: 'Previous (Shift+Enter)', onclick: () => this.runFind(true, true) }, icon('chevronUp', 17)),
      h('button', { type: 'button', class: 'fb', title: 'Next (Enter)', onclick: () => this.runFind(true) }, icon('chevronDown', 17)),
      h('button', { type: 'button', class: 'fb', title: 'Close (Esc)', onclick: () => this.closeFind() }, icon('close', 17)),
    );
    this.el.findbar.hidden = true;
    this.el.findInput.addEventListener('input', () => this.runFind());
    this.el.findInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); this.runFind(true, e.shiftKey); }
      if (e.key === 'Escape') { e.preventDefault(); this.closeFind(); }
    });

    this.el.recent = h('div', { class: 'recent' });
    this.el.start = h('div', { class: 'start' },
      h('div', { class: 'start-card' },
        h('div', { class: 'start-hero' },
          h('div', { class: 'start-logo', innerHTML: LOGO_SVG }),
          h('h1', {}, 'Ink PDF'),
          h('p', {}, 'Read comfortably. Annotate when you need to.'),
          h('div', { class: 'start-actions' },
            h('button', { type: 'button', class: 'btn primary lg', onclick: () => void this.openDialog() }, icon('folderOpen', 18), 'Open PDF'),
          ),
          h('p', { class: 'start-hint' }, 'or drop a PDF anywhere in this window'),
        ),
        this.el.recent,
      ),
    );
    this.el.loading = h('div', { class: 'loading' }, h('div', { class: 'spinner' }), h('span', {}, 'Opening…'));
    this.el.loading.hidden = true;
    this.el.drop = h('div', { class: 'drop' }, h('div', { class: 'drop-card' }, icon('file', 28), h('span', {}, 'Drop to open')));
    this.el.drop.hidden = true;
    this.el.stage = h('main', { class: 'stage' }, this.el.container, this.el.findbar, this.el.start, this.el.loading, this.el.drop);

    const body = h('div', { class: 'body' }, this.el.stage);
    clear(this.root);
    this.root.append(this.el.titlebar, body);
    this.root.classList.add('no-doc');
  }

  // ================================================================== start screen

  private async showStart() {
    this.root.classList.add('no-doc');
    this.el.start.hidden = false;
    api.setTitle('Ink PDF');
    this.el.name.textContent = 'Ink PDF';
    const list = await api.recent();
    clear(this.el.recent);
    if (!list.length) return;
    const ul = h('div', { class: 'recent-list' });
    for (const r of list) {
      const row = h('div', { class: 'recent-row', role: 'button', tabindex: '0', title: r.path },
        h('div', { class: 'file-ico' }, icon('file', 18)),
        h('div', { class: 'rr-text' }, h('span', { class: 'rr-name' }, r.name), h('span', { class: 'rr-dir' }, r.dir)),
        h('span', { class: 'rr-when' }, ago(r.opened)),
      );
      const open = () => void this.openPath(r.path);
      row.addEventListener('click', open);
      row.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
      row.addEventListener('contextmenu', e => {
        e.preventDefault();
        showMenu({ x: e.clientX, y: e.clientY }, [
          { label: 'Open', icon: 'file', action: open },
          { label: 'Show in folder', icon: 'folderOpen', action: () => void api.showInFolder(r.path) },
          { separator: true },
          { label: 'Remove from list', icon: 'close', action: async () => { await api.removeRecent(r.path); void this.showStart(); } },
        ]);
      });
      ul.append(row);
    }
    this.el.recent.append(h('div', { class: 'recent-head' }, 'Recent'), ul);
  }

  // ================================================================== opening

  async openDialog() {
    const p = await api.openDialog();
    if (p) await this.openOrNewWindow(p);
  }

  private async openOrNewWindow(p: string) {
    if (this.doc) await api.openInNewWindow(p);
    else await this.openPath(p);
  }

  async openPath(p: string) {
    if (this.busy) return;
    this.busy = true;
    this.el.loading.hidden = false;
    this.el.start.hidden = true;
    try {
      const file = await api.readFile(p);
      const bytes: Uint8Array = file.bytes;
      if (!isPdf(bytes)) throw new Error('This file is not a PDF.');
      let password: string | undefined;
      let ink: Awaited<ReturnType<typeof readInk>> | null = null;
      for (;;) {
        try {
          ink = await readInk(bytes, password);
          // Reset before opening: open() resolves after 'pagesinit', which starts the page observer.
          this.ann.reset(ink.pages);
          await this.view.open(ink.base.slice(), password);
          break;
        } catch (err: any) {
          if (err instanceof pdfjsLib.PasswordException || err?.name === 'PasswordException') {
            this.el.loading.hidden = true;
            password = (await askPassword(file.name, password !== undefined)) ?? undefined;
            if (password === undefined) throw new Error('cancelled');
            this.el.loading.hidden = false;
            continue;
          }
          throw err;
        }
      }
      this.doc = { path: file.path, name: file.name, base: ink.base, password, hadInk: ink.found > 0 || Object.keys(ink.pages).length > 0 };
      this.setAnnotating(false);
      this.setDirty(false);
      this.root.classList.remove('no-doc');
      this.el.start.hidden = true;
      this.el.name.textContent = file.name;
      this.el.name.title = file.path;
      api.setTitle(`${file.name} – Ink PDF`);
      this.rail.enabled = true;
      const doc = this.view.doc!;
      (doc.annotationStorage as any).onSetModified = () => this.setDirty(true);
      this.el.pageCount.textContent = `/ ${doc.numPages}`;
      this.el.pageIn.value = '1';
      if (this.root.classList.contains('side-open')) this.sidebar.build();
      this.el.container.focus();
    } catch (err: any) {
      if (err?.message !== 'cancelled') {
        await showDialog({
          title: 'Can’t open this file',
          body: h('p', { class: 'msg' }, friendlyError(err)),
          actions: [{ id: 'ok', label: 'OK', primary: true }],
        });
      }
      if (!this.doc) await this.showStart();
    } finally {
      this.busy = false;
      this.el.loading.hidden = true;
    }
  }

  // ================================================================== saving

  private setDirty(d: boolean) {
    this.dirty = d;
    api.setDirty(d);
    this.el.state.textContent = d ? 'Edited' : '';
    this.el.state.classList.toggle('on', d);
    this.el.saveBtn.classList.toggle('attention', d);
  }

  /** The current document with annotations and form values, as bytes. */
  private async buildBytes(): Promise<Uint8Array> {
    const d = this.doc!;
    this.ann.finishEditing();
    const pages = this.ann.snapshot();
    const pdfDoc = this.view.doc!;
    let base = d.base;
    if ((pdfDoc.annotationStorage as any).size > 0) base = await pdfDoc.saveDocument();
    if (!pages.size && !d.hadInk && base === d.base) return base;
    const transforms = new Map<number, number[]>();
    for (const i of pages.keys()) transforms.set(i, await this.ann.baseTransform(i));
    return writeInk({ base, pages, transforms, password: d.password });
  }

  async save(): Promise<boolean> {
    if (!this.doc || this.busy) return false;
    this.busy = true;
    this.el.state.textContent = 'Saving…';
    try {
      const bytes = await this.buildBytes();
      const r = await api.save(this.doc.path, bytes);
      if (!r.ok) {
        this.el.state.textContent = this.dirty ? 'Edited' : '';
        const choice = await showDialog({
          title: 'Couldn’t save',
          body: h('p', { class: 'msg' }, `${r.error ?? 'The file could not be written.'} You can save a copy instead.`),
          actions: [{ id: 'cancel', label: 'Cancel' }, { id: 'copy', label: 'Save a copy…', primary: true }],
        });
        this.busy = false;
        return choice === 'copy' ? this.saveAs() : false;
      }
      this.setDirty(false);
      toast('Saved');
      return true;
    } catch (err) {
      this.el.state.textContent = this.dirty ? 'Edited' : '';
      await showDialog({ title: 'Couldn’t save', body: h('p', { class: 'msg' }, friendlyError(err)), actions: [{ id: 'ok', label: 'OK', primary: true }] });
      return false;
    } finally {
      this.busy = false;
    }
  }

  async saveAs(): Promise<boolean> {
    if (!this.doc) return false;
    const suggested = this.doc.path.replace(/(\.pdf)?$/i, ' (annotated).pdf');
    const target = await api.saveAsDialog(suggested);
    if (!target) return false;
    this.busy = true;
    try {
      const bytes = await this.buildBytes();
      const r = await api.write(target, bytes);
      if (!r.ok) throw new Error(r.error);
      this.doc.path = target;
      this.doc.name = target.split(/[\\/]/).pop()!;
      this.el.name.textContent = this.doc.name;
      this.el.name.title = target;
      api.setTitle(`${this.doc.name} – Ink PDF`);
      this.setDirty(false);
      toast('Saved as ' + this.doc.name);
      return true;
    } catch (err) {
      await showDialog({ title: 'Couldn’t save', body: h('p', { class: 'msg' }, friendlyError(err)), actions: [{ id: 'ok', label: 'OK', primary: true }] });
      return false;
    } finally {
      this.busy = false;
    }
  }

  async print() {
    if (!this.doc) return;
    toast('Preparing to print…', 1500);
    try {
      const bytes = await this.buildBytes();
      const r = await api.print(bytes, this.doc.name);
      if (!r.ok && r.error) toast('Printing failed: ' + r.error, 4000);
    } catch (err) {
      toast('Printing failed: ' + friendlyError(err), 4000);
    }
  }

  // ================================================================== annotation actions

  setAnnotating(on: boolean) {
    if (on && !this.doc) return;
    this.ann.setAnnotating(on);
    this.root.classList.toggle('annotating', on);
    this.el.annotBtn.classList.toggle('on', on);
    this.el.annotBtn.setAttribute('aria-pressed', String(on));
    if (!on) this.el.container.focus();
  }

  useTool(t: ToolName) {
    if (!this.doc) return;
    if (!this.ann.annotating) this.setAnnotating(true);
    this.ann.setTool(t);
  }

  async insertEquation() {
    if (!this.doc) return;
    const data = await equationDialog();
    if (!data) return;
    const { img } = await makeEquation(data);
    await this.ann.insert([img]);
  }

  async insertGraph() {
    if (!this.doc) return;
    const cfg = await graphDialog();
    if (!cfg) return;
    await this.ann.insert([await makeGraph(cfg)]);
  }

  private async imageMenu(anchor: HTMLElement) {
    const has = await api.clipboardHasImage();
    showMenu(anchor, [
      { label: 'From file…', icon: 'imageFile', action: () => void this.insertImage() },
      { label: 'Paste from clipboard', icon: 'paste', hint: 'Ctrl+V', disabled: !has, action: () => void this.pasteClipboardImage() },
    ]);
  }

  /** Inserts the picture on the system clipboard. Returns false when there is none. */
  async pasteClipboardImage() {
    const pic = await api.clipboardImage();
    if (!pic) {
      toast('There is no picture on the clipboard.');
      return false;
    }
    if (!this.ann.annotating) this.useTool('select');
    await this.insertImage(new Blob([pic.bytes as BlobPart], { type: pic.type }));
    return true;
  }

  async insertImage(blob?: Blob) {
    if (!this.doc) return;
    let f = blob;
    if (!f) {
      const picked = await api.pickImage();
      if (!picked) return;
      f = new Blob([picked.bytes], { type: picked.type });
    }
    try {
      const url = await normalizeImage(f, 2400);
      const img = await FabricImage.fromURL(url);
      const s = Math.min(1, 360 / (img.width || 1));
      img.set({ scaleX: s, scaleY: s, kind: 'image' } as any);
      await this.ann.insert([img]);
    } catch {
      toast('That image could not be read.');
    }
  }

  async editObject(layer: PageLayer, o: FabricObject) {
    if (!layer) return;
    let next: FabricObject | null = null;
    if (o.kind === 'equation' && o.eq) {
      const data = await equationDialog(o.eq);
      if (data) next = (await makeEquation(data)).img;
    } else if (o.kind === 'graph' && o.graph) {
      const cfg = await graphDialog(o.graph);
      if (cfg) next = await makeGraph(cfg);
    }
    if (next) this.ann.replace(layer, o, next);
  }

  // ================================================================== viewer wiring

  private wireViewer() {
    const bus = this.view.eventBus;
    bus.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => {
      if (document.activeElement !== this.el.pageIn) this.el.pageIn.value = String(pageNumber);
    });
    bus.on('scalechanging', ({ scale }: { scale: number }) => {
      (this.el.zoomBtn.firstChild as HTMLElement).textContent = Math.round(scale * 100) + '%';
      this.updateFitBtn();
      this.rail.positionSelbar();
    });
    bus.on('updatefindmatchescount', ({ matchesCount }: any) => this.showFindCount(matchesCount));
    bus.on('updatefindcontrolstate', ({ state, matchesCount }: any) => {
      this.showFindCount(matchesCount);
      this.el.findbar.classList.toggle('notfound', state === 1 && !!this.el.findInput.value);
    });
    this.el.container.addEventListener('scroll', () => this.rail.positionSelbar(), { passive: true });
  }

  private wireAnnotations() {
    this.ann.on('change', () => this.setDirty(true));
    this.ann.on('edit', ({ layer, obj }: { layer: PageLayer; obj: FabricObject }) => void this.editObject(layer, obj));
  }

  private toggleSidebar() {
    const open = !this.root.classList.contains('side-open');
    this.root.classList.toggle('side-open', open);
    this.el.sideBtn.classList.toggle('on', open);
    if (open) this.sidebar.build();
  }

  private toggleFit() {
    this.view.setScale(this.view.scaleValue === 'page-fit' ? 'page-width' : 'page-fit');
    this.updateFitBtn();
  }

  /** The fit button shows what it will do next: fit the whole page, or fit the width. */
  private updateFitBtn() {
    const toWidth = this.view.scaleValue === 'page-fit';
    const label = toWidth ? 'Fit to width' : 'Fit to page';
    this.el.fitBtn.title = label;
    this.el.fitBtn.setAttribute('aria-label', label);
    this.el.fitBtn.replaceChildren(icon(toWidth ? 'fitWidth' : 'fitPage', 18));
  }

  private toggleFullScreen() {
    void api.toggleFullScreen();
  }

  private zoomMenu() {
    const cur = this.view.scaleValue;
    const items: MenuItem[] = [
      { label: 'Fit to width', icon: 'fitWidth', checked: cur === 'page-width' ? true : undefined, action: () => this.view.setScale('page-width') },
      { label: 'Fit to page', icon: 'fitPage', checked: cur === 'page-fit' ? true : undefined, action: () => this.view.setScale('page-fit') },
      { separator: true },
      ...ZOOMS.map(z => ({ label: Math.round(z * 100) + '%', checked: Math.abs(this.view.scale - z) < 0.005 ? true : undefined, action: () => this.view.setScale(z) })),
      { separator: true },
      { label: 'Two-page view', icon: 'twoPage', checked: this.view.spread !== 0 ? true : undefined, action: () => { this.view.spread = this.view.spread ? 0 : 1; } },
    ];
    showMenu(this.el.zoomBtn, items);
  }

  private moreMenu() {
    const has = !!this.doc;
    const items: MenuItem[] = [
      { label: 'Open…', icon: 'folderOpen', hint: 'Ctrl+O', action: () => void this.openDialog() },
      { label: 'New window', icon: 'newWindow', hint: 'Ctrl+N', action: () => api.newWindow() },
      { separator: true },
      { label: 'Save', icon: 'save', hint: 'Ctrl+S', disabled: !has, action: () => void this.save() },
      { label: 'Save a copy…', hint: 'Ctrl+Shift+S', disabled: !has, action: () => void this.saveAs() },
      { label: 'Print…', icon: 'print', hint: 'Ctrl+P', disabled: !has, action: () => void this.print() },
      { separator: true },
      { label: 'Rotate clockwise', icon: 'rotateRight', disabled: !has, action: () => this.view.rotate(90) },
      { label: 'Rotate counterclockwise', icon: 'rotateLeft', disabled: !has, action: () => this.view.rotate(-90) },
      { label: 'Full screen', icon: 'fullscreen', hint: 'F11', action: () => this.toggleFullScreen() },
      { label: 'Show in folder', icon: 'folderOpen', disabled: !has, action: () => void api.showInFolder(this.doc!.path) },
      { separator: true },
      { label: 'Theme', icon: 'theme', action: () => this.themeMenu() },
      { label: 'Keyboard shortcuts', icon: 'keyboard', hint: 'F1', action: () => this.showShortcuts() },
      { label: 'Backups of saved files', icon: 'archive', action: () => void api.openBackups() },
      { label: 'About Ink PDF', icon: 'info', action: () => this.about() },
    ];
    showMenu(this.el.more, items);
  }

  private themeMenu() {
    const cur = localStorage.getItem('ink.theme') ?? 'system';
    const set = (t: string) => {
      localStorage.setItem('ink.theme', t);
      void api.setTheme(t);
    };
    showMenu(this.el.more, [
      { label: 'Use system setting', checked: cur === 'system' ? true : undefined, action: () => set('system') },
      { label: 'Light', checked: cur === 'light' ? true : undefined, action: () => set('light') },
      { label: 'Dark', checked: cur === 'dark' ? true : undefined, action: () => set('dark') },
    ]);
  }

  private about() {
    void showDialog({
      title: 'About Ink PDF',
      body: h('div', { class: 'stack' },
        h('p', { class: 'msg' }, 'Ink PDF 1.0 — a clean PDF reader with annotation tools that stay out of the way.'),
        h('p', { class: 'msg muted' }, 'Annotations are saved into the PDF as standard annotations, so other PDF readers show them too. Before a file is overwritten for the first time in a session, a copy is kept in the backups folder.'),
      ),
      actions: [{ id: 'ok', label: 'Close', primary: true }],
    });
  }

  private showShortcuts() {
    const groups: [string, [string, string][]][] = [
      ['Reading', [
        ['Ctrl+O', 'Open'], ['Ctrl+S', 'Save'], ['Ctrl+Shift+S', 'Save a copy'], ['Ctrl+P', 'Print'],
        ['Ctrl+F · F3', 'Find · next match'], ['Ctrl + wheel · Ctrl+= / −', 'Zoom'], ['Ctrl+0', 'Fit to width'],
        ['Page Up / Down · Home / End', 'Move through pages'], ['Ctrl+G', 'Go to page'],
      ]],
      ['Annotating', [
        ['A', 'Show or hide the tools'], ['V · L', 'Select · lasso'], ['P · H · E', 'Pen · highlighter · eraser'], ['S · T', 'Shapes · text'],
        ['Ctrl+E · Ctrl+Shift+G', 'Equation · graph'], ['Ctrl+Z · Ctrl+Y', 'Undo · redo'], ['Ctrl+C · X · V · D', 'Copy · cut · paste · duplicate'],
        ['Delete', 'Delete selection'], ['Ctrl+] · Ctrl+[', 'Bring forward · send backward'], ['Space + drag · middle button', 'Pan'],
        ['Shift while drawing shapes', 'Square, circle, 15° angles'], ['Esc', 'Back to reading'],
      ]],
    ];
    const body = h('div', { class: 'keys-wrap' }, ...groups.map(([title, rows]) => h('section', {},
      h('h3', {}, title),
      h('table', { class: 'keys' }, ...rows.map(([k, v]) => h('tr', {}, h('td', {}, ...k.split(' · ').flatMap((x, i) => (i ? [' · ', h('kbd', {}, x)] : [h('kbd', {}, x)]))), h('td', {}, v)))),
    )));
    void showDialog({ title: 'Keyboard shortcuts', body, wide: true, actions: [{ id: 'ok', label: 'Close', primary: true }] });
  }

  // ================================================================== find

  openFind() {
    if (!this.doc) return;
    this.el.findbar.hidden = false;
    const sel = window.getSelection()?.toString().trim();
    if (sel && sel.length < 80 && !sel.includes('\n')) this.el.findInput.value = sel;
    this.el.findInput.focus();
    this.el.findInput.select();
    if (this.el.findInput.value) this.runFind();
  }

  closeFind() {
    this.el.findbar.hidden = true;
    this.view.closeFind();
    this.el.container.focus();
  }

  private runFind(again = false, previous = false) {
    const q = this.el.findInput.value;
    if (!q) {
      this.view.closeFind();
      this.el.findCount.textContent = '';
      return;
    }
    this.view.find(q, { again, previous, ...this.findOpts });
  }

  private showFindCount(m: { current: number; total: number } | undefined) {
    if (!m || !this.el.findInput.value) {
      this.el.findCount.textContent = '';
      return;
    }
    this.el.findCount.textContent = m.total ? `${m.current} of ${m.total}` : 'No results';
  }

  // ================================================================== window, keyboard, drag and drop

  private wireWindow() {
    api.on('app:open-file', (p: string) => void this.openOrNewWindow(p));
    api.on('app:save-and-close', async () => {
      if (await this.save()) api.closeNow();
    });
    api.on('app:theme', (t: string) => localStorage.setItem('ink.theme', t));

    window.addEventListener('keydown', e => this.onKey(e, true));
    window.addEventListener('keyup', e => this.onKey(e, false));
    window.addEventListener('blur', () => this.ann.setSpace(false));
    window.addEventListener('paste', e => void this.onPaste(e));
    window.addEventListener('resize', () => this.rail.positionSelbar());

    // Drag and drop
    let depth = 0;
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files');
    window.addEventListener('dragenter', e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      this.el.drop.hidden = false;
    });
    window.addEventListener('dragover', e => {
      if (hasFiles(e)) e.preventDefault();
    });
    window.addEventListener('dragleave', () => {
      if (--depth <= 0) {
        depth = 0;
        this.el.drop.hidden = true;
      }
    });
    window.addEventListener('drop', async e => {
      e.preventDefault();
      depth = 0;
      this.el.drop.hidden = true;
      const files = [...(e.dataTransfer?.files ?? [])];
      const pdfs = files.filter(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
      const imgs = files.filter(f => f.type.startsWith('image/'));
      if (!pdfs.length && imgs.length && this.doc) {
        for (const f of imgs) await this.insertImage(f);
        return;
      }
      for (const [i, f] of pdfs.entries()) {
        const p = api.pathForFile(f);
        if (!p) continue;
        if (i === 0) await this.openOrNewWindow(p);
        else await api.openInNewWindow(p);
      }
    });
  }

  private async onPaste(e: ClipboardEvent) {
    if (!this.doc) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, [contenteditable]')) return;
    const file = [...(e.clipboardData?.items ?? [])].find(i => i.type.startsWith('image/'))?.getAsFile();
    if (file) {
      // A picture pastes in reading mode too: it switches to annotating.
      e.preventDefault();
      if (!this.ann.annotating) this.useTool('select');
      await this.insertImage(file);
      return;
    }
    if (!this.ann.annotating) return;
    e.preventDefault();
    if (this.ann.hasClipboard) await this.ann.paste();
    else await this.pasteClipboardImage();
  }

  private onKey(e: KeyboardEvent, down: boolean) {
    const t = e.target as HTMLElement;
    const typing = !!t.closest('input, textarea, select, [contenteditable]');
    const inDialog = !!t.closest('dialog') || !!document.querySelector('dialog[open]');
    if (inDialog) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    const run = (fn: () => void) => {
      e.preventDefault();
      e.stopPropagation();
      fn();
    };

    if (e.code === 'Space' && !typing && this.ann.annotating) {
      this.ann.setSpace(down);
      e.preventDefault();
      return;
    }
    if (!down) return;

    // Global
    if (ctrl && k === 'o') return run(() => void this.openDialog());
    if (ctrl && k === 'n') return run(() => api.newWindow());
    if (e.key === 'F1') return run(() => this.showShortcuts());
    if (e.key === 'F11') return run(() => this.toggleFullScreen());
    if (!this.doc) return;
    if (ctrl && e.shiftKey && k === 's') return run(() => void this.saveAs());
    if (ctrl && k === 's') return run(() => void this.save());
    if (ctrl && k === 'p') return run(() => void this.print());
    if (ctrl && k === 'f') return run(() => this.openFind());
    if (e.key === 'F3') return run(() => (this.el.findbar.hidden ? this.openFind() : this.runFind(true, e.shiftKey)));
    if (ctrl && (k === '=' || k === '+')) return run(() => this.view.zoomIn());
    if (ctrl && k === '-') return run(() => this.view.zoomOut());
    if (ctrl && k === '0') return run(() => this.view.setScale('page-width'));
    if (ctrl && e.shiftKey && k === 'g') return run(() => void this.insertGraph());
    if (ctrl && k === 'g') return run(() => this.el.pageIn.focus());
    if (ctrl && k === 'e') return run(() => void this.insertEquation());
    if (typing) return;

    const editingText = (this.ann.active?.canvas.getActiveObject() as any)?.isEditing;
    if (editingText) return;

    if (k === 'escape') {
      closeMenu();
      if (!this.el.findbar.hidden) return run(() => this.closeFind());
      if (this.ann.annotating) {
        if (this.ann.selection.length) return run(() => this.ann.deselectAll());
        return run(() => this.setAnnotating(false));
      }
      return;
    }

    if (ctrl && !e.shiftKey && k === 'z') return run(() => void this.ann.undo());
    if (ctrl && (k === 'y' || (e.shiftKey && k === 'z'))) return run(() => void this.ann.redo());

    if (this.ann.annotating) {
      if (ctrl && k === 'c' && this.ann.selection.length) return run(() => { this.ann.copy(); void api.clearClipboard(); });
      if (ctrl && k === 'x' && this.ann.selection.length) return run(() => { this.ann.cut(); void api.clearClipboard(); });
      if (ctrl && k === 'd') return run(() => void this.ann.duplicate());
      if (ctrl && k === 'a') return run(() => void this.ann.selectAll());
      if (ctrl && k === ']') return run(() => this.ann.reorder(e.shiftKey ? 'front' : 'forward'));
      if (ctrl && k === '[') return run(() => this.ann.reorder(e.shiftKey ? 'back' : 'backward'));
      if ((k === 'delete' || k === 'backspace') && this.ann.selection.length) return run(() => this.ann.deleteSelection());
    }
    if (ctrl || e.altKey) return;
    const tools: Record<string, ToolName> = { v: 'select', p: 'pen', h: 'highlighter', e: 'eraser', s: 'shape', t: 'text' };
    if (tools[k]) return run(() => this.useTool(tools[k]));
    if (k === 'l') return run(() => {
      toolSettings.select.lasso = true;
      saveToolSettings();
      this.useTool('select');
      this.ann.applySelectMode();
    });
    if (k === 'a') return run(() => this.setAnnotating(!this.ann.annotating));
  }
}

// ---------------------------------------------------------------- helpers

function isPdf(b: Uint8Array) {
  const head = new TextDecoder().decode(b.subarray(0, Math.min(1024, b.length)));
  return head.includes('%PDF-');
}

function friendlyError(err: unknown): string {
  const e = err as any;
  const name = e?.name ?? '';
  if (name === 'InvalidPDFException') return 'The file is damaged or is not a valid PDF.';
  if (name === 'EncryptedPDFError') return 'This PDF is protected and can’t be changed.';
  return String(e?.message ?? e ?? 'Unknown error');
}

async function askPassword(name: string, retry: boolean): Promise<string | null> {
  const input = h('input', { type: 'password', class: 'field', autofocus: true, 'aria-label': 'Password' });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') (input.closest('dialog')!.querySelector('.primary') as HTMLButtonElement).click();
  });
  const r = await showDialog({
    title: 'Password required',
    body: h('div', { class: 'stack tight' },
      h('p', { class: 'msg' }, `${name} is protected. Enter its password to open it.`),
      retry ? h('p', { class: 'error' }, 'That password is not correct.') : null,
      input,
    ),
    actions: [{ id: 'cancel', label: 'Cancel' }, { id: 'ok', label: 'Open', primary: true }],
  });
  return r === 'ok' ? input.value : null;
}

async function normalizeImage(f: Blob, maxSide: number): Promise<string> {
  const bmp = await createImageBitmap(f);
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  const png = f.type === 'image/png' || f.type === 'image/gif' || f.type === 'image/webp';
  return c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.92);
}

function ago(t: number) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 2) return 'Yesterday';
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} days ago`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export const LOGO_SVG = `<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b8eea"/><stop offset="1" stop-color="#0b4f9e"/></linearGradient></defs><rect x="2" y="2" width="44" height="44" rx="11" fill="url(#lg)"/><path d="M15 11h13l7 7v19a2 2 0 0 1-2 2H15a2 2 0 0 1-2-2V13a2 2 0 0 1 2-2z" fill="#fff"/><path d="M28 11v5a2 2 0 0 0 2 2h5" fill="#cfe3fb"/><path d="M17.5 31.5c3-4.5 5-1 7.5-3.5s3.5-5 5.5-3" fill="none" stroke="#0f6cbd" stroke-width="2.4" stroke-linecap="round"/></svg>`;
