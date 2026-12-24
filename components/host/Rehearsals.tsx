"use client";

import { useContext } from "react";

import { HallRehearsal } from "./TvHall";
import hall from "./TvHall.module.css";
import { TvLobby } from "./TvLobby";
import { TempleRehearsal } from "./TvTemple";
import { TvWorldContext } from "./TvWorld";

const PLAYERS = [{ id: "1", nickname: "Achilles", is_ready: true }, { id: "2", nickname: "Penelope", is_ready: false }];
const CODE = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const STAGE = { scene: "ready", calm: false, plates: null, signs: null, board: undefined, tablet: undefined } as const;
const nothing = () => {};

function LobbyRehearsal() {
  const { scene } = useContext(TvWorldContext);
  if (scene !== "loading") return null;
  return (
    <TvWorldContext value={STAGE}>
      <div className={hall.rehearsal} aria-hidden inert>
        <TvLobby roomCode="" joinUrl="" qrCodeUrl={CODE} players={PLAYERS} totalRounds={5} creatingRoom={false} onCreateRoom={nothing} onSelectRounds={nothing} onStart={nothing} />
      </div>
    </TvWorldContext>
  );
}

/** The screens of a whole game, painted once and practically invisible while the main menu loads.
    Whatever a browser paints for the first time can hold the picture for a moment; here nobody
    sees it, later it would fall into the flights. */
export default function Rehearsals() {
  return <><LobbyRehearsal /><TempleRehearsal /><HallRehearsal /></>;
}
