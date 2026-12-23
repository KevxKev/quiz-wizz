"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { Btn, Columns, G, Laurel, Meander, Panel, StarField, TX } from "@/components/olympus";
import { getSupabaseBrowserClient, getSupabaseSetupMessage } from "@/lib/supabase";

// The host login is a Supabase account whose address is built from the username,
// e.g. "Kevin" → kevin@olympus-night.invalid (".invalid" can never receive mail).
const LOGIN_EMAIL_DOMAIN = "olympus-night.invalid";

export function usernameToLoginEmail(username: string) {
  return `${username.trim().toLowerCase()}@${LOGIN_EMAIL_DOMAIN}`;
}

type GateState = "checking" | "signed-out" | "not-admin" | "admin";

/** Shows its children only to the signed-in host (an account listed in app_admins). */
export function AdminGate({ children }: { children: ReactNode }) {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const [state, setState] = useState<GateState>(() => (supabase ? "checking" : "signed-out"));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState(() => (supabase ? "" : getSupabaseSetupMessage()));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supabase) return;

    let cancelled = false;

    const check = async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!sessionData.session) {
        setState("signed-out");
        return;
      }
      const { data, error } = await supabase.rpc("is_admin");
      if (cancelled) return;
      setState(!error && data === true ? "admin" : "not-admin");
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
    const { error } = await supabase.auth.signInWithPassword({
      email: usernameToLoginEmail(username),
      password,
    });
    setBusy(false);
    if (error) {
      setMessage(
        error.message.toLowerCase().includes("invalid login")
          ? "Wrong username or password."
          : `Could not sign in: ${error.message}`,
      );
      return;
    }
    setPassword("");
  };

  const signOut = async () => {
    await supabase?.auth.signOut();
    setState("signed-out");
  };

  if (state === "admin") {
    return <>{children}</>;
  }

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "13px 16px",
    background: "rgba(255,255,255,.05)",
    border: `1.5px solid ${G}44`,
    borderRadius: 10,
    color: TX,
    fontFamily: "Plus Jakarta Sans,sans-serif",
    fontSize: 17,
    outline: "none",
  };

  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: "32px 20px", position: "relative" }}>
      <StarField />
      <Columns />
      <div style={{ width: "100%", maxWidth: 400, display: "flex", flexDirection: "column", gap: 22, position: "relative", zIndex: 2 }}>
        <div style={{ textAlign: "center" }}>
          <Laurel size={36}>
            <h1 className="gold-shimmer" style={{ fontFamily: "Cinzel,serif", fontSize: 34, fontWeight: 900, letterSpacing: ".1em", margin: 0 }}>
              HOST ONLY
            </h1>
          </Laurel>
          <p style={{ color: `${TX}55`, fontSize: 13, marginTop: 8 }}>
            Sign in to run the TV screen and manage songs.
          </p>
        </div>

        {state === "checking" ? (
          <p style={{ color: `${TX}66`, textAlign: "center" }}>Checking sign-in...</p>
        ) : state === "not-admin" ? (
          <Panel style={{ padding: 22, textAlign: "center", display: "flex", flexDirection: "column", gap: 14 }}>
            <p style={{ color: TX }}>This account can&apos;t host Olympus Night.</p>
            <Btn onClick={() => void signOut()} variant="ghost" size="sm">Sign out</Btn>
          </Panel>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void signIn();
            }}
          >
            <Panel style={{ padding: "24px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
              <Meander side="top" />
              <label style={{ fontSize: 11, letterSpacing: ".2em", color: `${TX}55` }}>
                USERNAME
                <input
                  style={{ ...inputStyle, marginTop: 6 }}
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                />
              </label>
              <label style={{ fontSize: 11, letterSpacing: ".2em", color: `${TX}55` }}>
                PASSWORD
                <input
                  style={{ ...inputStyle, marginTop: 6 }}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              <button
                type="submit"
                disabled={busy}
                style={{
                  marginTop: 4,
                  padding: "14px 0",
                  borderRadius: 10,
                  border: "none",
                  background: `linear-gradient(135deg,#7B5000,${G},#E8C55A)`,
                  color: "#07051a",
                  fontFamily: "Cinzel,serif",
                  fontWeight: 900,
                  fontSize: 17,
                  letterSpacing: ".1em",
                  cursor: busy ? "default" : "pointer",
                  opacity: busy ? 0.6 : 1,
                }}
              >
                {busy ? "SIGNING IN..." : "SIGN IN"}
              </button>
            </Panel>
          </form>
        )}

        {message && <p style={{ color: "#E8A0A0", fontSize: 13, textAlign: "center" }}>{message}</p>}

        <p style={{ textAlign: "center", fontSize: 13 }}>
          <Link href="/join" style={{ color: `${G}cc` }}>Joining a game? Go to the player page</Link>
        </p>
      </div>
    </main>
  );
}

/** Small sign-out button for host pages. */
export function SignOutButton() {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  return (
    <Btn onClick={() => void supabase?.auth.signOut()} variant="ghost" size="sm">
      Sign out
    </Btn>
  );
}
