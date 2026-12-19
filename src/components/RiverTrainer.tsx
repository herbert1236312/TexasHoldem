import { useState } from 'react';
import type { Card } from '../lib/cards';
import { makeDeck, shuffle } from '../lib/cards';
import { callEV, requiredEquityFromBet, riverEquityVsRandom } from '../lib/equity';
import { evaluateBest } from '../lib/evaluator';
import { PlayingCard } from './PlayingCard';
import { StatStrip } from './StatStrip';

type Answer = 'call' | 'fold';

interface RiverSpot {
  hero: [Card, Card];
  board: Card[];
  potBeforeBet: number;
  bet: number;
}

const POT_SIZES = [40, 60, 80, 100, 140, 200];
const BET_FRACTIONS = [0.33, 0.5, 0.75, 1, 1.25];

function dealRiverSpot(): RiverSpot {
  const deck = shuffle(makeDeck());
  const potBeforeBet = POT_SIZES[Math.floor(Math.random() * POT_SIZES.length)];
  const fraction = BET_FRACTIONS[Math.floor(Math.random() * BET_FRACTIONS.length)];
  return {
    hero: [deck[0], deck[1]],
    board: deck.slice(2, 7),
    potBeforeBet,
    bet: Math.round(potBeforeBet * fraction),
  };
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function RiverTrainer() {
  const [spot, setSpot] = useState<RiverSpot>(() => dealRiverSpot());
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [stats, setStats] = useState({ total: 0, correct: 0 });

  const equity = riverEquityVsRandom(spot.hero, spot.board);
  const required = requiredEquityFromBet(spot.potBeforeBet, spot.bet);
  const ev = callEV(equity.equity, spot.potBeforeBet, spot.bet);
  const bestAction: Answer = ev > 0 ? 'call' : 'fold';
  const correct = answer === bestAction;
  const handName = evaluateBest([...spot.hero, ...spot.board]).name;

  function choose(action: Answer) {
    if (answer) return;
    setAnswer(action);
    setStats((previous) => ({
      total: previous.total + 1,
      correct: previous.correct + (action === bestAction ? 1 : 0),
    }));
  }

  function nextSpot() {
    setSpot(dealRiverSpot());
    setAnswer(null);
  }

  return (
    <section className="panel practice" aria-labelledby="river-title">
      <div className="practice-header">
        <div>
          <div className="eyebrow">GTO 基础 · 河牌赔率</div>
          <h2 id="river-title">面对河牌下注，应该跟注吗？</h2>
          <p className="muted">先用底池赔率判断最低胜率，再对照这手牌对随机手牌的精确河牌胜率。</p>
        </div>
        <StatStrip
          items={[
            { label: '已答', value: String(stats.total) },
            { label: '正确', value: `${stats.correct}/${stats.total}` },
            { label: '胜率口径', value: '精确枚举' },
          ]}
        />
      </div>

      <div className="river-grid">
        <div className="panel-inset hand-panel">
          <div className="eyebrow">你的手牌 · {handName}</div>
          <div className="hand-cards">
            {spot.hero.map((card, index) => (
              <PlayingCard key={`${card.rank}${card.suit}${index}`} card={card} size="lg" />
            ))}
          </div>

          <div className="eyebrow board-label">公共牌 · River</div>
          <div className="board-cards">
            {spot.board.map((card, index) => (
              <PlayingCard key={`${card.rank}${card.suit}${index}`} card={card} size="md" />
            ))}
          </div>

          <div className="river-question">
            <span>底池</span>
            <strong>{spot.potBeforeBet}</strong>
            <span>对手下注</span>
            <strong>{spot.bet}</strong>
          </div>
          <p className="muted hand-question">对手下注 {percent(spot.bet / spot.potBeforeBet)} 底池。你要支付 {spot.bet} 去争取 {spot.potBeforeBet + spot.bet} 的底池。</p>

          <div className="action-row">
            <button type="button" className="btn btn-primary btn-lg" disabled={answer !== null} onClick={() => choose('call')}>
              跟注 {spot.bet}
            </button>
            <button type="button" className="btn btn-ghost btn-lg" disabled={answer !== null} onClick={() => choose('fold')}>
              弃牌
            </button>
          </div>

          {answer && (
            <div className={`feedback feedback-${correct ? 'correct' : 'wrong'}`} aria-live="polite">
              <div className="feedback-title">{correct ? '正确' : '决定有偏差'}</div>
              <div className="feedback-line">
                你的胜率 {percent(equity.equity)}，需要至少 {percent(required)} 才收支平衡。
              </div>
              <div className="feedback-line">
                跟注的期望收益约 {ev.toFixed(1)} 筹码，因此{bestAction === 'call' ? '应该跟注' : '应该弃牌'}。你选择了
                {answer === 'call' ? '跟注' : '弃牌'}。
              </div>
            </div>
          )}

          {answer && (
            <button type="button" className="btn btn-soft next-hand" onClick={nextSpot}>
              下一手 →
            </button>
          )}
        </div>

        <div className="panel-inset odds-panel">
          <div className="range-head">
            <div>
              <div className="eyebrow">胜率对比</div>
              <strong>
                底池 {spot.potBeforeBet} · 面对下注 {spot.bet}
              </strong>
            </div>
          </div>

          {answer ? (
            <div className="equity-panel">
              <div className="equity-row">
                <div className="equity-row-head">
                  <span>这手牌的精确胜率</span>
                  <strong>{percent(equity.equity)}</strong>
                </div>
                <div className="equity-bar">
                  <div className="equity-fill equity-fill-hero" style={{ width: percent(equity.equity) }} />
                  <div className="equity-marker" style={{ left: percent(required) }} title="底池赔率门槛" />
                </div>
              </div>
              <div className="equity-row">
                <div className="equity-row-head">
                  <span>底池赔率门槛</span>
                  <strong>{percent(required)}</strong>
                </div>
                <div className="equity-bar">
                  <div className="equity-fill equity-fill-required" style={{ width: percent(required) }} />
                </div>
              </div>
              <div className="equity-detail">
                <div>
                  <span>对手可能手牌</span>
                  <strong>{equity.combos}</strong>
                </div>
                <div>
                  <span>胜 / 平</span>
                  <strong>
                    {equity.wins} / {equity.ties}
                  </strong>
                </div>
                <div>
                  <span>跟注 EV</span>
                  <strong>{ev.toFixed(1)}</strong>
                </div>
              </div>
              <p className="reveal-note">
                胜率是把对手当成随机两张牌并枚举所有 {equity.combos} 种组合得到的；真实对手有下注范围，所以这不是 GTO
                范围胜率。
              </p>
            </div>
          ) : (
            <div className="range-locked">
              <span className="range-lock-mark">◇</span>
              <strong>先算底池赔率</strong>
              <p>需要支付的下注 ÷（当前底池 + 下注 + 你要支付的下注）。作答后揭晓精确胜率与跟注 EV。</p>
            </div>
          )}
        </div>
      </div>

      <p className="fine-print">
        练习重点是底池赔率与胜率的比较，使用对“对手随机两张牌”的精确河牌枚举（C(45,2)=990 种）。真实 GTO
        决策还需要对手的行动范围、下注尺度分布与阻断牌；这里不模拟那些因素。
      </p>
    </section>
  );
}
