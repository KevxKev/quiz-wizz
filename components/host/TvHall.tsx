"use client";

import { useContext, useEffect, useRef, useState, type CSSProperties } from "react";

import { ceremonyFor, HALL, hallRanking } from "@/components/olympus3d/layout";
import { serverNow } from "@/lib/server-clock";
import { usePassed } from "@/lib/use-passed";
import { useT } from "@/lib/language";

import { useFarewell } from "./farewell";
import { LOBBY, playSound, prepareSounds, setClipAudible } from "./stage-sounds";
import css from "./TvHall.module.css";
import { Crown, Points } from "./TvReveal";
import { TvWorldContext } from "./TvWorld";
import ui from "./TvWorld.module.css";

export type Finalist = {
  id: string;
  nickname: string;
  score: number;
  /** Average time of the right answers, which decides between equal scores. */
  averageMs?: number | null;
  /** Removed after the end: keeps the place, has no vote. */
  gone?: boolean;
  /** Voted to play again. */
  again: boolean;
};

export type TvHallProps = {
  /** Every player, best first: the game's own ranking, ties already decided. */
  ranking: Finalist[];
  /** When the last round ended, on the database clock. */
  startedAt: number | null;
  /** The ceremony is on and was not skipped. */
  onSkip?: () => void;
  onPlayAgain: () => void;
  onLobby: () => void;
};

const NO_MARKS = [4] as const;
const PAGE_SECONDS = 7;
const PLACES = [
  { name: "first", numeral: "I" },
  { name: "second", numeral: "II" },
  { name: "third", numeral: "III" },
] as const;

/** Drums as each block rises, and the fanfare; none of it after a refresh. */
function useCeremonySounds(startedAt: number | null, players: number, calm: boolean) {
  useEffect(() => { prepareSounds(); prepareSounds(LOBBY); setClipAudible(false); }, []);
  useEffect(() => {
    if (startedAt === null || players === 0) return;
    const { third, second, first } = ceremonyFor(players), passed = (serverNow() - startedAt) / 1000;
    const cues: [number, () => void][] = calm ? [] : [
      ...(players > 2 ? [[third.roll, () => playSound("podium")] as [number, () => void]] : []),
      ...(players > 1 ? [[second.roll, () => playSound("podium")] as [number, () => void]] : []),
      [first.roll, () => playSound("victory")],
    ];
    const timers = cues.filter(([at]) => at > passed).map(([at, play]) => window.setTimeout(play, (at - passed) * 1000));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [startedAt, players, calm]);
}

/** Shows a long ranking page by page. */
function usePage(pages: number) {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (pages < 2) return;
    const timer = window.setInterval(() => setTurn((n) => n + 1), PAGE_SECONDS * 1000);
    return () => window.clearInterval(timer);
  }, [pages]);
  return turn % pages;
}

/** The final results: the champion, the podium, everyone's place, and what comes next. */
export function TvHall({ ranking, startedAt, onSkip, onPlayAgain, onLobby }: TvHallProps) {
  const t = useT();
  const { scene, calm, board } = useContext(TvWorldContext);
  const screen = useRef<HTMLDivElement>(null);
  useFarewell(screen);
  const players = ranking.length;
  const passed = usePassed(calm ? null : startedAt, players ? ceremonyFor(players).marks : NO_MARKS);
  const done = calm ? 99 : passed;
  useCeremonySounds(startedAt, players, calm);

  const champion = ranking[0];
  const crowned = players ? done >= 6 : done >= 1;
  // Each block stands there without a name first.
  const risen = [done >= 5, done >= 3, done >= 1], told = [done >= 6, done >= 4, done >= 2];
  const waiting = done === 1 && players > 2 ? t("THIRD PLACE") : done === 3 && players > 1 ? t("SECOND PLACE") : done === 5 ? t("AND THE CHAMPION IS") : null;
  const voters = ranking.filter((p) => !p.gone);
  const votes = voters.filter((p) => p.again).length;
  const everyone = voters.length > 0 && votes === voters.length;
  const rival = ranking[1];
  const byTime = rival !== undefined && rival.score === champion.score && champion.averageMs != null && rival.averageMs != null && champion.averageMs < rival.averageMs;

  const { from, rows, row, pages, height } = hallRanking(players);
  const page = usePage(pages);
  const listed = ranking.slice(from).slice(page * rows, (page + 1) * rows);
  const stele = { "--top": HALL.stele.bottom - height, "--height": height, "--row": row, "--text": Math.min(23, row * 0.55) } as CSSProperties;
  const columns = players > 6 ? 2 : 1, voterRow = Math.min(42, (height - 176) / Math.ceil(players / columns));

  return (
    <div ref={screen} className={css.hall} data-scene={scene}>
      <div ref={board} className={css.board}>
        <header className={css.title} data-shown={crowned ? "" : undefined} data-nobody={players ? undefined : ""}>
          <p>{t("CHAMPION OF OLYMPUS")}</p>
          <h1 style={{ "--fit": Math.min(100, 1180 / Math.max(1, champion?.nickname.length ?? 9)) } as CSSProperties}>{champion?.nickname ?? t("NO WINNER")}</h1>
        </header>

        {scene === "flat" && champion && (
          <svg viewBox="0 0 200 200" className={css.wreath} data-shown={crowned ? "" : undefined} aria-hidden>
            {[-1, 1].map((side) => Array.from({ length: 11 }, (_, i) => {
              const a = 0.28 + i * 0.235, x = 100 + side * Math.sin(a) * 74, y = 100 + Math.cos(a) * 74, turn = (side * (90 - (a * 180) / Math.PI)) + side * 28;
              return <path key={`${side}${i}`} d="M0 15C-9 5-8-8 0-19 8-8 9 5 0 15Z" transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn.toFixed(1)})`} />;
            }))}
            <path d="M100 52c8 34 40 46 40 82a40 40 0 0 1-80 0c0-20 12-26 16-46 10 6 15 13 17 23 6-16 9-36 7-59Z" transform="translate(20 22) scale(.8)" />
          </svg>
        )}

        <ol className={css.podium} aria-label={t("Podium")}>
          {ranking.slice(0, 3).map((p, i) => (
            <li key={p.id} className={css[PLACES[i].name]} data-risen={risen[i] ? "" : undefined} data-shown={told[i] ? "" : undefined}>
              <span className={css.numeral} aria-label={t("Place {n}", { n: i + 1 })}>{PLACES[i].numeral}</span>
              <span className={css.name} style={{ "--letters": Math.max(8, p.nickname.length) } as CSSProperties}>{p.nickname}</span>
              <span className={css.points}><Points from={0} to={p.score} counting={told[i]} still={calm} className={css.number} />{" "}{t("pts")}</span>
              {i === 0 && byTime && <em>{t("equal score, faster answers")}</em>}
            </li>
          ))}
        </ol>

        {players > 0 && (
          <>
            <section className={`${css.stele} ${css.votes}`} data-shown={done >= 7 ? "" : undefined} style={stele} aria-label={t("Play-again votes")}>
              <h2>{t("ANOTHER GAME?")}</h2>
              <p className={css.count} data-all={everyone ? "" : undefined}><strong key={votes}>{votes}</strong> / {voters.length}</p>
              <p className={css.hint}>{everyone ? t("The gods are pleased") : t("Vote on your phone")}</p>
              <ul style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, "--row": voterRow, "--text": Math.min(22, voterRow * 0.6) } as CSSProperties}>
                {voters.slice(0, 40).map((p) => (
                  <li key={p.id} data-in={p.again ? "" : undefined}>
                    <svg viewBox="0 0 24 24" aria-label={p.again ? t("voted") : t("not yet")}><path d="M12 2c1 5 6 7 6 13a6 6 0 0 1-12 0c0-3 2-4 2.500-7 1.500 1 2.300 2 2.500 3.500C12 9 12.500 6 12 2Z" /></svg>
                    <span>{p.nickname}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className={`${css.stele} ${css.ranking}`} data-shown={done >= 7 ? "" : undefined} style={stele} aria-label={t("Final ranking")}>
              <h2>{t("FINAL RANKING")}{pages > 1 && <small>{page + 1} / {pages}</small>}</h2>
              <ol key={page}>
                {listed.map((p, i) => {
                  const place = from + page * rows + i;
                  return (
                    <li key={p.id} data-place={place + 1} style={{ "--i": i } as CSSProperties}>
                      <span className={css.rank}>{place === 0 ? <Crown /> : place + 1}</span>
                      <span className={css.name}>{p.nickname}</span>
                      <strong>{t.number(p.score)}</strong>
                    </li>
                  );
                })}
              </ol>
            </section>
          </>
        )}
      </div>

      {players > 0 && <p key={waiting} className={css.waiting} data-shown={waiting ? "" : undefined} data-last={done === 5 ? "" : undefined} aria-hidden={!waiting}>{waiting}</p>}

      {/* There from the first moment, whatever the ceremony is doing. */}
      <nav className={css.dock}>
        <button type="button" className={ui.primary} data-calling={everyone ? "" : undefined} onClick={onPlayAgain}>{t("PLAY AGAIN")}</button>
        <button type="button" className={css.menu} onClick={onLobby}>{t("BACK TO THE LOBBY")}</button>
      </nav>
      {onSkip && !calm && players > 0 && done < 7 && <button type="button" className={css.skip} onClick={onSkip}>{t("SKIP CEREMONY")}</button>}
    </div>
  );
}

const EXTRAS: Finalist[] = ["Zeus", "Hera", "Ares", "Hermes"].map((nickname, i) => ({ id: nickname, nickname, score: 400 - i * 50, again: i % 2 === 0 }));
const EMPTY_STAGE = { scene: "ready", calm: true, plates: null, signs: null, board: undefined, tablet: undefined } as const;
const nothing = () => {};

/** Draws the hall's text once, practically invisible, while the world loads (see TempleRehearsal). */
export function HallRehearsal() {
  const { scene } = useContext(TvWorldContext);
  if (scene !== "loading") return null;
  return (
    <TvWorldContext value={EMPTY_STAGE}>
      <div className={css.rehearsal} aria-hidden inert>
        <TvHall ranking={EXTRAS} startedAt={null} onPlayAgain={nothing} onLobby={nothing} />
      </div>
    </TvWorldContext>
  );
}
