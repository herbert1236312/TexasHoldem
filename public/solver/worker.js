// Runs ucsandman/postflop's WASM solver off the main thread.
//
// `solve_spot` blocks its thread until the last iteration, so it must live in a
// worker. The worker computes the tree preflight, then solves, then extracts just
// the root decision data the practice UI needs and frees the solution handle.

import init, { solve_spot, tree_stats } from '/solver/solver_wasm.js';

let ready = null;
const boot = () => (ready ??= init({ module_or_path: '/solver/solver_wasm_bg.wasm' }));

const describeError = (error) => (error && error.message ? error.message : String(error));

self.onmessage = async (event) => {
  const { id, kind } = event.data ?? {};
  const send = (payload) => self.postMessage({ id, ...payload });

  try {
    if (kind === 'stats') {
      await boot();
      send({ kind: 'stats', stats: JSON.parse(tree_stats(event.data.toml)) });
      return;
    }

    if (kind !== 'solve') {
      send({ kind: 'error', message: `Unknown solver request: ${String(kind)}` });
      return;
    }

    const { toml, maxIterations, targetPct, reportEvery } = event.data;
    await boot();

    // This is the same preflight the workbench runs before allocating memory.
    send({ kind: 'stats', stats: JSON.parse(tree_stats(toml)) });

    const startedAt = performance.now();
    const handle = solve_spot(toml, maxIterations, targetPct, reportEvery, (iter, chips, pct) => {
      self.postMessage({ id, kind: 'progress', iter, chips, pct });
    });

    const done = {
      kind: 'done',
      meta: JSON.parse(handle.meta()),
      root: JSON.parse(handle.node(0)),
      oopCombos: JSON.parse(handle.combos(0, 0)),
      ipCombos: JSON.parse(handle.combos(0, 1)),
      // action-major: strategy[action * comboCount + comboSlot]
      strategy: Array.from(handle.strategy(0)),
      rootEvs: JSON.parse(handle.root_evs()),
      wallMs: performance.now() - startedAt,
    };
    handle.free();
    self.postMessage({ id, ...done });
  } catch (error) {
    self.postMessage({ id, kind: 'error', message: describeError(error) });
  }
};
