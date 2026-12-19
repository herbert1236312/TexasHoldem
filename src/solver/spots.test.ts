import { describe, expect, it } from 'vitest';
import { buildSpotToml, SOLVER_SPOTS } from './spots';

describe('solver spots', () => {
  it('builds the TOML consumed by ucsandman/postflop', () => {
    const toml = buildSpotToml(SOLVER_SPOTS[0]);

    expect(toml).toContain('board = "Qs Jh 2h 8c"');
    expect(toml).toContain('effective_stack = 97.5');
    expect(toml).toContain('starting_pot = 5.5');
    expect(toml).toContain('max_iterations = 600');
    expect(toml).toContain('[sizings.oop.turn]');
    expect(toml).toContain('bet = { percents = [75.00] }');
    expect(toml).toContain('[sizings.oop.river]');
    expect(toml).toContain('bet = { percents = [75.00], allin = true }');
    expect(toml).toContain('[sizings.ip.turn]');
    expect(toml).toContain('raise = { percents = [60.00] }');
  });

  it('keeps every practice spot complete enough to solve', () => {
    for (const spot of SOLVER_SPOTS) {
      const toml = buildSpotToml(spot);
      expect(toml).toContain(`board = "${spot.board}"`);
      expect(toml).toContain(`max_iterations = ${spot.maxIterations}`);
      expect(toml).toContain('target_exploitability');
      expect(spot.pot).toBeGreaterThan(0);
      expect(spot.stack).toBeGreaterThan(0);
      expect(Object.keys(spot.sizings.oop).length + Object.keys(spot.sizings.ip).length).toBeGreaterThan(0);
    }
  });
});
