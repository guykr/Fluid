import {
  ARENA_H,
  BORDER,
  BUMPER_KICK,
  CELL,
  DAILY_LEVELS,
  FREEZE_TIME,
  GW,
  HIT_STOP_BIG,
  HIT_STOP_KNOCK,
  HIT_STOP_POP,
  INK_COLORS,
  INK_CURE_TIME,
  INTROS,
  KNOCK_SPEED,
  KNOCK_TIME,
  MAX_BOUNCES,
  MAX_HARD_CHARGES,
  MAX_LIVES,
  MIN_AIM,
  PALETTE,
  POP_POCKET,
  POWER_COLORS as POWER_RGB,
  QUEUE_MATCH,
  QUICK_DRY_MULT,
  QUICK_DRY_TIME,
  SHOT_COLLIDE,
  SHOT_MAX_AGE,
  SHOT_RADIUS,
  SHOT_SPEED,
  SPINNER_THICK,
  TRAIL_STAMP,
  WELL_CORE,
  WELL_RANGE,
  WELL_SHOT_PULL,
  WELL_WISP_PULL,
  WORLD_W,
  dailyDateKey,
  dailySeed,
  levelSpec,
  type LevelSpec,
  type PowerKind,
  type RGB,
} from './config';
import { EMPTY, Grid, SOLID, type ContactOut } from './grid';
import {
  ORB_RADIUS,
  createOrb,
  generateLevel,
  type Peg,
  type PowerOrb,
  type Spinner,
  type Well,
  type Wisp,
  type WispKind,
} from './levelgen';
import { clamp, rand, randRange, rng } from './math';
import { P_GLOW, P_INK, Particles } from './particles';
import { SaveStore } from './save';
import { scoreCapture, scoreLevelClear } from './scoring';
import { TRACK_HOME, TRACK_LENGTH, trackAt, trackDelta, trackNearest, wrapS, type TrackPos } from './track';

export { ORB_RADIUS, type Peg, type PowerOrb, type Spinner, type Well, type Wisp, type WispKind };

/** Keyboard turret steering (rail units and seconds). */
export const KEY_SPEED_MIN = 180; // first moment of a hold: precise
export const KEY_SPEED_MAX = 950; // after the ramp: a lap in about 3.5 s
export const KEY_RAMP = 0.45; // seconds from min to max speed
export const KEY_FINE_SPEED = 90; // with Shift held
export const KEY_TAP_WINDOW = 0.12; // a key released sooner than this is a tap...
export const KEY_TAP_STEP = 10; // ...which moves exactly this far

export type Phase = 'title' | 'playing' | 'clearing' | 'cleared' | 'dying' | 'gameover';

/** Anything round that bounces off obstacles (wisps, orbs). */
interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface Shot {
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number; // unit direction
  vy: number;
  color: number;
  inOpen: boolean;
  contacts: number;
  maxContacts: number;
  age: number;
  bounces: number;
  hard: boolean; // hardened ink: wisps bounce off it instead of breaking it
  prism: boolean; // prism ink: pops wisps of any colour
  deflections: number; // peg/spinner/well-core/bouncy-wall deflections during this shot
}

export interface Ripple {
  x: number;
  y: number;
  t0: number;
  amp: number;
}

export type GameEvent =
  | { type: 'shoot' }
  | { type: 'bounce'; n: number }
  | { type: 'peg' }
  | { type: 'knock' }
  | { type: 'bumper' }
  | { type: 'pickup' }
  | { type: 'capture'; cells: number; reveal: number; pops: number; regions: number; combo?: number; trick?: boolean }
  | { type: 'seal-empty' }
  | { type: 'popup'; x: number; y: number; text: string; color: number; size: number }
  | { type: 'break' }
  | { type: 'absorb' }
  | { type: 'wisp-pop'; i: number; combo?: number }
  | { type: 'levelclear'; bonus: number }
  | { type: 'gameover'; best: boolean }
  | { type: 'levelstart'; level: number; target: number; bouncy: boolean }
  | { type: 'swap' }
  | { type: 'lives' }
  | { type: 'power'; kind: PowerKind }
  | { type: 'bite' }
  | { type: 'trick' }
  | { type: 'intro'; cards: { title: string; text: string }[] };

interface Mover {
  x: number;
  y: number;
  vx: number;
  vy: number;
  inOpen: boolean;
  contacts: number;
}

interface Point2 {
  x: number;
  y: number;
}

const MOVE = 0;
const BOUNCE = 1;
const PEG = 2; // round peg or bumper
const END = 3;
const SPIN = 4; // spinner bar
const CORE = 5; // gravity well core

// what collideBody() last hit
const HIT_NONE = 0;
const HIT_PEG = 1;
const HIT_BUMPER = 2;
const HIT_SPINNER = 3;
const HIT_WELL = 4;

interface Wipe {
  t0: number;
  dur: number;
  from: number;
  to: number;
  done?: () => void;
}

export interface LevelStats {
  shots: number;
  captured: number;
  best: number;
  breaks: number;
}

function dailyLevelSeed(dateKey: string, level: number): number {
  const base = dailySeed(dateKey);
  if (level <= 1) return base;
  const mixed = (base ^ Math.imul(level, 0x9e3779b1)) >>> 0;
  return mixed === 0 ? 1 : mixed;
}

function paletteAt(idx: number): RGB {
  return PALETTE[idx] ?? PALETTE[0]!;
}

export class Game {
  grid = new Grid();
  particles = new Particles(3500);
  wisps: Wisp[] = [];
  pegs: Peg[] = [];
  spinners: Spinner[] = [];
  wells: Well[] = [];
  orbs: PowerOrb[] = [];
  freezeUntil = 0;
  quickDryUntil = 0;
  hardCharges = 0;
  prismReady = false;
  aimPreviewEnabled = true;
  daily = false;
  dailyDate = '';
  dailyCleared = 0;
  dailyDone = false;
  seed = 0;
  popStreak = 0;

  private orbTimer = 0;
  private hitStop = 0;
  private rand: () => number;
  private blotIgnore: { x: number; y: number; r: number } | null = null;
  shot: Shot | null = null;
  ripples: Ripple[] = [];
  /** Splash droplets in the air: they arc out of a splashed ribbon and fall onto the page. */
  drops: { x: number; y: number; vx: number; vy: number; z: number; vz: number; size: number; color: number }[] = [];
  /** Wisps the shot as aimed would pop if it landed now (refreshed on change or every ~80ms). */
  popPreview: Wisp[] = [];
  private previewState = new Uint8Array(this.grid.n);
  private previewAt = -1;
  private previewCache = { s: NaN, angle: NaN, color: -1, prism: false, gridVer: -1, bounces: -1 };
  /** Faint stains those droplets leave on the page. Cosmetic: ink laid later simply covers them. */
  stains: { x: number; y: number; r: number; color: number; t: number; dx: number; dy: number; seed: number }[] = [];
  events: GameEvent[] = [];

  phase: Phase = 'title';
  paused = false;
  t = 0;
  level = 1;
  spec: LevelSpec = levelSpec(1);
  score = 0;
  lives = 3;
  /** Best score on record (kept in the save, banked as the run goes). */
  get best() {
    return this.save.data.records.best;
  }
  /** The best score as it stood when this run began: "New best!" means beating it. */
  private bestBeforeRun = 0;
  /** Whether the run that just ended set a new best. */
  newBest = false;
  stats: LevelStats = { shots: 0, captured: 0, best: 0, breaks: 0 };
  clearBonus = 0;
  phaseTime = 0;

  /** The turret rides a rail around all four walls (see track.ts). */
  launcher = {
    s: TRACK_HOME, // position on the rail
    targetS: TRACK_HOME,
    vs: 0,
    x: WORLD_W / 2,
    y: 0,
    px: WORLD_W / 2,
    py: 0,
    nx: 0, // inward normal of the wall it sits on
    ny: -1,
    angle: -Math.PI / 2,
    recoil: 0,
    recoilV: 0,
    move: 0, // keyboard steering: -1, 0 or 1 (see steerLauncher)
    fine: false, // Shift held: slow, constant speed
    keyHeld: 0, // seconds the current key has been held (drives the speed ramp)
    keyStartS: 0, // rail position when the key went down (for exact tap steps)
    firedAt: -10,
  };
  queue: number[] = [];
  /** Ink colours in play this level. */
  levelColors: number[] = INK_COLORS.slice(0, 2);
  /** True when the level was cleared by popping every wisp. */
  allPopped = false;
  /** Where and when a shot last rebounded off a bouncy wall (drives the wobble). */
  wallHit = { x: 0, y: 0, t: -10 };
  /** Wall bounces per shot: this level's spec.wallBounces. setBounces stays for tests and tools. */
  bounces = 0;
  trauma = 0;
  wipe: Wipe | null = null;
  wipeRadius = 0;

  private demoTimer = 1.2;
  private contactTmp: ContactOut = { nx: 0, ny: 0 };
  private shotHit = { index: -1 };
  private bodyHit = { kind: HIT_NONE, index: -1, nx: 0, ny: 0, speed: 0 };
  private spinPt: Point2 = { x: 0, y: 0 };
  private shotSpinPt: Point2 = { x: 0, y: 0 };
  private previewSpinPt: Point2 = { x: 0, y: 0 };
  private trackTmp: TrackPos = { x: 0, y: 0, nx: 0, ny: -1 };

  /** Save data: the run (at each level start), records and settings. */
  save: SaveStore;

  constructor(save: SaveStore = new SaveStore(), seed?: number) {
    this.save = save;
    this.seed = (seed ?? (Math.random() * 0xffffffff) >>> 0) >>> 0 || 1;
    this.rand = rng(this.seed);
    this.placeLauncher(WORLD_W / 2, ARENA_H);
    this.queue = [this.dealInk(), this.dealInk(), this.dealInk()];
    this.setupLevel(1, false);
    this.phase = 'title';
  }

  // ---------------------------------------------------------------- flow

  /** A new run from level 1 (drops any saved run; level 1's start saves the new one). */
  startGame() {
    this.daily = false;
    this.dailyDate = '';
    this.dailyCleared = 0;
    this.dailyDone = false;
    this.save.setRun(null);
    this.bestBeforeRun = this.best;
    this.score = 0;
    this.lives = 3;
    this.level = 1;
    this.hardCharges = 0;
    this.prismReady = false;
    this.quickDryUntil = 0;
    this.popStreak = 0;
    this.transition(() => {
      this.setupLevel(1, true);
      this.phase = 'playing';
    });
  }

  /** Start a 5-level seeded Daily Ink gauntlet without erasing an ongoing normal run. */
  startDaily(dateKey: string = dailyDateKey()) {
    if (this.wipe) return;
    this.daily = true;
    this.dailyDate = dateKey;
    this.dailyCleared = 0;
    this.dailyDone = false;
    this.bestBeforeRun = this.best;
    this.score = 0;
    this.lives = 3;
    this.level = 1;
    this.hardCharges = 0;
    this.prismReady = false;
    this.quickDryUntil = 0;
    this.popStreak = 0;
    const levelSeed = dailyLevelSeed(this.dailyDate, 1);
    this.seed = levelSeed;
    this.transition(() => {
      this.setupLevel(1, true, levelSeed);
      this.phase = 'playing';
    });
  }

  /** Shareable one-line summary for a Daily Ink run. */
  dailyShareText(): string {
    const date = this.dailyDate || dailyDateKey();
    const score = Math.round(this.score).toLocaleString('en-US');
    const cleared = clamp(this.dailyCleared, 0, DAILY_LEVELS);
    const drops = Math.max(0, this.lives);
    return `Inkbound Daily ${date} · ${score} · ${cleared}/${DAILY_LEVELS} 💧×${drops}`;
  }

  /**
   * Resume the saved run: its level restarts fresh with the score, drops and
   * hard-ink charges it had when that level began. False if there is no run.
   */
  continueRun(): boolean {
    const run = this.save.data.run;
    if (!run || this.wipe) return false;
    this.daily = false;
    this.dailyDate = '';
    this.dailyCleared = 0;
    this.dailyDone = false;
    this.bestBeforeRun = run.bestBefore ?? this.best;
    this.score = run.score;
    this.lives = run.lives;
    this.hardCharges = run.hardCharges;
    this.prismReady = false;
    this.quickDryUntil = 0;
    this.popStreak = 0;
    this.level = run.level;
    this.transition(() => {
      this.setupLevel(run.level, true);
      this.phase = 'playing';
    });
    return true;
  }

  /** Forget the run, records and settings (the menu's "Reset progress"). */
  resetProgress() {
    this.save.reset();
  }

  nextLevel() {
    if (this.phase !== 'cleared') return;
    if (this.daily && this.dailyDone) return;
    this.transition(() => {
      this.level++;
      this.lives = Math.min(this.lives + 1, MAX_LIVES);
      this.events.push({ type: 'lives' });
      const nextSeed = this.daily ? dailyLevelSeed(this.dailyDate, this.level) : undefined;
      this.setupLevel(this.level, true, nextSeed);
      this.phase = 'playing';
    });
  }

  toTitle() {
    this.transition(() => {
      this.daily = false;
      this.dailyDone = false;
      this.prismReady = false;
      this.quickDryUntil = 0;
      this.setupLevel(1, false);
      this.phase = 'title';
    });
  }

  private transition(mid: () => void) {
    if (this.wipe) return; // already transitioning
    this.shot = null;
    this.blotIgnore = null;
    this.hitStop = 0;
    this.grid.wetList.length = 0;
    this.wipe = {
      t0: this.t,
      dur: 0.7,
      from: 0,
      to: 640,
      done: () => {
        mid();
        this.wipe = { t0: this.t, dur: 0.9, from: 640, to: 0 };
      },
    };
  }

  setupLevel(level: number, announce: boolean, seed?: number) {
    if (seed !== undefined) {
      this.seed = seed >>> 0 || 1;
      this.rand = rng(this.seed);
    } else if (this.daily) {
      this.seed = dailyLevelSeed(this.dailyDate || dailyDateKey(), level);
      this.rand = rng(this.seed);
    }
    this.level = level;
    this.spec = levelSpec(level);
    this.bounces = this.spec.wallBounces;
    this.wallHit = { x: 0, y: 0, t: -10 };
    this.grid.reset();
    this.shot = null;
    this.blotIgnore = null;
    this.hitStop = 0;
    this.popStreak = 0;
    this.particles.clear();
    this.drops.length = 0;
    this.stains.length = 0;
    this.popPreview.length = 0;
    this.previewCache.gridVer = -1;
    this.stats = { shots: 0, captured: 0, best: 0, breaks: 0 };
    this.allPopped = false;
    this.freezeUntil = 0;
    this.quickDryUntil = 0;

    const generated = generateLevel({
      level,
      spec: this.spec,
      grid: this.grid,
      t: this.t,
      lives: this.lives,
      rand: this.rand,
    });
    this.pegs = generated.pegs;
    this.spinners = generated.spinners;
    this.wells = generated.wells;
    this.wisps = generated.wisps;
    this.orbs = generated.orbs;
    this.levelColors = generated.levelColors;

    // a fresh ink queue dealt from this level's colours
    this.queue = [];
    for (let i = 0; i < 3; i++) this.queue.push(this.dealInk());
    this.orbTimer = 12;

    if (announce) {
      // read before setRun raises it: a level's card only shows the first time it is reached
      const firstVisit = level > this.save.data.records.bestLevel;
      if (!this.daily) {
        // the run is saved as it stands at each level start, so Continue
        // replays this level fresh with the same score, drops and charges
        this.save.setRun({
          level,
          score: this.score,
          lives: Math.max(1, this.lives),
          hardCharges: this.hardCharges,
          bestBefore: this.bestBeforeRun,
        });
      }
      this.events.push({ type: 'levelstart', level, target: this.spec.target, bouncy: this.spec.wallBounces > 0 });
      const intro = INTROS[level];
      if (intro && firstVisit && !this.daily) this.events.push({ type: 'intro', cards: [intro] });
    }
  }

  /** Closest point on a spinner's centre line to (x, y), written into `out`. */
  private closestOnSpinner(sp: Spinner, x: number, y: number, out: Point2) {
    const ux = Math.cos(sp.angle);
    const uy = Math.sin(sp.angle);
    const k = clamp((x - sp.x) * ux + (y - sp.y) * uy, -sp.len, sp.len);
    out.x = sp.x + ux * k;
    out.y = sp.y + uy * k;
  }

  /**
   * Push a round body out of every live obstacle it overlaps and reflect its
   * velocity. Returns `this.bodyHit` describing what it hit last.
   */
  private collideBody(b: Body, r: number) {
    const res = this.bodyHit;
    res.kind = HIT_NONE;
    res.index = -1;
    res.nx = 0;
    res.ny = 0;
    res.speed = 0;
    const t = this.t;
    const resolve = (ox: number, oy: number, R: number) => {
      const dx = b.x - ox;
      const dy = b.y - oy;
      const d2 = dx * dx + dy * dy;
      if (d2 >= R * R) return false;
      const d = Math.sqrt(d2) || 1;
      const ux = d2 > 0 ? dx / d : 0;
      const uy = d2 > 0 ? dy / d : -1;
      b.x = ox + ux * R;
      b.y = oy + uy * R;
      const dot = b.vx * ux + b.vy * uy;
      res.nx = ux;
      res.ny = uy;
      res.speed = Math.max(0, -dot);
      if (dot < 0) {
        b.vx -= 2 * dot * ux;
        b.vy -= 2 * dot * uy;
      }
      return true;
    };
    for (let i = 0; i < this.pegs.length; i++) {
      const p = this.pegs[i]!;
      if (p.absorbedAt >= 0 || t < p.born) continue;
      if (resolve(p.x, p.y, p.r + r)) {
        res.kind = p.bumper ? HIT_BUMPER : HIT_PEG;
        res.index = i;
      }
    }
    for (let i = 0; i < this.spinners.length; i++) {
      const sp = this.spinners[i]!;
      if (sp.absorbedAt >= 0 || t < sp.born) continue;
      this.closestOnSpinner(sp, b.x, b.y, this.spinPt);
      if (resolve(this.spinPt.x, this.spinPt.y, SPINNER_THICK + r)) {
        res.kind = HIT_SPINNER;
        res.index = i;
      }
    }
    for (let i = 0; i < this.wells.length; i++) {
      const w = this.wells[i]!;
      if (w.absorbedAt >= 0 || t < w.born) continue;
      if (resolve(w.x, w.y, WELL_CORE + r)) {
        res.kind = HIT_WELL;
        res.index = i;
      }
    }
    return res;
  }

  private spawnOrb(born: number) {
    const orb = createOrb(this.grid, this.pegs, this.spinners, this.wells, this.level, this.lives, born, this.rand);
    if (orb) this.orbs.push(orb);
  }

  /** Move drifting pegs along their orbits at time `t` (static pegs stay put). */
  private placePegs(dt: number) {
    for (const p of this.pegs) {
      p.px = p.x;
      p.py = p.y;
      if (p.orbitR === 0 || p.absorbedAt >= 0) continue;
      p.phase += p.orbitW * dt * (this.frozen() ? 0.3 : 1);
      p.x = p.ox + Math.cos(p.phase) * p.orbitR;
      p.y = p.oy + Math.sin(p.phase) * p.orbitR * 0.6;
    }
  }

  frozen() {
    return this.t < this.freezeUntil;
  }

  /** Current wet-ink cure duration (shortened while Quick-dry is active). */
  cureTime(): number {
    return this.quickDryUntil > this.t ? INK_CURE_TIME * QUICK_DRY_MULT : INK_CURE_TIME;
  }

  private triggerHitStop(sec: number) {
    if (this.phase !== 'playing') return;
    if (sec > this.hitStop) this.hitStop = sec;
  }

  // ---------------------------------------------------------------- input

  aimAt(wx: number, wy: number) {
    const L = this.launcher;
    const dx = wx - L.x;
    const dy = wy - L.y;
    if (dx * dx + dy * dy < 1) return;
    L.angle = this.clampAim(Math.atan2(dy, dx));
  }

  /** Keep an aim angle pointing into the board: within 90deg - MIN_AIM of the wall's normal. */
  private clampAim(a: number) {
    const L = this.launcher;
    const an = Math.atan2(L.ny, L.nx);
    let rel = a - an;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const lim = Math.PI / 2 - MIN_AIM;
    return an + clamp(rel, -lim, lim);
  }

  /** Slide the launcher along the walls toward the rail point nearest (wx, wy). */
  moveLauncherToward(wx: number, wy: number) {
    this.launcher.targetS = trackNearest(wx, wy);
  }

  /** True while the launcher is still easing toward a drag/keyboard target. */
  launcherSliding() {
    const L = this.launcher;
    return Math.abs(trackDelta(L.s, L.targetS)) > 6 || Math.abs(L.vs) > 60;
  }

  /**
   * Keyboard steering (A/D or the arrows). While a key is held the turret is
   * driven directly along the rail, accelerating from a precise crawl to a
   * fast sweep; it stops dead on release. A quick tap (released within
   * KEY_TAP_WINDOW) moves exactly KEY_TAP_STEP instead, for fine aiming.
   * Pointer drags and double-taps keep the spring glide (moveLauncherToward).
   */
  steerLauncher(dir: number, fine = false) {
    const L = this.launcher;
    L.fine = fine;
    if (dir === L.move) return;
    if (L.move !== 0) {
      // the key came up (or the direction flipped)
      L.s = L.keyHeld < KEY_TAP_WINDOW ? wrapS(L.keyStartS + L.move * KEY_TAP_STEP) : L.s;
      this.syncLauncher();
    }
    L.move = dir;
    L.keyHeld = 0;
    L.keyStartS = L.s;
    // direct control: no target to chase, no glide left over
    L.targetS = L.s;
    L.vs = 0;
  }

  /** Put the launcher at the rail point nearest (x, y) at once, keeping its aim relative to the wall. */
  placeLauncher(x: number, y: number) {
    const L = this.launcher;
    const rel = L.angle - Math.atan2(L.ny, L.nx);
    L.s = L.targetS = trackNearest(x, y);
    L.vs = 0;
    this.syncLauncher();
    L.px = L.x;
    L.py = L.y;
    L.angle = this.clampAim(Math.atan2(L.ny, L.nx) + rel);
  }

  /** Position and wall normal from the rail position; re-clamp the aim to the new wall. */
  private syncLauncher() {
    const L = this.launcher;
    const p = trackAt(L.s, this.trackTmp);
    L.x = p.x;
    L.y = p.y;
    L.nx = p.nx;
    L.ny = p.ny;
    L.angle = this.clampAim(L.angle);
  }

  /**
   * Where a shot fired along (dx, dy) starts: just behind the pivot, stepped
   * back until it is inside solid wall, so the trail is always anchored (the
   * pivot sits slightly off the walls on the rounded corners).
   */
  private launchOrigin(dx: number, dy: number): [number, number] {
    const L = this.launcher;
    let x = L.x - L.nx * 2;
    let y = L.y - L.ny * 2;
    for (let k = 0; k < 20 && this.grid.stateAt(x, y) === EMPTY; k++) {
      x -= dx * 2;
      y -= dy * 2;
    }
    return [x, y];
  }

  canFire() {
    return (this.phase === 'playing' || this.phase === 'title') && !this.paused && !this.shot && !this.wipe;
  }

  fire() {
    if (!this.canFire()) return false;
    const L = this.launcher;
    const dx = Math.cos(L.angle);
    const dy = Math.sin(L.angle);
    const color = this.queue.shift()!;
    this.queue.push(this.dealInk());
    // The shot starts inside the wall and "tunnels" out, so its trail is
    // always anchored to solid ground.
    const [ox, oy] = this.launchOrigin(dx, dy);
    this.blotIgnore = null;
    this.shot = {
      x: ox,
      y: oy,
      px: ox,
      py: oy,
      vx: dx,
      vy: dy,
      color,
      inOpen: false,
      contacts: 0,
      maxContacts: this.bounces,
      age: 0,
      bounces: 0,
      hard: false,
      prism: false,
      deflections: 0,
    };
    if (this.hardCharges > 0 && this.phase === 'playing') {
      this.hardCharges--;
      this.shot.hard = true;
    }
    if (this.prismReady && this.phase === 'playing') {
      this.prismReady = false;
      this.shot.prism = true;
    }
    L.recoilV -= 260;
    L.firedAt = this.t;
    if (this.phase === 'playing') this.stats.shots++;
    const c = paletteAt(color);
    for (let k = 0; k < 14; k++) {
      const a = L.angle + rand(-0.5, 0.5);
      const s = rand(80, 340);
      this.particles.spawn(L.x + dx * 26, L.y + dy * 26, Math.cos(a) * s, Math.sin(a) * s, rand(0.2, 0.45), rand(2, 5), c, P_GLOW, 5);
    }
    this.events.push({ type: 'shoot' });
    return true;
  }

  swapColors() {
    if (this.phase !== 'playing' || this.paused || this.queue.length < 2) return;
    const first = this.queue[0]!;
    this.queue[0] = this.queue[1]!;
    this.queue[1] = first;
    this.events.push({ type: 'swap' });
  }

  setBounces(n: number) {
    const v = clamp(Math.round(n), 0, MAX_BOUNCES);
    this.bounces = v;
  }

  // ---------------------------------------------------------------- simulation

  step(dt: number) {
    if (this.paused) return;
    if (this.hitStop > 0) {
      this.hitStop = Math.max(0, this.hitStop - dt);
      this.particles.update(dt * 0.25);
      this.trauma = Math.max(0, this.trauma - dt * 0.5);
      return;
    }
    this.t += dt;
    this.phaseTime += dt;
    const t = this.t;

    this.updateWipe();
    this.updateLauncher(dt);
    this.updateShot(dt);
    this.updateWisps(dt);
    this.updatePegs(dt);
    this.updateOrbs(dt);
    this.particles.update(dt);
    this.updateDrops(dt);
    this.updatePopPreview();
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    for (let i = this.ripples.length - 1; i >= 0; i--) if (t - this.ripples[i]!.t0 > 1.8) this.ripples.splice(i, 1);

    if (this.phase === 'title') this.updateDemo(dt);
    if (this.phase === 'clearing' && this.phaseTime > 2.4) {
      this.phase = 'cleared';
      this.phaseTime = 0;
    }
    if (this.phase === 'dying' && this.phaseTime > 1.3) {
      this.phase = 'gameover';
      this.phaseTime = 0;
      this.save.recordScore(this.score);
      const isBest = this.score > this.bestBeforeRun;
      this.newBest = isBest;
      if (this.daily) {
        this.save.recordDaily({
          date: this.dailyDate,
          score: this.score,
          cleared: this.dailyCleared,
          lives: Math.max(0, this.lives),
        });
      } else {
        this.save.setRun(null); // the run is over
      }
      this.events.push({ type: 'gameover', best: isBest });
    }
  }

  private updateWipe() {
    const w = this.wipe;
    if (!w) {
      this.wipeRadius = 0;
      return;
    }
    const k = clamp((this.t - w.t0) / w.dur, 0, 1);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    this.wipeRadius = w.from + (w.to - w.from) * e;
    if (k >= 1) {
      this.wipe = null;
      w.done?.();
      if (!this.wipe) this.wipeRadius = 0;
    }
  }

  private updateLauncher(dt: number) {
    const L = this.launcher;
    L.px = L.x;
    L.py = L.y;
    if (L.move !== 0) {
      // keyboard: direct drive with a speed ramp (slow start for precision)
      L.keyHeld += dt;
      const k = clamp(L.keyHeld / KEY_RAMP, 0, 1);
      const v = L.fine ? KEY_FINE_SPEED : KEY_SPEED_MIN + (KEY_SPEED_MAX - KEY_SPEED_MIN) * k * k * (3 - 2 * k);
      L.s = wrapS(L.s + L.move * v * dt);
      L.targetS = L.s;
      L.vs = 0;
    } else {
      // pointer moves: critically damped spring toward the target, the short
      // way round the loop, with a speed cap so long trips visibly slide
      const k = 260;
      const c = 2 * Math.sqrt(k);
      L.vs += (k * trackDelta(L.s, L.targetS) - c * L.vs) * dt;
      L.vs = clamp(L.vs, -1500, 1500);
      L.s = wrapS(L.s + L.vs * dt);
    }
    this.syncLauncher();
    L.recoilV += (-900 * L.recoil - 30 * L.recoilV) * dt;
    L.recoil += L.recoilV * dt;
  }

  private moveShot(
    m: Mover,
    ds: number,
    maxContacts: number,
    hit?: { index: number },
    spinPt: Point2 = this.shotSpinPt,
    ignoreBlot?: { x: number; y: number; r: number } | null,
  ): number {
    if (m.inOpen && this.wells.length > 0) this.bend(m, ds);
    const nx = m.x + m.vx * ds;
    const ny = m.y + m.vy * ds;
    const grid = this.grid;
    const n = this.contactTmp;
    if (!m.inOpen) {
      m.x = nx;
      m.y = ny;
      if (m.x < 4) {
        m.x = 4;
        m.vx = Math.abs(m.vx);
      }
      if (m.x > WORLD_W - 4) {
        m.x = WORLD_W - 4;
        m.vx = -Math.abs(m.vx);
      }
      if (m.y < 4) {
        m.y = 4;
        m.vy = Math.abs(m.vy);
      }
      if (m.y > ARENA_H - 4) {
        m.y = ARENA_H - 4;
        m.vy = -Math.abs(m.vy);
      }
      if (grid.stateAt(m.x, m.y) === EMPTY && !grid.contact(m.x, m.y, SHOT_COLLIDE, n)) m.inOpen = true;
      return MOVE;
    }
    for (let i = 0; i < this.pegs.length; i++) {
      const p = this.pegs[i]!;
      if (p.absorbedAt >= 0 || this.t < p.born) continue;
      const dx = nx - p.x;
      const dy = ny - p.y;
      const R = p.r + SHOT_COLLIDE + 1;
      const d2 = dx * dx + dy * dy;
      if (d2 < R * R) {
        const d = Math.sqrt(d2) || 1;
        const ux = dx / d;
        const uy = dy / d;
        const dot = m.vx * ux + m.vy * uy;
        if (dot < 0) {
          m.vx -= 2 * dot * ux;
          m.vy -= 2 * dot * uy;
        }
        m.x = p.x + ux * (R + 0.01);
        m.y = p.y + uy * (R + 0.01);
        if (hit) hit.index = i;
        return PEG;
      }
    }
    for (let i = 0; i < this.spinners.length; i++) {
      const sp = this.spinners[i]!;
      if (sp.absorbedAt >= 0 || this.t < sp.born) continue;
      this.closestOnSpinner(sp, nx, ny, spinPt);
      if (this.reflectOff(m, nx, ny, spinPt.x, spinPt.y, SPINNER_THICK + SHOT_COLLIDE + 1)) {
        if (hit) hit.index = i;
        return SPIN;
      }
    }
    for (let i = 0; i < this.wells.length; i++) {
      const w = this.wells[i]!;
      if (w.absorbedAt >= 0 || this.t < w.born) continue;
      if (this.reflectOff(m, nx, ny, w.x, w.y, WELL_CORE + SHOT_COLLIDE + 1)) {
        if (hit) hit.index = i;
        return CORE;
      }
    }
    // Let a shot that just stamped a mid-flight blot pass cleanly out of that blot without colliding with it,
    // while still sealing immediately if it reaches the arena border.
    const borderPad = BORDER * CELL + SHOT_COLLIDE;
    const insideNewBlot =
      !!ignoreBlot &&
      nx > borderPad &&
      nx < WORLD_W - borderPad &&
      ny > borderPad &&
      ny < ARENA_H - borderPad &&
      (nx - ignoreBlot.x) ** 2 + (ny - ignoreBlot.y) ** 2 <= ignoreBlot.r * ignoreBlot.r;

    if (!insideNewBlot && grid.contact(nx, ny, SHOT_COLLIDE, n)) {
      let ux = n.nx;
      let uy = n.ny;
      if (ux === 0 && uy === 0) {
        ux = -m.vx;
        uy = -m.vy;
      }
      const dot = m.vx * ux + m.vy * uy;
      if (dot < 0) {
        m.contacts++;
        if (m.contacts > maxContacts) return END;
        m.vx -= 2 * dot * ux;
        m.vy -= 2 * dot * uy;
        const l = Math.hypot(m.vx, m.vy) || 1;
        m.vx /= l;
        m.vy /= l;
        return BOUNCE;
      }
    }
    m.x = nx;
    m.y = ny;
    return MOVE;
  }

  /** If (nx, ny) is within R of (ox, oy), reflect the mover off that point and park it on the surface. */
  private reflectOff(m: Mover, nx: number, ny: number, ox: number, oy: number, R: number) {
    const dx = nx - ox;
    const dy = ny - oy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= R * R) return false;
    const d = Math.sqrt(d2) || 1;
    const ux = d2 > 0 ? dx / d : -m.vx;
    const uy = d2 > 0 ? dy / d : -m.vy;
    const dot = m.vx * ux + m.vy * uy;
    if (dot < 0) {
      m.vx -= 2 * dot * ux;
      m.vy -= 2 * dot * uy;
    }
    m.x = ox + ux * (R + 0.01);
    m.y = oy + uy * (R + 0.01);
    return true;
  }

  /** Gravity wells curve a shot's heading (its speed stays the same). */
  private bend(m: Mover, ds: number) {
    let vx = m.vx;
    let vy = m.vy;
    for (const w of this.wells) {
      if (w.absorbedAt >= 0 || this.t < w.born) continue;
      const dx = w.x - m.x;
      const dy = w.y - m.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > WELL_RANGE * WELL_RANGE) continue;
      const d = Math.sqrt(d2) || 1;
      const fall = 1 - d / WELL_RANGE;
      const a = (WELL_SHOT_PULL * fall * fall * ds) / (d2 + 900);
      vx += (dx / d) * a;
      vy += (dy / d) * a;
    }
    const l = Math.hypot(vx, vy) || 1;
    m.vx = vx / l;
    m.vy = vy / l;
  }

  private updateShot(dt: number) {
    const s = this.shot;
    if (!s) return;
    s.px = s.x;
    s.py = s.y;
    const grid = this.grid;
    const c = paletteAt(s.color);
    let remaining = SHOT_SPEED * dt;
    while (remaining > 0 && this.shot) {
      const ds = Math.min(2, remaining);
      remaining -= ds;
      const r = this.moveShot(s, ds, s.maxContacts, this.shotHit, this.shotSpinPt, this.blotIgnore);
      if (this.blotIgnore) {
        const bi = this.blotIgnore;
        if ((s.x - bi.x) ** 2 + (s.y - bi.y) ** 2 > bi.r * bi.r) this.blotIgnore = null;
      }
      if (r === PEG) {
        s.deflections++;
        const p = this.pegs[this.shotHit.index];
        if (p) {
          p.flash = 1;
          p.wobV += p.bumper ? 16 : 9;
          if (p.bumper) {
            this.events.push({ type: 'bumper' });
            if (this.phase === 'playing') {
              this.score += 25;
              this.events.push({ type: 'popup', x: p.x, y: p.y - p.r - 12, text: '+25', color: -1, size: 0.6 });
            }
          } else this.events.push({ type: 'peg' });
        }
        this.ripples.push({ x: s.x, y: s.y, t0: this.t, amp: 0.35 });
        this.sparks(s.x, s.y, s.vx, s.vy, c, 10);
      } else if (r === SPIN) {
        s.deflections++;
        const sp = this.spinners[this.shotHit.index];
        if (sp) sp.flash = 1;
        this.events.push({ type: 'peg' });
        this.ripples.push({ x: s.x, y: s.y, t0: this.t, amp: 0.35 });
        this.sparks(s.x, s.y, s.vx, s.vy, c, 10);
      } else if (r === CORE) {
        s.deflections++;
        const wl = this.wells[this.shotHit.index];
        if (wl) wl.flash = 1;
        this.events.push({ type: 'peg' });
        this.ripples.push({ x: s.x, y: s.y, t0: this.t, amp: 0.45 });
        this.sparks(s.x, s.y, s.vx, s.vy, c, 12);
      } else if (r === BOUNCE) {
        s.bounces++;
        s.deflections++;
        this.wallHit = { x: s.x, y: s.y, t: this.t };
        this.events.push({ type: 'bounce', n: s.bounces });
        this.ripples.push({ x: s.x, y: s.y, t0: this.t, amp: 0.6 });
        this.sparks(s.x, s.y, s.vx, s.vy, c, 16);
        this.trauma = Math.min(1, this.trauma + 0.12);
      }
      if (s.inOpen) grid.stampWet(s.x, s.y, TRAIL_STAMP, this.t, s.color);
      if (r === END) {
        grid.stampWet(s.x + s.vx * 3, s.y + s.vy * 3, TRAIL_STAMP, this.t, s.color);
        this.seal();
        return;
      }
      if (s.inOpen) {
        for (const w of this.wisps) {
          if (w.popAt >= 0 || this.t < w.born) continue;
          const R = w.r + SHOT_RADIUS * 0.8;
          if ((w.x - s.x) ** 2 + (w.y - s.y) ** 2 < R * R) this.knock(w, s);
        }
        // ink that touches a power orb collects it on the spot and flows on
        // (the head moves 2 units a sub-step, so it can't tunnel past one)
        for (let k = this.orbs.length - 1; k >= 0; k--) {
          const o = this.orbs[k]!;
          if (o.claimAt >= 0 || this.t < o.born) continue;
          const R = ORB_RADIUS + SHOT_RADIUS;
          if ((o.x - s.x) ** 2 + (o.y - s.y) ** 2 < R * R) {
            this.orbs.splice(k, 1);
            this.applyPower(o, s);
            this.ripples.push({ x: s.x, y: s.y, t0: this.t, amp: 0.7 });
            this.sparks(s.x, s.y, s.vx, s.vy, POWER_RGB[o.kind], 18);
            this.events.push({ type: 'pickup' });
          }
        }
      }
    }
    s.age += dt;
    if (!s.inOpen && s.age > 2) {
      this.shot = null;
      this.blotIgnore = null;
      return;
    }
    if (s.age > SHOT_MAX_AGE) {
      this.seal();
      return;
    }
    // comet tail
    if (Math.random() < 0.9) {
      this.particles.spawn(
        s.x + rand(-3, 3),
        s.y + rand(-3, 3),
        -s.vx * 40 + rand(-30, 30),
        -s.vy * 40 + rand(-30, 30),
        rand(0.25, 0.5),
        rand(2, 4.5),
        c,
        P_GLOW,
        3,
      );
    }
  }

  /**
   * The head of the shot strikes a wisp: shove it sideways, clear of the
   * ribbon being laid, rather than splashing the ink.
   */
  private knock(w: Wisp, s: Shot) {
    const grid = this.grid;
    const dx = w.x - s.x;
    const dy = w.y - s.y;
    const along = dx * s.vx + dy * s.vy;
    let lx = dx - along * s.vx;
    let ly = dy - along * s.vy;
    let ll = Math.hypot(lx, ly);
    if (ll < 0.5) {
      // dead centre: pick a side
      const side = this.rand() < 0.5 ? 1 : -1;
      lx = -s.vy * side;
      ly = s.vx * side;
      ll = 1;
    }
    lx /= ll;
    ly /= ll;
    // Far enough to the side that the wisp's splash test can't reach the ribbon.
    const park = w.r * 0.85 + CELL * 0.5 + TRAIL_STAMP + 2;
    let px = s.x + lx * park;
    let py = s.y + ly * park;
    if (grid.stateAt(px, py) !== EMPTY) {
      const qx = s.x - lx * park;
      const qy = s.y - ly * park;
      if (grid.stateAt(qx, qy) === EMPTY) {
        lx = -lx;
        ly = -ly;
        px = qx;
        py = qy;
      } else {
        // Narrow corridor: both sides are blocked, so park on the nearest EMPTY cell.
        const e = grid.nearestEmpty(px, py, 8) ?? grid.nearestEmpty(qx, qy, 8) ?? grid.nearestEmpty(w.x, w.y, 12);
        if (e) {
          px = e[0];
          py = e[1];
        } else {
          px = w.x;
          py = w.y;
        }
      }
    }
    w.x = px;
    w.y = py;
    let kx = lx * 0.85 + s.vx * 0.5;
    let ky = ly * 0.85 + s.vy * 0.5;
    const kl = Math.hypot(kx, ky) || 1;
    kx /= kl;
    ky /= kl;
    const speed = Math.max(KNOCK_SPEED * (s.hard ? 1.25 : 1), w.speed * 2);
    w.vx = kx * speed;
    w.vy = ky * speed;
    w.kick = KNOCK_TIME;
    w.hunting = 0;
    this.impact(w, -lx, -ly, speed * 0.9);
    const hx = s.x + lx * (park - w.r);
    const hy = s.y + ly * (park - w.r);
    this.particles.burst(hx, hy, 14, 320, 0.45, 3.5, [0.9, 0.95, 1], P_GLOW);
    this.sparks(hx, hy, lx, ly, paletteAt(s.color), 8);
    this.ripples.push({ x: hx, y: hy, t0: this.t, amp: 0.55 });
    this.trauma = Math.min(1, this.trauma + 0.18);
    this.triggerHitStop(HIT_STOP_KNOCK);
    this.events.push({ type: 'knock' });
  }

  private sparks(x: number, y: number, vx: number, vy: number, c: readonly number[], n: number) {
    for (let k = 0; k < n; k++) {
      const a = Math.atan2(vy, vx) + rand(-1.1, 1.1);
      const sp = rand(120, 520);
      this.particles.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.25, 0.6), rand(1.5, 4), c, P_GLOW, 4);
    }
    for (let k = 0; k < n / 3; k++) {
      const a = Math.atan2(vy, vx) + rand(-0.8, 0.8);
      const sp = rand(80, 260);
      this.particles.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.5, 0.9), rand(2, 4), c, P_INK, 1.5, 700);
    }
  }

  private seal() {
    const s = this.shot!;
    this.shot = null;
    this.blotIgnore = null;
    const t = this.t;
    const grid = this.grid;
    const trail = grid.sealWet(t);
    // Wisps wearing the shot's colour (or any colour for Prism), trapped in a
    // small pocket, don't hold it open: if no other wisp shares it, it floods
    // and they pop. In a big pocket they count like any other wisp.
    const popLimit = Math.round(grid.interior * POP_POCKET);
    const seeds: number[] = [];
    const matched: Wisp[] = [];
    const matchedCell: number[] = [];
    const hints: Wisp[] = [];
    for (const w of this.wisps) {
      if (w.popAt >= 0) continue;
      let i = grid.cellIndex(w.x, w.y);
      if (i < 0 || grid.state[i] !== EMPTY) {
        const e = grid.nearestEmpty(w.x, w.y, 6);
        i = e ? grid.cellIndex(e[0], e[1]) : -1;
      }
      if ((s.prism || w.color === s.color) && t >= w.born) {
        if (grid.pocketSize(i, popLimit) <= popLimit) {
          matched.push(w);
          matchedCell.push(i);
          continue;
        }
        // teach the rule: right colour, pocket still too big (shown below unless this shot clears the level)
        hints.push(w);
      }
      seeds.push(i);
    }
    const res = grid.capture(seeds, trail, t, s.color, this.rand);
    const c = paletteAt(s.color);
    this.ripples.push({ x: s.x, y: s.y, t0: t, amp: 0.8 });

    if (res.total === 0) {
      this.popStreak = 0;
      if (this.phase === 'playing')
        for (const w of hints)
          this.events.push({ type: 'popup', x: w.x, y: w.y - 28, text: 'Trap it smaller', color: s.color, size: 0.55 });
      this.events.push({ type: 'seal-empty' });
      this.trauma = Math.min(1, this.trauma + 0.1);
      return;
    }

    // Matching wisps sealed into the new territory pop when the colour reaches them.
    const poppedWisps: Wisp[] = [];
    for (let k = 0; k < matched.length; k++) {
      const w = matched[k]!;
      const i = matchedCell[k]!;
      if (i < 0 || grid.state[i] !== SOLID) continue; // its pocket stayed open
      w.popAt = Math.max(t, grid.revealAt[i]!) + 0.05;
      poppedWisps.push(w);
    }
    const pops = poppedWisps.length;
    if (pops > 0) this.popStreak++;
    else this.popStreak = 0;

    const scored = scoreCapture(res.regions, s.deflections, pops, this.popStreak);
    let gained = scored.total;

    for (let idx = 0; idx < res.regions.length; idx++) {
      const r = res.regions[idx]!;
      const pts = scored.regionPoints[idx] ?? 0;
      if (this.phase === 'playing' && r.cells > 4) {
        const size = clamp(0.8 + Math.sqrt(r.cells) / 60, 0.8, 1.8);
        this.events.push({ type: 'popup', x: r.cx, y: r.cy, text: `+${pts}`, color: s.color, size });
      }
      // a ring of light at each captured region
      this.ripples.push({ x: r.cx, y: r.cy, t0: t + 0.1, amp: clamp(r.cells / 1500, 0.3, 1) });
    }

    if (scored.trick) {
      this.events.push({ type: 'trick' });
      const r0 = res.regions[0];
      if (this.phase === 'playing' && r0) {
        this.events.push({ type: 'popup', x: r0.cx, y: r0.cy - 28, text: 'Trick shot!', color: -1, size: 0.72 });
      }
    }

    for (const w of poppedWisps) {
      if (this.phase === 'playing')
        this.events.push({ type: 'popup', x: w.x, y: w.y - 30, text: `Pop! +${scored.popEach}`, color: s.color, size: 0.85 });
    }
    const firstPopped = poppedWisps[0];
    if (this.phase === 'playing' && scored.multiPopBonus > 0 && firstPopped) {
      this.events.push({
        type: 'popup',
        x: firstPopped.x,
        y: firstPopped.y - 56,
        text: `${scored.multiPopLabel} +${scored.multiPopBonus}`,
        color: -1,
        size: 0.95,
      });
    }
    if (this.phase === 'playing' && scored.streakBonus > 0 && firstPopped) {
      this.events.push({
        type: 'popup',
        x: firstPopped.x,
        y: firstPopped.y - (scored.multiPopBonus > 0 ? 80 : 56),
        text: `${this.popStreak}x Streak! +${scored.streakBonus}`,
        color: -1,
        size: 0.8,
      });
    }

    // Pegs swallowed by the new territory pop for a bonus.
    for (const p of this.pegs) {
      if (p.absorbedAt >= 0) continue;
      const i = grid.cellIndex(p.x, p.y);
      if (i >= 0 && grid.state[i] !== EMPTY) {
        p.absorbedAt = t + Math.max(0, grid.revealAt[i]! - t);
        gained += 150;
        if (this.phase === 'playing') this.events.push({ type: 'popup', x: p.x, y: p.y - 10, text: '+150', color: 0, size: 0.75 });
        this.events.push({ type: 'absorb' });
      }
    }

    for (const sp of this.spinners) {
      if (sp.absorbedAt >= 0) continue;
      const i = grid.cellIndex(sp.x, sp.y);
      if (i >= 0 && grid.state[i] !== EMPTY) {
        sp.absorbedAt = t + Math.max(0, grid.revealAt[i]! - t);
        gained += 200;
        if (this.phase === 'playing') this.events.push({ type: 'popup', x: sp.x, y: sp.y - 10, text: '+200', color: 0, size: 0.8 });
        this.events.push({ type: 'absorb' });
      }
    }
    for (const wl of this.wells) {
      if (wl.absorbedAt >= 0) continue;
      const i = grid.cellIndex(wl.x, wl.y);
      if (i >= 0 && grid.state[i] !== EMPTY) {
        wl.absorbedAt = t + Math.max(0, grid.revealAt[i]! - t);
        gained += 200;
        if (this.phase === 'playing') this.events.push({ type: 'popup', x: wl.x, y: wl.y - 10, text: '+200', color: 0, size: 0.8 });
        this.events.push({ type: 'absorb' });
      }
    }

    for (const o of this.orbs) {
      if (o.claimAt >= 0) continue;
      const i = grid.cellIndex(o.x, o.y);
      if (i >= 0 && grid.state[i] !== EMPTY) o.claimAt = t + Math.max(0, grid.revealAt[i]! - t);
    }

    if (this.phase === 'playing') {
      this.score += gained;
      this.stats.captured += res.total;
      this.stats.best = Math.max(this.stats.best, res.total);
      if (res.total >= grid.interior * 0.25) this.triggerHitStop(HIT_STOP_BIG);
    }
    this.trauma = Math.min(1, this.trauma + clamp(Math.sqrt(res.total) / 90, 0.08, 0.5));
    for (const i of trail) {
      if (Math.random() < 0.12) {
        const [x, y] = grid.cellCenter(i);
        this.particles.spawn(x, y, rand(-60, 60), rand(-60, 60), rand(0.3, 0.7), rand(2, 4), c, P_GLOW, 3);
      }
    }
    this.events.push({
      type: 'capture',
      cells: res.total,
      reveal: res.revealDuration,
      pops,
      regions: res.regions.length,
      combo: Math.max(1, this.popStreak),
      trick: scored.trick,
    });

    if (this.phase === 'playing') {
      const left = this.wisps.some((w) => w.popAt < 0);
      if (!left && pops > 0) {
        this.allPopped = true;
        this.levelClear();
      } else if (grid.fraction() >= this.spec.target) this.levelClear();
      if (this.phase === 'playing')
        for (const w of hints)
          if (w.popAt < 0) this.events.push({ type: 'popup', x: w.x, y: w.y - 28, text: 'Trap it smaller', color: s.color, size: 0.55 });
    }
    if (this.phase === 'title' && grid.fraction() > 0.6) {
      this.demoTimer = 3.5;
      this.transition(() => this.setupLevel(1, false));
    }
  }

  private breakTrail(w: Wisp) {
    const s = this.shot;
    this.shot = null;
    this.blotIgnore = null;
    this.popStreak = 0;
    const cells = this.grid.breakWet(this.t, this.t - this.cureTime());
    const color = s ? s.color : 1;
    const c = paletteAt(color);
    for (let k = 0; k < cells.length; k += 2) {
      const [x, y] = this.grid.cellCenter(cells[k]!);
      const a = rand(0, Math.PI * 2);
      const sp = rand(20, 160);
      this.particles.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 60, rand(0.5, 1.1), rand(2, 4.5), c, P_INK, 1.2, 600);
    }
    if (s) this.particles.burst(s.x, s.y, 30, 420, 0.6, 4, c, P_GLOW);
    this.particles.burst(w.x, w.y, 24, 300, 0.6, 4, [1, 1, 1], P_GLOW);
    // a few heavier droplets fly up out of the splash and fall back onto the page
    if (cells.length > 0) {
      const n = Math.min(7, Math.max(3, Math.ceil(cells.length / 10)));
      for (let k = 0; k < n; k++) {
        const [x, y] = this.grid.cellCenter(cells[(Math.random() * cells.length) | 0]!);
        const a = rand(0, Math.PI * 2);
        const sp = rand(30, 140);
        this.drops.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, z: 0, vz: rand(70, 160), size: rand(2, 3.6), color });
      }
    }
    w.hot = 1;
    w.defV -= 6;
    this.ripples.push({ x: w.x, y: w.y, t0: this.t, amp: 1 });
    this.trauma = Math.min(1, this.trauma + 0.55);
    this.events.push({ type: 'break' });
    if (this.phase === 'playing') {
      this.lives--;
      this.stats.breaks++;
      this.events.push({ type: 'lives' });
      this.events.push({ type: 'popup', x: w.x, y: w.y - 30, text: 'Splash!', color: color, size: 0.8 });
      if (this.lives === 1) this.events.push({ type: 'popup', x: WORLD_W / 2, y: ARENA_H / 2, text: 'Last drop!', color: 1, size: 1.1 });
      if (this.lives <= 0) {
        this.phase = 'dying';
        this.phaseTime = 0;
      }
    }
  }

  /** Droplets arc through the air; where one lands it leaves a faint stain. */
  private updateDrops(dt: number) {
    const drag = Math.exp(-1.5 * dt);
    let keep = 0;
    for (const d of this.drops) {
      d.x = clamp(d.x + d.vx * dt, 6, WORLD_W - 6);
      d.y = clamp(d.y + d.vy * dt, 6, ARENA_H - 6);
      d.vx *= drag;
      d.vy *= drag;
      d.vz -= 520 * dt;
      d.z += d.vz * dt;
      if (d.z > 0) {
        this.drops[keep++] = d;
        continue;
      }
      const sp = Math.hypot(d.vx, d.vy) || 1;
      this.stains.push({
        x: d.x,
        y: d.y,
        r: d.size * rand(1.5, 2.2),
        color: d.color,
        t: this.t,
        dx: d.vx / sp,
        dy: d.vy / sp,
        seed: Math.random(),
      });
    }
    this.drops.length = keep;
    if (this.stains.length > 90) this.stains.splice(0, this.stains.length - 90);
  }

  private levelClear() {
    this.phase = 'clearing';
    this.phaseTime = 0;
    const filledCells = this.grid.fillAll(this.t, this.queue[0] ?? 1, this.rand);
    let unclaimedOrbs = 0;
    for (const o of this.orbs) {
      if (o.claimAt >= 0) continue;
      unclaimedOrbs++;
      this.particles.burst(o.x, o.y, 20, 260, 0.6, 4, POWER_RGB[o.kind], P_GLOW);
    }
    const breakdown = scoreLevelClear({
      level: this.level,
      lives: this.lives,
      shots: this.stats.shots,
      filledCells,
      allPopped: this.allPopped,
      breaks: this.stats.breaks,
      unclaimedOrbs,
    });
    this.clearBonus = breakdown.total;
    this.score += this.clearBonus;
    // bank the score now, so a run abandoned after this still counts
    this.save.recordScore(this.score);
    if (this.daily) {
      this.dailyCleared = Math.max(this.dailyCleared, this.level);
      if (this.level >= DAILY_LEVELS) {
        this.dailyDone = true;
        this.save.recordDaily({
          date: this.dailyDate,
          score: this.score,
          cleared: DAILY_LEVELS,
          lives: Math.max(0, this.lives),
        });
      }
    } else {
      this.save.setRun({
        level: this.level + 1,
        score: this.score,
        lives: Math.min(this.lives + 1, MAX_LIVES),
        hardCharges: this.hardCharges,
        bestBefore: this.bestBeforeRun,
      });
    }
    if (this.allPopped)
      this.events.push({ type: 'popup', x: WORLD_W / 2, y: ARENA_H * 0.45, text: 'All wisps popped!', color: -1, size: 1.1 });
    this.wisps.forEach((w, i) => {
      if (w.popAt < 0) w.popAt = this.t + 0.5 + i * 0.22;
    });
    for (const p of this.pegs) if (p.absorbedAt < 0) p.absorbedAt = this.t + 0.3 + this.rand() * 0.8;
    for (const sp of this.spinners) if (sp.absorbedAt < 0) sp.absorbedAt = this.t + 0.3 + this.rand() * 0.8;
    for (const wl of this.wells) if (wl.absorbedAt < 0) wl.absorbedAt = this.t + 0.3 + this.rand() * 0.8;
    this.orbs = [];
    this.freezeUntil = 0;
    this.quickDryUntil = 0;
    this.events.push({ type: 'levelclear', bonus: this.clearBonus });
  }

  private updateWisps(dt: number) {
    const grid = this.grid;
    const n = this.contactTmp;
    const t = this.t;
    const cure = this.cureTime();
    for (let wi = 0; wi < this.wisps.length; wi++) {
      const w = this.wisps[wi]!;
      w.px = w.x;
      w.py = w.y;
      if (w.popAt >= 0 && t >= w.popAt) {
        this.particles.burst(w.x, w.y, 40, 380, 0.8, 5, [0.85, 0.95, 1], P_GLOW);
        this.ripples.push({ x: w.x, y: w.y, t0: t, amp: 0.7 });
        this.triggerHitStop(HIT_STOP_POP);
        this.events.push({ type: 'wisp-pop', i: wi, combo: Math.max(1, this.popStreak) });
        this.wisps.splice(wi, 1);
        wi--;
        continue;
      }
      if (t < w.born) continue;
      if (w.popAt >= 0) {
        // sealed in: hold still and swell until the colour reaches it
        w.vx *= 0.9;
        w.vy *= 0.9;
        continue;
      }
      w.hot = Math.max(0, w.hot - dt * 1.5);
      w.biteCd -= dt;
      w.kick = Math.max(0, w.kick - dt);
      const shot = this.shot;
      const hardInk = !!shot && shot.hard;
      // Freeze slows the whole wisp clock (movement and steering).
      const wdt = this.frozen() ? dt * 0.3 : dt;

      // Hunters steer toward the nearest wet ink.
      let boost = 1;
      if (w.kind === 'hunter') {
        // a freshly knocked hunter is dazed and doesn't steer
        // grace: hunters only notice a shot once it has been out a moment (longer on their first levels)
        const grace = this.level <= 8 ? 0.9 : 0.45;
        const target = shot && shot.inOpen && !hardInk && w.kick <= 0 && shot.age > grace ? this.findNearestWet(w.x, w.y) : null;
        w.hunting = Math.max(0, Math.min(1, w.hunting + (target ? dt * 3 : -dt * 2)));
        if (target) {
          const desired = Math.atan2(target[1] - w.y, target[0] - w.x);
          const cur = Math.atan2(w.vy, w.vx);
          let da = desired - cur;
          da = Math.atan2(Math.sin(da), Math.cos(da));
          const tr = this.level <= 8 ? 1.8 : 2.6;
          const turn = clamp(da, -tr * wdt, tr * wdt);
          const sp = Math.hypot(w.vx, w.vy);
          w.vx = Math.cos(cur + turn) * sp;
          w.vy = Math.sin(cur + turn) * sp;
          boost = 1.3;
        }
      }

      // gravity wells pull wisps in
      for (const g of this.wells) {
        if (g.absorbedAt >= 0 || t < g.born) continue;
        const dx = g.x - w.x;
        const dy = g.y - w.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > WELL_RANGE * WELL_RANGE) continue;
        const d = Math.sqrt(d2) || 1;
        const fall = 1 - d / WELL_RANGE;
        const a = (WELL_WISP_PULL * fall * fall) / (d2 + 1600);
        w.vx += (dx / d) * a * wdt;
        w.vy += (dy / d) * a * wdt;
      }

      // deformation spring (jelly squash on impact)
      w.defV += (-520 * w.def - 9 * w.defV) * dt;
      w.def = clamp(w.def + w.defV * dt, -0.4, 0.4);

      const nx = w.x + w.vx * wdt;
      const ny = w.y + w.vy * wdt;
      // wisps bounce off territory, cured ink, and all of a hard-ink ribbon
      if (grid.contact(nx, ny, w.r, n, hardInk, t - cure)) {
        const dot = w.vx * n.nx + w.vy * n.ny;
        if (dot < 0) {
          w.vx -= 2 * dot * n.nx;
          w.vy -= 2 * dot * n.ny;
          this.impact(w, n.nx, n.ny, -dot);
          if (w.kind === 'eater' && w.biteCd <= 0 && this.phase === 'playing' && !this.wipe) this.bite(w, n.nx, n.ny);
        } else {
          w.x = nx;
          w.y = ny;
        }
      } else {
        w.x = nx;
        w.y = ny;
      }
      // pegs, bumpers, spinners, well cores
      const hit = this.collideBody(w, w.r);
      if (hit.kind !== HIT_NONE) {
        const i = hit.index;
        if (hit.kind === HIT_BUMPER) {
          const p = this.pegs[i];
          const sp = Math.max(BUMPER_KICK, Math.hypot(w.vx, w.vy));
          w.vx = hit.nx * sp;
          w.vy = hit.ny * sp;
          w.kick = Math.max(w.kick, KNOCK_TIME * 0.7);
          if (p) {
            p.flash = 1;
            p.wobV += 10;
          }
          this.impact(w, hit.nx, hit.ny, sp * 0.8);
          this.events.push({ type: 'bumper' });
        } else {
          if (hit.kind === HIT_SPINNER) {
            // the bar's surface is moving: it swats the wisp along
            const sp = this.spinners[i];
            if (sp) {
              const sw = sp.w * (this.frozen() ? 0.3 : 1);
              w.vx += -sw * (this.spinPt.y - sp.y) * 1.6;
              w.vy += sw * (this.spinPt.x - sp.x) * 1.6;
              sp.flash = Math.max(sp.flash, 0.5);
            }
          } else if (hit.kind === HIT_PEG) {
            const p = this.pegs[i];
            if (p) p.wobV += 4;
          }
          if (hit.speed > 0) this.impact(w, hit.nx, hit.ny, hit.speed);
        }
      }
      // never rest inside territory (collisions can push a wisp into it)
      if (grid.stateAt(w.x, w.y) === SOLID) {
        const e = grid.nearestEmpty(w.x, w.y, 10);
        if (e) {
          w.x = e[0];
          w.y = e[1];
        }
      }

      // touching still-soft wet ink splashes the trail (cured or hard ink just repels)
      if (shot && !hardInk && grid.wetNear(w.x, w.y, w.r * 0.85, t - cure)) {
        this.breakTrail(w);
      }

      // keep speed near nominal (gentle, so collisions still read as physical)
      // after a knock it coasts back down slowly, so the shove reads
      const sp = Math.hypot(w.vx, w.vy) || 1;
      const k = 1 + ((w.speed * boost) / sp - 1) * Math.min(1, dt * (w.kick > 0 ? 0.7 : 2));
      w.vx *= k;
      w.vy *= k;
    }

    // wisp vs wisp: equal-mass elastic collisions
    for (let i = 0; i < this.wisps.length; i++) {
      const a = this.wisps[i]!;
      if (t < a.born || a.popAt >= 0) continue;
      for (let j = i + 1; j < this.wisps.length; j++) {
        const b = this.wisps[j]!;
        if (t < b.born || b.popAt >= 0) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const R = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= R * R || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const ux = dx / d;
        const uy = dy / d;
        const rel = (a.vx - b.vx) * ux + (a.vy - b.vy) * uy;
        const push = (R - d) / 2;
        const ax = a.x - ux * push;
        const ay = a.y - uy * push;
        const bx = b.x + ux * push;
        const by = b.y + uy * push;
        // only separate into open space
        if (grid.stateAt(ax, ay) === EMPTY) {
          a.x = ax;
          a.y = ay;
        }
        if (grid.stateAt(bx, by) === EMPTY) {
          b.x = bx;
          b.y = by;
        }
        if (rel > 0) {
          a.vx -= rel * ux;
          a.vy -= rel * uy;
          b.vx += rel * ux;
          b.vy += rel * uy;
          this.impact(a, -ux, -uy, rel * 0.5);
          this.impact(b, ux, uy, rel * 0.5);
        }
      }
    }
  }

  /** Nearest still-soft wet-ink cell centre to (x, y), sampling long trails sparsely. */
  findNearestWet(x: number, y: number): [number, number] | null {
    // wetList is in the order the ink was laid, so the still-soft ink (the
    // only kind a hunter can splash) is its newest tail; cured ink isn't prey
    const L = this.grid.wetList;
    const wetAt = this.grid.wetAt;
    const softAfter = this.t - this.cureTime();
    let from = L.length;
    while (from > 0 && wetAt[L[from - 1]!]! > softAfter) from--;
    const n = L.length - from;
    if (n === 0) return null;
    const stride = Math.max(1, Math.floor(n / 160));
    let bx = 0;
    let by = 0;
    let bd = Infinity;
    for (let k = from; k < L.length; k += stride) {
      const i = L[k]!;
      const cx = ((i % GW) + 0.5) * CELL;
      const cy = (Math.floor(i / GW) + 0.5) * CELL;
      const d = (cx - x) ** 2 + (cy - y) ** 2;
      if (d < bd) {
        bd = d;
        bx = cx;
        by = cy;
      }
    }
    return [bx, by];
  }

  /** Eater bites a chunk of territory where it bounced. */
  private bite(w: Wisp, nx: number, ny: number) {
    const bx = w.x - nx * (w.r + 4);
    const by = w.y - ny * (w.r + 4);
    const eaten = this.grid.erode(bx, by, 11, this.t);
    w.biteCd = 0.6;
    if (eaten.length === 0) return;
    for (let k = 0; k < eaten.length; k += 2) {
      const cell = eaten[k]!;
      const [x, y] = this.grid.cellCenter(cell);
      const c = paletteAt(this.grid.color[cell]!);
      this.particles.spawn(
        x,
        y,
        nx * rand(40, 140) + rand(-50, 50),
        ny * rand(40, 140) + rand(-50, 50),
        rand(0.4, 0.8),
        rand(2, 3.5),
        c,
        P_INK,
        2,
        300,
      );
    }
    w.defV -= 3;
    this.ripples.push({ x: bx, y: by, t0: this.t, amp: 0.25 });
    this.events.push({ type: 'bite' });
  }

  private updateOrbs(dt: number) {
    const grid = this.grid;
    const n = this.contactTmp;
    const t = this.t;
    let free = 0;
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i]!;
      o.px = o.x;
      o.py = o.y;
      if (o.claimAt >= 0) {
        if (t >= o.claimAt) {
          this.applyPower(o);
          this.orbs.splice(i, 1);
          i--;
        }
        continue;
      }
      free++;
      if (t < o.born) continue;
      const nx = o.x + o.vx * dt;
      const ny = o.y + o.vy * dt;
      if (grid.contact(nx, ny, ORB_RADIUS, n)) {
        const dot = o.vx * n.nx + o.vy * n.ny;
        if (dot < 0) {
          o.vx -= 2 * dot * n.nx;
          o.vy -= 2 * dot * n.ny;
        } else {
          o.x = nx;
          o.y = ny;
        }
      } else {
        o.x = nx;
        o.y = ny;
      }
      this.collideBody(o, ORB_RADIUS);
    }
    if (this.phase === 'playing' && free < this.spec.powerups) {
      this.orbTimer -= dt;
      if (this.orbTimer <= 0) {
        this.spawnOrb(t);
        this.orbTimer = 12;
      }
    }
  }

  /**
   * Fire a claimed orb's power. `shot` is the ribbon that hit it, if any:
   * hard ink / prism collected that way apply to that very ribbon.
   */
  private applyPower(o: PowerOrb, shot: Shot | null = null) {
    const c = POWER_RGB[o.kind];
    this.particles.burst(o.x, o.y, 36, 420, 0.9, 5, c, P_GLOW);
    this.ripples.push({ x: o.x, y: o.y, t0: this.t, amp: 0.9 });
    if (this.phase !== 'playing') return;
    let label = '';
    if (o.kind === 'freeze') {
      this.freezeUntil = Math.max(this.freezeUntil, this.t) + FREEZE_TIME;
      label = 'Freeze!';
    } else if (o.kind === 'harden') {
      if (shot && !shot.hard) {
        shot.hard = true;
        label = 'Hard ink: this ribbon!';
      } else {
        this.hardCharges = Math.min(this.hardCharges + 1, MAX_HARD_CHARGES);
        label = 'Hard ink +1';
      }
    } else if (o.kind === 'prism') {
      if (shot && !shot.prism) {
        shot.prism = true;
        label = 'Prism: any color!';
      } else {
        this.prismReady = true;
        label = 'Prism ink!';
      }
    } else if (o.kind === 'quickdry') {
      this.quickDryUntil = Math.max(this.quickDryUntil, this.t) + QUICK_DRY_TIME;
      label = 'Quick-dry!';
    } else if (o.kind === 'blot') {
      if (shot) {
        this.grid.stampSolid(o.x, o.y, 26, this.t, shot.color);
        this.blotIgnore = { x: o.x, y: o.y, r: 26 + SHOT_COLLIDE + CELL };
        label = 'Ink blot!';
      } else {
        this.score += 250;
        label = '+250 Blot!';
      }
    } else {
      this.lives = Math.min(this.lives + 1, MAX_LIVES);
      this.events.push({ type: 'lives' });
      label = '+1 drop';
    }
    this.events.push({ type: 'popup', x: o.x, y: o.y - 18, text: label, color: -1, size: 0.75 });
    this.events.push({ type: 'power', kind: o.kind });
  }

  private impact(w: Wisp, nx: number, ny: number, speed: number) {
    w.defX = nx;
    w.defY = ny;
    w.defV -= speed * 0.012;
  }

  private updatePegs(dt: number) {
    this.placePegs(dt);
    const slow = this.frozen() ? 0.3 : 1;
    for (const sp of this.spinners) {
      sp.pa = sp.angle;
      if (sp.absorbedAt < 0) sp.angle += sp.w * dt * slow;
      sp.flash = Math.max(0, sp.flash - dt * 3);
      if (sp.absorbedAt >= 0 && !sp.popped && this.t >= sp.absorbedAt) {
        sp.popped = true;
        this.particles.burst(sp.x, sp.y, 32, 340, 0.8, 4.5, [1, 0.9, 1], P_GLOW);
        this.ripples.push({ x: sp.x, y: sp.y, t0: this.t, amp: 0.6 });
      }
    }
    for (const wl of this.wells) {
      wl.flash = Math.max(0, wl.flash - dt * 2.5);
      if (wl.absorbedAt >= 0 && !wl.popped && this.t >= wl.absorbedAt) {
        wl.popped = true;
        this.particles.burst(wl.x, wl.y, 32, 340, 0.8, 4.5, [1, 0.9, 1], P_GLOW);
        this.ripples.push({ x: wl.x, y: wl.y, t0: this.t, amp: 0.6 });
      }
    }
    for (const p of this.pegs) {
      // a drifter that wanders into territory is swallowed
      if (p.orbitR > 0 && p.absorbedAt < 0 && this.t > p.born && this.phase === 'playing') {
        if (this.grid.stateAt(p.x, p.y) !== EMPTY) {
          p.absorbedAt = this.t;
          this.score += 150;
          this.events.push({ type: 'popup', x: p.x, y: p.y - 10, text: '+150', color: 0, size: 0.75 });
          this.events.push({ type: 'absorb' });
        }
      }
      p.flash = Math.max(0, p.flash - dt * 3);
      p.wobV += (-700 * p.wob - 10 * p.wobV) * dt;
      p.wob += p.wobV * dt;
      if (p.absorbedAt >= 0 && !p.popped && this.t >= p.absorbedAt) {
        p.popped = true;
        this.particles.burst(p.x, p.y, 26, 300, 0.7, 4, [1, 1, 1], P_GLOW);
        this.ripples.push({ x: p.x, y: p.y, t0: this.t, amp: 0.5 });
      }
    }
  }

  private updateDemo(dt: number) {
    if (this.wipe) return;
    this.demoTimer -= dt;
    // wander the launcher around the walls
    const L = this.launcher;
    if (!this.shot && this.demoTimer < 0.9 && this.demoTimer + dt >= 0.9) {
      L.targetS = wrapS(L.s + randRange(-0.3, 0.3, this.rand) * TRACK_LENGTH);
    }
    const target = Math.atan2(L.ny, L.nx) + Math.sin(this.t * 0.7) * 0.9;
    let da = target - L.angle;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    L.angle = this.clampAim(L.angle + da * Math.min(1, dt * 3));
    if (this.demoTimer <= 0 && !this.shot) {
      this.fire();
      this.demoTimer = randRange(1.8, 2.8, this.rand);
    }
  }

  // ---------------------------------------------------------------- queries

  /**
   * Which wisps would the shot as aimed pop? Trace it like predict(), draw its
   * ink into a what-if copy of the board, then apply seal()'s rule: a wisp
   * wearing the loaded colour (or any colour with Prism) pops if its pocket is
   * small enough and no other wisp holds that pocket open.
   */
  private updatePopPreview() {
    const out = this.popPreview;
    if (!this.aimPreviewEnabled || this.phase !== 'playing' || this.shot || this.wipe) {
      out.length = 0;
      this.previewCache.gridVer = -1;
      return;
    }
    const L = this.launcher;
    const color = this.queue[0] ?? -1;
    const prism = this.prismReady;
    const grid = this.grid;
    const cache = this.previewCache;
    const changed =
      cache.s !== L.s ||
      cache.angle !== L.angle ||
      cache.color !== color ||
      cache.prism !== prism ||
      cache.gridVer !== grid.version ||
      cache.bounces !== this.bounces;
    // Throttle: at most 20 Hz while sliding/aiming (never 120 Hz), and ~8 Hz while stationary for moving wisps.
    const minInterval = changed ? 0.05 : 0.12;
    if (this.t - this.previewAt < minInterval) return;
    this.previewAt = this.t;
    cache.s = L.s;
    cache.angle = L.angle;
    cache.color = color;
    cache.prism = prism;
    cache.gridVer = grid.version;
    cache.bounces = this.bounces;

    out.length = 0;
    if (!this.wisps.some((w) => w.popAt < 0 && this.t >= w.born && (prism || w.color === color))) return;
    const st = this.previewState;
    st.set(grid.state);
    const dx = Math.cos(L.angle);
    const dy = Math.sin(L.angle);
    const [ox, oy] = this.launchOrigin(dx, dy);
    const m: Mover = { x: ox, y: oy, vx: dx, vy: dy, inOpen: false, contacts: 0 };
    let landed = false;
    for (let i = 0; i < 2600; i++) {
      const r = this.moveShot(m, 2, this.bounces, undefined, this.previewSpinPt);
      if (m.inOpen) grid.stampInto(st, m.x, m.y, TRAIL_STAMP);
      if (r === END) {
        grid.stampInto(st, m.x + m.vx * 3, m.y + m.vy * 3, TRAIL_STAMP);
        landed = true;
        break;
      }
      if (!m.inOpen && i * 2 > 1600) break;
    }
    if (!landed) return;
    const limit = Math.round(grid.interior * POP_POCKET);
    for (const w of this.wisps) {
      if (w.popAt >= 0 || this.t < w.born || (!prism && w.color !== color)) continue;
      const i = grid.cellIndex(w.x, w.y);
      if (i < 0 || st[i] !== EMPTY) continue; // the ribbon would run into it: a splash, not a pop
      if (grid.pocketSizeIn(st, i, limit) > limit) continue;
      // any wisp that isn't popping with it holds the pocket open
      const held = this.wisps.some(
        (o) => o !== w && o.popAt < 0 && (this.t < o.born || (!prism && o.color !== color)) && grid.inLastPocket(grid.cellIndex(o.x, o.y)),
      );
      if (!held) out.push(w);
    }
  }

  /** Trace the path the next shot will take, for the dotted aiming guide. */
  predict(out: number[], marks: number[], open?: number[]): number {
    out.length = 0;
    marks.length = 0;
    if (open) open.length = 0;
    const L = this.launcher;
    const dx = Math.cos(L.angle);
    const dy = Math.sin(L.angle);
    const [ox, oy] = this.launchOrigin(dx, dy);
    const m: Mover = { x: ox, y: oy, vx: dx, vy: dy, inOpen: false, contacts: 0 };
    const spacing = 16;
    let acc = 0;
    let travelled = 0;
    for (let i = 0; i < 2600; i++) {
      const r = this.moveShot(m, 2, this.bounces, undefined, this.previewSpinPt);
      travelled += 2;
      if (r === BOUNCE) marks.push(m.x, m.y, 1);
      else if (r === PEG || r === SPIN || r === CORE) marks.push(m.x, m.y, 0);
      if (r === END) {
        marks.push(m.x + m.vx * 3, m.y + m.vy * 3, 2);
        break;
      }
      if (!m.inOpen && travelled > 1600) break;
      acc += 2;
      if (acc >= spacing) {
        acc -= spacing;
        out.push(m.x, m.y, travelled);
        if (open) open.push(m.inOpen ? 1 : 0);
      }
    }
    return travelled;
  }

  progress() {
    return this.grid.fraction();
  }

  /**
   * Deal the next ink. Usually a colour some live wisp wears, so a pop is
   * always within reach; otherwise any of the level's colours. Guarantees no
   * adjacent duplicates whenever a distinct colour exists in the eligible pool.
   */
  dealInk(): number {
    const live = this.wisps.filter((w) => w.popAt < 0 && w.color > 0);
    const pool = this.levelColors;
    const prev = this.queue.length > 0 ? this.queue[this.queue.length - 1] : -1;

    if (this.level <= 2 && live.length > 0) {
      const liveAlt = live.filter((w) => w.color !== prev);
      if (liveAlt.length > 0) return liveAlt[(this.rand() * liveAlt.length) | 0]!.color;
      return live[(this.rand() * live.length) | 0]!.color;
    }

    if (live.length > 0 && this.rand() < QUEUE_MATCH) {
      const liveAlt = live.filter((w) => w.color !== prev);
      if (liveAlt.length > 0) return liveAlt[(this.rand() * liveAlt.length) | 0]!.color;
      if (pool.length <= 1) return live[(this.rand() * live.length) | 0]!.color;
    }

    const poolAlt = pool.filter((c) => c !== prev);
    if (poolAlt.length > 0) return poolAlt[(this.rand() * poolAlt.length) | 0]!;
    return pool[(this.rand() * pool.length) | 0] ?? 1;
  }
}
