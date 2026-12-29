import { expect, test, type Page } from '@playwright/test';
import { boot, openExplore, openStep, startRho } from './gate';

type LabStats = {
  renderer: string;
  camera: string;
  instances: number;
  drawCalls: number;
  triangles: number;
  turn: number;
  elevation: number;
  frameIndex: number;
  flipped: boolean;
  switches: Record<string, boolean>;
  difference: { bits: number; positions: number; slices: number };
  thetaGuides: number;
  highlight: { kind: 'row' | 'column' | 'lane' | 'slice'; index: number } | null;
  activeExperiment: 'single' | 'parity';
  mixedAnswer: 'yes' | 'no' | null;
};

async function stats(page: Page): Promise<LabStats> {
  return page.evaluate(() => (window as unknown as { __INSIDE_SHA3_STATS__: () => LabStats }).__INSIDE_SHA3_STATS__());
}

async function projectedBit(page: Page, index: number): Promise<{ x: number; y: number }> {
  return page.evaluate((bit) => (window as unknown as { __projectBit: (index: number) => { x: number; y: number } }).__projectBit(bit), index);
}

/** Read the centre of a real drawn cube, never the neighbouring text counter. */
async function drawnCentre(page: Page, index: number): Promise<number[]> {
  return page.evaluate((bit) => {
    const canvas = document.querySelector<HTMLCanvasElement>('#sha3-canvas')!;
    const point = (window as unknown as { __projectBit: (index: number) => { x: number; y: number } }).__projectBit(bit);
    if (canvas.dataset.renderer === 'webgl') {
      const gl = canvas.getContext('webgl2')!;
      const x = Math.max(0, Math.min(gl.drawingBufferWidth - 1, Math.round(point.x * gl.drawingBufferWidth / canvas.clientWidth)));
      const y = Math.max(0, Math.min(gl.drawingBufferHeight - 1, gl.drawingBufferHeight - 1 - Math.round(point.y * gl.drawingBufferHeight / canvas.clientHeight)));
      const pixel = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return [...pixel];
    }
    const context = canvas.getContext('2d')!;
    const x = Math.max(0, Math.min(canvas.width - 1, Math.round(point.x * canvas.width / canvas.clientWidth)));
    const y = Math.max(0, Math.min(canvas.height - 1, Math.round(point.y * canvas.height / canvas.clientHeight)));
    return [...context.getImageData(x, y, 1, 1).data];
  }, index);
}

function lit(pixel: number[]): boolean {
  // The clear colour sums to 58. A solid cyan cube sums to 517 before any
  // colour-space conversion; faint cube centres are discarded/transparent.
  return pixel[3] > 0 && pixel[0] + pixel[1] + pixel[2] > 150;
}

test('the primary path is a real orthographic WebGL instanced mesh, not a labelled fallback', async ({ page }) => {
  await boot(page, 'dark');
  const current = await stats(page);
  expect(current.renderer).toBe('webgl');
  expect(current.camera).toBe('orthographic');
  expect(current.instances).toBe(1600);
  expect(current.drawCalls).toBeGreaterThanOrEqual(1);
  expect(current.triangles).toBe(1600 * 12);
  await expect(page.locator('#renderer-used')).toHaveText('WebGL · 1,600 individual bits');
});

test('the default flip shows the supplied six counts through round one', async ({ page }) => {
  await boot(page, 'dark');
  await page.locator('#flip-button').click();
  await expect(page.locator('#changed-bits')).toHaveText('1');
  await expect(page.locator('#mode-changes')).toHaveAttribute('aria-pressed', 'true');
  for (const [step, count] of [['Theta', '11'], ['Rho', '11'], ['Pi', '11'], ['Chi', '23'], ['Iota', '23']] as const) {
    await page.locator('#step-forward').click();
    await expect(page.locator('#round-label')).toContainText(step);
    await expect(page.locator('#changed-bits')).toHaveText(count);
  }
  await expect(page.locator('#step-history')).toBeVisible();
  await expect(page.locator('#step-history')).toHaveText('Load: 1 → theta: 11 → rho: 11 → pi: 11 → chi: 23 → iota: 23');
});

test('the two final digests and their 124-bit difference match the supplied known answers', async ({ page }) => {
  await boot(page, 'dark');
  await page.locator('#flip-button').click();
  await page.locator('#run-all').click();
  await expect(page.locator('#digest-a')).toHaveText('a1caf7b9c87859bc8fe482ff62a38111f4d3239db6877efc558b6e41e19e96c3');
  await expect(page.locator('#digest-b')).toHaveText('c5bf7c0afd1b6b7da3cc63d2ae5744cb475abf1d5a497e1033e11168b71c0972');
  await expect(page.locator('#digest-difference')).toHaveText('124 of 256 digest bits differ.');
  await expect(page.locator('#digest-badge')).toHaveAttribute('data-state', 'success');
});

test('an arbitrary flip can produce a non-printable byte and reports it in hex', async ({ page }) => {
  await boot(page, 'dark');
  await openExplore(page);
  await page.locator('#flip-bit').selectOption('6');
  await page.locator('#flip-button').click();
  await expect(page.locator('#state-status')).toContainText('Flipped bit 6');
  await expect(page.locator('#state-status')).toContainText('to 0x07');
  await expect(page.locator('#changed-bits')).toHaveText('1');
  await page.locator('#step-forward').click();
  await expect(page.locator('#changed-bits')).toHaveText('11');
});

test('every switched-off final result is named Not SHA-3 and never earns a match badge', async ({ page }) => {
  await boot(page, 'dark');
  await page.locator('#flip-button').click();
  await openExplore(page);
  const expected = { theta: 787, rho: 267, pi: 793, chi: 817, iota: 832 };
  for (const [step, count] of Object.entries(expected)) {
    await page.locator(`#switch-${step}`).uncheck();
    await expect(page.locator('#digest-panel')).toBeHidden();
    await page.locator('#run-all').click();
    await expect(page.locator('#digest-label')).toHaveText('Not SHA-3: a step is switched off');
    await expect(page.locator('#digest-badge')).toBeHidden();
    await expect(page.locator('#changed-bits')).toHaveText(String(count));
    await page.locator(`#switch-${step}`).check();
  }
});

test('message, flipped-bit and switch edits retire old counts, answers and digests', async ({ page }) => {
  await boot(page, 'dark');
  await startRho(page);
  await page.locator('#mixed-yes').click();
  await expect(page.locator('#mixed-record')).toContainText('Recorded: yes');
  await openExplore(page);
  await page.locator('#flip-bit').selectOption('1');
  await expect(page.locator('#mixed-record')).toHaveText('No answer recorded.');
  await expect(page.locator('#digest-panel')).toBeHidden();
  await expect(page.locator('#changed-bits')).toHaveText('—');

  await page.locator('#flip-button').click();
  await page.locator('#run-all').click();
  await expect(page.locator('#digest-panel')).toBeVisible();
  await page.locator('#switch-chi').uncheck();
  await expect(page.locator('#digest-panel')).toBeHidden();
  await expect(page.locator('#step-history')).toHaveText('No steps taken yet.');

  await openStep(page, 1);
  await page.locator('#message').fill('unapplied replacement');
  await expect(page.locator('#changed-bits')).toHaveText('—');
  await expect(page.locator('#digest-panel')).toBeHidden();
  await expect(page.locator('#step-forward')).toBeDisabled();
  await expect(page.locator('#try-rho')).toBeDisabled();
  await expect(page.locator('#flip-bit')).toBeDisabled();
  await expect(page.locator('#switch-rho')).toBeDisabled();
  await expect(page.locator('#step-history')).toContainText('unapplied changes');
});

test('the front projection aligns all depths and actual pixels reveal the rho-off slab only from the side', async ({ page }) => {
  await boot(page, 'dark');
  await startRho(page);
  expect((await stats(page)).turn).toBe(0);
  const near = await projectedBit(page, 0);
  const far = await projectedBit(page, 63);
  expect(far.x).toBeCloseTo(near.x, 8);
  expect(far.y).toBeCloseTo(near.y, 8);

  const front: boolean[] = [];
  for (let lane = 0; lane < 25; lane += 1) front.push(lit(await drawnCentre(page, lane * 64)));
  expect(front.filter(Boolean)).toHaveLength(25);
  await page.locator('#mixed-yes').click();
  expect((await stats(page)).turn).toBe(0); // recording an answer never turns the camera

  await page.locator('#side').click();
  const side: boolean[] = [];
  for (let z = 0; z < 64; z += 1) side.push(lit(await drawnCentre(page, z)));
  expect(side.filter(Boolean)).toHaveLength(5);
  expect(side.slice(0, 5).every(Boolean)).toBe(true);
  expect(side.slice(5).some(Boolean)).toBe(false);
});

test('theta, chi, iota and pi experiments report their distinct honest outcomes', async ({ page }) => {
  await boot(page, 'dark');
  await page.locator('#try-theta').click();
  await expect(page.locator('#theta-result')).toHaveText('Theta off · changed bits after rounds 1–5: 2, 4, 8, 16, 31. The change crawls.');
  await page.locator('#try-chi').click();
  await expect(page.locator('#chi-result')).toContainText('1 pattern across 5 messages, all five identical');
  await page.locator('#chi-real-button').click();
  await expect(page.locator('#chi-real-result')).toContainText('Real SHA-3: 5 different patterns across 5 messages.');
  await page.locator('#try-iota').click();
  await expect(page.locator('#iota-result')).toContainText('Equal: rotating every lane by 7 before all 24 rounds');
  await page.locator('#iota-real-button').click();
  await expect(page.locator('#iota-real-result')).toContainText('Real SHA-3: not equal.');
  await page.locator('#try-pi').click();
  await expect(page.locator('#pi-result')).toContainText('766 changed bits. This view still spreads; it does not show a failure.');
});

test('136 ASCII bytes and a shorter string with over 135 UTF-8 bytes are both refused; empty input is valid', async ({ page }) => {
  await boot(page, 'dark');
  await page.locator('#message').fill('a'.repeat(136));
  await page.locator('#message-form button[type=submit]').click();
  await expect(page.locator('#message')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#message-status')).toContainText('Refused: 136 UTF-8 bytes');

  await page.locator('#message').fill('é'.repeat(100));
  await expect(page.locator('#byte-count')).toHaveText('200 of 135 UTF-8 bytes');
  await page.locator('#message-form button[type=submit]').click();
  await expect(page.locator('#message-status')).toContainText('Refused: 200 UTF-8 bytes');
  expect((await page.locator('#message').inputValue()).length).toBe(100);

  await page.locator('#message').fill('');
  await page.locator('#message-form button[type=submit]').click();
  await expect(page.locator('#message-status')).toHaveText('Loaded 0 UTF-8 bytes.');
  await expect(page.locator('#flip-bit')).toBeDisabled();
  await expect(page.locator('#flip-button')).toBeDisabled();
  await expect(page.locator('#try-rho')).toBeDisabled();
});

test('negative claims, scope, exact citations and all four related labs remain visible', async ({ page }) => {
  await boot(page, 'dark');
  await expect(page.locator('#negative-claim')).toContainText('Half the bits changing does not prove a hash is secure.');
  await expect(page.locator('.workspace-intro')).toContainText('SHA-3 is a hash, not encryption: there is no key');
  await expect(page.locator('#capacity-note')).toBeVisible();
  await expect(page.locator('#capacity-note')).toContainText('The capacity is not secret');
  await expect(page.locator('#negative-claim')).toBeVisible();
  await expect(page.locator('.scope-note')).toContainText('Teaching model, not production crypto.');
  const reading = page.locator('#further-reading');
  await expect(reading).toBeVisible();
  expect(await reading.evaluate((element) => element.parentElement?.tagName)).not.toBe('MAIN');
  await expect(reading.getByRole('link', { name: 'doi:10.6028/NIST.FIPS.202', exact: true })).toHaveAttribute('href', 'https://doi.org/10.6028/NIST.FIPS.202');
  await expect(reading.getByRole('link', { name: 'doi:10.1007/978-3-642-38348-9_19', exact: true })).toHaveAttribute('href', 'https://doi.org/10.1007/978-3-642-38348-9_19');
  await expect(page.locator('.related-demos a')).toHaveCount(4);
});

test('theta shows four staged geometry guides and the axes follow the actual view', async ({ page }) => {
  await boot(page, 'dark');
  await page.locator('#flip-button').click();
  await page.locator('#step-forward').click();
  await expect(page.locator('#theta-guide')).toBeVisible();
  await expect(page.locator('#theta-guide')).toContainText('1 existing flip + 5 changes');
  await expect(page.locator('#theta-guide')).toContainText('= 11');
  expect((await stats(page)).thetaGuides).toBe(4);
  expect((await stats(page)).highlight).toBeNull();
  await expect(page.locator('#highlight-kind')).toHaveValue('none');
  await page.locator('#front').click();
  await expect(page.locator('#axis-note')).toHaveText('Front · x → · y ↓ · z comes toward you');
  await page.locator('#side').click();
  await expect(page.locator('#axis-note')).toHaveText('Side · z ← · y ↓');
});

test('the rho prediction hides every depth-count readout until an answer, then compares real SHA-3', async ({ page }) => {
  await boot(page, 'dark');
  await startRho(page);
  await expect(page.locator('#changed-positions')).toHaveText('25 / 25');
  await expect(page.locator('#changed-slices')).toHaveText('? / 64');
  await expect(page.locator('#view-announcement')).toContainText('depth count hidden until you answer');
  await expect(page.locator('#state-status')).toContainText('depth slices hidden until you record an answer');
  await expect(page.locator('#front-finding')).not.toContainText('5 of 64');
  await page.locator('#mixed-yes').click();
  expect((await stats(page)).turn).toBe(0);
  expect((await stats(page)).mixedAnswer).toBe('yes');
  await expect(page.locator('#changed-slices')).toHaveText('5 / 64');
  await expect(page.locator('#view-announcement')).toContainText('5 of 64 slices changed');
  await expect(page.locator('#front-finding')).toContainText('Real SHA-3: 64 of 64 slices. Rho off: 5 of 64.');
  await expect(page.locator('#mixed-record')).toContainText('Recorded: yes');
  await expect(page.locator('#turn-note')).toBeVisible();
  await expect(page.locator('#turn-note')).toContainText('You said it looks mixed. Now press Side');
  await page.locator('#side').click();
  await expect(page.locator('#turn-note')).toContainText('stuck in 5 of 64 slices');
  await expect(page.locator('#turn-note')).toContainText('real SHA-3 it reaches 64');
});

test('the rho depth count stays hidden on every step until an answer, not only at round 5', async ({ page }) => {
  await boot(page, 'dark');
  await startRho(page);
  const concealed = async () => {
    await expect(page.locator('#changed-slices')).toHaveText('? / 64');
    await expect(page.locator('#view-announcement')).toContainText('depth count hidden until you answer');
    await expect(page.locator('#state-status')).toContainText('depth slices hidden until you record an answer');
    for (const id of ['#front-finding', '#turn-note', '#prediction-question', '#state-status']) {
      await expect(page.locator(id)).not.toContainText('of 64');
    }
  };
  await page.locator('#step-forward').click();
  await concealed();
  await openStep(page, 3);
  await expect(page.locator('#prediction-controls')).toBeVisible();
  await expect(page.locator('#mixed-yes')).toBeEnabled();
  await page.locator('#step-back').click();
  await page.locator('#step-back').click();
  await concealed();
  await expect(page.locator('#prediction-controls')).toBeHidden();
  await expect(page.locator('#front-finding')).toContainText('Run to round 5');
  await openStep(page, 2);
  await page.locator('#run-all').click();
  await concealed();
  await openExplore(page);
  await page.locator('#jump-round').selectOption('5');
  await page.locator('#jump-button').click();
  await concealed();
  await openStep(page, 3);
  await page.locator('#mixed-no').click();
  await expect(page.locator('#changed-slices')).toHaveText('5 / 64');
  await page.locator('#step-forward').click();
  await expect(page.locator('#changed-slices')).toHaveText('6 / 64');
  await expect(page.locator('#front-finding')).toContainText('Rho off: 6 of 64.');
});

test('the front block, the question and both answers share the screen on tablets, narrow windows and phones', async ({ page }) => {
  for (const [width, height] of [[744, 1133], [820, 1180], [861, 768], [1000, 768], [390, 844], [390, 664], [360, 740]]) {
    await page.setViewportSize({ width, height });
    await boot(page, 'dark');
    await startRho(page);
    const read = () => page.evaluate(() => {
      const box = (selector: string) => {
        const { top, bottom, left, right } = document.querySelector(selector)!.getBoundingClientRect();
        return { top, bottom, left, right };
      };
      const reachable = (selector: string) => {
        const element = document.querySelector(selector)!;
        const { top, bottom, left, right } = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
      };
      return {
        header: box('.cl-topbar, header').bottom, viewport: box('#viewport'), question: box('#prediction-question'),
        yes: box('#mixed-yes'), no: box('#mixed-no'), reachable: reachable('#mixed-yes') && reachable('#mixed-no'),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    // The scroll and the block's height change are both animated.
    await expect.poll(async () => (await read()).no.bottom, { message: `${width}x${height}` }).toBeLessThanOrEqual(height);
    await page.waitForTimeout(400);
    const at = await read();
    const size = `${width}x${height} ${JSON.stringify(at)}`;
    expect(at.viewport.top, size).toBeGreaterThanOrEqual(at.header - 1);
    expect(at.viewport.bottom, size).toBeLessThanOrEqual(height);
    if (width <= 860) expect(at.question.top, size).toBeGreaterThanOrEqual(at.viewport.bottom);
    expect(at.no.bottom, size).toBeLessThanOrEqual(height);
    expect(at.no.top, size).toBe(at.yes.top);
    expect(at.no.left, size).toBeGreaterThan(at.yes.right);
    expect(at.reachable, size).toBe(true);
    expect(at.overflow, size).toBe(0);
  }
});

test('the parity pair cancels theta and never presents its state experiment as a digest test', async ({ page }) => {
  await boot(page, 'dark');
  await page.locator('#try-parity').click();
  expect((await stats(page)).activeExperiment).toBe('parity');
  expect((await stats(page)).frameIndex).toBe(1);
  await expect(page.locator('#changed-bits')).toHaveText('2');
  await expect(page.locator('#theta-guide')).toBeHidden();
  await expect(page.locator('#parity-result')).toContainText('2, 42, 534, 822, 791');
  await page.locator('#step-forward').click();
  await expect(page.locator('#changed-bits')).toHaveText('2');
  await openExplore(page);
  await page.locator('#jump-round').selectOption('2');
  await page.locator('#jump-button').click();
  await expect(page.locator('#changed-bits')).toHaveText('42');
  await page.locator('#run-all').click();
  await expect(page.locator('#digest-panel')).toBeHidden();
});

test('the chart draws three distinct series and exposes all 24 rows', async ({ page }) => {
  await boot(page, 'dark');
  await expect(page.locator('#round-chart svg')).toBeVisible();
  await expect(page.locator('#round-chart polyline')).toHaveCount(3);
  await expect(page.locator('#round-chart-data tr')).toHaveCount(24);
  await expect(page.locator('#round-chart-data tr').nth(0).locator('td')).toHaveText(['1', '23', '2', '2']);
  await expect(page.locator('#round-chart-data tr').nth(1).locator('td')).toHaveText(['2', '367', '4', '42']);
  await expect(page.locator('#round-chart-data tr').nth(2).locator('td')).toHaveText(['3', '811', '8', '534']);
});

test('rho answers sit beside their question, phone pinning survives answering, and other experiments replace rho copy', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await boot(page, 'dark');
  await startRho(page);
  await expect(page.locator('#prediction-controls')).toBeVisible();
  const laptop = await page.evaluate(() => {
    const box = (selector: string) => {
      const rect = document.querySelector(selector)!.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    };
    return { question: box('#prediction-question'), yes: box('#mixed-yes'), canvas: box('#sha3-canvas') };
  });
  expect(laptop.yes.top).toBeGreaterThanOrEqual(laptop.question.bottom);
  expect(laptop.yes.top - laptop.question.bottom).toBeLessThan(64);
  expect(laptop.yes.bottom).toBeLessThanOrEqual(768);
  expect(laptop.canvas.top).toBeLessThan(768);
  expect(laptop.canvas.bottom).toBeGreaterThan(0);
  await page.locator('#mixed-yes').click();
  await expect(page.locator('#front-finding')).toContainText('Answer recorded.');

  await page.locator('#try-theta').click();
  await expect(page.locator('#front-finding')).toContainText('Modified run: theta off.');
  await expect(page.locator('#front-finding')).not.toContainText('Set up rho off');
  await expect(page.locator('#prediction-controls')).toBeHidden();
  await page.locator('#try-parity').click();
  await expect(page.locator('#front-finding')).toContainText('Two bits flipped in one column');
  await expect(page.locator('#front-finding')).not.toContainText('Set up rho off');

  await page.setViewportSize({ width: 360, height: 800 });
  await boot(page, 'dark');
  await startRho(page);
  const phone = await page.evaluate(() => {
    const rect = (selector: string) => {
      const box = document.querySelector(selector)!.getBoundingClientRect();
      return { top: box.top, bottom: box.bottom };
    };
    return {
      scene: rect('.scene-visual'),
      viewport: rect('#viewport'),
      question: rect('#prediction-question'),
      yes: rect('#mixed-yes'),
      position: getComputedStyle(document.querySelector('.scene-visual')!).position,
    };
  });
  expect(phone.position).toBe('sticky');
  expect(phone.scene.top).toBeCloseTo(64, 1);
  expect(phone.viewport.top).toBeGreaterThanOrEqual(64);
  expect(phone.viewport.bottom).toBeLessThanOrEqual(800);
  expect(phone.yes.top - phone.question.bottom).toBeLessThan(64);
  expect(phone.yes.bottom).toBeLessThanOrEqual(800);
  await page.locator('#mixed-yes').click();
  const after = await page.evaluate(() => {
    const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    return { scene: rect('.scene-visual').top, sceneBottom: rect('.scene-visual').bottom, noteTop: rect('#turn-note').top, noteBottom: rect('#turn-note').bottom };
  });
  expect(after.scene).toBeCloseTo(64, 1);
  expect(after.noteTop).toBeGreaterThanOrEqual(after.sceneBottom);
  expect(after.noteBottom).toBeLessThanOrEqual(800);
});

test('the workspace keeps controls near the block on a laptop and compacts Side on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await boot(page, 'dark');
  await page.locator('#flip-button').click();
  const geometry = await page.evaluate(() => {
    const box = (selector: string) => {
      const rect = document.querySelector(selector)!.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    };
    return {
      canvas: box('#sha3-canvas'), forward: box('#step-forward'), path: box('#path-body-2 #run-on'),
      scenePosition: getComputedStyle(document.querySelector('.scene-pane')!).position,
    };
  });
  expect(geometry.scenePosition).toBe('sticky');
  expect(geometry.canvas.top).toBeLessThan(768);
  for (const control of [geometry.forward, geometry.path]) {
    expect(control.top).toBeGreaterThanOrEqual(0);
    expect(control.bottom).toBeLessThanOrEqual(768);
  }

  await page.setViewportSize({ width: 360, height: 800 });
  await page.locator('#side').click();
  await expect(page.locator('#viewport')).toHaveCSS('height', '180px');
  const mobile = await page.evaluate(() => ({
    position: getComputedStyle(document.querySelector('.scene-visual')!).position,
    sideHeight: document.querySelector('#viewport')!.getBoundingClientRect().height,
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(mobile.position).toBe('sticky');
  expect(mobile.sideHeight).toBe(180);
  expect(mobile.scrollWidth).toBe(mobile.width);
});

test('a student arrives at the block with one clear action, and the result of that action is on screen', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await boot(page, 'dark');
  const read = () => page.evaluate(() => {
    const box = (selector: string) => {
      const { top, bottom } = document.querySelector(selector)!.getBoundingClientRect();
      return { top, bottom };
    };
    return {
      header: box('.cl-topbar').bottom, block: box('#viewport'), flip: box('#flip-button'), forward: box('#step-forward'),
      explanation: box('#step-explanation'),
      controls: [...document.querySelectorAll<HTMLElement>('#workspace :is(button, input, select, textarea)')]
        .filter((element) => element.checkVisibility()).length,
    };
  });
  const arrival = await read();
  expect(arrival.block.top).toBeLessThan(768 * 0.6);
  expect(arrival.block.bottom).toBeLessThanOrEqual(768);
  expect(arrival.flip.bottom).toBeLessThanOrEqual(768);
  expect(arrival.controls).toBeLessThanOrEqual(12);

  await page.locator('#flip-button').click();
  await page.locator('#step-forward').click();
  const stepped = await read();
  for (const part of [stepped.block, stepped.forward, stepped.explanation]) {
    expect(part.top).toBeGreaterThanOrEqual(stepped.header);
    expect(part.bottom).toBeLessThanOrEqual(768);
  }
  await expect(page.locator('#path-1')).toContainText('Done');
  await expect(page.locator('#path-next')).toBeHidden();
  for (let step = 0; step < 4; step += 1) await page.locator('#step-forward').click();
  await page.locator('#path-next').click();
  await expect(page.locator('#try-rho')).toBeFocused();
});

test('nothing on the page gives away the rho answer before the student predicts', async ({ page }) => {
  await boot(page, 'dark');
  await openStep(page, 3);
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const text = (await page.locator('main').innerText()).toLowerCase();
    for (const spoiler of ['fool', ' thin', 'slab', 'can hide', '5 of 64', 'stuck']) expect(text).not.toContain(spoiler);
  }
  await expect(page.locator('#front-locked')).toBeVisible();
  await expect(page.locator('#front-answer')).toBeHidden();
  await page.locator('#try-rho').click();
  await page.locator('#mixed-no').click();
  await expect(page.locator('#front-locked')).toBeHidden();
  await expect(page.locator('#front-answer')).toBeVisible();
});

test('the color key names every color the current view uses', async ({ page }) => {
  await boot(page, 'dark');
  const key = page.locator('#color-key li');
  await expect(key).toHaveText(['the message can reach these', 'it never touches these directly', 'solid = 1, outline = 0']);
  const swatch = (name: string) => page.locator(`.key-swatch[data-swatch="${name}"]`).evaluate((element) => getComputedStyle(element).backgroundColor);
  // The same hex values the renderer fills rate and capacity cubes with.
  expect(await swatch('reach')).toBe('rgb(76, 201, 240)');
  expect(await swatch('capacity')).toBe('rgb(255, 184, 77)');
  await page.locator('#flip-button').click();
  await expect(key).toHaveText(['differs between the two runs', 'same in both']);
  await page.locator('#step-forward').click();
  await expect(key).toHaveText(['differs', 'column theta reads', 'columns it changes']);
});

test('each step moves for about a second and can be replayed; reduced motion shows before and after instead', async ({ page }) => {
  type Motion = { animating: boolean; lastDuration: number; replayingBefore: boolean; frameIndex: number };
  const motion = () => page.evaluate(() => (window as unknown as { __INSIDE_SHA3_STATS__: () => Motion }).__INSIDE_SHA3_STATS__());
  await boot(page, 'dark');
  await page.locator('#flip-button').click();
  await page.locator('#step-forward').click();
  await page.locator('#step-forward').click();
  expect((await motion()).animating).toBe(false);
  await page.locator('#replay').click();
  expect((await motion()).replayingBefore).toBe(true);
  await expect(page.locator('#replay-note')).toHaveText('Before this step');
  await expect(page.locator('#replay-note')).toBeVisible();
  await expect(page.locator('#replay-note')).toBeHidden();
  expect(await motion()).toMatchObject({ replayingBefore: false, frameIndex: 2 });

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('#replay').click();
  const moving = await motion();
  expect(moving).toMatchObject({ animating: true, frameIndex: 2 });
  expect(moving.lastDuration).toBeGreaterThanOrEqual(900);
  await expect.poll(async () => (await motion()).animating).toBe(false);
  await page.locator('#step-forward').click();
  expect(await motion()).toMatchObject({ animating: true, frameIndex: 3 });
  await page.locator('#step-back').click();
  expect(await motion()).toMatchObject({ animating: false, frameIndex: 2 });
});

test('every experiment card runs from its own button and brings the block and its result into view', async ({ page }) => {
  for (const [width, height] of [[1366, 768], [390, 740]]) {
    await page.setViewportSize({ width, height });
    await boot(page, 'dark');
    await expect(page.locator('.experiment-grid article')).toHaveCount(6);
    for (const id of ['try-theta', 'try-parity', 'try-pi', 'try-chi', 'try-iota']) {
      await expect(page.locator(`article #${id}`)).toHaveCount(1);
      await page.locator(`#${id}`).click();
      await expect(page.locator('#workspace-result')).toBeVisible();
      const at = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        return { header: box('.cl-topbar').bottom, top: box('#viewport').top, bottom: box('#viewport').bottom, result: box('#workspace-result').top };
      });
      expect(at.top, id).toBeGreaterThanOrEqual(at.header);
      expect(at.bottom, id).toBeLessThanOrEqual(height);
      expect(at.result, id).toBeLessThan(height - 24);
    }
    await expect(page.locator('#theta-result')).toContainText('2, 4, 8, 16, 31');
    await page.locator('#rho-card-button').click();
    await expect(page.locator('#path-body-3')).toBeVisible();
  }
});

test('a model answer opens only after the student writes one', async ({ page }) => {
  await boot(page, 'dark');
  await expect(page.locator('#chi-model')).toBeHidden();
  await expect(page.locator('#chi-compare')).toBeDisabled();
  await page.locator('#chi-answer').fill('   ');
  await expect(page.locator('#chi-compare')).toBeDisabled();
  await page.locator('#chi-answer').fill('It is predictable.');
  await page.locator('#chi-compare').click();
  await expect(page.locator('#chi-model')).toContainText('changes the same cubes in every message');
});
