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

/** Technical details are for whoever develops the game, never for the people playing it. */
export function logProblem(what: string, error?: unknown) {
  if (process.env.NODE_ENV !== "production") console.warn(`[Olympus Night] ${what}`, error ?? "");
}

export function getSupabaseSetupMessage() {
  logProblem("NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY is missing. Run `npm run db:start`, then restart the dev server.");
  return "Olympus is not open yet. Please come back later.";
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

// Error codes raised by the database functions (see supabase/migrations).
const GAME_ERROR_MESSAGES: Record<string, string> = {
  room_not_found: "Room not found. Check the code on the TV.",
  room_full: "Olympus is full: this room already has 8 players.",
  too_many_codes: "Too many wrong codes from this network. Please wait ten minutes.",
  too_many_requests: "The host has already been asked. Please wait for an answer on the TV.",
  nickname_unknown: "Nobody with that name is in this room.",
  nickname_taken: "Nickname already taken in this room.",
  nickname_invalid: "Name must be 2 to 16 characters.",
  not_in_room: "Your game session has expired. Please join the room again.",
  not_allowed: "Only the host can do that.",
  room_code_invalid: "That room code isn't valid.",
  round_closed: "Too late: this round is closed.",
  vote_closed: "Voting is closed for this round.",
  answer_invalid: "That answer isn't valid.",
  rounds_invalid: "Pick 5, 12, 25 or 50 rounds.",
  no_songs: "Olympus has no songs yet.",
  game_running: "The game has begun: its songs are settled.",
  no_account: "Please sign in first.",
  not_keeper: "The Grand Library is not open to this account.",
  song_gone: "This song is no longer in the Grand Library.",
  song_unplayable: "A game could not play this song. Check the video, the question and the four answers.",
};

export function getGameErrorCode(error: unknown): string | null {
  const message = extractSupabaseErrorText(error, "");
  return Object.keys(GAME_ERROR_MESSAGES).find((code) => message.includes(code)) ?? null;
}

const NO_CONNECTION = /failed to fetch|networkerror|load failed|network connection|aborterror|signal is aborted/i;
export const isConnectionError = (error: unknown) => NO_CONNECTION.test(extractSupabaseErrorText(error, ""));

/** What went wrong, in words for the people in the room. The details go to the development log. */
export function formatSupabaseErrorMessage(error: unknown, fallback = "That did not work. Please try again.") {
  if (!error) return fallback;
  const gameErrorCode = getGameErrorCode(error);
  if (gameErrorCode) return GAME_ERROR_MESSAGES[gameErrorCode];
  logProblem(fallback, error);
  if (isConnectionError(error)) return "No connection to Olympus. Check the internet connection and try again.";
  if (/permission denied|row-level security|jwt/i.test(extractSupabaseErrorText(error, ""))) return "This needs permission. Please sign in again.";
  return fallback;
}

/** The same for a phone: no connection is usually a matter of Wi-Fi. */
export function formatPlayerErrorMessage(error: unknown, fallback: string) {
  if (isConnectionError(error)) return "No connection to the game. Check your Wi-Fi and try again.";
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
