"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

import { DRACO, LIGHTS, MODELS } from "./assets";
import { BILLBOARD_VERTEX, NOISE, PLAIN_VERTEX } from "./glsl";
import { DOORWAY, REALM } from "./layout";
import { Forecourt } from "./Realm";
import { PartyGlow, ShadowGod, type God } from "./ShadowGods";
import { useNightReflections, useStone } from "./stone";

const MODEL = MODELS.sanctuary;

type Guest = { god: God; at: [number, number, number]; scale: number };
const ISLETS: { at: [number, number, number]; scale: number; turn: number; guests: Guest[] }[] = [
  { at: [66, 17, -128], scale: 1.45, turn: 0.4, guests: [{ god: "dionysus", at: [-4.35, 0, -0.5], scale: 1.05 }, { god: "hermes", at: [4.1, 0, 1.6], scale: 1.0 }] },
  { at: [-66, 36, -150], scale: 1.5, turn: 2.2, guests: [{ god: "athena", at: [3.95, 0, -0.35], scale: 1.05 }] },
];

const place = new THREE.Vector3();
/** How long Athena's islet takes from the one place to the other. */
const ISLET_SECONDS = 6;

/** Light standing in the temple doorway. `power` follows how many players are ready. */
function Doorway({ power }: { power: number }) {
  const group = useRef<THREE.Group>(null);
  // Shared through the constructor; the `uniforms` prop would copy it per material.
  const shared = useMemo<[THREE.ShaderMaterialParameters]>(() => [{ uniforms: { uTime: { value: 0 }, uPower: { value: 0 } } }], []);
  useFrame(({ clock }, dt) => {
    // The same uniforms object drives the door, its glow and the rays.
    const u = (group.current?.children[0] as THREE.Mesh | undefined)?.material as THREE.ShaderMaterial | undefined;
    if (!u) return;
    u.uniforms.uTime.value = clock.elapsedTime;
    u.uniforms.uPower.value = THREE.MathUtils.damp(u.uniforms.uPower.value, power, 1.6, dt);
  });
  const { center, width, height } = DOORWAY;
  return (
    <group ref={group} position={center}>
      <mesh>
        <planeGeometry args={[width, height]} />
        <shaderMaterial
          args={shared}
          vertexShader={PLAIN_VERTEX}
          fragmentShader={/* glsl */ `
            uniform float uTime, uPower; varying vec2 vUv;
            ${NOISE}
            void main() {
              vec2 p = (vUv - vec2(0.5, 0.42)) * vec2(1.0, 1.6);
              float veil = fbm(vec2(vUv.x * 5.0 + fbm(vUv * 2.0, 3), vUv.y * 1.4 - uTime * 0.12), 5);
              float core = exp(-dot(p, p) * 5.5);
              vec3 c = mix(vec3(0.95, 0.46, 0.13), vec3(1.15, 0.80, 0.40), core);
              c *= 0.55 + 0.75 * veil + core * 0.75;
              gl_FragColor = vec4(c * (0.95 + uPower * 1.2), 1.0);
            }`}
        />
      </mesh>
      <mesh position={[0, -0.4, 4]} scale={[24, 24, 1]} renderOrder={3}>
        <planeGeometry />
        <shaderMaterial
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          args={shared}
          vertexShader={BILLBOARD_VERTEX}
          fragmentShader="uniform float uTime, uPower; varying vec2 vUv; void main() { float d = length(vUv - 0.5) * 2.0; float g = pow(max(0.0, 1.0 - d), 2.6); gl_FragColor = vec4(vec3(1.0, 0.60, 0.26) * g * (0.24 + uPower * 0.42) * (1.0 + 0.05 * sin(uTime * 0.9)), 1.0); }"
        />
      </mesh>
      {/* Rays falling down the stair */}
      <mesh position={[0, -5.0, 12]} rotation={[-Math.PI / 2 + 0.36, 0, 0]} renderOrder={3}>
        <planeGeometry args={[20, 27]} />
        <shaderMaterial
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          args={shared}
          vertexShader={PLAIN_VERTEX}
          fragmentShader={/* glsl */ `
            uniform float uTime, uPower; varying vec2 vUv;
            ${NOISE}
            void main() {
              float away = sat(1.0 - vUv.y);
              float x = (vUv.x - 0.5) / (0.14 + away * 0.36);
              float shafts = 0.35 + 0.65 * vnoise(vec2(x * 7.0, uTime * 0.13)) * vnoise(vec2(x * 3.0 + 9.0, uTime * 0.08)) * 2.0;
              float g = smoothstep(1.0, 0.35, abs(x)) * shafts * pow(sat(vUv.y), 1.7) * smoothstep(1.0, 0.93, vUv.y);
              gl_FragColor = vec4(vec3(1.0, 0.64, 0.30) * g * (0.13 + uPower * 0.26), 1.0);
            }`}
        />
      </mesh>
    </group>
  );
}

/** `leaving`: the game starts; Zeus dances out of the doorway to let everyone in. */
export function Sanctuary({ power, calm, leaving = false }: { power: number; calm: boolean; leaving?: boolean }) {
  const { nodes } = useGLTF(MODEL, DRACO) as unknown as { nodes: Record<string, THREE.Object3D> };
  const reflections = useNightReflections();
  const dress = useStone(LIGHTS.sanctuary, reflections);
  const pathMaterial = useRef<THREE.ShaderMaterial>(null);
  const isletGroup = useRef<THREE.Group>(null);
  /** How far Athena's islet is from its place in the lobby: 1 is that of the main menu. */
  const sunk = useRef<number | null>(null);

  const { sanctuary, islet } = useMemo(() => ({ sanctuary: dress(nodes.Sanctuary, 0), islet: dress(nodes.Islet, 1) }), [dress, nodes]);
  const islets = useMemo(() => ISLETS.map(() => islet.clone(true)), [islet]);

  const farIslets = useMemo(() => REALM.far.map(() => islet.clone(true)), [islet]);
  const far = useRef<THREE.Group>(null);

  const pathUniforms = useMemo(() => ({ uTime: { value: 0 }, uPower: { value: 0 } }), []);
  useFrame(({ clock, camera }, dt) => {
    const t = clock.elapsedTime;
    if (far.current) {
      far.current.visible = Boolean(camera.userData.outside);
      // One of them stands where the opening of the main menu begins.
      far.current.children[1].visible = camera.userData.far !== false;
    }
    if (pathMaterial.current) {
      pathMaterial.current.uniforms.uTime.value = t;
      pathMaterial.current.uniforms.uPower.value = THREE.MathUtils.damp(pathMaterial.current.uniforms.uPower.value, power, 1.6, dt);
    }
    const low = camera.userData.realm ? 1 : 0;
    sunk.current = calm || sunk.current === null ? low : THREE.MathUtils.clamp(sunk.current + Math.sign(low - sunk.current) * Math.min(dt, 0.05) / ISLET_SECONDS, 0, 1);
    isletGroup.current?.children.forEach((o, i) => {
      const spot = ISLETS[i], k = i === 1 ? THREE.MathUtils.smootherstep(sunk.current!, 0, 1) : 0, { at, turn, scale } = REALM.athena;
      o.position.set(...spot.at);
      if (k > 0) o.position.lerp(place.set(...at), k);
      if (!calm) o.position.y += Math.sin(t * 0.16 + i * 2) * 0.9;
      o.scale.setScalar(THREE.MathUtils.lerp(spot.scale, scale, k));
      o.children[0].rotation.y = THREE.MathUtils.lerp(spot.turn, turn, k);
    });
  });

  const goldGeometry = (nodes.Gold as THREE.Mesh).geometry;
  const pathGeometry = (nodes.Path as THREE.Mesh).geometry;
  return (
    <>
      <primitive object={sanctuary} />
      <mesh geometry={goldGeometry}>
        <meshStandardMaterial color="#f3cd7c" metalness={1} roughness={0.36} envMap={reflections} envMapIntensity={1.15} />
      </mesh>
      <mesh geometry={pathGeometry}>
        <shaderMaterial
          ref={pathMaterial}
          side={THREE.DoubleSide}
          uniforms={pathUniforms}
          vertexShader="varying float vZ; void main() { vZ = position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }"
          fragmentShader={/* glsl */ `
            uniform float uTime, uPower; varying float vZ;
            void main() {
              float wave = pow(0.5 + 0.5 * sin(vZ * 0.42 + uTime * 0.9), 6.0);
              gl_FragColor = vec4(vec3(1.0, 0.66, 0.30) * (0.62 + 1.5 * wave + uPower * 1.4), 1.0);
            }`}
        />
      </mesh>
      <group ref={isletGroup}>
        {ISLETS.map((spot, i) => (
          <group key={i} position={spot.at} scale={spot.scale}>
            <group rotation={[0, spot.turn, 0]}>
              <primitive object={islets[i]} />
            </group>
            <PartyGlow at={[0, 1.8, 0]} size={17} strength={0.4} />
            {spot.guests.map((guest) => <ShadowGod key={guest.god} {...guest} calm={calm} />)}
          </group>
        ))}
      </group>
      <group ref={far} visible={false}>
        {REALM.far.map((spot, i) => (
          <group key={i} position={spot.at} scale={spot.scale} rotation={[0, spot.turn, 0]}><primitive object={farIslets[i]} /></group>
        ))}
      </group>
      <Forecourt />
      <Doorway power={power} />
      <ShadowGod god="zeus" at={[0, 9.9, -36.6]} aside={leaving ? 4.9 : 0} scale={1.2} calm={calm} />
      <ShadowGod god="poseidon" at={[23.6, 17.45, -44.8]} scale={1.3} calm={calm} />
    </>
  );
}

export function useLaurelGeometry() {
  const { nodes } = useGLTF(MODEL, DRACO) as unknown as { nodes: Record<string, THREE.Mesh> };
  return nodes.Laurel.geometry;
}
