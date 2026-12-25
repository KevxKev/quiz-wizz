"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";

import { LanguageSwitch } from "@/components/LanguageSwitch";
import { useHaptics } from "@/lib/haptics";
import { useT } from "@/lib/language";

import css from "./Phone.module.css";

/** Pictures of the real places of the 3D world, made by art/olympus/make_phone_art.mjs. */
export type Place = "gate" | "gate-open" | "temple" | "worthy" | "hall-night" | "hall";
const picture = (place: Place) => `/olympus/phone/${place}.webp`;

type Backdrop = {
  place: Place;
  /** sky: only the stars above that place, as a quiet background for reading. */
  look?: "place" | "sky";
  /** What this screen feels like; colours the light on it. */
  mood?: "night" | "gold" | "wine" | "silver";
  /** Slowly towards the doorway, or through the open gate. */
  journey?: "none" | "climb" | "enter";
  /** Seconds the climb has been going on, for a phone that arrives late. */
  since?: number;
  /** Pictures that will be needed soon. */
  next?: readonly Place[];
};
/** On a computer the joining screens stand in the harbour of the 3D world (host/TvHarbour). */
export const HarbourContext = createContext(false);
const StageContext = createContext<(backdrop: Backdrop) => void>(() => {});

/** The world behind the phone's screens. It stays while the screens change, so one place fades
    into the next. */
export function PhoneStage({ children }: { children: ReactNode }) {
  const [backdrop, setBackdrop] = useState<Backdrop | null>(null);
  const [seen, setSeen] = useState<readonly Place[]>([]);
  const show = useCallback((next: Backdrop) => {
    setBackdrop(next);
    setSeen((before) => (before.includes(next.place) ? before : [...before, next.place]));
  }, []);
  const next = backdrop?.next;
  useEffect(() => {
    if (!next) return;
    const timer = window.setTimeout(() => next.forEach((name) => { new Image().src = picture(name); }), 1500);
    return () => window.clearTimeout(timer);
  }, [next]);

  return (
    <div className={css.desk}>
      <main className={css.phone} data-look={backdrop?.look} data-mood={backdrop?.mood} data-journey={backdrop?.journey} style={{ "--since": `${-(backdrop?.since ?? 0)}s` } as CSSProperties}>
        <div className={css.world} aria-hidden>
          <div className={css.place}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {seen.map((name) => <img key={name} src={picture(name)} alt="" data-place={name} data-on={name === backdrop?.place ? "" : undefined} draggable={false} />)}
          </div>
          <div className={css.shade} />
          <div className={css.motes}>{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ "--i": i, "--x": (i * 37) % 100, "--t": 9 + (i * 5) % 8, "--z": 2 + (i % 3) } as CSSProperties} />)}</div>
        </div>
        <StageContext value={show}>{children}</StageContext>
      </main>
    </div>
  );
}

export type PhoneShellProps = Backdrop & {
  header?: ReactNode;
  /** Something went wrong, but the game goes on. */
  notice?: string;
  /** The notice is good news. */
  good?: boolean;
  children: ReactNode;
};

/** The frame of every phone screen: which place is behind it, the top line, the content. */
export function PhoneShell({ place, look = "place", mood = "night", journey = "none", since = 0, next, header, notice, good = false, children }: PhoneShellProps) {
  const t = useT();
  const show = useContext(StageContext);
  const [from] = useState(since);
  useLayoutEffect(() => show({ place, look, mood, journey, since: from, next }), [show, place, look, mood, journey, from, next]);
  return (
    <>
      <div className={css.column}>
        <header className={css.header}>
          {/* Without a line of its own on the left, the two switches keep clear of a title in the middle. */}
          {header ?? <LanguageSwitch className={css.language} />}
          <div className={css.switches}>{header && <LanguageSwitch />}<Vibration /></div>
        </header>
        {children}
      </div>
      <p className={css.notice} role="status" data-shown={notice ? "" : undefined} data-good={good ? "" : undefined}>{notice && t.any(notice)}</p>
    </>
  );
}

/** Switch for vibration; only there on devices that have it. */
function Vibration() {
  const t = useT();
  const { on, toggle } = useHaptics();
  if (on === null) return null;
  return (
    <button type="button" className={css.vibration} aria-pressed={on} aria-label={t("Vibration")} onClick={toggle}>
      <svg viewBox="0 0 32 32" aria-hidden>
        <rect x="11" y="6" width="10" height="20" rx="2.5" />
        {on ? <path d="M7 11v10M3.5 13.5v5M25 11v10M28.5 13.5v5" /> : <path d="M5 27 27 5" />}
      </svg>
    </button>
  );
}

/** Golden double line with a Greek key in each corner, as on the TV. */
export function Plate({ children, className = "", tone }: { children: ReactNode; className?: string; tone?: "gold" | "wine" | "quiet" }) {
  return (
    <section className={`${css.plate} ${className}`} data-tone={tone}>
      {["tl", "tr", "bl", "br"].map((corner) => (
        <svg key={corner} className={css.corner} data-at={corner} viewBox="0 0 30 30" aria-hidden><path d="M29 2H2v27M29 8H8v14h12v-8h-6" /></svg>
      ))}
      {children}
    </section>
  );
}

/** gold: the one thing to do now. stone: everything else. */
export function PhoneButton({ kind = "gold", className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "gold" | "stone" | "flame" | "wine" }) {
  return <button type="button" {...rest} className={`${css.button} ${className}`} data-kind={kind} />;
}
export function PhoneLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className={css.button} data-kind="gold">{children}</Link>;
}

/** Three small lights: something is on its way. */
export function Waiting() {
  return <span className={css.waiting} aria-hidden><i /><i /><i /></span>;
}
