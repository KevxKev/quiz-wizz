"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { setClipAudible } from "@/components/host/stage-sounds";
import { DEFAULT_PLAYER_DEBUG_STATE, TimedYouTubePlayer, type TimedYouTubePlayerHandle } from "@/components/host/TimedYouTubePlayer";
import { LyreMark } from "@/components/LyreMark";
import { formatTime } from "@/lib/song-entry";
import { useT } from "@/lib/language";
import type { PlaybackMode } from "@/types/game";

import css from "./Treasury.module.css";
import { Icon } from "./Icons";

/** YouTube's still of a video, or the lyre when there is none. */
export function Still({ videoId, large = false }: { videoId: string; large?: boolean }) {
  const [missing, setMissing] = useState("");
  return (
    <span className={css.still}>
      <LyreMark />
      {videoId && missing !== videoId && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={videoId} src={`https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/${large ? "hqdefault" : "mqdefault"}.jpg`} alt="" loading="lazy" decoding="async" draggable={false}
          // For an unknown video YouTube answers with a small grey picture.
          onLoad={(event) => { if (event.currentTarget.naturalWidth <= 120) setMissing(videoId); }}
          onError={() => setMissing(videoId)}
        />
      )}
    </span>
  );
}

export type ClipProps = {
  videoId: string; start: number; end: number; mode: PlaybackMode;
  /** Changes for every request to play; null: nothing was asked for, and YouTube stays unloaded. */
  request: number | null;
  onPlay: () => void;
  children?: ReactNode;
};

/** The clip as the players will get it: the same part, with the same sound and picture. */
export function Clip({ videoId, start, end, mode, request, onPlay, children }: ClipProps) {
  const t = useT();
  const player = useRef<TimedYouTubePlayerHandle>(null);
  const [state, setState] = useState(DEFAULT_PLAYER_DEBUG_STATE);
  const [heard, setHeard] = useState<number | null>(null);
  const playing = request !== null && state.playbackState === "playing";
  if (playing && heard !== request) setHeard(request);

  // Asked for before the player is there, the clip starts as soon as it is.
  const ready = state.isReady;
  useEffect(() => { if (request !== null && ready) player.current?.playClip(); }, [request, ready]);
  const audible = playing && mode !== "video-only";
  useEffect(() => {
    if (!audible) return;
    setClipAudible(true);
    return () => setClipAudible(false);
  }, [audible]);

  const problem = request !== null ? state.errorMessage : null;
  const loading = request !== null && !problem && !playing && heard !== request;
  const gone = playing ? Math.min(end - start, Math.max(0, state.currentTime - start)) : 0;
  return (
    <div className={css.clip} data-playing={playing ? "" : undefined}>
      <div className={css.screen}>
        {request !== null && (
          <TimedYouTubePlayer ref={player} naked videoId={videoId || null} startSeconds={start} endSeconds={end} playbackMode={mode} onDebugChange={setState} />
        )}
        {playing ? (
          mode === "audio-only" ? (
            <div className={css.listening}>
              <Still videoId={videoId} large />
              <div className={css.strings} aria-hidden>{[...Array(13)].map((_, i) => <i key={i} style={{ animationDelay: `${(i * 7) % 13 * -0.13}s` }} />)}</div>
              <p>{t("Audio only: players hear it, the picture stays hidden")}</p>
            </div>
          ) : mode === "video-only" && <p className={css.muted}>{t("Video only: no sound")}</p>
        ) : (
          <button type="button" className={css.cover} onClick={onPlay} disabled={!videoId} data-loading={loading ? "" : undefined}>
            <Still videoId={videoId} large />
            {problem ? <span className={css.trouble} role="alert">{t.any(problem)}</span> : videoId ? <span className={css.playMark}><Icon name="play" /></span> : null}
            <span className={css.coverText}>{problem ? t("TRY AGAIN") : loading ? t("LOADING…") : !videoId ? t("NO VIDEO YET") : heard !== null && request !== null ? t("PLAY AGAIN") : t("PLAY CLIP")}</span>
          </button>
        )}
      </div>
      <div className={css.track}>
        <span>{formatTime(start + gone)}</span>
        <i aria-hidden><b style={{ transform: `scaleX(${end > start ? gone / (end - start) : 0})` }} /></i>
        <span>{formatTime(end)}</span>
        {children}
      </div>
    </div>
  );
}
