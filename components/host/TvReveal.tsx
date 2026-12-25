"use client";

import { useEffect, useRef, type CSSProperties, type Ref } from "react";

import { language, LOCALE, useLanguage, useT } from "@/lib/language";

import css from "./TvReveal.module.css";
import { votesNeeded, type Standing } from "./standings";
import { Grapes } from "./Grapes";

// ── The marble tablet ───────────────────────────────────────────────────────
const LIST = 424; // height of the list, in page units
const MOST_ROWS = 16;

/** Counts from one number to the other; writes the page directly, once per frame. */
export function Points({ from, to, counting, still, className = css.score }: { from: number; to: number; counting: boolean; still: boolean; className?: string }) {
  const text = useRef<HTMLElement>(null);
  const at = useRef(from);
  useEffect(() => {
    const write = (value: number) => {
      at.current = value;
      if (text.current) text.current.textContent = Math.round(value).toLocaleString(LOCALE[language()]);
    };
    const goal = counting ? to : from, start = at.current;
    if (still || start === goal) { write(goal); return; }
    const begin = performance.now();
    let frame = 0;
    const step = () => {
      const k = Math.min(1, (performance.now() - begin) / 900);
      write(start + (goal - start) * (1 - (1 - k) ** 3));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, [from, to, counting, still]);
  return <strong ref={text} className={className}>{(counting && still ? to : from).toLocaleString(LOCALE[useLanguage()])}</strong>;
}

const SIGNS = { right: { path: "M4 12.500 9.500 18 20 6", label: "right" }, wrong: { path: "M6 6l12 12M18 6 6 18", label: "wrong" }, none: { path: "M6 12h12", label: "no answer" } };

function Sign({ answer }: { answer: Standing["answer"] }) {
  return (
    <svg viewBox="0 0 24 24" className={css.sign} data-answer={answer} role="img" aria-label={useT().any(SIGNS[answer].label)}>
      <path d={SIGNS[answer].path} fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Zeus's crown of rays, for whoever leads. */
export function Crown() {
  const t = useT();
  return (
    <svg viewBox="0 0 40 30" className={css.crown} aria-label={t("leader")}>
      <path d="M5 26 2 8l8 7 4-13 6 11 6-11 4 13 8-7-3 18Z" fill="currentColor" />
    </svg>
  );
}

/** `step` 0: the ranking before this round. 1: points are added. 2: players change places. */
export function Standings({ standings, step, shown, still, ref }: { standings: Standing[]; step: 0 | 1 | 2; shown: boolean; still: boolean; ref?: Ref<HTMLElement> }) {
  const t = useT();
  const visible = Math.min(standings.length, MOST_ROWS);
  const row = Math.min(58, LIST / Math.max(visible, 1));
  const hidden = standings.length - visible;
  const compare = standings.some((p) => p.before > 0); // nobody can rise in the first round
  return (
    <section ref={ref} className={css.tablet} data-shown={shown ? "" : undefined} aria-label={t("Standings")}>
      <h2>{t("STANDINGS")}{hidden > 0 && <small> {t("TOP {n} OF {all}", { n: visible, all: standings.length })}</small>}</h2>
      <ol style={{ "--row": row, "--text": Math.min(25, row * 0.52) } as CSSProperties}>
        {[...standings].sort((a, b) => a.id.localeCompare(b.id)).map((p) => {
          const place = step === 2 ? p.rank : p.was, up = p.was - p.rank;
          const leads = place === 0 && (step === 0 ? p.before : p.score) > 0;
          return (
            <li key={p.id} data-place={place + 1} data-leader={leads ? "" : undefined} data-rising={compare && step === 2 && up > 0 ? "" : undefined} data-out={place >= visible ? "" : undefined} style={{ "--place": place } as CSSProperties}>
              <span className={css.rank}>{leads ? <Crown /> : place + 1}</span>
              <span className={css.name} data-long={p.nickname.length > 11 ? "" : undefined}>{p.nickname}</span>
              {compare && step === 2 && up !== 0 && <span className={css.move} data-up={up > 0 ? "" : undefined} aria-label={up > 0 ? `up ${up}` : `down ${-up}`}>{up > 0 ? "▲" : "▼"}</span>}
              <span className={css.result} data-paid={step >= 1 && p.gain > 0 ? "" : undefined}>
                <Sign answer={p.answer} />
                {p.gain > 0 && <b>+{p.gain}</b>}
              </span>
              <Points from={p.before} to={p.score} counting={step >= 1} still={still} />
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ── The chalice ─────────────────────────────────────────────────────────────
export type Vote = boolean | null;

/** Dionysus's chalice fills with every Worthy vote; when it is full, the gods speak. */
export function Chalice({ votes, secondsLeft, totalSeconds, next }: { votes: Vote[]; secondsLeft: number; totalSeconds: number; next: string }) {
  const t = useT();
  const yes = votes.filter((v) => v === true).length;
  const needed = votesNeeded(votes.length);
  const level = Math.min(1, yes / needed);
  return (
    <>
      <h2 className={css.worthy}>{t("WORTHY?")}</h2>
      <div className={css.cup} data-toast={yes === 0 ? undefined : yes % 2 ? "odd" : "even"}>
      <svg viewBox="0 0 160 142" className={css.chalice} aria-hidden>
        <defs>
          <clipPath id="bowl"><path d="M36 16C36 62 54 84 80 84s44-22 44-68Z" /></clipPath>
          <linearGradient id="wine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e3b8ff" /><stop offset=".25" stopColor="#a855f7" /><stop offset="1" stopColor="#5b17a8" /></linearGradient>
        </defs>
        <path d="M36 16C36 62 54 84 80 84s44-22 44-68Z" fill="rgba(150,120,220,.14)" />
        <g clipPath="url(#bowl)">
          <g className={css.wine} style={{ transform: `translateY(${84 - 66 * level ** 0.7}px)` }}>
            <path d="M-20 4q12.500-7 25 0t25 0 25 0 25 0 25 0 25 0 25 0 25 0V90H-20Z" fill="url(#wine)" />
          </g>
        </g>
        <g fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M31 14h98M36 16C36 62 54 84 80 84s44-22 44-68M80 84v30M56 130c4-10 12-16 24-16s20 6 24 16ZM70 98h20" />
          <path d="M37 26C14 20 8 40 22 52c8 7 18 8 24 8M123 26c23-6 29 14 15 26-8 7-18 8-24 8" strokeWidth="3.4" />
        </g>
      </svg>
      </div>
      <p className={css.count}><strong key={yes}>{yes}</strong> / {needed}</p>
      <p className={css.hint}>{t("votes for the full song")}</p>
      <ul className={css.voters} aria-hidden>
        {votes.slice(0, 24).map((vote, i) => <li key={i} data-in={vote === true ? "" : undefined} data-no={vote === false ? "" : undefined}><Grapes /></li>)}
      </ul>
      <div className={css.next}>
        <span>{next}</span>
        <strong>{secondsLeft}</strong>
        <i style={{ transform: `scaleX(${Math.min(1, secondsLeft / Math.max(1, totalSeconds))})` }} />
      </div>
    </>
  );
}

// ── The gods have spoken ────────────────────────────────────────────────────
export function GodsHaveSpoken({ leaving }: { leaving: boolean }) {
  const t = useT();
  return (
    <div className={css.spoken} data-leaving={leaving ? "" : undefined}>
      <h1>{t("THE GODS HAVE SPOKEN")}</h1>
      <i aria-hidden />
      <span>{t("THIS SONG IS WORTHY OF OLYMPUS")}</span>
    </div>
  );
}
