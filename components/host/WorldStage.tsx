"use client";

import dynamic from "next/dynamic";
import { Component, createContext, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import type { OlympusSceneProps } from "@/components/olympus3d/OlympusScene";
import { askGraphicsCard, lateAnswer, type Card } from "@/lib/graphics-card";
import { skipOpening } from "@/lib/opening";
import { adaptQuality, isSoftware, PROFILES, startQuality, useQuality } from "@/lib/quality";

// The 3D world is a separate download: phones never load it.
const load = () => import("@/components/olympus3d/OlympusScene");
const OlympusScene = dynamic(load, { ssr: false });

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

/** With ?scene=off in the address the 2D version is used (or tested). */
let asked = false; // still true on the next page, whose address no longer says so
const sceneOff = () => (asked ||= new URLSearchParams(window.location.search).get("scene") === "off");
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

let hurried = false;
/** A screen that is going to show the world says so as early as it can: the graphics card wakes up
    and the models are unpacked while the page is still being put together. */
export function expectWorld() {
  if (hurried || typeof window === "undefined" || window.matchMedia(SMALL).matches || sceneOff()) return;
  hurried = true;
  void askGraphicsCard();
  void load().then((world) => world.unpackAhead()).catch(() => {});
}

export type SceneState = "loading" | "ready" | "flat";
/** What a screen asks of the world. */
export type Wish = Pick<OlympusSceneProps, "show" | "flames" | "power" | "encores" | "listening" | "stage" | "paused" | "hold">;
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

/** Holds the game's one 3D world above the pages, so that it goes on while the address changes:
    from the main menu through the gate to the lobby is one camera movement. The screens show it
    with <TvWorld>; nothing is downloaded before the first of them asks for it. */
export function WorldStage({ children }: { children: ReactNode }) {
  const off = useSyncExternalStore(never, sceneOff, () => false);
  const calm = useMedia("(prefers-reduced-motion: reduce)");
  const [progress, setProgress] = useState<"loading" | "ready" | "failed">("loading");
  const [card, setCard] = useState(false); // known, and good enough for 3D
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

  const { choice, level } = useQuality();
  // Without a graphics card the flat version is the better one, unless a quality was chosen by hand.
  // `shown`: a phone asks for the world for one moment, until the page knows that it is a phone.
  const asked = wish !== null && shown && !off;
  useEffect(() => {
    if (!asked) return;
    let gone = false;
    const enough = (found: Card) => found !== null && (startQuality(found.card).choice !== "auto" || !isSoftware(found.card));
    void askGraphicsCard().then((found) => {
      if (gone) return;
      if (enough(found)) setCard(true); else setProgress("failed");
    });
    // A slow computer may say only later that it has no graphics card.
    void lateAnswer().then((found) => { if (!gone && !enough(found)) setProgress("failed"); });
    return () => { gone = true; };
  }, [asked]);
  // At rest the world is kept for a while after the last screen that showed it, on a good computer
  // long enough to write a song and come back to the main menu without loading it again.
  const { keepMs } = PROFILES[level];
  useEffect(() => {
    if (shown || !wish) return;
    const timer = window.setTimeout(() => {
      setWish(null);
      setProgress((p) => (p === "failed" ? p : "loading"));
    }, keepMs);
    return () => window.clearTimeout(timer);
  }, [shown, wish, keepMs]);

  const elsewhere = progress === "ready" && shown && wish !== null && !(wish.show.place === "realm" && wish.show.view === "menu");
  useEffect(() => { if (elsewhere) skipOpening(); }, [elsewhere]);

  const scene: SceneState = off || progress === "failed" ? "flat" : progress;
  const stage = useMemo<Stage>(() => ({ scene, calm, refs: { plates, signs, board, tablet }, hang, ask }), [scene, calm, hang, ask]);

  return (
    <StageContext value={stage}>
      {children}
      {home && wish && card && scene !== "flat" && createPortal(
        <SceneBoundary onFail={handleFail}>
          <OlympusScene {...wish} paused={wish.paused || !shown} quality={level} onQuality={choice === "auto" ? adaptQuality : null} calm={calm} plates={plates} signs={signs} board={board} tablet={tablet} onReady={handleReady} onFail={handleFail} />
        </SceneBoundary>,
        home,
      )}
    </StageContext>
  );
}
