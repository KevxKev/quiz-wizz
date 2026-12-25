import type { Metadata } from "next";

// The address holds a key that works once: it is not passed on to anybody.
export const metadata: Metadata = { title: "Your account · Olympus Night", referrer: "no-referrer", robots: { index: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
