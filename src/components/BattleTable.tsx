import { useEffect, useState } from 'react';
import { decideAiAction } from '../game/ai';
import {
  applyAction,
  getLegalActions,
  nextAliveSeatIndex,
  positionForSeat,
  smallBlindSize,
  startHand,
  totalPot,
} from '../game/engine';
import type { HandAction, HandState, PlayerInput } from '../game/types';
import { createHandRecord, createRecordId, recordAction } from '../history/replay';
import { saveHandRecord } from '../history/storage';
import type { HandRecord, RecordedHandAction } from '../history/types';
import { PlayingCard } from './PlayingCard';

const STARTING_STACK = 1500;
/** Big blinds per level. Blinds are floor(level / 2) / level. */
const LEVELS = [10, 15, 20, 30, 50, 80, 120, 200, 300, 500];
const HANDS_PER_LEVEL = 8;
const AI_NAMES = ['AI 磐石', 'AI 疾风', 'AI 雾影', 'AI 星火', 'AI 暗潮'];
const STREET_NAMES: Record<HandState['street'], string> = {
  preflop: '翻牌前',
  flop: '翻牌',
  turn: '转牌',
  river: '河牌',
};

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface Session {
  hand: HandState;
  handId: string;
  sessionId: string;
  startedAt: string;
  initialHand: HandState;
  actions: RecordedHandAction[];
  saveStatus: SaveStatus;
  saveError: string | null;
}

function createInitialPlayers(): PlayerInput[] {
  return [
    { id: 'hero', name: '你', isHero: true, stack: STARTING_STACK },
    ...AI_NAMES.map((name, index) => ({
      id: `ai-${index + 1}`,
      name,
      isHero: false,
      stack: STARTING_STACK,
    })),
  ];
}

function levelForHand(handNumber: number): number {
  return Math.min(Math.floor((handNumber - 1) / HANDS_PER_LEVEL), LEVELS.length - 1);
}

function dealNewHand(players: readonly PlayerInput[], buttonIndex: number, handNumber: number): HandState {
  return startHand(players, buttonIndex, LEVELS[levelForHand(handNumber)], handNumber);
}

function fallbackAction(hand: HandState): HandAction {
  const legal = getLegalActions(hand);
  if (!legal) return { type: 'fold' };
  if (legal.canCheck) return { type: 'check' };
  if (legal.canCall) return { type: 'call' };
  return { type: 'fold' };
}

export function BattleTable() {
  const [session, setSession] = useState<Session | null>(null);
  const [raiseTarget, setRaiseTarget] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saveAttempt, setSaveAttempt] = useState(0);
  const completedHandId = session?.hand.complete ? session.handId : null;

  // Persist only completed hands. The promise can outlive the hand (for example
  // when the hero immediately starts the next one), so updates are keyed by hand id.
  useEffect(() => {
    if (!session || !session.hand.complete) return;
    const current = session;
    let cancelled = false;

    setSession((previous) => {
      if (!previous || previous.handId !== current.handId) return previous;
      return { ...previous, saveStatus: 'saving', saveError: null };
    });

    let record: HandRecord | null = null;
    try {
      record = createHandRecord({
        id: current.handId,
        sessionId: current.sessionId,
        game: 'ai-battle',
        startedAt: current.startedAt,
        completedAt: new Date().toISOString(),
        meta: {
          startingStack: STARTING_STACK,
          levelIndex: levelForHand(current.hand.handNumber),
          levelCount: LEVELS.length,
          handsPerLevel: HANDS_PER_LEVEL,
        },
        initialState: current.initialHand,
        actions: current.actions,
      });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : '无法生成手牌记录';
      setSession((previous) => {
        if (!previous || previous.handId !== current.handId) return previous;
        return { ...previous, saveStatus: 'error', saveError: message };
      });
    }

    if (!record) return;

    void saveHandRecord(record)
      .then(() => {
        if (cancelled) return;
        setSession((previous) => {
          if (!previous || previous.handId !== current.handId) return previous;
          return { ...previous, saveStatus: 'saved', saveError: null };
        });
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        const message = caught instanceof Error ? caught.message : '未知错误';
        setSession((previous) => {
          if (!previous || previous.handId !== current.handId) return previous;
          return { ...previous, saveStatus: 'error', saveError: message };
        });
      });

    return () => {
      cancelled = true;
    };
  }, [completedHandId, saveAttempt]);

  // Let the AI seats act one at a time, with a short pause so the action is readable.
  useEffect(() => {
    if (!session) return;
    const current = session.hand;
    const handId = session.handId;
    if (current.complete || current.currentPlayerIndex === null) return;
    const actor = current.players[current.currentPlayerIndex];
    if (!actor || actor.isHero) return;

    const timer = window.setTimeout(() => {
      setSession((previous) => {
        if (!previous || previous.handId !== handId) return previous;
        const live = previous.hand;
        if (live.complete || live.currentPlayerIndex !== current.currentPlayerIndex) return previous;

        let chosen: HandAction | null = null;
        let nextHand: HandState | null = null;
        try {
          chosen = decideAiAction(live);
          nextHand = applyAction(live, chosen);
        } catch {
          try {
            chosen = fallbackAction(live);
            nextHand = applyAction(live, chosen);
          } catch {
            return previous;
          }
        }
        if (!chosen || !nextHand) return previous;
        const recorded = recordAction(live, chosen);
        return { ...previous, hand: nextHand, actions: [...previous.actions, recorded] };
      });
    }, 650);

    return () => window.clearTimeout(timer);
  }, [session]);

  // Start every hero decision at the minimum legal raise; hero can size up from there.
  useEffect(() => {
    if (!session) return;
    const hand = session.hand;
    if (hand.complete || hand.currentPlayerIndex === null) return;
    const actor = hand.players[hand.currentPlayerIndex];
    if (!actor?.isHero) return;
    const legal = getLegalActions(hand);
    if (legal?.canRaise && legal.minRaiseTo !== null) {
      setRaiseTarget(legal.minRaiseTo);
    }
  }, [session]);

  function startNewGame() {
    const hand = dealNewHand(createInitialPlayers(), 0, 1);
    setSession({
      hand,
      handId: createRecordId('hand'),
      sessionId: createRecordId('session'),
      startedAt: new Date().toISOString(),
      initialHand: hand,
      actions: [],
      saveStatus: 'idle',
      saveError: null,
    });
    setRaiseTarget(0);
    setSaveAttempt(0);
    setError(null);
  }

  function dealNextHand() {
    if (!session) return;
    const current = session.hand;
    const players: PlayerInput[] = current.players.map((player) => ({
      id: player.id,
      name: player.name,
      isHero: player.isHero,
      stack: player.stack,
    }));
    const alive = players.filter((player) => player.stack > 0).length;
    if (alive < 2) return;
    const nextButton = nextAliveSeatIndex(current.players, current.buttonIndex);
    if (nextButton < 0) return;

    try {
      const next = dealNewHand(players, nextButton, current.handNumber + 1);
      setSession((previous) => {
        if (!previous) return previous;
        return {
          ...previous,
          hand: next,
          handId: createRecordId('hand'),
          startedAt: new Date().toISOString(),
          initialHand: next,
          actions: [],
          saveStatus: 'idle',
          saveError: null,
        };
      });
      setRaiseTarget(0);
      setSaveAttempt(0);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '无法开始下一手');
    }
  }

  function actByHero(action: HandAction) {
    if (!session) return;
    try {
      const before = session.hand;
      const next = applyAction(before, action);
      const recorded = recordAction(before, action);
      setSession({ ...session, hand: next, actions: [...session.actions, recorded] });
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '这个动作不合法');
    }
  }

  if (!session) {
    return (
      <section className="panel battle-intro" aria-labelledby="battle-title">
        <div className="eyebrow">GTO 实战 · 6-max MTT</div>
        <h2 id="battle-title">和五个 AI 打一场锦标赛</h2>
        <p className="muted">
          单桌 6 人，起始 {STARTING_STACK} 筹码，盲注从 {smallBlindSize(LEVELS[0])}/{LEVELS[0]} 开始，每 {HANDS_PER_LEVEL}
          手升级。你在一号座位，其余五位由 AI 控制。
        </p>
        <div className="intro-grid">
          <div className="intro-card">
            <span className="intro-number">01</span>
            <strong>翻前有据可依</strong>
            <p>AI 使用开源推弃、单挑 Nash 和开局范围表；你在练习模块学到的边界会在这里遇到。</p>
          </div>
          <div className="intro-card">
            <span className="intro-number">02</span>
            <strong>翻后计算底池赔率</strong>
            <p>AI 会估算对随机手牌的胜率，比较底池赔率，并做一定的价值下注与诈唬。</p>
          </div>
          <div className="intro-card">
            <span className="intro-number">03</span>
            <strong>打完整场比赛</strong>
            <p>盲注持续上涨，淘汰对手直到只剩一人。AI 是第一阶段启发式，不是实时 GTO 求解器。</p>
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-lg" onClick={startNewGame}>
          开始 6-max 锦标赛 →
        </button>
      </section>
    );
  }

  const hand = session.hand;
  const hero = hand.players.find((player) => player.isHero);
  const actor = hand.currentPlayerIndex === null ? null : hand.players[hand.currentPlayerIndex];
  const heroTurn = !hand.complete && actor?.isHero === true;
  const legal = heroTurn ? getLegalActions(hand) : null;
  const pot = totalPot(hand.players);
  const aliveCount = hand.complete
    ? hand.players.filter((player) => player.stack > 0).length
    : hand.players.filter((player) => player.stack > 0 || player.status === 'active' || player.status === 'allin').length;
  const heroOut = hand.complete && (hero?.stack ?? 0) === 0;
  const champion = hand.complete && (hero?.stack ?? 0) > 0 && aliveCount === 1;
  const levelIndex = levelForHand(hand.handNumber);
  const nextLevel = levelIndex + 1 < LEVELS.length ? LEVELS[levelIndex + 1] : null;
  const handsUntilNextLevel = (levelIndex + 1) * HANDS_PER_LEVEL - hand.handNumber + 1;

  const canRaiseHere = legal?.canRaise === true && legal.minRaiseTo !== null && legal.maxRaiseTo !== null;
  const raiseMin = legal?.minRaiseTo ?? 0;
  const raiseMax = legal?.maxRaiseTo ?? 0;
  const raiseAmount = Math.min(raiseMax, Math.max(raiseMin, Math.round(raiseTarget)));
  const raiseLabel = hand.currentBet === 0 ? '下注到' : '加注到';
  const callLabel = legal && legal.callAmount < legal.toCall ? `全下跟注 ${legal.callAmount}` : `跟注 ${legal?.callAmount ?? 0}`;

  function raiseTo(fraction: number) {
    if (!legal || !canRaiseHere) return;
    const target = hand.currentBet + Math.round((pot + legal.toCall) * fraction);
    setRaiseTarget(Math.min(legal.maxRaiseTo ?? raiseMax, Math.max(legal.minRaiseTo ?? raiseMin, target)));
  }

  function sizeRaiseTo(target: number) {
    if (!legal) return;
    setRaiseTarget(Math.min(legal.maxRaiseTo ?? raiseMax, Math.max(legal.minRaiseTo ?? raiseMin, Math.round(target))));
  }

  function submitRaise() {
    if (!legal || !canRaiseHere) return;
    actByHero({ type: hand.currentBet === 0 ? 'bet' : 'raise', amount: raiseAmount });
  }

  const shownLog = hand.log.slice(-14);
  const resultText = hand.result
    ? hand.result.winners
        .map((winner) => {
          const name = hand.players.find((player) => player.id === winner.playerId)?.name ?? winner.playerId;
          return `${name} +${winner.amount}${winner.handName ? `（${winner.handName}）` : ''}`;
        })
        .join(' · ')
    : '';

  return (
    <section className="battle" aria-label="6-max MTT AI 对战">
      <div className="battle-topline">
        <div>
          <div className="eyebrow">AI 对战 · 6-max MTT</div>
          <h2 id="battle-title">第 {hand.handNumber} 手</h2>
        </div>
        <div className="battle-meta">
          <span>
            盲注 <strong>{smallBlindSize(hand.bigBlind)}/{hand.bigBlind}</strong>
          </span>
          <span>
            级别 <strong>{levelIndex + 1}/{LEVELS.length}</strong>
          </span>
          <span>
            剩余 <strong>{aliveCount}/6</strong>
          </span>
          <span>
            你的筹码 <strong>{hero?.stack ?? 0}</strong>
          </span>
        </div>
      </div>

      <div className="battle-layout">
        <div className="table-panel">
          <div className={`poker-table${heroTurn ? ' is-hero-turn' : ''}`}>
            <div className="table-rim" />
            <div className="table-center">
              <div className="table-pot">
                <span>当前底池</span>
                <strong>{pot}</strong>
              </div>
              <div className="table-board" aria-label="公共牌">
                {Array.from({ length: 5 }, (_, index) => (
                  <PlayingCard key={index} card={hand.board[index]} size="md" />
                ))}
              </div>
              <div className="table-street">{STREET_NAMES[hand.street]}</div>
              {hand.complete && hand.result && <div className="table-result">{resultText}</div>}
            </div>

            {hand.players.map((player, index) => {
              const isActor = !hand.complete && hand.currentPlayerIndex === index;
              const showCards =
                player.isHero || (hand.complete && hand.result?.showdown === true && player.status !== 'folded');
              const position = positionForSeat(hand, index);
              return (
                <div
                  key={player.id}
                  className={`player-pod seat-pos-${index}${player.isHero ? ' is-hero' : ''}${
                    isActor ? ' is-actor' : ''
                  }${player.status === 'folded' ? ' is-folded' : ''}${player.status === 'out' ? ' is-out' : ''}${
                    player.status === 'allin' ? ' is-allin' : ''
                  }`}
                >
                  <div className="pod-topline">
                    <span className="pod-avatar">{player.isHero ? '你' : index}</span>
                    <div className="pod-name-block">
                      <strong>{player.name}</strong>
                      <span className="pod-position">{player.status === 'out' ? '—' : position}</span>
                    </div>
                    {hand.buttonIndex === index && <span className="dealer-button">D</span>}
                  </div>

                  {player.status !== 'out' && player.hole.length > 0 && (
                    <div className="pod-cards">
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

                  <div className="pod-bottomline">
                    <span className="pod-stack">{player.status === 'out' ? '出局' : `${player.stack} 筹码`}</span>
                    {player.bet > 0 && <span className="pod-bet">下注 {player.bet}</span>}
                    {player.status === 'allin' && <span className="pod-allin">全下</span>}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="battle-action-bar">
            {hand.complete ? (
              <div className="hand-end">
                <div>
                  <strong>
                    {heroOut ? '你已出局' : champion ? '你赢得了锦标赛' : `${STREET_NAMES[hand.street]}结束`}
                  </strong>
                  <p className="muted">
                    {heroOut
                      ? `剩余 ${aliveCount} 名选手。`
                      : champion
                        ? '最终筹码全部集中到你手中。'
                        : resultText || '本手结束。'}
                  </p>
                  <div className={`history-save-note${session.saveStatus === 'error' ? ' is-error' : ''}`}>
                    <span role="status">
                      {session.saveStatus === 'saved'
                        ? '已保存到牌局历史，可在“牌局历史”中回放。'
                        : session.saveStatus === 'error'
                          ? `牌局历史保存失败：${session.saveError ?? '未知错误'}`
                          : '正在保存到牌局历史…'}
                    </span>
                    {session.saveStatus === 'error' && (
                      <button
                        type="button"
                        className="btn btn-tiny history-retry"
                        onClick={() => setSaveAttempt((attempt) => attempt + 1)}
                      >
                        重试保存
                      </button>
                    )}
                  </div>
                </div>
                {!heroOut && !champion && (
                  <button type="button" className="btn btn-primary" onClick={dealNextHand}>
                    下一手 →
                  </button>
                )}
                {(heroOut || champion) && (
                  <button type="button" className="btn btn-primary" onClick={startNewGame}>
                    开始新比赛
                  </button>
                )}
              </div>
            ) : heroTurn && legal ? (
              <div className="hero-action-shell">
                <div className="action-title">轮到你行动</div>
                <div className="action-row battle-actions">
                  {legal.canCheck ? (
                    <button type="button" className="btn btn-ghost" onClick={() => actByHero({ type: 'check' })}>
                      过牌
                    </button>
                  ) : (
                    <>
                      <button type="button" className="btn btn-ghost" onClick={() => actByHero({ type: 'fold' })}>
                        弃牌
                      </button>
                      <button type="button" className="btn btn-primary" onClick={() => actByHero({ type: 'call' })}>
                        {callLabel}
                      </button>
                    </>
                  )}
                </div>

                {canRaiseHere && (
                  <div className="raise-panel">
                    <div className="raise-headline">
                      <span>{raiseLabel}</span>
                      <strong>{raiseAmount}</strong>
                    </div>
                    <input
                      type="range"
                      min={raiseMin}
                      max={raiseMax}
                      step={1}
                      value={raiseAmount}
                      aria-label={raiseLabel}
                      onChange={(event) => setRaiseTarget(Number(event.target.value))}
                    />
                    <div className="sizing-row">
                      <button type="button" className="btn btn-tiny" onClick={() => sizeRaiseTo(raiseMin)}>
                        最小
                      </button>
                      <button type="button" className="btn btn-tiny" onClick={() => raiseTo(0.5)}>
                        ½ 池
                      </button>
                      <button type="button" className="btn btn-tiny" onClick={() => raiseTo(0.75)}>
                        ¾ 池
                      </button>
                      <button type="button" className="btn btn-tiny" onClick={() => raiseTo(1)}>
                        池
                      </button>
                      <button type="button" className="btn btn-tiny" onClick={() => sizeRaiseTo(raiseMax)}>
                        全下
                      </button>
                    </div>
                    <button type="button" className="btn btn-primary raise-submit" onClick={submitRaise}>
                      {raiseLabel} {raiseAmount}
                    </button>
                    <span className="sizing-hint">目标为当前街的累计下注额；全下为 {raiseMax}。</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="waiting-opponent">
                <span className="thinking-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                AI 正在行动…
              </div>
            )}

            {error && (
              <p className="error-text" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>

        <aside className="battle-sidebar">
          <div className="panel-inset sidebar-card">
            <div className="eyebrow">锦标赛</div>
            <div className="sidebar-stat">
              <span>当前级别</span>
              <strong>第 {levelIndex + 1} 级</strong>
            </div>
            <div className="sidebar-stat">
              <span>当前盲注</span>
              <strong>
                {smallBlindSize(hand.bigBlind)}/{hand.bigBlind}
              </strong>
            </div>
            {nextLevel !== null && (
              <div className="sidebar-stat">
                <span>下一级别</span>
                <strong>
                  {smallBlindSize(nextLevel)}/{nextLevel}
                </strong>
              </div>
            )}
            {nextLevel !== null && (
              <p className="muted sidebar-note">
                {handsUntilNextLevel <= 0 ? '本手结束后升级' : `再过 ${handsUntilNextLevel} 手升级`}
              </p>
            )}
            <button type="button" className="btn btn-ghost btn-small restart-button" onClick={startNewGame}>
              重新开始
            </button>
          </div>

          <div className="panel-inset sidebar-card log-card">
            <div className="eyebrow">行动记录</div>
            <div className="log-list">
              {shownLog.map((entry, index) => (
                <div key={`${index}-${entry.text}`} className={`log-entry log-${entry.kind}`}>
                  {entry.text}
                </div>
              ))}
            </div>
          </div>

          <p className="fine-print battle-fine-print">
            AI 是阶段一启发式：翻前查范围表，翻后用对随机牌的胜率与底池赔率；它不会像真实 solver 那样按范围迭代求解，所以请不要把
            AI 的每条线都当作 GTO 标准答案。
          </p>
        </aside>
      </div>
    </section>
  );
}
