"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { getAccountClient, useAccount } from "@/lib/account";

import { PhoneHall, PhoneLobby, PhoneNotice, PhoneOpening, PhoneQuestion, PhoneReveal, PhoneStandings, PhoneWorthy } from "@/components/phone/PhoneScreens";
import { PhoneStage } from "@/components/phone/PhoneShell";
import { phoneMarksFor } from "@/lib/ceremony";
import { followRoom, readAsPlayer, type Farewell, type GameState } from "@/lib/game-state";
import { feel, type Feeling } from "@/lib/haptics";
import { forgetSession, readSession, useInBrowser } from "@/lib/player-session";
import { buildLeaderboard } from "@/lib/room";
import { serverNow, useServerClockKnown, useServerClockSync } from "@/lib/server-clock";
import { usePassed } from "@/lib/use-passed";
import { useSecondsLeft } from "@/lib/use-seconds-left";
import { useWakeLock } from "@/lib/wake-lock";
import { formatPlayerErrorMessage, getGameErrorCode, getSupabaseBrowserClient, getSupabaseSetupMessage, logProblem } from "@/lib/supabase";
import { inLanguage, useT } from "@/lib/language";
import type { LeaderboardEntry, PlayerSession, Room, RoomPlayer, Round, RoundAnswer } from "@/types/game";

const NO_PLAYERS: RoomPlayer[] = [], NO_ROUNDS: Round[] = [], NO_ANSWERS: RoundAnswer[] = [];

/** Why this phone is no longer in the game, and the way back. */
const FAREWELLS: Record<Farewell, { title: string; message: string; label: string }> = {
  removed: { title: "You have left Olympus", message: "The host removed you from this room. You can ask to come back with the same name.", label: "JOIN AGAIN" },
  replaced: { title: "You play on another phone", message: "The host let you back in on another phone, so this one has left the game.", label: "JOIN AGAIN" },
  room_closed: { title: "This room has closed", message: "If the night goes on, the code of the new room is on the TV.", label: "JOIN A ROOM" },
};

// One phase of the game: what was pressed in it means nothing in the next one.
const phaseOf = (room: Room | null) => `${room?.status}:${room?.current_round_id ?? ""}`;

export default function AnswerPage() {
  const t = useT();
  const ready = useInBrowser();
  return (
    <PhoneStage>
      {ready ? <PlayerScreen /> : <PhoneNotice title={t("One moment")} message="Finding your place on Olympus" busy />}
    </PhoneStage>
  );
}

function PlayerScreen() {
  const t = useT();
  const [session] = useState(readSession);
  if (!getSupabaseBrowserClient()) return <PhoneNotice title={t("Olympus is asleep")} message={getSupabaseSetupMessage()} />;
  if (!session) return <PhoneNotice title={t("Not in a game yet")} message="Join a room first, with the code on the TV." action={{ label: "JOIN A ROOM", href: "/join" }} />;
  return <Game session={session} />;
}

function Game({ session }: { session: PlayerSession }) {
  const t = useT();
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);

  const [game, setGame] = useState<GameState | null>(null);
  const [gone, setGone] = useState<Farewell | null>(null);
  const [line, setLine] = useState<"fine" | "lost" | "back">("fine");
  // What went wrong with the last thing pressed.
  const [notice, setNotice] = useState("");
  // Shown at once when pressed; the database confirms it a moment later.
  const [pressed, setPressed] = useState<{ phase: string; ready?: boolean; vote?: boolean; bring?: boolean } | null>(null);
  const [chosenRounds, setChosenRounds] = useState<5 | 25 | 50 | null>(null);
  const [tapped, setTapped] = useState<{ roundId: string; letter: string } | null>(null);
  const [answerError, setAnswerError] = useState<{ roundId: string; message: string } | null>(null);
  const feedRef = useRef<ReturnType<typeof followRoom> | null>(null);

  useServerClockSync(supabase);
  const clockKnown = useServerClockKnown();

  // The phone follows the room in whole pictures and only ever moves forward (lib/game-state.ts).
  useEffect(() => {
    if (!supabase || !session.secret) return;
    const feed = feedRef.current = followRoom(supabase, {
      topic: `room:${session.roomId}`,
      read: readAsPlayer(supabase, session.roomPlayerId, session.secret),
      everyMs: 3000,
      onOnline: (online, error) => {
        setLine((now) => (online ? (now === "lost" ? "back" : now) : "lost"));
        if (!online) logProblem("The room could not be read.", error);
      },
      onGone: (why) => { forgetSession(session); setGone(why); },
      onState: (state) => {
        const phase = phaseOf(state.room);
        setPressed((now) => (now && now.phase !== phase ? null : now));
        setGame(state);
      },
    });
    return () => { feed.stop(); if (feedRef.current === feed) feedRef.current = null; };
  }, [session, supabase]);

  useEffect(() => {
    if (line !== "back") return;
    const timer = window.setTimeout(() => setLine("fine"), 2500);
    return () => window.clearTimeout(timer);
  }, [line]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const room = game?.room ?? null;
  const allRounds = game?.rounds ?? NO_ROUNDS;
  const answers = game?.answers ?? NO_ANSWERS;
  // Whoever was removed after the end is still in the final ranking, but no longer votes.
  const ranked = game?.players ?? NO_PLAYERS;
  const players = ranked.filter((p) => !p.removed);
  const round = allRounds.find((r) => r.id === room?.current_round_id) ?? null;
  const phase = phaseOf(room);
  const timer = useSecondsLeft(room?.phase_ends_at ? new Date(room.phase_ends_at).getTime() : null); // by the database clock

  // Fields every player action sends so the database knows it's really this phone.
  const playerAuth = { p_room_player_id: session.roomPlayerId, p_secret: session.secret };
  const refresh = () => feedRef.current?.refresh() ?? Promise.resolve();
  /** The database no longer knows this phone: the next reading says why. */
  const explain = (error: unknown, fallback: string) => {
    if (getGameErrorCode(error) === "not_in_room") void refresh();
    return formatPlayerErrorMessage(error, fallback);
  };

  const submitAnswer = async (letter: string) => {
    if (!supabase || !round || selected) return;
    const roundId = round.id;
    setTapped({ roundId, letter });
    setAnswerError(null);
    feel("locked");

    // The database times the answer and refuses it if the round is already closed.
    const { data, error } = await supabase.rpc("submit_answer", { ...playerAuth, p_round_id: roundId, p_answer: letter });
    if (error) {
      setTapped((now) => (now?.roundId === roundId ? null : now));
      setAnswerError({ roundId, message: explain(error, "Your answer did not arrive. Tap it again.") });
      return;
    }
    // We had already answered this round (e.g. from before a reload): keep that one.
    const stored = (data as { answer_text?: string } | null)?.answer_text;
    if (stored && stored !== letter) setTapped({ roundId, letter: stored });
  };

  const voteWorthy = async (worthy: boolean) => {
    if (!supabase) return;
    feel("voted");
    setPressed({ phase, vote: worthy });
    const { error } = await supabase.rpc("player_vote_worthy", { ...playerAuth, p_worthy: worthy });
    if (error) {
      setPressed(null);
      setNotice(explain(error, "Your vote did not arrive. Please try again."));
    }
  };

  const handleReady = async () => {
    if (!supabase) return;
    feel("ready");
    setPressed({ phase, ready: true });
    const { error } = await supabase.rpc("player_set_ready", { ...playerAuth, p_ready: true });
    if (error) {
      setPressed(null);
      setNotice(explain(error, "That did not arrive. Please try again."));
    }
  };

  const handleBring = async (bring: boolean) => {
    if (!supabase) return;
    setPressed((now) => ({ ...(now?.phase === phase ? now : {}), phase, bring }));
    const { error } = await supabase.rpc("player_set_contribution", { ...playerAuth, p_contribute: bring });
    await refresh();
    setPressed((now) => now && { ...now, bring: undefined });
    if (error) setNotice(explain(error, "That did not arrive. Please try again."));
  };

  // Signed in on this phone, but playing as a guest: from now on the account counts. It brings no
  // songs before its owner says so, and nothing changes in the middle of a game.
  const accountId = useAccount()?.id, between = room?.status === "lobby" || room?.status === "finished", unknown = Boolean(accountId) && between && game?.mine === null;
  const linked = useRef("");
  useEffect(() => {
    if (!unknown || linked.current === `${accountId}:${phase}`) return;
    linked.current = `${accountId}:${phase}`;
    void getAccountClient()?.rpc("player_sign_in", { p_room_player_id: session.roomPlayerId, p_secret: session.secret, p_contribute: null }).then(() => feedRef.current?.refresh());
  }, [unknown, accountId, phase, session]);

  const handleStartGame = async () => {
    if (!supabase || !room) return;
    // Same start function as the TV: it picks the songs and clears any previous game.
    const { error } = await supabase.rpc("start_game", { p_room_id: room.id, p_total_rounds: totalRounds, ...playerAuth });
    if (error) setNotice(explain(error, "The game could not be started. Please try again."));
  };

  const handleSelectTotalRounds = async (n: 5 | 25 | 50) => {
    if (!supabase) return;
    setChosenRounds(n);
    const { error } = await supabase.rpc("player_set_total_rounds", { ...playerAuth, p_total_rounds: n });
    if (error) setNotice(explain(error, "The number of rounds could not be changed."));
    await refresh();
    setChosenRounds(null);
  };

  const myRoomPlayer = players.find((p) => p.player_id === session.playerId);
  const justPressed = pressed?.phase === phase ? pressed : null;
  const isReady = myRoomPlayer?.is_ready === true || justPressed?.ready === true;
  const readyCount = players.filter((p) => p.is_ready).length + (justPressed?.ready && myRoomPlayer?.is_ready !== true ? 1 : 0);
  const myVote = justPressed?.vote ?? myRoomPlayer?.worthy_vote ?? null;
  const music = game?.mine ? { songs: game.mine.songs, contributes: justPressed?.bring ?? game.mine.contributes, onChange: (bring: boolean) => void handleBring(bring) } : null;
  const totalRounds = (chosenRounds ?? room?.total_rounds ?? 5) as 5 | 25 | 50;

  // The answer in the database wins; one just tapped may still be on its way there.
  const myAnswer = answers.find((a) => a.player_id === session.playerId && a.round_id === round?.id) ?? null;
  const selected = myAnswer?.answer_text ?? (tapped?.roundId === round?.id ? tapped?.letter ?? null : null);
  const isCorrect = !!myAnswer && !!round?.correct_answer && myAnswer.answer_text === round.correct_answer;

  // Same ranking and points as the TV (lib/room.ts buildLeaderboard).
  const roundId = room?.current_round_id ?? null;
  const leaderboard = useMemo<LeaderboardEntry[]>(() => buildLeaderboard(ranked, allRounds, answers, roundId), [allRounds, answers, ranked, roundId]);
  const myPlace = leaderboard.findIndex((entry) => entry.playerId === session.playerId);
  const me = leaderboard[myPlace];

  const startedAt = room?.phase_started_at ? new Date(room.phase_started_at).getTime() : null;
  const endsAt = room?.phase_ends_at ? new Date(room.phase_ends_at).getTime() : null;

  // The phone stays awake while something happens; left alone for a quarter of an hour it may sleep.
  useWakeLock(room && !gone ? `${phase}:${isReady}` : null, 15);

  // How far the TV's victory ceremony is, by the database clock and with the TV's own timetable.
  // Until that clock is known the phone stays silent about the champion.
  const finished = room?.status === "finished";
  const told = usePassed(finished && clockKnown ? startedAt : null, phoneMarksFor(leaderboard.length));
  const crowned = finished && told >= 6;

  // A phone that is reloaded, or joins late, does not celebrate again.
  const sensed = useRef("");
  const sense = (feeling: Feeling, moment: string, happenedAt: number | null) => {
    if (sensed.current === moment) return;
    sensed.current = moment;
    if (happenedAt !== null && serverNow() - happenedAt < 4000) feel(feeling);
  };
  const right = room?.status === "revealed" && isCorrect;
  const won = crowned && myPlace === 0;
  useEffect(() => {
    if (right) sense("right", `right:${roundId}`, startedAt);
    if (won && startedAt !== null) sense("victory", `won:${room?.id}:${roundId}`, startedAt + phoneMarksFor(leaderboard.length)[5] * 1000);
  }, [right, won, roundId, room?.id, startedAt, leaderboard.length]);

  if (gone) {
    const { title, message, label } = FAREWELLS[gone];
    return <PhoneNotice title={title} message={message} action={{ label, href: gone === "room_closed" ? "/join" : `/join?room=${encodeURIComponent(session.roomCode)}` }} />;
  }
  if (!room) {
    return line === "lost"
      ? <PhoneNotice title={t("Olympus is out of reach")} message="No connection to the game. Check your Wi-Fi; this phone keeps trying." action={{ label: "TRY AGAIN", onClick: () => void refresh() }} />
      : <PhoneNotice title={t("One moment")} message="Finding your place on Olympus" busy />;
  }

  const common = {
    notice: line === "lost" ? "Connection lost. Trying again…"
      : notice || (game?.claimed ? "Someone asks the host to play as you. Is it not you? Tell the host!" : line === "back" ? "Connected again" : ""),
    good: line === "back" && !notice && !game?.claimed,
  };
  const asked = inLanguage(t.language, round?.prompt_text || "Which song is currently playing?", (round?.answer_options ?? []).slice(0, 4), round?.translations), options = asked.options;

  switch (room.status) {
    case "lobby":
      return (
        <PhoneLobby
          {...common} code={session.roomCode} nickname={session.nickname}
          ready={isReady} readyCount={readyCount} players={players.length} totalRounds={totalRounds} music={music}
          onReady={() => void handleReady()} onSelectRounds={(n) => void handleSelectTotalRounds(n)} onStart={() => void handleStartGame()}
        />
      );
    case "playing":
      return (
        <PhoneOpening
          key={phase} {...common} round={room.current_round_number} totalRounds={totalRounds}
          secondsLeft={timer} since={startedAt === null || !clockKnown ? 0 : Math.max(0, (serverNow() - startedAt) / 1000)}
        />
      );
    case "clip_playing":
    case "answering":
      return (
        <PhoneQuestion
          {...common} round={room.current_round_number} totalRounds={totalRounds}
          question={asked.prompt} options={options}
          selected={selected} secondsLeft={timer} startsAt={startedAt} endsAt={endsAt} clockKnown={clockKnown}
          problem={answerError?.roundId === round?.id ? answerError?.message ?? null : null} onAnswer={(letter) => void submitAnswer(letter)}
        />
      );
    case "revealed":
      return (
        <PhoneReveal
          key={phase} {...common} round={room.current_round_number} totalRounds={totalRounds} options={options}
          mine={myAnswer?.answer_text ?? null} correct={round?.correct_answer ?? null} gain={me?.roundGain ?? 0}
          rule={myAnswer?.rule ?? null} library={round?.library ?? null}
          title={round?.entry_title ?? null} artist={round?.entry_artist ?? null}
          vote={myVote} onVote={(worthy) => void voteWorthy(worthy)}
        />
      );
    case "worthy_playing":
      return <PhoneWorthy {...common} title={round?.entry_title ?? null} artist={round?.entry_artist ?? null} />;
    case "finished": {
      const [champion, rival] = leaderboard;
      return (
        <PhoneHall
          {...common} told={told} players={leaderboard.length} voters={players.length} nickname={session.nickname} place={myPlace} score={me?.score ?? 0} champion={champion ?? null}
          bySpeed={rival !== undefined && rival.score === champion.score && champion.avgAnswerMs != null && rival.avgAnswerMs != null && champion.avgAnswerMs < rival.avgAnswerMs}
          music={music} again={isReady} votes={readyCount} onAgain={() => void handleReady()}
        />
      );
    }
    case "leaderboard":
      return <PhoneStandings {...common} rows={leaderboard.map((p) => ({ id: p.playerId, nickname: p.nickname, score: p.score, gain: p.roundGain, me: p.playerId === session.playerId }))} />;
  }
}
