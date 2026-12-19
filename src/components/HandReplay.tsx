import { useEffect, useMemo, useState } from 'react';
import { positionForSeat, totalPot } from '../game/engine';
import type { HandState, PlayerStatus } from '../game/types';
import { actionTextBetween, replayHandStates } from '../history/replay';
import type { HandRecord, HandSummary } from '../history/types';
import { PlayingCard } from './PlayingCard';

const STREET_NAMES: Record<HandState['street'], string> = {
  preflop: '翻牌前',
  flop: '翻牌',
  turn: '转牌',
  river: '河牌',
};

const STATUS_LABELS: Partial<Record<PlayerStatus, string>> = {
  folded: '已弃牌',
  allin: '全下',
  out: '出局',
};

interface HandReplayProps {
  record: HandRecord;
  summary: HandSummary;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatDelta(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

export function HandReplay({ record, summary }: HandReplayProps) {
  const steps = useMemo(
    () => replayHandStates(record.initialState, record.actions),
    [record.initialState, record.actions],
  );
  const actionLabels = useMemo(
    () => steps.slice(1).map((state, index) => actionTextBetween(steps[index], state)),
    [steps],
  );
  const [step, setStep] = useState(0);

  useEffect(() => {
    setStep(0);
  }, [record.id]);

  const maxStep = steps.length - 1;
  const safeStep = Math.min(step, maxStep);
  const hand = steps[safeStep];
  const showdown = hand.complete && hand.result?.showdown === true;
  const resultText = hand.result
    ? hand.result.winners
        .map((winner) => {
          const name = hand.players.find((player) => player.id === winner.playerId)?.name ?? winner.playerId;
          return `${name} +${winner.amount}${winner.handName ? `（${winner.handName}）` : ''}`;
        })
        .join(' · ')
    : '';

  return (
    <div className="replay">
      <div className="replay-header">
        <div>
          <div className="eyebrow">
            第 {record.initialState.handNumber} 手 · {formatDate(record.completedAt)}
          </div>
          <h3>手牌回放</h3>
          <p className="fine-print replay-subline">
            级别 {record.meta.levelIndex + 1}/{record.meta.levelCount} · 共 {summary.actionCount} 个行动
          </p>
        </div>
        <div className="replay-meta">
          <span>
            你本手{' '}
            <strong className={summary.heroDelta > 0 ? 'is-positive' : summary.heroDelta < 0 ? 'is-negative' : ''}>
              {formatDelta(summary.heroDelta)}
            </strong>
          </span>
          <span>
            底池 <strong>{summary.totalPot}</strong>
          </span>
          <span>{summary.showdown ? '摊牌' : '弃牌结束'}</span>
        </div>
      </div>

      <div className="replay-table">
        <div className="replay-center">
          <div className="replay-pot">
            <span>当前底池</span>
            <strong>{totalPot(hand.players)}</strong>
          </div>
          <div className="replay-board" aria-label="公共牌">
            {Array.from({ length: 5 }, (_, index) => (
              <PlayingCard key={index} card={hand.board[index]} size="md" />
            ))}
          </div>
          <div className="replay-street">{STREET_NAMES[hand.street]}</div>
          {hand.complete && hand.result && <div className="replay-result">{resultText}</div>}
        </div>

        <div className="replay-seats">
          {hand.players.map((player, index) => {
            const isActor = !hand.complete && hand.currentPlayerIndex === index;
            const showCards =
              player.isHero || (hand.complete && showdown && player.status !== 'folded');
            const position = player.status === 'out' ? '—' : positionForSeat(hand, index);
            const statusLabel = STATUS_LABELS[player.status];

            return (
              <div
                key={player.id}
                className={`replay-seat${player.isHero ? ' is-hero' : ''}${isActor ? ' is-actor' : ''}${
                  player.status === 'folded' ? ' is-folded' : ''
                }${player.status === 'out' ? ' is-out' : ''}${player.status === 'allin' ? ' is-allin' : ''}`}
              >
                <div className="replay-seat-head">
                  <div className="replay-seat-name">
                    <strong>{player.name}</strong>
                    <span>{position}</span>
                  </div>
                  {hand.buttonIndex === index && <span className="replay-dealer">D</span>}
                </div>

                {player.status !== 'out' && player.hole.length > 0 && (
                  <div className="replay-hole-cards">
                    {player.hole.map((card, cardIndex) => (
                      <PlayingCard
                        key={`${card.rank}${card.suit}${cardIndex}`}
                        card={showCards ? card : undefined}
                        faceDown={!showCards}
                        size="sm"
                      />
                    ))}
                  </div>
                )}

                <div className="replay-seat-foot">
                  <span>{player.status === 'out' ? '出局' : `${player.stack} 筹码`}</span>
                  {player.bet > 0 && <span>本街下注 {player.bet}</span>}
                </div>
                {statusLabel && <span className={`replay-status replay-status-${player.status}`}>{statusLabel}</span>}
              </div>
            );
          })}
        </div>
      </div>

      <div className="replay-controls" role="group" aria-label="回放控制">
        <button
          type="button"
          className="btn btn-tiny"
          onClick={() => setStep((current) => Math.max(0, current - 1))}
          disabled={safeStep === 0}
        >
          ← 上一步
        </button>
        <span className="replay-step-count" role="status">
          步骤 {safeStep} / {maxStep}
        </span>
        <button
          type="button"
          className="btn btn-tiny"
          onClick={() => setStep((current) => Math.min(maxStep, current + 1))}
          disabled={safeStep === maxStep}
        >
          下一步 →
        </button>
        <button
          type="button"
          className="btn btn-tiny"
          onClick={() => setStep(maxStep)}
          disabled={safeStep === maxStep}
        >
          最后
        </button>
      </div>

      <div className="replay-timeline" role="group" aria-label="行动时间线">
        <button
          type="button"
          className={`replay-step-button${safeStep === 0 ? ' is-active' : ''}`}
          onClick={() => setStep(0)}
          aria-current={safeStep === 0 ? 'step' : undefined}
        >
          开始
        </button>
        {actionLabels.map((label, index) => {
          const stepNumber = index + 1;
          return (
            <button
              key={stepNumber}
              type="button"
              className={`replay-step-button${safeStep === stepNumber ? ' is-active' : ''}`}
              onClick={() => setStep(stepNumber)}
              aria-current={safeStep === stepNumber ? 'step' : undefined}
            >
              {stepNumber}. {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
