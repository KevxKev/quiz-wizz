"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

import { OPTION_COLORS } from "@/components/olympus";
import { useMedia } from "@/components/host/WorldStage";
import { serverNow } from "@/lib/server-clock";
import { useT, type Speak } from "@/lib/language";

import type { MusesRule } from "@/types/game";

import css from "./Phone.module.css";
import { PhoneFlame } from "./PhoneFlame";
import { PhoneMusic, type OwnSongs } from "./PhoneMusic";
import { PhoneButton, PhoneLink, PhoneShell, Plate, Waiting, type Place } from "./PhoneShell";

/** What every screen of a running game may need besides its own content. */
type Common = { notice?: string;
  /** The notice is good news. */
  good?: boolean };

export const RoomChip = ({ code, name }: { code: string; name?: string }) => {
  const t = useT();
  return (
  <p className={css.chip}><span>{t("ROOM")}</span> <strong>{code}</strong>{name && <em>{name}</em>}</p>
);
};

const letterOf = (index: number) => String.fromCharCode(65 + index);
export const roundTitle = (t: Speak, round: number, total: number) => (total > 1 && round >= total ? t("FINAL ROUND") : t("ROUND {n}", { n: round }));

/** Counts up to `to` once; the number itself is there for screen readers from the start. */
function Count({ to, seconds = 1 }: { to: number; seconds?: number }) {
  const calm = useMedia("(prefers-reduced-motion: reduce)"), t = useT();
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (calm) return;
    let frame = 0;
    const start = performance.now();
    const tick = (time: number) => {
      const t = Math.min(1, (time - start) / (seconds * 1000));
      setNow(Math.round(to * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to, seconds, calm]);
  return <>{t.number(calm ? to : now)}</>;
}

// ── Loading, errors, expired sessions ────────────────────────────────────────
export function PhoneNotice({ title, message, busy = false, action, children }: { title: string; message: string; busy?: boolean; action?: { label: string } & ({ href: string } | { onClick: () => void }); children?: ReactNode }) {
  const t = useT();
  return (
    <PhoneShell place={busy ? "temple" : "gate"}>
      <div className={css.message} role={busy ? "status" : "alert"}>
        <Plate>
          <h1>{t.any(title)}</h1>
          <p>{t.any(message)}</p>
          {busy && <Waiting />}
        </Plate>
        {action && ("href" in action ? <PhoneLink href={action.href}>{t.any(action.label)}</PhoneLink> : <PhoneButton onClick={action.onClick}>{t.any(action.label)}</PhoneButton>)}
        {children}
      </div>
    </PhoneShell>
  );
}

// ── Lobby ────────────────────────────────────────────────────────────────────
const ROUND_CHOICES = [5, 25, 50] as const;
export type RoundChoice = (typeof ROUND_CHOICES)[number];
const AFTER_LOBBY: readonly Place[] = ["hall-night", "worthy", "hall"];

export type PhoneLobbyProps = Common & {
  code: string; nickname: string; ready: boolean; readyCount: number; players: number; totalRounds: number;
  /** Only for a registered player. */
  music?: OwnSongs | null;
  onReady: () => void; onSelectRounds: (rounds: RoundChoice) => void; onStart: () => void;
};
/** The player's own brazier at the foot of the temple. READY sets it alight in gold, here and on the TV. */
export function PhoneLobby({ code, nickname, ready, readyCount, players, totalRounds, music, onReady, onSelectRounds, onStart, notice, good }: PhoneLobbyProps) {
  const t = useT();
  return (
    <PhoneShell place="temple" mood={ready ? "gold" : "night"} next={AFTER_LOBBY} notice={notice} good={good} header={<RoomChip code={code} />}>
      <div className={css.lobby} data-ready={ready ? "" : undefined}>
        <div className={css.nameplate}>
          <p>{t("YOU ARE IN")}</p>
          <h1 style={{ "--letters": Math.max(7, nickname.length) } as CSSProperties}>{nickname}</h1>
          {music && <PhoneMusic {...music} />}
        </div>
        <Brazier gold={ready} />
        <div className={css.controls}>
          <p className={css.state} role="status">{ready ? t("READY ✓") : t("Your flame is waiting")}<small>{t("{n} of {all} flames are gold", { n: readyCount, all: players })}</small></p>
          {ready ? (
            <>
              <div className={css.rounds} role="group" aria-label={t("Rounds")}>
                <span>{t("ROUNDS")}</span>
                {ROUND_CHOICES.map((n) => <button key={n} type="button" aria-pressed={totalRounds === n} onClick={() => onSelectRounds(n)}>{n}</button>)}
              </div>
              <PhoneButton onClick={onStart}>{t("START GAME")}</PhoneButton>
            </>
          ) : (
            <>
              {/* As tall as the round choice that comes later, so that the flame never moves. */}
              <p className={css.hint}>{t("Light it when you are ready to play")}</p>
              <PhoneButton kind="flame" onClick={onReady}>{t("I'M READY")}</PhoneButton>
            </>
          )}
        </div>
      </div>
    </PhoneShell>
  );
}

function Brazier({ gold }: { gold: boolean }) {
  return (
    <div className={css.brazier} data-gold={gold ? "" : undefined} aria-hidden>
      <div className={css.halo} />
      {/* eslint-disable @next/next/no-img-element */}
      <img className={css.wreath} src="/olympus/phone/laurel.webp" alt="" />
      <img className={css.bowl} src="/olympus/phone/brazier.webp" alt="" />
      <img className={`${css.bowl} ${css.lit}`} src="/olympus/phone/brazier-lit.webp" alt="" />
      {/* eslint-enable @next/next/no-img-element */}
      <PhoneFlame gold={gold} />
    </div>
  );
}

// ── Before a question ────────────────────────────────────────────────────────
export type PhoneOpeningProps = Common & { round: number; totalRounds: number; secondsLeft: number; since: number };
/** Before the first question the TV walks into the temple; the phone climbs along and counts 3, 2, 1. */
export function PhoneOpening({ round, totalRounds, secondsLeft, since, notice, good }: PhoneOpeningProps) {
  const t = useT();
  if (round !== 1) {
    return (
      <PhoneShell place="hall-night" look="sky" notice={notice} good={good}>
        <div className={css.intro}><p>{t("GET READY")}</p><h1>{roundTitle(t, round, totalRounds)}</h1><Rule /></div>
      </PhoneShell>
    );
  }
  const counting = secondsLeft > 0 && secondsLeft <= 3;
  return (
    <PhoneShell place="temple" journey="climb" since={since} mood={counting ? "wine" : "night"} notice={notice} good={good}>
      <div className={css.intro} data-counting={counting ? "" : undefined} data-climbing={counting ? undefined : ""}>
        {counting ? <strong key={secondsLeft} className={css.number} role="timer">{secondsLeft}</strong> : <><p>{t("THE TEMPLE OPENS")}</p><h1>{t("Look at the TV")}</h1><Rule /></>}
        <p className={css.under}>{counting ? t("Look at the TV") : t("{n} songs await", { n: totalRounds })}</p>
      </div>
    </PhoneShell>
  );
}
const Rule = () => <svg className={css.rule} viewBox="0 0 240 16" aria-hidden><path d="M0 8h96M144 8h96" /><path d="m120 1 4 5 5 2-5 2-4 5-4-5-5-2 5-2Z" fill="currentColor" stroke="none" /></svg>;

// ── The question ─────────────────────────────────────────────────────────────
/** The time left, as a ring that empties exactly in the time this round really has. */
function Dial({ startsAt, endsAt, left }: { startsAt: number; endsAt: number; left: number }) {
  const t = useT();
  const [elapsed] = useState(() => serverNow() - startsAt);
  return (
    <div className={css.dial} data-last={left <= 5 ? "" : undefined} role="timer" aria-label={t("{n} seconds left", { n: left })}>
      <svg viewBox="0 0 64 64" aria-hidden>
        <circle cx="32" cy="32" r="28" />
        <circle cx="32" cy="32" r="28" pathLength="1" style={{ animationDuration: `${Math.max(1, endsAt - startsAt)}ms`, animationDelay: `${-elapsed}ms` }} />
      </svg>
      <strong>{left}</strong>
    </div>
  );
}

const sizeOf = (texts: string[]) => { const most = Math.max(...texts.map((t) => t.length), 0); return most > 48 ? "small" : most > 26 ? "medium" : "large"; };

export type PhoneQuestionProps = Common & {
  round: number; totalRounds: number; question: string; options: string[];
  selected: string | null; secondsLeft: number; startsAt: number | null; endsAt: number | null; clockKnown: boolean;
  problem: string | null; onAnswer: (letter: string) => void;
};
export function PhoneQuestion({ round, totalRounds, question, options, selected, secondsLeft, startsAt, endsAt, clockKnown, problem, onAnswer, notice, good }: PhoneQuestionProps) {
  const t = useT();
  return (
    <PhoneShell
      place="hall-night" look="sky" notice={notice} good={good}
      header={<p className={css.chip}><strong>{roundTitle(t, round, totalRounds)}</strong><em>{t("of {n}", { n: totalRounds })}</em></p>}
    >
      <div className={css.question} data-locked={selected ? "" : undefined}>
        <div className={css.ask}>
          <h1 data-size={question.length > 60 ? "small" : undefined}>{question}</h1>
          {startsAt !== null && endsAt !== null && <Dial key={`${startsAt}${clockKnown}`} startsAt={startsAt} endsAt={endsAt} left={secondsLeft} />}
        </div>
        <p className={css.prompt} role="status" data-problem={problem && !selected ? "" : undefined}>
          {selected ? t("LOCKED IN") : problem ?? t("TAP YOUR ANSWER")}
        </p>
        <div className={css.options} data-size={sizeOf(options)}>
          {options.map((option, i) => (
            <button
              key={letterOf(i)} type="button" disabled={selected !== null} onClick={() => onAnswer(letterOf(i))}
              data-chosen={selected === letterOf(i) ? "" : undefined} style={{ "--colour": OPTION_COLORS[i] } as CSSProperties}
            >
              <b>{letterOf(i)}</b> <span>{option}</span>
              <svg viewBox="0 0 32 32" aria-hidden><path d="M9 15v-4a7 7 0 0 1 14 0v4M6 15h20v13H6z" /></svg>
            </button>
          ))}
        </div>
      </div>
    </PhoneShell>
  );
}

// ── The answer, and the judgment ─────────────────────────────────────────────
export type PhoneRevealProps = Common & {
  round: number; totalRounds: number; options: string[];
  /** This player's answer and the right one: a letter, or free text in very old songs. */
  mine: string | null; correct: string | null; gain: number;
  /** Why a right answer earned half (the Muse's Rule). */
  rule?: MusesRule | null;
  /** Whose library the song came from; null for the Grand Library. */
  library?: string | null;
  title: string | null; artist: string | null;
  vote: boolean | null; onVote: (worthy: boolean) => void;
};
export function PhoneReveal({ round, totalRounds, options, mine, correct, gain, rule = null, library = null, title, artist, vote, onVote, notice, good }: PhoneRevealProps) {
  const t = useT();
  const outcome = mine === null ? "none" : mine === correct ? "right" : "wrong";
  const index = (answer: string | null) => (answer && /^[A-D]$/.test(answer) ? answer.charCodeAt(0) - 65 : -1);
  const text = (answer: string | null) => options[index(answer)] ?? answer ?? "-";
  return (
    <PhoneShell
      place="hall-night" look="sky" mood={outcome === "right" ? "gold" : "silver"} notice={notice} good={good}
      header={<p className={css.chip}><strong>{roundTitle(t, round, totalRounds)}</strong><em>{t("of {n}", { n: totalRounds })}</em></p>}
    >
      <div className={css.reveal} data-outcome={outcome}>
        <div className={css.outcome}>
          {outcome === "right" ? (
            <>
              <div className={css.rays} aria-hidden />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={css.laurel} src="/olympus/phone/laurel.webp" alt="" />
              <h1>{t("CORRECT")}</h1>
              <p className={css.gain} aria-label={t("{n} points", { n: gain })}><strong>+<Count to={gain} /></strong><small>{t("POINTS")}</small></p>
              {rule && <p className={css.halved}><span>{rule === "contributed" ? t("Your contribution") : t("Your own question")} —</span> <span>{t("50% points")}</span></p>}
            </>
          ) : (
            <>
              <div className={css.embers}><PhoneFlame gold={false} /></div>
              <h1>{outcome === "none" ? t("TIME'S UP") : t("NOT QUITE")}</h1>
              <p className={css.given}>{outcome === "none" ? t("No answer this round") : <>{t("You answered")}{" "}<strong>{text(mine)}</strong></>}</p>
            </>
          )}
        </div>
        <Plate tone="gold" className={css.answer}>
          <p>{t("CORRECT ANSWER")}</p>
          <h2>{index(correct) >= 0 && <b>{correct}</b>} <span>{text(correct)}</span></h2>
          {title && <small>{title}{artist && ` · ${artist}`}</small>}
          {library && <small className={css.origin}>{rule === "contributed" ? t("From your library") : t("From the library of {name}", { name: library })}</small>}
        </Plate>
        <Plate tone="wine" className={css.judgment}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/olympus/phone/chalice.webp" alt="" data-full={vote === true ? "" : undefined} />
          <div className={css.verdict}>
            <h2>{t("WORTHY OF OLYMPUS?")}</h2>
            <p>{vote === null ? t("Should this song play in full?") : vote ? t("You filled the chalice") : t("The chalice stays empty")}</p>
          </div>
          {vote === null ? (
            <div className={css.scales}>
              <PhoneButton kind="stone" onClick={() => onVote(false)}>{t("NOT WORTHY")}</PhoneButton>
              <PhoneButton kind="wine" onClick={() => onVote(true)}>{t("WORTHY")}</PhoneButton>
            </div>
          ) : <p className={css.cast} role="status" data-worthy={vote ? "" : undefined}>{vote ? t("WORTHY ✓") : t("NOT WORTHY ✓")}</p>}
        </Plate>
      </div>
    </PhoneShell>
  );
}

// ── The gods have spoken ─────────────────────────────────────────────────────
export function PhoneWorthy({ title, artist, notice, good }: Common & { title: string | null; artist: string | null }) {
  const t = useT();
  return (
    <PhoneShell place="worthy" mood="wine" notice={notice} good={good}>
      <div className={css.worthy}>
        <div className={css.lintel}>{t("THE GODS HAVE SPOKEN")}</div>
        <div className={css.framed}>
          <h1>{t("WORTHY!")}</h1>
          {title && <p>{title}</p>}
          {artist && <small>{artist}</small>}
        </div>
        <div className={css.music} aria-hidden>
          <div className={css.strings}>{Array.from({ length: 25 }, (_, i) => <i key={i} style={{ "--i": i, "--h": 30 + 70 * Math.sin((Math.PI * (i + 0.5)) / 25), "--t": 0.9 + ((i * 7) % 9) / 10 } as CSSProperties} />)}</div>
          {[0, 1, 2, 3, 4].map((i) => (
            <svg key={i} viewBox="0 0 24 24" style={{ "--i": i, "--x": [12, 82, 30, 66, 48][i] } as CSSProperties}><path d={i % 2 ? "M9 18V5l11-2v13M9 18a3 2.5 0 1 1-6 0 3 2.5 0 0 1 6 0ZM20 16a3 2.5 0 1 1-6 0 3 2.5 0 0 1 6 0Z" : "M12 18V4c1 4 6 4 5 9M12 18a3.5 2.8 0 1 1-7 0 3.5 2.8 0 0 1 7 0Z"} /></svg>
          ))}
        </div>
        <Plate tone="wine" className={css.enjoy}>
          <h2>{t("Enjoy the show on the TV")}</h2>
          <p>{t("The whole song plays now. The next round starts by itself.")}</p>
        </Plate>
      </div>
    </PhoneShell>
  );
}

// ── The Hall of Champions ────────────────────────────────────────────────────
export type PhoneHallProps = Common & {
  /** How much of the TV's ceremony is over (phoneMarksFor), 0–6. The champion is named at 6. */
  told: number; players: number;
  /** Still in the room: a new game waits for these. */
  voters: number;
  /** This phone's player. */
  nickname: string;
  /** From 0; -1 if this player is not in the ranking. */
  place: number; score: number;
  champion: { nickname: string; score: number } | null;
  /** The champion has the same points as the second, and won by speed. */
  bySpeed: boolean;
  /** Only for a registered player. */
  music?: OwnSongs | null;
  again: boolean; votes: number; onAgain: () => void;
};
const PLACE_NAMES = ["CHAMPION", "SECOND PLACE", "THIRD PLACE"] as const, NUMERALS = ["I", "II", "III"];
const LEAVES = Array.from({ length: 16 }, (_, i) => i);

export function PhoneHall({ told, players, voters, nickname, place, score, champion, bySpeed, music, again, votes, onAgain, notice, good }: PhoneHallProps) {
  const t = useT();
  const crowned = told >= 6 && champion !== null;
  // The second and the third hear it from the TV first, then their own phone says it.
  const mineTold = crowned || (place === 1 && told >= 4) || (place === 2 && told >= 2);
  const won = place === 0;

  if (!crowned) {
    const stage = told >= 5 ? t("AND THE CHAMPION IS") : players > 1 && told >= 3 ? t("SECOND PLACE") : told >= 1 && players > 2 ? t("THIRD PLACE") : t("THE GAME IS OVER");
    return (
      <PhoneShell place="hall-night" notice={notice} good={good}>
        <div className={css.suspense} data-last={told >= 5 ? "" : undefined}>
          <p key={stage} className={css.stage} role="status">{stage}</p>
          <Plate className={css.own}>
            {mineTold ? <><p>{t("YOU TAKE")}</p><h1>{t(PLACE_NAMES[place])}</h1><small>{t.number(score)} {t("pts")}</small></> : <><h1>{t("Look at the TV")}</h1><p>{t("The gods are weighing every answer")}</p><Waiting /></>}
          </Plate>
        </div>
      </PhoneShell>
    );
  }
  // Only the winner's phone carries the champion's title; every other phone is about its own player.
  const name = won ? champion.nickname : nickname;
  const nearly = !won && place > 0 && score === champion.score;
  return (
    <PhoneShell place="hall" mood="gold" notice={notice} good={good}>
      <div className={css.hall} data-won={won ? "" : undefined}>
        <div className={css.leaves} aria-hidden>{LEAVES.map((i) => <i key={i} style={{ "--i": i, "--x": (i * 61) % 100, "--t": 7 + (i * 3) % 6 } as CSSProperties} />)}</div>
        <header className={css.champion}>
          <p>{won ? t("CHAMPION OF OLYMPUS") : PLACE_NAMES[place] ? t(PLACE_NAMES[place]) : t("THE GAME IS OVER")}</p>
          <h1 style={{ "--letters": Math.max(6, name.length) } as CSSProperties}>{name}</h1>
          {place >= 0 && <small><Count to={score} /> {t("pts")}{won && bySpeed && <em>{t("equal score, faster answers")}</em>}</small>}
        </header>
        <div className={css.closing}>
          <Plate tone={won ? "gold" : undefined} className={css.own}>
            <div className={css.medal} data-place={place + 1}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {place < 3 && <img src="/olympus/phone/laurel.webp" alt="" />}
              <strong>{NUMERALS[place] ?? (place >= 0 ? place + 1 : "–")}</strong>
            </div>
            <div>
              <p>{won ? t("THE GODS CROWN YOU") : t("YOUR PLACE")}</p>
              <h2>{won ? t("You are the champion!") : place < 0 ? t("Not in this game") : t("{n} of {all}", { n: place + 1, all: players })}</h2>
              <small>{won ? t("Olympus remembers this night") : <>{t.rich("{name} won with {points}", { name: champion.nickname, points: <span style={{ whiteSpace: "nowrap" }}>{t.number(champion.score)} {t("pts")}</span> })}{nearly && <em>{t("the same score, with faster answers")}</em>}</>}</small>
            </div>
          </Plate>
          {music && <PhoneMusic {...music} />}
          {again
            ? <p className={css.voted} role="status">{t("VOTED YES ✓")}<small>{t("{n} of {all} want another game", { n: votes, all: voters })}</small></p>
            : <PhoneButton onClick={onAgain}>{t("PLAY AGAIN")}</PhoneButton>}
          {!again && <p className={css.tally}>{votes === 0 ? t("A new game starts when everyone votes") : t("{n} of {all} want another game", { n: votes, all: voters })}</p>}
        </div>
      </div>
    </PhoneShell>
  );
}

// ── Standings ────────────────────────────────────────────────────────────────
/** An older kind of round; the database no longer makes it. */
export function PhoneStandings({ rows, notice, good }: Common & { rows: { id: string; nickname: string; score: number; gain: number; me: boolean }[] }) {
  const t = useT();
  return (
    <PhoneShell place="hall-night" look="sky" notice={notice} good={good}>
      <div className={css.standings}>
        <h1>{t("STANDINGS")}</h1>
        <ol>{rows.map((p, i) => <li key={p.id} data-me={p.me ? "" : undefined}><b>{i + 1}</b><span>{p.nickname}</span>{p.gain > 0 && <em>+{p.gain}</em>}<strong>{t.number(p.score)}</strong></li>)}</ol>
        <p>{t("Next round starting soon")}</p>
      </div>
    </PhoneShell>
  );
}
