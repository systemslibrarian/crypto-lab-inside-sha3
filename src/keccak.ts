/**
 * Inspectable SHA3-256 / Keccak-f[1600] for the Inside SHA-3 teaching model.
 * FIPS 202 §3.2 and §5. BigInt lanes are deliberate: this is readable teaching
 * code, not constant-time or production cryptography.
 */
export const LANE_COUNT = 25;
export const ROUND_COUNT = 24;
export const RATE_BYTES = 136;
export const MASK64 = (1n << 64n) - 1n;

export type KeccakState = BigUint64Array;
export type StepName = 'theta' | 'rho' | 'pi' | 'chi' | 'iota';
export type StepSwitches = Record<StepName, boolean>;
export const STEP_NAMES: readonly StepName[] = ['theta', 'rho', 'pi', 'chi', 'iota'];
export const ALL_STEPS_ON: Readonly<StepSwitches> = Object.freeze({
  theta: true, rho: true, pi: true, chi: true, iota: true,
});

/** FIPS 202 §3.2.2, lane order x + 5y. */
export const RHO_OFFSETS: readonly number[] = [
  0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14,
];

/** FIPS 202 §3.2.5. */
export const ROUND_CONSTANTS: readonly bigint[] = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];

export function newState(): KeccakState { return new BigUint64Array(LANE_COUNT); }
export function cloneState(state: KeccakState): KeccakState { return new BigUint64Array(state); }

export function rotl64(value: bigint, amount: number): bigint {
  const n = BigInt(amount % 64);
  if (n === 0n) return value & MASK64;
  return ((value << n) | ((value & MASK64) >> (64n - n))) & MASK64;
}

/** θ: mix every bit with the parity of two neighbouring columns. */
export function theta(a: KeccakState): void {
  const c = new BigUint64Array(5);
  for (let x = 0; x < 5; x += 1) c[x] = a[x] ^ a[x + 5] ^ a[x + 10] ^ a[x + 15] ^ a[x + 20];
  const d = new BigUint64Array(5);
  for (let x = 0; x < 5; x += 1) d[x] = c[(x + 4) % 5] ^ rotl64(c[(x + 1) % 5], 1);
  for (let y = 0; y < 5; y += 1) for (let x = 0; x < 5; x += 1) a[x + 5 * y] ^= d[x];
}

/** ρ: rotate each 64-bit lane by its own offset. */
export function rho(a: KeccakState): void {
  for (let lane = 0; lane < LANE_COUNT; lane += 1) a[lane] = rotl64(a[lane], RHO_OFFSETS[lane]);
}

/** π: source (x,y) moves to (y, 2x + 3y mod 5). */
export function pi(a: KeccakState): void {
  const b = newState();
  for (let y = 0; y < 5; y += 1) {
    for (let x = 0; x < 5; x += 1) b[y + 5 * ((2 * x + 3 * y) % 5)] = a[x + 5 * y];
  }
  a.set(b);
}

/** χ: the nonlinear row operation. */
export function chi(a: KeccakState): void {
  const b = cloneState(a);
  for (let y = 0; y < 5; y += 1) {
    for (let x = 0; x < 5; x += 1) {
      a[x + 5 * y] = (b[x + 5 * y] ^ (~b[((x + 1) % 5) + 5 * y] & b[((x + 2) % 5) + 5 * y])) & MASK64;
    }
  }
}

/** ι: add this round's constant to lane (0,0). */
export function iota(a: KeccakState, round: number): void { a[0] ^= ROUND_CONSTANTS[round]; }

export function applyStep(a: KeccakState, step: StepName, round: number): void {
  if (step === 'theta') theta(a);
  else if (step === 'rho') rho(a);
  else if (step === 'pi') pi(a);
  else if (step === 'chi') chi(a);
  else iota(a, round);
}

export function permute(input: KeccakState, switches: Readonly<StepSwitches> = ALL_STEPS_ON): KeccakState {
  const a = cloneState(input);
  for (let round = 0; round < ROUND_COUNT; round += 1) {
    for (const step of STEP_NAMES) if (switches[step]) applyStep(a, step, round);
  }
  return a;
}

export function stateToBytes(state: KeccakState): Uint8Array {
  const out = new Uint8Array(200);
  const view = new DataView(out.buffer);
  for (let lane = 0; lane < LANE_COUNT; lane += 1) view.setBigUint64(lane * 8, state[lane], true);
  return out;
}

export function bytesToState(bytes: Uint8Array): KeccakState {
  if (bytes.length !== 200) throw new Error('A Keccak-f[1600] state is exactly 200 bytes.');
  const state = newState();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let lane = 0; lane < LANE_COUNT; lane += 1) state[lane] = view.getBigUint64(lane * 8, true);
  return state;
}

/** SHA-3 domain suffix 01 followed by pad10*1; always adds a final block. */
export function padSha3Message(message: Uint8Array): Uint8Array {
  const padded = new Uint8Array((Math.floor(message.length / RATE_BYTES) + 1) * RATE_BYTES);
  padded.set(message);
  padded[message.length] ^= 0x06;
  padded[padded.length - 1] ^= 0x80;
  return padded;
}

export function absorbBlock(state: KeccakState, block: Uint8Array): void {
  if (block.length !== RATE_BYTES) throw new Error('A SHA3-256 rate block is exactly 136 bytes.');
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
  for (let lane = 0; lane < 17; lane += 1) state[lane] ^= view.getBigUint64(lane * 8, true);
}

/** Multi-block engine used by independent known-answer tests. */
export function sha3_256(message: Uint8Array, switches: Readonly<StepSwitches> = ALL_STEPS_ON): Uint8Array {
  const state = newState();
  const padded = padSha3Message(message);
  for (let offset = 0; offset < padded.length; offset += RATE_BYTES) {
    absorbBlock(state, padded.subarray(offset, offset + RATE_BYTES));
    state.set(permute(state, switches));
  }
  return stateToBytes(state).slice(0, 32);
}

/** The interface's one-block starting state; longer input belongs to the engine tests. */
export function oneBlockState(message: Uint8Array): KeccakState {
  if (message.length > 135) throw new Error('The visual model accepts at most 135 UTF-8 bytes.');
  const stateBytes = new Uint8Array(200);
  stateBytes.set(padSha3Message(message).subarray(0, RATE_BYTES), 0);
  return bytesToState(stateBytes);
}

export function flipMessageBit(message: Uint8Array, bit: number): Uint8Array {
  if (!Number.isInteger(bit) || bit < 0 || bit >= message.length * 8) throw new RangeError('Choose a bit inside the message.');
  const flipped = message.slice();
  flipped[Math.floor(bit / 8)] ^= 1 << (bit % 8);
  return flipped;
}

export interface DifferenceStats { bits: number; positions: number; slices: number; }
export function differenceStats(a: KeccakState, b: KeccakState): DifferenceStats {
  let bits = 0;
  let positions = 0;
  const slices = new Set<number>();
  for (let lane = 0; lane < LANE_COUNT; lane += 1) {
    let difference = a[lane] ^ b[lane];
    if (difference !== 0n) positions += 1;
    while (difference !== 0n) {
      const lowest = difference & -difference;
      const z = lowest.toString(2).length - 1;
      slices.add(z);
      bits += 1;
      difference ^= lowest;
    }
  }
  return { bits, positions, slices: slices.size };
}

export function changedCoordinates(a: KeccakState, b: KeccakState): string[] {
  const coordinates: string[] = [];
  for (let y = 0; y < 5; y += 1) for (let x = 0; x < 5; x += 1) {
    let difference = a[x + 5 * y] ^ b[x + 5 * y];
    for (let z = 0; z < 64; z += 1) {
      if ((difference & 1n) !== 0n) coordinates.push(`(${x},${y},${z})`);
      difference >>= 1n;
    }
  }
  return coordinates;
}

export interface TraceFrame {
  index: number;
  round: number;
  step: 'load' | StepName;
  enabled: boolean;
  a: KeccakState;
  b: KeccakState;
  difference: DifferenceStats;
}

/** Two complete one-block runs, with a real snapshot after every named step. */
export function buildTrace(message: Uint8Array, flippedBit: number | null, switches: Readonly<StepSwitches>): TraceFrame[] {
  const changedMessage = flippedBit === null ? message.slice() : flipMessageBit(message, flippedBit);
  let a = oneBlockState(message);
  let b = oneBlockState(changedMessage);
  const frames: TraceFrame[] = [{
    index: 0, round: 0, step: 'load', enabled: true,
    a: cloneState(a), b: cloneState(b), difference: differenceStats(a, b),
  }];
  for (let round = 0; round < ROUND_COUNT; round += 1) {
    for (const step of STEP_NAMES) {
      // A disabled rho must really be skipped; this condition owns that behaviour.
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

export function digestFromState(state: KeccakState): Uint8Array { return stateToBytes(state).slice(0, 32); }
export function bytesToHex(bytes: Uint8Array): string { return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join(''); }
export function digestDifferenceBits(a: Uint8Array, b: Uint8Array): number {
  let count = 0;
  for (let i = 0; i < a.length; i += 1) { let value = a[i] ^ b[i]; while (value) { count += value & 1; value >>>= 1; } }
  return count;
}

export function differenceKey(a: KeccakState, b: KeccakState): string {
  return [...a].map((lane, index) => (lane ^ b[index]).toString(16).padStart(16, '0')).join('');
}

/** Rotational symmetry experiment: rotate every lane by seven before or after. */
export function iotaOffRotationCommutes(state: KeccakState, switches: Readonly<StepSwitches>): boolean {
  const rotated = cloneState(state);
  for (let lane = 0; lane < LANE_COUNT; lane += 1) rotated[lane] = rotl64(rotated[lane], 7);
  const before = permute(rotated, switches);
  const after = permute(state, switches);
  for (let lane = 0; lane < LANE_COUNT; lane += 1) after[lane] = rotl64(after[lane], 7);
  return differenceKey(before, after) === '0'.repeat(25 * 16);
}
