import { afterEach, describe, expect, it } from 'vitest';
import {
  DARK_PALETTE,
  INK_COLORS,
  LIGHT_PALETTE,
  PALETTE,
  PAPER,
  currentTheme,
  displayColor,
  inkOnPaper,
  paletteFor,
  setPaletteTheme,
} from '../src/config';

afterEach(() => setPaletteTheme('dark'));

const lum = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

describe('themes', () => {
  it('looks up the palette per theme', () => {
    expect(paletteFor('dark')).toBe(DARK_PALETTE);
    expect(paletteFor('light')).toBe(LIGHT_PALETTE);
    expect(LIGHT_PALETTE.length).toBe(DARK_PALETTE.length);
  });

  it('swaps the live palette in place, so held references follow', () => {
    const coral = PALETTE[1];
    setPaletteTheme('light');
    expect(currentTheme()).toBe('light');
    expect(PALETTE[1]).toBe(coral);
    expect([...PALETTE[1]]).toEqual([...LIGHT_PALETTE[1]]);
    setPaletteTheme('dark');
    expect([...PALETTE[1]]).toEqual([...DARK_PALETTE[1]]);
  });

  it('empty scene shows bare paper; light inks are dark on it', () => {
    expect(inkOnPaper([0, 0, 0])).toEqual([...PAPER]);
    for (const i of INK_COLORS) expect(lum(displayColor(i, 'light'))).toBeLessThan(lum(PAPER) * 0.45);
  });

  it('keeps every pair of inks clearly apart in both themes', () => {
    for (const t of ['dark', 'light'] as const)
      for (const a of INK_COLORS)
        for (const b of INK_COLORS) {
          if (a >= b) continue;
          const ca = displayColor(a, t);
          const cb = displayColor(b, t);
          const d = Math.hypot(ca[0] - cb[0], ca[1] - cb[1], ca[2] - cb[2]);
          expect(d, `${t} ${a} vs ${b}`).toBeGreaterThan(0.15);
        }
  });
});
