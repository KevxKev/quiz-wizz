import type { Viewport } from "next";

// Phone screens reach under the notch and the home bar; the stylesheet keeps the content clear.
export const viewport: Viewport = { themeColor: "#070b2a", viewportFit: "cover" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
