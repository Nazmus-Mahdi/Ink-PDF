// Left sidebar: page thumbnails and the document outline (bookmarks).
import type { DocViewer } from '../pdf/viewer';
import { clear, h, icon } from './dom';

const THUMB_W = 132;

export class Sidebar {
  readonly el: HTMLElement;
  private tabs: HTMLDivElement;
  private body: HTMLDivElement;
  private mode: 'pages' | 'outline' = 'pages';
  private thumbs: HTMLButtonElement[] = [];
  private io: IntersectionObserver | null = null;
  private rendered = new Set<number>();
  private gen = 0;
  /** Right-click on a page thumbnail (page index, pointer position). */
  onPageMenu: ((i: number, x: number, y: number) => void) | null = null;

  constructor(private view: DocViewer) {
    this.el = h('aside', { class: 'sidebar', 'aria-label': 'Pages and outline' });
    this.tabs = h('div', { class: 'side-tabs', role: 'tablist' });
    this.body = h('div', { class: 'side-body' });
    this.el.append(this.tabs, this.body);
    this.renderTabs();
    view.eventBus.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => this.markCurrent(pageNumber));
    view.eventBus.on('rotationchanging', () => {
      if (this.mode === 'pages') this.build();
    });
  }

  private renderTabs() {
    clear(this.tabs);
    const tab = (id: 'pages' | 'outline', label: string) =>
      h('button', {
        type: 'button',
        role: 'tab',
        class: 'side-tab' + (this.mode === id ? ' on' : ''),
        'aria-selected': String(this.mode === id),
        onclick: () => {
          this.mode = id;
          this.renderTabs();
          this.build();
        },
      }, label);
    this.tabs.append(tab('pages', 'Pages'), tab('outline', 'Contents'));
  }

  /** Rebuilds for the current document (call after opening). */
  build() {
    this.gen++;
    this.io?.disconnect();
    this.rendered.clear();
    this.thumbs = [];
    clear(this.body);
    if (!this.view.doc) return;
    if (this.mode === 'pages') this.buildPages();
    else void this.buildOutline();
  }

  private buildPages() {
    const list = h('div', { class: 'thumbs' });
    this.io = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const i = Number((e.target as HTMLElement).dataset.i);
        if (!this.rendered.has(i)) {
          this.rendered.add(i);
          void this.renderThumb(i, this.gen);
        }
      }
    }, { root: this.body, rootMargin: '400px 0px' });
    for (let i = 0; i < this.view.pageCount; i++) {
      const vp = this.view.pageView(i)?.viewport;
      const ratio = vp ? vp.height / vp.width : 1.294;
      const frame = h('div', { class: 'thumb-frame', style: { width: THUMB_W + 'px', height: Math.round(THUMB_W * ratio) + 'px' } });
      const b = h('button', {
        type: 'button',
        class: 'thumb',
        'data-i': String(i),
        'aria-label': `Page ${i + 1}`,
        onclick: () => {
          this.view.page = i + 1;
        },
      }, frame, h('span', { class: 'thumb-n' }, String(i + 1)));
      b.addEventListener('contextmenu', e => {
        e.preventDefault();
        this.onPageMenu?.(i, e.clientX, e.clientY);
      });
      this.thumbs.push(b);
      list.append(b);
      this.io.observe(b);
    }
    this.body.append(list);
    this.markCurrent(this.view.page);
  }

  private async renderThumb(i: number, gen: number) {
    const doc = this.view.doc;
    if (!doc) return;
    const page = await doc.getPage(i + 1);
    if (gen !== this.gen) return;
    const rotation = (page.rotate + this.view.viewer.pagesRotation) % 360;
    const base = page.getViewport({ scale: 1, rotation });
    const dpr = window.devicePixelRatio || 1;
    const vp = page.getViewport({ scale: (THUMB_W / base.width) * dpr, rotation });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    try {
      await page.render({ canvas, viewport: vp } as any).promise;
    } catch {
      return;
    }
    if (gen !== this.gen) return;
    const frame = this.thumbs[i]?.querySelector('.thumb-frame') as HTMLElement | null;
    if (!frame) return;
    frame.style.height = Math.round(THUMB_W * (vp.height / vp.width)) + 'px';
    clear(frame);
    frame.append(canvas);
  }

  private markCurrent(n: number) {
    for (const t of this.body.querySelectorAll('.thumb.on')) t.classList.remove('on');
    const t = this.thumbs[n - 1];
    if (!t) return;
    t.classList.add('on');
    if (this.el.offsetParent) {
      const br = this.body.getBoundingClientRect(), tr = t.getBoundingClientRect();
      if (tr.top < br.top || tr.bottom > br.bottom) t.scrollIntoView({ block: 'nearest' });
    }
  }

  private async buildOutline() {
    const doc = this.view.doc!;
    const gen = this.gen;
    const outline = await doc.getOutline();
    if (gen !== this.gen) return;
    if (!outline?.length) {
      this.body.append(h('div', { class: 'side-empty' }, icon('outline', 22), h('p', {}, 'This document has no outline.')));
      return;
    }
    const render = (items: any[], depth: number): HTMLElement => {
      const ul = h('ul', { class: 'tree', role: depth ? 'group' : 'tree' });
      for (const it of items) {
        const kids = it.items?.length ? render(it.items, depth + 1) : null;
        const toggle = kids
          ? h('button', { type: 'button', class: 'twisty', 'aria-label': 'Expand', onclick: (e: Event) => { e.stopPropagation(); li.classList.toggle('open'); } }, icon('next', 14))
          : h('span', { class: 'twisty-sp' });
        const label = h('button', {
          type: 'button',
          class: 'tree-item' + (it.bold ? ' bold' : '') + (it.italic ? ' italic' : ''),
          style: { paddingLeft: 4 + depth * 14 + 'px' },
          title: it.title,
          onclick: () => {
            if (it.dest) void this.view.linkService.goToDestination(it.dest);
            else if (it.url) window.open(it.url, '_blank');
          },
        }, toggle, h('span', { class: 'tree-t' }, it.title));
        const li = h('li', { role: 'treeitem', class: depth === 0 && items.length < 12 ? 'open' : '' }, label, kids);
        ul.append(li);
      }
      return ul;
    };
    this.body.append(render(outline, 0));
  }
}
