// The TV remembers its room so a refresh (or a closed tab) can pick the game back up.
const HOST_ROOM_STORAGE_KEY = "olympus-night-host-room-id";

export const savedRoom = () => { try { return window.localStorage.getItem(HOST_ROOM_STORAGE_KEY); } catch { return null; } };
export const rememberRoom = (roomId: string | null) => {
  try {
    if (roomId) window.localStorage.setItem(HOST_ROOM_STORAGE_KEY, roomId); else window.localStorage.removeItem(HOST_ROOM_STORAGE_KEY);
  } catch { /* the game works without, but not after a refresh */ }
};
