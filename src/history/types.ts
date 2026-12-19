import type { HandAction, HandState } from '../game/types';
import type { Card } from '../lib/cards';

export const HAND_RECORD_VERSION = 1 as const;
export const HAND_HISTORY_VERSION = 1 as const;
export const HAND_HISTORY_FORMAT = 'poker-gto-lab/hand-history';

export type HandRecordGame = 'ai-battle';

export interface RecordedHandAction {
  actorId: string;
  action: HandAction;
}

export interface HandRecordMeta {
  startingStack: number;
  levelIndex: number;
  levelCount: number;
  handsPerLevel: number;
}

export interface HandRecord {
  version: typeof HAND_RECORD_VERSION;
  id: string;
  sessionId: string;
  game: HandRecordGame;
  startedAt: string;
  completedAt: string;
  meta: HandRecordMeta;
  /** State immediately after startHand: blinds are already posted and the cards dealt. */
  initialState: HandState;
  actions: RecordedHandAction[];
}

export interface HandHistoryExport {
  format: typeof HAND_HISTORY_FORMAT;
  version: typeof HAND_HISTORY_VERSION;
  exportedAt: string;
  hands: HandRecord[];
}

export interface HandSummary {
  heroId: string | null;
  heroDelta: number;
  actionCount: number;
  totalPot: number;
  showdown: boolean;
  reason: 'fold' | 'showdown';
  board: Card[];
  winners: {
    playerId: string;
    name: string;
    amount: number;
    handName?: string;
  }[];
}
