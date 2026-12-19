import { createHash, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { CACHE_SCHEMA_VERSION } from './store.mjs';

export const STUDY_SERVICE_VERSION = '0.1.0';

export const DEFAULT_OPTIONS = Object.freeze({
  preflop: Object.freeze({ iterations: 200, targetGap: 0.05, checkEvery: 20 }),
  postflop3: Object.freeze({ maxIterations: 100, targetExploitPct: 0.3, checkEvery: 10 }),
});

export const CAPABILITIES = Object.freeze({
  preflop: true,
  postflop3: true,
  postflopHu: true,
  maxPlayersPostflop: 3,
  preflopModel: 'coupled_deck_v1',
  note: '3-way postflop is a GTOpen beta; 4+ player postflop is not solved.',
});

const CACHE_SCHEMA = 'poker-gto-study-cache-v1';
const KINDS = new Set(['preflop', 'postflop3']);
const TERMINAL = new Set(['done', 'failed', 'cancelled']);
const KIND_LABELS = {
  preflop: '6-max 翻前 ICM',
  postflop3: '3-way 后翻牌',
};
const REQUEST_FIELDS = new Set(['kind', 'input', 'options', 'label', 'presetId']);
const MAX_JOBS_RETAINED = 200;

export class StudyError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'StudyError';
    this.status = status;
    this.code = code;
  }
}

class JobCancelled extends Error {}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isTerminalStatus(status) {
  return TERMINAL.has(status);
}

function cloneJson(value, label) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    throw new StudyError(400, 'invalid_input', `${label} 必须是可序列化为 JSON 的值。`);
  }
}

function finiteOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const result = {};
    for (const key of Object.keys(value).sort()) {
      result[key] = canonicalize(value[key]);
    }
    return result;
  }
  return value;
}

function stableStringify(value) {
  return JSON.stringify(canonicalize(value));
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

function requireFiniteNumber(value, path) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new StudyError(400, 'invalid_input', `${path} 必须是有限数字。`);
  }
}

function requirePositiveNumber(value, path) {
  requireFiniteNumber(value, path);
  if (value <= 0) {
    throw new StudyError(400, 'invalid_input', `${path} 必须是大于 0 的数字。`);
  }
}

function requireNonEmptyString(value, path) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new StudyError(400, 'invalid_input', `${path} 必须是非空字符串。`);
  }
}

function numberArray(value, path, { length, positiveOnly = false } = {}) {
  if (!Array.isArray(value)) {
    throw new StudyError(400, 'invalid_input', `${path} 必须是数组。`);
  }
  if (length !== undefined && value.length !== length) {
    throw new StudyError(400, 'invalid_input', `${path} 必须有 ${length} 项。`);
  }
  value.forEach((item, index) => {
    if (positiveOnly) requirePositiveNumber(item, `${path}[${index}]`);
    else requireFiniteNumber(item, `${path}[${index}]`);
  });
}

function validateInput(kind, input) {
  if (kind === 'preflop') {
    if (
      !Array.isArray(input.positions)
      || input.positions.length < 2
      || input.positions.length > 9
      || input.positions.some((position) => typeof position !== 'string' || !position.trim())
    ) {
      throw new StudyError(400, 'invalid_input', 'input.positions 必须是 2-9 个非空位置名。');
    }
    requirePositiveNumber(input.stack, 'input.stack');
    numberArray(input.posts, 'input.posts', { length: input.positions.length });
    numberArray(input.open_raises, 'input.open_raises', { positiveOnly: true });
    if (!input.open_raises.length) {
      throw new StudyError(400, 'invalid_input', 'input.open_raises 至少要有 1 项。');
    }
    numberArray(input.raise_mults, 'input.raise_mults', { positiveOnly: true });
    if (!input.raise_mults.length) {
      throw new StudyError(400, 'invalid_input', 'input.raise_mults 至少要有 1 项。');
    }
  } else if (kind === 'postflop3') {
    requireNonEmptyString(input.board, 'input.board');
    if (
      !Array.isArray(input.ranges)
      || input.ranges.length !== 3
      || input.ranges.some((range) => typeof range !== 'string' || !range.trim())
    ) {
      throw new StudyError(400, 'invalid_input', 'input.ranges 必须正好包含 3 个非空范围字符串。');
    }
    requirePositiveNumber(input.starting_pot, 'input.starting_pot');
    numberArray(input.stacks, 'input.stacks', { length: 3, positiveOnly: true });
    if (!Array.isArray(input.sizes) || input.sizes.length < 1) {
      throw new StudyError(400, 'invalid_input', 'input.sizes 至少要有 1 行。');
    }
  } else {
    throw new StudyError(400, 'invalid_kind', `不支持的求解类型：${kind}`);
  }
}

function validateOptions(kind, rawOptions) {
  const defaults = DEFAULT_OPTIONS[kind];
  if (rawOptions === undefined || rawOptions === null) return { ...defaults };
  if (!isPlainObject(rawOptions)) {
    throw new StudyError(400, 'invalid_options', 'options 必须是对象。');
  }

  const options = { ...defaults };
  for (const [key, value] of Object.entries(rawOptions)) {
    if (!(key in defaults)) {
      throw new StudyError(400, 'invalid_options', `不支持的 option：${key}`);
    }
    options[key] = value;
  }

  if (kind === 'preflop') {
    if (!Number.isInteger(options.iterations) || options.iterations < 1 || options.iterations > 100_000) {
      throw new StudyError(400, 'invalid_options', 'options.iterations 必须是 1-100000 的整数。');
    }
    if (!Number.isInteger(options.checkEvery) || options.checkEvery < 1 || options.checkEvery > 10_000) {
      throw new StudyError(400, 'invalid_options', 'options.checkEvery 必须是 1-10000 的整数。');
    }
    requirePositiveNumber(options.targetGap, 'options.targetGap');
  } else {
    if (!Number.isInteger(options.maxIterations) || options.maxIterations < 1 || options.maxIterations > 100_000) {
      throw new StudyError(400, 'invalid_options', 'options.maxIterations 必须是 1-100000 的整数。');
    }
    if (!Number.isInteger(options.checkEvery) || options.checkEvery < 1 || options.checkEvery > 10_000) {
      throw new StudyError(400, 'invalid_options', 'options.checkEvery 必须是 1-10000 的整数。');
    }
    requirePositiveNumber(options.targetExploitPct, 'options.targetExploitPct');
  }
  return options;
}

function normalizeRequest(payload) {
  if (!isPlainObject(payload)) {
    throw new StudyError(400, 'invalid_request', '请求体必须是 JSON 对象。');
  }
  for (const key of Object.keys(payload)) {
    if (!REQUEST_FIELDS.has(key)) {
      throw new StudyError(400, 'invalid_request', `不支持的字段：${key}`);
    }
  }
  if (!KINDS.has(payload.kind)) {
    throw new StudyError(400, 'invalid_kind', 'kind 必须是 preflop 或 postflop3。');
  }
  if (!isPlainObject(payload.input)) {
    throw new StudyError(400, 'invalid_input', 'input 必须是 JSON 对象。');
  }

  const input = cloneJson(payload.input, 'input');
  validateInput(payload.kind, input);
  const options = validateOptions(payload.kind, payload.options);

  let label = KIND_LABELS[payload.kind];
  if (payload.label !== undefined && payload.label !== null) {
    if (typeof payload.label !== 'string') {
      throw new StudyError(400, 'invalid_request', 'label 必须是字符串。');
    }
    if (payload.label.trim()) label = payload.label.trim();
    if (label.length > 120) {
      throw new StudyError(400, 'invalid_request', 'label 不能超过 120 个字符。');
    }
  }

  let presetId = null;
  if (payload.presetId !== undefined && payload.presetId !== null) {
    if (typeof payload.presetId !== 'string') {
      throw new StudyError(400, 'invalid_request', 'presetId 必须是字符串。');
    }
    if (payload.presetId.length > 80) {
      throw new StudyError(400, 'invalid_request', 'presetId 不能超过 80 个字符。');
    }
    presetId = payload.presetId || null;
  }

  return {
    kind: payload.kind,
    input,
    options,
    label,
    presetId,
  };
}

function validateVersion(version) {
  if (
    !isPlainObject(version)
    || typeof version.version !== 'string'
    || !version.version
    || typeof version.server_level !== 'number'
    || !Number.isFinite(version.server_level)
  ) {
    throw new StudyError(503, 'gtopen_invalid_version', 'GTOpen /api/version 返回了无法识别的版本信息。');
  }
}

function solverFingerprint(version) {
  return {
    version: version.version,
    server_level: version.server_level,
    date: version.date ?? null,
    commit: version.commit ?? null,
  };
}

function buildCacheKey(request, version) {
  return sha256(stableStringify({
    schema: CACHE_SCHEMA,
    adapterVersion: STUDY_SERVICE_VERSION,
    solver: solverFingerprint(version),
    kind: request.kind,
    input: request.input,
    options: request.options,
  }));
}

function errorPayload(error) {
  if (error instanceof StudyError) {
    return { code: error.code, message: error.message };
  }
  if (error && typeof error.code === 'string' && typeof error.message === 'string') {
    return { code: error.code, message: error.message };
  }
  return {
    code: 'internal_error',
    message: error instanceof Error ? error.message : String(error),
  };
}

function initialProgress(job) {
  if (job.kind === 'preflop') {
    return {
      iteration: 0,
      maxIterations: job.options.iterations,
      metricName: 'gap_total',
      metricValue: null,
      target: job.options.targetGap,
      elapsedSeconds: 0,
      iterationsPerSecond: null,
      solverPhase: 'starting',
    };
  }
  return {
    iteration: 0,
    maxIterations: job.options.maxIterations,
    metricName: 'exploit_pct',
    metricValue: null,
    target: job.options.targetExploitPct,
    elapsedSeconds: 0,
    iterationsPerSecond: null,
    solverPhase: 'starting',
  };
}

function updateProgress(job, status, startedPerf) {
  const elapsedSeconds = Math.max(0, (performance.now() - startedPerf) / 1000);
  const iteration = finiteOrNull(status.iteration) ?? 0;
  const maxIterations = job.kind === 'preflop'
    ? job.options.iterations
    : job.options.maxIterations;
  const metricName = job.kind === 'preflop' ? 'gap_total' : 'exploit_pct';
  const metricValue = job.kind === 'preflop'
    ? finiteOrNull(status.gap_total)
    : finiteOrNull(status.exploit_pct);
  const target = job.kind === 'preflop'
    ? job.options.targetGap
    : job.options.targetExploitPct;
  const solverRate = finiteOrNull(status.iters_per_sec);
  const computedRate = elapsedSeconds > 0 ? iteration / elapsedSeconds : null;

  job.progress = {
    iteration,
    maxIterations,
    metricName,
    metricValue,
    target,
    elapsedSeconds: round(elapsedSeconds),
    iterationsPerSecond: round(solverRate ?? computedRate ?? 0),
    solverPhase: typeof status.phase === 'string' && status.phase
      ? status.phase
      : (typeof status.state === 'string' ? status.state : ''),
  };
}

function buildSummary(job, status, startedPerf, iteration, metricValue, target) {
  const elapsedSeconds = Math.max(0, (performance.now() - startedPerf) / 1000);
  return {
    iterations: iteration,
    maxIterations: job.kind === 'preflop'
      ? job.options.iterations
      : job.options.maxIterations,
    metricName: job.kind === 'preflop' ? 'gap_total' : 'exploit_pct',
    metricValue,
    target,
    elapsedSeconds: round(elapsedSeconds),
    iterationsPerSecond: round(elapsedSeconds > 0 ? iteration / elapsedSeconds : 0),
    solverState: status.state ?? null,
    solverPhase: status.phase ?? null,
  };
}

export function createStudyService({
  client,
  cache,
  pollIntervalMs = 500,
  now = () => Date.now(),
  idFactory = () => randomUUID(),
  logger = console,
} = {}) {
  if (!client) throw new TypeError('createStudyService 需要 client。');
  if (!cache) throw new TypeError('createStudyService 需要 cache。');

  const jobs = new Map();
  const queue = [];
  const controls = new WeakMap();
  const idleWaiters = [];
  let activeJob = null;
  let sequence = 0;

  function iso(ms) {
    return new Date(ms).toISOString();
  }

  function controlFor(job) {
    return controls.get(job);
  }

  function isCancelRequested(job) {
    return Boolean(controlFor(job)?.cancelRequested);
  }

  function maybeIdle() {
    if (activeJob || queue.length) return;
    const waiters = idleWaiters.splice(0);
    for (const resolve of waiters) resolve();
  }

  function pruneJobs() {
    if (jobs.size <= MAX_JOBS_RETAINED) return;
    const candidates = [...jobs.values()]
      .filter((job) => isTerminalStatus(job.status))
      .sort((a, b) => (controlFor(a)?.sequence ?? 0) - (controlFor(b)?.sequence ?? 0));
    while (jobs.size > MAX_JOBS_RETAINED && candidates.length) {
      const old = candidates.shift();
      jobs.delete(old.id);
    }
  }

  function createJob(request, version, cacheKey) {
    const created = now();
    const job = {
      id: idFactory(),
      kind: request.kind,
      label: request.label,
      presetId: request.presetId,
      input: request.input,
      options: request.options,
      status: 'queued',
      phase: 'queued',
      progress: null,
      createdAt: iso(created),
      startedAt: null,
      finishedAt: null,
      cacheHit: false,
      cacheSaved: false,
      cacheKey,
      solver: version,
      error: null,
      result: null,
    };
    controls.set(job, { cancelRequested: false, sequence: ++sequence });
    jobs.set(job.id, job);
    pruneJobs();
    return job;
  }

  function summarizeJob(job) {
    return {
      id: job.id,
      kind: job.kind,
      label: job.label,
      presetId: job.presetId,
      status: job.status,
      phase: job.phase,
      progress: job.progress,
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      cacheHit: job.cacheHit,
      cacheSaved: job.cacheSaved,
      cacheKey: job.cacheKey,
      solver: job.solver,
      error: job.error,
      summary: job.result?.summary ?? null,
    };
  }

  function failJob(job, error) {
    if (isTerminalStatus(job.status)) return;
    job.status = 'failed';
    job.phase = 'failed';
    job.error = errorPayload(error);
    job.finishedAt = iso(now());
  }

  function finishCancelled(job) {
    job.status = 'cancelled';
    job.phase = 'cancelled';
    job.finishedAt = iso(now());
  }

  async function assertSolverIdle() {
    let preflop;
    let multiway;
    try {
      [preflop, multiway] = await Promise.all([
        client.preflopStatus(),
        client.mwStatus(),
      ]);
    } catch (error) {
      throw new StudyError(
        503,
        'gtopen_unavailable',
        `无法读取 GTOpen 求解状态：${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (
      !isPlainObject(preflop)
      || typeof preflop.state !== 'string'
      || !isPlainObject(multiway)
      || typeof multiway.state !== 'string'
    ) {
      throw new StudyError(502, 'gtopen_invalid_status', 'GTOpen 求解状态响应格式异常。');
    }
    if (preflop.state === 'running' || multiway.state === 'running') {
      throw new StudyError(409, 'solver_busy', 'GTOpen 正在求解另一个局面。P1 不会打断外部求解；请先停止它。');
    }
  }

  async function pollSolver(job, {
    checkCancelled,
    statusFn,
    stopFn,
    startedPerf,
  }) {
    let stopSent = false;
    let lastStatus = null;

    while (true) {
      if (isCancelRequested(job) && !stopSent) {
        job.status = 'cancelling';
        job.phase = 'cancelling';
        await stopFn();
        stopSent = true;
      }

      const status = await statusFn();
      if (!isPlainObject(status)) {
        throw new StudyError(502, 'gtopen_invalid_status', 'GTOpen 求解状态响应格式异常。');
      }
      lastStatus = status;
      updateProgress(job, status, startedPerf);

      if (status.state !== 'running') break;
      await delay(Math.max(1, pollIntervalMs));
    }

    if (isCancelRequested(job)) throw new JobCancelled();
    if (lastStatus.error) {
      throw new StudyError(502, 'solver_error', `GTOpen 求解失败：${lastStatus.error}`);
    }
    if (lastStatus.state !== 'done') {
      throw new StudyError(
        502,
        'solver_stopped',
        `GTOpen 求解尚未完成（state=${lastStatus.state ?? 'unknown'}）。`,
      );
    }
    checkCancelled();
    return lastStatus;
  }

  async function finishDone(job, result, checkCancelled) {
    checkCancelled();
    const entry = {
      schemaVersion: CACHE_SCHEMA_VERSION,
      cacheKey: job.cacheKey,
      createdAt: iso(now()),
      solver: job.solver,
      result,
    };
    try {
      await cache.set(job.cacheKey, entry);
      job.cacheSaved = true;
    } catch (error) {
      logger?.warn?.(`[study] 写入缓存失败：${error instanceof Error ? error.message : String(error)}`);
    }
    checkCancelled();
    job.result = result;
    job.status = 'done';
    job.phase = 'done';
    job.finishedAt = iso(now());
  }

  async function runPreflop(job, checkCancelled) {
    job.phase = 'building_tree';
    const tree = await client.preflopSpot(job.input);
    checkCancelled();

    job.phase = 'solving';
    job.progress = initialProgress(job);
    const startedPerf = performance.now();
    await client.preflopSolve({
      iterations: job.options.iterations,
      check_every: job.options.checkEvery,
      target_gap: job.options.targetGap,
    });

    const status = await pollSolver(job, {
      checkCancelled,
      statusFn: client.preflopStatus,
      stopFn: client.preflopStop,
      startedPerf,
    });

    checkCancelled();
    job.phase = 'finalizing';
    const root = await client.preflopNode([]);
    checkCancelled();

    const iteration = finiteOrNull(status.iteration) ?? 0;
    const metricValue = finiteOrNull(status.gap_total);
    const summary = buildSummary(job, status, startedPerf, iteration, metricValue, job.options.targetGap);
    await finishDone(job, {
      kind: 'preflop',
      solver: job.solver,
      options: job.options,
      tree,
      status,
      root,
      summary,
    }, checkCancelled);
  }

  async function runPostflop3(job, checkCancelled) {
    job.phase = 'building_tree';
    const tree = await client.mwSpot(job.input);
    checkCancelled();

    job.phase = 'solving';
    job.progress = initialProgress(job);
    const startedPerf = performance.now();
    await client.mwSolve({
      max_iterations: job.options.maxIterations,
      target_exploit_pct: job.options.targetExploitPct,
      check_every: job.options.checkEvery,
      engine: 'cpu',
    });

    const status = await pollSolver(job, {
      checkCancelled,
      statusFn: client.mwStatus,
      stopFn: client.mwStop,
      startedPerf,
    });

    checkCancelled();
    job.phase = 'finalizing';
    const root = await client.mwNode([]);
    checkCancelled();

    const iteration = finiteOrNull(status.iteration) ?? 0;
    const metricValue = finiteOrNull(status.exploit_pct);
    const summary = buildSummary(job, status, startedPerf, iteration, metricValue, job.options.targetExploitPct);
    await finishDone(job, {
      kind: 'postflop3',
      solver: job.solver,
      options: job.options,
      tree,
      status,
      root,
      summary,
    }, checkCancelled);
  }

  async function runJob(job) {
    job.status = 'running';
    job.phase = 'checking_solver';
    job.startedAt = iso(now());
    const control = controlFor(job);
    const checkCancelled = () => {
      if (control.cancelRequested) throw new JobCancelled();
    };

    try {
      await assertSolverIdle();
      checkCancelled();
      if (job.kind === 'preflop') await runPreflop(job, checkCancelled);
      else await runPostflop3(job, checkCancelled);
    } catch (error) {
      if (error instanceof JobCancelled) finishCancelled(job);
      else failJob(job, error);
    }
  }

  function startJob(job) {
    activeJob = job;
    void runJob(job)
      .catch((error) => {
        if (!isTerminalStatus(job.status)) failJob(job, error);
      })
      .finally(() => {
        if (!isTerminalStatus(job.status)) {
          failJob(job, new StudyError(500, 'internal_error', '任务意外结束。'));
        }
        activeJob = null;
        schedule();
        maybeIdle();
      });
  }

  function schedule() {
    if (activeJob || queue.length === 0) return;
    startJob(queue.shift());
  }

  async function submit(payload) {
    const request = normalizeRequest(payload);

    let version;
    try {
      version = await client.getVersion();
      validateVersion(version);
    } catch (error) {
      if (error instanceof StudyError) throw error;
      throw new StudyError(
        503,
        'gtopen_unavailable',
        `无法连接本地 GTOpen：${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const cacheKey = buildCacheKey(request, version);

    let cached = null;
    try {
      cached = await cache.get(cacheKey);
    } catch (error) {
      throw new StudyError(
        500,
        'cache_read_failed',
        `读取求解缓存失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const job = createJob(request, version, cacheKey);
    if (cached) {
      job.status = 'done';
      job.phase = 'cache_hit';
      job.cacheHit = true;
      job.result = cached.result;
      job.finishedAt = iso(now());
      return job;
    }

    queue.push(job);
    schedule();
    return job;
  }

  function getJob(id) {
    if (typeof id !== 'string' || !id) {
      throw new StudyError(404, 'job_not_found', '找不到该任务。');
    }
    const job = jobs.get(id);
    if (!job) throw new StudyError(404, 'job_not_found', '找不到该任务。');
    return job;
  }

  function listJobs(limit = 20) {
    const count = Number.isFinite(limit)
      ? Math.min(100, Math.max(1, Math.trunc(limit)))
      : 20;
    return [...jobs.values()]
      .sort((a, b) => (controlFor(b)?.sequence ?? 0) - (controlFor(a)?.sequence ?? 0))
      .slice(0, count)
      .map(summarizeJob);
  }

  function cancel(id) {
    const job = getJob(id);
    if (isTerminalStatus(job.status)) return job;
    if (job.status === 'queued') {
      const index = queue.indexOf(job);
      if (index >= 0) queue.splice(index, 1);
      finishCancelled(job);
      maybeIdle();
      return job;
    }
    const control = controlFor(job);
    control.cancelRequested = true;
    job.status = 'cancelling';
    job.phase = 'cancelling';
    return job;
  }

  async function health() {
    let version = null;
    let gtopenError = null;
    try {
      version = await client.getVersion();
      validateVersion(version);
    } catch (error) {
      gtopenError = errorPayload(error);
      version = null;
    }
    return {
      ok: gtopenError === null,
      service: {
        name: 'poker-gto-study-server',
        version: STUDY_SERVICE_VERSION,
        now: iso(now()),
      },
      gtopen: {
        ok: gtopenError === null,
        baseUrl: client.baseUrl,
        version,
        error: gtopenError,
      },
      queue: {
        counts: {
          running: activeJob ? 1 : 0,
          waiting: queue.length,
        },
        active: activeJob ? summarizeJob(activeJob) : null,
        queued: queue.map(summarizeJob),
      },
      capabilities: { ...CAPABILITIES },
      cache: { schemaVersion: CACHE_SCHEMA_VERSION },
    };
  }

  function whenIdle() {
    if (!activeJob && queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => idleWaiters.push(resolve));
  }

  return {
    submit,
    getJob,
    listJobs,
    cancel,
    health,
    whenIdle,
  };
}
