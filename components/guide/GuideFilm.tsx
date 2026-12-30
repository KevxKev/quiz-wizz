"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

import { guideIn } from "@/lib/guide";
import { useT } from "@/lib/language";

import css from "./GuideFilm.module.css";

type Fullscreenable = HTMLVideoElement & { webkitEnterFullscreen?: () => void };
const ICONS = {
  play: "M7 4.5 19 12 7 19.5z", pause: "M8 5v14M16 5v14", again: "M5 12a7 7 0 1 1 2.2 5.1M5 18v-4.2h4.2",
  sound: "M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11", muted: "M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5",
  words: "M3.5 5.5h17v13h-17zM7 14.5h5M14.5 14.5H17M7 11h2.5M12 11h5", wide: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", narrow: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5",
  close: "M5 5l14 14M19 5 5 19",
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => <svg viewBox="0 0 24 24" aria-hidden><path d={ICONS[name]} /></svg>;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/** Controls go away after this many milliseconds without a movement. */
const REST = 2800;

/** The film about the game, in front of the main menu. It exists only while it is open, so nothing of it is loaded before. */
export default function GuideFilm({ onClose }: { onClose: () => void }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null), room = useRef<HTMLDivElement>(null), film = useRef<Fullscreenable>(null), rest = useRef(0);
  const [GUIDE] = useState(() => guideIn(t.language)); // the language of the game when the film was opened
  const [src] = useState(() => (window.matchMedia("(max-width: 820px), (max-height: 520px)").matches ? GUIDE.small : GUIDE.film));
  const [playing, setPlaying] = useState(false), [ended, setEnded] = useState(false), [failed, setFailed] = useState(false), [waiting, setWaiting] = useState(true);
  const [said, setSaid] = useState("");
  const [at, setAt] = useState(0), [length, setLength] = useState(0), [loaded, setLoaded] = useState(0);
  const [volume, setVolume] = useState(1), [muted, setMuted] = useState(false), [wide, setWide] = useState(false), [awake, setAwake] = useState(true);
  const [words, setWords] = useState<number>(() => GUIDE.subtitles.findIndex((s) => s.language === t.language)); // -1: none

  const wake = useCallback(() => {
    setAwake(true);
    window.clearTimeout(rest.current);
    rest.current = window.setTimeout(() => setAwake(false), REST);
  }, []);
  const start = useCallback(() => { void film.current?.play().catch((error: DOMException) => { if (error.name === "NotSupportedError") setFailed(true); }); }, []);

  useEffect(() => {
    const element = dialog.current, video = film.current;
    if (element && !element.open) element.showModal();
    start();
    rest.current = window.setTimeout(() => setAwake(false), REST);
    const onWide = () => setWide(document.fullscreenElement !== null);
    document.addEventListener("fullscreenchange", onWide);
    return () => {
      document.removeEventListener("fullscreenchange", onWide);
      window.clearTimeout(rest.current);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      video?.pause();
      element?.close();
    };
  }, [start]);
  // Nothing more is loaded once it is closed, also when the browser keeps the element for a while.
  useEffect(() => { const video = film.current; return () => { queueMicrotask(() => { if (video && !video.isConnected) { video.removeAttribute("src"); video.load(); } }); }; }, []);
  // The browser reads the subtitles; we write them, so that they never lie under the controls. Only an iPhone's
  // own full screen, where nothing of ours is seen, writes them itself.
  useEffect(() => {
    const video = film.current, track = video?.textTracks[words];
    if (!video) return;
    const all = Array.from(video.textTracks), say = () => setSaid(Array.from(track?.activeCues ?? []).map((cue) => (cue as VTTCue).text).join("\n"));
    const own = () => { for (const one of all) one.mode = one === track ? "hidden" : "disabled"; }, theirs = () => { if (track) track.mode = "showing"; };
    own();
    track?.addEventListener("cuechange", say);
    video.addEventListener("webkitbeginfullscreen", theirs);
    video.addEventListener("webkitendfullscreen", own);
    return () => { track?.removeEventListener("cuechange", say); video.removeEventListener("webkitbeginfullscreen", theirs); video.removeEventListener("webkitendfullscreen", own); setSaid(""); };
  }, [words]);

  const measure = ({ duration }: HTMLVideoElement) => setLength(Number.isFinite(duration) ? duration : 0);
  const toggle = () => { const video = film.current; if (!video) return; if (video.paused) start(); else video.pause(); };
  const jump = (to: number) => { const video = film.current; if (!video || !Number.isFinite(video.duration)) return; video.currentTime = Math.min(video.duration, Math.max(0, to)); setAt(video.currentTime); setEnded(false); };
  const loud = (to: number) => { const video = film.current; if (!video) return; video.volume = Math.min(1, Math.max(0, to)); video.muted = video.volume === 0; };
  const hush = () => { const video = film.current; if (!video) return; if (video.muted && video.volume === 0) video.volume = 0.6; video.muted = !video.muted; };
  const widen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else if (room.current?.requestFullscreen) void room.current.requestFullscreen().catch(() => {});
    else film.current?.webkitEnterFullscreen?.(); // iPhone: only the film itself can be wide
  };
  const nextWords = () => setWords((now) => (now + 1 >= GUIDE.subtitles.length ? -1 : now + 1));

  const onKey = (event: KeyboardEvent) => {
    wake();
    event.stopPropagation(); // the menu behind listens to the arrows, too
    const control = (event.target as HTMLElement).closest("button, input"), slider = control instanceof HTMLInputElement, video = film.current;
    if (!video || event.ctrlKey || event.metaKey || event.altKey) return;
    const act: Record<string, () => void> = {
      ...(control && !slider ? {} : { " ": toggle }), k: toggle, f: widen, m: hush, c: nextWords,
      ...(slider ? {} : { ArrowLeft: () => jump(video.currentTime - 5), ArrowRight: () => jump(video.currentTime + 5), ArrowUp: () => loud(video.volume + 0.1), ArrowDown: () => loud(video.volume - 0.1), Home: () => jump(0) }),
    };
    const chosen = act[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!chosen) return;
    event.preventDefault();
    chosen();
  };

  const shown = awake || !playing || ended;
  const wordsName = words < 0 ? t("Off") : GUIDE.subtitles[words].name;
  return createPortal(
    <dialog ref={dialog} className={css.window} aria-label={t("How to play Olympus Night")} onKeyDown={onKey} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div ref={room} className={css.room} data-shown={shown ? "" : undefined} onPointerMove={wake} onPointerDown={wake} onFocus={wake}>
        <video
          ref={film} src={src} poster={GUIDE.poster} playsInline preload="metadata" tabIndex={-1}
          onClick={() => { if (window.matchMedia("(pointer: coarse)").matches && playing && !awake) wake(); else toggle(); }}
          onPlay={() => { setPlaying(true); setEnded(false); setFailed(false); }} onPause={() => setPlaying(false)} onEnded={() => { setEnded(true); setPlaying(false); }}
          onPlaying={() => setWaiting(false)} onWaiting={() => setWaiting(true)} onCanPlay={() => setWaiting(false)} onError={() => { setFailed(true); setWaiting(false); }}
          onTimeUpdate={(e) => { setAt(e.currentTarget.currentTime); measure(e.currentTarget); }} onLoadedMetadata={(e) => measure(e.currentTarget)} onDurationChange={(e) => measure(e.currentTarget)}
          onProgress={(e) => { const { buffered } = e.currentTarget; setLoaded(buffered.length ? buffered.end(buffered.length - 1) : 0); }}
          onVolumeChange={(e) => { setVolume(e.currentTarget.volume); setMuted(e.currentTarget.muted); }}
        >
          {GUIDE.subtitles.map(({ language, name, file }) => <track key={language} kind="subtitles" srcLang={language} label={name} src={file} />)}
        </video>
        {said && !ended && !failed && <p className={css.said} lang={GUIDE.subtitles[words]?.language}><span>{said}</span></p>}
        {waiting && !failed && !ended && <i className={css.waiting} role="status" aria-label={t("One moment")} />}

        <button type="button" className={css.close} onClick={onClose}><Icon name="close" /><span>{t("BACK TO THE MENU")}</span></button>

        {(ended || failed) && (
          <div className={css.end}>
            <h2>{failed ? t("The film did not open") : t("The gods await")}</h2>
            <p>{failed ? t("Check your connection and try again.") : t("Gather your friends. Claim your glory.")}</p>
            <div>
              <button type="button" className={css.gold} onClick={failed ? () => { film.current?.load(); start(); } : onClose} autoFocus>{failed ? t("TRY AGAIN") : t("ENTER OLYMPUS")}</button>
              <button type="button" className={css.quiet} onClick={failed ? onClose : () => { jump(0); start(); }}>{failed ? t("BACK TO THE MENU") : t("WATCH AGAIN")}</button>
            </div>
          </div>
        )}

        <div className={css.bar} inert={failed}>
          <input className={css.seek} type="range" min={0} max={length || 1} step={0.1} value={Math.min(at, length || 1)} aria-label={t("Position in the film")} aria-valuetext={`${clock(at)} / ${clock(length)}`} style={{ "--at": `${length ? (at / length) * 100 : 0}%`, "--loaded": `${length ? (loaded / length) * 100 : 0}%` } as CSSProperties} onChange={(e) => jump(Number(e.target.value))} />
          <div className={css.row}>
            <button type="button" aria-label={ended ? t("WATCH AGAIN") : playing ? t("Pause") : t("Play")} onClick={toggle}><Icon name={ended ? "again" : playing ? "pause" : "play"} /></button>
            <span className={css.time}>{clock(at)} <em>/ {clock(length)}</em></span>
            <button type="button" aria-label={muted ? t("Sound on") : t("Sound off")} onClick={hush}><Icon name={muted ? "muted" : "sound"} /></button>
            <input className={css.volume} type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} aria-label={t("Volume")} style={{ "--at": `${(muted ? 0 : volume) * 100}%` } as CSSProperties} onChange={(e) => loud(Number(e.target.value))} />
            <button type="button" className={css.words} data-on={words >= 0 ? "" : undefined} aria-label={t("Subtitles: {name}", { name: wordsName })} onClick={nextWords}><Icon name="words" /><span>{wordsName}</span></button>
            <button type="button" aria-label={wide ? t("Leave full screen") : t("Full screen")} onClick={widen}><Icon name={wide ? "narrow" : "wide"} /></button>
          </div>
        </div>
      </div>
    </dialog>, document.body);
}
