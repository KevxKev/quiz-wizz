import { useGLTF } from "@react-three/drei";
import type * as THREE from "three";

import { loadNight } from "./stone";
import { loadLights, loadMarble } from "./textures";

// What each part of the world needs. Everything of a part is asked for at once: left to
// themselves, the models would have to arrive before their light is even requested.

export const DRACO = "/draco/";
export type Part = "realm" | "sanctuary" | "theatre" | "hall" | "library";
const god = (name: string) => `/olympus/gods/${name}.glb`;

export const LIGHTS = {
  realm: ["gate-light", "altar-light", "vault-light"],
  harbour: ["harbour-light"],
  forecourt: ["foot-light"],
  sanctuary: ["sanctuary-light", "islet-light"],
  theatre: ["stage-light", "cavea-light"],
  tablet: ["tablet-light"],
  hall: ["hall-light", "hall-first", "hall-second", "hall-third", "hall-stele"],
  library: ["library-light"],
};
export const MODELS = {
  gateway: "/olympus/gateway.glb", sanctuary: "/olympus/sanctuary.glb", theatre: "/olympus/theatre.glb", tablet: "/olympus/tablet.glb", hall: "/olympus/hall.glb", library: "/olympus/library.glb",
};
const NEEDS: Record<Part, { models: string[]; lights: string[][] }> = {
  realm: { models: [MODELS.gateway], lights: [LIGHTS.realm] },
  sanctuary: { models: [MODELS.sanctuary, MODELS.gateway, ...["athena", "zeus", "poseidon", "dionysus", "hermes"].map(god)], lights: [LIGHTS.sanctuary, LIGHTS.forecourt, LIGHTS.harbour] },
  theatre: { models: [MODELS.theatre, MODELS.tablet, ...["dionysus", "zeus", "poseidon", "athena", "hermes"].map(god)], lights: [LIGHTS.theatre, LIGHTS.tablet] },
  hall: { models: [MODELS.hall, MODELS.sanctuary, ...["athena", "zeus", "poseidon", "dionysus", "hermes"].map(god)], lights: [LIGHTS.hall] },
  library: { models: [MODELS.library], lights: [LIGHTS.library] },
};

const asked = new WeakMap<THREE.WebGLRenderer, Set<Part>>();
export function fetchPart(gl: THREE.WebGLRenderer, part: Part) {
  const known = asked.get(gl) ?? new Set();
  asked.set(gl, known);
  if (known.has(part)) return;
  known.add(part);
  void loadMarble(gl);
  void loadNight(gl);
  for (const list of NEEDS[part].lights) void loadLights(gl, list).catch(() => {}); // whoever shows them deals with a failure
  unpackPart(part);
}
export function unpackPart(part: Part) {
  for (const model of NEEDS[part].models) useGLTF.preload(model, DRACO);
}
