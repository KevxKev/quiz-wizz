"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";

import { cameraIsAt } from "@/lib/camera-place";
import { serverNow } from "@/lib/server-clock";

import { CAMERA, ceremonyFor, FLIGHTS, FRAMINGS, HALL_FRAMINGS, LIBRARY_STOPS, LIGHT, OPENING, REALM, STOPS, THEATRE, WORTHY, type Destination, type Framing, type LibraryView, type RealmView, type Spot, type Stop, type Vec3 } from "./layout";
import { NOISE } from "./glsl";
import { addCarry, flightAt, passed as flown, planFlight, rest, takeAlong, turnBetween, type Flight, type Momentum } from "./flight";

/** Where the camera belongs. The opening runs on the database clock, so it ends exactly when
    the first question begins, whatever happens to the frame rate. */
export type Show =
  /** The way there: main menu, gates and altar. `open`: the gate in front of the camera opens.
      `focus`: the highlighted destination. `charging`: a room is being created.
      `aerial`: the game opens with a flight round Olympus; `hurry`: no patience for it. */
  | { place: "realm"; view: RealmView; open?: boolean; focus?: Destination | null; charging?: boolean; aerial?: boolean; hurry?: boolean }
  /** The Library of the Muses behind the treasury's doors: among the shelves, or at the writing desk. */
  | { place: "library"; view: LibraryView }
  /** The lobby. `aerial`: after a game, once round Olympus before the camera lands there. */
  | { place: "sanctuary"; aerial?: boolean; hurry?: boolean }
  | { place: "opening"; startsAt: number; endsAt: number }
  /** `since`: when this part of the round began, on the database clock. */
  | { place: "theatre"; view: "question" | "reveal" | "worthy"; since: number }
  /** The results. `since`: when the last round ended. */
  | { place: "hall"; since: number; players: number };

/** What is around the camera right now. */
export type Place = "sanctuary" | "theatre" | "hall";
export const placeOf = (show: Show): Place => (show.place === "opening" || show.place === "realm" || show.place === "library" ? "sanctuary" : show.place);

/** Position, direction and lens. The lens shifts instead of the camera turning, so columns
    stay upright; the shift is in fractions of the picture. */
type Shot = { at: THREE.Vector3; turn: THREE.Quaternion; fov: number; x: number; y: number };
const shot = (): Shot => ({ at: new THREE.Vector3(), turn: new THREE.Quaternion(), fov: 40, x: 0, y: 0 });

const { lerp, smoothstep, smootherstep, degToRad, radToDeg } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);
const matrix = new THREE.Matrix4();
const target = new THREE.Vector3();
const turning = new THREE.Quaternion();
/** Turns from `a` (k = 0) to `b` (1). `out` may be either of them; Three.js's own function then
    returns `a`, whatever k is. */
const mixTurn = (out: THREE.Quaternion, a: THREE.Quaternion, b: THREE.Quaternion, k: number) => out.copy(turning.copy(a).slerp(b, k));

function aim(s: Shot, x: number, y: number, z: number) {
  s.turn.setFromRotationMatrix(matrix.lookAt(s.at, target.set(x, y, z), UP));
}

/** The lobby: comes round the side of the temple, then drifts almost imperceptibly. */
function sanctuaryShot(s: Shot, travelled: number, t: number, w: number, h: number, calm: boolean) {
  const p = calm ? 1 : Math.min(1, travelled / CAMERA.arrival.seconds);
  const e = 1 - Math.pow(1 - p * p * (3 - 2 * p), 1.5); // eases in, then settles slowly
  const drift = calm ? 0 : e;
  const { angle, radius, height, pivot } = CAMERA.arrival, [hx, hy, hz] = CAMERA.home;
  const around = degToRad(angle) * (1 - e);
  const away = lerp(radius, hz - pivot[2], e);
  s.at.set(
    hx + Math.sin(around) * away + Math.sin(t * 0.09) * 1.15 * drift,
    lerp(height, hy, e) + Math.sin(t * 0.067 + 1) * 0.25 * drift,
    pivot[2] + Math.cos(around) * away + Math.sin(t * 0.05) * 0.9 * drift,
  );
  aim(s, lerp(pivot[0], s.at.x * 0.25, e), lerp(pivot[1], s.at.y, e), lerp(pivot[2], -60, e));
  // On squarer screens, widen the view so the temple keeps clear of the join column.
  const widen = Math.max(1, CAMERA.designAspect / (w / h));
  s.fov = radToDeg(2 * Math.atan(Math.tan(degToRad(CAMERA.fov / 2)) * widen));
  s.x = 0.5 - CAMERA.axisX;
  s.y = 0.5 - CAMERA.eyeY;
  return smoothstep(p, 0.76, 0.88); // how far the stair faces us
}

/** Up the stair and through the doorway; k runs from 0 to 1. */
const CLIMB = new THREE.CatmullRomCurve3([
  new THREE.Vector3(...CAMERA.home), new THREE.Vector3(0, 6.2, 16), new THREE.Vector3(0, 7.6, 1),
  new THREE.Vector3(0, 11.2, -15), new THREE.Vector3(0, 13.2, -28), new THREE.Vector3(0, 13.6, -39.4),
]);
function climbShot(s: Shot, k: number) {
  CLIMB.getPointAt(Math.min(1, k * k * (1.7 - 0.7 * k)), s.at);
  aim(s, 0, lerp(s.at.y, 14, smoothstep(k, 0, 0.6)), -70);
  s.fov = lerp(CAMERA.fov, 50, smoothstep(k, 0.4, 1));
  const centred = 1 - smoothstep(k, 0, 0.6);
  s.x = (0.5 - CAMERA.axisX) * centred;
  s.y = (0.5 - CAMERA.eyeY) * centred;
}

/** A stop on the way to Olympus. `glance`: how far the eye turns to the highlighted destination. */
const spin = new THREE.Euler();
const placed = new THREE.Vector3();
const seen = new THREE.Vector3();
const isInner = (view: string): view is LibraryView => view in LIBRARY_STOPS;
function realmShot(s: Shot, view: RealmView | LibraryView, t: number, w: number, h: number, calm: boolean, glance: THREE.Vector3) {
  const stop: Stop = isInner(view) ? LIBRARY_STOPS[view] : STOPS[view], anchor: Spot | null = view === "gate" ? REALM.gate : view === "vault" || isInner(view) ? REALM.vault : null;
  const put = (out: THREE.Vector3, [x, y, z]: Vec3) => {
    out.set(x, y, z);
    if (anchor) out.multiplyScalar(anchor.scale).applyEuler(spin.set(0, anchor.turn, 0)).add(placed.set(...anchor.at));
    return out;
  };
  const breath = calm ? 0 : stop.drift * (anchor?.scale ?? 1);
  put(s.at, stop.eye);
  s.at.x += Math.sin(t * 0.1) * breath;
  s.at.y += Math.sin(t * 0.073 + 1) * breath * 0.35;
  put(seen, stop.look).add(glance);
  aim(s, seen.x, seen.y, seen.z);
  const widen = Math.max(1, CAMERA.designAspect / (w / h));
  s.fov = radToDeg(2 * Math.atan(Math.tan(degToRad(stop.fov / 2)) * widen));
  s.x = 0.5 - stop.x;
  s.y = 0.5 - stop.y;
}

/** A flight between two stops: along a curve that never cuts through marble. */
type Stage = RealmView | LibraryView | "lobby";
type Tour = { k: number; seconds: number; flight: Flight; end: THREE.Vector3; panorama?: boolean; /** Down from the stars to the lobby. */ descent?: boolean; /** Round Olympus to the lobby: the view of the stars it begins with. */ stars?: Shot };
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const vault = new THREE.Matrix4().compose(v(...REALM.vault.at), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, REALM.vault.turn, 0)), v(1, 1, 1).multiplyScalar(REALM.vault.scale));
const vaultBack = vault.clone().invert();
const hereInVault = new THREE.Vector3();
/** In the measure of the treasury: is this behind its doors? */
const behindDoors = (at: THREE.Vector3, before = 3) => { const p = hereInVault.copy(at).applyMatrix4(vaultBack); return Math.abs(p.x) < 21 && p.z < before && p.z > -50 && p.y < 28 && p.y > -4; };
/** The way through the golden doors and along the nave: where, and what one looks at. */
const NAVE: [Vec3, Vec3][] = [[[0, 7.2, 38], [0, 8, -8]], [[0, 6.9, 18], [0, 7.6, -24]], [[0, 6.4, 4], [0, 7.2, -34]], [[0, 6, -9], [0, 6.8, -36]], [[0, 5.8, -18.5], [-0.8, 6.4, -38]]];
/** From the nave or the shelves round the scroll cases to the desk. */
const AISLE: [Vec3, Vec3][] = [[[-1.6, 5.6, -26.7], [-9, 5.6, -36]], [[-6.7, 5.4, -31.2], [-16, 5.3, -26.5]], [[-9.5, 5.25, -29.5], [-16.4, 5.2, -24.6]]];
const inVault = (at: Vec3) => v(...at).applyMatrix4(vault);
const depth = (at: THREE.Vector3) => hereInVault.copy(at).applyMatrix4(vaultBack).z;

function planTour(from: Shot, goal: Shot, to: Stage, last: Stage | null, momentum: Momentum): Tour {
  const path = [from.at.clone()], sight = [v(0, 0, -45).applyQuaternion(from.turn).add(from.at)];
  const via = (at: THREE.Vector3, look: THREE.Vector3) => { path.push(at); sight.push(look); };
  const walk = (stops: [Vec3, Vec3][]) => { for (const [at, look] of stops) via(inVault(at), inVault(look)); };
  const { gate, altar } = REALM, axis = gate.at[1] + 6.4;
  // Already on the way somewhere else: go on for a moment, then turn.
  if (momentum.move.length() > 3) via(momentum.move.clone().multiplyScalar(0.4).add(from.at), momentum.move.clone().multiplyScalar(0.4).add(sight[0]));
  const within = behindDoors(from.at), enters = isInner(to), z = depth(from.at);
  // Out of the library one goes backwards: from outside, that is how one looks at Olympus anyway.
  if (within && !enters) {
    if (last === "desk") walk([...AISLE].reverse());
    walk([...NAVE].reverse().filter(([at]) => at[2] > z + 4 && (to !== "vault" || at[2] < 30)));
  }
  const start = path[path.length - 1];
  if (!within && start.y > 26 && start.x > 14 && start.z < 40) via(v(134, 36, 30), v(0, 0, 0)); // still behind the temple: go on round it
  const outside = start.z > gate.at[2] - 2 || Math.abs(start.x) > 14;
  if (enters) {
    if (within && last === "desk") walk([...AISLE].reverse());
    else walk(NAVE.filter(([at]) => at[2] < (within ? z : depth(start)) - 4));
    if (to === "desk") walk(AISLE);
  } else if (to === "altar" || (to === "lobby" && last !== "menu")) {
    // From the side, one wide bend out in front of the gate, looking through it from early on.
    const { x, y, z } = start, aside = outside && Math.abs(x) > 14;
    if (aside && (Math.abs(x) > 40 || z < gate.at[2] + 14)) via(v(x * 0.63, lerp(y, axis, 0.46), gate.at[2] + 48), v(x * 0.22, axis + 3.6, gate.at[2] - 48));
    if (aside) via(v(x * 0.17, axis + 2.6, gate.at[2] + 34), v(x * 0.04, axis + 1.6, gate.at[2] - 48));
    if (outside && z > gate.at[2] + 12 || aside) via(v(0, axis + 0.6, gate.at[2] + 10), v(0, axis + 2.6, gate.at[2] - 58));
    if (to === "lobby") {
      if (z > altar.at[2] + 14) via(v(0, altar.at[1] + 12.5, altar.at[2] + 8), v(0, 6, -20));
      via(v(0, altar.at[1] + 16, altar.at[2] - 10), v(0, 8, -45));
    }
  } else if (to === "menu" || to === "gate") {
    const inner = last === "altar" || last === "lobby";
    if (inner && start.z < gate.at[2] - 4) via(v(0, axis, gate.at[2] + 14), v(0, axis, gate.at[2]));
    if (last === "menu" && to === "gate") via(v(-34, 12, gate.at[2] + 54), v(-12, -2, gate.at[2] - 28));
    else if (inner || last === "gate") via(v(-36, 9, gate.at[2] + 34), v(-6, 0, gate.at[2] - 14));
  }
  path.push(goal.at.clone());
  sight.push(v(0, 0, -45).applyQuaternion(goal.turn).add(goal.at));
  const flight = planFlight(path, sight, from.turn, goal.turn);
  // Between the shelves and the desk one goes often: that is a turn and a few steps, no journey.
  const [least, most] = within && enters ? [1.3, 1.7] : [2.2, enters || within ? 4.8 : to === "vault" || to === "harbour" ? 2.7 : to === "lobby" ? 4.6 : 5.2];
  const seconds = THREE.MathUtils.clamp(1.8 + flight.total / 36, least, most);
  takeAlong(flight, seconds, momentum);
  return { k: 0, end: goal.at.clone(), flight, seconds };
}
/** From the stars, which every place of Olympus shares, down to the lobby. */
function planDescent(from: Shot, goal: Shot): Tour {
  const ahead = (s: Shot) => v(0, 0, -45).applyQuaternion(s.turn).add(s.at);
  return { k: 0, end: goal.at.clone(), flight: planFlight([from.at.clone(), goal.at.clone()], [ahead(from), ahead(goal)], from.turn, goal.turn), seconds: 3, descent: true };
}
const onWay = shot();
/** `now` holds the goal as it is this moment; it becomes the place on the way there. */
function followTour(now: Shot, from: Shot, tour: Tour) {
  const { k, flight } = tour;
  const e = tour.panorama ? 1 - Math.pow(1 - k * k * (3 - 2 * k), 1.35) : flown(k, flight.pace);
  flightAt(flight, e, onWay.at, onWay.turn);
  // The way ends at the goal as it was planned; the camera's breathing has moved it since.
  const home = smootherstep(e, 0.5, 1);
  now.at.sub(tour.end).multiplyScalar(home).add(onWay.at);
  mixTurn(now.turn, onWay.turn, now.turn, home);
  now.fov = lerp(from.fov, now.fov, e);
  now.x = lerp(from.x, now.x, e);
  now.y = lerp(from.y, now.y, e);
  if (tour.stars) {
    // The camera looks round among the stars first and only then lowers its eyes to Olympus.
    const { stars } = tour, t = k * tour.seconds, down = smootherstep(t, 0.2, 4.2);
    mixTurn(now.turn, stars.turn, now.turn, smootherstep(t, 0, 3.6));
    now.fov = lerp(stars.fov, now.fov, down);
    now.x = lerp(stars.x, now.x, down);
    now.y = lerp(stars.y, now.y, down);
  }
  if (!tour.panorama) addCarry(flight, k * tour.seconds, now);
}

/** The game opens: once round the whole of Olympus, from high behind the temple beside the
    dancers' islet, past the vault, the altar and the Divine Gate, to the main menu. */
const PANORAMA: { at: Vec3; look: Vec3 }[] = [
  { at: [75, 29, -165], look: [8, 14, -60] }, { at: [127, 34, -98], look: [4, 11, -46] }, { at: [139, 38, -8], look: [14, 4, -22] },
  { at: [112, 38, 78], look: [4, 0, 6] }, { at: [38, 34, 134], look: [-8, 0, 0] },
];
/** How quickly the eye follows the highlighted destination of the main menu. */
const GLANCE = 3.4;
const PANORAMA_SECONDS = 15, PANORAMA_TURN = 0.33;
const through = new THREE.Matrix4();
let panoramaShown = false; // once each time the game is opened
function planPanorama(from: Shot, goal: Shot): Tour {
  const [first] = PANORAMA;
  from.at.set(...first.at);
  aim(from, ...first.look);
  from.fov = 40;
  from.x = -0.06;
  from.y = 0;
  const path = [...PANORAMA.map(({ at }) => v(...at)), goal.at.clone()], sight = [...PANORAMA.map(({ look }) => v(...look)), v(-13, 3, -40)];
  return { k: 0, end: goal.at.clone(), flight: planFlight(path, sight, from.turn, null), panorama: true, seconds: PANORAMA_SECONDS };
}

/** After a game: the same way, but over the Divine Gate and the altar down to the lobby. `from` is
    the view of the stars; it becomes the first point of the way, since all places share the sky. */
function planReturn(from: Shot, goal: Shot): Tour {
  const stars: Shot = { ...from, at: from.at.clone(), turn: from.turn.clone() }, [, ...round] = PANORAMA;
  from.at.set(...round[0].at);
  aim(from, ...round[0].look);
  from.fov = 40;
  from.x = -0.06;
  from.y = 0;
  const path = [...round.map(({ at }) => v(...at)), v(13, 22, 84), goal.at.clone()];
  const sight = [...round.map(({ look }) => v(...look)), v(0, 9, -30), v(0, 0, -45).applyQuaternion(goal.turn).add(goal.at)];
  return { k: 0, end: goal.at.clone(), flight: planFlight(path, sight, from.turn, null), panorama: true, seconds: PANORAMA_SECONDS, stars };
}
/** So long the return shows nothing but stars: whoever has no patience goes straight down. */
const ONLY_STARS = 1.2;

const copyFraming = (f: Framing): Framing => ({ ...f, eye: [...f.eye] });
function mixFraming(out: Framing, a: Framing, b: Framing, k: number) {
  out.zoom = lerp(a.zoom, b.zoom, k);
  // The page point at the centre: mixed so that the picture glides in a straight line.
  const wa = (1 - k) * a.zoom, wb = k * b.zoom;
  out.x = (a.x * wa + b.x * wb) / (wa + wb);
  out.y = (a.y * wa + b.y * wb) / (wa + wb);
  for (let i = 0; i < 3; i += 1) out.eye[i] = lerp(a.eye[i], b.eye[i], k);
}

/** Moves `now` from where it was (`from`) to what this part of the round shows. */
const goal = copyFraming(FRAMINGS.question);
const party = copyFraming(FRAMINGS.party);
function followRound(now: Framing, from: Framing, view: "question" | "reveal" | "worthy", passed: number, calm: boolean) {
  if (view !== "worthy") {
    // The right answer lights up first, then the camera makes room for the standings.
    const k = calm ? 1 : view === "reveal" ? smootherstep(passed, 0.4, 1.9) : smootherstep(passed, 0, 1);
    mixFraming(now, from, FRAMINGS[view], k);
    return;
  }
  const { party: hold, approach } = WORTHY;
  party.zoom = FRAMINGS.party.zoom * (calm ? 1 : 1 + 0.014 * Math.max(0, Math.min(hold, passed)));
  mixFraming(goal, party, FRAMINGS.film, calm ? Number(passed >= hold) : smootherstep(passed, hold, hold + approach));
  mixFraming(now, from, goal, calm ? 1 : 1 - Math.pow(1 - smoothstep(passed, 0, 1), 1.6));
}

/** The victory ceremony: down from the stars, close to each block while its drum roll lasts, and
    back until everything can be read. */
const nearer = copyFraming(FRAMINGS.question);
function followCeremony(now: Framing, players: number, passed: number, calm: boolean) {
  const { stars, afar, third, second, champion, rest } = HALL_FRAMINGS, plan = ceremonyFor(players);
  const t = calm ? 999 : passed;
  Object.assign(now, copyFraming(stars));
  /** Each move starts from wherever the ones before it have got to. */
  const move = (to: Framing, start: number, seconds: number) => {
    const k = smootherstep(t, start, start + seconds);
    if (k === 0) return;
    mixFraming(nearer, now, to, k);
    Object.assign(now, copyFraming(nearer));
  };
  move(players ? afar : rest, FLIGHTS.rise, players ? 2.4 : 3.2);
  if (!players) return;
  if (players > 2) move(third, plan.third.roll - 0.7, 2.3);
  if (players > 1) move(second, plan.second.roll - 0.9, 2.3);
  move(champion, plan.first.roll - 0.9, 3.4);
  move(rest, plan.tablets - 0.5, 2.4);
}

/** Inside the theatre: from the entrance (0) to the seat of honour (1). There the lens is
    tied to the plane of the facade: what `f` shows of it stays put on screen, so page text and
    video stay on it, while everything in front of and behind it drifts. */
function theatreShot(s: Shot, sweep: number, f: Framing, t: number, w: number, h: number, calm: boolean) {
  const e = smootherstep(sweep, 0, 1); // lingers at the entrance, then settles
  const drift = calm ? 0 : smoothstep(sweep, 0.7, 1);
  const { entrance, unit } = THEATRE, { eye } = f;
  s.at.set(
    lerp(entrance.at[0], eye[0], e) + Math.sin(t * 0.11) * 0.55 * drift,
    lerp(entrance.at[1], eye[1], e) + Math.sin(t * 0.083 + 1) * 0.22 * drift,
    lerp(entrance.at[2], eye[2], e) + Math.sin(t * 0.06) * 0.6 * drift,
  );
  s.turn.identity();
  const u = Math.min(w / 1600, h / 900);
  const half = h / (unit * u * f.zoom) / 2; // half the height of the facade that fits on this screen
  const wide = lerp(entrance.wide, 1, smoothstep(sweep, 0, 0.85)); // first show the seats all around
  const tan = (wide * half) / lerp(eye[2], s.at.z, smoothstep(e, 0.98, 1));
  s.fov = radToDeg(2 * Math.atan(tan));
  const perUnit = 1 / (2 * tan * s.at.z); // screen heights per unit on the facade
  s.x = (((f.x - 800) / unit - s.at.x) * perUnit * h) / w;
  s.y = (s.at.y - lerp(entrance.middle, THEATRE.middle + (450 - f.y) / unit, e)) * perUnit;
}

type Drawn = { drawn: string };
/** Puts the page's board on the facade. */
function pinBoard(page: HTMLElement, { zoom, x, y }: Framing, u: number, last: Drawn) {
  const still = zoom === 1 && x === 800 && y === 450; // no transform: the crispest text
  const transform = still ? "none" : `scale(${zoom.toFixed(5)}) translate(${((800 - x) * u).toFixed(3)}px, ${((450 - y) * u).toFixed(3)}px)`;
  // While it moves, the browser slides a picture of the board; at rest it draws it afresh, sharp.
  if (transform !== last.drawn || page.style.transform === "") {
    last.drawn = transform;
    page.style.willChange = "transform";
    page.style.transform = transform;
  } else if (page.style.willChange !== "auto") page.style.willChange = "auto";
}

export function CameraRig({ show, calm, begun, round, inner, stride, board, onPlace, onRest }: { show: Show; calm: boolean; /** The islands round the sanctuary are there, for a flight past them. */ round: boolean; /** The library is prepared; until then the camera waits in front of its doors. */ inner: boolean; /** The picture is visible: flights may begin. */ begun: boolean; /** The gods move with every so many pictures. */ stride: number; board: RefObject<HTMLElement | null>; onPlace: (place: Place) => void; /** In the library: nothing moves but the flames. */ onRest: (resting: boolean) => void }) {
  const size = useThree((s) => s.size);
  const veil = useRef<THREE.ShaderMaterial>(null);
  const curtain = useRef<THREE.Mesh>(null);
  const uniforms = useMemo(() => ({ uAmount: { value: 0 }, uGold: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1.78 } }), []);
  const frame = useRef({ now: copyFraming(FRAMINGS.question), from: copyFraming(FRAMINGS.question), view: "question", since: 0, seen: false, drawn: "" });
  const state = useRef({
    now: shot(), from: shot(), travelled: CAMERA.arrival.seconds * CAMERA.arrival.from, sweep: 1, cut: 0, place: show.place, blend: false,
    where: placeOf(show),
    /** The flight out of the last place, 0–1, and where it goes; the opening waits for it. */
    flight: 1, /** Up to the stars, or into the clouds. */ stars: false, /** The next place is seen from the stars first. */ falling: false, skip: 1, since: 0,
    /** Where the camera stands outside the temple, and its flight there. */
    stage: null as Stage | null, tour: null as Tour | null, /** How fast the panorama passes; more than 1 when someone does not want to wait. */ pace: 1, glance: new THREE.Vector3(), glancing: new THREE.Vector3(), moon: 0, moonFrom: 0, still: 0, resting: false,
    /** How the camera is moving, and where it was one picture ago. */
    momentum: rest(), before: shot(), beat: 1 / 60,
  });

  useFrame(({ clock, camera, scene }, dt) => {
    const cam = camera as THREE.PerspectiveCamera;
    const st = state.current, { now, from } = st, fr = frame.current;
    const t = clock.elapsedTime, { width: w, height: h } = size;
    // Slow frames (shaders compiling) count little, and small differences between frames not at all.
    const step = st.beat = lerp(st.beat, Math.min(dt, 1 / 30), 0.15);

    if (st.place !== show.place) {
      st.place = show.place;
      const next = placeOf(show), far = st.where !== next;
      // From the theatre and the hall every way leads over the stars; elsewhere clouds close over the change.
      const over = far && !calm && st.where !== "sanctuary";
      const near = now.at.z < 72 && Math.abs(now.at.x) < 16 && !behindDoors(now.at);
      const straight = show.place === "opening" && st.where === "sanctuary" && !calm && near;
      const flies = over || (far && t > 0.5) || (show.place === "opening" && st.where === "sanctuary" && !straight && t > 0.5);
      st.flight = flies ? 0 : 1;
      st.stars = over;
      st.falling = false;
      fr.from = copyFraming(fr.now);
      if (far) cam.userData.arrived = 0;
      if (far) st.travelled = CAMERA.arrival.seconds;
      st.blend = straight;
      from.at.copy(now.at); from.turn.copy(now.turn); from.fov = now.fov; from.x = now.x; from.y = now.y;
    }

    let where: Place = placeOf(show), light = 0, mist = 0;
    const u = Math.min(w / 1600, h / 900);
    const flying = st.flight < 1;
    if (flying) {
      where = st.where;
      st.flight = Math.min(1, st.flight + step / (st.stars ? FLIGHTS.rise : FLIGHTS.clouds));
      if (st.stars) {
        // All places share the sky, so among the stars one can become the other unseen.
        mixFraming(fr.now, fr.from, HALL_FRAMINGS.stars, smootherstep(st.flight, 0, 1));
        theatreShot(now, 1, fr.now, t, w, h, calm);
        if (board.current) pinBoard(board.current, fr.now, u, fr);
        st.falling = true;
      } else {
        mist = smoothstep(st.flight, 0, 1);
        if (st.flight >= 1) st.cut = 1; // and they part again over the next place
      }
    } else if (show.place === "sanctuary" || show.place === "realm" || show.place === "library") {
      const stage: Stage = show.place === "realm" ? show.view : show.place === "library" ? (inner ? show.view : "vault") : "lobby", { glance } = st, realm = show.place === "realm" ? show : null;
      const sign = realm?.view === "menu" && realm.focus && !calm ? REALM.signs[realm.focus] : null;
      // The eye swings over to the highlighted place like a weight on a spring.
      seen.set(sign ? (sign[0] + 19) * 0.07 : 0, sign ? (sign[1] - 6) * 0.05 : 0, 0).sub(glance).multiplyScalar(GLANCE * GLANCE);
      st.glancing.addScaledVector(seen.addScaledVector(st.glancing, -2 * GLANCE), step);
      glance.addScaledVector(st.glancing, step);
      const look = () => {
        if (stage !== "lobby") realmShot(now, stage, t, w, h, calm, glance);
        else cam.userData.arrived = sanctuaryShot(now, st.travelled, t, w, h, calm);
      };
      if (st.falling) {
        st.falling = false;
        st.stage = "lobby";
        st.moonFrom = st.moon = 0;
        from.at.copy(now.at); from.turn.copy(now.turn); from.fov = now.fov; from.x = now.x; from.y = now.y;
        if (stage === "lobby") { look(); st.pace = 1; st.tour = show.place === "sanctuary" && show.aerial && !show.hurry && round ? planReturn(from, now) : planDescent(from, now); }
        const first = st.tour?.stars ?? from;
        now.at.copy(first.at); now.turn.copy(first.turn); now.fov = first.fov; now.x = first.x; now.y = first.y;
      }
      if (stage !== st.stage) {
        // The first sight of the altar is from the threshold of the gate.
        if (st.stage === null && stage === "altar" && !calm) { realmShot(now, "gate", t, w, h, calm, glance); st.stage = "gate"; }
        if (st.stage === null && stage === "menu" && !calm && realm?.aerial && !panoramaShown) {
          look();
          st.tour = planPanorama(from, now);
        } else if (st.stage !== null && !calm) {
          from.at.copy(now.at); from.turn.copy(now.turn); from.fov = now.fov; from.x = now.x; from.y = now.y;
          if (stage === "lobby") st.travelled = CAMERA.arrival.seconds;
          st.moonFrom = st.moon;
          look();
          st.tour = planTour(from, now, stage, st.stage, st.momentum);
        }
        st.stage = stage;
        panoramaShown = true;
      }
      if (stage === "lobby" && !st.tour) st.travelled += step;
      look();
      if (st.tour) {
        const hurry = show.place !== "library" && show.hurry;
        if (hurry && st.tour.stars && st.tour.k * st.tour.seconds < ONLY_STARS) {
          from.at.copy(st.tour.stars.at); from.turn.copy(st.before.turn); from.fov = st.before.fov; from.x = st.before.x; from.y = st.before.y;
          st.tour = planDescent(from, now);
        }
        if (st.tour.panorama) st.pace = THREE.MathUtils.damp(st.pace, hurry ? 7 : 1, 3, step);
        if (begun) st.tour.k = Math.min(1, st.tour.k + (step * (st.tour.panorama ? st.pace : 1)) / st.tour.seconds);
        followTour(now, from, st.tour);
        if (stage === "lobby") cam.userData.arrived = smoothstep(st.tour.k, 0.82, 1);
        if (st.tour.k >= 1) st.tour = null;
      }
      if (stage !== "lobby") cam.userData.arrived = 0;
    } else if (show.place === "opening") {
      const passed = Math.max(0, (serverNow() - show.startsAt) / 1000);
      const total = (show.endsAt - show.startsAt) / 1000;
      const enter = calm ? 0 : Math.min(OPENING.enter, total * 0.45);
      st.travelled = CAMERA.arrival.seconds; // no second flight after the game
      if (st.falling) {
        // Another game: from the stars down to the temple, as large as life, and then to one's seat.
        where = "theatre";
        st.sweep = 1;
        mixFraming(fr.now, HALL_FRAMINGS.stars, FRAMINGS.party, smootherstep(passed, FLIGHTS.rise, FLIGHTS.rise + 3.2));
        const seated = smootherstep(passed, total - OPENING.countdown - 2, total - OPENING.countdown);
        if (seated > 0) { mixFraming(goal, fr.now, FRAMINGS.question, seated); Object.assign(fr.now, copyFraming(goal)); }
        theatreShot(now, 1, fr.now, t, w, h, calm);
        if (board.current) pinBoard(board.current, fr.now, u, fr);
      } else if (passed >= enter) {
        where = "theatre";
        const walk = Math.max(0.5, total - OPENING.countdown - enter);
        st.sweep = calm ? 1 : Math.min(1, (passed - enter) / walk);
        light = calm ? 0 : 1 - smoothstep(passed - enter, 0, 1.3);
      } else {
        climbShot(now, Math.max(0, passed) / enter);
        light = smoothstep(passed, enter - 1.2, enter - 0.1);
        const b = st.blend ? smootherstep(passed, 0, 2) : 1;
        now.at.lerpVectors(from.at, now.at, b);
        mixTurn(now.turn, from.turn, now.turn, b);
        now.fov = lerp(from.fov, now.fov, b);
        now.x = lerp(from.x, now.x, b);
        now.y = lerp(from.y, now.y, b);
      }
    } else if (st.where === "theatre") {
      st.sweep = Math.min(1, st.sweep + step * 1.5);
    }
    if (where !== st.where) {
      if (show.place === "theatre") st.sweep = 1;
      st.where = where;
      fr.seen = false; // a new place: there is nothing to travel from
      onPlace(where);
    }
    if (!flying && where !== "sanctuary" && !(show.place === "opening" && st.falling)) {
      if (show.place === "hall") {
        if (st.since !== show.since) {
          // The ceremony was skipped: the camera goes on from where it is.
          st.skip = fr.seen && !calm ? 0 : 1;
          fr.from = copyFraming(fr.now);
        }
        st.since = show.since;
        fr.seen = true;
        fr.view = "hall";
        followCeremony(fr.now, show.players, (serverNow() - show.since) / 1000, calm);
        if (st.skip < 1) {
          st.skip = Math.min(1, st.skip + step / 1.5);
          mixFraming(goal, fr.from, fr.now, smootherstep(st.skip, 0, 1));
          Object.assign(fr.now, copyFraming(goal));
        }
        theatreShot(now, 1, fr.now, t, w, h, calm);
      } else {
        const view = show.place === "theatre" ? show.view : "question", since = show.place === "theatre" ? show.since : 0;
        if (view !== fr.view || !fr.seen || (view !== "question" && since !== fr.since)) {
          // After a refresh there is nothing to travel from.
          Object.assign(fr, { from: copyFraming(fr.seen ? fr.now : FRAMINGS.question), view, since: since || (fr.seen ? serverNow() : 0) });
        }
        fr.seen = true;
        followRound(fr.now, fr.from, view, fr.since ? (serverNow() - fr.since) / 1000 : 99, calm);
        theatreShot(now, st.sweep, fr.now, t, w, h, calm);
      }
      if (board.current) pinBoard(board.current, fr.now, u, fr);
    }

    // What the rest of the world needs to know about the way there.
    const away = show.place === "realm" || show.place === "library";
    const outside = (away && where === "sanctuary") || (st.tour !== null && !st.tour.descent);
    if (!away && show.place !== "sanctuary") { st.stage = null; st.tour = null; }
    const panorama = st.tour?.panorama && !st.tour.stars ? st.tour.k : 1;
    // On the way back after a game the islands wait until the camera has gone past them.
    const passing = st.tour?.stars !== undefined && st.tour.k < 0.62;
    cam.userData.aerial = passing;
    // The moon of the main menu stands elsewhere; it takes its place while it is out of sight.
    if (panorama < 1) st.moon = panorama < PANORAMA_TURN ? 0 : 1;
    else {
      const aside = show.place === "library" || (show.place === "realm" && (show.view === "menu" || show.view === "harbour" || show.view === "vault")) ? 1 : 0;
      // On a long way it moves with the camera, so slowly against the stars that nobody notices.
      if (st.tour) st.moon = lerp(st.moonFrom, aside, smootherstep(st.tour.k, 0, 1)); else st.moon = THREE.MathUtils.damp(st.moon, aside, calm || t < 0.5 ? 99 : 1.5, step);
    }
    // The page behind a flight waits for the camera; the picture may rest while somebody works.
    cameraIsAt(st.stage && (!st.tour || st.tour.k > (st.tour.stars ? 0.84 : 0.72)) ? st.stage : null);
    st.still = show.place === "library" && st.stage === show.view && !st.tour ? st.still + step : 0;
    if (st.still > 2.5 !== st.resting) onRest(st.resting = st.still > 2.5);
    cam.userData.outside = outside;
    cam.userData.realm = away;
    cam.userData.library = behindDoors(now.at);
    cam.userData.deep = behindDoors(now.at, -4);
    cam.userData.waiting = !begun;
    cam.userData.stride = stride;
    // Not now: the players are listening, or everybody watches the camera.
    cam.userData.busy = st.tour !== null || st.flight < 1 || show.place === "opening" || (show.place === "theatre" && show.view !== "reveal");
    cam.userData.flying = st.tour !== null || st.flight < 1;
    cam.userData.moon = st.moon;
    // The names in the main menu wait until their islands are nearly in place.
    cam.userData.skip = panorama < 0.7 && !(show.place === "realm" && show.hurry) ? 1 : 0;
    cam.userData.far = panorama > PANORAMA_TURN;
    cam.userData.signs = show.place === "realm" && show.view === "menu" && st.tour ? smoothstep(st.tour.k, 0.72, 0.95) : 1;
    if (scene.fog instanceof THREE.FogExp2) scene.fog.density = THREE.MathUtils.damp(scene.fog.density, show.place === "realm" ? STOPS[show.view].fog : show.place === "library" ? LIBRARY_STOPS[show.view].fog : passing ? STOPS.menu.fog : LIGHT.haze, calm || t < 0.5 ? 99 : 1.3, step);

    const { momentum, before } = st;
    momentum.move.subVectors(now.at, before.at).divideScalar(step);
    turnBetween(momentum.turn, before.turn, now.turn).divideScalar(step);
    momentum.lens = [(now.fov - before.fov) / step, (now.x - before.x) / step, (now.y - before.y) / step];
    before.at.copy(now.at); before.turn.copy(now.turn); before.fov = now.fov; before.x = now.x; before.y = now.y;

    cam.position.copy(now.at);
    cam.quaternion.copy(now.turn);
    cam.fov = now.fov;
    cam.near = cam.userData.library ? 0.3 : 1;
    cam.setViewOffset(w, h, now.x * w, now.y * h, w, h); // also updates the projection
    cam.updateMatrixWorld();
    const sight = (cam.userData.sight ??= new THREE.Frustum()) as THREE.Frustum;
    sight.setFromProjectionMatrix(through.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    st.cut = Math.max(0, st.cut - step / 1.1);
    mist = Math.max(mist, smoothstep(st.cut, 0, 1));
    if (veil.current && curtain.current) {
      const { uniforms } = veil.current, amount = Math.max(light, mist);
      curtain.current.visible = amount > 0.001;
      uniforms.uAmount.value = amount;
      uniforms.uGold.value = light > mist ? 1 : 0;
      uniforms.uTime.value = t;
      uniforms.uAspect.value = w / h;
    }
  });

  // Between two places: the light of the doorway while the camera passes through it, or clouds
  // where no way leads. Both gather from the edges and part again from the middle.
  return (
    <mesh ref={curtain} frustumCulled={false} renderOrder={100}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        ref={veil}
        transparent
        depthTest={false}
        depthWrite={false}
        uniforms={uniforms}
        vertexShader="varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }"
        fragmentShader={/* glsl */ `
          uniform float uAmount, uGold, uTime, uAspect; varying vec2 vUv;
          ${NOISE}
          void main() {
            vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
            float d = length(p), a = uAmount;
            vec2 q = p * (2.0 - a * 0.35);                                  // they come nearer as they close
            vec2 warp = vec2(fbm(q * 1.4 + vec2(uTime * 0.05, 3.0), 3), fbm(q * 1.4 + vec2(9.0, -uTime * 0.04), 3)) - 0.5;
            float body = fbm(q * 1.5 + warp * 1.5 + vec2(0.0, -uTime * 0.06), 5);
            float dense = smoothstep(1.25 - a * 1.5, 1.85 - a * 1.5, body + d * 0.62);
            float alpha = max(dense, smoothstep(0.86, 1.0, a)) * smoothstep(0.0, 0.12, a);
            float lit = sat(0.25 + (body - fbm(q * 1.5 + warp * 1.5 + vec2(-0.05, 0.12 - uTime * 0.06), 4)) * 2.6 + p.y * 0.35);
            vec3 cloud = mix(vec3(0.018, 0.028, 0.095), vec3(0.17, 0.235, 0.46), lit * lit + body * 0.12);
            // The same light that stands in the temple's doorway.
            float veil = fbm(vec2(p.x * 2.6 + fbm(p * 1.2, 3), p.y * 1.1 - uTime * 0.12), 5), core = exp(-d * d * 2.6);
            vec3 gold = mix(vec3(0.62, 0.27, 0.085), vec3(0.96, 0.64, 0.31), core) * (0.42 + 0.72 * veil + core * 0.28);
            gl_FragColor = vec4(mix(cloud, gold, uGold), alpha);
          }`}
      />
    </mesh>
  );
}
