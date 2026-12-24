"use client";

import { useContext, useEffect, useRef, useState } from "react";

import { chooseQuality, useQuality, type QualityChoice } from "@/lib/quality";

import css from "./QualityPicker.module.css";
import { StageContext } from "./WorldStage";

const CHOICES: { value: QualityChoice; name: string; about: string }[] = [
  { value: "auto", name: "Automatic", about: "Adapts to this computer" },
  { value: "high", name: "High", about: "For a good graphics card" },
  { value: "medium", name: "Medium", about: "For most laptops" },
  { value: "low", name: "Low", about: "For older computers" },
];

/** A quiet corner for whoever runs the TV: how richly the world is drawn. */
export function QualityPicker({ className = "" }: { className?: string }) {
  const { choice, level } = useQuality();
  const { scene } = useContext(StageContext);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); box.current?.querySelector("button")?.focus(); } };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", escape);
    return () => { window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", escape); };
  }, [open]);
  const flat = scene === "flat";
  const now = flat ? "2D" : choice === "auto" ? "Automatic" : CHOICES.find((c) => c.value === choice)!.name;

  const choose = (value: QualityChoice) => {
    chooseQuality(value);
    setOpen(false);
    // Without its 3D world the page has to begin again to try one.
    if (flat && value !== "auto") window.location.reload();
  };
  return (
    <div ref={box} className={`${css.picker} ${className}`} data-open={open ? "" : undefined}>
      {/* The arrow keys belong to this list while it is open, not to the menu behind it. */}
      {open && (
        <div className={css.list} role="radiogroup" aria-label="Graphics quality" onKeyDown={(event) => {
          const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
          if (!step) return;
          event.preventDefault();
          event.stopPropagation();
          const all = [...event.currentTarget.querySelectorAll("button")], at = all.indexOf(document.activeElement as HTMLButtonElement);
          all[(at + step + all.length) % all.length].focus();
        }}>
          {CHOICES.map(({ value, name, about }) => (
            <button key={value} type="button" role="radio" aria-checked={choice === value} autoFocus={choice === value} onClick={() => choose(value)}>
              <strong>{name}{value === "auto" && !flat ? ` (${level})` : ""}</strong>
              <span>{about}</span>
            </button>
          ))}
        </div>
      )}
      <button type="button" className={css.toggle} aria-expanded={open} onClick={() => setOpen(!open)}>GRAPHICS: {now.toUpperCase()}</button>
    </div>
  );
}
