import pushFoldJson from '../data/push-fold-ranges.json';
import huJson from '../data/pushfold-hu-nash.json';
import rfiJson from '../data/rfi-6max-100bb.json';
import { ALL_HAND_CLASSES, combosForClass } from './cards';

export type TableSize = '6max' | '9max';

export interface PushFoldSpot {
  table: TableSize;
  seat: string;
  playersBehind: number;
  stackBB: number;
  pushFreq: number[];
}

export interface PushFoldData {
  name: string;
  description: string;
  license: string;
  attribution: string;
  documentation: string;
  version: string;
  generatedAt: string;
  lastVerified: string;
  model: {
    type: string;
    stackConvention: string;
    deadMoneyBB: number;
    antes: number;
    nashIterations: number;
    equitySamplesPerMatchup: number;
    seed: number;
  };
  verdicts: {
    shoveMinPct: number;
    foldMaxPct: number;
    otherwise: string;
  };
  hands: string[];
  spots: PushFoldSpot[];
}

export interface RfiRange {
  slug: string;
  position: string;
  title: string;
  format: string;
  percent: number;
  raise: string;
  hands: Record<string, string>;
}

export interface HuStack {
  stack: number;
  sbPushPct: number;
  bbCallPct: number;
  sbPush: Record<string, number>;
  bbCall: Record<string, number>;
}

export interface HuData {
  format: string;
  method: string;
  values: string;
  stacks: HuStack[];
}

export const PUSH_FOLD = pushFoldJson as unknown as PushFoldData;
export const RFI_RANGES = rfiJson as unknown as RfiRange[];
export const HU_DATA = huJson as unknown as HuData;

export const PUSH_HANDS: readonly string[] = PUSH_FOLD.hands;
export const PUSH_SEATS: Record<TableSize, string[]> = {
  '6max': [...new Set(PUSH_FOLD.spots.filter((spot) => spot.table === '6max').map((spot) => spot.seat))],
  '9max': [...new Set(PUSH_FOLD.spots.filter((spot) => spot.table === '9max').map((spot) => spot.seat))],
};
export const PUSH_STACKS: readonly number[] = [...new Set(PUSH_FOLD.spots.map((spot) => spot.stackBB))].sort(
  (a, b) => a - b,
);

export const RFI_BY_POSITION: ReadonlyMap<string, RfiRange> = new Map(
  RFI_RANGES.map((range) => [range.position, range]),
);

const HAND_INDEX: ReadonlyMap<string, number> = new Map(PUSH_HANDS.map((hand, index) => [hand, index]));

export function clampStack(stackBB: number): number {
  return Math.min(25, Math.max(1, Math.round(stackBB)));
}

export function getPushSpot(table: TableSize, seat: string, stackBB: number): PushFoldSpot | undefined {
  const stack = clampStack(stackBB);
  return PUSH_FOLD.spots.find((spot) => spot.table === table && spot.seat === seat && spot.stackBB === stack);
}

/**
 * Returns the push-frequency vector for a seat. The 6-max dataset omits the
 * hijack; for AI use we interpolate it from UTG and CO so every seat has a range.
 */
export function pushFrequencies(table: TableSize, seat: string, stackBB: number): number[] | null {
  const exact = getPushSpot(table, seat, stackBB);
  if (exact) return exact.pushFreq;
  if (table === '6max' && seat === 'HJ') {
    const utg = getPushSpot(table, 'UTG', stackBB);
    const co = getPushSpot(table, 'CO', stackBB);
    if (utg && co) return utg.pushFreq.map((value, index) => (value + co.pushFreq[index]) / 2);
  }
  return null;
}

export function pushFrequency(table: TableSize, seat: string, stackBB: number, hand: string): number {
  const frequencies = pushFrequencies(table, seat, stackBB);
  if (!frequencies) return 0;
  const index = HAND_INDEX.get(hand);
  return index === undefined ? 0 : frequencies[index];
}

export type PushVerdict = 'shove' | 'mixed' | 'fold';

export function pushVerdict(frequency: number): PushVerdict {
  if (frequency * 100 >= PUSH_FOLD.verdicts.shoveMinPct) return 'shove';
  if (frequency * 100 <= PUSH_FOLD.verdicts.foldMaxPct) return 'fold';
  return 'mixed';
}

/** Weighted fraction of all starting combos that are pushed at a spot. */
export function pushRangePercent(table: TableSize, seat: string, stackBB: number): number {
  const frequencies = pushFrequencies(table, seat, stackBB);
  if (!frequencies) return 0;
  let weighted = 0;
  for (let i = 0; i < frequencies.length; i += 1) {
    weighted += frequencies[i] * combosForClass(PUSH_HANDS[i]);
  }
  return weighted / 676;
}

export function rfiHandRaises(position: string, hand: string): boolean {
  return RFI_BY_POSITION.get(position)?.hands[hand] === 'raise';
}

export function rfiFrequencyForHand(position: string, hand: string): number {
  return rfiHandRaises(position, hand) ? 1 : 0;
}

export function clampHuStack(stackBB: number): number {
  return Math.min(25, Math.max(1, Math.round(stackBB)));
}

export function huFrequency(side: 'sbPush' | 'bbCall', stackBB: number, hand: string): number {
  const stack = clampHuStack(stackBB);
  const spot = HU_DATA.stacks.find((entry) => entry.stack === stack);
  if (!spot) return 0;
  return spot[side][hand] ?? 0;
}

export function huRangePercent(side: 'sbPush' | 'bbCall', stackBB: number): number {
  const stack = clampHuStack(stackBB);
  const spot = HU_DATA.stacks.find((entry) => entry.stack === stack);
  if (!spot) return 0;
  let weighted = 0;
  for (const hand of ALL_HAND_CLASSES) {
    weighted += (spot[side][hand] ?? 0) * combosForClass(hand);
  }
  return weighted / 676;
}
