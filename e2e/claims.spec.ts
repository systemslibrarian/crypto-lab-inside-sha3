import { expect, test, type Page } from '@playwright/test';
import { boot } from './gate';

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
  await expect(page.locator('#renderer-used')).toContainText('one instanced mesh');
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
  await page.locator('#try-rho').click();
  await page.locator('#mixed-yes').click();
  await expect(page.locator('#mixed-record')).toContainText('Recorded: yes');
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
  await page.locator('#try-rho').click();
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
  await expect(page.locator('#theta-result')).toHaveText('Theta off · changed bits after rounds 1–5: 2, 4, 8, 16, 31.');
  await page.locator('#try-chi').click();
  await expect(page.locator('#chi-result')).toContainText('1 unique final difference pattern across 5 messages');
  await expect(page.locator('#chi-result')).toContainText('all five are identical');
  await page.locator('#try-iota').click();
  await expect(page.locator('#iota-result')).toContainText('Equal: rotating every lane by 7 before all 24 rounds');
  await page.locator('#try-pi').click();
  await expect(page.locator('#pi-result')).toContainText('766 changed bits. This picture does not show a failure.');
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
  await expect(page.locator('#load')).toContainText('SHA-3 is a hash, not encryption: there is no key');
  await expect(page.locator('#step-explanation')).toContainText('The capacity is not secret');
  await expect(page.locator('.scope-note')).toContainText('Teaching model, not production crypto.');
  const reading = page.locator('#further-reading');
  await expect(reading).toBeVisible();
  expect(await reading.evaluate((element) => element.parentElement?.tagName)).not.toBe('MAIN');
  await expect(reading.getByRole('link', { name: 'doi:10.6028/NIST.FIPS.202', exact: true })).toHaveAttribute('href', 'https://doi.org/10.6028/NIST.FIPS.202');
  await expect(reading.getByRole('link', { name: 'doi:10.1007/978-3-642-38348-9_19', exact: true })).toHaveAttribute('href', 'https://doi.org/10.1007/978-3-642-38348-9_19');
  await expect(page.locator('.related-demos a')).toHaveCount(4);
});
