import { useEffect, useState } from "react";

/** Somebody does not want to wait for the camera: any click or key while `active`. */
export function useHurry(active: boolean) {
  const [hurry, setHurry] = useState(false);
  if (!active && hurry) setHurry(false);
  useEffect(() => {
    if (!active) return;
    const go = (event: Event) => { if (!(event as KeyboardEvent).repeat) setHurry(true); };
    window.addEventListener("pointerdown", go);
    window.addEventListener("keydown", go);
    return () => { window.removeEventListener("pointerdown", go); window.removeEventListener("keydown", go); };
  }, [active]);
  return hurry;
}
