import './styles.css';
import {
  ALL_STEPS_ON, RATE_BYTES, STEP_NAMES, buildTrace, bytesToHex, differenceKey, digestDifferenceBits,
  digestFromState, flipMessageBit, iotaOffRotationCommutes, oneBlockState, sha3_256,
  type KeccakState, type StepName, type StepSwitches, type TraceFrame,
} from './keccak';
import { Sha3Scene, thetaGuideForBit } from './scene';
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
  theta: { title: 'Theta · column parity', plain: 'Each bit is mixed with two neighbouring columns.', detail: 'A column is five lanes with the same x. Parity means XOR of all five.' },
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
let rhoOwnsResult = true;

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
  if (playTimer !== null) window.clearInterval(playTimer);
  playTimer = null;
  $('#play').textContent = 'Play';
  $('#play').setAttribute('aria-pressed', 'false');
}

function setExperimentControlsDisabled(disabled: boolean): void {
  for (const id of ['#try-theta', '#try-parity', '#try-rho', '#try-pi', '#try-chi', '#try-iota', '#chi-result-button', '#iota-result-button']) {
    $<HTMLButtonElement>(id).disabled = disabled;
  }
}

function clearResults(): void {
  stopPlaying();
  mixedAnswer = null;
  for (const id of ['#mixed-yes', '#mixed-no']) $(id).setAttribute('aria-pressed', 'false');
  $('#mixed-record').textContent = 'No answer recorded.';
  $('#workspace-result').textContent = 'Choose an experiment.';
  $('#chi-result').textContent = 'Not run.';
  $('#iota-result').textContent = 'Not run.';
  $('#theta-result').textContent = 'Not run.';
  $('#parity-result').textContent = 'Not run.';
  $('#pi-result').textContent = 'Not run.';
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
  $('#view-announcement').textContent = difference
    ? `${view} view · ${difference.positions} of 25 positions changed · ${depthConcealed() ? 'depth count hidden until you answer' : `${difference.slices} of 64 slices changed`}.`
    : `${view} view · load a message, then flip one bit to compare two runs.`;
  const ready = questionReady && currentTurn === 0;
  for (const id of ['#mixed-yes', '#mixed-no']) $<HTMLButtonElement>(id).disabled = !ready;
  let rhoResult: string | null = null;
  if (predictingRho && mixedAnswer) {
    realTrace ??= buildTrace(message, flippedBit, ALL_STEPS_ON);
    const realSlices = realTrace[frameIndex].difference.slices;
    const rhoOffSlices = trace[frameIndex].difference.slices;
    $('#front-finding').textContent = `Answer recorded. Real SHA-3: ${realSlices} of 64 slices. Rho off: ${rhoOffSlices} of 64. Choose Side or move the slider yourself.`;
    rhoResult = `Answer recorded: ${mixedAnswer}. Real SHA-3: ${realSlices} of 64 slices; rho off: ${rhoOffSlices}. Choose Side yourself.`;
  } else if (questionReady) {
    $('#front-finding').textContent = currentTurn === 0
      ? `From the FRONT: ${difference?.positions ?? 0} of 25 positions show a change. The depth count is hidden until you answer.`
      : 'The depth count is still hidden until you record an answer from the Front. Nothing rotates automatically.';
    const place = frameIndex === 25 ? 'Rho off is ready at round 5.' : `Rho off is at round ${trace[frameIndex].round}.`;
    rhoResult = currentTurn === 0
      ? `${place} Judge the Front before the depth count is revealed.`
      : `${place} Return to Front to record your judgment; nothing rotates automatically.`;
  } else if (predictingRho) {
    $('#front-finding').textContent = 'Rho is off, so the depth count is hidden until you answer. Jump to round 5, then judge the block from the Front.';
    rhoResult = 'Rho off: the question opens once round 5 is complete.';
  } else if (staleInput) {
    $('#front-finding').textContent = 'The message has unapplied changes. Load it before starting another comparison.';
  } else if (!flipped) {
    $('#front-finding').textContent = 'Flip a message bit, or choose an experiment to compare two runs.';
  } else if (activeExperiment === 'parity') {
    $('#front-finding').textContent = 'Parity pair running: the two theta contributions cancel. Step through the rounds or jump ahead.';
  } else {
    const off = STEP_NAMES.filter((step) => !switches[step]);
    $('#front-finding').textContent = off.length
      ? `Modified run: ${off.join(', ')} off. Step through the trace or run all 24 rounds. The result is not SHA-3.`
      : 'One message bit flipped. Step through the five Keccak moves or run all 24 rounds.';
  }
  if (rhoResult && rhoOwnsResult) $('#workspace-result').textContent = rhoResult;
}

function renderFrame(animate = true): void {
  const frame = trace[frameIndex];
  const previous = animate && frameIndex > 0 ? displayBits(trace[frameIndex - 1]) : undefined;
  const thetaGuide = activeExperiment === 'single' && flipped && mode === 'changes' && frame.step === 'theta' && frame.enabled
    ? thetaGuideForBit(flippedBit)
    : null;
  scene.setData(displayBits(frame), mode, previous, frame.step === 'load' ? undefined : frame.step, thetaGuide);
  $('#mode-bits').setAttribute('aria-pressed', String(mode === 'bits'));
  $('#mode-changes').setAttribute('aria-pressed', String(mode === 'changes'));
  $('#mode-changes').toggleAttribute('disabled', !flipped || staleInput);
  const difference = flipped && !staleInput ? frame.difference : null;
  $('#changed-bits').textContent = difference ? String(difference.bits) : '—';
  $('#changed-positions').textContent = difference ? `${difference.positions} / 25` : '— / 25';
  $('#changed-slices').textContent = depthConcealed() ? '? / 64' : difference ? `${difference.slices} / 64` : '— / 64';
  const step = frame.step === 'load' ? null : STEP_COPY[frame.step];
  $('#round-label').textContent = frame.round === 0 ? 'Loaded state · before round 1' : `Round ${frame.round} of 24 · ${step?.title ?? ''}${frame.enabled ? '' : ' · switched off'}`;
  $('#step-explanation').textContent = frame.step === 'load'
    ? 'The message and SHA-3 padding occupy the rate. The capacity is not secret; the message simply never touches it directly.'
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
  $('#step-back').toggleAttribute('disabled', frameIndex === 0 || !flipped || staleInput);
  $('#step-forward').toggleAttribute('disabled', frameIndex === 120 || !flipped || staleInput);
  $('#play').toggleAttribute('disabled', frameIndex === 120 || !flipped || staleInput);
  $('#run-all').toggleAttribute('disabled', !flipped || staleInput);
  $('#jump-round').toggleAttribute('disabled', !flipped || staleInput);
  $('#jump-button').toggleAttribute('disabled', !flipped || staleInput);
  $('#renderer-used').textContent = scene.getStats().renderer === 'webgl'
    ? 'WebGL · 1,600 individual bits'
    : 'Canvas 2D fallback · same 1,600-bit model';
  setExperimentControlsDisabled(staleInput || message.length === 0);
  for (const step of STEP_NAMES) $<HTMLInputElement>(`#switch-${step}`).disabled = staleInput;
  renderDigests();
  updateViewText();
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
  activeExperiment = 'single';
  staleInput = false;
  flipped = options.keepFlip && message.length > 0;
  mode = flipped ? 'changes' : 'bits';
  frameIndex = options.frame ?? 0;
  trace = buildTrace(message, message.length ? flippedBit : null, switches);
  realTrace = null;
  rhoOwnsResult = true;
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
  for (const id of ['#step-back', '#step-forward', '#play', '#run-all', '#jump-round', '#jump-button', '#mode-changes']) {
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
    const result = `Theta off · changed bits after rounds 1–5: ${[1, 2, 3, 4, 5].map((r) => trace[r * 5].difference.bits).join(', ')}.`;
    $('#theta-result').textContent = result;
    $('#workspace-result').textContent = result;
  }
  // On a small screen the answers can start below the fold; the pinned block stays put.
  if (off === 'rho') $('.prediction-buttons').scrollIntoView({ block: 'nearest' });
  if (off === 'pi') {
    const result = `Pi off after round 5: ${trace[25].difference.bits} changed bits. This view still spreads; it does not show a failure.`;
    $('#pi-result').textContent = result;
    $('#workspace-result').textContent = result;
  }
  if (off === 'chi') compareChiPatterns();
  if (off === 'iota') checkIotaSymmetry();
}

function runParityExperiment(): void {
  clearResults();
  activeExperiment = 'parity';
  staleInput = false;
  switches = { ...ALL_STEPS_ON };
  updateSwitches();
  trace = buildStateDifferenceTrace(message, PARITY_PAIR, switches);
  flipped = message.length > 0;
  mode = 'changes';
  frameIndex = 1;
  scene.overview();
  const result = `Beat theta · completed rounds 1–5: ${PARITY_ROUNDS.join(', ')}. Theta leaves the two-bit first-round difference unchanged because the parity contributions cancel.`;
  $('#parity-result').textContent = result;
  $('#workspace-result').textContent = result;
  renderFrame(false);
}

function compareChiPatterns(): void {
  const samples = ['alpha', 'bravo', 'charlie', 'delta', 'echo'];
  const patterns = new Set<string>();
  for (const sample of samples) {
    const frames = buildTrace(encoder.encode(sample), 0, switches);
    patterns.add(differenceKey(frames[120].a, frames[120].b));
  }
  const result = switches.chi
    ? `${patterns.size} unique final difference patterns across 5 messages with chi on.`
    : `${patterns.size} unique final difference pattern across 5 messages with chi off: all five are identical. For this fixed flipped bit, the pattern is independent of the message.`;
  $('#chi-result').textContent = result;
  rhoOwnsResult = false;
  $('#workspace-result').textContent = result;
}

function checkIotaSymmetry(): void {
  const commutes = iotaOffRotationCommutes(oneBlockState(message), switches);
  const result = commutes
    ? 'Equal: rotating every lane by 7 before all 24 rounds gives the same result as rotating after. Iota’s constants break this symmetry when switched on.'
    : 'Not equal: the round constants break the whole-block rotational symmetry.';
  $('#iota-result').textContent = result;
  rhoOwnsResult = false;
  $('#workspace-result').textContent = result;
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
  $('#flip-button').addEventListener('click', () => rebuild({ keepFlip: true }));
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
  $('#step-back').addEventListener('click', () => { stopPlaying(); frameIndex = Math.max(0, frameIndex - 1); renderFrame(); });
  $('#step-forward').addEventListener('click', () => { stopPlaying(); frameIndex = Math.min(120, frameIndex + 1); renderFrame(); });
  $('#play').addEventListener('click', () => {
    if (playTimer !== null) { stopPlaying(); return; }
    $('#play').textContent = 'Pause';
    $('#play').setAttribute('aria-pressed', 'true');
    playTimer = window.setInterval(() => {
      if (frameIndex >= 120) { stopPlaying(); return; }
      frameIndex += 1;
      renderFrame();
    }, 480);
  });
  $('#jump-button').addEventListener('click', () => { stopPlaying(); frameIndex = Number($<HTMLSelectElement>('#jump-round').value) * 5; renderFrame(); });
  $('#run-all').addEventListener('click', () => { stopPlaying(); frameIndex = 120; renderFrame(); });
  for (const step of STEP_NAMES) $(`#try-${step}`).addEventListener('click', () => setExperiment(step, step === 'theta' || step === 'rho' || step === 'pi' ? 5 : 24));
  $('#try-parity').addEventListener('click', runParityExperiment);
  $('#chi-result-button').addEventListener('click', compareChiPatterns);
  $('#iota-result-button').addEventListener('click', checkIotaSymmetry);
  for (const answer of ['yes', 'no'] as const) {
    $(`#mixed-${answer}`).addEventListener('click', () => {
      mixedAnswer = answer;
      rhoOwnsResult = true;
      $('#mixed-yes').setAttribute('aria-pressed', String(answer === 'yes'));
      $('#mixed-no').setAttribute('aria-pressed', String(answer === 'no'));
      $('#mixed-record').textContent = answer === 'yes'
        ? 'Recorded: yes, it looked mixed from the front. The depth comparison is now visible; choose Side yourself.'
        : 'Recorded: no, you were not convinced by the front. The depth comparison is now visible; inspect Side yourself.';
      renderFrame(false);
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
    rebuild({ keepFlip: false });
    updateFlipOptions();
    updateByteCount();
    scene.overview();
    $('#message-status').textContent = 'Started over with the default message.';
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
