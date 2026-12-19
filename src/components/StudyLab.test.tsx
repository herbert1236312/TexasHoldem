// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createStudyJob,
  getStudyHealth,
  getStudyJob,
  getStudyPresets,
  listStudyJobs,
  cancelStudyJob,
} from '../study/client';
import type {
  StudyHealth,
  StudyJob,
  StudyPreset,
  StudySolverVersion,
  StudySummary,
} from '../study/types';
import { StudyLab } from './StudyLab';

vi.mock('../study/client', () => ({
  getStudyHealth: vi.fn(),
  getStudyPresets: vi.fn(),
  createStudyJob: vi.fn(),
  listStudyJobs: vi.fn(),
  getStudyJob: vi.fn(),
  cancelStudyJob: vi.fn(),
}));

const solver: StudySolverVersion = {
  version: '1.54.0',
  server_level: 28,
  date: '2026-12-19',
  commit: null,
};

const health: StudyHealth = {
  ok: true,
  service: { name: 'poker-gto-study-server', version: '0.1.0', now: '2026-12-19T03:00:00.000Z' },
  gtopen: { ok: true, baseUrl: 'http://127.0.0.1:3737', version: solver, error: null },
  queue: { counts: { running: 0, waiting: 0 }, active: null, queued: [] },
  capabilities: {
    preflop: true,
    postflop3: true,
    postflopHu: true,
    maxPlayersPostflop: 3,
    preflopModel: 'coupled_deck_v1',
    note: 'test',
  },
  cache: { schemaVersion: 1 },
};

const preset: StudyPreset = {
  id: 'preflop-test',
  kind: 'preflop',
  kindLabel: 'PREFLOP MTT',
  title: '测试翻前预设',
  description: '覆盖测试的 6-max 翻前预设。',
  notes: ['这是模型说明。'],
  input: { positions: ['SB', 'BB'], stack: 10, posts: [0.5, 1], open_raises: [2], raise_mults: [3] },
  options: { iterations: 10, targetGap: 0.1, checkEvery: 5 },
};

const summary: StudySummary = {
  iterations: 10,
  maxIterations: 10,
  metricName: 'gap_total',
  metricValue: 0.04,
  target: 0.1,
  elapsedSeconds: 1.2,
  iterationsPerSecond: 8.3,
  solverState: 'done',
  solverPhase: 'solving',
};

const doneJob: StudyJob = {
  id: 'job-1',
  kind: 'preflop',
  label: preset.title,
  presetId: preset.id,
  status: 'done',
  phase: 'done',
  progress: null,
  createdAt: '2026-12-19T03:00:00.000Z',
  startedAt: '2026-12-19T03:00:00.100Z',
  finishedAt: '2026-12-19T03:00:01.300Z',
  cacheHit: false,
  cacheSaved: true,
  cacheKey: 'a'.repeat(64),
  solver,
  error: null,
  summary,
  input: preset.input,
  options: preset.options,
  result: {
    kind: 'preflop',
    solver,
    options: preset.options,
    tree: { nodes: 123, action_nodes: 45, arena_mb: 2.5 },
    status: { state: 'done' },
    root: {
      kind: 'action',
      actor_pos: 'UTG',
      pot: 2.5,
      actions: [
        { label: 'Fold', kind: 'fold', to: 0, freq: 0.7 },
        { label: 'Raise 2', kind: 'raise', to: 2, freq: 0.3 },
      ],
    },
    summary,
  },
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getStudyHealth).mockResolvedValue(health);
  vi.mocked(getStudyPresets).mockResolvedValue([preset]);
  vi.mocked(listStudyJobs).mockResolvedValue([]);
  vi.mocked(getStudyJob).mockResolvedValue(doneJob);
});

afterEach(cleanup);

describe('StudyLab', () => {
  it('connects, submits the selected preset, and renders a completed result', async () => {
    vi.mocked(createStudyJob).mockResolvedValue(doneJob);

    render(<StudyLab />);

    const presetButton = await screen.findByRole('button', { name: /测试翻前预设/ });
    expect(presetButton.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: '开始求解' }));

    await waitFor(() => expect(createStudyJob).toHaveBeenCalledTimes(1));
    expect(createStudyJob).toHaveBeenCalledWith({
      kind: 'preflop',
      input: preset.input,
      options: preset.options,
      label: preset.title,
      presetId: preset.id,
    });

    expect(await screen.findByRole('heading', { name: 'UTG 会怎么做' })).toBeTruthy();
    expect(screen.getByText('达到目标')).toBeTruthy();
    expect(screen.getByText('已写入缓存')).toBeTruthy();
    expect(screen.getByRole('button', { name: '重新求解' })).toBeTruthy();
  });

  it('shows the disconnected state and retries the connection', async () => {
    vi.mocked(getStudyHealth).mockRejectedValueOnce(new Error('study server is down'));

    render(<StudyLab />);

    expect(await screen.findByRole('heading', { name: '本地研究服务没有连接' })).toBeTruthy();
    expect(screen.getByText('study server is down')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '重试连接' }));

    expect(await screen.findByRole('button', { name: /测试翻前预设/ })).toBeTruthy();
    expect(getStudyHealth).toHaveBeenCalledTimes(2);
  });

  it('disables solving when GTOpen is unavailable', async () => {
    vi.mocked(getStudyHealth).mockResolvedValue({
      ...health,
      ok: false,
      gtopen: {
        ...health.gtopen,
        ok: false,
        version: null,
        error: { code: 'gtopen_unreachable', message: '无法连接 GTOpen。' },
      },
    });

    render(<StudyLab />);

    await screen.findByRole('button', { name: /测试翻前预设/ });
    expect((screen.getByRole('button', { name: '开始求解' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('heading', { name: '本地 GTOpen 没有连接' })).toBeTruthy();
    expect(vi.mocked(cancelStudyJob).mock.calls.length).toBe(0);
  });
});
