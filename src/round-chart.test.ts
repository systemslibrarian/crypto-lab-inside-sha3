import { describe, expect, it } from 'vitest';
import { buildDefaultRoundSeries } from './round-chart';

describe('round chart data', () => {
  it('uses the supplied real and theta-off vectors and the independently checked parity vector', () => {
    const series = buildDefaultRoundSeries();
    expect(series.real).toHaveLength(24);
    expect(series.thetaOff).toHaveLength(24);
    expect(series.parityPair).toHaveLength(24);
    expect(series.real.slice(0, 5)).toEqual([23, 367, 811, 753, 781]);
    expect(series.thetaOff.slice(0, 5)).toEqual([2, 4, 8, 16, 31]);
    expect(series.parityPair.slice(0, 5)).toEqual([2, 42, 534, 822, 791]);
    expect(series.real[23]).toBe(778);
  });
});
