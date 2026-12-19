import { applyAction, getLegalActions, startHand } from '../../game/engine';
import type { HandAction, HandState, PlayerInput } from '../../game/types';
import { cardKey, makeDeck, parseCard, type Card } from '../../lib/cards';
import { createHandRecord, recordAction } from '../replay';
import type { HandRecord, HandRecordMeta, RecordedHandAction } from '../types';

function players(stacks: number[]): PlayerInput[] {
  return stacks.map((stack, index) => ({
    id: `p${index}`,
    name: `玩家${index + 1}`,
    isHero: index === 0,
    stack,
  }));
}

function deckWith(first: string[]): Card[] {
  const used = first.map(parseCard);
  const keys = new Set(used.map(cardKey));
  return [...used, ...makeDeck().filter((card) => !keys.has(cardKey(card)))];
}

export interface PlayedHand {
  initialState: HandState;
  actions: RecordedHandAction[];
  finalState: HandState;
}

function applyScript(initialState: HandState, script: HandAction[]): PlayedHand {
  const actions: RecordedHandAction[] = [];
  let state = initialState;
  for (const action of script) {
    const recorded = recordAction(state, action);
    actions.push(recorded);
    state = applyAction(state, action);
  }
  return { initialState, actions, finalState: state };
}

function playToShowdown(initialState: HandState): PlayedHand {
  const actions: RecordedHandAction[] = [];
  let state = initialState;
  while (!state.complete) {
    const legal = getLegalActions(state);
    if (!legal) throw new Error('fixture: no legal actions before hand completion');
    const action: HandAction = legal.canCheck
      ? { type: 'check' }
      : legal.canCall
        ? { type: 'call' }
        : { type: 'fold' };
    actions.push(recordAction(state, action));
    state = applyAction(state, action);
  }
  return { initialState, actions, finalState: state };
}

/** Heads-up, p0 holds AA, p1 holds KK; actions go call/check then check down. */
export function playShowdownHand(): PlayedHand {
  const initialState = startHand(players([100, 100]), 0, 10, 1, {
    deck: deckWith(['As', 'Ah', 'Ks', 'Kh', '2c', '3c', '4d', '7s', '9h']),
  });
  return playToShowdown(initialState);
}

/** Six-max, hero on the button; first three seats fold, hero raises, blinds fold. */
export function playSixMaxFoldHand(): PlayedHand {
  const initialState = startHand(players([1000, 1000, 1000, 1000, 1000, 1000]), 0, 10, 1);
  return applyScript(initialState, [
    { type: 'fold' },
    { type: 'fold' },
    { type: 'fold' },
    { type: 'raise', amount: 30 },
    { type: 'fold' },
    { type: 'fold' },
  ]);
}

const META: HandRecordMeta = {
  startingStack: 100,
  levelIndex: 0,
  levelCount: 10,
  handsPerLevel: 8,
};

const SIX_MAX_META: HandRecordMeta = {
  startingStack: 1000,
  levelIndex: 0,
  levelCount: 10,
  handsPerLevel: 8,
};

export function showdownRecord(
  overrides: Partial<Pick<HandRecord, 'id' | 'startedAt' | 'completedAt'>> = {},
): HandRecord {
  const played = playShowdownHand();
  return createHandRecord({
    id: overrides.id ?? 'hand-showdown',
    sessionId: 'session-test',
    game: 'ai-battle',
    startedAt: overrides.startedAt ?? '2026-12-19T04:00:00.000Z',
    completedAt: overrides.completedAt ?? '2026-12-19T04:00:30.000Z',
    meta: META,
    initialState: played.initialState,
    actions: played.actions,
  });
}

export function foldRecord(
  overrides: Partial<Pick<HandRecord, 'id' | 'startedAt' | 'completedAt'>> = {},
): HandRecord {
  const played = playSixMaxFoldHand();
  return createHandRecord({
    id: overrides.id ?? 'hand-fold',
    sessionId: 'session-test',
    game: 'ai-battle',
    startedAt: overrides.startedAt ?? '2026-12-19T04:00:00.000Z',
    completedAt: overrides.completedAt ?? '2026-12-19T04:00:30.000Z',
    meta: SIX_MAX_META,
    initialState: played.initialState,
    actions: played.actions,
  });
}
