"use client";

import { useEffect } from "react";

import { chooseLanguage, language, LANGUAGES, useLanguage, useT } from "@/lib/language";

import css from "./LanguageSwitch.module.css";

/** EN | FR, for phones and for the pages without the TV's settings (host/LanguagePicker). */
export function LanguageSwitch({ className = "" }: { className?: string }) {
  const t = useT();
  return (
    <div className={`${css.switch} ${className}`} role="group" aria-label={t("Language")}>
      {LANGUAGES.map(({ value, name }) => (
        <button key={value} type="button" lang={value} aria-label={name} aria-pressed={t.language === value} onClick={() => chooseLanguage(value)}>{value.toUpperCase()}</button>
      ))}
    </div>
  );
}

/** A French page is hidden until its words are there (MARK_LANGUAGE in the head, globals.css). */
export function WordsAreHere() {
  const shown = useLanguage();
  useEffect(() => {
    if (shown !== language()) return; // the very first drawing is always the English one of the server
    document.documentElement.lang = shown;
    delete document.documentElement.dataset.words;
  }, [shown]);
  return null;
}
