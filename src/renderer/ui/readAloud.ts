// Read aloud with the voices built into Windows (Chromium's speechSynthesis uses them; nothing
// is installed). Reads the selected text, or the document from the current page to the end,
// a sentence or two at a time, and keeps the page being read in view.
import type { DocViewer } from '../pdf/viewer';
import { h, icon } from './dom';
import { toast } from './overlay';

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
/** Long utterances can stop early in some speech engines, so text is spoken in short parts. */
const CHUNK = 220;

/** Splits text into parts of about `max` characters, at sentence ends where possible. */
export function chunkText(text: string, max = CHUNK): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!?;:])\s+/);
  const out: string[] = [];
  let cur = '';
  const push = (s: string) => {
    if (cur && cur.length + 1 + s.length > max) {
      out.push(cur);
      cur = s;
    } else cur = cur ? cur + ' ' + s : s;
  };
  for (const s of sentences) {
    if (s.length <= max) {
      push(s);
      continue;
    }
    // A very long sentence: break at commas, then at spaces.
    for (const piece of s.split(/(?<=,)\s+/)) {
      if (piece.length <= max) push(piece);
      else for (const w of piece.match(new RegExp(`.{1,${max}}(\\s|$)`, 'g')) ?? [piece]) push(w.trim());
    }
  }
  if (cur) out.push(cur);
  return out;
}

export class ReadAloud {
  readonly el: HTMLDivElement;
  private playBtn: HTMLButtonElement;
  private voiceSel: HTMLSelectElement;
  private rateSel: HTMLSelectElement;
  private status: HTMLSpanElement;
  private run = 0;
  private paused = false;
  /** Set when the voice or speed changes mid-sentence: the current part is spoken again. */
  private restart = false;

  constructor(stage: HTMLElement, private view: DocViewer) {
    this.playBtn = h('button', { type: 'button', class: 'fb', title: 'Pause', 'aria-label': 'Pause', onclick: () => this.togglePause() }, icon('pause', 16));
    this.voiceSel = h('select', { class: 'field small', 'aria-label': 'Voice', onchange: () => this.changed('ink.voice', this.voiceSel.value) });
    this.rateSel = h('select', { class: 'field small', 'aria-label': 'Speed', onchange: () => this.changed('ink.rate', this.rateSel.value) },
      ...RATES.map(r => h('option', { value: String(r), selected: r === this.rate }, `${r}×`)));
    this.status = h('span', { class: 'read-status' });
    this.el = h('div', { class: 'readbar', role: 'toolbar', 'aria-label': 'Read aloud' },
      icon('readAloud', 16), this.playBtn,
      h('button', { type: 'button', class: 'fb', title: 'Stop (Esc)', 'aria-label': 'Stop', onclick: () => this.stop() }, icon('stop', 16)),
      this.voiceSel, this.rateSel, this.status);
    this.el.hidden = true;
    stage.append(this.el);
    this.synth?.addEventListener?.('voiceschanged', () => this.fillVoices());
  }

  private get synth(): SpeechSynthesis | undefined {
    return (window as any).speechSynthesis;
  }

  get active() {
    return !this.el.hidden;
  }

  private get rate() {
    const r = Number(localStorage.getItem('ink.rate'));
    return RATES.includes(r) ? r : 1;
  }

  private voices(): SpeechSynthesisVoice[] {
    return this.synth?.getVoices() ?? [];
  }

  /** The remembered voice, else the system default, else one for the app's language. */
  private voice(): SpeechSynthesisVoice | null {
    const all = this.voices();
    const name = localStorage.getItem('ink.voice');
    return all.find(v => v.name === name) ?? all.find(v => v.default) ?? all.find(v => v.lang?.startsWith(navigator.language.slice(0, 2))) ?? all[0] ?? null;
  }

  private fillVoices() {
    const cur = this.voice();
    this.voiceSel.replaceChildren(...this.voices().map(v => h('option', { value: v.name, selected: v === cur }, v.name.replace(/^Microsoft /, '').replace(/ - .*$/, ''))));
  }

  private changed(key: string, value: string) {
    localStorage.setItem(key, value);
    // Apply now: speak the current part again with the new voice or speed.
    if (this.active && !this.paused && this.synth?.speaking) {
      this.restart = true;
      this.synth.cancel();
    }
  }

  /** Starts reading: the given text (a selection), or from `page` (1-based) to the end. */
  async start(opts: { text?: string; page?: number }) {
    const synth = this.synth;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
      toast('Read aloud is not available here.');
      return;
    }
    this.stop();
    // Voices can arrive a moment after start-up.
    for (let t = 0; !this.voices().length && t < 20; t++) await new Promise(r => setTimeout(r, 100));
    if (!this.voices().length) {
      toast('No voices are installed for reading aloud.', 4000);
      return;
    }
    this.fillVoices();
    const run = ++this.run;
    this.el.hidden = false;
    this.setPaused(false);
    try {
      if (opts.text) {
        this.status.textContent = 'Selection';
        await this.speakAll(chunkText(opts.text), run);
      } else {
        const doc = this.view.doc;
        for (let p = opts.page ?? this.view.page; doc && p <= doc.numPages && run === this.run; p++) {
          this.status.textContent = `Page ${p} of ${doc.numPages}`;
          if (this.view.page !== p) this.view.page = p;
          const tc = await (await doc.getPage(p)).getTextContent();
          const text = tc.items.map((it: any) => ('str' in it ? it.str + (it.hasEOL ? ' ' : '') : '')).join('');
          await this.speakAll(chunkText(text), run);
        }
      }
    } finally {
      if (run === this.run) this.stop();
    }
  }

  private async speakAll(parts: string[], run: number) {
    for (const part of parts) {
      for (;;) {
        if (run !== this.run) return;
        this.restart = false;
        await this.speak(part);
        if (!this.restart) break;
      }
    }
  }

  private speak(text: string): Promise<void> {
    return new Promise(resolve => {
      const u = new SpeechSynthesisUtterance(text);
      const v = this.voice();
      if (v) {
        u.voice = v;
        u.lang = v.lang;
      }
      u.rate = this.rate;
      u.onend = () => resolve();
      u.onerror = () => resolve();
      this.synth!.speak(u);
    });
  }

  togglePause() {
    if (!this.active) return;
    if (this.paused) this.synth?.resume();
    else this.synth?.pause();
    this.setPaused(!this.paused);
  }

  private setPaused(p: boolean) {
    this.paused = p;
    const label = p ? 'Resume' : 'Pause';
    this.playBtn.title = label;
    this.playBtn.setAttribute('aria-label', label);
    this.playBtn.replaceChildren(icon(p ? 'play' : 'pause', 16));
  }

  stop() {
    this.run++;
    if (this.active) {
      this.synth?.cancel();
      if (this.paused) this.synth?.resume();
    }
    this.paused = false;
    this.el.hidden = true;
  }
}
