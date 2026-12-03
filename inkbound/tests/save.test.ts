import { describe, expect, it } from 'vitest';
import { MAX_HARD_CHARGES, MAX_LIVES, STEP } from '../src/config';
import { Game } from '../src/game';
import { type KeyValueStore, LEGACY_KEYS, SAVE_KEY, SaveStore, browserStorage, defaults, sanitize } from '../src/save';

/** A Map-backed stand-in for localStorage. */
function memory(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  const s: KeyValueStore & { map: Map<string, string> } = {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k)! : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
  return s;
}

/** Storage that throws on every call, like a blocked or sandboxed page. */
const throwing: KeyValueStore = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
  removeItem: () => {
    throw new Error('SecurityError');
  },
};

describe('SaveStore', () => {
  it('round-trips a run, records and settings', () => {
    const mem = memory();
    const a = new SaveStore(mem);
    a.setRun({ level: 5, score: 12340, lives: 4, hardCharges: 2 });
    a.recordScore(20000);
    a.setTheme('light');
    a.setMuted(true);
    a.setColorblind(true);
    const b = new SaveStore(mem);
    expect(b.data.run).toEqual({ level: 5, score: 12340, lives: 4, hardCharges: 2 });
    expect(b.data.records).toEqual({ best: 20000, bestLevel: 5 });
    expect(b.data.settings).toEqual({ theme: 'light', muted: true, colorblind: true });
    expect(JSON.parse(mem.map.get(SAVE_KEY)!).v).toBe(1);
  });

  it('only keeps a higher score as the best', () => {
    const s = new SaveStore(memory());
    expect(s.recordScore(500)).toBe(true);
    expect(s.recordScore(300)).toBe(false);
    expect(s.data.records.best).toBe(500);
  });

  it('migrates the old separate keys, then removes them', () => {
    const mem = memory({ [LEGACY_KEYS.best]: '7435', [LEGACY_KEYS.muted]: '1', [LEGACY_KEYS.theme]: 'dark' });
    const s = new SaveStore(mem);
    expect(s.data.records.best).toBe(7435);
    expect(s.data.settings).toEqual({ theme: 'dark', muted: true, colorblind: false });
    for (const k of Object.values(LEGACY_KEYS)) expect(mem.map.has(k)).toBe(false);
    expect(new SaveStore(mem).data.records.best).toBe(7435);
  });

  it('falls back to defaults on corrupt JSON', () => {
    const s = new SaveStore(memory({ [SAVE_KEY]: '{not json' }));
    expect(s.data).toEqual(defaults());
  });

  it('keeps the valid fields and drops invalid ones', () => {
    const d = sanitize({
      run: { level: 0, score: 'lots', lives: MAX_LIVES + 3, hardCharges: -1 },
      records: { best: 900, bestLevel: 3.5, daily: { date: '2026-02-31', score: 500, cleared: 2, lives: 3 } },
      settings: { theme: 'purple', muted: 'yes', colorblind: 1 },
    });
    expect(d.run).toBeNull();
    expect(d.records).toEqual({ best: 900, bestLevel: 0 });
    expect(d.settings).toEqual({ theme: null, muted: false, colorblind: false });
  });

  it('preserves v1 saves that predate colorblind and daily fields', () => {
    const legacyV1 = JSON.stringify({
      v: 1,
      run: { level: 3, score: 5000, lives: MAX_LIVES, hardCharges: MAX_HARD_CHARGES },
      records: { best: 8000, bestLevel: 4 },
      settings: { theme: 'dark', muted: false },
    });
    const s = new SaveStore(memory({ [SAVE_KEY]: legacyV1 }));
    expect(s.data.run).toEqual({ level: 3, score: 5000, lives: MAX_LIVES, hardCharges: MAX_HARD_CHARGES });
    expect(s.data.records).toEqual({ best: 8000, bestLevel: 4 });
    expect(s.data.settings).toEqual({ theme: 'dark', muted: false, colorblind: false });
  });

  it('round-trips and sanitizes colorblind setting', () => {
    const mem = memory();
    const s = new SaveStore(mem);
    expect(s.data.settings.colorblind).toBe(false);
    s.setColorblind(true);
    expect(new SaveStore(mem).data.settings.colorblind).toBe(true);
    s.setColorblind(false);
    expect(new SaveStore(mem).data.settings.colorblind).toBe(false);
    expect(sanitize({ settings: { colorblind: 'true' } }).settings.colorblind).toBe(false);
    expect(sanitize({ settings: { colorblind: true } }).settings.colorblind).toBe(true);
  });

  it('round-trips, sanitizes, and enforces overwrite rules for daily records', () => {
    const mem = memory();
    const s = new SaveStore(mem);

    // First daily record is saved and persists
    expect(s.recordDaily({ date: '2026-12-03', score: 12000, cleared: 3, lives: 2 })).toBe(true);
    expect(new SaveStore(mem).data.records.daily).toEqual({ date: '2026-12-03', score: 12000, cleared: 3, lives: 2 });

    // Lower or equal score on the same date does not overwrite
    expect(s.recordDaily({ date: '2026-12-03', score: 12000, cleared: 4, lives: 3 })).toBe(false);
    expect(s.recordDaily({ date: '2026-12-03', score: 9000, cleared: 5, lives: 4 })).toBe(false);
    expect(s.data.records.daily?.score).toBe(12000);

    // Higher score on the same date overwrites
    expect(s.recordDaily({ date: '2026-12-03', score: 18500, cleared: 5, lives: 4 })).toBe(true);
    expect(new SaveStore(mem).data.records.daily).toEqual({ date: '2026-12-03', score: 18500, cleared: 5, lives: 4 });

    // Older date never overwrites a newer date
    expect(s.recordDaily({ date: '2026-12-02', score: 99999, cleared: 5, lives: 6 })).toBe(false);
    expect(s.data.records.daily?.date).toBe('2026-12-03');

    // Newer date replaces older date even with a lower score
    expect(s.recordDaily({ date: '2026-12-04', score: 4000, cleared: 1, lives: 0 })).toBe(true);
    expect(new SaveStore(mem).data.records.daily).toEqual({ date: '2026-12-04', score: 4000, cleared: 1, lives: 0 });

    // Sanitization drops invalid daily records and keeps valid ones
    expect(sanitize({ records: { daily: { date: '2026-12-04', score: 4000, cleared: 5, lives: 6 } } }).records.daily).toEqual({
      date: '2026-12-04',
      score: 4000,
      cleared: 5,
      lives: 6,
    });
    expect(sanitize({ records: { daily: { date: '12/04/2026', score: 100, cleared: 1, lives: 1 } } }).records.daily).toBeUndefined();
    expect(sanitize({ records: { daily: { date: '2026-12-04', score: -1, cleared: 1, lives: 1 } } }).records.daily).toBeUndefined();
    expect(sanitize({ records: { daily: { date: '2026-12-04', score: 100, cleared: 1.5, lives: 1 } } }).records.daily).toBeUndefined();
    expect(
      sanitize({ records: { daily: { date: '2026-12-04', score: 100, cleared: 1, lives: MAX_LIVES + 1 } } }).records.daily,
    ).toBeUndefined();
  });

  it('browserStorage returns null cleanly in Node without DOM', () => {
    expect(typeof window).toBe('undefined');
    expect(browserStorage()).toBeNull();
  });

  it('works in memory when storage throws or is missing', () => {
    for (const storage of [throwing, null]) {
      const s = new SaveStore(storage);
      expect(s.data).toEqual(defaults());
      s.setRun({ level: 2, score: 10, lives: 3, hardCharges: 0 });
      expect(s.write()).toBe(false);
      expect(s.data.run?.level).toBe(2);
      expect(() => s.reset()).not.toThrow();
    }
  });

  it('reset erases the run, records and settings', () => {
    const mem = memory({ [LEGACY_KEYS.best]: '5' });
    const s = new SaveStore(mem);
    s.setRun({ level: 4, score: 999, lives: 2, hardCharges: 1 });
    s.setTheme('light');
    s.reset();
    expect(s.data).toEqual(defaults());
    expect(mem.map.size).toBe(0);
    expect(new SaveStore(mem).data).toEqual(defaults());
  });
});

/** Advance the game by `s` seconds of fixed steps (enough to finish a level transition). */
function run(g: Game, s: number) {
  for (let i = 0; i < s / STEP; i++) g.step(STEP);
}

describe('runs saved at level boundaries', () => {
  it('saves at each level start, continues from it, and clears on a new game', () => {
    const save = new SaveStore(memory());
    const g = new Game(save);
    g.score = 4200;
    g.lives = 5;
    g.hardCharges = 2;
    g.setupLevel(3, true);
    expect(save.data.run).toMatchObject({ level: 3, score: 4200, lives: 5, hardCharges: 2 });
    expect(save.data.records.bestLevel).toBe(3);

    // a fresh game (as after a reload) resumes that level fresh, with the saved values
    const g2 = new Game(new SaveStore(memory({ [SAVE_KEY]: JSON.stringify(save.data) })));
    g2.score = 0;
    expect(g2.continueRun()).toBe(true);
    run(g2, 2.5); // let the level transition run
    expect(g2.level).toBe(3);
    expect(g2.score).toBe(4200);
    expect(g2.lives).toBe(5);
    expect(g2.hardCharges).toBe(2);

    // New game drops the saved run and starts clean
    g2.startGame();
    expect(g2.save.data.run).toBeNull();
    run(g2, 2.5);
    expect(g2.hardCharges).toBe(0);
    expect(g2.save.data.run?.level).toBe(1);
  });

  it('banks the score as the run goes, so an abandoned run still counts', () => {
    const mem = memory();
    const save = new SaveStore(mem);
    save.recordScore(19876);
    const g = new Game(save);
    g.startGame();
    run(g, 2.5);
    g.score = 65108;
    g.setupLevel(2, true); // level 2 starts: the run is saved...
    expect(save.data.records.best).toBe(65108); // ...and its score banked

    // reload, then New game: the abandoned run's score stays the best
    const g2 = new Game(new SaveStore(mem));
    expect(g2.best).toBe(65108);
    g2.startGame();
    expect(g2.best).toBe(65108);
    expect(g2.save.data.records).toMatchObject({ best: 65108, bestLevel: 2 });
  });

  it('says "New best!" only when the run beats the best from before it began, even after a reload', () => {
    const mem = memory();
    const save = new SaveStore(mem);
    save.recordScore(10000);
    const g = new Game(save);
    g.startGame();
    run(g, 2.5);
    g.score = 12000;
    g.setupLevel(2, true); // banks 12,000 as best
    // reload and continue: the comparison is still against 10,000
    const g2 = new Game(new SaveStore(mem));
    g2.continueRun();
    run(g2, 2.5);
    g2.lives = 1;
    g2.score = 12000;
    // die
    (g2 as unknown as { phase: string }).phase = 'dying';
    run(g2, 2);
    expect(g2.phase).toBe('gameover');
    expect(g2.newBest).toBe(true);
    expect(g2.save.data.run).toBeNull();

    // a later run that doesn't reach 12,000 is not a new best
    const g3 = new Game(new SaveStore(mem));
    g3.startGame();
    run(g3, 2.5);
    g3.score = 11000;
    (g3 as unknown as { phase: string }).phase = 'dying';
    run(g3, 2);
    expect(g3.newBest).toBe(false);
    expect(g3.best).toBe(12000);
  });
});
