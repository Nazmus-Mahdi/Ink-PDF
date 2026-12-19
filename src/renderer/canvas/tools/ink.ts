// Pen and highlighter. Strokes are pressure-sensitive outlines from perfect-freehand,
// stored as filled Fabric paths. The input points are kept on the object (`ink`)
// so the eraser can split a stroke later.
import { highlighterCursor, penCursor } from '../cursors';
import { Path, Point, util, type FabricObject } from 'fabric';
import { getStroke } from 'perfect-freehand';
import type { Surface as Board } from '../surface';
import { isDark } from '../surface';
import type { InkData } from '../props';
import { toolSettings } from '../settings';
import type { Tool } from '../tool';
import { rulerHook } from '../rulerState';

export function strokeOptions(d: Pick<InkData, 'size' | 'thinning' | 'simulate'>, last = true) {
  return {
    size: d.size,
    thinning: d.thinning,
    smoothing: 0.55,
    streamline: d.thinning ? 0.45 : 0.6,
    simulatePressure: d.simulate,
    last,
    start: { cap: true },
    end: { cap: true },
  };
}

/** Closed SVG path through the outline points, smoothed with quadratic curves. */
export function outlineToSvg(pts: number[][]): string {
  const n = pts.length;
  if (n < 3) return '';
  const f = (v: number) => (Math.round(v * 100) / 100).toString();
  let d = `M ${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    d += ` Q ${f(a[0])} ${f(a[1])} ${f((a[0] + b[0]) / 2)} ${f((a[1] + b[1]) / 2)}`;
  }
  return d + ' Z';
}

export interface InkStyle {
  kind: 'ink' | 'highlight';
  color: string;
  opacity: number;
  composite: GlobalCompositeOperation;
}

/** Builds a stroke object from points in scene coordinates. */
export function makeInkPath(pts: number[][], data: Omit<InkData, 'pts'>, style: InkStyle): Path | null {
  const d = outlineToSvg(getStroke(pts, strokeOptions(data)));
  if (!d) return null;
  const flat: number[] = [];
  for (const p of pts) flat.push(round(p[0]), round(p[1]), round(p[2] ?? 0.5, 100));
  return new Path(d, {
    fill: style.color,
    stroke: null,
    strokeWidth: 0,
    opacity: style.opacity,
    globalCompositeOperation: style.composite,
    kind: style.kind,
    ink: { ...data, pts: flat },
  } as any);
}

/** The stroke's input points mapped to scene coordinates, with the current size. */
export function inkScenePoints(o: FabricObject): { pts: number[][]; size: number } | null {
  const ink = o.ink;
  if (!ink) return null;
  const m = o.calcTransformMatrix();
  const off = (o as Path).pathOffset;
  const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
  const pts: number[][] = [];
  for (let i = 0; i < ink.pts.length; i += 3) {
    const p = util.transformPoint(new Point(ink.pts[i] - off.x, ink.pts[i + 1] - off.y), m);
    pts.push([p.x, p.y, ink.pts[i + 2]]);
  }
  return { pts, size: ink.size * scale };
}

export function styleOf(o: FabricObject): InkStyle {
  return {
    kind: o.kind === 'highlight' ? 'highlight' : 'ink',
    color: o.fill as string,
    opacity: o.opacity ?? 1,
    composite: (o.globalCompositeOperation ?? 'source-over') as GlobalCompositeOperation,
  };
}

function round(v: number, k = 100) {
  return Math.round(v * k) / k;
}

export class InkTool implements Tool {
  fabricInput = false;
  get cursor() {
    return this.name === 'pen' ? penCursor(toolSettings.pen.color) : highlighterCursor(toolSettings.highlighter.color);
  }
  private pts: number[][] = [];
  private simulate = true;
  private active = false;
  /** Set when the stroke started next to the ruler: its edge in scene units. */
  private ruled: { ax: number; ay: number; dx: number; dy: number } | null = null;

  constructor(readonly name: 'pen' | 'highlighter', private board: Board) {}

  activate() {}
  deactivate(b: Board) {
    this.active = false;
    b.clearTop();
  }

  private data() {
    const hl = this.name === 'highlighter';
    const s = hl ? toolSettings.highlighter : toolSettings.pen;
    return { size: s.size, thinning: hl ? 0 : 0.55, simulate: hl ? false : this.simulate };
  }

  private style(): InkStyle {
    if (this.name === 'highlighter') {
      const paper = this.board.note?.paper ?? '#ffffff';
      return {
        kind: 'highlight',
        color: toolSettings.highlighter.color,
        opacity: toolSettings.highlighter.opacity,
        composite: isDark(paper) ? 'source-over' : 'multiply',
      };
    }
    return { kind: 'ink', color: toolSettings.pen.color, opacity: 1, composite: 'source-over' };
  }

  /** Moves a point onto the ruler's edge when the stroke follows the ruler. */
  private onRuler(p: { x: number; y: number; pressure: number }): number[] {
    const r = this.ruled;
    if (!r) return [p.x, p.y, p.pressure];
    const t = ((p.x - r.ax) * r.dx + (p.y - r.ay) * r.dy) / (r.dx * r.dx + r.dy * r.dy);
    return [r.ax + t * r.dx, r.ay + t * r.dy, p.pressure];
  }

  down(e: PointerEvent, p: { x: number; y: number; pressure: number }) {
    this.simulate = e.pointerType !== 'pen';
    const edge = rulerHook.near?.(e.clientX, e.clientY);
    this.ruled = null;
    if (edge && this.board.clientToScene) {
      const a = this.board.clientToScene(edge.a.x, edge.a.y), b = this.board.clientToScene(edge.b.x, edge.b.y);
      this.ruled = { ax: a.x, ay: a.y, dx: b.x - a.x, dy: b.y - a.y };
    }
    this.pts = [this.onRuler(p)];
    this.active = true;
    this.draw();
  }

  move(_e: PointerEvent, pts: { x: number; y: number; pressure: number }[]) {
    if (!this.active) return;
    for (const p of pts) this.pts.push(this.onRuler(p));
    this.draw();
  }

  up() {
    if (!this.active) return;
    this.active = false;
    const path = makeInkPath(this.pts, this.data(), this.style());
    this.board.clearTop();
    if (path) {
      this.board.canvas.add(path);
      this.board.commit();
    }
    this.pts = [];
  }

  private draw() {
    const ctx = this.board.topContext();
    const st = this.style();
    const d = outlineToSvg(getStroke(this.pts, strokeOptions(this.data(), false)));
    if (d) {
      ctx.globalAlpha = st.opacity;
      ctx.fillStyle = st.color;
      ctx.fill(new Path2D(d));
    }
    ctx.restore();
  }
}
