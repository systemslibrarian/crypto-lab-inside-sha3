import * as THREE from 'three';
import { RHO_OFFSETS, type StepName } from './keccak';

const ACCENT = '#4cc9f0';
const CAPACITY = '#ffb84d';
const CAPACITY_FAINT = '#6b5230';
const FAINT = '#526875';
const BACKGROUND = '#0b141b';
const SPACING = 1.05;
const CUBE_SIZE = 0.72;
const BIT_COUNT = 1600;

type ViewMode = 'bits' | 'changes';
type Highlight = { kind: 'row' | 'column' | 'lane' | 'slice'; index: number } | null;
export type ThetaGuide = {
  bit: number;
  sourceX: number;
  directX: number;
  rotatedX: number;
  z: number;
  rotatedZ: number;
};
type GuideOutline = {
  lines: THREE.LineSegments;
  material: THREE.LineBasicMaterial;
  stage: number;
  center: THREE.Vector3;
  dimensions: THREE.Vector3;
};

export function thetaGuideForBit(bit: number): ThetaGuide {
  if (!Number.isInteger(bit) || bit < 0 || bit >= BIT_COUNT) throw new RangeError('Theta guides need one bit inside the state.');
  const lane = Math.floor(bit / 64);
  const sourceX = lane % 5;
  const z = bit % 64;
  return {
    bit, sourceX, z,
    directX: (sourceX + 4) % 5,
    rotatedX: (sourceX + 1) % 5,
    rotatedZ: (z + 1) % 64,
  };
}

function positionForIndex(index: number): THREE.Vector3 {
  const lane = Math.floor(index / 64);
  const z = index % 64;
  const x = lane % 5;
  const y = Math.floor(lane / 5);
  return new THREE.Vector3((x - 2) * SPACING, (2 - y) * SPACING, (z - 31.5) * SPACING);
}

export function sourceForDestination(index: number, step?: StepName): number {
  if (step === 'rho') {
    const lane = Math.floor(index / 64);
    const z = index % 64;
    return lane * 64 + ((z - RHO_OFFSETS[lane] + 64) % 64);
  }
  if (step === 'pi') {
    const lane = Math.floor(index / 64);
    const z = index % 64;
    const destinationX = lane % 5;
    const destinationY = Math.floor(lane / 5);
    // Inverse of source (x,y) → destination (y,2x+3y):
    // sourceX = destinationX + 3·destinationY and sourceY = destinationX (mod 5).
    const sourceX = (destinationX + 3 * destinationY) % 5;
    const sourceLane = sourceX + 5 * destinationX;
    return sourceLane * 64 + z;
  }
  return index;
}

/** One mixing step takes about a second, so each kind of movement can be followed. */
export const STEP_DURATION = 1100;

const ease = (value: number): number => (value < 0.5 ? 4 * value ** 3 : 1 - (-2 * value + 2) ** 3 / 2);
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * Where the cube that ends at `index` is drawn part-way through a step.
 * Rho is a rotation: a cube slides forward by its lane's offset and, on passing
 * z=63, comes back in at z=0. It never travels backward through the block.
 * Pi carries each cube straight to its lane's new place.
 */
export function movingPosition(index: number, step: StepName | undefined, amount: number): THREE.Vector3 {
  const target = positionForIndex(index);
  if (step === 'rho') {
    const source = sourceForDestination(index, 'rho') % 64;
    let z = source + RHO_OFFSETS[Math.floor(index / 64)] * amount;
    if (z >= 63.5) z -= 64;
    return target.setZ((z - 31.5) * SPACING);
  }
  if (step === 'pi') return positionForIndex(sourceForDestination(index, 'pi')).lerp(target, amount);
  return target;
}

/** Shared geometry for the named Keccak row, column, lane and slice outlines. */
export function highlightBox(highlight: NonNullable<Highlight>): { center: THREE.Vector3; dimensions: THREE.Vector3 } {
  const center = new THREE.Vector3();
  const dimensions = new THREE.Vector3();
  if (highlight.kind === 'row') {
    // A row is five bits along x at fixed y and z. This tool chooses z=0.
    dimensions.set(5 * SPACING, SPACING, SPACING);
    center.set(0, (2 - highlight.index) * SPACING, -31.5 * SPACING);
  } else if (highlight.kind === 'column') {
    // A column is five lanes along y at fixed x, across all 64 depths.
    dimensions.set(SPACING, 5 * SPACING, 64 * SPACING);
    center.x = (highlight.index - 2) * SPACING;
  } else if (highlight.kind === 'lane') {
    dimensions.set(SPACING, SPACING, 64 * SPACING);
    center.set(
      ((highlight.index % 5) - 2) * SPACING,
      (2 - Math.floor(highlight.index / 5)) * SPACING,
      0,
    );
  } else {
    dimensions.set(5 * SPACING, 5 * SPACING, SPACING);
    center.z = (highlight.index - 31.5) * SPACING;
  }
  return { center, dimensions };
}

export function thetaGuideBoxes(guide: ThetaGuide): { center: THREE.Vector3; dimensions: THREE.Vector3; stage: number }[] {
  const column = (x: number, z: number, stage: number) => ({
    center: new THREE.Vector3((x - 2) * SPACING, 0, (z - 31.5) * SPACING),
    dimensions: new THREE.Vector3(SPACING, 5 * SPACING, SPACING),
    stage,
  });
  return [
    { center: positionForIndex(guide.bit), dimensions: new THREE.Vector3(SPACING, SPACING, SPACING), stage: 0 },
    column(guide.sourceX, guide.z, 0),
    column(guide.directX, guide.z, 1),
    column(guide.rotatedX, guide.rotatedZ, 2),
  ];
}

/** One orthographic, on-demand 5×5×64 bit view with a complete 2D fallback. */
export class Sha3Scene {
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  private readonly scene = new THREE.Scene();
  private readonly renderer: THREE.WebGLRenderer | null = null;
  private readonly context2d: CanvasRenderingContext2D | null = null;
  private readonly mesh: THREE.InstancedMesh;
  private readonly fillAttribute: THREE.InstancedBufferAttribute;
  private readonly material: THREE.ShaderMaterial;
  private outline: THREE.LineSegments | null = null;
  private highlight: Highlight = null;
  private guideOutlines: GuideOutline[] = [];
  private guideProgress = 1;
  private width = 1;
  private height = 1;
  private turn = 45;
  private elevation = 28;
  private mode: ViewMode = 'bits';
  private bits = new Uint8Array(BIT_COUNT);
  private animationFrame = 0;
  private animating = false;
  private lastDuration = 0;
  /** x, y, z and scale for each cube as drawn now; both renderers read it. */
  private readonly placed = new Float32Array(BIT_COUNT * 4);
  private guide: ThetaGuide | null = null;
  private dragging: { x: number; y: number } | null = null;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly onViewChange: (turn: number, elevation: number) => void;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly container: HTMLElement,
    onViewChange: (turn: number, elevation: number) => void,
  ) {
    this.onViewChange = onViewChange;
    this.camera.up.set(0, 1, 0);
    const force2d = new URLSearchParams(window.location.search).get('renderer') === '2d';
    if (!force2d) {
      try {
        const context = canvas.getContext('webgl2', {
          antialias: true, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance',
        });
        if (!context) throw new Error('WebGL2 is unavailable.');
        this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: false, preserveDrawingBuffer: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.setClearColor(BACKGROUND);
        canvas.dataset.renderer = 'webgl';
      } catch { /* fall through to the complete Canvas 2D renderer */ }
    }
    if (!this.renderer) {
      this.context2d = canvas.getContext('2d');
      if (!this.context2d) throw new Error('Neither WebGL nor Canvas 2D is available.');
      canvas.dataset.renderer = 'canvas-2d';
    }

    const geometry = new THREE.BoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE);
    this.fillAttribute = new THREE.InstancedBufferAttribute(new Float32Array(BIT_COUNT), 1);
    geometry.setAttribute('aFill', this.fillAttribute);
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      vertexShader: `
        attribute float aFill;
        varying float vFill;
        varying vec2 vUv;
        varying vec3 vColor;
        void main() {
          vFill = aFill;
          vUv = uv;
          vColor = vec3(1.0);
          #ifdef USE_INSTANCING_COLOR
            vColor = instanceColor;
          #endif
          vec4 worldPosition = instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * modelViewMatrix * worldPosition;
        }
      `,
      fragmentShader: `
        varying float vFill;
        varying vec2 vUv;
        varying vec3 vColor;
        void main() {
          float edge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
          if (vFill < 0.5 && edge > 0.055) discard;
          gl_FragColor = vec4(vColor, vFill > 0.5 ? 1.0 : 0.55);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.mesh = new THREE.InstancedMesh(geometry, this.material, BIT_COUNT);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.updateMatrices(1);
    this.bindInput();
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.setCamera(45, 28);
  }

  private bindInput(): void {
    this.canvas.addEventListener('pointerdown', (event) => {
      this.dragging = { x: event.clientX, y: event.clientY };
      this.canvas.setPointerCapture(event.pointerId);
    });
    this.canvas.addEventListener('pointermove', (event) => {
      if (!this.dragging) return;
      const dx = event.clientX - this.dragging.x;
      const dy = event.clientY - this.dragging.y;
      this.dragging = { x: event.clientX, y: event.clientY };
      this.setCamera(this.turn + dx * 0.35, this.elevation - dy * 0.25);
    });
    this.canvas.addEventListener('pointerup', () => { this.dragging = null; });
    this.canvas.addEventListener('pointercancel', () => { this.dragging = null; });
    this.canvas.addEventListener('keydown', (event) => {
      const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', '_', 'Home', 'f', 'F', 's', 'S'];
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'Home') return this.overview();
      if (event.key.toLowerCase() === 'f') return this.front();
      if (event.key.toLowerCase() === 's') return this.side();
      if (event.key === '+' || event.key === '=') return this.zoom('in');
      if (event.key === '-' || event.key === '_') return this.zoom('out');
      if (event.key === 'ArrowLeft') this.setCamera(this.turn - 5, this.elevation);
      if (event.key === 'ArrowRight') this.setCamera(this.turn + 5, this.elevation);
      if (event.key === 'ArrowUp') this.setCamera(this.turn, this.elevation + 5);
      if (event.key === 'ArrowDown') this.setCamera(this.turn, this.elevation - 5);
    });
  }

  private setCamera(turn: number, elevation: number): void {
    this.turn = THREE.MathUtils.clamp(turn, 0, 90);
    this.elevation = THREE.MathUtils.clamp(elevation, -60, 60);
    const theta = THREE.MathUtils.degToRad(this.turn);
    const phi = THREE.MathUtils.degToRad(this.elevation);
    this.camera.position.set(
      100 * Math.sin(theta) * Math.cos(phi),
      100 * Math.sin(phi),
      100 * Math.cos(theta) * Math.cos(phi),
    );
    this.camera.lookAt(0, 0, 0);
    this.fitCamera();
    this.onViewChange(this.turn, this.elevation);
    this.render();
  }

  private fitCamera(): void {
    this.camera.updateMatrixWorld();
    const inverse = this.camera.matrixWorldInverse;
    let maximumX = 0;
    let maximumY = 0;
    const corner = new THREE.Vector3();
    for (const x of [-2.9, 2.9]) for (const y of [-2.9, 2.9]) for (const z of [-33.6, 33.6]) {
      corner.set(x, y, z).applyMatrix4(inverse);
      maximumX = Math.max(maximumX, Math.abs(corner.x));
      maximumY = Math.max(maximumY, Math.abs(corner.y));
    }
    const aspect = this.width / this.height;
    const vertical = Math.max(3.2, maximumY * 1.16, maximumX * 1.16 / aspect);
    this.camera.left = -vertical * aspect;
    this.camera.right = vertical * aspect;
    this.camera.top = vertical;
    this.camera.bottom = -vertical;
    this.camera.updateProjectionMatrix();
  }

  private resize(): void {
    this.width = Math.max(1, this.container.clientWidth);
    this.height = Math.max(1, this.container.clientHeight);
    if (this.renderer) this.renderer.setSize(this.width, this.height, false);
    else {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.width * ratio);
      this.canvas.height = Math.round(this.height * ratio);
      this.context2d?.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    this.fitCamera();
    this.render();
  }

  setTurn(turn: number): void { this.setCamera(turn, 0); }
  front(): void { this.camera.zoom = 1; this.setCamera(0, 0); }
  side(): void { this.camera.zoom = 1; this.setCamera(90, 0); }
  overview(): void { this.camera.zoom = 1; this.setCamera(45, 28); }
  resetCamera(): void { this.overview(); }
  zoom(direction: 'in' | 'out'): void {
    this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom * (direction === 'in' ? 1.18 : 1 / 1.18), 0.65, 3);
    this.camera.updateProjectionMatrix();
    this.render();
  }

  setData(
    bits: Uint8Array, mode: ViewMode, previous?: Uint8Array, step?: StepName,
    thetaGuide: ThetaGuide | null = null, duration = STEP_DURATION,
  ): void {
    if (bits.length !== BIT_COUNT) throw new Error('The SHA-3 view needs exactly 1,600 bits.');
    cancelAnimationFrame(this.animationFrame);
    this.animating = false;
    this.guide = thetaGuide;
    this.setThetaGuide(thetaGuide);
    this.guideProgress = previous && thetaGuide && !this.reducedMotion.matches ? 0 : 1;
    this.bits = bits.slice();
    this.mode = mode;
    const colour = new THREE.Color();
    for (let index = 0; index < BIT_COUNT; index += 1) {
      const filled = bits[index] === 1;
      this.fillAttribute.setX(index, filled ? 1 : 0);
      if (mode === 'changes') colour.set(filled ? ACCENT : FAINT);
      else if (filled) colour.set(Math.floor(index / 64) < 17 ? ACCENT : CAPACITY);
      else colour.set(Math.floor(index / 64) < 17 ? FAINT : CAPACITY_FAINT);
      this.mesh.setColorAt(index, colour);
    }
    this.fillAttribute.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    if (!previous || !step || this.reducedMotion.matches) {
      this.guideProgress = 1;
      this.updateGuideVisibility();
      this.updateMatrices(1);
      this.render();
      return;
    }
    const started = performance.now();
    this.animating = true;
    this.lastDuration = duration;
    const animate = (now: number) => {
      const progress = clamp01((now - started) / duration);
      this.guideProgress = progress;
      this.updateGuideVisibility();
      this.updateMatrices(progress, step, previous);
      this.render();
      if (progress < 1) this.animationFrame = requestAnimationFrame(animate);
      else this.animating = false;
    };
    this.animationFrame = requestAnimationFrame(animate);
  }

  private updateMatrices(progress: number, step?: StepName, previous?: Uint8Array): void {
    const matrix = new THREE.Matrix4();
    const scale = new THREE.Vector3(1, 1, 1);
    const quaternion = new THREE.Quaternion();
    const moves = step === 'rho' || step === 'pi';
    for (let index = 0; index < BIT_COUNT; index += 1) {
      const position = movingPosition(index, step, ease(progress));
      let size = 1;
      if (previous && !moves && previous[index] !== this.bits[index]) {
        // With theta's guide on, each destination column fills as its outline appears.
        const start = !this.guide ? 0 : Math.floor(index / 64) % 5 === this.guide.directX ? 0.3 : 0.62;
        size = 0.12 + 0.88 * ease(clamp01((progress - start) / (1 - start)));
      }
      this.placed.set([position.x, position.y, position.z, size], index * 4);
      scale.setScalar(size);
      matrix.compose(position, quaternion, scale);
      this.mesh.setMatrixAt(index, matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private setThetaGuide(guide: ThetaGuide | null): void {
    for (const outline of this.guideOutlines) {
      this.scene.remove(outline.lines);
      outline.lines.geometry.dispose();
      outline.material.dispose();
    }
    this.guideOutlines = [];
    if (!guide) return;
    const colours = ['#f4f0d2', '#f3d38a', '#4cc9f0', '#4cc9f0'];
    thetaGuideBoxes(guide).forEach((box, index) => {
      const geometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(box.dimensions.x, box.dimensions.y, box.dimensions.z));
      const material = new THREE.LineBasicMaterial({ color: colours[index], depthTest: false, transparent: true, opacity: 0.95 });
      const lines = new THREE.LineSegments(geometry, material);
      lines.position.copy(box.center);
      lines.renderOrder = 3 + box.stage;
      this.scene.add(lines);
      this.guideOutlines.push({ lines, material, stage: box.stage, center: box.center, dimensions: box.dimensions });
    });
  }

  private updateGuideVisibility(): void {
    for (const outline of this.guideOutlines) {
      const start = outline.stage === 0 ? 0 : outline.stage === 1 ? 0.3 : 0.62;
      outline.material.opacity = Math.min(0.95, Math.max(0, (this.guideProgress - start) * 2.4));
    }
  }

  setHighlight(highlight: Highlight): void {
    this.highlight = highlight;
    if (this.outline) {
      this.scene.remove(this.outline);
      this.outline.geometry.dispose();
      (this.outline.material as THREE.Material).dispose();
      this.outline = null;
    }
    if (!highlight) { this.render(); return; }
    const { center, dimensions } = highlightBox(highlight);
    const geometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(dimensions.x, dimensions.y, dimensions.z));
    this.outline = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: '#f3d38a', depthTest: false }));
    this.outline.position.copy(center);
    this.outline.renderOrder = 2;
    this.scene.add(this.outline);
    this.render();
  }

  private project(vector: THREE.Vector3): [number, number] {
    const projected = vector.clone().project(this.camera);
    return [(projected.x * 0.5 + 0.5) * this.width, (-projected.y * 0.5 + 0.5) * this.height];
  }

  projectBit(index: number): { x: number; y: number } {
    this.camera.updateMatrixWorld();
    const [x, y] = this.project(positionForIndex(index));
    return { x, y };
  }

  private strokeFallbackBox(center: THREE.Vector3, dimensions: THREE.Vector3, colour: string, alpha: number): void {
    const context = this.context2d!;
    const corners: THREE.Vector3[] = [];
    for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) {
      corners.push(new THREE.Vector3(center.x + x * dimensions.x, center.y + y * dimensions.y, center.z + z * dimensions.z));
    }
    const edges = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]];
    context.globalAlpha = alpha;
    context.strokeStyle = colour;
    context.lineWidth = 1.25;
    for (const [from, to] of edges) {
      const [x1, y1] = this.project(corners[from]);
      const [x2, y2] = this.project(corners[to]);
      context.beginPath(); context.moveTo(x1, y1); context.lineTo(x2, y2); context.stroke();
    }
    context.lineWidth = 1;
  }

  private renderFallback(): void {
    const context = this.context2d!;
    context.globalAlpha = 1;
    context.fillStyle = BACKGROUND;
    context.fillRect(0, 0, this.width, this.height);
    this.camera.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0).multiplyScalar(CUBE_SIZE / 2);
    for (let index = 0; index < BIT_COUNT; index += 1) {
      const center = new THREE.Vector3().fromArray(this.placed, index * 4);
      const [x, y] = this.project(center);
      const [edgeX] = this.project(center.clone().add(right));
      const size = Math.max(1.2, Math.abs(edgeX - x) * 2 * this.placed[index * 4 + 3]);
      const filled = this.bits[index] === 1;
      context.globalAlpha = filled ? 1 : 0.55;
      const rateLane = Math.floor(index / 64) < 17;
      context.fillStyle = this.mode === 'changes' ? ACCENT : rateLane ? ACCENT : CAPACITY;
      context.strokeStyle = this.mode === 'bits' && !rateLane ? CAPACITY_FAINT : FAINT;
      if (filled) context.fillRect(x - size / 2, y - size / 2, size, size);
      else context.strokeRect(x - size / 2, y - size / 2, size, size);
    }
    if (this.highlight) {
      const { center, dimensions } = highlightBox(this.highlight);
      this.strokeFallbackBox(center, dimensions, '#f3d38a', 0.95);
    }
    const colours = ['#f4f0d2', '#f3d38a', '#4cc9f0', '#4cc9f0'];
    this.guideOutlines.forEach((outline, index) => {
      this.strokeFallbackBox(outline.center, outline.dimensions, colours[index], outline.material.opacity);
    });
    context.globalAlpha = 1;
  }

  render(): void {
    if (this.renderer) this.renderer.render(this.scene, this.camera);
    else this.renderFallback();
  }

  getStats(): Record<string, unknown> {
    return {
      renderer: this.renderer ? 'webgl' : 'canvas-2d',
      camera: this.camera.isOrthographicCamera ? 'orthographic' : 'other',
      instances: BIT_COUNT,
      drawCalls: this.renderer?.info.render.calls ?? 1,
      triangles: this.renderer?.info.render.triangles ?? 0,
      turn: this.turn,
      elevation: this.elevation,
      mode: this.mode,
      zoom: this.camera.zoom,
      animating: this.animating,
      lastDuration: this.lastDuration,
      thetaGuides: this.guideOutlines.length,
      highlight: this.highlight ? { ...this.highlight } : null,
    };
  }
}
