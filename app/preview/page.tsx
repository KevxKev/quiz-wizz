"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  Avatar, Btn, Columns, G, Laurel,
  Panel, Ring, StarField, TX,
} from "@/components/olympus";
import { lobbyLight, TvLobby } from "@/components/host/TvLobby";
import { TempleRehearsal, TvTemple } from "@/components/host/TvTemple";
import { votesNeeded, type Standing } from "@/components/host/standings";
import { HallRehearsal, TvHall, type Finalist } from "@/components/host/TvHall";
import { TvGate } from "@/components/host/TvGate";
import { TvMenu } from "@/components/host/TvMenu";
import { TvSummoning } from "@/components/host/TvSummoning";
import { TvWorld } from "@/components/host/TvWorld";
import { WorldStage } from "@/components/host/WorldStage";
import { VaultGate, type VaultGateProps } from "@/components/AdminGate";
import { ClosedGate } from "@/components/HostGate";
import { useSecondsLeft } from "@/lib/use-seconds-left";
import type { Show } from "@/components/olympus3d/CameraRig";
import type { PlaybackMode } from "@/types/game";

// ─── Mock data ───────────────────────────────────────────────────────────────

const MOCK_PLAYERS = [
  { id: "1", player_id: "p1", nickname: "Keevy",   score: 450, gain: 150, is_host: false, is_ready: true,  worthy_vote: true  },
  { id: "2", player_id: "p2", nickname: "Darius",  score: 300, gain: 0,   is_host: false, is_ready: true,  worthy_vote: false },
  { id: "3", player_id: "p3", nickname: "Soph",    score: 250, gain: 100, is_host: false, is_ready: false, worthy_vote: null  },
  { id: "4", player_id: "p4", nickname: "Marcus",  score: 150, gain: 0,   is_host: false, is_ready: false, worthy_vote: null  },
];

const MOCK_ROOM = { code: "KEU8D", current_round_number: 2, total_rounds: 5 };

const MOCK_ROUND = {
  prompt_text: "What is the name of this song?",
  answer_options: ["Blinding Lights", "I Took A Pill In Ibiza", "Someone Like You", "Levitating"],
  correct_answer: "B",
  entry_title: "I Took A Pill In Ibiza (Seeb Remix)",
  entry_artist: "Mike Posner",
  playback_mode: "audio-video" as const,
};

const MOCK_LEADERBOARD = MOCK_PLAYERS.filter(p => !p.is_host).sort((a, b) => b.score - a.score);

// ─── Phase renderers ─────────────────────────────────────────────────────────

const MANY_NAMES = ["Keevy", "Darius", "Soph", "Marcus", "Persephone", "Maximilian-Leon", "Jo", "Athena", "Orion", "Iris", "Calliope", "Hector", "Daphne", "Leandros", "Nyx", "Theo", "Ariadne", "Milo", "Selene", "Pan", "Echo", "Castor", "Pollux", "Thalia", "Evander", "Phoebe", "Lysander", "Rhea"];


const pageOpened = Date.now();
type PreviewPhase = "lobby" | "opening" | "intro" | "question" | "reveal" | "worthy" | "hall";
const PREVIEW_PHASES: PreviewPhase[] = ["opening", "intro", "question", "reveal", "worthy", "hall"];
const SECONDS: Record<PreviewPhase, number> = { lobby: 0, opening: 12, intro: 1, question: 15, reveal: 15, worthy: 360, hall: 0 };
const MODES: PlaybackMode[] = ["audio-video", "audio-only", "video-only"];
const LONG_OPTIONS = ["Supercalifragilisticexpialidocious (From Mary Poppins, Remastered 2004)", "Everything I Do, I Do It for You", "It's the End of the World as We Know It", "Zombie"];

type Case = "normal" | "ties" | "nobody right" | "nobody answered" | "first round";
const CASES: Case[] = ["normal", "ties", "nobody right", "nobody answered", "first round"];

/** Made-up scores that show every situation of the standings. */
function mockStandings(names: string[], kind: Case): Standing[] {
  const list = names.map((nickname, i) => {
    const before = kind === "first round" ? 0 : kind === "ties" ? 300 : Math.round((560 - i * 43 + (i % 3) * 61) * 1.6);
    const answer: Standing["answer"] = kind === "nobody answered" || (kind === "normal" && i % 5 === 3) ? "none" : kind === "nobody right" || (kind !== "ties" && i % 3 === 0 && i > 0) ? "wrong" : kind === "ties" && i % 2 ? "wrong" : "right";
    const gain = answer === "right" ? (kind === "ties" ? 125 : 102 + ((i * 29) % 47)) : 0;
    return { id: nickname, nickname, before, score: before + gain, gain, answer, was: 0, rank: 0 };
  });
  const placed = (by: "before" | "score") => new Map([...list].sort((a, b) => b[by] - a[by] || a.nickname.localeCompare(b.nickname)).map((p, i) => [p.id, i]));
  const was = placed("before"), rank = placed("score");
  return list.map((p) => ({ ...p, was: was.get(p.id)!, rank: rank.get(p.id)! })).sort((a, b) => a.rank - b.rank);
}

type Finish = "normal" | "tie for first" | "all equal" | "no points";
const FINISHES: Finish[] = ["normal", "tie for first", "all equal", "no points"];

/** Final results as the game would rank them: by score, then by the faster right answers. */
function mockFinal(names: string[], finish: Finish, votes: number): Finalist[] {
  return names.map((nickname, i) => ({
    id: nickname, nickname, again: i < votes,
    score: finish === "no points" ? 0 : finish === "all equal" ? 420 : Math.max(0, 1986 - (finish === "tie for first" && i === 1 ? 0 : i) * 97 - (i > 1 ? (i * 37) % 60 : 0)),
    averageMs: finish === "no points" ? null : 2100 + i * 340,
  }));
}

// Browser only: it reads its opening state from the address.
const PhaseWorld = dynamic(() => Promise.resolve(WorldWithMockPlayers), { ssr: false });

/** The real TV screens with made-up players and a coloured stand-in for the video. The address
    sets the state: ?players=5&ready=3 for the lobby, ?phase=question&mode=audio-only&answered=2,
    ?phase=reveal&votes=1&case=ties&text=long or ?phase=worthy for the temple,
    ?phase=hall&players=8&votes=3&finish=tie for first for the results. */
function WorldWithMockPlayers({ start, at }: { start: PreviewPhase; at: number }) {
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const asked = (key: string, fallback: number) => {
    const value = Number(params.get(key) ?? fallback);
    return Math.min(MANY_NAMES.length, Math.max(0, value || 0));
  };
  const [joined, setJoined] = useState(() => asked("players", 5));
  const [ready, setReady] = useState(() => asked("ready", 3));
  const [answered, setAnswered] = useState(() => asked("answered", 2));
  const [votes, setVotes] = useState(() => asked("votes", 1));
  const [kind, setKind] = useState<Case>(() => CASES.find((c) => c === params.get("case")) ?? "normal");
  const [finish, setFinish] = useState<Finish>(() => FINISHES.find((f) => f === params.get("finish")) ?? "normal");
  const [fromHall, setFromHall] = useState(false);
  const [rounds, setRounds] = useState<5 | 25 | 50>(5);
  const [mode, setMode] = useState<PlaybackMode>(() => MODES.find((m) => m === params.get("mode")) ?? "audio-video");
  // The database clock is not there, so this computer's clock decides, as `serverNow` does without one.
  const [{ phase, startedAt }, setPart] = useState<{ phase: PreviewPhase; startedAt: number }>(() => ({ phase: PREVIEW_PHASES.find((p) => p === params.get("phase")) ?? start, startedAt: at }));
  const endsAt = startedAt + SECONDS[phase] * 1000;
  const left = useSecondsLeft(endsAt);

  const go = useCallback((next: PreviewPhase) => setPart({ phase: next, startedAt: Date.now() }), []);
  useEffect(() => {
    if (phase !== "opening" && phase !== "intro") return;
    const timer = window.setTimeout(() => setPart({ phase: "question", startedAt: endsAt }), endsAt - Date.now());
    return () => window.clearTimeout(timer);
  }, [phase, endsAt]);
  const show = useMemo<Show>(() => {
    if (phase === "lobby") return { place: "sanctuary" };
    if (phase === "opening") return { place: "opening", startsAt: startedAt, endsAt };
    if (phase === "hall") return { place: "hall", since: startedAt, players: joined };
    return { place: "theatre", view: phase === "reveal" || phase === "worthy" ? phase : "question", since: startedAt };
  }, [phase, startedAt, endsAt, joined]);
  const long = params.get("text") === "long";
  const names = (long ? MANY_NAMES.map((n, i) => (i % 2 ? n : `${n} the Great`.padEnd(16, "W").slice(0, 16))) : MANY_NAMES).slice(0, Math.max(0, joined));
  const players = names.map((nickname, i) => ({ id: nickname, nickname, is_ready: phase !== "lobby" || i < ready, answered: phase === "question" && i < answered }));
  const revealing = phase === "reveal", needed = votesNeeded(joined);
  const step = (label: string, onClick: () => void) => (
    <button key={label} type="button" onClick={onClick} style={{ padding: "4px 10px", color: TX, background: "rgba(0,0,0,.5)", border: "1px solid rgba(255,255,255,.25)", cursor: "pointer", fontSize: 12 }}>{label}</button>
  );
  // As in the game, enough votes start the full song at once.
  const vote = () => {
    const next = Math.min(joined, votes + 1);
    setVotes(next);
    if (revealing && next >= needed) go("worthy");
  };
  return (
    <>
      <TvWorld
        show={show}
        {...lobbyLight(players)}
        encores={phase === "hall" ? votes : 0}
        listening={phase === "question" && mode === "audio-only"}
        stage={{ cheers: phase === "question" ? answered : 0, verdict: revealing ? 1 : null, standings: revealing, votes: revealing ? votes : 0, fervor: revealing ? Math.min(1, votes / needed) : 0 }}
      >
        {(phase === "lobby" || phase === "opening") && (
          <TvLobby
            roomCode={MOCK_ROOM.code}
            joinUrl="http://localhost:4100/join"
            qrCodeUrl="https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=http%3A%2F%2Flocalhost%3A4100%2Fjoin"
            players={players}
            totalRounds={rounds}
            creatingRoom={false}
            leaving={phase === "opening"}
            arriving={fromHall}
            onCreateRoom={() => setJoined(0)}
            onSelectRounds={setRounds}
            onStart={() => go("opening")}
          />
        )}
        <TempleRehearsal />
        <HallRehearsal />
        {phase === "hall" && (
          <TvHall
            ranking={mockFinal(names, finish, votes)}
            startedAt={startedAt}
            onSkip={() => setPart({ phase: "hall", startedAt: Date.now() - 60_000 })}
            onPlayAgain={() => { setVotes(0); go("opening"); }}
            onMainMenu={() => { setFromHall(true); go("lobby"); }}
          />
        )}
        {phase !== "lobby" && phase !== "hall" && (
          <TvTemple
            phase={phase}
            startedAt={startedAt}
            secondsLeft={left}
            totalSeconds={SECONDS[phase]}
            roundNumber={phase === "opening" || kind === "first round" ? 1 : MOCK_ROOM.current_round_number}
            totalRounds={rounds}
            roomCode={MOCK_ROOM.code}
            question={long ? "Which legendary artist recorded this song for the soundtrack of a film from the nineties?" : MOCK_ROUND.prompt_text}
            options={long ? LONG_OPTIONS : MOCK_ROUND.answer_options}
            mode={mode}
            players={players}
            reveal={phase === "reveal" || phase === "worthy" ? {
              correct: 1,
              title: long ? "(Everything I Do) I Do It for You (From “Robin Hood: Prince of Thieves”)" : MOCK_ROUND.entry_title,
              artist: long ? "Bryan Adams" : MOCK_ROUND.entry_artist,
              standings: mockStandings(names, kind),
              votes: names.map((_, i) => (i < votes ? true : i === joined - 1 ? false : null)),
            } : null}
            pictureOn={params.get("video") !== "off"}
            problem={params.get("video") === "off" && phase !== "opening" ? "YouTube is not sending this video." : null}
            onSkip={() => go(phase === "reveal" || phase === "worthy" ? "intro" : phase === "question" ? "reveal" : "question")}
          >
            <div style={{ height: "100%", background: "linear-gradient(120deg,#123c5c,#c2577a 45%,#f0b25a 70%,#2d1b58)" }} />
          </TvTemple>
        )}
      </TvWorld>
      <div data-preview-tools style={{ position: "absolute", top: 8, left: "50%", transform: "translateX(-50%)", zIndex: 20, display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center", width: "70%" }}>
        {phase === "lobby" ? [
          step("+ player", () => setJoined((n) => Math.min(MANY_NAMES.length, n + 1))),
          step("− player", () => setJoined((n) => Math.max(0, n - 1))),
          step("+ ready", () => setReady((n) => Math.min(MANY_NAMES.length, n + 1))),
          step("− ready", () => setReady((n) => Math.max(0, n - 1))),
        ] : [
          step("lobby", () => go("lobby")),
          step("opening", () => go("opening")),
          step("later round", () => go("intro")),
          step("question", () => go("question")),
          step("reveal", () => { setVotes(0); go("reveal"); }),
          step("worthy", () => go("worthy")),
          step("results", () => { setVotes(0); go("hall"); }),
          ...(phase === "hall" ? [
            step("+ vote", () => setVotes((n) => Math.min(joined, n + 1))),
            step("+ player", () => setJoined((n) => Math.min(MANY_NAMES.length, n + 1))),
            step("− player", () => setJoined((n) => Math.max(0, n - 1))),
            step(`scores: ${finish}`, () => { setFinish((f) => FINISHES[(FINISHES.indexOf(f) + 1) % FINISHES.length]); go("hall"); }),
          ] : []),
          ...(phase === "question" ? [
            step("+ answer", () => setAnswered((n) => Math.min(joined, n + 1))),
            step("no answers", () => setAnswered(0)),
            step(mode, () => setMode((m) => MODES[(MODES.indexOf(m) + 1) % MODES.length])),
          ] : []),
          ...(revealing ? [
            step("+ worthy vote", vote),
            step("no votes", () => setVotes(0)),
            step("+ player", () => setJoined((n) => Math.min(MANY_NAMES.length, n + 1))),
            step("− player", () => setJoined((n) => Math.max(1, n - 1))),
            step(`scores: ${kind}`, () => { setKind((k) => CASES[(CASES.indexOf(k) + 1) % CASES.length]); setVotes(0); go("reveal"); }),
          ] : []),
        ]}
      </div>
    </>
  );
}

// ─── The way to Olympus ──────────────────────────────────────────────────────

type Arrival = "menu" | "gate" | "problem" | "sign-in" | "altar" | "lobby";
const ARRIVALS: Arrival[] = ["menu", "gate", "problem", "sign-in", "altar", "lobby"];
const SIGN_INS: { name: string; state: VaultGateProps["state"]; message: string; busy: boolean }[] = [
  { name: "form", state: "signed-out", message: "", busy: false },
  { name: "wrong password", state: "signed-out", message: "Wrong username or password.", busy: false },
  { name: "signing in", state: "signed-out", message: "", busy: true },
  { name: "not allowed", state: "not-admin", message: "", busy: false },
  { name: "checking", state: "checking", message: "", busy: false },
  { name: "opening", state: "opening", message: "", busy: false },
];

/** Main menu, Divine Gate and Summoning without a database. ?arrival=menu, gate, problem,
    sign-in, altar or lobby; ?arrival=gate&open shows the gate wide open. Nothing here signs in or creates a room. */
function ArrivalScreens({ start }: { start: Arrival }) {
  const [stop, setStop] = useState<Arrival>(() => ARRIVALS.find((a) => a === new URLSearchParams(window.location.search).get("arrival")) ?? start);
  const [form, setForm] = useState(0);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState(false);
  const [typed, setTyped] = useState({ username: "", password: "" });
  useEffect(() => {
    if (!creating) return;
    const timer = window.setTimeout(() => { setCreating(false); setStop("lobby"); }, 900);
    return () => window.clearTimeout(timer);
  }, [creating]);
  const go = (next: Arrival) => { setForm(0); setCreating(false); setStop(next); };
  const mock = SIGN_INS[form];
  const button = (label: string, onClick: () => void, on = false) => (
    <button key={label} type="button" onClick={onClick} style={{ padding: "4px 10px", color: on ? G : TX, background: "rgba(0,0,0,.5)", border: `1px solid ${on ? G : "rgba(255,255,255,.25)"}`, cursor: "pointer", fontSize: 12 }}>{label}</button>
  );
  const world = (() => {
    if (stop === "menu") return <TvMenu onChoose={(place) => go(place === "host" ? "altar" : place === "entry" ? "sign-in" : "menu")} />;
    if (stop === "sign-in") {
      return (
        <VaultGate
          {...typed} state={mock.state} message={mock.message} busy={mock.busy}
          onUsername={(username) => setTyped((t) => ({ ...t, username }))}
          onPassword={(password) => setTyped((t) => ({ ...t, password }))}
          onSignIn={() => setForm(5)} onSignOut={() => setForm(0)} onPassed={() => { setForm(0); setStop("menu"); }}
        />
      );
    }
    const show: Show = stop === "lobby" ? { place: "sanctuary" } : stop === "altar" ? { place: "realm", view: "altar", charging: creating } : { place: "realm", view: "gate", open: new URLSearchParams(window.location.search).has("open") };
    return (
      <TvWorld show={show}>
        {stop === "gate" && <TvGate />}
        {stop === "problem" && <ClosedGate problem="Could not reach the game server: no connection" onRetry={() => go("gate")} />}
        {stop === "altar" && <TvSummoning creating={creating} message={error ? "Could not create room. Check the connection and try again." : ""} onCreateRoom={() => { setError(false); setCreating(true); }} />}
        {stop === "lobby" && (
          <TvLobby
            roomCode={MOCK_ROOM.code} joinUrl="http://localhost:4100/join" qrCodeUrl="https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=http%3A%2F%2Flocalhost%3A4100%2Fjoin"
            players={[]} totalRounds={5} creatingRoom={false} arriving onCreateRoom={() => {}} onSelectRounds={() => {}} onStart={() => {}}
          />
        )}
      </TvWorld>
    );
  })();
  return (
    <>
      {world}
      <div data-preview-tools style={{ position: "absolute", bottom: 8, right: 12, zIndex: 20, display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
        {ARRIVALS.map((a) => button(a, () => go(a), a === stop))}
        {stop === "sign-in" && button(`state: ${mock.name}`, () => setForm((n) => (n + 1) % SIGN_INS.length))}
        {stop === "altar" && button("error", () => setError((e) => !e), error)}
      </div>
    </>
  );
}
const ArrivalWorld = dynamic(() => Promise.resolve(ArrivalScreens), { ssr: false });

function PhaseLeaderboard() {
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", height: "100%", width: "100%", position: "relative", zIndex: 2, padding: "24px 60px 20px" }}>
        <Laurel size={48}>
          <h1 style={{ fontFamily: "Cinzel,serif", fontSize: 52, fontWeight: 900, color: TX, letterSpacing: ".1em", margin: 0 }}>STANDINGS</h1>
        </Laurel>
        <div style={{ display: "flex", gap: 24, flex: 1, marginTop: 20 }}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 9 }}>
            {MOCK_LEADERBOARD.map((p, i) => (
              <Panel key={p.id} style={{ padding: "13px 22px", display: "flex", alignItems: "center", gap: 18, background: i === 0 ? "rgba(201,151,58,.1)" : "rgba(13,10,40,.8)" }}>
                <span style={{ fontSize: i < 3 ? 28 : 18, width: 50, textAlign: "center", lineHeight: 1 }}>{i + 1}</span>
                <Avatar name={p.nickname} size={i === 0 ? 48 : 36} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontFamily: "Cinzel,serif", fontSize: i === 0 ? 26 : 20, fontWeight: 700, color: i === 0 ? G : TX }}>{p.nickname}</div>
                </div>
                {p.gain > 0 && <span style={{ color: "#4CC870", fontSize: 14, fontWeight: 600 }}>+{p.gain}</span>}
                <div style={{ fontFamily: "Cinzel,serif", fontSize: i === 0 ? 32 : 22, fontWeight: 900, color: i === 0 ? G : TX, minWidth: 110, textAlign: "right" }}>{p.score.toLocaleString()}</div>
              </Panel>
            ))}
          </div>
          <div style={{ width: 270, display: "flex", flexDirection: "column", gap: 12 }}>
            <Panel style={{ padding: "18px 20px", textAlign: "center" }}>
              <p style={{ color: `${TX}44`, fontSize: 11, letterSpacing: ".2em", marginBottom: 8 }}>NEXT ROUND IN</p>
              <Ring value={5} max={8} size={100} fontSize={40} />
            </Panel>
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "center", marginTop: 14, gap: 12 }}>
          <Btn size="sm">NEXT PHASE</Btn>
        </div>
      </div>
    </>
  );
}

const PHONE_STATES = ["join", "lobby", "lobby&ready", "question", "question&picked=B", "reveal&answer=right", "reveal&answer=wrong", "worthy", "hall&place=2", "hall&place=1&after=30"];
/** The phone's own preview pages side by side; a click opens one with all its buttons. */
function Phones() {
  return (
    <div style={{ position: "absolute", inset: 0, zIndex: 5, overflow: "auto", display: "flex", flexWrap: "wrap", gap: 18, padding: 18, justifyContent: "center", background: "#07051a" }}>
      {PHONE_STATES.map((state) => (
        <figure key={state} style={{ margin: 0 }}>
          <iframe title={state} src={`/preview/phone?bare&state=${state}`} style={{ width: 300, height: 640, border: "1px solid rgba(255,255,255,.3)", borderRadius: 22 }} />
          <figcaption style={{ textAlign: "center", fontSize: 13 }}><a href={`/preview/phone?state=${state}`} target="_blank" style={{ color: G }}>{state}</a></figcaption>
        </figure>
      ))}
    </div>
  );
}

// ─── Phase definitions ────────────────────────────────────────────────────────

const PHASES = [
  { id: "menu",         label: "Main menu" },
  { id: "gate",         label: "Divine Gate" },
  { id: "summoning",    label: "Summoning" },
  { id: "lobby",        label: "Lobby" },
  { id: "question",     label: "Question" },
  { id: "reveal",       label: "Reveal" },
  { id: "worthy",       label: "Worthy" },
  { id: "leaderboard",  label: "Leaderboard" },
  { id: "winner",       label: "Results" },
  { id: "phones",       label: "Phones" },
  { id: "library",      label: "Library" },
  { id: "scriptorium",  label: "Scriptorium" },
] as const;

type PhaseId = typeof PHASES[number]["id"];

// ─── Preview page ─────────────────────────────────────────────────────────────

export default function PreviewPage() {
  const [chosen, setPhase] = useState<PhaseId | null>(null);
  const arrival = useSyncExternalStore(() => () => {}, () => new URLSearchParams(window.location.search).has("arrival"), () => false);
  const phase = chosen ?? (arrival ? "menu" : "lobby");
  const [at, setAt] = useState(pageOpened); // each tab starts its phase from the beginning

  function renderPhase() {
    switch (phase) {
      case "menu":         return <ArrivalWorld start="menu" />;
      case "gate":         return <ArrivalWorld start="sign-in" />;
      case "summoning":    return <ArrivalWorld start="altar" />;
      case "lobby":        return <PhaseWorld key="lobby" start="lobby" at={at} />;
      case "question":     return <PhaseWorld key="question" start="question" at={at} />;
      case "reveal":       return <PhaseWorld key="reveal" start="reveal" at={at} />;
      case "worthy":       return <PhaseWorld key="worthy" start="worthy" at={at} />;
      case "leaderboard":  return <PhaseLeaderboard />;
      case "winner":       return <PhaseWorld key="winner" start="hall" at={at} />;
      case "phones":       return <Phones key={at} />;
      case "library":
      case "scriptorium":  return <iframe key={phase} title={phase} src={`/preview/treasury?bare&room=${phase}`} style={{ display: "block", width: "100%", height: "calc(100vh - 60px)", border: 0 }} />;
    }
  }

  return (
    <div style={{ fontFamily: "sans-serif", background: "#07051a", minHeight: "100vh" }}>
      {/* Tab bar */}
      <div style={{ display: "flex", gap: 4, padding: "10px 16px", background: "rgba(0,0,0,.5)", borderBottom: "1px solid rgba(201,151,58,.25)", flexWrap: "wrap", zIndex: 100, position: "relative" }}>
        <span style={{ color: `${G}88`, fontSize: 11, letterSpacing: ".2em", alignSelf: "center", marginRight: 8 }}>PREVIEW</span>
        {PHASES.map(p => (
          <button
            key={p.id}
            onClick={() => { setPhase(p.id); setAt(Date.now()); }}
            style={{
              padding: "6px 16px",
              borderRadius: 8,
              border: phase === p.id ? `1.5px solid ${G}` : "1.5px solid rgba(255,255,255,.12)",
              background: phase === p.id ? `${G}22` : "rgba(255,255,255,.04)",
              color: phase === p.id ? G : `${TX}88`,
              fontFamily: "Cinzel, serif",
              fontSize: 12,
              fontWeight: phase === p.id ? 700 : 400,
              cursor: "pointer",
              letterSpacing: ".08em",
            }}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Phase viewport — matches host page dimensions */}
      <div style={{ position: "relative", height: "calc(100vh - 53px)", overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <StarField />
        <Columns />
        {/* Every tab has a world of its own, which starts afresh. */}
        <WorldStage key={phase}>{renderPhase()}</WorldStage>
      </div>
    </div>
  );
}
