"use client";

import Link from "next/link";
import { useContext, useEffect, useRef } from "react";

import { ARRIVAL, playSound, prepareSounds } from "./stage-sounds";
import gate from "./TvGate.module.css";

import { useT } from "@/lib/language";
import css from "./TvSummoning.module.css";
import { TvWorldContext } from "./TvWorld";
import ui from "./TvWorld.module.css";

/** The Summoning: the altar between the Divine Gate and the temple, where a room is created. The
    altar's light and the flight to the lobby belong to the 3D world. */
export function TvSummoning({ creating, message, onCreateRoom }: { creating: boolean; message?: string; onCreateRoom: () => void }) {
  const t = useT();
  const { scene, calm } = useContext(TvWorldContext);
  useEffect(() => prepareSounds(ARRIVAL), []);

  // The doors open in front of the camera as soon as there is something to see.
  const arrives = scene === "ready" && !calm;
  useEffect(() => { if (arrives) playSound("gate"); }, [arrives]);
  // This screen goes when the room is there; leaving for the main menu does not count.
  const summoning = useRef(creating);
  useEffect(() => { summoning.current = creating; }, [creating]);
  useEffect(() => () => { if (summoning.current) playSound("summon"); }, []);

  return (
    <main className={css.stage} data-scene={scene}>
      <div className={css.scrim} aria-hidden />
      <section className={css.call} data-creating={creating ? "" : undefined}>
        <h1>{t("THE SUMMONING")}</h1>
        <p role="status">{(message && t.any(message)) || (creating ? t("The sanctuary awakens") : t("Open a room, then light the sanctuary with your friends."))}</p>
        <button type="button" className={ui.primary} data-calling={creating ? undefined : ""} onClick={onCreateRoom} disabled={creating}>
          {creating ? t("SUMMONING") : t("CREATE ROOM")}
        </button>
      </section>
      <Link href="/" className={gate.back}>{t("MAIN MENU")}</Link>
    </main>
  );
}
