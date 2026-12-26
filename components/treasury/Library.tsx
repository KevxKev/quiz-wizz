"use client";

import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useMedia } from "@/components/host/WorldStage";
import { Frame } from "@/components/host/TvWorld";
import { LyreMark } from "@/components/LyreMark";
import { correctLetter, fold, formatTime, LETTERS, MODE_NAMES } from "@/lib/song-entry";
import { isLocalSong, type SongStore } from "@/lib/song-store";
import { useAccount } from "@/lib/account";
import { inLanguage, say, useT, type Speak } from "@/lib/language";
import type { PlaybackMode, QuizEntry } from "@/types/game";

import { Clip, Still } from "./Clip";
import { Icon } from "./Icons";
import { EVERYTHING, memory, type View } from "./memory";
import { Modal } from "./Modal";
import css from "./Treasury.module.css";
import { useShelf, useStore, Way } from "./Treasury";

const MODES: { value: View["mode"]; label: string }[] = [
  { value: "all", label: "All" }, { value: "audio-only", label: "Audio" }, { value: "video-only", label: "Video" }, { value: "audio-video", label: "Audio + video" },
];
const nameOf = (song: QuizEntry, t?: Speak) => song.title?.trim() || (t ? t("Untitled") : "Untitled");
const artistOf = (song: QuizEntry, t?: Speak) => song.artist?.trim() || (t ? t("Unknown artist") : "Unknown artist");
const compare = new Intl.Collator("en", { sensitivity: "base", numeric: true }).compare;

/** The song collection: search it, hear it, and take songs to the writing desk. */
export function Library({ store: own }: { store?: SongStore }) {
  const t = useT();
  const store = useStore(own), grand = useShelf() === "grand", keeper = useAccount()?.keeper;
  const [songs, setSongs] = useState(memory.songs);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(true);
  const [view, setView] = useState(memory.view);
  const [request, setRequest] = useState<number | null>(null);
  const [leaving, setLeaving] = useState<QuizEntry | null>(null);
  const [news, setNews] = useState("");
  const [saved] = useState(memory.saved);
  const wide = useMedia("(min-width: 1180px)");
  const [selected, setSelected] = useState(() => (wide ? memory.selected : null));
  const searchBox = useRef<HTMLInputElement>(null);

  const [round, setRound] = useState(0);
  useEffect(() => {
    let gone = false;
    void store.list().then((found) => {
      if (gone) return;
      memory.songs = found.songs;
      setSongs(found.songs);
      setProblem(found.problem);
      setBusy(false);
    });
    return () => { gone = true; };
  }, [store, round]);
  const retry = () => { setBusy(true); setRound(round + 1); };

  useEffect(() => { memory.view = view; memory.selected = selected; }, [view, selected]);
  // Back from the desk: the list stands where it was.
  useLayoutEffect(() => {
    const at = memory.scroll;
    const frame = window.requestAnimationFrame(() => { if (at) window.scrollTo({ top: at, behavior: "instant" }); });
    const keep = () => { memory.scroll = window.scrollY; };
    const listen = window.setTimeout(() => window.addEventListener("scroll", keep, { passive: true }), 120);
    memory.saved = null;
    return () => { window.cancelAnimationFrame(frame); window.clearTimeout(listen); window.removeEventListener("scroll", keep); };
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName ?? "")) return;
      event.preventDefault();
      searchBox.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const index = useMemo(() => (songs ?? []).map((song) => ({ song, text: fold(`${song.title ?? ""} ${song.artist ?? ""} ${song.category ?? ""} ${song.creator ?? ""}`) })), [songs]);
  const categories = useMemo(() => [...new Set((songs ?? []).map((song) => song.category?.trim() ?? ""))].filter(Boolean).sort(compare), [songs]);
  // Typing stays quick in a collection of any size: the list may follow a moment later.
  const asked = useDeferredValue(view);
  const shown = useMemo(() => {
    const words = fold(asked.search).split(/\s+/).filter(Boolean);
    const list = index.filter(({ song, text }) => (asked.mode === "all" || song.playback_mode === asked.mode) && (!asked.category || song.category?.trim() === asked.category) && words.every((word) => text.includes(word))).map(({ song }) => song);
    if (asked.sort === "title") list.sort((a, b) => compare(nameOf(a), nameOf(b)));
    if (asked.sort === "artist") list.sort((a, b) => compare(artistOf(a), artistOf(b)) || compare(nameOf(a), nameOf(b)));
    return list;
  }, [index, asked]);
  const filtered = view.search !== "" || view.mode !== "all" || view.category !== "";

  const current = songs?.find((song) => song.id === selected) ?? null;
  const open = useCallback((id: string) => { setSelected(id); setRequest(null); }, []);
  const play = useCallback((id: string) => { setSelected(id); setRequest((n) => (n ?? 0) + 1); }, []);
  const close = useCallback(() => { setSelected(null); setRequest(null); }, []);
  const removed = (song: QuizEntry) => {
    setLeaving(null);
    if (selected === song.id) close();
    setSongs((now) => (memory.songs = (now ?? []).filter((other) => other.id !== song.id)));
    setNews(say("“{title}” was removed.", { title: nameOf(song, t) }));
  };

  const reading = current && <Reading key={current.id} song={current} request={request} onPlay={() => play(current.id)} onDelete={() => setLeaving(current)} onClose={close} />;
  return (
    <main className={`${css.page} entries-main`}>
      <header className={css.title}>
        <h1>{grand ? t("The Grand Library") : t("The Library")}{" "}<span>{grand ? t("of Olympus") : t("of the Muses")}</span></h1>
        <p role="status">{t.any(news) || (songs === null ? t("Opening the archive…") : songs.length === 1 ? t("1 song in the keeping of the Muses") : t("{n} songs in the keeping of the Muses", { n: songs.length }))}</p>
        <Way href="/submit" className={css.primary}><Icon name="plus" />{t("ADD A SONG")}</Way>
      </header>

      {keeper && !own && (
        <nav className={css.shelves} aria-label={t("Which library")}>
          <Way href="/entries" shelf="own" aria-current={grand ? undefined : "page"}>{t("MY LIBRARY")}</Way>
          <Way href="/entries" shelf="grand" aria-current={grand ? "page" : undefined}>{t("GRAND LIBRARY")}</Way>
          {grand && <p>{t("Every game draws from these songs. What you change here changes for everybody.")}</p>}
        </nav>
      )}

      <div className={css.tools} role="search">
        <label className={css.search}>
          <Icon name="search" />
          <input ref={searchBox} type="search" aria-label={t("Search")} placeholder={t("Search title, artist or category")} value={view.search} onChange={(event) => setView({ ...view, search: event.target.value })} />
        </label>
        <div className={css.modes} role="group" aria-label={t("Playback mode")}>
          {MODES.map(({ value, label }) => <button key={value} type="button" aria-pressed={view.mode === value} onClick={() => setView({ ...view, mode: value })}>{t.any(label)}</button>)}
        </div>
        <select aria-label={t("Category")} value={view.category} onChange={(event) => setView({ ...view, category: event.target.value })}>
          <option value="">{t("All categories")}</option>
          {categories.map((name) => <option key={name} value={name}>{t.any(name)}</option>)}
        </select>
        <select aria-label={t("Order")} value={view.sort} onChange={(event) => setView({ ...view, sort: event.target.value as View["sort"] })}>
          <option value="newest">{t("Newest first")}</option><option value="title">{t("By title")}</option><option value="artist">{t("By artist")}</option>
        </select>
        <span className={css.count} aria-live="polite">{songs !== null && t("{n} shown", { n: shown.length })}</span>
      </div>

      {problem && !busy && (
        <div className={css.alarm} role="alert">
          <p><strong>{t("The archive could not be reached.")}</strong> {t.any(problem)}{songs?.length ? ` ${t("These are the copies kept in this browser.")}` : ""}</p>
          <button type="button" className={css.quiet} onClick={retry}>{t("TRY AGAIN")}</button>
        </div>
      )}

      <div className={css.archive}>
        <ul className={css.shelf} aria-label={t("Songs")} aria-busy={busy}>
          {songs === null
            ? [...Array(12)].map((_, i) => <li key={i} className={css.waiting} aria-hidden />)
            : shown.map((song) => (
              <Card key={song.id} song={song} selected={song.id === selected} fresh={song.id === saved} onOpen={open} onPlay={play} onDelete={setLeaving} />
            ))}
          {songs !== null && shown.length === 0 && !(problem && songs.length === 0) && (
            <li className={css.nothing}>
              <LyreMark />
              <h2>{filtered ? t("No song answers that call") : t("The shelves are still empty")}</h2>
              <p>{filtered ? t("No songs match your search.") : t("The first song you write will stand here.")}</p>
              {filtered
                ? <button type="button" className={css.quiet} onClick={() => setView({ ...EVERYTHING, sort: view.sort })}>{t("SHOW ALL SONGS")}</button>
                : <Way href="/submit" className={css.primary}><Icon name="plus" />{t("ADD A SONG")}</Way>}
            </li>
          )}
        </ul>
        {wide && (
          <aside className={css.lectern} aria-label={t("Song")}>
            {(reading || songs) && <Frame>{reading ?? <Overview songs={songs ?? []} />}</Frame>}
          </aside>
        )}
      </div>

      {!wide && reading && <Modal sheet label={nameOf(current, t)} onClose={close}>{reading}</Modal>}
      {leaving && <Farewell song={leaving} remove={store.remove} onRemoved={() => removed(leaving)} onClose={() => setLeaving(null)} />}
    </main>
  );
}

type CardProps = { song: QuizEntry; selected: boolean; fresh: boolean; onOpen: (id: string) => void; onPlay: (id: string) => void; onDelete: (song: QuizEntry) => void };
const Card = memo(function Card({ song, selected, fresh, onOpen, onPlay, onDelete }: CardProps) {
  const t = useT(), name = nameOf(song, t);
  return (
    <li className={css.card} data-selected={selected ? "" : undefined} data-fresh={fresh ? "" : undefined}>
      <button type="button" className={css.thumb} aria-label={t("Preview {title}", { title: name })} onClick={() => onPlay(song.id)}>
        <Still videoId={song.youtube_video_id} />
        <span className={css.playMark}><Icon name="play" /></span>
        <small>{formatTime(song.clip_start_seconds)}</small>
      </button>
      <button type="button" className={css.words} aria-label={t("Open {title}", { title: name })} aria-pressed={selected} onClick={() => onOpen(song.id)}>
        <strong>{name}</strong>
        <span>{artistOf(song, t)}</span>
        <small>{isLocalSong(song.id) ? <em className={css.local}>{t("Only in this browser")}</em> : <><Mode mode={song.playback_mode} />{song.category?.trim() && <em>{t.any(song.category)}</em>}</>}</small>
      </button>
      <span className={css.acts}>
        <Way href={`/submit?edit=${song.id}`} aria-label={t("Edit {title}", { title: name })} title={t("Edit")}><Icon name="edit" /></Way>
        <button type="button" aria-label={t("Delete {title}", { title: name })} title={t("Delete")} onClick={() => onDelete(song)}><Icon name="remove" /></button>
      </span>
    </li>
  );
});

const Mode = ({ mode }: { mode: PlaybackMode }) => <span className={css.mode} data-mode={mode}><Icon name={mode} />{useT().any(MODE_NAMES[mode])}</span>;

/** One song on the lectern: the clip, the question and its answers. */
function Reading({ song, request, onPlay, onDelete, onClose }: { song: QuizEntry; request: number | null; onPlay: () => void; onDelete: () => void; onClose: () => void }) {
  const t = useT();
  const right = correctLetter(song), shown = inLanguage(t.language, song.prompt_text ?? "", LETTERS.map((_, i) => song.answer_options[i] ?? ""), song.translations);
  return (
    <article className={css.reading}>
      <button type="button" className={css.close} aria-label={t("Close")} onClick={onClose}><Icon name="close" /></button>
      <Clip videoId={song.youtube_video_id} start={song.clip_start_seconds} end={song.clip_end_seconds} mode={song.playback_mode} request={request} onPlay={onPlay} />
      <header>
        <h2 data-long={nameOf(song).length > 45 ? "" : undefined}>{nameOf(song, t)}</h2>
        <p>{artistOf(song, t)}</p>
        <small><Mode mode={song.playback_mode} />{song.category?.trim() && <em>{t.any(song.category)}</em>}{song.creator?.trim() && <em>{t("by {name}", { name: song.creator.trim() })}</em>}</small>
      </header>
      {isLocalSong(song.id) && <p className={css.warning}>{t("This song exists only in this browser and cannot be played in a game yet. Open it and save it again.")}</p>}
      <h3>{shown.prompt.trim() || t("No question yet")}</h3>
      <ol className={css.answers}>
        {LETTERS.map((letter, i) => (
          <li key={letter} data-letter={letter} data-right={letter === right ? "" : undefined}>
            <b>{letter}</b><span>{shown.options[i].trim() || "—"}</span>{letter === right && <Icon name="check" />}
          </li>
        ))}
      </ol>
      {!right && <p className={css.warning}>{t("No correct answer is marked.")}</p>}
      <footer>
        <Way href={`/submit?edit=${song.id}`} className={css.primary}><Icon name="edit" />{t("EDIT")}</Way>
        <button type="button" className={css.danger} onClick={onDelete}><Icon name="remove" />{t("DELETE")}</button>
      </footer>
    </article>
  );
}

/** The lectern while no song lies on it. */
function Overview({ songs }: { songs: QuizEntry[] }) {
  const t = useT();
  return (
    <div className={css.overview}>
      <LyreMark />
      <h2>{t("Choose a song")}</h2>
      <p>{t("Its clip, question and answers open here.")}</p>
      <dl>{MODES.slice(1).map(({ value, label }) => <div key={value}><dt>{t.any(label)}</dt><dd>{songs.filter((song) => song.playback_mode === value).length}</dd></div>)}</dl>
      <p><kbd>/</kbd>{" "}{t("goes to the search")}</p>
    </div>
  );
}

function Farewell({ song, remove, onRemoved, onClose }: { song: QuizEntry; remove: SongStore["remove"]; onRemoved: () => void; onClose: () => void }) {
  const t = useT(), grand = useShelf() === "grand";
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const confirm = async () => {
    setBusy(true);
    setProblem("");
    try {
      await remove(song.id);
      onRemoved();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Could not delete the song.");
      setBusy(false);
    }
  };
  return (
    <Modal label={t("Delete song")} onClose={onClose}>
      <Frame className={css.farewell}>
        <h2>{t("Delete this song?")}</h2>
        <div><Still videoId={song.youtube_video_id} /><p><strong>{nameOf(song, t)}</strong><span>{artistOf(song, t)}</span></p></div>
        <p>{grand ? t("It leaves the Grand Library, and with it every future game. This can't be undone.") : t("It leaves the Library for good. This can't be undone.")}</p>
        {problem && <p className={css.warning} role="alert">{t.any(problem)}</p>}
        <footer>
          <button type="button" className={css.quiet} autoFocus onClick={onClose}>{t("KEEP IT")}</button>
          <button type="button" className={css.danger} disabled={busy} onClick={() => void confirm()}><Icon name="remove" />{busy ? t("DELETING…") : t("DELETE")}</button>
        </footer>
      </Frame>
    </Modal>
  );
}
