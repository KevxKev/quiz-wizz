import type { SupabaseClient } from "@supabase/supabase-js";

import type { Room, RoomPlayer, Round, RoundAnswer } from "@/types/game";

/** Somebody who lost their phone session and asks the host to be let back in. */
export type ReturnRequest = { id: string; nickname: string; number: number; room_player_id: string; removed: boolean };

/** One complete picture of a room, read from the database in one piece. */
export type GameState = {
  /** Goes up with every change in the room. */
  revision: number;
  room: Room;
  /** In joining order. Someone removed after the game had ended is still here, marked `removed`. */
  players: RoomPlayer[];
  rounds: Round[];
  /** Everything this screen may know: a phone gets the others' answers with the reveal. */
  answers: RoundAnswer[];
  /** TV only. */
  requests: ReturnRequest[];
  /** Phones only: somebody else asks to come back as this player. */
  claimed: boolean;
};

/** Why a screen no longer belongs to its room. */
export type Farewell = "removed" | "replaced" | "room_closed";

type RawState = Omit<GameState, "answers" | "requests" | "claimed"> & {
  gone?: Farewell;
  answers: [round: number, playerId: string, letter: string, ms: number | null][];
  requests?: ReturnRequest[];
  claimed?: boolean;
};
export type Reading = { gone: Farewell } | { revision: number; state: GameState | null };

/** What the database sends is kept small; this gives it the shape the screens use. */
export function unpack(raw: RawState): Reading {
  if (raw.gone) return { gone: raw.gone };
  if (!raw.room) return { revision: raw.revision, state: null }; // nothing new
  const rounds = raw.rounds.map((round) => ({ ...round, room_id: raw.room.id, prompt_text: round.prompt_text ?? "", answer_options: Array.isArray(round.answer_options) ? round.answer_options : [] }));
  const idOf = new Map(rounds.map((round) => [round.round_number, round.id]));
  return {
    revision: raw.revision,
    state: {
      revision: raw.revision, room: raw.room, rounds,
      players: raw.players.map((player) => ({ ...player, room_id: raw.room.id, is_host: false })),
      answers: raw.answers.map(([round, playerId, letter, ms]) => ({ id: `${round}:${playerId}`, room_id: raw.room.id, round_id: idOf.get(round) ?? "", player_id: playerId, answer_text: letter, answered_after_ms: ms })),
      requests: raw.requests ?? [], claimed: raw.claimed ?? false,
    },
  };
}

type Follow = {
  /** Reads the room; `known` is the newest picture this screen has. */
  read: (known: number | null, signal: AbortSignal) => Promise<Reading>;
  onState: (state: GameState) => void;
  onGone: (why: Farewell) => void;
  /** False after a failed reading, true again after the next good one. */
  onOnline: (online: boolean, error?: unknown) => void;
  /** How often to ask even if no change was announced. */
  everyMs: number;
};

const SLOW_MS = 1500, GIVE_UP_MS = 8000, RETRY_MS = 1000;

/** Keeps one screen up to date. However late or out of order the database answers, the screen
    only ever moves forward: a picture with a lower number than the one shown is thrown away. */
export function followGame({ read, onState, onGone, onOnline, everyMs }: Follow) {
  let shown: number | null = null;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: { since: number; done: Promise<void> } | null = null;
  let next: Promise<void> | null = null;

  const plan = (ms: number) => {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(() => void refresh(), ms);
  };

  const start = () => {
    const mine = { since: Date.now(), done: Promise.resolve() };
    const cut = new AbortController();
    const tooLong = setTimeout(() => cut.abort(new Error("network connection too slow")), GIVE_UP_MS);
    mine.done = (async () => {
      try {
        const reading = await read(shown, cut.signal);
        if (stopped) return;
        onOnline(true);
        if ("gone" in reading) { stop(); onGone(reading.gone); return; }
        if (reading.state && (shown === null || reading.revision > shown)) {
          shown = reading.revision;
          onState(reading.state);
        }
        plan(everyMs);
      } catch (error) {
        if (stopped) return;
        onOnline(false, error);
        plan(RETRY_MS);
      } finally {
        clearTimeout(tooLong);
        if (running === mine) running = null;
      }
    })();
    running = mine;
    return mine.done;
  };

  /** Reads the room again. Many calls at once become one more reading; one that takes too long
      is not waited for. Resolves when a reading that began after this call is over. */
  function refresh(): Promise<void> {
    if (stopped) return Promise.resolve();
    if (!running || Date.now() - running.since > SLOW_MS) return start();
    next ??= Promise.race([running.done, new Promise<void>((resolve) => setTimeout(resolve, SLOW_MS))]).then(() => { next = null; return stopped ? undefined : start(); });
    return next;
  }
  function stop() { stopped = true; clearTimeout(timer); }

  return { refresh, stop };
}

/** Follows a room in the browser: on every announced change, regularly, and as soon as the
    connection or the tab comes back. */
export function followRoom(supabase: SupabaseClient, options: Follow & { topic: string }) {
  const game = followGame(options);
  const refresh = () => void game.refresh();
  const seen = () => { if (document.visibilityState === "visible") refresh(); };
  const channel = supabase.channel(options.topic, { config: { private: true } })
    .on("broadcast", { event: "changed" }, refresh)
    // Changes made before the channel is open are not announced: read once more.
    .subscribe((status) => { if (status === "SUBSCRIBED") refresh(); });
  window.addEventListener("online", refresh);
  document.addEventListener("visibilitychange", seen);
  refresh();
  return {
    refresh: game.refresh,
    stop() {
      game.stop();
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", seen);
      void supabase.removeChannel(channel);
    },
  };
}

const reader = (call: (known: number | null) => { abortSignal: (signal: AbortSignal) => PromiseLike<{ data: unknown; error: unknown }> }): Follow["read"] =>
  async (known, signal) => {
    const { data, error } = await call(known).abortSignal(signal);
    if (error) throw error;
    return unpack(data as RawState);
  };
export const readAsHost = (supabase: SupabaseClient, roomId: string) => reader((known) => supabase.rpc("host_state", { p_room_id: roomId, p_known: known }));
export const readAsPlayer = (supabase: SupabaseClient, roomPlayerId: string, secret: string) => reader((known) => supabase.rpc("player_state", { p_room_player_id: roomPlayerId, p_secret: secret, p_known: known }));
