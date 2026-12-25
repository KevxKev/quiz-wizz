"use client";

import { useState } from "react";

import { chooseLanguage, LANGUAGES, useT } from "@/lib/language";
import { useCloses } from "@/lib/use-closes";

import css from "./QualityPicker.module.css";

/** The language of this screen. Every phone chooses its own, and they all play the same game. */
export function LanguagePicker() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const box = useCloses(open, setOpen);
  return (
    <div ref={box} className={css.picker} data-open={open ? "" : undefined}>
      {open && (
        <div className={css.list} role="radiogroup" aria-label={t("Language")} onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          event.stopPropagation(); // the arrow keys belong to this list, not to the menu behind it
          const all = [...event.currentTarget.querySelectorAll("button")];
          all[(all.indexOf(document.activeElement as HTMLButtonElement) + 1) % all.length].focus();
        }}>
          {LANGUAGES.map(({ value, name }) => (
            <button key={value} type="button" role="radio" lang={value} aria-checked={t.language === value} autoFocus={t.language === value} onClick={() => { chooseLanguage(value); setOpen(false); }}>
              <strong>{name}</strong>
            </button>
          ))}
          <p>{t("This screen only. Every phone keeps its own.")}</p>
        </div>
      )}
      <button type="button" className={css.toggle} aria-expanded={open} onClick={() => setOpen(!open)}>{t("LANGUAGE: {name}", { name: LANGUAGES.find(({ value }) => value === t.language)!.name.toUpperCase() })}</button>
    </div>
  );
}
