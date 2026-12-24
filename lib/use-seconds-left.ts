"use client";

import { useLayoutEffect, useState } from "react";

import { serverNow } from "@/lib/server-clock";

/** Whole seconds until `endsAt` (milliseconds on the database clock), changing exactly when
    a second passes, so the TV and the phones count together. */
export function useSecondsLeft(endsAt: number | null) {
  const [left, setLeft] = useState(0);
  useLayoutEffect(() => {
    if (endsAt === null) return;
    let timer = 0;
    const tick = () => {
      const ms = endsAt - serverNow();
      setLeft(Math.max(0, Math.ceil(ms / 1000)));
      if (ms > 0) timer = window.setTimeout(tick, (ms % 1000) + 5);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [endsAt]);
  return endsAt === null ? 0 : left;
}
