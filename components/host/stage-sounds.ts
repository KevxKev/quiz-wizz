"use client";

// The TV's sound effects (art/olympus/build_sounds.py). They share one volume, which drops to
// a whisper as long as a YouTube clip is running, so they never cover the music.

import { gainOf, onLoudness } from "@/lib/sound";

/** The lobby, and the way into the game. */
export const LOBBY = ["join", "ready", "start", "count"] as const;
const GAME = ["count", "reveal", "rise", "vote", "worthy", "podium", "victory"] as const;
/** The main menu, the gate and the creation of a room. */
export const ARRIVAL = ["enter", "gate", "summon"] as const;
/** The song library and its editor. */
export const TREASURY = ["page", "mark", "seal"] as const;
export type StageSound = (typeof LOBBY)[number] | (typeof GAME)[number] | (typeof ARRIVAL)[number] | (typeof TREASURY)[number];

const FULL = 0.8;
const UNDER_MUSIC = 0.15;

let context: AudioContext | null = null;
let volume: GainNode | null = null;
/** What the host has chosen. */
let chosen: GainNode | null = null;
let whisper = false;
const loaded = new Map<StageSound, AudioBuffer>();
const asked = new Set<StageSound>();

function open() {
  if (context) return context;
  context = new AudioContext();
  volume = context.createGain();
  volume.gain.value = whisper ? UNDER_MUSIC : FULL;
  chosen = context.createGain();
  chosen.gain.value = gainOf("effects");
  volume.connect(chosen).connect(context.destination);
  onLoudness(() => { if (context && chosen) chosen.gain.setTargetAtTime(gainOf("effects"), context.currentTime, 0.02); });
  return context;
}
let awake: Promise<unknown> | null = null;
/** The first sound of a browser wakes up its whole sound system, and the page stands still for
    that. Asking for the list of loudspeakers does the same without holding the page. */
const wake = () => awake ??= Promise.race([
  navigator.mediaDevices?.enumerateDevices().catch(() => {}),
  new Promise((resolve) => { window.setTimeout(resolve, 1500); }),
]).then(open);

/** Downloads the sounds, so each is ready at its moment. Safe to call again. */
export function prepareSounds(names: readonly StageSound[] = GAME) {
  if (typeof window === "undefined" || !window.AudioContext) return;
  if (!awake) {
    // Browsers allow sound only after a click.
    const unlock = () => { if (context?.state === "suspended") void context.resume().catch(() => {}); };
    window.addEventListener("click", unlock, true);
    window.addEventListener("keydown", unlock, true);
    void wake().catch(() => {});
  }
  for (const name of names) {
    if (asked.has(name)) continue;
    asked.add(name);
    void Promise.all([fetch(`/sounds/${name}.mp3`).then((r) => r.arrayBuffer()), wake()])
      .then(([data]) => open().decodeAudioData(data))
      .then((buffer) => loaded.set(name, buffer))
      .catch(() => {}); // the game works without them
  }
}

/** `steps` raises the pitch by that many semitones. */
export function playSound(name: StageSound, steps = 0) {
  const buffer = loaded.get(name);
  if (!context || !volume || !buffer) return;
  // A sound asked for while the browser is still silent would come late, all at once. Only the
  // very first click wakes the sound and wants one at the same time.
  if (context.state !== "running") {
    if (navigator.userActivation?.isActive) void context.resume().then(() => playSound(name, steps)).catch(() => {});
    return;
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = 2 ** (steps / 12);
  source.connect(volume);
  source.start();
}

/** Tells the effects whether a clip can be heard right now. */
export function setClipAudible(audible: boolean) {
  whisper = audible;
  if (!context || !volume) return;
  const now = context.currentTime;
  volume.gain.cancelScheduledValues(now);
  volume.gain.setValueAtTime(volume.gain.value, now);
  volume.gain.linearRampToValueAtTime(audible ? UNDER_MUSIC : FULL, now + (audible ? 0.3 : 0.15));
}
