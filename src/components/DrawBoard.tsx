import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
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
  type Stroke,
} from '../lib/drawing';

export interface DrawBoardHandle {
  /** JPEG data URL of the current sheet, or null when the sheet is blank. */
  exportJpeg(): string | null;
}

interface DrawBoardProps {
  onInkChange?(hasInk: boolean): void;
}

interface ActiveStroke {
  pointerId: number;
  stroke: Stroke;
}

/**
 * A paper-coloured drawing sheet with pens, colours, brush sizes, eraser, undo
 * and clear. Pointer Events cover mouse, pen and touch. Strokes are kept as
 * vectors so undo can repaint the sheet cleanly.
 */
export const DrawBoard = forwardRef<DrawBoardHandle, DrawBoardProps>(function DrawBoard(
  { onInkChange },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const activeRef = useRef<ActiveStroke | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState(INK_COLORS[0].value);
  const [size, setSize] = useState(BRUSH_SIZES[1].value);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) drawStrokes(ctx, [], CANVAS_WIDTH, CANVAS_HEIGHT);
  }, []);

  const commit = useCallback(
    (next: Stroke[]) => {
      strokesRef.current = next;
      setStrokes(next);
      onInkChange?.(hasInk(next));
    },
    [onInkChange],
  );

  const redraw = useCallback((next: Stroke[]) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) drawStrokes(ctx, next, CANVAS_WIDTH, CANVAS_HEIGHT);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      exportJpeg() {
        if (!hasInk(strokesRef.current)) return null;
        return canvasRef.current?.toDataURL('image/jpeg', 0.8) ?? null;
      },
    }),
    [],
  );

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    event.preventDefault();
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is a nice-to-have for styluses that leave the sheet.
    }
    const point = pointerToCanvas(canvas.getBoundingClientRect(), canvas, event.clientX, event.clientY);
    const stroke = createStroke(
      tool === 'eraser' ? PAPER_COLOR : color,
      tool === 'eraser' ? ERASER_SIZE : size,
      point,
    );
    activeRef.current = { pointerId: event.pointerId, stroke };
    commit([...strokesRef.current, stroke]);
    drawStroke(ctx, stroke);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const active = activeRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    event.preventDefault();
    const point = pointerToCanvas(canvas.getBoundingClientRect(), canvas, event.clientX, event.clientY);
    const points = active.stroke.points;
    const previous = points[points.length - 1];
    if (distance(previous, point) < 0.6) return;
    points.push(point);
    drawSegment(ctx, active.stroke, previous, point);
  };

  const endStroke = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const active = activeRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    activeRef.current = null;
    const canvas = canvasRef.current;
    if (canvas?.hasPointerCapture?.(event.pointerId)) {
      try {
        canvas.releasePointerCapture(event.pointerId);
      } catch {
        // The pointer may already be gone.
      }
    }
  };

  const undo = () => {
    activeRef.current = null;
    const next = undoStroke(strokesRef.current);
    if (next.length === strokesRef.current.length) return;
    redraw(next);
    commit(next);
  };

  const clear = () => {
    activeRef.current = null;
    if (strokesRef.current.length === 0) return;
    redraw([]);
    commit([]);
  };

  const blank = strokes.length === 0;

  return (
    <div className="draw-board" data-testid="draw-board">
      <div className="draw-tools" role="toolbar" aria-label="Drawing tools">
        <div className="tool-group" role="group" aria-label="Pen colour">
          {INK_COLORS.map((ink) => {
            const active = tool === 'pen' && color === ink.value;
            return (
              <button
                key={ink.value}
                type="button"
                className={`swatch${active ? ' is-active' : ''}`}
                style={{ '--swatch': ink.value } as CSSProperties}
                aria-label={`Pen colour: ${ink.name}`}
                aria-pressed={active}
                onClick={() => {
                  setColor(ink.value);
                  setTool('pen');
                }}
              />
            );
          })}
        </div>
        <div className="tool-group" role="group" aria-label="Brush size">
          {BRUSH_SIZES.map((brush) => {
            const active = tool === 'pen' && size === brush.value;
            return (
              <button
                key={brush.value}
                type="button"
                className={`tool-btn size-btn${active ? ' is-active' : ''}`}
                aria-label={`${brush.label} brush`}
                aria-pressed={active}
                onClick={() => {
                  setSize(brush.value);
                  setTool('pen');
                }}
              >
                <span className={`brush-dot brush-${brush.value}`} aria-hidden="true" />
              </button>
            );
          })}
        </div>
        <div className="tool-group" role="group" aria-label="More tools">
          <button
            type="button"
            className={`tool-btn text-tool${tool === 'eraser' ? ' is-active' : ''}`}
            aria-pressed={tool === 'eraser'}
            onClick={() => setTool(tool === 'eraser' ? 'pen' : 'eraser')}
          >
            Eraser
          </button>
          <button type="button" className="tool-btn text-tool" onClick={undo} disabled={blank}>
            Undo
          </button>
          <button type="button" className="tool-btn text-tool" onClick={clear} disabled={blank}>
            Clear
          </button>
        </div>
      </div>
      <div className="canvas-frame">
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          className="draw-canvas"
          data-testid="draw-canvas"
          aria-label="Drawing canvas. Use a mouse, pen, or finger to draw your invention."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
        />
      </div>
      <p className="draw-hint">Draw with a mouse, pen, or finger. Labels count as part of the drawing.</p>
    </div>
  );
});
