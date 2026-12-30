import type { Language } from "@/lib/language";

/** The film that explains the game (art/guide), once in each language: its voice, its titles and the screens in it.
    Film and poster are separate files: to replace one, or to move them to another server, change it here only.
    A new film gets a new name, so that no browser shows the old one. */
const AT = "/guide/oracle-2";
export const guideIn = (language: Language) => ({
  film: `${AT}-${language}.mp4`,
  /** For phones; it is chosen before anything is loaded. */
  small: `${AT}-${language}-small.mp4`,
  poster: `${AT}-${language}.webp`,
});
