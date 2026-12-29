import {
  ALL_STEPS_ON, ROUND_COUNT, STEP_NAMES, applyStep, cloneState, differenceStats, oneBlockState,
  type KeccakState, type StepSwitches, type TraceFrame,
} from './keccak';

export const PARITY_PAIR = Object.freeze([10, 330] as const);
export const PARITY_ROUNDS = Object.freeze([2, 42, 534, 822, 791] as const);

/**
 * Build two runs from an explicitly documented starting-state difference.
 * Unlike the message-flip path, this can inspect parity pairs that do not fit
 * inside the eleven-byte default message. The padding remains untouched.
 */
export function buildStateDifferenceTrace(
  message: Uint8Array,
  differenceBits: readonly number[],
  switches: Readonly<StepSwitches> = ALL_STEPS_ON,
): TraceFrame[] {
  const a = oneBlockState(message);
  const b = cloneState(a);
  for (const bit of differenceBits) {
    if (!Number.isInteger(bit) || bit < 0 || bit >= 1600) throw new RangeError('Choose a bit inside the 1,600-bit state.');
    const lane = Math.floor(bit / 64);
    b[lane] ^= 1n << BigInt(bit % 64);
  }
  const frames: TraceFrame[] = [{
    index: 0, round: 0, step: 'load', enabled: true,
    a: cloneState(a), b: cloneState(b), difference: differenceStats(a, b),
  }];
  for (let round = 0; round < ROUND_COUNT; round += 1) {
    for (const step of STEP_NAMES) {
      if (switches[step]) {
        applyStep(a, step, round);
        applyStep(b, step, round);
      }
      frames.push({
        index: frames.length, round: round + 1, step, enabled: switches[step],
        a: cloneState(a), b: cloneState(b), difference: differenceStats(a, b),
      });
    }
  }
  return frames;
}

export function completedRoundBits(frames: readonly TraceFrame[], rounds = 5): number[] {
  return Array.from({ length: rounds }, (_, index) => frames[(index + 1) * 5].difference.bits);
}

export function parityCoordinates(bit: number): { x: number; z: number; lane: number } {
  const lane = Math.floor(bit / 64);
  return { x: lane % 5, z: bit % 64, lane };
}

export function sameParityColumn(a: number, b: number): boolean {
  const first = parityCoordinates(a);
  const second = parityCoordinates(b);
  return a !== b && first.x === second.x && first.z === second.z && first.lane !== second.lane;
}

export function xorDifference(a: KeccakState, b: KeccakState): bigint[] {
  return [...a].map((lane, index) => lane ^ b[index]);
}
