"use client";

import { useEffect } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

// The database stamps every phase start/end, so countdowns on the TV and on phones
// must use the database's clock, not each device's own (which can be seconds off).

let offsetMs = 0; // database clock minus this device's clock
let pendingSync: Promise<void> | null = null;

/** Current time by the database clock, in milliseconds. */
export function serverNow() {
  return Date.now() + offsetMs;
}

/** Measures the offset to the database clock (best of 3 round trips). */
export function syncServerClock(supabase: SupabaseClient) {
  if (pendingSync) return pendingSync;

  pendingSync = (async () => {
    let best: { roundTripMs: number; offsetMs: number } | null = null;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const sentAt = Date.now();
      const { data, error } = await supabase.rpc("server_now");
      const receivedAt = Date.now();
      const serverMs = typeof data === "number" ? data : Number(data);
      if (error || !Number.isFinite(serverMs)) continue;

      const roundTripMs = receivedAt - sentAt;
      const sampleOffset = serverMs - (sentAt + receivedAt) / 2;
      if (!best || roundTripMs < best.roundTripMs) {
        best = { roundTripMs, offsetMs: sampleOffset };
      }
    }

    if (best) {
      offsetMs = best.offsetMs;
    }
  })().finally(() => {
    pendingSync = null;
  });

  return pendingSync;
}

/** Keeps the clock offset fresh while a game screen is open. */
export function useServerClockSync(supabase: SupabaseClient | null) {
  useEffect(() => {
    if (!supabase) return;
    void syncServerClock(supabase);
    const id = window.setInterval(() => void syncServerClock(supabase), 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [supabase]);
}
