import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudyService, StudyError } from '../job-service.mjs';
import { PRESETS } from '../presets.mjs';

const VERSION = Object.freeze({
  version: '1.54.0',
  server_level: 28,
  date: '2026-12-19',
  commit: null,
});

class MemoryCache {
  constructor() {
    this.entries = new Map();
  }

  async get(key) {
    const entry = this.entries.get(key);
    return entry ? JSON.parse(JSON.stringify(entry)) : null;
  }

  async set(key, entry) {
    this.entries.set(key, JSON.parse(JSON.stringify(entry)));
  }
}

function createFakeClient({ holdPreflop = false, initialPreflopState = 'idle' } = {}) {
  const calls = {
    version: 0,
    preflopSpot: [],
    preflopSolve: [],
    preflopStatus: 0,
    preflopStop: 0,
    preflopNode: [],
    mwSpot: [],
    mwSolve: [],
    mwStatus: 0,
    mwStop: 0,
    mwNode: [],
  };
  let preflopState = initialPreflopState;
  let preflopPolls = 0;
  let mwState = 'idle';
  let mwPolls = 0;

  return {
    baseUrl: 'http://127.0.0.1:3737',
    calls,
    async getVersion() {
      calls.version += 1;
      return VERSION;
    },
    async preflopStatus() {
      calls.preflopStatus += 1;
      if (preflopState !== 'running') return { state: preflopState };
      preflopPolls += 1;
      if (!holdPreflop && preflopPolls >= 2) {
        preflopState = 'done';
        return { state: 'done', phase: 'solving', iteration: 7, gap_total: 0.03 };
      }
      return { state: 'running', phase: 'solving', iteration: preflopPolls, gap_total: 0.4 };
    },
    async preflopSpot(config) {
      calls.preflopSpot.push(config);
      preflopState = 'idle';
      preflopPolls = 0;
      return { nodes: 123 };
    },
    async preflopSolve(body) {
      calls.preflopSolve.push(body);
      preflopState = 'running';
      preflopPolls = 0;
      return { ok: true };
    },
    async preflopStop() {
      calls.preflopStop += 1;
      preflopState = 'stopped';
      return { ok: true };
    },
    async preflopNode(path) {
      calls.preflopNode.push(path);
      return { kind: 'action', actor_pos: 'UTG', actions: [{ label: 'Fold', freq: 0.6 }] };
    },
    async mwStatus() {
      calls.mwStatus += 1;
      if (mwState !== 'running') return { state: mwState };
      mwPolls += 1;
      if (mwPolls >= 2) {
        mwState = 'done';
        return { state: 'done', phase: 'solving', iteration: 4, exploit_pct: 0.08 };
      }
      return { state: 'running', phase: 'solving', iteration: mwPolls, exploit_pct: 0.4 };
    },
    async mwSpot(config) {
      calls.mwSpot.push(config);
      mwState = 'idle';
      mwPolls = 0;
      return { nodes: 220 };
    },
    async mwSolve(body) {
      calls.mwSolve.push(body);
      mwState = 'running';
      mwPolls = 0;
      return { ok: true };
    },
    async mwStop() {
      calls.mwStop += 1;
      mwState = 'stopped';
      return { ok: true };
    },
    async mwNode(path) {
      calls.mwNode.push(path);
      return { node_type: 'action', street: 1, actions: [] };
    },
  };
}

function makeService(client, extra = {}) {
  const cache = new MemoryCache();
  const service = createStudyService({
    client,
    cache,
    pollIntervalMs: 1,
    logger: { warn() {} },
    ...extra,
  });
  return { service, cache };
}

async function waitUntil(predicate, timeoutMs = 1000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('waitUntil timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const PREFLOP = PRESETS.find((preset) => preset.kind === 'preflop');
const POSTFLOP = PRESETS.find((preset) => preset.kind === 'postflop3');

test('a preflop job runs to completion and the same request hits the cache', async () => {
  const client = createFakeClient();
  const { service, cache } = makeService(client);
  const payload = {
    kind: 'preflop',
    input: PREFLOP.input,
    options: { iterations: 10, targetGap: 0.3, checkEvery: 2 },
    label: '翻前测试',
  };

  const job = await service.submit(payload);
  assert.equal(job.status, 'running');
  await service.whenIdle();

  const done = service.getJob(job.id);
  assert.equal(done.status, 'done');
  assert.equal(done.phase, 'done');
  assert.equal(done.cacheSaved, true);
  assert.equal(done.result.kind, 'preflop');
  assert.deepEqual(done.result.summary, {
    iterations: 7,
    maxIterations: 10,
    metricName: 'gap_total',
    metricValue: 0.03,
    target: 0.3,
    elapsedSeconds: done.result.summary.elapsedSeconds,
    iterationsPerSecond: done.result.summary.iterationsPerSecond,
    solverState: 'done',
    solverPhase: 'solving',
  });
  assert.equal(done.result.root.actor_pos, 'UTG');
  assert.deepEqual(client.calls.preflopSolve, [{ iterations: 10, check_every: 2, target_gap: 0.3 }]);
  assert.equal(client.calls.preflopSpot.length, 1);
  assert.deepEqual(client.calls.preflopNode, [[]]);
  assert.equal(cache.entries.size, 1);

  const cached = await service.submit(payload);
  assert.equal(cached.status, 'done');
  assert.equal(cached.phase, 'cache_hit');
  assert.equal(cached.cacheHit, true);
  assert.equal(cached.result.kind, 'preflop');
  assert.equal(client.calls.preflopSolve.length, 1);
});

test('a 3-way postflop job uses the mw endpoints and CPU engine', async () => {
  const client = createFakeClient();
  const { service } = makeService(client);

  const job = await service.submit({
    kind: 'postflop3',
    input: POSTFLOP.input,
    options: { maxIterations: 8, targetExploitPct: 0.5, checkEvery: 2 },
  });
  await service.whenIdle();

  const done = service.getJob(job.id);
  assert.equal(done.status, 'done');
  assert.equal(done.result.kind, 'postflop3');
  assert.equal(done.result.summary.metricName, 'exploit_pct');
  assert.equal(done.result.summary.metricValue, 0.08);
  assert.equal(done.result.summary.maxIterations, 8);
  assert.deepEqual(client.calls.mwSolve, [{
    max_iterations: 8,
    target_exploit_pct: 0.5,
    check_every: 2,
    engine: 'cpu',
  }]);
  assert.equal(client.calls.mwSpot.length, 1);
  assert.deepEqual(client.calls.mwNode, [[]]);
});

test('rejects invalid requests and options before touching GTOpen', async () => {
  const client = createFakeClient();
  const { service } = makeService(client);

  await assert.rejects(
    service.submit({ kind: 'bad', input: {} }),
    (error) => error instanceof StudyError && error.code === 'invalid_kind',
  );
  await assert.rejects(
    service.submit({ kind: 'preflop', input: PREFLOP.input, nope: true }),
    (error) => error instanceof StudyError && error.code === 'invalid_request',
  );
  await assert.rejects(
    service.submit({ kind: 'preflop', input: PREFLOP.input, options: { iterations: 0 } }),
    (error) => error instanceof StudyError && error.code === 'invalid_options',
  );
  await assert.rejects(
    service.submit({ kind: 'postflop3', input: { ...POSTFLOP.input, ranges: ['AA', 'KK'] } }),
    (error) => error instanceof StudyError && error.code === 'invalid_input',
  );

  assert.equal(client.calls.version, 0);
  assert.equal(client.calls.preflopSpot.length, 0);
});

test('queues one job while another runs and cancels queued/running jobs', async () => {
  const client = createFakeClient({ holdPreflop: true });
  const { service } = makeService(client);

  const first = await service.submit({
    kind: 'preflop',
    input: PREFLOP.input,
    options: { iterations: 10, checkEvery: 2, targetGap: 0.5 },
  });
  await waitUntil(() => client.calls.preflopSolve.length === 1);
  assert.equal(service.getJob(first.id).status, 'running');

  const second = await service.submit({
    kind: 'preflop',
    input: PREFLOP.input,
    options: { iterations: 20, checkEvery: 2, targetGap: 0.5 },
  });
  assert.equal(second.status, 'queued');
  assert.equal((await service.health()).queue.counts.waiting, 1);

  const cancelledQueued = service.cancel(second.id);
  assert.equal(cancelledQueued.status, 'cancelled');
  assert.equal((await service.health()).queue.counts.waiting, 0);

  const cancelling = service.cancel(first.id);
  assert.equal(cancelling.status, 'cancelling');
  await service.whenIdle();

  assert.equal(service.getJob(first.id).status, 'cancelled');
  assert.equal(client.calls.preflopSolve.length, 1);
  assert.equal(client.calls.preflopStop, 1);
});

test('fails a job when GTOpen is already solving another spot', async () => {
  const client = createFakeClient({ initialPreflopState: 'running', holdPreflop: true });
  const { service } = makeService(client);

  const job = await service.submit({
    kind: 'preflop',
    input: PREFLOP.input,
  });
  await service.whenIdle();

  const failed = service.getJob(job.id);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.error.code, 'solver_busy');
  assert.equal(client.calls.preflopSpot.length, 0);
});

test('reports GTOpen connectivity failure in health and submit', async () => {
  const client = createFakeClient();
  client.getVersion = async () => {
    throw new Error('connect ECONNREFUSED');
  };
  const { service } = makeService(client);

  const health = await service.health();
  assert.equal(health.ok, false);
  assert.equal(health.gtopen.ok, false);
  assert.match(health.gtopen.error.message, /ECONNREFUSED/);

  await assert.rejects(
    service.submit({ kind: 'preflop', input: PREFLOP.input }),
    (error) => error instanceof StudyError && error.status === 503 && error.code === 'gtopen_unavailable',
  );
});
