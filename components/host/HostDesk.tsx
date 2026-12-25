"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import type { ReturnRequest } from "@/lib/game-state";
import { useT } from "@/lib/language";
import type { RoomPlayer } from "@/types/game";

import css from "./HostDesk.module.css";
import { HostSettings } from "./HostSettings";
import { Frame } from "./TvWorld";
import ui from "./TvWorld.module.css";

/** What the host is being asked at the moment. */
export type Asking = { kind: "players" } | { kind: "remove"; id: string } | { kind: "new-room" } | { kind: "menu" } | null;

export type HostDeskProps = {
  /** Where the world is, so that the desk never covers the question, the video or the room code. */
  place: "lobby" | "temple" | "hall";
  players: RoomPlayer[];
  requests: ReturnRequest[];
  roomCode: string;
  offline: boolean;
  message: string;
  asking: Asking;
  onAsk: (asking: Asking) => void;
  onRemove: (roomPlayerId: string) => void;
  onReturn: (requestId: string, allow: boolean) => void;
  onNewRoom: () => void;
  onMenu: () => void;
};

/** A question that wants an answer first. Escape and the first button leave everything as it is. */
function Question({ title, children, no, yes, onNo, onYes }: { title: string; children: ReactNode; no: string; yes: string; onNo: () => void; onYes: () => void }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [answered, setAnswered] = useState(false);
  useEffect(() => { box.current?.querySelector("button")?.focus(); }, []);
  return (
    <div ref={box} className={css.question} role="alertdialog" aria-modal="true" aria-labelledby={id}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const [first, last] = box.current!.querySelectorAll("button"); // the focus stays between the two
        event.preventDefault();
        (document.activeElement === first ? last : first).focus();
      }}>
      <Frame className={css.box}>
        <h2 id={id}>{title}</h2>
        {children}
        <div className={css.choice}>
          <button type="button" className={ui.primary} onClick={onNo}>{no}</button>
          <button type="button" className={css.serious} disabled={answered} onClick={() => { setAnswered(true); onYes(); }}>{yes}</button>
        </div>
      </Frame>
    </div>
  );
}

/** Tells about a lost connection only once it has lasted, and briefly when it is back. */
function useConnection(offline: boolean) {
  const [told, setTold] = useState<"" | "lost" | "back">("");
  useEffect(() => {
    const timer = window.setTimeout(() => setTold((now) => (offline ? "lost" : now === "lost" ? "back" : "")), offline ? 1500 : 0);
    const later = offline ? undefined : window.setTimeout(() => setTold(""), 3000);
    return () => { window.clearTimeout(timer); window.clearTimeout(later); };
  }, [offline]);
  return told;
}

/** The host's own controls, out of the way of the show: who is in the room, who wants to come
    back, and anything that has to be confirmed. */
export function HostDesk({ place, players, requests, roomCode, offline, message, asking, onAsk, onRemove, onReturn, onNewRoom, onMenu }: HostDeskProps) {
  const t = useT();
  const connection = useConnection(offline);
  const removing = asking?.kind === "remove" ? players.find((p) => p.id === asking.id) : undefined;
  const open = asking?.kind === "players";
  const request = requests[0];
  const note = connection === "lost" ? "Connection lost. The game continues as soon as it returns." : message || (connection === "back" ? "Connected again" : "");

  useEffect(() => {
    if (!asking) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") onAsk(null); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [asking, onAsk]);

  return (
    <div className={css.desk} data-place={place}>
      {players.length > 0 && !open && (
        <button type="button" className={css.open} onClick={() => onAsk({ kind: "players" })}>{t("PLAYERS")}</button>
      )}

      {open && (
        <aside className={css.drawer} aria-label={t("Players in this room")}>
          <header>
            <h2>{t("PLAYERS")}{" "}<small>{players.length}</small></h2>
            <button type="button" autoFocus onClick={() => onAsk(null)}>{t("CLOSE")}</button>
          </header>
          <ul>
            {players.map((p) => (
              <li key={p.id}>
                <span>{p.nickname}</span>
                <button type="button" aria-label={t("Remove {name}", { name: p.nickname })} onClick={() => onAsk({ kind: "remove", id: p.id })}>{t("REMOVE")}</button>
              </li>
            ))}
          </ul>
          <HostSettings className={css.graphics} />
        </aside>
      )}

      {request && !asking && (
        <section className={css.request} role="alertdialog" aria-label={t("{name} asks to return", { name: request.nickname })} key={request.id}>
          <Frame className={css.card}>
            <p><strong>{request.nickname}</strong>{" "}{t("asks to return")}</p>
            <p className={css.proof}>{t("Their phone must show")}{" "}<b>{request.number}</b></p>
            <div>
              <button type="button" className={css.allow} onClick={() => onReturn(request.id, true)}>{t("LET IN")}</button>
              <button type="button" className={css.refuse} onClick={() => onReturn(request.id, false)}>{t("REFUSE")}</button>
            </div>
            {requests.length > 1 && <small>{t("{n} more waiting", { n: requests.length - 1 })}</small>}
          </Frame>
        </section>
      )}

      {removing && (
        <Question title={t("Remove {name}?", { name: removing.nickname })} no={t("KEEP")} yes={t("REMOVE")} onNo={() => onAsk({ kind: "players" })} onYes={() => { onRemove(removing.id); onAsk(null); }}>
          <p>{t("Nobody waits for them any more, and their place becomes free.")}</p>
          <p>{place === "hall" ? t("The final ranking stays as it is.") : t("Their score is kept in case you let them return.")}</p>
        </Question>
      )}
      {asking?.kind === "new-room" && (
        <Question title={t("Open a new room?")} no={t("KEEP THIS ROOM")} yes={t("OPEN NEW ROOM")} onNo={() => onAsk(null)} onYes={onNewRoom}>
          <p>{players.length === 1 ? t("Room {code} will close for the player who is in it.", { code: roomCode }) : t("Room {code} will close for all {n} players who are in it.", { code: roomCode, n: players.length })}</p>
          <p>{t("Everyone has to join again with the new code.")}</p>
        </Question>
      )}

      {asking?.kind === "menu" && (
        <Question title={place === "temple" ? t("Leave the game?") : t("Go to the main menu?")} no={place === "temple" ? t("KEEP PLAYING") : t("STAY HERE")} yes={t("CLOSE ROOM")} onNo={() => onAsk(null)} onYes={onMenu}>
          <p>{t("Going back will close the room and game.")}</p>
          <p>{players.length ? t("To play again, open a new room; everyone joins with its new code.") : t("To play, open a new room; it gets a new code.")}</p>
        </Question>
      )}

      <p className={css.note} role="status" data-shown={note ? "" : undefined}>{t.any(note)}</p>
    </div>
  );
}
