"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";

import { serverNow } from "@/lib/server-clock";

import { DRACO, LIGHTS, MODELS } from "./assets";
import { Flame } from "./Flames";
import { NOISE, PLAIN_VERTEX } from "./glsl";
import { ANSWER_PANELS, THEATRE, type Vec3 } from "./layout";
import { calmMood, type MoodRef, type Scene } from "./mood";
import { seeded } from "./paint";
import { Revel, Verdict } from "./Revel";
import { isShown, ShadowGod, useComingShadow, type God, type Presence } from "./ShadowGods";
import { useNightReflections, useStone } from "./stone";
import { Tablet } from "./Tablet";

const MODEL = MODELS.theatre;

/** What the great frame shows while no video covers it: the wine-dark sky, or, when a round
    is sound only, golden rings that answer an unheard beat. */
function Picture({ listening, mood }: { listening: boolean; mood: MoodRef }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uListen: { value: 0 }, uFete: { value: 0 } }), []);
  useFrame(({ clock }, dt) => {
    const u = material.current?.uniforms;
    if (!u) return;
    u.uTime.value = clock.elapsedTime;
    u.uFete.value = Math.max(mood.current.fete, mood.current.fervor * 0.4);
    u.uListen.value = THREE.MathUtils.damp(u.uListen.value, listening ? 1 : 0, 3, Math.min(dt, 0.1));
  });
  const { center, width, height } = THEATRE.picture;
  return (
    <mesh position={center}>
      <planeGeometry args={[width, height]} />
      <shaderMaterial
        ref={material}
        uniforms={uniforms}
        vertexShader={PLAIN_VERTEX}
        fragmentShader={/* glsl */ `
          uniform float uTime, uListen, uFete; varying vec2 vUv;
          ${NOISE}
          float line(float d, float at, float w) { return exp(-sq((d - at) / w)); }
          void main() {
            vec2 p = (vUv - 0.5) * vec2(${(width / height).toFixed(3)}, 1.0) * 2.0;
            float d = length(p), a = atan(p.y, p.x + 1e-5), t = uTime * 0.05;
            vec2 q = p * 1.1 + vec2(fbm(p * 1.4 + t, 4), fbm(p * 1.4 + 8.0 - t, 4)) * 0.9;
            float cloud = fbm(q * 1.7 + 3.0, 5);
            vec3 c = mix(vec3(0.006, 0.007, 0.030), vec3(0.050, 0.018, 0.115), smoothstep(0.35, 0.8, cloud));
            c += vec3(0.13, 0.06, 0.24) * pow(smoothstep(0.48, 0.9, cloud), 2.0);
            vec2 cell = floor(p * 26.0), f = fract(p * 26.0) - 0.5;
            float star = step(0.955, hash(cell)) * exp(-dot(f, f) * 60.0);
            c += vec3(0.8, 0.82, 1.0) * star * (0.45 + 0.55 * sin(uTime * (0.6 + hash(cell + 4.0)) + hash(cell + 9.0) * 6.28));
            // Sound only: rings like a plucked string, brightest where the beat travels.
            float rings = 0.0;
            for (int i = 0; i < 5; i++) {
              float r = 0.42 + float(i) * 0.24;
              float beat = pow(0.5 + 0.5 * sin(uTime * 2.6 - float(i) * 0.9), 4.0);
              float wave = sin(a * (6.0 + float(i) * 2.0) + uTime * (0.7 - float(i) * 0.25)) * 0.018 * beat;
              rings += line(d + wave, r, 0.008) * (0.34 + 0.8 * beat) + line(d, r, 0.06) * beat * 0.10;
            }
            c += vec3(1.0, 0.62, 0.24) * rings * uListen * smoothstep(1.9, 1.0, d);
            float swirl = fbm(vec2(cos(a), sin(a)) * 1.4 + vec2(d * 1.6 - uTime * 0.35, d * 1.2 - uTime * 0.5), 4);
            c += mix(vec3(0.42, 0.12, 0.95), vec3(1.0, 0.55, 0.18), smoothstep(0.45, 0.7, swirl)) * pow(swirl, 3.0) * uFete * 1.6;
            float rim = max(abs(vUv.x - 0.5), abs(vUv.y - 0.5) * 1.0) * 2.0;
            c *= 1.0 - 0.55 * smoothstep(0.6, 1.0, rim);
            gl_FragColor = vec4(c, 1.0);
          }`}
      />
    </mesh>
  );
}

/** Fine golden constellations on the dark panels while these have nothing to say: on the way in and
    while the gods celebrate. They are gone before a question needs the space. */
const FIGURES: { panel: { x: number; y: number; width: number; height: number }; stars: [number, number, number][]; lines: [number, number][] }[] = [
  // Lyra, Corona Borealis, Delphinus and Aquila, one on each answer.
  { panel: ANSWER_PANELS[0], stars: [[0.36, 0.24, 1], [0.44, 0.36, 0.5], [0.42, 0.66, 0.5], [0.58, 0.50, 0.5], [0.57, 0.80, 0.6], [0.72, 0.30, 0.3], [0.24, 0.70, 0.3]], lines: [[0, 1], [1, 2], [2, 4], [4, 3], [3, 1]] },
  { panel: ANSWER_PANELS[1], stars: [[0.30, 0.26, 0.5], [0.35, 0.56, 0.5], [0.42, 0.75, 1], [0.50, 0.80, 0.5], [0.58, 0.74, 0.5], [0.65, 0.55, 0.5], [0.69, 0.28, 0.5]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]] },
  { panel: ANSWER_PANELS[2], stars: [[0.38, 0.34, 0.7], [0.46, 0.22, 0.5], [0.52, 0.44, 0.6], [0.44, 0.58, 0.5], [0.62, 0.80, 0.8], [0.27, 0.66, 0.3], [0.74, 0.34, 0.3]], lines: [[0, 1], [1, 2], [2, 3], [3, 0], [2, 4]] },
  { panel: ANSWER_PANELS[3], stars: [[0.50, 0.44, 1], [0.46, 0.28, 0.5], [0.55, 0.60, 0.5], [0.34, 0.62, 0.6], [0.67, 0.24, 0.6], [0.60, 0.82, 0.5], [0.24, 0.30, 0.3]], lines: [[1, 0], [0, 2], [3, 0], [0, 4], [2, 5]] },
];
function Constellations({ shown, calm }: { shown: boolean; calm: boolean }) {
  const mesh = useRef<THREE.Mesh>(null);
  const live = useMemo(() => ({ uTime: { value: 0 }, uShown: { value: 0 } }), []);
  const material = useRef<THREE.ShaderMaterial>(null);
  const geometry = useMemo(() => {
    const at: number[] = [], look: number[] = []; // look: place across and along, brightness, 1 for a star
    const quad = (corners: [number, number][], light: number, star: number) => {
      const c = corners.map(([x, y]) => [(x - 800) / THEATRE.unit, THEATRE.middle + (450 - y) / THEATRE.unit]), uv = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (const i of [0, 1, 2, 0, 2, 3]) { at.push(c[i][0], c[i][1], 0.012); look.push(uv[i][0], uv[i][1], light, star); }
    };
    for (const { panel, stars, lines } of FIGURES) {
      const place = ([u, v]: readonly number[]): [number, number] => [panel.x + u * panel.width, panel.y + v * panel.height];
      for (const [a, b] of lines) {
        const [ax, ay] = place(stars[a]), [bx, by] = place(stars[b]), long = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / long, dy = (by - ay) / long, w = 0.8;
        const from = [ax + dx * 9, ay + dy * 9], to = [bx - dx * 9, by - dy * 9];
        quad([[from[0] + dy * w, from[1] - dx * w], [from[0] - dy * w, from[1] + dx * w], [to[0] - dy * w, to[1] + dx * w], [to[0] + dy * w, to[1] - dx * w]], 0.34, 0);
      }
      for (const star of stars) { const [x, y] = place(star), r = 6 + star[2] * 9; quad([[x - r, y + r], [x + r, y + r], [x + r, y - r], [x - r, y - r]], 0.5 + star[2] * 0.6, 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute("look", new THREE.Float32BufferAttribute(look, 4));
    return g;
  }, []);
  useFrame(({ clock }, dt) => {
    const u = material.current?.uniforms;
    if (!u || !mesh.current) return;
    u.uTime.value = calm ? 0 : clock.elapsedTime;
    u.uShown.value = THREE.MathUtils.damp(u.uShown.value, shown ? 1 : 0, shown ? 1.6 : 6, Math.min(dt, 0.1));
    mesh.current.visible = u.uShown.value > 0.004 || shown;
  });
  return (
    <mesh ref={mesh} geometry={geometry} renderOrder={2}>
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={live}
        vertexShader="attribute vec4 look; varying vec4 vLook; varying vec3 vAt; void main() { vLook = look; vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }"
        fragmentShader={/* glsl */ `
          uniform float uTime, uShown; varying vec4 vLook; varying vec3 vAt;
          void main() {
            vec2 p = abs(vLook.xy);
            float ray = max(0.0, 1.0 - p.x) * exp(-p.y * p.y * 90.0) + max(0.0, 1.0 - p.y) * exp(-p.x * p.x * 90.0);
            float star = exp(-dot(p, p) * 26.0) * 1.6 + ray * 0.55;
            float light = mix(1.0, star * (0.85 + 0.15 * sin(uTime * 1.3 + vAt.x * 7.0)), vLook.w) * vLook.z;
            gl_FragColor = vec4(vec3(1.0, 0.66, 0.26) * light * uShown, 1.0);
          }`}
      />
    </mesh>
  );
}

/** The audience: hundreds of small lights resting on the marble seats. They dance when the
    gods celebrate. */
function Audience({ mood }: { mood: MoodRef }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const dpr = useThree((s) => s.viewport.dpr);
  const height = useThree((s) => s.size.height);
  const geometry = useMemo(() => {
    const rand = seeded(31);
    const { center, radius, rows, deep, rise } = THEATRE.seats;
    const at: number[] = [], look: number[] = [];
    for (let i = 0; i < 900; i += 1) {
      const row = Math.floor(Math.sqrt(rand()) * rows), a = (rand() - 0.5) * 3.3;
      if ([0, 33, 66].some((stair) => Math.abs(Math.abs(a) - (stair * Math.PI) / 180) < 0.05)) continue;
      const r = radius + deep * row + 0.75;
      at.push(center[0] + Math.sin(a) * r, rise * (row + 1) + 0.28 + rand() * 0.2, center[1] + Math.cos(a) * r);
      look.push(rand(), rand());
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute("look", new THREE.Float32BufferAttribute(look, 2));
    return g;
  }, []);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uScale: { value: 1 }, uFete: { value: 0 } }), []);
  useFrame(({ clock }) => {
    if (!material.current) return;
    material.current.uniforms.uFete.value = mood.current.fete;
    material.current.uniforms.uTime.value = clock.elapsedTime;
    material.current.uniforms.uScale.value = (dpr * height) / 900;
  });
  return (
    <points geometry={geometry} renderOrder={4}>
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={/* glsl */ `
          attribute vec2 look; uniform float uTime, uScale, uFete; varying vec3 vColor;
          void main() {
            float hop = abs(sin(uTime * (2.6 + look.x * 1.4) + look.y * 40.0)) * uFete * 0.9;
            vec4 c = modelViewMatrix * vec4(position + vec3(0.0, sin(uTime * (0.8 + look.x) + look.y * 40.0) * 0.06 + hop, 0.0), 1.0);
            float glint = 0.65 + 0.35 * sin(uTime * (1.2 + look.y) + look.x * 50.0);
            vColor = mix(vec3(1.5, 0.78, 0.26), vec3(0.85, 0.42, 1.6), step(0.72 - uFete * 0.25, look.x)) * glint * (1.0 + uFete * 0.9);
            gl_PointSize = clamp((330.0 + look.y * 260.0) / -c.z, 2.0, 16.0) * uScale;
            gl_Position = projectionMatrix * c;
          }`}
        fragmentShader="varying vec3 vColor; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vColor * (pow(max(0.0, 1.0 - d), 3.0) * 1.3 + pow(max(0.0, 1.0 - d), 1.2) * 0.22), 1.0); }"
      />
    </points>
  );
}

/** Grapes of different ripeness, darker below, with the pale bloom of their skin at the edges. */
function ripen(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vTone;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvTone = vec2(uv.x, 1.0 - uv.y);");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec2 vTone;")
    .replace("#include <color_fragment>", "#include <color_fragment>\nvec3 ripe = mix(vec3(0.62, 0.42, 0.72), vec3(1.15, 1.0, 1.1), vTone.x) * mix(0.45, 1.1, vTone.y);\ndiffuseColor.rgb *= ripe;")
    .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= ripe;\ntotalEmissiveRadiance += vec3(0.16, 0.12, 0.34) * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5);");
}

/** Gilding that can glow from within: a slow wave of light climbs it as the mood rises. `vine`:
    the older, softer gold of leaves, which differ from each other and are darker in their folds. */
export function useGold(reflections: THREE.Texture, mood: MoodRef, vine = false) {
  const [uniforms] = useState(() => ({ uTime: { value: 0 }, uGlow: { value: 0 }, uBurst: { value: 99 } }));
  const live = useRef(uniforms);
  const material = useMemo(() => {
    const material = new THREE.MeshStandardMaterial({ color: vine ? "#d9b469" : "#f3cd7c", metalness: 1, roughness: vine ? 0.46 : 0.36, envMap: reflections, envMapIntensity: vine ? 1.05 : 1.15, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vPlace;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlace = (modelMatrix * vec4(position, 1.0)).xyz;");
      if (vine) {
        shader.vertexShader = shader.vertexShader.replace("varying vec3 vPlace;", "varying vec3 vPlace; varying vec2 vTone;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvTone = vec2(uv.x, 1.0 - uv.y);");
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\nvarying vec2 vTone;")
          .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(0.50, 0.40, 0.29), vec3(1.08), smoothstep(0.05, 0.95, vTone.y)) * mix(vec3(0.74, 0.84, 0.62), vec3(1.08, 0.98, 0.86), vTone.x);");
      }
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vPlace; uniform float uTime, uGlow, uBurst;")
        .replace("#include <emissivemap_fragment>", /* glsl */ `#include <emissivemap_fragment>
          float climb = 0.5 + 0.5 * sin(vPlace.y * 0.9 + vPlace.x * 0.25 - uTime * 1.9);
          float reach = length(vPlace.xy - vec2(0.0, 11.28)) - uBurst * 14.0;
          float flash = exp(-reach * reach * 0.08) * step(uBurst, 6.0);
          totalEmissiveRadiance += vec3(1.0, 0.52, 0.15) * (uGlow * (0.16 + 0.5 * climb * climb * climb) + flash * 1.6);`);
    };
    if (vine) material.customProgramCacheKey = () => "olympus-vine";
    return material;
  }, [reflections, uniforms, vine]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ clock }) => {
    const u = live.current;
    u.uTime.value = clock.elapsedTime;
    u.uGlow.value = Math.max(mood.current.fete, mood.current.fervor * 0.25);
    u.uBurst.value = mood.current.burst;
  });
  return material;
}

type Dancer = { god: God; at: Vec3; scale: number };
/** Dionysus welcomes everyone on his roof while the camera walks in, then goes, so nothing
    dances above the video during the game. When the gods have spoken he is back for a moment,
    with Zeus and Poseidon. */
const HOST: Dancer[] = [{ god: "dionysus", at: THEATRE.roof, scale: 1.3 }];
const CROWD: Dancer[] = [
  { god: "athena", at: [-23.7, 3.8, 26], scale: 0.9 },
  { god: "hermes", at: [23.7, 3.8, 26], scale: 0.9 },
];
const GUESTS: Dancer[] = [
  { god: "zeus", at: [-4.7, THEATRE.roof[1], -1.6], scale: 1.12 },
  { god: "poseidon", at: [4.7, THEATRE.roof[1], -1.6], scale: 1.12 },
];
/** Dancers who appear out of embers when they are wanted and scatter into them when they are not. */
function Dancers({ gods, wanted, calm }: { gods: Dancer[]; wanted: boolean; calm: boolean }) {
  const group = useRef<THREE.Group>(null);
  const frames = useRef(0);
  const way = useRef(wanted ? 1 : 0);
  const { presence, material } = useComingShadow();
  const shown = useRef<Presence>(presence);
  useFrame((_, dt) => {
    const g = group.current;
    if (!g || !isShown(g.parent)) return;
    frames.current += 1;
    way.current = calm ? Number(wanted) : THREE.MathUtils.clamp(way.current + (wanted ? 1 : -1) * Math.min(dt, 0.05) * 1.2, 0, 1);
    const here = way.current;
    shown.current.value = here;
    g.visible = here > 0 || frames.current < 4;
  });
  return <group ref={group}>{gods.map((g) => <ShadowGod key={g.god} {...g} calm={calm} material={material} />)}</group>;
}

/** The Temple of Dionysus. `welcome`: the opening is on. `revelSince`: when the gods'
    celebration began (database clock); `party`: its first seconds, with the whole temple in view. */
export function Theatre({ listening, stage: scene, welcome, revelSince, party, calm, tablet }: { listening: boolean; stage: Scene; welcome: boolean; revelSince: number | null; party: boolean; calm: boolean; tablet: RefObject<HTMLElement | null> }) {
  const { nodes } = useGLTF(MODEL, DRACO) as unknown as { nodes: Record<string, THREE.Mesh> };
  const reflections = useNightReflections();
  const dress = useStone(LIGHTS.theatre, reflections);
  const { stage, cavea } = useMemo(() => ({ stage: dress(nodes.Stage, 0), cavea: dress(nodes.Cavea, 1) }), [dress, nodes]);
  const mood = useRef(calmMood());
  const gold = useGold(reflections, mood), vine = useGold(reflections, mood, true);
  const grapes = useRef<THREE.MeshStandardMaterial>(null);
  const toast = useRef({ votes: scene.votes, light: 0 }); // the grapes flash with every vote

  useFrame((_, rawDt) => {
    const m = mood.current, dt = Math.min(rawDt, 0.05), { damp } = THREE.MathUtils;
    const revel = revelSince !== null;
    m.verdict = damp(m.verdict, scene.verdict !== null && !revel ? 1 : 0, scene.verdict !== null ? 5 : 8, dt);
    m.fervor = damp(m.fervor, scene.verdict !== null && !revel ? scene.fervor : 0, 3, dt);
    m.burst = revel && !calm ? (serverNow() - revelSince) / 1000 : 99;
    m.fete = damp(m.fete, revel ? 1 : 0, revel ? 3.2 : 4.5, dt);
    if (m.fete < 0.002) m.fete = 0;
    const t = toast.current;
    if (scene.votes > t.votes) t.light = 1;
    t.votes = scene.votes;
    t.light = damp(t.light, 0, 2, dt);
    if (grapes.current) grapes.current.emissiveIntensity = 0.55 + m.fervor * 1.3 + m.fete * 2.6 + t.light * 2.4;
  }, -1); // before everything that reads the mood; needs no takeover of drawing below 0

  return (
    <>
      <primitive object={stage} />
      <primitive object={cavea} />
      <mesh geometry={nodes.TheatreGold.geometry} material={gold} />
      <mesh geometry={nodes.Vines.geometry} material={vine} />
      <mesh geometry={nodes.Grapes.geometry}>
        <meshStandardMaterial ref={grapes} color="#6a2fa8" emissive="#3a1270" emissiveIntensity={0.55} roughness={0.3} envMap={reflections} envMapIntensity={1.1} onBeforeCompile={ripen} />
      </mesh>
      <Picture listening={listening} mood={mood} />
      <Audience mood={mood} />
      <Constellations shown={welcome || revelSince !== null} calm={calm} />
      <Verdict panel={scene.verdict} mood={mood} />
      <Tablet shown={scene.standings} calm={calm} page={tablet} gold={gold} reflections={reflections} />
      <Revel mood={mood} calm={calm} />
      {THEATRE.corners.map((at, i) => <Flame key={i} at={at} seed={i + 11} state="ready" plain pulse={scene.cheers + scene.votes} mood={mood} />)}
      {THEATRE.braziers.map((at, i) => <Flame key={i} at={at} seed={i + 21} state="ready" plain mood={mood} />)}
      <Dancers gods={HOST} wanted={welcome || party} calm={calm} />
      <Dancers gods={GUESTS} wanted={party} calm={calm} />
      <Dancers gods={CROWD} wanted={welcome} calm={calm} />
    </>
  );
}
