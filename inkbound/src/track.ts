// The launcher's rail: a loop along the inner edge of all four walls, with
// rounded corners so the turret turns smoothly from one wall to the next.
// Position on it is a single number `s` (world units), increasing
// counter-clockwise on screen: along the bottom to the right, up the right
// wall, along the top to the left, down the left wall.
import { ARENA_H, BORDER, CELL, WORLD_W } from './config';

export interface TrackPos {
  x: number;
  y: number;
  nx: number; // inward normal (the direction the turret faces)
  ny: number;
}

const INSET = BORDER * CELL;
export const TRACK_CORNER = 18; // corner radius
const X0 = INSET;
const X1 = WORLD_W - INSET;
const Y0 = INSET;
const Y1 = ARENA_H - INSET;
const RC = TRACK_CORNER;

interface Line {
  arc: false;
  ax: number;
  ay: number;
  dx: number; // unit direction of travel
  dy: number;
  nx: number;
  ny: number;
  s0: number;
  len: number;
}
interface Arc {
  arc: true;
  cx: number;
  cy: number;
  th0: number; // start angle; the angle decreases as s grows
  s0: number;
  len: number;
}
type Seg = Line | Arc;

const SEGS: Seg[] = [];
let total = 0;
function line(ax: number, ay: number, bx: number, by: number, nx: number, ny: number) {
  const len = Math.hypot(bx - ax, by - ay);
  SEGS.push({ arc: false, ax, ay, dx: (bx - ax) / len, dy: (by - ay) / len, nx, ny, s0: total, len });
  total += len;
}
function arc(cx: number, cy: number, th0: number) {
  const len = (RC * Math.PI) / 2;
  SEGS.push({ arc: true, cx, cy, th0, s0: total, len });
  total += len;
}
line(X0 + RC, Y1, X1 - RC, Y1, 0, -1); // bottom, left to right
arc(X1 - RC, Y1 - RC, Math.PI / 2);
line(X1, Y1 - RC, X1, Y0 + RC, -1, 0); // right, upward
arc(X1 - RC, Y0 + RC, 0);
line(X1 - RC, Y0, X0 + RC, Y0, 0, 1); // top, right to left
arc(X0 + RC, Y0 + RC, -Math.PI / 2);
line(X0, Y0 + RC, X0, Y1 - RC, 1, 0); // left, downward
arc(X0 + RC, Y1 - RC, Math.PI);

export const TRACK_LENGTH = total;
/** The middle of the bottom wall, where the launcher starts. */
export const TRACK_HOME = (X1 - X0 - 2 * RC) / 2;

export function wrapS(s: number) {
  return ((s % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
}

/** Shortest signed distance along the loop from `a` to `b`. */
export function trackDelta(a: number, b: number) {
  let d = wrapS(b) - wrapS(a);
  if (d > TRACK_LENGTH / 2) d -= TRACK_LENGTH;
  else if (d < -TRACK_LENGTH / 2) d += TRACK_LENGTH;
  return d;
}

export function trackAt(s: number, out: TrackPos): TrackPos {
  s = wrapS(s);
  let seg = SEGS[SEGS.length - 1]!;
  for (const g of SEGS) {
    if (s < g.s0 + g.len) {
      seg = g;
      break;
    }
  }
  const u = Math.min(seg.len, Math.max(0, s - seg.s0));
  if (seg.arc) {
    const th = seg.th0 - u / RC;
    const c = Math.cos(th);
    const sn = Math.sin(th);
    out.x = seg.cx + c * RC;
    out.y = seg.cy + sn * RC;
    out.nx = -c;
    out.ny = -sn;
  } else {
    out.x = seg.ax + seg.dx * u;
    out.y = seg.ay + seg.dy * u;
    out.nx = seg.nx;
    out.ny = seg.ny;
  }
  return out;
}

/** Position on the loop closest to the point (x, y). */
export function trackNearest(x: number, y: number): number {
  let best = 0;
  let bestD = Infinity;
  for (const g of SEGS) {
    let u: number;
    let px: number;
    let py: number;
    if (g.arc) {
      const phi = Math.atan2(y - g.cy, x - g.cx);
      // how far past the start angle, in (-pi, pi]
      let a = g.th0 - phi;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      a = Math.min(Math.PI / 2, Math.max(0, a));
      u = a * RC;
      px = g.cx + Math.cos(g.th0 - a) * RC;
      py = g.cy + Math.sin(g.th0 - a) * RC;
    } else {
      u = Math.min(g.len, Math.max(0, (x - g.ax) * g.dx + (y - g.ay) * g.dy));
      px = g.ax + g.dx * u;
      py = g.ay + g.dy * u;
    }
    const d = (px - x) ** 2 + (py - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = g.s0 + u;
    }
  }
  return wrapS(best);
}
