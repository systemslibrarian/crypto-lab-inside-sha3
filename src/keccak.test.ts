import { describe, expect, it } from 'vitest';
import {
  ALL_STEPS_ON, ROUND_CONSTANTS, RHO_OFFSETS, STEP_NAMES,
  buildTrace, bytesToHex, changedCoordinates, cloneState, differenceKey, digestDifferenceBits,
  digestFromState, flipMessageBit, iotaOffRotationCommutes, oneBlockState, padSha3Message,
  permute, sha3_256, stateToBytes, theta, type StepName, type StepSwitches,
} from './keccak';

const encoder = new TextEncoder();
const text = (value: string) => encoder.encode(value);
const MESSAGE = text('GOD IS LOVE');
const switchesOff = (off: StepName): StepSwitches => ({ ...ALL_STEPS_ON, [off]: false });
const roundCounts = (frames: ReturnType<typeof buildTrace>) => [1, 2, 3, 4, 5].map((round) => frames[round * 5].difference.bits);

describe('FIPS 202 published and independently supplied known answers', () => {
  it('published SHA3-256 vectors, including two-block inputs', () => {
    const vectors: Array<[Uint8Array, string]> = [
      [new Uint8Array(), 'a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a'],
      [MESSAGE, 'a1caf7b9c87859bc8fe482ff62a38111f4d3239db6877efc558b6e41e19e96c3'],
      [text('FOD IS LOVE'), 'c5bf7c0afd1b6b7da3cc63d2ae5744cb475abf1d5a497e1033e11168b71c0972'],
      [text('a'.repeat(135)), '8094bb53c44cfb1e67b7c30447f9a1c33696d2463ecc1d9c92538913392843c9'],
      [text('a'.repeat(136)), '3fc5559f14db8e453a0a3091edbd2bc25e11528d81c66fa570a4efdcc2695ee1'],
      [new Uint8Array(200).fill(0xa3), '79f38adec5c20307a98ef76e8324afbfd46cfd81b22e3973c65fa1bd9de31787'],
    ];
    for (const [message, expected] of vectors) expect(bytesToHex(sha3_256(message))).toBe(expected);
  });

  it('uses the supplied rho offsets and first three FIPS round constants', () => {
    expect(RHO_OFFSETS).toEqual([0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14]);
    expect(ROUND_CONSTANTS.slice(0, 3)).toEqual([0x1n, 0x8082n, 0x800000000000808an]);
  });

  it('lays message bits into little-endian lanes and applies SHA-3 padding', () => {
    const state = oneBlockState(MESSAGE);
    const bytes = stateToBytes(state);
    expect([...bytes.slice(0, 11)]).toEqual([...MESSAGE]);
    expect(bytes[11]).toBe(0x06);
    expect(bytes[135]).toBe(0x80);
    expect(bytes.slice(136).every((byte) => byte === 0)).toBe(true);
    expect(padSha3Message(text('a'.repeat(136))).length).toBe(272);
  });
});

describe('default G to F one-bit difference', () => {
  it('round one theta produces exactly the eleven supplied coordinates', () => {
    const frames = buildTrace(MESSAGE, 0, ALL_STEPS_ON);
    expect(frames[0].difference).toEqual({ bits: 1, positions: 1, slices: 1 });
    expect(frames[1].difference.bits).toBe(11);
    expect(new Set(changedCoordinates(frames[1].a, frames[1].b))).toEqual(new Set([
      '(0,0,0)',
      ...[0, 1, 2, 3, 4].map((y) => `(1,${y},0)`),
      ...[0, 1, 2, 3, 4].map((y) => `(4,${y},1)`),
    ]));
  });

  it('round one pi puts the eleven changed cubes at the supplied coordinates', () => {
    const frames = buildTrace(MESSAGE, 0, ALL_STEPS_ON);
    expect(frames[3].difference.bits).toBe(11);
    expect(new Set(changedCoordinates(frames[3].a, frames[3].b))).toEqual(new Set([
      '(0,0,0)', '(0,2,1)', '(0,3,28)', '(1,0,44)', '(1,1,21)', '(2,3,10)',
      '(2,4,40)', '(3,1,45)', '(3,2,9)', '(4,0,15)', '(4,4,2)',
    ]));
  });

  it('the step counts in round one are 1, 11, 11, 11, 23, 23', () => {
    const frames = buildTrace(MESSAGE, 0, ALL_STEPS_ON);
    expect(frames.slice(0, 6).map((frame) => frame.difference.bits)).toEqual([1, 11, 11, 11, 23, 23]);
  });

  it('matches the supplied round counts and 124-bit digest difference', () => {
    const frames = buildTrace(MESSAGE, 0, ALL_STEPS_ON);
    expect(roundCounts(frames)).toEqual([23, 367, 811, 753, 781]);
    expect(frames[120].difference.bits).toBe(778);
    expect(digestDifferenceBits(digestFromState(frames[120].a), digestFromState(frames[120].b))).toBe(124);
  });

  it('every one of the 88 single-bit flips gives eleven changes after theta', () => {
    for (let bit = 0; bit < 88; bit += 1) {
      const a = oneBlockState(MESSAGE);
      const b = oneBlockState(flipMessageBit(MESSAGE, bit));
      theta(a); theta(b);
      const frames = buildTrace(MESSAGE, bit, ALL_STEPS_ON);
      expect(frames[1].difference.bits).toBe(11);
      expect(differenceKey(a, b)).toBe(differenceKey(frames[1].a, frames[1].b));
    }
  });
});

describe('one step switched off', () => {
  it.each([
    ['theta', [2, 4, 8, 16, 31], 787],
    ['rho', [25, 34, 45, 63, 54], 267],
    ['pi', [21, 339, 816, 786, 766], 793],
    ['chi', [11, 117, 611, 775, 769], 817],
    ['iota', [23, 370, 813, 802, 803], 832],
  ] as Array<[StepName, number[], number]>)('%s off matches the supplied round counts', (off, expected, final) => {
    const frames = buildTrace(MESSAGE, 0, switchesOff(off));
    expect(roundCounts(frames)).toEqual(expected);
    expect(frames[120].difference.bits).toBe(final);
    for (let round = 1; round <= 24; round += 1) expect(frames[(round - 1) * 5 + STEP_NAMES.indexOf(off) + 1].enabled).toBe(false);
  });

  it('rho off changes the supplied round counts and slice occupancy', () => {
    const real = buildTrace(MESSAGE, 0, ALL_STEPS_ON);
    const broken = buildTrace(MESSAGE, 0, switchesOff('rho'));
    expect(real[25].difference.positions).toBe(25);
    expect(real[25].difference.slices).toBe(64);
    expect(broken[25].difference.positions).toBe(25);
    expect(broken[25].difference.slices).toBe(5);
    expect(broken[120].difference.slices).toBe(22);
  });

  it('chi off makes the final difference independent of five starting states', () => {
    let seed = 0x9e3779b97f4a7c15n;
    const next = () => { seed = (seed * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n); return seed; };
    const linearPatterns = new Set<string>();
    const nonlinearPatterns = new Set<string>();
    for (let sample = 0; sample < 5; sample += 1) {
      const a = new BigUint64Array(25);
      for (let lane = 0; lane < 25; lane += 1) a[lane] = next();
      const b = cloneState(a); b[0] ^= 1n;
      linearPatterns.add(differenceKey(permute(a, switchesOff('chi')), permute(b, switchesOff('chi'))));
      nonlinearPatterns.add(differenceKey(permute(a), permute(b)));
    }
    expect(linearPatterns.size).toBe(1);
    expect(nonlinearPatterns.size).toBe(5);
  });

  it('iota off commutes with a seven-bit rotation; iota on does not', () => {
    const state = oneBlockState(MESSAGE);
    expect(iotaOffRotationCommutes(state, switchesOff('iota'))).toBe(true);
    expect(iotaOffRotationCommutes(state, ALL_STEPS_ON)).toBe(false);
  });

  it('pi off is reported without inventing a picture failure', () => {
    const frames = buildTrace(MESSAGE, 0, switchesOff('pi'));
    expect(frames[25].difference.bits).toBeGreaterThan(700);
    expect(frames[120].difference.bits).toBe(793);
  });
});
