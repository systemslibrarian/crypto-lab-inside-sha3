import { expect, test, type Page } from '@playwright/test';
import { boot, openExplore, openStep } from './gate';

type FlowStats = {
  renderer: string;
  turn: number;
  elevation: number;
  zoom: number;
  highlight: { kind: 'row' | 'column' | 'lane' | 'slice'; index: number } | null;
  frameIndex: number;
  difference: { bits: number; positions: number; slices: number };
};

async function stats(page: Page): Promise<FlowStats> {
  return page.evaluate(() => (window as unknown as { __INSIDE_SHA3_STATS__: () => FlowStats }).__INSIDE_SHA3_STATS__());
}

async function activate(page: Page, selector: string): Promise<void> {
  if (test.info().project.name === 'flows-mobile') await page.locator(selector).tap();
  else await page.locator(selector).click();
}

test('step back, step forward, play/pause, completed-round jumps and run-all drive the real trace', async ({ page }) => {
  await boot(page, 'dark');
  await activate(page, '#flip-button');
  await activate(page, '#step-forward');
  await expect(page.locator('#changed-bits')).toHaveText('11');
  await activate(page, '#step-back');
  await expect(page.locator('#changed-bits')).toHaveText('1');
  await activate(page, '#step-forward');
  await expect(page.locator('#changed-bits')).toHaveText('11');

  await openExplore(page);
  await activate(page, '#play');
  await expect(page.locator('#play')).toHaveText('Pause');
  await expect.poll(async () => (await stats(page)).frameIndex, { timeout: 10_000 }).toBeGreaterThan(3);
  await activate(page, '#play');
  const paused = (await stats(page)).frameIndex;
  await page.waitForTimeout(1600);
  expect((await stats(page)).frameIndex).toBe(paused);

  await page.locator('#jump-round').selectOption('2');
  await activate(page, '#jump-button');
  expect((await stats(page)).frameIndex).toBe(10);
  await expect(page.locator('#changed-bits')).toHaveText('367');
  await activate(page, '#run-all');
  expect((await stats(page)).frameIndex).toBe(120);
  await expect(page.locator('#digest-panel')).toBeVisible();
  await expect(page.locator('#play')).toBeDisabled();
});

test('canvas keyboard rotation, zoom, slider, Front, Side, Overview and Reset have observable effects', async ({ page }) => {
  await boot(page, 'dark');
  const canvas = page.locator('#sha3-canvas');
  await canvas.focus();
  await page.keyboard.press('f');
  expect((await stats(page)).turn).toBe(0);
  expect((await stats(page)).elevation).toBe(0);
  await page.keyboard.press('s');
  expect((await stats(page)).turn).toBe(90);
  await page.keyboard.press('Home');
  expect((await stats(page)).turn).toBe(45);
  expect((await stats(page)).elevation).toBe(28);
  await page.keyboard.press('ArrowLeft');
  expect((await stats(page)).turn).toBe(40);
  await page.keyboard.press('ArrowUp');
  expect((await stats(page)).elevation).toBe(33);

  const zoom = (await stats(page)).zoom;
  await openExplore(page);
  await activate(page, '#zoom-in');
  expect((await stats(page)).zoom).toBeGreaterThan(zoom);
  await activate(page, '#zoom-out');
  expect((await stats(page)).zoom).toBeCloseTo(zoom, 8);

  await page.locator('#turn').focus();
  await page.locator('#turn').press('Home');
  expect((await stats(page)).turn).toBe(0);
  await page.locator('#turn').press('End');
  expect((await stats(page)).turn).toBe(90);
  await activate(page, '#overview');
  expect((await stats(page)).turn).toBe(45);
  await activate(page, '#front');
  expect((await stats(page)).turn).toBe(0);
  await activate(page, '#side');
  expect((await stats(page)).turn).toBe(90);
  await activate(page, '#camera-reset');
  expect((await stats(page)).turn).toBe(45);
  expect((await stats(page)).elevation).toBe(28);
  await expect(page.locator('#axis-note')).toHaveText('Angled · x / y ↓ / z');
});

test('outlines start empty, then row, column, lane and slice expose their names and correct index ranges', async ({ page }) => {
  await boot(page, 'dark');
  await expect(page.locator('#highlight-kind')).toHaveValue('none');
  await expect(page.locator('#highlight-index')).toBeDisabled();
  await expect(page.locator('#outline-name')).toHaveText('No outline selected.');
  expect((await stats(page)).highlight).toBeNull();
  await openExplore(page);
  await page.locator('#highlight-kind').selectOption('row');
  await expect(page.locator('#highlight-index')).toBeEnabled();
  await expect(page.locator('#outline-name')).toHaveText('Row y=0, z=0 · 5 bits');
  expect((await stats(page)).highlight).toEqual({ kind: 'row', index: 0 });
  await page.locator('#highlight-kind').selectOption('column');
  await page.locator('#highlight-index').fill('4');
  await expect(page.locator('#outline-name')).toHaveText('Column x=4 · 5 lanes');
  await page.locator('#highlight-kind').selectOption('lane');
  await expect(page.locator('#highlight-index')).toHaveAttribute('max', '24');
  await page.locator('#highlight-index').fill('24');
  await expect(page.locator('#outline-name')).toHaveText('Lane (x=4, y=4) · 64 bits');
  await page.locator('#highlight-kind').selectOption('slice');
  await expect(page.locator('#highlight-index')).toHaveAttribute('max', '63');
  await page.locator('#highlight-index').fill('63');
  await expect(page.locator('#outline-name')).toHaveText('Slice z=63 · 25 bits');
  await activate(page, '#clear-highlight');
  await expect(page.locator('#highlight-kind')).toHaveValue('none');
  await expect(page.locator('#highlight-index')).toBeDisabled();
  await expect(page.locator('#outline-name')).toHaveText('No outline selected.');
  expect((await stats(page)).highlight).toBeNull();
});

test('the Canvas 2D fallback preserves every switch, all 24 rounds and the front-to-side lesson', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
      return original.call(this, type, ...args);
    } as typeof original;
  });
  await boot(page, 'dark');
  await expect(page.locator('#sha3-canvas')).toHaveAttribute('data-renderer', 'canvas-2d');
  await expect(page.locator('#renderer-used')).toContainText('same 1,600-bit model');
  await activate(page, '#flip-button');
  await openExplore(page);
  const expected = { theta: 787, rho: 267, pi: 793, chi: 817, iota: 832 };
  for (const [step, count] of Object.entries(expected)) {
    await page.locator(`#switch-${step}`).uncheck();
    await activate(page, '#run-all');
    await expect(page.locator('#changed-bits')).toHaveText(String(count));
    await expect(page.locator('#digest-label')).toHaveText('Not SHA-3: a step is switched off');
    await page.locator(`#switch-${step}`).check();
  }
  await openStep(page, 3);
  await activate(page, '#try-rho');
  await expect(page.locator('#changed-positions')).toHaveText('25 / 25');
  await expect(page.locator('#changed-slices')).toHaveText('? / 64');
  await activate(page, '#mixed-no');
  await expect(page.locator('#mixed-record')).toContainText('Recorded: no');
  await expect(page.locator('#changed-slices')).toHaveText('5 / 64');
  await activate(page, '#side');
  expect((await stats(page)).turn).toBe(90);
  await activate(page, '#mode-bits');
  await expect(page.locator('#mode-bits')).toHaveAttribute('aria-pressed', 'true');
  await activate(page, '#mode-changes');
  await expect(page.locator('#mode-changes')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#highlight-kind').selectOption('slice');
  await page.locator('#highlight-index').fill('63');
  await expect(page.locator('#outline-name')).toHaveText('Slice z=63 · 25 bits');
  await activate(page, '#clear-highlight');
  await expect(page.locator('#highlight-kind')).toHaveValue('none');
  await expect(page.locator('#highlight-index')).toBeDisabled();
  await expect(page.locator('#outline-name')).toHaveText('No outline selected.');
  expect((await stats(page)).highlight).toBeNull();
});

test('a 360px viewport has no page overflow and keeps the complete lesson touch-usable', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await boot(page, 'dark');
  const sizes = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
  expect(sizes.scroll).toBeLessThanOrEqual(sizes.width);
  const shortControls = await page.locator('button:visible, select:visible, input[type=range]:visible').evaluateAll((elements) =>
    elements.map((element) => ({ id: element.id, height: element.getBoundingClientRect().height }))
      .filter((element) => element.height < 44)
  );
  expect(shortControls).toEqual([]);
  await activate(page, '#flip-button');
  await activate(page, '#step-forward');
  await expect(page.locator('#changed-bits')).toHaveText('11');
  await openStep(page, 3);
  await activate(page, '#try-rho');
  await activate(page, '#mixed-yes');
  await activate(page, '#side');
  expect((await stats(page)).turn).toBe(90);
  await openStep(page, 2);
  await activate(page, '#run-all');
  await expect(page.locator('#digest-label')).toHaveText('Not SHA-3: a step is switched off');
  const finalSizes = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
  expect(finalSizes.scroll).toBeLessThanOrEqual(finalSizes.width);
});

test('header navigation buttons have matching 44px boxes and vertically centred icons', async ({ page }) => {
  await boot(page, 'dark');
  const controls = await page.locator('.cl-btn').evaluateAll((buttons) => buttons.map((button) => {
    const box = button.getBoundingClientRect();
    const icon = button.querySelector('svg')!.getBoundingClientRect();
    return {
      top: box.top,
      height: box.height,
      iconOffset: (icon.top + icon.height / 2) - (box.top + box.height / 2),
    };
  }));
  expect(controls).toHaveLength(2);
  for (const control of controls) {
    expect(control.height).toBe(44);
    expect(Math.abs(control.iconOffset)).toBeLessThanOrEqual(0.01);
  }
  expect(Math.abs(controls[0].top - controls[1].top)).toBeLessThanOrEqual(0.01);
});
