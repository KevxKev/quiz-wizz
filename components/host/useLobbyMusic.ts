"use client";

import { useCallback, useEffect, useRef } from "react";

import { serverNow } from "@/lib/server-clock";
import { gainOf, onLoudness } from "@/lib/sound";
import type { RoomStatus } from "@/types/game";

const FULL = 0.35;
const STEP_MS = 40;
/** During the opening the music fades over three seconds and is silent for the last one. */
const FADE_MS = 3000;
const SILENCE_MS = 1000;
/** After the victory ceremony it comes back slowly. */
const RETURN_MS = 3500;

/** Dionysos After Dark. There is one player for all screens, so the song goes on from the main
    menu to the lobby; when no screen wants it any more, it fades. */
let shared: HTMLAudioElement | null = null;
let listeners = 0;
let leaving: number | undefined;

/** How loud the music is meant to be at this moment, 0 to FULL. What is heard also follows the
    host's own volume; muted, the song goes on silently and keeps its place. */
let level = 0;
function setLevel(audio: HTMLAudioElement, to: number) {
  level = to;
  audio.volume = Math.min(1, to * gainOf("music"));
}

/** It waits, silently, for the opening flight to begin with its first bar. */
let primed = false;

function make(anywhere: boolean) {
  const audio = shared = new Audio("/dionysos-after-dark.mp3");
  audio.loop = true;
  setLevel(audio, 0);
  onLoudness(() => setLevel(audio, level));
  if (anywhere) audio.addEventListener("loadedmetadata", () => {
    if (Number.isFinite(audio.duration)) audio.currentTime = Math.random() * audio.duration;
  }, { once: true });
  return audio;
}
/** Something else is to be heard, the film about the game: the song fades, waits at its place and comes back
    as loud as it was. A song that was not playing does not begin afterwards. */
let held = 0;
export function holdMusic() {
  const audio = shared, played = Boolean(audio && !audio.paused);
  held += 1;
  let over = false;
  return () => {
    if (over) return;
    over = true;
    held -= 1;
    if (held === 0 && played && listeners > 0) void audio?.play().catch(() => {});
  };
}
/** Has the song at hand before it is wanted. */
export function fetchMusic() {
  if (!shared) make(false).preload = "auto";
}
/** Call it in the click that opens Olympus: browsers allow sound only from there. */
export function primeMusic() {
  if (listeners > 0) return;
  primed = true;
  void (shared ?? make(false)).play().catch(() => {});
}
function borrow() {
  window.clearInterval(leaving);
  listeners += 1;
  const audio = shared ?? make(true);
  if (primed) { primed = false; audio.currentTime = 0; }
  return audio;
}
function giveBack(audio: HTMLAudioElement) {
  listeners -= 1;
  if (listeners > 0) return;
  let patience = 400 / STEP_MS; // the next screen may want it
  window.clearInterval(leaving);
  leaving = window.setInterval(() => {
    if (patience > 0) { patience -= 1; return; }
    setLevel(audio, Math.max(0, level - FULL * (STEP_MS / 900)));
    if (level > 0) return;
    audio.pause();
    window.clearInterval(leaving);
  }, STEP_MS);
}

/** Background music of the menu, the lobby, the opening and the results. It is stopped, not
    just quiet, before a quiz clip starts. `returnsAt`: when it may be heard again during the
    results. `silent`: never on this screen. Returns a function that fades it out at once. */
export function useLobbyMusic(status: RoomStatus | undefined, openingEndsAt: number | null, returnsAt: number | null, silent = false) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const wantedRef = useRef(true);
  const hushRef = useRef(false);

  useEffect(() => {
    if (silent) return;
    const audio = audioRef.current = borrow();
    // Browsers allow sound only after a click; every click retries while music is wanted.
    const tryPlay = () => { if (wantedRef.current && audio.paused && held === 0) void audio.play().catch(() => {}); };
    const events = ["click", "keydown", "touchstart"] as const;
    for (const event of events) window.addEventListener(event, tryPlay);
    return () => {
      for (const event of events) window.removeEventListener(event, tryPlay);
      audioRef.current = null;
      giveBack(audio);
    };
  }, [silent]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const resting = !status || status === "lobby" || status === "finished";
    hushRef.current = false;
    const quiet = () => status === "finished" && returnsAt !== null && serverNow() < returnsAt;
    const returning = quiet();
    wantedRef.current = (resting || openingEndsAt !== null) && !returning;
    if (!wantedRef.current) {
      setLevel(audio, 0);
      audio.pause();
      if (!returning) return;
    } else if (audio.paused) void audio.play().catch(() => {});
    const timer = window.setInterval(() => {
      if (quiet()) return;
      if (held > 0) { // see holdMusic
        if (level > 0) setLevel(audio, Math.max(0, level - FULL * (STEP_MS / 500)));
        else if (!audio.paused) audio.pause();
        return;
      }
      if (returning && !wantedRef.current && !hushRef.current) {
        wantedRef.current = true;
        void audio.play().catch(() => {});
      }
      const left = openingEndsAt === null ? Infinity : openingEndsAt - serverNow() - SILENCE_MS;
      const target = hushRef.current ? 0 : FULL * Math.min(1, Math.max(0, left / FADE_MS));
      const step = FULL * (STEP_MS / (hushRef.current ? 300 : returning ? RETURN_MS : 700));
      setLevel(audio, target < level ? Math.max(target, level - step) : Math.min(target, level + step));
      if (target === 0 && level === 0 && !audio.paused) {
        wantedRef.current = false;
        audio.pause();
      }
    }, STEP_MS);
    return () => window.clearInterval(timer);
  }, [status, openingEndsAt, returnsAt, silent]);

  return useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || audio.paused) return;
    hushRef.current = true;
    await new Promise((resolve) => window.setTimeout(resolve, 360));
  }, []);
}
