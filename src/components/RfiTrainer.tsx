import { useEffect, useMemo, useState } from 'react';
import type { Card } from '../lib/cards';
import { concreteHandForClass, sampleHandClass } from '../lib/cards';
import { PUSH_HANDS, RFI_BY_POSITION, RFI_RANGES, rfiHandRaises } from '../lib/preflop';
import { PlayingCard } from './PlayingCard';
import { RangeMatrix } from './RangeMatrix';
import { StatStrip } from './StatStrip';

type Answer = 'raise' | 'fold';

interface RfiHand {
  hand: string;
  cards: [Card, Card];
}

interface Stats {
  total: number;
  correct: number;
}

function dealRfiHand(): RfiHand {
  const hand = sampleHandClass(PUSH_HANDS);
  return { hand, cards: concreteHandForClass(hand) };
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

const POSITIONS = RFI_RANGES.map((range) => range.position);

export function RfiTrainer() {
  const [position, setPosition] = useState('CO');
  const [hand, setHand] = useState<RfiHand>(() => dealRfiHand());
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [stats, setStats] = useState<Stats>({ total: 0, correct: 0 });

  useEffect(() => {
    setHand(dealRfiHand());
    setAnswer(null);
    setStats({ total: 0, correct: 0 });
  }, [position]);

  const range = RFI_BY_POSITION.get(position) ?? RFI_RANGES[0];
  const frequencies = useMemo(
    () => new Map(PUSH_HANDS.map((entry) => [entry, range.hands[entry] === 'raise' ? 1 : 0])),
    [range],
  );
  const frequency = frequencies.get(hand.hand) ?? 0;
  const correct = answer === 'raise' ? frequency === 1 : answer === 'fold' ? frequency === 0 : false;

  function choose(action: Answer) {
    if (answer) return;
    const isCorrect = action === 'raise' ? frequency === 1 : frequency === 0;
    setAnswer(action);
    setStats((previous) => ({
      total: previous.total + 1,
      correct: previous.correct + (isCorrect ? 1 : 0),
    }));
  }

  function nextHand() {
    setHand(dealRfiHand());
    setAnswer(null);
  }

  return (
    <section className="panel practice" aria-labelledby="rfi-title">
      <div className="practice-header">
        <div>
          <div className="eyebrow">GTO 练习 · 开局范围</div>
          <h2 id="rfi-title">这手牌应该加注还是弃牌？</h2>
          <p className="muted">6-max 100BB cash 的开局范围：学习每个位置的起手牌边界，暂不涉及跟注和 3bet。</p>
        </div>
        <StatStrip
          items={[
            { label: '已答', value: String(stats.total) },
            { label: '正确', value: `${stats.correct}/${stats.total}` },
            { label: '位置', value: position },
          ]}
        />
      </div>

      <div className="spot-controls">
        <div className="control">
          <span className="control-label">开池位置</span>
          <div className="segmented segmented-wide" role="group" aria-label="开池位置">
            {POSITIONS.map((option) => (
              <button
                type="button"
                key={option}
                className={option === position ? 'is-active' : ''}
                onClick={() => setPosition(option)}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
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
          <p className="muted hand-question">
            {position} · 6-max · 100BB · 前面无人入池
          </p>

          <div className="action-row">
            <button type="button" className="btn btn-primary btn-lg" disabled={answer !== null} onClick={() => choose('raise')}>
              加注
            </button>
            <button type="button" className="btn btn-ghost btn-lg" disabled={answer !== null} onClick={() => choose('fold')}>
              弃牌
            </button>
          </div>

          {answer && (
            <div className={`feedback feedback-${correct ? 'correct' : 'wrong'}`} aria-live="polite">
              <div className="feedback-title">{correct ? '正确' : '偏离范围'}</div>
              <div className="feedback-line">
                {rfiHandRaises(position, hand.hand) ? '这手牌在 RFI 范围里，应该加注。' : '这手牌不在 RFI 范围里，应该弃牌。'}
                当前范围 {percent(range.percent)}
              </div>
              <div className="feedback-line">你选择了{answer === 'raise' ? '加注' : '弃牌'}。</div>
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
                {position} 开局加注 · 100BB
              </strong>
            </div>
            {answer && <span className="range-percent">{percent(range.percent)}</span>}
          </div>

          {answer ? (
            <>
              <RangeMatrix frequencies={frequencies} highlight={hand.hand} />
              <div className="range-legend">
                <span>0%</span>
                <div className="range-legend-bar" />
                <span>100% 加注</span>
              </div>
              <p className="reveal-note">高亮格是本手牌；亮色格表示该位置的标准开池加注范围。</p>
            </>
          ) : (
            <div className="range-locked">
              <span className="range-lock-mark">◇</span>
              <strong>作答后揭晓</strong>
              <p>先判断这手牌是否够强，再对照{position}位置的完整开局范围。</p>
            </div>
          )}
        </div>
      </div>

      <p className="fine-print">
        数据：cpunk7385-sys/preflop-ranges（CC0），6-max cash 100BB 单加注开局范围，已简化为 raise/fold，不含跟注、3bet 与 ICM。
        它适合建立翻前框架，不应直接等同 MTT 深筹 GTO 策略。
      </p>
    </section>
  );
}
