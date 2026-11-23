import { describe, expect, it } from 'vitest';
import { CELL, GW, INK_CURE_TIME, STEP } from '../src/config';
import { Game } from '../src/game';
import { EMPTY, SOLID, WET } from '../src/grid';
import { SaveStore } from '../src/save';

const centre = (i: number): [number, number] => [((i % GW) + 0.5) * CELL, (Math.floor(i / GW) + 0.5) * CELL];

/** A board with one parked wisp (out of the way) and a long, multi-bounce ribbon in flight. */
function longShot() {
  const g = new Game(new SaveStore(null));
  g.setupLevel(1, false);
  g.phase = 'playing';
  g.lives = 3;
  g.wisps.length = 1;
  const w = g.wisps[0];
  Object.assign(w, { x: 50, y: 50, px: 50, py: 50, vx: 0, vy: 0, speed: 0, born: 0 });
  g.setBounces(3);
  g.aimAt(g.launcher.x + 250, g.launcher.y - 300);
  g.fire();
  // fly long enough that the start of the ribbon has cured
  for (let i = 0; i < (INK_CURE_TIME + 0.35) / STEP && g.shot; i++) g.step(STEP);
  expect(g.shot).not.toBeNull();
  return { g, w };
}

/** Drop the wisp onto cell i, heading into it. */
function placeOn(w: Game['wisps'][number], i: number) {
  const [x, y] = centre(i);
  Object.assign(w, { x: x + 10, y, px: x + 10, py: y, vx: -60, vy: 0, speed: 60 });
}

describe('ink cures along its path', () => {
  it('older cells cure first: the tail is hard while the head is still soft', () => {
    const { g } = longShot();
    const L = g.grid.wetList;
    const first = L[0];
    const last = L[L.length - 1];
    expect(g.t - g.grid.wetAt[first]).toBeGreaterThan(INK_CURE_TIME);
    expect(g.t - g.grid.wetAt[last]).toBeLessThan(INK_CURE_TIME);
    const soft = g.t - INK_CURE_TIME;
    expect(g.grid.wetNear(...centre(first), 2, soft)).toBe(false); // cured: no splash
    expect(g.grid.wetNear(...centre(last), 2, soft)).toBe(true); // still wet
  });

  it('a wisp touching cured ink costs nothing and the ribbon flies on', () => {
    const { g, w } = longShot();
    placeOn(w, g.grid.wetList[2]);
    for (let i = 0; i < 0.1 / STEP; i++) g.step(STEP);
    expect(g.lives).toBe(3);
    expect(g.shot).not.toBeNull();
  });

  it('a wisp touching the soft part splashes it; the cured part stays as a wall', () => {
    const { g, w } = longShot();
    const L = g.grid.wetList.slice();
    const soft = g.t - INK_CURE_TIME;
    const cured = L.filter((i) => g.grid.wetAt[i] <= soft);
    const fresh = L.filter((i) => g.grid.wetAt[i] > soft);
    expect(cured.length).toBeGreaterThan(0);
    // the oldest still-soft stretch, well behind the head (a head strike knocks instead)
    placeOn(w, fresh[Math.min(fresh.length - 1, 8)]);
    for (let i = 0; i < 0.05 / STEP && g.shot; i++) g.step(STEP);
    expect(g.shot).toBeNull();
    expect(g.lives).toBe(2);
    for (const i of cured) expect(g.grid.state[i]).toBe(SOLID);
    expect(fresh.some((i) => g.grid.state[i] === EMPTY)).toBe(true);
    expect(g.grid.state.some((s) => s === WET)).toBe(false);
  });

  it('hunters chase only the soft ink', () => {
    const { g } = longShot();
    const nearest = (g as unknown as { nearestWet(x: number, y: number): [number, number] | null }).nearestWet.bind(g);
    const L = g.grid.wetList;
    const [fx, fy] = centre(L[0]);
    const target = nearest(fx, fy)!;
    const i = Math.floor(target[1] / CELL) * GW + Math.floor(target[0] / CELL);
    expect(g.grid.wetAt[i]).toBeGreaterThan(g.t - INK_CURE_TIME);
  });
});
