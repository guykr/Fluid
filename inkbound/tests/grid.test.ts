import { describe, expect, it } from 'vitest';
import { BORDER, CELL, GH, GW } from '../src/config';
import { EMPTY, Grid, SOLID, WET } from '../src/grid';

const cellIdx = (cx: number, cy: number) => cy * GW + cx;

/** Lay a straight wet line from (x0,y0) to (x1,y1) in world units. */
function line(g: Grid, x0: number, y0: number, x1: number, y1: number, color = 1) {
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2);
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    g.stampWet(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, 6.5, 0, color);
  }
}

describe('Grid', () => {
  it('starts with a solid border and empty interior', () => {
    const g = new Grid();
    expect(g.state[cellIdx(0, 0)]).toBe(SOLID);
    expect(g.state[cellIdx(GW - 1, GH - 1)]).toBe(SOLID);
    expect(g.state[cellIdx(GW >> 1, GH >> 1)]).toBe(EMPTY);
    expect(g.fraction()).toBe(0);
    expect(g.interior).toBe((GW - 2 * BORDER) * (GH - 2 * BORDER));
  });

  it('captures the side of a wall that has no wisp', () => {
    const g = new Grid();
    // vertical wall from top border to bottom border at x = 200
    line(g, 200, 0, 200, GH * CELL);
    const trail = g.sealWet(1);
    expect(trail.length).toBeGreaterThan(0);
    // wisp on the right side
    const seed = g.cellIndex(450, 450);
    const res = g.capture([seed], trail, 1, 2);
    expect(res.regions.length).toBe(1);
    expect(g.state[g.cellIndex(100, 450)]).toBe(SOLID);
    expect(g.color[g.cellIndex(100, 450)]).toBe(2);
    expect(g.state[g.cellIndex(450, 450)]).toBe(EMPTY);
    // roughly one third of the board
    expect(g.fraction()).toBeGreaterThan(0.28);
    expect(g.fraction()).toBeLessThan(0.36);
  });

  it('captures nothing when every side holds a wisp', () => {
    const g = new Grid();
    line(g, 200, 0, 200, GH * CELL);
    const trail = g.sealWet(1);
    const res = g.capture([g.cellIndex(100, 450), g.cellIndex(450, 450)], trail, 1, 2);
    expect(res.total).toBe(0);
  });

  it('wall is watertight for 4-connected flood fill along diagonals', () => {
    const g = new Grid();
    line(g, 0, 0, GW * CELL, GH * CELL); // corner to corner diagonal
    const trail = g.sealWet(1);
    const res = g.capture([g.cellIndex(500, 100)], trail, 1, 3);
    expect(res.regions.length).toBe(1);
    expect(g.state[g.cellIndex(100, 800)]).toBe(SOLID);
    expect(g.state[g.cellIndex(500, 100)]).toBe(EMPTY);
  });

  it('reveals cells further from the trail later', () => {
    const g = new Grid();
    line(g, 300, 0, 300, GH * CELL);
    const trail = g.sealWet(0);
    g.capture([g.cellIndex(450, 450)], trail, 0, 1);
    const near = g.revealAt[g.cellIndex(280, 450)];
    const far = g.revealAt[g.cellIndex(30, 450)];
    expect(far).toBeGreaterThan(near);
  });

  it('breaking wet ink returns cells to empty', () => {
    const g = new Grid();
    line(g, 100, 100, 400, 400);
    expect(g.wetList.length).toBeGreaterThan(0);
    const i = g.cellIndex(250, 250);
    expect(g.state[i]).toBe(WET);
    expect(g.wetNear(250, 250, 5)).toBe(true);
    g.breakWet(2);
    expect(g.state[i]).toBe(EMPTY);
    expect(g.wetNear(250, 250, 5)).toBe(false);
  });

  it('contact returns an outward normal near the left wall', () => {
    const g = new Grid();
    const out = { nx: 0, ny: 0 };
    expect(g.contact(BORDER * CELL + 3, 450, 3, out)).toBe(true);
    expect(out.nx).toBeGreaterThan(0.9);
    expect(g.contact(300, 450, 3, out)).toBe(false);
  });

  it('fillAll floods the remaining space', () => {
    const g = new Grid();
    line(g, 200, 0, 200, GH * CELL, 5);
    g.capture([g.cellIndex(450, 450)], g.sealWet(0), 0, 5);
    g.fillAll(1, 1);
    expect(g.fraction()).toBe(1);
    expect(g.color[g.cellIndex(450, 450)]).toBe(5);
  });

  it('pours downward from the sealing line', () => {
    const g = new Grid();
    // a wall straight across at y=450 with the wisp above it: the bottom half
    // fills, and the only way in is from the line above
    line(g, 0, 450, 600, 450);
    const trail = g.sealWet(1);
    const res = g.capture([g.cellIndex(300, 200)], trail, 1, 3);
    expect(res.total).toBeGreaterThan(0);
    for (const x of [100, 300, 500]) {
      const near = g.revealAt[g.cellIndex(x, 480)];
      const mid = g.revealAt[g.cellIndex(x, 680)];
      const deep = g.revealAt[g.cellIndex(x, 870)];
      expect(near).toBeLessThan(mid);
      expect(mid).toBeLessThan(deep);
    }
    // pacing kept: the whole pour lands within the old radial budget
    expect(res.revealDuration).toBeLessThan(1.6);
  });

  it('pours the region above a sealing line upward only slowly (wicking)', () => {
    const g = new Grid();
    // horizontal wall all the way across at y=450; wisp below, so the top half fills
    line(g, 0, 450, 600, 450);
    const trail = g.sealWet(1);
    g.capture([g.cellIndex(300, 700)], trail, 1, 2);
    // a cell 40 units above the line vs one 40 units to its side along the line:
    // sideways beats upward
    const up = g.revealAt[g.cellIndex(300, 400)];
    const side = g.revealAt[g.cellIndex(260, 440)];
    expect(side).toBeLessThan(up);
  });
});
