"use client";

import { useEffect } from "react";

/** Keeps the screen on while `reason` is set. A new reason starts a new period of `forMinutes`:
    a lobby nobody touches lets the screen sleep in the end. Browsers that cannot do it, or refuse
    (low battery), simply behave as always. */
export function useWakeLock(reason: string | null, forMinutes: number) {
  useEffect(() => {
    if (reason === null || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    let over = false, asking = false;
    let lock: WakeLockSentinel | null = null;
    // The browser takes the lock away whenever the tab is hidden, so ask again on return.
    const hold = async () => {
      if (over || asking || document.visibilityState !== "visible" || (lock && !lock.released)) return;
      asking = true;
      try {
        const given = await navigator.wakeLock.request("screen");
        if (over) void given.release().catch(() => {}); else lock = given;
      } catch { /* refused: the screen sleeps when it wants to */ } finally { asking = false; }
    };
    const release = () => {
      over = true;
      document.removeEventListener("visibilitychange", hold);
      void lock?.release().catch(() => {});
      lock = null;
    };
    void hold();
    document.addEventListener("visibilitychange", hold);
    const timer = window.setTimeout(release, forMinutes * 60_000);
    return () => { window.clearTimeout(timer); release(); };
  }, [reason, forMinutes]);
}
