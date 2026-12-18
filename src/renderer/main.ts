// Renderer entry.
import './pdf/pdfjs';
import './canvas/props';
import './styles.css';
import { App } from './app';

const app = new App();
(window as any).__app = app;
app.init().catch(err => {
  const pre = document.createElement('pre');
  pre.className = 'fatal';
  pre.textContent = 'Ink PDF failed to start:\n' + (err?.stack ?? err);
  document.body.append(pre);
});
