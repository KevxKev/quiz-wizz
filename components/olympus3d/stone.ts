"use client";

import { useThree } from "@react-three/fiber";
import { use, useMemo } from "react";
import * as THREE from "three";

import { LIGHT_RANGE } from "./layout";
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

const KINDS: Partial<Record<string, "rock" | "leaf" | "lapis" | "wine">> = { Rock: "rock", Cypress: "leaf", Lapis: "lapis", Wine: "wine" };

/** Adds marble veining to a baked material without needing a second set of UVs. */
function bakedMaterial(source: string, light: THREE.Texture, marble: THREE.Texture, reflections: THREE.Texture, moves: boolean) {
  const kind = KINDS[source] ?? "marble";
  const polished = kind === "marble" || kind === "lapis";
  const material = new THREE.MeshStandardMaterial({
    color: { marble: "#dfe0e8", rock: "#8d97c4", leaf: "#24413f", lapis: "#1b2150", wine: "#5a2478" }[kind],
    roughness: polished ? 0.42 : 0.95,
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
        diffuseColor.rgb *= ${polished ? "pow(max(mt, 0.0), vec3(1.35))" : "0.35 + 0.8 * pow(max(mt, 0.0), vec3(4.0))"};`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor *= mix(1.35, 0.85, veins);");
  };
  material.customProgramCacheKey = () => `olympus-${kind}${moves ? "-moves" : ""}`;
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
