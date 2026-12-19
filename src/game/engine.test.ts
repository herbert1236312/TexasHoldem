import { describe, expect, it } from 'vitest';
import { cardKey, makeDeck, parseCard, type Card } from '../lib/cards';
import {
  applyAction,
  getLegalActions,
  positionForSeat,
  preflopActionOrder,
  playersBehind,
  startHand,
  totalPot,
} from './engine';
import type { HandState, PlayerInput } from './types';

function players(stacks: number[], names?: string[]): PlayerInput[] {
  return stacks.map((stack, index) => ({
    id: `p${index}`,
    name: names?.[index] ?? `玩家${index + 1}`,
    isHero: false,
    stack,
  }));
}

function deckWith(first: string[]): Card[] {
  const used = first.map(parseCard);
  const keys = new Set(used.map(cardKey));
  return [...used, ...makeDeck().filter((card) => !keys.has(cardKey(card)))];
}

function sumStacks(state: HandState): number {
  return state.players.reduce((sum, player) => sum + player.stack, 0);
}

describe('hand engine', () => {
  it('orders six-handed preflop action from UTG and maps positions', () => {
    const state = startHand(players([1000, 1000, 1000, 1000, 1000, 1000]), 0, 10, 1);
    expect(state.currentPlayerIndex).toBe(3);
    expect(preflopActionOrder(state)).toEqual([3, 4, 5, 0, 1, 2]);
    expect(playersBehind(state, 3)).toBe(5);
    expect(playersBehind(state, 4)).toBe(4);
    expect(playersBehind(state, 5)).toBe(3);
    expect(playersBehind(state, 0)).toBe(2);
    expect(playersBehind(state, 1)).toBe(1);
    expect(playersBehind(state, 2)).toBe(0);
    expect(positionForSeat(state, 3)).toBe('UTG');
    expect(positionForSeat(state, 4)).toBe('HJ');
    expect(positionForSeat(state, 5)).toBe('CO');
    expect(positionForSeat(state, 0)).toBe('BTN');
  });

  it('plays heads-up with the button posting the small blind and acting last postflop', () => {
    let state = startHand(players([1000, 1000]), 0, 10, 1);
    expect(state.currentPlayerIndex).toBe(0);
    expect(state.players[0].committed).toBe(5);
    expect(state.players[1].committed).toBe(10);
    expect(getLegalActions(state)?.toCall).toBe(5);

    state = applyAction(state, { type: 'call' });
    expect(state.currentPlayerIndex).toBe(1);
    state = applyAction(state, { type: 'check' });
    expect(state.street).toBe('flop');
    expect(state.currentPlayerIndex).toBe(1);

    for (let street = 0; street < 3; street += 1) {
      state = applyAction(state, { type: 'check' });
      state = applyAction(state, { type: 'check' });
    }
    expect(state.complete).toBe(true);
    expect(state.result?.reason).toBe('showdown');
    expect(sumStacks(state)).toBe(2000);
  });

  it('refunds the uncalled raise when the opponent folds', () => {
    let state = startHand(players([100, 100]), 0, 10, 1);
    state = applyAction(state, { type: 'raise', amount: 30 });
    state = applyAction(state, { type: 'fold' });
    expect(state.complete).toBe(true);
    expect(state.result?.totalPot).toBe(20);
    expect(state.result?.winners[0].amount).toBe(20);
    expect(state.players[0].stack).toBe(110);
    expect(state.players[1].stack).toBe(90);
    expect(sumStacks(state)).toBe(200);
  });

  it('does not reopen raising when a short all-in raise is incomplete', () => {
    let state = startHand(players([100, 100, 35]), 0, 10, 1);
    state = applyAction(state, { type: 'raise', amount: 30 });
    state = applyAction(state, { type: 'call' });
    const shortStackLegal = getLegalActions(state);
    expect(shortStackLegal?.canRaise).toBe(false);
    expect(shortStackLegal?.canAllIn).toBe(true);

    state = applyAction(state, { type: 'allin' });
    const reopenedLegal = getLegalActions(state);
    expect(state.players[state.currentPlayerIndex!].id).toBe('p0');
    expect(reopenedLegal?.toCall).toBe(5);
    expect(reopenedLegal?.canRaise).toBe(false);
    expect(reopenedLegal?.canAllIn).toBe(false);
  });

  it('builds a main pot and a side pot on the way to showdown', () => {
    let state = startHand(
      players([100, 40, 30], ['A', 'B', 'C']),
      0,
      10,
      1,
      {
        deck: deckWith(['As', 'Ah', 'Ks', 'Kh', 'Qs', 'Qh', 'Qd', '2c', '3c', '4d', '9s']),
      },
    );

    state = applyAction(state, { type: 'allin' });
    state = applyAction(state, { type: 'call' });
    state = applyAction(state, { type: 'call' });
    expect(state.complete).toBe(true);
    expect(state.result?.reason).toBe('showdown');
    expect(state.result?.winners.map((winner) => [winner.playerId, winner.amount])).toEqual([
      ['p2', 90],
      ['p0', 20],
    ]);
    expect(state.players.map((player) => player.stack)).toEqual([80, 0, 90]);
    expect(sumStacks(state)).toBe(170);
    // Committed chips remain as bookkeeping after settlement; the awarded pot is 110.
    expect(totalPot(state.players)).toBe(110);
  });
});
