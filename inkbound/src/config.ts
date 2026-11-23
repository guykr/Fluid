// World layout (logical units). The arena is a portrait board, with a
// launcher bay underneath it.
export const WORLD_W = 600;
export const ARENA_H = 900;
export const BAY_H = 96;
export const WORLD_H = ARENA_H + BAY_H;

// Territory grid
export const CELL = 5;
export const GW = WORLD_W / CELL; // 120
export const GH = ARENA_H / CELL; // 180
export const BORDER = 2; // border thickness in cells

// Simulation
export const STEP = 1 / 120;

// Ink shot
export const SHOT_SPEED = 1150;
export const SHOT_RADIUS = 7; // visual radius
export const SHOT_COLLIDE = 3; // physical radius against territory
export const TRAIL_STAMP = 6.5; // radius of wet ink laid behind the shot
export const MAX_BOUNCES = 3;
export const SHOT_MAX_AGE = 7;

// Wisps
export const WISP_RADIUS = 13;

// Territory reveal (seconds per cell of distance from the sealing line)
export const REVEAL_PER_CELL = 0.0095;

// Launcher
export const LAUNCHER_Y = ARENA_H - BORDER * CELL;
export const LAUNCHER_MIN_X = 34;
export const LAUNCHER_MAX_X = WORLD_W - 34;
export const MIN_AIM = 0.14; // radians above horizontal

export type RGB = [number, number, number];

// Palette index 0 is the neutral border jelly.
export const PALETTE: RGB[] = [
  [0.2, 0.22, 0.38], // border slate
  [1.0, 0.34, 0.44], // coral
  [1.0, 0.7, 0.26], // amber
  [0.22, 0.9, 0.64], // mint
  [0.28, 0.72, 1.0], // sky
  [0.68, 0.46, 1.0], // violet
];
export const INK_COLORS = [1, 2, 3, 4, 5];

export function cssColor(idx: number, alpha = 1): string {
  const c = PALETTE[idx];
  return `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${alpha})`;
}

export interface LevelSpec {
  wisps: number;
  wispSpeed: number;
  pegs: number;
  target: number; // fraction of the interior to capture
}

export function levelSpec(level: number): LevelSpec {
  return {
    wisps: Math.min(1 + level, 10),
    wispSpeed: Math.min(125 + level * 13, 280),
    pegs: Math.min(2 + level, 10),
    target: Math.min(0.75 + (level - 1) * 0.015, 0.86),
  };
}
