// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';

vi.mock('./study/client', () => ({
  getStudyHealth: vi.fn(async () => ({
    ok: true,
    service: { name: 'poker-gto-study-server', version: '0.1.0', now: '2026-12-19T03:00:00.000Z' },
    gtopen: {
      ok: true,
      baseUrl: 'http://127.0.0.1:3737',
      version: { version: '1.54.0', server_level: 28, date: '2026-12-19', commit: null },
      error: null,
    },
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
  })),
  getStudyPresets: vi.fn(async () => [{
    id: 'preflop-test',
    kind: 'preflop',
    kindLabel: 'PREFLOP MTT',
    title: '测试翻前预设',
    description: '测试',
    notes: [],
    input: {},
    options: { iterations: 10, targetGap: 0.1, checkEvery: 5 },
  }]),
  listStudyJobs: vi.fn(async () => []),
  createStudyJob: vi.fn(),
  getStudyJob: vi.fn(),
  cancelStudyJob: vi.fn(),
  getStudyDrills: vi.fn(async () => []),
  getStudyDrill: vi.fn(),
}));

vi.mock('./history/storage', () => ({
  listHandRecords: vi.fn(async () => []),
  importHandRecords: vi.fn(),
  saveHandRecord: vi.fn(async () => undefined),
  getHandRecord: vi.fn(),
}));

afterEach(cleanup);

describe('App', () => {
  it('switches between every training mode', async () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: '短码全下还是弃牌？' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /单挑推弃/ }));
    expect(screen.getByRole('heading', { name: 'SB：全下还是弃牌？' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /开局范围/ }));
    expect(screen.getByRole('heading', { name: '这手牌应该加注还是弃牌？' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /河牌赔率/ }));
    expect(screen.getByRole('heading', { name: '面对河牌下注，应该跟注吗？' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /求解器练习/ }));
    expect(screen.getByRole('heading', { name: '用真实求解器校正直觉' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '开始求解' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /研究求解/ }));
    expect(screen.getByRole('heading', { name: '把真实 MTT 局面交给本地求解器' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /翻前 ICM/ }));
    expect(screen.getByRole('heading', { name: '用 MTT 压力校正开池与防守' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /AI 对战/ }));
    expect(screen.getByRole('heading', { name: '和五个 AI 打一场锦标赛' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /牌局历史/ }));
    expect(
      await screen.findByRole('heading', { name: '把每一手牌保存下来，逐步复盘' }),
    ).toBeTruthy();
  });

  it('reveals a push/fold verdict and deals the next hand', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: '弃牌' }));

    expect(screen.getByText(/^(正确|偏离策略|主策略命中|低频动作 · 仍在策略内)$/)).toBeTruthy();
    expect((screen.getByRole('button', { name: '弃牌' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('img', { name: /13 x 13/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /下一手/ }));
    expect((screen.getByRole('button', { name: '弃牌' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('starts a six-max tournament', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /AI 对战/ }));
    fireEvent.click(screen.getByRole('button', { name: /开始 6-max 锦标赛/ }));

    expect(screen.getByRole('heading', { name: '第 1 手' })).toBeTruthy();
    expect(screen.getByText('AI 对战 · 6-max MTT')).toBeTruthy();
    expect(screen.getByRole('button', { name: '重新开始' })).toBeTruthy();
  });

  it('lets AI act until the hero gets a turn', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /AI 对战/ }));
    fireEvent.click(screen.getByRole('button', { name: /开始 6-max 锦标赛/ }));

    expect(await screen.findByText('轮到你行动', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText('AI 对战 · 6-max MTT')).toBeTruthy();
  }, 12000);
});
