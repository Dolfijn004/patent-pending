/**
 * Pure drawing helpers: coordinate mapping, stroke model and canvas painting.
 * The canvas is a fixed 800x560 sheet with an opaque paper background, so the
 * exported JPEG always has a clean background.
 */

export const CANVAS_WIDTH = 800;
export const CANVAS_HEIGHT = 560;
export const PAPER_COLOR = '#fffcf4';

export interface Point {
  x: number;
  y: number;
}

export interface Stroke {
  /** CSS colour of the ink. Erasing paints the paper colour. */
  color: string;
  size: number;
  points: Point[];
}

/** The slice of CanvasRenderingContext2D that drawing needs (easy to fake in tests). */
export interface Canvas2DLike {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  fill(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  stroke(): void;
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SizeLike {
  width: number;
  height: number;
}

/** Maps a pointer's screen position onto canvas pixels, with clamping to the sheet. */
export function pointerToCanvas(rect: RectLike, canvas: SizeLike, clientX: number, clientY: number): Point {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  const x = ((clientX - rect.left) * canvas.width) / rect.width;
  const y = ((clientY - rect.top) * canvas.height) / rect.height;
  return {
    x: Math.min(canvas.width, Math.max(0, x)),
    y: Math.min(canvas.height, Math.max(0, y)),
  };
}

export function createStroke(color: string, size: number, point: Point): Stroke {
  return { color, size, points: [point] };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** A single dot (pointer-down) or the whole stroke in one path. */
export function drawStroke(ctx: Canvas2DLike, stroke: Stroke): void {
  const points = stroke.points;
  if (points.length === 0) return;
  if (points.length === 1) {
    ctx.fillStyle = stroke.color;
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, stroke.size / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = stroke.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
  ctx.stroke();
}

/** One incremental segment, used while the pointer is moving. */
export function drawSegment(ctx: Canvas2DLike, stroke: Stroke, from: Point, to: Point): void {
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = stroke.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
}

/** Repaints the whole sheet: paper background, then every stroke in order. */
export function drawStrokes(
  ctx: Canvas2DLike,
  strokes: readonly Stroke[],
  width: number,
  height: number,
): void {
  ctx.fillStyle = PAPER_COLOR;
  ctx.fillRect(0, 0, width, height);
  for (const stroke of strokes) drawStroke(ctx, stroke);
}

/**
 * A sheet is blank until it has at least one ink stroke with an actual point.
 * Eraser strokes paint the paper colour, so erasing everything leaves no ink.
 */
export function hasInk(strokes: readonly Stroke[]): boolean {
  return strokes.some((stroke) => stroke.points.length > 0 && stroke.color !== PAPER_COLOR);
}

/** Undo removes the last stroke. Returns a new list; the input is not changed. */
export function undoStroke(strokes: readonly Stroke[]): Stroke[] {
  return strokes.slice(0, -1);
}

/** Tool palette shown in the drawing toolbar. */
export const INK_COLORS: ReadonlyArray<{ name: string; value: string }> = [
  { name: 'Ink', value: '#1f1b16' },
  { name: 'Stamp red', value: '#d6492b' },
  { name: 'Blueprint blue', value: '#21408f' },
  { name: 'Mustard', value: '#e09b1f' },
  { name: 'Teal', value: '#1e7a6d' },
  { name: 'Plum', value: '#7a3e8f' },
];

export const BRUSH_SIZES: ReadonlyArray<{ label: string; value: number }> = [
  { label: 'Fine', value: 4 },
  { label: 'Medium', value: 9 },
  { label: 'Bold', value: 18 },
];

export const ERASER_SIZE = 30;
