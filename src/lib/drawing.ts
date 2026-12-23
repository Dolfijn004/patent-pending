/**
 * Pure drawing helpers: coordinate mapping, stroke model, shapes, flood fill,
 * keyboard shortcuts and canvas painting.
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

export type StrokeKind = 'freehand' | 'line' | 'rect' | 'ellipse' | 'triangle' | 'fill' | 'clear';

export type ShapeKind = 'line' | 'rect' | 'ellipse' | 'triangle';

export interface Stroke {
  /** Defaults to 'freehand' when omitted, so older plain strokes keep working. */
  kind?: StrokeKind;
  /** CSS colour of the ink. Erasing and clear paint the paper colour. */
  color: string;
  size: number;
  /** Freehand strokes hold every point; shapes and lines hold start and end; fill holds one point. */
  points: Point[];
  /** Closed shapes only: true fills the shape instead of drawing its outline. */
  filled?: boolean;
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
  getImageData?(sx: number, sy: number, sw: number, sh: number): ImageDataLike;
  putImageData?(image: ImageDataLike, dx: number, dy: number): void;
}

export interface ImageDataLike {
  data: Uint8ClampedArray;
  width: number;
  height: number;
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

export function shapeStroke(
  kind: ShapeKind,
  color: string,
  size: number,
  start: Point,
  filled = false,
): Stroke {
  return {
    kind,
    color,
    size,
    points: [{ ...start }, { ...start }],
    filled: kind === 'line' ? false : filled,
  };
}

export function fillStroke(color: string, point: Point): Stroke {
  return { kind: 'fill', color, size: 0, points: [{ ...point }] };
}

/** A clear action lives in the same stroke list, so undo brings the sheet back. */
export function clearStroke(): Stroke {
  return { kind: 'clear', color: PAPER_COLOR, size: 0, points: [] };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** A single dot (pointer-down) or the whole stroke in one path. */
export function drawStroke(
  ctx: Canvas2DLike,
  stroke: Stroke,
  width = CANVAS_WIDTH,
  height = CANVAS_HEIGHT,
): void {
  const kind = stroke.kind ?? 'freehand';

  if (kind === 'clear') {
    ctx.fillStyle = PAPER_COLOR;
    ctx.fillRect(0, 0, width, height);
    return;
  }

  if (kind === 'fill') {
    const point = stroke.points[0];
    if (!point || !ctx.getImageData || !ctx.putImageData) return;
    const rgb = hexToRgb(stroke.color);
    if (!rgb) return;
    const image = ctx.getImageData(0, 0, width, height);
    const x = Math.min(image.width - 1, Math.max(0, Math.floor(point.x)));
    const y = Math.min(image.height - 1, Math.max(0, Math.floor(point.y)));
    if (floodFill(image.data, image.width, image.height, x, y, rgb)) {
      ctx.putImageData(image, 0, 0);
    }
    return;
  }

  if (kind === 'line' || kind === 'rect' || kind === 'ellipse' || kind === 'triangle') {
    if (stroke.points.length < 2) return;
    const points = shapePoints(kind, stroke.points[0], stroke.points[1]);
    if (kind === 'line') {
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      tracePath(ctx, points, false);
      ctx.stroke();
      return;
    }
    if (stroke.filled) {
      ctx.fillStyle = stroke.color;
      tracePath(ctx, points, true);
      ctx.fill();
      return;
    }
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    tracePath(ctx, points, true);
    ctx.stroke();
    return;
  }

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
  for (const stroke of strokes) drawStroke(ctx, stroke, width, height);
}

/**
 * A sheet is blank until it has at least one ink stroke with an actual point.
 * Eraser strokes paint the paper colour, and a clear action resets the sheet,
 * so erasing everything (or clearing) leaves no ink.
 */
export function hasInk(strokes: readonly Stroke[]): boolean {
  for (let i = strokes.length - 1; i >= 0; i -= 1) {
    const stroke = strokes[i];
    const kind = stroke.kind ?? 'freehand';
    if (kind === 'clear') return false;
    if (stroke.points.length === 0 || stroke.color === PAPER_COLOR) continue;
    if (kind === 'line' || kind === 'rect' || kind === 'ellipse' || kind === 'triangle') {
      if (stroke.points.length < 2 || distance(stroke.points[0], stroke.points[1]) < 1) continue;
      return true;
    }
    return true;
  }
  return false;
}

/** Undo removes the last stroke. Returns a new list; the input is not changed. */
export function undoStroke(strokes: readonly Stroke[]): Stroke[] {
  return strokes.slice(0, -1);
}

// ── Shapes ──────────────────────────────────────────────────────────────────

const ELLIPSE_STEPS = 48;

/**
 * Outline points for a shape dragged from start to end. Rect, triangle and
 * ellipse are normalised so dragging in any direction gives the same box.
 */
export function shapePoints(kind: ShapeKind, start: Point, end: Point): Point[] {
  if (kind === 'line') return [{ ...start }, { ...end }];
  const x0 = Math.min(start.x, end.x);
  const x1 = Math.max(start.x, end.x);
  const y0 = Math.min(start.y, end.y);
  const y1 = Math.max(start.y, end.y);
  if (kind === 'rect') {
    return [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
  }
  if (kind === 'triangle') {
    return [
      { x: (x0 + x1) / 2, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
  }
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const rx = (x1 - x0) / 2;
  const ry = (y1 - y0) / 2;
  const points: Point[] = [];
  for (let i = 0; i < ELLIPSE_STEPS; i += 1) {
    const angle = (Math.PI * 2 * i) / ELLIPSE_STEPS;
    points.push({ x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
  }
  return points;
}

function tracePath(ctx: Canvas2DLike, points: readonly Point[], close: boolean): void {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
  if (close) ctx.lineTo(points[0].x, points[0].y);
}

// ── Flood fill ──────────────────────────────────────────────────────────────

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

const HEX_COLOUR = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function hexToRgb(hex: string): Rgb | null {
  const match = HEX_COLOUR.exec(hex.trim());
  if (!match) return null;
  let digits = match[1];
  if (digits.length === 3) {
    digits = digits
      .split('')
      .map((part) => part + part)
      .join('');
  }
  return {
    r: parseInt(digits.slice(0, 2), 16),
    g: parseInt(digits.slice(2, 4), 16),
    b: parseInt(digits.slice(4, 6), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const part = (value: number) =>
    Math.min(255, Math.max(0, Math.round(value)))
      .toString(16)
      .padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

/**
 * Paints the connected run of pixels around (startX, startY) that match the
 * start colour (within tolerance) with the fill colour. Works on RGBA pixel
 * data in place and returns true when at least one pixel changed.
 */
export function floodFill(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  fill: Rgb,
  tolerance = 32,
): boolean {
  if (width <= 0 || height <= 0) return false;
  if (startX < 0 || startY < 0 || startX >= width || startY >= height) return false;
  if (data.length < width * height * 4) return false;
  const start = startY * width + startX;
  const target = {
    r: data[start * 4],
    g: data[start * 4 + 1],
    b: data[start * 4 + 2],
  };
  const visited = new Uint8Array(width * height);
  const stack: number[] = [start];
  let changed = false;

  while (stack.length > 0) {
    const pixel = stack.pop() as number;
    if (visited[pixel]) continue;
    visited[pixel] = 1;
    const offset = pixel * 4;
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    if (
      Math.abs(r - target.r) > tolerance ||
      Math.abs(g - target.g) > tolerance ||
      Math.abs(b - target.b) > tolerance
    ) {
      continue;
    }
    if (r !== fill.r || g !== fill.g || b !== fill.b) changed = true;
    data[offset] = fill.r;
    data[offset + 1] = fill.g;
    data[offset + 2] = fill.b;
    data[offset + 3] = 255;
    const x = pixel % width;
    const y = (pixel - x) / width;
    if (x > 0) stack.push(pixel - 1);
    if (x < width - 1) stack.push(pixel + 1);
    if (y > 0) stack.push(pixel - width);
    if (y < height - 1) stack.push(pixel + width);
  }
  return changed;
}

// ── Tools, colours and shortcuts ────────────────────────────────────────────

export type ToolId =
  | 'brush'
  | 'eraser'
  | 'fill'
  | 'line'
  | 'rect'
  | 'ellipse'
  | 'triangle'
  | 'eyedropper';

export interface ToolInfo {
  id: ToolId;
  /** Accessible name and tooltip label. */
  label: string;
  /** Short key shown in the tooltip. */
  shortcut: string;
}

export const TOOLS: ReadonlyArray<ToolInfo> = [
  { id: 'brush', label: 'Brush', shortcut: 'B' },
  { id: 'eraser', label: 'Eraser', shortcut: 'E' },
  { id: 'fill', label: 'Fill bucket', shortcut: 'F' },
  { id: 'line', label: 'Line', shortcut: 'L' },
  { id: 'rect', label: 'Rectangle', shortcut: 'R' },
  { id: 'ellipse', label: 'Circle', shortcut: 'C' },
  { id: 'triangle', label: 'Triangle', shortcut: 'T' },
  { id: 'eyedropper', label: 'Eyedropper', shortcut: 'I' },
];

export function isShapeTool(tool: ToolId): tool is ShapeKind {
  return tool === 'line' || tool === 'rect' || tool === 'ellipse' || tool === 'triangle';
}

export const INK_COLORS: ReadonlyArray<{ name: string; value: string }> = [
  { name: 'Ink', value: '#1f1b16' },
  { name: 'Graphite', value: '#5c5346' },
  { name: 'Stamp red', value: '#d6492b' },
  { name: 'Orange', value: '#e8701f' },
  { name: 'Mustard', value: '#e09b1f' },
  { name: 'Leaf green', value: '#3f8f3a' },
  { name: 'Teal', value: '#1e7a6d' },
  { name: 'Sky blue', value: '#3f8fdc' },
  { name: 'Blueprint blue', value: '#21408f' },
  { name: 'Plum', value: '#7a3e8f' },
  { name: 'Pink', value: '#d95c8f' },
  { name: 'Brown', value: '#7a4a2b' },
];

export const BRUSH_SIZES: ReadonlyArray<{ label: string; value: number }> = [
  { label: 'Extra fine', value: 2 },
  { label: 'Fine', value: 4 },
  { label: 'Medium', value: 9 },
  { label: 'Bold', value: 18 },
  { label: 'Jumbo', value: 30 },
];

export const ERASER_SIZE = 30;

/** Steps through BRUSH_SIZES and stops at the first and last size. */
export function sizeByStep(current: number, direction: 1 | -1): number {
  const found = BRUSH_SIZES.findIndex((brush) => brush.value === current);
  const index = found < 0 ? Math.floor(BRUSH_SIZES.length / 2) : found;
  const next = Math.min(BRUSH_SIZES.length - 1, Math.max(0, index + direction));
  return BRUSH_SIZES[next].value;
}

export interface KeyLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

export type ShortcutAction =
  | { type: 'tool'; tool: ToolId }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'clear' }
  | { type: 'swap-colour' }
  | { type: 'toggle-fill' }
  | { type: 'size'; direction: 1 | -1 };

/** Maps one key press to a drawing action, or null when the key is not a shortcut. */
export function resolveShortcut(input: KeyLike): ShortcutAction | null {
  if (input.altKey) return null;
  const key = input.key.toLowerCase();
  const code = input.code ?? '';
  if (input.ctrlKey || input.metaKey) {
    if (key === 'z') return input.shiftKey ? { type: 'redo' } : { type: 'undo' };
    if (key === 'y' && !input.shiftKey) return { type: 'redo' };
    return null;
  }
  if (code === 'BracketLeft' || key === '[') return { type: 'size', direction: -1 };
  if (code === 'BracketRight' || key === ']') return { type: 'size', direction: 1 };
  if (input.shiftKey && key === 'c') return { type: 'clear' };
  if (input.shiftKey && key === 'f') return { type: 'toggle-fill' };
  if (key === 'delete') return { type: 'clear' };
  switch (key) {
    case 'b':
      return { type: 'tool', tool: 'brush' };
    case 'e':
      return { type: 'tool', tool: 'eraser' };
    case 'f':
      return { type: 'tool', tool: 'fill' };
    case 'l':
      return { type: 'tool', tool: 'line' };
    case 'r':
      return { type: 'tool', tool: 'rect' };
    case 'c':
      return { type: 'tool', tool: 'ellipse' };
    case 't':
      return { type: 'tool', tool: 'triangle' };
    case 'i':
      return { type: 'tool', tool: 'eyedropper' };
    case 's':
      return { type: 'swap-colour' };
    default:
      return null;
  }
}

export interface TypingTargetLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
}

/** True for text-entry elements, where letter shortcuts must stay quiet. */
export function isTypingTarget(target: TypingTargetLike | null | undefined): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName ?? '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (target.type ?? 'text').toLowerCase();
    return ![
      'button',
      'submit',
      'reset',
      'checkbox',
      'radio',
      'file',
      'color',
      'range',
      'image',
    ].includes(type);
  }
  return false;
}
