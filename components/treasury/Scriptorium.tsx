"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { playSound } from "@/components/host/stage-sounds";
import { Frame } from "@/components/host/TvWorld";
import { LyreMark } from "@/components/LyreMark";
import { CLIP_SECONDS, correctLetter, formatTime, LETTERS, MODE_NAMES, parseTime, startIn, videoIdIn, type Letter } from "@/lib/song-entry";
import { isLocalSong, type SongStore } from "@/lib/song-store";
import { language, say, useT, writtenIn, type Language } from "@/lib/language";
import { commonQuestion } from "@/lib/language/questions";
import type { PlaybackMode, QuizEntry } from "@/types/game";

import { Clip, Still } from "./Clip";
import { Icon } from "./Icons";
import { memory, type Form } from "./memory";
import css from "./Treasury.module.css";
import { useShelf, useStore, Way } from "./Treasury";

const EMPTY: Form = { video: "", start: "0:00", mode: "audio-only", title: "", artist: "", category: "Music", creator: "", prompt: "Which song is currently playing?", options: ["", "", "", ""], correct: "A", from: "en", prompt2: "", options2: ["", "", "", ""] };
/** A new song asks in the language of whoever writes it. */
const empty = (): Form => (language() === "fr" ? { ...EMPTY, from: "fr", category: "Musique", prompt: commonQuestion("fr", EMPTY.prompt)! } : EMPTY);
const otherOf = (from: Language): Language => (from === "en" ? "fr" : "en");
/** The translation of a line that was changed no longer fits; when the line comes back, so does it. */
const follow = (line: string, before: string, now2: string, before2: string) => (now2 && now2 !== before2 ? now2 : line === before ? before2 : "");
const ABOUT_MODES: Record<PlaybackMode, string> = { "audio-only": "They only hear it", "video-only": "They only see it", "audio-video": "They hear and see it" };

const formOf = (song: QuizEntry): Form => { const from = writtenIn(song.translations), other = song.translations?.[otherOf(from)]; return {
  video: song.youtube_video_id ?? "", start: formatTime(song.clip_start_seconds ?? 0), mode: song.playback_mode ?? "audio-only",
  title: song.title ?? "", artist: song.artist ?? "", category: song.category ?? "Music", creator: song.creator ?? "",
  prompt: song.prompt_text ?? EMPTY.prompt, options: LETTERS.map((_, i) => song.answer_options[i] ?? ""), correct: correctLetter(song),
  from, prompt2: other?.prompt_text ?? "", options2: LETTERS.map((_, i) => other?.answer_options?.[i] ?? ""),
}; };
const same = (a: Form, b: Form) => JSON.stringify(a) === JSON.stringify(b);

/** The writing desk: a new song, or with `id` one from the Library. */
export function Scriptorium({ id, store: own }: { id: string | null; store?: SongStore }) {
  const t = useT();
  const store = useStore(own), grand = useShelf() === "grand";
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
        <h1>{t("The Scriptorium")}</h1>
        <p>{grand ? (id ? t("Rework a song of the Grand Library, for every game") : t("Compose a new song for the Grand Library, for every game")) : id ? t("Rework a song from the Library") : t("Compose a new challenge for Olympus")}</p>
      </header>
      {id && song === null ? <p className={css.fetching} role="status">{t("Bringing the song to the desk…")}</p>
        : id && song === "missing" ? (
          <Frame className={css.lost}>
            <LyreMark />
            <h2>{t("This song is not in the Library")}</h2>
            <p>{t("It may have been deleted, or the archive cannot be reached.")}</p>
            <Way href="/entries" className={css.primary}>{t("BACK TO THE LIBRARY")}</Way>
          </Frame>
        ) : <Desk key={id && song && song !== "missing" ? JSON.stringify(formOf(song)) : "new"} id={id} before={id && song && song !== "missing" ? song : null} store={store} />}
    </main>
  );
}

function Desk({ id, before, store }: { id: string | null; before: QuizEntry | null; store: SongStore }) {
  const t = useT();
  const [origin, setOrigin] = useState<Form>(() => (before ? formOf(before) : empty()));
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
    form.options.forEach((option, i) => { if (!option.trim()) list.push({ field: `option-${i}`, name: say("answer {letter}", { letter: LETTERS[i] }) }); });
    if (!form.correct) list.push({ field: "correct", name: "the correct answer" });
    return list;
  }, [form, videoId, start]);
  const lacks = (field: string) => (asked && missing.some((item) => item.field === field)) || undefined;
  const options = form.options.map((option) => option.trim().toLowerCase());
  const others = form.options2.map((option, i) => option.trim().toLowerCase() || options[i]);
  const twins = [options, others].some((list) => list.some((option, i) => option && list.indexOf(option) !== i));
  const setPrompt = (prompt: string) => change({ prompt, prompt2: follow(prompt, origin.prompt, form.prompt2, origin.prompt2) });
  const setOption = (i: number, option: string) => change({
    options: form.options.map((old, k) => (k === i ? option : old)),
    options2: form.options2.map((old, k) => (k === i ? follow(option, origin.options[i], old, origin.options2[i]) : old)),
  });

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
    const other = otherOf(form.from), prompt2 = form.prompt2.trim() || commonQuestion(other, form.prompt) || "", options2 = form.options2.map((option) => option.trim() || null);
    const wording = { ...(prompt2 && { prompt_text: prompt2 }), ...(options2.some(Boolean) && { answer_options: options2 }) };
    try {
      const { song, problem: trouble } = await store.save({
        title: form.title.trim(), artist: form.artist.trim(), category: form.category.trim() || null, creator: form.creator.trim() || null,
        youtube_video_id: videoId, clip_start_seconds: start, clip_end_seconds: start + CLIP_SECONDS,
        playback_mode: form.mode, prompt_text: form.prompt.trim(), answer_options: form.options.map((option) => option.trim()), correct_answer: form.correct, is_active: true,
        translations: form.from === "fr" || Object.keys(wording).length ? { [other]: wording } : {},
      }, id, spare.current);
      if (trouble) {
        spare.current = song.id;
        setProblem(`${trouble}|Nothing is lost: a copy is kept in this browser. Try saving again.`);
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
        const next = { ...form, video: "", start: "0:00", title: "", artist: "", category: empty().category, options: ["", "", "", ""], options2: ["", "", "", ""] };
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
          <p className={css.restored} role="status">{t("Your unsaved work is back on the desk.")}
            <button type="button" onClick={() => { setForm(origin); setRestored(false); }}>{id ? t("Undo the changes") : t("Start over")}</button>
          </p>
        )}
      </div>
    <div ref={desk} className={css.desk}>
      <Section number="I" title={t("The video")} className={css.videoPart}>
        <Field label={t("YouTube link or video ID")} error={form.video.trim() && !videoId ? "This is not a YouTube link or video ID." : lacks("video") && "Paste a YouTube link or video ID."}>
          <input
            data-field="video" value={form.video} placeholder={t("https://www.youtube.com/watch?v=…")} inputMode="url" autoComplete="off" spellCheck={false}
            aria-invalid={lacks("video") || (form.video.trim() !== "" && !videoId) || undefined}
            onChange={(event) => {
              const video = event.target.value, at = startIn(video);
              setRequest(null);
              // A link to a moment in the video brings its start time along.
              change(at && start === 0 && videoIdIn(video) ? { video, start: formatTime(at) } : { video });
            }}
          />
        </Field>
        {videoId && found === "unknown" && <p className={css.warning}>{t("YouTube does not know this video, or its owner does not allow it on other pages. Play the clip to be sure.")}</p>}
        <Clip videoId={videoId} start={start ?? 0} end={(start ?? 0) + CLIP_SECONDS} mode={form.mode} request={videoId ? request : null} onPlay={() => setRequest((n) => (n ?? 0) + 1)} />
        <div className={css.timing}>
          <Field group label={t("Clip starts at")} error={start === null && "Use minutes and seconds, like 1:05."}>
            <span className={css.stepper}>
              <button type="button" aria-label={t("5 seconds earlier")} onClick={() => nudge(-5)}>−5</button>
              <button type="button" aria-label={t("1 second earlier")} onClick={() => nudge(-1)}>−1</button>
              <input data-field="start" value={form.start} placeholder="0:00" inputMode="text" aria-label={t("Clip starts at (minutes:seconds)")} aria-invalid={start === null || undefined} onChange={(event) => change({ start: event.target.value })} onBlur={() => { if (start !== null) change({ start: formatTime(start) }); }} />
              <button type="button" aria-label={t("1 second later")} onClick={() => nudge(1)}>+1</button>
              <button type="button" aria-label={t("5 seconds later")} onClick={() => nudge(5)}>+5</button>
            </span>
          </Field>
          <p>{t("Ends at")}{" "}<strong>{formatTime((start ?? 0) + CLIP_SECONDS)}</strong><small>{t("Every clip lasts {n} seconds", { n: CLIP_SECONDS })}</small></p>
        </div>
        {length !== CLIP_SECONDS && <p className={css.warning}>{t("This clip lasted {length} seconds until now. Saving makes it {n} seconds.", { length, n: CLIP_SECONDS })}</p>}
        <fieldset className={css.modePick}>
          <legend>{t("Players get")}</legend>
          {(["audio-only", "video-only", "audio-video"] as const).map((mode) => (
            <label key={mode}>
              <input type="radio" name="mode" value={mode} checked={form.mode === mode} onChange={() => change({ mode })} />
              <Icon name={mode} /><strong>{t.any(MODE_NAMES[mode])}</strong><small>{t.any(ABOUT_MODES[mode])}</small>
            </label>
          ))}
        </fieldset>
      </Section>

      <Section number="II" title={t("The song")} className={css.songPart}>
        <div className={css.pair}>
        <Field label={t("Title")} error={lacks("title") && "Every song needs a title."}><input data-field="title" value={form.title} aria-invalid={lacks("title")} onChange={(event) => change({ title: event.target.value })} /></Field>
        <Field label={t("Artist or band")} error={lacks("artist") && "Who plays it?"}><input data-field="artist" value={form.artist} aria-invalid={lacks("artist")} onChange={(event) => change({ artist: event.target.value })} /></Field>
        </div>
        {offer && (
          <p className={css.offer}><span>{t.rich("YouTube says {song}", { song: <><strong>{offer.title}</strong> · {offer.artist}</> })}</span>
            <button type="button" onClick={() => change({ title: offer.title, artist: offer.artist })}>{t("Use this")}</button>
          </p>
        )}
        <div className={css.pair}>
          <Field label={t("Category")} optional><input value={form.category} onChange={(event) => change({ category: event.target.value })} /></Field>
          <Field label={t("Added by")} optional><input value={form.creator} onChange={(event) => change({ creator: event.target.value })} /></Field>
        </div>
      </Section>

      <Section number="III" title={t("The question")} className={css.questionPart}>
        <Field label={t("Question")} error={lacks("prompt") && "What should the players answer?"}><input data-field="prompt" value={form.prompt} aria-invalid={lacks("prompt")} onChange={(event) => setPrompt(event.target.value)} /></Field>
        <fieldset className={css.options}>
          <legend>{t("Four answers. Touch a letter to crown the correct one.")}</legend>
          {LETTERS.map((letter, i) => (
            <div key={letter} className={css.option} data-letter={letter} data-right={i === right ? "" : undefined} data-lacks={lacks(`option-${i}`) || lacks("correct") ? "" : undefined}>
              <label title={t("{letter} is the correct answer", { letter })}>
                <input type="radio" name="correct" data-field={i === 0 ? "correct" : undefined} checked={i === right} aria-label={t("{letter} is the correct answer", { letter })} onChange={() => setCorrect(letter)} />
                <b>{letter}</b>
              </label>
              <input data-field={`option-${i}`} value={form.options[i]} aria-label={t("Answer {letter}", { letter })} placeholder={t("Answer {letter}", { letter })} aria-invalid={lacks(`option-${i}`)} onChange={(event) => setOption(i, event.target.value)} />
              {i === right && (!form.options[i].trim() && form.title.trim()
                ? <button type="button" className={css.fill} onClick={() => setOption(i, form.title.trim())}>{t("Use the title")}</button>
                : <span className={css.crown}><Icon name="check" />{t("CORRECT")}</span>)}
            </div>
          ))}
        </fieldset>
        <Other form={form} change={change} />
        {twins && <p className={css.warning}>{t("Two answers are the same.")}</p>}
        {!form.correct && <p className={css.warning}>{t("No correct answer is marked yet.")}</p>}
      </Section>

      <div className={css.saveBar}>
        <p role="status" data-tone={problem || (asked && missing.length) ? "bad" : undefined}>
          {(problem && problem.split("|").map(t.any).join(" ")) || (missing.length
            ? asked ? t("Complete all required fields before saving. Still missing: {list}.", { list: missing.map((item) => t.any(item.name)).join(", ") }) : missing.length === 1 ? t("1 thing left to fill in") : t("{n} things left to fill in", { n: missing.length })
            : id && !touched ? t("No changes yet") : t("Ready for the Library"))}
        </p>
        <Way href="/entries" className={css.quiet} onNavigate={() => { setForm(origin); memory.drafts.delete(id ?? "new"); }}>{t("CANCEL")}</Way>
        <button type="button" className={css.primary} data-ready={missing.length === 0 ? "" : undefined} disabled={saving} title={t("Ctrl + S")} onClick={() => void save()}>{saving ? t("SAVING…") : id ? t("SAVE CHANGES") : t("SAVE SONG")}</button>
      </div>
    </div>
    </>
  );
}

/** The same question for whoever plays in the other language. */
function Other({ form, change }: { form: Form; change: (part: Partial<Form>) => void }) {
  const t = useT();
  const other = otherOf(form.from), french = other === "fr";
  const [open, setOpen] = useState(() => Boolean(form.prompt2.trim() || form.options2.some((option) => option.trim())));
  return (
    <details className={css.other} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{french ? t("In French") : t("In English")}<small>{" "}{t("optional")}</small></summary>
      <p>{t("Leave empty what stays the same in both languages: titles, names, words from the song. Then the answer above is shown.")}</p>
      <input lang={other} value={form.prompt2} aria-label={french ? t("The question in French") : t("The question in English")} placeholder={commonQuestion(other, form.prompt) ?? form.prompt} onChange={(event) => change({ prompt2: event.target.value })} />
      {LETTERS.map((letter, i) => (
        <label key={letter} data-letter={letter}><b aria-hidden>{letter}</b>
          <input lang={other} value={form.options2[i]} aria-label={t("Answer {letter} in the other language", { letter })} placeholder={form.options[i] || t("same as above")} onChange={(event) => change({ options2: form.options2.map((option, k) => (k === i ? event.target.value : option)) })} />
        </label>
      ))}
      <label className={css.from}>{t("I write this question in")}
        <select value={form.from} onChange={(event) => change({ from: event.target.value as Language })}><option value="en">{t("English")}</option><option value="fr">{t("French")}</option></select>
      </label>
    </details>
  );
}

function Section({ number, title, className, children }: { number: string; title: string; className: string; children: ReactNode }) {
  return <section className={className} aria-label={title}><Frame className={css.section}><h2><b aria-hidden>{number}</b>{title}</h2>{children}</Frame></section>;
}

/** `group`: several controls under one name, which a click on the name must not press. */
function Field({ label, optional, group, error, children }: { label: string; optional?: boolean; group?: boolean; error?: string | false; children: ReactNode }) {
  const t = useT();
  const Tag = group ? "div" : "label";
  return <Tag className={css.field}><span>{label}{optional && <small>{" "}{t("optional")}</small>}</span>{children}{error && <em role="alert">{t.any(String(error))}</em>}</Tag>;
}

/** The song has joined the archive. It never stands in the way: the desk is ready for the next. */
function Seal({ song, edited, onClose }: { song: QuizEntry; edited: boolean; onClose: () => void }) {
  const t = useT();
  return (
    <div className={css.seal} role="status">
      <span className={css.wax}><LyreMark /></span>
      <Still videoId={song.youtube_video_id} />
      <p><small>{edited ? t("THE LIBRARY KEEPS YOUR CHANGES") : t("ADDED TO THE LIBRARY")}</small><strong>{song.title}</strong><span>{song.artist}</span></p>
      <Way href="/entries" className={css.quiet}>{t("SEE IT IN THE LIBRARY")}</Way>
      <button type="button" className={css.close} aria-label={t("Close")} onClick={onClose}><Icon name="close" /></button>
    </div>
  );
}
