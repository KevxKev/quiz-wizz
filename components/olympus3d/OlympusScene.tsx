"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, BrightnessContrast, EffectComposer, HueSaturation, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { BlendFunction, Effect, ToneMappingMode, type EffectComposer as Composer } from "postprocessing";
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";

import { createJudge, PROFILES, type Profile, type Quality } from "@/lib/quality";
import { usePassed } from "@/lib/use-passed";

import { fetchPart, unpackPart, type Part } from "./assets";
import { Clouds, Motes } from "./Atmosphere";
import { prepare, prepareFinish } from "./backstage";
import { CameraRig, placeOf, type Place, type Show } from "./CameraRig";
import { Flames, type FlameState } from "./Flames";
import { Hall } from "./Hall";
import { BRAZIERS, CAMERA, DESTINATIONS, LIGHT, REALM, WORTHY } from "./layout";
import type { Scene } from "./mood";
import { paintingsDone } from "./paint";
import { Muses } from "./Muses";
import { Realm } from "./Realm";
import { Sanctuary } from "./Sanctuary";
import { restWhileHidden } from "./ShadowGods";
import { Sky } from "./Sky";
import { closeTextures, smallTextures } from "./textures";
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

function ContextGuard({ onFail }: { onFail: () => void }) {
  const canvas = useThree((s) => s.gl.domElement);
  useEffect(() => {
    canvas.addEventListener("webglcontextlost", onFail);
    return () => canvas.removeEventListener("webglcontextlost", onFail);
  }, [canvas, onFail]);
  const gl = useThree((s) => s.gl);
  // When the world closes, its context is given up a moment later.
  useEffect(() => () => { window.setTimeout(() => { if (gl.getContext().isContextLost()) closeTextures(gl); }, 3000); }, [gl]);
  return null;
}

type Places = Record<Place, RefObject<THREE.Group | null>>;
const nextFrame = () => new Promise<void>((next) => { requestAnimationFrame(() => next()); });
const door = typeof MessageChannel === "undefined" ? null : new MessageChannel();
const nextTask = () => new Promise<void>((next) => {
  if (!door) { window.setTimeout(next, 0); return; }
  door.port1.addEventListener("message", () => next(), { once: true });
  door.port1.start();
  door.port2.postMessage(0);
});
const pause = (ms = 12) => new Promise<void>((next) => { window.setTimeout(next, ms); });
/** Nothing is calculated in a place while another one is showing. */
function Rest({ place }: { place: RefObject<THREE.Group | null> }) {
  useLayoutEffect(() => { if (place.current) restWhileHidden(place.current); }, [place]);
  return null;
}
/** One preparation after the other: together they would hold the picture. */
let line: Promise<unknown> = Promise.resolve();
let working = false;
const inLine = (act: () => Promise<unknown>) => {
  const work = async () => { working = true; try { await act(); } finally { working = false; } };
  line = line.then(work, work);
};

/** Prepares everything the first picture needs, then draws it, then tells the page. Nothing is
    drawn before. `needs`: the parts of the world that have to be there. */
function Curtain({ places, needs, composer, onRaise, onReady }: { places: Places; needs: RefObject<THREE.Group | null>[]; composer: RefObject<Composer | null>; onRaise: () => void; onReady: () => void }) {
  const get = useThree((s) => s.get);
  const wanted = useRef(needs);
  useEffect(() => {
    let cancelled = false;
    const { gl, scene } = get();
    // Nobody sees the canvas yet, so the work need not keep step with the pictures: it only lets
    // the page have its turn in between.
    const turn = async () => { await nextTask(); return !cancelled; };
    inLine(async () => {
      while (wanted.current.some((ref) => !ref.current) || !composer.current || composer.current.passes.length < 2) { await pause(); if (cancelled) return; }
      // Hidden places have other lamps, so they are prepared by themselves.
      const shown = scene.children.filter((o) => o.visible || !Object.values(places).some((place) => place.current === o));
      await Promise.all([paintingsDone(gl), prepareFinish({ gl, scene, turn }, composer.current), prepare({ gl, scene, turn }, shown, () => () => {})]);
      if (cancelled) return;
      onRaise();
      for (let i = 0; i < 3; i += 1) { await nextFrame(); if (cancelled) return; }
      onReady();
    });
    return () => { cancelled = true; };
  }, [get, places, composer, onRaise, onReady]);
  return null;
}

/** Prepares a hidden place while another one is showing, so that the camera does not stutter when
    it gets there. It waits while the camera flies or the players listen, unless the place is
    `urgent`: the camera is on its way there. */
function Rehearsal({ places, place, extra, urgent, onDone }: { places: Places; place: Place; /** Something within that place, instead of the place itself. */ extra?: RefObject<THREE.Group | null>; urgent: boolean; onDone?: () => void }) {
  const get = useThree((s) => s.get);
  const hurry = useRef(urgent), done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => { hurry.current = urgent; }, [urgent]);
  useEffect(() => {
    let cancelled = false;
    const { gl, scene } = get();
    const turn = async () => { do await nextFrame(); while (!cancelled && !hurry.current && get().camera.userData.busy); return !cancelled; };
    /** Swaps the places for one moment, between two frames. */
    const swap = () => {
      const within: THREE.Object3D[] = [];
      extra?.current?.traverse((o) => { if (!o.visible && !(o instanceof THREE.Bone)) within.push(o); });
      const groups = Object.entries(places).map(([name, ref]) => ({ name, group: ref.current, shown: ref.current?.visible ?? false }));
      for (const g of groups) if (g.group) g.group.visible = g.name === place;
      for (const o of within) o.visible = true;
      return () => { for (const g of groups) if (g.group) g.group.visible = g.shown; for (const o of within) o.visible = false; };
    };
    inLine(async () => {
      const what = (extra ?? places[place]).current;
      if (cancelled || !what) return;
      await prepare({ gl, scene, turn }, [what], swap);
      if (!cancelled) done.current?.();
    });
    return () => { cancelled = true; };
  }, [get, places, place, extra]);
  return null;
}

/** The library is only drawn while its doors are open or the camera is within. */
function Threshold({ library, ready }: { library: RefObject<THREE.Group | null>; ready: boolean }) {
  useFrame(({ camera }) => {
    // eslint-disable-next-line react-hooks/immutability -- three.js objects are changed in place
    if (library.current && ready) library.current.visible = Boolean(camera.userData.outside) && (Boolean(camera.userData.library) || Boolean(camera.userData.enters));
  });
  return null;
}
/** While somebody works in the library, the flames behind the page need no more than this. */
const CALM_FPS = 24;
function Slowly() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const timer = window.setInterval(() => invalidate(), 1000 / CALM_FPS);
    return () => window.clearInterval(timer);
  }, [invalidate]);
  return null;
}

/** Asks for the files of every part that is wanted, all at once. */
function Order({ parts }: { parts: Part[] }) {
  const gl = useThree((s) => s.gl);
  useLayoutEffect(() => { for (const part of parts) fetchPart(gl, part); }, [gl, parts]);
  return null;
}
/** Drawing belongs to the EffectComposer alone; before the curtain rises nothing is drawn. */
function Painter() {
  useFrame(() => {}, 1);
  return null;
}

/** While the world waits at its first view nothing is drawn, except its very first moment: that is
    the picture the flight begins with. It is drawn again when the window gets another size. */
function FirstMoment() {
  const loop = useThree((s) => s.frameloop), size = useThree((s) => s.size), dpr = useThree((s) => s.viewport.dpr);
  const advance = useThree((s) => s.advance);
  useEffect(() => { if (loop === "never") advance(0); }, [loop, size, dpr, advance]);
  return null;
}

/** The world is drawn with at most as many pixels as this level allows, whatever the screen has. */
function Resolution({ profile, composer, onDpr }: { profile: Profile; composer: RefObject<Composer | null>; onDpr: (dpr: number) => void }) {
  const { width, height } = useThree((s) => s.size);
  useLayoutEffect(() => {
    const screen = Math.min(1.5, Math.max(1, window.devicePixelRatio || 1));
    onDpr(Math.min(screen, Math.sqrt(profile.pixels / Math.max(1, width * height))));
  }, [profile, width, height, onDpr]);
  useEffect(() => {
    const drawing = composer.current;
    if (drawing) Object.assign(drawing, { multisampling: profile.samples });
  }, [profile, composer]);
  return null;
}

/** Counts pictures, second by second, and lets the judge decide. Seconds in which something was
    being prepared, or the page was hidden, do not count. */
function Pace({ level, onChange, onHopeless }: { level: Quality; onChange: (level: Quality) => void; onHopeless: () => void }) {
  const [judge] = useState(createJudge);
  const second = useRef({ at: 0, frames: 0, clean: true });
  useFrame(() => {
    const s = second.current, now = performance.now();
    if (now - s.at > 2500) { second.current = { at: now, frames: 0, clean: !working }; return; } // begins, or was away
    s.frames += 1;
    if (working) s.clean = false;
    if (now - s.at < 1000) return;
    const verdict = s.clean && document.visibilityState === "visible" ? judge(level, (s.frames * 1000) / (now - s.at)) : null;
    second.current = { at: now, frames: 0, clean: true };
    if (verdict === "flat") onHopeless(); else if (verdict) onChange(verdict);
  });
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
  /** How richly the world is drawn; `onQuality` is null when the host has chosen it. */
  quality: Quality;
  onQuality: ((level: Quality) => void) | null;
  /** The world is ready but waits, motionless, at its first view. */
  hold: boolean;
  plates: RefObject<(HTMLElement | null)[]>;
  /** The names in the main menu, in the order of DESTINATIONS, and the button that skips its opening. */
  signs: RefObject<(HTMLElement | null)[]>;
  /** The page's board and its tablet, which stay on the marble while the camera moves. */
  board: RefObject<HTMLElement | null>;
  tablet: RefObject<HTMLElement | null>;
  onReady: () => void;
  onFail: () => void;
};

/** Unpacks the models of the first picture before there is a canvas to draw on. */
export const unpackAhead = () => { unpackPart("realm"); unpackPart("sanctuary"); };

/** The one 3D world of the game. It stays open from the lobby to the results, so the
    camera can travel from place to place. */
export default function OlympusScene({ show, flames, power, encores, listening, stage, calm, paused, quality, onQuality, hold, plates, signs, board, tablet, onReady, onFail }: OlympusSceneProps) {
  const profile = PROFILES[quality];
  const [first] = useState(profile); // later changes reach the composer without building it anew
  const [keepShadows] = useState(() => new KeepShadows());
  const composer = useRef<Composer>(null);
  const [dpr, setDpr] = useState(1);
  const [raised, setRaised] = useState(false);
  const raise = useCallback(() => setRaised(true), []);

  // Each place loads when it is first needed. The theatre also as soon as the first place is up,
  // and the others once the camera has come to rest: preparing them holds the picture for a moment,
  // which must never fall into the flight from one place to the next.
  const [place, setPlace] = useState<Place>(placeOf(show));
  const [start] = useState(show.place);
  const [begun, setBegun] = useState(false);
  const [settled, setSettled] = useState(false);
  const running = begun && !hold;
  // Before there is a room, nothing of the game itself is loaded.
  const outside = show.place === "realm" || show.place === "library";
  const fromAfar = start === "realm" || start === "library";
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
  const [visited, setVisited] = useState({ realm: false, sanctuary: false, theatre: false, hall: false, library: false });
  const wanted = {
    // After a refresh in the middle of a game: for the flight back to the lobby.
    realm: visited.realm || outside || settled,
    sanctuary: visited.sanctuary || outside || show.place === "sanctuary" || show.place === "opening" || settled || (begun && start === "hall"),
    theatre: visited.theatre || (begun && near) || show.place === "opening" || show.place === "theatre",
    hall: visited.hall || settled || show.place === "hall",
    // Only for those who go there, but as soon as they turn to its doors.
    library: visited.library || show.place === "library" || (show.place === "realm" && (show.view === "vault" || show.focus === "entry")),
  };
  if (wanted.realm !== visited.realm || wanted.sanctuary !== visited.sanctuary || wanted.theatre !== visited.theatre || wanted.hall !== visited.hall || wanted.library !== visited.library) setVisited(wanted);
  const sanctuary = useRef<THREE.Group>(null);
  const theatre = useRef<THREE.Group>(null);
  const hall = useRef<THREE.Group>(null);
  const places = useMemo(() => ({ sanctuary, theatre, hall }), []);
  // The hall stays as it was while the camera flies out of it.
  const [ceremony, setCeremony] = useState<{ since: number | null; players: number }>({ since: null, players: 3 });
  if (show.place === "hall" && (show.since !== ceremony.since || show.players !== ceremony.players)) setCeremony(show);
  const revelSince = show.place === "theatre" && show.view === "worthy" ? show.since : null;
  const party = usePassed(revelSince, PARTY) === 0 && revelSince !== null;
  const parts = useMemo(() => (["realm", "sanctuary", "theatre", "hall", "library"] as const).filter((part) => visited[part]), [visited]);
  const realm = useRef<THREE.Group>(null);
  const library = useRef<THREE.Group>(null);
  const [inner, setInner] = useState(start === "library");
  const openLibrary = useCallback(() => setInner(true), []);
  const [realmReady, setRealmReady] = useState(fromAfar);
  const prepareRealm = useCallback(() => setRealmReady(true), []);
  const [resting, setResting] = useState(false);
  const slow = resting && show.place === "library" && inner;
  const [needs] = useState(() => (start === "library" ? [sanctuary, realm, library] : start === "realm" ? [sanctuary, realm] : start === "theatre" ? [theatre] : start === "hall" ? [hall] : [sanctuary]));
  const handleReady = useCallback(() => { setBegun(true); onReady(); }, [onReady]);

  return (
    <Canvas
      dpr={dpr}
      // While it waits at its first view, nothing moves and nothing needs drawing.
      frameloop={paused || (hold && begun) ? "never" : slow ? "demand" : "always"}
      // Asking the graphics card about every finished shader makes it stop and wait; only of use to developers.
      onCreated={({ gl }) => { gl.debug.checkShaderErrors = process.env.NODE_ENV !== "production"; if (first.smallTextures) smallTextures(gl); }}
      gl={{ antialias: false, powerPreference: "high-performance", stencil: false }}
      camera={{ fov: CAMERA.fov, near: 1, far: 900, position: CAMERA.home }}
    >
      <Painter />
      <Order parts={parts} />
      <Resolution profile={profile} composer={composer} onDpr={setDpr} />
      {hold && begun && !paused && <FirstMoment />}
      {slow && <Slowly />}
      {onQuality && running && !slow && <Pace level={quality} onChange={onQuality} onHopeless={onFail} />}
      <ContextGuard onFail={onFail} />
      <fogExp2 attach="fog" args={[LIGHT.fog, LIGHT.haze]} />
      <Suspense fallback={null}>
        <CameraRig show={show} calm={calm} begun={running} round={realmReady} inner={inner} stride={profile.stride} board={board} onPlace={setPlace} onRest={setResting} />
        <Sky calm={calm} moon={place !== "hall"} />
        <Clouds share={profile.particles} />
        <Motes share={profile.particles} />
        {wanted.sanctuary && (
          <Suspense fallback={null}>
            <group ref={sanctuary} visible={place === "sanctuary"}>
              <Sanctuary show={show} power={Math.max(power, calling)} calm={calm} leaving={show.place === "opening"} />
              <Flames states={flames} />
            </group>
            <Rest place={sanctuary} />
            <PlateTracker plates={plates} />
            {!fromAfar && start !== "sanctuary" && start !== "opening" && <Rehearsal places={places} place="sanctuary" urgent={show.place === "sanctuary"} />}
          </Suspense>
        )}
        {wanted.realm && (
          <Suspense fallback={null}>
            <group ref={realm}><Realm show={show} calm={calm} begun={running} share={profile.particles} inner={inner} /></group>
            <SignTracker signs={signs} />
            {!fromAfar && <Rehearsal places={places} place="sanctuary" extra={realm} urgent={outside} onDone={prepareRealm} />}
          </Suspense>
        )}
        {wanted.library && (
          <Suspense fallback={null}>
            <group ref={library} visible={start === "library"}><Muses share={profile.particles} /></group>
            <Threshold library={library} ready={inner} />
            {start !== "library" && <Rehearsal places={places} place="sanctuary" extra={library} urgent={show.place === "library"} onDone={openLibrary} />}
          </Suspense>
        )}
        {wanted.theatre && (
          <Suspense fallback={null}>
            <group ref={theatre} visible={place === "theatre"}>
              <Theatre listening={listening} stage={stage} welcome={show.place === "opening" || show.place === "sanctuary" || show.place === "realm" || show.place === "library"} party={party} revelSince={revelSince} calm={calm} tablet={tablet} />
            </group>
            <Rest place={theatre} />
            {start !== "theatre" && <Rehearsal places={places} place="theatre" urgent={show.place === "opening" || show.place === "theatre"} />}
          </Suspense>
        )}
        {wanted.hall && (
          <Suspense fallback={null}>
            <group ref={hall} visible={place === "hall"}>
              <Hall since={ceremony.since} players={ceremony.players} encores={encores} calm={calm} />
            </group>
            <Rest place={hall} />
            {start !== "hall" && <Rehearsal places={places} place="hall" urgent={show.place === "hall"} />}
          </Suspense>
        )}
        <Curtain places={places} needs={needs} composer={composer} onRaise={raise} onReady={handleReady} />
        <EffectComposer ref={composer} enabled={raised} multisampling={first.samples}>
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
