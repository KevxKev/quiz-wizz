import type { Metadata, Viewport } from "next";

import { TreasuryRooms } from "@/components/treasury/Treasury";

export const metadata: Metadata = { title: "The Library of the Muses · Olympus Night" };
export const viewport: Viewport = { themeColor: "#070b2a", viewportFit: "cover" };

/** The song list and its editor share one hall, so that going from one to the other does not build
    the place anew. It is open to all. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <TreasuryRooms>{children}</TreasuryRooms>;
}
