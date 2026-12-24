"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";

import { serverNow } from "@/lib/server-clock";
import { usePassed } from "@/lib/use-passed";

import { Flame } from "./Flames";
import { NOISE, PLAIN_VERTEX, SAFE } from "./glsl";
import { ceremonyFor, HALL, hallRanking, type Place3, type Vec3 } from "./layout";
import { calmMood } from "./mood";
import { seeded } from "./paint";
import { Awake } from "./Revel";
import { useLaurelGeometry } from "./Sanctuary";
import { isShown, PartyGlow, ShadowGod, type God } from "./ShadowGods";
import { DRACO, useNightReflections, useStone } from "./stone";
import { useGold } from "./Theatre";

const MODEL = "/olympus/hall.glb";
const LIGHTS = ["light", "first", "second", "third", "stele"].map((name) => `/olympus/hall-${name}.webp`);
const PLACES: Place3[] = ["First", "Second", "Third"];
const SETTLED = 999;

/** The ceremony right now, updated once per frame; everything below only reads it. */
type Moment = {
  /** Seconds since the last round ended; SETTLED without a ceremony. */
  age: number;
  /** The champion's light, 0–1, and its flash when the flame is lit and the crown lands. */
  glory: number;
  flash: number;
};
type MomentRef = RefObject<Moment>;

const { clamp, smoothstep } = THREE.MathUtils;
/** Heavy stone: slow to start, and it settles softly. */
const rising = (age: number, start: number, seconds: number) => {
  const k = clamp((age - start) / seconds, 0, 1);
  return 1 - Math.pow(1 - k, 2.6);
};
const pulse = (age: number, at: number, seconds: number) => (age < at ? 0 : Math.exp(-(age - at) / seconds));

/** The great light behind the champion: a dark moon in front of the sun. It is a thin silver
    edge until the champion is known; then the corona opens, golden. */
function Eclipse({ moment, calm }: { moment: MomentRef; calm: boolean }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uGlory: { value: 0 }, uFlash: { value: 0 } }), []);
  useFrame(({ clock }) => {
    const u = material.current?.uniforms;
    if (!u) return;
    if (!calm) u.uTime.value = clock.elapsedTime;
    u.uGlory.value = moment.current.glory;
    u.uFlash.value = moment.current.flash;
  });
  const { center, radius } = HALL.eclipse;
  return (
    <mesh position={center} renderOrder={-4}>
      <planeGeometry args={[radius * 12, radius * 12]} />
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        blending={THREE.CustomBlending}
        blendSrc={THREE.OneFactor}
        blendDst={THREE.OneMinusSrcAlphaFactor}
        uniforms={uniforms}
        vertexShader={PLAIN_VERTEX}
        fragmentShader={/* glsl */ `
          uniform float uTime, uGlory, uFlash; varying vec2 vUv; ${NOISE}
          void main() {
            vec2 p = (vUv - 0.5) * 12.0;
            float d = length(p), a = atan(p.y, p.x + 1e-5), w = fwidth(d) * 1.5;
            float out_ = max(d - 1.0, 0.0), disc = smoothstep(1.0 + w, 1.0 - w, d);
            vec2 c = vec2(cos(a), sin(a));
            // Streamers of the corona: seamless noise around the circle, drifting outwards.
            float fine = fbm(c * 5.0 + vec2(uTime * 0.03, -out_ * 0.5), 5), broad = vnoise(c * 1.9 + 7.0 + uTime * 0.02);
            float reach = mix(9.0, 1.9 - broad * 0.7, uGlory);
            float corona = exp(-out_ * reach) * (0.25 + 1.5 * pow(fine, 1.6));
            float edge = exp(-out_ * 26.0);
            float rays = pow(vnoise(c * 11.0 + uTime * 0.05), 3.0) * exp(-out_ * 0.75) * uGlory;
            vec3 silver = vec3(0.50, 0.66, 1.15), gold = vec3(1.25, 0.72, 0.28);
            vec3 light = mix(silver, gold, uGlory) * corona * (0.32 + 0.62 * uGlory + uFlash * 0.7);
            light += mix(silver, vec3(1.6, 1.25, 0.8), uGlory) * edge * (0.75 + 1.1 * uGlory + uFlash);
            light += gold * rays * 0.30;
            // One bead of sun on the edge of the disc.
            light += vec3(1.7, 1.4, 1.0) * exp(-sq(length(p - vec2(0.62, 0.79)) / (0.07 + 0.05 * uFlash))) * (0.35 + uGlory);
            light *= smoothstep(6.0, 3.6, d) * (1.0 - disc);
            // The dark side: deep blue, with a breath of the seas.
            vec3 dark = vec3(0.006, 0.010, 0.036) + vec3(0.010, 0.014, 0.040) * fbm(p * 2.2 + 4.0, 5) + mix(silver, gold, uGlory) * 0.09 * smoothstep(0.72, 1.0, d);
            gl_FragColor = vec4(mix(light, dark, disc), disc);
          }`}
      />
    </mesh>
  );
}

/** Light that falls on the champion from above. */
function Shaft({ moment }: { moment: MomentRef }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uGlory: { value: 0 }, uFlash: { value: 0 } }), []);
  useFrame(({ clock }) => {
    const u = material.current?.uniforms;
    if (!u) return;
    u.uTime.value = clock.elapsedTime;
    u.uGlory.value = moment.current.glory;
    u.uFlash.value = moment.current.flash;
  });
  return (
    <mesh position={[0, HALL.top + 9, -2.6]} renderOrder={5}>
      <planeGeometry args={[11, 18.4]} />
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={PLAIN_VERTEX}
        fragmentShader={/* glsl */ `
          uniform float uTime, uGlory, uFlash; varying vec2 vUv; ${NOISE}
          void main() {
            float x = (vUv.x - 0.5) * 2.0 / (0.62 - 0.22 * vUv.y);
            float shafts = 0.45 + 0.8 * vnoise(vec2(x * 5.0, uTime * 0.16)) * vnoise(vec2(x * 2.4 + 9.0, uTime * 0.1)) * 2.0;
            float g = sq(sat(1.0 - x * x)) * shafts * smoothstep(1.0, 0.55, vUv.y) * smoothstep(0.0, 0.05, vUv.y);
            gl_FragColor = vec4(vec3(1.0, 0.72, 0.36) * g * (uGlory * 0.16 + uFlash * 0.30), 1.0);
          }`}
      />
    </mesh>
  );
}

const LEAVES = 150;
/** Golden laurel leaves that fall through the hall all the time. */
function Leaves() {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 } }), []);
  const geometry = useMemo(() => {
    const rand = seeded(61), at: number[] = [], look: number[] = [];
    for (let i = 0; i < LEAVES; i += 1) {
      const near = i % 6 === 0;
      at.push((rand() - 0.5) * (near ? 30 : 44), rand(), near ? 4 + rand() * 8 : -2 - rand() * 16);
      look.push(rand(), rand(), rand() * 6.283, rand());
    }
    const g = new THREE.InstancedBufferGeometry();
    // One leaf: a slender kite, folded along its middle.
    g.setAttribute("position", new THREE.Float32BufferAttribute([0, -0.5, 0, 0.15, 0, 0.05, 0, 0, 0, 0, 0.5, 0, -0.15, 0, 0.05], 3));
    g.setIndex([0, 1, 2, 2, 1, 3, 0, 2, 4, 4, 2, 3]);
    g.setAttribute("at", new THREE.InstancedBufferAttribute(new Float32Array(at), 3));
    g.setAttribute("look", new THREE.InstancedBufferAttribute(new Float32Array(look), 4));
    g.instanceCount = LEAVES;
    return g;
  }, []);
  useFrame(({ clock }) => {
    if (material.current) material.current.uniforms.uTime.value = clock.elapsedTime;
  });
  return (
    <mesh geometry={geometry} frustumCulled={false} renderOrder={6}>
      <shaderMaterial
        ref={material}
        side={THREE.DoubleSide}
        transparent
        uniforms={uniforms}
        vertexShader={/* glsl */ `
          attribute vec3 at; attribute vec4 look; uniform float uTime; varying vec3 vColor; varying float vShow; ${SAFE}
          mat2 turn(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }
          void main() {
            float speed = 0.045 + look.x * 0.035, fall = fract(at.y + uTime * speed);
            vec3 p = position * (0.42 + look.y * 0.30), n = normalize(vec3(position.x * 3.0, 0.0, 1.0));
            float a = uTime * (0.7 + look.x) + look.z, b = uTime * (0.5 + look.w) + look.z * 2.0;
            p.xy = turn(b) * p.xy; n.xy = turn(b) * n.xy;
            p.yz = turn(a) * p.yz; n.yz = turn(a) * n.yz;
            p += vec3(at.x + sin(uTime * 0.7 + look.z) * 1.1, 24.0 - fall * 25.0, at.z + cos(uTime * 0.5 + look.z) * 0.6);
            float glint = pow(abs(dot(normalize(n), normalize(vec3(-0.4, 0.5, 0.8)))), 5.0);
            vColor = mix(vec3(0.42, 0.22, 0.05), vec3(1.7, 1.05, 0.38), glint);
            vShow = smoothstep(0.0, 0.05, fall) * smoothstep(1.0, 0.9, fall);
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }`}
        fragmentShader="varying vec3 vColor; varying float vShow; void main() { if (vShow < 0.01) discard; gl_FragColor = vec4(vColor, vShow); }"
      />
    </mesh>
  );
}

/** The golden laurel crown: comes down turning, and stays around the champion's flame. */
function Crown({ moment, landing, gold }: { moment: MomentRef; landing: number; gold: THREE.Material }) {
  const mesh = useRef<THREE.Mesh>(null);
  const laurel = useLaurelGeometry();
  useFrame(({ clock }) => {
    if (!mesh.current) return;
    const { age } = moment.current, k = rising(age, landing - 2.3, 2.3), t = age === SETTLED ? 0 : clock.elapsedTime;
    const [x, y, z] = HALL.crown;
    mesh.current.visible = age > landing - 2.3;
    mesh.current.position.set(x, y + (1 - k) * 13 + Math.sin(t * 0.8) * 0.06, z);
    mesh.current.rotation.set(0, (1 - k) * Math.PI * 3 + Math.sin(t * 0.45) * 0.16, 0);
    mesh.current.scale.setScalar(1.95 + 0.16 * pulse(age, landing, 0.5));
  });
  return <mesh ref={mesh} geometry={laurel} material={gold} frustumCulled={false} />;
}

/** A place on top of the colonnade, by its angle from the middle: left is negative. */
const above = (degrees: number): Vec3 => {
  const a = THREE.MathUtils.degToRad(degrees);
  return [Math.sin(a) * 24, 17.8, 2 - Math.cos(a) * 24];
};
/** All five gods dance on the colonnade, beside the champion's name and never over it. */
const GUESTS: { god: God; at: Vec3; scale: number }[] = [
  { god: "dionysus", at: above(-54), scale: 0.95 },
  { god: "zeus", at: above(-38), scale: 1.05 },
  { god: "poseidon", at: above(33), scale: 1.0 },
  { god: "athena", at: above(41), scale: 0.92 },
  { god: "hermes", at: above(55), scale: 0.85 },
];

/** The Hall of Champions. `since`: when the last round ended (database clock), or null while
    nobody is here. `encores`: votes for another game; the champion's flame leaps with each. */
export function Hall({ since, players, encores, calm }: { since: number | null; players: number; encores: number; calm: boolean }) {
  const { nodes } = useGLTF(MODEL, DRACO) as unknown as { nodes: Record<string, THREE.Mesh> };
  const reflections = useNightReflections();
  const dress = useStone(LIGHTS, reflections);
  const plan = ceremonyFor(players);
  const passed = usePassed(calm ? null : since, plan.marks);
  const done = calm ? plan.marks.length : passed;

  const moment = useRef<Moment>({ age: SETTLED, glory: 0, flash: 0 });
  const mood = useRef(calmMood());
  const gold = useGold(reflections, mood);

  const { hall, blocks, steles } = useMemo(() => {
    const still = (o: THREE.Object3D) => { o.traverse((part) => { part.frustumCulled = false; }); return o; };
    return {
      hall: dress(nodes.Hall, 0),
      blocks: PLACES.map((name, i) => still(dress(nodes[name], i + 1, true))),
      steles: [0, 1].map(() => still(dress(nodes.Stele, 4, true))),
    };
  }, [dress, nodes]);
  const stones = useMemo(() => {
    const list = new Map<THREE.MeshStandardMaterial, number>();
    for (const o of [hall, ...blocks, ...steles]) o.traverse((part) => {
      const m = (part as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m) list.set(m, m.lightMapIntensity);
    });
    return list;
  }, [hall, blocks, steles]);

  const root = useRef<THREE.Group>(null);
  const podium = useRef<(THREE.Group | null)[]>([]);
  const tablets = useRef<THREE.Group>(null);
  const halo = useRef<THREE.Mesh>(null);
  const orbit = useRef<THREE.Mesh>(null);
  const turning = useRef(0);
  const sink = (HALL.stele.bottom - HALL.stele.top - hallRanking(players).height) / 50;

  useFrame((_, rawDt) => {
    if (!isShown(root.current)) return;
    const dt = Math.min(rawDt, 0.05), m = moment.current;
    m.age = calm || since === null ? SETTLED : (serverNow() - since) / 1000;
    const hasChampion = players > 0;
    m.glory = hasChampion ? smoothstep(m.age, plan.first.told - 0.1, plan.first.told + 1.1) : 0;
    m.flash = hasChampion ? pulse(m.age, plan.first.told, 0.7) * 0.8 + pulse(m.age, plan.crown, 0.8) * 0.3 : 0;
    mood.current.fervor = m.glory * 0.55 + m.flash * 1.2;
    // The marble waits in the blue of the night; the champion's light wakes it.
    // While the drums roll for a name, the night deepens and the silver edge trembles.
    const hush = Math.max(...[plan.third, plan.second, plan.first].map(({ roll, told }, i) =>
      (players > 2 - i ? smoothstep(m.age, roll - 0.5, roll + 0.9) * (1 - smoothstep(m.age, told, told + 0.35)) * (i === 2 ? 1 : 0.6) : 0)));
    if (hush > 0 && m.glory === 0) m.flash = hush * (0.25 + 0.2 * Math.sin(m.age * 9));
    const wake = 0.46 + 0.42 * m.glory + (m.glory > 0 ? 0.2 * Math.min(1, m.flash) : 0) - 0.2 * hush;
    stones.forEach((full, stone) => { stone.lightMapIntensity = full * wake; });

    PLACES.forEach((name, i) => {
      const block = podium.current[i];
      if (!block) return;
      const start = [plan.first, plan.second, plan.third][i].roll, up = rising(m.age, start, i === 0 ? 1.8 : 1.3);
      block.position.y = -(1 - up) * HALL.podium[name].rise;
    });
    if (tablets.current) tablets.current.position.y = -sink - (1 - rising(m.age, plan.tablets, 1.1)) * 12.5;
    if (!calm) turning.current += dt * (0.05 + m.flash * 0.9);
    if (halo.current) halo.current.rotation.z = -turning.current;
    if (orbit.current) orbit.current.rotation.set(0.35 + Math.sin(turning.current * 1.7) * 0.25, 0.9 + turning.current * 3.2, 0);
  }, -1);

  const lit = [done >= 6, done >= 4, done >= 2];
  return (
    <group ref={root}>
      <primitive object={hall} />
      <mesh geometry={nodes.HallGold.geometry} material={gold} />
      <Eclipse moment={moment} calm={calm} />
      <mesh ref={halo} geometry={nodes.Halo.geometry} material={gold} position={HALL.halo} />
      <mesh ref={orbit} geometry={nodes.Orbit.geometry} material={gold} position={HALL.halo} />

      {PLACES.map((name, i) => {
        const here = players > i, first = i === 0, [x, y, z] = HALL.podium[name].flame;
        return (
          <group key={name} ref={(group) => { podium.current[i] = group; }} visible={here}>
            <primitive object={blocks[i]} />
            <mesh geometry={nodes[`${name}Gold`].geometry} material={gold} frustumCulled={false} />
            <group position={[x, y, z]} scale={first ? 1.5 : 1.05}>
              {/* Gold for the champion, silver-blue for the second, a small ember for the third. */}
              <Flame at={[0, 0, 0]} seed={i + 31} state={!here || !lit[i] ? "empty" : i === 1 ? "joined" : "ready"} plain pulse={first ? encores + Number(done >= 8) : 0} />
            </group>
          </group>
        );
      })}
      <group ref={tablets} visible={players > 0}>
        {steles.map((stele, i) => (
          <group key={i} position={[i * ((HALL.stele.right - HALL.stele.left) / 50), 0, 0]}>
            <primitive object={stele} />
            <mesh geometry={nodes.SteleGold.geometry} material={gold} frustumCulled={false} />
          </group>
        ))}
      </group>
      <group visible={players > 0}><Crown moment={moment} landing={plan.crown} gold={gold} /></group>

      {HALL.braziers.map((at, i) => <Flame key={i} at={at} seed={i + 41} state="ready" plain />)}
      {GUESTS.map((guest) => <ShadowGod key={guest.god} {...guest} calm={calm} />)}
      <PartyGlow at={[-17.2, 19.4, -15.5]} size={15} strength={0.34} />
      <PartyGlow at={[17, 19.4, -15.8]} size={16} strength={0.34} />

      <Shaft moment={moment} />
      {!calm && <Awake when={() => players > 0}><Leaves /></Awake>}
    </group>
  );
}
