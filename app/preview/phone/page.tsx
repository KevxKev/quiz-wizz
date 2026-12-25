"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";

import { PhoneJoin } from "@/components/phone/PhoneJoin";
import { PhoneHall, PhoneLobby, PhoneNotice, PhoneOpening, PhoneQuestion, PhoneReveal, PhoneStandings, PhoneWorthy, type RoundChoice } from "@/components/phone/PhoneScreens";
import { PhoneReturn } from "@/components/phone/PhoneReturn";
import { PhoneStage } from "@/components/phone/PhoneShell";
import { phoneMarksFor } from "@/lib/ceremony";
import { usePassed } from "@/lib/use-passed";
import { useSecondsLeft } from "@/lib/use-seconds-left";

// The phone's screens with made-up data: no room and no database. For a real phone or a narrow
// window: /preview/phone?state=question, plus &seconds=20&text=long, &answer=right, wrong or
// none, &place=1&players=8&tie, &ready, &voted; &songs=42 for a registered player with a library,
// &library=Kev for whose song it was, &rule=contributed or authored. &bare hides the row of buttons.
const STATES = ["join", "taken", "already", "waiting", "lobby", "opening", "intro", "question", "reveal", "worthy", "hall", "standings", "loading", "expired", "removed", "offline", "notice"] as const;
type State = (typeof STATES)[number];
const OPTIONS = ["Blinding Lights", "I Took A Pill In Ibiza", "Someone Like You", "Levitating"];
const LONG = ["Supercalifragilisticexpialidocious (From Mary Poppins, Remastered 2004)", "Everything I Do, I Do It for You", "It's the End of the World as We Know It", "Zombie"];

const opened = Date.now();

function Screens() {
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const [{ state, at }, setPart] = useState<{ state: State; at: number }>(() => ({ state: STATES.find((s) => s === params.get("state")) ?? "join", at: opened }));
  const go = (next: State) => { setPicked(null); setVote(null); setReady(false); setCrossing(false); setPart(() => ({ state: next, at: Date.now() })); };
  const [typed, setTyped] = useState({ code: params.get("room") ?? "KEU8D", name: "" });
  const [crossing, setCrossing] = useState(false);
  const [ready, setReady] = useState(params.has("ready") || params.has("voted"));
  const [rounds, setRounds] = useState<RoundChoice>(5);
  const [picked, setPicked] = useState<string | null>(params.get("picked"));
  const [vote, setVote] = useState<boolean | null>(params.has("voted") ? true : null);
  const [answer, setAnswer] = useState(params.get("answer") ?? "right");
  const [place, setPlace] = useState(Math.max(0, Number(params.get("place") ?? 1) - 1));

  const long = params.get("text") === "long", options = long ? LONG : OPTIONS;
  const players = Math.max(place + 1, Number(params.get("players") ?? 8));
  const seconds = state === "opening" ? 12 : Number(params.get("seconds") ?? 15);
  const name = typed.name || (long ? "Maximilian-Leon" : "Keevy");
  const left = useSecondsLeft(at + seconds * 1000);
  const marks = useMemo(() => phoneMarksFor(players), [players]);
  const told = usePassed(state === "hall" ? at - Number(params.get("after") ?? 0) * 1000 : null, marks);
  useEffect(() => {
    if (!crossing) return;
    const timer = window.setTimeout(() => { setCrossing(false); setPart({ state: "lobby", at: Date.now() }); }, 1000);
    return () => window.clearTimeout(timer);
  }, [crossing]);

  const [bring, setBring] = useState(false), songs = Number(params.get("songs") ?? 0), registered = params.has("songs");
  const music = registered ? { songs, contributes: bring, onChange: setBring } : null;
  const rule = params.get("rule") === "contributed" ? "contributed" : params.get("rule") === "authored" ? "authored" : null;
  const screen = (() => {
    switch (state) {
      case "join": return <PhoneJoin roomCode={typed.code} nickname={typed.name} onRoomCode={(code) => setTyped((t) => ({ ...t, code }))} onNickname={(n) => setTyped((t) => ({ ...t, name: n }))} account={registered ? { playerName: "Kev", songs } : null} onAccount={() => {}} onJoin={() => setCrossing(true)} joining={false} crossing={crossing} problem={params.has("problem") ? "Nickname already taken in this room." : ""} />;
      case "lobby": return <PhoneLobby code="KEU8D" nickname={name} ready={ready} readyCount={(ready ? 1 : 0) + 3} players={players} totalRounds={rounds} music={music} onReady={() => setReady(true)} onSelectRounds={setRounds} onStart={() => go("opening")} />;
      case "opening": return <PhoneOpening key={at} round={1} totalRounds={5} secondsLeft={left} since={0} />;
      case "intro": return <PhoneOpening round={Number(params.get("round") ?? 3)} totalRounds={5} secondsLeft={1} since={0} />;
      case "question": return <PhoneQuestion round={2} totalRounds={5} question={long ? "Which legendary artist recorded this song for the soundtrack of a film from the nineties?" : "What is the name of this song?"} options={options} selected={picked} secondsLeft={left} startsAt={at} endsAt={at + seconds * 1000} clockKnown problem={params.has("problem") ? "Too late: this round is closed." : null} onAnswer={setPicked} />;
      case "reveal": return <PhoneReveal key={at} round={2} totalRounds={5} options={options} correct="B" mine={answer === "right" ? "B" : answer === "wrong" ? "A" : null} gain={answer === "right" ? (rule ? 75 : 146) : 0} rule={rule} library={params.get("library")} title={long ? "(Everything I Do) I Do It for You (From “Robin Hood: Prince of Thieves”)" : "I Took A Pill In Ibiza (Seeb Remix)"} artist={long ? "Bryan Adams" : "Mike Posner"} vote={vote} onVote={setVote} />;
      case "worthy": return <PhoneWorthy title={long ? "(Everything I Do) I Do It for You (From “Robin Hood: Prince of Thieves”)" : "I Took A Pill In Ibiza (Seeb Remix)"} artist="Mike Posner" />;
      case "hall": return <PhoneHall told={told} players={players} voters={Number(params.get("voters") ?? players)} nickname={name} place={place} score={params.has("tie") && place < 2 ? 728 : Math.max(0, 728 - place * 41)} champion={{ nickname: place === 0 ? name : long ? "Persephone Great" : "Persephone", score: 728 }} bySpeed={params.has("tie")} music={music} again={ready} votes={ready ? 3 : 2} onAgain={() => setReady(true)} />;
      case "standings": return <PhoneStandings rows={["Persephone", name, "Darius", "Soph"].map((nickname, i) => ({ id: nickname, nickname, score: 450 - i * 70, gain: i % 2 ? 0 : 120, me: i === 1 }))} />;
      case "taken": return <PhoneReturn step="taken" nickname={name} onMe={() => go("waiting")} onOther={() => go("join")} />;
      case "already": return <PhoneReturn step="already" nickname={name} onContinue={() => go("lobby")} onOther={() => go("join")} />;
      case "waiting": return <PhoneReturn step="waiting" nickname={name} number={47} problem={params.has("problem") ? "Connection lost. Trying again…" : ""} onCancel={() => go("join")} />;
      case "removed": return <PhoneNotice title="You have left Olympus" message="The host removed you from this room. You can ask to come back with the same name." action={{ label: "JOIN AGAIN", href: "/preview/phone" }} />;
      case "notice": return <PhoneLobby code="KEU8D" nickname={name} ready readyCount={4} players={8} totalRounds={rounds} onReady={() => {}} onSelectRounds={setRounds} onStart={() => {}} notice={params.has("good") ? "Connected again" : "Someone asks the host to play as you. Is it not you? Tell the host!"} good={params.has("good")} />;
      case "loading": return <PhoneNotice title="One moment" message="Finding your place on Olympus" busy />;
      case "expired": return <PhoneNotice title="This room has closed" message="If the night goes on, the code of the new room is on the TV." action={{ label: "JOIN AGAIN", href: "/preview/phone" }} />;
      case "offline": return <PhoneNotice title="Olympus is out of reach" message="No connection to the game. Check your Wi-Fi and try again." action={{ label: "TRY AGAIN", onClick: () => go("loading") }} />;
    }
  })();

  return (
    <>
      <PhoneStage>{screen}</PhoneStage>
      {!params.has("bare") && (
        <nav style={{ position: "fixed", zIndex: 10, left: 0, right: 0, top: 0, display: "flex", gap: 6, overflowX: "auto", padding: "4px 6px", background: "rgba(0,0,0,.6)" }}>
          {STATES.map((s) => <button key={s} type="button" onClick={() => go(s)} style={{ padding: "3px 8px", fontSize: 12, color: s === state ? "#e9bd62" : "#fff", border: "1px solid currentColor", background: "none" }}>{s}</button>)}
          {state === "reveal" && <button type="button" onClick={() => setAnswer((a) => (a === "right" ? "wrong" : a === "wrong" ? "none" : "right"))} style={{ fontSize: 12, color: "#c79bff" }}>{answer}</button>}
          {state === "hall" && <button type="button" onClick={() => { setPlace((p) => (p + 1) % 5); setPart({ state: "hall", at: Date.now() }); }} style={{ fontSize: 12, color: "#c79bff" }}>place {place + 1}</button>}
        </nav>
      )}
    </>
  );
}

// Browser only: it reads its opening state from the address.
const PhonePreview = dynamic(() => Promise.resolve(Screens), { ssr: false });
export default function PhonePreviewPage() {
  return <PhonePreview />;
}
