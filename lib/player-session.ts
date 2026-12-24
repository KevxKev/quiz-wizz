import { useSyncExternalStore } from "react";

import type { PlayerSession } from "@/types/game";

const SESSION = "quiz-wizz-player-session", RETURN = "quiz-wizz-return-request";

/** A phone waiting for the host to let it back in. Only this phone knows the token. */
export type PendingReturn = { requestId: string; token: string; number: number; nickname: string; roomCode: string };

const read = <T,>(key: string): T | null => {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
};

/** Who this phone is, kept through reloads. Sessions from before the secrets cannot act any more. */
export const readSession = () => { const session = read<PlayerSession>(SESSION); return session?.secret ? session : null; };
export const saveSession = (session: PlayerSession) => window.localStorage.setItem(SESSION, JSON.stringify(session));
/** Forgets a session that is over, unless another tab of this phone has a newer one by now. */
export const forgetSession = (session: PlayerSession) => { if (readSession()?.secret === session.secret) window.localStorage.removeItem(SESSION); };

export const readReturn = () => read<PendingReturn>(RETURN);
export const saveReturn = (request: PendingReturn | null) => { if (request) window.localStorage.setItem(RETURN, JSON.stringify(request)); else window.localStorage.removeItem(RETURN); };

type Entered = { room_id: string; room_code: string; player_id: string; room_player_id: string; nickname: string; secret: string };
export const sessionFrom = (entered: Entered): PlayerSession => ({
  roomId: entered.room_id, roomCode: entered.room_code, playerId: entered.player_id,
  roomPlayerId: entered.room_player_id, nickname: entered.nickname, secret: entered.secret,
});

const never = () => () => {};
/** False on the server and in the very first picture, which knows nothing of this phone's memory. */
export const useInBrowser = () => useSyncExternalStore(never, () => true, () => false);
