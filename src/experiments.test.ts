import { describe, expect, it } from 'vitest';
import { ALL_STEPS_ON, buildTrace } from './keccak';
import {
  PARITY_PAIR, PARITY_ROUNDS, buildStateDifferenceTrace, completedRoundBits, sameParityColumn,
} from './experiments';

const message = new TextEncoder().encode('GOD IS LOVE');

describe('documented state-difference experiments', () => {
  it('identifies parity columns by x and depth, not merely by displayed x', () => {
    expect(sameParityColumn(10, 330)).toBe(true);
    expect(sameParityColumn(10, 11)).toBe(false);
    expect(sameParityColumn(10, 74)).toBe(false);
    expect(sameParityColumn(10, 10)).toBe(false);
  });

  it('cancels both parity contributions throughout the first round for bits 10 and 330', () => {
    const frames = buildStateDifferenceTrace(message, PARITY_PAIR);
    expect(frames[0].difference.bits).toBe(2);
    for (const index of [1, 2, 3, 4, 5]) expect(frames[index].difference.bits).toBe(2);
  });

  it('matches the independently calculated parity-pair round vectors', () => {
    // Independent integer-lane reference, checked before wiring the UI:
    // rounds 1–5 = 2, 42, 534, 822, 791. The quoted draft values 548 and 816
    // did not reproduce for this documented pair and are deliberately absent.
    expect(completedRoundBits(buildStateDifferenceTrace(message, PARITY_PAIR))).toEqual([...PARITY_ROUNDS]);
  });

  it('reproduces the existing one-bit path when given the same starting difference', () => {
    const general = buildStateDifferenceTrace(message, [0]);
    const original = buildTrace(message, 0, ALL_STEPS_ON);
    expect(completedRoundBits(general)).toEqual(completedRoundBits(original));
    expect(general[1].difference).toEqual({ bits: 11, positions: 11, slices: 2 });
  });

  it('rejects differences outside the real 1,600-bit state', () => {
    expect(() => buildStateDifferenceTrace(message, [-1])).toThrow(RangeError);
    expect(() => buildStateDifferenceTrace(message, [1600])).toThrow(RangeError);
    expect(() => buildStateDifferenceTrace(message, [1.5])).toThrow(RangeError);
  });
});
