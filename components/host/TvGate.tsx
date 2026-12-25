"use client";

import Link from "next/link";
import { useContext, useEffect, type ReactNode } from "react";

import { ARRIVAL, prepareSounds } from "./stage-sounds";

import { useT } from "@/lib/language";
import css from "./TvGate.module.css";
import { TvWorldContext } from "./TvWorld";
import { useSilentScreen } from "./WorldStage";

/** What stands beside the Divine Gate when it has something to say. The gate itself is part of the
    3D world (`view: "gate"`). */
export function TvGate({ title, lead, children }: { title?: string; lead?: string; children?: ReactNode }) {
  const t = useT();
  const { scene } = useContext(TvWorldContext);
  const silent = useSilentScreen();
  useEffect(() => { if (!silent) prepareSounds(ARRIVAL); }, [silent]);

  return (
    <main className={css.stage} data-scene={scene}>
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
      <Link href="/" className={css.back}>{t("MAIN MENU")}</Link>
    </main>
  );
}
export { css as gateStyles };
