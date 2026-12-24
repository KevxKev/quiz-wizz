import { useSyncExternalStore } from "react";

// How loud this TV plays the background music and the sound effects, kept on this computer. The
// quiz songs come from YouTube and are not changed by it.

export type Channel = "music" | "effects";
export type Loudness = Record<Channel, { level: number; on: boolean }>;
const KEY = "olympus-sound";
const DEFAULT: Loudness = { music: { level: 1, on: true }, effects: { level: 1, on: true } };

const listeners = new Set<() => void>();
let state: Loudness | null = null;
function read(): Loudness {
  if (state || typeof window === "undefined") return state ?? DEFAULT;
  let saved: Partial<Record<Channel, { level?: unknown; on?: unknown }>> = {};
  try { saved = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { /* unreadable: as if new */ }
  const one = (channel: Channel) => {
    const { level, on } = saved[channel] ?? {};
    return { level: typeof level === "number" && level >= 0 && level <= 1 ? level : 1, on: on !== false };
  };
  return state = { music: one("music"), effects: one("effects") };
}
export function setLoudness(channel: Channel, change: Partial<Loudness[Channel]>) {
  state = { ...read(), [channel]: { ...read()[channel], ...change } };
  try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private window: it holds until the page closes */ }
  for (const listener of listeners) listener();
}
/** What to multiply a volume with. Squared, because that is how the ear hears a slider. */
export function gainOf(channel: Channel) {
  const { level, on } = read()[channel];
  return on ? level * level : 0;
}
export const onLoudness = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useLoudness = () => useSyncExternalStore(onLoudness, read, () => DEFAULT);
