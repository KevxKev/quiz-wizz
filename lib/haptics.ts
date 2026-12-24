"use client";

import { useSyncExternalStore } from "react";

// Short vibrations on phones that have them (mostly Android). iPhones offer web pages no
// vibration at all: there every call does nothing and the switch is not shown.

const STORAGE_KEY = "olympus-night-vibration";
const PATTERNS = {
  joined: [18, 60, 28],
  ready: [14, 45, 40],
  locked: [24],
  voted: [16],
  right: [20, 70, 20, 70, 45],
  victory: [35, 90, 35, 90, 110],
} as const;
export type Feeling = keyof typeof PATTERNS;

const listeners = new Set<() => void>();
const listen = (notify: () => void) => { listeners.add(notify); return () => { listeners.delete(notify); }; };

/** Desktop browsers have the function too, but nothing that could vibrate. */
const canVibrate = () => typeof navigator !== "undefined" && typeof navigator.vibrate === "function" && window.matchMedia("(pointer: coarse)").matches;
function wanted() {
  try { return window.localStorage.getItem(STORAGE_KEY) !== "off"; } catch { return true; }
}

export function feel(feeling: Feeling) {
  if (canVibrate() && wanted()) navigator.vibrate([...PATTERNS[feeling]]);
}

/** null: this device cannot vibrate. */
export function useHaptics() {
  const on = useSyncExternalStore(listen, () => (canVibrate() ? wanted() : null), () => null);
  const toggle = () => {
    try { window.localStorage.setItem(STORAGE_KEY, on ? "off" : "on"); } catch { return; }
    listeners.forEach((notify) => notify());
    if (on) navigator.vibrate(0);
    else feel("voted");
  };
  return { on, toggle };
}
