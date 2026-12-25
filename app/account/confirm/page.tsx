"use client";

import { ConfirmPage } from "@/components/account/ConfirmPage";
import { useInBrowser } from "@/lib/player-session";

export default function Page() {
  return useInBrowser() ? <ConfirmPage /> : null;
}
