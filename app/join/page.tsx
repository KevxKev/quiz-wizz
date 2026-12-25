"use client";

import { AccountPanel } from "@/components/account/AccountPanel";
import { getAccountClient, useAccount } from "@/lib/account";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { TvHarbour } from "@/components/host/TvHarbour";
import { useSilentScreen } from "@/components/host/WorldStage";
import { PhoneJoin } from "@/components/phone/PhoneJoin";
import { PhoneReturn } from "@/components/phone/PhoneReturn";
import { PhoneStage } from "@/components/phone/PhoneShell";
import { readAsPlayer } from "@/lib/game-state";
import { feel } from "@/lib/haptics";
import { say } from "@/lib/language";
import { forgetSession, readReturn, readSession, saveReturn, saveSession, sessionFrom, useInBrowser, type PendingReturn } from "@/lib/player-session";
import { formatPlayerErrorMessage, getGameErrorCode, getSupabaseBrowserClient, getSupabaseSetupMessage, logProblem } from "@/lib/supabase";
import type { PlayerSession } from "@/types/game";

/** The way through the gate. The game is already loading behind it. */
const CROSSING_MS = 1000;
const ASK_EVERY_MS = 2000;

type Step = { at: "form" } | { at: "taken"; code: string; nickname: string } | { at: "already"; session: PlayerSession } | { at: "waiting"; request: PendingReturn };
type Entered = Parameters<typeof sessionFrom>[0] & { error?: string; can_return?: boolean; nickname?: string };

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Phones get their light pictures; a computer stands in the harbour itself. */
function JoinPageInner({ small }: { small: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);

  const [roomCode, setRoomCode] = useState(() => searchParams.get("room")?.toUpperCase() ?? "");
  // Whoever scans the code of the room they are in only has to press the button.
  const [typed, setNickname] = useState(() => { const session = readSession(); return session && session.roomCode === roomCode ? session.nickname : null; });
  const account = useAccount(), [profile, setProfile] = useState(false);
  const nickname = typed ?? account?.playerName ?? "";
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [crossing, setCrossing] = useState(false);
  // A reload while the host is deciding changes nothing.
  const [step, setStep] = useState<Step>(() => { const request = readReturn(); return request ? { at: "waiting", request } : { at: "form" }; });

  useEffect(() => { router.prefetch("/answer"); }, [router]);
  useEffect(() => {
    if (!crossing) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => router.replace("/answer"), calm ? 0 : CROSSING_MS);
    return () => window.clearTimeout(timer);
  }, [crossing, router]);

  const cross = () => {
    feel("joined");
    setStep({ at: "form" });
    setCrossing(true);
  };

  const attempt = async (what: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setProblem("");
    try {
      await what();
    } catch (error) {
      setProblem(formatPlayerErrorMessage(error, fallback));
    } finally {
      setBusy(false);
    }
  };

  /** Signing in changes nothing about the room: its code stays, also through a reload and an email. */
  const joinPath = roomCode.trim() ? `/join?room=${encodeURIComponent(roomCode.trim())}` : "/join";
  const handleAccount = () => {
    if (typed) setNickname(typed);
    window.history.replaceState(null, "", joinPath);
    setProfile(true);
  };

  // `bring`: the answer about their own songs, which only somebody with an account is asked.
  const handleJoin = (bring = false) => {
    const code = roomCode.trim().toUpperCase();
    const name = nickname.trim().replace(/\s+/g, " ");
    if (!supabase) return setProblem(getSupabaseSetupMessage());
    if (code.length < 4) return setProblem("Enter the room code from the TV.");
    if (name.length < 2) return setProblem("Name must be at least 2 characters.");

    void attempt(async () => {
      // A phone that is still in this room goes on as the same player.
      const session = readSession();
      if (session?.secret && session.roomCode === code) {
        const reading = await readAsPlayer(supabase, session.roomPlayerId, session.secret)(null, AbortSignal.timeout(8000));
        if (!("gone" in reading)) {
          if (sameName(session.nickname, name)) {
            // A guest who has signed in since, or another answer than before. Only until the game starts.
            if (account) await getAccountClient()?.rpc("player_sign_in", { p_room_player_id: session.roomPlayerId, p_secret: session.secret, p_contribute: bring });
            cross();
          } else setStep({ at: "already", session });
          return;
        }
        forgetSession(session);
      }

      // The database checks the code and name, and returns a secret that proves
      // this phone is this player for every later action.
      const { data, error } = await (account ? getAccountClient() ?? supabase : supabase).rpc("enter_room", { p_code: code, p_nickname: name, p_contribute: bring });
      if (error) throw error;
      const entered = data as Entered;
      if (entered.error === "nickname_taken" && entered.can_return) return setStep({ at: "taken", code, nickname: entered.nickname ?? name });
      if (entered.error === "room_not_found") return setProblem(say("Room {code} not found. Check the code on the TV.", { code }));
      if (entered.error) throw new Error(entered.error);
      saveSession(sessionFrom(entered));
      cross();
    }, "The gate did not open. Please try again.");
  };

  const handleReturn = (code: string, name: string) => void attempt(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.rpc("request_return", { p_code: code, p_nickname: name });
    if (error) throw error;
    const asked = data as { error?: string; request_id: string; token: string; number: number; nickname: string };
    if (asked.error) throw new Error(asked.error);
    const request = { requestId: asked.request_id, token: asked.token, number: asked.number, nickname: asked.nickname, roomCode: code };
    saveReturn(request);
    setStep({ at: "waiting", request });
  }, "The host could not be asked. Please try again.");

  // Asks what the host decided. Only this phone's token opens the answer.
  const waiting = step.at === "waiting" ? step.request : null;
  useEffect(() => {
    if (!supabase || !waiting) return;
    let over = false, timer = 0;
    const back = (message: string) => {
      saveReturn(null);
      setRoomCode(waiting.roomCode);
      setNickname(waiting.nickname);
      setProblem(message);
      setStep({ at: "form" });
    };
    const ask = async () => {
      const { data, error } = await supabase.rpc("return_status", { p_request_id: waiting.requestId, p_token: waiting.token }).abortSignal(AbortSignal.timeout(8000));
      if (over) return;
      if (error) {
        logProblem("The host's answer could not be read.", error);
        setProblem(getGameErrorCode(error) ? formatPlayerErrorMessage(error, "") : "Connection lost. Trying again…");
      } else {
        const { status, session } = data as { status: string; session?: Entered };
        setProblem("");
        if (status === "approved" && session) {
          saveReturn(null);
          saveSession(sessionFrom(session));
          feel("joined");
          setStep({ at: "form" });
          setCrossing(true);
          return;
        }
        if (status === "refused") return back(say("The host did not let you in as {name}. Choose another name, or ask again.", { name: waiting.nickname }));
        if (status !== "pending") return back("No answer came in time, or the room has closed. Please try again.");
      }
      timer = window.setTimeout(() => void ask(), ASK_EVERY_MS);
    };
    void ask();
    return () => { over = true; window.clearTimeout(timer); };
  }, [supabase, waiting]);

  const handleCancel = () => {
    if (!waiting) return;
    void supabase?.rpc("cancel_return", { p_request_id: waiting.requestId, p_token: waiting.token }).then(() => {});
    saveReturn(null);
    setRoomCode(waiting.roomCode);
    setProblem("");
    setStep({ at: "form" });
  };
  const handleOther = () => { setProblem(""); setNickname(step.at === "already" ? step.session.nickname : ""); setStep({ at: "form" }); };

  const screen = () => { switch (step.at) {
    case "taken":
      return <PhoneReturn step="taken" nickname={step.nickname} busy={busy} problem={problem} onMe={() => handleReturn(step.code, step.nickname)} onOther={handleOther} />;
    case "already":
      return <PhoneReturn step="already" nickname={step.session.nickname} onContinue={cross} onOther={handleOther} />;
    case "waiting":
      return <PhoneReturn step="waiting" nickname={step.request.nickname} number={step.request.number} problem={problem} onCancel={handleCancel} />;
    default:
      return (
        <PhoneJoin
          roomCode={roomCode}
          nickname={nickname}
          account={account && { playerName: account.playerName, songs: account.playable ?? 0 }}
          onAccount={account === undefined ? undefined : handleAccount}
          onRoomCode={setRoomCode}
          onNickname={setNickname}
          onJoin={handleJoin}
          joining={busy}
          crossing={crossing}
          problem={problem}
        />
      );
  } };
  return (
    <>
      {small ? <PhoneStage>{screen()}</PhoneStage> : <TvHarbour crossing={crossing}>{screen()}</TvHarbour>}
      {profile && <AccountPanel to={joinPath} onSignedIn={() => setProfile(false)} onClose={() => setProfile(false)} />}
    </>
  );
}

export default function JoinPage() {
  const ready = useInBrowser(), small = useSilentScreen();
  return (
    <Suspense fallback={null}>
      {ready && <JoinPageInner small={small} />}
    </Suspense>
  );
}
