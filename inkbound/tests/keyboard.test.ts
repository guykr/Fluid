import { describe, expect, it } from 'vitest';
import { STEP } from '../src/config';
import { Game, KEY_RAMP, KEY_SPEED_MAX, KEY_SPEED_MIN, KEY_TAP_STEP, KEY_TAP_WINDOW } from '../src/game';
import { SaveStore } from '../src/save';
import { TRACK_LENGTH, trackDelta } from '../src/track';

function playing() {
  const g = new Game(new SaveStore(null));
  g.setupLevel(1, false);
  g.phase = 'playing';
  return g;
}

function run(g: Game, s: number) {
  for (let i = 0; i < Math.round(s / STEP); i++) g.step(STEP);
}

describe('keyboard turret steering', () => {
  it('a hold ramps from a slow start to full speed and covers the expected distance', () => {
    const g = playing();
    const s0 = g.launcher.s;
    g.steerLauncher(1);
    run(g, 1);
    // smoothstep ramp: the ramp's average speed is the midpoint
    const expected = ((KEY_SPEED_MIN + KEY_SPEED_MAX) / 2) * KEY_RAMP + KEY_SPEED_MAX * (1 - KEY_RAMP);
    expect(trackDelta(s0, g.launcher.s)).toBeCloseTo(expected, -1);
    // and the first moment of a hold is slow, for precision
    const g2 = playing();
    const a = g2.launcher.s;
    g2.steerLauncher(-1);
    run(g2, 0.05);
    expect(Math.abs(trackDelta(a, g2.launcher.s))).toBeLessThan(KEY_SPEED_MIN * 0.06);
  });

  it('stops dead on release: no drift, no glide, no fire lockout', () => {
    const g = playing();
    g.steerLauncher(1);
    run(g, 0.8);
    g.steerLauncher(0);
    const stop = g.launcher.s;
    expect(g.launcherSliding()).toBe(false);
    run(g, 1);
    expect(g.launcher.s).toBe(stop);
    // a shot right after the key comes up goes off
    g.fire();
    expect(g.shot).not.toBeNull();
  });

  it('a quick tap moves exactly one small step', () => {
    const g = playing();
    const s0 = g.launcher.s;
    g.steerLauncher(1);
    run(g, KEY_TAP_WINDOW / 2);
    g.steerLauncher(0);
    expect(trackDelta(s0, g.launcher.s)).toBeCloseTo(KEY_TAP_STEP, 6);
    // a tap with no frame in between still steps
    g.steerLauncher(-1);
    g.steerLauncher(0);
    expect(trackDelta(s0, g.launcher.s)).toBeCloseTo(0, 6);
  });

  it('flipping direction restarts the ramp', () => {
    const g = playing();
    g.steerLauncher(1);
    run(g, 1);
    g.steerLauncher(-1);
    const a = g.launcher.s;
    g.step(STEP);
    expect(trackDelta(g.launcher.s, a)).toBeCloseTo(KEY_SPEED_MIN * STEP, 1);
  });

  it('Shift steers slowly at a constant speed', () => {
    const g = playing();
    const s0 = g.launcher.s;
    g.steerLauncher(1, true);
    run(g, 1);
    expect(trackDelta(s0, g.launcher.s)).toBeLessThan(120);
  });

  it('runs a full lap smoothly round the corners', () => {
    const g = playing();
    g.steerLauncher(1);
    let travelled = 0;
    let { x, y, nx, ny } = g.launcher;
    let prevS = g.launcher.s;
    let maxJump = 0;
    let maxTurn = 0;
    for (let i = 0; i < 6 / STEP && travelled < TRACK_LENGTH; i++) {
      g.step(STEP);
      const L = g.launcher;
      travelled += trackDelta(prevS, L.s);
      prevS = L.s;
      maxJump = Math.max(maxJump, Math.hypot(L.x - x, L.y - y));
      maxTurn = Math.max(maxTurn, Math.acos(Math.max(-1, Math.min(1, L.nx * nx + L.ny * ny))));
      ({ x, y, nx, ny } = L);
    }
    expect(travelled).toBeGreaterThanOrEqual(TRACK_LENGTH); // a lap in under 6 s
    expect(maxJump).toBeLessThan(KEY_SPEED_MAX * STEP * 1.5); // never teleports
    expect(maxTurn).toBeLessThan(0.5); // turns the corners gradually, never flips sides
  });
});
