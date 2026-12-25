import type { Metadata } from "next";
import { Cinzel, Plus_Jakarta_Sans } from "next/font/google";

import { WorldStage } from "@/components/host/WorldStage";

import { WordsAreHere } from "@/components/LanguageSwitch";
import { MARK_LANGUAGE } from "@/lib/language/mark";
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
  title: "Olympus Night",
  description: "The music quiz of the gods: the show on the TV, the answers on the phones.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${plusJakartaSans.variable} ${cinzel.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: MARK_LANGUAGE }} /></head>
      <body>
        <script dangerouslySetInnerHTML={{ __html: MARK_ENTERED }} />
        <WordsAreHere />
        <WorldStage>{children}</WorldStage>
      </body>
    </html>
  );
}
