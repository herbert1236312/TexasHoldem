import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createDrillLibrary,
  DRILL_SCHEMA_VERSION,
  validateDrillDeck,
} from '../drills.mjs';

function makeDeck(id = 'test-deck') {
  return {
    schemaVersion: DRILL_SCHEMA_VERSION,
    id,
    title: 'Test Deck',
    subtitle: 'Test subtitle',
    description: 'Test description',
    stackBB: 10,
    anteBB: 1,
    payouts: [100, 60],
    positions: ['SB', 'BB'],
    treeNote: 'Test tree.',
    modelNote: 'Test model.',
    solvedAt: '2026-12-19T04:00:00.000Z',
    solver: {
      name: 'GTOpen',
      version: '1.54.0',
      serverLevel: 28,
      iterations: 60,
      targetGap: 0.05,
      gapTotal: 0.04,
      stopReason: 'target_reached',
    },
    spots: [
      {
        id: 'root',
        label: 'SB 开池',
        group: 'rfi',
        path: [],
        position: 'SB',
        potBB: 1.5,
        branchProbability: 1,
        actions: [
          { kind: 'fold', label: 'Fold', to: 0, rangeFrequency: 0.5 },
          { kind: 'raise', label: 'Raise 2', to: 2, rangeFrequency: 0.5 },
        ],
        hands: Array.from({ length: 169 }, (_, index) => ({
          hand: `hand-${index}`,
          combos: 6,
          frequencies: [0.5, 0.5],
          evs: [0.1, null],
        })),
      },
    ],
  };
}

test('lists summaries and reads fixed preflop drill decks', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'poker-drill-library-'));
  try {
    await writeFile(join(dir, 'test-deck.json'), JSON.stringify(makeDeck()), 'utf8');
    const library = createDrillLibrary(dir);

    const summaries = await library.list();
    assert.equal(summaries.length, 1);
    assert.equal(summaries[0].id, 'test-deck');
    assert.equal(summaries[0].spotCount, 1);
    assert.equal(summaries[0].questionCount, 169);
    assert.equal(summaries[0].solverVersion, '1.54.0');
    assert.equal(summaries[0].gapTotal, 0.04);
    assert.equal(summaries[0].targetGap, 0.05);

    const deck = await library.get('test-deck');
    assert.equal(deck.id, 'test-deck');
    assert.equal(await library.get('missing'), null);
    assert.equal(await library.get('../test-deck'), null);

    const empty = createDrillLibrary(join(dir, 'missing'));
    assert.deepEqual(await empty.list(), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validates deck schema, hand counts, and frequencies', () => {
  assert.equal(validateDrillDeck(makeDeck()).id, 'test-deck');
  assert.throws(() => validateDrillDeck({ ...makeDeck(), schemaVersion: 2 }), /unsupported schemaVersion/);

  const shortDeck = makeDeck();
  shortDeck.spots[0].hands.pop();
  assert.throws(() => validateDrillDeck(shortDeck), /expected 169 hands/);

  const badFrequency = makeDeck();
  badFrequency.spots[0].hands[0].frequencies = [1.2, 0];
  assert.throws(() => validateDrillDeck(badFrequency), /bad frequency/);
});

test('reports a broken deck file instead of serving it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'poker-drill-broken-'));
  try {
    await writeFile(join(dir, 'broken.json'), JSON.stringify({ ...makeDeck('broken'), schemaVersion: 2 }), 'utf8');
    const library = createDrillLibrary(dir);

    await assert.rejects(() => library.get('broken'), /unsupported schemaVersion 2/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
