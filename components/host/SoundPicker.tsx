"use client";

import { useState, type CSSProperties } from "react";

import { setLoudness, useLoudness, type Channel } from "@/lib/sound";
import { useCloses } from "@/lib/use-closes";
import { useT } from "@/lib/language";

import css from "./QualityPicker.module.css";
import { playSound, prepareSounds } from "./stage-sounds";

const CHANNELS: { channel: Channel; name: string }[] = [{ channel: "music", name: "Music" }, { channel: "effects", name: "Effects" }];

/** A quiet corner for whoever runs the TV: how loud the music and the sound effects are. */
export function SoundPicker() {
  const t = useT();
  const loudness = useLoudness();
  const [open, setOpen] = useState(false);
  const box = useCloses(open, setOpen);
  const silent = CHANNELS.every(({ channel }) => !loudness[channel].on || loudness[channel].level === 0);
  const sample = (channel: Channel) => { if (channel === "effects") playSound("ready"); };
  return (
    <div ref={box} className={css.picker} data-open={open ? "" : undefined}>
      {open && (
        // The arrow keys belong to the sliders, not to the menu behind them.
        <div className={`${css.list} ${css.sound}`} role="group" aria-label={t("Sound")} onKeyDown={(event) => { if (event.key.startsWith("Arrow")) event.stopPropagation(); }}>
          {CHANNELS.map(({ channel, name }) => {
            const { level, on } = loudness[channel], shown = on ? Math.round(level * 100) : 0;
            return (
              <div key={channel} className={css.channel}>
                <strong>{t.any(name)}</strong>
                <button type="button" aria-pressed={!on} aria-label={t("Mute: {name}", { name: t.any(name) })} onClick={() => { setLoudness(channel, on ? { on: false } : { on: true, level: level || 0.5 }); if (!on) sample(channel); }}>{on ? t("MUTE") : t("MUTED")}</button>
                <input
                  type="range" min={0} max={100} step={5} value={shown} aria-label={t("Volume: {name}", { name: t.any(name) })} style={{ "--part": `${shown}%` } as CSSProperties}
                  onChange={(event) => { const next = Number(event.target.value) / 100; setLoudness(channel, { level: next, on: next > 0 }); }}
                  onPointerUp={() => sample(channel)} onKeyUp={(event) => { if (event.key.startsWith("Arrow")) sample(channel); }}
                />
              </div>
            );
          })}
          <span>{t("The quiz songs keep their own volume.")}</span>
        </div>
      )}
      <button type="button" className={css.toggle} aria-expanded={open} onClick={() => { prepareSounds(["ready"]); setOpen(!open); }}>{silent ? t("SOUND: OFF") : t("SOUND")}</button>
    </div>
  );
}
