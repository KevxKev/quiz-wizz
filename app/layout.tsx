import type { Metadata } from "next";
import { Cinzel, Plus_Jakarta_Sans } from "next/font/google";

import { WorldStage } from "@/components/host/WorldStage";

import { MARK_ENTERED } from "@/lib/opening-mark";

import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta",
  subsets: ["latin"],
});

const cinzel = Cinzel({
  variable: "--font-cinzel",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Olympus Night Integrated",
  description: "Olympus Night UI integrated with Quiz Wizz live game engine.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${plusJakartaSans.variable} ${cinzel.variable}`} suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: MARK_ENTERED }} />
        <WorldStage>{children}</WorldStage>
      </body>
    </html>
  );
}
