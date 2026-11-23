import { describe, expect, it } from 'vitest';
import { ARENA_H, STEP, type PowerKind } from '../src/config';
import { Game } from '../src/game';
import { SaveStore } from '../src/save';

/** A level-3 board with no wisps and one still power orb of `kind` at (x, y). */
function board(kind: PowerKind, x: number | null, y: number) {
  const g = new Game(new SaveStore(null));
  g.setupLevel(3, false);
  g.phase = 'playing';
  g.wisps.length = 0;
  // no obstacles: a random peg in the line of fire would deflect the test shot
  g.pegs.length = 0;
  g.spinners.length = 0;
  g.wells.length = 0;
  g.lives = 3;
  const ox = x ?? g.launcher.x;
  g.orbs = [{ x: ox, y, px: ox, py: y, vx: 0, vy: 0, kind, born: 0, seed: 1, claimAt: -1 }];
  g.spec.powerups = 0; // no new orbs while we watch
  return g;
}

/** Fire straight up the board from the launcher (bottom wall, middle). */
function fireUp(g: Game) {
  g.aimAt(g.launcher.x, 100);
  g.fire();
  expect(g.shot).not.toBeNull();
}

/** Step until the shot head is above `y` (or the shot is gone). */
function flyTo(g: Game, y: number) {
  for (let i = 0; i < 2 / STEP && g.shot && g.shot.y > y; i++) g.step(STEP);
}

describe('collecting power orbs with the ink', () => {
  it('a ribbon through an orb collects it on the spot and flows on', () => {
    const g = board('drop', null, 500);
    fireUp(g);
    flyTo(g, 400);
    expect(g.orbs.length).toBe(0); // collected, not left for the seal
    expect(g.lives).toBe(4); // +1 drop applied at once
    expect(g.shot).not.toBeNull(); // the ink kept going
    expect(g.events.some((e) => e.type === 'pickup')).toBe(true);
  });

  it('freeze applies immediately', () => {
    const g = board('freeze', null, 500);
    fireUp(g);
    flyTo(g, 400);
    expect(g.freezeUntil).toBeGreaterThan(g.t);
  });

  it('a ribbon that misses the orb leaves it', () => {
    const g = board('drop', 520, 500);
    fireUp(g);
    flyTo(g, 300); // well past the orb's height, before the ink lands
    expect(g.orbs.length).toBe(1);
    expect(g.orbs[0].claimAt).toBe(-1);
    expect(g.lives).toBe(3);
  });

  it('hard ink collected mid-flight hardens the rest of that ribbon', () => {
    const g = board('harden', null, 500);
    fireUp(g);
    expect(g.shot!.hard).toBe(false);
    flyTo(g, 400);
    expect(g.shot!.hard).toBe(true);
    expect(g.hardCharges).toBe(0); // used on this ribbon, not banked

    // on a ribbon that is already hard, it's banked for the next shot
    const h = board('harden', null, 500);
    h.hardCharges = 1;
    fireUp(h); // spends the charge: this ribbon is hard
    flyTo(h, 400);
    expect(h.hardCharges).toBe(1);
  });

  it('a splashed ribbon collects nothing further', () => {
    const g = board('drop', null, 500);
    fireUp(g);
    g.shot = null; // splashed before it got there
    for (let i = 0; i < 1 / STEP; i++) g.step(STEP);
    expect(g.lives).toBe(3);
    expect(g.orbs.length).toBe(1);
  });

  it('sealing an orb inside your territory still claims it', () => {
    // fire across the bottom-left so the corner pocket (no wisps) seals, with the orb inside
    const g = new Game(new SaveStore(null));
    g.setupLevel(3, false);
    g.phase = 'playing';
    g.lives = 3;
    g.spec.powerups = 0;
    g.pegs.length = 0;
    // one wisp parked far away keeps the rest of the board open
    g.wisps.length = 1;
    Object.assign(g.wisps[0], { x: 400, y: 250, px: 400, py: 250, vx: 0, vy: 0, speed: 0, born: 0 });
    g.orbs = [{ x: 60, y: ARENA_H - 60, px: 60, py: ARENA_H - 60, vx: 0, vy: 0, kind: 'drop', born: 0, seed: 1, claimAt: -1 }];
    g.aimAt(0, ARENA_H - 300);
    g.fire();
    for (let i = 0; i < 4 / STEP; i++) g.step(STEP);
    expect(g.orbs.length).toBe(0);
    expect(g.lives).toBe(4);
  });
});
