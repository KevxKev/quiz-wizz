"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";

import { NOISE, PLAIN_VERTEX, SAFE } from "./glsl";
import { ANSWER_PANELS, THEATRE, type Vec3 } from "./layout";
import type { MoodRef } from "./mood";
import { seeded } from "./paint";
import { isShown } from "./ShadowGods";

/** Hides its children while they have nothing to show, but draws them for the first frames, so
    their shaders are ready and the great moment does not stutter. */
export function Awake({ when, children }: { when: () => boolean; children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  const frames = useRef(0);
  useFrame(() => {
    if (!group.current || !isShown(group.current.parent)) return;
    frames.current += 1;
    group.current.visible = frames.current < 4 || when();
  });
  return <group ref={group}>{children}</group>;
}

const PANEL = { width: ANSWER_PANELS[0].width / THEATRE.unit, height: ANSWER_PANELS[0].height / THEATRE.unit };

/** The right answer: golden light around its panel, on the marble, and rising from it. */
export function Verdict({ panel, mood }: { panel: number | null; mood: MoodRef }) {
  const group = useRef<THREE.Group>(null);
  const light = useRef<THREE.PointLight>(null);
  const dpr = useThree((s) => s.viewport.dpr);
  const screen = useThree((s) => s.size.height);
  const shared = useMemo<[THREE.ShaderMaterialParameters]>(() => [{ uniforms: { uTime: { value: 0 }, uAmount: { value: 0 }, uScale: { value: 1 } } }], []);
  const glow = useRef<THREE.ShaderMaterial>(null);
  const sparks = useMemo(() => {
    const rand = seeded(9);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(Array.from({ length: 90 * 3 }, () => rand()), 3));
    return g;
  }, []);
  useFrame(({ clock }) => {
    const u = glow.current?.uniforms;
    if (!u || !group.current) return;
    u.uTime.value = clock.elapsedTime;
    u.uAmount.value = mood.current.verdict;
    u.uScale.value = (dpr * screen) / 900;
    if (light.current) light.current.intensity = mood.current.verdict * 90;
    if (panel === null) return; // fades where it was
    const p = ANSWER_PANELS[panel];
    group.current.position.set((p.x + p.width / 2 - 800) / THEATRE.unit, THEATRE.middle + (450 - p.y - p.height / 2) / THEATRE.unit, 0.12);
  });
  return (
    <group ref={group} position={[0, 4, 0.12]}>
      <pointLight ref={light} position={[0, 0.6, 2.2]} intensity={0} distance={12} decay={2} color="#ffb55a" />
      <Awake when={() => mood.current.verdict > 0.005}>
        <mesh renderOrder={5}>
          <planeGeometry args={[PANEL.width + 7, PANEL.height + 7]} />
          <shaderMaterial
            ref={glow}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            args={shared}
            vertexShader={PLAIN_VERTEX}
            fragmentShader={/* glsl */ `
              uniform float uTime, uAmount; varying vec2 vUv; ${NOISE}
              void main() {
                vec2 size = vec2(${PANEL.width.toFixed(2)}, ${PANEL.height.toFixed(2)}), p = (vUv - 0.5) * (size + 7.0);
                vec2 q = abs(p) - size * 0.5;
                float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
                float shimmer = 0.8 + 0.4 * vnoise(vec2(p.x * 0.7 - uTime * 0.7, p.y * 0.5 + uTime * 0.3));
                float edge = smoothstep(3.4, 1.4, max(d, 0.0));
                float line = exp(-sq((d - 0.07) / 0.05)) * 2.2;
                float glow = (exp(-max(d, 0.0) * 1.5) * 0.55 + exp(-max(d, 0.0) * 6.0) * 0.6) * step(0.0, d);
                gl_FragColor = vec4(vec3(1.0, 0.64, 0.24) * (glow * shimmer + line) * edge * uAmount, 1.0);
              }`}
          />
        </mesh>
        <points geometry={sparks} renderOrder={6} frustumCulled={false}>
          <shaderMaterial
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            args={shared}
            vertexShader={/* glsl */ `
              uniform float uTime, uAmount, uScale; varying vec3 vColor;
              void main() {
                float life = fract(uTime * (0.10 + position.y * 0.16) + position.z);
                vec3 p = vec3((position.x - 0.5) * ${PANEL.width.toFixed(2)} + sin(uTime + position.z * 40.0) * 0.2, ${(PANEL.height / 2).toFixed(2)} + life * (1.2 + position.y * 2.4), 0.3);
                vec4 c = modelViewMatrix * vec4(p, 1.0);
                vColor = vec3(1.7, 1.0, 0.42) * sin(life * 3.1416) * uAmount;
                gl_PointSize = clamp((70.0 + 70.0 * position.y) / -c.z, 1.5, 7.0) * uScale;
                gl_Position = projectionMatrix * c;
              }`}
            fragmentShader="varying vec3 vColor; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vColor * pow(max(0.0, 1.0 - d), 2.0), 1.0); }"
          />
        </points>
      </Awake>
    </group>
  );
}

const FRAME: Vec3 = [THEATRE.picture.center[0], THEATRE.picture.center[1], 0.4];
const VIOLET: Vec3 = [1.05, 0.42, 2.3];

/** Rays and turning celestial rings behind the temple, as long as the celebration lasts. */
function Glory({ mood, calm }: { mood: MoodRef; calm: boolean }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uFete: { value: 0 }, uBurst: { value: 99 } }), []);
  useFrame(({ clock }) => {
    const u = material.current?.uniforms;
    if (!u) return;
    if (!calm) u.uTime.value = clock.elapsedTime;
    u.uFete.value = mood.current.fete;
    u.uBurst.value = mood.current.burst;
  });
  return (
    <mesh position={[0, 15, -30]} renderOrder={1}>
      <planeGeometry args={[150, 110]} />
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={PLAIN_VERTEX}
        fragmentShader={/* glsl */ `
          uniform float uTime, uFete, uBurst; varying vec2 vUv; ${NOISE}
          float w;
          float ring(float d, float r, float t) { return smoothstep(t + w, t, abs(d - r)); }
          void main() {
            vec2 p = (vUv - 0.5) * vec2(150.0, 110.0);
            float d = length(p), a = atan(p.y, p.x + 1e-5);
            w = fwidth(d) * 1.3;
            float open = 1.0 - exp(-max(uBurst, 0.0) * 1.8);
            // Rays: seamless noise around the circle, two layers turning against each other.
            vec2 c1 = vec2(cos(a + uTime * 0.05), sin(a + uTime * 0.05)), c2 = vec2(cos(a - uTime * 0.035), sin(a - uTime * 0.035));
            float gold = pow(vnoise(c1 * 9.0 + 20.0), 2.6), violet = pow(vnoise(c2 * 6.0 + 50.0), 2.2);
            float fall = exp(-d * 0.032) * smoothstep(62.0 * open, 30.0 * open, d);
            vec3 c = (vec3(1.0, 0.56, 0.20) * gold * 0.75 + vec3(0.46, 0.16, 1.0) * violet * 0.75) * fall;
            c += vec3(0.62, 0.26, 0.85) * exp(-d * 0.075) * 0.35;
            // Celestial rings with travelling beads.
            float t = uTime * 0.12;
            float g = ring(d, 27.0 * open, 0.09) + ring(d, 28.6 * open, 0.05) * 0.7 + ring(d, 35.0 * open, 0.06) * 0.8 + ring(d, 43.0 * open, 0.05) * 0.6;
            float ticks = abs(fract(a / 6.2831853 * 60.0 + t * 0.7) - 0.5) / 60.0 * 6.2831853 * d;
            g += smoothstep(0.07 + w, 0.07, ticks) * step(27.0 * open, d) * step(d, 28.6 * open) * 0.8;
            for (int i = 0; i < 6; i++) {
              float b1 = t * 2.0 + float(i) * 1.0472, b2 = -t * 1.4 + float(i) * 1.0472 + 0.4;
              g += exp(-sq(length(p - 27.8 * open * vec2(cos(b1), sin(b1))) / 0.6)) * 2.4;
              c += vec3(0.75, 0.35, 1.6) * exp(-sq(length(p - 35.0 * open * vec2(cos(b2), sin(b2))) / 0.7)) * 2.0;
            }
            c += vec3(1.0, 0.68, 0.28) * g * (0.75 + 0.25 * sin(a * 3.0 + uTime * 0.6));
            gl_FragColor = vec4(c * uFete, 1.0);
          }`}
      />
    </mesh>
  );
}

/** Two waves of light and a shower of gold, and of a second colour, from around `center`. */
export function Burst({ mood, center, width, height, second }: { mood: MoodRef; center: Vec3; width: number; height: number; second: Vec3 }) {
  const wave = useRef<THREE.ShaderMaterial>(null);
  const dpr = useThree((s) => s.viewport.dpr);
  const screen = useThree((s) => s.size.height);
  const shared = useMemo<[THREE.ShaderMaterialParameters]>(() => [{ uniforms: { uAge: { value: 99 }, uScale: { value: 1 }, uSecond: { value: second } } }], [second]);
  const [cx, cy, cz] = center;
  const shower = useMemo(() => {
    const rand = seeded(77), at: number[] = [], fly: number[] = [], look: number[] = [];
    for (let i = 0; i < 1100; i += 1) {
      // From the edge of the rectangle, outwards and a little towards us.
      const a = rand() * Math.PI * 2, x = Math.max(-1, Math.min(1, Math.cos(a) * 1.35)), y = Math.max(-1, Math.min(1, Math.sin(a) * 1.35));
      at.push(cx + (x * width) / 2, cy + (y * height) / 2, cz);
      const speed = 5 + Math.pow(rand(), 1.6) * 21;
      fly.push(Math.cos(a) * speed * 1.15, Math.sin(a) * speed * 0.8 + 6, (rand() - 0.25) * 9);
      look.push(rand(), rand());
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute("fly", new THREE.Float32BufferAttribute(fly, 3));
    g.setAttribute("look", new THREE.Float32BufferAttribute(look, 2));
    return g;
  }, [cx, cy, cz, width, height]);
  useFrame(() => {
    const u = wave.current?.uniforms;
    if (!u) return;
    u.uAge.value = mood.current.burst;
    u.uScale.value = (dpr * screen) / 900;
  });
  return (
    <Awake when={() => mood.current.burst < 7}>
      <mesh position={[cx, cy, cz + 1]} renderOrder={7}>
        <planeGeometry args={[90, 90]} />
        <shaderMaterial
          ref={wave}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          args={shared}
          vertexShader={PLAIN_VERTEX}
          fragmentShader={/* glsl */ `
            uniform float uAge; uniform vec3 uSecond; varying vec2 vUv; ${SAFE}
            float wave(float d, float age, float reach) {
              float k = 1.0 - exp(-max(age, 0.0) * 2.1), r = k * reach;
              float thick = 0.5 + k * 3.5;
              float inner = exp(-max(r - d, 0.0) / thick) * step(d, r), outer = exp(-sq(max(d - r, 0.0) / 0.35));
              return (inner + outer * step(r, d)) * smoothstep(1.7, 0.2, age) * step(0.0, age);
            }
            void main() {
              vec2 p = (vUv - 0.5) * 90.0;
              float d = length(p * vec2(0.86, 1.0));
              vec3 c = vec3(1.0, 0.66, 0.28) * wave(d, uAge, 44.0) * 0.95 + uSecond * 0.52 * wave(d, uAge - 0.22, 38.0) * 1.1;
              c += vec3(1.2, 0.85, 0.5) * exp(-d * 0.10) * smoothstep(0.7, 0.0, uAge) * 0.5;
              gl_FragColor = vec4(c, 1.0);
            }`}
        />
      </mesh>
      <points geometry={shower} renderOrder={7} frustumCulled={false}>
        <shaderMaterial
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          args={shared}
          vertexShader={/* glsl */ `
            attribute vec3 fly; attribute vec2 look; uniform float uAge, uScale; uniform vec3 uSecond; varying vec3 vColor;
            void main() {
              float t = max(0.0, uAge - look.x * 0.22), life = t / (2.6 + look.y * 3.6);
              vec3 p = position + fly * (1.0 - exp(-t * 1.5)) / 1.5;
              p.y -= 0.42 * t * t;
              p.x += sin(t * 2.0 + look.x * 30.0) * 0.25 * t;
              vec4 c = modelViewMatrix * vec4(p, 1.0);
              float glint = 0.6 + 0.4 * sin(t * (5.0 + look.y * 9.0) + look.x * 40.0);
              vec3 tint = look.y < 0.55 ? vec3(2.0, 1.15, 0.42) : look.y < 0.88 ? uSecond : vec3(1.9, 1.75, 1.9);
              vColor = tint * glint * smoothstep(1.0, 0.55, life) * step(0.001, t) * smoothstep(1.5, 5.0, -c.z);
              gl_PointSize = clamp((95.0 + look.x * 190.0) / max(-c.z, 1.0), 1.5, 15.0) * uScale;
              gl_Position = projectionMatrix * c;
            }`}
          fragmentShader="varying vec3 vColor; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vColor * (pow(max(0.0, 1.0 - d), 3.0) * 1.4 + pow(max(0.0, 1.0 - d), 1.3) * 0.2), 1.0); }"
        />
      </points>
    </Awake>
  );
}

/** Golden and violet light that keeps rising beside the columns while the song plays. */
function Embers({ mood }: { mood: MoodRef }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const dpr = useThree((s) => s.viewport.dpr);
  const screen = useThree((s) => s.size.height);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uFete: { value: 0 }, uScale: { value: 1 } }), []);
  const geometry = useMemo(() => {
    const rand = seeded(41), at: number[] = [], look: number[] = [];
    for (let i = 0; i < 300; i += 1) {
      at.push((i % 2 ? 1 : -1) * (9.3 + Math.pow(rand(), 1.7) * 17), rand(), 0.8 + rand() * 7);
      look.push(rand(), rand());
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute("look", new THREE.Float32BufferAttribute(look, 2));
    return g;
  }, []);
  useFrame(({ clock }) => {
    const u = material.current?.uniforms;
    if (!u) return;
    u.uTime.value = clock.elapsedTime;
    u.uFete.value = mood.current.fete;
    u.uScale.value = (dpr * screen) / 900;
  });
  return (
    <points geometry={geometry} renderOrder={6} frustumCulled={false}>
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={/* glsl */ `
          attribute vec2 look; uniform float uTime, uFete, uScale; varying vec3 vColor;
          void main() {
            float life = fract(position.y + uTime * (0.045 + look.x * 0.06));
            vec3 p = vec3(position.x + sin(uTime * 0.6 + look.y * 30.0) * 0.4, 2.0 + life * 18.0, position.z);
            vec4 c = modelViewMatrix * vec4(p, 1.0);
            vColor = mix(vec3(1.9, 1.05, 0.38), vec3(0.95, 0.38, 2.1), step(0.6, look.y)) * sin(life * 3.1416) * uFete * (0.6 + 0.4 * sin(uTime * 3.0 + look.x * 50.0));
            gl_PointSize = clamp((60.0 + look.x * 110.0) / -c.z, 1.5, 9.0) * uScale;
            gl_Position = projectionMatrix * c;
          }`}
        fragmentShader="varying vec3 vColor; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vColor * pow(max(0.0, 1.0 - d), 2.0), 1.0); }"
      />
    </points>
  );
}

/** Everything the gods' celebration adds to the theatre. */
export function Revel({ mood, calm }: { mood: MoodRef; calm: boolean }) {
  return (
    <>
      <Awake when={() => mood.current.fete > 0.005}>
        <Glory mood={mood} calm={calm} />
        {!calm && <Embers mood={mood} />}
      </Awake>
      {!calm && <Burst mood={mood} center={FRAME} width={THEATRE.picture.width} height={THEATRE.picture.height} second={VIOLET} />}
    </>
  );
}
