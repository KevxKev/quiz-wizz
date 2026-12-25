import type { SupabaseClient } from "@supabase/supabase-js";

import type { MusesRule, Room, RoomPlayer, Round, RoundAnswer } from "@/types/game";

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
  /** Phones of a registered player only, while a game can be started. */
  mine: OwnMusic | null;
};
/** Does this player bring their songs, and how many could be played? */
export type OwnMusic = { contributes: boolean; songs: number };

/** Why a screen no longer belongs to its room. */
export type Farewell = "removed" | "replaced" | "room_closed";

type RawState = Omit<GameState, "players" | "answers" | "requests" | "claimed" | "mine"> & {
  gone?: Farewell;
  /** Finished rounds up to this number are not repeated here: the screen has them. */
  from: number;
  /** Fingerprint of the player list; the list itself is left out when the screen has the same. */
  people: string;
  players?: RoomPlayer[];
  answers: [round: number, playerId: string, letter: string, ms: number | null, points?: number | null, rule?: MusesRule][];
  requests?: ReturnRequest[];
  claimed?: boolean;
  mine?: OwnMusic;
};
export type Reading = { gone: Farewell } | { revision: number; state: GameState | null };

/** What a screen already holds, for the database: the last finished round (finished rounds never
    change) and the player list. */
export type Held = { state: GameState; people: string } | null;
export const holding = (held: Held) => ({
  p_round: held?.state.rounds.findLast((round) => round.state === "closed")?.id ?? null,
  p_people: held?.people ?? null,
});

/** What the database sends is kept small; this gives it the shape the screens use, and puts it
    together with what the screen already `held` when it asked. */
export function unpack(raw: RawState, held: Held = null): Reading {
  if (raw.gone) return { gone: raw.gone };
  if (!raw.room) return { revision: raw.revision, state: null }; // nothing new
  const fresh = raw.rounds.map((round) => ({ ...round, room_id: raw.room.id, prompt_text: round.prompt_text ?? "", answer_options: Array.isArray(round.answer_options) ? round.answer_options : [] }));
  const sent = new Set(fresh.map((round) => round.id));
  const kept = raw.from > 0 && held ? held.state.rounds.filter((round) => round.round_number <= raw.from) : [];
  const keptIds = new Set(kept.map((round) => round.id));
  const rounds = [...kept.filter((round) => !sent.has(round.id)), ...fresh].sort((a, b) => a.round_number - b.round_number);
  const idOf = new Map(rounds.map((round) => [round.round_number, round.id]));
  const players = raw.players?.map((player) => ({ ...player, room_id: raw.room.id, is_host: false })) ?? held?.state.players;
  // Cannot happen as long as the database only leaves out what was asked for.
  if (!players || kept.length !== raw.from) throw new Error("incomplete reading");
  return {
    revision: raw.revision,
    state: {
      revision: raw.revision, room: raw.room, rounds, players,
      answers: [
        ...(held && raw.from > 0 ? held.state.answers.filter((answer) => keptIds.has(answer.round_id)) : []),
        ...raw.answers.map(([round, playerId, letter, ms, points, rule]) => ({ id: `${round}:${playerId}`, room_id: raw.room.id, round_id: idOf.get(round) ?? "", player_id: playerId, answer_text: letter, answered_after_ms: ms, points: points ?? null, rule: rule ?? null })),
      ],
      requests: raw.requests ?? [], claimed: raw.claimed ?? false, mine: raw.mine ?? null,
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
  let wanted = 0; // the picture the next reading is for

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
    wanted = Infinity;
    return queue();
  }
  /** The database announces picture number `revision`: read it, unless this screen has it by then. */
  function announce(revision: number) {
    if (stopped || (shown !== null && revision <= shown)) return;
    if (!running || Date.now() - running.since > SLOW_MS) { void start(); return; }
    wanted = Math.max(wanted, revision);
    void queue();
  }
  function queue() {
    next ??= Promise.race([running!.done, new Promise<void>((resolve) => setTimeout(resolve, SLOW_MS))]).then(() => {
      const enough = shown !== null && shown >= wanted;
      next = null;
      wanted = 0;
      return stopped || enough ? undefined : start();
    });
    return next;
  }
  function stop() { stopped = true; clearTimeout(timer); }

  return { refresh, announce, stop };
}

/** Follows a room in the browser: on every announced change, regularly, and as soon as the
    connection or the tab comes back. */
export function followRoom(supabase: SupabaseClient, options: Follow & { topic: string }) {
  const game = followGame(options);
  const refresh = () => void game.refresh();
  const seen = () => { if (document.visibilityState === "visible") refresh(); };
  const channel = supabase.channel(options.topic, { config: { private: true } })
    .on("broadcast", { event: "changed" }, ({ payload }) => { if (typeof payload?.revision === "number") game.announce(payload.revision); else refresh(); })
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

type Asked = ReturnType<typeof holding> & { p_known: number | null };
/** Remembers the newest reading, so that the next one only has to bring what came after it. */
const reader = (call: (asked: Asked) => { abortSignal: (signal: AbortSignal) => PromiseLike<{ data: unknown; error: unknown }> }): Follow["read"] => {
  let held: Held = null;
  return async (known, signal) => {
    const had = held; // readings may overlap: each is put together with what it was asked for
    const { data, error } = await call({ p_known: known, ...holding(had) }).abortSignal(signal);
    if (error) throw error;
    const raw = data as RawState;
    let reading: Reading;
    try { reading = unpack(raw, had); } catch (problem) { held = null; throw problem; } // the next one brings everything
    if ("state" in reading && reading.state && (!held || reading.revision >= held.state.revision)) held = { state: reading.state, people: raw.people };
    return reading;
  };
};
export const readAsHost = (supabase: SupabaseClient, roomId: string) => reader((asked) => supabase.rpc("host_state", { p_room_id: roomId, ...asked }));
export const readAsPlayer = (supabase: SupabaseClient, roomPlayerId: string, secret: string) => reader((asked) => supabase.rpc("player_state", { p_room_player_id: roomPlayerId, p_secret: secret, ...asked }));
