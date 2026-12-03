import { describe, expect, it } from 'vitest';
import { ARENA_H, STEP } from '../src/config';
import { EMPTY } from '../src/grid';
import { Game } from '../src/game';
import { rng } from '../src/math';
import { SaveStore } from '../src/save';

/** Drive the real game with a deterministic bot and check physical invariants. */
describe('simulation', () => {
  it('plays many shots without breaking invariants', () => {
    const g = new Game(new SaveStore(null), 1337);
    const r = rng(1337);
    g.setupLevel(1, false);
    g.phase = 'playing' as Game['phase'];
    let shots = 0;
    let levels = 0;
    let embedded = 0;
    let samples = 0;
    let maxFlight = 0;
    let flight = 0;
    for (let step = 0; step < 120 * 60 * 6; step++) {
      if (g.phase === 'playing' && !g.shot && step % 60 === 0) {
        g.setBounces((r() * 4) | 0);
        // anywhere on the walls
        g.moveLauncherToward(r() * 600, r() * ARENA_H);
        g.aimAt(r() * 600, r() * 700);
        if (g.fire()) shots++;
      }
      if (g.phase === 'cleared' && !g.wipe) {
        levels++;
        g.nextLevel();
      }
      if (g.phase === 'gameover' && !g.wipe) {
        g.startGame();
      }
      g.step(STEP);
      flight = g.shot ? flight + 1 : 0;
      maxFlight = Math.max(maxFlight, flight);
      for (const w of g.wisps) {
        expect(Number.isFinite(w.x) && Number.isFinite(w.y)).toBe(true);
        if (g.t > w.born && w.popAt < 0) {
          samples++;
          if (g.grid.stateAt(w.x, w.y) !== EMPTY) embedded++;
        }
      }
      if (g.shot) expect(Number.isFinite(g.shot.x)).toBe(true);
      g.events.length = 0;
    }
    // shots always finish within the max shot age (7 s)
    expect(maxFlight).toBeLessThanOrEqual(120 * 7 + 2);
    expect(shots).toBeGreaterThan(50);
    // wisps essentially never sit inside territory (allow transient rescue frames)
    expect(embedded / Math.max(1, samples)).toBeLessThan(0.001);
    console.log({ shots, levels, embedded, samples, maxFlight, score: g.score, level: g.level });
  }, 15_000);
});

describe('shots', () => {
  function sealedGame(aimX: number, aimY: number, bounces: number, wispX: number, wispY: number) {
    const g = new Game(new SaveStore(null), 1337);
    g.setupLevel(1, false);
    g.phase = 'playing' as Game['phase'];
    g.pegs = [];
    g.wisps.length = 1;
    const w = g.wisps[0]!;
    w.x = w.px = wispX;
    w.y = w.py = wispY;
    w.vx = w.vy = 0;
    w.speed = 0;
    w.born = 0;
    w.color = 0; // matches no ink: these tests are about plain sealing
    g.placeLauncher(300, ARENA_H);
    g.setBounces(bounces);
    g.aimAt(aimX, aimY);
    expect(g.fire()).toBe(true);
    for (let i = 0; i < 120 * 4 && g.shot; i++) g.step(STEP);
    expect(g.shot).toBe(null);
    return g;
  }

  it('a straight shot from the launcher splits the board in two', () => {
    // straight up from x=300; wisp on the right => left half captured
    const g = sealedGame(300, 0, 0, 450, 450);
    expect(g.grid.fraction()).toBeGreaterThan(0.45);
    expect(g.grid.fraction()).toBeLessThan(0.55);
    expect(g.grid.stateAt(100, 800)).not.toBe(EMPTY);
    expect(g.grid.stateAt(500, 800)).toBe(EMPTY);
  });

  it('a one-bounce shot seals the corner it cuts off at the launcher', () => {
    // up-left to the left wall, then back up-right; wisp far top-right
    const g = sealedGame(40, 520, 1, 520, 100);
    // bottom-left triangle (between launcher, left wall and the trail) is captured
    expect(g.grid.stateAt(60, 860)).not.toBe(EMPTY);
    expect(g.grid.stateAt(520, 100)).toBe(EMPTY);
  });
});
