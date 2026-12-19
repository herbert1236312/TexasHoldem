import { concreteHandForClass, handClass } from '../lib/cards';
import { chenScore } from '../lib/chen';
import { equityVsRandom, mulberry32 } from '../lib/equity';
import { huFrequency, pushFrequency, rfiHandRaises } from '../lib/preflop';
import { getLegalActions, playersBehind, positionForSeat, totalPot } from './engine';
import type { HandAction, HandState } from './types';

/**
 * Stage-one battle AI. It is intentionally a *heuristic* opponent:
 * - preflop opens/jams use the bundled chart data where a matching spot exists;
 * - facing raises and all postflop play use hand strength, pot odds and
 *   Monte-Carlo equity against random hands.
 * It is not a live GTO solve and should not be presented as one.
 */

const SEAT_BY_PLAYERS_BEHIND = ['BB', 'SB', 'BTN', 'CO', 'HJ', 'UTG'] as const;

function seatForPlayersBehind(behind: number): string {
  if (behind <= 0) return 'BB';
  if (behind >= 5) return 'UTG';
  return SEAT_BY_PLAYERS_BEHIND[behind];
}

function initialStack(player: HandState['players'][number]): number {
  return player.stack + player.committed;
}

function dealtCount(state: HandState): number {
  return state.players.filter((player) => player.status !== 'out').length;
}

function hasAnotherActivePlayer(state: HandState, actorIndex: number): boolean {
  return state.players.some(
    (player, index) => index !== actorIndex && player.status === 'active' && player.stack > 0,
  );
}

/**
 * Builds a legal bet/raise (or a meaningful fallback) for a desired
 * total-street-bet target.
 */
function actionForTarget(
  state: HandState,
  legal: NonNullable<ReturnType<typeof getLegalActions>>,
  target: number,
): HandAction {
  if (legal.canAllIn && target >= legal.allInTo) return { type: 'allin' };

  if (legal.canRaise && legal.minRaiseTo !== null && legal.maxRaiseTo !== null) {
    const clamped = Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, Math.round(target)));
    if (clamped >= legal.maxRaiseTo) {
      return legal.canAllIn
        ? { type: 'allin' }
        : legal.toCall > 0
          ? { type: 'call' }
          : { type: 'check' };
    }
    return state.currentBet === 0
      ? { type: 'bet', amount: clamped }
      : { type: 'raise', amount: clamped };
  }

  // A short stack may still move all-in even when a full raise is unavailable.
  if (legal.canAllIn && legal.allInTo > state.currentBet) return { type: 'allin' };
  if (legal.toCall > 0) return { type: 'call' };
  return { type: 'check' };
}

function fallbackPassiveAction(legal: NonNullable<ReturnType<typeof getLegalActions>>): HandAction {
  if (legal.toCall > 0) return { type: 'fold' };
  return { type: 'check' };
}

function hashString(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

const PREFLOP_EQUITY_CACHE = new Map<string, number>();

/** Equity of a hand class against one random hand; cached and reproducible. */
function preflopEquity(hand: string): number {
  const cached = PREFLOP_EQUITY_CACHE.get(hand);
  if (cached !== undefined) return cached;
  const rng = mulberry32(hashString(`equity:${hand}`));
  const cards = concreteHandForClass(hand, rng);
  const result = equityVsRandom(cards, [], 1, 320, rng);
  PREFLOP_EQUITY_CACHE.set(hand, result.equity);
  return result.equity;
}

function countLimpers(state: HandState): number {
  let limpers = 0;
  for (let index = 0; index < state.players.length; index += 1) {
    const player = state.players[index];
    if (player.status === 'folded' || player.status === 'out') continue;
    if (player.bet !== state.bigBlind) continue;
    const position = positionForSeat(state, index);
    if (position !== 'SB' && position !== 'BB') limpers += 1;
  }
  return limpers;
}

function openRaiseTarget(state: HandState, baseBB: number): number {
  return Math.round((baseBB + countLimpers(state)) * state.bigBlind);
}

function choosePreflopOpen(
  state: HandState,
  actorIndex: number,
  hand: string,
  legal: NonNullable<ReturnType<typeof getLegalActions>>,
  rng: () => number,
): HandAction {
  const player = state.players[actorIndex];
  const behind = playersBehind(state, actorIndex);
  const startedWith = initialStack(player);
  const stackBB = startedWith / state.bigBlind;
  const headsup = dealtCount(state) === 2;

  // Big blind with no raise: check, or isolate limpers with a playable hand.
  if (behind === 0) {
    if (legal.toCall === 0) {
      if (legal.canRaise && chenScore(hand) >= 10 && rng() < 0.45) {
        return actionForTarget(state, legal, openRaiseTarget(state, 4));
      }
      return { type: 'check' };
    }
    return fallbackPassiveAction(legal);
  }

  // Heads-up button/SB: use the dedicated HU push/fold chart up to 25bb.
  if (headsup && stackBB <= 25) {
    if (legal.canAllIn && rng() < huFrequency('sbPush', stackBB, hand)) {
      return { type: 'allin' };
    }
    return { type: 'fold' };
  }

  const seat = seatForPlayersBehind(behind);

  if (stackBB <= 25) {
    // Short-stack open: mixed push/fold ranges (RangeMyHand, 1-25bb).
    if (legal.canAllIn && rng() < pushFrequency('6max', seat, stackBB, hand)) {
      return { type: 'allin' };
    }
    return { type: 'fold' };
  }

  // Deep-stack open: the bundled 100bb RFI ranges are the closest chart.
  if (rfiHandRaises(seat, hand) && hasAnotherActivePlayer(state, actorIndex)) {
    return actionForTarget(state, legal, openRaiseTarget(state, 2.5));
  }
  return fallbackPassiveAction(legal);
}

function choosePreflopFacingRaise(
  state: HandState,
  actorIndex: number,
  hand: string,
  legal: NonNullable<ReturnType<typeof getLegalActions>>,
  rng: () => number,
): HandAction {
  const player = state.players[actorIndex];
  const opponents = state.players.filter(
    (entry, index) => index !== actorIndex && (entry.status === 'active' || entry.status === 'allin'),
  );

  // Heads-up BB facing a <=25bb SB shove: use the exact HU call chart.
  const headsup = dealtCount(state) === 2;
  if (headsup && playersBehind(state, actorIndex) === 0 && currentStreetIsShove(state, actorIndex)) {
    const opponent = opponents[0];
    if (opponent) {
      const effectiveStackBB = Math.min(initialStack(player), initialStack(opponent)) / state.bigBlind;
      if (effectiveStackBB <= 25) {
        return rng() < huFrequency('bbCall', effectiveStackBB, hand)
          ? { type: 'call' }
          : { type: 'fold' };
      }
    }
  }

  const pot = totalPot(state.players);
  const required = legal.toCall > 0 ? legal.toCall / (pot + legal.toCall) : 0;
  const equity = preflopEquity(hand);
  const chen = chenScore(hand);
  const behind = playersBehind(state, actorIndex);
  const facingSizeBB = state.currentBet / state.bigBlind;
  const facingThreeBet = facingSizeBB > 5;
  const canAddPressure = legal.canRaise && hasAnotherActivePlayer(state, actorIndex);
  const allInCall = legal.toCall >= player.stack;

  // 3-bet premium hands for value, and 4-bet the very top against a 3-bet.
  if (canAddPressure) {
    if (!facingThreeBet && chen >= 12 && rng() < 0.4) {
      return actionForTarget(state, legal, state.currentBet * 3);
    }
    if (facingThreeBet && chen >= 14 && rng() < 0.3) {
      return actionForTarget(state, legal, state.currentBet * 2.4);
    }
  }

  let callThreshold: number;
  if (facingThreeBet) callThreshold = 10;
  else if (behind >= 3) callThreshold = 7;
  else if (behind === 2) callThreshold = 6;
  else if (behind === 1) callThreshold = 5;
  else callThreshold = 4;

  if (required < 0.2) callThreshold -= 1;
  if (allInCall) callThreshold = Math.max(callThreshold, 6);

  const equityMargin = allInCall || facingThreeBet ? 0.04 : 0.02;
  if (legal.canCall && equity >= required + equityMargin && chen >= callThreshold) {
    return { type: 'call' };
  }
  return { type: 'fold' };
}

/** True when the only outstanding bet is an opponent's all-in (preflop). */
function currentStreetIsShove(state: HandState, actorIndex: number): boolean {
  const actor = state.players[actorIndex];
  if (actor.bet >= state.currentBet) return false;
  const opponents = state.players.filter(
    (player, index) => index !== actorIndex && (player.status === 'active' || player.status === 'allin'),
  );
  return (
    opponents.length === 1 &&
    opponents[0].status === 'allin' &&
    opponents[0].bet === state.currentBet &&
    state.currentBet > state.bigBlind
  );
}

function choosePostflop(
  state: HandState,
  actorIndex: number,
  legal: NonNullable<ReturnType<typeof getLegalActions>>,
  rng: () => number,
): HandAction {
  const player = state.players[actorIndex];
  if (state.board.length < 3) return fallbackPassiveAction(legal);

  const opponents = state.players.filter(
    (entry, index) =>
      index !== actorIndex && (entry.status === 'active' || entry.status === 'allin'),
  ).length;
  if (opponents < 1) return fallbackPassiveAction(legal);

  const iterations = opponents === 1 ? 130 : 90;
  const equity = equityVsRandom(player.hole, state.board, opponents, iterations, rng).equity;
  const pot = totalPot(state.players);
  const toCall = legal.toCall;
  const required = toCall > 0 ? toCall / (pot + toCall) : 0;
  const baseline = 1 / (opponents + 1);
  const canAddPressure = legal.canRaise && hasAnotherActivePlayer(state, actorIndex);

  if (toCall > 0) {
    const threshold = required + 0.045 + (opponents - 1) * 0.015;
    if (legal.canCall && equity >= threshold) {
      // Raise a strong holding for value, otherwise call.
      if (canAddPressure && equity >= threshold + 0.2 && rng() < 0.35) {
        return actionForTarget(state, legal, state.currentBet + 0.75 * (pot + toCall));
      }
      return { type: 'call' };
    }
    return { type: 'fold' };
  }

  // No bet to face: value-bet, occasionally stab, otherwise check.
  if (equity >= baseline + 0.16 && rng() < 0.75) {
    return actionForTarget(state, legal, Math.max(state.bigBlind, pot * 0.65));
  }
  if (equity >= baseline + 0.05 && canAddPressure && rng() < 0.25) {
    return actionForTarget(state, legal, Math.max(state.bigBlind, pot * 0.4));
  }
  if (canAddPressure && rng() < 0.06) {
    return actionForTarget(state, legal, Math.max(state.bigBlind, pot * 0.5));
  }
  return { type: 'check' };
}

/**
 * Chooses one legal action for the current player. The RNG is injectable so
 * simulations and tests can be made deterministic.
 */
export function decideAiAction(state: HandState, rng: () => number = Math.random): HandAction {
  const actorIndex = state.currentPlayerIndex;
  if (actorIndex === null || state.complete) throw new Error('No player is waiting to act');
  const player = state.players[actorIndex];
  const legal = getLegalActions(state);
  if (!legal) throw new Error('Current player cannot act');
  if (player.hole.length !== 2) throw new Error('Current player has no hole cards');

  const hand = handClass(player.hole);

  if (state.street === 'preflop') {
    const facingRaise = state.currentBet > state.bigBlind;
    if (!facingRaise) return choosePreflopOpen(state, actorIndex, hand, legal, rng);
    return choosePreflopFacingRaise(state, actorIndex, hand, legal, rng);
  }

  return choosePostflop(state, actorIndex, legal, rng);
}
