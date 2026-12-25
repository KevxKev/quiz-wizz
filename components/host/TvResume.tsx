"use client";

import { useEffect, useState } from "react";

import type { TemplePhase } from "./TvTemple";

import { useT } from "@/lib/language";
import css from "./TvResume.module.css";

const WORDS: Record<TemplePhase, string> = {
  opening: "THE TEMPLE AWAITS", intro: "THE MUSIC AWAITS", question: "THE MUSIC AWAITS", reveal: "THE SONG AWAITS", worthy: "THE GODS ARE SINGING",
};
const FADE_MS = 550;

/** After a refresh in the middle of a game the browser stays silent until somebody clicks. The
    game goes on meanwhile, in full view; this only asks for the touch. */
export function TvResume({ waiting, phase, roomCode, onResume }: { waiting: boolean; phase: TemplePhase; roomCode: string; onResume: () => void }) {
  const t = useT();
  const [there, setThere] = useState(waiting);
  if (waiting && !there) setThere(true);
  useEffect(() => {
    if (waiting || !there) return;
    const timer = window.setTimeout(() => setThere(false), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [waiting, there]);
  if (!there) return null;
  return (
    <button type="button" autoFocus className={css.resume} data-gone={waiting ? undefined : ""} disabled={!waiting} onClick={onResume} aria-label={t("Return to the game with sound")}>
      <span className={css.words}>
        <small>{t("ROOM")} {roomCode}</small>
        <svg viewBox="0 0 220 220" aria-hidden>
          <circle cx="110" cy="110" r="78" />
          <circle cx="110" cy="110" r="70" className={css.thin} />
          <path d="M101 74v52a13 11 0 1 1-6-9V84l42-9v42a13 11 0 1 1-6-9V84Z" />
        </svg>
        <strong>{t.any(WORDS[phase])}</strong>
        <em>{t("Touch anywhere to hear Olympus again")}</em>
      </span>
    </button>
  );
}
