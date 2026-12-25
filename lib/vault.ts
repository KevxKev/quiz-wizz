import { useSyncExternalStore } from "react";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { formatSupabaseErrorMessage, getSupabaseSetupMessage, hasSupabaseEnv } from "@/lib/supabase";

// The song library belongs to its keeper. The keeper signs in with a connection of their own, so
// the TV's invisible guest pass, and any room it holds, stay as they are. The database checks every
// request again: without the keeper's sign-in it gives out no song at all.

const KEY = "olympus-vault";
/** Kept in this tab only: closing it locks the vault. */
const spare = new Map<string, string>(); // for browsers that keep nothing
const tab = {
  getItem: (key: string) => { try { return window.sessionStorage.getItem(key); } catch { return spare.get(key) ?? null; } },
  setItem: (key: string, value: string) => { try { window.sessionStorage.setItem(key, value); } catch { spare.set(key, value); } },
  removeItem: (key: string) => { spare.delete(key); try { window.sessionStorage.removeItem(key); } catch { /* nothing was kept */ } },
};

let open: boolean | null = null;
const listeners = new Set<() => void>();
const set = (next: boolean) => { if (next === open) return; open = next; for (const listener of listeners) listener(); };
const watch = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
/** Is the keeper signed in? null on the server and at the very first moment: not known yet. */
export const useVault = () => useSyncExternalStore<boolean | null>(watch, () => open ??= Boolean(tab.getItem(KEY)), () => null);

let client: SupabaseClient | null = null;
export function getVaultClient() {
  if (!hasSupabaseEnv()) return null;
  if (!client) {
    client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { storageKey: KEY, storage: tab, detectSessionInUrl: false } });
    client.auth.onAuthStateChange((event) => { if (event === "SIGNED_OUT") set(false); });
  }
  return client;
}

/** Resolves to what went wrong in plain words, or "" when the vault may open (`openVault`). */
export async function unlockVault(username: string, password: string) {
  const vault = getVaultClient();
  if (!vault) return getSupabaseSetupMessage();
  const name = username.trim(), email = name.includes("@") ? name : `${name.toLowerCase()}@olympus-night.invalid`;
  const { error } = await vault.auth.signInWithPassword({ email, password });
  if (error?.status === 429) return "Too many attempts. Please wait a few minutes.";
  if (error?.status === 400) return "Wrong username or password.";
  if (error) return formatSupabaseErrorMessage(error, "Olympus cannot be reached right now. Please try again in a moment.");
  const { data: keeper, error: unsure } = await vault.rpc("is_admin");
  if (keeper === true) return "";
  await vault.auth.signOut({ scope: "local" });
  return unsure ? formatSupabaseErrorMessage(unsure, "Olympus cannot be reached right now. Please try again in a moment.") : "Wrong username or password.";
}
export const openVault = () => set(true);
export function lockVault() {
  set(false);
  void getVaultClient()?.auth.signOut({ scope: "local" });
  tab.removeItem(KEY);
}
