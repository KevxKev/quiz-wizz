"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

import { NOISE } from "./glsl";
import { paintTexture, seeded } from "./paint";

// Four cloud puffs in one image: R = moonlit amount, A = density.
const PUFFS = /* glsl */ `
  varying vec2 vUv;
  ${NOISE}
  float density(vec2 p, vec2 seed) {
    vec2 warp = vec2(fbm(p * 2.2 + seed, 4), fbm(p * 2.2 + seed + 31.0, 4)) - 0.5;
    float body = 1.0 - length((p + warp * 0.55) * vec2(1.0, 1.75));
    return smoothstep(0.02, 0.75, body + (fbm(p * 3.6 + seed + warp, 7) - 0.5) * 0.95);
  }
  void main() {
    vec2 cell = floor(vUv * 2.0), p = fract(vUv * 2.0) * 2.0 - 1.0, seed = cell * 19.0 + 5.0;
    float d = density(p, seed);
    float up = density(p + vec2(-0.05, 0.10), seed);
    float light = clamp(0.38 + (d - up) * 2.1 + p.y * 0.35, 0.0, 1.0);
    float edge = smoothstep(1.0, 0.72, max(abs(p.x), abs(p.y)));
    gl_FragColor = vec4(light, 0.0, 0.0, d * edge);
  }
`;

type Puff = { at: [number, number, number]; size: number; alpha: number };

const painted = new WeakMap<THREE.WebGLRenderer, THREE.WebGLRenderTarget>();

/** The clouds under the islands of the main menu, the gate and the altar. */
function realmPuffs(rand: () => number) {
  const puffs: Puff[] = [];
  for (let i = 0; i < 34; i += 1) { // a low bed under everything
    puffs.push({ at: [(rand() - 0.62) * 150, -30 + rand() * 9, 112 - rand() * 120], size: 34 + rand() * 34, alpha: 0.6 });
  }
  for (let i = 0; i < 16; i += 1) { // beside the way
    const side = i % 2 ? 1 : -1;
    puffs.push({ at: [side * (22 + rand() * 24), -17 + rand() * 7, 100 - rand() * 66], size: 18 + rand() * 16, alpha: 0.42 });
  }
  return puffs;
}

/** The sea of clouds the sanctuary floats on, plus wisps that cross the lower terraces. */
export function Clouds({ realm = false, share = 1 }: { realm?: boolean; share?: number }) {
  const gl = useThree((s) => s.gl);
  const target = useMemo(() => {
    const known = painted.get(gl) ?? paintTexture(gl, 1024, 1024, PUFFS);
    painted.set(gl, known);
    return known;
  }, [gl]);
  const material = useRef<THREE.ShaderMaterial>(null);

  const geometry = useMemo(() => {
    const rand = seeded(realm ? 41 : 23);
    const puffs: Puff[] = realm ? realmPuffs(rand) : [];
    if (!realm) {
    for (let i = 0; i < 46; i += 1) { // far bank, up to the horizon
      const z = -110 - rand() * 190;
      puffs.push({ at: [(rand() - 0.5) * 420, -9 + rand() * 13 + (z + 110) * -0.02, z], size: 60 + rand() * 60, alpha: 0.75 });
    }
    for (let i = 0; i < 40; i += 1) { // around the island
      const side = i % 2 ? 1 : -1;
      puffs.push({ at: [side * (25 + rand() * 55), -8 + rand() * 7, -78 + rand() * 72], size: 24 + rand() * 26, alpha: 0.62 });
    }
    for (let i = 0; i < 16; i += 1) { // near wisps, low at both sides
      const side = i % 2 ? 1 : -1;
      puffs.push({ at: [side * (17 + rand() * 12), -5.5 + rand() * 3.4, -12 + rand() * 18], size: 13 + rand() * 10, alpha: 0.4 });
    }
    for (let i = 0; i < 44; i += 1) { // the other horizon, seen while the camera circles
      const a = (rand() - 0.5) * 3.6, r = 170 + rand() * 110;
      puffs.push({ at: [Math.sin(a) * r, -10 + rand() * 12, -45 + Math.cos(a) * r], size: 60 + rand() * 60, alpha: 0.75 });
    }
    }
    // Fewer of them are a little denser, so the sea has no holes.
    if (share < 1) puffs.splice(0, puffs.length, ...puffs.filter((_, i) => (i * 0.618034) % 1 < share).map((p) => ({ ...p, size: p.size * 1.12, alpha: Math.min(0.9, p.alpha / Math.sqrt(share)) })));
    puffs.sort((a, b) => a.at[2] - b.at[2]);
    const g = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    g.index = quad.index;
    g.setAttribute("position", quad.attributes.position);
    g.setAttribute("uv", quad.attributes.uv);
    g.setAttribute("at", new THREE.InstancedBufferAttribute(new Float32Array(puffs.flatMap((p) => p.at)), 3));
    g.setAttribute("look", new THREE.InstancedBufferAttribute(new Float32Array(puffs.flatMap((p, i) => [p.size, p.alpha, i % 4, rand() * 6.28])), 4));
    g.instanceCount = puffs.length;
    return g;
  }, [realm, share]);

  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uMap: { value: target.texture } }), [target]);
  useFrame(({ clock }) => {
    if (material.current) material.current.uniforms.uTime.value = clock.elapsedTime;
  });
  return (
    <mesh geometry={geometry} frustumCulled={false} renderOrder={2}>
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        uniforms={uniforms}
        vertexShader={/* glsl */ `
          attribute vec3 at; attribute vec4 look; uniform float uTime;
          varying vec2 vUv; varying float vAlpha, vFar, vHeight;
          void main() {
            float flip = mod(look.z, 2.0) * 2.0 - 1.0;
            vUv = (vec2(mod(look.z, 2.0), floor(look.z / 2.0)) + uv) * 0.5;
            vec3 p = at;
            p.x += sin(uTime * 0.021 + look.w) * look.x * 0.16;
            p.y += sin(uTime * 0.06 + look.w * 2.0) * look.x * 0.012;
            vec4 c = viewMatrix * vec4(p, 1.0);
            c.xy += position.xy * vec2(look.x * 1.7 * flip, look.x * 0.8);
            vAlpha = look.y * (0.85 + 0.15 * sin(uTime * 0.09 + look.w));
            vFar = smoothstep(40.0, 300.0, -c.z);
            vHeight = p.y + position.y * look.x * 0.8;
            gl_Position = projectionMatrix * c;
          }`}
        fragmentShader={/* glsl */ `
          uniform sampler2D uMap; varying vec2 vUv; varying float vAlpha, vFar, vHeight;
          void main() {
            vec4 t = texture2D(uMap, vUv);
            vec3 shade = mix(vec3(0.014, 0.022, 0.078), vec3(0.034, 0.056, 0.155), vFar);
            vec3 lit = mix(vec3(0.20, 0.27, 0.52), vec3(0.15, 0.215, 0.43), vFar);
            gl_FragColor = vec4(mix(shade, lit, t.r * t.r), t.a * vAlpha);
          }`}
      />
    </mesh>
  );
}

/** Motes of divine light rising through the sanctuary. */
export function Motes({ share = 1 }: { share?: number }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const dpr = useThree((s) => s.viewport.dpr);
  const height = useThree((s) => s.size.height);
  const geometry = useMemo(() => {
    const rand = seeded(5);
    const pos: number[] = [], seed: number[] = [];
    for (let i = 0; i < 260 * share; i += 1) {
      pos.push((rand() - 0.5) * 44, rand() * 22, 14 - rand() * 60);
      seed.push(rand(), rand());
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("seed", new THREE.Float32BufferAttribute(seed, 2));
    return g;
  }, [share]);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uScale: { value: 1 } }), []);
  useFrame(({ clock }) => {
    if (!material.current) return;
    material.current.uniforms.uTime.value = clock.elapsedTime;
    material.current.uniforms.uScale.value = (dpr * height) / 900;
  });
  return (
    <points geometry={geometry} frustumCulled={false} renderOrder={4}>
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={/* glsl */ `
          attribute vec2 seed; uniform float uTime, uScale; varying vec3 vColor;
          void main() {
            vec3 p = position;
            float rise = fract(p.y / 22.0 + uTime * (0.006 + seed.x * 0.010));
            p.y = rise * 22.0 - 1.0;
            p.x += sin(uTime * 0.21 + seed.y * 40.0) * 0.9;
            p.z += cos(uTime * 0.17 + seed.x * 40.0) * 0.7;
            vec4 c = modelViewMatrix * vec4(p, 1.0);
            float glint = 0.45 + 0.55 * sin(uTime * (0.6 + seed.x) + seed.y * 30.0);
            vColor = mix(vec3(1.0, 0.72, 0.34), vec3(0.45, 0.72, 1.0), step(0.62, seed.x)) * glint * sin(rise * 3.1416) * smoothstep(4.0, 14.0, -c.z);
            gl_PointSize = clamp((46.0 + seed.y * 60.0) / -c.z, 1.5, 7.0) * uScale;
            gl_Position = projectionMatrix * c;
          }`}
        fragmentShader="varying vec3 vColor; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vColor * pow(max(0.0, 1.0 - d), 2.0) * 1.7, 1.0); }"
      />
    </points>
  );
}
