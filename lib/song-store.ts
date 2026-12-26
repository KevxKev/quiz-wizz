import { accountId, copiesKey, getAccountClient, refreshAccount } from "@/lib/account";
import { createLocalQuizEntry, mergeQuizEntries, readStoredQuizEntries, removeStoredQuizEntry, upsertStoredQuizEntry } from "@/lib/room";
import type { SongFields } from "@/lib/song-entry";
import { formatSupabaseErrorMessage, getSupabaseSetupMessage } from "@/lib/supabase";
import type { QuizEntry } from "@/types/game";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Where the Library and the Scriptorium keep the songs of whoever is signed in. The database gives
    out and changes nobody else's. The preview has a store of its own. */
export type SongStore = {
  /** `problem`: why these are only the songs kept in this browser. */
  list: () => Promise<{ songs: QuizEntry[]; problem: string }>;
  find: (id: string) => Promise<QuizEntry | null>;
  /** `id`: the song to change, or null for a new one. `spare`: a copy an earlier, failed attempt
      left in this browser. With a `problem`, the song could only be kept in this browser. */
  save: (song: SongFields, id: string | null, spare: string | null) => Promise<{ song: QuizEntry; problem: string }>;
  /** Throws an Error with a readable message. */
  remove: (id: string) => Promise<void>;
};

/** A song that never reached the database, and exists in this browser only. */
export const isLocalSong = (id: string) => id.startsWith("local-");

/** The copies in this browser belong to one account, too. */
const copies = () => copiesKey(accountId());
const PAGE = 1000; // the database never sends more rows at once
const tidy = (row: QuizEntry): QuizEntry => ({ ...row, answer_options: Array.isArray(row.answer_options) ? row.answer_options : [] });

/** All rows of a question to the database, page by page. */
async function everyRow(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>) {
  const rows: QuizEntry[] = [];
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + PAGE - 1);
    if (error) throw error;
    const found = data as QuizEntry[];
    rows.push(...found.map(tidy));
    if (found.length < PAGE) return rows;
  }
}

export const songStore: SongStore = {
  async list() {
    const supabase = getAccountClient();
    const kept = readStoredQuizEntries(copies());
    if (!supabase) return { songs: kept, problem: getSupabaseSetupMessage() };
    try {
      const rows = await everyRow((from, to) => supabase.from("quiz_entries").select("*").order("created_at", { ascending: false }).order("id").range(from, to));
      // The database is right about its own songs: of the browser's copies, only those it has never seen count.
      return { songs: mergeQuizEntries(kept.filter((song) => isLocalSong(song.id)), rows), problem: "" };
    } catch (error) {
      return { songs: kept, problem: formatSupabaseErrorMessage(error, "Could not load the songs.") };
    }
  },

  async find(id) {
    const supabase = getAccountClient();
    if (supabase && !isLocalSong(id)) {
      const { data, error } = await supabase.from("quiz_entries").select("*").eq("id", id).maybeSingle();
      if (data) return tidy(data as QuizEntry);
      if (!error) return null;
    }
    return readStoredQuizEntries(copies()).find((song) => song.id === id) ?? null;
  },

  async save(song, id, spare) {
    const supabase = getAccountClient();
    if (!supabase) throw new Error(getSupabaseSetupMessage());
    if (id && isLocalSong(id)) { spare = id; id = null; }
    try {
      const songs = supabase.from("quiz_entries");
      const { data, error } = await (id ? songs.update(song).eq("id", id) : songs.insert(song)).select("*").single();
      if (error) throw error;
      const saved = tidy(data as QuizEntry);
      if (spare) removeStoredQuizEntry(copies(), spare);
      upsertStoredQuizEntry(copies(), saved);
      void refreshAccount(); // the number of songs in the profile
      return { song: saved, problem: "" };
    } catch (error) {
      const copy = createLocalQuizEntry({ ...song, id: spare ?? undefined });
      upsertStoredQuizEntry(copies(), copy);
      return { song: copy, problem: formatSupabaseErrorMessage(error, "Could not save the song.") };
    }
  },

  async remove(id) {
    const supabase = getAccountClient();
    if (supabase && !isLocalSong(id)) {
      const { error } = await supabase.from("quiz_entries").delete().eq("id", id);
      if (error) throw new Error(formatSupabaseErrorMessage(error, "Could not delete the song."));
    }
    removeStoredQuizEntry(copies(), id);
    void refreshAccount();
  },
};

/** The Grand Library, for the one account that looks after it: the database refuses everybody else.
    Nothing of it is kept in the browser, so what cannot be saved stays on the desk. */
export const grandStore: SongStore = {
  async list() {
    try {
      const supabase = connected();
      return { songs: await everyRow((from, to) => supabase.rpc("grand_songs").order("created_at", { ascending: false }).order("id").range(from, to)), problem: "" };
    } catch (error) {
      return { songs: [], problem: formatSupabaseErrorMessage(error, "Could not load the songs.") };
    }
  },
  async find(id) {
    const { data, error } = await connected().rpc("grand_songs").eq("id", id).maybeSingle();
    if (error) throw error;
    return data ? tidy(data as QuizEntry) : null;
  },
  async save(song, id) {
    const { data, error } = await connected().rpc("grand_save", { p_song: song, p_id: id });
    if (error) throw new Error(formatSupabaseErrorMessage(error, "Could not save the song."));
    return { song: tidy(data as QuizEntry), problem: "" };
  },
  async remove(id) {
    const { error } = await connected().rpc("grand_remove", { p_id: id });
    if (error) throw new Error(formatSupabaseErrorMessage(error, "Could not delete the song."));
  },
};
function connected(): SupabaseClient {
  const supabase = getAccountClient();
  if (!supabase) throw new Error(getSupabaseSetupMessage());
  return supabase;
}
