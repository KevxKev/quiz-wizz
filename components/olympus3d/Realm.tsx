"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";

import { DRACO, LIGHTS, MODELS } from "./assets";
import { Clouds, Motes } from "./Atmosphere";
import type { Show } from "./CameraRig";
import { Flame } from "./Flames";
import { BILLBOARD_VERTEX, NOISE, PLAIN_VERTEX } from "./glsl";
import { REALM, type Spot, type Vec3 } from "./layout";
import { ShadowGod } from "./ShadowGods";
import { useNightReflections, useStone } from "./stone";
import { berth, comeOrGo, noStay, putAt } from "./unseen";

// The way to Olympus, from art/olympus/build_gateway.py: the islands of the main menu, the Divine
// Gate and the altar of the Summoning. It stands in the same world as the sanctuary.

const MODEL = MODELS.gateway;
type Nodes = Record<string, THREE.Object3D>;

/** Numbers that move smoothly; written once per frame by `Realm`, read by its parts. */
type Pulse = {
  /** How far each gate is open, 0–1. */
  gate: number;
  vault: number;
  /** How strongly the library answers to being highlighted, 0–1. */
  entry: number;
  /** The altar gathers power, and lets it go. */
  charge: number;
  burst: number;
  /** The way of light from the altar to the temple, 0–1. */
  way: number;
};
type PulseRef = RefObject<Pulse>;

const GOLD = { color: "#f3cd7c", metalness: 1, roughness: 0.34 };

/** Gilding, and the enamel of the doors. */
function useGilding(reflections: THREE.Texture) {
  return useMemo(() => () => ({
    gold: new THREE.MeshStandardMaterial({ ...GOLD, envMap: reflections, envMapIntensity: 1.2 }),
    enamel: new THREE.MeshStandardMaterial({ color: "#10153f", metalness: 0.25, roughness: 0.3, envMap: reflections, envMapIntensity: 0.75 }),
  }), [reflections]);
}

function gild(root: THREE.Object3D, coat: { gold: THREE.Material; enamel: THREE.Material }) {
  const copy = root.clone(true);
  copy.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) mesh.material = (mesh.material as THREE.Material).name === "Enamel" ? coat.enamel : coat.gold;
  });
  return copy;
}

/** Lets baked marble shine brighter than it was baked. */
function useShine(root: THREE.Object3D, amount: () => number) {
  const materials = useMemo(() => {
    const found: { material: THREE.MeshStandardMaterial; rest: number }[] = [];
    root.traverse((o) => {
      const material = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (material?.lightMap) found.push({ material, rest: material.lightMapIntensity });
    });
    return found;
  }, [root]);
  const last = useRef(-1);
  // Three.js materials are changed in place, outside React, on every frame.
  /* eslint-disable react-hooks/immutability */
  useFrame(() => {
    const now = amount();
    if (Math.abs(now - last.current) < 0.002) return;
    last.current = now;
    for (const { material, rest } of materials) material.lightMapIntensity = rest * (1 + now);
  });
  /* eslint-enable react-hooks/immutability */
}

/** A soft light that always faces the camera; `strength` is read every frame. */
function Glow({ at, size, color, strength, rays = 0 }: { at: Vec3; size: [number, number]; color: Vec3; strength: () => number; rays?: number }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uStrength: { value: 0 }, uColor: { value: new THREE.Vector3(...color) }, uRays: { value: rays } }), [color, rays]);
  useFrame(({ clock }) => {
    if (!material.current) return;
    material.current.uniforms.uTime.value = clock.elapsedTime;
    material.current.uniforms.uStrength.value = strength();
  });
  return (
    <mesh position={at} scale={[size[0], size[1], 1]} renderOrder={5}>
      <planeGeometry />
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={BILLBOARD_VERTEX}
        fragmentShader={/* glsl */ `
          uniform float uTime, uStrength, uRays; uniform vec3 uColor; varying vec2 vUv;
          ${NOISE}
          void main() {
            vec2 p = (vUv - 0.5) * 2.0; float d = length(p), a = atan(p.y, p.x + 1e-5);
            float g = pow(max(0.0, 1.0 - d), 2.6);
            float shafts = vnoise(vec2(a * 5.0, uTime * 0.22)) * vnoise(vec2(a * 11.0 + 7.0, uTime * 0.31)) * 2.6;
            g *= mix(1.0, 0.35 + shafts, uRays * smoothstep(0.05, 0.3, d));
            gl_FragColor = vec4(uColor * g * uStrength * (0.94 + 0.06 * sin(uTime * 1.7)), 1.0);
          }`}
      />
    </mesh>
  );
}

/** Light rising to the sky from `at`. */
function Beacon({ at, width, height, color, strength }: { at: Vec3; width: number; height: number; color: Vec3; strength: () => number }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uStrength: { value: 0 }, uColor: { value: new THREE.Vector3(...color) } }), [color]);
  useFrame(({ clock }) => {
    if (!material.current) return;
    material.current.uniforms.uTime.value = clock.elapsedTime;
    material.current.uniforms.uStrength.value = strength();
  });
  return (
    <mesh position={[at[0], at[1] + height / 2, at[2]]} scale={[width, height, 1]} renderOrder={5}>
      <planeGeometry />
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={BILLBOARD_VERTEX}
        fragmentShader={/* glsl */ `
          uniform float uTime, uStrength; uniform vec3 uColor; varying vec2 vUv;
          ${NOISE}
          void main() {
            float x = abs(vUv.x - 0.5) * 2.0;
            float body = exp(-x * x * 22.0) + exp(-x * x * 4.5) * 0.3;
            float rise = 0.55 + 0.45 * vnoise(vec2(vUv.x * 5.0, vUv.y * 8.0 - uTime * 0.9));
            float fade = pow(sat(1.0 - vUv.y), 1.5) * smoothstep(0.0, 0.04, vUv.y) * (1.0 - smoothstep(0.7, 1.0, x));
            gl_FragColor = vec4(uColor * body * rise * fade * uStrength, 1.0);
          }`}
      />
    </mesh>
  );
}

/** A gate with its two golden leaves and the light behind them. */
function Gate({ spot, stone, nodes, coat, open, warmth, sealed, seed, shut }: { spot: Spot; stone: THREE.Object3D; nodes: Nodes; coat: { gold: THREE.Material; enamel: THREE.Material }; open: () => number; warmth: () => number; /** Light, not a view, stands behind the doors. */ sealed: boolean; seed: number; /** 1 while there is nothing behind the light yet. */ shut?: () => number }) {
  const left = useRef<THREE.Group>(null), right = useRef<THREE.Group>(null);
  const light = useRef<THREE.ShaderMaterial>(null);
  const { gold, leaves } = useMemo(() => ({ gold: gild(nodes.GateGold, coat), leaves: [gild(nodes.DoorLeft, coat), gild(nodes.DoorRight, coat)] }), [nodes, coat]);
  const { half, height, floor, depth } = REALM.door;
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uShut: { value: 1 } }), []);
  useShine(stone, warmth);
  useFrame(({ clock }) => {
    const angle = open() * 1.72;
    if (left.current) left.current.rotation.y = angle;
    if (right.current) right.current.rotation.y = -angle;
    if (!light.current) return;
    light.current.uniforms.uTime.value = clock.elapsedTime;
    if (shut) light.current.uniforms.uShut.value = shut();
  });
  const glow = sealed ? VIOLET_GOLD : WARM;
  return (
    <group position={spot.at} rotation={[0, spot.turn, 0]} scale={spot.scale}>
      <primitive object={stone} />
      <primitive object={gold} />
      <group ref={left} position={[-half, floor, depth]}><primitive object={leaves[0]} /></group>
      <group ref={right} position={[half, floor, depth]}><primitive object={leaves[1]} /></group>
      {/* Only the library has light behind its doors, until the room itself is there. Through the
          Divine Gate one simply sees what lies beyond: no mist hangs in an open doorway. */}
      {sealed && <mesh position={[0, floor + height / 2, -2.3]}>
        <planeGeometry args={[half * 2 + 0.6, height + 0.4]} />
        <shaderMaterial
          ref={light}
          transparent
          depthWrite={false}
          uniforms={uniforms}
          vertexShader={PLAIN_VERTEX}
          fragmentShader={/* glsl */ `
            uniform float uTime, uShut; varying vec2 vUv;
            ${NOISE}
            void main() {
              vec2 p = (vUv - vec2(0.5, 0.42)) * vec2(1.0, 1.5);
              float veil = fbm(vec2(vUv.x * 4.0 + fbm(vUv * 2.0, 3), vUv.y * 1.6 - uTime * 0.13), 5);
              float core = exp(-dot(p, p) * 6.0);
              vec3 c = mix(vec3(0.34, 0.13, 0.62), vec3(1.05, 0.62, 0.30), core) * (0.45 + 0.8 * veil);
              gl_FragColor = vec4(c, uShut);
            }`}
        />
      </mesh>}
      {/* the seam between the leaves */}
      <Glow at={[0, floor + height * 0.5, 0.6]} size={[1.7, height * 1.1]} color={glow} strength={() => (0.12 + Math.max(0, warmth()) * 0.4) * (1 - open() * 0.8)} />
      <Glow at={[0, floor + height * 0.5, 1.4]} size={[26, 24]} color={glow} strength={() => Math.max(0, warmth()) * 0.16 + Math.sin(Math.PI * Math.min(1, open())) * 0.22 + (sealed ? open() * 0.2 : 0)} />
      {REALM.gateFlames.map((at, i) => <Flame key={i} at={at} size={i < 2 ? 1.15 : 1.25} state="ready" seed={seed + i} plain lamp={false} />)}
    </group>
  );
}
/** Lamplight in the windows of the library, seen from outside. */
const PANES = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.95, 0.52, 0.2) });
const WARM: Vec3 = [1.0, 0.62, 0.26];
const BLUE: Vec3 = [0.26, 0.6, 1.25];
const VIOLET_GOLD: Vec3 = [1.0, 0.5, 0.62];
const DAWN: Vec3 = [1.0, 0.72, 0.36];

/** The star that hangs in the rings above the altar. */
function Star({ pulse, calm }: { pulse: PulseRef; calm: boolean }) {
  const core = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uPower: { value: 0 } }), []);
  useFrame(({ clock }) => {
    if (!core.current) return;
    core.current.uniforms.uTime.value = calm ? 0 : clock.elapsedTime;
    core.current.uniforms.uPower.value = pulse.current.charge * 0.6 + pulse.current.burst;
  });
  return (
    <mesh scale={[7.4, 7.4, 1]} renderOrder={6}>
      <planeGeometry />
      <shaderMaterial
        ref={core}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={BILLBOARD_VERTEX}
        fragmentShader={/* glsl */ `
          uniform float uTime, uPower; varying vec2 vUv;
          ${NOISE}
          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float d = length(p), fade = smoothstep(1.0, 0.25, d);
            float size = 1.0 + uPower * 0.7 + 0.05 * sin(uTime * 1.3);
            vec2 q = p / size, r = mat2(0.7071, 0.7071, -0.7071, 0.7071) * q;
            float lights = exp(-abs(q.x) * 46.0) * exp(-abs(q.y) * 4.2) + exp(-abs(q.y) * 46.0) * exp(-abs(q.x) * 5.4);
            float small = exp(-abs(r.x) * 60.0) * exp(-abs(r.y) * 9.0) + exp(-abs(r.y) * 60.0) * exp(-abs(r.x) * 9.0);
            float a = atan(q.y, q.x + 1e-5);
            float fire = fbm(vec2(a * 1.6 + 5.0, d * 7.0 - uTime * 0.5), 4);
            float body = smoothstep(0.135 + fire * 0.05, 0.06, length(q));
            float halo = exp(-length(q) * 7.5);
            vec3 c = vec3(1.9, 1.55, 1.05) * body + vec3(1.0, 0.66, 0.30) * (lights * 1.15 + small * 0.6 + halo * (0.75 + fire * 0.7));
            c += vec3(0.24, 0.36, 1.0) * exp(-length(q) * 3.2) * 0.28;
            gl_FragColor = vec4(c * fade * (0.85 + uPower * 0.9), 1.0);
          }`}
      />
    </mesh>
  );
}

/** Two lines of light from the gate past the altar and up to the temple's forecourt. */
function wayGeometry() {
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  const ribbon = (at: (k: number) => [number, number, number], steps: number, from: number, to: number) => {
    const first = position.length / 3;
    for (let i = 0; i <= steps; i += 1) {
      const k = i / steps, [x, y, z] = at(k), along = from + (to - from) * k;
      position.push(x - 0.055, y, z, x + 0.055, y, z);
      uv.push(0, along, 1, along);
      if (i < steps) { const n = first + i * 2; index.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); }
    }
  };
  const altar = REALM.altar.at, gate = REALM.gate.at;
  for (const s of [-1, 1]) {
    const x = s * 1.55, floor = altar[1] + 0.05, start = gate[1] + 1.25;
    ribbon((k) => [x, start + (floor - start) * k + Math.sin(Math.PI * k) * 0.9, gate[2] - 5.4 - (gate[2] - 5.4 - altar[2] - 10.6) * k], 14, 0, 0.3);
    ribbon((k) => [x, floor + (-2.76 - floor) * k + Math.sin(Math.PI * k) * 1.5, altar[2] - 10.4 - (altar[2] - 10.4 - 23.8) * k], 18, 0.5, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}
function Way({ pulse }: { pulse: PulseRef }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const geometry = useMemo(() => wayGeometry(), []);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uWay: { value: 0 } }), []);
  useFrame(({ clock }) => {
    if (!material.current) return;
    material.current.uniforms.uTime.value = clock.elapsedTime;
    material.current.uniforms.uWay.value = pulse.current.way;
  });
  return (
    <mesh geometry={geometry}>
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={PLAIN_VERTEX}
        fragmentShader={/* glsl */ `
          uniform float uTime, uWay; varying vec2 vUv;
          void main() {
            float wave = pow(0.5 + 0.5 * sin(vUv.y * 26.0 - uTime * 1.6), 6.0);
            float front = 0.5 + uWay * 0.62;                       // runs ahead of the camera
            float lit = uWay * smoothstep(front, front - 0.16, vUv.y) * step(0.5, vUv.y) * 3.0;
            float head = exp(-pow((vUv.y - front) * 22.0, 2.0)) * uWay * step(0.5, vUv.y) * 6.0;
            gl_FragColor = vec4(vec3(1.0, 0.66, 0.30) * (0.34 + wave * 0.9 + lit + head), 1.0);
          }`}
      />
    </mesh>
  );
}

function Altar({ stone, nodes, coat, pulse, calm }: { stone: THREE.Object3D; nodes: Nodes; coat: { gold: THREE.Material; enamel: THREE.Material }; pulse: PulseRef; calm: boolean }) {
  const rings = useRef<THREE.Group>(null);
  const turned = useRef(0);
  const { gold, hoops } = useMemo(() => ({ gold: gild(nodes.AltarGold, coat), hoops: ["Ring1", "Ring2", "Ring3"].map((name) => gild(nodes[name], coat)) }), [nodes, coat]);
  useShine(stone, () => pulse.current.charge * 0.35 + pulse.current.burst * 0.7);
  useFrame((_, dt) => {
    const { charge, burst } = pulse.current;
    if (!calm) turned.current += Math.min(dt, 0.05) * (0.28 + charge * 2.6 + burst * 4);
    const t = turned.current + 0.6;
    rings.current?.children.forEach((ring, i) => {
      if (i === 0) ring.rotation.set(Math.sin(t * 0.5) * 0.35, t * 0.8, 0);
      else if (i === 1) ring.rotation.set(t * 0.9, 0.5, t * 0.35);
      else ring.rotation.set(0.7, -t * 1.2, t * 0.6);
    });
    if (rings.current) rings.current.scale.setScalar(1 + burst * 0.22);
  });
  return (
    <group position={REALM.altar.at}>
      <primitive object={stone} />
      <primitive object={gold} />
      <group position={[0, REALM.star, 0]}>
        <group ref={rings}>{hoops.map((hoop, i) => <primitive key={i} object={hoop} />)}</group>
        <Star pulse={pulse} calm={calm} />
      </group>
      <Glow at={[0, REALM.star, -0.6]} size={[30, 30]} color={DAWN} rays={1} strength={() => 0.1 + pulse.current.charge * 0.16 + pulse.current.burst * 0.34} />
      <Beacon at={[0, REALM.star - 1, -0.4]} width={3.4} height={74} color={DAWN} strength={() => pulse.current.charge * 0.2 + pulse.current.burst * 1.05} />
      {REALM.altarFlames.map((at, i) => <Flame key={i} at={at} size={0.72} state="ready" seed={20 + i} plain lamp={false} />)}
    </group>
  );
}

/** Which of its two places an island should have: 0 for the main menu, 1 for the Summoning and the lobby. */
export const sideFor = (show: Show) => (show.place === "library" || (show.place === "realm" && show.view !== "altar") ? 0 : 1);
/** The harbour's two places. The camera never loses sight of both at once, so this is a trick of the
    cinema: the second one is already there, hidden by the gate, while the first slips out of the
    picture on the left. Nobody meets two Athenas. */
const HARBOURS = [berth(REALM.harbour, [10, -15, 14]), berth(REALM.mooring, [10, -15, 14], [7, -1.5, 3])];

/** The harbour of the mortals, with Athena. Part of the sanctuary: the main menu, the Summoning and
    the lobby all show it. */
export function Harbour(props: { show: Show; calm: boolean }) {
  return <><Haven side={0} {...props} /><Haven side={1} {...props} /></>;
}
function Haven({ side, show, calm }: { side: 0 | 1; show: Show; calm: boolean }) {
  const { nodes } = useGLTF(MODEL, DRACO) as unknown as { nodes: Nodes };
  const reflections = useNightReflections();
  const dress = useStone(LIGHTS.harbour, reflections);
  const newCoat = useGilding(reflections);
  const { stone, gold, coat } = useMemo(() => { const coat = newCoat(); return { stone: dress(nodes.Harbour, 0), gold: gild(nodes.HarbourGold, coat), coat }; }, [dress, nodes, newCoat]);
  const group = useRef<THREE.Group>(null);
  const join = useRef(0);
  const stay = useRef(noStay());
  useShine(stone, () => join.current * 0.75);

  const realm = show.place === "realm" ? show : null, lit = realm?.focus === "join" || realm?.view === "harbour";
  /* eslint-disable react-hooks/immutability */
  useFrame(({ camera, clock }, raw) => {
    if (!group.current) return;
    const dt = Math.min(raw, 0.05), { damp } = THREE.MathUtils;
    join.current = damp(join.current, lit ? 1 : 0, 3.4, dt);
    coat.gold.envMapIntensity = 1.2 + join.current * 0.9;
    const goal = sideFor(show);
    comeOrGo(HARBOURS[side], stay.current, goal === side, camera, goal === side || goal === 1, dt, calm);
    putAt(group.current, HARBOURS[side], stay.current);
    group.current.visible = Boolean(stay.current.here);
    if (side && !calm) group.current.position.y += Math.sin(clock.elapsedTime * 0.16 + 2) * 0.6;
  });
  /* eslint-enable react-hooks/immutability */
  return (
    <group ref={group} position={REALM.harbour.at} rotation={[0, REALM.harbour.turn, 0]} scale={REALM.harbour.scale}>
      <primitive object={stone} />
      <primitive object={gold} />
      {REALM.harbourFlames.map((spot, i) => <Flame key={i} at={spot} size={i ? 0.52 : 1.5} state="joined" seed={30 + i} plain lamp={false} />)}
      {/* Athena welcomes the mortals. */}
      <ShadowGod god="athena" at={[0, 0.03, 11.3]} scale={0.95} calm={calm} />
      <Glow at={[0, 5, 0]} size={[24, 20]} color={BLUE} strength={() => 0.16 + join.current * 0.3} />
      <Beacon at={[0, 11.4, 0]} width={3} height={34} color={BLUE} strength={() => (0.42 + join.current * 0.8)} />
    </group>
  );
}

/** The end of the forecourt with its star, and the rock below. Part of the sanctuary: whoever
    arrives, from wherever, lands on the same floor. */
export function Forecourt() {
  const { nodes } = useGLTF(MODEL, DRACO) as unknown as { nodes: Nodes };
  const reflections = useNightReflections();
  const dress = useStone(LIGHTS.forecourt, reflections);
  const newCoat = useGilding(reflections);
  const { stone, gold } = useMemo(() => ({ stone: dress(nodes.Foot, 0), gold: gild(nodes.FootGold, newCoat()) }), [dress, nodes, newCoat]);
  return (
    <group position={REALM.foot}>
      <primitive object={stone} />
      <primitive object={gold} />
      {REALM.footFlames.map((at, i) => <Flame key={i} at={at} state="ready" seed={60 + i} plain lamp={false} />)}
    </group>
  );
}

const GOING = 7, COMING = 4; // seconds
/** Some islands do not belong to the lobby. They float away, slowly, while the camera goes there and
    a little longer, and come back with it. Only when nobody can see them any more are they no longer
    drawn: nothing may vanish in front of the players. `way`: where to, from their own place. */
export function floatAway(island: THREE.Group, way: Vec3, gone: { current: number }, show: Show, camera: THREE.Camera, dt: number, calm: boolean) {
  const lobby = show.place === "sanctuary", outside = Boolean(camera.userData.outside);
  if (lobby && camera.userData.aerial) gone.current = 0; // the camera is about to pass it
  else if (!lobby && show.place !== "realm" && show.place !== "library") gone.current = 0;
  else if (calm || (lobby && !outside && (!island.visible || gone.current === 0))) gone.current = lobby ? 1 : 0;
  else gone.current = THREE.MathUtils.clamp(gone.current + (lobby ? dt / GOING : -dt / COMING), 0, 1);
  island.position.set(...way).multiplyScalar(THREE.MathUtils.smootherstep(gone.current, 0, 1));
  island.visible = lobby ? gone.current < 1 : outside;
}
const LIBRARY_WAY: Vec3 = [70, -10, 26];

export function Realm({ show, calm, begun, share, inner }: { show: Show; calm: boolean; begun: boolean; share: number; /** The library behind the treasury's doors is there and prepared. */ inner: boolean }) {
  const { nodes } = useGLTF(MODEL, DRACO) as unknown as { nodes: Nodes };
  const reflections = useNightReflections();
  const dress = useStone(LIGHTS.realm, reflections);
  const newCoat = useGilding(reflections);
  const realm = show.place === "realm" ? show : null, view = realm?.view ?? null;
  const pulse = useRef<Pulse>({ gate: 0, vault: 0, entry: 0, charge: 0, burst: 0, way: 0 });

  const parts = useMemo(() => ({
    gate: dress(nodes.Gate, 0), vaultGate: dress(nodes.Gate, 0), altar: dress(nodes.Altar, 1), vault: dress(nodes.Vault, 2),
    coats: [newCoat(), newCoat()],
  }), [dress, nodes, newCoat]);
  const vaultGold = useMemo(() => gild(nodes.VaultGold, parts.coats[1]), [nodes, parts]);
  const vaultShut = useRef(1);
  const shell = useRef<THREE.Group>(null);
  const others = useRef<THREE.Group>(null), island = useRef<THREE.Group>(null);
  const gone = useRef(show.place === "sanctuary" ? 1 : 0);

  const altar = view === "altar";
  const was = useRef(altar);

  // Three.js materials are changed in place, outside React, on every frame.
  /* eslint-disable react-hooks/immutability */
  useFrame(({ camera }, raw) => {
    const outside = Boolean(camera.userData.outside);
    const p = pulse.current, dt = Math.min(raw, 0.05), { damp } = THREE.MathUtils;
    if (island.current) floatAway(island.current, LIBRARY_WAY, gone, show, camera, dt, calm);
    if (others.current) others.current.visible = outside;
    // A room was created: the altar lets its power go.
    if (was.current && !altar && show.place === "sanctuary") p.burst = 1;
    was.current = altar;
    if (!outside) { p.burst = 0; p.way = 0; p.gate = 1; return; }
    // The doors also stay open until the camera has come out.
    const { x, z } = camera.position, among = z < REALM.gate.at[2] + 10 && Math.abs(x) < 14;
    const inside = (altar && begun) || show.place === "sanctuary" || among, quick = calm ? 99 : 1;
    p.gate = damp(p.gate, inside || (view === "gate" && realm?.open) ? 1 : 0, 2.1 * quick, dt);
    const within = Boolean(camera.userData.library), enters = inner && (show.place === "library" || (view === "vault" && realm?.open));
    p.vault = damp(p.vault, enters || within ? 1 : realm?.focus === "entry" ? 0.14 : 0, 2.1 * quick, dt);
    // From within, the outside of the building would only stand in the way.
    if (shell.current) shell.current.visible = !camera.userData.deep;
    camera.userData.enters = enters || within || vaultShut.current < 0.99;
    // On the way out the light only comes back once the doors have closed on the room.
    vaultShut.current = damp(vaultShut.current, inner && (enters || within || (vaultShut.current < 0.5 && p.vault > 0.16)) ? 0 : 1, enters || within ? 2.4 * quick : 1.2, dt);
    p.entry = damp(p.entry, realm?.focus === "entry" || view === "vault" || show.place === "library" ? 1 : 0, 3.4, dt);
    p.charge = damp(p.charge, realm?.charging ? 1 : 0, realm?.charging ? 1.6 : 3, dt);
    p.burst = damp(p.burst, 0, 0.85, dt);
    p.way = show.place === "sanctuary" ? Math.min(1, p.way + dt / 1.5) : 0;
    parts.coats[1].gold.envMapIntensity = view === "menu" ? 1.2 + p.entry * 0.8 : damp(parts.coats[1].gold.envMapIntensity, 0.95, 3, dt);
  });
  /* eslint-enable react-hooks/immutability */

  return (
    <group>
      <group ref={others}>
      <Gate spot={REALM.gate} stone={parts.gate} nodes={nodes} coat={parts.coats[0]} open={() => pulse.current.gate} warmth={() => -0.12} sealed={false} seed={40} />
      <Altar stone={parts.altar} nodes={nodes} coat={parts.coats[0]} pulse={pulse} calm={calm} />
      <Way pulse={pulse} />
      <Clouds realm share={share} />
      <group position={[0, -13, 70]}><Motes share={share} /></group>
      <group position={[-44, 0, 50]}><Motes share={share} /></group>
      </group>
      <group ref={island}>
      <Gate spot={REALM.vault} stone={parts.vaultGate} nodes={nodes} coat={parts.coats[1]} open={() => pulse.current.vault} warmth={() => (view === "menu" ? 0.1 + pulse.current.entry * 0.5 : -0.08)} sealed seed={50} shut={() => vaultShut.current} />
      <group ref={shell} position={REALM.vault.at} rotation={[0, REALM.vault.turn, 0]} scale={REALM.vault.scale}>
        <primitive object={parts.vault} />
        <primitive object={vaultGold} />
        <mesh geometry={(nodes.VaultGlass as THREE.Mesh).geometry} material={PANES} />
        <Glow at={[0, 23, -17]} size={[34, 26]} color={VIOLET_GOLD} strength={() => 0.09 + pulse.current.entry * 0.34} />
      </group>
      </group>
    </group>
  );
}
