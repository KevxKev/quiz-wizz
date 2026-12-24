"use client";

import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, BrightnessContrast, EffectComposer, HueSaturation, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { BlendFunction, Effect, ToneMappingMode } from "postprocessing";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";

import { usePassed } from "@/lib/use-passed";

import { Clouds, Motes } from "./Atmosphere";
import { CameraRig, placeOf, type Place, type Show } from "./CameraRig";
import { Flames, type FlameState } from "./Flames";
import { Hall } from "./Hall";
import { BRAZIERS, CAMERA, DESTINATIONS, HALL_FRAMINGS, LIGHT, REALM, THEATRE, WORTHY, type Vec3 } from "./layout";
import type { Scene } from "./mood";
import { Realm } from "./Realm";
import { Sanctuary } from "./Sanctuary";
import { Sky } from "./Sky";
import { Theatre } from "./Theatre";

/** Stops the bloom of bright things behind the shadow gods from spilling over them. Their
    pixels carry alpha 0 in the rendered picture; everything else carries 1. */
class KeepShadows extends Effect {
  constructor() {
    super("KeepShadows", /* glsl */ `
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        float lit = clamp(texture2D(inputBuffer, uv).a, 0.0, 1.0);
        outputColor = vec4(inputColor.rgb * mix(0.03, 1.0, lit), 1.0);
      }`);
  }
}

/** Keeps the HTML nameplates standing in front of their pedestals; the far ones lean
    towards the stair, clear of the flames in front of them. */
function PlateTracker({ plates }: { plates: RefObject<(HTMLElement | null)[]> }) {
  const size = useThree((s) => s.size);
  const point = useRef(new THREE.Vector3());
  useFrame(({ camera }) => {
    BRAZIERS.forEach(([x, y, z], i) => {
      const row = Math.floor(i / 2);
      const el = plates.current[i];
      if (!el) return;
      const p = point.current.set(x * (1 - row * 0.11), y - 0.52, z + 0.9).project(camera);
      el.style.opacity = String(camera.userData.arrived ?? 1); // names wait until the stair faces us
      el.style.transform = `translate(${(((p.x + 1) / 2) * size.width).toFixed(1)}px, ${(((1 - p.y) / 2) * size.height).toFixed(1)}px) translate(-50%, 0) scale(${1 - row * 0.06})`;
    });
  });
  return null;
}

/** Invisible, but painted: what the browser has painted once appears later without a pause. */
const UNSEEN = 0.004;
/** Keeps the names of the main menu's destinations under their islands. */
function SignTracker({ signs }: { signs: RefObject<(HTMLElement | null)[]> }) {
  const size = useThree((s) => s.size);
  const point = useRef(new THREE.Vector3());
  useFrame(({ camera }) => {
    DESTINATIONS.forEach((name, i) => {
      const el = signs.current[i];
      if (!el) return;
      const p = point.current.set(...REALM.signs[name]).project(camera);
      el.style.transform = `translate(${(((p.x + 1) / 2) * size.width).toFixed(1)}px, ${(((1 - p.y) / 2) * size.height).toFixed(1)}px) translate(-50%, 0)`;
      const there = (camera.userData.signs as number | undefined) ?? 1;
      el.style.opacity = String(Math.max(UNSEEN, there));
      el.style.pointerEvents = there < 0.4 ? "none" : "";
    });
    signs.current[DESTINATIONS.length]?.toggleAttribute("data-shown", Boolean(camera.userData.skip));
  });
  return null;
}

/** Tells the page once the first complete frames are on screen. `needs`: another part of the
    world that has to be there too. Until then everything is drawn, also what the camera does not
    see yet: the graphics card receives it all while the picture is still dark, and the first
    flight does not stop for each building that comes into view. */
function ReadySignal({ onReady, needs }: { onReady: () => void; needs?: RefObject<THREE.Group | null> }) {
  const frames = useRef(0);
  const unseen = useRef<THREE.Object3D[]>([]);
  useFrame(({ scene }) => {
    if (needs && !needs.current) return;
    frames.current += 1;
    if (frames.current === 1) {
      scene.traverse((o) => { if (o.frustumCulled) unseen.current.push(o); });
      for (const o of unseen.current) o.frustumCulled = false;
    }
    if (frames.current === 3) {
      for (const o of unseen.current) o.frustumCulled = true;
      unseen.current = [];
      onReady();
    }
  });
  return null;
}

function ContextGuard({ onFail }: { onFail: () => void }) {
  const canvas = useThree((s) => s.gl.domElement);
  useEffect(() => {
    canvas.addEventListener("webglcontextlost", onFail);
    return () => canvas.removeEventListener("webglcontextlost", onFail);
  }, [canvas, onFail]);
  return null;
}

type Places = Record<Place, RefObject<THREE.Group | null>>;

/** Draws a hidden place once on a tiny canvas while another one is showing, so that its shaders
    and textures are ready and the camera does not stutter when it gets there. */
function Rehearsal({ places, place, from }: { places: Places; place: Place; from: Vec3 }) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    let cancelled = false;
    const { gl, scene } = get();
    const camera = new THREE.PerspectiveCamera(60, 1, 1, 900);
    camera.position.set(...from);
    camera.updateMatrixWorld();
    const stand = new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType });
    /** Swaps the places for one moment, between two frames. */
    const swapped = <T,>(act: () => T) => {
      const groups = Object.entries(places).map(([name, ref]) => ({ name, group: ref.current, shown: ref.current?.visible ?? false }));
      if (cancelled || groups.some((g) => g.name === place && (!g.group || g.shown))) return undefined; // already there
      const before = gl.getRenderTarget();
      for (const g of groups) if (g.group) g.group.visible = g.name === place;
      gl.setRenderTarget(stand);
      const result = act();
      gl.setRenderTarget(before);
      for (const g of groups) if (g.group) g.group.visible = g.shown;
      return result;
    };
    const frame = () => new Promise((next) => requestAnimationFrame(next));
    /** This holds the picture for a moment, which must never fall into a flight. */
    const landed = async () => { do await frame(); while (!cancelled && get().camera.userData.flying); };
    void (async () => {
      // One large image per frame, so that no frame has to wait for all of them.
      const images = new Set<THREE.Texture>();
      places[place].current?.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m?.lightMap) images.add(m.lightMap);
      });
      for (const image of images) {
        await landed();
        if (cancelled) return;
        gl.initTexture(image);
      }
      await landed();
      await swapped(() => gl.compileAsync(scene, camera));
      await landed();
      swapped(() => gl.render(scene, camera));
      stand.dispose();
    })();
    return () => { cancelled = true; };
  }, [get, places, place, from]);
  return null;
}

/** The gods leave the roof while the camera goes to the video. */
const PARTY = [WORTHY.party + WORTHY.approach * 0.7] as const;

export type OlympusSceneProps = {
  show: Show;
  /** One per player place in the lobby. */
  flames: FlameState[];
  /** 0–1: how strongly the temple answers (share of players who are ready). */
  power: number;
  /** Votes for another game, during the results. */
  encores: number;
  /** The round is sound only. */
  listening: boolean;
  /** What is happening on the theatre's stage. */
  stage: Scene;
  /** No camera travel or drifting, for people who prefer reduced motion. */
  calm: boolean;
  /** Something else covers the whole screen: stop drawing. */
  paused: boolean;
  plates: RefObject<(HTMLElement | null)[]>;
  /** The names in the main menu, in the order of DESTINATIONS, and the button that skips its opening. */
  signs: RefObject<(HTMLElement | null)[]>;
  /** The page's board and its tablet, which stay on the marble while the camera moves. */
  board: RefObject<HTMLElement | null>;
  tablet: RefObject<HTMLElement | null>;
  onReady: () => void;
  onFail: () => void;
};

/** The one 3D world of the game. It stays open from the lobby to the results, so the
    camera can travel from place to place. */
export default function OlympusScene({ show, flames, power, encores, listening, stage, calm, paused, plates, signs, board, tablet, onReady, onFail }: OlympusSceneProps) {
  // Resolution steps down by itself if the TV's computer can't keep up.
  const [quality, setQuality] = useState(1);
  const [keepShadows] = useState(() => new KeepShadows());
  const dprLimit = [0.7, 1, 1.5][Math.round(quality * 2)];

  // Each place loads when it is first needed. The theatre also as soon as the first place is up,
  // and the others once the camera has come to rest: preparing them holds the picture for a moment,
  // which must never fall into the flight from one place to the next.
  const [place, setPlace] = useState<Place>(placeOf(show));
  const [start] = useState(show.place);
  const [begun, setBegun] = useState(false);
  const [settled, setSettled] = useState(false);
  // Before there is a room, nothing of the game itself is loaded.
  const outside = show.place === "realm";
  const fromAfar = start === "realm";
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!begun || outside) return;
    const soon = window.setTimeout(() => setNear(true), fromAfar ? 5000 : 0);
    const timer = window.setTimeout(() => setSettled(true), (fromAfar ? 9 : 8) * 1000);
    return () => { window.clearTimeout(soon); window.clearTimeout(timer); };
  }, [begun, outside, fromAfar]);
  // A room was created: the light of the altar reaches the temple ahead of the camera.
  const altar = show.place === "realm" && show.view === "altar";
  // The best moment to prepare the theatre: the camera rests in front of the altar.
  useEffect(() => {
    if (!begun || !altar) return;
    const timer = window.setTimeout(() => setNear(true), 6500);
    return () => window.clearTimeout(timer);
  }, [begun, altar]);
  const [atAltar, setAtAltar] = useState(altar);
  const [crossing, setCrossing] = useState(false);
  if (altar !== atAltar) {
    setAtAltar(altar);
    if (!altar && show.place === "sanctuary") setCrossing(true);
  }
  useEffect(() => {
    if (!crossing) return;
    const timer = window.setTimeout(() => setCrossing(false), 4200);
    return () => window.clearTimeout(timer);
  }, [crossing]);
  const calling = crossing || (show.place === "realm" && show.focus === "host") ? 0.9 : 0;
  const [visited, setVisited] = useState({ realm: false, sanctuary: false, theatre: false, hall: false });
  const wanted = {
    realm: visited.realm || outside,
    sanctuary: visited.sanctuary || outside || show.place === "sanctuary" || show.place === "opening" || settled || (begun && start === "hall"),
    theatre: visited.theatre || (begun && near) || show.place === "opening" || show.place === "theatre",
    hall: visited.hall || settled || show.place === "hall",
  };
  if (wanted.realm !== visited.realm || wanted.sanctuary !== visited.sanctuary || wanted.theatre !== visited.theatre || wanted.hall !== visited.hall) setVisited(wanted);
  const sanctuary = useRef<THREE.Group>(null);
  const theatre = useRef<THREE.Group>(null);
  const hall = useRef<THREE.Group>(null);
  const places = useMemo(() => ({ sanctuary, theatre, hall }), []);
  // The hall stays as it was while the camera flies out of it.
  const [ceremony, setCeremony] = useState<{ since: number | null; players: number }>({ since: null, players: 3 });
  if (show.place === "hall" && (show.since !== ceremony.since || show.players !== ceremony.players)) setCeremony(show);
  const revelSince = show.place === "theatre" && show.view === "worthy" ? show.since : null;
  const party = usePassed(revelSince, PARTY) === 0 && revelSince !== null;
  const handleReady = useCallback(() => { setBegun(true); onReady(); }, [onReady]);

  return (
    <Canvas
      dpr={[Math.min(1, dprLimit), dprLimit]}
      frameloop={paused ? "never" : "always"}
      // Asking the graphics card about every finished shader makes it stop and wait; only of use to developers.
      onCreated={({ gl }) => { gl.debug.checkShaderErrors = process.env.NODE_ENV !== "production"; }}
      gl={{ antialias: false, powerPreference: "high-performance", stencil: false }}
      camera={{ fov: CAMERA.fov, near: 1, far: 900, position: CAMERA.home }}
    >
      <PerformanceMonitor
        flipflops={2}
        onDecline={() => setQuality((q) => Math.max(0, q - 0.5))}
        bounds={() => [40, 1000]}
      />
      <ContextGuard onFail={onFail} />
      <fogExp2 attach="fog" args={[LIGHT.fog, LIGHT.haze]} />
      <Suspense fallback={null}>
        <CameraRig show={show} calm={calm} begun={begun} board={board} onPlace={setPlace} />
        <Sky calm={calm} moon={place !== "hall"} />
        <Clouds />
        <Motes />
        {wanted.sanctuary && (
          <Suspense fallback={null}>
            <group ref={sanctuary} visible={place === "sanctuary"}>
              <Sanctuary power={Math.max(power, calling)} calm={calm} leaving={show.place === "opening"} />
              <Flames states={flames} />
            </group>
            <PlateTracker plates={plates} />
            {outside ? null : show.place === "sanctuary" || show.place === "opening" ? <ReadySignal onReady={handleReady} /> : <Rehearsal places={places} place="sanctuary" from={CAMERA.home} />}
          </Suspense>
        )}
        {wanted.realm && (
          <Suspense fallback={null}>
            <Realm show={show} calm={calm} begun={begun} />
            <SignTracker signs={signs} />
            {outside && <ReadySignal onReady={handleReady} needs={sanctuary} />}
          </Suspense>
        )}
        {wanted.theatre && (
          <Suspense fallback={null}>
            <group ref={theatre} visible={place === "theatre"}>
              <Theatre listening={listening} stage={stage} welcome={show.place === "opening" || show.place === "sanctuary" || show.place === "realm"} party={party} revelSince={revelSince} calm={calm} tablet={tablet} />
            </group>
            {show.place === "theatre" ? <ReadySignal onReady={handleReady} /> : <Rehearsal places={places} place="theatre" from={THEATRE.entrance.at} />}
          </Suspense>
        )}
        {wanted.hall && (
          <Suspense fallback={null}>
            <group ref={hall} visible={place === "hall"}>
              <Hall since={ceremony.since} players={ceremony.players} encores={encores} calm={calm} />
            </group>
            {show.place === "hall" ? <ReadySignal onReady={handleReady} /> : <Rehearsal places={places} place="hall" from={HALL_FRAMINGS.afar.eye} />}
          </Suspense>
        )}
        <EffectComposer multisampling={quality > 0 ? 4 : 0}>
          <Bloom mipmapBlur luminanceThreshold={0.9} luminanceSmoothing={0.35} intensity={0.85} radius={0.72} />
          <primitive object={keepShadows} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          <HueSaturation saturation={0.16} />
          <BrightnessContrast brightness={-0.015} contrast={0.09} />
          <Vignette offset={0.28} darkness={0.55} />
          <Noise premultiply blendFunction={BlendFunction.ADD} opacity={0.07} />
        </EffectComposer>
      </Suspense>
    </Canvas>
  );
}
