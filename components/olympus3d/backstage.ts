import type { EffectComposer } from "postprocessing";
import * as THREE from "three";

// Gets a part of the world ready behind the scenes. Left to itself, a graphics card prepares
// everything at the moment it is first shown, and the picture stands still for it. Here that work
// is cut into small pieces, a few per frame, and the shaders are translated in the background,
// all at the same time, while the page stays alive.

/** Free for one step of the preparation. */
const LAYER = 31;
/** How long one frame may work on it, in milliseconds. */
const BUDGET = 7;

export type Backstage = {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** Waits until work may be done; false when it is no longer wanted. */
  turn: () => Promise<boolean>;
};
type Drawable = THREE.Object3D & { material: THREE.Material | THREE.Material[] };
const isDrawable = (o: THREE.Object3D): o is Drawable => "material" in o && Boolean(o.material);
const materialsOf = (o: Drawable) => (Array.isArray(o.material) ? o.material : [o.material]);

function texturesOf(objects: Drawable[]) {
  const found = new Set<THREE.Texture>();
  const add = (value: unknown) => { if (value instanceof THREE.Texture && !value.isRenderTargetTexture && value.image) found.add(value); };
  for (const o of objects) for (const m of materialsOf(o)) {
    add((m as THREE.MeshStandardMaterial).lightMap);
    if (m instanceof THREE.ShaderMaterial) for (const u of Object.values(m.uniforms)) add(u.value);
  }
  return found;
}

/** Waits until the graphics card has done what it was given, without holding the page. */
async function settled({ gl, turn }: Backstage) {
  const context = gl.getContext() as WebGL2RenderingContext;
  const fence = context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0);
  context.flush();
  if (!fence) return turn();
  let alive = true;
  for (const end = performance.now() + 3000; alive && performance.now() < end;) {
    alive = await turn();
    if (context.getSyncParameter(fence, context.SYNC_STATUS) === context.SIGNALED) break;
  }
  context.deleteSync(fence);
  return alive;
}

/** Goes through `items`, as many per frame as fit into its share of the time. */
async function inSteps<T>(items: Iterable<T>, turn: Backstage["turn"], act: (item: T) => void) {
  let until = 0;
  for (const item of items) {
    if (performance.now() >= until) {
      if (!await turn()) return false;
      until = performance.now() + BUDGET;
    }
    act(item);
  }
  return true;
}

const programOf = (gl: THREE.WebGLRenderer, material: THREE.Material) => (gl.properties.get(material) as { currentProgram?: { isReady: () => boolean } }).currentProgram;
async function translated(stage: Backstage, materials: Set<THREE.Material>) {
  while (materials.size) {
    if (!await stage.turn()) return false;
    // Every question to the graphics card takes a moment, so after the first "not yet" it is left alone.
    for (const m of materials) {
      if (!(programOf(stage.gl, m)?.isReady() ?? true)) { await new Promise((next) => { window.setTimeout(next, 16); }); break; }
      materials.delete(m);
    }
  }
  return true;
}

/** Prepares everything in `groups`. `shown`: makes the scene for one moment what it will be when
    this part is on screen, and returns the way back; the number of lamps decides about shaders. */
export async function prepare(stage: Backstage, groups: THREE.Object3D[], shown: () => () => void) {
  const { gl, scene, turn } = stage;
  const objects: Drawable[] = [];
  for (const group of groups) group.traverse((o) => { if (isDrawable(o)) objects.push(o); });

  for (const texture of texturesOf(objects)) {
    if (!await turn()) return;
    gl.initTexture(texture);
    if (!await settled(stage)) return;
  }
  // Of the same shader one is enough; the others find it ready.
  const camera = new THREE.PerspectiveCamera(60, 1, 1, 900);
  camera.layers.set(LAYER);
  const stand = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType });
  const onStand = (act: () => void) => {
    const before = gl.getRenderTarget(), back = shown();
    gl.setRenderTarget(stand);
    act();
    gl.setRenderTarget(before);
    back();
  };
  const lamps: THREE.Light[] = [];
  scene.traverse((o) => { if (o instanceof THREE.Light) lamps.push(o); });
  for (const lamp of lamps) lamp.layers.enable(LAYER);
  try {
    const waiting = new Set<THREE.Material>();
    const seen = new Set<THREE.Material>();
    const fresh = objects.filter((o) => materialsOf(o).some((m) => !seen.has(m) && seen.add(m)));
    if (!await inSteps(fresh, turn, (o) => {
      // Only this object, not its children: they have their own turn.
      const { children } = o;
      o.children = [];
      onStand(() => gl.compile(o, camera, scene));
      o.children = children;
      for (const m of materialsOf(o)) waiting.add(m);
    })) return;
    if (!await translated(stage, waiting)) return;

    // The first drawing: shapes go to the graphics card, and it finishes the shaders.
    let pieces: Drawable[] = [], weight = 0;
    const draw = async () => {
      if (!await turn()) return false;
      const culled = pieces.map((o) => o.frustumCulled), hidden: THREE.Object3D[] = [];
      for (const piece of pieces) {
        piece.frustumCulled = false;
        piece.layers.enable(LAYER);
        for (let o: THREE.Object3D | null = piece; o && !groups.includes(o); o = o.parent) if (!o.visible) { hidden.push(o); o.visible = true; }
      }
      onStand(() => gl.render(scene, camera));
      for (const o of hidden) o.visible = false;
      pieces.forEach((o, i) => { o.frustumCulled = culled[i]; o.layers.disable(LAYER); });
      pieces = [];
      weight = 0;
      return settled(stage);
    };
    const known = new Set<string>();
    for (const o of objects) {
      const { geometry } = o as unknown as THREE.Mesh;
      const key = `${geometry?.uuid}:${materialsOf(o).map((m) => m.uuid).join()}`;
      if (known.has(key)) continue;
      known.add(key);
      pieces.push(o);
      weight += 1 + (geometry?.attributes.position?.count ?? 0) / 12000;
      if (weight >= 6 && !await draw()) return;
    }
    if (pieces.length) await draw();
  } finally {
    for (const lamp of lamps) lamp.layers.disable(LAYER);
    stand.dispose();
  }
}

/** The same for the finishing of the picture: glow, colours, grain. */
export async function prepareFinish(stage: Backstage, composer: EffectComposer) {
  const { gl } = stage, waiting = new Set<THREE.Material>();
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera();
  const target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType });
  const add = (material: unknown, screen: boolean) => {
    if (!(material instanceof THREE.Material)) return;
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material), before = gl.getRenderTarget();
    gl.setRenderTarget(screen ? null : target);
    gl.compile(mesh, camera, scene);
    gl.setRenderTarget(before);
    waiting.add(material);
  };
  const last = composer.passes.at(-1);
  for (const pass of composer.passes) {
    add((pass as unknown as { fullscreenMaterial: unknown }).fullscreenMaterial, pass === last);
    for (const effect of (pass as unknown as { effects?: Record<string, unknown>[] }).effects ?? []) {
      for (const inner of [effect.luminancePass, effect.mipmapBlurPass] as Record<string, unknown>[]) {
        if (inner) for (const m of [inner.fullscreenMaterial, inner.downsamplingMaterial, inner.upsamplingMaterial]) add(m, false);
      }
    }
  }
  await translated(stage, waiting);
  target.dispose();
}
