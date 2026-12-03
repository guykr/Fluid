import { DAILY_LEVELS, MAX_HARD_CHARGES, MAX_LIVES } from './config';

/**
 * Everything Inkbound remembers, under one versioned localStorage key:
 * the run in progress (saved at each level start), records, and settings.
 *
 * Storage can be missing or throw (private mode, a sandboxed iframe), and the
 * stored JSON can be stale or corrupt, so every read and write is guarded and
 * every field is validated; anything unusable falls back to defaults and the
 * game carries on with an in-memory copy.
 */

export const SAVE_KEY = 'inkbound.save.v1';
/** Keys from before the save module; read once for migration, then removed. */
export const LEGACY_KEYS = { best: 'inkbound.best', muted: 'inkbound.muted', theme: 'inkbound.theme' } as const;

export type SavedTheme = 'light' | 'dark';

/** A run, as it stood when its current level started. */
export interface RunSave {
  level: number;
  score: number;
  lives: number;
  hardCharges: number;
  /** The best score when this run began (so "New best!" survives a reload). */
  bestBefore?: number;
}

export interface DailyRecord {
  date: string;
  score: number;
  cleared: number;
  lives: number;
}

export interface Records {
  best: number; // best score
  bestLevel: number; // furthest level reached
  daily?: DailyRecord;
}

export interface Settings {
  theme: SavedTheme | null; // null = follow the system
  muted: boolean;
  colorblind: boolean;
}

export interface SaveData {
  v: 1;
  run: RunSave | null;
  records: Records;
  settings: Settings;
}

/** The subset of the Storage API this module uses (so tests can pass a fake). */
export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function defaults(): SaveData {
  return { v: 1, run: null, records: { best: 0, bestLevel: 0 }, settings: { theme: null, muted: false, colorblind: false } };
}

/** localStorage, or null when the browser refuses access to it. */
export function browserStorage(): KeyValueStore | null {
  if (typeof window === 'undefined') return null;
  try {
    const s = window.localStorage;
    if (!s) return null;
    const probe = '__inkbound_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateKey(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_KEY_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function validRun(r: unknown): RunSave | null {
  if (!r || typeof r !== 'object') return null;
  const o = r as Record<string, unknown>;
  if (!isInt(o.level, 1, 999) || !isInt(o.score, 0, 1e12) || !isInt(o.lives, 1, MAX_LIVES) || !isInt(o.hardCharges, 0, MAX_HARD_CHARGES))
    return null;
  const run: RunSave = { level: o.level, score: o.score, lives: o.lives, hardCharges: o.hardCharges };
  if (isInt(o.bestBefore, 0, 1e12)) run.bestBefore = o.bestBefore;
  return run;
}

function validDaily(r: unknown): DailyRecord | undefined {
  if (!r || typeof r !== 'object') return undefined;
  const o = r as Record<string, unknown>;
  if (!isValidDateKey(o.date) || !isInt(o.score, 0, 1e12) || !isInt(o.cleared, 0, DAILY_LEVELS) || !isInt(o.lives, 0, MAX_LIVES))
    return undefined;
  return { date: o.date, score: o.score, cleared: o.cleared, lives: o.lives };
}

/** Coerce parsed JSON into SaveData, keeping every field that's valid. */
export function sanitize(raw: unknown): SaveData {
  const d = defaults();
  if (!raw || typeof raw !== 'object') return d;
  const o = raw as Record<string, unknown>;
  d.run = validRun(o.run);
  const rec = (o.records ?? {}) as Record<string, unknown>;
  if (isInt(rec.best, 0, 1e12)) d.records.best = rec.best;
  if (isInt(rec.bestLevel, 0, 999)) d.records.bestLevel = rec.bestLevel;
  const daily = validDaily(rec.daily);
  if (daily) d.records.daily = daily;
  const set = (o.settings ?? {}) as Record<string, unknown>;
  if (set.theme === 'light' || set.theme === 'dark') d.settings.theme = set.theme;
  if (typeof set.muted === 'boolean') d.settings.muted = set.muted;
  if (typeof set.colorblind === 'boolean') d.settings.colorblind = set.colorblind;
  // a run's progress is always on record (older saves may predate banking)
  if (d.run) {
    d.records.bestLevel = Math.max(d.records.bestLevel, d.run.level);
    d.records.best = Math.max(d.records.best, d.run.score);
  }
  return d;
}

export class SaveStore {
  data: SaveData;

  constructor(private storage: KeyValueStore | null = browserStorage()) {
    this.data = this.load();
  }

  private get(key: string): string | null {
    try {
      return this.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private load(): SaveData {
    const text = this.get(SAVE_KEY);
    if (text !== null) {
      try {
        return sanitize(JSON.parse(text));
      } catch {
        return defaults(); // corrupt JSON
      }
    }
    return this.migrate();
  }

  /** Pull values from the pre-v1 keys (best score, mute, theme), then drop them. */
  private migrate(): SaveData {
    const d = defaults();
    const best = Number(this.get(LEGACY_KEYS.best));
    if (Number.isFinite(best) && best > 0) d.records.best = Math.floor(best);
    if (this.get(LEGACY_KEYS.muted) === '1') d.settings.muted = true;
    const theme = this.get(LEGACY_KEYS.theme);
    if (theme === 'light' || theme === 'dark') d.settings.theme = theme;
    const hadLegacy = Object.values(LEGACY_KEYS).some((k) => this.get(k) !== null);
    if (hadLegacy) {
      this.data = d;
      this.write();
      this.removeLegacy();
    }
    return d;
  }

  private removeLegacy() {
    for (const k of Object.values(LEGACY_KEYS)) {
      try {
        this.storage?.removeItem(k);
      } catch {
        /* storage unavailable */
      }
    }
  }

  /** Persist the in-memory copy. Returns false when storage refused it. */
  write(): boolean {
    try {
      this.storage?.setItem(SAVE_KEY, JSON.stringify(this.data));
      return !!this.storage;
    } catch {
      return false;
    }
  }

  /**
   * Save (or clear) the run. Saving also banks its score and level into the
   * records, so a run that is abandoned (New game, or never resumed) still counts.
   */
  setRun(run: RunSave | null) {
    this.data.run = run ? { ...run } : null;
    if (run) {
      this.data.records.bestLevel = Math.max(this.data.records.bestLevel, run.level);
      this.data.records.best = Math.max(this.data.records.best, Math.floor(run.score));
    }
    this.write();
  }

  /** Record a finished run's score. Returns true when it is a new best. */
  recordScore(score: number): boolean {
    if (score <= this.data.records.best) return false;
    this.data.records.best = Math.floor(score);
    this.write();
    return true;
  }

  /** Record a Daily Ink result: keeps the highest score for the same date, or replaces an older date. */
  recordDaily(rec: DailyRecord): boolean {
    const next = validDaily({
      date: rec.date,
      score: Math.floor(rec.score),
      cleared: Math.floor(rec.cleared),
      lives: Math.floor(rec.lives),
    });
    if (!next) return false;
    const cur = this.data.records.daily;
    if (cur) {
      if (next.date < cur.date) return false;
      if (next.date === cur.date && next.score <= cur.score) return false;
    }
    this.data.records.daily = next;
    this.write();
    return true;
  }

  setTheme(theme: SavedTheme | null) {
    this.data.settings.theme = theme;
    this.write();
  }

  setMuted(muted: boolean) {
    this.data.settings.muted = muted;
    this.write();
  }

  setColorblind(on: boolean) {
    this.data.settings.colorblind = on;
    this.write();
  }

  /** Erase everything: no run, no records, default settings. */
  reset() {
    this.data = defaults();
    try {
      this.storage?.removeItem(SAVE_KEY);
    } catch {
      /* storage unavailable */
    }
    this.removeLegacy();
  }
}
