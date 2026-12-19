import { applyAction } from '../game/engine';
import type { HandAction, HandState } from '../game/types';
import { HAND_RECORD_VERSION } from './types';
import type {
  HandRecord,
  HandRecordGame,
  HandRecordMeta,
  HandSummary,
  RecordedHandAction,
} from './types';

export interface CreateHandRecordInput {
  id: string;
  sessionId: string;
  game: HandRecordGame;
  startedAt: string;
  completedAt: string;
  meta: HandRecordMeta;
  initialState: HandState;
  actions: readonly RecordedHandAction[];
}

let fallbackIdCounter = 0;

/** Stable id generator with a fallback for older browser/test environments without randomUUID. */
export function createRecordId(prefix: 'hand' | 'session'): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return `${prefix}-${cryptoApi.randomUUID()}`;
  }
  fallbackIdCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${fallbackIdCounter.toString(36)}`;
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Replays the recorded actions on the initial state without mutating either input. */
export function replayHandStates(
  initialState: HandState,
  actions: readonly RecordedHandAction[],
): HandState[] {
  const states: HandState[] = [initialState];
  let state = initialState;

  for (let index = 0; index < actions.length; index += 1) {
    const recorded = actions[index];
    if (state.complete || state.currentPlayerIndex === null) {
      throw new Error(`第 ${index + 1} 个动作时手牌已经结束`);
    }
    const actor = state.players[state.currentPlayerIndex];
    if (!actor) {
      throw new Error(`第 ${index + 1} 个动作找不到当前玩家`);
    }
    if (actor.id !== recorded.actorId) {
      throw new Error(`第 ${index + 1} 个动作应由 ${actor.name} 执行，但记录的是 ${recorded.actorId}`);
    }

    let next: HandState;
    try {
      next = applyAction(state, recorded.action);
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误';
      throw new Error(`第 ${index + 1} 个动作不合法：${reason}`);
    }
    states.push(next);
    state = next;
  }

  return states;
}

/** The actor is always the player whose turn it is in the pre-action state. */
export function recordAction(state: HandState, action: HandAction): RecordedHandAction {
  if (state.complete || state.currentPlayerIndex === null) {
    throw new Error('手牌已结束，无法记录行动');
  }
  const actor = state.players[state.currentPlayerIndex];
  if (!actor) throw new Error('找不到当前行动玩家');
  return { actorId: actor.id, action: { ...action } };
}

/** Returns one action log line introduced by the transition between two states. */
export function actionTextBetween(before: HandState, after: HandState): string {
  for (let index = before.log.length; index < after.log.length; index += 1) {
    const entry = after.log[index];
    if (entry?.kind === 'action') return entry.text;
  }
  return '行动';
}

export function createHandRecord(input: CreateHandRecordInput): HandRecord {
  const record: HandRecord = {
    version: HAND_RECORD_VERSION,
    id: input.id,
    sessionId: input.sessionId,
    game: input.game,
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    meta: { ...input.meta },
    initialState: cloneJson(input.initialState),
    actions: input.actions.map((entry) => ({
      actorId: entry.actorId,
      action: cloneJson(entry.action),
    })),
  };

  const finalState = replayHandStates(record.initialState, record.actions).at(-1);
  if (!finalState?.complete || !finalState.result) {
    throw new Error('只有完成的手牌才能写入牌局历史');
  }
  return record;
}

export function summarizeHand(record: Pick<HandRecord, 'initialState' | 'actions'>): HandSummary {
  const finalState = replayHandStates(record.initialState, record.actions).at(-1);
  if (!finalState?.complete || !finalState.result) {
    throw new Error('只有完成的手牌才能生成摘要');
  }

  const hero = record.initialState.players.find((player) => player.isHero);
  const finalHero = hero ? finalState.players.find((player) => player.id === hero.id) : undefined;
  const heroDelta = hero && finalHero ? finalHero.stack - (hero.stack + hero.committed) : 0;

  return {
    heroId: hero?.id ?? null,
    heroDelta,
    actionCount: record.actions.length,
    totalPot: finalState.result.totalPot,
    showdown: finalState.result.showdown,
    reason: finalState.result.reason,
    board: finalState.board.map((card) => ({ ...card })),
    winners: finalState.result.winners.map((winner) => ({
      playerId: winner.playerId,
      name: finalState.players.find((player) => player.id === winner.playerId)?.name ?? winner.playerId,
      amount: winner.amount,
      handName: winner.handName,
    })),
  };
}
