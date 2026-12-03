import { ARENA_H, INK_COLORS, MAX_LIVES, WELL_CORE, WISP_RADIUS, WORLD_W, type LevelSpec, type PowerKind } from './config';
import { EMPTY, type ContactOut, type Grid } from './grid';
import { randRange, shuffle } from './math';

export type WispKind = 'normal' | 'hunter' | 'eater';

export interface Wisp {
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  r: number;
  speed: number;
  def: number; // squash amount (spring)
  defV: number;
  defX: number; // squash axis
  defY: number;
  seed: number;
  born: number;
  popAt: number; // > 0 while scheduled to pop at level clear
  hot: number; // flash after breaking a trail
  kind: WispKind;
  biteCd: number; // eater: seconds until it can bite again
  hunting: number; // hunter: 0..1 how locked-on it is (for visuals)
  kick: number; // seconds left of a knock or bumper fling (speed decays slowly)
  color: number; // ink colour it wears: sealing it in with this colour pops it (0 = none)
}

export interface PowerOrb {
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  kind: PowerKind;
  born: number;
  seed: number;
  claimAt: number; // < 0 while free
}

export const ORB_RADIUS = 13;

export interface Peg {
  x: number;
  y: number;
  r: number;
  flash: number;
  wob: number;
  wobV: number;
  born: number;
  absorbedAt: number; // < 0 while alive; otherwise the time it pops
  popped: boolean;
  // drifters move on an elliptical orbit (orbitR = 0 for static pegs)
  px: number;
  py: number;
  ox: number;
  oy: number;
  orbitR: number;
  orbitW: number;
  phase: number;
  bumper: boolean; // springy: flings wisps, pays out when the shot hits it
}

/** A bar rotating about its centre. Shots and wisps bounce off it. */
export interface Spinner {
  x: number;
  y: number;
  len: number; // half length
  angle: number;
  pa: number; // previous angle (render interpolation)
  w: number; // rad/s
  flash: number;
  born: number;
  absorbedAt: number;
  popped: boolean;
}

/** A gravity well: bends shots passing nearby, pulls wisps, solid core. */
export interface Well {
  x: number;
  y: number;
  flash: number;
  seed: number;
  born: number;
  absorbedAt: number;
  popped: boolean;
}

export interface LevelGenContext {
  level: number;
  spec: LevelSpec;
  grid: Grid;
  t: number;
  lives: number;
  rand: () => number;
}

export interface GeneratedLevel {
  pegs: Peg[];
  spinners: Spinner[];
  wells: Well[];
  wisps: Wisp[];
  orbs: PowerOrb[];
  levelColors: number[];
}

/** True if a circle at (x, y) of radius r would crowd an obstacle (by `gap`). */
export function isBlocked(
  x: number,
  y: number,
  r: number,
  gap: number,
  pegs: readonly Peg[],
  spinners: readonly Spinner[],
  wells: readonly Well[],
): boolean {
  for (const p of pegs) if (Math.hypot(p.x - x, p.y - y) < p.r + r + gap) return true;
  for (const sp of spinners) if (Math.hypot(sp.x - x, sp.y - y) < sp.len + r + gap) return true;
  for (const w of wells) if (Math.hypot(w.x - x, w.y - y) < WELL_CORE + 40 + r + gap) return true;
  return false;
}

/** Choose a power orb kind for the current level and life count. */
export function pickPowerKind(level: number, lives: number, rand: () => number): PowerKind {
  const roll = rand();
  if (level <= 3) {
    if (roll < 0.42) return 'freeze';
    if (roll < 0.84 || lives >= MAX_LIVES) return 'harden';
    return 'drop';
  }
  // Level 4+: phase in prism (~16%), quickdry (~16%), blot (~14%), scaling the original three proportionally.
  if (roll < 0.16) return 'prism';
  if (roll < 0.32) return 'quickdry';
  if (roll < 0.46) return 'blot';
  if (roll < 0.68) return 'freeze';
  if (roll < 0.9 || lives >= MAX_LIVES) return 'harden';
  return 'drop';
}

/** Find an open spot for a power orb, relaxing spacing once if the board is crowded. */
export function createOrb(
  grid: Grid,
  pegs: readonly Peg[],
  spinners: readonly Spinner[],
  wells: readonly Well[],
  level: number,
  lives: number,
  born: number,
  rand: () => number,
): PowerOrb | null {
  const contact: ContactOut = { nx: 0, ny: 0 };
  const passes: readonly [number, number, number][] = [
    [300, 20, 14],
    [200, 10, 6],
  ];
  for (const [limit, gap, wallMargin] of passes) {
    for (let k = 0; k < limit; k++) {
      const x = randRange(50, WORLD_W - 50, rand);
      const y = randRange(60, ARENA_H - 160, rand);
      if (grid.stateAt(x, y) !== EMPTY || grid.contact(x, y, ORB_RADIUS + wallMargin, contact)) continue;
      if (isBlocked(x, y, ORB_RADIUS, gap, pegs, spinners, wells)) continue;
      const kind = pickPowerKind(level, lives, rand);
      const a = randRange(0, Math.PI * 2, rand);
      return {
        x,
        y,
        px: x,
        py: y,
        vx: Math.cos(a) * 28,
        vy: Math.sin(a) * 28,
        kind,
        born,
        seed: randRange(0, 100, rand),
        claimAt: -1,
      };
    }
  }
  return null;
}

/** Generate obstacles, wisps, colours, initial orbs, and post-L10 archetype terrain deterministically. */
export function generateLevel(ctx: LevelGenContext): GeneratedLevel {
  const { level, spec, grid, t, lives, rand } = ctx;
  const contact: ContactOut = { nx: 0, ny: 0 };

  // Unbiased Fisher-Yates subset of inks in play this level.
  const levelColors = shuffle(INK_COLORS, rand).slice(0, spec.colors);

  // Post-Level-10 themed board archetypes (Levels 1-10 are always 'open').
  if (spec.archetype === 'island') {
    grid.stampSolid(WORLD_W * 0.5, ARENA_H * 0.42, 34, t, 0);
  } else if (spec.archetype === 'twins') {
    grid.stampSolid(WORLD_W * 0.3, ARENA_H * 0.42, 26, t, 0);
    grid.stampSolid(WORLD_W * 0.7, ARENA_H * 0.42, 26, t, 0);
  }

  let plainPegs = spec.pegs;
  let bumpers = spec.bumpers;
  let drifters = spec.drifters;
  if (spec.archetype === 'pinball' && plainPegs > 1) {
    bumpers += 1;
    plainPegs -= 1;
    drifters = Math.min(drifters, plainPegs);
  }

  const wells: Well[] = [];
  const spinners: Spinner[] = [];
  const pegs: Peg[] = [];
  const wisps: Wisp[] = [];
  const orbs: PowerOrb[] = [];

  const solidBlocked = (x: number, y: number, r: number) => grid.stateAt(x, y) !== EMPTY || grid.contact(x, y, r, contact);

  // Gravity wells first: they need the most room.
  const wellMinX = spec.archetype === 'slingshot' ? WORLD_W * 0.32 : 120;
  const wellMaxX = spec.archetype === 'slingshot' ? WORLD_W * 0.68 : WORLD_W - 120;
  const wellMinY = spec.archetype === 'slingshot' ? 170 : 150;
  const wellMaxY = spec.archetype === 'slingshot' ? ARENA_H - 350 : ARENA_H - 330;

  for (const [limit, gap] of [
    [2000, 150],
    [500, 75],
  ] as const) {
    let guard = 0;
    while (wells.length < spec.wells && guard++ < limit) {
      const x = randRange(wellMinX, wellMaxX, rand);
      const y = randRange(wellMinY, wellMaxY, rand);
      if (solidBlocked(x, y, WELL_CORE + 12)) continue;
      if (isBlocked(x, y, WELL_CORE, gap, pegs, spinners, wells)) continue;
      wells.push({
        x,
        y,
        flash: 0,
        seed: randRange(0, 100, rand),
        born: t + 0.3 + wells.length * 0.1,
        absorbedAt: -1,
        popped: false,
      });
    }
  }

  // Spinners next.
  for (const [limit, gap] of [
    [2000, 50],
    [500, 25],
  ] as const) {
    let guard = 0;
    while (spinners.length < spec.spinners && guard++ < limit) {
      const len = randRange(40, 56, rand);
      const x = randRange(len + 40, WORLD_W - len - 40, rand);
      const y = randRange(110, ARENA_H - 270, rand);
      if (solidBlocked(x, y, len + 8)) continue;
      if (isBlocked(x, y, len, gap, pegs, spinners, wells)) continue;
      const a = randRange(0, Math.PI, rand);
      spinners.push({
        x,
        y,
        len,
        angle: a,
        pa: a,
        w: randRange(0.6, 1.1, rand) * (rand() < 0.5 ? -1 : 1),
        flash: 0,
        born: t + 0.35 + spinners.length * 0.08,
        absorbedAt: -1,
        popped: false,
      });
    }
  }

  // Pegs (including drifters), then bumpers: spread out, away from launcher zone and walls.
  const roundTotal = plainPegs + bumpers;
  for (const [limit, gap] of [
    [2000, 80],
    [500, 40],
  ] as const) {
    let guard = 0;
    while (pegs.length < roundTotal && guard++ < limit) {
      const bumper = pegs.length >= plainPegs;
      const baseR = bumper ? randRange(15, 19, rand) : randRange(12, 22, rand);
      const x = randRange(60, WORLD_W - 60, rand);
      const y = randRange(70, ARENA_H - 230, rand);
      const drift = !bumper && pegs.length < drifters;
      const r = drift ? baseR * 0.85 : baseR;
      const orbitR = drift ? randRange(30, 60, rand) : 0;
      if (drift && (x - orbitR < 50 || x + orbitR > WORLD_W - 50 || y - orbitR * 0.6 < 60)) continue;
      const phase = randRange(0, Math.PI * 2, rand);
      const ix = orbitR > 0 ? x + Math.cos(phase) * orbitR : x;
      const iy = orbitR > 0 ? y + Math.sin(phase) * orbitR * 0.6 : y;
      if (solidBlocked(x, y, r + 6) || (orbitR > 0 && solidBlocked(ix, iy, r + 6))) continue;
      if (isBlocked(x, y, baseR, gap, pegs, spinners, wells)) continue;
      pegs.push({
        x: ix,
        y: iy,
        r,
        flash: 0,
        wob: 0,
        wobV: 0,
        born: t + 0.3 + pegs.length * 0.07,
        absorbedAt: -1,
        popped: false,
        px: ix,
        py: iy,
        ox: x,
        oy: y,
        orbitR,
        orbitW: drift ? randRange(0.5, 0.9, rand) * (rand() < 0.5 ? -1 : 1) : 0,
        phase,
        bumper,
      });
    }
  }

  // Wisps: in the upper part of the board.
  for (const [limit, gap, wispGap] of [
    [2000, 20, WISP_RADIUS * 4],
    [500, 10, WISP_RADIUS * 2],
  ] as const) {
    let guard = 0;
    while (wisps.length < spec.wisps && guard++ < limit) {
      const x = randRange(60, WORLD_W - 60, rand);
      const y = randRange(60, ARENA_H * 0.6, rand);
      if (solidBlocked(x, y, WISP_RADIUS + 6)) continue;
      if (isBlocked(x, y, WISP_RADIUS, gap, pegs, spinners, wells)) continue;
      if (wisps.some((w) => Math.hypot(w.x - x, w.y - y) < wispGap)) continue;
      const a = randRange(0, Math.PI * 2, rand);
      const idx = wisps.length;
      const kind: WispKind = idx < spec.hunters ? 'hunter' : idx < spec.hunters + spec.eaters ? 'eater' : 'normal';
      const s = spec.wispSpeed * randRange(0.9, 1.1, rand) * (kind === 'eater' ? 0.8 : 1);
      wisps.push({
        kind,
        // deal colours round-robin so wisps differ while colours last
        color: levelColors[idx % levelColors.length] ?? 1,
        biteCd: 1,
        hunting: 0,
        kick: 0,
        x,
        y,
        px: x,
        py: y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        r: kind === 'eater' ? WISP_RADIUS + 2 : WISP_RADIUS,
        speed: s,
        def: 0,
        defV: 0,
        defX: 1,
        defY: 0,
        seed: rand() * 100,
        born: t + 0.6 + wisps.length * 0.12,
        popAt: -1,
        hot: 0,
      });
    }
  }

  for (let i = 0; i < spec.powerups; i++) {
    const orb = createOrb(grid, pegs, spinners, wells, level, lives, t + 1.4 + i * 0.5, rand);
    if (orb) orbs.push(orb);
  }

  return { pegs, spinners, wells, wisps, orbs, levelColors };
}
