import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStudyServer } from '../app.mjs';
import { StudyError } from '../job-service.mjs';
import { PRESETS } from '../presets.mjs';

let baseUrl;
let server;
let staticDir;
let submitted = null;
let sawLimit = null;

before(async () => {
  staticDir = await mkdtemp(join(tmpdir(), 'poker-study-test-'));
  await writeFile(join(staticDir, 'index.html'), '<!doctype html><title>Study</title>', 'utf8');
  await mkdir(join(staticDir, 'assets'));
  await writeFile(join(staticDir, 'assets', 'app.js'), 'console.log("ok");', 'utf8');

  const service = {
    async health() {
      return { ok: true, service: { name: 'poker-gto-study-server' }, gtopen: { ok: true } };
    },
    async submit(payload) {
      submitted = payload;
      return { id: 'job-1', status: 'queued', kind: payload.kind, label: payload.label };
    },
    listJobs(limit) {
      sawLimit = limit;
      return [{ id: 'job-1', status: 'done' }];
    },
    getJob(id) {
      if (id === 'missing') throw new StudyError(404, 'job_not_found', '找不到该任务。');
      return { id, status: 'done' };
    },
    cancel(id) {
      return { id, status: 'cancelled' };
    },
  };
  const drillLibrary = {
    async list() {
      return [{ id: 'test-deck', title: 'Test Deck', spotCount: 1 }];
    },
    async get(id) {
      return id === 'test-deck' ? { id, schemaVersion: 1, title: 'Test Deck' } : null;
    },
  };

  server = createStudyServer({
    service,
    presets: PRESETS,
    drills: drillLibrary,
    staticDir,
    logger: { error() {} },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(staticDir, { recursive: true, force: true });
});

test('serves health and presets', async () => {
  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  assert.match(health.headers.get('content-type') ?? '', /^application\/json/);
  assert.equal((await health.json()).ok, true);

  const presets = await fetch(`${baseUrl}/api/presets`);
  assert.equal(presets.status, 200);
  const body = await presets.json();
  assert.equal(body.presets.length, PRESETS.length);
  assert.deepEqual(body.presets.map((preset) => preset.id), PRESETS.map((preset) => preset.id));

  const wrongMethod = await fetch(`${baseUrl}/api/health`, { method: 'POST' });
  assert.equal(wrongMethod.status, 405);
  assert.equal((await wrongMethod.json()).error.code, 'method_not_allowed');
});

test('serves preflop drill summaries and individual decks', async () => {
  const listed = await fetch(`${baseUrl}/api/drills`);
  assert.equal(listed.status, 200);
  assert.deepEqual((await listed.json()).drills, [
    { id: 'test-deck', title: 'Test Deck', spotCount: 1 },
  ]);

  const deck = await fetch(`${baseUrl}/api/drills/test-deck`);
  assert.equal(deck.status, 200);
  assert.equal((await deck.json()).drill.id, 'test-deck');

  const missing = await fetch(`${baseUrl}/api/drills/not-a-deck`);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'drill_not_found');

  const wrongMethod = await fetch(`${baseUrl}/api/drills`, { method: 'POST' });
  assert.equal(wrongMethod.status, 405);
  assert.equal((await wrongMethod.json()).error.code, 'method_not_allowed');
});

test('submits, lists, reads, and cancels jobs', async () => {
  const payload = {
    kind: 'preflop',
    input: { positions: ['SB', 'BB'], stack: 10 },
    options: { iterations: 3 },
    label: 'Smoke',
  };
  const created = await fetch(`${baseUrl}/api/jobs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  assert.equal(created.status, 201);
  assert.equal((await created.json()).job.id, 'job-1');
  assert.deepEqual(submitted, payload);

  const listed = await fetch(`${baseUrl}/api/jobs?limit=5`);
  assert.equal(listed.status, 200);
  assert.equal(sawLimit, 5);
  assert.deepEqual((await listed.json()).jobs, [{ id: 'job-1', status: 'done' }]);

  const read = await fetch(`${baseUrl}/api/jobs/job-1`);
  assert.equal(read.status, 200);
  assert.equal((await read.json()).job.status, 'done');

  const missing = await fetch(`${baseUrl}/api/jobs/missing`);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'job_not_found');

  const cancelled = await fetch(`${baseUrl}/api/jobs/job-1/cancel`, { method: 'POST' });
  assert.equal(cancelled.status, 202);
  assert.equal((await cancelled.json()).job.status, 'cancelled');
});

test('rejects malformed JSON and unknown routes', async () => {
  const malformed = await fetch(`${baseUrl}/api/jobs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{',
  });
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error.code, 'invalid_json');

  const unknown = await fetch(`${baseUrl}/api/nope`);
  assert.equal(unknown.status, 404);
  assert.equal((await unknown.json()).error.code, 'not_found');
});

test('serves the built frontend with asset caching and SPA fallback', async () => {
  const index = await fetch(`${baseUrl}/`);
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-type') ?? '', /^text\/html/);
  assert.match(await index.text(), /<title>Study<\/title>/);

  const asset = await fetch(`${baseUrl}/assets/app.js`);
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('cache-control') ?? '', /immutable/);

  const missingAsset = await fetch(`${baseUrl}/assets/missing.js`);
  assert.equal(missingAsset.status, 404);

  const clientRoute = await fetch(`${baseUrl}/lobby`);
  assert.equal(clientRoute.status, 200);
  assert.match(await clientRoute.text(), /<title>Study<\/title>/);
});
