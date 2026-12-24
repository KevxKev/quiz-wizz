"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

import { DRACO, LIGHTS, MODELS } from "./assets";
import { BILLBOARD_VERTEX, NOISE, PLAIN_VERTEX } from "./glsl";
import { DOORWAY, REALM } from "./layout";
import type { Show } from "./CameraRig";
import { floatAway, Forecourt, Harbour, sideFor } from "./Realm";
import { PartyGlow, ShadowGod, type God } from "./ShadowGods";
import { useNightReflections, useStone } from "./stone";
import { berth, comeOrGo, noStay, putAt } from "./unseen";

const MODEL = MODELS.sanctuary;

type Guest = { god: God; at: [number, number, number]; scale: number };
const DANCERS: Guest[] = [{ god: "dionysus", at: [-4.35, 0, -0.5], scale: 1.05 }, { god: "hermes", at: [4.1, 0, 1.6], scale: 1.0 }];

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

const ISLETS = [berth(REALM.dancers.menu, [7, -9, 9]), berth(REALM.dancers.lobby, [7, -9, 9], [-7, -1.5, 3])];
const FAR_WAY: [number, number, number] = [130, -16, 30];
/** `leaving`: the game starts; Zeus dances out of the doorway to let everyone in. */
export function Sanctuary({ show, power, calm, leaving = false }: { show: Show; power: number; calm: boolean; leaving?: boolean }) {
  const { nodes } = useGLTF(MODEL, DRACO) as unknown as { nodes: Record<string, THREE.Object3D> };
  const reflections = useNightReflections();
  const dress = useStone(LIGHTS.sanctuary, reflections);
  const pathMaterial = useRef<THREE.ShaderMaterial>(null);
  const dancers = useRef<THREE.Group>(null);
  const stays = useRef([noStay(), noStay()]);

  const { sanctuary, islet } = useMemo(() => ({ sanctuary: dress(nodes.Sanctuary, 0), islet: dress(nodes.Islet, 1) }), [dress, nodes]);

  const farIslets = useMemo(() => REALM.far.map(() => islet.clone(true)), [islet]);
  const far = useRef<THREE.Group>(null);
  const gone = useRef(show.place === "sanctuary" ? 1 : 0);

  const pathUniforms = useMemo(() => ({ uTime: { value: 0 }, uPower: { value: 0 } }), []);
  useFrame(({ clock, camera }, dt) => {
    const t = clock.elapsedTime;
    if (far.current) {
      floatAway(far.current, FAR_WAY, gone, show, camera, Math.min(dt, 0.05), calm);
      // One of them stands where the opening of the main menu begins.
      far.current.children[1].visible = camera.userData.far !== false;
    }
    if (pathMaterial.current) {
      pathMaterial.current.uniforms.uTime.value = t;
      pathMaterial.current.uniforms.uPower.value = THREE.MathUtils.damp(pathMaterial.current.uniforms.uPower.value, power, 1.6, dt);
    }
    if (dancers.current) {
      // One islet with two places: it is nowhere until it has left the first and the second is hidden, too.
      const goal = sideFor(show), other = 1 - goal, at = stays.current, step = Math.min(dt, 0.05);
      comeOrGo(ISLETS[other], at[other], false, camera, goal === 1, step, calm);
      comeOrGo(ISLETS[goal], at[goal], !at[other].here, camera, goal === 1, step, calm);
      const side = at[other].here ? other : goal;
      putAt(dancers.current, ISLETS[side], at[side]);
      dancers.current.visible = Boolean(at[side].here);
      if (!calm) dancers.current.position.y += Math.sin(t * 0.16) * 0.9;
      // The gods face the camera by themselves; only their rock is turned.
      dancers.current.children[0].rotation.y = dancers.current.rotation.y;
      dancers.current.rotation.y = 0;
    }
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
      <group ref={dancers}>
        <group><primitive object={islet} /></group>
        <PartyGlow at={[0, 1.8, 0]} size={17} strength={0.4} />
        {DANCERS.map((guest) => <ShadowGod key={guest.god} {...guest} calm={calm} />)}
      </group>
      <group ref={far} visible={false}>
        {REALM.far.map((spot, i) => (
          <group key={i} position={spot.at} scale={spot.scale} rotation={[0, spot.turn, 0]}><primitive object={farIslets[i]} /></group>
        ))}
      </group>
      <Forecourt />
      <Harbour show={show} calm={calm} />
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
