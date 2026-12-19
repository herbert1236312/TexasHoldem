import type { HandAction, HandPlayer, HandResult, HandState, LogKind, PlayerStatus, Street } from '../game/types';
import { RANKS, SUITS, cardKey, type Card } from '../lib/cards';
import { replayHandStates } from './replay';
import {
  HAND_HISTORY_FORMAT,
  HAND_HISTORY_VERSION,
  HAND_RECORD_VERSION,
  type HandHistoryExport,
  type HandRecord,
  type RecordedHandAction,
} from './types';

const PLAYER_STATUSES: readonly PlayerStatus[] = ['active', 'folded', 'allin', 'out'];
const STREETS: readonly Street[] = ['preflop', 'flop', 'turn', 'river'];
const LOG_KINDS: readonly LogKind[] = ['system', 'action', 'board', 'result'];

type PlainObject = Record<string, unknown>;

function isObject(value: unknown): value is PlainObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isOneOf<T extends string>(value: unknown, options: readonly T[]): value is T {
  return typeof value === 'string' && (options as readonly string[]).includes(value);
}

function isCard(value: unknown): value is Card {
  return (
    isObject(value) &&
    typeof value.rank === 'string' &&
    typeof value.suit === 'string' &&
    (RANKS as readonly string[]).includes(value.rank) &&
    (SUITS as readonly string[]).includes(value.suit)
  );
}

function isCardArray(value: unknown): value is Card[] {
  return Array.isArray(value) && value.every(isCard);
}

function isPlayer(value: unknown): value is HandPlayer {
  return (
    isObject(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.name === 'string' &&
    typeof value.isHero === 'boolean' &&
    isNonNegativeInteger(value.stack) &&
    isCardArray(value.hole) &&
    value.hole.length <= 2 &&
    isOneOf(value.status, PLAYER_STATUSES) &&
    isNonNegativeInteger(value.committed) &&
    isNonNegativeInteger(value.bet) &&
    typeof value.needsAction === 'boolean' &&
    typeof value.canRaise === 'boolean'
  );
}

function isHandAction(value: unknown): value is HandAction {
  if (!isObject(value) || typeof value.type !== 'string') return false;
  if (value.type === 'bet' || value.type === 'raise') return isPositiveInteger(value.amount);
  return value.type === 'fold' || value.type === 'check' || value.type === 'call' || value.type === 'allin';
}

function isWinner(value: unknown): boolean {
  return (
    isObject(value) &&
    typeof value.playerId === 'string' &&
    isNonNegativeInteger(value.amount) &&
    (value.handName === undefined || typeof value.handName === 'string')
  );
}

function isResult(value: unknown): value is HandResult {
  return (
    isObject(value) &&
    Array.isArray(value.winners) &&
    value.winners.every(isWinner) &&
    isNonNegativeInteger(value.totalPot) &&
    typeof value.showdown === 'boolean' &&
    (value.reason === 'fold' || value.reason === 'showdown')
  );
}

function isLogEntry(value: unknown): boolean {
  return (
    isObject(value) &&
    typeof value.text === 'string' &&
    isOneOf(value.kind, LOG_KINDS)
  );
}

function isHandState(value: unknown): value is HandState {
  if (!isObject(value)) return false;
  const players = value.players;
  if (!Array.isArray(players) || players.length < 2 || !players.every(isPlayer)) return false;
  const typedPlayers = players as HandPlayer[];
  if (new Set(typedPlayers.map((player) => player.id)).size !== typedPlayers.length) return false;
  if (typedPlayers.filter((player) => player.isHero).length !== 1) return false;

  const deck = value.deck;
  const board = value.board;
  if (!isCardArray(deck) || !isCardArray(board) || board.length > 5) return false;
  const cards = [...deck, ...board, ...typedPlayers.flatMap((player) => player.hole)];
  if (cards.length !== 52 || new Set(cards.map(cardKey)).size !== 52) return false;

  if (!isNonNegativeInteger(value.buttonIndex) || value.buttonIndex >= typedPlayers.length) return false;
  if (!isPositiveInteger(value.bigBlind) || !isPositiveInteger(value.handNumber)) return false;
  if (!isOneOf(value.street, STREETS)) return false;
  if (!isNonNegativeInteger(value.currentBet) || !isNonNegativeInteger(value.minRaise)) return false;

  const currentPlayerIndex = value.currentPlayerIndex;
  if (
    currentPlayerIndex !== null &&
    (!isNonNegativeInteger(currentPlayerIndex) || currentPlayerIndex >= typedPlayers.length)
  ) {
    return false;
  }
  if (!Array.isArray(value.log) || !value.log.every(isLogEntry)) return false;
  if (typeof value.complete !== 'boolean') return false;
  if (value.result !== null && !isResult(value.result)) return false;
  if (value.complete && value.result === null) return false;
  return true;
}

function isRecordedAction(value: unknown): value is RecordedHandAction {
  return (
    isObject(value) &&
    typeof value.actorId === 'string' &&
    value.actorId.length > 0 &&
    isHandAction(value.action)
  );
}

function isHandRecord(value: unknown): value is HandRecord {
  if (!isObject(value)) return false;
  if (value.version !== HAND_RECORD_VERSION) return false;
  if (typeof value.id !== 'string' || value.id.trim().length === 0) return false;
  if (typeof value.sessionId !== 'string' || value.sessionId.trim().length === 0) return false;
  if (value.game !== 'ai-battle') return false;
  if (typeof value.startedAt !== 'string' || !Number.isFinite(Date.parse(value.startedAt))) return false;
  if (typeof value.completedAt !== 'string' || !Number.isFinite(Date.parse(value.completedAt))) return false;

  const meta = value.meta;
  if (!isObject(meta)) return false;
  if (!isPositiveInteger(meta.startingStack) || !isPositiveInteger(meta.handsPerLevel)) return false;
  if (
    !isNonNegativeInteger(meta.levelIndex) ||
    !isPositiveInteger(meta.levelCount) ||
    meta.levelIndex >= meta.levelCount
  ) {
    return false;
  }

  if (!isHandState(value.initialState)) return false;
  if (!Array.isArray(value.actions) || !value.actions.every(isRecordedAction)) return false;
  return true;
}

export interface ParsedHandHistory {
  hands: HandRecord[];
  errors: string[];
}

function validateCompleteRecord(hand: HandRecord): void {
  const states = replayHandStates(hand.initialState, hand.actions);
  const finalState = states.at(-1);
  if (!finalState?.complete || !finalState.result) {
    throw new Error('手牌记录不完整（动作结束后手牌仍未结束）');
  }
}

export function parseHandHistory(text: string): ParsedHandHistory {
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    return { hands: [], errors: ['文件不是有效的 JSON'] };
  }

  if (!isObject(raw)) return { hands: [], errors: ['文件内容不是手牌历史对象'] };
  if (raw.format !== HAND_HISTORY_FORMAT) {
    return { hands: [], errors: ['这不是本应用导出的牌局历史文件（format 不匹配）'] };
  }
  if (raw.version !== HAND_HISTORY_VERSION) {
    return {
      hands: [],
      errors: [`不支持的牌局历史版本：${String(raw.version)}（当前支持 ${HAND_HISTORY_VERSION}）`],
    };
  }
  if (!Array.isArray(raw.hands)) return { hands: [], errors: ['文件中缺少 hands 数组'] };

  const hands: HandRecord[] = [];
  const errors: string[] = [];
  raw.hands.forEach((entry, index) => {
    try {
      if (!isHandRecord(entry)) throw new Error('字段结构或类型不符合要求');
      validateCompleteRecord(entry);
      hands.push(entry);
    } catch (error) {
      const reason = error instanceof Error ? error.message : '未知错误';
      errors.push(`第 ${index + 1} 条手牌：${reason}`);
    }
  });

  return { hands, errors };
}

export function serializeHandHistory(
  hands: readonly HandRecord[],
  exportedAt: string = new Date().toISOString(),
): string {
  const payload: HandHistoryExport = {
    format: HAND_HISTORY_FORMAT,
    version: HAND_HISTORY_VERSION,
    exportedAt,
    hands: hands.slice(),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}
