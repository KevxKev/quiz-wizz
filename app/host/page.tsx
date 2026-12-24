"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { lobbyLight, TvLobby } from "@/components/host/TvLobby";
import { TimedYouTubePlayer, type PlayerDebugState, type TimedYouTubePlayerHandle } from "@/components/host/TimedYouTubePlayer";
import { compareStandings, votesNeeded } from "@/components/host/standings";
import { TempleRehearsal, TvTemple, type TemplePhase, type TempleReveal } from "@/components/host/TvTemple";
import { HallRehearsal, TvHall } from "@/components/host/TvHall";
import { TvGate } from "@/components/host/TvGate";
import { TvSummoning } from "@/components/host/TvSummoning";
import { TvWorld } from "@/components/host/TvWorld";
import { useLobbyMusic } from "@/components/host/useLobbyMusic";
import { useSecondsLeft } from "@/lib/use-seconds-left";

import {
  Avatar,
  Btn,
  G,
  Laurel,
  Panel,
  Ring,
  TX,
} from "@/components/olympus";
import { HostGate } from "@/components/HostGate";
import {
  buildLeaderboard,
  DEFAULT_REVEALED_REPLAY_SECONDS,
  generateRoomCode,
  getPhaseDurationSeconds,
} from "@/lib/room";
import type { Show } from "@/components/olympus3d/CameraRig";
import { ceremonyFor } from "@/components/olympus3d/layout";
import type { Scene } from "@/components/olympus3d/mood";
import { serverNow, useServerClockSync } from "@/lib/server-clock";
import {
  formatSupabaseErrorMessage,
  getSupabaseBrowserClient,
  getSupabaseSetupMessage,
} from "@/lib/supabase";
import type { PlaybackMode, Room, RoomPlayer, RoundState } from "@/types/game";

// The TV remembers its room so a refresh (or a closed tab) can pick the game back up.
const HOST_ROOM_STORAGE_KEY = "olympus-night-host-room-id";
// Rooms idle longer than this are not resumed; the TV offers a fresh room instead.
const HOST_RESUME_MAX_IDLE_MS = 12 * 60 * 60 * 1000;

type RoundRow = {
  id: string;
  room_id: string;
  round_number: number;
  prompt_text: string;
  answer_options: string[];
  correct_answer: string | null;
  state: RoundState;
  youtube_video_id: string | null;
  playback_mode: "audio-only" | "video-only" | "audio-video";
  clip_start_seconds?: number | null;
  clip_end_seconds?: number | null;
  entry_title: string | null;
  entry_artist: string | null;
};

type AnswerRow = {
  id: string;
  room_id: string;
  round_id: string;
  player_id: string;
  answer_text: string;
  answered_after_ms: number | null;
};

export default function HostPage() {
  return (
    <HostGate>
      <HostScreen />
    </HostGate>
  );
}

function HostScreen() {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  useServerClockSync(supabase);
  const clipPlayerRef = useRef<TimedYouTubePlayerHandle>(null);

  // Shared player config — driven by prepareRoundClip, consumed by all three render phases
  const [preparedClip, setPreparedClip] = useState<{
    videoId: string | null;
    startSeconds: number;
    endSeconds: number;
    playbackMode: PlaybackMode;
    autoPlayRequestKey: string | null;
  }>({
    videoId: null,
    startSeconds: 0,
    endSeconds: 60,
    playbackMode: "audio-video",
    autoPlayRequestKey: null,
  });
  // Prevents the early worthy trigger from firing more than once per round.
  // (The worthy streak and last game's songs are kept in the database, so a refresh
  // doesn't lose them.)
  const worthyAutoTriggeredRef = useRef(false);

  // After a refresh mid-game the browser blocks sound until someone clicks.
  const [needsResumeClick, setNeedsResumeClick] = useState(false);
  const [resumeNonce, setResumeNonce] = useState(0);
  // Until it is known whether this TV still has a room, the gate stays closed.
  const [resuming, setResuming] = useState(() => window.localStorage.getItem(HOST_ROOM_STORAGE_KEY) !== null);
  const resumeCheckedRef = useRef(false);

  const [room, setRoom] = useState<Room | null>(null);
  const [players, setPlayers] = useState<RoomPlayer[]>([]);
  const [round, setRound] = useState<RoundRow | null>(null);
  const [allRounds, setAllRounds] = useState<RoundRow[]>([]);
  const [answers, setAnswers] = useState<AnswerRow[]>([]);
  const [allAnswers, setAllAnswers] = useState<AnswerRow[]>([]);
  const [statusMsg, setStatusMsg] = useState("");
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);
  const [isAdvancingPhase, setIsAdvancingPhase] = useState(false);
  const [selectedTotalRounds, setSelectedTotalRounds] = useState<5 | 25 | 50>(5);

  // Pre-loads clip config into state so the single player is always warm when a phase mounts
  const prepareRoundClip = useCallback(
    (r: RoundRow | null, status: Room["status"] | null) => {
      if (!r?.youtube_video_id) return;
      if (status === "playing" || status === "clip_playing" || status === "answering") {
        setPreparedClip({
          videoId: r.youtube_video_id,
          startSeconds: r.clip_start_seconds ?? 0,
          endSeconds: r.clip_end_seconds ?? 15,
          playbackMode: r.playback_mode ?? "audio-video",
          autoPlayRequestKey: status === "clip_playing" ? r.id : null,
        });
      } else if (status === "revealed") {
        // The player lets a running song go on from where it is, for as long as the reveal
        // lasts. Only after a refresh does it start again, at the clip's first second.
        const clipStart = r.clip_start_seconds ?? 0;
        setPreparedClip({
          videoId: r.youtube_video_id,
          startSeconds: clipStart,
          endSeconds: clipStart + DEFAULT_REVEALED_REPLAY_SECONDS,
          playbackMode: "audio-video",
          autoPlayRequestKey: `${r.id}-revealed`,
        });
      } else if (status === "worthy_playing") {
        setPreparedClip({
          videoId: r.youtube_video_id,
          startSeconds: 0,
          endSeconds: 7200,
          playbackMode: "audio-video",
          autoPlayRequestKey: `${r.id}-worthy`,
        });
      }
    },
    [],
  );

  const loadBundle = useCallback(
    async (roomId: string) => {
      if (!supabase) return;

      // ── Fetch all data first, then commit to state in one synchronous block ──
      // This prevents React from rendering with a partial state where room.status
      // has advanced (e.g. "revealed") but preparedClip still has old values
      // (e.g. the end of the question's clip), which would stop the song at the wrong moment.

      const { data: roomData, error: roomError } = await supabase
        .from("rooms")
        .select("*")
        .eq("id", roomId)
        .maybeSingle();

      if (roomError) {
        setStatusMsg(formatSupabaseErrorMessage(roomError, "Could not load room."));
        return;
      }
      if (!roomData) {
        setRoom(null);
        setPlayers([]);
        setRound(null);
        setAnswers([]);
        setStatusMsg("Room not found.");
        return;
      }

      const currentRoom = roomData as Room;

      const { data: roomPlayers, error: playersError } = await supabase
        .from("room_players")
        .select("*")
        .eq("room_id", roomId)
        .eq("is_host", false)
        .order("joined_at", { ascending: true });

      if (playersError) {
        setStatusMsg(formatSupabaseErrorMessage(playersError, "Could not load players."));
        return;
      }

      const roundQuery = currentRoom.current_round_id
        ? supabase
            .from("rounds")
            .select("*")
            .eq("id", currentRoom.current_round_id)
            .maybeSingle()
        : supabase
            .from("rounds")
            .select("*")
            .eq("room_id", roomId)
            .order("round_number", { ascending: false })
            .limit(1)
            .maybeSingle();

      const { data: currentRound, error: roundError } = await roundQuery;
      if (roundError) {
        setStatusMsg(formatSupabaseErrorMessage(roundError, "Could not load round."));
        return;
      }

      let normalizedRound: RoundRow | null = null;
      let roundAnswers: AnswerRow[] = [];

      // Fetch all rounds for the room (needed for cumulative leaderboard)
      const { data: allRoundsData, error: allRoundsError } = await supabase
        .from("rounds")
        .select("*")
        .eq("room_id", roomId)
        .order("round_number", { ascending: true });
      if (allRoundsError) {
        setStatusMsg(formatSupabaseErrorMessage(allRoundsError, "Could not load rounds."));
        return;
      }
      const normalizedAllRounds = ((allRoundsData ?? []) as RoundRow[]).map((r) => ({
        ...r,
        answer_options: Array.isArray(r.answer_options) ? r.answer_options : [],
      }));

      // Fetch all answers for the room (all rounds, for cumulative scoring)
      const { data: allAnswersData, error: allAnswersError } = await supabase
        .from("answers")
        .select("*")
        .eq("room_id", roomId);
      if (allAnswersError) {
        setStatusMsg(formatSupabaseErrorMessage(allAnswersError, "Could not load answers."));
        return;
      }
      const fetchedAllAnswers = (allAnswersData ?? []) as AnswerRow[];

      if (currentRound) {
        const normalized = currentRound as RoundRow;
        normalized.answer_options = Array.isArray(normalized.answer_options) ? normalized.answer_options : [];
        if (!normalized.youtube_video_id) {
          // Until the reveal, the video is hidden from phones in round_secrets;
          // the TV that created the room can read it there.
          const { data: secret, error: secretError } = await supabase
            .from("round_secrets")
            .select("youtube_video_id")
            .eq("round_id", normalized.id)
            .maybeSingle();
          if (secretError) {
            setStatusMsg(formatSupabaseErrorMessage(secretError, "Could not load the round's video."));
            return;
          }
          normalized.youtube_video_id = (secret?.youtube_video_id as string | null | undefined) ?? null;
        }
        normalizedRound = normalized;
        roundAnswers = fetchedAllAnswers.filter((a) => a.round_id === normalized.id);
      }

      // ── Commit all state synchronously — React batches into one render ──
      if (normalizedRound) {
        prepareRoundClip(normalizedRound, currentRoom.status);
      }
      setRoom(currentRoom);
      if (currentRoom.total_rounds) {
        setSelectedTotalRounds(currentRoom.total_rounds as 5 | 25 | 50);
      }
      setPlayers((roomPlayers ?? []) as RoomPlayer[]);
      setRound(normalizedRound);
      setAllRounds(normalizedAllRounds);
      setAnswers(roundAnswers);
      setAllAnswers(fetchedAllAnswers);
      setStatusMsg("");
    },
    [supabase],
  );

  const phaseEndsAt = room?.phase_ends_at ? new Date(room.phase_ends_at).getTime() : null;
  const phaseStartedAt = room?.phase_started_at ? new Date(room.phase_started_at).getTime() : null;
  // Counted with the database clock, which stamped the phase deadline.
  const phaseSecondsLeft = useSecondsLeft(phaseEndsAt);

  // The pause before the first question is the opening: the camera walks into the temple.
  // The question's own time starts only when the database moves on to "clip_playing".
  const opening = room?.status === "playing" && room.current_round_number === 1;
  // The results begin with a ceremony; the music comes back when its fanfare has rung out.
  const finished = room?.status === "finished";
  const hasPlayers = players.length > 0;
  const [skippedCeremony, setSkippedCeremony] = useState<number | null>(null);
  const hallSince = phaseStartedAt === null ? null : phaseStartedAt - (skippedCeremony === phaseStartedAt ? 60_000 : 0);
  const musicReturnsAt = finished && phaseStartedAt !== null ? phaseStartedAt + (hasPlayers ? ceremonyFor(players.length).crown + 2.8 : 2) * 1000 : null;
  const fadeOutMusic = useLobbyMusic(room?.status, opening ? phaseEndsAt : null, musicReturnsAt);
  const [arriving, setArriving] = useState<boolean | "far">(false); // the camera is on its way to the lobby, from the hall or the altar

  // The last song of the game fades instead of being cut, before the fanfare.
  const lastRound = room != null && room.current_round_number >= (room.total_rounds ?? 5) && (room.status === "revealed" || room.status === "worthy_playing");
  useEffect(() => {
    if (!lastRound || phaseEndsAt === null) return;
    const timer = window.setTimeout(() => void clipPlayerRef.current?.fadeOut(850), Math.max(0, phaseEndsAt - serverNow() - 850));
    return () => window.clearTimeout(timer);
  }, [lastRound, phaseEndsAt]);

  // The picture stays hidden until the clip really runs: before that YouTube shows the
  // video's title and thumbnail, which would give the answer away.
  // Question and reveal share one player, so the song goes on without loading again. The full
  // song gets its own, as `clipKey` says.
  const roundId = round?.id ?? null;
  const clipKey = `${roundId}:${room?.status === "worthy_playing" ? "worthy" : "round"}`;
  const [clip, setClip] = useState<{ key: string | null; on: boolean; ran: boolean; problem: string | null }>({ key: null, on: false, ran: false, problem: null });
  const handlePlayerState = useCallback((state: PlayerDebugState) => {
    setClip((before) => {
      const wasOn = before.key === clipKey && before.on;
      const on = state.playbackState === "playing" || (wasOn && (state.playbackState === "buffering" || state.playbackState === "paused"));
      const problem = state.errorFired ? state.errorMessage : null;
      const ran = on || (before.key === clipKey && before.ran);
      return before.key === clipKey && before.on === on && before.problem === problem ? before : { key: clipKey, on, ran, problem };
    });
  }, [clipKey]);

  // New round → allow the early worthy trigger again.
  useEffect(() => {
    worthyAutoTriggeredRef.current = false;
  }, [round?.id]);

  // Resume the TV's room after a refresh (if it was used in the last 12 hours).
  useEffect(() => {
    if (!supabase || resumeCheckedRef.current) return;
    resumeCheckedRef.current = true;

    const savedRoomId = window.localStorage.getItem(HOST_ROOM_STORAGE_KEY);
    if (!savedRoomId) return;

    void (async () => {
      const { data } = await supabase
        .from("rooms")
        .select("id, status, last_active_at, created_at")
        .eq("id", savedRoomId)
        .maybeSingle();
      const lastActive = data ? new Date(data.last_active_at ?? data.created_at).getTime() : 0;
      // A TV controls only the rooms it created itself.
      const { data: isMine, error } = await supabase.rpc("hosts_room", { p_room_id: savedRoomId });
      if (!data || (!error && !isMine) || Date.now() - lastActive > HOST_RESUME_MAX_IDLE_MS) {
        window.localStorage.removeItem(HOST_ROOM_STORAGE_KEY);
        return;
      }
      if (data.status !== "lobby" && data.status !== "finished") {
        setNeedsResumeClick(true);
      }
      if (data.status === "lobby") setArriving("far");
      await loadBundle(data.id as string);
    })().finally(() => setResuming(false));
  }, [loadBundle, supabase]);

  useEffect(() => {
    if (!supabase || !room?.id) return;

    const channel = supabase
      .channel(`host-room-${room.id}`)
      // Changes made before the live feed is running are never delivered, so read the room
      // once more when the database confirms it (also after a dropped connection).
      .on("system", {}, (message: { extension?: string; status?: string }) => {
        if (message.extension === "postgres_changes" && message.status === "ok") void loadBundle(room.id);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: `id=eq.${room.id}` }, () => {
        void loadBundle(room.id);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "room_players", filter: `room_id=eq.${room.id}` }, () => {
        void loadBundle(room.id);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "rounds", filter: `room_id=eq.${room.id}` }, () => {
        void loadBundle(room.id);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "answers", filter: `room_id=eq.${room.id}` }, () => {
        void loadBundle(room.id);
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadBundle, room?.id, supabase]);

  // ── AUTO-ADVANCE 1: phase_ends_at timer ──────────────────────────────────
  // Fires handleAdvance automatically when the phase deadline expires.
  useEffect(() => {
    if (!room?.phase_ends_at || room.status === "lobby" || room.status === "finished") return;
    if (isAdvancingPhase) return;

    const msRemaining = new Date(room.phase_ends_at).getTime() - serverNow();
    if (msRemaining <= 0) {
      void handleAdvance("auto-timer");
      return;
    }

    const timer = window.setTimeout(() => {
      void handleAdvance("auto-timer");
    }, msRemaining + 50); // +50ms buffer to ensure deadline has passed

    return () => window.clearTimeout(timer);
  // handleAdvance changes identity when room/round change, so this is intentional
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.phase_ends_at, room?.status, isAdvancingPhase]);

  // ── AUTO-ADVANCE 2: all players answered ────────────────────────────────
  // Skips straight from clip_playing to revealed the moment everyone answers.
  useEffect(() => {
    if (room?.status !== "clip_playing" && room?.status !== "answering") return;
    if (players.length === 0) return;
    if (answers.length < players.length) return;
    if (isAdvancingPhase) return;

    const timer = window.setTimeout(() => {
      void handleAdvance("all-answered");
    }, 60);

    return () => window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers.length, players.length, room?.status, isAdvancingPhase]);

  // ── AUTO-ADVANCE 3: early worthy vote majority ───────────────────────────
  // During revealed, if >49% vote worthy before the timer, skip immediately.
  useEffect(() => {
    if (room?.status !== "revealed") return;
    if (isAdvancingPhase) return;
    if (worthyAutoTriggeredRef.current) return;
    const nonHost = players.filter((p) => !p.is_host);
    if (nonHost.length === 0) return;
    const worthyYes = nonHost.filter((p) => p.worthy_vote === true).length;
    if ((worthyYes / nonHost.length) * 100 > 49) {
      worthyAutoTriggeredRef.current = true;
      void handleAdvance("worthy-early-vote");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [players, room?.status, isAdvancingPhase]);

  // ── AUTO-ADVANCE 4: all players ready in lobby ───────────────────────────────────────
  // NOTE: auto-start removed — host (or any player via the phone START GAME button) must
  // manually press START GAME so a single player can't accidentally start the game.
  // ── AUTO-ADVANCE 5: all players vote to play again ──────────────────────────────────
  // When the game is finished and every player has tapped "Play Again", restart automatically.
  useEffect(() => {
    if (room?.status !== "finished") return;
    if (isAdvancingPhase) return;
    const nonHost = players.filter((p) => !p.is_host);
    if (nonHost.length === 0) return;
    const allReady = nonHost.every((p) => p.is_ready);
    if (!allReady) return;
    void handlePlayAgain();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [players, room?.status, isAdvancingPhase]);

  const handleCreateRoom = async () => {
    if (!supabase) {
      setStatusMsg(getSupabaseSetupMessage());
      return;
    }

    setIsCreatingRoom(true);
    setStatusMsg("Summoning room...");

    try {
      let createdRoom: Room | null = null;

      for (let attempt = 0; attempt < 5; attempt += 1) {
        const code = generateRoomCode();
        const { data, error } = await supabase.rpc("create_room", { p_code: code });

        if (!error && data) {
          createdRoom = data as Room;
          break;
        }

        if (error && error.code !== "23505") {
          throw error;
        }
      }

      if (!createdRoom) {
        throw new Error("Could not generate unique room code.");
      }

      window.localStorage.setItem(HOST_ROOM_STORAGE_KEY, createdRoom.id);
      setNeedsResumeClick(false);
      if (!room) setArriving(true);
      await loadBundle(createdRoom.id);
    } catch (error) {
      setStatusMsg(formatSupabaseErrorMessage(error, "Could not create room."));
    } finally {
      setIsCreatingRoom(false);
    }
  };

  const TOTAL_ROUNDS = selectedTotalRounds;

  const handleSelectTotalRounds = async (n: 5 | 25 | 50) => {
    setSelectedTotalRounds(n);
    if (!supabase || !room) return;
    const { error } = await supabase.from("rooms").update({ total_rounds: n }).eq("id", room.id);
    if (error) setStatusMsg(formatSupabaseErrorMessage(error, "Could not change the number of rounds."));
  };

  // Starts a game. The database picks the songs, clears any previous game in this
  // room (so it also works after "Main menu") and ignores a second press.
  const handleStartGame = async () => {
    if (!supabase || !room) return;
    setArriving(false);

    try {
      const { error } = await supabase.rpc("start_game", {
        p_room_id: room.id,
        p_total_rounds: TOTAL_ROUNDS,
      });
      if (error) throw error;
      await loadBundle(room.id);
    } catch (error) {
      setStatusMsg(formatSupabaseErrorMessage(error, "Could not start game."));
    }
  };

  const answersByPlayer = useMemo(() => {
    const m = new Map<string, AnswerRow>();
    for (const a of answers) m.set(a.player_id, a);
    return m;
  }, [answers]);

  // Same ranking as the phones (lib/room.ts): only revealed rounds count, ties go to
  // the faster average answer. Also decides the winner stored when the game ends.
  const leaderboard = useMemo(
    () => buildLeaderboard(players, allRounds, allAnswers, round?.id),
    [allAnswers, allRounds, players, round?.id],
  );

  // The answer, the standings before and after this round, and the Worthy votes. Null until the
  // database has revealed the round.
  const reveal = useMemo<TempleReveal | null>(() => {
    if (!round || (room?.status !== "revealed" && room?.status !== "worthy_playing")) return null;
    const correct = round.correct_answer && /^[A-D]$/i.test(round.correct_answer) ? round.correct_answer.toUpperCase() : null;
    const before = buildLeaderboard(players, allRounds.filter((r) => r.id !== round.id), allAnswers);
    return {
      correct: correct ? correct.charCodeAt(0) - 65 : null,
      title: round.entry_title,
      artist: round.entry_artist,
      standings: compareStandings(before, leaderboard, (id) => answersByPlayer.get(id)?.answer_text, round.correct_answer),
      votes: players.map((p) => p.worthy_vote ?? null),
    };
  }, [room?.status, round, players, allRounds, allAnswers, leaderboard, answersByPlayer]);

  // Central phase-advance function — called both by buttons (skip) and auto-timers.
  // The database decides the next phase (worthy, next round or finished) and does
  // nothing if the game already moved on, so double clicks or two timers are harmless.
  const handleAdvance = useCallback(async (source: unknown = "manual") => {
    // Buttons pass their click event; treat that as a manual advance.
    const trigger = typeof source === "string" ? source : "manual";
    if (!supabase || !room) return;
    if (isAdvancingPhase) return; // block double-fire
    // Prevent auto-sources from firing without a deadline (except video-ended)
    if (trigger !== "manual" && trigger !== "video-ended" && !room.phase_ends_at) return;

    setIsAdvancingPhase(true);
    try {
      const { error } = await supabase.rpc("advance_room", {
        p_room_id: room.id,
        p_from_status: room.status,
        p_round_id: room.current_round_id ?? null,
        p_winner_name: leaderboard[0]?.nickname ?? null,
      });
      if (error) throw error;
      await loadBundle(room.id);
    } catch (error) {
      setStatusMsg(formatSupabaseErrorMessage(error, "Could not advance phase."));
    } finally {
      setIsAdvancingPhase(false);
    }
  }, [room, leaderboard, supabase, isAdvancingPhase, loadBundle]);
  // The player keeps the callback it was created with, so it goes through this to the newest one.
  const advanceRef = useRef(handleAdvance);
  useEffect(() => { advanceRef.current = handleAdvance; }, [handleAdvance]);
  const handleSongEnded = useCallback(() => void advanceRef.current("video-ended"), []);

  const handleSkip = useCallback(async () => {
    const song = lastRound ? clipPlayerRef.current?.fadeOut(450) : null;
    await Promise.all([fadeOutMusic(), song]);
    await handleAdvance("skip");
  }, [fadeOutMusic, handleAdvance, lastRound]);

  // Same start function as START GAME; the database avoids last game's songs.
  const handlePlayAgain = useCallback(async () => {
    if (!supabase || !room) return;
    setIsAdvancingPhase(true);
    try {
      worthyAutoTriggeredRef.current = false;
      const { error } = await supabase.rpc("start_game", {
        p_room_id: room.id,
        p_total_rounds: room.total_rounds ?? TOTAL_ROUNDS,
      });
      if (error) throw error;
      await loadBundle(room.id);
    } catch (error) {
      setStatusMsg(formatSupabaseErrorMessage(error, "Could not start new game."));
    } finally {
      setIsAdvancingPhase(false);
    }
  }, [TOTAL_ROUNDS, loadBundle, room, supabase]);

  const handleReturnToMenu = useCallback(async () => {
    if (!supabase || !room) return;
    try {
      await supabase.from("room_players").update({ is_ready: false, worthy_vote: null }).eq("room_id", room.id).eq("is_host", false);
      await supabase
        .from("rooms")
        .update({
          status: "lobby",
          current_round_id: null,
          current_round_number: 0,
          phase_started_at: null,
          phase_ends_at: null,
          winner_name: null,
        })
        .eq("id", room.id);
      await loadBundle(room.id);
    } catch (error) {
      setStatusMsg(formatSupabaseErrorMessage(error, "Could not return to menu."));
    }
  }, [loadBundle, room, supabase]);

  // Skipping is shared: the ceremony is timed from `phase_started_at`, so moving that back tells
  // the phones (and this TV after a refresh) that everything has been shown.
  const handleSkipCeremony = useCallback(() => {
    if (!supabase || !room || phaseStartedAt === null) return;
    setSkippedCeremony(phaseStartedAt);
    void supabase.from("rooms").update({ phase_started_at: new Date(phaseStartedAt - 60_000).toISOString() }).eq("id", room.id).eq("status", "finished").then(() => {});
  }, [phaseStartedAt, room, supabase]);

  const configuredSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/$/, "");
  const [runtimeOrigin, setRuntimeOrigin] = useState("");
  useEffect(() => { setRuntimeOrigin(window.location.origin.replace(/\/$/, "")); }, []);
  // Prefer the actual browser origin (always accurate) over the env var which may point to an old deployment
  const siteUrl = runtimeOrigin || configuredSiteUrl || "http://localhost:3002";
  const joinPageUrl = `${siteUrl}/join`;
  const qrTarget = room ? `${joinPageUrl}?room=${room.code}` : joinPageUrl;
  const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(qrTarget)}`;

  // Changing this key makes the player (re)start the current clip; the resume click
  // bumps it so sound starts again after a refresh.
  const playRequestKey = preparedClip.autoPlayRequestKey
    ? `${preparedClip.autoPlayRequestKey}#${resumeNonce}`
    : null;

  const handleResumeClick = () => {
    setNeedsResumeClick(false);
    setResumeNonce((n) => n + 1);
  };

  const renderLobby = () => (
    <TvLobby
      roomCode={room!.code}
      joinUrl={joinPageUrl}
      qrCodeUrl={qrCodeUrl}
      players={opening ? players.map((p) => ({ ...p, is_ready: true })) : players}
      totalRounds={selectedTotalRounds}
      creatingRoom={isCreatingRoom}
      leaving={opening}
      arriving={arriving}
      onCreateRoom={() => void handleCreateRoom()}
      onSelectRounds={(n) => void handleSelectTotalRounds(n)}
      onStart={() => void handleStartGame()}
    />
  );

  const renderTemple = () => {
    const phase: TemplePhase = opening ? "opening" : room?.status === "playing" ? "intro" : room?.status === "revealed" ? "reveal" : room?.status === "worthy_playing" ? "worthy" : "question";
    const clipSeconds = Math.max(5, (round?.clip_end_seconds ?? 15) - (round?.clip_start_seconds ?? 0));
    const phaseSeconds = phase === "reveal" || phase === "worthy" ? getPhaseDurationSeconds(room!.status) : clipSeconds;
    const thisClip = clip.key === clipKey ? clip : null;
    const late = (phase === "question" || phase === "reveal" || phase === "worthy") && !needsResumeClick && !thisClip?.ran && phaseSeconds - phaseSecondsLeft >= 5;
    const problem = thisClip?.problem ?? (!late ? null
      : phase === "question" ? "YouTube is not sending this clip. You can still answer, or skip to the next one."
      : phase === "reveal" ? "YouTube is not sending this video." : "YouTube is not sending this video. Press CONTINUE to go on.");
    return (
      <TvTemple
        phase={phase}
        startedAt={phaseStartedAt}
        secondsLeft={phaseSecondsLeft}
        totalSeconds={phaseSeconds}
        roundNumber={room?.current_round_number ?? 0}
        totalRounds={room?.total_rounds ?? 5}
        roomCode={room?.code ?? "----"}
        question={round?.prompt_text ?? "Which song is currently playing?"}
        options={(round?.answer_options ?? []).slice(0, 4)}
        mode={preparedClip.playbackMode}
        players={players.map((p) => ({ id: p.id, nickname: p.nickname, answered: answersByPlayer.has(p.player_id) }))}
        reveal={reveal}
        pictureOn={thisClip?.on ?? false}
        problem={problem}
        onSkip={() => void handleSkip()}
      >
        <TimedYouTubePlayer
          key={phase === "worthy" ? `${clipKey}:${playRequestKey}` : clipKey}
          ref={clipPlayerRef}
          videoId={preparedClip.videoId}
          startSeconds={preparedClip.startSeconds}
          endSeconds={preparedClip.endSeconds}
          playbackMode={preparedClip.playbackMode}
          autoPlayRequestKey={playRequestKey}
          onDebugChange={handlePlayerState}
          onVideoEnded={phase === "worthy" ? handleSongEnded : undefined}
          seamless={phase !== "worthy"}
          naked
        />
      </TvTemple>
    );
  };

  const renderLeaderboard = () => (
    <>
      <div style={{ display: "flex", flexDirection: "column", height: "100%", width: "100%", position: "relative", zIndex: 2, padding: "24px 60px 20px" }}>
        <Laurel size={48}>
          <h1 style={{ fontFamily: "Cinzel,serif", fontSize: 52, fontWeight: 900, color: TX, letterSpacing: ".1em", margin: 0 }}>STANDINGS</h1>
        </Laurel>

        <div style={{ display: "flex", gap: 24, flex: 1, marginTop: 20 }}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 9 }}>
            {leaderboard.map((p, i) => (
              <Panel key={p.playerId} style={{ padding: "13px 22px", display: "flex", alignItems: "center", gap: 18, background: i === 0 ? "rgba(201,151,58,.1)" : "rgba(13,10,40,.8)" }}>
                <span style={{ fontSize: i < 3 ? 28 : 18, width: 50, textAlign: "center", lineHeight: 1 }}>{i + 1}</span>
                <Avatar name={p.nickname} size={i === 0 ? 48 : 36} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontFamily: "Cinzel,serif", fontSize: i === 0 ? 26 : 20, fontWeight: 700, color: i === 0 ? G : TX }}>{p.nickname}</div>
                </div>
                {p.roundGain > 0 && <span style={{ color: "#4CC870", fontSize: 14, fontWeight: 600 }}>+{p.roundGain}</span>}
                <div style={{ fontFamily: "Cinzel,serif", fontSize: i === 0 ? 32 : 22, fontWeight: 900, color: i === 0 ? G : TX, minWidth: 110, textAlign: "right" }}>{p.score.toLocaleString()}</div>
              </Panel>
            ))}
          </div>

          <div style={{ width: 270, display: "flex", flexDirection: "column", gap: 12 }}>
            <Panel style={{ padding: "18px 20px", textAlign: "center" }}>
              <p style={{ color: `${TX}44`, fontSize: 11, letterSpacing: ".2em", marginBottom: 8 }}>NEXT ROUND IN</p>
              <Ring value={phaseSecondsLeft} max={8} size={100} fontSize={40} />
            </Panel>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "center", marginTop: 14, gap: 12 }}>
          <Btn onClick={handleAdvance} size="sm">NEXT PHASE</Btn>
        </div>
      </div>
    </>
  );

  const renderHall = () => (
    <TvHall
      ranking={leaderboard.map((p) => ({ id: p.playerId, nickname: p.nickname, score: p.score, averageMs: p.avgAnswerMs, again: players.some((q) => q.player_id === p.playerId && q.is_ready) }))}
      startedAt={hallSince}
      onSkip={skippedCeremony === phaseStartedAt ? undefined : handleSkipCeremony}
      onPlayAgain={() => void handlePlayAgain()}
      onMainMenu={() => { setArriving(true); void handleReturnToMenu(); }}
    />
  );

  const inLobby = room?.status === "lobby";
  const inTemple = room?.status === "playing" || room?.status === "clip_playing" || room?.status === "answering" || room?.status === "revealed" || room?.status === "worthy_playing";
  const view = room?.status === "revealed" ? "reveal" : room?.status === "worthy_playing" ? "worthy" : "question";

  const show = useMemo<Show>(() => {
    if (!room) return resuming ? { place: "realm", view: "gate" } : { place: "realm", view: "altar", charging: isCreatingRoom };
    if (inLobby) return { place: "sanctuary" };
    if (opening && phaseStartedAt && phaseEndsAt) return { place: "opening", startsAt: phaseStartedAt, endsAt: phaseEndsAt };
    if (finished) return { place: "hall", since: hallSince ?? 0, players: players.length };
    return { place: "theatre", view, since: phaseStartedAt ?? 0 };
  }, [inLobby, opening, finished, view, phaseStartedAt, phaseEndsAt, hallSince, players.length, room, resuming, isCreatingRoom]);
  const worthyYes = players.filter((p) => p.worthy_vote === true).length;
  const stage: Scene = {
    cheers: room?.status === "clip_playing" ? answers.length : 0,
    verdict: view === "reveal" ? reveal?.correct ?? null : null,
    standings: view === "reveal",
    votes: view === "reveal" ? worthyYes : 0,
    fervor: view === "reveal" ? Math.min(1, worthyYes / votesNeeded(players.length)) : 0,
  };
  const light = opening ? { flames: lobbyLight(players.map((p) => ({ ...p, is_ready: true }))).flames, power: 1 } : lobbyLight(players);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", height: "100vh", position: "relative", overflow: "hidden" }}>
      <TvWorld
        show={show}
        flames={light.flames}
        power={light.power}
        listening={room?.status === "clip_playing" && round?.playback_mode === "audio-only"}
        stage={stage}
        encores={finished ? players.filter((p) => p.is_ready).length : 0}
        dim={room?.status === "leaderboard"}
        wait={resuming && !room}
      >
        {!room && (resuming ? <TvGate /> : <TvSummoning creating={isCreatingRoom} message={isCreatingRoom ? "" : statusMsg} onCreateRoom={() => void handleCreateRoom()} />)}
        <TempleRehearsal />
        <HallRehearsal />
        {(inLobby || opening) && renderLobby()}
        {inTemple && renderTemple()}
        {finished && renderHall()}
        {room?.status === "leaderboard" && ( // an older kind of round; the database no longer makes it
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center" }}>{renderLeaderboard()}</div>
        )}
      </TvWorld>

      {statusMsg && room && (
        <div style={{ position: "absolute", bottom: 10, left: "50%", transform: "translateX(-50%)", zIndex: 100, borderRadius: 8, border: "1px solid rgba(255,255,255,.2)", background: "rgba(0,0,0,.45)", padding: "6px 10px", fontSize: 12, color: `${TX}cc` }}>
          {statusMsg}
        </div>
      )}

      {needsResumeClick && room && (
        <button
          type="button"
          onClick={handleResumeClick}
          style={{ position: "absolute", inset: 0, zIndex: 200, border: "none", background: "rgba(7,5,26,.88)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
        >
          <Panel glow style={{ padding: "34px 54px", textAlign: "center" }}>
            <p style={{ color: `${TX}55`, fontSize: 12, letterSpacing: ".3em", marginBottom: 10 }}>ROOM {room.code} · GAME IN PROGRESS</p>
            <p className="gold-shimmer" style={{ fontFamily: "Cinzel,serif", fontSize: 44, fontWeight: 900, letterSpacing: ".1em", lineHeight: 1.1 }}>CLICK TO RESUME</p>
            <p style={{ color: `${TX}55`, fontSize: 13, marginTop: 12 }}>The game kept going. The click lets the browser play sound again.</p>
          </Panel>
        </button>
      )}
    </div>
  );
}
