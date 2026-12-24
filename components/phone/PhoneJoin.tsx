"use client";

import { useContext, type FormEvent } from "react";

import { LyreMark } from "@/components/LyreMark";

import css from "./Phone.module.css";
import { HarbourContext, PhoneButton, PhoneShell, Plate, Waiting } from "./PhoneShell";

export type PhoneJoinProps = {
  roomCode: string;
  nickname: string;
  onRoomCode: (code: string) => void;
  onNickname: (name: string) => void;
  onJoin: () => void;
  joining: boolean;
  /** Joined: the gate opens and the phone goes through. */
  crossing: boolean;
  problem: string;
};

const NEXT = ["gate-open", "temple"] as const;

/** The invitation: the Divine Gate, which opens for whoever has the room code. */
export function PhoneJoin({ roomCode, nickname, onRoomCode, onNickname, onJoin, joining, crossing, problem }: PhoneJoinProps) {
  const harbour = useContext(HarbourContext);
  const complete = roomCode.trim().length >= 4 && nickname.trim().length >= 2;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (complete && !joining && !crossing) onJoin();
  };
  return (
    <PhoneShell place={crossing ? "gate-open" : "gate"} journey={crossing ? "enter" : "none"} next={NEXT}>
      <div className={css.join} data-crossing={crossing ? "" : undefined}>
        <div className={css.brand}>
          <LyreMark />
          {harbour
            ? <><h1>JOIN A GAME</h1><p>Athena awaits you at the harbour of Olympus. The room code is on the TV.</p></>
            : <h1><span>OLYMPUS</span> <span>NIGHT</span></h1>}
        </div>
        <form className={css.invitation} onSubmit={submit} noValidate>
          <Plate className={css.fields}>
            <label>
              <span>ROOM CODE</span>
              <input
                className={css.code} value={roomCode} onChange={(event) => onRoomCode(event.target.value.toUpperCase())}
                maxLength={5} placeholder="•••••" autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false} inputMode="text" enterKeyHint="next"
              />
            </label>
            <label>
              <span>YOUR NAME</span>
              <input
                value={nickname} onChange={(event) => onNickname(event.target.value)}
                maxLength={16} placeholder="Enter nickname" autoComplete="nickname" autoCorrect="off" spellCheck={false} enterKeyHint="go"
              />
            </label>
          </Plate>
          <p className={css.problem} role="alert">{problem}</p>
          <PhoneButton type="submit" disabled={!complete || joining || crossing}>{joining || crossing ? <>THE GATE OPENS <Waiting /></> : "ENTER OLYMPUS"}</PhoneButton>
        </form>
      </div>
    </PhoneShell>
  );
}
