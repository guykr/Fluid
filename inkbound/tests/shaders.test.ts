import { describe, expect, it } from 'vitest';
import {
  BACKGROUND_FS,
  BLUR_FS,
  BRIGHT_FS,
  COMPOSITE_FS,
  FULLSCREEN_VS,
  SPRITE_FS,
  SPRITE_VS,
  TERRAIN_FS,
  TERRAIN_VS,
} from '../src/shaders';

const ALL_SHADERS: Record<string, string> = {
  FULLSCREEN_VS,
  BACKGROUND_FS,
  TERRAIN_VS,
  TERRAIN_FS,
  SPRITE_VS,
  SPRITE_FS,
  BRIGHT_FS,
  BLUR_FS,
  COMPOSITE_FS,
};

/** Strip single-line and block GLSL comments before structural checks. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

/** Extract the body of a braced block starting at the first `{` after `anchorIdx`. */
function extractBlock(src: string, anchorIdx: number): string {
  const start = src.indexOf('{', anchorIdx);
  if (start < 0) return '';
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return '';
}

describe('shader assembly and syntax contracts', () => {
  it('starts every exported shader with #version 300 es on line 1', () => {
    for (const [name, src] of Object.entries(ALL_SHADERS)) {
      expect(src.startsWith('#version 300 es\n'), `${name} header`).toBe(true);
    }
  });

  it('contains no </script tags or unresolved #include markers', () => {
    for (const [name, src] of Object.entries(ALL_SHADERS)) {
      expect(src.toLowerCase(), `${name} script safety`).not.toContain('</script');
      expect(src, `${name} unresolved include`).not.toContain('#include');
    }
  });

  it('has balanced braces, parentheses, and brackets in every shader', () => {
    for (const [name, raw] of Object.entries(ALL_SHADERS)) {
      const src = stripComments(raw);
      let braces = 0;
      let parens = 0;
      let brackets = 0;
      for (const ch of src) {
        if (ch === '{') braces++;
        else if (ch === '}') braces--;
        else if (ch === '(') parens++;
        else if (ch === ')') parens--;
        else if (ch === '[') brackets++;
        else if (ch === ']') brackets--;
        expect(braces, `${name} brace underflow`).toBeGreaterThanOrEqual(0);
        expect(parens, `${name} paren underflow`).toBeGreaterThanOrEqual(0);
        expect(brackets, `${name} bracket underflow`).toBeGreaterThanOrEqual(0);
      }
      expect(braces, `${name} braces`).toBe(0);
      expect(parens, `${name} parens`).toBe(0);
      expect(brackets, `${name} brackets`).toBe(0);
    }
  });

  it('has no duplicate uniform declarations within any shader', () => {
    for (const [name, raw] of Object.entries(ALL_SHADERS)) {
      const src = stripComments(raw);
      const seen = new Set<string>();
      for (const m of src.matchAll(/\buniform\s+\w+\s+(\w+)/g)) {
        const uName = m[1];
        if (!uName) continue;
        expect(seen.has(uName), `${name} duplicate uniform ${uName}`).toBe(false);
        seen.add(uName);
      }
    }
  });
});

describe('Light-mode fixes and GPU optimization invariants', () => {
  it('COMPOSITE_FS skips uBloom/uBloom2 fetches in Light mode and flashes toward warm paper', () => {
    const src = stripComments(COMPOSITE_FS);
    const lightIdx = src.indexOf('if (uLight > 0.5)');
    expect(lightIdx).toBeGreaterThan(0);

    const lightBlock = extractBlock(src, lightIdx);
    expect(lightBlock).toContain('return;');
    expect(lightBlock).not.toContain('uBloom');
    expect(lightBlock).not.toContain('uBloom2');
    // Light flash mixes toward bright cream/white instead of adding to ink density
    expect(lightBlock).toContain('uFlash');
    expect(lightBlock).toMatch(/mix\s*\(\s*col\s*,\s*vec3\s*\(\s*1\.0/);

    // No bloom texture fetch appears before the Light-mode early-return block
    const beforeLight = src.slice(0, lightIdx);
    expect(beforeLight).not.toMatch(/texture\s*\(\s*uBloom/);
    const afterLight = src.slice(lightIdx + lightBlock.length);
    expect(afterLight).toMatch(/texture\s*\(\s*uBloom\b/);
    expect(afterLight).toMatch(/texture\s*\(\s*uBloom2\b/);
  });

  it('TERRAIN_FS uses the 1-tap bit-0 seam fast path, decodes 7-bit drip age, and fixes Light wipe rim', () => {
    const src = stripComments(TERRAIN_FS);
    const inkAtIdx = src.indexOf('vec3 inkAt(');
    expect(inkAtIdx).toBeGreaterThan(0);
    const inkAtBlock = extractBlock(src, inkAtIdx);
    expect(inkAtBlock).toMatch(/bits\s*&\s*1/);
    expect(inkAtBlock).toMatch(/\/\s*127\.0/);

    // Dark-mode vein fbm is isolated from Light mode
    const darkBranchIdx = src.indexOf('if (uLight <= 0.5)');
    expect(darkBranchIdx).toBeGreaterThan(0);
    const darkBlock = extractBlock(src, darkBranchIdx);
    expect(darkBlock).toContain('fbm(');

    // Wipe rim distinguishes Light mode from Dark mode
    const wipeIdx = src.indexOf('if (uWipe.z > 0.5)');
    expect(wipeIdx).toBeGreaterThan(0);
    const wipeBlock = extractBlock(src, wipeIdx);
    expect(wipeBlock).toContain('if (uLight > 0.5)');

    // Settling wobble, reduced motion, ripple count, and curing meniscus are wired
    expect(src).toContain('uReducedMotion');
    expect(src).toContain('uRippleCount');
    expect(src).toMatch(/F\.r\s*>\s*0\.1\s*&&\s*F\.g\s*>\s*0\.1/);
  });

  it('SPRITE_FS fixes Light-mode gravity well core, cleans dead wisp math, fuses launcher border, and adds bay chips', () => {
    const src = stripComments(SPRITE_FS);

    // Gravity well (vKind == 10) handles Light mode with dark ink core + paper-white horizon
    const wellIdx = src.indexOf('vKind == 10');
    expect(wellIdx).toBeGreaterThan(0);
    const wellBlock = extractBlock(src, wellIdx);
    expect(wellBlock).toContain('if (uLight > 0.5)');
    expect(wellBlock).toContain('deepCore');

    // Wisp (vKind == 2) no longer computes dead overwritten `deep`/`rn`
    const wispIdx = src.indexOf('vKind == 2');
    expect(wispIdx).toBeGreaterThan(0);
    const wispBlock = extractBlock(src, wispIdx);
    expect(wispBlock).not.toContain('vec3 deep');
    expect(wispBlock).not.toContain('float rn');

    // Launcher drop (vKind == 7) perturbs dIn with border noise + overlap
    const dropIdx = src.indexOf('vKind == 7');
    expect(dropIdx).toBeGreaterThan(0);
    const dropBlock = extractBlock(src, dropIdx);
    expect(dropBlock).toContain('vPos / 5.0');
    expect(dropBlock).toContain('+ 1.5');

    // Liquid bay chip (vKind == 12) exists in both vertex and fragment shaders
    expect(src).toContain('vKind == 12');
    expect(stripComments(SPRITE_VS)).toContain('kind == 12');
  });

  it('BACKGROUND_FS skips fbm nebulae in Light mode and warps lattice around gravity wells', () => {
    const src = stripComments(BACKGROUND_FS);
    const lightIdx = src.indexOf('if (uLight > 0.5)');
    expect(lightIdx).toBeGreaterThan(0);
    const lightBlock = extractBlock(src, lightIdx);
    expect(lightBlock).toContain('return;');
    expect(lightBlock).not.toContain('fbm(');

    expect(src).toContain('uWells');
    expect(src).toContain('uWellCount');
    expect(src).toContain('uWispCount');
    expect(src).toContain('uRippleCount');
    expect(src).toContain('uReducedMotion');
  });
});
