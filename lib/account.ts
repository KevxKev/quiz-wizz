import { useSyncExternalStore } from "react";

import { createClient, type AuthError, type SupabaseClient } from "@supabase/supabase-js";

import { language, onLanguage } from "@/lib/language";
import { getSupabaseSetupMessage, hasSupabaseEnv, isConnectionError, logProblem } from "@/lib/supabase";

// A player's account: their name and their own songs. Playing and hosting never need one.
//
// It has a connection of its own. The TV's invisible guest pass (lib/guest-pass.ts) and the rooms it
// holds stay as they are, whoever signs in or out on the same computer.

const KEY = "olympus-account";
const COPIES = "olympus-songs:"; // + account: the browser's own copies of songs, see lib/song-store.ts

export type Account = {
  id: string;
  email: string;
  /** "" until the profile has arrived. */
  playerName: string;
  createdAt: string;
  /** All songs in the library, and those a game could play. null: not known yet. */
  songs: number | null;
  playable: number | null;
  /** Looks after the Grand Library, too. null: not known yet. The database decides; this only shows the way. */
  keeper: boolean | null;
};

/** undefined: not known yet (on the server and in the very first moment); null: nobody is signed in. */
let now: Account | null | undefined;
const listeners = new Set<() => void>();
const set = (next: Account | null) => { now = next; for (const listener of listeners) listener(); };
const watch = (listener: () => void) => { if (!getAccountClient()) now ??= null; listeners.add(listener); return () => { listeners.delete(listener); }; };
const nobody = () => undefined;
export const useAccount = () => useSyncExternalStore<Account | null | undefined>(watch, () => now, nobody);

let client: SupabaseClient | null = null;
/** The connection of whoever is signed in. */
export function getAccountClient() {
  if (!hasSupabaseEnv() || typeof window === "undefined") return null;
  if (client) return client;
  client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { storageKey: KEY, detectSessionInUrl: false } });
  client.auth.onAuthStateChange((event, session) => {
    const user = session?.user;
    if (!user) { if (event !== "TOKEN_REFRESHED") { if (now) forgetCopies(now.id); set(null); } return; }
    const same = now?.id === user.id ? now : null;
    if (!same || same.email !== user.email) set({ playerName: "", createdAt: "", songs: null, playable: null, keeper: null, ...same, id: user.id, email: user.email ?? "" });
    // Outside the callback: calling Supabase inside it can deadlock.
    if (event !== "TOKEN_REFRESHED") window.setTimeout(() => void refreshAccount(), 0);
    if (language() !== "en" && !user.user_metadata.language) window.setTimeout(tellLanguage, 0);
  });
  onLanguage(tellLanguage);
  return client;
}

/** The emails are written in the language that was last chosen while signed in. */
function tellLanguage() {
  if (now) void client?.auth.updateUser({ data: { language: language() } }).then(({ error }) => { if (error && !isConnectionError(error)) logProblem("The language of the emails could not be kept.", error); });
}

/** The name and the number of songs, as the database has them now. */
export async function refreshAccount(): Promise<Account | null> {
  const id = now?.id;
  if (!client || !id) return null;
  const { data, error } = await client.rpc("my_profile");
  if (now?.id !== id) return now ?? null;
  if (error) {
    // The account no longer exists, or was closed.
    if (error.message.includes("no_account")) { await signOut(); return null; }
    logProblem("The profile could not be read.", error);
    if (now && now.keeper === null) set({ ...now, keeper: false });
    return now ?? null;
  }
  const profile = data as { player_name: string; created_at: string; songs: number; playable: number; keeper?: boolean };
  set({ ...now, playerName: profile.player_name, createdAt: profile.created_at, songs: profile.songs, playable: profile.playable, keeper: profile.keeper === true });
  return now;
}

/** Copies of songs that are safe in the library go with the account; what was never saved waits for its owner. */
function forgetCopies(id: string) {
  try {
    const kept = (JSON.parse(window.localStorage.getItem(copiesKey(id)) ?? "[]") as { id: string }[]).filter((song) => song.id.startsWith("local-"));
    if (kept.length) window.localStorage.setItem(copiesKey(id), JSON.stringify(kept)); else window.localStorage.removeItem(copiesKey(id));
  } catch { /* nothing was kept */ }
}
export const copiesKey = (id: string | undefined) => `${COPIES}${id ?? "nobody"}`;
export const accountId = () => now?.id;

// ── What can go wrong, in plain words ───────────────────────────────────────

const AWAY = "Olympus cannot be reached right now. Please try again in a moment.";
const WORDS: Record<string, string> = {
  invalid_credentials: "Wrong email or password.",
  over_request_rate_limit: "Too many attempts. Please wait a few minutes.",
  // The mail service of the database project only writes to its own members.
  email_address_not_authorized: "New accounts cannot be confirmed by email yet. Please try again later; playing needs no account.",
  over_email_send_rate_limit: "A message was sent a moment ago. Please wait a minute before asking again.",
  weak_password: "Choose a longer or less common password: at least 8 characters.",
  same_password: "That is your password already. Choose a new one.",
  email_address_invalid: "That email address does not look right.",
  validation_failed: "That email address does not look right.",
  email_exists: "That email address cannot be used.",
  otp_expired: "That code is wrong or too old. Check it, or ask for a new one.",
  user_banned: "This account is closed.",
};
function wrong(error: unknown): string {
  if (!error) return "";
  if (isConnectionError(error)) return "No connection to Olympus. Check the internet connection and try again.";
  const { code, status } = error as AuthError;
  if (code && WORDS[code]) return WORDS[code];
  logProblem("The account service refused.", error);
  return status === 429 ? WORDS.over_request_rate_limit : AWAY;
}
/** Every action resolves to what went wrong, or "" when all is well. */
async function attempt(what: (supabase: SupabaseClient) => Promise<{ error: unknown }>) {
  const supabase = getAccountClient();
  if (!supabase) return getSupabaseSetupMessage();
  try { return wrong((await what(supabase)).error); } catch (error) { return wrong(error); }
}

// ── A code that is on its way by email ──────────────────────────────────────

export type Pending = { kind: "signup" | "recovery"; email: string; at: number };
const PENDING = "olympus-account-code";
let spare: Pending | null = null; // for browsers that keep nothing
/** Phones often reload a page while one looks for the message: the question for the code is still there. */
export function readPending(): Pending | null {
  let found = spare;
  try { found = JSON.parse(window.sessionStorage.getItem(PENDING) ?? "null") as Pending | null; } catch { /* the spare one */ }
  return found && Date.now() - found.at < 3_600_000 ? found : null;
}
export function savePending(pending: Pending | null) {
  spare = pending;
  try { if (pending) window.sessionStorage.setItem(PENDING, JSON.stringify(pending)); else window.sessionStorage.removeItem(PENDING); } catch { /* kept above */ }
}

// ── Actions ─────────────────────────────────────────────────────────────────

export const MIN_PASSWORD = 8;
export const tidyName = (name: string) => name.trim().replace(/\s+/g, " ");
/** The pages an email may lead back to. Nothing outside this game. */
const PLACES = ["/", "/join", "/entries", "/submit"];
export function safePlace(to: string | null | undefined): string {
  try {
    const url = new URL(to || "/", window.location.origin);
    return url.origin === window.location.origin && PLACES.includes(url.pathname) ? url.pathname + url.search : "/";
  } catch { return "/"; }
}
const linkTo = (to: string) => new URL(safePlace(to), window.location.origin).href;

export async function signIn(email: string, password: string): Promise<{ problem: string; unconfirmed?: boolean }> {
  let unconfirmed = false;
  const problem = await attempt(async (supabase) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    unconfirmed = error?.code === "email_not_confirmed";
    return { error: unconfirmed ? null : error };
  });
  return { problem, unconfirmed };
}
/** Says the same whether the address is new or not: who has an account is nobody else's business. */
export const register = (playerName: string, email: string, password: string, to: string) => attempt(async (supabase) => {
  const { error } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { player_name: tidyName(playerName), language: language() }, emailRedirectTo: linkTo(to) } });
  return { error: error?.code === "user_already_exists" ? null : error };
});
export const askNewPassword = (email: string, to: string) => attempt((supabase) => supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: linkTo(to) }));
export const sendAgain = ({ kind, email }: Pending, to: string) => (kind === "recovery" ? askNewPassword(email, to)
  : attempt((supabase) => supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: linkTo(to) } })));
export const confirmCode = ({ kind, email }: Pending, token: string) => attempt((supabase) => supabase.auth.verifyOtp({ email, token, type: kind }));

export type LinkKind = "signup" | "recovery" | "email_change";
/** From the link in an email. `half`: of a new address, only one of the two has agreed so far. */
export async function confirmLink(kind: LinkKind, tokenHash: string): Promise<{ problem: string; half: boolean }> {
  let half = false;
  const problem = await attempt(async (supabase) => {
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: kind });
    half = !error && kind === "email_change" && !data.session;
    return { error };
  });
  return { problem: problem === WORDS.otp_expired ? "This link has been used already, or is too old." : problem, half };
}

export const setPassword = (password: string) => attempt((supabase) => supabase.auth.updateUser({ password }));
/** Whoever changes something important enters their password once more. */
const again = async (password: string) => {
  const { problem } = await signIn(now?.email ?? "", password);
  return problem === WORDS.invalid_credentials ? "That is not your current password." : problem;
};
export const changePassword = async (current: string, next: string) => await again(current) || setPassword(next);
export const changeEmail = async (current: string, email: string, to: string) => await again(current)
  || attempt((supabase) => supabase.auth.updateUser({ email: email.trim() }, { emailRedirectTo: linkTo(to) }));
export async function changePlayerName(name: string) {
  const tidy = tidyName(name);
  if (tidy.length < 2 || tidy.length > 16) return "Name must be 2 to 16 characters.";
  const problem = await attempt(async (supabase) => supabase.rpc("set_player_name", { p_name: tidy }));
  if (!problem && now) set({ ...now, playerName: tidy });
  return problem;
}
export async function deleteAccount(password: string) {
  const refused = await again(password);
  if (refused) return refused;
  const id = now?.id;
  const problem = await attempt(async (supabase) => supabase.rpc("delete_my_account"));
  if (problem) return problem;
  if (id) try { window.localStorage.removeItem(copiesKey(id)); } catch { /* nothing was kept */ }
  await signOut();
  return "";
}
/** Only on this device. The rooms of this TV, and the games of this phone, go on. */
export async function signOut() {
  const id = now?.id;
  await getAccountClient()?.auth.signOut({ scope: "local" }).catch(() => {});
  try { window.localStorage.removeItem(KEY); } catch { /* nothing was kept */ }
  if (id) forgetCopies(id);
  set(null);
}
