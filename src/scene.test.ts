import { describe, expect, it } from 'vitest';
import { RHO_OFFSETS } from './keccak';
import { highlightBox, sourceForDestination, thetaGuideBoxes, thetaGuideForBit } from './scene';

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

  it('marks the original bit, its parity column and both theta destination columns', () => {
    const guide = thetaGuideForBit(0);
    expect(guide).toEqual({ bit: 0, sourceX: 0, directX: 4, rotatedX: 1, z: 0, rotatedZ: 1 });
    const boxes = thetaGuideBoxes(guide);
    expect(boxes).toHaveLength(4);
    expect(boxes.map((box) => box.stage)).toEqual([0, 0, 1, 2]);
    expect(boxes[0].center.toArray()).toEqual([-2.1, 2.1, -33.075]);
    expect(boxes[1].center.toArray()).toEqual([-2.1, 0, -33.075]);
    expect(boxes[2].center.toArray()).toEqual([2.1, 0, -33.075]);
    expect(boxes[3].center.toArray()).toEqual([-1.05, 0, -32.025]);
    for (const box of boxes.slice(1)) expect(box.dimensions.toArray()).toEqual([1.05, 5.25, 1.05]);
  });

  it('wraps the rotated theta destination from depth 63 to depth 0', () => {
    const guide = thetaGuideForBit(63);
    expect(guide.rotatedZ).toBe(0);
    expect(thetaGuideBoxes(guide)[3].center.z).toBe(-33.075);
    expect(() => thetaGuideForBit(1600)).toThrow(RangeError);
  });
});
