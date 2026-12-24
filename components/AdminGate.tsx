"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { gateStyles as css, TvGate } from "@/components/host/TvGate";
import { Frame, TvWorld } from "@/components/host/TvWorld";
import ui from "@/components/host/TvWorld.module.css";
import { useLobbyMusic } from "@/components/host/useLobbyMusic";
import { useSilentScreen } from "@/components/host/WorldStage";
import { getSupabaseBrowserClient, getSupabaseSetupMessage } from "@/lib/supabase";

// The song manager's login is a Supabase account whose address is built from the username,
// e.g. "Kevin" → kevin@olympus-night.invalid (".invalid" can never receive mail).
const LOGIN_EMAIL_DOMAIN = "olympus-night.invalid";

export function usernameToLoginEmail(username: string) {
  return `${username.trim().toLowerCase()}@${LOGIN_EMAIL_DOMAIN}`;
}

/** "opening": the right password was given and the doors are swinging open. */
export type GateState = "checking" | "signed-out" | "not-admin" | "opening" | "admin";

/** This tab has passed the gate before: coming back, nobody waits while the account is checked
    once more. The database checks every single request in any case. */
let admitted = false;
export const wasAdmitted = () => admitted;

/** Protects the song list: shows its children only to an account listed in app_admins. */
export function AdminGate({ children }: { children: ReactNode }) {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const [state, setState] = useState<GateState>(() => (!supabase ? "signed-out" : admitted ? "admin" : "checking"));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState(() => (supabase ? "" : getSupabaseSetupMessage()));
  const [busy, setBusy] = useState(false);
  const signedInHere = useRef(false);
  useEffect(() => { if (state !== "checking") admitted = state === "admin"; }, [state]);

  useEffect(() => {
    if (!supabase) return;

    let cancelled = false;

    const check = async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      if (cancelled) return;
      // A TV's automatic guest pass can't manage songs: offer the sign-in form.
      if (!sessionData.session || sessionData.session.user.is_anonymous) {
        setState("signed-out");
        return;
      }
      const { data, error } = await supabase.rpc("is_admin");
      if (cancelled) return;
      if (error || data !== true) {
        setState("not-admin");
        return;
      }
      // The doors open for someone who has just signed in, and never delay anyone else.
      setState((now) => (now === "admin" || !signedInHere.current ? "admin" : "opening"));
    };

    void check();

    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        setState("signed-out");
      } else if (event === "SIGNED_IN") {
        // Run outside the callback: calling Supabase inside it can deadlock.
        window.setTimeout(() => void check(), 0);
      }
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, [supabase]);

  const signIn = async () => {
    if (!supabase) return;
    if (!username.trim() || !password) {
      setMessage("Enter your username and password.");
      return;
    }
    setBusy(true);
    setMessage("");
    signedInHere.current = true;
    const { error } = await supabase.auth.signInWithPassword({
      email: usernameToLoginEmail(username),
      password,
    });
    setBusy(false);
    if (error) {
      signedInHere.current = false;
      setMessage(
        error.message.toLowerCase().includes("invalid login")
          ? "Wrong username or password."
          : `Could not sign in: ${error.message}`,
      );
      return;
    }
    setPassword("");
  };

  const enter = useCallback(() => {
    signedInHere.current = false;
    setState("admin");
  }, []);

  const signOut = async () => {
    await supabase?.auth.signOut();
    setState("signed-out");
  };

  if (state === "admin") {
    return <>{children}</>;
  }

  return (
    <VaultGate
      state={state}
      username={username}
      password={password}
      message={message}
      busy={busy}
      onUsername={setUsername}
      onPassword={setPassword}
      onSignIn={() => void signIn()}
      onSignOut={() => void signOut()}
      onPassed={enter}
    />
  );
}

export type VaultGateProps = {
  state: Exclude<GateState, "admin">;
  username: string;
  password: string;
  message: string;
  busy: boolean;
  onUsername: (value: string) => void;
  onPassword: (value: string) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onPassed: () => void;
};

/** The Divine Gate in front of the song vault, with the sign-in beside it. Only looks; the
    account itself is checked above. */
export function VaultGate({ state, username, password, message, busy, onUsername, onPassword, onSignIn, onSignOut, onPassed }: VaultGateProps) {
  const silent = useSilentScreen();
  useLobbyMusic(undefined, null, null, silent);
  const open = state === "opening";
  // Behind the doors another picture begins: the night closes just before.
  const [dusk, setDusk] = useState(false);
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => setDusk(true), 1080);
    return () => { window.clearTimeout(timer); setDusk(false); };
  }, [open]);
  return (
    <div style={{ position: "relative", height: "100dvh", overflow: "hidden" }}>
      <TvWorld show={{ place: "realm", view: "vault", open }} wait={state === "checking"} dim={dusk} lightOnPhones>
        {state === "checking" ? <TvGate /> : (
          <TvGate title="THE LIBRARY OF THE MUSES" lead="Sign in to care for the songs. Playing needs no account." open={open} onPassed={onPassed}>
            {state === "not-admin" ? (
              <Frame className={css.notice}>
                <p>This account can&apos;t manage songs.</p>
                <button type="button" className={css.quiet} onClick={onSignOut}>Sign out</button>
              </Frame>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  onSignIn();
                }}
              >
                <Frame className={css.form}>
                  <label>
                    USERNAME
                    <input autoComplete="username" autoCapitalize="none" value={username} onChange={(event) => onUsername(event.target.value)} />
                  </label>
                  <label>
                    PASSWORD
                    <input type="password" autoComplete="current-password" value={password} onChange={(event) => onPassword(event.target.value)} />
                  </label>
                  <button type="submit" className={ui.primary} disabled={busy}>{busy ? "SIGNING IN..." : "SIGN IN"}</button>
                </Frame>
              </form>
            )}
            <p className={css.error} role="alert">{message}</p>
            <p className={css.aside}><Link href="/join">Joining a game? Go to the player page</Link></p>
          </TvGate>
        )}
      </TvWorld>
    </div>
  );
}
