"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";

import { holdMusic } from "@/components/host/useLobbyMusic";
import { useT } from "@/lib/language";

import css from "./GuideLink.module.css";

// The player is a download of its own, and the film is asked for only by the player.
const GuideFilm = dynamic(() => import("./GuideFilm"), { ssr: false });

/** First time in Olympus? A quiet line in the main menu that opens the film about the game.
    `onOpen` tells the menu, which need not draw its world behind it. */
export function GuideLink({ className = "", onOpen }: { className?: string; onOpen?: (open: boolean) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null), told = useRef(onOpen);
  useEffect(() => { told.current = onOpen; });
  useEffect(() => {
    if (!open) return;
    const back = button.current, letGo = holdMusic();
    told.current?.(true);
    return () => { letGo(); told.current?.(false); back?.focus({ preventScroll: true }); };
  }, [open]);
  const close = useCallback(() => setOpen(false), []);
  return (
    <div className={`${css.guide} ${className}`}>
      <button ref={button} type="button" onClick={() => setOpen(true)}>
        <span>{t("First time in Olympus?")}</span>
        <strong><svg viewBox="0 0 16 16" aria-hidden><path d="M3.5 2.2 13 8l-9.5 5.8z" /></svg>{t("Discover how to play")}</strong>
      </button>
      {open && <GuideFilm onClose={close} />}
    </div>
  );
}
