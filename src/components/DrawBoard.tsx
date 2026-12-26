import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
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
  drawStrokes,
  drawStroke,
  fillStroke,
  hasInk,
  isShapeTool,
  isTypingTarget,
  pointerToCanvas,
  resolveShortcut,
  rgbToHex,
  shapeStroke,
  sizeByStep,
  undoStroke,
  type ShortcutAction,
  type Stroke,
  type ToolId,
} from '../lib/drawing';
import { addRecentColour } from '../lib/colours';
import { ColourMenu } from './ColourMenu';

export interface DrawBoardHandle {
  /** JPEG data URL of the current sheet, or null when the sheet is blank. */
  exportJpeg(): string | null;
}

interface DrawBoardProps {
  /** Existing drawing to load onto the sheet (when changing an entry after a safety refusal). */
  initialImage?: string;
  onInkChange?(hasInk: boolean): void;
}

interface ActiveStroke {
  pointerId: number;
  stroke: Stroke;
  mode: 'freehand' | 'shape';
}

type ColourSlot = 'primary' | 'secondary';

const TOOL_LABEL: Record<ToolId, string> = {
  brush: 'Brush',
  eraser: 'Eraser',
  fill: 'Fill',
  line: 'Line',
  rect: 'Rect',
  ellipse: 'Circle',
  triangle: 'Triangle',
  eyedropper: 'Pick',
};

/** Recent custom colours survive toolbar remounts (turns) for this browser session. */
let sessionRecentColours: string[] = [];

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="tool-icon"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

function ToolIcon({ id }: { id: ToolId }) {
  switch (id) {
    case 'brush':
      return (
        <Icon>
          <path d="M19 4l-8 8" />
          <path d="M5 19c2.2 0 3.3-1 4-2.6.5-1.2 2.4-1.8 3.4-.8-1 1-1.6 2.9-2.8 3.4C8.6 19.7 7 20 5 19z" />
        </Icon>
      );
    case 'eraser':
      return (
        <Icon>
          <path d="M14 4l6 6-9 9H5l-2-2z" />
          <path d="M9 9l6 6" />
        </Icon>
      );
    case 'fill':
      return (
        <Icon>
          <path d="M5 11l7-7 7 7-7 7z" />
          <path d="M19 14c1.5 2 2 3 2 4a2 2 0 01-4 0c0-1 .5-2 2-4z" />
        </Icon>
      );
    case 'line':
      return (
        <Icon>
          <path d="M4 20L20 4" />
        </Icon>
      );
    case 'rect':
      return (
        <Icon>
          <rect x="4" y="5" width="16" height="14" rx="1" />
        </Icon>
      );
    case 'ellipse':
      return (
        <Icon>
          <circle cx="12" cy="12" r="8" />
        </Icon>
      );
    case 'triangle':
      return (
        <Icon>
          <path d="M12 4l9 16H3z" />
        </Icon>
      );
    case 'eyedropper':
      return (
        <Icon>
          <path d="M17 3a3 3 0 014 4l-3 3-4-4z" />
          <path d="M14 6l4 4-9 9-4 1 1-4z" />
        </Icon>
      );
  }
}

/**
 * A paper-coloured drawing sheet with a full toolbar: brush, eraser, fill
 * bucket, line, rectangle, ellipse, triangle, eyedropper, colours (palette,
 * two wells and a custom colour menu with wheel, presets and recent colours),
 * five brush sizes, outline/solid shapes, undo, redo and clear. Every action
 * is stored as a stroke in one list, so
 * undo, redo and the exported JPEG cover exactly what the player drew.
 * Pointer Events cover mouse, pen and touch; keyboard shortcuts are listed in
 * the button tooltips.
 */
export const DrawBoard = forwardRef<DrawBoardHandle, DrawBoardProps>(function DrawBoard(
  { onInkChange, initialImage },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const redoRef = useRef<Stroke[]>([]);
  const activeRef = useRef<ActiveStroke | null>(null);
  const baseImageRef = useRef<HTMLImageElement | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [redoCount, setRedoCount] = useState(0);
  const [tool, setTool] = useState<ToolId>('brush');
  const [colours, setColours] = useState<{ primary: string; secondary: string }>({
    primary: INK_COLORS[0].value,
    secondary: INK_COLORS[2].value,
  });
  const [activeSlot, setActiveSlot] = useState<ColourSlot>('primary');
  const [size, setSize] = useState(9);
  const [shapeFilled, setShapeFilled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [recentColours, setRecentColours] = useState<string[]>(() => sessionRecentColours);
  const colourMenuAnchorRef = useRef<HTMLDivElement>(null);
  const wheelButtonRef = useRef<HTMLButtonElement>(null);

  const redraw = useCallback((next: readonly Stroke[]) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    drawStrokes(ctx, [], CANVAS_WIDTH, CANVAS_HEIGHT);
    const base = baseImageRef.current;
    if (base) ctx.drawImage(base, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    for (const stroke of next) drawStroke(ctx, stroke, CANVAS_WIDTH, CANVAS_HEIGHT);
  }, []);

  useEffect(() => {
    if (!initialImage) {
      redraw([]);
      return;
    }
    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      if (cancelled) return;
      baseImageRef.current = image;
      redraw(strokesRef.current);
    };
    image.src = initialImage;
    return () => {
      cancelled = true;
    };
  }, [initialImage, redraw]);

  /** The loaded drawing counts as ink until a clear stroke wipes the sheet. */
  const sheetInk = useCallback(
    (list: readonly Stroke[]) =>
      hasInk(
        initialImage
          ? [{ color: INK_COLORS[0].value, size: 1, points: [{ x: 0, y: 0 }] }, ...list]
          : list,
      ),
    [initialImage],
  );

  const commit = useCallback(
    (next: Stroke[], options?: { keepRedo?: boolean }) => {
      if (!options?.keepRedo) redoRef.current = [];
      strokesRef.current = next;
      setStrokes(next);
      setRedoCount(redoRef.current.length);
      onInkChange?.(sheetInk(next));
    },
    [onInkChange, sheetInk],
  );

  const cancelActive = useCallback(() => {
    const active = activeRef.current;
    if (!active) return;
    activeRef.current = null;
    if (active.mode === 'shape') redraw(strokesRef.current);
  }, [redraw]);

  useImperativeHandle(
    ref,
    () => ({
      exportJpeg() {
        if (!sheetInk(strokesRef.current)) return null;
        return canvasRef.current?.toDataURL('image/jpeg', 0.8) ?? null;
      },
    }),
    [sheetInk],
  );

  const selectTool = useCallback(
    (id: ToolId) => {
      cancelActive();
      setTool(id);
    },
    [cancelActive],
  );

  const undo = useCallback(() => {
    cancelActive();
    const current = strokesRef.current;
    if (current.length === 0) return;
    const last = current[current.length - 1];
    const next = undoStroke(current);
    redoRef.current = [...redoRef.current, last];
    redraw(next);
    commit(next, { keepRedo: true });
  }, [cancelActive, commit, redraw]);

  const redo = useCallback(() => {
    cancelActive();
    const stack = redoRef.current;
    if (stack.length === 0) return;
    const restored = stack[stack.length - 1];
    redoRef.current = stack.slice(0, -1);
    const next = [...strokesRef.current, restored];
    redraw(next);
    commit(next, { keepRedo: true });
  }, [cancelActive, commit, redraw]);

  const clear = useCallback(() => {
    cancelActive();
    if (!sheetInk(strokesRef.current)) return;
    const next = [...strokesRef.current, clearStroke()];
    redraw(next);
    commit(next);
  }, [cancelActive, commit, redraw, sheetInk]);

  const changeSize = useCallback((direction: 1 | -1) => {
    setSize((current) => sizeByStep(current, direction));
  }, []);

  const swapColours = useCallback(() => {
    setColours((current) => ({ primary: current.secondary, secondary: current.primary }));
    // After a swap the primary well holds the colour you draw with.
    setActiveSlot('primary');
  }, []);

  const chooseColour = useCallback(
    (value: string) => {
      if (activeSlot === 'primary') {
        setColours((current) => ({ ...current, primary: value }));
        setTool((current) => (current === 'eraser' ? 'brush' : current));
      } else {
        setColours((current) => ({ ...current, secondary: value }));
      }
    },
    [activeSlot],
  );

  /**
   * Colours picked in the custom colour menu (Use colour, presets, recent)
   * become the drawing colour at once. When Colour 2 was the active well, the
   * two wells trade places as if Swap was pressed right after picking.
   */
  const applyMenuColour = useCallback(
    (value: string) => {
      setColours((current) =>
        activeSlot === 'primary'
          ? { ...current, primary: value }
          : { primary: value, secondary: current.primary },
      );
      setActiveSlot('primary');
      setTool((current) => (current === 'eraser' ? 'brush' : current));
    },
    [activeSlot],
  );

  const pickMenuColour = useCallback(
    (value: string) => {
      applyMenuColour(value);
      const next = addRecentColour(sessionRecentColours, value);
      sessionRecentColours = next;
      setRecentColours(next);
      setMenuOpen(false);
    },
    [applyMenuColour],
  );

  const runShortcut = useCallback(
    (action: ShortcutAction) => {
      switch (action.type) {
        case 'tool':
          selectTool(action.tool);
          break;
        case 'undo':
          undo();
          break;
        case 'redo':
          redo();
          break;
        case 'clear':
          clear();
          break;
        case 'swap-colour':
          swapColours();
          break;
        case 'toggle-fill':
          setShapeFilled((current) => !current);
          break;
        case 'size':
          changeSize(action.direction);
          break;
      }
    },
    [changeSize, clear, redo, selectTool, swapColours, undo],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target as HTMLElement | null)) return;
      const action = resolveShortcut({
        key: event.key,
        code: event.code,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
      });
      if (!action) return;
      event.preventDefault();
      if (event.repeat && action.type !== 'size') return;
      runShortcut(action);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [runShortcut]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.deltaY === 0) return;
      changeSize(event.deltaY < 0 ? 1 : -1);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [changeSize]);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && colourMenuAnchorRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setMenuOpen(false);
      wheelButtonRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('pointerdown', onOutside, true);
      document.removeEventListener('keydown', onEscape);
    };
  }, [menuOpen]);

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (activeRef.current) return;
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

    if (tool === 'eyedropper') {
      const x = Math.min(CANVAS_WIDTH - 1, Math.max(0, Math.floor(point.x)));
      const y = Math.min(CANVAS_HEIGHT - 1, Math.max(0, Math.floor(point.y)));
      const pixel = ctx.getImageData(x, y, 1, 1).data;
      const picked = pixel[3] < 8 ? PAPER_COLOR : rgbToHex(pixel[0], pixel[1], pixel[2]);
      setActiveSlot('primary');
      setColours((current) => ({ ...current, primary: picked }));
      setTool('brush');
      return;
    }

    if (tool === 'fill') {
      const stroke = fillStroke(colours.primary, point);
      const next = [...strokesRef.current, stroke];
      redraw(next);
      commit(next);
      return;
    }

    if (isShapeTool(tool)) {
      const stroke = shapeStroke(tool, colours.primary, size, point, shapeFilled);
      activeRef.current = { pointerId: event.pointerId, stroke, mode: 'shape' };
      redraw([...strokesRef.current, stroke]);
      return;
    }

    const stroke = createStroke(
      tool === 'eraser' ? PAPER_COLOR : colours.primary,
      tool === 'eraser' ? ERASER_SIZE : size,
      point,
    );
    activeRef.current = { pointerId: event.pointerId, stroke, mode: 'freehand' };
    const next = [...strokesRef.current, stroke];
    commit(next);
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
    if (active.mode === 'shape') {
      active.stroke.points[1] = point;
      redraw([...strokesRef.current, active.stroke]);
      return;
    }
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
    if (active.mode !== 'shape') return;
    if (canvas) {
      active.stroke.points[1] = pointerToCanvas(
        canvas.getBoundingClientRect(),
        canvas,
        event.clientX,
        event.clientY,
      );
    }
    const [start, end] = active.stroke.points;
    if (!end || distance(start, end) < 1) {
      redraw(strokesRef.current);
      return;
    }
    const next = [...strokesRef.current, active.stroke];
    redraw(next);
    commit(next);
  };

  const inkPresent = sheetInk(strokes);

  return (
    <div className="draw-board" data-testid="draw-board">
      <div className="draw-tools" role="toolbar" aria-label="Drawing tools">
        <div className="tool-group tool-group-tools" role="group" aria-label="Drawing tool">
          {TOOLS.map((info) => {
            const active = tool === info.id;
            return (
              <button
                key={info.id}
                type="button"
                className={`tool-btn tool-tool${active ? ' is-active' : ''}`}
                data-testid={`tool-${info.id}`}
                aria-label={info.label}
                aria-pressed={active}
                title={`${info.label} (${info.shortcut})`}
                onClick={() => selectTool(info.id)}
              >
                <ToolIcon id={info.id} />
                <span className="tool-label">{TOOL_LABEL[info.id]}</span>
              </button>
            );
          })}
        </div>

        <div className="tool-group tool-group-colours" role="group" aria-label="Colours">
          <div className="colour-wells">
            <button
              type="button"
              className={`colour-well${activeSlot === 'primary' ? ' is-active' : ''}`}
              style={{ '--swatch': colours.primary } as CSSProperties}
              aria-label="Primary colour"
              aria-pressed={activeSlot === 'primary'}
              title="Colour 1 — draw with this colour (S swaps colours)"
              data-testid="primary-colour"
              onClick={() => setActiveSlot('primary')}
            />
            <button
              type="button"
              className={`colour-well colour-well-sm${activeSlot === 'secondary' ? ' is-active' : ''}`}
              style={{ '--swatch': colours.secondary } as CSSProperties}
              aria-label="Secondary colour"
              aria-pressed={activeSlot === 'secondary'}
              title="Colour 2 — click to edit it; menu colours apply at once (S swaps colours)"
              data-testid="secondary-colour"
              onClick={() => setActiveSlot('secondary')}
            />
            <button
              type="button"
              className="tool-btn text-tool"
              aria-label="Swap colours"
              title="Swap colours (S)"
              data-testid="swap-colours"
              onClick={swapColours}
            >
              Swap
            </button>
          </div>
          <div className="palette" role="group" aria-label="Palette">
            {INK_COLORS.map((ink) => {
              const active = activeSlot === 'primary' && tool !== 'eraser' && colours.primary === ink.value;
              return (
                <button
                  key={ink.value}
                  type="button"
                  className={`swatch${active ? ' is-active' : ''}`}
                  style={{ '--swatch': ink.value } as CSSProperties}
                  aria-label={`Pen colour: ${ink.name}`}
                  aria-pressed={active}
                  title={ink.name}
                  onClick={() => chooseColour(ink.value)}
                />
              );
            })}
          </div>
          <div className="colour-menu-anchor" ref={colourMenuAnchorRef}>
            <button
              ref={wheelButtonRef}
              type="button"
              className="colour-wheel-btn"
              aria-label="Custom colour"
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              aria-controls="colour-menu"
              title="Custom colour — wheel, presets and recent colours"
              data-testid="custom-colour"
              onClick={() => setMenuOpen((open) => !open)}
            >
              <span
                className="colour-wheel-dot"
                style={{ background: activeSlot === 'primary' ? colours.primary : colours.secondary }}
                aria-hidden="true"
              />
            </button>
            {menuOpen ? (
              <ColourMenu
                id="colour-menu"
                anchorRef={wheelButtonRef}
                activeLabel={activeSlot === 'primary' ? 'Colour 1' : 'Colour 2'}
                recent={recentColours}
                onPick={pickMenuColour}
              />
            ) : null}
          </div>
        </div>

        <div className="tool-group" role="group" aria-label="Brush size">
          {BRUSH_SIZES.map((brush) => {
            const active = tool !== 'eraser' && size === brush.value;
            return (
              <button
                key={brush.value}
                type="button"
                className={`tool-btn size-btn${active ? ' is-active' : ''}`}
                aria-label={`${brush.label} brush`}
                aria-pressed={active}
                title={`${brush.label} brush ([ and ] or mouse wheel)`}
                onClick={() => {
                  setSize(brush.value);
                  setTool((current) => (current === 'eraser' ? 'brush' : current));
                }}
              >
                <span className={`brush-dot brush-${brush.value}`} aria-hidden="true" />
              </button>
            );
          })}
        </div>

        <div className="tool-group" role="group" aria-label="Shape style">
          <button
            type="button"
            className={`tool-btn text-tool${!shapeFilled ? ' is-active' : ''}`}
            aria-label="Outline shapes"
            aria-pressed={!shapeFilled}
            title="Outline shapes (Shift+F)"
            onClick={() => setShapeFilled(false)}
          >
            Outline
          </button>
          <button
            type="button"
            className={`tool-btn text-tool${shapeFilled ? ' is-active' : ''}`}
            aria-label="Solid shapes"
            aria-pressed={shapeFilled}
            title="Solid shapes (Shift+F)"
            onClick={() => setShapeFilled(true)}
          >
            Solid
          </button>
        </div>

        <div className="tool-group" role="group" aria-label="History">
          <button
            type="button"
            className="tool-btn text-tool"
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            onClick={undo}
            disabled={strokes.length === 0}
          >
            Undo
          </button>
          <button
            type="button"
            className="tool-btn text-tool"
            aria-label="Redo"
            title="Redo (Ctrl+Y or Ctrl+Shift+Z)"
            onClick={redo}
            disabled={redoCount === 0}
          >
            Redo
          </button>
          <button
            type="button"
            className="tool-btn text-tool"
            aria-label="Clear"
            title="Clear (Shift+C or Delete)"
            onClick={clear}
            disabled={!inkPresent}
          >
            Clear
          </button>
        </div>
      </div>

      <div className="canvas-frame">
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          className={`draw-canvas tool-${tool}`}
          data-testid="draw-canvas"
          data-tool={tool}
          aria-label="Drawing canvas. Use a mouse, pen, or finger to draw your invention."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
        />
      </div>
      <p className="draw-hint">
        Draw with a mouse, pen, or finger. Keys: B brush · E eraser · F fill · L line · R
        rectangle · C circle · T triangle · I pick · [ ] size · Ctrl+Z undo. Labels count as part
        of the drawing.
      </p>
    </div>
  );
});
