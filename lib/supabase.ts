import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let browserClient: SupabaseClient | null = null;

type SupabaseErrorShape = {
  message?: unknown;
  details?: unknown;
  hint?: unknown;
  code?: unknown;
};

export function hasSupabaseEnv() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

export function getSupabaseSetupMessage() {
  return "Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local, then restart the dev server.";
}

export function getSupabaseEnvTemplate() {
  return [
    "NEXT_PUBLIC_SITE_URL=http://192.168.2.15:3001",
    "NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY",
  ].join("\n");
}

export function getSupabaseProjectHost() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;

  if (!url) {
    return null;
  }

  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

function extractSupabaseErrorText(error: unknown, fallback: string) {
  if (!error) {
    return fallback;
  }

  if (error instanceof Error) {
    return error.message || fallback;
  }

  if (typeof error === "object" && error !== null) {
    const candidate = error as SupabaseErrorShape;
    const parts = [candidate.message, candidate.details, candidate.hint, candidate.code]
      .filter((value) => value !== undefined && value !== null && String(value).trim().length > 0)
      .map((value) => String(value).trim());

    if (parts.length > 0) {
      return parts.join(" — ");
    }
  }

  if (typeof error === "string") {
    return error;
  }

  return fallback;
}

export function isSupabaseSchemaError(error: unknown) {
  const message = extractSupabaseErrorText(error, "").toLowerCase();

  return (
    message.includes("relation") ||
    message.includes("does not exist") ||
    message.includes("could not find the table") ||
    message.includes("schema cache") ||
    message.includes("column")
  );
}

// Error codes raised by the database functions (see supabase/2026-12-23_secure_game.sql).
const GAME_ERROR_MESSAGES: Record<string, string> = {
  room_not_found: "Room not found. Check the code on the TV.",
  nickname_taken: "Nickname already taken in this room.",
  nickname_invalid: "Name must be 2 to 16 characters.",
  not_in_room: "Your game session has expired. Please join the room again.",
  not_allowed: "Only the host can do that.",
  room_code_invalid: "That room code isn't valid.",
  round_closed: "Too late: this round is closed.",
  vote_closed: "Voting is closed for this round.",
  answer_invalid: "That answer isn't valid.",
  rounds_invalid: "Pick 5, 25 or 50 rounds.",
  no_songs: "No active songs in the vault. Add songs first.",
};

export function getGameErrorCode(error: unknown): string | null {
  const message = extractSupabaseErrorText(error, "");
  return Object.keys(GAME_ERROR_MESSAGES).find((code) => message.includes(code)) ?? null;
}

export function formatSupabaseErrorMessage(error: unknown, fallback = "Supabase request failed.") {
  if (!error) {
    return fallback;
  }

  const message = extractSupabaseErrorText(error, fallback);
  const normalizedMessage = message.toLowerCase();

  if (!hasSupabaseEnv()) {
    return getSupabaseSetupMessage();
  }

  const gameErrorCode = getGameErrorCode(error);
  if (gameErrorCode) {
    return GAME_ERROR_MESSAGES[gameErrorCode];
  }

  if (normalizedMessage.includes("permission denied") || normalizedMessage.includes("row-level security")) {
    return "Not allowed. If you are the host, sign in again.";
  }

  if (isSupabaseSchemaError(error)) {
    return "The database is missing tables or functions. Run `supabase/2026-12-23_secure_game.sql` in the Supabase SQL Editor, then refresh the app.";
  }

  if (
    normalizedMessage.includes("invalid api key") ||
    normalizedMessage.includes("jwt") ||
    normalizedMessage.includes("apikey")
  ) {
    return "Your Supabase URL or anon key looks invalid. Re-copy them from Supabase Dashboard → Project Settings → API, then restart the dev server.";
  }

  if (normalizedMessage.includes("failed to fetch") || normalizedMessage.includes("networkerror")) {
    return "The browser could not reach Supabase. Check that the project is online, the URL in .env.local is correct, and the app was restarted after saving the file.";
  }

  return message || fallback;
}

/** The same, in words for a player: no connection is a matter of Wi-Fi, not of settings. */
export function formatPlayerErrorMessage(error: unknown, fallback: string) {
  if (/failed to fetch|networkerror|load failed|network connection/i.test(extractSupabaseErrorText(error, ""))) {
    return "No connection to the game. Check your Wi-Fi and try again.";
  }
  return formatSupabaseErrorMessage(error, fallback);
}

export function createSupabaseBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(getSupabaseSetupMessage());
  }

  return createClient(url, anonKey);
}

export function getSupabaseBrowserClient() {
  if (!hasSupabaseEnv()) {
    return null;
  }

  if (!browserClient) {
    browserClient = createSupabaseBrowserClient();
  }

  return browserClient;
}
