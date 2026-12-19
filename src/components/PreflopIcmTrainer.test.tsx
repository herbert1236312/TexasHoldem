// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getStudyDrill, getStudyDrills } from '../study/client';
import type { DrillDeck, DrillSummary } from '../study/types';
import { PreflopIcmTrainer } from './PreflopIcmTrainer';

vi.mock('../study/client', () => ({
  getStudyDrills: vi.fn(),
  getStudyDrill: vi.fn(),
}));

const summary: DrillSummary = {
  id: 'mtt-final-10bb',
  title: '6-max MTT 终桌 · 10BB',
  subtitle: '标准终桌 · 短码 ICM',
  description: '测试用翻前 ICM 牌库。',
  stackBB: 10,
  anteBB: 1,
  payouts: [100, 60, 40, 25, 15, 10],
  positions: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  treeNote: '简化翻前树。',
  modelNote: '测试模型说明。',
  spotCount: 1,
  questionCount: 169,
  solverVersion: '1.54.0',
  solverServerLevel: 28,
  solvedAt: '2026-12-19T04:00:00.000Z',
  gapTotal: 0.04,
  targetGap: 0.05,
  stopReason: 'target_reached',
  order: 10,
};

const deck: DrillDeck = {
  schemaVersion: 1,
  id: summary.id,
  title: summary.title,
  subtitle: summary.subtitle,
  description: summary.description,
  stackBB: summary.stackBB,
  anteBB: summary.anteBB,
  payouts: summary.payouts,
  positions: summary.positions,
  treeNote: summary.treeNote,
  icmNote: '测试 ICM 说明。',
  modelNote: summary.modelNote,
  solvedAt: '2026-12-19T04:00:00.000Z',
  solver: {
    name: 'GTOpen',
    version: '1.54.0',
    serverLevel: 28,
    commit: null,
    iterations: 60,
    targetGap: 0.05,
    gapTotal: 0.04,
    stopReason: 'target_reached',
  },
  spots: [
    {
      id: 'utg-rfi',
      label: 'UTG 开池',
      group: 'rfi',
      path: [],
      position: 'UTG',
      potBB: 1.5,
      branchProbability: 1,
      actions: [
        { kind: 'fold', label: 'Fold', to: 0, rangeFrequency: 0.5 },
        { kind: 'raise', label: 'Raise 2', to: 2, rangeFrequency: 0.5 },
      ],
      hands: [
        { hand: 'AA', combos: 6, frequencies: [0.7, 0.3], evs: [1.2, 1.0] },
        { hand: 'KK', combos: 6, frequencies: [0.2, 0.8], evs: [0.5, 0.7] },
        { hand: '72o', combos: 12, frequencies: [1, 0], evs: [0, -0.5] },
      ],
    },
  ],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  vi.mocked(getStudyDrills).mockResolvedValue([summary]);
  vi.mocked(getStudyDrill).mockResolvedValue(deck);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('PreflopIcmTrainer', () => {
  it('loads a fixed deck and grades a drill answer', async () => {
    render(<PreflopIcmTrainer />);

    expect(await screen.findByRole('heading', { name: '用 MTT 压力校正开池与防守' })).toBeTruthy();
    expect(await screen.findByText('AA')).toBeTruthy();
    expect(getStudyDrill).toHaveBeenCalledWith('mtt-final-10bb', expect.any(AbortSignal));

    fireEvent.click(screen.getByRole('button', { name: '弃牌' }));

    expect(screen.getByText('这是最高频动作')).toBeTruthy();
    const feedback = screen.getByRole('status');
    expect(feedback.textContent).toContain('你选了弃牌');
    expect(feedback.textContent).toContain('70.0%');
    expect(screen.getByText('1 / 1')).toBeTruthy();
    expect((screen.getByRole('button', { name: '弃牌' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('uses the range table to inspect a selected hand class', async () => {
    render(<PreflopIcmTrainer />);

    await screen.findByText('AA');
    fireEvent.click(screen.getByRole('button', { name: '范围表' }));

    expect(screen.getByRole('heading', { name: 'UTG 在当前节点的行动混合' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '72o' }));

    expect(screen.getByLabelText('72o 的行动频率与 EV')).toBeTruthy();
    expect(screen.getByText(/100\.0%/)).toBeTruthy();
  });

  it('shows a load error and retries into the empty-deck state', async () => {
    vi.mocked(getStudyDrills)
      .mockRejectedValueOnce(new Error('study server is down'))
      .mockResolvedValueOnce([]);

    render(<PreflopIcmTrainer />);

    expect(await screen.findByRole('heading', { name: '翻前牌库读取失败' })).toBeTruthy();
    expect(screen.getByText('study server is down')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '重试' }));

    expect(await screen.findByRole('heading', { name: '还没有翻前牌库' })).toBeTruthy();
    expect(getStudyDrills).toHaveBeenCalledTimes(2);
    expect(getStudyDrill).not.toHaveBeenCalled();
  });
});
