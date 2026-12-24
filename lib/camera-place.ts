import { useSyncExternalStore } from "react";

// Where the camera of the 3D world has arrived, for pages that wait for it: their panels appear
// when the view behind them is nearly in place.

let now: string | null = null;
const listeners = new Set<() => void>();
export function cameraIsAt(place: string | null) {
  if (place === now) return;
  now = place;
  for (const listener of listeners) listener();
}
const watch = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
/** The name of the stop, or null while the camera is on its way. */
export const useCameraPlace = () => useSyncExternalStore(watch, () => now, () => null);
