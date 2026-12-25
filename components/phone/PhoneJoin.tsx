"use client";

import { useContext, type FormEvent } from "react";

import { LyreMark } from "@/components/LyreMark";

import { useT } from "@/lib/language";

import css from "./Phone.module.css";
import { HarbourContext, PhoneButton, PhoneShell, Plate, Waiting } from "./PhoneShell";

export type PhoneJoinProps = {
  roomCode: string;
  nickname: string;
  onRoomCode: (code: string) => void;
  onNickname: (name: string) => void;
  /** With the answer to "Bring your music to Olympus tonight?", if it was asked. */
  onJoin: (bring?: boolean) => void;
  /** Whoever is signed in, and how many songs they could bring; null for guests. */
  account?: { playerName: string; songs: number } | null;
  onAccount?: () => void;
  joining: boolean;
  /** Joined: the gate opens and the phone goes through. */
  crossing: boolean;
  problem: string;
};

const NEXT = ["gate-open", "temple"] as const;

/** The invitation: the Divine Gate, which opens for whoever has the room code. */
export function PhoneJoin({ roomCode, nickname, onRoomCode, onNickname, onJoin, account = null, onAccount, joining, crossing, problem }: PhoneJoinProps) {
  const t = useT();
  const harbour = useContext(HarbourContext);
  const complete = roomCode.trim().length >= 4 && nickname.trim().length >= 2;
  const songs = account?.songs ?? 0, closed = !complete || joining || crossing;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!closed && !songs) onJoin(); // with songs there is a question to answer first
  };
  return (
    <PhoneShell place={crossing ? "gate-open" : "gate"} journey={crossing ? "enter" : "none"} next={NEXT}>
      <div className={css.join} data-crossing={crossing ? "" : undefined}>
        <div className={css.brand}>
          <LyreMark />
          {harbour
            ? <><h1>{t("JOIN A GAME")}</h1><p>{t("Athena awaits you at the harbour of Olympus. The room code is on the TV.")}</p></>
            : <h1><span>OLYMPUS</span> <span>NIGHT</span></h1>}
        </div>
        <form className={css.invitation} onSubmit={submit} noValidate>
          {/* First, so that nobody types a name before seeing it; everybody else simply goes on below. */}
          {onAccount && !account && <button type="button" className={css.signIn} disabled={joining || crossing} onClick={onAccount}><span>{t("Do you have an account?")}{" "}<small>{t("Play with your name and your songs")}</small></span> <strong>{t("SIGN IN")}</strong></button>}
          <Plate className={css.fields}>
            <label>
              <span>{t("ROOM CODE")}</span>
              <input
                className={css.code} value={roomCode} onChange={(event) => onRoomCode(event.target.value.toUpperCase())}
                maxLength={5} placeholder="•••••" autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false} inputMode="text" enterKeyHint="next"
              />
            </label>
            <label>
              <span>{t("YOUR NAME")}</span>
              <input
                value={nickname} onChange={(event) => onNickname(event.target.value)}
                maxLength={16} placeholder={t("Enter nickname")} autoComplete="nickname" autoCorrect="off" spellCheck={false} enterKeyHint="go"
              />
            </label>
          </Plate>
          <p className={css.problem} role="alert">{t.any(problem)}</p>
          {songs > 0 && !joining && !crossing ? (
            <div className={css.bring} role="group" aria-label={t("Bring your music to Olympus tonight?")}>
              <h2>{t("Bring your music to Olympus tonight?")}</h2>
              <PhoneButton disabled={closed} onClick={() => onJoin(true)}>{songs === 1 ? t("INCLUDE MY SONG") : t("INCLUDE MY {n} SONGS", { n: songs })}</PhoneButton>
              <PhoneButton kind="stone" disabled={closed} onClick={() => onJoin(false)}>{t("PLAY WITHOUT MY SONGS")}</PhoneButton>
            </div>
          ) : <PhoneButton type="submit" disabled={closed}>{joining || crossing ? <>{t("THE GATE OPENS")}{" "}<Waiting /></> : t("ENTER OLYMPUS")}</PhoneButton>}
          {onAccount && account && <button type="button" className={css.account} disabled={joining || crossing} onClick={onAccount}>{t("Signed in as")}{" "}<strong>{account.playerName || "…"}</strong></button>}
        </form>
      </div>
    </PhoneShell>
  );
}
