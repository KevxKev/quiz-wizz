import type { Metadata, Viewport } from "next";

import { AdminGate } from "@/components/AdminGate";
import { TreasuryRooms } from "@/components/treasury/Treasury";

export const metadata: Metadata = { title: "The Library of the Muses · Olympus Night" };
export const viewport: Viewport = { themeColor: "#070b2a", viewportFit: "cover" };

/** The song list and its editor share one gate and one hall, so that going from one to the other
    neither asks for the login again nor builds the place anew. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <AdminGate><TreasuryRooms>{children}</TreasuryRooms></AdminGate>;
}
