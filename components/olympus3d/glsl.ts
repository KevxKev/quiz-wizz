// Never give pow() a negative base: with anti-aliasing, vUv runs slightly outside 0–1 at a
// quad's edge, and one invalid pixel makes the bloom turn the whole picture black.
// Use sat() and sq() instead.
export const SAFE = /* glsl */ `
  float sat(float x) { return clamp(x, 0.0, 1.0); }
  float sq(float x) { return x * x; }
`;

export const NOISE = /* glsl */ `
  ${SAFE}
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p, int octaves) {
    float v = 0.0, a = 0.5;
    mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < octaves; i++) { v += a * vnoise(p); p = r * p * 2.03 + 17.1; a *= 0.5; }
    return v;
  }
`;

/** Quad that always faces the camera, positioned by the mesh's own origin. */
export const BILLBOARD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vec2 s = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
    c.xy += position.xy * s;
    gl_Position = projectionMatrix * c;
  }
`;

export const PLAIN_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

/** A player's flame, blue or gold, on a quad. The phones draw the same one (PhoneFlame.tsx). */
export const FLAME_FRAGMENT = /* glsl */ `
  uniform float uTime, uSeed, uLit, uReady, uBurst, uFete; varying vec2 vUv;
  ${NOISE}
  void main() {
    vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y);
    float t = uTime * (0.95 + uReady * 0.25) + uSeed;
    float height = uLit * (0.74 + uReady * 0.16 + uBurst * 0.25);
    float y = (p.y - 0.07) / max(height, 0.02);
    float sway = (fbm(vec2(p.x * 1.2 + uSeed, p.y * 2.0 - t * 1.4), 3) - 0.46) * 1.0 * smoothstep(0.0, 0.9, y);
    float x = p.x + sway;
    float tongues = fbm(vec2(x * 3.2 + uSeed, p.y * 2.7 - t * 2.1), 4);
    float width = 0.50 * pow(max(0.0, 1.0 - y), 0.72) * smoothstep(-0.10, 0.20, y) * (0.55 + 0.9 * tongues);
    float body = smoothstep(width, width * 0.15, abs(x)) * step(0.0, 1.0 - y);
    float heat = body * (1.12 - y * 0.75) * (0.62 + tongues * 0.85);
    vec3 coolC = mix(vec3(0.02, 0.10, 0.95), vec3(0.08, 0.46, 1.45), smoothstep(0.15, 0.62, heat));
    coolC = mix(coolC, vec3(0.75, 1.40, 2.2), smoothstep(0.62, 1.12, heat));
    vec3 warmC = mix(vec3(0.95, 0.16, 0.02), vec3(1.5, 0.66, 0.12), smoothstep(0.15, 0.58, heat));
    warmC = mix(warmC, vec3(2.3, 1.75, 0.95), smoothstep(0.6, 1.1, heat));
    warmC = mix(warmC, vec3(1.15, 0.24, 1.9), uFete * smoothstep(0.95, 0.2, heat) * smoothstep(0.1, 0.8, y) * 0.9);
    float a = smoothstep(0.02, 0.45, heat) * smoothstep(0.02, 0.3, uLit);
    gl_FragColor = vec4(mix(coolC, warmC, uReady) * a * (1.15 + uBurst), a * 0.55);
  }`;
