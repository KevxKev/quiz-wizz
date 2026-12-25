"use client";

import { useState } from "react";

import { useCloses } from "@/lib/use-closes";
import { useT } from "@/lib/language";
import type { Catalogue } from "@/types/game";

import css from "./QualityPicker.module.css";

const CHOICES: { value: Catalogue; name: string; about: string }[] = [
  { value: "divine", name: "Divine Mix", about: "The Grand Library and the players' own songs, in balance" },
  { value: "grand", name: "Grand Library", about: "Only the songs of Olympus" },
  { value: "friends", name: "Among Friends", about: "Mostly the players' own songs" },
];

/** Where the songs of the next game come from, in the same quiet corner as the graphics. */
export function MusicPicker({ catalogue, libraries, onChoose, className = "" }: { catalogue: Catalogue; libraries: number; onChoose: (catalogue: Catalogue) => void; className?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const box = useCloses(open, setOpen);
  return (
    <div ref={box} className={`${css.picker} ${className}`} data-open={open ? "" : undefined}>
      {open && (
        <div className={css.list} role="radiogroup" aria-label={t("Music of the game")} onKeyDown={(event) => {
          const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
          if (!step) return;
          event.preventDefault();
          event.stopPropagation();
          const all = [...event.currentTarget.querySelectorAll("button")], at = all.indexOf(document.activeElement as HTMLButtonElement);
          all[(at + step + all.length) % all.length].focus();
        }}>
          {CHOICES.map(({ value, name, about }) => (
            <button key={value} type="button" role="radio" aria-checked={catalogue === value} autoFocus={catalogue === value} onClick={() => { onChoose(value); setOpen(false); }}>
              <strong>{t.any(name)}</strong>
              <span>{t.any(about)}</span>
            </button>
          ))}
        </div>
      )}
      <button type="button" className={css.toggle} aria-expanded={open} onClick={() => setOpen(!open)}>
        {t("MUSIC: {choice}", { choice: t.any(CHOICES.find((choice) => choice.value === catalogue)!.name).toUpperCase() })}
        {libraries > 0 && catalogue !== "grand" && <small>{libraries === 1 ? t("1 player brings songs") : t("{n} players bring songs", { n: libraries })}</small>}
      </button>
    </div>
  );
}
