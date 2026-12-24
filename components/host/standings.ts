import type { LeaderboardEntry } from "@/types/game";

export type Standing = {
  id: string;
  nickname: string;
  /** Points before and after this round. */
  before: number;
  score: number;
  gain: number;
  /** Place before and after this round, from 0. */
  was: number;
  rank: number;
  answer: "right" | "wrong" | "none";
};

/** Joins two rankings made by buildLeaderboard (without and with this round), so the tablet can
    show how one became the other. The ranking itself, ties included, is not changed here. */
export function compareStandings(before: LeaderboardEntry[], after: LeaderboardEntry[], answerOf: (playerId: string) => string | undefined, correct: string | null): Standing[] {
  const earlier = new Map(before.map((entry, was) => [entry.playerId, { was, score: entry.score }]));
  return after.map((entry, rank) => {
    const old = earlier.get(entry.playerId) ?? { was: rank, score: entry.score - entry.roundGain };
    const given = answerOf(entry.playerId);
    return {
      id: entry.playerId, nickname: entry.nickname, before: old.score, score: entry.score, gain: entry.roundGain, was: old.was, rank,
      answer: given === undefined ? "none" : correct && given === correct ? "right" : "wrong",
    };
  });
}

/** Votes that start the full song at once: more than 49 % of the players (same rule as the database). */
export function votesNeeded(players: number) {
  let votes = 1;
  while (votes < players && (votes * 100) / players <= 49) votes += 1;
  return votes;
}
