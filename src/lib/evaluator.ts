import type { Card } from './cards';
import { rankValue } from './cards';

export const HAND_CATEGORY = {
  HIGH_CARD: 0,
  PAIR: 1,
  TWO_PAIR: 2,
  TRIPS: 3,
  STRAIGHT: 4,
  FLUSH: 5,
  FULL_HOUSE: 6,
  QUADS: 7,
  STRAIGHT_FLUSH: 8,
} as const;

export type HandCategory = (typeof HAND_CATEGORY)[keyof typeof HAND_CATEGORY];

export const CATEGORY_NAMES_ZH: Record<number, string> = {
  [HAND_CATEGORY.HIGH_CARD]: '高牌',
  [HAND_CATEGORY.PAIR]: '一对',
  [HAND_CATEGORY.TWO_PAIR]: '两对',
  [HAND_CATEGORY.TRIPS]: '三条',
  [HAND_CATEGORY.STRAIGHT]: '顺子',
  [HAND_CATEGORY.FLUSH]: '同花',
  [HAND_CATEGORY.FULL_HOUSE]: '葫芦',
  [HAND_CATEGORY.QUADS]: '四条',
  [HAND_CATEGORY.STRAIGHT_FLUSH]: '同花顺',
};

export interface EvaluatedHand {
  score: number;
  category: HandCategory;
  /** Highest ranks used to break ties, already ordered by importance. */
  tiebreak: number[];
  name: string;
}

const SUIT_INDEX: Record<string, number> = { s: 0, h: 1, d: 2, c: 3 };

function straightHigh(counts: readonly number[]): number | null {
  for (let high = 14; high >= 5; high -= 1) {
    let found = true;
    for (let rank = high - 4; rank <= high; rank += 1) {
      if (counts[rank] === 0) {
        found = false;
        break;
      }
    }
    if (found) return high;
  }
  // Ace-low wheel: A-2-3-4-5.
  if (counts[14] > 0 && counts[5] > 0 && counts[4] > 0 && counts[3] > 0 && counts[2] > 0) {
    return 5;
  }
  return null;
}

function makeHand(category: HandCategory, tiebreak: number[]): EvaluatedHand {
  let score = category;
  for (let i = 0; i < 5; i += 1) {
    score = score * 15 + (tiebreak[i] ?? 0);
  }
  return {
    score,
    category,
    tiebreak,
    name: CATEGORY_NAMES_ZH[category],
  };
}

export function evaluateFive(cards: readonly Card[]): EvaluatedHand {
  if (cards.length !== 5) {
    throw new Error('evaluateFive requires exactly five cards');
  }
  const rankCounts = new Array<number>(15).fill(0);
  const suitCounts = [0, 0, 0, 0];
  for (const card of cards) {
    rankCounts[rankValue(card.rank)] += 1;
    suitCounts[SUIT_INDEX[card.suit]] += 1;
  }

  const ranksDescending: number[] = [];
  for (let rank = 14; rank >= 2; rank -= 1) {
    if (rankCounts[rank] > 0) ranksDescending.push(rank);
  }

  const flush = suitCounts.some((count) => count === 5);
  const topStraight = straightHigh(rankCounts);

  if (topStraight !== null && flush) {
    return makeHand(HAND_CATEGORY.STRAIGHT_FLUSH, [topStraight]);
  }

  const quadRank = ranksDescending.find((rank) => rankCounts[rank] === 4);
  if (quadRank !== undefined) {
    const kicker = ranksDescending.find((rank) => rank !== quadRank) ?? 0;
    return makeHand(HAND_CATEGORY.QUADS, [quadRank, kicker]);
  }

  const tripRanks = ranksDescending.filter((rank) => rankCounts[rank] === 3);
  const pairRanks = ranksDescending.filter((rank) => rankCounts[rank] === 2);
  if (tripRanks.length > 0 && pairRanks.length > 0) {
    return makeHand(HAND_CATEGORY.FULL_HOUSE, [tripRanks[0], pairRanks[0]]);
  }

  if (flush) {
    return makeHand(HAND_CATEGORY.FLUSH, ranksDescending);
  }

  if (topStraight !== null) {
    return makeHand(HAND_CATEGORY.STRAIGHT, [topStraight]);
  }

  if (tripRanks.length > 0) {
    const kickers = ranksDescending.filter((rank) => rank !== tripRanks[0]).slice(0, 2);
    return makeHand(HAND_CATEGORY.TRIPS, [tripRanks[0], ...kickers]);
  }

  if (pairRanks.length >= 2) {
    const [highPair, lowPair] = pairRanks;
    const kicker = ranksDescending.find((rank) => rank !== highPair && rank !== lowPair) ?? 0;
    return makeHand(HAND_CATEGORY.TWO_PAIR, [highPair, lowPair, kicker]);
  }

  if (pairRanks.length === 1) {
    const kickers = ranksDescending.filter((rank) => rank !== pairRanks[0]).slice(0, 3);
    return makeHand(HAND_CATEGORY.PAIR, [pairRanks[0], ...kickers]);
  }

  return makeHand(HAND_CATEGORY.HIGH_CARD, ranksDescending.slice(0, 5));
}

/** Best five-card hand out of 5-7 available cards. */
export function evaluateBest(cards: readonly Card[]): EvaluatedHand {
  if (cards.length < 5 || cards.length > 7) {
    throw new Error('evaluateBest requires 5 to 7 cards');
  }
  if (cards.length === 5) return evaluateFive(cards);

  let best: EvaluatedHand | null = null;
  const chosen: Card[] = new Array<Card>(5);
  const visit = (start: number, depth: number): void => {
    if (depth === 5) {
      const hand = evaluateFive(chosen);
      if (best === null || hand.score > best.score) best = hand;
      return;
    }
    const lastStart = cards.length - (5 - depth);
    for (let i = start; i <= lastStart; i += 1) {
      chosen[depth] = cards[i];
      visit(i + 1, depth + 1);
    }
  };
  visit(0, 0);
  if (best === null) throw new Error('Could not evaluate hand');
  return best;
}

export function compareHands(first: EvaluatedHand, second: EvaluatedHand): number {
  return first.score - second.score;
}
