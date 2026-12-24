import * as THREE from "three";

// One flight of the camera, from where it is to a place, without a single jolt:
// - the way and the direction of view are worked out beforehand and rounded off, so no corner is left;
// - time runs by how much the picture changes, moving and turning together, so neither is ever hurried;
// - a camera that is still moving when it gets a new destination takes its momentum along.

const SAMPLES = 240, ROUND = 20, PASSES = 3;
/** Turning by one radian changes the picture about as much as moving this far. */
const TURN_WEIGHT = 42;
/** How long the momentum of the last flight can still be felt, in seconds. */
const FADE = 0.45;

const { clamp } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);
const matrix = new THREE.Matrix4(), look = new THREE.Vector3(), turned = new THREE.Quaternion(), spun = new THREE.Quaternion();

/** How fast the camera was going: per second, the lens included. */
export type Momentum = { move: THREE.Vector3; /** Axis times radians. */ turn: THREE.Vector3; lens: [number, number, number] };
export const rest = (): Momentum => ({ move: new THREE.Vector3(), turn: new THREE.Vector3(), lens: [0, 0, 0] });

/** The turn from `a` to `b` as an axis times an angle. */
export function turnBetween(out: THREE.Vector3, a: THREE.Quaternion, b: THREE.Quaternion) {
  spun.copy(a).invert().premultiply(b);
  if (spun.w < 0) spun.set(-spun.x, -spun.y, -spun.z, -spun.w);
  const s = Math.hypot(spun.x, spun.y, spun.z);
  return out.set(spun.x, spun.y, spun.z).multiplyScalar(s < 1e-7 ? 2 : (2 * Math.atan2(s, spun.w)) / s);
}

/** Every value becomes the average of its neighbours; the two ends stay where they are. */
function roundOff(rows: number[][]) {
  let now = rows;
  for (let pass = 0; pass < PASSES; pass += 1) {
    now = now.map((row, i) => {
      const reach = Math.min(ROUND, i, now.length - 1 - i);
      return row.map((_, axis) => {
        let sum = 0;
        for (let j = i - reach; j <= i + reach; j += 1) sum += now[j][axis];
        return sum / (2 * reach + 1);
      });
    });
  }
  return now;
}

export type Flight = {
  at: THREE.Vector3[]; turns: THREE.Quaternion[];
  /** How much of the picture's change lies behind each sample, 0–1. */
  marks: number[]; total: number;
  /** Speed at the start, as a share of the whole flight per whole duration. */
  pace: number; carry: Momentum;
};

/** `sight`: what the camera looks at along the way. `first`, `last`: how it is turned at both ends. */
export function planFlight(path: THREE.Vector3[], sight: THREE.Vector3[], first: THREE.Quaternion, last: THREE.Quaternion | null): Flight {
  const way = new THREE.CatmullRomCurve3(path, false, "centripetal"), eye = new THREE.CatmullRomCurve3(sight, false, "centripetal");
  way.arcLengthDivisions = 600;
  const points: number[][] = [], views: number[][] = [], { smoothstep } = THREE.MathUtils;
  let before = first;
  for (let i = 0; i <= SAMPLES; i += 1) {
    const e = i / SAMPLES, t = way.getUtoTmapping(e, null as unknown as number), at = way.getPoint(t);
    const turn = new THREE.Quaternion().setFromRotationMatrix(matrix.lookAt(at, eye.getPoint(t, look), UP));
    turn.copy(turned.copy(first).slerp(turn, smoothstep(e, 0, 0.35)));
    if (last) turn.slerp(last, smoothstep(e, 0.65, 1));
    if (turn.dot(before) < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
    before = turn;
    points.push(at.toArray());
    views.push(turn.toArray());
  }
  const at = roundOff(points).map((p) => new THREE.Vector3(...p)), turns = roundOff(views).map((q) => new THREE.Quaternion(...q).normalize());
  // The panorama goes round at an even pace; elsewhere turning takes its time as well.
  const steps = at.slice(1).map((p, i) => Math.hypot(p.distanceTo(at[i]), last ? turns[i + 1].angleTo(turns[i]) * TURN_WEIGHT : 0));
  const marks = [0];
  for (const [step] of roundOff(steps.map((s) => [s]))) marks.push(marks[marks.length - 1] + step);
  const total = marks[SAMPLES];
  return { at, turns, marks: marks.map((m) => m / (total || 1)), total, pace: 0, carry: rest() };
}

const along = new THREE.Vector3();
/** Goes on as fast as the camera was moving; whatever does not fit the new direction fades out. */
export function takeAlong(flight: Flight, seconds: number, { move, turn, lens }: Momentum) {
  const { at, turns, marks, carry } = flight, n = 6; // the first few samples show where it goes
  along.copy(at[n]).sub(at[0]);
  const perShare = along.length() / (marks[n] || 1), speed = perShare > 0 ? along.normalize().dot(move) : 0;
  flight.pace = perShare > 0 ? clamp((speed * seconds) / perShare, 0, 2.2) : 0;
  const rate = flight.pace / seconds;
  carry.move.copy(move).addScaledVector(along, -perShare * rate);
  turnBetween(carry.turn, turns[0], turns[n]).multiplyScalar(-rate / (marks[n] || 1)).add(turn);
  carry.lens = [...lens];
}

/** Share of the flight that is over at `k` (0–1) of its time: starts at `pace`, ends at rest. */
export const passed = (k: number, pace: number) => k * k * k * (10 + k * (-15 + 6 * k)) + pace * k * (1 + k * k * (-6 + k * (8 - 3 * k)));

/** Where the camera is after the share `e` of the flight. */
export function flightAt({ at, turns, marks }: Flight, e: number, position: THREE.Vector3, turn: THREE.Quaternion) {
  let low = 0, high = marks.length - 1;
  while (high - low > 1) { const middle = (low + high) >> 1; if (marks[middle] <= e) low = middle; else high = middle; }
  const span = marks[high] - marks[low], k = span > 0 ? clamp((e - marks[low]) / span, 0, 1) : 1;
  position.lerpVectors(at[low], at[high], k);
  turn.copy(turned.copy(turns[low]).slerp(turns[high], k));
}

/** The momentum of the last flight, `t` seconds after it was given up. */
export function addCarry({ carry }: Flight, t: number, s: { at: THREE.Vector3; turn: THREE.Quaternion; fov: number; x: number; y: number }) {
  const left = t * Math.exp(-t / FADE);
  if (left < 1e-5) return;
  s.at.addScaledVector(carry.move, left);
  const angle = carry.turn.length();
  if (angle > 1e-6) s.turn.premultiply(spun.setFromAxisAngle(along.copy(carry.turn).divideScalar(angle), angle * left));
  s.fov += carry.lens[0] * left;
  s.x += carry.lens[1] * left;
  s.y += carry.lens[2] * left;
}
