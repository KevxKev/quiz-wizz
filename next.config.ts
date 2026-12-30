import type { NextConfig } from "next";

// The live game's Supabase project. Only Vercel's production build may use it, so local
// work and preview deployments can never write to the real game.
const LIVE_SUPABASE_PROJECT = "crhegicaguxogvjjgube";

if (
  process.env.VERCEL_ENV !== "production" &&
  process.env.NEXT_PUBLIC_SUPABASE_URL?.includes(LIVE_SUPABASE_PROJECT)
) {
  throw new Error(
    "Stopped: this is not the production build, but NEXT_PUBLIC_SUPABASE_URL points to the LIVE database. " +
      "Use the development Supabase project instead (.env.local on this computer, or the Preview variables in Vercel).",
  );
}

const nextConfig: NextConfig = {
  allowedDevOrigins: ["localhost", "127.0.0.1", "192.168.2.15"],
  // Vercel also gives every version long addresses of its own, and asks for a Vercel login there.
  // A TV opened on one of those would send its players to that login, so it moves to the real one.
  redirects: async () => process.env.VERCEL_ENV !== "production" ? [] : [
    { source: "/:path*", has: [{ type: "host", value: "quiz-wizz.*\\.vercel\\.app" }], destination: "https://olympusnight.com/:path*", permanent: false },
    // One address only, so that nobody has to sign in twice.
    { source: "/:path*", has: [{ type: "host", value: "www\\.olympusnight\\.com" }], destination: "https://olympusnight.com/:path*", permanent: false },
  ],
};

export default nextConfig;
