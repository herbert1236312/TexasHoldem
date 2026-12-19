import type { Card } from '../lib/cards';

export type PlayerStatus = 'active' | 'folded' | 'allin' | 'out';

export type Street = 'preflop' | 'flop' | 'turn' | 'river';

export interface PlayerInput {
  id: string;
  name: string;
  isHero: boolean;
  stack: number;
}

export interface HandPlayer extends PlayerInput {
  hole: Card[];
  status: PlayerStatus;
  /** Chips committed across all streets in this hand. */
  committed: number;
  /** Chips committed on the current street. */
  bet: number;
  needsAction: boolean;
  canRaise: boolean;
}

export type HandAction =
  | { type: 'fold' }
  | { type: 'check' }
  | { type: 'call' }
  | { type: 'bet'; amount: number }
  | { type: 'raise'; amount: number }
  | { type: 'allin' };

export interface LegalActions {
  toCall: number;
  callAmount: number;
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  canRaise: boolean;
  canAllIn: boolean;
  /** Minimum legal full raise/bet target, expressed as a total street bet. */
  minRaiseTo: number | null;
  /** Maximum legal full raise/bet target, expressed as a total street bet. */
  maxRaiseTo: number | null;
  /** Total street bet if the player shoves. */
  allInTo: number;
}

export type LogKind = 'system' | 'action' | 'board' | 'result';

export interface LogEntry {
  text: string;
  kind: LogKind;
}

export interface HandWinner {
  playerId: string;
  amount: number;
  handName?: string;
}

export interface HandResult {
  winners: HandWinner[];
  totalPot: number;
  showdown: boolean;
  reason: 'fold' | 'showdown';
}

export interface HandState {
  players: HandPlayer[];
  buttonIndex: number;
  bigBlind: number;
  handNumber: number;
  street: Street;
  deck: Card[];
  board: Card[];
  /** Highest total street bet currently outstanding. */
  currentBet: number;
  /** Size of the last full raise, used for minimum-raise validation. */
  minRaise: number;
  currentPlayerIndex: number | null;
  log: LogEntry[];
  result: HandResult | null;
  complete: boolean;
}
