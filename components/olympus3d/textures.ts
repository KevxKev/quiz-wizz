import * as THREE from "three";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";

// The world's pictures. The baked light is stored in a format the graphics card reads directly
// (KTX2), so it needs a quarter of the memory of an ordinary picture and is unpacked outside the
// main thread. art/olympus/pack_light.mjs makes the files from the originals in art/olympus/light.

const MARBLE = "/olympus/marble.webp";
const fileOf = (name: string) => `/olympus/light/${name}.ktx2`;

/** Everything loaded for one 3D world; it goes when that world does. */
type Store = { loader: KTX2Loader; lights: Map<string, Promise<THREE.Texture>>; lists: Map<string, Promise<THREE.Texture[]>>; marble: Promise<THREE.Texture> | null; small: boolean };
const stores = new WeakMap<THREE.WebGLRenderer, Store>();

function storeOf(gl: THREE.WebGLRenderer) {
  let store = stores.get(gl);
  if (!store) {
    const loader = new KTX2Loader().setTranscoderPath("/basis/").setWorkerLimit(Math.max(1, Math.min(4, (navigator.hardwareConcurrency ?? 4) - 1))).detectSupport(gl);
    stores.set(gl, store = { loader, lights: new Map(), lists: new Map(), marble: null, small: false });
  }
  return store;
}

/** Weak computers get the light textures at half their width; call it before anything is loaded. */
export function smallTextures(gl: THREE.WebGLRenderer) {
  storeOf(gl).small = true;
}

function halve(texture: THREE.CompressedTexture) {
  const levels = texture.mipmaps;
  if (!levels || levels.length < 3 || levels[0].width <= 1024) return;
  levels.shift();
  texture.image = { ...texture.image, width: levels[0].width, height: levels[0].height };
}

function load(gl: THREE.WebGLRenderer, store: Store, name: string) {
  const known = store.lights.get(name);
  if (known) return known;
  const ready = store.loader.loadAsync(fileOf(name)).then((texture) => {
    if (store.small) halve(texture);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.channel = 0;
    texture.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
    // The graphics card has its own copy now.
    texture.onUpdate = () => { texture.mipmaps = []; };
    return texture;
  });
  store.lights.set(name, ready);
  return ready;
}

/** The same promise for the same list, as React's `use` needs it. `names` is a constant. */
export function loadLights(gl: THREE.WebGLRenderer, names: string[]) {
  const store = storeOf(gl), key = names.join();
  let list = store.lists.get(key);
  if (!list) store.lists.set(key, list = Promise.all(names.map((name) => load(gl, store, name))));
  return list;
}

/** One marble for the whole world. Its fine veins are why it stays an uncompressed picture. */
export function loadMarble(gl: THREE.WebGLRenderer) {
  const store = storeOf(gl);
  return store.marble ??= new THREE.ImageBitmapLoader().setOptions({ imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" }).loadAsync(MARBLE).then((image) => {
    const marble = new THREE.Texture(image);
    marble.flipY = false; // the loader has already turned it
    marble.colorSpace = THREE.SRGBColorSpace;
    marble.wrapS = marble.wrapT = THREE.RepeatWrapping;
    marble.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    marble.needsUpdate = true;
    return marble;
  });
}

/** The world has been closed, and the graphics card has its memory back. */
export function closeTextures(gl: THREE.WebGLRenderer) {
  stores.get(gl)?.loader.dispose();
  stores.delete(gl);
}
