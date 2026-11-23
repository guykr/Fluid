import {
  INK_CURE_TIME,
  ALL_POPPED_BONUS,
  ARENA_H,
  BUMPER_KICK,
  CELL,
  KNOCK_SPEED,
  KNOCK_TIME,
  FREEZE_TIME,
  GW,
  INTROS,
  INK_COLORS,
  MAX_BOUNCES,
  SCORE_MULT,
  MIN_AIM,
  PALETTE,
  POP_POCKET,
  POP_POINTS,
  QUEUE_MATCH,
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
  WISP_RADIUS,
  WORLD_W,
  levelSpec,
  type LevelSpec,
  type PowerKind,
} from './config';
import { EMPTY, Grid, SOLID, type ContactOut } from './grid';
import { SaveStore } from './save';
import { clamp, rand } from './math';
import { P_GLOW, P_INK, Particles } from './particles';
import { TRACK_HOME, TRACK_LENGTH, trackAt, trackDelta, trackNearest, wrapS, type TrackPos } from './track';
import { POWER_COLORS as POWER_RGB } from './config';

/** Keyboard turret steering (rail units and seconds). */
export const KEY_SPEED_MIN = 180; // first moment of a hold: precise
export const KEY_SPEED_MAX = 950; // after the ramp: a lap in about 3.5 s
export const KEY_RAMP = 0.45; // seconds from min to max speed
export const KEY_FINE_SPEED = 90; // with Shift held
export const KEY_TAP_WINDOW = 0.12; // a key released sooner than this is a tap...
export const KEY_TAP_STEP = 10; // ...which moves exactly this far

export type Phase = 'title' | 'playing' | 'clearing' | 'cleared' | 'dying' | 'gameover';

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

export type WispKind = 'normal' | 'hunter' | 'eater';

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
  | { type: 'capture'; cells: number; reveal: number; pops: number; regions: number }
  | { type: 'seal-empty' }
  | { type: 'popup'; x: number; y: number; text: string; color: number; size: number }
  | { type: 'break' }
  | { type: 'absorb' }
  | { type: 'wisp-pop'; i: number }
  | { type: 'levelclear'; bonus: number }
  | { type: 'gameover'; best: boolean }
  | { type: 'levelstart'; level: number; target: number; bouncy: boolean }
  | { type: 'swap' }
  | { type: 'lives' }
  | { type: 'power'; kind: PowerKind }
  | { type: 'bite' }
  | { type: 'intro'; cards: { title: string; text: string }[] };

interface Mover {
  x: number;
  y: number;
  vx: number;
  vy: number;
  inOpen: boolean;
  contacts: number;
}

const MOVE = 0;
const BOUNCE = 1;
const PEG = 2; // round peg or bumper (this.pegHit)
const END = 3;
const SPIN = 4; // spinner bar (this.spinHit)
const CORE = 5; // gravity well core (this.wellHit)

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

export class Game {
  grid = new Grid();
  particles = new Particles(3500);
  wisps: Wisp[] = [];
  pegs: Peg[] = [];
  spinners: Spinner[] = [];
  wells: Well[] = [];
  orbs: PowerOrb[] = [];
  freezeUntil = 0;
  hardCharges = 0;
  private orbTimer = 0;
  shot: Shot | null = null;
  ripples: Ripple[] = [];
  /** Splash droplets in the air: they arc out of a splashed ribbon and fall onto the page. */
  drops: { x: number; y: number; vx: number; vy: number; z: number; vz: number; size: number; color: number }[] = [];
  /** Wisps the shot as aimed would pop if it landed now (refreshed a few times a second). */
  popPreview: Wisp[] = [];
  private previewState = new Uint8Array(this.grid.n);
  private previewAt = -1;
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
  private pegHit = -1;
  private spinHit = -1;
  private wellHit = -1;
  // filled by closestOnSpinner()
  private cx = 0;
  private cy = 0;
  // filled by collideBody(): the obstacle normal and closing speed of the last hit
  private hitNx = 0;
  private hitNy = 0;
  private hitSpeed = 0;
  private hitIndex = -1;

  private trackTmp: TrackPos = { x: 0, y: 0, nx: 0, ny: -1 };

  /** Save data: the run (at each level start), records and settings. */
  save: SaveStore;

  constructor(save: SaveStore = new SaveStore()) {
    this.save = save;
    this.placeLauncher(WORLD_W / 2, ARENA_H);
    this.queue = [this.randomInk(), this.randomInk(), this.randomInk()];
    this.setupLevel(1, false);
    this.phase = 'title';
  }

  // ---------------------------------------------------------------- flow

  /** A new run from level 1 (drops any saved run; level 1's start saves the new one). */
  startGame() {
    this.save.setRun(null);
    this.bestBeforeRun = this.best;
    this.score = 0;
    this.lives = 3;
    this.level = 1;
    this.hardCharges = 0;
    this.transition(() => {
      this.setupLevel(1, true);
      this.phase = 'playing';
    });
  }

  /**
   * Resume the saved run: its level restarts fresh with the score, drops and
   * hard-ink charges it had when that level began. False if there is no run.
   */
  continueRun(): boolean {
    const run = this.save.data.run;
    if (!run || this.wipe) return false;
    this.bestBeforeRun = run.bestBefore ?? this.best;
    this.score = run.score;
    this.lives = run.lives;
    this.hardCharges = run.hardCharges;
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
    this.transition(() => {
      this.level++;
      this.lives = Math.min(this.lives + 1, 6);
      this.events.push({ type: 'lives' });
      this.setupLevel(this.level, true);
      this.phase = 'playing';
    });
  }

  toTitle() {
    this.transition(() => {
      this.setupLevel(1, false);
      this.phase = 'title';
    });
  }

  private transition(mid: () => void) {
    if (this.wipe) return; // already transitioning
    this.shot = null;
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

  setupLevel(level: number, announce: boolean) {
    this.level = level;
    this.spec = levelSpec(level);
    this.bounces = this.spec.wallBounces;
    this.wallHit = { x: 0, y: 0, t: -10 };
    this.grid.reset();
    this.shot = null;
    this.particles.clear();
    this.drops.length = 0;
    this.stains.length = 0;
    this.stats = { shots: 0, captured: 0, best: 0, breaks: 0 };
    this.pegs = [];
    this.wisps = [];
    const t = this.t;

    this.spinners = [];
    this.wells = [];
    let guard = 0;

    // Gravity wells first: they need the most room.
    while (this.wells.length < this.spec.wells && guard++ < 2000) {
      const x = rand(120, WORLD_W - 120);
      const y = rand(150, ARENA_H - 330);
      if (this.blocked(x, y, WELL_CORE, 150)) continue;
      this.wells.push({ x, y, flash: 0, seed: rand(0, 100), born: t + 0.3 + this.wells.length * 0.1, absorbedAt: -1, popped: false });
    }

    guard = 0;
    while (this.spinners.length < this.spec.spinners && guard++ < 2000) {
      const len = rand(40, 56);
      const x = rand(len + 40, WORLD_W - len - 40);
      const y = rand(110, ARENA_H - 270);
      if (this.blocked(x, y, len, 50)) continue;
      const a = rand(0, Math.PI);
      this.spinners.push({
        x,
        y,
        len,
        angle: a,
        pa: a,
        w: rand(0.6, 1.1) * (Math.random() < 0.5 ? -1 : 1),
        flash: 0,
        born: t + 0.35 + this.spinners.length * 0.08,
        absorbedAt: -1,
        popped: false,
      });
    }

    // Pegs, then bumpers: spread out, away from the launcher zone and walls.
    guard = 0;
    const roundTotal = this.spec.pegs + this.spec.bumpers;
    while (this.pegs.length < roundTotal && guard++ < 2000) {
      const bumper = this.pegs.length >= this.spec.pegs;
      const r = bumper ? rand(15, 19) : rand(12, 22);
      const x = rand(60, WORLD_W - 60);
      const y = rand(70, ARENA_H - 230);
      if (this.blocked(x, y, r, 80)) continue;
      const drift = !bumper && this.pegs.length < this.spec.drifters;
      const orbitR = drift ? rand(30, 60) : 0;
      if (drift && (x - orbitR < 50 || x + orbitR > WORLD_W - 50 || y - orbitR * 0.6 < 60)) continue;
      this.pegs.push({
        x,
        y,
        r: drift ? r * 0.85 : r,
        flash: 0,
        wob: 0,
        wobV: 0,
        born: t + 0.3 + this.pegs.length * 0.07,
        absorbedAt: -1,
        popped: false,
        px: x,
        py: y,
        ox: x,
        oy: y,
        orbitR,
        orbitW: drift ? rand(0.5, 0.9) * (Math.random() < 0.5 ? -1 : 1) : 0,
        phase: rand(0, Math.PI * 2),
        bumper,
      });
    }
    this.placePegs(0);

    // This level's colours: a random subset of the inks.
    const inks = INK_COLORS.slice().sort(() => Math.random() - 0.5);
    this.levelColors = inks.slice(0, this.spec.colors);
    this.allPopped = false;

    // Wisps: in the upper part of the board.
    guard = 0;
    while (this.wisps.length < this.spec.wisps && guard++ < 2000) {
      const x = rand(60, WORLD_W - 60);
      const y = rand(60, ARENA_H * 0.6);
      if (this.blocked(x, y, WISP_RADIUS, 20)) continue;
      if (this.wisps.some((w) => Math.hypot(w.x - x, w.y - y) < WISP_RADIUS * 4)) continue;
      const a = rand(0, Math.PI * 2);
      const idx = this.wisps.length;
      const kind: WispKind = idx < this.spec.hunters ? 'hunter' : idx < this.spec.hunters + this.spec.eaters ? 'eater' : 'normal';
      const s = this.spec.wispSpeed * rand(0.9, 1.1) * (kind === 'eater' ? 0.8 : 1);
      this.wisps.push({
        kind,
        // deal colours round-robin so wisps differ while colours last
        color: this.levelColors[idx % this.levelColors.length],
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
        seed: Math.random() * 100,
        born: t + 0.6 + this.wisps.length * 0.12,
        popAt: -1,
        hot: 0,
      });
    }
    // a fresh ink queue dealt from this level's colours
    this.queue = [];
    for (let i = 0; i < 3; i++) this.queue.push(this.randomInk());
    this.orbs = [];
    this.freezeUntil = 0;
    for (let i = 0; i < this.spec.powerups; i++) this.spawnOrb(t + 1.4 + i * 0.5);
    this.orbTimer = 12;
    if (announce) {
      // the run is saved as it stands at each level start, so Continue
      // replays this level fresh with the same score, drops and charges
      this.save.setRun({
        level,
        score: this.score,
        lives: Math.max(1, this.lives),
        hardCharges: this.hardCharges,
        bestBefore: this.bestBeforeRun,
      });
      this.events.push({ type: 'levelstart', level, target: this.spec.target, bouncy: this.spec.wallBounces > 0 });
      const intro = INTROS[level];
      if (intro) this.events.push({ type: 'intro', cards: [intro] });
    }
  }

  /** True if a circle at (x, y) of radius r would crowd an obstacle (by `gap`). */
  private blocked(x: number, y: number, r: number, gap: number) {
    for (const p of this.pegs) if (Math.hypot(p.x - x, p.y - y) < p.r + r + gap) return true;
    for (const sp of this.spinners) if (Math.hypot(sp.x - x, sp.y - y) < sp.len + r + gap) return true;
    for (const w of this.wells) if (Math.hypot(w.x - x, w.y - y) < WELL_CORE + 40 + r + gap) return true;
    return false;
  }

  /** Closest point on a spinner's centre line to (x, y), into this.cx / this.cy. */
  private closestOnSpinner(sp: Spinner, x: number, y: number) {
    const ux = Math.cos(sp.angle);
    const uy = Math.sin(sp.angle);
    const k = clamp((x - sp.x) * ux + (y - sp.y) * uy, -sp.len, sp.len);
    this.cx = sp.x + ux * k;
    this.cy = sp.y + uy * k;
  }

  /**
   * Push a round body out of every live obstacle it overlaps and reflect its
   * velocity. Returns what it hit last (HIT_*), with the normal in hitNx/hitNy,
   * the closing speed in hitSpeed and the obstacle index in hitIndex.
   */
  private collideBody(b: Body, r: number): number {
    let hit = HIT_NONE;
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
      this.hitNx = ux;
      this.hitNy = uy;
      this.hitSpeed = Math.max(0, -dot);
      if (dot < 0) {
        b.vx -= 2 * dot * ux;
        b.vy -= 2 * dot * uy;
      }
      return true;
    };
    for (let i = 0; i < this.pegs.length; i++) {
      const p = this.pegs[i];
      if (p.absorbedAt >= 0) continue;
      if (resolve(p.x, p.y, p.r + r)) {
        hit = p.bumper ? HIT_BUMPER : HIT_PEG;
        this.hitIndex = i;
      }
    }
    for (let i = 0; i < this.spinners.length; i++) {
      const sp = this.spinners[i];
      if (sp.absorbedAt >= 0 || t < sp.born) continue;
      this.closestOnSpinner(sp, b.x, b.y);
      if (resolve(this.cx, this.cy, SPINNER_THICK + r)) {
        hit = HIT_SPINNER;
        this.hitIndex = i;
      }
    }
    for (let i = 0; i < this.wells.length; i++) {
      const w = this.wells[i];
      if (w.absorbedAt >= 0 || t < w.born) continue;
      if (resolve(w.x, w.y, WELL_CORE + r)) {
        hit = HIT_WELL;
        this.hitIndex = i;
      }
    }
    return hit;
  }

  private spawnOrb(born: number) {
    const grid = this.grid;
    const n = this.contactTmp;
    for (let k = 0; k < 300; k++) {
      const x = rand(50, WORLD_W - 50);
      const y = rand(60, ARENA_H - 160);
      if (grid.stateAt(x, y) !== EMPTY || grid.contact(x, y, ORB_RADIUS + 14, n)) continue;
      if (this.blocked(x, y, ORB_RADIUS, 20)) continue;
      const roll = Math.random();
      const kind: PowerKind = roll < 0.42 ? 'freeze' : roll < 0.84 || this.lives >= 6 ? 'harden' : 'drop';
      const a = rand(0, Math.PI * 2);
      this.orbs.push({ x, y, px: x, py: y, vx: Math.cos(a) * 28, vy: Math.sin(a) * 28, kind, born, seed: rand(0, 100), claimAt: -1 });
      return;
    }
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

  /** Slide the launcher to `x` on the bottom wall. */
  moveLauncherTo(x: number) {
    this.moveLauncherToward(x, ARENA_H);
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
    this.queue.push(this.randomInk());
    // The shot starts inside the wall and "tunnels" out, so its trail is
    // always anchored to solid ground.
    const [ox, oy] = this.launchOrigin(dx, dy);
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
    };
    if (this.hardCharges > 0 && this.phase === 'playing') {
      this.hardCharges--;
      this.shot.hard = true;
    }
    L.recoilV -= 260;
    L.firedAt = this.t;
    if (this.phase === 'playing') this.stats.shots++;
    const c = PALETTE[color];
    for (let k = 0; k < 14; k++) {
      const a = L.angle + rand(-0.5, 0.5);
      const s = rand(80, 340);
      this.particles.spawn(L.x + dx * 26, L.y + dy * 26, Math.cos(a) * s, Math.sin(a) * s, rand(0.2, 0.45), rand(2, 5), c, P_GLOW, 5);
    }
    this.events.push({ type: 'shoot' });
    return true;
  }

  swapColors() {
    if (this.phase !== 'playing' || this.paused) return;
    [this.queue[0], this.queue[1]] = [this.queue[1], this.queue[0]];
    this.events.push({ type: 'swap' });
  }

  setBounces(n: number) {
    const v = clamp(Math.round(n), 0, MAX_BOUNCES);
    this.bounces = v;
  }

  // ---------------------------------------------------------------- simulation

  step(dt: number) {
    if (this.paused) return;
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
    for (let i = this.ripples.length - 1; i >= 0; i--) if (t - this.ripples[i].t0 > 1.8) this.ripples.splice(i, 1);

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
      this.save.setRun(null); // the run is over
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

  private moveShot(m: Mover, ds: number, maxContacts: number): number {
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
      const p = this.pegs[i];
      if (p.absorbedAt >= 0) continue;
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
        this.pegHit = i;
        return PEG;
      }
    }
    for (let i = 0; i < this.spinners.length; i++) {
      const sp = this.spinners[i];
      if (sp.absorbedAt >= 0 || this.t < sp.born) continue;
      this.closestOnSpinner(sp, nx, ny);
      if (this.reflectOff(m, nx, ny, this.cx, this.cy, SPINNER_THICK + SHOT_COLLIDE + 1)) {
        this.spinHit = i;
        return SPIN;
      }
    }
    for (let i = 0; i < this.wells.length; i++) {
      const w = this.wells[i];
      if (w.absorbedAt >= 0 || this.t < w.born) continue;
      if (this.reflectOff(m, nx, ny, w.x, w.y, WELL_CORE + SHOT_COLLIDE + 1)) {
        this.wellHit = i;
        return CORE;
      }
    }
    if (grid.contact(nx, ny, SHOT_COLLIDE, n)) {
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
    const c = PALETTE[s.color];
    let remaining = SHOT_SPEED * dt;
    while (remaining > 0 && this.shot) {
      const ds = Math.min(2, remaining);
      remaining -= ds;
      const r = this.moveShot(s, ds, s.maxContacts);
      if (r === PEG) {
        const p = this.pegs[this.pegHit];
        p.flash = 1;
        p.wobV += p.bumper ? 16 : 9;
        if (p.bumper) {
          this.events.push({ type: 'bumper' });
          if (this.phase === 'playing') {
            this.score += 25;
            this.events.push({ type: 'popup', x: p.x, y: p.y - p.r - 12, text: '+25', color: -1, size: 0.6 });
          }
        } else this.events.push({ type: 'peg' });
        this.ripples.push({ x: s.x, y: s.y, t0: this.t, amp: 0.35 });
        this.sparks(s.x, s.y, s.vx, s.vy, c, 10);
      } else if (r === SPIN) {
        const sp = this.spinners[this.spinHit];
        sp.flash = 1;
        this.events.push({ type: 'peg' });
        this.ripples.push({ x: s.x, y: s.y, t0: this.t, amp: 0.35 });
        this.sparks(s.x, s.y, s.vx, s.vy, c, 10);
      } else if (r === CORE) {
        this.wells[this.wellHit].flash = 1;
        this.events.push({ type: 'peg' });
        this.ripples.push({ x: s.x, y: s.y, t0: this.t, amp: 0.45 });
        this.sparks(s.x, s.y, s.vx, s.vy, c, 12);
      } else if (r === BOUNCE) {
        s.bounces++;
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
          const o = this.orbs[k];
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
      const side = Math.random() < 0.5 ? 1 : -1;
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
    this.sparks(hx, hy, lx, ly, PALETTE[s.color], 8);
    this.ripples.push({ x: hx, y: hy, t0: this.t, amp: 0.55 });
    this.trauma = Math.min(1, this.trauma + 0.18);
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
    const t = this.t;
    const grid = this.grid;
    const trail = grid.sealWet(t);
    // Wisps wearing the shot's colour, trapped in a small pocket, don't hold
    // it open: if no other wisp shares it, it floods and they pop. In a big
    // pocket they count like any other wisp.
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
      if (w.color === s.color && t >= w.born) {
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
    const res = grid.capture(seeds, trail, t, s.color);
    const c = PALETTE[s.color];
    this.ripples.push({ x: s.x, y: s.y, t0: t, amp: 0.8 });

    if (res.total === 0) {
      if (this.phase === 'playing')
        for (const w of hints)
          this.events.push({ type: 'popup', x: w.x, y: w.y - 28, text: 'Trap it smaller', color: s.color, size: 0.55 });
      this.events.push({ type: 'seal-empty' });
      this.trauma = Math.min(1, this.trauma + 0.1);
      return;
    }

    const bounceMult = SCORE_MULT;
    const multiMult = 1 + 0.25 * (res.regions.length - 1);
    let gained = 0;
    for (const r of res.regions) {
      const mult = bounceMult * multiMult;
      const pts = Math.max(5, Math.round((r.cells * mult) / 5) * 5);
      gained += pts;
      if (this.phase === 'playing' && r.cells > 4) {
        const size = clamp(0.8 + Math.sqrt(r.cells) / 60, 0.8, 1.8);
        this.events.push({ type: 'popup', x: r.cx, y: r.cy, text: `+${pts}`, color: s.color, size });
      }
      // a ring of light at each captured region
      this.ripples.push({ x: r.cx, y: r.cy, t0: t + 0.1, amp: clamp(r.cells / 1500, 0.3, 1) });
    }

    // Matching wisps sealed into the new territory pop when the colour reaches them.
    let pops = 0;
    for (let k = 0; k < matched.length; k++) {
      const w = matched[k];
      const i = matchedCell[k];
      if (i < 0 || grid.state[i] !== SOLID) continue; // its pocket stayed open
      w.popAt = Math.max(t, grid.revealAt[i]) + 0.05;
      pops++;
      const pts = Math.round(POP_POINTS * bounceMult);
      gained += pts;
      if (this.phase === 'playing')
        this.events.push({ type: 'popup', x: w.x, y: w.y - 30, text: `Pop! +${pts}`, color: s.color, size: 0.85 });
    }

    // Pegs swallowed by the new territory pop for a bonus.
    for (const p of this.pegs) {
      if (p.absorbedAt >= 0) continue;
      const i = grid.cellIndex(p.x, p.y);
      if (i >= 0 && grid.state[i] !== EMPTY) {
        p.absorbedAt = t + Math.max(0, grid.revealAt[i] - t);
        gained += 150;
        if (this.phase === 'playing') this.events.push({ type: 'popup', x: p.x, y: p.y - 10, text: '+150', color: 0, size: 0.75 });
        this.events.push({ type: 'absorb' });
      }
    }

    for (const ob of [...this.spinners, ...this.wells]) {
      if (ob.absorbedAt >= 0) continue;
      const i = grid.cellIndex(ob.x, ob.y);
      if (i >= 0 && grid.state[i] !== EMPTY) {
        ob.absorbedAt = t + Math.max(0, grid.revealAt[i] - t);
        gained += 200;
        if (this.phase === 'playing') this.events.push({ type: 'popup', x: ob.x, y: ob.y - 10, text: '+200', color: 0, size: 0.8 });
        this.events.push({ type: 'absorb' });
      }
    }

    for (const o of this.orbs) {
      if (o.claimAt >= 0) continue;
      const i = grid.cellIndex(o.x, o.y);
      if (i >= 0 && grid.state[i] !== EMPTY) o.claimAt = t + Math.max(0, grid.revealAt[i] - t);
    }

    if (this.phase === 'playing') {
      this.score += gained;
      this.stats.captured += res.total;
      this.stats.best = Math.max(this.stats.best, res.total);
    }
    this.trauma = Math.min(1, this.trauma + clamp(Math.sqrt(res.total) / 90, 0.08, 0.5));
    for (const i of trail) {
      if (Math.random() < 0.12) {
        const [x, y] = grid.cellCenter(i);
        this.particles.spawn(x, y, rand(-60, 60), rand(-60, 60), rand(0.3, 0.7), rand(2, 4), c, P_GLOW, 3);
      }
    }
    this.events.push({ type: 'capture', cells: res.total, reveal: res.revealDuration, pops, regions: res.regions.length });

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
    const cells = this.grid.breakWet(this.t, this.t - INK_CURE_TIME);
    const color = s ? s.color : 1;
    const c = PALETTE[color];
    for (let k = 0; k < cells.length; k += 2) {
      const [x, y] = this.grid.cellCenter(cells[k]);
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
        const [x, y] = this.grid.cellCenter(cells[(Math.random() * cells.length) | 0]);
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
    const filled = Math.round(this.grid.fillAll(this.t, this.queue[0]) / 2);
    const lifeBonus = this.lives * 500;
    const levelBonus = this.level * 1000;
    const shotBonus = Math.max(0, 12 - this.stats.shots) * 200;
    const popBonus = this.allPopped ? ALL_POPPED_BONUS : 0;
    this.clearBonus = lifeBonus + levelBonus + shotBonus + filled + popBonus;
    this.score += this.clearBonus;
    // bank the score now, so a run abandoned after this still counts
    this.save.recordScore(this.score);
    if (this.allPopped)
      this.events.push({ type: 'popup', x: WORLD_W / 2, y: ARENA_H * 0.45, text: 'All wisps popped!', color: -1, size: 1.1 });
    this.wisps.forEach((w, i) => {
      if (w.popAt < 0) w.popAt = this.t + 0.5 + i * 0.22;
    });
    for (const p of this.pegs) if (p.absorbedAt < 0) p.absorbedAt = this.t + 0.3 + Math.random() * 0.8;
    for (const ob of [...this.spinners, ...this.wells]) if (ob.absorbedAt < 0) ob.absorbedAt = this.t + 0.3 + Math.random() * 0.8;
    for (const o of this.orbs) {
      if (o.claimAt >= 0) continue;
      this.particles.burst(o.x, o.y, 20, 260, 0.6, 4, POWER_RGB[o.kind], P_GLOW);
      this.score += 100;
    }
    this.orbs = [];
    this.freezeUntil = 0;
    this.events.push({ type: 'levelclear', bonus: this.clearBonus });
  }

  private updateWisps(dt: number) {
    const grid = this.grid;
    const n = this.contactTmp;
    const t = this.t;
    for (let wi = 0; wi < this.wisps.length; wi++) {
      const w = this.wisps[wi];
      w.px = w.x;
      w.py = w.y;
      if (w.popAt >= 0 && t >= w.popAt) {
        this.particles.burst(w.x, w.y, 40, 380, 0.8, 5, [0.85, 0.95, 1], P_GLOW);
        this.ripples.push({ x: w.x, y: w.y, t0: t, amp: 0.7 });
        this.events.push({ type: 'wisp-pop', i: wi });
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
        const target = shot && shot.inOpen && !hardInk && w.kick <= 0 && shot.age > grace ? this.nearestWet(w.x, w.y) : null;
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
      if (grid.contact(nx, ny, w.r, n, hardInk, this.t - INK_CURE_TIME)) {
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
      if (hit !== HIT_NONE) {
        const i = this.hitIndex;
        if (hit === HIT_BUMPER) {
          const p = this.pegs[i];
          const sp = Math.max(BUMPER_KICK, Math.hypot(w.vx, w.vy));
          w.vx = this.hitNx * sp;
          w.vy = this.hitNy * sp;
          w.kick = Math.max(w.kick, KNOCK_TIME * 0.7);
          p.flash = 1;
          p.wobV += 10;
          this.impact(w, this.hitNx, this.hitNy, sp * 0.8);
          this.events.push({ type: 'bumper' });
        } else {
          if (hit === HIT_SPINNER) {
            // the bar's surface is moving: it swats the wisp along
            const sp = this.spinners[i];
            const sw = sp.w * (this.frozen() ? 0.3 : 1);
            w.vx += -sw * (this.cy - sp.y) * 1.6;
            w.vy += sw * (this.cx - sp.x) * 1.6;
            sp.flash = Math.max(sp.flash, 0.5);
          } else if (hit === HIT_PEG) this.pegs[i].wobV += 4;
          if (this.hitSpeed > 0) this.impact(w, this.hitNx, this.hitNy, this.hitSpeed);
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
      if (shot && !hardInk && grid.wetNear(w.x, w.y, w.r * 0.85, this.t - INK_CURE_TIME)) {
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
      const a = this.wisps[i];
      if (t < a.born || a.popAt >= 0) continue;
      for (let j = i + 1; j < this.wisps.length; j++) {
        const b = this.wisps[j];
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

  /** Nearest wet-ink cell centre to (x, y), sampling long trails sparsely. */
  private nearestWet(x: number, y: number): [number, number] | null {
    // wetList is in the order the ink was laid, so the still-soft ink (the
    // only kind a hunter can splash) is its newest tail; cured ink isn't prey
    const L = this.grid.wetList;
    const wetAt = this.grid.wetAt;
    const softAfter = this.t - INK_CURE_TIME;
    let from = L.length;
    while (from > 0 && wetAt[L[from - 1]] > softAfter) from--;
    const n = L.length - from;
    if (n === 0) return null;
    const stride = Math.max(1, Math.floor(n / 160));
    let bx = 0;
    let by = 0;
    let bd = Infinity;
    for (let k = from; k < L.length; k += stride) {
      const i = L[k];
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
      const [x, y] = this.grid.cellCenter(eaten[k]);
      const c = PALETTE[this.grid.color[eaten[k]]];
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
      const o = this.orbs[i];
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
   * hard ink collected that way hardens the rest of that very ribbon.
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
        this.hardCharges = Math.min(this.hardCharges + 1, 3);
        label = 'Hard ink +1';
      }
    } else {
      this.lives = Math.min(this.lives + 1, 6);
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
    }
    for (const w of this.wells) w.flash = Math.max(0, w.flash - dt * 2.5);
    for (const ob of [...this.spinners, ...this.wells]) {
      if (ob.absorbedAt >= 0 && !ob.popped && this.t >= ob.absorbedAt) {
        ob.popped = true;
        this.particles.burst(ob.x, ob.y, 32, 340, 0.8, 4.5, [1, 0.9, 1], P_GLOW);
        this.ripples.push({ x: ob.x, y: ob.y, t0: this.t, amp: 0.6 });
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
      L.targetS = wrapS(L.s + rand(-0.3, 0.3) * TRACK_LENGTH);
    }
    const target = Math.atan2(L.ny, L.nx) + Math.sin(this.t * 0.7) * 0.9;
    let da = target - L.angle;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    L.angle = this.clampAim(L.angle + da * Math.min(1, dt * 3));
    if (this.demoTimer <= 0 && !this.shot) {
      this.fire();
      this.demoTimer = rand(1.8, 2.8);
    }
  }

  // ---------------------------------------------------------------- queries

  /** Trace the path the next shot will take, for the dotted aiming guide. */
  /**
   * Which wisps would the shot as aimed pop? Trace it like predict(), draw its
   * ink into a what-if copy of the board, then apply seal()'s rule: a wisp
   * wearing the loaded colour pops if its pocket is small enough and no other
   * wisp holds that pocket open. Wisps keep moving while the shot flies, so
   * this is a strong hint, not a promise.
   */
  private updatePopPreview() {
    if (this.t - this.previewAt < 0.08) return;
    this.previewAt = this.t;
    const out = this.popPreview;
    out.length = 0;
    if (this.phase !== 'playing' || this.shot || this.wipe) return;
    const color = this.queue[0];
    if (!this.wisps.some((w) => w.popAt < 0 && w.color === color && this.t >= w.born)) return;
    const grid = this.grid;
    const st = this.previewState;
    st.set(grid.state);
    const L = this.launcher;
    const dx = Math.cos(L.angle);
    const dy = Math.sin(L.angle);
    const [ox, oy] = this.launchOrigin(dx, dy);
    const m: Mover = { x: ox, y: oy, vx: dx, vy: dy, inOpen: false, contacts: 0 };
    const hits = [this.pegHit, this.spinHit, this.wellHit];
    let landed = false;
    for (let i = 0; i < 2600; i++) {
      const r = this.moveShot(m, 2, this.bounces);
      if (m.inOpen) grid.stampInto(st, m.x, m.y, TRAIL_STAMP);
      if (r === END) {
        grid.stampInto(st, m.x + m.vx * 3, m.y + m.vy * 3, TRAIL_STAMP);
        landed = true;
        break;
      }
      if (!m.inOpen && i * 2 > 1600) break;
    }
    [this.pegHit, this.spinHit, this.wellHit] = hits;
    if (!landed) return;
    const limit = Math.round(grid.interior * POP_POCKET);
    for (const w of this.wisps) {
      if (w.popAt >= 0 || w.color !== color || this.t < w.born) continue;
      const i = grid.cellIndex(w.x, w.y);
      if (i < 0 || st[i] !== EMPTY) continue; // the ribbon would run into it: a splash, not a pop
      if (grid.pocketSizeIn(st, i, limit) > limit) continue;
      // any wisp that isn't popping with it holds the pocket open
      const held = this.wisps.some(
        (o) => o !== w && o.popAt < 0 && (o.color !== color || this.t < o.born) && grid.inLastPocket(grid.cellIndex(o.x, o.y)),
      );
      if (!held) out.push(w);
    }
  }

  predict(out: number[], marks: number[]): number {
    out.length = 0;
    marks.length = 0;
    const L = this.launcher;
    const dx = Math.cos(L.angle);
    const dy = Math.sin(L.angle);
    const [ox, oy] = this.launchOrigin(dx, dy);
    const m: Mover = { x: ox, y: oy, vx: dx, vy: dy, inOpen: false, contacts: 0 };
    const spacing = 16;
    let acc = 0;
    let travelled = 0;
    const saveHit = this.pegHit;
    for (let i = 0; i < 2600; i++) {
      const r = this.moveShot(m, 2, this.bounces);
      travelled += 2;
      if (r === BOUNCE || r === PEG) marks.push(m.x, m.y, r === BOUNCE ? 1 : 0);
      if (r === END) {
        marks.push(m.x + m.vx * 3, m.y + m.vy * 3, 2);
        break;
      }
      if (!m.inOpen && travelled > 1600) break;
      acc += 2;
      if (acc >= spacing) {
        acc -= spacing;
        out.push(m.x, m.y, travelled);
      }
    }
    this.pegHit = saveHit;
    return travelled;
  }

  progress() {
    return this.grid.fraction();
  }

  /**
   * Deal the next ink. Usually a colour some live wisp wears, so a pop is
   * always within reach; otherwise any of the level's colours. Avoids long
   * runs of the same colour.
   */
  private randomInk() {
    const live = this.wisps.filter((w) => w.popAt < 0 && w.color > 0);
    const pool = this.levelColors;
    let c: number;
    let tries = 0;
    do {
      c =
        live.length > 0 && (this.level <= 2 || Math.random() < QUEUE_MATCH)
          ? live[(Math.random() * live.length) | 0].color
          : pool[(Math.random() * pool.length) | 0];
    } while (this.queue.length > 0 && c === this.queue[this.queue.length - 1] && Math.random() < 0.5 && tries++ < 6);
    return c;
  }
}
