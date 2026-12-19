import { describe, expect, it } from 'vitest';
import { parseCard } from './cards';
import { HAND_CATEGORY, compareHands, evaluateBest, evaluateFive } from './evaluator';

function cards(text: string) {
  return text.split(/\s+/).filter(Boolean).map(parseCard);
}

describe('hand evaluator', () => {
  it('recognises a royal flush as a straight flush', () => {
    const hand = evaluateFive(cards('As Ks Qs Js Ts'));
    expect(hand.category).toBe(HAND_CATEGORY.STRAIGHT_FLUSH);
    expect(hand.tiebreak).toEqual([14]);
  });

  it('handles the ace-low wheel straight', () => {
    const hand = evaluateFive(cards('As 2h 3d 4c 5s'));
    expect(hand.category).toBe(HAND_CATEGORY.STRAIGHT);
    expect(hand.tiebreak).toEqual([5]);
    expect(hand.score).toBeGreaterThan(evaluateFive(cards('2s 3h 4d 5c 9s')).score);
  });

  it('orders full houses by trips then pair', () => {
    const kingsFull = evaluateFive(cards('Ks Kh Kd 4s 4h'));
    const queensFull = evaluateFive(cards('Qs Qh Qd As Ah'));
    expect(kingsFull.category).toBe(HAND_CATEGORY.FULL_HOUSE);
    expect(kingsFull.tiebreak).toEqual([13, 4]);
    expect(compareHands(kingsFull, queensFull)).toBeGreaterThan(0);
  });

  it('picks the best five of seven cards', () => {
    const hand = evaluateBest(cards('2c 3d As Ks Qs Js Ts'));
    expect(hand.category).toBe(HAND_CATEGORY.STRAIGHT_FLUSH);
    expect(hand.tiebreak).toEqual([14]);
  });

  it('compares kickers correctly on one-pair hands', () => {
    const aceKicker = evaluateFive(cards('9s 9h As Kd 3c'));
    const queenKicker = evaluateFive(cards('9s 9h Qs Jd 8c'));
    expect(aceKicker.category).toBe(HAND_CATEGORY.PAIR);
    expect(compareHands(aceKicker, queenKicker)).toBeGreaterThan(0);
    expect(compareHands(aceKicker, aceKicker)).toBe(0);
  });

  it('rejects malformed input sizes', () => {
    expect(() => evaluateFive(cards('As Ks Qs Js'))).toThrow();
    expect(() => evaluateBest(cards('As Ks Qs Js Ts 9s 8s 7s'))).toThrow();
  });
});
