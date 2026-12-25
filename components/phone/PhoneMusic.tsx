import css from "./Phone.module.css";
import { useT } from "@/lib/language";

export type OwnSongs = { songs: number; contributes: boolean; onChange: (contributes: boolean) => void };

/** Does this player bring their songs to the next game? May be changed until it starts. */
export function PhoneMusic({ songs, contributes, onChange }: OwnSongs) {
  const t = useT();
  if (songs === 0) return null;
  return (
    <button type="button" role="switch" aria-checked={contributes} className={css.songs} onClick={() => onChange(!contributes)}>
      <span>{songs === 1 ? t("Bring my 1 song") : t("Bring my {n} songs", { n: songs })}</span><i aria-hidden />
    </button>
  );
}
