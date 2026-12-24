// Paints the two pictures behind ENTER OLYMPUS with the game's own 3D world: the first view of the
// opening flight and the view of the main menu. Run it again whenever the world changes:
//   npm run build && npx next start --port 4101, then  node art/olympus/make_opening_art.mjs http://localhost:4101
import { chromium } from "playwright-core";
import sharp from "sharp";

const base = process.argv[2] ?? "http://localhost:4100";
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
try {
  for (const view of ["opening", "menu"]) {
    // Drawn at 1.5 times the size of the picture, for smooth edges.
    const page = await browser.newPage({ viewport: { width: 2560, height: 1080 }, deviceScaleFactor: 1 });
    await page.addInitScript((view) => {
      localStorage.setItem("olympus-quality", "high");
      if (view === "menu") sessionStorage.setItem("olympus-entered", "1");
      addEventListener("DOMContentLoaded", () => document.head.insertAdjacentHTML("beforeend", "<style>main,[class*=still],[class*=dusk]{visibility:hidden!important}main *{visibility:hidden!important}</style>"));
    }, view);
    await page.goto(base);
    await page.waitForSelector("[class*=world][data-scene=ready]", { timeout: 60000 });
    await page.waitForTimeout(view === "menu" ? 200 : 1500);
    const file = `public/olympus/${view}.webp`;
    const info = await sharp(await page.screenshot()).webp({ quality: 84, effort: 6 }).toFile(file);
    console.log(file, Math.round(info.size / 1024), "KB");
    await page.close();
  }
} finally { await browser.close(); }
