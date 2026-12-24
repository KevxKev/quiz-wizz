"use client";

import { createContext, useContext, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";

import { Columns, StarField } from "@/components/olympus";
import type { Show } from "@/components/olympus3d/CameraRig";
import type { FlameState } from "@/components/olympus3d/Flames";
import { QUIET, type Scene } from "@/components/olympus3d/mood";

import css from "./TvWorld.module.css";
import { StageContext, useSmallScreen, type SceneState } from "./WorldStage";

/** What the screens in front of the world need to know about it. */
export const TvWorldContext = createContext<{
  scene: SceneState;
  /** The viewer prefers reduced motion. */
  calm: boolean;
  plates: RefObject<(HTMLElement | null)[]> | null;
  signs: RefObject<(HTMLElement | null)[]> | null;
  /** Elements the 3D camera keeps on the marble. */
  board: RefObject<HTMLDivElement | null> | undefined;
  tablet: RefObject<HTMLElement | null> | undefined;
}>({ scene: "flat", calm: false, plates: null, signs: null, board: undefined, tablet: undefined });

export type TvWorldProps = {
  show: Show;
  flames?: FlameState[];
  power?: number;
  listening?: boolean;
  /** Votes for another game, during the results. */
  encores?: number;
  /** What is happening on the theatre's stage. */
  stage?: Scene;
  /** Darkens the world behind screens that are not part of it yet. */
  dim?: boolean;
  /** Nothing of the world is visible: stop drawing it. */
  paused?: boolean;
  /** The world gets ready but waits at its first view. */
  hold?: boolean;
  /** Lies over the world, behind everything else. */
  cover?: ReactNode;
  /** Not certain that this screen stays: use the world if it is running, but do not start it. */
  wait?: boolean;
  /** Phones get the flat backdrop here. */
  lightOnPhones?: boolean;
  children: ReactNode;
};

const NO_FLAMES: FlameState[] = [];

/** Hangs the world of <WorldStage> into this screen. */
export function Slot({ className = css.scene, ...props }: { className?: string } & Pick<TvWorldProps, "show" | "wait"> & Required<Pick<TvWorldProps, "flames" | "power" | "encores" | "listening" | "stage" | "paused" | "hold">>) {
  const { hang, ask } = useContext(StageContext);
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => (slot.current ? hang(slot.current) : undefined), [hang]);
  useLayoutEffect(() => {
    const { wait = false, ...wish } = props;
    ask(wish, wait);
  });
  return <div ref={slot} className={className} aria-hidden />;
}

/** The backdrop of the whole game on the TV: one 3D world, or a flat sky without 3D. */
export function TvWorld({ show, flames = NO_FLAMES, power = 0, encores = 0, listening = false, stage = QUIET, dim = false, paused = false, hold = false, cover, wait, lightOnPhones = false, children }: TvWorldProps) {
  const world = useContext(StageContext);
  const small = useSmallScreen() && lightOnPhones;
  const scene = small ? "flat" : world.scene, { calm, refs } = world;
  const context = useMemo(() => ({ scene, calm, plates: refs?.plates ?? null, signs: refs?.signs ?? null, board: refs?.board, tablet: refs?.tablet }), [scene, calm, refs]);

  return (
    <div className={css.world} data-scene={scene} data-dim={dim ? "" : undefined} data-covered={cover ? "" : undefined}>
      {scene === "flat" ? (
        <div className={css.flat} aria-hidden>
          <StarField />
          <Columns />
        </div>
      ) : (
        <Slot show={show} flames={flames} power={power} encores={encores} listening={listening} stage={stage} paused={paused} hold={hold} wait={wait} />
      )}
      {cover}
      <div className={css.dusk} aria-hidden />
      <TvWorldContext value={context}>{children}</TvWorldContext>
    </div>
  );
}

/** Double gold line with a Greek key in each corner. */
export function Frame({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`${css.frame} ${className}`}>
      {(["tl", "tr", "bl", "br"] as const).map((corner) => (
        <svg key={corner} className={`${css.corner} ${css[corner]}`} viewBox="0 0 30 30" aria-hidden>
          <path d="M29 2H2v27M29 8H8v14h12v-8h-6" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
      ))}
      {children}
    </div>
  );
}
