import type { Language } from "@/lib/language";

/** The film that explains the game (art/guide). Film, poster and subtitles are separate files: to replace one,
    or to move them to another server, change it here only. A new film gets a new name, so that no browser shows the old one. */
const AT = "/guide";
export const GUIDE = {
  /** The small one is for phones; it is chosen before anything is loaded. */
  film: `${AT}/oracle-1.mp4`,
  small: `${AT}/oracle-1-small.mp4`,
  poster: `${AT}/oracle-1.webp`,
  subtitles: [
    { language: "en", name: "English", file: `${AT}/oracle-1.en.vtt` },
    { language: "fr", name: "Français", file: `${AT}/oracle-1.fr.vtt` },
  ] satisfies { language: Language; name: string; file: string }[],
};
