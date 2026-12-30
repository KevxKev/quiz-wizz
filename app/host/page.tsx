"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { lobbyLight, TvLobby, type RoundChoice } from "@/components/host/TvLobby";
import { TimedYouTubePlayer, type PlayerDebugState, type TimedYouTubePlayerHandle } from "@/components/host/TimedYouTubePlayer";
import { compareStandings, votesNeeded } from "@/components/host/standings";
import { TempleRehearsal, TvTemple, type TemplePhase, type TempleReveal } from "@/components/host/TvTemple";
import { HallRehearsal, TvHall } from "@/components/host/TvHall";
import { TvGate } from "@/components/host/TvGate";
import { HostDesk, type Asking } from "@/components/host/HostDesk";
import { TvResume } from "@/components/host/TvResume";
import { TvSummoning } from "@/components/host/TvSummoning";
import { TvWorld } from "@/components/host/TvWorld";
import { useLobbyMusic } from "@/components/host/useLobbyMusic";
import { useBackGuard } from "@/lib/back-guard";
import { closeRoom, rememberRoom, savedRoom } from "@/lib/host-room";
import { useHurry } from "@/lib/use-hurry";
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
import { ClosedGate, HostGate } from "@/components/HostGate";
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
import { followRoom, readAsHost, type GameState } from "@/lib/game-state";
import { formatSupabaseErrorMessage, getSupabaseBrowserClient, getSupabaseSetupMessage, isConnectionError, logProblem } from "@/lib/supabase";
import { useWakeLock } from "@/lib/wake-lock";
import { inLanguage, useT } from "@/lib/language";
import type { Catalogue, PlaybackMode, Room, RoomPlayer, Round, RoundAnswer } from "@/types/game";

// Rooms idle longer than this are not resumed; the TV offers a fresh room instead.
const HOST_RESUME_MAX_IDLE_MS = 12 * 60 * 60 * 1000;

const NO_PLAYERS: RoomPlayer[] = [];
const NO_ROUNDS: Round[] = [];
const NO_ANSWERS: RoundAnswer[] = [];

export default function HostPage() {
  return (
    <HostGate>
      <HostScreen />
    </HostGate>
  );
}

function HostScreen() {
  const t = useT();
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
  const savedRef = useRef(savedRoom());
  const [arriving, setArriving] = useState<boolean | "far" | "aerial">(false); // the camera is on its way to the lobby, from the altar or, after a game, round Olympus
  // The room this TV follows, and the newest picture of it. Until it is known whether the TV
  // still has a room, the gate stays closed.
  const [roomId, setRoomId] = useState<string | null>(savedRoom);
  const [resuming, setResuming] = useState(roomId !== null);
  const [game, setGame] = useState<GameState | null>(null);
  const [offline, setOffline] = useState(false);
  const feedRef = useRef<ReturnType<typeof followRoom> | null>(null);
  const refresh = useCallback(() => feedRef.current?.refresh() ?? Promise.resolve(), []);

  const room: Room | null = game?.room ?? null;
  const allRounds = game?.rounds ?? NO_ROUNDS;
  const allAnswers = game?.answers ?? NO_ANSWERS;
  // Whoever was removed after the end is still in the final ranking, but nobody waits for them.
  const ranked = game?.players ?? NO_PLAYERS;
  const players = useMemo(() => ranked.filter((p) => !p.removed), [ranked]);
  const currentRoundId = room?.current_round_id ?? null;
  const round = useMemo(() => allRounds.find((r) => r.id === currentRoundId) ?? null, [allRounds, currentRoundId]);
  const answersByPlayer = useMemo(() => new Map(allAnswers.filter((a) => a.round_id === round?.id).map((a) => [a.player_id, a])), [allAnswers, round?.id]);

  const [statusMsg, setStatusMsg] = useState("");
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const isCreatingRoom = creating || (!resuming && roomId !== null && game !== null && roomId !== game.room.id);
  const [asking, setAsking] = useState<Asking>(null);
  const [isAdvancingPhase, setIsAdvancingPhase] = useState(false);
  const selectedTotalRounds = (room?.total_rounds ?? 5) as RoundChoice;
  useEffect(() => {
    if (!statusMsg) return;
    const timer = window.setTimeout(() => setStatusMsg(""), 7000);
    return () => window.clearTimeout(timer);
  }, [statusMsg]);
  const complain = useCallback((error: unknown, fallback: string) => {
    if (isConnectionError(error)) { logProblem(fallback, error); setOffline(true); } else setStatusMsg(formatSupabaseErrorMessage(error, fallback));
  }, []);

  // Pre-loads clip config into state so the single player is always warm when a phase mounts
  const prepareRoundClip = useCallback(
    (r: Round | null, status: Room["status"] | null) => {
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

  // Follows the room. The clip is prepared together with the picture it belongs to, so the player
  // never sees a new phase with the old clip.
  useEffect(() => {
    if (!supabase || !roomId) return;
    let first = true;
    const feed = feedRef.current = followRoom(supabase, {
      topic: `host:${roomId}`,
      read: readAsHost(supabase, roomId),
      everyMs: 5000,
      onOnline: (online, error) => { setOffline(!online); if (!online) logProblem("The room could not be read.", error); },
      onGone: () => {
        if (creatingRef.current) return; // it closed because this TV is opening the next one
        rememberRoom(null);
        setRoomId(null);
        setGame(null);
        setResuming(false);
      },
      onState: (state) => {
        const { room: now } = state;
        if (first && savedRef.current === roomId) {
          // Back after a refresh, if the room was used in the last 12 hours.
          savedRef.current = null;
          if (Date.now() - new Date(now.last_active_at ?? 0).getTime() > HOST_RESUME_MAX_IDLE_MS) {
            rememberRoom(null);
            setRoomId(null);
            setResuming(false);
            return;
          }
          // Whoever came through the main menu has clicked already.
          if (now.status !== "lobby" && now.status !== "finished" && !navigator.userActivation?.hasBeenActive) setNeedsResumeClick(true);
          if (now.status === "lobby") setArriving("far");
        }
        first = false;
        prepareRoundClip(state.rounds.find((r) => r.id === now.current_round_id) ?? null, now.status);
        setGame(state);
        setResuming(false);
      },
    });
    return () => { feed.stop(); if (feedRef.current === feed) feedRef.current = null; };
  }, [supabase, roomId, prepareRoundClip]);

  const phaseEndsAt = room?.phase_ends_at ? new Date(room.phase_ends_at).getTime() : null;
  const phaseStartedAt = room?.phase_started_at ? new Date(room.phase_started_at).getTime() : null;
  // Counted with the database clock, which stamped the phase deadline.
  const phaseSecondsLeft = useSecondsLeft(phaseEndsAt);

  // The pause before the first question is the opening: the camera walks into the temple.
  // The question's own time starts only when the database moves on to "clip_playing".
  const opening = room?.status === "playing" && room.current_round_number === 1;
  // The results begin with a ceremony; the music comes back when its fanfare has rung out.
  const finished = room?.status === "finished";
  const hasPlayers = ranked.length > 0;
  const [skippedCeremony, setSkippedCeremony] = useState<number | null>(null);
  const hallSince = phaseStartedAt === null ? null : phaseStartedAt - (skippedCeremony === phaseStartedAt ? 60_000 : 0);
  const musicReturnsAt = finished && phaseStartedAt !== null ? phaseStartedAt + (hasPlayers ? ceremonyFor(ranked.length).crown + 2.8 : 2) * 1000 : null;
  const fadeOutMusic = useLobbyMusic(room?.status, opening ? phaseEndsAt : null, musicReturnsAt);

  // Every song fades at the end of its round instead of being cut; the last one before the fanfare.
  const lastRound = room != null && room.current_round_number >= (room.total_rounds ?? 5) && (room.status === "revealed" || room.status === "worthy_playing");
  useEffect(() => {
    if ((room?.status !== "revealed" && room?.status !== "worthy_playing") || phaseEndsAt === null) return;
    const ms = lastRound ? 850 : 500, timer = window.setTimeout(() => void clipPlayerRef.current?.fadeOut(ms), Math.max(0, phaseEndsAt - serverNow() - ms));
    return () => window.clearTimeout(timer);
  }, [lastRound, room?.status, phaseEndsAt]);

  // The picture stays hidden until the clip really runs: before that YouTube shows the
  // video's title and thumbnail, which would give the answer away.
  // Question and reveal share one player, so the song goes on without loading again. The full
  // song gets its own, as `clipKey` says.
  const clipKey = `${round?.id ?? null}:${room?.status === "worthy_playing" ? "worthy" : "round"}`;
  const [clip, setClip] = useState<{ key: string | null; on: boolean; clear: boolean; ran: boolean; problem: string | null }>({ key: null, on: false, clear: false, ran: false, problem: null });
  const handlePlayerState = useCallback((state: PlayerDebugState) => {
    setClip((before) => {
      const wasOn = before.key === clipKey && before.on;
      const on = state.playbackState === "playing" || (wasOn && (state.playbackState === "buffering" || state.playbackState === "paused"));
      const problem = state.errorFired ? state.errorMessage : null;
      const ran = on || (before.key === clipKey && before.ran);
      const clear = on && state.clear;
      return before.key === clipKey && before.on === on && before.clear === clear && before.problem === problem ? before : { key: clipKey, on, clear, ran, problem };
    });
  }, [clipKey]);

  // The next song, known to this TV alone while the last answer is still on the screen. Its player
  // runs ahead, silent and unseen, until YouTube's own buttons have left the picture.
  const [next, setNext] = useState<{ after: string; status: string; videoId: string; startSeconds: number; endSeconds: number; playbackMode: PlaybackMode } | null>(null);
  const [songOver, setSongOver] = useState<{ round: string; at: number } | null>(null);
  const roundId = round?.id ?? null, phaseNow = room?.status, followed = (room?.current_round_number ?? 0) < (room?.total_rounds ?? 5);
  useEffect(() => {
    if (phaseNow !== "worthy_playing" || !roundId) return;
    const timer = window.setInterval(() => {
      const left = clipPlayerRef.current?.remaining() ?? null;
      if (left === null || left > 20) return;
      setSongOver({ round: roundId, at: serverNow() + left * 1000 });
      window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phaseNow, roundId]);
  const roundOver = phaseNow === "revealed" ? phaseEndsAt : phaseNow === "worthy_playing" && songOver?.round === roundId ? songOver.at : null;
  // The pause before the next question is one second, and the database takes a moment twice.
  const nextQuestionAt = phaseNow === "playing" ? phaseEndsAt : roundOver === null || !followed ? null : roundOver + 1300;
  useEffect(() => {
    if (!supabase || !roomId || !roundId || !phaseNow || roundOver === null || !followed) return;
    // Late enough not to disturb the standings while they move.
    const timer = window.setTimeout(async () => {
      const { data } = await supabase.rpc("host_next_song", { p_room_id: roomId });
      if (data?.after_round !== roundId || !data.youtube_video_id) return; // then the clip simply starts later
      setNext({ after: roundId, status: phaseNow, videoId: data.youtube_video_id, startSeconds: data.clip_start_seconds ?? 0, endSeconds: data.clip_end_seconds ?? 15, playbackMode: data.playback_mode ?? "audio-video" });
    }, Math.max(0, roundOver - serverNow() - 8500));
    return () => window.clearTimeout(timer);
  }, [supabase, roomId, roundId, phaseNow, roundOver, followed]);
  // YouTube refuses a video: another song takes its place. For the next question nobody notices;
  // the question on the screen begins again. After a few in a row it is the connection, not the song.
  const refusedRef = useRef({ round: "", times: 0, reports: new Set<string>(), videos: new Set<string>() });
  const handleRefused = useCallback(async (videoId: string) => {
    if (!supabase || !roomId || !room || !roundId || phaseNow === "worthy_playing" && next?.videoId !== videoId) return;
    const refused = refusedRef.current, round = `${roomId}:${room.current_round_number}`, report = `${roundId}:${videoId}`;
    refused.videos.add(videoId);
    if (refused.round !== round) { refused.round = round; refused.times = 0; }
    if (refused.reports.has(report) || refused.times >= 4) return; // YouTube says it several times
    refused.reports.add(report);
    refused.times += 1;
    const { data, error } = await supabase.rpc("host_replace_song", { p_room_id: roomId, p_video: videoId, p_refused: [...refused.videos].slice(-100) });
    if (error) logProblem("The song could not be replaced.", error);
    else if (data?.after_round && data.youtube_video_id) setNext({ after: data.after_round, status: phaseNow ?? "", videoId: data.youtube_video_id, startSeconds: data.clip_start_seconds ?? 0, endSeconds: data.clip_end_seconds ?? 15, playbackMode: data.playback_mode ?? "audio-video" });
    else if (data?.round_id) await refresh();
  }, [supabase, roomId, room, roundId, phaseNow, next, refresh]);
  const standby = next !== null && next.after === roundId && next.status === phaseNow ? next : null;

  // New round → allow the early worthy trigger again.
  useEffect(() => {
    worthyAutoTriggeredRef.current = false;
  }, [round?.id]);

  // The TV stays awake through the game; a lobby or a result nobody touches lets it sleep in the end.
  const waiting = room === null ? null : room.status === "lobby" || finished ? `${room.id}:${room.status}:${players.length}` : `${room.id}:${room.current_round_id}`;
  useWakeLock(waiting, 90);

  const handleCreateRoom = async () => {
    setAsking(null);
    if (!supabase) {
      setStatusMsg(getSupabaseSetupMessage());
      return;
    }
    setCreating(true);
    creatingRef.current = true;
    setStatusMsg("");
    try {
      let created: { id: string } | null = null;
      for (let attempt = 0; attempt < 5 && !created; attempt += 1) {
        // The room this TV has now, if any, closes at the same moment.
        const { data, error } = await supabase.rpc("open_room", { p_code: generateRoomCode(), p_replaces: room?.id ?? null });
        if (error && error.code !== "23505") throw error; // that code exists already: try another
        created = data as { id: string } | null;
      }
      if (!created) throw new Error("no free room code");
      rememberRoom(created.id);
      setNeedsResumeClick(false);
      if (!room) setArriving(true);
      setRoomId(created.id);
    } catch (error) {
      const message = formatSupabaseErrorMessage(error, "The room could not be created. Please try again.");
      setStatusMsg(message);
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  };
  const handleNewRoom = () => { if (players.length) setAsking({ kind: "new-room" }); else void handleCreateRoom(); };

  const handleRemovePlayer = async (id: string) => {
    if (!supabase || !room) return;
    const { error } = await supabase.rpc("remove_player", { p_room_id: room.id, p_room_player_id: id });
    if (error) complain(error, "The player could not be removed. Please try again.");
    await refresh();
  };
  const handleReturnRequest = async (id: string, allow: boolean) => {
    if (!supabase || !room) return;
    const { error } = await supabase.rpc("answer_return", { p_room_id: room.id, p_request_id: id, p_allow: allow });
    if (error) complain(error, "That did not work. Please try again.");
    await refresh();
  };

  const TOTAL_ROUNDS = selectedTotalRounds;

  const handleSelectTotalRounds = async (n: RoundChoice) => {
    if (!supabase || !room) return;
    setGame((now) => now && { ...now, room: { ...now.room, total_rounds: n } }); // at once; the database follows
    const { error } = await supabase.rpc("host_set_rounds", { p_room_id: room.id, p_total_rounds: n });
    if (error) complain(error, "The number of rounds could not be changed.");
    await refresh();
  };

  const handleCatalogue = async (catalogue: Catalogue) => {
    if (!supabase || !room) return;
    setGame((now) => now && { ...now, room: { ...now.room, catalogue } });
    const { error } = await supabase.rpc("host_set_catalogue", { p_room_id: room.id, p_catalogue: catalogue });
    if (error) complain(error, "The music could not be changed.");
    await refresh();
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
      await refresh();
    } catch (error) {
      complain(error, "The game could not be started. Please try again.");
    }
  };

  // Same ranking as the phones (lib/room.ts): only revealed rounds count, ties go to
  // the faster average answer. Also decides the winner stored when the game ends.
  const leaderboard = useMemo(
    () => buildLeaderboard(ranked, allRounds, allAnswers, round?.id),
    [allAnswers, allRounds, ranked, round?.id],
  );

  // The answer, the standings before and after this round, and the Worthy votes. Null until the
  // database has revealed the round.
  const roomStatus = room?.status;
  const reveal = useMemo<TempleReveal | null>(() => {
    if (!round || (roomStatus !== "revealed" && roomStatus !== "worthy_playing")) return null;
    const correct = round.correct_answer && /^[A-D]$/i.test(round.correct_answer) ? round.correct_answer.toUpperCase() : null;
    const before = buildLeaderboard(players, allRounds.filter((r) => r.id !== round.id), allAnswers);
    return {
      correct: correct ? correct.charCodeAt(0) - 65 : null,
      title: round.entry_title ?? null,
      artist: round.entry_artist ?? null,
      library: round.library ?? null,
      standings: compareStandings(before, leaderboard, (id) => answersByPlayer.get(id)?.answer_text, round.correct_answer ?? null),
      votes: players.map((p) => p.worthy_vote ?? null),
    };
  }, [roomStatus, round, players, allRounds, allAnswers, leaderboard, answersByPlayer]);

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
      await refresh();
    } catch (error) {
      complain(error, "The game could not go on. Trying again.");
      await new Promise((resolve) => window.setTimeout(resolve, 1000)); // the timers try again by themselves
    } finally {
      setIsAdvancingPhase(false);
    }
  }, [room, leaderboard, supabase, isAdvancingPhase, refresh, complain]);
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
      await refresh();
    } catch (error) {
      complain(error, "The new game could not be started. Please try again.");
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
    } finally {
      setIsAdvancingPhase(false);
    }
  }, [TOTAL_ROUNDS, refresh, complain, room, supabase]);

  // ── AUTO-ADVANCE 1: phase_ends_at timer ──────────────────────────────────
  // Fires handleAdvance automatically when the phase deadline expires.
  useEffect(() => {
    if (!room?.phase_ends_at || room.status === "lobby" || room.status === "finished") return;
    if (isAdvancingPhase) return;

    const msRemaining = new Date(room.phase_ends_at).getTime() - serverNow();
    const timer = window.setTimeout(() => {
      void handleAdvance("auto-timer");
    }, Math.max(0, msRemaining + 50)); // +50ms buffer to ensure deadline has passed

    return () => window.clearTimeout(timer);
  // handleAdvance changes identity when room/round change, so this is intentional
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.phase_ends_at, room?.status, isAdvancingPhase]);

  const unanswered = players.filter((p) => !answersByPlayer.has(p.player_id)).length;
  // ── AUTO-ADVANCE 2: all players answered ────────────────────────────────
  // Skips straight from clip_playing to revealed the moment everyone answers.
  useEffect(() => {
    if (room?.status !== "clip_playing" && room?.status !== "answering") return;
    if (unanswered > 0 || players.length === 0) return;
    if (isAdvancingPhase) return;

    const timer = window.setTimeout(() => {
      void handleAdvance("all-answered");
    }, 60);

    return () => window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unanswered, players.length, room?.status, isAdvancingPhase]);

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
      const timer = window.setTimeout(() => {
        worthyAutoTriggeredRef.current = true;
        void handleAdvance("worthy-early-vote");
      }, 0);
      return () => window.clearTimeout(timer);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [players, room?.status, isAdvancingPhase]);

  // ── AUTO-ADVANCE 4: all players ready in lobby ───────────────────────────────────────
  // There is none: only START GAME on the TV begins a game, never a phone (TvLobby.tsx).
  // ── AUTO-ADVANCE 5: all players vote to play again ──────────────────────────────────
  // When the game is finished and every player has tapped "Play Again", restart automatically.
  useEffect(() => {
    if (room?.status !== "finished") return;
    if (isAdvancingPhase) return;
    const nonHost = players.filter((p) => !p.is_host);
    if (nonHost.length === 0) return;
    const allReady = nonHost.every((p) => p.is_ready);
    if (!allReady) return;
    const timer = window.setTimeout(() => void handlePlayAgain(), 0);
    return () => window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [players, room?.status, isAdvancingPhase]);

  const handleReturnToMenu = useCallback(async () => {
    if (!supabase || !room) return;
    const { error } = await supabase.rpc("host_to_lobby", { p_room_id: room.id });
    if (error) complain(error, "The way back to the lobby is closed. Please try again.");
    await refresh();
  }, [refresh, complain, room, supabase]);

  // Skipping is shared: the ceremony is timed from `phase_started_at`, so moving that back tells
  // the phones (and this TV after a refresh) that everything has been shown.
  const handleSkipCeremony = useCallback(() => {
    if (!supabase || !room || phaseStartedAt === null) return;
    setSkippedCeremony(phaseStartedAt);
    void supabase.rpc("host_skip_ceremony", { p_room_id: room.id }).then(() => {});
  }, [phaseStartedAt, room, supabase]);

  // Back to the main menu closes the room; HOST A GAME then leads to the altar and a new one.
  const router = useRouter();
  const [homeward, setHomeward] = useState(false);
  const goHome = () => {
    setAsking(null);
    setHomeward(true);
    void fadeOutClip();
    feedRef.current?.stop(); // this screen keeps its picture until it is gone
    rememberRoom(null);
    window.setTimeout(() => {
      if (supabase && roomId) void closeRoom(supabase, roomId);
      router.push("/");
    }, 380);
  };
  const fadeOutClip = () => clipPlayerRef.current?.fadeOut(350);
  useBackGuard(room !== null && !homeward, () => setAsking({ kind: "menu" }));

  const configuredSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/$/, "");
  const [runtimeOrigin] = useState(() => (typeof window === "undefined" ? "" : window.location.origin)); // only ever drawn behind the host gate, in the browser
  // Prefer the actual browser origin (always accurate) over the env var which may point to an old deployment
  // A TV still opened at the first address of the game sends its players to the new one, where they find the same room.
  const siteUrl = (runtimeOrigin || configuredSiteUrl || "http://localhost:3002").replace("//olympusnight.vercel.app", "//olympusnight.com");
  const joinPageUrl = `${siteUrl}/join`;
  const qrTarget = room ? `${joinPageUrl}?room=${room.code}` : joinPageUrl;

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
      qrText={qrTarget}
      players={opening ? players.map((p) => ({ ...p, is_ready: true })) : players}
      totalRounds={selectedTotalRounds}
      creatingRoom={isCreatingRoom}
      catalogue={room!.catalogue}
      libraries={room!.libraries}
      onCatalogue={(catalogue) => void handleCatalogue(catalogue)}
      leaving={opening || homeward}
      onMenu={() => setAsking({ kind: "menu" })}
      arriving={arriving}
      onCreateRoom={handleNewRoom}
      onSelectRounds={(n) => void handleSelectTotalRounds(n)}
      onStart={() => void handleStartGame()}
    />
  );

  const templePhase: TemplePhase = opening ? "opening" : room?.status === "playing" ? "intro" : room?.status === "revealed" ? "reveal" : room?.status === "worthy_playing" ? "worthy" : "question";
  const renderTemple = () => {
    const phase = templePhase;
    const clipSeconds = Math.max(5, (round?.clip_end_seconds ?? 15) - (round?.clip_start_seconds ?? 0));
    const phaseSeconds = phase === "reveal" || phase === "worthy" ? getPhaseDurationSeconds(room!.status) : clipSeconds;
    const thisClip = clip.key === clipKey ? clip : null;
    const late = (phase === "question" || phase === "reveal" || phase === "worthy") && !needsResumeClick && !thisClip?.ran && phaseSeconds - phaseSecondsLeft >= 5;
    const problem = !thisClip?.problem && !late ? null
      : phase === "question" ? "YouTube is not sending this clip. You can still answer, or skip to the next one."
      : phase === "reveal" ? "YouTube is not sending this video." : "YouTube is not sending this video. Press CONTINUE to go on.";
    const asked = inLanguage(t.language, round?.prompt_text || "Which song is currently playing?", (round?.answer_options ?? []).slice(0, 4), round?.translations);
    return (
      <TvTemple
        phase={phase}
        startedAt={phaseStartedAt}
        endsAt={phaseEndsAt}
        secondsLeft={phaseSecondsLeft}
        totalSeconds={phaseSeconds}
        roundNumber={room?.current_round_number ?? 0}
        totalRounds={room?.total_rounds ?? 5}
        roomCode={room?.code ?? "----"}
        question={asked.prompt}
        options={asked.options}
        mode={preparedClip.playbackMode}
        players={players.map((p) => ({ id: p.id, nickname: p.nickname, answered: answersByPlayer.has(p.player_id) }))}
        reveal={reveal}
        playing={thisClip?.on ?? false}
        pictureOn={thisClip?.clear ?? false}
        problem={problem}
        onSkip={() => void handleSkip()}
      >
        {/* The keys carry round and song, so the player on standby becomes the next round's. */}
        <div key={phase === "worthy" ? `${clipKey}:${playRequestKey}` : `${room?.current_round_number}:${preparedClip.videoId}`}>
          <TimedYouTubePlayer
            ref={clipPlayerRef}
            videoId={preparedClip.videoId}
            startSeconds={preparedClip.startSeconds}
            endSeconds={preparedClip.endSeconds}
            playbackMode={preparedClip.playbackMode}
            autoPlayRequestKey={playRequestKey}
            leadTo={phase === "opening" || phase === "intro" ? nextQuestionAt : null}
            onDebugChange={handlePlayerState}
            onVideoEnded={phase === "worthy" ? handleSongEnded : undefined}
            onRefused={handleRefused}
            seamless={phase !== "worthy"}
            naked
          />
        </div>
        {standby && (
          <div key={`${(room?.current_round_number ?? 0) + 1}:${standby.videoId}`} data-standby aria-hidden>
            <TimedYouTubePlayer videoId={standby.videoId} startSeconds={standby.startSeconds} endSeconds={standby.endSeconds} playbackMode={standby.playbackMode} leadTo={nextQuestionAt} onRefused={handleRefused} seamless naked />
          </div>
        )}
      </TvTemple>
    );
  };

  const renderLeaderboard = () => (
    <>
      <div style={{ display: "flex", flexDirection: "column", height: "100%", width: "100%", position: "relative", zIndex: 2, padding: "24px 60px 20px" }}>
        <Laurel size={48}>
          <h1 style={{ fontFamily: "Cinzel,serif", fontSize: 52, fontWeight: 900, color: TX, letterSpacing: ".1em", margin: 0 }}>{t("STANDINGS")}</h1>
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
              <p style={{ color: `${TX}44`, fontSize: 11, letterSpacing: ".2em", marginBottom: 8 }}>{t("NEXT ROUND IN")}</p>
              <Ring value={phaseSecondsLeft} max={8} size={100} fontSize={40} />
            </Panel>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "center", marginTop: 14, gap: 12 }}>
          <Btn onClick={handleAdvance} size="sm">{t("NEXT PHASE")}</Btn>
        </div>
      </div>
    </>
  );

  const renderHall = () => (
    <TvHall
      ranking={leaderboard.map((p) => ({ id: p.playerId, nickname: p.nickname, score: p.score, averageMs: p.avgAnswerMs, again: players.some((q) => q.player_id === p.playerId && q.is_ready), gone: !players.some((q) => q.player_id === p.playerId) }))}
      startedAt={hallSince}
      onSkip={skippedCeremony === phaseStartedAt ? undefined : handleSkipCeremony}
      onPlayAgain={() => void handlePlayAgain()}
      onLobby={() => { setArriving("aerial"); void handleReturnToMenu(); }}
    />
  );

  const inLobby = room?.status === "lobby";
  const inTemple = room?.status === "playing" || room?.status === "clip_playing" || room?.status === "answering" || room?.status === "revealed" || room?.status === "worthy_playing";
  const view = room?.status === "revealed" ? "reveal" : room?.status === "worthy_playing" ? "worthy" : "question";

  const aerial = inLobby && arriving === "aerial", hurry = useHurry(aerial);
  const show = useMemo<Show>(() => {
    if (!room) return resuming ? { place: "realm", view: "gate" } : { place: "realm", view: "altar", charging: isCreatingRoom };
    if (inLobby) return { place: "sanctuary", aerial, hurry };
    if (opening && phaseStartedAt && phaseEndsAt) return { place: "opening", startsAt: phaseStartedAt, endsAt: phaseEndsAt };
    if (finished) return { place: "hall", since: hallSince ?? 0, players: ranked.length };
    return { place: "theatre", view, since: phaseStartedAt ?? 0 };
  }, [inLobby, aerial, hurry, opening, finished, view, phaseStartedAt, phaseEndsAt, hallSince, ranked.length, room, resuming, isCreatingRoom]);
  const worthyYes = players.filter((p) => p.worthy_vote === true).length;
  const stage: Scene = {
    cheers: room?.status === "clip_playing" ? answersByPlayer.size : 0,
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
        wait={resuming && !room && !offline}
      >
        {!room && (resuming ? (offline ? <ClosedGate problem="No connection to Olympus. Your room is waiting; the gate opens as soon as the connection is back." onRetry={() => void refresh()} /> : <TvGate />) : <TvSummoning creating={isCreatingRoom} message={isCreatingRoom ? "" : statusMsg} onCreateRoom={() => void handleCreateRoom()} />)}
        <TempleRehearsal />
        <HallRehearsal />
        {(inLobby || opening) && renderLobby()}
        {inTemple && renderTemple()}
        {finished && renderHall()}
        {room?.status === "leaderboard" && ( // an older kind of round; the database no longer makes it
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center" }}>{renderLeaderboard()}</div>
        )}
        {room && !needsResumeClick && (
          <HostDesk
            place={inTemple || opening ? "temple" : finished ? "hall" : "lobby"}
            players={players} requests={game?.requests ?? []} roomCode={room.code}
            offline={offline} message={statusMsg}
            asking={asking} onAsk={setAsking}
            onRemove={(id) => void handleRemovePlayer(id)} onReturn={(id, allow) => void handleReturnRequest(id, allow)} onNewRoom={() => void handleCreateRoom()} onMenu={goHome}
          />
        )}
        {room && inTemple && <TvResume waiting={needsResumeClick} phase={templePhase} roomCode={room.code} onResume={handleResumeClick} />}
      </TvWorld>

    </div>
  );
}
