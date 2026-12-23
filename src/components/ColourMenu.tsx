import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { COLOUR_PRESETS, RECENT_COLOUR_LIMIT, hsvToHex, hsvToRgb } from '../lib/colours';

interface ColourMenuProps {
  id: string;
  /** The toolbar button the menu hangs under. */
  anchorRef: RefObject<HTMLButtonElement | null>;
  /** Label of the colour well this menu will fill ("Colour 1" or "Colour 2"). */
  activeLabel: string;
  recent: readonly string[];
  onPick: (colour: string) => void;
}

interface DraftHsv {
  h: number;
  s: number;
  v: number;
}

const WHEEL_SIZE = 200;
const MENU_GAP = 8;
const FALLBACK_WIDTH = 312;
const FALLBACK_HEIGHT = 430;

/** Paints the hue/saturation disc once: angle is hue, distance from the centre is saturation. */
function drawWheel(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const image = ctx.createImageData(WHEEL_SIZE, WHEEL_SIZE);
  const data = image.data;
  const radius = WHEEL_SIZE / 2;
  for (let y = 0; y < WHEEL_SIZE; y += 1) {
    for (let x = 0; x < WHEEL_SIZE; x += 1) {
      const dx = x + 0.5 - radius;
      const dy = y + 0.5 - radius;
      const dist = Math.hypot(dx, dy);
      const offset = (y * WHEEL_SIZE + x) * 4;
      if (dist > radius) {
        data[offset + 3] = 0;
        continue;
      }
      const hue = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
      const sat = Math.min(1, dist / radius);
      const { r, g, b } = hsvToRgb(hue, sat, 1);
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = Math.round(Math.min(1, radius - dist) * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
}

/**
 * App-style popover under the custom colour button: a hue/saturation wheel,
 * a brightness slider, fixed presets and recent colours. It uses fixed
 * positioning so opening it never moves the page, and stays inside the
 * viewport on phones. Picking a preset or a recent colour applies at once;
 * the wheel applies with "Use colour".
 */
export function ColourMenu({ id, anchorRef, activeLabel, recent, onPick }: ColourMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef<number | null>(null);
  const [draft, setDraft] = useState<DraftHsv>({ h: 12, s: 0.85, v: 0.85 });
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  const preview = hsvToHex(draft.h, draft.s, draft.v);

  useEffect(() => {
    if (canvasRef.current) drawWheel(canvasRef.current);
  }, []);

  useEffect(() => {
    menuRef.current?.focus({ preventScroll: true });
  }, []);

  const place = useCallback(() => {
    const anchor = anchorRef.current;
    const menu = menuRef.current;
    if (!anchor || !menu) return;
    const button = anchor.getBoundingClientRect();
    const box = menu.getBoundingClientRect();
    const width = box.width || FALLBACK_WIDTH;
    const height = box.height || FALLBACK_HEIGHT;
    const viewWidth = window.innerWidth;
    const viewHeight = window.innerHeight;
    let left = button.right - width;
    left = Math.min(Math.max(MENU_GAP, left), Math.max(MENU_GAP, viewWidth - width - MENU_GAP));
    let top = button.bottom + MENU_GAP;
    if (top + height > viewHeight - MENU_GAP) {
      top = Math.max(MENU_GAP, viewHeight - height - MENU_GAP);
    }
    setPosition({ left: Math.round(left), top: Math.round(top) });
  }, [anchorRef]);

  useLayoutEffect(() => {
    place();
  }, [place]);

  useEffect(() => {
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [place]);

  const updateFromPointer = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const fx = (event.clientX - rect.left) / rect.width - 0.5;
    const fy = (event.clientY - rect.top) / rect.height - 0.5;
    const radius = 0.5;
    const dist = Math.min(radius, Math.hypot(fx, fy));
    const hue = ((Math.atan2(fy, fx) * 180) / Math.PI + 360) % 360;
    setDraft((current) => ({ ...current, h: hue, s: dist / radius }));
  };

  const onWheelDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    draggingRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is optional; dragging still works inside the wheel.
    }
    updateFromPointer(event);
  };

  const onWheelMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (draggingRef.current !== event.pointerId) return;
    event.preventDefault();
    updateFromPointer(event);
  };

  const onWheelUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (draggingRef.current === event.pointerId) draggingRef.current = null;
  };

  return (
    <div
      ref={menuRef}
      id={id}
      className="colour-menu"
      role="dialog"
      aria-label="Custom colour"
      tabIndex={-1}
      style={{
        left: position ? position.left : 0,
        top: position ? position.top : 0,
        visibility: position ? 'visible' : 'hidden',
      }}
    >
      <div className="colour-menu-head">
        <p className="colour-menu-title">Custom colour</p>
        <span className="colour-menu-target">{activeLabel}</span>
      </div>

      <canvas
        ref={canvasRef}
        width={WHEEL_SIZE}
        height={WHEEL_SIZE}
        className="colour-wheel"
        data-testid="colour-wheel"
        aria-label="Colour wheel: click or drag to choose hue and saturation"
        onPointerDown={onWheelDown}
        onPointerMove={onWheelMove}
        onPointerUp={onWheelUp}
        onPointerCancel={onWheelUp}
      />

      <div className="colour-brightness">
        <label htmlFor={`${id}-brightness`}>Brightness</label>
        <input
          id={`${id}-brightness`}
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(draft.v * 100)}
          onChange={(event) =>
            setDraft((current) => ({ ...current, v: Number(event.target.value) / 100 }))
          }
        />
        <span className="colour-hex" aria-hidden="true">
          {Math.round(draft.v * 100)}%
        </span>
      </div>

      <div className="colour-use-row">
        <span className="colour-preview">
          <span
            className="colour-preview-chip"
            style={{ background: preview }}
            aria-hidden="true"
            data-testid="colour-preview-chip"
          />
          <span className="colour-hex" data-testid="colour-preview">
            {preview}
          </span>
        </span>
        <button
          type="button"
          className="btn btn-primary btn-small"
          data-testid="colour-use"
          onClick={() => onPick(preview)}
        >
          Use colour
        </button>
      </div>

      <div className="colour-menu-section">
        <p className="colour-menu-label">Presets</p>
        <div className="colour-menu-row" role="group" aria-label="Presets">
          {COLOUR_PRESETS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              className="swatch"
              style={{ '--swatch': preset.value } as CSSProperties}
              aria-label={`Preset: ${preset.name}`}
              title={preset.name}
              data-testid={`preset-${preset.name.toLowerCase()}`}
              onClick={() => onPick(preset.value)}
            />
          ))}
        </div>
      </div>

      <div className="colour-menu-section">
        <p className="colour-menu-label">
          Recent{recent.length > 0 ? ` (${Math.min(recent.length, RECENT_COLOUR_LIMIT)})` : ''}
        </p>
        {recent.length === 0 ? (
          <p className="colour-empty" data-testid="colour-empty">
            Colours you pick here show up in this row.
          </p>
        ) : (
          <div className="colour-menu-row colour-recent" role="group" aria-label="Recent colours">
            {recent.map((value) => (
              <button
                key={value}
                type="button"
                className="swatch"
                style={{ '--swatch': value } as CSSProperties}
                aria-label={`Recent colour ${value}`}
                title={`Recent: ${value}`}
                data-testid={`recent-${value.slice(1)}`}
                onClick={() => onPick(value)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
