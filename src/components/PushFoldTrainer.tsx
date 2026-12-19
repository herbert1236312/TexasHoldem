import { useEffect, useMemo, useState } from 'react';
import type { Card } from '../lib/cards';
import { concreteHandForClass, sampleHandClass } from '../lib/cards';
import {
  PUSH_HANDS,
  PUSH_SEATS,
  pushFrequencies,
  pushRangePercent,
  pushVerdict,
  type TableSize,
} from '../lib/preflop';
import { PlayingCard } from './PlayingCard';
import { RangeMatrix } from './RangeMatrix';
import { StatStrip } from './StatStrip';

type Answer = 'shove' | 'fold';

interface Stats {
  total: number;
  accepted: number;
  primary: number;
}

interface PracticeHand {
  hand: string;
  cards: [Card, Card];
}

const EMPTY_STATS: Stats = { total: 0, accepted: 0, primary: 0 };

function dealPracticeHand(): PracticeHand {
  const hand = sampleHandClass(PUSH_HANDS);
  return { hand, cards: concreteHandForClass(hand) };
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function PushFoldTrainer() {
  const [table, setTable] = useState<TableSize>('6max');
  const [seat, setSeat] = useState('CO');
  const [stack, setStack] = useState(10);
  const [hand, setHand] = useState<PracticeHand>(() => dealPracticeHand());
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [stats, setStats] = useState<Stats>(EMPTY_STATS);

  useEffect(() => {
    setHand(dealPracticeHand());
    setAnswer(null);
    setStats(EMPTY_STATS);
  }, [table, seat, stack]);

  const frequencies = useMemo(() => pushFrequencies(table, seat, stack) ?? [], [table, seat, stack]);
  const frequencyMap = useMemo(
    () => new Map(PUSH_HANDS.map((entry, index) => [entry, frequencies[index] ?? 0])),
    [frequencies],
  );
  const handIndex = PUSH_HANDS.indexOf(hand.hand);
  const frequency = handIndex >= 0 ? (frequencies[handIndex] ?? 0) : 0;
  const verdict = pushVerdict(frequency);
  const primary: Answer = frequency >= 0.5 ? 'shove' : 'fold';
  const accepted = answer === 'shove' ? frequency > 0.05 : frequency < 0.95;
  const primaryHit = answer === primary;
  const rangePercent = pushRangePercent(table, seat, stack);

  function changeTable(nextTable: TableSize) {
    if (nextTable === table) return;
    setTable(nextTable);
    setSeat(PUSH_SEATS[nextTable][0]);
  }

  function choose(action: Answer) {
    if (answer) return;
    const actionAccepted = action === 'shove' ? frequency > 0.05 : frequency < 0.95;
    const actionPrimary = frequency >= 0.5 ? 'shove' : 'fold';
    setAnswer(action);
    setStats((previous) => ({
      total: previous.total + 1,
      accepted: previous.accepted + (actionAccepted ? 1 : 0),
      primary: previous.primary + (action === actionPrimary ? 1 : 0),
    }));
  }

  function nextHand() {
    setHand(dealPracticeHand());
    setAnswer(null);
  }

  let feedbackTone = 'correct';
  let feedbackTitle = '正确';
  if (answer && !accepted) {
    feedbackTone = 'wrong';
    feedbackTitle = '偏离策略';
  } else if (answer && verdict === 'mixed' && !primaryHit) {
    feedbackTone = 'mixed';
    feedbackTitle = '低频动作 · 仍在策略内';
  } else if (answer && verdict === 'mixed') {
    feedbackTone = 'mixed';
    feedbackTitle = '主策略命中';
  }

  return (
    <section className="panel practice" aria-labelledby="push-title">
      <div className="practice-header">
        <div>
          <div className="eyebrow">GTO 练习 · 翻前推弃</div>
          <h2 id="push-title">短码全下还是弃牌？</h2>
          <p className="muted">在 RangeMyHand 的 chipEV Nash 推弃表中，按位置和筹码深度判断这一手牌。</p>
        </div>
        <StatStrip
          items={[
            { label: '已答', value: String(stats.total) },
            { label: '策略内', value: `${stats.accepted}/${stats.total}` },
            { label: '主策略', value: `${stats.primary}/${stats.total}` },
          ]}
        />
      </div>

      <div className="spot-controls">
        <div className="control">
          <span className="control-label">牌桌</span>
          <div className="segmented" role="group" aria-label="牌桌人数">
            <button type="button" className={table === '6max' ? 'is-active' : ''} onClick={() => changeTable('6max')}>
              6-max
            </button>
            <button type="button" className={table === '9max' ? 'is-active' : ''} onClick={() => changeTable('9max')}>
              9-max
            </button>
          </div>
        </div>
        <label className="control">
          <span className="control-label">位置</span>
          <select value={seat} onChange={(event) => setSeat(event.target.value)}>
            {PUSH_SEATS[table].map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="control stack-control">
          <span className="control-label">筹码深度 · {stack} BB</span>
          <input
            type="range"
            min={1}
            max={25}
            value={stack}
            onChange={(event) => setStack(Number(event.target.value))}
            aria-label="筹码深度（大盲数）"
          />
        </label>
      </div>

      <div className="practice-grid">
        <div className="panel-inset hand-panel">
          <div className="eyebrow">你的手牌</div>
          <div className="hand-cards">
            {hand.cards.map((card, index) => (
              <PlayingCard key={`${card.rank}${card.suit}${index}`} card={card} size="lg" />
            ))}
          </div>
          <div className="hand-class">{hand.hand}</div>
          <p className="muted hand-question">选择你的动作，然后对照 GTO 频率与范围矩阵。</p>

          <div className="action-row">
            <button type="button" className="btn btn-primary btn-lg" disabled={answer !== null} onClick={() => choose('shove')}>
              全下
            </button>
            <button type="button" className="btn btn-ghost btn-lg" disabled={answer !== null} onClick={() => choose('fold')}>
              弃牌
            </button>
          </div>

          {answer && (
            <div className={`feedback feedback-${feedbackTone}`} aria-live="polite">
              <div className="feedback-title">{feedbackTitle}</div>
              <div className="feedback-line">
                全下频率 {percent(frequency)} · 弃牌频率 {percent(1 - frequency)} · 当前范围 {percent(rangePercent)}
              </div>
              <div className="feedback-line">
                {verdict === 'mixed'
                  ? '混合策略：两种动作都在 GTO 策略内，按频率执行。'
                  : `GTO 主策略：${verdict === 'shove' ? '全下' : '弃牌'}。`}
                {answer === 'shove' ? '你选择了全下。' : '你选择了弃牌。'}
              </div>
            </div>
          )}

          {answer && (
            <button type="button" className="btn btn-soft next-hand" onClick={nextHand}>
              下一手 →
            </button>
          )}
        </div>

        <div className="panel-inset range-panel">
          <div className="range-head">
            <div>
              <div className="eyebrow">当前范围</div>
              <strong>
                {seat} · {stack}BB
              </strong>
            </div>
            {answer && <span className="range-percent">{percent(rangePercent)}</span>}
          </div>

          {answer ? (
            <>
              <RangeMatrix frequencies={frequencyMap} highlight={hand.hand} />
              <div className="range-legend">
                <span>0%</span>
                <div className="range-legend-bar" />
                <span>100% 全下</span>
              </div>
              <p className="reveal-note">高亮格是本手牌；颜色越亮，该手牌在 GTO 策略中的全下频率越高。</p>
            </>
          ) : (
            <div className="range-locked">
              <span className="range-lock-mark">◇</span>
              <strong>作答后揭晓</strong>
              <p>先只凭手牌与位置做决定，再对照 13 × 13 的完整推弃范围。</p>
            </div>
          )}
        </div>
      </div>

      <p className="fine-print">
        范围数据：RangeMyHand（CC BY 4.0），1–25BB、6-max/9-max、chipEV Nash，无 ante、无 ICM。6-max 数据没有 HJ，
        AI 需要时由 UTG 与 CO 插值；练习只提供数据中实际存在的座位。混合策略中两个动作都算“策略内”。
      </p>
    </section>
  );
}
