// Makes the pictures of the phone screens: portrait views of the game's own 3D places, and the
// small objects of build_phone.py. Everything ends up, compressed, in public/olympus/phone/.
// Needs `npm run dev`. Run from the repo root: node art/olympus/make_phone_art.mjs <work folder> [name,name]
import { mkdirSync, statSync } from "node:fs";
import { chromium } from "playwright-core";
import sharp from "sharp";

const [work, only] = process.argv.slice(2);
const OUT = "public/olympus/phone";
mkdirSync(OUT, { recursive: true });

// name, page, seconds to wait, size of the window, then the part to keep: left, top, width, height
const PLACES = [
  ["gate", "arrival=gate", 3, [1400, 3000], [439, 1090, 900, 1900]],
  ["gate-open", "arrival=gate&open", 7, [1400, 3000], [439, 1090, 900, 1900]],
  ["temple", "players=0", 19, [1500, 2300], [528, 420, 800, 1690]],
  ["worthy", "phase=worthy", 9, [900, 1900], [0, 0, 900, 1900]],
  ["hall-night", "phase=hall&players=0", 12, [1900, 2300], [560, 330, 780, 1650]],
  ["hall", "phase=hall&players=8", 24, [1900, 2300], [560, 330, 780, 1650]],
].filter(([name]) => !only || only.split(",").includes(name));

const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
const photograph = async ([name, query, seconds, [width, height], [left, top, w, h]]) => {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto(`http://localhost:4100/preview?${query}`);
  await page.waitForFunction(() => document.querySelector("[data-scene]")?.dataset.scene === "ready", null, { timeout: 60000 });
  await page.addStyleTag({ content: "[data-preview-tools],nextjs-portal{display:none!important}[data-scene]{position:fixed!important;z-index:999}[data-scene] > *:not(:has(canvas)){opacity:0!important}" });
  await page.waitForTimeout(seconds * 1000);
  const picture = await page.screenshot();
  await page.close();
  await sharp(picture).extract({ left, top, width: w, height: h }).resize({ width: 780 }).webp({ quality: 74, effort: 6 }).toFile(`${OUT}/${name}.webp`);
};
while (PLACES.length) await Promise.all(PLACES.splice(0, 2).map(photograph));
await browser.close();

for (const name of ["brazier", "brazier-lit", "chalice", "laurel"]) {
  if (only && !only.split(",").includes(name)) continue;
  await sharp(`${work}/${name}.png`).webp({ quality: 82, alphaQuality: 90, effort: 6 }).toFile(`${OUT}/${name}.webp`);
}
for (const name of ["gate", "gate-open", "temple", "worthy", "hall-night", "hall", "brazier", "brazier-lit", "chalice", "laurel"]) {
  try { console.log(name, `${Math.round(statSync(`${OUT}/${name}.webp`).size / 1024)} KB`); } catch { console.log(name, "missing"); }
}
