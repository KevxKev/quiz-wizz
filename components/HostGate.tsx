"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { gateStyles as css, TvGate } from "@/components/host/TvGate";
import { Frame, TvWorld } from "@/components/host/TvWorld";
import ui from "@/components/host/TvWorld.module.css";
import { ensureGuestPass } from "@/lib/guest-pass";
import { getSupabaseBrowserClient, getSupabaseSetupMessage } from "@/lib/supabase";
import { useT } from "@/lib/language";

const GATE = { place: "realm", view: "gate" } as const;

/** What stands beside the gate when the game server cannot be reached. */
export function ClosedGate({ problem, onRetry }: { problem: string; onRetry: () => void }) {
  const t = useT();
  return (
    <TvGate title={t("THE DIVINE GATE")} lead={t("The gate stays closed for now.")}>
      <Frame className={css.notice}>
        <p role="alert">{t.any(problem)}</p>
        <button type="button" className={ui.primary} onClick={onRetry}>{t("TRY AGAIN")}</button>
      </Frame>
    </TvGate>
  );
}

/** Nobody signs in to play. The TV gets an invisible guest pass, kept in this browser, which
    lets it control the rooms it creates and no others. */
export function HostGate({ children }: { children: ReactNode }) {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState(() => (supabase ? "" : getSupabaseSetupMessage()));

  const enter = useCallback(async () => {
    if (!supabase) return;
    const message = await ensureGuestPass();
    setProblem(message);
    setReady(!message);
  }, [supabase]);

  useEffect(() => {
    if (!supabase) return;
    const first = window.setTimeout(() => void enter(), 0);
    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      // Run outside the callback: calling Supabase inside it can deadlock.
      if (event === "SIGNED_OUT") window.setTimeout(() => void enter(), 0);
    });
    return () => {
      window.clearTimeout(first);
      listener.subscription.unsubscribe();
    };
  }, [enter, supabase]);

  if (ready) return <>{children}</>;

  // Usually over in a moment: the gate opens by itself. It only holds when something is wrong.
  return (
    <div style={{ position: "relative", height: "100vh", overflow: "hidden" }}>
      <TvWorld show={GATE} wait={!problem}>
        {problem ? (
          <ClosedGate problem={problem} onRetry={() => void enter()} />
        ) : <TvGate />}
      </TvWorld>
    </div>
  );
}
