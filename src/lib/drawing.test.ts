import { describe, expect, it } from 'vitest';
import {
  BRUSH_SIZES,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  ERASER_SIZE,
  INK_COLORS,
  PAPER_COLOR,
  TOOLS,
  clearStroke,
  createStroke,
  distance,
  drawSegment,
  drawStroke,
  drawStrokes,
  fillStroke,
  floodFill,
  hasInk,
  hexToRgb,
  isTypingTarget,
  pointerToCanvas,
  resolveShortcut,
  rgbToHex,
  shapePoints,
  shapeStroke,
  sizeByStep,
  undoStroke,
  type Canvas2DLike,
  type ImageDataLike,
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
  pathFills: Array<{ style: string; moves: Array<[number, number]>; lines: Array<[number, number]> }> = [];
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
    if (this.current) {
      this.pathFills.push({
        style: String(this.fillStyle),
        moves: this.current.moves,
        lines: this.current.lines,
      });
    }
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

/** Fake context with a real RGBA pixel buffer, for fill replays. */
class PixelContext extends FakeContext {
  data: Uint8ClampedArray;
  puts = 0;

  constructor(public width: number, public height: number) {
    super();
    this.data = new Uint8ClampedArray(width * height * 4);
  }

  paintAll(hex: string): void {
    const rgb = hexToRgb(hex);
    if (!rgb) throw new Error(`bad colour ${hex}`);
    for (let i = 0; i < this.width * this.height; i += 1) {
      this.data[i * 4] = rgb.r;
      this.data[i * 4 + 1] = rgb.g;
      this.data[i * 4 + 2] = rgb.b;
      this.data[i * 4 + 3] = 255;
    }
  }

  setPixel(x: number, y: number, hex: string): void {
    const rgb = hexToRgb(hex);
    if (!rgb) throw new Error(`bad colour ${hex}`);
    const offset = (y * this.width + x) * 4;
    this.data[offset] = rgb.r;
    this.data[offset + 1] = rgb.g;
    this.data[offset + 2] = rgb.b;
    this.data[offset + 3] = 255;
  }

  pixelHex(x: number, y: number): string {
    const offset = (y * this.width + x) * 4;
    return rgbToHex(this.data[offset], this.data[offset + 1], this.data[offset + 2]);
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    super.fillRect(x, y, w, h);
    const rgb = hexToRgb(String(this.fillStyle));
    if (!rgb) return;
    for (let yy = Math.max(0, y); yy < Math.min(this.height, y + h); yy += 1) {
      for (let xx = Math.max(0, x); xx < Math.min(this.width, x + w); xx += 1) {
        const offset = (yy * this.width + xx) * 4;
        this.data[offset] = rgb.r;
        this.data[offset + 1] = rgb.g;
        this.data[offset + 2] = rgb.b;
        this.data[offset + 3] = 255;
      }
    }
  }

  getImageData(): ImageDataLike {
    return { data: this.data, width: this.width, height: this.height };
  }

  putImageData(image: ImageDataLike): void {
    this.data.set(image.data);
    this.puts += 1;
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

  it('offers twelve pen colours and five brush sizes', () => {
    expect(INK_COLORS).toHaveLength(12);
    expect(BRUSH_SIZES.map((brush) => brush.value)).toEqual([2, 4, 9, 18, 30]);
    expect(ERASER_SIZE).toBeGreaterThan(18);
  });
});

describe('shapes', () => {
  it('builds line, rectangle, triangle and ellipse outlines', () => {
    expect(shapePoints('line', { x: 1, y: 2 }, { x: 30, y: 40 })).toEqual([
      { x: 1, y: 2 },
      { x: 30, y: 40 },
    ]);
    // Dragged up-left, the rectangle keeps the same box.
    expect(shapePoints('rect', { x: 50, y: 40 }, { x: 10, y: 20 })).toEqual([
      { x: 10, y: 20 },
      { x: 50, y: 20 },
      { x: 50, y: 40 },
      { x: 10, y: 40 },
    ]);
    expect(shapePoints('triangle', { x: 0, y: 0 }, { x: 100, y: 60 })).toEqual([
      { x: 50, y: 0 },
      { x: 100, y: 60 },
      { x: 0, y: 60 },
    ]);
    const ellipse = shapePoints('ellipse', { x: 100, y: 50 }, { x: 300, y: 150 });
    expect(ellipse.length).toBe(48);
    expect(Math.min(...ellipse.map((p) => p.x))).toBeCloseTo(100, 5);
    expect(Math.max(...ellipse.map((p) => p.x))).toBeCloseTo(300, 5);
    expect(Math.min(...ellipse.map((p) => p.y))).toBeCloseTo(50, 5);
    expect(Math.max(...ellipse.map((p) => p.y))).toBeCloseTo(150, 5);
  });

  it('starts a shape at the pointer with a matching size and fill flag', () => {
    const rect = shapeStroke('rect', '#d6492b', 9, { x: 10, y: 10 }, true);
    expect(rect).toEqual({
      kind: 'rect',
      color: '#d6492b',
      size: 9,
      points: [{ x: 10, y: 10 }, { x: 10, y: 10 }],
      filled: true,
    });
    const line = shapeStroke('line', '#000', 4, { x: 1, y: 1 }, true);
    expect(line.filled).toBe(false);
  });

  it('draws an outline rectangle as one closed round-joined path', () => {
    const ctx = new FakeContext();
    const stroke = shapeStroke('rect', '#21408f', 9, { x: 10, y: 20 }, false);
    stroke.points[1] = { x: 60, y: 80 };
    drawStroke(ctx, stroke);
    expect(ctx.pathFills).toHaveLength(0);
    expect(ctx.strokes).toHaveLength(1);
    expect(ctx.strokes[0]).toMatchObject({ style: '#21408f', width: 9, cap: 'round', join: 'round' });
    expect(ctx.paths[0].moves).toEqual([[10, 20]]);
    expect(ctx.paths[0].lines).toEqual([
      [60, 20],
      [60, 80],
      [10, 80],
      [10, 20],
    ]);
  });

  it('fills a solid shape instead of outlining it', () => {
    const ctx = new FakeContext();
    const ellipse = shapeStroke('ellipse', '#e09b1f', 9, { x: 0, y: 0 }, true);
    ellipse.points[1] = { x: 100, y: 60 };
    drawStroke(ctx, ellipse);
    expect(ctx.strokes).toHaveLength(0);
    expect(ctx.pathFills).toHaveLength(1);
    expect(ctx.pathFills[0].style).toBe('#e09b1f');
    expect(ctx.pathFills[0].lines).toHaveLength(48);
  });

  it('draws a straight line with the current size and colour', () => {
    const ctx = new FakeContext();
    const line = shapeStroke('line', '#1e7a6d', 18, { x: 5, y: 5 });
    line.points[1] = { x: 80, y: 5 };
    drawStroke(ctx, line);
    expect(ctx.strokes).toHaveLength(1);
    expect(ctx.strokes[0]).toMatchObject({ style: '#1e7a6d', width: 18, cap: 'round', join: 'round' });
    expect(ctx.paths[0]).toEqual({ moves: [[5, 5]], lines: [[80, 5]] });
  });

  it('paints a clear action over the whole sheet', () => {
    const ctx = new FakeContext();
    const ink = createStroke('#1f1b16', 9, { x: 3, y: 3 });
    drawStrokes(ctx, [ink, clearStroke()], CANVAS_WIDTH, CANVAS_HEIGHT);
    expect(ctx.fills).toEqual([
      { x: 0, y: 0, w: CANVAS_WIDTH, h: CANVAS_HEIGHT, style: PAPER_COLOR },
      { x: 0, y: 0, w: CANVAS_WIDTH, h: CANVAS_HEIGHT, style: PAPER_COLOR },
    ]);
  });
});

describe('ink detection with shapes, fill and clear', () => {
  it('counts shapes and fills as ink, but not paper-coloured fill', () => {
    const rect = shapeStroke('rect', '#d6492b', 9, { x: 10, y: 10 });
    rect.points[1] = { x: 60, y: 60 };
    expect(hasInk([rect])).toBe(true);
    expect(hasInk([shapeStroke('rect', '#d6492b', 9, { x: 10, y: 10 })])).toBe(false);
    expect(hasInk([fillStroke('#e09b1f', { x: 5, y: 5 })])).toBe(true);
    expect(hasInk([fillStroke(PAPER_COLOR, { x: 5, y: 5 })])).toBe(false);
  });

  it('lets clear reset the sheet and later ink count again', () => {
    const ink = createStroke('#1f1b16', 9, { x: 3, y: 3 });
    expect(hasInk([ink, clearStroke()])).toBe(false);
    expect(hasInk([ink, clearStroke(), createStroke('#d6492b', 4, { x: 8, y: 8 })])).toBe(true);
  });
});

describe('flood fill', () => {
  function makeGrid(rows: string[]): { data: Uint8ClampedArray; width: number; height: number } {
    const height = rows.length;
    const width = rows[0].length;
    const data = new Uint8ClampedArray(width * height * 4);
    const palette: Record<string, string> = { '.': PAPER_COLOR, '#': '#1f1b16' };
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const rgb = hexToRgb(palette[rows[y][x]]);
        if (!rgb) throw new Error('bad grid');
        const offset = (y * width + x) * 4;
        data[offset] = rgb.r;
        data[offset + 1] = rgb.g;
        data[offset + 2] = rgb.b;
        data[offset + 3] = 255;
      }
    }
    return { data, width, height };
  }

  it('converts colours between hex strings and RGB', () => {
    expect(hexToRgb('#fff')).toEqual({ r: 255, g: 255, b: 255 });
    expect(hexToRgb('d6492b')).toEqual({ r: 214, g: 73, b: 43 });
    expect(hexToRgb('nope')).toBeNull();
    expect(rgbToHex(214, 73, 43)).toBe('#d6492b');
    expect(rgbToHex(999, -5, 12.6)).toBe('#ff000d');
  });

  it('fills a closed region and stops at the outline', () => {
    const grid = makeGrid([
      '.......',
      '.#####.',
      '.#...#.',
      '.#...#.',
      '.#####.',
      '.......',
    ]);
    const red = hexToRgb('#d6492b');
    if (!red) throw new Error('no red');
    expect(floodFill(grid.data, grid.width, grid.height, 3, 2, red)).toBe(true);
    // Confirm helper reads pixels back through a fake context.
    const view = new PixelContext(grid.width, grid.height);
    view.data = grid.data;
    expect(view.pixelHex(1, 1)).toBe('#1f1b16');
    expect(view.pixelHex(2, 2)).toBe('#d6492b');
    expect(view.pixelHex(3, 3)).toBe('#d6492b');
    expect(view.pixelHex(0, 0)).toBe(PAPER_COLOR);
    expect(view.pixelHex(6, 5)).toBe(PAPER_COLOR);
  });

  it('fills the outside region without leaking through a closed shape', () => {
    const grid = makeGrid([
      '...',
      '.#.',
      '...',
    ]);
    const blue = hexToRgb('#21408f');
    if (!blue) throw new Error('no blue');
    expect(floodFill(grid.data, grid.width, grid.height, 0, 0, blue)).toBe(true);
    const view = new PixelContext(grid.width, grid.height);
    view.data = grid.data;
    expect(view.pixelHex(0, 0)).toBe('#21408f');
    expect(view.pixelHex(2, 2)).toBe('#21408f');
    expect(view.pixelHex(1, 1)).toBe('#1f1b16');
  });

  it('returns false for no-op fills and out-of-bounds points', () => {
    const grid = makeGrid(['..', '..']);
    const paper = hexToRgb(PAPER_COLOR);
    if (!paper) throw new Error('no paper');
    expect(floodFill(grid.data, grid.width, grid.height, 0, 0, paper)).toBe(false);
    expect(floodFill(grid.data, grid.width, grid.height, 5, 0, { r: 1, g: 2, b: 3 })).toBe(false);
    expect(floodFill(grid.data, grid.width, grid.height, -1, 0, { r: 1, g: 2, b: 3 })).toBe(false);
  });

  it('accepts soft anti-aliased edges within tolerance', () => {
    const ctx = new PixelContext(3, 1);
    ctx.setPixel(0, 0, PAPER_COLOR);
    ctx.setPixel(1, 0, '#e2dfd7'); // soft blend near paper: within tolerance 32
    ctx.setPixel(2, 0, '#1f1b16');
    const red = { r: 214, g: 73, b: 43 };
    expect(floodFill(ctx.data, 3, 1, 0, 0, red)).toBe(true);
    expect(ctx.pixelHex(0, 0)).toBe('#d6492b');
    expect(ctx.pixelHex(1, 0)).toBe('#d6492b');
    expect(ctx.pixelHex(2, 0)).toBe('#1f1b16');
  });

  it('replays a fill stroke on the canvas buffer', () => {
    const ctx = new PixelContext(4, 4);
    ctx.paintAll(PAPER_COLOR);
    const stroke = fillStroke('#e09b1f', { x: 1, y: 1 });
    drawStroke(ctx, stroke, 4, 4);
    expect(ctx.puts).toBe(1);
    expect(ctx.pixelHex(0, 0)).toBe('#e09b1f');
    expect(ctx.pixelHex(3, 3)).toBe('#e09b1f');

    // Repainting the sheet replays the fill and a later clear resets it.
    drawStrokes(ctx, [stroke, clearStroke()], 4, 4);
    expect(ctx.pixelHex(0, 0)).toBe(PAPER_COLOR);
  });
});

describe('toolbar metadata and shortcuts', () => {
  it('lists all eight tools with a key hint for each tooltip', () => {
    expect(TOOLS.map((tool) => tool.id)).toEqual([
      'brush',
      'eraser',
      'fill',
      'line',
      'rect',
      'ellipse',
      'triangle',
      'eyedropper',
    ]);
    for (const tool of TOOLS) expect(tool.shortcut.length).toBeGreaterThan(0);
  });

  it('maps single-letter shortcuts to tools', () => {
    expect(resolveShortcut({ key: 'b' })).toEqual({ type: 'tool', tool: 'brush' });
    expect(resolveShortcut({ key: 'E' })).toEqual({ type: 'tool', tool: 'eraser' });
    expect(resolveShortcut({ key: 'f' })).toEqual({ type: 'tool', tool: 'fill' });
    expect(resolveShortcut({ key: 'l' })).toEqual({ type: 'tool', tool: 'line' });
    expect(resolveShortcut({ key: 'r' })).toEqual({ type: 'tool', tool: 'rect' });
    expect(resolveShortcut({ key: 'c' })).toEqual({ type: 'tool', tool: 'ellipse' });
    expect(resolveShortcut({ key: 't' })).toEqual({ type: 'tool', tool: 'triangle' });
    expect(resolveShortcut({ key: 'i' })).toEqual({ type: 'tool', tool: 'eyedropper' });
  });

  it('maps clear, swap, shape fill and size keys', () => {
    expect(resolveShortcut({ key: 'C', shiftKey: true })).toEqual({ type: 'clear' });
    expect(resolveShortcut({ key: 'Delete' })).toEqual({ type: 'clear' });
    expect(resolveShortcut({ key: 's' })).toEqual({ type: 'swap-colour' });
    expect(resolveShortcut({ key: 'F', shiftKey: true })).toEqual({ type: 'toggle-fill' });
    expect(resolveShortcut({ key: '[' })).toEqual({ type: 'size', direction: -1 });
    expect(resolveShortcut({ key: ']' })).toEqual({ type: 'size', direction: 1 });
    expect(resolveShortcut({ key: '{', code: 'BracketLeft' })).toEqual({ type: 'size', direction: -1 });
    expect(resolveShortcut({ key: '}', code: 'BracketRight' })).toEqual({ type: 'size', direction: 1 });
  });

  it('maps undo and both redo combinations', () => {
    expect(resolveShortcut({ key: 'z', ctrlKey: true })).toEqual({ type: 'undo' });
    expect(resolveShortcut({ key: 'z', metaKey: true })).toEqual({ type: 'undo' });
    expect(resolveShortcut({ key: 'y', ctrlKey: true })).toEqual({ type: 'redo' });
    expect(resolveShortcut({ key: 'z', ctrlKey: true, shiftKey: true })).toEqual({ type: 'redo' });
    expect(resolveShortcut({ key: 'Z', metaKey: true, shiftKey: true })).toEqual({ type: 'redo' });
  });

  it('ignores keys that are not drawing shortcuts', () => {
    expect(resolveShortcut({ key: 'a' })).toBeNull();
    expect(resolveShortcut({ key: 'b', ctrlKey: true })).toBeNull();
    expect(resolveShortcut({ key: 'b', altKey: true })).toBeNull();
    expect(resolveShortcut({ key: 'Enter' })).toBeNull();
  });

  it('steps brush sizes and clamps at both ends', () => {
    expect(sizeByStep(9, 1)).toBe(18);
    expect(sizeByStep(9, -1)).toBe(4);
    expect(sizeByStep(2, -1)).toBe(2);
    expect(sizeByStep(30, 1)).toBe(30);
    expect(sizeByStep(999, 1)).toBe(18);
  });

  it('keeps shortcuts quiet while typing in a text field', () => {
    expect(isTypingTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isTypingTarget({ tagName: 'INPUT', type: 'text' })).toBe(true);
    expect(isTypingTarget({ tagName: 'input', type: 'search' })).toBe(true);
    expect(isTypingTarget({ tagName: 'SELECT' })).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: 'BUTTON' })).toBe(false);
    expect(isTypingTarget({ tagName: 'CANVAS' })).toBe(false);
    expect(isTypingTarget({ tagName: 'INPUT', type: 'color' })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
