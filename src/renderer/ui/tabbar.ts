// The tab strip under the title bar: one tab per open document. It shows only while two or more
// documents are open, so a single PDF keeps the clean reading layout.
import { clear, h, icon } from './dom';
import { showMenu } from './overlay';

export interface TabItem {
  id: number;
  name: string;
  /** Full path, shown as the tooltip. Empty for untitled documents. */
  path: string;
  dirty: boolean;
}

export interface TabBarActions {
  select(id: number): void;
  close(id: number): void;
  closeOthers(id: number): void;
  showInFolder(id: number): void;
  open(): void;
}

export class TabBar {
  readonly el: HTMLElement;
  private list: HTMLElement;

  constructor(private actions: TabBarActions) {
    this.list = h('div', { class: 'tab-list', role: 'tablist', 'aria-label': 'Open documents' });
    const add = h('button', { type: 'button', class: 'tab-new', title: 'Open a PDF in a new tab (Ctrl+O)', 'aria-label': 'Open a PDF in a new tab', onclick: () => actions.open() }, icon('plus', 16));
    this.el = h('div', { class: 'tabbar' }, this.list, add);
    // The wheel scrolls a long row of tabs sideways.
    this.list.addEventListener('wheel', e => {
      if (!e.deltaY || this.list.scrollWidth <= this.list.clientWidth) return;
      e.preventDefault();
      this.list.scrollLeft += e.deltaY;
    }, { passive: false });
    this.el.hidden = true;
  }

  render(items: TabItem[], active: number) {
    this.el.hidden = items.length < 2;
    clear(this.list);
    for (const it of items) {
      const on = it.id === active;
      const tab = h('div', {
        class: 'tab' + (on ? ' on' : '') + (it.dirty ? ' dirty' : ''),
        role: 'tab',
        tabindex: on ? '0' : '-1',
        'aria-selected': String(on),
        'data-tab': String(it.id),
        title: it.path || it.name,
      },
        h('span', { class: 'tab-name' }, it.name),
        h('span', { class: 'tab-dot', 'aria-label': it.dirty ? 'Edited' : '' }),
        h('button', {
          type: 'button',
          class: 'tab-x',
          title: 'Close tab (Ctrl+W)',
          'aria-label': `Close ${it.name}`,
          onclick: (e: MouseEvent) => {
            e.stopPropagation();
            this.actions.close(it.id);
          },
        }, icon('close', 14)),
      );
      tab.addEventListener('pointerdown', e => {
        if (e.button === 0 && !(e.target as HTMLElement).closest('.tab-x')) this.actions.select(it.id);
      });
      // Middle click closes, like in a browser.
      tab.addEventListener('auxclick', e => {
        if (e.button !== 1) return;
        e.preventDefault();
        this.actions.close(it.id);
      });
      tab.addEventListener('mousedown', e => {
        if (e.button === 1) e.preventDefault(); // no autoscroll
      });
      tab.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.actions.select(it.id);
        }
      });
      tab.addEventListener('contextmenu', e => {
        e.preventDefault();
        showMenu({ x: e.clientX, y: e.clientY }, [
          { label: 'Close tab', icon: 'close', hint: 'Ctrl+W', action: () => this.actions.close(it.id) },
          { label: 'Close other tabs', disabled: items.length < 2, action: () => this.actions.closeOthers(it.id) },
          { separator: true },
          { label: 'Show in folder', icon: 'folderOpen', disabled: !it.path, action: () => this.actions.showInFolder(it.id) },
        ]);
      });
      this.list.append(tab);
    }
    if (!this.el.hidden) this.list.querySelector('.tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}
