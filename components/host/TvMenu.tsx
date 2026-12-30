"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useContext, useEffect, useRef, useState, type KeyboardEvent } from "react";

import type { Show } from "@/components/olympus3d/CameraRig";
import { DESTINATIONS, type Destination } from "@/components/olympus3d/layout";

import { ARRIVAL, playSound, prepareSounds } from "./stage-sounds";
import { useCameraPlace } from "@/lib/camera-place";
import { savedRoom } from "@/lib/host-room";
import { enterOlympus, leaveOpening, useOpening } from "@/lib/opening";
import { useInBrowser } from "@/lib/player-session";
import { useHurry } from "@/lib/use-hurry";
import { useAccount } from "@/lib/account";
import { useT } from "@/lib/language";
import { Medallion } from "@/components/account/Medallion";
import { LyreMark } from "@/components/LyreMark";
import { GuideLink } from "@/components/guide/GuideLink";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { HostSettings } from "./HostSettings";
import css from "./TvMenu.module.css";
import { TvWorld, TvWorldContext } from "./TvWorld";
import { fetchMusic, primeMusic, useLobbyMusic } from "./useLobbyMusic";
import { expectWorld, StageContext, useSilentScreen } from "./WorldStage";

const PLACES: Record<Destination, { href: string; name: string; about: string; show: Show; flight: number }> = {
  join: { href: "/join", name: "JOIN A GAME", about: "On your phone, with the room code", show: { place: "realm", view: "harbour" }, flight: 420 },
  // The camera goes on flying while the next page opens; that one leads on to the altar, so the
  // flight goes there at once. Only a TV that still has a room waits at the gate.
  host: { href: "/host", name: "HOST A GAME", about: "On your TV. Create a room and run the show", show: { place: "realm", view: "gate" }, flight: 420 },
  // Through the golden doors, or, without an account, up to them.
  entry: { href: "/entries", name: "LIBRARY OF THE MUSES", about: "Your own songs for the game", show: { place: "library", view: "archive" }, flight: 420 },
};
const Rehearsals = dynamic(() => import("./Rehearsals"), { ssr: false });
const MENU = { place: "realm", view: "menu" } as const;
const ALTAR: Show = { place: "realm", view: "altar" };
const DOORS: Show = { place: "realm", view: "vault" };

expectWorld();

/** The main menu: a view over Olympus. Its three destinations are places in that world, and
    ordinary links at the same time. `onChoose` replaces the navigation (for the preview). */
export function TvMenu({ onChoose }: { onChoose?: (destination: Destination) => void }) {
  const router = useRouter();
  const silent = useSilentScreen();
  const [focus, setFocus] = useState<Destination | null>(null);
  const [leaving, setLeaving] = useState<Destination | null>(null);
  // The game opens with ENTER OLYMPUS and, together with the music, a flight round the islands.
  // From then on any click or key takes the camera to the menu.
  const { scene } = useContext(StageContext);
  const opening = useOpening();
  useEffect(() => leaveOpening, []);
  const flat = scene === "flat", begun = flat || (opening !== "waiting" && scene === "ready");
  const hurry = useHurry(begun);
  // The flight is over, and the menu has come to rest.
  const [rested, setRested] = useState(false);
  useEffect(() => {
    if (!begun) return;
    const timer = window.setTimeout(() => setRested(true), hurry ? 3500 : 18_000);
    return () => window.clearTimeout(timer);
  }, [begun, hurry]);
  useLobbyMusic(undefined, null, null, silent || !(begun || opening === "known"));
  useEffect(() => { if (!silent) prepareSounds(ARRIVAL); }, [silent]);
  // The song is large; it comes after everything that can be seen.
  useEffect(() => { if (!silent && scene === "ready" && opening === "waiting") fetchMusic(); }, [silent, scene, opening]);

  useEffect(() => {
    if (!leaving) return;
    const { href, flight } = PLACES[leaving];
    const go = window.setTimeout(() => { if (onChoose) onChoose(leaving); else router.push(href); }, flight);
    return () => window.clearTimeout(go);
  }, [leaving, onChoose, router]);

  const [film, setFilm] = useState(false); // the film about the game is open: nobody sees the world
  const [toAltar, setToAltar] = useState(false), signedIn = Boolean(useAccount());
  const show: Show = leaving ? (leaving === "host" && toAltar ? ALTAR : leaving === "entry" && !signedIn ? DOORS : PLACES[leaving].show) : { ...MENU, focus, hurry, aerial: opening !== "known" };
  return (
    <TvWorld show={show} paused={film} lightOnPhones hold={opening === "waiting"} cover={!flat && <div className={css.still} data-view={opening === "known" ? "menu" : "opening"} data-calm={opening === "waiting" ? "" : undefined} data-gone={scene === "ready" ? "" : undefined} aria-hidden />}>
      {!silent && !flat && <Rehearsals go={scene === "ready" && !leaving && (opening !== "flying" || rested)} />}
      <Destinations focus={focus} leaving={leaving} onFocus={setFocus} onLeave={(to) => { setToAltar(!savedRoom()); setLeaving(to); }} replaced={onChoose} onFilm={setFilm} />
    </TvWorld>
  );
}

/** The one thing to do before Olympus opens. It may be pressed before everything is there: the
    gates then open by themselves as soon as they can. */
function Enter() {
  const t = useT();
  const { scene } = useContext(TvWorldContext);
  const opening = useOpening(), awake = useInBrowser();
  const waiting = opening === "waiting";
  const enter = () => { primeMusic(); enterOlympus(); };
  const act = useRef(enter);
  useEffect(() => { act.current = enter; });
  useEffect(() => {
    if (!waiting) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.repeat || (event.key !== "Enter" && event.key !== " ") || document.activeElement !== document.body) return;
      event.preventDefault();
      act.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [waiting]);
  if (!awake || scene === "flat" || (!waiting && (opening === "known" || scene === "ready"))) return null;
  return (
    <div className={css.enter} data-ready={scene === "ready" ? "" : undefined}>
      <button type="button" onClick={enter} disabled={!waiting}>{waiting ? t("ENTER OLYMPUS") : t("OLYMPUS AWAKENS")}</button>
      <i aria-hidden />
    </div>
  );
}

function Destinations({ focus, leaving, onFocus, onLeave, replaced, onFilm }: { focus: Destination | null; leaving: Destination | null; onFocus: (d: Destination | null) => void; onLeave: (d: Destination) => void; replaced?: (d: Destination) => void; onFilm: (open: boolean) => void }) {
  const t = useT();
  const { scene, calm, signs } = useContext(TvWorldContext);
  const list = useRef<HTMLElement>(null);
  const setSkip = (el: HTMLElement | null) => { signs?.current.splice(DESTINATIONS.length, 1, el); };
  // On the way back from another place the title waits until the camera has left its gates behind.
  const at = useCameraPlace(), [home, setHome] = useState(false), [begun] = useState(() => scene === "ready" && Boolean(at) && at !== "menu");
  if (!home && (!begun || at === "menu" || scene === "flat")) setHome(true);
  const flies = scene === "ready" && !calm, waiting = useOpening() === "waiting" && scene !== "flat";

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
    <main className={css.stage} data-scene={scene} data-leaving={leaving ? "" : undefined} data-waiting={waiting ? "" : undefined} data-away={home ? undefined : ""} inert={leaving !== null}>
      <div className={css.scrim} aria-hidden />
      <header className={css.title}>
        <LyreMark className={css.mark} />
        <h1><span>OLYMPUS</span> <span>NIGHT</span></h1>
        <p>{t("MUSIC QUIZ · PARTY EDITION")}</p>
      </header>
      <Enter />
      <nav ref={list} className={css.places} aria-label={t("Main menu")} inert={waiting} onKeyDown={moveFocus}>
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
              <strong>{t.any(PLACES[name].name)}</strong>
              <span>{t.any(PLACES[name].about)}</span>
            </Link>
          </div>
        ))}
      </nav>
      {scene !== "loading" && !waiting && (scene === "flat" || calm || at === "menu") && <GuideLink className={css.guide} onOpen={onFilm} />}
      {scene === "ready" && !calm && <button type="button" ref={setSkip} className={css.skip}>{t("SKIP INTRO")}</button>}
      {scene !== "loading" && !waiting && <HostSettings className={css.graphics} />}
      {scene !== "loading" && !waiting && <LanguageSwitch className={css.language} />}
      {scene !== "loading" && !waiting && <Medallion />}
    </main>
  );
}
