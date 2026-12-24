"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useContext, useEffect, useRef, useState, type KeyboardEvent } from "react";

import type { Show } from "@/components/olympus3d/CameraRig";
import { DESTINATIONS, type Destination } from "@/components/olympus3d/layout";

import { ARRIVAL, playSound, prepareSounds } from "./stage-sounds";
import { wasAdmitted } from "@/components/AdminGate";
import { savedRoom } from "@/lib/host-room";
import { LyreMark } from "@/components/LyreMark";
import css from "./TvMenu.module.css";
import { TvWorld, TvWorldContext } from "./TvWorld";
import { useLobbyMusic } from "./useLobbyMusic";
import { useSilentScreen } from "./WorldStage";

const PLACES: Record<Destination, { href: string; name: string; about: string; show: Show; flight: number }> = {
  join: { href: "/join", name: "JOIN A GAME", about: "On your phone, with the room code", show: { place: "realm", view: "harbour" }, flight: 1500 },
  // The camera goes on flying while the next page opens; that one leads on to the altar, so the
  // flight goes there at once. Only a TV that still has a room waits at the gate.
  host: { href: "/host", name: "HOST A GAME", about: "On your TV. Create a room and run the show", show: { place: "realm", view: "gate" }, flight: 420 },
  entry: { href: "/submit", name: "ADD ENTRY", about: "Songs, clips and answers for the vault", show: { place: "realm", view: "vault" }, flight: 1700 },
};
const Rehearsals = dynamic(() => import("./Rehearsals"), { ssr: false });
const MENU: Show = { place: "realm", view: "menu" };
const ALTAR: Show = { place: "realm", view: "altar" };

/** The main menu: a view over Olympus. Its three destinations are places in that world, and
    ordinary links at the same time. `onChoose` replaces the navigation (for the preview). */
export function TvMenu({ onChoose }: { onChoose?: (destination: Destination) => void }) {
  const router = useRouter();
  const silent = useSilentScreen();
  const [focus, setFocus] = useState<Destination | null>(null);
  const [leaving, setLeaving] = useState<Destination | null>(null);
  const [night, setNight] = useState(false);
  // The game opens with a flight round Olympus. Any click or key takes the camera to the menu.
  const [hurry, setHurry] = useState(false);
  useEffect(() => {
    const go = () => setHurry(true);
    window.addEventListener("pointerdown", go);
    window.addEventListener("keydown", go);
    return () => { window.removeEventListener("pointerdown", go); window.removeEventListener("keydown", go); };
  }, []);
  useLobbyMusic(undefined, null, null, silent);
  useEffect(() => { if (!silent) prepareSounds(ARRIVAL); }, [silent]);

  useEffect(() => {
    if (!leaving) return;
    const { href, flight } = PLACES[leaving];
    // The player page and, behind its gate, the library are not part of this world: the night
    // closes over it.
    const fade = leaving === "join" || (leaving === "entry" && wasAdmitted()) ? window.setTimeout(() => setNight(true), flight - 450) : undefined;
    const go = window.setTimeout(() => { if (onChoose) onChoose(leaving); else router.push(href); }, flight);
    return () => { window.clearTimeout(fade); window.clearTimeout(go); };
  }, [leaving, onChoose, router]);

  const [toAltar, setToAltar] = useState(false);
  const show: Show = leaving ? (leaving === "host" && toAltar ? ALTAR : PLACES[leaving].show) : { ...MENU, focus, hurry } as Show;
  return (
    <TvWorld show={show} dim={night} lightOnPhones>
      {!silent && <Rehearsals />}
      <Destinations focus={focus} leaving={leaving} onFocus={setFocus} onLeave={(to) => { setToAltar(!savedRoom()); setLeaving(to); }} replaced={onChoose} />
    </TvWorld>
  );
}

function Destinations({ focus, leaving, onFocus, onLeave, replaced }: { focus: Destination | null; leaving: Destination | null; onFocus: (d: Destination | null) => void; onLeave: (d: Destination) => void; replaced?: (d: Destination) => void }) {
  const { scene, calm, signs } = useContext(TvWorldContext);
  const list = useRef<HTMLElement>(null);
  const setSkip = (el: HTMLElement | null) => { signs?.current.splice(DESTINATIONS.length, 1, el); };
  const flies = scene === "ready" && !calm;

  const moveFocus = (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const links = [...(list.current?.querySelectorAll("a") ?? [])], now = links.indexOf(document.activeElement as HTMLAnchorElement);
    links[now < 0 ? 1 : (now + step + links.length) % links.length]?.focus();
  };
  // The arrows work at once, before anything has the focus.
  const arrows = useRef(moveFocus);
  useEffect(() => { arrows.current = moveFocus; });
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => { if (document.activeElement === document.body) arrows.current(event as unknown as KeyboardEvent); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main className={css.stage} data-scene={scene} data-leaving={leaving ? "" : undefined} inert={leaving !== null}>
      <div className={css.scrim} aria-hidden />
      <header className={css.title}>
        <LyreMark className={css.mark} />
        <h1><span>OLYMPUS</span> <span>NIGHT</span></h1>
        <p>MUSIC QUIZ · PARTY EDITION</p>
      </header>
      <nav ref={list} className={css.places} aria-label="Main menu" onKeyDown={moveFocus}>
        {DESTINATIONS.map((name, i) => (
          <div key={name} ref={(el) => { if (signs) signs.current[i] = el; }} className={css.place} data-place={name} data-on={focus === name ? "" : undefined}>
            <Link
              href={PLACES[name].href}
              onPointerEnter={(e) => { if (e.pointerType === "mouse") onFocus(name); }}
              onPointerLeave={(e) => { if (e.pointerType === "mouse" && document.activeElement !== e.currentTarget) onFocus(null); }}
              onFocus={() => onFocus(name)}
              onBlur={() => onFocus(null)}
              onNavigate={(e) => {
                playSound("enter");
                if (flies) { e.preventDefault(); onLeave(name); }
                else if (replaced) { e.preventDefault(); replaced(name); }
              }}
            >
              <strong>{PLACES[name].name}</strong>
              <span>{PLACES[name].about}</span>
            </Link>
          </div>
        ))}
      </nav>
      {scene === "ready" && !calm && <button type="button" ref={setSkip} className={css.skip}>SKIP INTRO</button>}
    </main>
  );
}
