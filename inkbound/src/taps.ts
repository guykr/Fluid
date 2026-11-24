/**
 * Tells a single tap (fire) from a double tap (move the launcher) without
 * any DOM: a tap that stays put becomes a pending shot that only fires once
 * the double-tap window has passed with no second tap nearby.
 */
export const DOUBLE_TAP_MS = 220;
export const DOUBLE_TAP_PX = 40;

export interface PendingTap {
  t: number; // ms
  sx: number; // screen px, for the distance test
  sy: number;
  wx: number; // world position to aim at when it fires
  wy: number;
}

export class TapGate {
  pending: PendingTap | null = null;

  /** Register a still tap. Returns 'double' when it completes a double tap (the pending shot is dropped). */
  tap(tap: PendingTap): 'double' | 'pending' {
    const p = this.pending;
    if (p && tap.t - p.t <= DOUBLE_TAP_MS && Math.hypot(tap.sx - p.sx, tap.sy - p.sy) <= DOUBLE_TAP_PX) {
      this.pending = null;
      return 'double';
    }
    this.pending = tap;
    return 'pending';
  }

  /** True if a tap now at (sx, sy) would complete a double tap. */
  wouldDouble(t: number, sx: number, sy: number) {
    const p = this.pending;
    return !!p && t - p.t <= DOUBLE_TAP_MS && Math.hypot(sx - p.sx, sy - p.sy) <= DOUBLE_TAP_PX;
  }

  /** The pending shot once its window has passed (and clears it), else null. */
  due(t: number): PendingTap | null {
    const p = this.pending;
    if (!p || t - p.t <= DOUBLE_TAP_MS) return null;
    this.pending = null;
    return p;
  }

  cancel() {
    this.pending = null;
  }
}

const STILL_PX = 8;

/**
 * Extra fingers that land while another finger is holding to aim. They never
 * aim: a still tap first only counts toward a double tap (which moves the
 * launcher). Once a double tap has moved it, every further still tap during
 * the same hold is a trigger: it fires along the held aim. A still tap in the
 * bay always presses the bay buttons.
 */
export class SecondaryTouches {
  private touches = new Map<number, { sx: number; sy: number; moved: boolean; bay: boolean }>();
  private gate = new TapGate(); // due() is never called: a lone secondary tap does nothing
  /** A double tap moved the launcher during this hold: further taps fire. */
  private armed = false;

  has(id: number) {
    return this.touches.has(id);
  }

  down(id: number, sx: number, sy: number, bay: boolean) {
    this.touches.set(id, { sx, sy, moved: false, bay });
  }

  move(id: number, sx: number, sy: number) {
    const s = this.touches.get(id);
    if (s && Math.hypot(sx - s.sx, sy - s.sy) > STILL_PX) s.moved = true;
  }

  /**
   * The finger lifted. 'double' = second still board tap of a double tap,
   * 'fire' = a still board tap after that double, 'bay' = a still tap in the
   * bay, 'none' = nothing to do.
   */
  up(id: number, t: number, sx: number, sy: number, wx: number, wy: number): 'double' | 'fire' | 'bay' | 'none' {
    const s = this.touches.get(id);
    this.touches.delete(id);
    if (!s || s.moved) return 'none';
    if (s.bay) return 'bay';
    if (this.armed) return 'fire';
    if (this.gate.tap({ t, sx, sy, wx, wy }) !== 'double') return 'none';
    this.armed = true;
    return 'double';
  }

  /** The aiming finger lifted (or a new hold began): the next tap is a first tap again. */
  endHold() {
    this.armed = false;
    this.gate.cancel();
  }

  cancel(id: number) {
    this.touches.delete(id);
  }

  clear() {
    this.touches.clear();
    this.endHold();
  }
}
