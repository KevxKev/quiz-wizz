"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

import { BILLBOARD_VERTEX, FLAME_FRAGMENT, NOISE } from "./glsl";
import { BRAZIERS, LIGHT, type Vec3 } from "./layout";
import type { MoodRef } from "./mood";
import { useLaurelGeometry } from "./Sanctuary";
import { isShown } from "./ShadowGods";

/** What a brazier shows: an empty place, a player who joined, or a player who is ready. */
export type FlameState = "empty" | "joined" | "ready";

const COOL = new THREE.Color(...LIGHT.joined);
const WARM = new THREE.Color(...LIGHT.ready);
const SPARKS = 22;

function sparkGeometry(seed: number) {
  const data = new Float32Array(SPARKS * 3);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.abs(Math.sin((i + 1) * 91.7 + seed * 37.3) * 43758.5) % 1;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(data, 3));
  return g;
}

/** The laurel that opens behind a ready player's flame. */
function Laurel({ ready, seed }: { ready: boolean; seed: number }) {
  const open = useRef(0);
  const wreath = useRef<THREE.Mesh>(null);
  const laurel = useLaurelGeometry();
  useFrame(({ clock }, dt) => {
    const mesh = wreath.current;
    if (!mesh) return;
    const r = open.current = THREE.MathUtils.damp(open.current, ready ? 1 : 0, 2.6, Math.min(dt, 0.05));
    mesh.visible = r > 0.01;
    mesh.scale.setScalar(1.25 * (0.6 + 0.4 * r));
    mesh.rotation.y = (1 - r) * 2.4 + Math.sin((clock.elapsedTime + seed * 9) * 0.5) * 0.1;
    (mesh.material as THREE.MeshBasicMaterial).color.setRGB(1.05 * r, 0.56 * r, 0.14 * r);
  });
  return (
    <mesh ref={wreath} geometry={laurel} position={[0, 1.55, 0]} visible={false}>
      <meshBasicMaterial side={THREE.DoubleSide} />
    </mesh>
  );
}

/** `plain` leaves out the laurel and the beam. The flame leaps whenever `pulse` grows, and
    burns high, gold and violet, with the theatre's `mood`. Without `lamp` it casts no light: the
    number of lamps must stay the same while a place is shown, or everything is compiled anew. */
export function Flame({ at, state, seed, plain = false, lamp = true, size = 1, pulse = 0, mood }: { at: Vec3; state: FlameState; seed: number; plain?: boolean; lamp?: boolean; size?: number; pulse?: number; mood?: MoodRef }) {
  const body = useRef<THREE.Mesh>(null);
  const fire = useRef<THREE.ShaderMaterial>(null);
  const light = useRef<THREE.PointLight>(null);
  const sparks = useMemo(() => sparkGeometry(seed), [seed]);
  const dpr = useThree((s) => s.viewport.dpr);
  const screen = useThree((s) => s.size.height);
  // One uniforms object shared by the fire, glow, beam and sparks of this brazier. It goes
  // through the constructor (args) because the `uniforms` prop would copy it per material.
  const shared = useMemo<[THREE.ShaderMaterialParameters]>(() => [{ uniforms: {
    uTime: { value: 0 },
    uSeed: { value: seed * 7.31 },
    uLit: { value: 0 },
    uReady: { value: 0 },
    uBurst: { value: 0 },
    uFete: { value: 0 },
    uScale: { value: 1 },
  } }], [seed]);
  const previous = useRef<FlameState>("empty");
  const lastPulse = useRef(pulse);

  useFrame(({ clock }, rawDt) => {
    const u = fire.current?.uniforms;
    if (!u || !isShown(body.current)) return;
    const dt = Math.min(rawDt, 0.05);
    if (previous.current !== state) {
      if (state !== "empty" && !(previous.current === "ready" && state === "joined")) u.uBurst.value = 1;
      previous.current = state;
    }
    if (pulse > lastPulse.current) u.uBurst.value = 0.8;
    lastPulse.current = pulse;
    const damp = THREE.MathUtils.damp;
    u.uTime.value = clock.elapsedTime;
    u.uScale.value = (dpr * screen) / 900;
    u.uLit.value = damp(u.uLit.value, state === "empty" ? 0 : 1, 3.2, dt);
    u.uReady.value = damp(u.uReady.value, state === "ready" ? 1 : 0, 2.6, dt);
    u.uBurst.value = damp(u.uBurst.value, 0, 1.7, dt);

    const fete = mood ? Math.max(mood.current.fete, mood.current.fervor * 0.35) : 0;
    if (mood) {
      if (fete > 0.4 && u.uFete.value < 0.2) u.uBurst.value = 1.3;
      u.uFete.value = damp(u.uFete.value, fete, 4, dt);
      body.current?.scale.set(2.9 + u.uFete.value * 1.5, 3.5 * (1 + u.uFete.value * 0.75), 1);
      if (body.current) body.current.position.y = 1.42 + u.uFete.value * 1.2;
    }

    const lit = u.uLit.value, ready = u.uReady.value, t = clock.elapsedTime + seed * 9;
    if (light.current) {
      const flicker = 0.9 + 0.07 * Math.sin(t * 9.1) + 0.05 * Math.sin(t * 15.7 + 1.3);
      light.current.color.copy(COOL).lerp(WARM, ready);
      light.current.intensity = lit * flicker * (26 + ready * 20 + u.uBurst.value * 60 + u.uFete.value * 45);
    }
  });

  return (
    <group position={at} scale={size}>
      {lamp && <pointLight ref={light} position={[0, 1.3, 0.5]} intensity={0} distance={13} decay={2} />}

      {/* soft halo */}
      <mesh position={[0, 0.9, -0.3]} scale={[6.4, 6.4, 1]} renderOrder={5}>
        <planeGeometry />
        <shaderMaterial
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          args={shared}
          vertexShader={BILLBOARD_VERTEX}
          fragmentShader={/* glsl */ `
            uniform float uTime, uLit, uReady, uBurst, uFete; varying vec2 vUv;
            void main() {
              float d = length(vUv - 0.5) * 2.0;
              float g = pow(max(0.0, 1.0 - d), 3.0);
              vec3 c = mix(vec3(0.16, 0.42, 1.0), vec3(1.0, 0.50, 0.14), uReady);
              c = mix(c, vec3(0.85, 0.36, 0.95), uFete * 0.55);
              gl_FragColor = vec4(c * g * uLit * (0.34 + uReady * 0.14 + uBurst * 1.1 + uFete * 0.3) * (1.0 + 0.06 * sin(uTime * 7.0)), 1.0);
            }`}
        />
      </mesh>

      {/* beam to the sky when ready */}
      {!plain && <mesh position={[0, 11.5, -0.4]} scale={[1.5, 23, 1]} renderOrder={5}>
        <planeGeometry />
        <shaderMaterial
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          args={shared}
          vertexShader={BILLBOARD_VERTEX}
          fragmentShader={/* glsl */ `
            uniform float uTime, uReady, uBurst, uSeed; varying vec2 vUv;
            ${NOISE}
            void main() {
              float x = abs(vUv.x - 0.5) * 2.0;
              float body = exp(-x * x * 26.0) + exp(-x * x * 5.0) * 0.30;
              float rise = 0.62 + 0.38 * vnoise(vec2(vUv.x * 5.0 + uSeed, vUv.y * 9.0 - uTime * 0.8));
              float reach = smoothstep(uReady * 1.3, uReady * 1.3 - 0.5, vUv.y);
              float fade = pow(sat(1.0 - vUv.y), 1.7) * smoothstep(0.0, 0.05, vUv.y) * (1.0 - smoothstep(0.75, 1.0, x));
              gl_FragColor = vec4(vec3(1.0, 0.66, 0.28) * body * rise * reach * fade * uReady * (0.34 + uBurst * 0.9), 1.0);
            }`}
        />
      </mesh>}

      {!plain && <Laurel ready={state === "ready"} seed={seed} />}

      {/* the flame */}
      <mesh ref={body} position={[0, 1.42, 0.05]} scale={[2.9, 3.5, 1]} renderOrder={6}>
        <planeGeometry />
        <shaderMaterial
          ref={fire}
          transparent
          depthWrite={false}
          blending={THREE.CustomBlending}
          blendSrc={THREE.OneFactor}
          blendDst={THREE.OneMinusSrcAlphaFactor}
          args={shared}
          vertexShader={BILLBOARD_VERTEX}
          fragmentShader={FLAME_FRAGMENT}
        />
      </mesh>

      <points geometry={sparks} renderOrder={6} frustumCulled={false}>
        <shaderMaterial
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          args={shared}
          vertexShader={/* glsl */ `
            uniform float uTime, uLit, uReady, uBurst, uScale; varying vec3 vColor;
            void main() {
              float life = fract(uTime * (0.16 + position.x * 0.2) + position.y);
              float a = position.z * 6.283 + life * 3.0;
              float spread = 0.18 + life * (0.4 + uBurst * 2.2);
              vec3 p = vec3(cos(a) * spread, 0.35 + life * (3.0 + uReady * 1.6), sin(a) * spread);
              vec4 c = modelViewMatrix * vec4(p, 1.0);
              vColor = mix(vec3(0.35, 0.72, 1.4), vec3(1.6, 0.8, 0.25), uReady) * uLit * sin(life * 3.1416) * (0.7 + uBurst * 1.5);
              gl_PointSize = clamp(95.0 * (0.5 + position.x * 0.6) / -c.z, 1.5, 6.0) * uScale;
              gl_Position = projectionMatrix * c;
            }`}
          fragmentShader="varying vec3 vColor; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vColor * pow(max(0.0, 1.0 - d), 1.6), 1.0); }"
        />
      </points>
    </group>
  );
}

export function Flames({ states }: { states: FlameState[] }) {
  return BRAZIERS.map((at, i) => <Flame key={i} at={at} seed={i} state={states[i] ?? "empty"} />);
}
