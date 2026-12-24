import * as THREE from "three";

/** Runs a fragment shader once and keeps the result as a texture (cheaper than running it
    every frame). Its memory is freed with the WebGL context when the canvas unmounts; an
    effect must not dispose it, because React's development double-mount would blank it. */
export function paintTexture(gl: THREE.WebGLRenderer, width: number, height: number, fragmentShader: string) {
  const target = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const material = new THREE.ShaderMaterial({
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene().add(quad);
  const before = gl.getRenderTarget();
  gl.setRenderTarget(target);
  gl.render(scene, new THREE.Camera());
  gl.setRenderTarget(before);
  quad.geometry.dispose();
  material.dispose();
  return target;
}

/** Repeatable random numbers, so the sky is the same every night. */
export function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}
