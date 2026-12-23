/**
 * Pure helpers for the custom colour menu: fixed presets, HSV colour
 * conversion for the wheel and the recent-colour list.
 */

export interface ColourPreset {
  name: string;
  value: string;
}

/** Fixed swatches inside the colour menu, separate from the toolbar palette. */
export const COLOUR_PRESETS: ReadonlyArray<ColourPreset> = [
  { name: 'Sunset', value: '#ff6b35' },
  { name: 'Gold', value: '#ffd166' },
  { name: 'Lime', value: '#8ac926' },
  { name: 'Mint', value: '#06d6a0' },
  { name: 'Sky', value: '#4cc9f0' },
  { name: 'Ocean', value: '#118ab2' },
  { name: 'Indigo', value: '#5e60ce' },
  { name: 'Magenta', value: '#d946ef' },
  { name: 'Rose', value: '#ff4d6d' },
  { name: 'Cocoa', value: '#7f5539' },
];

/** How many recently chosen colours the menu keeps (newest first). */
export const RECENT_COLOUR_LIMIT = 10;

/** Normalises a hex colour to lower-case #rrggbb, or returns null for bad input. */
export function normalizeHex(value: string): string | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  let digits = match[1].toLowerCase();
  if (digits.length === 3) {
    digits = digits
      .split('')
      .map((part) => part + part)
      .join('');
  }
  return `#${digits}`;
}

export interface RgbChannels {
  r: number;
  g: number;
  b: number;
}

/** Converts HSV (hue 0-360, saturation 0-1, value 0-1) to 0-255 RGB channels. */
export function hsvToRgb(h: number, s: number, v: number): RgbChannels {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.min(1, Math.max(0, s));
  const val = Math.min(1, Math.max(0, v));
  const chroma = val * sat;
  const second = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const match = val - chroma;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) {
    r = chroma;
    g = second;
  } else if (hue < 120) {
    r = second;
    g = chroma;
  } else if (hue < 180) {
    g = chroma;
    b = second;
  } else if (hue < 240) {
    g = second;
    b = chroma;
  } else if (hue < 300) {
    r = second;
    b = chroma;
  } else {
    r = chroma;
    b = second;
  }
  return {
    r: Math.round((r + match) * 255),
    g: Math.round((g + match) * 255),
    b: Math.round((b + match) * 255),
  };
}

/** Converts HSV to a lower-case #rrggbb colour. */
export function hsvToHex(h: number, s: number, v: number): string {
  const { r, g, b } = hsvToRgb(h, s, v);
  const part = (channel: number) => channel.toString(16).padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

/**
 * Puts a colour in front of the recent list, without duplicates (compared
 * case-insensitively) and capped at `limit`. Does not change the input list.
 */
export function addRecentColour(
  recent: readonly string[],
  colour: string,
  limit = RECENT_COLOUR_LIMIT,
): string[] {
  const normalised = normalizeHex(colour) ?? colour.trim().toLowerCase();
  const rest = recent.filter((item) => item.toLowerCase() !== normalised);
  return [normalised, ...rest].slice(0, Math.max(1, limit));
}
