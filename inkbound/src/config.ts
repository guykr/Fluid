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
// Sealing a wisp in with ink of its own colour pops it.
export const POP_POINTS = 250;
// ...but only once it is trapped in a small pocket (fraction of the board's interior)
export const POP_POCKET = 0.25;
export const ALL_POPPED_BONUS = 1000;
export const QUEUE_MATCH = 0.6; // chance the ink queue deals a colour a live wisp wears

// A shot that strikes a wisp shoves it aside instead of splashing.
export const KNOCK_SPEED = 620; // launch speed of a knocked wisp
export const KNOCK_TIME = 0.7; // seconds before it settles back to cruising speed

// Obstacles
export const BUMPER_KICK = 520; // speed a bumper flings a wisp at
export const SPINNER_THICK = 6; // half thickness of a spinner bar
export const WELL_CORE = 11; // solid core radius
export const WELL_RANGE = 230; // pull radius
export const WELL_SHOT_PULL = 80; // bend of a shot's heading (rad * units / unit travelled)
export const WELL_WISP_PULL = 9e5; // wisp acceleration numerator

// Territory reveal (seconds per cell of distance from the sealing line)
export const REVEAL_PER_CELL = 0.0095;

// Launcher (it rides a rail around all four walls: see track.ts)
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
  wisps: number; // total wisps, including special kinds
  hunters: number; // wisps that chase wet ink
  eaters: number; // wisps that erode territory
  wispSpeed: number;
  pegs: number; // total round pegs, including drifters
  drifters: number; // pegs that move on slow orbits
  bumpers: number; // springy pegs that fling wisps and pay out on hits
  spinners: number; // rotating bars
  wells: number; // gravity wells that bend shots and pull wisps
  powerups: number; // orbs on the board at once (0 = none this level)
  colors: number; // ink colours in play (wisps wear them; the queue deals them)
  target: number; // fraction of the interior to capture
}

/**
 * Level 1 is a single wisp on an empty board. After that, one new idea per
 * level, friendliest first, while the pressure (wisp count, speed, target)
 * creeps up slowly. Hostile wisp kinds only arrive once the player has had
 * a few levels with the board-shaping tools.
 */
export function levelSpec(level: number): LevelSpec {
  return {
    wisps: Math.min(1 + Math.floor((level - 1) / 2), 9),
    hunters: level >= 6 ? Math.min(1 + Math.floor((level - 6) / 3), 3) : 0,
    eaters: level >= 8 ? Math.min(1 + Math.floor((level - 8) / 3), 2) : 0,
    wispSpeed: Math.min(105 + (level - 1) * 9, 250),
    pegs: level === 1 ? 0 : Math.min(1 + Math.floor(level / 2), 7),
    drifters: level >= 5 ? Math.min(1 + Math.floor((level - 5) / 2), 4) : 0,
    bumpers: level >= 4 ? Math.min(2 + Math.floor((level - 4) / 4), 3) : 0,
    spinners: level >= 7 ? Math.min(1 + Math.floor((level - 7) / 3), 3) : 0,
    wells: level >= 9 ? Math.min(1 + Math.floor((level - 9) / 4), 2) : 0,
    powerups: level >= 3 ? (level >= 5 ? 2 : 1) : 0,
    colors: Math.min(2 + Math.floor(level / 3), INK_COLORS.length),
    target: Math.min(0.7 + (level - 1) * 0.012, 0.85),
  };
}

/** First level each mechanic appears on, with the intro shown that level. */
export const INTROS: Record<number, { title: string; text: string }> = {
  1: { title: 'Match to pop', text: 'Trap a wisp in a small pocket with ink of its own color to pop it' },
  2: { title: 'Pegs', text: 'Shots bounce off pegs. Pegs you seal in pay +150' },
  3: { title: 'Power orbs', text: 'Seal an orb inside your ink to claim it' },
  4: { title: 'Bumpers', text: 'Gold bumpers fling wisps away and pay +25 per hit' },
  5: { title: 'Drifters', text: 'Some pegs now move. Time your bounces' },
  6: { title: 'Hunters', text: 'Red wisps chase your wet ink' },
  7: { title: 'Spinners', text: 'Rotating bars deflect shots and swat wisps' },
  8: { title: 'Eaters', text: 'Green wisps nibble your territory away' },
  9: { title: 'Gravity wells', text: 'Wells bend your shots and pull wisps in' },
};

export type PowerKind = 'freeze' | 'harden' | 'drop';
export const POWER_COLORS: Record<PowerKind, RGB> = {
  freeze: [0.55, 0.85, 1.0],
  harden: [1.0, 0.85, 0.35],
  drop: [1.0, 0.4, 0.55],
};
export const FREEZE_TIME = 6;
