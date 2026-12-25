import type { Language } from "./index";

// Questions that are asked again and again. A song that carries no translation of its own still
// asks them in the player's language, and the Scriptorium fills in the other one.
const PAIRS: [en: string, fr: string][] = [
  ["Which song is currently playing?", "Quelle chanson joue en ce moment?"],
  ["Which song is this?", "Quelle est cette chanson?"],
  ["What is the name of this song?", "Quel est le titre de cette chanson?"],
  ["What is the name of the song?", "Quel est le titre de la chanson?"],
  ["Name the song", "Nomme la chanson"],
  ["Which artist is currently playing?", "Quel artiste joue en ce moment?"],
  ["Which artist performs this song?", "Quel artiste interprète cette chanson?"],
  ["Which artist performs this clip?", "Quel artiste joue dans cet extrait?"],
  ["Name the artist", "Nomme l’artiste"],
  ["Who sings this song?", "Qui chante cette chanson?"],
  ["Who is the singer on this track?", "Quelle voix entend-on sur ce titre?"],
  ["Which band is currently playing?", "Quel groupe joue en ce moment?"],
  ["Which group is currently playing?", "Quel groupe joue en ce moment?"],
  ["Which duo is currently playing?", "Quel duo joue en ce moment?"],
  ["Which DJ is currently playing?", "Quel DJ joue en ce moment?"],
  ["Which movie is this song from?", "De quel film vient cette chanson?"],
  ["Which movie is this from?", "De quel film vient cet extrait?"],
  ["Which anime is this from?", "De quel anime vient cet extrait?"],
  ["Which anime is this opening from?", "De quel anime vient ce générique?"],
  ["Which country is this singer from?", "De quel pays vient cette voix?"],
  ["Which country is this group from?", "De quel pays vient ce groupe?"],
  ["In which year did this song come out?", "En quelle année cette chanson est-elle sortie?"],
  ["Who is about to rap?", "Qui s’apprête à rapper?"],
];
const plain = (text: string) => text.toLowerCase().replace(/[’`]/g, "'").replace(/[\s\u00a0]+/g, " ").replace(/ ?[?.!]+ ?$/, "").trim();
const known = { en: new Map<string, string>(), fr: new Map<string, string>() };
for (const [en, fr] of PAIRS) {
  known.fr.set(plain(en), fr);
  if (!known.en.has(plain(fr))) known.en.set(plain(fr), en);
}
/** A common question in this language; undefined for any other question, and when it is in this language already. */
export const commonQuestion = (tongue: Language, prompt: string) => known[tongue].get(plain(prompt));
