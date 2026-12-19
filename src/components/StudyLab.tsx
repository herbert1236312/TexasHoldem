import { useCallback, useEffect, useState } from 'react';
import { parseCard } from '../lib/cards';
import {
  cancelStudyJob,
  createStudyJob,
  getStudyHealth,
  getStudyJob,
  getStudyPresets,
  listStudyJobs,
} from '../study/client';
import type {
  StudyAction,
  StudyHealth,
  StudyJob,
  StudyJobStatus,
  StudyJobSummary,
  StudyNode,
  StudyPreset,
} from '../study/types';
import { PlayingCard } from './PlayingCard';
import { StatStrip } from './StatStrip';

type ConnectionStatus = 'loading' | 'ready' | 'error';

const STATUS_LABELS: Record<StudyJobStatus, string> = {
  queued: '排队中',
  running: '求解中',
  cancelling: '取消中',
  done: '已完成',
  failed: '失败',
  cancelled: '已取消',
};

const PHASE_LABELS: Record<string, string> = {
  queued: '排队等待',
  checking_solver: '检查求解器',
  building_tree: '构建博弈树',
  solving: '求解中',
  finalizing: '读取结果',
  done: '已完成',
  failed: '失败',
  cancelled: '已取消',
  cancelling: '正在取消',
  cache_hit: '缓存命中',
};

function isActiveStatus(status: StudyJobStatus): boolean {
  return status === 'queued' || status === 'running' || status === 'cancelling';
}

function isTerminalStatus(status: StudyJobStatus): boolean {
  return status === 'done' || status === 'failed' || status === 'cancelled';
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '未知错误';
}

function chips(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function frequencyPercent(value: number): string {
  const clamped = Math.min(1, Math.max(0, value));
  return `${(clamped * 100).toFixed(1)}%`;
}

function metricNameText(name: string): string {
  if (name === 'gap_total') return '策略间隙';
  if (name === 'exploit_pct') return '可剥削性';
  return name;
}

function metricText(name: string, value: number | null): string {
  if (value === null) return '—';
  if (name === 'gap_total') return `${value.toFixed(4)} bb`;
  if (name === 'exploit_pct') return `${value.toFixed(3)}% 底池`;
  return String(value);
}

function targetText(name: string, target: number): string {
  if (name === 'gap_total') return `${target.toFixed(2)} bb`;
  if (name === 'exploit_pct') return `${target.toFixed(2)}% 底池`;
  return String(target);
}

function phaseLabel(phase: string): string {
  return PHASE_LABELS[phase] ?? phase;
}

function actionName(action: StudyAction): string {
  const kind = action.kind.toLowerCase();
  const isAllIn = kind === 'jam' || kind === 'allin' || /all-?in/i.test(action.label);
  const amount = action.to ?? action.amount;
  if (kind === 'fold') return '弃牌';
  if (kind === 'check') return '过牌';
  if (kind === 'call') return '跟注';
  if (isAllIn) return typeof amount === 'number' ? `全下 ${chips(amount)}` : '全下';
  if (kind === 'bet') return typeof amount === 'number' ? `下注 ${chips(amount)}` : action.label;
  if (kind === 'raise') return typeof amount === 'number' ? `加注至 ${chips(amount)}` : action.label;
  return action.label;
}

function streetName(street: unknown): string {
  if (street === 0) return '翻牌';
  if (street === 1) return '转牌';
  if (street === 2) return '河牌';
  return '后翻牌';
}

function actorLabel(root: StudyNode): string | null {
  if (typeof root.actor_pos === 'string') return root.actor_pos;
  if (typeof root.actor === 'number' && Array.isArray(root.positions)) {
    const position = root.positions[root.actor];
    if (typeof position === 'string') return position;
  }
  if (typeof root.player === 'number') return `玩家 ${root.player + 1}`;
  return null;
}

function sampleHands(root: StudyNode): { combo: string; strategy: number[] }[] {
  const hands = root.players?.[0]?.hands;
  if (!Array.isArray(hands)) return [];
  return hands
    .flatMap((hand) => {
      const combo = hand.combo;
      const strategy = hand.strategy;
      if (typeof combo !== 'string' || !Array.isArray(strategy)) return [];
      const frequencies = strategy.filter((value): value is number => typeof value === 'number');
      if (frequencies.length === 0) return [];
      return [{ combo, strategy: frequencies }];
    })
    .slice(0, 6);
}

function optionSummary(preset: StudyPreset): string {
  if (preset.kind === 'preflop') {
    return `${preset.options.iterations ?? '—'} 次迭代 · 目标间隙 ${preset.options.targetGap ?? '—'} bb`;
  }
  return `${preset.options.maxIterations ?? '—'} 次迭代 · 目标可剥削性 ${preset.options.targetExploitPct ?? '—'}% 底池`;
}

function seatLabel(job: StudyJob): string {
  const seats = job.input.seats;
  if (Array.isArray(seats) && typeof seats[0] === 'string') return seats[0];
  return 'OOP';
}

function StudyResult({ job }: { job: StudyJob }) {
  if (!job.result) {
    return <p className="muted">该任务没有可展示的结果。</p>;
  }

  const { root, tree, summary } = job.result;
  const rootActions = root.actions ?? [];
  const board = root.board ?? [];
  const boardCards = board.map((card) => parseCard(card));
  const actor = actorLabel(root);
  const hasActionFrequencies = rootActions.length > 0
    && rootActions.every((action) => typeof action.freq === 'number');
  const hands = sampleHands(root);
  const targetReached = summary.metricValue !== null && summary.metricValue <= summary.target;

  const treeFacts: { label: string; value: string }[] = [];
  if (typeof tree.nodes === 'number') {
    treeFacts.push({ label: '树节点', value: tree.nodes.toLocaleString('en-US') });
  }
  if (typeof tree.action_nodes === 'number') {
    treeFacts.push({ label: '决策节点', value: tree.action_nodes.toLocaleString('en-US') });
  }
  if (typeof tree.arena_mb === 'number') {
    treeFacts.push({ label: '求解器内存', value: `${tree.arena_mb.toFixed(1)} MB` });
  }

  return (
    <>
      <div className="panel-inset solver-result-head">
        <div>
          <span className="solver-step-label">
            {job.kind === 'preflop' ? '翻前根节点' : `根节点 · ${streetName(root.street)}`}
          </span>
          <h3>{job.label}</h3>
          <p className="muted">
            {summary.iterations} 次迭代 · {metricNameText(summary.metricName)}{' '}
            {metricText(summary.metricName, summary.metricValue)} · 用时{' '}
            {summary.elapsedSeconds.toFixed(1)}s
          </p>
          <div className="study-badges">
            <span className="solver-chip">目标 ≤ {targetText(summary.metricName, summary.target)}</span>
            <span className={`solver-chip${targetReached ? ' is-good' : ''}`}>
              {targetReached ? '达到目标' : '达到迭代上限'}
            </span>
            {job.cacheHit && <span className="solver-chip">缓存命中</span>}
            {job.cacheSaved && <span className="solver-chip">已写入缓存</span>}
          </div>
        </div>
        <dl className="solver-result-stats">
          <div>
            <dt>求解器</dt>
            <dd>GTOpen {job.solver.version}</dd>
          </div>
          <div>
            <dt>根节点动作</dt>
            <dd>{rootActions.length}</dd>
          </div>
        </dl>
      </div>

      {treeFacts.length > 0 && (
        <dl className="solver-tree-stats study-tree-facts">
          {treeFacts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="panel-inset solver-overall">
        <div className="solver-section-head">
          <div>
            <span className="solver-step-label">根节点策略</span>
            <h3>{actor ? `${actor} 会怎么做` : '根节点行动'}</h3>
          </div>
          {hasActionFrequencies && <span className="solver-chip">全部范围频率</span>}
        </div>

        {rootActions.length === 0 && <p className="muted">根节点没有可展示的行动。</p>}

        {hasActionFrequencies ? (
          <div className="solver-overall-bars">
            {rootActions.map((action, index) => (
              <div key={`${action.label}-${index}`} className="solver-overall-row">
                <span className="solver-overall-label">{actionName(action)}</span>
                <div className="solver-frequency-track">
                  <div
                    className="solver-frequency-fill"
                    style={{ width: `${Math.min(1, Math.max(0, action.freq ?? 0)) * 100}%` }}
                  />
                </div>
                <span className="solver-overall-value">{frequencyPercent(action.freq ?? 0)}</span>
              </div>
            ))}
          </div>
        ) : (
          rootActions.length > 0 && (
            <div className="study-action-chips">
              {rootActions.map((action, index) => (
                <span key={`${action.label}-${index}`} className="solver-chip">
                  {actionName(action)}
                </span>
              ))}
            </div>
          )
        )}

        <p className="fine-print">
          根节点底池 {typeof root.pot === 'number' ? chips(root.pot) : '—'}。
          {!hasActionFrequencies && rootActions.length > 0
            ? ' GTOpen 在该后翻牌根节点给出的是逐组合策略；全部行动及其混合频率见下方组合示例与原始数据。'
            : ' 频率是求解器在该局面与当前模型下的策略结果，不是“正确行动”的单选答案。'}
        </p>
      </div>

      {hands.length > 0 && rootActions.length > 0 && (
        <div className="panel-inset solver-drill study-hands">
          <div className="solver-section-head">
            <div>
              <span className="solver-step-label">组合级策略</span>
              <h3>{seatLabel(job)} 的根节点混合频率</h3>
            </div>
            <span className="solver-chip">展示前 {hands.length} 手</span>
          </div>
          <div className="study-hand-list">
            {hands.map((hand) => (
              <div className="study-hand-row" key={hand.combo}>
                <strong className="study-hand-combo">{hand.combo}</strong>
                <span className="study-hand-mix">
                  {rootActions.flatMap((action, index) => {
                    const freq = hand.strategy[index];
                    if (typeof freq !== 'number') return [];
                    return [`${actionName(action)} ${frequencyPercent(freq)}`];
                  }).join(' · ')}
                </span>
              </div>
            ))}
          </div>
          <p className="fine-print">
            只展示求解器根节点中的前 {hands.length} 手具体组合；完整策略可在原始根节点数据中查看。
          </p>
        </div>
      )}

      {boardCards.length > 0 && (
        <div className="panel-inset study-board">
          <div className="solver-section-head">
            <div>
              <span className="solver-step-label">牌面</span>
              <h3>{board.join(' ')}</h3>
            </div>
          </div>
          <div className="solver-mini-board" aria-label={`公共牌 ${board.join(' ')}`}>
            {boardCards.map((card, index) => (
              <PlayingCard key={`${board[index]}-${index}`} card={card} size="sm" />
            ))}
          </div>
        </div>
      )}

      <details className="panel-inset study-raw">
        <summary>查看根节点 JSON</summary>
        <pre className="study-raw-json">{JSON.stringify(root, null, 2)}</pre>
      </details>
    </>
  );
}

export function StudyLab() {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('loading');
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [health, setHealth] = useState<StudyHealth | null>(null);
  const [presets, setPresets] = useState<StudyPreset[]>([]);
  const [presetId, setPresetId] = useState<string | null>(null);
  const [job, setJob] = useState<StudyJob | null>(null);
  const [jobSummaries, setJobSummaries] = useState<StudyJobSummary[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [jobError, setJobError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadingJobId, setLoadingJobId] = useState<string | null>(null);

  const selectedPreset = presets.find((preset) => preset.id === presetId) ?? presets[0] ?? null;
  const jobActive = job ? isActiveStatus(job.status) : false;
  const busy = submitting || jobActive;
  const gtopenReady = health?.gtopen.ok === true;
  const cancellingView = job?.status === 'cancelling' || cancelling;

  const reloadJobs = useCallback(async () => {
    try {
      setJobSummaries(await listStudyJobs(20));
    } catch {
      // 列表刷新失败不覆盖当前已展示的任务结果。
    }
  }, []);

  const refreshInfo = useCallback(async () => {
    setRefreshError(null);
    try {
      const [nextHealth, nextJobs] = await Promise.all([
        getStudyHealth(),
        listStudyJobs(20),
      ]);
      setHealth(nextHealth);
      setJobSummaries(nextJobs);
    } catch (error) {
      setRefreshError(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setConnectionStatus('loading');
    setConnectionError(null);

    (async () => {
      try {
        const [nextHealth, nextPresets] = await Promise.all([
          getStudyHealth(controller.signal),
          getStudyPresets(controller.signal),
        ]);
        if (!active) return;
        if (nextPresets.length === 0) throw new Error('本地研究服务没有返回预设。');

        let nextJobs: StudyJobSummary[] = [];
        try {
          nextJobs = await listStudyJobs(20, controller.signal);
        } catch (error) {
          if (isAbortError(error)) throw error;
        }
        if (!active) return;

        setHealth(nextHealth);
        setPresets(nextPresets);
        setPresetId((previous) => (
          previous && nextPresets.some((preset) => preset.id === previous)
            ? previous
            : nextPresets[0].id
        ));
        setJobSummaries(nextJobs);
        setConnectionStatus('ready');
      } catch (error) {
        if (!active || isAbortError(error)) return;
        setConnectionError(errorMessage(error));
        setConnectionStatus('error');
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [refreshKey]);

  useEffect(() => {
    if (!job || !isActiveStatus(job.status)) return;

    const controller = new AbortController();
    let cancelled = false;
    let timer: number | undefined;

    const poll = async () => {
      try {
        const next = await getStudyJob(job.id, controller.signal);
        if (cancelled) return;
        setJob(next);
        setPollError(null);
        if (isActiveStatus(next.status)) {
          timer = window.setTimeout(() => void poll(), 600);
        }
      } catch (error) {
        if (cancelled || isAbortError(error)) return;
        setPollError(errorMessage(error));
        timer = window.setTimeout(() => void poll(), 2000);
      }
    };

    timer = window.setTimeout(() => void poll(), 250);
    return () => {
      cancelled = true;
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [job?.id, job?.status]);

  useEffect(() => {
    if (job && isTerminalStatus(job.status)) void reloadJobs();
  }, [job?.id, job?.status, reloadJobs]);

  function selectPreset(nextId: string) {
    if (busy || nextId === presetId) return;
    setPresetId(nextId);
    setJob(null);
    setJobError(null);
    setPollError(null);
  }

  async function startJob() {
    if (!selectedPreset || busy) return;
    setSubmitting(true);
    setJobError(null);
    setPollError(null);
    try {
      const created = await createStudyJob({
        kind: selectedPreset.kind,
        input: selectedPreset.input,
        options: selectedPreset.options,
        label: selectedPreset.title,
        presetId: selectedPreset.id,
      });
      setJob(created);
      await reloadJobs();
    } catch (error) {
      setJobError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelCurrentJob() {
    if (!job || !isActiveStatus(job.status)) return;
    setCancelling(true);
    setJobError(null);
    try {
      setJob(await cancelStudyJob(job.id));
    } catch (error) {
      setJobError(errorMessage(error));
    } finally {
      setCancelling(false);
    }
  }

  async function openJob(id: string) {
    if (busy || loadingJobId) return;
    setLoadingJobId(id);
    setJobError(null);
    setPollError(null);
    try {
      const next = await getStudyJob(id);
      setJob(next);
      if (next.presetId && presets.some((preset) => preset.id === next.presetId)) {
        setPresetId(next.presetId);
      }
    } catch (error) {
      setJobError(errorMessage(error));
    } finally {
      setLoadingJobId(null);
    }
  }

  let primaryLabel = '开始求解';
  if (submitting) primaryLabel = '提交中…';
  else if (job?.status === 'queued') primaryLabel = '排队中…';
  else if (job?.status === 'running') primaryLabel = '求解中…';
  else if (job?.status === 'cancelling') primaryLabel = '正在取消…';
  else if (job?.status === 'done' || job?.status === 'cancelled') primaryLabel = '重新求解';
  else if (job?.status === 'failed') primaryLabel = '重试求解';

  const progress = job?.progress ?? null;
  const progressPercent = progress && progress.maxIterations > 0
    ? Math.min(100, (progress.iteration / progress.maxIterations) * 100)
    : 0;
  const headerItems = [
    {
      label: '研究服务',
      value: connectionStatus === 'ready'
        ? '已连接'
        : connectionStatus === 'error'
          ? '未连接'
          : '连接中…',
    },
    {
      label: 'GTOpen',
      value: health?.gtopen.ok
        ? health.gtopen.version?.version ?? '已连接'
        : health
          ? '未连接'
          : '—',
    },
    {
      label: '当前任务',
      value: job ? STATUS_LABELS[job.status] : submitting ? '提交中' : '空闲',
    },
  ];

  return (
    <section className="panel practice study" aria-labelledby="study-title">
      <div className="practice-header">
        <div>
          <div className="eyebrow">MTT 研究求解 · 本地 GTOpen 服务</div>
          <h2 id="study-title">把真实 MTT 局面交给本地求解器</h2>
          <p className="muted">
            通过本机研究服务调用 GTOpen：6-max 翻前 ICM 与 3-way 后翻牌 ICM。求解在服务端排队运行，前端提交局面、查看进度并读取根节点策略。
          </p>
        </div>
        <StatStrip items={headerItems} />
      </div>

      {connectionStatus === 'loading' && (
        <div className="panel-inset solver-empty" role="status">
          <div className="solver-empty-mark" aria-hidden="true">
            ◌
          </div>
          <h3>正在连接本地研究服务…</h3>
          <p className="muted">
            正在读取预设、服务状态与最近任务。首次访问会等待下面这条路径确认。
          </p>
        </div>
      )}

      {connectionStatus === 'error' && (
        <div className="panel-inset solver-error">
          <div className="solver-error-mark" aria-hidden="true">
            !
          </div>
          <div>
            <h3>本地研究服务没有连接</h3>
            <p className="solver-error-message">{connectionError ?? '未知错误'}</p>
            <p className="fine-print">
              请在项目根目录运行 <code>npm run study</code>。它默认连接{' '}
              <code>http://127.0.0.1:8787</code> 与 GTOpen 的{' '}
              <code>http://127.0.0.1:3737</code>；如果研究服务刚启动，等待终端显示监听地址后重试。
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setRefreshKey((key) => key + 1)}
            >
              重试连接
            </button>
          </div>
        </div>
      )}

      {connectionStatus === 'ready' && selectedPreset && (
        <div className="solver-layout">
          <aside className="solver-sidebar">
            <div className="control">
              <span className="control-label">选择研究预设</span>
              <div className="solver-spot-list" role="group" aria-label="研究预设">
                {presets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`solver-spot${preset.id === selectedPreset.id ? ' is-active' : ''}`}
                    onClick={() => selectPreset(preset.id)}
                    disabled={busy}
                    aria-pressed={preset.id === selectedPreset.id}
                  >
                    <span className="solver-spot-badge">{preset.kindLabel}</span>
                    <span className="solver-spot-name">{preset.title}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="panel-inset solver-brief">
              <div className="solver-brief-head">
                <div>
                  <span className="solver-step-label">当前预设</span>
                  <h3>{selectedPreset.title}</h3>
                </div>
                <span className="solver-chip">
                  {selectedPreset.kind === 'preflop' ? '6-max 翻前' : '3-way 后翻牌'}
                </span>
              </div>
              <p className="muted">{selectedPreset.description}</p>
              <dl className="solver-conditions">
                <div>
                  <dt>求解上限</dt>
                  <dd>{optionSummary(selectedPreset)}</dd>
                </div>
                <div>
                  <dt>求解器</dt>
                  <dd>本机 GTOpen · CPU</dd>
                </div>
              </dl>
              <ul className="study-notes">
                {selectedPreset.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </div>

            <button
              type="button"
              className="btn btn-primary btn-lg solver-run"
              onClick={() => void startJob()}
              disabled={busy || !gtopenReady}
              title={!gtopenReady ? 'GTOpen 未连接，请先启动本地求解器并刷新服务状态。' : undefined}
            >
              {primaryLabel}
            </button>

            {jobActive && (
              <button
                type="button"
                className="btn btn-ghost study-cancel"
                onClick={() => void cancelCurrentJob()}
                disabled={cancellingView}
              >
                {cancellingView ? '取消中…' : '取消任务'}
              </button>
            )}

            {!gtopenReady && (
              <p className="study-warning" role="status">
                GTOpen 尚未连接。请先启动本地求解器，然后刷新下方服务状态。
              </p>
            )}

            <p className="fine-print">
              本地 GTOpen 一次只运行一个求解；同参数再次提交会命中结果缓存。3-way 后翻牌仅支持转牌与河牌；4 人以上后翻牌不在本阶段范围。
            </p>

            <div className="panel-inset study-service-card">
              <div className="solver-section-head">
                <div>
                  <span className="solver-step-label">本地研究服务</span>
                  <h3>连接与版本</h3>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost study-refresh"
                  onClick={() => void refreshInfo()}
                >
                  刷新状态
                </button>
              </div>
              <dl className="study-service-facts">
                <div>
                  <dt>Study API</dt>
                  <dd>v{health?.service.version ?? '—'}</dd>
                </div>
                <div>
                  <dt>GTOpen</dt>
                  <dd>
                    {health?.gtopen.version
                      ? `${health.gtopen.version.version} · level ${health.gtopen.version.server_level}`
                      : '未连接'}
                  </dd>
                </div>
                <div>
                  <dt>服务地址</dt>
                  <dd>{health?.gtopen.baseUrl ?? '—'}</dd>
                </div>
              </dl>
              {refreshError && (
                <p className="study-inline-error" role="alert">
                  {refreshError}
                </p>
              )}
              <p className="fine-print">
                任务队列与最近任务保存在 Study API 进程内；重启服务后它们会清空，求解缓存仍保留在本机。
              </p>
            </div>

            <div className="panel-inset study-history-card">
              <div className="solver-section-head">
                <div>
                  <span className="solver-step-label">最近任务</span>
                  <h3>重新打开求解结果</h3>
                </div>
              </div>
              {jobSummaries.length === 0 ? (
                <p className="muted">还没有任务。选择预设并开始求解。</p>
              ) : (
                <div className="study-history" role="group" aria-label="最近任务">
                  {jobSummaries.slice(0, 8).map((summary) => (
                    <button
                      key={summary.id}
                      type="button"
                      className={`study-history-item${job?.id === summary.id ? ' is-active' : ''}`}
                      onClick={() => void openJob(summary.id)}
                      disabled={busy || loadingJobId !== null}
                    >
                      <span>{summary.label}</span>
                      <small>
                        {loadingJobId === summary.id
                          ? '读取中…'
                          : `${STATUS_LABELS[summary.status]}${summary.cacheHit ? ' · 缓存' : ''}`}
                      </small>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>

          <div className="solver-main" aria-live="polite">
            {!gtopenReady && (
              <div className="panel-inset study-warning-card">
                <div className="solver-section-head">
                  <div>
                    <span className="solver-step-label">求解器未就绪</span>
                    <h3>本地 GTOpen 没有连接</h3>
                  </div>
                </div>
                <p className="muted">
                  {health?.gtopen.error?.message ?? '研究服务无法读取 GTOpen 的版本。'}
                </p>
                <p className="fine-print">
                  启动 GTOpen 后点击左侧“刷新状态”。在这个状态下，新任务会被拒绝。
                </p>
              </div>
            )}

            {jobError && (
              <div className="panel-inset solver-error study-error" role="alert">
                <div className="solver-error-mark" aria-hidden="true">
                  !
                </div>
                <div>
                  <h3>任务没有提交成功</h3>
                  <p className="solver-error-message">{jobError}</p>
                </div>
              </div>
            )}

            {pollError && (
              <div className="panel-inset study-inline-error" role="status">
                获取任务进度失败，稍后会自动重试：{pollError}
              </div>
            )}

            {!job && !submitting && (
              <div className="panel-inset solver-empty">
                <div className="solver-empty-mark" aria-hidden="true">
                  ♞
                </div>
                <h3>选择预设，提交给本地求解器</h3>
                <p className="muted">
                  P1 先用小而真实的 MTT 局面验证服务链路：6-max 翻前 20bb ICM、3-way 转牌 ICM 和 3-way 河牌 ICM。每次只运行一个任务，其余任务排队。
                </p>
                <ol className="solver-steps">
                  <li>左侧选择预设，确认模型边界与求解上限。</li>
                  <li>点击“开始求解”，这里会显示排队、构建、求解和读取结果的状态。</li>
                  <li>完成后查看根节点行动频率、具体组合的混合策略与原始数据；相同参数再次提交会命中缓存。</li>
                </ol>
              </div>
            )}

            {job && isActiveStatus(job.status) && (
              <div className="panel-inset solver-progress-panel">
                <div className="solver-progress-head">
                  <span className="solver-step-label">{phaseLabel(job.phase)}</span>
                  <span className="solver-progress-count">
                    {progress
                      ? `迭代 ${progress.iteration} / ${progress.maxIterations}`
                      : job.status === 'queued'
                        ? '等待空闲求解器'
                        : '准备中…'}
                  </span>
                </div>
                <div
                  className="solver-progress-track"
                  role="progressbar"
                  aria-label="求解进度"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progressPercent)}
                >
                  <div
                    className="solver-progress-fill"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <p className="muted solver-progress-note">
                  {progress
                    ? `当前${metricNameText(progress.metricName)}：${metricText(progress.metricName, progress.metricValue)}；目标 ≤ ${targetText(progress.metricName, progress.target)}。`
                    : '求解器正在准备这个局面；任务进入求解阶段后这里会更新迭代与指标。'}
                </p>
                <p className="fine-print">
                  {job.label} · 已等待 {progress ? `${progress.elapsedSeconds.toFixed(0)}s` : '…'}。切到其他标签页不会取消服务端任务，可以回来后在“最近任务”中重新打开。
                </p>
              </div>
            )}

            {job?.status === 'failed' && (
              <div className="panel-inset solver-error study-error" role="alert">
                <div className="solver-error-mark" aria-hidden="true">
                  !
                </div>
                <div>
                  <h3>求解任务失败</h3>
                  <p className="solver-error-message">{job.error?.message ?? '求解器没有返回可用结果。'}</p>
                  <p className="fine-print">
                    请检查左侧 GTOpen 状态与终端日志；可以重试，或换一个较快的河牌预设验证链路。
                  </p>
                </div>
              </div>
            )}

            {job?.status === 'cancelled' && (
              <div className="panel-inset study-cancelled" role="status">
                <h3>任务已取消</h3>
                <p className="muted">这个求解没有产生结果。可以选择预设重新求解，或打开其他最近任务。</p>
              </div>
            )}

            {job?.status === 'done' && <StudyResult job={job} />}
          </div>
        </div>
      )}
    </section>
  );
}
