import { describe, expect, it } from 'vitest';
import { createHandRecord, replayHandStates, summarizeHand } from './replay';
import { playShowdownHand, playSixMaxFoldHand, showdownRecord, foldRecord } from './__tests__/fixtures';

describe('hand replay', () => {
  it('replays every recorded action to the same complete final state', () => {
    const record = showdownRecord();
    const states = replayHandStates(record.initialState, record.actions);
    const expected = playShowdownHand().finalState;

    expect(states).toHaveLength(record.actions.length + 1);
    expect(states[0]).toBe(record.initialState);
    expect(states.at(-1)).toEqual(expected);
    expect(states.at(-1)?.complete).toBe(true);
    expect(states.at(-1)?.street).toBe('river');
  });

  it('summarizes hero results for a showdown and a preflop fold', () => {
    const showdown = summarizeHand(showdownRecord());
    expect(showdown.heroId).toBe('p0');
    expect(showdown.actionCount).toBe(8);
    expect(showdown.heroDelta).toBe(10);
    expect(showdown.totalPot).toBe(20);
    expect(showdown.showdown).toBe(true);
    expect(showdown.reason).toBe('showdown');
    expect(showdown.board).toHaveLength(5);
    expect(showdown.winners.map((winner) => [winner.playerId, winner.name])).toEqual([['p0', '玩家1']]);

    const fold = summarizeHand(foldRecord());
    expect(fold.actionCount).toBe(6);
    expect(fold.heroDelta).toBe(15);
    expect(fold.totalPot).toBe(25);
    expect(fold.showdown).toBe(false);
    expect(fold.reason).toBe('fold');
    expect(fold.board).toEqual([]);
  });

  it('rejects an action recorded for the wrong actor', () => {
    const record = showdownRecord();
    const badActions = record.actions.map((entry, index) =>
      index === 0 ? { ...entry, actorId: 'p1' } : entry,
    );

    expect(() => replayHandStates(record.initialState, badActions)).toThrow(
      /第 1 个动作应由 玩家1 执行，但记录的是 p1/,
    );
  });

  it('rejects actions after the hand is already complete', () => {
    const record = showdownRecord();
    expect(() =>
      replayHandStates(record.initialState, [
        ...record.actions,
        { actorId: 'p0', action: { type: 'check' } },
      ]),
    ).toThrow(/第 9 个动作时手牌已经结束/);
  });

  it('refuses to build a record from an unfinished hand', () => {
    const record = showdownRecord();
    expect(() =>
      createHandRecord({
        id: 'hand-unfinished',
        sessionId: 'session-test',
        game: 'ai-battle',
        startedAt: record.startedAt,
        completedAt: record.completedAt,
        meta: record.meta,
        initialState: record.initialState,
        actions: record.actions.slice(0, -1),
      }),
    ).toThrow('只有完成的手牌才能写入牌局历史');
  });

  it('plays the six-max fold fixture through all three preflop folders and the blinds', () => {
    const played = playSixMaxFoldHand();
    expect(played.finalState.complete).toBe(true);
    expect(played.finalState.result?.reason).toBe('fold');
    expect(played.actions.map((entry) => entry.actorId)).toEqual(['p3', 'p4', 'p5', 'p0', 'p1', 'p2']);
  });
});
