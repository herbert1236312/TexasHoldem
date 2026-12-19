import { describe, expect, it } from 'vitest';
import { parseCard } from './cards';
import { riverEquityVsRandom } from './equity';

function cards(text: string) {
  return text.split(/\s+/).filter(Boolean).map(parseCard);
}

describe('river equity vs a random hand', () => {
  it('splits the pot when the board is a royal flush', () => {
    const result = riverEquityVsRandom(cards('2c 3c'), cards('As Ks Qs Js Ts'));
    expect(result.equity).toBe(0.5);
    expect(result.combos).toBe(990);
  });

  it('wins every matchup with the unbeatable nuts', () => {
    const result = riverEquityVsRandom(cards('2s 5c'), cards('2c 2d 2h 3s 4s'));
    expect(result.equity).toBe(1);
    expect(result.wins).toBe(result.combos);
  });

  it('rejects an incomplete board', () => {
    expect(() => riverEquityVsRandom(cards('2c 3c'), cards('As Ks Qs Js'))).toThrow();
  });
});
