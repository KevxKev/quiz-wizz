"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

import { DRACO, LIGHTS, MODELS } from "./assets";
import { FLAME_FRAGMENT, NOISE } from "./glsl";
import { Motes } from "./Atmosphere";
import { LIBRARY, REALM, type Vec3 } from "./layout";
import { useNightReflections, useStone } from "./stone";

// The inside of the Library of the Muses, from art/olympus/build_muses.py. It stands behind the
// golden doors of the treasury, in the same world, and is only drawn while they are open or the
// camera is within.

const { nave, hall, archive, desk } = LIBRARY.lamps;
const LAMPS: { at: Vec3; size: number }[] = [
  ...[...nave, ...hall].map((at) => ({ at, size: 0.62 })), ...archive.map((at) => ({ at, size: 0.42 })), { at: desk, size: 0.3 },
];

/** All flames of the library in two drawings: their halos and the fire itself. */
function Lamps() {
  const shared = useMemo(() => ({ uTime: { value: 0 }, uLit: { value: 1 }, uReady: { value: 1 }, uBurst: { value: 0 }, uFete: { value: 0 } }), []);
  const { geometry, materials } = useMemo(() => {
    const quad = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute("position", quad.attributes.position);
    g.setAttribute("uv", quad.attributes.uv);
    g.setAttribute("lamp", new THREE.InstancedBufferAttribute(new Float32Array(LAMPS.flatMap(({ at, size }) => [...at, size])), 4));
    g.instanceCount = LAMPS.length;
    const vertex = (width: number, height: number, up: number) => /* glsl */ `
      attribute vec4 lamp; varying vec2 vUv; varying float vSeed;
      void main() {
        vUv = uv; vSeed = lamp.x * 3.1 + lamp.z * 1.7;
        vec4 c = modelViewMatrix * vec4(lamp.xyz + vec3(0.0, ${up.toFixed(2)} * lamp.w, 0.0), 1.0);
        c.xy += position.xy * vec2(${width.toFixed(2)}, ${height.toFixed(2)}) * lamp.w * ${REALM.vault.scale.toFixed(2)};
        gl_Position = projectionMatrix * c;
      }`;
    const common = { uniforms: shared, transparent: true, depthWrite: false };
    return {
      geometry: g,
      materials: [
        new THREE.ShaderMaterial({ ...common, blending: THREE.AdditiveBlending, vertexShader: vertex(8.5, 8.5, 0.9), fragmentShader: /* glsl */ `
          uniform float uTime; varying vec2 vUv; varying float vSeed;
          void main() {
            float d = length(vUv - 0.5) * 2.0, g = max(0.0, 1.0 - d);
            gl_FragColor = vec4(vec3(1.0, 0.50, 0.16) * g * g * g * (0.40 + 0.03 * sin(uTime * 7.0 + vSeed) + 0.03 * sin(uTime * 11.3 + vSeed * 2.0)), 1.0);
          }` }),
        new THREE.ShaderMaterial({ ...common, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, vertexShader: vertex(2.9, 3.5, 1.42), fragmentShader: FLAME_FRAGMENT.replace("uSeed, ", "").replace("varying vec2 vUv;", "varying vec2 vUv; varying float vSeed;").replaceAll("uSeed", "vSeed") }),
      ],
    };
  }, [shared]);
  // Three.js values are changed in place, outside React, on every frame.
  // eslint-disable-next-line react-hooks/immutability
  useFrame(({ clock }) => { shared.uTime.value = clock.elapsedTime; });
  return materials.map((material, i) => <mesh key={i} geometry={geometry} material={material} renderOrder={5 + i} frustumCulled={false} />);
}

/** Moonlight falling through the three great windows, and the glow around the golden lyre. */
function MoonShafts() {
  const material = useRef<THREE.ShaderMaterial>(null);
  const height = useThree((s) => s.size.height);
  const geometry = useMemo(() => {
    const position: number[] = [], uv: number[] = [], index: number[] = [];
    const [cx, floor, cz] = LIBRARY.center;
    for (const window of LIBRARY.windows) {
      const a = (window * Math.PI) / 180, out = new THREE.Vector3(Math.sin(a), 0, -Math.cos(a)), side = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      for (let layer = 0; layer < 4; layer += 1) {
        const first = position.length / 3, x = (layer - 1.5) * 1.15;
        // From the pane down to the floor, along the direction of the moonlight.
        for (const [r, y, v] of [[LIBRARY.wall - 0.2, 15.2, 1], [LIBRARY.wall - 0.2, 3.8, 1], [3.2, floor + 0.1, 0], [3.2, floor + 7.6, 0]]) {
          const at = out.clone().multiplyScalar(r).addScaledVector(side, x);
          position.push(cx + at.x, y, cz + at.z);
          uv.push(y > 7 ? 1 : 0, v);
        }
        index.push(first, first + 1, first + 2, first, first + 2, first + 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    return g;
  }, []);
  const uniforms = useMemo(() => ({ uTime: { value: 0 } }), []);
  useFrame(({ clock }) => { if (material.current) material.current.uniforms.uTime.value = clock.elapsedTime; });
  return (
    <mesh geometry={geometry} renderOrder={4} visible={height > 0}>
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={/* glsl */ `
          varying vec2 vUv; varying vec3 vAt; varying float vFace;
          void main() {
            vUv = uv; vAt = position;
            vec4 c = modelViewMatrix * vec4(position, 1.0);
            // A sheet seen on edge would show as a line; one seen too near, as a wall.
            vFace = smoothstep(3.0, 9.0, -c.z);
            gl_Position = projectionMatrix * c;
          }`}
        fragmentShader={/* glsl */ `
          uniform float uTime; varying vec2 vUv; varying vec3 vAt; varying float vFace;
          ${NOISE}
          void main() {
            float dust = 0.45 + 0.9 * vnoise(vec2(vAt.x * 0.7 + vAt.z * 0.5, vAt.y * 0.4 - uTime * 0.05)) * vnoise(vec2(vAt.z * 1.3, vAt.y * 0.9 + uTime * 0.03));
            float across = smoothstep(0.0, 0.28, vUv.x) * smoothstep(1.0, 0.72, vUv.x);
            float along = smoothstep(0.0, 0.45, vUv.y) * (0.35 + 0.65 * vUv.y);
            gl_FragColor = vec4(vec3(0.20, 0.30, 0.72) * across * along * dust * vFace * 0.13, 1.0);
          }`}
      />
    </mesh>
  );
}

/** By lamplight the blue stone is a deep blue, not black. */
function brighten(root: THREE.Object3D) {
  root.traverse((o) => {
    const { material } = o as THREE.Mesh;
    if (material instanceof THREE.MeshStandardMaterial && material.customProgramCacheKey().includes("lapis")) material.color.set("#34409a");
  });
  return root;
}

export function Muses({ share }: { share: number }) {
  const { nodes } = useGLTF(MODELS.library, DRACO) as unknown as { nodes: Record<string, THREE.Object3D> };
  const reflections = useNightReflections();
  const dress = useStone(LIGHTS.library, reflections);
  const { rooms, gold, books } = useMemo(() => ({
    rooms: brighten(dress(nodes.Hall, 0)),
    gold: new THREE.MeshStandardMaterial({ color: "#f3cd7c", metalness: 1, roughness: 0.34, envMap: reflections, envMapIntensity: 1.05 }),
    // Their light was baked into their colours.
    books: new THREE.MeshBasicMaterial({ vertexColors: true }),
  }), [dress, nodes, reflections]);
  const { at, turn, scale } = REALM.vault;
  return (
    <group position={at} rotation={[0, turn, 0]} scale={scale}>
      <primitive object={rooms} />
      <mesh geometry={(nodes.HallGold as THREE.Mesh).geometry} material={gold} />
      <mesh geometry={(nodes.Books as THREE.Mesh).geometry} material={books} />
      <Lamps />
      <MoonShafts />
      <group position={[0, 1, -10]} scale={[0.5, 0.55, 0.7]}><Motes share={share * 0.6} /></group>
    </group>
  );
}
