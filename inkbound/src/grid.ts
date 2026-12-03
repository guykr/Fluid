import { BORDER, CELL, GH, GW, INK_CURE_BLEND, INK_CURE_TIME, PALETTE, REVEAL_PER_CELL } from './config';

export const EMPTY = 0;
export const SOLID = 1;
export const WET = 2;

export interface Region {
  cells: number;
  cx: number; // centroid, world units
  cy: number;
}

export interface CaptureResult {
  regions: Region[];
  total: number;
  revealDuration: number;
}

export interface ContactOut {
  nx: number;
  ny: number;
}

/**
 * The territory grid. Every cell is EMPTY (open space where wisps roam),
 * WET (ink laid by a shot that is still in flight) or SOLID (captured or border).
 * Timing arrays drive the organic reveal animation on the GPU.
 */
/** Seconds a new stain takes to finish creeping and dripping over older ink. */
export const DRIP_SECONDS = 9;

/** Stroke number -> paint layer stored in a byte (1..254, wrapping). */
function layerOf(stroke: number) {
  return ((Math.max(1, stroke) - 1) % 254) + 1;
}

export class Grid {
  readonly w = GW;
  readonly h = GH;
  readonly n = GW * GH;
  state = new Uint8Array(this.n);
  color = new Uint8Array(this.n);
  revealAt = new Float32Array(this.n);
  wetAt = new Float32Array(this.n);
  fadeAt = new Float32Array(this.n);
  flashAt = new Float32Array(this.n);
  eatenAt = new Float32Array(this.n);
  /**
   * Paint order: which stroke laid each cell's ink (1..254, wrapping). The
   * shader lets newer ink stain over older ink at their seam instead of
   * blending the two colours.
   */
  layer = new Uint8Array(this.n);
  /** 1 for non-border cells that have a newer non-border neighbour in the shader's seam/drip window. */
  nearSeam = new Uint8Array(this.n);
  private strokes = 0;

  interior = (GW - 2 * BORDER) * (GH - 2 * BORDER);
  solidInterior = 0;
  wetList: number[] = [];
  /** Incremented whenever solid territory topology or seams change. */
  version = 0;
  /** Time after which all reveal, flash, fade, eat, and drip animations have settled. */
  activeUntil = -Infinity;
  private dirty = true;
  private lastPackTheme = '';

  private tag = new Uint32Array(this.n);
  private tag2 = new Uint32Array(this.n);
  private gen = 1;
  private queue = new Int32Array(this.n);
  private dist = new Int32Array(this.n);
  private cost = new Int32Array(this.n);
  private downCost = new Int32Array(GW);
  private bucketHead = new Int32Array(16);
  private bucketCell = new Int32Array(this.n * 4);
  private bucketNext = new Int32Array(this.n * 4);

  constructor() {
    this.reset();
  }

  reset() {
    for (let cy = 0; cy < GH; cy++) {
      for (let cx = 0; cx < GW; cx++) {
        const i = cy * GW + cx;
        const border = cx < BORDER || cy < BORDER || cx >= GW - BORDER || cy >= GH - BORDER;
        this.state[i] = border ? SOLID : EMPTY;
        this.color[i] = 0;
        this.revealAt[i] = -100;
        this.wetAt[i] = -100;
        this.fadeAt[i] = -100;
        this.flashAt[i] = -100;
        this.eatenAt[i] = -100;
        this.layer[i] = 0;
      }
    }
    this.nearSeam.fill(0);
    this.strokes = 0;
    this.solidInterior = 0;
    this.wetList.length = 0;
    this.version++;
    this.activeUntil = -Infinity;
    this.dirty = true;
  }

  private bumpActive(until: number) {
    if (until > this.activeUntil) this.activeUntil = until;
  }

  /**
   * Recompute the per-cell seam/drip fast-path mask: 1 iff a non-border cell
   * has a strictly newer non-border neighbour within dx in [-1..1], dy in [-5..1].
   */
  private recomputeSeams() {
    const { state, layer, nearSeam } = this;
    nearSeam.fill(0);
    if (this.strokes <= 1 && this.wetList.length === 0) return;
    const xEnd = GW - BORDER;
    const yEnd = GH - BORDER;
    for (let cy = BORDER; cy < yEnd; cy++) {
      const row = cy * GW;
      const qy0 = cy - 5 > BORDER ? cy - 5 : BORDER;
      const qy1 = cy + 1 < yEnd - 1 ? cy + 1 : yEnd - 1;
      for (let cx = BORDER; cx < xEnd; cx++) {
        const i = row + cx;
        if (state[i] === EMPTY) continue;
        const own = layer[i] || 1;
        const qx0 = cx - 1 > BORDER ? cx - 1 : BORDER;
        const qx1 = cx + 1 < xEnd - 1 ? cx + 1 : xEnd - 1;
        let found = 0;
        for (let qy = qy0; qy <= qy1; qy++) {
          const qrow = qy * GW;
          for (let qx = qx0; qx <= qx1; qx++) {
            const q = qrow + qx;
            if (state[q] !== EMPTY && (layer[q] || 1) > own) {
              found = 1;
              break;
            }
          }
          if (found) break;
        }
        nearSeam[i] = found;
      }
    }
  }

  private nextGen() {
    this.gen++;
    if (this.gen > 0xfffffff0) {
      this.tag.fill(0);
      this.tag2.fill(0);
      this.gen = 1;
    }
    return this.gen;
  }

  fraction() {
    return this.solidInterior / this.interior;
  }

  cellIndex(x: number, y: number) {
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(y / CELL);
    if (cx < 0 || cy < 0 || cx >= GW || cy >= GH) return -1;
    return cy * GW + cx;
  }

  stateAt(x: number, y: number): number {
    const i = this.cellIndex(x, y);
    return i < 0 ? SOLID : this.state[i]!;
  }

  cellCenter(i: number): [number, number] {
    return [((i % GW) + 0.5) * CELL, (Math.floor(i / GW) + 0.5) * CELL];
  }

  /**
   * Treat each solid cell as a disc and test whether a circle of radius r at
   * (x, y) touches any of them. Returns a smoothed surface normal, which gives
   * natural looking bounces off the blobby territory edge.
   * Wet ink counts as solid when `includeWet` is set (hard-ink power), or
   * for cells laid at or before `curedBefore` (ink that has cured).
   */
  contact(x: number, y: number, r: number, out: ContactOut, includeWet = false, curedBefore = -Infinity): boolean {
    const D = r + CELL * 0.62;
    const x0 = Math.floor((x - D) / CELL);
    const x1 = Math.floor((x + D) / CELL);
    const y0 = Math.floor((y - D) / CELL);
    const y1 = Math.floor((y + D) / CELL);
    let sx = 0;
    let sy = 0;
    let hit = false;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        let s: number;
        const idx = cy * GW + cx;
        if (cx < 0 || cy < 0 || cx >= GW || cy >= GH) s = SOLID;
        else s = this.state[idx]!;
        if (s === SOLID || (s === WET && (includeWet || this.wetAt[idx]! <= curedBefore))) {
          const dx = x - (cx + 0.5) * CELL;
          const dy = y - (cy + 0.5) * CELL;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < D) {
            const w = (D - d) / (d + 1e-3);
            sx += dx * w;
            sy += dy * w;
            hit = true;
          }
        }
      }
    }
    if (hit) {
      const l = Math.hypot(sx, sy);
      if (l > 1e-6) {
        out.nx = sx / l;
        out.ny = sy / l;
      } else {
        out.nx = 0;
        out.ny = 0;
      }
    }
    return hit;
  }

  /** True if any still-soft WET cell (laid after `softAfter`) lies within r of (x, y). */
  wetNear(x: number, y: number, r: number, softAfter = -Infinity): boolean {
    if (this.wetList.length === 0) return false;
    const D = r + CELL * 0.5;
    const x0 = Math.max(0, Math.floor((x - D) / CELL));
    const x1 = Math.min(GW - 1, Math.floor((x + D) / CELL));
    const y0 = Math.max(0, Math.floor((y - D) / CELL));
    const y1 = Math.min(GH - 1, Math.floor((y + D) / CELL));
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const i = cy * GW + cx;
        if (this.state[i] !== WET || this.wetAt[i]! <= softAfter) continue;
        const dx = x - (cx + 0.5) * CELL;
        const dy = y - (cy + 0.5) * CELL;
        if (dx * dx + dy * dy < D * D) return true;
      }
    }
    return false;
  }

  /** True if cell i was reached by the last pocket flood. */
  inLastPocket(i: number) {
    return i >= 0 && this.tag[i] === this.lastPocket;
  }

  /** Mark a disc as solid on a what-if copy of the state (as stampWet then sealWet would). */
  stampInto(st: Uint8Array, x: number, y: number, r: number) {
    const x0 = Math.max(0, Math.floor((x - r) / CELL));
    const x1 = Math.min(GW - 1, Math.floor((x + r) / CELL));
    const y0 = Math.max(0, Math.floor((y - r) / CELL));
    const y1 = Math.min(GH - 1, Math.floor((y + r) / CELL));
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const i = cy * GW + cx;
        if (st[i] !== EMPTY) continue;
        const dx = x - (cx + 0.5) * CELL;
        const dy = y - (cy + 0.5) * CELL;
        if (dx * dx + dy * dy <= r * r) st[i] = SOLID;
      }
    }
  }

  /** Lay wet ink in a disc. Only EMPTY cells take ink. */
  stampWet(x: number, y: number, r: number, t: number, colorIdx: number) {
    const x0 = Math.max(0, Math.floor((x - r) / CELL));
    const x1 = Math.min(GW - 1, Math.floor((x + r) / CELL));
    const y0 = Math.max(0, Math.floor((y - r) / CELL));
    const y1 = Math.min(GH - 1, Math.floor((y + r) / CELL));
    const newLayer = layerOf(this.strokes + 1);
    const maxPx = GW - BORDER - 1;
    const maxPy = GH - BORDER - 1;
    let added = 0;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const i = cy * GW + cx;
        if (this.state[i] !== EMPTY) continue;
        const dx = x - (cx + 0.5) * CELL;
        const dy = y - (cy + 0.5) * CELL;
        if (dx * dx + dy * dy > r * r) continue;
        this.state[i] = WET;
        this.color[i] = colorIdx;
        this.layer[i] = newLayer;
        this.wetAt[i] = t;
        this.wetList.push(i);
        const py0 = cy - 1 > BORDER ? cy - 1 : BORDER;
        const py1 = cy + 5 < maxPy ? cy + 5 : maxPy;
        const px0 = cx - 1 > BORDER ? cx - 1 : BORDER;
        const px1 = cx + 1 < maxPx ? cx + 1 : maxPx;
        for (let py = py0; py <= py1; py++) {
          const prow = py * GW;
          for (let px = px0; px <= px1; px++) {
            const p = prow + px;
            if (this.state[p] !== EMPTY && (this.layer[p] || 1) < newLayer) this.nearSeam[p] = 1;
          }
        }
        added++;
      }
    }
    if (added > 0) this.dirty = true;
    return added;
  }

  /** Stamp dry solid ink in a disc directly. Only non-border EMPTY cells take ink. */
  stampSolid(x: number, y: number, r: number, t: number, colorIdx: number): number {
    const x0 = Math.max(BORDER, Math.floor((x - r) / CELL));
    const x1 = Math.min(GW - BORDER - 1, Math.floor((x + r) / CELL));
    const y0 = Math.max(BORDER, Math.floor((y - r) / CELL));
    const y1 = Math.min(GH - BORDER - 1, Math.floor((y + r) / CELL));
    const nextLayer = layerOf(this.strokes + 1);
    let added = 0;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const i = cy * GW + cx;
        if (this.state[i] !== EMPTY) continue;
        const dx = x - (cx + 0.5) * CELL;
        const dy = y - (cy + 0.5) * CELL;
        if (dx * dx + dy * dy > r * r) continue;
        this.state[i] = SOLID;
        this.color[i] = colorIdx;
        this.layer[i] = nextLayer;
        this.revealAt[i] = t - 1;
        this.flashAt[i] = t;
        added++;
      }
    }
    if (added > 0) {
      this.strokes++;
      this.solidInterior += added;
      this.bumpActive(t + Math.max(0.2, 1.05, DRIP_SECONDS + 0.1));
      this.recomputeSeams();
      this.version++;
      this.dirty = true;
    }
    return added;
  }

  /**
   * A wisp touched the soft ink: it splashes away. Cells that had already
   * cured (laid at or before `curedBefore`) stay, as a thin wall of territory.
   * Returns the cells that splashed.
   */
  breakWet(t: number, curedBefore = -Infinity): number[] {
    const splashed: number[] = [];
    let hadCured = false;
    this.strokes++; // cured cells keep the stroke's layer
    for (const i of this.wetList) {
      if (this.state[i] !== WET) continue;
      if (this.wetAt[i]! <= curedBefore) {
        this.state[i] = SOLID;
        this.revealAt[i] = t - 1;
        this.flashAt[i] = -10;
        this.solidInterior++;
        hadCured = true;
      } else {
        this.state[i] = EMPTY;
        this.fadeAt[i] = t;
        splashed.push(i);
      }
    }
    this.wetList.length = 0;
    if (hadCured) this.bumpActive(t - 1 + DRIP_SECONDS + 0.1);
    if (splashed.length > 0) this.bumpActive(t + 0.5);
    this.recomputeSeams();
    this.version++;
    this.dirty = true;
    return splashed;
  }

  /** The shot landed: wet ink hardens into territory. Returns the trail cells. */
  sealWet(t: number): number[] {
    const cells = this.wetList.slice();
    let sealed = false;
    this.strokes++; // the capture that follows shares this stroke's layer
    for (const i of cells) {
      if (this.state[i] === WET) {
        this.state[i] = SOLID;
        this.revealAt[i] = t - 1;
        this.flashAt[i] = t;
        this.solidInterior++;
        sealed = true;
      }
    }
    this.wetList.length = 0;
    if (sealed) this.bumpActive(t + Math.max(1.05, DRIP_SECONDS + 0.1));
    this.recomputeSeams();
    this.version++;
    this.dirty = true;
    return cells;
  }

  private isBorder(i: number) {
    const cx = i % GW;
    const cy = (i / GW) | 0;
    return cx < BORDER || cy < BORDER || cx >= GW - BORDER || cy >= GH - BORDER;
  }

  /**
   * An eater wisp bites the territory: solid (non-border) cells within r turn
   * back into open space. Returns the eaten cell indices.
   */
  erode(x: number, y: number, r: number, t: number): number[] {
    const out: number[] = [];
    const x0 = Math.max(0, Math.floor((x - r) / CELL));
    const x1 = Math.min(GW - 1, Math.floor((x + r) / CELL));
    const y0 = Math.max(0, Math.floor((y - r) / CELL));
    const y1 = Math.min(GH - 1, Math.floor((y + r) / CELL));
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const i = cy * GW + cx;
        if (this.state[i] !== SOLID || this.isBorder(i)) continue;
        const dx = x - (cx + 0.5) * CELL;
        const dy = y - (cy + 0.5) * CELL;
        if (dx * dx + dy * dy > r * r) continue;
        this.state[i] = EMPTY;
        this.eatenAt[i] = t;
        this.solidInterior--;
        out.push(i);
      }
    }
    if (out.length > 0) {
      this.bumpActive(t + 0.4);
      this.recomputeSeams();
      this.version++;
      this.dirty = true;
    }
    return out;
  }

  /**
   * Size (in cells) of the open pocket containing cell `start`, counting no
   * further than `limit + 1`. Returns 0 if `start` is not open.
   */
  pocketSize(start: number, limit: number): number {
    return this.pocketSizeIn(this.state, start, limit);
  }

  /** Tag of the cells the last pocketSize/pocketSizeIn flood reached. */
  private lastPocket = 0;

  /**
   * pocketSize over any board state (such as a what-if copy with a planned
   * shot drawn in). When the pocket fits within `limit`, every one of its
   * cells is tagged, so inLastPocket() can ask who else shares it.
   */
  pocketSizeIn(state: Uint8Array, start: number, limit: number): number {
    const { queue, tag, n } = this;
    if (start < 0 || state[start] !== EMPTY) return 0;
    const g = this.nextGen();
    this.lastPocket = g;
    tag[start] = g;
    queue[0] = start;
    let qh = 0;
    let qt = 1;
    while (qh < qt && qt <= limit) {
      const i = queue[qh++]!;
      const cx = i % GW;
      if (cx > 0) {
        const j = i - 1;
        if (state[j] === EMPTY && tag[j] !== g) {
          tag[j] = g;
          queue[qt++] = j;
        }
      }
      if (cx < GW - 1) {
        const j = i + 1;
        if (state[j] === EMPTY && tag[j] !== g) {
          tag[j] = g;
          queue[qt++] = j;
        }
      }
      if (i >= GW) {
        const j = i - GW;
        if (state[j] === EMPTY && tag[j] !== g) {
          tag[j] = g;
          queue[qt++] = j;
        }
      }
      if (i < n - GW) {
        const j = i + GW;
        if (state[j] === EMPTY && tag[j] !== g) {
          tag[j] = g;
          queue[qt++] = j;
        }
      }
    }
    return qt;
  }

  /**
   * Flood fill from every wisp; every EMPTY cell no wisp can reach is
   * captured and painted with `colorIdx`. The reveal time of each captured
   * cell grows with its distance from the trail so the colour pours out of
   * the freshly sealed line.
   */
  capture(seeds: number[], trail: number[], t: number, colorIdx: number, randFn: () => number = Math.random): CaptureResult {
    const { state, queue, dist, tag, tag2 } = this;
    const reach = this.nextGen();
    let qh = 0;
    let qt = 0;
    for (const s of seeds) {
      if (s >= 0 && state[s] === EMPTY && tag[s] !== reach) {
        tag[s] = reach;
        queue[qt++] = s;
      }
    }
    while (qh < qt) {
      const i = queue[qh++]!;
      const cx = i % GW;
      if (cx > 0) qt = this.visit(i - 1, reach, qt);
      if (cx < GW - 1) qt = this.visit(i + 1, reach, qt);
      if (i >= GW) qt = this.visit(i - GW, reach, qt);
      if (i < this.n - GW) qt = this.visit(i + GW, reach, qt);
    }

    // Captured = EMPTY and unreachable.
    const cap = this.nextGen();
    let total = 0;
    for (let i = 0; i < this.n; i++) {
      if (state[i] === EMPTY && tag[i] !== reach) {
        tag[i] = cap;
        dist[i] = -1;
        total++;
      }
    }
    if (total === 0) return { regions: [], total: 0, revealDuration: 0 };

    // Distance field from the trail into captured cells.
    qh = qt = 0;
    for (const i of trail) {
      dist[i] = 0;
      queue[qt++] = i;
    }
    qt = this.distBfs(qh, qt, cap);
    // Any captured pocket not touching the trail pours from its own rim.
    qh = qt = 0;
    for (let i = 0; i < this.n; i++) {
      if (tag[i] === cap && dist[i]! < 0 && this.hasSolidNeighbour(i)) {
        dist[i] = 0;
        queue[qt++] = i;
      }
    }
    this.distBfs(qh, qt, cap);

    // Connected components for scoring and popups.
    const regions: Region[] = [];
    const done = this.nextGen();
    for (let s = 0; s < this.n; s++) {
      if (tag[s] !== cap || tag2[s] === done) continue;
      tag2[s] = done;
      let h = 0;
      let tl = 0;
      queue[tl++] = s;
      let sx = 0;
      let sy = 0;
      while (h < tl) {
        const i = queue[h++]!;
        const cx = i % GW;
        const cy = (i / GW) | 0;
        sx += cx;
        sy += cy;
        if (cx > 0) {
          const j = i - 1;
          if (tag[j] === cap && tag2[j] !== done) {
            tag2[j] = done;
            queue[tl++] = j;
          }
        }
        if (cx < GW - 1) {
          const j = i + 1;
          if (tag[j] === cap && tag2[j] !== done) {
            tag2[j] = done;
            queue[tl++] = j;
          }
        }
        if (cy > 0) {
          const j = i - GW;
          if (tag[j] === cap && tag2[j] !== done) {
            tag2[j] = done;
            queue[tl++] = j;
          }
        }
        if (cy < GH - 1) {
          const j = i + GW;
          if (tag[j] === cap && tag2[j] !== done) {
            tag2[j] = done;
            queue[tl++] = j;
          }
        }
      }
      regions.push({ cells: tl, cx: (sx / tl + 0.5) * CELL, cy: (sy / tl + 0.5) * CELL });
    }

    // Pour: ink runs down from where it enters each pocket (the sealing
    // ribbon, or a pocket's top rim), spreads sideways more slowly and wicks
    // upward last. Rescaled so the slowest cell lands when the old radial
    // spread would have, keeping the pacing.
    let maxDist = 0;
    const entry: number[] = [];
    for (let i = 0; i < this.n; i++) {
      if (tag[i] !== cap) continue;
      const di = dist[i]!;
      if (di > maxDist) maxDist = di;
      // next to the ribbon, or a rim-seeded pocket's top edge
      if (di === 1 || (di === 0 && i >= GW && state[i - GW] !== EMPTY)) entry.push(i);
    }
    if (entry.length === 0) for (let i = 0; i < this.n; i++) if (tag[i] === cap && dist[i]! <= 1) entry.push(i);
    const maxCost = this.pour(entry, (i) => tag[i] === cap, randFn);
    const k = maxCost > 0 ? maxDist / maxCost : 0;

    // Commit.
    let maxReveal = 0;
    for (let i = 0; i < this.n; i++) {
      if (tag[i] !== cap) continue;
      const d = Math.max(0, this.cost[i]! * k);
      const delay = 0.04 + Math.pow(d, 0.88) * REVEAL_PER_CELL;
      state[i] = SOLID;
      this.color[i] = colorIdx;
      this.layer[i] = layerOf(this.strokes);
      this.revealAt[i] = t + delay;
      this.flashAt[i] = t + delay;
      if (delay > maxReveal) maxReveal = delay;
    }
    this.solidInterior += total;
    this.bumpActive(t + maxReveal + Math.max(0.2, 1.05, DRIP_SECONDS + 0.1));
    this.recomputeSeams();
    this.version++;
    this.dirty = true;
    return { regions, total, revealDuration: maxReveal };
  }

  /**
   * Level clear: every remaining open cell is flooded by the colours of the
   * territory around it, spreading outward like ink bleeding through paper.
   */
  fillAll(t: number, fallbackColor: number, randFn: () => number = Math.random): number {
    const { state, queue, dist, color, tag, n } = this;
    const g = this.nextGen();
    const top = layerOf(++this.strokes); // the clearing flood pours over everything
    let qt = 0;
    for (let i = 0; i < n; i++) {
      if (state[i] === SOLID && color[i] !== 0 && this.hasEmptyNeighbour(i)) {
        dist[i] = 0;
        queue[qt++] = i;
      }
    }
    if (qt === 0) {
      for (let i = 0; i < n; i++) {
        if (state[i] === SOLID && this.hasEmptyNeighbour(i)) {
          color[i] = fallbackColor;
          dist[i] = 0;
          queue[qt++] = i;
        }
      }
    }
    let qh = 0;
    let filled = 0;
    while (qh < qt) {
      const i = queue[qh++]!;
      const cx = i % GW;
      const nextDist = dist[i]! + 1;
      const ci = color[i]!;
      if (cx > 0) {
        const j = i - 1;
        if (state[j] === EMPTY && tag[j] !== g) {
          tag[j] = g;
          dist[j] = nextDist;
          color[j] = ci;
          queue[qt++] = j;
        }
      }
      if (cx < GW - 1) {
        const j = i + 1;
        if (state[j] === EMPTY && tag[j] !== g) {
          tag[j] = g;
          dist[j] = nextDist;
          color[j] = ci;
          queue[qt++] = j;
        }
      }
      if (i >= GW) {
        const j = i - GW;
        if (state[j] === EMPTY && tag[j] !== g) {
          tag[j] = g;
          dist[j] = nextDist;
          color[j] = ci;
          queue[qt++] = j;
        }
      }
      if (i < n - GW) {
        const j = i + GW;
        if (state[j] === EMPTY && tag[j] !== g) {
          tag[j] = g;
          dist[j] = nextDist;
          color[j] = ci;
          queue[qt++] = j;
        }
      }
    }
    // the flood pours down too (same pacing as the old radial spread)
    let maxDist = 0;
    const entry: number[] = [];
    for (let k = 0; k < qt; k++) {
      const i = queue[k]!;
      if (state[i] !== EMPTY) continue;
      const di = dist[i]!;
      if (di > maxDist) maxDist = di;
      if (di === 1 && i >= GW && state[i - GW] !== EMPTY) entry.push(i);
    }
    if (entry.length === 0) {
      for (let k = 0; k < qt; k++) {
        const i = queue[k]!;
        if (state[i] === EMPTY && dist[i] === 1) entry.push(i);
      }
    }
    const maxCost = this.pour(entry, (i) => tag[i] === g && state[i] === EMPTY, randFn);
    const scale = maxCost > 0 ? maxDist / maxCost : 0;
    let maxDelay = 0;
    for (let k = 0; k < qt; k++) {
      const i = queue[k]!;
      if (state[i] !== EMPTY) continue;
      state[i] = SOLID;
      this.layer[i] = top;
      const delay = 0.05 + Math.pow(this.cost[i]! * scale, 0.9) * REVEAL_PER_CELL * 1.2;
      this.revealAt[i] = t + delay;
      this.flashAt[i] = t + delay;
      if (delay > maxDelay) maxDelay = delay;
      filled++;
    }
    if (filled > 0) {
      this.solidInterior += filled;
      this.bumpActive(t + maxDelay + Math.max(0.2, 1.05, DRIP_SECONDS + 0.1));
      this.recomputeSeams();
      this.version++;
      this.dirty = true;
    }
    return filled;
  }

  /**
   * Weighted flood (Dial's algorithm) from `seeds` over cells where `inside`
   * holds, writing each cell's cost into this.cost and returning the largest.
   * Moving down is cheap, sideways dearer and up dearest, so the front runs
   * downward like liquid on a tilted page. The downward cost wavers smoothly
   * along x (a wavy leading edge), and a few columns are cheaper still: drips
   * that run ahead of the front. Unreached cells get the largest cost.
   */
  pour(seeds: number[], inside: (i: number) => boolean, randFn: () => number = Math.random): number {
    const { cost, downCost, bucketHead, bucketCell, bucketNext, n } = this;
    const UNSET = 0x3fffffff;
    const SIDE = 7;
    const UP = 15;
    const ph = randFn() * 100;
    for (let x = 0; x < GW; x++) {
      const wave = 0.5 + 0.5 * Math.sin(x * 0.31 + ph) * Math.sin(x * 0.11 + ph * 1.7);
      downCost[x] = 3 + Math.round(wave * 3);
      if (randFn() < 0.06) downCost[x] = 2; // a drip
    }
    for (let i = 0; i < n; i++) if (inside(i)) cost[i] = UNSET;
    bucketHead.fill(-1);
    let poolPtr = 0;
    let remaining = 0;
    for (let s = 0; s < seeds.length; s++) {
      const i = seeds[s]!;
      if (!inside(i) || cost[i] === 0) continue;
      cost[i] = 0;
      bucketCell[poolPtr] = i;
      bucketNext[poolPtr] = bucketHead[0]!;
      bucketHead[0] = poolPtr++;
      remaining++;
    }
    let maxCost = 0;
    for (let c = 0; remaining > 0; c++) {
      const slot = c & 15;
      let node = bucketHead[slot]!;
      if (node < 0) continue;
      bucketHead[slot] = -1;
      while (node >= 0) {
        const i = bucketCell[node]!;
        node = bucketNext[node]!;
        remaining--;
        if (cost[i] !== c) continue; // stale entry
        if (c > maxCost) maxCost = c;
        const cx = i % GW;
        if (i < n - GW) {
          const j = i + GW;
          if (inside(j)) {
            const nc = c + downCost[cx]!;
            if (nc < cost[j]!) {
              cost[j] = nc;
              const ns = nc & 15;
              bucketCell[poolPtr] = j;
              bucketNext[poolPtr] = bucketHead[ns]!;
              bucketHead[ns] = poolPtr++;
              remaining++;
            }
          }
        }
        if (cx > 0) {
          const j = i - 1;
          if (inside(j)) {
            const nc = c + SIDE;
            if (nc < cost[j]!) {
              cost[j] = nc;
              const ns = nc & 15;
              bucketCell[poolPtr] = j;
              bucketNext[poolPtr] = bucketHead[ns]!;
              bucketHead[ns] = poolPtr++;
              remaining++;
            }
          }
        }
        if (cx < GW - 1) {
          const j = i + 1;
          if (inside(j)) {
            const nc = c + SIDE;
            if (nc < cost[j]!) {
              cost[j] = nc;
              const ns = nc & 15;
              bucketCell[poolPtr] = j;
              bucketNext[poolPtr] = bucketHead[ns]!;
              bucketHead[ns] = poolPtr++;
              remaining++;
            }
          }
        }
        if (i >= GW) {
          const j = i - GW;
          if (inside(j)) {
            const nc = c + UP;
            if (nc < cost[j]!) {
              cost[j] = nc;
              const ns = nc & 15;
              bucketCell[poolPtr] = j;
              bucketNext[poolPtr] = bucketHead[ns]!;
              bucketHead[ns] = poolPtr++;
              remaining++;
            }
          }
        }
      }
    }
    for (let i = 0; i < n; i++) if (inside(i) && cost[i] === UNSET) cost[i] = maxCost;
    return maxCost;
  }

  private visit(j: number, g: number, qt: number) {
    if (this.state[j] === EMPTY && this.tag[j] !== g) {
      this.tag[j] = g;
      this.queue[qt++] = j;
    }
    return qt;
  }

  private distBfs(qh: number, qt: number, cap: number) {
    const { queue, dist, tag } = this;
    while (qh < qt) {
      const i = queue[qh++]!;
      const cx = i % GW;
      const d = dist[i]! + 1;
      if (cx > 0 && tag[i - 1] === cap && dist[i - 1]! < 0) {
        dist[i - 1] = d;
        queue[qt++] = i - 1;
      }
      if (cx < GW - 1 && tag[i + 1] === cap && dist[i + 1]! < 0) {
        dist[i + 1] = d;
        queue[qt++] = i + 1;
      }
      if (i >= GW && tag[i - GW] === cap && dist[i - GW]! < 0) {
        dist[i - GW] = d;
        queue[qt++] = i - GW;
      }
      if (i < this.n - GW && tag[i + GW] === cap && dist[i + GW]! < 0) {
        dist[i + GW] = d;
        queue[qt++] = i + GW;
      }
    }
    return qt;
  }

  private hasSolidNeighbour(i: number) {
    const cx = i % GW;
    const s = this.state;
    return (
      (cx > 0 && s[i - 1] === SOLID) ||
      (cx < GW - 1 && s[i + 1] === SOLID) ||
      (i >= GW && s[i - GW] === SOLID) ||
      (i < this.n - GW && s[i + GW] === SOLID)
    );
  }

  private hasEmptyNeighbour(i: number) {
    const cx = i % GW;
    const s = this.state;
    return (
      (cx > 0 && s[i - 1] === EMPTY) ||
      (cx < GW - 1 && s[i + 1] === EMPTY) ||
      (i >= GW && s[i - GW] === EMPTY) ||
      (i < this.n - GW && s[i + GW] === EMPTY)
    );
  }

  /** Find the nearest EMPTY cell to a point (used to rescue stuck wisps). */
  nearestEmpty(x: number, y: number, maxR = 12): [number, number] | null {
    const cx0 = Math.floor(x / CELL);
    const cy0 = Math.floor(y / CELL);
    for (let r = 0; r <= maxR; r++) {
      let best = -1;
      let bestD = Infinity;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const cx = cx0 + dx;
          const cy = cy0 + dy;
          if (cx < 0 || cy < 0 || cx >= GW || cy >= GH) continue;
          const i = cy * GW + cx;
          if (this.state[i] !== EMPTY) continue;
          const d = dx * dx + dy * dy;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
      if (best >= 0) return this.cellCenter(best);
    }
    return null;
  }

  /** True if the GPU field/colour textures need re-packing at time `t`. */
  needsPack(t: number, themeKey = ''): boolean {
    return this.dirty || themeKey !== this.lastPackTheme || this.wetList.length > 0 || t <= this.activeUntil;
  }

  /**
   * Pack the grid into two RGBA8 textures for the territory shader.
   * field: R = solid coverage, G = wet ink, B = fresh flash,
   *        A = (drip7 << 1) | nearSeamBit, where drip7 (0..127) tracks creep/drip
   *        progress over DRIP_SECONDS and bit 0 flags cells near a newer-layer seam.
   * color: palette colour, A = paint layer (0 = no colour, 1..254 = stroke order, 255 = border)
   */
  pack(t: number, field: Uint8Array, col: Uint8Array, themeKey = '', cureTime = INK_CURE_TIME) {
    const { state, revealAt, wetAt, fadeAt, flashAt, eatenAt, color, layer, nearSeam } = this;
    const cureBlend = Math.min(INK_CURE_BLEND, cureTime);
    for (let i = 0, o = 0; i < this.n; i++, o += 4) {
      const s = state[i];
      let solid = 0;
      let wet = 0;
      let flash = 0;
      if (s === SOLID) {
        const a = (t - revealAt[i]!) / 0.16;
        solid = a <= 0 ? 0 : a >= 1 ? 1 : a;
        const f = t - flashAt[i]!;
        if (f >= 0 && f < 1) flash = (1 - f) * (1 - f);
      } else if (s === WET) {
        const age = t - wetAt[i]!;
        const a = age / 0.06;
        wet = a <= 0 ? 0 : a >= 1 ? 1 : a;
        // curing: crossfade from glossy wet ink to dried territory
        if (cureBlend <= 0) {
          solid = 1;
          wet = 0;
        } else {
          const k = (age - (cureTime - cureBlend)) / cureBlend;
          if (k > 0) {
            const c = k >= 1 ? 1 : k * k * (3 - 2 * k);
            solid = c;
            wet *= 1 - c;
          }
        }
      } else {
        const f = t - fadeAt[i]!;
        if (f >= 0 && f < 0.45) wet = 1 - f / 0.45;
        const e = t - eatenAt[i]!;
        if (e >= 0 && e < 0.35) solid = 1 - e / 0.35;
      }
      field[o] = (solid * 255) | 0;
      field[o + 1] = (wet * 255) | 0;
      field[o + 2] = (flash * 255) | 0;
      let drip = 0;
      if (s === SOLID) {
        // creep from when the ink actually landed (a sealed ribbon is revealed early, but flashes on landing)
        const age = t - Math.max(revealAt[i]!, flashAt[i]!);
        drip = age <= 0 ? 0 : age >= DRIP_SECONDS ? 1 : age / DRIP_SECONDS;
      }
      const drip7 = Math.min(127, (drip * 127) | 0);
      field[o + 3] = (drip7 << 1) | (nearSeam[i] ? 1 : 0);
      if (solid > 0 || wet > 0) {
        const c = PALETTE[color[i]!] ?? PALETTE[0]!;
        col[o] = (c[0] * 255) | 0;
        col[o + 1] = (c[1] * 255) | 0;
        col[o + 2] = (c[2] * 255) | 0;
        // 255 marks the frame (never stained); other ink without a stroke is the oldest layer
        col[o + 3] = this.isBorder(i) ? 255 : layer[i] || 1;
      } else {
        col[o] = col[o + 1] = col[o + 2] = col[o + 3] = 0;
      }
    }
    this.lastPackTheme = themeKey;
    if (t > this.activeUntil && this.wetList.length === 0) this.dirty = false;
  }
}
