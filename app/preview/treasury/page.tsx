"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";

import { Library } from "@/components/treasury/Library";
import { Scriptorium } from "@/components/treasury/Scriptorium";
import { LeadContext, Treasury } from "@/components/treasury/Treasury";
import { LETTERS } from "@/lib/song-entry";
import type { SongStore } from "@/lib/song-store";
import type { PlaybackMode, QuizEntry } from "@/types/game";

// The Library and the Scriptorium with invented songs: no login, no database, nothing is kept.
// ?room=library|scriptorium, &songs=300, &edit=song-3, &case=loading|empty|unreachable|refused, &bare
const CASES = ["normal", "loading", "empty", "unreachable", "refused"] as const;
type Case = (typeof CASES)[number];

const KNOWN: [string, string, string, string][] = [
  ["Big Buck Bunny", "Blender Foundation", "aqz-KE-bpKQ", "Films"], ["Sintel", "Jan Morgenstern", "eRsGyueVLvQ", "Films"], ["Tears of Steel", "Joram Letwory", "R6MlUcmOul8", "Science fiction"],
  ["Elephants Dream", "Jan Morgenstern", "TLkA0RELQ1g", "Films"], ["Cosmos Laundromat", "Archive", "Y-rmzh0PI3c", "Films"], ["Spring", "Torin Borrowdale", "WhWc3b3KhnY", "Fantasy"],
  ["Sprite Fright", "Vivien Villani", "_cMxraX_5RE", "Fantasy"], ["Charge", "Olga Kholodna", "UXqq0ZvbOnk", "Science fiction"], ["Agent 327", "Francesco Siddi", "mN0zPOpADL4", "Films"], ["Coffee Run", "Hjalti Hjálmarsson", "PVGeM40dABA", "Films"],
];
const MODES: PlaybackMode[] = ["audio-only", "audio-video", "video-only"];

function invent(count: number): QuizEntry[] {
  return [...Array(count)].map((_, i) => {
    const [title, artist, video, category] = KNOWN[i % KNOWN.length];
    const song: QuizEntry = {
      id: `song-${i + 1}`, title: i < KNOWN.length ? title : `${title}, part ${Math.floor(i / KNOWN.length) + 1}`, artist, category, creator: i % 3 ? "Keevy" : "Soph", youtube_video_id: video,
      clip_start_seconds: 20 + (i * 17) % 130, clip_end_seconds: 35 + (i * 17) % 130, playback_mode: MODES[(i * 7) % 3], prompt_text: "Which film does this music belong to?",
      answer_options: LETTERS.map((_, k) => KNOWN[(i + k * 3) % KNOWN.length][0]), correct_answer: "A", created_at: new Date(Date.UTC(2026, 11, 24) - i * 3_600_000).toISOString(),
    };
    if (i === 4) return { ...song, title: "Supercalifragilisticexpialidocious (From “Mary Poppins”, Remastered 2004 Anniversary Edition, Extended Version)", artist: "Julie Andrews, Dick Van Dyke, The Pearlie Chorus & The Royal Philharmonic Orchestra", answer_options: ["Supercalifragilisticexpialidocious (From Mary Poppins, Remastered 2004)", "Everything I Do, I Do It for You", "It's the End of the World as We Know It (And I Feel Fine)", "Zombie"] };
    if (i === 7) return { ...song, title: null, artist: null, category: null, creator: null, youtube_video_id: "", prompt_text: "", answer_options: ["Only one answer"], correct_answer: "" };
    if (i === 8) return { ...song, id: "local-song", correct_answer: song.answer_options[2], clip_end_seconds: song.clip_start_seconds + 22 };
    return song;
  });
}

function keep(first: QuizEntry[], what: Case): SongStore {
  let songs = first, next = 1000;
  const pause = () => new Promise((resolve) => setTimeout(resolve, 350));
  return {
    list: async () => {
      if (what === "loading") return new Promise(() => {});
      await pause();
      return what === "unreachable" ? { songs: songs.slice(0, 2), problem: "The browser could not reach the database." } : { songs: what === "empty" ? [] : songs, problem: "" };
    },
    find: async (id) => songs.find((song) => song.id === id) ?? null,
    save: async (fields, id) => {
      await pause();
      const song = { ...fields, id: id ?? `song-${next++}`, created_at: new Date().toISOString() };
      if (what === "refused") return { song: { ...song, id: "local-copy" }, problem: "Not allowed. If you are the host, sign in again." };
      songs = [song, ...songs.filter((other) => other.id !== id)];
      return { song, problem: "" };
    },
    remove: async (id) => {
      await pause();
      if (what === "refused") throw new Error("Not allowed. If you are the host, sign in again.");
      songs = songs.filter((song) => song.id !== id);
    },
  };
}

function Rooms() {
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const what = CASES.find((name) => name === params.get("case")) ?? "normal";
  const store = useMemo(() => keep(invent(Number(params.get("songs") ?? 43)), what), [params, what]);
  const [where, setWhere] = useState(() => (params.get("room") === "scriptorium" || params.has("edit") ? `/submit${params.has("edit") ? `?edit=${params.get("edit")}` : ""}` : "/entries"));
  const desk = where.startsWith("/submit"), id = where.split("edit=")[1] ?? null;
  return (
    <LeadContext value={(href) => { if (href !== "/") setWhere(href); }}>
      <Treasury room={desk ? "scriptorium" : "library"}>
        {desk ? <Scriptorium key={id ?? "new"} id={id} store={store} /> : <Library store={store} />}
      </Treasury>
      {!params.has("bare") && (
        <nav style={{ position: "fixed", zIndex: 10, left: 8, bottom: 8, display: "flex", gap: 10, padding: "4px 10px", fontSize: 13, background: "rgba(0,0,0,.75)" }}>
          {CASES.map((name) => <a key={name} href={`/preview/treasury?case=${name}&room=${desk ? "scriptorium" : "library"}`} style={{ color: name === what ? "#e9bd62" : "#fff" }}>{name}</a>)}
          <a href="/preview/treasury?songs=1500" style={{ color: "#c79bff" }}>1500 songs</a>
        </nav>
      )}
    </LeadContext>
  );
}

export default dynamic(() => Promise.resolve(Rooms), { ssr: false });
