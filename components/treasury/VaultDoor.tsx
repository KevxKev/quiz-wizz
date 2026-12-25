"use client";

import Link from "next/link";
import { useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { ARRIVAL, playSound, prepareSounds } from "@/components/host/stage-sounds";
import { TvWorld, TvWorldContext } from "@/components/host/TvWorld";
import { useSilentScreen } from "@/components/host/WorldStage";
import { useCameraPlace } from "@/lib/camera-place";
import { openVault, unlockVault, useVault } from "@/lib/vault";

import css from "./VaultDoor.module.css";

/** The doors swing open while the panel rises; then the camera goes in. */
const RISE_MS = 750;
/** Nobody waits longer than this for the camera. */
const PATIENCE_MS = 4500;

/** The library's golden doors. For everybody but its keeper they stay closed, behind a bronze panel
    that says so. The grapes in its upper left corner turn it round. */
export function VaultDoor({ children }: { children: ReactNode }) {
  const open = useVault();
  const [rising, setRising] = useState(false);
  if (open && rising) setRising(false); // for the next time it is locked
  if (open) return <>{children}</>;
  return (
    <div className={css.place}>
      {open === false && (
        <TvWorld show={{ place: "realm", view: "vault", open: rising }} lightOnPhones>
          <Panel rising={rising} onOpen={() => { setRising(true); window.setTimeout(openVault, RISE_MS); }} />
        </TvWorld>
      )}
    </div>
  );
}

function Panel({ rising, onOpen }: { rising: boolean; onOpen: () => void }) {
  const { scene, calm } = useContext(TvWorldContext);
  const silent = useSilentScreen(), at = useCameraPlace();
  const [late, setLate] = useState(false), [turned, setTurned] = useState(false);
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const name = useRef<HTMLInputElement>(null), back = useRef<HTMLAnchorElement>(null);
  useEffect(() => { if (!silent) prepareSounds(ARRIVAL); }, [silent]);
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), PATIENCE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const shown = scene === "flat" || (scene === "ready" && (calm || at === "vault")) || late;

  useEffect(() => { if (turned) name.current?.focus({ preventScroll: true }); }, [turned]);
  const turn = (to: boolean) => { playSound("enter"); setProblem(""); setTurned(to); if (!to) back.current?.focus({ preventScroll: true }); };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || rising) return;
    const form = event.currentTarget, data = new FormData(form);
    setBusy(true);
    setProblem("");
    const wrong = await unlockVault(String(data.get("username") ?? ""), String(data.get("password") ?? "")).catch(() => "Olympus cannot be reached right now. Please try again in a moment.");
    setBusy(false);
    if (!wrong) { playSound("gate"); onOpen(); return; }
    setProblem(wrong);
    form.querySelector<HTMLInputElement>("[name=password]")?.select();
  };

  return (
    <main className={css.stage} data-shown={shown ? "" : undefined} data-rising={rising ? "" : undefined}>
      <div className={css.hang}>
        <div className={css.panel} data-turned={turned ? "" : undefined}>
          <section className={css.face} inert={turned || !shown}>
            {/* A secret: nothing gives it away, neither the pointer nor the Tab key. */}
            <button type="button" tabIndex={-1} className={css.stud} data-corner="tl" aria-label="Bronze grapes" onClick={() => turn(true)}><Bunch /></button>
            {["tr", "bl", "br"].map((corner) => <span key={corner} className={css.stud} data-corner={corner} aria-hidden><Bunch /></span>)}
            <i className={css.rule} aria-hidden />
            <h1>UNDER <span>CONSTRUCTION</span></h1>
            <i className={css.rule} aria-hidden />
            <p>THE MUSES ARE STILL AT WORK</p>
          </section>
          <section className={`${css.face} ${css.behind}`} inert={!turned || rising} onKeyDown={(event) => { if (event.key === "Escape") turn(false); }}>
            {["tl", "tr", "bl", "br"].map((corner) => <span key={corner} className={css.stud} data-corner={corner} aria-hidden><Bunch /></span>)}
            {turned && (
              <form onSubmit={(event) => void submit(event)}>
                <h2>FOR THE KEEPER</h2>
                <label><span>USERNAME</span><input ref={name} name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required /></label>
                <label><span>PASSWORD</span><input name="password" type="password" autoComplete="current-password" required /></label>
                <p role="alert">{problem}</p>
                <div>
                  <button type="button" onClick={() => turn(false)}>BACK</button>
                  <button type="submit" data-main="" disabled={busy}>{busy ? "ONE MOMENT…" : "OPEN THE DOORS"}</button>
                </div>
              </form>
            )}
          </section>
        </div>
      </div>
      <Link ref={back} href="/" className={css.back}><span aria-hidden>←</span> BACK TO MAIN MENU</Link>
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
