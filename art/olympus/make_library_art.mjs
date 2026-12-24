// Photographs the Library of the Muses in the game's own 3D world, for phones, the 2D version and the
// first moments of a visit: the archive and the Scriptorium's desk, each wide and tall, into
// public/olympus/library/. Run it again whenever build_muses.py has changed the hall:
//   npm run build && npx next start --port 4101, then  node art/olympus/make_library_art.mjs http://localhost:4101
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import sharp from "sharp";

const base = process.argv[2] ?? "http://localhost:4100";
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"|"$/g, "")]));
if (new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname !== "127.0.0.1") throw new Error("This only runs with the local database.");
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width: 2560, height: 1440 } });
  await page.addInitScript(() => {
    localStorage.setItem("olympus-quality", "high");
    addEventListener("DOMContentLoaded", () => document.head.insertAdjacentHTML("beforeend", "<style>html.photo :is(nextjs-portal,[class*=picture],[class*=veil],[class*=bar],[class*=page]){visibility:hidden!important}html.photo [class*=page] *{visibility:hidden!important}</style>"));
  });
  await page.goto(`${base}/entries`);
  await page.waitForSelector("[class*=treasury][data-world][data-shown]", { timeout: 60000 });
  for (const [name, link] of [["library", "LIBRARY"], ["desk", "SCRIPTORIUM"]]) {
    await page.evaluate(() => document.documentElement.classList.remove("photo"));
    await page.getByRole("link", { name: link, exact: true }).click();
    await page.evaluate(() => document.documentElement.classList.add("photo"));
    for (const [suffix, height, width, quality] of [["", 1440, 2048, 84], ["-tall", 1800, 828, 82]]) {
      await page.setViewportSize({ width: 2560, height });
      await page.waitForTimeout(3500);
      const across = suffix ? Math.round((height * 6) / 13) : 2560;
      const file = `public/olympus/library/${name}${suffix}.webp`;
      const info = await sharp(await page.screenshot()).extract({ left: Math.round((2560 - across) / 2), top: 0, width: across, height }).resize({ width }).webp({ quality, effort: 6 }).toFile(file);
      console.log(file, Math.round(info.size / 1024), "KB");
    }
  }
} finally { await browser.close(); }
