import { ALL_POPPED_BONUS, POP_POINTS, SCORE_MULT } from './config';
import type { Region } from './grid';

export interface CaptureScore {
  regionPoints: number[];
  regionTotal: number;
  popEach: number;
  popTotal: number;
  multiPopBonus: number;
  multiPopLabel: string;
  streakBonus: number;
  trick: boolean;
  total: number;
}

export function multiPopLabel(pops: number): string {
  if (pops < 2) return '';
  if (pops === 2) return 'Double Pop!';
  if (pops === 3) return 'Triple Pop!';
  return `${pops}x Pop!`;
}

/**
 * Compute points for a sealed territory capture, including multi-region,
 * bank/deflection trick-shot, multi-pop, and consecutive pop-streak bonuses.
 */
export function scoreCapture(regions: readonly Region[], deflections: number, pops: number, popStreak: number): CaptureScore {
  const multiMult = 1 + 0.25 * Math.max(0, regions.length - 1);
  const trick = deflections > 0;
  const trickMult = trick ? 1.25 : 1;
  const mult = SCORE_MULT * multiMult * trickMult;

  const regionPoints = regions.map((r) => Math.max(5, Math.round((r.cells * mult) / 5) * 5));
  let regionTotal = 0;
  for (const pts of regionPoints) regionTotal += pts;

  const popEach = Math.round(POP_POINTS * SCORE_MULT);
  const multiPopBonus = pops >= 2 ? Math.round(POP_POINTS * SCORE_MULT * 0.5 * (pops - 1)) : 0;
  const streakBonus = pops > 0 && popStreak >= 2 ? Math.round(POP_POINTS * SCORE_MULT * 0.25 * Math.min(popStreak - 1, 4)) : 0;
  const popTotal = pops * popEach + multiPopBonus + streakBonus;

  return {
    regionPoints,
    regionTotal,
    popEach,
    popTotal,
    multiPopBonus,
    multiPopLabel: multiPopLabel(pops),
    streakBonus,
    trick,
    total: regionTotal + popTotal,
  };
}

export interface LevelClearParams {
  level: number;
  lives: number;
  shots: number;
  filledCells: number;
  allPopped: boolean;
  breaks: number;
  unclaimedOrbs: number;
}

export interface LevelClearBreakdown {
  lifeBonus: number;
  levelBonus: number;
  shotBonus: number;
  filledBonus: number;
  popBonus: number;
  cleanSheetBonus: number;
  orbBonus: number;
  total: number;
}

/** Compute the level-clear bonus breakdown, including clean-sheet and unclaimed orbs. */
export function scoreLevelClear(params: LevelClearParams): LevelClearBreakdown {
  const lifeBonus = params.lives * 500;
  const levelBonus = params.level * 1000;
  const shotBonus = Math.max(0, 12 - params.shots) * 200;
  const filledBonus = Math.round(params.filledCells / 2);
  const popBonus = params.allPopped ? ALL_POPPED_BONUS : 0;
  const cleanSheetBonus = params.level >= 2 && params.breaks === 0 ? 500 : 0;
  const orbBonus = params.unclaimedOrbs * 100;
  const total = lifeBonus + levelBonus + shotBonus + filledBonus + popBonus + cleanSheetBonus + orbBonus;

  return {
    lifeBonus,
    levelBonus,
    shotBonus,
    filledBonus,
    popBonus,
    cleanSheetBonus,
    orbBonus,
    total,
  };
}
