"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { PhoneHall, PhoneLobby, PhoneNotice, PhoneOpening, PhoneQuestion, PhoneReveal, PhoneStandings, PhoneWorthy } from "@/components/phone/PhoneScreens";
import { PhoneStage } from "@/components/phone/PhoneShell";
import { phoneMarksFor } from "@/lib/ceremony";
import { feel, type Feeling } from "@/lib/haptics";
import { buildLeaderboard } from "@/lib/room";
import { serverNow, useServerClockKnown, useServerClockSync } from "@/lib/server-clock";
import { usePassed } from "@/lib/use-passed";
import { useSecondsLeft } from "@/lib/use-seconds-left";
import { formatPlayerErrorMessage, getGameErrorCode, getSupabaseBrowserClient, getSupabaseSetupMessage } from "@/lib/supabase";
import type { LeaderboardEntry, PlayerSession, Room, RoomPlayer, Round, RoundAnswer } from "@/types/game";

const SESSION_STORAGE_KEY = "quiz-wizz-player-session";

type RoundRow = {
  id: string;
  room_id: string;
  round_number: number;
  prompt_text: string;
  answer_options: string[];
  correct_answer: string | null;
  playback_mode: "audio-only" | "video-only" | "audio-video";
  entry_title: string | null;
  entry_artist: string | null;
  clip_start_seconds?: number | null;
  clip_end_seconds?: number | null;
};

const phaseOf = (room: Room | null) => `${room?.status}:${room?.current_round_id ?? ""}`;

export default function AnswerPage() {
  return (
    <PhoneStage>
      <PlayerScreen />
    </PhoneStage>
  );
}

function PlayerScreen() {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);

  const [session, setSession] = useState<PlayerSession | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [roomPlayers, setRoomPlayers] = useState<RoomPlayer[]>([]);
  const [allRounds, setAllRounds] = useState<Round[]>([]);
  const [round, setRound] = useState<RoundRow | null>(null);
  const [answers, setAnswers] = useState<RoundAnswer[]>([]);
  const [selected, setSelectedState] = useState<string | null>(null);
  // Mirror of `selected` readable inside loadBundle (which is created once).
  const selectedRef = useRef<string | null>(null);
  const setSelected = (value: string | null) => {
    selectedRef.current = value;
    setSelectedState(value);
  };
  // Countdown by the database clock, so every phone and the TV agree.
  const timer = useSecondsLeft(room?.phase_ends_at ? new Date(room.phase_ends_at).getTime() : null);
  const [selectedTotalRounds, setSelectedTotalRounds] = useState<5 | 25 | 50>(5);
  // Why the phone is not in the game (yet), and what went wrong with the last thing pressed.
  const [status, setStatus] = useState("");
  const [notice, setNotice] = useState("");
  const [offline, setOffline] = useState(false);
  // Shown at once when pressed; the database confirms it a moment later.
  const [pressed, setPressed] = useState<{ phase: string; ready?: boolean; vote?: boolean } | null>(null);
  const [needsRejoin, setNeedsRejoin] = useState(false);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [rejoinCode, setRejoinCode] = useState<string | null>(null);

  useServerClockSync(supabase);
  const clockKnown = useServerClockKnown();

  useEffect(() => {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) {
      setStatus("No phone session found. Join a room first.");
      setNeedsRejoin(true);
      return;
    }
    try {
      const parsed = JSON.parse(raw) as PlayerSession;
      setRejoinCode(parsed.roomCode ?? null);
      if (!parsed.secret) {
        // Sessions from before the security update can't act in the game any more.
        setStatus("The game was updated. Please join the room again.");
        setNeedsRejoin(true);
        return;
      }
      setSession(parsed);
    } catch {
      setStatus("Session invalid. Re-join the room.");
      setNeedsRejoin(true);
    }
  }, []);

  // Fields every player action sends so the database knows it's really this phone.
  const playerAuth = session
    ? { p_room_player_id: session.roomPlayerId, p_secret: session.secret }
    : null;

  const handleActionError = (error: unknown, fallback: string) => {
    if (getGameErrorCode(error) === "not_in_room") {
      setNeedsRejoin(true);
    }
    const message = formatPlayerErrorMessage(error, fallback);
    setStatus(message);
    setNotice(message);
  };
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const prevRoundIdRef = useRef<string | null>(null);
  const loadsRef = useRef({ started: 0, shown: 0, phase: "" });

  // Reads the whole game first and shows it in one step: a phone must never show "time's up"
  // because the answers were still on their way.
  const loadBundle = useMemo(
    () => async (activeSession: PlayerSession) => {
      if (!supabase) return;
      const load = ++loadsRef.current.started;

      try {
        const { data: roomData, error: roomError } = await supabase
          .from("rooms")
          .select("*")
          .eq("id", activeSession.roomId)
          .maybeSingle();
        if (roomError) throw roomError;
        if (!roomData) {
          setStatus("This room has closed. Join a new game with the code on the TV.");
          setNeedsRejoin(true);
          return;
        }
        const currentRoom = roomData as Room;

        // After the room, so that what belongs to its phase (the answers, the right answer) is there.
        const [playersResult, roundsResult, answersResult] = await Promise.all([
          supabase.from("room_players").select("*").eq("room_id", activeSession.roomId).eq("is_host", false).order("joined_at", { ascending: true }),
          supabase.from("rounds").select("*").eq("room_id", activeSession.roomId).order("round_number", { ascending: true }),
          supabase.from("answers").select("*").eq("room_id", activeSession.roomId),
        ]);
        for (const { error } of [playersResult, roundsResult, answersResult]) if (error) throw error;

        const normalizedRounds = (roundsResult.data ?? []).map((roundRow) => ({
          ...(roundRow as Round),
          answer_options: Array.isArray(roundRow.answer_options) ? (roundRow.answer_options as string[]) : [],
        })) as Round[];

        let roundData: RoundRow | null = null;
        if (currentRoom.current_round_id) {
          roundData = (normalizedRounds.find((roundItem) => roundItem.id === currentRoom.current_round_id) as RoundRow | undefined) ?? null;
          // The room already points to a round that was not there yet a moment ago: read again
          // instead of falling back to the previous round.
          if (!roundData) {
            window.setTimeout(() => void loadBundle(activeSession), 400);
            return;
          }
        } else if (normalizedRounds.length > 0) {
          // No current round (lobby): the latest one
          roundData = (normalizedRounds[normalizedRounds.length - 1] as RoundRow | undefined) ?? null;
        }

        // An older reading that arrives late must not take the phone back in time.
        if (load < loadsRef.current.shown) return;
        loadsRef.current.shown = load;
        const phaseRead = phaseOf(currentRoom);
        if (phaseRead !== loadsRef.current.phase) setPressed(null);
        loadsRef.current.phase = phaseRead;

        const everyAnswer = (answersResult.data ?? []) as RoundAnswer[];
        setOffline(false);
        setStatus("");
        setRoom(currentRoom);
        if (currentRoom.total_rounds) setSelectedTotalRounds(currentRoom.total_rounds as 5 | 25 | 50);
        setRoomPlayers((playersResult.data ?? []) as RoomPlayer[]);
        setAllRounds(normalizedRounds);
        setRound(roundData);
        setAnswers(everyAnswer);

        if (!roundData) {
          prevRoundIdRef.current = null;
          setSelected(null);
          return;
        }
        if (roundData.id !== prevRoundIdRef.current) {
          // A new round never starts with the previous answer still chosen.
          prevRoundIdRef.current = roundData.id;
          setSelected(null);
          setAnswerError(null);
        }

        // An answer in the database wins; an answer just tapped may still be on its way there.
        const mine = everyAnswer.find((a) => a.player_id === activeSession.playerId && a.round_id === roundData.id);
        if (mine) {
          setSelected(mine.answer_text);
        } else if (
          selectedRef.current === null &&
          activeSession.secret &&
          (currentRoom.status === "clip_playing" || currentRoom.status === "answering")
        ) {
          // Answers stay hidden until the reveal, so ask the database for our own
          // (e.g. after the phone reloaded mid-round).
          const { data: myAnswer } = await supabase.rpc("get_my_answer", {
            p_room_player_id: activeSession.roomPlayerId,
            p_secret: activeSession.secret,
            p_round_id: roundData.id,
          });
          if (typeof myAnswer === "string" && myAnswer && selectedRef.current === null && prevRoundIdRef.current === roundData.id) {
            setSelected(myAnswer);
          }
        }
      } catch (error) {
        setOffline(true);
        setStatus(formatPlayerErrorMessage(error, "Could not load the game."));
      }
    },
    [supabase],
  );

  useEffect(() => {
    if (!session || !supabase) return;
    void loadBundle(session);
    // Catch the case where the host advanced to clip_playing while this page was
    // mounting and the subscription hadn't been acknowledged yet (1-sec race window).
    const catchup = window.setTimeout(() => void loadBundle(session), 1500);
    return () => window.clearTimeout(catchup);
  }, [loadBundle, session, supabase]);

  useEffect(() => {
    if (!supabase || !session) return;

    const channel = supabase
      .channel(`player-room-${session.roomId}-${session.playerId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: `id=eq.${session.roomId}` }, () => {
        void loadBundle(session);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "rounds", filter: `room_id=eq.${session.roomId}` }, () => {
        void loadBundle(session);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "answers", filter: `room_id=eq.${session.roomId}` }, () => {
        void loadBundle(session);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "room_players", filter: `room_id=eq.${session.roomId}` }, () => {
        void loadBundle(session);
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadBundle, session, supabase]);

  // Polling heartbeat — ensures phone stays in sync even if a subscription event is missed.
  // Also covers lobby/playing so the phone catches the game-start transition even if
  // the Supabase realtime handshake races against the 1-second 'playing' intro phase.
  useEffect(() => {
    if (!session || !supabase) return;
    // Without a room yet (no connection at the start) it keeps trying as well.
    const intervalMs = !room?.status || room.status === "lobby" || room.status === "playing" ? 2000 : 3000;
    const id = window.setInterval(() => {
      void loadBundle(session);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [loadBundle, room?.status, session, supabase]);

  // One phase of the game: what was pressed in it means nothing in the next one.
  const phase = phaseOf(room);

  const submitAnswer = async (letter: string) => {
    if (!supabase || !session || !playerAuth || !round || selected) return;

    setSelected(letter);
    feel("locked");

    // The database times the answer and refuses it if the round is already closed.
    const { data, error } = await supabase.rpc("submit_answer", {
      ...playerAuth,
      p_round_id: round.id,
      p_answer: letter,
    });

    if (error) {
      setSelected(null);
      if (getGameErrorCode(error) === "not_in_room") setNeedsRejoin(true);
      setStatus(formatPlayerErrorMessage(error, "Could not submit answer."));
      setAnswerError(formatPlayerErrorMessage(error, "Could not submit answer."));
      return;
    }
    setAnswerError(null);

    const stored = (data as { answer_text?: string } | null)?.answer_text;
    if (stored && stored !== letter) {
      // We had already answered this round (e.g. from before a reload): keep that one.
      setSelected(stored);
    }
  };

  const voteWorthy = async (worthy: boolean) => {
    if (!supabase || !playerAuth) return;
    feel("voted");
    setPressed({ phase, vote: worthy });
    const { error } = await supabase.rpc("player_vote_worthy", { ...playerAuth, p_worthy: worthy });
    if (error) {
      setPressed(null);
      handleActionError(error, "Could not submit worthy vote.");
    }
  };

  const handleReady = async () => {
    if (!supabase || !playerAuth) return;
    feel("ready");
    setPressed({ phase, ready: true });
    const { error } = await supabase.rpc("player_set_ready", { ...playerAuth, p_ready: true });
    if (error) {
      setPressed(null);
      handleActionError(error, "Could not set ready.");
    }
  };

  const handleStartGame = async () => {
    if (!supabase || !playerAuth || !room) return;
    // Same start function as the TV: it picks the songs and clears any previous game.
    const { error } = await supabase.rpc("start_game", {
      p_room_id: room.id,
      p_total_rounds: selectedTotalRounds,
      ...playerAuth,
    });
    if (error) handleActionError(error, "Could not start game.");
  };

  const handleSelectTotalRounds = async (n: 5 | 25 | 50) => {
    setSelectedTotalRounds(n);
    if (!supabase || !playerAuth) return;
    const { error } = await supabase.rpc("player_set_total_rounds", { ...playerAuth, p_total_rounds: n });
    if (error) handleActionError(error, "Could not change the number of rounds.");
  };

  const myRoomPlayer = roomPlayers.find((p) => p.player_id === session?.playerId);
  const justPressed = pressed?.phase === phase ? pressed : null;
  const isReady = myRoomPlayer?.is_ready === true || justPressed?.ready === true;
  const readyCount = roomPlayers.filter((p) => p.is_ready).length + (justPressed?.ready && myRoomPlayer?.is_ready !== true ? 1 : 0);
  const myVote = justPressed?.vote ?? myRoomPlayer?.worthy_vote ?? null;

  // The database shows our answer only after the reveal; until then `selected` is what we know.
  const myAnswer = answers.find((a) => a.player_id === session?.playerId && a.round_id === round?.id) ?? null;
  const isCorrect = !!myAnswer && !!round?.correct_answer && myAnswer.answer_text === round.correct_answer;

  // Same ranking and points as the TV (lib/room.ts buildLeaderboard).
  const leaderboard = useMemo<LeaderboardEntry[]>(
    () => buildLeaderboard(roomPlayers, allRounds, answers, round?.id),
    [allRounds, answers, roomPlayers, round?.id],
  );
  const myPlace = leaderboard.findIndex((entry) => entry.playerId === session?.playerId);
  const me = leaderboard[myPlace];

  const startedAt = room?.phase_started_at ? new Date(room.phase_started_at).getTime() : null;
  const endsAt = room?.phase_ends_at ? new Date(room.phase_ends_at).getTime() : null;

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
    if (right) sense("right", `right:${round?.id}`, startedAt);
    if (won && startedAt !== null) sense("victory", `won:${room?.id}:${round?.id}`, startedAt + phoneMarksFor(leaderboard.length)[5] * 1000);
  }, [right, won, round?.id, room?.id, startedAt, leaderboard.length]);

  if (!supabase) return <PhoneNotice title="Not set up yet" message={getSupabaseSetupMessage()} />;
  if (needsRejoin) {
    return (
      <PhoneNotice
        title="The gate has closed"
        message={status}
        action={{ label: "JOIN AGAIN", href: rejoinCode ? `/join?room=${encodeURIComponent(rejoinCode)}` : "/join" }}
      />
    );
  }
  if (!room || !session) {
    return offline
      ? <PhoneNotice title="Olympus is out of reach" message={status} action={{ label: "TRY AGAIN", onClick: () => { if (session) void loadBundle(session); } }} />
      : <PhoneNotice title="One moment" message="Finding your place on Olympus" busy />;
  }

  const common = { notice: notice || (offline ? "Connection lost. Trying again…" : "") };
  const totalRounds = room.total_rounds ?? 5;
  const options = (round?.answer_options ?? []).slice(0, 4);

  switch (room.status) {
    case "lobby":
      return (
        <PhoneLobby
          {...common} code={session.roomCode} nickname={session.nickname}
          ready={isReady} readyCount={readyCount} players={roomPlayers.length} totalRounds={selectedTotalRounds}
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
          question={round?.prompt_text ?? "Which song is currently playing?"} options={options}
          selected={selected} secondsLeft={timer} startsAt={startedAt} endsAt={endsAt} clockKnown={clockKnown}
          problem={answerError} onAnswer={(letter) => void submitAnswer(letter)}
        />
      );
    case "revealed":
      return (
        <PhoneReveal
          key={phase} {...common} round={room.current_round_number} totalRounds={totalRounds} options={options}
          mine={myAnswer?.answer_text ?? null} correct={round?.correct_answer ?? null} gain={me?.roundGain ?? 0}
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
          {...common} told={told} players={leaderboard.length} nickname={session.nickname} place={myPlace} score={me?.score ?? 0} champion={champion ?? null}
          bySpeed={rival !== undefined && rival.score === champion.score && champion.avgAnswerMs != null && rival.avgAnswerMs != null && champion.avgAnswerMs < rival.avgAnswerMs}
          again={isReady} votes={readyCount} onAgain={() => void handleReady()}
        />
      );
    }
    case "leaderboard":
      return <PhoneStandings {...common} rows={leaderboard.map((p) => ({ id: p.playerId, nickname: p.nickname, score: p.score, gain: p.roundGain, me: p.playerId === session.playerId }))} />;
  }
}
