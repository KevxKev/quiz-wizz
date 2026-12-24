"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, type ComponentProps, type CSSProperties, type ReactNode } from "react";

import { playSound, prepareSounds, TREASURY } from "@/components/host/stage-sounds";
import { useSilentScreen } from "@/components/host/WorldStage";
import { LyreMark } from "@/components/LyreMark";
import { getSupabaseBrowserClient } from "@/lib/supabase";

import css from "./Treasury.module.css";
import { forgetEverything } from "./memory";

export type Room = "library" | "scriptorium";
/** In the preview the links do not leave the page. */
export const LeadContext = createContext<((href: string) => void) | null>(null);

/** A link between the two rooms, or out of them. */
export function Way({ href, onNavigate, ...rest }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const lead = useContext(LeadContext);
  return <Link href={href} onNavigate={(event) => { onNavigate?.(event); if (lead) { event.preventDefault(); lead(href); } }} {...rest} />;
}

// Where the flames stand in the pictures, in percent, and how far away (build_library.py prints it).
const FLAMES: Record<Room, [number, number, number][]> = {
  library: [[3.1, 18.9, 7.7], [20.6, 18.3, 12.3], [28.6, 17.9, 16.9], [33.2, 17.8, 21.5], [36.2, 17.7, 26.1], [38.2, 17.6, 30.7], [96.9, 18.9, 7.7], [79.4, 18.3, 12.3], [71.4, 17.9, 16.9], [66.8, 17.8, 21.5], [63.8, 17.7, 26.1], [61.8, 17.6, 30.7], [44.8, 24.0, 27.6], [55.2, 24.0, 27.6]],
  scriptorium: [[19.8, 25.3, 7.5], [8.5, 4.5, 8.0], [23.6, 2.9, 12.6], [30.7, 2.1, 17.2], [34.8, 1.7, 21.8], [91.5, 4.5, 8.0], [76.4, 2.9, 12.6], [69.3, 2.1, 17.2], [65.2, 1.7, 21.8], [43.0, 10.6, 18.8], [57.0, 10.6, 18.8]],
};

/** The hall behind both rooms: two photographs of one place, so that going to the desk is a few
    steps forward. */
export function Treasury({ room, children }: { room: Room; children: ReactNode }) {
  const silent = useSilentScreen();
  useEffect(() => { if (!silent) prepareSounds(TREASURY); }, [silent]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    playSound("page");
  }, [room]);

  return (
    <div className={css.treasury} data-room={room}>
      <div className={css.hall} aria-hidden>
        {(["library", "scriptorium"] as const).map((name) => (
          <div key={name} className={css.picture} data-view={name} data-shown={name === room ? "" : undefined}>
            {FLAMES[name].map(([x, y, far], i) => <i key={i} style={{ left: `${x}%`, top: `${y}%`, "--far": far, animationDelay: `${i * -0.73}s` } as CSSProperties} />)}
          </div>
        ))}
        <div className={css.veil} />
        <div className={css.dust}>{[...Array(14)].map((_, i) => <i key={i} style={{ left: `${(i * 37 + 9) % 100}%`, animationDuration: `${17 + (i * 5) % 13}s`, animationDelay: `${i * -2.3}s` }} />)}</div>
      </div>
      <nav className={css.bar} aria-label="Song archive">
        <Way href="/" className={css.home}><LyreMark /><span>MAIN MENU</span></Way>
        <div className={css.rooms}>
          <Way href="/entries" aria-current={room === "library" ? "page" : undefined}>LIBRARY</Way>
          <Way href="/submit" aria-current={room === "scriptorium" ? "page" : undefined}>SCRIPTORIUM</Way>
        </div>
        <button type="button" className={css.signOut} onClick={() => { forgetEverything(); void getSupabaseBrowserClient()?.auth.signOut(); }}>Sign out</button>
      </nav>
      {children}
    </div>
  );
}

/** Both rooms by their address. */
export function TreasuryRooms({ children }: { children: ReactNode }) {
  return <Treasury room={usePathname().startsWith("/submit") ? "scriptorium" : "library"}>{children}</Treasury>;
}
