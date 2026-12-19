// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replayHandStates } from '../history/replay';
import { saveHandRecord } from '../history/storage';
import type { HandRecord } from '../history/types';
import { BattleTable } from './BattleTable';

vi.mock('../game/ai', () => ({
  decideAiAction: vi.fn(() => ({ type: 'fold' })),
}));

vi.mock('../history/storage', () => ({
  saveHandRecord: vi.fn(async () => undefined),
  listHandRecords: vi.fn(async () => []),
  importHandRecords: vi.fn(),
  getHandRecord: vi.fn(),
}));

const mockedSave = vi.mocked(saveHandRecord);

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(cleanup);

describe('BattleTable hand history integration', () => {
  it('records AI and hero actions and saves the completed hand', async () => {
    render(<BattleTable />);
    fireEvent.click(screen.getByRole('button', { name: /开始 6-max 锦标赛/ }));

    expect(await screen.findByText('轮到你行动', {}, { timeout: 6000 })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '全下' }));
    fireEvent.click(await screen.findByRole('button', { name: /加注到 1500/ }));

    expect(
      await screen.findByText('已保存到牌局历史，可在“牌局历史”中回放。', {}, { timeout: 6000 }),
    ).toBeTruthy();
    expect(mockedSave).toHaveBeenCalledTimes(1);

    const record = mockedSave.mock.calls[0]?.[0] as HandRecord;
    expect(record.id).toMatch(/^hand-/);
    expect(record.sessionId).toMatch(/^session-/);
    expect(record.game).toBe('ai-battle');
    expect(record.actions.map((entry) => entry.actorId)).toEqual([
      'ai-3',
      'ai-4',
      'ai-5',
      'hero',
      'ai-1',
      'ai-2',
    ]);
    expect(record.actions.map((entry) => entry.action.type)).toEqual([
      'fold',
      'fold',
      'fold',
      'raise',
      'fold',
      'fold',
    ]);
    expect(record.initialState.players).toHaveLength(6);

    const finalState = replayHandStates(record.initialState, record.actions).at(-1);
    expect(finalState?.complete).toBe(true);
    expect(finalState?.result?.reason).toBe('fold');
    expect(finalState?.result?.winners[0]?.playerId).toBe('hero');
  }, 15000);
});
