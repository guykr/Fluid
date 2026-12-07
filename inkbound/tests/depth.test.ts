import { describe, expect, it } from 'vitest';
import { ARENA_H, BORDER, DAILY_LEVELS, GH, GW, MAX_LIVES, STEP, WORLD_W, levelSpec } from '../src/config';
import { EMPTY, SOLID } from '../src/grid';
import { Game, type Wisp } from '../src/game';
import { SaveStore } from '../src/save';

const run = (g: Game, sec: number) => {
  for (let i = 0; i < Math.round(sec / STEP); i++) g.step(STEP);
};

/** A level-N game with no pegs/orbs and a single parked wisp. */
function setup(level: number, wispX = 500, wispY = 450) {
  const g = new Game();
  g.setupLevel(level, false);
  g.phase = 'playing' as Game['phase'];
  g.pegs = [];
  g.spinners = [];
  g.wells = [];
  g.orbs = [];
  g.wisps.length = 1;
  const w = g.wisps[0]!;
  // colour 0 matches no ink, so these tests are not about popping
  Object.assign(w, { x: wispX, y: wispY, px: wispX, py: wispY, vx: 0, vy: 0, speed: 0.001, born: 0, kind: 'normal', color: 0 });
  g.placeLauncher(300, ARENA_H);
  return { g, w };
}

function fireUp(g: Game, x = 300) {
  g.setBounces(0);
  g.aimAt(x, 0);
  expect(g.fire()).toBe(true);
}

describe('level progression', () => {
  it('phases in one mechanic per level', () => {
    expect(levelSpec(1)).toMatchObject({
      wisps: 1,
      pegs: 0,
      hunters: 0,
      eaters: 0,
      drifters: 0,
      powerups: 0,
      bumpers: 0,
      spinners: 0,
      wells: 0,
    });
    expect(levelSpec(2).pegs).toBeGreaterThan(0);
    expect(levelSpec(3).powerups).toBeGreaterThan(0);
    expect(levelSpec(4).wallBounces).toBe(1);
    expect(levelSpec(5).bumpers).toBeGreaterThan(0);
    expect(levelSpec(6).drifters).toBeGreaterThan(0);
    expect(levelSpec(7).hunters).toBeGreaterThan(0);
    expect(levelSpec(8).spinners).toBeGreaterThan(0);
    expect(levelSpec(9).eaters).toBeGreaterThan(0);
    expect(levelSpec(10).wells).toBeGreaterThan(0);
    for (let l = 1; l < 30; l++) {
      const s = levelSpec(l);
      expect(s.hunters + s.eaters).toBeLessThanOrEqual(s.wisps);
      expect(s.drifters).toBeLessThanOrEqual(s.pegs);
    }
  });

  it('keeps the early levels gentle', () => {
    // no hostile wisp kinds before level 5, and only a little more pressure per level
    for (const l of [1, 2, 3, 4, 5]) expect(levelSpec(l)).toMatchObject({ hunters: 0, eaters: 0 });
    // pressure never jumps: at most one extra wisp per level, and gentle speed / target steps
    for (let l = 1; l < 20; l++) {
      const a = levelSpec(l);
      const b = levelSpec(l + 1);
      expect(b.wisps - a.wisps).toBeLessThanOrEqual(1);
      expect(b.wispSpeed - a.wispSpeed).toBeLessThanOrEqual(10);
      expect(b.target - a.target).toBeLessThanOrEqual(0.015);
    }
    expect(levelSpec(3).wisps).toBe(2);
  });

  it('creates the special wisps and drifting pegs it asks for', () => {
    const g = new Game();
    g.setupLevel(10, false);
    const spec = levelSpec(10);
    expect(g.wisps.filter((w) => w.kind === 'hunter').length).toBe(spec.hunters);
    expect(g.wisps.filter((w) => w.kind === 'eater').length).toBe(spec.eaters);
    expect(g.pegs.filter((p) => p.orbitR > 0).length).toBeGreaterThan(0);
    expect(g.orbs.length).toBe(spec.powerups);
  });
});

describe('power orbs', () => {
  function orbGame(kind: 'freeze' | 'harden' | 'drop') {
    const { g } = setup(2);
    g.orbs = [{ x: 150, y: 500, px: 150, py: 500, vx: 0, vy: 0, kind, born: 0, seed: 0, claimAt: -1 }];
    fireUp(g);
    run(g, 1.2); // flight
    return g;
  }

  it('freeze is claimed by sealing it, after the colour reaches it', () => {
    const g = orbGame('freeze');
    expect(g.shot).toBe(null);
    run(g, 2);
    expect(g.orbs.length).toBe(0);
    expect(g.freezeUntil).toBeGreaterThan(g.t);
  });

  it('harden adds a charge that the next shot consumes', () => {
    const g = orbGame('harden');
    run(g, 2);
    expect(g.hardCharges).toBe(1);
    g.aimAt(450, 0);
    g.fire();
    expect(g.shot!.hard).toBe(true);
    expect(g.hardCharges).toBe(0);
  });

  it('drop gives a life', () => {
    const g = new Game();
    const before = g.lives; // a fresh game starts with 3
    const g2 = orbGame('drop');
    run(g2, 2);
    expect(g2.lives).toBe(before + 1);
    void g;
  });

  it('an orb in a pocket with a wisp is not claimed', () => {
    const { g } = setup(2, 100, 450);
    g.orbs = [{ x: 150, y: 500, px: 150, py: 500, vx: 0, vy: 0, kind: 'freeze', born: 0, seed: 0, claimAt: -1 }];
    fireUp(g);
    run(g, 3);
    expect(g.orbs[0]?.claimAt).toBeLessThan(0);
  });
});

describe('hardened ink', () => {
  it('passes through a wisp without losing a life', () => {
    const { g, w } = setup(2, 300, 500); // wisp right in the firing line
    g.hardCharges = 1;
    const lives = g.lives;
    fireUp(g);
    run(g, 2);
    expect(g.lives).toBe(lives);
    expect(g.grid.fraction()).toBeGreaterThan(0.2);
    expect(Number.isFinite(w.x)).toBe(true);
  });
});

describe('knockback', () => {
  it('a shot that strikes a wisp shoves it aside instead of splashing', () => {
    const { g, w } = setup(2, 302, 500); // a hair right of the firing line
    const lives = g.lives;
    fireUp(g);
    let knocked = false;
    for (let i = 0; i < 120 * 2; i++) {
      g.step(STEP);
      if (g.events.some((e) => e.type === 'knock')) knocked = true;
      if (g.events.some((e) => e.type === 'break')) break;
      g.events.length = 0;
    }
    expect(knocked).toBe(true);
    expect(g.lives).toBe(lives);
    expect(w.x).toBeGreaterThan(320); // pushed to the right, away from the ribbon
    expect(g.grid.fraction()).toBeGreaterThan(0.2); // and the shot still sealed
  });

  it('wet ink touched by a wisp still splashes', () => {
    const { g, w } = setup(2, 360, 500);
    const lives = g.lives;
    fireUp(g);
    run(g, 0.4); // ribbon laid along x = 300
    Object.assign(w, { x: 330, y: 500, vx: -200, vy: 0, speed: 200 });
    run(g, 0.5);
    expect(g.lives).toBe(lives - 1);
  });
});

describe('match to pop', () => {
  /** Level 3 with two parked wisps: `a` far left, `b` on the right. */
  function two(colorA: number, colorB: number) {
    const { g, w: a } = setup(3, 60, 450);
    const b = { ...a, x: 450, y: 450, px: 450, py: 450, seed: 1 };
    g.wisps.push(b);
    a.color = colorA;
    b.color = colorB;
    return { g, a, b };
  }
  /** Fire straight up from x: x = 120 cuts off a strip of about 19% of the board, x = 300 halves it. */
  function fireColor(g: Game, color: number, x = 120) {
    g.queue[0] = color;
    g.placeLauncher(x, ARENA_H);
    fireUp(g, x);
    run(g, 3);
  }

  it('a wisp trapped in a small pocket with its own colour pops, and the pocket floods', () => {
    const { g, a, b } = two(2, 4);
    const score = g.score;
    fireColor(g, 2);
    expect(g.wisps).not.toContain(a); // popped and removed
    expect(g.wisps).toContain(b);
    expect(g.grid.stateAt(60, 450)).not.toBe(EMPTY);
    expect(g.grid.stateAt(450, 450)).toBe(EMPTY);
    expect(g.score).toBeGreaterThanOrEqual(score + 250);
  });

  it('does not pop in a big pocket, and says why', () => {
    const { g, a } = two(2, 4);
    Object.assign(a, { x: 150, px: 150 });
    g.queue[0] = 2;
    g.placeLauncher(300, ARENA_H);
    fireUp(g, 300); // halves the board: a's pocket is ~50%
    let hint = false;
    for (let i = 0; i < 120 * 3; i++) {
      g.step(STEP);
      if (g.events.some((e) => e.type === 'popup' && e.text === 'Trap it smaller')) hint = true;
      g.events.length = 0;
    }
    expect(hint).toBe(true);
    expect(g.wisps).toContain(a);
    expect(a.popAt).toBeLessThan(0);
    expect(g.grid.stateAt(150, 450)).toBe(EMPTY);
  });

  it('does not pop while another colour shares its pocket', () => {
    const { g, a, b } = two(2, 4);
    Object.assign(b, { x: 90, px: 90, y: 600, py: 600 }); // same strip as a
    g.spec.target = 0.99; // the empty right side floods; don't let that end the level
    fireColor(g, 2);
    expect(g.wisps).toContain(a);
    expect(a.popAt).toBeLessThan(0);
    expect(g.grid.stateAt(60, 450)).toBe(EMPTY);
  });

  it('popping the last wisp clears the level', () => {
    const { g, b } = two(2, 4);
    g.wisps = g.wisps.filter((w) => w !== b);
    fireColor(g, 2);
    expect(g.allPopped).toBe(true);
    expect(['clearing', 'cleared']).toContain(g.phase);
  });

  it('level 1 is not won by the first matching shot', () => {
    const g = new Game();
    g.setupLevel(1, false);
    g.phase = 'playing' as Game['phase'];
    const w = g.wisps[0]!;
    Object.assign(w, { x: 450, y: 450, px: 450, py: 450, vx: 0, vy: 0, speed: 0.001, born: 0 });
    g.queue[0] = w.color;
    g.placeLauncher(300, ARENA_H);
    fireUp(g, 300);
    run(g, 3);
    expect(g.phase).toBe('playing');
    expect(g.wisps).toContain(w);
    expect(g.grid.fraction()).toBeLessThan(0.6);
  });

  it('deals mostly colours that live wisps wear', () => {
    const g = new Game(new SaveStore(null), 42);
    g.setupLevel(9, false);
    g.wisps.length = 1;
    g.wisps[0]!.color = g.levelColors[0]!;
    let hits = 0;
    for (let i = 0; i < 400; i++) {
      g.queue.length = 0;
      g.queue.push(g.dealInk());
      if (g.queue[0] === g.levelColors[0]) hits++;
      expect(g.levelColors).toContain(g.queue[0]);
    }
    expect(hits / 400).toBeGreaterThan(0.5);
  });
});

describe('obstacles', () => {
  it('a bumper flings a wisp that touches it', () => {
    const { g, w } = setup(3, 300, 400);
    g.pegs = [
      {
        x: 300,
        y: 360,
        px: 300,
        py: 360,
        ox: 300,
        oy: 360,
        r: 17,
        orbitR: 0,
        orbitW: 0,
        phase: 0,
        flash: 0,
        wob: 0,
        wobV: 0,
        born: 0,
        absorbedAt: -1,
        popped: false,
        bumper: true,
      },
    ];
    Object.assign(w, { vx: 0, vy: -120, speed: 120 });
    run(g, 0.4);
    expect(w.kick).toBeGreaterThan(0);
    expect(w.y).toBeGreaterThan(430); // thrown back down, well past its start
  });

  it('a shot that hits a bumper pays out', () => {
    const { g } = setup(3, 550, 100);
    g.pegs = [
      {
        x: 300,
        y: 500,
        px: 300,
        py: 500,
        ox: 300,
        oy: 500,
        r: 17,
        orbitR: 0,
        orbitW: 0,
        phase: 0,
        flash: 0,
        wob: 0,
        wobV: 0,
        born: 0,
        absorbedAt: -1,
        popped: false,
        bumper: true,
      },
    ];
    const score = g.score;
    fireUp(g);
    run(g, 0.5);
    expect(g.score).toBeGreaterThanOrEqual(score + 25);
  });

  it('a spinner deflects the shot, and the aim guide shows it', () => {
    const { g } = setup(6, 550, 100);
    g.spinners = [{ x: 300, y: 500, len: 50, angle: Math.PI / 4, pa: Math.PI / 4, w: 0, flash: 0, born: 0, absorbedAt: -1, popped: false }];
    g.setBounces(0);
    g.aimAt(300, 0);
    const pts: number[] = [];
    const marks: number[] = [];
    g.predict(pts, marks);
    // the guide's last point is well off the straight line x = 300
    expect(Math.abs(pts[pts.length - 3]! - 300)).toBeGreaterThan(40);
    g.fire();
    run(g, 0.4);
    expect(g.shot === null || Math.abs(g.shot.vx) > 0.5).toBe(true);
  });

  it('a gravity well bends a passing shot', () => {
    const { g } = setup(8, 550, 100);
    g.wells = [{ x: 380, y: 450, flash: 0, seed: 0, born: 0, absorbedAt: -1, popped: false }];
    g.setBounces(0);
    g.aimAt(300, 0);
    const pts: number[] = [];
    g.predict(pts, []);
    // straight up from x = 300 would stay at 300; the well pulls it right
    const xs = pts.filter((_, i) => i % 3 === 0);
    expect(Math.max(...xs)).toBeGreaterThan(315);
  });

  it('spinners and wells sealed into territory pop for points', () => {
    const { g } = setup(8, 500, 450);
    g.spinners = [{ x: 150, y: 400, len: 40, angle: 0, pa: 0, w: 1, flash: 0, born: 0, absorbedAt: -1, popped: false }];
    g.wells = [{ x: 150, y: 650, flash: 0, seed: 0, born: 0, absorbedAt: -1, popped: false }];
    g.aimAt(300, 0);
    g.setBounces(0);
    // keep the shot clear of both: straight up from x = 300 seals the left half
    fireUp(g);
    run(g, 3);
    expect(g.spinners[0]!.absorbedAt).toBeGreaterThanOrEqual(0);
    expect(g.wells[0]!.absorbedAt).toBeGreaterThanOrEqual(0);
    expect(g.spinners[0]!.popped && g.wells[0]!.popped).toBe(true);
  });
});

describe('eaters', () => {
  it('bite territory on contact but never the border', () => {
    const { g, w } = setup(5, 300, 300);
    // fill the left third so there is territory to bite
    for (let cy = BORDER; cy < GH - BORDER; cy++)
      for (let cx = BORDER; cx < 40; cx++) {
        g.grid.state[cy * GW + cx] = SOLID;
        g.grid.color[cy * GW + cx] = 2;
        g.grid.solidInterior++;
      }
    const before = g.grid.solidInterior;
    Object.assign(w, { kind: 'eater', x: 300, y: 300, vx: -180, vy: 10, speed: 180 });
    run(g, 6);
    expect(g.grid.solidInterior).toBeLessThan(before);
    // border intact
    for (let cy = 0; cy < GH; cy++) for (let cx = 0; cx < BORDER; cx++) expect(g.grid.state[cy * GW + cx]).toBe(SOLID);
  });
});

describe('hunters', () => {
  it('turn toward wet ink while a shot is in flight', () => {
    const { g, w } = setup(3, 500, 450);
    Object.assign(w, { kind: 'hunter', vx: 0, vy: -150, speed: 150 });
    fireUp(g, 150); // ink laid to the hunter's left
    g.shot!.age = 1; // past the hunters' grace period
    const before = Math.atan2(w.vy, w.vx);
    run(g, 0.25);
    expect(w.hunting).toBeGreaterThan(0);
    // heading swung toward -x (angle moves from -90deg toward +-180deg)
    const after = Math.atan2(w.vy, w.vx);
    expect(Math.abs(after)).toBeGreaterThan(Math.abs(before));
  });
});

describe('drifting pegs', () => {
  it('move along their orbit and are swallowed by territory', () => {
    const { g } = setup(4);
    g.pegs = [
      {
        x: 150,
        y: 400,
        px: 150,
        py: 400,
        ox: 150,
        oy: 400,
        r: 12,
        orbitR: 40,
        orbitW: 1,
        phase: 0,
        flash: 0,
        wob: 0,
        wobV: 0,
        born: 0,
        absorbedAt: -1,
        popped: false,
        bumper: false,
      },
    ];
    const p = g.pegs[0]!;
    run(g, 0.5);
    expect(Math.hypot(p.x - 190, p.y - 400)).toBeGreaterThan(1);
    // cover the whole left side with territory
    for (let cy = BORDER; cy < GH - BORDER; cy++) for (let cx = BORDER; cx < 60; cx++) g.grid.state[cy * GW + cx] = SOLID;
    run(g, 0.1);
    expect(p.absorbedAt).toBeGreaterThanOrEqual(0);
  });
});

describe('late-level simulation', () => {
  it('random play at level 10 (every mechanic) keeps every invariant', () => {
    const g = new Game();
    g.setupLevel(10, false);
    g.phase = 'playing' as Game['phase'];
    let embedded = 0;
    let samples = 0;
    for (let step = 0; step < 120 * 90; step++) {
      if (g.phase === 'playing' && !g.shot && step % 60 === 0) {
        g.setBounces((Math.random() * 4) | 0);
        if (Math.random() < 0.2) g.hardCharges = 1;
        g.aimAt(Math.random() * WORLD_W, Math.random() * ARENA_H * 0.8);
        g.fire();
      }
      if (g.phase === 'gameover' && !g.wipe) {
        g.lives = 3;
        g.setupLevel(10, false);
        g.phase = 'playing' as Game['phase'];
      }
      g.step(STEP);
      g.events.length = 0;
      expect(g.grid.solidInterior).toBeGreaterThanOrEqual(0);
      for (const w of g.wisps as Wisp[]) {
        expect(Number.isFinite(w.x) && Number.isFinite(w.y)).toBe(true);
        if (g.t > w.born && w.popAt < 0 && !g.shot) {
          samples++;
          if (g.grid.stateAt(w.x, w.y) !== EMPTY) embedded++;
        }
      }
      for (const o of g.orbs) expect(Number.isFinite(o.x)).toBe(true);
    }
    expect(embedded / Math.max(1, samples)).toBeLessThan(0.002);
  });
});

describe('QA fixes', () => {
  it('hunters ignore a shot during its grace period', () => {
    const { g, w } = setup(6, 500, 450);
    Object.assign(w, { kind: 'hunter', vx: 0, vy: -150, speed: 150 });
    fireUp(g, 150);
    run(g, 0.25);
    expect(w.hunting).toBe(0);
  });

  it('levels 1-2 deal only colours the wisps wear', () => {
    for (const lvl of [1, 2]) {
      const g = new Game(new SaveStore(null), 100 + lvl);
      g.setupLevel(lvl, true);
      const worn = new Set(g.wisps.map((w) => w.color));
      for (let i = 0; i < 40; i++) {
        g.swapColors();
        for (const c of g.queue) expect(worn.has(c)).toBe(true);
        g.queue.push(g.dealInk());
      }
    }
  });

  it('wall bounces follow the level: plain early, bouncy from L4, a mix after', () => {
    for (const l of [1, 2, 3]) expect(levelSpec(l).wallBounces).toBe(0);
    expect(levelSpec(4).wallBounces).toBe(1);
    // new hostile ideas land on plain walls
    for (const l of [7, 8, 9, 10]) expect(levelSpec(l).wallBounces).toBe(0);
    // a third to a half of levels 1-40 are bouncy, and it never simply alternates
    const b = Array.from({ length: 40 }, (_, i) => levelSpec(i + 1).wallBounces);
    const share = b.reduce((a, v) => a + v, 0) / b.length;
    expect(share).toBeGreaterThanOrEqual(0.3);
    expect(share).toBeLessThanOrEqual(0.5);
    expect(b.some((v, i) => i > 0 && v === b[i - 1] && v === 0)).toBe(true);
    // the game takes its shot bounces from the level
    const g = new Game();
    g.setupLevel(4, true);
    expect(g.bounces).toBe(1);
    g.setupLevel(5, true);
    expect(g.bounces).toBe(0);
  });

  it('the aim guide stops at the wall on plain levels and rebounds on bouncy ones', () => {
    const g = new Game();
    g.setupLevel(1, true);
    g.phase = 'playing';
    g.aimAt(WORLD_W, ARENA_H - 300); // shallow shot into the right wall
    const pts: number[] = [];
    const marks: number[] = [];
    g.setBounces(0);
    g.predict(pts, marks);
    const endPlain = pts[pts.length - 2];
    g.setBounces(1);
    pts.length = marks.length = 0;
    g.predict(pts, marks);
    const endBouncy = pts[pts.length - 2];
    expect(endPlain).toBeGreaterThan(WORLD_W - 30); // ends at the right wall
    expect(endBouncy).toBeLessThan(WORLD_W - 60); // came back off it
  });

  it('each of levels 1-10 teaches exactly one idea; bouncy walls get L4 to themselves', () => {
    const g = new Game();
    for (let l = 1; l <= 10; l++) {
      g.events.length = 0;
      g.setupLevel(l, true);
      const intro = g.events.find((e) => e.type === 'intro') as { type: 'intro'; cards: { title: string }[] };
      expect(intro.cards.length).toBe(1);
      if (l === 4) expect(intro.cards[0]?.title).toBe('Bouncy walls');
      const start = g.events.find((e) => e.type === 'levelstart') as { bouncy: boolean };
      expect(start.bouncy).toBe(levelSpec(l).wallBounces > 0);
    }
  });

  it('shows a level card only the first time that level is reached', () => {
    const g = new Game(new SaveStore(null), 9);
    const introAt = (l: number) => {
      g.events.length = 0;
      g.setupLevel(l, true);
      return g.events.some((e) => e.type === 'intro');
    };
    expect(introAt(1)).toBe(true);
    expect(introAt(2)).toBe(true);
    expect(introAt(3)).toBe(true);
    // a second game: levels 1-3 were seen, level 4 is new
    g.startGame();
    expect(introAt(1)).toBe(false);
    expect(introAt(3)).toBe(false);
    expect(introAt(4)).toBe(true);
    // levelstart itself is still announced
    g.events.length = 0;
    g.setupLevel(2, true);
    expect(g.events.some((e) => e.type === 'levelstart')).toBe(true);
  });

  it('level 1 is cleared by popping, level 2 is harder than level 1', () => {
    expect(levelSpec(1).target).toBeGreaterThan(0.9);
    expect(levelSpec(2).wisps).toBeGreaterThan(levelSpec(1).wisps);
    expect(levelSpec(8).wisps).toBe(levelSpec(7).wisps); // spinners arrive with a hunter: no extra wisp
  });
});

describe('audit fixes and new mechanics', () => {
  it('invisible pegs do not collide with shots or wisps before p.born', () => {
    const { g, w } = setup(2, 300, 620);
    g.pegs = [
      {
        x: 300,
        y: 500,
        px: 300,
        py: 500,
        ox: 300,
        oy: 500,
        r: 20,
        orbitR: 0,
        orbitW: 0,
        phase: 0,
        flash: 0,
        wob: 0,
        wobV: 0,
        born: g.t + 5, // unborn
        absorbedAt: -1,
        popped: false,
        bumper: true,
      },
    ];
    // Move wisp straight through the unborn bumper: no kick or deflection
    Object.assign(w, { x: 300, y: 540, px: 300, py: 540, vx: 0, vy: -120, speed: 120 });
    run(g, 0.5);
    expect(w.kick).toBe(0);
    expect(w.y).toBeLessThan(490);

    // Move wisp out of the way and fire straight through the unborn peg
    Object.assign(w, { x: 520, y: 450, px: 520, py: 450, vx: 0, vy: 0, speed: 0.001 });
    g.events.length = 0;
    fireUp(g, 300);
    run(g, 1.5);
    expect(g.events.some((e) => e.type === 'peg' || e.type === 'bumper')).toBe(false);
    expect(g.grid.fraction()).toBeGreaterThan(0.45);
  });

  it('levelClear saves level + 1 in save.data.run and includes unclaimed orb bonus in clearBonus and banked score', () => {
    const clearWithOrbs = (orbCount: number) => {
      const save = new SaveStore(null);
      const g = new Game(save, 77);
      g.setupLevel(2, true);
      g.phase = 'playing';
      g.pegs = [];
      g.spinners = [];
      g.wells = [];
      g.lives = 3;
      g.hardCharges = 2; // firing consumes 1, leaving 1 charge saved for the next level
      g.spec.target = 0.45;
      // Keep the right half open with a non-matching wisp so orbs there stay unclaimed (claimAt < 0) at clear time
      g.wisps.length = 1;
      const w = g.wisps[0]!;
      Object.assign(w, { x: 480, y: 450, px: 480, py: 450, vx: 0, vy: 0, speed: 0.001, born: 0, kind: 'normal', color: 0 });
      g.orbs = Array.from({ length: orbCount }, (_, idx) => ({
        x: 500,
        y: 200 + idx * 100,
        px: 500,
        py: 200 + idx * 100,
        vx: 0,
        vy: 0,
        kind: idx % 2 === 0 ? ('freeze' as const) : ('harden' as const),
        born: 0,
        seed: idx + 1,
        claimAt: -1,
      }));
      g.placeLauncher(300, ARENA_H);
      g.events.length = 0;
      fireUp(g, 300);
      run(g, 2);
      return { g, save };
    };

    const { g: g0 } = clearWithOrbs(0);
    const { g, save } = clearWithOrbs(2);

    expect(['clearing', 'cleared']).toContain(g.phase);
    const clearEv = g.events.find((e) => e.type === 'levelclear') as { type: 'levelclear'; bonus: number };
    expect(clearEv).toBeDefined();
    expect(clearEv.bonus).toBe(g.clearBonus);
    // Exact +200 difference from the 2 unclaimed orbs, included in clearBonus AND banked score
    expect(g.clearBonus - g0.clearBonus).toBe(200);
    expect(save.data.records.best).toBe(g.score);
    // Run save is already advanced to level + 1 with lives + 1 (capped at MAX_LIVES)
    expect(save.data.run).toMatchObject({
      level: 3,
      score: g.score,
      lives: Math.min(4, MAX_LIVES),
      hardCharges: 1,
    });
  });

  it('predict emits marks for spinner and well-core deflections and reports open flags', () => {
    const { g } = setup(8, 550, 100);
    g.spinners = [{ x: 300, y: 500, len: 50, angle: Math.PI / 4, pa: Math.PI / 4, w: 0, flash: 0, born: 0, absorbedAt: -1, popped: false }];
    g.setBounces(0);
    g.aimAt(300, 0);
    const pts: number[] = [];
    const marks: number[] = [];
    const open: number[] = [];
    g.predict(pts, marks, open);
    expect(open.length).toBe(pts.length / 3);
    expect(open.every((v) => v === 0 || v === 1)).toBe(true);
    expect(open.some((v) => v === 1)).toBe(true);
    // Spinner deflection emits kind 0 mark and ending emits kind 2 mark
    const kinds = marks.filter((_, i) => i % 3 === 2);
    expect(kinds).toContain(0);
    expect(kinds[kinds.length - 1]).toBe(2);

    // Well core direct hit also emits kind 0 mark
    g.spinners = [];
    g.wells = [{ x: 300, y: 500, flash: 0, seed: 0, born: 0, absorbedAt: -1, popped: false }];
    g.predict(pts, marks, open);
    const wellKinds = marks.filter((_, i) => i % 3 === 2);
    expect(wellKinds).toContain(0);
    expect(wellKinds[wellKinds.length - 1]).toBe(2);
  });

  it('startDaily is deterministic for the same date key, records daily completion, and formats dailyShareText', () => {
    const saveA = new SaveStore(null);
    const saveB = new SaveStore(null);
    // Put an existing normal run in saveA to ensure Daily Ink does not erase it
    saveA.setRun({ level: 4, score: 9000, lives: 3, hardCharges: 1 });

    const a = new Game(saveA);
    const b = new Game(saveB);
    a.startDaily('2026-12-03');
    b.startDaily('2026-12-03');
    run(a, 2);
    run(b, 2);

    expect(a.daily).toBe(true);
    expect(a.dailyDate).toBe('2026-12-03');
    expect(a.seed).toBe(b.seed);
    expect(a.levelColors).toEqual(b.levelColors);
    expect(a.queue).toEqual(b.queue);
    expect(a.wisps.map((w) => [w.x, w.y, w.color])).toEqual(b.wisps.map((w) => [w.x, w.y, w.color]));
    // Normal run untouched
    expect(saveA.data.run).toMatchObject({ level: 4, score: 9000 });

    // Complete level DAILY_LEVELS in daily mode
    a.level = DAILY_LEVELS;
    a.wisps.length = 1;
    Object.assign(a.wisps[0]!, { x: 60, y: 450, px: 60, py: 450, vx: 0, vy: 0, speed: 0.001, born: 0, color: 2 });
    a.pegs = [];
    a.spinners = [];
    a.wells = [];
    a.queue[0] = 2;
    a.placeLauncher(120, ARENA_H);
    fireUp(a, 120);
    run(a, 4);

    expect(a.phase).toBe('cleared');
    expect(a.dailyDone).toBe(true);
    expect(a.dailyCleared).toBe(DAILY_LEVELS);
    expect(saveA.data.records.daily).toEqual({
      date: '2026-12-03',
      score: a.score,
      cleared: DAILY_LEVELS,
      lives: a.lives,
    });
    const share = a.dailyShareText();
    expect(share).toContain('Inkbound Daily 2026-12-03');
    expect(share).toContain(`${DAILY_LEVELS}/${DAILY_LEVELS}`);
    expect(share).toContain(`💧×${a.lives}`);
  });

  it('dealInk avoids duplicate adjacent colours whenever a distinct choice exists', () => {
    for (const lvl of [2, 3, 6, 10]) {
      const g = new Game(new SaveStore(null), 500 + lvl);
      g.setupLevel(lvl, false);
      expect(g.levelColors.length).toBeGreaterThan(1);
      for (let i = 0; i < 60; i++) {
        const next = g.dealInk();
        expect(next).not.toBe(g.queue[g.queue.length - 1]);
        g.queue.push(next);
      }
    }
  });

  it('trick-shot deflection bonus increases capture score and emits trick event', () => {
    // Plain straight shot capturing the left half
    const { g: plain } = setup(4, 480, 450);
    plain.setBounces(0);
    plain.aimAt(300, 0);
    plain.fire();
    run(plain, 2);
    const plainScore = plain.score;

    // Identical left-half split after a bouncy-wall deflection
    const { g: trick } = setup(4, 480, 450);
    trick.pegs = [
      {
        x: 270,
        y: 800,
        px: 270,
        py: 800,
        ox: 270,
        oy: 800,
        r: 14,
        orbitR: 0,
        orbitW: 0,
        phase: 0,
        flash: 0,
        wob: 0,
        wobV: 0,
        born: 0,
        absorbedAt: -1,
        popped: false,
        bumper: false,
      },
    ];
    trick.placeLauncher(200, ARENA_H);
    trick.setBounces(1);
    trick.aimAt(10, 620); // bounces off left wall and cuts across
    trick.events.length = 0;
    trick.fire();
    run(trick, 3);
    const capEv = trick.events.find((e) => e.type === 'capture') as { type: 'capture'; cells: number; trick?: boolean } | undefined;
    expect(capEv).toBeDefined();
    expect(capEv!.trick).toBe(true);
    expect(trick.events.some((e) => e.type === 'trick')).toBe(true);
    // Direct ratio comparison: trick capture earns ~1.25x per cell compared to plain capture
    const plainPerCell = plainScore / plain.stats.captured;
    const trickPerCell = trick.score / trick.stats.captured;
    expect(trickPerCell).toBeGreaterThan(plainPerCell * 1.15);
  });

  it('generates post-L10 archetypes cleanly without under-spawning on crowded levels', () => {
    const g = new Game(new SaveStore(null), 9001);
    // L11 is 'island': stamps a solid center island
    g.setupLevel(11, false, 9001);
    expect(g.spec.archetype).toBe('island');
    expect(g.grid.stateAt(WORLD_W * 0.5, ARENA_H * 0.42)).toBe(SOLID);
    expect(g.wisps.length).toBe(g.spec.wisps);
    expect(g.wisps.every((w) => g.grid.stateAt(w.x, w.y) === EMPTY)).toBe(true);

    // L15 is 'twins': stamps two symmetric anchor islands
    g.setupLevel(15, false, 9002);
    expect(g.spec.archetype).toBe('twins');
    expect(g.grid.stateAt(WORLD_W * 0.3, ARENA_H * 0.42)).toBe(SOLID);
    expect(g.grid.stateAt(WORLD_W * 0.7, ARENA_H * 0.42)).toBe(SOLID);
    expect(g.wisps.length).toBe(g.spec.wisps);
  });

  it('awards multi-pop bonus and tracks popStreak across consecutive popping shots', () => {
    const { g, w: a } = setup(3, 60, 350);
    const b = { ...a, x: 60, y: 550, px: 60, py: 550, seed: 1, color: 2 };
    const c = { ...a, x: 450, y: 450, px: 450, py: 450, seed: 2, color: 4 };
    a.color = 2;
    g.wisps.push(b, c);
    g.queue[0] = 2;
    g.placeLauncher(120, ARENA_H);
    g.events.length = 0;
    fireUp(g, 120);
    run(g, 2);

    expect(g.popStreak).toBe(1);
    expect(g.events.some((e) => e.type === 'popup' && e.text.startsWith('Double Pop!'))).toBe(true);
    const cap = g.events.find((e) => e.type === 'capture') as { type: 'capture'; pops: number; combo?: number } | undefined;
    expect(cap?.pops).toBe(2);
    expect(cap?.combo).toBe(1);
  });

  it('records partial Daily Ink progress on gameover without clearing normal run', () => {
    const save = new SaveStore(null);
    save.setRun({ level: 3, score: 5000, lives: 3, hardCharges: 0 });
    const g = new Game(save);
    g.startDaily('2026-12-04');
    run(g, 2);
    g.dailyCleared = 2;
    g.score = 12345;
    g.lives = 0;
    g.phase = 'dying';
    g.phaseTime = 0;
    run(g, 2);

    expect(g.phase).toBe('gameover');
    expect(save.data.records.daily).toEqual({ date: '2026-12-04', score: 12345, cleared: 2, lives: 0 });
    expect(save.data.run).toMatchObject({ level: 3, score: 5000 });
  });
});
