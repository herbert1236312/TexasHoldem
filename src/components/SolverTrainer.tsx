import { useEffect, useRef, useState } from 'react';
import type { Card } from '../lib/cards';
import { handClass, parseCard } from '../lib/cards';
import { buildSpotToml, SOLVER_SPOTS } from '../solver/spots';
import { PlayingCard } from './PlayingCard';
import { StatStrip } from './StatStrip';

interface SolverAction {
  label: string;
  text: string;
  amount_to: number | null;
  percent_of_pot: number | null;
  child: number;
}

interface RootNode {
  id: number;
  kind: string;
  player: number;
  street: string;
  board: string[];
  pot: number;
  stacks: [number, number];
  actions: SolverAction[];
}

interface SolverCombo {
  cards: string;
  index: number;
  weight: number;
}

interface SolverMeta {
  iterations: number;
  wall_seconds: number;
  exploitability_chips: number;
  exploitability_pct_of_pot: number;
  node_count: number;
  root_combos: [number, number];
  street: string;
  starting_pot: number;
  effective_stack: number;
}

interface TreeStats {
  boards: number;
  root_combos: [number, number];
  nodes: { decision: number; chance: number; fold: number; showdown: number; total: number };
  solver_storage_bytes: number;
  solution_strategy_bytes: number;
  total_bytes: number;
}

interface RootEvs {
  zero_sum: [number, number];
  pot_share: [number, number];
}

interface SolverSolution {
  meta: SolverMeta;
  root: RootNode;
  oopCombos: SolverCombo[];
  ipCombos: SolverCombo[];
  strategy: number[];
  rootEvs: RootEvs;
  wallMs: number;
}

type WorkerReply =
  | { id: number; kind: 'stats'; stats: TreeStats }
  | { id: number; kind: 'progress'; iter: number; chips: number; pct: number }
  | ({ id: number } & SolverSolution & { kind: 'done' })
  | { id: number; kind: 'error'; message: string };

type Status = 'idle' | 'solving' | 'done' | 'error';

interface Drill {
  comboIndex: number;
  choice: number | null;
}

interface DrillStats {
  hands: number;
  best: number;
  inRange: number;
}

const EMPTY_DRILL_STATS: DrillStats = { hands: 0, best: 0, inRange: 0 };
const RANGE_TOLERANCE = 0.005;

function chips(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function frequencyPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function wallTime(seconds: number): string {
  if (seconds < 0.01) return '<0.01s';
  if (seconds < 10) return `${seconds.toFixed(2)}s`;
  return `${seconds.toFixed(1)}s`;
}

function bytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function actionText(action: SolverAction): string {
  switch (action.label) {
    case 'check':
      return '过牌';
    case 'fold':
      return '弃牌';
    case 'call':
      return '跟注';
    case 'bet':
      return `下注至 ${chips(action.amount_to ?? 0)}`;
    case 'raise':
      return `加注至 ${chips(action.amount_to ?? 0)}`;
    case 'allin':
      return '全下';
    default:
      return action.text;
  }
}

function streetName(street: string): string {
  if (street === 'turn') return '转牌';
  if (street === 'river') return '河牌';
  if (street === 'flop') return '翻牌';
  return street;
}

export function SolverTrainer() {
  const [spotId, setSpotId] = useState(SOLVER_SPOTS[0].id);
  const [status, setStatus] = useState<Status>('idle');
  const [stats, setStats] = useState<TreeStats | null>(null);
  const [solution, setSolution] = useState<SolverSolution | null>(null);
  const [progress, setProgress] = useState<{ iter: number; pct: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drill, setDrill] = useState<Drill | null>(null);
  const [drillStats, setDrillStats] = useState<DrillStats>(EMPTY_DRILL_STATS);

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const spot = SOLVER_SPOTS.find((candidate) => candidate.id === spotId) ?? SOLVER_SPOTS[0];
  const busy = status === 'solving';

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  function selectSpot(nextId: string) {
    if (busy || nextId === spotId) return;
    setSpotId(nextId);
    setStatus('idle');
    setStats(null);
    setSolution(null);
    setProgress(null);
    setError(null);
    setDrill(null);
    setDrillStats(EMPTY_DRILL_STATS);
  }

  function beginDrill(oopCombos: SolverCombo[]) {
    if (oopCombos.length === 0) {
      setDrill(null);
      return;
    }
    setDrill({ comboIndex: Math.floor(Math.random() * oopCombos.length), choice: null });
    setDrillStats(EMPTY_DRILL_STATS);
  }

  function startSolve() {
    if (!spot) return;
    if (typeof Worker === 'undefined') {
      setStatus('error');
      setError('当前浏览器环境不支持 Web Worker，无法运行本地求解器。');
      return;
    }

    if (!workerRef.current) {
      try {
        workerRef.current = new Worker('/solver/worker.js', { type: 'module' });
      } catch (caught) {
        setStatus('error');
        setError(caught instanceof Error ? caught.message : String(caught));
        return;
      }
    }

    const worker = workerRef.current;
    const requestId = ++requestIdRef.current;
    setStatus('solving');
    setStats(null);
    setSolution(null);
    setProgress(null);
    setError(null);
    setDrill(null);
    setDrillStats(EMPTY_DRILL_STATS);

    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const message = event.data;
      if (!message || message.id !== requestId) return;

      if (message.kind === 'stats') {
        setStats(message.stats);
        return;
      }
      if (message.kind === 'progress') {
        setProgress({ iter: message.iter, pct: message.pct });
        return;
      }
      if (message.kind === 'error') {
        setStatus('error');
        setError(message.message);
        return;
      }

      const nextSolution: SolverSolution = {
        meta: message.meta,
        root: message.root,
        oopCombos: message.oopCombos,
        ipCombos: message.ipCombos,
        strategy: message.strategy,
        rootEvs: message.rootEvs,
        wallMs: message.wallMs,
      };
      setSolution(nextSolution);
      setStatus('done');
      setProgress(null);
      beginDrill(message.oopCombos);
    };

    worker.onerror = (event) => {
      setStatus('error');
      setError(event.message || '求解 Worker 启动失败。');
      worker.terminate();
      if (workerRef.current === worker) workerRef.current = null;
    };

    worker.postMessage({
      id: requestId,
      kind: 'solve',
      toml: buildSpotToml(spot),
      maxIterations: spot.maxIterations,
      targetPct: spot.targetPct,
      reportEvery: spot.reportEvery,
    });
  }

  function nextHand() {
    if (!solution || !drill || solution.oopCombos.length === 0) return;
    const count = solution.oopCombos.length;
    let nextIndex = drill.comboIndex;
    if (count > 1) {
      while (nextIndex === drill.comboIndex) {
        nextIndex = Math.floor(Math.random() * count);
      }
    }
    setDrill({ comboIndex: nextIndex, choice: null });
  }

  function chooseAction(actionIndex: number) {
    if (!solution || !drill || drill.choice !== null) return;
    const comboCount = solution.oopCombos.length;
    const frequencies = solution.root.actions.map(
      (_, index) => solution.strategy[index * comboCount + drill.comboIndex] ?? 0,
    );
    const chosen = frequencies[actionIndex] ?? 0;
    const best = Math.max(...frequencies);
    setDrill({ ...drill, choice: actionIndex });
    setDrillStats((previous) => ({
      hands: previous.hands + 1,
      best: previous.best + (chosen >= best - RANGE_TOLERANCE ? 1 : 0),
      inRange: previous.inRange + (chosen > RANGE_TOLERANCE ? 1 : 0),
    }));
  }

  const statusLabel =
    status === 'idle' ? '待求解' : status === 'solving' ? '求解中' : status === 'done' ? '已收敛' : '出错';

  const oopCombos = solution?.oopCombos ?? [];
  const oopCount = oopCombos.length;
  const rootActions = solution?.root.actions ?? [];
  const frequencies =
    solution && drill
      ? rootActions.map(
          (_, actionIndex) =>
            solution.strategy[actionIndex * oopCount + drill.comboIndex] ?? 0,
        )
      : [];
  const chosenFrequency = drill && drill.choice !== null ? (frequencies[drill.choice] ?? 0) : 0;
  const maxFrequency = frequencies.length > 0 ? Math.max(...frequencies) : 0;

  let feedbackTone = 'correct';
  let feedbackTitle = '';
  let feedbackLine = '';
  if (solution && drill && drill.choice !== null) {
    const chosenAction = rootActions[drill.choice];
    const chosenText = chosenAction ? actionText(chosenAction) : '';
    const strategyText = rootActions
      .map((action, index) => `${actionText(action)} ${frequencyPercent(frequencies[index] ?? 0)}`)
      .join('、');
    const inRange = chosenFrequency > RANGE_TOLERANCE;
    if (!inRange) {
      feedbackTone = 'wrong';
      feedbackTitle = '不在根节点策略中';
      feedbackLine = `你选了${chosenText}。这手牌的均衡频率是：${strategyText}。`;
    } else if (chosenFrequency >= maxFrequency - RANGE_TOLERANCE) {
      feedbackTitle = '最高频率动作';
      feedbackLine = `你选了${chosenText}。这手牌的均衡频率是：${strategyText}。`;
    } else {
      feedbackTone = 'mixed';
      feedbackTitle = '混合策略的一部分';
      feedbackLine = `你选了${chosenText}。这是低频但仍在策略内的动作；完整频率是：${strategyText}。`;
    }
  }

  const overallFrequencies = solution
    ? rootActions.map((_, actionIndex) => {
        const total = oopCombos.reduce(
          (sum, _, comboIndex) =>
            sum + (solution.strategy[actionIndex * oopCount + comboIndex] ?? 0),
          0,
        );
        return total / oopCount;
      })
    : [];

  let drillCards: [Card, Card] | null = null;
  if (solution && drill) {
    const raw = solution.oopCombos[drill.comboIndex]?.cards;
    if (raw && raw.length === 4) {
      drillCards = [parseCard(raw.slice(0, 2)), parseCard(raw.slice(2, 4))];
    }
  }

  const boardCards = (solution?.root.board ?? spot.board.split(' ')).map(parseCard);
  const progressWidth = progress
    ? Math.min(100, (progress.iter / spot.maxIterations) * 100)
    : 0;

  return (
    <section className="panel practice solver" aria-labelledby="solver-title">
      <div className="practice-header">
        <div>
          <div className="eyebrow">SOLVER 练习 · 浏览器本地求解</div>
          <h2 id="solver-title">用真实求解器校正直觉</h2>
          <p className="muted">
            在 Web Worker 中运行 ucsandman/postflop 的 DCFR 求解器，从根节点观察范围整体策略与单手牌的混合频率。
          </p>
        </div>
        <StatStrip
          items={[
            { label: '状态', value: statusLabel },
            {
              label: '根节点组合',
              value: stats ? `${stats.root_combos[0]} / ${stats.root_combos[1]}` : '—',
            },
            { label: '目标可剥削性', value: `≤ ${spot.targetPct}% 底池` },
          ]}
        />
      </div>

      <div className="solver-layout">
        <aside className="solver-sidebar">
          <div className="control">
            <span className="control-label">选择求解场景</span>
            <div className="solver-spot-list" role="group" aria-label="求解场景">
              {SOLVER_SPOTS.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  className={`solver-spot${candidate.id === spot.id ? ' is-active' : ''}`}
                  onClick={() => selectSpot(candidate.id)}
                  disabled={busy}
                  aria-pressed={candidate.id === spot.id}
                >
                  <span className="solver-spot-badge">{candidate.badge}</span>
                  <span className="solver-spot-name">{candidate.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="panel-inset solver-brief">
            <div className="solver-brief-head">
              <div>
                <span className="solver-step-label">当前场景</span>
                <h3>{spot.name}</h3>
              </div>
              <div className="solver-mini-board" aria-label={`公共牌 ${spot.board}`}>
                {boardCards.map((card, index) => (
                  <PlayingCard key={`${card.rank}${card.suit}-${index}`} card={card} size="sm" />
                ))}
              </div>
            </div>
            <p className="muted">{spot.description}</p>
            <dl className="solver-conditions">
              <div>
                <dt>街道</dt>
                <dd>{streetName(spot.street)}</dd>
              </div>
              <div>
                <dt>底池</dt>
                <dd>{chips(spot.pot)}</dd>
              </div>
              <div>
                <dt>有效筹码</dt>
                <dd>{chips(spot.stack)}</dd>
              </div>
              <div>
                <dt>来源</dt>
                <dd>{spot.source}</dd>
              </div>
            </dl>
            <div className="solver-ranges">
              <p>
                <strong>OOP</strong>
                <code>{spot.oopRange}</code>
              </p>
              <p>
                <strong>IP</strong>
                <code>{spot.ipRange}</code>
              </p>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-lg solver-run"
            onClick={startSolve}
            disabled={busy}
          >
            {status === 'solving'
              ? '求解中…'
              : status === 'error'
                ? '重试求解'
                : solution
                  ? '重新求解'
                  : '开始求解'}
          </button>
          <p className="fine-print">
            求解器：ucsandman/postflop（MIT）。单挑后翻牌、chipEV；不含 ICM，也不是翻前解。首次求解会加载约 0.9 MB 的 WASM。
          </p>
        </aside>

        <div className="solver-main" aria-live="polite">
          {status === 'idle' && !solution && (
            <div className="panel-inset solver-empty">
              <div className="solver-empty-mark" aria-hidden="true">
                ♟
              </div>
              <h3>选择场景，然后开始求解</h3>
              <p className="muted">
                左侧是四个单挑后翻牌场景。点击“开始求解”后，求解器会先计算博弈树规模，再用向量 DCFR 收敛；所有计算都在你的浏览器本地完成。
              </p>
              <ol className="solver-steps">
                <li>先看左侧的牌面、范围和下注尺度。</li>
                <li>求解完成后，观察 OOP 根节点的范围整体策略。</li>
                <li>随机抽一手 OOP 的牌，先选动作，再对照该组合的均衡频率。</li>
              </ol>
            </div>
          )}

          {status === 'solving' && (
            <div className="panel-inset solver-progress-panel">
              <div className="solver-progress-head">
                <span className="solver-step-label">求解中</span>
                <span className="solver-progress-count">
                  {progress ? `迭代 ${progress.iter} / ${spot.maxIterations}` : '构建博弈树…'}
                </span>
              </div>
              <div
                className="solver-progress-track"
                role="progressbar"
                aria-label="求解进度"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progressWidth)}
              >
                <div className="solver-progress-fill" style={{ width: `${progressWidth}%` }} />
              </div>
              <p className="muted solver-progress-note">
                当前可剥削性：{progress ? `${progress.pct.toFixed(3)}% 底池` : '—'}；目标 ≤ {spot.targetPct}% 底池。
              </p>
              {stats && (
                <dl className="solver-tree-stats">
                  <div>
                    <dt>树节点</dt>
                    <dd>{stats.nodes.total}</dd>
                  </div>
                  <div>
                    <dt>OOP / IP 组合</dt>
                    <dd>
                      {stats.root_combos[0]} / {stats.root_combos[1]}
                    </dd>
                  </div>
                  <div>
                    <dt>预检内存</dt>
                    <dd>{bytes(stats.total_bytes)}</dd>
                  </div>
                </dl>
              )}
              <p className="fine-print">
                该阶段 WASM 会占满一个 Worker 线程；可以继续操作页面其他区域，但当前场景的控件会暂时锁定。
              </p>
            </div>
          )}

          {status === 'error' && (
            <div className="panel-inset solver-error">
              <div className="solver-error-mark" aria-hidden="true">
                !
              </div>
              <h3>求解器没有跑起来</h3>
              <p className="solver-error-message">{error ?? '未知错误'}</p>
              <p className="fine-print">
                请确认浏览器支持 Web Worker 与 WebAssembly，并在本地开发服务器或 HTTPS 下访问。可以点击左侧“重试求解”。
              </p>
            </div>
          )}

          {status === 'done' && solution && (
            <>
              <div className="panel-inset solver-result-head">
                <div>
                  <span className="solver-step-label">根节点 · {streetName(solution.root.street)}</span>
                  <h3>{solution.meta.iterations} 次迭代后收敛</h3>
                  <p className="muted">
                    可剥削性 {solution.meta.exploitability_pct_of_pot.toFixed(3)}% 底池 · 用时{' '}
                    {wallTime(solution.wallMs / 1000)} · {solution.meta.node_count} 个节点
                  </p>
                </div>
                <dl className="solver-result-stats">
                  <div>
                    <dt>OOP / IP 组合</dt>
                    <dd>
                      {solution.oopCombos.length} / {solution.ipCombos.length}
                    </dd>
                  </div>
                  <div>
                    <dt>OOP 范围 EV</dt>
                    <dd>{solution.rootEvs.pot_share[0].toFixed(2)} 底池份额</dd>
                  </div>
                </dl>
              </div>

              <div className="panel-inset solver-overall">
                <div className="solver-section-head">
                  <div>
                    <span className="solver-step-label">范围整体策略</span>
                    <h3>OOP 在根节点会怎么做</h3>
                  </div>
                  <span className="solver-chip">按全部 OOP 组合平均</span>
                </div>
                <div className="solver-overall-bars">
                  {rootActions.map((action, index) => (
                    <div key={`${action.label}-${index}`} className="solver-overall-row">
                      <span className="solver-overall-label">{actionText(action)}</span>
                      <div className="solver-frequency-track">
                        <div
                          className="solver-frequency-fill"
                          style={{ width: `${(overallFrequencies[index] ?? 0) * 100}%` }}
                        />
                      </div>
                      <span className="solver-overall-value">
                        {frequencyPercent(overallFrequencies[index] ?? 0)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {drill && drillCards && (
                <div className="panel-inset solver-drill">
                  <div className="solver-section-head">
                    <div>
                      <span className="solver-step-label">根节点决策练习</span>
                      <h3>现在轮到你扮演 OOP</h3>
                    </div>
                    <span className="solver-chip">随机抽一手组合</span>
                  </div>

                  <div className="solver-drill-hand">
                    <div className="solver-hand-cards" aria-label={`你的手牌 ${drillCards.map((card) => `${card.rank}${card.suit}`).join(' ')}`}>
                      {drillCards.map((card, index) => (
                        <PlayingCard key={`${card.rank}${card.suit}-${index}`} card={card} size="md" />
                      ))}
                    </div>
                    <div>
                      <p className="solver-hand-class">{handClass(drillCards)}</p>
                      <p className="muted">
                        牌面 {solution.root.board.join(' ')} · 底池 {chips(solution.root.pot)}
                      </p>
                    </div>
                    <div className="solver-drill-stats">
                      最高频率命中 {drillStats.best}/{drillStats.hands} · 策略内{' '}
                      {drillStats.inRange}/{drillStats.hands}
                    </div>
                  </div>

                  <p className="solver-question">这手牌在根节点应该采取什么动作？</p>
                  <div className="solver-actions">
                    {rootActions.map((action, index) => (
                      <button
                        key={`${action.label}-${index}`}
                        type="button"
                        className={`solver-action${drill.choice === index ? ' is-selected' : ''}`}
                        disabled={drill.choice !== null}
                        onClick={() => chooseAction(index)}
                      >
                        {actionText(action)}
                      </button>
                    ))}
                  </div>

                  {drill.choice !== null ? (
                    <>
                      <div className={`feedback solver-feedback feedback-${feedbackTone}`} role="status">
                        <div className="feedback-title">{feedbackTitle}</div>
                        <p className="feedback-line">{feedbackLine}</p>
                      </div>
                      <div className="solver-frequency-table">
                        {rootActions.map((action, index) => (
                          <div key={`${action.label}-${index}`} className="solver-frequency-row">
                            <span className="solver-frequency-label">{actionText(action)}</span>
                            <div className="solver-frequency-track">
                              <div
                                className="solver-frequency-fill"
                                style={{ width: `${(frequencies[index] ?? 0) * 100}%` }}
                              />
                            </div>
                            <span className="solver-frequency-value">
                              {frequencyPercent(frequencies[index] ?? 0)}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="action-row solver-next-row">
                        <button type="button" className="btn btn-ghost solver-next" onClick={nextHand}>
                          下一手
                        </button>
                        {chosenFrequency > 0 && chosenFrequency < maxFrequency - RANGE_TOLERANCE && (
                          <span className="solver-mix-note">
                            混合策略中每个正频率动作都是均衡的一部分；频率越高，越常采用。
                          </span>
                        )}
                      </div>
                    </>
                  ) : (
                    <p className="fine-print">
                      先选一个动作，再查看这手组合在每个动作上的均衡频率。根节点策略按具体花色组合计算，不只是牌类。
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
