"use client";

import { useLayoutEffect, useState } from "react";

import { serverNow } from "@/lib/server-clock";

/** How many of these moments (seconds after `startedAt`, on the database clock) have passed.
    After a refresh, everything that should have happened already has. `marks` must be a constant. */
export function usePassed(startedAt: number | null, marks: readonly number[]) {
  const [passed, setPassed] = useState(0);
  useLayoutEffect(() => {
    if (startedAt === null) return;
    let timer = 0;
    const tick = () => {
      const seconds = (serverNow() - startedAt) / 1000;
      const count = marks.filter((mark) => seconds >= mark).length;
      setPassed(count);
      if (count < marks.length) timer = window.setTimeout(tick, Math.max(10, (marks[count] - seconds) * 1000 + 5));
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [startedAt, marks]);
  return startedAt === null ? 0 : passed;
}
