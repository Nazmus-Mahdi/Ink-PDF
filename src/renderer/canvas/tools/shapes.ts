// Line, arrow, rectangle, ellipse and triangle. Shift keeps proportions or 15° angles.
import { Ellipse, Path, Rect, Triangle, type FabricObject } from 'fabric';
import type { Surface as Board } from '../surface';
import { toolSettings, type ShapeKind } from '../settings';
import type { Tool } from '../tool';

type P = { x: number; y: number };

export class ShapeTool implements Tool {
  readonly name = 'shape' as const;
  fabricInput = false;
  cursor = 'crosshair';
  private start: P | null = null;
  private end: P | null = null;
  private shift = false;

  constructor(private board: Board) {}

  activate() {}
  deactivate(b: Board) {
    this.start = null;
    b.clearTop();
  }

  down(e: PointerEvent, p: P) {
    this.start = { x: p.x, y: p.y };
    this.end = { x: p.x, y: p.y };
    this.shift = e.shiftKey;
  }

  move(e: PointerEvent, pts: P[]) {
    if (!this.start) return;
    this.shift = e.shiftKey;
    this.end = constrain(toolSettings.shape.kind, this.start, pts[pts.length - 1], this.shift);
    const ctx = this.board.topContext();
    drawPreview(ctx, toolSettings.shape.kind, this.start, this.end, this.board.zoom);
    ctx.restore();
  }

  up() {
    const { start, end } = this;
    this.start = null;
    this.board.clearTop();
    if (!start || !end) return;
    if (Math.hypot(end.x - start.x, end.y - start.y) * this.board.zoom < 4) return;
    const obj = makeShape(toolSettings.shape.kind, start, end);
    this.board.canvas.add(obj);
    this.board.commit();
  }
}

function constrain(kind: ShapeKind, a: P, b: P, shift: boolean): P {
  if (!shift) return { x: b.x, y: b.y };
  const dx = b.x - a.x, dy = b.y - a.y;
  if (kind === 'line' || kind === 'arrow') {
    const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
    const len = Math.hypot(dx, dy);
    return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
  }
  const s = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: a.x + Math.sign(dx || 1) * s, y: a.y + Math.sign(dy || 1) * s };
}

function arrowPath(a: P, b: P, width: number): string {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const head = Math.max(9, width * 4.5);
  const spread = Math.PI / 7;
  const h1 = { x: b.x - head * Math.cos(ang - spread), y: b.y - head * Math.sin(ang - spread) };
  const h2 = { x: b.x - head * Math.cos(ang + spread), y: b.y - head * Math.sin(ang + spread) };
  return `M ${a.x} ${a.y} L ${b.x} ${b.y} M ${h1.x} ${h1.y} L ${b.x} ${b.y} L ${h2.x} ${h2.y}`;
}

export function makeShape(kind: ShapeKind, a: P, b: P): FabricObject {
  const s = toolSettings.shape;
  const common = {
    stroke: s.color,
    strokeWidth: s.size,
    fill: s.fill ? s.color + '33' : '',
    strokeUniform: true,
    strokeLineCap: 'round' as const,
    strokeLineJoin: 'round' as const,
    kind: 'shape' as const,
  };
  const left = Math.min(a.x, b.x), top = Math.min(a.y, b.y);
  const width = Math.abs(b.x - a.x), height = Math.abs(b.y - a.y);
  const box = { left, top, originX: 'left' as const, originY: 'top' as const };
  switch (kind) {
    case 'rect':
      return new Rect({ ...common, ...box, width, height });
    case 'ellipse':
      return new Ellipse({ ...common, ...box, rx: width / 2, ry: height / 2 });
    case 'triangle':
      return new Triangle({ ...common, ...box, width, height });
    case 'line':
      return new Path(`M ${a.x} ${a.y} L ${b.x} ${b.y}`, { ...common, fill: '' });
    case 'arrow':
      return new Path(arrowPath(a, b, s.size), { ...common, fill: '' });
  }
}

function drawPreview(ctx: CanvasRenderingContext2D, kind: ShapeKind, a: P, b: P, zoom: number) {
  const s = toolSettings.shape;
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fillStyle = s.color + '33';
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
  ctx.beginPath();
  if (kind === 'rect') ctx.rect(x, y, w, h);
  else if (kind === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (kind === 'triangle') {
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  } else if (kind === 'line') {
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  } else {
    const p = new Path2D(arrowPath(a, b, s.size));
    ctx.stroke(p);
    return;
  }
  if (s.fill && kind !== 'line') ctx.fill();
  ctx.stroke();
  void zoom;
}
