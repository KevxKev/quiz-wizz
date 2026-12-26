"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";

import { playSound, prepareSounds, TREASURY } from "@/components/host/stage-sounds";
import { QUIET } from "@/components/olympus3d/mood";
import { Slot } from "@/components/host/TvWorld";
import { StageContext, useSilentScreen } from "@/components/host/WorldStage";
import { useCameraPlace } from "@/lib/camera-place";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { LyreMark } from "@/components/LyreMark";
import { AccountPanel } from "@/components/account/AccountPanel";
import { useAccount } from "@/lib/account";
import { useT } from "@/lib/language";
import { grandStore, songStore, type SongStore } from "@/lib/song-store";

import { turnTo, type Shelf } from "./memory";
import css from "./Treasury.module.css";

export type Room = "library" | "scriptorium";
const NONE: [] = [];
/** In the preview the links do not leave the page. */
export const LeadContext = createContext<((href: string) => void) | null>(null);

/** Which library is open. It is part of the address, so that reloading a page stays in it. */
const ShelfContext = createContext<Shelf>("own");
export const useShelf = () => useContext(ShelfContext);
/** The songs of the open library, unless the page brings its own. */
export const useStore = (own?: SongStore) => { const shelf = useShelf(); return own ?? (shelf === "grand" ? grandStore : songStore); };

/** A link between the two rooms, or out of them. It stays in the open library unless `shelf` names the other. */
export function Way({ href: to, shelf, onNavigate, ...rest }: Omit<ComponentProps<typeof Link>, "href"> & { href: string; shelf?: Shelf }) {
  const lead = useContext(LeadContext), here = useShelf();
  const href = (shelf ?? here) === "grand" && to !== "/" ? `${to}${to.includes("?") ? "&" : "?"}library=grand` : to;
  return <Link href={href} onNavigate={(event) => { onNavigate?.(event); if (lead) { event.preventDefault(); lead(href); } }} {...rest} />;
}

const VIEWS = { library: { place: "library", view: "archive" }, scriptorium: { place: "library", view: "desk" } } as const;
/** An address opened directly shows its page first; the world behind it follows this much later. */
const AFTER_MS = 900;
/** Nobody waits longer than this for the camera. */
const PATIENCE_MS = 5200;

/** The hall behind both rooms. On a computer it is the library of the 3D world: from the main menu
    the camera comes in through the golden doors, and between the shelves and the desk it turns.
    Phones, the 2D version and the first moments show two pictures of the same place instead. */
export function Treasury({ room, corner, children }: { room: Room; corner?: ReactNode; children: ReactNode }) {
  const t = useT();
  const silent = useSilentScreen();
  const { scene, calm } = useContext(StageContext);
  const world = !silent && scene === "ready";
  const [soon, setSoon] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSoon(true), AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);
  // The panels come when the camera has nearly arrived, or at once when somebody wants to begin.
  const at = useCameraPlace(), there = !world || calm || at === "archive" || at === "desk";
  const [shown, setShown] = useState(there);
  if (there && !shown) setShown(true);
  useEffect(() => {
    if (shown) return;
    const show = () => setShown(true), timer = window.setTimeout(show, PATIENCE_MS);
    window.addEventListener("pointerdown", show);
    window.addEventListener("keydown", show);
    return () => { window.clearTimeout(timer); window.removeEventListener("pointerdown", show); window.removeEventListener("keydown", show); };
  }, [shown]);

  useEffect(() => { if (!silent) prepareSounds(TREASURY); }, [silent]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    playSound("page");
  }, [room]);

  return (
    <div className={css.treasury} data-room={room} data-world={world ? "" : undefined} data-shown={shown ? "" : undefined}>
      <div className={css.hall} aria-hidden>
        {!silent && <Slot className={css.world} show={VIEWS[room]} wait={!soon} flames={NONE} power={0} encores={0} listening={false} stage={QUIET} paused={false} hold={false} />}
        {(["library", "scriptorium"] as const).map((name) => (
          <div key={name} className={css.picture} data-view={name} data-shown={name === room ? "" : undefined} />
        ))}
        <div className={css.veil} />
        <div className={css.dust}>{[...Array(14)].map((_, i) => <i key={i} style={{ left: `${(i * 37 + 9) % 100}%`, animationDuration: `${17 + (i * 5) % 13}s`, animationDelay: `${i * -2.3}s` }} />)}</div>
      </div>
      <nav className={css.bar} aria-label={t("Song archive")}>
        <Way href="/" className={css.home}><LyreMark /><span>{t("MAIN MENU")}</span></Way>
        <div className={css.rooms}>
          <Way href="/entries" aria-current={room === "library" ? "page" : undefined}>{t("LIBRARY")}</Way>
          <Way href="/submit" aria-current={room === "scriptorium" ? "page" : undefined}>{t("SCRIPTORIUM")}</Way>
        </div>
        <div className={css.corner}><LanguageSwitch className={css.language} />{corner}</div>
      </nav>
      {children}
    </div>
  );
}

/** Whose library this is, and the way to the profile and out. */
function Keeper() {
  const t = useT();
  const account = useAccount(), [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={css.keeper} aria-label={t("Your account")} onClick={() => setOpen(true)}>{account?.playerName || t("ACCOUNT")}</button>
      {open && <AccountPanel to="/entries" onClose={() => setOpen(false)} />}
    </>
  );
}
/** Both rooms by their address. */
export function TreasuryRooms({ children }: { children: ReactNode }) {
  const asked = useSearchParams().get("library") === "grand", keeper = useAccount()?.keeper;
  const shelf = asked && keeper ? "grand" : "own";
  return (
    <ShelfContext value={shelf}>
      <Treasury room={usePathname().startsWith("/submit") ? "scriptorium" : "library"} corner={<Keeper />}>
        {!(asked && keeper === null) && <Shelves key={shelf} shelf={shelf}>{children}</Shelves>}
      </Treasury>
    </ShelfContext>
  );
}
function Shelves({ shelf, children }: { shelf: Shelf; children: ReactNode }) {
  useState(() => turnTo(shelf)); // before anything of this library is drawn
  return <>{children}</>;
}
