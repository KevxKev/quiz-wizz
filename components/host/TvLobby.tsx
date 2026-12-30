"use client";

import { LyreMark } from "@/components/LyreMark";
import { Fragment, useContext, useEffect, useRef, useState, type CSSProperties } from "react";

import type { FlameState } from "@/components/olympus3d/Flames";
import { PLACES } from "@/components/olympus3d/layout";

import { useCameraPlace } from "@/lib/camera-place";
import { MAX_PLAYERS } from "@/lib/room";
import { useT } from "@/lib/language";
import type { Catalogue } from "@/types/game";

import { MusicPicker } from "./MusicPicker";
import { QrCode } from "./QrCode";
import { LOBBY, playSound, prepareSounds } from "./stage-sounds";
import css from "./TvLobby.module.css";
import { Frame, TvWorldContext } from "./TvWorld";
import ui from "./TvWorld.module.css";

const ROUND_CHOICES = [5, 12, 25, 50] as const;
export type RoundChoice = (typeof ROUND_CHOICES)[number];

export type TvLobbyPlayer = { id: string; nickname: string; is_ready?: boolean | null };

export type TvLobbyProps = {
  roomCode: string;
  /** Address players type, e.g. https://example.com/join */
  joinUrl: string;
  /** What the QR code opens: the join page with this room's code. */
  qrText: string;
  players: TvLobbyPlayer[];
  totalRounds: number;
  creatingRoom: boolean;
  /** Where the songs come from, and how many players bring their own. */
  catalogue?: Catalogue;
  libraries?: number;
  onCatalogue?: (catalogue: Catalogue) => void;
  /** The game has started: the lobby fades while the camera sets off. */
  leaving?: boolean;
  /** From the altar or the Hall of Champions, or from the main menu to a room that is there
      already ("far"): the lobby appears once the camera is on its way. After a game ("aerial")
      the camera first flies round Olympus, and the lobby waits until it has landed. */
  arriving?: boolean | "far" | "aerial";
  onCreateRoom: () => void;
  /** Back to the main menu, which closes the room; asked first. */
  onMenu?: () => void;
  onSelectRounds: (rounds: RoundChoice) => void;
  onStart: () => void;
};

/** What the lobby's flames and doorway show for these players. */
export function lobbyLight(players: TvLobbyPlayer[]): { flames: FlameState[]; power: number } {
  const ready = players.filter((p) => p.is_ready).length;
  return {
    flames: players.slice(0, PLACES).map((p) => (p.is_ready ? "ready" : "joined")),
    power: players.length === 0 ? 0 : ready === players.length ? 1 : (ready / players.length) * 0.45,
  };
}

/** Steps of a scale for the first, second … eighth player. */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16];
/** A string for whoever joins and a brighter one for whoever is ready. Whoever was there already
    when the lobby appeared makes no sound, and neither does the start of the game. */
function useLobbySounds(room: string, players: TvLobbyPlayer[], over: boolean) {
  useEffect(() => { if (room) prepareSounds(LOBBY); }, [room]);
  const known = useRef<{ room: string; ready: Map<string, boolean> } | null>(null);
  useEffect(() => {
    if (over) return;
    const before = known.current?.room === room ? known.current.ready : null;
    known.current = { room, ready: new Map(players.map((p) => [p.id, Boolean(p.is_ready)])) };
    if (!before || !room) return;
    const readyNow = players.filter((p) => p.is_ready).length;
    if (players.some((p) => p.is_ready && !before.get(p.id))) playSound("ready", SCALE[Math.min(readyNow, SCALE.length) - 1]);
    else if (players.some((p) => !before.has(p.id))) playSound("join", SCALE[Math.min(players.length, SCALE.length) - 1]);
  }, [room, players, over]);
}

/** Longer than the flight takes: whatever happens to it, the lobby appears. */
const LANDED_AT_LAST = 24_000;
/** False while the camera still flies round Olympus. */
function useLanded(aerial: boolean) {
  const { scene, calm } = useContext(TvWorldContext), at = useCameraPlace();
  const [landed, setLanded] = useState(!aerial);
  if (!landed && (at === "lobby" || calm || scene === "flat")) setLanded(true);
  useEffect(() => {
    if (landed) return;
    const timer = window.setTimeout(() => setLanded(true), LANDED_AT_LAST);
    return () => window.clearTimeout(timer);
  }, [landed]);
  return landed;
}

export function TvLobby({ roomCode, joinUrl, qrText, players, totalRounds, creatingRoom, catalogue = "divine", libraries = 0, onCatalogue, leaving = false, arriving = false, onCreateRoom, onMenu, onSelectRounds, onStart }: TvLobbyProps) {
  const t = useT();
  const { scene, plates } = useContext(TvWorldContext);
  useLobbySounds(roomCode, players, leaving);
  const landed = useLanded(arriving === "aerial");
  const seated = players.slice(0, PLACES);
  const readyCount = players.filter((p) => p.is_ready).length;
  const everyoneReady = players.length > 0 && readyCount === players.length;
  // Nobody is left behind by one stray click: while someone is not ready, START GAME asks once more.
  const [asking, setAsking] = useState(false);
  const waitingFor = players.length - readyCount, unsure = asking && waitingFor > 0;
  useEffect(() => {
    if (!asking) return;
    const timer = window.setTimeout(() => setAsking(false), 6000);
    return () => window.clearTimeout(timer);
  }, [asking]);
  const start = () => { if (waitingFor > 0 && !asking) setAsking(true); else { setAsking(false); onStart(); } };
  const shortUrl = joinUrl.replace(/^https?:\/\//, "");

  return (
    <>
    {/* Any click or key takes the camera to the lobby; the button says so. */}
    {arriving === "aerial" && <button type="button" className={css.skip} data-gone={landed ? "" : undefined} inert={landed}>{t("SKIP")}</button>}
    <div className={css.stage} data-scene={scene} data-leaving={leaving ? "" : undefined} data-away={landed ? undefined : ""} data-arriving={arriving && arriving !== "aerial" ? (arriving === "far" ? "far" : "") : undefined} inert={leaving || !landed}>
      <div className={css.scrim} aria-hidden />

      {/* ── Left: who we are and how to join ── */}
      <section className={css.join}>
        <header className={css.logo}>
          <LyreMark className={css.mark} />
          <h1>
            <span>OLYMPUS</span> <span>NIGHT</span>
          </h1>
          <p>{t("THE MUSIC QUIZ OF THE GODS")}</p>
        </header>

        <Frame className={css.codeFrame}>
          <p className={css.label}>{t("ROOM CODE")}</p>
          <div key={roomCode} className={css.code} style={{ "--wide": roomCode.match(/[MWQ]/g)?.length ?? 0 } as CSSProperties}>{roomCode}</div>
        </Frame>
        <div className={css.scan}>
          <div className={css.qr}>
            <QrCode text={qrText} label={t("QR code for room {code}", { code: roomCode })} />
          </div>
          <div className={css.how}>
            <strong>{t("Scan to join")}</strong>
            <span>{t("or type this address")}</span>
            <em>{shortUrl.split(/(?=[./])/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>)}</em>
          </div>
        </div>
        <div className={css.ways}>
          <button type="button" className={css.quiet} onClick={onCreateRoom} disabled={creatingRoom}>
            {creatingRoom ? t("SUMMONING") : t("NEW ROOM")}
          </button>
          {onMenu && <button type="button" className={css.quiet} onClick={onMenu}>{t("MAIN MENU")}</button>}
        </div>
      </section>

      {/* ── In the world: one nameplate per lit brazier ── */}
      <ul className={css.plates} aria-label={t("Players")}>
        {seated.map((p, i) => (
          <li key={p.id} ref={(el) => { if (plates) plates.current[i] = el; }} className={css.plate} data-ready={p.is_ready ? "" : undefined}>
            <span className={css.name}>{p.nickname}</span>
            <span className={css.state}>{p.is_ready ? t("READY ✓") : t("NOT READY")}</span>
          </li>
        ))}
      </ul>

      {/* ── Bottom: the state of the room and the start ── */}
      <section className={css.dock}>
        <Frame className={css.dockFrame}>
          <div className={css.count}>
            <strong>{players.length} / {MAX_PLAYERS}</strong>
            <span>{players.length === 0 ? t("Scan the code to light a flame") : unsure ? t("Not ready yet: {n}", { n: waitingFor }) : t("{n} of {all} ready", { n: readyCount, all: players.length })}</span>
          </div>
          <div className={css.rounds} role="group" aria-label={t("Rounds")}>
            <span className={css.label}>{t("ROUNDS")}</span>
            {ROUND_CHOICES.map((n) => (
              <button key={n} type="button" aria-pressed={totalRounds === n} onClick={() => onSelectRounds(n)}>{n}</button>
            ))}
          </div>
          <button type="button" className={ui.primary} data-calling={everyoneReady ? "" : undefined} onClick={start}>{unsure ? t("START ANYWAY") : t("START GAME")}</button>
        </Frame>
      </section>
      {onCatalogue && <MusicPicker className={css.music} catalogue={catalogue} libraries={libraries} onChoose={onCatalogue} />}
    </div>
    </>
  );
}
