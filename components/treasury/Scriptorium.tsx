"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { playSound } from "@/components/host/stage-sounds";
import { Frame } from "@/components/host/TvWorld";
import { LyreMark } from "@/components/LyreMark";
import { CLIP_SECONDS, correctLetter, formatTime, LETTERS, MODE_NAMES, parseTime, startIn, videoIdIn, type Letter } from "@/lib/song-entry";
import { isLocalSong, songStore, type SongStore } from "@/lib/song-store";
import type { PlaybackMode, QuizEntry } from "@/types/game";

import { Clip, Still } from "./Clip";
import { Icon } from "./Icons";
import { memory, type Form } from "./memory";
import css from "./Treasury.module.css";
import { Way } from "./Treasury";

const EMPTY: Form = { video: "", start: "0:00", mode: "audio-only", title: "", artist: "", category: "Music", creator: "", prompt: "Which song is currently playing?", options: ["", "", "", ""], correct: "A" };
const ABOUT_MODES: Record<PlaybackMode, string> = { "audio-only": "They only hear it", "video-only": "They only see it", "audio-video": "They hear and see it" };

const formOf = (song: QuizEntry): Form => ({
  video: song.youtube_video_id ?? "", start: formatTime(song.clip_start_seconds ?? 0), mode: song.playback_mode ?? "audio-only",
  title: song.title ?? "", artist: song.artist ?? "", category: song.category ?? "Music", creator: song.creator ?? "",
  prompt: song.prompt_text ?? EMPTY.prompt, options: LETTERS.map((_, i) => song.answer_options[i] ?? ""), correct: correctLetter(song),
});
const same = (a: Form, b: Form) => JSON.stringify(a) === JSON.stringify(b);

/** The writing desk: a new song, or with `id` one from the Library. */
export function Scriptorium({ id, store = songStore }: { id: string | null; store?: SongStore }) {
  const [song, setSong] = useState<QuizEntry | "missing" | null>(() => memory.songs?.find((other) => other.id === id) ?? null);
  // Always the newest version, also when the Library has just shown an older one.
  useEffect(() => {
    if (!id) return;
    let gone = false;
    void store.find(id).then((found) => { if (!gone) setSong((now) => found ?? (now === null || !isLocalSong(id) ? "missing" : now)); }, () => { if (!gone) setSong((now) => now ?? "missing"); });
    return () => { gone = true; };
  }, [id, store]);

  return (
    <main className={`${css.page} submit-main`} data-desk>
      <header className={css.title}>
        <h1>The Scriptorium</h1>
        <p>{id ? "Rework a song from the Library" : "Compose a new challenge for Olympus"}</p>
      </header>
      {id && song === null ? <p className={css.fetching} role="status">Bringing the song to the desk…</p>
        : id && song === "missing" ? (
          <Frame className={css.lost}>
            <LyreMark />
            <h2>This song is not in the Library</h2>
            <p>It may have been deleted, or the archive cannot be reached.</p>
            <Way href="/entries" className={css.primary}>BACK TO THE LIBRARY</Way>
          </Frame>
        ) : <Desk key={id && song && song !== "missing" ? JSON.stringify(formOf(song)) : "new"} id={id} before={id && song && song !== "missing" ? song : null} store={store} />}
    </main>
  );
}

function Desk({ id, before, store }: { id: string | null; before: QuizEntry | null; store: SongStore }) {
  const [origin, setOrigin] = useState<Form>(() => (before ? formOf(before) : EMPTY));
  const [form, setForm] = useState<Form>(() => memory.drafts.get(id ?? "new") ?? origin);
  const [restored, setRestored] = useState(() => memory.drafts.has(id ?? "new"));
  const [request, setRequest] = useState<number | null>(null);
  const [found, setFound] = useState<{ id: string; title: string; artist: string } | "unknown" | null>(null);
  const [asked, setAsked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const [sealed, setSealed] = useState<{ song: QuizEntry; at: number; edited: boolean } | null>(null);
  const [length, setLength] = useState(before ? before.clip_end_seconds - before.clip_start_seconds : CLIP_SECONDS);
  const spare = useRef<string | null>(null);
  const desk = useRef<HTMLDivElement>(null);

  const change = useCallback((part: Partial<Form>) => setForm((now) => ({ ...now, ...part })), []);
  const touched = !same(form, origin);
  useEffect(() => {
    if (touched) memory.drafts.set(id ?? "new", form); else memory.drafts.delete(id ?? "new");
  }, [form, id, touched]);
  useEffect(() => {
    if (!touched) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [touched]);

  const videoId = videoIdIn(form.video);
  const start = parseTime(form.start);

  // YouTube tells the title and the channel of a video; they fill the fields that are empty.
  useEffect(() => {
    if (!videoId) return;
    let gone = false;
    void (async () => {
      try {
        const response = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`);
        if (gone) return;
        if (!response.ok) { setFound("unknown"); return; }
        const data = await response.json() as { title?: string; author_name?: string };
        if (gone) return;
        const title = data.title?.trim() ?? "", artist = data.author_name?.trim() ?? "";
        setFound({ id: videoId, title, artist });
        setForm((now) => ({ ...now, title: now.title.trim() ? now.title : title, artist: now.artist.trim() ? now.artist : artist }));
      } catch {
        if (!gone) setFound(null); // offline: the fields can be filled by hand
      }
    })();
    return () => { gone = true; };
  }, [videoId]);
  const offer = videoId && found && found !== "unknown" && found.id === videoId && (found.title !== form.title.trim() || found.artist !== form.artist.trim()) ? found : null;

  const missing = useMemo(() => {
    const list: { field: string; name: string }[] = [];
    if (!videoId) list.push({ field: "video", name: "a YouTube video" });
    if (start === null) list.push({ field: "start", name: "a valid start time" });
    if (!form.title.trim()) list.push({ field: "title", name: "the title" });
    if (!form.artist.trim()) list.push({ field: "artist", name: "the artist" });
    if (!form.prompt.trim()) list.push({ field: "prompt", name: "the question" });
    form.options.forEach((option, i) => { if (!option.trim()) list.push({ field: `option-${i}`, name: `answer ${LETTERS[i]}` }); });
    if (!form.correct) list.push({ field: "correct", name: "the correct answer" });
    return list;
  }, [form, videoId, start]);
  const lacks = (field: string) => (asked && missing.some((item) => item.field === field)) || undefined;
  const options = form.options.map((option) => option.trim().toLowerCase());
  const twins = options.some((option, i) => option && options.indexOf(option) !== i);

  const save = async () => {
    if (saving) return;
    if (missing.length || start === null || !form.correct) {
      setAsked(true);
      setProblem("");
      desk.current?.querySelector<HTMLElement>(`[data-field="${missing[0]?.field}"]`)?.focus();
      return;
    }
    setSaving(true);
    setProblem("");
    setRequest(null);
    try {
      const { song, problem: trouble } = await store.save({
        title: form.title.trim(), artist: form.artist.trim(), category: form.category.trim() || null, creator: form.creator.trim() || null,
        youtube_video_id: videoId, clip_start_seconds: start, clip_end_seconds: start + CLIP_SECONDS,
        playback_mode: form.mode, prompt_text: form.prompt.trim(), answer_options: form.options.map((option) => option.trim()), correct_answer: form.correct, is_active: true,
      }, id, spare.current);
      if (trouble) {
        spare.current = song.id;
        setProblem(`${trouble} Nothing is lost: a copy is kept in this browser. Try saving again.`);
        return;
      }
      spare.current = null;
      if (memory.songs) memory.songs = [song, ...memory.songs.filter((other) => other.id !== song.id && other.id !== id)];
      memory.saved = memory.selected = song.id;
      memory.scroll = 0;
      setSealed({ song, at: Date.now(), edited: id !== null });
      setAsked(false);
      setRestored(false);
      setLength(CLIP_SECONDS);
      playSound("seal");
      if (id) setOrigin(form);
      else {
        // The next song of the same evening: who made it, how it is played and what is asked stay.
        const next = { ...form, video: "", start: "0:00", title: "", artist: "", category: "Music", options: ["", "", "", ""] };
        setOrigin(next);
        setForm(next);
        setFound(null);
      }
      window.scrollTo({ top: 0 });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Could not save the song.");
    } finally {
      setSaving(false);
    }
  };
  const latest = useRef(save);
  useEffect(() => { latest.current = save; });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      void latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (!sealed) return;
    const timer = window.setTimeout(() => setSealed(null), 9000);
    return () => window.clearTimeout(timer);
  }, [sealed]);

  const nudge = (by: number) => change({ start: formatTime((start ?? 0) + by) });
  const setCorrect = (letter: Letter) => { if (letter !== form.correct) playSound("mark"); change({ correct: letter }); };
  const right = form.correct ? LETTERS.indexOf(form.correct) : -1;

  return (
    <>
      <div className={css.news}>
        {sealed && <Seal key={sealed.at} song={sealed.song} edited={sealed.edited} onClose={() => setSealed(null)} />}
        {restored && (
          <p className={css.restored} role="status">Your unsaved work is back on the desk.
            <button type="button" onClick={() => { setForm(origin); setRestored(false); }}>{id ? "Undo the changes" : "Start over"}</button>
          </p>
        )}
      </div>
    <div ref={desk} className={css.desk}>
      <Section number="I" title="The video" className={css.videoPart}>
        <Field label="YouTube link or video ID" error={form.video.trim() && !videoId ? "This is not a YouTube link or video ID." : lacks("video") && "Paste a YouTube link or video ID."}>
          <input
            data-field="video" value={form.video} placeholder="https://www.youtube.com/watch?v=…" inputMode="url" autoComplete="off" spellCheck={false}
            aria-invalid={lacks("video") || (form.video.trim() !== "" && !videoId) || undefined}
            onChange={(event) => {
              const video = event.target.value, at = startIn(video);
              setRequest(null);
              // A link to a moment in the video brings its start time along.
              change(at && start === 0 && videoIdIn(video) ? { video, start: formatTime(at) } : { video });
            }}
          />
        </Field>
        {videoId && found === "unknown" && <p className={css.warning}>YouTube does not know this video, or its owner does not allow it on other pages. Play the clip to be sure.</p>}
        <Clip videoId={videoId} start={start ?? 0} end={(start ?? 0) + CLIP_SECONDS} mode={form.mode} request={videoId ? request : null} onPlay={() => setRequest((n) => (n ?? 0) + 1)} />
        <div className={css.timing}>
          <Field group label="Clip starts at" error={start === null && "Use minutes and seconds, like 1:05."}>
            <span className={css.stepper}>
              <button type="button" aria-label="5 seconds earlier" onClick={() => nudge(-5)}>−5</button>
              <button type="button" aria-label="1 second earlier" onClick={() => nudge(-1)}>−1</button>
              <input data-field="start" value={form.start} placeholder="0:00" inputMode="text" aria-label="Clip starts at (minutes:seconds)" aria-invalid={start === null || undefined} onChange={(event) => change({ start: event.target.value })} onBlur={() => { if (start !== null) change({ start: formatTime(start) }); }} />
              <button type="button" aria-label="1 second later" onClick={() => nudge(1)}>+1</button>
              <button type="button" aria-label="5 seconds later" onClick={() => nudge(5)}>+5</button>
            </span>
          </Field>
          <p>Ends at <strong>{formatTime((start ?? 0) + CLIP_SECONDS)}</strong><small>Every clip lasts {CLIP_SECONDS} seconds</small></p>
        </div>
        {length !== CLIP_SECONDS && <p className={css.warning}>This clip lasted {length} seconds until now. Saving makes it {CLIP_SECONDS} seconds.</p>}
        <fieldset className={css.modePick}>
          <legend>Players get</legend>
          {(["audio-only", "video-only", "audio-video"] as const).map((mode) => (
            <label key={mode}>
              <input type="radio" name="mode" value={mode} checked={form.mode === mode} onChange={() => change({ mode })} />
              <Icon name={mode} /><strong>{MODE_NAMES[mode]}</strong><small>{ABOUT_MODES[mode]}</small>
            </label>
          ))}
        </fieldset>
      </Section>

      <Section number="II" title="The song" className={css.songPart}>
        <div className={css.pair}>
        <Field label="Title" error={lacks("title") && "Every song needs a title."}><input data-field="title" value={form.title} aria-invalid={lacks("title")} onChange={(event) => change({ title: event.target.value })} /></Field>
        <Field label="Artist or band" error={lacks("artist") && "Who plays it?"}><input data-field="artist" value={form.artist} aria-invalid={lacks("artist")} onChange={(event) => change({ artist: event.target.value })} /></Field>
        </div>
        {offer && (
          <p className={css.offer}><span>YouTube says <strong>{offer.title}</strong> · {offer.artist}</span>
            <button type="button" onClick={() => change({ title: offer.title, artist: offer.artist })}>Use this</button>
          </p>
        )}
        <div className={css.pair}>
          <Field label="Category" optional><input value={form.category} onChange={(event) => change({ category: event.target.value })} /></Field>
          <Field label="Added by" optional><input value={form.creator} onChange={(event) => change({ creator: event.target.value })} /></Field>
        </div>
      </Section>

      <Section number="III" title="The question" className={css.questionPart}>
        <Field label="Question" error={lacks("prompt") && "What should the players answer?"}><input data-field="prompt" value={form.prompt} aria-invalid={lacks("prompt")} onChange={(event) => change({ prompt: event.target.value })} /></Field>
        <fieldset className={css.options}>
          <legend>Four answers. Touch a letter to crown the correct one.</legend>
          {LETTERS.map((letter, i) => (
            <div key={letter} className={css.option} data-letter={letter} data-right={i === right ? "" : undefined} data-lacks={lacks(`option-${i}`) || lacks("correct") ? "" : undefined}>
              <label title={`Mark ${letter} as the correct answer`}>
                <input type="radio" name="correct" data-field={i === 0 ? "correct" : undefined} checked={i === right} aria-label={`${letter} is the correct answer`} onChange={() => setCorrect(letter)} />
                <b>{letter}</b>
              </label>
              <input data-field={`option-${i}`} value={form.options[i]} aria-label={`Answer ${letter}`} placeholder={`Answer ${letter}`} aria-invalid={lacks(`option-${i}`)} onChange={(event) => change({ options: form.options.map((option, k) => (k === i ? event.target.value : option)) })} />
              {i === right && (!form.options[i].trim() && form.title.trim()
                ? <button type="button" className={css.fill} onClick={() => change({ options: form.options.map((option, k) => (k === i ? form.title.trim() : option)) })}>Use the title</button>
                : <span className={css.crown}><Icon name="check" />CORRECT</span>)}
            </div>
          ))}
        </fieldset>
        {twins && <p className={css.warning}>Two answers are the same.</p>}
        {!form.correct && <p className={css.warning}>No correct answer is marked yet.</p>}
      </Section>

      <div className={css.saveBar}>
        <p role="status" data-tone={problem || (asked && missing.length) ? "bad" : undefined}>
          {problem || (missing.length
            ? asked ? `Complete all required fields before saving. Still missing: ${missing.map((item) => item.name).join(", ")}.` : `${missing.length} ${missing.length === 1 ? "thing" : "things"} left to fill in`
            : id && !touched ? "No changes yet" : "Ready for the Library")}
        </p>
        <Way href="/entries" className={css.quiet} onNavigate={() => { setForm(origin); memory.drafts.delete(id ?? "new"); }}>CANCEL</Way>
        <button type="button" className={css.primary} data-ready={missing.length === 0 ? "" : undefined} disabled={saving} title="Ctrl + S" onClick={() => void save()}>{saving ? "SAVING…" : id ? "SAVE CHANGES" : "SAVE SONG"}</button>
      </div>
    </div>
    </>
  );
}

function Section({ number, title, className, children }: { number: string; title: string; className: string; children: ReactNode }) {
  return <section className={className} aria-label={title}><Frame className={css.section}><h2><b aria-hidden>{number}</b>{title}</h2>{children}</Frame></section>;
}

/** `group`: several controls under one name, which a click on the name must not press. */
function Field({ label, optional, group, error, children }: { label: string; optional?: boolean; group?: boolean; error?: ReactNode; children: ReactNode }) {
  const Tag = group ? "div" : "label";
  return <Tag className={css.field}><span>{label}{optional && <small> optional</small>}</span>{children}{error && <em role="alert">{error}</em>}</Tag>;
}

/** The song has joined the archive. It never stands in the way: the desk is ready for the next. */
function Seal({ song, edited, onClose }: { song: QuizEntry; edited: boolean; onClose: () => void }) {
  return (
    <div className={css.seal} role="status">
      <span className={css.wax}><LyreMark /></span>
      <Still videoId={song.youtube_video_id} />
      <p><small>{edited ? "THE LIBRARY KEEPS YOUR CHANGES" : "ADDED TO THE LIBRARY"}</small><strong>{song.title}</strong><span>{song.artist}</span></p>
      <Way href="/entries" className={css.quiet}>SEE IT IN THE LIBRARY</Way>
      <button type="button" className={css.close} aria-label="Close" onClick={onClose}><Icon name="close" /></button>
    </div>
  );
}
