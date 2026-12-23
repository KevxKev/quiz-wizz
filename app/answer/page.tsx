"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";

import { Avatar, G, OPTION_COLORS, Panel, Ring, TX } from "@/components/olympus";
import { buildLeaderboard, getCountdownSeconds } from "@/lib/room";
import { serverNow, useServerClockSync } from "@/lib/server-clock";
import { formatSupabaseErrorMessage, getGameErrorCode, getSupabaseBrowserClient } from "@/lib/supabase";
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

export default function AnswerPage() {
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
  const [timer, setTimer] = useState(20);
  const [selectedTotalRounds, setSelectedTotalRounds] = useState<5 | 25 | 50>(5);
  const [status, setStatus] = useState("Loading current phase...");
  const [needsRejoin, setNeedsRejoin] = useState(false);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [rejoinCode, setRejoinCode] = useState<string | null>(null);

  useServerClockSync(supabase);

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
    setStatus(formatSupabaseErrorMessage(error, fallback));
  };

  const loadBundle = useMemo(
    () => async (activeSession: PlayerSession) => {
      if (!supabase) return;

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
        setRoom(currentRoom);
        if (currentRoom.total_rounds) {
          setSelectedTotalRounds(currentRoom.total_rounds as 5 | 25 | 50);
        }

        const { data: players, error: playersError } = await supabase
          .from("room_players")
          .select("*")
          .eq("room_id", activeSession.roomId)
          .eq("is_host", false)
          .order("joined_at", { ascending: true });
        if (playersError) throw playersError;
        setRoomPlayers((players ?? []) as RoomPlayer[]);

        const { data: roundsData, error: roundsError } = await supabase
          .from("rounds")
          .select("*")
          .eq("room_id", activeSession.roomId)
          .order("round_number", { ascending: true });
        if (roundsError) throw roundsError;

        const normalizedRounds = ((roundsData ?? []).map((roundRow) => ({
          ...(roundRow as Round),
          answer_options: Array.isArray(roundRow.answer_options) ? (roundRow.answer_options as string[]) : [],
        })) as Round[]);
        setAllRounds(normalizedRounds);

        let roundData: RoundRow | null = null;
        if (currentRoom.current_round_id) {
          roundData = (normalizedRounds.find((roundItem) => roundItem.id === currentRoom.current_round_id) as RoundRow | undefined) ?? null;

          // Race-condition guard: current_round_id is set but the round row hasn't
          // appeared in the DB yet. Retry in 400 ms rather than falling back to the
          // stale previous round.
          if (!roundData) {
            window.setTimeout(() => void loadBundle(activeSession), 400);
            return;
          }
        } else if (normalizedRounds.length > 0) {
          // No current_round_id yet — use the latest round (lobby / pre-game)
          roundData = (normalizedRounds[normalizedRounds.length - 1] as RoundRow | undefined) ?? null;
        }

        if (roundData) {
          roundData.answer_options = Array.isArray(roundData.answer_options) ? roundData.answer_options : [];

          // Detect round change BEFORE setRound and BEFORE any await so that
          // prevRoundIdRef is updated atomically with the selection clear.
          // Previously, isNewRound was computed AFTER the answers-fetch await, by
          // which time the [round?.id] useEffect had already updated prevRoundIdRef
          // (triggered by the setRound call above the await), causing
          // isNewRound = false and letting the stale selection survive into the
          // new round — freezing the answer buttons.
          const prevRoundId = prevRoundIdRef.current;
          const isNewRound = roundData.id !== prevRoundId;
          if (isNewRound) {
            // Update ref immediately (before any await) so concurrent loadBundle
            // calls also see isNewRound = false and won't re-enter this branch.
            prevRoundIdRef.current = roundData.id;
            // Clear selection before setRound + await so no render frame shows
            // the new round with a stale answer highlighted.
            setSelected(null);
            setAnswerError(null);
            console.debug('[AnswerPage] Round transition — selection cleared', {
              previousRoundId: prevRoundId,
              currentRoundId: roundData.id,
            });
          }

          setRound(roundData);

          const { data: allAnswers, error: answersError } = await supabase
            .from("answers")
            .select("*")
            .eq("room_id", activeSession.roomId);
          if (answersError) throw answersError;
          const normalized = (allAnswers ?? []) as RoundAnswer[];
          setAnswers(normalized);

          // After the async fetch: restore from DB if the player already answered
          // this round (e.g. after a page reload or reconnect). Don't override an
          // optimistic selection the player just made (the DB write may still be
          // in-flight for a moment after tapping).
          const mine = normalized.find((a) => a.player_id === activeSession.playerId && a.round_id === roundData!.id);
          if (mine) {
            setSelected(mine.answer_text);
            console.debug('[AnswerPage] Restored answer from DB', {
              roundId: roundData.id,
              answerText: mine.answer_text,
            });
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
            if (typeof myAnswer === "string" && myAnswer && prevRoundIdRef.current === roundData.id) {
              setSelected(myAnswer);
            }
          }
          // If mine is null: selection is either null (cleared above for a new
          // round) or an optimistic value from THIS round — both are correct.
        } else {
          setRound(null);
          setAnswers([]);
          setSelected(null);
        }

        setStatus("Ready.");
      } catch (error) {
        setStatus(formatSupabaseErrorMessage(error, "Could not load game state."));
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

  // Clear selection whenever the active round changes so a stale answer from the
  // previous round is never shown on the new round's buttons.
  const prevRoundIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (round?.id && round.id !== prevRoundIdRef.current) {
      // Safety-net: loadBundle normally clears selection and updates prevRoundIdRef
      // before calling setRound, so this branch should rarely fire. If it does,
      // it means loadBundle missed the transition — sync the ref and clear now.
      console.debug('[AnswerPage] useEffect safety-net: round changed in committed state', {
        previousRoundId: prevRoundIdRef.current,
        currentRoundId: round.id,
      });
      prevRoundIdRef.current = round.id;
      setSelected(null);
    }
  }, [round?.id]);

  // Polling heartbeat — ensures phone stays in sync even if a subscription event is missed.
  // Also covers lobby/playing so the phone catches the game-start transition even if
  // the Supabase realtime handshake races against the 1-second 'playing' intro phase.
  useEffect(() => {
    if (!session || !supabase) return;
    const isActive = ["lobby", "playing", "clip_playing", "answering", "revealed", "worthy_playing", "finished"].includes(room?.status ?? "");
    if (!isActive) return;

    const intervalMs = (room?.status === "lobby" || room?.status === "playing") ? 2000 : 3000;
    const id = window.setInterval(() => {
      void loadBundle(session);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [loadBundle, room?.status, session, supabase]);

  useEffect(() => {
    if (!room?.phase_ends_at) return;
    // Countdown by the database clock, so every phone and the TV agree.
    setTimer(getCountdownSeconds(room.phase_ends_at, serverNow()) ?? 0);
    const id = window.setInterval(() => {
      setTimer(getCountdownSeconds(room.phase_ends_at, serverNow()) ?? 0);
    }, 1000);
    return () => window.clearInterval(id);
  }, [room?.phase_ends_at]);

  const submitAnswer = async (letter: string) => {
    if (!supabase || !session || !playerAuth || !round || selected) return;

    setSelected(letter);
    setStatus("Answer locked in.");

    // The database times the answer and refuses it if the round is already closed.
    const { data, error } = await supabase.rpc("submit_answer", {
      ...playerAuth,
      p_round_id: round.id,
      p_answer: letter,
    });

    if (error) {
      setSelected(null);
      handleActionError(error, "Could not submit answer.");
      setAnswerError(formatSupabaseErrorMessage(error, "Could not submit answer."));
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
    const { error } = await supabase.rpc("player_vote_worthy", { ...playerAuth, p_worthy: worthy });
    if (error) {
      handleActionError(error, "Could not submit worthy vote.");
      return;
    }
    setStatus(worthy ? "Vote recorded: worthy." : "Vote recorded: not worthy.");
  };

  const handleReady = async () => {
    if (!supabase || !playerAuth) return;
    const { error } = await supabase.rpc("player_set_ready", { ...playerAuth, p_ready: true });
    if (error) handleActionError(error, "Could not set ready.");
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
  const isReady = myRoomPlayer?.is_ready === true;

  const myAnswer = answers.find((a) => a.player_id === session?.playerId && a.round_id === round?.id) ?? null;
  const isCorrect = !!myAnswer && !!round?.correct_answer && myAnswer.answer_text === round.correct_answer;

  // Same ranking and points as the TV (lib/room.ts buildLeaderboard).
  const leaderboard = useMemo<LeaderboardEntry[]>(
    () => buildLeaderboard(roomPlayers, allRounds, answers, round?.id),
    [allRounds, answers, roomPlayers, round?.id],
  );
  const myGain = leaderboard.find((entry) => entry.playerId === session?.playerId)?.roundGain ?? 0;

  const currentRoundGainByPlayer = useMemo(
    () => new Map(leaderboard.map((entry) => [entry.playerId, entry.roundGain])),
    [leaderboard],
  );

  const waitingDots = (
    <div style={{ display: "flex", gap: 6, justifyContent: "center", marginTop: 8 }}>
      {[0, 1, 2].map((i) => (
        <div key={i} style={{ width: 7, height: 7, borderRadius: "50%", background: G, animation: `flicker 1.6s ${i * 0.45}s ease-in-out infinite` }} />
      ))}
    </div>
  );

  const shell = (content: React.ReactNode) => (
    <main style={{ display: "flex", flexDirection: "column", minHeight: "100vh", background: "#07051a", position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 0, background: "radial-gradient(ellipse at 50% 0%,rgba(80,30,160,.25),transparent 65%)" }} />
      <div style={{ flex: 1, overflowY: "auto", position: "relative", zIndex: 1, maxWidth: 460, margin: "0 auto", width: "100%" }}>{content}</div>
    </main>
  );

  const renderWaitingLobby = () =>
    shell(
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "100%", padding: "28px 20px", gap: 22 }}>
        <div style={{ textAlign: "center" }}>
          <h2 style={{ fontFamily: "Cinzel,serif", fontSize: 28, color: G, marginTop: 10 }}>You are in</h2>
          <p style={{ color: `${TX}66`, fontSize: 15, marginTop: 6 }}>Playing as <strong style={{ color: TX }}>{session?.nickname ?? "Player"}</strong></p>
        </div>

        <Panel style={{ textAlign: "center", padding: "20px 24px", width: "100%", position: "relative" }}>
          <MeanderLine />
          <p style={{ color: `${TX}44`, letterSpacing: ".18em", fontSize: 11, marginTop: 4 }}>ROOM</p>
          <p style={{ fontFamily: "Cinzel,serif", fontSize: 52, color: G, fontWeight: 900, letterSpacing: ".2em", lineHeight: 1 }}>{session?.roomCode ?? "----"}</p>
        </Panel>

        {isReady ? (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, width: "100%" }}>
            <div style={{ padding: "14px 36px", borderRadius: 14, background: "rgba(78,200,120,.12)", border: "2px solid #4CC87088" }}>
              <p style={{ fontFamily: "Cinzel,serif", fontSize: 22, fontWeight: 900, color: "#4CC870", letterSpacing: ".1em", margin: 0 }}>READY ✓</p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ color: `${TX}44`, fontSize: 12, letterSpacing: ".15em" }}>ROUNDS</span>
              {([5, 25, 50] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => void handleSelectTotalRounds(n)}
                  style={{
                    padding: "6px 16px",
                    borderRadius: 8,
                    border: `1.5px solid ${selectedTotalRounds === n ? G : `${G}33`}`,
                    background: selectedTotalRounds === n ? `${G}18` : "transparent",
                    color: selectedTotalRounds === n ? G : `${TX}44`,
                    fontFamily: "Cinzel,serif",
                    fontSize: 15,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {n}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void handleStartGame()}
              style={{
                padding: "16px 0",
                borderRadius: 14,
                background: `linear-gradient(135deg,#7B5000,${G},#E8C55A)`,
                border: "none",
                cursor: "pointer",
                width: "100%",
              }}
            >
              <p style={{ fontFamily: "Cinzel,serif", fontSize: 24, fontWeight: 900, color: "#07051a", letterSpacing: ".12em", margin: 0 }}>START GAME</p>
            </button>
            <p style={{ color: `${TX}33`, fontSize: 12 }}>Waiting for host to start...</p>
            {waitingDots}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void handleReady()}
            style={{
              padding: "18px 52px",
              borderRadius: 14,
              background: `${G}18`,
              border: `2px solid ${G}`,
              cursor: "pointer",
              width: "100%",
            }}
          >
            <p style={{ fontFamily: "Cinzel,serif", fontSize: 26, fontWeight: 900, color: G, letterSpacing: ".12em", margin: 0 }}>I'M READY</p>
          </button>
        )}
      </div>,
    );

  const renderGetReady = () =>
    shell(
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "100%", padding: "28px 20px", gap: 18 }}>
        <p style={{ color: `${TX}44`, letterSpacing: ".3em", fontSize: 12 }}>ROUND {round?.round_number ?? ""}</p>
        <h1 style={{ fontFamily: "Cinzel,serif", fontSize: 56, fontWeight: 900, color: G, letterSpacing: ".08em", lineHeight: 1, margin: 0 }}>GET READY</h1>
        {waitingDots}
      </div>,
    );

  const renderAnswering = () => {
    const options = (round?.answer_options ?? ["Option A", "Option B", "Option C", "Option D"]).slice(0, 4);
    return shell(
      <div style={{ display: "flex", flexDirection: "column", height: "100%", padding: "14px 13px 18px", gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Panel style={{ padding: "7px 14px" }}>
            <span style={{ color: `${TX}44`, fontSize: 10, letterSpacing: ".15em" }}>ROUND </span>
            <span style={{ fontFamily: "Cinzel,serif", fontSize: 16, color: G, fontWeight: 700 }}>{round?.round_number ?? "-"}</span>
          </Panel>
          <Ring value={timer} max={20} size={58} fontSize={21} />
        </div>

        <Panel style={{ padding: "11px 14px" }}>
          <p style={{ color: `${TX}44`, fontSize: 10, letterSpacing: ".2em", marginBottom: 4 }}>
            ROUND {round?.round_number ?? "-"} - NAME THE SONG
          </p>
          <p style={{ fontSize: 14, color: TX, fontWeight: 700, lineHeight: 1.3 }}>{round?.prompt_text ?? "Which song is currently playing?"}</p>
        </Panel>

        <p style={{ textAlign: "center", fontSize: 12, letterSpacing: ".12em", fontWeight: 600, color: selected ? "#4CC870" : `${TX}55` }}>
          {selected ? "LOCKED IN" : "TAP YOUR ANSWER"}
        </p>
        {answerError && !selected && (
          <p style={{ textAlign: "center", fontSize: 12, color: "#E8A0A0", marginTop: -4 }}>{answerError}</p>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 9, flex: 1 }}>
          {options.map((opt, i) => {
            const letter = String.fromCharCode(65 + i);
            const c = OPTION_COLORS[i];
            const active = selected === letter;
            return (
              <button
                key={letter}
                type="button"
                onClick={() => void submitAnswer(letter)}
                disabled={!!selected}
                style={{
                  background: active ? `${c}30` : `${c}12`,
                  border: `2px solid ${active ? c : `${c}55`}`,
                  borderRadius: 14,
                  padding: "10px 8px",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  cursor: selected ? "default" : "pointer",
                  transform: active ? "scale(.96)" : "scale(1)",
                  boxShadow: active ? `0 0 24px ${c}44` : undefined,
                  minHeight: 130,
                }}
              >
                <span style={{ fontFamily: "Cinzel,serif", fontSize: 34, fontWeight: 900, color: active ? c : `${TX}77`, lineHeight: 1 }}>{letter}</span>
                <span style={{ fontSize: 12, fontWeight: 600, color: active ? TX : `${TX}88`, textAlign: "center", lineHeight: 1.35 }}>{opt}</span>
              </button>
            );
          })}
        </div>
      </div>,
    );
  };

  // Step 7: unified revealed screen — result on top, worthy vote on bottom
  const renderRevealed = () => {
    const myRoomPlayer = roomPlayers.find((p) => p.player_id === session?.playerId);
    const hasVoted = myRoomPlayer?.worthy_vote !== null && myRoomPlayer?.worthy_vote !== undefined;
    const votedWorthy = myRoomPlayer?.worthy_vote === true;

    return shell(
      <div style={{ display: "flex", flexDirection: "column", minHeight: "100vh", padding: "20px 16px 24px" }}>

        {/* Top half — result */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14 }}>
          {!myAnswer ? (
            // Player didn't answer in time
            <>
              <h1 style={{ fontFamily: "Cinzel,serif", fontSize: 40, fontWeight: 900, color: `${TX}55`, textAlign: "center" }}>TIME'S UP</h1>
              <Panel style={{ textAlign: "center", padding: "16px 22px", width: "100%", position: "relative" }}>
                <MeanderLine />
                <p style={{ color: `${TX}33`, fontSize: 11, letterSpacing: ".2em", marginTop: 4 }}>CORRECT ANSWER</p>
                <p style={{ fontFamily: "Cinzel,serif", fontSize: 22, color: G, fontWeight: 700, margin: "8px 0" }}>{/^[A-D]$/.test(round?.correct_answer ?? "") ? (round?.answer_options?.[(round.correct_answer as string).charCodeAt(0) - 65] ?? round?.correct_answer) : (round?.correct_answer ?? "-")}</p>
                <p style={{ color: `${TX}44`, fontSize: 12 }}>{round?.entry_title ?? ""}</p>
              </Panel>
            </>
          ) : isCorrect ? (
            <>
              <h1 style={{ fontFamily: "Cinzel,serif", fontSize: 52, fontWeight: 900, color: "#4CC870" }}>CORRECT</h1>
              <p style={{ color: `${TX}55`, fontSize: 13 }}>{round?.entry_title ?? ""}</p>
              <Panel style={{ textAlign: "center", padding: "16px 22px", width: "100%", position: "relative" }}>
                <MeanderLine />
                <p style={{ color: `${TX}33`, fontSize: 11, letterSpacing: ".2em", marginTop: 4 }}>POINTS EARNED</p>
                <p className="gold-shimmer" style={{ fontFamily: "Cinzel,serif", fontSize: 60, fontWeight: 900, margin: "4px 0", lineHeight: 1 }}>+{myGain}</p>
              </Panel>
            </>
          ) : (
            <>
              <h1 style={{ fontFamily: "Cinzel,serif", fontSize: 44, fontWeight: 900, color: "#C04040" }}>NOT QUITE</h1>
              <p style={{ color: `${TX}55`, fontSize: 13 }}>You answered <strong style={{ color: TX }}>{/^[A-D]$/.test(myAnswer.answer_text) ? (round?.answer_options?.[myAnswer.answer_text.charCodeAt(0) - 65] ?? myAnswer.answer_text) : myAnswer.answer_text}</strong></p>
              <Panel style={{ textAlign: "center", padding: "16px 22px", width: "100%", position: "relative" }}>
                <MeanderLine />
                <p style={{ color: `${TX}33`, fontSize: 11, letterSpacing: ".2em", marginTop: 4 }}>CORRECT ANSWER</p>
                <p style={{ fontFamily: "Cinzel,serif", fontSize: 22, color: G, fontWeight: 700, margin: "8px 0" }}>{/^[A-D]$/.test(round?.correct_answer ?? "") ? (round?.answer_options?.[(round.correct_answer as string).charCodeAt(0) - 65] ?? round?.correct_answer) : (round?.correct_answer ?? "-")}</p>
                <p style={{ color: `${TX}44`, fontSize: 12 }}>{round?.entry_title ?? ""}</p>
              </Panel>
            </>
          )}
        </div>

        {/* Divider */}
        <div style={{ height: 1, background: `linear-gradient(90deg,transparent,${G}33,transparent)`, margin: "16px 0" }} />

        {/* Bottom half — worthy vote */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
          <h2 style={{ fontFamily: "Cinzel,serif", fontSize: 16, color: "#C8A0FF", letterSpacing: ".1em", textAlign: "center" }}>WORTHY OF OLYMPUS?</h2>
          <p style={{ color: `${TX}44`, fontSize: 12, marginTop: -6, textAlign: "center" }}>Was this song worthy of a full play?</p>

          {hasVoted ? (
            <div style={{ padding: "14px 24px", borderRadius: 12, background: votedWorthy ? "rgba(100,50,200,.2)" : "rgba(255,255,255,.05)", border: `1.5px solid ${votedWorthy ? "rgba(200,160,255,.5)" : "rgba(255,255,255,.12)"}`, textAlign: "center", width: "100%" }}>
              <p style={{ fontFamily: "Cinzel,serif", fontSize: 16, color: votedWorthy ? "#C8A0FF" : `${TX}55`, letterSpacing: ".08em" }}>
                {votedWorthy ? "WORTHY ✓" : "NOT WORTHY ✓"}
              </p>
              <p style={{ color: `${TX}33`, fontSize: 11, marginTop: 4 }}>Vote recorded</p>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 9, width: "100%" }}>
              <button
                type="button"
                onClick={() => void voteWorthy(true)}
                style={{ padding: "18px", borderRadius: 12, background: "rgba(100,50,200,.15)", border: "2px solid rgba(130,80,220,.4)", cursor: "pointer", width: "100%" }}
              >
                <p style={{ fontFamily: "Cinzel,serif", fontSize: 18, fontWeight: 700, color: "#C8A0FF", letterSpacing: ".1em", margin: 0 }}>WORTHY</p>
              </button>
              <button
                type="button"
                onClick={() => void voteWorthy(false)}
                style={{ padding: "14px", borderRadius: 12, background: "rgba(255,255,255,.04)", border: "1.5px solid rgba(255,255,255,.1)", cursor: "pointer", width: "100%" }}
              >
                <p style={{ fontSize: 13, color: `${TX}44`, fontWeight: 600, letterSpacing: ".06em", margin: 0 }}>NOT WORTHY</p>
              </button>
            </div>
          )}
        </div>
      </div>,
    );
  };

  // Step 8: worthy_playing is now a passive screen — voting already happened during revealed
  const renderWorthyPlaying = () =>
    shell(
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "100vh", padding: "28px 20px", gap: 20 }}>
        <div style={{ textAlign: "center" }}>
          <p style={{ color: "rgba(200,160,255,.5)", letterSpacing: ".3em", fontSize: 12, marginBottom: 8 }}>THE GODS HAVE SPOKEN</p>
          <h1 style={{ fontFamily: "Cinzel,serif", fontSize: 38, fontWeight: 900, color: "#C8A0FF", letterSpacing: ".08em", lineHeight: 1.1 }}>WORTHY!</h1>
          <p style={{ color: `${TX}44`, fontSize: 13, marginTop: 10 }}>The full song is playing on the big screen</p>
        </div>
        <div style={{ width: 80, height: 80, borderRadius: "50%", background: "radial-gradient(circle at 40% 40%,rgba(140,60,220,.5),rgba(40,10,80,.9))", border: "2px solid rgba(200,160,255,.3)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 36, animation: "pulse-glow 2s ease-in-out infinite" }}>
          ♪
        </div>
        <p style={{ color: `${TX}22`, fontSize: 12, letterSpacing: ".15em", textAlign: "center" }}>Next round starts automatically</p>
        {waitingDots}
      </div>,
    );

  const renderPlayAgainVote = () => {
    const winner = leaderboard[0] ?? null;
    const isWinner = winner?.playerId === session?.playerId;
    return shell(
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "100%", padding: "28px 20px", gap: 20 }}>
        <p style={{ color: `${TX}44`, letterSpacing: ".3em", fontSize: 12 }}>GAME OVER</p>

        {winner && (
          <div style={{ textAlign: "center" }}>
            <p style={{ color: `${TX}55`, fontSize: 12, letterSpacing: ".18em", marginBottom: 6 }}>CHAMPION OF OLYMPUS</p>
            <h1 style={{ fontFamily: "Cinzel,serif", fontSize: 42, fontWeight: 900, color: G, letterSpacing: ".08em", lineHeight: 1, margin: 0 }}>{winner.nickname}</h1>
            <p style={{ fontFamily: "Cinzel,serif", fontSize: 22, color: isWinner ? "#4CC870" : TX, marginTop: 6 }}>{winner.score.toLocaleString()} pts</p>
            {isWinner && <p style={{ color: "#4CC870", fontSize: 13, letterSpacing: ".1em", marginTop: 2 }}>THAT&#39;S YOU! 🏆</p>}
          </div>
        )}

        <div style={{ height: 1, background: `linear-gradient(90deg,transparent,${G}33,transparent)`, width: "100%" }} />

        <h2 style={{ fontFamily: "Cinzel,serif", fontSize: 28, fontWeight: 900, color: TX, letterSpacing: ".12em", margin: 0 }}>PLAY AGAIN?</h2>

        {isReady ? (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
            <div style={{ padding: "14px 36px", borderRadius: 14, background: "rgba(78,200,120,.12)", border: "2px solid #4CC87088" }}>
              <p style={{ fontFamily: "Cinzel,serif", fontSize: 20, fontWeight: 900, color: "#4CC870", letterSpacing: ".1em", margin: 0 }}>VOTED YES ✓</p>
            </div>
            <p style={{ color: `${TX}33`, fontSize: 13 }}>Waiting for others...</p>
            {waitingDots}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void handleReady()}
            style={{
              padding: "18px 52px",
              borderRadius: 14,
              background: `${G}18`,
              border: `2px solid ${G}`,
              cursor: "pointer",
              width: "100%",
            }}
          >
            <p style={{ fontFamily: "Cinzel,serif", fontSize: 24, fontWeight: 900, color: G, letterSpacing: ".12em", margin: 0 }}>YES! PLAY AGAIN</p>
          </button>
        )}
      </div>,
    );
  };

  const renderLeaderboard = () =>
    shell(
      <div style={{ display: "flex", flexDirection: "column", height: "100%", padding: "18px 13px 16px", gap: 12 }}>
        <h2 style={{ fontFamily: "Cinzel,serif", fontSize: 26, fontWeight: 900, color: TX, textAlign: "center", letterSpacing: ".1em" }}>STANDINGS</h2>

        <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1, overflowY: "auto" }}>
          {leaderboard.map((p, i) => {
            const isMe = p.playerId === session?.playerId;
            const gain = currentRoundGainByPlayer.get(p.playerId) ?? 0;
            return (
              <Panel key={p.playerId} style={{ padding: "11px 13px", display: "flex", alignItems: "center", gap: 10, borderColor: isMe ? `${G}99` : undefined, background: isMe ? "rgba(201,151,58,.12)" : "rgba(13,10,40,.8)" }}>
                <span style={{ width: 28, textAlign: "center", fontSize: i < 3 ? 20 : 12, fontFamily: "Cinzel,serif", color: G }}>{i + 1}</span>
                <Avatar name={p.nickname} size={32} />
                <div style={{ flex: 1 }}>
                  <span style={{ fontWeight: 600, fontSize: 13, color: isMe ? G : TX }}>{p.nickname}</span>
                  {isMe && <span style={{ fontSize: 10, color: G, marginLeft: 6, letterSpacing: ".1em" }}>YOU</span>}
                </div>
                {gain > 0 && <span style={{ color: "#4CC870", fontSize: 11, fontWeight: 600 }}>+{gain}</span>}
                <span style={{ fontFamily: "Cinzel,serif", fontSize: 14, color: i === 0 ? G : TX, minWidth: 56, textAlign: "right" }}>{p.score.toLocaleString()}</span>
              </Panel>
            );
          })}
        </div>

        <p style={{ textAlign: "center", color: `${TX}33`, fontSize: 11, letterSpacing: ".12em" }}>Next round starting soon...</p>
        {waitingDots}
      </div>,
    );

  const renderFallback = () =>
    shell(
      <div style={{ padding: "24px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 18 }}>
        <p style={{ color: `${TX}bb` }}>{status}</p>
        {needsRejoin && (
          <Link
            href={rejoinCode ? `/join?room=${encodeURIComponent(rejoinCode)}` : "/join"}
            style={{ padding: "14px 34px", borderRadius: 12, border: `2px solid ${G}`, color: G, fontFamily: "Cinzel,serif", fontWeight: 900, letterSpacing: ".1em", textDecoration: "none" }}
          >
            JOIN AGAIN
          </Link>
        )}
      </div>,
    );

  if (!room || needsRejoin) {
    return renderFallback();
  }

  if (room.status === "lobby") {
    return renderWaitingLobby();
  }

  if (room.status === "playing") {
    return renderGetReady();
  }

  if (room.status === "clip_playing" || room.status === "answering") {
    return renderAnswering();
  }

  if (room.status === "revealed") {
    return renderRevealed();
  }

  if (room.status === "worthy_playing") {
    return renderWorthyPlaying();
  }

  if (room.status === "leaderboard") {
    return renderLeaderboard();
  }

  if (room.status === "finished") {
    return renderPlayAgainVote();
  }

  return renderFallback();
}

function MeanderLine() {
  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        height: 2,
        background: `linear-gradient(90deg,transparent,${G}66 20%,${G}66 80%,transparent)`,
      }}
    />
  );
}
