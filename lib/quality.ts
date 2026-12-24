import { useSyncExternalStore } from "react";

// How richly this screen draws the 3D world. Automatic by default: it starts with what the
// computer can probably do, and changes only when the pictures come too slowly for a while.

export type Quality = "high" | "medium" | "low";
export type QualityChoice = "auto" | Quality;
export const QUALITIES: Quality[] = ["low", "medium", "high"];

export type Profile = {
  /** Most pixels the world is drawn with; the page's text is always as sharp as the screen. */
  pixels: number;
  /** Samples per pixel along edges. */
  samples: number;
  /** Share of the clouds, stars and floating lights. */
  particles: number;
  /** How often the gods move, in pictures: 1 is every one. */
  stride: number;
  /** How long the world is kept after the last screen that showed it. */
  keepMs: number;
  /** The largest light textures at half their width; decided when the world is made. */
  smallTextures: boolean;
};
export const PROFILES: Record<Quality, Profile> = {
  high: { pixels: 2560 * 1440, samples: 4, particles: 1, stride: 1, keepMs: 600_000, smallTextures: false },
  medium: { pixels: 1920 * 1080, samples: 2, particles: 0.8, stride: 1, keepMs: 240_000, smallTextures: false },
  low: { pixels: 1280 * 720, samples: 2, particles: 0.6, stride: 2, keepMs: 45_000, smallTextures: true },
};

/** Draws in software, without a graphics card: the flat version is the better one there. */
export const isSoftware = (card: string) => /swiftshader|llvmpipe|softpipe|software|basic render/i.test(card);
/** What this computer can probably do. A wrong guess corrects itself after some seconds. */
export function guessQuality(card: string, cores: number, memory: number | undefined): Quality {
  if (cores <= 2 || (memory !== undefined && memory <= 2)) return "low";
  const strong = /nvidia|geforce|rtx|gtx|quadro|radeon (rx|pro)|arc\W*(\(tm\))? ?[ab]\d|apple m\d/i.test(card);
  // Without a name (some browsers hide it) or with graphics built into the processor.
  if (!strong || cores <= 4) return "medium";
  return "high";
}

// ── What the host has chosen, kept on this computer ─────────────────────────
const CHOICE = "olympus-quality", LEARNED = "olympus-quality-auto";
const isQuality = (value: unknown): value is Quality => QUALITIES.includes(value as Quality);
const read = (key: string) => { try { return window.localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string | null) => { try { if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value); } catch { /* private window: it holds until the page closes */ } };

type State = { choice: QualityChoice; level: Quality };
const UNKNOWN: State = { choice: "auto", level: "medium" };
let state: State | null = null;
const listeners = new Set<() => void>();
const update = (next: State) => { state = next; for (const listener of listeners) listener(); };

/** Once, before the world is made. */
export function startQuality(card: string) {
  if (state) return state;
  const choice = read(CHOICE), learned = read(LEARNED);
  const guess = guessQuality(card, navigator.hardwareConcurrency ?? 4, (navigator as { deviceMemory?: number }).deviceMemory);
  // What was learned last time counts for this graphics card only.
  const [level, on] = (learned ?? "").split("|");
  state = isQuality(choice) ? { choice, level: choice } : { choice: "auto", level: isQuality(level) && on === card ? level : guess };
  known = card;
  return state;
}
let known = "";
export function chooseQuality(choice: QualityChoice) {
  write(CHOICE, choice === "auto" ? null : choice);
  if (choice === "auto") write(LEARNED, null);
  update({ choice, level: choice === "auto" ? guessQuality(known, navigator.hardwareConcurrency ?? 4, (navigator as { deviceMemory?: number }).deviceMemory) : choice });
}
export function adaptQuality(level: Quality) {
  if (state?.choice !== "auto" || state.level === level) return;
  write(LEARNED, `${level}|${known}`);
  update({ choice: "auto", level });
}
const watch = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useQuality = () => useSyncExternalStore(watch, () => state ?? UNKNOWN, () => UNKNOWN);

// ── Judging the pace ────────────────────────────────────────────────────────
/** Pictures per second below which it is too slow, and above which there is room for more. */
const SLOW = 45, SMOOTH = 56, HOPELESS = 11;
/** Seconds of trouble before a step down; seconds of smoothness before trying a step up. */
const TROUBLE = 5, HOPELESS_FOR = 8, CALM = 45;

/** Told about every second of drawing, it says what to change. One slow second means nothing;
    a level that was too much twice is not tried again; and when a lower level does not make the
    picture faster (a slow processor, a 30 Hz television), the better one comes back for good. */
export function createJudge() {
  let slow = 0, hopeless = 0, calm = 0, settling = 3;
  let ceiling: Quality = "high", floor: Quality = "low";
  let before = 0; // the pace that led to the last step down
  let tried: Quality | null = null; // the level just returned to
  const failures = new Map<Quality, number>();
  const step = (from: Quality, by: 1 | -1) => QUALITIES[QUALITIES.indexOf(from) + by] as Quality | undefined;
  const at = (q: Quality) => QUALITIES.indexOf(q);
  return (level: Quality, fps: number): Quality | "flat" | null => {
    if (settling > 0) { settling -= 1; return null; } // a change costs a moment itself
    hopeless = level === "low" && fps < HOPELESS ? hopeless + 1 : 0;
    if (hopeless >= HOPELESS_FOR) return "flat";
    slow = fps < SLOW ? slow + 1 : Math.max(0, slow - 1);
    calm = fps >= SMOOTH ? calm + 1 : 0;
    if (before > 0 && slow + calm >= 3) {
      const helped = fps > before * 1.12, back = step(level, 1);
      const was = before;
      before = 0;
      if (!helped && back && was >= 20) { floor = back; slow = 0; settling = 2; return back; }
    }
    if (slow >= TROUBLE) {
      const next = step(level, -1);
      slow = 0;
      if (!next || at(next) < at(floor)) return null;
      const count = (failures.get(level) ?? 0) + 1;
      failures.set(level, count);
      if (count >= 2 || tried === level) ceiling = next;
      before = fps;
      calm = 0;
      settling = 2;
      return next;
    }
    if (calm >= CALM) {
      const next = step(level, 1);
      calm = 0;
      if (!next || at(next) > at(ceiling)) return null;
      tried = next;
      settling = 2;
      return next;
    }
    return null;
  };
}
