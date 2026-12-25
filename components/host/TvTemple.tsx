"use client";

import { useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { OPTION_COLORS } from "@/components/olympus";
import { FRAMINGS, OPENING, WORTHY, type Framing } from "@/components/olympus3d/layout";
import { serverNow } from "@/lib/server-clock";
import { usePassed } from "@/lib/use-passed";
import { useT } from "@/lib/language";
import type { PlaybackMode } from "@/types/game";

import { useFarewell } from "./farewell";
import { Grapes } from "./Grapes";
import { playSound, prepareSounds, setClipAudible } from "./stage-sounds";
import type { Standing } from "./standings";
import { Chalice, GodsHaveSpoken, Standings, type Vote } from "./TvReveal";
import css from "./TvTemple.module.css";
import { TvWorldContext } from "./TvWorld";

/** opening: the walk into the temple, once per game. intro: the short pause before each
    later round. question: the clip plays and phones can answer. reveal: the right answer and the
    standings. worthy: the gods have spoken, the whole song plays. */
export type TemplePhase = "opening" | "intro" | "question" | "reveal" | "worthy";

export type TempleReveal = {
  /** Which option (0–3) is right; null if the song has no valid answer stored. */
  correct: number | null;
  title: string | null;
  artist: string | null;
  /** Whose library the song came from; null or missing for the Grand Library. */
  library?: string | null;
  standings: Standing[];
  /** One per player, in joining order. */
  votes: Vote[];
};

export type TvTempleProps = {
  phase: TemplePhase;
  /** When this phase began, on the database clock. */
  startedAt: number | null;
  /** When it ends, on the database clock. */
  endsAt?: number | null;
  secondsLeft: number;
  /** Full length of this phase's countdown. */
  totalSeconds: number;
  roundNumber: number;
  totalRounds: number;
  roomCode: string;
  question: string;
  options: string[];
  mode: PlaybackMode;
  players: { id: string; nickname: string; answered: boolean }[];
  /** Needed from the reveal on; the page does not know the answer before. */
  reveal?: TempleReveal | null;
  /** The clip is really running. */
  playing: boolean;
  /** And YouTube's own buttons are gone from it, so its picture may be shown. */
  pictureOn: boolean;
  /** Something went wrong with the video; shown in its place. */
  problem?: string | null;
  /** The video player. It stays invisible until `pictureOn`, and always when a round is sound only. */
  children: ReactNode;
  onSkip: () => void;
};

const MODES: Record<PlaybackMode, { title: string; note: string }> = {
  "audio-video": { title: "WATCH & LISTEN", note: "Picture and sound" },
  "audio-only": { title: "LISTEN", note: "Sound only" },
  "video-only": { title: "WATCH", note: "Picture only, no sound" },
};

function ModeMark({ mode }: { mode: PlaybackMode }) {
  return (
    <svg viewBox="0 0 64 28" aria-hidden className={css.modeMark}>
      <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        {mode !== "audio-only" && (
          <g transform={mode === "video-only" ? "translate(16 0)" : undefined}>
            <path d="M2 14c7-12 21-12 28 0-7 12-21 12-28 0Z" />
            <circle cx="16" cy="14" r="4.4" fill="currentColor" stroke="none" />
          </g>
        )}
        {mode !== "video-only" && (
          <g transform={mode === "audio-only" ? "translate(-18 0)" : undefined}>
            <path d="M40 10.5h4.5L51 5v18l-6.5-5.500H40Z" fill="currentColor" />
            <path d="M55 10c2.2 2.6 2.2 5.4 0 8M58.5 6.500c4.3 5 4.3 10 0 15" />
          </g>
        )}
      </g>
    </svg>
  );
}

const LARGE_NAMES_THAT_FIT = 7;
const NAMES_THAT_FIT = 10;
const NOBODY: Standing[] = [];
const RING = 2 * Math.PI * 86;

/** Seconds into the reveal: the answer lights up, points are added, players change places. */
const REVEAL_STEPS = [0.12, 2.0, 3.2] as const;
const WORTHY_STEPS = [WORTHY.party, WORTHY.party + WORTHY.approach * 0.6] as const;
const NO_STEPS = [] as const;
/** The picture and the song sink away just before the round is over. */
const ENDING_MS = 550;
function useEnding(phase: TemplePhase, endsAt: number | null) {
  const closes = (phase === "reveal" || phase === "worthy") && endsAt !== null ? endsAt : null;
  const [ended, setEnded] = useState<number | null>(null);
  useEffect(() => {
    if (closes === null) return;
    const timer = window.setTimeout(() => setEnded(closes), Math.max(0, closes - serverNow() - ENDING_MS));
    return () => window.clearTimeout(timer);
  }, [closes]);
  return closes !== null && ended === closes;
}

/** Each further vote sounds higher: the first notes of a D major scale. */
const VOTE_NOTES = [0, 2, 4, 7, 9, 12];

/** Without 3D, the page moves its board itself. */
const place = ({ zoom, x, y }: Framing) => `scale(${zoom}) translate(calc(${800 - x} * var(--u)), calc(${450 - y} * var(--u)))`;

/** Plays each effect at its moment, once, and never after a refresh in the middle of a phase. */
function useStageSounds(phase: TemplePhase, startedAt: number | null, countdown: number, votes: number, overtaking: boolean, clipAudible: boolean) {
  useEffect(() => prepareSounds(), []);
  useEffect(() => setClipAudible(clipAudible), [clipAudible]);
  useEffect(() => {
    if (startedAt === null || serverNow() - startedAt > 1200) return;
    if (phase === "opening") playSound("start");
    if (phase === "reveal") playSound("reveal");
    if (phase === "worthy") playSound("worthy");
  }, [phase, startedAt]);
  // Three, two, one: the last beat has faded before the clip begins.
  useEffect(() => { if (countdown > 0) playSound("count", [7, 4, 0][countdown - 1]); }, [countdown]);
  const counted = useRef<number | null>(null);
  useEffect(() => {
    if (phase === "reveal" && counted.current !== null && votes > counted.current) playSound("vote", VOTE_NOTES[Math.min(votes, VOTE_NOTES.length) - 1]);
    counted.current = phase === "reveal" ? votes : null;
  }, [phase, votes]);
  useEffect(() => { if (overtaking) playSound("rise"); }, [overtaking]);
}

export function TvTemple({ phase, startedAt, endsAt = null, secondsLeft, totalSeconds, roundNumber, totalRounds, roomCode, question, options, mode, players, reveal = null, playing, pictureOn, problem, children, onSkip }: TvTempleProps) {
  const t = useT();
  const { scene, calm, board, tablet } = useContext(TvWorldContext);
  const asking = phase === "question", revealing = phase === "reveal" && reveal !== null, worthy = phase === "worthy";
  const screen = useRef<HTMLDivElement>(null);
  useFarewell(screen);
  const ending = useEnding(phase, endsAt);
  // While the next round is announced, what the last one showed is still leaving.
  const [kept, setKept] = useState<{ reveal: TempleReveal; roundNumber: number; options: string[]; title: string } | null>(null);
  const song = [reveal?.title, reveal?.artist].filter(Boolean).join(" · ");
  if (reveal && kept?.reveal !== reveal) setKept({ reveal, roundNumber, options, title: song || question });
  const leaves = phase === "intro" && kept !== null && kept.roundNumber === roundNumber - 1 && !calm;
  const [announced, setAnnounced] = useState(0);
  if (phase === "intro" && announced !== roundNumber) setAnnounced(roundNumber);
  const past = leaves ? kept.reveal : reveal, shownOptions = leaves ? kept.options : options;
  const passed = usePassed(startedAt, phase === "reveal" ? REVEAL_STEPS : worthy ? WORTHY_STEPS : NO_STEPS);
  const judged = leaves || (revealing && (calm || passed >= 1));
  const step = !revealing ? 2 : calm ? 2 : passed >= 3 ? 2 : passed >= 2 ? 1 : 0;
  const film = worthy && passed >= 1;
  const votes = reveal?.votes.filter((v) => v === true).length ?? 0;
  const overtaking = step === 2 && !calm && (reveal?.standings.some((p) => p.rank < p.was && p.before > 0) ?? false);
  const answered = players.filter((p) => p.answered).length;
  const last = asking && secondsLeft <= 5;
  const counting = phase === "opening" && secondsLeft <= OPENING.countdown;
  // Appears once the doorway's light has faded, and leaves before the numbers.
  const titled = phase === "opening" && !counting && secondsLeft <= OPENING.countdown + 3;
  const showsPicture = pictureOn && (revealing || worthy || (asking && mode !== "audio-only"));
  useStageSounds(phase, startedAt, counting && secondsLeft <= 3 ? secondsLeft : 0, votes, overtaking, playing);
  const flat = scene === "ready" ? undefined : place(FRAMINGS[revealing ? "reveal" : film ? "film" : "question"]);

  return (
    <div ref={screen} className={css.temple} data-scene={scene} data-phase={phase} data-leaves={leaves ? "" : undefined} data-ending={ending ? "" : undefined} data-arrived={asking || revealing || phase === "intro" || counting ? "" : undefined} data-film={film ? "" : undefined}>
      <div ref={board} className={css.board} style={flat ? { transform: flat } : undefined}>
        {/* ── The great frame. The player keeps its place in every phase, so it can load early. ── */}
        <div className={css.picture}>
          <div className={css.video} data-video data-on={showsPicture ? "" : undefined}>
            <div className={css.crop}>{children}</div>
          </div>
          {/* The next round, in a golden ring; it opens for the picture. */}
          {(phase === "intro" || (asking && announced === roundNumber && !calm)) && (
            <div className={css.words}>
              <div className={css.round} data-gone={asking && (showsPicture || problem || mode === "audio-only") ? "" : undefined} aria-hidden={asking}>
                <svg viewBox="0 0 400 400" aria-hidden>
                  <circle cx="200" cy="200" r="186" /><circle cx="200" cy="200" r="158" />
                  {Array.from({ length: 24 }, (_, i) => <path key={i} d="M191 30v-13h18v13h-12v-7h6" transform={`rotate(${i * 15} 200 200)`} />)}
                </svg>
                <span>{t("ROUND")}</span><strong>{roundNumber}</strong>
              </div>
            </div>
          )}
          {!showsPicture && (
            <div className={css.words} aria-live="polite">
              {phase === "opening" && !counting && <strong className={`${css.number} ${css.unseen}`} aria-hidden>321</strong>}
              {counting && secondsLeft > 0 && <strong key={secondsLeft} className={css.number}>{secondsLeft}</strong>}
              {(revealing || worthy) && (
                <div className={css.song}>
                  <strong>{reveal?.title ?? question}</strong>
                  {reveal?.artist && <span>{reveal.artist}</span>}
                  {problem && <em>{t.any(problem)}</em>}
                </div>
              )}
              {asking && problem && <p className={css.problem}>{t.any(problem)}</p>}
              {asking && !problem && mode === "audio-only" && <p className={css.listen}>{t("LISTEN")}</p>}
            </div>
          )}
        </div>

        {/* ── Inscriptions ── */}
        <p className={`${css.corner} ${css.roundPlate}`}>{t.rich("ROUND {n} OF {all}", { n: <strong>{roundNumber}</strong>, all: totalRounds })}</p>
        <p className={`${css.corner} ${css.roomPlate}`}>{t("ROOM")}{" "}<strong>{roomCode}</strong></p>

        <h1 className={css.question} data-long={(revealing ? song || question : question).length > 52 ? "" : undefined}>{asking ? question : revealing ? song || question : worthy ? t("THE GODS HAVE SPOKEN") : leaves ? kept.title : ""}</h1>

        {/* On the ledge under the picture, never in front of it. */}
        {(revealing || leaves) && past?.library && <p className={css.library} data-shown={judged && !leaves ? "" : undefined}>{t("From the library of")}{" "}<strong>{past.library}</strong></p>}

        <ol className={css.answers}>
          {[0, 1, 2, 3].map((i) => {
            const text = shownOptions[i] ?? "", told = asking || revealing || leaves;
            const verdict = !judged || !past || past.correct === null ? undefined : i === past.correct ? "right" : "wrong";
            return (
              <li key={i} data-empty={told && text ? undefined : ""} data-verdict={verdict} data-size={text.length > 62 ? "small" : text.length > 34 ? "medium" : undefined} style={{ "--colour": OPTION_COLORS[i], "--i": i } as CSSProperties}>
                {told && text && (
                  <>
                    <b>{String.fromCharCode(65 + i)}</b>
                    <span>{text}</span>
                    {verdict === "right" && <svg viewBox="0 0 24 24" className={css.laurelled} role="img" aria-label={t("right answer")}><path d="M4 12.500 9.500 18 20 6" /></svg>}
                  </>
                )}
              </li>
            );
          })}
        </ol>

        {/* ── Left stele: who has answered, then the Worthy vote ── */}
        {(revealing || leaves) && past && (
          <section key="votes" className={`${css.stele} ${css.left}`} data-gone={leaves ? "" : undefined} aria-label={t("Worthy votes")}>
            <Chalice votes={past.votes} secondsLeft={leaves ? 0 : secondsLeft} totalSeconds={totalSeconds} next={roundNumber >= totalRounds ? t("RESULTS IN") : t("NEXT IN")} />
          </section>
        )}
        {phase !== "worthy" && <section key="answered" className={`${css.stele} ${css.left}`} data-gone={revealing || leaves ? "" : undefined} aria-hidden={revealing} aria-label={t("Answers received")}>
          <h2>{t("ANSWERED")}</h2>
          <p className={css.tally}><strong key={answered}>{answered}</strong> / {players.length}</p>
          <ul data-many={players.length > NAMES_THAT_FIT ? "" : undefined} data-tight={players.length > LARGE_NAMES_THAT_FIT ? "" : undefined}>
            {players.slice(0, 30).map((p) => (
              <li key={p.id} data-in={p.answered ? "" : undefined}>
                <Grapes />
                <span>{players.length > NAMES_THAT_FIT ? p.nickname.slice(0, 2) : p.nickname}</span>
              </li>
            ))}
          </ul>
        </section>}

        {/* ── Right stele: time ── */}
        <section className={`${css.stele} ${css.right}`} data-last={last ? "" : undefined} data-gone={revealing || leaves ? "" : undefined} aria-label={t("Time left")}>
          <h2>{t("TIME")}</h2>
          <div className={css.dial}>
            <svg viewBox="0 0 200 200" aria-hidden>
              {Array.from({ length: 12 }, (_, i) => <path key={i} d="M100 25v7" transform={`rotate(${i * 30} 100 100)`} className={css.tick} />)}
              <circle cx="100" cy="100" r="86" className={css.track} />
              <circle cx="100" cy="100" r="86" className={css.time} strokeDasharray={RING} strokeDashoffset={asking ? RING * (1 - Math.min(1, secondsLeft / Math.max(1, totalSeconds))) : 0} transform="rotate(-90 100 100)" />
            </svg>
            <strong>{asking ? secondsLeft : ""}</strong>
          </div>
          <div className={css.mode} data-shown={asking ? "" : undefined}>
            <ModeMark mode={mode} />
            <strong>{t.any(MODES[mode].title)}</strong>
            <span>{t.any(MODES[mode].note)}</span>
          </div>
        </section>

        <Standings key={`standings-${reveal ? roundNumber : kept?.roundNumber}`} ref={tablet} standings={(reveal ?? kept?.reveal)?.standings ?? NOBODY} step={step} shown={revealing} still={calm} />
      </div>

      {worthy && <GodsHaveSpoken leaving={film} />}
      {worthy && <p className={css.playing} data-shown={passed >= 2 ? "" : undefined}><span>{t("NOW PLAYING")}</span>{song || question}</p>}

      {/* There from the start, practically invisible: a browser needs a moment to draw this
          kind of text for the first time, and that must not interrupt the camera. */}
      {phase === "opening" && !counting && (
        <div className={css.title} data-shown={titled ? "" : undefined} aria-hidden={!titled}>
          <span>{t("WELCOME TO")}</span>
          <h1>{t("THE TEMPLE OF DIONYSUS")}</h1>
          <span>{t("{n} ROUNDS", { n: totalRounds })}</span>
        </div>
      )}

      {phase !== "intro" && (
        <button type="button" className={css.skip} data-strong={worthy ? "" : undefined} onClick={onSkip}>{{ opening: t("SKIP INTRO"), question: t("SKIP TO ANSWER"), reveal: t("SKIP"), worthy: t("CONTINUE") }[phase]}</button>
      )}
    </div>
  );
}

// ── Rehearsal ───────────────────────────────────────────────────────────────
const EXTRAS: Standing[] = (["right", "wrong", "none"] as const).map((answer, i) => ({
  id: answer, nickname: ["Zeus", "Hera", "The long name"][i], before: 100, score: i === 0 ? 250 : 100, gain: i === 0 ? 150 : 0, answer, was: (i + 1) % 3, rank: i,
}));
const EMPTY_STAGE = { scene: "ready", calm: true, plates: null, signs: null, board: undefined, tablet: undefined } as const;
const nothing = () => {};

/** Draws the reveal and the celebration once, practically invisible, while the world is still
    loading. The browser needs a moment to draw such pieces for the first time; without this,
    the first reveal of the evening would stutter. */
export function TempleRehearsal({ only }: { only?: "reveal" | "worthy" }) {
  const { scene } = useContext(TvWorldContext);
  if (scene !== "loading") return null;
  return (
    <TvWorldContext value={EMPTY_STAGE}>
      {(["reveal", "worthy"] as const).filter((phase) => !only || phase === only).map((phase) => (
        <div key={phase} className={css.rehearsal} aria-hidden inert>
          <TvTemple phase={phase} startedAt={null} secondsLeft={9} totalSeconds={15} roundNumber={2} totalRounds={5} roomCode="ABCDE" question="?" options={["A", "B", "C", "D"]} mode="audio-video" players={[]} reveal={{ correct: 1, title: "Song", artist: "Artist", standings: EXTRAS, votes: [true, false, null] }} playing pictureOn onSkip={nothing}>{null}</TvTemple>
        </div>
      ))}
    </TvWorldContext>
  );
}
