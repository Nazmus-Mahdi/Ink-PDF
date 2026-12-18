// Renders the logo to build/icon.png (512) and build/icon.ico (16-256, PNG entries) with headless Edge.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'build');
fs.mkdirSync(out, { recursive: true });

const src = fs.readFileSync(path.join(root, 'src', 'renderer', 'app.ts'), 'utf8');
const svg = /LOGO_SVG = `([^`]+)`/.exec(src)[1];

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ deviceScaleFactor: 1 });
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256, 512];
const pngs = {};
for (const s of sizes) {
  await page.setViewportSize({ width: s, height: s });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${s}" height="${s}" `)}</body></html>`);
  pngs[s] = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: s, height: s } });
}
await browser.close();

fs.writeFileSync(path.join(out, 'icon.png'), pngs[512]);

// ICO container with PNG-compressed images
const icoSizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(icoSizes.length, 4);
const dir = Buffer.alloc(16 * icoSizes.length);
let offset = 6 + dir.length;
icoSizes.forEach((s, i) => {
  const data = pngs[s];
  const o = i * 16;
  dir.writeUInt8(s >= 256 ? 0 : s, o);
  dir.writeUInt8(s >= 256 ? 0 : s, o + 1);
  dir.writeUInt8(0, o + 2);
  dir.writeUInt8(0, o + 3);
  dir.writeUInt16LE(1, o + 4);
  dir.writeUInt16LE(32, o + 6);
  dir.writeUInt32LE(data.length, o + 8);
  dir.writeUInt32LE(offset, o + 12);
  offset += data.length;
});
fs.writeFileSync(path.join(out, 'icon.ico'), Buffer.concat([header, dir, ...icoSizes.map(s => pngs[s])]));
console.log('icons written:', fs.readdirSync(out).join(', '));
