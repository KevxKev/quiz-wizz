import { formatSupabaseErrorMessage, getSupabaseBrowserClient, getSupabaseSetupMessage } from "@/lib/supabase";

let pending: Promise<string> | null = null;

/** Nobody signs in. Every browser that hosts a game or opens the library gets an invisible guest
    pass, and keeps it. Resolves to what went wrong in plain words, or "" when all is well. */
export function ensureGuestPass() {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return Promise.resolve(getSupabaseSetupMessage());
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
