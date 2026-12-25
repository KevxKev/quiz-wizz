import type { SupabaseClient } from "@supabase/supabase-js";

// The TV remembers its room so a refresh (or a closed tab) can pick the game back up.
const HOST_ROOM_STORAGE_KEY = "olympus-night-host-room-id";

export const savedRoom = () => { try { return window.localStorage.getItem(HOST_ROOM_STORAGE_KEY); } catch { return null; } };
export const rememberRoom = (roomId: string | null) => {
  try {
    if (roomId) window.localStorage.setItem(HOST_ROOM_STORAGE_KEY, roomId); else window.localStorage.removeItem(HOST_ROOM_STORAGE_KEY);
  } catch { /* the game works without, but not after a refresh */ }
};

/** Closes a room for good; its phones are told. Goes on trying after the page has been left. */
export async function closeRoom(supabase: SupabaseClient, roomId: string) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { error } = await supabase.rpc("close_room", { p_room_id: roomId });
    if (!error || /room_not_found|not_allowed/.test(error.message)) return;
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
  }
}
