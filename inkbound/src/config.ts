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

// Caps & shared gameplay timings
export const MAX_LIVES = 6;
export const MAX_HARD_CHARGES = 3;
export const DAILY_LEVELS = 5;
export const HIT_STOP_POP = 0.032;
export const HIT_STOP_KNOCK = 0.022;
export const HIT_STOP_BIG = 0.028;
export const QUICK_DRY_TIME = 8; // seconds
export const QUICK_DRY_MULT = 0.45; // multiplier on INK_CURE_TIME

// Ink shot
export const SHOT_SPEED = 1150;
export const SHOT_RADIUS = 7; // visual radius
export const SHOT_COLLIDE = 3; // physical radius against territory
export const TRAIL_STAMP = 6.5; // radius of wet ink laid behind the shot
export const MAX_BOUNCES = 3; // internal cap (tests and tools); players don't choose
/** Flat score multiplier (what a one-bounce shot used to earn), so scores keep their old range. */
export const SCORE_MULT = 1.5;
export const SHOT_MAX_AGE = 7;
/**
 * Wet ink cures where it lies: a cell laid INK_CURE_TIME ago is hard. Hard
 * ink can't be splashed (wisps bounce off it, hunters ignore it), so a ribbon
 * hardens progressively behind its head. INK_CURE_BLEND is the visible
 * wet-to-dry crossfade at the end of that time.
 */
export const INK_CURE_TIME = 0.7;
export const INK_CURE_BLEND = 0.25;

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
// Dark theme: luminous inks glowing in the void.
export const DARK_PALETTE: readonly RGB[] = [
  [0.2, 0.22, 0.38], // border slate
  [1.0, 0.34, 0.44], // coral
  [1.0, 0.7, 0.26], // amber
  [0.22, 0.9, 0.64], // mint
  [0.28, 0.72, 1.0], // sky
  [0.68, 0.46, 1.0], // violet
];

/*
 * Light theme ("paper"): the scene is still drawn as light on black, but the
 * composite pass reads each pixel as ink soaking into paper: its brightness
 * is how much ink, its hue (normalised) times INK_DEPTH is the ink's colour.
 * So these entries are the *hues* of real inks at full strength, picked to
 * stay far apart: crimson, burnt sienna, viridian, prussian blue, violet.
 */
export const LIGHT_PALETTE: readonly RGB[] = [
  [0.55, 0.55, 0.6], // border graphite
  [1.0, 0.11, 0.23], // crimson
  [1.0, 0.53, 0.07], // burnt sienna
  [0.0, 1.0, 0.72], // viridian
  [0.07, 0.33, 1.0], // prussian blue
  [0.71, 0.14, 1.0], // violet
];
export const PAPER: RGB = [0.965, 0.945, 0.9];
/** Darkness of ink at full strength in the light theme (its colour = hue * INK_DEPTH). */
export const INK_DEPTH = 0.45;
/** How fast scene brightness saturates into full-strength ink (light theme). */
export const INK_DENSITY = 2.5;

export type Theme = 'dark' | 'light';
let theme: Theme = 'dark';

/** Live palette. Its entries are swapped in place by setPaletteTheme so every holder sees the change. */
export const PALETTE: RGB[] = DARK_PALETTE.map((c) => [...c] as RGB);

export function paletteFor(t: Theme): readonly RGB[] {
  return t === 'light' ? LIGHT_PALETTE : DARK_PALETTE;
}

export function currentTheme(): Theme {
  return theme;
}

export function setPaletteTheme(t: Theme) {
  theme = t;
  const src = paletteFor(t);
  for (let i = 0; i < PALETTE.length; i++) {
    const dst = PALETTE[i];
    const s = src[i];
    if (!dst || !s) continue;
    dst[0] = s[0];
    dst[1] = s[1];
    dst[2] = s[2];
  }
}

/**
 * What the light theme's composite pass shows for scene colour c: paper
 * tinted by ink of c's hue, at a strength that saturates with c's brightness.
 * Mirrors COMPOSITE_FS so the HTML chrome can match the board.
 */
export function inkOnPaper(c: readonly number[]): RGB {
  const r = c[0] ?? 0;
  const g = c[1] ?? 0;
  const b = c[2] ?? 0;
  const a = Math.max(r, g, b);
  if (a <= 1e-4) return [...PAPER] as RGB;
  const amt = 1 - Math.exp(-a * INK_DENSITY);
  return [
    PAPER[0] * (1 - amt * (1 - (r / a) * INK_DEPTH)),
    PAPER[1] * (1 - amt * (1 - (g / a) * INK_DEPTH)),
    PAPER[2] * (1 - amt * (1 - (b / a) * INK_DEPTH)),
  ];
}

/** The colour palette entry idx shows on screen in theme t. */
export function displayColor(idx: number, t: Theme = theme): RGB {
  const pal = paletteFor(t);
  const c = pal[idx] ?? pal[0]!;
  return t === 'light' ? inkOnPaper(c) : ([...c] as RGB);
}
export const INK_COLORS = [1, 2, 3, 4, 5];

export type InkShape = '' | 'circle' | 'triangle' | 'square' | 'diamond' | 'cross';
export const INK_SHAPES: readonly InkShape[] = ['', 'circle', 'triangle', 'square', 'diamond', 'cross'];

export function rgbTuple(idx: number, t: Theme = theme): string {
  const c = displayColor(idx, t);
  return `${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)}`;
}

export function cssColor(idx: number, alpha = 1): string {
  const c = displayColor(idx);
  return `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${alpha})`;
}

/** UTC YYYY-MM-DD key so every player gets the same Daily Ink board on a given calendar day. */
export function dailyDateKey(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/** Deterministic non-zero uint32 seed for a Daily Ink date key (FNV-1a). */
export function dailySeed(dateKey: string = dailyDateKey()): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < dateKey.length; i++) {
    h ^= dateKey.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  const u = h >>> 0;
  return u === 0 ? 1 : u;
}

export type LevelArchetype = 'open' | 'island' | 'twins' | 'pinball' | 'slingshot';

const ARCHETYPE_CYCLE: readonly LevelArchetype[] = ['island', 'open', 'pinball', 'open', 'twins', 'open', 'slingshot', 'open'];

export function levelArchetype(level: number): LevelArchetype {
  if (level <= 10) return 'open';
  return ARCHETYPE_CYCLE[(level - 11) % ARCHETYPE_CYCLE.length] ?? 'open';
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
  wallBounces: number; // 0 = ink stops at the first wall or territory it meets; 1 = bouncy walls (one rebound)
  target: number; // fraction of the interior to capture
  archetype: LevelArchetype; // board layout theme (always 'open' for levels 1-10)
}

/**
 * Level 1 is a single wisp on an empty board. After that, one new idea per
 * level, friendliest first, while the pressure (wisp count, speed, target)
 * creeps up slowly. Hostile wisp kinds only arrive once the player has had
 * a few levels with the board-shaping tools.
 */
/**
 * Which levels have bouncy walls (a shot rebounds once off a wall or your
 * territory; pegs and spinners always deflect). Plain walls while learning
 * (L1-2), introduced on L3, then mixed in, but kept plain where a new hostile
 * idea lands (hunters L6, spinners L7, wells L9) so two risks don't stack.
 * Past the table a fixed pattern makes 2 levels in 5 bouncy.
 */
// L4 introduces bouncy walls on its own; hostile ideas (hunters L7, spinners
// L8, eaters L9, wells L10) all land on plain walls.
const BOUNCY = [false, false, false, true, false, true, false, false, false, false, true, true, false, true];
export function bouncyWalls(level: number): boolean {
  if (level <= BOUNCY.length) return BOUNCY[level - 1] ?? false;
  return (level * 3) % 5 < 2;
}

export function levelSpec(level: number): LevelSpec {
  // Wisp count per level: L1 teaches the pop with one wisp, L2 adds a second,
  // then one more every few levels. L8 (spinners + a hunter) holds at 3.
  const WISPS = [1, 2, 2, 2, 2, 3, 3, 3, 4];
  return {
    wisps: level <= WISPS.length ? (WISPS[level - 1] ?? 1) : Math.min(4 + Math.floor((level - 9) / 2), 9),
    hunters: level >= 7 ? Math.min(1 + Math.floor((level - 7) / 3), 3) : 0,
    eaters: level >= 9 ? Math.min(1 + Math.floor((level - 9) / 3), 2) : 0,
    // gentler ramp through the hunter/spinner levels
    wispSpeed: Math.min(105 + (level - 1) * 7, 250),
    pegs: level === 1 ? 0 : Math.min(1 + Math.floor(level / 2), 7),
    drifters: level >= 6 ? Math.min(1 + Math.floor((level - 6) / 2), 4) : 0,
    bumpers: level >= 5 ? Math.min(2 + Math.floor((level - 5) / 4), 3) : 0,
    spinners: level >= 8 ? Math.min(1 + Math.floor((level - 8) / 3), 3) : 0,
    wells: level >= 10 ? Math.min(1 + Math.floor((level - 10) / 4), 2) : 0,
    powerups: level >= 3 ? (level >= 5 ? 2 : 1) : 0,
    colors: Math.min(2 + Math.floor(level / 3), INK_COLORS.length),
    wallBounces: bouncyWalls(level) ? 1 : 0,
    // L1's fill target is out of reach on purpose: the way to clear it is to pop the wisp.
    target: level === 1 ? 0.95 : Math.min(0.7 + (level - 1) * 0.012, 0.85),
    archetype: levelArchetype(level),
  };
}

/** First level each mechanic appears on, with the intro shown that level. */
export const INTROS: Record<number, { title: string; text: string }> = {
  1: { title: 'Match to pop', text: 'Pop the wisp to clear: wall it into a small pocket, then seal it with ink of its own color' },
  2: { title: 'Pegs', text: 'Shots bounce off pegs. Pegs you seal in pay +150' },
  3: { title: 'Power orbs', text: 'Gold diamond tokens are pickups: hit one with your ink, or seal it inside your territory, to claim it' },
  4: { title: 'Bouncy walls', text: 'On some levels the walls are springy: ink rebounds once off them and your territory' },
  5: { title: 'Bumpers', text: 'Bumpers fling wisps away and pay +25 per hit' },
  6: { title: 'Drifters', text: 'Some pegs drift along dotted tracks. Time your shots' },
  7: { title: 'Hunters', text: 'Spiky, scowling wisps chase your wet ink. Fire, then watch them turn' },
  8: { title: 'Spinners', text: 'Rotating bars deflect shots and swat wisps' },
  9: { title: 'Eaters', text: 'Wisps with a chomping mouth nibble your territory away' },
  10: { title: 'Gravity wells', text: 'Wells bend your shots and pull wisps in' },
};

export type PowerKind = 'freeze' | 'harden' | 'drop' | 'prism' | 'quickdry' | 'blot';
export const POWER_COLORS: Record<PowerKind, RGB> = {
  freeze: [0.55, 0.85, 1.0],
  harden: [1.0, 0.85, 0.35],
  drop: [1.0, 0.4, 0.55],
  prism: [0.85, 0.55, 1.0],
  quickdry: [0.35, 0.95, 0.72],
  blot: [1.0, 0.55, 0.25],
};
export const FREEZE_TIME = 6;
