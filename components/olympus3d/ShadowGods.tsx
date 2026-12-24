"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

import { DRACO } from "./assets";
import { BILLBOARD_VERTEX } from "./glsl";
import type { Vec3 } from "./layout";

// Guests at the party: black figures in the spirit of Greek vase painting. Each is a sculpted
// body with the motion capture of a real dancer. art/olympus/build_gods.py makes them.

export type God = "zeus" | "poseidon" | "dionysus" | "athena" | "hermes";

const modelOf = (god: God) => `/olympus/gods/${god}.glb`;

/** Where in the dance each god stands still for people who prefer reduced motion (0–1). */
const STILL: Record<God, number> = { zeus: 0.017, poseidon: 0.3, dionysus: 0.17, athena: 0.42, hermes: 0.5 };

/** The models are 1.7 units tall; at scale 1 a god stands about 4.2. */
const SIZE = 2.5;

// Drawn after the warm glows (render order 3), replacing them. Alpha 0 marks these pixels for
// KeepShadows, which keeps them black after the bloom.
const SHADOW = new THREE.MeshBasicMaterial({ color: "#020308", fog: false, side: THREE.DoubleSide, transparent: true, opacity: 0, blending: THREE.NoBlending });
const AFTER_GLOWS = 4;

/** How much of a dancer is there, 0–1. */
export type Presence = { value: number };
/** The same black, for dancers who come and go: they gather from glowing embers and scatter into
    them on the spot, so they never pass through the marble or the video. */
export function useComingShadow() {
  const [presence] = useState<Presence>(() => ({ value: 1 }));
  const material = useMemo(() => {
    const m = SHADOW.clone();
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uHere = presence;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vBody;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBody = position;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", /* glsl */ `#include <common>
          varying vec3 vBody; uniform float uHere;
          float grain(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
          float cloudy(vec3 p) {
            vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(mix(grain(i), grain(i + vec3(1, 0, 0)), f.x), mix(grain(i + vec3(0, 1, 0)), grain(i + vec3(1, 1, 0)), f.x), f.y),
              mix(mix(grain(i + vec3(0, 0, 1)), grain(i + vec3(1, 0, 1)), f.x), mix(grain(i + vec3(0, 1, 1)), grain(i + vec3(1, 1, 1)), f.x), f.y), f.z);
          }`)
        .replace("#include <opaque_fragment>", /* glsl */ `#include <opaque_fragment>
          if (uHere < 1.0) {
            float left = uHere * 1.12 - (cloudy(vBody * 9.0) * 0.65 + cloudy(vBody * 27.0) * 0.35);
            if (left < 0.0) discard;
            if (left < 0.07) gl_FragColor = vec4(vec3(1.5, 0.72, 0.2) * (1.0 - left / 0.07), 1.0);
          }`);
    };
    return m;
  }, [presence]);
  return { presence, material };
}

/** False when the object or one of its parents is hidden: nothing to animate then. */
export function isShown(object: THREE.Object3D | null) {
  for (let o = object; o; o = o.parent) if (!o.visible) return false;
  return Boolean(object);
}

/** While it is hidden, nothing inside it is calculated either. By itself three.js goes on moving
    every bone of everything that nobody sees. */
export function restWhileHidden(object: THREE.Object3D) {
  object.updateMatrixWorld = function (force) { if (this.visible) THREE.Object3D.prototype.updateMatrixWorld.call(this, force); };
}
const body = new THREE.Sphere();

/** One dancer, feet at `at`, always turned to the camera so the dance reads. `aside` makes
    the god dance that far to the right. */
export function ShadowGod({ god, at, aside = 0, scale = 1, calm, material = SHADOW }: { god: God; at: Vec3; aside?: number; scale?: number; calm: boolean; material?: THREE.Material }) {
  const { scene: model, animations } = useGLTF(modelOf(god), DRACO);
  const scene = useMemo(() => clone(model), [model]); // the same god may be in two places
  const root = useRef<THREE.Group>(null);
  const spot = useRef(new THREE.Vector3());
  const mixer = useRef<THREE.AnimationMixer>(null);
  const saved = useRef({ frame: Math.floor(at[0] * 7) & 1, time: 0 });

  useLayoutEffect(() => {
    restWhileHidden(scene);
    scene.traverse((part) => {
      if (part instanceof THREE.Bone) part.visible = false; // bones move the body, but there is nothing to draw on them
      if (!(part instanceof THREE.Mesh)) return;
      part.material = material;
      part.renderOrder = AFTER_GLOWS;
      part.frustumCulled = false; // the dance moves outside the resting outline
    });
    const player = new THREE.AnimationMixer(scene);
    const dance = animations[0];
    player.clipAction(dance).play();
    if (calm) player.setTime(dance.duration * STILL[god]);
    mixer.current = player;
    return () => { player.stopAllAction(); };
  }, [scene, animations, calm, god, material]);

  useFrame(({ camera }, dt) => {
    if (!root.current || !isShown(root.current)) return;
    // Out of the camera's sight the god stands still, and catches up when it comes back.
    root.current.getWorldPosition(spot.current);
    const { sight } = camera.userData as { sight?: THREE.Frustum }, tall = scale * SIZE;
    body.center.copy(spot.current).y += tall * 0.85;
    body.radius = tall * 2;
    const seen = !sight || sight.intersectsSphere(body), [figure] = root.current.children;
    figure.visible = seen;
    // The dance begins with the picture. On weak computers it moves with every other one.
    if (!calm) {
      const s = saved.current;
      s.time += camera.userData.waiting ? 0 : Math.min(dt, 0.1);
      s.frame += 1;
      if (seen && s.frame % ((camera.userData.stride as number | undefined) ?? 1) === 0) { mixer.current?.update(s.time); s.time = 0; }
    }
    root.current.position.x = THREE.MathUtils.damp(root.current.position.x, at[0] + aside, 2.2, Math.min(dt, 0.1));
    root.current.rotation.y = Math.atan2(camera.position.x - spot.current.x, camera.position.z - spot.current.z);
  });

  return (
    <group ref={root} position={at} scale={scale * SIZE}>
      <primitive object={scene} />
    </group>
  );
}

/** Soft firelight behind the dancers, so black shapes stand out against the night. */
export function PartyGlow({ at, size, strength = 0.5 }: { at: Vec3; size: number; strength?: number }) {
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uStrength: { value: strength } }), [strength]);
  const material = useRef<THREE.ShaderMaterial>(null);
  useFrame(({ clock }) => {
    if (material.current) material.current.uniforms.uTime.value = clock.elapsedTime;
  });
  return (
    <mesh position={at} scale={[size, size * 0.8, 1]} renderOrder={3}>
      <planeGeometry />
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={BILLBOARD_VERTEX}
        fragmentShader="uniform float uTime, uStrength; varying vec2 vUv; void main() { float d = length(vUv - 0.5) * 2.0; float g = pow(max(0.0, 1.0 - d), 1.8); gl_FragColor = vec4(vec3(1.0, 0.52, 0.18) * g * uStrength * (0.9 + 0.1 * sin(uTime * 3.1)), 1.0); }"
      />
    </mesh>
  );
}
