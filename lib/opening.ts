import { useSyncExternalStore } from "react";

import { ENTERED } from "./opening-mark";

// Olympus opens once per visit. Until then the main menu shows a picture of the opening's first
// view and waits for ENTER OLYMPUS; the click also allows the browser to play sound.

/** `waiting`: nobody has entered yet. `flying`: just entered, the camera goes round Olympus.
    `known`: whoever is here has seen it; the menu appears at once. */
export type Opening = "waiting" | "flying" | "known";

let now: Opening | null = null;
const listeners = new Set<() => void>();
const read = (): Opening => now ??= document.documentElement.dataset.entered === undefined ? "waiting" : "known";
const set = (next: Opening) => { now = next; for (const listener of listeners) listener(); };

export function enterOlympus() {
  try { window.sessionStorage.setItem(ENTERED, "1"); } catch { /* private window: known until the page closes */ }
  set("flying");
}
/** Whoever has seen another part of the world is inside already: the main menu has nothing to open. */
export function skipOpening() {
  if (read() !== "waiting") return;
  try { window.sessionStorage.setItem(ENTERED, "1"); } catch { /* as above */ }
  set("known");
}
/** The main menu was left: next time there is nothing to open. */
export const leaveOpening = () => { if (now === "flying") set("known"); };
const watch = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useOpening = () => useSyncExternalStore(watch, read, () => "waiting" as Opening);
