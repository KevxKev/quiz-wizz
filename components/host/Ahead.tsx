"use client";

import { useInBrowser } from "@/lib/player-session";

// What the opening shows, requested together with the page itself, before any of its code runs. Phones (the same measure as in
// WorldStage.tsx) never load any of it.
const TV = "(min-width: 821px) and (min-height: 521px), (min-width: 821px) and (pointer: fine)";
const AHEAD = [
  "sanctuary.glb", "gateway.glb", ...["sanctuary", "gate", "altar", "harbour", "vault", "islet", "foot"].map((name) => `light/${name}-light.ktx2`),
  ...["zeus", "poseidon", "athena", "dionysus", "hermes"].map((name) => `gods/${name}.glb`),
];

/** Only part of the page as it arrives from the server: whoever comes back from another page of the
    game has the world already. */
export function Ahead() {
  if (useInBrowser()) return null;
  return AHEAD.map((file) => <link key={file} rel="preload" as="fetch" crossOrigin="anonymous" fetchPriority="low" media={TV} href={`/olympus/${file}`} />);
}
