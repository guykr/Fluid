import { describe, expect, it } from 'vitest';
import { ARENA_H, INK_CURE_TIME, QUICK_DRY_MULT, STEP, type PowerKind } from '../src/config';
import { Game } from '../src/game';
import { EMPTY, SOLID } from '../src/grid';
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
    expect(g.orbs[0]?.claimAt).toBe(-1);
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
    Object.assign(g.wisps[0]!, { x: 400, y: 250, px: 400, py: 250, vx: 0, vy: 0, speed: 0, born: 0 });
    g.orbs = [{ x: 60, y: ARENA_H - 60, px: 60, py: ARENA_H - 60, vx: 0, vy: 0, kind: 'drop', born: 0, seed: 1, claimAt: -1 }];
    g.aimAt(0, ARENA_H - 300);
    g.fire();
    for (let i = 0; i < 4 / STEP; i++) g.step(STEP);
    expect(g.orbs.length).toBe(0);
    expect(g.lives).toBe(4);
  });

  it('prism collected mid-flight makes the active shot pop wisps of any colour', () => {
    const g = board('prism', 120, 600);
    g.placeLauncher(120, ARENA_H);
    g.queue[0] = 2;
    g.wisps = [
      {
        x: 60,
        y: 450,
        px: 60,
        py: 450,
        vx: 0,
        vy: 0,
        r: 13,
        speed: 0.001,
        def: 0,
        defV: 0,
        defX: 1,
        defY: 0,
        seed: 1,
        born: 0,
        popAt: -1,
        hot: 0,
        kind: 'normal',
        biteCd: 1,
        hunting: 0,
        kick: 0,
        color: 4, // different from shot color 2!
      },
      {
        x: 450,
        y: 450,
        px: 450,
        py: 450,
        vx: 0,
        vy: 0,
        r: 13,
        speed: 0.001,
        def: 0,
        defV: 0,
        defX: 1,
        defY: 0,
        seed: 2,
        born: 0,
        popAt: -1,
        hot: 0,
        kind: 'normal',
        biteCd: 1,
        hunting: 0,
        kick: 0,
        color: 5,
      },
    ];
    fireUp(g);
    flyTo(g, 500);
    expect(g.shot?.prism).toBe(true);
    for (let i = 0; i < 3 / STEP; i++) g.step(STEP);
    expect(g.wisps.length).toBe(1);
    expect(g.wisps[0]?.color).toBe(5);
    expect(g.grid.stateAt(60, 450)).toBe(SOLID);
  });

  it('prism claimed by sealing sets prismReady, previews any-colour pop, and is consumed on next fire', () => {
    const g = new Game(new SaveStore(null), 11);
    g.setupLevel(4, false);
    g.phase = 'playing';
    g.spec.powerups = 0;
    g.pegs.length = 0;
    g.spinners.length = 0;
    g.wells.length = 0;
    g.wisps.length = 1;
    Object.assign(g.wisps[0]!, { x: 400, y: 250, px: 400, py: 250, vx: 0, vy: 0, speed: 0, born: 0, color: 4 });
    g.orbs = [{ x: 60, y: ARENA_H - 60, px: 60, py: ARENA_H - 60, vx: 0, vy: 0, kind: 'prism', born: 0, seed: 1, claimAt: -1 }];
    g.aimAt(0, ARENA_H - 300);
    g.fire();
    for (let i = 0; i < 4 / STEP; i++) g.step(STEP);
    expect(g.prismReady).toBe(true);

    // Move wisp into a small pocket with mismatched ink colour: popPreview still flags it when prismReady
    Object.assign(g.wisps[0]!, { x: 60, y: 200, px: 60, py: 200 });
    g.queue[0] = 2;
    g.placeLauncher(120, ARENA_H);
    g.setBounces(0);
    g.aimAt(120, 0);
    g.step(STEP);
    expect(g.popPreview).toContain(g.wisps[0]);

    // Disabling aimPreviewEnabled clears popPreview
    g.aimPreviewEnabled = false;
    g.step(STEP);
    expect(g.popPreview.length).toBe(0);

    // Firing consumes prismReady
    g.fire();
    expect(g.prismReady).toBe(false);
    expect(g.shot?.prism).toBe(true);
  });

  it('quickdry shortens cureTime both on mid-flight pickup and on sealing', () => {
    const g = board('quickdry', null, 500);
    expect(g.cureTime()).toBeCloseTo(INK_CURE_TIME, 6);
    fireUp(g);
    flyTo(g, 400);
    expect(g.quickDryUntil).toBeGreaterThan(g.t);
    expect(g.cureTime()).toBeCloseTo(INK_CURE_TIME * QUICK_DRY_MULT, 6);

    // Sealing a quickdry orb also activates it
    const g2 = new Game(new SaveStore(null), 12);
    g2.setupLevel(4, false);
    g2.phase = 'playing';
    g2.spec.powerups = 0;
    g2.pegs.length = 0;
    g2.wisps.length = 1;
    Object.assign(g2.wisps[0]!, { x: 400, y: 250, px: 400, py: 250, vx: 0, vy: 0, speed: 0, born: 0, color: 0 });
    g2.orbs = [{ x: 60, y: ARENA_H - 60, px: 60, py: ARENA_H - 60, vx: 0, vy: 0, kind: 'quickdry', born: 0, seed: 1, claimAt: -1 }];
    g2.aimAt(0, ARENA_H - 300);
    g2.fire();
    for (let i = 0; i < 4 / STEP; i++) g2.step(STEP);
    expect(g2.quickDryUntil).toBeGreaterThan(g2.t);
    expect(g2.cureTime()).toBeCloseTo(INK_CURE_TIME * QUICK_DRY_MULT, 6);
  });

  it('blot stamps solid territory on mid-flight pickup and awards +250 on sealing', () => {
    const g = board('blot', null, 500);
    const ox = g.launcher.x;
    expect(g.grid.stateAt(ox + 15, 500)).toBe(EMPTY);
    fireUp(g);
    flyTo(g, 400);
    expect(g.orbs.length).toBe(0);
    expect(g.shot).not.toBeNull(); // shot flowed right past its own fresh blot
    expect(g.grid.stateAt(ox + 15, 500)).toBe(SOLID);

    // Sealing a blot orb inside territory awards +250 score and popup
    const g2 = new Game(new SaveStore(null), 13);
    g2.setupLevel(4, false);
    g2.phase = 'playing';
    g2.spec.powerups = 0;
    g2.pegs.length = 0;
    g2.wisps.length = 1;
    Object.assign(g2.wisps[0]!, { x: 400, y: 250, px: 400, py: 250, vx: 0, vy: 0, speed: 0, born: 0, color: 0 });
    g2.orbs = [{ x: 60, y: ARENA_H - 60, px: 60, py: ARENA_H - 60, vx: 0, vy: 0, kind: 'blot', born: 0, seed: 1, claimAt: -1 }];
    g2.aimAt(0, ARENA_H - 300);
    g2.fire();
    let sawBlotPopup = false;
    for (let i = 0; i < 4 / STEP; i++) {
      g2.step(STEP);
      if (g2.events.some((e) => e.type === 'popup' && e.text === '+250 Blot!')) sawBlotPopup = true;
      g2.events.length = 0;
    }
    expect(g2.orbs.length).toBe(0);
    expect(sawBlotPopup).toBe(true);
    expect(g2.score).toBeGreaterThanOrEqual(250);
  });
});
