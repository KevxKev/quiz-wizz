"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";

import { PLAIN_VERTEX, SAFE } from "./glsl";
import { TABLET, THEATRE } from "./layout";
import { isShown } from "./ShadowGods";
import { DRACO, useStone } from "./stone";

const MODEL = "/olympus/tablet.glb";
const LIGHTS = ["/olympus/tablet-light.webp"];

function pinText(text: HTMLElement, dx: number, dy: number, scale: number, visible: boolean) {
  text.style.transform = `translate(calc(${dx.toFixed(2)} * var(--u)), calc(${dy.toFixed(2)} * var(--u))) scale(${scale.toFixed(5)})`;
  text.style.visibility = visible ? "visible" : "hidden";
}

/** The marble tablet with the standings. It comes down from the sky, floats beside the great
    frame, and carries the page's text (`page`) with it wherever it goes. */
export function Tablet({ shown, calm, page, gold, reflections }: { shown: boolean; calm: boolean; page: RefObject<HTMLElement | null>; gold: THREE.Material; reflections: THREE.Texture }) {
  const { nodes } = useGLTF(MODEL, DRACO) as unknown as { nodes: Record<string, THREE.Mesh> };
  const dress = useStone(LIGHTS, reflections);
  const slab = useMemo(() => {
    const copy = dress(nodes.Tablet, 0, true);
    // It waits outside the picture; without this it would only be prepared when it comes.
    copy.traverse((o) => { o.frustumCulled = false; });
    return copy;
  }, [dress, nodes]);
  const group = useRef<THREE.Group>(null);
  const halo = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uAmount: { value: 0 } }), []);
  // 0 in the sky, 1 in its place. The first frames are drawn far away, so nothing stutters later.
  const state = useRef({ way: 0, wait: 0, frames: 0 });

  useFrame(({ camera, clock }, rawDt) => {
    const g = group.current, st = state.current;
    if (!g || !isShown(g.parent)) return;
    const dt = Math.min(rawDt, 0.05);
    st.frames += 1;
    st.wait = shown ? st.wait + dt : 0;
    if (calm) st.way = shown ? 1 : 0;
    else if (shown) { if (st.wait > 0.55) st.way = Math.min(1, st.way + dt / 1.15); }
    else st.way = Math.max(0, st.way - dt / 0.7);
    const landed = 1 - Math.pow(1 - st.way, 3);
    const height = shown ? 1 - landed : 1 - st.way * st.way * (3 - 2 * st.way);
    const float = calm ? 0 : Math.sin(clock.elapsedTime * 0.7) * 0.045 * landed;
    const [cx, cy, cz] = TABLET.center;
    g.position.set(cx, cy + height * TABLET.sky + float, cz);
    g.visible = st.way > 0 || st.frames < 4;
    if (halo.current) halo.current.uniforms.uAmount.value = landed * (1 + 1.6 * Math.max(0, 1 - Math.abs(st.way - 0.8) * 4));

    if (page.current) {
      // Where the eye sees the panel on the plane of the facade, which the page is drawn on.
      const { x: ex, y: ey, z: ez } = camera.position, near = ez / (ez - cz), unit = THEATRE.unit;
      const dx = (ex + (cx - ex) * near - cx) * unit, dy = -(ey + (g.position.y - ey) * near - cy) * unit;
      pinText(page.current, dx, dy, near, st.way > 0);
    }
  });

  return (
    <group ref={group} position={[TABLET.center[0], TABLET.center[1] + TABLET.sky, TABLET.center[2]]}>
      <primitive object={slab} />
      <mesh geometry={nodes.TabletGold.geometry} material={gold} frustumCulled={false} />
      <mesh geometry={nodes.TabletGrapes.geometry} frustumCulled={false}>
        <meshStandardMaterial color="#7a35c4" emissive="#3a1270" emissiveIntensity={0.7} roughness={0.22} envMap={reflections} envMapIntensity={0.9} />
      </mesh>
      {/* the light it arrives in */}
      <mesh position={[0, 0.3, -0.9]} renderOrder={3} frustumCulled={false}>
        <planeGeometry args={[17, 20]} />
        <shaderMaterial
          ref={halo}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          uniforms={uniforms}
          vertexShader={PLAIN_VERTEX}
          fragmentShader={/* glsl */ `
            uniform float uAmount; varying vec2 vUv; ${SAFE}
            void main() {
              vec2 p = abs((vUv - 0.5) * vec2(17.0, 20.0)) - vec2(4.1, 5.3);
              float d = length(max(p, 0.0)) + min(max(p.x, p.y), 0.0);
              float edge = smoothstep(4.2, 1.0, d);
              gl_FragColor = vec4(vec3(1.0, 0.62, 0.26) * exp(-max(d, 0.0) * 1.15) * edge * uAmount * 0.34, 1.0);
            }`}
        />
      </mesh>
    </group>
  );
}
