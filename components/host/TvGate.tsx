"use client";

import Link from "next/link";
import { useContext, useEffect, useRef, type ReactNode } from "react";

import { ARRIVAL, playSound, prepareSounds } from "./stage-sounds";
import css from "./TvGate.module.css";
import { TvWorldContext } from "./TvWorld";
import { useSilentScreen } from "./WorldStage";

/** How long the opening of the doors is shown after signing in. */
const OPENING_MS = 1500;

/** What stands beside the Divine Gate: a title and, where someone has to prove who they are, the
    form for it. The gate itself is part of the 3D world (`view: "gate"` or `"vault"`). `open`: the
    doors swing open; `onPassed` follows when they have, or at once without 3D. */
export function TvGate({ title, lead, open = false, onPassed, children }: { title?: string; lead?: string; open?: boolean; onPassed?: () => void; children?: ReactNode }) {
  const { scene, calm } = useContext(TvWorldContext);
  const passed = useRef(onPassed);
  useEffect(() => { passed.current = onPassed; });
  const silent = useSilentScreen();
  useEffect(() => { if (!silent) prepareSounds(ARRIVAL); }, [silent]);
  const moves = scene === "ready" && !calm;
  useEffect(() => {
    if (!open) return;
    playSound("gate");
    const timer = window.setTimeout(() => passed.current?.(), moves ? OPENING_MS : 0);
    return () => window.clearTimeout(timer);
    // Decided when the doors begin to move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <main className={css.stage} data-scene={scene} data-open={open ? "" : undefined} inert={open}>
      {title && (
        <>
          <div className={css.scrim} aria-hidden />
          <section className={css.column}>
            <header>
              <h1>{title}</h1>
              {lead && <p>{lead}</p>}
            </header>
            {children}
          </section>
        </>
      )}
      <Link href="/" className={css.back}>MAIN MENU</Link>
    </main>
  );
}
export { css as gateStyles };
