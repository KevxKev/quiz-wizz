"use client";

import { useEffect, useRef } from "react";

import { FLAME_FRAGMENT } from "@/components/olympus3d/glsl";
import { useMedia } from "@/components/host/WorldStage";

import css from "./Phone.module.css";

const VERTEX = `#version 300 es
in vec2 corner; out vec2 vUv;
void main() { vUv = corner * 0.5 + 0.5; gl_Position = vec4(corner, 0.0, 1.0); }`;
// The TV's own flame, plus the step from light to screen colour that the TV's effects do.
const FRAGMENT = `#version 300 es
precision highp float;
#define varying in
#define gl_FragColor light
#define main burn
vec4 light; out vec4 colour;
${FLAME_FRAGMENT}
#undef main
void main() {
  burn();
  vec3 c = pow(1.0 - exp(-max(light.rgb, 0.0) * 1.5), vec3(0.4545));
  colour = vec4(c, clamp(max(light.a, max(c.r, max(c.g, c.b))), 0.0, 1.0));
}`;
const NAMES = ["uTime", "uSeed", "uLit", "uReady", "uBurst", "uFete"] as const;
const FRAME_MS = 1000 / 32;

function kindle(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: "low-power" });
  const program = gl?.createProgram();
  if (!gl || !program) return null;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const at = NAMES.map((name) => gl.getUniformLocation(program, name));
  return (values: number[]) => {
    values.forEach((value, i) => gl.uniform1f(at[i], value));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}

/** The player's flame: the same fire as their brazier on the TV, blue at first, gold when ready.
    One small rectangle at 32 pictures a second, which stops when the page is hidden. */
export function PhoneFlame({ gold }: { gold: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const calm = useMedia("(prefers-reduced-motion: reduce)");
  const wish = useRef(gold);
  useEffect(() => { wish.current = gold; }, [gold]);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const draw = kindle(element);
    if (!draw) { element.dataset.plain = ""; return; } // CSS paints a flame instead
    let frame = 0, last = 0, lit = 0, ready = wish.current ? 1 : 0, burst = 0, was = wish.current;
    const ease = (from: number, to: number, speed: number, dt: number) => to + (from - to) * Math.exp(-speed * dt);
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < FRAME_MS - 4) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (wish.current !== was) { was = wish.current; if (was) burst = calm ? 0 : 1; }
      lit = calm ? 1 : ease(lit, 1, 2.2, dt);
      ready = calm ? Number(was) : ease(ready, was ? 1 : 0, 2.6, dt);
      burst = ease(burst, 0, 1.7, dt);
      draw([calm ? 3 : now / 1000, 4.2, lit, ready, burst, 0]);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [calm]);

  return <canvas ref={canvas} width={240} height={290} className={css.flame} data-gold={gold ? "" : undefined} aria-hidden />;
}
