import { useEffect, useMemo, useState } from 'react';
import { getStudyDrill, getStudyDrills } from '../study/client';
import type {
  DrillAction,
  DrillDeck,
  DrillHand,
  DrillSpot,
  DrillSummary,
} from '../study/types';
import { RangeMatrix } from './RangeMatrix';
import { StatStrip } from './StatStrip';

type ViewMode = 'drill' | 'range';
type LoadStatus = 'loading' | 'ready' | 'error';

const GROUP_LABELS: Record<string, string> = {
  rfi: '开池 (RFI)',
  'vs-open': '面对开池',
};

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '未知错误';
}

function formatNumber(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(digits));
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(digits);
}

function formatBB(value: number | null | undefined, digits = 1): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? `${formatNumber(value, digits)} BB`
    : '—';
}

function formatGap(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(4) : '—';
}

function formatEv(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(3) : '—';
}

function frequencyPercent(value: number): string {
  const pct = Math.min(1, Math.max(0, value)) * 100;
  if (pct === 0) return '0%';
  if (pct < 0.01) return '<0.01%';
  return `${pct.toFixed(pct >= 10 ? 1 : 2)}%`;
}

function actionText(action: DrillAction): string {
  const kind = action.kind.toLowerCase();
  const amount = typeof action.to === 'number' && Number.isFinite(action.to) ? action.to : null;
  const isAllIn = kind === 'jam' || kind === 'allin' || /all-?in/i.test(action.label);

  if (kind === 'fold') return '弃牌';
  if (kind === 'check') return '过牌';
  if (kind === 'call') return amount === null ? '跟注' : `跟注 ${formatBB(amount)}`;
  if (isAllIn) return amount === null ? '全下' : `全下 ${formatBB(amount)}`;
  if (kind === 'bet') return amount === null ? action.label : `下注 ${formatBB(amount)}`;
  if (kind === 'raise') return amount === null ? action.label : `加注到 ${formatBB(amount)}`;
  return action.label;
}

function topIndex(values: readonly number[]): number {
  let best = 0;
  for (let index = 1; index < values.length; index += 1) {
    if ((values[index] ?? 0) > (values[best] ?? 0)) best = index;
  }
  return best;
}

/** Picks a hand class with probability proportional to its combo count. */
function pickHandIndex(hands: readonly DrillHand[], previous = -1): number {
  if (hands.length === 0) return 0;

  const total = hands.reduce((sum, hand) => sum + Math.max(0, hand.combos), 0);
  let index = 0;

  if (!Number.isFinite(total) || total <= 0) {
    index = Math.floor(Math.random() * hands.length);
  } else {
    let target = Math.random() * total;
    for (let cursor = 0; cursor < hands.length; cursor += 1) {
      target -= Math.max(0, hands[cursor].combos);
      if (target < 0) {
        index = cursor;
        break;
      }
    }
  }

  if (hands.length > 1 && index === previous) index = (index + 1) % hands.length;
  return Math.min(Math.max(index, 0), hands.length - 1);
}

function bestEvOf(hand: DrillHand): number | null {
  let best: number | null = null;
  for (const ev of hand.evs) {
    if (typeof ev !== 'number' || !Number.isFinite(ev)) continue;
    if (best === null || ev > best) best = ev;
  }
  return best;
}

function deckBadge(summary: DrillSummary): string {
  return summary.id.includes('satellite') ? '卫星' : `${formatNumber(summary.stackBB)}BB`;
}

function topRangeAction(spot: DrillSpot): number {
  return topIndex(spot.actions.map((action) => action.rangeFrequency ?? 0));
}

function RetryPanel({
  title,
  message,
  hint,
  onRetry,
}: {
  title: string;
  message: string;
  hint: string;
  onRetry: () => void;
}) {
  return (
    <div className="panel-inset solver-empty">
      <div className="solver-empty-mark" aria-hidden="true">ICM</div>
      <h3>{title}</h3>
      <p className="muted">{message}</p>
      <p className="fine-print">{hint}</p>
      <div className="solver-next-row">
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          重试
        </button>
      </div>
    </div>
  );
}

function MixTable({
  spot,
  hand,
  chosenIndex = null,
}: {
  spot: DrillSpot;
  hand: DrillHand;
  chosenIndex?: number | null;
}) {
  const top = topIndex(hand.frequencies);

  return (
    <div className="icm-mix" aria-label={`${hand.hand} 的行动频率与 EV`}>
      <div className="icm-mix-head" aria-hidden="true">
        <span>动作</span>
        <span>范围条</span>
        <span>频率</span>
        <span>EV / BB等价</span>
      </div>
      {spot.actions.map((action, index) => {
        const frequency = hand.frequencies[index] ?? 0;
        const isTop = index === top;
        const isChosen = chosenIndex === index;
        return (
          <div
            key={`${action.kind}-${index}`}
            className={`icm-mix-row${isTop ? ' is-top' : ''}${isChosen ? ' is-chosen' : ''}`}
          >
            <span className="icm-mix-label">
              {actionText(action)}
              {isTop && <em>最高频</em>}
              {isChosen && <em>你的选择</em>}
            </span>
            <span className="icm-mix-bar" aria-hidden="true">
              <span
                className="icm-mix-fill"
                style={{ width: `${Math.min(100, Math.max(0, frequency * 100))}%` }}
              />
            </span>
            <span className="icm-mix-pct">{frequencyPercent(frequency)}</span>
            <span className="icm-mix-ev">{formatEv(hand.evs[index])}</span>
          </div>
        );
      })}
      <p className="fine-print icm-mix-note">
        频率是 GTOpen 的均衡混合策略；EV 为 BB 等价的终局权益变化，不是底池赢额。
      </p>
    </div>
  );
}

export function PreflopIcmTrainer() {
  const [summaries, setSummaries] = useState<DrillSummary[]>([]);
  const [listStatus, setListStatus] = useState<LoadStatus>('loading');
  const [listError, setListError] = useState<string | null>(null);
  const [listVersion, setListVersion] = useState(0);

  const [deckId, setDeckId] = useState<string | null>(null);
  const [deck, setDeck] = useState<DrillDeck | null>(null);
  const [deckStatus, setDeckStatus] = useState<LoadStatus>('loading');
  const [deckError, setDeckError] = useState<string | null>(null);
  const [deckVersion, setDeckVersion] = useState(0);

  const [spotId, setSpotId] = useState<string | null>(null);
  const [handIndex, setHandIndex] = useState(0);
  const [choice, setChoice] = useState<number | null>(null);
  const [answered, setAnswered] = useState(0);
  const [bestHits, setBestHits] = useState(0);
  const [view, setView] = useState<ViewMode>('drill');
  const [matrixAction, setMatrixAction] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setListStatus('loading');
    setListError(null);

    getStudyDrills(controller.signal)
      .then((next) => {
        setSummaries(next);
        setListStatus('ready');
        setDeckId((current) => (
          current && next.some((summary) => summary.id === current)
            ? current
            : next[0]?.id ?? null
        ));
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setListError(errorMessage(error));
        setListStatus('error');
      });

    return () => controller.abort();
  }, [listVersion]);

  useEffect(() => {
    if (!deckId) {
      setDeck(null);
      setDeckStatus('ready');
      setDeckError(null);
      return undefined;
    }

    const controller = new AbortController();
    setDeck(null);
    setDeckStatus('loading');
    setDeckError(null);

    getStudyDrill(deckId, controller.signal)
      .then((loaded) => {
        const firstSpot = loaded.spots[0];
        setDeck(loaded);
        setDeckStatus('ready');
        setSpotId(firstSpot?.id ?? null);
        setHandIndex(firstSpot ? pickHandIndex(firstSpot.hands) : 0);
        setMatrixAction(firstSpot ? topRangeAction(firstSpot) : 0);
        setChoice(null);
        setView('drill');
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setDeckError(errorMessage(error));
        setDeckStatus('error');
      });

    return () => controller.abort();
  }, [deckId, deckVersion]);

  const spot = useMemo(
    () => deck?.spots.find((candidate) => candidate.id === spotId) ?? deck?.spots[0] ?? null,
    [deck, spotId],
  );
  const hand = spot?.hands[handIndex] ?? null;
  const topAction = hand ? topIndex(hand.frequencies) : 0;

  const groups = useMemo(() => {
    const grouped = new Map<string, DrillSpot[]>();
    for (const item of deck?.spots ?? []) {
      const bucket = grouped.get(item.group);
      if (bucket) bucket.push(item);
      else grouped.set(item.group, [item]);
    }
    return Array.from(grouped, ([id, spots]) => ({ id, spots }));
  }, [deck]);

  const matrixFrequencies = useMemo(() => {
    const frequencies = new Map<string, number>();
    if (!spot) return frequencies;
    const actionIndex = Math.min(matrixAction, Math.max(0, spot.actions.length - 1));
    for (const item of spot.hands) {
      frequencies.set(item.hand, item.frequencies[actionIndex] ?? 0);
    }
    return frequencies;
  }, [spot, matrixAction]);

  const selectedRangeAction = spot
    ? Math.min(matrixAction, Math.max(0, spot.actions.length - 1))
    : 0;

  function chooseDeck(id: string) {
    if (id !== deckId) setDeckId(id);
  }

  function chooseSpot(id: string) {
    if (!deck) return;
    const next = deck.spots.find((candidate) => candidate.id === id);
    if (!next) return;
    setSpotId(id);
    setHandIndex(pickHandIndex(next.hands));
    setMatrixAction(topRangeAction(next));
    setChoice(null);
    setView('drill');
  }

  function nextHand() {
    if (!spot) return;
    setHandIndex(pickHandIndex(spot.hands, handIndex));
    setChoice(null);
  }

  function answer(index: number) {
    if (!hand || choice !== null) return;
    const frequencies = hand.frequencies;
    const highest = frequencies[topIndex(frequencies)] ?? 0;
    const selected = frequencies[index] ?? 0;

    setChoice(index);
    setAnswered((count) => count + 1);
    if (selected >= highest - 0.0001) setBestHits((count) => count + 1);
  }

  function selectRangeHand(label: string) {
    if (!spot) return;
    const index = spot.hands.findIndex((item) => item.hand === label);
    if (index >= 0) {
      setHandIndex(index);
      setChoice(null);
    }
  }

  const chosenFrequency = hand && choice !== null ? hand.frequencies[choice] ?? 0 : null;
  const highestFrequency = hand ? hand.frequencies[topAction] ?? 0 : 0;
  const tone = chosenFrequency === null
    ? null
    : chosenFrequency >= highestFrequency - 0.0001
      ? 'top'
      : chosenFrequency > 0.0001
        ? 'mixed'
        : 'low';
  const chosenEv = hand && choice !== null ? hand.evs[choice] ?? null : null;
  const bestEv = hand ? bestEvOf(hand) : null;
  const evDifference = chosenEv !== null && bestEv !== null ? bestEv - chosenEv : null;

  const headerStats = [
    { label: '牌库', value: summaries.length > 0 ? `${summaries.length} 套` : '—' },
    { label: '当前决策点', value: spot?.label ?? '—' },
    { label: '本页最高频命中', value: answered > 0 ? `${bestHits} / ${answered}` : '尚未作答' },
  ];

  const listReady = listStatus === 'ready';

  return (
    <section className="panel practice solver icm-practice" aria-labelledby="icm-title">
      <div className="practice-header">
        <div>
          <div className="eyebrow">翻前 ICM 练习 · 本地 GTOpen 牌库</div>
          <h2 id="icm-title">用 MTT 压力校正开池与防守</h2>
          <p className="muted">
            固定牌库，离线练习。每个决策点都带位置、底池、前注和 ICM 奖池；
            频率来自 GTOpen 的均衡策略，EV 使用 BB 等价单位。
          </p>
        </div>
        <StatStrip items={headerStats} />
      </div>

      {listStatus === 'loading' && (
        <div className="panel-inset solver-empty">
          <div className="solver-empty-mark" aria-hidden="true">…</div>
          <h3>正在读取翻前牌库</h3>
          <p className="muted">从本地 Study API 获取 GTOpen 预计算牌库…</p>
        </div>
      )}

      {listStatus === 'error' && (
        <RetryPanel
          title="翻前牌库读取失败"
          message={listError ?? '未知错误'}
          hint="请确认 npm run study 正在运行，并且已重启以加载翻前牌库路由。"
          onRetry={() => setListVersion((version) => version + 1)}
        />
      )}

      {listReady && summaries.length === 0 && (
        <RetryPanel
          title="还没有翻前牌库"
          message="当前 Study API 没有找到任何 GTOpen 翻前练习牌库。"
          hint="在终端运行 npm run study，并在 GTOpen 启动后执行 npm run build:drills（约 2 分钟，取决于机器）。"
          onRetry={() => setListVersion((version) => version + 1)}
        />
      )}

      {listReady && summaries.length > 0 && (
        <div className="solver-layout">
          <aside className="solver-sidebar">
            <div className="icm-panel">
              <span className="solver-step-label">牌库</span>
              <div className="solver-spot-list">
                {summaries.map((summary) => (
                  <button
                    key={summary.id}
                    type="button"
                    className={`solver-spot${summary.id === deckId ? ' is-active' : ''}`}
                    aria-pressed={summary.id === deckId}
                    onClick={() => chooseDeck(summary.id)}
                  >
                    <span className="solver-spot-badge">{deckBadge(summary)}</span>
                    <span className="solver-spot-name">{summary.title}</span>
                    <span className="icm-spot-sub">{summary.subtitle}</span>
                  </button>
                ))}
              </div>
            </div>

            {deck && spot && (
              <>
                <div className="solver-brief">
                  <div className="solver-brief-head">
                    <div>
                      <span className="solver-step-label">当前牌库</span>
                      <h3>{deck.title}</h3>
                    </div>
                    <span className="solver-chip">{deck.positions.length}-max</span>
                  </div>
                  <p className="muted">{deck.description}</p>
                  <dl className="solver-conditions">
                    <div>
                      <dt>位置</dt>
                      <dd>{spot.position}</dd>
                    </div>
                    <div>
                      <dt>底池</dt>
                      <dd>{formatBB(spot.potBB)}</dd>
                    </div>
                    <div>
                      <dt>后手</dt>
                      <dd>{formatBB(deck.stackBB)}</dd>
                    </div>
                    <div>
                      <dt>前注</dt>
                      <dd>{formatBB(deck.anteBB)}</dd>
                    </div>
                    <div className="icm-payout-item">
                      <dt>奖池（相对值）</dt>
                      <dd>{deck.payouts.join(' / ')}</dd>
                    </div>
                  </dl>
                  <p className="fine-print icm-model-note">{deck.modelNote}</p>
                  <details className="icm-notes">
                    <summary>求解来源与模型边界</summary>
                    <p>
                      GTOpen {deck.solver.version} · server level {deck.solver.serverLevel ?? '—'} ·{' '}
                      {deck.solver.iterations ?? '—'} 次迭代 · gap {formatGap(deck.solver.gapTotal)} /
                      目标 {formatGap(deck.solver.targetGap)}
                    </p>
                    <p>{deck.treeNote}</p>
                    {deck.icmNote && <p>{deck.icmNote}</p>}
                  </details>
                </div>

                <div className="icm-panel">
                  <span className="solver-step-label">决策点 · {deck.spots.length}</span>
                  {groups.map((group) => (
                    <div className="icm-spot-group" key={group.id}>
                      <span className="icm-spot-group-label">
                        {GROUP_LABELS[group.id] ?? group.id}
                      </span>
                      <div className="icm-spot-list">
                        {group.spots.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className={`icm-spot${item.id === spot?.id ? ' is-active' : ''}`}
                            aria-pressed={item.id === spot?.id}
                            onClick={() => chooseSpot(item.id)}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </aside>

          <div className="solver-main">
            {deckStatus === 'loading' && (
              <div className="panel-inset solver-empty">
                <div className="solver-empty-mark" aria-hidden="true">…</div>
                <h3>正在读取牌库</h3>
                <p className="muted">读取 {summaries.find((summary) => summary.id === deckId)?.title ?? '牌库'}…</p>
              </div>
            )}

            {deckStatus === 'error' && (
              <RetryPanel
                title="牌库读取失败"
                message={deckError ?? '未知错误'}
                hint="请稍后重试；如果 Study API 正在重启，等待片刻即可。"
                onRetry={() => setDeckVersion((version) => version + 1)}
              />
            )}

            {deckStatus === 'ready' && !deck && (
              <div className="panel-inset solver-empty">
                <div className="solver-empty-mark" aria-hidden="true">ICM</div>
                <h3>选择一个牌库开始</h3>
                <p className="muted">左侧牌库会载入固定的翻前 ICM 练习。</p>
              </div>
            )}

            {deckStatus === 'ready' && deck && !spot && (
              <div className="panel-inset solver-empty">
                <div className="solver-empty-mark" aria-hidden="true">ICM</div>
                <h3>这个牌库还没有决策点</h3>
                <p className="muted">重新生成牌库后再试。</p>
              </div>
            )}

            {deckStatus === 'ready' && deck && spot && (
              <>
                <div className="panel-inset icm-head">
                  <div>
                    <span className="solver-step-label">当前决策点</span>
                    <h3>{spot.label}</h3>
                    <p className="muted">
                      {spot.position} · 底池 {formatBB(spot.potBB)} · {deck.title}
                    </p>
                  </div>
                  <div className="segmented" role="group" aria-label="练习方式">
                    <button
                      type="button"
                      className={view === 'drill' ? 'is-active' : ''}
                      aria-pressed={view === 'drill'}
                      onClick={() => setView('drill')}
                    >
                      做题
                    </button>
                    <button
                      type="button"
                      className={view === 'range' ? 'is-active' : ''}
                      aria-pressed={view === 'range'}
                      onClick={() => setView('range')}
                    >
                      范围表
                    </button>
                  </div>
                </div>

                {view === 'drill' && hand && (
                  <div className="panel-inset solver-drill icm-drill">
                    <div className="solver-section-head">
                      <div>
                        <span className="solver-step-label">随机抽手牌</span>
                        <h3>这手牌在这里应该怎么行动？</h3>
                      </div>
                      <button type="button" className="btn btn-ghost btn-small" onClick={nextHand}>
                        换一手
                      </button>
                    </div>

                    <div className="solver-drill-hand">
                      <div>
                        <div className="solver-hand-class">{hand.hand}</div>
                        <span className="fine-print">{hand.combos} 个具体组合 · {spot.position}</span>
                      </div>
                      <span className="solver-chip">{deck.title}</span>
                    </div>

                    <div className="solver-actions" role="group" aria-label="选择行动">
                      {spot.actions.map((action, index) => (
                        <button
                          key={`${action.kind}-${index}`}
                          type="button"
                          className={`solver-action${choice === index ? ' is-selected' : ''}`}
                          aria-pressed={choice === index}
                          disabled={choice !== null}
                          onClick={() => answer(index)}
                        >
                          {actionText(action)}
                        </button>
                      ))}
                    </div>

                    {choice === null ? (
                      <p className="fine-print icm-drill-hint">
                        先选一个动作，再看这手牌的均衡混合与实际 EV。点击“范围表”可查看整个 13×13 范围。
                      </p>
                    ) : (
                      <>
                        <div
                          className={`solver-feedback icm-feedback is-${tone ?? 'low'}`}
                          role="status"
                          aria-live="polite"
                        >
                          <strong>
                            {tone === 'top'
                              ? '这是最高频动作'
                              : tone === 'mixed'
                                ? '这是混合策略的一部分'
                                : '这不是主要行动'}
                          </strong>
                          <p>
                            你选了{actionText(spot.actions[choice])}，这手牌的 GTO 频率是{' '}
                            {frequencyPercent(chosenFrequency ?? 0)}；最高频行动是{' '}
                            {actionText(spot.actions[topAction] ?? spot.actions[0])}（
                            {frequencyPercent(highestFrequency)}）。
                            {chosenEv === null
                              ? ' 这一动作没有可用的 EV 数据。'
                              : evDifference !== null && evDifference > 0.0005
                                ? ` 它的 EV 比最高 EV 低 ${evDifference.toFixed(3)} BB 等价。`
                                : ' 它的 EV 也是最高的之一。'}
                          </p>
                        </div>
                        <MixTable spot={spot} hand={hand} chosenIndex={choice} />
                        <div className="solver-next-row">
                          <button type="button" className="btn btn-primary" onClick={nextHand}>
                            下一手
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => setView('range')}
                          >
                            看完整范围表
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {view === 'range' && hand && (
                  <div className="panel-inset icm-matrix-panel">
                    <div className="solver-section-head">
                      <div>
                        <span className="solver-step-label">范围表</span>
                        <h3>{spot.position} 在当前节点的行动混合</h3>
                      </div>
                      <span className="solver-chip">{hand.hand}</span>
                    </div>

                    <div className="segmented icm-matrix-actions" role="group" aria-label="选择要查看的行动">
                      {spot.actions.map((action, index) => (
                        <button
                          key={`${action.kind}-${index}`}
                          type="button"
                          className={selectedRangeAction === index ? 'is-active' : ''}
                          aria-pressed={selectedRangeAction === index}
                          onClick={() => setMatrixAction(index)}
                        >
                          {actionText(action)}
                        </button>
                      ))}
                    </div>

                    <RangeMatrix
                      frequencies={matrixFrequencies}
                      highlight={hand.hand}
                      onSelect={selectRangeHand}
                    />
                    <p className="fine-print icm-matrix-hint">
                      亮色越深，该动作在这手牌中的频率越高。点击任意格子查看对应手牌。
                    </p>

                    <div className="icm-selected-hand">
                      <div className="solver-drill-hand">
                        <div>
                          <div className="solver-hand-class">{hand.hand}</div>
                          <span className="fine-print">{hand.combos} 个具体组合 · 当前选中</span>
                        </div>
                      </div>
                      <MixTable spot={spot} hand={hand} />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
