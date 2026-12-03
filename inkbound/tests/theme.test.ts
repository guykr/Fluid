import { afterEach, describe, expect, it } from 'vitest';
import {
  DARK_PALETTE,
  INK_COLORS,
  INK_SHAPES,
  LIGHT_PALETTE,
  PALETTE,
  PAPER,
  POWER_COLORS,
  type PowerKind,
  cssColor,
  currentTheme,
  dailyDateKey,
  dailySeed,
  displayColor,
  inkOnPaper,
  levelSpec,
  paletteFor,
  rgbTuple,
  setPaletteTheme,
} from '../src/config';
import { randRange, rng, shuffle } from '../src/math';

afterEach(() => setPaletteTheme('dark'));

const lum = (c: readonly [number, number, number]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

describe('themes', () => {
  it('looks up the palette per theme', () => {
    expect(paletteFor('dark')).toBe(DARK_PALETTE);
    expect(paletteFor('light')).toBe(LIGHT_PALETTE);
    expect(LIGHT_PALETTE.length).toBe(DARK_PALETTE.length);
  });

  it('swaps the live palette in place, so held references follow', () => {
    const coral = PALETTE[1]!;
    setPaletteTheme('light');
    expect(currentTheme()).toBe('light');
    expect(PALETTE[1]).toBe(coral);
    expect([...PALETTE[1]!]).toEqual([...LIGHT_PALETTE[1]!]);
    setPaletteTheme('dark');
    expect([...PALETTE[1]!]).toEqual([...DARK_PALETTE[1]!]);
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

  it('formats rgbTuple from displayColor and matches cssColor channels', () => {
    setPaletteTheme('dark');
    expect(rgbTuple(3)).toBe('56, 230, 163');
    for (const t of ['dark', 'light'] as const) {
      setPaletteTheme(t);
      for (const i of INK_COLORS) {
        const tuple = rgbTuple(i);
        expect(tuple).toMatch(/^\d+, \d+, \d+$/);
        expect(cssColor(i, 0.5)).toBe(`rgba(${tuple.replaceAll(', ', ',')},0.5)`);
      }
    }
  });

  it('defines distinct colorblind shapes and powerup colors', () => {
    const shapes = INK_COLORS.map((i) => INK_SHAPES[i]);
    expect(shapes.every((s) => !!s && s.length > 0)).toBe(true);
    expect(new Set(shapes).size).toBe(INK_COLORS.length);

    const kinds: PowerKind[] = ['freeze', 'harden', 'drop', 'prism', 'quickdry', 'blot'];
    for (let i = 0; i < kinds.length; i++) {
      for (let j = i + 1; j < kinds.length; j++) {
        const a = POWER_COLORS[kinds[i]!];
        const b = POWER_COLORS[kinds[j]!];
        expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), `${kinds[i]} vs ${kinds[j]}`).toBeGreaterThan(0.2);
      }
    }
  });
});

describe('daily seeds and math helpers', () => {
  it('dailyDateKey formats UTC YYYY-MM-DD and dailySeed is deterministic non-zero uint32', () => {
    const key = dailyDateKey(new Date('2026-12-03T23:59:59Z'));
    expect(key).toBe('2026-12-03');

    const s1 = dailySeed('2026-12-03');
    const s2 = dailySeed('2026-12-03');
    const s3 = dailySeed('2026-12-04');
    expect(s1).toBe(s2);
    expect(s1).not.toBe(s3);
    for (const seed of [s1, s3, dailySeed('1970-01-01'), dailySeed('2099-12-31')]) {
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThan(0);
      expect(seed).toBeLessThanOrEqual(0xffffffff);
    }
  });

  it('shuffle does not mutate input and produces roughly unbiased permutations', () => {
    const src = [1, 2, 3, 4] as const;
    const orig = [...src];
    const rand = rng(42);
    const once = shuffle(src, rand);
    expect(once).not.toBe(src);
    expect([...src]).toEqual(orig);
    expect([...once].sort((a, b) => a - b)).toEqual(orig);

    // Check uniformity across all 3! = 6 permutations of [0, 1, 2]
    const counts = new Map<string, number>();
    const trials = 6000;
    for (let i = 0; i < trials; i++) {
      const k = shuffle([0, 1, 2], rand).join(',');
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    expect(counts.size).toBe(6);
    for (const c of counts.values()) {
      expect(c).toBeGreaterThan(850);
      expect(c).toBeLessThan(1150);
    }

    // randRange stays within [a, b)
    for (let i = 0; i < 100; i++) {
      const v = randRange(10, 20, rand);
      expect(v).toBeGreaterThanOrEqual(10);
      expect(v).toBeLessThan(20);
    }
  });
});

describe('level archetypes', () => {
  it('keeps levels 1-10 open and cycles themed archetypes from level 11 onward', () => {
    for (let l = 1; l <= 10; l++) {
      expect(levelSpec(l).archetype, `level ${l}`).toBe('open');
    }
    const later = Array.from({ length: 16 }, (_, i) => levelSpec(11 + i).archetype);
    const seen = new Set(later);
    expect(seen).toEqual(new Set(['open', 'island', 'twins', 'pinball', 'slingshot']));
  });
});
