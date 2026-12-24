"use client";

import { LyreMark } from "@/components/LyreMark";
import { useContext, type CSSProperties } from "react";

import type { FlameState } from "@/components/olympus3d/Flames";
import { PLACES } from "@/components/olympus3d/layout";

import { MAX_PLAYERS } from "@/lib/room";

import { QrCode } from "./QrCode";
import css from "./TvLobby.module.css";
import { Frame, TvWorldContext } from "./TvWorld";
import ui from "./TvWorld.module.css";

const ROUND_CHOICES = [5, 25, 50] as const;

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
  /** The game has started: the lobby fades while the camera sets off. */
  leaving?: boolean;
  /** From the altar or the Hall of Champions, or from the main menu to a room that is there
      already ("far"): the lobby appears once the camera is on its way. */
  arriving?: boolean | "far";
  onCreateRoom: () => void;
  /** Back to the main menu; the room stays open. */
  onMenu?: () => void;
  onSelectRounds: (rounds: 5 | 25 | 50) => void;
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

export function TvLobby({ roomCode, joinUrl, qrText, players, totalRounds, creatingRoom, leaving = false, arriving = false, onCreateRoom, onMenu, onSelectRounds, onStart }: TvLobbyProps) {
  const { scene, plates } = useContext(TvWorldContext);
  const seated = players.slice(0, PLACES);
  const extra = players.slice(PLACES);
  const readyCount = players.filter((p) => p.is_ready).length;
  const everyoneReady = players.length > 0 && readyCount === players.length;
  const shortUrl = joinUrl.replace(/^https?:\/\//, "");

  return (
    <div className={css.stage} data-scene={scene} data-leaving={leaving ? "" : undefined} data-arriving={arriving ? (arriving === "far" ? "far" : "") : undefined} inert={leaving}>
      <div className={css.scrim} aria-hidden />

      {/* ── Left: who we are and how to join ── */}
      <section className={css.join}>
        <header className={css.logo}>
          <LyreMark className={css.mark} />
          <h1>
            <span>OLYMPUS</span> <span>NIGHT</span>
          </h1>
          <p>THE MUSIC QUIZ OF THE GODS</p>
        </header>

        <Frame className={css.codeFrame}>
          <p className={css.label}>ROOM CODE</p>
          <div key={roomCode} className={css.code} style={{ "--wide": roomCode.match(/[MWQ]/g)?.length ?? 0 } as CSSProperties}>{roomCode}</div>
        </Frame>
        <div className={css.scan}>
          <div className={css.qr}>
            <QrCode text={qrText} label={`QR code for room ${roomCode}`} />
          </div>
          <div className={css.how}>
            <strong>Scan to join</strong>
            <span>or type this address</span>
            <em>{shortUrl}</em>
          </div>
        </div>
        <div className={css.ways}>
          <button type="button" className={css.quiet} onClick={onCreateRoom} disabled={creatingRoom}>
            {creatingRoom ? "SUMMONING" : "NEW ROOM"}
          </button>
          {onMenu && <button type="button" className={css.quiet} onClick={onMenu}>MAIN MENU</button>}
        </div>
      </section>

      {/* ── In the world: one nameplate per lit brazier ── */}
      <ul className={css.plates} aria-label="Players">
        {seated.map((p, i) => (
          <li key={p.id} ref={(el) => { if (plates) plates.current[i] = el; }} className={css.plate} data-ready={p.is_ready ? "" : undefined}>
            <span className={css.name}>{p.nickname}</span>
            <span className={css.state}>{p.is_ready ? "READY ✓" : "NOT READY"}</span>
          </li>
        ))}
      </ul>

      {/* ── Bottom: the state of the room and the start ── */}
      <section className={css.dock}>
        {extra.length > 0 && (
          <ul className={css.extra} aria-label="More players">
            {extra.map((p) => (
              <li key={p.id} data-ready={p.is_ready ? "" : undefined}>{p.nickname}{p.is_ready ? " ✓" : ""}</li>
            ))}
          </ul>
        )}
        <Frame className={css.dockFrame}>
          <div className={css.count}>
            <strong>{players.length} / {MAX_PLAYERS}</strong>
            <span>{players.length === 0 ? "Scan the code to light a flame" : `${readyCount} of ${players.length} ready`}</span>
          </div>
          <div className={css.rounds} role="group" aria-label="Rounds">
            <span className={css.label}>ROUNDS</span>
            {ROUND_CHOICES.map((n) => (
              <button key={n} type="button" aria-pressed={totalRounds === n} onClick={() => onSelectRounds(n)}>{n}</button>
            ))}
          </div>
          <button type="button" className={ui.primary} data-calling={everyoneReady ? "" : undefined} onClick={onStart}>START GAME</button>
        </Frame>
      </section>
    </div>
  );
}
