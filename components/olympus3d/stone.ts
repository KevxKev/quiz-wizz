"use client";

import { useThree } from "@react-three/fiber";
import { use, useMemo } from "react";
import * as THREE from "three";

import { LIBRARY, LIGHT_RANGE, REALM } from "./layout";
import { loadLights, loadMarble } from "./textures";

// Materials shared by the sanctuary and the theatre.

const nights = new WeakMap<THREE.WebGLRenderer, Promise<THREE.Texture>>();
/** Reflections for the gilding: a small painted night with a moon and warm firelight. The whole
    world shares one. */
export const useNightReflections = () => use(loadNight(useThree((s) => s.gl)));
export function loadNight(gl: THREE.WebGLRenderer) {
  let night = nights.get(gl);
  if (!night) nights.set(gl, night = paintNight(gl));
  return night;
}

/** The part of three's generator that draws; the shaders it uses are its own secret. */
type Draws = { _renderCube?: (target: THREE.WebGLRenderTarget, level: number, material: THREE.Material) => void };

async function paintNight(gl: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: "varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        float lamp(vec3 d, vec3 at, float size) { return smoothstep(size, 1.0, dot(normalize(d), normalize(at))); }
        void main() {
          vec3 c = mix(vec3(0.03, 0.035, 0.08), vec3(0.10, 0.14, 0.34), smoothstep(-0.3, 0.5, vDir.y));
          c += vec3(1.5, 1.9, 2.8) * lamp(vDir, vec3(-0.75, 0.75, 0.8), 0.86);
          c += vec3(3.6, 2.3, 1.0) * lamp(vDir, vec3(0.7, 0.05, 0.75), 0.90);
          c += vec3(2.2, 1.3, 0.5) * lamp(vDir, vec3(-0.6, -0.25, 0.8), 0.90);
          c += vec3(2.6, 1.7, 0.8) * lamp(vDir, vec3(0.0, 0.2, -1.0), 0.88);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  scene.add(sky);
  // Translated in the background; drawn at once, their shaders would hold the page.
  const stand = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType }), camera = new THREE.PerspectiveCamera();
  const translate = (what: THREE.Object3D) => {
    const before = gl.getRenderTarget();
    gl.setRenderTarget(stand);
    const work = gl.compileAsync(what, camera);
    gl.setRenderTarget(before);
    return work;
  };
  await translate(scene);
  const generator = new THREE.PMREMGenerator(gl), draws = generator as unknown as Draws;
  if (typeof draws._renderCube === "function") {
    // Once without drawing, only to learn which shaders it wants.
    const shaders = new Set<THREE.Material>(), box = new THREE.BoxGeometry(1, 1, 1);
    draws._renderCube = (_target, _level, material) => { shaders.add(material); };
    generator.fromScene(scene, 0.02).dispose();
    delete draws._renderCube;
    await translate(new THREE.Group().add(...[...shaders].map((material) => new THREE.Mesh(box, material))));
  }
  const result = generator.fromScene(scene, 0.02);
  generator.dispose();
  sky.geometry.dispose();
  sky.material.dispose();
  stand.dispose();
  return result.texture;
}

const KINDS: Partial<Record<string, "rock" | "leaf" | "lapis" | "wine" | "pale" | "dark">> = { Rock: "rock", Cypress: "leaf", Lapis: "lapis", Wine: "wine", FloorPale: "pale", FloorDark: "dark" };

/** The polished floor of the library shows its lamps and great windows. They are few and their
    places are known, so the reflections are worked out instead of drawing the room twice. */
const MIRRORED = [...LIBRARY.lamps.nave, ...LIBRARY.lamps.hall];
const intoLibrary = () => new THREE.Matrix4().compose(new THREE.Vector3(...REALM.vault.at), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, REALM.vault.turn, 0)), new THREE.Vector3().setScalar(REALM.vault.scale)).invert();
const f = (n: number) => n.toFixed(3);
const REFLECTIONS = /* glsl */ `
  {
    vec3 eye = (uLibrary * vec4(cameraPosition, 1.0)).xyz, look = normalize(vHere - eye);
    float ripple = (veins - 0.5) * 0.02;
    vec3 ray = reflect(look, normalize(vec3(ripple, 1.0, -ripple)));
    float grazing = 0.10 + 0.90 * pow(1.0 - abs(look.y), 4.0);
    vec3 shine = vec3(0.0);
    for (int i = 0; i < ${MIRRORED.length}; i++) {
      vec3 to = uLamps[i] + vec3(0.0, 0.7, 0.0) - vHere;
      float along = max(dot(to, ray), 0.0);
      vec3 miss = to - ray * along;
      float d2 = dot(miss.xz, miss.xz) * 5.0 + miss.y * miss.y * 0.35;
      shine += vec3(1.5, 0.78, 0.30) * exp(-d2 * 1.7);
    }
    vec2 from = vHere.xz - vec2(${f(LIBRARY.center[0])}, ${f(LIBRARY.center[2])}), way = ray.xz;
    float a = dot(way, way), b = dot(from, way), c = dot(from, from) - ${f(LIBRARY.wall ** 2)};
    float reach = (-b + sqrt(max(b * b - a * c, 0.0))) / max(a, 1e-4);
    vec2 hit = from + way * reach;
    float high = vHere.y + ray.y * reach, angle = degrees(atan(hit.x, -hit.y));
    for (int i = 0; i < ${LIBRARY.windows.length}; i++) {
      float side = abs(angle - uWindows[i]);
      float pane = smoothstep(10.6, 8.8, side) * smoothstep(3.2, 4.4, high) * smoothstep(16.2, 14.0, high);
      float bars = 0.62 + 0.38 * smoothstep(0.35, 0.9, abs(side - 3.4));
      shine += vec3(0.10, 0.17, 0.46) * pane * bars;
    }
    outgoingLight += shine * grazing * (0.75 + 0.5 * veins);
  }`;

/** Cracks and layers in the rock, and moonlight on whatever faces the sky. */
const ROCK = /* glsl */ `
  vec3 rn = normalize(vWorldN + 1e-5);
  float crack = texture2D(uMarble, vec2(vWorld.x + vWorld.z, vWorld.y * 0.55) * 0.055 + 0.3).g;
  float layer = texture2D(uMarble, vec2((vWorld.x - vWorld.z) * 0.012, vWorld.y * 0.085)).g;
  diffuseColor.rgb *= mix(0.74, 1.14, smoothstep(0.66, 0.90, crack)) * mix(0.88, 1.1, smoothstep(0.74, 0.94, layer));
  diffuseColor.rgb *= mix(vec3(1.12, 1.15, 1.25), vec3(1.5, 1.5, 1.44), smoothstep(0.05, 0.75, rn.y));`;
/** Small upright sprays of needles, lighter at their tips. */
const FOLIAGE = /* glsl */ `
  float spray = texture2D(uMarble, vec2(vWorld.x + vWorld.z * 0.7, vWorld.y * 0.42) * 0.62).g * 0.6 + texture2D(uMarble, vec2(vWorld.z - vWorld.x * 0.7, vWorld.y * 0.35) * 1.15).g * 0.4;
  diffuseColor.rgb *= mix(vec3(0.85, 0.88, 0.92), vec3(1.3, 1.32, 1.2), smoothstep(0.78, 0.96, spray));`;

/** Adds marble veining to a baked material without needing a second set of UVs. */
function bakedMaterial(source: string, light: THREE.Texture, marble: THREE.Texture, reflections: THREE.Texture, moves: boolean) {
  const kind = KINDS[source] ?? "marble";
  const floor = kind === "pale" || kind === "dark", polished = kind === "marble" || kind === "lapis" || floor;
  const material = new THREE.MeshStandardMaterial({
    color: { marble: "#dfe0e8", rock: "#9197b8", leaf: "#2b4a45", lapis: "#1b2150", wine: "#5a2478", pale: "#aab0cc", dark: "#39427a" }[kind],
    roughness: floor ? 0.24 : polished ? 0.42 : 0.95,
    lightMap: light,
    lightMapIntensity: Math.PI * LIGHT_RANGE * (kind === "leaf" ? 1.5 : 0.84),
    envMap: polished ? reflections : null,
    envMapIntensity: 0.16,
    side: kind === "wine" ? THREE.DoubleSide : THREE.FrontSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMarble = { value: marble };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWorld; varying vec3 vWorldN;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvWorld = ${moves ? "position" : "(modelMatrix * vec4(position, 1.0)).xyz"}; vWorldN = mat3(modelMatrix) * normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D uMarble; varying vec3 vWorld; varying vec3 vWorldN; float veins;")
      .replace("#include <map_fragment>", /* glsl */ `
        vec3 tw = pow(abs(normalize(vWorldN + 1e-5)), vec3(6.0)); tw /= tw.x + tw.y + tw.z;
        float ts = ${polished ? "0.11" : "0.09"};
        vec3 mt = texture2D(uMarble, vWorld.zy * ts).rgb * tw.x + texture2D(uMarble, vWorld.xz * ts).rgb * tw.y + texture2D(uMarble, vWorld.xy * ts).rgb * tw.z;
        veins = mt.g;
        diffuseColor.rgb *= ${polished ? "pow(max(mt, 0.0), vec3(1.35))" : "0.35 + 0.8 * pow(max(mt, 0.0), vec3(4.0))"};
        ${kind === "rock" ? ROCK : kind === "leaf" ? FOLIAGE : ""}`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor *= mix(1.35, 0.85, veins);");
    if (!floor) return;
    Object.assign(shader.uniforms, { uLibrary: { value: intoLibrary() }, uLamps: { value: MIRRORED.map((at) => new THREE.Vector3(...at)) }, uWindows: { value: [...LIBRARY.windows] } });
    shader.vertexShader = shader.vertexShader.replace("varying vec3 vWorld;", "varying vec3 vHere; varying vec3 vWorld;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvHere = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("uniform sampler2D uMarble;", `uniform mat4 uLibrary; uniform vec3 uLamps[${MIRRORED.length}]; uniform float uWindows[${LIBRARY.windows.length}]; varying vec3 vHere; uniform sampler2D uMarble;`)
      .replace("#include <opaque_fragment>", `${REFLECTIONS}\n#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `olympus-${floor ? "floor" : kind}${moves ? "-moves" : ""}`;
  return material;
}

/** Returns a function that copies a model and dresses it in stone, lit by one of the baked light
    textures (`lights`, a constant list of names). `moves`: the veins travel with it. */
export function useStone(lights: string[], reflections: THREE.Texture) {
  const gl = useThree((s) => s.gl);
  const veined = loadMarble(gl), lit = loadLights(gl, lights); // both at once
  const maps = use(lit), marble = use(veined);
  return useMemo(() => (root: THREE.Object3D, light: number, moves = false) => {
    const copy = root.clone(true);
    const coats = new Map<string, THREE.Material>(); // equal stone shares one material
    copy.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const { name } = mesh.material as THREE.Material;
      const coat = coats.get(name) ?? bakedMaterial(name, maps[light], marble, reflections, moves);
      coats.set(name, coat);
      mesh.material = coat;
    });
    return copy;
  }, [maps, marble, reflections]);
}
