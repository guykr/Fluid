import { describe, expect, it } from 'vitest';
import { ARENA_H, BORDER, GH, GW, STEP, WORLD_W, levelSpec } from '../src/config';
import { EMPTY, SOLID } from '../src/grid';
import { Game, type Wisp } from '../src/game';

const run = (g: Game, sec: number) => {
  for (let i = 0; i < Math.round(sec / STEP); i++) g.step(STEP);
};

/** A level-N game with no pegs/orbs and a single parked wisp. */
function setup(level: number, wispX = 500, wispY = 450) {
  const g = new Game();
  g.setupLevel(level, false);
  g.phase = 'playing' as Game['phase'];
  g.pegs = [];
  g.orbs = [];
  g.wisps.length = 1;
  const w = g.wisps[0];
  Object.assign(w, { x: wispX, y: wispY, px: wispX, py: wispY, vx: 0, vy: 0, speed: 0.001, born: 0, kind: 'normal' });
  g.launcher.x = g.launcher.px = g.launcher.targetX = 300;
  return { g, w };
}

function fireUp(g: Game, x = 300) {
  g.setBounces(0);
  g.aimAt(x, 0);
  expect(g.fire()).toBe(true);
}

describe('level progression', () => {
  it('phases in one mechanic per level', () => {
    expect(levelSpec(1)).toMatchObject({ hunters: 0, eaters: 0, drifters: 0, powerups: 0 });
    expect(levelSpec(2).powerups).toBeGreaterThan(0);
    expect(levelSpec(3).hunters).toBeGreaterThan(0);
    expect(levelSpec(4).drifters).toBeGreaterThan(0);
    expect(levelSpec(5).eaters).toBeGreaterThan(0);
    for (let l = 1; l < 30; l++) {
      const s = levelSpec(l);
      expect(s.hunters + s.eaters).toBeLessThanOrEqual(s.wisps);
      expect(s.drifters).toBeLessThanOrEqual(s.pegs);
    }
  });

  it('creates the special wisps and drifting pegs it asks for', () => {
    const g = new Game();
    g.setupLevel(7, false);
    const spec = levelSpec(7);
    expect(g.wisps.filter((w) => w.kind === 'hunter').length).toBe(spec.hunters);
    expect(g.wisps.filter((w) => w.kind === 'eater').length).toBe(spec.eaters);
    expect(g.pegs.filter((p) => p.orbitR > 0).length).toBeGreaterThan(0);
    expect(g.orbs.length).toBe(spec.powerups);
  });
});

describe('power orbs', () => {
  function orbGame(kind: 'freeze' | 'harden' | 'drop') {
    const { g } = setup(2);
    g.orbs = [{ x: 150, y: 500, px: 150, py: 500, vx: 0, vy: 0, kind, born: 0, seed: 0, claimAt: -1 }];
    fireUp(g);
    run(g, 1.2); // flight
    return g;
  }

  it('freeze is claimed by sealing it, after the colour reaches it', () => {
    const g = orbGame('freeze');
    expect(g.shot).toBe(null);
    run(g, 2);
    expect(g.orbs.length).toBe(0);
    expect(g.freezeUntil).toBeGreaterThan(g.t);
  });

  it('harden adds a charge that the next shot consumes', () => {
    const g = orbGame('harden');
    run(g, 2);
    expect(g.hardCharges).toBe(1);
    g.aimAt(450, 0);
    g.fire();
    expect(g.shot!.hard).toBe(true);
    expect(g.hardCharges).toBe(0);
  });

  it('drop gives a life', () => {
    const g = new Game();
    const before = g.lives; // a fresh game starts with 3
    const g2 = orbGame('drop');
    run(g2, 2);
    expect(g2.lives).toBe(before + 1);
    void g;
  });

  it('an orb in a pocket with a wisp is not claimed', () => {
    const { g } = setup(2, 100, 450);
    g.orbs = [{ x: 150, y: 500, px: 150, py: 500, vx: 0, vy: 0, kind: 'freeze', born: 0, seed: 0, claimAt: -1 }];
    fireUp(g);
    run(g, 3);
    expect(g.orbs[0].claimAt).toBeLessThan(0);
  });
});

describe('hardened ink', () => {
  it('passes through a wisp without losing a life', () => {
    const { g, w } = setup(2, 300, 500); // wisp right in the firing line
    g.hardCharges = 1;
    const lives = g.lives;
    fireUp(g);
    run(g, 2);
    expect(g.lives).toBe(lives);
    expect(g.grid.fraction()).toBeGreaterThan(0.2);
    expect(Number.isFinite(w.x)).toBe(true);
  });

  it('a normal shot into the same wisp splashes', () => {
    const { g } = setup(2, 300, 500);
    const lives = g.lives;
    fireUp(g);
    run(g, 2);
    expect(g.lives).toBe(lives - 1);
  });
});

describe('eaters', () => {
  it('bite territory on contact but never the border', () => {
    const { g, w } = setup(5, 300, 300);
    // fill the left third so there is territory to bite
    for (let cy = BORDER; cy < GH - BORDER; cy++)
      for (let cx = BORDER; cx < 40; cx++) {
        g.grid.state[cy * GW + cx] = SOLID;
        g.grid.color[cy * GW + cx] = 2;
        g.grid.solidInterior++;
      }
    const before = g.grid.solidInterior;
    Object.assign(w, { kind: 'eater', x: 300, y: 300, vx: -180, vy: 10, speed: 180 });
    run(g, 6);
    expect(g.grid.solidInterior).toBeLessThan(before);
    // border intact
    for (let cy = 0; cy < GH; cy++) for (let cx = 0; cx < BORDER; cx++) expect(g.grid.state[cy * GW + cx]).toBe(SOLID);
  });
});

describe('hunters', () => {
  it('turn toward wet ink while a shot is in flight', () => {
    const { g, w } = setup(3, 500, 450);
    Object.assign(w, { kind: 'hunter', vx: 0, vy: -150, speed: 150 });
    fireUp(g, 150); // ink laid to the hunter's left
    const before = Math.atan2(w.vy, w.vx);
    run(g, 0.25);
    expect(w.hunting).toBeGreaterThan(0);
    // heading swung toward -x (angle moves from -90deg toward +-180deg)
    const after = Math.atan2(w.vy, w.vx);
    expect(Math.abs(after)).toBeGreaterThan(Math.abs(before));
  });
});

describe('drifting pegs', () => {
  it('move along their orbit and are swallowed by territory', () => {
    const { g } = setup(4);
    g.pegs = [
      {
        x: 150,
        y: 400,
        px: 150,
        py: 400,
        ox: 150,
        oy: 400,
        r: 12,
        orbitR: 40,
        orbitW: 1,
        phase: 0,
        flash: 0,
        wob: 0,
        wobV: 0,
        born: 0,
        absorbedAt: -1,
        popped: false,
      },
    ];
    const p = g.pegs[0];
    run(g, 0.5);
    expect(Math.hypot(p.x - 190, p.y - 400)).toBeGreaterThan(1);
    // cover the whole left side with territory
    for (let cy = BORDER; cy < GH - BORDER; cy++) for (let cx = BORDER; cx < 60; cx++) g.grid.state[cy * GW + cx] = SOLID;
    run(g, 0.1);
    expect(p.absorbedAt).toBeGreaterThanOrEqual(0);
  });
});

describe('late-level simulation', () => {
  it('random play at level 6 keeps every invariant', () => {
    const g = new Game();
    g.setupLevel(6, false);
    g.phase = 'playing' as Game['phase'];
    let embedded = 0;
    let samples = 0;
    for (let step = 0; step < 120 * 90; step++) {
      if (g.phase === 'playing' && !g.shot && step % 60 === 0) {
        g.setBounces((Math.random() * 4) | 0);
        if (Math.random() < 0.2) g.hardCharges = 1;
        g.aimAt(Math.random() * WORLD_W, Math.random() * ARENA_H * 0.8);
        g.fire();
      }
      if (g.phase === 'gameover' && !g.wipe) {
        g.lives = 3;
        g.setupLevel(6, false);
        g.phase = 'playing' as Game['phase'];
      }
      g.step(STEP);
      g.events.length = 0;
      expect(g.grid.solidInterior).toBeGreaterThanOrEqual(0);
      for (const w of g.wisps as Wisp[]) {
        expect(Number.isFinite(w.x) && Number.isFinite(w.y)).toBe(true);
        if (g.t > w.born && w.popAt < 0 && !g.shot) {
          samples++;
          if (g.grid.stateAt(w.x, w.y) !== EMPTY) embedded++;
        }
      }
      for (const o of g.orbs) expect(Number.isFinite(o.x)).toBe(true);
    }
    expect(embedded / Math.max(1, samples)).toBeLessThan(0.002);
  });
});
