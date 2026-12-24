"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { gateStyles as css, TvGate } from "@/components/host/TvGate";
import { Frame, TvWorld } from "@/components/host/TvWorld";
import ui from "@/components/host/TvWorld.module.css";
import { formatSupabaseErrorMessage, getSupabaseBrowserClient, getSupabaseSetupMessage } from "@/lib/supabase";

type Client = NonNullable<ReturnType<typeof getSupabaseBrowserClient>>;

const GATE = { place: "realm", view: "gate" } as const;

let pending: Promise<string> | null = null;

/** Makes sure this browser has a pass; resolves to what went wrong in plain words, or "" when all is well. */
function ensureGuestPass(supabase: Client) {
  pending ??= (async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) return "";
    const { error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
    return "";
  })()
    .catch((error: { status?: number }) => (error.status === 429
      ? "Too many screens have opened Olympus from here. Please wait a few minutes and try again."
      : formatSupabaseErrorMessage(error, "Olympus cannot be reached right now. Please try again in a moment.")))
    .finally(() => { pending = null; });
  return pending;
}

/** What stands beside the gate when the game server cannot be reached. */
export function ClosedGate({ problem, onRetry }: { problem: string; onRetry: () => void }) {
  return (
    <TvGate title="THE DIVINE GATE" lead="The gate stays closed for now.">
      <Frame className={css.notice}>
        <p role="alert">{problem}</p>
        <button type="button" className={ui.primary} onClick={onRetry}>TRY AGAIN</button>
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
    const message = await ensureGuestPass(supabase);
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
