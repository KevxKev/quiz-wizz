import css from "./Phone.module.css";

export type OwnSongs = { songs: number; contributes: boolean; onChange: (contributes: boolean) => void };

/** Does this player bring their songs to the next game? May be changed until it starts. */
export function PhoneMusic({ songs, contributes, onChange }: OwnSongs) {
  if (songs === 0) return null;
  return (
    <button type="button" role="switch" aria-checked={contributes} className={css.songs} onClick={() => onChange(!contributes)}>
      <span>Bring my {songs} {songs === 1 ? "song" : "songs"}</span><i aria-hidden />
    </button>
  );
}
