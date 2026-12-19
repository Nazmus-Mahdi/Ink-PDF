import { toolSettings } from './canvas/settings';
// Renderer entry.
import './pdf/pdfjs';
import './canvas/props';
import './styles.css';
import { App } from './app';
import { chunkText } from './ui/readAloud';

const app = new App();
(window as any).__app = app;
(window as any).__inkSettings = toolSettings; // used by tools/e2e.mjs
(window as any).__inkTest = { chunkText }; // used by tools/e2e.mjs
app.init().catch(err => {
  const pre = document.createElement('pre');
  pre.className = 'fatal';
  pre.textContent = 'Ink PDF failed to start:\n' + (err?.stack ?? err);
  document.body.append(pre);
});
