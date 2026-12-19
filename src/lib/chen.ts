import { rankValue, type Rank } from './cards';

/**
 * Bill Chen's preflop hand strength formula, used only as a lightweight
 * playability heuristic by the battle AI. It is not part of the GTO charts.
 */
export function chenScore(handClass: string): number {
  const highRank = handClass[0] as Rank;
  const lowRank = handClass[1] as Rank;
  const high = rankValue(highRank);
  const low = rankValue(lowRank);

  let points: number;
  if (high === 14) points = 10;
  else if (high === 13) points = 8;
  else if (high === 12) points = 7;
  else if (high === 11) points = 6;
  else if (high === 10) points = 5;
  else points = high / 2;

  const pair = high === low;
  if (pair) points = Math.max(5, points * 2);
  if (handClass.endsWith('s')) points += 2;

  const gap = high - low - 1;
  if (gap === 1) points -= 1;
  else if (gap === 2) points -= 2;
  else if (gap === 3) points -= 3;
  else if (gap >= 4) points -= 4;

  if (!pair && gap <= 1 && high < 12 && low < 12) points += 1;

  return Math.ceil(points);
}
