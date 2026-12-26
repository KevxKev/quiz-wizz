import type { Metadata, Viewport } from "next";
import { Suspense } from "react";

import { TreasuryRooms } from "@/components/treasury/Treasury";
import { VaultDoor } from "@/components/treasury/VaultDoor";

export const metadata: Metadata = { title: "Olympus Night" };
export const viewport: Viewport = { themeColor: "#070b2a", viewportFit: "cover" };

/** The song list and its editor share one hall, so that going from one to the other does not build
    the place anew. Its doors open for whoever has an account, to their own songs. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <VaultDoor><Suspense><TreasuryRooms>{children}</TreasuryRooms></Suspense></VaultDoor>;
}
