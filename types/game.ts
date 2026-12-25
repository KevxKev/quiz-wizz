import type { Translations } from "@/lib/language";

export type PlaybackMode = "audio-only" | "video-only" | "audio-video";

export type RoomStatus =
  | "lobby"
  | "playing"
  | "clip_playing"
  | "answering"
  | "revealed"
  | "leaderboard"
  | "worthy_playing"
  | "finished";

export type RoundState =
  | "queued"
  | "active"
  | "clip_playing"
  | "answering"
  | "revealed"
  | "leaderboard"
  | "closed";

export interface Room {
  id: string;
  code: string;
  status: RoomStatus;
  current_round_id?: string | null;
  current_round_number: number;
  total_rounds?: number | null;
  phase_started_at?: string | null;
  phase_ends_at?: string | null;
  winner_name?: string | null;
  created_at?: string;
  rounds_since_worthy?: number | null;
  previous_entry_ids?: string[] | null;
  last_active_at?: string | null;
  /** Where the songs of the next game come from; known while one can be started. */
  catalogue?: Catalogue;
  /** How many players bring their own songs. */
  libraries?: number;
}

/** divine: a balance of the Grand Library and the players' own songs. grand: none of theirs.
    friends: mostly theirs. */
export type Catalogue = "divine" | "grand" | "friends";

/** Why a right answer earned half: this player brought the song tonight, or wrote the same question before. */
export type MusesRule = "contributed" | "authored";

export interface Player {
  id: string;
  nickname: string;
  created_at?: string;
}

export interface RoomPlayer {
  id: string;
  room_id: string;
  player_id: string;
  nickname: string;
  is_host: boolean;
  is_ready?: boolean | null;
  worthy_vote?: boolean | null;
  /** Removed by the host after the game had ended: still in its results, but no longer voting. */
  removed?: boolean;
  joined_at?: string;
}

export interface QuizEntry {
  id: string;
  title?: string | null;
  artist?: string | null;
  category?: string | null;
  creator?: string | null;
  youtube_video_id: string;
  clip_start_seconds: number;
  clip_end_seconds: number;
  playback_mode: PlaybackMode;
  prompt_text: string;
  answer_options: string[];
  /** The question in other languages, see lib/language. */
  translations?: Translations | null;
  correct_answer: string;
  is_active?: boolean;
  created_at?: string;
}

export interface Round {
  id: string;
  room_id: string;
  round_number: number;
  quiz_entry_id?: string | null;
  prompt_text: string;
  answer_options: string[];
  /** The question in other languages, see lib/language. */
  translations?: Translations | null;
  correct_answer?: string | null;
  youtube_video_id?: string | null;
  clip_start_seconds?: number | null;
  clip_end_seconds?: number | null;
  playback_mode?: PlaybackMode | null;
  entry_title?: string | null;
  entry_artist?: string | null;
  entry_category?: string | null;
  /** Whose library the song came from. Known from the reveal on, and only for personal songs. */
  library?: string | null;
  state: RoundState;
  created_at?: string;
}

export interface RoundAnswer {
  id: string;
  room_id: string;
  round_id: string;
  player_id: string;
  answer_text: string;
  answered_after_ms?: number | null;
  /** Settled by the database; known from the reveal on. */
  points?: number | null;
  rule?: MusesRule | null;
  created_at?: string;
}

export interface LeaderboardEntry {
  playerId: string;
  roomPlayerId: string;
  nickname: string;
  score: number;
  correctCount: number;
  answeredCount: number;
  avgAnswerMs?: number | null;
  lastRoundAnswerMs?: number | null;
  /** Points earned in the round passed to buildLeaderboard as the current round. */
  roundGain: number;
}

export interface PlayerSession {
  roomId: string;
  roomCode: string;
  playerId: string;
  roomPlayerId: string;
  nickname: string;
  /** Given by the database when joining; proves this phone is this player. */
  secret?: string;
}
