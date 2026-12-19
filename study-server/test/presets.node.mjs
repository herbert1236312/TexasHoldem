import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS } from '../presets.mjs';

test('ships the three P1 study presets without leaking file names', () => {
  assert.equal(PRESETS.length, 3);
  assert.deepEqual(
    PRESETS.map((preset) => preset.id),
    ['preflop-6max-20bb', 'postflop-3way-turn-icm', 'postflop-3way-river-icm'],
  );
  for (const preset of PRESETS) {
    assert.equal('file' in preset, false);
    assert.ok(['preflop', 'postflop3'].includes(preset.kind));
    assert.equal(typeof preset.title, 'string');
    assert.ok(preset.title.length > 0);
    assert.equal(typeof preset.description, 'string');
    assert.ok(Array.isArray(preset.notes));
    assert.equal(typeof preset.options, 'object');
    assert.ok(preset.options !== null);
    assert.equal(typeof preset.input, 'object');
    assert.ok(preset.input !== null);
  }
});

test('the 6-max preflop ICM preset is a 20bb MTT final table', () => {
  const preset = PRESETS.find((item) => item.id === 'preflop-6max-20bb');
  assert.ok(preset);
  assert.equal(preset.kind, 'preflop');
  assert.deepEqual(preset.input.positions, ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']);
  assert.equal(preset.input.stack, 20);
  assert.equal(preset.input.bb_ante, 1);
  assert.equal(preset.input.realization, 'leafnet');
  assert.deepEqual(preset.input.icm, { payouts: [100, 60, 40, 25, 15, 10] });
});

test('the two postflop3 presets are 3-way turn/river ICM spots', () => {
  const turn = PRESETS.find((item) => item.id === 'postflop-3way-turn-icm');
  const river = PRESETS.find((item) => item.id === 'postflop-3way-river-icm');

  assert.ok(turn);
  assert.ok(river);
  assert.equal(turn.kind, 'postflop3');
  assert.equal(river.kind, 'postflop3');
  assert.equal(turn.input.board.split(' ').length, 4);
  assert.equal(river.input.board.split(' ').length, 5);

  for (const preset of [turn, river]) {
    assert.equal(preset.input.ranges.length, 3);
    assert.equal(preset.input.stacks.length, 3);
    assert.equal(preset.input.sizes.length, 3);
    assert.deepEqual(preset.input.icm, { payouts: [50, 30, 20] });
    assert.ok(preset.options.maxIterations > 0);
  }
});
