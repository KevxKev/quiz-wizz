import { useEffect, useRef } from "react";

/** For a small list that opens from a button: a click elsewhere or Escape closes it. */
export function useCloses(open: boolean, setOpen: (open: boolean) => void) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    // Before the page hears it: only the list closes, not the drawer it is in.
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); box.current?.querySelector<HTMLElement>("[aria-expanded]")?.focus(); } };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", escape, true);
    return () => { window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", escape, true); };
  }, [open, setOpen]);
  return box;
}
