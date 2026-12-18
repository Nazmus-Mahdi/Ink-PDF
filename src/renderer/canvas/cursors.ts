// Tool cursors: the tool's icon with a white halo, tinted with the current colour.
// The hotspot sits on the drawing tip. Icon paths are Lucide's pen and highlighter (24 px grid),
// drawn in a 28 px box (2 px margin), so a grid point (x, y) is cursor pixel (x + 2, y + 2).

function cursor(body: string, hx: number, hy: number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="-2 -2 28 28" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hx} ${hy}, crosshair`;
}

function layered(paths: string[], tint: string) {
  const d = paths.map(p => `<path d="${p}"/>`).join('');
  return `<g stroke="#fff" stroke-width="4">${d}</g>${tint}<g stroke="#1b1b1f" stroke-width="1.6">${d}</g>`;
}

const PEN = ['M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z'];
const HIGHLIGHTER = ['m9 11-6 6v3h9l3-3', 'm22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4'];

const cache = new Map<string, string>();

export function penCursor(color: string) {
  const key = 'p' + color;
  if (!cache.has(key)) {
    const tint = `<path d="M3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" fill="${color}"/>`;
    cache.set(key, cursor(layered(PEN, tint), 4, 24));
  }
  return cache.get(key)!;
}

export function highlighterCursor(color: string) {
  const key = 'h' + color;
  if (!cache.has(key)) {
    const tint = `<path d="m9 11-6 6v3h9l3-3z" fill="${color}"/>`;
    cache.set(key, cursor(layered(HIGHLIGHTER, tint), 5, 22));
  }
  return cache.get(key)!;
}
