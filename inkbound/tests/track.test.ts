import { describe, expect, it } from 'vitest';
import { ARENA_H, BORDER, CELL, MIN_AIM, STEP, WORLD_W } from '../src/config';
import { EMPTY } from '../src/grid';
import { Game } from '../src/game';
import { TRACK_LENGTH, trackAt, trackDelta, trackNearest, type TrackPos } from '../src/track';

const p: TrackPos = { x: 0, y: 0, nx: 0, ny: 0 };
const IN = BORDER * CELL;

describe('launcher rail', () => {
  it('runs along the inner edge of every wall, facing inward', () => {
    const at = (x: number, y: number, ex: number, ey: number, enx: number, eny: number) => {
      const q = trackAt(trackNearest(x, y), p);
      for (const [a, b] of [
        [q.x, ex],
        [q.y, ey],
        [q.nx, enx],
        [q.ny, eny],
      ] as const)
        expect(a).toBeCloseTo(b, 6);
    };
    at(300, ARENA_H, 300, ARENA_H - IN, 0, -1);
    at(WORLD_W, 400, WORLD_W - IN, 400, -1, 0);
    at(300, 0, 300, IN, 0, 1);
    at(0, 400, IN, 400, 1, 0);
  });

  it('is a continuous loop with a smoothly turning normal', () => {
    let prev = { ...trackAt(0, p) };
    for (let s = 1; s <= TRACK_LENGTH + 1; s += 1) {
      const q = trackAt(s, p);
      expect(Math.hypot(q.x - prev.x, q.y - prev.y)).toBeLessThan(1.01);
      expect(Math.hypot(q.nx - prev.nx, q.ny - prev.ny)).toBeLessThan(0.08);
      expect(Math.hypot(q.nx, q.ny)).toBeCloseTo(1, 6);
      prev = { ...q };
    }
  });

  it('finds the nearest point and the short way round', () => {
    for (let s = 0; s < TRACK_LENGTH; s += 37) {
      const q = trackAt(s, p);
      expect(Math.abs(trackDelta(trackNearest(q.x + q.nx * 3, q.y + q.ny * 3), s))).toBeLessThan(0.01);
    }
    expect(trackDelta(TRACK_LENGTH - 5, 5)).toBeCloseTo(10);
    expect(trackDelta(5, TRACK_LENGTH - 5)).toBeCloseTo(-10);
  });
});

describe('launcher on any wall', () => {
  function game() {
    const g = new Game();
    g.setupLevel(1, false);
    g.phase = 'playing' as Game['phase'];
    g.wisps.length = 1;
    Object.assign(g.wisps[0]!, { x: 500, y: 150, px: 500, py: 150, vx: 0, vy: 0, speed: 0, born: 0, color: 0 });
    return g;
  }

  it('never aims into its own wall', () => {
    const g = game();
    for (const [x, y] of [
      [0, 450],
      [WORLD_W, 450],
      [300, 0],
      [300, ARENA_H],
      [0, 0],
    ] as const) {
      g.placeLauncher(x, y);
      const L = g.launcher;
      for (let k = 0; k < 40; k++) {
        g.aimAt(Math.random() * 1200 - 300, Math.random() * 1800 - 450);
        const dot = Math.cos(L.angle) * L.nx + Math.sin(L.angle) * L.ny;
        expect(dot).toBeGreaterThanOrEqual(Math.sin(MIN_AIM) - 1e-9);
      }
    }
  });

  it('fires from the left wall and seals the pocket it cuts off', () => {
    const g = game();
    g.placeLauncher(0, 600);
    g.setBounces(0);
    g.aimAt(WORLD_W, 600); // straight across
    expect(g.fire()).toBe(true);
    for (let i = 0; i < 120 * 4 && g.shot; i++) g.step(STEP);
    expect(g.shot).toBe(null);
    // the wisp is above the line, so everything below it is captured
    expect(g.grid.stateAt(300, 800)).not.toBe(EMPTY);
    expect(g.grid.stateAt(300, 300)).toBe(EMPTY);
  });

  it('fires from a corner with its trail anchored to the walls', () => {
    const g = game();
    g.placeLauncher(WORLD_W, ARENA_H); // bottom-right corner
    g.setBounces(0);
    g.aimAt(0, 300);
    expect(g.fire()).toBe(true);
    for (let i = 0; i < 120 * 4 && g.shot; i++) g.step(STEP);
    expect(g.grid.fraction()).toBeGreaterThan(0.05);
  });

  it('slides along the walls the short way round', () => {
    const g = game();
    g.placeLauncher(WORLD_W - 40, ARENA_H);
    g.moveLauncherToward(WORLD_W, 700); // just round the bottom-right corner
    for (let i = 0; i < 120; i++) g.step(STEP);
    expect(g.launcher.x).toBeCloseTo(WORLD_W - IN, 3);
    expect(g.launcher.y).toBeCloseTo(700, 0);
  });
});
