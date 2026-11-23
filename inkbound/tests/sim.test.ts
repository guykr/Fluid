import { describe, expect, it } from 'vitest';
import { STEP } from '../src/config';
import { EMPTY } from '../src/grid';
import { Game } from '../src/game';

/** Drive the real game with a random bot and check physical invariants. */
describe('simulation', () => {
  it('plays many shots without breaking invariants', () => {
    const g = new Game();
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
        g.setBounces((Math.random() * 4) | 0);
        g.moveLauncherTo(Math.random() * 600);
        g.aimAt(Math.random() * 600, Math.random() * 700);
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
  });
});
