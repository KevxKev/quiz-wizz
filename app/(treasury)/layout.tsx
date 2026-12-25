import type { Metadata, Viewport } from "next";

import { TreasuryRooms } from "@/components/treasury/Treasury";
import { VaultDoor } from "@/components/treasury/VaultDoor";

export const metadata: Metadata = { title: "The Library of the Muses · Olympus Night" };
export const viewport: Viewport = { themeColor: "#070b2a", viewportFit: "cover" };

/** The song list and its editor share one hall, so that going from one to the other does not build
    the place anew. Only their keeper gets past its doors. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <VaultDoor><TreasuryRooms>{children}</TreasuryRooms></VaultDoor>;
}
