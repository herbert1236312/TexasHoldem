import { describe, expect, it } from 'vitest';
import { parseHandHistory, serializeHandHistory } from './io';
import { foldRecord, showdownRecord } from './__tests__/fixtures';

function exportedPayload(hands: unknown[]) {
  return {
    format: 'poker-gto-lab/hand-history',
    version: 1,
    exportedAt: '2026-12-19T04:05:00.000Z',
    hands,
  };
}

describe('hand history export / import', () => {
  it('serializes and parses complete hands without losing data', () => {
    const records = [showdownRecord(), foldRecord({ completedAt: '2026-12-19T04:01:00.000Z' })];
    const text = serializeHandHistory(records, '2026-12-19T04:05:00.000Z');
    const parsed = parseHandHistory(text);

    expect(parsed.errors).toEqual([]);
    expect(parsed.hands).toHaveLength(2);
    expect(parsed.hands.map((hand) => hand.id)).toEqual(['hand-showdown', 'hand-fold']);
    expect(parsed.hands[0]).toEqual(records[0]);
    expect(JSON.parse(text)).toMatchObject({
      format: 'poker-gto-lab/hand-history',
      version: 1,
      exportedAt: '2026-12-19T04:05:00.000Z',
    });
  });

  it('explains malformed JSON, wrong formats and unsupported versions', () => {
    expect(parseHandHistory('{bad json').errors).toEqual(['文件不是有效的 JSON']);
    expect(parseHandHistory(JSON.stringify(exportedPayload([]))).errors).toEqual([]);
    expect(parseHandHistory(JSON.stringify({ ...exportedPayload([]), format: 'something-else' })).errors[0]).toMatch(
      /format 不匹配/,
    );
    expect(parseHandHistory(JSON.stringify({ ...exportedPayload([]), version: 99 })).errors[0]).toMatch(
      /不支持的牌局历史版本：99（当前支持 1）/,
    );
  });

  it('keeps valid hands and reports each invalid hand separately', () => {
    const record = showdownRecord();
    const wrongActor = {
      ...record,
      id: 'hand-wrong-actor',
      actions: record.actions.map((entry, index) => (index === 0 ? { ...entry, actorId: 'p1' } : entry)),
    };
    const unfinished = {
      ...record,
      id: 'hand-unfinished',
      actions: record.actions.slice(0, -1),
    };

    const parsed = parseHandHistory(JSON.stringify(exportedPayload([record, wrongActor, unfinished])));

    expect(parsed.hands.map((hand) => hand.id)).toEqual(['hand-showdown']);
    expect(parsed.errors).toHaveLength(2);
    expect(parsed.errors[0]).toContain('第 2 条手牌');
    expect(parsed.errors[0]).toContain('应由 玩家1 执行');
    expect(parsed.errors[1]).toContain('第 3 条手牌');
    expect(parsed.errors[1]).toContain('手牌记录不完整');
  });

  it('rejects structurally invalid records', () => {
    const record = showdownRecord();
    const parsed = parseHandHistory(
      JSON.stringify(exportedPayload([{ ...record, id: '   ' }, { ...record, game: 'cash' }])),
    );

    expect(parsed.hands).toEqual([]);
    expect(parsed.errors).toHaveLength(2);
    expect(parsed.errors.every((error) => error.includes('字段结构或类型不符合要求'))).toBe(true);
  });
});
