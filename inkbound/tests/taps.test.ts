import { describe, expect, it } from 'vitest';
import { DOUBLE_TAP_MS, SecondaryTouches, TapGate } from '../src/taps';

const tap = (t: number, sx = 100, sy = 100) => ({ t, sx, sy, wx: sx, wy: sy });

describe('TapGate', () => {
  it('a lone tap fires once its window has passed', () => {
    const g = new TapGate();
    expect(g.tap(tap(0))).toBe('pending');
    expect(g.due(DOUBLE_TAP_MS - 10)).toBeNull();
    expect(g.due(DOUBLE_TAP_MS + 10)).toMatchObject({ wx: 100, wy: 100 });
    expect(g.due(DOUBLE_TAP_MS + 20)).toBeNull();
  });

  it('a second tap nearby inside the window is a double and cancels the shot', () => {
    const g = new TapGate();
    g.tap(tap(0));
    expect(g.tap(tap(150, 120, 110))).toBe('double');
    expect(g.due(1000)).toBeNull();
  });

  it('a far or late second tap is a new shot, not a double', () => {
    const g = new TapGate();
    g.tap(tap(0));
    expect(g.tap(tap(100, 300, 100))).toBe('pending');
    const h = new TapGate();
    h.tap(tap(0));
    expect(h.tap(tap(DOUBLE_TAP_MS + 50))).toBe('pending');
  });

  it('cancel drops the pending shot', () => {
    const g = new TapGate();
    g.tap(tap(0));
    g.cancel();
    expect(g.due(1000)).toBeNull();
  });
});

describe('SecondaryTouches (a second finger while one holds to aim)', () => {
  it('a double tap moves the launcher', () => {
    const s = new SecondaryTouches();
    s.down(2, 200, 200, false);
    expect(s.up(2, 0, 200, 200, 50, 60)).toBe('none');
    s.down(3, 205, 202, false);
    expect(s.up(3, 150, 205, 202, 50, 60)).toBe('double');
  });

  it('a single tap does nothing (it never queues a shot)', () => {
    const s = new SecondaryTouches();
    s.down(2, 200, 200, false);
    expect(s.up(2, 0, 200, 200, 50, 60)).toBe('none');
    // a much later tap is a fresh first tap, not a double
    s.down(3, 200, 200, false);
    expect(s.up(3, 5000, 200, 200, 50, 60)).toBe('none');
  });

  it('a dragged finger is not a tap', () => {
    const s = new SecondaryTouches();
    s.down(2, 200, 200, false);
    s.up(2, 0, 200, 200, 0, 0);
    s.down(3, 200, 200, false);
    s.move(3, 260, 200);
    expect(s.up(3, 100, 260, 200, 0, 0)).toBe('none');
  });

  it('a still tap in the bay still presses bay buttons', () => {
    const s = new SecondaryTouches();
    s.down(2, 200, 700, true);
    expect(s.up(2, 0, 200, 700, 0, 0)).toBe('bay');
  });

  it('after a double tap moves the launcher, further taps in the same hold fire', () => {
    const s = new SecondaryTouches();
    s.down(2, 200, 200, false);
    s.up(2, 0, 200, 200, 50, 60);
    s.down(3, 205, 202, false);
    expect(s.up(3, 150, 205, 202, 50, 60)).toBe('double');
    // a quick third tap right on top of the double is a shot, not another move
    s.down(4, 205, 202, false);
    expect(s.up(4, 250, 205, 202, 50, 60)).toBe('fire');
    s.down(5, 400, 300, false);
    expect(s.up(5, 2000, 400, 300, 0, 0)).toBe('fire');
    // dragged fingers and bay taps keep their meaning
    s.down(6, 200, 200, false);
    s.move(6, 260, 200);
    expect(s.up(6, 2100, 260, 200, 0, 0)).toBe('none');
    s.down(7, 200, 700, true);
    expect(s.up(7, 2200, 200, 700, 0, 0)).toBe('bay');
  });

  it('a new hold starts unarmed', () => {
    const s = new SecondaryTouches();
    s.down(2, 200, 200, false);
    s.up(2, 0, 200, 200, 0, 0);
    s.down(3, 200, 200, false);
    s.up(3, 100, 200, 200, 0, 0);
    s.endHold();
    s.down(4, 200, 200, false);
    expect(s.up(4, 3000, 200, 200, 0, 0)).toBe('none');
    s.down(5, 200, 200, false);
    expect(s.up(5, 3100, 200, 200, 0, 0)).toBe('double');
  });
});
