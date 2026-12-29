import './styles.css';
import {
  ALL_STEPS_ON, RATE_BYTES, STEP_NAMES, buildTrace, bytesToHex, differenceKey, digestDifferenceBits,
  digestFromState, flipMessageBit, iotaOffRotationCommutes, oneBlockState, sha3_256,
  type KeccakState, type StepName, type StepSwitches, type TraceFrame,
} from './keccak';
import { STEP_DURATION, Sha3Scene, thetaGuideForBit } from './scene';
import { PARITY_PAIR, PARITY_ROUNDS, buildStateDifferenceTrace } from './experiments';
import { renderRoundChart } from './round-chart';
import { watchExhibitStrip } from './exhibit-strip';

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => document.querySelector<T>(selector)!;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const DEFAULT_TEXT = 'GOD IS LOVE';
const EXPECTED_DEFAULT = [
  'a1caf7b9c87859bc8fe482ff62a38111f4d3239db6877efc558b6e41e19e96c3',
  'c5bf7c0afd1b6b7da3cc63d2ae5744cb475abf1d5a497e1033e11168b71c0972',
];
const STEP_COPY: Record<StepName, { title: string; plain: string; detail: string }> = {
  theta: { title: 'Theta · column parity', plain: 'Each bit is mixed with two neighboring columns.', detail: 'Parity asks one question about a column: does it hold an odd or even number of 1s?' },
  rho: { title: 'Rho · lane rotations', plain: 'Each lane slides along the depth by its own amount.', detail: 'The bit count does not change; the bits move along z.' },
  pi: { title: 'Pi · lane permutation', plain: 'Lanes trade places.', detail: 'Source (x,y) moves to (y, 2x + 3y mod 5).' },
  chi: { title: 'Chi · nonlinear rows', plain: 'Each row of five is combined with AND and NOT.', detail: 'This is the only nonlinear step. It breaks plain-XOR structure.' },
  iota: { title: 'Iota · round constant', plain: 'A fixed constant is mixed into lane (0,0).', detail: 'Both copies receive the same constant, so their difference is unchanged.' },
};

let message = encoder.encode(DEFAULT_TEXT);
let flippedBit = 0;
let switches: StepSwitches = { ...ALL_STEPS_ON };
let trace = buildTrace(message, flippedBit, switches);
let frameIndex = 0;
let flipped = false;
let mode: 'bits' | 'changes' = 'bits';
let playTimer: number | null = null;
let staleInput = false;
let currentTurn = 45;
let mixedAnswer: 'yes' | 'no' | null = null;
let activeExperiment: 'single' | 'parity' = 'single';
let realTrace: TraceFrame[] | null = null;
let pathStep = 1;
/** Guided-path steps the student has finished since the message or bit last changed. */
const finished = new Set<number>();
let replayTimer: number | null = null;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const KEY = {
  bits: [['reach', 'the message can reach these'], ['capacity', 'it never touches these directly'], ['zero', 'solid = 1, outline = 0']],
  changes: [['changed', 'differs between the two runs'], ['zero', 'same in both']],
  theta: [['changed', 'differs'], ['reads', 'column theta reads'], ['writes', 'columns it changes']],
} as const;

function bitsFromState(state: KeccakState): Uint8Array {
  const bits = new Uint8Array(1600);
  for (let lane = 0; lane < 25; lane += 1) {
    for (let z = 0; z < 64; z += 1) bits[lane * 64 + z] = Number((state[lane] >> BigInt(z)) & 1n);
  }
  return bits;
}

function displayBits(frame: TraceFrame): Uint8Array {
  if (!flipped || mode === 'bits') return bitsFromState(frame.a);
  const bits = new Uint8Array(1600);
  for (let lane = 0; lane < 25; lane += 1) {
    const difference = frame.a[lane] ^ frame.b[lane];
    for (let z = 0; z < 64; z += 1) bits[lane * 64 + z] = Number((difference >> BigInt(z)) & 1n);
  }
  return bits;
}

function formatByte(byte: number): string {
  return byte >= 0x20 && byte <= 0x7e ? `“${String.fromCharCode(byte)}” (0x${byte.toString(16).padStart(2, '0')})` : `0x${byte.toString(16).padStart(2, '0')}`;
}

function stopPlaying(): void {
  if (playTimer !== null) window.clearTimeout(playTimer);
  playTimer = null;
  $('#play').textContent = 'Play';
  $('#play').setAttribute('aria-pressed', 'false');
}

/** The first round plays slowly enough to follow; later rounds speed up. */
function playNext(): void {
  const slow = frameIndex < 5;
  playTimer = window.setTimeout(() => {
    if (frameIndex >= 120) { stopPlaying(); return; }
    frameIndex += 1;
    renderFrame(true, slow ? STEP_DURATION : 340);
    if (frameIndex >= 120) stopPlaying();
    else playNext();
  }, slow ? STEP_DURATION + 250 : 420);
}

const EXPERIMENT_BUTTONS = ['#try-theta', '#try-parity', '#try-rho', '#try-pi', '#try-chi', '#try-iota', '#rho-card-button'];
function setExperimentControlsDisabled(disabled: boolean): void {
  for (const id of EXPERIMENT_BUTTONS) $<HTMLButtonElement>(id).disabled = disabled;
}

/** Card results name their own settings, so another experiment does not retire them. */
function clearCards(): void {
  for (const id of ['#chi-result', '#iota-result', '#theta-result', '#parity-result', '#pi-result']) $(id).textContent = 'Not run yet.';
}

function setResult(text: string | null): void {
  $('#workspace-result').textContent = text ?? '';
  $('#workspace-result').hidden = !text;
  $('#back-to-experiments').hidden = !text;
}

function clearResults(): void {
  stopPlaying();
  mixedAnswer = null;
  for (const id of ['#mixed-yes', '#mixed-no']) $(id).setAttribute('aria-pressed', 'false');
  $('#mixed-record').textContent = 'No answer recorded.';
  setResult(null);
  $('#digest-panel').hidden = true;
  $('#digest-badge').hidden = true;
  $('#digest-badge').removeAttribute('data-state');
  $('#step-history').textContent = 'No steps taken yet.';
}

const scene = new Sha3Scene($<HTMLCanvasElement>('#sha3-canvas'), $('#viewport'), (turn, elevation) => {
  currentTurn = turn;
  $<HTMLInputElement>('#turn').value = String(Math.round(turn));
  const view = turn === 0 && elevation === 0 ? 'front' : turn === 90 && elevation === 0 ? 'side' : 'overview';
  $('#viewport').dataset.view = view;
  $('#axis-note').textContent = view === 'front' ? 'Front · x → · y ↓ · z comes toward you' : view === 'side' ? 'Side · z ← · y ↓' : 'Angled · x / y ↓ / z';
  $('#turn-output').textContent = view === 'front' ? 'Front' : view === 'side' ? 'Side' : `${Math.round(turn)}° turn · ${Math.round(elevation)}° elevation`;
  updateViewText();
});

function rhoPredictionActive(): boolean {
  return activeExperiment === 'single' && flipped && !switches.rho && frameIndex > 0 && !staleInput;
}

/** The front is worth judging once five rounds are complete. */
function rhoQuestionReady(): boolean {
  return rhoPredictionActive() && frameIndex >= 25;
}

function depthConcealed(): boolean {
  return rhoPredictionActive() && mixedAnswer === null;
}

function updateViewText(): void {
  const difference = flipped && !staleInput ? trace[frameIndex].difference : null;
  const view = currentTurn === 0 ? 'Front' : currentTurn === 90 ? 'Side' : 'Angled';
  const predictingRho = rhoPredictionActive();
  const questionReady = rhoQuestionReady();
  $('#prediction-controls').hidden = !questionReady && !(predictingRho && mixedAnswer);
  $('#rho-setup').hidden = questionReady;
  $('#view-announcement').textContent = difference
    ? `${view} view · ${difference.positions} of 25 positions changed · ${depthConcealed() ? 'depth count hidden until you answer' : `${difference.slices} of 64 slices changed`}.`
    : `${view} view · load a message, then flip one bit to compare two runs.`;
  const ready = questionReady && currentTurn === 0;
  for (const id of ['#mixed-yes', '#mixed-no']) $<HTMLButtonElement>(id).disabled = !ready;
  $('#prediction-question').textContent = currentTurn === 0
    ? `From the front, ${difference?.positions ?? 0} of 25 positions show a change. Is it mixed?`
    : 'Is it mixed? Go back to Front to answer.';

  const off = STEP_NAMES.filter((step) => !switches[step]);
  let note = '';
  let turnNote = 'Answer the question in step 3 first.';
  if (predictingRho && mixedAnswer) {
    realTrace ??= buildTrace(message, flippedBit, ALL_STEPS_ON);
    const realSlices = realTrace[frameIndex].difference.slices;
    const rhoOffSlices = trace[frameIndex].difference.slices;
    note = `Answer recorded. Real SHA-3: ${realSlices} of 64 slices. Rho off: ${rhoOffSlices} of 64.`;
    if (currentTurn === 90) finished.add(4);
    turnNote = currentTurn >= 45
      ? `With rho off, the change is stuck in ${rhoOffSlices} of 64 slices. After the same ${trace[frameIndex].round} rounds of real SHA-3 it reaches ${realSlices}. A front position lights up if any of its 64 cubes changed, so the front could not show you this.`
      : `You said ${mixedAnswer === 'yes' ? 'it looks mixed' : 'you weren’t convinced'}. Now press Side, or drag the slider to Side. Nothing turns by itself.`;
  } else if (questionReady) {
    note = currentTurn === 0
      ? 'Rho is off. The depth count is hidden until you answer in step 3.'
      : 'The depth count is still hidden until you record an answer from the Front. Nothing rotates automatically.';
  } else if (predictingRho) {
    note = 'Rho is off, so the depth count is hidden until you answer. Run to round 5, then answer in step 3.';
  } else if (staleInput) {
    note = 'The message has unapplied changes. Load it before starting another comparison.';
  } else if (flipped && activeExperiment === 'parity') {
    note = 'Two bits flipped in one column of the padded starting block, not two letters of the message.';
  } else if (flipped && off.length) {
    note = `Modified run: ${off.join(', ')} off. The result is not SHA-3.`;
  }
  $('#turn-note').textContent = turnNote;
  $('#front-finding').textContent = note;
  $('#front-finding').hidden = !note;
  renderPath();
}

/** Show the current guided step, mark finished ones, and point at the next control. */
function renderPath(): void {
  for (const step of [1, 2, 3, 4]) {
    const open = step === pathStep;
    $(`#path-${step}`).setAttribute('aria-expanded', String(open));
    $(`#path-body-${step}`).hidden = !open;
    const item = $(`.path-step[data-step="${step}"]`);
    item.dataset.state = open ? 'current' : finished.has(step) ? 'done' : 'todo';
    item.querySelector<HTMLElement>('.path-done')!.hidden = !finished.has(step);
  }
  const running = flipped && !staleInput;
  $('#path-next').hidden = !(running && frameIndex >= 5 && STEP_NAMES.every((step) => switches[step]) && activeExperiment === 'single');
  $('#path-end').hidden = !finished.has(4);
  $('#side').classList.toggle('button-primary', pathStep === 4 && rhoPredictionActive() && mixedAnswer !== null && currentTurn !== 90);
  $('#front').classList.toggle('button-primary', pathStep === 3 && rhoQuestionReady() && mixedAnswer === null && currentTurn !== 0);
  $('#front-locked').hidden = finished.has(3);
  $('#front-open').hidden = !finished.has(3);
  $('#reset-lab').hidden = !(flipped || staleInput || finished.size || decoder.decode(message) !== DEFAULT_TEXT || flippedBit !== 0);
}

/** Scroll only as far as needed to show the open step under the header or pinned block. */
function revealStep(): void {
  const visual = $('.scene-visual');
  const stacked = getComputedStyle($('#workspace')).display === 'block';
  const pinned = stacked && getComputedStyle(visual).position === 'sticky';
  const header = $('.cl-topbar').getBoundingClientRect().bottom;
  const step = $(`.path-step[data-step="${pathStep}"]`).getBoundingClientRect();
  const topLimit = header + (pinned ? visual.offsetHeight : 0) + 6;
  // Beside the block, the step buttons under the block should be in view too.
  const bottom = stacked ? step.bottom : Math.max(step.bottom, visual.getBoundingClientRect().bottom);
  const bottomLimit = window.innerHeight - 10;
  let distance = 0;
  if (bottom > bottomLimit) distance = Math.min(bottom - bottomLimit, step.top - topLimit);
  else if (step.top < topLimit) distance = step.top - topLimit;
  if (!stacked) {
    // The pinned block is pushed up once the workspace runs out below it; stop before that.
    const pane = $('.scene-pane');
    const room = $('#workspace').getBoundingClientRect().bottom - pane.offsetHeight - parseFloat(getComputedStyle(pane).top);
    distance = Math.min(distance, room);
  }
  if (Math.abs(distance) > 1) window.scrollBy({ top: distance, behavior: reducedMotion.matches ? 'instant' : 'smooth' });
}

/** Open a step. `focus` names the next control, because the old one may now be hidden. */
function openStep(step: number, focus?: string): void {
  pathStep = step;
  renderPath();
  if (focus) $(focus).focus({ preventScroll: true });
  revealStep();
}

/** An experiment starts lower on the page; bring the student to the block. */
function showWorkspace(): void {
  $('#round-label').focus({ preventScroll: true });
  if (getComputedStyle($('#workspace')).display === 'block') revealStep();
  else $('#workspace').scrollIntoView({ block: 'start' });
}

function renderKey(theta: boolean): void {
  const entries = mode === 'bits' ? KEY.bits : theta ? KEY.theta : KEY.changes;
  $('#color-key').replaceChildren(...entries.map(([swatch, text]) => {
    const item = document.createElement('li');
    item.setAttribute('role', 'listitem');
    const mark = document.createElement('span');
    mark.className = 'key-swatch';
    mark.dataset.swatch = swatch;
    mark.setAttribute('aria-hidden', 'true');
    item.append(mark, text);
    return item;
  }));
}

function endReplay(): void {
  if (replayTimer !== null) window.clearTimeout(replayTimer);
  replayTimer = null;
  $('#replay-note').hidden = true;
}

/** Run the current step's movement again. Reduced motion gets a still before and after. */
function replayStep(): void {
  stopPlaying();
  if (!reducedMotion.matches) { renderFrame(); return; }
  endReplay();
  scene.setData(displayBits(trace[frameIndex - 1]), mode);
  $('#replay-note').hidden = false;
  replayTimer = window.setTimeout(() => renderFrame(false), 1200);
}

function renderFrame(animate = true, duration = STEP_DURATION): void {
  endReplay();
  if (flipped && frameIndex >= 5 && activeExperiment === 'single') finished.add(2);
  const frame = trace[frameIndex];
  const previous = animate && frameIndex > 0 ? displayBits(trace[frameIndex - 1]) : undefined;
  const thetaGuide = activeExperiment === 'single' && flipped && mode === 'changes' && frame.step === 'theta' && frame.enabled
    ? thetaGuideForBit(flippedBit)
    : null;
  scene.setData(displayBits(frame), mode, previous, frame.step === 'load' || !frame.enabled ? undefined : frame.step, thetaGuide, duration);
  renderKey(Boolean(thetaGuide));
  $('#mode-bits').setAttribute('aria-pressed', String(mode === 'bits'));
  $('#mode-changes').setAttribute('aria-pressed', String(mode === 'changes'));
  $('#mode-changes').toggleAttribute('disabled', !flipped || staleInput);
  const difference = flipped && !staleInput ? frame.difference : null;
  $('#changed-bits').textContent = difference ? String(difference.bits) : '—';
  $('#changed-positions').textContent = difference ? `${difference.positions} / 25` : '— / 25';
  $('#changed-slices').textContent = depthConcealed() ? '? / 64' : difference ? `${difference.slices} / 64` : '— / 64';
  const step = frame.step === 'load' ? null : STEP_COPY[frame.step];
  $('#round-label').textContent = frame.round === 0 ? 'Loaded state · before round 1' : `Round ${frame.round} of 24 · ${step?.title ?? ''}${frame.enabled ? '' : ' · switched off'}`;
  $('#step-prompt').hidden = frame.step !== 'load' || !flipped;
  const loaded = !flipped
    ? 'Flip one bit in step 1 first.'
    : activeExperiment === 'parity'
      ? 'Two copies now run side by side. Two bits differ: 10 and 330, in the same column.'
      : `Two copies now run side by side. One bit turns ${flipDescription()}`;
  $('#step-explanation').textContent = frame.step === 'load' ? loaded
    : `${step?.plain ?? ''}${frame.enabled ? '' : ' This step is switched off, so the state is unchanged.'} ${step?.detail ?? ''}`;
  const guideCopy = $('#theta-guide');
  guideCopy.hidden = !thetaGuide;
  if (thetaGuide) {
    guideCopy.textContent = `1 existing flip + 5 changes at x=${thetaGuide.directX}, z=${thetaGuide.z} + 5 at x=${thetaGuide.rotatedX}, z=${thetaGuide.rotatedZ} = 11. Amber outlines the source parity column x=${thetaGuide.sourceX}; cyan outlines the destinations.`;
  }
  if (!flipped) {
    $('#state-status').textContent = `Loaded ${message.length} UTF-8 ${message.length === 1 ? 'byte' : 'bytes'} into a ${RATE_BYTES}-byte rate block. Seventeen rate lanes; eight capacity lanes.`;
  } else if (activeExperiment === 'parity') {
    $('#state-status').textContent = frame.step === 'load'
      ? 'Parity pair ready: state bits 10 and 330 differ. They share x=0 and depth 10 in different lanes.'
      : `Parity pair · round ${frame.round}, ${frame.step}: ${frame.difference.bits} changed bits. The two theta parity contributions cancel.`;
  } else if (frame.step === 'load') {
    const byteIndex = Math.floor(flippedBit / 8);
    const changed = flipMessageBit(message, flippedBit);
    $('#state-status').textContent = `Flipped bit ${flippedBit}: byte ${byteIndex} changed from ${formatByte(message[byteIndex])} to ${formatByte(changed[byteIndex])}. ${frame.difference.bits} changed bit; ${frame.difference.positions} of 25 positions; ${frame.difference.slices} of 64 slices.`;
  } else if (depthConcealed()) {
    $('#state-status').textContent = `Round ${frame.round}, ${frame.step}${frame.enabled ? '' : ' skipped'}: ${frame.difference.bits} changed bits; ${frame.difference.positions} of 25 positions; depth slices hidden until you record an answer.`;
  } else {
    $('#state-status').textContent = `Round ${frame.round}, ${frame.step}${frame.enabled ? '' : ' skipped'}: ${frame.difference.bits} changed bits; ${frame.difference.positions} of 25 positions; ${frame.difference.slices} of 64 slices.`;
  }
  if (frameIndex > 0 && flipped) {
    const start = Math.max(0, frameIndex - 5);
    $('#step-history').textContent = trace.slice(start, frameIndex + 1).map((item) => `${item.step === 'load' ? 'Load' : item.step}: ${item.difference.bits}`).join(' → ');
  }
  $('#playback-row').hidden = !flipped || staleInput;
  $('#replay').toggleAttribute('disabled', frameIndex === 0 || !frame.enabled || !flipped || staleInput);
  $('#run-on').toggleAttribute('disabled', !flipped || staleInput);
  $('#step-back').toggleAttribute('disabled', frameIndex === 0 || !flipped || staleInput);
  $('#step-forward').toggleAttribute('disabled', frameIndex === 120 || !flipped || staleInput);
  $('#play').toggleAttribute('disabled', frameIndex === 120 || !flipped || staleInput);
  $('#run-all').toggleAttribute('disabled', !flipped || staleInput);
  $('#jump-round').toggleAttribute('disabled', !flipped || staleInput);
  $('#jump-button').toggleAttribute('disabled', !flipped || staleInput);
  $('#renderer-used').textContent = scene.getStats().renderer === 'webgl'
    ? 'WebGL · 1,600 individual bits'
    : 'Canvas 2D fallback · same 1,600-bit model';
  $('#flip-note').textContent = message.length ? `One bit turns ${flipDescription()}` : 'An empty message has no bit to flip.';
  setExperimentControlsDisabled(staleInput || message.length === 0);
  for (const step of STEP_NAMES) $<HTMLInputElement>(`#switch-${step}`).disabled = staleInput;
  renderDigests();
  updateViewText();
}

function flipDescription(): string {
  if (message.length === 0) return '';
  const byteIndex = Math.floor(flippedBit / 8);
  return `${formatByte(message[byteIndex])} into ${formatByte(flipMessageBit(message, flippedBit)[byteIndex])}.`;
}

function renderDigests(): void {
  const panel = $('#digest-panel');
  panel.hidden = frameIndex !== 120 || !flipped || staleInput || activeExperiment === 'parity';
  if (panel.hidden) return;
  const frame = trace[120];
  const a = digestFromState(frame.a);
  const b = digestFromState(frame.b);
  $('#digest-a').textContent = bytesToHex(a);
  $('#digest-b').textContent = bytesToHex(b);
  $('#digest-difference').textContent = `${digestDifferenceBits(a, b)} of 256 digest bits differ.`;
  const intact = STEP_NAMES.every((step) => switches[step]);
  $('#digest-label').textContent = intact ? 'SHA3-256 digests · read from the first four lanes' : 'Not SHA-3: a step is switched off';
  const badge = $('#digest-badge');
  badge.hidden = true;
  badge.removeAttribute('data-state');
  if (intact && decoder.decode(message) === DEFAULT_TEXT && flippedBit === 0) {
    const expected = [bytesToHex(a), bytesToHex(b)];
    const matches = expected.every((hex, index) => hex === EXPECTED_DEFAULT[index]);
    badge.hidden = false;
    badge.dataset.state = matches ? 'success' : 'failure';
    badge.textContent = matches ? '✓ Both digests match the lab’s test vectors.' : '✗ A test-vector digest does not match.';
  }
}

function rebuild(options: { keepFlip: boolean; frame?: number }): void {
  clearResults();
  pathStep = options.keepFlip ? 2 : 1;
  if (!options.keepFlip) { finished.clear(); clearCards(); resetExplain(); }
  activeExperiment = 'single';
  staleInput = false;
  flipped = options.keepFlip && message.length > 0;
  mode = flipped ? 'changes' : 'bits';
  frameIndex = options.frame ?? 0;
  trace = buildTrace(message, message.length ? flippedBit : null, switches);
  realTrace = null;
  if (flipped) finished.add(1);
  renderFrame(false);
}

function updateFlipOptions(): void {
  const select = $<HTMLSelectElement>('#flip-bit');
  select.replaceChildren();
  for (let bit = 0; bit < message.length * 8; bit += 1) {
    const byteIndex = Math.floor(bit / 8);
    const option = document.createElement('option');
    option.value = String(bit);
    option.textContent = `Bit ${bit} · byte ${byteIndex} ${formatByte(message[byteIndex])} · bit ${bit % 8}`;
    select.append(option);
  }
  select.value = String(flippedBit);
  select.disabled = message.length === 0 || staleInput;
  $('#flip-button').toggleAttribute('disabled', message.length === 0 || staleInput);
}

function updateByteCount(): void {
  const bytes = encoder.encode($<HTMLInputElement>('#message').value);
  $('#byte-count').textContent = `${bytes.length} of 135 UTF-8 bytes`;
  $<HTMLInputElement>('#message').removeAttribute('aria-invalid');
}

function retireForInput(): void {
  clearResults();
  clearCards();
  finished.clear();
  resetExplain();
  pathStep = 1;
  endReplay();
  $('#load-message').hidden = false;
  $('#playback-row').hidden = true;
  staleInput = true;
  $('#digest-panel').hidden = true;
  $('#step-history').textContent = 'No current counts: the message has unapplied changes.';
  $('#changed-bits').textContent = '—';
  $('#changed-positions').textContent = '— / 25';
  $('#changed-slices').textContent = '— / 64';
  $('#state-status').textContent = 'Message changed. Old counts, answers and digests were retired; choose Load message.';
  updateByteCount();
  updateFlipOptions();
  setExperimentControlsDisabled(true);
  for (const step of STEP_NAMES) $<HTMLInputElement>(`#switch-${step}`).disabled = true;
  for (const id of ['#step-back', '#replay', '#step-forward', '#play', '#run-on', '#run-all', '#jump-round', '#jump-button', '#mode-changes']) {
    $(id).toggleAttribute('disabled', true);
  }
  updateViewText();
}

function applyMessage(event?: Event): void {
  event?.preventDefault();
  const input = $<HTMLInputElement>('#message');
  const next = encoder.encode(input.value);
  clearResults();
  if (next.length > 135) {
    staleInput = true;
    input.setAttribute('aria-invalid', 'true');
    $('#message-status').textContent = `Refused: ${next.length} UTF-8 bytes. The visual model accepts 0 to 135 bytes; multi-block input is covered by the engine tests.`;
    $('#state-status').textContent = 'Input refused. Old counts, answers and digests were retired.';
    updateViewText();
    return;
  }
  message = next;
  flippedBit = 0;
  input.removeAttribute('aria-invalid');
  $('#load-message').hidden = true;
  $('#message-status').textContent = `Loaded ${message.length} UTF-8 bytes.`;
  rebuild({ keepFlip: false });
  updateFlipOptions();
}

function updateSwitches(): void {
  for (const step of STEP_NAMES) $<HTMLInputElement>(`#switch-${step}`).checked = switches[step];
  const off = STEP_NAMES.filter((step) => !switches[step]);
  $('#switch-status').textContent = off.length ? `Modified permutation: ${off.join(', ')} off. The result is not SHA-3.` : 'All five steps on: real SHA3-256.';
}

function setExperiment(off: StepName, round: number): void {
  switches = { ...ALL_STEPS_ON, [off]: false };
  updateSwitches();
  rebuild({ keepFlip: true, frame: round * 5 });
  if (off === 'rho') scene.front();
  if (off === 'theta') {
    const result = `Theta off · changed bits after rounds 1–5: ${[1, 2, 3, 4, 5].map((r) => trace[r * 5].difference.bits).join(', ')}. The change crawls.`;
    $('#theta-result').textContent = result;
    setResult(result);
  }
  if (off === 'pi') {
    const result = `Pi off after round 5: ${trace[25].difference.bits} changed bits. This view still spreads; it does not show a failure.`;
    $('#pi-result').textContent = result;
    setResult(result);
  }
  if (off === 'chi') {
    const result = compareChiPatterns(switches);
    $('#chi-result').textContent = result;
    setResult(result);
  }
  if (off === 'iota') {
    const result = checkIotaSymmetry(switches);
    $('#iota-result').textContent = result;
    setResult(result);
  }
  if (off === 'rho') openStep(3, '#prediction-question');
  else {
    scene.overview();
    showWorkspace();
  }
}

function runParityExperiment(): void {
  clearResults();
  activeExperiment = 'parity';
  staleInput = false;
  switches = { ...ALL_STEPS_ON };
  updateSwitches();
  trace = buildStateDifferenceTrace(message, PARITY_PAIR, switches);
  realTrace = null;
  flipped = message.length > 0;
  mode = 'changes';
  frameIndex = 1;
  pathStep = 2;
  const result = `Two bits · changed bits after rounds 1–5: ${PARITY_ROUNDS.join(', ')}. The column still holds an odd or even number of 1s, just as before, so theta does nothing extra in round 1. Later steps separate the two bits and the change takes off.`;
  $('#parity-result').textContent = result;
  setResult(result);
  scene.overview();
  renderFrame(false);
  showWorkspace();
}

function compareChiPatterns(steps: StepSwitches): string {
  const samples = ['alpha', 'bravo', 'charlie', 'delta', 'echo'];
  const patterns = new Set<string>();
  for (const sample of samples) {
    const frames = buildTrace(encoder.encode(sample), 0, steps);
    patterns.add(differenceKey(frames[120].a, frames[120].b));
  }
  return steps.chi
    ? `Real SHA-3: ${patterns.size} different patterns across 5 messages. Which cubes change depends on the message.`
    : `Chi off: ${patterns.size} pattern across 5 messages, all five identical. About half the bits change, but always the same ones, whatever the message says.`;
}

function checkIotaSymmetry(steps: StepSwitches): string {
  return iotaOffRotationCommutes(oneBlockState(message), steps)
    ? 'Equal: rotating every lane by 7 before all 24 rounds gives the same result as rotating after. The counts look normal, but a symmetry survives.'
    : 'Real SHA-3: not equal. The round constants break the symmetry.';
}

/** The front-view question belongs to one run; a new message closes it again. */
function resetExplain(): void {
  $<HTMLTextAreaElement>('#front-answer').value = '';
  $<HTMLButtonElement>('#front-compare').disabled = true;
  $('#front-model').hidden = true;
  $('#iota-real-result').hidden = true;
}

function setMode(next: 'bits' | 'changes'): void {
  if (next === 'changes' && !flipped) return;
  mode = next;
  renderFrame(false);
}

function bindControls(): void {
  $('#message-form').addEventListener('submit', applyMessage);
  $('#message').addEventListener('input', retireForInput);
  $('#flip-bit').addEventListener('change', (event) => {
    flippedBit = Number((event.target as HTMLSelectElement).value);
    rebuild({ keepFlip: false });
  });
  $('#flip-button').addEventListener('click', () => { rebuild({ keepFlip: true }); openStep(2, '#step-forward'); });
  for (const step of [1, 2, 3, 4]) $(`#path-${step}`).addEventListener('click', () => openStep(step));
  $('#path-next').addEventListener('click', () => openStep(3, '#try-rho'));
  $('#rho-card-button').addEventListener('click', () => { showWorkspace(); openStep(3, '#path-3'); });
  $('#replay').addEventListener('click', replayStep);
  $('#run-on').addEventListener('click', () => { stopPlaying(); frameIndex = 25; renderFrame(false); });
  $('#mode-bits').addEventListener('click', () => setMode('bits'));
  $('#mode-changes').addEventListener('click', () => setMode('changes'));
  for (const step of STEP_NAMES) {
    $(`#switch-${step}`).addEventListener('change', (event) => {
      const checked = (event.target as HTMLInputElement).checked;
      if (switches[step] === checked) return;
      switches[step] = checked;
      updateSwitches();
      rebuild({ keepFlip: true });
    });
  }
  $('#step-back').addEventListener('click', () => { stopPlaying(); frameIndex = Math.max(0, frameIndex - 1); renderFrame(false); });
  $('#step-forward').addEventListener('click', () => { stopPlaying(); frameIndex = Math.min(120, frameIndex + 1); renderFrame(); });
  $('#play').addEventListener('click', () => {
    if (playTimer !== null) { stopPlaying(); return; }
    $('#play').textContent = 'Pause';
    $('#play').setAttribute('aria-pressed', 'true');
    playNext();
  });
  $('#jump-button').addEventListener('click', () => { stopPlaying(); frameIndex = Number($<HTMLSelectElement>('#jump-round').value) * 5; renderFrame(false); });
  $('#run-all').addEventListener('click', () => { stopPlaying(); frameIndex = 120; renderFrame(false); });
  for (const step of STEP_NAMES) $(`#try-${step}`).addEventListener('click', () => setExperiment(step, step === 'theta' || step === 'rho' || step === 'pi' ? 5 : 24));
  $('#try-parity').addEventListener('click', runParityExperiment);
  for (const [name, run] of [['chi', compareChiPatterns], ['iota', checkIotaSymmetry]] as const) {
    $(`#${name}-real-button`).addEventListener('click', () => {
      $(`#${name}-real-result`).textContent = run(ALL_STEPS_ON);
      $(`#${name}-real-result`).hidden = false;
    });
  }
  for (const name of ['front', 'chi']) {
    const answer = $<HTMLTextAreaElement>(`#${name}-answer`);
    answer.addEventListener('input', () => { $<HTMLButtonElement>(`#${name}-compare`).disabled = answer.value.trim().length < 3; });
    $(`#${name}-compare`).addEventListener('click', () => {
      $(`#${name}-model`).hidden = false;
      $(`#${name}-model`).focus({ preventScroll: true });
      $(`#${name}-model`).scrollIntoView({ block: 'nearest' });
    });
  }
  for (const answer of ['yes', 'no'] as const) {
    $(`#mixed-${answer}`).addEventListener('click', () => {
      mixedAnswer = answer;
      finished.add(3);
      $('#mixed-yes').setAttribute('aria-pressed', String(answer === 'yes'));
      $('#mixed-no').setAttribute('aria-pressed', String(answer === 'no'));
      $('#mixed-record').textContent = answer === 'yes'
        ? 'Recorded: yes, it looked mixed from the front.'
        : 'Recorded: no, you were not convinced by the front.';
      renderFrame(false);
      openStep(4, '#path-4');
    });
  }
  $('#front').addEventListener('click', () => scene.front());
  $('#side').addEventListener('click', () => scene.side());
  $('#overview').addEventListener('click', () => scene.overview());
  $('#camera-reset').addEventListener('click', () => scene.resetCamera());
  $('#zoom-in').addEventListener('click', () => scene.zoom('in'));
  $('#zoom-out').addEventListener('click', () => scene.zoom('out'));
  $('#turn').addEventListener('input', (event) => scene.setTurn(Number((event.target as HTMLInputElement).value)));
  $('#highlight-kind').addEventListener('change', updateHighlight);
  $('#highlight-index').addEventListener('input', updateHighlight);
  $('#clear-highlight').addEventListener('click', () => {
    $<HTMLSelectElement>('#highlight-kind').value = 'none';
    updateHighlight();
  });
  $('#reset-lab').addEventListener('click', () => {
    stopPlaying();
    message = encoder.encode(DEFAULT_TEXT);
    flippedBit = 0;
    switches = { ...ALL_STEPS_ON };
    $<HTMLInputElement>('#message').value = DEFAULT_TEXT;
    updateSwitches();
    $('#load-message').hidden = true;
    rebuild({ keepFlip: false });
    updateFlipOptions();
    updateByteCount();
    scene.overview();
    $('#message-status').textContent = 'Started over with the default message.';
    openStep(1, '#path-1');
  });
}

function updateHighlight(): void {
  const kind = $<HTMLSelectElement>('#highlight-kind').value as 'none' | 'row' | 'column' | 'lane' | 'slice';
  const input = $<HTMLInputElement>('#highlight-index');
  input.disabled = kind === 'none';
  if (kind === 'none') {
    scene.setHighlight(null);
    $('#outline-name').textContent = 'No outline selected.';
    return;
  }
  const maximum = kind === 'lane' ? 24 : kind === 'slice' ? 63 : 4;
  input.max = String(maximum);
  const index = Math.min(maximum, Number(input.value));
  input.value = String(index);
  scene.setHighlight({ kind, index });
  $('#outline-name').textContent = kind === 'row' ? `Row y=${index}, z=0 · 5 bits`
    : kind === 'column' ? `Column x=${index} · 5 lanes`
      : kind === 'lane' ? `Lane (x=${index % 5}, y=${Math.floor(index / 5)}) · 64 bits`
        : `Slice z=${index} · 25 bits`;
}

bindControls();
updateSwitches();
updateFlipOptions();
updateByteCount();
renderFrame(false);
updateHighlight();
renderRoundChart($('#round-chart'), $('#round-chart-data'));
watchExhibitStrip();

window.__seek = (frame: number, view?: 'front' | 'side' | 'overview') => {
  frameIndex = Math.max(0, Math.min(120, Math.round(frame)));
  if (view === 'front') scene.front();
  else if (view === 'side') scene.side();
  else if (view === 'overview') scene.overview();
  renderFrame(false);
};
window.__INSIDE_SHA3_STATS__ = () => ({
  ...scene.getStats(), frameIndex, flipped, switches: { ...switches }, activeExperiment, mixedAnswer,
  difference: trace[frameIndex].difference, digestLabel: $('#digest-label').textContent,
  pathStep, finished: [...finished].sort(), replayingBefore: replayTimer !== null,
});
window.__projectBit = (index: number) => scene.projectBit(index);
window.__SCENE_READY__ = true;

// [extension] point: a future shared Python Challenge can call the same trace engine.
declare global {
  interface Window {
    __seek: (frame: number, view?: 'front' | 'side' | 'overview') => void;
    __SCENE_READY__: boolean;
    __INSIDE_SHA3_STATS__: () => Record<string, unknown>;
    __projectBit: (index: number) => { x: number; y: number };
  }
}
