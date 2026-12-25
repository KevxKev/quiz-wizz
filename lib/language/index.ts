import { useMemo, useSyncExternalStore, type ReactNode } from "react";
import { Fragment, createElement } from "react";

import { FRENCH } from "./french";
import { KEY } from "./mark";
import { commonQuestion } from "./questions";

// The language of THIS screen. The TV and every phone choose for themselves: what travels between
// them is only the letter of an answer, so a French phone and an English TV play the same game.
//
// The English text is the key. `t` accepts only phrases that have a French version, so the compiler
// finds every phrase without one. Text that arrives at run time (an error) goes through `t.any`.

export type Language = "en" | "fr";
export type Phrase = Extract<keyof typeof FRENCH, string>;
type Values = Record<string, string | number>;
export const LANGUAGES: { value: Language; name: string }[] = [{ value: "en", name: "English" }, { value: "fr", name: "Français" }];
/** For numbers and dates. */
export const LOCALE = { en: "en-US", fr: "fr-CA" } as const;

const isLanguage = (value: unknown): value is Language => value === "en" || value === "fr";
const listeners = new Set<() => void>();
let current: Language | null = null;
export function language(): Language {
  if (current || typeof window === "undefined") return current ?? "en";
  let saved: string | null = null;
  try { saved = window.localStorage.getItem(KEY); } catch { /* private window */ }
  return current = isLanguage(saved) ? saved : /^fr\b/i.test(navigator.languages?.[0] ?? navigator.language ?? "") ? "fr" : "en";
}
export function chooseLanguage(next: Language) {
  try { window.localStorage.setItem(KEY, next); } catch { /* it holds until the page closes */ }
  current = next;
  document.documentElement.lang = next;
  for (const listener of listeners) listener();
}
export const onLanguage = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useLanguage = () => useSyncExternalStore(onLanguage, language, () => "en" as const);

const fill = (text: string, values?: Values) => (values ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole)) : text);
const words = FRENCH as Record<string, string>;

export type Speak = {
  (phrase: Phrase, values?: Values): string;
  /** With elements in the places marked {like this}. */
  rich: (phrase: Phrase, values: Record<string, ReactNode>) => ReactNode;
  /** A text of which only the run time knows whether it has a French version. */
  any: (text: string) => string;
  number: (value: number) => string;
  language: Language;
};
/** A message with something filled in, made where no screen is near; `t.any` puts it into the right language. */
export const say = (phrase: Phrase, values: Values) => `${phrase}\u0000${JSON.stringify(values)}`;

function speaker(tongue: Language): Speak {
  const find = (phrase: string) => (tongue === "fr" ? words[phrase] ?? phrase : phrase);
  const speak = ((phrase, values) => fill(find(phrase), values)) as Speak;
  speak.rich = (phrase, values) => find(phrase).split(/(\{\w+\})/).map((part, i) => createElement(Fragment, { key: i }, /^\{\w+\}$/.test(part) ? values[part.slice(1, -1)] : part));
  speak.any = (text) => { const [phrase, values] = text.split("\u0000"); return fill(find(phrase), values ? JSON.parse(values) as Values : undefined); };
  speak.number = (value) => value.toLocaleString(LOCALE[tongue]);
  speak.language = tongue;
  return speak;
}
export function useT(): Speak {
  const tongue = useLanguage();
  return useMemo(() => speaker(tongue), [tongue]);
}

// ── Questions ───────────────────────────────────────────────────────────────

/** Another wording of a question. An answer that is left out (null or "") is the same in every
    language: a title, an artist, words from the song. A question that was written in French has
    an English entry, if only an empty one; every other question was written in English. */
export type Wording = { prompt_text?: string | null; answer_options?: (string | null)[] | null };
export type Translations = Partial<Record<Language, Wording>>;
export const writtenIn = (translations?: Translations | null): Language => (translations?.en ? "fr" : "en");
export function inLanguage(tongue: Language, prompt: string, options: string[], translations?: Translations | null) {
  const other = translations?.[tongue];
  return { prompt: other?.prompt_text?.trim() || commonQuestion(tongue, prompt) || prompt, options: options.map((option, i) => other?.answer_options?.[i]?.trim() || option) };
}
