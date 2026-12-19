import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../lib/equity';
import { decideAiAction } from './ai';
import { applyAction, getLegalActions, startHand } from './engine';
import type { HandAction, PlayerInput } from './types';

function table(stacks: number[]): PlayerInput[] {
  return stacks.map((stack, index) => ({
    id: `seat-${index}`,
    name: index === 0 ? 'Hero' : `AI ${index}`,
    isHero: index === 0,
    stack,
  }));
}

function assertLegal(state: ReturnType<typeof startHand>, action: HandAction): void {
  const legal = getLegalActions(state);
  expect(legal).not.toBeNull();
  if (!legal) return;
  switch (action.type) {
    case 'fold':
      expect(legal.canFold).toBe(true);
      break;
    case 'check':
      expect(legal.canCheck).toBe(true);
      break;
    case 'call':
      expect(legal.canCall).toBe(true);
      break;
    case 'allin':
      expect(legal.canAllIn).toBe(true);
      break;
    case 'bet':
    case 'raise':
      expect(legal.canRaise).toBe(true);
      expect(action.amount).toBeGreaterThanOrEqual(legal.minRaiseTo ?? Infinity);
      expect(action.amount).toBeLessThanOrEqual(legal.maxRaiseTo ?? -Infinity);
      break;
  }
}

describe('heuristic battle AI', () => {
  it('completes many six-max hands with only legal actions and conserves chips', () => {
    const rng = mulberry32(20261218);
    let state = startHand(table([1000, 1000, 1000, 1000, 1000, 1000]), 0, 10, 1);
    const total = 6000;
    let handsCompleted = 0;

    while (handsCompleted < 12) {
      let guard = 0;
      while (!state.complete) {
        const action = decideAiAction(state, rng);
        assertLegal(state, action);
        state = applyAction(state, action);
        guard += 1;
        expect(guard).toBeLessThan(60);
      }
      expect(state.players.reduce((sum, player) => sum + player.stack, 0)).toBe(total);
      handsCompleted += 1;

      const button = (state.buttonIndex + 1) % state.players.length;
      if (state.players.filter((player) => player.stack > 0).length < 2) break;
      state = startHand(
        state.players.map((player) => ({
          id: player.id,
          name: player.name,
          isHero: player.isHero,
          stack: player.stack,
        })),
        button,
        10,
        handsCompleted + 1,
      );
    }
    expect(handsCompleted).toBeGreaterThan(0);
  });

  it('completes heads-up hands when both players are AI-driven', () => {
    const rng = mulberry32(77);
    for (let hand = 1; hand <= 15; hand += 1) {
      let state = startHand(table([400, 400]), 0, 10, hand);
      let guard = 0;
      while (!state.complete) {
        const action = decideAiAction(state, rng);
        assertLegal(state, action);
        state = applyAction(state, action);
        guard += 1;
        expect(guard).toBeLessThan(60);
      }
      expect(state.players.reduce((sum, player) => sum + player.stack, 0)).toBe(800);
    }
  });
});
