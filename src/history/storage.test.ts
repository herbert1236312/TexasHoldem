import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createHandHistoryStore } from './storage';
import { foldRecord, showdownRecord } from './__tests__/fixtures';

let databaseCounter = 0;

function uniqueDatabaseName(): string {
  databaseCounter += 1;
  return `poker-history-test-${Date.now()}-${databaseCounter}`;
}

describe('hand history storage', () => {
  it('saves, reads and lists hands newest first', async () => {
    const store = createHandHistoryStore({ databaseName: uniqueDatabaseName() });
    try {
      const older = foldRecord({ id: 'hand-old', completedAt: '2026-12-19T04:00:00.000Z' });
      const newer = showdownRecord({ id: 'hand-new', completedAt: '2026-12-19T04:01:00.000Z' });

      await store.save(older);
      await store.save(newer);

      expect((await store.list()).map((hand) => hand.id)).toEqual(['hand-new', 'hand-old']);
      expect(await store.get('hand-new')).toEqual(newer);
      expect(await store.get('missing')).toBeUndefined();
    } finally {
      store.close();
    }
  });

  it('imports only new ids and reports skipped duplicates', async () => {
    const store = createHandHistoryStore({ databaseName: uniqueDatabaseName() });
    try {
      const first = showdownRecord({ id: 'hand-a' });
      const second = foldRecord({ id: 'hand-b', completedAt: '2026-12-19T04:02:00.000Z' });
      const third = foldRecord({ id: 'hand-c', completedAt: '2026-12-19T04:03:00.000Z' });
      await store.save(first);

      const result = await store.importRecords([first, second, third]);

      expect(result).toEqual({ imported: 2, skipped: 1 });
      expect((await store.list()).map((hand) => hand.id)).toEqual(['hand-c', 'hand-b', 'hand-a']);
    } finally {
      store.close();
    }
  });

  it('starts empty and isolates different databases', async () => {
    const storeA = createHandHistoryStore({ databaseName: uniqueDatabaseName() });
    const storeB = createHandHistoryStore({ databaseName: uniqueDatabaseName() });
    try {
      expect(await storeA.list()).toEqual([]);
      await storeA.save(showdownRecord({ id: 'hand-only-a' }));
      expect((await storeA.list()).map((hand) => hand.id)).toEqual(['hand-only-a']);
      expect(await storeB.list()).toEqual([]);
    } finally {
      storeA.close();
      storeB.close();
    }
  });
});
