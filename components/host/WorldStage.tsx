"use client";

import dynamic from "next/dynamic";
import { Component, createContext, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import type { OlympusSceneProps } from "@/components/olympus3d/OlympusScene";

// The 3D world is a separate download: phones never load it.
const OlympusScene = dynamic(() => import("@/components/olympus3d/OlympusScene"), { ssr: false });

/** If the 3D scene fails for any reason, the game carries on with the flat backdrop. */
class SceneBoundary extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

let webglSupport: boolean | null = null;
/** False without WebGL 2, or with ?scene=off in the address (to use or test the 2D version). */
function canShowScene() {
  if (webglSupport === null) {
    const wanted = new URLSearchParams(window.location.search).get("scene") !== "off";
    webglSupport = wanted && Boolean(document.createElement("canvas").getContext("webgl2"));
  }
  return webglSupport;
}

const never = () => () => {};
/** Follows a CSS media query; `unknown` is the answer on the server and at the very first moment. */
export function useMedia(query: string, unknown = false) {
  const watch = useCallback((notify: () => void) => {
    const list = window.matchMedia(query);
    list.addEventListener("change", notify);
    return () => list.removeEventListener("change", notify);
  }, [query]);
  return useSyncExternalStore(watch, () => window.matchMedia(query).matches, () => unknown);
}
/** Phones: they get the light, flat version of the menu and the gate, without 3D or music. */
const SMALL = "(max-width: 820px), (max-height: 520px) and (pointer: coarse)";
export const useSmallScreen = () => useMedia(SMALL);
/** The same for sound: nothing is loaded before it is certain that this is not a phone. */
export const useSilentScreen = () => useMedia(SMALL, true);

export type SceneState = "loading" | "ready" | "flat";
/** What a screen asks of the world. */
export type Wish = Pick<OlympusSceneProps, "show" | "flames" | "power" | "encores" | "listening" | "stage" | "paused">;
type Refs = Pick<OlympusSceneProps, "plates" | "signs"> & { board: RefObject<HTMLDivElement | null>; tablet: RefObject<HTMLElement | null> };

export type Stage = {
  scene: SceneState;
  /** The viewer prefers reduced motion. */
  calm: boolean;
  refs: Refs | null;
  /** Hangs the world into this element, until the returned function is called. */
  hang: (slot: HTMLElement) => () => void;
  /** `wait`: only for a world that is running already; do not start it for this. */
  ask: (wish: Wish, wait: boolean) => void;
};
export const StageContext = createContext<Stage>({ scene: "flat", calm: false, refs: null, hang: () => () => {}, ask: () => {} });

/** How long the world is kept, at rest, after the last screen that showed it: long enough to
    write a song and come back to the main menu without loading it again. */
const KEEP_MS = 600_000;

/** Holds the game's one 3D world above the pages, so that it goes on while the address changes:
    from the main menu through the gate to the lobby is one camera movement. The screens show it
    with <TvWorld>; nothing is downloaded before the first of them asks for it. */
export function WorldStage({ children }: { children: ReactNode }) {
  const supported = useSyncExternalStore(never, canShowScene, () => true);
  const calm = useMedia("(prefers-reduced-motion: reduce)");
  const [progress, setProgress] = useState<"loading" | "ready" | "failed">("loading");
  const [wish, setWish] = useState<Wish | null>(null);
  const [shown, setShown] = useState(false);
  const [home] = useState(() => (typeof document === "undefined" ? null : Object.assign(document.createElement("div"), { style: "position:absolute;inset:0" })));
  const plates = useRef<(HTMLElement | null)[]>([]);
  const signs = useRef<(HTMLElement | null)[]>([]);
  const board = useRef<HTMLDivElement>(null);
  const tablet = useRef<HTMLElement>(null);

  const handleReady = useCallback(() => setProgress((p) => (p === "failed" ? p : "ready")), []);
  const handleFail = useCallback(() => setProgress("failed"), []);
  const hang = useCallback((slot: HTMLElement) => {
    if (home) slot.appendChild(home);
    setShown(true);
    return () => {
      // The next screen may have taken it over already.
      if (home?.parentElement !== slot) return;
      home.remove();
      setShown(false);
    };
  }, [home]);
  const ask = useCallback((next: Wish, wait: boolean) => setWish((now) => (wait && !now ? now : next)), []);

  useEffect(() => {
    if (shown || !wish) return;
    const timer = window.setTimeout(() => {
      setWish(null);
      setProgress((p) => (p === "failed" ? p : "loading"));
    }, KEEP_MS);
    return () => window.clearTimeout(timer);
  }, [shown, wish]);

  const scene: SceneState = !supported || progress === "failed" ? "flat" : progress;
  const stage = useMemo<Stage>(() => ({ scene, calm, refs: { plates, signs, board, tablet }, hang, ask }), [scene, calm, hang, ask]);

  return (
    <StageContext value={stage}>
      {children}
      {home && wish && scene !== "flat" && createPortal(
        <SceneBoundary onFail={handleFail}>
          <OlympusScene {...wish} paused={wish.paused || !shown} calm={calm} plates={plates} signs={signs} board={board} tablet={tablet} onReady={handleReady} onFail={handleFail} />
        </SceneBoundary>,
        home,
      )}
    </StageContext>
  );
}
