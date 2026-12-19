import type { Card } from '../lib/cards';
import { formatCard, makeDeck, shuffle } from '../lib/cards';
import { evaluateBest, type EvaluatedHand } from '../lib/evaluator';
import type {
  HandAction,
  HandPlayer,
  HandResult,
  HandState,
  HandWinner,
  LegalActions,
  LogKind,
  PlayerInput,
  PlayerStatus,
} from './types';

export interface StartHandOptions {
  /**
   * Optional pre-ordered deck (top card first). Used by deterministic tests;
   * production hands use a freshly shuffled standard deck.
   */
  deck?: readonly Card[];
}

function isContender(player: HandPlayer): boolean {
  return player.status === 'active' || player.status === 'allin';
}

function isDealt(player: HandPlayer): boolean {
  return player.status !== 'out';
}

function countContenders(players: readonly HandPlayer[]): number {
  return players.filter(isContender).length;
}

function countActiveWithChips(players: readonly HandPlayer[]): number {
  return players.filter((player) => player.status === 'active' && player.stack > 0).length;
}

export function totalPot(players: readonly HandPlayer[]): number {
  return players.reduce((sum, player) => sum + player.committed, 0);
}

export function smallBlindSize(bigBlind: number): number {
  return Math.floor(bigBlind / 2);
}

/** Next seat clockwise with chips remaining; returns -1 if nobody is alive. */
export function nextAliveSeatIndex(players: readonly { stack: number }[], fromIndex: number): number {
  const count = players.length;
  if (count === 0) return -1;
  const start = ((fromIndex % count) + count) % count;
  for (let step = 1; step <= count; step += 1) {
    const index = (start + step) % count;
    if (players[index].stack > 0) return index;
  }
  return -1;
}

function nextNeedingAction(players: readonly HandPlayer[], fromIndex: number): number {
  const count = players.length;
  for (let step = 1; step <= count; step += 1) {
    const index = (fromIndex + step) % count;
    if (players[index].needsAction) return index;
  }
  return -1;
}

function cloneState(state: HandState): HandState {
  return {
    ...state,
    players: state.players.map((player) => ({
      ...player,
      hole: [...player.hole],
    })),
    deck: [...state.deck],
    board: [...state.board],
    log: [...state.log],
    result: state.result
      ? {
          ...state.result,
          winners: state.result.winners.map((winner) => ({ ...winner })),
        }
      : null,
  };
}

function pushLog(state: HandState, text: string, kind: LogKind): void {
  state.log.push({ text, kind });
}

/** Pays chips into the pot; updates stack, current street bet and total commitment. */
function payChips(player: HandPlayer, amount: number): number {
  const paid = Math.min(player.stack, Math.max(0, amount));
  player.stack -= paid;
  player.bet += paid;
  player.committed += paid;
  if (player.stack === 0 && player.status !== 'folded' && player.status !== 'out') {
    player.status = 'allin';
  }
  return paid;
}

function drawCard(state: HandState): Card {
  const card = state.deck.shift();
  if (!card) throw new Error('The deck ran out of cards');
  return card;
}

function refundUncalledBet(state: HandState): void {
  const contributors = state.players.filter((player) => player.committed > 0);
  if (contributors.length === 0) return;

  let highest = 0;
  let secondHighest = 0;
  let highestCount = 0;
  let highestIndex = -1;

  for (let index = 0; index < contributors.length; index += 1) {
    const amount = contributors[index].committed;
    if (amount > highest) {
      secondHighest = highest;
      highest = amount;
      highestCount = 1;
      highestIndex = index;
    } else if (amount === highest) {
      highestCount += 1;
    } else if (amount > secondHighest) {
      secondHighest = amount;
    }
  }

  if (highestCount !== 1 || highestIndex < 0 || highest <= secondHighest) return;
  const player = contributors[highestIndex];
  const refund = highest - secondHighest;
  player.committed -= refund;
  player.stack += refund;
  // Uncalled chips can only come from the current street's bet.
  player.bet = Math.max(0, player.bet - refund);
}

function advanceStreet(state: HandState): void {
  if (state.street === 'preflop') {
    state.street = 'flop';
    const cards = [drawCard(state), drawCard(state), drawCard(state)];
    state.board.push(...cards);
    pushLog(state, `翻牌：${cards.map(formatCard).join(' ')}`, 'board');
  } else if (state.street === 'flop') {
    state.street = 'turn';
    const card = drawCard(state);
    state.board.push(card);
    pushLog(state, `转牌：${formatCard(card)}`, 'board');
  } else if (state.street === 'turn') {
    state.street = 'river';
    const card = drawCard(state);
    state.board.push(card);
    pushLog(state, `河牌：${formatCard(card)}`, 'board');
  } else {
    throw new Error('Cannot advance past the river');
  }

  state.currentBet = 0;
  state.minRaise = state.bigBlind;
  state.currentPlayerIndex = null;

  const nonAllInCount = state.players.filter(
    (player) => player.status === 'active' && player.stack > 0,
  ).length;

  for (const player of state.players) {
    player.bet = 0;
    player.needsAction = false;
    player.canRaise = player.status === 'active' && player.stack > 0;
    if (player.canRaise && nonAllInCount >= 2) {
      player.needsAction = true;
    }
  }
}

/** Deals remaining streets and settles the hand when nobody can act any more. */
function progress(state: HandState): void {
  while (!state.complete) {
    if (countContenders(state.players) <= 1) {
      settleFoldWin(state);
      return;
    }
    if (state.board.length === 5) {
      settleShowdown(state);
      return;
    }

    advanceStreet(state);
    const nextActor = nextNeedingAction(state.players, state.buttonIndex);
    if (nextActor !== -1) {
      state.currentPlayerIndex = nextActor;
      return;
    }
    state.currentPlayerIndex = null;
  }
}

function buildFoldResult(winner: HandPlayer, amount: number): HandResult {
  return {
    winners: [{ playerId: winner.id, amount }],
    totalPot: amount,
    showdown: false,
    reason: 'fold',
  };
}

function finishHand(state: HandState, result: HandResult, logText: string): void {
  state.result = result;
  state.complete = true;
  state.currentPlayerIndex = null;
  for (const player of state.players) {
    player.needsAction = false;
    player.canRaise = false;
  }
  pushLog(state, logText, 'result');
}

function settleFoldWin(state: HandState): void {
  const contenders = state.players.filter(isContender);
  if (contenders.length !== 1) throw new Error('Fold settlement requires exactly one contender');
  refundUncalledBet(state);
  const winner = contenders[0];
  const amount = totalPot(state.players);
  winner.stack += amount;
  const result = buildFoldResult(winner, amount);
  finishHand(state, result, `${winner.name} 赢得底池 ${amount}（无人跟注）`);
}

function settleShowdown(state: HandState): void {
  if (state.board.length !== 5) throw new Error('Showdown requires a complete board');
  const contenderIndices = state.players
    .map((player, index) => ({ player, index }))
    .filter(({ player }) => isContender(player));
  if (contenderIndices.length < 2) throw new Error('Showdown requires at least two contenders');

  refundUncalledBet(state);

  const evaluated = new Map<number, EvaluatedHand>();
  for (const { player, index } of contenderIndices) {
    evaluated.set(index, evaluateBest([...player.hole, ...state.board]));
  }

  const awards = new Array<number>(state.players.length).fill(0);
  const levels = [...new Set(state.players.map((player) => player.committed).filter((amount) => amount > 0))].sort(
    (first, second) => first - second,
  );

  let previousLevel = 0;
  for (const level of levels) {
    const layerWidth = level - previousLevel;
    const contributors = state.players.filter((player) => player.committed >= level);
    const amount = layerWidth * contributors.length;
    const eligible = contenderIndices.filter(({ player }) => player.committed >= level);

    if (eligible.length === 0) {
      // Defensive only: a legal hand should never leave a chip layer with no eligible winner.
      // Refund each contributor's slice rather than losing chips from the economy.
      for (const contributor of contributors) {
        contributor.stack += layerWidth;
      }
      previousLevel = level;
      continue;
    }

    let bestScore = -1;
    for (const { index } of eligible) {
      const score = evaluated.get(index)?.score ?? -1;
      if (score > bestScore) bestScore = score;
    }
    const winners = eligible.filter(({ index }) => evaluated.get(index)?.score === bestScore);
    const baseShare = Math.floor(amount / winners.length);
    const remainder = amount % winners.length;
    winners.forEach(({ index }, winnerPosition) => {
      awards[index] += baseShare + (winnerPosition < remainder ? 1 : 0);
    });

    previousLevel = level;
  }

  const winnerList: HandWinner[] = [];
  for (let index = 0; index < state.players.length; index += 1) {
    if (awards[index] <= 0) continue;
    const player = state.players[index];
    player.stack += awards[index];
    winnerList.push({
      playerId: player.id,
      amount: awards[index],
      handName: evaluated.get(index)?.name,
    });
  }
  winnerList.sort((first, second) => second.amount - first.amount);

  const totalAwarded = winnerList.reduce((sum, winner) => sum + winner.amount, 0);
  const result: HandResult = {
    winners: winnerList,
    totalPot: totalAwarded,
    showdown: true,
    reason: 'showdown',
  };

  const descriptions = winnerList
    .map((winner) => {
      const player = state.players.find((entry) => entry.id === winner.playerId);
      return `${player?.name ?? winner.playerId} ${winner.amount}${winner.handName ? `（${winner.handName}）` : ''}`;
    })
    .join('，');
  finishHand(state, result, `摊牌：${descriptions}`);
}

export function getLegalActions(state: HandState): LegalActions | null {
  if (state.complete || state.currentPlayerIndex === null) return null;
  const player = state.players[state.currentPlayerIndex];
  if (!player || player.status !== 'active') return null;

  const toCall = Math.max(0, state.currentBet - player.bet);
  const allInTo = player.bet + player.stack;
  const fullRaiseMinimum = state.currentBet === 0 ? state.bigBlind : state.currentBet + state.minRaise;
  const canRaise = player.canRaise && allInTo >= fullRaiseMinimum;
  const canAllIn = player.stack > 0 && (player.canRaise || allInTo <= state.currentBet);

  return {
    toCall,
    callAmount: Math.min(toCall, player.stack),
    canFold: true,
    canCheck: toCall === 0,
    canCall: toCall > 0 && player.stack > 0,
    canRaise,
    canAllIn,
    minRaiseTo: canRaise ? fullRaiseMinimum : null,
    maxRaiseTo: canRaise ? allInTo : null,
    allInTo,
  };
}

function raiseTo(state: HandState, actorIndex: number, target: number, allIn: boolean): void {
  const player = state.players[actorIndex];
  const previousBet = state.currentBet;
  const paid = target - player.bet;
  if (paid <= 0) throw new Error('Raise target must be greater than the player current bet');

  player.stack -= paid;
  player.bet = target;
  player.committed += paid;
  if (player.stack === 0) player.status = 'allin';

  const raiseSize = target - previousBet;
  const fullRaise = raiseSize >= state.minRaise;
  state.currentBet = target;

  if (fullRaise) {
    state.minRaise = raiseSize;
    for (const other of state.players) {
      if (other !== player && other.status === 'active' && other.stack > 0) {
        other.needsAction = true;
        other.canRaise = true;
      }
    }
  } else {
    for (const other of state.players) {
      if (
        other !== player &&
        other.status === 'active' &&
        other.stack > 0 &&
        other.bet < state.currentBet
      ) {
        other.needsAction = true;
      }
    }
  }

  player.needsAction = false;
  player.canRaise = false;

  if (allIn || player.stack === 0) {
    pushLog(state, `${player.name} 全下 ${target}`, 'action');
  } else if (previousBet === 0) {
    pushLog(state, `${player.name} 下注 ${target}`, 'action');
  } else {
    pushLog(state, `${player.name} 加注到 ${target}`, 'action');
  }
}

export function applyAction(state: HandState, action: HandAction): HandState {
  if (state.complete || state.currentPlayerIndex === null) {
    throw new Error('No action is pending in this hand');
  }

  const nextState = cloneState(state);
  const actorIndex = nextState.currentPlayerIndex;
  if (actorIndex === null) throw new Error('No action is pending in this hand');
  const player = nextState.players[actorIndex];
  const legal = getLegalActions(nextState);
  if (!legal) throw new Error('The current player cannot act');
  if (player.status !== 'active') throw new Error('Only active players can act');

  const previousBet = nextState.currentBet;

  switch (action.type) {
    case 'fold': {
      if (!legal.canFold) throw new Error('Folding is not legal');
      player.status = 'folded';
      player.needsAction = false;
      player.canRaise = false;
      pushLog(nextState, `${player.name} 弃牌`, 'action');
      break;
    }
    case 'check': {
      if (!legal.canCheck) throw new Error('Checking is not legal when facing a bet');
      player.needsAction = false;
      player.canRaise = false;
      pushLog(nextState, `${player.name} 过牌`, 'action');
      break;
    }
    case 'call': {
      if (!legal.canCall) throw new Error('There is nothing to call');
      const wasAllIn = player.stack <= legal.toCall;
      const paid = payChips(player, legal.toCall);
      player.needsAction = false;
      player.canRaise = false;
      pushLog(
        nextState,
        wasAllIn ? `${player.name} 全下跟注 ${paid}` : `${player.name} 跟注 ${paid}`,
        'action',
      );
      break;
    }
    case 'allin': {
      if (!legal.canAllIn) throw new Error('All-in is not legal');
      const target = legal.allInTo;
      if (target <= previousBet) {
        // Calling all-in for less than the outstanding bet.
        payChips(player, player.stack);
        player.needsAction = false;
        player.canRaise = false;
        pushLog(nextState, `${player.name} 全下跟注 ${target}`, 'action');
      } else {
        raiseTo(nextState, actorIndex, target, true);
      }
      break;
    }
    case 'bet':
    case 'raise': {
      if (action.amount <= 0 || !Number.isInteger(action.amount)) {
        throw new Error('Bet/raise target must be a positive whole number of chips');
      }
      if (previousBet === 0 && action.type !== 'bet') {
        throw new Error('Use a bet when there is no outstanding bet');
      }
      if (previousBet > 0 && action.type !== 'raise') {
        throw new Error('Use a raise when facing an outstanding bet');
      }
      if (!player.canRaise) throw new Error('Raising is not allowed for this player');
      const maxTo = player.bet + player.stack;
      if (action.amount > maxTo) throw new Error('Raise target exceeds the player stack');
      if (action.amount <= previousBet) throw new Error('Raise target must exceed the current bet');
      const minimum = previousBet === 0 ? nextState.bigBlind : previousBet + nextState.minRaise;
      const isAllIn = action.amount === maxTo;
      if (action.amount < minimum && !isAllIn) {
        throw new Error('Raise target is below the minimum raise');
      }
      raiseTo(nextState, actorIndex, action.amount, isAllIn);
      break;
    }
    default: {
      const exhaustive: never = action;
      throw new Error(`Unknown action: ${JSON.stringify(exhaustive)}`);
    }
  }

  if (countContenders(nextState.players) === 1) {
    settleFoldWin(nextState);
    return nextState;
  }

  if (nextState.players.some((entry) => entry.needsAction)) {
    const nextActor = nextNeedingAction(nextState.players, actorIndex);
    if (nextActor !== -1) {
      nextState.currentPlayerIndex = nextActor;
      return nextState;
    }
  }

  nextState.currentPlayerIndex = null;
  progress(nextState);
  return nextState;
}

function normalizeButton(players: readonly PlayerInput[], requestedButton: number): number {
  const count = players.length;
  if (count === 0) throw new Error('At least one player is required');
  let button = ((requestedButton % count) + count) % count;
  if (players[button].stack <= 0) {
    const start = button;
    for (let step = 1; step <= count; step += 1) {
      const index = (start + step) % count;
      if (players[index].stack > 0) {
        button = index;
        break;
      }
    }
  }
  if (players[button].stack <= 0) throw new Error('No live player is available for the button');
  return button;
}

export function startHand(
  playerInputs: readonly PlayerInput[],
  requestedButtonIndex: number,
  bigBlind: number,
  handNumber: number,
  options: StartHandOptions = {},
): HandState {
  if (!Number.isInteger(bigBlind) || bigBlind <= 0) throw new Error('bigBlind must be a positive integer');
  if (!Number.isInteger(handNumber) || handNumber <= 0) throw new Error('handNumber must be a positive integer');
  if (playerInputs.length < 2) throw new Error('At least two seats are required');

  const alive = playerInputs.filter((player) => player.stack > 0).length;
  if (alive < 2) throw new Error('At least two players need chips to start a hand');

  const buttonIndex = normalizeButton(playerInputs, requestedButtonIndex);
  const deck = options.deck ? [...options.deck] : shuffle(makeDeck());

  const players: HandPlayer[] = playerInputs.map((input) => ({
    ...input,
    hole: [],
    status: input.stack > 0 ? 'active' : 'out',
    committed: 0,
    bet: 0,
    needsAction: false,
    canRaise: false,
  }));

  const state: HandState = {
    players,
    buttonIndex,
    bigBlind,
    handNumber,
    street: 'preflop',
    deck,
    board: [],
    currentBet: bigBlind,
    minRaise: bigBlind,
    currentPlayerIndex: null,
    log: [],
    result: null,
    complete: false,
  };

  pushLog(
    state,
    `第 ${handNumber} 手 · 盲注 ${smallBlindSize(bigBlind)}/${bigBlind}`,
    'system',
  );

  // Deal two cards to every player dealt into the hand, in seat order.
  for (const player of state.players) {
    if (!isDealt(player)) continue;
    player.hole = [drawCard(state), drawCard(state)];
  }

  const dealtIndices = state.players
    .map((player, index) => ({ player, index }))
    .filter(({ player }) => player.stack > 0)
    .map(({ index }) => index);

  const sbIndex = dealtIndices.length === 2 ? buttonIndex : nextAliveSeatIndex(state.players, buttonIndex);
  const bbIndex = nextAliveSeatIndex(state.players, sbIndex);

  const smallBlind = smallBlindSize(bigBlind);
  payChips(state.players[sbIndex], smallBlind);
  payChips(state.players[bbIndex], bigBlind);

  const nonAllInCount = countActiveWithChips(state.players);
  for (const player of state.players) {
    if (player.status !== 'active' || player.stack <= 0) continue;
    player.canRaise = true;
    player.needsAction = nonAllInCount >= 2 || player.bet < state.currentBet;
  }

  const firstActor = nextNeedingAction(state.players, bbIndex);
  if (firstActor !== -1) {
    state.currentPlayerIndex = firstActor;
    return state;
  }

  state.currentPlayerIndex = null;
  progress(state);
  return state;
}

function positionLabels(dealtCount: number): string[] {
  if (dealtCount === 2) return ['SB', 'BB'];
  if (dealtCount === 3) return ['BTN', 'SB', 'BB'];
  if (dealtCount === 4) return ['BTN', 'SB', 'BB', 'UTG'];
  if (dealtCount === 5) return ['BTN', 'SB', 'BB', 'UTG', 'CO'];
  // Six-handed (and the fallback for larger tables used by tests).
  return ['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO'];
}

/**
 * Position label relative to the button, based on everyone dealt into the hand.
 * This stays stable when earlier players fold, which matters for chart lookups.
 */
/** Dealt seats clockwise, starting with the button. */
function dealtCycle(state: HandState): number[] {
  const dealt = state.players
    .map((player, index) => ({ player, index }))
    .filter(({ player }) => player.status !== 'out')
    .map(({ index }) => index);
  const buttonPosition = dealt.indexOf(state.buttonIndex);
  if (buttonPosition === -1) return dealt;
  return [...dealt.slice(buttonPosition), ...dealt.slice(0, buttonPosition)];
}

/**
 * Preflop action order: the first seat clockwise after the big blind acts first,
 * and the big blind acts last. Works for heads-up through full-ring tables.
 */
export function preflopActionOrder(state: HandState): number[] {
  const cycle = dealtCycle(state);
  const dealtCount = cycle.length;
  if (dealtCount <= 1) return cycle;
  const bigBlindOffset = dealtCount === 2 ? 1 : 2;
  return [...cycle.slice(bigBlindOffset + 1), ...cycle.slice(0, bigBlindOffset + 1)];
}

/** Number of dealt players who act after this seat preflop. */
export function playersBehind(state: HandState, seatIndex: number): number {
  const order = preflopActionOrder(state);
  const position = order.indexOf(seatIndex);
  if (position === -1) return 0;
  return order.length - 1 - position;
}

export function positionForSeat(state: HandState, seatIndex: number): string {
  const dealtIndices = state.players
    .map((player, index) => ({ player, index }))
    .filter(({ player }) => player.status !== 'out')
    .map(({ index }) => index);
  const dealtCount = dealtIndices.length;
  if (dealtCount === 2) {
    return seatIndex === state.buttonIndex ? 'SB' : 'BB';
  }

  const labels = positionLabels(dealtCount);
  const start = dealtIndices.indexOf(state.buttonIndex);
  if (start === -1) return 'UTG';
  const actorOffset = dealtIndices.indexOf(seatIndex);
  if (actorOffset === -1) return 'UTG';
  const offset = (actorOffset - start + dealtCount) % dealtCount;
  return labels[offset] ?? 'UTG';
}

export type { PlayerStatus };
