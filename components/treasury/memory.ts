import type { Language } from "@/lib/language";
import type { Letter } from "@/lib/song-entry";
import type { PlaybackMode, QuizEntry } from "@/types/game";

export type View = { search: string; mode: "all" | PlaybackMode; category: string; sort: "newest" | "title" | "artist" };
export type Form = {
  video: string; start: string; mode: PlaybackMode;
  title: string; artist: string; category: string; creator: string;
  prompt: string; options: string[]; correct: Letter | null;
  /** The language of the question above, and the question in the other one: "" is "the same". */
  from: Language; prompt2: string; options2: string[];
};
export const EVERYTHING: View = { search: "", mode: "all", category: "", sort: "newest" };

/** Whose songs are on the shelves: one's own, or for its keeper the Grand Library. */
export type Shelf = "own" | "grand";
const blank = () => ({ songs: null as QuizEntry[] | null, view: EVERYTHING, selected: null as string | null, scroll: 0, saved: null as string | null, drafts: new Map<string, Form>() });

/** What the two pages remember while the tab is open, so that going from one to the other and
    back loses nothing: neither the place in the list nor a half-written song. */
export const memory = {
  /** `saved`: the song that was just saved; the Library points it out once.
      `drafts`: unsaved forms, by the ID of the song, or "new". */
  ...blank(),
  shelf: "own" as Shelf,
  /** The other library, as it was left. */
  away: blank(),
  /** Whose memory this is. */
  owner: null as string | null,
};

/** Somebody else is signed in now: nothing of the one before is left. */
export function rememberFor(owner: string) {
  if (memory.owner === owner) return;
  Object.assign(memory, blank(), { shelf: "own", away: blank(), owner });
}

/** From one library to the other: each keeps its own place, search and half-written songs. */
export function turnTo(shelf: Shelf) {
  if (memory.shelf === shelf) return;
  const { songs, view, selected, scroll, saved, drafts } = memory;
  Object.assign(memory, memory.away, { shelf, away: { songs, view, selected, scroll, saved, drafts } });
}
