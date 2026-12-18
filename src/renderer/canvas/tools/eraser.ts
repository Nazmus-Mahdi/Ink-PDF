// Eraser. "Partial" cuts strokes where the eraser passes; "Stroke" removes whole strokes.
// Shapes, text, equations, graphs and images are removed whole in both modes.
import { Point, type FabricObject } from 'fabric';
import type { Surface as Board } from '../surface';
import { toolSettings } from '../settings';
import type { Tool } from '../tool';
import { inkScenePoints, makeInkPath, styleOf } from './ink';

type P = { x: number; y: number };

export class EraserTool implements Tool {
  readonly name = 'eraser' as const;
  fabricInput = false;
  cursor = 'none';
  private prev: P | null = null;
  private changed = false;

  constructor(private board: Board) {}

  activate() {}
  deactivate(b: Board) {
    b.clearTop();
  }

  private get radius() {
    return toolSettings.eraser.size / 2 / this.board.zoom;
  }

  down(_e: PointerEvent, p: P) {
    this.prev = p;
    this.changed = false;
    this.erase(p, p);
    this.cursorAt(p);
  }

  move(_e: PointerEvent, pts: P[]) {
    for (const p of pts) {
      if (this.prev) this.erase(this.prev, p);
      this.prev = p;
    }
    this.cursorAt(pts[pts.length - 1]);
  }

  up() {
    this.prev = null;
    if (this.changed) this.board.commit();
  }

  hover(p: P) {
    this.cursorAt(p);
  }
  leave() {
    this.board.clearTop();
  }

  private cursorAt(p: P) {
    const ctx = this.board.topContext();
    ctx.beginPath();
    ctx.arc(p.x, p.y, this.radius, 0, Math.PI * 2);
    ctx.lineWidth = 1 / this.board.zoom;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private erase(a: P, b: P) {
    const c = this.board.canvas;
    const r = this.radius;
    const box = { l: Math.min(a.x, b.x) - r, t: Math.min(a.y, b.y) - r, r: Math.max(a.x, b.x) + r, b: Math.max(a.y, b.y) + r };
    const partial = toolSettings.eraser.mode === 'partial';
    for (const o of [...c.getObjects()]) {
      if (o.locked) continue;
      const br = o.getBoundingRect();
      if (br.left > box.r || br.left + br.width < box.l || br.top > box.b || br.top + br.height < box.t) continue;
      if (o.ink) this.eraseInk(o, a, b, r, partial);
      else if (o.containsPoint(new Point(b.x, b.y)) || o.containsPoint(new Point(a.x, a.y))) {
        c.remove(o);
        this.changed = true;
      }
    }
  }

  private eraseInk(o: FabricObject, a: P, b: P, r: number, partial: boolean) {
    const s = inkScenePoints(o)!;
    const tol = r + s.size * 0.35;
    const hit = s.pts.map(p => distToSegment(p[0], p[1], a, b) <= tol);
    if (!hit.some(Boolean)) return;
    const c = this.board.canvas;
    c.remove(o);
    this.changed = true;
    if (!partial) return;
    const ink = o.ink!;
    const style = styleOf(o);
    let run: number[][] = [];
    const pieces: number[][][] = [];
    s.pts.forEach((p, i) => {
      if (hit[i]) {
        if (run.length >= 2) pieces.push(run);
        run = [];
      } else run.push(p);
    });
    if (run.length >= 2) pieces.push(run);
    for (const piece of pieces) {
      const path = makeInkPath(piece, { size: s.size, thinning: ink.thinning, simulate: ink.simulate }, style);
      if (path) c.add(path);
    }
  }
}

function distToSegment(x: number, y: number, a: P, b: P) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((x - a.x) * dx + (y - a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
}
