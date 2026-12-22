import { describe, expect, it } from 'vitest';
import {
  BRUSH_SIZES,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  ERASER_SIZE,
  INK_COLORS,
  PAPER_COLOR,
  createStroke,
  distance,
  drawSegment,
  drawStroke,
  drawStrokes,
  hasInk,
  pointerToCanvas,
  undoStroke,
  type Canvas2DLike,
  type Stroke,
} from './drawing';

class FakeContext implements Canvas2DLike {
  fillStyle: string | CanvasGradient | CanvasPattern = '';
  strokeStyle: string | CanvasGradient | CanvasPattern = '';
  lineWidth = 1;
  lineCap: CanvasLineCap = 'butt';
  lineJoin: CanvasLineJoin = 'miter';
  fills: Array<{ x: number; y: number; w: number; h: number; style: string }> = [];
  arcs: Array<{ x: number; y: number; r: number; style: string }> = [];
  paths: Array<{ moves: Array<[number, number]>; lines: Array<[number, number]> }> = [];
  strokes: Array<{ style: string; width: number; cap: string; join: string; lines: Array<[number, number]> }> = [];
  private current: { moves: Array<[number, number]>; lines: Array<[number, number]> } | null = null;

  fillRect(x: number, y: number, w: number, h: number): void {
    this.fills.push({ x, y, w, h, style: String(this.fillStyle) });
  }
  beginPath(): void {
    this.current = { moves: [], lines: [] };
  }
  arc(x: number, y: number, radius: number): void {
    this.arcs.push({ x, y, r: radius, style: String(this.fillStyle) });
  }
  fill(): void {
    // Recorded by arc().
  }
  moveTo(x: number, y: number): void {
    this.current?.moves.push([x, y]);
  }
  lineTo(x: number, y: number): void {
    this.current?.lines.push([x, y]);
  }
  stroke(): void {
    if (!this.current) return;
    this.paths.push(this.current);
    this.strokes.push({
      style: String(this.strokeStyle),
      width: this.lineWidth,
      cap: this.lineCap,
      join: this.lineJoin,
      lines: this.current.lines,
    });
    this.current = null;
  }
}

describe('canvas mapping', () => {
  it('maps screen coordinates to canvas pixels with CSS scaling', () => {
    const rect = { left: 100, top: 50, width: 400, height: 280 };
    const canvas = { width: CANVAS_WIDTH, height: CANVAS_HEIGHT };
    expect(pointerToCanvas(rect, canvas, 300, 190)).toEqual({ x: 400, y: 280 });
    expect(pointerToCanvas(rect, canvas, 100, 50)).toEqual({ x: 0, y: 0 });
  });

  it('clamps pointers that leave the sheet', () => {
    const rect = { left: 0, top: 0, width: 800, height: 560 };
    const canvas = { width: 800, height: 560 };
    expect(pointerToCanvas(rect, canvas, -50, 700)).toEqual({ x: 0, y: 560 });
    expect(pointerToCanvas({ left: 0, top: 0, width: 0, height: 0 }, canvas, 10, 10)).toEqual({ x: 0, y: 0 });
  });
});

describe('stroke model', () => {
  it('starts a stroke with one point and measures distance', () => {
    const stroke = createStroke('#1f1b16', 9, { x: 10, y: 10 });
    expect(stroke.points).toEqual([{ x: 10, y: 10 }]);
    stroke.points.push({ x: 13, y: 14 });
    expect(distance(stroke.points[0], stroke.points[1])).toBe(5);
  });

  it('paints the paper background and every stroke in order', () => {
    const ctx = new FakeContext();
    const ink: Stroke = { color: '#d6492b', size: 9, points: [{ x: 5, y: 5 }, { x: 40, y: 30 }] };
    const erase: Stroke = { color: PAPER_COLOR, size: ERASER_SIZE, points: [{ x: 20, y: 20 }] };
    drawStrokes(ctx, [ink, erase], CANVAS_WIDTH, CANVAS_HEIGHT);

    expect(ctx.fills).toEqual([
      { x: 0, y: 0, w: CANVAS_WIDTH, h: CANVAS_HEIGHT, style: PAPER_COLOR },
    ]);
    expect(ctx.strokes).toHaveLength(1);
    expect(ctx.strokes[0]).toMatchObject({ style: '#d6492b', width: 9, cap: 'round', join: 'round' });
    expect(ctx.strokes[0].lines).toEqual([[40, 30]]);
    expect(ctx.paths[0].moves).toEqual([[5, 5]]);
    expect(ctx.arcs).toEqual([{ x: 20, y: 20, r: ERASER_SIZE / 2, style: PAPER_COLOR }]);
  });

  it('draws a dot for a single point and a path for several points', () => {
    const ctx = new FakeContext();
    drawStroke(ctx, { color: '#21408f', size: 18, points: [{ x: 7, y: 8 }] });
    expect(ctx.arcs).toEqual([{ x: 7, y: 8, r: 9, style: '#21408f' }]);
    expect(ctx.strokes).toHaveLength(0);

    drawStroke(ctx, {
      color: '#21408f',
      size: 4,
      points: [
        { x: 0, y: 0 },
        { x: 5, y: 5 },
        { x: 9, y: 2 },
      ],
    });
    expect(ctx.strokes[0]).toMatchObject({ style: '#21408f', width: 4, cap: 'round', join: 'round' });
    expect(ctx.strokes[0].lines).toEqual([
      [5, 5],
      [9, 2],
    ]);
    expect(ctx.paths[0].moves).toEqual([[0, 0]]);
  });

  it('draws incremental segments while the pointer moves', () => {
    const ctx = new FakeContext();
    const stroke: Stroke = { color: '#1e7a6d', size: 9, points: [{ x: 1, y: 1 }] };
    drawSegment(ctx, stroke, { x: 1, y: 1 }, { x: 12, y: 9 });
    expect(ctx.strokes).toHaveLength(1);
    expect(ctx.strokes[0]).toMatchObject({ style: '#1e7a6d', width: 9, cap: 'round', join: 'round' });
    expect(ctx.paths[0]).toEqual({
      moves: [[1, 1]],
      lines: [[12, 9]],
    });
  });

  it('treats empty sheets and strokes without points as blank', () => {
    expect(hasInk([])).toBe(false);
    expect(hasInk([{ color: '#000', size: 4, points: [] }])).toBe(false);
    expect(hasInk([createStroke('#000', 4, { x: 1, y: 1 })])).toBe(true);
  });

  it('ignores eraser-only strokes when deciding whether the sheet has ink', () => {
    const erased: Stroke = {
      color: PAPER_COLOR,
      size: ERASER_SIZE,
      points: [{ x: 4, y: 4 }, { x: 50, y: 50 }],
    };
    expect(hasInk([erased])).toBe(false);
    expect(hasInk([createStroke('#1f1b16', 9, { x: 2, y: 2 }), erased])).toBe(true);
  });

  it('undoes the last stroke without changing the old list', () => {
    const first = createStroke('#000', 4, { x: 1, y: 1 });
    const second = createStroke('#000', 4, { x: 2, y: 2 });
    const strokes = [first, second];
    const undone = undoStroke(strokes);
    expect(undone).toEqual([first]);
    expect(strokes).toHaveLength(2);
    expect(undoStroke([])).toEqual([]);
  });

  it('offers six pen colours and three brush sizes', () => {
    expect(INK_COLORS).toHaveLength(6);
    expect(BRUSH_SIZES.map((brush) => brush.value)).toEqual([4, 9, 18]);
    expect(ERASER_SIZE).toBeGreaterThan(18);
  });
});
