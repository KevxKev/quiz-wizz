"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { PhoneStage } from "@/components/phone/PhoneShell";
import { PhoneJoin } from "@/components/phone/PhoneJoin";
import { feel } from "@/lib/haptics";
import {
  formatPlayerErrorMessage,
  getGameErrorCode,
  getSupabaseBrowserClient,
  getSupabaseSetupMessage,
} from "@/lib/supabase";
import type { PlayerSession } from "@/types/game";

const SESSION_STORAGE_KEY = "quiz-wizz-player-session";
/** The way through the gate. The game is already loading behind it. */
const CROSSING_MS = 1000;

function JoinPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const prefilledRoomCode = useMemo(() => searchParams.get("room")?.toUpperCase() ?? "", [searchParams]);

  const [roomCode, setRoomCode] = useState(prefilledRoomCode);
  const [nickname, setNickname] = useState("");
  const [problem, setProblem] = useState("");
  const [isJoining, setIsJoining] = useState(false);
  const [crossing, setCrossing] = useState(false);

  useEffect(() => { router.prefetch("/answer"); }, [router]);
  useEffect(() => {
    if (!crossing) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => router.replace("/answer"), calm ? 0 : CROSSING_MS);
    return () => window.clearTimeout(timer);
  }, [crossing, router]);

  const handleJoin = async () => {
    if (!supabase) {
      setProblem(getSupabaseSetupMessage());
      return;
    }

    const normalizedCode = roomCode.trim().toUpperCase();
    const trimmedNickname = nickname.trim();

    if (normalizedCode.length < 4) {
      setProblem("Enter a valid room code.");
      return;
    }

    if (trimmedNickname.length < 2) {
      setProblem("Name must be at least 2 characters.");
      return;
    }

    setIsJoining(true);
    setProblem("");

    try {
      // The database checks the code and name, and returns a secret that proves
      // this phone is this player for every later action.
      const { data, error } = await supabase.rpc("join_room", {
        p_code: normalizedCode,
        p_nickname: trimmedNickname,
      });

      if (error) {
        if (getGameErrorCode(error) === "room_not_found") {
          setProblem(`Room ${normalizedCode} not found.`);
          return;
        }
        throw error;
      }

      const joined = data as {
        room_id: string;
        room_code: string;
        player_id: string;
        room_player_id: string;
        nickname: string;
        secret: string;
      };

      const session: PlayerSession = {
        roomId: joined.room_id,
        roomCode: joined.room_code,
        playerId: joined.player_id,
        roomPlayerId: joined.room_player_id,
        nickname: joined.nickname,
        secret: joined.secret,
      };

      window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      feel("joined");
      setCrossing(true);
    } catch (error) {
      setProblem(formatPlayerErrorMessage(error, "Could not join room."));
    } finally {
      setIsJoining(false);
    }
  };

  return (
    <PhoneJoin
      roomCode={roomCode}
      nickname={nickname}
      onRoomCode={setRoomCode}
      onNickname={setNickname}
      onJoin={() => void handleJoin()}
      joining={isJoining}
      crossing={crossing}
      problem={problem}
    />
  );
}

export default function JoinPage() {
  return (
    <PhoneStage>
      <Suspense fallback={null}>
        <JoinPageInner />
      </Suspense>
    </PhoneStage>
  );
}
