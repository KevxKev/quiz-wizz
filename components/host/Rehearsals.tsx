"use client";

import { useContext, useEffect, useState, type ReactNode } from "react";

import { HallRehearsal } from "./TvHall";
import hall from "./TvHall.module.css";
import { TvLobby } from "./TvLobby";
import { TvSummoning } from "./TvSummoning";
import { TempleRehearsal } from "./TvTemple";
import { TvWorldContext } from "./TvWorld";

const PLAYERS = [{ id: "1", nickname: "Achilles", is_ready: true }, { id: "2", nickname: "Penelope", is_ready: false }];
const STAGE = { scene: "ready", calm: false, plates: null, signs: null, board: undefined, tablet: undefined } as const;
const nothing = () => {};

function LobbyRehearsal() {
  const { scene } = useContext(TvWorldContext);
  if (scene !== "loading") return null;
  return (
    <TvWorldContext value={STAGE}>
      <div className={hall.rehearsal} aria-hidden inert>
        <TvLobby roomCode="" joinUrl="" qrText="olympus" players={PLAYERS} totalRounds={5} creatingRoom={false} onCreateRoom={nothing} onSelectRounds={nothing} onStart={nothing} />
      </div>
    </TvWorldContext>
  );
}

function AltarRehearsal() {
  return (
    <TvWorldContext value={{ ...STAGE, calm: true }}>
      <div className={hall.rehearsal} aria-hidden inert><TvSummoning creating={false} onCreateRoom={nothing} /></div>
    </TvWorldContext>
  );
}

/** One part of a screen, of `across` × `down`: a whole one is too much at once. */
function Part({ across = 2, down = 1, x = 0, y = 0, children }: { across?: number; down?: number; x?: number; y?: number; children: ReactNode }) {
  return (
    <div style={{ position: "absolute", overflow: "hidden", pointerEvents: "none", width: `${100 / across}%`, height: `${100 / down}%`, left: `${(x * 100) / across}%`, top: `${(y * 100) / down}%` }}>
      <div style={{ position: "absolute", width: `${across * 100}%`, height: `${down * 100}%`, left: `${-x * 100}%`, top: `${-y * 100}%` }}>{children}</div>
    </div>
  );
}

const PIECES = [
  null, // the menu itself has just appeared
  <AltarRehearsal key="altar" />,
  <Part key="lobby 1"><LobbyRehearsal /></Part>,
  <Part key="lobby 2" x={1}><LobbyRehearsal /></Part>,
  <Part key="reveal 1" across={4} down={2}><TempleRehearsal only="reveal" /></Part>,
  <Part key="reveal 3" across={4} down={2} y={1}><TempleRehearsal only="reveal" /></Part>,
  <Part key="reveal 4" across={4} x={1}><TempleRehearsal only="reveal" /></Part>,
  <Part key="reveal 2" x={1}><TempleRehearsal only="reveal" /></Part>,
  <TempleRehearsal key="worthy" only="worthy" />,
  <Part key="hall 1"><HallRehearsal /></Part>,
  <Part key="hall 2" x={1}><HallRehearsal /></Part>,
];
/** How long each stays, so that the browser has painted it before the next one comes. */
const TURN_MS = 350;
let done = 0;

/** The screens of a whole game, painted once and practically invisible while the main menu rests.
    Whatever a browser paints for the first time can hold the picture for a moment, which later
    would fall into the flights. They come one by one: all together they hold it for a second. */
export default function Rehearsals({ go }: { go: boolean }) {
  const world = useContext(TvWorldContext);
  const [turn, setTurn] = useState(done);
  useEffect(() => {
    if (!go || turn >= PIECES.length) return;
    const timer = window.setTimeout(() => setTurn(done = turn + 1), TURN_MS);
    return () => window.clearTimeout(timer);
  }, [go, turn]);
  return go && turn < PIECES.length ? <TvWorldContext value={{ ...world, scene: "loading" }}>{PIECES[turn]}</TvWorldContext> : null;
}
