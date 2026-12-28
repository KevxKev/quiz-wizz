"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

import { serverNow } from "@/lib/server-clock";
import { getPlaybackModeLabel } from "@/lib/youtube";
import type { PlaybackMode } from "@/types/game";

type ApiLoadState = "idle" | "loading" | "loaded" | "failed";
type PlaybackStateLabel =
  | "unstarted"
  | "ended"
  | "playing"
  | "paused"
  | "buffering"
  | "cued"
  | "unknown";

type YouTubePlayerStateCode = -1 | 0 | 1 | 2 | 3 | 5;

type YouTubePlayerInstance = {
  cueVideoById: (options: { videoId: string; startSeconds?: number; endSeconds?: number }) => void;
  loadVideoById: (options: { videoId: string; startSeconds?: number; endSeconds?: number }) => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  playVideo: () => void;
  stopVideo: () => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration?: () => number;
  unloadModule?: (name: string) => void;
  setOption?: (module: string, option: string, value: unknown) => void;
  destroy: () => void;
};

// The words of a song would help too much. YouTube shows captions to whoever has them switched on,
// whatever cc_load_policy says, and loads them anew with each video: so they go each time.
function dropCaptions(player: YouTubePlayerInstance) {
  try {
    player.setOption?.("captions", "track", {});
    player.unloadModule?.("captions");
  } catch {
    // no captions here
  }
}

type YouTubePlayerEvent = {
  data: number;
  target: YouTubePlayerInstance;
};

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement,
        config: {
          videoId?: string;
          width?: string;
          height?: string;
          playerVars?: Record<string, number | string | undefined>;
          events?: {
            onReady?: (event: YouTubePlayerEvent) => void;
            onError?: (event: YouTubePlayerEvent) => void;
            onStateChange?: (event: YouTubePlayerEvent) => void;
            onApiChange?: (event: YouTubePlayerEvent) => void;
          };
        },
      ) => YouTubePlayerInstance;
    };
    onYouTubeIframeAPIReady?: () => void;
    __olympusYouTubeApiPromise?: Promise<void>;
  }
}

export type PlayerDebugState = {
  apiStatus: ApiLoadState;
  playerCreated: boolean;
  isReady: boolean;
  readyFired: boolean;
  errorFired: boolean;
  errorCode: number | null;
  errorMessage: string | null;
  playbackState: PlaybackStateLabel;
  /** YouTube's own buttons have left the picture. It shows them for a few seconds after every
      start and every jump, whatever it is asked; a clip that just runs on stays clear. */
  clear: boolean;
  playbackStateCode: number | null;
  currentTime: number;
  attemptedSeekTo: boolean;
  attemptedPlayVideo: boolean;
  stopTimerStarted: boolean;
};

export const DEFAULT_PLAYER_DEBUG_STATE: PlayerDebugState = {
  apiStatus: "loading",
  playerCreated: false,
  isReady: false,
  readyFired: false,
  errorFired: false,
  errorCode: null,
  errorMessage: null,
  playbackState: "unstarted",
  clear: false,
  playbackStateCode: -1,
  currentTime: 0,
  attemptedSeekTo: false,
  attemptedPlayVideo: false,
  stopTimerStarted: false,
};

/** How long YouTube's buttons stay on the picture, with a little reserve (measured: 4 s). */
const BUTTONS_MS = 4200;
/** A clip with a `leadTo` starts this much earlier, silent and unseen. */
const LEAD_SECONDS = 4.8;
/** What YouTube needs to begin. */
const LOAD_SECONDS = 0.8;

export type TimedYouTubePlayerHandle = {
  /** Seconds until the video itself is over; null if that is not known. */
  remaining: () => number | null;
  playClip: () => void;
  stopPlayback: () => void;
  /** Lowers the sound to silence, for the end of the last song. */
  fadeOut: (milliseconds: number) => Promise<void>;
};

type TimedYouTubePlayerProps = {
  videoId: string | null;
  startSeconds: number;
  endSeconds: number;
  playbackMode: PlaybackMode;
  validationMessage?: string | null;
  autoPlayRequestKey?: string | null;
  spoilerGuard?: boolean;
  highlighted?: boolean;
  naked?: boolean;
  /** The same video goes on when another part of it is asked for, without loading again. Its
      end is then kept by our own timer instead of by YouTube. */
  seamless?: boolean;
  /** When the clip is to be heard and seen, on the database clock. It starts a few seconds
      before that, silent, so that it is already running when `autoPlayRequestKey` comes. */
  leadTo?: number | null;
  showDiagnostics?: boolean;
  onStatusChange?: (message: string) => void;
  onDebugChange?: (debugState: PlayerDebugState) => void;
  onVideoEnded?: () => void;
  /** YouTube will not play this video here: removed, private or blocked by its owner. */
  onRefused?: (videoId: string) => void;
};

function mapPlaybackState(code: number | null): PlaybackStateLabel {
  switch (code) {
    case -1:
      return "unstarted";
    case 0:
      return "ended";
    case 1:
      return "playing";
    case 2:
      return "paused";
    case 3:
      return "buffering";
    case 5:
      return "cued";
    default:
      return "unknown";
  }
}

function getYouTubeErrorMessage(errorCode: number | null): string {
  switch (errorCode) {
    case 2:
      return "YouTube rejected the video request. Double-check the video ID or URL format.";
    case 5:
      return "The browser could not play this YouTube video in the HTML5 player.";
    case 100:
      return "The video was not found or is private/unavailable.";
    case 101:
    case 150:
      return "This video cannot be embedded by the owner. Try a different public YouTube video.";
    default:
      return "The YouTube player failed to initialize or load the selected video.";
  }
}

function loadYouTubeIframeApi(logEvent: (message: string, details?: unknown) => void): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("The YouTube IFrame API can only load in the browser."));
  }

  if (window.YT?.Player) {
    logEvent("API script already available.");
    return Promise.resolve();
  }

  if (window.__olympusYouTubeApiPromise) {
    return window.__olympusYouTubeApiPromise;
  }

  window.__olympusYouTubeApiPromise = new Promise<void>((resolve, reject) => {
    logEvent("Loading YouTube IFrame API script...");

    const existingScript = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]',
    ) as HTMLScriptElement | null;
    const previousReadyHandler = window.onYouTubeIframeAPIReady;

    window.onYouTubeIframeAPIReady = () => {
      logEvent("API script load success.");
      previousReadyHandler?.();
      resolve();
    };

    if (existingScript) {
      existingScript.addEventListener(
        "error",
        () => {
          reject(new Error("The YouTube IFrame API script failed to load."));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => {
      reject(new Error("The YouTube IFrame API script failed to load."));
    };

    document.head.appendChild(script);
  });

  return window.__olympusYouTubeApiPromise;
}

export const TimedYouTubePlayer = forwardRef<TimedYouTubePlayerHandle, TimedYouTubePlayerProps>(
  function TimedYouTubePlayer(
    {
      videoId,
      startSeconds,
      endSeconds,
      playbackMode,
      validationMessage,
      autoPlayRequestKey,
      spoilerGuard = false,
      highlighted = false,
      naked = false,
      seamless = false,
      leadTo = null,
      showDiagnostics = false,
      onStatusChange,
      onDebugChange,
      onVideoEnded,
      onRefused,
    },
    ref,
  ) {
    const playerMountRef = useRef<HTMLDivElement | null>(null);
    const playerRef = useRef<YouTubePlayerInstance | null>(null);
    const playerReadyRef = useRef(false);
    const stopMonitorRef = useRef<number | null>(null);
    const timePollerRef = useRef<number | null>(null);
    const playbackSequenceTimeoutRef = useRef<number | null>(null);
    /** This player has already had its second chance. */
    const retriedRef = useRef(false);
    const pendingAutoPlayRef = useRef(false);
    const onRefusedRef = useRef(onRefused);
    useEffect(() => { onRefusedRef.current = onRefused; }, [onRefused]);
    // Tracks the startSeconds for the active clip so onStateChange can verify the seek.
    const activeStartSecondsRef = useRef<number>(0);
    // Set to true while a loadVideoById sequence is in flight — blocks cueVideoById from interfering.
    const loadingVideoRef = useRef(false);
    // The video that is running right now, if any.
    const runningVideoRef = useRef<string | null>(null);
    /** Running ahead, silent: where that began in the song. Null once the clip is asked for. */
    const leadRef = useRef<number | null>(null);
    const stateRef = useRef<PlaybackStateLabel>("unstarted");
    const clearRef = useRef({ is: false, timer: 0 });
    const [debugState, setDebugState] = useState<PlayerDebugState>(DEFAULT_PLAYER_DEBUG_STATE);

    // Development only: it names the video, which would give the answer away.
    const logEvent = useCallback((message: string, details?: unknown) => {
      if (process.env.NODE_ENV === "production") return;
      if (details !== undefined) {
        console.info(`[Olympus Night][YouTube] ${message}`, details);
        return;
      }
      console.info(`[Olympus Night][YouTube] ${message}`);
    }, []);

    const pushStatus = useCallback(
      (message: string) => {
        onStatusChange?.(message);
      },
      [onStatusChange],
    );

    const updateDebugState = useCallback(
      (updater: (current: PlayerDebugState) => PlayerDebugState) => {
        setDebugState((current) => updater(current));
      },
      [],
    );

    const clearStopMonitor = useCallback(() => {
      if (stopMonitorRef.current !== null) {
        window.clearInterval(stopMonitorRef.current);
        stopMonitorRef.current = null;
        updateDebugState((current) => ({ ...current, stopTimerStarted: false }));
      }
    }, [updateDebugState]);

    const clearTimePoller = useCallback(() => {
      if (timePollerRef.current !== null) {
        window.clearInterval(timePollerRef.current);
        timePollerRef.current = null;
      }
    }, []);

    const clearPlaybackSequenceTimer = useCallback(() => {
      if (playbackSequenceTimeoutRef.current !== null) {
        window.clearTimeout(playbackSequenceTimeoutRef.current);
        playbackSequenceTimeoutRef.current = null;
      }
    }, []);

    /** A start or a jump: YouTube's buttons are back on the picture. */
    const unclear = useCallback(() => {
      window.clearTimeout(clearRef.current.timer);
      clearRef.current.is = false;
      updateDebugState((current) => (current.clear ? { ...current, clear: false } : current));
    }, [updateDebugState]);
    const clearSoon = useCallback(() => {
      if (clearRef.current.is) return;
      window.clearTimeout(clearRef.current.timer);
      clearRef.current.timer = window.setTimeout(() => {
        clearRef.current.is = true;
        updateDebugState((current) => ({ ...current, clear: true }));
      }, BUTTONS_MS);
    }, [updateDebugState]);

    const getSafeCurrentTime = useCallback(() => {
      const rawTime = playerRef.current?.getCurrentTime?.();
      return typeof rawTime === "number" && Number.isFinite(rawTime) ? Number(rawTime.toFixed(2)) : 0;
    }, []);

    const applyPlaybackMode = useCallback(() => {
      const player = playerRef.current as (YouTubePlayerInstance & { setVolume?: (vol: number) => void }) | null;

      // Guard: player must be fully ready and its mute/unMute methods must be callable.
      // The player object can exist (non-null) in a partially-torn-down state
      // (e.g. mid-destroy, or onReady hasn't fired yet) where API methods are absent.
      if (!player || !playerReadyRef.current) {
        return;
      }
      if (typeof player.mute !== "function" || typeof player.unMute !== "function") {
        return;
      }

      if (playbackMode === "video-only" || leadRef.current !== null) {
        player.mute();
        logEvent("Applied video-only mode: video visible, audio muted.");
        return;
      }

      player.unMute();
      player.setVolume?.(100);

      if (playbackMode === "audio-only") {
        logEvent("Applied audio-only guessing mode with fully hidden video.");
        return;
      }

      logEvent("Applied audio + video mode.");
    }, [logEvent, playbackMode]);

    const startStopMonitor = useCallback(
      (clipEndSeconds: number) => {
        const player = playerRef.current;

        if (!player) {
          return;
        }

        clearStopMonitor();
        // The reveal follows within a moment; stopping just before it would mean loading again.
        const stopAt = seamless ? clipEndSeconds + 1.5 : clipEndSeconds;

        stopMonitorRef.current = window.setInterval(() => {
          const currentTime = getSafeCurrentTime();

          updateDebugState((current) => ({ ...current, currentTime }));

          if (currentTime >= stopAt) {
            runningVideoRef.current = null;
            logEvent("Stop triggered at playback time.", { currentTime, endSeconds: clipEndSeconds });
            player.stopVideo();
            clearStopMonitor();
            pushStatus("Playback stopped automatically at the selected end time.");
          }
        }, 250);

        logEvent("Stop timer started.", { endSeconds: clipEndSeconds });
        updateDebugState((current) => ({ ...current, stopTimerStarted: true }));
      },
      [clearStopMonitor, getSafeCurrentTime, logEvent, pushStatus, seamless, updateDebugState],
    );

    const runPlaybackSequence = useCallback(
      (reason: string) => {
        logEvent("Round playback requested.", {
          reason,
          videoId,
          startSeconds,
          endSeconds,
          playbackMode,
        });

        if (!videoId) {
          const message = "Cannot play because the parsed video ID is invalid.";
          pushStatus(message);
          updateDebugState((current) => ({
            ...current,
            errorFired: true,
            errorMessage: message,
          }));
          return;
        }

        if (validationMessage) {
          pushStatus(validationMessage);
          updateDebugState((current) => ({
            ...current,
            errorFired: true,
            errorMessage: validationMessage,
          }));
          return;
        }

        const player = playerRef.current;

        if (!player || !playerReadyRef.current) {
          pendingAutoPlayRef.current = true;
          logEvent("Playback queued until player ready.", { reason });
          pushStatus("Waiting for the YouTube player to finish loading...");
          return;
        }

        pendingAutoPlayRef.current = false;

        if (leadRef.current !== null) {
          // It runs already, or is about to: from now on it is heard.
          const from = Math.max(leadRef.current, player.getCurrentTime?.() ?? 0);
          leadRef.current = null;
          applyPlaybackMode();
          if (stateRef.current === "paused") player.playVideo();
          startStopMonitor(from + endSeconds - startSeconds);
          return;
        }

        if (seamless && runningVideoRef.current === videoId) {
          // The song simply goes on from where it is, for as long as this part of the round asks.
          const at = player.getCurrentTime?.() ?? startSeconds;
          logEvent("Clip goes on without loading.", { at, seconds: endSeconds - startSeconds });
          activeStartSecondsRef.current = 0;
          clearPlaybackSequenceTimer();
          applyPlaybackMode();
          if (stateRef.current !== "playing") player.playVideo();
          startStopMonitor(at + endSeconds - startSeconds);
          return;
        }

        loadingVideoRef.current = true;
        activeStartSecondsRef.current = startSeconds;
        clearStopMonitor();
        clearPlaybackSequenceTimer();
        applyPlaybackMode();

        updateDebugState((current) => ({
          ...current,
          attemptedSeekTo: false,
          attemptedPlayVideo: false,
          errorFired: false,
          errorCode: null,
          errorMessage: null,
        }));

        unclear();
        player.stopVideo();
        // loadVideoById with startSeconds tells YouTube where to begin, but the API
        // silently ignores this hint when the video is cached. We correct the position
        // in onStateChange (state=playing) instead of relying on a blind setTimeout.
        player.loadVideoById({
          videoId,
          startSeconds,
          ...(seamless ? {} : { endSeconds }),
        });

        // Belt-and-suspenders: also seekTo after a short buffer, in case the video
        // starts playing before onStateChange fires (e.g. autoplay from cache).
        playbackSequenceTimeoutRef.current = window.setTimeout(() => {
          const activePlayer = playerRef.current;
          if (!activePlayer) return;

          const currentTime = activePlayer.getCurrentTime?.() ?? 0;
          if (currentTime < startSeconds - 0.5) {
            activePlayer.seekTo(startSeconds, true);
          }
          activePlayer.playVideo();

          updateDebugState((current) => ({
            ...current,
            attemptedSeekTo: true,
            attemptedPlayVideo: true,
          }));

          pushStatus(`Playing clip from ${startSeconds}s to ${endSeconds}s.`);
          startStopMonitor(endSeconds);
        }, 250);
      },
      [
        applyPlaybackMode,
        clearPlaybackSequenceTimer,
        clearStopMonitor,
        endSeconds,
        logEvent,
        playbackMode,
        pushStatus,
        seamless,
        startSeconds,
        startStopMonitor,
        unclear,
        updateDebugState,
        validationMessage,
        videoId,
      ],
    );

    /** Starts the clip early and silent, so that it reaches its first second just in time. */
    const runAhead = useCallback((at: number) => {
      const player = playerRef.current;
      if (!player || !playerReadyRef.current || !videoId) return;
      const seconds = Math.max(0, Math.min(LEAD_SECONDS, startSeconds, (at - serverNow()) / 1000 - LOAD_SECONDS));
      const from = startSeconds - seconds;
      logEvent("Clip runs ahead, silent.", { from, startSeconds });
      leadRef.current = from;
      activeStartSecondsRef.current = from;
      loadingVideoRef.current = true;
      unclear();
      applyPlaybackMode();
      player.loadVideoById({ videoId, startSeconds: from });
    }, [applyPlaybackMode, logEvent, startSeconds, unclear, videoId]);

    const playClip = useCallback(() => {
      runPlaybackSequence("manual-replay");
    }, [runPlaybackSequence]);

    const stopPlayback = useCallback(() => {
      logEvent("stopVideo requested.");
      clearStopMonitor();
      clearPlaybackSequenceTimer();

      const player = playerRef.current;

      if (!player) {
        pushStatus("No player instance exists yet.");
        return;
      }

      player.stopVideo();
      pushStatus("Playback stopped.");
    }, [clearPlaybackSequenceTimer, clearStopMonitor, logEvent, pushStatus]);

    const fadeOut = useCallback(async (milliseconds: number) => {
      const player = playerRef.current as (YouTubePlayerInstance & { setVolume?: (vol: number) => void }) | null;
      if (!player || !playerReadyRef.current || runningVideoRef.current === null || typeof player.setVolume !== "function") return;
      const begin = performance.now();
      await new Promise<void>((resolve) => {
        const timer = window.setInterval(() => {
          const left = 1 - (performance.now() - begin) / milliseconds;
          // The player may be gone by now: a new part of the game has begun.
          if (playerRef.current === player) player.setVolume?.(Math.max(0, Math.round(100 * left)));
          if (left > 0 && playerRef.current === player) return;
          window.clearInterval(timer);
          resolve();
        }, 40);
      });
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        playClip,
        stopPlayback,
        fadeOut,
        remaining: () => {
          const length = playerRef.current?.getDuration?.() ?? 0;
          return length > 0 && runningVideoRef.current !== null ? length - getSafeCurrentTime() : null;
        },
      }),
      [getSafeCurrentTime, playClip, stopPlayback, fadeOut],
    );

    useEffect(() => {
      onDebugChange?.(debugState);
    }, [debugState, onDebugChange]);

    useEffect(() => {
      applyPlaybackMode();
    }, [applyPlaybackMode]);

    useEffect(() => {
      let cancelled = false;

      loadYouTubeIframeApi(logEvent)
        .then(() => {
          if (!cancelled) {
            updateDebugState((current) => ({ ...current, apiStatus: "loaded" }));
          }
        })
        .catch((error: unknown) => {
          if (cancelled) {
            return;
          }

          const message =
            error instanceof Error ? error.message : "The YouTube IFrame API failed to load.";

          if (process.env.NODE_ENV !== "production") console.error("[Olympus Night][YouTube] API script load failure", error);
          updateDebugState((current) => ({
            ...current,
            apiStatus: "failed",
            errorFired: true,
            errorMessage: message,
          }));
          pushStatus(message);
        });

      return () => {
        cancelled = true;
      };
    }, [logEvent, pushStatus, updateDebugState]);

    // YouTube names its frame after the video, and browsers show that name beside the pointer:
    // the answer. The frame gets a neutral name instead, again after every change.
    const screenRef = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
      const rename = () => screenRef.current?.querySelectorAll("iframe").forEach((frame) => { if (frame.title !== "Music clip") frame.title = "Music clip"; });
      const watcher = new MutationObserver(rename);
      watcher.observe(screenRef.current!, { subtree: true, childList: true, attributes: true, attributeFilter: ["title"] });
      return () => watcher.disconnect();
    }, []);

    useEffect(() => {
      const clearing = clearRef.current;
      logEvent("Player mounted.", { videoId });

      return () => {
        logEvent("Player unmounted.", { videoId });
        playerReadyRef.current = false;
        runningVideoRef.current = null;
        pendingAutoPlayRef.current = false;
        clearStopMonitor();
        clearTimePoller();
        clearPlaybackSequenceTimer();
        window.clearTimeout(clearing.timer);
        leadRef.current = null;

        if (playerRef.current) {
          playerRef.current.destroy();
          playerRef.current = null;
        }
      };
    }, [clearPlaybackSequenceTimer, clearStopMonitor, clearTimePoller, logEvent, videoId]);

    useEffect(() => {
      if (!videoId || debugState.apiStatus !== "loaded" || !playerMountRef.current || playerRef.current) {
        return;
      }

      playerMountRef.current.innerHTML = "";
      logEvent("Creating YouTube player instance.", { videoId });

      const player = new window.YT!.Player(playerMountRef.current, {
        width: "100%",
        height: "100%",
        videoId,
        playerVars: {
          controls: 0,
          disablekb: 1,
          enablejsapi: 1,
          fs: 0,
          iv_load_policy: 3,
          cc_load_policy: 0,
          modestbranding: 1,
          origin: window.location.origin,
          playsinline: 1,
          rel: 0,
          start: Math.floor(startSeconds),
          ...(seamless ? {} : { end: Math.floor(endSeconds) }),
        },
        events: {
          onReady: (event) => {
            logEvent("Player ready.", { videoId });
            playerRef.current = event.target;
            playerReadyRef.current = true;
            applyPlaybackMode();
            updateDebugState((current) => ({
              ...current,
              playerCreated: true,
              isReady: true,
              readyFired: true,
              errorFired: false,
              errorCode: null,
              errorMessage: null,
            }));
            pushStatus("YouTube player ready.");

            if (pendingAutoPlayRef.current) {
              logEvent("Player ready -> starting queued round playback.");
              window.setTimeout(() => {
                runPlaybackSequence("player-ready");
              }, 50);
            }
          },
          onError: (event) => {
            const errorCode = typeof event.data === "number" ? event.data : null;
            const errorMessage = getYouTubeErrorMessage(errorCode);

            // A warning, not an error: the game goes on and shows its own message on the TV.
            if (process.env.NODE_ENV !== "production") console.warn(`[Olympus Night][YouTube] Player error ${errorCode} for ${videoId}`);
            clearStopMonitor();
            // 5: the browser stumbled over this video. That can pass, so it is asked for once more.
            if (errorCode === 5 && !retriedRef.current) {
              retriedRef.current = true;
              runningVideoRef.current = null;
              clearPlaybackSequenceTimer();
              playbackSequenceTimeoutRef.current = window.setTimeout(() => {
                if (leadRef.current !== null) runAhead(serverNow() + 1000 * (LOAD_SECONDS + startSeconds - leadRef.current)); else runPlaybackSequence("retry");
              }, 600);
              return;
            }
            updateDebugState((current) => ({
              ...current,
              errorFired: true,
              errorCode,
              errorMessage,
              playbackState: "unknown",
              playbackStateCode: errorCode,
            }));
            pushStatus(errorMessage);
            onRefusedRef.current?.(videoId);
          },
          onApiChange: (event) => dropCaptions(event.target),
          onStateChange: (event) => {
            const nextState = mapPlaybackState(event.data as YouTubePlayerStateCode);
            stateRef.current = nextState;

            logEvent("State change.", { code: event.data, label: nextState });
            updateDebugState((current) => ({
              ...current,
              playbackState: nextState,
              playbackStateCode: event.data,
            }));

            if (nextState === "cued") {
              logEvent("Video loaded and cued.", { videoId, startSeconds, endSeconds });
            }

            // Fix Bug 1 & 2: the moment YouTube actually starts playing, verify the
            // position. loadVideoById's startSeconds hint is ignored when the video
            // is cached; seekTo in a blind setTimeout can also lose to early autoplay.
            // Correcting here (state=1=playing) is the only reliable moment.
            if (nextState === "playing") {
              const target = activeStartSecondsRef.current;
              const currentTime = event.target.getCurrentTime?.() ?? 0;
              if (target > 0.5 && currentTime < target - 0.5) {
                logEvent("Seek correction on play: video started too early.", { currentTime, target });
                event.target.seekTo(target, true);
              }
              dropCaptions(event.target);
              clearSoon();
              loadingVideoRef.current = false;
              runningVideoRef.current = videoId;
            }

            if (nextState === "ended") {
              runningVideoRef.current = null;
              clearStopMonitor();
              pushStatus("Clip finished.");
              onVideoEnded?.();
            }
          },
        },
      });

      playerRef.current = player;
      window.setTimeout(() => {
        updateDebugState((current) => ({ ...current, playerCreated: true }));
      }, 0);
    }, [
      applyPlaybackMode,
      clearPlaybackSequenceTimer,
      clearSoon,
      clearStopMonitor,
      debugState.apiStatus,
      endSeconds,
      logEvent,
      pushStatus,
      runAhead,
      runPlaybackSequence,
      seamless,
      startSeconds,
      updateDebugState,
      videoId,
    ]);

    // Once it runs ahead it is left alone, even if it is needed a little sooner: every
    // correction would bring YouTube's buttons back.
    const ready = debugState.isReady;
    useEffect(() => {
      if (!ready || autoPlayRequestKey) return;
      if (leadTo === null) {
        if (leadRef.current === null) return;
        leadRef.current = null;
        runningVideoRef.current = null;
        loadingVideoRef.current = false;
        playerRef.current?.stopVideo();
        return;
      }
      if (leadRef.current !== null) return;
      const lead = Math.min(LEAD_SECONDS, startSeconds) + LOAD_SECONDS;
      const timer = window.setTimeout(() => runAhead(leadTo), Math.max(0, leadTo - serverNow() - lead * 1000));
      return () => window.clearTimeout(timer);
    }, [autoPlayRequestKey, leadTo, ready, runAhead, startSeconds]);

    useEffect(() => {
      // Bug 3 fix: skip cueVideoById while a loadVideoById sequence is in flight.
      // Calling cueVideoById mid-load resets the player's internal startSeconds and
      // causes it to snap to a different (often wrong) position.
      if (!playerRef.current || !playerReadyRef.current || !videoId || validationMessage || loadingVideoRef.current || leadRef.current !== null || (seamless && autoPlayRequestKey)) {
        return;
      }

      logEvent("cueVideoById called.", { videoId, startSeconds, endSeconds });
      playerRef.current.cueVideoById({
        videoId,
        startSeconds,
        endSeconds,
      });
      applyPlaybackMode();
    }, [applyPlaybackMode, autoPlayRequestKey, endSeconds, logEvent, seamless, startSeconds, validationMessage, videoId]);

    useEffect(() => {
      if (!autoPlayRequestKey) {
        return;
      }

      logEvent("Round changed.", {
        autoPlayRequestKey,
        videoId,
        startSeconds,
        endSeconds,
        playbackMode,
      });
      pendingAutoPlayRef.current = true;

      const timer = window.setTimeout(() => {
        runPlaybackSequence("round-change");
      }, 0);

      return () => {
        window.clearTimeout(timer);
      };
    }, [autoPlayRequestKey, endSeconds, logEvent, playbackMode, runPlaybackSequence, startSeconds, videoId]);

    useEffect(() => {
      if (!debugState.isReady) {
        clearTimePoller();
        return;
      }

      timePollerRef.current = window.setInterval(() => {
        const player = playerRef.current;

        if (!player) {
          return;
        }

        const currentTime = getSafeCurrentTime();
        updateDebugState((current) =>
          current.currentTime === currentTime ? current : { ...current, currentTime },
        );
      }, 250);

      return () => {
        clearTimePoller();
      };
    }, [clearTimePoller, debugState.isReady, getSafeCurrentTime, updateDebugState]);

    const fallbackMessage = useMemo(() => {
      if (validationMessage) {
        return validationMessage;
      }

      if (!videoId) {
        return "Enter a valid YouTube URL to initialize the player.";
      }

      if (debugState.apiStatus === "failed") {
        return debugState.errorMessage ?? "The YouTube IFrame API failed to load.";
      }

      if (debugState.errorMessage) {
        return debugState.errorMessage;
      }

      if (!debugState.playerCreated) {
        return "Creating YouTube player instance...";
      }

      if (!debugState.readyFired) {
        return "Player instance created. Waiting for onReady...";
      }

      return null;
    }, [debugState, validationMessage, videoId]);

    return (
      <div
        className={naked ? "h-full w-full" : "rounded-3xl p-4 shadow-2xl"}
        style={
          naked
            ? undefined
            : highlighted
            ? { background: "rgba(5,3,18,0.85)", border: "2px solid rgba(201,162,39,0.55)", boxShadow: "0 0 60px rgba(201,162,39,0.25), 0 0 120px rgba(201,162,39,0.10)" }
            : { background: "rgba(5,3,18,0.80)", border: "1px solid rgba(255,255,255,0.08)" }
        }
      >
        {!naked ? (
          <div className="mb-3 flex justify-end">
            <span className="rounded-full px-3 py-1 text-sm font-medium" style={{ background: "rgba(5,3,18,0.80)", border: "1px solid rgba(201,162,39,0.30)", color: "#E8C55A" }}>{getPlaybackModeLabel(playbackMode)}</span>
          </div>
        ) : null}

        <div ref={screenRef} className={naked ? "relative h-full w-full overflow-hidden" : "relative aspect-video overflow-hidden rounded-2xl bg-black"}>
          <div ref={playerMountRef} className="h-full w-full" />

          {fallbackMessage && !naked ? ( // where it stands alone, the page around it explains
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/90 px-6 text-center text-sm text-slate-100 backdrop-blur-sm">
              {fallbackMessage}
            </div>
          ) : null}

          {playbackMode === "audio-only" && debugState.readyFired ? (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center text-slate-100" style={{ background: "#07051a" }}>
              <div className="rounded-full px-4 py-1 text-xs font-semibold uppercase tracking-[0.25em]" style={{ border: "1px solid rgba(201,162,39,0.30)", background: "rgba(201,162,39,0.10)", color: "#E8C55A" }}>
                Audio only mode
              </div>
              <p className="mt-4 max-w-md px-6 text-lg font-medium">
                Video is fully hidden during the guessing phase.
              </p>
            </div>
          ) : null}

          {spoilerGuard && playbackMode !== "audio-only" && debugState.readyFired ? (
            <>
              <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-slate-950" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-slate-950" />
              <div className="pointer-events-none absolute inset-y-0 left-0 w-4 bg-slate-950" />
              <div className="pointer-events-none absolute inset-y-0 right-0 w-4 bg-slate-950" />
            </>
          ) : null}
        </div>

        {showDiagnostics ? (
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
              <div className="font-semibold text-slate-100">API</div>
              <div>{debugState.apiStatus}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
              <div className="font-semibold text-slate-100">Ready</div>
              <div>{debugState.readyFired ? "Yes" : "No"}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
              <div className="font-semibold text-slate-100">State</div>
              <div>{debugState.playbackState}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
              <div className="font-semibold text-slate-100">Time</div>
              <div>{Number.isFinite(debugState.currentTime) ? debugState.currentTime.toFixed(2) : "0.00"}s</div>
            </div>
          </div>
        ) : null}
      </div>
    );
  },
);
