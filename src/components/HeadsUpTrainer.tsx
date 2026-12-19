import { useEffect, useMemo, useState } from 'react';
import type { Card } from '../lib/cards';
import { concreteHandForClass, sampleHandClass } from '../lib/cards';
import { PUSH_HANDS, huFrequency, huRangePercent, pushVerdict } from '../lib/preflop';
import { PlayingCard } from './PlayingCard';
import { RangeMatrix } from './RangeMatrix';
import { StatStrip } from './StatStrip';

type Side = 'sbPush' | 'bbCall';
type Answer = 'aggressive' | 'fold';

interface Stats {
  total: number;
  accepted: number;
  primary: number;
}

interface HuHand {
  hand: string;
  cards: [Card, Card];
}

const EMPTY_STATS: Stats = { total: 0, accepted: 0, primary: 0 };

function dealHuHand(): HuHand {
  const hand = sampleHandClass(PUSH_HANDS);
  return { hand, cards: concreteHandForClass(hand) };
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function HeadsUpTrainer() {
  const [side, setSide] = useState<Side>('sbPush');
  const [stack, setStack] = useState(10);
  const [hand, setHand] = useState<HuHand>(() => dealHuHand());
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [stats, setStats] = useState<Stats>(EMPTY_STATS);

  useEffect(() => {
    setHand(dealHuHand());
    setAnswer(null);
    setStats(EMPTY_STATS);
  }, [side, stack]);

  const frequencies = useMemo(
    () => new Map(PUSH_HANDS.map((entry) => [entry, huFrequency(side, stack, entry)])),
    [side, stack],
  );
  const frequency = frequencies.get(hand.hand) ?? 0;
  const verdict = pushVerdict(frequency);
  const primary: Answer = frequency >= 0.5 ? 'aggressive' : 'fold';
  const accepted = answer === 'aggressive' ? frequency > 0.05 : frequency < 0.95;
  const primaryHit = answer === primary;
  const rangePercent = huRangePercent(side, stack);
  const aggressiveLabel = side === 'sbPush' ? '全下' : '跟注';
  const prompt = side === 'sbPush' ? 'SB：全下还是弃牌？' : 'BB：跟注还是弃牌？';

  function choose(action: Answer) {
    if (answer) return;
    const actionAccepted = action === 'aggressive' ? frequency > 0.05 : frequency < 0.95;
    const actionPrimary = frequency >= 0.5 ? 'aggressive' : 'fold';
    setAnswer(action);
    setStats((previous) => ({
      total: previous.total + 1,
      accepted: previous.accepted + (actionAccepted ? 1 : 0),
      primary: previous.primary + (action === actionPrimary ? 1 : 0),
    }));
  }

  function nextHand() {
    setHand(dealHuHand());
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
    <section className="panel practice" aria-labelledby="hu-title">
      <div className="practice-header">
        <div>
          <div className="eyebrow">GTO 练习 · 单挑推弃</div>
          <h2 id="hu-title">{prompt}</h2>
          <p className="muted">单挑（0.5/1 盲注）Nash 推弃表；SB 决定全下或弃牌，BB 决定跟注或弃牌。</p>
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
          <span className="control-label">角色</span>
          <div className="segmented" role="group" aria-label="单挑角色">
            <button type="button" className={side === 'sbPush' ? 'is-active' : ''} onClick={() => setSide('sbPush')}>
              SB 全下
            </button>
            <button type="button" className={side === 'bbCall' ? 'is-active' : ''} onClick={() => setSide('bbCall')}>
              BB 跟注
            </button>
          </div>
        </div>
        <label className="control stack-control">
          <span className="control-label">筹码深度 · {stack} BB</span>
          <input
            type="range"
            min={1}
            max={25}
            value={stack}
            onChange={(event) => setStack(Number(event.target.value))}
            aria-label="单挑筹码深度（大盲数）"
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
          <p className="muted hand-question">选择动作，再查看 Nash 混合频率。</p>

          <div className="action-row">
            <button
              type="button"
              className="btn btn-primary btn-lg"
              disabled={answer !== null}
              onClick={() => choose('aggressive')}
            >
              {aggressiveLabel}
            </button>
            <button type="button" className="btn btn-ghost btn-lg" disabled={answer !== null} onClick={() => choose('fold')}>
              弃牌
            </button>
          </div>

          {answer && (
            <div className={`feedback feedback-${feedbackTone}`} aria-live="polite">
              <div className="feedback-title">{feedbackTitle}</div>
              <div className="feedback-line">
                {aggressiveLabel}频率 {percent(frequency)} · 弃牌频率 {percent(1 - frequency)} · 当前范围 {percent(rangePercent)}
              </div>
              <div className="feedback-line">
                {verdict === 'mixed'
                  ? '混合策略：两种动作都在 Nash 策略内，按频率执行。'
                  : `Nash 主策略：${verdict === 'shove' ? aggressiveLabel : '弃牌'}。`}
                {answer === 'aggressive' ? `你选择了${aggressiveLabel}。` : '你选择了弃牌。'}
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
                {side === 'sbPush' ? 'SB 全下' : 'BB 跟注'} · {stack}BB
              </strong>
            </div>
            {answer && <span className="range-percent">{percent(rangePercent)}</span>}
          </div>

          {answer ? (
            <>
              <RangeMatrix frequencies={frequencies} highlight={hand.hand} />
              <div className="range-legend">
                <span>0%</span>
                <div className="range-legend-bar" />
                <span>100% {aggressiveLabel}</span>
              </div>
              <p className="reveal-note">高亮格是本手牌；颜色越亮，该手牌越常执行{aggressiveLabel}。</p>
            </>
          ) : (
            <div className="range-locked">
              <span className="range-lock-mark">◇</span>
              <strong>作答后揭晓</strong>
              <p>先凭手牌做决定，再对照 13 × 13 的单挑 Nash 范围。</p>
            </div>
          )}
        </div>
      </div>

      <p className="fine-print">
        数据：cpunk7385-sys/preflop-ranges（CC0）的单挑 HU push/fold Nash 表（1–25BB，0.5/1 盲注，fictitious play 400 次、每手 60,000 次 Monte Carlo）。
        SB 只有全下/弃牌、BB 只有跟注/弃牌；混合策略中两个动作都算“策略内”。
      </p>
    </section>
  );
}
