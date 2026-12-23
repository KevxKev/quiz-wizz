"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";

import type { TimedYouTubePlayerHandle } from "@/components/host/TimedYouTubePlayer";

import { AdminGate } from "@/components/AdminGate";
import { Btn, G, ModeBadge, Panel, TX } from "@/components/olympus";
import { TimedYouTubePlayer } from "@/components/host/TimedYouTubePlayer";
import {
  createLocalQuizEntry,
  mergeQuizEntries,
  readStoredQuizEntries,
  upsertStoredQuizEntry,
} from "@/lib/room";
import {
  formatSupabaseErrorMessage,
  getSupabaseBrowserClient,
  getSupabaseSetupMessage,
} from "@/lib/supabase";
import type { QuizEntry } from "@/types/game";

function parseMMSS(input: string): number {
  const clean = input.trim();
  const parts = clean.split(":");
  if (parts.length === 2) {
    const m = parseInt(parts[0] ?? "0", 10);
    const s = parseInt(parts[1] ?? "0", 10);
    return Math.max(0, (isNaN(m) ? 0 : m) * 60 + (isNaN(s) ? 0 : s));
  }
  const n = parseInt(clean, 10);
  return isNaN(n) ? 0 : Math.max(0, n);
}

function parseVideoId(input: string) {
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const m1 = trimmed.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
  if (m1?.[1]) return m1[1];
  const m2 = trimmed.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
  return m2?.[1] ?? trimmed;
}

function toMMSS(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export default function SubmitPage() {
  return (
    // Only the signed-in host (Kevin) can add or edit songs.
    <AdminGate>
      <Suspense fallback={<main style={{ minHeight: "100vh", padding: "32px" }} />}>
        <SubmitPageInner />
      </Suspense>
    </AdminGate>
  );
}

function SubmitPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get("edit");
  const isEditing = !!editId;
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const playerRef = useRef<TimedYouTubePlayerHandle>(null);

  const [mode, setMode] = useState("audio-only");
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [creator, setCreator] = useState("");
  const [category, setCategory] = useState("Music");
  const [videoInput, setVideoInput] = useState("");
  const [startTimeStr, setStartTimeStr] = useState("0:00");
  const [promptText, setPromptText] = useState("Which song is currently playing?");
  const [options, setOptions] = useState(["", "", "", ""]);
  const [correct, setCorrect] = useState("A");
  const [status, setStatus] = useState("Fill all details and save to the vault.");
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(false);

  const startSeconds = parseMMSS(startTimeStr);
  const endSeconds = startSeconds + 15;
  const videoId = parseVideoId(videoInput);

  // Load existing entry when in edit mode
  useEffect(() => {
    if (!editId) return;
    let cancelled = false;
    void (async () => {
      // Try Supabase first, fall back to local storage
      let entry: QuizEntry | null = null;
      if (supabase) {
        try {
          const { data } = await supabase.from("quiz_entries").select("*").eq("id", editId).single();
          if (data && !cancelled) entry = data as QuizEntry;
        } catch { /* fall through to local */ }
      }
      if (!entry) {
        entry = readStoredQuizEntries().find((e) => e.id === editId) ?? null;
      }
      if (!entry || cancelled) return;
      setTitle(entry.title ?? "");
      setArtist(entry.artist ?? "");
      setCategory(entry.category ?? "Music");
      setCreator(entry.creator ?? "");
      setVideoInput(entry.youtube_video_id ?? "");
      setStartTimeStr(toMMSS(entry.clip_start_seconds ?? 0));
      setMode(entry.playback_mode ?? "audio-only");
      setPromptText(entry.prompt_text ?? "Which song is currently playing?");
      setOptions(Array.isArray(entry.answer_options) && entry.answer_options.length === 4 ? entry.answer_options : ["", "", "", ""]);
      setCorrect(entry.correct_answer ?? "A");
      setStatus("Editing existing entry.");
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);

  // Auto-fill title and artist from YouTube oEmbed when a valid video ID is detected
  useEffect(() => {
    if (!videoId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`,
        );
        if (!res.ok || cancelled) return;
        const data = await res.json() as { title?: string; author_name?: string };
        if (cancelled) return;
        if (data.title && !title.trim()) setTitle(data.title);
        if (data.author_name && !artist.trim()) setArtist(data.author_name);
      } catch {
        // silently ignore — user can fill manually
      }
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  const setOptionAt = (idx: number, value: string) => {
    setOptions((prev) => {
      const next = [...prev];
      next[idx] = value;
      return next;
    });
  };

  const canSave =
    !!videoId &&
    title.trim().length > 0 &&
    artist.trim().length > 0 &&
    promptText.trim().length > 0 &&
    options.every((o) => o.trim().length > 0);

  const saveEntry = async () => {
    if (!supabase) {
      setStatus(getSupabaseSetupMessage());
      return;
    }

    if (!canSave) {
      setStatus("Complete all required fields before saving.");
      return;
    }

    setSaving(true);
    setStatus("Saving entry...");

    try {
      const payload = {
        title: title.trim(),
        artist: artist.trim(),
        category: category.trim() || null,
        creator: creator.trim() || null,
        youtube_video_id: videoId,
        clip_start_seconds: Math.max(0, Math.floor(startSeconds)),
        clip_end_seconds: Math.max(1, Math.floor(endSeconds)),
        playback_mode: mode,
        prompt_text: promptText.trim(),
        answer_options: options.map((o) => o.trim()),
        correct_answer: correct,
        is_active: true,
      };

      const { data, error } = isEditing && editId
        ? await supabase.from("quiz_entries").update(payload).eq("id", editId).select("*").single()
        : await supabase.from("quiz_entries").insert(payload).select("*").single();
      if (error) throw error;

      if (data) {
        upsertStoredQuizEntry({
          ...(data as QuizEntry),
          answer_options: Array.isArray(data.answer_options) ? (data.answer_options as string[]) : options.map((o) => o.trim()),
        });
      }

      setStatus(isEditing ? "Entry updated." : "Saved to vault.");
      if (!isEditing) {
        setOptions(["", "", "", ""]);
        setTitle("");
        setArtist("");
        setCategory("Music");
        setVideoInput("");
        setStartTimeStr("0:00");
      }
    } catch (error) {
      const localFallback = createLocalQuizEntry({
        title: title.trim() || null,
        artist: artist.trim() || null,
        category: category.trim() || null,
        creator: creator.trim() || null,
        youtube_video_id: videoId,
        clip_start_seconds: Math.max(0, Math.floor(startSeconds)),
        clip_end_seconds: Math.max(1, Math.floor(endSeconds)),
        playback_mode: mode as "audio-only" | "video-only" | "audio-video",
        prompt_text: promptText.trim(),
        answer_options: options.map((o) => o.trim()),
        correct_answer: correct,
        is_active: true,
      } as Parameters<typeof createLocalQuizEntry>[0]);
      upsertStoredQuizEntry(localFallback);
      const mergedCount = mergeQuizEntries(readStoredQuizEntries()).length;
      setStatus(`${formatSupabaseErrorMessage(error, "Could not save entry.")} Saved locally instead. Vault local count: ${mergedCount}.`);
    } finally {
      setSaving(false);
    }
  };

  const labelStyle: React.CSSProperties = {
    fontSize: 11,
    letterSpacing: ".18em",
    color: `${TX}44`,
    display: "block",
    marginBottom: 6,
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "11px 14px",
    background: "rgba(255,255,255,.05)",
    border: `1.5px solid ${G}33`,
    borderRadius: 8,
    color: TX,
    fontFamily: "Plus Jakarta Sans,sans-serif",
    fontSize: 14,
    outline: "none",
  };

  const sectionHead: React.CSSProperties = {
    fontFamily: "Cinzel,serif",
    fontSize: 13,
    color: `${G}99`,
    letterSpacing: ".2em",
    marginBottom: 14,
    paddingBottom: 6,
    borderBottom: `1px solid ${G}18`,
  };

  return (
    <main className="submit-main" style={{ minHeight: "100vh", padding: "32px 40px", maxWidth: 960, margin: "0 auto" }}>
      <style>{`
        @media (max-width: 640px) {
          .submit-main { padding: 20px 16px !important; }
          .submit-grid { grid-template-columns: 1fr !important; }
        }
      `}</style>
      <div style={{ marginBottom: 28 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
          <button
            type="button"
            onClick={() => router.back()}
            style={{
              background: "none",
              border: `1px solid ${G}33`,
              borderRadius: 6,
              color: `${TX}55`,
              fontSize: 12,
              padding: "6px 14px",
              letterSpacing: ".08em",
              cursor: "pointer",
            }}
          >
            {'<- Back'}
          </button>
          <Link href="/entries" style={{ textDecoration: "none" }}>
            <span
              style={{
                background: "rgba(100,60,200,.15)",
                border: "1px solid rgba(140,90,255,.3)",
                borderRadius: 6,
                color: "#C8A0FF",
                fontSize: 12,
                padding: "6px 14px",
                letterSpacing: ".08em",
                cursor: "pointer",
              }}
            >
              Access Vault
            </span>
          </Link>
        </div>
        <h1 style={{ fontFamily: "Cinzel,serif", fontSize: 32, fontWeight: 900, color: TX, letterSpacing: ".08em", margin: "0 0 4px" }}>
          {isEditing ? "Edit Quiz Entry" : "Add Quiz Entry"}
        </h1>
        <p style={{ color: `${TX}44`, fontSize: 14 }}>{isEditing ? "Update the entry details below." : "Create a new timed music clip for the quiz vault."}</p>
      </div>

      <div className="submit-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <Panel style={{ padding: "22px" }}>
            <div style={sectionHead}>VIDEO SOURCE</div>
            <label style={labelStyle}>YOUTUBE URL OR VIDEO ID</label>
            <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
              <input style={inputStyle} value={videoInput} onChange={(e) => setVideoInput(e.target.value)} placeholder="https://www.youtube.com/watch?v=..." />
              <Btn onClick={() => setPreview((v) => !v)} variant="ghost" size="sm">
                {preview ? "Hide" : "Preview"}
              </Btn>
            </div>
            {preview && videoId && (
              <div style={{ width: "100%", marginTop: 8 }}>
                <div style={{ width: "100%", height: 220 }}>
                  <TimedYouTubePlayer
                    ref={playerRef}
                    videoId={videoId}
                    startSeconds={startSeconds}
                    endSeconds={endSeconds}
                    playbackMode={mode as "audio-only" | "video-only" | "audio-video"}
                    naked
                  />
                </div>
                <button
                  type="button"
                  onClick={() => playerRef.current?.playClip()}
                  style={{
                    marginTop: 8,
                    width: "100%",
                    padding: "10px",
                    borderRadius: 8,
                    background: `${G}22`,
                    border: `1.5px solid ${G}55`,
                    color: G,
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: "pointer",
                    letterSpacing: ".08em",
                  }}
                >
                  ▶ Play Clip
                </button>
              </div>
            )}

            <div style={{ marginTop: 12 }}>
              <label style={labelStyle}>CLIP START TIME (MM:SS)</label>
              <input
                style={inputStyle}
                value={startTimeStr}
                onChange={(e) => setStartTimeStr(e.target.value)}
                placeholder="0:00"
              />
            </div>
          </Panel>

          <Panel style={{ padding: "22px" }}>
            <div style={sectionHead}>PLAYBACK MODE</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {[
                { value: "audio-only", label: "Audio Only" },
                { value: "video-only", label: "Video Only" },
                { value: "audio-video", label: "Audio + Video" },
              ].map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setMode(m.value)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "13px 16px",
                    borderRadius: 10,
                    background: mode === m.value ? "rgba(201,151,58,.12)" : "rgba(255,255,255,.03)",
                    border: `1.5px solid ${mode === m.value ? `${G}66` : "rgba(255,255,255,.1)"}`,
                    cursor: "pointer",
                    color: TX,
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: 14 }}>{m.label}</span>
                  {mode === m.value && <span style={{ color: G }}>SELECTED</span>}
                </button>
              ))}
            </div>
          </Panel>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <Panel style={{ padding: "22px" }}>
            <div style={sectionHead}>SONG DETAILS</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <label style={labelStyle}>SONG TITLE</label>
                <input style={inputStyle} value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div>
                <label style={labelStyle}>ARTIST / BAND</label>
                <input style={inputStyle} value={artist} onChange={(e) => setArtist(e.target.value)} />
              </div>
              <div>
                <label style={labelStyle}>CATEGORY</label>
                <input style={inputStyle} value={category} onChange={(e) => setCategory(e.target.value)} />
              </div>
              <div>
                <label style={labelStyle}>CREATOR</label>
                <input style={inputStyle} value={creator} onChange={(e) => setCreator(e.target.value)} />
              </div>
              <div>
                <label style={labelStyle}>PROMPT TEXT</label>
                <input style={inputStyle} value={promptText} onChange={(e) => setPromptText(e.target.value)} />
              </div>
            </div>
          </Panel>

          <Panel style={{ padding: "22px" }}>
            <div style={sectionHead}>ANSWER OPTIONS</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {(["A", "B", "C", "D"] as const).map((letter, i) => (
                <div key={letter} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <button
                    type="button"
                    onClick={() => setCorrect(letter)}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 8,
                      background: correct === letter ? G : "rgba(255,255,255,.05)",
                      border: `1.5px solid ${correct === letter ? G : `${G}33`}`,
                      color: correct === letter ? "#07051a" : G,
                      fontFamily: "Cinzel,serif",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    {letter}
                  </button>
                  <input
                    style={{ ...inputStyle, flex: 1 }}
                    value={options[i]}
                    onChange={(e) => setOptionAt(i, e.target.value)}
                    placeholder={`Option ${letter}`}
                  />
                  {correct === letter && <span style={{ fontSize: 11, color: "#4CC870", fontWeight: 600 }}>Correct</span>}
                </div>
              ))}
            </div>
            <p style={{ color: `${TX}33`, fontSize: 11, marginTop: 10 }}>Selected correct answer is stored as its letter.</p>
          </Panel>

          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center" }}>
            <ModeBadge mode={mode} />
            <Link href="/entries" style={{ textDecoration: "none" }}>
              <Btn variant="dark" size="sm">Cancel</Btn>
            </Link>
            <Btn onClick={() => void saveEntry()} size="md" disabled={saving || !canSave}>
              {saving ? (isEditing ? "Updating..." : "Saving...") : (isEditing ? "Update Entry" : "Save Entry")}
            </Btn>
          </div>
          <p style={{ color: `${TX}aa`, fontSize: 13, textAlign: "right" }}>{status}</p>
        </div>
      </div>
    </main>
  );
}
