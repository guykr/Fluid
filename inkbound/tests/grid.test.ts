import { describe, expect, it } from 'vitest';
import { BORDER, CELL, GH, GW } from '../src/config';
import { DRIP_SECONDS, EMPTY, Grid, SOLID, WET } from '../src/grid';

const cellIdx = (cx: number, cy: number) => cy * GW + cx;

/** Simple deterministic PRNG (mulberry32) for seeded pour tests. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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
    const near = g.revealAt[g.cellIndex(280, 450)]!;
    const far = g.revealAt[g.cellIndex(30, 450)]!;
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
      const near = g.revealAt[g.cellIndex(x, 480)]!;
      const mid = g.revealAt[g.cellIndex(x, 680)]!;
      const deep = g.revealAt[g.cellIndex(x, 870)]!;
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
    const up = g.revealAt[g.cellIndex(300, 400)]!;
    const side = g.revealAt[g.cellIndex(260, 440)]!;
    expect(side).toBeLessThan(up);
  });

  it('pours deterministically when given a seeded RNG', () => {
    const g1 = new Grid();
    const g2 = new Grid();
    line(g1, 0, 450, 600, 450);
    line(g2, 0, 450, 600, 450);
    const t1 = g1.sealWet(1);
    const t2 = g2.sealWet(1);
    const seedCell = g1.cellIndex(300, 200);
    const r1 = g1.capture([seedCell], t1, 1, 3, mulberry32(42));
    const r2 = g2.capture([seedCell], t2, 1, 3, mulberry32(42));
    expect(r1.total).toBe(r2.total);
    expect(r1.revealDuration).toBe(r2.revealDuration);
    expect(Array.from(g1.revealAt)).toEqual(Array.from(g2.revealAt));
  });

  it('packs nearSeam into bit 0 and drip7 into the upper 7 bits of field alpha', () => {
    const g = new Grid();
    const field = new Uint8Array(g.n * 4);
    const col = new Uint8Array(g.n * 4);

    // Stroke 1: a large solid disc centered at cell (60, 90) -> world (302.5, 452.5)
    g.stampSolid(60.5 * CELL, 90.5 * CELL, 10 * CELL, 1, 1);
    g.pack(1, field, col);

    // Single-layer interior cell: bit 0 (nearSeam) is 0, drip7 is 0 at t=1
    const singleIdx = cellIdx(60, 90);
    expect(g.nearSeam[singleIdx]).toBe(0);
    expect(field[singleIdx * 4 + 3]! & 1).toBe(0);
    expect(field[singleIdx * 4 + 3]! >> 1).toBe(0);

    // Drip progresses 0..127 over DRIP_SECONDS
    g.pack(1 + DRIP_SECONDS * 0.5, field, col);
    expect(field[singleIdx * 4 + 3]! >> 1).toBe(63);
    expect(field[singleIdx * 4 + 3]! & 1).toBe(0);

    g.pack(1 + DRIP_SECONDS, field, col);
    expect(field[singleIdx * 4 + 3]! >> 1).toBe(127);
    expect(field[singleIdx * 4 + 3]! & 1).toBe(0);

    // Stroke 2: stamp a newer solid patch directly above the top edge of stroke 1
    // Stroke 1's top cell at cx=60 is cy=80 (distance 10 cells from cy=90).
    // Place stroke 2 at (60, 77) with radius 2 cells -> covers cy=75..79 at cx=60.
    const added2 = g.stampSolid(60.5 * CELL, 77.5 * CELL, 2 * CELL, 20, 2);
    expect(added2).toBeGreaterThan(0);
    g.pack(20, field, col);

    // Cells in stroke 1 at cy=80..84 (1..5 cells below newer cell at cy=79) have nearSeam = 1
    for (let dy = 1; dy <= 5; dy++) {
      const belowIdx = cellIdx(60, 79 + dy);
      expect(g.nearSeam[belowIdx]).toBe(1);
      expect(field[belowIdx * 4 + 3]! & 1).toBe(1);
    }
    // Cell 6 cells below (cy=85) is outside the [-5..1] drip window -> nearSeam = 0
    const farBelowIdx = cellIdx(60, 85);
    expect(g.nearSeam[farBelowIdx]).toBe(0);
    expect(field[farBelowIdx * 4 + 3]! & 1).toBe(0);

    // Border cells never have nearSeam set
    expect(g.nearSeam[cellIdx(0, 0)]).toBe(0);
    expect(field[cellIdx(0, 0) * 4 + 3]! & 1).toBe(0);

    // Wet ink stamped adjacent to older solid ink marks nearSeam, and breakWet clears it
    const probeIdx = cellIdx(60, 100); // bottom edge of stroke 1
    expect(g.nearSeam[probeIdx]).toBe(0);
    g.stampWet(60.5 * CELL, 101.5 * CELL, CELL, 30, 3);
    expect(g.nearSeam[probeIdx]).toBe(1);
    g.breakWet(31);
    expect(g.nearSeam[probeIdx]).toBe(0);
  });

  it('needsPack tracks animations, wet ink, theme changes, and settles past activeUntil', () => {
    const g = new Grid();
    const field = new Uint8Array(g.n * 4);
    const col = new Uint8Array(g.n * 4);

    // Fresh grid is dirty until packed
    expect(g.needsPack(0, 'dark')).toBe(true);
    g.pack(0, field, col, 'dark');
    expect(g.needsPack(0.5, 'dark')).toBe(false);

    // Theme change triggers needsPack
    expect(g.needsPack(0.5, 'light')).toBe(true);
    g.pack(0.5, field, col, 'light');
    expect(g.needsPack(1, 'light')).toBe(false);

    // Wet ink keeps needsPack true even right after packing
    g.stampWet(300, 450, 10, 2, 1);
    expect(g.needsPack(2, 'light')).toBe(true);
    g.pack(2, field, col, 'light');
    expect(g.needsPack(2.1, 'light')).toBe(true);

    // Sealing starts flash + drip animations up to activeUntil
    g.sealWet(3);
    expect(g.activeUntil).toBeGreaterThanOrEqual(3 + DRIP_SECONDS);
    g.pack(3, field, col, 'light');
    expect(g.needsPack(3 + DRIP_SECONDS * 0.5, 'light')).toBe(true);

    // Once past activeUntil and packed one final time, needsPack settles to false
    const settled = g.activeUntil + 0.5;
    expect(g.needsPack(settled, 'light')).toBe(true);
    g.pack(settled, field, col, 'light');
    expect(g.needsPack(settled, 'light')).toBe(false);
    expect(g.needsPack(settled + 5, 'light')).toBe(false);
  });

  it('stampSolid marks interior cells solid, updates solidInterior, and never overwrites border', () => {
    const g = new Grid();
    const v0 = g.version;
    // Stamp centered right on the top-left border corner with a radius reaching into the interior
    const added = g.stampSolid(0, 0, (BORDER + 4) * CELL, 2, 4);
    expect(added).toBeGreaterThan(0);
    expect(g.solidInterior).toBe(added);
    expect(g.version).toBe(v0 + 1);
    expect(g.activeUntil).toBeGreaterThan(2 + DRIP_SECONDS);

    // Border cells remain border colour (0) and layer (0)
    for (let cy = 0; cy < BORDER; cy++) {
      for (let cx = 0; cx < BORDER + 4; cx++) {
        const i = cellIdx(cx, cy);
        expect(g.state[i]).toBe(SOLID);
        expect(g.color[i]).toBe(0);
        expect(g.layer[i]).toBe(0);
      }
    }

    // Interior cell inside the disc is now solid with colour 4
    const inner = cellIdx(BORDER, BORDER);
    expect(g.state[inner]).toBe(SOLID);
    expect(g.color[inner]).toBe(4);
    expect(g.layer[inner]).toBe(1);

    // Re-stamping the exact same area adds 0 cells and does not double-count solidInterior
    const addedAgain = g.stampSolid(0, 0, (BORDER + 4) * CELL, 3, 5);
    expect(addedAgain).toBe(0);
    expect(g.solidInterior).toBe(added);
  });
});
