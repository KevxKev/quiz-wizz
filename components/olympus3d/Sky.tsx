"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

import { NOISE, PLAIN_VERTEX } from "./glsl";
import { MENU_MOON, MOON } from "./layout";
import { paintTexture, seeded } from "./paint";

// The painted sky covers the front half of the dome; the back mirrors it, without a seam.
const SKY_HALF_WIDTH = Math.PI / 2;
const SKY_BOTTOM = -0.35;
const SKY_TOP = 1.25;

const NEBULA = /* glsl */ `
  varying vec2 vUv;
  ${NOISE}
  void main() {
    vec2 p = vec2((vUv.x - 0.5) * ${(SKY_HALF_WIDTH * 2).toFixed(3)}, mix(${SKY_BOTTOM.toFixed(2)}, ${SKY_TOP.toFixed(2)}, vUv.y));
    float h = clamp((p.y + 0.05) / 0.95, 0.0, 1.0);
    // Night that glows: silver-blue at the horizon, indigo above, midnight at the top.
    vec3 c = mix(vec3(0.050, 0.085, 0.215), vec3(0.015, 0.023, 0.090), smoothstep(0.0, 0.42, h));
    c = mix(c, vec3(0.0045, 0.007, 0.034), smoothstep(0.3, 1.0, h));
    // Milky veil crossing the sky from lower left to upper right.
    vec2 warp = vec2(fbm(p * 2.6 + 3.0, 5), fbm(p * 2.6 + 41.0, 5)) - 0.5;
    vec2 q = p + warp * 0.42;
    float band = exp(-sq((q.y - 0.44 - q.x * 0.46) / 0.23));
    float cloud = fbm(q * 4.6 + 9.0, 7);
    float dust = smoothstep(0.42, 0.72, fbm(q * 6.5 + 27.0, 6));
    float veil = band * smoothstep(0.36, 0.80, cloud);
    c += veil * mix(vec3(0.040, 0.060, 0.22), vec3(0.135, 0.070, 0.235), smoothstep(0.35, 0.7, fbm(q * 2.2 + 70.0, 4))) * 0.95;
    c += pow(veil, 2.6) * vec3(0.15, 0.16, 0.28);
    c *= 1.0 - 0.5 * band * dust;
    // High above every temple, where the camera travels from one place to the next: star clouds.
    float high = exp(-sq((q.y - 1.0 + q.x * 0.22) / 0.2)) * smoothstep(0.62, 0.84, p.y);
    float glow = high * smoothstep(0.38, 0.78, fbm(q * 3.4 + 53.0, 7));
    c += glow * mix(vec3(0.045, 0.085, 0.26), vec3(0.17, 0.075, 0.27), smoothstep(0.35, 0.68, fbm(q * 2.4 + 17.0, 4)));
    c += pow(glow, 2.4) * vec3(0.17, 0.15, 0.26);
    // A breath of celestial cyan low on the right.
    c += vec3(0.006, 0.045, 0.070) * exp(-sq((p.x - 0.62) / 0.42) - sq((p.y - 0.12) / 0.2)) * (0.35 + cloud);
    gl_FragColor = vec4(max(c, 0.0), 1.0);
  }
`;

function Dome() {
  const gl = useThree((s) => s.gl);
  const target = useMemo(() => paintTexture(gl, 2400, 1280, NEBULA), [gl]);
  const uniforms = useMemo(() => ({ uMap: { value: target.texture } }), [target]);
  return (
    <mesh renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[420, 48, 32]} />
      <shaderMaterial
        side={THREE.BackSide}
        depthWrite={false}
        uniforms={uniforms}
        vertexShader="varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }"
        fragmentShader={/* glsl */ `
          uniform sampler2D uMap; varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            float az = atan(d.x, -d.z), el = asin(clamp(d.y, -1.0, 1.0));
            vec2 uv = vec2(az / ${(SKY_HALF_WIDTH * 2).toFixed(3)} + 0.5, (el - ${SKY_BOTTOM.toFixed(2)}) / ${(SKY_TOP - SKY_BOTTOM).toFixed(2)});
            uv.x = 1.0 - abs(1.0 - mod(uv.x, 2.0));
            gl_FragColor = vec4(textureLod(uMap, clamp(uv, 0.002, 0.998), 0.0).rgb, 1.0);
          }`}
      />
    </mesh>
  );
}

function direction(az: number, el: number, r: number) {
  return [Math.sin(az) * Math.cos(el) * r, Math.sin(el) * r, -Math.cos(az) * Math.cos(el) * r];
}

function Stars() {
  const material = useRef<THREE.ShaderMaterial>(null);
  const dpr = useThree((s) => s.viewport.dpr);
  const height = useThree((s) => s.size.height);
  const geometry = useMemo(() => {
    const rand = seeded(11);
    const pos: number[] = [], look: number[] = [], tint: number[] = [];
    for (let i = 0; i < 5600; i += 1) {
      const behind = i >= 3400; // seen only while the camera circles the temple
      const az = behind ? Math.PI + (rand() - 0.5) * 3.8 : (rand() - 0.5) * 2.5;
      let el = -0.04 + rand() * 1.2;
      if (!behind && i % 5 < 2) el = 0.44 + az * 0.46 + (rand() + rand() + rand() - 1.5) * 0.24; // gather along the veil
      if (!behind && i % 5 === 2) el = 1 - az * 0.22 + (rand() + rand() + rand() - 1.5) * 0.26; // and among the clouds above
      pos.push(...direction(az, el, 400));
      const bright = Math.pow(rand(), 9);
      look.push(1.25 + bright * 3.6, rand() * 6.28, 0.35 + bright * 2.6 + rand() * 0.35);
      const t = rand();
      tint.push(...(t < 0.6 ? [0.86, 0.91, 1] : t < 0.85 ? [0.68, 0.8, 1] : [1, 0.86, 0.66]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("look", new THREE.Float32BufferAttribute(look, 3));
    g.setAttribute("tint", new THREE.Float32BufferAttribute(tint, 3));
    return g;
  }, []);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uScale: { value: 1 } }), []);
  useFrame(({ clock }) => {
    if (!material.current) return;
    material.current.uniforms.uTime.value = clock.elapsedTime;
    material.current.uniforms.uScale.value = (dpr * height) / 900;
  });
  return (
    <points geometry={geometry} renderOrder={-9} frustumCulled={false}>
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={/* glsl */ `
          attribute vec3 look; attribute vec3 tint;
          uniform float uTime, uScale; varying vec3 vTint; varying float vBig;
          void main() {
            float tw = 0.72 + 0.28 * sin(uTime * (0.5 + fract(look.y) * 1.3) + look.y * 7.0);
            vTint = tint * look.z * tw * smoothstep(-0.06, 0.2, normalize(position).y);
            vBig = smoothstep(2.6, 4.2, look.x);
            gl_PointSize = max(look.x * (1.0 + vBig * 1.6) * uScale, 1.0);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`}
        fragmentShader={/* glsl */ `
          varying vec3 vTint; varying float vBig;
          void main() {
            vec2 p = gl_PointCoord * 2.0 - 1.0;
            float r = length(p);
            float core = smoothstep(1.0, 0.0, r);
            float cross_ = (exp(-abs(p.x) * 16.0) + exp(-abs(p.y) * 16.0)) * smoothstep(1.0, 0.1, r);
            gl_FragColor = vec4(vTint * mix(core, pow(core, 4.0) * 1.6 + cross_ * 0.5, vBig), 1.0);
          }`}
      />
    </points>
  );
}

// The game's own constellation: a lyre. Points are x/y in degrees around its centre.
const LYRE_STARS: [number, number, number][] = [
  [0, -5.2, 1.1], [-2.6, -4.2, 0.8], [2.6, -4.2, 0.8], [-3.9, -1.2, 1.0], [3.9, -1.2, 1.0],
  [-3.1, 1.8, 0.8], [3.1, 1.8, 0.8], [-3.7, 5.1, 1.7], [3.9, 4.8, 1.2],
  [-1.1, 1.9, 0.5], [1.1, 1.9, 0.5], [-1.0, -4.5, 0.5], [1.0, -4.5, 0.5],
];
const LYRE_LINES = [[0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5, 7], [6, 8], [5, 6], [9, 11], [10, 12]];
// A small crown (Corona Borealis) for the champion.
const CROWN_STARS: [number, number, number][] = [
  [-3, 1.7, 0.7], [-2.5, -0.2, 0.8], [-1.2, -1.4, 1.5], [0.4, -1.6, 0.8], [1.9, -0.9, 0.7], [2.8, 0.5, 0.8], [3.0, 2.1, 0.6],
];
const CROWN_LINES = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]];

function Constellation({ az, el, scale, tilt, stars, lines }: { az: number; el: number; scale: number; tilt: number; stars: [number, number, number][]; lines: number[][] }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({
    uTime: { value: 0 },
    uStars: { value: Array.from({ length: 13 }, (_, i) => new THREE.Vector3(...(stars[i] ?? [99, 99, 0]))) },
    uLines: { value: Array.from({ length: 12 }, (_, i) => {
      const l = lines[i];
      return l ? new THREE.Vector4(stars[l[0]][0], stars[l[0]][1], stars[l[1]][0], stars[l[1]][1]) : new THREE.Vector4(99, 99, 99, 98);
    }) },
  }), [stars, lines]);
  useFrame(({ clock }) => {
    if (material.current) material.current.uniforms.uTime.value = clock.elapsedTime;
  });
  const size = 16 * scale * (Math.PI / 180) * 380;
  const position = direction(az, el, 380) as [number, number, number];
  return (
    <mesh position={position} rotation={[el * 0.8, -az, tilt]} renderOrder={-8}>
      <planeGeometry args={[size, size]} />
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={PLAIN_VERTEX}
        fragmentShader={/* glsl */ `
          uniform vec3 uStars[13]; uniform vec4 uLines[12]; uniform float uTime; varying vec2 vUv;
          void main() {
            vec2 p = (vUv - 0.5) * 16.0;
            vec3 c = vec3(0.0);
            float w = fwidth(p.x);
            for (int i = 0; i < 12; i++) {
              vec2 a = uLines[i].xy, b = uLines[i].zw, ab = b - a;
              float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
              float d = length(p - a - ab * t);
              float ends = smoothstep(0.0, 0.14, t) * smoothstep(1.0, 0.86, t);
              float travel = 0.65 + 0.35 * sin(uTime * 0.7 - t * 3.0 - float(i));
              c += vec3(0.40, 0.62, 1.0) * ends * travel * (smoothstep(w * 1.6, w * 0.3, d) * 0.62 + exp(-d * 9.0) * 0.09);
            }
            for (int i = 0; i < 13; i++) {
              vec2 q = p - uStars[i].xy; float m = uStars[i].z, d = length(q);
              float tw = 0.85 + 0.15 * sin(uTime * 1.3 + float(i) * 2.1);
              float glow = exp(-d * 15.0 / m) * 3.6 + exp(-d * 4.6) * 0.16;
              float rays = (exp(-abs(q.x) * 46.0) + exp(-abs(q.y) * 46.0)) * exp(-d * 5.5 / m) * 0.8;
              c += vec3(0.86, 0.93, 1.0) * (glow + rays) * m * tw;
            }
            gl_FragColor = vec4(c, 1.0);
          }`}
      />
    </mesh>
  );
}

/** The great moon behind the temple, and the golden astrolabe rings turning around it. */
function Moon({ calm, shown }: { calm: boolean; shown: boolean }) {
  const group = useRef<THREE.Group>(null);
  const rings = useRef<THREE.ShaderMaterial>(null);
  const moonUniforms = useMemo(() => ({}), []);
  const ringUniforms = useMemo(() => ({ uTime: { value: 0 } }), []);
  useFrame(({ clock, camera }) => {
    // Always a full disc, also while the camera circles the temple.
    const g = group.current, aside = (camera.userData.moon as number | undefined) ?? 0;
    if (g) {
      g.position.set(MOON.center[0] + MENU_MOON[0] * aside, MOON.center[1] + MENU_MOON[1] * aside, MOON.center[2] + MENU_MOON[2] * aside);
      g.rotation.y = Math.atan2(camera.position.x - g.position.x, camera.position.z - g.position.z);
    }
    if (rings.current && !calm) rings.current.uniforms.uTime.value = clock.elapsedTime;
  });
  const R = MOON.radius;
  return (
    <group ref={group} position={MOON.center} visible={shown}>
      <mesh renderOrder={-7}>
        <planeGeometry args={[R * 7, R * 7]} />
        <shaderMaterial
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          vertexShader={PLAIN_VERTEX}
          fragmentShader={/* glsl */ `
            varying vec2 vUv;
            void main() {
              float d = length(vUv - 0.5) * 7.0;
              float halo = exp(-max(d - 1.0, 0.0) * 1.7) * 0.15 + exp(-max(d - 1.0, 0.0) * 8.0) * 0.20;
              gl_FragColor = vec4(vec3(0.42, 0.55, 1.0) * halo * smoothstep(3.5, 1.6, d), 1.0);
            }`}
        />
      </mesh>
      <mesh renderOrder={-6}>
        <planeGeometry args={[R * 2.06, R * 2.06]} />
        <shaderMaterial
          transparent
          depthWrite={false}
          uniforms={moonUniforms}
          vertexShader={PLAIN_VERTEX}
          fragmentShader={/* glsl */ `
            varying vec2 vUv;
            ${NOISE}
            void main() {
              vec2 p = (vUv - 0.5) * 2.06;
              float d = length(p), w = fwidth(d);
              vec3 n = vec3(p, sqrt(max(0.0, 1.0 - d * d)));
              vec2 s = p / (0.55 + 0.45 * n.z);
              float seas = smoothstep(0.42, 0.62, fbm(s * 1.5 + vec2(4.2, 1.3), 6));
              float grain = fbm(s * 9.0 + 5.0, 5);
              vec3 c = mix(vec3(0.94, 0.95, 1.0), vec3(0.52, 0.60, 0.86), seas * 0.72);
              c *= 0.82 + 0.34 * grain;
              c *= 0.55 + 0.45 * pow(n.z, 0.45);
              c = mix(c, vec3(0.72, 0.84, 1.15), pow(sat(1.0 - n.z), 4.0) * 0.8);
              gl_FragColor = vec4(c * 0.86, smoothstep(1.0, 1.0 - w * 1.8, d));
            }`}
        />
      </mesh>
      <mesh position={[0, 0, 6]} renderOrder={-5}>
        <planeGeometry args={[R * 4.4, R * 4.4]} />
        <shaderMaterial
          ref={rings}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          uniforms={ringUniforms}
          vertexShader={PLAIN_VERTEX}
          fragmentShader={/* glsl */ `
            uniform float uTime; varying vec2 vUv;
            const float TAU = 6.2831853;
            float w;
            float ring(float d, float r, float t) { return smoothstep(t + w, t, abs(d - r)); }
            float ticks(float a, float d, float n, float r0, float r1, float t) {
              float s = abs(fract(a / TAU * n + 0.5) - 0.5) * TAU / n * d;
              return smoothstep(t + w, t, s) * step(r0, d) * step(d, r1);
            }
            float bead(vec2 p, float a, float r, float s) { return smoothstep(s + w, s - w, length(p - r * vec2(cos(a), sin(a)))); }
            void main() {
              vec2 p = (vUv - 0.5) * 4.4;
              float d = length(p), a = atan(p.y, p.x + 1e-6);
              w = fwidth(d) * 1.2;
              float t = uTime * 0.02, g = 0.0;
              g += ring(d, 1.16, 0.0022) * 0.8;
              g += ring(d, 1.38, 0.004) + ring(d, 1.47, 0.002) * 0.7;
              g += ticks(a + t, d, 72.0, 1.39, 1.425, 0.0016) * 0.7 + ticks(a + t, d, 12.0, 1.39, 1.465, 0.0032);
              g += ring(d, 1.68, 0.0022) * 0.6 + ticks(a - t * 0.6, d, 36.0, 1.68, 1.71, 0.0016) * 0.6;
              for (int i = 0; i < 3; i++) g += bead(p, t * 2.2 + float(i) * 2.1 + 0.5, 1.16, 0.017) * 1.5;
              for (int i = 0; i < 5; i++) g += bead(p, -t * 1.3 + float(i) * 1.2566 + 0.2, 1.68, 0.022) * 1.5;
              float sheen = 0.55 + 0.45 * sin(a * 2.0 + uTime * 0.22);
              gl_FragColor = vec4(vec3(1.0, 0.70, 0.30) * g * sheen * 1.0, 1.0);
            }`}
        />
      </mesh>
    </group>
  );
}

/** Now and then a star falls. */
function ShootingStar() {
  const mesh = useRef<THREE.Mesh>(null);
  const uniforms = useMemo(() => ({ uFade: { value: 0 } }), []);
  useFrame(({ clock }) => {
    if (!mesh.current) return;
    const cycle = 13, n = Math.floor(clock.elapsedTime / cycle), t = (clock.elapsedTime % cycle) / 1.1;
    const visible = n > 0 && t < 1;
    mesh.current.visible = visible;
    if (!visible) return;
    const x = 40 + ((n * 73) % 130), y = 175 + ((n * 41) % 50);
    mesh.current.position.set(x - t * 90, y - t * 42, -330);
    mesh.current.rotation.z = Math.atan2(42, 90);
    (mesh.current.material as THREE.ShaderMaterial).uniforms.uFade.value = Math.sin(Math.PI * t);
  });
  return (
    <mesh ref={mesh} visible={false}>
      <planeGeometry args={[46, 1.6]} />
      <shaderMaterial
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={PLAIN_VERTEX}
        fragmentShader="uniform float uFade; varying vec2 vUv; void main() { float l = pow(max(0.0, 1.0 - vUv.x), 3.0) * exp(-abs(vUv.y - 0.5) * 14.0); gl_FragColor = vec4(vec3(0.8, 0.9, 1.0) * l * uFade * 2.0, 1.0); }"
      />
    </mesh>
  );
}

/** `moon`: the Hall of Champions has its own light instead. */
export function Sky({ calm, moon }: { calm: boolean; moon: boolean }) {
  return (
    <>
      <Dome />
      <Stars />
      <Moon calm={calm} shown={moon} />
      <Constellation az={0.375} el={0.31} scale={0.62} tilt={-0.1} stars={LYRE_STARS} lines={LYRE_LINES} />
      <Constellation az={-0.33} el={0.335} scale={0.6} tilt={0.35} stars={CROWN_STARS} lines={CROWN_LINES} />
      {!calm && <ShootingStar />}
    </>
  );
}
