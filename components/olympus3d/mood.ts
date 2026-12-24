import type { RefObject } from "react";

/** What the game tells the theatre: its 3D pieces turn this into light and movement. */
export type Scene = {
  /** The answers so far; the front flames leap with each. */
  cheers: number;
  /** Which answer panel (0–3) is the right one, once revealed. */
  verdict: number | null;
  /** The tablet with the standings is on stage. */
  standings: boolean;
  /** Worthy votes so far, and how close they are to the full song (0–1). */
  votes: number;
  fervor: number;
};

export const QUIET: Scene = { cheers: 0, verdict: null, standings: false, votes: 0, fervor: 0 };

/** The theatre's mood right now, moving smoothly. Read it inside useFrame. */
export type Mood = {
  verdict: number;
  fervor: number;
  /** The gods' celebration, 0–1. */
  fete: number;
  /** Seconds since the celebration began; large when there is none. */
  burst: number;
};
export type MoodRef = RefObject<Mood>;
export const calmMood = (): Mood => ({ verdict: 0, fervor: 0, fete: 0, burst: 99 });
