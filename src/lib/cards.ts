export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] as const;
export const SUITS = ['s', 'h', 'd', 'c'] as const;

export type Rank = (typeof RANKS)[number];
export type Suit = (typeof SUITS)[number];

export interface Card {
  rank: Rank;
  suit: Suit;
}

export const SUIT_SYMBOLS: Record<Suit, string> = {
  s: '♠',
  h: '♥',
  d: '♦',
  c: '♣',
};

/** Ranks from high to low, matching the standard 13 x 13 range matrix. */
export const DESCENDING_RANKS: readonly Rank[] = [...RANKS].reverse();

export function rankValue(rank: Rank): number {
  return RANKS.indexOf(rank) + 2;
}

export function cardKey(card: Card): string {
  return `${card.rank}${card.suit}`;
}

export function formatCard(card: Card): string {
  return `${card.rank}${SUIT_SYMBOLS[card.suit]}`;
}

export function parseCard(text: string): Card {
  const rank = text[0]?.toUpperCase();
  const suit = text[1]?.toLowerCase();
  if (!rank || !(RANKS as readonly string[]).includes(rank)) {
    throw new Error(`Invalid card rank: ${text}`);
  }
  if (!suit || !(SUITS as readonly string[]).includes(suit)) {
    throw new Error(`Invalid card suit: ${text}`);
  }
  return { rank: rank as Rank, suit: suit as Suit };
}

export function makeDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ rank, suit });
    }
  }
  return deck;
}

export function shuffle<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function withoutCards(deck: readonly Card[], known: readonly Card[]): Card[] {
  const keys = new Set(known.map(cardKey));
  return deck.filter((card) => !keys.has(cardKey(card)));
}

/** Returns e.g. "AKs", "QQ", "T9o". */
export function handClass(hole: readonly Card[]): string {
  if (hole.length !== 2) {
    throw new Error('A starting hand must have exactly two cards');
  }
  const [first, second] = hole;
  const firstValue = rankValue(first.rank);
  const secondValue = rankValue(second.rank);
  const high = firstValue >= secondValue ? first : second;
  const low = firstValue >= secondValue ? second : first;
  if (first.rank === second.rank) {
    return `${high.rank}${high.rank}`;
  }
  return `${high.rank}${low.rank}${first.suit === second.suit ? 's' : 'o'}`;
}

/** Number of distinct two-card combos in a hand class (6 / 4 / 12). */
export function combosForClass(handClass: string): number {
  if (handClass.length === 2) return 6;
  return handClass.endsWith('s') ? 4 : 12;
}

/** Generates one uniformly-random concrete hand for a hand class. */
export function concreteHandForClass(handClass: string, rng: () => number = Math.random): [Card, Card] {
  if (handClass.length === 2) {
    const rank = handClass[0] as Rank;
    const pairs: [Suit, Suit][] = [
      ['s', 'h'],
      ['s', 'd'],
      ['s', 'c'],
      ['h', 'd'],
      ['h', 'c'],
      ['d', 'c'],
    ];
    const [first, second] = pairs[Math.floor(rng() * pairs.length)];
    return [
      { rank, suit: first },
      { rank, suit: second },
    ];
  }

  const high = handClass[0] as Rank;
  const low = handClass[1] as Rank;
  const suited = handClass.endsWith('s');
  const highSuit = SUITS[Math.floor(rng() * SUITS.length)];
  let lowSuit = highSuit;
  if (!suited) {
    const otherSuits = SUITS.filter((suit) => suit !== highSuit);
    lowSuit = otherSuits[Math.floor(rng() * otherSuits.length)];
  }
  return [
    { rank: high, suit: highSuit },
    { rank: low, suit: lowSuit },
  ];
}

/** Samples a hand class with probability proportional to how often it is dealt. */
export function sampleHandClass(classes: readonly string[], rng: () => number = Math.random): string {
  const weights = classes.map(combosForClass);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = rng() * total;
  for (let i = 0; i < classes.length; i += 1) {
    roll -= weights[i];
    if (roll < 0) return classes[i];
  }
  return classes[classes.length - 1];
}

/**
 * All 169 distinct starting-hand classes. This order is deliberately simple
 * and is NOT the dataset's frequency-vector order; use PUSH_HANDS when
 * indexing the push/fold vectors.
 */
export const ALL_HAND_CLASSES: readonly string[] = (() => {
  const classes: string[] = [];
  for (let highIndex = 0; highIndex < RANKS.length; highIndex += 1) {
    const high = RANKS[highIndex];
    for (let lowIndex = 0; lowIndex <= highIndex; lowIndex += 1) {
      const low = RANKS[lowIndex];
      if (high === low) {
        classes.push(`${high}${high}`);
      } else {
        classes.push(`${high}${low}s`);
        classes.push(`${high}${low}o`);
      }
    }
  }
  return classes;
})();
