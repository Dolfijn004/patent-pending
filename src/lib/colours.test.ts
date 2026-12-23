import { describe, expect, it } from 'vitest';
import {
  COLOUR_PRESETS,
  RECENT_COLOUR_LIMIT,
  addRecentColour,
  hsvToHex,
  hsvToRgb,
  normalizeHex,
} from './colours';
import { hexToRgb } from './drawing';

describe('colour presets', () => {
  it('offers ten named presets with valid hex colours', () => {
    expect(COLOUR_PRESETS).toHaveLength(10);
    for (const preset of COLOUR_PRESETS) {
      expect(preset.name.length).toBeGreaterThan(0);
      expect(normalizeHex(preset.value)).toBe(preset.value);
      expect(hexToRgb(preset.value)).not.toBeNull();
    }
    expect(new Set(COLOUR_PRESETS.map((preset) => preset.value)).size).toBe(COLOUR_PRESETS.length);
  });
});

describe('hex normalisation', () => {
  it('accepts short and long hex strings with or without a hash', () => {
    expect(normalizeHex('#ABC')).toBe('#aabbcc');
    expect(normalizeHex('FF6B35')).toBe('#ff6b35');
    expect(normalizeHex('  #123456  ')).toBe('#123456');
  });

  it('rejects values that are not hex colours', () => {
    expect(normalizeHex('red')).toBeNull();
    expect(normalizeHex('#12345')).toBeNull();
    expect(normalizeHex('#1234567')).toBeNull();
    expect(normalizeHex('')).toBeNull();
  });
});

describe('HSV colour wheel maths', () => {
  it('converts primary hues at full saturation and brightness', () => {
    expect(hsvToHex(0, 1, 1)).toBe('#ff0000');
    expect(hsvToHex(60, 1, 1)).toBe('#ffff00');
    expect(hsvToHex(120, 1, 1)).toBe('#00ff00');
    expect(hsvToHex(180, 1, 1)).toBe('#00ffff');
    expect(hsvToHex(240, 1, 1)).toBe('#0000ff');
    expect(hsvToHex(300, 1, 1)).toBe('#ff00ff');
  });

  it('wraps hue, clamps channels and handles greys and black', () => {
    expect(hsvToHex(360, 1, 1)).toBe('#ff0000');
    expect(hsvToHex(-120, 1, 1)).toBe('#0000ff');
    expect(hsvToHex(0, 0, 1)).toBe('#ffffff');
    expect(hsvToHex(200, 0, 0.5)).toBe('#808080');
    expect(hsvToHex(95, 1, 0)).toBe('#000000');
    expect(hsvToHex(0, 2, 2)).toBe('#ff0000');
    expect(hsvToRgb(0, -1, 1)).toEqual({ r: 255, g: 255, b: 255 });
  });

  it('gets lighter as brightness rises and duller as saturation drops', () => {
    const dark = hsvToRgb(12, 0.85, 0.3);
    const bright = hsvToRgb(12, 0.85, 0.9);
    const pale = hsvToRgb(12, 0.2, 0.9);
    expect(bright.r).toBeGreaterThan(dark.r);
    expect(bright.g).toBeGreaterThan(dark.g);
    expect(bright.b).toBeGreaterThan(dark.b);
    expect(pale.g).toBeGreaterThan(bright.g);
    expect(pale.b).toBeGreaterThan(bright.b);
  });
});

describe('recent colour history', () => {
  it('puts the newest colour first without changing the old list', () => {
    const start = ['#ff6b35', '#4cc9f0'];
    expect(addRecentColour(start, '#123456')).toEqual(['#123456', '#ff6b35', '#4cc9f0']);
    expect(start).toEqual(['#ff6b35', '#4cc9f0']);
    expect(addRecentColour([], '#abc')).toEqual(['#aabbcc']);
  });

  it('moves a repeated colour to the front without duplicates', () => {
    const recent = ['#123456', '#ff6b35', '#4cc9f0'];
    expect(addRecentColour(recent, '#FF6B35')).toEqual(['#ff6b35', '#123456', '#4cc9f0']);
    expect(addRecentColour(recent, '#ff6b35')).toHaveLength(3);
  });

  it('keeps at most ten colours and drops the oldest', () => {
    let recent: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      recent = addRecentColour(recent, `#0000${i.toString(16).padStart(2, '0')}`);
    }
    expect(RECENT_COLOUR_LIMIT).toBe(10);
    expect(recent).toHaveLength(10);
    expect(recent[0]).toBe('#00000b');
    expect(recent[9]).toBe('#000002');
    expect(recent).not.toContain('#000000');
    expect(recent).not.toContain('#000001');
  });

  it('honours a custom limit', () => {
    expect(addRecentColour(['#111111', '#222222'], '#333333', 2)).toEqual(['#333333', '#111111']);
  });
});
