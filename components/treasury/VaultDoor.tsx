"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useContext, useEffect, useState, type ReactNode } from "react";

import { LanguageSwitch } from "@/components/LanguageSwitch";
import { AccountPanel } from "@/components/account/AccountPanel";
import { ARRIVAL, playSound, prepareSounds } from "@/components/host/stage-sounds";
import { TvWorld, TvWorldContext } from "@/components/host/TvWorld";
import { useSilentScreen } from "@/components/host/WorldStage";
import { useAccount } from "@/lib/account";
import { useCameraPlace } from "@/lib/camera-place";
import { useT } from "@/lib/language";

import { rememberFor } from "./memory";
import css from "./VaultDoor.module.css";

/** The doors swing open while the panel rises; then the camera goes in. */
const RISE_MS = 750;
/** Nobody waits longer than this for the camera. */
const PATIENCE_MS = 4500;

/** The library's golden doors. Everybody has a library of their own behind them, and opens them by
    signing in; a bronze panel before them says so. */
export function VaultDoor({ children }: { children: ReactNode }) {
  const account = useAccount();
  // Whose library is open. Whoever comes signed in walks straight through.
  const [inside, setInside] = useState<string | null | undefined>(undefined);
  if (inside === undefined && account !== undefined) setInside(account?.id ?? null);
  if (account === null && inside) setInside(null);
  const id = account?.id, rising = Boolean(id) && inside !== undefined && inside !== id;
  useEffect(() => {
    if (!rising || !id) return;
    playSound("gate");
    const timer = window.setTimeout(() => setInside(id), RISE_MS);
    return () => window.clearTimeout(timer);
  }, [rising, id]);

  if (id && inside === id) return <Inside key={id} owner={id}>{children}</Inside>;
  return (
    <div className={css.place}>
      {inside !== undefined && (
        <TvWorld show={{ place: "realm", view: "vault", open: rising }} lightOnPhones>
          <Panel rising={rising} />
        </TvWorld>
      )}
    </div>
  );
}

function Inside({ owner, children }: { owner: string; children: ReactNode }) {
  useState(() => rememberFor(owner)); // before anything in the library is drawn
  return <>{children}</>;
}

function Panel({ rising }: { rising: boolean }) {
  const t = useT();
  const { scene, calm } = useContext(TvWorldContext);
  const silent = useSilentScreen(), at = useCameraPlace(), path = usePathname();
  const [late, setLate] = useState(false), [asking, setAsking] = useState<"sign-in" | "register" | null>(null);
  useEffect(() => { if (!silent) prepareSounds(ARRIVAL); }, [silent]);
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), PATIENCE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const shown = scene === "flat" || (scene === "ready" && (calm || at === "vault")) || late;

  return (
    <main className={css.stage} data-shown={shown ? "" : undefined} data-rising={rising ? "" : undefined}>
      <div className={css.hang}>
        <section className={css.panel} inert={!shown || rising}>
          {["tl", "tr", "bl", "br"].map((corner) => <span key={corner} className={css.stud} data-corner={corner} aria-hidden><Bunch /></span>)}
          <h1>{t("A LIBRARY")}{" "}<span>{t("OF YOUR OWN")}</span></h1>
          <i className={css.rule} aria-hidden />
          <p>{t("Keep the songs you want to bring to Olympus. Only you can open these doors.")}</p>
          <div>
            <button type="button" data-main="" onClick={() => setAsking("sign-in")}>{t("SIGN IN")}</button>
            <button type="button" onClick={() => setAsking("register")}>{t("CREATE AN ACCOUNT")}</button>
          </div>
        </section>
      </div>
      <Link href="/" className={css.back}><span aria-hidden>←</span>{" "}{t("BACK TO MAIN MENU")}</Link>
      <LanguageSwitch className={css.language} />
      {asking && !rising && <AccountPanel to={path} first={asking} onSignedIn={() => setAsking(null)} onClose={() => setAsking(null)} />}
    </main>
  );
}

/** A stud in the shape of a bunch of grapes, cast in bronze. */
function Bunch() {
  return (
    <svg viewBox="0 0 30 34" aria-hidden>
      <path d="M15 8C15 4 17 2 21 2M15 7c-4-5-9-4-11-2 3 4 7 5 11 2Z" />
      {[[8, 13], [15, 12.5], [22, 13], [11.5, 19], [18.5, 19], [15, 25]].map(([x, y]) => <g key={`${x}-${y}`}><circle cx={x} cy={y} r="4.2" /><circle cx={x - 1.3} cy={y - 1.5} r="1.2" /></g>)}
    </svg>
  );
}
