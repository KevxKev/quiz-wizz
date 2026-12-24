import * as THREE from "three";

import { REALM, type Spot, type Vec3 } from "./layout";

// Two islands have one place in the main menu and another in the Summoning and the lobby. Nobody may
// see them change it. So nothing here goes by the clock: before anything moves, it is worked out what
// the camera can see of a place, past the edges of the picture and the marble of the Divine Gate, and
// also through its open doors.

const boxes = (all: number[][]) => all.map(([x0, x1, y0, y1, z0, z1]) => new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)).translate(new THREE.Vector3(...REALM.gate.at)));
/** The gate's marble in its own measure, from build_gateway.py: x, y and z, each from and to. */
const MARBLE = boxes([
  [4.6, 12.2, 1.2, 16.8, -2.6, 0], [-12.2, -4.6, 1.2, 16.8, -2.6, 0], // the piers beside the doors
  [-4.7, 4.7, 14.7, 16.8, -2.6, 0], [-12.6, 12.6, 16.8, 20, -2.8, 3.7], [-9, 9, 20, 22.3, -2.8, 3.5], // what lies above them
  [12.1, 19.2, 1.2, 10.5, -1.9, -0.5], [-19.2, -12.1, 1.2, 10.5, -1.9, -0.5], // the wings
  [-20.5, 20.5, -1, 1.2, -5.4, 6], // the steps
]);
/** Its doors, while they stand wide open. */
const DOORS = [...MARBLE, ...boxes([[3.95, 4.65, 1.2, 14.7, -4.9, -0.5], [-4.65, -3.95, 1.2, 14.7, -4.9, -0.5]])];

/** Points all over an island at `spot`: `radius`, and how far it reaches down and up. */
function outline({ at, turn, scale }: Spot, radius: number, down: number, up: number) {
  const points: THREE.Vector3[] = [], place = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3().setScalar(scale));
  for (let level = 0; level < 6; level += 1) {
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * Math.PI * 2;
      points.push(new THREE.Vector3(Math.sin(angle) * radius, down + ((up - down) * level) / 5, Math.cos(angle) * radius).applyMatrix4(place));
    }
  }
  return points;
}

const ray = new THREE.Ray(), hit = new THREE.Vector3();
/** Of 48 points, this many may be in sight: the corners of an island are air. */
const AIR = 3;
/** Can the camera see nothing of it? */
function unseen(points: THREE.Vector3[], camera: THREE.Camera, walls: THREE.Box3[], air = AIR) {
  const sight = camera.userData.sight as THREE.Frustum | undefined;
  if (!sight) return false;
  let seen = 0;
  for (const point of points) {
    if (!sight.containsPoint(point)) continue;
    const far = ray.origin.copy(camera.position).distanceTo(point);
    ray.direction.subVectors(point, camera.position).divideScalar(far);
    if (!walls.some((box) => ray.intersectBox(box, hit) && hit.distanceTo(camera.position) < far) && (seen += 1) > air) return false;
  }
  return true;
}

/** A place for an island. `eases`: how far from it the island still is when it appears; what one then
    sees is only how it comes to rest. */
export type Berth = { spot: Spot; eases: Vec3; points: THREE.Vector3[] };
export function berth(spot: Spot, size: [radius: number, down: number, up: number], eases: Vec3 = [0, 0, 0]): Berth {
  return { spot, eases, points: outline(spot, ...size) };
}
/** Is an island there, and how far has it settled (0–1)? */
export type Stay = { here: boolean | undefined; settled: number };
export const noStay = (): Stay => ({ here: undefined, settled: 1 });
const SETTLE_SECONDS = 5;

/** An island leaves a place, or appears at it, only while the camera cannot see that place.
    `doors`: the gate stands open, and its doors hide something, too. On the way out they are closing. */
export function comeOrGo({ points }: Berth, stay: Stay, wanted: boolean, camera: THREE.Camera, doors: boolean, dt: number, calm: boolean) {
  stay.settled = Math.min(1, stay.settled + dt / SETTLE_SECONDS);
  if (stay.here === wanted) return;
  if (stay.here === undefined || calm || !camera.userData.flying) Object.assign(stay, { here: wanted, settled: 1 });
  else if (unseen(points, camera, doors ? DOORS : MARBLE)) Object.assign(stay, { here: wanted, settled: 0 });
}
export function putAt(group: THREE.Object3D, { spot: { at, turn, scale }, eases }: Berth, { settled }: Stay) {
  const left = Math.pow(1 - settled, 3);
  group.position.set(at[0] + eases[0] * left, at[1] + eases[1] * left, at[2] + eases[2] * left);
  group.rotation.y = turn;
  group.scale.setScalar(scale);
}

/** The great temple hides what is behind it, up to its cornice. */
const TEMPLE = new THREE.Box3(new THREE.Vector3(-7.6, 8, -57), new THREE.Vector3(7.6, 23, -41));
const figure = Array.from({ length: 12 }, () => new THREE.Vector3());
/** Can the camera see nothing of somebody who stands at `feet`, `tall` and `wide` with both arms out? */
export function hides(feet: THREE.Vector3, tall: number, wide: number, camera: THREE.Camera, doors: boolean) {
  figure.forEach((point, i) => {
    const angle = (i % 4) * Math.PI / 2;
    point.set(feet.x + Math.sin(angle) * wide / 2, feet.y + (tall * Math.floor(i / 4)) / 2, feet.z + Math.cos(angle) * wide / 2);
  });
  return unseen(figure, camera, doors ? [...DOORS, TEMPLE] : [...MARBLE, TEMPLE], 0);
}
