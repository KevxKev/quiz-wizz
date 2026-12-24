import { parseYouTubeVideoId } from "@/lib/youtube";
import type { PlaybackMode, QuizEntry } from "@/types/game";

export const LETTERS = ["A", "B", "C", "D"] as const;
export type Letter = (typeof LETTERS)[number];
/** Every clip lasts this long from its start. */
export const CLIP_SECONDS = 15;

/** What the editor writes; the database adds the rest. */
export type SongFields = Omit<QuizEntry, "id" | "created_at">;

export const MODE_NAMES: Record<PlaybackMode, string> = { "audio-only": "Audio only", "video-only": "Video only", "audio-video": "Audio + video" };

/** "1:05", "1:02:03" or plain seconds; null when it is none of these. */
export function parseTime(input: string): number | null {
  const text = input.trim();
  if (!text) return 0;
  if (!/^\d+(:\d{1,2}){0,2}$/.test(text)) return null;
  return text.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
}

export function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds)), h = Math.floor(whole / 3600), m = Math.floor(whole / 60) % 60;
  const s = String(whole % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** The 11-character ID in a link or an ID, also in a link without https://; "" if there is none. */
export function videoIdIn(input: string): string {
  return parseYouTubeVideoId(input) ?? parseYouTubeVideoId(`https://${input.trim()}`) ?? "";
}

/** The moment a shared link points to (…&t=83 or t=1m23s), in seconds. */
export function startIn(input: string): number {
  const mark = input.match(/[?&](?:t|start)=(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?(?:&|$)/);
  return mark ? Number(mark[1] ?? 0) * 3600 + Number(mark[2] ?? 0) * 60 + Number(mark[3] ?? 0) : 0;
}

/** Which answer is right. Old songs store its whole text instead of its letter. */
export function correctLetter(song: Pick<QuizEntry, "answer_options" | "correct_answer">): Letter | null {
  const stored = (song.correct_answer ?? "").trim();
  if (/^[A-D]$/i.test(stored)) return stored.toUpperCase() as Letter;
  const at = song.answer_options.findIndex((option) => option.trim().toLowerCase() === stored.toLowerCase());
  return stored ? LETTERS[at] ?? null : null;
}

/** For searching: without capitals and accents. */
export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
