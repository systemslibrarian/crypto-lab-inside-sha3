import { ALL_STEPS_ON, buildTrace } from './keccak';
import { PARITY_PAIR, buildStateDifferenceTrace, completedRoundBits } from './experiments';

export interface RoundSeries {
  real: number[];
  thetaOff: number[];
  parityPair: number[];
}

export function buildDefaultRoundSeries(): RoundSeries {
  const message = new TextEncoder().encode('GOD IS LOVE');
  return {
    real: completedRoundBits(buildTrace(message, 0, ALL_STEPS_ON), 24),
    thetaOff: completedRoundBits(buildTrace(message, 0, { ...ALL_STEPS_ON, theta: false }), 24),
    parityPair: completedRoundBits(buildStateDifferenceTrace(message, PARITY_PAIR), 24),
  };
}

function points(values: readonly number[], width: number, height: number, maximum: number): string {
  const left = 48;
  const top = 18;
  const plotWidth = width - left - 18;
  const plotHeight = height - top - 38;
  return values.map((value, index) => {
    const x = left + (index / (values.length - 1)) * plotWidth;
    const y = top + plotHeight - (value / maximum) * plotHeight;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
}

export function renderRoundChart(container: HTMLElement, tableBody: HTMLElement, series = buildDefaultRoundSeries()): void {
  const width = 720;
  const height = 260;
  const maximum = 900;
  const grid = [0, 300, 600, 900].map((value) => {
    const y = 18 + (height - 56) - (value / maximum) * (height - 56);
    return `<line x1="48" y1="${y}" x2="702" y2="${y}" class="chart-grid"/><text x="40" y="${y + 4}" class="chart-label" text-anchor="end">${value}</text>`;
  }).join('');
  const rounds = [1, 6, 12, 18, 24].map((round) => {
    const x = 48 + ((round - 1) / 23) * 654;
    return `<text x="${x}" y="244" class="chart-label" text-anchor="middle">${round}</text>`;
  }).join('');
  container.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="round-chart-title round-chart-desc">
      <title id="round-chart-title">Changed bits after each completed Keccak round</title>
      <desc id="round-chart-desc">Real SHA-3 begins 23, 367, 811, 753, 781. Theta off begins 2, 4, 8, 16, 31. The documented parity pair begins 2, 42, 534, 822, 791. Diffusion counts do not prove security.</desc>
      ${grid}${rounds}
      <text x="375" y="258" class="chart-label" text-anchor="middle">Completed round</text>
      <polyline class="chart-line chart-real" points="${points(series.real, width, height, maximum)}"/>
      <polyline class="chart-line chart-theta-off" points="${points(series.thetaOff, width, height, maximum)}"/>
      <polyline class="chart-line chart-parity" points="${points(series.parityPair, width, height, maximum)}"/>
    </svg>`;
  tableBody.replaceChildren();
  for (let index = 0; index < 24; index += 1) {
    const row = document.createElement('tr');
    for (const value of [index + 1, series.real[index], series.thetaOff[index], series.parityPair[index]]) {
      const cell = document.createElement('td');
      cell.textContent = String(value);
      row.append(cell);
    }
    tableBody.append(row);
  }
}
