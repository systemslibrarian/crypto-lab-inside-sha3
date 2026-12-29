import { describe, expect, it } from 'vitest';
import { RHO_OFFSETS } from './keccak';
import { highlightBox, sourceForDestination } from './scene';

describe('action animation geometry', () => {
  it('uses the exact inverse rho and pi mappings for every lane and depth', () => {
    for (let lane = 0; lane < 25; lane += 1) {
      const x = lane % 5;
      const y = Math.floor(lane / 5);
      const piDestination = y + 5 * ((2 * x + 3 * y) % 5);
      for (let z = 0; z < 64; z += 1) {
        const rhoDestination = (z + RHO_OFFSETS[lane]) % 64;
        expect(sourceForDestination(lane * 64 + rhoDestination, 'rho')).toBe(lane * 64 + z);
        expect(sourceForDestination(piDestination * 64 + z, 'pi')).toBe(lane * 64 + z);
        expect(sourceForDestination(lane * 64 + z, 'theta')).toBe(lane * 64 + z);
      }
    }
  });

  it('gives row, column, lane and slice outlines their actual Keccak dimensions', () => {
    const row = highlightBox({ kind: 'row', index: 0 });
    expect(row.dimensions.toArray()).toEqual([5.25, 1.05, 1.05]);
    expect(row.center.toArray()).toEqual([0, 2.1, -33.075]);

    const column = highlightBox({ kind: 'column', index: 4 });
    expect(column.dimensions.toArray()).toEqual([1.05, 5.25, 67.2]);
    expect(column.center.toArray()).toEqual([2.1, 0, 0]);

    const lane = highlightBox({ kind: 'lane', index: 24 });
    expect(lane.dimensions.toArray()).toEqual([1.05, 1.05, 67.2]);
    expect(lane.center.toArray()).toEqual([2.1, -2.1, 0]);

    const slice = highlightBox({ kind: 'slice', index: 63 });
    expect(slice.dimensions.toArray()).toEqual([5.25, 5.25, 1.05]);
    expect(slice.center.toArray()).toEqual([0, 0, 33.075]);
  });
});
