// GUIDE_LANG=fr makes the French film: its own voice, titles, screens and times.
// When everything happens, worked out from the length of the spoken lines: a new voice or language moves the whole film along.
import { readFileSync, writeFileSync } from "node:fs"; import { FRENCH } from "../../lib/language/french.ts";
export const HERE = import.meta.dirname, WORK = process.env.GUIDE_WORK ?? "C:/dev/olympus-guide";
export const NARRATION = JSON.parse(readFileSync(`${HERE}/narration.json`, "utf8"));
export const LANG = process.env.GUIDE_LANG ?? "en", VOICE = process.env.GUIDE_VOICE ?? { en: "george", fr: "fr" }[LANG], FILMED = `${WORK}/${LANG}`;
const times = (voice) => JSON.parse(readFileSync(`${WORK}/voice-out/${voice}/times.json`, "utf8")), spoken = times(VOICE), english = times("george");
/** What the game writes, in the language of the film. */
export const T = (text) => (LANG === "fr" ? (FRENCH[text] ?? text) : text);
const BREATH = 0.45, CARD = 2.7; // between two lines; how long a chapter's title stands before its first line
export const AT = {}, CARDS = [];
let t = 1.7;
for (const { id, ch } of NARRATION.lines) {
  if (id === "02" || (id !== "01" && NARRATION.lines.find((l) => l.ch === ch).id === id)) { CARDS.push({ ch, at: t + 0.1 }); t += CARD; }
  AT[id] = { from: t, to: t + spoken[id] };
  t = AT[id].to + BREATH;
}
export const END = Math.round((AT["19"].to + 5.6) * 30) / 30;
/** `d` seconds into a line of the English film; the same word comes sooner or later in another voice. */
export const from = (id, d = 0) => AT[id].from + (d > 0 ? (d * spoken[id]) / english[id] : d), at = from;
const card = (i) => CARDS[i].at - 0.25;
/** The film's shots, each until the next one begins. `soft`: seconds of cross-fade. `t:` = already filmed for the trailer. */
export const SHOTS = [
  { name: "t:01-clouds", at: 0 }, { name: "t:02-over", at: 3.9, soft: 0.5 }, { name: "t:04-hero", at: card(0), soft: 0.4 },
  { name: "setup", at: from("02", -0.15), soft: 0.5 },
  { name: "host", at: from("03", -0.2), soft: 0.5 },
  { name: "join", at: from("04", -0.2), soft: 0.4 }, { name: "ready", at: from("05", -0.2), soft: 0.3 },
  { name: "t:07-climb", at: card(1), soft: 0.4 }, { name: "theatre", at: from("06", 1.3), soft: 0.5 },
  { name: "listen", at: from("07", -0.2), soft: 0.3 }, { name: "watch", at: from("07", 2.3), soft: 0.25 }, { name: "both", at: from("07", 4.75), soft: 0.25 },
  { name: "answer", at: from("08", -0.2), soft: 0.25 }, { name: "points", at: from("09", -0.2) },
  { name: "t:11a-party", at: card(2), soft: 0.4 }, { name: "t:11b-party", at: from("10", -0.3), soft: 0.2 }, { name: "t:11d-party", at: from("10", 2.0), soft: 0.2 },
  { name: "vote", at: from("10", 4.3), soft: 0.35 }, { name: "worthy", at: from("11", 5.3) },
  { name: "t:03-zeus", at: from("12", -0.3), soft: 0.5 }, { name: "t:11c-party", at: from("12", 4.0), soft: 0.3 },
  { name: "doors", at: card(3), soft: 0.5 }, { name: "library", at: from("13", 4.4), soft: 0.4 }, { name: "scriptorium", at: from("14", -0.2), soft: 0.4 },
  { name: "bring", at: from("15", -0.2), soft: 0.4 }, { name: "origin", at: from("15", 3.6), soft: 0.35 }, { name: "own", at: from("16", -0.1), soft: 0.3 },
  { name: "t:05-gate", at: card(4), soft: 0.5 }, { name: "t:06-lobby", at: from("17", 1.0), soft: 0.4 },
  { name: "champion", at: from("18", -0.2), soft: 0.4 }, { name: "flame", at: from("18", 3.6), soft: 0.2 }, { name: "t:13-end", at: from("19", 0.4), soft: 0.4 },
];
SHOTS.forEach((shot, i) => { const next = SHOTS[i + 1]; shot.to = next ? next.at + (next.soft ?? 0) : END; shot.secs = shot.to - shot.at; });
export const shot = (name) => SHOTS.find((s) => s.name === name);

const stamp = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(3).padStart(6, "0")}`;
/** One subtitle per half sentence, shared out by its length. */
export function subtitles(language) {
  const cues = [];
  for (const line of NARRATION.lines) {
    const parts = line[language].split(/(?<=[.!?,:]) /).reduce((all, part) => { const last = all.at(-1); if (last !== undefined && (last.length < 26 || part.length < 22) && last.length + part.length < 84) all[all.length - 1] = `${last} ${part}`; else all.push(part); return all; }, []);
    const { from: a, to: b } = AT[line.id], total = parts.join("").length; let done = 0;
    parts.forEach((text, i) => { const s = a + ((b - a) * done) / total; done += text.length; const e = i === parts.length - 1 ? b + 0.3 : a + ((b - a) * done) / total; cues.push(`${stamp(s)} --> ${stamp(e)}\n${text}`); });
  }
  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}
if (process.argv[1]?.endsWith("timeline.mjs")) {
  for (const s of SHOTS) console.log(s.name.padEnd(16), s.at.toFixed(1).padStart(6), s.secs.toFixed(1).padStart(5));
  console.log("cards", CARDS.map((c) => c.at.toFixed(1)).join(" "), "end", END);
  for (const l of ["en", "fr"]) writeFileSync(`${WORK}/draft/film-${LANG}.${l}.vtt`, subtitles(l));
}
