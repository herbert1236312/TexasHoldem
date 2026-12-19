import { describe, expect, it } from 'vitest';
import { PUSH_STACKS, RFI_RANGES } from './preflop';

describe('bundled preflop charts', () => {
  it('contains the expected spot coverage', () => {
    expect(PUSH_STACKS).toHaveLength(25);
    expect(PUSH_STACKS[0]).toBe(1);
    expect(PUSH_STACKS[PUSH_STACKS.length - 1]).toBe(25);
    expect(RFI_RANGES.map((range) => range.position)).toEqual(['UTG', 'HJ', 'CO', 'BTN', 'SB']);
  });

  it('reports the published RFI percentages', () => {
    expect(RFI_RANGES.find((range) => range.position === 'UTG')?.percent).toBe(14.5);
    expect(RFI_RANGES.find((range) => range.position === 'SB')?.percent).toBe(37.6);
  });
});
