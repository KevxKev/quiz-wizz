"use client";

import { useEffect, useRef, type ReactNode } from "react";

import css from "./Treasury.module.css";

/** A window in front of the page. Escape, and a click beside it, close it. */
export function Modal({ label, sheet = false, onClose, children }: { label: string; sheet?: boolean; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog} className={css.modal} data-sheet={sheet ? "" : undefined} aria-label={label}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div>{children}</div>
    </dialog>
  );
}
