// Function plots rendered to SVG. Expressions are parsed by mathjs (no eval).
import { FabricImage } from 'fabric';
import { compile } from 'mathjs';
import { svgToDataUrl } from './latex';

export interface GraphFn {
  expr: string;
  color: string;
  width: number;
}

export interface GraphConfig {
  fns: GraphFn[];
  points: string; // one "x, y" pair per line
  pointColor: string;
  connect: boolean;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  grid: boolean;
  axes: boolean;
  labels: boolean;
  background: 'none' | 'white';
  w: number; // size in pt
  h: number;
}

export const GRAPH_COLORS = ['#0f6cbd', '#c4314b', '#0e7a0d', '#8a3ffc', '#e8730c', '#1f1f1f'];

export function defaultGraph(): GraphConfig {
  return {
    fns: [{ expr: 'sin(x)', color: GRAPH_COLORS[0], width: 2 }],
    points: '',
    pointColor: GRAPH_COLORS[1],
    connect: false,
    xMin: -10,
    xMax: 10,
    yMin: -6,
    yMax: 6,
    grid: true,
    axes: true,
    labels: true,
    background: 'white',
    w: 320,
    h: 220,
  };
}

/** Compiles "sin(x)", "y = x^2", "f(x) = 2x + 1" into a function of x. */
export function compileFn(expr: string): (x: number) => number {
  let src = expr.trim();
  const m = /^(?:y|[a-z]\s*\(\s*x\s*\))\s*=(.*)$/i.exec(src);
  if (m) src = m[1];
  if (!src.trim()) throw new Error('Empty expression');
  const code = compile(src);
  // Check once so that unknown symbols report an error instead of plotting nothing.
  const probe = code.evaluate({ x: 0.5 });
  if (typeof probe !== 'number' && typeof probe?.re !== 'number' && typeof probe !== 'boolean') {
    throw new Error('Expression must give a number');
  }
  return (x: number) => {
    try {
      const v = code.evaluate({ x });
      return typeof v === 'number' ? v : typeof v === 'boolean' ? Number(v) : v && v.im === 0 ? v.re : NaN;
    } catch {
      return NaN;
    }
  };
}

export function parsePoints(text: string): [number, number][] {
  const out: [number, number][] = [];
  for (const line of text.split(/\r?\n/)) {
    const nums = line.split(/[\s,;\t]+/).filter(Boolean).map(Number);
    if (nums.length >= 2 && nums.every(Number.isFinite)) out.push([nums[0], nums[1]]);
  }
  return out;
}

function niceStep(range: number, target: number) {
  const raw = range / target;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p;
}

function fmt(v: number) {
  const r = Math.round(v * 1e6) / 1e6;
  return Math.abs(r) >= 1e5 || (Math.abs(r) < 1e-3 && r !== 0) ? r.toExponential(1) : String(r);
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Renders the graph to an SVG string. `scale` multiplies the pixel size for sharper images. */
export function graphSvg(cfg: GraphConfig, scale = 1): { svg: string; errors: string[] } {
  const errors: string[] = [];
  const { w, h } = cfg;
  const pad = { l: cfg.labels ? 30 : 6, r: 8, t: 8, b: cfg.labels ? 20 : 6 };
  const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
  const xMin = Math.min(cfg.xMin, cfg.xMax - 1e-9), xMax = Math.max(cfg.xMax, cfg.xMin + 1e-9);
  const yMin = Math.min(cfg.yMin, cfg.yMax - 1e-9), yMax = Math.max(cfg.yMax, cfg.yMin + 1e-9);
  const X = (x: number) => pad.l + ((x - xMin) / (xMax - xMin)) * pw;
  const Y = (y: number) => pad.t + (1 - (y - yMin) / (yMax - yMin)) * ph;
  const parts: string[] = [];
  if (cfg.background === 'white') parts.push(`<rect width="${w}" height="${h}" fill="#ffffff"/>`);
  parts.push(`<defs><clipPath id="plot"><rect x="${pad.l}" y="${pad.t}" width="${pw}" height="${ph}"/></clipPath></defs>`);

  const xs = niceStep(xMax - xMin, Math.max(3, pw / 55));
  const ys = niceStep(yMax - yMin, Math.max(3, ph / 40));
  const xTicks: number[] = [], yTicks: number[] = [];
  for (let v = Math.ceil(xMin / xs) * xs; v <= xMax + 1e-9; v += xs) xTicks.push(v);
  for (let v = Math.ceil(yMin / ys) * ys; v <= yMax + 1e-9; v += ys) yTicks.push(v);

  if (cfg.grid) {
    const g = xTicks.map(v => `M${X(v).toFixed(2)} ${pad.t}V${pad.t + ph}`).join('') + yTicks.map(v => `M${pad.l} ${Y(v).toFixed(2)}H${pad.l + pw}`).join('');
    parts.push(`<path d="${g}" stroke="#d6dbe1" stroke-width="0.6" fill="none"/>`);
  }
  parts.push(`<rect x="${pad.l}" y="${pad.t}" width="${pw}" height="${ph}" fill="none" stroke="#9aa4af" stroke-width="0.7"/>`);
  if (cfg.axes) {
    let a = '';
    if (xMin <= 0 && xMax >= 0) a += `M${X(0).toFixed(2)} ${pad.t}V${pad.t + ph}`;
    if (yMin <= 0 && yMax >= 0) a += `M${pad.l} ${Y(0).toFixed(2)}H${pad.l + pw}`;
    if (a) parts.push(`<path d="${a}" stroke="#4a5560" stroke-width="1" fill="none"/>`);
  }
  if (cfg.labels) {
    const font = `font-family="Segoe UI, sans-serif" font-size="9" fill="#4a5560"`;
    parts.push(xTicks.map(v => `<text x="${X(v).toFixed(2)}" y="${h - 6}" text-anchor="middle" ${font}>${fmt(v)}</text>`).join(''));
    parts.push(yTicks.map(v => `<text x="${pad.l - 4}" y="${(Y(v) + 3).toFixed(2)}" text-anchor="end" ${font}>${fmt(v)}</text>`).join(''));
  }

  const curves: string[] = [];
  cfg.fns.forEach((fn, i) => {
    if (!fn.expr.trim()) return;
    let f: (x: number) => number;
    try {
      f = compileFn(fn.expr);
    } catch (e: any) {
      errors.push(`f${i + 1}: ${e.message}`);
      return;
    }
    const n = Math.max(200, Math.round(pw * 3));
    const span = yMax - yMin;
    let d = '', pen = false, prevY = NaN;
    for (let k = 0; k <= n; k++) {
      const x = xMin + ((xMax - xMin) * k) / n;
      const y = f(x);
      if (!Number.isFinite(y)) {
        pen = false;
        continue;
      }
      // A jump across the whole view between two samples is an asymptote: lift the pen.
      if (pen && Math.abs(y - prevY) > span * 1.5 && Math.sign(y - (yMin + yMax) / 2) !== Math.sign(prevY - (yMin + yMax) / 2)) pen = false;
      const yc = Math.max(yMin - span, Math.min(yMax + span, y));
      d += `${pen ? 'L' : 'M'}${X(x).toFixed(2)} ${Y(yc).toFixed(2)}`;
      pen = true;
      prevY = y;
    }
    if (d) curves.push(`<path d="${d}" fill="none" stroke="${esc(fn.color)}" stroke-width="${fn.width}" stroke-linejoin="round" stroke-linecap="round"/>`);
  });

  const pts = parsePoints(cfg.points);
  if (pts.length) {
    if (cfg.connect && pts.length > 1) {
      curves.push(`<path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(2)} ${Y(p[1]).toFixed(2)}`).join('')}" fill="none" stroke="${esc(cfg.pointColor)}" stroke-width="1.5"/>`);
    }
    curves.push(pts.map(p => `<circle cx="${X(p[0]).toFixed(2)}" cy="${Y(p[1]).toFixed(2)}" r="2.6" fill="${esc(cfg.pointColor)}"/>`).join(''));
  }
  parts.push(`<g clip-path="url(#plot)">${curves.join('')}</g>`);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}">${parts.join('')}</svg>`;
  return { svg, errors };
}

const OVERSAMPLE = 3;

export async function makeGraph(cfg: GraphConfig): Promise<FabricImage> {
  const { svg } = graphSvg(cfg, OVERSAMPLE);
  const img = await FabricImage.fromURL(svgToDataUrl(svg));
  img.set({ scaleX: 1 / OVERSAMPLE, scaleY: 1 / OVERSAMPLE, kind: 'graph', graph: structuredClone(cfg) } as any);
  return img;
}
