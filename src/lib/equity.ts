import type { Card } from './cards';
import { cardKey, makeDeck, withoutCards } from './cards';
import { evaluateBest } from './evaluator';

export interface EquityResult {
  equity: number;
  iterations: number;
  wins: number;
  ties: number;
}

/**
 * Monte Carlo equity against N random opponents. The board may contain 0-5 cards;
 * missing community cards and opponent hands are sampled from the remaining deck.
 */
export function equityVsRandom(
  hero: readonly Card[],
  board: readonly Card[],
  numOpponents = 1,
  iterations = 300,
  rng: () => number = Math.random,
): EquityResult {
  if (hero.length !== 2) throw new Error('hero must have two cards');
  if (board.length > 5) throw new Error('board cannot have more than five cards');
  if (numOpponents < 1) throw new Error('at least one opponent is required');
  if (iterations < 1) throw new Error('iterations must be positive');

  const remaining = withoutCards(makeDeck(), [...hero, ...board]);
  const missingBoard = 5 - board.length;
  const cardsNeeded = missingBoard + numOpponents * 2;
  if (remaining.length < cardsNeeded) {
    throw new Error('Not enough cards remain to complete the simulation');
  }

  let wins = 0;
  let ties = 0;
  let equityShares = 0;

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const deck = remaining.slice();
    for (let i = 0; i < cardsNeeded; i += 1) {
      const j = i + Math.floor(rng() * (deck.length - i));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }

    const completeBoard = board.concat(deck.slice(0, missingBoard));
    const heroHand = evaluateBest([...hero, ...completeBoard]);
    let bestScore = heroHand.score;
    let tiedWithHero = 1;
    let heroIsBest = true;

    for (let opponent = 0; opponent < numOpponents; opponent += 1) {
      const offset = missingBoard + opponent * 2;
      const opponentHand = evaluateBest([...deck.slice(offset, offset + 2), ...completeBoard]);
      if (opponentHand.score > bestScore) {
        bestScore = opponentHand.score;
        heroIsBest = false;
        tiedWithHero = 0;
      } else if (opponentHand.score === bestScore && heroIsBest) {
        tiedWithHero += 1;
      }
    }

    if (heroIsBest) {
      if (tiedWithHero === 1) {
        wins += 1;
      } else {
        ties += 1;
      }
      equityShares += 1 / tiedWithHero;
    }
  }

  return {
    equity: equityShares / iterations,
    iterations,
    wins,
    ties,
  };
}

/**
 * Pot odds when the pot already includes the bet you are facing and you must call.
 * Example: pot 150 (including villain's 50 bet), call 50 -> 50 / 200 = 25%.
 */
export function potOdds(potIncludingBet: number, toCall: number): number {
  if (toCall <= 0) return 0;
  return toCall / (potIncludingBet + toCall);
}

/** Break-even equity when villain bets into a pot before their bet. */
export function requiredEquityFromBet(potBeforeBet: number, bet: number): number {
  if (bet <= 0) return 0;
  return bet / (potBeforeBet + 2 * bet);
}

/** Expected chip gain from calling a bet, given equity and the pot before the bet. */
export function callEV(equity: number, potBeforeBet: number, bet: number): number {
  return equity * (potBeforeBet + 2 * bet) - bet;
}

export interface RiverEquityResult {
  equity: number;
  combos: number;
  wins: number;
  ties: number;
}

/**
 * Exact heads-up equity on a complete river board against every possible
 * two-card opponent hand, weighted uniformly (an "opponent is random" drill,
 * not a range-based GTO equity).
 */
export function riverEquityVsRandom(hero: readonly Card[], board: readonly Card[]): RiverEquityResult {
  if (hero.length !== 2) throw new Error('hero must have two cards');
  if (board.length !== 5) throw new Error('river equity needs a complete five-card board');
  const known = [...hero, ...board];
  if (new Set(known.map(cardKey)).size !== known.length) {
    throw new Error('hero and board cards must be distinct');
  }

  const remaining = withoutCards(makeDeck(), known);
  const heroBest = evaluateBest(known).score;
  let combos = 0;
  let wins = 0;
  let ties = 0;
  let equityShares = 0;

  for (let first = 0; first < remaining.length - 1; first += 1) {
    for (let second = first + 1; second < remaining.length; second += 1) {
      const opponentScore = evaluateBest([remaining[first], remaining[second], ...board]).score;
      combos += 1;
      if (opponentScore > heroBest) continue;
      if (opponentScore < heroBest) {
        wins += 1;
        equityShares += 1;
      } else {
        ties += 1;
        equityShares += 0.5;
      }
    }
  }

  return { equity: equityShares / combos, combos, wins, ties };
}

/** Small deterministic PRNG for tests and reproducible drills. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
